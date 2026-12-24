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
  /** Azimuth rotation around the vertical Z axis in degrees (default 45° = classic isometric). */
  yawDeg?: number;
  /** Elevation tilt above the horizontal plane in degrees (8°..85°, default ~35.264° = true isometric). */
  pitchDeg?: number;
  /** Isometric camera zoom multiplier (0.45..4.5, default 1.0). */
  zoom?: number;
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

/** Classic isometric azimuth (45°) and true isometric elevation (asin(1/√3) ≈ 35.264°). */
export const ISO_DEFAULT_YAW_DEG = 45;
export const ISO_DEFAULT_PITCH_DEG = (Math.asin(1 / Math.sqrt(3)) * 180) / Math.PI;
export const ISO_MIN_PITCH_DEG = 8;
export const ISO_MAX_PITCH_DEG = 85;
export const ISO_DEFAULT_ZOOM = 1.0;
export const ISO_MIN_ZOOM = 0.45;
export const ISO_MAX_ZOOM = 4.5;

const ISO_SQRT_3_2 = Math.sqrt(1.5);
const ISO_DEFAULT_COS_PITCH = Math.sqrt(2 / 3);

const LAYER_COUNT = ISO_LAYERS.length;
const UNPAIRED_CENTER_LAYER = (LAYER_COUNT - 1) * 0.5; // 3.0
const PAIRED_PLANE_COUNT = 5;
const PAIRED_CENTER_LAYER = (PAIRED_PLANE_COUNT - 1) * 0.5; // 2.0

export const DEFAULT_ISO_LAYER_VISIBILITY: readonly boolean[] = ISO_LAYERS.map(() => true);

/** Wraps an angle in degrees cleanly into (-180, 180]. */
export function normalizeIsoYawDeg(yawDeg: number): number {
  if (!Number.isFinite(yawDeg)) return ISO_DEFAULT_YAW_DEG;
  let a = ((yawDeg + 180) % 360 + 360) % 360 - 180;
  if (a <= -180) a += 360;
  return a;
}

export function clampIsoPitchDeg(pitchDeg: number): number {
  if (!Number.isFinite(pitchDeg)) return ISO_DEFAULT_PITCH_DEG;
  return Math.max(ISO_MIN_PITCH_DEG, Math.min(ISO_MAX_PITCH_DEG, pitchDeg));
}

export function clampIsoZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return ISO_DEFAULT_ZOOM;
  return Math.max(ISO_MIN_ZOOM, Math.min(ISO_MAX_ZOOM, zoom));
}

export interface IsoCameraBasis {
  yawDeg: number;
  pitchDeg: number;
  zoom: number;
  yawCos: number;
  yawSin: number;
  pitchSin: number;
  pitchCos: number;
  /** Factor multiplying `(dx, dy)` rotated coordinates (`baseScale * zoom * sqrt(3/2)`). */
  planeScale: number;
  /** Effective rim/edge scale (`baseScale * zoom`). */
  edgeScale: number;
  /** Factor multiplying vertical `zOffsetPx` (`(cos(pitch) / cos(pitch_0)) * zoom`). */
  zScale: number;
}

/**
 * Resolves the orthographic projection basis for any `(yawDeg, pitchDeg, zoom)`.
 * At default values (`yawDeg = 45`, `pitchDeg = asin(1/√3)`, `zoom = 1.0`),
 * this reproduces the classic `COS30 / SIN30` isometric projection identically.
 */
