/**
 * Mode 4 — Math3ma Weighted Bipartite Graph & Probability Overlay pure logic (§7).
 *
 * Follows Tai-Danae Bradley's "Viewing Matrices & Probability as Graphs":
 * - Row vertices X = {x_1..x_m} (left, green) and column vertices Y = {y_1..y_n} (right, pink).
 * - Undirected weighted edge x_i — y_j carries weight M_ij; zero entries are omitted.
 * - Joint probability overlay computes marginals, validity checks, conditionals,
 *   and normalization to a joint distribution, plus stochastic status flags.
 */

import { evaluateMatrixGrid, formatMatrixNumber, isZeroCell } from './cellEval.ts';
import type {
  CellEvalContext,
  CellEvalResult,
  MatrixAxisLabels,
  MatrixExprs,
} from './types.ts';

export type BipartiteEdgePolarity = 'positive' | 'negative' | 'symbolic' | 'error';

export interface BipartiteNode {
  kind: 'row' | 'col';
  index: number;
  label: string;
}

export interface BipartiteEdge {
  row: number;
  col: number;
  expr: string;
  evalResult: CellEvalResult;
  numericValue: number | null;
  polarity: BipartiteEdgePolarity;
  /** Stroke width scaled into [1, 4] relative to the largest magnitude edge. */
  strokeWidth: number;
  isZero: boolean;
}

export interface BipartiteGraphData {
  rowNodes: BipartiteNode[];
  colNodes: BipartiteNode[];
  /** Non-zero edges drawn by default (Math3ma convention). */
  edges: BipartiteEdge[];
  /** Zero edges omitted by default, available as ghost edges on hover or toggle. */
  ghostEdges: BipartiteEdge[];
  maxAbsWeight: number;
}

export function matrixToBipartiteGraph(
  cells: MatrixExprs,
  labels: MatrixAxisLabels,
  evalCtx: CellEvalContext
): BipartiteGraphData {
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  const evaluated = evaluateMatrixGrid(cells, evalCtx);

  const rowNodes: BipartiteNode[] = Array.from({ length: rows }, (_, i) => ({
    kind: 'row',
    index: i,
    label: labels.rows[i] ?? `x${i + 1}`,
  }));

  const colNodes: BipartiteNode[] = Array.from({ length: cols }, (_, j) => ({
    kind: 'col',
    index: j,
    label: labels.cols[j] ?? `y${j + 1}`,
  }));

  let maxAbsWeight = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const res = evaluated.results[r][c];
      if (res.kind === 'number') {
        const av = Math.abs(res.value);
        if (av > maxAbsWeight) maxAbsWeight = av;
      } else if (res.kind === 'symbolic' && res.value !== null) {
        const av = Math.abs(res.value);
        if (av > maxAbsWeight) maxAbsWeight = av;
      }
    }
  }

  const edges: BipartiteEdge[] = [];
  const ghostEdges: BipartiteEdge[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const expr = cells[r][c];
      const evalResult = evaluated.results[r][c];
      const zero = isZeroCell(expr, evalResult);

      let numericValue: number | null = null;
      let polarity: BipartiteEdgePolarity = 'positive';

      if (evalResult.kind === 'error') {
        polarity = 'error';
      } else if (evalResult.kind === 'symbolic') {
        polarity = 'symbolic';
        numericValue = evalResult.value;
      } else {
        numericValue = evalResult.value;
        polarity = evalResult.value < 0 ? 'negative' : 'positive';
      }

      const mag = numericValue !== null ? Math.abs(numericValue) : maxAbsWeight * 0.5;
      const ratio = maxAbsWeight > 1e-12 ? Math.min(1, mag / maxAbsWeight) : 0;
      const strokeWidth = zero ? 1 : 1 + ratio * 3;

      const edge: BipartiteEdge = {
        row: r,
        col: c,
        expr,
        evalResult,
        numericValue,
        polarity,
        strokeWidth,
        isZero: zero,
      };

      if (zero) {
        ghostEdges.push(edge);
      } else {
        edges.push(edge);
      }
    }
  }

  return {
    rowNodes,
    colNodes,
    edges,
    ghostEdges,
    maxAbsWeight,
  };
}

export interface ProbabilityStats {
  available: boolean;
  rowMarginals: (number | null)[];
  colMarginals: (number | null)[];
  totalSum: number | null;
  hasNegative: boolean;
  negativeEntries: { row: number; col: number; value: number }[];
  isJointDistribution: boolean;
  jointIssues: string[];
  isColumnStochastic: boolean;
  isRowStochastic: boolean;
  canNormalizeJoint: boolean;
  normalizeDisabledReason: string | null;
}

const PROB_TOL = 1e-9;

