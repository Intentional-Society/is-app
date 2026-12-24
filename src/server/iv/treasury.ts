import { and, desc, eq, inArray, isNull } from "drizzle-orm";

import type {
  IVCustodialAccountSummary,
  IVFundFlowSummary,
  IVTransactionSummary,
  IVTransactionType,
  IVTreasurySummary,
} from "@/lib/iv/types";

import { db } from "../db";
import { profiles } from "../schema";
import { ivVisibleTo, type ResolvedIVViewer } from "./access";
import { custodialAccounts, fundFlows, ledgerTotals } from "./ledger";
import { ivEntities, ivEntityMembers, ivTransactions } from "./schema";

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

// The page lists the newest entries; the CSV has them all.
const MAX_LISTED = 100;

// The funds the viewer hosts. Hosts may record money in or out of their own;
// IV admins may record any.
async function hostedFundIds(viewer: ResolvedIVViewer, programId: string): Promise<string[]> {
  const hosted = await db
    .select({ id: ivEntities.id })
    .from(ivEntities)
    .innerJoin(ivEntityMembers, eq(ivEntityMembers.entityId, ivEntities.id))
    .where(
      and(
        eq(ivEntities.programId, programId),
        eq(ivEntities.entityType, "fund"),
        isNull(ivEntities.archivedAt),
        eq(ivEntityMembers.profileId, viewer.userId),
        inArray(ivEntityMembers.role, ["owner", "co_host"]),
      ),
    );
  return hosted.map(({ id }) => id);
}

// Every entry with its steward, newest first.
const loadLedger = (programId: string) =>
  db
    .select({ tx: ivTransactions, stewardDisplayName: profiles.displayName, stewardSlug: profiles.slug })
    .from(ivTransactions)
    .leftJoin(profiles, eq(profiles.id, ivTransactions.stewardId))
    .where(eq(ivTransactions.programId, programId))
    .orderBy(desc(ivTransactions.occurredAt), desc(ivTransactions.createdAt));

export async function getIVTreasurySummary(
  viewer: ResolvedIVViewer,
): Promise<IVTreasuryOverview | { error: "not_participant" }> {
  if (!viewer.isParticipant && !viewer.isIVAdmin) {
    return { error: "not_participant" };
  }

  if (!viewer.programId) {
    return {
      treasury: { ...ledgerTotals([]), transactions: [] },
      custodialAccounts: [],
      fundFlows: [],
      canRecordTransactions: false,
    };
  }

  // Spaces the viewer can't open count in the totals but are never named.
  const [rows, visibleEntities, hosted] = await Promise.all([
    loadLedger(viewer.programId),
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
    viewer.isParticipant ? hostedFundIds(viewer, viewer.programId) : [],
  ]);

  const entityMap = new Map(visibleEntities.map((e) => [e.id, e]));
  const nameOf = (id: string | null) => {
    if (!id) return null;
    const entity = entityMap.get(id);
    return entity ? { id, slug: entity.slug, title: entity.title } : { id, slug: id, title: RESTRICTED_TITLE };
  };
  const entries = rows.map(({ tx }) => ({
    ...tx,
    amount: Number(tx.amount),
  }));
  const transactions = rows.slice(0, MAX_LISTED).map(
    ({ tx, stewardDisplayName, stewardSlug }): IVTransactionSummary => ({
      id: tx.id,
      transactionType: tx.transactionType,
      isPhysicalMovement: tx.isPhysicalMovement,
      amount: tx.amount,
      currency: tx.currency,
      custodialAccountLabel: tx.custodialAccountLabel,
      steward: tx.stewardId ? { id: tx.stewardId, displayName: stewardDisplayName, slug: stewardSlug } : null,
      sourceEntity: nameOf(tx.sourceEntityId),
      targetEntity: nameOf(tx.targetEntityId),
      notes: tx.notes,
      occurredAt: tx.occurredAt.toISOString(),
    }),
  );

  return {
    treasury: { ...ledgerTotals(entries), transactions },
    custodialAccounts: custodialAccounts(entries),
    fundFlows: fundFlows(entries, visibleEntities),
    canRecordTransactions: viewer.isIVAdmin || hosted.length > 0,
  };
}

export async function recordIVTransaction(
  viewer: ResolvedIVViewer,
  input: CreateIVTransactionInput,
): Promise<{ transaction: IVTransactionSummary } | { error: "forbidden" | "not_configured" | "invalid_input" }> {
  if (!viewer.programId) return { error: "not_configured" };
  if (!viewer.isParticipant && !viewer.isIVAdmin) return { error: "forbidden" };

  if (!viewer.isIVAdmin) {
    const hosted = await hostedFundIds(viewer, viewer.programId);
    const isTheirs = (id?: string | null) => id != null && hosted.includes(id);
    if (!isTheirs(input.sourceEntityId) && !isTheirs(input.targetEntityId)) return { error: "forbidden" };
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

  const [created] = await db
    .insert(ivTransactions)
    .values({
      programId: viewer.programId,
      transactionType: input.transactionType,
      isPhysicalMovement: input.isPhysicalMovement,
      amount: input.amount,
      currency: input.currency,
      custodialAccountLabel: input.custodialAccountLabel,
      stewardId: input.stewardId ?? null,
      sourceProfileId: input.sourceProfileId ?? null,
      sourceEntityId: input.sourceEntityId ?? null,
      targetEntityId: input.targetEntityId ?? null,
      notes: input.notes,
      occurredAt,
      createdBy: viewer.userId,
    })
    .returning();

  const steward = created.stewardId ? (profileMap.get(created.stewardId) ?? null) : null;

  return {
    transaction: {
      id: created.id,
      transactionType: created.transactionType,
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

  const rows = await loadLedger(viewer.programId);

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
