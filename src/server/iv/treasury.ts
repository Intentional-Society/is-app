import { and, desc, eq, inArray, isNull } from "drizzle-orm";

import type { IVEntityMetadata, IVTransactionSummary, IVTransactionType, IVTreasurySummary } from "@/lib/iv/types";

import { db } from "../db";
import { profiles } from "../schema";
import { ivVisibleTo, type ResolvedIVViewer } from "./access";
import { ivEntities, ivEntityMembers, ivTransactions } from "./schema";

export type IVCustodialAccountSummary = {
  label: string;
  inflows: number;
  disbursements: number;
  returned: number;
  transfers: number;
  netBalance: number;
  currency: string;
  transactionCount: number;
};

export type IVVentureFlowSummary = {
  ventureId: string;
  slug: string;
  title: string;
  allocated: number;
  disbursed: number;
};

export type IVFundFlowSummary = {
  fundId: string;
  slug: string;
  title: string;
  currency: string;
  inflows: number;
  conceptualAllocated: number;
  totalPool: number;
  allocatedToVentures: number;
  disbursed: number;
  returned: number;
  remaining: number;
  ventureFlows: IVVentureFlowSummary[];
};

export type IVTreasuryOverview = {
  treasury: IVTreasurySummary;
  custodialAccounts: IVCustodialAccountSummary[];
  fundFlows: IVFundFlowSummary[];
  canRecordTransactions: boolean;
};

export type CreateIVTransactionInput = {
  transactionType: IVTransactionType;
  isPhysicalMovement: boolean;
  amount: string;
  currency: string;
  custodialAccountLabel?: string | null;
  stewardId?: string | null;
  sourceProfileId?: string | null;
  sourceEntityId?: string | null;
  targetEntityId?: string | null;
  notes?: string | null;
  occurredAt?: string | null;
};

// Stands in for a space the viewer can't open. Its money still counts.
const RESTRICTED_TITLE = "Restricted space";
const restricted = (id: string) => ({ id, slug: id, title: RESTRICTED_TITLE });

async function canViewerRecordAnyTransaction(viewer: ResolvedIVViewer): Promise<boolean> {
  if (viewer.isIVAdmin) return true;
  if (!viewer.programId || !viewer.userId || !viewer.isParticipant) return false;

  const hosted = await db
    .select({ id: ivEntities.id })
    .from(ivEntities)
    .innerJoin(ivEntityMembers, eq(ivEntityMembers.entityId, ivEntities.id))
    .where(
      and(
        eq(ivEntities.programId, viewer.programId),
        eq(ivEntities.entityType, "fund"),
        isNull(ivEntities.archivedAt),
        eq(ivEntityMembers.profileId, viewer.userId),
        inArray(ivEntityMembers.role, ["owner", "co_host"]),
      ),
    )
    .limit(1);

  return hosted.length > 0;
}

