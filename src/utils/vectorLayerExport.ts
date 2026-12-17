/**
 * True vector (SVG) raw-layer exporter for both Catastrophe Lab (SDF + Metric)
 * and Wormhole Explorer (3D ray-traced curved sky grids, throat silhouettes,
 * 3D wireframe placement cages, and camera animation paths).
 *
 * Uses Marching Squares iso-contour extraction + polyline chaining over the
 * exact CPU Velocity-Verlet mirror of `wormholeShader.ts`, emitting clean
 * named `<g id="...">` SVG layers suitable for Illustrator, Figma, Inkscape,
 * and print/diagram workflows.
 */

import {
  DEFAULT_CALIBRATION_SPAN,
  WORLD_ANCHOR_MAX,
  WORLD_ANCHOR_MIN,
  formatAxisValue,
  simToReal,
  type ControlAxisDomains,
} from './catastropheDomain.ts';
import {
  ORTHO_START_Z,
  TAN_HALF_FOV,
  compileCpuMultiverse,
  traceCpuRay,
  type CatastropheMetricState,
} from './catastropheMetric.ts';
import {
  evalCatastropheField2D,
  type CatastropheParticle,
} from './catastropheParticles.ts';
import type { TargetVectorGrid } from './catastropheSolver.ts';
import {
  rgb01ToHex,
  type ResolvedPaletteTheme,
  type Rgb255,
} from './paletteTheme.ts';
import {
  buildMultiverseTimeline,
  sampleTimelinePathInUniverse,
  type CameraKeyframe,
  type InterpolationMode,
} from './wormholeAnimation.ts';
import {
  normalizeQuaternion,
  quatRotateInvVec3,
  quatRotateVec3,
  type MultiverseGraph,
} from './wormholeMultiverse.ts';
import { extractUniverseWireframeSegments } from './wormholeOverlay3d.ts';
import { wormholeSdf } from './wormholeSdf.ts';
import {
  IDENTITY_MAT3,
  controlToScreenProjected,
  extractEquationContours,
  getAlgebraBackend,
  screenToControlProjected,
  type Mat3RowMajor,
  type PlacedMatrixEquation,
} from './catastropheEquations.ts';

export type VectorDetailLevel = 'fast' | 'standard' | 'fine';
export type VectorColorMode = 'theme' | 'ink-dark' | 'ink-light';

export interface CatastropheVectorLayerFlags {
  phaseRegimes: boolean;
  cartesianGrid: boolean;
  bifurcationFolds: boolean;
  displacementVectors: boolean;
  forceVectors: boolean;
  metricRings: boolean;
  calcBoundary: boolean;
  generatorOutlines: boolean;
  paintedField: boolean;
  particles: boolean;
  matrixEquations?: boolean;
  axisRulers: boolean;
}

export interface ExplorerVectorLayerFlags {
  diagnosticRegions: boolean;
  skyGrid: boolean;
  throatSilhouettes: boolean;
  wireframeCages: boolean;
  animationPath: boolean;
  selfReflection?: boolean;
}

export interface VectorExportCommonOptions {
  width: number;
  height: number;
  transparentBackground: boolean;
  detail: VectorDetailLevel;
  colorMode: VectorColorMode;
  strokeScale: number;
}

export interface CatastropheVectorExportInput extends VectorExportCommonOptions {
  theme: ResolvedPaletteTheme;
  graph: MultiverseGraph;
  controlCenter: readonly [number, number];
  orthoScale: number;
  gridDensity: number;
  axisDomains: ControlAxisDomains;
  metricState: CatastropheMetricState;
  targetGrid: TargetVectorGrid;
  particles: readonly CatastropheParticle[];
  maxSteps: number;
  maxCrossings: number;
  layers: CatastropheVectorLayerFlags;
  viewProj?: Mat3RowMajor;
  viewProjInv?: Mat3RowMajor;
  matrixEquations?: readonly PlacedMatrixEquation[];
  mathParameterValues?: Readonly<Record<string, number>>;
}

export interface ExplorerVectorExportInput extends VectorExportCommonOptions {
  theme: ResolvedPaletteTheme;
  graph: MultiverseGraph;
  activeUniverseIndex: number;
  cameraPosition: readonly [number, number, number];
  cameraQuaternion: readonly [number, number, number, number];
  maxSteps: number;
  maxCrossings: number;
  keyframes: readonly CameraKeyframe[];
  interpolationMode: InterpolationMode;
  slowAtThroat?: boolean;
  layers: ExplorerVectorLayerFlags;
}

export interface VectorExportResult {
  svg: string;
  width: number;
  height: number;
  layerIds: string[];
  pathCount: number;
  byteLength: number;
}

interface Seg2D {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const PI = Math.PI;
const PI2 = Math.PI * 2;

function fmt(n: number): string {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function rgb255ToHex(rgb: Rgb255): string {
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(rgb[0])}${h(rgb[1])}${h(rgb[2])}`;
}

function intToHex(n: number): string {
  return `#${(n & 0xffffff).toString(16).padStart(6, '0')}`;
}

function resolveColor(
  themeHex: string,
  colorMode: VectorColorMode,
  role: 'primary' | 'secondary' | 'accent' | 'subtle' = 'primary'
): string {
  if (colorMode === 'theme') return themeHex;
  if (colorMode === 'ink-dark') {
    if (role === 'subtle') return '#475569';
    if (role === 'secondary') return '#1e293b';
    return '#0f172a';
  }
  if (role === 'subtle') return '#94a3b8';
  if (role === 'secondary') return '#cbd5e1';
  return '#f8fafc';
}

function getDetailGridCols(detail: VectorDetailLevel): number {
  if (detail === 'fast') return 84;
  if (detail === 'fine') return 180;
  return 128;
}

/**
 * Chains unordered 2D line segments whose endpoints coincide into continuous
 * polylines and serializes them into a compact SVG `<path d="..."/>` string.
 */
function segmentsToPathD(segments: readonly Seg2D[]): string {
  if (segments.length === 0) return '';

  const quantKey = (x: number, y: number) => `${Math.round(x * 8)},${Math.round(y * 8)}`;
  const adj = new Map<string, Array<{ segIdx: number; end: 0 | 1 }>>();

  const addEnd = (key: string, segIdx: number, end: 0 | 1) => {
    let list = adj.get(key);
    if (!list) {
      list = [];
      adj.set(key, list);
    }
    list.push({ segIdx, end });
  };

  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    addEnd(quantKey(s.x0, s.y0), i, 0);
    addEnd(quantKey(s.x1, s.y1), i, 1);
  }

  const used = new Uint8Array(segments.length);
  const parts: string[] = [];

  const popNext = (key: string): { segIdx: number; end: 0 | 1 } | null => {
    const list = adj.get(key);
    if (!list) return null;
    while (list.length > 0) {
      const item = list.pop()!;
      if (!used[item.segIdx]) return item;
    }
    return null;
  };

  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const s = segments[i];
    const pts: Array<[number, number]> = [
      [s.x0, s.y0],
      [s.x1, s.y1],
    ];

    // Extend forward from tail
    while (true) {
      const tail = pts[pts.length - 1];
      const next = popNext(quantKey(tail[0], tail[1]));
      if (!next) break;
      used[next.segIdx] = 1;
      const ns = segments[next.segIdx];
      pts.push(next.end === 0 ? [ns.x1, ns.y1] : [ns.x0, ns.y0]);
    }

    // Extend backward from head
    while (true) {
      const head = pts[0];
      const prev = popNext(quantKey(head[0], head[1]));
      if (!prev) break;
      used[prev.segIdx] = 1;
      const ps = segments[prev.segIdx];
      pts.unshift(prev.end === 0 ? [ps.x1, ps.y1] : [ps.x0, ps.y0]);
    }

    let sub = `M${fmt(pts[0][0])} ${fmt(pts[0][1])}`;
    for (let k = 1; k < pts.length; k++) {
      sub += `L${fmt(pts[k][0])} ${fmt(pts[k][1])}`;
    }
    parts.push(sub);
  }

  return parts.join('');
}

/**
 * Evaluates Marching Squares for a single iso-level `level` inside one quad cell.
 * Corner layout:
 *   v00 (x0,y0) --- v10 (x1,y0)
 *        |               |
 *   v01 (x0,y1) --- v11 (x1,y1)
 */
function pushMarchingSquaresCell(
  out: Seg2D[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  v00: number,
  v10: number,
  v11: number,
  v01: number,
  level: number
): void {
  const b0 = v00 >= level ? 1 : 0;
  const b1 = v10 >= level ? 2 : 0;
  const b2 = v11 >= level ? 4 : 0;
  const b3 = v01 >= level ? 8 : 0;
  const mask = b0 | b1 | b2 | b3;
  if (mask === 0 || mask === 15) return;

  const interp = (a: number, b: number) => {
    const d = b - a;
    if (Math.abs(d) < 1e-9) return 0.5;
    return Math.max(0, Math.min(1, (level - a) / d));
  };

  // Edge midpoints: 0=top(v00-v10), 1=right(v10-v11), 2=bottom(v01-v11), 3=left(v00-v01)
  const edgePt = (e: number): [number, number] => {
    if (e === 0) return [x0 + (x1 - x0) * interp(v00, v10), y0];
    if (e === 1) return [x1, y0 + (y1 - y0) * interp(v10, v11)];
    if (e === 2) return [x0 + (x1 - x0) * interp(v01, v11), y1];
    return [x0, y0 + (y1 - y0) * interp(v00, v01)];
  };

  const emit = (ea: number, eb: number) => {
    const a = edgePt(ea);
    const b = edgePt(eb);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-4) {
      out.push({ x0: a[0], y0: a[1], x1: b[0], y1: b[1] });
    }
  };

  switch (mask) {
    case 1:
    case 14:
      emit(3, 0);
      break;
    case 2:
    case 13:
      emit(0, 1);
      break;
    case 3:
    case 12:
      emit(3, 1);
      break;
    case 4:
    case 11:
      emit(1, 2);
      break;
    case 5: {
      const center = 0.25 * (v00 + v10 + v11 + v01);
      if (center >= level) {
        emit(3, 2);
        emit(0, 1);
      } else {
        emit(3, 0);
        emit(1, 2);
      }
      break;
    }
    case 6:
    case 9:
      emit(0, 2);
      break;
    case 7:
    case 8:
      emit(3, 2);
      break;
    case 10: {
      const center = 0.25 * (v00 + v10 + v11 + v01);
      if (center >= level) {
        emit(3, 0);
        emit(1, 2);
      } else {
        emit(3, 2);
        emit(0, 1);
      }
      break;
    }
  }
}

