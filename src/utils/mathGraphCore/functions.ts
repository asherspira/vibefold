/**
 * Pure TypeScript aliases, constants, math helpers, and shader-style functions
 * registered on the private mathjs instance used by `mathGraphCore`.
 *
 * Intentionally imports ONLY `mathjs` — zero React, DOM, Canvas, or app imports.
 */

import { combinations, erf, gamma, lgamma } from 'mathjs';

export const EULER_MASCHERONI = 0.5772156649015329;

export const GRAPH_CONSTANTS: Readonly<Record<string, number>> = {
  euler: EULER_MASCHERONI,
};

// TODO / future idea: digamma, trigamma and polygamma(n, x)
// (psi functions; Nivalis gets them from Boost). Could be added later via
// @stdlib/math-base-special-digamma / -trigamma / -polygamma, or in pure TS.
// Out of scope for Phase 3.

const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function expectArgs(name: string, args: unknown[], count: number): void {
  if (args.length !== count) {
    throw new Error(`${name} expects ${count} ${count === 1 ? 'argument' : 'arguments'}`);
  }
}

function expectArgsRange(name: string, args: unknown[], min: number, max: number): void {
  if (args.length < min || args.length > max) {
    throw new Error(`${name} expects ${min} to ${max} arguments`);
  }
}

function asReal(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v && typeof v === 'object' && 're' in v) {
    const re = (v as { re: unknown }).re;
    const im = 'im' in v ? (v as { im: unknown }).im : 0;
    if (typeof re === 'number' && typeof im === 'number' && Math.abs(im) <= 1e-9) {
      return re;
    }
  }
  return NaN;
}

function toLogicBit(v: unknown): number {
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = asReal(v);
  if (Number.isNaN(n)) return NaN;
  return n !== 0 ? 1 : 0;
}

function isNonPositiveInteger(x: number): boolean {
  return x <= 0 && Math.abs(x - Math.round(x)) <= 1e-12;
}

function isNonNegativeInteger(x: number): boolean {
  return Number.isFinite(x) && x >= 0 && Math.abs(x - Math.round(x)) <= 1e-12;
}

/**
 * Computes ln(|Gamma(x)|) and sign(Gamma(x)) stably for all real x except
 * non-positive integer poles (where null is returned).
 * Uses mathjs lgamma on x > 0 and Euler's reflection formula on x < 0, since
 * mathjs lgamma returns NaN for negative arguments.
 */
function logAbsGammaAndSign(x: number): { logAbs: number; sign: number } | null {
  if (!Number.isFinite(x) || isNonPositiveInteger(x)) return null;
  if (x > 0) {
    const lg = Number(lgamma(x));
    if (!Number.isFinite(lg)) return null;
    return { logAbs: lg, sign: 1 };
  }
  const s = Math.sin(Math.PI * x);
  if (Math.abs(s) <= 1e-15) return null;
  const lg1mx = Number(lgamma(1 - x));
  if (!Number.isFinite(lg1mx)) return null;
  return {
    logAbs: Math.log(Math.PI / Math.abs(s)) - lg1mx,
    sign: s > 0 ? 1 : -1,
  };
}

function realGamma(x: number): number {
  if (!Number.isFinite(x) || isNonPositiveInteger(x)) return NaN;
  const g = Number(gamma(x));
  return Number.isFinite(g) ? g : NaN;
}

function betaImpl(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  const ga = logAbsGammaAndSign(a);
  const gb = logAbsGammaAndSign(b);
  if (!ga || !gb) return NaN;
  const gab = logAbsGammaAndSign(a + b);
  if (!gab) return NaN;
  const sign = ga.sign * gb.sign * gab.sign;
  return sign * Math.exp(ga.logAbs + gb.logAbs - gab.logAbs);
}

function factImpl(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  return realGamma(x + 1);
}

