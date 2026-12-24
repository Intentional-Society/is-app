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
