import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

import app from "@/server/api";
import { db } from "@/server/db";
import {
  deleteRelationValue,
  getRelationSuggestions,
  getRelationValue,
  materializeInviteRelations,
  updateRelationValue,
} from "@/server/relations";
import { inviteHints, profiles, relations } from "@/server/schema";

import { authAs, cleanup, createUser, jsonInit, mintInvite } from "./helpers";

const relationsFrom = (relatorId: string) => db.select().from(relations).where(eq(relations.relatorId, relatorId));
const insertHint = (relatorId: string, relateeId: string, hintedBy: string) =>
  db.insert(relations).values({ relatorId, relateeId, value: null, isHint: true, hintedBy });

afterEach(cleanup);

describe("relation values", () => {
  let relatorId: string;
  let relateeId: string;

  beforeEach(async () => {
    relatorId = await createUser();
    relateeId = await createUser();
  });

  describe("updateRelationValue", () => {
    it("creates a confirmed relationship row", async () => {
      expect(await updateRelationValue({ relatorId, relateeId, value: 3 })).toEqual({ ok: true });
      expect((await relationsFrom(relatorId))[0]).toMatchObject({ value: 3, isHint: false });
    });

    it("updating an existing relationship changes value and bumps updatedAt without changing the primary key", async () => {
      await updateRelationValue({ relatorId, relateeId, value: 2 });
      const [first] = await relationsFrom(relatorId);

      await new Promise((r) => setTimeout(r, 10));
      await updateRelationValue({ relatorId, relateeId, value: 4 });

      const rows = await relationsFrom(relatorId);
      expect(rows).toHaveLength(1);
      expect(rows[0].value).toBe(4);
      expect(rows[0].updatedAt.getTime()).toBeGreaterThan(first.updatedAt.getTime());
    });

    it("flips isHint to false on confirmation while preserving hintedBy", async () => {
      const hinterId = await createUser();
      await insertHint(relatorId, relateeId, hinterId);

      expect(await updateRelationValue({ relatorId, relateeId, value: 2 })).toEqual({ ok: true });
      expect((await relationsFrom(relatorId))[0]).toMatchObject({ value: 2, isHint: false, hintedBy: hinterId });
    });

    it("rejects self-relating before hitting the DB constraint", async () => {
      expect(await updateRelationValue({ relatorId, relateeId: relatorId, value: 3 })).toEqual({
        error: "self_relating",
      });
    });

    it("rejects relating to a non-existent ratee", async () => {
      expect(await updateRelationValue({ relatorId, relateeId: randomUUID(), value: 3 })).toEqual({
        error: "relatee_not_found",
      });
    });
  });

  describe("getRelationValue", () => {
    it("returns the value of a confirmed relation, and null when none exists", async () => {
      expect(await getRelationValue({ relatorId, relateeId })).toBeNull();
      await updateRelationValue({ relatorId, relateeId, value: 3 });
      expect(await getRelationValue({ relatorId, relateeId })).toBe(3);
    });

    it("is directional — does not read the reverse edge", async () => {
      await updateRelationValue({ relatorId: relateeId, relateeId: relatorId, value: 4 });
      expect(await getRelationValue({ relatorId, relateeId })).toBeNull();
    });

    it("ignores hint rows (value-less, isHint=true)", async () => {
      await insertHint(relatorId, relateeId, relateeId);
      expect(await getRelationValue({ relatorId, relateeId })).toBeNull();
    });
  });

  describe("deleteRelationValue", () => {
    it("removes a confirmed relationship", async () => {
      await updateRelationValue({ relatorId, relateeId, value: 3 });
      expect(await deleteRelationValue({ relatorId, relateeId })).toEqual({ ok: true, deleted: true });
      expect(await relationsFrom(relatorId)).toHaveLength(0);
    });

    it("is idempotent — deleting an absent relation reports deleted=false, not an error", async () => {
      expect(await deleteRelationValue({ relatorId, relateeId })).toEqual({ ok: true, deleted: false });
    });

    it("leaves a pending hint untouched (scoped to isHint=false)", async () => {
      await insertHint(relatorId, relateeId, relateeId);
      expect(await deleteRelationValue({ relatorId, relateeId })).toEqual({ ok: true, deleted: false });
      expect((await relationsFrom(relatorId))[0].isHint).toBe(true);
    });

    it("is directional — does not delete the reverse edge", async () => {
      await updateRelationValue({ relatorId: relateeId, relateeId: relatorId, value: 4 });
      expect(await deleteRelationValue({ relatorId, relateeId })).toEqual({ ok: true, deleted: false });
      expect(await relationsFrom(relateeId)).toHaveLength(1);
    });
  });
});

