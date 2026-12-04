import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const activeProgramRef: { current: { id: string; slug: string; name: string } | null } = {
  current: null,
};

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

vi.mock(import("@/server/iv/access"), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    resolveIVProgram: vi.fn(async () => activeProgramRef.current ?? actual.resolveIVProgram()),
  };
});

import { INTENTIONAL_VENTURES_FEATURE } from "@/lib/program-features";
import app from "@/server/api";
import { db } from "@/server/db";
import {
  ivEntities,
  ivEntityMembers,
  ivEntityVersions,
  ivProfileExtensions,
  profilePrograms,
  programFeatures,
} from "@/server/schema";

import { authAs, cleanup, createProgram, createUser, jsonInit } from "./helpers";

describe("Track F: IV System, Dual-Layer Treasury & Admin API", () => {
  let ivAdminUser: string;
  let fundOwnerUser: string;
  let ivMemberUser: string;
  let nonParticipantUser: string;
  let ivProgramId: string;
  let fundAId: string;
  let ventureVId: string;

  const uniqueSlug = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

  beforeEach(async () => {
    ivAdminUser = await createUser({ displayName: "Track F Admin" });
    fundOwnerUser = await createUser({ displayName: "Track F Fund Host" });
    ivMemberUser = await createUser({ displayName: "Track F Member" });
    nonParticipantUser = await createUser({ displayName: "Track F Outside Member" });

    const ivProgramSlug = uniqueSlug("intentional-ventures");
    ivProgramId = await createProgram({
      slug: ivProgramSlug,
      name: "Intentional Ventures Track F",
    });
    activeProgramRef.current = {
      id: ivProgramId,
      slug: ivProgramSlug,
      name: "Intentional Ventures Track F",
    };

    await db.insert(programFeatures).values({
      programId: ivProgramId,
      featureKey: INTENTIONAL_VENTURES_FEATURE,
    });

    await db.insert(profilePrograms).values([
      { profileId: ivAdminUser, programId: ivProgramId },
      { profileId: fundOwnerUser, programId: ivProgramId },
      { profileId: ivMemberUser, programId: ivProgramId },
    ]);

    await db.insert(ivProfileExtensions).values([
      { profileId: ivAdminUser, programId: ivProgramId, ivRole: "admin" },
      { profileId: fundOwnerUser, programId: ivProgramId, ivRole: "member", headline: "Fund Steward" },
      { profileId: ivMemberUser, programId: ivProgramId, ivRole: "member" },
    ]);

    const [fundA] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "fund",
        slug: uniqueSlug("fund-alpha"),
        title: "Fund Alpha",
        stage: "active",
        visibility: "iv_internal",
        widgets: [{ id: "existing-fin", type: "financial_summary", title: "Financials", config: {} }],
      })
      .returning({ id: ivEntities.id });
    fundAId = fundA.id;

    const [ventureV] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "venture",
        slug: uniqueSlug("venture-beta"),
        title: "Venture Beta",
        stage: "active",
        visibility: "iv_internal",
        widgets: [],
      })
      .returning({ id: ivEntities.id });
    ventureVId = ventureV.id;

    await db.insert(ivEntityMembers).values([
      { entityId: fundAId, profileId: fundOwnerUser, role: "owner" },
      { entityId: fundAId, profileId: ivMemberUser, role: "member" },
      { entityId: ventureVId, profileId: ivMemberUser, role: "owner" },
    ]);
  });

  afterEach(async () => {
    activeProgramRef.current = null;
    await cleanup();
  });

  it("enforces POST /api/iv/treasury/transactions permissions and computes dual-layer breakdowns", async () => {
    // Non-participant gets 403
    authAs(nonParticipantUser);
    const outsiderRes = await app.request(
      "/api/iv/treasury/transactions",
      jsonInit("POST", {
        transactionType: "inflow_donation",
        isPhysicalMovement: true,
        amount: "1000.00",
        currency: "USD",
        targetEntityId: fundAId,
      }),
    );
    expect(outsiderRes.status).toBe(403);

    // Plain IV member (even if Fund member or Venture owner, not Fund host) gets 403
    authAs(ivMemberUser);
    const plainFundRes = await app.request(
      "/api/iv/treasury/transactions",
      jsonInit("POST", {
        transactionType: "disbursement",
        isPhysicalMovement: true,
        amount: "250.00",
        currency: "USD",
        sourceEntityId: fundAId,
        targetEntityId: ventureVId,
      }),
    );
    expect(plainFundRes.status).toBe(403);

    const plainVentureRes = await app.request(
      "/api/iv/treasury/transactions",
      jsonInit("POST", {
        transactionType: "inflow_donation",
        isPhysicalMovement: true,
        amount: "250.00",
        currency: "USD",
        targetEntityId: ventureVId,
      }),
    );
    expect(plainVentureRes.status).toBe(403);

    // IV Admin succeeds on top-level treasury inflow + conceptual allocation
    authAs(ivAdminUser);
    const adminInflowRes = await app.request(
      "/api/iv/treasury/transactions",
      jsonInit("POST", {
        transactionType: "inflow_donation",
        isPhysicalMovement: true,
        amount: "5000.00",
        currency: "USD",
        custodialAccountLabel: "Fiscal Sponsor Pool",
        stewardId: ivAdminUser,
        notes: "Initial donor gift, Q4",
      }),
    );
    expect(adminInflowRes.status).toBe(201);

    const adminAllocRes = await app.request(
      "/api/iv/treasury/transactions",
      jsonInit("POST", {
        transactionType: "conceptual_allocation",
        isPhysicalMovement: false,
        amount: "3000.00",
        currency: "USD",
        targetEntityId: fundAId,
        notes: "Earmark to Fund Alpha",
      }),
    );
    expect(adminAllocRes.status).toBe(201);

    // Invalid amount returns 400
    const badAmountRes = await app.request(
      "/api/iv/treasury/transactions",
      jsonInit("POST", {
        transactionType: "inflow_donation",
        isPhysicalMovement: true,
        amount: "0.00",
        currency: "USD",
      }),
    );
    expect(badAmountRes.status).toBe(400);

    // Fund owner succeeds when sourcing or targeting their Fund
    authAs(fundOwnerUser);
    const fundHostDisburseRes = await app.request(
      "/api/iv/treasury/transactions",
      jsonInit("POST", {
        transactionType: "disbursement",
        isPhysicalMovement: true,
        amount: "1200.50",
        currency: "USD",
        custodialAccountLabel: "Fiscal Sponsor Pool",
        stewardId: fundOwnerUser,
        sourceEntityId: fundAId,
        targetEntityId: ventureVId,
        notes: 'Milestone 1 "seed" payout',
      }),
    );
    expect(fundHostDisburseRes.status).toBe(201);

    // GET /api/iv/treasury checks permissions and returns computed custodialAccounts & fundFlows
    const hostGetRes = await app.request("/api/iv/treasury");
    expect(hostGetRes.status).toBe(200);
    const hostData = (await hostGetRes.json()) as {
      canRecordTransactions: boolean;
      treasury: {
        totalInflows: number;
        totalConceptualAllocated: number;
        totalDisbursed: number;
        physicalBalance: number;
        transactions: Array<{ id: string }>;
      };
      custodialAccounts: Array<{
        label: string;
        inflows: number;
        disbursements: number;
        netBalance: number;
      }>;
      fundFlows: Array<{
        fundId: string;
        conceptualAllocated: number;
        disbursed: number;
        remaining: number;
        ventureFlows: Array<{ ventureId: string; disbursed: number }>;
      }>;
    };

    expect(hostData.canRecordTransactions).toBe(true);
    expect(hostData.treasury.totalInflows).toBe(5000);
    expect(hostData.treasury.totalConceptualAllocated).toBe(3000);
    expect(hostData.treasury.totalDisbursed).toBe(1200.5);
    expect(hostData.treasury.physicalBalance).toBe(3799.5);
    expect(hostData.treasury.transactions).toHaveLength(3);

    expect(hostData.custodialAccounts).toEqual([
      expect.objectContaining({
        label: "Fiscal Sponsor Pool",
        inflows: 5000,
        disbursements: 1200.5,
        netBalance: 3799.5,
      }),
    ]);

    expect(hostData.fundFlows).toEqual([
      expect.objectContaining({
        fundId: fundAId,
        conceptualAllocated: 3000,
        disbursed: 1200.5,
        remaining: 1799.5,
        ventureFlows: [
          expect.objectContaining({
            ventureId: ventureVId,
            disbursed: 1200.5,
          }),
        ],
      }),
    ]);

    // Plain member sees treasury read-only with canRecordTransactions === false
    authAs(ivMemberUser);
    const memberGetRes = await app.request("/api/iv/treasury");
    expect(memberGetRes.status).toBe(200);
    const memberData = (await memberGetRes.json()) as { canRecordTransactions: boolean };
    expect(memberData.canRecordTransactions).toBe(false);
  });

  it("exports RFC-4180 CSV from GET /api/iv/treasury/export.csv", async () => {
    authAs(ivAdminUser);
    await app.request(
      "/api/iv/treasury/transactions",
      jsonInit("POST", {
        transactionType: "inflow_donation",
        isPhysicalMovement: true,
        amount: "750.00",
        currency: "USD",
        custodialAccountLabel: "Mercury, Ops",
        notes: 'Memo with "quotes", and comma',
      }),
    );

    authAs(nonParticipantUser);
    expect((await app.request("/api/iv/treasury/export.csv")).status).toBe(403);

    authAs(ivMemberUser);
    const csvRes = await app.request("/api/iv/treasury/export.csv");
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(csvRes.headers.get("content-disposition")).toBe('attachment; filename="iv-treasury-ledger.csv"');

    const body = await csvRes.text();
    const lines = body.trim().split("\r\n");
    expect(lines[0]).toBe(
      "occurred_at,type,layer,amount,currency,custodial_account,steward,source_entity,target_entity,notes",
    );
    expect(lines[1]).toContain("inflow_donation,physical,750.00,USD,");
    expect(lines[1]).toContain('"Mercury, Ops"');
    expect(lines[1]).toContain('"Memo with ""quotes"", and comma"');
  });

  it("manages IV member enrollment and roles via /api/iv/treasury/admin/members", async () => {
    authAs(ivMemberUser);
    expect((await app.request("/api/iv/treasury/admin/members")).status).toBe(403);
    expect(
      (
        await app.request(
          "/api/iv/treasury/admin/members",
          jsonInit("POST", { profileId: nonParticipantUser, ivRole: "member" }),
        )
      ).status,
    ).toBe(403);

    authAs(ivAdminUser);
    const listBefore = await app.request("/api/iv/treasury/admin/members");
    expect(listBefore.status).toBe(200);
    const beforeBody = (await listBefore.json()) as { members: Array<{ id: string; ivRole: string }> };
    expect(beforeBody.members.map((m) => m.id)).not.toContain(nonParticipantUser);

    // Enroll nonParticipantUser into IV
    const enrollRes = await app.request(
      "/api/iv/treasury/admin/members",
      jsonInit("POST", {
        profileId: nonParticipantUser,
        ivRole: "member",
        headline: "New Venture Lead",
      }),
    );
    expect(enrollRes.status).toBe(200);
    const enrolled = (await enrollRes.json()) as {
      member: { id: string; ivRole: string; headline: string | null; avatarUrl: string | null };
    };
    expect(enrolled.member).toMatchObject({
      id: nonParticipantUser,
      ivRole: "member",
      headline: "New Venture Lead",
    });

    // Promote to admin
    const patchRes = await app.request(
      `/api/iv/treasury/admin/members/${nonParticipantUser}`,
      jsonInit("PATCH", { ivRole: "admin" }),
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { member: { ivRole: string } };
    expect(patched.member.ivRole).toBe("admin");

    // Newly promoted IV Admin can now access admin members list
    authAs(nonParticipantUser);
    const newAdminList = await app.request("/api/iv/treasury/admin/members");
    expect(newAdminList.status).toBe(200);
  });

  it("injects widgets globally without duplicating and records iv_entity_versions snapshots", async () => {
    const [fundB] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "fund",
        slug: uniqueSlug("fund-beta"),
        title: "Fund Beta",
        bodyMarkdown: "Original fund body",
        stage: "active",
        visibility: "iv_internal",
        widgets: [],
      })
      .returning({ id: ivEntities.id });

    const [archivedFund] = await db
      .insert(ivEntities)
      .values({
        programId: ivProgramId,
        entityType: "fund",
        slug: uniqueSlug("fund-archived"),
        title: "Archived Fund",
        stage: "closed",
        visibility: "iv_internal",
        archivedAt: new Date(),
        widgets: [],
      })
      .returning({ id: ivEntities.id });

    authAs(ivMemberUser);
    const forbiddenRes = await app.request(
      "/api/iv/treasury/admin/inject-widget",
      jsonInit("POST", { entityType: "fund", widgetType: "decision_log" }),
    );
    expect(forbiddenRes.status).toBe(403);

    authAs(ivAdminUser);
    // First run adds decision_log to Fund Alpha and Fund Beta (skips Archived Fund and Venture Beta)
    const firstRun = await app.request(
      "/api/iv/treasury/admin/inject-widget",
      jsonInit("POST", { entityType: "fund", widgetType: "decision_log", title: "Governance Log" }),
    );
    expect(firstRun.status).toBe(200);
    expect(await firstRun.json()).toEqual({ updatedCount: 2 });

    const [fundARow] = await db.select().from(ivEntities).where(eq(ivEntities.id, fundAId));
    const [fundBRow] = await db.select().from(ivEntities).where(eq(ivEntities.id, fundB.id));
    const [archivedRow] = await db.select().from(ivEntities).where(eq(ivEntities.id, archivedFund.id));

    expect(fundARow.widgets).toHaveLength(2);
    expect(fundARow.widgets[1]).toMatchObject({ type: "decision_log", title: "Governance Log" });
    expect(fundBRow.widgets).toHaveLength(1);
    expect(fundBRow.widgets[0]).toMatchObject({ type: "decision_log", title: "Governance Log" });
    expect(archivedRow.widgets).toHaveLength(0);

    // Pre-injection snapshots were recorded in iv_entity_versions
    const versionsA = await db.select().from(ivEntityVersions).where(eq(ivEntityVersions.entityId, fundAId));
    const versionsB = await db.select().from(ivEntityVersions).where(eq(ivEntityVersions.entityId, fundB.id));
    expect(versionsA).toHaveLength(1);
    expect(versionsA[0].widgets).toHaveLength(1);
    expect(versionsB).toHaveLength(1);
    expect(versionsB[0].widgets).toHaveLength(0);
    expect(versionsB[0].bodyMarkdown).toBe("Original fund body");

    // Second run is idempotent: updatedCount === 0, no duplicate widgets, no extra snapshots
    const secondRun = await app.request(
      "/api/iv/treasury/admin/inject-widget",
      jsonInit("POST", { entityType: "fund", widgetType: "decision_log", title: "Governance Log" }),
    );
    expect(secondRun.status).toBe(200);
    expect(await secondRun.json()).toEqual({ updatedCount: 0 });

    const [fundBAfterSecond] = await db.select().from(ivEntities).where(eq(ivEntities.id, fundB.id));
    const versionsBAfterSecond = await db
      .select()
      .from(ivEntityVersions)
      .where(eq(ivEntityVersions.entityId, fundB.id));
    expect(fundBAfterSecond.widgets).toHaveLength(1);
    expect(versionsBAfterSecond).toHaveLength(1);
  });
});