export function resolveIsoCameraBasis(
  baseScale: number,
  opts?: IsoStackOptions
): IsoCameraBasis {
  const yawDeg = normalizeIsoYawDeg(opts?.yawDeg ?? ISO_DEFAULT_YAW_DEG);
  const pitchDeg = clampIsoPitchDeg(opts?.pitchDeg ?? ISO_DEFAULT_PITCH_DEG);
  const zoom = clampIsoZoom(opts?.zoom ?? ISO_DEFAULT_ZOOM);
  const yawRad = (yawDeg * Math.PI) / 180;
  const pitchRad = (pitchDeg * Math.PI) / 180;
  const yawCos = Math.cos(yawRad);
  const yawSin = Math.sin(yawRad);
  const pitchSin = Math.sin(pitchRad);
  const pitchCos = Math.cos(pitchRad);
  const edgeScale = baseScale * zoom;
  return {
    yawDeg,
    pitchDeg,
    zoom,
    yawCos,
    yawSin,
    pitchSin,
    pitchCos,
    planeScale: edgeScale * ISO_SQRT_3_2,
    edgeScale,
    zScale: (pitchCos / ISO_DEFAULT_COS_PITCH) * zoom,
  };
}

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
 * Computes the vertical pixel offset (positive = upward on screen at default camera)
 * for layer `layerIndex` given base `gapPx` (CSS px or device px) and stack options.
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
 * Computes the base uniform isometric fit scale factor so all stacked sheets fit cleanly
 * inside a viewport of dimensions `(width, height)` with spacing `gap` at zoom = 1.0x.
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
  camera: IsoCameraBasis;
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
  const camera = resolveIsoCameraBasis(scale, opts);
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
    camera,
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
  scale: number,
  opts?: IsoStackOptions
): [number, number] {
  const dx = srcX - width * 0.5;
  const dy = height - srcYTop - height * 0.5;
  const cam = resolveIsoCameraBasis(scale, opts);
  const rx = dx * cam.yawCos - dy * cam.yawSin;
  const ry = dx * cam.yawSin + dy * cam.yawCos;
  const u = rx * cam.planeScale;
  const v = ry * cam.pitchSin * cam.planeScale + zOffsetPx * cam.zScale;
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
  /** Exact top-down CSS pixel coordinates of the sheet's rightmost isometric vertex. */
  cornerX: number;
  cornerY: number;
}

/**
 * Computes the exact top-down CSS pixel position of layer `layerIndex`'s
 * rightmost projected corner (at default yaw = 45°, `dx = +W/2, dy = -H/2`),
 * matching `CATASTROPHE_ISO_FRAGMENT_SHADER` across all yaw, pitch, and zoom values.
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
  const baseScale = isometricScale(safeW, safeH, gap, opts);
  const cam = resolveIsoCameraBasis(baseScale, opts);
  const zOff = isoLayerZOffsetPx(layerIndex, gap, opts);

  const halfW = safeW * 0.5;
  const halfH = safeH * 0.5;
  const corners: readonly [number, number][] = [
    [halfW, -halfH],
    [halfW, halfH],
    [-halfW, halfH],
    [-halfW, -halfH],
  ];

  let bestU = -Infinity;
  let bestV = 0;
  for (let c = 0; c < corners.length; c++) {
    const [dx, dy] = corners[c];
    const rx = dx * cam.yawCos - dy * cam.yawSin;
    const ry = dx * cam.yawSin + dy * cam.yawCos;
    const u = rx * cam.planeScale;
    const v = ry * cam.pitchSin * cam.planeScale + zOff * cam.zScale;
    if (u > bestU + 1e-6) {
      bestU = u;
      bestV = v;
    }
  }

  return {
    cornerX: safeW * 0.5 + bestU,
    cornerY: safeH * 0.5 - bestV,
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
 * visible sheets from highest Z-offset to lowest under the active camera orientation.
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
  const baseScale = isometricScale(safeW, safeH, gap, opts);
  const cam = resolveIsoCameraBasis(baseScale, opts);

  // Convert top-down CSS pixel into bottom-up centered coordinates matching GLSL
  const u = lx - safeW * 0.5;
  const v = safeH - ly - safeH * 0.5;
  const rx = u / Math.max(cam.planeScale, 1e-6);
  const invPlaneSinP = 1 / Math.max(cam.planeScale * cam.pitchSin, 1e-6);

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
    const ry = (v - zOff * cam.zScale) * invPlaneSinP;
    const dx = rx * cam.yawCos + ry * cam.yawSin;
    const dy = -rx * cam.yawSin + ry * cam.yawCos;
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