export async function getIVTreasurySummary(
  viewer: ResolvedIVViewer,
): Promise<IVTreasuryOverview | { error: "not_participant" }> {
  if (!viewer.isParticipant && !viewer.isIVAdmin) {
    return { error: "not_participant" };
  }

  if (!viewer.programId) {
    return {
      treasury: {
        totalInflows: 0,
        totalConceptualAllocated: 0,
        totalDisbursed: 0,
        totalReturned: 0,
        physicalBalance: 0,
        transactions: [],
      },
      custodialAccounts: [],
      fundFlows: [],
      canRecordTransactions: false,
    };
  }

  // Spaces the viewer can't open count in the totals but are never named.
  const [rows, visibleEntities, canRecordTransactions] = await Promise.all([
    db
      .select({
        tx: ivTransactions,
        stewardDisplayName: profiles.displayName,
        stewardSlug: profiles.slug,
      })
      .from(ivTransactions)
      .leftJoin(profiles, eq(profiles.id, ivTransactions.stewardId))
      .where(eq(ivTransactions.programId, viewer.programId))
      .orderBy(desc(ivTransactions.occurredAt), desc(ivTransactions.createdAt)),
    db
      .select({
        id: ivEntities.id,
        entityType: ivEntities.entityType,
        slug: ivEntities.slug,
        title: ivEntities.title,
        metadata: ivEntities.metadata,
        archivedAt: ivEntities.archivedAt,
      })
      .from(ivEntities)
      .where(and(eq(ivEntities.programId, viewer.programId), ivVisibleTo(viewer, ivEntities))),
    canViewerRecordAnyTransaction(viewer),
  ]);

  const entityMap = new Map<
    string,
    { id: string; entityType: string; slug: string; title: string; metadata: IVEntityMetadata }
  >();
  for (const e of visibleEntities) {
    entityMap.set(e.id, {
      id: e.id,
      entityType: e.entityType,
      slug: e.slug,
      title: e.title,
      metadata: (e.metadata ?? {}) as IVEntityMetadata,
    });
  }

  let totalInflows = 0;
  let totalConceptualAllocated = 0;
  let totalDisbursed = 0;
  let totalReturned = 0;

  const custodialMap = new Map<string, IVCustodialAccountSummary>();
  const fundInflowMap = new Map<string, number>();
  const fundConceptualInMap = new Map<string, number>();
  const fundAllocatedOutMap = new Map<string, number>();
  const fundDisbursedMap = new Map<string, number>();
  const fundReturnedMap = new Map<string, number>();
  const fundVentureMap = new Map<string, Map<string, IVVentureFlowSummary>>();

  const ensureVentureFlow = (fundId: string, ventureId: string): IVVentureFlowSummary | null => {
    const venture = entityMap.get(ventureId);
    if (!venture || venture.entityType === "fund") return null;
    let byVenture = fundVentureMap.get(fundId);
    if (!byVenture) {
      byVenture = new Map();
      fundVentureMap.set(fundId, byVenture);
    }
    let entry = byVenture.get(ventureId);
    if (!entry) {
      entry = {
        ventureId,
        slug: venture.slug,
        title: venture.title,
        allocated: 0,
        disbursed: 0,
      };
      byVenture.set(ventureId, entry);
    }
    return entry;
  };

  const allTransactions: IVTransactionSummary[] = rows.map(({ tx, stewardDisplayName, stewardSlug }) => {
    const amountNum = Number(tx.amount);
    if (Number.isFinite(amountNum)) {
      if (tx.transactionType === "inflow_donation") totalInflows += amountNum;
      else if (tx.transactionType === "conceptual_allocation") totalConceptualAllocated += amountNum;
      else if (tx.transactionType === "disbursement") totalDisbursed += amountNum;
      else if (tx.transactionType === "return_unspent") totalReturned += amountNum;

      if (tx.isPhysicalMovement) {
        const label = tx.custodialAccountLabel?.trim() || "Unassigned Custody";
        const current = custodialMap.get(label) ?? {
          label,
          inflows: 0,
          disbursements: 0,
          returned: 0,
          transfers: 0,
          netBalance: 0,
          currency: tx.currency,
          transactionCount: 0,
        };
        current.transactionCount += 1;
        if (tx.transactionType === "inflow_donation") {
          current.inflows += amountNum;
          current.netBalance += amountNum;
        } else if (tx.transactionType === "disbursement") {
          current.disbursements += amountNum;
          current.netBalance -= amountNum;
        } else if (tx.transactionType === "return_unspent") {
          current.returned += amountNum;
          current.netBalance += amountNum;
        } else if (tx.transactionType === "physical_transfer") {
          current.transfers += amountNum;
        }
        custodialMap.set(label, current);
      }

      const sourceEntity = tx.sourceEntityId ? entityMap.get(tx.sourceEntityId) : undefined;
      const targetEntity = tx.targetEntityId ? entityMap.get(tx.targetEntityId) : undefined;

      if (targetEntity?.entityType === "fund") {
        if (tx.transactionType === "inflow_donation" || tx.transactionType === "physical_transfer") {
          fundInflowMap.set(targetEntity.id, (fundInflowMap.get(targetEntity.id) ?? 0) + amountNum);
        } else if (tx.transactionType === "conceptual_allocation") {
          fundConceptualInMap.set(targetEntity.id, (fundConceptualInMap.get(targetEntity.id) ?? 0) + amountNum);
        } else if (tx.transactionType === "return_unspent") {
          fundReturnedMap.set(targetEntity.id, (fundReturnedMap.get(targetEntity.id) ?? 0) + amountNum);
          if (sourceEntity && sourceEntity.entityType !== "fund") {
            const vf = ensureVentureFlow(targetEntity.id, sourceEntity.id);
            if (vf) vf.disbursed -= amountNum;
          }
        }
      }

      if (sourceEntity?.entityType === "fund") {
        if (tx.transactionType === "conceptual_allocation") {
          fundAllocatedOutMap.set(sourceEntity.id, (fundAllocatedOutMap.get(sourceEntity.id) ?? 0) + amountNum);
          if (targetEntity && targetEntity.entityType !== "fund") {
            const vf = ensureVentureFlow(sourceEntity.id, targetEntity.id);
            if (vf) vf.allocated += amountNum;
          }
        } else if (tx.transactionType === "disbursement") {
          fundDisbursedMap.set(sourceEntity.id, (fundDisbursedMap.get(sourceEntity.id) ?? 0) + amountNum);
          if (targetEntity && targetEntity.entityType !== "fund") {
            const vf = ensureVentureFlow(sourceEntity.id, targetEntity.id);
            if (vf) vf.disbursed += amountNum;
          }
        }
      }
    }

    return {
      id: tx.id,
      transactionType: tx.transactionType as IVTransactionType,
      isPhysicalMovement: tx.isPhysicalMovement,
      amount: tx.amount,
      currency: tx.currency,
      custodialAccountLabel: tx.custodialAccountLabel,
      steward: tx.stewardId ? { id: tx.stewardId, displayName: stewardDisplayName, slug: stewardSlug } : null,
      sourceEntity: tx.sourceEntityId ? (entityMap.get(tx.sourceEntityId) ?? restricted(tx.sourceEntityId)) : null,
      targetEntity: tx.targetEntityId ? (entityMap.get(tx.targetEntityId) ?? restricted(tx.targetEntityId)) : null,
      notes: tx.notes,
      occurredAt: tx.occurredAt.toISOString(),
    };
  });

  const custodialAccounts = Array.from(custodialMap.values()).sort((a, b) => b.netBalance - a.netBalance);

  const fundFlows: IVFundFlowSummary[] = visibleEntities
    .filter((e) => e.entityType === "fund" && e.archivedAt === null)
    .map((fund) => {
      const meta = (fund.metadata ?? {}) as IVEntityMetadata;
      const inflows = fundInflowMap.get(fund.id) ?? 0;
      const conceptualAllocated = fundConceptualInMap.get(fund.id) ?? 0;
      const hasFundIn = inflows + conceptualAllocated > 0;
      const totalPool = hasFundIn ? inflows + conceptualAllocated : Number(meta.totalCommitted ?? 0);
      const returned = fundReturnedMap.get(fund.id) ?? 0;
      const rawDisbursed = fundDisbursedMap.get(fund.id) ?? 0;
      const disbursed = Math.max(0, rawDisbursed - returned);
      const allocatedToVentures = Math.max(fundAllocatedOutMap.get(fund.id) ?? 0, disbursed);
      const remaining = Math.max(0, totalPool - Math.max(allocatedToVentures, disbursed));
      const ventureFlows = Array.from(fundVentureMap.get(fund.id)?.values() ?? [])
        .map((flow) => ({ ...flow, disbursed: Math.max(0, flow.disbursed) }))
        .sort((a, b) => b.allocated + b.disbursed - (a.allocated + a.disbursed));

      return {
        fundId: fund.id,
        slug: fund.slug,
        title: fund.title,
        currency: meta.currency ?? "USD",
        inflows,
        conceptualAllocated,
        totalPool,
        allocatedToVentures,
        disbursed,
        returned,
        remaining,
        ventureFlows,
      };
    })
    .sort((a, b) => b.totalPool - a.totalPool);

  return {
    treasury: {
      totalInflows,
      totalConceptualAllocated,
      totalDisbursed,
      totalReturned,
      physicalBalance: custodialAccounts.reduce((sum, account) => sum + account.netBalance, 0),
      transactions: allTransactions.slice(0, 100),
    },
    custodialAccounts,
    fundFlows,
    canRecordTransactions,
  };
}

