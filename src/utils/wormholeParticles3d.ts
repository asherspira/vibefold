import {
  glueDirectionThroughThroat,
  glueMouthLocal,
  throatTransitionQuaternion,
  wormholeNormalInto,
  wormholeSdf,
  type WormholeShapeId,
} from './wormholeSdf.ts';
import {
  findNearestMouthInUniverse,
  normalizeQuaternion,
  quatRotateInvVec3,
  quatRotateVec3,
  type MouthFieldType,
  type MultiverseGraph,
  type Quat4,
  type Vec3,
} from './wormholeMultiverse.ts';

export const MAX_EXPLORER_PARTICLES = 48;
export const DEFAULT_EXPLORER_TRAIL_LENGTH = 72;
export const PARTICLE_TEXELS_PER_ROW = 3;
export const MAX_PARTICLE_UNIVERSE_BUCKETS = 16;

export type ExplorerParticleAimMode = 'nearest-mouth' | 'ray' | 'drop';

export interface Particle3DTrailSample {
  x: number;
  y: number;
  z: number;
  universeIdx: number;
}

export interface WormholeParticle3D {
  id: number;
  position: [number, number, number];
  velocity: [number, number, number];
  /** Rolling 3D orientation quaternion [x, y, z, w] for visible surface rotation. */
  quaternion: [number, number, number, number];
  radius: number;
  universeIdx: number;
  colorIndex: number;
  crossings: number;
  age: number;
  lastExitedMouthIdx: number;
  exitGuardSteps: number;
  trail: Particle3DTrailSample[];
}

export interface WormholeParticle3DStepParams {
  dtSeconds: number;
  speedScale: number;
  damping: number;
  maxTrailLength?: number;
  maxExtent?: number;
  maxAge?: number;
}

export interface SpawnExplorerParticleOptions {
  speed: number;
  radius: number;
  aimMode: ExplorerParticleAimMode;
  spawnDistance?: number;
  /** Optional lateral/vertical offset in camera-local space [right, up]. */
  cameraLocalOffset?: readonly [number, number];
  /** Optional explicit world ray direction (e.g. from clicking a viewport pixel). */
  rayDirWorld?: Vec3;
  colorIndex?: number;
}

export interface CompiledMouth3D {
  idx: number;
  wormholeId: string;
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

export interface PackedExplorerParticles {
  /** RGBA32F buffer: width = 3, height = MAX_EXPLORER_PARTICLES. */
  data: Float32Array;
  width: number;
  height: number;
  count: number;
  /** Length = MAX_PARTICLE_UNIVERSE_BUCKETS * 2: [offset, count] per universe index. */
  universeRanges: Float32Array;
  /** Length = MAX_PARTICLE_UNIVERSE_BUCKETS * 4: [cx, cy, cz, radius] bounding sphere per universe. */
  universeBounds: Float32Array;
}

export const EXPLORER_PARTICLE_COLORS: readonly {
  hex: string;
  rgb01: readonly [number, number, number];
}[] = [
  { hex: '#38bdf8', rgb01: [0.22, 0.74, 0.97] }, // sky cyan
  { hex: '#fbbf24', rgb01: [0.98, 0.75, 0.14] }, // warm amber
  { hex: '#34d399', rgb01: [0.20, 0.83, 0.60] }, // emerald
  { hex: '#fb7185', rgb01: [0.98, 0.44, 0.52] }, // coral rose
  { hex: '#c084fc', rgb01: [0.75, 0.52, 0.99] }, // violet
  { hex: '#f97316', rgb01: [0.98, 0.45, 0.09] }, // solar orange
];

const LIGHT_SPEED = 0.3;
const LIGHT_SPEED_SQ = LIGHT_SPEED * LIGHT_SPEED;
// Tuned so rolling 3D balls curve visibly around gravity wells while remaining controllable
const GRAVITY_FORCE_GAIN = 34.0;
const CUSP_FORCE_MULTIPLIER = 2.4;
const MAX_ACCEL_MAG = 32.0;
const MAX_SPEED = 24.0;

let nextExplorerParticleId = 1;
let nextColorCounter = 0;

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const len = Math.hypot(x, y, z);
  if (len > 1e-8) return [x / len, y / len, z / len];
  return [0, 0, -1];
}

