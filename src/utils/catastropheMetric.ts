/**
 * Formal Metric Mode state, presets, and exact CPU/analytical telemetry
 * evaluators (Jacobian matrix J, det(J), metric tensor g_ij, scalar curvature R)
 * for Catastrophe Lab (SDF Mode & Metric Mode) and 3D Wormhole Explorer.
 */

import { wormholeNormal, wormholeSdf, type WormholeShapeId } from './wormholeSdf.ts';
import {
  normalizeQuaternion,
  quatRotateInvVec3,
  quatRotateVec3,
  type MouthFieldType,
  type MultiverseGraph,
} from './wormholeMultiverse.ts';
import {
  DEFAULT_CALIBRATION_SPAN,
  formatAxisValue,
  simToReal,
  type AxisDomain,
  type ControlAxisDomains,
} from './catastropheDomain.ts';
import { evalCatastropheField2D } from './catastropheParticles.ts';

export type CatastropheSolverMode = 'sdf' | 'metric';

/**
 * Phase 1 provides the clean Euclidean reference manifold (`euclidean`).
 * Phases 2 & 3 will extend this union with `'fisher-normal'` and `'vdw-ruppeiner'`.
 */
export type MetricPresetId = 'euclidean';

export interface MetricPresetMeta {
  id: MetricPresetId;
  shaderId: number;
  label: string;
  shortLabel: string;
  description: string;
  lineElement: string;
  metricFormula: string;
  curvatureFormula: string;
  xAxis: AxisDomain;
  yAxis: AxisDomain;
  defaultCenter: [number, number];
  defaultOrthoScale: number;
  defaultPin: [number, number];
  /** Optional strict lower bound on Y (e.g. sigma > 0 in Phase 2 Fisher metric). */
  yMinBoundary?: number;
  /** Optional strict lower bound on X (e.g. v > b in Phase 3 van der Waals). */
  xMinBoundary?: number;
}

export const METRIC_PRESETS: readonly MetricPresetMeta[] = [
  {
    id: 'euclidean',
    shaderId: 0,
    label: 'Euclidean Plane (Flat)',
    shortLabel: 'Euclidean',
    description:
      'Flat reference metric with identity tensor g = diag(1, 1), zero curvature (R = 0), and uniform concentric geodesic rings.',
    lineElement: 'ds² = dx² + dy²',
    metricFormula: 'gᵢⱼ = diag(1, 1)',
    curvatureFormula: 'R = 0 (flat)',
    xAxis: { label: 'x', unit: '', min: -4, max: 4, decimals: 2 },
    yAxis: { label: 'y', unit: '', min: -4, max: 4, decimals: 2 },
    defaultCenter: [0, 0],
    defaultOrthoScale: 4.0,
    defaultPin: [0, 0],
  },
] as const;

export function getMetricPresetMeta(id: MetricPresetId): MetricPresetMeta {
  return METRIC_PRESETS.find((p) => p.id === id) ?? METRIC_PRESETS[0];
}

export interface CatastropheMetricState {
  solverMode: CatastropheSolverMode;
  metricPreset: MetricPresetId;
  priorPin: [number, number];
  showDistanceRings: boolean;
  showCurvature: boolean;
}

export function createDefaultMetricState(): CatastropheMetricState {
  const preset = METRIC_PRESETS[0];
  return {
    solverMode: 'sdf',
    metricPreset: preset.id,
    priorPin: [...preset.defaultPin],
    showDistanceRings: true,
    showCurvature: false,
  };
}

export type Mat2 = readonly [readonly [number, number], readonly [number, number]];

export interface MathTelemetrySample {
  mode: 'catastrophe-sdf' | 'catastrophe-metric' | 'explorer-3d';
  /** Coordinate labels (e.g. ['x', 'y'], ['Cash Rate', 'Credit Flow'], or ['lon', 'lat']). */
  coordLabels: readonly [string, string];
  /** Raw simulation coordinates (or sky lon/lat degrees in Explorer 3D). */
  simCoords: readonly [number, number];
  /** Calibrated / formatted display strings for coordinates. */
  formattedCoords: readonly [string, string];
  /** Local 2×2 Jacobian matrix [[J_xx, J_xy], [J_yx, J_yy]]. */
  jacobian: Mat2;
  /** Dimensionless normalized signed Jacobian determinant (matches shader signedRatio). */
  detJ: number;
  /** True when orientation/parity flipped (detJ < 0). */
  parityFlipped: boolean;
  /** Metric tensor g_ij (Metric Mode). */
  metricTensor?: Mat2;
  /** Determinant of metric tensor det(g) (Metric Mode). */
  detG?: number;
  /** Ricci scalar curvature R (Metric Mode). */
  scalarCurvature?: number;
  /** Geodesic distance from reference pin (Metric Mode). */
  geodesicDistance?: number;
  /** Ray landing displacement (finalPos.xy - startPos.xy) in SDF Mode. */
  displacement?: readonly [number, number];
  /** Instantaneous local 2D force vector (ax, ay) at z = 0 in SDF Mode. */
  localForce?: readonly [number, number];
  /** Final universe index & portal crossing count (SDF & Explorer 3D). */
  universeIdx?: number;
  universeName?: string;
  crossings?: number;
  hitBounceCap?: boolean;
  /** 3D Wormhole Explorer ray & sky readouts. */
  rayDir?: readonly [number, number, number];
  finalRayDir?: readonly [number, number, number];
  skyLonDeg?: number;
  skyLatDeg?: number;
  /** Optional active placed 3×3 matrix equation readout at cursor (Catastrophe Lab). */
  matrixEquation?: {
    name: string;
    color: string;
    localCoords: readonly [number, number];
    vector: readonly [number, number];
    homogeneousW: number;
    originDistance: number;
    detJ: number;
    warpDetJ: number;
  };
}

