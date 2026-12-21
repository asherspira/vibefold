import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Redo2, RotateCcw, Undo2, X } from 'lucide-react';
import { evaluateMatrixGrid } from '../../utils/matrixEditor/cellEval';
import {
  computeMatrixRank,
  createBlankOuterProductTerm,
  decomposeMatrixToOuterProducts,
} from '../../utils/matrixEditor/outerProduct';
import {
  formatMatrixTextBlock,
  parseMatrixTextBlock,
  type TextBlockParseResult,
} from '../../utils/matrixEditor/textBlock';
import {
  axisLabelsEqual,
  cloneAxisLabels,
  cloneMatrixExprs,
  matricesEqual,
  type CellEvalContext,
  type GraphViewState,
  type MatrixAxisLabels,
  type MatrixEditorMode,
  type MatrixEditorTarget,
  type MatrixExprs,
  type MatrixHostKind,
  type OuterProductState,
} from '../../utils/matrixEditor/types';
import { GraphMode } from './GraphMode';
import { GridMode } from './GridMode';
import { MatrixPreview } from './MatrixPreview';
import { OuterProductMode } from './OuterProductMode';
import { TextBlockMode } from './TextBlockMode';

export interface MatrixEditorModalProps {
  open: boolean;
  target: MatrixEditorTarget | null;
  initialCells: MatrixExprs | null;
  params: Readonly<Record<string, number>>;
  onCancel: () => void;
  onApply: (nextCells: MatrixExprs, nextLabels: MatrixAxisLabels) => void;
}

interface HistorySnapshot {
  cells: MatrixExprs;
  labels: MatrixAxisLabels;
  mode: MatrixEditorMode;
}

const MODE_OPTIONS: readonly { id: MatrixEditorMode; label: string; shortcut: string }[] = [
  { id: 'outer-product', label: 'Outer product', shortcut: 'Alt+1' },
  { id: 'text', label: 'Text', shortcut: 'Alt+2' },
  { id: 'grid', label: 'Grid', shortcut: 'Alt+3' },
  { id: 'graph', label: 'Graph', shortcut: 'Alt+4' },
];

/** Session-scoped remembered mode per host (§2.2). */
const lastModeByHost = new Map<MatrixHostKind, MatrixEditorMode>();

function buildOuterProductStateForCells(
  cells: MatrixExprs,
  evalCtx: CellEvalContext
): OuterProductState {
  const dims = { rows: cells.length, cols: cells[0]?.length ?? 0 };
  const evaluated = evaluateMatrixGrid(cells, evalCtx);

  if (evaluated.hasErrors || !evaluated.numeric) {
    return {
      terms: [createBlankOuterProductTerm(dims, 'term-1')],
      linked: false,
      needsDecision: true,
      detectedRank: Math.min(dims.rows, dims.cols),
      sourceHasSymbolic: evaluated.hasSymbolic,
    };
  }

  const rank = computeMatrixRank(evaluated.numeric);
  if (rank <= 1) {
    const { terms } = decomposeMatrixToOuterProducts(evaluated.numeric);
    return {
      terms,
      linked: !evaluated.hasSymbolic,
      needsDecision: evaluated.hasSymbolic && rank === 1,
      detectedRank: rank,
      sourceHasSymbolic: evaluated.hasSymbolic,
    };
  }

  return {
    terms: [createBlankOuterProductTerm(dims, 'term-1')],
    linked: false,
    needsDecision: true,
    detectedRank: rank,
    sourceHasSymbolic: evaluated.hasSymbolic,
  };
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selectors =
    'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(selectors)).filter(
    (el) => el.offsetParent !== null
  );
}

