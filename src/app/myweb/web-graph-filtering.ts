// Drops edges at excluded depths, then keeps only nodes still connected to the
// center, so a friend-of-friend whose link was hidden leaves rather than
// floating. The center always stays. Tested in web-graph-filtering.test.ts.
export function filterSubgraphByValue<
  N extends { id: string },
  E extends { relatorId: string; relateeId: string; value: number },
>(
  nodes: readonly N[],
  edges: readonly E[],
  centerId: string,
  includedValues: ReadonlySet<number>,
): { nodes: N[]; edges: E[] } {
  const keptEdges = edges.filter((e) => includedValues.has(e.value));
  const adj = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    const list = adj.get(a);
    if (list) list.push(b);
    else adj.set(a, [b]);
  };
  for (const e of keptEdges) {
    link(e.relatorId, e.relateeId);
    link(e.relateeId, e.relatorId);
  }
  // Reachable-from-center set over the kept edges; the center seeds it so a fully
  // cleared filter still returns just you.
  const reachable = new Set<string>([centerId]);
  const queue = [centerId];
  for (let i = 0; i < queue.length; i++) {
    for (const nb of adj.get(queue[i]) ?? []) {
      if (!reachable.has(nb)) {
        reachable.add(nb);
        queue.push(nb);
      }
    }
  }
  return {
    nodes: nodes.filter((n) => reachable.has(n.id)),
    edges: keptEdges.filter((e) => reachable.has(e.relatorId) && reachable.has(e.relateeId)),
  };
}
