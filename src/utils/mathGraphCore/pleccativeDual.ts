/**
 * Pure Pleccative Cube-Root Dual Algebra (`u³ + 1 = ε`, `ε² = 0`) module.
 *
 * Works in the 6-dimensional associative commutative ring
 *   R = ℝ[u] / ((u³ + 1)²) ≅ ℝ[δ]/(δ²) × ℂ[η]/(η²)
 * where:
 *   - Real dual branch (around u = -1):        u = -(1 - δ/3) = -1 + δ/3
 *   - Complex dual branch (around ρ+ = e^{iπ/3}): u = ρ+ (1 - η/3)
 *
 * Intentionally has ZERO React, DOM, Canvas, or app imports.
 */

export const SQRT3 = Math.sqrt(3);
export const SQRT3_2 = SQRT3 * 0.5;

/** Element z + w·η of the 4D complex dual ring ℂ[η]/(η²), where z = zr + i·zi, w = wr + i·wi. */
export interface ComplexDual {
  readonly zr: number;
  readonly zi: number;
  readonly wr: number;
  readonly wi: number;
}

/**
 * Element (a + b·δ, z + w·η) of the full 6D ring R = ℝ[u]/((u³ + 1)²)
 * stored in Chinese Remainder Theorem (CRT) form ℝ[δ]/(δ²) × ℂ[η]/(η²).
 * The 4D complex branch simply has a = 0, b = 0.
 */
export interface PleccativeDual {
  readonly a: number;
  readonly b: number;
  readonly c: ComplexDual;
}

export type PleccativeBasis6 = [number, number, number, number, number, number];

export interface PleccativeRoot {
  readonly index: number;
  readonly angleDeg: number;
  readonly angleRad: number;
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly cubeRootOf: 1 | -1;
}

export interface PleccativeViewConfig {
  readonly enabled: boolean;
  readonly dualScale: number;
  readonly showStar: boolean;
  readonly showLattice: boolean;
}

export const DEFAULT_PLECCATIVE_VIEW: PleccativeViewConfig = {
  enabled: false,
  dualScale: 1,
  showStar: true,
  showLattice: true,
};

/**
 * The six 6th roots of unity on the unit circle at multiples of 60°.
 * - cubeRootOf ===  1 at 0°, 120°, 240° (the three isometric cube axes: 1, ω, ω²)
 * - cubeRootOf === -1 at 60°, 180°, 300° (the three roots of u³ = -1: ρ+, −1, ρ−)
 */
export const PLECCATIVE_ROOTS: readonly PleccativeRoot[] = [
  {
    index: 0,
    angleDeg: 0,
    angleRad: 0,
    x: 1,
    y: 0,
    label: '1',
    cubeRootOf: 1,
  },
  {
    index: 1,
    angleDeg: 60,
    angleRad: Math.PI / 3,
    x: 0.5,
    y: SQRT3_2,
    label: 'ρ+',
    cubeRootOf: -1,
  },
  {
    index: 2,
    angleDeg: 120,
    angleRad: (2 * Math.PI) / 3,
    x: -0.5,
    y: SQRT3_2,
    label: 'ω',
    cubeRootOf: 1,
  },
  {
    index: 3,
    angleDeg: 180,
    angleRad: Math.PI,
    x: -1,
    y: 0,
    label: '−1',
    cubeRootOf: -1,
  },
  {
    index: 4,
    angleDeg: 240,
    angleRad: (4 * Math.PI) / 3,
    x: -0.5,
    y: -SQRT3_2,
    label: 'ω²',
    cubeRootOf: 1,
  },
  {
    index: 5,
    angleDeg: 300,
    angleRad: (5 * Math.PI) / 3,
    x: 0.5,
    y: -SQRT3_2,
    label: 'ρ−',
    cubeRootOf: -1,
  },
];

