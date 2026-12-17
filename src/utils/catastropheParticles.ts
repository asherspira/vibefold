import {
  wormholeNormalInto,
  wormholeSdf,
  type WormholeShapeId,
} from './wormholeSdf.ts';
import {
  normalizeQuaternion,
  type MouthFieldType,
  type MultiverseGraph,
} from './wormholeMultiverse.ts';

export type CatastropheInteractionMode = 'pan' | 'fire' | 'brush' | 'probe' | 'place-equation';

export interface ParticleTrailSample {
  x: number;
  y: number;
  universeIdx: number;
}

export interface CatastropheParticle {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  universeIdx: number;
  crossings: number;
  insideMouthKey: string | null;
  lastCrossAge: number;
  age: number;
  trail: ParticleTrailSample[];
}

export interface ParticleStepParams {
  dtSeconds: number;
  speedScale: number;
  damping: number;
  maxTrailLength?: number;
  maxExtent?: number;
  /** Whether to include SDF wormhole generator fields (defaults to true). */
  includeSdfField?: boolean;
  /** Optional additional 2D vector field (e.g. placed 3×3 matrix equations). */
  extraFieldAt?: (x: number, y: number) => [number, number];
}

export interface RegimeParticleColors {
  core: string;
  glow: string;
  trailRgb: readonly [number, number, number];
}

const REGIME_PARTICLE_PALETTE: readonly RegimeParticleColors[] = [
  // R0: Baseline Sheet — luminous ice-sky
  { core: '#f0f9ff', glow: '#38bdf8', trailRgb: [56, 189, 248] },
  // R1: Phase Regime I — bright cyan
  { core: '#ecfeff', glow: '#22d3ee', trailRgb: [34, 211, 238] },
  // R2: Phase Regime II — telemetry amber
  { core: '#fffbeb', glow: '#fbbf24', trailRgb: [251, 191, 36] },
  // R3: Phase Regime III — phosphor emerald
  { core: '#ecfdf5', glow: '#34d399', trailRgb: [52, 211, 153] },
  // R4: Rose
  { core: '#fff1f2', glow: '#fb7185', trailRgb: [251, 113, 133] },
  // R5: Violet
  { core: '#faf5ff', glow: '#c084fc', trailRgb: [192, 132, 252] },
];

export function getRegimeParticleColors(universeIdx: number): RegimeParticleColors {
  const safe = Math.max(0, Math.floor(universeIdx));
  return REGIME_PARTICLE_PALETTE[safe % REGIME_PARTICLE_PALETTE.length];
}

export const MAX_CATASTROPHE_PARTICLES = 240;
export const DEFAULT_PARTICLE_TRAIL_LENGTH = 72;

const LIGHT_SPEED = 0.3;
const LIGHT_SPEED_SQ = LIGHT_SPEED * LIGHT_SPEED;
const FIELD_FORCE_GAIN = 46.0;
const CUSP_FORCE_MULTIPLIER = 2.6;
const MAX_ACCEL_MAG = 28.0;
const MAX_SPEED = 18.0;

export interface CompiledMouth {
  key: string;
  wormholeId: string;
  universeIdx: number;
  destUniverseIdx: number;
  center: readonly [number, number, number];
  quat: readonly [number, number, number, number];
  radius: number;
  scale: readonly [number, number, number];
  shape: WormholeShapeId;
  fieldType: MouthFieldType;
  gravityRatio: number;
  effectiveR: number;
}

