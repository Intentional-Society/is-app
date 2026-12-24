// The cron and admin sync routes: their gates, and the arguments they pass the
// runner. The sync itself is tested elsewhere.

import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

import app from "@/server/api";
import { BUTTONDOWN_LOCK_NAME } from "@/server/buttondown-runner";
import { db } from "@/server/db";
import { profilePrograms, syncLocks } from "@/server/schema";

import { authAs, cleanup, createProgram, createUser } from "./helpers";

// Cleanup is scoped to the sync runner's lock: Vitest runs files in parallel
// against one DB, and sync-locks.test.ts holds a row of its own in the same
// table.
const wipeRunnerLock = () => db.delete(syncLocks).where(eq(syncLocks.name, BUTTONDOWN_LOCK_NAME));

const ENV_KEYS = ["BUTTONDOWN_API_KEY", "CRON_SECRET", "BUTTONDOWN_SYNC_WRITE"] as const;

describe("Buttondown sync routes", () => {
  let admin: string;

  beforeEach(async () => {
    admin = await createUser({ isAdmin: true });
    // Unset per test so cases that touch the runner are isolated;
    // unstubAllEnvs restores the originals.
    for (const k of ENV_KEYS) vi.stubEnv(k, undefined);
    await wipeRunnerLock();
  });

  afterEach(async () => {
    await cleanup();
    vi.unstubAllEnvs();
    await wipeRunnerLock();
  });

  describe("GET /api/cron/buttondown-sync", () => {
    const cron = (authorization?: string) =>
      app.request("/api/cron/buttondown-sync", { headers: authorization ? { authorization } : {} });

    it("rejects with 401 when no Authorization header", async () => {
      process.env.CRON_SECRET = "secret-abc";
      expect((await cron()).status).toBe(401);
    });

    it("rejects with 401 when the bearer does not match CRON_SECRET", async () => {
      process.env.CRON_SECRET = "secret-abc";
      expect((await cron("Bearer wrong-token")).status).toBe(401);
    });

    it("rejects with 401 when CRON_SECRET is not set in env", async () => {
      // Fails closed: with no secret set, the cron would otherwise be public.
      expect((await cron("Bearer anything")).status).toBe(401);
    });

    it("returns skipped:api_key_missing when CRON_SECRET matches but BUTTONDOWN_API_KEY is unset", async () => {
      process.env.CRON_SECRET = "secret-abc";
      const res = await cron("Bearer secret-abc");
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: "skipped", reason: "api_key_missing" });
    });
  });

  describe.each(["dry-run", "write"])("POST /api/admin/buttondown-sync/%s", (mode) => {
    const post = () => app.request(`/api/admin/buttondown-sync/${mode}`, { method: "POST" });

    it("for admin, returns skipped:api_key_missing when BUTTONDOWN_API_KEY is unset", async () => {
      authAs(admin);
      const res = await post();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: "skipped", reason: "api_key_missing" });
    });
  });

  // Join, leave and admin-remove each resync the profile within the request,
  // checked end to end against a stubbed fetch.
  describe("inline resync on program changes", () => {
    let memberId: string;
    let programId: string;
    let fetchSpy: ReturnType<typeof vi.fn>;
    const originalFetch = global.fetch;

    const buttondownResponse = (status: number, body: unknown): Response =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    // The create a member with no subscriber reaches.
    const createdSubscriber = () =>
      fetchSpy.mock.calls.find(
        ([url, init]) => String(url).endsWith("/v1/subscribers") && (init as RequestInit)?.method === "POST",
      );

    beforeEach(async () => {
      // A saved profile (lastUpdatedProfile set) — the sync only
      // creates a subscriber for saved profiles.
      const email = `${randomUUID()}@example.com`;
      memberId = await createUser({ email, lastUpdatedProfile: new Date() });
      programId = await createProgram({ name: "Inline resync program", buttondownTag: "weekly", signupsOpen: true });

      process.env.BUTTONDOWN_API_KEY = "test-key";
      process.env.BUTTONDOWN_SYNC_WRITE = "1";

      // 404 on lookup, 201 on create.
      fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/v1/subscribers/")) return buttondownResponse(404, { detail: "not found" });
        if (url.endsWith("/v1/subscribers")) {
          return buttondownResponse(201, {
            id: "sub_test",
            email_address: email,
            type: "regular",
            tags: ["weekly", "isweb-member", "new"],
          });
        }
        return buttondownResponse(500, { error: `unexpected url: ${url}` });
      });
      global.fetch = fetchSpy as unknown as typeof fetch;
    });

    afterEach(() => {
      global.fetch = originalFetch;
    });

    it("POST /api/programs/:id/join hits Buttondown after the DB write", async () => {
      authAs(memberId);
      expect((await app.request(`/api/programs/${programId}/join`, { method: "POST" })).status).toBe(200);
      expect(createdSubscriber()).toBeDefined();
    });

    it.each([
      ["leaving", async () => app.request(`/api/programs/${programId}/leave`, { method: "POST" })],
      [
        "an admin's removal",
        async () => {
          authAs(admin);
          return app.request(`/api/admin/programs/${programId}/participants/${memberId}`, { method: "DELETE" });
        },
      ],
    ])("%s hits Buttondown too, so the program's mail stops", async (_case, leave) => {
      await db.insert(profilePrograms).values({ profileId: memberId, programId });
      authAs(memberId);
      expect((await leave()).status).toBe(200);
      expect(createdSubscriber()).toBeDefined();
    });

    it("inline resync retries the lock after a 500ms delay when briefly held", async () => {
      // A lock expiring before the 500ms retry, so the first attempt fails and
      // the retry takes it over.
      await db.execute(
        sql`INSERT INTO sync_locks (name, locked_until, acquired_by)
            VALUES (${BUTTONDOWN_LOCK_NAME}, now() + interval '200 milliseconds', 'test:hold-briefly')`,
      );

      authAs(memberId);
      expect((await app.request(`/api/programs/${programId}/join`, { method: "POST" })).status).toBe(200);
      // Retry succeeded: the sync ran rather than skipping on lock_held.
      expect(createdSubscriber()).toBeDefined();
    });
  });
});
