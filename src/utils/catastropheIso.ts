/**
 * Isometric 7-layer stack projection helpers for Catastrophe Lab.
 * Shares exact geometry constants with `CATASTROPHE_ISO_FRAGMENT_SHADER` and
 * the vertex-displaced Riemann Sheet Fold shader.
 */

export interface IsoLayerMeta {
  id: string;
  label: string;
  description: string;
  color: string;
}

export interface IsoStackOptions {
  /** Multiplier on vertical separation between planes (0.0 -> 2.0, default 1.0). */
  spread?: number;
  /** When true, collapses Flat vectors onto Flat sheet and Turned vectors onto Upside-down sheet (5 planes). */
  pairVectors?: boolean;
  /** When true, joins Flat sheet & Upside-down sheet smoothly along Crease (det J = 0). */
  riemannFold?: boolean;
}

/** Vertical separation between stacked isometric sheets (~1 cm at 96 DPI) at spread = 1.0x. */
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

export const ISO_COS30 = Math.cos(Math.PI / 6); // 0.8660254037844387
export const ISO_SIN30 = 0.5;
const LAYER_COUNT = ISO_LAYERS.length;
const UNPAIRED_CENTER_LAYER = (LAYER_COUNT - 1) * 0.5; // 3.0
const PAIRED_PLANE_COUNT = 5;
const PAIRED_CENTER_LAYER = (PAIRED_PLANE_COUNT - 1) * 0.5; // 2.0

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

/**
 * Returns the logical height slot for layer `layerIndex`:
 * - Unpaired (7 planes): 0..6 (center = 3.0)
 * - Paired (5 planes): layer 5 (Flat vectors) shares slot 0 (Flat sheet),
 *   layer 6 (Turned vectors) shares slot 1 (Upside-down sheet), center = 2.0.
 */
export function isoLayerHeightSlot(layerIndex: number, pairVectors: boolean = false): number {
  if (!pairVectors) return layerIndex;
  if (layerIndex === 5) return 0;
  if (layerIndex === 6) return 1;
  return layerIndex;
}

/**
 * Computes the vertical pixel offset (positive = upward on screen) for layer `layerIndex`
 * given base `gapPx` (CSS px or device px) and stack options.
 */
export function isoLayerZOffsetPx(
  layerIndex: number,
  gapPx: number,
  opts?: IsoStackOptions
): number {
  const spread = Math.max(0, Math.min(2.0, opts?.spread ?? 1.0));
  const pairVectors = opts?.pairVectors === true;
  const center = pairVectors ? PAIRED_CENTER_LAYER : UNPAIRED_CENTER_LAYER;
  const slot = isoLayerHeightSlot(layerIndex, pairVectors);
  // Subtle micro-lift on paired vector layers so they sit crisply over their host sheet
  const pairLift = pairVectors && (layerIndex === 5 || layerIndex === 6) ? 0.06 : 0;
  const z = (slot + pairLift - center) * gapPx * spread;
  return z === 0 ? 0 : z;
}

/**
 * Computes the uniform isometric scale factor so all stacked sheets fit cleanly
 * inside a viewport of dimensions `(width, height)` with spacing `gap`.
 */
export function isometricScale(
  width: number,
  height: number,
  gap: number,
  opts?: IsoStackOptions
): number {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const spread = Math.max(0, Math.min(2.0, opts?.spread ?? 1.0));
  const planeSpanCount = opts?.pairVectors ? PAIRED_PLANE_COUNT - 1 : LAYER_COUNT - 1;
  const effectiveGap = gap * spread;
  const span = safeW + safeH;
  const maxByWidth = (safeW * 0.9) / Math.max(ISO_COS30 * span, 1);
  const availH = Math.max(safeH * 0.22, safeH * 0.9 - planeSpanCount * effectiveGap);
  const maxByHeight = availH / Math.max(ISO_SIN30 * span, 1);
  return Math.max(0.12, Math.min(maxByWidth, maxByHeight));
}

export interface IsoStackMetrics {
  width: number;
  height: number;
  gap: number;
  spread: number;
  scale: number;
  zOffsets: number[];
}