function quatMultiply(a: Quat4, b: Quat4): [number, number, number, number] {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

function quatFromAxisAngle(
  ax: number,
  ay: number,
  az: number,
  angleRad: number
): [number, number, number, number] {
  const len = Math.hypot(ax, ay, az);
  if (len < 1e-8 || Math.abs(angleRad) < 1e-8) return [0, 0, 0, 1];
  const half = angleRad * 0.5;
  const s = Math.sin(half) / len;
  return [ax * s, ay * s, az * s, Math.cos(half)];
}

export function compileMultiverseMouths3D(graph: MultiverseGraph): {
  mouths: CompiledMouth3D[];
  mouthsByUniverse: CompiledMouth3D[][];
} {
  const uIdxMap = new Map<string, number>();
  const mouthsByUniverse: CompiledMouth3D[][] = [];
  for (let i = 0; i < graph.universes.length; i++) {
    uIdxMap.set(graph.universes[i].id, i);
    mouthsByUniverse.push([]);
  }

  const mouths: CompiledMouth3D[] = [];
  for (const wh of graph.wormholes) {
    const uA = uIdxMap.get(wh.mouthA.universeId);
    const uB = uIdxMap.get(wh.mouthB.universeId);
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

    const idxA = mouths.length;
    const idxB = idxA + 1;

    const mA: CompiledMouth3D = {
      idx: idxA,
      wormholeId: wh.id,
      universeIdx: uA,
      destUniverseIdx: uB,
      destMouthIdx: idxB,
      center: wh.mouthA.position,
      quat: normalizeQuaternion(wh.mouthA.quaternion),
      radius,
      scale,
      shape: wh.shape,
      fieldType,
      gravityRatio,
      effectiveR,
    };
    const mB: CompiledMouth3D = {
      idx: idxB,
      wormholeId: wh.id,
      universeIdx: uB,
      destUniverseIdx: uA,
      destMouthIdx: idxA,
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
  }

  return { mouths, mouthsByUniverse };
}

const _normalScratch: [number, number, number] = [0, 0, 1];
const _mouthEval = {
  gap: 0,
  ax: 0,
  ay: 0,
  az: 0,
  lpx: 0,
  lpy: 0,
  lpz: 0,
  lnx: 0,
  lny: 0,
  lnz: 1,
  onx: 0,
  ony: 0,
  onz: 1,
};

function evalMouth3DInto(m: CompiledMouth3D, px: number, py: number, pz: number): void {
  const wx = px - m.center[0];
  const wy = py - m.center[1];
  const wz = pz - m.center[2];

  const qx = m.quat[0];
  const qy = m.quat[1];
  const qz = m.quat[2];
  const qw = m.quat[3];

  // Inverse quaternion rotation into mouth-local coordinates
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
  wormholeNormalInto(m.shape, lpx0, lpy0, lpz0, m.radius, m.scale, _normalScratch);
  const lnx = _normalScratch[0];
  const lny = _normalScratch[1];
  const lnz = _normalScratch[2];

  // Forward quaternion rotation of local normal to world outward normal
  const nx1 = qy * lnz - qz * lny + qw * lnx;
  const ny1 = qz * lnx - qx * lnz + qw * lny;
  const nz1 = qx * lny - qy * lnx + qw * lnz;
  const onx = lnx + 2.0 * (qy * nz1 - qz * ny1);
  const ony = lny + 2.0 * (qz * nx1 - qx * nz1);
  const onz = lnz + 2.0 * (qx * ny1 - qy * nx1);

  let ax = 0;
  let ay = 0;
  let az = 0;

  if (m.fieldType === 1) {
    // Cusp / Fold Shear aligned to mouth quaternion & scale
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

    const sx1 = -qz * lsy + qw * lsx;
    const sy1 = qz * lsx + qw * lsy;
    const sz1 = qx * lsy - qy * lsx;
    const wsx = lsx + 2.0 * (qy * sz1 - qz * sy1);
    const wsy = lsy + 2.0 * (qz * sx1 - qx * sz1);
    const wsz = 2.0 * (qx * sy1 - qy * sx1);

    const strength =
      (0.32 * m.gravityRatio * LIGHT_SPEED_SQ * GRAVITY_FORCE_GAIN * CUSP_FORCE_MULTIPLIER) /
      Math.max(m.radius, 0.1);
    const factor = strength * env * sdfMod;
    ax = wsx * factor;
    ay = wsy * factor;
    az = wsz * factor;
  } else if (m.gravityRatio > 1e-5) {
    const shell = m.effectiveR * 0.1;
    const gravityScale = m.radius * LIGHT_SPEED_SQ * GRAVITY_FORCE_GAIN;
    const safeGap = Math.max(gap, 0);
    const denom = safeGap + m.radius * m.gravityRatio;
    const safe = Math.max(denom, shell);
    const amount = m.gravityRatio / safe;
    const accelMag = gravityScale * amount * amount;

    if (m.fieldType === 2) {
      ax = onx * accelMag;
      ay = ony * accelMag;
      az = onz * accelMag;
    } else {
      ax = -onx * accelMag;
      ay = -ony * accelMag;
      az = -onz * accelMag;
    }
  }

  _mouthEval.gap = gap;
  _mouthEval.ax = ax;
  _mouthEval.ay = ay;
  _mouthEval.az = az;
  _mouthEval.lpx = lpx0;
  _mouthEval.lpy = lpy0;
  _mouthEval.lpz = lpz0;
  _mouthEval.lnx = lnx;
  _mouthEval.lny = lny;
  _mouthEval.lnz = lnz;
  _mouthEval.onx = onx;
  _mouthEval.ony = ony;
  _mouthEval.onz = onz;
}

/**
 * Ensures a spawn point sits outside every wormhole throat in `universeIdx` so a newly
 * thrown ball always begins cleanly in view rather than inside a surface.
 */
function ensureOutsideMouths(
  graph: MultiverseGraph,
  universeIdx: number,
  point: [number, number, number],
  clearance: number
): [number, number, number] {
  const { mouthsByUniverse } = compileMultiverseMouths3D(graph);
  const mouths = mouthsByUniverse[universeIdx] ?? [];
  let px = point[0];
  let py = point[1];
  let pz = point[2];

  for (let pass = 0; pass < 3; pass++) {
    let pushed = false;
    for (let i = 0; i < mouths.length; i++) {
      const m = mouths[i];
      evalMouth3DInto(m, px, py, pz);
      if (_mouthEval.gap < clearance) {
        const push = clearance - _mouthEval.gap + 0.04;
        px += _mouthEval.onx * push;
        py += _mouthEval.ony * push;
        pz += _mouthEval.onz * push;
        pushed = true;
      }
    }
    if (!pushed) break;
  }

  return [px, py, pz];
}

export function createWormholeParticle3D(
  position: Vec3,
  velocity: Vec3,
  universeIdx: number,
  radius: number = 0.16,
  colorIndex?: number
): WormholeParticle3D {
  const assignedColor =
    colorIndex !== undefined
      ? ((Math.floor(colorIndex) % EXPLORER_PARTICLE_COLORS.length) +
          EXPLORER_PARTICLE_COLORS.length) %
        EXPLORER_PARTICLE_COLORS.length
      : nextColorCounter++ % EXPLORER_PARTICLE_COLORS.length;

  return {
    id: nextExplorerParticleId++,
    position: [position[0], position[1], position[2]],
    velocity: [velocity[0], velocity[1], velocity[2]],
    quaternion: [0, 0, 0, 1],
    radius: Math.max(0.04, Math.min(0.5, radius)),
    universeIdx: Math.max(0, Math.floor(universeIdx)),
    colorIndex: assignedColor,
    crossings: 0,
    age: 0,
    lastExitedMouthIdx: -1,
    exitGuardSteps: 0,
    trail: [{ x: position[0], y: position[1], z: position[2], universeIdx }],
  };
}

/**
 * Places a 3D rolling ball near the observer and launches it according to `aimMode`:
 * - `'nearest-mouth'` (default): aims directly at the center of the nearest wormhole mouth in the current universe.
 * - `'ray'`: fires straight along the supplied ray (or camera forward).
 * - `'drop'`: places stationary near the observer so local wormhole gravity captures it.
 */
export function spawnExplorerParticle(
  graph: MultiverseGraph,
  universeIdx: number,
  cameraPos: Vec3,
  cameraQuat: Quat4,
  options: SpawnExplorerParticleOptions
): WormholeParticle3D {
  const safeU = Math.max(0, Math.min(Math.max(0, graph.universes.length - 1), universeIdx));
  const normQ = normalizeQuaternion(cameraQuat);
  const camRight = quatRotateVec3(normQ, [1, 0, 0]);
  const camUp = quatRotateVec3(normQ, [0, 1, 0]);
  const camForward = quatRotateVec3(normQ, [0, 0, -1]);

  const nearest = findNearestMouthInUniverse(graph, safeU, cameraPos);
  const radius = Math.max(0.05, Math.min(0.4, options.radius));
  const speed = Math.max(0, options.speed);

  // Pick a comfortable spawn distance nearby the viewer that stays cleanly in front of the throat
  const maxNearDist = nearest ? Math.max(0.55, nearest.gap * 0.48) : 1.65;
  const spawnDist = Math.min(options.spawnDistance ?? 1.45, Math.max(0.55, maxNearDist));

  let rawSpawn: [number, number, number];
  if (options.rayDirWorld) {
    const dir = normalize3(options.rayDirWorld[0], options.rayDirWorld[1], options.rayDirWorld[2]);
    rawSpawn = [
      cameraPos[0] + dir[0] * spawnDist,
      cameraPos[1] + dir[1] * spawnDist,
      cameraPos[2] + dir[2] * spawnDist,
    ];
  } else {
    const offR = options.cameraLocalOffset ? options.cameraLocalOffset[0] : 0;
    const offU = options.cameraLocalOffset ? options.cameraLocalOffset[1] : -0.18;
    rawSpawn = [
      cameraPos[0] + camForward[0] * spawnDist + camRight[0] * offR + camUp[0] * offU,
      cameraPos[1] + camForward[1] * spawnDist + camRight[1] * offR + camUp[1] * offU,
      cameraPos[2] + camForward[2] * spawnDist + camRight[2] * offR + camUp[2] * offU,
    ];
  }

  const spawnPos = ensureOutsideMouths(graph, safeU, rawSpawn, radius * 1.35 + 0.05);

  let vel: [number, number, number] = [0, 0, 0];
  if (options.aimMode === 'drop' || speed <= 1e-5) {
    vel = [0, 0, 0];
  } else if (options.aimMode === 'nearest-mouth' && nearest) {
    const target = nearest.mouth.position;
    const toTarget = normalize3(
      target[0] - spawnPos[0],
      target[1] - spawnPos[1],
      target[2] - spawnPos[2]
    );
    vel = [toTarget[0] * speed, toTarget[1] * speed, toTarget[2] * speed];
  } else {
    const dir = options.rayDirWorld
      ? normalize3(options.rayDirWorld[0], options.rayDirWorld[1], options.rayDirWorld[2])
      : camForward;
    vel = [dir[0] * speed, dir[1] * speed, dir[2] * speed];
  }

  return createWormholeParticle3D(spawnPos, vel, safeU, radius, options.colorIndex);
}

/**
 * Spawns an 8-ball circular volley nearby the viewer, all aimed toward the nearest wormhole
 * (with slight ring spacing so gravity lensing, scattering, and throat crossing are vivid).
 */
export function spawnExplorerParticleVolley(
  graph: MultiverseGraph,
  universeIdx: number,
  cameraPos: Vec3,
  cameraQuat: Quat4,
  options: Omit<SpawnExplorerParticleOptions, 'cameraLocalOffset' | 'rayDirWorld'>,
  count: number = 8
): WormholeParticle3D[] {
  const safeCount = Math.max(3, Math.min(16, Math.round(count)));
  const ringRadius = Math.max(0.32, Math.min(0.65, options.radius * 3.0));
  const out: WormholeParticle3D[] = [];
  for (let i = 0; i < safeCount; i++) {
    const theta = (i / safeCount) * Math.PI * 2;
    const offR = Math.cos(theta) * ringRadius;
    const offU = Math.sin(theta) * ringRadius;
    out.push(
      spawnExplorerParticle(graph, universeIdx, cameraPos, cameraQuat, {
        ...options,
        cameraLocalOffset: [offR, offU],
        colorIndex: i,
      })
    );
  }
  return out;
}

const _sweepHit3D = {
  t: 1,
  gap: Infinity,
  lpx: 0,
  lpy: 0,
  lpz: 0,
  lnx: 0,
  lny: 0,
  lnz: 1,
};

function worldPointToMouthLocal3D(
  m: CompiledMouth3D,
  x: number,
  y: number,
  z: number,
  out: [number, number, number]
): void {
  const wx = x - m.center[0];
  const wy = y - m.center[1];
  const wz = z - m.center[2];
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

const _localStart3D: [number, number, number] = [0, 0, 0];
const _localEnd3D: [number, number, number] = [0, 0, 0];

/**
 * Sweeps a 3D line segment [p0 -> p1] against a wormhole mouth's oriented SDF using
 * conservative sphere-traced marching with bisection refinement. Returns true and
 * populates `_sweepHit3D` if the path touches or crosses within `hitEps` of the throat.
 */
function sweepSegmentAgainstMouth3D(
  m: CompiledMouth3D,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  hitEps: number
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const segLenSq = dx * dx + dy * dy + dz * dz;
  if (segLenSq < 1e-12) return false;

  // Fast bounding-sphere rejection in world space
  const tc = Math.max(
    0,
    Math.min(
      1,
      ((m.center[0] - x0) * dx + (m.center[1] - y0) * dy + (m.center[2] - z0) * dz) / segLenSq
    )
  );
  const cx = x0 + dx * tc - m.center[0];
  const cy = y0 + dy * tc - m.center[1];
  const cz = z0 + dz * tc - m.center[2];
  const maxScale = Math.max(m.scale[0], m.scale[1], m.scale[2]);
  const minScale = Math.max(0.1, Math.min(m.scale[0], m.scale[1], m.scale[2]));
  const boundR = m.radius * maxScale * 2.25 + hitEps + 0.05;
  if (cx * cx + cy * cy + cz * cz > boundR * boundR) return false;

  worldPointToMouthLocal3D(m, x0, y0, z0, _localStart3D);
  worldPointToMouthLocal3D(m, x1, y1, z1, _localEnd3D);
  const l0x = _localStart3D[0];
  const l0y = _localStart3D[1];
  const l0z = _localStart3D[2];
  const ldx = _localEnd3D[0] - l0x;
  const ldy = _localEnd3D[1] - l0y;
  const ldz = _localEnd3D[2] - l0z;
  const segLen = Math.sqrt(segLenSq);

  const lipSafe = 0.65 / Math.max(1, maxScale / minScale);
  const minStepDist = Math.max(m.effectiveR * 0.08, 0.003);

  let prevT = 0;
  let prevGap = wormholeSdf(m.shape, l0x, l0y, l0z, m.radius, m.scale);
  let t = 0;
  let found = false;
  let hitGap = prevGap;

  for (let iter = 0; iter < 64; iter++) {
    const stepDist = Math.max((prevGap - hitEps) * lipSafe, minStepDist);
    const nextT = Math.min(1, t + Math.min(0.25, stepDist / segLen));
    const px = l0x + ldx * nextT;
    const py = l0y + ldy * nextT;
    const pz = l0z + ldz * nextT;
    const gap = wormholeSdf(m.shape, px, py, pz, m.radius, m.scale);

    if (gap < hitEps) {
      let lo = prevT;
      let hi = nextT;
      let bestGap = gap;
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
            bestGap = mg;
          } else {
            lo = mid;
          }
        }
      }
      t = hi;
      hitGap = bestGap;
      found = true;
      break;
    }

    if (nextT >= 1) break;
    prevT = nextT;
    prevGap = gap;
    t = nextT;
  }

  if (!found) return false;

  const lpx = l0x + ldx * t;
  const lpy = l0y + ldy * t;
  const lpz = l0z + ldz * t;
  wormholeNormalInto(m.shape, lpx, lpy, lpz, m.radius, m.scale, _normalScratch);

  _sweepHit3D.t = t;
  _sweepHit3D.gap = hitGap;
  _sweepHit3D.lpx = lpx;
  _sweepHit3D.lpy = lpy;
  _sweepHit3D.lpz = lpz;
  _sweepHit3D.lnx = _normalScratch[0];
  _sweepHit3D.lny = _normalScratch[1];
  _sweepHit3D.lnz = _normalScratch[2];
  return true;
}

