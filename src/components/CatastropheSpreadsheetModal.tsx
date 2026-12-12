import React, { useEffect, useState } from 'react';
import {
  Copy,
  FilePlus2,
  Maximize2,
  Minimize2,
  Plus,
  RotateCcw,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import {
  WORMHOLE_SHAPE_CATEGORIES,
  WORMHOLE_SHAPES,
  type WormholeShapeId,
} from '../utils/wormholeSdf';
import {
  createCatastropheGenerator,
  eulerDegFromQuaternion,
  MOUTH_FIELD_TYPES,
  quaternionFromEulerDeg,
  type MouthFieldType,
  type MultiverseGraph,
  type WormholeEdge,
} from '../utils/wormholeMultiverse';
import {
  DEFAULT_CALIBRATION_SPAN,
  inferAxisDecimals,
  realToSim,
  screenToSim,
  simToReal,
  simToScreen,
  WORLD_ANCHOR_MAX,
  WORLD_ANCHOR_MIN,
  type AxisDomain,
  type ControlAxisDomains,
  type ControlViewportMetrics,
} from '../utils/catastropheDomain';

interface CatastropheSpreadsheetModalProps {
  open: boolean;
  onClose: () => void;
  graph: MultiverseGraph;
  onChangeGraph: (next: MultiverseGraph) => void;
  selectedGeneratorId: string | null;
  onSelectGenerator: (id: string | null) => void;
  axisDomains: ControlAxisDomains;
  onChangeAxisDomains: (domains: ControlAxisDomains) => void;
  orthoScale: number;
  onChangeOrthoScale: (scale: number) => void;
  controlCenter: [number, number];
  onChangeControlCenter: (center: [number, number]) => void;
  gridDensity: number;
  onChangeGridDensity: (density: number) => void;
  viewportSize: { width: number; height: number };
  onResetControlView: () => void;
  onCreateBlankSetup: () => void;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

interface GridNumberCellProps {
  value: number;
  decimals?: number;
  min?: number;
  max?: number;
  ariaLabel: string;
  onCommit: (nextVal: number) => void;
  accentClass?: string;
  widthClass?: string;
}

const GridNumberCell: React.FC<GridNumberCellProps> = ({
  value,
  decimals = 2,
  min,
  max,
  ariaLabel,
  onCommit,
  accentClass = 'text-slate-100',
  widthClass = 'w-[4.5rem]',
}) => {
  const formatted = Number.isFinite(value) ? value.toFixed(decimals) : '0';
  const [draft, setDraft] = useState<string>(formatted);
  const [focused, setFocused] = useState<boolean>(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatted);
    }
  }, [formatted, focused]);

  const tryCommit = (raw: string, revertIfInvalid: boolean) => {
    const trimmed = raw.trim();
    if (trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed === '-.') {
      if (revertIfInvalid) setDraft(formatted);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      if (revertIfInvalid) setDraft(formatted);
      return;
    }
    const clamped =
      min !== undefined && max !== undefined
        ? clamp(parsed, min, max)
        : min !== undefined
          ? Math.max(min, parsed)
          : max !== undefined
            ? Math.min(max, parsed)
            : parsed;
    onCommit(clamped);
    if (revertIfInvalid) {
      setDraft(clamped.toFixed(decimals));
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={draft}
      onFocus={(e) => {
        setFocused(true);
        e.currentTarget.select();
      }}
      onChange={(e) => {
        const next = e.target.value;
        setDraft(next);
        tryCommit(next, false);
      }}
      onBlur={() => {
        setFocused(false);
        tryCommit(draft, true);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          tryCommit(draft, true);
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(formatted);
          e.currentTarget.blur();
        }
      }}
      className={`${widthClass} rounded border border-transparent bg-transparent px-1.5 py-0.5 text-right font-mono text-[10.5px] tabular-nums outline-none transition hover:border-slate-700/80 hover:bg-slate-900/70 focus:border-cyan-500/80 focus:bg-slate-950 ${accentClass}`}
    />
  );
};

interface ControlAxisRowProps {
  axisTag: 'X' | 'Y';
  domain: AxisDomain;
  onChange: (next: AxisDomain) => void;
}

