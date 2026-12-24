import type { CpuMouth, CpuMultiverse } from '../../utils/catastropheMetric.ts';
import {
  traceCatastropheRayEndpoint,
  type RayEndpointResult,
} from '../../utils/catastropheRayTracer.ts';
import type { MouthFieldType } from '../../utils/wormholeMultiverse.ts';
import {
  parseWormholeShape,
  wormholeSdf,
  type WormholeShapeId,
} from '../../utils/wormholeSdf.ts';
import { isPolyhedronShape } from '../../utils/polyhedra/polyhedronLibrary.ts';
import { WARP_DOMAIN_MAX, WARP_DOMAIN_MIN } from './pinUtils.ts';
import type {
  FittedGridMesh,
  FittedGridVertex,
  SdfContourSegment,
  SolvedCandidate,
  WarpFieldType,
  WarpPin,
} from './types.ts';

export const SOLVER_BOUNDS = {
  xMin: -3.8,
  xMax: 3.8,
  yMin: -3.8,
  yMax: 3.8,
  zMin: -1.5,
  zMax: 1.5,
  tiltMin: -Math.PI * 0.5,
  tiltMax: Math.PI * 0.5,
  scaleMin: 0.4,
  scaleMax: 2.4,
  strengthMin: 0.05,
  strengthMax: 3.8,
  radiusMin: 0.15,
  radiusMax: 2.2,
} as const;

export const THROAT_MISMATCH_PENALTY = 1.65;

export interface CandidateParams {
  x: number;
  y: number;
  z: number;
  rotation: number;
  rotX: number;
  rotY: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  distortionStrength: number;
  throatRadius: number;
}

export interface FastEvalResult {
  loss: number;
  /** Pure Euclidean RMS landing error in world units across matched non-throat pins. */
  rmsError: number;
  /** Count of pins whose throat-crossing state disagreed with expectThroat. */
  throatMismatches: number;
}

export function warpFieldTypeToMouthFieldType(fieldType: WarpFieldType): MouthFieldType {
  if (fieldType === 'cusp') return 1;
  if (fieldType === 'repeller') return 2;
  return 0;
}

export function mouthFieldTypeToWarpFieldType(fieldType: MouthFieldType): WarpFieldType {
  if (fieldType === 1) return 'cusp';
  if (fieldType === 2) return 'repeller';
  return 'attractor';
}

export function normalizeAngleRad(angle: number): number {
  let a = angle % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a <= -Math.PI) a += Math.PI * 2;
  return a === 0 ? 0 : a;
}

export function parseShapeId(sdfId: string): WormholeShapeId {
  const parsed = parseWormholeShape(sdfId);
  if (parsed !== null) return parsed;
  const num = Number(sdfId);
  if (Number.isInteger(num) && ((num >= 0 && num < 34) || isPolyhedronShape(num))) {
    return num;
  }
  return 0;
}

export function clampCandidateParams(params: CandidateParams): CandidateParams {
  const clampV = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const cleanZero = (v: number) => (v === 0 ? 0 : v);
  return {
    x: cleanZero(clampV(params.x, SOLVER_BOUNDS.xMin, SOLVER_BOUNDS.xMax)),
    y: cleanZero(clampV(params.y, SOLVER_BOUNDS.yMin, SOLVER_BOUNDS.yMax)),
    z: cleanZero(clampV(params.z, SOLVER_BOUNDS.zMin, SOLVER_BOUNDS.zMax)),
    rotation: cleanZero(normalizeAngleRad(params.rotation)),
    rotX: cleanZero(clampV(params.rotX, SOLVER_BOUNDS.tiltMin, SOLVER_BOUNDS.tiltMax)),
    rotY: cleanZero(clampV(params.rotY, SOLVER_BOUNDS.tiltMin, SOLVER_BOUNDS.tiltMax)),
    scaleX: clampV(params.scaleX, SOLVER_BOUNDS.scaleMin, SOLVER_BOUNDS.scaleMax),
    scaleY: clampV(params.scaleY, SOLVER_BOUNDS.scaleMin, SOLVER_BOUNDS.scaleMax),
    scaleZ: clampV(params.scaleZ, SOLVER_BOUNDS.scaleMin, SOLVER_BOUNDS.scaleMax),
    distortionStrength: clampV(
      params.distortionStrength,
      SOLVER_BOUNDS.strengthMin,
      SOLVER_BOUNDS.strengthMax
    ),
    throatRadius: clampV(
      params.throatRadius,
      SOLVER_BOUNDS.radiusMin,
      SOLVER_BOUNDS.radiusMax
    ),
  };
}

