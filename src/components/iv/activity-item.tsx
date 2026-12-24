"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";

import { ivActivityKey } from "@/app/iv/query-keys";
import { HelperText } from "@/components/helper-text";
import { LocalTime } from "@/components/local-time";
import { apiClient } from "@/lib/api";
import { IV_ACTIVITY_SOURCES, type IVActivityItem, type IVActivitySource } from "@/lib/iv/types";
import { memberHref } from "@/lib/member-href";
import { readJson } from "@/lib/read-json";

// One feed line: <actor> <verb> <target> <detail> · <date>. Shared by the
// dashboard widget and /iv/activity (docs/design-iv-activity-feed.md).
export function ActivityItem({ item }: { item: IVActivityItem }) {
  return (
    <li className="flex flex-col gap-0.5 py-2 text-sm leading-snug">
      <p>
        {item.actor ? (
          <Link href={memberHref(item.actor)} className="font-medium hover:underline">
            {item.actor.displayName ?? "A member"}
          </Link>
        ) : (
          <span className="font-medium">A former member</span>
        )}{" "}
        {item.verb}{" "}
        {item.target ? (
          <Link href={item.target.href as Route} className="font-medium hover:underline">
            {item.target.label}
          </Link>
        ) : null}
        {item.detail ? <span className="text-muted-foreground"> {item.detail}</span> : null}
        {item.detailAt ? (
          <span className="text-muted-foreground">
            {" "}
            <LocalTime iso={item.detailAt} withTime />
          </span>
        ) : null}
      </p>
      <HelperText as="span" size="xs">
        {/* A ledger entry has a date and no time. */}
        <LocalTime iso={item.occurredAt} withTime day={item.source === "money_moved"} />
      </HelperText>
    </li>
  );
}

// Sorted and de-duplicated, in the registry's order, so one choice of sources
// always maps to one query key and one `sources` parameter.
export function normalizeActivitySources(sources: readonly IVActivitySource[] | undefined): IVActivitySource[] {
  if (!sources || sources.length === 0) return [...IV_ACTIVITY_SOURCES];
  return IV_ACTIVITY_SOURCES.filter((s) => sources.includes(s));
}

export const ACTIVITY_MORE_SIZE = 20;

// Pages of activity: the first page holds `firstPageSize` items, each later
// one ACTIVITY_MORE_SIZE.
export function useActivityFeed(sources: readonly IVActivitySource[], firstPageSize: number) {
  const all = sources.length === IV_ACTIVITY_SOURCES.length;
  return useInfiniteQuery({
    queryKey: [...ivActivityKey(sources), firstPageSize],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) =>
      readJson(
        await apiClient.api.iv.activity.$get({
          query: {
            ...(all ? {} : { sources: sources.join(",") }),
            limit: String(pageParam === null ? firstPageSize : ACTIVITY_MORE_SIZE),
            ...(pageParam === null ? {} : { before: pageParam }),
          },
        }),
        "Couldn't load activity",
      ),
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}