const ControlAxisRow: React.FC<ControlAxisRowProps> = ({ axisTag, domain, onChange }) => {
  const commitBound = (key: 'min' | 'max', nextVal: number) => {
    const nextMin = key === 'min' ? nextVal : domain.min;
    const nextMax = key === 'max' ? nextVal : domain.max;
    onChange({
      ...domain,
      [key]: nextVal,
      decimals: inferAxisDecimals(nextMin, nextMax),
    });
  };

  return (
    <div className="grid grid-cols-[2.2rem_minmax(7rem,1.4fr)_4.5rem_5.25rem_5.25rem_3.4rem] items-center gap-1.5 border-t border-slate-800/70 px-2 py-1 text-[10px]">
      <span className="font-mono text-[10px] font-bold text-cyan-400">{axisTag}</span>
      <input
        type="text"
        value={domain.label}
        maxLength={28}
        aria-label={`${axisTag} Axis Label`}
        placeholder={`${axisTag} Variable`}
        onChange={(e) => onChange({ ...domain, label: e.target.value })}
        className="min-w-0 rounded border border-slate-800/90 bg-slate-950/90 px-1.5 py-0.5 font-mono text-[10px] text-slate-100 outline-none transition focus:border-cyan-500/80"
      />
      <input
        type="text"
        value={domain.unit}
        maxLength={12}
        aria-label={`${axisTag} Axis Unit`}
        placeholder="unit"
        onChange={(e) => onChange({ ...domain, unit: e.target.value })}
        className="min-w-0 rounded border border-slate-800/90 bg-slate-950/90 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200 placeholder:text-slate-600 outline-none transition focus:border-cyan-500/80"
      />
      <GridNumberCell
        value={domain.min}
        decimals={Math.max(1, domain.decimals)}
        ariaLabel={`${axisTag} Min (Sim ${WORLD_ANCHOR_MIN})`}
        onCommit={(v) => commitBound('min', v)}
        widthClass="w-full border-slate-800/80 bg-slate-950/80"
      />
      <GridNumberCell
        value={domain.max}
        decimals={Math.max(1, domain.decimals)}
        ariaLabel={`${axisTag} Max (Sim +${WORLD_ANCHOR_MAX})`}
        onCommit={(v) => commitBound('max', v)}
        widthClass="w-full border-slate-800/80 bg-slate-950/80"
      />
      <GridNumberCell
        value={domain.decimals}
        decimals={0}
        min={0}
        max={4}
        ariaLabel={`${axisTag} Decimals`}
        onCommit={(v) => onChange({ ...domain, decimals: Math.round(clamp(v, 0, 4)) })}
        accentClass="text-slate-300"
        widthClass="w-full border-slate-800/80 bg-slate-950/80"
      />
    </div>
  );
};

