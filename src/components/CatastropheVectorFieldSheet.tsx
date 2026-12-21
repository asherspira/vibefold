import React, { useMemo, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  Download,
  Eye,
  EyeOff,
  Table2,
  Trash2,
} from 'lucide-react';
import {
  ARROWHEAD_STYLES,
  type ArrowheadStyleId,
  type CatastropheArrowheadConfig,
} from '../utils/catastropheArrowheads';
import type { ControlAxisDomains } from '../utils/catastropheDomain';
import type {
  CompiledMatrix3x3,
  ParticleForceSource,
  PlacedMatrixEquation,
} from '../utils/catastropheEquations';
import {
  BRUSH_FALLOFF_PROFILES,
  SOLVER_PACE_OPTIONS,
  TARGET_VECTOR_GRID_SIZE,
  type BrushFalloffProfile,
  type SolverPace,
  type SolverSeedMode,
  type TargetVectorGrid,
} from '../utils/catastropheSolver';
import {
  sampleVectorFieldTable,
  triggerCsvFileDownload,
  vectorFieldTableToCsv,
  vectorFieldTableToTsv,
  type VectorFieldBoundsMode,
  type VectorFieldSourceId,
} from '../utils/catastropheSpreadsheet';
import type { MultiverseGraph } from '../utils/wormholeMultiverse';
import type { CatastropheLayersState } from './CatastrophePanel';

export interface CatastropheVectorFieldSheetProps {
  graph: MultiverseGraph;
  layers: CatastropheLayersState;
  onChangeLayers: (next: CatastropheLayersState) => void;
  arrowheadStyles: CatastropheArrowheadConfig;
  onChangeArrowheadStyles: (next: CatastropheArrowheadConfig) => void;
  targetGrid: TargetVectorGrid;
  targetGridVersion: number;
  paintedCellCount: number;
  excludedPaintedCellCount: number;
  brushRadius: number;
  onChangeBrushRadius: (r: number) => void;
  brushStrength: number;
  onChangeBrushStrength: (s: number) => void;
  brushFalloff: BrushFalloffProfile;
  onChangeBrushFalloff: (f: BrushFalloffProfile) => void;
  solverSeedMode: SolverSeedMode;
  onChangeSolverSeedMode: (m: SolverSeedMode) => void;
  solverPace: SolverPace;
  onChangeSolverPace: (p: SolverPace) => void;
  solverFitError: number | null;
  solverEvaluations: number;
  onClearPaintedField: () => void;
  matrixEquations: readonly PlacedMatrixEquation[];
  compiledEquations: ReadonlyMap<string, CompiledMatrix3x3>;
  mathParamValues: Readonly<Record<string, number>>;
  onUpdateEquation: (
    id: string,
    updater: (eq: PlacedMatrixEquation) => PlacedMatrixEquation
  ) => void;
  particleForceSource: ParticleForceSource;
  onChangeParticleForceSource: (source: ParticleForceSource) => void;
  axisDomains: ControlAxisDomains;
  controlCenter: readonly [number, number];
  orthoScale: number;
  viewportSize: { width: number; height: number };
  selectedSourceId: VectorFieldSourceId;
  onSelectSourceId: (id: VectorFieldSourceId) => void;
}

const PREVIEW_ROW_LIMIT = 200;
const RESOLUTION_OPTIONS = [10, 16, 20, 32] as const;

