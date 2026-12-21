import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { evaluateMatrixCell, formatMatrixNumber } from '../../utils/matrixEditor/cellEval';
import {
  MAX_AXIS_LABEL_LENGTH,
  labelsDifferFromDefaults,
  sanitizeAxisLabel,
} from '../../utils/matrixEditor/labels';
import {
  computeConditionalProbability,
  computeProbabilityStats,
  matrixToBipartiteGraph,
  normalizeToJointDistribution,
  type BipartiteEdge,
} from '../../utils/matrixEditor/matrixGraph';
import {
  MATH3MA_PRESETS,
  embedPresetIn3x3,
  type Math3maPreset,
} from '../../utils/matrixEditor/presets';
import {
  cloneAxisLabels,
  cloneMatrixExprs,
  type CellEvalContext,
  type GraphViewState,
  type MatrixAxisLabels,
  type MatrixDims,
  type MatrixExprs,
} from '../../utils/matrixEditor/types';

export interface GraphModeProps {
  cells: MatrixExprs;
  dims: MatrixDims;
  labels: MatrixAxisLabels;
  defaultLabels: MatrixAxisLabels;
  evalCtx: CellEvalContext;
  graphView: GraphViewState;
  isDirtyFromOpened: boolean;
  hoveredCell: { row: number; col: number } | null;
  onHoverCell: (cell: { row: number; col: number } | null) => void;
  onChangeCells: (nextCells: MatrixExprs) => void;
  onChangeLabels: (nextLabels: MatrixAxisLabels) => void;
  onResetLabels: () => void;
  onChangeGraphView: (next: GraphViewState) => void;
  onApplyPreset: (
    nextCells: MatrixExprs,
    nextLabels: MatrixAxisLabels,
    enableProbabilityView?: boolean
  ) => void;
  /** Lets the modal shell know whether an inline SVG editor is currently open (for Escape handling). */
  onInlineEditorOpenChange: (open: boolean) => void;
}

const SVG_W = 400;
const SVG_H = 300;
const LEFT_X = 96;
const RIGHT_X = 304;
const NODE_R = 11;

function nodeY(index: number, count: number, height: number = SVG_H): number {
  if (count <= 1) return height * 0.5;
  const pad = 52;
  return pad + (index / (count - 1)) * (height - pad * 2);
}

/**
 * Precomputed label t-position along each edge (0..1 from row node to col node)
 * and perpendicular offset in px so 3×3 crossing edges never pile their labels
 * on top of one another at the center (§7.2).
 */
function edgeLabelPlacement(
  row: number,
  col: number,
  rows: number,
  cols: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { lx: number; ly: number } {
  let t = 0.5;
  let perp = 0;

  if (rows === 3 && cols === 3) {
    // Distinct t positions along the 9 edges so crossing diagonals separate cleanly
    const tMatrix = [
      [0.5, 0.34, 0.25],
      [0.34, 0.5, 0.66],
      [0.25, 0.66, 0.5],
    ];
    const perpMatrix = [
      [-12, -10, -10],
      [10, -13, -10],
      [10, 10, 12],
    ];
    t = tMatrix[row]?.[col] ?? 0.5;
    perp = perpMatrix[row]?.[col] ?? 0;
  } else {
    t = row === col ? 0.5 : row < col ? 0.36 : 0.64;
    perp = row <= col ? -10 : 10;
  }

  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  return {
    lx: x1 + dx * t + nx * perp,
    ly: y1 + dy * t + ny * perp,
  };
}

function edgeColor(polarity: BipartiteEdge['polarity']): string {
  switch (polarity) {
    case 'negative':
      return '#fb7185'; // rose-400
    case 'symbolic':
      return '#a78bfa'; // violet-400
    case 'error':
      return '#f43f5e'; // rose-500
    case 'positive':
    default:
      return '#38bdf8'; // sky-400
  }
}

function truncateLabel(expr: string, maxChars: number = 11): string {
  const t = expr.trim();
  return t.length > maxChars ? `${t.slice(0, maxChars - 1)}…` : t;
}

/** Tiny inline SVG bipartite thumbnail for a Math3ma preset card (§7.3). */
const PresetThumbnailSvg: React.FC<{ preset: Math3maPreset }> = ({ preset }) => {
  const w = 52;
  const h = 34;
  const lx = 10;
  const rx = 42;
  const rCount = preset.nativeDims.rows;
  const cCount = preset.nativeDims.cols;
  const getY = (i: number, n: number) =>
    n <= 1 ? h / 2 : 6 + (i / (n - 1)) * (h - 12);

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="shrink-0">
      {preset.entries.map((row, r) =>
        row.map((val, c) => {
          const trimmed = val.trim();
          if (trimmed === '0') return null;
          const isNeg = trimmed.startsWith('-');
          return (
            <line
              key={`th-${r}-${c}`}
              x1={lx}
              y1={getY(r, rCount)}
              x2={rx}
              y2={getY(c, cCount)}
              stroke={isNeg ? '#fb7185' : '#38bdf8'}
              strokeWidth={1.3}
              strokeOpacity={0.85}
            />
          );
        })
      )}
      {Array.from({ length: rCount }, (_, r) => (
        <circle key={`tr-${r}`} cx={lx} cy={getY(r, rCount)} r={2.5} fill="#34d399" />
      ))}
      {Array.from({ length: cCount }, (_, c) => (
        <circle key={`tc-${c}`} cx={rx} cy={getY(c, cCount)} r={2.5} fill="#f472b6" />
      ))}
    </svg>
  );
};

