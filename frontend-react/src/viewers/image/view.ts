/**
 * The zoom, pan and rotation of the image viewer, as pure functions of the
 * stage (the box the image is shown in) and the image size.
 *
 * Sizes are in image pixels of the full-size file, also while a reduced
 * preview is shown, so that switching to the full size keeps the view and
 * 100% means one pixel of the file per CSS pixel.
 */

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export type Rotation = 0 | 90 | 180 | 270;

export interface View {
  /** CSS pixels per image pixel, or null to fit the image to the stage. */
  scale: number | null;
  /** The offset of the image's center from the stage's center. */
  x: number;
  y: number;
  /** Clockwise. It turns the view, not the file. */
  rotation: Rotation;
}

export const initialView: View = { scale: null, x: 0, y: 0, rotation: 0 };

/** The largest zoom, as a multiple of the full size. */
export const MAX_SCALE = 16;

/** How much a zoom button or key zooms. */
export const ZOOM_STEP = 1.5;

/** The size of the image as it lies on the stage, turned. */
export function turnedSize(image: Size, rotation: Rotation): Size {
  return rotation % 180 === 0
    ? image
    : { width: image.height, height: image.width };
}

/**
 * The scale that shows the whole image: as large as the stage allows, but
 * never above the full size, so a small image is not blown up.
 */
export function fitScale(stage: Size, image: Size, rotation: Rotation) {
  const turned = turnedSize(image, rotation);
  if (turned.width <= 0 || turned.height <= 0) return 1;
  return Math.min(1, stage.width / turned.width, stage.height / turned.height);
}

/** The scale the image is shown at. */
export function shownScale(view: View, stage: Size, image: Size) {
  return view.scale ?? fitScale(stage, image, view.rotation);
}

/**
 * Keeps the image on the stage: centered along an axis where it is smaller
 * than the stage, and with no gap at the edges where it is larger.
 */
export function clampView(view: View, stage: Size, image: Size): View {
  if (view.scale === null) return { ...view, x: 0, y: 0 };
  const turned = turnedSize(image, view.rotation);
  const maxX = Math.max(0, (turned.width * view.scale - stage.width) / 2);
  const maxY = Math.max(0, (turned.height * view.scale - stage.height) / 2);
  return {
    ...view,
    x: Math.min(maxX, Math.max(-maxX, view.x)),
    y: Math.min(maxY, Math.max(-maxY, view.y)),
  };
}

/**
 * Sets the scale, keeping the image point under `at` (relative to the
 * stage's center) where it is. Zooming out to the fit, or below it, goes back
 * to fitting the image.
 */
export function zoomTo(
  view: View,
  stage: Size,
  image: Size,
  scale: number,
  at: Point = { x: 0, y: 0 }
): View {
  const fit = fitScale(stage, image, view.rotation);
  const old = shownScale(view, stage, image);
  const next = Math.min(Math.max(scale, fit), Math.max(MAX_SCALE, fit));
  if (next <= fit * 1.001) return { ...view, scale: null, x: 0, y: 0 };
  const ratio = next / old;
  return clampView(
    {
      ...view,
      scale: next,
      x: at.x - (at.x - view.x) * ratio,
      y: at.y - (at.y - view.y) * ratio,
    },
    stage,
    image
  );
}

/** Multiplies the scale by `factor` around `at`. */
export function zoomBy(
  view: View,
  stage: Size,
  image: Size,
  factor: number,
  at?: Point
): View {
  return zoomTo(
    view,
    stage,
    image,
    shownScale(view, stage, image) * factor,
    at
  );
}

/**
 * A double click or tap: from the fit to the full size (or to twice the fit
 * when the fit is already the full size) at the point, and back to the fit.
 */
export function toggleZoom(
  view: View,
  stage: Size,
  image: Size,
  at: Point
): View {
  if (view.scale !== null) return { ...view, scale: null, x: 0, y: 0 };
  const fit = fitScale(stage, image, view.rotation);
  return zoomTo(view, stage, image, fit < 1 ? 1 : 2 * fit, at);
}

/** Moves the image by a pointer's movement. */
export function panBy(
  view: View,
  stage: Size,
  image: Size,
  dx: number,
  dy: number
): View {
  return clampView({ ...view, x: view.x + dx, y: view.y + dy }, stage, image);
}

/**
 * Turns the view a quarter clockwise (1) or counterclockwise (-1). A fitted
 * image is fitted again; a zoomed one keeps its scale and turns its offset
 * with it, so the same part stays in view.
 */
export function rotate(
  view: View,
  stage: Size,
  image: Size,
  direction: 1 | -1
): View {
  const rotation = ((view.rotation + 90 * direction + 360) % 360) as Rotation;
  if (view.scale === null || view.scale <= fitScale(stage, image, rotation)) {
    return { scale: null, x: 0, y: 0, rotation };
  }
  const x = direction === 1 ? -view.y : view.y;
  const y = direction === 1 ? view.x : -view.x;
  return clampView({ ...view, rotation, x, y }, stage, image);
}