describe("getRelationSuggestions", () => {
  let me: string;
  const feedFor = async (id = me) => {
    const feed = await getRelationSuggestions(id);
    return { ...feed, all: [...feed.suggestions, ...feed.otherMembers] };
  };
  const setLastUpdatedWeb = (id: string, at: ReturnType<typeof sql>) =>
    db.update(profiles).set({ lastUpdatedWeb: at }).where(eq(profiles.id, id));

  beforeEach(async () => {
    me = await createUser({ displayName: "Me" });
  });

  // Asserts on the test's own ids, not lengths: seeded e2e profiles can
  // surface through sources 4 and 5.
  it("a fresh user gets no person-targeted signals (sources 1–3) of their own", async () => {
    const { suggestions } = await feedFor();
    expect(suggestions.filter((c) => ["addedYou", "hint", "viaInviter"].includes(c.reason.type))).toEqual([]);
  });

  it("source 1 — surfaces people who rated me, without their value (soft-hide)", async () => {
    const them = await createUser({ displayName: "Them" });
    await updateRelationValue({ relatorId: them, relateeId: me, value: 4 });
    const card = (await feedFor()).suggestions.find((c) => c.id === them);
    expect(card?.reason).toEqual({ type: "addedYou" });
    // No value field anywhere on the card.
    expect(JSON.stringify(card)).not.toContain('"value"');
  });

  it("source 1 — excludes anyone I've already rated", async () => {
    const them = await createUser({ displayName: "Them" });
    await updateRelationValue({ relatorId: them, relateeId: me, value: 3 });
    await updateRelationValue({ relatorId: me, relateeId: them, value: 2 });
    expect((await feedFor()).all.find((c) => c.id === them)).toBeUndefined();
  });

  it("source 2 — surfaces pending hints with hintedBy attribution", async () => {
    const target = await createUser({ displayName: "Target" });
    const hinter = await createUser({ displayName: "Hinter" });
    await insertHint(me, target, hinter);
    expect((await feedFor()).suggestions.find((c) => c.id === target)?.reason).toEqual({
      type: "hint",
      hintedBy: { id: hinter, displayName: "Hinter", slug: null },
    });
  });

  it("source 3 — surfaces my inviter's higher-rated connections via attribution", async () => {
    const inviter = await createUser({ displayName: "Inviter" });
    const friend = await createUser({ displayName: "Friend" });
    const acquaintance = await createUser({ displayName: "Acquaintance" });
    await db.update(profiles).set({ referredBy: inviter }).where(eq(profiles.id, me));
    await updateRelationValue({ relatorId: inviter, relateeId: friend, value: 4 });
    await updateRelationValue({ relatorId: inviter, relateeId: acquaintance, value: 2 });

    const feed = await feedFor();
    expect(feed.suggestions.find((c) => c.id === friend)?.reason).toEqual({
      type: "viaInviter",
      inviter: { id: inviter, displayName: "Inviter", slug: null },
    });
    // Acquaintance (value < 3) doesn't qualify for source 3, so they
    // fall through to source 5 ("everybody else") and land in
    // otherMembers with the catch-all `member` reason.
    expect(feed.otherMembers.find((c) => c.id === acquaintance)?.reason).toEqual({ type: "member" });
  });

  it("doesn't name an inviter who is hidden, or suggest through them", async () => {
    const inviter = await createUser({ displayName: "Hidden Inviter", hidden: true });
    const friend = await createUser({ displayName: "Friend" });
    await db.update(profiles).set({ referredBy: inviter }).where(eq(profiles.id, me));
    await updateRelationValue({ relatorId: inviter, relateeId: friend, value: 4 });

    const feed = await feedFor();
    expect(JSON.stringify(feed)).not.toContain("Hidden Inviter");
    expect(feed.otherMembers.find((c) => c.id === friend)?.reason).toEqual({ type: "member" });
  });

  it("source 4 — surfaces members with last_updated_web more recent than mine", async () => {
    const recent = await createUser({ displayName: "Recent" });
    const stale = await createUser({ displayName: "Stale" });
    await setLastUpdatedWeb(me, sql`now() - interval '1 day'`);
    await setLastUpdatedWeb(recent, sql`now()`);
    await setLastUpdatedWeb(stale, sql`now() - interval '7 days'`);

    const feed = await feedFor();
    expect(feed.suggestions.find((c) => c.id === recent)?.reason).toEqual({ type: "recentlyActive" });
    // Stale (older than mine) falls through to source 5 and lands in
    // otherMembers as a plain `member` card.
    expect(feed.otherMembers.find((c) => c.id === stale)?.reason).toEqual({ type: "member" });
  });

  it("source 5 — everybody else lands in otherMembers as a `member` card", async () => {
    // No relation, no hint, no inviter, no last_updated_web bump — they
    // only qualify under source 5.
    const dormant = await createUser({ displayName: "Dormant" });
    const feed = await feedFor();
    expect(feed.suggestions.find((c) => c.id === dormant)).toBeUndefined();
    expect(feed.otherMembers.find((c) => c.id === dormant)?.reason).toEqual({ type: "member" });
  });

  it("a single person never appears twice — highest-priority source wins", async () => {
    const them = await createUser({ displayName: "Them" });
    // They rated me (source 1), and they're recently active (source 4).
    await updateRelationValue({ relatorId: them, relateeId: me, value: 4 });
    await setLastUpdatedWeb(them, sql`now()`);
    await setLastUpdatedWeb(me, sql`now() - interval '1 day'`);

    const feed = await feedFor();
    expect(feed.all.filter((c) => c.id === them)).toHaveLength(1);
    // Source 1 wins.
    expect(feed.suggestions[0]).toMatchObject({ id: them, reason: { type: "addedYou" } });
  });

  it("excludes self under all sources", async () => {
    await setLastUpdatedWeb(me, sql`now()`);
    expect((await feedFor()).all.map((c) => c.id)).not.toContain(me);
  });

  it.each([
    ["source 1 — addedYou", true],
    ["source 5 — everyoneElse", false],
  ])("%s skips hidden profiles", async (_label, rated) => {
    const visibleOther = await createUser({ displayName: "Visible" });
    const hiddenOther = await createUser({ displayName: "Hidden", hidden: true });
    if (rated) {
      await updateRelationValue({ relatorId: visibleOther, relateeId: me, value: 3 });
      await updateRelationValue({ relatorId: hiddenOther, relateeId: me, value: 4 });
    }
    const ids = (await feedFor()).all.map((c) => c.id);
    expect(ids).toContain(visibleOther);
    expect(ids).not.toContain(hiddenOther);
  });
});

