import type { Point } from "./memoBoard";

/** `x` and `y` are where the board's origin is on screen, in pixels. */
export interface Camera extends Point {
  zoom: number;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export const DEFAULT_CAMERA: Camera = { x: 60, y: 110, zoom: 1 };
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2;
const TOP_MARGIN = 100;
const BOTTOM_MARGIN = 80;
const MIN_FOCUS_ZOOM = 0.4;
const FOCUS_GAP = 22;

/** Keeps the point of the board under `at` in place. */
export function zoomAt(camera: Camera, factor: number, at: Point): Camera {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, camera.zoom * factor));
  const scale = zoom / camera.zoom;
  return { x: at.x - (at.x - camera.x) * scale, y: at.y - (at.y - camera.y) * scale, zoom };
}

/** Shows every card, no larger than life. */
export function fitCamera(cards: readonly Box[], view: Size): Camera {
  if (cards.length === 0) return DEFAULT_CAMERA;
  const left = Math.min(...cards.map((card) => card.left));
  const top = Math.min(...cards.map((card) => card.top));
  const width = Math.max(...cards.map((card) => card.left + card.width)) - left;
  const height = Math.max(...cards.map((card) => card.top + card.height)) - top;
  const side = Math.min(48, view.width * 0.06);
  const freeHeight = view.height - TOP_MARGIN - BOTTOM_MARGIN;
  const zoom = Math.max(
    MIN_ZOOM,
    Math.min(1, (view.width - 2 * side) / width, freeHeight / height),
  );
  return {
    zoom,
    x: (view.width - width * zoom) / 2 - left * zoom,
    y: TOP_MARGIN + (freeHeight - height * zoom) / 2 - top * zoom,
  };
}

/** Centers the card in `area`, the part of the view the modal leaves free. */
export function focusCamera(card: Box, area: Size): Camera {
  const zoom = Math.max(
    MIN_FOCUS_ZOOM,
    Math.min(
      1,
      (area.width - 2 * FOCUS_GAP) / card.width,
      (area.height - 2 * FOCUS_GAP) / card.height,
    ),
  );
  return {
    zoom,
    x: area.width / 2 - (card.left + card.width / 2) * zoom,
    y: area.height / 2 - (card.top + card.height / 2) * zoom,
  };
}

export function toBoardPoint(camera: Camera, at: Point): Point {
  return { x: (at.x - camera.x) / camera.zoom, y: (at.y - camera.y) / camera.zoom };
}
