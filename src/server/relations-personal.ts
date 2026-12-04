import { and, asc, eq, inArray, isNotNull, ne, or, type SQL } from "drizzle-orm";

import { attachAvatarUrls } from "./avatars";
import { db } from "./db";
import { profiles, relations } from "./schema";

// The viewer's own relationship web, rendered as a subgraph, plus the shared
// node/edge helpers that the profile mini-map (relations-mini-map) reuses.

export type SubgraphNode = {
  id: string;
  slug: string | null;
  displayName: string | null;
  avatarUrl: string | null;
};

export type SubgraphEdge = {
  relatorId: string;
  relateeId: string;
  value: number;
};

// Confirmed relations matching `where`. Hints (value IS NULL) live in the
// suggestion feed, never in a rendered web.
export const confirmedEdges = async (where?: SQL) =>
  (await db
    .select({
      relatorId: relations.relatorId,
      relateeId: relations.relateeId,
      value: relations.value,
      createdAt: relations.createdAt,
    })
    .from(relations)
    .where(and(isNotNull(relations.value), where))) as (SubgraphEdge & { createdAt: Date })[];

// The ids among `ids` whose profile is hidden or deactivated. A rendered web
// drops those nodes and every edge touching them, for every viewer.
export const hiddenProfileIds = async (ids: string[]): Promise<Set<string>> => {
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(inArray(profiles.id, ids), or(eq(profiles.hidden, true), isNotNull(profiles.deactivatedAt))));
  return new Set(rows.map((r) => r.id));
};

// The nodes for `ids`, by display name, with signed avatar URLs.
export const loadNodes = async (ids: Iterable<string>): Promise<SubgraphNode[]> => {
  const rows = await db
    .select({
      id: profiles.id,
      slug: profiles.slug,
      displayName: profiles.displayName,
      avatarPath: profiles.avatarPath,
    })
    .from(profiles)
    .where(inArray(profiles.id, [...ids]))
    .orderBy(asc(profiles.displayName));
  return attachAvatarUrls(rows);
};

const toEdge = ({ relatorId, relateeId, value }: SubgraphEdge): SubgraphEdge => ({ relatorId, relateeId, value });

// Hidden and deactivated profiles are excluded as nodes and their edges
// dropped, so the web never shows a dangling edge; admins see the same web
// as anyone. The center is exempt — the viewer's own web always includes
// themselves.
export const getPersonalWeb = async (params: {
  centerId: string;
  includeIncoming: boolean;
  includeOutgoing: boolean;
  hops: 1 | 2;
}) => {
  const { centerId, includeIncoming, includeOutgoing, hops } = params;

  // First hop — direct relations involving centerId, in the chosen directions.
  const directions = [
    ...(includeOutgoing ? [eq(relations.relatorId, centerId)] : []),
    ...(includeIncoming ? [eq(relations.relateeId, centerId)] : []),
  ];
  const firstHop = directions.length > 0 ? await confirmedEdges(or(...directions)) : [];

  const hidden = await hiddenProfileIds(firstHop.flatMap((e) => [e.relatorId, e.relateeId]));
  hidden.delete(centerId);
  const isVisible = (e: SubgraphEdge) => !hidden.has(e.relatorId) && !hidden.has(e.relateeId);

  const edges = firstHop.filter(isVisible).map(toEdge);
  const nodeIds = new Set([centerId, ...edges.flatMap((e) => [e.relatorId, e.relateeId])]);

  // Second hop — what the first-hop neighbors point at: their relations to
  // each other and to second-degree members. None of these edges touch the
  // center, so none repeats a first-hop edge.
  const neighborIds = [...nodeIds].filter((id) => id !== centerId);
  if (hops === 2 && neighborIds.length > 0) {
    const secondHop = await confirmedEdges(
      and(inArray(relations.relatorId, neighborIds), ne(relations.relateeId, centerId)),
    );
    for (const id of await hiddenProfileIds(secondHop.map((e) => e.relateeId))) hidden.add(id);
    for (const e of secondHop.filter(isVisible)) {
      edges.push(toEdge(e));
      nodeIds.add(e.relateeId);
    }
  }

  return { centerId, nodes: await loadNodes(nodeIds), edges };
};
