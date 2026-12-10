import {
  wormholeNormal,
  wormholeSdf,
  type WormholeShapeId,
} from './wormholeSdf.ts';
import {
  normalizeQuaternion,
  quatRotateInvVec3,
  quatRotateVec3,
  type MouthFieldType,
  type MultiverseGraph,
} from './wormholeMultiverse.ts';

export type CatastropheInteractionMode = 'pan' | 'fire' | 'brush' | 'probe';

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

export interface EvaluatedMouthSample {
  mouth: CompiledMouth;
  gap: number;
  outwardN: [number, number, number];
  localPos: [number, number, number];
  accel: [number, number, number];
}

/**
 * CPU mirror of WORMHOLE_FRAGMENT_SHADER's evalMouthField + evalMouthAccel.
 * Evaluates a single mouth's oriented SDF gap, outward normal, and 3D distortion
 * acceleration (Attractor = 0, Cusp / Fold Shear = 1, Repeller = 2).
 */
function evalCompiledMouth(
  m: CompiledMouth,
  x: number,
  y: number,
  z: number = 0
): EvaluatedMouthSample {
  const wx = x - m.center[0];
  const wy = y - m.center[1];
  const wz = z - m.center[2];
  const localPos = quatRotateInvVec3(m.quat, [wx, wy, wz]);
  const gap = wormholeSdf(m.shape, localPos[0], localPos[1], localPos[2], m.radius, m.scale);
  const localN = wormholeNormal(
    m.shape,
    localPos[0],
    localPos[1],
    localPos[2],
    m.radius,
    m.scale
  );
  const outwardN = quatRotateVec3(m.quat, localN);

  let accel: [number, number, number];
  if (m.fieldType === 1) {
    // Cusp / Fold Shear — exact mirror of GLSL evalMouthAccel(fieldType == 1)
    const sx = Math.max(m.radius * m.scale[0], 0.05);
    const sy = Math.max(m.radius * m.scale[1], 0.05);
    const sz = Math.max(m.radius * m.scale[2], 0.05);
    const lpx = localPos[0] / sx;
    const lpy = localPos[1] / sy;
    const lpz = localPos[2] / sz;
    const r2 = lpx * lpx + lpy * lpy + lpz * lpz;
    const env = Math.exp(-0.36 * r2);
    const sdfMod = 1.0 / (1.0 + Math.max(gap, 0) / Math.max(m.effectiveR * 1.75, 0.1));

    let lsx = -(lpx * lpx * lpx + 1.35 * lpy * lpx) + 0.65 * lpy;
    let lsy = -0.55 * lpx * lpx + 0.25 * lpx * lpy;
    const shearLen = Math.hypot(lsx, lsy);
    const dampPoly = 1.0 / (1.0 + 0.12 * shearLen);
    lsx *= dampPoly;
    lsy *= dampPoly;

    const worldShear = quatRotateVec3(m.quat, [lsx, lsy, 0]);
    const strength =
      0.32 *
      m.gravityRatio *
      LIGHT_SPEED_SQ *
      FIELD_FORCE_GAIN *
      CUSP_FORCE_MULTIPLIER /
      Math.max(m.radius, 0.1);
    const factor = strength * env * sdfMod;
    accel = [worldShear[0] * factor, worldShear[1] * factor, worldShear[2] * factor];
  } else {
    const shell = m.effectiveR * 0.1;
    const gravityScale = m.radius * LIGHT_SPEED_SQ * FIELD_FORCE_GAIN;
    // Softly regularize interior of attractors so settled particles rest at center without NaN
    const safeGap = Math.max(gap, 0);
    const denom = safeGap + m.radius * m.gravityRatio;
    const safe = Math.max(denom, shell);
    const amount = m.gravityRatio / safe;
    let accelMag = gravityScale * amount * amount;

    if (m.fieldType === 2) {
      accel = [outwardN[0] * accelMag, outwardN[1] * accelMag, outwardN[2] * accelMag];
    } else {
      // Smoothly taper radial pull near the exact center of an attractor basin
      const distToCenter = Math.hypot(wx, wy, wz);
      const centerTaper = Math.min(1.0, distToCenter / Math.max(m.effectiveR * 0.35, 0.08));
      accelMag *= centerTaper;
      accel = [-outwardN[0] * accelMag, -outwardN[1] * accelMag, -outwardN[2] * accelMag];
    }
  }

  return { mouth: m, gap, outwardN, localPos, accel };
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
  let nearestOutwardN: [number, number, number] = [0, 0, 1];

  for (let i = 0; i < mouths.length; i++) {
    const m = mouths[i];
    const sample = evalCompiledMouth(m, x, y, 0);
    ax += sample.accel[0];
    ay += sample.accel[1];
    if (sample.gap < nearestGap) {
      nearestGap = sample.gap;
      nearestMouth = m;
      nearestOutwardN = sample.outwardN;
    }
  }

  // Softly bound extreme corner/core accelerations for unconditional numerical stability
  const mag = Math.hypot(ax, ay);
  if (mag > 1e-6) {
    const scale = 1.0 / (1.0 + mag / MAX_ACCEL_MAG);
    ax *= scale;
    ay *= scale;
  }

  return { ax, ay, nearestMouth, nearestGap, nearestOutwardN };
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

  const subSteps = 3;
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

      let ax = 0;
      let ay = 0;
      let hitMouth: CompiledMouth | null = null;
      let hitGap = Infinity;
      let stillInsideTrackedMouth = false;

      for (const m of mouths) {
        const sample = evalCompiledMouth(m, p.x, p.y, 0);
        ax += sample.accel[0];
        ay += sample.accel[1];

        const hitEps = Math.max(m.effectiveR * 0.03, 0.015);
        if (p.insideMouthKey === m.wormholeId && sample.gap < hitEps * 3.5) {
          stillInsideTrackedMouth = true;
        }
        if (sample.gap < hitEps && sample.gap < hitGap) {
          hitGap = sample.gap;
          hitMouth = m;
        }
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

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.age += dt;

      // Trigger phase-regime transition when crossing an SDF throat from outside
      if (hitMouth && p.insideMouthKey !== hitMouth.wormholeId) {
        p.universeIdx = hitMouth.destUniverseIdx;
        p.crossings += 1;
        p.insideMouthKey = hitMouth.wormholeId;
        p.lastCrossAge = p.age;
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
