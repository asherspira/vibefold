/**
 * Expression-matrix algebraic operations & live preview statistics (§2.2, §6, §7.6).
 */

import {
  determinantMat3,
  eigenvaluesMat3,
  formatEigenvaluesMat3,
  invertMat3,
  type Mat3RowMajor,
} from '../catastropheEquations.ts';
import { evaluateMatrixGrid, formatMatrixNumber, isZeroCell } from './cellEval.ts';
import { computeProbabilityStats, type ProbabilityStats } from './matrixGraph.ts';
import { computeMatrixRank } from './outerProduct.ts';
import type { CellEvalContext, MatrixDims, MatrixExprs } from './types.ts';

export function createIdentityExprs(dims: MatrixDims): MatrixExprs {
  return Array.from({ length: dims.rows }, (_, r) =>
    Array.from({ length: dims.cols }, (_, c) => (r === c ? '1' : '0'))
  );
}

export function createZeroExprs(dims: MatrixDims): MatrixExprs {
  return Array.from({ length: dims.rows }, () =>
    Array.from({ length: dims.cols }, () => '0')
  );
}

export function transposeMatrixExprs(cells: MatrixExprs): MatrixExprs {
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  return Array.from({ length: cols }, (_, c) =>
    Array.from({ length: rows }, (_, r) => cells[r][c])
  );
}

function negateSingleCellExpr(raw: string): string {
  const t = raw.trim();
  if (!t) return '';
  if (isZeroCell(t)) return '0';
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(t)) {
    const n = Number(t);
    if (Number.isFinite(n)) return formatMatrixNumber(-n);
  }
  // Check if stripping a single leading minus is safe (no top-level +/- after index 0)
  if (t.startsWith('-')) {
    const rest = t.slice(1).trim();
    let depth = 0;
    let hasTopAddSub = false;
    for (let i = 0; i < rest.length; i++) {
      const ch = rest[i];
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
      else if (depth === 0 && i > 0 && (ch === '+' || ch === '-')) {
        hasTopAddSub = true;
        break;
      }
    }
    if (!hasTopAddSub) {
      if (rest.startsWith('(') && rest.endsWith(')')) {
        return rest.slice(1, -1).trim();
      }
      return rest;
    }
  }
  // Check if wrapping is needed
  let depth = 0;
  let needsParens = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    else if (depth === 0 && i > 0 && (ch === '+' || ch === '-')) {
      needsParens = true;
      break;
    }
  }
  return needsParens ? `-(${t})` : `-${t}`;
}

export function negateMatrixExprs(cells: MatrixExprs): MatrixExprs {
  return cells.map((row) => row.map((cell) => negateSingleCellExpr(cell)));
}

export function computeDeterminantNumeric(M: readonly (readonly number[])[]): number | null {
  const n = M.length;
  if (n === 0 || M.some((r) => r.length !== n)) return null;
  if (n === 1) return M[0][0];
  if (n === 2) return M[0][0] * M[1][1] - M[0][1] * M[1][0];
  if (n === 3) {
    const flat: Mat3RowMajor = [
      M[0][0], M[0][1], M[0][2],
      M[1][0], M[1][1], M[1][2],
      M[2][0], M[2][1], M[2][2],
    ];
    return determinantMat3(flat);
  }
  // Bareiss / Gaussian elimination with partial pivoting for general n×n
  const A = M.map((r) => r.slice());
  let sign = 1;
  for (let k = 0; k < n; k++) {
    let pivotRow = k;
    for (let i = k + 1; i < n; i++) {
      if (Math.abs(A[i][k]) > Math.abs(A[pivotRow][k])) pivotRow = i;
    }
    if (Math.abs(A[pivotRow][k]) < 1e-15) return 0;
    if (pivotRow !== k) {
      [A[k], A[pivotRow]] = [A[pivotRow], A[k]];
      sign = -sign;
    }
    for (let i = k + 1; i < n; i++) {
      const factor = A[i][k] / A[k][k];
      for (let j = k + 1; j < n; j++) {
        A[i][j] -= factor * A[k][j];
      }
    }
  }
  let det = sign;
  for (let i = 0; i < n; i++) det *= A[i][i];
  return det;
}

export function computeTraceNumeric(M: readonly (readonly number[])[]): number | null {
  const n = M.length;
  if (n === 0 || M.some((r) => r.length !== n)) return null;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += M[i][i];
  return sum;
}

export interface InvertCapability {
  canInvert: boolean;
  reason: string | null;
}

/**
 * Checks whether Grid Mode Invert is enabled (§6):
 * Enabled only when every cell is purely numeric (no symbolic parameters/coords)
 * and |det| > 1e-12.
 */
export function checkInvertCapability(
  cells: MatrixExprs,
  evalCtx: CellEvalContext
): InvertCapability {
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  if (rows !== cols || rows === 0) {
    return { canInvert: false, reason: 'Only square matrices can be inverted' };
  }
  const evaluated = evaluateMatrixGrid(cells, evalCtx);
  if (evaluated.hasErrors) {
    return { canInvert: false, reason: 'Fix invalid cells before inverting' };
  }
  if (evaluated.hasSymbolic) {
    return {
      canInvert: false,
      reason: 'Inverse of symbolic matrices not supported in v1',
    };
  }
  if (!evaluated.numeric) {
    return { canInvert: false, reason: 'Matrix cannot be evaluated numerically' };
  }
  const det = computeDeterminantNumeric(evaluated.numeric);
  if (det === null || !Number.isFinite(det) || Math.abs(det) <= 1e-12) {
    return { canInvert: false, reason: 'Matrix is singular (|det| ≤ 1e-12)' };
  }
  return { canInvert: true, reason: null };
}

