import { useEffect, useState } from "react";

import { DEFAULT_SPACING } from "@/components/web-graph/framing";
import { isRelationValue, RELATION_VALUES, type RelationValue } from "@/lib/relation-value";

import { DEFAULT_SUBGRAPH_VIEW, type SubgraphViewOptions } from "./query-keys";

// What a member chose in the map's controls, kept per browser. Each value has a
// default, a storage key, and a parser that answers null for anything missing or
// malformed, so a stale or hand-edited entry falls back to the default.

export const VIEW_STORAGE_KEY = "isweb-graph-view";
const VALUE_FILTER_STORAGE_KEY = "isweb-graph-value-filter";
export const SPACING_STORAGE_KEY = "isweb-graph-spacing";

const parseJson = (raw: string | null): unknown => {
  try {
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
};

// Strict, because the result feeds the query key and a bad shape would fail
// every fetch.
function parseStoredView(raw: string | null): SubgraphViewOptions | null {
  const parsed = parseJson(raw) as { hops?: unknown } | null;
  return parsed?.hops === 1 || parsed?.hops === 2 ? { hops: parsed.hops } : null;
}

// Which relation depths (1..4) the graph draws. Outside the query key, so a
// toggle re-filters cached data without refetching.
export type RelationValueFilter = ReadonlySet<RelationValue>;
const ALL_VALUES: RelationValueFilter = new Set(RELATION_VALUES);

// A stored empty array is the "show just me" state.
function parseStoredValueFilter(raw: string | null): RelationValueFilter | null {
  const parsed = parseJson(raw);
  return Array.isArray(parsed) ? new Set(parsed.filter(isRelationValue)) : null;
}

// A multiplier on the gap between neighbors (exploreFraming in framing.ts), which
// holds density constant, so one value reads the same on every web.
export const SPACING_MIN = 0.6;
export const SPACING_MAX = 1.2;
export const SPACING_STEP = 0.05;

export function parseStoredSpacing(raw: string | null): number | null {
  const parsed = parseJson(raw);
  if (typeof parsed !== "number" || !Number.isFinite(parsed)) return null;
  return Math.min(SPACING_MAX, Math.max(SPACING_MIN, parsed));
}

// State that remembers what the member last set. The stored value is read in an
// effect rather than the initializer, so the first render matches the server's.
// Only a choice is stored. Earlier versions stored the defaults too, so a new
// default won't reach browsers that opened the map with one of those.
function useStoredState<T>(
  key: string,
  initial: T,
  parse: (raw: string | null) => T | null,
  toJson = (v: T): unknown => v,
) {
  const [value, setValue] = useState(initial);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once, on mount
  useEffect(() => {
    const stored = parse(window.localStorage.getItem(key));
    if (stored !== null) setValue(stored);
  }, []);
  const choose = (next: T) => {
    setValue(next);
    window.localStorage.setItem(key, JSON.stringify(toJson(next)));
  };
  return [value, choose] as const;
}

export function useWebGraphSettings() {
  const [view, setView] = useStoredState(VIEW_STORAGE_KEY, DEFAULT_SUBGRAPH_VIEW, parseStoredView);
  const [valueFilter, setValueFilter] = useStoredState(
    VALUE_FILTER_STORAGE_KEY,
    ALL_VALUES,
    parseStoredValueFilter,
    (values) => [...values],
  );
  const [spacing, setSpacing] = useStoredState(SPACING_STORAGE_KEY, DEFAULT_SPACING, parseStoredSpacing);
  // True once the stored choices are in, a render after mount.
  const [restored, setRestored] = useState(false);
  useEffect(() => setRestored(true), []);

  const toggleValue = (value: RelationValue) => {
    const next = new Set(valueFilter);
    if (!next.delete(value)) next.add(value);
    setValueFilter(next);
  };
  return { restored, view, setView, valueFilter, toggleValue, spacing, setSpacing };
}

export type WebGraphSettings = ReturnType<typeof useWebGraphSettings>;
