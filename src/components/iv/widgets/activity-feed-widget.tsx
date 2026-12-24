"use client";

import type { Route } from "next";
import Link from "next/link";

import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { Button } from "@/components/ui/button";
import { IV_ACTIVITY_SOURCES } from "@/lib/iv/types";
import type { IVWidgetProps } from "@/lib/iv/widgets";

import { ACTIVITY_MORE_SIZE, ActivityItem, normalizeActivitySources, useActivityFeed } from "../activity-item";

export const ACTIVITY_GLANCE_SIZE = 3;

// The dashboard's activity feed: the three newest items at a glance, then
// "Show 20 more" inside a fixed-height scroll area so the rest of the
// dashboard stays put. Fetches its own pages (docs/design-iv-activity-feed.md).
export function ActivityFeedWidget({ widget }: IVWidgetProps<"activity_feed">) {
  const sources = normalizeActivitySources(widget.config.sources);
  const feed = useActivityFeed(sources, ACTIVITY_GLANCE_SIZE);
  const items = feed.data?.pages.flatMap((page) => page.items) ?? [];
  const expanded = (feed.data?.pages.length ?? 0) > 1;
  const allHref =
    sources.length === IV_ACTIVITY_SOURCES.length ? "/iv/activity" : `/iv/activity?sources=${sources.join(",")}`;

  if (feed.isPending) return <HelperText>Loading activity…</HelperText>;

  if (feed.isError && !feed.data) {
    return (
      <div className="flex flex-col items-start gap-2">
        <ErrorText>{feed.error.message}</ErrorText>
        <Button type="button" variant="ghost" size="xs" onClick={() => feed.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {items.length === 0 ? (
        <HelperText>No activity yet.</HelperText>
      ) : (
        <ul
          aria-label="Recent activity"
          className={`divide-y divide-border ${expanded ? "max-h-96 overflow-y-auto pr-1" : ""}`}
        >
          {items.map((item) => (
            <ActivityItem key={item.id} item={item} />
          ))}
        </ul>
      )}
      {/* The button below tries again. */}
      <ErrorText>{feed.isFetchNextPageError && feed.error.message}</ErrorText>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {feed.hasNextPage ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={feed.isFetchingNextPage}
            onClick={() => feed.fetchNextPage()}
          >
            {feed.isFetchingNextPage ? "Loading…" : `Show ${ACTIVITY_MORE_SIZE} more`}
          </Button>
        ) : null}
        <Link href={allHref as Route} className="underline hover:text-foreground">
          See all activity
        </Link>
      </div>
    </div>
  );
}
