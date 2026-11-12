import { describe, expect, it } from "vitest";
import {
  fitScale,
  initialView,
  MAX_SCALE,
  panBy,
  rotate,
  shownScale,
  toggleZoom,
  zoomBy,
  zoomTo,
  type View,
} from "@/viewers/image/view";

const stage = { width: 800, height: 600 };
const large = { width: 4000, height: 2000 };
const small = { width: 200, height: 100 };

describe("the image view", () => {
  it("fits a large image and never blows up a small one", () => {
    expect(fitScale(stage, large, 0)).toBe(0.2);
    // Turned, the 2000 px side lies along the 800 px width.
    expect(fitScale(stage, large, 90)).toBe(0.15);
    expect(fitScale(stage, small, 0)).toBe(1);
    expect(fitScale(stage, { width: 0, height: 0 }, 0)).toBe(1);
    expect(shownScale(initialView, stage, large)).toBe(0.2);
  });

  it("zooms around a point and keeps the image on the stage", () => {
    // The point 100 px right of the center stays under the pointer.
    const view = zoomTo(initialView, stage, large, 1, { x: 100, y: 0 });
    expect(view).toEqual({ scale: 1, x: -400, y: 0, rotation: 0 });

    // An offset past the image's edge stops at the edge.
    const edge = panBy(view, stage, large, -10000, 10000);
    expect(edge).toEqual({ scale: 1, x: -1600, y: 700, rotation: 0 });
  });

  it("goes back to the fit at or below it, and stops at the largest zoom", () => {
    const zoomed = zoomTo(initialView, stage, large, 1);
    expect(zoomBy(zoomed, stage, large, 0.1)).toEqual(initialView);
    expect(zoomTo(initialView, stage, large, 1000).scale).toBe(MAX_SCALE);
  });

  it("centers an axis where the image is smaller than the stage", () => {
    const view = zoomTo(initialView, stage, large, 0.25, { x: 300, y: 250 });
    // 1000 x 500: wider than the stage, but not as tall.
    expect(view.y).toBeCloseTo(0);
    expect(panBy(view, stage, large, 0, 50).y).toBeCloseTo(0);
  });

  it("toggles between the fit and the full size, or twice a small image", () => {
    const zoomed = toggleZoom(initialView, stage, large, { x: 0, y: 0 });
    expect(zoomed.scale).toBe(1);
    expect(toggleZoom(zoomed, stage, large, { x: 0, y: 0 })).toEqual(
      initialView
    );
    expect(toggleZoom(initialView, stage, small, { x: 0, y: 0 }).scale).toBe(2);
  });

  it("turns the view, refitting a fitted image and turning a zoomed offset", () => {
    expect(rotate(initialView, stage, large, 1)).toEqual({
      ...initialView,
      rotation: 90,
    });
    expect(rotate(initialView, stage, large, -1).rotation).toBe(270);

    const view: View = { scale: 1, x: 300, y: -200, rotation: 0 };
    // What was right of the center is below it after a clockwise turn.
    expect(rotate(view, stage, large, 1)).toEqual({
      scale: 1,
      x: 200,
      y: 300,
      rotation: 90,
    });
    expect(rotate(view, stage, large, -1)).toEqual({
      scale: 1,
      x: -200,
      y: -300,
      rotation: 270,
    });
  });
});
