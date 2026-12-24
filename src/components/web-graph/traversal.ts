// Walking a web. Edges are directed (relator → relatee) but walked both ways.
// Pure; see web-graph-traversal.test.ts.

export type Relation = { relatorId: string; relateeId: string };

// Edge ids are `relator->relatee`; member ids are UUIDs, so the split is clean.
const EDGE_ID_SEP = "->";
export const edgeId = (relatorId: string, relateeId: string): string => `${relatorId}${EDGE_ID_SEP}${relateeId}`;
export const edgeEndpoints = (id: string): [relatorId: string, relateeId: string] => {
  const [relatorId, relateeId] = id.split(EDGE_ID_SEP);
  return [relatorId, relateeId];
};

// A breadth-first walk from `startId`: every node it reaches, in the order it
// reaches them, mapped to the node it came from (null for the start). So the
// parents trace a shortest path back. Ties go to the edge seen first, or with
// `sorted` to the lowest id, whatever order the edges come in.
export function breadthFirst(
  edges: readonly Relation[],
  startId: string,
  { sorted = false } = {},
): Map<string, string | null> {
  const neighbors = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    const list = neighbors.get(a);
    if (list) list.push(b);
    else neighbors.set(a, [b]);
  };
  for (const e of edges) {
    link(e.relatorId, e.relateeId);
    link(e.relateeId, e.relatorId);
  }
  if (sorted) for (const list of neighbors.values()) list.sort();

  // A Map visits entries added while it is being iterated, so it is the queue.
  const parentOf = new Map<string, string | null>([[startId, null]]);
  for (const id of parentOf.keys()) {
    for (const neighbor of neighbors.get(id) ?? []) {
      if (!parentOf.has(neighbor)) parentOf.set(neighbor, id);
    }
  }
  return parentOf;
}

// The nodes from `id` back to the start of a breadthFirst walk. Just `id` when
// the walk never reached it.
export function pathToStart(id: string, parentOf: ReadonlyMap<string, string | null>): string[] {
  const path = [id];
  for (let parent = parentOf.get(id); parent != null; parent = parentOf.get(parent)) path.push(parent);
  return path;
}

// The ids of the edges along a path of nodes. Each hop adds both directions,
// since only one may exist and set membership picks it.
export function edgeIdsAlong(path: readonly string[]): Set<string> {
  const ids = new Set<string>();
  for (let i = 1; i < path.length; i++) {
    ids.add(edgeId(path[i - 1], path[i]));
    ids.add(edgeId(path[i], path[i - 1]));
  }
  return ids;
}
