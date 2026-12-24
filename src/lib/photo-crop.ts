/** The maths of the profile photo's round crop. Pure, so it can be unit-tested. */

export const MAX_ZOOM = 3;
/** Zoom 1 just covers the circle. x and y are how far the photo's middle sits from the circle's, in circle widths. */
export type RoundCrop = { x: number; y: number; zoom: number };
export type Size = { width: number; height: number };
export const CENTRED: RoundCrop = { x: 0, y: 0, zoom: 1 };

/** The photo's drawn size, in circle widths. */
export function drawn({ width, height }: Size, zoom: number): Size {
  const short = Math.min(width, height) || 1;
  return { width: (width / short) * zoom, height: (height / short) * zoom };
}

/** Keeps the circle full: the photo can't be dragged or zoomed past its own edge. */
export function keepFull(size: Size, crop: RoundCrop): RoundCrop {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, crop.zoom));
  const d = drawn(size, zoom);
  const hold = (v: number, side: number) => {
    const room = Math.max(0, (side - 1) / 2);
    return Math.min(room, Math.max(-room, v));
  };
  return { x: hold(crop.x, d.width), y: hold(crop.y, d.height), zoom };
}

/** Zooms around a point (from the circle's middle, in circle widths), so what's under the fingers stays there. */
export function zoomAt(size: Size, crop: RoundCrop, zoom: number, at = { x: 0, y: 0 }): RoundCrop {
  const next = Math.min(MAX_ZOOM, Math.max(1, zoom));
  const by = next / crop.zoom;
  return keepFull(size, { x: at.x - (at.x - crop.x) * by, y: at.y - (at.y - crop.y) * by, zoom: next });
}
