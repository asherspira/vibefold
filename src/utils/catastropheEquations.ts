/**
 * Algebra-extensible 3×3 homogeneous matrix graphing engine & customizable 3×3
 * 2D view projection matrix evaluator for Catastrophe Lab.
 *
 * Architectural design:
 *  - Every placed equation defines a 3×3 matrix M(x, y) anchored at its own
 *    world origin (ox, oy), evaluated in local coordinates (lx, ly) = (wx - ox, wy - oy)
 *    via homogeneous multiplication:
 *        [u, v, w]^T = M(lx, ly) · [lx, ly, 1]^T
 *        F(lx, ly)   = [u / w, v / w]   (for affine row [0, 0, 1], w === 1)
 *  - Separately, a customizable 3×3 View Projection Matrix P transforms the 2D
 *    canvas view itself (scale, skew, rotation, affine shift, projective tilt)
 *    via P (world -> view) and P^-1 (view -> world) in lockstep between the
 *    WebGL2 raymarcher and the 2D vector overlay.
 *  - Expression compilation and evaluation are routed through an `AlgebraBackend`
 *    interface (`'real-homogeneous-2d'` in Phase 1; reserved discriminated slots
 *    for `'complex-2d'` and `'pga-2d'` so imaginary components or 2D Projective
 *    Geometric Algebra can plug in cleanly without changing placement, projection,
 *    or persistence schemas).
 */

import { parse, type EvalFunction, type MathNode } from 'mathjs';

// ---------------------------------------------------------------------------
// Algebra-Extensible Core Types
// ---------------------------------------------------------------------------

export type AlgebraKind = 'real-homogeneous-2d' | 'complex-2d' | 'pga-2d';

export interface AlgebraMeta {
  kind: AlgebraKind;
  label: string;
  shortLabel: string;
  supported: boolean;
  description: string;
}

export const ALGEBRA_REGISTRY: readonly AlgebraMeta[] = [
  {
    kind: 'real-homogeneous-2d',
    label: 'Real Homogeneous 2D (3×3 · [x, y, 1]ᵀ)',
    shortLabel: 'Real 3×3',
    supported: true,
    description: 'Affine and projective 2D real vector fields via homogeneous 3×3 matrices.',
  },
  {
    kind: 'complex-2d',
    label: 'Complex Plane ℂ (Reserved)',
    shortLabel: 'Complex ℂ',
    supported: false,
    description: 'Future extension for complex-valued matrices and phase/modulus interpolation.',
  },
  {
    kind: 'pga-2d',
    label: '2D Projective Geometric Algebra (Reserved)',
    shortLabel: '2D PGA',
    supported: false,
    description: 'Future extension for motor/sandwich multivector operators over R*(2,0,1).',
  },
];

export type Matrix3x3Exprs = [
  [string, string, string],
  [string, string, string],
  [string, string, string],
];

/** Row-major 3×3 numeric matrix: [m00, m01, m02, m10, m11, m12, m20, m21, m22]. */
export type Mat3RowMajor = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export const IDENTITY_MAT3: Mat3RowMajor = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export const IDENTITY_MATRIX_EXPRS: Matrix3x3Exprs = [
  ['1', '0', '0'],
  ['0', '1', '0'],
  ['0', '0', '1'],
];

export interface CompiledCell {
  raw: string;
  compiled: EvalFunction | null;
  error: string | null;
  symbols: string[];
  usesCoords: boolean;
}

export interface CompiledMatrix3x3 {
  algebra: AlgebraKind;
  cells: readonly CompiledCell[]; // length 9, row-major
  hasErrors: boolean;
  errors: (string | null)[]; // length 9
  symbols: string[];
  usesCoords: boolean;
}

export interface AlgebraFieldEval {
  vx: number;
  vy: number;
  w: number;
  nearHorizon: boolean;
}

export interface AlgebraFieldSample extends AlgebraFieldEval {
  magnitude: number;
  phase: number;
  originDistance: number;
  jacobian: readonly [readonly [number, number], readonly [number, number]];
  detJ: number;
  warpDetJ: number;
}

export interface AlgebraBackend {
  readonly kind: AlgebraKind;
  compileMatrix3x3(entries: Matrix3x3Exprs): CompiledMatrix3x3;
  evalField(
    compiled: CompiledMatrix3x3,
    lx: number,
    ly: number,
    params: Readonly<Record<string, number>>
  ): AlgebraFieldEval;
  evalSample(
    compiled: CompiledMatrix3x3,
    lx: number,
    ly: number,
    params: Readonly<Record<string, number>>,
    warpStrength?: number
  ): AlgebraFieldSample;
}

// ---------------------------------------------------------------------------
// MathJS Expression Compilation & Symbol Extraction
// ---------------------------------------------------------------------------

const RESERVED_SYMBOLS = new Set<string>([
  'x',
  'y',
  'pi',
  'PI',
  'e',
  'E',
  'tau',
  'phi',
  'i',
  'Infinity',
  'NaN',
  'true',
  'false',
]);

const BUILTIN_CONSTANTS: Readonly<Record<string, number>> = {
  pi: Math.PI,
  PI: Math.PI,
  e: Math.E,
  E: Math.E,
  tau: Math.PI * 2,
  phi: 1.618033988749895,
};

function extractFreeSymbols(node: MathNode, allowXY: boolean): { symbols: string[]; usesCoords: boolean } {
  const found = new Set<string>();
  let usesCoords = false;
  node.traverse((child: MathNode, _path: string, parent: MathNode | null) => {
    const anyChild = child as unknown as { isSymbolNode?: boolean; name?: string };
    const anyParent = parent as unknown as { isFunctionNode?: boolean; fn?: unknown } | null;
    if (!anyChild.isSymbolNode || typeof anyChild.name !== 'string') return;
    if (anyParent && anyParent.isFunctionNode && anyParent.fn === child) return;
    const name = anyChild.name;
    if (name === 'x' || name === 'y') {
      usesCoords = true;
    }
    if (RESERVED_SYMBOLS.has(name)) {
      if (!allowXY && (name === 'x' || name === 'y')) {
        // Projection matrix cannot reference pixel-varying x, y directly
      }
      return;
    }
    found.add(name);
  });
  return { symbols: Array.from(found).sort(), usesCoords };
}

function compileExpressionCell(raw: string, allowXY: boolean): CompiledCell {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { raw, compiled: null, error: 'Empty cell', symbols: [], usesCoords: false };
  }
  try {
    const ast = parse(trimmed);
    const { symbols, usesCoords } = extractFreeSymbols(ast, allowXY);
    const compiled = ast.compile();
    return { raw, compiled, error: null, symbols, usesCoords };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid expression';
    return { raw, compiled: null, error: msg, symbols: [], usesCoords: false };
  }
}

