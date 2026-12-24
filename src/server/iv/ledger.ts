import type {
  IVCustodialAccountSummary,
  IVEntityMetadata,
  IVFundFlowSummary,
  IVTransactionType,
  IVTreasurySummary,
  IVVentureFlowSummary,
} from "@/lib/iv/types";

// The arithmetic behind Treasury. Pure; the queries are in treasury.ts.

export type LedgerEntry = {
  transactionType: IVTransactionType;
  isPhysicalMovement: boolean;
  amount: number;
  currency: string;
  custodialAccountLabel: string | null;
  sourceEntityId: string | null;
  targetEntityId: string | null;
};

export type LedgerEntity = {
  id: string;
  entityType: string;
  slug: string;
  title: string;
  metadata: IVEntityMetadata;
  archivedAt: Date | null;
};

const sumOf = (entries: readonly LedgerEntry[], ...types: IVTransactionType[]): number =>
  entries.reduce((sum, e) => (types.includes(e.transactionType) ? sum + e.amount : sum), 0);

const groupBy = <T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
};

// Money that moved, by the account that holds it, largest balance first. A
// transfer between accounts names only one of them, so it changes no balance.
export function custodialAccounts(entries: readonly LedgerEntry[]): IVCustodialAccountSummary[] {
  const moved = entries.filter((e) => e.isPhysicalMovement);
  const byAccount = groupBy(moved, (e) => e.custodialAccountLabel?.trim() || "Unassigned Custody");
  return [...byAccount]
    .map(([label, own]) => {
      const inflows = sumOf(own, "inflow_donation");
      const disbursements = sumOf(own, "disbursement");
      const returned = sumOf(own, "return_unspent");
      return {
        label,
        inflows,
        disbursements,
        returned,
        transfers: sumOf(own, "physical_transfer"),
        netBalance: inflows - disbursements + returned,
        currency: own[0].currency,
        transactionCount: own.length,
      };
    })
    .sort((a, b) => b.netBalance - a.netBalance);
}

export function ledgerTotals(entries: readonly LedgerEntry[]): Omit<IVTreasurySummary, "transactions"> {
  return {
    totalInflows: sumOf(entries, "inflow_donation"),
    totalConceptualAllocated: sumOf(entries, "conceptual_allocation"),
    totalDisbursed: sumOf(entries, "disbursement"),
    totalReturned: sumOf(entries, "return_unspent"),
    physicalBalance: custodialAccounts(entries).reduce((sum, account) => sum + account.netBalance, 0),
  };
}

// What came into each active fund and where it went, largest pool first. Only
// the spaces in `entities` are named, but a fund's totals count every entry.
export function fundFlows(entries: readonly LedgerEntry[], entities: readonly LedgerEntity[]): IVFundFlowSummary[] {
  const ventures = entities.filter((e) => e.entityType !== "fund");
  return entities
    .filter((e) => e.entityType === "fund" && e.archivedAt === null)
    .map((fund) => {
      const into = entries.filter((e) => e.targetEntityId === fund.id);
      const outOf = entries.filter((e) => e.sourceEntityId === fund.id);
      const inflows = sumOf(into, "inflow_donation", "physical_transfer");
      const conceptualAllocated = sumOf(into, "conceptual_allocation");
      const returned = sumOf(into, "return_unspent");
      const disbursed = Math.max(0, sumOf(outOf, "disbursement") - returned);
      const allocatedToVentures = Math.max(sumOf(outOf, "conceptual_allocation"), disbursed);
      // Until money reaches the fund, its pool is its stated target.
      const totalPool = inflows + conceptualAllocated || Number(fund.metadata.totalCommitted ?? 0);

      const ventureFlows = ventures
        .flatMap((venture): IVVentureFlowSummary[] => {
          const paid = outOf.filter((e) => e.targetEntityId === venture.id);
          const refunds = into.filter((e) => e.sourceEntityId === venture.id);
          if (sumOf(paid, "conceptual_allocation", "disbursement") + sumOf(refunds, "return_unspent") === 0) return [];
          return [
            {
              ventureId: venture.id,
              slug: venture.slug,
              title: venture.title,
              allocated: sumOf(paid, "conceptual_allocation"),
              disbursed: Math.max(0, sumOf(paid, "disbursement") - sumOf(refunds, "return_unspent")),
            },
          ];
        })
        .sort((a, b) => b.allocated + b.disbursed - (a.allocated + a.disbursed));

      return {
        fundId: fund.id,
        slug: fund.slug,
        title: fund.title,
        currency: fund.metadata.currency ?? "USD",
        inflows,
        conceptualAllocated,
        totalPool,
        allocatedToVentures,
        disbursed,
        returned,
        remaining: Math.max(0, totalPool - allocatedToVentures),
        ventureFlows,
      };
    })
    .sort((a, b) => b.totalPool - a.totalPool);
}
