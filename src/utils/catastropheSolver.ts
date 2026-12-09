import { WORLD_ANCHOR_MAX, WORLD_ANCHOR_MIN } from './catastropheDomain.ts';
import {
  compileMouthsForUniverse,
  evalCompiledMouths2D,
} from './catastropheParticles.ts';
import {
  eulerDegFromQuaternion,
  quaternionFromEulerDeg,
  type MouthFieldType,
  type MultiverseGraph,
  type WormholeEdge,
} from './wormholeMultiverse.ts';
import type { WormholeShapeId } from './wormholeSdf.ts';

export const TARGET_VECTOR_GRID_SIZE = 20;

export interface PaintedVectorCell {
  ix: number;
  iy: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  weight: number;
  inBounds: boolean;
}

export interface TargetVectorGrid {
  size: number;
  simMin: number;
  simMax: number;
  cellSize: number;
  vx: Float32Array;
  vy: Float32Array;
  weight: Float32Array;
  cells: Map<string, PaintedVectorCell>;
}

export interface SparseTargetSample {
  x: number;
  y: number;
  vx: number;
  vy: number;
  weight: number;
}

export type BrushFalloffProfile =
  | 'parabolic'
  | 'hemispherical'
  | 'sharp'
  | 'exponential'
  | 'constant';

export interface BrushFalloffMeta {
  id: BrushFalloffProfile;
  label: string;
  shortLabel: string;
  description: string;
}

export const BRUSH_FALLOFF_PROFILES: readonly BrushFalloffMeta[] = [
  {
    id: 'parabolic',
    label: 'Parabolic (Smooth)',
    shortLabel: 'Parabolic',
    description: 'f(d) = (1 − d²)² — soft feathered edge',
  },
  {
    id: 'hemispherical',
    label: 'Hemispherical (Sphere)',
    shortLabel: 'Sphere',
    description: 'f(d) = √(1 − d²) — broad dome-like push',
  },
  {
    id: 'sharp',
    label: 'Sharp',
    shortLabel: 'Sharp',
    description: 'f(d) = (1 − d)³ — tight concentrated peak',
  },
  {
    id: 'exponential',
    label: 'Exponential',
    shortLabel: 'Exp',
    description: 'f(d) = exp(−4.5 d²) — Gaussian-style decay',
  },
  {
    id: 'constant',
    label: 'Constant (Flat)',
    shortLabel: 'Constant',
    description: 'f(d) = 1.0 — uniform push across brush',
  },
];

export type SolverSeedMode = 'optimize-existing' | 'auto-seed';

export type SolverPace = 'cinematic' | 'normal' | 'fast';

export interface SolverPaceConfig {
  id: SolverPace;
  label: string;
  initialBudget: number;
  targetBudget: number;
  rampDurationSec: number;
  smoothSpeed: number;
  settleSpeed: number;
}

export const SOLVER_PACE_OPTIONS: readonly SolverPaceConfig[] = [
  {
    id: 'cinematic',
    label: 'Cinematic',
    initialBudget: 4,
    targetBudget: 16,
    rampDurationSec: 2.2,
    smoothSpeed: 4.5,
    settleSpeed: 10.0,
  },
  {
    id: 'normal',
    label: 'Normal',
    initialBudget: 6,
    targetBudget: 26,
    rampDurationSec: 1.8,
    smoothSpeed: 8.5,
    settleSpeed: 13.0,
  },
  {
    id: 'fast',
    label: 'Fast',
    initialBudget: 12,
    targetBudget: 42,
    rampDurationSec: 0.9,
    smoothSpeed: 16.0,
    settleSpeed: 18.0,
  },
];

export const SOLVER_PACE_CONFIGS: Record<SolverPace, SolverPaceConfig> = {
  cinematic: SOLVER_PACE_OPTIONS[0],
  normal: SOLVER_PACE_OPTIONS[1],
  fast: SOLVER_PACE_OPTIONS[2],
};