function evalCompiledNumber(
  cell: CompiledCell,
  scope: Record<string, number>,
  fallback: number
): number {
  if (!cell.compiled) return fallback;
  try {
    const v = cell.compiled.evaluate(scope);
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (v && typeof v === 'object' && 're' in v && typeof (v as { re: unknown }).re === 'number') {
      const re = (v as { re: number }).re;
      return Number.isFinite(re) ? re : fallback;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

const _evalScope: Record<string, number> = {
  ...BUILTIN_CONSTANTS,
  x: 0,
  y: 0,
};

function populateScope(
  scope: Record<string, number>,
  params: Readonly<Record<string, number>>,
  lx: number,
  ly: number
): void {
  scope.pi = Math.PI;
  scope.PI = Math.PI;
  scope.e = Math.E;
  scope.E = Math.E;
  scope.tau = Math.PI * 2;
  scope.phi = 1.618033988749895;
  scope.x = lx;
  scope.y = ly;
  for (const key in params) {
    if (Object.prototype.hasOwnProperty.call(params, key)) {
      scope[key] = params[key];
    }
  }
}

// ---------------------------------------------------------------------------
// Phase 1 Algebra Backend: Real Homogeneous 2D (3×3 · [x, y, 1]ᵀ)
// ---------------------------------------------------------------------------

const HORIZON_EPS = 1e-4;

export const REAL_HOMOGENEOUS_2D_BACKEND: AlgebraBackend = {
  kind: 'real-homogeneous-2d',

  compileMatrix3x3(entries: Matrix3x3Exprs): CompiledMatrix3x3 {
    const cells: CompiledCell[] = [];
    const errors: (string | null)[] = [];
    const symbolSet = new Set<string>();
    let hasErrors = false;
    let usesCoords = false;

    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const compiled = compileExpressionCell(entries[r][c], true);
        cells.push(compiled);
        errors.push(compiled.error);
        if (compiled.error) hasErrors = true;
        if (compiled.usesCoords) usesCoords = true;
        for (const sym of compiled.symbols) symbolSet.add(sym);
      }
    }

    return {
      algebra: 'real-homogeneous-2d',
      cells,
      hasErrors,
      errors,
      symbols: Array.from(symbolSet).sort(),
      usesCoords,
    };
  },

  evalField(
    compiled: CompiledMatrix3x3,
    lx: number,
    ly: number,
    params: Readonly<Record<string, number>>
  ): AlgebraFieldEval {
    populateScope(_evalScope, params, lx, ly);
    const c = compiled.cells;
    const m00 = evalCompiledNumber(c[0], _evalScope, 0);
    const m01 = evalCompiledNumber(c[1], _evalScope, 0);
    const m02 = evalCompiledNumber(c[2], _evalScope, 0);
    const m10 = evalCompiledNumber(c[3], _evalScope, 0);
    const m11 = evalCompiledNumber(c[4], _evalScope, 0);
    const m12 = evalCompiledNumber(c[5], _evalScope, 0);
    const m20 = evalCompiledNumber(c[6], _evalScope, 0);
    const m21 = evalCompiledNumber(c[7], _evalScope, 0);
    const m22 = evalCompiledNumber(c[8], _evalScope, 1);

    const u = m00 * lx + m01 * ly + m02;
    const v = m10 * lx + m11 * ly + m12;
    const w = m20 * lx + m21 * ly + m22;

    if (!Number.isFinite(w) || Math.abs(w) < HORIZON_EPS) {
      const signW = w < 0 ? -HORIZON_EPS : HORIZON_EPS;
      return {
        vx: Math.max(-50, Math.min(50, u / signW)),
        vy: Math.max(-50, Math.min(50, v / signW)),
        w,
        nearHorizon: true,
      };
    }

    const vx = u / w;
    const vy = v / w;
    return {
      vx: Number.isFinite(vx) ? vx : 0,
      vy: Number.isFinite(vy) ? vy : 0,
      w,
      nearHorizon: false,
    };
  },

  evalSample(
    compiled: CompiledMatrix3x3,
    lx: number,
    ly: number,
    params: Readonly<Record<string, number>>,
    warpStrength: number = 0.22
  ): AlgebraFieldSample {
    const base = this.evalField(compiled, lx, ly, params);
    const eps = 1e-3;
    const xp = this.evalField(compiled, lx + eps, ly, params);
    const xm = this.evalField(compiled, lx - eps, ly, params);
    const yp = this.evalField(compiled, lx, ly + eps, params);
    const ym = this.evalField(compiled, lx, ly - eps, params);

    const inv2Eps = 0.5 / eps;
    const j00 = (xp.vx - xm.vx) * inv2Eps;
    const j01 = (yp.vx - ym.vx) * inv2Eps;
    const j10 = (xp.vy - xm.vy) * inv2Eps;
    const j11 = (yp.vy - ym.vy) * inv2Eps;
    const detJ = j00 * j11 - j01 * j10;

    // Jacobian of the warped map Phi(p) = p + warpStrength * F(p)
    const w00 = 1 + warpStrength * j00;
    const w01 = warpStrength * j01;
    const w10 = warpStrength * j10;
    const w11 = 1 + warpStrength * j11;
    const warpDetJ = w00 * w11 - w01 * w10;

    return {
      ...base,
      magnitude: Math.hypot(base.vx, base.vy),
      phase: Math.atan2(base.vy, base.vx),
      originDistance: Math.hypot(lx, ly),
      jacobian: [
        [j00, j01],
        [j10, j11],
      ],
      detJ,
      warpDetJ,
    };
  },
};

export function getAlgebraBackend(_kind: AlgebraKind): AlgebraBackend {
  // Phase 1 routes all supported equations through Real Homogeneous 2D.
  // Future Complex and 2D PGA backends register here without touching callers.
  return REAL_HOMOGENEOUS_2D_BACKEND;
}

// ---------------------------------------------------------------------------
// 3×3 Matrix Algebra & Homography Coordinate Mapping
// ---------------------------------------------------------------------------

export function determinantMat3(m: Mat3RowMajor): number {
  const [a, b, c, d, e, f, g, h, i] = m;
  return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
}

export function invertMat3(m: Mat3RowMajor): { inv: Mat3RowMajor; det: number } | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const c00 = e * i - f * h;
  const c01 = -(d * i - f * g);
  const c02 = d * h - e * g;

  const det = a * c00 + b * c01 + c * c02;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-5) {
    return null;
  }

  const c10 = -(b * i - c * h);
  const c11 = a * i - c * g;
  const c12 = -(a * h - b * g);

  const c20 = b * f - c * e;
  const c21 = -(a * f - c * d);
  const c22 = a * e - b * d;

  const invDet = 1 / det;
  // Adjugate (transpose of cofactors) / det
  return {
    det,
    inv: [
      c00 * invDet,
      c10 * invDet,
      c20 * invDet,
      c01 * invDet,
      c11 * invDet,
      c21 * invDet,
      c02 * invDet,
      c12 * invDet,
      c22 * invDet,
    ],
  };
}

