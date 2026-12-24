/**
 * Layered 2D canvas renderer for placed 3×3 matrix equations in Catastrophe Lab.
 *
 * Each placed equation is rendered in isolation with:
 *  1. Color-coded SDF-style modulus distance band shading over the SDF canvas
 *  2. Optional circular domain boundary projected through P
 *  3. Locally warped coordinate grid anchored at the equation's origin
 *  4. Marching-squares fold curves (det(J) = 0), nullclines (Fx=0, Fy=0), & equilibria
 *  5. Color-coded vector field arrows projected through the 3×3 View Projection Matrix P
 *  6. Precision origin crosshair reticle & draggable handle
 */

import {
  controlToScreenProjected,
  extractEquationContours,
  getAlgebraBackend,
  parseHexRgb255,
  screenToControlProjected,
  type CompiledMatrix3x3,
  type EquationContoursResult,
  type Mat3RowMajor,
  type PlacedMatrixEquation,
} from './catastropheEquations';
import {
  isCompiledGeometry,
  isCompiledParametric,
  isCompiledPointList,
  resolveSteps,
  sampleBudgetError,
  sampleExplicitCurve,
  sampleParametricCurve,
  validateStepsInput,
  type CompiledGraphExpr,
  type GraphExpression,
  type SampledCurve,
} from './mathGraphCore/graphCore';
import {
  sampleImplicitField,
  type ImplicitSampleResult,
} from './mathGraphCore/implicit';
import {
  findKeyPoints,
  formatKeyPointLabel,
  type KeyPoint,
} from './mathGraphCore/keypoints';
import type { DragTarget } from './mathGraphCore/tuples';
import { resolveBranchColor } from './mathGraphCore/branchGradient';
import {
  evaluateLeadingChain,
  leafPlotSet,
} from './mathGraphCore/leadingChain';
import type {
  LeadingOperator,
  UnionLeadingOperator,
} from './mathGraphCore/leadingOperators';
import {
  MAX_UNION_KEYPOINT_BRANCHES,
  extractLeadingOpsRangeSymbols,
} from './mathGraphCore/unionBranches';
import {
  PLECCATIVE_ROOTS,
  SQRT3_2,
  type PleccativeViewConfig,
} from './mathGraphCore/pleccativeDual';

export interface CachedGraphGeometryData {
  explicit?: SampledCurve;
  parametric?: SampledCurve;
  implicit?: ImplicitSampleResult;
  polylines?: Float64Array[];
  points?: { vertices: Float64Array[]; family: boolean };
  geometry?: { outlines: Float64Array[]; fills: Float64Array[][]; filled: boolean; outline: boolean };
  sampleDots?: Float64Array;
}

export interface CachedGraphBranch extends CachedGraphGeometryData {
  colorT: number;
  label?: string;
}

export interface CachedGraphEntry extends CachedGraphGeometryData {
  key: string;
  branches?: CachedGraphBranch[];
}

export interface CachedKeyPoints {
  key: string;
  at: number;
  points: KeyPoint[];
}

export interface EquationRenderCache {
  offscreen: HTMLCanvasElement | null;
  offscreenCtx: CanvasRenderingContext2D | null;
  contourCacheKey: string;
  contoursById: Map<string, EquationContoursResult>;
  graphEntriesById: Map<string, CachedGraphEntry>;
  keyPoints?: CachedKeyPoints;
}

export function createEquationRenderCache(): EquationRenderCache {
  return {
    offscreen: null,
    offscreenCtx: null,
    contourCacheKey: '',
    contoursById: new Map(),
    graphEntriesById: new Map(),
  };
}

function flattenVertices(verts: readonly [number, number][]): Float64Array {
  const flat = new Float64Array(verts.length * 2);
  for (let i = 0; i < verts.length; i++) {
    flat[i * 2] = verts[i][0];
    flat[i * 2 + 1] = verts[i][1];
  }
  return flat;
}

function familyAlpha(n: number): number {
  const raw = 3 / Math.sqrt(Math.max(n, 1));
  return Math.min(0.75, Math.max(0.15, raw));
}

function pointRowHasDraggableMarker(compiled: CompiledGraphExpr): boolean {
  if (!isCompiledPointList(compiled) || compiled.kind !== 'point') return false;
  return compiled.dragTargets.some((t) => t.kind !== 'fixed');
}

export interface RenderPlacedEquationsOptions {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  controlCenter: readonly [number, number];
  orthoScale: number;
  viewProj: Mat3RowMajor;
  viewProjInv: Mat3RowMajor;
  equations: readonly PlacedMatrixEquation[];
  compiledMap: ReadonlyMap<string, CompiledMatrix3x3>;
  params: Readonly<Record<string, number>>;
  selectedEquationId: string | null;
  isDark: boolean;
  interactiveDrag?: boolean;
  cache: EquationRenderCache;
}

function estimateVisibleControlBounds(
  width: number,
  height: number,
  controlCenter: readonly [number, number],
  orthoScale: number,
  viewProjInv: Mat3RowMajor
): { minX: number; maxX: number; minY: number; maxY: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  // Sample a 5×5 screen grid so rotated/skewed/projective views bound visible world tightly
  for (let j = 0; j <= 4; j++) {
    const sy = (j / 4) * height;
    for (let i = 0; i <= 4; i++) {
      const sx = (i / 4) * width;
      const pt = screenToControlProjected(
        sx,
        sy,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProjInv
      );
      if (!pt) continue;
      if (pt[0] < minX) minX = pt[0];
      if (pt[0] > maxX) maxX = pt[0];
      if (pt[1] < minY) minY = pt[1];
      if (pt[1] > maxY) maxY = pt[1];
    }
  }

  const maxSpan = Math.max(orthoScale * 5.5, 16);
  if (!Number.isFinite(minX)) {
    return {
      minX: controlCenter[0] - orthoScale * 2,
      maxX: controlCenter[0] + orthoScale * 2,
      minY: controlCenter[1] - orthoScale * 2,
      maxY: controlCenter[1] + orthoScale * 2,
    };
  }

  return {
    minX: Math.max(minX, controlCenter[0] - maxSpan),
    maxX: Math.min(maxX, controlCenter[0] + maxSpan),
    minY: Math.max(minY, controlCenter[1] - maxSpan),
    maxY: Math.min(maxY, controlCenter[1] + maxSpan),
  };
}

function buildContourCacheKey(
  equations: readonly PlacedMatrixEquation[],
  params: Readonly<Record<string, number>>,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  interactiveDrag: boolean
): string {
  const parts: string[] = [
    interactiveDrag ? 'D' : 'F',
    bounds.minX.toFixed(2),
    bounds.maxX.toFixed(2),
    bounds.minY.toFixed(2),
    bounds.maxY.toFixed(2),
  ];
  for (const k of Object.keys(params).sort()) {
    parts.push(`${k}:${params[k].toFixed(3)}`);
  }
  for (const eq of equations) {
    if (!eq.visible) continue;
    parts.push(
      `${eq.id}|${eq.origin[0].toFixed(3)},${eq.origin[1].toFixed(3)}|${eq.clipRadius ?? 'n'}|${eq.layers.folds ? 1 : 0}${eq.layers.zeroCurves ? 1 : 0}|${eq.layers.warpStrength.toFixed(3)}|${eq.matrix.flat().join(',')}`
    );
  }
  return parts.join(';');
}

function drawModulusBandsForEquation(
  ctx: CanvasRenderingContext2D,
  eq: PlacedMatrixEquation,
  compiled: CompiledMatrix3x3,
  params: Readonly<Record<string, number>>,
  width: number,
  height: number,
  controlCenter: readonly [number, number],
  orthoScale: number,
  viewProjInv: Mat3RowMajor,
  isDark: boolean,
  interactiveDrag: boolean,
  cache: EquationRenderCache
): void {
  if (!eq.shading.enabled || !eq.layers.bands || eq.shading.opacity <= 0.005) return;

  const targetH = interactiveDrag ? 150 : 240;
  const aspect = width / Math.max(height, 1);
  const bw = Math.max(48, Math.min(460, Math.round(targetH * aspect)));
  const bh = Math.max(48, Math.min(280, targetH));

  if (!cache.offscreen) {
    cache.offscreen = document.createElement('canvas');
    cache.offscreenCtx = cache.offscreen.getContext('2d');
  }
  const off = cache.offscreen;
  const offCtx = cache.offscreenCtx;
  if (!off || !offCtx) return;

  if (off.width !== bw || off.height !== bh) {
    off.width = bw;
    off.height = bh;
  }

  const img = offCtx.createImageData(bw, bh);
  const data = img.data;

  const [baseR, baseG, baseB] = parseHexRgb255(eq.color);
  const ox = eq.origin[0];
  const oy = eq.origin[1];
  const spacing = Math.max(0.08, eq.shading.bandSpacing);
  const invSpacing = 1 / spacing;
  const contrast = Math.max(0.15, Math.min(1.0, eq.shading.bandContrast));
  const maxOpacity = Math.max(0.05, Math.min(0.88, eq.shading.opacity));
  const clipR = eq.clipRadius !== null && eq.clipRadius > 0 ? eq.clipRadius : null;
  const useMagnitude = eq.shading.bandMode === 'field-magnitude' && !compiled.hasErrors;
  const backend = useMagnitude ? getAlgebraBackend(eq.algebra) : null;

  const scaleX = width / bw;
  const scaleY = height / bh;
  const twoPi = Math.PI * 2;

  for (let py = 0; py < bh; py++) {
    const sy = (py + 0.5) * scaleY;
    const rowOff = py * bw * 4;
    for (let px = 0; px < bw; px++) {
      const sx = (px + 0.5) * scaleX;
      const world = screenToControlProjected(
        sx,
        sy,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProjInv
      );
      if (!world) continue;

      const lx = world[0] - ox;
      const ly = world[1] - oy;
      const r = Math.hypot(lx, ly);

      let edgeMask = 1.0;
      if (clipR !== null) {
        if (r >= clipR) continue;
        const rimFeather = Math.min(0.28, clipR * 0.12);
        if (r > clipR - rimFeather) {
          edgeMask = Math.max(0, (clipR - r) / Math.max(rimFeather, 1e-4));
        }
      }

      let scalar = r;
      if (useMagnitude && backend) {
        const ev = backend.evalField(compiled, lx, ly, params);
        if (ev.nearHorizon) continue;
        scalar = Math.hypot(ev.vx, ev.vy);
      }

      // Classic SDF modulus banding: sawtooth phase + cosine wave + crisp contour isolines
      const scaled = scalar * invSpacing;
      const bandIdx = Math.floor(scaled);
      const frac = scaled - bandIdx;
      const distToSeam = Math.min(frac, 1 - frac);

      // Subtle alternating even/odd band stepping
      const parity = (bandIdx & 1) === 0 ? 1.0 : 0.72;
      // Smooth wave across each band
      const wave = 0.5 + 0.5 * Math.cos(twoPi * frac);
      // Sharp isoline peak at every integer multiple of bandSpacing
      const isoline = Math.exp(-Math.pow(distToSeam * 12.5, 2.0));
      // Gentle radial decay so center stays visually anchored while rings stay clear
      const radialFade = clipR !== null ? 0.55 + 0.45 * (1 - r / clipR) : 0.36 + 0.64 * Math.exp(-0.16 * r);

      const shade = (0.38 + 0.34 * parity * (0.55 + 0.45 * wave)) * (1 - 0.35 * contrast) + 0.35 * contrast * parity;
      const lineBoost = isoline * (0.58 + 0.42 * contrast);

      // Blend base tint toward bright luminous core along isolines (or deeper ink in light theme)
      let outR: number;
      let outG: number;
      let outB: number;
      if (isDark) {
        const hi = lineBoost * 0.62;
        outR = Math.min(255, baseR * shade * (1 - hi) + (baseR * 0.45 + 255 * 0.55) * hi * 1.45);
        outG = Math.min(255, baseG * shade * (1 - hi) + (baseG * 0.45 + 255 * 0.55) * hi * 1.45);
        outB = Math.min(255, baseB * shade * (1 - hi) + (baseB * 0.45 + 255 * 0.55) * hi * 1.45);
      } else {
        const hi = lineBoost * 0.55;
        outR = Math.max(0, baseR * (0.85 - 0.38 * hi));
        outG = Math.max(0, baseG * (0.85 - 0.38 * hi));
        outB = Math.max(0, baseB * (0.85 - 0.38 * hi));
      }

      const alphaNorm =
        edgeMask *
        maxOpacity *
        Math.min(1, radialFade * (0.42 + 0.36 * parity * contrast) + lineBoost * 0.72);

      const idx = rowOff + px * 4;
      data[idx] = outR;
      data[idx + 1] = outG;
      data[idx + 2] = outB;
      data[idx + 3] = Math.round(Math.max(0, Math.min(1, alphaNorm)) * 255);
    }
  }

  offCtx.putImageData(img, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, width, height);
  ctx.restore();
}