export function computeIsoStackMetrics(
  width: number,
  height: number,
  gapPx: number = ISO_GAP_CSS_PX,
  opts?: IsoStackOptions
): IsoStackMetrics {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const spread = Math.max(0, Math.min(2.0, opts?.spread ?? 1.0));
  const scale = isometricScale(safeW, safeH, gapPx, opts);
  const zOffsets: number[] = [];
  for (let i = 0; i < LAYER_COUNT; i++) {
    zOffsets.push(isoLayerZOffsetPx(i, gapPx, opts));
  }
  return {
    width: safeW,
    height: safeH,
    gap: gapPx,
    spread,
    scale,
    zOffsets,
  };
}

/**
 * Projects a top-down source control-plane pixel `(srcX, srcYTop)` at vertical
 * isometric offset `zOffsetPx` (positive = up) to top-down CSS screen coordinates `[sx, sy]`.
 */
export function projectControlPixelToIsoScreen(
  srcX: number,
  srcYTop: number,
  zOffsetPx: number,
  width: number,
  height: number,
  scale: number
): [number, number] {
  const dx = srcX - width * 0.5;
  const dy = height - srcYTop - height * 0.5;
  const u = (dx - dy) * scale * ISO_COS30;
  const v = (dx + dy) * scale * ISO_SIN30 + zOffsetPx;
  return [width * 0.5 + u, height * 0.5 - v];
}

/**
 * Maps physical 3D ray-marcher Z (`[-4, +4]`) linearly onto isometric vertical pixel offset:
 * - `worldZ = -4` aligns with Layer 0 (`1. Flat sheet`, back plane)
 * - `worldZ =  0` aligns with Layer 3 (`4. Door rim`, control plane)
 * - `worldZ = +4` aligns symmetrically above Layer 3 (top of stack, Layer 6 when unpaired)
 */
export function worldZToIsoZOffsetPx(
  worldZ: number,
  gapPx: number,
  opts?: IsoStackOptions
): number {
  const zBottom = isoLayerZOffsetPx(0, gapPx, opts);
  const zMid = isoLayerZOffsetPx(3, gapPx, opts);
  const halfSpan = Math.max(zMid - zBottom, 0);
  return zMid + (worldZ / 4.0) * halfSpan;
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
  height: number,
  opts?: IsoStackOptions
): IsometricLayerAnchor {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const gap = ISO_GAP_CSS_PX;
  const s = isometricScale(safeW, safeH, gap, opts);
  const dx = safeW * 0.5;
  const dy = -safeH * 0.5;
  const u = (dx - dy) * s * ISO_COS30;
  const zOff = isoLayerZOffsetPx(layerIndex, gap, opts);
  const v = (dx + dy) * s * ISO_SIN30 + zOff;
  return {
    cornerX: safeW * 0.5 + u,
    cornerY: safeH * 0.5 - v,
  };
}

export interface IsometricHit {
  x: number;
  yTop: number;
  layerIndex: number;
}

/**
 * Maps a top-down CSS pixel coordinate `(lx, ly)` on the isometric stack back
 * to the corresponding source pixel `(x, yTop)` on the control plane, testing
 * visible sheets from highest Z-offset to lowest.
 */
export function isometricSourcePixel(
  lx: number,
  ly: number,
  width: number,
  height: number,
  visibleLayers?: readonly boolean[],
  opts?: IsoStackOptions
): IsometricHit | null {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const gap = ISO_GAP_CSS_PX;
  const s = isometricScale(safeW, safeH, gap, opts);

  // Convert top-down CSS pixel into bottom-up centered coordinates matching GLSL
  const u = lx - safeW * 0.5;
  const v = safeH - ly - safeH * 0.5;
  const a = u / (s * ISO_COS30);

  // Order visible layers top-to-bottom by actual Z offset
  const order = [0, 1, 2, 3, 4, 5, 6].sort((ia, ib) => {
    const za = isoLayerZOffsetPx(ia, gap, opts);
    const zb = isoLayerZOffsetPx(ib, gap, opts);
    if (Math.abs(zb - za) > 1e-4) return zb - za;
    return ib - ia;
  });

  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    if (visibleLayers && visibleLayers[i] === false) continue;
    const zOff = isoLayerZOffsetPx(i, gap, opts);
    const b = (v - zOff) / (s * ISO_SIN30);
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
