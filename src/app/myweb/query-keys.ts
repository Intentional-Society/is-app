import type { QueryClient } from "@tanstack/react-query";

import type { RelationCandidatesFeed } from "@/lib/api-types";

// The suggestion feed, your graph, and what a member's profile shows of your
// relation to them. All start with "relations", so one invalidation covers them.
const RELATIONS_QUERY_KEY = ["relations"] as const;
export const RELATION_CANDIDATES_QUERY_KEY = [...RELATIONS_QUERY_KEY, "candidates"] as const;
export const RELATION_SUBGRAPH_QUERY_KEY = [...RELATIONS_QUERY_KEY, "subgraph"] as const;
export const relationValueQueryKey = (relateeId: string) => [...RELATIONS_QUERY_KEY, "value", relateeId] as const;
export const relationMiniMapQueryKey = (profileId: string) => [...RELATIONS_QUERY_KEY, "mini-map", profileId] as const;

export const refreshRelations = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ queryKey: RELATIONS_QUERY_KEY });

// After relating to a member: their card leaves the feed at once, and the refresh
// brings in the new edge and whoever they lead to.
export const showNewRelation = (queryClient: QueryClient, relateeId: string) => {
  const isOther = (c: { id: string }) => c.id !== relateeId;
  queryClient.setQueryData<RelationCandidatesFeed>(
    RELATION_CANDIDATES_QUERY_KEY,
    (feed) =>
      feed && { suggestions: feed.suggestions.filter(isOther), otherMembers: feed.otherMembers.filter(isOther) },
  );
  return refreshRelations(queryClient);
};

export type SubgraphViewOptions = {
  hops: 1 | 2;
};

// Shared by the server prefetch and the client, so the cache hits on mount.
export const DEFAULT_SUBGRAPH_VIEW: SubgraphViewOptions = {
  hops: 2,
};