/**
 * Evaluates exact analytical Metric Mode telemetry at control-plane position `(worldX, worldY)`.
 */
export function evalMetricTelemetry(
  state: CatastropheMetricState,
  worldX: number,
  worldY: number,
  axisDomains: ControlAxisDomains
): MathTelemetrySample {
  const realX = simToReal(worldX, DEFAULT_CALIBRATION_SPAN, axisDomains.x);
  const realY = simToReal(worldY, DEFAULT_CALIBRATION_SPAN, axisDomains.y);

  // Phase 1: Clean Euclidean reference manifold (g_ij = I_2, J = I_2, det(J) = 1, R = 0)
  const dx = worldX - state.priorPin[0];
  const dy = worldY - state.priorPin[1];
  const dist = Math.hypot(dx, dy);

  const g: Mat2 = [
    [1, 0],
    [0, 1],
  ];
  const J: Mat2 = [
    [1, 0],
    [0, 1],
  ];

  return {
    mode: 'catastrophe-metric',
    coordLabels: [
      axisDomains.x.label.trim() || 'x',
      axisDomains.y.label.trim() || 'y',
    ],
    simCoords: [worldX, worldY],
    formattedCoords: [
      formatAxisValue(realX, axisDomains.x),
      formatAxisValue(realY, axisDomains.y),
    ],
    jacobian: J,
    detJ: 1.0,
    parityFlipped: false,
    metricTensor: g,
    detG: 1.0,
    scalarCurvature: 0.0,
    geodesicDistance: dist,
  };
}

// ---------------------------------------------------------------------------
// Exact CPU Velocity-Verlet mirror of wormholeShader.ts for live cursor J & det(J)
// ---------------------------------------------------------------------------

const LIGHT_SPEED = 0.3;
const LIGHT_SPEED_SQ = LIGHT_SPEED * LIGHT_SPEED;
export const TAN_HALF_FOV = 0.57735026919;
export const ORTHO_START_Z = 4.0;
const ORTHO_END_Z = -4.0;

export interface CpuMouth {
  idx: number;
  universeIdx: number;
  destUniverseIdx: number;
  destMouthIdx: number;
  center: readonly [number, number, number];
  quat: readonly [number, number, number, number];
  radius: number;
  scale: readonly [number, number, number];
  shape: WormholeShapeId;
  fieldType: MouthFieldType;
  gravityRatio: number;
  effectiveR: number;
}

export interface CpuMultiverse {
  mouths: CpuMouth[];
  mouthsByUniverse: CpuMouth[][];
  universeNames: string[];
  universeRots: [number, number][];
}

export function compileCpuMultiverse(graph: MultiverseGraph): CpuMultiverse {
  const uIndex = new Map<string, number>();
  const mouthsByUniverse: CpuMouth[][] = [];
  const universeNames: string[] = [];
  const universeRots: [number, number][] = [];

  for (let i = 0; i < graph.universes.length; i++) {
    uIndex.set(graph.universes[i].id, i);
    mouthsByUniverse.push([]);
    universeNames.push(graph.universes[i].name || `Universe ${i + 1}`);
    universeRots.push([
      ((graph.universes[i].rotationY ?? 0) * Math.PI) / 180,
      ((graph.universes[i].rotationX ?? 0) * Math.PI) / 180,
    ]);
  }

  const mouths: CpuMouth[] = [];
  const pairRefs: { a: CpuMouth; b: CpuMouth }[] = [];

  for (const wh of graph.wormholes) {
    const uA = uIndex.get(wh.mouthA.universeId);
    const uB = uIndex.get(wh.mouthB.universeId);
    if (uA === undefined || uB === undefined) continue;

    const radius = Math.max(wh.radius, 0.001);
    const scale: [number, number, number] = [
      Math.max(wh.scale[0], 0.05),
      Math.max(wh.scale[1], 0.05),
      Math.max(wh.scale[2], 0.05),
    ];
    const effectiveR = Math.max(radius * Math.min(scale[0], scale[1], scale[2]), 0.001);
    const fieldType: MouthFieldType = wh.fieldType === 1 ? 1 : wh.fieldType === 2 ? 2 : 0;
    const gravityRatio = Math.max(wh.gravityRatio, 0);

    const mA: CpuMouth = {
      idx: mouths.length,
      universeIdx: uA,
      destUniverseIdx: uB,
      destMouthIdx: mouths.length + 1,
      center: wh.mouthA.position,
      quat: normalizeQuaternion(wh.mouthA.quaternion),
      radius,
      scale,
      shape: wh.shape,
      fieldType,
      gravityRatio,
      effectiveR,
    };
    const mB: CpuMouth = {
      idx: mouths.length + 1,
      universeIdx: uB,
      destUniverseIdx: uA,
      destMouthIdx: mouths.length,
      center: wh.mouthB.position,
      quat: normalizeQuaternion(wh.mouthB.quaternion),
      radius,
      scale,
      shape: wh.shape,
      fieldType,
      gravityRatio,
      effectiveR,
    };
    mouths.push(mA, mB);
    mouthsByUniverse[uA].push(mA);
    mouthsByUniverse[uB].push(mB);
    pairRefs.push({ a: mA, b: mB });
  }
  void pairRefs;

  return { mouths, mouthsByUniverse, universeNames, universeRots };
}