export interface SolverStepResult {
  improved: boolean;
  bestGraph: MultiverseGraph;
  bestError: number;
  currentError: number;
  evaluations: number;
  temperature: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Evaluates the Blender-style brush falloff weight f(d) for normalized
 * radial distance d = clamp(dist / brushRadius, 0, 1).
 */
export function evaluateBrushFalloff(
  dNorm: number,
  profile: BrushFalloffProfile = 'parabolic'
): number {
  const d = clamp(dNorm, 0, 1);
  switch (profile) {
    case 'hemispherical':
      return Math.sqrt(Math.max(0, 1 - d * d));
    case 'sharp': {
      const t = 1 - d;
      return t * t * t;
    }
    case 'exponential':
      return Math.exp(-4.5 * d * d);
    case 'constant':
      return 1.0;
    case 'parabolic':
    default: {
      const t = 1 - d * d;
      return t * t;
    }
  }
}

/**
 * Returns the normalized radius d in (0, 1] where f(d) = 0.5, used to draw
 * an intuitive falloff preview ring inside the live brush reticle.
 */
export function getFalloffHalfPowerRadius(profile: BrushFalloffProfile): number {
  switch (profile) {
    case 'hemispherical':
      return Math.sqrt(0.75); // ~0.866
    case 'sharp':
      return 1 - Math.cbrt(0.5); // ~0.206
    case 'exponential':
      return Math.sqrt(Math.log(2) / 4.5); // ~0.392
    case 'constant':
      return 0.96;
    case 'parabolic':
    default:
      return Math.sqrt(1 - Math.SQRT1_2); // ~0.541
  }
}

/**
 * Computes the per-frame trial budget with a smooth gentle ramp-up during the
 * initial ~1–2 seconds so early large-scale SDF migrations stay fluid and watchable.
 */
export function computeSolverFrameBudget(
  elapsedSec: number,
  pace: SolverPace
): number {
  const cfg = SOLVER_PACE_CONFIGS[pace] ?? SOLVER_PACE_CONFIGS.normal;
  const t = clamp(elapsedSec / Math.max(cfg.rampDurationSec, 0.1), 0, 1);
  const smooth = t * t * (3 - 2 * t);
  return Math.max(
    1,
    Math.round(cfg.initialBudget + (cfg.targetBudget - cfg.initialBudget) * smooth)
  );
}

/**
 * Exact shortest-arc spherical linear interpolation (SLERP) between two unit
 * quaternions [x, y, z, w]. Ensures orientations glide smoothly without flipping.
 */
export function slerpQuat4(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
  t: number
): [number, number, number, number] {
  const u = clamp(t, 0, 1);
  let bx = b[0];
  let by = b[1];
  let bz = b[2];
  let bw = b[3];
  let dot = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;

  // Shortest-arc flip so rotation never takes the long way around
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }

  let rx: number;
  let ry: number;
  let rz: number;
  let rw: number;

  if (dot > 0.9995) {
    rx = a[0] + (bx - a[0]) * u;
    ry = a[1] + (by - a[1]) * u;
    rz = a[2] + (bz - a[2]) * u;
    rw = a[3] + (bw - a[3]) * u;
  } else {
    const theta0 = Math.acos(clamp(dot, -1, 1));
    const sinTheta0 = Math.sin(theta0);
    const theta = theta0 * u;
    const s0 = Math.sin(theta0 - theta) / sinTheta0;
    const s1 = Math.sin(theta) / sinTheta0;
    rx = a[0] * s0 + bx * s1;
    ry = a[1] * s0 + by * s1;
    rz = a[2] * s0 + bz * s1;
    rw = a[3] * s0 + bw * s1;
  }

  const len = Math.hypot(rx, ry, rz, rw);
  if (len > 1e-8) {
    return [rx / len, ry / len, rz / len, rw / len];
  }
  return [0, 0, 0, 1];
}

export interface InterpolatedGraphResult {
  graph: MultiverseGraph;
  maxDelta: number;
}

/**
 * Frame-rate independent exponential smoothing of visual SDF generator states
 * toward the solver's best-known graph (lerp for position/radius/scale/gravity,
 * shortest-arc slerp for quaternion orientation).
 */
