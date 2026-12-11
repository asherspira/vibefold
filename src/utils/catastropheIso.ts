/**
 * Isometric stack of the Catastrophe Lab sheets.
 *
 * A horizontal control plane at height h (pixels) projects as
 *   screenX = (x - y) * cos(30°)
 *   screenY = (x + y) * sin(30°) + h
 * with y up. Consecutive planes are one centimeter apart in CSS pixels
 * (96 px per inch), so the gap reads as a real centimeter on a typical screen.
 */

export const ISO_LAYER_COUNT = 7;

/** 1 cm at the CSS reference of 96 pixels per inch. */
export const ISO_GAP_CSS_PX = 96 / 2.54;

export const ISO_COS30 = Math.cos(Math.PI / 6);
export const ISO_SIN30 = Math.sin(Math.PI / 6);

export interface IsoLayerInfo {
  id: string;
  label: string;
  /** Edge color for the plane, as a css color. */
  color: string;
}

/** Bottom plane first. The isometric view lifts later entries above earlier ones. */
export const ISO_LAYERS: readonly IsoLayerInfo[] = [
  { id: 'flat', label: 'Flat sheet', color: '#7dd3fc' },
  { id: 'folded', label: 'Folded area', color: '#c761fa' },
  { id: 'room', label: 'Other room', color: '#22d3ee' },
  { id: 'door', label: 'Door rim', color: '#f5568c' },
  { id: 'crease', label: 'Crease', color: '#fbbf24' },
  { id: 'vec-flat', label: 'Flat vectors', color: '#67e8f9' },
  { id: 'vec-turn', label: 'Turned vectors', color: '#e9d5ff' },
];

const FIT = 0.88;

/**
 * Uniform scale that fits every plane of the stack inside the viewport.
 * `width`, `height`, and `gap` must share a unit (CSS pixels or framebuffer pixels).
 */
export function isometricScale(width: number, height: number, gap: number): number {
  const span = Math.max(width + height, 1);
  const sW = (FIT * Math.max(width, 1)) / (span * ISO_COS30);
  const sH = (FIT * Math.max(height, 1) - (ISO_LAYER_COUNT - 1) * gap) / (span * ISO_SIN30);
  return Math.max(0.08, Math.min(sW, sH));
}

export interface IsoSourcePixel {
  /** Source pixel, origin at the top-left of the flat view. */
  x: number;
  yTop: number;
  layer: number;
}

function centeredFromTopLeft(
  x: number,
  yTop: number,
  width: number,
  height: number
): [number, number] {
  return [x - width * 0.5, height * 0.5 - yTop];
}

/**
 * Projects a source pixel on one plane to a screen pixel (top-left origin).
 */
export function sourcePixelToScreen(
  x: number,
  yTop: number,
  layer: number,
  width: number,
  height: number,
  gap: number = ISO_GAP_CSS_PX
): { x: number; yTop: number } {
  const scale = isometricScale(width, height, gap);
  const [cx, cy] = centeredFromTopLeft(x, yTop, width, height);
  const sx = (cx * scale - cy * scale) * ISO_COS30;
  const sy = (cx * scale + cy * scale) * ISO_SIN30 + layer * gap;
  const shift = ((ISO_LAYER_COUNT - 1) * gap) * 0.5;
  return {
    x: sx + width * 0.5,
    yTop: height * 0.5 - (sy - shift),
  };
}

/**
 * Front-most plane under a screen pixel. Returns null when the pointer misses every plane.
 */
export function isometricSourcePixel(
  x: number,
  yTop: number,
  width: number,
  height: number,
  gap: number = ISO_GAP_CSS_PX
): IsoSourcePixel | null {
  const scale = isometricScale(width, height, gap);
  const sx = x - width * 0.5;
  // Forward stores sy as screen-up plus the centering shift, so add the shift back.
  const sy = height * 0.5 - yTop + ((ISO_LAYER_COUNT - 1) * gap) * 0.5;

  for (let layer = ISO_LAYER_COUNT - 1; layer >= 0; layer -= 1) {
    const h = layer * gap;
    const u = sx / ISO_COS30;
    const v = (sy - h) / ISO_SIN30;
    const cx = (0.5 * (u + v)) / scale;
    const cy = (0.5 * (v - u)) / scale;
    const srcX = cx + width * 0.5;
    const srcYUp = cy + height * 0.5;
    if (srcX >= 0 && srcX <= width && srcYUp >= 0 && srcYUp <= height) {
      return { x: srcX, yTop: height - srcYUp, layer };
    }
  }
  return null;
}
