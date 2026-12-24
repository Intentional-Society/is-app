import { getViewportForBounds } from "@xyflow/react";
import { describe, expect, it } from "vitest";

import {
  exploreFraming,
  type FitPadding,
  MINI_MAP_FRAMING,
  medianNearestNeighbor,
  scaleToNeighborGap,
  scaleToSize,
  toRender,
  toSim,
} from "@/components/web-graph/framing";

describe("toRender / toSim", () => {
  it("centers and scales, and undoes it, so a dragged node stays under the cursor", () => {
    const norm = { cx: 10, cy: -20, scale: 2 };
    expect(toRender(norm, { x: 15, y: -20 })).toEqual({ x: 10, y: 0 });
    expect(toSim(norm, { x: 10, y: 0 })).toEqual({ x: 15, y: -20 });
  });
});

describe("scaleToSize", () => {
  it("returns null for an empty cloud", () => {
    expect(scaleToSize(600)([])).toBeNull();
  });

  it("keeps scale 1 for a single point and centers on it", () => {
    expect(scaleToSize(600)([{ x: 5, y: 5 }])).toEqual({ cx: 5, cy: 5, scale: 1 });
  });

  it("keeps scale 1 when the spread is sub-unit (avoids blow-up)", () => {
    const norm = scaleToSize(600)([
      { x: 0, y: 0 },
      { x: 0.4, y: 0.3 },
    ]);
    expect(norm?.scale).toBe(1);
  });

  it("scales the longer axis to the target and centers the box", () => {
    // x spans 1200, y spans 0 → scale from the x axis.
    expect(
      scaleToSize(600)([
        { x: -600, y: 0 },
        { x: 600, y: 0 },
      ]),
    ).toEqual({ cx: 0, cy: 0, scale: 0.5 });
  });

  it("uses whichever axis is longer", () => {
    // y spans 300, x spans 100 → scale from the y axis.
    expect(
      scaleToSize(600)([
        { x: 0, y: 0 },
        { x: 100, y: 300 },
      ]),
    ).toEqual({ cx: 50, cy: 150, scale: 2 });
  });
});

describe("medianNearestNeighbor", () => {
  it("returns 0 for fewer than two points", () => {
    expect(medianNearestNeighbor([])).toBe(0);
    expect(medianNearestNeighbor([{ x: 1, y: 1 }])).toBe(0);
  });

  it("measures each node's distance to its closest other", () => {
    expect(
      medianNearestNeighbor([
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ]),
    ).toBe(10);
  });

  it("takes the median across nodes", () => {
    // x = 0, 10, 30 → nearest-neighbor distances 10, 10, 20 → median 10.
    expect(
      medianNearestNeighbor([
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 30, y: 0 },
      ]),
    ).toBe(10);
  });
});

describe("scaleToNeighborGap", () => {
  it("returns null for an empty cloud", () => {
    expect(scaleToNeighborGap(100)([])).toBeNull();
  });

  it("scales so the median neighbor gap renders as the gap, centered on the bbox", () => {
    // Neighbors 20 apart, gap 100 → scale 5.
    expect(
      scaleToNeighborGap(100)([
        { x: 0, y: 0 },
        { x: 20, y: 0 },
      ]),
    ).toEqual({ cx: 10, cy: 0, scale: 5 });
  });

  it("keeps scale 1 when the spacing is degenerate (coincident points)", () => {
    expect(
      scaleToNeighborGap(100)([
        { x: 3, y: 3 },
        { x: 3, y: 3 },
      ])?.scale,
    ).toBe(1);
  });

  it("is invariant to overall extent — same neighbor gap, same scale", () => {
    // A tight pair and a far-flung set with the SAME neighbor gap normalize to the
    // same scale, even though their bounding boxes differ wildly.
    const tight = scaleToNeighborGap(100)([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
    ]);
    const spread = scaleToNeighborGap(100)([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 500, y: 0 },
      { x: 520, y: 0 },
    ]);
    expect(spread?.scale).toBe(tight?.scale); // both 5 — the bounding box doesn't matter
  });
});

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
  ["the full graph", exploreFraming().padding],
  ["the mini-maps", MINI_MAP_FRAMING.padding],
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
