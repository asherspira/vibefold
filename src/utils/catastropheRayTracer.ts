/**
 * Shared CPU Velocity-Verlet ray-marcher, forward/curtain trajectory tracer,
 * inverse (pre-image) lookup grid + branch clusterer, and isometric plumb-line
 * probe evaluator for Catastrophe Lab.
 *
 * Mirrors the exact 3D orthographic SDF ray-marching math in `wormholeShader.ts`
 * (z = +4 -> -4, Velocity Verlet FSAL, adaptive dt, R_z throat gluing) with
 * zero inner-loop heap allocations so a 128x128 pre-image lookup grid builds
 * interactively on the main thread.
 */

import { glueMouthLocal, wormholeNormalInto, wormholeSdf } from './wormholeSdf.ts';
import type { CpuMouth, CpuMultiverse } from './catastropheMetric.ts';

export const ISO_ORTHO_START_Z = 4.0;
export const ISO_ORTHO_END_Z = -4.0;
const LIGHT_SPEED = 0.3;
const LIGHT_SPEED_SQ = LIGHT_SPEED * LIGHT_SPEED;
export const DEFAULT_CREASE_DETJ_THRESHOLD = 0.22;

export interface RayWaypoint {
  /** World-space 3D coordinate (x, y, z), with z marching from +4 down to -4. */
  pos: [number, number, number];
  /** 0 = starting primary sheet, 1+ = bridged sheet / other room after crossing. */
  sheetId: number;
}

export type RayParity = 'flat' | 'folded' | 'crease' | 'throat';

export interface RayTraceResult {
  startXY: [number, number];
  finalXY: [number, number];
  waypoints: RayWaypoint[];
  crossedThroat: boolean;
  finalUniverseIdx: number;
  crossings: number;
  hitBounceCap: boolean;
  /** Local 2D Jacobian determinant det(d(finalXY)/d(startXY)). */
  detJ: number;
  parity: RayParity;
  /** Optional row/column index when emitted by a multi-row Ray Curtain. */
  curtainRow?: number;
}

export type RayInspectorMode = 'forward' | 'inverse' | 'curtain';
export type RayCurtainAxis = 'x' | 'y';

export interface TraceRayOptions {
  startUniverse?: number;
  maxSteps?: number;
  maxCrossings?: number;
  creaseThreshold?: number;
  /** Finite-difference step for local detJ (default 1e-3). */
  fdEps?: number;
  /** Whether to record full 3D waypoints (default true). */
  recordWaypoints?: boolean;
}

export interface PreimageBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface PreimageLookupGrid {
  width: number;
  height: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /**
   * Stride = 6 floats per sample:
   * [startX, startY, finalX, finalY, detJ, crossedThroat (0 or 1)]
   */
  data: Float32Array;
}

export const PREIMAGE_STRIDE = 6;

export interface PreimageQueryOptions {
  /** Maximum representative rays to return (default 28, capped 24..32). */
  maxRays?: number;
  /** When true, user clicked directly on Layer 5 (Crease det J = 0). */
  creaseQuery?: boolean;
  creaseThreshold?: number;
  maxSteps?: number;
  maxCrossings?: number;
}

export interface PreimageQueryResult {
  rays: RayTraceResult[];
  branchCount: number;
  matchedSamples: number;
  targetXY: [number, number];
  radius: number;
  creaseQuery: boolean;
}

export interface PlumbLineLayerSample {
  layerIndex: number;
  active: boolean;
}

export interface PlumbLineProbeSample {
  worldXY: [number, number];
  finalXY: [number, number];
  detJ: number;
  parity: RayParity;
  crossedThroat: boolean;
  doorGap: number;
  /** Activity flags for all 7 isometric layers (0..6 matching ISO_LAYERS). */
  layers: PlumbLineLayerSample[];
}

// Reusable scratch buffers (zero inner-loop allocations)
const _nScratch: [number, number, number] = [0, 0, 1];
const _mouthOut = {
  gap: 0,
  lpx: 0,
  lpy: 0,
  lpz: 0,
  lnx: 0,
  lny: 0,
  lnz: 1,
  onx: 0,
  ony: 0,
  onz: 1,
  dist: 0,
  ax: 0,
  ay: 0,
  az: 0,
};

const _singleTraceOut = {
  finalX: 0,
  finalY: 0,
  finalZ: ISO_ORTHO_END_Z,
  universeIdx: 0,
  crossings: 0,
  hitBounceCap: false,
};