/**
 * Extracts boundary segments between cells whose discrete integer labels differ
 * (used for exact wormhole throat silhouettes & Einstein horizon rings).
 */
function extractLabelBoundarySegments(
  nx: number,
  ny: number,
  xs: Float64Array,
  ys: Float64Array,
  labels: Int32Array,
  predicate?: (a: number, b: number) => boolean
): Seg2D[] {
  const out: Seg2D[] = [];
  const stride = nx + 1;
  const check = predicate ?? ((a: number, b: number) => a !== b);

  for (let j = 0; j < ny; j++) {
    const y0 = ys[j];
    const y1 = ys[j + 1];
    const ym = 0.5 * (y0 + y1);
    for (let i = 0; i < nx; i++) {
      const x0 = xs[i];
      const x1 = xs[i + 1];
      const xm = 0.5 * (x0 + x1);

      const i00 = j * stride + i;
      const l00 = labels[i00];
      const l10 = labels[i00 + 1];
      const l01 = labels[i00 + stride];
      const l11 = labels[i00 + stride + 1];

      const dTop = check(l00, l10);
      const dRight = check(l10, l11);
      const dBottom = check(l01, l11);
      const dLeft = check(l00, l01);
      const edges: Array<[number, number]> = [];
      if (dTop) edges.push([xm, y0]);
      if (dRight) edges.push([x1, ym]);
      if (dBottom) edges.push([xm, y1]);
      if (dLeft) edges.push([x0, ym]);

      if (edges.length === 2) {
        out.push({ x0: edges[0][0], y0: edges[0][1], x1: edges[1][0], y1: edges[1][1] });
      } else if (edges.length >= 3) {
        for (const e of edges) {
          out.push({ x0: xm, y0: ym, x1: e[0], y1: e[1] });
        }
      }
    }
  }
  return out;
}

/**
 * Helper to build an SVG arrow (shaft + triangular head) as a single path string.
 */
function buildArrowSvgElements(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  headLen: number,
  headWidth: number
): { shaft: string; head: string } | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 2.5) return null;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;

  const effHead = Math.min(headLen, len * 0.55);
  const bx = x1 - ux * effHead;
  const by = y1 - uy * effHead;
  const halfW = headWidth * 0.5;

  const shaft = `M${fmt(x0)} ${fmt(y0)}L${fmt(bx)} ${fmt(by)}`;
  const head = `M${fmt(x1)} ${fmt(y1)}L${fmt(bx + px * halfW)} ${fmt(by + py * halfW)}L${fmt(
    bx - px * halfW
  )} ${fmt(by - py * halfW)}Z`;
  return { shaft, head };
}

/**
 * Exact mirror of `directionToEquirectDiagnostic` in `wormholeShader.ts` (lines 665–686).
 */
function directionToEquirectUv(
  dir: readonly [number, number, number],
  rot: readonly [number, number]
): [number, number] {
  const cx = Math.cos(rot[1]);
  const sx = Math.sin(rot[1]);
  const py = dir[1] * cx + dir[2] * sx;
  const pz = -dir[1] * sx + dir[2] * cx;
  const cy = Math.cos(rot[0]);
  const sy = Math.sin(rot[0]);
  const rx = dir[0] * cy - pz * sy;
  const ry = py;
  const rz = dir[0] * sy + pz * cy;

  const clampedY = Math.max(-1, Math.min(1, ry));
  const rawU = (Math.atan2(rz, rx) - 0.5 * PI) / PI2 + 0.5;
  const u = rawU - Math.floor(rawU);
  const v = Math.asin(clampedY) / PI + 0.5;
  return [u, v];
}

// ============================================================================
// 1. Catastrophe Lab Vector SVG Exporter (SDF Mode + Metric Mode)
// ============================================================================

