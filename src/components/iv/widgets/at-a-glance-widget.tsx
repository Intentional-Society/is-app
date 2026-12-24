"use client";

import Link from "next/link";

import { HelperText } from "@/components/helper-text";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/iv/money";
import type { IVWidgetProps } from "@/lib/iv/widgets";

export function AtAGlanceWidget({ widget, context, isEditing, onUpdateConfig }: IVWidgetProps<"at_a_glance">) {
  const stats = context.stats;
  if (!stats) {
    return <HelperText>No At-a-Glance metrics available yet.</HelperText>;
  }

  const showFinancials = widget.config.showFinancials ?? true;
  const canToggle = Boolean(isEditing && onUpdateConfig) || Boolean(onUpdateConfig);

  return (
    <div className="flex flex-col gap-3">
      {canToggle && onUpdateConfig ? (
        <div className="flex items-center justify-end">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => onUpdateConfig({ ...widget.config, showFinancials: !showFinancials })}
          >
            {showFinancials ? "Hide financial totals" : "Show financial totals"}
          </Button>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          href="/iv/network"
          className="rounded-lg border border-border bg-background p-3 transition-colors hover:border-primary/40 hover:bg-accent"
        >
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Active IVers</p>
          <p className="mt-1 text-2xl font-semibold">{stats.activeMembers}</p>
          <HelperText size="xs">View network map →</HelperText>
        </Link>

        <Link
          href="/iv/funds"
          className="rounded-lg border border-border bg-background p-3 transition-colors hover:border-primary/40 hover:bg-accent"
        >
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Funds</p>
          <p className="mt-1 text-2xl font-semibold">{stats.fundsCount}</p>
          <HelperText size="xs">{stats.activeFundsCount} active · Browse →</HelperText>
        </Link>

        <Link
          href="/iv/ventures"
          className="rounded-lg border border-border bg-background p-3 transition-colors hover:border-primary/40 hover:bg-accent"
        >
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Ventures &amp; Projects</p>
          <p className="mt-1 text-2xl font-semibold">{stats.venturesCount}</p>
          <HelperText size="xs">
            {stats.internalVenturesCount} internal · {stats.externalProjectsCount} external
          </HelperText>
        </Link>

        {showFinancials ? (
          <Link
            href="/iv/system"
            className="rounded-lg border border-border bg-background p-3 transition-colors hover:border-primary/40 hover:bg-accent"
          >
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Capital Committed</p>
            <p className="mt-1 text-2xl font-semibold">{formatMoney(stats.totalCommitted)}</p>
            <HelperText size="xs">
              {formatMoney(stats.totalAllocated)} allocated · {formatMoney(stats.totalDisbursed)} disbursed
            </HelperText>
          </Link>
        ) : (
          <Link
            href="/iv/ventures"
            className="rounded-lg border border-border bg-background p-3 transition-colors hover:border-primary/40 hover:bg-accent"
          >
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Seeking Funding</p>
            <p className="mt-1 text-2xl font-semibold">{stats.seekingFundingCount}</p>
            <HelperText size="xs">Proposal stage →</HelperText>
          </Link>
        )}
      </div>
    </div>
  );
}