describe("materializeInviteRelations", () => {
  let inviter: string;
  let redeemer: string;
  let h1: string;
  let h2: string;
  const materialize = (inviteId: string, opts: { inviterId?: string | null; relationValue?: number | null } = {}) =>
    materializeInviteRelations(db, {
      inviteId,
      inviterId: opts.inviterId === undefined ? inviter : opts.inviterId,
      redeemerId: redeemer,
      relationValue: opts.relationValue ?? null,
    });
  const relationsTo = (relateeId: string) => db.select().from(relations).where(eq(relations.relateeId, relateeId));

  beforeEach(async () => {
    inviter = await createUser({ displayName: "Inviter" });
    redeemer = await createUser({ displayName: "Redeemer" });
    h1 = await createUser({ displayName: "H1" });
    h2 = await createUser({ displayName: "H2" });
  });

  it("inserts a confirmed inviter→redeemer relationship from creator_value", async () => {
    await materialize((await mintInvite(inviter)).id, { relationValue: 3 });
    const [rel] = await db
      .select()
      .from(relations)
      .where(and(eq(relations.relatorId, inviter), eq(relations.relateeId, redeemer)));
    expect(rel).toMatchObject({ value: 3, isHint: false });
  });

  it("inserts pending hint rows for each invite_hints row, redeemer→ratee, hintedBy=inviter", async () => {
    const invite = await mintInvite(inviter, { hints: [h1, h2] });
    expect(invite.hintCount).toBe(2);
    await materialize(invite.id);

    const rels = await relationsFrom(redeemer);
    expect(rels.map((r) => r.relateeId).sort()).toEqual([h1, h2].sort());
    for (const rel of rels) expect(rel).toMatchObject({ isHint: true, value: null, hintedBy: inviter });
  });

  it("does nothing when creator_value is null and there are no hints", async () => {
    await materialize((await mintInvite(inviter)).id);
    expect(await relationsFrom(redeemer)).toEqual([]);
  });

  it("skips hint rows that point at the redeemer (no relations_no_self violation)", async () => {
    const { id } = await mintInvite(inviter);
    // Bypass the API validator to construct the pathological row.
    await db.insert(inviteHints).values({ inviteId: id, relateeId: redeemer });

    await expect(materialize(id)).resolves.toBeUndefined();
    expect(await relationsFrom(redeemer)).toEqual([]);
  });

  it("rolls back materialized rows when the surrounding transaction fails", async () => {
    const { id } = await mintInvite(inviter, { hints: [h1, h2] });

    await expect(
      db.transaction(async (tx) => {
        await materializeInviteRelations(tx, {
          inviteId: id,
          inviterId: inviter,
          redeemerId: redeemer,
          relationValue: 3,
        });
        // Sanity: the rows are visible inside the open tx.
        const inside = await tx.select().from(relations).where(eq(relations.relateeId, redeemer));
        expect(inside.length).toBeGreaterThan(0);
        throw new Error("simulated failure after materialization");
      }),
    ).rejects.toThrow("simulated failure");

    // After rollback, none of the materialized rows are visible.
    expect(await relationsTo(redeemer)).toEqual([]);
    expect(await relationsFrom(redeemer)).toEqual([]);
  });

  it("skips creator_value materialization when inviterId is null", async () => {
    await materialize((await mintInvite(inviter)).id, { inviterId: null, relationValue: 3 });
    expect(await relationsTo(redeemer)).toEqual([]);
  });
});

