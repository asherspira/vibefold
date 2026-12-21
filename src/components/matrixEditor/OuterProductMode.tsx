import React, { useMemo, useState } from 'react';
import { AlertTriangle, Plus, Sparkles, X } from 'lucide-react';
import {
  evaluateMatrixCell,
  evaluateMatrixGrid,
  formatMatrixNumber,
} from '../../utils/matrixEditor/cellEval';
import {
  OUTER_PRODUCT_PRESETS,
  combineOuterProductTerms,
  computeMatrixRank,
  computeOuterProductCellBreakdown,
  computeRank1Approximation,
  createBlankOuterProductTerm,
  decomposeMatrixToOuterProducts,
} from '../../utils/matrixEditor/outerProduct';
import type {
  CellEvalContext,
  MatrixAxisLabels,
  MatrixDims,
  MatrixExprs,
  OuterProductState,
  OuterProductTerm,
} from '../../utils/matrixEditor/types';

export interface OuterProductModeProps {
  cells: MatrixExprs;
  dims: MatrixDims;
  labels: MatrixAxisLabels;
  evalCtx: CellEvalContext;
  outerProduct: OuterProductState;
  hoveredCell: { row: number; col: number } | null;
  onHoverCell: (cell: { row: number; col: number } | null) => void;
  onChangeOuterProduct: (
    nextState: OuterProductState,
    nextCells?: MatrixExprs
  ) => void;
}

const SUPERSCRIPTS = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];
function sup(n: number): string {
  return String(n)
    .split('')
    .map((ch) => SUPERSCRIPTS[Number(ch)] ?? ch)
    .join('');
}

