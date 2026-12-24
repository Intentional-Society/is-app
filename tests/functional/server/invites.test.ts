import { randomInt, randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { eq, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

// Lets a test choose the next invite code.
vi.mock(import("node:crypto"), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, randomInt: vi.fn(actual.randomInt) as unknown as typeof actual.randomInt };
});

import app from "@/server/api";
import { db } from "@/server/db";
import {
  checkInvite,
  countActiveInvitesForCreator,
  createInvite,
  createMultiUseInvite,
  getInvitesForCreator,
  redeemSingleUseInvite,
  revokeInvite,
} from "@/server/invites";
import { inviteHints, invites } from "@/server/schema";

import { authAs, cleanup, createUser, jsonInit, mintInvite } from "./helpers";

const IN_30_DAYS = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
const markInvite = (code: string, set: PgUpdateSetSource<typeof invites>) =>
  db.update(invites).set(set).where(eq(invites.code, code));
// Seeds `count` active invites directly, skipping createInvite's round-trips.
const seedActiveInvites = (createdBy: string, count: number) =>
  db.insert(invites).values(
    Array.from({ length: count }, (_, i) => ({
      code: `CAP-${createdBy.slice(0, 8)}-${i}`,
      createdBy,
      note: `friend number ${i} coming in`,
      expiresAt: IN_30_DAYS,
    })),
  );

afterEach(cleanup);

