// @ts-check

import {
  createDefaultRegistry,
  formatCellValue,
  formatColorValue,
  getEnumChoices,
  isPrintableKey,
  parseColorInput,
  safeEquals,
  safeSerializeValue,
} from '../core/builtinTypes.js';
import { planGridPaste, serializeSelectionToTsv } from '../core/clipboard.js';
import {
  clampCoord,
  createNavigationState,
  getSelectedRange,
  getVisibleColumns,
  moveFocus,
  moveHomeEnd,
  moveTab,
  reorderArray,
  toggleExpandedRow,
} from '../core/navigation.js';
import { cleanFloat, formatCleanNumber, snapToStep } from '../core/numberFormat.js';
import { resolveCellSchema } from '../core/registry.js';
import { isMixed, isNullish } from '../core/symbols.js';
import { registerGridRoot, unregisterGridRoot } from './events.js';
import { createMatrixEditor } from './matrixEditorDom.js';
import { openPopover } from './popover.js';

/**
 * @typedef {import('../core/registry.js').ColumnDef} ColumnDef
 * @typedef {import('../core/registry.js').CellContext} CellContext
 * @typedef {import('../core/registry.js').CellType} CellType
 * @typedef {import('../core/registry.js').ChangeEvent} ChangeEvent
 * @typedef {import('../core/registry.js').ChangeItem} ChangeItem
 * @typedef {import('../core/registry.js').ColorValue} ColorValue
 * @typedef {import('../core/registry.js').TypeRegistry} TypeRegistry
 * @typedef {import('./popover.js').PopoverHandle} PopoverHandle
 * @typedef {import('./matrixEditorDom.js').MatrixEditorHandle} MatrixEditorHandle
 */

/**
 * @typedef {Object} CellPatch
 * @property {string} rowKey
 * @property {string} columnKey
 * @property {any} value
 */

/**
 * @typedef {Object} GridConfig
 * @property {ColumnDef[]} columns
 * @property {Record<string, any>[]} [rows=[]]
 * @property {TypeRegistry} [registry]
 * @property {(row: Record<string, any>, index: number) => string} [getRowKey]
 * @property {boolean} [reorderable=false]
 * @property {boolean} [resizableColumns=true]
 * @property {boolean} [compact=false]
 * @property {string} [ariaLabel='Data grid']
 * @property {string} [emptyLabel='No rows']
 * @property {HTMLElement | null} [popoverContainer]
 * @property {(color: ColorValue) => string | null} [resolveColor]
 * @property {(id: string, ctx: CellContext) => string} [resolvePickerLabel]
 * @property {(event: ChangeEvent) => void} [onChange]
 * @property {(event: { fromIndex: number, toIndex: number, rows: Record<string, any>[] }) => void} [onReorder]
 * @property {(event: { rowKey: string, columnKey: string, row: Record<string, any>, ctx: CellContext }) => void} [onAction]
 * @property {(event: { active: { row: number, col: number }, anchor: { row: number, col: number } }) => void} [onSelectionChange]
 * @property {(event: { rowKey: string, expanded: boolean }) => void} [onExpandChange]
 */

/**
 * @typedef {Object} GridInstance
 * @property {HTMLElement} element
 * @property {TypeRegistry} registry
 * @property {(rows: Record<string, any>[]) => void} setRows
 * @property {(columns: ColumnDef[]) => void} setColumns
 * @property {(patches: CellPatch[]) => void} patchCells
 * @property {(patches: CellPatch[]) => void} updateCells
 * @property {() => void} flush
 * @property {(rowIndex: number, colIndex: number) => void} focusCell
 * @property {(rowKey: string, expanded?: boolean) => void} setRowExpanded
 * @property {() => { active: { row: number, col: number }, anchor: { row: number, col: number }, expandedKeys: string[], isEditing: boolean, hasOpenPopover: boolean }} getState
 * @property {() => void} destroy
 */

let gridIdSeq = 0;
let gridTxSeq = 0;

function nextGridId() {
  gridIdSeq += 1;
  return `gc-grid-${gridIdSeq}`;
}

function nextTxId() {
  gridTxSeq += 1;
  return `gc-tx-${gridTxSeq}`;
}

/**
 * @param {Record<string, any>} row
 * @param {number} index
 * @returns {string}
 */
function defaultGetRowKey(row, index) {
  if (row && row.id !== undefined && row.id !== null) return String(row.id);
  if (row && row.key !== undefined && row.key !== null) return String(row.key);
  return String(index);
}

/**
 * Creates a standalone, zero-dependency DOM data grid inside `container`.
 * @param {HTMLElement} container
 * @param {GridConfig} config
 * @returns {GridInstance}
 */