export function isIdentityMat3(m: Mat3RowMajor, eps: number = 1e-6): boolean {
  for (let i = 0; i < 9; i++) {
    if (Math.abs(m[i] - IDENTITY_MAT3[i]) > eps) return false;
  }
  return true;
}

export interface ComplexNumber {
  re: number;
  im: number;
}

function snapZero(n: number, eps: number = 1e-7): number {
  return Math.abs(n) < eps ? 0 : n;
}

function solveQuadraticRoots(b: number, c: number): [ComplexNumber, ComplexNumber] {
  const disc = b * b - 4 * c;
  if (disc >= -1e-11) {
    const s = Math.sqrt(Math.max(0, disc));
    const r1 = snapZero((-b + s) * 0.5);
    const r2 = snapZero((-b - s) * 0.5);
    return [
      { re: r1, im: 0 },
      { re: r2, im: 0 },
    ];
  }
  const re = snapZero(-b * 0.5);
  const im = snapZero(Math.sqrt(-disc) * 0.5);
  return [
    { re, im },
    { re, im: -im },
  ];
}

/**
 * Computes the three (real or complex conjugate) eigenvalues of a 3×3 real matrix.
 * Uses an exact quadratic fast-path for affine matrices (row 3 = [0, 0, a22]) and
 * Cardano/Viète + Newton polish + deflation for general projective 3×3 matrices.
 */
export function eigenvaluesMat3(m: Mat3RowMajor): [ComplexNumber, ComplexNumber, ComplexNumber] {
  const [a, b, c, d, e, f, g, h, i] = m;

  let roots: [ComplexNumber, ComplexNumber, ComplexNumber];

  if (Math.abs(g) < 1e-12 && Math.abs(h) < 1e-12) {
    // Exact affine block-triangular fast path: (λ - i) * (λ² - (a+e)λ + (ae - bd)) = 0
    const [q1, q2] = solveQuadraticRoots(-(a + e), a * e - b * d);
    roots = [q1, q2, { re: snapZero(i), im: 0 }];
  } else {
    // Characteristic polynomial: λ³ - c2·λ² + c1·λ - c0 = 0
    const c2 = a + e + i;
    const c1 = (a * e - b * d) + (a * i - c * g) + (e * i - f * h);
    const c0 = determinantMat3(m);

    const shift = c2 / 3;
    const p = c1 - (c2 * c2) / 3;
    const q = (-2 * c2 * c2 * c2) / 27 + (c2 * c1) / 3 - c0;
    const disc = (q * q) * 0.25 + (p * p * p) / 27;

    let realRoot: number;
    if (disc > 1e-11) {
      const sqrtD = Math.sqrt(disc);
      const u = Math.cbrt(-q * 0.5 + sqrtD);
      const v = Math.cbrt(-q * 0.5 - sqrtD);
      realRoot = u + v + shift;
    } else if (Math.abs(p) < 1e-12) {
      realRoot = -Math.cbrt(q) + shift;
    } else {
      const r = 2 * Math.sqrt(Math.max(0, -p / 3));
      const cosArg = Math.max(-1, Math.min(1, ((3 * q) / (2 * p)) * Math.sqrt(Math.max(0, -3 / p))));
      const phi = Math.acos(cosArg) / 3;
      const cand0 = r * Math.cos(phi) + shift;
      const cand1 = r * Math.cos(phi - (2 * Math.PI) / 3) + shift;
      const cand2 = r * Math.cos(phi - (4 * Math.PI) / 3) + shift;
      // Pick the candidate with steepest derivative for safest Newton polish & deflation
      const deriv = (x: number) => Math.abs(3 * x * x - 2 * c2 * x + c1);
      realRoot = cand0;
      if (deriv(cand1) > deriv(realRoot)) realRoot = cand1;
      if (deriv(cand2) > deriv(realRoot)) realRoot = cand2;
    }

    // 3 Newton polish iterations on p(λ) = λ³ - c2·λ² + c1·λ - c0
    for (let iter = 0; iter < 3; iter++) {
      const val = ((realRoot - c2) * realRoot + c1) * realRoot - c0;
      const der = (3 * realRoot - 2 * c2) * realRoot + c1;
      if (Math.abs(der) < 1e-12) break;
      realRoot -= val / der;
    }

    // Exact quadratic deflation: λ² + (r1 - c2)λ + (c1 + r1*(r1 - c2)) = 0
    const bq = realRoot - c2;
    const cq = c1 + realRoot * bq;
    const [q1, q2] = solveQuadraticRoots(bq, cq);
    roots = [{ re: snapZero(realRoot), im: 0 }, q1, q2];
  }

  // Stable display order: complex conjugate pair first if present (grouped +i then -i),
  // otherwise sorted by descending real part so sliders don't flicker
  const hasComplex = roots.some((z) => Math.abs(z.im) > 1e-6);
  if (hasComplex) {
    const complex = roots.filter((z) => Math.abs(z.im) > 1e-6).sort((u, v) => v.im - u.im);
    const reals = roots.filter((z) => Math.abs(z.im) <= 1e-6);
    if (complex.length === 2 && reals.length === 1) {
      return [complex[0], complex[1], reals[0]];
    }
  }
  roots.sort((u, v) => v.re - u.re);
  return roots;
}

function formatCompactNum(n: number, decimals: number = 2): string {
  const safe = Math.abs(n) < 5 * Math.pow(10, -(decimals + 1)) ? 0 : n;
  const fixed = safe.toFixed(decimals);
  return fixed.replace(/\.?0+$/, '') || '0';
}

/**
 * Formats 3×3 matrix eigenvalues into a compact single-line scientific string,
 * collapsing complex conjugate pairs into `a±bi` notation (e.g. `0.9±0.44i, 1`).
 */