function transportParticleThroughMouth3D(
  p: WormholeParticle3D,
  hitMouth: CompiledMouth3D,
  destMouth: CompiledMouth3D,
  hitLpx: number,
  hitLpy: number,
  hitLpz: number,
  hitLnx: number,
  hitLny: number,
  hitLnz: number,
  hitEpsBest: number,
  maxTrail: number
): void {
  const speed = Math.hypot(p.velocity[0], p.velocity[1], p.velocity[2]);
  const localVel = quatRotateInvVec3(hitMouth.quat, p.velocity);
  const inDir =
    speed > 1e-6
      ? ([localVel[0] / speed, localVel[1] / speed, localVel[2] / speed] as const)
      : ([-hitLnx, -hitLny, -hitLnz] as const);

  const exitLocalDir = glueDirectionThroughThroat(
    inDir[0],
    inDir[1],
    inDir[2],
    hitLnx,
    hitLny,
    hitLnz,
    hitMouth.shape,
    hitLpx,
    hitLpy,
    hitLpz
  );

  const exitLocalN: [number, number, number] = [hitLnx, hitLny, -hitLnz];
  const cosOut = Math.max(
    0,
    Math.min(
      1,
      exitLocalDir[0] * exitLocalN[0] +
        exitLocalDir[1] * exitLocalN[1] +
        exitLocalDir[2] * exitLocalN[2]
    )
  );
  const pushAlongDir = Math.max(hitMouth.effectiveR * (0.14 - 0.06 * cosOut), p.radius * 0.55);

  const gluedHit = glueMouthLocal(
    hitMouth.shape,
    hitLpx,
    hitLpy,
    hitLpz,
    inDir[0],
    inDir[1],
    inDir[2],
    hitLnx,
    hitLny,
    hitLnz
  );
  let elx = gluedHit.exitX + exitLocalDir[0] * pushAlongDir;
  let ely = gluedHit.exitY + exitLocalDir[1] * pushAlongDir;
  let elz = gluedHit.exitZ + exitLocalDir[2] * pushAlongDir;

  const left = wormholeSdf(
    hitMouth.shape,
    elx,
    ely,
    elz,
    hitMouth.radius,
    hitMouth.scale
  );
  const minOut = Math.max(hitEpsBest, p.radius * 0.65);
  if (left < minOut) {
    wormholeNormalInto(
      hitMouth.shape,
      elx,
      ely,
      elz,
      hitMouth.radius,
      hitMouth.scale,
      _normalScratch
    );
    const extra = minOut - left + 0.04;
    elx += _normalScratch[0] * extra;
    ely += _normalScratch[1] * extra;
    elz += _normalScratch[2] * extra;
  }

  const worldExitOff = quatRotateVec3(destMouth.quat, [elx, ely, elz]);
  p.position[0] = destMouth.center[0] + worldExitOff[0];
  p.position[1] = destMouth.center[1] + worldExitOff[1];
  p.position[2] = destMouth.center[2] + worldExitOff[2];

  const worldExitDir = quatRotateVec3(destMouth.quat, exitLocalDir);
  const exitSpeed = Math.max(speed, 0.45);
  p.velocity[0] = worldExitDir[0] * exitSpeed;
  p.velocity[1] = worldExitDir[1] * exitSpeed;
  p.velocity[2] = worldExitDir[2] * exitSpeed;

  // Transport rolling ball orientation continuously across the SO(3) throat transition
  const hitQInv: Quat4 = [
    -hitMouth.quat[0],
    -hitMouth.quat[1],
    -hitMouth.quat[2],
    hitMouth.quat[3],
  ];
  const tQ = throatTransitionQuaternion(hitLnx, hitLny, hitLnz);
  const transportQ = quatMultiply(destMouth.quat, quatMultiply(tQ, hitQInv));
  p.quaternion = normalizeQuaternion(quatMultiply(transportQ, p.quaternion));

  p.universeIdx = hitMouth.destUniverseIdx;
  p.crossings += 1;
  p.lastExitedMouthIdx = hitMouth.destMouthIdx;
  p.exitGuardSteps = 6;

  // Record immediate exit point so trail breaks cleanly across portals
  p.trail.push({
    x: p.position[0],
    y: p.position[1],
    z: p.position[2],
    universeIdx: p.universeIdx,
  });
  if (p.trail.length > maxTrail) {
    p.trail.splice(0, p.trail.length - maxTrail);
  }
}

