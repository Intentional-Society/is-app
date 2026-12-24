import { describe, expect, it } from "vitest";

import {
  CANVAS_MAX_ASPECT,
  CANVAS_MIN_ASPECT,
  EDIT_HEIGHT_FRACTION,
  fitAspectClamped,
} from "@/app/myweb/use-canvas-box";

describe("fitAspectClamped", () => {
  it("returns null for a non-positive rectangle (nothing measured yet)", () => {
    expect(fitAspectClamped(0, 600)).toBeNull();
    expect(fitAspectClamped(600, 0)).toBeNull();
    expect(fitAspectClamped(-10, 600)).toBeNull();
  });

  it("uses an in-range rectangle whole (ratio within [3:4, 4:3])", () => {
    // A square is in range — no letterboxing, the whole box is used.
    expect(fitAspectClamped(600, 600)).toEqual({
      width: 600,
      viewH: 600,
      editH: 600 * EDIT_HEIGHT_FRACTION,
    });
  });

  it("keeps a boundary ratio (exactly 4:3) whole", () => {
    // 800×600 = 4:3 exactly, the widest in-range ratio — used whole, not clamped.
    expect(fitAspectClamped(800, 600)).toEqual({ width: 800, viewH: 600, editH: 600 * EDIT_HEIGHT_FRACTION });
  });

  it("letterboxes a too-wide viewport by narrowing the width to 4:3", () => {
    // 2000×600 (ratio 3.33 > 4:3): fill the height, width clamps to h × 4:3.
    const dims = fitAspectClamped(2000, 600);
    expect(dims).toEqual({ width: 600 * CANVAS_MAX_ASPECT, viewH: 600, editH: 600 * EDIT_HEIGHT_FRACTION });
  });

  it("letterboxes a too-tall viewport by shortening the height to 3:4", () => {
    // 600×2000 (ratio 0.3 < 3:4): fill the width, height clamps to w ÷ 3:4.
    const viewH = 600 / CANVAS_MIN_ASPECT;
    expect(fitAspectClamped(600, 2000)).toEqual({ width: 600, viewH, editH: viewH * EDIT_HEIGHT_FRACTION });
  });
});