export function interpolateCatastropheGraphs(
  visual: MultiverseGraph,
  target: MultiverseGraph,
  dtSeconds: number,
  smoothSpeed: number
): InterpolatedGraphResult {
  if (visual.wormholes.length !== target.wormholes.length) {
    return { graph: target, maxDelta: 0 };
  }
  for (let i = 0; i < visual.wormholes.length; i++) {
    if (visual.wormholes[i].id !== target.wormholes[i].id) {
      return { graph: target, maxDelta: 0 };
    }
  }

  const alpha = clamp(1 - Math.exp(-Math.max(smoothSpeed, 0.1) * Math.max(dtSeconds, 0)), 0, 1);
  let maxDelta = 0;

  const wormholes: WormholeEdge[] = target.wormholes.map((tWh, i) => {
    const vWh = visual.wormholes[i];

    const vPos = vWh.mouthA.position;
    const tPos = tWh.mouthA.position;
    const nx = vPos[0] + (tPos[0] - vPos[0]) * alpha;
    const ny = vPos[1] + (tPos[1] - vPos[1]) * alpha;
    const nz = vPos[2] + (tPos[2] - vPos[2]) * alpha;
    const posDiff = Math.hypot(tPos[0] - nx, tPos[1] - ny, tPos[2] - nz);
    if (posDiff > maxDelta) maxDelta = posDiff;

    const nRadius = vWh.radius + (tWh.radius - vWh.radius) * alpha;
    const radDiff = Math.abs(tWh.radius - nRadius);
    if (radDiff > maxDelta) maxDelta = radDiff;

    const nsx = vWh.scale[0] + (tWh.scale[0] - vWh.scale[0]) * alpha;
    const nsy = vWh.scale[1] + (tWh.scale[1] - vWh.scale[1]) * alpha;
    const nsz = vWh.scale[2] + (tWh.scale[2] - vWh.scale[2]) * alpha;
    const scaleDiff = Math.hypot(tWh.scale[0] - nsx, tWh.scale[1] - nsy, tWh.scale[2] - nsz);
    if (scaleDiff > maxDelta) maxDelta = scaleDiff;

    const nGrav = vWh.gravityRatio + (tWh.gravityRatio - vWh.gravityRatio) * alpha;
    const gravDiff = Math.abs(tWh.gravityRatio - nGrav);
    if (gravDiff > maxDelta) maxDelta = gravDiff;

    const nQuat = slerpQuat4(vWh.mouthA.quaternion, tWh.mouthA.quaternion, alpha);
    const qDot = Math.abs(
      nQuat[0] * tWh.mouthA.quaternion[0] +
        nQuat[1] * tWh.mouthA.quaternion[1] +
        nQuat[2] * tWh.mouthA.quaternion[2] +
        nQuat[3] * tWh.mouthA.quaternion[3]
    );
    const angleDiff = 2 * Math.acos(clamp(qDot, 0, 1));
    if (angleDiff > maxDelta) maxDelta = angleDiff;

    const pos: [number, number, number] = [nx, ny, nz];
    return {
      ...tWh,
      radius: nRadius,
      scale: [nsx, nsy, nsz],
      gravityRatio: nGrav,
      mouthA: {
        ...tWh.mouthA,
        position: pos,
        quaternion: nQuat,
      },
      mouthB: {
        ...tWh.mouthB,
        position: [...pos],
        quaternion: [...nQuat],
      },
    };
  });

  return {
    graph: {
      universes: target.universes,
      wormholes,
    },
    maxDelta,
  };
}

export function createTargetVectorGrid(
  size: number = TARGET_VECTOR_GRID_SIZE,
  simMin: number = WORLD_ANCHOR_MIN,
  simMax: number = WORLD_ANCHOR_MAX
): TargetVectorGrid {
  const n = Math.max(4, Math.round(size));
  const len = n * n;
  const span = simMax - simMin;
  return {
    size: n,
    simMin,
    simMax,
    cellSize: span / n,
    vx: new Float32Array(len),
    vy: new Float32Array(len),
    weight: new Float32Array(len),
    cells: new Map<string, PaintedVectorCell>(),
  };
}

export function clearTargetVectorGrid(grid: TargetVectorGrid): void {
  grid.vx.fill(0);
  grid.vy.fill(0);
  grid.weight.fill(0);
  grid.cells.clear();
}

