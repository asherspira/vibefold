import {
  SOLVER_BOUNDS,
  buildSolvedCandidate,
  clampCandidateParams,
  computeBaselineDisplacementRms,
  createSingleGeneratorWorkspace,
  evaluateCandidateFast,
  normalizeAngleRad,
  parseShapeId,
  type CandidateParams,
  type SingleGeneratorWorkspace,
} from './evaluator.ts';
import { DISPLACEMENT_EPSILON, summarizeWarpPins } from './pinUtils.ts';
import { WORMHOLE_SHAPES } from '../../utils/wormholeSdf.ts';
import { getPolyhedronMeta, isPolyhedronShape } from '../../utils/polyhedra/polyhedronLibrary.ts';
import type {
  SolvedCandidate,
  SolverConstraints,
  WarpFieldType,
  WarpPin,
} from './types.ts';

export type SolverProgressStage = 'heuristic' | 'coarse' | 'refine' | 'finalize';

export interface SolverProgressEvent {
  stage: SolverProgressStage;
  percent: number;
  detail: string;
  shapesDone?: number;
  shapesTotal?: number;
  bestScore?: number;
  bestLabel?: string;
}

export interface SolveWarpResult {
  candidates: SolvedCandidate[];
  evaluations: number;
  elapsedMs: number;
  aborted: boolean;
}