export const MatrixEditorModal: React.FC<MatrixEditorModalProps> = ({
  open,
  target,
  initialCells,
  params,
  onCancel,
  onApply,
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const inlineEditorOpenRef = useRef<boolean>(false);

  const [openedCells, setOpenedCells] = useState<MatrixExprs>([]);
  const [openedLabels, setOpenedLabels] = useState<MatrixAxisLabels>({
    rows: [],
    cols: [],
  });

  const [cells, setCells] = useState<MatrixExprs>([]);
  const [labels, setLabels] = useState<MatrixAxisLabels>({ rows: [], cols: [] });
  const [mode, setMode] = useState<MatrixEditorMode>('grid');
  const [text, setText] = useState<string>('');
  const [textHasErrors, setTextHasErrors] = useState<boolean>(false);
  const [modeNotice, setModeNotice] = useState<string | null>(null);
  const [outerProduct, setOuterProduct] = useState<OuterProductState>({
    terms: [],
    linked: false,
    needsDecision: false,
    detectedRank: 0,
    sourceHasSymbolic: false,
  });
  const [graphView, setGraphView] = useState<GraphViewState>({
    showZeroEdges: false,
    probabilityView: false,
  });

  const [hoveredCell, setHoveredCell] = useState<{ row: number; col: number } | null>(
    null
  );
  const [confirmDiscard, setConfirmDiscard] = useState<boolean>(false);

  // In-modal undo/redo stacks (§2.3)
  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);

  const evalCtx: CellEvalContext = useMemo(
    () => ({
      allowCoords: target?.allowCoords ?? true,
      params,
      lx: 0,
      ly: 0,
    }),
    [target?.allowCoords, params]
  );

  // Initialize draft whenever modal opens for a target
  useEffect(() => {
    if (!open || !target || !initialCells) return;

    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const clonedCells = cloneMatrixExprs(initialCells);
    const clonedLabels = cloneAxisLabels(target.labels);
    const initialMode = lastModeByHost.get(target.host) ?? 'grid';
    const ctx: CellEvalContext = {
      allowCoords: target.allowCoords,
      params,
      lx: 0,
      ly: 0,
    };

    setOpenedCells(cloneMatrixExprs(clonedCells));
    setOpenedLabels(cloneAxisLabels(clonedLabels));
    setCells(clonedCells);
    setLabels(clonedLabels);
    setMode(initialMode);
    setText(formatMatrixTextBlock(clonedCells));
    setTextHasErrors(false);
    setModeNotice(null);
    setOuterProduct(buildOuterProductStateForCells(clonedCells, ctx));
    setGraphView({ showZeroEdges: false, probabilityView: false });
    setHoveredCell(null);
    setConfirmDiscard(false);
    setUndoStack([]);
    setRedoStack([]);

    window.requestAnimationFrame(() => {
      const container = dialogRef.current;
      if (!container) return;
      const focusables = getFocusableElements(container);
      (focusables[0] ?? container).focus();
    });
    // Only re-initialize when the modal opens or target identity changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target?.host, target?.equationId]);

  // Restore focus to trigger button on close (§2.2)
  useEffect(() => {
    if (!open && previousFocusRef.current) {
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      window.requestAnimationFrame(() => {
        if (document.contains(prev)) {
          prev.focus();
        }
      });
    }
  }, [open]);

  const evaluatedDraft = useMemo(
    () => (cells.length > 0 ? evaluateMatrixGrid(cells, evalCtx) : null),
    [cells, evalCtx]
  );

  const isDirty = useMemo(
    () =>
      !matricesEqual(cells, openedCells) || !axisLabelsEqual(labels, openedLabels),
    [cells, openedCells, labels, openedLabels]
  );

  const canApply =
    Boolean(evaluatedDraft && !evaluatedDraft.hasErrors) &&
    !(mode === 'text' && textHasErrors);

  const pushHistory = useCallback(
    (snapCells: MatrixExprs, snapLabels: MatrixAxisLabels, snapMode: MatrixEditorMode) => {
      setUndoStack((prev) => {
        const next = [
          ...prev,
          {
            cells: cloneMatrixExprs(snapCells),
            labels: cloneAxisLabels(snapLabels),
            mode: snapMode,
          },
        ];
        return next.length > 40 ? next.slice(next.length - 40) : next;
      });
      setRedoStack([]);
    },
    []
  );

  const handleUpdateCells = useCallback(
    (nextCells: MatrixExprs, options?: { recordHistory?: boolean }) => {
      if (options?.recordHistory !== false) {
        pushHistory(cells, labels, mode);
      }
      setCells(nextCells);
      setText(formatMatrixTextBlock(nextCells));
      setTextHasErrors(false);
      setModeNotice(null);
      setConfirmDiscard(false);
    },
    [cells, labels, mode, pushHistory]
  );

  const handleUpdateLabels = useCallback(
    (nextLabels: MatrixAxisLabels) => {
      pushHistory(cells, labels, mode);
      setLabels(nextLabels);
      setConfirmDiscard(false);
    },
    [cells, labels, mode, pushHistory]
  );

  const handleResetLabels = useCallback(() => {
    if (!target) return;
    handleUpdateLabels(cloneAxisLabels(target.defaultLabels));
  }, [target, handleUpdateLabels]);

  const handleSwitchMode = useCallback(
    (nextMode: MatrixEditorMode) => {
      if (nextMode === mode || !target) return;

      let notice: string | null = null;
      if (mode === 'text' && textHasErrors) {
        notice = 'Text has errors — showing last valid matrix';
      }

      if (nextMode === 'text') {
        setText(formatMatrixTextBlock(cells));
        setTextHasErrors(false);
      } else if (nextMode === 'outer-product') {
        setOuterProduct(buildOuterProductStateForCells(cells, evalCtx));
      }

      lastModeByHost.set(target.host, nextMode);
      setMode(nextMode);
      setModeNotice(notice);
      setHoveredCell(null);
    },
    [mode, target, textHasErrors, cells, evalCtx]
  );

  const handleTextChange = useCallback(
    (nextText: string, parsed: TextBlockParseResult) => {
      setText(nextText);
      setModeNotice(null);
      setConfirmDiscard(false);
      if (parsed.ok && parsed.cells) {
        if (!matricesEqual(parsed.cells, cells)) {
          pushHistory(cells, labels, mode);
          setCells(parsed.cells);
        }
        setTextHasErrors(false);
      } else {
        setTextHasErrors(true);
      }
    },
    [cells, labels, mode, pushHistory]
  );

  const handleOuterProductChange = useCallback(
    (nextState: OuterProductState, nextCells?: MatrixExprs) => {
      setOuterProduct(nextState);
      setModeNotice(null);
      setConfirmDiscard(false);
      if (nextCells) {
        pushHistory(cells, labels, mode);
        setCells(nextCells);
        setText(formatMatrixTextBlock(nextCells));
        setTextHasErrors(false);
      }
    },
    [cells, labels, mode, pushHistory]
  );

  const handleApplyGraphPreset = useCallback(
    (
      nextCells: MatrixExprs,
      nextLabels: MatrixAxisLabels,
      enableProbabilityView?: boolean
    ) => {
      pushHistory(cells, labels, mode);
      setCells(nextCells);
      setLabels(nextLabels);
      setText(formatMatrixTextBlock(nextCells));
      setTextHasErrors(false);
      setModeNotice(null);
      setConfirmDiscard(false);
      if (enableProbabilityView) {
        setGraphView((prev) => ({ ...prev, probabilityView: true }));
      }
    },
    [cells, labels, mode, pushHistory]
  );

  const handleRevertToOpened = useCallback(() => {
    pushHistory(cells, labels, mode);
    const restoredCells = cloneMatrixExprs(openedCells);
    const restoredLabels = cloneAxisLabels(openedLabels);
    setCells(restoredCells);
    setLabels(restoredLabels);
    setText(formatMatrixTextBlock(restoredCells));
    setTextHasErrors(false);
    setOuterProduct(buildOuterProductStateForCells(restoredCells, evalCtx));
    setModeNotice(null);
    setConfirmDiscard(false);
  }, [cells, labels, mode, openedCells, openedLabels, evalCtx, pushHistory]);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [
      ...r,
      {
        cells: cloneMatrixExprs(cells),
        labels: cloneAxisLabels(labels),
        mode,
      },
    ]);
    setCells(prev.cells);
    setLabels(prev.labels);
    setText(formatMatrixTextBlock(prev.cells));
    setTextHasErrors(false);
    setOuterProduct(buildOuterProductStateForCells(prev.cells, evalCtx));
    setMode(prev.mode);
    setModeNotice(null);
  }, [undoStack, cells, labels, mode, evalCtx]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [
      ...u,
      {
        cells: cloneMatrixExprs(cells),
        labels: cloneAxisLabels(labels),
        mode,
      },
    ]);
    setCells(next.cells);
    setLabels(next.labels);
    setText(formatMatrixTextBlock(next.cells));
    setTextHasErrors(false);
    setOuterProduct(buildOuterProductStateForCells(next.cells, evalCtx));
    setMode(next.mode);
    setModeNotice(null);
  }, [redoStack, cells, labels, mode, evalCtx]);

  const handleRequestCancel = useCallback(() => {
    if (isDirty) {
      setConfirmDiscard(true);
    } else {
      onCancel();
    }
  }, [isDirty, onCancel]);

  const handleConfirmApply = useCallback(() => {
    if (!canApply) return;
    onApply(cloneMatrixExprs(cells), cloneAxisLabels(labels));
  }, [canApply, cells, labels, onApply]);

  const handleInlineEditorOpenChange = useCallback((isOpen: boolean) => {
    inlineEditorOpenRef.current = isOpen;
  }, []);

  // Global keyboard shortcuts inside the dialog: Escape, Cmd/Ctrl+Enter, Alt+1..4, Cmd/Ctrl+Z, Tab trap (§2.2 & §2.3)
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Tab focus trap
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = getFocusableElements(dialogRef.current);
        if (focusables.length > 0) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          const active = document.activeElement as HTMLElement | null;
          if (!e.shiftKey && active === last) {
            e.preventDefault();
            first.focus();
            return;
          }
          if (e.shiftKey && (active === first || !dialogRef.current.contains(active))) {
            e.preventDefault();
            last.focus();
            return;
          }
        }
      }

      // Alt+1..4 switches modes
      if (e.altKey && !e.metaKey && !e.ctrlKey) {
        if (e.key === '1') {
          e.preventDefault();
          handleSwitchMode('outer-product');
          return;
        }
        if (e.key === '2') {
          e.preventDefault();
          handleSwitchMode('text');
          return;
        }
        if (e.key === '3') {
          e.preventDefault();
          handleSwitchMode('grid');
          return;
        }
        if (e.key === '4') {
          e.preventDefault();
          handleSwitchMode('graph');
          return;
        }
      }

      // Cmd/Ctrl + Enter applies (unless inline edge editor handles it)
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        if (inlineEditorOpenRef.current) return;
        e.preventDefault();
        handleConfirmApply();
        return;
      }

      // Cmd/Ctrl + Z / Shift+Cmd/Ctrl + Z undo/redo within draft (when not typing inside text inputs? Allow globally if undoStack has items and target isn't native text editing, or handle cleanly)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        const tag = (document.activeElement as HTMLElement | null)?.tagName;
        const isTextField = tag === 'TEXTAREA' || tag === 'INPUT';
        if (!isTextField) {
          e.preventDefault();
          if (e.shiftKey) handleRedo();
          else handleUndo();
          return;
        }
      }

      // Escape: close inline editor first, then confirm discard or cancel
      if (e.key === 'Escape') {
        if (inlineEditorOpenRef.current) return;
        e.preventDefault();
        if (confirmDiscard) {
          setConfirmDiscard(false);
        } else {
          handleRequestCancel();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    open,
    confirmDiscard,
    handleSwitchMode,
    handleConfirmApply,
    handleUndo,
    handleRedo,
    handleRequestCancel,
  ]);

  if (!open || !target) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          handleRequestCancel();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Matrix Editor — ${target.title}`}
        tabIndex={-1}
        className="flex max-h-[90vh] w-full max-w-[840px] flex-col overflow-hidden rounded-lg border border-slate-700/90 bg-slate-900 text-slate-100 shadow-2xl outline-none"
      >
        {/* Header (§2.2) */}
        <header className="flex items-center justify-between gap-4 border-b border-slate-800 px-5 py-3.5">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2 className="truncate text-sm font-semibold text-slate-100">
              Matrix Editor · {target.title} ({target.dims.rows}×{target.dims.cols})
            </h2>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="Undo draft edit (Cmd/Ctrl+Z)"
              aria-label="Undo draft edit"
              className="rounded border border-slate-800 bg-slate-950/70 p-1.5 text-slate-400 transition hover:border-slate-700 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="Redo draft edit (Shift+Cmd/Ctrl+Z)"
              aria-label="Redo draft edit"
              className="rounded border border-slate-800 bg-slate-950/70 p-1.5 text-slate-400 transition hover:border-slate-700 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRequestCancel}
              aria-label="Close Matrix Editor"
              className="rounded border border-slate-800 bg-slate-950/70 p-1.5 text-slate-400 transition hover:border-slate-700 hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Mode Switcher Bar (§2.2) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-slate-950/40 px-5 py-2.5">
          <div
            role="tablist"
            aria-label="Matrix editing mode"
            className="flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950 p-0.5"
          >
            {MODE_OPTIONS.map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSwitchMode(opt.id)}
                  title={`${opt.label} (${opt.shortcut})`}
                  className={`whitespace-nowrap shrink-0 rounded px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'bg-cyan-950/80 text-cyan-100 ring-1 ring-cyan-500/70'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <span className="hidden font-mono text-[10.5px] text-slate-500 sm:inline">
            Alt+1…4 switch modes
          </span>
        </div>

        {/* Mode-switch notice (e.g. leaving Text mode with parse errors) */}
        {modeNotice && (
          <div className="flex items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-950/25 px-5 py-2 text-xs text-amber-200">
            <div className="flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>{modeNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setModeNotice(null)}
              className="text-[11px] text-amber-300/80 hover:text-amber-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Main 2-column Body: Active Editor Left, Live Preview Right */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto px-5 py-4 md:grid-cols-[minmax(0,1fr)_240px]">
          <div className="min-w-0">
            {mode === 'outer-product' && (
              <OuterProductMode
                cells={cells}
                dims={target.dims}
                labels={labels}
                evalCtx={evalCtx}
                outerProduct={outerProduct}
                hoveredCell={hoveredCell}
                onHoverCell={setHoveredCell}
                onChangeOuterProduct={handleOuterProductChange}
              />
            )}

            {mode === 'text' && (
              <TextBlockMode
                text={text}
                dims={target.dims}
                labels={labels}
                evalCtx={evalCtx}
                onChangeText={handleTextChange}
              />
            )}

            {mode === 'grid' && (
              <GridMode
                cells={cells}
                dims={target.dims}
                labels={labels}
                defaultLabels={target.defaultLabels}
                evalCtx={evalCtx}
                hoveredCell={hoveredCell}
                onHoverCell={setHoveredCell}
                onChangeCells={handleUpdateCells}
                onChangeLabels={handleUpdateLabels}
                onResetLabels={handleResetLabels}
              />
            )}

            {mode === 'graph' && (
              <GraphMode
                cells={cells}
                dims={target.dims}
                labels={labels}
                defaultLabels={target.defaultLabels}
                evalCtx={evalCtx}
                graphView={graphView}
                isDirtyFromOpened={isDirty}
                hoveredCell={hoveredCell}
                onHoverCell={setHoveredCell}
                onChangeCells={handleUpdateCells}
                onChangeLabels={handleUpdateLabels}
                onResetLabels={handleResetLabels}
                onChangeGraphView={setGraphView}
                onApplyPreset={handleApplyGraphPreset}
                onInlineEditorOpenChange={handleInlineEditorOpenChange}
              />
            )}
          </div>

          <div className="md:sticky md:top-0 md:self-start">
            <MatrixPreview
              cells={cells}
              dims={target.dims}
              labels={labels}
              evalCtx={evalCtx}
              hoveredCell={hoveredCell}
              onHoverCell={setHoveredCell}
            />
          </div>
        </div>

        {/* Unsaved discard confirmation strip (§2.3) */}
        {confirmDiscard && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-500/40 bg-amber-950/30 px-5 py-2.5 text-xs text-amber-100">
            <span>Discard unsaved changes to this matrix?</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className="rounded border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-200 hover:border-slate-600"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscard(false);
                  onCancel();
                }}
                className="rounded border border-rose-500/70 bg-rose-950/60 px-3 py-1 text-xs font-medium text-rose-100 hover:border-rose-400"
              >
                Discard changes
              </button>
            </div>
          </div>
        )}

        {/* Footer (§2.2 & §2.3) */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-slate-950/50 px-5 py-3">
          <button
            type="button"
            disabled={!isDirty}
            onClick={handleRevertToOpened}
            className="flex items-center gap-1.5 whitespace-nowrap rounded border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-xs text-slate-300 transition hover:border-slate-700 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Revert to opened</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRequestCancel}
              className="whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canApply}
              onClick={handleConfirmApply}
              title={
                canApply
                  ? 'Apply draft matrix and labels to canvas (Cmd/Ctrl+Enter)'
                  : 'Fix invalid entries before applying'
              }
              className="whitespace-nowrap rounded border border-cyan-500/80 bg-cyan-600/25 px-4 py-1.5 text-xs font-semibold text-cyan-100 transition hover:border-cyan-400 hover:bg-cyan-600/35 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Apply
            </button>
          </div>
        </footer>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return modalContent;
  return createPortal(modalContent, document.body);
};
