import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

import app from "@/server/api";
import { db } from "@/server/db";
import type { AdminSignin } from "@/server/signins-admin";

import { authAs, cleanup, createUser } from "./helpers";

const setLastSignIn = async (id: string, iso: string) => {
  await db.execute(sql`UPDATE auth.users SET last_sign_in_at = ${iso}::timestamptz WHERE id = ${id}::uuid`);
};

// auth.sessions.refreshed_at is a timestamp WITHOUT time zone holding UTC,
// so strip the ISO suffix rather than let Postgres apply a zone shift.
// The row cascade-deletes with its auth.users row.
const insertSession = async (userId: string, refreshedAtIso: string) => {
  const refreshedAt = refreshedAtIso.replace("T", " ").replace("Z", "");
  await db.execute(
    sql`INSERT INTO auth.sessions (id, user_id, refreshed_at) VALUES (${randomUUID()}::uuid, ${userId}::uuid, ${refreshedAt}::timestamp)`,
  );
};

describe("GET /api/admin/signins", () => {
  let admin: string;
  let recent: string;
  let older: string;
  let never: string;

  const RECENT_AT = "2026-06-10T08:30:00.000Z";
  const RECENT_ACTIVE_AT = "2026-06-10T09:15:00.000Z";
  const OLDER_AT = "2026-05-01T17:45:00.000Z";

  beforeEach(async () => {
    // Names make the NULLS-LAST tail order deterministic (sorted by
    // lowercased display name): Alex Admin before Nina Never.
    admin = await createUser({ isAdmin: true, displayName: "Alex Admin" });
    recent = await createUser({ displayName: "Rita Recent" });
    older = await createUser({ displayName: "Olaf Older", hidden: true });
    never = await createUser({ displayName: "Nina Never", deactivatedAt: new Date() });
    await setLastSignIn(recent, RECENT_AT);
    await setLastSignIn(older, OLDER_AT);
    await insertSession(recent, RECENT_ACTIVE_AT);
  });

  afterEach(cleanup);

  it("returns every member, most recent sign-in first, never-signed-in last", async () => {
    authAs(admin);
    const res = await app.request("/api/admin/signins");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { signins: AdminSignin[] };

    // Other test files seed users concurrently, so assert on this
    // test's fixtures only — filtering preserves relative order.
    const mine = body.signins.filter((s) => [admin, recent, older, never].includes(s.id));
    expect(mine.map((s) => s.id)).toEqual([recent, older, admin, never]);

    expect(mine[0]).toEqual({
      id: recent,
      displayName: "Rita Recent",
      lastSignInAt: RECENT_AT,
      // Live-session token refresh wins over the sign-in timestamp.
      lastActivityAt: RECENT_ACTIVE_AT,
      hidden: false,
      deactivated: false,
    });
    // No live session → activity falls back to the sign-in timestamp.
    expect(mine[1]).toMatchObject({ lastSignInAt: OLDER_AT, lastActivityAt: OLDER_AT, hidden: true });
    expect(mine[2]).toMatchObject({ lastSignInAt: null });
    expect(mine[3]).toMatchObject({ lastSignInAt: null, lastActivityAt: null, deactivated: true });
  });

  it("returns 404 for an authenticated non-admin", async () => {
    authAs(recent);
    const res = await app.request("/api/admin/signins");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("returns 401 when no session is present", async () => {
    authAs(null);
    const res = await app.request("/api/admin/signins");
    expect(res.status).toBe(401);
  });
});
