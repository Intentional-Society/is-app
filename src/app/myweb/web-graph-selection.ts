import type { Edge, Node } from "@xyflow/react";

// Selection-driven derivations for the WebGraph: a selected node's path back to
// the center, and the decorations that light it and dim the rest. Pure; see
// web-graph-selection.test.ts.

// Dimming blends toward the canvas rather than lowering opacity, which would show
// edge endpoints through an avatar. A dimmed element keeps this much of its color.
export const DIM_KEEP = 0.7;

// xyflow z-indexes edges and nodes from 0. Each tier sits above the last: lit
// path, then hover, then the edge-number pill. Within a tier, node > edge keeps
// avatars over their lines.
export const SELECTION_EDGE_Z = 1000;
export const SELECTION_NODE_Z = 1001;
export const HOVER_EDGE_Z = 1002;
export const HOVER_NODE_Z = 1003;
// The pill renders in xyflow's edge-label layer, before the nodes in the DOM and
// with no stacking context of its own, so without this an avatar paints over it.
export const EDGE_LABEL_Z = 1004;

// Edge ids are `relator->relatee`; member ids are UUIDs, so the split is clean.
const EDGE_ID_SEP = "->";
export const edgeId = (relatorId: string, relateeId: string): string => `${relatorId}${EDGE_ID_SEP}${relateeId}`;
export const edgeEndpoints = (id: string): [relatorId: string, relateeId: string] => {
  const [relatorId, relateeId] = id.split(EDGE_ID_SEP);
  return [relatorId, relateeId];
};

// BFS parent pointers from `centerId` over the undirected edges (center → null;
// unreachable nodes absent). Ties go to the edge seen first.
export function shortestPathTree(
  edges: ReadonlyArray<{ relatorId: string; relateeId: string }>,
  centerId: string,
): Map<string, string | null> {
  const parent = new Map<string, string | null>();
  const adj = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    const list = adj.get(a);
    if (list) list.push(b);
    else adj.set(a, [b]);
  };
  for (const e of edges) {
    link(e.relatorId, e.relateeId);
    link(e.relateeId, e.relatorId);
  }
  parent.set(centerId, null);
  const queue = [centerId];
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i];
    for (const nb of adj.get(cur) ?? []) {
      if (!parent.has(nb)) {
        parent.set(nb, cur);
        queue.push(nb);
      }
    }
  }
  return parent;
}

// The node and edge ids from the selected node back to the center. Each hop adds
// both edge-id directions, since only one exists and set membership picks it.
export function pathToCenter(
  selectedNodeId: string | null,
  parentByNode: ReadonlyMap<string, string | null>,
): { pathNodeIds: Set<string>; pathEdgeIds: Set<string> } {
  const pathNodeIds = new Set<string>();
  const pathEdgeIds = new Set<string>();
  if (selectedNodeId === null) return { pathNodeIds, pathEdgeIds };
  let cur: string | null | undefined = selectedNodeId;
  while (cur != null) {
    pathNodeIds.add(cur);
    const par = parentByNode.get(cur);
    if (par == null) break;
    pathEdgeIds.add(edgeId(par, cur));
    pathEdgeIds.add(edgeId(cur, par));
    cur = par;
  }
  return { pathNodeIds, pathEdgeIds };
}

type EdgeDecoration = {
  // Painted success-green and lifted.
  litEdgeIds: ReadonlySet<string>;
  // The mini-map doesn't dim: its lit path is content, not a spotlight.
  dimUnlit: boolean;
  // False in the read-only mini-map.
  edgesClickable: boolean;
  hoverEdgeId: string | null;
};

// Untouched edges are returned by reference, so this stays a cheap diff.
export function decorateEdges<E extends Edge<{ isOutgoing?: boolean }>>(
  edges: readonly E[],
  { litEdgeIds, dimUnlit, edgesClickable, hoverEdgeId }: EdgeDecoration,
): E[] {
  return edges.map((e) => {
    // A pointer only on your own edges, whose number is clickable too.
    const cursor = edgesClickable && e.data?.isOutgoing === true;
    const onPath = litEdgeIds.has(e.id);
    const dim = dimUnlit && !onPath;
    const hovered = e.id === hoverEdgeId;
    if (!cursor && !onPath && !dim && !hovered) return e;
    const next = { ...e } as E;
    // On the edge's <g>, so it covers the wider invisible hit path too.
    if (cursor) next.className = "cursor-pointer";
    if (onPath) {
      next.style = { ...e.style, stroke: "var(--color-success)", strokeOpacity: 1 };
      next.zIndex = SELECTION_EDGE_Z;
    } else if (dim) {
      next.style = {
        ...e.style,
        stroke: `color-mix(in srgb, var(--color-canvas-foreground) ${DIM_KEEP * 100}%, var(--color-canvas))`,
      };
    }
    // Hover outranks the lit path.
    if (hovered) next.zIndex = HOVER_EDGE_Z;
    return next;
  });
}

// Lifts lit nodes above the rest and hovered nodes above those. Returns the same
// array when nothing is lifted, so the caller's memo stays stable.
export function decorateNodes<N extends Node>(
  nodes: N[],
  { litNodeIds, hoverNodeIds }: { litNodeIds: ReadonlySet<string>; hoverNodeIds: ReadonlySet<string> },
): N[] {
  if (litNodeIds.size === 0 && hoverNodeIds.size === 0) return nodes;
  return nodes.map((n) => {
    if (hoverNodeIds.has(n.id)) return { ...n, zIndex: HOVER_NODE_Z } as N;
    if (litNodeIds.has(n.id)) return { ...n, zIndex: SELECTION_NODE_Z } as N;
    return n;
  });
}