export function computeProbabilityStats(
  cells: MatrixExprs,
  evalCtx: CellEvalContext
): ProbabilityStats {
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  const evaluated = evaluateMatrixGrid(cells, evalCtx);

  if (!evaluated.numeric) {
    return {
      available: false,
      rowMarginals: Array.from({ length: rows }, () => null),
      colMarginals: Array.from({ length: cols }, () => null),
      totalSum: null,
      hasNegative: false,
      negativeEntries: [],
      isJointDistribution: false,
      jointIssues: ['Matrix has unevaluable entries'],
      isColumnStochastic: false,
      isRowStochastic: false,
      canNormalizeJoint: false,
      normalizeDisabledReason: 'Fix invalid entries before normalizing',
    };
  }

  const M = evaluated.numeric;
  const rowMarginals = new Array<number>(rows).fill(0);
  const colMarginals = new Array<number>(cols).fill(0);
  const negativeEntries: { row: number; col: number; value: number }[] = [];
  let totalSum = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = M[r][c];
      rowMarginals[r] += v;
      colMarginals[c] += v;
      totalSum += v;
      if (v < -PROB_TOL) {
        negativeEntries.push({ row: r, col: c, value: v });
      }
    }
  }

  const hasNegative = negativeEntries.length > 0;
  const jointIssues: string[] = [];

  for (const neg of negativeEntries) {
    jointIssues.push(`negative entry at (${neg.row + 1},${neg.col + 1})`);
  }
  if (Math.abs(totalSum - 1) > PROB_TOL) {
    jointIssues.push(`entries sum to ${formatMatrixNumber(totalSum)}`);
  }

  const isJointDistribution = !hasNegative && Math.abs(totalSum - 1) <= PROB_TOL;
  const isColumnStochastic =
    !hasNegative &&
    cols > 0 &&
    colMarginals.every((s) => Math.abs(s - 1) <= PROB_TOL);
  const isRowStochastic =
    !hasNegative &&
    rows > 0 &&
    rowMarginals.every((s) => Math.abs(s - 1) <= PROB_TOL);

  let canNormalizeJoint = true;
  let normalizeDisabledReason: string | null = null;
  if (hasNegative) {
    canNormalizeJoint = false;
    normalizeDisabledReason = 'Cannot normalize when negative entries are present';
  } else if (totalSum <= PROB_TOL) {
    canNormalizeJoint = false;
    normalizeDisabledReason = 'Cannot normalize a matrix whose entries sum to 0';
  }

  return {
    available: true,
    rowMarginals,
    colMarginals,
    totalSum,
    hasNegative,
    negativeEntries,
    isJointDistribution,
    jointIssues,
    isColumnStochastic,
    isRowStochastic,
    canNormalizeJoint,
    normalizeDisabledReason,
  };
}

export interface ConditionalProbabilityResult {
  value: number | null;
  numerator: number | null;
  denominator: number | null;
  label: string;
  formula: string;
}

/**
 * Computes conditional probability from an edge (row, col) and a conditioning vertex (§7.5):
 * - given === 'col': p(x_row | y_col) = M[row][col] / colSum[col]
 * - given === 'row': p(y_col | x_row) = M[row][col] / rowSum[row]
 */
export function computeConditionalProbability(
  cells: MatrixExprs,
  labels: MatrixAxisLabels,
  evalCtx: CellEvalContext,
  row: number,
  col: number,
  given: 'row' | 'col'
): ConditionalProbabilityResult {
  const rowLabel = labels.rows[row] ?? `x${row + 1}`;
  const colLabel = labels.cols[col] ?? `y${col + 1}`;
  const targetLabel =
    given === 'col' ? `p(${rowLabel} | ${colLabel})` : `p(${colLabel} | ${rowLabel})`;

  const evaluated = evaluateMatrixGrid(cells, evalCtx);
  const prob = computeProbabilityStats(cells, evalCtx);

  if (!evaluated.numeric || !prob.available) {
    return {
      value: null,
      numerator: null,
      denominator: null,
      label: targetLabel,
      formula: `${targetLabel} = —`,
    };
  }

  const num = evaluated.numeric[row]?.[col] ?? null;
  const den = given === 'col' ? prob.colMarginals[col] ?? null : prob.rowMarginals[row] ?? null;

  if (num === null || den === null || Math.abs(den) <= 1e-12) {
    return {
      value: null,
      numerator: num,
      denominator: den,
      label: targetLabel,
      formula: `${targetLabel} = undefined (marginal is 0)`,
    };
  }

  const val = num / den;
  return {
    value: val,
    numerator: num,
    denominator: den,
    label: targetLabel,
    formula: `${targetLabel} = ${formatMatrixNumber(num)} / ${formatMatrixNumber(den)} = ${formatMatrixNumber(val)}`,
  };
}

/**
 * Normalizes a non-negative, non-zero numeric matrix into a joint probability distribution
 * by dividing every entry by the total sum (§7.5).
 */
export function normalizeToJointDistribution(
  cells: MatrixExprs,
  evalCtx: CellEvalContext
): { ok: true; cells: MatrixExprs } | { ok: false; reason: string } {
  const evaluated = evaluateMatrixGrid(cells, evalCtx);
  const prob = computeProbabilityStats(cells, evalCtx);

  if (!evaluated.numeric || !prob.available || prob.totalSum === null) {
    return { ok: false, reason: 'Matrix has invalid or unevaluable entries' };
  }
  if (!prob.canNormalizeJoint) {
    return { ok: false, reason: prob.normalizeDisabledReason ?? 'Cannot normalize' };
  }

  const total = prob.totalSum;
  const next = evaluated.numeric.map((row) =>
    row.map((v) => formatMatrixNumber(v / total))
  );
  return { ok: true, cells: next };
}
