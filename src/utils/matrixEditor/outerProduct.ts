/**
 * Mode 1 — Outer Product Editor pure math engine (§4).
 *
 * Implements:
 * - Outer products u v^T and sums of rank-1 terms M = Σ u^(k) (v^(k))^T
 * - Symbolic expression simplification (0*v -> 0, 1*v -> v, -1*v -> -v)
 * - Per-cell breakdown strings for hover/focus inspection
 * - Pure symmetric Jacobi eigen-decomposition and 3×3 (general m×n) SVD
 * - Numerical rank detection and best rank-1 Frobenius approximation
 */

import { evaluateMatrixCell, formatMatrixNumber, isZeroCell } from './cellEval.ts';
import type {
  CellEvalContext,
  MatrixDims,
  MatrixExprs,
  OuterProductTerm,
} from './types.ts';

export interface OuterProductPreset {
  id: string;
  label: string;
  description: string;
  makeTerms: (dims: MatrixDims) => OuterProductTerm[];
}

export const OUTER_PRODUCT_PRESETS: readonly OuterProductPreset[] = [
  {
    id: 'rank1-ones',
    label: 'Rank-1 ones',
    description: 'u = v = [1, 1, 1] — uniform all-ones outer product',
    makeTerms: (dims) => [
      {
        id: 'term-1',
        u: Array.from({ length: dims.rows }, () => '1'),
        v: Array.from({ length: dims.cols }, () => '1'),
      },
    ],
  },
  {
    id: 'proj-x',
    label: 'Projection onto x',
    description: 'u = v = [1, 0, 0] — orthogonal projector onto the first axis',
    makeTerms: (dims) => [
      {
        id: 'term-1',
        u: Array.from({ length: dims.rows }, (_, i) => (i === 0 ? '1' : '0')),
        v: Array.from({ length: dims.cols }, (_, j) => (j === 0 ? '1' : '0')),
      },
    ],
  },
];

export function createBlankOuterProductTerm(
  dims: MatrixDims,
  id: string = 'term-1'
): OuterProductTerm {
  return {
    id,
    u: Array.from({ length: dims.rows }, () => '0'),
    v: Array.from({ length: dims.cols }, () => '0'),
  };
}

function parsePlainNumber(raw: string): number | null {
  const t = raw.trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * Returns true if an expression needs outer parentheses when used as a multiplicative factor.
 */
function needsFactorParens(expr: string): boolean {
  const t = expr.trim();
  if (!t) return false;
  // Simple identifier, number, or single function call without top-level +/-
  let depth = 0;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    else if (depth === 0 && i > 0 && (ch === '+' || ch === '-')) {
      // Ignore exponent sign like 1e-5
      const prev = t[i - 1];
      if ((prev === 'e' || prev === 'E') && /\d/.test(t[i - 2] ?? '')) continue;
      return true;
    }
  }
  return false;
}

function wrapFactor(expr: string): string {
  const t = expr.trim();
  if (needsFactorParens(t) || t.startsWith('-')) {
    return `(${t})`;
  }
  return t;
}

function negateExpressionString(expr: string): string {
  const t = expr.trim();
  const num = parsePlainNumber(t);
  if (num !== null) {
    return formatMatrixNumber(-num);
  }
  if (t.startsWith('-') && !needsFactorParens(t.slice(1))) {
    return t.slice(1).trim();
  }
  if (needsFactorParens(t)) {
    return `-(${t})`;
  }
  return `-${t}`;
}

/**
 * Builds a clean, simplified expression string for the product u_i * v_j (§4.2).
 */
export function simplifyProductExpr(uRaw: string, vRaw: string): string {
  const u = uRaw.trim();
  const v = vRaw.trim();
  if (!u || !v) return '';

  const uNum = parsePlainNumber(u);
  const vNum = parsePlainNumber(v);

  if (uNum !== null && Math.abs(uNum) < 1e-12) return '0';
  if (vNum !== null && Math.abs(vNum) < 1e-12) return '0';

  if (uNum !== null && vNum !== null) {
    return formatMatrixNumber(uNum * vNum);
  }

  if (uNum !== null) {
    if (Math.abs(uNum - 1) < 1e-12) return v;
    if (Math.abs(uNum + 1) < 1e-12) return negateExpressionString(v);
    return `${formatMatrixNumber(uNum)}*${wrapFactor(v)}`;
  }

  if (vNum !== null) {
    if (Math.abs(vNum - 1) < 1e-12) return u;
    if (Math.abs(vNum + 1) < 1e-12) return negateExpressionString(u);
    return `${wrapFactor(u)}*${formatMatrixNumber(vNum)}`;
  }

  return `${wrapFactor(u)}*${wrapFactor(v)}`;
}