/**
 * Computes unit quaternion q = qY(rotY) * qX(rotX) * qZ(rotZ) matching
 * `quaternionFromEulerDeg(yawDeg, pitchDeg, rollDeg)` in wormholeMultiverse.ts.
 */
export function writeEulerRadToQuat(
  rotY: number,
  rotX: number,
  rotZ: number,
  out: [number, number, number, number]
): void {
  const hy = rotY * 0.5;
  const hx = rotX * 0.5;
  const hz = rotZ * 0.5;

  const cy = Math.cos(hy);
  const sy = Math.sin(hy);
  const cx = Math.cos(hx);
  const sx = Math.sin(hx);
  const cz = Math.cos(hz);
  const sz = Math.sin(hz);

  const x = cy * sx * cz + sy * cx * sz;
  const y = sy * cx * cz - cy * sx * sz;
  const z = cy * cx * sz - sy * sx * cz;
  const w = cy * cx * cz + sy * sx * sz;

  const len = Math.hypot(x, y, z, w);
  if (len > 1e-8) {
    out[0] = x / len;
    out[1] = y / len;
    out[2] = z / len;
    out[3] = w / len;
  } else {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 1;
  }
}

/**
 * Reusable single-generator 2-universe CpuMultiverse harness.
 * Mutates mouth fields in-place to eliminate heap allocations inside the
 * Nelder-Mead simplex inner loop while staying bit-identical to Catastrophe Lab's
 * orthographic Verlet ray-marcher.
 */
export interface SingleGeneratorWorkspace {
  mv: CpuMultiverse;
  mouthA: {
    center: [number, number, number];
    quat: [number, number, number, number];
    scale: [number, number, number];
    mouth: CpuMouth;
  };
  mouthB: {
    center: [number, number, number];
    quat: [number, number, number, number];
    scale: [number, number, number];
    mouth: CpuMouth;
  };
  rayOut: RayEndpointResult;
}

export function createSingleGeneratorWorkspace(): SingleGeneratorWorkspace {
  const centerA: [number, number, number] = [0, 0, 0];
  const quatA: [number, number, number, number] = [0, 0, 0, 1];
  const scaleA: [number, number, number] = [1, 1, 1];

  const centerB: [number, number, number] = [0, 0, 0];
  const quatB: [number, number, number, number] = [0, 0, 0, 1];
  const scaleB: [number, number, number] = [1, 1, 1];

  const mouthA: CpuMouth = {
    idx: 0,
    universeIdx: 0,
    destUniverseIdx: 1,
    destMouthIdx: 1,
    center: centerA,
    quat: quatA,
    radius: 0.78,
    scale: scaleA,
    shape: 0,
    fieldType: 0,
    gravityRatio: 0.9,
    effectiveR: 0.78,
  };

  const mouthB: CpuMouth = {
    idx: 1,
    universeIdx: 1,
    destUniverseIdx: 0,
    destMouthIdx: 0,
    center: centerB,
    quat: quatB,
    radius: 0.78,
    scale: scaleB,
    shape: 0,
    fieldType: 0,
    gravityRatio: 0.9,
    effectiveR: 0.78,
  };

  const mv: CpuMultiverse = {
    mouths: [mouthA, mouthB],
    mouthsByUniverse: [[mouthA], [mouthB]],
    universeNames: ['R0', 'R1'],
    universeRots: [
      [0, 0],
      [0, 0],
    ],
  };

  return {
    mv,
    mouthA: { center: centerA, quat: quatA, scale: scaleA, mouth: mouthA },
    mouthB: { center: centerB, quat: quatB, scale: scaleB, mouth: mouthB },
    rayOut: {
      finalX: 0,
      finalY: 0,
      crossedThroat: false,
      finalUniverseIdx: 0,
      crossings: 0,
      hitBounceCap: false,
    },
  };
}

