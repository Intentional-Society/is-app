import type { Point } from "./framing";
import { breadthFirst, type Relation } from "./traversal";

// Ring radii, in sim units. The first ring sits near linkDistance's range so the
// forces barely move it.
export const FIRST_RING_RADIUS = 220;
export const RING_GAP = 200;

// Where each node starts, before the forces run. Hops from the center set the
// ring; the first ring is spaced evenly, and each deeper node sits in a
// shrinking arc around the node it connects through, so friends-of-friends
// cluster by the friend they share. The forces then polish a roughly-right
// layout rather than untangle noise: fewer edge crossings, and the same web on
// every load.
//
// Edge order doesn't matter. Nodes the center can't reach go on an outer ring.
export function radialSeed(
  nodeIds: readonly string[],
  edges: readonly Relation[],
  centerId: string,
): Map<string, Point> {
  const parentOf = breadthFirst(edges, centerId, { sorted: true });
  const childrenOf = new Map<string, string[]>();
  for (const [id, parent] of parentOf) {
    if (parent !== null) childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), id]);
  }

  // Each node's ring and angle, and the wedge it fans its own children across.
  const placed = new Map([[centerId, { ring: 0, angle: 0, wedge: Math.PI * 2 }]]);
  // Breadth-first order places each parent before its children are reached.
  for (const [id, { ring, angle, wedge }] of placed) {
    const children = childrenOf.get(id) ?? [];
    children.forEach((child, i) => {
      if (ring === 0) {
        // The first ring goes all the way round.
        const slice = wedge / children.length;
        placed.set(child, { ring: 1, angle: i * slice, wedge: slice });
      } else {
        const arc = wedge * 0.6;
        const offset = children.length === 1 ? 0 : (i / (children.length - 1) - 0.5) * arc;
        placed.set(child, { ring: ring + 1, angle: angle + offset, wedge: arc / children.length });
      }
    });
  }

  const at = (radius: number, angle: number): Point => ({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
  const radiusOf = (ring: number) => (ring === 0 ? 0 : FIRST_RING_RADIUS + (ring - 1) * RING_GAP);
  const positions = new Map<string, Point>();
  let outermost = 0;
  for (const [id, { ring, angle }] of placed) {
    positions.set(id, at(radiusOf(ring), angle));
    outermost = Math.max(outermost, ring);
  }
  const unreached = nodeIds.filter((id) => !placed.has(id)).sort();
  unreached.forEach((id, i) => {
    positions.set(id, at(radiusOf(outermost + 1), (i * Math.PI * 2) / unreached.length));
  });
  return positions;
}