function evalShaderMouthAccel(
  m: CpuMouth,
  localPos: readonly [number, number, number],
  outwardN: readonly [number, number, number],
  gap: number
): [number, number, number] {
  if (m.fieldType === 1) {
    const sx = Math.max(m.radius * m.scale[0], 0.05);
    const sy = Math.max(m.radius * m.scale[1], 0.05);
    const sz = Math.max(m.radius * m.scale[2], 0.05);
    const lpx = localPos[0] / sx;
    const lpy = localPos[1] / sy;
    const lpz = localPos[2] / sz;
    const r2 = lpx * lpx + lpy * lpy + lpz * lpz;
    const env = Math.exp(-0.36 * r2);
    const sdfMod = 1.0 / (1.0 + Math.max(gap, 0.0) / Math.max(m.effectiveR * 1.75, 0.1));
    let fx = -(lpx * lpx * lpx + 1.35 * lpy * lpx) + 0.65 * lpy;
    let fy = -0.55 * lpx * lpx + 0.25 * lpx * lpy;
    const fLen = Math.hypot(fx, fy);
    const inv = 1.0 / (1.0 + 0.12 * fLen);
    fx *= inv;
    fy *= inv;
    const worldShear = quatRotateVec3(m.quat, [fx, fy, 0]);
    const strength = (0.32 * m.gravityRatio * LIGHT_SPEED_SQ) / Math.max(m.radius, 0.1);
    const k = strength * env * sdfMod;
    return [worldShear[0] * k, worldShear[1] * k, worldShear[2] * k];
  }

  const shell = m.effectiveR * 0.1;
  const gravityScale = m.radius * LIGHT_SPEED_SQ;
  const denom = gap + m.radius * m.gravityRatio;
  const safe = Math.max(denom, shell);
  const amount = m.gravityRatio / safe;
  const accelMag = gravityScale * amount * amount;
  if (m.fieldType === 2) {
    return [outwardN[0] * accelMag, outwardN[1] * accelMag, outwardN[2] * accelMag];
  }
  return [-outwardN[0] * accelMag, -outwardN[1] * accelMag, -outwardN[2] * accelMag];
}

/**
 * Observer self-reflection marker hit part:
 *   0 = miss
 *   1 = hollow 3D square frame
 *   2 = forward gaze indicator (-Z shaft / cone tip / center dot)
 *   3 = top +Y orientation notch
 */
export type SelfMarkerHitPart = 0 | 1 | 2 | 3;

export interface SelfMarkerOptions {
  enabled: boolean;
  cameraPosition: readonly [number, number, number];
  cameraQuaternion: readonly [number, number, number, number];
  /** If false, records the first hit while letting the ray continue to the sky (ideal for separate raw SVG layers). Defaults to true. */
  stopOnHit?: boolean;
}

const SELF_MARKER_BOUND_R2 = 0.2916; // 0.54^2 strictly encloses frame + notch + forward cone

