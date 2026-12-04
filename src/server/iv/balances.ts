import { eq, inArray } from "drizzle-orm";

import type { IVComputedFundFinancials, IVEntityMetadata } from "@/lib/iv/types";

import { db } from "../db";
import { ivEntities, ivEntityRelations, ivTransactions } from "./schema";

export type ComputedEntityFinancialsMap = {
  funds: Map<string, IVComputedFundFinancials>;
  ventures: Map<string, { approvedFunding: number; disbursedFunding: number }>;
};

// Computes live Fund balances and Venture funding figures from `iv_transactions`
// and `iv_entity_relations`. Falls back to `metadata.totalCommitted` for a Fund
// only when zero inflow/allocation transactions target that Fund yet.
export async function computeEntityFinancials(programId: string): Promise<ComputedEntityFinancialsMap> {
  const entityRows = await db
    .select({
      id: ivEntities.id,
      entityType: ivEntities.entityType,
      metadata: ivEntities.metadata,
    })
    .from(ivEntities)
    .where(eq(ivEntities.programId, programId));

  const entityIds = entityRows.map((e) => e.id);
  const txRows = await db
    .select({
      transactionType: ivTransactions.transactionType,
      amount: ivTransactions.amount,
      sourceEntityId: ivTransactions.sourceEntityId,
      targetEntityId: ivTransactions.targetEntityId,
    })
    .from(ivTransactions)
    .where(eq(ivTransactions.programId, programId));

  const relRows =
    entityIds.length > 0
      ? await db
          .select({
            sourceEntityId: ivEntityRelations.sourceEntityId,
            targetEntityId: ivEntityRelations.targetEntityId,
            relationType: ivEntityRelations.relationType,
            amount: ivEntityRelations.amount,
            status: ivEntityRelations.status,
          })
          .from(ivEntityRelations)
          .where(inArray(ivEntityRelations.sourceEntityId, entityIds))
      : [];

  const fundInflows = new Map<string, number>();
  const fundHasTx = new Set<string>();
  const fundDisbursed = new Map<string, number>();
  const ventureDisbursed = new Map<string, number>();

  for (const tx of txRows) {
    const amt = Number(tx.amount);
    if (!Number.isFinite(amt)) continue;

    if (
      tx.targetEntityId &&
      (tx.transactionType === "inflow_donation" ||
        tx.transactionType === "conceptual_allocation" ||
        tx.transactionType === "physical_transfer")
    ) {
      fundHasTx.add(tx.targetEntityId);
      fundInflows.set(tx.targetEntityId, (fundInflows.get(tx.targetEntityId) ?? 0) + amt);
    }

    if (tx.transactionType === "disbursement") {
      if (tx.sourceEntityId) {
        fundDisbursed.set(tx.sourceEntityId, (fundDisbursed.get(tx.sourceEntityId) ?? 0) + amt);
      }
      if (tx.targetEntityId) {
        ventureDisbursed.set(tx.targetEntityId, (ventureDisbursed.get(tx.targetEntityId) ?? 0) + amt);
      }
    }

    if (tx.transactionType === "return_unspent") {
      if (tx.targetEntityId) {
        fundDisbursed.set(tx.targetEntityId, (fundDisbursed.get(tx.targetEntityId) ?? 0) - amt);
      }
      if (tx.sourceEntityId) {
        ventureDisbursed.set(tx.sourceEntityId, (ventureDisbursed.get(tx.sourceEntityId) ?? 0) - amt);
      }
    }
  }

  const fundApprovedRels = new Map<string, number>();
  const ventureApprovedRels = new Map<string, number>();

  for (const rel of relRows) {
    if (rel.relationType !== "funded_by") continue;
    if (rel.status !== "approved" && rel.status !== "active" && rel.status !== "completed") continue;
    const amt = Number(rel.amount ?? 0);
    if (!Number.isFinite(amt)) continue;

    fundApprovedRels.set(rel.targetEntityId, (fundApprovedRels.get(rel.targetEntityId) ?? 0) + amt);
    ventureApprovedRels.set(rel.sourceEntityId, (ventureApprovedRels.get(rel.sourceEntityId) ?? 0) + amt);
  }

  const funds = new Map<string, IVComputedFundFinancials>();
  const ventures = new Map<string, { approvedFunding: number; disbursedFunding: number }>();

  for (const row of entityRows) {
    const meta = (row.metadata ?? {}) as IVEntityMetadata;
    if (row.entityType === "fund") {
      const committed = fundHasTx.has(row.id) ? (fundInflows.get(row.id) ?? 0) : Number(meta.totalCommitted ?? 0);
      const disbursed = Math.max(0, fundDisbursed.get(row.id) ?? 0);
      const allocated = Math.max(disbursed, fundApprovedRels.get(row.id) ?? 0);
      const remaining = Math.max(0, committed - allocated);
      funds.set(row.id, {
        committed,
        allocated,
        disbursed,
        remaining,
        targetAmount: typeof meta.totalCommitted === "number" ? meta.totalCommitted : null,
        currency: meta.currency ?? "USD",
      });
    } else {
      ventures.set(row.id, {
        approvedFunding: ventureApprovedRels.get(row.id) ?? 0,
        disbursedFunding: Math.max(0, ventureDisbursed.get(row.id) ?? 0),
      });
    }
  }

  return { funds, ventures };
}
