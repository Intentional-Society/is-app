"use client";

import Link from "next/link";

import { HelperText } from "@/components/helper-text";
import { ProgressBar, percentOf } from "@/components/iv/stat";
import { SectionHeading } from "@/components/section-heading";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatMoney } from "@/lib/iv/money";
import type { IVCustodialAccountSummary, IVFundFlowSummary } from "@/lib/iv/types";
import { plural } from "@/lib/plural";

const formatCurrency = (value: number, currency?: string) => formatMoney(value, currency, { cents: true });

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
  custodialAccounts: IVCustodialAccountSummary[];
  fundFlows: IVFundFlowSummary[];
}) {
  const poolAllocatedPct = percentOf(totalConceptualAllocated, totalInflows);

  return (
    <section className="grid gap-4 lg:grid-cols-2">
      {/* Layer 1: Physical Custody */}
      <Card className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Layer 1</p>
            <SectionHeading>Physical Custody</SectionHeading>
            <HelperText size="xs">
              Actual cash held in banks and fiscal sponsors across physical ledger movements.
            </HelperText>
          </div>
          <Badge variant="pill" className="bg-background px-2.5 py-1 font-mono font-semibold">
            {formatCurrency(physicalBalance)}
          </Badge>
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
              const inflowWidth = percentOf(totalIn, scaleMax);
              const disbursementWidth = percentOf(acc.disbursements, scaleMax);

              return (
                <Card as="li" tone="inset" key={acc.label} className="flex flex-col gap-2 p-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className="font-medium text-foreground">{acc.label}</span>
                      <HelperText as="span" size="xs" className="ml-2">
                        {plural(acc.transactionCount, "entry", "entries")}
                      </HelperText>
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
                    <ProgressBar label={`Inflows to ${acc.label}`} percent={inflowWidth} />

                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>Disbursements</span>
                      <span className="font-mono">{formatCurrency(acc.disbursements, acc.currency)}</span>
                    </div>
                    <ProgressBar
                      label={`Disbursements from ${acc.label}`}
                      percent={disbursementWidth}
                      barClassName="bg-amber-500/80"
                    />
                  </div>
                </Card>
              );
            })}
          </ul>
        )}
      </Card>

      {/* Layer 2: Conceptual Allocations */}
      <Card className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Layer 2</p>
            <SectionHeading>Conceptual Allocations</SectionHeading>
            <HelperText size="xs">Treasury → Funds → Ventures earmarks and disbursements.</HelperText>
          </div>
          <Badge variant="pill" className="bg-background px-2.5 py-1 font-mono font-semibold">
            {poolAllocatedPct}% earmarked
          </Badge>
        </div>

        <Card tone="inset" className="flex flex-col gap-1.5 p-3.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium text-foreground">Treasury Pool → Funds</span>
            <span className="font-mono text-muted-foreground">
              {formatCurrency(totalConceptualAllocated)} / {formatCurrency(totalInflows)}
            </span>
          </div>
          <ProgressBar label="Treasury pool earmarked to funds" percent={poolAllocatedPct} className="h-2.5" />
        </Card>

        {fundFlows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
            No active Funds configured yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {fundFlows.map((fund) => {
              const allocatedPct = percentOf(fund.allocatedToVentures, fund.totalPool);
              const disbursedPct = percentOf(fund.disbursed, fund.totalPool);

              return (
                <Card as="li" tone="inset" key={fund.fundId} className="flex flex-col gap-2 p-3.5">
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
                        const vPct = percentOf(ventureTotal, fund.totalPool);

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
                            <ProgressBar
                              label={`${vf.title}, of ${fund.title}`}
                              percent={vPct}
                              className="h-1.5"
                              barClassName="bg-primary/70"
                            />
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </Card>
              );
            })}
          </ul>
        )}
      </Card>
    </section>
  );
}