function evalMouthFast(m: CpuMouth, px: number, py: number, pz: number): void {
  const wx = px - m.center[0];
  const wy = py - m.center[1];
  const wz = pz - m.center[2];
  const dist = Math.hypot(wx, wy, wz);
  _mouthOut.dist = dist;

  const qx = m.quat[0];
  const qy = m.quat[1];
  const qz = m.quat[2];
  const qw = m.quat[3];

  // Inverse quaternion rotate (wx, wy, wz)
  const iqx = -qx;
  const iqy = -qy;
  const iqz = -qz;
  const tx = iqy * wz - iqz * wy + qw * wx;
  const ty = iqz * wx - iqx * wz + qw * wy;
  const tz = iqx * wy - iqy * wx + qw * wz;
  const lpx = wx + 2.0 * (iqy * tz - iqz * ty);
  const lpy = wy + 2.0 * (iqz * tx - iqx * tz);
  const lpz = wz + 2.0 * (iqx * ty - iqy * tx);
  _mouthOut.lpx = lpx;
  _mouthOut.lpy = lpy;
  _mouthOut.lpz = lpz;

  const gap = wormholeSdf(m.shape, lpx, lpy, lpz, m.radius, m.scale);
  _mouthOut.gap = gap;

  const hitEps = Math.max(m.effectiveR * 0.02, 1e-4);
  let lnx: number;
  let lny: number;
  let lnz: number;
  let onx: number;
  let ony: number;
  let onz: number;

  if (m.fieldType === 1 && gap >= hitEps) {
    const lLen = Math.hypot(lpx, lpy, lpz);
    if (lLen > 1e-5) {
      lnx = lpx / lLen;
      lny = lpy / lLen;
      lnz = lpz / lLen;
    } else {
      lnx = 0;
      lny = 0;
      lnz = 1;
    }
    if (dist > 1e-4) {
      onx = wx / dist;
      ony = wy / dist;
      onz = wz / dist;
    } else {
      onx = 0;
      ony = 0;
      onz = 1;
    }
  } else {
    wormholeNormalInto(m.shape, lpx, lpy, lpz, m.radius, m.scale, _nScratch);
    lnx = _nScratch[0];
    lny = _nScratch[1];
    lnz = _nScratch[2];
    const nx1 = qy * lnz - qz * lny + qw * lnx;
    const ny1 = qz * lnx - qx * lnz + qw * lny;
    const nz1 = qx * lny - qy * lnx + qw * lnz;
    onx = lnx + 2.0 * (qy * nz1 - qz * ny1);
    ony = lny + 2.0 * (qz * nx1 - qx * nz1);
    onz = lnz + 2.0 * (qx * ny1 - qy * nx1);
  }
  _mouthOut.lnx = lnx;
  _mouthOut.lny = lny;
  _mouthOut.lnz = lnz;
  _mouthOut.onx = onx;
  _mouthOut.ony = ony;
  _mouthOut.onz = onz;

  if (m.fieldType === 1) {
    const sx = Math.max(m.radius * m.scale[0], 0.05);
    const sy = Math.max(m.radius * m.scale[1], 0.05);
    const sz = Math.max(m.radius * m.scale[2], 0.05);
    const nx = lpx / sx;
    const ny = lpy / sy;
    const nz = lpz / sz;
    const r2 = nx * nx + ny * ny + nz * nz;
    const env = Math.exp(-0.36 * r2);
    const sdfMod = 1.0 / (1.0 + Math.max(gap, 0.0) / Math.max(m.effectiveR * 1.75, 0.1));
    let fx = -(nx * nx * nx + 1.35 * ny * nx) + 0.65 * ny;
    let fy = -0.55 * nx * nx + 0.25 * nx * ny;
    const fLen = Math.hypot(fx, fy);
    const inv = 1.0 / (1.0 + 0.12 * fLen);
    fx *= inv;
    fy *= inv;

    const sx1 = -qz * fy + qw * fx;
    const sy1 = qz * fx + qw * fy;
    const sz1 = qx * fy - qy * fx;
    const wsx = fx + 2.0 * (qy * sz1 - qz * sy1);
    const wsy = fy + 2.0 * (qz * sx1 - qx * sz1);
    const wsz = 2.0 * (qx * sy1 - qy * sx1);

    const strength = (0.32 * m.gravityRatio * LIGHT_SPEED_SQ) / Math.max(m.radius, 0.1);
    const k = strength * env * sdfMod;
    _mouthOut.ax = wsx * k;
    _mouthOut.ay = wsy * k;
    _mouthOut.az = wsz * k;
    return;
  }

  const shell = m.effectiveR * 0.1;
  const gravityScale = m.radius * LIGHT_SPEED_SQ;
  const denom = gap + m.radius * m.gravityRatio;
  const safe = Math.max(denom, shell);
  const amount = m.gravityRatio / safe;
  const accelMag = gravityScale * amount * amount;
  const dirSign = m.fieldType === 2 ? 1.0 : -1.0;
  _mouthOut.ax = onx * accelMag * dirSign;
  _mouthOut.ay = ony * accelMag * dirSign;
  _mouthOut.az = onz * accelMag * dirSign;
}

/**
 * Core orthographic Verlet ray integrator matching `wormholeShader.ts` (uAppMode == 1).
 * Writes terminal state into `_singleTraceOut` and optionally appends waypoints to `waypointsOut`.
 */
