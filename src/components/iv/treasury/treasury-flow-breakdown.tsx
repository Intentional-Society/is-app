"use client";

import Link from "next/link";

import { plural } from "@/lib/plural";

export type CustodialAccountSummary = {
  label: string;
  inflows: number;
  disbursements: number;
  returned: number;
  transfers: number;
  netBalance: number;
  currency: string;
  transactionCount: number;
};

export type VentureFlowSummary = {
  ventureId: string;
  slug: string;
  title: string;
  allocated: number;
  disbursed: number;
};

export type FundFlowSummary = {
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
  ventureFlows: VentureFlowSummary[];
};

const formatCurrency = (value: number, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);

const fundHref = (slug: string): `/iv/funds/${string}` => `/iv/funds/${slug}`;
const ventureHref = (slug: string): `/iv/ventures/${string}` => `/iv/ventures/${slug}`;

export function TreasuryFlowBreakdown({
  totalInflows,
  totalConceptualAllocated,
  physicalBalance,
  custodialAccounts,
  fundFlows,
}: {
  totalInflows: number;
  totalConceptualAllocated: number;
  physicalBalance: number;
  custodialAccounts: CustodialAccountSummary[];
  fundFlows: FundFlowSummary[];
}) {
  const poolAllocatedPct =
    totalInflows > 0 ? Math.min(100, Math.round((totalConceptualAllocated / totalInflows) * 100)) : 0;

  return (
    <section className="grid gap-4 lg:grid-cols-2">
      {/* Layer 1: Physical Custody */}
      <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Layer 1</p>
            <h2 className="text-lg font-semibold">Physical Custody</h2>
            <p className="text-xs text-muted-foreground">
              Actual cash held in banks and fiscal sponsors across physical ledger movements.
            </p>
          </div>
          <span className="rounded-full border border-border bg-background px-2.5 py-1 font-mono text-xs font-semibold">
            {formatCurrency(physicalBalance)}
          </span>
        </div>

        {custodialAccounts.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
            No physical custody movements recorded yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {custodialAccounts.map((acc) => {
              const totalIn = acc.inflows + acc.returned;
              const scaleMax = Math.max(totalIn, acc.disbursements, 1);
              const inflowWidth = Math.round((totalIn / scaleMax) * 100);
              const disbursementWidth = Math.round((acc.disbursements / scaleMax) * 100);

              return (
                <li key={acc.label} className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className="font-medium text-foreground">{acc.label}</span>
                      <span className="ml-2 text-xs text-muted-foreground">
                        {plural(acc.transactionCount, "entry", "entries")}
                      </span>
                    </div>
                    <span className="font-mono text-sm font-semibold">
                      {formatCurrency(acc.netBalance, acc.currency)}
                    </span>
                  </div>

                  <div className="flex flex-col gap-1.5 text-xs">
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>Inflows{acc.returned > 0 ? " + Returned" : ""}</span>
                      <span className="font-mono">{formatCurrency(totalIn, acc.currency)}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${inflowWidth}%` }} />
                    </div>

                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>Disbursements</span>
                      <span className="font-mono">{formatCurrency(acc.disbursements, acc.currency)}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-amber-500/80" style={{ width: `${disbursementWidth}%` }} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Layer 2: Conceptual Allocations */}
      <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Layer 2</p>
            <h2 className="text-lg font-semibold">Conceptual Allocations</h2>
            <p className="text-xs text-muted-foreground">Treasury → Funds → Ventures earmarks and disbursements.</p>
          </div>
          <span className="rounded-full border border-border bg-background px-2.5 py-1 font-mono text-xs font-semibold">
            {poolAllocatedPct}% earmarked
          </span>
        </div>

        <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-background p-3.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium text-foreground">Treasury Pool → Funds</span>
            <span className="font-mono text-muted-foreground">
              {formatCurrency(totalConceptualAllocated)} / {formatCurrency(totalInflows)}
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${poolAllocatedPct}%` }} />
          </div>
        </div>

        {fundFlows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
            No active Funds configured yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {fundFlows.map((fund) => {
              const allocatedPct =
                fund.totalPool > 0 ? Math.min(100, Math.round((fund.allocatedToVentures / fund.totalPool) * 100)) : 0;
              const disbursedPct =
                fund.totalPool > 0 ? Math.min(100, Math.round((fund.disbursed / fund.totalPool) * 100)) : 0;

              return (
                <li
                  key={fund.fundId}
                  className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3.5"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <Link href={fundHref(fund.slug)} className="font-medium text-foreground hover:underline">
                      {fund.title}
                    </Link>
                    <span className="font-mono text-xs text-muted-foreground">
                      Pool: {formatCurrency(fund.totalPool, fund.currency)} · Remaining:{" "}
                      {formatCurrency(fund.remaining, fund.currency)}
                    </span>
                  </div>

                  <div className="flex flex-col gap-1 text-xs">
                    <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="absolute inset-y-0 left-0 rounded-full bg-primary/40"
                        style={{ width: `${allocatedPct}%` }}
                      />
                      <div
                        className="absolute inset-y-0 left-0 rounded-full bg-primary"
                        style={{ width: `${disbursedPct}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap justify-between gap-2 text-muted-foreground">
                      <span>
                        Allocated: {formatCurrency(fund.allocatedToVentures, fund.currency)} ({allocatedPct}%)
                      </span>
                      <span>
                        Disbursed: {formatCurrency(fund.disbursed, fund.currency)} ({disbursedPct}%)
                      </span>
                    </div>
                  </div>

                  {fund.ventureFlows.length > 0 ? (
                    <ul className="mt-1 flex flex-col gap-1.5 border-t border-border pt-2">
                      {fund.ventureFlows.map((vf) => {
                        const ventureTotal = Math.max(vf.allocated, vf.disbursed);
                        const vPct =
                          fund.totalPool > 0 ? Math.min(100, Math.round((ventureTotal / fund.totalPool) * 100)) : 0;

                        return (
                          <li key={vf.ventureId} className="flex flex-col gap-1 pl-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <Link href={ventureHref(vf.slug)} className="text-foreground hover:underline">
                                → {vf.title}
                              </Link>
                              <span className="font-mono text-muted-foreground">
                                {formatCurrency(vf.disbursed, fund.currency)} disbursed
                                {vf.allocated > 0 ? ` / ${formatCurrency(vf.allocated, fund.currency)} alloc.` : ""}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div className="h-full rounded-full bg-primary/70" style={{ width: `${vPct}%` }} />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
