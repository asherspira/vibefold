/**
 * Isometric 7-layer stack projection helpers for Catastrophe Lab.
 * Shares exact geometry constants with `CATASTROPHE_ISO_FRAGMENT_SHADER`.
 */

export interface IsoLayerMeta {
  id: string;
  label: string;
  description: string;
  color: string;
}

/** Vertical separation between stacked isometric sheets (~1 cm at 96 DPI). */
export const ISO_GAP_CSS_PX = 38;

/** Ordered bottom-to-top matching MRT attachments 1..7 in wormholeShader.ts. */
export const ISO_LAYERS: readonly IsoLayerMeta[] = [
  {
    id: 'flat',
    label: 'Flat sheet',
    description: 'Warped Cartesian grid (right-side up)',
    color: '#38bdf8',
  },
  {
    id: 'fold',
    label: 'Upside-down sheet',
    description: 'Inverted parity sheet (det J < 0)',
    color: '#9333ea',
  },
  {
    id: 'room',
    label: 'Other room',
    description: 'Rays crossing into another world',
    color: '#0e7490',
  },
  {
    id: 'door',
    label: 'Door rim',
    description: 'Shape edges on the control plane',
    color: '#f5568c',
  },
  {
    id: 'crease',
    label: 'Crease (det J = 0)',
    description: 'Bifurcation folds where stretch hits zero',
    color: '#fbbf24',
  },
  {
    id: 'vecFlat',
    label: 'Flat vectors',
    description: 'Base ∞ flow on right-side-up sheet',
    color: '#22d3ee',
  },
  {
    id: 'vecTurn',
    label: 'Turned vectors',
    description: 'Base ∞ flow on upside-down sheet',
    color: '#c761fa',
  },
] as const;

const COS30 = Math.cos(Math.PI / 6); // 0.8660254037844387
const SIN30 = 0.5;
const LAYER_COUNT = ISO_LAYERS.length;
const CENTER_LAYER = (LAYER_COUNT - 1) * 0.5;

export const DEFAULT_ISO_LAYER_VISIBILITY: readonly boolean[] = ISO_LAYERS.map(() => true);

/**
 * Packs a per-layer visibility array (length 7) into a 7-bit integer bitmask
 * consumed by `CATASTROPHE_ISO_FRAGMENT_SHADER`'s `uLayerMask` uniform.
 */
export function isoLayerVisibilityMask(visibleLayers: readonly boolean[]): number {
  let mask = 0;
  for (let i = 0; i < LAYER_COUNT; i++) {
    if (visibleLayers[i] !== false) {
      mask |= 1 << i;
    }
  }
  return mask;
}

export interface IsometricLayerAnchor {
  /** Exact top-down CSS pixel coordinates of the sheet's right-hand isometric vertex. */
  cornerX: number;
  cornerY: number;
}

/**
 * Computes the exact top-down CSS pixel position of layer `layerIndex`'s
 * right-hand isometric corner (`dx = +W/2, dy = -H/2`), matching
 * `CATASTROPHE_ISO_FRAGMENT_SHADER`.
 */
export function isometricLayerAnchor(
  layerIndex: number,
  width: number,
  height: number
): IsometricLayerAnchor {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const gap = ISO_GAP_CSS_PX;
  const s = isometricScale(safeW, safeH, gap);
  const dx = safeW * 0.5;
  const dy = -safeH * 0.5;
  const u = (dx - dy) * s * COS30;
  const v = (dx + dy) * s * SIN30 + (layerIndex - CENTER_LAYER) * gap;
  return {
    cornerX: safeW * 0.5 + u,
    cornerY: safeH * 0.5 - v,
  };
}

/**
 * Computes the uniform isometric scale factor so all 7 stacked sheets fit
 * cleanly inside a viewport of dimensions `(width, height)` with spacing `gap`.
 */
export function isometricScale(width: number, height: number, gap: number): number {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const span = safeW + safeH;
  const maxByWidth = (safeW * 0.9) / Math.max(COS30 * span, 1);
  const availH = Math.max(safeH * 0.25, safeH * 0.9 - (LAYER_COUNT - 1) * gap);
  const maxByHeight = availH / Math.max(SIN30 * span, 1);
  return Math.max(0.12, Math.min(maxByWidth, maxByHeight));
}

export interface IsometricHit {
  x: number;
  yTop: number;
  layerIndex: number;
}

/**
 * Maps a top-down CSS pixel coordinate `(lx, ly)` on the isometric stack back
 * to the corresponding source pixel `(x, yTop)` on the control plane, testing
 * sheets from top to bottom.
 */
export function isometricSourcePixel(
  lx: number,
  ly: number,
  width: number,
  height: number,
  visibleLayers?: readonly boolean[]
): IsometricHit | null {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const gap = ISO_GAP_CSS_PX;
  const s = isometricScale(safeW, safeH, gap);

  // Convert top-down CSS pixel into bottom-up centered coordinates matching GLSL
  const u = lx - safeW * 0.5;
  const v = safeH - ly - safeH * 0.5;
  const a = u / (s * COS30);

  for (let i = LAYER_COUNT - 1; i >= 0; i--) {
    if (visibleLayers && visibleLayers[i] === false) continue;
    const zOff = (i - CENTER_LAYER) * gap;
    const b = (v - zOff) / (s * SIN30);
    const dx = 0.5 * (a + b);
    const dy = 0.5 * (b - a);
    const srcX = safeW * 0.5 + dx;
    const srcYBottom = safeH * 0.5 + dy;
    if (srcX >= 0 && srcX <= safeW && srcYBottom >= 0 && srcYBottom <= safeH) {
      return {
        x: srcX,
        yTop: safeH - srcYBottom,
        layerIndex: i,
      };
    }
  }
  return null;
}