/**
 * Combines a list of product terms for cell (r, c) into a single simplified expression.
 */
export function combineProductSummands(products: readonly string[]): string {
  const nonZero: string[] = [];
  let numericSum = 0;
  let hasNumeric = false;
  let allNumeric = true;

  for (const p of products) {
    const t = p.trim();
    if (!t) return '';
    const num = parsePlainNumber(t);
    if (num !== null) {
      if (Math.abs(num) >= 1e-12) {
        numericSum += num;
        hasNumeric = true;
      }
    } else {
      allNumeric = false;
      nonZero.push(t);
    }
  }

  if (allNumeric) {
    return hasNumeric ? formatMatrixNumber(numericSum) : '0';
  }

  const parts: string[] = [];
  if (hasNumeric && Math.abs(numericSum) >= 1e-12) {
    parts.push(formatMatrixNumber(numericSum));
  }
  parts.push(...nonZero);

  if (parts.length === 0) return '0';

  let acc = parts[0];
  for (let i = 1; i < parts.length; i++) {
    const term = parts[i];
    if (term.startsWith('-')) {
      acc += ` - ${term.slice(1).trim()}`;
    } else {
      acc += ` + ${term}`;
    }
  }
  return acc;
}

/**
 * Computes the matrix M = Σ_k u^(k) (v^(k))^T as expression strings.
 */
export function combineOuterProductTerms(
  terms: readonly OuterProductTerm[],
  dims: MatrixDims
): MatrixExprs {
  const out: MatrixExprs = [];
  for (let r = 0; r < dims.rows; r++) {
    const row: string[] = [];
    for (let c = 0; c < dims.cols; c++) {
      if (terms.length === 0) {
        row.push('0');
        continue;
      }
      const products = terms.map((term) =>
        simplifyProductExpr(term.u[r] ?? '0', term.v[c] ?? '0')
      );
      row.push(combineProductSummands(products));
    }
    out.push(row);
  }
  return out;
}

const SUBSCRIPT_DIGITS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];
function sub(n: number): string {
  return String(n)
    .split('')
    .map((c) => SUBSCRIPT_DIGITS[Number(c)] ?? c)
    .join('');
}

/**
 * Produces a human-readable breakdown for hovering/focusing cell (r, c), e.g.
 * `M₂₃ = u₂·v₃ = 0·0.5 = 0` or `M₂₃ = 0·0.5 + 1·2 = 2`.
 */
export function computeOuterProductCellBreakdown(
  terms: readonly OuterProductTerm[],
  row: number,
  col: number,
  evalCtx: CellEvalContext
): string {
  const cellName = `M${sub(row + 1)}${sub(col + 1)}`;
  if (terms.length === 0) return `${cellName} = 0`;

  const pairStrings = terms.map((t) => `${(t.u[row] ?? '0').trim()}·${(t.v[col] ?? '0').trim()}`);
  const combinedExpr = combineProductSummands(
    terms.map((t) => simplifyProductExpr(t.u[row] ?? '0', t.v[col] ?? '0'))
  );
  const evalRes = evaluateMatrixCell(combinedExpr, evalCtx);
  const resultDisplay =
    evalRes.kind === 'number'
      ? formatMatrixNumber(evalRes.value)
      : evalRes.kind === 'symbolic'
        ? evalRes.value !== null
          ? `${combinedExpr} (≈ ${formatMatrixNumber(evalRes.value)})`
          : combinedExpr
        : combinedExpr;

  if (terms.length === 1) {
    return `${cellName} = u${sub(row + 1)}·v${sub(col + 1)} = ${pairStrings[0]} = ${resultDisplay}`;
  }
  return `${cellName} = ${pairStrings.join(' + ')} = ${resultDisplay}`;
}

// ---------------------------------------------------------------------------
// Pure Symmetric Jacobi Eigen-Decomposition & SVD (§4.5)
// ---------------------------------------------------------------------------

export interface SymmetricEigenResult {
  eigenvalues: number[];
  /** Columns of `eigenvectors` are unit eigenvectors: eigenvectors[row][k]. */
  eigenvectors: number[][];
}

/**
 * Jacobi eigenvalue algorithm for small real symmetric n×n matrices (n ≤ 8).
 * Returns eigenvalues sorted in descending order with orthonormal eigenvectors.
 */