export function updateWorkspaceCandidate(
  ws: SingleGeneratorWorkspace,
  shape: WormholeShapeId,
  fieldType: WarpFieldType,
  params: CandidateParams
): void {
  const mouthField = warpFieldTypeToMouthFieldType(fieldType);
  const safeR = Math.max(0.05, params.throatRadius);
  const safeG = Math.max(0.0, params.distortionStrength);
  const sx = Math.max(0.05, params.scaleX);
  const sy = Math.max(0.05, params.scaleY);
  const sz = Math.max(0.05, params.scaleZ);
  const effectiveR = Math.max(safeR * Math.min(sx, sy, sz), 0.001);

  writeEulerRadToQuat(params.rotY, params.rotX, params.rotation, ws.mouthA.quat);
  ws.mouthB.quat[0] = ws.mouthA.quat[0];
  ws.mouthB.quat[1] = ws.mouthA.quat[1];
  ws.mouthB.quat[2] = ws.mouthA.quat[2];
  ws.mouthB.quat[3] = ws.mouthA.quat[3];

  ws.mouthA.center[0] = params.x;
  ws.mouthA.center[1] = params.y;
  ws.mouthA.center[2] = params.z;
  ws.mouthA.scale[0] = sx;
  ws.mouthA.scale[1] = sy;
  ws.mouthA.scale[2] = sz;
  ws.mouthA.mouth.radius = safeR;
  ws.mouthA.mouth.effectiveR = effectiveR;
  ws.mouthA.mouth.shape = shape;
  ws.mouthA.mouth.fieldType = mouthField;
  ws.mouthA.mouth.gravityRatio = safeG;

  ws.mouthB.center[0] = params.x;
  ws.mouthB.center[1] = params.y;
  ws.mouthB.center[2] = params.z;
  ws.mouthB.scale[0] = sx;
  ws.mouthB.scale[1] = sy;
  ws.mouthB.scale[2] = sz;
  ws.mouthB.mouth.radius = safeR;
  ws.mouthB.mouth.effectiveR = effectiveR;
  ws.mouthB.mouth.shape = shape;
  ws.mouthB.mouth.fieldType = mouthField;
  ws.mouthB.mouth.gravityRatio = safeG;
}

/**
 * Computes the baseline unwarped RMS displacement of a pin set so matchScore
 * reflects true improvement over a flat control plane.
 */
export function computeBaselineDisplacementRms(pins: readonly WarpPin[]): number {
  if (pins.length === 0) return 1.0;
  let sumW = 0;
  let sumSq = 0;
  for (let i = 0; i < pins.length; i++) {
    const p = pins[i];
    const w = Math.max(0.01, p.weight ?? 1);
    const dx = p.targetXY[0] - p.startXY[0];
    const dy = p.targetXY[1] - p.startXY[1];
    const d2 = dx * dx + dy * dy + (p.expectThroat ? 1.0 : 0);
    sumW += w;
    sumSq += w * d2;
  }
  return Math.sqrt(sumSq / Math.max(sumW, 1e-6));
}

/**
 * Display heuristic converting pure Euclidean landing RMS, baseline displacement,
 * and throat-classification mismatches into a normalized 0–100% fit score.
 */