export function getGridCellCenter(
  grid: TargetVectorGrid,
  ix: number,
  iy: number
): [number, number] {
  return [
    grid.simMin + (ix + 0.5) * grid.cellSize,
    grid.simMin + (iy + 0.5) * grid.cellSize,
  ];
}

export function isCellInCalcBounds(
  grid: TargetVectorGrid,
  ix: number,
  iy: number
): boolean {
  return ix >= 0 && ix < grid.size && iy >= 0 && iy < grid.size;
}

/**
 * Counts painted cells inside the active calculation bounding box [simMin, simMax].
 */
export function countPaintedCells(
  grid: TargetVectorGrid,
  minWeight: number = 0.02
): number {
  let count = 0;
  for (const cell of grid.cells.values()) {
    if (cell.inBounds && cell.weight >= minWeight) count += 1;
  }
  return count;
}

/**
 * Counts painted cells outside the calculation bounding box (visible on canvas
 * but excluded from Inverse SDF Solver optimization).
 */
export function countExcludedPaintedCells(
  grid: TargetVectorGrid,
  minWeight: number = 0.02
): number {
  let count = 0;
  for (const cell of grid.cells.values()) {
    if (!cell.inBounds && cell.weight >= minWeight) count += 1;
  }
  return count;
}

/**
 * Extracts only in-bounds painted cells inside [simMin, simMax] for the solver.
 * Cells painted outside the bounding box are intentionally excluded.
 */
export function extractSparseTargets(
  grid: TargetVectorGrid,
  minWeight: number = 0.02
): SparseTargetSample[] {
  const samples: SparseTargetSample[] = [];
  for (const cell of grid.cells.values()) {
    if (cell.inBounds && cell.weight >= minWeight) {
      samples.push({
        x: cell.x,
        y: cell.y,
        vx: cell.vx,
        vy: cell.vy,
        weight: cell.weight,
      });
    }
  }
  return samples;
}

/**
 * Combing / hair-brush grooming stroke along a world-space drag segment
 * (fromX, fromY) -> (toX, toY). Paints smoothly across the entire visible
 * world lattice while flagging whether each cell falls inside the solver
 * calculation box [simMin, simMax].
 * Returns the number of grid cells touched by this stroke.
 */