/**
 * Inverts a purely numeric square expression matrix, returning formatted numeric strings (§6).
 */
export function invertNumericMatrixExprs(
  cells: MatrixExprs,
  evalCtx: CellEvalContext
): { ok: true; cells: MatrixExprs } | { ok: false; reason: string } {
  const cap = checkInvertCapability(cells, evalCtx);
  if (!cap.canInvert) {
    return { ok: false, reason: cap.reason ?? 'Cannot invert matrix' };
  }

  const evaluated = evaluateMatrixGrid(cells, evalCtx);
  const M = evaluated.numeric!;
  const n = M.length;

  if (n === 3) {
    const flat: Mat3RowMajor = [
      M[0][0], M[0][1], M[0][2],
      M[1][0], M[1][1], M[1][2],
      M[2][0], M[2][1], M[2][2],
    ];
    const invRes = invertMat3(flat);
    if (!invRes) {
      return { ok: false, reason: 'Matrix is singular' };
    }
    const inv = invRes.inv;
    return {
      ok: true,
      cells: [
        [formatMatrixNumber(inv[0]), formatMatrixNumber(inv[1]), formatMatrixNumber(inv[2])],
        [formatMatrixNumber(inv[3]), formatMatrixNumber(inv[4]), formatMatrixNumber(inv[5])],
        [formatMatrixNumber(inv[6]), formatMatrixNumber(inv[7]), formatMatrixNumber(inv[8])],
      ],
    };
  }

  if (n === 2) {
    const det = M[0][0] * M[1][1] - M[0][1] * M[1][0];
    if (Math.abs(det) <= 1e-12) return { ok: false, reason: 'Matrix is singular' };
    return {
      ok: true,
      cells: [
        [formatMatrixNumber(M[1][1] / det), formatMatrixNumber(-M[0][1] / det)],
        [formatMatrixNumber(-M[1][0] / det), formatMatrixNumber(M[0][0] / det)],
      ],
    };
  }

  // Gauss-Jordan elimination for general n×n
  const aug = M.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(aug[r][col]) > Math.abs(aug[pivot][col])) pivot = r;
    }
    if (Math.abs(aug[pivot][col]) <= 1e-12) {
      return { ok: false, reason: 'Matrix is singular' };
    }
    if (pivot !== col) [aug[col], aug[pivot]] = [aug[pivot], aug[col]];
    const diag = aug[col][col];
    for (let j = 0; j < 2 * n; j++) aug[col][j] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      for (let j = 0; j < 2 * n; j++) aug[r][j] -= factor * aug[col][j];
    }
  }
  return {
    ok: true,
    cells: aug.map((row) => row.slice(n).map((v) => formatMatrixNumber(v))),
  };
}

export interface MatrixPreviewStats {
  hasErrors: boolean;
  hasSymbolic: boolean;
  hasCoords: boolean;
  det: number | null;
  trace: number | null;
  rank: number | null;
  eigenvaluesLabel: string;
  probabilityBadges: string[];
  probStats: ProbabilityStats;
}

/**
 * Computes all live preview summary stats for the right-hand preview pane (§2.2 & §7.6).
 */
export function computeMatrixPreviewStats(
  cells: MatrixExprs,
  evalCtx: CellEvalContext
): MatrixPreviewStats {
  const evaluated = evaluateMatrixGrid(cells, evalCtx);
  const probStats = computeProbabilityStats(cells, evalCtx);

  if (evaluated.hasErrors || !evaluated.numeric) {
    return {
      hasErrors: evaluated.hasErrors,
      hasSymbolic: evaluated.hasSymbolic,
      hasCoords: evaluated.hasCoords,
      det: null,
      trace: null,
      rank: null,
      eigenvaluesLabel: '—',
      probabilityBadges: [],
      probStats,
    };
  }

  const M = evaluated.numeric;
  const det = computeDeterminantNumeric(M);
  const trace = computeTraceNumeric(M);
  const rank = computeMatrixRank(M);

  let eigenvaluesLabel = '—';
  if (M.length === 3 && M[0].length === 3) {
    const flat: Mat3RowMajor = [
      M[0][0], M[0][1], M[0][2],
      M[1][0], M[1][1], M[1][2],
      M[2][0], M[2][1], M[2][2],
    ];
    eigenvaluesLabel = formatEigenvaluesMat3(eigenvaluesMat3(flat));
  }

  const probabilityBadges: string[] = [];
  if (probStats.isJointDistribution) probabilityBadges.push('Joint distribution');
  if (probStats.isColumnStochastic) probabilityBadges.push('Column-stochastic');
  if (probStats.isRowStochastic) probabilityBadges.push('Row-stochastic');

  return {
    hasErrors: false,
    hasSymbolic: evaluated.hasSymbolic,
    hasCoords: evaluated.hasCoords,
    det,
    trace,
    rank,
    eigenvaluesLabel,
    probabilityBadges,
    probStats,
  };
}
