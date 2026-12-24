import type { Metadata } from "next";
import Link from "next/link";

import { HelperText } from "@/components/helper-text";
import { FilterLink } from "@/components/iv/filter-pill";
import { CreateFundWizard } from "@/components/iv/funds/create-fund-wizard";
import { SectionHeading } from "@/components/section-heading";
import { Badge } from "@/components/ui/badge";
import { Card, cardVariants } from "@/components/ui/card";
import { requireUser, serverApiClient } from "@/lib/api-server";
import { formatMoney } from "@/lib/iv/money";
import { IV_ENTITY_STAGES, type IVComputedFundFinancials, type IVEntityStage } from "@/lib/iv/types";
import { titleFor } from "@/lib/page-titles";
import { plural } from "@/lib/plural";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: titleFor("/iv/funds") };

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
          <HelperText>Collaborative funding pools, investment theses, balances, and funded projects.</HelperText>
        </div>
        {viewer.isParticipant || viewer.isIVAdmin ? <CreateFundWizard /> : null}
      </div>

      <nav className="flex flex-wrap gap-2" aria-label="Filter funds by stage">
        {STAGE_FILTER_LINKS.map((tab) => {
          const isCurrent = tab.key === (activeStage ?? "all");
          return (
            <FilterLink key={tab.key} href={tab.href} active={isCurrent}>
              {tab.label}
            </FilterLink>
          );
        })}
      </nav>

      {entities.length === 0 ? (
        <Card as="p" className="p-6 text-sm text-muted-foreground">
          {activeStage
            ? `No Funds in the "${activeStage}" stage visible for your current access level.`
            : "No Funds visible for your current access level yet."}
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {entities.map((fund) => (
            <Link
              key={fund.id}
              href={`/iv/funds/${fund.slug}`}
              className={cn(cardVariants({ link: true }), "flex flex-col gap-3")}
            >
              <div className="flex items-start justify-between gap-2">
                <SectionHeading>{fund.title}</SectionHeading>
                <Badge variant="pill" className="capitalize text-muted-foreground">
                  {fund.stage}
                </Badge>
              </div>
              {fund.subtitleOrThesis ? <HelperText className="line-clamp-2">{fund.subtitleOrThesis}</HelperText> : null}
              <FundFigures financials={fund.financials} />
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{plural(fund.memberCount, "member")}</span>
                <span className="uppercase">{fund.financials?.currency}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </main>
  );
}

function FundFigures({ financials }: { financials?: IVComputedFundFinancials }) {
  if (!financials) return null;
  const { currency, committed, allocated, disbursed, remaining } = financials;
  const figures = { Committed: committed, Allocated: allocated, Disbursed: disbursed, Remaining: remaining };
  return (
    <dl className="mt-auto grid grid-cols-2 gap-2 border-t border-border pt-3 font-serif text-base sm:grid-cols-4">
      {Object.entries(figures).map(([label, value]) => (
        <div key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-semibold text-foreground">{formatMoney(value, currency)}</dd>
        </div>
      ))}
    </dl>
  );
}