export function exportCatastropheLabSvg(input: CatastropheVectorExportInput): VectorExportResult {
  const width = Math.max(320, Math.round(input.width));
  const height = Math.max(200, Math.round(input.height));
  const aspect = width / height;
  const orthoScale = Math.max(input.orthoScale, 0.25);
  const [cx, cy] = input.controlCenter;
  const halfW = orthoScale * aspect;
  const halfH = orthoScale;
  const isMetric = input.metricState.solverMode === 'metric';
  const strokeScale = Math.max(0.25, Math.min(4, input.strokeScale));
  const { theme, colorMode, layers } = input;

  const viewProj = input.viewProj ?? IDENTITY_MAT3;
  const viewProjInv = input.viewProjInv ?? IDENTITY_MAT3;
  const maxCoordPx = Math.max(width, height) * 8;
  const maxJumpPx = Math.max(width, height) * 0.85;
  const isHorizonJump = (a: [number, number], b: [number, number]): boolean =>
    Math.hypot(b[0] - a[0], b[1] - a[1]) > maxJumpPx;
  const worldToSvg = (wx: number, wy: number): [number, number] | null => {
    const pt = controlToScreenProjected(
      wx,
      wy,
      width,
      height,
      input.controlCenter,
      orthoScale,
      viewProj
    );
    if (!pt) return null;
    if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) return null;
    if (Math.abs(pt[0]) > maxCoordPx || Math.abs(pt[1]) > maxCoordPx) return null;
    return pt;
  };
  const pxPerWorld = height / (2 * halfH);

  const svgGroups: string[] = [];
  const layerIds: string[] = [];
  let pathCount = 0;

  const pushLayer = (id: string, label: string, body: string) => {
    if (!body.trim()) return;
    layerIds.push(id);
    svgGroups.push(`  <g id="${escapeXml(id)}" data-layer="${escapeXml(label)}">\n${body}\n  </g>`);
  };

  // 1. Optional Solid Background
  if (!input.transparentBackground) {
    const bgHex =
      colorMode === 'ink-dark'
        ? '#ffffff'
        : colorMode === 'ink-light'
          ? '#020617'
          : rgb01ToHex(isMetric ? theme.catastrophe.metricBase : theme.catastrophe.flatSheet);
    pushLayer(
      'background',
      'Background',
      `    <rect x="0" y="0" width="${width}" height="${height}" fill="${bgHex}" />`
    );
    pathCount += 1;
  }

  // Pre-sample the SDF raymarched control plane once if any SDF ray layer is active
  const needRayGrid =
    !isMetric &&
    (layers.phaseRegimes ||
      layers.cartesianGrid ||
      layers.bifurcationFolds ||
      layers.displacementVectors);

  const nx = getDetailGridCols(input.detail);
  const ny = Math.max(32, Math.round(nx / aspect));
  const stride = nx + 1;
  const vertCount = (nx + 1) * (ny + 1);

  const xs = new Float64Array(nx + 1);
  const ys = new Float64Array(ny + 1);
  for (let i = 0; i <= nx; i++) xs[i] = (i / nx) * width;
  for (let j = 0; j <= ny; j++) ys[j] = (j / ny) * height;

  const finalX = new Float64Array(vertCount);
  const finalY = new Float64Array(vertCount);
  const universeIds = new Int32Array(vertCount);
  const crossingArr = new Int32Array(vertCount);
  const regionKey = new Int32Array(vertCount);
  const detJArr = new Float64Array(vertCount);

  if (needRayGrid) {
    const mv = compileCpuMultiverse(input.graph);
    const maxSteps = Math.min(Math.max(input.maxSteps, 32), 120);
    const maxCrossings = Math.max(input.maxCrossings, 1);

    for (let j = 0; j <= ny; j++) {
      const sy = (j / ny) * height;
      for (let i = 0; i <= nx; i++) {
        const sx = (i / nx) * width;
        const idx = j * stride + i;
        const projected = screenToControlProjected(
          sx,
          sy,
          width,
          height,
          input.controlCenter,
          orthoScale,
          viewProjInv
        );
        if (!projected) {
          finalX[idx] = NaN;
          finalY[idx] = NaN;
          universeIds[idx] = -1;
          crossingArr[idx] = 0;
          regionKey[idx] = -2;
          continue;
        }
        const wx = projected[0];
        const wy = projected[1];
        const res = traceCpuRay(
          mv,
          [wx, wy, ORTHO_START_Z],
          [0, 0, -1],
          0,
          true,
          maxSteps,
          maxCrossings
        );
        finalX[idx] = res.finalPos[0];
        finalY[idx] = res.finalPos[1];
        universeIds[idx] = res.universeIdx;
        crossingArr[idx] = res.hitBounceCap ? 99 : res.crossings;
        regionKey[idx] = res.hitBounceCap ? -1 : res.universeIdx * 64 + res.crossings;
      }
    }

    // Compute Jacobian determinant det(J) from central differences on the sampled grid
    const dxW = (2 * halfW) / nx;
    const dyW = (2 * halfH) / ny;
    for (let j = 0; j <= ny; j++) {
      const jm = Math.max(0, j - 1);
      const jp = Math.min(ny, j + 1);
      const spanY = (jp - jm) * dyW;
      for (let i = 0; i <= nx; i++) {
        const im = Math.max(0, i - 1);
        const ip = Math.min(nx, i + 1);
        const spanX = (ip - im) * dxW;
        const idx = j * stride + i;
        const rk = regionKey[idx];
        const iL = j * stride + im;
        const iR = j * stride + ip;
        const iU = jm * stride + i;
        const iD = jp * stride + i;
        if (
          rk < 0 ||
          regionKey[iL] !== rk ||
          regionKey[iR] !== rk ||
          regionKey[iU] !== rk ||
          regionKey[iD] !== rk
        ) {
          detJArr[idx] = 1;
          continue;
        }
        const j00 = (finalX[iR] - finalX[iL]) / spanX;
        const j10 = (finalY[iR] - finalY[iL]) / spanX;
        // Note: increasing j moves downward in world Y
        const j01 = (finalX[iU] - finalX[iD]) / spanY;
        const j11 = (finalY[iU] - finalY[iD]) / spanY;
        detJArr[idx] = j00 * j11 - j01 * j10;
      }
    }
  }

  // 2. Phase Regimes Layer (SDF Mode)
  if (!isMetric && layers.phaseRegimes && colorMode === 'theme') {
    const rectsByColor = new Map<string, string[]>();
    const foldedHex = rgb01ToHex(theme.catastrophe.foldedSheet);
    const bounceHex = rgb01ToHex(theme.catastrophe.bounceCap);
    const cw = width / nx;
    const ch = height / ny;

    for (let j = 0; j < ny; j++) {
      const y = ys[j];
      // Merge horizontal runs of identical fill color into crisp single rectangles
      let runStart = -1;
      let runColor = '';

      const flushRun = (endIdx: number) => {
        if (runStart < 0 || !runColor) return;
        let list = rectsByColor.get(runColor);
        if (!list) {
          list = [];
          rectsByColor.set(runColor, list);
        }
        const rx = xs[runStart];
        const rw = (endIdx - runStart) * cw + 0.35;
        list.push(`M${fmt(rx)} ${fmt(y)}h${fmt(rw)}v${fmt(ch + 0.35)}h${fmt(-rw)}Z`);
        runStart = -1;
        runColor = '';
      };

      for (let i = 0; i < nx; i++) {
        const idx = j * stride + i;
        const uIdx = universeIds[idx];
        const cr = crossingArr[idx];
        const det = detJArr[idx];

        let cellColor = '';
        if (regionKey[idx] === -2) {
          cellColor = '';
        } else if (cr >= 99) {
          cellColor = bounceHex;
        } else if (uIdx === 0 && cr === 0) {
          cellColor = det < 0 ? foldedHex : '';
        } else {
          const slot = ((uIdx % 6) + 6) % 6;
          cellColor = rgb01ToHex(theme.catastrophe.regimes[slot]);
        }

        if (cellColor !== runColor) {
          flushRun(i);
          if (cellColor) {
            runStart = i;
            runColor = cellColor;
          }
        }
      }
      flushRun(nx);
    }

    const bodyLines: string[] = [];
    for (const [fill, dList] of rectsByColor.entries()) {
      bodyLines.push(`    <path d="${dList.join('')}" fill="${fill}" fill-opacity="0.72" />`);
      pathCount += 1;
    }
    pushLayer('phase-regimes', 'Phase Regimes', bodyLines.join('\n'));
  }

  // 3. Wireframe Distorted Grid Layer (SDF Mode: Marching Squares; Metric Mode: Euclidean Lattice)
  if (layers.cartesianGrid) {
    const density = Math.max(input.gridDensity, 0.25);
    const colorX = resolveColor(rgb01ToHex(theme.catastrophe.gridX), colorMode, 'primary');
    const colorY = resolveColor(rgb01ToHex(theme.catastrophe.gridY), colorMode, 'secondary');
    const colorAxis = resolveColor(rgb01ToHex(theme.catastrophe.gridAxis), colorMode, 'accent');

    if (isMetric) {
      const segsX: Seg2D[] = [];
      const segsY: Seg2D[] = [];
      const segsAxis: Seg2D[] = [];
      const minKx = Math.ceil((cx - halfW) * density);
      const maxKx = Math.floor((cx + halfW) * density);
      const minKy = Math.ceil((cy - halfH) * density);
      const maxKy = Math.floor((cy + halfH) * density);

      const lineSamples = 24;
      const emitProjectedLine = (
        target: Seg2D[],
        xA: number,
        yA: number,
        xB: number,
        yB: number
      ) => {
        let prev: [number, number] | null = null;
        for (let s = 0; s <= lineSamples; s++) {
          const t = s / lineSamples;
          const pt = worldToSvg(xA + (xB - xA) * t, yA + (yB - yA) * t);
          if (!pt) {
            prev = null;
            continue;
          }
          if (prev && !isHorizonJump(prev, pt)) {
            target.push({ x0: prev[0], y0: prev[1], x1: pt[0], y1: pt[1] });
          }
          prev = pt;
        }
      };

      for (let k = minKx; k <= maxKx; k++) {
        const xVal = k / density;
        emitProjectedLine(
          k === 0 ? segsAxis : segsX,
          xVal,
          cy - halfH,
          xVal,
          cy + halfH
        );
      }
      for (let k = minKy; k <= maxKy; k++) {
        const yVal = k / density;
        emitProjectedLine(
          k === 0 ? segsAxis : segsY,
          cx - halfW,
          yVal,
          cx + halfW,
          yVal
        );
      }

      const lines: string[] = [];
      const dX = segmentsToPathD(segsX);
      const dY = segmentsToPathD(segsY);
      const dA = segmentsToPathD(segsAxis);
      if (dX) {
        lines.push(
          `    <path id="grid-x" d="${dX}" fill="none" stroke="${colorX}" stroke-width="${fmt(
            0.9 * strokeScale
          )}" stroke-opacity="0.72" />`
        );
        pathCount += 1;
      }
      if (dY) {
        lines.push(
          `    <path id="grid-y" d="${dY}" fill="none" stroke="${colorY}" stroke-width="${fmt(
            0.9 * strokeScale
          )}" stroke-opacity="0.65" />`
        );
        pathCount += 1;
      }
      if (dA) {
        lines.push(
          `    <path id="grid-axes" d="${dA}" fill="none" stroke="${colorAxis}" stroke-width="${fmt(
            1.4 * strokeScale
          )}" stroke-opacity="0.9" />`
        );
        pathCount += 1;
      }
      pushLayer('cartesian-grid', 'Euclidean Grid', lines.join('\n'));
    } else {
      const segsX: Seg2D[] = [];
      const segsY: Seg2D[] = [];
      const segsAxis: Seg2D[] = [];

      for (let j = 0; j < ny; j++) {
        const y0 = ys[j];
        const y1 = ys[j + 1];
        for (let i = 0; i < nx; i++) {
          const i00 = j * stride + i;
          const rk = regionKey[i00];
          if (
            rk < 0 ||
            regionKey[i00 + 1] !== rk ||
            regionKey[i00 + stride] !== rk ||
            regionKey[i00 + stride + 1] !== rk
          ) {
            continue;
          }
          const x0 = xs[i];
          const x1 = xs[i + 1];

          // Distorted X-grid lines: finalX * density = integer
          const gx00 = finalX[i00] * density;
          const gx10 = finalX[i00 + 1] * density;
          const gx11 = finalX[i00 + stride + 1] * density;
          const gx01 = finalX[i00 + stride] * density;
          const minGx = Math.min(gx00, gx10, gx11, gx01);
          const maxGx = Math.max(gx00, gx10, gx11, gx01);
          if (maxGx - minGx < 3.0) {
            const kLo = Math.ceil(minGx);
            const kHi = Math.floor(maxGx);
            for (let k = kLo; k <= kHi; k++) {
              pushMarchingSquaresCell(
                k === 0 ? segsAxis : segsX,
                x0,
                y0,
                x1,
                y1,
                gx00,
                gx10,
                gx11,
                gx01,
                k
              );
            }
          }

          // Distorted Y-grid lines: finalY * density = integer
          const gy00 = finalY[i00] * density;
          const gy10 = finalY[i00 + 1] * density;
          const gy11 = finalY[i00 + stride + 1] * density;
          const gy01 = finalY[i00 + stride] * density;
          const minGy = Math.min(gy00, gy10, gy11, gy01);
          const maxGy = Math.max(gy00, gy10, gy11, gy01);
          if (maxGy - minGy < 3.0) {
            const kLo = Math.ceil(minGy);
            const kHi = Math.floor(maxGy);
            for (let k = kLo; k <= kHi; k++) {
              pushMarchingSquaresCell(
                k === 0 ? segsAxis : segsY,
                x0,
                y0,
                x1,
                y1,
                gy00,
                gy10,
                gy11,
                gy01,
                k
              );
            }
          }
        }
      }

      const lines: string[] = [];
      const dX = segmentsToPathD(segsX);
      const dY = segmentsToPathD(segsY);
      const dA = segmentsToPathD(segsAxis);
      if (dX) {
        lines.push(
          `    <path id="distorted-grid-x" d="${dX}" fill="none" stroke="${colorX}" stroke-width="${fmt(
            0.95 * strokeScale
          )}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.82" />`
        );
        pathCount += 1;
      }
      if (dY) {
        lines.push(
          `    <path id="distorted-grid-y" d="${dY}" fill="none" stroke="${colorY}" stroke-width="${fmt(
            0.95 * strokeScale
          )}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.76" />`
        );
        pathCount += 1;
      }
      if (dA) {
        lines.push(
          `    <path id="distorted-grid-axes" d="${dA}" fill="none" stroke="${colorAxis}" stroke-width="${fmt(
            1.45 * strokeScale
          )}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.92" />`
        );
        pathCount += 1;
      }
      pushLayer('distorted-grid', 'Distorted Wireframe Grid', lines.join('\n'));
    }
  }

  // 4. Metric Mode Distance Rings & Radial Geodesics
  if (isMetric && layers.metricRings) {
    const [pinX, pinY] = input.metricState.priorPin;
    const pinPt = worldToSvg(pinX, pinY);
    if (pinPt) {
      const [px, py] = pinPt;
      const ringCol = resolveColor(rgb01ToHex(theme.catastrophe.metricRing), colorMode, 'primary');
      const spokeCol = resolveColor(rgb01ToHex(theme.catastrophe.metricSpoke), colorMode, 'subtle');
      const pinCol = resolveColor(rgb01ToHex(theme.catastrophe.metricPin), colorMode, 'accent');
      const maxRWorld = Math.hypot(halfW + Math.abs(pinX - cx), halfH + Math.abs(pinY - cy));
      const maxRing = Math.min(40, Math.ceil(maxRWorld));
      const items: string[] = [];

      // 8 orthogonal radial geodesics
      const maxRPx = maxRWorld * pxPerWorld;
      const spokeSegs: Seg2D[] = [];
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * PI2;
        spokeSegs.push({
          x0: px + Math.cos(ang) * 0.2 * pxPerWorld,
          y0: py - Math.sin(ang) * 0.2 * pxPerWorld,
          x1: px + Math.cos(ang) * maxRPx,
          y1: py - Math.sin(ang) * maxRPx,
        });
      }
      items.push(
        `    <path id="metric-geodesics" d="${segmentsToPathD(
          spokeSegs
        )}" fill="none" stroke="${spokeCol}" stroke-width="${fmt(
          0.9 * strokeScale
        )}" stroke-opacity="0.58" />`
      );
      pathCount += 1;

      for (let r = 1; r <= maxRing; r++) {
        const major = r % 2 === 0;
        items.push(
          `    <circle cx="${fmt(px)}" cy="${fmt(py)}" r="${fmt(
            r * pxPerWorld
          )}" fill="none" stroke="${ringCol}" stroke-width="${fmt(
            (major ? 1.3 : 0.85) * strokeScale
          )}" stroke-opacity="${major ? '0.88' : '0.55'}" />`
        );
        pathCount += 1;
      }

      // Prior pin reticle
      items.push(
        `    <circle cx="${fmt(px)}" cy="${fmt(py)}" r="${fmt(
          7.5 * strokeScale
        )}" fill="none" stroke="${pinCol}" stroke-width="${fmt(1.3 * strokeScale)}" />`
      );
      items.push(
        `    <circle cx="${fmt(px)}" cy="${fmt(py)}" r="${fmt(
          2.8 * strokeScale
        )}" fill="${pinCol}" />`
      );
      pathCount += 2;
      pushLayer('metric-rings', 'Metric Distance Rings & Geodesics', items.join('\n'));
    }
  }

  // 5. Bifurcation Folds (det J = 0 caustics) & Throat Crossing Silhouettes (SDF Mode)
  if (!isMetric && layers.bifurcationFolds) {
    const foldSegs: Seg2D[] = [];
    for (let j = 0; j < ny; j++) {
      const y0 = ys[j];
      const y1 = ys[j + 1];
      for (let i = 0; i < nx; i++) {
        const i00 = j * stride + i;
        const rk = regionKey[i00];
        if (
          rk < 0 ||
          regionKey[i00 + 1] !== rk ||
          regionKey[i00 + stride] !== rk ||
          regionKey[i00 + stride + 1] !== rk
        ) {
          continue;
        }
        pushMarchingSquaresCell(
          foldSegs,
          xs[i],
          y0,
          xs[i + 1],
          y1,
          detJArr[i00],
          detJArr[i00 + 1],
          detJArr[i00 + stride + 1],
          detJArr[i00 + stride],
          0
        );
      }
    }

    const throatSegs = extractLabelBoundarySegments(
      nx,
      ny,
      xs,
      ys,
      regionKey,
      (a, b) => a !== b && a !== -2 && b !== -2
    );
    const foldCol = resolveColor(rgb01ToHex(theme.catastrophe.foldGlow), colorMode, 'accent');
    const doorCol = resolveColor(rgb01ToHex(theme.catastrophe.doorRim), colorMode, 'primary');
    const lines: string[] = [];
    const dFold = segmentsToPathD(foldSegs);
    const dDoor = segmentsToPathD(throatSegs);
    if (dFold) {
      lines.push(
        `    <path id="caustic-folds" d="${dFold}" fill="none" stroke="${foldCol}" stroke-width="${fmt(
          1.7 * strokeScale
        )}" stroke-linecap="round" stroke-linejoin="round" />`
      );
      pathCount += 1;
    }
    if (dDoor) {
      lines.push(
        `    <path id="throat-silhouettes" d="${dDoor}" fill="none" stroke="${doorCol}" stroke-width="${fmt(
          1.6 * strokeScale
        )}" stroke-linecap="round" stroke-linejoin="round" />`
      );
      pathCount += 1;
    }
    pushLayer('bifurcation-folds', 'Bifurcation Folds & Silhouettes', lines.join('\n'));
  }

  // 6. Displacement Vectors (SDF Mode)
  if (!isMetric && layers.displacementVectors) {
    const stepX = Math.max(2, Math.round(nx / 24));
    const stepY = Math.max(2, Math.round(ny / Math.max(12, Math.round(24 / aspect))));
    const flatShafts: string[] = [];
    const flatHeads: string[] = [];
    const foldShafts: string[] = [];
    const foldHeads: string[] = [];
    const otherShafts: string[] = [];
    const otherHeads: string[] = [];
    const maxLenPx = Math.min(width / 22, height / 14);

    for (let j = Math.floor(stepY / 2); j < ny; j += stepY) {
      const wy = cy + halfH - (j / ny) * (2 * halfH);
      for (let i = Math.floor(stepX / 2); i < nx; i += stepX) {
        const wx = cx - halfW + (i / nx) * (2 * halfW);
        const idx = j * stride + i;
        if (regionKey[idx] < 0) continue;
        const dx = finalX[idx] - wx;
        const dy = finalY[idx] - wy;
        const mag = Math.hypot(dx, dy);
        if (mag < 0.04) continue;
        const lenPx = Math.min(maxLenPx, Math.log1p(mag * 1.4) * (maxLenPx * 0.65));
        const ux = dx / mag;
        const uy = -dy / mag; // SVG Y is downward
        const x0 = xs[i];
        const y0 = ys[j];
        const arrow = buildArrowSvgElements(
          x0,
          y0,
          x0 + ux * lenPx,
          y0 + uy * lenPx,
          6.5 * strokeScale,
          5.2 * strokeScale
        );
        if (!arrow) continue;
        if (universeIds[idx] !== 0 || crossingArr[idx] > 0) {
          otherShafts.push(arrow.shaft);
          otherHeads.push(arrow.head);
        } else if (detJArr[idx] < 0) {
          foldShafts.push(arrow.shaft);
          foldHeads.push(arrow.head);
        } else {
          flatShafts.push(arrow.shaft);
          flatHeads.push(arrow.head);
        }
      }
    }

    const lines: string[] = [];
    const addArrowGroup = (
      id: string,
      shafts: string[],
      heads: string[],
      color: string
    ) => {
      if (shafts.length === 0) return;
      lines.push(
        `    <path id="${id}-shafts" d="${shafts.join(
          ''
        )}" fill="none" stroke="${color}" stroke-width="${fmt(
          1.15 * strokeScale
        )}" stroke-linecap="round" />`
      );
      lines.push(`    <path id="${id}-heads" d="${heads.join('')}" fill="${color}" />`);
      pathCount += 2;
    };

    addArrowGroup(
      'disp-flat',
      flatShafts,
      flatHeads,
      resolveColor(rgb01ToHex(theme.catastrophe.arrowFlat), colorMode, 'primary')
    );
    addArrowGroup(
      'disp-folded',
      foldShafts,
      foldHeads,
      resolveColor(rgb01ToHex(theme.catastrophe.arrowTurned), colorMode, 'accent')
    );
    addArrowGroup(
      'disp-other-world',
      otherShafts,
      otherHeads,
      resolveColor(rgb01ToHex(theme.catastrophe.arrowOther), colorMode, 'secondary')
    );
    pushLayer('displacement-vectors', 'Displacement Vectors', lines.join('\n'));
  }

  // 7. Local Force Vectors (SDF Mode)
  if (!isMetric && layers.forceVectors) {
    const cols = 20;
    const rows = Math.max(10, Math.round(cols / aspect));
    const shafts: string[] = [];
    const heads: string[] = [];
    const maxLenPx = Math.min(width / 22, height / 14);
    for (let j = 0; j < rows; j++) {
      const wy = cy + halfH - ((j + 0.5) / rows) * (2 * halfH);
      for (let i = 0; i < cols; i++) {
        const wx = cx - halfW + ((i + 0.5) / cols) * (2 * halfW);
        const f = evalCatastropheField2D(input.graph, 0, wx, wy);
        const mag = Math.hypot(f.ax, f.ay);
        if (mag < 0.05) continue;
        const lenPx = Math.min(maxLenPx, Math.log1p(mag * 0.9) * (maxLenPx * 0.55));
        const pt = worldToSvg(wx, wy);
        if (!pt) continue;
        const [x0, y0] = pt;
        const arrow = buildArrowSvgElements(
          x0,
          y0,
          x0 + (f.ax / mag) * lenPx,
          y0 - (f.ay / mag) * lenPx,
          6 * strokeScale,
          5 * strokeScale
        );
        if (!arrow) continue;
        shafts.push(arrow.shaft);
        heads.push(arrow.head);
      }
    }
    if (shafts.length > 0) {
      const col = resolveColor(
        rgb255ToHex(theme.catastrophe.overlay2d.forceRgb),
        colorMode,
        'accent'
      );
      pushLayer(
        'force-vectors',
        'Local Force Vectors',
        `    <path d="${shafts.join('')}" fill="none" stroke="${col}" stroke-width="${fmt(
          1.2 * strokeScale
        )}" stroke-linecap="round" />\n    <path d="${heads.join('')}" fill="${col}" />`
      );
      pathCount += 2;
    }
  }

  // 8. Calculation Boundary Box [-4, 4] x [-4, 4]
  if (layers.calcBoundary) {
    const corners: Array<[number, number]> = [
      [WORLD_ANCHOR_MIN, WORLD_ANCHOR_MAX],
      [WORLD_ANCHOR_MAX, WORLD_ANCHOR_MAX],
      [WORLD_ANCHOR_MAX, WORLD_ANCHOR_MIN],
      [WORLD_ANCHOR_MIN, WORLD_ANCHOR_MIN],
    ];
    const edgeSamples = 24;
    let boxD = '';
    for (let e = 0; e < 4; e++) {
      const a = corners[e];
      const b = corners[(e + 1) % 4];
      let prev: [number, number] | null = null;
      for (let s = 0; s <= edgeSamples; s++) {
        const t = s / edgeSamples;
        const pt = worldToSvg(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
        if (!pt) {
          prev = null;
          continue;
        }
        if (prev && !isHorizonJump(prev, pt)) {
          boxD += `L${fmt(pt[0])} ${fmt(pt[1])}`;
        } else {
          boxD += `M${fmt(pt[0])} ${fmt(pt[1])}`;
        }
        prev = pt;
      }
    }
    if (boxD) {
      const col = resolveColor(
        theme.catastrophe.overlay2d.calcBorder.startsWith('#')
          ? theme.catastrophe.overlay2d.calcBorder
          : rgb01ToHex(theme.catastrophe.gridAxis),
        colorMode,
        'subtle'
      );
      pushLayer(
        'calc-boundary',
        'Calculation Boundary',
        `    <path d="${boxD}" fill="none" stroke="${col}" stroke-width="${fmt(
          1.25 * strokeScale
        )}" stroke-dasharray="6 4" />`
      );
      pathCount += 1;
    }
  }

  // 9. Fold Generator Outlines (exact z=0 SDF zero-contour) & Labels (SDF Mode)
  if (!isMetric && layers.generatorOutlines && input.graph.wormholes.length > 0) {
    const items: string[] = [];
    const sampleN = 40;
    for (const gen of input.graph.wormholes) {
      const r = Math.max(gen.radius, 0.05);
      const maxS = Math.max(gen.scale[0], gen.scale[1], gen.scale[2], 1);
      const span = r * maxS * 2.1;
      const gx = gen.mouthA.position[0];
      const gy = gen.mouthA.position[1];
      const gz = gen.mouthA.position[2];
      const q = normalizeQuaternion(gen.mouthA.quaternion);

      const vals = new Float64Array((sampleN + 1) * (sampleN + 1));
      const wxs = new Float64Array(sampleN + 1);
      const wys = new Float64Array(sampleN + 1);
      for (let j = 0; j <= sampleN; j++) {
        const wy = gy + span - (j / sampleN) * (2 * span);
        wys[j] = wy;
        for (let i = 0; i <= sampleN; i++) {
          const wx = gx - span + (i / sampleN) * (2 * span);
          if (j === 0) wxs[i] = wx;
          const lp = quatRotateInvVec3(q, [wx - gx, wy - gy, -gz]);
          vals[j * (sampleN + 1) + i] = wormholeSdf(
            gen.shape,
            lp[0],
            lp[1],
            lp[2],
            r,
            gen.scale
          );
        }
      }

      const worldSegs: Seg2D[] = [];
      for (let j = 0; j < sampleN; j++) {
        for (let i = 0; i < sampleN; i++) {
          const idx = j * (sampleN + 1) + i;
          pushMarchingSquaresCell(
            worldSegs,
            wxs[i],
            wys[j],
            wxs[i + 1],
            wys[j + 1],
            vals[idx],
            vals[idx + 1],
            vals[idx + sampleN + 2],
            vals[idx + sampleN + 1],
            0
          );
        }
      }

      const segs: Seg2D[] = [];
      for (let sIdx = 0; sIdx < worldSegs.length; sIdx++) {
        const ws = worldSegs[sIdx];
        const p0 = worldToSvg(ws.x0, ws.y0);
        const p1 = worldToSvg(ws.x1, ws.y1);
        if (!p0 || !p1 || isHorizonJump(p0, p1)) continue;
        segs.push({ x0: p0[0], y0: p0[1], x1: p1[0], y1: p1[1] });
      }

      const rawCol =
        gen.fieldType === 1
          ? rgb255ToHex(theme.catastrophe.overlay2d.genCuspRgb)
          : gen.fieldType === 2
            ? rgb255ToHex(theme.catastrophe.overlay2d.genRepellerRgb)
            : rgb255ToHex(theme.catastrophe.overlay2d.genAttractorRgb);
      const col = resolveColor(rawCol, colorMode, 'accent');
      const d = segmentsToPathD(segs);
      if (d) {
        items.push(
          `    <path id="gen-${escapeXml(gen.id)}" d="${d}" fill="none" stroke="${col}" stroke-width="${fmt(
            1.6 * strokeScale
          )}" stroke-linejoin="round" />`
        );
        pathCount += 1;
      }
      const cPt = worldToSvg(gx, gy);
      if (cPt) {
        const [sx, sy] = cPt;
        items.push(
          `    <circle cx="${fmt(sx)}" cy="${fmt(sy)}" r="${fmt(3 * strokeScale)}" fill="${col}" />`
        );
        items.push(
          `    <text x="${fmt(sx + 6)}" y="${fmt(
            sy - 6
          )}" fill="${col}" font-family="ui-monospace, monospace" font-size="11" font-weight="600">${escapeXml(
            gen.name
          )}</text>`
        );
        pathCount += 2;
      }
    }
    pushLayer('generator-outlines', 'Fold Generators', items.join('\n'));
  }

  // 10. Painted Target Vector Field (SDF Mode)
  if (!isMetric && layers.paintedField && input.targetGrid.cells.size > 0) {
    const inShafts: string[] = [];
    const inHeads: string[] = [];
    const outShafts: string[] = [];
    const outHeads: string[] = [];
    for (const cell of input.targetGrid.cells.values()) {
      if (cell.weight < 0.02) continue;
      const mag = Math.hypot(cell.vx, cell.vy);
      if (mag < 0.05) continue;
      const pt = worldToSvg(cell.x, cell.y);
      if (!pt) continue;
      const [x0, y0] = pt;
      const lenPx = Math.min(28, mag * 6.5);
      const arrow = buildArrowSvgElements(
        x0,
        y0,
        x0 + (cell.vx / mag) * lenPx,
        y0 - (cell.vy / mag) * lenPx,
        6 * strokeScale,
        5 * strokeScale
      );
      if (!arrow) continue;
      if (cell.inBounds) {
        inShafts.push(arrow.shaft);
        inHeads.push(arrow.head);
      } else {
        outShafts.push(arrow.shaft);
        outHeads.push(arrow.head);
      }
    }
    const items: string[] = [];
    if (inShafts.length > 0) {
      const col = resolveColor(
        rgb255ToHex(theme.catastrophe.overlay2d.paintedInRgb),
        colorMode,
        'accent'
      );
      items.push(
        `    <path d="${inShafts.join('')}" fill="none" stroke="${col}" stroke-width="${fmt(
          1.3 * strokeScale
        )}" stroke-linecap="round" />`
      );
      items.push(`    <path d="${inHeads.join('')}" fill="${col}" />`);
      pathCount += 2;
    }
    if (outShafts.length > 0) {
      const col = resolveColor(
        rgb255ToHex(theme.catastrophe.overlay2d.paintedOutRgb),
        colorMode,
        'subtle'
      );
      items.push(
        `    <path d="${outShafts.join('')}" fill="none" stroke="${col}" stroke-width="${fmt(
          1.1 * strokeScale
        )}" stroke-opacity="0.6" stroke-linecap="round" />`
      );
      items.push(`    <path d="${outHeads.join('')}" fill="${col}" fill-opacity="0.6" />`);
      pathCount += 2;
    }
    pushLayer('painted-field', 'Painted Target Vector Field', items.join('\n'));
  }

  // 11. Active Particle Probes & Trails (SDF Mode)
  if (!isMetric && layers.particles && input.particles.length > 0) {
    const items: string[] = [];
    for (const p of input.particles) {
      const slot = ((p.universeIdx % 6) + 6) % 6;
      const palette = theme.catastrophe.overlay2d.regimeParticles[slot];
      const col = resolveColor(palette.core, colorMode, 'accent');
      if (p.trail.length >= 2) {
        let d = '';
        let prevPt: [number, number] | null = null;
        for (let k = 0; k < p.trail.length; k++) {
          const tPt = worldToSvg(p.trail[k].x, p.trail[k].y);
          if (!tPt) {
            prevPt = null;
            continue;
          }
          if (prevPt && !isHorizonJump(prevPt, tPt)) {
            d += `L${fmt(tPt[0])} ${fmt(tPt[1])}`;
          } else {
            d += `M${fmt(tPt[0])} ${fmt(tPt[1])}`;
          }
          prevPt = tPt;
        }
        const hPt = worldToSvg(p.x, p.y);
        if (hPt && prevPt && !isHorizonJump(prevPt, hPt)) {
          d += `L${fmt(hPt[0])} ${fmt(hPt[1])}`;
        }
        if (d) {
          items.push(
            `    <path d="${d}" fill="none" stroke="${col}" stroke-width="${fmt(
              1.4 * strokeScale
            )}" stroke-linecap="round" stroke-opacity="0.8" />`
          );
          pathCount += 1;
        }
      }
      const headPt = worldToSvg(p.x, p.y);
      if (headPt) {
        items.push(
          `    <circle cx="${fmt(headPt[0])}" cy="${fmt(headPt[1])}" r="${fmt(
            3.2 * strokeScale
          )}" fill="${col}" />`
        );
        pathCount += 1;
      }
    }
    pushLayer('particles', 'Particle Probes & Trails', items.join('\n'));
  }

  // 11b. Placed 3×3 Matrix Equations (Modulus Bands, Warped Grid, Folds, Zeros, Vectors, Origins)
  if (
    layers.matrixEquations !== false &&
    input.matrixEquations &&
    input.matrixEquations.length > 0
  ) {
    const paramVals = input.mathParameterValues ?? {};
    const eqItems: string[] = [];
    const bounds = {
      minX: cx - halfW * 1.4,
      maxX: cx + halfW * 1.4,
      minY: cy - halfH * 1.4,
      maxY: cy + halfH * 1.4,
    };

    for (const eq of input.matrixEquations) {
      if (!eq.visible) continue;
      const backend = getAlgebraBackend(eq.algebra);
      const compiled = backend.compileMatrix3x3(eq.matrix);
      if (compiled.hasErrors) continue;

      const eqCol = resolveColor(eq.color, colorMode, 'accent');
      const [ox, oy] = eq.origin;
      const maxR = eq.clipRadius !== null && eq.clipRadius > 0 ? eq.clipRadius : Math.max(halfW, halfH) * 1.2;

      // Modulus distance rings (origin-centered isolines)
      if (eq.layers.bands && eq.shading.enabled) {
        const spacing = Math.max(0.1, eq.shading.bandSpacing);
        let ringD = '';
        for (let r = spacing; r <= maxR + 1e-4; r += spacing) {
          const segs = 64;
          let prevPt: [number, number] | null = null;
          for (let s = 0; s <= segs; s++) {
            const ang = (s / segs) * PI2;
            const pt = worldToSvg(ox + Math.cos(ang) * r, oy + Math.sin(ang) * r);
            if (!pt) {
              prevPt = null;
              continue;
            }
            if (prevPt && !isHorizonJump(prevPt, pt)) {
              ringD += `L${fmt(pt[0])} ${fmt(pt[1])}`;
            } else {
              ringD += `M${fmt(pt[0])} ${fmt(pt[1])}`;
            }
            prevPt = pt;
          }
        }
        if (ringD) {
          eqItems.push(
            `    <path d="${ringD}" fill="none" stroke="${eqCol}" stroke-width="${fmt(
              0.9 * strokeScale
            )}" stroke-opacity="${fmt(Math.min(0.85, eq.shading.opacity * 1.15))}" />`
          );
          pathCount += 1;
        }
      }

      // Fold & Zero contours via marching squares
      if (eq.layers.folds || eq.layers.zeroCurves) {
        const contours = extractEquationContours(eq, compiled, paramVals, bounds, 40, 40);
        const segsToD = (segs: readonly { x0: number; y0: number; x1: number; y1: number }[]) => {
          let d = '';
          for (const s of segs) {
            const p0 = worldToSvg(s.x0, s.y0);
            const p1 = worldToSvg(s.x1, s.y1);
            if (!p0 || !p1 || isHorizonJump(p0, p1)) continue;
            d += `M${fmt(p0[0])} ${fmt(p0[1])}L${fmt(p1[0])} ${fmt(p1[1])}`;
          }
          return d;
        };

        if (eq.layers.folds && contours.foldSegments.length > 0) {
          const d = segsToD(contours.foldSegments);
          if (d) {
            eqItems.push(
              `    <path d="${d}" fill="none" stroke="${resolveColor(
                '#fbbf24',
                colorMode,
                'primary'
              )}" stroke-width="${fmt(1.8 * strokeScale)}" stroke-linecap="round" />`
            );
            pathCount += 1;
          }
        }

        if (eq.layers.zeroCurves) {
          const dxD = segsToD(contours.zeroXSegments);
          if (dxD) {
            eqItems.push(
              `    <path d="${dxD}" fill="none" stroke="${eqCol}" stroke-width="${fmt(
                1.2 * strokeScale
              )}" stroke-dasharray="5 4" stroke-opacity="0.82" />`
            );
            pathCount += 1;
          }
          const dyD = segsToD(contours.zeroYSegments);
          if (dyD) {
            eqItems.push(
              `    <path d="${dyD}" fill="none" stroke="${resolveColor(
                '#e2e8f0',
                colorMode,
                'secondary'
              )}" stroke-width="${fmt(1.1 * strokeScale)}" stroke-dasharray="2 4" stroke-opacity="0.72" />`
            );
            pathCount += 1;
          }
          for (const [ex, ey] of contours.equilibria) {
            const pt = worldToSvg(ex, ey);
            if (!pt) continue;
            eqItems.push(
              `    <circle cx="${fmt(pt[0])}" cy="${fmt(pt[1])}" r="${fmt(
                4 * strokeScale
              )}" fill="none" stroke="${eqCol}" stroke-width="${fmt(1.6 * strokeScale)}" />`
            );
            pathCount += 1;
          }
        }
      }

      // Origin Crosshair Marker
      const oPt = worldToSvg(ox, oy);
      if (oPt) {
        eqItems.push(
          `    <circle cx="${fmt(oPt[0])}" cy="${fmt(oPt[1])}" r="${fmt(
            6.5 * strokeScale
          )}" fill="none" stroke="${eqCol}" stroke-width="${fmt(1.6 * strokeScale)}" />`
        );
        eqItems.push(
          `    <path d="M${fmt(oPt[0] - 10)} ${fmt(oPt[1])}L${fmt(oPt[0] + 10)} ${fmt(
            oPt[1]
          )}M${fmt(oPt[0])} ${fmt(oPt[1] - 10)}L${fmt(oPt[0])} ${fmt(
            oPt[1] + 10
          )}" fill="none" stroke="${eqCol}" stroke-width="${fmt(1.2 * strokeScale)}" />`
        );
        pathCount += 2;
      }
    }

    if (eqItems.length > 0) {
      pushLayer('matrix-equations', 'Placed 3×3 Matrix Equations', eqItems.join('\n'));
    }
  }

  // 12. Calibrated Axis Rulers & Ticks
  if (layers.axisRulers) {
    const tickCol = resolveColor(rgb01ToHex(theme.catastrophe.gridAxis), colorMode, 'secondary');
    const items: string[] = [];
    const tickCountX = 8;
    const tickCountY = 6;
    const xLabel = input.axisDomains.x.label || 'X';
    const yLabel = input.axisDomains.y.label || 'Y';

    items.push(
      `    <line x1="0" y1="${fmt(height - 26)}" x2="${width}" y2="${fmt(
        height - 26
      )}" stroke="${tickCol}" stroke-width="${fmt(0.9 * strokeScale)}" stroke-opacity="0.6" />`
    );
    items.push(
      `    <line x1="${fmt(width - 54)}" y1="0" x2="${fmt(
        width - 54
      )}" y2="${height}" stroke="${tickCol}" stroke-width="${fmt(
        0.9 * strokeScale
      )}" stroke-opacity="0.6" />`
    );

    for (let i = 1; i < tickCountX; i++) {
      const t = i / tickCountX;
      const sx = t * width;
      const wx = cx - halfW + t * (2 * halfW);
      const realX = simToReal(wx, DEFAULT_CALIBRATION_SPAN, input.axisDomains.x);
      items.push(
        `    <line x1="${fmt(sx)}" y1="${fmt(height - 26)}" x2="${fmt(sx)}" y2="${fmt(
          height - 20
        )}" stroke="${tickCol}" stroke-width="1" />`
      );
      items.push(
        `    <text x="${fmt(sx)}" y="${fmt(
          height - 8
        )}" text-anchor="middle" fill="${tickCol}" font-family="ui-monospace, monospace" font-size="10">${escapeXml(
          formatAxisValue(realX, input.axisDomains.x)
        )}</text>`
      );
    }

    for (let j = 1; j < tickCountY; j++) {
      const t = j / tickCountY;
      const sy = t * height;
      const wy = cy + halfH - t * (2 * halfH);
      const realY = simToReal(wy, DEFAULT_CALIBRATION_SPAN, input.axisDomains.y);
      items.push(
        `    <line x1="${fmt(width - 54)}" y1="${fmt(sy)}" x2="${fmt(width - 48)}" y2="${fmt(
          sy
        )}" stroke="${tickCol}" stroke-width="1" />`
      );
      items.push(
        `    <text x="${fmt(width - 44)}" y="${fmt(
          sy + 3
        )}" text-anchor="start" fill="${tickCol}" font-family="ui-monospace, monospace" font-size="10">${escapeXml(
          formatAxisValue(realY, input.axisDomains.y)
        )}</text>`
      );
    }

    items.push(
      `    <text x="12" y="${fmt(
        height - 32
      )}" fill="${tickCol}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11" font-weight="600">${escapeXml(
        xLabel
      )}</text>`
    );
    items.push(
      `    <text x="${fmt(width - 60)}" y="18" text-anchor="end" fill="${tickCol}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11" font-weight="600">${escapeXml(
        yLabel
      )}</text>`
    );
    pathCount += tickCountX + tickCountY;
    pushLayer('axis-rulers', 'Calibrated Axis Rulers', items.join('\n'));
  }

  const svg = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `  <title>Catastrophe Lab Vector Export (${isMetric ? 'Metric Mode' : 'SDF Mode'})</title>`,
    ...svgGroups,
    `</svg>`,
  ].join('\n');

  return {
    svg,
    width,
    height,
    layerIds,
    pathCount,
    byteLength: new TextEncoder().encode(svg).byteLength,
  };
}