function marchOrthoRayInto(
  mv: CpuMultiverse,
  startX: number,
  startY: number,
  startUniverse: number,
  maxSteps: number,
  maxCrossings: number,
  waypointsOut: RayWaypoint[] | null
): void {
  let px = startX;
  let py = startY;
  let pz = ISO_ORTHO_START_Z;
  let rx = 0.0;
  let ry = 0.0;
  let rz = -1.0;

  const clampedStartU = Math.max(0, Math.min(mv.mouthsByUniverse.length - 1, startUniverse));
  let currentUniverse = clampedStartU;
  let crossings = 0;
  let hitBounceCap = false;
  let lastExitedMouth = -1;
  let exitGuardSteps = 0;
  let hitOrthoPlane = false;
  let finalX = px;
  let finalY = py;
  let finalZ = ISO_ORTHO_END_Z;

  if (waypointsOut) {
    waypointsOut.push({ pos: [px, py, pz], sheetId: currentUniverse });
  }

  const steps = Math.max(1, Math.min(150, Math.round(maxSteps)));
  const maxC = Math.max(1, Math.round(maxCrossings));

  // Fast path: 0 mouths on starting sheet -> straight vertical ray z = +4 -> 0 -> -4
  const initialMouths = mv.mouthsByUniverse[currentUniverse];
  if (!initialMouths || initialMouths.length === 0) {
    if (waypointsOut) {
      waypointsOut.push({ pos: [px, py, 0.0], sheetId: currentUniverse });
      waypointsOut.push({ pos: [px, py, ISO_ORTHO_END_Z], sheetId: currentUniverse });
    }
    _singleTraceOut.finalX = px;
    _singleTraceOut.finalY = py;
    _singleTraceOut.finalZ = ISO_ORTHO_END_Z;
    _singleTraceOut.universeIdx = currentUniverse;
    _singleTraceOut.crossings = 0;
    _singleTraceOut.hitBounceCap = false;
    return;
  }

  // Velocity Verlet FSAL cache (matches wormholeShader.ts lines 1568..1838)
  let hasCachedField = false;
  let cachedAx = 0.0;
  let cachedAy = 0.0;
  let cachedAz = 0.0;
  let cachedDt = 0.0;

  for (let i = 0; i < steps; i++) {
    const localMouths = mv.mouthsByUniverse[currentUniverse];
    if (!localMouths || localMouths.length === 0) break;

    let hitMouth: CpuMouth | null = null;
    let hitLpx = 0;
    let hitLpy = 0;
    let hitLpz = 0;
    let hitLnx = 0;
    let hitLny = 0;
    let hitLnz = 1;
    let hitLrx = 0;
    let hitLry = 0;
    let hitLrz = -1;
    let hitEpsBest = 1e-4;
    let hitGap = 1e9;

    let ax1 = cachedAx;
    let ay1 = cachedAy;
    let az1 = cachedAz;
    let dt = cachedDt;

    if (!hasCachedField) {
      ax1 = 0.0;
      ay1 = 0.0;
      az1 = 0.0;
      dt = 0.72;

      for (let k = 0; k < localMouths.length; k++) {
        const m = localMouths[k];
        evalMouthFast(m, px, py, pz);
        const gap = _mouthOut.gap;
        const dist = _mouthOut.dist;
        const hitEps = Math.max(m.effectiveR * 0.02, 1e-4);
        const guarded = m.idx === lastExitedMouth && exitGuardSteps > 0;

        if (!guarded && gap < hitEps) {
          // Rotate ray into mouth local coords
          const qx = -m.quat[0];
          const qy = -m.quat[1];
          const qz = -m.quat[2];
          const qw = m.quat[3];
          const tx = qy * rz - qz * ry + qw * rx;
          const ty = qz * rx - qx * rz + qw * ry;
          const tz = qx * ry - qy * rx + qw * rz;
          const lrx = rx + 2.0 * (qy * tz - qz * ty);
          const lry = ry + 2.0 * (qz * tx - qx * tz);
          const lrz = rz + 2.0 * (qx * ty - qy * tx);

          const dotRN = lrx * _mouthOut.lnx + lry * _mouthOut.lny + lrz * _mouthOut.lnz;
          if (dotRN < 0.15 && gap < hitGap) {
            hitMouth = m;
            hitLpx = _mouthOut.lpx;
            hitLpy = _mouthOut.lpy;
            hitLpz = _mouthOut.lpz;
            hitLnx = _mouthOut.lnx;
            hitLny = _mouthOut.lny;
            hitLnz = _mouthOut.lnz;
            hitLrx = lrx;
            hitLry = lry;
            hitLrz = lrz;
            hitEpsBest = hitEps;
            hitGap = gap;
          }
        }

        const scale = Math.max(dist, m.effectiveR);
        const scaled = m.effectiveR * Math.max(0.05, Math.min(1.1, (0.18 * scale) / m.effectiveR));
        const legacy = Math.max(0.05, Math.min(1.1, 0.18 * scale));
        let dtM = Math.max(Math.max(scaled, legacy), m.effectiveR * 0.015);

        const accelMag = Math.hypot(_mouthOut.ax, _mouthOut.ay, _mouthOut.az);
        const bend = (accelMag * dtM) / LIGHT_SPEED;
        if (bend > 0.35) dtM *= 0.35 / bend;

        const dotOut = rx * _mouthOut.onx + ry * _mouthOut.ony + rz * _mouthOut.onz;
        if (dotOut < 0.0) {
          const cover = (0.85 * Math.max(gap, m.effectiveR * 0.004)) / LIGHT_SPEED;
          if (dtM > cover) dtM = cover;
        }

        if (dtM < dt) dt = dtM;
        ax1 += _mouthOut.ax;
        ay1 += _mouthOut.ay;
        az1 += _mouthOut.az;
      }
    }

    if (hitMouth) {
      crossings += 1;
      if (crossings > maxC) {
        hitBounceCap = true;
        break;
      }

      if (waypointsOut) {
        waypointsOut.push({ pos: [px, py, pz], sheetId: currentUniverse });
      }

      const glued = glueMouthLocal(
        hitMouth.shape,
        hitLpx,
        hitLpy,
        hitLpz,
        hitLrx,
        hitLry,
        hitLrz,
        hitLnx,
        hitLny,
        hitLnz
      );
      const refX = glued.dirX;
      const refY = glued.dirY;
      const refZ = glued.dirZ;
      const cosOut = Math.max(
        0.0,
        Math.min(1.0, refX * hitLnx + refY * hitLny + refZ * -hitLnz)
      );
      const tSmooth = Math.max(0.0, Math.min(1.0, (cosOut - 0.15) / 0.5));
      const sSmooth = tSmooth * tSmooth * (3.0 - 2.0 * tSmooth);
      const exitStep = 0.28 + (0.06 - 0.28) * sSmooth;

      let elx = glued.exitX + refX * hitMouth.effectiveR * exitStep;
      let ely = glued.exitY + refY * hitMouth.effectiveR * exitStep;
      let elz = glued.exitZ + refZ * hitMouth.effectiveR * exitStep;

      const left = wormholeSdf(hitMouth.shape, elx, ely, elz, hitMouth.radius, hitMouth.scale);
      if (left < hitEpsBest) {
        wormholeNormalInto(hitMouth.shape, elx, ely, elz, hitMouth.radius, hitMouth.scale, _nScratch);
        const push = hitEpsBest - left + hitMouth.effectiveR * 0.04;
        elx += _nScratch[0] * push;
        ely += _nScratch[1] * push;
        elz += _nScratch[2] * push;
      }

      const destMouth = mv.mouths[hitMouth.destMouthIdx];
      currentUniverse = hitMouth.destUniverseIdx;

      const dqx = destMouth.quat[0];
      const dqy = destMouth.quat[1];
      const dqz = destMouth.quat[2];
      const dqw = destMouth.quat[3];

      const ox1 = dqy * elz - dqz * ely + dqw * elx;
      const oy1 = dqz * elx - dqx * elz + dqw * ely;
      const oz1 = dqx * ely - dqy * elx + dqw * elz;
      px = destMouth.center[0] + elx + 2.0 * (dqy * oz1 - dqz * oy1);
      py = destMouth.center[1] + ely + 2.0 * (dqz * ox1 - dqx * oz1);
      pz = destMouth.center[2] + elz + 2.0 * (dqx * oy1 - dqy * ox1);

      const rx1 = dqy * refZ - dqz * refY + dqw * refX;
      const ry1 = dqz * refX - dqx * refZ + dqw * refY;
      const rz1 = dqx * refY - dqy * refX + dqw * refZ;
      const wrx = refX + 2.0 * (dqy * rz1 - dqz * ry1);
      const wry = refY + 2.0 * (dqz * rx1 - dqx * rz1);
      const wrz = refZ + 2.0 * (dqx * ry1 - dqy * rx1);
      const rLen = Math.hypot(wrx, wry, wrz) || 1.0;
      rx = wrx / rLen;
      ry = wry / rLen;
      rz = wrz / rLen;

      if (waypointsOut) {
        waypointsOut.push({ pos: [px, py, pz], sheetId: currentUniverse });
      }

      lastExitedMouth = hitMouth.destMouthIdx;
      exitGuardSteps = 2;
      hasCachedField = false;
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

      if (pz <= ISO_ORTHO_END_Z) {
        const dz = pz - prevZ;
        const tHit =
          Math.abs(dz) > 1e-6
            ? Math.max(0.0, Math.min(1.0, (ISO_ORTHO_END_Z - prevZ) / dz))
            : 1.0;
        finalX = prevX + (px - prevX) * tHit;
        finalY = prevY + (py - prevY) * tHit;
        finalZ = prevZ + (pz - prevZ) * tHit;
        if (waypointsOut) {
          waypointsOut.push({ pos: [finalX, finalY, finalZ], sheetId: currentUniverse });
        }
        hitOrthoPlane = true;
        break;
      }

      if (waypointsOut) {
        waypointsOut.push({ pos: [px, py, pz], sheetId: currentUniverse });
      }

      const vMidLen = Math.hypot(vx, vy, vz);
      const midRx = vMidLen > 1e-5 ? vx / vMidLen : rx;
      const midRy = vMidLen > 1e-5 ? vy / vMidLen : ry;
      const midRz = vMidLen > 1e-5 ? vz / vMidLen : rz;

      let ax2 = 0.0;
      let ay2 = 0.0;
      let az2 = 0.0;
      let dt2 = 0.72;
      let nearHit2 = false;

      for (let k = 0; k < localMouths.length; k++) {
        const m = localMouths[k];
        evalMouthFast(m, px, py, pz);
        const gap2 = _mouthOut.gap;
        const hitEps2 = Math.max(m.effectiveR * 0.02, 1e-4);
        if (gap2 < hitEps2) nearHit2 = true;

        const scale2 = Math.max(_mouthOut.dist, m.effectiveR);
        const scaled2 =
          m.effectiveR * Math.max(0.05, Math.min(1.1, (0.18 * scale2) / m.effectiveR));
        const legacy2 = Math.max(0.05, Math.min(1.1, 0.18 * scale2));
        let dtM2 = Math.max(Math.max(scaled2, legacy2), m.effectiveR * 0.015);

        const accelMag2 = Math.hypot(_mouthOut.ax, _mouthOut.ay, _mouthOut.az);
        const bend2 = (accelMag2 * dtM2) / LIGHT_SPEED;
        if (bend2 > 0.35) dtM2 *= 0.35 / bend2;

        const dotMid = midRx * _mouthOut.onx + midRy * _mouthOut.ony + midRz * _mouthOut.onz;
        if (dotMid < 0.05) {
          const cover2 = (0.85 * Math.max(gap2, m.effectiveR * 0.004)) / LIGHT_SPEED;
          if (dtM2 > cover2) dtM2 = cover2;
        }

        if (dtM2 < dt2) dt2 = dtM2;
        ax2 += _mouthOut.ax;
        ay2 += _mouthOut.ay;
        az2 += _mouthOut.az;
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

      cachedAx = ax2;
      cachedAy = ay2;
      cachedAz = az2;
      cachedDt = dt2;
      hasCachedField = !nearHit2;
    }
  }

  if (!hitOrthoPlane) {
    if (rz < -0.05 && pz > ISO_ORTHO_END_Z) {
      const tRem = Math.min((ISO_ORTHO_END_Z - pz) / rz, 12.0);
      finalX = px + rx * tRem;
      finalY = py + ry * tRem;
      finalZ = pz + rz * tRem;
      if (waypointsOut) {
        waypointsOut.push({ pos: [finalX, finalY, finalZ], sheetId: currentUniverse });
      }
    } else {
      finalX = px;
      finalY = py;
      finalZ = pz;
    }
  }

  _singleTraceOut.finalX = finalX;
  _singleTraceOut.finalY = finalY;
  _singleTraceOut.finalZ = finalZ;
  _singleTraceOut.universeIdx = currentUniverse;
  _singleTraceOut.crossings = crossings;
  _singleTraceOut.hitBounceCap = hitBounceCap;
}

export function classifyRayParity(
  detJ: number,
  crossedThroat: boolean,
  hitBounceCap: boolean,
  creaseThreshold: number = DEFAULT_CREASE_DETJ_THRESHOLD
): RayParity {
  if (crossedThroat || hitBounceCap) return 'throat';
  if (Math.abs(detJ) <= creaseThreshold) return 'crease';
  return detJ < 0 ? 'folded' : 'flat';
}

export interface RayEndpointResult {
  finalX: number;
  finalY: number;
  crossedThroat: boolean;
  finalUniverseIdx: number;
  crossings: number;
  hitBounceCap: boolean;
}

/**
 * Fast single-ray orthographic Verlet tracer that skips finite-difference det(J)
 * neighbors and waypoint arrays. Writes into `out` when provided for zero-allocation
 * inner loops (e.g. Warp-to-SDF inverse optimization).
 */
export function traceCatastropheRayEndpoint(
  mv: CpuMultiverse,
  startX: number,
  startY: number,
  opts?: { startUniverse?: number; maxSteps?: number; maxCrossings?: number },
  out?: RayEndpointResult
): RayEndpointResult {
  const startU = opts?.startUniverse ?? 0;
  const maxSteps = opts?.maxSteps ?? 68;
  const maxCrossings = opts?.maxCrossings ?? 2;
  marchOrthoRayInto(mv, startX, startY, startU, maxSteps, maxCrossings, null);

  const crossings = _singleTraceOut.crossings;
  const finalUniverseIdx = _singleTraceOut.universeIdx;
  const crossedThroat = crossings > 0 || finalUniverseIdx !== startU;
  const target: RayEndpointResult = out ?? {
    finalX: 0,
    finalY: 0,
    crossedThroat: false,
    finalUniverseIdx: 0,
    crossings: 0,
    hitBounceCap: false,
  };
  target.finalX = _singleTraceOut.finalX;
  target.finalY = _singleTraceOut.finalY;
  target.crossedThroat = crossedThroat;
  target.finalUniverseIdx = finalUniverseIdx;
  target.crossings = crossings;
  target.hitBounceCap = _singleTraceOut.hitBounceCap;
  return target;
}

/**
 * Traces a single orthographic 3D ray from `(startX, startY, +4)` to `z = -4`,
 * computing its local Jacobian determinant `detJ` via two finite-difference
 * neighbor rays and classifying its parity (`flat`, `folded`, `crease`, `throat`).
 */
export function traceCatastropheRay(
  mv: CpuMultiverse,
  startX: number,
  startY: number,
  opts?: TraceRayOptions
): RayTraceResult {
  const startU = opts?.startUniverse ?? 0;
  const maxSteps = opts?.maxSteps ?? 80;
  const maxCrossings = opts?.maxCrossings ?? 8;
  const creaseThreshold = opts?.creaseThreshold ?? DEFAULT_CREASE_DETJ_THRESHOLD;
  const fdEps = opts?.fdEps ?? 1.5e-3;
  const waypoints: RayWaypoint[] = [];

  marchOrthoRayInto(
    mv,
    startX,
    startY,
    startU,
    maxSteps,
    maxCrossings,
    opts?.recordWaypoints === false ? null : waypoints
  );
  const f0x = _singleTraceOut.finalX;
  const f0y = _singleTraceOut.finalY;
  const finalUniverseIdx = _singleTraceOut.universeIdx;
  const crossings = _singleTraceOut.crossings;
  const hitBounceCap = _singleTraceOut.hitBounceCap;
  const crossedThroat = crossings > 0 || finalUniverseIdx !== startU;

  // 2 finite-difference neighbors for local det(J)
  marchOrthoRayInto(mv, startX + fdEps, startY, startU, maxSteps, maxCrossings, null);
  const fxX = _singleTraceOut.finalX;
  const fxY = _singleTraceOut.finalY;
  const fxCross = _singleTraceOut.crossings;
  const fxUni = _singleTraceOut.universeIdx;

  marchOrthoRayInto(mv, startX, startY + fdEps, startU, maxSteps, maxCrossings, null);
  const fyX = _singleTraceOut.finalX;
  const fyY = _singleTraceOut.finalY;
  const fyCross = _singleTraceOut.crossings;
  const fyUni = _singleTraceOut.universeIdx;

  let detJ = 1.0;
  if (fxCross === crossings && fyCross === crossings && fxUni === finalUniverseIdx && fyUni === finalUniverseIdx) {
    const jxx = (fxX - f0x) / fdEps;
    const jyx = (fxY - f0y) / fdEps;
    const jxy = (fyX - f0x) / fdEps;
    const jyy = (fyY - f0y) / fdEps;
    detJ = jxx * jyy - jxy * jyx;
    if (!Number.isFinite(detJ)) detJ = 1.0;
  } else {
    detJ = crossedThroat ? 0.0 : 1.0;
  }

  return {
    startXY: [startX, startY],
    finalXY: [f0x, f0y],
    waypoints,
    crossedThroat,
    finalUniverseIdx,
    crossings,
    hitBounceCap,
    detJ,
    parity: classifyRayParity(detJ, crossedThroat, hitBounceCap, creaseThreshold),
  };
}

/**
 * Forward mode tracer: traces either 1 ray or a tight 3x3 micro-bundle centered
 * on `(startX, startY)` to reveal local stretching, shear, and parity inversion.
 */
export function traceForwardBundle(
  mv: CpuMultiverse,
  startX: number,
  startY: number,
  bundle3x3: boolean,
  bundleStep: number = 0.08,
  opts?: TraceRayOptions
): RayTraceResult[] {
  if (!bundle3x3) {
    return [traceCatastropheRay(mv, startX, startY, opts)];
  }
  const rays: RayTraceResult[] = [];
  for (let iy = -1; iy <= 1; iy++) {
    for (let ix = -1; ix <= 1; ix++) {
      rays.push(
        traceCatastropheRay(
          mv,
          startX + ix * bundleStep,
          startY + iy * bundleStep,
          opts
        )
      );
    }
  }
  return rays;
}

/**
 * Ray Curtain mode tracer: renders one or more parallel 1D ribbons of evenly spaced
 * rays cutting across the SDF along either X slices (constant y) or Y slices (constant x).
 * `curtainWidth` controls how many parallel rows/columns are generated symmetrically
 * around `slicePos`, separated by `rowSpacing`.
 */
export function traceRayCurtain(
  mv: CpuMultiverse,
  axis: RayCurtainAxis,
  slicePos: number,
  minCoord: number,
  maxCoord: number,
  rayCount: number = 32,
  opts?: TraceRayOptions,
  curtainWidth: number = 1,
  rowSpacing: number = 0.35
): RayTraceResult[] {
  const n = Math.max(4, Math.min(64, Math.round(rayCount)));
  const rows = Math.max(1, Math.min(7, Math.round(curtainWidth)));
  const safeSpacing = Math.max(0.05, rowSpacing);
  const rays: RayTraceResult[] = [];
  const span = maxCoord - minCoord;
  for (let row = 0; row < rows; row++) {
    const rowOffset = (row - (rows - 1) * 0.5) * safeSpacing;
    const curSlice = slicePos + rowOffset;
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? i / (n - 1) : 0.5;
      const coord = minCoord + u * span;
      const sx = axis === 'x' ? coord : curSlice;
      const sy = axis === 'x' ? curSlice : coord;
      const traced = traceCatastropheRay(mv, sx, sy, opts);
      traced.curtainRow = row;
      rays.push(traced);
    }
  }
  return rays;
}