function drawWarpedGridForEquation(
  ctx: CanvasRenderingContext2D,
  eq: PlacedMatrixEquation,
  compiled: CompiledMatrix3x3,
  params: Readonly<Record<string, number>>,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  width: number,
  height: number,
  controlCenter: readonly [number, number],
  orthoScale: number,
  viewProj: Mat3RowMajor,
  isDark: boolean
): void {
  if (!eq.layers.warpedGrid || compiled.hasErrors) return;

  const backend = getAlgebraBackend(eq.algebra);
  const ox = eq.origin[0];
  const oy = eq.origin[1];
  const ws = eq.layers.warpStrength;
  const clipR = eq.clipRadius !== null && eq.clipRadius > 0 ? eq.clipRadius : null;

  const minLx = clipR !== null ? -clipR : Math.max(bounds.minX - ox, -orthoScale * 2.4);
  const maxLx = clipR !== null ? clipR : Math.min(bounds.maxX - ox, orthoScale * 2.4);
  const minLy = clipR !== null ? -clipR : Math.max(bounds.minY - oy, -orthoScale * 2.4);
  const maxLy = clipR !== null ? clipR : Math.min(bounds.maxY - oy, orthoScale * 2.4);

  const span = Math.max(maxLx - minLx, maxLy - minLy, 0.5);
  const step = Math.max(0.25, Math.min(1.5, Math.round((span / 10) * 4) / 4));
  const samplesPerLine = 32;
  const maxDisp = Math.max(orthoScale * 1.4, 3.0);

  const maxJumpPx = Math.max(width, height) * 0.75;
  const warpPoint = (lx: number, ly: number): { pt: [number, number]; w: number } | null => {
    if (clipR !== null && lx * lx + ly * ly > clipR * clipR * 1.001) return null;
    const ev = backend.evalField(compiled, lx, ly, params);
    if (ev.nearHorizon || !Number.isFinite(ev.w) || Math.abs(ev.w) < 1e-4) return null;
    const mag = Math.hypot(ev.vx, ev.vy);
    const scale = mag > maxDisp / Math.max(ws, 1e-4) ? maxDisp / (mag * Math.max(ws, 1e-4)) : 1;
    const wx = ox + lx + ev.vx * ws * scale;
    const wy = oy + ly + ev.vy * ws * scale;
    const pt = controlToScreenProjected(wx, wy, width, height, controlCenter, orthoScale, viewProj);
    if (!pt) return null;
    return { pt, w: ev.w };
  };

  ctx.save();
  ctx.strokeStyle = eq.color;
  ctx.lineWidth = 1.0;
  ctx.globalAlpha = isDark ? 0.34 : 0.42;

  const startIx = Math.ceil(minLx / step);
  const endIx = Math.floor(maxLx / step);
  const startIy = Math.ceil(minLy / step);
  const endIy = Math.floor(maxLy / step);

  // Vertical local grid lines (constant lx)
  for (let ix = startIx; ix <= endIx; ix++) {
    const lx = ix * step;
    const isAxis = ix === 0;
    ctx.beginPath();
    let started = false;
    let prevW = 0;
    let prevX = 0;
    let prevY = 0;
    for (let s = 0; s <= samplesPerLine; s++) {
      const ly = minLy + (s / samplesPerLine) * (maxLy - minLy);
      const sample = warpPoint(lx, ly);
      if (!sample) {
        started = false;
        continue;
      }
      const [sx, sy] = sample.pt;
      if (
        started &&
        (prevW * sample.w <= 0 || Math.hypot(sx - prevX, sy - prevY) > maxJumpPx)
      ) {
        started = false;
      }
      if (!started) {
        ctx.moveTo(sx, sy);
        started = true;
      } else {
        ctx.lineTo(sx, sy);
      }
      prevW = sample.w;
      prevX = sx;
      prevY = sy;
    }
    ctx.lineWidth = isAxis ? 1.5 : 0.95;
    ctx.stroke();
  }

  // Horizontal local grid lines (constant ly)
  for (let iy = startIy; iy <= endIy; iy++) {
    const ly = iy * step;
    const isAxis = iy === 0;
    ctx.beginPath();
    let started = false;
    let prevW = 0;
    let prevX = 0;
    let prevY = 0;
    for (let s = 0; s <= samplesPerLine; s++) {
      const lx = minLx + (s / samplesPerLine) * (maxLx - minLx);
      const sample = warpPoint(lx, ly);
      if (!sample) {
        started = false;
        continue;
      }
      const [sx, sy] = sample.pt;
      if (
        started &&
        (prevW * sample.w <= 0 || Math.hypot(sx - prevX, sy - prevY) > maxJumpPx)
      ) {
        started = false;
      }
      if (!started) {
        ctx.moveTo(sx, sy);
        started = true;
      } else {
        ctx.lineTo(sx, sy);
      }
      prevW = sample.w;
      prevX = sx;
      prevY = sy;
    }
    ctx.lineWidth = isAxis ? 1.5 : 0.95;
    ctx.stroke();
  }

  ctx.restore();
}