export function formatEigenvaluesMat3(
  eigs: readonly [ComplexNumber, ComplexNumber, ComplexNumber],
  decimals: number = 2
): string {
  const parts: string[] = [];
  for (let idx = 0; idx < eigs.length; idx++) {
    const z = eigs[idx];
    if (
      idx + 1 < eigs.length &&
      Math.abs(z.im) > 1e-4 &&
      Math.abs(eigs[idx + 1].re - z.re) < 1e-4 &&
      Math.abs(eigs[idx + 1].im + z.im) < 1e-4
    ) {
      const imStr = formatCompactNum(Math.abs(z.im), decimals);
      if (Math.abs(z.re) < 5 * Math.pow(10, -(decimals + 1))) {
        parts.push(`±${imStr}i`);
      } else {
        parts.push(`${formatCompactNum(z.re, decimals)}±${imStr}i`);
      }
      idx++; // skip conjugate partner
    } else if (Math.abs(z.im) > 1e-4) {
      const sign = z.im >= 0 ? '+' : '−';
      parts.push(
        `${formatCompactNum(z.re, decimals)}${sign}${formatCompactNum(Math.abs(z.im), decimals)}i`
      );
    } else {
      parts.push(formatCompactNum(z.re, decimals));
    }
  }
  return parts.join(', ');
}

/**
 * Evaluates a compiled 3×3 matrix numerically at local coordinates `(lx, ly)`
 * with current parameter values (useful for displaying origin eigenvalues).
 */
export function evalCompiledMatrix3x3Numeric(
  compiled: CompiledMatrix3x3,
  params: Readonly<Record<string, number>>,
  lx: number = 0,
  ly: number = 0
): Mat3RowMajor {
  populateScope(_evalScope, params, lx, ly);
  const out: number[] = new Array(9);
  for (let idx = 0; idx < 9; idx++) {
    const fallback = idx === 8 ? 1 : 0;
    out[idx] = evalCompiledNumber(compiled.cells[idx], _evalScope, fallback);
  }
  return out as unknown as Mat3RowMajor;
}

export function cloneMatrix3x3Exprs(m: Matrix3x3Exprs): Matrix3x3Exprs {
  return [
    [m[0][0], m[0][1], m[0][2]],
    [m[1][0], m[1][1], m[1][2]],
    [m[2][0], m[2][1], m[2][2]],
  ];
}

/**
 * Maps a control-space coordinate `(wx, wy)` through the 3×3 View Projection
 * Matrix `P` into top-down CSS pixel coordinates `(sx, sy)`.
 * Returns `null` if the point lies behind a projective horizon (`h.z <= 1e-4`).
 */
export function controlToScreenProjected(
  wx: number,
  wy: number,
  width: number,
  height: number,
  controlCenter: readonly [number, number],
  orthoScale: number,
  viewProj: Mat3RowMajor
): [number, number] | null {
  const dx = wx - controlCenter[0];
  const dy = wy - controlCenter[1];
  const hx = viewProj[0] * dx + viewProj[1] * dy + viewProj[2];
  const hy = viewProj[3] * dx + viewProj[4] * dy + viewProj[5];
  const hz = viewProj[6] * dx + viewProj[7] * dy + viewProj[8];

  if (!Number.isFinite(hz) || hz <= HORIZON_EPS) return null;

  const vx = hx / hz;
  const vy = hy / hz;
  const safeScale = Math.max(orthoScale, 0.25);
  const pxPerUnit = Math.max(height, 1) / (2 * safeScale);
  return [width * 0.5 + vx * pxPerUnit, height * 0.5 - vy * pxPerUnit];
}

/**
 * Maps a top-down CSS pixel coordinate `(sx, sy)` through the inverse 3×3 View
 * Projection Matrix `P^-1` back to control-space `(wx, wy)`.
 * Returns `null` if the screen pixel maps behind a projective horizon.
 */
export function screenToControlProjected(
  sx: number,
  sy: number,
  width: number,
  height: number,
  controlCenter: readonly [number, number],
  orthoScale: number,
  viewProjInv: Mat3RowMajor
): [number, number] | null {
  const safeH = Math.max(height, 1);
  const safeScale = Math.max(orthoScale, 0.25);
  const viewX = ((sx - width * 0.5) / (safeH * 0.5)) * safeScale;
  const viewY = ((safeH * 0.5 - sy) / (safeH * 0.5)) * safeScale;

  const hx = viewProjInv[0] * viewX + viewProjInv[1] * viewY + viewProjInv[2];
  const hy = viewProjInv[3] * viewX + viewProjInv[4] * viewY + viewProjInv[5];
  const hz = viewProjInv[6] * viewX + viewProjInv[7] * viewY + viewProjInv[8];

  if (!Number.isFinite(hz) || hz <= HORIZON_EPS) return null;
  const wx = hx / hz + controlCenter[0];
  const wy = hy / hz + controlCenter[1];
  if (!Number.isFinite(wx) || !Number.isFinite(wy)) return null;
  return [wx, wy];
}

// ---------------------------------------------------------------------------
// Customizable 3×3 View Projection Matrix State & Presets
// ---------------------------------------------------------------------------

export type ViewProjectionPresetId =
  | 'identity'
  | 'rotate'
  | 'affine-skew'
  | 'scale'
  | 'projective-tilt'
  | 'reflect'
  | 'custom';

export interface ViewProjectionPresetMeta {
  id: Exclude<ViewProjectionPresetId, 'custom'>;
  label: string;
  shortLabel: string;
  description: string;
  entries: Matrix3x3Exprs;
  defaultParams?: Record<string, number>;
}

export const VIEW_PROJECTION_PRESETS: readonly ViewProjectionPresetMeta[] = [
  {
    id: 'identity',
    label: 'Identity (Standard)',
    shortLabel: 'Identity',
    description: 'Unmodified 1:1 Euclidean view projection.',
    entries: [
      ['1', '0', '0'],
      ['0', '1', '0'],
      ['0', '0', '1'],
    ],
  },
  {
    id: 'rotate',
    label: 'Rotate (a)',
    shortLabel: 'Rotate',
    description: '2D rotation matrix using cos(a) and sin(a).',
    entries: [
      ['cos(a)', '-sin(a)', '0'],
      ['sin(a)', 'cos(a)', '0'],
      ['0', '0', '1'],
    ],
    defaultParams: { a: 0.45 },
  },
  {
    id: 'affine-skew',
    label: 'Affine Skew & Shift',
    shortLabel: 'Skew',
    description: 'Horizontal shear k with affine translation in column 3.',
    entries: [
      ['1', 'k', '0.35'],
      ['0', '1', '0'],
      ['0', '0', '1'],
    ],
    defaultParams: { k: 0.35 },
  },
  {
    id: 'scale',
    label: 'Anisotropic Scale',
    shortLabel: 'Scale',
    description: 'Independent horizontal and vertical axis scaling.',
    entries: [
      ['sx', '0', '0'],
      ['0', 'sy', '0'],
      ['0', '0', '1'],
    ],
    defaultParams: { sx: 1.35, sy: 0.8 },
  },
  {
    id: 'projective-tilt',
    label: 'Projective Tilt (a)',
    shortLabel: 'Projective',
    description: 'Homogeneous perspective tilt using row 3 projection terms.',
    entries: [
      ['1', '0', '0'],
      ['0', 'cos(a)', '0'],
      ['0', '0.16*sin(a)', '1'],
    ],
    defaultParams: { a: 0.65 },
  },
  {
    id: 'reflect',
    label: 'Horizontal Mirror',
    shortLabel: 'Mirror',
    description: 'Orientation-reversing reflection across the vertical axis.',
    entries: [
      ['-1', '0', '0'],
      ['0', '1', '0'],
      ['0', '0', '1'],
    ],
  },
];