export interface InitialGuess {
  attractorCenter: [number, number];
  repellerCenter: [number, number];
  cuspCenter: [number, number];
  throatRadius: number;
  distortionStrength: number;
  rotation: number;
  anisotropyRatio: number;
  /** Weighted RMS perpendicular residual of the radial-line intersection (null if unavailable). */
  radialLineResidual: number | null;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function isZRotationInvariant(sdfId: string, fieldType: WarpFieldType): boolean {
  return sdfId === '0' && fieldType !== 'cusp';
}

interface RadialCenterEstimate {
  center: [number, number];
  lineResidual: number;
}

/**
 * Closed-form 2x2 least-squares intersection of pin deflection lines
 * L_i: start_i + t * (target_i - start_i).
 * Exact only for axisymmetric/isotropic radial lenses (e.g. an unstretched sphere),
 * where every non-throat deflection line passes through (x0, y0). Anisotropic, tilted,
 * or faceted shapes (e.g. a rotated cuboid) have non-central face-normal gradients,
 * so callers must inspect `lineResidual` before trusting this center.
 */
function estimateRadialIntersectionCenter(
  pins: readonly WarpPin[]
): RadialCenterEstimate | null {
  let a11 = 0;
  let a12 = 0;
  let a22 = 0;
  let b1 = 0;
  let b2 = 0;
  let count = 0;
  let totalW = 0;

  for (let i = 0; i < pins.length; i++) {
    const p = pins[i];
    if (p.expectThroat) continue;
    const dx = p.targetXY[0] - p.startXY[0];
    const dy = p.targetXY[1] - p.startXY[1];
    const len = Math.hypot(dx, dy);
    if (len <= DISPLACEMENT_EPSILON) continue;

    const nx = -dy / len;
    const ny = dx / len;
    const w = Math.max(0.01, p.weight ?? 1) * Math.min(len, 2.5);
    const rhs = nx * p.startXY[0] + ny * p.startXY[1];

    a11 += w * nx * nx;
    a12 += w * nx * ny;
    a22 += w * ny * ny;
    b1 += w * nx * rhs;
    b2 += w * ny * rhs;
    totalW += w;
    count++;
  }

  if (count < 2 || totalW <= 1e-6) return null;
  const trace = a11 + a22;
  const det = a11 * a22 - a12 * a12;
  if (trace <= 1e-6 || det <= 0.04 * trace * trace) return null;

  const cx = (a22 * b1 - a12 * b2) / det;
  const cy = (-a12 * b1 + a11 * b2) / det;
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
  if (Math.abs(cx) > 4.2 || Math.abs(cy) > 4.2) return null;

  // Measure weighted RMS perpendicular distance of (cx, cy) from each deflection line
  let sumSqPerp = 0;
  for (let i = 0; i < pins.length; i++) {
    const p = pins[i];
    if (p.expectThroat) continue;
    const dx = p.targetXY[0] - p.startXY[0];
    const dy = p.targetXY[1] - p.startXY[1];
    const len = Math.hypot(dx, dy);
    if (len <= DISPLACEMENT_EPSILON) continue;

    const nx = -dy / len;
    const ny = dx / len;
    const w = Math.max(0.01, p.weight ?? 1) * Math.min(len, 2.5);
    const perp = nx * (cx - p.startXY[0]) + ny * (cy - p.startXY[1]);
    sumSqPerp += w * perp * perp;
  }
  const lineResidual = Math.sqrt(sumSqPerp / totalW);

  return {
    center: [
      clamp(cx, SOLVER_BOUNDS.xMin, SOLVER_BOUNDS.xMax),
      clamp(cy, SOLVER_BOUNDS.yMin, SOLVER_BOUNDS.yMax),
    ],
    lineResidual,
  };
}

/**
 * Stage 0 — Geometric Heuristic Initializer.
 * Estimates starting center, throat radius, distortion strength, dominant orientation,
 * and anisotropic aspect ratio directly from the sketched pin vectors.
 */
export function estimateInitialGuess(pins: readonly WarpPin[]): InitialGuess {
  const summary = summarizeWarpPins(pins);
  let sumStartW = 0;
  let startX = 0;
  let startY = 0;
  let sumTargetW = 0;
  let targetX = 0;
  let targetY = 0;
  let sumMidW = 0;
  let midX = 0;
  let midY = 0;

  let throatCount = 0;
  let throatX = 0;
  let throatY = 0;

  // Covariance of displacement vectors for dominant shear/anisotropy angle & aspect
  let covXX = 0;
  let covXY = 0;
  let covYY = 0;

  for (let i = 0; i < pins.length; i++) {
    const p = pins[i];
    const baseW = Math.max(0.01, p.weight ?? 1);
    const dx = p.targetXY[0] - p.startXY[0];
    const dy = p.targetXY[1] - p.startXY[1];
    const mag = Math.hypot(dx, dy);

    if (p.expectThroat) {
      throatCount++;
      throatX += p.startXY[0];
      throatY += p.startXY[1];
    }

    if (mag > DISPLACEMENT_EPSILON || p.expectThroat) {
      const w = baseW * (Math.min(mag, 3.0) ** 2 + (p.expectThroat ? 0.6 : 0));
      sumStartW += w;
      startX += p.startXY[0] * w;
      startY += p.startXY[1] * w;

      sumTargetW += w;
      targetX += p.targetXY[0] * w;
      targetY += p.targetXY[1] * w;

      sumMidW += w;
      midX += (p.startXY[0] + p.targetXY[0]) * 0.5 * w;
      midY += (p.startXY[1] + p.targetXY[1]) * 0.5 * w;

      if (!p.expectThroat) {
        covXX += baseW * dx * dx;
        covXY += baseW * dx * dy;
        covYY += baseW * dy * dy;
      }
    }
  }

  const radialEstimate = estimateRadialIntersectionCenter(pins);
  const radialLineResidual = radialEstimate ? radialEstimate.lineResidual : null;
  const RADIAL_TRUST_THRESHOLD = 0.28;
  const radialCenter =
    radialEstimate && radialEstimate.lineResidual <= RADIAL_TRUST_THRESHOLD
      ? radialEstimate.center
      : null;

  const midCenter: [number, number] | null =
    sumMidW > 1e-6
      ? [
          clamp(midX / sumMidW, SOLVER_BOUNDS.xMin, SOLVER_BOUNDS.xMax),
          clamp(midY / sumMidW, SOLVER_BOUNDS.yMin, SOLVER_BOUNDS.yMax),
        ]
      : null;

  const throatCentroid: [number, number] | null =
    throatCount > 0
      ? [
          clamp(throatX / throatCount, SOLVER_BOUNDS.xMin, SOLVER_BOUNDS.xMax),
          clamp(throatY / throatCount, SOLVER_BOUNDS.yMin, SOLVER_BOUNDS.yMax),
        ]
      : null;

  let attractorCenter: [number, number] = [0, 0];
  let repellerCenter: [number, number] = [0, 0];
  let cuspCenter: [number, number] = [0, 0];

  if (radialCenter) {
    attractorCenter = radialCenter;
    repellerCenter = radialCenter;
    cuspCenter = midCenter ?? radialCenter;
  } else if (throatCentroid) {
    attractorCenter = throatCentroid;
    repellerCenter = throatCentroid;
    cuspCenter = midCenter ?? throatCentroid;
  } else if (sumMidW > 1e-6 && midCenter) {
    attractorCenter = [
      clamp(targetX / sumTargetW, SOLVER_BOUNDS.xMin, SOLVER_BOUNDS.xMax),
      clamp(targetY / sumTargetW, SOLVER_BOUNDS.yMin, SOLVER_BOUNDS.yMax),
    ];
    repellerCenter = [
      clamp(startX / sumStartW, SOLVER_BOUNDS.xMin, SOLVER_BOUNDS.xMax),
      clamp(startY / sumStartW, SOLVER_BOUNDS.yMin, SOLVER_BOUNDS.yMax),
    ];
    cuspCenter = midCenter;
  }

  // Estimate throat radius so it contains all expectThroat pins while respecting outer non-throat pins
  let throatRadius = 0.72;
  let minNonThroatDist = Infinity;
  for (const p of pins) {
    if (p.expectThroat) continue;
    const d = Math.hypot(
      p.startXY[0] - attractorCenter[0],
      p.startXY[1] - attractorCenter[1]
    );
    if (d < minNonThroatDist) minNonThroatDist = d;
  }

  if (throatCount > 0) {
    let maxThroatDist = 0;
    for (const p of pins) {
      if (!p.expectThroat) continue;
      const d = Math.hypot(
        p.startXY[0] - attractorCenter[0],
        p.startXY[1] - attractorCenter[1]
      );
      if (d > maxThroatDist) maxThroatDist = d;
    }

    if (maxThroatDist > 1e-4) {
      const minContaining = maxThroatDist * 1.05;
      const rawRadius =
        Number.isFinite(minNonThroatDist) && minNonThroatDist > minContaining
          ? Math.min(maxThroatDist * 1.18, 0.5 * (maxThroatDist + minNonThroatDist))
          : maxThroatDist * 1.08;
      throatRadius = clamp(
        Math.max(minContaining, rawRadius),
        SOLVER_BOUNDS.radiusMin,
        SOLVER_BOUNDS.radiusMax
      );
    } else if (Number.isFinite(minNonThroatDist)) {
      throatRadius = clamp(minNonThroatDist * 0.5, 0.35, 1.15);
    } else {
      throatRadius = 0.55;
    }
  } else if (Number.isFinite(minNonThroatDist)) {
    throatRadius = clamp(minNonThroatDist * 0.58, 0.32, 1.15);
  }

  // Estimate distortion strength from non-throat pin deflections only
  let nonThroatDispSum = 0;
  let nonThroatCount = 0;
  for (const p of pins) {
    if (p.expectThroat) continue;
    nonThroatDispSum += Math.hypot(
      p.targetXY[0] - p.startXY[0],
      p.targetXY[1] - p.startXY[1]
    );
    nonThroatCount++;
  }
  const meanNonThroatDisp =
    nonThroatCount > 0 ? nonThroatDispSum / nonThroatCount : summary.meanDisplacement;
  const distortionStrength = clamp(
    0.45 + meanNonThroatDisp * 0.85,
    0.35,
    1.85
  );

  // Dominant eigenvector angle & eigenvalue ratio of 2x2 displacement covariance
  const rotation =
    Math.abs(covXY) > 1e-6 || Math.abs(covXX - covYY) > 1e-6
      ? normalizeAngleRad(0.5 * Math.atan2(2 * covXY, covXX - covYY))
      : 0;
  const tr = covXX + covYY;
  const disc = Math.hypot(covXX - covYY, 2 * covXY);
  const lam1 = Math.max(0, 0.5 * (tr + disc));
  const lam2 = Math.max(0, 0.5 * (tr - disc));
  const anisotropyRatio = clamp(Math.sqrt((lam1 + 0.08) / (lam2 + 0.08)), 1.0, 2.0);

  return {
    attractorCenter,
    repellerCenter,
    cuspCenter,
    throatRadius,
    distortionStrength,
    rotation,
    anisotropyRatio,
    radialLineResidual,
  };
}

function centerForField(guess: InitialGuess, fieldType: WarpFieldType): [number, number] {
  if (fieldType === 'attractor') return guess.attractorCenter;
  if (fieldType === 'repeller') return guess.repellerCenter;
  return guess.cuspCenter;
}

interface CoarseCandidate {
  sdfId: string;
  fieldType: WarpFieldType;
  params: CandidateParams;
  loss: number;
}

interface SimplexVertex {
  vec: number[];
  loss: number;
}

/**
 * Optimization modes for hierarchical Nelder-Mead:
 * - 'core4': [x, y, strength, radius] (isotropic Sphere)
 * - 'core5': [x, y, rotZ, strength, radius] (isotropic oriented SDF)
 * - 'aniso8': [x, y, rotZ, strength, radius, scaleX, scaleY, scaleZ] (3-axis stretched ellipsoid without tilt degeneracy)
 * - 'full10': [x, y, rotZ, rotX, rotY, strength, radius, scaleX, scaleY, scaleZ] (full 3D tilt & stretch)
 */
type OptimizationMode = 'core4' | 'core5' | 'aniso8' | 'full10';

function packParamsForMode(
  params: CandidateParams,
  mode: OptimizationMode,
  optimizeZ: boolean
): number[] {
  let vec: number[];
  switch (mode) {
    case 'core4':
      vec = [params.x, params.y, params.distortionStrength, params.throatRadius];
      break;
    case 'core5':
      vec = [
        params.x,
        params.y,
        params.rotation,
        params.distortionStrength,
        params.throatRadius,
      ];
      break;
    case 'aniso8':
      vec = [
        params.x,
        params.y,
        params.rotation,
        params.distortionStrength,
        params.throatRadius,
        params.scaleX,
        params.scaleY,
        params.scaleZ,
      ];
      break;
    case 'full10':
      vec = [
        params.x,
        params.y,
        params.rotation,
        params.rotX,
        params.rotY,
        params.distortionStrength,
        params.throatRadius,
        params.scaleX,
        params.scaleY,
        params.scaleZ,
      ];
      break;
  }
  if (optimizeZ) vec.push(params.z);
  return vec;
}

function clampVecForMode(
  vec: number[],
  mode: OptimizationMode,
  optimizeZ: boolean
): number[] {
  vec[0] = clamp(vec[0], SOLVER_BOUNDS.xMin, SOLVER_BOUNDS.xMax);
  vec[1] = clamp(vec[1], SOLVER_BOUNDS.yMin, SOLVER_BOUNDS.yMax);

  if (mode === 'core4') {
    vec[2] = clamp(vec[2], SOLVER_BOUNDS.strengthMin, SOLVER_BOUNDS.strengthMax);
    vec[3] = clamp(vec[3], SOLVER_BOUNDS.radiusMin, SOLVER_BOUNDS.radiusMax);
  } else if (mode === 'core5') {
    vec[3] = clamp(vec[3], SOLVER_BOUNDS.strengthMin, SOLVER_BOUNDS.strengthMax);
    vec[4] = clamp(vec[4], SOLVER_BOUNDS.radiusMin, SOLVER_BOUNDS.radiusMax);
  } else if (mode === 'aniso8') {
    vec[3] = clamp(vec[3], SOLVER_BOUNDS.strengthMin, SOLVER_BOUNDS.strengthMax);
    vec[4] = clamp(vec[4], SOLVER_BOUNDS.radiusMin, SOLVER_BOUNDS.radiusMax);
    vec[5] = clamp(vec[5], SOLVER_BOUNDS.scaleMin, SOLVER_BOUNDS.scaleMax);
    vec[6] = clamp(vec[6], SOLVER_BOUNDS.scaleMin, SOLVER_BOUNDS.scaleMax);
    vec[7] = clamp(vec[7], SOLVER_BOUNDS.scaleMin, SOLVER_BOUNDS.scaleMax);
  } else {
    vec[3] = clamp(vec[3], SOLVER_BOUNDS.tiltMin, SOLVER_BOUNDS.tiltMax);
    vec[4] = clamp(vec[4], SOLVER_BOUNDS.tiltMin, SOLVER_BOUNDS.tiltMax);
    vec[5] = clamp(vec[5], SOLVER_BOUNDS.strengthMin, SOLVER_BOUNDS.strengthMax);
    vec[6] = clamp(vec[6], SOLVER_BOUNDS.radiusMin, SOLVER_BOUNDS.radiusMax);
    vec[7] = clamp(vec[7], SOLVER_BOUNDS.scaleMin, SOLVER_BOUNDS.scaleMax);
    vec[8] = clamp(vec[8], SOLVER_BOUNDS.scaleMin, SOLVER_BOUNDS.scaleMax);
    vec[9] = clamp(vec[9], SOLVER_BOUNDS.scaleMin, SOLVER_BOUNDS.scaleMax);
  }
  if (optimizeZ) {
    const zIdx = vec.length - 1;
    vec[zIdx] = clamp(vec[zIdx], SOLVER_BOUNDS.zMin, SOLVER_BOUNDS.zMax);
  }
  return vec;
}

function unpackParamsForMode(
  vec: readonly number[],
  base: CandidateParams,
  mode: OptimizationMode,
  optimizeZ: boolean
): CandidateParams {
  const z = optimizeZ ? vec[vec.length - 1] : base.z;
  switch (mode) {
    case 'core4':
      return {
        ...base,
        x: vec[0],
        y: vec[1],
        z,
        distortionStrength: vec[2],
        throatRadius: vec[3],
      };
    case 'core5':
      return {
        ...base,
        x: vec[0],
        y: vec[1],
        z,
        rotation: vec[2],
        distortionStrength: vec[3],
        throatRadius: vec[4],
      };
    case 'aniso8':
      return {
        ...base,
        x: vec[0],
        y: vec[1],
        z,
        rotation: vec[2],
        distortionStrength: vec[3],
        throatRadius: vec[4],
        scaleX: vec[5],
        scaleY: vec[6],
        scaleZ: vec[7],
      };
    case 'full10':
      return {
        ...base,
        x: vec[0],
        y: vec[1],
        z,
        rotation: vec[2],
        rotX: vec[3],
        rotY: vec[4],
        distortionStrength: vec[5],
        throatRadius: vec[6],
        scaleX: vec[7],
        scaleY: vec[8],
        scaleZ: vec[9],
      };
  }
}

function getDeltasForMode(
  initial: CandidateParams,
  mode: OptimizationMode,
  stepScale: number,
  optimizeZ: boolean
): number[] {
  const dPos = 0.42 * stepScale;
  const dRot = 0.48 * stepScale;
  const dTilt = 0.36 * stepScale;
  const dStr = Math.max(0.22, initial.distortionStrength * 0.32) * stepScale;
  const dRad = Math.max(0.16, initial.throatRadius * 0.28) * stepScale;
  const dScale = 0.34 * stepScale;
  const dZ = 0.45 * stepScale;

  let deltas: number[];
  switch (mode) {
    case 'core4':
      deltas = [dPos, dPos, dStr, dRad];
      break;
    case 'core5':
      deltas = [dPos, dPos, dRot, dStr, dRad];
      break;
    case 'aniso8':
      deltas = [dPos, dPos, dRot, dStr, dRad, dScale, dScale, dScale];
      break;
    case 'full10':
      deltas = [dPos, dPos, dRot, dTilt, dTilt, dStr, dRad, dScale, dScale, dScale * 0.85];
      break;
  }
  if (optimizeZ) deltas.push(dZ);
  return deltas;
}

/**
 * Bounded Nelder-Mead simplex optimizer supporting core 4D/5D passes and
 * extended 7D/10D anisotropic scaling + 3D Euler tilt (+ optional Z-depth) passes.
 */
function runNelderMeadPass(
  ws: SingleGeneratorWorkspace,
  pins: readonly WarpPin[],
  sdfId: string,
  fieldType: WarpFieldType,
  initial: CandidateParams,
  mode: OptimizationMode,
  stepScale: number,
  maxIters: number,
  maxRaySteps: number,
  evalCounter: { count: number },
  regularizationWeight = 0,
  optimizeZ = false
): { params: CandidateParams; loss: number } {
  const shape = parseShapeId(sdfId);
  const startVec = packParamsForMode(initial, mode, optimizeZ);
  const dim = startVec.length;
  const deltas = getDeltasForMode(initial, mode, stepScale, optimizeZ);

  const evalVec = (vec: number[]): number => {
    clampVecForMode(vec, mode, optimizeZ);
    evalCounter.count++;
    const p = unpackParamsForMode(vec, initial, mode, optimizeZ);
    return evaluateCandidateFast(
      ws,
      pins,
      shape,
      fieldType,
      p,
      maxRaySteps,
      regularizationWeight
    ).loss;
  };

  const simplex: SimplexVertex[] = [];
  const v0 = startVec.slice();
  simplex.push({ vec: v0, loss: evalVec(v0) });

  for (let d = 0; d < dim; d++) {
    const vd = startVec.slice();
    vd[d] += deltas[d];
    clampVecForMode(vd, mode, optimizeZ);
    if (Math.abs(vd[d] - startVec[d]) < deltas[d] * 0.25) {
      vd[d] = startVec[d] - deltas[d];
      clampVecForMode(vd, mode, optimizeZ);
    }
    simplex.push({ vec: vd, loss: evalVec(vd) });
  }

  const alpha = 1.0;
  const gamma = 2.0;
  const rho = 0.5;
  const sigma = 0.5;

  const centroid = new Array<number>(dim);
  const xr = new Array<number>(dim);
  const xe = new Array<number>(dim);
  const xc = new Array<number>(dim);

  for (let iter = 0; iter < maxIters; iter++) {
    simplex.sort((a, b) => a.loss - b.loss);

    const best = simplex[0];
    const worst = simplex[dim];
    const secondWorst = simplex[dim - 1];

    if (worst.loss - best.loss < 1e-6) {
      let maxCoordSpan = 0;
      for (let d = 0; d < dim; d++) {
        const span = Math.abs(worst.vec[d] - best.vec[d]);
        if (span > maxCoordSpan) maxCoordSpan = span;
      }
      if (maxCoordSpan < 2e-3) break;
    }

    for (let d = 0; d < dim; d++) {
      let sum = 0;
      for (let i = 0; i < dim; i++) sum += simplex[i].vec[d];
      centroid[d] = sum / dim;
    }

    // Reflection
    for (let d = 0; d < dim; d++) {
      xr[d] = centroid[d] + alpha * (centroid[d] - worst.vec[d]);
    }
    const rLoss = evalVec(xr);

    if (rLoss < secondWorst.loss && rLoss >= best.loss) {
      simplex[dim] = { vec: xr.slice(), loss: rLoss };
      continue;
    }

    // Expansion
    if (rLoss < best.loss) {
      for (let d = 0; d < dim; d++) {
        xe[d] = centroid[d] + gamma * (xr[d] - centroid[d]);
      }
      const eLoss = evalVec(xe);
      if (eLoss < rLoss) {
        simplex[dim] = { vec: xe.slice(), loss: eLoss };
      } else {
        simplex[dim] = { vec: xr.slice(), loss: rLoss };
      }
      continue;
    }

    // Contraction
    if (rLoss < worst.loss) {
      for (let d = 0; d < dim; d++) {
        xc[d] = centroid[d] + rho * (xr[d] - centroid[d]);
      }
      const cLoss = evalVec(xc);
      if (cLoss <= rLoss) {
        simplex[dim] = { vec: xc.slice(), loss: cLoss };
        continue;
      }
    } else {
      for (let d = 0; d < dim; d++) {
        xc[d] = centroid[d] + rho * (worst.vec[d] - centroid[d]);
      }
      const cLoss = evalVec(xc);
      if (cLoss < worst.loss) {
        simplex[dim] = { vec: xc.slice(), loss: cLoss };
        continue;
      }
    }

    // Shrink
    for (let i = 1; i <= dim; i++) {
      for (let d = 0; d < dim; d++) {
        simplex[i].vec[d] = best.vec[d] + sigma * (simplex[i].vec[d] - best.vec[d]);
      }
      simplex[i].loss = evalVec(simplex[i].vec);
    }
  }

  simplex.sort((a, b) => a.loss - b.loss);
  const winner = simplex[0];
  return {
    params: clampCandidateParams(unpackParamsForMode(winner.vec, initial, mode, optimizeZ)),
    loss: winner.loss,
  };
}

/**
 * Complete 3-Stage Hybrid Inverse Solver with optional 3D tilt (rotX, rotY),
 * anisotropic scaling (scaleX, scaleY, scaleZ), and Z-depth optimization:
 *  - Stage 0: Geometric Heuristic Initializer (2x2 ray intersection + covariance anisotropy)
 *  - Stage 1: Fast Coarse Sweep across all allowed (SDF, FieldType) pairs
 *  - Stage 2: Hierarchical Bounded Nelder-Mead (Core 4D/5D -> Extended 7D/10D Tilt & Stretch)
 * Returns the Top 3 ranked SolvedCandidates evaluated at full Verlet accuracy.
 */
export function solveWarpToSdf(
  pins: readonly WarpPin[],
  constraints: SolverConstraints,
  opts?: {
    onProgress?: (event: SolverProgressEvent) => void;
    /** Optional progressive preview callback invoked after Stage 1 and Stage 2A. */
    onInterimCandidates?: (candidates: SolvedCandidate[]) => void;
    shouldAbort?: () => boolean;
    topKFinalists?: number;
  }
): SolveWarpResult {
  const tStart = performance.now();
  const evalCounter = { count: 0 };

  if (
    pins.length === 0 ||
    constraints.candidateSdfIds.length === 0 ||
    constraints.allowedFieldTypes.length === 0
  ) {
    return {
      candidates: [],
      evaluations: 0,
      elapsedMs: Math.round(performance.now() - tStart),
      aborted: false,
    };
  }

  const ws = createSingleGeneratorWorkspace();
  const baselineRms = computeBaselineDisplacementRms(pins);
  const zDepth = clamp(constraints.zDepth, SOLVER_BOUNDS.zMin, SOLVER_BOUNDS.zMax);
  const allowAniso = constraints.allowAnisotropicTransform !== false;
  const optimizeZ = constraints.optimizeZDepth === true;

  // Stage 0: Heuristic Initializer
  opts?.onProgress?.({
    stage: 'heuristic',
    percent: 4,
    detail: 'Estimating center, orientation, and anisotropy from pin vectors…',
  });
  const guess = estimateInitialGuess(pins);

  // Stage 1: Fast Coarse Sweep across (sdfId × allowedFieldTypes)
  const pairs: Array<{ sdfId: string; fieldType: WarpFieldType }> = [];
  for (const sdfId of constraints.candidateSdfIds) {
    for (const fieldType of constraints.allowedFieldTypes) {
      pairs.push({ sdfId, fieldType });
    }
  }

  const coarseResults: CoarseCandidate[] = [];
  const scaleProbes: ReadonlyArray<readonly [number, number]> = [
    [0.55, 0.72],
    [0.95, 0.92],
    [1.45, 1.1],
    [1.85, 0.62],
  ];
  const absoluteProbes: ReadonlyArray<readonly [number, number]> = [
    [0.9, 0.68],
    [1.35, 0.82],
  ];

  const stretchFactor = Math.sqrt(Math.max(1.25, guess.anisotropyRatio));

  for (let idx = 0; idx < pairs.length; idx++) {
    if (opts?.shouldAbort?.()) {
      return {
        candidates: [],
        evaluations: evalCounter.count,
        elapsedMs: Math.round(performance.now() - tStart),
        aborted: true,
      };
    }

    const { sdfId, fieldType } = pairs[idx];
    const shape = parseShapeId(sdfId);
    const primaryCenter = centerForField(guess, fieldType);
    const rotAngles = isZRotationInvariant(sdfId, fieldType)
      ? [0]
      : [
          guess.rotation,
          normalizeAngleRad(guess.rotation + Math.PI * 0.25),
          normalizeAngleRad(guess.rotation + Math.PI * 0.5),
          normalizeAngleRad(guess.rotation + Math.PI * 0.75),
        ];

    let bestLoss = Infinity;
    let bestParams: CandidateParams = clampCandidateParams({
      x: primaryCenter[0],
      y: primaryCenter[1],
      z: zDepth,
      rotation: rotAngles[0],
      rotX: 0,
      rotY: 0,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
      distortionStrength: guess.distortionStrength,
      throatRadius: guess.throatRadius,
    });

    for (let rIdx = 0; rIdx < rotAngles.length; rIdx++) {
      const rot = rotAngles[rIdx];
      for (let sIdx = 0; sIdx < scaleProbes.length; sIdx++) {
        const [gMult, rMult] = scaleProbes[sIdx];
        const candidate = clampCandidateParams({
          x: primaryCenter[0],
          y: primaryCenter[1],
          z: zDepth,
          rotation: rot,
          rotX: 0,
          rotY: 0,
          scaleX: 1,
          scaleY: 1,
          scaleZ: 1,
          distortionStrength: guess.distortionStrength * gMult,
          throatRadius: guess.throatRadius * rMult,
        });
        evalCounter.count++;
        const res = evaluateCandidateFast(ws, pins, shape, fieldType, candidate, 80);
        if (res.loss < bestLoss) {
          bestLoss = res.loss;
          bestParams = candidate;
        }
      }
      if (rIdx === 0) {
        for (let aIdx = 0; aIdx < absoluteProbes.length; aIdx++) {
          const [absG, absR] = absoluteProbes[aIdx];
          const candidate = clampCandidateParams({
            x: primaryCenter[0],
            y: primaryCenter[1],
            z: zDepth,
            rotation: rot,
            rotX: 0,
            rotY: 0,
            scaleX: 1,
            scaleY: 1,
            scaleZ: 1,
            distortionStrength: absG,
            throatRadius: absR,
          });
          evalCounter.count++;
          const res = evaluateCandidateFast(ws, pins, shape, fieldType, candidate, 80);
          if (res.loss < bestLoss) {
            bestLoss = res.loss;
            bestParams = candidate;
          }
        }
      }
    }

    // Secondary center check if cusp/midpoint center differs meaningfully from primary center
    const altCenter = guess.cuspCenter;
    if (
      Math.hypot(altCenter[0] - primaryCenter[0], altCenter[1] - primaryCenter[1]) > 0.2
    ) {
      const altCandidate = clampCandidateParams({
        ...bestParams,
        x: altCenter[0],
        y: altCenter[1],
      });
      evalCounter.count++;
      const altRes = evaluateCandidateFast(ws, pins, shape, fieldType, altCandidate, 80);
      if (altRes.loss < bestLoss) {
        bestLoss = altRes.loss;
        bestParams = altCandidate;
      }
    }

    // 4-point XY cross-probe around best coarse center
    const baseX = bestParams.x;
    const baseY = bestParams.y;
    const crossOffsets: ReadonlyArray<readonly [number, number]> = [
      [0.45, 0],
      [-0.45, 0],
      [0, 0.45],
      [0, -0.45],
    ];
    for (let cIdx = 0; cIdx < crossOffsets.length; cIdx++) {
      const [ox, oy] = crossOffsets[cIdx];
      const probe = clampCandidateParams({
        ...bestParams,
        x: baseX + ox,
        y: baseY + oy,
      });
      evalCounter.count++;
      const res = evaluateCandidateFast(ws, pins, shape, fieldType, probe, 80);
      if (res.loss < bestLoss) {
        bestLoss = res.loss;
        bestParams = probe;
      }
    }

    // Optional coarse Z-depth probes when Z-depth optimization is enabled
    if (optimizeZ) {
      const zOffsets: readonly number[] = [0.65, -0.65, 1.15, -1.15];
      const baseZ = bestParams.z;
      for (let zIdx = 0; zIdx < zOffsets.length; zIdx++) {
        const probe = clampCandidateParams({
          ...bestParams,
          z: baseZ + zOffsets[zIdx],
        });
        evalCounter.count++;
        const res = evaluateCandidateFast(ws, pins, shape, fieldType, probe, 80);
        if (res.loss < bestLoss) {
          bestLoss = res.loss;
          bestParams = probe;
        }
      }
    }

    // Optional coarse anisotropic stretch (including Z-axis elongation/compression) + 3D tilt probes
    if (allowAniso) {
      const extraProbes: CandidateParams[] = [
        clampCandidateParams({
          ...bestParams,
          rotation: guess.rotation,
          scaleX: clamp(stretchFactor * 1.25, 1.15, 2.0),
          scaleY: clamp(1 / (stretchFactor * 1.1), 0.5, 0.88),
        }),
        clampCandidateParams({
          ...bestParams,
          rotation: normalizeAngleRad(guess.rotation + Math.PI * 0.5),
          scaleX: clamp(stretchFactor * 1.25, 1.15, 2.0),
          scaleY: clamp(1 / (stretchFactor * 1.1), 0.5, 0.88),
        }),
        clampCandidateParams({
          ...bestParams,
          scaleZ: 1.65,
        }),
        clampCandidateParams({
          ...bestParams,
          scaleZ: 1.65,
          throatRadius: Math.min(bestParams.throatRadius * 0.55, 0.72),
          distortionStrength: Math.max(bestParams.distortionStrength, 1.1),
        }),
        clampCandidateParams({
          ...bestParams,
          scaleZ: 0.62,
        }),
        clampCandidateParams({
          ...bestParams,
          scaleZ: 0.62,
          throatRadius: Math.max(bestParams.throatRadius * 1.25, 0.85),
        }),
      ];
      if (sdfId !== '0') {
        extraProbes.push(
          clampCandidateParams({
            ...bestParams,
            rotX: 0.62,
            rotY: 0.0,
          }),
          clampCandidateParams({
            ...bestParams,
            rotX: 0.0,
            rotY: 0.62,
          })
        );
      }
      for (const ep of extraProbes) {
        evalCounter.count++;
        const res = evaluateCandidateFast(ws, pins, shape, fieldType, ep, 80, 1e-4);
        if (res.loss < bestLoss) {
          bestLoss = res.loss;
          bestParams = ep;
        }
      }
    }

    coarseResults.push({
      sdfId,
      fieldType,
      params: bestParams,
      loss: bestLoss,
    });

    if (idx % 3 === 0 || idx === pairs.length - 1) {
      const pct = 6 + Math.round(((idx + 1) / pairs.length) * 32);
      const bestSoFar = coarseResults.reduce(
        (best, item) => (item.loss < best.loss ? item : best),
        coarseResults[0] ?? { sdfId: '', fieldType: 'attractor' as const, params: bestParams, loss: Infinity }
      );
      const shapeCount = constraints.candidateSdfIds.length;
      const shapesDone = Math.min(shapeCount, Math.floor(idx / Math.max(1, constraints.allowedFieldTypes.length)) + 1);
      const bestShapeId = bestSoFar.sdfId ? parseShapeId(bestSoFar.sdfId) : 0;
      const bestName = isPolyhedronShape(bestShapeId)
        ? getPolyhedronMeta(bestShapeId)?.name ?? bestSoFar.sdfId
        : WORMHOLE_SHAPES.find((s) => s.id === bestShapeId)?.label ?? bestSoFar.sdfId;
      opts?.onProgress?.({
        stage: 'coarse',
        percent: pct,
        detail: `Shapes ${shapesDone}/${shapeCount} · sweep ${idx + 1}/${pairs.length}`,
        shapesDone,
        shapesTotal: shapeCount,
        bestScore: Number.isFinite(bestSoFar.loss) ? Math.max(0, 100 - bestSoFar.loss * 20) : undefined,
        bestLabel: bestSoFar.sdfId ? `${bestName} · ${bestSoFar.fieldType}` : undefined,
      });
    }
  }

  coarseResults.sort((a, b) => a.loss - b.loss);

  // Select diverse top-K finalists for Stage 2 Nelder-Mead refinement
  const maxFinalists = Math.min(opts?.topKFinalists ?? 8, coarseResults.length);
  const finalists: CoarseCandidate[] = [];
  const usedKeys = new Set<string>();

  for (const ft of constraints.allowedFieldTypes) {
    const topForFt = coarseResults.find((c) => c.fieldType === ft);
    if (topForFt && finalists.length < maxFinalists) {
      const key = `${topForFt.sdfId}:${topForFt.fieldType}`;
      if (!usedKeys.has(key)) {
        usedKeys.add(key);
        finalists.push(topForFt);
      }
    }
  }

  for (const c of coarseResults) {
    if (finalists.length >= maxFinalists) break;
    const key = `${c.sdfId}:${c.fieldType}`;
    if (usedKeys.has(key)) continue;
    usedKeys.add(key);
    finalists.push(c);
  }

  // Emit live Stage 1 coarse Top-3 preview so long sweeps feel immediately responsive
  if (opts?.onInterimCandidates && coarseResults.length > 0) {
    const stage1Preview = coarseResults
      .slice(0, 3)
      .map((item) => {
        evalCounter.count++;
        return buildSolvedCandidate(
          ws,
          pins,
          item.sdfId,
          item.fieldType,
          item.params,
          baselineRms,
          80
        );
      })
      .sort((a, b) => a.objectiveLoss - b.objectiveLoss || a.rmsError - b.rmsError);
    opts.onInterimCandidates(stage1Preview);
  }

  // Stage 2A: Core 4D/5D Nelder-Mead Simplex Refinement across all finalists
  const pass1Refined: Array<{
    sdfId: string;
    fieldType: WarpFieldType;
    params: CandidateParams;
    loss: number;
  }> = [];

  for (let i = 0; i < finalists.length; i++) {
    if (opts?.shouldAbort?.()) {
      return {
        candidates: [],
        evaluations: evalCounter.count,
        elapsedMs: Math.round(performance.now() - tStart),
        aborted: true,
      };
    }

    const fin = finalists[i];
    const pct = 40 + Math.round((i / Math.max(1, finalists.length)) * 28);
    opts?.onProgress?.({
      stage: 'refine',
      percent: pct,
      detail: `Aligning finalist ${i + 1}/${finalists.length} via Nelder-Mead…`,
    });

    const coreMode: OptimizationMode =
      isZRotationInvariant(fin.sdfId, fin.fieldType) &&
      Math.abs(fin.params.scaleX - fin.params.scaleY) < 0.02
        ? 'core4'
        : 'core5';

    const p1 = runNelderMeadPass(
      ws,
      pins,
      fin.sdfId,
      fin.fieldType,
      fin.params,
      coreMode,
      1.0,
      115,
      80,
      evalCounter,
      0,
      optimizeZ
    );

    const p1Polish = runNelderMeadPass(
      ws,
      pins,
      fin.sdfId,
      fin.fieldType,
      p1.params,
      coreMode,
      0.32,
      45,
      80,
      evalCounter,
      0,
      optimizeZ
    );

    const bestCore = p1Polish.loss <= p1.loss ? p1Polish : p1;
    pass1Refined.push({
      sdfId: fin.sdfId,
      fieldType: fin.fieldType,
      params: bestCore.params,
      loss: bestCore.loss,
    });
  }

  pass1Refined.sort((a, b) => a.loss - b.loss);

  // Emit Stage 2A core-aligned preview before running Stage 2B 3D tilt/stretch pass
  if (allowAniso && opts?.onInterimCandidates && pass1Refined.length > 0) {
    const stage2aPreview = pass1Refined
      .slice(0, 3)
      .map((item) => {
        evalCounter.count++;
        return buildSolvedCandidate(
          ws,
          pins,
          item.sdfId,
          item.fieldType,
          item.params,
          baselineRms,
          80
        );
      })
      .sort((a, b) => a.objectiveLoss - b.objectiveLoss || a.rmsError - b.rmsError);
    opts.onInterimCandidates(stage2aPreview);
  }

  // Stage 2B: Extended 3D Tilt & Anisotropic Scaling Refinement on Top 4 Finalists
  const refined = pass1Refined.slice();
  if (allowAniso) {
    const anisoCount = Math.min(4, refined.length);
    for (let i = 0; i < anisoCount; i++) {
      if (opts?.shouldAbort?.()) {
        return {
          candidates: [],
          evaluations: evalCounter.count,
          elapsedMs: Math.round(performance.now() - tStart),
          aborted: true,
        };
      }

      const item = refined[i];
      // Skip expensive 7D/10D pass if core fit is already virtually exact
      if (item.loss < 1e-4) continue;

      const pct = 70 + Math.round((i / Math.max(1, anisoCount)) * 22);
      opts?.onProgress?.({
        stage: 'refine',
        percent: pct,
        detail: `Optimizing 3D tilt & anisotropic scale (${i + 1}/${anisoCount})…`,
      });

      // For Sphere, optimize 3-axis anisotropic scale (aniso8, including scaleZ) first so
      // rotX/rotY nullspace degeneracy at scaleX=scaleY=scaleZ=1 does not stall Nelder-Mead;
      // then follow with full10 tilt polish if residual loss remains.
      const extMode: OptimizationMode = item.sdfId === '0' ? 'aniso8' : 'full10';
      // Tiny Occam penalty prevents gratuitous tilt/stretch drift on isotropic warps
      const regWeight = 1.5e-4;

      const extPass = runNelderMeadPass(
        ws,
        pins,
        item.sdfId,
        item.fieldType,
        item.params,
        extMode,
        0.78,
        item.sdfId === '0' ? 140 : 160,
        80,
        evalCounter,
        regWeight,
        optimizeZ
      );

      const extPolish = runNelderMeadPass(
        ws,
        pins,
        item.sdfId,
        item.fieldType,
        extPass.params,
        extMode,
        0.28,
        item.sdfId === '0' ? 55 : 65,
        80,
        evalCounter,
        regWeight,
        optimizeZ
      );

      const bestExt = extPolish.loss <= extPass.loss ? extPolish : extPass;
      let bestExtParams = bestExt.params;
      let rawExtLoss = evaluateCandidateFast(
        ws,
        pins,
        parseShapeId(item.sdfId),
        item.fieldType,
        bestExtParams,
        80,
        0
      ).loss;
      evalCounter.count++;

      // If still stuck in a local minimum (e.g. throatRadius compensating for scaleZ = 1),
      // test paired (scaleZ, throatRadius) restarts to jump across the (r, scaleZ) ridge.
      if (rawExtLoss > 0.015) {
        const zSeeds: CandidateParams[] = [
          clampCandidateParams({
            ...item.params,
            scaleZ: 1.75,
            throatRadius: Math.min(item.params.throatRadius * 0.52, 0.72),
            distortionStrength: Math.max(item.params.distortionStrength, 1.05),
          }),
          clampCandidateParams({
            ...item.params,
            scaleZ: 0.58,
            throatRadius: Math.max(item.params.throatRadius * 1.28, 0.85),
          }),
        ];
        let bestSeed = zSeeds[0];
        let bestSeedLoss = Infinity;
        for (const seed of zSeeds) {
          evalCounter.count++;
          const r = evaluateCandidateFast(
            ws,
            pins,
            parseShapeId(item.sdfId),
            item.fieldType,
            seed,
            80,
            0
          ).loss;
          if (r < bestSeedLoss) {
            bestSeedLoss = r;
            bestSeed = seed;
          }
        }
        const zPass = runNelderMeadPass(
          ws,
          pins,
          item.sdfId,
          item.fieldType,
          bestSeed,
          extMode,
          0.65,
          120,
          80,
          evalCounter,
          regWeight,
          optimizeZ
        );
        const zPolish = runNelderMeadPass(
          ws,
          pins,
          item.sdfId,
          item.fieldType,
          zPass.params,
          extMode,
          0.24,
          55,
          80,
          evalCounter,
          regWeight,
          optimizeZ
        );
        const bestZ = zPolish.loss <= zPass.loss ? zPolish : zPass;
        const rawZLoss = evaluateCandidateFast(
          ws,
          pins,
          parseShapeId(item.sdfId),
          item.fieldType,
          bestZ.params,
          80,
          0
        ).loss;
        evalCounter.count++;
        if (rawZLoss < rawExtLoss) {
          rawExtLoss = rawZLoss;
          bestExtParams = bestZ.params;
        }
      }

      // Optional 3D tilt polish for asymmetric Sphere ellipsoids if residual error remains
      if (item.sdfId === '0' && rawExtLoss > 2e-3) {
        const tiltPass = runNelderMeadPass(
          ws,
          pins,
          item.sdfId,
          item.fieldType,
          bestExtParams,
          'full10',
          0.45,
          80,
          80,
          evalCounter,
          regWeight,
          optimizeZ
        );
        const rawTiltLoss = evaluateCandidateFast(
          ws,
          pins,
          parseShapeId(item.sdfId),
          item.fieldType,
          tiltPass.params,
          80,
          0
        ).loss;
        evalCounter.count++;
        if (rawTiltLoss < rawExtLoss) {
          rawExtLoss = rawTiltLoss;
          bestExtParams = tiltPass.params;
        }
      }

      if (rawExtLoss + 2e-4 < item.loss) {
        refined[i] = {
          sdfId: item.sdfId,
          fieldType: item.fieldType,
          params: bestExtParams,
          loss: rawExtLoss,
        };
      }
    }
  }

  // Finalize: Full-precision Verlet scoring for Top 3 ranked candidates
  opts?.onProgress?.({
    stage: 'finalize',
    percent: 94,
    detail: 'Scoring Top 3 SDF matches at full Verlet precision…',
  });

  refined.sort((a, b) => a.loss - b.loss);
  const topScored: SolvedCandidate[] = refined
    .slice(0, Math.min(5, refined.length))
    .map((item) => {
      evalCounter.count++;
      return buildSolvedCandidate(
        ws,
        pins,
        item.sdfId,
        item.fieldType,
        item.params,
        baselineRms,
        80
      );
    });

  topScored.sort((a, b) => a.objectiveLoss - b.objectiveLoss || a.rmsError - b.rmsError);
  const top3 = topScored.slice(0, 3);

  opts?.onProgress?.({
    stage: 'finalize',
    percent: 100,
    detail: 'Completed.',
  });

  return {
    candidates: top3,
    evaluations: evalCounter.count,
    elapsedMs: Math.round(performance.now() - tStart),
    aborted: false,
  };
}
