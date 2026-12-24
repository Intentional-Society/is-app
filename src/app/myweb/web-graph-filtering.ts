import { breadthFirst, type Relation } from "@/components/web-graph/traversal";

// Drops edges at excluded depths, then keeps only nodes still connected to the
// center, so a friend-of-friend whose link was hidden leaves rather than
// floating. The center always stays. Tested in web-graph-filtering.test.ts.
export function filterSubgraphByValue<N extends { id: string }, E extends Relation & { value: number }>(
  nodes: readonly N[],
  edges: readonly E[],
  centerId: string,
  includedValues: ReadonlySet<number>,
): { nodes: N[]; edges: E[] } {
  const keptEdges = edges.filter((e) => includedValues.has(e.value));
  const reachable = breadthFirst(keptEdges, centerId);
  return {
    nodes: nodes.filter((n) => reachable.has(n.id)),
    // An edge's two ends are reachable together or not at all.
    edges: keptEdges.filter((e) => reachable.has(e.relatorId)),
  };
}