describe("invites module", () => {
  let creatorId: string;

  beforeEach(async () => {
    creatorId = await createUser();
  });

  it("createInvite returns a 10-char alphanumeric code from the restricted alphabet", async () => {
    const result = await mintInvite(creatorId);
    expect(result.code).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
    expect(result.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it.each([
    ["createInvite", () => createInvite({ createdBy: creatorId, note: "note text" })],
    [
      "createMultiUseInvite",
      () => createMultiUseInvite({ createdBy: creatorId, note: "note text", expiresAt: IN_30_DAYS }),
    ],
  ])("%s draws another code when the first is taken", async (_name, create) => {
    const { code: taken } = await mintInvite(creatorId);
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    for (const char of taken) vi.mocked(randomInt).mockImplementationOnce(() => alphabet.indexOf(char));

    const invite = await create();
    expect(invite).toMatchObject({ code: expect.stringMatching(/^[A-HJ-NP-Z2-9]{10}$/) });
    expect(invite).not.toMatchObject({ code: taken });
  });

  it("enforces the 50-active-invite cap", async () => {
    await seedActiveInvites(creatorId, 50);
    expect(await createInvite({ createdBy: creatorId, note: "one too many friends" })).toEqual({
      error: "too_many_active",
      limit: 50,
    });
    expect(await countActiveInvitesForCreator(creatorId)).toBe(50);
  });

  it("keeps multi-use invites off the creator's list and cap, and out of the single-use redeem", async () => {
    const inAWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const { code } = await createMultiUseInvite({
      createdBy: creatorId,
      note: "friends at the convening",
      expiresAt: inAWeek,
    });

    expect(await checkInvite(code)).toEqual({ valid: true, note: "friends at the convening" });
    expect(await getInvitesForCreator(creatorId)).toEqual([]);
    expect(await countActiveInvitesForCreator(creatorId)).toBe(0);
    expect(await redeemSingleUseInvite({ code, userId: creatorId, displayName: null })).toBeNull();
  });

  it("redeeming an invite frees the slot so the creator can mint another", async () => {
    await seedActiveInvites(creatorId, 49);
    const last = await mintInvite(creatorId);
    // Mark one as redeemed — simulate a successful signup.
    await markInvite(last.code, { redeemedBy: creatorId, redeemedAt: sql`now()` });
    expect("code" in (await createInvite({ createdBy: creatorId, note: "new slot opened up here" }))).toBe(true);
  });

  it("checkInvite reports each status correctly", async () => {
    const active = await mintInvite(creatorId, { note: "active invite for checkInvite test" });
    expect(await checkInvite(active.code)).toEqual({ valid: true, note: "active invite for checkInvite test" });
    expect(await checkInvite("ZZZZZZZZZZ")).toEqual({ valid: false, reason: "not_found" });

    const revoked = await mintInvite(creatorId);
    await markInvite(revoked.code, { revokedAt: sql`now()` });
    expect(await checkInvite(revoked.code)).toEqual({ valid: false, reason: "revoked" });

    const redeemed = await mintInvite(creatorId);
    await markInvite(redeemed.code, { redeemedBy: creatorId, redeemedAt: sql`now()` });
    expect(await checkInvite(redeemed.code)).toEqual({ valid: false, reason: "redeemed" });

    // Shift createdAt back too so the check constraint `expiresAt >
    // createdAt` continues to hold after we backdate expiresAt.
    const expired = await mintInvite(creatorId);
    await markInvite(expired.code, {
      createdAt: sql`now() - interval '2 hours'`,
      expiresAt: sql`now() - interval '1 minute'`,
    });
    expect(await checkInvite(expired.code)).toEqual({ valid: false, reason: "expired" });
  });

  it("revokeInvite allows the creator", async () => {
    const { code } = await mintInvite(creatorId);
    expect(await revokeInvite({ code, userId: creatorId, isAdmin: false })).toEqual({ ok: true });
    const [row] = await db.select({ revokedAt: invites.revokedAt }).from(invites).where(eq(invites.code, code));
    expect(row.revokedAt).not.toBeNull();
  });

  it("revokeInvite rejects a non-creator non-admin and allows a non-creator admin", async () => {
    const { code } = await mintInvite(creatorId);
    expect(await revokeInvite({ code, userId: randomUUID(), isAdmin: false })).toEqual({ error: "forbidden" });
    expect(await revokeInvite({ code, userId: randomUUID(), isAdmin: true })).toEqual({ ok: true });
  });

  it("revokeInvite refuses to revoke an already-redeemed invite", async () => {
    const { code } = await mintInvite(creatorId);
    await markInvite(code, { redeemedBy: creatorId, redeemedAt: sql`now()` });
    expect(await revokeInvite({ code, userId: creatorId, isAdmin: false })).toEqual({ error: "already_redeemed" });
  });

  it("getInvitesForCreator returns derived status for each row", async () => {
    const a = await mintInvite(creatorId);
    const b = await mintInvite(creatorId);
    await markInvite(a.code, { revokedAt: sql`now()` });

    const list = await getInvitesForCreator(creatorId);
    expect(Object.fromEntries(list.map((r) => [r.code, r.status]))).toEqual({
      [a.code]: "revoked",
      [b.code]: "active",
    });
  });
});

describe("POST /api/invites", () => {
  let userId: string;

  beforeEach(async () => {
    userId = await createUser();
    authAs(userId);
  });

  const post = (body: unknown) => app.request("/api/invites", jsonInit("POST", body));

  it("creates an invite and returns 201 with the code", async () => {
    const res = await post({ note: "bringing someone in from the retreat" });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.code).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
    expect(body.note).toBe("bringing someone in from the retreat");
    expect(typeof body.expiresAt).toBe("string");
  });

  it("rejects a note shorter than 5 chars", async () => {
    const res = await post({ note: "hi" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/at least 5/);
  });

  it("rejects a malformed JSON body", async () => {
    const res = await app.request("/api/invites", { ...jsonInit("POST", null), body: "{not json" });
    expect(res.status).toBe(400);
  });

  it("accepts relationValue and persists it", async () => {
    const res = await post({ note: "with relation value picker", relationValue: 3 });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.relationValue).toBe(3);
    const [row] = await db
      .select({ relationValue: invites.relationValue })
      .from(invites)
      .where(eq(invites.code, body.code));
    expect(row.relationValue).toBe(3);
  });

  it("rejects relationValue outside 1..4", async () => {
    expect((await post({ note: "relation value out of range", relationValue: 5 })).status).toBe(400);
  });

  it("accepts hints and writes invite_hints rows", async () => {
    const h1 = await createUser();
    const h2 = await createUser();
    const res = await post({ note: "with hint chips attached", hints: [h1, h2] });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.hintCount).toBe(2);
    const [invRow] = await db.select({ id: invites.id }).from(invites).where(eq(invites.code, body.code));
    const hintRows = await db.select().from(inviteHints).where(eq(inviteHints.inviteId, invRow.id));
    expect(hintRows.map((r) => r.relateeId).sort()).toEqual([h1, h2].sort());
  });

  it.each([
    ["self in the list", "self", async (self: string) => [self]],
    ["a non-member", "not_a_member", async () => [randomUUID()]],
    ["a hidden profile", "not_a_member", async () => [await createUser({ hidden: true })]],
    [
      "a duplicate id",
      "duplicate",
      async () => {
        const h = await createUser();
        return [h, h];
      },
    ],
  ])("rejects hints with %s", async (_label, reason, hints) => {
    const res = await post({ note: "this hint should be rejected", hints: await hints(userId) });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_hints", reason });
  });

  it("returns 429 when the user is already at the active cap", async () => {
    await seedActiveInvites(userId, 50);
    const res = await post({ note: "one more invite should be rejected" });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "too_many_active_invites", limit: 50 });
  });
});