export function groomTargetVectorGrid(
  grid: TargetVectorGrid,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  brushRadius: number,
  brushStrength: number,
  falloffProfile: BrushFalloffProfile = 'parabolic'
): number {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const segLen = Math.hypot(dx, dy);
  if (segLen < 0.012) return 0;

  const dirX = dx / segLen;
  const dirY = dy / segLen;
  const radius = Math.max(brushRadius, 0.25);
  const strength = clamp(brushStrength, 0.05, 1.0);

  // Target magnitude calibrated to the natural ~1.2..4.2 acceleration range of evalCatastropheField2D
  const targetMag = 1.2 + strength * 3.0;
  const targetVx = dirX * targetMag;
  const targetVy = dirY * targetMag;

  const n = grid.size;
  const cellSize = grid.cellSize;
  const rSq = radius * radius;
  let touched = 0;

  // Sub-sample fast strokes so hair grooming stays continuous without gaps
  const steps = Math.max(1, Math.min(10, Math.ceil(segLen / Math.max(cellSize * 0.65, 0.15))));
  const minX = Math.min(fromX, toX) - radius;
  const maxX = Math.max(fromX, toX) + radius;
  const minY = Math.min(fromY, toY) - radius;
  const maxY = Math.max(fromY, toY) + radius;

  // Allow painting across the full visible control plane (generous safety bounds)
  const MIN_INDEX = -180;
  const MAX_INDEX = n + 180;
  const ixStart = Math.max(MIN_INDEX, Math.floor((minX - grid.simMin) / cellSize));
  const ixEnd = Math.min(MAX_INDEX, Math.ceil((maxX - grid.simMin) / cellSize));
  const iyStart = Math.max(MIN_INDEX, Math.floor((minY - grid.simMin) / cellSize));
  const iyEnd = Math.min(MAX_INDEX, Math.ceil((maxY - grid.simMin) / cellSize));

  for (let iy = iyStart; iy <= iyEnd; iy++) {
    const cy = grid.simMin + (iy + 0.5) * cellSize;
    for (let ix = ixStart; ix <= ixEnd; ix++) {
      const cx = grid.simMin + (ix + 0.5) * cellSize;

      // Closest distance from cell center to stroke segment
      let bestDistSq = Infinity;
      for (let s = 0; s <= steps; s++) {
        const t = steps === 0 ? 1 : s / steps;
        const px = fromX + dx * t;
        const py = fromY + dy * t;
        const dSq = (cx - px) * (cx - px) + (cy - py) * (cy - py);
        if (dSq < bestDistSq) bestDistSq = dSq;
      }

      if (bestDistSq >= rSq) continue;

      const dist = Math.sqrt(bestDistSq);
      const falloff = evaluateBrushFalloff(dist / radius, falloffProfile);
      const blend = clamp(falloff * (0.28 + 0.58 * strength), 0.04, 0.94);
      const key = `${ix},${iy}`;
      const existing = grid.cells.get(key);
      const prevW = existing ? existing.weight : 0;

      let nextVx: number;
      let nextVy: number;
      if (!existing || prevW < 0.01) {
        nextVx = targetVx;
        nextVy = targetVy;
      } else {
        nextVx = existing.vx * (1 - blend) + targetVx * blend;
        nextVy = existing.vy * (1 - blend) + targetVy * blend;
      }
      const nextW = Math.min(1.0, prevW + falloff * (0.38 + 0.62 * strength));
      const inBounds = isCellInCalcBounds(grid, ix, iy);

      if (existing) {
        existing.vx = nextVx;
        existing.vy = nextVy;
        existing.weight = nextW;
      } else {
        grid.cells.set(key, {
          ix,
          iy,
          x: cx,
          y: cy,
          vx: nextVx,
          vy: nextVy,
          weight: nextW,
          inBounds,
        });
      }

      if (inBounds) {
        const idx = iy * n + ix;
        grid.vx[idx] = nextVx;
        grid.vy[idx] = nextVy;
        grid.weight[idx] = nextW;
      }
      touched += 1;
    }
  }

  return touched;
}

/**
 * Computes the sparse weighted Mean Squared Error between the simulated 2D field
 * produced by `graph` and the painted cells in `samples` (unpainted w == 0 cells
 * are excluded).
 */
export function computeWeightedFieldMse(
  graph: MultiverseGraph,
  samples: readonly SparseTargetSample[]
): number {
  if (samples.length === 0) return 0;
  const mouths = compileMouthsForUniverse(graph, 0);

  let weightedSqErr = 0;
  let totalWeight = 0;

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const sim = evalCompiledMouths2D(mouths, s.x, s.y);
    const ex = sim.ax - s.vx;
    const ey = sim.ay - s.vy;
    weightedSqErr += s.weight * (ex * ex + ey * ey);
    totalWeight += s.weight;
  }

  return totalWeight > 1e-8 ? weightedSqErr / totalWeight : 0;
}

/**
 * Seeds 3 balanced Catastrophe Lab fold generators (1 Attractor, 1 Repeller,
 * 1 Cusp/Fold) positioned cleanly around the painted target field's weighted
 * centroid and mean flow direction so the inverse solver starts from a strong basin.
 */
