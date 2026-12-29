// @ts-check

import {
  applyClippedMatrixPaste,
  computeDeterminant,
  computeTrace,
  createIdentityMatrix,
  createZeroMatrix,
  formatMatrixTextBlock,
  invertMatrix,
  negateMatrix,
  parseMatrixBlockTokens,
  toNumericMatrix,
  transposeMatrix,
} from '../core/matrixMath.js';
import { stepNestedMatrixNav } from '../core/navigation.js';
import { cleanFloat, formatCleanNumber, snapToStep } from '../core/numberFormat.js';
import { isMixed } from '../core/symbols.js';

/**
 * @typedef {import('../core/matrixMath.js').MatrixCellValue} MatrixCellValue
 * @typedef {import('../core/matrixMath.js').MatrixData} MatrixData
 */

/**
 * @typedef {Object} MatrixEditorOptions
 * @property {MatrixData} value
 * @property {'numeric' | 'expression'} [mode='numeric']
 * @property {number} [decimals]
 * @property {number} [step=0.1]
 * @property {boolean} [showToolbar=true]
 * @property {boolean} [showReadout=true]
 * @property {boolean} [scrub=true]
 * @property {(expr: string, row: number, col: number) => { ok: boolean, value?: number, error?: string }} [evaluateCell]
 * @property {(event: { phase: 'preview' | 'commit' | 'cancel', transactionId: string, source: 'edit' | 'scrub' | 'paste' | 'op', value: MatrixData, previousValue: MatrixData }) => void} [onChange]
 * @property {(direction: 'up' | 'down' | 'left' | 'right' | 'escape') => void} [onExit]
 */

/**
 * @typedef {Object} MatrixEditorHandle
 * @property {HTMLElement} element
 * @property {(nextValue: MatrixData) => void} setValue
 * @property {(row?: number, col?: number) => void} focusCell
 * @property {() => void} destroy
 */

let matrixTxSeq = 0;

function nextMatrixTxId() {
  matrixTxSeq += 1;
  return `gc-mtx-${matrixTxSeq}`;
}

/** @param {MatrixData} m @returns {MatrixData} */
function cloneMatrix(m) {
  return m.map((row) => row.slice());
}

/**
 * @param {MatrixCellValue} cell
 * @param {'numeric' | 'expression'} mode
 * @param {number | undefined} decimals
 * @returns {string}
 */
function formatCellForInput(cell, mode, decimals) {
  if (isMixed(cell)) return '';
  if (typeof cell === 'number') return formatCleanNumber(cell, decimals);
  if (mode === 'expression') return String(cell ?? '');
  const n = Number(cell);
  return Number.isFinite(n) ? formatCleanNumber(n, decimals) : String(cell ?? '');
}

/**
 * Creates a standalone interactive DOM matrix editor.
 * @param {MatrixEditorOptions} options
 * @returns {MatrixEditorHandle}
 */
