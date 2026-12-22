"use client";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import type { IVWidgetProps } from "@/lib/iv/widgets";

const formatUsd = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);

export function AtAGlanceWidget({ widget, context, isEditing, onUpdateConfig }: IVWidgetProps<"at_a_glance">) {
  const stats = context.stats;
  if (!stats) {
    return <p className="text-sm text-muted-foreground">No At-a-Glance metrics available yet.</p>;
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
          <p className="text-xs text-muted-foreground">View network map →</p>
        </Link>

        <Link
          href="/iv/funds"
          className="rounded-lg border border-border bg-background p-3 transition-colors hover:border-primary/40 hover:bg-accent"
        >
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Funds</p>
          <p className="mt-1 text-2xl font-semibold">{stats.fundsCount}</p>
          <p className="text-xs text-muted-foreground">{stats.activeFundsCount} active · Browse →</p>
        </Link>

        <Link
          href="/iv/ventures"
          className="rounded-lg border border-border bg-background p-3 transition-colors hover:border-primary/40 hover:bg-accent"
        >
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Ventures &amp; Projects</p>
          <p className="mt-1 text-2xl font-semibold">{stats.venturesCount}</p>
          <p className="text-xs text-muted-foreground">
            {stats.internalVenturesCount} internal · {stats.externalProjectsCount} external
          </p>
        </Link>

        {showFinancials ? (
          <Link
            href="/iv/system"
            className="rounded-lg border border-border bg-background p-3 transition-colors hover:border-primary/40 hover:bg-accent"
          >
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Capital Committed</p>
            <p className="mt-1 text-2xl font-semibold">{formatUsd(stats.totalCommitted)}</p>
            <p className="text-xs text-muted-foreground">
              {formatUsd(stats.totalAllocated)} allocated · {formatUsd(stats.totalDisbursed)} disbursed
            </p>
          </Link>
        ) : (
          <Link
            href="/iv/ventures"
            className="rounded-lg border border-border bg-background p-3 transition-colors hover:border-primary/40 hover:bg-accent"
          >
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Seeking Funding</p>
            <p className="mt-1 text-2xl font-semibold">{stats.seekingFundingCount}</p>
            <p className="text-xs text-muted-foreground">Proposal stage →</p>
          </Link>
        )}
      </div>
    </div>
  );
}