// ============================================================================
// 2. Wormhole Explorer Vector SVG Exporter (3D Curved Sky Grid + Cages + Path)
// ============================================================================

export function exportWormholeExplorerSvg(input: ExplorerVectorExportInput): VectorExportResult {
  const width = Math.max(320, Math.round(input.width));
  const height = Math.max(200, Math.round(input.height));
  const aspect = width / height;
  const strokeScale = Math.max(0.25, Math.min(4, input.strokeScale));
  const { theme, colorMode, layers, graph } = input;
  const safeQuat = normalizeQuaternion(input.cameraQuaternion);
  const startUniverse = Math.max(
    0,
    Math.min(Math.max(0, graph.universes.length - 1), Math.round(input.activeUniverseIndex))
  );

  const svgGroups: string[] = [];
  const layerIds: string[] = [];
  let pathCount = 0;

  const pushLayer = (id: string, label: string, body: string) => {
    if (!body.trim()) return;
    layerIds.push(id);
    svgGroups.push(`  <g id="${escapeXml(id)}" data-layer="${escapeXml(label)}">\n${body}\n  </g>`);
  };

  // 1. Optional Solid Background
  if (!input.transparentBackground) {
    const bgHex =
      colorMode === 'ink-dark'
        ? '#ffffff'
        : colorMode === 'ink-light'
          ? '#020617'
          : theme.wormhole.skyBgHex;
    pushLayer(
      'background',
      'Background',
      `    <rect x="0" y="0" width="${width}" height="${height}" fill="${bgHex}" />`
    );
    pathCount += 1;
  }

  // Raymarch the 3D screen lattice if any ray-traced layer is active
  const includeSelfReflection = Boolean(layers.selfReflection);
  const needRayGrid =
    layers.diagnosticRegions ||
    layers.skyGrid ||
    layers.throatSilhouettes ||
    includeSelfReflection;
  const nx = getDetailGridCols(input.detail);
  const ny = Math.max(32, Math.round(nx / aspect));
  const stride = nx + 1;
  const vertCount = (nx + 1) * (ny + 1);

  const xs = new Float64Array(nx + 1);
  const ys = new Float64Array(ny + 1);
  for (let i = 0; i <= nx; i++) xs[i] = (i / nx) * width;
  for (let j = 0; j <= ny; j++) ys[j] = (j / ny) * height;

  const uvU = new Float64Array(vertCount);
  const uvV = new Float64Array(vertCount);
  const universeIds = new Int32Array(vertCount);
  const crossingArr = new Int32Array(vertCount);
  const regionKey = new Int32Array(vertCount);
  const selfMarkerArr = new Int32Array(vertCount);

  if (needRayGrid) {
    const mv = compileCpuMultiverse(graph);
    const maxSteps = Math.min(Math.max(input.maxSteps, 32), 120);
    const maxCrossings = Math.max(input.maxCrossings, 1);

    for (let j = 0; j <= ny; j++) {
      const ndcY = 1 - (j / ny) * 2;
      const sy = ndcY * TAN_HALF_FOV;
      for (let i = 0; i <= nx; i++) {
        const ndcX = (i / nx) * 2 - 1;
        const sx = ndcX * aspect * TAN_HALF_FOV;
        const invLen = 1 / Math.hypot(sx, sy, -1);
        const worldRay = quatRotateVec3(safeQuat, [sx * invLen, sy * invLen, -invLen]);
        const res = traceCpuRay(
          mv,
          input.cameraPosition,
          worldRay,
          startUniverse,
          false,
          maxSteps,
          maxCrossings,
          includeSelfReflection
            ? {
                enabled: true,
                cameraPosition: input.cameraPosition,
                cameraQuaternion: safeQuat,
                stopOnHit: false,
              }
            : undefined
        );
        const idx = j * stride + i;
        universeIds[idx] = res.universeIdx;
        crossingArr[idx] = res.hitBounceCap ? 99 : res.crossings;
        regionKey[idx] = res.hitBounceCap ? -1 : res.universeIdx * 64 + res.crossings;
        selfMarkerArr[idx] = res.selfMarkerPart;
        const rot = mv.universeRots[res.universeIdx] ?? [0, 0];
        const [u, v] = directionToEquirectUv(res.finalRay, rot);
        uvU[idx] = u;
        uvV[idx] = v;
      }
    }
  }

  // 2. Diagnostic Phase Regions Layer (optional flat pastel regions per universe + crossing count)
  if (layers.diagnosticRegions && colorMode === 'theme') {
    const rectsByColor = new Map<string, string[]>();
    const bounceHex = rgb01ToHex(theme.wormhole.diagnosticBounceCap);
    const cw = width / nx;
    const ch = height / ny;

    for (let j = 0; j < ny; j++) {
      const y = ys[j];
      let runStart = -1;
      let runColor = '';

      const flushRun = (endIdx: number) => {
        if (runStart < 0 || !runColor) return;
        let list = rectsByColor.get(runColor);
        if (!list) {
          list = [];
          rectsByColor.set(runColor, list);
        }
        const rx = xs[runStart];
        const rw = (endIdx - runStart) * cw + 0.35;
        list.push(`M${fmt(rx)} ${fmt(y)}h${fmt(rw)}v${fmt(ch + 0.35)}h${fmt(-rw)}Z`);
        runStart = -1;
        runColor = '';
      };

      for (let i = 0; i < nx; i++) {
        const idx = j * stride + i;
        const cr = crossingArr[idx];
        const uIdx = universeIds[idx];
        const slot = (((uIdx + cr * 2) % 6) + 6) % 6;
        const cellColor =
          cr >= 99 ? bounceHex : rgb01ToHex(theme.wormhole.diagnosticRegions[slot]);
        if (cellColor !== runColor) {
          flushRun(i);
          runStart = i;
          runColor = cellColor;
        }
      }
      flushRun(nx);
    }

    const lines: string[] = [];
    for (const [fill, dList] of rectsByColor.entries()) {
      lines.push(`    <path d="${dList.join('')}" fill="${fill}" fill-opacity="0.55" />`);
      pathCount += 1;
    }
    pushLayer('diagnostic-regions', 'Diagnostic Phase Regions', lines.join('\n'));
  }

  // 3. Curved Distorted Sky Grid (per-universe longitude meridians + latitude parallels!)
  if (layers.skyGrid) {
    // Group segments by (universeIdx, color, axis) so every universe & per-line override gets its own clean `<path>`
    const buckets = new Map<string, { color: string; strokeW: number; segs: Seg2D[] }>();
    const getBucket = (key: string, color: string, strokeW: number) => {
      let b = buckets.get(key);
      if (!b) {
        b = { color, strokeW, segs: [] };
        buckets.set(key, b);
      }
      return b;
    };

    for (let j = 0; j < ny; j++) {
      const y0 = ys[j];
      const y1 = ys[j + 1];
      for (let i = 0; i < nx; i++) {
        const i00 = j * stride + i;
        const rk = regionKey[i00];
        if (
          rk < 0 ||
          regionKey[i00 + 1] !== rk ||
          regionKey[i00 + stride] !== rk ||
          regionKey[i00 + stride + 1] !== rk
        ) {
          continue;
        }
        const uIdx = universeIds[i00];
        const uNode = graph.universes[uIdx];
        if (!uNode) continue;

        const cols = Math.max(1, Math.round(uNode.gridCols || 18));
        const rows = Math.max(1, Math.round(uNode.gridRows || 9));
        const x0 = xs[i];
        const x1 = xs[i + 1];

        // Longitude lines: unwrap periodic u in [0, cols) relative to corner 00
        const u00 = uvU[i00] * cols;
        const unwrap = (val: number) => {
          const d = val - u00;
          return u00 + d - Math.round(d / cols) * cols;
        };
        const u10 = unwrap(uvU[i00 + 1] * cols);
        const u11 = unwrap(uvU[i00 + stride + 1] * cols);
        const u01 = unwrap(uvU[i00 + stride] * cols);
        const minU = Math.min(u00, u10, u11, u01);
        const maxU = Math.max(u00, u10, u11, u01);

        if (maxU - minU < 2.4) {
          const kLo = Math.ceil(minU);
          const kHi = Math.floor(maxU);
          for (let k = kLo; k <= kHi; k++) {
            const lonIdx = ((k % cols) + cols) % cols;
            const overrideHex = uNode.gridLonOverrides?.[lonIdx];
            const rawHex = overrideHex || uNode.gridVerticalColor || '#38bdf8';
            const col = resolveColor(
              rawHex,
              colorMode,
              uIdx === startUniverse ? 'primary' : 'accent'
            );
            const bucket = getBucket(
              `u${uIdx}-lon-${col}`,
              col,
              (overrideHex ? 1.35 : 0.95) * strokeScale
            );
            pushMarchingSquaresCell(bucket.segs, x0, y0, x1, y1, u00, u10, u11, u01, k);
          }
        }

        // Latitude lines: v in [0, rows]
        const v00 = uvV[i00] * rows;
        const v10 = uvV[i00 + 1] * rows;
        const v11 = uvV[i00 + stride + 1] * rows;
        const v01 = uvV[i00 + stride] * rows;
        const minV = Math.min(v00, v10, v11, v01);
        const maxV = Math.max(v00, v10, v11, v01);

        if (maxV - minV < 2.4) {
          const mLo = Math.max(1, Math.ceil(minV));
          const mHi = Math.min(rows - 1, Math.floor(maxV));
          for (let m = mLo; m <= mHi; m++) {
            const overrideHex = uNode.gridLatOverrides?.[m];
            const rawHex = overrideHex || uNode.gridHorizontalColor || '#c084fc';
            const col = resolveColor(
              rawHex,
              colorMode,
              uIdx === startUniverse ? 'secondary' : 'accent'
            );
            const bucket = getBucket(
              `u${uIdx}-lat-${col}`,
              col,
              (overrideHex ? 1.35 : 0.9) * strokeScale
            );
            pushMarchingSquaresCell(bucket.segs, x0, y0, x1, y1, v00, v10, v11, v01, m);
          }
        }
      }
    }

    const lines: string[] = [];
    for (const [key, b] of buckets.entries()) {
      const d = segmentsToPathD(b.segs);
      if (!d) continue;
      lines.push(
        `    <path id="sky-${escapeXml(key.replace(/[^a-zA-Z0-9_-]/g, ''))}" d="${d}" fill="none" stroke="${
          b.color
        }" stroke-width="${fmt(b.strokeW)}" stroke-linecap="round" stroke-linejoin="round" />`
      );
      pathCount += 1;
    }
    pushLayer('sky-grid', 'Distorted Sky Wireframe Grid', lines.join('\n'));
  }

  // 4. Wormhole Throat Silhouettes & Einstein Horizon Rings
  if (layers.throatSilhouettes) {
    const primarySegs = extractLabelBoundarySegments(
      nx,
      ny,
      xs,
      ys,
      crossingArr,
      (a, b) => (a === 0) !== (b === 0)
    );
    const secondarySegs = extractLabelBoundarySegments(
      nx,
      ny,
      xs,
      ys,
      regionKey,
      (a, b) => a !== b && a >= 0 && b >= 0
    );

    const rimCol = resolveColor(
      rgb01ToHex(theme.wormhole.diagnosticFoldGlow),
      colorMode,
      'accent'
    );
    const subCol = resolveColor(
      rgb01ToHex(theme.wormhole.diagnosticFoldCore),
      colorMode,
      'secondary'
    );
    const lines: string[] = [];
    const dSec = segmentsToPathD(secondarySegs);
    const dPrim = segmentsToPathD(primarySegs);
    if (dSec) {
      lines.push(
        `    <path id="einstein-rings" d="${dSec}" fill="none" stroke="${subCol}" stroke-width="${fmt(
          1.05 * strokeScale
        )}" stroke-opacity="0.72" stroke-linecap="round" stroke-linejoin="round" />`
      );
      pathCount += 1;
    }
    if (dPrim) {
      lines.push(
        `    <path id="throat-rims" d="${dPrim}" fill="none" stroke="${rimCol}" stroke-width="${fmt(
          1.75 * strokeScale
        )}" stroke-linecap="round" stroke-linejoin="round" />`
      );
      pathCount += 1;
    }
    pushLayer('throat-silhouettes', 'Wormhole Throat Silhouettes & Rings', lines.join('\n'));
  }

  // Exact perspective projection matching wormholeShader.ts camera space (-Z forward)
  const NEAR_CLIP = 0.05;
  const projectWorldPoint = (
    p: readonly [number, number, number]
  ): [number, number, number] => {
    const rel: [number, number, number] = [
      p[0] - input.cameraPosition[0],
      p[1] - input.cameraPosition[1],
      p[2] - input.cameraPosition[2],
    ];
    return quatRotateInvVec3(safeQuat, rel);
  };

  const camToSvg = (cx3: number, cy3: number, cz3: number): [number, number] => {
    const depth = Math.max(-cz3, NEAR_CLIP);
    const ndcX = cx3 / (depth * aspect * TAN_HALF_FOV);
    const ndcY = cy3 / (depth * TAN_HALF_FOV);
    return [(ndcX * 0.5 + 0.5) * width, (0.5 - ndcY * 0.5) * height];
  };

  const projectWorldSegment = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number
  ): Seg2D | null => {
    let a = projectWorldPoint([ax, ay, az]);
    let b = projectWorldPoint([bx, by, bz]);
    const aBehind = a[2] > -NEAR_CLIP;
    const bBehind = b[2] > -NEAR_CLIP;
    if (aBehind && bBehind) return null;
    if (aBehind || bBehind) {
      const t = (-NEAR_CLIP - a[2]) / (b[2] - a[2]);
      const clipped: [number, number, number] = [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        -NEAR_CLIP,
      ];
      if (aBehind) a = clipped;
      else b = clipped;
    }
    const [x0, y0] = camToSvg(a[0], a[1], a[2]);
    const [x1, y1] = camToSvg(b[0], b[1], b[2]);
    // Skip segments wildly offscreen
    const pad = Math.max(width, height) * 2;
    if (
      (x0 < -pad && x1 < -pad) ||
      (x0 > width + pad && x1 > width + pad) ||
      (y0 < -pad && y1 < -pad) ||
      (y0 > height + pad && y1 > height + pad)
    ) {
      return null;
    }
    return { x0, y0, x1, y1 };
  };

  // 5. 3D Wireframe Placement Cages Layer
  if (layers.wireframeCages) {
    const cages = extractUniverseWireframeSegments(graph, startUniverse);
    const cageCol = resolveColor(intToHex(theme.wormhole.overlay3d.normal), colorMode, 'primary');
    const axisCol = resolveColor(
      intToHex(theme.wormhole.overlay3d.axisNormal),
      colorMode,
      'subtle'
    );
    const items: string[] = [];

    for (const item of cages) {
      const projectedCage: Seg2D[] = [];
      for (const s of item.cageSegments) {
        const seg = projectWorldSegment(s[0], s[1], s[2], s[3], s[4], s[5]);
        if (seg) projectedCage.push(seg);
      }
      const projectedAxes: Seg2D[] = [];
      for (const s of item.axisSegments) {
        const seg = projectWorldSegment(s[0], s[1], s[2], s[3], s[4], s[5]);
        if (seg) projectedAxes.push(seg);
      }
      const dCage = segmentsToPathD(projectedCage);
      const dAxis = segmentsToPathD(projectedAxes);
      if (dCage) {
        items.push(
          `    <path id="cage-${escapeXml(item.wormholeId)}-${item.end}" d="${dCage}" fill="none" stroke="${cageCol}" stroke-width="${fmt(
            1.1 * strokeScale
          )}" stroke-opacity="0.72" stroke-linecap="round" />`
        );
        pathCount += 1;
      }
      if (dAxis) {
        items.push(
          `    <path id="axis-${escapeXml(item.wormholeId)}-${item.end}" d="${dAxis}" fill="none" stroke="${axisCol}" stroke-width="${fmt(
            1.0 * strokeScale
          )}" stroke-opacity="0.65" stroke-linecap="round" />`
        );
        pathCount += 1;
      }
    }
    pushLayer('wireframe-cages', '3D Wireframe Placement Cages', items.join('\n'));
  }

  // 6. Camera Animation Path & Keyframe Markers
  if (layers.animationPath && input.keyframes.length >= 2) {
    const timeline = buildMultiverseTimeline(input.keyframes, graph, input.interpolationMode, {
      slowAtThroat: input.slowAtThroat,
    });
    const polylines = sampleTimelinePathInUniverse(timeline, startUniverse, 40);
    const pathCol = resolveColor(
      intToHex(theme.wormhole.overlay3d.cameraPath),
      colorMode,
      'accent'
    );
    const items: string[] = [];
    const segs: Seg2D[] = [];

    for (const poly of polylines) {
      for (let k = 0; k + 1 < poly.length; k++) {
        const a = poly[k];
        const b = poly[k + 1];
        const seg = projectWorldSegment(a[0], a[1], a[2], b[0], b[1], b[2]);
        if (seg) segs.push(seg);
      }
    }
    const dPath = segmentsToPathD(segs);
    if (dPath) {
      items.push(
        `    <path id="camera-trajectory" d="${dPath}" fill="none" stroke="${pathCol}" stroke-width="${fmt(
          1.75 * strokeScale
        )}" stroke-dasharray="6 4" stroke-linecap="round" />`
      );
      pathCount += 1;
    }

    input.keyframes.forEach((kf, idx) => {
      if (kf.room !== startUniverse) return;
      const cp = projectWorldPoint(kf.position);
      if (cp[2] > -NEAR_CLIP) return;
      const [sx, sy] = camToSvg(cp[0], cp[1], cp[2]);
      const col =
        idx === 0
          ? resolveColor(intToHex(theme.wormhole.overlay3d.keyframeStart), colorMode, 'accent')
          : idx === input.keyframes.length - 1
            ? resolveColor(intToHex(theme.wormhole.overlay3d.keyframeEnd), colorMode, 'accent')
            : resolveColor(intToHex(theme.wormhole.overlay3d.keyframeMid), colorMode, 'primary');
      items.push(
        `    <circle cx="${fmt(sx)}" cy="${fmt(sy)}" r="${fmt(
          4.2 * strokeScale
        )}" fill="${col}" />`
      );
      pathCount += 1;
    });

    pushLayer('animation-path', 'Camera Animation Path', items.join('\n'));
  }

  // 7. Observer Self-Reflection 3D Square Marker Layer (frame + top up-notch + -Z forward gaze arrow)
  if (includeSelfReflection) {
    const cw = width / nx;
    const ch = height / ny;
    const frameFills: string[] = [];
    const forwardFills: string[] = [];

    for (let j = 0; j < ny; j++) {
      const y = ys[j];
      let runStart = -1;
      let runKind = 0; // 1 = frame/notch, 2 = forward arrow

      const flush = (endIdx: number) => {
        if (runStart < 0 || runKind === 0) return;
        const rx = xs[runStart];
        const rw = (endIdx - runStart) * cw + 0.35;
        const rectPath = `M${fmt(rx)} ${fmt(y)}h${fmt(rw)}v${fmt(ch + 0.35)}h${fmt(-rw)}Z`;
        if (runKind === 2) forwardFills.push(rectPath);
        else frameFills.push(rectPath);
        runStart = -1;
        runKind = 0;
      };

      for (let i = 0; i < nx; i++) {
        const part = selfMarkerArr[j * stride + i];
        const kind = part === 2 ? 2 : part > 0 ? 1 : 0;
        if (kind !== runKind) {
          flush(i);
          if (kind !== 0) {
            runStart = i;
            runKind = kind;
          }
        }
      }
      flush(nx);
    }

    const frameEdges = extractLabelBoundarySegments(
      nx,
      ny,
      xs,
      ys,
      selfMarkerArr,
      (a, b) => (a === 1 || a === 3) !== (b === 1 || b === 3)
    );
    const forwardEdges = extractLabelBoundarySegments(
      nx,
      ny,
      xs,
      ys,
      selfMarkerArr,
      (a, b) => (a === 2) !== (b === 2)
    );

    const frameCol = resolveColor(
      rgb01ToHex(theme.catastrophe.arrowFlat),
      colorMode,
      'primary'
    );
    const forwardCol = resolveColor(
      rgb01ToHex(theme.catastrophe.foldGlow),
      colorMode,
      'accent'
    );

    const items: string[] = [];
    if (frameFills.length > 0) {
      items.push(
        `    <path id="self-reflection-frame-fill" d="${frameFills.join('')}" fill="${frameCol}" fill-opacity="0.32" />`
      );
      pathCount += 1;
    }
    const dFrame = segmentsToPathD(frameEdges);
    if (dFrame) {
      items.push(
        `    <path id="self-reflection-frame" d="${dFrame}" fill="none" stroke="${frameCol}" stroke-width="${fmt(
          1.45 * strokeScale
        )}" stroke-linecap="round" stroke-linejoin="round" />`
      );
      pathCount += 1;
    }
    if (forwardFills.length > 0) {
      items.push(
        `    <path id="self-reflection-forward-fill" d="${forwardFills.join('')}" fill="${forwardCol}" fill-opacity="0.45" />`
      );
      pathCount += 1;
    }
    const dForward = segmentsToPathD(forwardEdges);
    if (dForward) {
      items.push(
        `    <path id="self-reflection-forward" d="${dForward}" fill="none" stroke="${forwardCol}" stroke-width="${fmt(
          1.55 * strokeScale
        )}" stroke-linecap="round" stroke-linejoin="round" />`
      );
      pathCount += 1;
    }

    pushLayer('self-reflection', 'Observer Self-Reflection', items.join('\n'));
  }

  const svg = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `  <title>Wormhole Explorer Vector Export</title>`,
    ...svgGroups,
    `</svg>`,
  ].join('\n');

  return {
    svg,
    width,
    height,
    layerIds,
    pathCount,
    byteLength: new TextEncoder().encode(svg).byteLength,
  };
}

// ============================================================================
// Download & Rasterization Helpers
// ============================================================================

export function triggerSvgFileDownload(svg: string, filenamePrefix: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `${filenamePrefix}-${stamp}.svg`;
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export async function triggerPngFromSvgDownload(
  svg: string,
  width: number,
  height: number,
  filenamePrefix: string,
  scale: number = 2
): Promise<string> {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to rasterize SVG to PNG.'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('PNG encoding failed.'))),
        'image/png'
      );
    });

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `${filenamePrefix}-${stamp}.png`;
    const pngUrl = URL.createObjectURL(pngBlob);
    const a = document.createElement('a');
    a.href = pngUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
    return filename;
  } finally {
    URL.revokeObjectURL(url);
  }
}