export interface ViewProjectionState {
  preset: ViewProjectionPresetId;
  entries: Matrix3x3Exprs;
}

export function createDefaultViewProjectionState(): ViewProjectionState {
  return {
    preset: 'identity',
    entries: cloneMatrix3x3Exprs(IDENTITY_MATRIX_EXPRS),
  };
}

export interface EvaluatedViewProjection {
  rawMat: Mat3RowMajor;
  mat: Mat3RowMajor;
  inv: Mat3RowMajor;
  det: number;
  isSingular: boolean;
  isIdentity: boolean;
  hasErrors: boolean;
  errors: (string | null)[];
  symbols: string[];
}

export function compileViewProjection(entries: Matrix3x3Exprs): CompiledMatrix3x3 {
  const cells: CompiledCell[] = [];
  const errors: (string | null)[] = [];
  const symbolSet = new Set<string>();
  let hasErrors = false;

  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const cell = compileExpressionCell(entries[r][c], false);
      cells.push(cell);
      errors.push(cell.error);
      if (cell.error) hasErrors = true;
      for (const s of cell.symbols) symbolSet.add(s);
    }
  }

  return {
    algebra: 'real-homogeneous-2d',
    cells,
    hasErrors,
    errors,
    symbols: Array.from(symbolSet).sort(),
    usesCoords: false,
  };
}

export function evaluateViewProjection(
  compiled: CompiledMatrix3x3,
  params: Readonly<Record<string, number>>,
  fallbackMat: Mat3RowMajor = IDENTITY_MAT3,
  fallbackInv: Mat3RowMajor = IDENTITY_MAT3
): EvaluatedViewProjection {
  populateScope(_evalScope, params, 0, 0);
  const rawArr: number[] = new Array(9);
  for (let i = 0; i < 9; i++) {
    const def = i === 0 || i === 4 || i === 8 ? 1 : 0;
    rawArr[i] = evalCompiledNumber(compiled.cells[i], _evalScope, def);
  }
  const rawMat = rawArr as unknown as Mat3RowMajor;
  const det = determinantMat3(rawMat);
  const inverted = !compiled.hasErrors ? invertMat3(rawMat) : null;

  if (!inverted) {
    return {
      rawMat,
      mat: fallbackMat,
      inv: fallbackInv,
      det: Number.isFinite(det) ? det : 0,
      isSingular: !compiled.hasErrors,
      isIdentity: isIdentityMat3(fallbackMat),
      hasErrors: compiled.hasErrors,
      errors: compiled.errors,
      symbols: compiled.symbols,
    };
  }

  return {
    rawMat,
    mat: rawMat,
    inv: inverted.inv,
    det: inverted.det,
    isSingular: false,
    isIdentity: isIdentityMat3(rawMat),
    hasErrors: false,
    errors: compiled.errors,
    symbols: compiled.symbols,
  };
}

// ---------------------------------------------------------------------------
// Shared Parameter Sliders (Desmos-style Auto-Discovery)
// ---------------------------------------------------------------------------

export interface MathParameterDef {
  name: string;
  value: number;
  min: number;
  max: number;
  step: number;
  animated: boolean;
  speed: number;
}

const ANGLE_PARAM_NAMES = new Set(['a', 'b', 't', 'theta', 'phi', 'alpha', 'beta', 'omega']);

export function createDefaultMathParameter(
  name: string,
  overrideValue?: number
): MathParameterDef {
  if (name === 'sx' || name === 'sy') {
    return {
      name,
      value: overrideValue ?? (name === 'sx' ? 1.35 : 0.8),
      min: 0.25,
      max: 3.0,
      step: 0.05,
      animated: false,
      speed: 0.6,
    };
  }
  if (name === 'k') {
    return {
      name,
      value: overrideValue ?? 0.35,
      min: -2.0,
      max: 2.0,
      step: 0.05,
      animated: false,
      speed: 0.7,
    };
  }
  if (ANGLE_PARAM_NAMES.has(name)) {
    return {
      name,
      value: overrideValue ?? (name === 'a' ? 0.45 : 0.0),
      min: -6.28,
      max: 6.28,
      step: 0.02,
      animated: false,
      speed: 0.8,
    };
  }
  return {
    name,
    value: overrideValue ?? 1.0,
    min: -4.0,
    max: 4.0,
    step: 0.05,
    animated: false,
    speed: 0.8,
  };
}

export function parameterValuesMap(
  params: readonly MathParameterDef[]
): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < params.length; i++) {
    out[params[i].name] = params[i].value;
  }
  return out;
}

export function syncMathParameters(
  existing: readonly MathParameterDef[],
  discoveredSymbols: readonly string[],
  valueOverrides?: Readonly<Record<string, number>>
): MathParameterDef[] {
  const byName = new Map<string, MathParameterDef>();
  for (const p of existing) byName.set(p.name, p);

  const unique = Array.from(new Set(discoveredSymbols)).sort();
  return unique.map((name) => {
    const prev = byName.get(name);
    if (prev) {
      if (valueOverrides && name in valueOverrides) {
        return { ...prev, value: valueOverrides[name] };
      }
      return prev;
    }
    return createDefaultMathParameter(name, valueOverrides?.[name]);
  });
}

// ---------------------------------------------------------------------------
// Placed 3×3 Matrix Equations & Presets
// ---------------------------------------------------------------------------

export type EquationBandMode = 'origin-distance' | 'field-magnitude';
export type ParticleForceSource = 'combined' | 'sdf-only' | 'equations-only';

