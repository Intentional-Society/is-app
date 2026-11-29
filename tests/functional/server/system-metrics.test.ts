import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

import app from "@/server/api";
import { db } from "@/server/db";
import { invites, profilePrograms, relations } from "@/server/schema";
import type { SystemMetrics } from "@/server/system-metrics";

import { authAs, cleanup, createProgram, createUser } from "./helpers";

const INVITE_COUNT_KEYS = ["created", "redeemed", "pending", "expired", "revoked"] as const;

const fetchMetrics = async (): Promise<SystemMetrics> => {
  const res = await app.request("/api/metrics");
  expect(res.status).toBe(200);
  return ((await res.json()) as { metrics: SystemMetrics }).metrics;
};

describe("GET /api/metrics", () => {
  let admin: string;
  let nonAdmin: string;

  beforeEach(async () => {
    admin = await createUser({ isAdmin: true });
    nonAdmin = await createUser();
  });

  afterEach(cleanup);

  it("is readable by any authenticated member, not just admins", async () => {
    authAs(nonAdmin);
    expect((await app.request("/api/metrics")).status).toBe(200);
  });

  it("returns 401 when no session is present", async () => {
    authAs(null);
    expect((await app.request("/api/metrics")).status).toBe(401);
  });

  it("returns a numeric value for every count bucket", async () => {
    authAs(admin);
    const m = await fetchMetrics();
    for (const v of Object.values(m.members)) expect(typeof v).toBe("number");
    for (const k of INVITE_COUNT_KEYS) expect(typeof m.invites[k]).toBe("number");
    expect(Array.isArray(m.invites.redeemedNames)).toBe(true);
  });

  it("counts a seeded member's progress in the right buckets", async () => {
    // Counts are global and the local DB is shared across parallel test
    // files, so exact totals are unstable. Seed a known cohort and assert
    // each bucket is at least our contribution — that catches a column or
    // table wired to the wrong source (the bug class here) without racing
    // other files' inserts and deletes.
    const member = await createUser({
      lastSignedAgreements: new Date(),
      currentIntention: "be present",
      lastUpdatedProfile: new Date(),
      displayName: "Redeemer One",
    });
    // hidden so it also exercises the visible-only filter on builtWeb's relatee join
    const relatee = await createUser({ hidden: true });
    await db.execute(sql`UPDATE auth.users SET last_sign_in_at = now() WHERE id = ${member}::uuid`);
    await db.insert(profilePrograms).values({ profileId: member, programId: await createProgram() });
    await db.insert(relations).values({ relatorId: member, relateeId: relatee, value: 3, isHint: false });

    const invitePending = randomUUID();
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await db.insert(invites).values([
      // cleanup() removes this one with its redeemer.
      {
        code: `r-${randomUUID()}`,
        note: "redeemed invite",
        expiresAt: tomorrow,
        redeemedBy: member,
        redeemedAt: new Date(),
      },
      { id: invitePending, code: `p-${invitePending}`, note: "pending invite", expiresAt: tomorrow },
    ]);

    authAs(admin);
    const m = await fetchMetrics();
    await db.delete(invites).where(eq(invites.id, invitePending));

    for (const bucket of [
      "total",
      "new7d",
      "signedAgreements",
      "setIntention",
      "updatedProfile",
      "builtWeb",
      "joinedProgram",
      "signedIn7d",
      "signedIn30d",
    ] as const) {
      expect(m.members[bucket], bucket).toBeGreaterThanOrEqual(1);
    }
    expect(m.invites.created).toBeGreaterThanOrEqual(2);
    expect(m.invites.redeemed).toBeGreaterThanOrEqual(1);
    expect(m.invites.pending).toBeGreaterThanOrEqual(1);
    // Redeemed lists the joining member's display name (visible members only).
    expect(m.invites.redeemedNames.some((r) => r.name === "Redeemer One")).toBe(true);
  });
});