// Canonical ComplexDual constants
export const CD_ZERO: ComplexDual = { zr: 0, zi: 0, wr: 0, wi: 0 };
export const CD_ONE: ComplexDual = { zr: 1, zi: 0, wr: 0, wi: 0 };
export const CD_I: ComplexDual = { zr: 0, zi: 1, wr: 0, wi: 0 };
export const CD_ETA: ComplexDual = { zr: 0, zi: 0, wr: 1, wi: 0 };
export const CD_RHO_PLUS: ComplexDual = { zr: 0.5, zi: SQRT3_2, wr: 0, wi: 0 };
export const CD_RHO_MINUS: ComplexDual = { zr: 0.5, zi: -SQRT3_2, wr: 0, wi: 0 };
export const CD_OMEGA: ComplexDual = { zr: -0.5, zi: SQRT3_2, wr: 0, wi: 0 };

export function cdFromReal(x: number): ComplexDual {
  return { zr: x, zi: 0, wr: 0, wi: 0 };
}

export function cdIsFinite(v: ComplexDual): boolean {
  return (
    Number.isFinite(v.zr) &&
    Number.isFinite(v.zi) &&
    Number.isFinite(v.wr) &&
    Number.isFinite(v.wi)
  );
}

export function cdAdd(x: ComplexDual, y: ComplexDual): ComplexDual {
  return {
    zr: x.zr + y.zr,
    zi: x.zi + y.zi,
    wr: x.wr + y.wr,
    wi: x.wi + y.wi,
  };
}

export function cdSub(x: ComplexDual, y: ComplexDual): ComplexDual {
  return {
    zr: x.zr - y.zr,
    zi: x.zi - y.zi,
    wr: x.wr - y.wr,
    wi: x.wi - y.wi,
  };
}

export function cdNeg(v: ComplexDual): ComplexDual {
  return {
    zr: -v.zr,
    zi: -v.zi,
    wr: -v.wr,
    wi: -v.wi,
  };
}

export function cdScale(v: ComplexDual, s: number): ComplexDual {
  return {
    zr: v.zr * s,
    zi: v.zi * s,
    wr: v.wr * s,
    wi: v.wi * s,
  };
}

/** (z1 + w1·η)(z2 + w2·η) = z1·z2 + (z1·w2 + w1·z2)·η, since η² = 0. */
export function cdMul(x: ComplexDual, y: ComplexDual): ComplexDual {
  const zr = x.zr * y.zr - x.zi * y.zi;
  const zi = x.zr * y.zi + x.zi * y.zr;
  const wr =
    (x.zr * y.wr - x.zi * y.wi) + (x.wr * y.zr - x.wi * y.zi);
  const wi =
    (x.zr * y.wi + x.zi * y.wr) + (x.wr * y.zi + x.wi * y.zr);
  return { zr, zi, wr, wi };
}

/**
 * Multiplicative inverse: (z + w·η)⁻¹ = 1/z − (w/z²)·η.
 * When z = 0 (non-unit in ℂ[η]/(η²)), returns non-finite components and never throws.
 */
export function cdInv(v: ComplexDual): ComplexDual {
  const norm2 = v.zr * v.zr + v.zi * v.zi;
  if (norm2 === 0 || !Number.isFinite(norm2)) {
    return { zr: NaN, zi: NaN, wr: NaN, wi: NaN };
  }
  const invZr = v.zr / norm2;
  const invZi = -v.zi / norm2;
  // invZ^2
  const invZ2r = invZr * invZr - invZi * invZi;
  const invZ2i = 2 * invZr * invZi;
  // -w * invZ^2
  const wr = -(v.wr * invZ2r - v.wi * invZ2i);
  const wi = -(v.wr * invZ2i + v.wi * invZ2r);
  return { zr: invZr, zi: invZi, wr, wi };
}

export function cdDiv(x: ComplexDual, y: ComplexDual): ComplexDual {
  return cdMul(x, cdInv(y));
}

/**
 * Integer power v^n for any integer n (positive, zero, or negative).
 * Non-integer n returns non-finite components without throwing.
 */
