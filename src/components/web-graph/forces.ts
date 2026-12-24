import { forceCollide, forceLink, forceManyBody, forceSimulation, type Simulation } from "d3-force";

// The physics of the layout: every force, its strength, and how hot the
// simulation runs. Tune the web's shape here. The starting positions are in
// seed.ts, and framing.ts scales the result, so distances here are relative.

// d3-force mutates these in place.
export type SimNode = {
  id: string;
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  // Set to hold the node in place.
  fx?: number | null;
  fy?: number | null;
};

export type SimEdge = {
  source: string | SimNode;
  target: string | SimNode;
  value: number;
};

export type WebSimulation = Simulation<SimNode, SimEdge>;

// Every node pushes every other away.
const REPULSION = -800;
// Two nodes closer than twice this overlap, and are pushed apart.
const NODE_RADIUS = 60;
// 1..4 → spring rest-length (230 → 110): stronger relations sit closer, as a
// bias the other forces can override.
export const linkDistance = (value: number) => 270 - value * 40;
// A node within this distance of an edge it isn't on is pushed off it.
export const EDGE_CLEARANCE = 70;
const EDGE_PUSH = 0.7;

// Heat ("alpha") starts at one of these and cools. A first layout runs hot; an
// update starts gently, since existing nodes are already at rest.
const FIRST_LAYOUT_ALPHA = 1;
const UPDATE_ALPHA = 0.6;
// d3's default of 0.001 runs ~5s, the last ~3s of it invisible sub-pixel motion;
// this ends at ~1.8s without hurrying the visible settling.
const REST_ALPHA = 0.08;
const DRAG_ALPHA = 0.3;

// There is no centering force: with you pinned at the origin it would only bunch
// the other nodes onto the center, fighting the link distances.
export function createSimulation(nodes: SimNode[], edges: SimEdge[], { isFirstLayout }: { isFirstLayout: boolean }) {
  return forceSimulation(nodes)
    .alpha(isFirstLayout ? FIRST_LAYOUT_ALPHA : UPDATE_ALPHA)
    .alphaMin(REST_ALPHA)
    .force("charge", forceManyBody().strength(REPULSION))
    .force(
      "link",
      forceLink<SimNode, SimEdge>(edges)
        .id((d) => d.id)
        .distance((link) => linkDistance(link.value)),
    )
    .force("collide", forceCollide(NODE_RADIUS))
    .force("avoid-edges", avoidEdges(nodes, edges));
}

// Warms the simulation while a node is dragged, so the rest relaxes around it.
// The target holds the heat for as long as the drag lasts; without it the
// simulation would cool to rest and freeze mid-pull.
export const holdWarm = (sim: WebSimulation) => sim.alphaTarget(DRAG_ALPHA).alpha(DRAG_ALPHA).restart();
export const letCool = (sim: WebSimulation) => sim.alphaTarget(0);

// Pushes nodes off the edges they don't belong to; forceCollide only knows
// node-on-node overlap.
const avoidEdges = (nodes: SimNode[], edges: SimEdge[]) => (alpha: number) => {
  for (const n of nodes) {
    for (const e of edges) {
      // forceLink has replaced the ids with the nodes by the first tick.
      const a = e.source as SimNode;
      const b = e.target as SimNode;
      if (n === a || n === b) continue;
      const delta = edgeAvoidance(n.x, n.y, a.x, a.y, b.x, b.y, alpha);
      if (!delta) continue;
      n.vx = (n.vx ?? 0) + delta.dvx;
      n.vy = (n.vy ?? 0) + delta.dvy;
    }
  }
};

// One node's push away from one edge, as a velocity delta that fades as the
// layout cools. Distance is to the nearest point on the segment, so a node past
// an endpoint is pushed from the endpoint. Null for a degenerate segment, a node
// beyond EDGE_CLEARANCE, or one exactly on the line (no direction).
export function edgeAvoidance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  alpha: number,
): { dvx: number; dvy: number } | null {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1) return null;
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2));
  const rx = px - (ax + t * dx);
  const ry = py - (ay + t * dy);
  const dist = Math.sqrt(rx * rx + ry * ry);
  if (dist >= EDGE_CLEARANCE || dist < 0.001) return null;
  const push = ((EDGE_CLEARANCE - dist) / EDGE_CLEARANCE) * EDGE_PUSH * alpha;
  return { dvx: (rx / dist) * push, dvy: (ry / dist) * push };
}
