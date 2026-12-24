import { describe, expect, it } from "vitest";

import { breadthFirst, edgeEndpoints, edgeId, edgeIdsAlong, pathToStart } from "@/components/web-graph/traversal";

const edge = (relatorId: string, relateeId: string) => ({ relatorId, relateeId });

describe("edgeId / edgeEndpoints", () => {
  it("stamps direction into the id and splits it back out", () => {
    expect(edgeId("alice", "bob")).toBe("alice->bob");
    expect(edgeEndpoints("alice->bob")).toEqual(["alice", "bob"]);
  });

  it("round-trips a constructed id", () => {
    const [relator, relatee] = edgeEndpoints(edgeId("u-1", "u-2"));
    expect([relator, relatee]).toEqual(["u-1", "u-2"]);
  });
});

describe("breadthFirst", () => {
  it("roots the center at null", () => {
    expect(breadthFirst([], "C").get("C")).toBeNull();
  });

  it("builds parent pointers along a linear chain", () => {
    // C — A — B
    const tree = breadthFirst([edge("C", "A"), edge("A", "B")], "C");
    expect(tree.get("A")).toBe("C");
    expect(tree.get("B")).toBe("A");
  });

  it("treats edges as undirected (a relatee can still be the center's child)", () => {
    // Edge stored relatee→relator still links both ways.
    expect(breadthFirst([edge("A", "C")], "C").get("A")).toBe("C");
  });

  it("omits nodes unreachable from the center", () => {
    const tree = breadthFirst([edge("C", "A"), edge("X", "Y")], "C");
    expect(tree.has("X")).toBe(false);
    expect(tree.has("Y")).toBe(false);
  });

  it("picks the route BFS reaches first when a node has two paths", () => {
    // C—A, C—B, A—Z, B—Z: Z is reachable via A or B; A is enqueued first.
    const tree = breadthFirst([edge("C", "A"), edge("C", "B"), edge("A", "Z"), edge("B", "Z")], "C");
    expect(tree.get("Z")).toBe("A");
  });
});

describe("pathToStart / edgeIdsAlong", () => {
  // The chain C — A — B, walked from C.
  const parents = breadthFirst([edge("C", "A"), edge("A", "B")], "C");

  it("walks a node back to the start", () => {
    expect(pathToStart("B", parents)).toEqual(["B", "A", "C"]);
  });

  it("is just the node for the start itself, or one the walk never reached", () => {
    expect(pathToStart("C", parents)).toEqual(["C"]);
    expect(pathToStart("ghost", parents)).toEqual(["ghost"]);
  });

  it("names each hop both ways, so set membership finds the real direction", () => {
    expect([...edgeIdsAlong(["B", "A", "C"])].sort()).toEqual(["A->B", "A->C", "B->A", "C->A"]);
    expect(edgeIdsAlong(["C"]).size).toBe(0);
  });
});
