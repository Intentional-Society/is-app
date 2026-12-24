import { describe, expect, it } from "vitest";

import { EDGE_CLEARANCE, edgeAvoidance, linkDistance } from "@/components/web-graph/forces";

describe("linkDistance", () => {
  it("maps stronger relations to shorter spring rest-lengths", () => {
    expect(linkDistance(1)).toBe(230);
    expect(linkDistance(4)).toBe(110);
    // Strictly decreasing — a stronger tie pulls closer.
    expect(linkDistance(1)).toBeGreaterThan(linkDistance(2));
    expect(linkDistance(2)).toBeGreaterThan(linkDistance(3));
    expect(linkDistance(3)).toBeGreaterThan(linkDistance(4));
  });
});

describe("edgeAvoidance", () => {
  // A horizontal segment through the origin, from (-100,0) to (100,0).
  const ax = -100;
  const ay = 0;
  const bx = 100;
  const by = 0;

  it("pushes a nearby node perpendicular to the segment, away from it", () => {
    // 30 above the midpoint: within the clearance, pushed straight up.
    const d = edgeAvoidance(0, 30, ax, ay, bx, by, 1);
    expect(d).not.toBeNull();
    expect(d?.dvx).toBeCloseTo(0);
    // push = ((70-30)/70)*0.7*1 ≈ 0.4, all in +y.
    expect(d?.dvy).toBeCloseTo(0.4, 5);
  });

  it("returns null beyond the clearance", () => {
    expect(edgeAvoidance(0, EDGE_CLEARANCE + 1, ax, ay, bx, by, 1)).toBeNull();
  });

  it("measures to the nearer endpoint when the node is past the segment", () => {
    // (150,0) projects past B; without the [0,1] clamp it would land on the
    // infinite line (dist 0 → no push). Clamped, it's measured to the endpoint
    // (dist 50) and pushed in +x, away from it.
    const d = edgeAvoidance(150, 0, ax, ay, bx, by, 1);
    expect(d).not.toBeNull();
    expect(d?.dvx).toBeGreaterThan(0);
    expect(d?.dvy).toBeCloseTo(0);
  });

  it("returns null for a degenerate (zero-length) segment", () => {
    expect(edgeAvoidance(0, 10, 5, 5, 5, 5, 1)).toBeNull();
  });

  it("returns null when the node sits on the segment (no direction, no divide-by-zero)", () => {
    expect(edgeAvoidance(0, 0, ax, ay, bx, by, 1)).toBeNull();
  });

  it("scales the push by the simulation alpha", () => {
    const hot = edgeAvoidance(0, 30, ax, ay, bx, by, 1);
    const cool = edgeAvoidance(0, 30, ax, ay, bx, by, 0.5);
    expect(cool?.dvy).toBeCloseTo((hot?.dvy ?? 0) / 2, 6);
  });
});