export function createAutoSeededGraph(
  baseGraph: MultiverseGraph,
  samples: readonly SparseTargetSample[]
): MultiverseGraph {
  let sumW = 0;
  let cx = 0;
  let cy = 0;
  let meanVx = 0;
  let meanVy = 0;

  for (const s of samples) {
    sumW += s.weight;
    cx += s.x * s.weight;
    cy += s.y * s.weight;
    meanVx += s.vx * s.weight;
    meanVy += s.vy * s.weight;
  }

  if (sumW > 1e-6) {
    cx /= sumW;
    cy /= sumW;
    meanVx /= sumW;
    meanVy /= sumW;
  }

  cx = clamp(cx, -2.0, 2.0);
  cy = clamp(cy, -2.0, 2.0);

  const flowMag = Math.hypot(meanVx, meanVy);
  const fx = flowMag > 1e-4 ? meanVx / flowMag : 1;
  const fy = flowMag > 1e-4 ? meanVy / flowMag : 0;
  const px = -fy;
  const py = fx;

  const sinkPos: [number, number, number] = [
    clamp(cx + fx * 1.65, -3.2, 3.2),
    clamp(cy + fy * 1.65, -3.2, 3.2),
    0,
  ];
  const wallPos: [number, number, number] = [
    clamp(cx - fx * 1.65, -3.2, 3.2),
    clamp(cy - fy * 1.65, -3.2, 3.2),
    0,
  ];
  const cuspPos: [number, number, number] = [
    clamp(cx + px * 1.45, -3.2, 3.2),
    clamp(cy + py * 1.45, -3.2, 3.2),
    0,
  ];

  const flowAngleDeg = (Math.atan2(fy, fx) * 180) / Math.PI;
  const qCusp = quaternionFromEulerDeg(0, 0, flowAngleDeg);
  const qWall = quaternionFromEulerDeg(0, 0, flowAngleDeg + 90);

  const destR1 = baseGraph.universes[1]?.id ?? baseGraph.universes[0]?.id ?? 'R0';
  const destR2 = baseGraph.universes[2]?.id ?? destR1;
  const destR3 = baseGraph.universes[3]?.id ?? destR2;

  const seeded: WormholeEdge[] = [
    {
      id: 'gen-1',
      name: 'Solved Attractor',
      shape: 0, // Sphere
      fieldType: 0, // Attractor
      radius: 0.72,
      scale: [1.0, 1.0, 1.0],
      gravityRatio: 1.05,
      mouthA: { universeId: 'R0', position: sinkPos, quaternion: [0, 0, 0, 1] },
      mouthB: { universeId: destR1, position: [...sinkPos], quaternion: [0, 0, 0, 1] },
    },
    {
      id: 'gen-2',
      name: 'Solved Repeller',
      shape: 1, // Cuboid
      fieldType: 2, // Repeller
      radius: 0.62,
      scale: [1.25, 0.55, 0.9],
      gravityRatio: 0.95,
      mouthA: { universeId: 'R0', position: wallPos, quaternion: qWall },
      mouthB: { universeId: destR2, position: [...wallPos], quaternion: [...qWall] },
    },
    {
      id: 'gen-3',
      name: 'Solved Cusp Fold',
      shape: 0, // Sphere
      fieldType: 1, // Cusp / Fold
      radius: 0.78,
      scale: [1.2, 0.9, 1.0],
      gravityRatio: 1.0,
      mouthA: { universeId: 'R0', position: cuspPos, quaternion: qCusp },
      mouthB: { universeId: destR3, position: [...cuspPos], quaternion: [...qCusp] },
    },
  ];

  return {
    universes: baseGraph.universes,
    wormholes: seeded,
  };
}

interface GeneratorGene {
  id: string;
  name: string;
  shape: WormholeShapeId;
  fieldType: MouthFieldType;
  destUniverseId: string;
  x: number;
  y: number;
  radius: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  gravityRatio: number;
  rollDeg: number;
}

function encodeGraphGenes(graph: MultiverseGraph): GeneratorGene[] {
  return graph.wormholes.map((wh) => {
    const [, , rollDeg] = eulerDegFromQuaternion(wh.mouthA.quaternion);
    return {
      id: wh.id,
      name: wh.name,
      shape: wh.shape,
      fieldType: wh.fieldType === 1 ? 1 : wh.fieldType === 2 ? 2 : 0,
      destUniverseId: wh.mouthB.universeId,
      x: wh.mouthA.position[0],
      y: wh.mouthA.position[1],
      radius: wh.radius,
      scaleX: wh.scale[0],
      scaleY: wh.scale[1],
      scaleZ: wh.scale[2],
      gravityRatio: wh.gravityRatio,
      rollDeg,
    };
  });
}

function decodeGenesToGraph(
  universes: MultiverseGraph['universes'],
  genes: readonly GeneratorGene[]
): MultiverseGraph {
  const rootId = universes[0]?.id ?? 'R0';
  return {
    universes,
    wormholes: genes.map((g) => {
      const q = quaternionFromEulerDeg(0, 0, g.rollDeg);
      const pos: [number, number, number] = [g.x, g.y, 0];
      return {
        id: g.id,
        name: g.name,
        shape: g.shape,
        fieldType: g.fieldType,
        radius: g.radius,
        scale: [g.scaleX, g.scaleY, g.scaleZ],
        gravityRatio: g.gravityRatio,
        mouthA: { universeId: rootId, position: pos, quaternion: q },
        mouthB: { universeId: g.destUniverseId, position: [...pos], quaternion: [...q] },
      };
    }),
  };
}