function chooseImpl(n: number, k: number): number {
  if (!Number.isFinite(n) || !Number.isFinite(k)) return NaN;
  if (isNonNegativeInteger(n) && isNonNegativeInteger(k)) {
    const ni = Math.round(n);
    const ki = Math.round(k);
    if (ki > ni) return 0;
    return Number(combinations(ni, ki));
  }
  const gn = logAbsGammaAndSign(n + 1);
  if (!gn) return NaN;
  const gk = logAbsGammaAndSign(k + 1);
  const gnk = logAbsGammaAndSign(n - k + 1);
  if (!gk || !gnk) return NaN;
  const sign = gn.sign * gk.sign * gnk.sign;
  return sign * Math.exp(gn.logAbs - gk.logAbs - gnk.logAbs);
}

function fafactImpl(n: number, k: number): number {
  if (!Number.isFinite(n) || !Number.isFinite(k)) return NaN;
  if (isNonNegativeInteger(k) && k <= 64) {
    const ki = Math.round(k);
    let acc = 1;
    for (let j = 0; j < ki; j++) {
      acc *= n - j;
    }
    return acc;
  }
  const gn = logAbsGammaAndSign(n + 1);
  if (!gn) return NaN;
  const gnk = logAbsGammaAndSign(n - k + 1);
  if (!gnk) return NaN;
  return gn.sign * gnk.sign * Math.exp(gn.logAbs - gnk.logAbs);
}

function rifactImpl(n: number, k: number): number {
  if (!Number.isFinite(n) || !Number.isFinite(k)) return NaN;
  if (isNonNegativeInteger(k) && k <= 64) {
    const ki = Math.round(k);
    let acc = 1;
    for (let j = 0; j < ki; j++) {
      acc *= n + j;
    }
    return acc;
  }
  const gnk = logAbsGammaAndSign(n + k);
  if (!gnk) return NaN;
  const gn = logAbsGammaAndSign(n);
  if (!gn) return NaN;
  return gnk.sign * gn.sign * Math.exp(gnk.logAbs - gn.logAbs);
}