export function computeMatchScore(
  rmsError: number,
  baselineRms: number,
  throatMismatches = 0,
  totalPins = 1
): number {
  if (!Number.isFinite(rmsError) || rmsError < 0) return 0;
  const safeTotal = Math.max(1, totalPins);
  const clampedMismatches = Math.max(0, Math.min(safeTotal, throatMismatches));
  if (rmsError <= 1e-4 && clampedMismatches === 0) return 100;
  const denom = Math.max(baselineRms, 0.35);
  const rel = rmsError / denom;
  const absTerm = rmsError / 1.8;
  const landingScore = Math.exp(-1.15 * rel) * Math.exp(-0.25 * absTerm);
  const throatAccuracy =
    clampedMismatches === 0
      ? 1
      : (1 - clampedMismatches / safeTotal) * Math.exp(-0.55 * clampedMismatches);
  const score = 100 * landingScore * throatAccuracy;
  return Math.max(0, Math.min(100, Math.round(score * 10) / 10));
}

/**
 * Fast inner-loop evaluator used by Stage 1 coarse sweep and Stage 2 Nelder-Mead.
 * Optimizes robust Huber loss (+ throat-mismatch penalty + optional gentle regularization)
 * while reporting pure Euclidean landing RMS error and throat mismatch count separately.
 */
export function evaluateCandidateFast(
  ws: SingleGeneratorWorkspace,
  pins: readonly WarpPin[],
  shape: WormholeShapeId,
  fieldType: WarpFieldType,
  params: CandidateParams,
  maxSteps = 80,
  regularizationWeight = 0
): FastEvalResult {
  if (pins.length === 0) {
    return { loss: 0, rmsError: 0, throatMismatches: 0 };
  }

  updateWorkspaceCandidate(ws, shape, fieldType, params);

  let sumW = 0;
  let sumLandingW = 0;
  let sumLandingSqErr = 0;
  let sumHuber = 0;
  let throatMismatches = 0;
  const HUBER_DELTA = 0.75;
  const traceOpts = { startUniverse: 0, maxSteps, maxCrossings: 2 };
  const effectiveR = ws.mouthA.mouth.effectiveR;

  for (let i = 0; i < pins.length; i++) {
    const pin = pins[i];
    const w = Math.max(0.01, pin.weight ?? 1);
    sumW += w;

    const out = traceCatastropheRayEndpoint(
      ws.mv,
      pin.startXY[0],
      pin.startXY[1],
      traceOpts,
      ws.rayOut
    );

    let optErr = 0;

    if (pin.expectThroat) {
      if (out.crossedThroat) {
        optErr = 0;
      } else {
        throatMismatches++;
        const distStart = Math.hypot(pin.startXY[0] - params.x, pin.startXY[1] - params.y);
        const radialGap = Math.max(0, distStart - effectiveR);
        const distEnd = Math.hypot(out.finalX - params.x, out.finalY - params.y);
        optErr = THROAT_MISMATCH_PENALTY + radialGap + 0.35 * distEnd;
      }
    } else if (out.crossedThroat) {
      throatMismatches++;
      const distStart = Math.hypot(pin.startXY[0] - params.x, pin.startXY[1] - params.y);
      const penetration = Math.max(0, effectiveR - distStart);
      const endpointDist = Math.hypot(
        out.finalX - pin.targetXY[0],
        out.finalY - pin.targetXY[1]
      );
      optErr = THROAT_MISMATCH_PENALTY + penetration + endpointDist;
    } else {
      const landingDist = Math.hypot(
        out.finalX - pin.targetXY[0],
        out.finalY - pin.targetXY[1]
      );
      optErr = landingDist;
      sumLandingW += w;
      sumLandingSqErr += w * landingDist * landingDist;
    }

    const h =
      optErr <= HUBER_DELTA
        ? optErr * optErr
        : HUBER_DELTA * (2 * optErr - HUBER_DELTA);
    sumHuber += w * h;
  }

  const invW = 1 / Math.max(sumW, 1e-6);
  let loss = sumHuber * invW;
  if (regularizationWeight > 0) {
    const lsx = Math.log(Math.max(0.2, params.scaleX));
    const lsy = Math.log(Math.max(0.2, params.scaleY));
    const lsz = Math.log(Math.max(0.2, params.scaleZ));
    const reg =
      lsx * lsx +
      lsy * lsy +
      lsz * lsz +
      params.rotX * params.rotX +
      params.rotY * params.rotY;
    loss += regularizationWeight * reg;
  }

  const rmsError =
    sumLandingW > 1e-6 ? Math.sqrt(sumLandingSqErr / sumLandingW) : 0;

  return {
    loss,
    rmsError,
    throatMismatches,
  };
}

