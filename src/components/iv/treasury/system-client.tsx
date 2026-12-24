"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { ivTreasuryKey } from "@/app/iv/query-keys";
import { HelperText } from "@/components/helper-text";
import { Stat } from "@/components/iv/stat";
import { LocalTime } from "@/components/local-time";
import { SectionHeading } from "@/components/section-heading";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { apiClient } from "@/lib/api";
import { HYDRATED_STALE_TIME } from "@/lib/hydrated-stale-time";
import { formatMoney } from "@/lib/iv/money";
import type {
  IVAdminMemberRow,
  IVCustodialAccountSummary,
  IVEntitySummary,
  IVFundFlowSummary,
  IVTreasurySummary,
  IVViewerTier,
} from "@/lib/iv/types";
import { memberHref } from "@/lib/member-href";
import { readJson } from "@/lib/read-json";

import { IVAdminPanel } from "./iv-admin-panel";
import { RecordTransactionDialog } from "./record-transaction-dialog";
import { TreasuryFlowBreakdown } from "./treasury-flow-breakdown";

export type InitialTreasuryPayload = {
  viewer: { tier: IVViewerTier; isParticipant: boolean; isIVAdmin: boolean };
  treasury: IVTreasurySummary;
  custodialAccounts: IVCustodialAccountSummary[];
  fundFlows: IVFundFlowSummary[];
  canRecordTransactions: boolean;
};

const formatCurrency = (value: number | string, currency?: string) =>
  formatMoney(Number(value), currency, { cents: true });

export function SystemClient({
  initialTreasuryData,
  initialEntities,
  initialAdminMembers,
}: {
  initialTreasuryData: InitialTreasuryPayload;
  initialEntities: IVEntitySummary[];
  initialAdminMembers: IVAdminMemberRow[] | null;
}) {
  const router = useRouter();

  const { data } = useQuery({
    queryKey: ivTreasuryKey(),
    queryFn: async () => readJson(await apiClient.api.iv.treasury.$get(), "iv/treasury"),
    staleTime: HYDRATED_STALE_TIME,
    initialData: initialTreasuryData,
  });

  const { viewer, treasury, custodialAccounts, fundFlows, canRecordTransactions } = data;

  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">IV System & Dual-Layer Treasury</h1>
          <HelperText>Separates physical bank/fiscal-sponsor custody from conceptual fund earmarks.</HelperText>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canRecordTransactions ? (
            <RecordTransactionDialog entities={initialEntities} onSuccess={() => router.refresh()} />
          ) : null}
          <a href="/api/iv/treasury/export.csv" download="iv-treasury-ledger.csv" className={buttonVariants()}>
            Export Ledger CSV
          </a>
        </div>
      </div>

      <section className="grid gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <Stat label="Physical Cash Balance" value={formatCurrency(treasury.physicalBalance)} />
        </Card>
        <Card className="p-4">
          <Stat label="Donor Inflows" value={formatCurrency(treasury.totalInflows)} />
        </Card>
        <Card className="p-4">
          <Stat label="Conceptual Allocations" value={formatCurrency(treasury.totalConceptualAllocated)} />
        </Card>
        <Card className="p-4">
          <Stat
            label="Disbursed"
            value={formatCurrency(treasury.totalDisbursed)}
            note={treasury.totalReturned > 0 && `Returned unspent: ${formatCurrency(treasury.totalReturned)}`}
          />
        </Card>
      </section>

      <TreasuryFlowBreakdown
        totalInflows={treasury.totalInflows}
        totalConceptualAllocated={treasury.totalConceptualAllocated}
        physicalBalance={treasury.physicalBalance}
        custodialAccounts={custodialAccounts}
        fundFlows={fundFlows}
      />

      <Card as="section">
        <SectionHeading className="mb-3">Ledger Entries ({treasury.transactions.length})</SectionHeading>
        {treasury.transactions.length === 0 ? (
          <HelperText>No treasury entries recorded yet.</HelperText>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Layer</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Flow / Custody</th>
                  <th className="py-2 pr-3">Steward</th>
                  <th className="py-2">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {treasury.transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                      <LocalTime iso={tx.occurredAt} day />
                    </td>
                    <td className="py-2.5 pr-3 capitalize">{tx.transactionType.replaceAll("_", " ")}</td>
                    <td className="py-2.5 pr-3">
                      <Badge variant="pill">{tx.isPhysicalMovement ? "Physical" : "Conceptual"}</Badge>
                    </td>
                    <td className="py-2.5 pr-3 font-mono">{formatCurrency(tx.amount, tx.currency)}</td>
                    <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                      {tx.sourceEntity?.title ?? "Treasury"} → {tx.targetEntity?.title ?? "Pool"}
                      {tx.custodialAccountLabel ? ` (${tx.custodialAccountLabel})` : ""}
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                      {tx.steward ? (
                        <Link href={memberHref(tx.steward)} className="hover:underline">
                          {tx.steward.displayName ?? tx.steward.slug ?? "Member"}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-2.5 text-xs text-muted-foreground">{tx.notes ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {viewer.isIVAdmin ? (
        <IVAdminPanel initialMembers={initialAdminMembers ?? []} onAfterWidgetInjection={() => router.refresh()} />
      ) : null}
    </main>
  );
}