/** razorgrid `fieldHash`: floored integer hash mapped into [0, 1). */
function fieldHash(a = 0, b = 0): number {
  let n =
    (Math.imul(Math.floor(Number(a) || 0), 374761393) +
      Math.imul(Math.floor(Number(b) || 0), 668265263)) |
    0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** razorgrid `fieldQuant`: posterise a unit value into `levels` steps. */
function fieldQuant(value: number, levels = 4): number {
  const count = Math.max(2, Math.round(Number(levels) || 4));
  const unit = Math.min(Math.max(Number(value) || 0, 0), 1);
  return Math.floor(unit * (1 - 1e-9) * count) / (count - 1);
}

/**
 * Shared Mandelbrot/Julia escape loop matching razorgrid `fieldEscapeIter`,
 * except Catastrophe Lab keeps its own maxIter cap (1–256) and default 12.
 * Checks |z|² < 4 before stepping and returns n / limit, so a first-step
 * escape yields 1/limit rather than 0.
 */
function fieldEscapeIter(
  zr: number,
  zi: number,
  cr: number,
  ci: number,
  maxIter: number
): number {
  const limit = maxIter;
  let real = zr;
  let imag = zi;
  let n = 0;
  while (n < limit && real * real + imag * imag < 4) {
    const nextR = real * real - imag * imag + cr;
    imag = 2 * real * imag + ci;
    real = nextR;
    n += 1;
  }
  return n / limit;
}

/** Plain JS functions/constants registered on the private mathjs instance. */
export const GRAPH_FUNCTIONS: Record<string, unknown> = {
  // Constants
  euler: EULER_MASCHERONI,

  // Community-standard aliases
  ln(...args: unknown[]): number {
    expectArgs('ln', args, 1);
    return Math.log(asReal(args[0]));
  },
  arcsin(...args: unknown[]): number {
    expectArgs('arcsin', args, 1);
    return Math.asin(asReal(args[0]));
  },
  arccos(...args: unknown[]): number {
    expectArgs('arccos', args, 1);
    return Math.acos(asReal(args[0]));
  },
  arctan(...args: unknown[]): number {
    expectArgs('arctan', args, 1);
    return Math.atan(asReal(args[0]));
  },
  arctan2(...args: unknown[]): number {
    expectArgs('arctan2', args, 2);
    return Math.atan2(asReal(args[0]), asReal(args[1]));
  },
  Gamma(...args: unknown[]): number {
    expectArgs('Gamma', args, 1);
    return realGamma(asReal(args[0]));
  },
  sgn(...args: unknown[]): number {
    expectArgs('sgn', args, 1);
    const x = asReal(args[0]);
    return Number.isNaN(x) ? NaN : Math.sign(x);
  },
  exp2(...args: unknown[]): number {
    expectArgs('exp2', args, 1);
    return Math.pow(2, asReal(args[0]));
  },
  fact(...args: unknown[]): number {
    expectArgs('fact', args, 1);
    return factImpl(asReal(args[0]));
  },
  ifact(...args: unknown[]): number {
    expectArgs('ifact', args, 1);
    return factImpl(asReal(args[0]));
  },
  choose(...args: unknown[]): number {
    expectArgs('choose', args, 2);
    return chooseImpl(asReal(args[0]), asReal(args[1]));
  },
  N(...args: unknown[]): number {
    expectArgs('N', args, 1);
    const x = asReal(args[0]);
    return Math.exp(-0.5 * x * x) * INV_SQRT_2PI;
  },
  gausspdf(...args: unknown[]): number {
    expectArgs('gausspdf', args, 1);
    const x = asReal(args[0]);
    return Math.exp(-0.5 * x * x) * INV_SQRT_2PI;
  },
  B(...args: unknown[]): number {
    expectArgs('B', args, 2);
    return betaImpl(asReal(args[0]), asReal(args[1]));
  },
  lg(...args: unknown[]): number {
    expectArgs('lg', args, 1);
    return Math.log10(asReal(args[0]));
  },

  // Tiny helpers
  beta(...args: unknown[]): number {
    expectArgs('beta', args, 2);
    return betaImpl(asReal(args[0]), asReal(args[1]));
  },
  erfc(...args: unknown[]): number {
    expectArgs('erfc', args, 1);
    const x = asReal(args[0]);
    if (Number.isNaN(x)) return NaN;
    return 1 - Number(erf(x));
  },
  sigmoid(...args: unknown[]): number {
    expectArgs('sigmoid', args, 1);
    const x = asReal(args[0]);
    if (Number.isNaN(x)) return NaN;
    if (x < 0) {
      const ex = Math.exp(x);
      return ex / (1 + ex);
    }
    return 1 / (1 + Math.exp(-x));
  },
  softplus(...args: unknown[]): number {
    expectArgs('softplus', args, 1);
    const x = asReal(args[0]);
    if (Number.isNaN(x)) return NaN;
    if (x > 15) return x;
    return Math.log1p(Math.exp(x));
  },
  fafact(...args: unknown[]): number {
    expectArgs('fafact', args, 2);
    return fafactImpl(asReal(args[0]), asReal(args[1]));
  },
  rifact(...args: unknown[]): number {
    expectArgs('rifact', args, 2);
    return rifactImpl(asReal(args[0]), asReal(args[1]));
  },
  and(...args: unknown[]): number {
    expectArgs('and', args, 2);
    const a = toLogicBit(args[0]);
    const b = toLogicBit(args[1]);
    if (Number.isNaN(a) || Number.isNaN(b)) return NaN;
    return a !== 0 && b !== 0 ? 1 : 0;
  },
  or(...args: unknown[]): number {
    expectArgs('or', args, 2);
    const a = toLogicBit(args[0]);
    const b = toLogicBit(args[1]);
    if (Number.isNaN(a) || Number.isNaN(b)) return NaN;
    return a !== 0 || b !== 0 ? 1 : 0;
  },
  xor(...args: unknown[]): number {
    expectArgs('xor', args, 2);
    const a = toLogicBit(args[0]);
    const b = toLogicBit(args[1]);
    if (Number.isNaN(a) || Number.isNaN(b)) return NaN;
    return a !== b ? 1 : 0;
  },
  not(...args: unknown[]): number {
    expectArgs('not', args, 1);
    const a = toLogicBit(args[0]);
    if (Number.isNaN(a)) return NaN;
    return a !== 0 ? 0 : 1;
  },

  // Shader-style functions (GLSL argument order, matching razorgrid)
  clamp(...args: unknown[]): number {
    expectArgs('clamp', args, 3);
    const x = asReal(args[0]);
    const lo = asReal(args[1]);
    const hi = asReal(args[2]);
    return Math.min(Math.max(x, lo), hi);
  },
  saturate(...args: unknown[]): number {
    expectArgs('saturate', args, 1);
    const x = asReal(args[0]);
    return Math.min(Math.max(x, 0), 1);
  },
  lerp(...args: unknown[]): number {
    expectArgs('lerp', args, 3);
    const a = asReal(args[0]);
    const b = asReal(args[1]);
    const t = asReal(args[2]);
    return a + (b - a) * t;
  },
  mix(...args: unknown[]): number {
    expectArgs('mix', args, 3);
    const a = asReal(args[0]);
    const b = asReal(args[1]);
    const t = asReal(args[2]);
    return a + (b - a) * t;
  },
  step(...args: unknown[]): number {
    expectArgs('step', args, 2);
    const edge = asReal(args[0]);
    const x = asReal(args[1]);
    if (Number.isNaN(edge) || Number.isNaN(x)) return NaN;
    return x < edge ? 0 : 1;
  },
  smoothstep(...args: unknown[]): number {
    expectArgs('smoothstep', args, 3);
    const e0 = asReal(args[0]);
    const e1 = asReal(args[1]);
    const x = asReal(args[2]);
    if (Number.isNaN(e0) || Number.isNaN(e1) || Number.isNaN(x)) return NaN;
    if (e0 === e1) return x < e0 ? 0 : 1;
    const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
    return t * t * (3 - 2 * t);
  },
  fract(...args: unknown[]): number {
    expectArgs('fract', args, 1);
    const x = asReal(args[0]);
    return x - Math.floor(x);
  },
  frac(...args: unknown[]): number {
    expectArgs('frac', args, 1);
    const x = asReal(args[0]);
    return x - Math.floor(x);
  },
  inverseLerp(...args: unknown[]): number {
    expectArgs('inverseLerp', args, 3);
    const a = asReal(args[0]);
    const b = asReal(args[1]);
    const x = asReal(args[2]);
    if (Number.isNaN(a) || Number.isNaN(b) || Number.isNaN(x)) return NaN;
    if (a === b) return 0;
    return (x - a) / (b - a);
  },
  remap(...args: unknown[]): number {
    expectArgs('remap', args, 5);
    const x = asReal(args[0]);
    const in0 = asReal(args[1]);
    const in1 = asReal(args[2]);
    const out0 = asReal(args[3]);
    const out1 = asReal(args[4]);
    if (
      Number.isNaN(x) ||
      Number.isNaN(in0) ||
      Number.isNaN(in1) ||
      Number.isNaN(out0) ||
      Number.isNaN(out1)
    ) {
      return NaN;
    }
    const t = in0 === in1 ? 0 : (x - in0) / (in1 - in0);
    return out0 + (out1 - out0) * t;
  },
  pingpong(...args: unknown[]): number {
    expectArgsRange('pingpong', args, 1, 2);
    const x = asReal(args[0]);
    const len = args.length === 2 ? asReal(args[1]) : 1;
    if (Number.isNaN(x) || Number.isNaN(len)) return NaN;
    if (len === 0) return 0;
    const span = Math.abs(len);
    const period = 2 * span;
    const m = x - period * Math.floor(x / period);
    return m <= span ? m : period - m;
  },
  quant(...args: unknown[]): number {
    expectArgsRange('quant', args, 1, 2);
    const x = asReal(args[0]);
    const levels = args.length === 2 ? asReal(args[1]) : 4;
    return fieldQuant(x, levels);
  },
  hash(...args: unknown[]): number {
    expectArgs('hash', args, 1);
    return fieldHash(asReal(args[0]), 0);
  },
  hash2(...args: unknown[]): number {
    expectArgs('hash2', args, 2);
    return fieldHash(asReal(args[0]), asReal(args[1]));
  },
  radians(...args: unknown[]): number {
    expectArgs('radians', args, 1);
    return asReal(args[0]) * DEG_TO_RAD;
  },
  degrees(...args: unknown[]): number {
    expectArgs('degrees', args, 1);
    return asReal(args[0]) * RAD_TO_DEG;
  },
  mandel(...args: unknown[]): number {
    expectArgsRange('mandel', args, 2, 3);
    const cx = asReal(args[0]);
    const cy = asReal(args[1]);
    const rawMax = args.length === 3 ? asReal(args[2]) : 12;
    if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(rawMax)) {
      return NaN;
    }
    const maxIter = Math.max(1, Math.min(256, Math.floor(rawMax)));
    return fieldEscapeIter(0, 0, cx, cy, maxIter);
  },
  julia(...args: unknown[]): number {
    expectArgsRange('julia', args, 2, 5);
    const x = asReal(args[0]);
    const y = asReal(args[1]);
    const cx = args.length >= 3 ? asReal(args[2]) : -0.8;
    const cy = args.length >= 4 ? asReal(args[3]) : 0.156;
    const rawMax = args.length === 5 ? asReal(args[4]) : 12;
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(cx) ||
      !Number.isFinite(cy) ||
      !Number.isFinite(rawMax)
    ) {
      return NaN;
    }
    const maxIter = Math.max(1, Math.min(256, Math.floor(rawMax)));
    return fieldEscapeIter(x, y, cx, cy, maxIter);
  },
};

