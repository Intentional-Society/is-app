// How a settled layout is scaled and centred on the canvas. The forces work in
// their own units ("sim space"); a Normalization maps them to the units xyflow
// draws in ("render space"), and fitView then zooms to fit. Pure; see
// web-graph-framing.test.ts.

export type Point = { x: number; y: number };

// Translate (cx, cy) to the origin, then scale uniformly.
export type Normalization = { cx: number; cy: number; scale: number };

export const toRender = ({ cx, cy, scale }: Normalization, p: Point): Point => ({
  x: (p.x - cx) * scale,
  y: (p.y - cy) * scale,
});
export const toSim = ({ cx, cy, scale }: Normalization, p: Point): Point => ({
  x: p.x / scale + cx,
  y: p.y / scale + cy,
});

// Null when there's nothing to frame.
type Normalize = (points: readonly Point[]) => Normalization | null;

// A fitView margin, as a share of the canvas on each side. xyflow reads a bare
// number as pixels, so the unit is part of the type.
export type FitPadding = `${number}%`;

// Every fitView of a canvas uses the same padding, so no zoom shift creeps in
// between the first fit, the settle and a resize.
export type Framing = { normalize: Normalize; padding: FitPadding };

function bounds(points: readonly Point[]) {
  let minX = points[0].x;
  let maxX = minX;
  let minY = points[0].y;
  let maxY = minY;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  return { width: maxX - minX, height: maxY - minY, cx: (maxX + minX) / 2, cy: (maxY + minY) / 2 };
}

// Scales the cloud's longer axis to `size`. A sub-unit spread keeps scale 1
// rather than blowing up.
export const scaleToSize =
  (size: number): Normalize =>
  (points) => {
    if (points.length === 0) return null;
    const { width, height, cx, cy } = bounds(points);
    const longer = Math.max(width, height);
    return { cx, cy, scale: longer > 1 ? size / longer : 1 };
  };

// How tight the layout is internally, which a bounding box can't see. O(n²), but
// it runs only on throttled ticks and on slider changes at rest, over a
// personal web's few hundred nodes at most. 0 for fewer than two points.
export function medianNearestNeighbor(points: readonly Point[]): number {
  if (points.length < 2) return 0;
  const nearest = points.map((p) => {
    let best = Number.POSITIVE_INFINITY;
    for (const q of points) {
      if (p !== q) best = Math.min(best, (p.x - q.x) ** 2 + (p.y - q.y) ** 2);
    }
    return Math.sqrt(best);
  });
  nearest.sort((a, b) => a - b);
  const mid = Math.floor(nearest.length / 2);
  return nearest.length % 2 === 1 ? nearest[mid] : (nearest[mid - 1] + nearest[mid]) / 2;
}

// Scales the median distance between nearest neighbors to `gap`. With fixed-size
// avatars, a fixed gap means a fixed perceived density whatever the node count or
// clustering.
export const scaleToNeighborGap =
  (gap: number): Normalize =>
  (points) => {
    if (points.length === 0) return null;
    const { cx, cy } = bounds(points);
    const nearest = medianNearestNeighbor(points);
    return { cx, cy, scale: nearest > 1 ? gap / nearest : 1 };
  };

// The gap at spacing 1: about two avatars (size-12 = 54px at the app's 112.5%
// root).
const NEIGHBOR_GAP = 110;
export const DEFAULT_SPACING = 0.9;

// A web to explore: even spacing whatever its size. A smaller `spacing` packs it
// denser, a larger one airier.
export const exploreFraming = (spacing = DEFAULT_SPACING): Framing => ({
  normalize: scaleToNeighborGap(spacing * NEIGHBOR_GAP),
  padding: "4.5%",
});

// A small embedded map. The small size makes fitView zoom in, so avatars and
// names read larger. Avatars are fixed-size, so a wide path on a narrow screen
// needs the roomier margin to keep the end labels in frame.
export const MINI_MAP_FRAMING: Framing = { normalize: scaleToSize(280), padding: "5.4%" };
