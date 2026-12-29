// @ts-check

import { formatCellValue, safeSerializeValue } from './builtinTypes.js';
import { normalizeMatrixTextInput } from './matrixMath.js';
import { getSelectedRange, getVisibleColumns } from './navigation.js';
import { resolveCellSchema } from './registry.js';

/**
 * @typedef {import('./navigation.js').GridNavigationState} GridNavigationState
 * @typedef {import('./registry.js').ColumnDef} ColumnDef
 * @typedef {import('./registry.js').TypeRegistry} TypeRegistry
 * @typedef {import('./registry.js').ChangeItem} ChangeItem
 */

/** @param {string} text */
function escapeTsvCell(text) {
  if (/[\t\r\n"]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Serializes ONLY the currently selected cell or rectangular range as TSV.
 * @param {{
 *   rows: readonly Record<string, any>[],
 *   columns: readonly ColumnDef[],
 *   navState: GridNavigationState,
 *   registry: TypeRegistry,
 *   getRowKey: (row: any, index: number) => string,
 *   resolvePickerLabel?: (id: string, ctx: any) => string,
 * }} args
 * @returns {string}
 */
export function serializeSelectionToTsv(args) {
  const { rows, columns, navState, registry, getRowKey, resolvePickerLabel } = args;
  const visibleCols = getVisibleColumns(columns);
  const range = getSelectedRange(navState, rows.length, visibleCols.length);
  if (!range) return '';

  /** @type {string[]} */
  const lines = [];
  for (let r = range.minRow; r <= range.maxRow; r++) {
    const row = rows[r];
    const rowKey = getRowKey(row, r);
    /** @type {string[]} */
    const cells = [];
    for (let c = range.minCol; c <= range.maxCol; c++) {
      const column = visibleCols[c];
      const { type, options } = resolveCellSchema(column, row, registry);
      const ctx = { column, row, rowKey, rowIndex: r, colIndex: c, options, registry, resolvePickerLabel };
      const val = typeof column.getValue === 'function' ? column.getValue(row, ctx) : row[column.key];
      cells.push(escapeTsvCell(formatCellValue(type, val, ctx)));
    }
    lines.push(cells.join('\t'));
  }
  return lines.join('\n');
}

/**
 * Parses a TSV clipboard string into a 2D array of raw cell strings.
 * @param {string} raw
 * @returns {string[][]}
 */
export function parseTsvBlock(raw) {
  const normalized = normalizeMatrixTextInput(raw);
  if (normalized.length === 0) return [];
  /** @type {string[][]} */
  const rows = [];
  /** @type {string[]} */
  let currentRow = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === '\t') {
      currentRow.push(field);
      field = '';
    } else if (ch === '\n') {
      currentRow.push(field);
      rows.push(currentRow);
      currentRow = [];
      field = '';
    } else {
      field += ch;
    }
  }
  currentRow.push(field);
  if (currentRow.length > 1 || currentRow[0] !== '' || rows.length === 0) {
    rows.push(currentRow);
  }
  return rows;
}

/**
 * Plans a clipped multi-cell clipboard paste starting at the active selection.
 * @param {{
 *   rawText: string,
 *   rows: readonly Record<string, any>[],
 *   columns: readonly ColumnDef[],
 *   navState: GridNavigationState,
 *   registry: TypeRegistry,
 *   getRowKey: (row: any, index: number) => string,
 * }} args
 * @returns {{ ok: boolean, changes: ChangeItem[], errors: Array<{ row: number, col: number, error: string }> }}
 */
export function planGridPaste(args) {
  const { rawText, rows, columns, navState, registry, getRowKey } = args;
  const visibleCols = getVisibleColumns(columns);
  const range = getSelectedRange(navState, rows.length, visibleCols.length);
  if (!range) return { ok: false, changes: [], errors: [{ row: 0, col: 0, error: 'No active selection' }] };

  const block = parseTsvBlock(rawText);
  if (block.length === 0) return { ok: true, changes: [], errors: [] };

  const isSinglePastedCell = block.length === 1 && block[0].length === 1;
  const targetRows = isSinglePastedCell
    ? range.maxRow - range.minRow + 1
    : Math.min(block.length, rows.length - range.minRow);

  /** @type {ChangeItem[]} */
  const changes = [];
  /** @type {Array<{ row: number, col: number, error: string }>} */
  const errors = [];

  for (let dr = 0; dr < targetRows; dr++) {
    const r = range.minRow + dr;
    const row = rows[r];
    const rowKey = getRowKey(row, r);
    const srcRow = isSinglePastedCell ? block[0] : block[dr];
    const targetCols = isSinglePastedCell
      ? range.maxCol - range.minCol + 1
      : Math.min(srcRow.length, visibleCols.length - range.minCol);

    for (let dc = 0; dc < targetCols; dc++) {
      const c = range.minCol + dc;
      const column = visibleCols[c];
      if (column.readonly) continue;
      const { type, options } = resolveCellSchema(column, row, registry);
      if (type.name === 'readonly' || type.name === 'thumbnail' || type.name === 'action' || type.name === 'expand') {
        continue;
      }
      const ctx = { column, row, rowKey, rowIndex: r, colIndex: c, options, registry };
      const previousValue = typeof column.getValue === 'function' ? column.getValue(row, ctx) : row[column.key];
      const rawCell = isSinglePastedCell ? srcRow[0] : srcRow[dc];
      const parsed = type.parse(rawCell, ctx);
      if (!parsed.ok) {
        errors.push({ row: r, col: c, error: parsed.error || 'Invalid pasted value' });
        continue;
      }
      changes.push({
        rowKey,
        columnKey: column.key,
        value: parsed.value,
        previousValue,
        serialized: safeSerializeValue(type, parsed.value, ctx),
      });
    }
  }

  return { ok: errors.length === 0, changes, errors };
}
