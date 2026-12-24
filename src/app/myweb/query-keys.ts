import { isRelationValue, RELATION_VALUES, type RelationValue } from "@/lib/relation-value";

export const RELATION_CANDIDATES_QUERY_KEY = ["relations", "candidates"] as const;
export const RELATION_SUBGRAPH_QUERY_KEY = ["relations", "subgraph"] as const;

export const relationValueQueryKey = (relateeId: string) => ["relations", "value", relateeId] as const;

export const RELATION_MINI_MAPS_QUERY_KEY = ["relations", "mini-map"] as const;
export const relationMiniMapQueryKey = (profileId: string) => [...RELATION_MINI_MAPS_QUERY_KEY, profileId] as const;

export type SubgraphViewOptions = {
  hops: 1 | 2;
};

// Shared by the server prefetch and the client, so the cache hits on mount.
export const DEFAULT_SUBGRAPH_VIEW: SubgraphViewOptions = {
  hops: 2,
};

export const VIEW_STORAGE_KEY = "isweb-graph-view";

// Anything malformed is null, so the caller keeps the default. Strict, because
// the result feeds the query key and a bad shape would fail every fetch.
export function parseStoredView(raw: string | null): SubgraphViewOptions | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && "hops" in parsed && (parsed.hops === 1 || parsed.hops === 2)) {
      return { hops: parsed.hops };
    }
  } catch {
    // fall through to null
  }
  return null;
}

// Which relation depths (1..4) the graph draws. Outside the query key, so a
// toggle re-filters cached data without refetching.
export type RelationValueFilter = ReadonlySet<RelationValue>;

export const VALUE_FILTER_STORAGE_KEY = "isweb-graph-value-filter";

// A factory, so no caller can mutate a shared Set.
export const defaultValueFilter = (): Set<RelationValue> => new Set(RELATION_VALUES);

// A stored empty array is the "show just me" state; a missing or garbled value
// is null.
export function parseStoredValueFilter(raw: string | null): Set<RelationValue> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return new Set(parsed.filter(isRelationValue));
  } catch {
    // fall through to null
  }
  return null;
}

// A multiplier on NEIGHBOR_GAP_BASE. Normalization already holds density
// constant, so one value reads the same on every web.
export const SPACING_STORAGE_KEY = "isweb-graph-spacing";
export const SPACING_MIN = 0.6;
export const SPACING_MAX = 1.2;
export const SPACING_STEP = 0.05;
export const DEFAULT_SPACING = 0.9;

// A finite number, clamped so a stale or hand-edited value can't wreck the
// layout; anything else is null.
export function parseStoredSpacing(raw: string | null): number | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "number" && Number.isFinite(parsed)) {
      return Math.min(SPACING_MAX, Math.max(SPACING_MIN, parsed));
    }
  } catch {
    // fall through to null
  }
  return null;
}