export function createGrid(container, config) {
  if (!container) throw new Error('createGrid requires a container HTMLElement');
  const doc = container.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
  if (!doc) throw new Error('createGrid requires a DOM document');
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);

  const gridId = nextGridId();
  const registry = config.registry ?? createDefaultRegistry();
  const getRowKey = config.getRowKey ?? defaultGetRowKey;
  const reorderable = Boolean(config.reorderable);
  const resizableColumns = config.resizableColumns !== false;

  /** @type {ColumnDef[]} */
  let allColumns = (config.columns ?? []).slice();
  /** @type {ColumnDef[]} */
  let visibleColumns = getVisibleColumns(allColumns);
  /** @type {Record<string, any>[]} */
  let rows = (config.rows ?? []).slice();
  /** @type {string[]} */
  let rowKeys = rows.map((r, i) => getRowKey(r, i));
  /** @type {Map<string, number>} */
  let rowIndexByKey = new Map(rowKeys.map((k, i) => [k, i]));

  let nav = createNavigationState();
  if (rows.length > 0 && visibleColumns.length > 0) {
    nav = { anchor: { row: 0, col: 0 }, focus: { row: 0, col: 0 }, expandedKeys: new Set() };
  }
  /** @type {Map<string, number>} */
  const columnWidths = new Map();

  let destroyed = false;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const signal = controller?.signal;

  /** @type {Set<ReturnType<typeof setTimeout>>} */
  const activeTimers = new Set();

  /** @type {Map<string, CellPatch>} */
  const pendingPatches = new Map();
  /** @type {number | ReturnType<typeof setTimeout> | null} */
  let pendingRaf = null;
  let rafUsesTimeout = false;

  /** @type {Map<string, { tr: HTMLTableRowElement, cells: Map<string, HTMLTableCellElement>, dragTd?: HTMLTableCellElement, thumbKeys: Map<string, string> }>} */
  const rowDomMap = new Map();

  /** @type {Map<string, { tr: HTMLTableRowElement, destroy?: () => void, matrixEditor?: MatrixEditorHandle }>} */
  const detailDomMap = new Map();

  /** @type {{ rowKey: string, columnKey: string, td: HTMLTableCellElement, input: HTMLInputElement | HTMLSelectElement, initialValue: any, committed: boolean, cleanup: () => void } | null} */
  let activeEditor = null;

  /** @type {{ rowKey: string, columnKey: string, handle: PopoverHandle, destroyContent?: () => void } | null} */
  let activePopover = null;

  /** @type {{ rowKey: string, columnKey: string, td: HTMLTableCellElement, startX: number, startVal: number, currentVal: number, active: boolean, txId: string, step: number, min: number, max: number, integer: boolean, ctx: CellContext, type: CellType } | null} */
  let activeScrub = null;

  /** @type {{ columnKey: string, startX: number, startWidth: number, th: HTMLTableCellElement } | null} */
  let activeResize = null;

  /** @type {number | null} */
  let dragFromIndex = null;

  const root = doc.createElement('div');
  root.className = config.compact ? 'gc-root gc-compact' : 'gc-root';
  root.dataset.gridCoreRoot = 'true';
  root.dataset.gridCoreId = gridId;

  const liveRegion = doc.createElement('div');
  liveRegion.className = 'gc-sr-only';
  liveRegion.setAttribute('aria-live', 'polite');
  liveRegion.setAttribute('aria-atomic', 'true');

  const scrollWrap = doc.createElement('div');
  scrollWrap.className = 'gc-scroll';

  const table = doc.createElement('table');
  table.className = 'gc-table';
  table.setAttribute('role', 'grid');
  table.setAttribute('aria-label', config.ariaLabel ?? 'Data grid');

  const thead = doc.createElement('thead');
  thead.className = 'gc-thead';

  const tbody = doc.createElement('tbody');
  tbody.className = 'gc-tbody';

  table.appendChild(thead);
  table.appendChild(tbody);
  scrollWrap.appendChild(table);
  root.appendChild(scrollWrap);
  root.appendChild(liveRegion);

  container.innerHTML = '';
  container.appendChild(root);
  registerGridRoot(root);

  /** @param {string} msg */
  function announce(msg) {
    liveRegion.textContent = '';
    liveRegion.textContent = msg;
  }

  /** @param {() => void} fn @param {number} ms */
  function scheduleTimer(fn, ms) {
    const id = setTimeout(() => {
      activeTimers.delete(id);
      if (!destroyed) fn();
    }, ms);
    activeTimers.add(id);
  }

  /** @param {HTMLTableCellElement} td @param {string} errorMsg */
  function flashInvalidCell(td, errorMsg) {
    td.classList.remove('is-invalid');
    td.classList.add('is-invalid-flash');
    td.setAttribute('aria-invalid', 'true');
    announce(errorMsg || 'Invalid value reverted');
    scheduleTimer(() => {
      td.classList.remove('is-invalid-flash');
      td.removeAttribute('aria-invalid');
    }, 900);
  }

  /** @param {Record<string, any>} row @param {ColumnDef} col @param {CellContext} ctx */
  function readCellValue(row, col, ctx) {
    if (typeof col.getValue === 'function') return col.getValue(row, ctx);
    return row ? row[col.key] : undefined;
  }

  /** @param {number} rowIndex @param {number} colIndex */
  function getCellMeta(rowIndex, colIndex) {
    const row = rows[rowIndex];
    const rowKey = rowKeys[rowIndex];
    const column = visibleColumns[colIndex];
    const { type, options } = resolveCellSchema(column, row, registry);
    /** @type {CellContext} */
    const ctx = {
      column,
      row,
      rowKey,
      rowIndex,
      colIndex,
      options,
      registry,
      resolveColor: config.resolveColor,
      resolvePickerLabel: config.resolvePickerLabel,
      onAction: (c) => invokeAction(rowKey, column, row, c),
    };
    return { row, rowKey, column, type, ctx };
  }

  /**
   * @param {'preview' | 'commit' | 'cancel'} phase
   * @param {ChangeEvent['source']} source
   * @param {ChangeItem[]} changes
   * @param {string} [transactionId]
   */
  function emitChange(phase, source, changes, transactionId) {
    if (typeof config.onChange === 'function' && changes.length > 0) {
      config.onChange({
        phase,
        transactionId: transactionId ?? nextTxId(),
        source,
        changes,
      });
    }
  }

  /** @param {string} rowKey @param {ColumnDef} column @param {Record<string, any>} row @param {CellContext} ctx */
  function invokeAction(rowKey, column, row, ctx) {
    if (typeof column.onAction === 'function') column.onAction(row, ctx);
    if (typeof config.onAction === 'function') config.onAction({ rowKey, columnKey: column.key, row, ctx });
  }

  /** @param {string} rowKey @param {string} columnKey */
  function isCellProtected(rowKey, columnKey) {
    if (activeEditor && activeEditor.rowKey === rowKey && activeEditor.columnKey === columnKey) return true;
    if (activeScrub && activeScrub.active && activeScrub.rowKey === rowKey && activeScrub.columnKey === columnKey) return true;
    return false;
  }

  /** @param {boolean} [restoreFocus=true] */
  function closeActivePopover(restoreFocus = true) {
    if (!activePopover) return;
    const pop = activePopover;
    activePopover = null;
    if (typeof pop.destroyContent === 'function') pop.destroyContent();
    pop.handle.close(restoreFocus);
  }

  /** @param {boolean} [restoreFocus=true] */
  function cancelActiveEditor(restoreFocus = true) {
    if (!activeEditor) return;
    const ed = activeEditor;
    activeEditor = null;
    ed.cleanup();
    ed.td.classList.remove('is-editing', 'is-invalid');
    const rIdx = rowIndexByKey.get(ed.rowKey);
    const cIdx = visibleColumns.findIndex((c) => c.key === ed.columnKey);
    if (rIdx !== undefined && cIdx >= 0) renderCellContent(ed.td, rIdx, cIdx, true);
    if (restoreFocus && typeof ed.td.focus === 'function') ed.td.focus();
  }

  /**
   * @param {number} rowIndex
   * @param {number} colIndex
   * @param {any} nextValue
   * @param {ChangeEvent['source']} source
   * @param {'preview' | 'commit' | 'cancel'} [phase='commit']
   * @param {string} [transactionId]
   * @param {any} [explicitPreviousValue]
   */
  function applyCellValue(rowIndex, colIndex, nextValue, source, phase = 'commit', transactionId, explicitPreviousValue) {
    const { row, rowKey, column, type, ctx } = getCellMeta(rowIndex, colIndex);
    const prevValue = explicitPreviousValue !== undefined ? explicitPreviousValue : readCellValue(row, column, ctx);
    const eq = typeof type.equals === 'function' ? type.equals : safeEquals;
    if (phase === 'commit' && explicitPreviousValue === undefined && eq(prevValue, nextValue, ctx)) return;
    if (typeof column.getValue !== 'function') row[column.key] = nextValue;
    const serialized = safeSerializeValue(type, nextValue, ctx);
    emitChange(
      phase,
      source,
      [{ rowKey, columnKey: column.key, value: nextValue, previousValue: prevValue, serialized }],
      transactionId,
    );
  }

  function renderHeader() {
    thead.innerHTML = '';
    const hasGroups = visibleColumns.some((c) => Boolean(c.group));

    if (hasGroups) {
      const groupTr = doc.createElement('tr');
      groupTr.className = 'gc-group-row';
      if (reorderable) {
        const th = doc.createElement('th');
        th.className = 'gc-th gc-th-group gc-drag-col';
        groupTr.appendChild(th);
      }
      let i = 0;
      while (i < visibleColumns.length) {
        const g = visibleColumns[i].group || '';
        let span = 1;
        while (i + span < visibleColumns.length && (visibleColumns[i + span].group || '') === g) span += 1;
        const th = doc.createElement('th');
        th.className = 'gc-th gc-th-group';
        th.colSpan = span;
        th.textContent = g;
        groupTr.appendChild(th);
        i += span;
      }
      thead.appendChild(groupTr);
    }

    const tr = doc.createElement('tr');
    tr.className = 'gc-header-row';
    tr.setAttribute('role', 'row');

    if (reorderable) {
      const dragTh = doc.createElement('th');
      dragTh.className = 'gc-th gc-drag-col';
      dragTh.setAttribute('role', 'columnheader');
      dragTh.setAttribute('aria-label', 'Reorder');
      tr.appendChild(dragTh);
    }

    for (let c = 0; c < visibleColumns.length; c++) {
      const col = visibleColumns[c];
      const th = doc.createElement('th');
      th.className = 'gc-th';
      th.setAttribute('role', 'columnheader');
      th.dataset.colKey = col.key;
      if (col.align) th.dataset.align = col.align;
      const w = columnWidths.get(col.key) ?? col.width;
      if (typeof w === 'number') th.style.width = `${w}px`;

      const labelSpan = doc.createElement('span');
      labelSpan.className = 'gc-th-label';
      labelSpan.textContent = col.label;
      th.appendChild(labelSpan);

      if (resizableColumns) {
        const handle = doc.createElement('span');
        handle.className = 'gc-col-resizer';
        handle.dataset.colKey = col.key;
        handle.addEventListener(
          'pointerdown',
          (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const rect = typeof th.getBoundingClientRect === 'function' ? th.getBoundingClientRect() : { width: w ?? 120 };
            activeResize = { columnKey: col.key, startX: ev.clientX, startWidth: rect.width || w || 120, th };
          },
          signal ? { signal } : false,
        );
        th.appendChild(handle);
      }

      tr.appendChild(th);
    }

    thead.appendChild(tr);
  }

  /**
   * @param {HTMLTableCellElement} td
   * @param {number} rowIndex
   * @param {number} colIndex
   * @param {boolean} [force=false]
   */
  function renderCellContent(td, rowIndex, colIndex, force = false) {
    const { row, rowKey, column, type, ctx } = getCellMeta(rowIndex, colIndex);
    if (!force && isCellProtected(rowKey, column.key)) return;

    const value = readCellValue(row, column, ctx);
    const a11y = type.a11y(value, ctx);

    const kind = type.baseType || type.name;
    td.dataset.rowKey = rowKey;
    td.dataset.colKey = column.key;
    td.dataset.rowIndex = String(rowIndex);
    td.dataset.colIndex = String(colIndex);
    td.dataset.cellType = type.name;
    td.setAttribute('role', a11y.role ?? 'gridcell');
    td.setAttribute('aria-label', a11y.label);
    if (column.align) td.dataset.align = column.align;
    else if (kind === 'number' || kind === 'vector') td.dataset.align = 'right';
    else td.removeAttribute('data-align');

    td.classList.toggle('is-mixed', isMixed(value));
    td.classList.toggle('is-readonly', Boolean(column.readonly || kind === 'readonly' || kind === 'thumbnail'));
    td.classList.toggle('is-scrubbable', kind === 'number' && !column.readonly && ctx.options.scrub !== false);

    if (a11y.state) {
      for (const [attr, attrVal] of Object.entries(a11y.state)) td.setAttribute(attr, String(attrVal));
    }

    if (typeof type.render === 'function') {
      type.render(td, value, ctx);
      return;
    }

    if (kind === 'thumbnail') {
      const size = typeof ctx.options.size === 'number' ? ctx.options.size : 28;
      const dpr = Math.min(win?.devicePixelRatio || 1, 2);
      const thumbKey =
        typeof column.getThumbnailKey === 'function'
          ? `${column.getThumbnailKey(row, ctx)}@${dpr}@${size}`
          : `${String(value ?? '')}@${dpr}@${size}`;
      const rowEntry = rowDomMap.get(rowKey);
      const prevKey = rowEntry?.thumbKeys.get(column.key);
      let canvas = /** @type {HTMLCanvasElement | null} */ (td.querySelector('canvas.gc-thumb-canvas'));
      if (!canvas) {
        td.innerHTML = '';
        canvas = doc.createElement('canvas');
        canvas.className = 'gc-thumb-canvas';
        td.appendChild(canvas);
      }
      if (prevKey !== thumbKey) {
        const px = Math.max(1, Math.round(size * dpr));
        canvas.width = px;
        canvas.height = px;
        canvas.style.width = `${size}px`;
        canvas.style.height = `${size}px`;
        if (typeof column.draw === 'function') column.draw(canvas, row, ctx);
        rowEntry?.thumbKeys.set(column.key, thumbKey);
      }
      return;
    }

    if (kind === 'boolean') {
      td.innerHTML = '';
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.tabIndex = -1;
      btn.className = 'gc-bool-btn';
      if (isMixed(value)) {
        btn.dataset.state = 'mixed';
        btn.setAttribute('aria-pressed', 'mixed');
        btn.textContent = 'Multiple';
      } else {
        const active = Boolean(value);
        btn.dataset.state = active ? 'true' : 'false';
        btn.setAttribute('aria-pressed', String(active));
        btn.textContent = formatCellValue(type, value, ctx);
      }
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (column.readonly) return;
        setActiveCoord(rowIndex, colIndex, false);
        toggleBooleanCell(rowIndex, colIndex);
      });
      td.appendChild(btn);
      return;
    }

    if (kind === 'action') {
      td.innerHTML = '';
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.tabIndex = -1;
      btn.className = 'gc-action-btn';
      btn.textContent = formatCellValue(type, value, ctx);
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setActiveCoord(rowIndex, colIndex, false);
        invokeAction(rowKey, column, row, ctx);
      });
      td.appendChild(btn);
      return;
    }

    if (kind === 'expand') {
      td.innerHTML = '';
      const isExpanded = nav.expandedKeys.has(rowKey);
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.tabIndex = -1;
      btn.className = 'gc-expand-btn';
      btn.setAttribute('aria-expanded', String(isExpanded));
      btn.textContent = isExpanded ? '▾' : '▸';
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setActiveCoord(rowIndex, colIndex, false);
        toggleExpandForRow(rowKey);
      });
      td.appendChild(btn);
      return;
    }

    if (kind === 'color') {
      td.innerHTML = '';
      const wrap = doc.createElement('div');
      wrap.className = 'gc-color-cell';
      const swatch = doc.createElement('span');
      swatch.className = 'gc-color-swatch';
      if (isMixed(value)) swatch.classList.add('is-mixed');
      else if (value && typeof value === 'object') {
        const resolved = resolveCssColor(value);
        if (resolved) swatch.style.backgroundColor = resolved;
      }
      const label = doc.createElement('span');
      label.className = 'gc-cell-text';
      label.textContent = formatCellValue(type, value, ctx);
      wrap.appendChild(swatch);
      wrap.appendChild(label);
      td.appendChild(wrap);
      return;
    }

    if (kind === 'picker') {
      td.innerHTML = '';
      const wrap = doc.createElement('div');
      wrap.className = 'gc-picker-cell';
      const label = doc.createElement('span');
      label.className = 'gc-cell-text';
      label.textContent = formatCellValue(type, value, ctx);
      const caret = doc.createElement('span');
      caret.className = 'gc-picker-caret';
      caret.textContent = '▾';
      wrap.appendChild(label);
      wrap.appendChild(caret);
      td.appendChild(wrap);
      return;
    }

    td.innerHTML = '';
    const span = doc.createElement('span');
    span.className = 'gc-cell-text';
    span.textContent = formatCellValue(type, value, ctx);
    td.appendChild(span);
  }

  /** @param {ColorValue} color */
  function resolveCssColor(color) {
    if (typeof config.resolveColor === 'function') {
      const hostResolved = config.resolveColor(color);
      if (hostResolved) return hostResolved;
    }
    if (color.kind === 'rgba') {
      const a = isMixed(color.a) ? 1 : Number(color.a ?? 1);
      return `rgba(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)}, ${a})`;
    }
    return null;
  }

  function syncSelectionClasses() {
    const range = getSelectedRange(nav, rows.length, visibleColumns.length);
    for (let r = 0; r < rowKeys.length; r++) {
      const entry = rowDomMap.get(rowKeys[r]);
      if (!entry) continue;
      for (let c = 0; c < visibleColumns.length; c++) {
        const td = entry.cells.get(visibleColumns[c].key);
        if (!td) continue;
        const isActive = Boolean(nav.focus && nav.focus.row === r && nav.focus.col === c);
        const isSelected = Boolean(
          range && r >= range.minRow && r <= range.maxRow && c >= range.minCol && c <= range.maxCol,
        );
        td.classList.toggle('is-active', isActive);
        td.classList.toggle('is-selected', isSelected);
        td.tabIndex = isActive ? 0 : -1;
        td.setAttribute('aria-selected', String(isSelected));
      }
    }
  }

  /**
   * @param {number} rowIndex
   * @param {number} colIndex
   * @param {boolean} [extend=false]
   * @param {boolean} [focusDom=true]
   */
  function setActiveCoord(rowIndex, colIndex, extend = false, focusDom = true) {
    const clamped = clampCoord({ row: rowIndex, col: colIndex }, rows.length, visibleColumns.length);
    nav = {
      ...nav,
      focus: clamped,
      anchor: extend ? (clampCoord(nav.anchor, rows.length, visibleColumns.length) ?? clamped) : clamped,
    };
    syncSelectionClasses();
    if (focusDom && clamped) {
      const td = getCellElement(clamped.row, clamped.col);
      if (td && typeof td.focus === 'function') td.focus();
    }
    if (typeof config.onSelectionChange === 'function' && nav.focus && nav.anchor) {
      config.onSelectionChange({ active: { ...nav.focus }, anchor: { ...nav.anchor } });
    }
  }

  /** @param {number} rowIndex @param {number} colIndex */
  function getCellElement(rowIndex, colIndex) {
    const rk = rowKeys[rowIndex];
    const col = visibleColumns[colIndex];
    if (!rk || !col) return null;
    return rowDomMap.get(rk)?.cells.get(col.key) ?? null;
  }

  /** @param {number} rowIndex @param {number} colIndex */
  function toggleBooleanCell(rowIndex, colIndex) {
    const { row, column, ctx } = getCellMeta(rowIndex, colIndex);
    if (column.readonly) return;
    const current = readCellValue(row, column, ctx);
    const nextVal = isMixed(current) ? true : !Boolean(current);
    applyCellValue(rowIndex, colIndex, nextVal, 'toggle', 'commit');
    const td = getCellElement(rowIndex, colIndex);
    if (td) renderCellContent(td, rowIndex, colIndex, true);
  }

  /** @param {string} rowKey @param {boolean} [explicitState] */
  function toggleExpandForRow(rowKey, explicitState) {
    const currentlyExpanded = nav.expandedKeys.has(rowKey);
    const nextExpanded = explicitState !== undefined ? explicitState : !currentlyExpanded;
    if (nextExpanded === currentlyExpanded) return;
    nav = toggleExpandedRow(nav, rowKey, nextExpanded);
    if (nextExpanded) mountDetailRow(rowKey);
    else unmountDetailRow(rowKey);
    const rIdx = rowIndexByKey.get(rowKey);
    if (rIdx !== undefined) {
      for (let c = 0; c < visibleColumns.length; c++) {
        if (visibleColumns[c].type === 'expand') {
          const td = getCellElement(rIdx, c);
          if (td) renderCellContent(td, rIdx, c, true);
        }
      }
    }
    if (typeof config.onExpandChange === 'function') {
      config.onExpandChange({ rowKey, expanded: nextExpanded });
    }
  }

  /** @param {string} rowKey */
  function mountDetailRow(rowKey) {
    if (detailDomMap.has(rowKey)) return;
    const rowIndex = rowIndexByKey.get(rowKey);
    const rowEntry = rowDomMap.get(rowKey);
    if (rowIndex === undefined || !rowEntry) return;
    const row = rows[rowIndex];

    const expandColIdx = visibleColumns.findIndex((c) => c.type === 'expand');
    const matrixColIdx = visibleColumns.findIndex((c) => c.type === 'matrix');
    const expandCol = expandColIdx >= 0 ? visibleColumns[expandColIdx] : null;

    const detailTr = doc.createElement('tr');
    detailTr.className = 'gc-detail-row';
    detailTr.dataset.detailFor = rowKey;
    const detailTd = doc.createElement('td');
    detailTd.className = 'gc-detail-cell';
    detailTd.colSpan = visibleColumns.length + (reorderable ? 1 : 0);

    /** @type {(() => void) | undefined} */
    let destroyFn;
    /** @type {MatrixEditorHandle | undefined} */
    let matrixHandle;

    if (expandCol && typeof expandCol.renderDetail === 'function') {
      const meta = getCellMeta(rowIndex, expandColIdx);
      const customEl = expandCol.renderDetail(row, meta.ctx);
      if (customEl) detailTd.appendChild(customEl);
    } else if (matrixColIdx >= 0) {
      const meta = getCellMeta(rowIndex, matrixColIdx);
      const matVal = readCellValue(row, meta.column, meta.ctx);
      if (Array.isArray(matVal)) {
        matrixHandle = createMatrixEditor({
          value: matVal,
          mode: meta.ctx.options.mode === 'expression' ? 'expression' : 'numeric',
          decimals: meta.ctx.options.decimals,
          step: meta.ctx.options.step,
          scrub: meta.ctx.options.scrub,
          evaluateCell: meta.ctx.options.evaluateCell,
          onChange(ev) {
            const currentRowIdx = rowIndexByKey.get(rowKey);
            if (currentRowIdx === undefined) return;
            applyCellValue(
              currentRowIdx,
              matrixColIdx,
              ev.value,
              ev.source,
              ev.phase,
              ev.transactionId,
              ev.previousValue,
            );
            const summaryTd = getCellElement(currentRowIdx, matrixColIdx);
            if (summaryTd) renderCellContent(summaryTd, currentRowIdx, matrixColIdx, true);
          },
          onExit(dir) {
            if (dir === 'escape' || dir === 'up') {
              const currentRowIdx = rowIndexByKey.get(rowKey);
              if (currentRowIdx !== undefined) {
                setActiveCoord(currentRowIdx, expandColIdx >= 0 ? expandColIdx : matrixColIdx, false, true);
              }
            }
          },
        });
        detailTd.appendChild(matrixHandle.element);
        destroyFn = () => matrixHandle?.destroy();
      }
    }

    detailTr.appendChild(detailTd);
    rowEntry.tr.insertAdjacentElement('afterend', detailTr);
    detailDomMap.set(rowKey, { tr: detailTr, destroy: destroyFn, matrixEditor: matrixHandle });
  }

  /** @param {string} rowKey */
  function unmountDetailRow(rowKey) {
    const entry = detailDomMap.get(rowKey);
    if (!entry) return;
    detailDomMap.delete(rowKey);
    if (typeof entry.destroy === 'function') entry.destroy();
    if (entry.tr.parentNode) entry.tr.parentNode.removeChild(entry.tr);
  }

  /**
   * @param {number} rowIndex
   * @param {number} colIndex
   * @param {{ initialChar?: string }} [opts]
   */
  function openCellEditor(rowIndex, colIndex, opts = {}) {
    const { row, rowKey, column, type, ctx } = getCellMeta(rowIndex, colIndex);
    const kind = type.baseType || type.name;
    if (column.readonly || kind === 'readonly' || kind === 'thumbnail') return;
    if (kind === 'boolean') return toggleBooleanCell(rowIndex, colIndex);
    if (kind === 'action') return invokeAction(rowKey, column, row, ctx);
    if (kind === 'expand') return toggleExpandForRow(rowKey);

    const td = getCellElement(rowIndex, colIndex);
    if (!td) return;

    if (activeEditor) commitOrRevertActiveEditor();
    closeActivePopover(false);

    const currentValue = readCellValue(row, column, ctx);
    if (kind === 'color') return openColorPopover(rowIndex, colIndex, td, currentValue, ctx);
    if (kind === 'picker') return openPickerPopover(rowIndex, colIndex, td, currentValue, ctx);
    if (kind === 'matrix') return openMatrixPopover(rowIndex, colIndex, td, currentValue, ctx);
    if (kind === 'enum') return openEnumEditor(rowIndex, colIndex, td, currentValue, type, ctx);
    openTextLikeEditor(rowIndex, colIndex, td, currentValue, type, ctx, opts.initialChar);
  }

  function commitOrRevertActiveEditor() {
    if (!activeEditor) return true;
    const ed = activeEditor;
    if (ed.committed) return true;
    const rIdx = rowIndexByKey.get(ed.rowKey);
    const cIdx = visibleColumns.findIndex((c) => c.key === ed.columnKey);
    if (rIdx === undefined || cIdx < 0) {
      cancelActiveEditor(false);
      return false;
    }
    const { type, ctx } = getCellMeta(rIdx, cIdx);
    const kind = type.baseType || type.name;
    /** @type {any} */
    let rawValue = ed.input.value;
    if (kind === 'enum' && ed.input.tagName === 'SELECT') {
      const choices = getEnumChoices(ctx);
      const idx = Number(ed.input.value);
      rawValue = Number.isInteger(idx) && idx >= 0 && idx < choices.length ? choices[idx].value : null;
    }

    const res = type.parse(rawValue, ctx);
    ed.committed = true;
    activeEditor = null;
    ed.cleanup();
    ed.td.classList.remove('is-editing', 'is-invalid');

    if (!res.ok) {
      renderCellContent(ed.td, rIdx, cIdx, true);
      flashInvalidCell(ed.td, res.error || 'Invalid value');
      return false;
    }

    applyCellValue(rIdx, cIdx, res.value, 'edit', 'commit');
    renderCellContent(ed.td, rIdx, cIdx, true);
    return true;
  }

  /**
   * @param {number} rowIndex
   * @param {number} colIndex
   * @param {HTMLTableCellElement} td
   * @param {any} currentValue
   * @param {CellType} type
   * @param {CellContext} ctx
   * @param {string} [initialChar]
   */
  function openTextLikeEditor(rowIndex, colIndex, td, currentValue, type, ctx, initialChar) {
    const rowKey = rowKeys[rowIndex];
    const columnKey = visibleColumns[colIndex].key;
    const kind = type.baseType || type.name;

    const input = doc.createElement('input');
    input.type = 'text';
    input.className = 'gc-inline-input';
    input.setAttribute('aria-label', ctx.column.label);

    if (initialChar !== undefined) {
      input.value = initialChar;
    } else if (isMixed(currentValue)) {
      input.value = '';
      input.placeholder = 'Multiple';
    } else if (isNullish(currentValue)) {
      input.value = '';
    } else if (kind === 'number') {
      input.value = formatCleanNumber(Number(currentValue), ctx.options.integer ? 0 : ctx.options.decimals ?? undefined);
    } else {
      input.value = type.format(currentValue, ctx);
    }

    td.innerHTML = '';
    td.classList.add('is-editing');
    td.appendChild(input);

    const edController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const edSignal = edController?.signal;

    activeEditor = {
      rowKey,
      columnKey,
      td,
      input,
      initialValue: currentValue,
      committed: false,
      cleanup: () => {
        if (edController) edController.abort();
      },
    };

    input.addEventListener(
      'keydown',
      (ev) => {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          cancelActiveEditor(true);
          return;
        }
        if (ev.key === 'Enter') {
          ev.preventDefault();
          ev.stopPropagation();
          const res = type.parse(input.value, ctx);
          if (!res.ok) {
            td.classList.add('is-invalid');
            input.setAttribute('aria-invalid', 'true');
            announce(res.error || 'Invalid value');
            return;
          }
          commitOrRevertActiveEditor();
          const nextRow = Math.min(rows.length - 1, rowIndex + 1);
          setActiveCoord(nextRow, colIndex, false, true);
          return;
        }
        if (ev.key === 'Tab') {
          ev.preventDefault();
          ev.stopPropagation();
          commitOrRevertActiveEditor();
          const res = moveTab(nav, ev.shiftKey, { rowCount: rows.length, colCount: visibleColumns.length, wrapGrid: true });
          if (res.state.focus) setActiveCoord(res.state.focus.row, res.state.focus.col, false, true);
        }
      },
      edSignal ? { signal: edSignal } : false,
    );

    input.addEventListener(
      'input',
      () => {
        if (td.classList.contains('is-invalid')) {
          const check = type.parse(input.value, ctx);
          if (check.ok) {
            td.classList.remove('is-invalid');
            input.removeAttribute('aria-invalid');
          }
        }
      },
      edSignal ? { signal: edSignal } : false,
    );

    input.addEventListener(
      'blur',
      () => {
        if (activeEditor && activeEditor.input === input && !activeEditor.committed) {
          commitOrRevertActiveEditor();
        }
      },
      edSignal ? { signal: edSignal } : false,
    );

    if (typeof input.focus === 'function') input.focus();
    if (initialChar === undefined && typeof input.select === 'function') input.select();
    else if (typeof input.setSelectionRange === 'function') input.setSelectionRange(input.value.length, input.value.length);
  }

  /**
   * @param {number} rowIndex
   * @param {number} colIndex
   * @param {HTMLTableCellElement} td
   * @param {any} currentValue
   * @param {CellType} type
   * @param {CellContext} ctx
   */
  function openEnumEditor(rowIndex, colIndex, td, currentValue, type, ctx) {
    const rowKey = rowKeys[rowIndex];
    const columnKey = visibleColumns[colIndex].key;
    const choices = getEnumChoices(ctx);

    const select = doc.createElement('select');
    select.className = 'gc-inline-select';
    select.setAttribute('aria-label', ctx.column.label);

    if (ctx.options.nullable) {
      const emptyOpt = doc.createElement('option');
      emptyOpt.value = '-1';
      emptyOpt.textContent = ctx.options.nullLabel ?? '—';
      if (isNullish(currentValue)) emptyOpt.selected = true;
      select.appendChild(emptyOpt);
    }
    if (isMixed(currentValue)) {
      const mixedOpt = doc.createElement('option');
      mixedOpt.value = '-2';
      mixedOpt.textContent = 'Multiple';
      mixedOpt.disabled = true;
      mixedOpt.selected = true;
      select.appendChild(mixedOpt);
    }

    for (let i = 0; i < choices.length; i++) {
      const opt = doc.createElement('option');
      opt.value = String(i);
      opt.textContent = choices[i].icon ? `${choices[i].icon} ${choices[i].label}` : choices[i].label;
      if (choices[i].disabled) opt.disabled = true;
      if (!isMixed(currentValue) && choices[i].value === currentValue) opt.selected = true;
      select.appendChild(opt);
    }

    td.innerHTML = '';
    td.classList.add('is-editing');
    td.appendChild(select);

    const edController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const edSignal = edController?.signal;

    activeEditor = {
      rowKey,
      columnKey,
      td,
      input: select,
      initialValue: currentValue,
      committed: false,
      cleanup: () => {
        if (edController) edController.abort();
      },
    };

    select.addEventListener(
      'change',
      () => {
        commitOrRevertActiveEditor();
        setActiveCoord(rowIndex, colIndex, false, true);
      },
      edSignal ? { signal: edSignal } : false,
    );

    select.addEventListener(
      'keydown',
      (ev) => {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          cancelActiveEditor(true);
        } else if (ev.key === 'Tab') {
          ev.preventDefault();
          ev.stopPropagation();
          commitOrRevertActiveEditor();
          const res = moveTab(nav, ev.shiftKey, { rowCount: rows.length, colCount: visibleColumns.length, wrapGrid: true });
          if (res.state.focus) setActiveCoord(res.state.focus.row, res.state.focus.col, false, true);
        }
      },
      edSignal ? { signal: edSignal } : false,
    );

    select.addEventListener(
      'blur',
      () => {
        if (activeEditor && activeEditor.input === select && !activeEditor.committed) {
          commitOrRevertActiveEditor();
        }
      },
      edSignal ? { signal: edSignal } : false,
    );

    if (typeof select.focus === 'function') select.focus();
  }

  /**
   * @param {number} rowIndex
   * @param {number} colIndex
   * @param {HTMLTableCellElement} td
   * @param {any} currentValue
   * @param {CellContext} ctx
   */
  function openColorPopover(rowIndex, colIndex, td, currentValue, ctx) {
    if (typeof ctx.column.openPicker === 'function') {
      openPickerPopover(rowIndex, colIndex, td, currentValue, ctx);
      return;
    }

    const rowKey = rowKeys[rowIndex];
    const columnKey = ctx.column.key;

    const panel = doc.createElement('div');
    panel.className = 'gc-color-popover';

    const hexInput = doc.createElement('input');
    hexInput.type = 'text';
    hexInput.className = 'gc-popover-input';
    hexInput.setAttribute('aria-label', `${ctx.column.label} color value`);
    hexInput.placeholder = '#rrggbb or fg:slot';
    hexInput.value = isMixed(currentValue) || isNullish(currentValue) ? '' : formatColorValue(currentValue);

    const actions = doc.createElement('div');
    actions.className = 'gc-popover-actions';

    const applyBtn = doc.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'gc-btn gc-btn-primary';
    applyBtn.textContent = 'Apply';

    const cancelBtn = doc.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'gc-btn';
    cancelBtn.textContent = 'Cancel';

    const commitColor = () => {
      const parsed = parseColorInput(hexInput.value);
      if (!parsed.ok) {
        hexInput.classList.add('is-invalid');
        announce(parsed.error || 'Invalid color');
        return;
      }
      const rIdx = rowIndexByKey.get(rowKey);
      if (rIdx !== undefined) {
        applyCellValue(rIdx, colIndex, parsed.value, 'picker', 'commit');
        const cellTd = getCellElement(rIdx, colIndex);
        if (cellTd) renderCellContent(cellTd, rIdx, colIndex, true);
      }
      closeActivePopover(true);
    };

    applyBtn.addEventListener('click', commitColor);
    cancelBtn.addEventListener('click', () => closeActivePopover(true));
    hexInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        commitColor();
      }
    });

    actions.appendChild(cancelBtn);
    actions.appendChild(applyBtn);
    panel.appendChild(hexInput);
    panel.appendChild(actions);

    const handle = openPopover({
      anchorEl: td,
      contentEl: panel,
      container: config.popoverContainer ?? null,
      presentation: 'popover',
      gridId,
      returnFocusEl: td,
      label: `Edit ${ctx.column.label}`,
      onClose: () => {
        if (activePopover?.handle === handle) activePopover = null;
      },
    });
    activePopover = { rowKey, columnKey, handle };
  }

  /**
   * @param {number} rowIndex
   * @param {number} colIndex
   * @param {HTMLTableCellElement} td
   * @param {any} currentValue
   * @param {CellContext} ctx
   */
  function openPickerPopover(rowIndex, colIndex, td, currentValue, ctx) {
    const rowKey = rowKeys[rowIndex];
    const columnKey = ctx.column.key;

    if (typeof ctx.column.openPicker !== 'function') {
      openTextLikeEditor(rowIndex, colIndex, td, currentValue, resolveCellSchema(ctx.column, ctx.row, registry).type, ctx);
      return;
    }

    const res = ctx.column.openPicker({
      value: currentValue,
      row: rows[rowIndex],
      column: ctx.column,
      anchorEl: td,
      commit(nextVal) {
        const rIdx = rowIndexByKey.get(rowKey);
        if (rIdx !== undefined) {
          applyCellValue(rIdx, colIndex, nextVal, 'picker', 'commit');
          const cellTd = getCellElement(rIdx, colIndex);
          if (cellTd) renderCellContent(cellTd, rIdx, colIndex, true);
        }
        closeActivePopover(true);
      },
      close() {
        closeActivePopover(true);
      },
    });

    if (res && res.element) {
      const handle = openPopover({
        anchorEl: td,
        contentEl: res.element,
        container: config.popoverContainer ?? null,
        presentation: res.presentation ?? 'popover',
        gridId,
        returnFocusEl: td,
        label: `Select ${ctx.column.label}`,
        onClose: () => {
          if (activePopover?.handle === handle) {
            const destroyContent = activePopover.destroyContent;
            activePopover = null;
            if (typeof destroyContent === 'function') destroyContent();
          }
        },
      });
      activePopover = { rowKey, columnKey, handle, destroyContent: res.destroy };
    }
  }

  /**
   * @param {number} rowIndex
   * @param {number} colIndex
   * @param {HTMLTableCellElement} td
   * @param {any} currentValue
   * @param {CellContext} ctx
   */
  function openMatrixPopover(rowIndex, colIndex, td, currentValue, ctx) {
    if (!Array.isArray(currentValue)) return;
    const rowKey = rowKeys[rowIndex];
    const columnKey = ctx.column.key;

    const matrixEditor = createMatrixEditor({
      value: currentValue,
      mode: ctx.options.mode === 'expression' ? 'expression' : 'numeric',
      decimals: ctx.options.decimals,
      step: ctx.options.step,
      scrub: ctx.options.scrub,
      evaluateCell: ctx.options.evaluateCell,
      onChange(ev) {
        const rIdx = rowIndexByKey.get(rowKey);
        if (rIdx === undefined) return;
        applyCellValue(rIdx, colIndex, ev.value, ev.source, ev.phase, ev.transactionId, ev.previousValue);
        const cellTd = getCellElement(rIdx, colIndex);
        if (cellTd) renderCellContent(cellTd, rIdx, colIndex, true);
      },
      onExit(dir) {
        if (dir === 'escape') closeActivePopover(true);
      },
    });

    const handle = openPopover({
      anchorEl: td,
      contentEl: matrixEditor.element,
      container: config.popoverContainer ?? null,
      presentation: 'popover',
      gridId,
      returnFocusEl: td,
      label: `Edit ${ctx.column.label}`,
      onClose: () => {
        matrixEditor.destroy();
        if (activePopover?.handle === handle) activePopover = null;
      },
    });
    activePopover = { rowKey, columnKey, handle, destroyContent: () => matrixEditor.destroy() };
    matrixEditor.focusCell(0, 0);
  }

  function reconcileRows() {
    table.setAttribute('aria-rowcount', String(rows.length));
    table.setAttribute('aria-colcount', String(visibleColumns.length));

    const nextKeySet = new Set(rowKeys);

    for (const [oldKey, entry] of rowDomMap.entries()) {
      if (!nextKeySet.has(oldKey)) {
        if (activeEditor && activeEditor.rowKey === oldKey) cancelActiveEditor(false);
        if (activePopover && activePopover.rowKey === oldKey) closeActivePopover(false);
        unmountDetailRow(oldKey);
        if (entry.tr.parentNode) entry.tr.parentNode.removeChild(entry.tr);
        rowDomMap.delete(oldKey);
      }
    }

    const existingEmpty = tbody.querySelector('tr.gc-empty-row');
    if (rows.length === 0) {
      if (!existingEmpty) {
        const emptyTr = doc.createElement('tr');
        emptyTr.className = 'gc-empty-row';
        const emptyTd = doc.createElement('td');
        emptyTd.className = 'gc-empty-cell';
        emptyTd.colSpan = Math.max(1, visibleColumns.length + (reorderable ? 1 : 0));
        emptyTd.textContent = config.emptyLabel ?? 'No rows';
        emptyTr.appendChild(emptyTd);
        tbody.appendChild(emptyTr);
      }
      return;
    }
    if (existingEmpty && existingEmpty.parentNode) {
      existingEmpty.parentNode.removeChild(existingEmpty);
    }

    /** @type {ChildNode | null} */
    let cursor = tbody.firstChild;

    for (let r = 0; r < rows.length; r++) {
      const rowKey = rowKeys[r];
      let entry = rowDomMap.get(rowKey);

      if (!entry) {
        const tr = doc.createElement('tr');
        tr.className = 'gc-row';
        tr.setAttribute('role', 'row');
        tr.dataset.rowKey = rowKey;
        /** @type {Map<string, HTMLTableCellElement>} */
        const cells = new Map();
        /** @type {HTMLTableCellElement | undefined} */
        let dragTd;

        if (reorderable) {
          dragTd = doc.createElement('td');
          dragTd.className = 'gc-td gc-drag-col';
          const handle = doc.createElement('button');
          handle.type = 'button';
          handle.className = 'gc-drag-handle';
          handle.tabIndex = -1;
          handle.setAttribute('aria-label', 'Drag to reorder row');
          handle.textContent = '⋮⋮';
          handle.draggable = true;
          handle.addEventListener('dragstart', (ev) => {
            dragFromIndex = rowIndexByKey.get(rowKey) ?? null;
            tr.classList.add('is-dragging');
            if (ev.dataTransfer) {
              ev.dataTransfer.effectAllowed = 'move';
              ev.dataTransfer.setData('text/plain', rowKey);
            }
          });
          handle.addEventListener('dragend', () => {
            dragFromIndex = null;
            tr.classList.remove('is-dragging');
          });
          dragTd.appendChild(handle);
          tr.appendChild(dragTd);

          tr.addEventListener('dragover', (ev) => {
            if (dragFromIndex === null) return;
            ev.preventDefault();
            tr.classList.add('is-drag-over');
          });
          tr.addEventListener('dragleave', () => tr.classList.remove('is-drag-over'));
          tr.addEventListener('drop', (ev) => {
            ev.preventDefault();
            tr.classList.remove('is-drag-over');
            const toIdx = rowIndexByKey.get(rowKey);
            if (dragFromIndex !== null && toIdx !== undefined && dragFromIndex !== toIdx) {
              performRowReorder(dragFromIndex, toIdx);
            }
            dragFromIndex = null;
          });
        }

        for (let c = 0; c < visibleColumns.length; c++) {
          const col = visibleColumns[c];
          const td = doc.createElement('td');
          td.className = col.className ? `gc-td ${col.className}` : 'gc-td';
          bindCellListeners(td, rowKey, col.key);
          cells.set(col.key, td);
          tr.appendChild(td);
        }

        entry = { tr, cells, dragTd, thumbKeys: new Map() };
        rowDomMap.set(rowKey, entry);
      } else {
        const expectedColKeys = new Set(visibleColumns.map((c) => c.key));
        for (const [ck, cellTd] of entry.cells.entries()) {
          if (!expectedColKeys.has(ck)) {
            if (cellTd.parentNode) cellTd.parentNode.removeChild(cellTd);
            entry.cells.delete(ck);
          }
        }
        let cellCursor = entry.dragTd ? entry.dragTd.nextSibling : entry.tr.firstChild;
        for (let c = 0; c < visibleColumns.length; c++) {
          const col = visibleColumns[c];
          let td = entry.cells.get(col.key);
          if (!td) {
            td = doc.createElement('td');
            td.className = col.className ? `gc-td ${col.className}` : 'gc-td';
            bindCellListeners(td, rowKey, col.key);
            entry.cells.set(col.key, td);
          }
          if (td !== cellCursor) entry.tr.insertBefore(td, cellCursor);
          else cellCursor = cellCursor ? cellCursor.nextSibling : null;
        }
      }

      entry.tr.setAttribute('aria-rowindex', String(r + 1));

      if (entry.tr !== cursor) tbody.insertBefore(entry.tr, cursor);
      else cursor = cursor ? cursor.nextSibling : null;

      for (let c = 0; c < visibleColumns.length; c++) {
        const td = entry.cells.get(visibleColumns[c].key);
        if (td) renderCellContent(td, r, c, false);
      }

      if (nav.expandedKeys.has(rowKey)) {
        if (!detailDomMap.has(rowKey)) mountDetailRow(rowKey);
        const detailEntry = detailDomMap.get(rowKey);
        if (detailEntry) {
          if (detailEntry.tr !== cursor) tbody.insertBefore(detailEntry.tr, cursor);
          else cursor = cursor ? cursor.nextSibling : null;
          const matrixColIdx = visibleColumns.findIndex((c) => c.type === 'matrix');
          if (detailEntry.matrixEditor && matrixColIdx >= 0) {
            const meta = getCellMeta(r, matrixColIdx);
            const mv = readCellValue(rows[r], meta.column, meta.ctx);
            if (Array.isArray(mv)) detailEntry.matrixEditor.setValue(mv);
          }
        }
      }
    }

    const clampedFocus =
      clampCoord(nav.focus, rows.length, visibleColumns.length) ??
      (rows.length > 0 && visibleColumns.length > 0 ? { row: 0, col: 0 } : null);
    nav = {
      ...nav,
      focus: clampedFocus,
      anchor: clampCoord(nav.anchor, rows.length, visibleColumns.length) ?? clampedFocus,
    };
    syncSelectionClasses();
  }

  /** @param {number} fromIndex @param {number} toIndex */
  function performRowReorder(fromIndex, toIndex) {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= rows.length || toIndex >= rows.length) return;
    const prevRows = rows.slice();
    rows = reorderArray(rows, fromIndex, toIndex);
    rowKeys = rows.map((r, i) => getRowKey(r, i));
    rowIndexByKey = new Map(rowKeys.map((k, i) => [k, i]));
    reconcileRows();
    setActiveCoord(toIndex, nav.focus?.col ?? 0, false, true);
    if (typeof config.onReorder === 'function') {
      config.onReorder({ fromIndex, toIndex, rows: rows.slice() });
    }
    emitChange('commit', 'reorder', [
      {
        rowKey: rowKeys[toIndex],
        columnKey: '__order__',
        value: toIndex,
        previousValue: fromIndex,
        serialized: { fromIndex, toIndex, order: rowKeys.slice(), previousOrder: prevRows.map((r, i) => getRowKey(r, i)) },
      },
    ]);
  }

  /** @param {HTMLTableCellElement} td @param {string} rowKey @param {string} columnKey */
  function bindCellListeners(td, rowKey, columnKey) {
    td.addEventListener(
      'mousedown',
      (ev) => {
        if (activeEditor && activeEditor.td === td) return;
        const rIdx = rowIndexByKey.get(rowKey);
        const cIdx = visibleColumns.findIndex((c) => c.key === columnKey);
        if (rIdx === undefined || cIdx < 0) return;
        setActiveCoord(rIdx, cIdx, ev.shiftKey, true);
      },
      signal ? { signal } : false,
    );

    td.addEventListener(
      'dblclick',
      (ev) => {
        if (activeEditor && activeEditor.td === td) return;
        ev.preventDefault();
        const rIdx = rowIndexByKey.get(rowKey);
        const cIdx = visibleColumns.findIndex((c) => c.key === columnKey);
        if (rIdx === undefined || cIdx < 0) return;
        openCellEditor(rIdx, cIdx);
      },
      signal ? { signal } : false,
    );

    td.addEventListener(
      'click',
      () => {
        if (activeEditor && activeEditor.td === td) return;
        const rIdx = rowIndexByKey.get(rowKey);
        const cIdx = visibleColumns.findIndex((c) => c.key === columnKey);
        if (rIdx === undefined || cIdx < 0) return;
        const { type, column } = getCellMeta(rIdx, cIdx);
        const kind = type.baseType || type.name;
        if (!column.readonly && (kind === 'color' || kind === 'picker' || kind === 'matrix' || kind === 'enum')) {
          openCellEditor(rIdx, cIdx);
        }
      },
      signal ? { signal } : false,
    );

    td.addEventListener(
      'pointerdown',
      (ev) => {
        if (ev.button !== 0) return;
        if (activeEditor && activeEditor.td === td) return;
        const rIdx = rowIndexByKey.get(rowKey);
        const cIdx = visibleColumns.findIndex((c) => c.key === columnKey);
        if (rIdx === undefined || cIdx < 0) return;
        const { row, column, type, ctx } = getCellMeta(rIdx, cIdx);
        const kind = type.baseType || type.name;
        if (kind !== 'number' || column.readonly || ctx.options.scrub === false) return;
        const val = readCellValue(row, column, ctx);
        const startVal = typeof val === 'number' && Number.isFinite(val) ? val : 0;
        const step =
          typeof ctx.options.step === 'number' && ctx.options.step > 0
            ? ctx.options.step
            : ctx.options.integer
              ? 1
              : 0.05;
        activeScrub = {
          rowKey,
          columnKey,
          td,
          startX: ev.clientX,
          startVal,
          currentVal: startVal,
          active: false,
          txId: nextTxId(),
          step,
          min: typeof ctx.options.min === 'number' ? ctx.options.min : -Infinity,
          max: typeof ctx.options.max === 'number' ? ctx.options.max : Infinity,
          integer: Boolean(ctx.options.integer),
          ctx,
          type,
        };
      },
      signal ? { signal } : false,
    );
  }

  /** @param {KeyboardEvent} ev */
  function onGridKeyDown(ev) {
    if (destroyed) return;
    const target = /** @type {HTMLElement | null} */ (ev.target);
    if (target && target.closest && target.closest('[data-grid-core-matrix]')) return;
    if (activeEditor && target && (target === activeEditor.input || activeEditor.td.contains(target))) return;

    if (ev.key === 'Escape') {
      if (activePopover) {
        ev.preventDefault();
        ev.stopPropagation();
        closeActivePopover(true);
        return;
      }
      if (activeScrub && activeScrub.active) {
        ev.preventDefault();
        ev.stopPropagation();
        cancelActiveScrub();
        return;
      }
      if (activeEditor) {
        ev.preventDefault();
        ev.stopPropagation();
        cancelActiveEditor(true);
        return;
      }
      return;
    }

    if (rows.length === 0 || visibleColumns.length === 0) return;

    const curFocus = clampCoord(nav.focus, rows.length, visibleColumns.length) ?? { row: 0, col: 0 };

    if (reorderable && ev.altKey && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
      ev.preventDefault();
      ev.stopPropagation();
      const from = curFocus.row;
      const to = ev.key === 'ArrowUp' ? Math.max(0, from - 1) : Math.min(rows.length - 1, from + 1);
      if (from !== to) performRowReorder(from, to);
      return;
    }

    if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown' || ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
      ev.preventDefault();
      ev.stopPropagation();
      const dRow = ev.key === 'ArrowUp' ? -1 : ev.key === 'ArrowDown' ? 1 : 0;
      const dCol = ev.key === 'ArrowLeft' ? -1 : ev.key === 'ArrowRight' ? 1 : 0;
      const nextNav = moveFocus(nav, dRow, dCol, {
        rowCount: rows.length,
        colCount: visibleColumns.length,
        extendSelection: ev.shiftKey,
      });
      if (nextNav.focus) setActiveCoord(nextNav.focus.row, nextNav.focus.col, ev.shiftKey, true);
      return;
    }

    if (ev.key === 'Tab') {
      ev.preventDefault();
      ev.stopPropagation();
      const res = moveTab(nav, ev.shiftKey, {
        rowCount: rows.length,
        colCount: visibleColumns.length,
        wrapGrid: true,
      });
      if (res.state.focus) setActiveCoord(res.state.focus.row, res.state.focus.col, false, true);
      return;
    }

    if (ev.key === 'Home' || ev.key === 'End') {
      ev.preventDefault();
      ev.stopPropagation();
      const nextNav = moveHomeEnd(nav, ev.key === 'End' ? 'end' : 'home', {
        rowCount: rows.length,
        colCount: visibleColumns.length,
        ctrlKey: ev.ctrlKey || ev.metaKey,
      });
      if (nextNav.focus) setActiveCoord(nextNav.focus.row, nextNav.focus.col, false, true);
      return;
    }

    const { row, rowKey, column, type, ctx } = getCellMeta(curFocus.row, curFocus.col);
    const val = readCellValue(row, column, ctx);
    const intent = typeof type.keys === 'function' ? type.keys(ev, val, ctx) : null;

    if (intent === 'action') {
      ev.preventDefault();
      ev.stopPropagation();
      invokeAction(rowKey, column, row, ctx);
    } else if (intent === 'toggle') {
      ev.preventDefault();
      ev.stopPropagation();
      toggleBooleanCell(curFocus.row, curFocus.col);
    } else if (intent === 'expand') {
      ev.preventDefault();
      ev.stopPropagation();
      toggleExpandForRow(rowKey);
    } else if (intent === 'open') {
      ev.preventDefault();
      ev.stopPropagation();
      openCellEditor(curFocus.row, curFocus.col);
    } else if (intent === 'edit') {
      ev.preventDefault();
      ev.stopPropagation();
      const initialChar = isPrintableKey(ev) ? ev.key : undefined;
      openCellEditor(curFocus.row, curFocus.col, { initialChar });
    }
  }

  /** @param {ClipboardEvent} ev */
  function onGridCopy(ev) {
    if (destroyed || activeEditor) return;
    const target = /** @type {HTMLElement | null} */ (ev.target);
    if (target && target.closest && target.closest('[data-grid-core-matrix]')) return;
    if (!ev.clipboardData) return;
    ev.preventDefault();
    const tsv = serializeSelectionToTsv({
      rows,
      columns: visibleColumns,
      navState: nav,
      registry,
      getRowKey,
      resolvePickerLabel: config.resolvePickerLabel,
    });
    ev.clipboardData.setData('text/plain', tsv);
  }

  /** @param {ClipboardEvent} ev */
  function onGridPaste(ev) {
    if (destroyed || activeEditor) return;
    const target = /** @type {HTMLElement | null} */ (ev.target);
    if (target && target.closest && target.closest('[data-grid-core-matrix]')) return;
    const text = ev.clipboardData?.getData('text/plain') ?? '';
    if (!text) return;
    ev.preventDefault();

    const plan = planGridPaste({
      rawText: text,
      rows,
      columns: visibleColumns,
      navState: nav,
      registry,
      getRowKey,
    });

    if (plan.changes.length > 0) {
      for (const ch of plan.changes) {
        const rIdx = rowIndexByKey.get(ch.rowKey);
        const cIdx = visibleColumns.findIndex((c) => c.key === ch.columnKey);
        if (rIdx !== undefined && cIdx >= 0) {
          const col = visibleColumns[cIdx];
          if (typeof col.getValue !== 'function') rows[rIdx][col.key] = ch.value;
          const td = getCellElement(rIdx, cIdx);
          if (td) renderCellContent(td, rIdx, cIdx, true);
        }
      }
      emitChange('commit', 'paste', plan.changes);
    }

    if (plan.errors.length > 0) {
      const firstErr = plan.errors[0];
      const td = getCellElement(firstErr.row, firstErr.col);
      if (td) flashInvalidCell(td, firstErr.error);
    }
  }

  function cancelActiveScrub() {
    if (!activeScrub) return;
    const scrub = activeScrub;
    activeScrub = null;
    scrub.td.classList.remove('is-scrubbing');
    const rIdx = rowIndexByKey.get(scrub.rowKey);
    const cIdx = visibleColumns.findIndex((c) => c.key === scrub.columnKey);
    if (rIdx !== undefined && cIdx >= 0 && scrub.active) {
      applyCellValue(rIdx, cIdx, scrub.startVal, 'scrub', 'cancel', scrub.txId, scrub.startVal);
      renderCellContent(scrub.td, rIdx, cIdx, true);
    }
  }

  /** @param {PointerEvent} ev */
  function onWindowPointerMove(ev) {
    if (destroyed) return;
    if (activeResize) {
      const nextW = Math.max(48, Math.round(activeResize.startWidth + (ev.clientX - activeResize.startX)));
      columnWidths.set(activeResize.columnKey, nextW);
      activeResize.th.style.width = `${nextW}px`;
      return;
    }
    if (activeScrub) {
      const dx = ev.clientX - activeScrub.startX;
      if (!activeScrub.active && Math.abs(dx) < 4) return;
      activeScrub.active = true;
      activeScrub.td.classList.add('is-scrubbing');
      const mult = ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1;
      const effStep = activeScrub.integer ? Math.max(1, Math.round(activeScrub.step * mult)) : activeScrub.step * mult;
      const rawNext = activeScrub.startVal + Math.round(dx / 4) * effStep;
      const base = Number.isFinite(activeScrub.min) ? activeScrub.min : 0;
      let nextVal = activeScrub.integer ? Math.round(rawNext) : snapToStep(rawNext, effStep, base);
      if (Number.isFinite(activeScrub.min)) nextVal = Math.max(activeScrub.min, nextVal);
      if (Number.isFinite(activeScrub.max)) nextVal = Math.min(activeScrub.max, nextVal);
      nextVal = cleanFloat(nextVal);
      if (nextVal === activeScrub.currentVal) return;
      activeScrub.currentVal = nextVal;
      const scrubKey = activeScrub.columnKey;
      const rIdx = rowIndexByKey.get(activeScrub.rowKey);
      const cIdx = visibleColumns.findIndex((c) => c.key === scrubKey);
      if (rIdx !== undefined && cIdx >= 0) {
        applyCellValue(rIdx, cIdx, nextVal, 'scrub', 'preview', activeScrub.txId, activeScrub.startVal);
        renderCellContent(activeScrub.td, rIdx, cIdx, true);
      }
    }
  }

  function onWindowPointerUp() {
    if (destroyed) return;
    if (activeResize) activeResize = null;
    if (activeScrub) {
      const scrub = activeScrub;
      activeScrub = null;
      scrub.td.classList.remove('is-scrubbing');
      if (scrub.active) {
        const rIdx = rowIndexByKey.get(scrub.rowKey);
        const cIdx = visibleColumns.findIndex((c) => c.key === scrub.columnKey);
        if (rIdx !== undefined && cIdx >= 0) {
          applyCellValue(rIdx, cIdx, scrub.currentVal, 'scrub', 'commit', scrub.txId, scrub.startVal);
          renderCellContent(scrub.td, rIdx, cIdx, true);
        }
      }
    }
  }

  function flush() {
    if (pendingRaf !== null) {
      if (rafUsesTimeout) clearTimeout(/** @type {any} */ (pendingRaf));
      else if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(/** @type {number} */ (pendingRaf));
      pendingRaf = null;
    }
    if (destroyed || pendingPatches.size === 0) return;

    const batch = Array.from(pendingPatches.values());
    pendingPatches.clear();

    for (let i = 0; i < batch.length; i++) {
      const p = batch[i];
      const rIdx = rowIndexByKey.get(p.rowKey);
      const cIdx = visibleColumns.findIndex((c) => c.key === p.columnKey);
      if (rIdx === undefined || cIdx < 0) continue;
      if (isCellProtected(p.rowKey, p.columnKey)) continue;
      const col = visibleColumns[cIdx];
      if (typeof col.getValue !== 'function') rows[rIdx][col.key] = p.value;
      const td = getCellElement(rIdx, cIdx);
      if (td) renderCellContent(td, rIdx, cIdx, false);
    }
  }

  /** @param {CellPatch[]} patches */
  function patchCells(patches) {
    if (destroyed || !Array.isArray(patches) || patches.length === 0) return;
    for (let i = 0; i < patches.length; i++) {
      const p = patches[i];
      if (!p) continue;
      pendingPatches.set(`${p.rowKey}\0${p.columnKey}`, p);
    }
    if (pendingRaf === null) {
      if (win && typeof win.requestAnimationFrame === 'function') {
        rafUsesTimeout = false;
        pendingRaf = win.requestAnimationFrame(() => {
          pendingRaf = null;
          flush();
        });
      } else {
        rafUsesTimeout = true;
        pendingRaf = setTimeout(() => {
          pendingRaf = null;
          flush();
        }, 0);
      }
    }
  }

  const listenerOpts = signal ? { signal } : false;
  table.addEventListener('keydown', onGridKeyDown, listenerOpts);
  table.addEventListener('copy', onGridCopy, listenerOpts);
  table.addEventListener('paste', onGridPaste, listenerOpts);
  if (win) {
    win.addEventListener('pointermove', onWindowPointerMove, listenerOpts);
    win.addEventListener('pointerup', onWindowPointerUp, listenerOpts);
  }

  renderHeader();
  reconcileRows();

  return {
    element: root,
    registry,

    setRows(nextRows) {
      if (destroyed) return;
      rows = (nextRows ?? []).slice();
      rowKeys = rows.map((r, i) => getRowKey(r, i));
      rowIndexByKey = new Map(rowKeys.map((k, i) => [k, i]));
      reconcileRows();
    },

    setColumns(nextColumns) {
      if (destroyed) return;
      allColumns = (nextColumns ?? []).slice();
      visibleColumns = getVisibleColumns(allColumns);
      renderHeader();
      reconcileRows();
    },

    patchCells,
    updateCells: patchCells,
    flush,

    focusCell(rowIndex, colIndex) {
      if (destroyed) return;
      setActiveCoord(rowIndex, colIndex, false, true);
    },

    setRowExpanded(rowKey, expanded) {
      if (destroyed) return;
      toggleExpandForRow(rowKey, expanded);
    },

    getState() {
      return {
        active: nav.focus ? { ...nav.focus } : { row: 0, col: 0 },
        anchor: nav.anchor ? { ...nav.anchor } : { row: 0, col: 0 },
        expandedKeys: Array.from(nav.expandedKeys),
        isEditing: Boolean(activeEditor),
        hasOpenPopover: Boolean(activePopover),
      };
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;

      if (pendingRaf !== null) {
        if (rafUsesTimeout) clearTimeout(/** @type {any} */ (pendingRaf));
        else if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(/** @type {number} */ (pendingRaf));
        pendingRaf = null;
      }
      pendingPatches.clear();

      for (const timer of activeTimers) clearTimeout(timer);
      activeTimers.clear();

      if (activeEditor) {
        activeEditor.cleanup();
        activeEditor = null;
      }
      closeActivePopover(false);
      activeScrub = null;
      activeResize = null;

      for (const key of Array.from(detailDomMap.keys())) unmountDetailRow(key);
      rowDomMap.clear();

      if (controller) {
        controller.abort();
      } else {
        table.removeEventListener('keydown', onGridKeyDown);
        table.removeEventListener('copy', onGridCopy);
        table.removeEventListener('paste', onGridPaste);
        if (win) {
          win.removeEventListener('pointermove', onWindowPointerMove);
          win.removeEventListener('pointerup', onWindowPointerUp);
        }
      }

      unregisterGridRoot(root);
      if (root.parentNode) root.parentNode.removeChild(root);
    },
  };
}
