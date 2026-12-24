import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

import app from "@/server/api";
import { db } from "@/server/db";
import { invites, profilePrograms, profiles, relations } from "@/server/schema";
import type { SystemMetrics } from "@/server/system-metrics";

import { authAs, cleanup, createProgram, createUser } from "./helpers";

const INVITE_COUNT_KEYS = ["created", "pending", "expired", "revoked"] as const;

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

  it("returns a numeric value for every count bucket", async () => {
    authAs(admin);
    const m = await fetchMetrics();
    for (const v of Object.values(m.members)) expect(typeof v).toBe("number");
    for (const k of INVITE_COUNT_KEYS) expect(typeof m.invites[k]).toBe("number");
    expect(Array.isArray(m.invites.joinedNames)).toBe(true);
  });

  it("counts a seeded member's progress in the right buckets", async () => {
    // Totals race other files, so each bucket must be at least our seeded
    // cohort, which still catches a figure wired to the wrong source.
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
    const inviteRedeemed = randomUUID();
    const inviteMultiUse = randomUUID();
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await db.insert(invites).values([
      // cleanup() removes this one with its redeemer.
      {
        id: inviteRedeemed,
        code: `r-${randomUUID()}`,
        note: "redeemed invite",
        expiresAt: tomorrow,
        redeemedBy: member,
        redeemedAt: new Date(),
      },
      { id: invitePending, code: `p-${invitePending}`, note: "pending invite", expiresAt: tomorrow },
      // cleanup() removes this one with its creator.
      {
        id: inviteMultiUse,
        code: `m-${inviteMultiUse}`,
        note: "convening",
        expiresAt: tomorrow,
        multiUse: true,
        createdBy: admin,
      },
    ]);
    await db.update(profiles).set({ referredByInvite: inviteRedeemed }).where(eq(profiles.id, member));
    const convener = await createUser({ displayName: "Convening Joiner", referredByInvite: inviteMultiUse });
    const hiddenJoiner = await createUser({ hidden: true, referredByInvite: inviteMultiUse });
    const formerJoiner = await createUser({ deactivatedAt: new Date(), referredByInvite: inviteMultiUse });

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
    expect(m.invites.pending).toBeGreaterThanOrEqual(1);
    // Joined names members from both invite kinds (listed members only).
    const joinedIds = m.invites.joinedNames.map((r) => r.id);
    expect(joinedIds).toEqual(expect.arrayContaining([member, convener]));
    expect(joinedIds).not.toContain(hiddenJoiner);
    expect(joinedIds).not.toContain(formerJoiner);
  });
});