export function compileMouthsForUniverse(
  graph: MultiverseGraph,
  universeIdx: number
): CompiledMouth[] {
  const universeIndexById = new Map<string, number>();
  for (let i = 0; i < graph.universes.length; i++) {
    universeIndexById.set(graph.universes[i].id, i);
  }

  const out: CompiledMouth[] = [];
  for (const wh of graph.wormholes) {
    const uA = universeIndexById.get(wh.mouthA.universeId);
    const uB = universeIndexById.get(wh.mouthB.universeId);
    if (uA === undefined || uB === undefined) continue;

    const radius = Math.max(wh.radius, 0.001);
    const scale: [number, number, number] = [
      Math.max(wh.scale[0], 0.05),
      Math.max(wh.scale[1], 0.05),
      Math.max(wh.scale[2], 0.05),
    ];
    const effectiveR = Math.max(radius * Math.min(scale[0], scale[1], scale[2]), 0.001);
    const fieldType: MouthFieldType =
      wh.fieldType === 1 ? 1 : wh.fieldType === 2 ? 2 : 0;
    const gravityRatio = Math.max(wh.gravityRatio, 0);

    if (uA === universeIdx) {
      out.push({
        key: `${wh.id}:A`,
        wormholeId: wh.id,
        universeIdx: uA,
        destUniverseIdx: uB,
        center: wh.mouthA.position,
        quat: normalizeQuaternion(wh.mouthA.quaternion),
        radius,
        scale,
        shape: wh.shape,
        fieldType,
        gravityRatio,
        effectiveR,
      });
    }
    if (uB === universeIdx) {
      out.push({
        key: `${wh.id}:B`,
        wormholeId: wh.id,
        universeIdx: uB,
        destUniverseIdx: uA,
        center: wh.mouthB.position,
        quat: normalizeQuaternion(wh.mouthB.quaternion),
        radius,
        scale,
        shape: wh.shape,
        fieldType,
        gravityRatio,
        effectiveR,
      });
    }
  }
  return out;
}

const _normalScratch: [number, number, number] = [0, 0, 1];
const _mouthScratch = { gap: 0, ax: 0, ay: 0, nx: 0, ny: 0, nz: 1 };

/**
 * Zero-allocation CPU mirror of WORMHOLE_FRAGMENT_SHADER's evalMouthField + evalMouthAccel.
 * Writes gap, 2D acceleration (ax, ay), and outward normal (nx, ny, nz) into `_mouthScratch`.
 */
