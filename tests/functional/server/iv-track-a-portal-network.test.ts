import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockedProgramRef: { current: { id: string; slug: string; name: string } | null } = { current: null };

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

vi.mock("@/server/iv/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/iv/access")>();
  return {
    ...actual,
    resolveIVProgram: vi.fn(async () => mockedProgramRef.current),
  };
});

import app from "@/server/api";
import { db } from "@/server/db";
import {
  ivEntities,
  ivEntityMembers,
  ivEntityRelations,
  ivProfileExtensions,
  ivTransactions,
  profilePrograms,
  relations,
} from "@/server/schema";

import { authAs, cleanup, createProgram, createUser } from "./helpers";

describe("Intentional Ventures (IV) Track A — Portal, Dashboard & Network Map", () => {
  let ivAdminUser: string;
  let ivMemberA: string;
  let ivMemberB: string;
  let hiddenIvMember: string;
  let nonParticipantUser: string;
  let ivProgramId: string;
  let ivProgramSlug: string;

  const uniqueSlug = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

  beforeEach(async () => {
    ivAdminUser = await createUser({ displayName: "IV Admin A", slug: uniqueSlug("iv-admin") });
    ivMemberA = await createUser({ displayName: "IV Member Alice", slug: uniqueSlug("iv-alice") });
    ivMemberB = await createUser({ displayName: "IV Member Bob", slug: uniqueSlug("iv-bob") });
    hiddenIvMember = await createUser({ displayName: "Hidden IVer", slug: uniqueSlug("iv-hidden"), hidden: true });
    nonParticipantUser = await createUser({ displayName: "Outside IS Member", slug: uniqueSlug("is-outside") });

    ivProgramSlug = uniqueSlug("iv-track-a");
    ivProgramId = await createProgram({
      slug: ivProgramSlug,
      name: "Intentional Ventures Track A Test",
    });
    mockedProgramRef.current = { id: ivProgramId, slug: ivProgramSlug, name: "Intentional Ventures Track A Test" };

    await db.insert(profilePrograms).values([
      { profileId: ivAdminUser, programId: ivProgramId },
      { profileId: ivMemberA, programId: ivProgramId },
      { profileId: ivMemberB, programId: ivProgramId },
      { profileId: hiddenIvMember, programId: ivProgramId },
    ]);

    await db.insert(ivProfileExtensions).values({
      profileId: ivAdminUser,
      programId: ivProgramId,
      ivRole: "admin",
    });
  });

  afterEach(async () => {
    mockedProgramRef.current = null;
    await cleanup();
  });

  it("persists customized dashboard widgets for IV participants and rejects non-participants with 403", async () => {
    const customWidgets = [
      { id: "w-callout", type: "markdown_callout", title: "Focus", config: { body: "Q4 Goals", tone: "accent" } },
      { id: "w-glance", type: "at_a_glance", title: "IV At-a-Glance", config: { showFinancials: false } },
    ];

    authAs(null);
    const unauthRes = await app.request("/api/iv/portal/dashboard", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ widgets: customWidgets }),
    });
    expect(unauthRes.status).toBe(401);

    authAs(nonParticipantUser);
    const forbiddenRes = await app.request("/api/iv/portal/dashboard", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ widgets: customWidgets }),
    });
    expect(forbiddenRes.status).toBe(403);

    authAs(ivMemberA);
    const invalidRes = await app.request("/api/iv/portal/dashboard", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ widgets: [{ id: "bad", type: "nonexistent_widget", config: {} }] }),
    });
    expect(invalidRes.status).toBe(400);

    const okRes = await app.request("/api/iv/portal/dashboard", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ widgets: customWidgets }),
    });
    expect(okRes.status).toBe(200);
    const saved = (await okRes.json()) as { widgets: Array<{ id: string; type: string }> };
    expect(saved.widgets.map((w) => w.id)).toEqual(["w-callout", "w-glance"]);

    const portalRes = await app.request("/api/iv/portal");
    expect(portalRes.status).toBe(200);
    const portal = (await portalRes.json()) as {
      dashboardWidgets: Array<{ id: string; type: string; config: Record<string, unknown> }>;
    };
    expect(portal.dashboardWidgets.map((w) => w.id)).toEqual(["w-callout", "w-glance"]);
    expect(portal.dashboardWidgets[1].config).toEqual({ showFinancials: false });
  });

  it("filters /api/iv/portal/network to IV participants, excludes hidden/unconfirmed edges, and scopes by entityId", async () => {
    const [fund] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "fund",
        slug: uniqueSlug("network-fund"),
        title: "Network Fund",
        stage: "active",
        visibility: "iv_internal",
      })
      .returning({ id: ivEntities.id });

    const [privateVenture] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "venture",
        slug: uniqueSlug("private-venture"),
        title: "Secret Venture",
        stage: "idea",
        visibility: "private",
        createdBy: ivAdminUser,
      })
      .returning({ id: ivEntities.id });

    await db.insert(ivEntityMembers).values([
      { entityId: fund.id, profileId: ivMemberA, role: "owner" },
      { entityId: fund.id, profileId: ivMemberB, role: "member" },
      { entityId: privateVenture.id, profileId: ivAdminUser, role: "owner" },
    ]);

    await db.insert(relations).values([
      // Confirmed edge between two active IV participants
      { relatorId: ivMemberA, relateeId: ivMemberB, value: 3 },
      // Confirmed edge from IV participant to outside non-participant (must be excluded)
      { relatorId: ivMemberA, relateeId: nonParticipantUser, value: 4 },
      // Confirmed edge touching hidden profile (must be excluded)
      { relatorId: ivMemberA, relateeId: hiddenIvMember, value: 2 },
      // Unconfirmed hint between IV participants (must be excluded)
      { relatorId: ivMemberB, relateeId: ivAdminUser, value: null, isHint: true },
    ]);

    authAs(ivMemberA);

    const invalidUuidRes = await app.request("/api/iv/portal/network?entityId=not-a-uuid");
    expect(invalidUuidRes.status).toBe(400);

    const allRes = await app.request("/api/iv/portal/network");
    expect(allRes.status).toBe(200);
    const allGraph = (await allRes.json()) as {
      viewerId: string;
      rootId: string;
      nodes: Array<{ id: string }>;
      edges: Array<{ relatorId: string; relateeId: string; value: number }>;
      entities: Array<{ id: string; memberCount: number }>;
    };

    const allNodeIds = allGraph.nodes.map((n) => n.id);
    expect(allGraph.viewerId).toBe(ivMemberA);
    expect(allGraph.rootId).toBe(ivMemberA);
    expect(allNodeIds).toContain(ivMemberA);
    expect(allNodeIds).toContain(ivMemberB);
    expect(allNodeIds).toContain(ivAdminUser);
    expect(allNodeIds).not.toContain(hiddenIvMember);
    expect(allNodeIds).not.toContain(nonParticipantUser);
    expect(allGraph.edges).toEqual([{ relatorId: ivMemberA, relateeId: ivMemberB, value: 3 }]);
    expect(allGraph.entities.map((e) => e.id)).toEqual([fund.id]);

    // Filter to fund (Alice + Bob only)
    const fundRes = await app.request(`/api/iv/portal/network?entityId=${fund.id}`);
    expect(fundRes.status).toBe(200);
    const fundGraph = (await fundRes.json()) as typeof allGraph;
    expect(fundGraph.nodes.map((n) => n.id).sort()).toEqual([ivMemberA, ivMemberB].sort());
    expect(fundGraph.rootId).toBe(ivMemberA);
    expect(fundGraph.edges).toEqual([{ relatorId: ivMemberA, relateeId: ivMemberB, value: 3 }]);

    // When viewer (ivAdminUser) is not in fund, rootId falls back to first member in entity
    authAs(ivAdminUser);
    const adminScopedRes = await app.request(`/api/iv/portal/network?entityId=${fund.id}`);
    expect(adminScopedRes.status).toBe(200);
    const adminScoped = (await adminScopedRes.json()) as typeof allGraph;
    expect([ivMemberA, ivMemberB]).toContain(adminScoped.rootId);
    expect(adminScoped.nodes.map((n) => n.id).sort()).toEqual([ivMemberA, ivMemberB].sort());

    // Private entity invisible to ivMemberA yields empty subgraph
    authAs(ivMemberA);
    const hiddenEntityRes = await app.request(`/api/iv/portal/network?entityId=${privateVenture.id}`);
    expect(hiddenEntityRes.status).toBe(200);
    const hiddenEntityGraph = (await hiddenEntityRes.json()) as typeof allGraph;
    expect(hiddenEntityGraph.nodes).toEqual([]);
    expect(hiddenEntityGraph.edges).toEqual([]);
  });

  it("computes live ledger and relation totals on /api/iv/portal", async () => {
    const [fund] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "fund",
        slug: uniqueSlug("ledger-fund"),
        title: "Live Ledger Fund",
        stage: "active",
        visibility: "iv_internal",
        metadata: { totalCommitted: 9999, currency: "USD" },
      })
      .returning({ id: ivEntities.id });

    const [venture] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "venture",
        slug: uniqueSlug("ledger-venture"),
        title: "Live Venture",
        stage: "active",
        visibility: "iv_internal",
      })
      .returning({ id: ivEntities.id });

    await db.insert(ivEntityMembers).values([
      { entityId: fund.id, profileId: ivMemberA, role: "owner" },
      { entityId: venture.id, profileId: ivMemberA, role: "owner" },
    ]);

    await db.insert(ivEntityRelations).values({
      sourceEntityId: venture.id,
      targetEntityId: fund.id,
      relationType: "funded_by",
      amount: "15000.00",
      status: "approved",
    });

    await db.insert(ivTransactions).values([
      {
        programId: ivProgramId,
        transactionType: "inflow_donation",
        isPhysicalMovement: true,
        amount: "50000.00",
        targetEntityId: fund.id,
      },
      {
        programId: ivProgramId,
        transactionType: "disbursement",
        isPhysicalMovement: true,
        amount: "10000.00",
        sourceEntityId: fund.id,
        targetEntityId: venture.id,
      },
      {
        programId: ivProgramId,
        transactionType: "return_unspent",
        isPhysicalMovement: true,
        amount: "2000.00",
        sourceEntityId: venture.id,
        targetEntityId: fund.id,
      },
    ]);

    authAs(ivMemberA);
    const portalRes = await app.request("/api/iv/portal");
    expect(portalRes.status).toBe(200);
    const portal = (await portalRes.json()) as {
      stats: { totalCommitted: number; totalAllocated: number; totalDisbursed: number };
      myEntities: Array<{
        id: string;
        entityType: string;
        financials?: { committed: number; allocated: number; disbursed: number; remaining: number };
        approvedFunding?: number;
        disbursedFunding?: number;
      }>;
    };

    expect(portal.stats.totalCommitted).toBe(50000);
    expect(portal.stats.totalAllocated).toBe(15000);
    expect(portal.stats.totalDisbursed).toBe(8000);

    const fundEntity = portal.myEntities.find((e) => e.id === fund.id);
    expect(fundEntity?.financials).toEqual({
      committed: 50000,
      allocated: 15000,
      disbursed: 8000,
      remaining: 35000,
      targetAmount: 9999,
      currency: "USD",
    });

    const ventureEntity = portal.myEntities.find((e) => e.id === venture.id);
    expect(ventureEntity?.approvedFunding).toBe(15000);
    expect(ventureEntity?.disbursedFunding).toBe(8000);
  });
});
