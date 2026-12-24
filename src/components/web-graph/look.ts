import type { Edge, Node } from "@xyflow/react";
import type { CSSProperties } from "react";

// How the web looks: sizes, line weights, colours, and what is drawn over what.
// renderers.tsx draws the nodes and edges with these. Pure; see
// web-graph-look.test.ts.

// The box around a canvas. xyflow paints its own background, from the variable.
export const CANVAS_SURFACE =
  "overflow-hidden border border-border bg-canvas [--xy-background-color:var(--color-canvas)]";

// The emphasized avatar: 1.18× the regular size-12, which no spacing step matches.
export const EMPHASIZED_AVATAR = "size-[3.54rem]";

const LINE = "var(--color-canvas-foreground)";
const LIT_LINE = "var(--color-success)";

// 1..4 → 2.75..6.5px: a stronger relation is a thicker line.
export const edgeStrokeWidth = (value: number) => 1.5 + value * 1.25;
// 1..4 → 0.4..0.8, so the strongest edges don't read as solid ink.
export const edgeStrokeOpacity = (value: number) => 0.4 + ((value - 1) / 3) * 0.4;

export const edgeStyle = (value: number): CSSProperties => ({
  stroke: LINE,
  strokeOpacity: edgeStrokeOpacity(value),
  strokeWidth: edgeStrokeWidth(value),
  // Eases the change to lit or dimmed.
  transition: "stroke 150ms ease",
});

// Dimming blends toward the canvas rather than lowering opacity, which would show
// edge endpoints through an avatar. A dimmed element keeps this much of its color.
export const DIM_KEEP = 0.7;
const DIMMED_LINE = `color-mix(in srgb, ${LINE} ${DIM_KEEP * 100}%, var(--color-canvas))`;

// What is drawn over what. xyflow z-indexes edges and nodes from 0. Each tier sits
// above the last: the lit path, then hover, then the edge numbers. Within a tier
// the node comes over the edge, keeping avatars over their lines.
export const Z = {
  litEdge: 1000,
  litNode: 1001,
  hoverEdge: 1002,
  hoverNode: 1003,
  // The numbers render in xyflow's edge-label layer, before the nodes in the DOM
  // and with no stacking context of its own, so without this an avatar paints
  // over them.
  edgeNumber: 1004,
} as const;

type EdgeDecoration = {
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
    const lit = litEdgeIds.has(e.id);
    const dim = dimUnlit && !lit;
    const hovered = e.id === hoverEdgeId;
    if (!cursor && !lit && !dim && !hovered) return e;
    const next = { ...e } as E;
    // On the edge's <g>, so it covers the wider invisible hit path too.
    if (cursor) next.className = "cursor-pointer";
    if (lit) {
      next.style = { ...e.style, stroke: LIT_LINE, strokeOpacity: 1 };
      next.zIndex = Z.litEdge;
    } else if (dim) {
      next.style = { ...e.style, stroke: DIMMED_LINE };
    }
    // Hover outranks the lit path.
    if (hovered) next.zIndex = Z.hoverEdge;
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
    if (hoverNodeIds.has(n.id)) return { ...n, zIndex: Z.hoverNode } as N;
    if (litNodeIds.has(n.id)) return { ...n, zIndex: Z.litNode } as N;
    return n;
  });
}
