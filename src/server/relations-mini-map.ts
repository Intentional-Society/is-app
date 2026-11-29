import {
  confirmedEdges,
  hiddenProfileIds,
  loadNodes,
  type SubgraphEdge,
  type SubgraphNode,
} from "./relations-personal";

// The read-only "mini-map" embedded on a member's profile page: the profile
// member, the viewer, and the most relationally-relevant people connecting or
// surrounding them. Distinct from getPersonalWeb (the viewer's own full web) —
// here the emphasized node is *them*, and the node set is chosen by how it
// relates the viewer and the profile member.
export type ProfileMiniMap = {
  // The profile member — drawn larger, and the layout root.
  emphasizedId: string;
  // The caller — always rendered (counts toward the node budget).
  viewerId: string;
  nodes: SubgraphNode[];
  edges: SubgraphEdge[];
  // The shortest confirmed-relation path back to the viewer (ties broken by
  // strongest average), ordered emphasizedId → … → viewerId (inclusive). Empty
  // when no path within two hops (and no direct edge) reaches the viewer.
  pathToViewer: string[];
};

type Bridge = { path: string[]; avg: number; intermediaries: string[] };

// Builds the mini-map for `profileId` as seen by `viewerId`. The node set always
// holds them + you, then fills up to `maxNodes` from three prioritized criteria:
//   1. mutual connections — a single intermediary X with you—X—them both
//      confirmed (either direction), ranked by the average value of that 2-edge
//      path, descending;
//   2. two-hop bridges — a pair X,Y with you—X—Y—them confirmed (X,Y not
//      mutuals), ranked by the 3-edge average, descending; both get added;
//   3. them's closest outgoing relations, by value (4→1) then createdAt (oldest
//      first).
// The lit path is the shortest bridge among those rendered (a direct edge wins,
// then a mutual, then a two-hop), ties broken by the strongest average. Hidden/
// deactivated endpoints are pruned for everyone, admins included; them and you
// are exempt since they anchor the map.
// At MVP scale (≤100 members) loading the whole confirmed-edge set and doing the
// bridge enumeration in JS is trivial; revisit if the network grows large.
export const getProfileMiniMap = async (params: {
  viewerId: string;
  profileId: string;
  maxNodes?: number;
}): Promise<ProfileMiniMap> => {
  const { viewerId, profileId } = params;
  const maxNodes = params.maxNodes ?? 10;

  const allEdges = await confirmedEdges();
  const hidden = await hiddenProfileIds([...new Set(allEdges.flatMap((e) => [e.relatorId, e.relateeId]))]);
  hidden.delete(viewerId);
  hidden.delete(profileId);
  const visibleEdges = allEdges.filter((e) => !hidden.has(e.relatorId) && !hidden.has(e.relateeId));

  // Undirected view: the confirmed edge values on each unordered pair (1 or 2,
  // for one- or two-directional ties) and each node's neighbor set.
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const pairValues = new Map<string, number[]>();
  const neighbors = new Map<string, Set<string>>();
  const addNeighbor = (a: string, b: string) => neighbors.set(a, (neighbors.get(a) ?? new Set<string>()).add(b));
  for (const e of visibleEdges) {
    const key = pairKey(e.relatorId, e.relateeId);
    pairValues.set(key, [...(pairValues.get(key) ?? []), e.value]);
    addNeighbor(e.relatorId, e.relateeId);
    addNeighbor(e.relateeId, e.relatorId);
  }
  const neighborsOf = (id: string): ReadonlySet<string> => neighbors.get(id) ?? new Set();
  // Average of all confirmed edges along a node sequence (Q3: every edge on the
  // path between the viewer and the profile member).
  const avgPath = (seq: readonly string[]): number => {
    const vals = seq.slice(1).flatMap((id, i) => pairValues.get(pairKey(seq[i], id)) ?? []);
    return vals.length === 0 ? 0 : vals.reduce((a, b) => a + b, 0) / vals.length;
  };
  const bridge = (intermediaries: string[]): Bridge => {
    const path = [viewerId, ...intermediaries, profileId];
    return { path, avg: avgPath(path), intermediaries };
  };
  const strongestFirst = (a: Bridge, b: Bridge) =>
    b.avg - a.avg || a.intermediaries.join().localeCompare(b.intermediaries.join());

  const viewerNeighbors = neighborsOf(viewerId);
  const profileNeighbors = neighborsOf(profileId);

  // Criterion 1 — single-hop mutuals (you—X—them).
  const mutuals = [...viewerNeighbors]
    .filter((x) => x !== profileId && profileNeighbors.has(x))
    .map((x) => bridge([x]))
    .sort(strongestFirst);

  // Criterion 2 — two-hop bridges (you—X—Y—them) where neither intermediary is
  // itself a mutual.
  const twoHops: Bridge[] = [];
  for (const x of viewerNeighbors) {
    if (x === profileId || profileNeighbors.has(x)) continue; // x is them, or a mutual
    for (const y of neighborsOf(x)) {
      if (y === viewerId || y === profileId || y === x) continue;
      if (!profileNeighbors.has(y) || viewerNeighbors.has(y)) continue; // y must bridge to them, and not be a mutual
      twoHops.push(bridge([x, y]));
    }
  }
  twoHops.sort(strongestFirst);

  // Criterion 3 — them's closest outgoing relations: value 4→1, ties by oldest.
  const closest = visibleEdges
    .filter((e) => e.relatorId === profileId)
    .sort((a, b) => b.value - a.value || a.createdAt.getTime() - b.createdAt.getTime());

  // Fill the node set (them + you always in) by priority until the budget caps.
  const nodeIds = new Set<string>([profileId, viewerId]);
  for (const id of [
    ...mutuals.flatMap((b) => b.intermediaries),
    ...twoHops.flatMap((b) => b.intermediaries),
    ...closest.map((e) => e.relateeId),
  ]) {
    if (nodeIds.size >= maxNodes) break;
    nodeIds.add(id);
  }

  // Lit path: the shortest bridge whose nodes all made it in — a direct you↔them
  // edge wins outright, then a mutual, then a two-hop. Ties within a length are
  // broken by the strongest average, then deterministically.
  const directEdge = viewerNeighbors.has(profileId) ? [bridge([])] : [];
  const [lit] = [...directEdge, ...mutuals, ...twoHops]
    .filter((b) => b.intermediaries.every((id) => nodeIds.has(id)))
    .sort((a, b) => a.path.length - b.path.length || b.avg - a.avg || a.path.join().localeCompare(b.path.join()));
  // Ordered them → … → you, matching the contract.
  const pathToViewer = lit ? [...lit.path].reverse() : [];

  // Every confirmed edge among the final node set, so the rendered web shows all
  // interconnections (not just the lit path).
  const edges = visibleEdges
    .filter((e) => nodeIds.has(e.relatorId) && nodeIds.has(e.relateeId))
    .map(({ relatorId, relateeId, value }) => ({ relatorId, relateeId, value }));

  return { emphasizedId: profileId, viewerId, nodes: await loadNodes(nodeIds), edges, pathToViewer };
};