export const GraphMode: React.FC<GraphModeProps> = ({
  cells,
  dims,
  labels,
  defaultLabels,
  evalCtx,
  graphView,
  isDirtyFromOpened,
  hoveredCell,
  onHoverCell,
  onChangeCells,
  onChangeLabels,
  onResetLabels,
  onChangeGraphView,
  onApplyPreset,
  onInlineEditorOpenChange,
}) => {
  const [canvasHovered, setCanvasHovered] = useState<boolean>(false);
  const [selectedEdge, setSelectedEdge] = useState<{ row: number; col: number } | null>(null);
  const [selectedNode, setSelectedNode] = useState<{ kind: 'row' | 'col'; index: number } | null>(
    null
  );
  const [editingEdge, setEditingEdge] = useState<{
    row: number;
    col: number;
    draft: string;
    error: string | null;
  } | null>(null);
  const [editingNode, setEditingNode] = useState<{
    kind: 'row' | 'col';
    index: number;
    draft: string;
  } | null>(null);
  const [previewPreset, setPreviewPreset] = useState<Math3maPreset | null>(null);
  const [confirmOverwritePreset, setConfirmOverwritePreset] = useState<Math3maPreset | null>(null);
  const [probNotice, setProbNotice] = useState<string | null>(null);
  const edgeInputRef = useRef<HTMLInputElement | null>(null);

  const inlineOpen = editingEdge !== null || editingNode !== null;
  useEffect(() => {
    onInlineEditorOpenChange(inlineOpen);
    return () => onInlineEditorOpenChange(false);
  }, [inlineOpen, onInlineEditorOpenChange]);

  const graph = useMemo(
    () => matrixToBipartiteGraph(cells, labels, evalCtx),
    [cells, labels, evalCtx]
  );

  const probStats = useMemo(
    () => computeProbabilityStats(cells, evalCtx),
    [cells, evalCtx]
  );

  const hasCustomLabels =
    labelsDifferFromDefaults(labels.rows, defaultLabels.rows) ||
    labelsDifferFromDefaults(labels.cols, defaultLabels.cols);

  const showGhosts = graphView.showZeroEdges || canvasHovered;

  const openEdgeEditor = (row: number, col: number) => {
    setSelectedEdge({ row, col });
    setEditingNode(null);
    setEditingEdge({
      row,
      col,
      draft: cells[row][col],
      error: null,
    });
    window.requestAnimationFrame(() => {
      edgeInputRef.current?.focus();
      edgeInputRef.current?.select();
    });
  };

  const commitEdgeEditor = () => {
    if (!editingEdge) return;
    const evalRes = evaluateMatrixCell(editingEdge.draft, evalCtx);
    if (evalRes.kind === 'error') {
      setEditingEdge({ ...editingEdge, error: evalRes.message });
      return;
    }
    const next = cloneMatrixExprs(cells);
    next[editingEdge.row][editingEdge.col] = editingEdge.draft.trim();
    onChangeCells(next);
    setEditingEdge(null);
  };

  const commitNodeLabel = () => {
    if (!editingNode) return;
    const next = cloneAxisLabels(labels);
    const axis = editingNode.kind === 'row' ? 'rows' : 'cols';
    const fallback = defaultLabels[axis][editingNode.index];
    next[axis][editingNode.index] = sanitizeAxisLabel(editingNode.draft, fallback);
    onChangeLabels(next);
    setEditingNode(null);
  };

  const handleNodeClick = (kind: 'row' | 'col', index: number) => {
    // Click a row node then a column node (or vice versa) to open the edge editor (§7.2)
    if (selectedNode && selectedNode.kind !== kind) {
      const row = kind === 'row' ? index : selectedNode.index;
      const col = kind === 'col' ? index : selectedNode.index;
      setSelectedNode({ kind, index });
      openEdgeEditor(row, col);
      return;
    }
    if (selectedNode && selectedNode.kind === kind && selectedNode.index === index) {
      setSelectedNode(null);
    } else {
      setSelectedNode({ kind, index });
    }
  };

  const handleSvgKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (editingEdge || editingNode) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedEdge) {
      e.preventDefault();
      const next = cloneMatrixExprs(cells);
      next[selectedEdge.row][selectedEdge.col] = '0';
      onChangeCells(next);
      setSelectedEdge(null);
    }
  };

  const executePresetLoad = (preset: Math3maPreset) => {
    const embedded = embedPresetIn3x3(preset, defaultLabels);
    onApplyPreset(embedded.cells, embedded.labels, preset.isJointProbability);
    setPreviewPreset(null);
    setConfirmOverwritePreset(null);
    setSelectedEdge(null);
    setSelectedNode(null);
  };

  const handlePresetClick = (preset: Math3maPreset) => {
    const isNative3x3 =
      preset.nativeDims.rows === dims.rows && preset.nativeDims.cols === dims.cols;
    if (!isNative3x3) {
      setPreviewPreset(preset);
      setConfirmOverwritePreset(null);
      return;
    }
    if (isDirtyFromOpened) {
      setConfirmOverwritePreset(preset);
      setPreviewPreset(null);
      return;
    }
    executePresetLoad(preset);
  };

  const handleNormalizeJoint = () => {
    const res = normalizeToJointDistribution(cells, evalCtx);
    if (!res.ok) {
      setProbNotice(res.reason);
      return;
    }
    setProbNotice(null);
    onChangeCells(res.cells);
  };

  const selectedNodeSum = useMemo(() => {
    if (!selectedNode || !probStats.available) return null;
    return selectedNode.kind === 'row'
      ? probStats.rowMarginals[selectedNode.index]
      : probStats.colMarginals[selectedNode.index];
  }, [selectedNode, probStats]);

  // Conditional probability when Probability View is active and an edge + conditioning node are selected (§7.5)
  const conditionalReadout = useMemo(() => {
    if (!graphView.probabilityView || !selectedEdge) return null;
    if (selectedNode) {
      if (selectedNode.kind === 'col' && selectedNode.index === selectedEdge.col) {
        return computeConditionalProbability(
          cells,
          labels,
          evalCtx,
          selectedEdge.row,
          selectedEdge.col,
          'col'
        );
      }
      if (selectedNode.kind === 'row' && selectedNode.index === selectedEdge.row) {
        return computeConditionalProbability(
          cells,
          labels,
          evalCtx,
          selectedEdge.row,
          selectedEdge.col,
          'row'
        );
      }
    }
    // Default conditional p(row | col) as in the Math3ma example p(x₃ | y₂) = 2/3
    return computeConditionalProbability(
      cells,
      labels,
      evalCtx,
      selectedEdge.row,
      selectedEdge.col,
      'col'
    );
  }, [graphView.probabilityView, selectedEdge, selectedNode, cells, labels, evalCtx]);

  const previewEmbedded = useMemo(
    () => (previewPreset ? embedPresetIn3x3(previewPreset, defaultLabels) : null),
    [previewPreset, defaultLabels]
  );

  return (
    <div className="flex flex-col gap-3" onKeyDown={handleSvgKeyDown}>
      {/* Math3ma Presets Strip (§7.3) */}
      <div className="flex flex-col gap-1.5 border-b border-slate-800/80 pb-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] font-medium text-slate-300">
            Math3ma presets — after Tai-Danae Bradley, Viewing Matrices &amp; Probability as Graphs
          </span>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {MATH3MA_PRESETS.map((preset) => {
            const isSelected = previewPreset?.id === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handlePresetClick(preset)}
                title={preset.notes}
                className={`flex shrink-0 items-center gap-2 rounded border px-2 py-1.5 text-left transition ${
                  isSelected
                    ? 'border-cyan-500/80 bg-cyan-950/50 text-cyan-100'
                    : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-cyan-500/60 hover:text-slate-100'
                }`}
              >
                <PresetThumbnailSvg preset={preset} />
                <div className="flex flex-col">
                  <span className="whitespace-nowrap text-[10.5px] font-medium leading-tight">
                    {preset.shortName}
                  </span>
                  <span className="font-mono text-[9.5px] text-slate-500 tabular-nums">
                    {preset.nativeDims.rows}×{preset.nativeDims.cols}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <span className="text-[10px] text-slate-500">
          Graphs after Tai-Danae Bradley, Math3ma (math3ma.com).
        </span>
      </div>

      {/* Confirmation Banner when replacing an unsaved draft with a Math3ma preset */}
      {confirmOverwritePreset && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/40 bg-amber-950/25 px-3 py-2 text-xs text-amber-100">
          <span>
            Replace current draft with <strong>{confirmOverwritePreset.name}</strong>
            {confirmOverwritePreset.nativeDims.rows !== dims.rows ||
            confirmOverwritePreset.nativeDims.cols !== dims.cols
              ? ' (embedded as 3×3)'
              : ''}
            ?
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setConfirmOverwritePreset(null)}
              className="rounded border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300 hover:text-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => executePresetLoad(confirmOverwritePreset)}
              className="rounded border border-cyan-500/80 bg-cyan-950/60 px-2.5 py-0.5 text-[11px] font-medium text-cyan-100 hover:border-cyan-400"
            >
              {confirmOverwritePreset.nativeDims.rows !== dims.rows ||
              confirmOverwritePreset.nativeDims.cols !== dims.cols
                ? 'Embed preset'
                : 'Load preset'}
            </button>
          </div>
        </div>
      )}

      {/* Native-Size Preview & Explicit Zero-Padding Embedding Dialog for 3×2 and 2×2 Presets (§7.3) */}
      {previewPreset && previewEmbedded && (
        <div className="flex flex-col gap-2.5 rounded-md border border-cyan-500/45 bg-slate-900/90 p-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-cyan-100">
                {previewPreset.name} ({previewPreset.nativeDims.rows}×{previewPreset.nativeDims.cols} native)
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400">{previewPreset.notes}</p>
            </div>
            <span className="font-mono text-[10px] text-amber-300">
              Padded rows/cols marked below
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Native-size bipartite preview */}
            <div className="flex flex-col items-center gap-1 rounded border border-slate-800 bg-slate-950/70 p-2">
              <span className="text-[10px] text-slate-400">
                Native {previewPreset.nativeDims.rows}×{previewPreset.nativeDims.cols} graph
              </span>
              <svg width={180} height={110} viewBox="0 0 180 110" aria-label="Native preset graph preview">
                {previewPreset.entries.map((row, r) =>
                  row.map((val, c) => {
                    if (val.trim() === '0') return null;
                    const y1 = nodeY(r, previewPreset.nativeDims.rows, 110);
                    const y2 = nodeY(c, previewPreset.nativeDims.cols, 110);
                    return (
                      <g key={`np-e-${r}-${c}`}>
                        <line
                          x1={46}
                          y1={y1}
                          x2={134}
                          y2={y2}
                          stroke={val.trim().startsWith('-') ? '#fb7185' : '#38bdf8'}
                          strokeWidth={1.8}
                        />
                        <text
                          x={46 + (134 - 46) * (r === c ? 0.5 : r < c ? 0.36 : 0.64)}
                          y={y1 + (y2 - y1) * (r === c ? 0.5 : r < c ? 0.36 : 0.64) - 4}
                          textAnchor="middle"
                          className="fill-slate-200 font-mono text-[9px]"
                        >
                          {val}
                        </text>
                      </g>
                    );
                  })
                )}
                {previewPreset.labels.rows.map((lbl, r) => (
                  <g key={`np-r-${r}`}>
                    <circle cx={46} cy={nodeY(r, previewPreset.nativeDims.rows, 110)} r={5.5} fill="#10b981" />
                    <text
                      x={34}
                      y={nodeY(r, previewPreset.nativeDims.rows, 110) + 3}
                      textAnchor="end"
                      className="fill-emerald-300 font-mono text-[10px]"
                    >
                      {lbl}
                    </text>
                  </g>
                ))}
                {previewPreset.labels.cols.map((lbl, c) => (
                  <g key={`np-c-${c}`}>
                    <circle cx={134} cy={nodeY(c, previewPreset.nativeDims.cols, 110)} r={5.5} fill="#ec4899" />
                    <text
                      x={146}
                      y={nodeY(c, previewPreset.nativeDims.cols, 110) + 3}
                      textAnchor="start"
                      className="fill-pink-300 font-mono text-[10px]"
                    >
                      {lbl}
                    </text>
                  </g>
                ))}
              </svg>
            </div>

            {/* Embedded 3×3 matrix preview with padded rows/cols visibly marked */}
            <div className="flex flex-col gap-1 rounded border border-slate-800 bg-slate-950/70 p-2">
              <span className="text-[10px] text-slate-400">
                Embedded 3×3 (zero-padded)
              </span>
              <div className="grid grid-cols-4 gap-1 font-mono text-[10px] tabular-nums">
                <div />
                {previewEmbedded.labels.cols.map((lbl, c) => (
                  <div
                    key={`emb-ch-${c}`}
                    className={`truncate text-center ${
                      previewEmbedded.paddedCols.includes(c)
                        ? 'text-amber-300/90'
                        : 'text-pink-300/90'
                    }`}
                  >
                    {lbl}
                    {previewEmbedded.paddedCols.includes(c) ? ' (padded)' : ''}
                  </div>
                ))}
                {previewEmbedded.cells.map((row, r) => (
                  <React.Fragment key={`emb-r-${r}`}>
                    <div
                      className={`truncate pr-1 text-right ${
                        previewEmbedded.paddedRows.includes(r)
                          ? 'text-amber-300/90'
                          : 'text-emerald-300/90'
                      }`}
                    >
                      {previewEmbedded.labels.rows[r]}
                      {previewEmbedded.paddedRows.includes(r) ? ' (pad)' : ''}
                    </div>
                    {row.map((val, c) => {
                      const isPadded =
                        previewEmbedded.paddedRows.includes(r) ||
                        previewEmbedded.paddedCols.includes(c);
                      return (
                        <div
                          key={`emb-c-${r}-${c}`}
                          className={`rounded border px-1 py-0.5 text-center ${
                            isPadded
                              ? 'border-amber-500/30 bg-amber-950/20 text-amber-300/80'
                              : 'border-slate-800 bg-slate-900 text-slate-100'
                          }`}
                        >
                          {val}
                        </div>
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setPreviewPreset(null)}
              className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:text-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                if (isDirtyFromOpened) {
                  setConfirmOverwritePreset(previewPreset);
                  setPreviewPreset(null);
                  return;
                }
                executePresetLoad(previewPreset);
              }}
              className="rounded border border-cyan-500/80 bg-cyan-950/60 px-3 py-1 text-[11px] font-medium text-cyan-100 hover:border-cyan-400"
            >
              Embed as 3×3 (pad with zeros)
            </button>
          </div>
        </div>
      )}

      {/* Graph controls strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex cursor-pointer items-center gap-1.5 text-slate-300 select-none">
            <input
              type="checkbox"
              checked={graphView.showZeroEdges}
              onChange={(e) =>
                onChangeGraphView({ ...graphView, showZeroEdges: e.target.checked })
              }
              className="h-3.5 w-3.5 accent-cyan-400"
            />
            <span>Show zero edges</span>
          </label>
          <label className="flex cursor-pointer items-center gap-1.5 text-slate-300 select-none">
            <input
              type="checkbox"
              checked={graphView.probabilityView}
              onChange={(e) => {
                setProbNotice(null);
                onChangeGraphView({
                  ...graphView,
                  probabilityView: e.target.checked,
                });
              }}
              className="h-3.5 w-3.5 accent-emerald-400"
            />
            <span>Probability view</span>
          </label>
        </div>

        <div className="flex items-center gap-2">
          {hasCustomLabels && (
            <button
              type="button"
              onClick={onResetLabels}
              className="flex items-center gap-1 whitespace-nowrap rounded border border-slate-800 bg-slate-950 px-2 py-0.5 text-[10.5px] text-slate-400 transition hover:border-slate-700 hover:text-slate-200"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset labels</span>
            </button>
          )}
        </div>
      </div>

      {/* Main SVG Weighted Bipartite Graph Canvas (§7.1 & §7.2) */}
      <div
        className="relative flex flex-col items-center rounded-md border border-slate-800 bg-slate-950/85 p-2"
        onMouseEnter={() => setCanvasHovered(true)}
        onMouseLeave={() => {
          setCanvasHovered(false);
          onHoverCell(null);
        }}
      >
        <svg
          width="100%"
          height={SVG_H}
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="max-w-[440px] select-none"
          role="img"
          aria-label="Math3ma weighted bipartite matrix graph"
        >
          {/* Column headers */}
          <text
            x={LEFT_X}
            y={20}
            textAnchor="middle"
            className="fill-emerald-400/75 font-mono text-[10px]"
          >
            Rows (X)
          </text>
          <text
            x={RIGHT_X}
            y={20}
            textAnchor="middle"
            className="fill-pink-400/75 font-mono text-[10px]"
          >
            Columns (Y)
          </text>

          {/* Ghost (zero) edges — drawn faintly on canvas hover or Show zero edges */}
          {showGhosts &&
            graph.ghostEdges.map((edge) => {
              const y1 = nodeY(edge.row, dims.rows);
              const y2 = nodeY(edge.col, dims.cols);
              const isHovered =
                hoveredCell?.row === edge.row && hoveredCell?.col === edge.col;
              return (
                <g
                  key={`ghost-${edge.row}-${edge.col}`}
                  className="cursor-pointer"
                  onMouseEnter={() => onHoverCell({ row: edge.row, col: edge.col })}
                  onMouseLeave={() => onHoverCell(null)}
                  onClick={() => openEdgeEditor(edge.row, edge.col)}
                >
                  <title>
                    Add edge ({labels.rows[edge.row]} – {labels.cols[edge.col]}), currently 0
                  </title>
                  <line
                    x1={LEFT_X}
                    y1={y1}
                    x2={RIGHT_X}
                    y2={y2}
                    stroke={isHovered ? '#38bdf8' : '#475569'}
                    strokeWidth={isHovered ? 1.8 : 1}
                    strokeDasharray="3 4"
                    strokeOpacity={isHovered ? 0.8 : 0.42}
                  />
                  {/* Generous invisible hit area */}
                  <line
                    x1={LEFT_X}
                    y1={y1}
                    x2={RIGHT_X}
                    y2={y2}
                    stroke="transparent"
                    strokeWidth={12}
                  />
                </g>
              );
            })}

          {/* Active (non-zero) weighted edges */}
          {graph.edges.map((edge) => {
            const y1 = nodeY(edge.row, dims.rows);
            const y2 = nodeY(edge.col, dims.cols);
            const isHovered =
              hoveredCell?.row === edge.row && hoveredCell?.col === edge.col;
            const isSelected =
              selectedEdge?.row === edge.row && selectedEdge?.col === edge.col;
            const isIncidentToSelectedNode =
              selectedNode !== null &&
              ((selectedNode.kind === 'row' && selectedNode.index === edge.row) ||
                (selectedNode.kind === 'col' && selectedNode.index === edge.col));
            const dimmed =
              selectedNode !== null && !isIncidentToSelectedNode && !isHovered && !isSelected;

            const color = edgeColor(edge.polarity);
            const { lx, ly } = edgeLabelPlacement(
              edge.row,
              edge.col,
              dims.rows,
              dims.cols,
              LEFT_X,
              y1,
              RIGHT_X,
              y2
            );
            const display = truncateLabel(edge.expr, 11);
            const pillW = Math.max(24, display.length * 6.4 + 10);

            return (
              <g
                key={`edge-${edge.row}-${edge.col}`}
                className="cursor-pointer"
                onMouseEnter={() => onHoverCell({ row: edge.row, col: edge.col })}
                onMouseLeave={() => onHoverCell(null)}
                onClick={() => openEdgeEditor(edge.row, edge.col)}
              >
                <title>
                  {`${labels.rows[edge.row]} – ${labels.cols[edge.col]} = ${edge.expr}${
                    edge.evalResult.kind === 'error'
                      ? ` (${edge.evalResult.message})`
                      : ''
                  } (click to edit)`}
                </title>
                <line
                  x1={LEFT_X}
                  y1={y1}
                  x2={RIGHT_X}
                  y2={y2}
                  stroke={color}
                  strokeWidth={
                    isHovered || isSelected
                      ? Math.max(edge.strokeWidth + 1.2, 2.8)
                      : edge.strokeWidth
                  }
                  strokeOpacity={dimmed ? 0.2 : 0.92}
                  strokeLinecap="round"
                />
                {/* Hit target */}
                <line
                  x1={LEFT_X}
                  y1={y1}
                  x2={RIGHT_X}
                  y2={y2}
                  stroke="transparent"
                  strokeWidth={14}
                />
                {/* Edge weight label badge */}
                <rect
                  x={lx - pillW / 2}
                  y={ly - 9}
                  width={pillW}
                  height={18}
                  rx={4}
                  fill="#090f1a"
                  stroke={
                    isHovered || isSelected
                      ? '#38bdf8'
                      : edge.polarity === 'error'
                        ? '#f43f5e'
                        : '#1e293b'
                  }
                  strokeWidth={isHovered || isSelected ? 1.2 : 1}
                  fillOpacity={dimmed ? 0.4 : 0.94}
                />
                <text
                  x={lx}
                  y={ly + 3.5}
                  textAnchor="middle"
                  fill={color}
                  fillOpacity={dimmed ? 0.35 : 1}
                  className="font-mono text-[10px] tabular-nums"
                >
                  {display}
                </text>
              </g>
            );
          })}

          {/* Row vertices (left column, green) */}
          {graph.rowNodes.map((node) => {
            const cy = nodeY(node.index, dims.rows);
            const isSelected =
              selectedNode?.kind === 'row' && selectedNode.index === node.index;
            const marginal = probStats.rowMarginals[node.index];

            return (
              <g key={`row-node-${node.index}`}>
                <circle
                  cx={LEFT_X}
                  cy={cy}
                  r={NODE_R}
                  fill="#065f46"
                  stroke={isSelected ? '#6ee7b7' : '#34d399'}
                  strokeWidth={isSelected ? 2.5 : 1.5}
                  className="cursor-pointer"
                  onClick={() => handleNodeClick('row', node.index)}
                />
                <text
                  x={LEFT_X - 18}
                  y={cy + 4}
                  textAnchor="end"
                  tabIndex={0}
                  role="button"
                  aria-label={`Row vertex ${node.label} (double-click or Enter to rename)`}
                  onDoubleClick={() =>
                    setEditingNode({ kind: 'row', index: node.index, draft: node.label })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      setEditingNode({ kind: 'row', index: node.index, draft: node.label });
                    }
                  }}
                  className="cursor-text fill-emerald-200 font-mono text-[12px] outline-none hover:fill-emerald-100"
                >
                  {node.label}
                </text>
                {graphView.probabilityView && marginal !== null && (
                  <text
                    x={LEFT_X - 18}
                    y={cy + 17}
                    textAnchor="end"
                    className="fill-slate-400 font-mono text-[9.5px] tabular-nums"
                  >
                    Σ={formatMatrixNumber(marginal)}
                  </text>
                )}
              </g>
            );
          })}

          {/* Column vertices (right column, pink) */}
          {graph.colNodes.map((node) => {
            const cy = nodeY(node.index, dims.cols);
            const isSelected =
              selectedNode?.kind === 'col' && selectedNode.index === node.index;
            const marginal = probStats.colMarginals[node.index];

            return (
              <g key={`col-node-${node.index}`}>
                <circle
                  cx={RIGHT_X}
                  cy={cy}
                  r={NODE_R}
                  fill="#831843"
                  stroke={isSelected ? '#f9a8d4' : '#f472b6'}
                  strokeWidth={isSelected ? 2.5 : 1.5}
                  className="cursor-pointer"
                  onClick={() => handleNodeClick('col', node.index)}
                />
                <text
                  x={RIGHT_X + 18}
                  y={cy + 4}
                  textAnchor="start"
                  tabIndex={0}
                  role="button"
                  aria-label={`Column vertex ${node.label} (double-click or Enter to rename)`}
                  onDoubleClick={() =>
                    setEditingNode({ kind: 'col', index: node.index, draft: node.label })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      setEditingNode({ kind: 'col', index: node.index, draft: node.label });
                    }
                  }}
                  className="cursor-text fill-pink-200 font-mono text-[12px] outline-none hover:fill-pink-100"
                >
                  {node.label}
                </text>
                {graphView.probabilityView && marginal !== null && (
                  <text
                    x={RIGHT_X + 18}
                    y={cy + 17}
                    textAnchor="start"
                    className="fill-slate-400 font-mono text-[9.5px] tabular-nums"
                  >
                    Σ={formatMatrixNumber(marginal)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        {/* Inline Edge Weight Editor Overlay (§7.2) */}
        {editingEdge && (
          <div className="mt-1 flex w-full flex-col gap-1.5 rounded border border-cyan-500/60 bg-slate-900/95 p-2.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-mono text-cyan-200">
                Edge {labels.rows[editingEdge.row]} – {labels.cols[editingEdge.col]} (M
                {editingEdge.row + 1},{editingEdge.col + 1})
              </span>
              <span className="text-[10px] text-slate-400">
                Set 0 to remove · Enter commits · Esc cancels
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                ref={edgeInputRef}
                type="text"
                spellCheck={false}
                value={editingEdge.draft}
                aria-label="Edit edge weight expression"
                onChange={(e) =>
                  setEditingEdge({ ...editingEdge, draft: e.target.value, error: null })
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    commitEdgeEditor();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setEditingEdge(null);
                  }
                }}
                className={`min-w-0 flex-1 rounded border bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 outline-none ${
                  editingEdge.error
                    ? 'border-rose-500/90'
                    : 'border-slate-700 focus:border-cyan-500/80'
                }`}
              />
              <button
                type="button"
                onClick={commitEdgeEditor}
                className="rounded border border-cyan-500/80 bg-cyan-950/70 px-2.5 py-1 text-[11px] font-medium text-cyan-100 hover:border-cyan-400"
              >
                Set
              </button>
              <button
                type="button"
                onClick={() => setEditingEdge(null)}
                className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:text-slate-100"
              >
                Cancel
              </button>
            </div>
            {editingEdge.error && (
              <div className="flex items-center gap-1 font-mono text-[10.5px] text-rose-400">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                <span>{editingEdge.error}</span>
              </div>
            )}
          </div>
        )}

        {/* Inline Node Label Rename Bar (§7.4) */}
        {editingNode && (
          <div className="mt-1 flex w-full items-center gap-2 rounded border border-slate-700 bg-slate-900/95 p-2">
            <span className="font-mono text-[11px] text-slate-300">
              Rename {editingNode.kind === 'row' ? 'row' : 'column'} vertex {editingNode.index + 1}:
            </span>
            <input
              type="text"
              autoFocus
              maxLength={MAX_AXIS_LABEL_LENGTH}
              value={editingNode.draft}
              onChange={(e) => setEditingNode({ ...editingNode, draft: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  commitNodeLabel();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setEditingNode(null);
                }
              }}
              aria-label="Rename vertex label"
              className="w-36 rounded border border-cyan-500/70 bg-slate-950 px-2 py-0.5 font-mono text-xs text-slate-100 outline-none"
            />
            <button
              type="button"
              onClick={commitNodeLabel}
              className="rounded border border-cyan-500/70 bg-cyan-950/60 px-2 py-0.5 text-[11px] text-cyan-100"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setEditingNode(null)}
              className="rounded border border-slate-700 px-2 py-0.5 text-[11px] text-slate-400"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Legend & Selection Info */}
        <div className="mt-1.5 flex w-full flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1.5 text-[10.5px] text-slate-400">
          <span>
            M sends column yⱼ into row xᵢ with weight Mᵢⱼ · click edge or row→col node to edit ·
            double-click labels to rename
          </span>
          {selectedNode && selectedNodeSum !== null && (
            <span className="font-mono text-emerald-300 tabular-nums">
              {selectedNode.kind === 'row'
                ? labels.rows[selectedNode.index]
                : labels.cols[selectedNode.index]}{' '}
              incident sum = {formatMatrixNumber(selectedNodeSum)}
            </span>
          )}
        </div>
      </div>

      {/* Probability Overlay Read-out & Normalization (§7.5) */}
      {graphView.probabilityView && (
        <div className="flex flex-col gap-2 rounded-md border border-emerald-500/35 bg-emerald-950/15 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              {probStats.isJointDistribution ? (
                <span className="flex items-center gap-1 font-medium text-emerald-300">
                  <Check className="h-3.5 w-3.5" />
                  <span>Joint distribution</span>
                </span>
              ) : (
                <span className="flex items-center gap-1 text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{probStats.jointIssues.join(' · ')}</span>
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={!probStats.canNormalizeJoint}
              onClick={handleNormalizeJoint}
              title={
                probStats.normalizeDisabledReason ??
                'Divide every entry by the total sum so all entries sum to 1'
              }
              className="flex items-center gap-1 whitespace-nowrap rounded border border-emerald-500/60 bg-emerald-950/50 px-2.5 py-1 text-[11px] font-medium text-emerald-100 transition hover:border-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Sparkles className="h-3 w-3" />
              <span>Normalize to joint distribution</span>
            </button>
          </div>

          {conditionalReadout && (
            <div className="font-mono text-xs text-cyan-200 tabular-nums">
              Conditional: {conditionalReadout.formula}
            </div>
          )}

          {!conditionalReadout && (
            <div className="text-[11px] text-slate-400">
              Select an edge (and optionally a row or column vertex to condition on) to inspect
              conditional probabilities p(xᵢ | yⱼ) or p(yⱼ | xᵢ).
            </div>
          )}

          {probNotice && (
            <div className="font-mono text-[11px] text-rose-300">{probNotice}</div>
          )}
        </div>
      )}
    </div>
  );
};