export function jacobiEigenSymmetric(
  symmetricA: readonly (readonly number[])[],
  maxSweeps: number = 60
): SymmetricEigenResult {
  const n = symmetricA.length;
  const A: number[][] = symmetricA.map((row) => row.slice());
  const V: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))
  );

  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let maxOffDiag = 0;
    let p = 0;
    let q = 1;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const aij = Math.abs(A[i][j]);
        if (aij > maxOffDiag) {
          maxOffDiag = aij;
          p = i;
          q = j;
        }
      }
    }
    if (maxOffDiag <= 1e-15) break;

    const app = A[p][p];
    const aqq = A[q][q];
    const apq = A[p][q];

    const tau = (aqq - app) / (2 * apq);
    const t =
      tau >= 0
        ? 1 / (tau + Math.sqrt(1 + tau * tau))
        : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    A[p][p] = app - t * apq;
    A[q][q] = aqq + t * apq;
    A[p][q] = 0;
    A[q][p] = 0;

    for (let r = 0; r < n; r++) {
      if (r === p || r === q) continue;
      const arp = A[r][p];
      const arq = A[r][q];
      A[r][p] = c * arp - s * arq;
      A[p][r] = A[r][p];
      A[r][q] = s * arp + c * arq;
      A[q][r] = A[r][q];
    }

    for (let r = 0; r < n; r++) {
      const vrp = V[r][p];
      const vrq = V[r][q];
      V[r][p] = c * vrp - s * vrq;
      V[r][q] = s * vrp + c * vrq;
    }
  }

  const indices = Array.from({ length: n }, (_, i) => i).sort((i, j) => A[j][j] - A[i][i]);
  const eigenvalues = indices.map((idx) => A[idx][idx]);
  const eigenvectors = Array.from({ length: n }, (_, r) =>
    indices.map((idx) => V[r][idx])
  );

  return { eigenvalues, eigenvectors };
}

export interface MatrixSvdResult {
  /** Left singular vectors a_k (each length m), ordered by descending sigma_k. */
  leftVectors: number[][];
  /** Singular values sigma_k >= 0, length = min(m, n), descending. */
  singularValues: number[];
  /** Right singular vectors b_k (each length n), ordered by descending sigma_k. */
  rightVectors: number[][];
  /** Numerical rank with tolerance max(m, n) * 1e-9 * sigma_max. */
  rank: number;
  /** Tolerance used for rank determination. */
  tol: number;
}

/**
 * Computes the thin SVD M = Σ σ_k a_k b_k^T for an m×n numeric matrix (m, n ≤ 8)
 * via Jacobi eigen-decomposition of M^T M (or M M^T when m < n).
 *
 * Sign convention (§4.5): the largest-magnitude component of each a_k is positive.
 */
export function computeMatrixSvd(M: readonly (readonly number[])[]): MatrixSvdResult {
  const rows = M.length;
  const cols = M[0]?.length ?? 0;
  const kMax = Math.min(rows, cols);

  if (rows === 0 || cols === 0) {
    return { leftVectors: [], singularValues: [], rightVectors: [], rank: 0, tol: 0 };
  }

  // Compute G = M^T M (cols × cols)
  const G: number[][] = Array.from({ length: cols }, (_, i) =>
    Array.from({ length: cols }, (_, j) => {
      let sum = 0;
      for (let r = 0; r < rows; r++) {
        sum += M[r][i] * M[r][j];
      }
      return sum;
    })
  );

  const { eigenvalues, eigenvectors } = jacobiEigenSymmetric(G);

  const singularValues: number[] = [];
  const rightVectors: number[][] = [];
  const leftVectors: number[][] = [];

  for (let k = 0; k < kMax; k++) {
    const lam = Math.max(0, eigenvalues[k] ?? 0);
    const sigma = Math.sqrt(lam);
    const b = Array.from({ length: cols }, (_, j) => eigenvectors[j][k]);
    singularValues.push(sigma);
    rightVectors.push(b);
  }

  const sigmaMax = singularValues[0] ?? 0;
  const tol = Math.max(rows, cols) * 1e-9 * sigmaMax;

  let rank = 0;
  for (let k = 0; k < kMax; k++) {
    const sigma = singularValues[k];
    if (sigma > tol && sigma > 1e-15) {
      rank++;
      // a_k = (M b_k) / sigma
      const a = Array.from({ length: rows }, (_, r) => {
        let sum = 0;
        for (let c = 0; c < cols; c++) {
          sum += M[r][c] * rightVectors[k][c];
        }
        return sum / sigma;
      });
      // Normalize a_k cleanly
      const normA = Math.hypot(...a);
      if (normA > 1e-15) {
        for (let r = 0; r < rows; r++) a[r] /= normA;
      }
      // Sign convention: make largest-magnitude component of a_k positive, flipping both a_k and b_k
      let maxIdx = 0;
      for (let r = 1; r < rows; r++) {
        if (Math.abs(a[r]) > Math.abs(a[maxIdx])) maxIdx = r;
      }
      if (a[maxIdx] < 0) {
        for (let r = 0; r < rows; r++) a[r] = -a[r];
        for (let c = 0; c < cols; c++) rightVectors[k][c] = -rightVectors[k][c];
      }
      leftVectors.push(a);
    } else {
      leftVectors.push(Array.from({ length: rows }, () => 0));
    }
  }

  return { leftVectors, singularValues, rightVectors, rank, tol };
}

