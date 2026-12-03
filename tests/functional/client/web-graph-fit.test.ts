import { getViewportForBounds } from "@xyflow/react";
import { describe, expect, it } from "vitest";

import { MINI_MAP_FIT_PADDING } from "@/app/members/[id]/profile-mini-map";
import { FIT_VIEW_PADDING, type FitPadding } from "@/app/myweb/use-web-graph-simulation";

// Runs our fitView padding through xyflow's own fit math (fitView calls
// getViewportForBounds), unmocked, so a change in how xyflow reads a padding
// value fails here rather than as a graph drawn flush to the canvas edge.

const CANVAS = { width: 1000, height: 500 };

// Where the graph's bounding box lands on screen, as a share of the canvas on
// each side.
const screenMargins = (padding: FitPadding, bounds: { x: number; y: number; width: number; height: number }) => {
  const { x, y, zoom } = getViewportForBounds(
    bounds,
    CANVAS.width,
    CANVAS.height,
    0,
    Number.POSITIVE_INFINITY,
    padding,
  );
  const left = x + bounds.x * zoom;
  const top = y + bounds.y * zoom;
  return {
    left: left / CANVAS.width,
    right: (CANVAS.width - left - bounds.width * zoom) / CANVAS.width,
    top: top / CANVAS.height,
    bottom: (CANVAS.height - top - bounds.height * zoom) / CANVAS.height,
  };
};

const share = (padding: FitPadding) => Number.parseFloat(padding) / 100;

describe.each([
  ["the full graph", FIT_VIEW_PADDING],
  ["the profile mini-map", MINI_MAP_FIT_PADDING],
])("fitView padding for %s", (_, padding) => {
  // xyflow floors the per-side pixels, hence a 1px tolerance on each axis.
  // Both graphs outsize the canvas, so fitView zooms out.

  it("leaves the padding on both sides of a graph wider than the canvas", () => {
    const m = screenMargins(padding, { x: -800, y: -50, width: 1600, height: 100 });
    expect(m.left).toBeGreaterThan(0);
    expect(Math.abs(m.left - share(padding))).toBeLessThanOrEqual(1 / CANVAS.width);
    expect(Math.abs(m.right - share(padding))).toBeLessThanOrEqual(1 / CANVAS.width);
  });

  it("leaves the padding above and below a graph taller than the canvas", () => {
    const m = screenMargins(padding, { x: -50, y: -400, width: 100, height: 800 });
    expect(m.top).toBeGreaterThan(0);
    expect(Math.abs(m.top - share(padding))).toBeLessThanOrEqual(1 / CANVAS.height);
    expect(Math.abs(m.bottom - share(padding))).toBeLessThanOrEqual(1 / CANVAS.height);
  });
});