export interface PlacedEquationShading {
  enabled: boolean;
  opacity: number; // 0.05 .. 0.85
  bandSpacing: number; // modulus period in world units (e.g. 0.5)
  bandMode: EquationBandMode;
  bandContrast: number; // 0.15 .. 1.0
}

export interface PlacedEquationLayers {
  bands: boolean;
  vectors: boolean;
  warpedGrid: boolean;
  folds: boolean;
  zeroCurves: boolean;
  warpStrength: number; // 0.02 .. 0.6
}

export interface PlacedMatrixEquation {
  id: string;
  name: string;
  /** Optional mathematical glyph shown inside the equation's origin medallion on canvas. */
  glyph?: string;
  visible: boolean;
  algebra: AlgebraKind;
  color: string;
  origin: [number, number];
  matrix: Matrix3x3Exprs;
  /** Optional circular bound around origin in control-plane units; null = full viewport. */
  clipRadius: number | null;
  shading: PlacedEquationShading;
  layers: PlacedEquationLayers;
}

export const EQUATION_COLOR_PALETTE: readonly string[] = [
  '#38bdf8', // sky cyan
  '#f59e0b', // telemetry amber
  '#10b981', // phosphor emerald
  '#f43f5e', // crimson rose
  '#a855f7', // ultraviolet
  '#3b82f6', // instrument cobalt
];

export type MatrixEquationPresetId =
  | 'vortex'
  | 'saddle'
  | 'spiral-sink'
  | 'cosine-wave'
  | 'nonlinear-fold'
  | 'projective-flow';

export interface MatrixEquationPresetMeta {
  id: MatrixEquationPresetId;
  label: string;
  shortLabel: string;
  description: string;
  matrix: Matrix3x3Exprs;
  defaultWarpStrength: number;
  defaultBandSpacing: number;
  defaultParams?: Record<string, number>;
}

export const MATRIX_EQUATION_PRESETS: readonly MatrixEquationPresetMeta[] = [
  {
    id: 'vortex',
    label: 'Rotation / Vortex',
    shortLabel: 'Vortex',
    description: 'Pure rotational circulation around the placed origin.',
    matrix: [
      ['0', '-1', '0'],
      ['1', '0', '0'],
      ['0', '0', '1'],
    ],
    defaultWarpStrength: 0.22,
    defaultBandSpacing: 0.5,
  },
  {
    id: 'saddle',
    label: 'Hyperbolic Saddle',
    shortLabel: 'Saddle',
    description: 'Expanding along x and contracting along y through the origin.',
    matrix: [
      ['0.85', '0', '0'],
      ['0', '-0.85', '0'],
      ['0', '0', '1'],
    ],
    defaultWarpStrength: 0.24,
    defaultBandSpacing: 0.5,
  },
  {
    id: 'spiral-sink',
    label: 'Spiral Sink',
    shortLabel: 'Spiral',
    description: 'Inward logarithmic spiral converging onto the origin.',
    matrix: [
      ['-0.35', '-0.95', '0'],
      ['0.95', '-0.35', '0'],
      ['0', '0', '1'],
    ],
    defaultWarpStrength: 0.22,
    defaultBandSpacing: 0.45,
  },
  {
    id: 'cosine-wave',
    label: 'Harmonic Wave (Col 3)',
    shortLabel: 'Cos Wave',
    description: 'Uses column-3 affine forcing cos(y) & sin(x) for periodic cells.',
    matrix: [
      ['-0.18', '0', 'cos(y)'],
      ['0', '-0.18', 'sin(x)'],
      ['0', '0', '1'],
    ],
    defaultWarpStrength: 0.28,
    defaultBandSpacing: 0.55,
  },
  {
    id: 'nonlinear-fold',
    label: 'Nonlinear Fold',
    shortLabel: 'Fold',
    description: 'Quadratic fold producing a visible det(J) = 0 crease and equilibria.',
    matrix: [
      ['-0.6*x', '0.9', '0.35*cos(a)'],
      ['0', '-0.75', '0.4*sin(x)'],
      ['0', '0', '1'],
    ],
    defaultWarpStrength: 0.3,
    defaultBandSpacing: 0.5,
    defaultParams: { a: 0.45 },
  },
  {
    id: 'projective-flow',
    label: 'Projective Homography',
    shortLabel: 'Projective',
    description: 'Non-trivial row 3 creating a rational projective field.',
    matrix: [
      ['0.9', '-0.5', '0.35'],
      ['0.5', '0.9', '-0.25'],
      ['0.18', '0', '1'],
    ],
    defaultWarpStrength: 0.2,
    defaultBandSpacing: 0.5,
  },
];

let nextEquationCounter = 1;

export interface CreatePlacedEquationOptions {
  glyph?: string;
  name?: string;
}

export function createPlacedMatrixEquation(
  indexHint: number,
  origin: [number, number] = [0, 0],
  presetId: MatrixEquationPresetId = 'nonlinear-fold',
  options?: CreatePlacedEquationOptions
): PlacedMatrixEquation {
  const preset =
    MATRIX_EQUATION_PRESETS.find((p) => p.id === presetId) ?? MATRIX_EQUATION_PRESETS[0];
  const color = EQUATION_COLOR_PALETTE[indexHint % EQUATION_COLOR_PALETTE.length];
  const id = `eq-${Date.now().toString(36)}-${nextEquationCounter++}`;
  const cleanGlyph = options?.glyph?.trim() || undefined;
  const resolvedName =
    options?.name?.trim() ||
    (cleanGlyph ? `${cleanGlyph} · ${preset.shortLabel}` : `Eq ${indexHint + 1} · ${preset.shortLabel}`);

  return {
    id,
    name: resolvedName,
    ...(cleanGlyph ? { glyph: cleanGlyph } : {}),
    visible: true,
    algebra: 'real-homogeneous-2d',
    color,
    origin: [Math.round(origin[0] * 100) / 100, Math.round(origin[1] * 100) / 100],
    matrix: cloneMatrix3x3Exprs(preset.matrix),
    clipRadius: 3.2,
    shading: {
      enabled: true,
      opacity: 0.42,
      bandSpacing: preset.defaultBandSpacing,
      bandMode: 'origin-distance',
      bandContrast: 0.72,
    },
    layers: {
      bands: true,
      vectors: true,
      warpedGrid: true,
      folds: true,
      zeroCurves: true,
      warpStrength: preset.defaultWarpStrength,
    },
  };
}

// ---------------------------------------------------------------------------
// Marching-Squares Contours (Folds det(J)=0, Nullclines F=0 & Equilibria)
// ---------------------------------------------------------------------------