/**
 * Full-precision candidate evaluation returning a complete SolvedCandidate
 * with pure Euclidean landing RMS error, explicit throat mismatch count,
 * penalized objectiveLoss for ranking, and per-pin Verlet landing outcomes.
 */
export function buildSolvedCandidate(
  ws: SingleGeneratorWorkspace,
  pins: readonly WarpPin[],
  sdfId: string,
  fieldType: WarpFieldType,
  rawParams: CandidateParams,
  baselineRms: number,
  maxSteps = 80
): SolvedCandidate {
  const params = clampCandidateParams(rawParams);
  const shape = parseShapeId(sdfId);
  updateWorkspaceCandidate(ws, shape, fieldType, params);

  const traceOpts = { startUniverse: 0, maxSteps, maxCrossings: 2 };
  const pinOutcomes: SolvedCandidate['pinOutcomes'] = [];
  const effectiveR = ws.mouthA.mouth.effectiveR;
  const HUBER_DELTA = 0.75;
  let sumW = 0;
  let sumLandingW = 0;
  let sumLandingSqErr = 0;
  let sumHuber = 0;
  let throatMismatches = 0;

  for (let i = 0; i < pins.length; i++) {
    const pin = pins[i];
    const w = Math.max(0.01, pin.weight ?? 1);
    sumW += w;

    const out = traceCatastropheRayEndpoint(
      ws.mv,
      pin.startXY[0],
      pin.startXY[1],
      traceOpts,
      ws.rayOut
    );

    const actualX = Math.round(out.finalX * 10000) / 10000;
    const actualY = Math.round(out.finalY * 10000) / 10000;
    let reportedErr = 0;
    let optErr = 0;

    if (pin.expectThroat) {
      if (out.crossedThroat) {
        reportedErr = 0;
        optErr = 0;
      } else {
        throatMismatches++;
        const distStart = Math.hypot(pin.startXY[0] - params.x, pin.startXY[1] - params.y);
        const radialGap = Math.max(0, distStart - effectiveR);
        const distEnd = Math.hypot(out.finalX - params.x, out.finalY - params.y);
        reportedErr = radialGap;
        optErr = THROAT_MISMATCH_PENALTY + radialGap + 0.35 * distEnd;
      }
    } else if (out.crossedThroat) {
      throatMismatches++;
      const distStart = Math.hypot(pin.startXY[0] - params.x, pin.startXY[1] - params.y);
      const penetration = Math.max(0, effectiveR - distStart);
      const endpointDist = Math.hypot(
        out.finalX - pin.targetXY[0],
        out.finalY - pin.targetXY[1]
      );
      reportedErr = endpointDist;
      optErr = THROAT_MISMATCH_PENALTY + penetration + endpointDist;
    } else {
      const landingDist = Math.hypot(
        out.finalX - pin.targetXY[0],
        out.finalY - pin.targetXY[1]
      );
      reportedErr = landingDist;
      optErr = landingDist;
      sumLandingW += w;
      sumLandingSqErr += w * landingDist * landingDist;
    }

    const h =
      optErr <= HUBER_DELTA
        ? optErr * optErr
        : HUBER_DELTA * (2 * optErr - HUBER_DELTA);
    sumHuber += w * h;

    pinOutcomes.push({
      pinId: pin.id,
      actualXY: [actualX, actualY],
      crossedThroat: out.crossedThroat,
      errorDist: Math.round(reportedErr * 10000) / 10000,
    });
  }

  const rmsError =
    sumLandingW > 1e-6 ? Math.sqrt(sumLandingSqErr / sumLandingW) : 0;
  const objectiveLoss = sumHuber / Math.max(sumW, 1e-6);
  const matchScore = computeMatchScore(rmsError, baselineRms, throatMismatches, pins.length);

  return {
    sdfId,
    fieldType,
    params,
    rmsError: Math.round(rmsError * 10000) / 10000,
    throatMismatches,
    objectiveLoss: Math.round(objectiveLoss * 100000) / 100000,
    matchScore,
    pinOutcomes,
  };
}