export const CatastropheVectorFieldSheet: React.FC<CatastropheVectorFieldSheetProps> = ({
  graph,
  layers,
  onChangeLayers,
  arrowheadStyles,
  onChangeArrowheadStyles,
  targetGrid,
  targetGridVersion,
  paintedCellCount,
  excludedPaintedCellCount,
  brushRadius,
  onChangeBrushRadius,
  brushStrength,
  onChangeBrushStrength,
  brushFalloff,
  onChangeBrushFalloff,
  solverSeedMode,
  onChangeSolverSeedMode,
  solverPace,
  onChangeSolverPace,
  solverFitError,
  solverEvaluations,
  onClearPaintedField,
  matrixEquations,
  compiledEquations,
  mathParamValues,
  onUpdateEquation,
  particleForceSource,
  onChangeParticleForceSource,
  axisDomains,
  controlCenter,
  orthoScale,
  viewportSize,
  selectedSourceId,
  onSelectSourceId,
}) => {
  const [boundsMode, setBoundsMode] = useState<VectorFieldBoundsMode>('calc-bounds');
  const [resolution, setResolution] = useState<number>(20);
  const [paintedOnly, setPaintedOnly] = useState<boolean>(true);
  const [copiedTsv, setCopiedTsv] = useState<boolean>(false);

  // Ensure selectedSourceId remains valid if a matrix equation was removed
  const effectiveSourceId: VectorFieldSourceId = useMemo(() => {
    if (selectedSourceId.startsWith('matrix:')) {
      const eqId = selectedSourceId.slice('matrix:'.length);
      if (!matrixEquations.some((m) => m.id === eqId)) {
        return 'local-force';
      }
    }
    return selectedSourceId;
  }, [selectedSourceId, matrixEquations]);

  const viewportAspect =
    viewportSize.height > 0 ? viewportSize.width / viewportSize.height : 1.6;

  const sampledTable = useMemo(
    () =>
      sampleVectorFieldTable({
        sourceId: effectiveSourceId,
        graph,
        targetGrid,
        matrixEquations,
        compiledEquations,
        mathParamValues,
        particleForceSource,
        axisDomains,
        controlCenter,
        orthoScale,
        viewportAspect,
        boundsMode,
        resolution,
        paintedOnly,
      }),
    // targetGridVersion triggers recomputation when painted cells mutate in-place
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      effectiveSourceId,
      graph,
      targetGrid,
      targetGridVersion,
      matrixEquations,
      compiledEquations,
      mathParamValues,
      particleForceSource,
      axisDomains,
      controlCenter,
      orthoScale,
      viewportAspect,
      boundsMode,
      resolution,
      paintedOnly,
    ]
  );

  const handleQuickExportCsv = (sourceId: VectorFieldSourceId) => {
    const tbl =
      sourceId === effectiveSourceId
        ? sampledTable
        : sampleVectorFieldTable({
            sourceId,
            graph,
            targetGrid,
            matrixEquations,
            compiledEquations,
            mathParamValues,
            particleForceSource,
            axisDomains,
            controlCenter,
            orthoScale,
            viewportAspect,
            boundsMode,
            resolution,
            paintedOnly,
          });
    triggerCsvFileDownload(vectorFieldTableToCsv(tbl), tbl.slug);
  };

  const handleCopyTsv = async () => {
    try {
      await navigator.clipboard.writeText(vectorFieldTableToTsv(sampledTable));
      setCopiedTsv(true);
      window.setTimeout(() => setCopiedTsv(false), 1600);
    } catch {
      // Clipboard blocked in restricted iframe; fallback to CSV download
      triggerCsvFileDownload(vectorFieldTableToCsv(sampledTable), sampledTable.slug);
    }
  };

  const updateArrowStyle = (
    key: keyof CatastropheArrowheadConfig,
    value: ArrowheadStyleId
  ) => {
    onChangeArrowheadStyles({ ...arrowheadStyles, [key]: value });
  };

  const previewRows = sampledTable.rows.slice(0, PREVIEW_ROW_LIMIT);
  const locationCols = sampledTable.columns.filter((c) => c.group === 'location');
  const vectorCols = sampledTable.columns.filter((c) => c.group === 'vector');
  const metaCols = sampledTable.columns.filter((c) => c.group === 'meta');

  const totalPaintedGridCells = TARGET_VECTOR_GRID_SIZE * TARGET_VECTOR_GRID_SIZE;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Upper Section: All Vector Fields & Editable Attributes */}
      <div className="max-h-[46%] shrink-0 overflow-auto border-b border-slate-800">
        <table className="w-max min-w-full border-collapse text-left font-mono text-[10.5px]">
          <thead className="sticky top-0 z-10 bg-slate-950">
            <tr className="border-b border-slate-800/90 text-[8.5px] uppercase tracking-wider">
              <th
                colSpan={4}
                className="border-r border-slate-800 bg-slate-900/90 px-2 py-1 text-slate-300"
              >
                Vector Field
              </th>
              <th
                colSpan={2}
                className="border-r border-slate-800 bg-cyan-950/35 px-2 py-1 text-center text-cyan-300"
              >
                Domain &amp; Coverage
              </th>
              <th
                colSpan={3}
                className="border-r border-slate-800 bg-amber-950/30 px-2 py-1 text-center text-amber-300"
              >
                Field Attributes &amp; Styling
              </th>
              <th
                colSpan={1}
                className="bg-emerald-950/35 px-2 py-1 text-center text-emerald-300"
              >
                Vector Values Table
              </th>
            </tr>
            <tr className="border-b border-slate-800 bg-slate-900/80 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
              <th className="w-8 border-r border-slate-800/70 px-2 py-1.5 text-center">#</th>
              <th className="min-w-[12.5rem] border-r border-slate-800/70 px-2 py-1.5">
                Field Name
              </th>
              <th className="min-w-[6.5rem] border-r border-slate-800/70 px-2 py-1.5">Kind</th>
              <th className="w-12 border-r border-slate-800 px-2 py-1.5 text-center">Vis</th>

              <th className="min-w-[9.5rem] border-r border-slate-800/70 px-2 py-1.5">
                Grid / Bounds
              </th>
              <th className="min-w-[8.5rem] border-r border-slate-800 px-2 py-1.5">
                Active Samples
              </th>

              <th className="min-w-[12.5rem] border-r border-slate-800/70 px-2 py-1.5">
                Parameters
              </th>
              <th className="min-w-[10.5rem] border-r border-slate-800/70 px-2 py-1.5">
                Solver / Source
              </th>
              <th className="min-w-[9rem] border-r border-slate-800 px-2 py-1.5">Arrowhead</th>

              <th className="min-w-[10.5rem] px-2 py-1.5 text-center">Inspect / Export</th>
            </tr>
          </thead>

          <tbody>
            {/* Row 1: Painted Target Vector Field */}
            <tr
              onClick={() => onSelectSourceId('painted')}
              className={`border-b border-slate-800/70 transition ${
                effectiveSourceId === 'painted'
                  ? 'bg-cyan-950/35'
                  : 'bg-slate-950/40 hover:bg-slate-900/55'
              }`}
            >
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-center text-[10px] text-amber-300 tabular-nums">
                1
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 font-medium text-slate-100">
                Painted Target Field
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-slate-400">
                Brush Grid
              </td>
              <td className="border-r border-slate-800 px-2 py-1.5 text-center">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChangeLayers({
                      ...layers,
                      calcBoundary: !layers.calcBoundary,
                    });
                  }}
                  title="Toggle calculation boundary box [-4, 4]"
                  className={`rounded p-1 transition ${
                    layers.calcBoundary
                      ? 'text-cyan-300 hover:bg-slate-800'
                      : 'text-slate-600 hover:bg-slate-800 hover:text-slate-300'
                  }`}
                >
                  {layers.calcBoundary ? (
                    <Eye className="h-3 w-3" />
                  ) : (
                    <EyeOff className="h-3 w-3" />
                  )}
                </button>
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-cyan-200 tabular-nums">
                {targetGrid.size}×{targetGrid.size} · [{targetGrid.simMin}, {targetGrid.simMax}]
              </td>
              <td className="border-r border-slate-800 px-2 py-1.5 text-[10px] text-slate-300 tabular-nums">
                {paintedCellCount}/{totalPaintedGridCells} painted
                {excludedPaintedCellCount > 0 ? ` (${excludedPaintedCellCount} out)` : ''}
              </td>
              <td
                className="border-r border-slate-800/70 px-1.5 py-1"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-1.5 text-[10px]">
                  <label className="flex items-center gap-1 text-slate-400">
                    <span>R</span>
                    <input
                      type="number"
                      step={0.1}
                      min={0.3}
                      max={3.5}
                      value={Number(brushRadius.toFixed(2))}
                      aria-label="Brush Radius"
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v)) {
                          onChangeBrushRadius(Math.min(3.5, Math.max(0.3, v)));
                        }
                      }}
                      className="w-12 rounded border border-slate-800 bg-slate-950 px-1 py-0.5 text-right font-mono text-[10px] text-slate-100 tabular-nums outline-none focus:border-cyan-500/80"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-slate-400">
                    <span>Str</span>
                    <input
                      type="number"
                      step={0.1}
                      min={0.2}
                      max={3.0}
                      value={Number(brushStrength.toFixed(2))}
                      aria-label="Brush Strength"
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v)) {
                          onChangeBrushStrength(Math.min(3.0, Math.max(0.2, v)));
                        }
                      }}
                      className="w-12 rounded border border-slate-800 bg-slate-950 px-1 py-0.5 text-right font-mono text-[10px] text-slate-100 tabular-nums outline-none focus:border-cyan-500/80"
                    />
                  </label>
                  <select
                    value={brushFalloff}
                    aria-label="Brush Falloff"
                    onChange={(e) =>
                      onChangeBrushFalloff(e.target.value as BrushFalloffProfile)
                    }
                    className="rounded border border-slate-800 bg-slate-950 px-1 py-0.5 text-[9.5px] text-slate-200 outline-none focus:border-cyan-500/80"
                  >
                    {BRUSH_FALLOFF_PROFILES.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.shortLabel}
                      </option>
                    ))}
                  </select>
                </div>
              </td>
              <td
                className="border-r border-slate-800/70 px-1.5 py-1"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-1.5 text-[10px]">
                  <select
                    value={solverSeedMode}
                    aria-label="Solver Seed Mode"
                    onChange={(e) =>
                      onChangeSolverSeedMode(e.target.value as SolverSeedMode)
                    }
                    className="rounded border border-slate-800 bg-slate-950 px-1 py-0.5 text-[9.5px] text-slate-200 outline-none focus:border-cyan-500/80"
                  >
                    <option value="optimize-existing">Optimize</option>
                    <option value="auto-seed">Auto-Seed</option>
                  </select>
                  <select
                    value={solverPace}
                    aria-label="Solver Pace"
                    onChange={(e) => onChangeSolverPace(e.target.value as SolverPace)}
                    className="rounded border border-slate-800 bg-slate-950 px-1 py-0.5 text-[9.5px] text-slate-200 outline-none focus:border-cyan-500/80"
                  >
                    {SOLVER_PACE_OPTIONS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  {solverFitError !== null && (
                    <span
                      className="text-[9.5px] text-emerald-300 tabular-nums"
                      title={`${solverEvaluations} solver evaluations`}
                    >
                      err {solverFitError.toFixed(3)}
                    </span>
                  )}
                </div>
              </td>
              <td
                className="border-r border-slate-800 px-1.5 py-1"
                onClick={(e) => e.stopPropagation()}
              >
                <select
                  value={arrowheadStyles.paintedTarget}
                  aria-label="Painted Field Arrowhead"
                  onChange={(e) =>
                    updateArrowStyle(
                      'paintedTarget',
                      Number(e.target.value) as ArrowheadStyleId
                    )
                  }
                  className="w-full rounded border border-slate-800 bg-slate-950 px-1 py-0.5 text-[9.5px] text-slate-200 outline-none focus:border-cyan-500/80"
                >
                  {ARROWHEAD_STYLES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </td>
              <td
                className="px-1.5 py-1"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-center gap-1">
                  <button
                    type="button"
                    onClick={() => onSelectSourceId('painted')}
                    className={`rounded border px-1.5 py-0.5 text-[9.5px] transition ${
                      effectiveSourceId === 'painted'
                        ? 'border-cyan-500/80 bg-cyan-950/60 text-cyan-100'
                        : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    Table
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickExportCsv('painted')}
                    className="flex items-center gap-0.5 rounded border border-emerald-500/50 bg-emerald-950/40 px-1.5 py-0.5 text-[9.5px] text-emerald-200 transition hover:border-emerald-400"
                    title="Export Painted Target Field vector table as CSV"
                  >
                    <Download className="h-2.5 w-2.5" />
                    <span>CSV</span>
                  </button>
                  {paintedCellCount > 0 && (
                    <button
                      type="button"
                      onClick={onClearPaintedField}
                      className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-rose-300"
                      title="Clear painted target field"
                      aria-label="Clear painted target field"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </td>
            </tr>

            {/* Row 2: Local Force Vector Field (SDF) */}
            <tr
              onClick={() => onSelectSourceId('local-force')}
              className={`border-b border-slate-800/70 transition ${
                effectiveSourceId === 'local-force'
                  ? 'bg-cyan-950/35'
                  : 'bg-slate-900/25 hover:bg-slate-900/55'
              }`}
            >
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-center text-[10px] text-emerald-300 tabular-nums">
                2
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 font-medium text-slate-100">
                Local Force Field (SDF)
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-slate-400">
                Analytic 2D
              </td>
              <td className="border-r border-slate-800 px-2 py-1.5 text-center">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChangeLayers({
                      ...layers,
                      forceVectors: !layers.forceVectors,
                    });
                  }}
                  title="Toggle Local Force Vectors overlay"
                  className={`rounded p-1 transition ${
                    layers.forceVectors
                      ? 'text-emerald-300 hover:bg-slate-800'
                      : 'text-slate-600 hover:bg-slate-800 hover:text-slate-300'
                  }`}
                >
                  {layers.forceVectors ? (
                    <Eye className="h-3 w-3" />
                  ) : (
                    <EyeOff className="h-3 w-3" />
                  )}
                </button>
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-cyan-200 tabular-nums">
                {resolution}×{resolution} · {boundsMode === 'viewport' ? 'Viewport' : '[-4, 4]'}
              </td>
              <td className="border-r border-slate-800 px-2 py-1.5 text-[10px] text-slate-300 tabular-nums">
                {graph.wormholes.length} generators
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-slate-400">
                z = 0 slice · cusp/sink/barrier sum
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-slate-400">
                SDF Generator Graph
              </td>
              <td
                className="border-r border-slate-800 px-1.5 py-1"
                onClick={(e) => e.stopPropagation()}
              >
                <select
                  value={arrowheadStyles.forceField}
                  aria-label="Local Force Field Arrowhead"
                  onChange={(e) =>
                    updateArrowStyle(
                      'forceField',
                      Number(e.target.value) as ArrowheadStyleId
                    )
                  }
                  className="w-full rounded border border-slate-800 bg-slate-950 px-1 py-0.5 text-[9.5px] text-slate-200 outline-none focus:border-cyan-500/80"
                >
                  {ARROWHEAD_STYLES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </td>
              <td
                className="px-1.5 py-1"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-center gap-1">
                  <button
                    type="button"
                    onClick={() => onSelectSourceId('local-force')}
                    className={`rounded border px-1.5 py-0.5 text-[9.5px] transition ${
                      effectiveSourceId === 'local-force'
                        ? 'border-cyan-500/80 bg-cyan-950/60 text-cyan-100'
                        : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    Table
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickExportCsv('local-force')}
                    className="flex items-center gap-0.5 rounded border border-emerald-500/50 bg-emerald-950/40 px-1.5 py-0.5 text-[9.5px] text-emerald-200 transition hover:border-emerald-400"
                    title="Export Local Force Field vector table as CSV"
                  >
                    <Download className="h-2.5 w-2.5" />
                    <span>CSV</span>
                  </button>
                </div>
              </td>
            </tr>

            {/* Row 3: Base Flow (Displacement ∞) */}
            <tr
              onClick={() => onSelectSourceId('base-flow')}
              className={`border-b border-slate-800/70 transition ${
                effectiveSourceId === 'base-flow'
                  ? 'bg-cyan-950/35'
                  : 'bg-slate-950/40 hover:bg-slate-900/55'
              }`}
            >
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-center text-[10px] text-cyan-300 tabular-nums">
                3
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 font-medium text-slate-100">
                Base Flow (Displacement ∞)
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-slate-400">
                Ortho Raymarch
              </td>
              <td className="border-r border-slate-800 px-2 py-1.5 text-center">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChangeLayers({
                      ...layers,
                      displacementVectors: !layers.displacementVectors,
                    });
                  }}
                  title="Toggle Base Flow Displacement Vectors"
                  className={`rounded p-1 transition ${
                    layers.displacementVectors
                      ? 'text-cyan-300 hover:bg-slate-800'
                      : 'text-slate-600 hover:bg-slate-800 hover:text-slate-300'
                  }`}
                >
                  {layers.displacementVectors ? (
                    <Eye className="h-3 w-3" />
                  ) : (
                    <EyeOff className="h-3 w-3" />
                  )}
                </button>
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-cyan-200 tabular-nums">
                {resolution}×{resolution} · {boundsMode === 'viewport' ? 'Viewport' : '[-4, 4]'}
              </td>
              <td className="border-r border-slate-800 px-2 py-1.5 text-[10px] text-slate-300 tabular-nums">
                {graph.universes.length} regimes
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-slate-400">
                z: +4 → −4 · max 8 crossings
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-slate-400">
                Velocity-Verlet CPU
              </td>
              <td
                className="border-r border-slate-800 px-1.5 py-1"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-1">
                  <select
                    value={arrowheadStyles.baseFlat}
                    aria-label="Base Flow Flat Arrowhead"
                    title="Base Flow (Flat ∞) arrowhead"
                    onChange={(e) =>
                      updateArrowStyle(
                        'baseFlat',
                        Number(e.target.value) as ArrowheadStyleId
                      )
                    }
                    className="w-full rounded border border-slate-800 bg-slate-950 px-1 py-0.5 text-[9.5px] text-slate-200 outline-none focus:border-cyan-500/80"
                  >
                    {ARROWHEAD_STYLES.map((s) => (
                      <option key={s.id} value={s.id}>
                        Flat: {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </td>
              <td
                className="px-1.5 py-1"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-center gap-1">
                  <button
                    type="button"
                    onClick={() => onSelectSourceId('base-flow')}
                    className={`rounded border px-1.5 py-0.5 text-[9.5px] transition ${
                      effectiveSourceId === 'base-flow'
                        ? 'border-cyan-500/80 bg-cyan-950/60 text-cyan-100'
                        : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    Table
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickExportCsv('base-flow')}
                    className="flex items-center gap-0.5 rounded border border-emerald-500/50 bg-emerald-950/40 px-1.5 py-0.5 text-[9.5px] text-emerald-200 transition hover:border-emerald-400"
                    title="Export Base Flow displacement vector table as CSV"
                  >
                    <Download className="h-2.5 w-2.5" />
                    <span>CSV</span>
                  </button>
                </div>
              </td>
            </tr>

            {/* Row 4: Combined Particle Force Field */}
            <tr
              onClick={() => onSelectSourceId('combined')}
              className={`border-b border-slate-800/70 transition ${
                effectiveSourceId === 'combined'
                  ? 'bg-cyan-950/35'
                  : 'bg-slate-900/25 hover:bg-slate-900/55'
              }`}
            >
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-center text-[10px] text-indigo-300 tabular-nums">
                4
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 font-medium text-slate-100">
                Combined Particle Force Field
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-slate-400">
                Composite 2D
              </td>
              <td className="border-r border-slate-800 px-2 py-1.5 text-center text-[9.5px] text-slate-400">
                Live
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-cyan-200 tabular-nums">
                {resolution}×{resolution} · {boundsMode === 'viewport' ? 'Viewport' : '[-4, 4]'}
              </td>
              <td className="border-r border-slate-800 px-2 py-1.5 text-[10px] text-slate-300 tabular-nums">
                {graph.wormholes.length} SDF + {matrixEquations.filter((e) => e.visible).length} Eq
              </td>
              <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-slate-400">
                Drives particle probes &amp; trails
              </td>
              <td
                className="border-r border-slate-800/70 px-1.5 py-1"
                onClick={(e) => e.stopPropagation()}
              >
                <select
                  value={particleForceSource}
                  aria-label="Particle Force Source"
                  onChange={(e) =>
                    onChangeParticleForceSource(e.target.value as ParticleForceSource)
                  }
                  className="w-full rounded border border-slate-800 bg-slate-950 px-1 py-0.5 text-[9.5px] text-cyan-200 outline-none focus:border-cyan-500/80"
                >
                  <option value="combined">Combined (SDF + Equations)</option>
                  <option value="sdf-only">SDF Generators Only</option>
                  <option value="equations-only">Matrix Equations Only</option>
                </select>
              </td>
              <td className="border-r border-slate-800 px-2 py-1.5 text-[10px] text-slate-500">
                —
              </td>
              <td
                className="px-1.5 py-1"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-center gap-1">
                  <button
                    type="button"
                    onClick={() => onSelectSourceId('combined')}
                    className={`rounded border px-1.5 py-0.5 text-[9.5px] transition ${
                      effectiveSourceId === 'combined'
                        ? 'border-cyan-500/80 bg-cyan-950/60 text-cyan-100'
                        : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    Table
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickExportCsv('combined')}
                    className="flex items-center gap-0.5 rounded border border-emerald-500/50 bg-emerald-950/40 px-1.5 py-0.5 text-[9.5px] text-emerald-200 transition hover:border-emerald-400"
                    title="Export Combined Force Field vector table as CSV"
                  >
                    <Download className="h-2.5 w-2.5" />
                    <span>CSV</span>
                  </button>
                </div>
              </td>
            </tr>

            {/* Dynamic Rows: Individual Placed 3×3 Matrix Equation Vector Fields */}
            {matrixEquations.map((eq, idx) => {
              const srcId: VectorFieldSourceId = `matrix:${eq.id}`;
              const isSelected = effectiveSourceId === srcId;
              const compiled = compiledEquations.get(eq.id);
              const hasErr = Boolean(compiled?.hasErrors);
              return (
                <tr
                  key={eq.id}
                  onClick={() => onSelectSourceId(srcId)}
                  className={`border-b border-slate-800/70 transition ${
                    isSelected
                      ? 'bg-cyan-950/35'
                      : idx % 2 === 0
                        ? 'bg-slate-950/40 hover:bg-slate-900/55'
                        : 'bg-slate-900/25 hover:bg-slate-900/55'
                  }`}
                >
                  <td className="border-r border-slate-800/70 px-2 py-1.5 text-center text-[10px] text-slate-400 tabular-nums">
                    {5 + idx}
                  </td>
                  <td className="border-r border-slate-800/70 px-2 py-1.5">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-sm border border-white/25"
                        style={{ backgroundColor: eq.color }}
                      />
                      <span className="truncate font-medium text-slate-100">
                        {eq.glyph ? `${eq.glyph} · ` : ''}
                        {eq.name}
                      </span>
                    </div>
                  </td>
                  <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-slate-400">
                    3×3 Matrix Field
                  </td>
                  <td className="border-r border-slate-800 px-2 py-1.5 text-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateEquation(eq.id, (prev) => ({
                          ...prev,
                          layers: { ...prev.layers, vectors: !prev.layers.vectors },
                        }));
                      }}
                      title="Toggle vector arrows for this matrix equation"
                      className={`rounded p-1 transition ${
                        eq.visible && eq.layers.vectors
                          ? 'text-cyan-300 hover:bg-slate-800'
                          : 'text-slate-600 hover:bg-slate-800 hover:text-slate-300'
                      }`}
                    >
                      {eq.visible && eq.layers.vectors ? (
                        <Eye className="h-3 w-3" />
                      ) : (
                        <EyeOff className="h-3 w-3" />
                      )}
                    </button>
                  </td>
                  <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-cyan-200 tabular-nums">
                    Origin ({eq.origin[0].toFixed(2)}, {eq.origin[1].toFixed(2)})
                  </td>
                  <td className="border-r border-slate-800 px-2 py-1.5 text-[10px] text-slate-300 tabular-nums">
                    Clip R: {eq.clipRadius !== null ? eq.clipRadius.toFixed(2) : '∞'}
                  </td>
                  <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px] text-slate-400 tabular-nums">
                    Warp {eq.layers.warpStrength.toFixed(2)} · Bands {eq.shading.bandSpacing.toFixed(2)}
                  </td>
                  <td className="border-r border-slate-800/70 px-2 py-1.5 text-[10px]">
                    {hasErr ? (
                      <span className="text-rose-400">Compile error</span>
                    ) : (
                      <span className="text-slate-400">{eq.algebra}</span>
                    )}
                  </td>
                  <td className="border-r border-slate-800 px-2 py-1.5 text-[10px] text-slate-500">
                    Equation stroke
                  </td>
                  <td
                    className="px-1.5 py-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-center gap-1">
                      <button
                        type="button"
                        onClick={() => onSelectSourceId(srcId)}
                        className={`rounded border px-1.5 py-0.5 text-[9.5px] transition ${
                          isSelected
                            ? 'border-cyan-500/80 bg-cyan-950/60 text-cyan-100'
                            : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        Table
                      </button>
                      <button
                        type="button"
                        disabled={hasErr}
                        onClick={() => handleQuickExportCsv(srcId)}
                        className="flex items-center gap-0.5 rounded border border-emerald-500/50 bg-emerald-950/40 px-1.5 py-0.5 text-[9.5px] text-emerald-200 transition hover:border-emerald-400 disabled:opacity-40"
                        title="Export Matrix Equation vector field table as CSV"
                      >
                        <Download className="h-2.5 w-2.5" />
                        <span>CSV</span>
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Lower Section: Interactive Vector Values Table Inspector & Exporter */}
      <div className="flex min-h-0 flex-1 flex-col bg-slate-950/60">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/75 px-3 py-1.5">
          <div className="flex flex-wrap items-center gap-2 text-[10.5px]">
            <Table2 className="h-3.5 w-3.5 text-emerald-400" />
            <span className="font-semibold text-slate-100">{sampledTable.title}</span>
            <span className="text-slate-500" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
              {sampledTable.rows.length} vectors
              {sampledTable.rows.length > PREVIEW_ROW_LIMIT
                ? ` (previewing first ${PREVIEW_ROW_LIMIT})`
                : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
            {effectiveSourceId === 'painted' ? (
              <label className="flex cursor-pointer items-center gap-1.5 rounded border border-slate-800 bg-slate-950 px-2 py-0.5 text-slate-300">
                <input
                  type="checkbox"
                  checked={paintedOnly}
                  onChange={(e) => setPaintedOnly(e.target.checked)}
                  className="accent-cyan-400"
                />
                <span>Painted cells only</span>
              </label>
            ) : (
              <>
                <select
                  value={boundsMode}
                  aria-label="Vector Export Bounds"
                  onChange={(e) =>
                    setBoundsMode(e.target.value as VectorFieldBoundsMode)
                  }
                  className="rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-200 outline-none focus:border-cyan-500/80"
                >
                  <option value="calc-bounds">Calc Bounds [-4, 4]</option>
                  <option value="viewport">Current Viewport</option>
                </select>
                <select
                  value={resolution}
                  aria-label="Vector Export Grid Resolution"
                  onChange={(e) => setResolution(Number(e.target.value))}
                  className="rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 text-[10px] text-cyan-200 outline-none focus:border-cyan-500/80"
                >
                  {RESOLUTION_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n}×{n} ({n * n} pts)
                    </option>
                  ))}
                </select>
              </>
            )}

            <button
              type="button"
              onClick={handleCopyTsv}
              disabled={sampledTable.rows.length === 0}
              className="flex items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-200 transition hover:border-cyan-400/70 hover:text-cyan-100 disabled:opacity-40"
              title="Copy full vector table as tab-separated values for Excel or Google Sheets"
            >
              {copiedTsv ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" />
                  <span className="text-emerald-300">Copied TSV</span>
                </>
              ) : (
                <>
                  <ClipboardCopy className="h-3 w-3" />
                  <span>Copy TSV</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                triggerCsvFileDownload(
                  vectorFieldTableToCsv(sampledTable),
                  sampledTable.slug
                )
              }
              disabled={sampledTable.rows.length === 0}
              className="flex items-center gap-1 whitespace-nowrap rounded border border-emerald-500/60 bg-emerald-950/45 px-2 py-0.5 text-[10px] font-medium text-emerald-200 transition hover:border-emerald-400 disabled:opacity-40"
              title="Download full vector table as CSV"
            >
              <Download className="h-3 w-3" />
              <span>Export CSV ({sampledTable.rows.length})</span>
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          {sampledTable.rows.length === 0 ? (
            <div className="flex h-full min-h-[110px] flex-col items-center justify-center gap-1.5 p-4 text-center font-mono text-[11px] text-slate-400">
              <span>
                {effectiveSourceId === 'painted' && paintedOnly
                  ? 'No painted vector cells yet. Use the Brush Field tool or uncheck "Painted cells only" to export the full 20×20 grid.'
                  : 'No vector samples available for this field.'}
              </span>
            </div>
          ) : (
            <table className="w-max min-w-full border-collapse text-left font-mono text-[10px]">
              <thead className="sticky top-0 z-10 bg-slate-950">
                <tr className="border-b border-slate-800/90 text-[8.5px] uppercase tracking-wider">
                  <th
                    colSpan={locationCols.length}
                    className="border-r border-slate-800 bg-cyan-950/35 px-2 py-1 text-center text-cyan-300"
                  >
                    Location Keys
                  </th>
                  <th
                    colSpan={vectorCols.length}
                    className="border-r border-slate-800 bg-emerald-950/35 px-2 py-1 text-center text-emerald-300"
                  >
                    Vector Components
                  </th>
                  {metaCols.length > 0 && (
                    <th
                      colSpan={metaCols.length}
                      className="bg-slate-900/90 px-2 py-1 text-center text-slate-400"
                    >
                      Field Data
                    </th>
                  )}
                </tr>
                <tr className="border-b border-slate-800 bg-slate-900/80 text-[9px] font-semibold text-slate-400">
                  {sampledTable.columns.map((col, cIdx) => {
                    const isGroupEnd =
                      cIdx === locationCols.length - 1 ||
                      cIdx === locationCols.length + vectorCols.length - 1;
                    return (
                      <th
                        key={String(col.key)}
                        className={`px-2 py-1 text-right whitespace-nowrap ${
                          isGroupEnd
                            ? 'border-r border-slate-800'
                            : 'border-r border-slate-800/60'
                        } ${
                          col.group === 'location'
                            ? 'text-cyan-300'
                            : col.group === 'vector'
                              ? 'text-emerald-300'
                              : 'text-slate-400'
                        }`}
                      >
                        {col.header}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row, rIdx) => (
                  <tr
                    key={`${row.ix}-${row.iy}-${rIdx}`}
                    className={`border-b border-slate-800/60 tabular-nums ${
                      rIdx % 2 === 0 ? 'bg-slate-950/40' : 'bg-slate-900/20'
                    }`}
                  >
                    {sampledTable.columns.map((col, cIdx) => {
                      const raw = row[col.key];
                      const formatted =
                        raw === undefined || raw === null
                          ? '—'
                          : typeof raw === 'number'
                            ? col.decimals !== undefined
                              ? raw.toFixed(col.decimals)
                              : String(raw)
                            : typeof raw === 'boolean'
                              ? raw
                                ? 'true'
                                : 'false'
                              : String(raw);
                      const isGroupEnd =
                        cIdx === locationCols.length - 1 ||
                        cIdx === locationCols.length + vectorCols.length - 1;
                      return (
                        <td
                          key={String(col.key)}
                          className={`px-2 py-1 text-right whitespace-nowrap ${
                            isGroupEnd
                              ? 'border-r border-slate-800'
                              : 'border-r border-slate-800/50'
                          } ${
                            col.group === 'location'
                              ? 'text-cyan-100/90'
                              : col.group === 'vector'
                                ? 'text-emerald-200'
                                : 'text-slate-300'
                          }`}
                        >
                          {formatted}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
