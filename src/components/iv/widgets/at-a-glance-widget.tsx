"use client";

import Link from "next/link";

import { HelperText } from "@/components/helper-text";
import { Stat } from "@/components/iv/stat";
import { Button } from "@/components/ui/button";
import { cardVariants } from "@/components/ui/card";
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
        <Link href="/iv/network" className={cardVariants({ tone: "inset", link: true })}>
          <Stat label="Active IVers" value={stats.activeMembers} note="View network map →" />
        </Link>

        <Link href="/iv/funds" className={cardVariants({ tone: "inset", link: true })}>
          <Stat label="Funds" value={stats.fundsCount} note={<>{stats.activeFundsCount} active · Browse →</>} />
        </Link>

        <Link href="/iv/ventures" className={cardVariants({ tone: "inset", link: true })}>
          <Stat
            label="Ventures & Projects"
            value={stats.venturesCount}
            note={
              <>
                {stats.internalVenturesCount} internal · {stats.externalProjectsCount} external
              </>
            }
          />
        </Link>

        {showFinancials ? (
          <Link href="/iv/system" className={cardVariants({ tone: "inset", link: true })}>
            <Stat
              label="Capital Committed"
              value={formatMoney(stats.totalCommitted)}
              note={
                <>
                  {formatMoney(stats.totalAllocated)} allocated · {formatMoney(stats.totalDisbursed)} disbursed
                </>
              }
            />
          </Link>
        ) : (
          <Link href="/iv/ventures" className={cardVariants({ tone: "inset", link: true })}>
            <Stat label="Seeking Funding" value={stats.seekingFundingCount} note="Proposal stage →" />
          </Link>
        )}
      </div>
    </div>
  );
}