describe("/api/relations/value/:relateeId", () => {
  let me: string;
  let other: string;
  const url = (relateeId: string) => `/api/relations/value/${relateeId}`;
  const get = (relateeId: string) => app.request(url(relateeId));
  const put = (relateeId: string, body: unknown) => app.request(url(relateeId), jsonInit("PUT", body));
  const del = (relateeId: string) => app.request(url(relateeId), { method: "DELETE" });

  beforeEach(async () => {
    me = await createUser();
    other = await createUser();
    authAs(me);
  });

  it("GET returns the value of an existing relation, or null", async () => {
    let res = await get(other);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ value: null });

    await updateRelationValue({ relatorId: me, relateeId: other, value: 2 });
    res = await get(other);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ value: 2 });
  });

  it("PUT rates a member and returns 200", async () => {
    expect((await put(other, { value: 3 })).status).toBe(200);
    expect((await relationsFrom(me))[0].value).toBe(3);
  });

  it("PUT rejects a value outside 1..4", async () => {
    for (const value of [0, 5, "3"]) expect((await put(other, { value })).status).toBe(400);
  });

  it("PUT rejects self-relating and 404s on a non-existent ratee", async () => {
    const res = await put(me, { value: 3 });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("self_relating");
    expect((await put(randomUUID(), { value: 3 })).status).toBe(404);
  });

  it("rejects a malformed UUID in the path", async () => {
    expect((await get("not-a-uuid")).status).toBe(400);
    expect((await put("not-a-uuid", { value: 3 })).status).toBe(400);
    expect((await del("not-a-uuid")).status).toBe(400);
  });

  it("DELETE removes the caller's relationship, and is idempotent", async () => {
    await updateRelationValue({ relatorId: me, relateeId: other, value: 3 });
    expect((await del(other)).status).toBe(200);
    expect(await relationsFrom(me)).toHaveLength(0);
    expect((await del(other)).status).toBe(200);
  });

  it("DELETE only deletes the caller's own outgoing edge", async () => {
    // other → me exists; me deleting "other" must not touch it, since the
    // route fixes relatorId to the authed user.
    await updateRelationValue({ relatorId: other, relateeId: me, value: 4 });
    expect((await del(other)).status).toBe(200);
    expect(await relationsFrom(other)).toHaveLength(1);
  });
});

