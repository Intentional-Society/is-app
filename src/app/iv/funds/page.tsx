import type { Metadata } from "next";
import Link from "next/link";

import { CreateFundWizard } from "@/components/iv/funds/create-fund-wizard";
import { requireUser, serverApiClient } from "@/lib/api-server";
import { IV_ENTITY_STAGES, type IVEntityStage } from "@/lib/iv/types";
import { titleFor } from "@/lib/page-titles";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: titleFor("/iv/funds") };

const formatAmount = (value: number, currency = "USD") => {
  const normalized = currency.trim().toUpperCase() || "USD";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: normalized, maximumFractionDigits: 0 }).format(
      value,
    );
  } catch {
    return `${normalized} ${Math.round(value).toLocaleString("en-US")}`;
  }
};

const STAGE_FILTER_LINKS: Array<{
  key: "all" | IVEntityStage;
  label: string;
  href: "/iv/funds" | `/iv/funds?stage=${IVEntityStage}`;
}> = [
  { key: "all", label: "All", href: "/iv/funds" },
  { key: "idea", label: "Idea", href: "/iv/funds?stage=idea" },
  { key: "proposal", label: "Proposal", href: "/iv/funds?stage=proposal" },
  { key: "active", label: "Active", href: "/iv/funds?stage=active" },
  { key: "closed", label: "Closed", href: "/iv/funds?stage=closed" },
];

export default async function IVFundsPage({ searchParams }: { searchParams: Promise<{ stage?: string }> }) {
  await requireUser();
  const { stage: rawStage } = await searchParams;
  const activeStage = IV_ENTITY_STAGES.find((s) => s === rawStage);

  const res = await serverApiClient.api.iv.entities.$get({
    query: activeStage ? { type: "fund", stage: activeStage } : { type: "fund" },
  });
  if (!res.ok) throw new Error(`Failed to load IV funds: ${res.status}`);
  const { entities, viewer } = await res.json();

  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">IV Funds</h1>
          <p className="text-sm text-muted-foreground">
            Collaborative funding pools, investment theses, balances, and funded projects.
          </p>
        </div>
        {viewer.isParticipant || viewer.isIVAdmin ? <CreateFundWizard /> : null}
      </div>

      <nav className="flex flex-wrap gap-2" aria-label="Filter funds by stage">
        {STAGE_FILTER_LINKS.map((tab) => {
          const isCurrent = tab.key === (activeStage ?? "all");
          return (
            <Link
              key={tab.key}
              href={tab.href}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                isCurrent
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      {entities.length === 0 ? (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          {activeStage
            ? `No Funds in the "${activeStage}" stage visible for your current access level.`
            : "No Funds visible for your current access level yet."}
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {entities.map((fund) => {
            const fin = fund.financials;
            const currency = fin?.currency ?? fund.metadata.currency ?? "USD";
            const committed = fin ? fin.committed : Number(fund.metadata.totalCommitted ?? 0);
            const allocated = fin ? fin.allocated : Number(fund.metadata.totalAllocated ?? 0);
            const disbursed = fin ? fin.disbursed : Number(fund.metadata.totalDisbursed ?? 0);
            const remaining = fin ? fin.remaining : Math.max(0, committed - allocated);

            return (
              <Link
                key={fund.id}
                href={`/iv/funds/${fund.slug}`}
                className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/40 hover:bg-accent"
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-lg font-semibold">{fund.title}</h2>
                  <span className="rounded-full border border-border px-2 py-0.5 text-xs capitalize text-muted-foreground">
                    {fund.stage}
                  </span>
                </div>
                {fund.subtitleOrThesis ? (
                  <p className="line-clamp-2 text-sm text-muted-foreground">{fund.subtitleOrThesis}</p>
                ) : null}
                <div className="mt-auto grid grid-cols-2 gap-2 border-t border-border pt-3 text-xs sm:grid-cols-4">
                  <div>
                    <p className="text-muted-foreground">Committed</p>
                    <p className="font-semibold text-foreground">{formatAmount(committed, currency)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Allocated</p>
                    <p className="font-semibold text-foreground">{formatAmount(allocated, currency)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Disbursed</p>
                    <p className="font-semibold text-foreground">{formatAmount(disbursed, currency)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Remaining</p>
                    <p className="font-semibold text-foreground">{formatAmount(remaining, currency)}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{fund.memberCount} members</span>
                  <span className="uppercase">{currency}</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}