/**
 * Builds a precomputed `width x height` (default 128x128) lookup grid storing
 * `[startX, startY, finalX, finalY, detJ, crossedThroat]` per sample for instant
 * many-to-one Inverse (Pre-Image) area queries.
 */
export function buildPreimageLookupGrid(
  mv: CpuMultiverse,
  bounds: PreimageBounds,
  resolution: number = 128,
  opts?: { startUniverse?: number; maxSteps?: number; maxCrossings?: number }
): PreimageLookupGrid {
  const width = Math.max(8, Math.min(256, Math.round(resolution)));
  const height = width;
  const startU = opts?.startUniverse ?? 0;
  const maxSteps = opts?.maxSteps ?? 80;
  const maxCrossings = opts?.maxCrossings ?? 8;

  const total = width * height;
  const data = new Float32Array(total * PREIMAGE_STRIDE);
  const topoKey = new Int32Array(total);

  const dx = (bounds.maxX - bounds.minX) / Math.max(width - 1, 1);
  const dy = (bounds.maxY - bounds.minY) / Math.max(height - 1, 1);

  for (let iy = 0; iy < height; iy++) {
    const sy = bounds.minY + iy * dy;
    const rowOff = iy * width;
    for (let ix = 0; ix < width; ix++) {
      const sx = bounds.minX + ix * dx;
      marchOrthoRayInto(mv, sx, sy, startU, maxSteps, maxCrossings, null);

      const idx = rowOff + ix;
      const base = idx * PREIMAGE_STRIDE;
      data[base + 0] = sx;
      data[base + 1] = sy;
      data[base + 2] = _singleTraceOut.finalX;
      data[base + 3] = _singleTraceOut.finalY;
      data[base + 4] = 1.0; // filled in second pass via grid finite differences
      const crossed =
        _singleTraceOut.crossings > 0 ||
        _singleTraceOut.universeIdx !== startU ||
        _singleTraceOut.hitBounceCap;
      data[base + 5] = crossed ? 1.0 : 0.0;
      topoKey[idx] = _singleTraceOut.hitBounceCap
        ? -1
        : _singleTraceOut.universeIdx * 64 + _singleTraceOut.crossings;
    }
  }

  // Compute central/one-sided grid Jacobian detJ across matching topological neighbors
  for (let iy = 0; iy < height; iy++) {
    const yPrev = iy > 0 ? iy - 1 : iy;
    const yNext = iy + 1 < height ? iy + 1 : iy;
    const rowOff = iy * width;
    for (let ix = 0; ix < width; ix++) {
      const idx = rowOff + ix;
      const t0 = topoKey[idx];
      const base = idx * PREIMAGE_STRIDE;
      if (t0 < 0) {
        data[base + 4] = 0.0;
        continue;
      }

      const xPrev = ix > 0 ? ix - 1 : ix;
      const xNext = ix + 1 < width ? ix + 1 : ix;

      // Pick valid same-sheet X neighbors
      const idxL = rowOff + xPrev;
      const idxR = rowOff + xNext;
      const leftOk = xPrev !== ix && topoKey[idxL] === t0;
      const rightOk = xNext !== ix && topoKey[idxR] === t0;
      let jxx = 1.0;
      let jyx = 0.0;
      if (leftOk && rightOk) {
        const bL = idxL * PREIMAGE_STRIDE;
        const bR = idxR * PREIMAGE_STRIDE;
        const inv2Dx = 0.5 / Math.max(dx, 1e-6);
        jxx = (data[bR + 2] - data[bL + 2]) * inv2Dx;
        jyx = (data[bR + 3] - data[bL + 3]) * inv2Dx;
      } else if (rightOk) {
        const bR = idxR * PREIMAGE_STRIDE;
        const invDx = 1.0 / Math.max(dx, 1e-6);
        jxx = (data[bR + 2] - data[base + 2]) * invDx;
        jyx = (data[bR + 3] - data[base + 3]) * invDx;
      } else if (leftOk) {
        const bL = idxL * PREIMAGE_STRIDE;
        const invDx = 1.0 / Math.max(dx, 1e-6);
        jxx = (data[base + 2] - data[bL + 2]) * invDx;
        jyx = (data[base + 3] - data[bL + 3]) * invDx;
      }

      // Pick valid same-sheet Y neighbors
      const idxD = yPrev * width + ix;
      const idxU = yNext * width + ix;
      const downOk = yPrev !== iy && topoKey[idxD] === t0;
      const upOk = yNext !== iy && topoKey[idxU] === t0;
      let jxy = 0.0;
      let jyy = 1.0;
      if (downOk && upOk) {
        const bD = idxD * PREIMAGE_STRIDE;
        const bU = idxU * PREIMAGE_STRIDE;
        const inv2Dy = 0.5 / Math.max(dy, 1e-6);
        jxy = (data[bU + 2] - data[bD + 2]) * inv2Dy;
        jyy = (data[bU + 3] - data[bD + 3]) * inv2Dy;
      } else if (upOk) {
        const bU = idxU * PREIMAGE_STRIDE;
        const invDy = 1.0 / Math.max(dy, 1e-6);
        jxy = (data[bU + 2] - data[base + 2]) * invDy;
        jyy = (data[bU + 3] - data[base + 3]) * invDy;
      } else if (downOk) {
        const bD = idxD * PREIMAGE_STRIDE;
        const invDy = 1.0 / Math.max(dy, 1e-6);
        jxy = (data[base + 2] - data[bD + 2]) * invDy;
        jyy = (data[base + 3] - data[bD + 3]) * invDy;
      }

      const det = jxx * jyy - jxy * jyx;
      data[base + 4] = Number.isFinite(det) ? det : 1.0;
    }
  }

  return {
    width,
    height,
    minX: bounds.minX,
    maxX: bounds.maxX,
    minY: bounds.minY,
    maxY: bounds.maxY,
    data,
  };
}

