"use client";

import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { Button } from "@/components/ui/button";
import { IV_ACTIVITY_SOURCE_LABELS, IV_ACTIVITY_SOURCES, type IVActivitySource } from "@/lib/iv/types";

import { ACTIVITY_MORE_SIZE, ActivityItem, normalizeActivitySources, useActivityFeed } from "./activity-item";

// /iv/activity: a filter chip per source, then the whole log 20 at a time.
export function ActivityLog({ initialSources }: { initialSources: IVActivitySource[] }) {
  const [selected, setSelected] = useState<IVActivitySource[]>(normalizeActivitySources(initialSources));
  const feed = useActivityFeed(selected, ACTIVITY_MORE_SIZE);
  const items = feed.data?.pages.flatMap((page) => page.items) ?? [];

  function toggle(source: IVActivitySource) {
    setSelected((prev) => {
      const next = prev.includes(source) ? prev.filter((s) => s !== source) : [...prev, source];
      // Never an empty filter: unticking the last chip shows everything again.
      return next.length === 0 ? [...IV_ACTIVITY_SOURCES] : IV_ACTIVITY_SOURCES.filter((s) => next.includes(s));
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Show activity from
        </legend>
        <div className="flex flex-wrap gap-1.5">
          {IV_ACTIVITY_SOURCES.map((source) => {
            const on = selected.includes(source);
            return (
              <button
                key={source}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(source)}
                className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                  on
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border text-muted-foreground hover:bg-muted"
                }`}
              >
                {IV_ACTIVITY_SOURCE_LABELS[source]}
              </button>
            );
          })}
          {selected.length < IV_ACTIVITY_SOURCES.length ? (
            <Button type="button" variant="ghost" size="xs" onClick={() => setSelected([...IV_ACTIVITY_SOURCES])}>
              Show all
            </Button>
          ) : null}
        </div>
      </fieldset>

      <section className="rounded-xl border border-border bg-card px-5 py-2">
        {feed.isPending ? (
          <HelperText className="py-3">Loading activity…</HelperText>
        ) : feed.isError ? (
          <div className="flex flex-col items-start gap-2 py-3">
            <ErrorText>{feed.error.message}</ErrorText>
            <Button type="button" variant="ghost" size="xs" onClick={() => feed.refetch()}>
              Retry
            </Button>
          </div>
        ) : items.length === 0 ? (
          <HelperText className="py-3">No activity matches these filters.</HelperText>
        ) : (
          <ul aria-label="Activity" className="divide-y divide-border">
            {items.map((item) => (
              <ActivityItem key={item.id} item={item} />
            ))}
          </ul>
        )}
      </section>

      {feed.hasNextPage ? (
        <Button
          type="button"
          variant="secondary"
          className="self-start"
          disabled={feed.isFetchingNextPage}
          onClick={() => feed.fetchNextPage()}
        >
          {feed.isFetchingNextPage ? "Loading…" : `Show ${ACTIVITY_MORE_SIZE} more`}
        </Button>
      ) : null}
    </div>
  );
}