function evalCompiledMouthInto(m: CompiledMouth, x: number, y: number): void {
  const wx = x - m.center[0];
  const wy = y - m.center[1];
  const wz = -m.center[2];

  const qx = m.quat[0];
  const qy = m.quat[1];
  const qz = m.quat[2];
  const qw = m.quat[3];

  // Inverse quaternion rotation: q_inv = (-qx, -qy, -qz, qw)
  const iqx = -qx;
  const iqy = -qy;
  const iqz = -qz;
  const tx1 = iqy * wz - iqz * wy + qw * wx;
  const ty1 = iqz * wx - iqx * wz + qw * wy;
  const tz1 = iqx * wy - iqy * wx + qw * wz;
  const lpx0 = wx + 2.0 * (iqy * tz1 - iqz * ty1);
  const lpy0 = wy + 2.0 * (iqz * tx1 - iqx * tz1);
  const lpz0 = wz + 2.0 * (iqx * ty1 - iqy * tx1);

  const gap = wormholeSdf(m.shape, lpx0, lpy0, lpz0, m.radius, m.scale);
  const hitEps = Math.max(m.effectiveR * 0.02, 1e-4);

  let onx: number;
  let ony: number;
  let onz: number;

  if (m.fieldType === 1 && gap >= hitEps) {
    const dist = Math.hypot(wx, wy, wz);
    if (dist > 1e-6) {
      onx = wx / dist;
      ony = wy / dist;
      onz = wz / dist;
    } else {
      onx = 0;
      ony = 0;
      onz = 1;
    }
  } else {
    wormholeNormalInto(m.shape, lpx0, lpy0, lpz0, m.radius, m.scale, _normalScratch);
    const lnx = _normalScratch[0];
    const lny = _normalScratch[1];
    const lnz = _normalScratch[2];
    // Forward quaternion rotation of localN
    const nx1 = qy * lnz - qz * lny + qw * lnx;
    const ny1 = qz * lnx - qx * lnz + qw * lny;
    const nz1 = qx * lny - qy * lnx + qw * lnz;
    onx = lnx + 2.0 * (qy * nz1 - qz * ny1);
    ony = lny + 2.0 * (qz * nx1 - qx * nz1);
    onz = lnz + 2.0 * (qx * ny1 - qy * nx1);
  }

  let ax: number;
  let ay: number;

  if (m.fieldType === 1) {
    // Cusp / Fold Shear — exact mirror of GLSL evalMouthAccel(fieldType == 1)
    const sx = Math.max(m.radius * m.scale[0], 0.05);
    const sy = Math.max(m.radius * m.scale[1], 0.05);
    const sz = Math.max(m.radius * m.scale[2], 0.05);
    const lpx = lpx0 / sx;
    const lpy = lpy0 / sy;
    const lpz = lpz0 / sz;
    const r2 = lpx * lpx + lpy * lpy + lpz * lpz;
    const env = Math.exp(-0.36 * r2);
    const sdfMod = 1.0 / (1.0 + Math.max(gap, 0) / Math.max(m.effectiveR * 1.75, 0.1));

    let lsx = -(lpx * lpx * lpx + 1.35 * lpy * lpx) + 0.65 * lpy;
    let lsy = -0.55 * lpx * lpx + 0.25 * lpx * lpy;
    const shearLen = Math.hypot(lsx, lsy);
    const dampPoly = 1.0 / (1.0 + 0.12 * shearLen);
    lsx *= dampPoly;
    lsy *= dampPoly;

    // Forward quaternion rotation of (lsx, lsy, 0)
    const sx1 = -qz * lsy + qw * lsx;
    const sy1 = qz * lsx + qw * lsy;
    const sz1 = qx * lsy - qy * lsx;
    const wsx = lsx + 2.0 * (qy * sz1 - qz * sy1);
    const wsy = lsy + 2.0 * (qz * sx1 - qx * sz1);

    const strength =
      (0.32 *
        m.gravityRatio *
        LIGHT_SPEED_SQ *
        FIELD_FORCE_GAIN *
        CUSP_FORCE_MULTIPLIER) /
      Math.max(m.radius, 0.1);
    const factor = strength * env * sdfMod;
    ax = wsx * factor;
    ay = wsy * factor;
  } else {
    const shell = m.effectiveR * 0.1;
    const gravityScale = m.radius * LIGHT_SPEED_SQ * FIELD_FORCE_GAIN;
    const safeGap = Math.max(gap, 0);
    const denom = safeGap + m.radius * m.gravityRatio;
    const safe = Math.max(denom, shell);
    const amount = m.gravityRatio / safe;
    let accelMag = gravityScale * amount * amount;

    if (m.fieldType === 2) {
      ax = onx * accelMag;
      ay = ony * accelMag;
    } else {
      const distToCenter = Math.hypot(wx, wy, wz);
      const centerTaper = Math.min(1.0, distToCenter / Math.max(m.effectiveR * 0.35, 0.08));
      accelMag *= centerTaper;
      ax = -onx * accelMag;
      ay = -ony * accelMag;
    }
  }

  _mouthScratch.gap = gap;
  _mouthScratch.ax = ax;
  _mouthScratch.ay = ay;
  _mouthScratch.nx = onx;
  _mouthScratch.ny = ony;
  _mouthScratch.nz = onz;
}

export interface CatastropheFieldEvaluation {
  ax: number;
  ay: number;
  nearestMouth: CompiledMouth | null;
  nearestGap: number;
  nearestOutwardN: [number, number, number];
}

/**
 * Fast inner-loop 2D field evaluator using pre-compiled mouths (reused by both
 * evalCatastropheField2D and the live inverse SDF solver).
 * Uses scalar math with zero per-mouth temporary array/object allocations.
 */
