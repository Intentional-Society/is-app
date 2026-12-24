"use client";

import { ExternalLink } from "lucide-react";
import Link from "next/link";

import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { accessLabel } from "@/components/iv/access-select";
import { CommentsThread } from "@/components/iv/comments-thread";
import { SpaceVersionsDialog } from "@/components/iv/space-versions-dialog";
import { ProgressBar, percentOf, Stat } from "@/components/iv/stat";
import { useSpace } from "@/components/iv/use-space";
import { WidgetRenderer } from "@/components/iv/widget-renderer";
import { Markdown } from "@/components/markdown";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { isHttpUrl } from "@/lib/guards";
import { AFFILIATION_LABELS } from "@/lib/iv/entities";
import { formatMoney } from "@/lib/iv/money";
import type { IVEntityDetail } from "@/lib/iv/types";
import { useFormStatus } from "@/lib/use-form-status";

import { type FundOption, ProposeToFundDialog } from "./propose-to-fund-dialog";
import { VentureEditorDialog } from "./venture-editor-dialog";
import { VentureTeamDialog } from "./venture-team-dialog";

export function VentureDetailClient({
  initialEntity,
  availableFunds,
}: {
  initialEntity: IVEntityDetail;
  availableFunds: FundOption[];
}) {
  const space = useSpace(initialEntity);
  const { entity } = space;
  // For changes made on the widgets themselves.
  const { status: widgetStatus, run: runWidgetSave } = useFormStatus();

  return (
    <main className="flex flex-col gap-6">
      <Card className="flex flex-wrap items-start justify-between gap-4 p-6">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Link href="/iv/ventures" className="underline hover:text-foreground">
              ← All Ventures
            </Link>
            <span>·</span>
            <Badge variant="pill" className="capitalize">
              {entity.stage === "proposal" ? "Seeking Funding" : entity.stage}
            </Badge>
            <Badge variant="pill">{AFFILIATION_LABELS[entity.affiliation]}</Badge>
            <Badge variant="pill">Visibility: {accessLabel(entity.access, "This venture's members")}</Badge>
            {entity.metadata.revenueGenerating && (
              <Badge variant="pill" className="border-primary/40 bg-primary/10 font-medium text-primary">
                Revenue-generating
              </Badge>
            )}
          </div>
          <h1 className="text-3xl font-bold">{entity.title}</h1>
          {entity.subtitleOrThesis && (
            <HelperText size="base" className="max-w-2xl">
              {entity.subtitleOrThesis}
            </HelperText>
          )}
        </div>

        {entity.canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <VentureEditorDialog space={space} />
            <VentureTeamDialog space={space} />
            <ProposeToFundDialog space={space} funds={availableFunds} />
            <SpaceVersionsDialog slug={entity.slug} canEdit onRestored={space.show} />
          </div>
        )}
      </Card>

      <ErrorText boxed>{widgetStatus.kind === "error" && widgetStatus.message}</ErrorText>

      <VentureFacts venture={entity} />

      {entity.bodyMarkdown && (
        <Card as="section" className="p-6">
          <Markdown>{entity.bodyMarkdown}</Markdown>
        </Card>
      )}

      <WidgetRenderer
        widgets={entity.widgets}
        context={{ entity }}
        onUpdateWidgetConfig={
          entity.canEdit
            ? async (id, config) => void (await runWidgetSave(() => space.saveWidgetConfig(id, config)))
            : undefined
        }
      />

      <CommentsThread targetType="entity" targetId={entity.id} />
    </main>
  );
}

// Its funding so far, and its links elsewhere.
function VentureFacts({ venture }: { venture: IVEntityDetail }) {
  const approved = venture.approvedFunding ?? 0;
  const goal = venture.metadata.fundingGoal ?? null;
  const goalPercent = goal ? percentOf(approved, goal) : null;
  const links = (venture.metadata.externalLinks ?? []).filter((link) => isHttpUrl(link.url));

  return (
    <section aria-label="Funding and External Links" className="grid gap-3 sm:grid-cols-3">
      <Card className="p-4">
        <Stat
          label="Approved Funding"
          value={formatMoney(approved)}
          note={goal !== null && `of ${formatMoney(goal)} goal${goalPercent === null ? "" : ` (${goalPercent}%)`}`}
        />
        {goalPercent !== null && (
          <ProgressBar label="Approved of funding goal" percent={goalPercent} className="mt-2" />
        )}
      </Card>

      <Card className="p-4">
        <Stat
          label="Disbursed Funding"
          value={formatMoney(venture.disbursedFunding ?? 0)}
          note="Derived from IV treasury ledger"
        />
      </Card>

      <Card className="p-4">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">External Links</p>
        {links.length === 0 ? (
          <HelperText className="mt-1">No external links added yet.</HelperText>
        ) : (
          <ul className="mt-1.5 flex flex-wrap gap-2">
            {links.map((link) => (
              <li key={`${link.label}-${link.url}`}>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-xs font-medium hover:border-primary/40 hover:bg-accent"
                >
                  <span>{link.label}</span>
                  <ExternalLink className="h-3 w-3 text-muted-foreground" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
