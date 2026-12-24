import type { Edge, Node } from "@xyflow/react";
import { describe, expect, it } from "vitest";

import { decorateEdges, decorateNodes, edgeStrokeOpacity, edgeStrokeWidth, Z } from "@/components/web-graph/look";

describe("edge visual encoding", () => {
  it("maps relation strength 1..4 to increasing stroke width", () => {
    expect(edgeStrokeWidth(1)).toBe(2.75);
    expect(edgeStrokeWidth(2)).toBe(4);
    expect(edgeStrokeWidth(3)).toBe(5.25);
    expect(edgeStrokeWidth(4)).toBe(6.5);
  });

  it("maps relation strength 1..4 to a 0.4–0.8 opacity ramp", () => {
    expect(edgeStrokeOpacity(1)).toBeCloseTo(0.4);
    expect(edgeStrokeOpacity(2)).toBeCloseTo(0.5333, 3);
    expect(edgeStrokeOpacity(3)).toBeCloseTo(0.6667, 3);
    expect(edgeStrokeOpacity(4)).toBeCloseTo(0.8);
  });
});

describe("decorateEdges", () => {
  const mk = (id: string, isOutgoing = true): Edge<{ isOutgoing: boolean }> => ({
    id,
    source: "s",
    target: "t",
    data: { isOutgoing },
  });

  it("returns edges untouched when nothing is clickable, lit, dimmed, or hovered", () => {
    const edges = [mk("e1"), mk("e2")];
    const out = decorateEdges(edges, {
      litEdgeIds: new Set(),
      dimUnlit: false,
      edgesClickable: false,
      hoverEdgeId: null,
    });
    expect(out[0]).toBe(edges[0]);
    expect(out[1]).toBe(edges[1]);
  });

  it("lights lit edges green and lifts them, dims the rest when dimUnlit", () => {
    const out = decorateEdges([mk("on"), mk("off")], {
      litEdgeIds: new Set(["on"]),
      dimUnlit: true,
      edgesClickable: false,
      hoverEdgeId: null,
    });
    expect(out[0].style?.stroke).toBe("var(--color-success)");
    expect(out[0].zIndex).toBe(Z.litEdge);
    expect(out[1].style?.stroke).toContain("color-mix");
    expect(out[1].zIndex).toBeUndefined();
  });

  it("lights lit edges without dimming the rest when dimUnlit is false (mini-map)", () => {
    const out = decorateEdges([mk("on"), mk("off")], {
      litEdgeIds: new Set(["on"]),
      dimUnlit: false,
      edgesClickable: false,
      hoverEdgeId: null,
    });
    expect(out[0].style?.stroke).toBe("var(--color-success)");
    // The off-path edge is returned untouched — no dim wash.
    expect(out[1].style?.stroke).toBeUndefined();
  });

  it("marks only your own outgoing edge clickable, matching its value bubble", () => {
    const out = decorateEdges([mk("in", false), mk("out", true)], {
      litEdgeIds: new Set(),
      dimUnlit: false,
      edgesClickable: true,
      hoverEdgeId: null,
    });
    // An incoming or 2nd-degree link can't be edited, so its line stays inert —
    // the cursor agrees with the (non-clickable) bubble.
    expect(out[0].className).toBeUndefined();
    expect(out[1].className).toBe("cursor-pointer");
  });

  it("leaves even an outgoing edge unmarked when the canvas's edges aren't clickable (mini-map)", () => {
    const out = decorateEdges([mk("e1", true)], {
      litEdgeIds: new Set(),
      dimUnlit: false,
      edgesClickable: false,
      hoverEdgeId: null,
    });
    expect(out[0].className).toBeUndefined();
  });

  it("lifts a plain hovered edge above the tangle without recoloring it", () => {
    const out = decorateEdges([mk("h"), mk("rest")], {
      litEdgeIds: new Set(),
      dimUnlit: false,
      edgesClickable: false,
      hoverEdgeId: "h",
    });
    expect(out[0].zIndex).toBe(Z.hoverEdge);
    expect(out[0].style?.stroke).toBeUndefined(); // hover reveals, never recolors
    expect(out[1].zIndex).toBeUndefined();
  });

  it("lifts a hovered lit edge above its lit-path z (pointer focus outranks selection)", () => {
    const out = decorateEdges([mk("on")], {
      litEdgeIds: new Set(["on"]),
      dimUnlit: true,
      edgesClickable: false,
      hoverEdgeId: "on",
    });
    // Keeps the lit green stroke but rides the hover tier, not Z.litEdge.
    expect(out[0].style?.stroke).toBe("var(--color-success)");
    expect(out[0].zIndex).toBe(Z.hoverEdge);
  });
});

describe("decorateNodes", () => {
  const mk = (id: string): Node => ({ id, position: { x: 0, y: 0 }, data: {} });

  it("returns the same array reference when nothing is lifted", () => {
    const nodes = [mk("a"), mk("b")];
    expect(decorateNodes(nodes, { litNodeIds: new Set(), hoverNodeIds: new Set() })).toBe(nodes);
  });

  it("lifts lit nodes and leaves the rest untouched", () => {
    const offPath = mk("b");
    const out = decorateNodes([mk("a"), offPath], { litNodeIds: new Set(["a"]), hoverNodeIds: new Set() });
    expect(out[0].zIndex).toBe(Z.litNode);
    expect(out[1]).toBe(offPath);
    expect(out[1].zIndex).toBeUndefined();
  });

  it("lifts hovered nodes to the hover tier above the lit path", () => {
    const out = decorateNodes([mk("h"), mk("lit"), mk("rest")], {
      litNodeIds: new Set(["lit"]),
      hoverNodeIds: new Set(["h"]),
    });
    expect(out[0].zIndex).toBe(Z.hoverNode);
    expect(out[1].zIndex).toBe(Z.litNode);
    expect(out[2].zIndex).toBeUndefined();
  });

  it("gives hover precedence when a node is both lit and hovered", () => {
    const out = decorateNodes([mk("a")], { litNodeIds: new Set(["a"]), hoverNodeIds: new Set(["a"]) });
    expect(out[0].zIndex).toBe(Z.hoverNode);
  });
});
