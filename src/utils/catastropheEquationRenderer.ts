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

export interface EquationRenderCache {
  offscreen: HTMLCanvasElement | null;
  offscreenCtx: CanvasRenderingContext2D | null;
  contourCacheKey: string;
  contoursById: Map<string, EquationContoursResult>;
}

export function createEquationRenderCache(): EquationRenderCache {
  return {
    offscreen: null,
    offscreenCtx: null,
    contourCacheKey: '',
    contoursById: new Map(),
  };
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