export function cdPow(v: ComplexDual, n: number): ComplexDual {
  if (!Number.isInteger(n)) {
    return { zr: NaN, zi: NaN, wr: NaN, wi: NaN };
  }
  if (n === 0) return CD_ONE;
  let exp = n;
  let base = v;
  if (exp < 0) {
    base = cdInv(v);
    exp = -exp;
  }
  let acc: ComplexDual = CD_ONE;
  let cur: ComplexDual = base;
  while (exp > 0) {
    if ((exp & 1) === 1) {
      acc = cdMul(acc, cur);
    }
    exp >>>= 1;
    if (exp > 0) {
      cur = cdMul(cur, cur);
    }
  }
  return acc;
}

/**
 * Evaluates a real-coefficient polynomial ∑ coeffs[k] * v^k via Horner's method.
 * Automatically yields f(z) + f'(z)·w·η.
 */
export function cdEvalPoly(coeffs: readonly number[], v: ComplexDual): ComplexDual {
  if (coeffs.length === 0) return CD_ZERO;
  let acc: ComplexDual = cdFromReal(coeffs[coeffs.length - 1]);
  for (let k = coeffs.length - 2; k >= 0; k--) {
    acc = cdAdd(cdMul(acc, v), cdFromReal(coeffs[k]));
  }
  return acc;
}

// =============================================================================
// Full 6D ring R = ℝ[u] / ((u³ + 1)²) ≅ ℝ[δ]/(δ²) × ℂ[η]/(η²)
// =============================================================================

export const PD_ZERO: PleccativeDual = { a: 0, b: 0, c: CD_ZERO };
export const PD_ONE: PleccativeDual = { a: 1, b: 0, c: CD_ONE };

/** Generator u in CRT form: (-1 + δ/3, ρ+ - (ρ+/3)·η). */
export const PD_U: PleccativeDual = {
  a: -1,
  b: 1 / 3,
  c: {
    zr: 0.5,
    zi: SQRT3_2,
    wr: -0.5 / 3,
    wi: -SQRT3_2 / 3,
  },
};

export function pdAdd(x: PleccativeDual, y: PleccativeDual): PleccativeDual {
  return {
    a: x.a + y.a,
    b: x.b + y.b,
    c: cdAdd(x.c, y.c),
  };
}

export function pdSub(x: PleccativeDual, y: PleccativeDual): PleccativeDual {
  return {
    a: x.a - y.a,
    b: x.b - y.b,
    c: cdSub(x.c, y.c),
  };
}

export function pdNeg(v: PleccativeDual): PleccativeDual {
  return {
    a: -v.a,
    b: -v.b,
    c: cdNeg(v.c),
  };
}

export function pdMul(x: PleccativeDual, y: PleccativeDual): PleccativeDual {
  return {
    a: x.a * y.a,
    b: x.a * y.b + x.b * y.a,
    c: cdMul(x.c, y.c),
  };
}

export function pdInv(v: PleccativeDual): PleccativeDual {
  const realInvA = v.a === 0 ? NaN : 1 / v.a;
  const realInvB = v.a === 0 ? NaN : -v.b / (v.a * v.a);
  return {
    a: realInvA,
    b: realInvB,
    c: cdInv(v.c),
  };
}

export function pdDiv(x: PleccativeDual, y: PleccativeDual): PleccativeDual {
  return pdMul(x, pdInv(y));
}

export function pdPow(v: PleccativeDual, n: number): PleccativeDual {
  if (!Number.isInteger(n)) {
    return { a: NaN, b: NaN, c: { zr: NaN, zi: NaN, wr: NaN, wi: NaN } };
  }
  if (n === 0) return PD_ONE;
  let exp = n;
  let base = v;
  if (exp < 0) {
    base = pdInv(v);
    exp = -exp;
  }
  let acc: PleccativeDual = PD_ONE;
  let cur: PleccativeDual = base;
  while (exp > 0) {
    if ((exp & 1) === 1) acc = pdMul(acc, cur);
    exp >>>= 1;
    if (exp > 0) cur = pdMul(cur, cur);
  }
  return acc;
}

