/**
 * Pure data types and conversion helpers for the 4-mode Catastrophe Lab
 * Pop-up Matrix Editor.
 *
 * Designed for general m×n expression matrices while cleanly interoperating
 * with the current 3×3 View Projection and Placed Matrix Equation hosts.
 */

import type { Matrix3x3Exprs } from '../catastropheEquations.ts';

export type MatrixHostKind = 'view-projection' | 'matrix-equation';

/** General m×n expression matrix, row-major. Hosts are 3×3 today. */
export type MatrixExprs = string[][];

export interface MatrixDims {
  rows: number;
  cols: number;
}

/** Labels for the two bipartite vertex sets (Math3ma: X = rows, Y = columns). */
export interface MatrixAxisLabels {
  rows: string[]; // length = rows (green vertices x_i)
  cols: string[]; // length = cols (pink vertices y_j)
}

export type MatrixEditorMode = 'outer-product' | 'text' | 'grid' | 'graph';

export interface MatrixEditorTarget {
  host: MatrixHostKind;
  equationId?: string; // for placed equations
  title: string;
  dims: MatrixDims; // { rows: 3, cols: 3 } for both hosts
  allowCoords: boolean; // false for View Projection, true for equations
  defaultLabels: MatrixAxisLabels; // host context defaults (§7.4)
  labels: MatrixAxisLabels; // current labels (saved custom labels or defaults)
}

export interface OuterProductTerm {
  id: string;
  u: string[]; // length = rows
  v: string[]; // length = cols
}

export interface OuterProductState {
  terms: OuterProductTerm[];
  /** True when the vector terms currently generate and stay synced with draft cells. */
  linked: boolean;
  /** True when the user opened Outer product mode on a rank > 1 matrix and hasn't chosen an action yet. */
  needsDecision: boolean;
  /** Detected numeric rank when needsDecision was triggered. */
  detectedRank: number;
  /** True when the source matrix contained symbolic cells when entering Outer product mode. */
  sourceHasSymbolic: boolean;
}

export interface GraphViewState {
  showZeroEdges: boolean;
  probabilityView: boolean;
}

export interface MatrixEditorDraft {
  cells: MatrixExprs; // canonical source of truth
  labels: MatrixAxisLabels;
  mode: MatrixEditorMode;
  outerProduct: OuterProductState;
  text: string;
  graph: GraphViewState;
}

export interface CellEvalContext {
  allowCoords: boolean;
  params: Readonly<Record<string, number>>;
  lx?: number;
  ly?: number;
}

export type CellEvalResult =
  | {
      kind: 'number';
      value: number;
      symbols: string[];
      usesCoords: boolean;
    }
  | {
      kind: 'symbolic';
      value: number | null;
      symbols: string[];
      usesCoords: boolean;
    }
  | {
      kind: 'error';
      message: string;
      symbols: string[];
      usesCoords: boolean;
    };

export function toMatrixExprs(m: Matrix3x3Exprs): MatrixExprs {
  return [
    [m[0][0], m[0][1], m[0][2]],
    [m[1][0], m[1][1], m[1][2]],
    [m[2][0], m[2][1], m[2][2]],
  ];
}

export function toMatrix3x3Exprs(m: MatrixExprs): Matrix3x3Exprs {
  if (m.length !== 3 || m[0]?.length !== 3 || m[1]?.length !== 3 || m[2]?.length !== 3) {
    throw new Error(`Expected 3×3 matrix, received ${m.length}×${m[0]?.length ?? 0}`);
  }
  return [
    [m[0][0], m[0][1], m[0][2]],
    [m[1][0], m[1][1], m[1][2]],
    [m[2][0], m[2][1], m[2][2]],
  ];
}

export function cloneMatrixExprs(m: MatrixExprs): MatrixExprs {
  return m.map((row) => row.slice());
}

export function cloneAxisLabels(labels: MatrixAxisLabels): MatrixAxisLabels {
  return {
    rows: labels.rows.slice(),
    cols: labels.cols.slice(),
  };
}

export function matricesEqual(a: MatrixExprs, b: MatrixExprs): boolean {
  if (a.length !== b.length) return false;
  for (let r = 0; r < a.length; r++) {
    if (a[r].length !== b[r].length) return false;
    for (let c = 0; c < a[r].length; c++) {
      if (a[r][c] !== b[r][c]) return false;
    }
  }
  return true;
}

export function axisLabelsEqual(a: MatrixAxisLabels, b: MatrixAxisLabels): boolean {
  if (a.rows.length !== b.rows.length || a.cols.length !== b.cols.length) return false;
  for (let i = 0; i < a.rows.length; i++) {
    if (a.rows[i] !== b.rows[i]) return false;
  }
  for (let j = 0; j < a.cols.length; j++) {
    if (a.cols[j] !== b.cols[j]) return false;
  }
  return true;
}