/**
 * Spatial pre-image lookup on a `PreimageLookupGrid`:
 * - Standard mode: finds all grid samples whose `finalXY` lands within `radius` of `targetXY`.
 * - Crease mode (`creaseQuery: true`): finds samples within `radius` of `targetXY` where
 *   `|detJ| < creaseThreshold`, derives their landing caustic center, and gathers all rays
 *   converging onto that caustic pile-up!
 *
 * Clusters matched `startXY` candidates via 8-connected grid components so distinct
 * pre-image branches (e.g. flat sheet vs folded sheet) are evenly represented up to `maxRays`.
 */
export function queryPreimageArea(
  mv: CpuMultiverse,
  grid: PreimageLookupGrid,
  targetXY: readonly [number, number],
  radius: number,
  opts?: PreimageQueryOptions
): PreimageQueryResult {
  const safeR = Math.max(radius, 0.02);
  const r2 = safeR * safeR;
  const maxRays = Math.max(4, Math.min(36, Math.round(opts?.maxRays ?? 28)));
  const creaseQuery = opts?.creaseQuery === true;
  const creaseThreshold = opts?.creaseThreshold ?? Math.max(DEFAULT_CREASE_DETJ_THRESHOLD * 1.6, 0.35);

  const { width, height, data } = grid;
  const total = width * height;
  const mask = new Uint8Array(total);
  const matchedIndices: number[] = [];

  let queryX = targetXY[0];
  let queryY = targetXY[1];

  if (creaseQuery) {
    // 1. Find crease samples near the clicked startXY coordinate
    let sumFinalX = 0;
    let sumFinalY = 0;
    let creaseHits = 0;
    const searchR2 = Math.max(r2, safeR * safeR * 1.75);
    for (let idx = 0; idx < total; idx++) {
      const base = idx * PREIMAGE_STRIDE;
      const sx = data[base + 0];
      const sy = data[base + 1];
      const ddx = sx - targetXY[0];
      const ddy = sy - targetXY[1];
      if (ddx * ddx + ddy * ddy <= searchR2) {
        const det = data[base + 4];
        const crossed = data[base + 5] > 0.5;
        if (!crossed && Math.abs(det) <= creaseThreshold) {
          sumFinalX += data[base + 2];
          sumFinalY += data[base + 3];
          creaseHits++;
        }
      }
    }
    if (creaseHits > 0) {
      queryX = sumFinalX / creaseHits;
      queryY = sumFinalY / creaseHits;
    } else {
      // Fall back to tracing the clicked start point to get its landing spot
      const probe = traceCatastropheRay(mv, targetXY[0], targetXY[1], {
        maxSteps: opts?.maxSteps,
        maxCrossings: opts?.maxCrossings,
        recordWaypoints: false,
      });
      queryX = probe.finalXY[0];
      queryY = probe.finalXY[1];
    }
  }

  // Filter all grid samples whose landing coordinate falls within radius of (queryX, queryY)
  for (let idx = 0; idx < total; idx++) {
    const base = idx * PREIMAGE_STRIDE;
    const fx = data[base + 2];
    const fy = data[base + 3];
    const ddx = fx - queryX;
    const ddy = fy - queryY;
    if (ddx * ddx + ddy * ddy <= r2) {
      mask[idx] = 1;
      matchedIndices.push(idx);
    }
  }

  // If the radius was tighter than one grid cell, pick the closest few samples
  if (matchedIndices.length === 0) {
    let bestIdx = -1;
    let bestDist2 = Infinity;
    for (let idx = 0; idx < total; idx++) {
      const base = idx * PREIMAGE_STRIDE;
      const ddx = data[base + 2] - queryX;
      const ddy = data[base + 3] - queryY;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 < bestDist2) {
        bestDist2 = d2;
        bestIdx = idx;
      }
    }
    if (bestIdx >= 0 && bestDist2 <= Math.max(r2 * 16.0, 0.25)) {
      mask[bestIdx] = 1;
      matchedIndices.push(bestIdx);
    }
  }

  if (matchedIndices.length === 0) {
    return {
      rays: [],
      branchCount: 0,
      matchedSamples: 0,
      targetXY: [queryX, queryY],
      radius: safeR,
      creaseQuery,
    };
  }

  // Cluster matched startXY samples via 8-connected components (with 2-cell bridge)
  // AND separate parity sign when two branches kiss across a crease!
  const visited = new Uint8Array(total);
  const clusters: number[][] = [];
  const queue: number[] = [];

  for (let m = 0; m < matchedIndices.length; m++) {
    const seed = matchedIndices[m];
    if (visited[seed]) continue;
    visited[seed] = 1;
    const seedParity =
      data[seed * PREIMAGE_STRIDE + 5] > 0.5
        ? 2
        : data[seed * PREIMAGE_STRIDE + 4] < 0
          ? -1
          : 1;

    const cluster: number[] = [];
    queue.length = 0;
    queue.push(seed);
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      cluster.push(cur);
      const cx = cur % width;
      const cy = (cur - cx) / width;

      for (let oy = -2; oy <= 2; oy++) {
        const ny = cy + oy;
        if (ny < 0 || ny >= height) continue;
        for (let ox = -2; ox <= 2; ox++) {
          if (ox === 0 && oy === 0) continue;
          const nx = cx + ox;
          if (nx < 0 || nx >= width) continue;
          const nIdx = ny * width + nx;
          if (!mask[nIdx] || visited[nIdx]) continue;
          const nParity =
            data[nIdx * PREIMAGE_STRIDE + 5] > 0.5
              ? 2
              : data[nIdx * PREIMAGE_STRIDE + 4] < 0
                ? -1
                : 1;
          if (nParity !== seedParity) continue;
          visited[nIdx] = 1;
          queue.push(nIdx);
        }
      }
    }
    clusters.push(cluster);
  }

  // Sort branches largest first so primary pre-images always receive coverage
  clusters.sort((a, b) => b.length - a.length);

  // Distribute `maxRays` evenly across all discovered pre-image branches
  const selectedIndices: number[] = [];
  const branchCount = clusters.length;
  const activeBranches = Math.min(branchCount, maxRays);

  for (let b = 0; b < activeBranches; b++) {
    const cluster = clusters[b];
    const remainingBranches = activeBranches - b;
    const remainingBudget = maxRays - selectedIndices.length;
    const quota = Math.max(1, Math.min(cluster.length, Math.round(remainingBudget / remainingBranches)));

    if (quota >= cluster.length) {
      for (let k = 0; k < cluster.length; k++) selectedIndices.push(cluster[k]);
    } else {
      // Sort cluster spatially by angle/x so stratified sampling spreads cleanly across the branch
      cluster.sort((a, c) => a - c);
      for (let k = 0; k < quota; k++) {
        const pick = Math.floor(((k + 0.5) * cluster.length) / quota);
        selectedIndices.push(cluster[Math.min(cluster.length - 1, pick)]);
      }
    }
  }

  const traceOpts: TraceRayOptions = {
    maxSteps: opts?.maxSteps ?? 80,
    maxCrossings: opts?.maxCrossings ?? 8,
    creaseThreshold: opts?.creaseThreshold ?? DEFAULT_CREASE_DETJ_THRESHOLD,
    recordWaypoints: true,
  };

  const rays: RayTraceResult[] = [];
  for (let i = 0; i < selectedIndices.length; i++) {
    const base = selectedIndices[i] * PREIMAGE_STRIDE;
    rays.push(traceCatastropheRay(mv, data[base + 0], data[base + 1], traceOpts));
  }

  return {
    rays,
    branchCount,
    matchedSamples: matchedIndices.length,
    targetXY: [queryX, queryY],
    radius: safeR,
    creaseQuery,
  };
}