/**
 * Exact rational CRT idempotents in ℝ[u]/((u³ + 1)²):
 *   E_real(u) = (1/9)(u² - u + 1)²(2u + 3) = (3 - 4u + 5u² + 0u³ - u⁴ + 2u⁵) / 9
 *     satisfies E_real ≡ 1 (mod (u + 1)²) and E_real ≡ 0 (mod (u² - u + 1)²)
 *   E_cplx(u) = 1 - E_real(u) = (6 + 4u - 5u² + 0u³ + u⁴ - 2u⁵) / 9
 *     satisfies E_cplx ≡ 0 (mod (u + 1)²) and E_cplx ≡ 1 (mod (u² - u + 1)²)
 *   B_delta(u) = (1/3)(u + 1)(u² - u + 1)² = (1 - u + u² + u³ - u⁴ + u⁵) / 3
 *     satisfies B_delta ≡ 3(u + 1) ≡ δ (mod (u + 1)²) and B_delta ≡ 0 (mod (u² - u + 1)²)
 */
export const CRT_IDEMPOTENT_REAL: readonly [number, number, number, number, number, number] = [
  3 / 9,
  -4 / 9,
  5 / 9,
  0,
  -1 / 9,
  2 / 9,
];

export const CRT_IDEMPOTENT_COMPLEX: readonly [number, number, number, number, number, number] = [
  6 / 9,
  4 / 9,
  -5 / 9,
  0,
  1 / 9,
  -2 / 9,
];

const CRT_DELTA_BASIS: readonly [number, number, number, number, number, number] = [
  1 / 3,
  -1 / 3,
  1 / 3,
  1 / 3,
  -1 / 3,
  1 / 3,
];

/** Reduces an arbitrary real polynomial modulo (u³ + 1)² = u⁶ + 2u³ + 1 (so u⁶ = -1 - 2u³). */
export function reducePolyMod6(coeffs: readonly number[]): PleccativeBasis6 {
  const work = Array.from(coeffs);
  for (let k = work.length - 1; k >= 6; k--) {
    const ck = work[k];
    if (ck !== 0) {
      work[k - 6] -= ck;
      work[k - 3] -= 2 * ck;
      work[k] = 0;
    }
  }
  return [
    work[0] ?? 0,
    work[1] ?? 0,
    work[2] ?? 0,
    work[3] ?? 0,
    work[4] ?? 0,
    work[5] ?? 0,
  ];
}

/** Multiplies two polynomials in ℝ[u]/((u³ + 1)²). */
export function polyMulMod6(
  p: readonly number[],
  q: readonly number[]
): PleccativeBasis6 {
  const prod = new Array<number>(Math.max(6, p.length + q.length - 1)).fill(0);
  for (let i = 0; i < p.length; i++) {
    const pi = p[i];
    if (pi === 0) continue;
    for (let j = 0; j < q.length; j++) {
      prod[i + j] += pi * q[j];
    }
  }
  return reducePolyMod6(prod);
}

/**
 * Lifts a real polynomial ∑ c_k u^k (arbitrary degree, typically 6 u-basis coefficients)
 * into 6D CRT form (a + b·δ, z + w·η) ∈ ℝ[δ]/(δ²) × ℂ[η]/(η²).
 */
export function lift6(coeffs: readonly number[]): PleccativeDual {
  // Real branch: u = -1 + δ/3 => Horner evaluation in ℝ[δ]/(δ²)
  let a = 0;
  let b = 0;
  for (let k = coeffs.length - 1; k >= 0; k--) {
    // (a + bδ)(-1 + δ/3) + c_k = (-a + c_k) + (a/3 - b)δ
    const nextA = -a + coeffs[k];
    const nextB = a / 3 - b;
    a = nextA;
    b = nextB;
  }

  // Complex branch: u = ρ+(1 - η/3)
  const c = cdEvalPoly(coeffs, PD_U.c);
  return { a, b, c };
}

