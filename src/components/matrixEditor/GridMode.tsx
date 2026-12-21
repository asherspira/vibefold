import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  FlipHorizontal2,
  GripVertical,
  RotateCcw,
} from 'lucide-react';
import {
  evaluateMatrixGrid,
  formatMatrixNumber,
  isPlainNumericLiteral,
} from '../../utils/matrixEditor/cellEval';
import {
  MAX_AXIS_LABEL_LENGTH,
  labelsDifferFromDefaults,
  sanitizeAxisLabel,
} from '../../utils/matrixEditor/labels';
import {
  checkInvertCapability,
  createIdentityExprs,
  createZeroExprs,
  invertNumericMatrixExprs,
  negateMatrixExprs,
  transposeMatrixExprs,
} from '../../utils/matrixEditor/ops';
import { parseMatrixBlockUnconstrained } from '../../utils/matrixEditor/textBlock';
import {
  cloneAxisLabels,
  cloneMatrixExprs,
  type CellEvalContext,
  type MatrixAxisLabels,
  type MatrixDims,
  type MatrixExprs,
} from '../../utils/matrixEditor/types';

export interface GridModeProps {
  cells: MatrixExprs;
  dims: MatrixDims;
  labels: MatrixAxisLabels;
  defaultLabels: MatrixAxisLabels;
  evalCtx: CellEvalContext;
  hoveredCell: { row: number; col: number } | null;
  onHoverCell: (cell: { row: number; col: number } | null) => void;
  onChangeCells: (nextCells: MatrixExprs, options?: { recordHistory?: boolean }) => void;
  onChangeLabels: (nextLabels: MatrixAxisLabels) => void;
  onResetLabels: () => void;
}