export function computeMatrixRank(M: readonly (readonly number[])[]): number {
  return computeMatrixSvd(M).rank;
}

/**
 * Factors a rank-1 numeric matrix T into formatted vectors (u, v) while minimizing
 * formatted reconstruction error (preferring exact short decimal factors via pivot
 * factoring over irrational sqrt(sigma) splits). Preserves the sign convention that
 * the largest-magnitude component of u is positive.
 */
function factorRank1MatrixClean(
  T: readonly (readonly number[])[],
  fallbackU: readonly number[],
  fallbackV: readonly number[],
  id: string
): OuterProductTerm {
  const rows = T.length;
  const cols = T[0]?.length ?? 0;

  let maxAbs = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = Math.abs(T[r][c]);
      if (a > maxAbs) maxAbs = a;
    }
  }

  if (maxAbs < 1e-12) {
    return createBlankOuterProductTerm({ rows, cols }, id);
  }

  const normalizeSign = (uNum: number[], vNum: number[]) => {
    let maxIdx = 0;
    for (let r = 1; r < uNum.length; r++) {
      if (Math.abs(uNum[r]) > Math.abs(uNum[maxIdx])) maxIdx = r;
    }
    if (uNum[maxIdx] < 0) {
      for (let r = 0; r < uNum.length; r++) uNum[r] = -uNum[r];
      for (let c = 0; c < vNum.length; c++) vNum[c] = -vNum[c];
    }
  };

  interface Candidate {
    u: string[];
    v: string[];
    maxRelErr: number;
    totalLen: number;
  }

  const evaluateCandidate = (rawU: readonly number[], rawV: readonly number[]): Candidate => {
    const uNum = rawU.slice();
    const vNum = rawV.slice();
    normalizeSign(uNum, vNum);
    const u = uNum.map((val) => formatMatrixNumber(val));
    const v = vNum.map((val) => formatMatrixNumber(val));
    const uParsed = u.map(Number);
    const vParsed = v.map(Number);

    let maxErr = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const err = Math.abs(uParsed[r] * vParsed[c] - T[r][c]);
        if (err > maxErr) maxErr = err;
      }
    }
    const maxRelErr = maxErr / maxAbs;
    let totalLen = 0;
    for (const s of u) totalLen += s.length;
    for (const s of v) totalLen += s.length;
    return { u, v, maxRelErr, totalLen };
  };

  const isBetter = (cand: Candidate, cur: Candidate): boolean => {
    const candExact = cand.maxRelErr <= 1e-9;
    const curExact = cur.maxRelErr <= 1e-9;
    if (candExact && !curExact) return true;
    if (!candExact && curExact) return false;
    if (candExact && curExact) {
      if (cand.totalLen !== cur.totalLen) return cand.totalLen < cur.totalLen;
      return cand.maxRelErr < cur.maxRelErr;
    }
    if (Math.abs(cand.maxRelErr - cur.maxRelErr) > 1e-7) {
      return cand.maxRelErr < cur.maxRelErr;
    }
    return cand.totalLen < cur.totalLen;
  };

  let best = evaluateCandidate(fallbackU, fallbackV);
  const pivotThreshold = maxAbs * 1e-6;

  for (let pr = 0; pr < rows; pr++) {
    for (let pc = 0; pc < cols; pc++) {
      const pivot = T[pr][pc];
      if (Math.abs(pivot) < pivotThreshold) continue;

      const uA = Array.from({ length: rows }, (_, r) => T[r][pc]);
      const vA = Array.from({ length: cols }, (_, c) => T[pr][c] / pivot);
      const candA = evaluateCandidate(uA, vA);
      if (isBetter(candA, best)) best = candA;

      const uB = Array.from({ length: rows }, (_, r) => T[r][pc] / pivot);
      const vB = Array.from({ length: cols }, (_, c) => T[pr][c]);
      const candB = evaluateCandidate(uB, vB);
      if (isBetter(candB, best)) best = candB;
    }
  }

  return { id, u: best.u, v: best.v };
}

