import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

import app from "@/server/api";
import { db } from "@/server/db";
import { updateRelationValue } from "@/server/relations";
import { getPersonalWeb } from "@/server/relations-personal";
import { profiles, relations } from "@/server/schema";

import { authAs, cleanup, createUser } from "./helpers";

afterEach(cleanup);

const relate = (relatorId: string, relateeId: string, value: 1 | 2 | 3 | 4) =>
  updateRelationValue({ relatorId, relateeId, value });

describe("getPersonalWeb", () => {
  let center: string;
  let a: string;
  let b: string;
  const web = (opts: { incoming?: boolean; outgoing?: boolean; hops?: 1 | 2 } = {}) =>
    getPersonalWeb({
      centerId: center,
      includeIncoming: opts.incoming ?? false,
      includeOutgoing: opts.outgoing ?? true,
      hops: opts.hops ?? 1,
    });
  const nodeIds = async (sub: ReturnType<typeof web>) => new Set((await sub).nodes.map((n) => n.id));

  beforeEach(async () => {
    center = await createUser({ displayName: "Center" });
    a = await createUser({ displayName: "A" });
    b = await createUser({ displayName: "B" });
  });

  it("hops=1, outgoing only, no edges → just the center node", async () => {
    expect(await web()).toMatchObject({ nodes: [{ id: center }], edges: [] });
  });

  it("hops=1, outgoing only — returns my relationships", async () => {
    await relate(center, a, 3);
    await relate(center, b, 2);
    const sub = await web();
    expect(await nodeIds(web())).toEqual(new Set([center, a, b]));
    expect(sub.edges).toHaveLength(2);
    expect(sub.edges.every((e) => e.relatorId === center)).toBe(true);
  });

  it("hops=1, incoming only — returns relationships pointing at me", async () => {
    await relate(a, center, 3);
    const sub = await web({ incoming: true, outgoing: false });
    expect(await nodeIds(web({ incoming: true, outgoing: false }))).toEqual(new Set([center, a]));
    expect(sub.edges).toEqual([{ relatorId: a, relateeId: center, value: 3 }]);
  });

  it("paired counter-edges render asymmetry as two rows", async () => {
    await relate(center, a, 3);
    await relate(a, center, 1);
    const sub = await web({ incoming: true });
    expect(sub.edges.map((e) => `${e.relatorId === center ? "out" : "in"}:${e.value}`).sort()).toEqual([
      "in:1",
      "out:3",
    ]);
  });

  it("filters out hint rows entirely", async () => {
    await db.insert(relations).values({ relatorId: center, relateeId: a, value: null, isHint: true, hintedBy: b });
    expect(await web()).toMatchObject({ nodes: [{ id: center }], edges: [] });
  });

  it("hops=2 includes second-degree neighbors and their edges", async () => {
    const c = await createUser({ displayName: "C" });
    await relate(center, a, 3);
    await relate(a, c, 4);
    const sub = await web({ hops: 2 });
    expect(sub.nodes.map((n) => n.id)).toContain(c);
    expect(sub.edges).toContainEqual({ relatorId: a, relateeId: c, value: 4 });
  });

  it("renders gracefully at N=1 (just self, no edges)", async () => {
    expect(await web({ incoming: true, hops: 2 })).toMatchObject({ nodes: [{ id: center }], edges: [] });
  });

  it.each([
    ["hidden", { hidden: true }],
    ["deactivated", { deactivatedAt: new Date() }],
  ])("drops a %s neighbor and any edge touching it", async (_label, set) => {
    await relate(center, a, 3);
    await relate(center, b, 2);
    await db.update(profiles).set(set).where(eq(profiles.id, b));

    const sub = await web();
    expect(await nodeIds(web())).toEqual(new Set([center, a]));
    expect(sub.edges).toEqual([{ relatorId: center, relateeId: a, value: 3 }]);
  });

  it("hops=2 drops a hidden second-degree neighbor and the edge that reaches it", async () => {
    const c = await createUser({ displayName: "C", hidden: true });
    await relate(center, a, 3);
    await relate(a, c, 4);

    const sub = await web({ hops: 2 });
    expect(sub.nodes.map((n) => n.id)).not.toContain(c);
    expect(sub.edges.some((e) => e.relateeId === c)).toBe(false);
  });
});

describe("GET /api/relations/subgraph", () => {
  let me: string;
  let other: string;

  beforeEach(async () => {
    me = await createUser();
    other = await createUser({ displayName: "Other" });
    authAs(me);
  });

  it("default returns my outgoing first-hop subgraph", async () => {
    await relate(me, other, 2);
    const res = await app.request("/api/relations/subgraph");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ centerId: me, edges: [{ relatorId: me, relateeId: other, value: 2 }] });
  });

  it("query params widen the view", async () => {
    await relate(me, other, 2);
    await relate(other, me, 4);
    const body = await (await app.request("/api/relations/subgraph?in=true&hops=1")).json();
    expect(body.edges).toHaveLength(2);
  });
});
