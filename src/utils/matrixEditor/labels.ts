/**
 * Host context-aware axis labels, sanitization, and scene JSON omission rules (§7.4 & §7.4.1).
 */

import type { MatrixAxisLabels, MatrixDims, MatrixHostKind } from './types.ts';

export const MAX_AXIS_LABEL_LENGTH = 12;

const SUBSCRIPTS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];

function subscriptIndex(n: number): string {
  return String(n)
    .split('')
    .map((ch) => SUBSCRIPTS[Number(ch)] ?? ch)
    .join('');
}

export function getDefaultAxisLabels(
  host: MatrixHostKind,
  dims: MatrixDims = { rows: 3, cols: 3 }
): MatrixAxisLabels {
  if (dims.rows === 3 && dims.cols === 3) {
    if (host === 'view-projection') {
      return {
        rows: ['x′', 'y′', 'w′'],
        cols: ['wx', 'wy', '1'],
      };
    }
    return {
      rows: ['u', 'v', 'w'],
      cols: ['x', 'y', '1'],
    };
  }
  if (dims.rows === 2 && dims.cols === 2) {
    return {
      rows: ['x', 'y'],
      cols: ['x', 'y'],
    };
  }
  return {
    rows: Array.from({ length: dims.rows }, (_, i) => `x${subscriptIndex(i + 1)}`),
    cols: Array.from({ length: dims.cols }, (_, j) => `y${subscriptIndex(j + 1)}`),
  };
}

/**
 * Sanitizes a single user-entered axis label: trims whitespace, caps at 12 chars,
 * and falls back to the default label if empty.
 */
export function sanitizeAxisLabel(raw: string, fallback: string): string {
  const trimmed = raw.trim().slice(0, MAX_AXIS_LABEL_LENGTH);
  return trimmed.length > 0 ? trimmed : fallback;
}

/**
 * Defensively validates an imported label array (e.g. from scene JSON):
 * accepts an array only if it has exactly `expectedLength` entries that are
 * all non-empty strings after trimming (capped at 12 characters).
 * Otherwise returns undefined so the caller falls back to defaults.
 */
export function sanitizeImportedAxisLabels(
  raw: unknown,
  expectedLength: number
): string[] | undefined {
  if (!Array.isArray(raw) || raw.length !== expectedLength) {
    return undefined;
  }
  const out: string[] = [];
  for (let i = 0; i < expectedLength; i++) {
    const item = raw[i];
    if (typeof item !== 'string') return undefined;
    const trimmed = item.trim().slice(0, MAX_AXIS_LABEL_LENGTH);
    if (!trimmed) return undefined;
    out.push(trimmed);
  }
  return out;
}

/**
 * Resolves active axis labels from optional persisted row/col label overrides
 * and the host's context defaults.
 */
export function resolveAxisLabels(
  host: MatrixHostKind,
  dims: MatrixDims,
  rowLabels?: readonly string[],
  colLabels?: readonly string[]
): MatrixAxisLabels {
  const defaults = getDefaultAxisLabels(host, dims);
  const rows =
    rowLabels && rowLabels.length === dims.rows
      ? rowLabels.map((lbl, i) => sanitizeAxisLabel(lbl, defaults.rows[i]))
      : defaults.rows.slice();
  const cols =
    colLabels && colLabels.length === dims.cols
      ? colLabels.map((lbl, j) => sanitizeAxisLabel(lbl, defaults.cols[j]))
      : defaults.cols.slice();
  return { rows, cols };
}

/**
 * Returns true if `actual` differs from `defaults` in length or any entry.
 */
export function labelsDifferFromDefaults(
  actual: readonly string[] | undefined,
  defaults: readonly string[]
): boolean {
  if (!actual || actual.length !== defaults.length) return false;
  for (let i = 0; i < defaults.length; i++) {
    if (actual[i] !== defaults[i]) return true;
  }
  return false;
}

/**
 * Returns only the custom label arrays that differ from host defaults,
 * for clean conditional-spread persistence in scene JSON (§7.4.1).
 */
export function getPersistedAxisLabels(
  host: MatrixHostKind,
  rowLabels?: readonly string[],
  colLabels?: readonly string[],
  dims: MatrixDims = { rows: 3, cols: 3 }
): { rowLabels?: string[]; colLabels?: string[] } {
  const defaults = getDefaultAxisLabels(host, dims);
  const cleanRows = sanitizeImportedAxisLabels(rowLabels, dims.rows);
  const cleanCols = sanitizeImportedAxisLabels(colLabels, dims.cols);

  const out: { rowLabels?: string[]; colLabels?: string[] } = {};
  if (cleanRows && labelsDifferFromDefaults(cleanRows, defaults.rows)) {
    out.rowLabels = cleanRows;
  }
  if (cleanCols && labelsDifferFromDefaults(cleanCols, defaults.cols)) {
    out.colLabels = cleanCols;
  }
  return out;
}
