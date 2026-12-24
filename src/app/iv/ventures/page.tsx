import type { Metadata } from "next";
import Link from "next/link";

import { HelperText } from "@/components/helper-text";
import { CreateVentureWizard } from "@/components/iv/ventures/create-venture-wizard";
import { SectionHeading } from "@/components/section-heading";
import { Select } from "@/components/ui/select";
import { requireUser, serverApiClient } from "@/lib/api-server";
import { isOneOf } from "@/lib/guards";
import { VENTURE_STAGE_LABELS } from "@/lib/iv/entities";
import { formatMoney } from "@/lib/iv/money";
import {
  IV_AFFILIATIONS,
  IV_ENTITY_STAGES,
  type IVAffiliation,
  type IVEntityStage,
  type IVEntitySummary,
} from "@/lib/iv/types";
import { titleFor } from "@/lib/page-titles";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: titleFor("/iv/ventures") };

function VentureCard({ venture }: { venture: IVEntitySummary }) {
  const approved = venture.approvedFunding ?? 0;
  const disbursed = venture.disbursedFunding ?? 0;
  const fundingGoal = venture.metadata.fundingGoal;

  return (
    <Link
      href={`/iv/ventures/${venture.slug}`}
      className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/40 hover:bg-accent"
    >
      <div className="flex items-start justify-between gap-2">
        <SectionHeading as="h3" className="leading-snug">
          {venture.title}
        </SectionHeading>
        <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs capitalize text-muted-foreground">
          {venture.stage === "proposal" ? "Seeking Funding" : venture.stage}
        </span>
      </div>

      {venture.subtitleOrThesis ? <HelperText className="line-clamp-2">{venture.subtitleOrThesis}</HelperText> : null}

      {approved > 0 || disbursed > 0 || venture.metadata.revenueGenerating || fundingGoal ? (
        <div className="flex flex-wrap gap-1.5 text-xs">
          {approved > 0 ? (
            <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 font-medium text-primary">
              Approved: {formatMoney(approved)}
            </span>
          ) : null}
          {disbursed > 0 ? (
            <span className="rounded-full border border-border bg-muted px-2 py-0.5 font-medium text-foreground">
              Disbursed: {formatMoney(disbursed)}
            </span>
          ) : null}
          {typeof fundingGoal === "number" && fundingGoal > 0 ? (
            <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">
              Goal: {formatMoney(fundingGoal)}
            </span>
          ) : null}
          {venture.metadata.revenueGenerating ? (
            <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">
              Revenue-generating
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="mt-auto flex flex-wrap gap-3 pt-2 text-xs text-muted-foreground">
        <span>{venture.affiliation === "internal_iv" ? "Internal IV" : "External / Peripheral"}</span>
        <span>{venture.memberCount} members</span>
      </div>
    </Link>
  );
}

export default async function IVVenturesPage({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string; affiliation?: string; seekingFunding?: string }>;
}) {
  const me = await requireUser();
  const params = await searchParams;

  const seekingFunding = params.seekingFunding === "1" || params.seekingFunding === "true";
  const stageFilter: IVEntityStage | undefined = seekingFunding
    ? "proposal"
    : isOneOf(IV_ENTITY_STAGES, params.stage)
      ? params.stage
      : undefined;
  const affiliationFilter: IVAffiliation | undefined = isOneOf(IV_AFFILIATIONS, params.affiliation)
    ? params.affiliation
    : undefined;

  const res = await serverApiClient.api.iv.entities.$get({
    query: {
      type: "venture",
      ...(stageFilter ? { stage: stageFilter } : {}),
      ...(affiliationFilter ? { affiliation: affiliationFilter } : {}),
    },
  });
  if (!res.ok) throw new Error(`Failed to load IV ventures: ${res.status}`);
  const { entities, viewer } = await res.json();

  const internal = entities.filter((e) => e.affiliation === "internal_iv");
  const external = entities.filter((e) => e.affiliation === "external_peripheral");
  const hasFilters = Boolean(stageFilter || affiliationFilter);
  const isSeekingFundingActive = stageFilter === "proposal" && !affiliationFilter;

  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Ventures & Projects</h1>
          <HelperText>Internal IV initiatives prioritized above external/peripheral member projects.</HelperText>
        </div>
        {viewer.isParticipant || viewer.isIVAdmin ? <CreateVentureWizard currentUserId={me.id} /> : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/iv/ventures"
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
              !hasFilters
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            All Ventures
          </Link>
          <Link
            href={{ pathname: "/iv/ventures", query: { stage: "proposal" } }}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
              isSeekingFundingActive
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            Seeking Funding
          </Link>
        </div>

        <form method="get" action="/iv/ventures" className="flex flex-wrap items-center gap-2">
          <Select name="stage" defaultValue={stageFilter ?? ""} aria-label="Filter by stage" className="text-xs">
            <option value="">All stages</option>
            {IV_ENTITY_STAGES.map((st) => (
              <option key={st} value={st}>
                {VENTURE_STAGE_LABELS[st]}
              </option>
            ))}
          </Select>

          <Select
            name="affiliation"
            defaultValue={affiliationFilter ?? ""}
            aria-label="Filter by affiliation"
            className="text-xs"
          >
            <option value="">All affiliations</option>
            <option value="internal_iv">Internal IV</option>
            <option value="external_peripheral">External / Peripheral</option>
          </Select>

          <button
            type="submit"
            className="h-8 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:border-primary/40 hover:bg-accent"
          >
            Filter
          </button>

          {hasFilters ? (
            <Link href="/iv/ventures" className="px-2 text-xs text-muted-foreground underline hover:text-foreground">
              Clear
            </Link>
          ) : null}
        </form>
      </div>

      <section className="flex flex-col gap-3">
        <SectionHeading>Internal IV Ventures ({internal.length})</SectionHeading>
        {internal.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
            {affiliationFilter === "external_peripheral"
              ? "Hidden by the External / Peripheral affiliation filter."
              : "No internal IV ventures match the current filters."}
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {internal.map((v) => (
              <VentureCard key={v.id} venture={v} />
            ))}
          </div>
        )}
      </section>

      <details className="rounded-xl border border-border bg-card p-5" open={external.length > 0}>
        <summary className="cursor-pointer text-base font-semibold">
          External / Peripheral Member Projects ({external.length})
        </summary>
        {external.length === 0 ? (
          <HelperText className="mt-3">
            {affiliationFilter === "internal_iv"
              ? "Hidden by the Internal IV affiliation filter."
              : "No external peripheral projects match the current filters."}
          </HelperText>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {external.map((v) => (
              <VentureCard key={v.id} venture={v} />
            ))}
          </div>
        )}
      </details>
    </main>
  );
}
