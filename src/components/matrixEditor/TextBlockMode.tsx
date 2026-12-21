import React, { useMemo, useRef, useState } from 'react';
import { AlignLeft, AlertTriangle, Check, Copy } from 'lucide-react';
import {
  formatMatrixTextBlock,
  parseMatrixTextBlock,
  type TextBlockParseResult,
} from '../../utils/matrixEditor/textBlock';
import type {
  CellEvalContext,
  MatrixAxisLabels,
  MatrixDims,
  MatrixExprs,
} from '../../utils/matrixEditor/types';

export interface TextBlockModeProps {
  text: string;
  dims: MatrixDims;
  labels: MatrixAxisLabels;
  evalCtx: CellEvalContext;
  onChangeText: (nextText: string, parsed: TextBlockParseResult) => void;
}

export const TextBlockMode: React.FC<TextBlockModeProps> = ({
  text,
  dims,
  labels,
  evalCtx,
  onChangeText,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [tabInsertsSpaces, setTabInsertsSpaces] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);

  const parsed = useMemo(
    () => parseMatrixTextBlock(text, dims, evalCtx),
    [text, dims, evalCtx]
  );

  const lines = useMemo(() => text.split('\n'), [text]);
  const errorLineSet = useMemo(() => {
    const s = new Set<number>();
    for (const err of parsed.errors) s.add(err.line);
    return s;
  }, [parsed.errors]);

  const handleTextChange = (nextText: string) => {
    const nextParsed = parseMatrixTextBlock(nextText, dims, evalCtx);
    onChangeText(nextText, nextParsed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab' && tabInsertsSpaces) {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = text.slice(0, start) + '  ' + text.slice(end);
      handleTextChange(next);
      window.requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = start + 2;
          textareaRef.current.selectionEnd = start + 2;
        }
      });
    }
  };

  const handleAlign = () => {
    if (!parsed.ok || !parsed.cells) return;
    const aligned = formatMatrixTextBlock(parsed.cells);
    const reParsed = parseMatrixTextBlock(aligned, dims, evalCtx);
    onChangeText(aligned, reParsed);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Fallback for restricted clipboard contexts
      const el = textareaRef.current;
      if (el) {
        el.select();
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      }
    }
  };

  const jumpToError = (from: number, to: number) => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(from, Math.max(from, to));
  };

  return (
    <div className="flex flex-col gap-2.5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
        <div className="flex items-center gap-2 text-[11px] font-mono">
          {parsed.ok ? (
            <span className="flex items-center gap-1 text-emerald-300 tabular-nums">
              <Check className="h-3.5 w-3.5" />
              <span>
                {parsed.rowCount} rows × {parsed.colCount} cols
              </span>
            </span>
          ) : (
            <span className="flex items-center gap-1 text-rose-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>
                {parsed.errors.length === 1
                  ? '1 error'
                  : `${parsed.errors.length} errors`}
              </span>
            </span>
          )}
          <span className="text-slate-600" aria-hidden="true">
            ·
          </span>
          <span className="truncate text-slate-400" title="Current row and column labels">
            rows [{labels.rows.join(', ')}] / cols [{labels.cols.join(', ')}]
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <label className="flex cursor-pointer items-center gap-1.5 text-[10.5px] text-slate-400 select-none">
            <input
              type="checkbox"
              checked={tabInsertsSpaces}
              onChange={(e) => setTabInsertsSpaces(e.target.checked)}
              className="h-3 w-3 accent-cyan-400"
            />
            <span>Tab inserts spaces</span>
          </label>
          <button
            type="button"
            disabled={!parsed.ok}
            onClick={handleAlign}
            title="Align columns with right-aligned fixed widths"
            className="flex items-center gap-1 whitespace-nowrap rounded border border-slate-700/90 bg-slate-900 px-2 py-1 font-mono text-[10.5px] text-slate-200 transition hover:border-cyan-500/70 hover:text-cyan-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <AlignLeft className="h-3 w-3" />
            <span>Align / Format</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1 whitespace-nowrap rounded border border-slate-700/90 bg-slate-900 px-2 py-1 font-mono text-[10.5px] text-slate-200 transition hover:border-cyan-500/70 hover:text-cyan-100"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span className="text-emerald-300">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Line-numbered fixed-width monospace editor */}
      <div
        className={`flex overflow-hidden rounded-md border bg-slate-950 transition ${
          parsed.ok
            ? 'border-slate-800 focus-within:border-cyan-500/80'
            : 'border-rose-500/70'
        }`}
      >
        {/* Line number gutter with error markers */}
        <div
          aria-hidden="true"
          className="flex flex-col border-r border-slate-800/80 bg-slate-900/60 px-2 py-2.5 text-right font-mono text-xs leading-6 text-slate-500 select-none tabular-nums"
        >
          {lines.map((_, idx) => {
            const lineNum = idx + 1;
            const hasErr = errorLineSet.has(lineNum);
            return (
              <span
                key={`ln-${lineNum}`}
                className={hasErr ? 'font-semibold text-rose-400' : undefined}
              >
                {lineNum}
              </span>
            );
          })}
        </div>

        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => handleTextChange(e.target.value)}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          wrap="off"
          rows={Math.max(5, lines.length + 1)}
          aria-label="Matrix fixed-width text block"
          placeholder={`1  0  0\n0  1  0\n0  0  1`}
          className="min-h-[140px] flex-1 resize-y overflow-x-auto bg-transparent px-3 py-2.5 font-mono text-[13px] leading-6 whitespace-pre text-slate-100 tabular-nums outline-none"
        />
      </div>

      <p className="text-[11px] text-slate-500">
        Separate columns with spaces, tabs, or commas (parenthesized expressions like{' '}
        <code className="font-mono text-slate-300">max(a, b)</code> or{' '}
        <code className="font-mono text-slate-300">sin( pi/4 )</code> stay intact). Optional{' '}
        <code className="font-mono text-slate-300">[ ]</code>,{' '}
        <code className="font-mono text-slate-300">| |</code>, and LaTeX{' '}
        <code className="font-mono text-slate-300">\begin&#123;bmatrix&#125;</code> wrappers are
        accepted.
      </p>

      {/* Structured error diagnostics */}
      {!parsed.ok && parsed.errors.length > 0 && (
        <div className="flex flex-col gap-1 rounded-md border border-rose-500/40 bg-rose-950/25 p-2.5">
          {parsed.errors.slice(0, 6).map((err, idx) => (
            <button
              key={`err-${idx}-${err.line}-${err.column}`}
              type="button"
              onClick={() => jumpToError(err.from, err.to)}
              className="flex items-start gap-2 rounded px-1.5 py-0.5 text-left font-mono text-[11px] text-rose-200 transition hover:bg-rose-900/35"
            >
              <span className="shrink-0 text-rose-400 tabular-nums">
                L{err.line}:C{err.column}
              </span>
              <span>{err.message}</span>
            </button>
          ))}
          {parsed.errors.length > 6 && (
            <span className="px-1.5 font-mono text-[10px] text-rose-300/80">
              +{parsed.errors.length - 6} more errors
            </span>
          )}
        </div>
      )}
    </div>
  );
};