function drawContoursForEquation(
  ctx: CanvasRenderingContext2D,
  eq: PlacedMatrixEquation,
  contours: EquationContoursResult,
  width: number,
  height: number,
  controlCenter: readonly [number, number],
  orthoScale: number,
  viewProj: Mat3RowMajor,
  isDark: boolean
): void {
  const strokeSegments = (
    segs: readonly { x0: number; y0: number; x1: number; y1: number }[],
    color: string,
    lineWidth: number,
    alpha: number,
    dash: number[] = []
  ) => {
    if (segs.length === 0) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.globalAlpha = alpha;
    ctx.setLineDash(dash);
    ctx.beginPath();
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const p0 = controlToScreenProjected(
        s.x0,
        s.y0,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj
      );
      const p1 = controlToScreenProjected(
        s.x1,
        s.y1,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj
      );
      if (!p0 || !p1) continue;
      if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > width * 0.4) continue;
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
    }
    ctx.stroke();
    ctx.restore();
  };

  if (eq.layers.zeroCurves) {
    // Fx = 0 nullcline (dashed) & Fy = 0 nullcline (dotted)
    strokeSegments(
      contours.zeroXSegments,
      eq.color,
      1.4,
      isDark ? 0.72 : 0.82,
      [5, 4]
    );
    strokeSegments(
      contours.zeroYSegments,
      isDark ? '#e2e8f0' : '#334155',
      1.25,
      isDark ? 0.62 : 0.7,
      [2, 4]
    );

    // Equilibria markers where Fx = 0 and Fy = 0 intersect
    for (const [ex, ey] of contours.equilibria) {
      const pt = controlToScreenProjected(
        ex,
        ey,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj
      );
      if (!pt) continue;
      ctx.save();
      ctx.translate(pt[0], pt[1]);
      ctx.fillStyle = isDark ? '#0f172a' : '#ffffff';
      ctx.strokeStyle = eq.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
      ctx.beginPath();
      ctx.arc(0, 0, 1.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  if (eq.layers.folds) {
    // Luminous fold crease (warpDetJ = 0)
    strokeSegments(contours.foldSegments, '#fbbf24', 3.4, isDark ? 0.45 : 0.35);
    strokeSegments(
      contours.foldSegments,
      isDark ? '#fef08a' : '#b45309',
      1.6,
      isDark ? 0.94 : 0.92
    );
  }
}

function drawVectorsForEquation(
  ctx: CanvasRenderingContext2D,
  eq: PlacedMatrixEquation,
  compiled: CompiledMatrix3x3,
  params: Readonly<Record<string, number>>,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  width: number,
  height: number,
  controlCenter: readonly [number, number],
  orthoScale: number,
  viewProj: Mat3RowMajor,
  isDark: boolean
): void {
  if (!eq.layers.vectors || compiled.hasErrors) return;

  const backend = getAlgebraBackend(eq.algebra);
  const ox = eq.origin[0];
  const oy = eq.origin[1];
  const clipR = eq.clipRadius !== null && eq.clipRadius > 0 ? eq.clipRadius : null;

  const minLx = clipR !== null ? -clipR : Math.max(bounds.minX - ox, -orthoScale * 2.2);
  const maxLx = clipR !== null ? clipR : Math.min(bounds.maxX - ox, orthoScale * 2.2);
  const minLy = clipR !== null ? -clipR : Math.max(bounds.minY - oy, -orthoScale * 2.2);
  const maxLy = clipR !== null ? clipR : Math.min(bounds.maxY - oy, orthoScale * 2.2);

  const span = Math.max(maxLx - minLx, maxLy - minLy, 0.5);
  const step = Math.max(0.28, span / 11);

  const startIx = Math.ceil(minLx / step);
  const endIx = Math.floor(maxLx / step);
  const startIy = Math.ceil(minLy / step);
  const endIy = Math.floor(maxLy / step);

  ctx.save();
  ctx.strokeStyle = eq.color;
  ctx.fillStyle = eq.color;
  ctx.lineWidth = 1.35;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let iy = startIy; iy <= endIy; iy++) {
    const ly = iy * step;
    for (let ix = startIx; ix <= endIx; ix++) {
      const lx = ix * step;
      if (clipR !== null && lx * lx + ly * ly > clipR * clipR * 0.96) continue;

      const ev = backend.evalField(compiled, lx, ly, params);
      if (ev.nearHorizon) continue;
      const mag = Math.hypot(ev.vx, ev.vy);
      if (mag < 1e-4) continue;

      // Soft logarithmic arrow length in world units so both tiny and huge vectors stay legible
      const worldLen = step * 0.72 * Math.tanh(mag * 0.65);
      const dirX = ev.vx / mag;
      const dirY = ev.vy / mag;

      const wx0 = ox + lx;
      const wy0 = oy + ly;
      const p0 = controlToScreenProjected(
        wx0,
        wy0,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj
      );
      const p1 = controlToScreenProjected(
        wx0 + dirX * worldLen,
        wy0 + dirY * worldLen,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj
      );
      if (!p0 || !p1) continue;

      const sdx = p1[0] - p0[0];
      const sdy = p1[1] - p0[1];
      const sLen = Math.hypot(sdx, sdy);
      if (sLen < 2.5 || sLen > 90) continue;

      const alpha = (isDark ? 0.58 : 0.68) + 0.32 * Math.min(1, mag * 0.5);
      ctx.globalAlpha = alpha;

      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.stroke();

      // Precision arrowhead
      const ux = sdx / sLen;
      const uy = sdy / sLen;
      const headLen = Math.min(6.5, sLen * 0.42);
      const headHalfW = headLen * 0.48;
      const bx = p1[0] - ux * headLen;
      const by = p1[1] - uy * headLen;
      const px = -uy * headHalfW;
      const py = ux * headHalfW;

      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(bx + px, by + py);
      ctx.lineTo(bx - px, by - py);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawOriginAndClipForEquation(
  ctx: CanvasRenderingContext2D,
  eq: PlacedMatrixEquation,
  isSelected: boolean,
  width: number,
  height: number,
  controlCenter: readonly [number, number],
  orthoScale: number,
  viewProj: Mat3RowMajor,
  isDark: boolean
): void {
  const [ox, oy] = eq.origin;

  // Projected circular clip boundary
  if (eq.clipRadius !== null && eq.clipRadius > 0) {
    const segs = 72;
    ctx.save();
    ctx.strokeStyle = eq.color;
    ctx.lineWidth = isSelected ? 1.5 : 1.0;
    ctx.globalAlpha = isSelected ? 0.72 : 0.42;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    let started = false;
    for (let i = 0; i <= segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const wx = ox + Math.cos(ang) * eq.clipRadius;
      const wy = oy + Math.sin(ang) * eq.clipRadius;
      const pt = controlToScreenProjected(
        wx,
        wy,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj
      );
      if (!pt) {
        started = false;
        continue;
      }
      if (!started) {
        ctx.moveTo(pt[0], pt[1]);
        started = true;
      } else {
        ctx.lineTo(pt[0], pt[1]);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // Draggable Origin Crosshair Reticle
  const center = controlToScreenProjected(
    ox,
    oy,
    width,
    height,
    controlCenter,
    orthoScale,
    viewProj
  );
  if (!center) return;

  const [cx, cy] = center;
  const hasGlyph = Boolean(eq.glyph && eq.glyph.trim().length > 0);
  const glyphText = hasGlyph ? eq.glyph!.trim() : '';

  let uiSans = 'ui-sans-serif, system-ui, sans-serif';
  let uiMono = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  if (typeof document !== 'undefined' && typeof getComputedStyle === 'function') {
    const style = getComputedStyle(document.documentElement);
    const customSans = style.getPropertyValue('--font-sans').trim();
    const customMono = style.getPropertyValue('--font-mono').trim();
    if (customSans) uiSans = customSans;
    if (customMono) uiMono = customMono;
  }

  ctx.save();

  if (hasGlyph) {
    if (isSelected) {
      ctx.strokeStyle = eq.color;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(cx, cy, 17, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Crisp glyph origin medallion
    ctx.fillStyle = isDark ? 'rgba(9, 13, 22, 0.92)' : 'rgba(255, 255, 255, 0.95)';
    ctx.strokeStyle = eq.color;
    ctx.lineWidth = isSelected ? 2.25 : 1.75;
    ctx.beginPath();
    ctx.arc(cx, cy, 12.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Outer registration crosshair ticks around medallion
    ctx.beginPath();
    ctx.moveTo(cx - 18, cy);
    ctx.lineTo(cx - 13.5, cy);
    ctx.moveTo(cx + 13.5, cy);
    ctx.lineTo(cx + 18, cy);
    ctx.moveTo(cx, cy - 18);
    ctx.lineTo(cx, cy - 13.5);
    ctx.moveTo(cx, cy + 13.5);
    ctx.lineTo(cx, cy + 18);
    ctx.stroke();

    // Centered glyph symbol
    ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
    ctx.font = `600 13.5px ${uiSans}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(glyphText, cx, cy + 0.5);
    ctx.textAlign = 'start';
  } else {
    if (isSelected) {
      ctx.strokeStyle = eq.color;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(cx, cy, 13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Dark/light contrast backing
    ctx.fillStyle = isDark ? 'rgba(9, 13, 22, 0.86)' : 'rgba(255, 255, 255, 0.92)';
    ctx.strokeStyle = eq.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Precision crosshair ticks
    ctx.beginPath();
    ctx.moveTo(cx - 11, cy);
    ctx.lineTo(cx - 4, cy);
    ctx.moveTo(cx + 4, cy);
    ctx.lineTo(cx + 11, cy);
    ctx.moveTo(cx, cy - 11);
    ctx.lineTo(cx, cy - 4);
    ctx.moveTo(cx, cy + 4);
    ctx.lineTo(cx, cy + 11);
    ctx.stroke();

    // Center dot
    ctx.fillStyle = eq.color;
    ctx.beginPath();
    ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Compact monospace origin label
  const label = `${eq.name} (${ox.toFixed(2)}, ${oy.toFixed(2)})`;
  ctx.font = `600 10.5px ${uiMono}`;
  const metrics = ctx.measureText(label);
  const padX = 5;
  const tagW = metrics.width + padX * 2;
  const tagH = 17;
  const tagX = cx + (hasGlyph ? 18 : 13);
  const tagY = cy - (hasGlyph ? 22 : 20);

  ctx.fillStyle = isDark ? 'rgba(9, 13, 22, 0.84)' : 'rgba(248, 250, 252, 0.92)';
  ctx.strokeStyle = isSelected ? eq.color : isDark ? 'rgba(148,163,184,0.3)' : 'rgba(15,23,42,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(tagX, tagY, tagW, tagH, 4);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isDark ? '#f1f5f9' : '#0f172a';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, tagX + padX, tagY + tagH * 0.5 + 0.5);

  ctx.restore();
}

export function renderPlacedEquationsOverlay(opts: RenderPlacedEquationsOptions): void {
  const {
    ctx,
    width,
    height,
    controlCenter,
    orthoScale,
    viewProj,
    viewProjInv,
    equations,
    compiledMap,
    params,
    selectedEquationId,
    isDark,
    interactiveDrag = false,
    cache,
  } = opts;

  if (equations.length === 0 || width <= 0 || height <= 0) return;

  const bounds = estimateVisibleControlBounds(
    width,
    height,
    controlCenter,
    orthoScale,
    viewProjInv
  );

  // Refresh marching-squares contour cache only when inputs changed
  const key = buildContourCacheKey(equations, params, bounds, interactiveDrag);
  if (key !== cache.contourCacheKey) {
    cache.contourCacheKey = key;
    cache.contoursById.clear();
    const res = interactiveDrag ? 28 : 44;
    for (const eq of equations) {
      if (!eq.visible) continue;
      const compiled = compiledMap.get(eq.id);
      if (!compiled || compiled.hasErrors) continue;
      if (eq.layers.folds || eq.layers.zeroCurves) {
        cache.contoursById.set(
          eq.id,
          extractEquationContours(eq, compiled, params, bounds, res, res)
        );
      }
    }
  }

  // Pass 1: Isolated color-coded modulus distance shading layers (bottom-to-top)
  for (const eq of equations) {
    if (!eq.visible) continue;
    const compiled = compiledMap.get(eq.id);
    if (!compiled) continue;
    drawModulusBandsForEquation(
      ctx,
      eq,
      compiled,
      params,
      width,
      height,
      controlCenter,
      orthoScale,
      viewProjInv,
      isDark,
      interactiveDrag,
      cache
    );
  }

  // Pass 2: Warped grids, folds, nullclines, vectors, and origin reticles
  for (const eq of equations) {
    if (!eq.visible) continue;
    const compiled = compiledMap.get(eq.id);
    if (!compiled) continue;

    drawWarpedGridForEquation(
      ctx,
      eq,
      compiled,
      params,
      bounds,
      width,
      height,
      controlCenter,
      orthoScale,
      viewProj,
      isDark
    );

    const contours = cache.contoursById.get(eq.id);
    if (contours) {
      drawContoursForEquation(
        ctx,
        eq,
        contours,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj,
        isDark
      );
    }

    drawVectorsForEquation(
      ctx,
      eq,
      compiled,
      params,
      bounds,
      width,
      height,
      controlCenter,
      orthoScale,
      viewProj,
      isDark
    );

    drawOriginAndClipForEquation(
      ctx,
      eq,
      eq.id === selectedEquationId,
      width,
      height,
      controlCenter,
      orthoScale,
      viewProj,
      isDark
    );
  }
}

/**
 * Tests whether a top-down CSS pixel `(sx, sy)` hits any visible placed equation's
 * origin handle (testing top-most / selected equations first).
 */
export function hitTestEquationOrigin(
  sx: number,
  sy: number,
  equations: readonly PlacedMatrixEquation[],
  selectedEquationId: string | null,
  width: number,
  height: number,
  controlCenter: readonly [number, number],
  orthoScale: number,
  viewProj: Mat3RowMajor,
  hitRadiusPx: number = 15
): PlacedMatrixEquation | null {
  // Check selected equation first for predictable grabbing when origins overlap
  if (selectedEquationId) {
    const sel = equations.find((e) => e.id === selectedEquationId && e.visible);
    if (sel) {
      const pt = controlToScreenProjected(
        sel.origin[0],
        sel.origin[1],
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj
      );
      if (pt && Math.hypot(pt[0] - sx, pt[1] - sy) <= hitRadiusPx) {
        return sel;
      }
    }
  }

  for (let i = equations.length - 1; i >= 0; i--) {
    const eq = equations[i];
    if (!eq.visible) continue;
    const pt = controlToScreenProjected(
      eq.origin[0],
      eq.origin[1],
      width,
      height,
      controlCenter,
      orthoScale,
      viewProj
    );
    if (pt && Math.hypot(pt[0] - sx, pt[1] - sy) <= hitRadiusPx) {
      return eq;
    }
  }
  return null;
}

/**
 * Tests whether a top-down CSS pixel `(sx, sy)` hits any visible, compiled,
 * non-definition graph expression's origin handle (checking the selected row first).
 */
export function hitTestGraphExpressionOrigin(
  sx: number,
  sy: number,
  expressions: readonly GraphExpression[],
  compiledMap: ReadonlyMap<string, CompiledGraphExpr>,
  selectedGraphId: string | null,
  width: number,
  height: number,
  controlCenter: readonly [number, number],
  orthoScale: number,
  viewProj: Mat3RowMajor,
  hitRadiusPx: number = 15
): GraphExpression | null {
  const isDraggable = (expr: GraphExpression): boolean => {
    if (!expr.visible) return false;
    const comp = compiledMap.get(expr.id);
    return Boolean(
      comp &&
        comp.error === null &&
        comp.kind !== null &&
        comp.kind !== 'definition' &&
        !pointRowHasDraggableMarker(comp)
    );
  };

  if (selectedGraphId) {
    const sel = expressions.find((e) => e.id === selectedGraphId);
    if (sel && isDraggable(sel)) {
      const ox = sel.origin?.[0] ?? 0;
      const oy = sel.origin?.[1] ?? 0;
      const pt = controlToScreenProjected(
        ox,
        oy,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj
      );
      if (pt && Math.hypot(pt[0] - sx, pt[1] - sy) <= hitRadiusPx) {
        return sel;
      }
    }
  }

  for (let i = expressions.length - 1; i >= 0; i--) {
    const expr = expressions[i];
    if (!isDraggable(expr)) continue;
    const ox = expr.origin?.[0] ?? 0;
    const oy = expr.origin?.[1] ?? 0;
    const pt = controlToScreenProjected(
      ox,
      oy,
      width,
      height,
      controlCenter,
      orthoScale,
      viewProj
    );
    if (pt && Math.hypot(pt[0] - sx, pt[1] - sy) <= hitRadiusPx) {
      return expr;
    }
  }
  return null;
}

export interface RenderGraphExpressionsOptions {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  controlCenter: readonly [number, number];
  orthoScale: number;
  viewProj: Mat3RowMajor;
  viewProjInv: Mat3RowMajor;
  expressions: readonly GraphExpression[];
  compiledMap: ReadonlyMap<string, CompiledGraphExpr>;
  params: Readonly<Record<string, number>>;
  selectedGraphId?: string | null;
  hoveredGraphId?: string | null;
  hoveredKeyPoint?: KeyPoint | null;
  isDark: boolean;
  /** Implicit/inequality grid cells per axis (default 120; ~72 while panning/dragging/animating). */
  implicitResolution?: number;
  interactive?: boolean;
  cache: EquationRenderCache;
}

function formatGraphOriginKindShort(kind: CompiledGraphExpr['kind']): string {
  switch (kind) {
    case 'parametric':
      return 'parametric';
    case 'polar':
      return 'polar';
    case 'point':
      return 'point';
    case 'polyline':
      return 'polyline';
    case 'polyline-family':
      return 'polyline family';
    case 'geometry':
      return 'geometry';
    case 'explicit-y':
      return 'y = f(x)';
    case 'explicit-x':
      return 'x = g(y)';
    case 'implicit':
      return 'implicit';
    case 'inequality':
      return 'inequality';
    default:
      return 'graph';
  }
}

function drawOriginHandleForGraphExpression(
  ctx: CanvasRenderingContext2D,
  expr: GraphExpression,
  kind: CompiledGraphExpr['kind'],
  isSelected: boolean,
  isHovered: boolean,
  width: number,
  height: number,
  controlCenter: readonly [number, number],
  orthoScale: number,
  viewProj: Mat3RowMajor,
  isDark: boolean
): void {
  const ox = expr.origin?.[0] ?? 0;
  const oy = expr.origin?.[1] ?? 0;
  const originPt = controlToScreenProjected(
    ox,
    oy,
    width,
    height,
    controlCenter,
    orthoScale,
    viewProj
  );
  if (!originPt) return;
  const [cx, cy] = originPt;
  if (cx < -60 || cx > width + 60 || cy < -60 || cy > height + 60) return;

  ctx.save();

  // Outer highlight ring when selected or hovered
  if (isSelected || isHovered) {
    ctx.strokeStyle = expr.color;
    ctx.lineWidth = isHovered ? 1.7 : 1.35;
    ctx.globalAlpha = isHovered ? 0.92 : 0.72;
    ctx.beginPath();
    ctx.arc(cx, cy, 11.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Diamond-ring reticle distinct from matrix equation circles while matching precision lab language
  ctx.fillStyle = isDark ? 'rgba(9, 13, 22, 0.86)' : 'rgba(255, 255, 255, 0.92)';
  ctx.strokeStyle = expr.color;
  ctx.lineWidth = 1.85;
  ctx.beginPath();
  ctx.arc(cx, cy, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Crosshair registration ticks
  ctx.beginPath();
  ctx.moveTo(cx - 9.5, cy);
  ctx.lineTo(cx - 3.5, cy);
  ctx.moveTo(cx + 3.5, cy);
  ctx.lineTo(cx + 9.5, cy);
  ctx.moveTo(cx, cy - 9.5);
  ctx.lineTo(cx, cy - 3.5);
  ctx.moveTo(cx, cy + 3.5);
  ctx.lineTo(cx, cy + 9.5);
  ctx.stroke();

  // Center pin dot
  ctx.fillStyle = expr.color;
  ctx.beginPath();
  ctx.arc(cx, cy, 2, 0, Math.PI * 2);
  ctx.fill();

  // Show compact coordinate & type readout tag when hovered, selected, or offset from (0, 0)
  const isOffset = Math.abs(ox) > 1e-4 || Math.abs(oy) > 1e-4;
  if (isHovered || isSelected || isOffset) {
    const uiMono =
      typeof document !== 'undefined'
        ? getComputedStyle(document.documentElement)
            .getPropertyValue('--font-ui-mono')
            .trim() || 'ui-monospace, SFMono-Regular, Menlo, monospace'
        : 'ui-monospace, SFMono-Regular, Menlo, monospace';
    const label = `${formatGraphOriginKindShort(kind)} (${ox.toFixed(2)}, ${oy.toFixed(2)})`;
    ctx.font = `600 10px ${uiMono}`;
    const metrics = ctx.measureText(label);
    const padX = 5;
    const tagW = metrics.width + padX * 2;
    const tagH = 16;
    const tagX = cx + 12;
    const tagY = cy - 19;

    ctx.fillStyle = isDark ? 'rgba(9, 13, 22, 0.84)' : 'rgba(248, 250, 252, 0.92)';
    ctx.strokeStyle =
      isHovered || isSelected
        ? expr.color
        : isDark
          ? 'rgba(148, 163, 184, 0.3)'
          : 'rgba(15, 23, 42, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(tagX, tagY, tagW, tagH, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isDark ? '#f1f5f9' : '#0f172a';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, tagX + padX, tagY + tagH * 0.5 + 0.5);
  }

  ctx.restore();
}

function serializeLeadingOpsGeometryKey(
  ops: readonly LeadingOperator[] | undefined
): string {
  if (!ops || ops.length === 0) return '';
  return ops
    .map((op) => {
      if (op.kind === 'integral') {
        return `${op.kind}:${op.var}:${op.from}:${op.to}:${op.samples ?? ''}`;
      }
      return `${op.kind}:${op.var}:${op.from}:${op.to}:${op.step ?? ''}`;
    })
    .join(';');
}

function buildGraphRowCacheKey(
  expr: GraphExpression,
  compiled: CompiledGraphExpr,
  params: Readonly<Record<string, number>>,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  resolution: number,
  definitionsFingerprint: string
): string {
  const ox = expr.origin?.[0] ?? 0;
  const oy = expr.origin?.[1] ?? 0;
  const leadingKey = serializeLeadingOpsGeometryKey(expr.leadingOps);
  const parts: string[] = [
    expr.source,
    expr.tMin ?? '',
    expr.tMax ?? '',
    String(expr.steps ?? 'auto'),
    expr.showKeyPoints === false ? '0' : '1',
    ox.toFixed(4),
    oy.toFixed(4),
    compiled.kind ?? '',
    compiled.op ?? '',
    String(resolution),
    bounds.minX.toFixed(4),
    bounds.maxX.toFixed(4),
    bounds.minY.toFixed(4),
    bounds.maxY.toFixed(4),
    definitionsFingerprint,
    leadingKey,
    compiled.pleccativeDual
      ? `pd:${compiled.pleccativeDual.zr.toFixed(6)},${compiled.pleccativeDual.zi.toFixed(6)},${compiled.pleccativeDual.wr.toFixed(6)},${compiled.pleccativeDual.wi.toFixed(6)}`
      : '',
  ];

  const seenSyms = new Set<string>();
  for (let i = 0; i < compiled.symbols.length; i++) {
    const k = compiled.symbols[i];
    seenSyms.add(k);
    parts.push(`${k}=${(params[k] ?? 0).toFixed(4)}`);
  }

  if (expr.leadingOps && expr.leadingOps.length > 0) {
    const rangeSyms = extractLeadingOpsRangeSymbols(
      expr.leadingOps,
      compiled.resolvedDefinitions
    );
    for (let i = 0; i < rangeSyms.length; i++) {
      const k = rangeSyms[i];
      if (seenSyms.has(k)) continue;
      seenSyms.add(k);
      parts.push(`op:${k}=${(params[k] ?? 0).toFixed(4)}`);
    }
  }

  return parts.join('|');
}

/**
 * Chains adjacent marching-squares contour segments into continuous polylines so
 * dashed strict-inequality boundaries (`<`, `>`) have crisp uniform dash spacing
 * and solid contours benefit from smooth rounded joins.
 */
function chainSegmentsToPolylines(segments: Float64Array): Float64Array[] {
  const segCount = Math.floor(segments.length / 4);
  if (segCount === 0) return [];

  const ptKey = (x: number, y: number): string =>
    `${Math.round(x * 1e6)},${Math.round(y * 1e6)}`;

  const adj = new Map<string, number[]>();
  const addAdj = (key: string, segIdx: number) => {
    const list = adj.get(key);
    if (list) list.push(segIdx);
    else adj.set(key, [segIdx]);
  };

  for (let s = 0; s < segCount; s++) {
    const base = s * 4;
    addAdj(ptKey(segments[base], segments[base + 1]), s);
    addAdj(ptKey(segments[base + 2], segments[base + 3]), s);
  }

  const used = new Uint8Array(segCount);
  const polylines: Float64Array[] = [];

  const nextStep = (
    curX: number,
    curY: number
  ): { x: number; y: number } | null => {
    const k = ptKey(curX, curY);
    const list = adj.get(k);
    if (!list) return null;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (used[s]) continue;
      used[s] = 1;
      const base = s * 4;
      const ax = segments[base];
      const ay = segments[base + 1];
      const bx = segments[base + 2];
      const by = segments[base + 3];
      if (ptKey(ax, ay) === k) {
        return { x: bx, y: by };
      }
      return { x: ax, y: ay };
    }
    return null;
  };

  for (let s = 0; s < segCount; s++) {
    if (used[s]) continue;
    used[s] = 1;

    const base = s * 4;
    const x0 = segments[base];
    const y0 = segments[base + 1];
    const x1 = segments[base + 2];
    const y1 = segments[base + 3];

    // Extend forward from (x1, y1)
    const forward: number[] = [x0, y0, x1, y1];
    let tailX = x1;
    let tailY = y1;
    while (true) {
      const nxt = nextStep(tailX, tailY);
      if (!nxt) break;
      forward.push(nxt.x, nxt.y);
      tailX = nxt.x;
      tailY = nxt.y;
    }

    // Extend backward from (x0, y0)
    const backward: number[] = [];
    let headX = x0;
    let headY = y0;
    while (true) {
      const prv = nextStep(headX, headY);
      if (!prv) break;
      backward.push(prv.x, prv.y);
      headX = prv.x;
      headY = prv.y;
    }

    if (backward.length === 0) {
      polylines.push(Float64Array.from(forward));
    } else {
      const merged = new Float64Array(backward.length + forward.length);
      let outIdx = 0;
      for (let i = backward.length - 2; i >= 0; i -= 2) {
        merged[outIdx++] = backward[i];
        merged[outIdx++] = backward[i + 1];
      }
      for (let i = 0; i < forward.length; i++) {
        merged[outIdx++] = forward[i];
      }
      polylines.push(merged);
    }
  }

  return polylines;
}

function sampleSingleGraphBranch(
  expr: GraphExpression,
  compiled: CompiledGraphExpr,
  scope: Readonly<Record<string, number>>,
  localBounds: { minX: number; maxX: number; minY: number; maxY: number },
  samplesX: number,
  samplesY: number,
  impRes: number
): CachedGraphGeometryData | null {
  if (isCompiledGeometry(compiled) && compiled.evaluateError?.(scope)) {
    return null;
  }

  const isExplicit =
    compiled.kind === 'explicit-y' || compiled.kind === 'explicit-x';
  const isParametric = isCompiledParametric(compiled);
  const isPointList = isCompiledPointList(compiled);
  const isGeometry = isCompiledGeometry(compiled);
  const isPolyFamily =
    (isPointList && compiled.kind === 'polyline-family') ||
    (isGeometry && compiled.closedFamily);

  if (isExplicit) {
    const rowResolution = compiled.kind === 'explicit-x' ? samplesY : samplesX;
    return {
      explicit: sampleExplicitCurve(compiled, scope, localBounds, rowResolution),
    };
  }

  if (isParametric) {
    const stepsCheck = validateStepsInput(
      compiled.kind === 'polar' ? 'polar' : 'parametric',
      expr.steps
    );
    if (stepsCheck.error !== null) return null;
    const [tMinVal, tMaxVal] = compiled.evaluateRange(scope);
    if (!Number.isFinite(tMinVal) || !Number.isFinite(tMaxVal) || tMaxVal <= tMinVal) {
      return null;
    }
    const turns = Math.max(1, (tMaxVal - tMinVal) / (2 * Math.PI));
    const adaptive = Math.min(8000, Math.round(samplesX * Math.min(turns, 12)));
    const rowResolution = stepsCheck.resolved ?? adaptive;
    const parametric = sampleParametricCurve(
      compiled,
      scope,
      tMinVal,
      tMaxVal,
      localBounds,
      rowResolution
    );
    const out: CachedGraphGeometryData = { parametric };
    if (expr.steps !== undefined && expr.steps !== 'auto' && rowResolution <= 80) {
      const dots: number[] = [];
      const dt = (tMaxVal - tMinVal) / Math.max(rowResolution - 1, 1);
      for (let s = 0; s < rowResolution; s++) {
        const t = s === rowResolution - 1 ? tMaxVal : tMinVal + s * dt;
        const [px, py] = compiled.evaluatePoint(t, scope);
        if (Number.isFinite(px) && Number.isFinite(py)) dots.push(px, py);
      }
      out.sampleDots = Float64Array.from(dots);
    }
    return out;
  }

  if (isPointList) {
    let tMinVal = 0;
    let tMaxVal = Math.PI * 2;
    let familySteps = 24;
    if (compiled.kind === 'polyline-family') {
      const stepsCheck = validateStepsInput('polyline-family', expr.steps);
      if (stepsCheck.error !== null) return null;
      familySteps = stepsCheck.resolved ?? 24;
      if (typeof compiled.evaluateRange === 'function') {
        const [lo, hi] = compiled.evaluateRange(scope);
        if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return null;
        tMinVal = lo;
        tMaxVal = hi;
      }
    }
    const vertices: Float64Array[] = [];
    if (compiled.kind === 'polyline-family') {
      const dt = (tMaxVal - tMinVal) / Math.max(familySteps - 1, 1);
      for (let s = 0; s < familySteps; s++) {
        const t = s === familySteps - 1 ? tMaxVal : tMinVal + s * dt;
        const verts = compiled.evaluateVertices(t, scope);
        if (verts.some((v) => !Number.isFinite(v[0]) || !Number.isFinite(v[1]))) continue;
        vertices.push(flattenVertices(verts));
      }
    } else {
      vertices.push(flattenVertices(compiled.evaluateVertices(0, scope)));
    }
    return {
      points: { vertices, family: compiled.kind === 'polyline-family' },
    };
  }

  if (isGeometry) {
    let tMinVal = 0;
    let tMaxVal = Math.PI * 2;
    let familySteps = 24;
    if (isPolyFamily) {
      const stepsCheck = validateStepsInput('polyline-family', expr.steps);
      if (stepsCheck.error !== null) return null;
      familySteps = stepsCheck.resolved ?? 24;
      if (typeof compiled.evaluateRange === 'function') {
        const [lo, hi] = compiled.evaluateRange(scope);
        if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return null;
        tMinVal = lo;
        tMaxVal = hi;
      }
    }
    const outlines: Float64Array[] = [];
    const fills: Float64Array[][] = [];
    const steps = compiled.closedFamily ? familySteps : 1;
    const dt = compiled.closedFamily
      ? (tMaxVal - tMinVal) / Math.max(steps - 1, 1)
      : 0;
    for (let s = 0; s < steps; s++) {
      const t = compiled.closedFamily
        ? s === steps - 1
          ? tMaxVal
          : tMinVal + s * dt
        : 0;
      const outs = compiled.evaluateOutline(scope, t);
      for (let o = 0; o < outs.length; o++) {
        if (outs[o].some((v) => !Number.isFinite(v[0]) || !Number.isFinite(v[1]))) continue;
        outlines.push(flattenVertices(outs[o]));
      }
      if (compiled.filled) {
        const tris = compiled.evaluateFill(scope, t);
        for (let k = 0; k < tris.length; k++) {
          fills.push(tris[k].map((p) => Float64Array.from(p)));
        }
      }
    }
    return {
      geometry: {
        outlines,
        fills,
        filled: compiled.filled,
        outline: compiled.outline,
      },
    };
  }

  const implicit = sampleImplicitField(compiled, scope, localBounds, impRes);
  return {
    implicit,
    polylines: chainSegmentsToPolylines(implicit.segments),
  };
}

function drawSampledGraphGeometry(
  ctx: CanvasRenderingContext2D,
  compiled: CompiledGraphExpr,
  data: CachedGraphGeometryData,
  color: string,
  ox: number,
  oy: number,
  width: number,
  height: number,
  controlCenter: readonly [number, number],
  orthoScale: number,
  viewProj: Mat3RowMajor,
  isDark: boolean,
  maxJumpPx: number,
  maxTriEdgePx: number
): void {
  const isExplicit =
    compiled.kind === 'explicit-y' || compiled.kind === 'explicit-x';
  const isParametric = isCompiledParametric(compiled);
  const isPointList = isCompiledPointList(compiled);
  const isGeometry = isCompiledGeometry(compiled);

  if (isPointList && data.points) {
    const family = data.points.family;
    const n = data.points.vertices.length;
    const alpha = family ? familyAlpha(n) : 1;
    for (let v = 0; v < data.points.vertices.length; v++) {
      const strip = data.points.vertices[v];
      if (compiled.kind === 'point') {
        if (strip.length < 2) continue;
        const pt = controlToScreenProjected(
          strip[0] + ox,
          strip[1] + oy,
          width,
          height,
          controlCenter,
          orthoScale,
          viewProj
        );
        if (!pt) continue;
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 4, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = isDark ? 'rgba(248, 250, 252, 0.92)' : 'rgba(255, 255, 255, 0.95)';
        ctx.stroke();
        continue;
      }

      ctx.beginPath();
      let started = false;
      let prevX = 0;
      let prevY = 0;
      let hasSegment = false;
      for (let p = 0; p < strip.length; p += 2) {
        const pt = controlToScreenProjected(
          strip[p] + ox,
          strip[p + 1] + oy,
          width,
          height,
          controlCenter,
          orthoScale,
          viewProj
        );
        if (!pt) {
          started = false;
          continue;
        }
        if (started && Math.hypot(pt[0] - prevX, pt[1] - prevY) > maxJumpPx) {
          started = false;
        }
        if (!started) {
          ctx.moveTo(pt[0], pt[1]);
          started = true;
        } else {
          ctx.lineTo(pt[0], pt[1]);
          hasSegment = true;
        }
        prevX = pt[0];
        prevY = pt[1];
      }
      if (hasSegment) {
        ctx.globalAlpha = alpha;
        if (!family) {
          ctx.strokeStyle = isDark ? 'rgba(2, 6, 23, 0.58)' : 'rgba(255, 255, 255, 0.72)';
          ctx.lineWidth = 3.8;
          ctx.stroke();
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = family ? 1.6 : 2.1;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (!family) {
        for (let p = 0; p < strip.length; p += 2) {
          const pt = controlToScreenProjected(
            strip[p] + ox,
            strip[p + 1] + oy,
            width,
            height,
            controlCenter,
            orthoScale,
            viewProj
          );
          if (!pt) continue;
          ctx.beginPath();
          ctx.arc(pt[0], pt[1], 2.5, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
        }
      }
    }
    return;
  }

  if (isGeometry && data.geometry) {
    const geom = data.geometry;
    if (geom.filled && geom.fills.length > 0) {
      ctx.beginPath();
      let hasTri = false;
      for (let k = 0; k < geom.fills.length; k++) {
        const tri = geom.fills[k];
        if (tri.length < 3) continue;
        const p0 = controlToScreenProjected(tri[0][0] + ox, tri[0][1] + oy, width, height, controlCenter, orthoScale, viewProj);
        const p1 = controlToScreenProjected(tri[1][0] + ox, tri[1][1] + oy, width, height, controlCenter, orthoScale, viewProj);
        const p2 = controlToScreenProjected(tri[2][0] + ox, tri[2][1] + oy, width, height, controlCenter, orthoScale, viewProj);
        if (!p0 || !p1 || !p2) continue;
        if (
          Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > maxTriEdgePx ||
          Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) > maxTriEdgePx ||
          Math.hypot(p0[0] - p2[0], p0[1] - p2[1]) > maxTriEdgePx
        ) {
          continue;
        }
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.lineTo(p2[0], p2[1]);
        ctx.closePath();
        hasTri = true;
      }
      if (hasTri) {
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.18;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    if (geom.outline) {
      const family = compiled.closedFamily;
      const alpha = family ? familyAlpha(geom.outlines.length) : 1;
      ctx.beginPath();
      let hasContour = false;
      for (let pIdx = 0; pIdx < geom.outlines.length; pIdx++) {
        const poly = geom.outlines[pIdx];
        let started = false;
        let prevX = 0;
        let prevY = 0;
        for (let p = 0; p < poly.length; p += 2) {
          const pt = controlToScreenProjected(
            poly[p] + ox,
            poly[p + 1] + oy,
            width,
            height,
            controlCenter,
            orthoScale,
            viewProj
          );
          if (!pt) {
            started = false;
            continue;
          }
          if (started && Math.hypot(pt[0] - prevX, pt[1] - prevY) > maxJumpPx) {
            started = false;
          }
          if (!started) {
            ctx.moveTo(pt[0], pt[1]);
            started = true;
          } else {
            ctx.lineTo(pt[0], pt[1]);
            hasContour = true;
          }
          prevX = pt[0];
          prevY = pt[1];
        }
      }
      if (hasContour) {
        ctx.globalAlpha = alpha;
        if (!family) {
          ctx.strokeStyle = isDark ? 'rgba(2, 6, 23, 0.58)' : 'rgba(255, 255, 255, 0.72)';
          ctx.lineWidth = 3.8;
          ctx.stroke();
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = family ? 1.6 : 2.1;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    return;
  }

  if (isExplicit || isParametric) {
    const sampled = isExplicit ? data.explicit : data.parametric;
    if (!sampled || sampled.strips.length === 0) return;

    ctx.beginPath();
    let hasSegment = false;

    for (let sIdx = 0; sIdx < sampled.strips.length; sIdx++) {
      const strip = sampled.strips[sIdx];
      let started = false;
      let prevX = 0;
      let prevY = 0;

      for (let p = 0; p < strip.length; p += 2) {
        const pt = controlToScreenProjected(
          strip[p] + ox,
          strip[p + 1] + oy,
          width,
          height,
          controlCenter,
          orthoScale,
          viewProj
        );
        if (!pt) {
          started = false;
          continue;
        }
        if (started && Math.hypot(pt[0] - prevX, pt[1] - prevY) > maxJumpPx) {
          started = false;
        }
        if (!started) {
          ctx.moveTo(pt[0], pt[1]);
          started = true;
        } else {
          ctx.lineTo(pt[0], pt[1]);
          hasSegment = true;
        }
        prevX = pt[0];
        prevY = pt[1];
      }
    }

    if (!hasSegment) return;

    ctx.setLineDash([]);
    ctx.strokeStyle = isDark ? 'rgba(2, 6, 23, 0.58)' : 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 3.8;
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 2.1;
    ctx.stroke();

    if (data.sampleDots && data.sampleDots.length >= 2) {
      for (let p = 0; p < data.sampleDots.length; p += 2) {
        const pt = controlToScreenProjected(
          data.sampleDots[p] + ox,
          data.sampleDots[p + 1] + oy,
          width,
          height,
          controlCenter,
          orthoScale,
          viewProj
        );
        if (!pt) continue;
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 2.5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
    }
    return;
  }

  // Implicit equation or 2D inequality: draw translucent fill first, then contour boundary
  const implicit = data.implicit;
  if (!implicit) return;

  if (implicit.fill.length >= 6) {
    const fill = implicit.fill;
    ctx.beginPath();
    let hasTri = false;

    for (let k = 0; k < fill.length; k += 6) {
      const p0 = controlToScreenProjected(
        fill[k] + ox,
        fill[k + 1] + oy,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj
      );
      const p1 = controlToScreenProjected(
        fill[k + 2] + ox,
        fill[k + 3] + oy,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj
      );
      const p2 = controlToScreenProjected(
        fill[k + 4] + ox,
        fill[k + 5] + oy,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj
      );
      if (!p0 || !p1 || !p2) continue;

      if (
        Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > maxTriEdgePx ||
        Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) > maxTriEdgePx ||
        Math.hypot(p0[0] - p2[0], p0[1] - p2[1]) > maxTriEdgePx
      ) {
        continue;
      }

      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.closePath();
      hasTri = true;
    }

    if (hasTri) {
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.18;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  const polylines = data.polylines;
  if (polylines && polylines.length > 0) {
    ctx.beginPath();
    let hasContour = false;

    for (let pIdx = 0; pIdx < polylines.length; pIdx++) {
      const poly = polylines[pIdx];
      let started = false;
      let prevX = 0;
      let prevY = 0;

      for (let p = 0; p < poly.length; p += 2) {
        const pt = controlToScreenProjected(
          poly[p] + ox,
          poly[p + 1] + oy,
          width,
          height,
          controlCenter,
          orthoScale,
          viewProj
        );
        if (!pt) {
          started = false;
          continue;
        }
        if (started && Math.hypot(pt[0] - prevX, pt[1] - prevY) > maxJumpPx) {
          started = false;
        }
        if (!started) {
          ctx.moveTo(pt[0], pt[1]);
          started = true;
        } else {
          ctx.lineTo(pt[0], pt[1]);
          hasContour = true;
        }
        prevX = pt[0];
        prevY = pt[1];
      }
    }

    if (hasContour) {
      ctx.setLineDash(implicit.dashed ? [7, 5] : []);
      ctx.strokeStyle = isDark ? 'rgba(2, 6, 23, 0.58)' : 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 3.8;
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = 2.1;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

export interface DrawPleccativeOverlayOptions {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  controlCenter: readonly [number, number];
  orthoScale: number;
  viewProj: Mat3RowMajor;
  viewProjInv: Mat3RowMajor;
  gridDensity: number;
  pleccativeView: PleccativeViewConfig;
  expressions: readonly GraphExpression[];
  compiledMap: ReadonlyMap<string, CompiledGraphExpr>;
  isDark: boolean;
}

/**
 * Clips the infinite line `nx * x + ny * y = c` against the axis-aligned bounds box.
 * Returns the clipped endpoints `[x0, y0, x1, y1]` or `null` if outside.
 */
function clipLineToBounds(
  nx: number,
  ny: number,
  c: number,
  bounds: { minX: number; maxX: number; minY: number; maxY: number }
): [number, number, number, number] | null {
  // Direction along the line is d = (-ny, nx); base point on line is p0 = (nx*c, ny*c)
  const dx = -ny;
  const dy = nx;
  const x0 = nx * c;
  const y0 = ny * c;

  let tMin = -Infinity;
  let tMax = Infinity;

  const clipAxis = (p: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-12) {
      return p >= lo && p <= hi;
    }
    let t1 = (lo - p) / d;
    let t2 = (hi - p) / d;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    return tMin <= tMax;
  };

  if (!clipAxis(x0, dx, bounds.minX, bounds.maxX)) return null;
  if (!clipAxis(y0, dy, bounds.minY, bounds.maxY)) return null;
  if (!Number.isFinite(tMin) || !Number.isFinite(tMax) || tMax - tMin <= 1e-9) return null;

  return [x0 + dx * tMin, y0 + dy * tMin, x0 + dx * tMax, y0 + dy * tMax];
}

function strokeProjectedWorldSegment(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  height: number,
  controlCenter: readonly [number, number],
  orthoScale: number,
  viewProj: Mat3RowMajor,
  isAffine: boolean
): void {
  const steps = isAffine ? 1 : 24;
  let started = false;
  let prevX = 0;
  let prevY = 0;
  const maxJumpPx = Math.max(width, height) * 0.9;

  for (let s = 0; s <= steps; s++) {
    const u = s / steps;
    const wx = x0 + (x1 - x0) * u;
    const wy = y0 + (y1 - y0) * u;
    const pt = controlToScreenProjected(
      wx,
      wy,
      width,
      height,
      controlCenter,
      orthoScale,
      viewProj
    );
    if (!pt) {
      started = false;
      continue;
    }
    if (started && Math.hypot(pt[0] - prevX, pt[1] - prevY) > maxJumpPx) {
      started = false;
    }
    if (!started) {
      ctx.moveTo(pt[0], pt[1]);
      started = true;
    } else {
      ctx.lineTo(pt[0], pt[1]);
    }
    prevX = pt[0];
    prevY = pt[1];
  }
}

/**
 * Renders the Pleccative cube-root dual algebra (`u³ + 1 = ε`) 2D overlay pass:
 *  1. Optional triangular Eisenstein lattice ℤ[ω] clipped to visible bounds
 *  2. Optional 6-ray star at k·60° (stronger 0°/120°/240° isometric cube axes,
 *     ring markers on the 60°/180°/300° cube roots of −1, and root labels)
 *  3. Dual tangent ticks (length `dualScale * |w|`) for visible folded constant rows
 *
 * Runs strictly when `pleccativeView.enabled` is true; zero overhead when off.
 */
export function drawPleccativeOverlay(opts: DrawPleccativeOverlayOptions): void {
  const {
    ctx,
    width,
    height,
    controlCenter,
    orthoScale,
    viewProj,
    viewProjInv,
    gridDensity,
    pleccativeView,
    expressions,
    compiledMap,
    isDark,
  } = opts;

  if (!pleccativeView.enabled || width <= 0 || height <= 0) return;

  const bounds = estimateVisibleControlBounds(
    width,
    height,
    controlCenter,
    orthoScale,
    viewProjInv
  );
  const isAffine =
    Math.abs(viewProj[6]) < 1e-9 && Math.abs(viewProj[7]) < 1e-9;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Optional triangular Eisenstein lattice ℤ[ω]
  if (pleccativeView.showLattice) {
    let step = 1 / Math.max(0.25, Number.isFinite(gridDensity) ? gridDensity : 1);
    const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
    // Keep line density responsive when zoomed far out
    while (span / Math.max(step * SQRT3_2, 1e-6) > 110) {
      step *= 2;
    }
    const spacing = step * SQRT3_2;

    const normals: readonly [number, number][] = [
      [0, 1],
      [-SQRT3_2, 0.5],
      [SQRT3_2, 0.5],
    ];
    const corners: readonly [number, number][] = [
      [bounds.minX, bounds.minY],
      [bounds.maxX, bounds.minY],
      [bounds.minX, bounds.maxY],
      [bounds.maxX, bounds.maxY],
    ];

    ctx.beginPath();
    for (let f = 0; f < normals.length; f++) {
      const [nx, ny] = normals[f];
      let cMin = Infinity;
      let cMax = -Infinity;
      for (let ci = 0; ci < 4; ci++) {
        const proj = nx * corners[ci][0] + ny * corners[ci][1];
        if (proj < cMin) cMin = proj;
        if (proj > cMax) cMax = proj;
      }
      const kLo = Math.floor(cMin / spacing);
      const kHi = Math.ceil(cMax / spacing);
      for (let k = kLo; k <= kHi; k++) {
        const seg = clipLineToBounds(nx, ny, k * spacing, bounds);
        if (!seg) continue;
        strokeProjectedWorldSegment(
          ctx,
          seg[0],
          seg[1],
          seg[2],
          seg[3],
          width,
          height,
          controlCenter,
          orthoScale,
          viewProj,
          isAffine
        );
      }
    }
    ctx.strokeStyle = isDark
      ? 'rgba(148, 163, 184, 0.16)'
      : 'rgba(51, 65, 85, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // 2. Optional 6-ray star (k·60°) + cube-root markers & labels
  if (pleccativeView.showStar) {
    const cornerDist = Math.max(
      Math.hypot(bounds.minX, bounds.minY),
      Math.hypot(bounds.maxX, bounds.minY),
      Math.hypot(bounds.minX, bounds.maxY),
      Math.hypot(bounds.maxX, bounds.maxY),
      2
    );
    const rayLen = cornerDist * 1.15;

    // 2a. u³ = -1 rays (60°, 180°, 300°) — softer dashed rays
    ctx.beginPath();
    for (let i = 0; i < PLECCATIVE_ROOTS.length; i++) {
      const root = PLECCATIVE_ROOTS[i];
      if (root.cubeRootOf !== -1) continue;
      strokeProjectedWorldSegment(
        ctx,
        0,
        0,
        root.x * rayLen,
        root.y * rayLen,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj,
        isAffine
      );
    }
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = isDark
      ? 'rgba(251, 191, 36, 0.42)'
      : 'rgba(180, 83, 9, 0.45)';
    ctx.lineWidth = 1.15;
    ctx.stroke();
    ctx.setLineDash([]);

    // 2b. u³ = 1 rays (0°, 120°, 240°) — stronger isometric cube axes
    ctx.beginPath();
    for (let i = 0; i < PLECCATIVE_ROOTS.length; i++) {
      const root = PLECCATIVE_ROOTS[i];
      if (root.cubeRootOf !== 1) continue;
      strokeProjectedWorldSegment(
        ctx,
        0,
        0,
        root.x * rayLen,
        root.y * rayLen,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj,
        isAffine
      );
    }
    ctx.strokeStyle = isDark
      ? 'rgba(56, 189, 248, 0.58)'
      : 'rgba(2, 132, 199, 0.62)';
    ctx.lineWidth = 1.75;
    ctx.stroke();

    // 2c. Ring markers on the three u³ = -1 roots + crisp labels for all 6 roots
    const originPx = controlToScreenProjected(
      0,
      0,
      width,
      height,
      controlCenter,
      orthoScale,
      viewProj
    );
    ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < PLECCATIVE_ROOTS.length; i++) {
      const root = PLECCATIVE_ROOTS[i];
      const rootPx = controlToScreenProjected(
        root.x,
        root.y,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj
      );
      if (!rootPx) continue;
      const [rx, ry] = rootPx;

      if (root.cubeRootOf === -1) {
        ctx.beginPath();
        ctx.arc(rx, ry, 5.5, 0, Math.PI * 2);
        ctx.strokeStyle = isDark
          ? 'rgba(2, 6, 23, 0.8)'
          : 'rgba(255, 255, 255, 0.88)';
        ctx.lineWidth = 3.2;
        ctx.stroke();

        ctx.strokeStyle = isDark ? '#fbbf24' : '#b45309';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(rx, ry, 2.75, 0, Math.PI * 2);
        ctx.fillStyle = isDark ? '#38bdf8' : '#0284c7';
        ctx.fill();
      }

      // Offset label slightly outward along the screen-space ray direction
      let ux = root.x;
      let uy = -root.y;
      if (originPx) {
        const dx = rx - originPx[0];
        const dy = ry - originPx[1];
        const len = Math.hypot(dx, dy);
        if (len > 1e-3) {
          ux = dx / len;
          uy = dy / len;
        }
      }
      const lx = rx + ux * 15;
      const ly = ry + uy * 15;
      if (lx >= -30 && lx <= width + 30 && ly >= -20 && ly <= height + 20) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = isDark
          ? 'rgba(2, 6, 23, 0.82)'
          : 'rgba(255, 255, 255, 0.9)';
        ctx.strokeText(root.label, lx, ly);
        ctx.fillStyle =
          root.cubeRootOf === 1
            ? isDark
              ? '#7dd3fc'
              : '#0369a1'
            : isDark
              ? '#fcd34d'
              : '#92400e';
        ctx.fillText(root.label, lx, ly);
      }
    }
  }

  // 3. Dual part w as tangent arrow ticks on visible folded constant rows
  const dualScale = Number.isFinite(pleccativeView.dualScale)
    ? pleccativeView.dualScale
    : 1;
  if (Math.abs(dualScale) > 1e-9) {
    for (let i = 0; i < expressions.length; i++) {
      const expr = expressions[i];
      if (!expr.visible) continue;
      const compiled = compiledMap.get(expr.id);
      if (!compiled || compiled.error !== null || !compiled.pleccativeDual) {
        continue;
      }
      const d = compiled.pleccativeDual;
      if (Math.hypot(d.wr, d.wi) <= 1e-9) continue;

      const ox = expr.origin?.[0] ?? 0;
      const oy = expr.origin?.[1] ?? 0;
      const bx = ox + d.zr;
      const by = oy + d.zi;
      const tx = bx + dualScale * d.wr;
      const ty = by + dualScale * d.wi;

      const p0 = controlToScreenProjected(
        bx,
        by,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj
      );
      const p1 = controlToScreenProjected(
        tx,
        ty,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj
      );
      if (!p0 || !p1) continue;

      const dx = p1[0] - p0[0];
      const dy = p1[1] - p0[1];
      const pxLen = Math.hypot(dx, dy);
      if (pxLen < 1.5) continue;

      const ux = dx / pxLen;
      const uy = dy / pxLen;
      const headLen = Math.min(9, Math.max(5.5, pxLen * 0.34));
      const headHalfW = headLen * 0.48;
      const shaftEndX = p1[0] - ux * (headLen * 0.72);
      const shaftEndY = p1[1] - uy * (headLen * 0.72);

      // Contrast halo + shaft
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(shaftEndX, shaftEndY);
      ctx.strokeStyle = isDark
        ? 'rgba(2, 6, 23, 0.7)'
        : 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.strokeStyle = expr.color;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Arrowhead triangle
      const leftX = p1[0] - ux * headLen - uy * headHalfW;
      const leftY = p1[1] - uy * headLen + ux * headHalfW;
      const rightX = p1[0] - ux * headLen + uy * headHalfW;
      const rightY = p1[1] - uy * headLen - ux * headHalfW;

      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(leftX, leftY);
      ctx.lineTo(rightX, rightY);
      ctx.closePath();
      ctx.fillStyle = expr.color;
      ctx.fill();
    }
  }

  ctx.restore();
}

/**
 * Samples visible explicit curves (`y = f(x)`, bare `f(x)`, `x = g(y)`),
 * implicit equations (`F(x, y) = 0`), and 2D inequalities (`<`, `<=`, `>`, `>=`)
 * over the visible control bounds with per-row caching, and renders fills (0.18 alpha)
 * followed by solid or dashed contours projected through the active 3×3 View Projection.
 */
export function renderGraphExpressionsOverlay(opts: RenderGraphExpressionsOptions): void {
  const {
    ctx,
    width,
    height,
    controlCenter,
    orthoScale,
    viewProj,
    viewProjInv,
    expressions,
    compiledMap,
    params,
    selectedGraphId = null,
    hoveredGraphId = null,
    hoveredKeyPoint = null,
    isDark,
    implicitResolution = 120,
    interactive = false,
    cache,
  } = opts;

  if (expressions.length === 0 || width <= 0 || height <= 0) return;

  const hasVisible = expressions.some((e) => e.visible);
  if (!hasVisible) return;

  const bounds = estimateVisibleControlBounds(
    width,
    height,
    controlCenter,
    orthoScale,
    viewProjInv
  );

  const samplesX = Math.max(64, Math.min(2400, Math.round(width / 2)));
  const samplesY = Math.max(64, Math.min(2400, Math.round(height / 2)));
  const impRes = Math.max(16, Math.min(240, Math.round(implicitResolution)));
  const maxJumpPx = Math.max(width, height) * 0.75;
  const maxTriEdgePx = Math.max(width, height) * 1.5;

  // Prune stale cache entries for deleted rows
  if (cache.graphEntriesById.size > expressions.length) {
    const activeIds = new Set<string>();
    for (let i = 0; i < expressions.length; i++) {
      activeIds.add(expressions[i].id);
    }
    for (const id of cache.graphEntriesById.keys()) {
      if (!activeIds.has(id)) {
        cache.graphEntriesById.delete(id);
      }
    }
  }

  // Fingerprint active definition rows (including hidden ones, since hidden definitions stay active)
  const defParts: string[] = [];
  for (let i = 0; i < expressions.length; i++) {
    const e = expressions[i];
    const c = compiledMap.get(e.id);
    if (c && c.kind === 'definition') {
      defParts.push(`${e.id}:${e.source}`);
    }
  }
  const definitionsFingerprint = defParts.join(';');

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < expressions.length; i++) {
    const expr = expressions[i];
    if (!expr.visible) continue;
    const compiled = compiledMap.get(expr.id);
    if (
      !compiled ||
      compiled.error !== null ||
      compiled.kind === null ||
      compiled.kind === 'definition'
    ) {
      continue;
    }

    const ox = expr.origin?.[0] ?? 0;
    const oy = expr.origin?.[1] ?? 0;
    const localBounds = {
      minX: bounds.minX - ox,
      maxX: bounds.maxX - ox,
      minY: bounds.minY - oy,
      maxY: bounds.maxY - oy,
    };

    const hasLeadingOps = Boolean(expr.leadingOps && expr.leadingOps.length > 0);
    const isExplicit =
      compiled.kind === 'explicit-y' || compiled.kind === 'explicit-x';
    const isParametric = isCompiledParametric(compiled);
    const isPointList = isCompiledPointList(compiled);
    const isGeometry = isCompiledGeometry(compiled);
    const isPolyFamily =
      (isPointList && compiled.kind === 'polyline-family') ||
      (isGeometry && compiled.closedFamily);

    // Leading-operator path (e.g. Indexed Union ⋃)
    if (hasLeadingOps) {
      let familySteps: number | undefined;
      if (isPolyFamily) {
        const stepsCheck = validateStepsInput('polyline-family', expr.steps);
        if (stepsCheck.error !== null) continue;
        familySteps = stepsCheck.resolved ?? 24;
      }
      const rowResolution = isExplicit
        ? compiled.kind === 'explicit-x'
          ? samplesY
          : samplesX
        : isParametric
          ? (resolveSteps(compiled.kind === 'polar' ? 'polar' : 'parametric', expr.steps) ??
            samplesX)
          : isPolyFamily
            ? (familySteps ?? 24)
            : isPointList || isGeometry
              ? 1
              : impRes;

      const rowKey = buildGraphRowCacheKey(
        expr,
        compiled,
        params,
        bounds,
        rowResolution,
        definitionsFingerprint
      );

      let entry = cache.graphEntriesById.get(expr.id);
      if (!entry || entry.key !== rowKey) {
        const plotSet = evaluateLeadingChain(
          expr.leadingOps,
          leafPlotSet(compiled, params),
          {
            params,
            isImplicit:
              compiled.kind === 'implicit' || compiled.kind === 'inequality',
            familySteps,
            resolvedDefs: compiled.resolvedDefinitions,
          }
        );
        const sampledBranches: CachedGraphBranch[] = [];
        if (plotSet.error === null && plotSet.branches.length > 0) {
          const branchImpRes =
            plotSet.branches.length > 20
              ? Math.max(48, Math.round(impRes * 0.6))
              : plotSet.branches.length > 8
                ? Math.max(64, Math.round(impRes * 0.78))
                : impRes;

          for (let b = 0; b < plotSet.branches.length; b++) {
            const br = plotSet.branches[b];
            const geomData = sampleSingleGraphBranch(
              expr,
              br.expr,
              br.scope,
              localBounds,
              samplesX,
              samplesY,
              branchImpRes
            );
            if (!geomData) continue;
            sampledBranches.push({
              ...geomData,
              colorT: br.colorT,
              label: br.label,
            });
          }
        }
        entry = { key: rowKey, branches: sampledBranches };
        cache.graphEntriesById.set(expr.id, entry);
      }

      const unionOp = expr.leadingOps?.find(
        (op): op is UnionLeadingOperator => op.kind === 'union'
      );
      const branches = entry.branches ?? [];
      for (let b = 0; b < branches.length; b++) {
        const br = branches[b];
        const branchColor = resolveBranchColor(expr.color, unionOp?.endColor, br.colorT);
        drawSampledGraphGeometry(
          ctx,
          compiled,
          br,
          branchColor,
          ox,
          oy,
          width,
          height,
          controlCenter,
          orthoScale,
          viewProj,
          isDark,
          maxJumpPx,
          maxTriEdgePx
        );
      }
      continue;
    }

    // Fast path for plain rows (no leading operators)
    if (isCompiledGeometry(compiled) && compiled.evaluateError?.(params)) {
      continue;
    }

    let rowResolution: number;
    if (isExplicit) {
      rowResolution = compiled.kind === 'explicit-x' ? samplesY : samplesX;
    } else if (isParametric) {
      const stepsCheck = validateStepsInput(
        compiled.kind === 'polar' ? 'polar' : 'parametric',
        expr.steps
      );
      if (stepsCheck.error !== null) continue;
      const [lo, hi] = compiled.evaluateRange(params);
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) {
        continue;
      }
      const turns = Math.max(1, (hi - lo) / (2 * Math.PI));
      const adaptive = Math.min(8000, Math.round(samplesX * Math.min(turns, 12)));
      rowResolution = stepsCheck.resolved ?? adaptive;
    } else if (isPolyFamily) {
      const stepsCheck = validateStepsInput('polyline-family', expr.steps);
      if (stepsCheck.error !== null) continue;
      rowResolution = stepsCheck.resolved ?? 24;
    } else if (isPointList || isGeometry) {
      rowResolution = 1;
    } else {
      rowResolution = impRes;
    }

    const rowKey = buildGraphRowCacheKey(
      expr,
      compiled,
      params,
      bounds,
      rowResolution,
      definitionsFingerprint
    );

    let entry = cache.graphEntriesById.get(expr.id);
    if (!entry || entry.key !== rowKey) {
      const sampled = sampleSingleGraphBranch(
        expr,
        compiled,
        params,
        localBounds,
        samplesX,
        samplesY,
        rowResolution
      );
      if (!sampled) continue;
      entry = { key: rowKey, ...sampled };
      cache.graphEntriesById.set(expr.id, entry);
    }

    drawSampledGraphGeometry(
      ctx,
      compiled,
      entry,
      expr.color,
      ox,
      oy,
      width,
      height,
      controlCenter,
      orthoScale,
      viewProj,
      isDark,
      maxJumpPx,
      maxTriEdgePx
    );
  }

  const keyRows = [];
  const sourcesById = new Map<string, string>();
  const keyPointColorById = new Map<string, string>();
  const keyPointEnabledById = new Map<string, boolean>();
  for (let i = 0; i < expressions.length; i++) {
    const expr = expressions[i];
    if (!expr.visible) continue;
    const compiled = compiledMap.get(expr.id);
    if (!compiled || compiled.error !== null || compiled.kind === null || compiled.kind === 'definition') {
      continue;
    }
    const entry = cache.graphEntriesById.get(expr.id);
    if (expr.leadingOps && expr.leadingOps.length > 0) {
      const branches = entry?.branches ?? [];
      if (branches.length === 0 || branches.length > MAX_UNION_KEYPOINT_BRANCHES) {
        continue;
      }
      const unionOp = expr.leadingOps.find(
        (op): op is UnionLeadingOperator => op.kind === 'union'
      );
      const plotSet = evaluateLeadingChain(
        expr.leadingOps,
        leafPlotSet(compiled, params),
        {
          params,
          isImplicit: compiled.kind === 'implicit' || compiled.kind === 'inequality',
          resolvedDefs: compiled.resolvedDefinitions,
        }
      );
      for (let b = 0; b < branches.length; b++) {
        const br = branches[b];
        const branchScope = plotSet.branches[b]?.scope;
        const brId = `${expr.id}::b${b}`;
        sourcesById.set(brId, br.label ? `${expr.source} [${br.label}]` : expr.source);
        keyPointColorById.set(
          brId,
          resolveBranchColor(expr.color, unionOp?.endColor, br.colorT)
        );
        keyPointEnabledById.set(brId, expr.showKeyPoints !== false);
        const scopedCompiled: CompiledGraphExpr = branchScope
          ? {
              ...compiled,
              evaluate: (vars) => compiled.evaluate({ ...branchScope, ...vars }),
              evaluateSlope: compiled.evaluateSlope
                ? (vars) => compiled.evaluateSlope!({ ...branchScope, ...vars })
                : undefined,
            }
          : compiled;
        keyRows.push({
          id: brId,
          expr: scopedCompiled,
          origin: expr.origin,
          showKeyPoints: expr.showKeyPoints,
          sampled: br.explicit
            ? { strips: br.explicit.strips }
            : br.parametric
              ? { strips: br.parametric.strips }
              : br.polylines
                ? { polylines: br.polylines }
                : br.points
                  ? { strips: br.points.vertices }
                  : br.geometry
                    ? { polylines: br.geometry.outlines }
                    : undefined,
        });
      }
      continue;
    }

    sourcesById.set(expr.id, expr.source);
    keyPointColorById.set(expr.id, expr.color);
    keyPointEnabledById.set(expr.id, expr.showKeyPoints !== false);
    keyRows.push({
      id: expr.id,
      expr: compiled,
      origin: expr.origin,
      showKeyPoints: expr.showKeyPoints,
      sampled: entry?.explicit
        ? { strips: entry.explicit.strips }
        : entry?.parametric
          ? { strips: entry.parametric.strips }
          : entry?.polylines
            ? { polylines: entry.polylines }
            : entry?.points
              ? { strips: entry.points.vertices }
              : entry?.geometry
                ? { polylines: entry.geometry.outlines }
                : undefined,
    });
  }
  const paramKey = Object.keys(params)
    .sort()
    .map((name) => `${name}=${params[name]}`)
    .join(',');
  const keyCacheKey = [
    definitionsFingerprint,
    bounds.minX.toFixed(4),
    bounds.maxX.toFixed(4),
    bounds.minY.toFixed(4),
    bounds.maxY.toFixed(4),
    paramKey,
    expressions
      .map(
        (e) =>
          `${e.id}:${e.source}:${e.origin?.[0] ?? 0}:${e.origin?.[1] ?? 0}:${e.showKeyPoints === false ? 0 : 1}:${e.tMin ?? ''}:${e.tMax ?? ''}:${e.steps ?? 'auto'}:${serializeLeadingOpsGeometryKey(e.leadingOps)}`
      )
      .join(';'),
    compiledMap.size,
  ].join('|');
  const now = Date.now();
  let keyPoints = cache.keyPoints?.points ?? [];
  if (
    !cache.keyPoints ||
    cache.keyPoints.key !== keyCacheKey ||
    (!interactive && now - cache.keyPoints.at > 0) ||
    now - cache.keyPoints.at > 100
  ) {
    if (!cache.keyPoints || cache.keyPoints.key !== keyCacheKey || now - (cache.keyPoints?.at ?? 0) >= 100 || !interactive) {
      keyPoints = findKeyPoints(keyRows, params, bounds);
      cache.keyPoints = { key: keyCacheKey, at: now, points: keyPoints };
    } else {
      keyPoints = cache.keyPoints.points;
    }
  }

  for (let i = 0; i < keyPoints.length; i++) {
    const kp = keyPoints[i];
    const dotColor = keyPointColorById.get(kp.rowIds[0]);
    if (!dotColor) continue;
    if (kp.rowIds.some((id) => keyPointEnabledById.get(id) === false)) {
      continue;
    }
    const pt = controlToScreenProjected(
      kp.x,
      kp.y,
      width,
      height,
      controlCenter,
      orthoScale,
      viewProj
    );
    if (!pt) continue;
    ctx.beginPath();
    ctx.arc(pt[0], pt[1], 3.5, 0, Math.PI * 2);
    ctx.fillStyle = dotColor;
    ctx.fill();
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = isDark ? 'rgba(248, 250, 252, 0.92)' : 'rgba(255, 255, 255, 0.95)';
    ctx.stroke();
  }

  if (hoveredKeyPoint) {
    const kp = hoveredKeyPoint;
    const pt = controlToScreenProjected(
      kp.x,
      kp.y,
      width,
      height,
      controlCenter,
      orthoScale,
      viewProj
    );
    if (pt) {
      const label = formatKeyPointLabel(kp, sourcesById);
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const metrics = ctx.measureText(label);
      const padX = 5;
      const tagW = metrics.width + padX * 2;
      const tagH = 16;
      ctx.fillStyle = isDark ? 'rgba(9, 13, 22, 0.84)' : 'rgba(248, 250, 252, 0.92)';
      ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.3)' : 'rgba(15, 23, 42, 0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(pt[0] + 8, pt[1] - 20, tagW, tagH, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isDark ? '#f1f5f9' : '#0f172a';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, pt[0] + 8 + padX, pt[1] - 20 + tagH * 0.5 + 0.5);
    }
  }

  // Pass 2: Draw draggable origin reticles on top of all curves so handles remain easy to grab
  for (let i = 0; i < expressions.length; i++) {
    const expr = expressions[i];
    if (!expr.visible) continue;
    const compiled = compiledMap.get(expr.id);
    const hasLeading = Boolean(expr.leadingOps && expr.leadingOps.length > 0);
    if (
      !compiled ||
      compiled.error !== null ||
      compiled.kind === null ||
      compiled.kind === 'definition' ||
      (!hasLeading && pointRowHasDraggableMarker(compiled))
    ) {
      continue;
    }
    drawOriginHandleForGraphExpression(
      ctx,
      expr,
      compiled.kind,
      expr.id === selectedGraphId,
      expr.id === hoveredGraphId,
      width,
      height,
      controlCenter,
      orthoScale,
      viewProj,
      isDark
    );
  }

  ctx.restore();
}

export function hitTestGraphKeyPoint(
  sx: number,
  sy: number,
  keyPoints: readonly KeyPoint[],
  width: number,
  height: number,
  controlCenter: readonly [number, number],
  orthoScale: number,
  viewProj: Mat3RowMajor,
  hitRadiusPx: number = 8
): KeyPoint | null {
  let best: KeyPoint | null = null;
  let bestDist = hitRadiusPx;
  for (let i = 0; i < keyPoints.length; i++) {
    const kp = keyPoints[i];
    const pt = controlToScreenProjected(
      kp.x,
      kp.y,
      width,
      height,
      controlCenter,
      orthoScale,
      viewProj
    );
    if (!pt) continue;
    const dist = Math.hypot(pt[0] - sx, pt[1] - sy);
    if (dist <= bestDist) {
      bestDist = dist;
      best = kp;
    }
  }
  return best;
}

export interface DraggablePointHit {
  expr: GraphExpression;
  tupleIndex: number;
  xTarget: DragTarget;
  yTarget: DragTarget;
  localX: number;
  localY: number;
}

export function hitTestGraphDraggablePoint(
  sx: number,
  sy: number,
  expressions: readonly GraphExpression[],
  compiledMap: ReadonlyMap<string, CompiledGraphExpr>,
  params: Readonly<Record<string, number>>,
  width: number,
  height: number,
  controlCenter: readonly [number, number],
  orthoScale: number,
  viewProj: Mat3RowMajor,
  hitRadiusPx: number = 10
): DraggablePointHit | null {
  for (let i = expressions.length - 1; i >= 0; i--) {
    const expr = expressions[i];
    if (!expr.visible) continue;
    if (expr.leadingOps && expr.leadingOps.length > 0) continue;
    const compiled = compiledMap.get(expr.id);
    if (!compiled || compiled.error !== null) continue;
    const targets =
      isCompiledPointList(compiled) && compiled.kind !== 'polyline-family'
        ? compiled.dragTargets
        : isCompiledGeometry(compiled) && !compiled.closedFamily
          ? compiled.dragTargets
          : null;
    if (!targets || targets.length === 0) continue;
    const verts = isCompiledPointList(compiled)
      ? compiled.evaluateVertices(0, params)
      : isCompiledGeometry(compiled)
        ? (compiled.evaluateOutline(params, 0)[0] ?? []).slice(0, -1)
        : [];
    const ox = expr.origin?.[0] ?? 0;
    const oy = expr.origin?.[1] ?? 0;
    for (let v = 0; v < verts.length; v++) {
      const xTarget = targets[v * 2];
      const yTarget = targets[v * 2 + 1];
      if (!xTarget || !yTarget) continue;
      if (xTarget.kind === 'fixed' && yTarget.kind === 'fixed') continue;
      if (!Number.isFinite(verts[v][0]) || !Number.isFinite(verts[v][1])) continue;
      const pt = controlToScreenProjected(
        verts[v][0] + ox,
        verts[v][1] + oy,
        width,
        height,
        controlCenter,
        orthoScale,
        viewProj
      );
      if (!pt) continue;
      if (Math.hypot(pt[0] - sx, pt[1] - sy) <= hitRadiusPx) {
        return {
          expr,
          tupleIndex: v,
          xTarget,
          yTarget,
          localX: verts[v][0],
          localY: verts[v][1],
        };
      }
    }
  }
  return null;
}