export function createMatrixEditor(options) {
  const rawDoc = typeof document !== 'undefined' ? document : null;
  if (!rawDoc) throw new Error('createMatrixEditor requires a DOM document');
  const doc = rawDoc;

  const mode = options.mode === 'expression' ? 'expression' : 'numeric';
  const decimals = options.decimals;
  const scrubStep = typeof options.step === 'number' && options.step > 0 ? options.step : 0.1;
  const allowScrub = options.scrub !== false && mode === 'numeric';

  /** @type {MatrixData} */
  let current = cloneMatrix(options.value);
  let destroyed = false;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const signal = controller?.signal;

  const root = doc.createElement('div');
  root.className = 'gc-matrix-editor';
  root.dataset.gridCoreMatrix = 'true';

  const toolbar = doc.createElement('div');
  toolbar.className = 'gc-matrix-toolbar';

  const opsWrap = doc.createElement('div');
  opsWrap.className = 'gc-matrix-ops';

  const readoutEl = doc.createElement('div');
  readoutEl.className = 'gc-matrix-readout';

  /**
   * @param {'preview' | 'commit' | 'cancel'} phase
   * @param {'edit' | 'scrub' | 'paste' | 'op'} source
   * @param {MatrixData} nextVal
   * @param {MatrixData} prevVal
   * @param {string} [txId]
   */
  function emit(phase, source, nextVal, prevVal, txId) {
    if (typeof options.onChange === 'function') {
      options.onChange({
        phase,
        transactionId: txId ?? nextMatrixTxId(),
        source,
        value: cloneMatrix(nextVal),
        previousValue: cloneMatrix(prevVal),
      });
    }
  }

  /** @param {'identity' | 'zero' | 'transpose' | 'negate' | 'invert'} op */
  function applyOp(op) {
    const prev = cloneMatrix(current);
    const rows = current.length;
    const cols = current[0]?.length ?? 0;
    /** @type {MatrixData | null} */
    let next = null;
    if (op === 'identity') next = createIdentityMatrix(rows, cols, mode);
    else if (op === 'zero') next = createZeroMatrix(rows, cols, mode);
    else if (op === 'transpose' && rows === cols) next = transposeMatrix(current);
    else if (op === 'negate') next = negateMatrix(current);
    else if (op === 'invert') {
      const inv = invertMatrix(current, mode);
      if (inv.ok) next = inv.value;
    }
    if (!next) return;
    current = next;
    syncInputsFromCurrent();
    updateReadout();
    emit('commit', 'op', current, prev);
  }

  /**
   * @param {string} label
   * @param {string} title
   * @param {'identity' | 'zero' | 'transpose' | 'negate' | 'invert'} op
   */
  function addOpButton(label, title, op) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'gc-matrix-op-btn';
    btn.textContent = label;
    btn.title = title;
    btn.dataset.matrixOp = op;
    btn.addEventListener('click', () => applyOp(op), signal ? { signal } : false);
    opsWrap.appendChild(btn);
  }

  if (options.showToolbar !== false) {
    addOpButton('I', 'Identity matrix', 'identity');
    addOpButton('0', 'Zero matrix', 'zero');
    addOpButton('T', 'Transpose matrix', 'transpose');
    addOpButton('−', 'Negate matrix', 'negate');
    if (mode === 'numeric') addOpButton('A⁻¹', 'Invert matrix', 'invert');
    toolbar.appendChild(opsWrap);
    if (options.showReadout !== false) toolbar.appendChild(readoutEl);
    root.appendChild(toolbar);
  }

  const table = doc.createElement('table');
  table.className = 'gc-matrix-table';
  table.setAttribute('role', 'grid');
  const tbody = doc.createElement('tbody');
  table.appendChild(tbody);
  root.appendChild(table);

  /** @type {HTMLInputElement[][]} */
  let inputs = [];

  /** @type {{ row: number, col: number, startX: number, startVal: number, prevMatrix: MatrixData, txId: string } | null} */
  let activeScrub = null;

  function updateReadout() {
    if (options.showReadout === false) return;
    const numeric = toNumericMatrix(current);
    if (!numeric || numeric.length !== numeric[0]?.length) {
      readoutEl.textContent = `${current.length}×${current[0]?.length ?? 0}`;
      return;
    }
    const det = computeDeterminant(numeric);
    const tr = computeTrace(numeric);
    const parts = [];
    if (det !== null) parts.push(`det ${formatCleanNumber(det, 3)}`);
    if (tr !== null) parts.push(`tr ${formatCleanNumber(tr, 3)}`);
    readoutEl.textContent = parts.join('  ·  ');
  }

  function syncInputsFromCurrent() {
    for (let r = 0; r < current.length; r++) {
      for (let c = 0; c < (current[r]?.length ?? 0); c++) {
        const input = inputs[r]?.[c];
        if (!input || doc.activeElement === input) continue;
        const val = current[r][c];
        input.value = formatCellForInput(val, mode, decimals);
        input.placeholder = isMixed(val) ? 'Multiple' : '';
        input.classList.remove('is-invalid');
      }
    }
  }

  /**
   * @param {number} r
   * @param {number} c
   * @param {HTMLInputElement} input
   * @returns {boolean}
   */
  function commitCellDraft(r, c, input) {
    const raw = input.value.trim();
    const prevVal = current[r][c];
    if (isMixed(prevVal) && raw === '') {
      input.classList.remove('is-invalid');
      return true;
    }

    /** @type {number | string} */
    let nextCell;
    if (mode === 'numeric') {
      if (!raw || raw.includes(',')) {
        input.value = formatCellForInput(prevVal, mode, decimals);
        input.classList.add('is-invalid-flash');
        setTimeout(() => input.classList.remove('is-invalid-flash'), 900);
        return false;
      }
      const n = Number(raw.replace(/\u2212/g, '-'));
      if (!Number.isFinite(n)) {
        input.value = formatCellForInput(prevVal, mode, decimals);
        input.classList.add('is-invalid-flash');
        setTimeout(() => input.classList.remove('is-invalid-flash'), 900);
        return false;
      }
      nextCell = cleanFloat(n);
    } else {
      if (typeof options.evaluateCell === 'function') {
        const res = options.evaluateCell(raw, r, c);
        if (res && res.ok === false) {
          input.value = formatCellForInput(prevVal, mode, decimals);
          input.classList.add('is-invalid-flash');
          setTimeout(() => input.classList.remove('is-invalid-flash'), 900);
          return false;
        }
      }
      nextCell = raw;
    }

    if (nextCell === prevVal) {
      input.value = formatCellForInput(nextCell, mode, decimals);
      return true;
    }
    const prevMatrix = cloneMatrix(current);
    current[r][c] = nextCell;
    input.value = formatCellForInput(nextCell, mode, decimals);
    input.placeholder = '';
    updateReadout();
    emit('commit', 'edit', current, prevMatrix);
    return true;
  }

  function buildCells() {
    tbody.innerHTML = '';
    inputs = [];
    const rowCount = current.length;
    const colCount = current[0]?.length ?? 0;

    for (let r = 0; r < rowCount; r++) {
      const tr = doc.createElement('tr');
      /** @type {HTMLInputElement[]} */
      const rowInputs = [];
      for (let c = 0; c < colCount; c++) {
        const td = doc.createElement('td');
        td.className = 'gc-matrix-cell';

        const cellWrap = doc.createElement('div');
        cellWrap.className = 'gc-matrix-cell-inner';

        const input = doc.createElement('input');
        input.type = 'text';
        input.className = 'gc-matrix-input';
        input.dataset.matrixRow = String(r);
        input.dataset.matrixCol = String(c);
        input.setAttribute('aria-label', `Row ${r + 1}, Column ${c + 1}`);
        const val = current[r][c];
        input.value = formatCellForInput(val, mode, decimals);
        if (isMixed(val)) input.placeholder = 'Multiple';

        input.addEventListener(
          'keydown',
          (ev) => {
            if (ev.key === 'Escape') {
              ev.preventDefault();
              ev.stopPropagation();
              input.value = formatCellForInput(current[r][c], mode, decimals);
              input.classList.remove('is-invalid');
              if (typeof options.onExit === 'function') options.onExit('escape');
              return;
            }
            if (ev.key === 'Enter') {
              ev.preventDefault();
              ev.stopPropagation();
              commitCellDraft(r, c, input);
              const nextR = r + 1;
              if (nextR < rowCount) {
                inputs[nextR]?.[c]?.focus();
                inputs[nextR]?.[c]?.select();
              } else if (typeof options.onExit === 'function') {
                options.onExit('down');
              }
              return;
            }
            if (ev.key === 'Tab') {
              ev.preventDefault();
              ev.stopPropagation();
              commitCellDraft(r, c, input);
              const flat = r * colCount + c + (ev.shiftKey ? -1 : 1);
              if (flat < 0) {
                if (typeof options.onExit === 'function') options.onExit('left');
              } else if (flat >= rowCount * colCount) {
                if (typeof options.onExit === 'function') options.onExit('right');
              } else {
                const target = inputs[Math.floor(flat / colCount)]?.[flat % colCount];
                if (target) {
                  target.focus();
                  target.select();
                }
              }
              return;
            }
            if (
              ev.key === 'ArrowLeft' ||
              ev.key === 'ArrowRight' ||
              ev.key === 'ArrowUp' ||
              ev.key === 'ArrowDown'
            ) {
              const selStart = input.selectionStart ?? 0;
              const selEnd = input.selectionEnd ?? input.value.length;
              const len = input.value.length;
              if (ev.key === 'ArrowLeft' && !(selStart === 0 && selEnd === 0)) return;
              if (ev.key === 'ArrowRight' && !(selStart === len && selEnd === len)) return;

              /** @type {'up' | 'down' | 'left' | 'right'} */
              const dir =
                ev.key === 'ArrowUp'
                  ? 'up'
                  : ev.key === 'ArrowDown'
                    ? 'down'
                    : ev.key === 'ArrowLeft'
                      ? 'left'
                      : 'right';

              const step = stepNestedMatrixNav(r, c, dir, rowCount, colCount);
              ev.preventDefault();
              ev.stopPropagation();
              commitCellDraft(r, c, input);
              if (step.inside === false) {
                if (typeof options.onExit === 'function') options.onExit(step.exitDir);
              } else {
                const target = inputs[step.row]?.[step.col];
                if (target) {
                  target.focus();
                  target.select();
                }
              }
            }
          },
          signal ? { signal } : false,
        );

        input.addEventListener(
          'blur',
          () => {
            if (!destroyed) commitCellDraft(r, c, input);
          },
          signal ? { signal } : false,
        );

        input.addEventListener(
          'paste',
          (ev) => {
            const text = ev.clipboardData?.getData('text/plain') ?? '';
            if (!text) return;
            const parsedTokens = parseMatrixBlockTokens(text);
            const isMultiCell = parsedTokens.length > 1 || (parsedTokens[0]?.length ?? 0) > 1;
            if (!isMultiCell) return;
            ev.preventDefault();
            ev.stopPropagation();
            const prevMatrix = cloneMatrix(current);
            const res = applyClippedMatrixPaste(current, parsedTokens, r, c, { mode });
            if (res.ok && res.value && res.appliedCount > 0) {
              current = res.value;
              for (let rr = 0; rr < current.length; rr++) {
                for (let cc = 0; cc < (current[rr]?.length ?? 0); cc++) {
                  const el = inputs[rr]?.[cc];
                  if (el) {
                    el.value = formatCellForInput(current[rr][cc], mode, decimals);
                    el.placeholder = isMixed(current[rr][cc]) ? 'Multiple' : '';
                  }
                }
              }
              updateReadout();
              emit('commit', 'paste', current, prevMatrix);
            }
          },
          signal ? { signal } : false,
        );

        input.addEventListener(
          'copy',
          (ev) => {
            const selStart = input.selectionStart ?? 0;
            const selEnd = input.selectionEnd ?? 0;
            if (selStart === selEnd && ev.clipboardData) {
              ev.preventDefault();
              ev.clipboardData.setData('text/plain', formatMatrixTextBlock(current, { compact: false, decimals }));
            }
          },
          signal ? { signal } : false,
        );

        cellWrap.appendChild(input);

        if (allowScrub) {
          const grip = doc.createElement('span');
          grip.className = 'gc-matrix-scrub-grip';
          grip.title = 'Drag horizontally to scrub';
          grip.textContent = '⋮';
          grip.addEventListener(
            'pointerdown',
            (ev) => {
              ev.preventDefault();
              const baseVal = typeof current[r][c] === 'number' ? /** @type {number} */ (current[r][c]) : 0;
              activeScrub = {
                row: r,
                col: c,
                startX: ev.clientX,
                startVal: baseVal,
                prevMatrix: cloneMatrix(current),
                txId: nextMatrixTxId(),
              };
            },
            signal ? { signal } : false,
          );
          cellWrap.appendChild(grip);
        }

        td.appendChild(cellWrap);
        tr.appendChild(td);
        rowInputs.push(input);
      }
      tbody.appendChild(tr);
      inputs.push(rowInputs);
    }
    updateReadout();
  }

  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);

  /** @param {PointerEvent} ev */
  function onWindowPointerMove(ev) {
    if (!activeScrub) return;
    const dx = ev.clientX - activeScrub.startX;
    const stepMult = ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1;
    const delta = Math.round(dx / 4) * scrubStep * stepMult;
    const nextVal = cleanFloat(snapToStep(activeScrub.startVal + delta, scrubStep * stepMult, 0));
    if (current[activeScrub.row][activeScrub.col] === nextVal) return;
    current[activeScrub.row][activeScrub.col] = nextVal;
    const input = inputs[activeScrub.row]?.[activeScrub.col];
    if (input) input.value = formatCellForInput(nextVal, mode, decimals);
    updateReadout();
    emit('preview', 'scrub', current, activeScrub.prevMatrix, activeScrub.txId);
  }

  function onWindowPointerUp() {
    if (!activeScrub) return;
    const scrub = activeScrub;
    activeScrub = null;
    emit('commit', 'scrub', current, scrub.prevMatrix, scrub.txId);
  }

  if (win && allowScrub) {
    win.addEventListener('pointermove', onWindowPointerMove, signal ? { signal } : false);
    win.addEventListener('pointerup', onWindowPointerUp, signal ? { signal } : false);
  }

  buildCells();

  return {
    element: root,
    setValue(nextValue) {
      if (destroyed) return;
      const sameShape =
        Array.isArray(nextValue) &&
        nextValue.length === current.length &&
        (nextValue[0]?.length ?? 0) === (current[0]?.length ?? 0);
      current = cloneMatrix(nextValue);
      if (!sameShape) buildCells();
      else {
        syncInputsFromCurrent();
        updateReadout();
      }
    },
    focusCell(row = 0, col = 0) {
      const target = inputs[row]?.[col];
      if (target && typeof target.focus === 'function') {
        target.focus();
        target.select();
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      activeScrub = null;
      if (controller) {
        controller.abort();
      } else if (win) {
        win.removeEventListener('pointermove', onWindowPointerMove);
        win.removeEventListener('pointerup', onWindowPointerUp);
      }
    },
  };
}