describe("GET /api/relations/candidates", () => {
  it("returns the soft-hidden addedYou attribution", async () => {
    const me = await createUser();
    const them = await createUser({ displayName: "Them" });
    await updateRelationValue({ relatorId: them, relateeId: me, value: 4 });

    authAs(me);
    const res = await app.request("/api/relations/candidates");
    expect(res.status).toBe(200);
    const card = (await res.json()).suggestions.find((c: { id: string }) => c.id === them);
    expect(card?.reason).toEqual({ type: "addedYou" });
    // No value field anywhere on the soft-hidden card.
    expect(JSON.stringify(card)).not.toContain('"value"');
  });
});

describe("/api/relations/hint (admin-only)", () => {
  let admin: string;
  let nonAdmin: string;
  let relator: string;
  let target: string;
  const post = (body: unknown) => app.request("/api/relations/hint", jsonInit("POST", body));
  const del = () => app.request(`/api/relations/hint/${relator}/${target}`, { method: "DELETE" });

  beforeEach(async () => {
    admin = await createUser({ isAdmin: true });
    nonAdmin = await createUser();
    relator = await createUser();
    target = await createUser();
  });

  it("POST creates a hint when admin", async () => {
    authAs(admin);
    expect((await post({ relatorId: relator, relateeId: target })).status).toBe(201);
    expect((await relationsFrom(relator))[0]).toMatchObject({ isHint: true, value: null, hintedBy: admin });
  });

  it("POST 404s when non-admin", async () => {
    authAs(nonAdmin);
    expect((await post({ relatorId: relator, relateeId: target })).status).toBe(404);
  });

  it("POST 400s on self-relating, and 404s when the relator or relatee profile is missing", async () => {
    authAs(admin);
    expect((await post({ relatorId: relator, relateeId: relator })).status).toBe(400);
    expect((await post({ relatorId: randomUUID(), relateeId: target })).status).toBe(404);
  });

  it("DELETE deletes a hint when admin", async () => {
    await insertHint(relator, target, admin);
    authAs(admin);
    expect((await del()).status).toBe(200);
    expect(await relationsFrom(relator)).toEqual([]);
  });

  it("DELETE refuses to delete a confirmed relationship (404)", async () => {
    await updateRelationValue({ relatorId: relator, relateeId: target, value: 3 });
    authAs(admin);
    expect((await del()).status).toBe(404);
    expect(await relationsFrom(relator)).toHaveLength(1);
  });

  it("DELETE 404s when non-admin", async () => {
    await insertHint(relator, target, admin);
    authAs(nonAdmin);
    expect((await del()).status).toBe(404);
  });
});