export async function recordIVTransaction(
  viewer: ResolvedIVViewer,
  input: CreateIVTransactionInput,
): Promise<{ transaction: IVTransactionSummary } | { error: "forbidden" | "not_configured" | "invalid_input" }> {
  if (!viewer.programId) return { error: "not_configured" };
  if (!viewer.isParticipant && !viewer.isIVAdmin) return { error: "forbidden" };

  if (!viewer.isIVAdmin) {
    if (!viewer.userId) return { error: "forbidden" };
    const candidateEntityIds = [input.sourceEntityId, input.targetEntityId].filter((id): id is string => Boolean(id));
    if (candidateEntityIds.length === 0) return { error: "forbidden" };

    const hostedFunds = await db
      .select({ id: ivEntities.id })
      .from(ivEntities)
      .innerJoin(ivEntityMembers, eq(ivEntityMembers.entityId, ivEntities.id))
      .where(
        and(
          eq(ivEntities.programId, viewer.programId),
          eq(ivEntities.entityType, "fund"),
          isNull(ivEntities.archivedAt),
          inArray(ivEntities.id, candidateEntityIds),
          eq(ivEntityMembers.profileId, viewer.userId),
          inArray(ivEntityMembers.role, ["owner", "co_host"]),
        ),
      )
      .limit(1);

    if (hostedFunds.length === 0) return { error: "forbidden" };
  }

  const entityIds = Array.from(
    new Set([input.sourceEntityId, input.targetEntityId].filter((id): id is string => Boolean(id))),
  );
  const entityMap = new Map<string, { id: string; slug: string; title: string }>();
  if (entityIds.length > 0) {
    const foundEntities = await db
      .select({ id: ivEntities.id, slug: ivEntities.slug, title: ivEntities.title })
      .from(ivEntities)
      .where(and(eq(ivEntities.programId, viewer.programId), inArray(ivEntities.id, entityIds)));
    if (foundEntities.length !== entityIds.length) {
      return { error: "invalid_input" };
    }
    for (const e of foundEntities) entityMap.set(e.id, e);
  }

  const profileIds = Array.from(
    new Set([input.stewardId, input.sourceProfileId].filter((id): id is string => Boolean(id))),
  );
  const profileMap = new Map<string, { id: string; displayName: string | null; slug: string | null }>();
  if (profileIds.length > 0) {
    const foundProfiles = await db
      .select({ id: profiles.id, displayName: profiles.displayName, slug: profiles.slug })
      .from(profiles)
      .where(inArray(profiles.id, profileIds));
    if (foundProfiles.length !== profileIds.length) {
      return { error: "invalid_input" };
    }
    for (const p of foundProfiles) profileMap.set(p.id, p);
  }

  const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
  if (Number.isNaN(occurredAt.getTime())) {
    return { error: "invalid_input" };
  }

  const [created] = await db
    .insert(ivTransactions)
    .values({
      programId: viewer.programId,
      transactionType: input.transactionType,
      isPhysicalMovement: input.isPhysicalMovement,
      amount: input.amount,
      currency: input.currency,
      custodialAccountLabel: input.custodialAccountLabel?.trim() || null,
      stewardId: input.stewardId ?? null,
      sourceProfileId: input.sourceProfileId ?? null,
      sourceEntityId: input.sourceEntityId ?? null,
      targetEntityId: input.targetEntityId ?? null,
      notes: input.notes?.trim() || null,
      occurredAt,
      createdBy: viewer.userId,
    })
    .returning();

  const steward = created.stewardId ? (profileMap.get(created.stewardId) ?? null) : null;

  return {
    transaction: {
      id: created.id,
      transactionType: created.transactionType as IVTransactionType,
      isPhysicalMovement: created.isPhysicalMovement,
      amount: created.amount,
      currency: created.currency,
      custodialAccountLabel: created.custodialAccountLabel,
      steward,
      sourceEntity: created.sourceEntityId ? (entityMap.get(created.sourceEntityId) ?? null) : null,
      targetEntity: created.targetEntityId ? (entityMap.get(created.targetEntityId) ?? null) : null,
      notes: created.notes,
      occurredAt: created.occurredAt.toISOString(),
    },
  };
}