/**
 * Exact outer-product decomposition via SVD (with exact clean pivot factoring for
 * each rank-1 term so clean decimal/rational rank-1 matrices round-trip without
 * sqrt rounding artifacts) (§4.4).
 */
export function decomposeMatrixToOuterProducts(
  M: readonly (readonly number[])[]
): { terms: OuterProductTerm[]; rank: number; svd: MatrixSvdResult } {
  const rows = M.length;
  const cols = M[0]?.length ?? 0;
  const svd = computeMatrixSvd(M);

  if (svd.rank === 0) {
    return {
      terms: [createBlankOuterProductTerm({ rows, cols }, 'term-1')],
      rank: 0,
      svd,
    };
  }

  if (svd.rank === 1) {
    const scale = Math.sqrt(svd.singularValues[0]);
    const fallbackU = svd.leftVectors[0].map((val) => val * scale);
    const fallbackV = svd.rightVectors[0].map((val) => val * scale);
    return {
      terms: [factorRank1MatrixClean(M, fallbackU, fallbackV, 'term-1')],
      rank: 1,
      svd,
    };
  }

  const terms: OuterProductTerm[] = [];
  for (let k = 0; k < svd.rank; k++) {
    const sigma = svd.singularValues[k];
    const scale = Math.sqrt(sigma);
    const a = svd.leftVectors[k];
    const b = svd.rightVectors[k];
    const termMatrix = Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, c) => sigma * a[r] * b[c])
    );
    const fallbackU = a.map((val) => val * scale);
    const fallbackV = b.map((val) => val * scale);
    terms.push(factorRank1MatrixClean(termMatrix, fallbackU, fallbackV, `term-${k + 1}`));
  }

  return { terms, rank: svd.rank, svd };
}

export interface Rank1ApproximationResult {
  term: OuterProductTerm;
  matrix: MatrixExprs;
  numericMatrix: number[][];
  frobeniusError: number;
  svd: MatrixSvdResult;
}

/**
 * Computes the best rank-1 approximation σ₁ a₁ b₁ᵀ and its exact Frobenius error
 * ||M - M_1||_F = sqrt(σ₂² + σ₃² + …) (§4.4).
 */
export function computeRank1Approximation(
  M: readonly (readonly number[])[]
): Rank1ApproximationResult {
  const rows = M.length;
  const cols = M[0]?.length ?? 0;
  const svd = computeMatrixSvd(M);

  if (svd.rank === 0 || svd.singularValues.length === 0) {
    const blank = createBlankOuterProductTerm({ rows, cols }, 'term-1');
    return {
      term: blank,
      matrix: Array.from({ length: rows }, () => Array.from({ length: cols }, () => '0')),
      numericMatrix: Array.from({ length: rows }, () => Array.from({ length: cols }, () => 0)),
      frobeniusError: 0,
      svd,
    };
  }

  const sigma1 = svd.singularValues[0];
  const scale = Math.sqrt(sigma1);
  const a1 = svd.leftVectors[0];
  const b1 = svd.rightVectors[0];

  const numericMatrix: number[][] = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => sigma1 * a1[r] * b1[c])
  );
  const term = factorRank1MatrixClean(
    svd.rank === 1 ? M : numericMatrix,
    a1.map((val) => val * scale),
    b1.map((val) => val * scale),
    'term-1'
  );
  const matrix: MatrixExprs = (svd.rank === 1 ? M : numericMatrix).map((row) =>
    row.map((val) => formatMatrixNumber(val))
  );

  let tailSq = 0;
  for (let k = 1; k < svd.singularValues.length; k++) {
    const s = svd.singularValues[k];
    tailSq += s * s;
  }

  return {
    term,
    matrix,
    numericMatrix,
    frobeniusError: Math.sqrt(tailSq),
    svd,
  };
}

/**
 * Checks whether an OuterProductTerm contains all-zero vectors.
 */
export function isBlankOuterProductTerm(term: OuterProductTerm): boolean {
  return term.u.every((e) => isZeroCell(e)) && term.v.every((e) => isZeroCell(e));
}