/**
 * Projects a 6D CRT element (a + b·δ, z + w·η) back to its unique 6 u-basis
 * coefficients [c0, c1, c2, c3, c4, c5] representing ∑ c_k u^k in ℝ[u]/((u³ + 1)²),
 * using exact rational CRT idempotents.
 */
export function project6(v: PleccativeDual): PleccativeBasis6 {
  const { a, b, c } = v;

  // 1. Complex branch modulo (u² - u + 1)²:
  //    Construct degree-≤3 real polynomial Q(u) = L0(u) + (u² - u + 1)·L1(u)
  //    such that Q(ρ+) = z and -Q'(ρ+)·ρ+ / 3 = w  <=>  Q'(ρ+) = -3·w·ρ-.
  //    Any real linear polynomial L(u) = α + β·u satisfies L(ρ+) = (α + β/2) + i(β√3/2).
  const beta0 = (2 / SQRT3) * c.zi;
  const alpha0 = c.zr - c.zi / SQRT3;

  // Target derivative d = -3 * w * ρ- where ρ- = 1/2 - i√3/2
  const dr = -3 * (c.wr * 0.5 + c.wi * SQRT3_2);
  const di = -3 * (c.wi * 0.5 - c.wr * SQRT3_2);

  // Q'(ρ+) = beta0 + (2ρ+ - 1)·L1(ρ+) = beta0 + (i√3)·L1(ρ+)
  // => L1(ρ+) = (-i / √3) * ((dr - beta0) + i·di) = (di / √3) + i·(-(dr - beta0) / √3)
  const q1r = di / SQRT3;
  const q1i = -(dr - beta0) / SQRT3;
  const beta1 = (2 / SQRT3) * q1i;
  const alpha1 = q1r - q1i / SQRT3;

  // Q(u) = (alpha0 + alpha1) + (beta0 + beta1 - alpha1)u + (alpha1 - beta1)u² + beta1·u³
  const qPoly = [
    alpha0 + alpha1,
    beta0 + beta1 - alpha1,
    alpha1 - beta1,
    beta1,
  ];

  // Multiply Q(u) by the complex CRT idempotent E_cplx(u) mod (u³ + 1)²
  const cplxPart = polyMulMod6(qPoly, CRT_IDEMPOTENT_COMPLEX);

  // 2. Combine with real branch a·E_real(u) + b·B_delta(u)
  return [
    a * CRT_IDEMPOTENT_REAL[0] + b * CRT_DELTA_BASIS[0] + cplxPart[0],
    a * CRT_IDEMPOTENT_REAL[1] + b * CRT_DELTA_BASIS[1] + cplxPart[1],
    a * CRT_IDEMPOTENT_REAL[2] + b * CRT_DELTA_BASIS[2] + cplxPart[2],
    a * CRT_IDEMPOTENT_REAL[3] + b * CRT_DELTA_BASIS[3] + cplxPart[3],
    a * CRT_IDEMPOTENT_REAL[4] + b * CRT_DELTA_BASIS[4] + cplxPart[4],
    a * CRT_IDEMPOTENT_REAL[5] + b * CRT_DELTA_BASIS[5] + cplxPart[5],
  ];
}

// =============================================================================
// Dedicated pre-parse constant rewrite & folder (active only in Pleccative view)
// =============================================================================

type Token =
  | { type: 'num'; value: number }
  | { type: 'const'; value: ComplexDual; isUnit: true }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '^' }
  | { type: 'lparen' }
  | { type: 'rparen' };

function isAsciiIdentChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    code === 95
  );
}

function isAsciiLetterOrUnderscore(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  );
}