export function evalCompiledMouths2D(
  mouths: readonly CompiledMouth[],
  x: number,
  y: number
): CatastropheFieldEvaluation {
  let ax = 0;
  let ay = 0;
  let nearestMouth: CompiledMouth | null = null;
  let nearestGap = Infinity;
  let nearestNx = 0;
  let nearestNy = 0;
  let nearestNz = 1;

  for (let i = 0; i < mouths.length; i++) {
    const m = mouths[i];
    evalCompiledMouthInto(m, x, y);
    ax += _mouthScratch.ax;
    ay += _mouthScratch.ay;
    if (_mouthScratch.gap < nearestGap) {
      nearestGap = _mouthScratch.gap;
      nearestMouth = m;
      nearestNx = _mouthScratch.nx;
      nearestNy = _mouthScratch.ny;
      nearestNz = _mouthScratch.nz;
    }
  }

  // Softly bound extreme corner/core accelerations for unconditional numerical stability
  const mag = Math.hypot(ax, ay);
  if (mag > 1e-6) {
    const scale = 1.0 / (1.0 + mag / MAX_ACCEL_MAG);
    ax *= scale;
    ay *= scale;
  }

  return {
    ax,
    ay,
    nearestMouth,
    nearestGap,
    nearestOutwardN: [nearestNx, nearestNy, nearestNz],
  };
}

/**
 * Evaluates total 2D control-plane acceleration (ax, ay) and nearest throat SDF
 * at (x, y, z = 0) in the specified regime universe.
 */
export function evalCatastropheField2D(
  graph: MultiverseGraph,
  universeIdx: number,
  x: number,
  y: number
): CatastropheFieldEvaluation {
  const safeU = Math.max(0, Math.min(Math.max(0, graph.universes.length - 1), universeIdx));
  const mouths = compileMouthsForUniverse(graph, safeU);
  return evalCompiledMouths2D(mouths, x, y);
}

let nextParticleId = 1;

export function createParticle(
  x: number,
  y: number,
  vx: number = 0,
  vy: number = 0,
  universeIdx: number = 0
): CatastropheParticle {
  return {
    id: nextParticleId++,
    x,
    y,
    vx,
    vy,
    universeIdx,
    crossings: 0,
    insideMouthKey: null,
    lastCrossAge: -10,
    age: 0,
    trail: [{ x, y, universeIdx }],
  };
}

/**
 * Spawns a clean 24-particle wavefront (alternating between a horizontal front
 * and a concentric ring across the visible control plane).
 */
export function spawnWavefrontBurst(
  orthoScale: number,
  controlCenter: readonly [number, number],
  aspect: number,
  burstIndex: number = 0,
  count: number = 24
): CatastropheParticle[] {
  const safeCount = Math.max(2, Math.round(count));
  const safeAspect = Math.max(0.4, Math.min(3.5, aspect));
  const [cx, cy] = controlCenter;
  const particles: CatastropheParticle[] = [];

  if (burstIndex % 2 === 0) {
    // Crisp horizontal wavefront sweeping across the control plane
    const halfW = orthoScale * safeAspect * 0.72;
    const y0 = cy + orthoScale * 0.24;
    for (let i = 0; i < safeCount; i++) {
      const t = safeCount === 1 ? 0.5 : i / (safeCount - 1);
      const x = cx + (t * 2 - 1) * halfW;
      particles.push(createParticle(x, y0, 0, -0.35, 0));
    }
  } else {
    // Concentric ring wavefront encircling the central fold region
    const radius = orthoScale * 0.56;
    for (let i = 0; i < safeCount; i++) {
      const theta = (i / safeCount) * Math.PI * 2;
      const x = cx + Math.cos(theta) * radius;
      const y = cy + Math.sin(theta) * radius;
      particles.push(createParticle(x, y, 0, 0, 0));
    }
  }

  return particles;
}

const _localStart2D: [number, number, number] = [0, 0, 0];
const _localEnd2D: [number, number, number] = [0, 0, 0];

function evalMouthGap2D(m: CompiledMouth, x: number, y: number): number {
  const wx = x - m.center[0];
  const wy = y - m.center[1];
  const wz = -m.center[2];
  const iqx = -m.quat[0];
  const iqy = -m.quat[1];
  const iqz = -m.quat[2];
  const qw = m.quat[3];
  const tx1 = iqy * wz - iqz * wy + qw * wx;
  const ty1 = iqz * wx - iqx * wz + qw * wy;
  const tz1 = iqx * wy - iqy * wx + qw * wz;
  const lpx = wx + 2.0 * (iqy * tz1 - iqz * ty1);
  const lpy = wy + 2.0 * (iqz * tx1 - iqx * tz1);
  const lpz = wz + 2.0 * (iqx * ty1 - iqy * tx1);
  return wormholeSdf(m.shape, lpx, lpy, lpz, m.radius, m.scale);
}