export const CatastropheSpreadsheetModal: React.FC<CatastropheSpreadsheetModalProps> = ({
  open,
  onClose,
  graph,
  onChangeGraph,
  selectedGeneratorId,
  onSelectGenerator,
  axisDomains,
  onChangeAxisDomains,
  orthoScale,
  onChangeOrthoScale,
  controlCenter,
  onChangeControlCenter,
  gridDensity,
  onChangeGridDensity,
  viewportSize,
  onResetControlView,
  onCreateBlankSetup,
}) => {
  const [expanded, setExpanded] = useState<boolean>(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA')) {
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const viewport: ControlViewportMetrics = {
    width: Math.max(viewportSize.width, 1),
    height: Math.max(viewportSize.height, 1),
    orthoScale,
    controlCenter,
  };

  const updateGenerator = (id: string, updater: (gen: WormholeEdge) => WormholeEdge) => {
    onChangeGraph({
      ...graph,
      wormholes: graph.wormholes.map((w) => (w.id === id ? updater(w) : w)),
    });
  };

  const updateGeneratorPosition = (id: string, nextX: number, nextY: number, nextZ?: number) => {
    updateGenerator(id, (gen) => {
      const z = nextZ !== undefined ? nextZ : gen.mouthA.position[2];
      const pos: [number, number, number] = [
        clamp(nextX, -14, 14),
        clamp(nextY, -14, 14),
        clamp(z, -4, 4),
      ];
      return {
        ...gen,
        mouthA: { ...gen.mouthA, position: pos },
        mouthB: { ...gen.mouthB, position: [...pos] },
      };
    });
  };

  const handleAddRow = (fieldType: MouthFieldType) => {
    const nextGen = createCatastropheGenerator(graph, fieldType);
    onChangeGraph({
      ...graph,
      wormholes: [...graph.wormholes, nextGen],
    });
    onSelectGenerator(nextGen.id);
  };

  const handleDuplicateRow = (source: WormholeEdge) => {
    const usedIds = new Set(graph.wormholes.map((w) => w.id));
    let idx = graph.wormholes.length + 1;
    while (usedIds.has(`gen-${idx}`)) idx += 1;
    const nextPos: [number, number, number] = [
      clamp(source.mouthA.position[0] + 0.5, -14, 14),
      clamp(source.mouthA.position[1] - 0.5, -14, 14),
      source.mouthA.position[2],
    ];
    const copy: WormholeEdge = {
      ...source,
      id: `gen-${idx}`,
      name: `${source.name.trim() || source.id} Copy`,
      scale: [...source.scale],
      mouthA: {
        ...source.mouthA,
        position: nextPos,
        quaternion: [...source.mouthA.quaternion],
      },
      mouthB: {
        ...source.mouthB,
        position: [...nextPos],
        quaternion: [...source.mouthB.quaternion],
      },
    };
    onChangeGraph({
      ...graph,
      wormholes: [...graph.wormholes, copy],
    });
    onSelectGenerator(copy.id);
  };

  const handleDeleteRow = (id: string) => {
    const remaining = graph.wormholes.filter((w) => w.id !== id);
    onChangeGraph({
      ...graph,
      wormholes: remaining,
    });
    if (selectedGeneratorId === id) {
      onSelectGenerator(remaining[0]?.id ?? null);
    }
  };

  const xColTitle = `${axisDomains.x.label.trim() || 'X'}${
    axisDomains.x.unit.trim() ? ` (${axisDomains.x.unit.trim()})` : ''
  }`;
  const yColTitle = `${axisDomains.y.label.trim() || 'Y'}${
    axisDomains.y.unit.trim() ? ` (${axisDomains.y.unit.trim()})` : ''
  }`;

  return (
    <section
      aria-label="Catastrophe Lab Spreadsheet Data Grid"
      className={`fixed z-30 flex flex-col overflow-hidden rounded-lg border border-slate-700/90 bg-[var(--theme-panel)]/96 text-slate-100 shadow-2xl backdrop-blur-md transition-all duration-150 ${
        expanded
          ? 'inset-4'
          : 'bottom-4 left-4 right-4 h-[54vh] min-h-[340px] max-h-[calc(100vh-5rem)]'
      }`}
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/90 px-3 py-2">
        <div className="flex items-center gap-2.5">
          <Table2 className="h-3.5 w-3.5 text-cyan-400" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-100">
            Fold Generators &amp; Control Space Sheet
          </span>
          <span className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-mono text-[9.5px] text-cyan-300 tabular-nums">
            {graph.wormholes.length} rows
          </span>
          <span className="hidden font-mono text-[9.5px] text-slate-400 tabular-nums sm:inline">
            Viewport {Math.round(viewport.width)}×{Math.round(viewport.height)} px
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleAddRow(1)}
            className="flex items-center gap-1 whitespace-nowrap rounded border border-amber-500/60 bg-amber-950/45 px-2 py-1 text-[10px] font-medium text-amber-200 transition hover:border-amber-400"
          >
            <Plus className="h-3 w-3" />
            <span>Cusp</span>
          </button>
          <button
            type="button"
            onClick={() => handleAddRow(2)}
            className="flex items-center gap-1 whitespace-nowrap rounded border border-rose-500/50 bg-rose-950/35 px-2 py-1 text-[10px] font-medium text-rose-200 transition hover:border-rose-400"
          >
            <Plus className="h-3 w-3" />
            <span>Barrier</span>
          </button>
          <button
            type="button"
            onClick={() => handleAddRow(0)}
            className="flex items-center gap-1 whitespace-nowrap rounded border border-cyan-500/50 bg-cyan-950/35 px-2 py-1 text-[10px] font-medium text-cyan-200 transition hover:border-cyan-400"
          >
            <Plus className="h-3 w-3" />
            <span>Sink</span>
          </button>

          <div className="mx-0.5 h-4 w-px bg-slate-800" />

          <button
            type="button"
            onClick={onCreateBlankSetup}
            className="flex items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 transition hover:border-cyan-400/70 hover:text-cyan-100"
            title="Clear all generators and reset Control Space to a clean blank setup"
          >
            <FilePlus2 className="h-3 w-3 text-cyan-300" />
            <span>New Blank Setup</span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="flex items-center justify-center rounded border border-slate-800 bg-slate-900 p-1 text-slate-300 transition hover:border-slate-700 hover:text-cyan-200"
            title={expanded ? 'Dock to bottom split view' : 'Expand full sheet'}
            aria-label={expanded ? 'Dock sheet to bottom' : 'Expand sheet'}
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="flex items-center justify-center rounded border border-slate-800 bg-slate-900 p-1 text-slate-300 transition hover:border-rose-500/70 hover:text-rose-200"
            title="Close Data Grid (Esc)"
            aria-label="Close Data Grid"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Editable Control Space Strip */}
      <div className="grid grid-cols-1 gap-2 border-b border-slate-800 bg-slate-950/60 px-3 py-2 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        {/* Axis Calibration Matrix */}
        <div className="overflow-x-auto rounded border border-slate-800/90 bg-slate-950/70">
          <div className="grid grid-cols-[2.2rem_minmax(7rem,1.4fr)_4.5rem_5.25rem_5.25rem_3.4rem] items-center gap-1.5 bg-slate-900/80 px-2 py-1 font-mono text-[9px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Axis</span>
            <span>Variable Label</span>
            <span>Unit</span>
            <span className="text-right">Min (Sim -4)</span>
            <span className="text-right">Max (Sim +4)</span>
            <span className="text-right">Dec</span>
          </div>
          <ControlAxisRow
            axisTag="X"
            domain={axisDomains.x}
            onChange={(nextX) => onChangeAxisDomains({ ...axisDomains, x: nextX })}
          />
          <ControlAxisRow
            axisTag="Y"
            domain={axisDomains.y}
            onChange={(nextY) => onChangeAxisDomains({ ...axisDomains, y: nextY })}
          />
        </div>

        {/* Viewport & Grid Calibration Cells */}
        <div className="flex flex-col justify-between rounded border border-slate-800/90 bg-slate-950/70">
          <div className="flex items-center justify-between bg-slate-900/80 px-2 py-1">
            <span className="font-mono text-[9px] font-semibold uppercase tracking-wider text-slate-400">
              Control Viewport &amp; Grid
            </span>
            <button
              type="button"
              onClick={onResetControlView}
              className="flex items-center gap-1 font-mono text-[9px] text-cyan-400 transition hover:text-cyan-200"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              <span>Reset View</span>
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1.5 p-1.5">
            <div className="flex flex-col gap-0.5 rounded border border-slate-800/80 bg-slate-950 px-1.5 py-1">
              <span className="font-mono text-[8.5px] uppercase text-slate-400">Center X</span>
              <GridNumberCell
                value={controlCenter[0]}
                decimals={2}
                min={-16}
                max={16}
                ariaLabel="Control Center X"
                onCommit={(v) => onChangeControlCenter([v, controlCenter[1]])}
                widthClass="w-full"
              />
            </div>
            <div className="flex flex-col gap-0.5 rounded border border-slate-800/80 bg-slate-950 px-1.5 py-1">
              <span className="font-mono text-[8.5px] uppercase text-slate-400">Center Y</span>
              <GridNumberCell
                value={controlCenter[1]}
                decimals={2}
                min={-16}
                max={16}
                ariaLabel="Control Center Y"
                onCommit={(v) => onChangeControlCenter([controlCenter[0], v])}
                widthClass="w-full"
              />
            </div>
            <div className="flex flex-col gap-0.5 rounded border border-slate-800/80 bg-slate-950 px-1.5 py-1">
              <span className="font-mono text-[8.5px] uppercase text-slate-400">Ortho Span</span>
              <GridNumberCell
                value={orthoScale}
                decimals={2}
                min={1.0}
                max={12.0}
                ariaLabel="Ortho Span"
                onCommit={(v) => onChangeOrthoScale(v)}
                accentClass="text-cyan-300"
                widthClass="w-full"
              />
            </div>
            <div className="flex flex-col gap-0.5 rounded border border-slate-800/80 bg-slate-950 px-1.5 py-1">
              <span className="font-mono text-[8.5px] uppercase text-slate-400">Grid /u</span>
              <GridNumberCell
                value={gridDensity}
                decimals={1}
                min={0.5}
                max={4.0}
                ariaLabel="Cartesian Grid Density"
                onCommit={(v) => onChangeGridDensity(v)}
                accentClass="text-cyan-300"
                widthClass="w-full"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Main Fold Generators Spreadsheet Table */}
      <div className="flex-1 overflow-auto">
        {graph.wormholes.length === 0 ? (
          <div className="flex h-full min-h-[150px] flex-col items-center justify-center gap-2.5 p-6 text-center">
            <p className="font-mono text-xs text-slate-400">
              Blank control space — no fold generators defined yet.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleAddRow(1)}
                className="flex items-center gap-1 rounded border border-amber-500/60 bg-amber-950/45 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition hover:border-amber-400"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Cusp Fold</span>
              </button>
              <button
                type="button"
                onClick={() => handleAddRow(2)}
                className="flex items-center gap-1 rounded border border-rose-500/60 bg-rose-950/40 px-2.5 py-1 text-[11px] font-medium text-rose-200 transition hover:border-rose-400"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Barrier</span>
              </button>
              <button
                type="button"
                onClick={() => handleAddRow(0)}
                className="flex items-center gap-1 rounded border border-cyan-500/60 bg-cyan-950/40 px-2.5 py-1 text-[11px] font-medium text-cyan-200 transition hover:border-cyan-400"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Attractor</span>
              </button>
            </div>
          </div>
        ) : (
          <table className="w-max min-w-full border-collapse text-left font-mono text-[10.5px]">
            <thead className="sticky top-0 z-10 bg-slate-950">
              {/* Group Header Row */}
              <tr className="border-b border-slate-800/90 text-[8.5px] uppercase tracking-wider">
                <th
                  colSpan={4}
                  className="border-r border-slate-800 bg-slate-900/90 px-2 py-1 text-slate-400"
                >
                  Generator
                </th>
                <th
                  colSpan={2}
                  className="border-r border-slate-800 bg-cyan-950/40 px-2 py-1 text-center text-cyan-300"
                >
                  Screen Coords (px)
                </th>
                <th
                  colSpan={2}
                  className="border-r border-slate-800 bg-emerald-950/35 px-2 py-1 text-center text-emerald-300"
                >
                  Adjusted Coords (Domain)
                </th>
                <th
                  colSpan={3}
                  className="border-r border-slate-800 bg-slate-900/90 px-2 py-1 text-center text-slate-300"
                >
                  Sim Coords
                </th>
                <th
                  colSpan={5}
                  className="border-r border-slate-800 bg-amber-950/30 px-2 py-1 text-center text-amber-300"
                >
                  Field &amp; Geometry
                </th>
                <th
                  colSpan={3}
                  className="border-r border-slate-800 bg-indigo-950/35 px-2 py-1 text-center text-indigo-300"
                >
                  Orientation (°)
                </th>
                <th colSpan={2} className="bg-slate-900/90 px-2 py-1 text-center text-slate-400">
                  Regime
                </th>
              </tr>

              {/* Column Name Row */}
              <tr className="border-b border-slate-800 bg-slate-900/80 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="w-8 border-r border-slate-800/70 px-2 py-1.5 text-center">#</th>
                <th className="min-w-[9.5rem] border-r border-slate-800/70 px-2 py-1.5">Name</th>
                <th className="min-w-[7rem] border-r border-slate-800/70 px-2 py-1.5">Field Type</th>
                <th className="min-w-[6.75rem] border-r border-slate-800 px-2 py-1.5">SDF Shape</th>

                <th className="border-r border-slate-800/70 px-2 py-1.5 text-right text-cyan-300">
                  Screen X
                </th>
                <th className="border-r border-slate-800 px-2 py-1.5 text-right text-cyan-300">
                  Screen Y
                </th>

                <th
                  className="max-w-[9rem] truncate border-r border-slate-800/70 px-2 py-1.5 text-right text-emerald-300"
                  title={`Adjusted X: ${xColTitle}`}
                >
                  Adj X · {xColTitle}
                </th>
                <th
                  className="max-w-[9rem] truncate border-r border-slate-800 px-2 py-1.5 text-right text-emerald-300"
                  title={`Adjusted Y: ${yColTitle}`}
                >
                  Adj Y · {yColTitle}
                </th>

                <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">Sim X</th>
                <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">Sim Y</th>
                <th className="border-r border-slate-800 px-2 py-1.5 text-right">Sim Z</th>

                <th className="border-r border-slate-800/70 px-2 py-1.5 text-right text-amber-300">
                  Strength
                </th>
                <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">Radius</th>
                <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">Scale X</th>
                <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">Scale Y</th>
                <th className="border-r border-slate-800 px-2 py-1.5 text-right">Scale Z</th>

                <th className="border-r border-slate-800/70 px-2 py-1.5 text-right text-indigo-300">
                  Roll
                </th>
                <th className="border-r border-slate-800/70 px-2 py-1.5 text-right text-indigo-300">
                  Yaw
                </th>
                <th className="border-r border-slate-800 px-2 py-1.5 text-right text-indigo-300">
                  Pitch
                </th>

                <th className="border-r border-slate-800/70 px-2 py-1.5 text-center">Target</th>
                <th className="px-2 py-1.5 text-center">Actions</th>
              </tr>
            </thead>

            <tbody>
              {graph.wormholes.map((gen, rowIdx) => {
                const isSelected = gen.id === selectedGeneratorId;
                const [simX, simY, simZ] = gen.mouthA.position;
                const [screenX, screenY] = simToScreen(simX, simY, viewport);
                const adjX = simToReal(simX, DEFAULT_CALIBRATION_SPAN, axisDomains.x);
                const adjY = simToReal(simY, DEFAULT_CALIBRATION_SPAN, axisDomains.y);
                const [yawDeg, pitchDeg, rollDeg] = eulerDegFromQuaternion(gen.mouthA.quaternion);
                const ft = gen.fieldType ?? 0;

                const updateEuler = (axis: 0 | 1 | 2, deg: number) => {
                  const nextEuler: [number, number, number] = [yawDeg, pitchDeg, rollDeg];
                  nextEuler[axis] = deg;
                  const q = quaternionFromEulerDeg(nextEuler[0], nextEuler[1], nextEuler[2]);
                  updateGenerator(gen.id, (g) => ({
                    ...g,
                    mouthA: { ...g.mouthA, quaternion: q },
                    mouthB: { ...g.mouthB, quaternion: [...q] },
                  }));
                };

                const updateScale = (axis: 0 | 1 | 2, val: number) => {
                  updateGenerator(gen.id, (g) => {
                    const s: [number, number, number] = [...g.scale];
                    s[axis] = clamp(val, 0.3, 2.4);
                    return { ...g, scale: s };
                  });
                };

                return (
                  <tr
                    key={gen.id}
                    onClick={() => onSelectGenerator(gen.id)}
                    className={`border-b border-slate-800/70 transition ${
                      isSelected
                        ? 'bg-cyan-950/35'
                        : rowIdx % 2 === 0
                          ? 'bg-slate-950/40 hover:bg-slate-900/55'
                          : 'bg-slate-900/25 hover:bg-slate-900/55'
                    }`}
                  >
                    {/* Row Index */}
                    <td className="border-r border-slate-800/70 px-2 py-1 text-center text-[10px] text-slate-400 tabular-nums">
                      <span
                        className={`inline-flex h-4 w-4 items-center justify-center rounded text-[9px] font-bold ${
                          isSelected
                            ? 'bg-cyan-500/25 text-cyan-200'
                            : ft === 1
                              ? 'text-amber-300'
                              : ft === 2
                                ? 'text-rose-300'
                                : 'text-cyan-300'
                        }`}
                      >
                        {rowIdx + 1}
                      </span>
                    </td>

                    {/* Name */}
                    <td className="border-r border-slate-800/70 px-1 py-1">
                      <input
                        type="text"
                        value={gen.name}
                        maxLength={32}
                        aria-label={`Row ${rowIdx + 1} Name`}
                        onChange={(e) =>
                          updateGenerator(gen.id, (g) => ({ ...g, name: e.target.value }))
                        }
                        className="w-full min-w-[8.5rem] rounded border border-transparent bg-transparent px-1.5 py-0.5 text-[10.5px] font-medium text-slate-100 outline-none transition hover:border-slate-700/80 hover:bg-slate-900/70 focus:border-cyan-500/80 focus:bg-slate-950"
                      />
                    </td>

                    {/* Field Type */}
                    <td className="border-r border-slate-800/70 px-1 py-1">
                      <select
                        value={ft}
                        aria-label={`Row ${rowIdx + 1} Field Type`}
                        onChange={(e) =>
                          updateGenerator(gen.id, (g) => ({
                            ...g,
                            fieldType: Number(e.target.value) as MouthFieldType,
                          }))
                        }
                        className={`w-full rounded border border-transparent bg-slate-950/70 px-1 py-0.5 text-[10px] font-semibold outline-none transition hover:border-slate-700 focus:border-cyan-500/80 ${
                          ft === 1
                            ? 'text-amber-300'
                            : ft === 2
                              ? 'text-rose-300'
                              : 'text-cyan-300'
                        }`}
                      >
                        {MOUTH_FIELD_TYPES.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.shortLabel}
                          </option>
                        ))}
                      </select>
                    </td>

                    {/* SDF Shape */}
                    <td className="border-r border-slate-800 px-1 py-1">
                      <select
                        value={gen.shape}
                        aria-label={`Row ${rowIdx + 1} SDF Shape`}
                        onChange={(e) =>
                          updateGenerator(gen.id, (g) => ({
                            ...g,
                            shape: Number(e.target.value) as WormholeShapeId,
                          }))
                        }
                        className="w-full rounded border border-transparent bg-slate-950/70 px-1 py-0.5 text-[10px] text-slate-200 outline-none transition hover:border-slate-700 focus:border-cyan-500/80"
                      >
                        {WORMHOLE_SHAPE_CATEGORIES.map((category) => (
                          <optgroup
                            key={category}
                            label={category}
                            className="bg-slate-950 text-slate-300"
                          >
                            {WORMHOLE_SHAPES.filter((s) => s.category === category).map((s) => (
                              <option key={s.id} value={s.id} className="bg-slate-900 text-slate-100">
                                {s.label}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </td>

                    {/* Screen X / Y (px) */}
                    <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                      <GridNumberCell
                        value={screenX}
                        decimals={1}
                        ariaLabel={`Row ${rowIdx + 1} Screen X (px)`}
                        accentClass="text-cyan-200"
                        onCommit={(nextPxX) => {
                          const [nextSimX] = screenToSim(nextPxX, screenY, viewport);
                          updateGeneratorPosition(gen.id, nextSimX, simY);
                        }}
                      />
                    </td>
                    <td className="border-r border-slate-800 px-1 py-1 text-right">
                      <GridNumberCell
                        value={screenY}
                        decimals={1}
                        ariaLabel={`Row ${rowIdx + 1} Screen Y (px)`}
                        accentClass="text-cyan-200"
                        onCommit={(nextPxY) => {
                          const [, nextSimY] = screenToSim(screenX, nextPxY, viewport);
                          updateGeneratorPosition(gen.id, simX, nextSimY);
                        }}
                      />
                    </td>

                    {/* Adjusted X / Y (Real-world calibrated domain) */}
                    <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                      <GridNumberCell
                        value={adjX}
                        decimals={axisDomains.x.decimals}
                        ariaLabel={`Row ${rowIdx + 1} Adjusted X`}
                        accentClass="text-emerald-200"
                        widthClass="w-[5.25rem]"
                        onCommit={(nextRealX) => {
                          const nextSimX = realToSim(
                            nextRealX,
                            DEFAULT_CALIBRATION_SPAN,
                            axisDomains.x
                          );
                          updateGeneratorPosition(gen.id, nextSimX, simY);
                        }}
                      />
                    </td>
                    <td className="border-r border-slate-800 px-1 py-1 text-right">
                      <GridNumberCell
                        value={adjY}
                        decimals={axisDomains.y.decimals}
                        ariaLabel={`Row ${rowIdx + 1} Adjusted Y`}
                        accentClass="text-emerald-200"
                        widthClass="w-[5.25rem]"
                        onCommit={(nextRealY) => {
                          const nextSimY = realToSim(
                            nextRealY,
                            DEFAULT_CALIBRATION_SPAN,
                            axisDomains.y
                          );
                          updateGeneratorPosition(gen.id, simX, nextSimY);
                        }}
                      />
                    </td>

                    {/* Sim X / Y / Z */}
                    <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                      <GridNumberCell
                        value={simX}
                        decimals={2}
                        min={-14}
                        max={14}
                        ariaLabel={`Row ${rowIdx + 1} Sim X`}
                        widthClass="w-[3.9rem]"
                        onCommit={(v) => updateGeneratorPosition(gen.id, v, simY)}
                      />
                    </td>
                    <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                      <GridNumberCell
                        value={simY}
                        decimals={2}
                        min={-14}
                        max={14}
                        ariaLabel={`Row ${rowIdx + 1} Sim Y`}
                        widthClass="w-[3.9rem]"
                        onCommit={(v) => updateGeneratorPosition(gen.id, simX, v)}
                      />
                    </td>
                    <td className="border-r border-slate-800 px-1 py-1 text-right">
                      <GridNumberCell
                        value={simZ}
                        decimals={2}
                        min={-2.5}
                        max={2.5}
                        ariaLabel={`Row ${rowIdx + 1} Sim Z`}
                        accentClass="text-slate-300"
                        widthClass="w-[3.7rem]"
                        onCommit={(v) => updateGeneratorPosition(gen.id, simX, simY, v)}
                      />
                    </td>

                    {/* Strength & Radius */}
                    <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                      <GridNumberCell
                        value={gen.gravityRatio}
                        decimals={2}
                        min={0}
                        max={2.0}
                        ariaLabel={`Row ${rowIdx + 1} Strength`}
                        accentClass="text-amber-300"
                        widthClass="w-[3.7rem]"
                        onCommit={(v) =>
                          updateGenerator(gen.id, (g) => ({ ...g, gravityRatio: v }))
                        }
                      />
                    </td>
                    <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                      <GridNumberCell
                        value={gen.radius}
                        decimals={2}
                        min={0.2}
                        max={2.2}
                        ariaLabel={`Row ${rowIdx + 1} Radius`}
                        widthClass="w-[3.7rem]"
                        onCommit={(v) => updateGenerator(gen.id, (g) => ({ ...g, radius: v }))}
                      />
                    </td>

                    {/* Scale X / Y / Z */}
                    <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                      <GridNumberCell
                        value={gen.scale[0]}
                        decimals={2}
                        min={0.3}
                        max={2.4}
                        ariaLabel={`Row ${rowIdx + 1} Scale X`}
                        widthClass="w-[3.5rem]"
                        onCommit={(v) => updateScale(0, v)}
                      />
                    </td>
                    <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                      <GridNumberCell
                        value={gen.scale[1]}
                        decimals={2}
                        min={0.3}
                        max={2.4}
                        ariaLabel={`Row ${rowIdx + 1} Scale Y`}
                        widthClass="w-[3.5rem]"
                        onCommit={(v) => updateScale(1, v)}
                      />
                    </td>
                    <td className="border-r border-slate-800 px-1 py-1 text-right">
                      <GridNumberCell
                        value={gen.scale[2]}
                        decimals={2}
                        min={0.3}
                        max={2.4}
                        ariaLabel={`Row ${rowIdx + 1} Scale Z`}
                        widthClass="w-[3.5rem]"
                        onCommit={(v) => updateScale(2, v)}
                      />
                    </td>

                    {/* Orientation Roll / Yaw / Pitch */}
                    <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                      <GridNumberCell
                        value={Math.round(rollDeg)}
                        decimals={0}
                        min={-180}
                        max={180}
                        ariaLabel={`Row ${rowIdx + 1} Roll`}
                        accentClass="text-indigo-200"
                        widthClass="w-[3.4rem]"
                        onCommit={(v) => updateEuler(2, v)}
                      />
                    </td>
                    <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                      <GridNumberCell
                        value={Math.round(yawDeg)}
                        decimals={0}
                        min={-180}
                        max={180}
                        ariaLabel={`Row ${rowIdx + 1} Yaw`}
                        accentClass="text-indigo-200"
                        widthClass="w-[3.4rem]"
                        onCommit={(v) => updateEuler(0, v)}
                      />
                    </td>
                    <td className="border-r border-slate-800 px-1 py-1 text-right">
                      <GridNumberCell
                        value={Math.round(pitchDeg)}
                        decimals={0}
                        min={-180}
                        max={180}
                        ariaLabel={`Row ${rowIdx + 1} Pitch`}
                        accentClass="text-indigo-200"
                        widthClass="w-[3.4rem]"
                        onCommit={(v) => updateEuler(1, v)}
                      />
                    </td>

                    {/* Target Regime */}
                    <td className="border-r border-slate-800/70 px-1 py-1 text-center">
                      <select
                        value={gen.mouthB.universeId}
                        aria-label={`Row ${rowIdx + 1} Target Regime`}
                        onChange={(e) =>
                          updateGenerator(gen.id, (g) => ({
                            ...g,
                            mouthB: { ...g.mouthB, universeId: e.target.value },
                          }))
                        }
                        className="rounded border border-transparent bg-slate-950/70 px-1 py-0.5 text-[10px] text-cyan-200 outline-none transition hover:border-slate-700 focus:border-cyan-500/80"
                      >
                        {graph.universes.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.id}
                          </option>
                        ))}
                      </select>
                    </td>

                    {/* Row Actions */}
                    <td className="px-1.5 py-1">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDuplicateRow(gen);
                          }}
                          className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-cyan-200"
                          title="Duplicate generator row"
                          aria-label={`Duplicate ${gen.name}`}
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteRow(gen.id);
                          }}
                          className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-rose-300"
                          title="Delete generator row"
                          aria-label={`Delete ${gen.name}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
};