/**
 * Evaluates control-plane signed distance (`z = 0`) to the nearest mouth on the
 * starting sheet, matching `controlPlaneDoorGap` in `wormholeShader.ts`.
 */
export function evalControlPlaneDoorGap(
  mv: CpuMultiverse,
  x: number,
  y: number,
  startUniverse: number = 0
): number {
  const mouths = mv.mouthsByUniverse[startUniverse];
  if (!mouths || mouths.length === 0) return 1e3;
  let best = 1e3;
  for (let k = 0; k < mouths.length; k++) {
    const m = mouths[k];
    const wx = x - m.center[0];
    const wy = y - m.center[1];
    const wz = -m.center[2];
    const iqx = -m.quat[0];
    const iqy = -m.quat[1];
    const iqz = -m.quat[2];
    const qw = m.quat[3];
    const tx = iqy * wz - iqz * wy + qw * wx;
    const ty = iqz * wx - iqx * wz + qw * wy;
    const tz = iqx * wy - iqy * wx + qw * wz;
    const lpx = wx + 2.0 * (iqy * tz - iqz * ty);
    const lpy = wy + 2.0 * (iqz * tx - iqx * tz);
    const lpz = wz + 2.0 * (iqx * ty - iqy * tx);
    const d = wormholeSdf(m.shape, lpx, lpy, lpz, m.radius, m.scale);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Samples all 7 isometric layers at `(worldX, worldY)` for the vertical Plumb-Line Probe,
 * determining whether each layer has active geometry/data at that coordinate.
 */
export function samplePlumbLineProbe(
  mv: CpuMultiverse,
  worldX: number,
  worldY: number,
  opts?: TraceRayOptions
): PlumbLineProbeSample {
  const ray = traceCatastropheRay(mv, worldX, worldY, {
    ...opts,
    recordWaypoints: false,
  });
  const doorGap = evalControlPlaneDoorGap(mv, worldX, worldY, opts?.startUniverse ?? 0);
  const dispLen = Math.hypot(ray.finalXY[0] - worldX, ray.finalXY[1] - worldY);
  const creaseThreshold = opts?.creaseThreshold ?? DEFAULT_CREASE_DETJ_THRESHOLD;
  const baselineSheet = ray.finalUniverseIdx === 0 && ray.crossings === 0 && !ray.hitBounceCap;
  const upsideDown = ray.detJ < 0;

  // Match ISO_LAYERS 0..6:
  // 0: Flat sheet, 1: Upside-down sheet, 2: Other room, 3: Door rim,
  // 4: Crease (det J = 0), 5: Flat vectors, 6: Turned vectors
  const layers: PlumbLineLayerSample[] = [
    { layerIndex: 0, active: true },
    { layerIndex: 1, active: baselineSheet && upsideDown },
    { layerIndex: 2, active: !baselineSheet && !ray.hitBounceCap },
    { layerIndex: 3, active: doorGap <= 0.14 },
    { layerIndex: 4, active: !ray.crossedThroat && Math.abs(ray.detJ) <= creaseThreshold },
    { layerIndex: 5, active: !upsideDown && dispLen > 0.03 },
    { layerIndex: 6, active: upsideDown && dispLen > 0.03 },
  ];

  return {
    worldXY: [worldX, worldY],
    finalXY: ray.finalXY,
    detJ: ray.detJ,
    parity: ray.parity,
    crossedThroat: ray.crossedThroat,
    doorGap,
    layers,
  };
}
