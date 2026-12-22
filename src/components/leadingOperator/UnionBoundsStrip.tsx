import React, { useEffect, useRef, useState } from 'react';
import {
  GRAPH_BRANCH_PALETTE_NAMES,
  getDefaultUnionEndColor,
  isValidHexColor,
  resolveUnionEndColor,
} from '../../utils/mathGraphCore/branchGradient';
import type { UnionLeadingOperator } from '../../utils/mathGraphCore/leadingOperators';
import { UNION_INDEX_SUGGESTIONS } from '../../utils/mathGraphCore/unionBranches';

export interface UnionBoundsStripProps {
  exprId: string;
  rowIndex: number;
  rowColor: string;
  operator: UnionLeadingOperator;
  branchCount: number | null;
  hasOperatorError: boolean;
  hasWarning: boolean;
  onChangeOperator: (patch: Partial<UnionLeadingOperator>) => void;
}

export const UnionBoundsStrip: React.FC<UnionBoundsStripProps> = ({
  exprId,
  rowIndex,
  rowColor,
  operator,
  branchCount,
  hasOperatorError,
  hasWarning,
  onChangeOperator,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const swatchBtnRef = useRef<HTMLButtonElement | null>(null);

  const defaultEndColor = getDefaultUnionEndColor(rowColor);
  const effectiveEndColor = resolveUnionEndColor(rowColor, operator.endColor);
  const hasExplicitEndColor = isValidHexColor(operator.endColor);

  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPickerOpen(false);
        swatchBtnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [pickerOpen]);

  const branchStatusText = hasOperatorError
    ? 'Invalid range'
    : branchCount === null
      ? '—'
      : branchCount === 1
        ? '1 branch'
        : `${branchCount} branches`;

  return (
    <div className="flex flex-col gap-1 pl-5">
      {/* Subline 1: ⋃ [k] = [1] to [6] step [1] */}
      <div className="flex items-center gap-1 font-mono text-[9px] text-slate-400">
        <span
          aria-hidden="true"
          className="shrink-0 text-[11px] leading-none text-cyan-300 select-none"
        >
          ⋃
        </span>
        <input
          type="text"
          spellCheck={false}
          list={`union-var-${exprId}`}
          value={operator.var}
          placeholder="k"
          aria-label={`Expression ${rowIndex + 1} union index`}
          onChange={(e) => onChangeOperator({ var: e.target.value })}
          className="w-8 shrink-0 rounded border border-slate-800 bg-slate-950 px-1 py-0.5 text-center font-mono text-[9.5px] text-cyan-200 placeholder:text-slate-600 outline-none transition focus:border-cyan-500/70"
        />
        <datalist id={`union-var-${exprId}`}>
          {UNION_INDEX_SUGGESTIONS.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>

        <span aria-hidden="true" className="shrink-0 text-slate-500 select-none">
          =
        </span>

        <input
          type="text"
          spellCheck={false}
          value={operator.from}
          placeholder="1"
          aria-label={`Expression ${rowIndex + 1} union from`}
          onChange={(e) => onChangeOperator({ from: e.target.value })}
          className="min-w-0 flex-1 rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-200 tabular-nums placeholder:text-slate-600 outline-none transition focus:border-cyan-500/70"
        />

        <span className="shrink-0 text-slate-500 select-none">to</span>

        <input
          type="text"
          spellCheck={false}
          value={operator.to}
          placeholder="6"
          aria-label={`Expression ${rowIndex + 1} union to`}
          onChange={(e) => onChangeOperator({ to: e.target.value })}
          className="min-w-0 flex-1 rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-200 tabular-nums placeholder:text-slate-600 outline-none transition focus:border-cyan-500/70"
        />

        <span className="shrink-0 text-slate-500 select-none">step</span>

        <input
          type="text"
          spellCheck={false}
          value={operator.step ?? ''}
          placeholder="1"
          aria-label={`Expression ${rowIndex + 1} union step`}
          onChange={(e) => {
            const raw = e.target.value;
            onChangeOperator({ step: raw === '' ? undefined : raw });
          }}
          className="w-11 shrink-0 rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-200 tabular-nums placeholder:text-slate-600 outline-none transition focus:border-cyan-500/70"
        />
      </div>

      {/* Subline 2: Start swatch — gradient bar — End swatch picker + branch count */}
      <div className="flex items-center gap-1.5 font-mono text-[9px]">
        <span
          title="Start colour (row colour)"
          aria-label={`Expression ${rowIndex + 1} start color ${rowColor}`}
          className="h-3 w-3 shrink-0 rounded-xs border border-white/20"
          style={{ backgroundColor: rowColor }}
        />

        <div
          aria-hidden="true"
          className="h-1.5 min-w-[2.5rem] flex-1 rounded-xs border border-slate-800/80"
          style={{
            background: `linear-gradient(90deg, ${rowColor} 0%, ${effectiveEndColor} 100%)`,
          }}
        />

        <div ref={pickerRef} className="relative shrink-0">
          <button
            ref={swatchBtnRef}
            type="button"
            onClick={() => setPickerOpen((prev) => !prev)}
            aria-label={`Expression ${rowIndex + 1} union end color`}
            aria-haspopup="dialog"
            aria-expanded={pickerOpen}
            title={`End colour: ${effectiveEndColor} (click to change)`}
            className="h-3 w-3 rounded-xs border border-white/35 transition hover:scale-110 focus-visible:ring-1 focus-visible:ring-cyan-400 outline-none"
            style={{ backgroundColor: effectiveEndColor }}
          />

          {pickerOpen && (
            <div
              role="dialog"
              aria-label={`End color picker for expression ${rowIndex + 1}`}
              className="absolute top-full right-0 z-30 mt-1.5 w-48 rounded-md border border-slate-700/90 bg-slate-950/98 p-2 shadow-xl"
            >
              <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px]">
                <span className="font-sans font-medium text-slate-200">End colour</span>
                <span className="font-mono text-[9px] text-slate-400 tabular-nums">
                  {effectiveEndColor}
                </span>
              </div>

              <div className="mb-2 grid grid-cols-6 gap-1">
                {GRAPH_BRANCH_PALETTE_NAMES.map((swatch) => {
                  const active =
                    effectiveEndColor.toLowerCase() === swatch.hex.toLowerCase();
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      title={swatch.name}
                      aria-label={`Set end color to ${swatch.name}`}
                      onClick={() => {
                        onChangeOperator({ endColor: swatch.hex });
                        setPickerOpen(false);
                      }}
                      className={`h-5 w-full rounded-xs border transition hover:scale-105 ${
                        active
                          ? 'border-white ring-1 ring-cyan-400'
                          : 'border-white/20'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  );
                })}
              </div>

              <label className="mb-2 flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900/70 px-1.5 py-1 text-[10px] text-slate-300">
                <span className="font-sans">Custom</span>
                <input
                  type="color"
                  value={effectiveEndColor}
                  aria-label={`Custom end color for expression ${rowIndex + 1}`}
                  onChange={(e) =>
                    onChangeOperator({ endColor: e.target.value.toLowerCase() })
                  }
                  className="h-4 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
                />
              </label>

              <div className="flex items-center justify-between gap-1 border-t border-slate-800 pt-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onChangeOperator({ endColor: rowColor.toLowerCase() });
                    setPickerOpen(false);
                  }}
                  className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-sans text-[9.5px] text-slate-300 transition hover:border-slate-600 hover:text-slate-100"
                >
                  Same as start
                </button>
                <button
                  type="button"
                  disabled={!hasExplicitEndColor && effectiveEndColor === defaultEndColor}
                  onClick={() => {
                    onChangeOperator({ endColor: undefined });
                    setPickerOpen(false);
                  }}
                  className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-sans text-[9.5px] text-cyan-300 transition hover:border-cyan-500/60 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Reset
                </button>
              </div>
            </div>
          )}
        </div>

        <span
          className={`shrink-0 font-mono text-[9px] tabular-nums ${
            hasOperatorError
              ? 'text-rose-400'
              : hasWarning
                ? 'text-amber-300/90'
                : 'text-slate-400'
          }`}
        >
          {branchStatusText}
        </span>
      </div>
    </div>
  );
};