function world2DToMouthLocal(
  m: CompiledMouth,
  x: number,
  y: number,
  out: [number, number, number]
): void {
  const wx = x - m.center[0];
  const wy = y - m.center[1];
  const wz = -m.center[2];
  const iqx = -m.quat[0];
  const iqy = -m.quat[1];
  const iqz = -m.quat[2];
  const qw = m.quat[3];
  const tx1 = iqy * wz - iqz * wy + qw * wx;
  const ty1 = iqz * wx - iqx * wz + qw * wy;
  const tz1 = iqx * wy - iqy * wx + qw * wz;
  out[0] = wx + 2.0 * (iqy * tz1 - iqz * ty1);
  out[1] = wy + 2.0 * (iqz * tx1 - iqx * tz1);
  out[2] = wz + 2.0 * (iqx * ty1 - iqy * tx1);
}

/**
 * Sweeps a 2D particle step (x0, y0) -> (x1, y1) against a mouth's 3D SDF slice at z = 0.
 * Returns the earliest entry parameter t in [0, 1] where gap < hitEps, or -1 if no hit.
 */
function sweepSegmentAgainstMouth2D(
  m: CompiledMouth,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  hitEps: number
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const segLenSq = dx * dx + dy * dy;
  if (segLenSq < 1e-12) return -1;

  // Fast bounding-sphere reject on the z = 0 plane
  const tc = Math.max(
    0,
    Math.min(1, ((m.center[0] - x0) * dx + (m.center[1] - y0) * dy) / segLenSq)
  );
  const cx = x0 + dx * tc - m.center[0];
  const cy = y0 + dy * tc - m.center[1];
  const cz = -m.center[2];
  const maxScale = Math.max(m.scale[0], m.scale[1], m.scale[2]);
  const minScale = Math.max(0.1, Math.min(m.scale[0], m.scale[1], m.scale[2]));
  const boundR = m.radius * maxScale * 2.25 + hitEps + 0.05;
  if (cx * cx + cy * cy + cz * cz > boundR * boundR) return -1;

  world2DToMouthLocal(m, x0, y0, _localStart2D);
  world2DToMouthLocal(m, x1, y1, _localEnd2D);
  const l0x = _localStart2D[0];
  const l0y = _localStart2D[1];
  const l0z = _localStart2D[2];
  const ldx = _localEnd2D[0] - l0x;
  const ldy = _localEnd2D[1] - l0y;
  const ldz = _localEnd2D[2] - l0z;
  const segLen = Math.sqrt(segLenSq);

  const lipSafe = 0.65 / Math.max(1, maxScale / minScale);
  const minStepDist = Math.max(m.effectiveR * 0.08, 0.003);

  let prevT = 0;
  let prevGap = wormholeSdf(m.shape, l0x, l0y, l0z, m.radius, m.scale);
  let t = 0;

  for (let iter = 0; iter < 64; iter++) {
    const stepDist = Math.max((prevGap - hitEps) * lipSafe, minStepDist);
    const nextT = Math.min(1, t + Math.min(0.25, stepDist / segLen));
    const gap = wormholeSdf(
      m.shape,
      l0x + ldx * nextT,
      l0y + ldy * nextT,
      l0z + ldz * nextT,
      m.radius,
      m.scale
    );

    if (gap < hitEps) {
      let lo = prevT;
      let hi = nextT;
      if (prevGap >= hitEps && hi > lo) {
        for (let b = 0; b < 5; b++) {
          const mid = 0.5 * (lo + hi);
          const mg = wormholeSdf(
            m.shape,
            l0x + ldx * mid,
            l0y + ldy * mid,
            l0z + ldz * mid,
            m.radius,
            m.scale
          );
          if (mg < hitEps) {
            hi = mid;
          } else {
            lo = mid;
          }
        }
      }
      return hi;
    }

    if (nextT >= 1) break;
    prevT = nextT;
    prevGap = gap;
    t = nextT;
  }

  return -1;
}