/**
 * Advances all 3D rolling particles in place through oriented SDF gravitational/shear/repeller
 * fields, true SO(3) wormhole throat crossings, elastic same-universe ball collisions, and
 * rolling quaternion spin integration.
 */
export function stepWormholeParticles3D(
  particles: WormholeParticle3D[],
  graph: MultiverseGraph,
  params: WormholeParticle3DStepParams
): void {
  if (particles.length === 0 || graph.universes.length === 0) return;

  const totalDt = Math.min(Math.max(params.dtSeconds, 0), 0.05) * Math.max(params.speedScale, 0);
  if (totalDt <= 1e-6) return;

  const subSteps = Math.max(4, Math.min(16, Math.ceil(4 * Math.max(params.speedScale, 1))));
  const dt = totalDt / subSteps;
  const dampFactor = Math.exp(-Math.max(params.damping, 0) * dt);
  const maxTrail = params.maxTrailLength ?? DEFAULT_EXPLORER_TRAIL_LENGTH;
  const maxExtent = params.maxExtent ?? 120;
  const maxAge = params.maxAge ?? 120;

  const { mouths, mouthsByUniverse } = compileMultiverseMouths3D(graph);

  for (let step = 0; step < subSteps; step++) {
    // 1. Force evaluation, integration, rolling spin, and throat traversal
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const safeU = Math.max(0, Math.min(mouthsByUniverse.length - 1, p.universeIdx));
      const localMouths = mouthsByUniverse[safeU];

      let ax = 0;
      let ay = 0;
      let az = 0;
      let hitMouth: CompiledMouth3D | null = null;
      let hitGap = Infinity;
      let hitLpx = 0;
      let hitLpy = 0;
      let hitLpz = 0;
      let hitLnx = 0;
      let hitLny = 0;
      let hitLnz = 1;
      let hitEpsBest = 0.02;

      for (let mIdx = 0; mIdx < localMouths.length; mIdx++) {
        const m = localMouths[mIdx];
        evalMouth3DInto(m, p.position[0], p.position[1], p.position[2]);
        ax += _mouthEval.ax;
        ay += _mouthEval.ay;
        az += _mouthEval.az;

        const hitEps = Math.max(m.effectiveR * 0.03, p.radius * 0.35);
        const guarded = m.idx === p.lastExitedMouthIdx && p.exitGuardSteps > 0;
        if (!guarded && _mouthEval.gap < hitEps && _mouthEval.gap < hitGap) {
          const localVel = quatRotateInvVec3(m.quat, p.velocity);
          const vDotN =
            localVel[0] * _mouthEval.lnx +
            localVel[1] * _mouthEval.lny +
            localVel[2] * _mouthEval.lnz;
          const speedSq =
            p.velocity[0] * p.velocity[0] +
            p.velocity[1] * p.velocity[1] +
            p.velocity[2] * p.velocity[2];
          // Allow crossing if moving inward or already deeply inside throat
          if (vDotN < 0.25 * Math.sqrt(speedSq) + 0.1 || _mouthEval.gap < 0) {
            hitGap = _mouthEval.gap;
            hitMouth = m;
            hitLpx = _mouthEval.lpx;
            hitLpy = _mouthEval.lpy;
            hitLpz = _mouthEval.lpz;
            hitLnx = _mouthEval.lnx;
            hitLny = _mouthEval.lny;
            hitLnz = _mouthEval.lnz;
            hitEpsBest = hitEps;
          }
        }
      }

      if (hitMouth) {
        const destMouth = mouths[hitMouth.destMouthIdx];
        if (destMouth) {
          transportParticleThroughMouth3D(
            p,
            hitMouth,
            destMouth,
            hitLpx,
            hitLpy,
            hitLpz,
            hitLnx,
            hitLny,
            hitLnz,
            hitEpsBest,
            maxTrail
          );
          continue;
        }
      }

      if (p.exitGuardSteps > 0) p.exitGuardSteps -= 1;

      // Softly bound extreme core accelerations for unconditional numerical stability
      const aMag = Math.hypot(ax, ay, az);
      if (aMag > 1e-6) {
        const aScale = 1.0 / (1.0 + aMag / MAX_ACCEL_MAG);
        ax *= aScale;
        ay *= aScale;
        az *= aScale;
      }

      // Semi-implicit Euler + exponential damping
      p.velocity[0] = (p.velocity[0] + ax * dt) * dampFactor;
      p.velocity[1] = (p.velocity[1] + ay * dt) * dampFactor;
      p.velocity[2] = (p.velocity[2] + az * dt) * dampFactor;

      const speed = Math.hypot(p.velocity[0], p.velocity[1], p.velocity[2]);
      if (speed > MAX_SPEED) {
        const s = MAX_SPEED / speed;
        p.velocity[0] *= s;
        p.velocity[1] *= s;
        p.velocity[2] *= s;
      }

      const prevX = p.position[0];
      const prevY = p.position[1];
      const prevZ = p.position[2];
      const nextX = prevX + p.velocity[0] * dt;
      const nextY = prevY + p.velocity[1] * dt;
      const nextZ = prevZ + p.velocity[2] * dt;

      // Swept-segment crossing test so fast particles cannot tunnel past small mouths
      let sweptMouth: CompiledMouth3D | null = null;
      let bestT = Infinity;
      let sweptLpx = 0;
      let sweptLpy = 0;
      let sweptLpz = 0;
      let sweptLnx = 0;
      let sweptLny = 0;
      let sweptLnz = 1;
      let sweptEpsBest = 0.02;
      const postSpeed = Math.hypot(p.velocity[0], p.velocity[1], p.velocity[2]);

      for (let mIdx = 0; mIdx < localMouths.length; mIdx++) {
        const m = localMouths[mIdx];
        const guarded = m.idx === p.lastExitedMouthIdx && p.exitGuardSteps > 0;
        if (guarded) continue;
        const hitEps = Math.max(m.effectiveR * 0.03, p.radius * 0.35);
        if (sweepSegmentAgainstMouth3D(m, prevX, prevY, prevZ, nextX, nextY, nextZ, hitEps)) {
          if (_sweepHit3D.t < bestT) {
            const localVel = quatRotateInvVec3(m.quat, p.velocity);
            const vDotN =
              localVel[0] * _sweepHit3D.lnx +
              localVel[1] * _sweepHit3D.lny +
              localVel[2] * _sweepHit3D.lnz;
            if (vDotN < 0.25 * postSpeed + 0.1 || _sweepHit3D.gap < 0) {
              bestT = _sweepHit3D.t;
              sweptMouth = m;
              sweptLpx = _sweepHit3D.lpx;
              sweptLpy = _sweepHit3D.lpy;
              sweptLpz = _sweepHit3D.lpz;
              sweptLnx = _sweepHit3D.lnx;
              sweptLny = _sweepHit3D.lny;
              sweptLnz = _sweepHit3D.lnz;
              sweptEpsBest = hitEps;
            }
          }
        }
      }

      if (sweptMouth) {
        const destMouth = mouths[sweptMouth.destMouthIdx];
        if (destMouth) {
          p.age += dt;
          transportParticleThroughMouth3D(
            p,
            sweptMouth,
            destMouth,
            sweptLpx,
            sweptLpy,
            sweptLpz,
            sweptLnx,
            sweptLny,
            sweptLnz,
            sweptEpsBest,
            maxTrail
          );
          continue;
        }
      }

      p.position[0] = nextX;
      p.position[1] = nextY;
      p.position[2] = nextZ;
      p.age += dt;

      // Integrate physical rolling spin: axis = upRef x velocity, angular speed = |v| / r
      if (speed > 1e-4) {
        const vx = p.velocity[0];
        const vy = p.velocity[1];
        const vz = p.velocity[2];
        // Blend world-up with local acceleration normal so vertical plunges still roll naturally
        let ux = 0;
        let uy = 1;
        let uz = 0;
        if (Math.abs(vy) > speed * 0.92) {
          ux = 1;
          uy = 0;
          uz = 0;
        }
        const rx = uy * vz - uz * vy;
        const ry = uz * vx - ux * vz;
        const rz = ux * vy - uy * vx;
        const rollAngle = (speed * dt) / Math.max(p.radius, 0.05);
        const dq = quatFromAxisAngle(rx, ry, rz, rollAngle);
        p.quaternion = normalizeQuaternion(quatMultiply(dq, p.quaternion));
      }
    }

    // 2. Elastic sphere-sphere collisions for particles in the same universe
    for (let i = 0; i < particles.length; i++) {
      const a = particles[i];
      for (let j = i + 1; j < particles.length; j++) {
        const b = particles[j];
        if (a.universeIdx !== b.universeIdx) continue;
        const dx = b.position[0] - a.position[0];
        const dy = b.position[1] - a.position[1];
        const dz = b.position[2] - a.position[2];
        const minDist = a.radius + b.radius;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq >= minDist * minDist || distSq < 1e-10) continue;

        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;
        const nz = dz / dist;

        // Positional separation
        const overlap = (minDist - dist) * 0.5;
        a.position[0] -= nx * overlap;
        a.position[1] -= ny * overlap;
        a.position[2] -= nz * overlap;
        b.position[0] += nx * overlap;
        b.position[1] += ny * overlap;
        b.position[2] += nz * overlap;

        // Elastic velocity impulse (restitution = 0.88)
        const rvx = b.velocity[0] - a.velocity[0];
        const rvy = b.velocity[1] - a.velocity[1];
        const rvz = b.velocity[2] - a.velocity[2];
        const velAlongN = rvx * nx + rvy * ny + rvz * nz;
        if (velAlongN < 0) {
          const impulse = -0.94 * velAlongN;
          a.velocity[0] -= impulse * nx;
          a.velocity[1] -= impulse * ny;
          a.velocity[2] -= impulse * nz;
          b.velocity[0] += impulse * nx;
          b.velocity[1] += impulse * ny;
          b.velocity[2] += impulse * nz;
        }
      }
    }
  }

  // 3. Cull escaped/expired particles and append trail samples
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    const farDist = Math.hypot(p.position[0], p.position[1], p.position[2]);
    if (
      !Number.isFinite(farDist) ||
      farDist > maxExtent ||
      p.age > maxAge
    ) {
      particles.splice(i, 1);
      continue;
    }

    const last = p.trail[p.trail.length - 1];
    const movedSq = last
      ? (p.position[0] - last.x) ** 2 +
        (p.position[1] - last.y) ** 2 +
        (p.position[2] - last.z) ** 2
      : Infinity;
    const uChanged = !last || last.universeIdx !== p.universeIdx;
    if (uChanged || movedSq >= 0.004) {
      p.trail.push({
        x: p.position[0],
        y: p.position[1],
        z: p.position[2],
        universeIdx: p.universeIdx,
      });
      if (p.trail.length > maxTrail) {
        p.trail.splice(0, p.trail.length - maxTrail);
      }
    }
  }
}