/**
 * Re-evaluates a SolvedCandidate after manual parameter fine-tuning so RMS error,
 * matchScore, and per-pin Verlet landing outcomes update in real time.
 */
export function reevaluateCandidate(
  pins: readonly WarpPin[],
  candidate: SolvedCandidate,
  maxSteps = 80
): SolvedCandidate {
  const ws = createSingleGeneratorWorkspace();
  const baselineRms = computeBaselineDisplacementRms(pins);
  return buildSolvedCandidate(
    ws,
    pins,
    candidate.sdfId,
    candidate.fieldType,
    candidate.params,
    baselineRms,
    maxSteps
  );
}

/**
 * Extracts the exact 2D zero-isosurface contour of a candidate SDF sliced by the
 * z = 0 control plane using marching squares in the candidate's rotated/scaled frame.
 */
function extractSdfCrossSectionContours(
  ws: SingleGeneratorWorkspace,
  shape: WormholeShapeId,
  params: CandidateParams,
  gridN = 48
): SdfContourSegment[] {
  const maxScale = Math.max(params.scaleX, params.scaleY, params.scaleZ);
  const halfExtent = Math.min(4.0, Math.max(0.8, params.throatRadius * maxScale * 1.65 + 0.35));
  const minX = Math.max(WARP_DOMAIN_MIN, params.x - halfExtent);
  const maxX = Math.min(WARP_DOMAIN_MAX, params.x + halfExtent);
  const minY = Math.max(WARP_DOMAIN_MIN, params.y - halfExtent);
  const maxY = Math.min(WARP_DOMAIN_MAX, params.y + halfExtent);

  const qx = -ws.mouthA.quat[0];
  const qy = -ws.mouthA.quat[1];
  const qz = -ws.mouthA.quat[2];
  const qw = ws.mouthA.quat[3];
  const scale = ws.mouthA.scale;
  const radius = ws.mouthA.mouth.radius;

  const evalSdf2D = (wx: number, wy: number): number => {
    const dx = wx - params.x;
    const dy = wy - params.y;
    const dz = -params.z; // Slice on the z = 0 control plane: world z (0) - generator center z
    const tx = qy * dz - qz * dy + qw * dx;
    const ty = qz * dx - qx * dz + qw * dy;
    const tz = qx * dy - qy * dx + qw * dz;
    const lpx = dx + 2.0 * (qy * tz - qz * ty);
    const lpy = dy + 2.0 * (qz * tx - qx * tz);
    const lpz = dz + 2.0 * (qx * ty - qy * tx);
    return wormholeSdf(shape, lpx, lpy, lpz, radius, scale);
  };

  const stride = gridN + 1;
  const field = new Float32Array(stride * stride);
  const stepX = (maxX - minX) / gridN;
  const stepY = (maxY - minY) / gridN;

  for (let iy = 0; iy <= gridN; iy++) {
    const y = minY + iy * stepY;
    for (let ix = 0; ix <= gridN; ix++) {
      const x = minX + ix * stepX;
      field[iy * stride + ix] = evalSdf2D(x, y);
    }
  }

  const segments: SdfContourSegment[] = [];
  const interp = (a: number, b: number, fa: number, fb: number): number => {
    const denom = fa - fb;
    if (Math.abs(denom) < 1e-8) return (a + b) * 0.5;
    const t = Math.max(0, Math.min(1, fa / denom));
    return a + t * (b - a);
  };

  for (let iy = 0; iy < gridN; iy++) {
    const y0 = minY + iy * stepY;
    const y1 = y0 + stepY;
    for (let ix = 0; ix < gridN; ix++) {
      const x0 = minX + ix * stepX;
      const x1 = x0 + stepX;

      const f00 = field[iy * stride + ix];
      const f10 = field[iy * stride + ix + 1];
      const f11 = field[(iy + 1) * stride + ix + 1];
      const f01 = field[(iy + 1) * stride + ix];

      const crossings: Array<[number, number]> = [];
      if ((f00 <= 0) !== (f10 <= 0)) crossings.push([interp(x0, x1, f00, f10), y0]);
      if ((f10 <= 0) !== (f11 <= 0)) crossings.push([x1, interp(y0, y1, f10, f11)]);
      if ((f11 <= 0) !== (f01 <= 0)) crossings.push([interp(x1, x0, f11, f01), y1]);
      if ((f01 <= 0) !== (f00 <= 0)) crossings.push([x0, interp(y1, y0, f01, f00)]);

      if (crossings.length === 2) {
        segments.push([
          crossings[0][0],
          crossings[0][1],
          crossings[1][0],
          crossings[1][1],
        ]);
      } else if (crossings.length === 4) {
        segments.push([
          crossings[0][0],
          crossings[0][1],
          crossings[1][0],
          crossings[1][1],
        ]);
        segments.push([
          crossings[2][0],
          crossings[2][1],
          crossings[3][0],
          crossings[3][1],
        ]);
      }
    }
  }

  return segments;
}