function intersectSegmentBoxCpu(
  p0x: number,
  p0y: number,
  p0z: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number
): number {
  let tMin = 0.0;
  let tMax = 1.0;

  if (Math.abs(dx) < 1e-7) {
    if (p0x < minX || p0x > maxX) return -1;
  } else {
    const inv = 1.0 / dx;
    let t1 = (minX - p0x) * inv;
    let t2 = (maxX - p0x) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  if (Math.abs(dy) < 1e-7) {
    if (p0y < minY || p0y > maxY) return -1;
  } else {
    const inv = 1.0 / dy;
    let t1 = (minY - p0y) * inv;
    let t2 = (maxY - p0y) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  if (Math.abs(dz) < 1e-7) {
    if (p0z < minZ || p0z > maxZ) return -1;
  } else {
    const inv = 1.0 / dz;
    let t1 = (minZ - p0z) * inv;
    let t2 = (maxZ - p0z) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  return tMin;
}

function intersectSegmentForwardConeCpu(
  p0x: number,
  p0y: number,
  p0z: number,
  dx: number,
  dy: number,
  dz: number
): number {
  const apexZ = -0.49;
  const baseZ = -0.31;
  const h = baseZ - apexZ;
  const rBase = 0.082;
  const k = rBase / h;
  const k2 = k * k;

  let bestT = 2.0;
  const oz = p0z - apexZ;
  const a = dx * dx + dy * dy - k2 * dz * dz;
  const b = 2.0 * (p0x * dx + p0y * dy - k2 * oz * dz);
  const c = p0x * p0x + p0y * p0y - k2 * oz * oz;

  if (Math.abs(a) > 1e-8) {
    const disc = b * b - 4.0 * a * c;
    if (disc >= 0.0) {
      const sq = Math.sqrt(disc);
      const inv2a = 0.5 / a;
      for (let s = 0; s < 2; s++) {
        const t = s === 0 ? (-b - sq) * inv2a : (-b + sq) * inv2a;
        if (t >= 0.0 && t <= 1.0 && t < bestT) {
          const qz = p0z + dz * t - apexZ;
          if (qz >= 0.0 && qz <= h) {
            bestT = t;
          }
        }
      }
    }
  } else if (Math.abs(b) > 1e-8) {
    const t = -c / b;
    if (t >= 0.0 && t <= 1.0 && t < bestT) {
      const qz = p0z + dz * t - apexZ;
      if (qz >= 0.0 && qz <= h) {
        bestT = t;
      }
    }
  }

  if (Math.abs(dz) > 1e-7) {
    const tCap = (baseZ - p0z) / dz;
    if (tCap >= 0.0 && tCap <= 1.0 && tCap < bestT) {
      const qx = p0x + dx * tCap;
      const qy = p0y + dy * tCap;
      if (qx * qx + qy * qy <= rBase * rBase) {
        bestT = tCap;
      }
    }
  }

  return bestT <= 1.0 ? bestT : -1;
}

/**
 * Exact CPU mirror of GLSL `testSelfMarkerWorldSegment`.
 * Tests a continuous world-space ray segment against the observer's hollow 3D square frame,
 * top +Y orientation notch, center dot, and -Z forward gaze indicator.
 */
export function testSelfMarkerWorldSegment(
  worldA: readonly [number, number, number],
  worldB: readonly [number, number, number],
  cameraPos: readonly [number, number, number],
  cameraQuat: readonly [number, number, number, number]
): SelfMarkerHitPart {
  const segAx = worldA[0] - cameraPos[0];
  const segAy = worldA[1] - cameraPos[1];
  const segAz = worldA[2] - cameraPos[2];
  const segBx = worldB[0] - cameraPos[0];
  const segBy = worldB[1] - cameraPos[1];
  const segBz = worldB[2] - cameraPos[2];

  const abx = segBx - segAx;
  const aby = segBy - segAy;
  const abz = segBz - segAz;
  const abLen2 = abx * abx + aby * aby + abz * abz;
  const tClosest =
    abLen2 > 1e-10
      ? Math.max(0, Math.min(1, -(segAx * abx + segAy * aby + segAz * abz) / abLen2))
      : 0;
  const cx = segAx + abx * tClosest;
  const cy = segAy + aby * tClosest;
  const cz = segAz + abz * tClosest;
  if (cx * cx + cy * cy + cz * cz > SELF_MARKER_BOUND_R2) {
    return 0;
  }

  const normQ = normalizeQuaternion(cameraQuat);
  const p0 = quatRotateInvVec3(normQ, [segAx, segAy, segAz]);
  const p1 = quatRotateInvVec3(normQ, [segBx, segBy, segBz]);
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];

  const S = 0.28;
  const T = 0.042;
  const Sin = S - T;
  const D = 0.026;

  let bestPart: SelfMarkerHitPart = 0;
  let bestT = 2.0;

  const checkBox = (
    part: SelfMarkerHitPart,
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number
  ) => {
    const t = intersectSegmentBoxCpu(p0[0], p0[1], p0[2], dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ);
    if (t >= 0 && t < bestT) {
      bestT = t;
      bestPart = part;
    }
  };

  // 1. Hollow 3D square frame
  checkBox(1, -S, Sin, -D, S, S, D);
  checkBox(1, -S, -S, -D, S, -Sin, D);
  checkBox(1, -S, -Sin, -D, -Sin, Sin, D);
  checkBox(1, Sin, -Sin, -D, S, Sin, D);

  // 2. Top +Y orientation notch
  checkBox(3, -0.032, S, -D, 0.032, S + 0.092, D);

  // 3. Center reticle dot & forward gaze shaft (-Z)
  checkBox(2, -0.028, -0.028, -0.028, 0.028, 0.028, 0.028);
  checkBox(2, -0.02, -0.02, -0.34, 0.02, 0.02, -0.028);

  // 4. Forward gaze conical tip (-Z)
  const tCone = intersectSegmentForwardConeCpu(p0[0], p0[1], p0[2], dx, dy, dz);
  if (tCone >= 0 && tCone < bestT) {
    bestT = tCone;
    bestPart = 2;
  }

  return bestPart;
}

export interface CpuRayResult {
  finalPos: [number, number, number];
  finalRay: [number, number, number];
  universeIdx: number;
  crossings: number;
  hitBounceCap: boolean;
  selfMarkerPart: SelfMarkerHitPart;
}

export function traceCpuRay(
  mv: CpuMultiverse,
  startPos: readonly [number, number, number],
  startRay: readonly [number, number, number],
  startUniverse: number,
  isOrtho: boolean,
  maxSteps: number,
  maxCrossings: number,
  selfMarker?: SelfMarkerOptions
): CpuRayResult {
  let px = startPos[0];
  let py = startPos[1];
  let pz = startPos[2];
  let rx = startRay[0];
  let ry = startRay[1];
  let rz = startRay[2];

  const clampedStartU = Math.max(0, Math.min(mv.mouthsByUniverse.length - 1, startUniverse));
  let currentUniverse = clampedStartU;
  let crossings = 0;
  let hitBounceCap = false;
  let lastExitedMouth = -1;
  let exitGuardSteps = 0;
  let hitOrthoPlane = false;
  let finalPos: [number, number, number] = [px, py, pz];
  let selfMarkerPart: SelfMarkerHitPart = 0;
  const checkSelfMarker = Boolean(selfMarker?.enabled && !isOrtho);
  const stopOnSelfHit = selfMarker?.stopOnHit !== false;

  const steps = Math.max(1, Math.min(150, Math.round(maxSteps)));
  const maxC = Math.max(1, Math.round(maxCrossings));

  for (let i = 0; i < steps; i++) {
    const localMouths = mv.mouthsByUniverse[currentUniverse];
    if (!localMouths || localMouths.length === 0) break;

    let hitMouth: CpuMouth | null = null;
    let hitLocalPos: [number, number, number] = [0, 0, 0];
    let hitLocalN: [number, number, number] = [0, 0, 1];
    let hitLocalRay: [number, number, number] = [rx, ry, rz];
    let hitEpsBest = 1e-4;
    let hitGap = 1e9;

    let ax1 = 0;
    let ay1 = 0;
    let az1 = 0;
    let dt = isOrtho ? 0.72 : 1e9;

    for (let k = 0; k < localMouths.length; k++) {
      const m = localMouths[k];
      const wx = px - m.center[0];
      const wy = py - m.center[1];
      const wz = pz - m.center[2];
      const dist = Math.hypot(wx, wy, wz);
      const localPos = quatRotateInvVec3(m.quat, [wx, wy, wz]);
      const gap = wormholeSdf(m.shape, localPos[0], localPos[1], localPos[2], m.radius, m.scale);
      const localN = wormholeNormal(m.shape, localPos[0], localPos[1], localPos[2], m.radius, m.scale);
      const outwardN = quatRotateVec3(m.quat, localN);

      const hitEps = Math.max(m.effectiveR * 0.02, 1e-4);
      const guarded = m.idx === lastExitedMouth && exitGuardSteps > 0;

      if (!guarded && gap < hitEps) {
        const localRay = quatRotateInvVec3(m.quat, [rx, ry, rz]);
        const dotRN = localRay[0] * localN[0] + localRay[1] * localN[1] + localRay[2] * localN[2];
        if (dotRN < 0.15 && gap < hitGap) {
          hitMouth = m;
          hitLocalPos = localPos;
          hitLocalN = localN;
          hitLocalRay = localRay;
          hitEpsBest = hitEps;
          hitGap = gap;
        }
      }

      const scale = Math.max(dist, m.effectiveR);
      const scaled = m.effectiveR * Math.max(0.05, Math.min(1.1, (0.18 * scale) / m.effectiveR));
      const legacy = Math.max(0.05, Math.min(1.1, 0.18 * scale));
      let dtM = Math.max(Math.max(scaled, legacy), m.effectiveR * 0.015);

      const accelM = evalShaderMouthAccel(m, localPos, outwardN, gap);
      const accelMag = Math.hypot(accelM[0], accelM[1], accelM[2]);
      const bend = (accelMag * dtM) / LIGHT_SPEED;
      if (bend > 0.35) dtM *= 0.35 / bend;

      const dotOut = rx * outwardN[0] + ry * outwardN[1] + rz * outwardN[2];
      if (dotOut < 0.0) {
        const cover = (0.85 * Math.max(gap, m.effectiveR * 0.004)) / LIGHT_SPEED;
        if (dtM > cover) dtM = cover;
      }

      if (dtM < dt) dt = dtM;
      ax1 += accelM[0];
      ay1 += accelM[1];
      az1 += accelM[2];
    }

    if (hitMouth) {
      crossings += 1;
      if (crossings > maxC) {
        hitBounceCap = true;
        break;
      }
      const dotRN =
        hitLocalRay[0] * hitLocalN[0] +
        hitLocalRay[1] * hitLocalN[1] +
        hitLocalRay[2] * hitLocalN[2];
      const refX = hitLocalRay[0] - 2 * dotRN * hitLocalN[0];
      const refY = hitLocalRay[1] - 2 * dotRN * hitLocalN[1];
      const refZ = -(hitLocalRay[2] - 2 * dotRN * hitLocalN[2]);
      const exitLocalN: [number, number, number] = [hitLocalN[0], hitLocalN[1], -hitLocalN[2]];
      const cosOut = Math.max(0, Math.min(1, refX * exitLocalN[0] + refY * exitLocalN[1] + refZ * exitLocalN[2]));
      const tSmooth = Math.max(0, Math.min(1, (cosOut - 0.15) / 0.5));
      const sSmooth = tSmooth * tSmooth * (3 - 2 * tSmooth);
      const exitStep = 0.28 + (0.06 - 0.28) * sSmooth;

      let elx = hitLocalPos[0] + refX * hitMouth.effectiveR * exitStep;
      let ely = hitLocalPos[1] + refY * hitMouth.effectiveR * exitStep;
      let elz = -hitLocalPos[2] + refZ * hitMouth.effectiveR * exitStep;

      const left = wormholeSdf(hitMouth.shape, elx, ely, elz, hitMouth.radius, hitMouth.scale);
      if (left < hitEpsBest) {
        const nExit = wormholeNormal(hitMouth.shape, elx, ely, elz, hitMouth.radius, hitMouth.scale);
        const push = hitEpsBest - left + hitMouth.effectiveR * 0.04;
        elx += nExit[0] * push;
        ely += nExit[1] * push;
        elz += nExit[2] * push;
      }

      const destMouth = mv.mouths[hitMouth.destMouthIdx];
      currentUniverse = hitMouth.destUniverseIdx;
      const worldOff = quatRotateVec3(destMouth.quat, [elx, ely, elz]);
      px = destMouth.center[0] + worldOff[0];
      py = destMouth.center[1] + worldOff[1];
      pz = destMouth.center[2] + worldOff[2];

      const worldRay = quatRotateVec3(destMouth.quat, [refX, refY, refZ]);
      const rLen = Math.hypot(worldRay[0], worldRay[1], worldRay[2]) || 1;
      rx = worldRay[0] / rLen;
      ry = worldRay[1] / rLen;
      rz = worldRay[2] / rLen;

      lastExitedMouth = hitMouth.destMouthIdx;
      exitGuardSteps = 2;
    } else {
      if (exitGuardSteps > 0) exitGuardSteps -= 1;

      const prevX = px;
      const prevY = py;
      const prevZ = pz;

      let vx = rx * LIGHT_SPEED + 0.5 * ax1 * dt;
      let vy = ry * LIGHT_SPEED + 0.5 * ay1 * dt;
      let vz = rz * LIGHT_SPEED + 0.5 * az1 * dt;

      px += vx * dt;
      py += vy * dt;
      pz += vz * dt;

      if (
        checkSelfMarker &&
        selfMarkerPart === 0 &&
        crossings >= 1 &&
        currentUniverse === clampedStartU &&
        selfMarker
      ) {
        const hitPart = testSelfMarkerWorldSegment(
          [prevX, prevY, prevZ],
          [px, py, pz],
          selfMarker.cameraPosition,
          selfMarker.cameraQuaternion
        );
        if (hitPart > 0) {
          selfMarkerPart = hitPart;
          if (stopOnSelfHit) {
            break;
          }
        }
      }

      if (isOrtho && pz <= ORTHO_END_Z) {
        const dz = pz - prevZ;
        const tHit = Math.abs(dz) > 1e-6 ? Math.max(0, Math.min(1, (ORTHO_END_Z - prevZ) / dz)) : 1.0;
        finalPos = [
          prevX + (px - prevX) * tHit,
          prevY + (py - prevY) * tHit,
          prevZ + (pz - prevZ) * tHit,
        ];
        hitOrthoPlane = true;
        break;
      }

      let ax2 = 0;
      let ay2 = 0;
      let az2 = 0;
      for (let k = 0; k < localMouths.length; k++) {
        const m = localMouths[k];
        const wx = px - m.center[0];
        const wy = py - m.center[1];
        const wz = pz - m.center[2];
        const localPos = quatRotateInvVec3(m.quat, [wx, wy, wz]);
        const gap = wormholeSdf(m.shape, localPos[0], localPos[1], localPos[2], m.radius, m.scale);
        const localN = wormholeNormal(m.shape, localPos[0], localPos[1], localPos[2], m.radius, m.scale);
        const outwardN = quatRotateVec3(m.quat, localN);
        const a2 = evalShaderMouthAccel(m, localPos, outwardN, gap);
        ax2 += a2[0];
        ay2 += a2[1];
        az2 += a2[2];
      }

      vx += 0.5 * ax2 * dt;
      vy += 0.5 * ay2 * dt;
      vz += 0.5 * az2 * dt;
      const speed = Math.hypot(vx, vy, vz);
      if (speed > 1e-5) {
        rx = vx / speed;
        ry = vy / speed;
        rz = vz / speed;
      }
    }
  }

  if (isOrtho && !hitOrthoPlane) {
    if (rz < -0.05 && pz > ORTHO_END_Z) {
      const tRem = Math.min((ORTHO_END_Z - pz) / rz, 12.0);
      finalPos = [px + rx * tRem, py + ry * tRem, pz + rz * tRem];
    } else {
      finalPos = [px, py, pz];
    }
  } else if (!isOrtho) {
    finalPos = [px, py, pz];
  }

  if (
    checkSelfMarker &&
    selfMarkerPart === 0 &&
    !hitBounceCap &&
    crossings >= 1 &&
    currentUniverse === clampedStartU &&
    selfMarker
  ) {
    selfMarkerPart = testSelfMarkerWorldSegment(
      [px, py, pz],
      [px + rx * 80.0, py + ry * 80.0, pz + rz * 80.0],
      selfMarker.cameraPosition,
      selfMarker.cameraQuaternion
    );
  }

  return {
    finalPos,
    finalRay: [rx, ry, rz],
    universeIdx: currentUniverse,
    crossings,
    hitBounceCap,
    selfMarkerPart,
  };
}

/**
 * Evaluates live Catastrophe Lab SDF Mode telemetry at `(worldX, worldY)` via a
 * 3-ray CPU finite-difference mirror of the orthographic Velocity-Verlet shader.
 */
export function evalSdfJacobianTelemetry(
  graph: MultiverseGraph,
  worldX: number,
  worldY: number,
  orthoScale: number,
  axisDomains: ControlAxisDomains,
  maxSteps: number = 96,
  maxCrossings: number = 8
): MathTelemetrySample {
  const mv = compileCpuMultiverse(graph);
  const h = Math.max(1e-3, Math.min(0.02, orthoScale * 0.0025));

  const c0 = traceCpuRay(mv, [worldX, worldY, ORTHO_START_Z], [0, 0, -1], 0, true, maxSteps, maxCrossings);
  const cx = traceCpuRay(mv, [worldX + h, worldY, ORTHO_START_Z], [0, 0, -1], 0, true, maxSteps, maxCrossings);
  const cy = traceCpuRay(mv, [worldX, worldY + h, ORTHO_START_Z], [0, 0, -1], 0, true, maxSteps, maxCrossings);

  const j00 = (cx.finalPos[0] - c0.finalPos[0]) / h;
  const j10 = (cx.finalPos[1] - c0.finalPos[1]) / h;
  const j01 = (cy.finalPos[0] - c0.finalPos[0]) / h;
  const j11 = (cy.finalPos[1] - c0.finalPos[1]) / h;
  const detJ = j00 * j11 - j01 * j10;

  const localField = evalCatastropheField2D(graph, 0, worldX, worldY);
  const realX = simToReal(worldX, DEFAULT_CALIBRATION_SPAN, axisDomains.x);
  const realY = simToReal(worldY, DEFAULT_CALIBRATION_SPAN, axisDomains.y);

  return {
    mode: 'catastrophe-sdf',
    coordLabels: [
      axisDomains.x.label.trim() || 'X',
      axisDomains.y.label.trim() || 'Y',
    ],
    simCoords: [worldX, worldY],
    formattedCoords: [
      formatAxisValue(realX, axisDomains.x),
      formatAxisValue(realY, axisDomains.y),
    ],
    jacobian: [
      [j00, j01],
      [j10, j11],
    ],
    detJ,
    parityFlipped: detJ < 0,
    displacement: [c0.finalPos[0] - worldX, c0.finalPos[1] - worldY],
    localForce: [localField.ax, localField.ay],
    universeIdx: c0.universeIdx,
    universeName: mv.universeNames[c0.universeIdx] ?? `R${c0.universeIdx}`,
    crossings: c0.crossings,
    hitBounceCap: c0.hitBounceCap,
  };
}

export function directionToLonLat(
  dir: readonly [number, number, number],
  rot: readonly [number, number]
): { lonRad: number; latRad: number; cosLat: number } {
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
  const cosLat = Math.sqrt(Math.max(1 - clampedY * clampedY, 1e-6));
  const lonRad = Math.atan2(rz, rx);
  const latRad = Math.asin(clampedY);
  return { lonRad, latRad, cosLat };
}

function wrapAngleDelta(delta: number): number {
  let d = delta;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/**
 * Evaluates live 3D Wormhole Explorer telemetry at normalized device coordinates
 * `(ndcX, ndcY)` in `[-1, +1]`, mirroring the perspective raymarcher and sky Jacobian.
 */
export function evalExplorerRayTelemetry(
  graph: MultiverseGraph,
  startUniverse: number,
  camPos: readonly [number, number, number],
  camQuat: readonly [number, number, number, number],
  ndcX: number,
  ndcY: number,
  aspect: number,
  maxSteps: number = 96,
  maxCrossings: number = 8
): MathTelemetrySample {
  const mv = compileCpuMultiverse(graph);
  const safeQuat = normalizeQuaternion(camQuat);
  const safeAspect = Math.max(aspect, 0.1);
  const px = ndcX * safeAspect;
  const py = ndcY;

  const makeWorldRay = (sx: number, sy: number): [number, number, number] => {
    const rawX = sx * TAN_HALF_FOV;
    const rawY = sy * TAN_HALF_FOV;
    const rawZ = -1.0;
    const invLen = 1.0 / Math.hypot(rawX, rawY, rawZ);
    return quatRotateVec3(safeQuat, [rawX * invLen, rawY * invLen, rawZ * invLen]);
  };

  const eps = 0.004;
  const r0 = makeWorldRay(px, py);
  const rx = makeWorldRay(px + eps, py);
  const ry = makeWorldRay(px, py + eps);

  const t0 = traceCpuRay(mv, camPos, r0, startUniverse, false, maxSteps, maxCrossings);
  const tx = traceCpuRay(mv, camPos, rx, startUniverse, false, maxSteps, maxCrossings);
  const ty = traceCpuRay(mv, camPos, ry, startUniverse, false, maxSteps, maxCrossings);

  const rot = mv.universeRots[t0.universeIdx] ?? [0, 0];
  const s0 = directionToLonLat(t0.finalRay, rot);
  const sx = directionToLonLat(tx.finalRay, rot);
  const sy = directionToLonLat(ty.finalRay, rot);

  // Baseline angular step at this screen pixel (normalized so unlensed sky has detJ ≈ +1)
  const rawLen2 = (px * TAN_HALF_FOV) ** 2 + (py * TAN_HALF_FOV) ** 2 + 1.0;
  const baseAng = (eps * TAN_HALF_FOV) / Math.sqrt(rawLen2);
  const dLonX = (wrapAngleDelta(sx.lonRad - s0.lonRad) * s0.cosLat) / Math.max(baseAng, 1e-6);
  const dLatX = (sx.latRad - s0.latRad) / Math.max(baseAng, 1e-6);
  const dLonY = (wrapAngleDelta(sy.lonRad - s0.lonRad) * s0.cosLat) / Math.max(baseAng, 1e-6);
  const dLatY = (sy.latRad - s0.latRad) / Math.max(baseAng, 1e-6);

  // Spherical triple-product signed area stretch matches wormholeShader.ts sign convention
  const dRx = [tx.finalRay[0] - t0.finalRay[0], tx.finalRay[1] - t0.finalRay[1], tx.finalRay[2] - t0.finalRay[2]];
  const dRy = [ty.finalRay[0] - t0.finalRay[0], ty.finalRay[1] - t0.finalRay[1], ty.finalRay[2] - t0.finalRay[2]];
  const crossX = dRx[1] * dRy[2] - dRx[2] * dRy[1];
  const crossY = dRx[2] * dRy[0] - dRx[0] * dRy[2];
  const crossZ = dRx[0] * dRy[1] - dRx[1] * dRy[0];
  const sphDet = -(t0.finalRay[0] * crossX + t0.finalRay[1] * crossY + t0.finalRay[2] * crossZ);
  const baselineSolidAngle = ((eps * TAN_HALF_FOV) ** 2) / (rawLen2 * Math.sqrt(rawLen2));
  const detJ = sphDet / Math.max(baselineSolidAngle, 1e-12);

  const lonDeg = (s0.lonRad * 180) / Math.PI;
  const latDeg = (s0.latRad * 180) / Math.PI;

  return {
    mode: 'explorer-3d',
    coordLabels: ['Sky Lon', 'Sky Lat'],
    simCoords: [lonDeg, latDeg],
    formattedCoords: [`${lonDeg.toFixed(1)}°`, `${latDeg.toFixed(1)}°`],
    jacobian: [
      [dLonX, dLonY],
      [dLatX, dLatY],
    ],
    detJ,
    parityFlipped: detJ < 0,
    universeIdx: t0.universeIdx,
    universeName: mv.universeNames[t0.universeIdx] ?? `Universe ${t0.universeIdx + 1}`,
    crossings: t0.crossings,
    hitBounceCap: t0.hitBounceCap,
    rayDir: r0,
    finalRayDir: t0.finalRay,
    skyLonDeg: lonDeg,
    skyLatDeg: latDeg,
  };
}