export const GridMode: React.FC<GridModeProps> = ({
  cells,
  dims,
  labels,
  defaultLabels,
  evalCtx,
  hoveredCell,
  onHoverCell,
  onChangeCells,
  onChangeLabels,
  onResetLabels,
}) => {
  const inputRefs = useRef<(HTMLInputElement | null)[][]>([]);
  const [editingLabel, setEditingLabel] = useState<{
    axis: 'rows' | 'cols';
    index: number;
    draft: string;
  } | null>(null);
  const [opNotice, setOpNotice] = useState<string | null>(null);

  const evaluated = useMemo(
    () => evaluateMatrixGrid(cells, evalCtx),
    [cells, evalCtx]
  );

  const invertCap = useMemo(
    () => checkInvertCapability(cells, evalCtx),
    [cells, evalCtx]
  );

  const hasCustomLabels =
    labelsDifferFromDefaults(labels.rows, defaultLabels.rows) ||
    labelsDifferFromDefaults(labels.cols, defaultLabels.cols);

  const setCellRef = (r: number, c: number, el: HTMLInputElement | null) => {
    if (!inputRefs.current[r]) inputRefs.current[r] = [];
    inputRefs.current[r][c] = el;
  };

  const focusCell = (r: number, c: number) => {
    const clampedR = Math.max(0, Math.min(dims.rows - 1, r));
    const clampedC = Math.max(0, Math.min(dims.cols - 1, c));
    const target = inputRefs.current[clampedR]?.[clampedC];
    if (target) {
      target.focus();
      target.select();
    }
  };

  const updateCell = (r: number, c: number, val: string) => {
    const next = cloneMatrixExprs(cells);
    next[r][c] = val;
    setOpNotice(null);
    onChangeCells(next);
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    r: number,
    c: number
  ) => {
    const input = e.currentTarget;
    const selStart = input.selectionStart ?? 0;
    const selEnd = input.selectionEnd ?? 0;
    const valLen = input.value.length;

    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      if (e.shiftKey) {
        focusCell(r > 0 ? r - 1 : dims.rows - 1, c);
      } else {
        focusCell(r < dims.rows - 1 ? r + 1 : 0, c);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusCell(r + 1, c);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusCell(r - 1, c);
      return;
    }
    if (e.key === 'ArrowLeft' && selStart === 0 && selEnd === 0) {
      e.preventDefault();
      if (c > 0) focusCell(r, c - 1);
      else if (r > 0) focusCell(r - 1, dims.cols - 1);
      return;
    }
    if (e.key === 'ArrowRight' && selStart === valLen && selEnd === valLen) {
      e.preventDefault();
      if (c < dims.cols - 1) focusCell(r, c + 1);
      else if (r < dims.rows - 1) focusCell(r + 1, 0);
    }
  };

  const handleCellPaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    startR: number,
    startC: number
  ) => {
    const raw = e.clipboardData.getData('text');
    if (!raw) return;
    // Detect multi-cell paste (newlines, tabs, commas outside parens, or multiple space-separated tokens)
    const block = parseMatrixBlockUnconstrained(raw);
    const isMultiCell = block.length > 1 || (block[0] && block[0].length > 1);
    if (!isMultiCell) return;

    e.preventDefault();
    const next = cloneMatrixExprs(cells);
    for (let dr = 0; dr < block.length; dr++) {
      const tr = startR + dr;
      if (tr >= dims.rows) break;
      for (let dc = 0; dc < block[dr].length; dc++) {
        const tc = startC + dc;
        if (tc >= dims.cols) break;
        next[tr][tc] = block[dr][dc];
      }
    }
    setOpNotice(null);
    onChangeCells(next);
  };

  const handleScrubPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    r: number,
    c: number
  ) => {
    const raw = cells[r][c];
    if (!isPlainNumericLiteral(raw)) return;
    e.preventDefault();
    const startX = e.clientX;
    const baseVal = Number(raw.trim());
    if (!Number.isFinite(baseVal)) return;

    const baseCells = cloneMatrixExprs(cells);
    let lastFormatted = raw.trim();
    let hasRecordedUndo = false;

    const handleMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const step = ev.shiftKey ? 0.01 : ev.altKey ? 1 : 0.1;
      const deltaSteps = Math.round(dx / 6);
      const nextVal = baseVal + deltaSteps * step;
      const formatted = formatMatrixNumber(nextVal);
      if (formatted === lastFormatted) return;
      lastFormatted = formatted;
      const next = cloneMatrixExprs(baseCells);
      next[r][c] = formatted;
      onChangeCells(next, { recordHistory: !hasRecordedUndo });
      hasRecordedUndo = true;
    };

    const handleEnd = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleEnd);
      window.removeEventListener('pointercancel', handleEnd);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleEnd);
    window.addEventListener('pointercancel', handleEnd);
  };

  const commitLabelEdit = () => {
    if (!editingLabel) return;
    const next = cloneAxisLabels(labels);
    const fallback = defaultLabels[editingLabel.axis][editingLabel.index];
    next[editingLabel.axis][editingLabel.index] = sanitizeAxisLabel(
      editingLabel.draft,
      fallback
    );
    onChangeLabels(next);
    setEditingLabel(null);
  };

  const handleInvert = () => {
    const res = invertNumericMatrixExprs(cells, evalCtx);
    if (!res.ok) {
      setOpNotice(res.reason);
      return;
    }
    setOpNotice(null);
    onChangeCells(res.cells);
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Toolbar (§6) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setOpNotice(null);
              onChangeCells(createIdentityExprs(dims));
            }}
            className="whitespace-nowrap rounded border border-slate-700/90 bg-slate-900 px-2.5 py-1 font-mono text-[11px] text-slate-200 transition hover:border-cyan-500/70 hover:text-cyan-100"
          >
            Identity
          </button>
          <button
            type="button"
            onClick={() => {
              setOpNotice(null);
              onChangeCells(createZeroExprs(dims));
            }}
            className="whitespace-nowrap rounded border border-slate-700/90 bg-slate-900 px-2.5 py-1 font-mono text-[11px] text-slate-200 transition hover:border-cyan-500/70 hover:text-cyan-100"
          >
            Zero
          </button>
          <button
            type="button"
            onClick={() => {
              setOpNotice(null);
              onChangeCells(transposeMatrixExprs(cells));
            }}
            className="flex items-center gap-1 whitespace-nowrap rounded border border-slate-700/90 bg-slate-900 px-2.5 py-1 font-mono text-[11px] text-slate-200 transition hover:border-cyan-500/70 hover:text-cyan-100"
          >
            <FlipHorizontal2 className="h-3 w-3" />
            <span>Transpose</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOpNotice(null);
              onChangeCells(negateMatrixExprs(cells));
            }}
            className="whitespace-nowrap rounded border border-slate-700/90 bg-slate-900 px-2.5 py-1 font-mono text-[11px] text-slate-200 transition hover:border-cyan-500/70 hover:text-cyan-100"
          >
            Negate
          </button>
          <button
            type="button"
            disabled={!invertCap.canInvert}
            onClick={handleInvert}
            title={invertCap.reason ?? 'Invert numeric matrix'}
            className="whitespace-nowrap rounded border border-slate-700/90 bg-slate-900 px-2.5 py-1 font-mono text-[11px] text-slate-200 transition hover:border-cyan-500/70 hover:text-cyan-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Invert
          </button>
        </div>

        {hasCustomLabels && (
          <button
            type="button"
            onClick={onResetLabels}
            className="flex items-center gap-1 whitespace-nowrap rounded border border-slate-800 bg-slate-950 px-2 py-1 text-[10.5px] text-slate-400 transition hover:border-slate-700 hover:text-slate-200"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset labels</span>
          </button>
        )}
      </div>

      {/* Expanded 3×3 Grid with editable row/col labels */}
      <div className="flex flex-col gap-2 py-1">
        {/* Column headers */}
        <div
          className="grid items-center gap-2 pl-16"
          style={{ gridTemplateColumns: `repeat(${dims.cols}, minmax(0, 1fr))` }}
        >
          {labels.cols.map((colLbl, cIdx) => {
            const isEditing =
              editingLabel?.axis === 'cols' && editingLabel.index === cIdx;
            return isEditing ? (
              <input
                key={`col-edit-${cIdx}`}
                type="text"
                autoFocus
                maxLength={MAX_AXIS_LABEL_LENGTH}
                value={editingLabel.draft}
                onChange={(e) =>
                  setEditingLabel({ ...editingLabel, draft: e.target.value })
                }
                onBlur={commitLabelEdit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    commitLabelEdit();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setEditingLabel(null);
                  }
                }}
                aria-label={`Edit column ${cIdx + 1} label`}
                className="mx-auto w-24 rounded border border-pink-400/80 bg-slate-950 px-1.5 py-0.5 text-center font-mono text-xs text-pink-100 outline-none"
              />
            ) : (
              <button
                key={`col-lbl-${cIdx}`}
                type="button"
                onDoubleClick={() =>
                  setEditingLabel({ axis: 'cols', index: cIdx, draft: colLbl })
                }
                onClick={() =>
                  setEditingLabel({ axis: 'cols', index: cIdx, draft: colLbl })
                }
                title="Click to rename column label (max 12 chars)"
                className="truncate rounded px-1.5 py-0.5 text-center font-mono text-xs text-pink-300/85 transition hover:bg-slate-800/70 hover:text-pink-200"
              >
                {colLbl}
              </button>
            );
          })}
        </div>

        {/* Bracketed rows */}
        <div className="flex items-stretch gap-2">
          {/* Row labels column */}
          <div
            className="grid w-14 shrink-0 gap-2 py-2"
            style={{ gridTemplateRows: `repeat(${dims.rows}, minmax(0, 1fr))` }}
          >
            {labels.rows.map((rowLbl, rIdx) => {
              const isEditing =
                editingLabel?.axis === 'rows' && editingLabel.index === rIdx;
              return isEditing ? (
                <input
                  key={`row-edit-${rIdx}`}
                  type="text"
                  autoFocus
                  maxLength={MAX_AXIS_LABEL_LENGTH}
                  value={editingLabel.draft}
                  onChange={(e) =>
                    setEditingLabel({ ...editingLabel, draft: e.target.value })
                  }
                  onBlur={commitLabelEdit}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      commitLabelEdit();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setEditingLabel(null);
                    }
                  }}
                  aria-label={`Edit row ${rIdx + 1} label`}
                  className="my-auto w-full rounded border border-emerald-400/80 bg-slate-950 px-1 py-0.5 text-right font-mono text-xs text-emerald-100 outline-none"
                />
              ) : (
                <button
                  key={`row-lbl-${rIdx}`}
                  type="button"
                  onDoubleClick={() =>
                    setEditingLabel({ axis: 'rows', index: rIdx, draft: rowLbl })
                  }
                  onClick={() =>
                    setEditingLabel({ axis: 'rows', index: rIdx, draft: rowLbl })
                  }
                  title="Click to rename row label (max 12 chars)"
                  className="my-auto truncate rounded px-1.5 py-1 text-right font-mono text-xs text-emerald-300/85 transition hover:bg-slate-800/70 hover:text-emerald-200"
                >
                  {rowLbl}
                </button>
              );
            })}
          </div>

          {/* Bracketed matrix inputs */}
          <div className="relative flex-1 rounded-sm border-x-2 border-slate-600/85 px-2.5 py-2">
            <div className="pointer-events-none absolute top-0 left-0 h-[2px] w-2.5 bg-slate-600/85" />
            <div className="pointer-events-none absolute bottom-0 left-0 h-[2px] w-2.5 bg-slate-600/85" />
            <div className="pointer-events-none absolute top-0 right-0 h-[2px] w-2.5 bg-slate-600/85" />
            <div className="pointer-events-none absolute right-0 bottom-0 h-[2px] w-2.5 bg-slate-600/85" />

            <div
              className="grid gap-2"
              style={{ gridTemplateColumns: `repeat(${dims.cols}, minmax(0, 1fr))` }}
            >
              {cells.map((row, r) =>
                row.map((val, c) => {
                  const res = evaluated.results[r]?.[c];
                  const cellErr = res?.kind === 'error' ? res.message : null;
                  const isNumeric = isPlainNumericLiteral(val);
                  const isHovered = hoveredCell?.row === r && hoveredCell?.col === c;

                  return (
                    <div
                      key={`grid-${r}-${c}`}
                      onMouseEnter={() => onHoverCell({ row: r, col: c })}
                      onMouseLeave={() => onHoverCell(null)}
                      className={`group relative flex items-center rounded border transition ${
                        cellErr
                          ? 'border-rose-500/90 bg-rose-950/35'
                          : isHovered
                            ? 'border-cyan-500/80 bg-slate-950'
                            : 'border-slate-800 bg-slate-950 focus-within:border-cyan-500/80'
                      }`}
                    >
                      {/* Left numeric scrub handle */}
                      <div
                        onPointerDown={(e) => handleScrubPointerDown(e, r, c)}
                        title={
                          isNumeric
                            ? 'Drag horizontally to scrub value (Shift = 0.01, Alt = 1)'
                            : 'Scrubbing available on purely numeric cells'
                        }
                        className={`flex h-full items-center pl-1 pr-0.5 select-none ${
                          isNumeric
                            ? 'cursor-ew-resize text-slate-600 hover:text-cyan-300'
                            : 'cursor-default text-slate-800'
                        }`}
                      >
                        <GripVertical className="h-3.5 w-3.5" />
                      </div>

                      <input
                        ref={(el) => setCellRef(r, c, el)}
                        type="text"
                        spellCheck={false}
                        value={val}
                        aria-label={`Grid cell row ${r + 1} col ${c + 1}`}
                        onChange={(e) => updateCell(r, c, e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(e, r, c)}
                        onPaste={(e) => handleCellPaste(e, r, c)}
                        title={cellErr ?? `Entry (${r + 1}, ${c + 1})`}
                        className={`w-full min-w-0 bg-transparent py-2 pr-2.5 pl-0.5 text-center font-mono text-[14px] tabular-nums outline-none ${
                          cellErr ? 'text-rose-200' : 'text-slate-100'
                        }`}
                      />
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Inline error or operation notice */}
      {evaluated.firstError && (
        <div className="flex items-center gap-1.5 font-mono text-xs text-rose-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{evaluated.firstError}</span>
        </div>
      )}
      {opNotice && !evaluated.firstError && (
        <div className="flex items-center gap-1.5 font-mono text-xs text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{opNotice}</span>
        </div>
      )}

      <p className="text-[11px] text-slate-500">
        Navigate with <kbd className="font-mono text-slate-300">Tab</kbd>, arrow keys, or{' '}
        <kbd className="font-mono text-slate-300">Enter</kbd>. Drag the left handle of numeric cells
        to scrub (Shift: 0.01, Alt: 1), or paste a multi-cell block into any cell.
      </p>
    </div>
  );
};
