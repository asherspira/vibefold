/**
 * Cell compilation, classification, evaluation, and numeric formatting adapter (§3.3).
 *
 * Delegates directly to the host's matrix expression compiler so a cell accepted
 * in the pop-up editor is accepted in the inline grid and vice versa.
 */

import {
  compileMatrixCellForEditor,
  evaluateCompiledMatrixCell,
} from '../catastropheEquations.ts';
import type { CellEvalContext, CellEvalResult, MatrixExprs } from './types.ts';

/**
 * Formats a computed number up to 6 significant digits, trimming trailing zeros
 * and normalizing -0 to "0".
 */
export function formatMatrixNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const cleaned = Math.abs(n) < 1e-12 ? 0 : n;
  if (cleaned === 0) return '0';

  const abs = Math.abs(cleaned);
  let raw: string;
  if (abs >= 1e-4 && abs < 1e6) {
    // Use toPrecision(6) converted back via Number to avoid scientific notation in normal range
    const rounded = Number(cleaned.toPrecision(6));
    raw = String(rounded);
    // Guard against JS emitting exponential notation for small decimals like 1e-4..1e-5
    if (raw.includes('e') || raw.includes('E')) {
      raw = rounded.toFixed(10).replace(/\.?0+$/, '');
    }
  } else {
    raw = cleaned.toPrecision(6).replace(/(\.\d*?[1-9])0+(e)/i, '$1$2').replace(/\.0+(e)/i, '$1');
  }
  if (raw === '-0' || raw === '') return '0';
  return raw;
}

/**
 * Evaluates and classifies a single matrix cell expression string.
 */
export function evaluateMatrixCell(expr: string, ctx: CellEvalContext): CellEvalResult {
  const compiled = compileMatrixCellForEditor(expr, ctx.allowCoords);
  if (compiled.error) {
    return {
      kind: 'error',
      message: compiled.error,
      symbols: compiled.symbols,
      usesCoords: compiled.usesCoords,
    };
  }

  const evaluated = evaluateCompiledMatrixCell(
    compiled,
    ctx.params,
    ctx.lx ?? 0,
    ctx.ly ?? 0
  );
  if (evaluated.error) {
    return {
      kind: 'error',
      message: evaluated.error,
      symbols: compiled.symbols,
      usesCoords: compiled.usesCoords,
    };
  }

  const isSymbolic = compiled.symbols.length > 0 || compiled.usesCoords;
  if (isSymbolic) {
    return {
      kind: 'symbolic',
      value: evaluated.value,
      symbols: compiled.symbols,
      usesCoords: compiled.usesCoords,
    };
  }

  return {
    kind: 'number',
    value: evaluated.value ?? 0,
    symbols: [],
    usesCoords: false,
  };
}

/**
 * Returns true if the expression string is a plain numeric literal (e.g. "0", "-1.25", "3.5"),
 * used for Grid Mode numeric scrubbing.
 */
export function isPlainNumericLiteral(expr: string): boolean {
  return /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(expr.trim());
}

/**
 * Returns true if the cell represents an exact zero (either literal zero or constant evaluating to 0).
 */
export function isZeroCell(expr: string, evalResult?: CellEvalResult): boolean {
  const trimmed = expr.trim();
  if (trimmed === '0' || trimmed === '-0' || trimmed === '+0' || trimmed === '0.0') {
    return true;
  }
  if (evalResult && evalResult.kind === 'number' && Math.abs(evalResult.value) < 1e-12) {
    return true;
  }
  return false;
}

export interface EvaluatedMatrixGrid {
  results: CellEvalResult[][];
  numeric: number[][] | null;
  hasErrors: boolean;
  hasSymbolic: boolean;
  hasCoords: boolean;
  firstError: string | null;
  flatErrors: (string | null)[];
}

export function evaluateMatrixGrid(
  cells: MatrixExprs,
  ctx: CellEvalContext
): EvaluatedMatrixGrid {
  const results: CellEvalResult[][] = [];
  const numeric: number[][] = [];
  const flatErrors: (string | null)[] = [];
  let hasErrors = false;
  let hasSymbolic = false;
  let hasCoords = false;
  let allNumericAvailable = true;
  let firstError: string | null = null;

  for (let r = 0; r < cells.length; r++) {
    const resRow: CellEvalResult[] = [];
    const numRow: number[] = [];
    for (let c = 0; c < cells[r].length; c++) {
      const res = evaluateMatrixCell(cells[r][c], ctx);
      resRow.push(res);
      if (res.usesCoords) hasCoords = true;
      if (res.kind === 'error') {
        hasErrors = true;
        allNumericAvailable = false;
        flatErrors.push(res.message);
        if (!firstError) firstError = res.message;
        numRow.push(Number.NaN);
      } else {
        flatErrors.push(null);
        if (res.kind === 'symbolic') hasSymbolic = true;
        if (res.value === null || !Number.isFinite(res.value)) {
          allNumericAvailable = false;
          numRow.push(Number.NaN);
        } else {
          numRow.push(res.value);
        }
      }
    }
    results.push(resRow);
    numeric.push(numRow);
  }

  return {
    results,
    numeric: allNumericAvailable && !hasErrors ? numeric : null,
    hasErrors,
    hasSymbolic,
    hasCoords,
    firstError,
    flatErrors,
  };
}