function cloneGenes(genes: readonly GeneratorGene[]): GeneratorGene[] {
  return genes.map((g) => ({ ...g }));
}

function wrapDeg(deg: number): number {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (d < -180) d += 360;
  return d;
}

// Fast Mulberry32 PRNG (deterministic when seeded in tests, seeded by time in UI)
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleNormal(rng: () => number): number {
  const u1 = Math.max(rng(), 1e-7);
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Soft separation penalty to discourage two generators from collapsing directly
 * on top of one another while optimizing, without blocking close critical junctions.
 */
function computeOverlapPenalty(genes: readonly GeneratorGene[]): number {
  let penalty = 0;
  for (let i = 0; i < genes.length; i++) {
    for (let j = i + 1; j < genes.length; j++) {
      const a = genes[i];
      const b = genes[j];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const minDist =
        a.radius * Math.max(a.scaleX, a.scaleY) * 0.72 +
        b.radius * Math.max(b.scaleX, b.scaleY) * 0.72;
      if (dist < minDist) {
        const deficit = minDist - dist;
        penalty += deficit * deficit * 0.65;
      }
    }
  }
  return penalty;
}

/**
 * Stateful Simulated Annealing + Random-Restart Hill-Climbing optimizer that
 * runs a small budget of candidate evaluations per animation frame so the user
 * can watch 3D SDF shapes migrate live into place as Fit Error drops.
 */
export class InverseSdfSolver {
  private readonly universes: MultiverseGraph['universes'];
  private readonly samples: readonly SparseTargetSample[];
  private readonly rng: () => number;

  private currentGenes: GeneratorGene[];
  private currentMse: number;
  private currentEnergy: number;

  private bestGenes: GeneratorGene[];
  private bestMse: number;
  private bestGraph: MultiverseGraph;

  private evaluations = 0;
  private stagnantEvals = 0;
  private initialTemp: number;
  private temperature: number;

  constructor(
    initialGraph: MultiverseGraph,
    samples: readonly SparseTargetSample[],
    seed: number = Date.now()
  ) {
    this.universes = initialGraph.universes;
    this.samples = samples;
    this.rng = createRng(seed);

    this.currentGenes = encodeGraphGenes(initialGraph);
    this.bestGenes = cloneGenes(this.currentGenes);

    const startGraph = decodeGenesToGraph(this.universes, this.currentGenes);
    this.currentMse = computeWeightedFieldMse(startGraph, this.samples);
    this.currentEnergy = this.currentMse + computeOverlapPenalty(this.currentGenes);
    this.bestMse = this.currentMse;
    this.bestGraph = startGraph;

    this.initialTemp = Math.max(0.25, Math.min(2.5, this.currentMse * 0.35));
    this.temperature = this.initialTemp;
  }

  getBestGraph(): MultiverseGraph {
    return this.bestGraph;
  }

  getBestError(): number {
    return this.bestMse;
  }

  getEvaluations(): number {
    return this.evaluations;
  }

  private propose(base: readonly GeneratorGene[], scaleFactor: number): GeneratorGene[] {
    const next = cloneGenes(base);
    if (next.length === 0) return next;

    const modeRoll = this.rng();
    const perturbOne = (g: GeneratorGene, step: number) => {
      // Mutate a focused subset of parameters per step for high acceptance rate
      if (this.rng() < 0.78) {
        g.x = clamp(g.x + sampleNormal(this.rng) * 0.85 * step, -4.2, 4.2);
        g.y = clamp(g.y + sampleNormal(this.rng) * 0.85 * step, -4.2, 4.2);
      }
      if (this.rng() < 0.5) {
        g.gravityRatio = clamp(
          g.gravityRatio + sampleNormal(this.rng) * 0.38 * step,
          0.12,
          2.0
        );
      }
      if (this.rng() < 0.42) {
        g.radius = clamp(g.radius + sampleNormal(this.rng) * 0.28 * step, 0.25, 1.85);
      }
      if (this.rng() < 0.38) {
        g.scaleX = clamp(g.scaleX + sampleNormal(this.rng) * 0.26 * step, 0.35, 2.2);
        g.scaleY = clamp(g.scaleY + sampleNormal(this.rng) * 0.26 * step, 0.35, 2.2);
      }
      if (this.rng() < 0.45) {
        g.rollDeg = wrapDeg(g.rollDeg + sampleNormal(this.rng) * 32 * step);
      }
    };

    if (modeRoll < 0.7) {
      const idx = Math.floor(this.rng() * next.length);
      perturbOne(next[idx], scaleFactor);
    } else if (modeRoll < 0.92) {
      for (let i = 0; i < next.length; i++) {
        perturbOne(next[i], scaleFactor * 0.65);
      }
    } else {
      // Occasional bold move on one generator to escape local minima
      const idx = Math.floor(this.rng() * next.length);
      const g = next[idx];
      g.x = clamp(g.x + sampleNormal(this.rng) * 1.7, -4.0, 4.0);
      g.y = clamp(g.y + sampleNormal(this.rng) * 1.7, -4.0, 4.0);
      g.rollDeg = wrapDeg(g.rollDeg + (this.rng() * 2 - 1) * 90);
      g.gravityRatio = clamp(0.35 + this.rng() * 1.45, 0.15, 2.0);
    }

    return next;
  }

  /**
   * Executes `budget` candidate evaluations (e.g., 24–36 per frame) and returns
   * whether a new strictly better global solution was found during this batch.
   */
  step(budget: number = 28): SolverStepResult {
    const iters = Math.max(1, Math.round(budget));
    let improved = false;

    if (this.currentGenes.length === 0 || this.samples.length === 0) {
      return {
        improved: false,
        bestGraph: this.bestGraph,
        bestError: this.bestMse,
        currentError: this.currentMse,
        evaluations: this.evaluations,
        temperature: this.temperature,
      };
    }

    for (let k = 0; k < iters; k++) {
      this.evaluations += 1;

      // Exponential cooling with gentle floor for continuous fine polishing
      const cyclePos = this.evaluations % 1400;
      const cooling = Math.exp(-cyclePos / 420);
      this.temperature = Math.max(0.004, this.initialTemp * cooling);
      const stepScale = 0.14 + 0.95 * Math.sqrt(cooling);

      // Random-restart hill-climb snap back to best with fresh perturbation if stagnant
      if (this.stagnantEvals >= 280) {
        this.currentGenes = this.propose(this.bestGenes, 0.75);
        const restartGraph = decodeGenesToGraph(this.universes, this.currentGenes);
        this.currentMse = computeWeightedFieldMse(restartGraph, this.samples);
        this.currentEnergy =
          this.currentMse + computeOverlapPenalty(this.currentGenes);
        this.stagnantEvals = 0;
        continue;
      }

      const candGenes = this.propose(this.currentGenes, stepScale);
      const candGraph = decodeGenesToGraph(this.universes, candGenes);
      const candMse = computeWeightedFieldMse(candGraph, this.samples);
      const candEnergy = candMse + computeOverlapPenalty(candGenes);

      const deltaE = candEnergy - this.currentEnergy;
      const accept =
        deltaE <= 0 || this.rng() < Math.exp(-deltaE / Math.max(this.temperature, 1e-5));

      if (accept) {
        this.currentGenes = candGenes;
        this.currentMse = candMse;
        this.currentEnergy = candEnergy;
      }

      if (candMse + 1e-7 < this.bestMse) {
        this.bestMse = candMse;
        this.bestGenes = cloneGenes(candGenes);
        this.bestGraph = candGraph;
        this.stagnantEvals = 0;
        improved = true;
      } else {
        this.stagnantEvals += 1;
      }
    }

    return {
      improved,
      bestGraph: this.bestGraph,
      bestError: this.bestMse,
      currentError: this.currentMse,
      evaluations: this.evaluations,
      temperature: this.temperature,
    };
  }
}