/**
 * Packs active 3D rolling particles sorted by universe index into a fixed-size RGBA32F
 * DataTexture buffer plus per-universe ranges and tight bounding spheres for O(1) GPU
 * early-reject per Verlet ray segment.
 */
export function packWormholeParticlesToFloatBuffers(
  particles: readonly WormholeParticle3D[],
  reuse?: {
    data?: Float32Array;
    universeRanges?: Float32Array;
    universeBounds?: Float32Array;
  }
): PackedExplorerParticles {
  const width = PARTICLE_TEXELS_PER_ROW;
  const height = MAX_EXPLORER_PARTICLES;
  const neededFloats = width * height * 4;
  const data =
    reuse?.data && reuse.data.length === neededFloats
      ? reuse.data
      : new Float32Array(neededFloats);
  const universeRanges =
    reuse?.universeRanges && reuse.universeRanges.length === MAX_PARTICLE_UNIVERSE_BUCKETS * 2
      ? reuse.universeRanges
      : new Float32Array(MAX_PARTICLE_UNIVERSE_BUCKETS * 2);
  const universeBounds =
    reuse?.universeBounds && reuse.universeBounds.length === MAX_PARTICLE_UNIVERSE_BUCKETS * 4
      ? reuse.universeBounds
      : new Float32Array(MAX_PARTICLE_UNIVERSE_BUCKETS * 4);

  universeRanges.fill(0);
  universeBounds.fill(0);

  const count = Math.min(particles.length, MAX_EXPLORER_PARTICLES);
  if (count === 0) {
    return { data, width, height, count: 0, universeRanges, universeBounds };
  }

  // Bucket particles by universe index (0..MAX_PARTICLE_UNIVERSE_BUCKETS - 1)
  const buckets: WormholeParticle3D[][] = Array.from(
    { length: MAX_PARTICLE_UNIVERSE_BUCKETS },
    () => []
  );
  for (let i = 0; i < count; i++) {
    const p = particles[i];
    const u = Math.max(0, Math.min(MAX_PARTICLE_UNIVERSE_BUCKETS - 1, Math.floor(p.universeIdx)));
    buckets[u].push(p);
  }

  let row = 0;
  for (let u = 0; u < MAX_PARTICLE_UNIVERSE_BUCKETS; u++) {
    const list = buckets[u];
    const n = list.length;
    if (n === 0) continue;

    universeRanges[u * 2] = row;
    universeRanges[u * 2 + 1] = n;

    // Compute centroid + bounding sphere radius (including particle radii)
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let k = 0; k < n; k++) {
      cx += list[k].position[0];
      cy += list[k].position[1];
      cz += list[k].position[2];
    }
    cx /= n;
    cy /= n;
    cz /= n;

    let maxR = 0;
    for (let k = 0; k < n; k++) {
      const p = list[k];
      const d = Math.hypot(p.position[0] - cx, p.position[1] - cy, p.position[2] - cz) + p.radius;
      if (d > maxR) maxR = d;

      const base = row * width * 4;
      // Texel 0: (posX, posY, posZ, radius)
      data[base + 0] = p.position[0];
      data[base + 1] = p.position[1];
      data[base + 2] = p.position[2];
      data[base + 3] = p.radius;
      // Texel 1: (quatX, quatY, quatZ, quatW)
      data[base + 4] = p.quaternion[0];
      data[base + 5] = p.quaternion[1];
      data[base + 6] = p.quaternion[2];
      data[base + 7] = p.quaternion[3];
      // Texel 2: (universeIdx, colorIndex, speedNorm, crossings)
      const speed = Math.hypot(p.velocity[0], p.velocity[1], p.velocity[2]);
      data[base + 8] = u;
      data[base + 9] = p.colorIndex;
      data[base + 10] = Math.min(1, speed / 10.0);
      data[base + 11] = p.crossings;
      row += 1;
    }

    universeBounds[u * 4 + 0] = cx;
    universeBounds[u * 4 + 1] = cy;
    universeBounds[u * 4 + 2] = cz;
    universeBounds[u * 4 + 3] = maxR + 0.04;
  }

  return { data, width, height, count: row, universeRanges, universeBounds };
}
