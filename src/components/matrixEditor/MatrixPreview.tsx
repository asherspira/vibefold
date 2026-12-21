import React, { useMemo } from 'react';
import {
  evaluateMatrixGrid,
  formatMatrixNumber,
} from '../../utils/matrixEditor/cellEval';
import { computeMatrixPreviewStats } from '../../utils/matrixEditor/ops';
import type {
  CellEvalContext,
  MatrixAxisLabels,
  MatrixDims,
  MatrixExprs,
} from '../../utils/matrixEditor/types';

export interface MatrixPreviewProps {
  cells: MatrixExprs;
  dims: MatrixDims;
  labels: MatrixAxisLabels;
  evalCtx: CellEvalContext;
  hoveredCell: { row: number; col: number } | null;
  onHoverCell: (cell: { row: number; col: number } | null) => void;
}

export const MatrixPreview: React.FC<MatrixPreviewProps> = ({
  cells,
  dims,
  labels,
  evalCtx,
  hoveredCell,
  onHoverCell,
}) => {
  const evaluated = useMemo(
    () => evaluateMatrixGrid(cells, evalCtx),
    [cells, evalCtx]
  );

  const stats = useMemo(
    () => computeMatrixPreviewStats(cells, evalCtx),
    [cells, evalCtx]
  );

  return (
    <aside className="flex flex-col gap-3 rounded-md border border-slate-800/90 bg-slate-950/60 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-semibold text-slate-200">Draft preview</h3>
        <span className="font-mono text-[10px] text-slate-500 tabular-nums">
          {dims.rows}×{dims.cols}
          {stats.hasCoords ? ' · @(0,0)' : ''}
        </span>
      </div>

      {/* Read-only mini matrix with row & column labels */}
      <div className="flex flex-col gap-1">
        {/* Column labels */}
        <div
          className="grid gap-1 pl-10"
          style={{ gridTemplateColumns: `repeat(${dims.cols}, minmax(0, 1fr))` }}
        >
          {labels.cols.map((colLbl, c) => (
            <div
              key={`prev-col-${c}`}
              className="truncate text-center font-mono text-[10px] text-pink-300/80"
              title={colLbl}
            >
              {colLbl}
            </div>
          ))}
        </div>

        {/* Rows with brackets */}
        <div className="flex items-stretch gap-1.5">
          <div
            className="grid w-8 shrink-0 gap-1 py-1"
            style={{ gridTemplateRows: `repeat(${dims.rows}, minmax(0, 1fr))` }}
          >
            {labels.rows.map((rowLbl, r) => (
              <div
                key={`prev-row-${r}`}
                className="flex items-center justify-end truncate font-mono text-[10px] text-emerald-300/80"
                title={rowLbl}
              >
                {rowLbl}
              </div>
            ))}
          </div>

          <div className="relative flex-1 rounded-sm border-x-2 border-slate-600/80 px-1.5 py-1">
            <div className="pointer-events-none absolute top-0 left-0 h-[1.5px] w-1.5 bg-slate-600/80" />
            <div className="pointer-events-none absolute bottom-0 left-0 h-[1.5px] w-1.5 bg-slate-600/80" />
            <div className="pointer-events-none absolute top-0 right-0 h-[1.5px] w-1.5 bg-slate-600/80" />
            <div className="pointer-events-none absolute right-0 bottom-0 h-[1.5px] w-1.5 bg-slate-600/80" />

            <div
              className="grid gap-1"
              style={{ gridTemplateColumns: `repeat(${dims.cols}, minmax(0, 1fr))` }}
            >
              {cells.map((row, r) =>
                row.map((val, c) => {
                  const res = evaluated.results[r]?.[c];
                  const isErr = res?.kind === 'error';
                  const isSym = res?.kind === 'symbolic';
                  const isHovered = hoveredCell?.row === r && hoveredCell?.col === c;
                  const titleText = isErr
                    ? res.message
                    : isSym && res.value !== null
                      ? `${val} ≈ ${formatMatrixNumber(res.value)}`
                      : val;

                  return (
                    <div
                      key={`prev-cell-${r}-${c}`}
                      onMouseEnter={() => onHoverCell({ row: r, col: c })}
                      onMouseLeave={() => onHoverCell(null)}
                      title={titleText}
                      className={`truncate rounded border px-1 py-1 text-center font-mono text-[11px] tabular-nums transition ${
                        isErr
                          ? 'border-rose-500/80 bg-rose-950/40 text-rose-200'
                          : isHovered
                            ? 'border-cyan-400/90 bg-cyan-950/60 text-cyan-100'
                            : isSym
                              ? 'border-slate-800/90 bg-slate-900/70 text-violet-200'
                              : 'border-slate-800/80 bg-slate-900/50 text-slate-200'
                      }`}
                    >
                      {val.trim() || '∅'}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Live summary statistics (§2.2 & §7.6) */}
      <div className="flex flex-col gap-1.5 border-t border-slate-800/80 pt-2.5 font-mono text-[11px] tabular-nums">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-slate-500">det{stats.hasCoords ? ' @(0,0)' : ''}</span>
          <span
            className={
              stats.det !== null && Math.abs(stats.det) < 1e-10
                ? 'text-amber-300'
                : 'text-slate-200'
            }
          >
            {stats.det !== null ? formatMatrixNumber(stats.det) : '—'}
          </span>
        </div>

        <div className="flex items-baseline justify-between gap-2">
          <span className="text-slate-500">trace</span>
          <span className="text-slate-200">
            {stats.trace !== null ? formatMatrixNumber(stats.trace) : '—'}
          </span>
        </div>

        <div className="flex items-baseline justify-between gap-2">
          <span className="text-slate-500">rank</span>
          <span className="text-slate-200">
            {stats.rank !== null ? stats.rank : '—'}
          </span>
        </div>

        <div className="flex items-baseline justify-between gap-2">
          <span className="shrink-0 text-slate-500">
            λ{stats.hasCoords ? '(0,0)' : ''}
          </span>
          <span className="truncate text-right text-cyan-300" title={stats.eigenvaluesLabel}>
            {stats.eigenvaluesLabel}
          </span>
        </div>

        <div className="flex items-baseline justify-between gap-2 border-t border-slate-800/60 pt-1.5">
          <span className="shrink-0 text-slate-500">probability</span>
          <span className="text-right text-[10.5px] text-emerald-300">
            {stats.probabilityBadges.length > 0
              ? stats.probabilityBadges.join(' · ')
              : '—'}
          </span>
        </div>
      </div>

      <p className="border-t border-slate-800/60 pt-2 text-[10.5px] leading-snug text-slate-500">
        Changes apply to the canvas only when you click <strong className="text-slate-300">Apply</strong> or
        press <kbd className="font-mono text-slate-300">Cmd/Ctrl+Enter</kbd>.
      </p>
    </aside>
  );
};