/**
 * Phase 3 Visual Diagnostics:
 * Computes a live Verlet-warped Cartesian grid mesh across [-4, +4] x [-4, +4]
 * plus the candidate SDF's exact rotated/tilted/stretched 2D cross-section silhouette.
 */
export function computeFittedGridMesh(
  candidate: SolvedCandidate,
  resolution = 17
): FittedGridMesh {
  const res = Math.max(5, Math.min(25, Math.round(resolution)));
  const ws = createSingleGeneratorWorkspace();
  const shape = parseShapeId(candidate.sdfId);
  const params = clampCandidateParams(candidate.params);
  updateWorkspaceCandidate(ws, shape, candidate.fieldType, params);

  const traceOpts = { startUniverse: 0, maxSteps: 80, maxCrossings: 2 };
  const vertices: FittedGridVertex[] = new Array(res * res);
  const span = WARP_DOMAIN_MAX - WARP_DOMAIN_MIN;

  for (let iy = 0; iy < res; iy++) {
    const startY = WARP_DOMAIN_MIN + (iy / (res - 1)) * span;
    for (let ix = 0; ix < res; ix++) {
      const startX = WARP_DOMAIN_MIN + (ix / (res - 1)) * span;
      const out = traceCatastropheRayEndpoint(
        ws.mv,
        startX,
        startY,
        traceOpts,
        ws.rayOut
      );
      vertices[iy * res + ix] = {
        startX,
        startY,
        finalX: out.finalX,
        finalY: out.finalY,
        crossedThroat: out.crossedThroat,
      };
    }
  }

  const contourSegments = extractSdfCrossSectionContours(ws, shape, params, 48);
  return {
    resolution: res,
    vertices,
    contourSegments,
  };
}