describe("GET /api/invites/mine", () => {
  it("returns only the current user's invites", async () => {
    const userId = await createUser();
    await mintInvite(userId, { note: "mine in the listing test" });
    await mintInvite(await createUser(), { note: "not mine in the listing test" });

    authAs(userId);
    const res = await app.request("/api/invites/mine");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.invites).toHaveLength(1);
    expect(body.invites[0]).toMatchObject({ note: "mine in the listing test", status: "active" });
  });
});

describe("POST /api/invites/:code/revoke", () => {
  let code: string;
  let creatorId: string;
  const revoke = (inviteCode = code) => app.request(`/api/invites/${inviteCode}/revoke`, { method: "POST" });

  beforeEach(async () => {
    creatorId = await createUser();
    ({ code } = await mintInvite(creatorId));
  });

  it("lets the creator revoke their own invite", async () => {
    authAs(creatorId);
    expect((await revoke()).status).toBe(200);
  });

  it("returns 403 when another user tries to revoke", async () => {
    authAs(await createUser());
    expect((await revoke()).status).toBe(403);
  });

  it("lets an admin revoke someone else's invite", async () => {
    authAs(await createUser({ isAdmin: true }));
    expect((await revoke()).status).toBe(200);
  });

  it("returns 404 for a nonexistent code", async () => {
    authAs(creatorId);
    expect((await revoke("ZZZZZZZZZZ")).status).toBe(404);
  });
});

describe("GET /api/invites/:code/check (public)", () => {
  it("returns the note for an active invite without a session", async () => {
    const { code } = await mintInvite(await createUser(), { note: "public checkable invite" });
    // No session at all — proves the route bypasses auth.
    vi.mocked(createServerClient).mockReset();

    const res = await app.request(`/api/invites/${code}/check`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ valid: true, note: "public checkable invite" });
    // Never built the Supabase client, proving we bypassed auth.
    expect(createServerClient).not.toHaveBeenCalled();
  });

  it("returns valid:false with a reason for an unknown code", async () => {
    const res = await app.request("/api/invites/YYYYYYYYYY/check");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ valid: false, reason: "not_found" });
  });
});

describe("redeemSingleUseInvite atomic contention", () => {
  it("two concurrent redemptions of the same code — exactly one wins", async () => {
    const { code } = await mintInvite(await createUser());
    const redeemerA = await createUser();
    const redeemerB = await createUser();

    const results = await Promise.all([
      redeemSingleUseInvite({ code, userId: redeemerA, displayName: null }),
      redeemSingleUseInvite({ code, userId: redeemerB, displayName: null }),
    ]);
    expect(results.filter((x) => x === null)).toHaveLength(1);

    // DB reflects the winner.
    const [row] = await db
      .select({ redeemedBy: invites.redeemedBy, redeemedAt: invites.redeemedAt })
      .from(invites)
      .where(eq(invites.code, code));
    expect(row.redeemedAt).not.toBeNull();
    expect([redeemerA, redeemerB]).toContain(row.redeemedBy);
  });
});