/**
 * Rewrites typed/Unicode dual unit `η` / `eta` into internal marker `__eta`
 * strictly outside longer identifiers (so `beta`, `theta`, `zeta`, `meta`, `delta`
 * remain completely untouched).
 */
export function rewritePleccativeMarkers(src: string): string {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === 'η') {
      const prev = i > 0 ? src[i - 1] : '';
      const next = i + 1 < src.length ? src[i + 1] : '';
      if (!isAsciiLetterOrUnderscore(prev) && !isAsciiIdentChar(next)) {
        out += '__eta';
        i += 1;
        continue;
      }
    }
    if (src.startsWith('eta', i)) {
      const prev = i > 0 ? src[i - 1] : '';
      const next = i + 3 < src.length ? src[i + 3] : '';
      if (!isAsciiLetterOrUnderscore(prev) && !isAsciiIdentChar(next)) {
        out += '__eta';
        i += 3;
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

function tokenizePleccativeConstant(raw: string): { tokens: Token[]; hasUnit: boolean } | null {
  const src = rewritePleccativeMarkers(raw)
    .replace(/−/g, '-')
    .replace(/[·×]/g, '*');

  const tokens: Token[] = [];
  let hasUnit = false;
  let i = 0;

  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Relations, tuples, piecewise braces, geometry commands, bitwise OR are never folded
    if (
      ch === '=' ||
      ch === '<' ||
      ch === '>' ||
      ch === '≤' ||
      ch === '≥' ||
      ch === ',' ||
      ch === '{' ||
      ch === '}' ||
      ch === '%' ||
      ch === '|' ||
      ch === '?' ||
      ch === ':'
    ) {
      return null;
    }

    // Numbers: 123, 12.34, .5, 1e-3
    if ((ch >= '0' && ch <= '9') || (ch === '.' && i + 1 < src.length && src[i + 1] >= '0' && src[i + 1] <= '9')) {
      let j = i;
      let seenDot = false;
      while (j < src.length) {
        const c = src[j];
        if (c >= '0' && c <= '9') {
          j++;
        } else if (c === '.' && !seenDot) {
          seenDot = true;
          j++;
        } else {
          break;
        }
      }
      if (j < src.length && (src[j] === 'e' || src[j] === 'E')) {
        let k = j + 1;
        if (k < src.length && (src[k] === '+' || src[k] === '-')) k++;
        const expStart = k;
        while (k < src.length && src[k] >= '0' && src[k] <= '9') k++;
        if (k > expStart) j = k;
      }
      const val = Number(src.slice(i, j));
      if (!Number.isFinite(val)) return null;
      tokens.push({ type: 'num', value: val });
      i = j;
      continue;
    }

    // ρ+ / ρ-
    if (ch === 'ρ') {
      const next = i + 1 < src.length ? src[i + 1] : '';
      if (next === '+') {
        tokens.push({ type: 'const', value: CD_RHO_PLUS, isUnit: true });
        hasUnit = true;
        i += 2;
        continue;
      }
      if (next === '-') {
        tokens.push({ type: 'const', value: CD_RHO_MINUS, isUnit: true });
        hasUnit = true;
        i += 2;
        continue;
      }
      return null;
    }

    // rho+ / rho-
    if (src.startsWith('rho+', i) || src.startsWith('rho-', i)) {
      const sign = src[i + 3];
      tokens.push({
        type: 'const',
        value: sign === '+' ? CD_RHO_PLUS : CD_RHO_MINUS,
        isUnit: true,
      });
      hasUnit = true;
      i += 4;
      continue;
    }

    // ω (Greek omega only — Latin `omega` stays an ordinary slider)
    if (ch === 'ω') {
      const next = i + 1 < src.length ? src[i + 1] : '';
      if (isAsciiIdentChar(next)) return null;
      tokens.push({ type: 'const', value: CD_OMEGA, isUnit: true });
      hasUnit = true;
      i += 1;
      continue;
    }

    // Internal marker __eta
    if (src.startsWith('__eta', i)) {
      const next = i + 5 < src.length ? src[i + 5] : '';
      if (isAsciiIdentChar(next)) return null;
      tokens.push({ type: 'const', value: CD_ETA, isUnit: true });
      hasUnit = true;
      i += 5;
      continue;
    }

    // Imaginary unit i (standalone or after numeric coefficient like 2i)
    if (ch === 'i') {
      const next = i + 1 < src.length ? src[i + 1] : '';
      if (!isAsciiIdentChar(next)) {
        tokens.push({ type: 'const', value: CD_I, isUnit: true });
        hasUnit = true;
        i += 1;
        continue;
      }
      return null;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }

    // Any other symbol (x, y, t, a, eps, omega, epsilon, sin, etc.) -> do not fold
    return null;
  }

  if (tokens.length === 0 || !hasUnit) return null;

  // Insert explicit '*' for adjacent implicit-multiplication pairs:
  // e.g. 2i, 2η, ρ+(1 - η/3), (1 + η)(1 - η), 3 ω
  const expanded: Token[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const cur = tokens[k];
    if (k > 0) {
      const prev = tokens[k - 1];
      const prevEndsAtom =
        prev.type === 'num' || prev.type === 'const' || prev.type === 'rparen';
      const curStartsAtom =
        cur.type === 'num' || cur.type === 'const' || cur.type === 'lparen';
      if (prevEndsAtom && curStartsAtom) {
        expanded.push({ type: 'op', value: '*' });
      }
    }
    expanded.push(cur);
  }

  return { tokens: expanded, hasUnit };
}

export type PleccativeFoldResult =
  | { folded: false }
  | { folded: true; value: ComplexDual; error: null }
  | { folded: true; value: null; error: string };

/**
 * Evaluates a constant-only expression using `ρ±`/`rho±`, `ω`, `η`/`eta`, `i`,
 * real numbers, parentheses, and `+ - * / ^` (integer powers) directly into
 * a `ComplexDual` without invoking mathjs.
 *
 * Returns `{ folded: false }` for ordinary real constants (e.g. `-1`),
 * expressions with variables (`x`, `y`, `a`, `omega`, `epsilon`, ...),
 * relations, tuples, or geometry commands so they compile unchanged.
 */
export function foldPleccativeConstant(src: string): PleccativeFoldResult {
  const lexed = tokenizePleccativeConstant(src);
  if (!lexed) return { folded: false };

  const { tokens } = lexed;
  let pos = 0;
  let parseError: string | null = null;

  const peek = (): Token | undefined => tokens[pos];

  const parseAddSub = (): ComplexDual | null => {
    let left = parseMulDiv();
    if (!left) return null;
    while (pos < tokens.length) {
      const tok = peek();
      if (tok && tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        pos++;
        const right = parseMulDiv();
        if (!right) return null;
        left = tok.value === '+' ? cdAdd(left, right) : cdSub(left, right);
      } else {
        break;
      }
    }
    return left;
  };

  const parseMulDiv = (): ComplexDual | null => {
    let left = parseUnary();
    if (!left) return null;
    while (pos < tokens.length) {
      const tok = peek();
      if (tok && tok.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        pos++;
        const right = parseUnary();
        if (!right) return null;
        if (tok.value === '*') {
          left = cdMul(left, right);
        } else {
          left = cdDiv(left, right);
          if (!cdIsFinite(left)) {
            parseError = 'Division by zero in pleccative constant';
            return null;
          }
        }
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (): ComplexDual | null => {
    const tok = peek();
    if (tok && tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      pos++;
      const operand = parseUnary();
      if (!operand) return null;
      return tok.value === '-' ? cdNeg(operand) : operand;
    }
    return parsePow();
  };

  const parsePow = (): ComplexDual | null => {
    const base = parsePrimary();
    if (!base) return null;
    const tok = peek();
    if (tok && tok.type === 'op' && tok.value === '^') {
      pos++;
      const expVal = parseUnary();
      if (!expVal) return null;
      const isRealInt =
        Math.abs(expVal.zi) <= 1e-12 &&
        Math.abs(expVal.wr) <= 1e-12 &&
        Math.abs(expVal.wi) <= 1e-12 &&
        Math.abs(expVal.zr - Math.round(expVal.zr)) <= 1e-12;
      if (!isRealInt) {
        parseError = 'Pleccative constant exponent must be an integer';
        return null;
      }
      const powered = cdPow(base, Math.round(expVal.zr));
      if (!cdIsFinite(powered)) {
        parseError = 'Undefined negative power of non-invertible pleccative constant';
        return null;
      }
      return powered;
    }
    return base;
  };

  const parsePrimary = (): ComplexDual | null => {
    const tok = peek();
    if (!tok) {
      parseError = 'Unexpected end of pleccative expression';
      return null;
    }
    if (tok.type === 'num') {
      pos++;
      return cdFromReal(tok.value);
    }
    if (tok.type === 'const') {
      pos++;
      return tok.value;
    }
    if (tok.type === 'lparen') {
      pos++;
      const inner = parseAddSub();
      if (!inner) return null;
      const close = peek();
      if (!close || close.type !== 'rparen') {
        parseError = 'Unmatched parenthesis in pleccative expression';
        return null;
      }
      pos++;
      return inner;
    }
    parseError = 'Unexpected token in pleccative expression';
    return null;
  };

  const value = parseAddSub();
  if (parseError !== null || value === null) {
    return { folded: true, value: null, error: parseError ?? 'Invalid pleccative expression' };
  }
  if (pos !== tokens.length) {
    return { folded: true, value: null, error: 'Unexpected trailing tokens in pleccative expression' };
  }
  if (!cdIsFinite(value)) {
    return { folded: true, value: null, error: 'Non-finite pleccative constant' };
  }
  return { folded: true, value, error: null };
}

/**
 * Pre-parse rewrite hook called inside `parseWithPiecewise` only when Pleccative view is enabled.
 * If an expression folds completely to a pure real scalar (e.g. `ω^3` -> `1`),
 * substitutes its numeric literal so equations like `y = ω^3` or `a = ω^3` also work
 * without ever passing `__eta`, `ρ+`, or `ω` into mathjs.
 */
export function rewritePleccativeRealConstant(src: string): string {
  const res = foldPleccativeConstant(src);
  if (res.folded && res.error === null && res.value !== null) {
    const { zr, zi, wr, wi } = res.value;
    if (
      Math.abs(zi) <= 1e-12 &&
      Math.abs(wr) <= 1e-12 &&
      Math.abs(wi) <= 1e-12
    ) {
      const clean = Math.abs(zr) <= 1e-14 ? 0 : zr;
      return String(clean);
    }
  }
  return src;
}

// =============================================================================
// Formatting helpers for row read-outs
// =============================================================================

function fmtNum(v: number, digits = 4): string {
  const clean = Math.abs(v) < 1e-10 ? 0 : v;
  const fixed = clean.toFixed(digits);
  return fixed.replace(/\.?0+$/, '') || '0';
}

export function formatComplexPart(re: number, im: number, digits = 4): string {
  const r = Math.abs(re) < 1e-10 ? 0 : re;
  const i = Math.abs(im) < 1e-10 ? 0 : im;
  if (i === 0) return fmtNum(r, digits);
  const absI = fmtNum(Math.abs(i), digits);
  const iTerm = absI === '1' ? 'i' : `${absI}i`;
  if (r === 0) return i < 0 ? `−${iTerm}` : iTerm;
  return `${fmtNum(r, digits)} ${i < 0 ? '−' : '+'} ${iTerm}`;
}

export function formatPleccativeBasis6(coeffs: readonly number[], digits = 3): string {
  return `[${coeffs.map((c) => fmtNum(c, digits)).join(', ')}]`;
}