/**
 * Advances all particles in place using sub-stepped semi-implicit integration with
 * exponential damping and automatic SDF throat phase-regime transitions.
 */
export function stepCatastropheParticles(
  particles: CatastropheParticle[],
  graph: MultiverseGraph,
  params: ParticleStepParams
): void {
  if (particles.length === 0 || graph.universes.length === 0) return;

  const totalDt = Math.min(Math.max(params.dtSeconds, 0), 0.05) * Math.max(params.speedScale, 0);
  if (totalDt <= 1e-6) return;

  const subSteps = Math.max(3, Math.min(16, Math.ceil(3 * Math.max(params.speedScale, 1))));
  const dt = totalDt / subSteps;
  const dampFactor = Math.exp(-Math.max(params.damping, 0) * dt);
  const maxTrail = params.maxTrailLength ?? DEFAULT_PARTICLE_TRAIL_LENGTH;
  const maxExtent = params.maxExtent ?? 24;

  // Pre-compile mouths by universe once per frame for fast inner-loop stepping
  const mouthsByUniverse: CompiledMouth[][] = graph.universes.map((_, idx) =>
    compileMouthsForUniverse(graph, idx)
  );

  for (let pIdx = particles.length - 1; pIdx >= 0; pIdx--) {
    const p = particles[pIdx];

    for (let step = 0; step < subSteps; step++) {
      const safeU = Math.max(0, Math.min(mouthsByUniverse.length - 1, p.universeIdx));
      const mouths = mouthsByUniverse[safeU];

      const includeSdf = params.includeSdfField !== false;
      let ax = 0;
      let ay = 0;
      let hitMouth: CompiledMouth | null = null;
      let hitGap = Infinity;
      let stillInsideTrackedMouth = false;

      if (includeSdf) {
        for (let mIdx = 0; mIdx < mouths.length; mIdx++) {
          const m = mouths[mIdx];
          evalCompiledMouthInto(m, p.x, p.y);
          ax += _mouthScratch.ax;
          ay += _mouthScratch.ay;

          const hitEps = Math.max(m.effectiveR * 0.03, 0.015);
          if (p.insideMouthKey === m.wormholeId && _mouthScratch.gap < hitEps * 3.5) {
            stillInsideTrackedMouth = true;
          }
          if (_mouthScratch.gap < hitEps && _mouthScratch.gap < hitGap) {
            hitGap = _mouthScratch.gap;
            hitMouth = m;
          }
        }
      }

      if (params.extraFieldAt) {
        const [ex, ey] = params.extraFieldAt(p.x, p.y);
        ax += ex;
        ay += ey;
      }

      if (p.insideMouthKey !== null && !stillInsideTrackedMouth) {
        p.insideMouthKey = null;
      }

      // Softly bound acceleration
      const mag = Math.hypot(ax, ay);
      if (mag > 1e-6) {
        const scale = 1.0 / (1.0 + mag / MAX_ACCEL_MAG);
        ax *= scale;
        ay *= scale;
      }

      // Semi-implicit Euler + exponential damping
      p.vx = (p.vx + ax * dt) * dampFactor;
      p.vy = (p.vy + ay * dt) * dampFactor;

      const speed = Math.hypot(p.vx, p.vy);
      if (speed > MAX_SPEED) {
        const clampScale = MAX_SPEED / speed;
        p.vx *= clampScale;
        p.vy *= clampScale;
      }

      const prevX = p.x;
      const prevY = p.y;
      const nextX = prevX + p.vx * dt;
      const nextY = prevY + p.vy * dt;

      // Swept-segment crossing test so fast particles cannot tunnel past small mouths
      if (includeSdf && (!hitMouth || p.insideMouthKey === hitMouth.wormholeId)) {
        let bestT = Infinity;
        for (let mIdx = 0; mIdx < mouths.length; mIdx++) {
          const m = mouths[mIdx];
          if (p.insideMouthKey === m.wormholeId) continue;
          const hitEps = Math.max(m.effectiveR * 0.03, 0.015);
          const tHit = sweepSegmentAgainstMouth2D(m, prevX, prevY, nextX, nextY, hitEps);
          if (tHit >= 0 && tHit < bestT) {
            bestT = tHit;
            hitMouth = m;
          }
        }
      }

      p.x = nextX;
      p.y = nextY;
      p.age += dt;

      // Trigger phase-regime transition when crossing an SDF throat from outside
      if (hitMouth && p.insideMouthKey !== hitMouth.wormholeId) {
        p.universeIdx = hitMouth.destUniverseIdx;
        p.crossings += 1;
        p.lastCrossAge = p.age;
        const hitEps = Math.max(hitMouth.effectiveR * 0.03, 0.015);
        const endGap = evalMouthGap2D(hitMouth, p.x, p.y);
        p.insideMouthKey = endGap < hitEps * 3.5 ? hitMouth.wormholeId : null;
      }
    }

    // Cull particles that have flown far outside the control space
    if (Math.abs(p.x) > maxExtent || Math.abs(p.y) > maxExtent) {
      particles.splice(pIdx, 1);
      continue;
    }

    // Record trail point when moved enough or right on a regime transition
    const last = p.trail[p.trail.length - 1];
    const movedSq = last ? (p.x - last.x) ** 2 + (p.y - last.y) ** 2 : Infinity;
    const regimeChanged = !last || last.universeIdx !== p.universeIdx;
    if (regimeChanged || movedSq >= 0.0009) {
      p.trail.push({ x: p.x, y: p.y, universeIdx: p.universeIdx });
      if (p.trail.length > maxTrail) {
        p.trail.splice(0, p.trail.length - maxTrail);
      }
    }
  }
}