export const OuterProductMode: React.FC<OuterProductModeProps> = ({
  cells,
  dims,
  labels,
  evalCtx,
  outerProduct,
  hoveredCell,
  onHoverCell,
  onChangeOuterProduct,
}) => {
  const [showRank1Preview, setShowRank1Preview] = useState<boolean>(false);
  const [focusedCell, setFocusedCell] = useState<{ row: number; col: number } | null>(null);

  const maxTerms = Math.min(dims.rows, dims.cols);

  const currentEval = useMemo(
    () => evaluateMatrixGrid(cells, evalCtx),
    [cells, evalCtx]
  );

  const rank1Approx = useMemo(() => {
    if (!showRank1Preview || !currentEval.numeric) return null;
    return computeRank1Approximation(currentEval.numeric);
  }, [showRank1Preview, currentEval.numeric]);

  const producedCells = useMemo(
    () =>
      outerProduct.linked
        ? combineOuterProductTerms(outerProduct.terms, dims)
        : cells,
    [outerProduct.linked, outerProduct.terms, dims, cells]
  );

  const producedEval = useMemo(
    () => evaluateMatrixGrid(producedCells, evalCtx),
    [producedCells, evalCtx]
  );

  const producedRank = useMemo(() => {
    if (!producedEval.numeric) return null;
    return computeMatrixRank(producedEval.numeric);
  }, [producedEval.numeric]);

  const activeInspectCell = hoveredCell ?? focusedCell;

  const breakdownLine = useMemo(() => {
    if (!activeInspectCell) return null;
    if (!outerProduct.linked) {
      return `Original matrix is preserved (not linked to vectors)`;
    }
    return computeOuterProductCellBreakdown(
      outerProduct.terms,
      activeInspectCell.row,
      activeInspectCell.col,
      evalCtx
    );
  }, [activeInspectCell, outerProduct.linked, outerProduct.terms, evalCtx]);

  const formulaLine = useMemo(() => {
    if (outerProduct.terms.length <= 1) return 'M = u vᵀ';
    return (
      'M = ' +
      outerProduct.terms
        .map((_, idx) => `u${sup(idx + 1)}(v${sup(idx + 1)})ᵀ`)
        .join(' + ')
    );
  }, [outerProduct.terms]);

  const handleUseExactTerms = () => {
    if (!currentEval.numeric) return;
    const { terms, rank } = decomposeMatrixToOuterProducts(currentEval.numeric);
    const nextCells = combineOuterProductTerms(terms, dims);
    setShowRank1Preview(false);
    onChangeOuterProduct(
      {
        terms,
        linked: true,
        needsDecision: false,
        detectedRank: rank,
        sourceHasSymbolic: currentEval.hasSymbolic,
      },
      nextCells
    );
  };

  const handleApplyRank1Approximation = () => {
    if (!rank1Approx) return;
    const terms: OuterProductTerm[] = [rank1Approx.term];
    const nextCells = combineOuterProductTerms(terms, dims);
    setShowRank1Preview(false);
    onChangeOuterProduct(
      {
        terms,
        linked: true,
        needsDecision: false,
        detectedRank: 1,
        sourceHasSymbolic: currentEval.hasSymbolic,
      },
      nextCells
    );
  };

  const handleStartBlankPair = () => {
    setShowRank1Preview(false);
    onChangeOuterProduct({
      terms: [createBlankOuterProductTerm(dims, 'term-1')],
      linked: false,
      needsDecision: false,
      detectedRank: outerProduct.detectedRank,
      sourceHasSymbolic: outerProduct.sourceHasSymbolic,
    });
  };

  const handleKeepOriginal = () => {
    setShowRank1Preview(false);
    onChangeOuterProduct({
      ...outerProduct,
      linked: false,
      needsDecision: false,
    });
  };

  const updateTermEntry = (
    termIndex: number,
    vec: 'u' | 'v',
    entryIdx: number,
    value: string
  ) => {
    const nextTerms = outerProduct.terms.map((term, idx) => {
      if (idx !== termIndex) return term;
      const nextVec = term[vec].slice();
      nextVec[entryIdx] = value;
      return { ...term, [vec]: nextVec };
    });
    const nextCells = combineOuterProductTerms(nextTerms, dims);
    onChangeOuterProduct(
      {
        ...outerProduct,
        terms: nextTerms,
        linked: true,
        needsDecision: false,
      },
      nextCells
    );
  };

  const handleAddTerm = () => {
    if (outerProduct.terms.length >= maxTerms) return;
    const nextId = `term-${Date.now().toString(36)}-${outerProduct.terms.length + 1}`;
    const nextTerms = [
      ...outerProduct.terms,
      createBlankOuterProductTerm(dims, nextId),
    ];
    const nextCells = combineOuterProductTerms(nextTerms, dims);
    onChangeOuterProduct(
      {
        ...outerProduct,
        terms: nextTerms,
        linked: true,
        needsDecision: false,
      },
      nextCells
    );
  };

  const handleRemoveTerm = (termIndex: number) => {
    if (outerProduct.terms.length <= 1) return;
    const nextTerms = outerProduct.terms.filter((_, idx) => idx !== termIndex);
    const nextCells = combineOuterProductTerms(nextTerms, dims);
    onChangeOuterProduct(
      {
        ...outerProduct,
        terms: nextTerms,
        linked: true,
        needsDecision: false,
      },
      nextCells
    );
  };

  const isReadOnlyUnlinked = !outerProduct.linked && outerProduct.needsDecision;

  const handleApplyPreset = (presetId: string) => {
    if (isReadOnlyUnlinked) return;
    const preset = OUTER_PRODUCT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const nextTerms = preset.makeTerms(dims);
    const nextCells = combineOuterProductTerms(nextTerms, dims);
    setShowRank1Preview(false);
    onChangeOuterProduct(
      {
        terms: nextTerms,
        linked: true,
        needsDecision: false,
        detectedRank: 1,
        sourceHasSymbolic: false,
      },
      nextCells
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Top formula & rank header + quick presets */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
        <div className="flex items-center gap-2.5 font-mono text-xs text-slate-200">
          <span className="font-semibold text-cyan-200">{formulaLine}</span>
          <span className="text-slate-600" aria-hidden="true">
            ·
          </span>
          <span className="text-[11px] text-slate-400 tabular-nums">
            {producedRank !== null ? `rank ${producedRank}` : 'rank —'}
          </span>
          {!outerProduct.linked && !outerProduct.needsDecision && (
            <>
              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="text-[11px] text-amber-300">
                not linked (edit a vector to replace draft)
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {OUTER_PRODUCT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={isReadOnlyUnlinked}
              onClick={() => handleApplyPreset(preset.id)}
              title={
                isReadOnlyUnlinked
                  ? 'Choose how to handle the current matrix below first'
                  : preset.description
              }
              className="whitespace-nowrap rounded border border-slate-800 bg-slate-900/70 px-2 py-1 font-mono text-[10.5px] text-slate-300 transition hover:border-cyan-500/70 hover:text-cyan-100 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-slate-800 disabled:hover:text-slate-300"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Rank > 1 or Symbolic Non-Destructive Decision Banner (§4.4) */}
      {outerProduct.needsDecision && (
        <div className="flex flex-col gap-2.5 rounded-md border border-amber-500/40 bg-amber-950/25 p-3">
          <div className="flex items-start gap-2 text-xs text-amber-100">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div className="flex flex-col gap-1">
              {!currentEval.numeric ? (
                <p className="leading-snug">
                  This matrix has invalid entries, so it can&apos;t be factored into outer-product
                  vectors yet.
                </p>
              ) : outerProduct.detectedRank <= 1 && outerProduct.sourceHasSymbolic ? (
                <>
                  <p className="leading-snug">
                    This matrix has <strong className="font-mono">rank {outerProduct.detectedRank}</strong>,
                    but contains symbolic entries that numeric factoring would flatten into numbers.
                  </p>
                  <p className="text-[11px] text-amber-200/80">
                    Factoring evaluates expressions at current parameter values; choose whether to
                    factor numerically or keep the symbolic matrix.
                  </p>
                </>
              ) : (
                <>
                  <p className="leading-snug">
                    This matrix has <strong className="font-mono">rank {outerProduct.detectedRank}</strong>,
                    so one vector pair can&apos;t reproduce it.
                  </p>
                  {outerProduct.sourceHasSymbolic && (
                    <p className="text-[11px] text-amber-200/80">
                      Decomposition uses current numeric values; symbolic entries become numbers.
                    </p>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!currentEval.numeric}
              onClick={handleUseExactTerms}
              className="whitespace-nowrap rounded border border-cyan-500/70 bg-cyan-950/60 px-2.5 py-1 text-[11px] font-medium text-cyan-100 transition hover:border-cyan-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {outerProduct.detectedRank <= 1
                ? 'Factor into 1 numeric pair'
                : `Use ${outerProduct.detectedRank} rank-1 terms (exact)`}
            </button>
            {outerProduct.detectedRank > 1 && (
              <button
                type="button"
                disabled={!currentEval.numeric}
                onClick={() => setShowRank1Preview((v) => !v)}
                className="whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-cyan-500/60 hover:text-cyan-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {showRank1Preview
                  ? 'Hide rank-1 preview'
                  : 'Preview best rank-1 approximation'}
              </button>
            )}
            <button
              type="button"
              onClick={handleStartBlankPair}
              className="whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-slate-600 hover:text-slate-100"
            >
              Start from blank pair
            </button>
            <button
              type="button"
              onClick={handleKeepOriginal}
              className="whitespace-nowrap rounded border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-400 transition hover:border-slate-700 hover:text-slate-200"
            >
              Keep original matrix
            </button>
          </div>

          {/* Side-by-side Rank-1 Approximation Preview (§4.4) */}
          {showRank1Preview && rank1Approx && (
            <div className="mt-1 flex flex-col gap-2 border-t border-amber-500/25 pt-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-mono text-slate-200">
                  Best rank-1 approximation σ₁ a₁ b₁ᵀ
                </span>
                <span className="font-mono text-amber-200 tabular-nums">
                  ‖M − M₁‖_F = {formatMatrixNumber(rank1Approx.frobeniusError)}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Original M</span>
                  <div className="grid grid-cols-3 gap-1 rounded border border-slate-800 bg-slate-950/70 p-1.5 font-mono text-[11px] tabular-nums text-slate-300">
                    {cells.map((row, r) =>
                      row.map((val, c) => (
                        <div
                          key={`orig-${r}-${c}`}
                          className="truncate rounded bg-slate-900/70 px-1.5 py-0.5 text-center"
                          title={val}
                        >
                          {val}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <span className="text-[10px] text-cyan-300">Rank-1 M₁</span>
                  <div className="grid grid-cols-3 gap-1 rounded border border-cyan-500/40 bg-slate-950/70 p-1.5 font-mono text-[11px] tabular-nums text-cyan-100">
                    {rank1Approx.matrix.map((row, r) =>
                      row.map((val, c) => (
                        <div
                          key={`approx-${r}-${c}`}
                          className="truncate rounded bg-cyan-950/35 px-1.5 py-0.5 text-center"
                          title={val}
                        >
                          {val}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRank1Preview(false)}
                  className="rounded border border-slate-800 px-2.5 py-1 text-[11px] text-slate-400 hover:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleApplyRank1Approximation}
                  className="flex items-center gap-1 rounded border border-cyan-500/80 bg-cyan-950/70 px-2.5 py-1 text-[11px] font-medium text-cyan-100 hover:border-cyan-400"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>Use approximation</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Vector Pair Editors */}
      <div
        className={`flex flex-col gap-2.5 ${
          isReadOnlyUnlinked ? 'pointer-events-none opacity-45' : ''
        }`}
      >
        {outerProduct.terms.map((term, termIdx) => {
          const termLabel =
            outerProduct.terms.length === 1
              ? { u: 'u', v: 'v' }
              : { u: `u${sup(termIdx + 1)}`, v: `v${sup(termIdx + 1)}` };

          return (
            <div
              key={term.id}
              className="flex flex-col gap-2 rounded-md border border-slate-800/90 bg-slate-950/50 p-3"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] text-slate-400">
                  {outerProduct.terms.length === 1
                    ? 'Outer product pair'
                    : `Rank-1 term ${termIdx + 1} · ${termLabel.u}(${termLabel.v})ᵀ`}
                </span>
                {outerProduct.terms.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveTerm(termIdx)}
                    aria-label={`Remove rank-1 term ${termIdx + 1}`}
                    className="rounded p-0.5 text-slate-500 transition hover:bg-slate-800 hover:text-rose-300"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                {/* Column vector u (row labels) */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-center font-mono text-[10.5px] font-medium text-emerald-300/90">
                    {termLabel.u} (rows)
                  </span>
                  <div className="flex flex-col gap-1.5 rounded-sm border-x-2 border-emerald-500/40 px-2 py-1.5">
                    {term.u.map((entry, rIdx) => {
                      const res = evaluateMatrixCell(entry, evalCtx);
                      const hasErr = res.kind === 'error';
                      return (
                        <div
                          key={`u-${term.id}-${rIdx}`}
                          className="flex items-center gap-2"
                        >
                          <span
                            className="w-10 shrink-0 truncate text-right font-mono text-[10.5px] text-emerald-300/80"
                            title={labels.rows[rIdx]}
                          >
                            {labels.rows[rIdx]}
                          </span>
                          <input
                            type="text"
                            spellCheck={false}
                            value={entry}
                            aria-label={`${termLabel.u} row ${rIdx + 1}`}
                            onChange={(e) =>
                              updateTermEntry(termIdx, 'u', rIdx, e.target.value)
                            }
                            onFocus={() => setFocusedCell({ row: rIdx, col: 0 })}
                            onBlur={() => setFocusedCell(null)}
                            title={hasErr ? res.message : `${termLabel.u}[${rIdx + 1}]`}
                            className={`min-w-0 flex-1 rounded border px-2 py-1 text-center font-mono text-xs tabular-nums outline-none transition ${
                              hasErr
                                ? 'border-rose-500/90 bg-rose-950/40 text-rose-200'
                                : 'border-slate-800 bg-slate-950 text-slate-100 focus:border-cyan-500/80'
                            }`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* × symbol */}
                <div className="flex flex-col items-center justify-center font-mono text-sm text-slate-500 select-none">
                  <span>×</span>
                  <span className="text-[9px] text-slate-600">outer</span>
                </div>

                {/* Column vector v (column labels) */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-center font-mono text-[10.5px] font-medium text-pink-300/90">
                    {termLabel.v} (cols)
                  </span>
                  <div className="flex flex-col gap-1.5 rounded-sm border-x-2 border-pink-500/40 px-2 py-1.5">
                    {term.v.map((entry, cIdx) => {
                      const res = evaluateMatrixCell(entry, evalCtx);
                      const hasErr = res.kind === 'error';
                      return (
                        <div
                          key={`v-${term.id}-${cIdx}`}
                          className="flex items-center gap-2"
                        >
                          <input
                            type="text"
                            spellCheck={false}
                            value={entry}
                            aria-label={`${termLabel.v} col ${cIdx + 1}`}
                            onChange={(e) =>
                              updateTermEntry(termIdx, 'v', cIdx, e.target.value)
                            }
                            onFocus={() => setFocusedCell({ row: 0, col: cIdx })}
                            onBlur={() => setFocusedCell(null)}
                            title={hasErr ? res.message : `${termLabel.v}[${cIdx + 1}]`}
                            className={`min-w-0 flex-1 rounded border px-2 py-1 text-center font-mono text-xs tabular-nums outline-none transition ${
                              hasErr
                                ? 'border-rose-500/90 bg-rose-950/40 text-rose-200'
                                : 'border-slate-800 bg-slate-950 text-slate-100 focus:border-cyan-500/80'
                            }`}
                          />
                          <span
                            className="w-10 shrink-0 truncate text-left font-mono text-[10.5px] text-pink-300/80"
                            title={labels.cols[cIdx]}
                          >
                            {labels.cols[cIdx]}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          );
        })}

        {/* Add rank-1 term button */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={outerProduct.terms.length >= maxTerms}
            onClick={handleAddTerm}
            className="flex items-center gap-1 whitespace-nowrap rounded border border-slate-700/90 bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] text-slate-200 transition hover:border-cyan-500/70 hover:text-cyan-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add rank-1 term</span>
          </button>

          <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">
            {outerProduct.terms.length} / {maxTerms} terms max
          </span>
        </div>

        {/* Interactive product cell breakdown strip */}
        <div className="flex flex-col gap-1.5 rounded border border-slate-800/80 bg-slate-950/40 px-3 py-2">
          <div className="flex items-center justify-between gap-2 text-[10.5px]">
            <span className="text-slate-400">Cell product breakdown</span>
            <span className="font-mono text-slate-500">Hover any preview cell</span>
          </div>
          <div className="font-mono text-xs text-cyan-200 tabular-nums">
            {breakdownLine ?? (
              <span className="text-slate-500">
                Hover or focus a cell in the matrix preview to inspect its outer-product sum.
              </span>
            )}
          </div>
          {/* Mini interactive grid for quick hover inspection inside Mode 1 */}
          <div className="mt-1 grid grid-cols-3 gap-1">
            {producedCells.map((row, r) =>
              row.map((cell, c) => {
                const isHighlighted =
                  hoveredCell?.row === r && hoveredCell?.col === c;
                return (
                  <button
                    key={`op-cell-${r}-${c}`}
                    type="button"
                    onMouseEnter={() => onHoverCell({ row: r, col: c })}
                    onMouseLeave={() => onHoverCell(null)}
                    onFocus={() => setFocusedCell({ row: r, col: c })}
                    onBlur={() => setFocusedCell(null)}
                    className={`truncate rounded border px-1.5 py-0.5 font-mono text-[11px] tabular-nums transition ${
                      isHighlighted
                        ? 'border-cyan-400/80 bg-cyan-950/50 text-cyan-100'
                        : 'border-slate-800/80 bg-slate-900/50 text-slate-300 hover:border-slate-700'
                    }`}
                    title={cell}
                  >
                    {cell}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