export interface EquationContourSegment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface EquationContoursResult {
  foldSegments: EquationContourSegment[];
  zeroXSegments: EquationContourSegment[];
  zeroYSegments: EquationContourSegment[];
  equilibria: [number, number][];
}

function addMarchingSquareZeroSegments(
  out: EquationContourSegment[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  v00: number,
  v10: number,
  v11: number,
  v01: number
): void {
  if (
    !Number.isFinite(v00) ||
    !Number.isFinite(v10) ||
    !Number.isFinite(v11) ||
    !Number.isFinite(v01)
  ) {
    return;
  }
  const mask =
    (v00 >= 0 ? 1 : 0) |
    (v10 >= 0 ? 2 : 0) |
    (v11 >= 0 ? 4 : 0) |
    (v01 >= 0 ? 8 : 0);
  if (mask === 0 || mask === 15) return;

  const interp = (a: number, b: number, va: number, vb: number): number => {
    const denom = va - vb;
    if (Math.abs(denom) < 1e-9) return (a + b) * 0.5;
    const t = Math.max(0, Math.min(1, va / denom));
    return a + t * (b - a);
  };

  // Edge 0: bottom (00-10), Edge 1: right (10-11), Edge 2: top (11-01), Edge 3: left (01-00)
  const pts: [number, number][] = [];
  if ((v00 >= 0) !== (v10 >= 0)) pts.push([interp(x0, x1, v00, v10), y0]);
  if ((v10 >= 0) !== (v11 >= 0)) pts.push([x1, interp(y0, y1, v10, v11)]);
  if ((v11 >= 0) !== (v01 >= 0)) pts.push([interp(x1, x0, v11, v01), y1]);
  if ((v01 >= 0) !== (v00 >= 0)) pts.push([x0, interp(y1, y0, v01, v00)]);

  if (pts.length === 2) {
    out.push({ x0: pts[0][0], y0: pts[0][1], x1: pts[1][0], y1: pts[1][1] });
  } else if (pts.length === 4) {
    // Disambiguate saddle using center average
    const avg = 0.25 * (v00 + v10 + v11 + v01);
    if ((avg >= 0) === (v00 >= 0)) {
      out.push({ x0: pts[0][0], y0: pts[0][1], x1: pts[1][0], y1: pts[1][1] });
      out.push({ x0: pts[2][0], y0: pts[2][1], x1: pts[3][0], y1: pts[3][1] });
    } else {
      out.push({ x0: pts[0][0], y0: pts[0][1], x1: pts[3][0], y1: pts[3][1] });
      out.push({ x0: pts[1][0], y0: pts[1][1], x1: pts[2][0], y1: pts[2][1] });
    }
  }
}

export function extractEquationContours(
  eq: PlacedMatrixEquation,
  compiled: CompiledMatrix3x3,
  params: Readonly<Record<string, number>>,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  cols: number = 42,
  rows: number = 42
): EquationContoursResult {
  const foldSegments: EquationContourSegment[] = [];
  const zeroXSegments: EquationContourSegment[] = [];
  const zeroYSegments: EquationContourSegment[] = [];
  const equilibria: [number, number][] = [];

  if (compiled.hasErrors || (!eq.layers.folds && !eq.layers.zeroCurves)) {
    return { foldSegments, zeroXSegments, zeroYSegments, equilibria };
  }

  const backend = getAlgebraBackend(eq.algebra);
  const ox = eq.origin[0];
  const oy = eq.origin[1];
  const clipR = eq.clipRadius !== null && eq.clipRadius > 0 ? eq.clipRadius : null;

  const minX = clipR !== null ? Math.max(bounds.minX, ox - clipR) : bounds.minX;
  const maxX = clipR !== null ? Math.min(bounds.maxX, ox + clipR) : bounds.maxX;
  const minY = clipR !== null ? Math.max(bounds.minY, oy - clipR) : bounds.minY;
  const maxY = clipR !== null ? Math.min(bounds.maxY, oy + clipR) : bounds.maxY;

  if (maxX <= minX || maxY <= minY) {
    return { foldSegments, zeroXSegments, zeroYSegments, equilibria };
  }

  const nx = Math.max(8, cols);
  const ny = Math.max(8, rows);
  const dx = (maxX - minX) / nx;
  const dy = (maxY - minY) / ny;
  const stride = nx + 1;
  const total = (nx + 1) * (ny + 1);

  const fxGrid = new Float32Array(total);
  const fyGrid = new Float32Array(total);
  const horizonGrid = new Uint8Array(total);
  const clipGrid = new Uint8Array(total);
  const clipR2 = clipR !== null ? clipR * clipR : Infinity;

  for (let j = 0; j <= ny; j++) {
    const wy = minY + j * dy;
    const ly = wy - oy;
    for (let i = 0; i <= nx; i++) {
      const wx = minX + i * dx;
      const lx = wx - ox;
      const idx = j * stride + i;
      if (lx * lx + ly * ly > clipR2) {
        clipGrid[idx] = 1;
        fxGrid[idx] = NaN;
        fyGrid[idx] = NaN;
        continue;
      }
      const ev = backend.evalField(compiled, lx, ly, params);
      fxGrid[idx] = ev.vx;
      fyGrid[idx] = ev.vy;
      if (ev.nearHorizon) horizonGrid[idx] = 1;
    }
  }

  // Compute warp Jacobian determinant det(I + warpStrength * J_F) on grid nodes via central differences
  const warpDetGrid = eq.layers.folds ? new Float32Array(total) : null;
  if (warpDetGrid) {
    const ws = eq.layers.warpStrength;
    const inv2Dx = 0.5 / Math.max(dx, 1e-6);
    const inv2Dy = 0.5 / Math.max(dy, 1e-6);
    for (let j = 0; j <= ny; j++) {
      const jm = Math.max(0, j - 1);
      const jp = Math.min(ny, j + 1);
      const dySpan = (jp - jm) * dy;
      const invDy = dySpan > 1e-6 ? 1 / dySpan : inv2Dy;
      for (let i = 0; i <= nx; i++) {
        const idx = j * stride + i;
        if (clipGrid[idx] || horizonGrid[idx]) {
          warpDetGrid[idx] = NaN;
          continue;
        }
        const im = Math.max(0, i - 1);
        const ip = Math.min(nx, i + 1);
        const dxSpan = (ip - im) * dx;
        const invDx = dxSpan > 1e-6 ? 1 / dxSpan : inv2Dx;

        const idxL = j * stride + im;
        const idxR = j * stride + ip;
        const idxD = jm * stride + i;
        const idxU = jp * stride + i;

        if (clipGrid[idxL] || clipGrid[idxR] || clipGrid[idxD] || clipGrid[idxU]) {
          // Fall back to direct finite-diff sample near clip rim
          const lx = minX + i * dx - ox;
          const ly = minY + j * dy - oy;
          warpDetGrid[idx] = backend.evalSample(compiled, lx, ly, params, ws).warpDetJ;
          continue;
        }

        const j00 = (fxGrid[idxR] - fxGrid[idxL]) * invDx;
        const j01 = (fxGrid[idxU] - fxGrid[idxD]) * invDy;
        const j10 = (fyGrid[idxR] - fyGrid[idxL]) * invDx;
        const j11 = (fyGrid[idxU] - fyGrid[idxD]) * invDy;

        const w00 = 1 + ws * j00;
        const w01 = ws * j01;
        const w10 = ws * j10;
        const w11 = 1 + ws * j11;
        warpDetGrid[idx] = w00 * w11 - w01 * w10;
      }
    }
  }

  for (let j = 0; j < ny; j++) {
    const y0 = minY + j * dy;
    const y1 = y0 + dy;
    for (let i = 0; i < nx; i++) {
      const i00 = j * stride + i;
      const i10 = i00 + 1;
      const i01 = i00 + stride;
      const i11 = i01 + 1;
      if (
        clipGrid[i00] ||
        clipGrid[i10] ||
        clipGrid[i01] ||
        clipGrid[i11] ||
        horizonGrid[i00] ||
        horizonGrid[i10] ||
        horizonGrid[i01] ||
        horizonGrid[i11]
      ) {
        continue;
      }

      const x0 = minX + i * dx;
      const x1 = x0 + dx;

      if (warpDetGrid) {
        addMarchingSquareZeroSegments(
          foldSegments,
          x0,
          y0,
          x1,
          y1,
          warpDetGrid[i00],
          warpDetGrid[i10],
          warpDetGrid[i11],
          warpDetGrid[i01]
        );
      }

      if (eq.layers.zeroCurves) {
        const fx00 = fxGrid[i00];
        const fx10 = fxGrid[i10];
        const fx11 = fxGrid[i11];
        const fx01 = fxGrid[i01];
        const fy00 = fyGrid[i00];
        const fy10 = fyGrid[i10];
        const fy11 = fyGrid[i11];
        const fy01 = fyGrid[i01];

        const prevXCount = zeroXSegments.length;
        const prevYCount = zeroYSegments.length;
        addMarchingSquareZeroSegments(zeroXSegments, x0, y0, x1, y1, fx00, fx10, fx11, fx01);
        addMarchingSquareZeroSegments(zeroYSegments, x0, y0, x1, y1, fy00, fy10, fy11, fy01);

        // If both Fx=0 and Fy=0 cross this cell, refine equilibrium via damped 2D Newton
        if (zeroXSegments.length > prevXCount && zeroYSegments.length > prevYCount) {
          let ex = (x0 + x1) * 0.5;
          let ey = (y0 + y1) * 0.5;
          let converged = false;
          for (let iter = 0; iter < 5; iter++) {
            const s = backend.evalSample(compiled, ex - ox, ey - oy, params, 0);
            if (s.nearHorizon) break;
            if (s.magnitude < 1e-3) {
              converged = true;
              break;
            }
            const [[a, b], [c, d]] = s.jacobian;
            const det = a * d - b * c;
            if (Math.abs(det) < 1e-6) break;
            const stepX = -(d * s.vx - b * s.vy) / det;
            const stepY = -(-c * s.vx + a * s.vy) / det;
            ex += Math.max(-dx, Math.min(dx, stepX));
            ey += Math.max(-dy, Math.min(dy, stepY));
          }
          if (
            converged &&
            ex >= x0 - dx * 0.4 &&
            ex <= x1 + dx * 0.4 &&
            ey >= y0 - dy * 0.4 &&
            ey <= y1 + dy * 0.4
          ) {
            const dup = equilibria.some(
              (p) => Math.hypot(p[0] - ex, p[1] - ey) < Math.max(dx, dy) * 0.75
            );
            if (!dup && equilibria.length < 32) {
              equilibria.push([ex, ey]);
            }
          }
        }
      }
    }
  }

  return { foldSegments, zeroXSegments, zeroYSegments, equilibria };
}

// ---------------------------------------------------------------------------
// Particle Acceleration Contribution from Placed Matrix Equations
// ---------------------------------------------------------------------------

export function evalMatrixEquationsField2D(
  equations: readonly PlacedMatrixEquation[],
  compiledMap: ReadonlyMap<string, CompiledMatrix3x3>,
  params: Readonly<Record<string, number>>,
  wx: number,
  wy: number
): [number, number] {
  let ax = 0;
  let ay = 0;

  for (let i = 0; i < equations.length; i++) {
    const eq = equations[i];
    if (!eq.visible) continue;
    const compiled = compiledMap.get(eq.id);
    if (!compiled || compiled.hasErrors) continue;

    const lx = wx - eq.origin[0];
    const ly = wy - eq.origin[1];
    let weight = 1.0;

    if (eq.clipRadius !== null && eq.clipRadius > 0) {
      const r = Math.hypot(lx, ly);
      if (r >= eq.clipRadius) continue;
      // Smooth quintic feather over outer 18% of clip radius so particles transition smoothly
      const edgeStart = eq.clipRadius * 0.82;
      if (r > edgeStart) {
        const t = (r - edgeStart) / Math.max(eq.clipRadius - edgeStart, 1e-4);
        weight = 1 - t * t * (3 - 2 * t);
      }
    }

    const backend = getAlgebraBackend(eq.algebra);
    const ev = backend.evalField(compiled, lx, ly, params);
    if (ev.nearHorizon) continue;

    // Softly cap extreme magnitudes so rolling particles remain numerically stable
    const mag = Math.hypot(ev.vx, ev.vy);
    const soft = mag > 1e-6 ? 1 / (1 + mag / 14.0) : 1;
    const gain = 2.6 * weight * soft;
    ax += ev.vx * gain;
    ay += ev.vy * gain;
  }

  return [ax, ay];
}

// ---------------------------------------------------------------------------
// Hex Color Helper for Offscreen Modulus Band Shading
// ---------------------------------------------------------------------------

export function parseHexRgb255(hex: string): [number, number, number] {
  const clean = hex.trim().replace('#', '');
  const full = clean.length === 3 ? clean.replace(/./g, (ch) => ch + ch) : clean;
  const val = Number.parseInt(full, 16);
  if (!Number.isFinite(val) || full.length !== 6) return [56, 189, 248];
  return [(val >> 16) & 255, (val >> 8) & 255, val & 255];
}