function csvCell(value: string | null | undefined): string {
  const str = value ?? "";
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export async function exportIVTreasuryCsv(
  viewer: ResolvedIVViewer,
): Promise<{ csv: string } | { error: "not_participant" }> {
  if (!viewer.isParticipant && !viewer.isIVAdmin) {
    return { error: "not_participant" };
  }

  const header = "occurred_at,type,layer,amount,currency,custodial_account,steward,source_entity,target_entity,notes";
  if (!viewer.programId) {
    return { csv: `${header}\r\n` };
  }

  const rows = await db
    .select({
      tx: ivTransactions,
      stewardDisplayName: profiles.displayName,
      stewardSlug: profiles.slug,
    })
    .from(ivTransactions)
    .leftJoin(profiles, eq(profiles.id, ivTransactions.stewardId))
    .where(eq(ivTransactions.programId, viewer.programId))
    .orderBy(desc(ivTransactions.occurredAt), desc(ivTransactions.createdAt));

  const entityIds = Array.from(
    new Set(rows.flatMap(({ tx }) => [tx.sourceEntityId, tx.targetEntityId]).filter((id): id is string => Boolean(id))),
  );
  const entityMap = new Map<string, string>();
  if (entityIds.length > 0) {
    const entities = await db
      .select({ id: ivEntities.id, title: ivEntities.title })
      .from(ivEntities)
      .where(and(inArray(ivEntities.id, entityIds), ivVisibleTo(viewer, ivEntities)));
    for (const e of entities) entityMap.set(e.id, e.title);
  }

  const lines = [header];
  for (const { tx, stewardDisplayName, stewardSlug } of rows) {
    lines.push(
      [
        csvCell(tx.occurredAt.toISOString()),
        csvCell(tx.transactionType),
        csvCell(tx.isPhysicalMovement ? "physical" : "conceptual"),
        csvCell(tx.amount),
        csvCell(tx.currency),
        csvCell(tx.custodialAccountLabel),
        csvCell(stewardDisplayName ?? stewardSlug),
        csvCell(tx.sourceEntityId && (entityMap.get(tx.sourceEntityId) ?? RESTRICTED_TITLE)),
        csvCell(tx.targetEntityId && (entityMap.get(tx.targetEntityId) ?? RESTRICTED_TITLE)),
        csvCell(tx.notes),
      ].join(","),
    );
  }

  return { csv: `${lines.join("\r\n")}\r\n` };
}