/** Compile-time argument counts for functions registered on the private mathjs instance. */
export const GRAPH_FUNCTION_ARITY: Readonly<Record<string, { min: number; max: number }>> = {
  ln: { min: 1, max: 1 },
  arcsin: { min: 1, max: 1 },
  arccos: { min: 1, max: 1 },
  arctan: { min: 1, max: 1 },
  arctan2: { min: 2, max: 2 },
  Gamma: { min: 1, max: 1 },
  sgn: { min: 1, max: 1 },
  exp2: { min: 1, max: 1 },
  fact: { min: 1, max: 1 },
  ifact: { min: 1, max: 1 },
  choose: { min: 2, max: 2 },
  N: { min: 1, max: 1 },
  gausspdf: { min: 1, max: 1 },
  B: { min: 2, max: 2 },
  lg: { min: 1, max: 1 },
  beta: { min: 2, max: 2 },
  erfc: { min: 1, max: 1 },
  sigmoid: { min: 1, max: 1 },
  softplus: { min: 1, max: 1 },
  fafact: { min: 2, max: 2 },
  rifact: { min: 2, max: 2 },
  and: { min: 2, max: 2 },
  or: { min: 2, max: 2 },
  xor: { min: 2, max: 2 },
  not: { min: 1, max: 1 },
  clamp: { min: 3, max: 3 },
  saturate: { min: 1, max: 1 },
  lerp: { min: 3, max: 3 },
  mix: { min: 3, max: 3 },
  step: { min: 2, max: 2 },
  smoothstep: { min: 3, max: 3 },
  fract: { min: 1, max: 1 },
  frac: { min: 1, max: 1 },
  inverseLerp: { min: 3, max: 3 },
  remap: { min: 5, max: 5 },
  pingpong: { min: 1, max: 2 },
  quant: { min: 1, max: 2 },
  hash: { min: 1, max: 1 },
  hash2: { min: 2, max: 2 },
  radians: { min: 1, max: 1 },
  degrees: { min: 1, max: 1 },
  mandel: { min: 2, max: 3 },
  julia: { min: 2, max: 5 },
};