export interface ProbeSheetSample {
  universeIdx: number;
  universeId: string;
  universeName: string;
  ax: number;
  ay: number;
  hasMouths: boolean;
  nearestName: string | null;
  nearestField: MouthFieldType | null;
  nearestGap: number;
  /** The control point sits inside that generator's shape (signed distance < 0). */
  insideShape: boolean;
  /** Signed distance is within a thin band of the shape edge. */
  onDoorRim: boolean;
  destUniverseId: string | null;
  destUniverseName: string | null;
}

export interface CatastropheProbeSample {
  x: number;
  y: number;
  sheets: ProbeSheetSample[];
}

const DOOR_RIM_BAND = 0.08;

/**
 * Reads the shove vector on every sheet that has a generator at (x, y).
 * Each sheet has one vector: the same acceleration particles and the solver use.
 * There is no equilibrium polynomial, so a point does not carry multiple roots.
 */
export function sampleCatastropheProbe(
  graph: MultiverseGraph,
  x: number,
  y: number
): CatastropheProbeSample {
  const sheets: ProbeSheetSample[] = [];

  for (let i = 0; i < graph.universes.length; i++) {
    const universe = graph.universes[i];
    const mouths = compileMouthsForUniverse(graph, i);
    if (mouths.length === 0 && i !== 0) continue;

    const field = evalCompiledMouths2D(mouths, x, y);
    const nearest = field.nearestMouth;
    const wormhole = nearest
      ? graph.wormholes.find((w) => w.id === nearest.wormholeId)
      : undefined;
    const destIdx = nearest ? nearest.destUniverseIdx : null;
    const dest = destIdx !== null && destIdx >= 0 ? graph.universes[destIdx] : undefined;
    const gap = nearest ? field.nearestGap : Infinity;

    sheets.push({
      universeIdx: i,
      universeId: universe.id,
      universeName: universe.name,
      ax: field.ax,
      ay: field.ay,
      hasMouths: mouths.length > 0,
      nearestName: wormhole?.name ?? null,
      nearestField: nearest ? nearest.fieldType : null,
      nearestGap: gap,
      insideShape: Number.isFinite(gap) && gap < 0,
      onDoorRim: Number.isFinite(gap) && gap >= 0 && gap <= DOOR_RIM_BAND,
      destUniverseId: dest?.id ?? null,
      destUniverseName: dest?.name ?? null,
    });
  }

  return { x, y, sheets };
}
