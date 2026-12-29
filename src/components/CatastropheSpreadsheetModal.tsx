import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  Library,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Table2,
  Trash2,
  Waves,
  X,
} from 'lucide-react';
import {
  WORMHOLE_SHAPES,
} from '../utils/wormholeSdf';
import { PolyhedronShapePicker } from './polyhedra/PolyhedronShapePicker';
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
import {
  EQUATION_COLOR_PALETTE,
  IDENTITY_MATRIX_EXPRS,
  VIEW_PROJECTION_PRESETS,
  cloneMatrix3x3Exprs,
  eigenvaluesMat3,
  evalCompiledMatrix3x3Numeric,
  formatEigenvaluesMat3,
  parameterValuesMap,
  type CompiledMatrix3x3,
  type EquationBandMode,
  type EvaluatedViewProjection,
  type MathParameterDef,
  type Matrix3x3Exprs,
  type MatrixEquationPresetId,
  type ParticleForceSource,
  type PlacedMatrixEquation,
  type ViewProjectionPresetId,
  type ViewProjectionState,
} from '../utils/catastropheEquations';
import {
  DEFAULT_OPERATOR_GLYPH,
  formatLeadingOpsCsvColumns,
  formatLeadingOpsSummary,
  type UnionLeadingOperator,
} from '../utils/mathGraphCore/leadingOperators';
import { resolveUnionEndColor } from '../utils/mathGraphCore/branchGradient';
import type { CatastropheArrowheadConfig } from '../utils/catastropheArrowheads';
import {
  METRIC_PRESETS,
  type CatastropheMetricState,
  type MetricPresetId,
} from '../utils/catastropheMetric';
import type { CatastropheParticle } from '../utils/catastropheParticles';
import type {
  BrushFalloffProfile,
  SolverPace,
  SolverSeedMode,
  TargetVectorGrid,
} from '../utils/catastropheSolver';
import type { PresetObjectTypeId } from '../utils/catastrophePresetLibrary';
import type { CompiledGraphExpr, GraphExpression } from '../utils/mathGraphCore/graphCore';
import {
  formatGraphExpressionAssumedType,
  formatMatrix3x3NestedString,
  parseMatrix3x3NestedString,
  rowsToDelimitedText,
  triggerCsvFileDownload,
  type VectorFieldSourceId,
} from '../utils/catastropheSpreadsheet';
import type { CatastropheLayersState } from './CatastrophePanel';
import { CatastropheVectorFieldSheet } from './CatastropheVectorFieldSheet';
import { isGridEventTarget } from '../../packages/grid-core/index.js';
import {
  GeneratorsSharedGrid,
  GraphsSharedGrid,
  MatricesSharedGrid,
  ParametersSharedGrid,
  ParticlesSharedGrid,
  RegimesSharedGrid,
} from './sharedGrid/CatastropheSharedGrids';

export type DataGridTabId =
  | 'generators'
  | 'graphs'
  | 'matrices'
  | 'vector-fields'
  | 'parameters'
  | 'particles'
  | 'regimes';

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

  // Graph Expressions
  graphExpressions: readonly GraphExpression[];
  compiledGraphExpressions: ReadonlyMap<string, CompiledGraphExpr>;
  selectedGraphExpressionId: string | null;
  onSelectGraphExpression: (id: string | null) => void;
  onAddGraphExpression: () => void;
  onDuplicateGraphExpression: (id: string) => void;
  onUpdateGraphExpression: (id: string, patch: Partial<GraphExpression>) => void;
  onDeleteGraphExpression: (id: string) => void;
  onOpenPresetLibrary: (tab: PresetObjectTypeId) => void;

  // Matrix Equations & View Projection
  viewProjection: ViewProjectionState;
  evaluatedViewProjection: EvaluatedViewProjection;
  onChangeViewProjection: (next: ViewProjectionState) => void;
  onSelectViewProjectionPreset: (preset: Exclude<ViewProjectionPresetId, 'custom'>) => void;
  matrixEquations: readonly PlacedMatrixEquation[];
  compiledEquations: ReadonlyMap<string, CompiledMatrix3x3>;
  selectedEquationId: string | null;
  onSelectEquation: (id: string | null) => void;
  onAddEquation: (presetId?: MatrixEquationPresetId) => void;
  onDuplicateEquation: (id: string) => void;
  onUpdateEquation: (
    id: string,
    updater: (eq: PlacedMatrixEquation) => PlacedMatrixEquation
  ) => void;
  onDeleteEquation: (id: string) => void;

  // Shared Math Parameters
  mathParameters: readonly MathParameterDef[];
  onChangeMathParameter: (name: string, patch: Partial<MathParameterDef>) => void;

  // Vector Fields & Layers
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

  // Particles
  getParticlesSnapshot: () => readonly CatastropheParticle[];
  particleCount: number;
  particlesRunning: boolean;
  onToggleParticlesRunning: () => void;
  particleSpeed: number;
  onChangeParticleSpeed: (speed: number) => void;
  particleDamping: number;
  onChangeParticleDamping: (damping: number) => void;
  particleForceSource: ParticleForceSource;
  onChangeParticleForceSource: (source: ParticleForceSource) => void;
  onSpawnWavefront: () => void;
  onClearParticles: () => void;

  // Manifold / Metric State
  metricState: CatastropheMetricState;
  onChangeMetricState: (next: CatastropheMetricState) => void;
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

interface GridMatrixStringCellProps {
  matrix: Matrix3x3Exprs;
  hasCompileError?: boolean;
  ariaLabel: string;
  onCommit: (next: Matrix3x3Exprs) => void;
}

const GridMatrixStringCell: React.FC<GridMatrixStringCellProps> = ({
  matrix,
  hasCompileError = false,
  ariaLabel,
  onCommit,
}) => {
  const formatted = useMemo(() => formatMatrix3x3NestedString(matrix), [matrix]);
  const [draft, setDraft] = useState<string>(formatted);
  const [focused, setFocused] = useState<boolean>(false);
  const [parseError, setParseError] = useState<string | null>(null);

  useEffect(() => {
    if (!focused) {
      setDraft(formatted);
      setParseError(null);
    }
  }, [formatted, focused]);

  const tryCommit = (raw: string, revertIfInvalid: boolean) => {
    const parsed = parseMatrix3x3NestedString(raw);
    if (parsed.matrix) {
      setParseError(null);
      onCommit(parsed.matrix);
      if (revertIfInvalid) {
        setDraft(formatMatrix3x3NestedString(parsed.matrix));
      }
      return;
    }
    setParseError(parsed.error);
    if (revertIfInvalid) {
      setDraft(formatted);
      setParseError(null);
    }
  };

  const showError = Boolean(parseError || hasCompileError);

  return (
    <div className="flex items-center gap-1">
      <input
        type="text"
        spellCheck={false}
        aria-label={ariaLabel}
        value={draft}
        title={parseError ?? 'Nested 3×3 matrix string: [[a, b, c], [d, e, f], [g, h, i]]'}
        onFocus={() => setFocused(true)}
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
            setParseError(null);
            e.currentTarget.blur();
          }
        }}
        className={`w-full min-w-[20rem] rounded border px-1.5 py-0.5 font-mono text-[10.5px] outline-none transition ${
          showError
            ? 'border-rose-500/80 bg-rose-950/35 text-rose-100'
            : 'border-transparent bg-transparent text-slate-100 hover:border-slate-700/80 hover:bg-slate-900/70 focus:border-cyan-500/80 focus:bg-slate-950'
        }`}
      />
      {showError && (
        <span title={parseError ?? 'Matrix expression error'}>
          <AlertTriangle className="h-3 w-3 shrink-0 text-rose-400" />
        </span>
      )}
    </div>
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
  graphExpressions,
  compiledGraphExpressions,
  selectedGraphExpressionId,
  onSelectGraphExpression,
  onAddGraphExpression,
  onDuplicateGraphExpression,
  onUpdateGraphExpression,
  onDeleteGraphExpression,
  onOpenPresetLibrary,
  viewProjection,
  evaluatedViewProjection,
  onChangeViewProjection,
  onSelectViewProjectionPreset,
  matrixEquations,
  compiledEquations,
  selectedEquationId,
  onSelectEquation,
  onAddEquation,
  onDuplicateEquation,
  onUpdateEquation,
  onDeleteEquation,
  mathParameters,
  onChangeMathParameter,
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
  getParticlesSnapshot,
  particleCount,
  particlesRunning,
  onToggleParticlesRunning,
  particleSpeed,
  onChangeParticleSpeed,
  particleDamping,
  onChangeParticleDamping,
  particleForceSource,
  onChangeParticleForceSource,
  onSpawnWavefront,
  onClearParticles,
  metricState,
  onChangeMetricState,
}) => {
  const [expanded, setExpanded] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<DataGridTabId>('generators');
  const [showControlSpace, setShowControlSpace] = useState<boolean>(true);
  const [useSharedGrid, setUseSharedGrid] = useState<boolean>(true);
  const [selectedVectorSourceId, setSelectedVectorSourceId] =
    useState<VectorFieldSourceId>('painted');
  const [particleSnapshotTick, setParticleSnapshotTick] = useState<number>(0);

  const paramValues = useMemo(
    () => parameterValuesMap(mathParameters),
    [mathParameters]
  );

  // Escape closes modal on Stage 3 (after grid-core popover & inline edit stages)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const el = document.activeElement as HTMLElement | null;
      if (
        el &&
        (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA')
      ) {
        return;
      }
      if (isGridEventTarget(e) && document.querySelector('[data-grid-core-popover]')) {
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Periodically refresh particle rows only while viewing the Particles tab
  useEffect(() => {
    if (!open || activeTab !== 'particles') return;
    setParticleSnapshotTick((t) => t + 1);
    if (!particlesRunning) return;
    const id = window.setInterval(() => {
      setParticleSnapshotTick((t) => t + 1);
    }, 450);
    return () => window.clearInterval(id);
  }, [open, activeTab, particlesRunning, particleCount]);

  const particleRows = useMemo(() => {
    if (!open || activeTab !== 'particles') return [];
    void particleSnapshotTick;
    return getParticlesSnapshot().slice();
  }, [open, activeTab, particleSnapshotTick, getParticlesSnapshot]);

  const viewProjEigenLabel = useMemo(() => {
    if (evaluatedViewProjection.hasErrors) return '—';
    return formatEigenvaluesMat3(eigenvaluesMat3(evaluatedViewProjection.rawMat));
  }, [evaluatedViewProjection.hasErrors, evaluatedViewProjection.rawMat]);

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

  const updateGeneratorPosition = (
    id: string,
    nextX: number,
    nextY: number,
    nextZ?: number
  ) => {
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

  const handleCycleGraphColor = (expr: GraphExpression) => {
    const idx = EQUATION_COLOR_PALETTE.indexOf(expr.color);
    const nextColor =
      EQUATION_COLOR_PALETTE[
        (idx + 1 + EQUATION_COLOR_PALETTE.length) % EQUATION_COLOR_PALETTE.length
      ];
    onUpdateGraphExpression(expr.id, { color: nextColor });
  };

  const handleCycleEquationColor = (eq: PlacedMatrixEquation) => {
    const idx = EQUATION_COLOR_PALETTE.indexOf(eq.color);
    const nextColor =
      EQUATION_COLOR_PALETTE[
        (idx + 1 + EQUATION_COLOR_PALETTE.length) % EQUATION_COLOR_PALETTE.length
      ];
    onUpdateEquation(eq.id, (prev) => ({ ...prev, color: nextColor }));
  };

  const xColTitle = `${axisDomains.x.label.trim() || 'X'}${
    axisDomains.x.unit.trim() ? ` (${axisDomains.x.unit.trim()})` : ''
  }`;
  const yColTitle = `${axisDomains.y.label.trim() || 'Y'}${
    axisDomains.y.unit.trim() ? ` (${axisDomains.y.unit.trim()})` : ''
  }`;

  const exportGeneratorsCsv = () => {
    const headers = [
      'id',
      'name',
      'field_type',
      'sdf_shape',
      'screen_x',
      'screen_y',
      `adj_x (${xColTitle})`,
      `adj_y (${yColTitle})`,
      'sim_x',
      'sim_y',
      'sim_z',
      'strength',
      'radius',
      'scale_x',
      'scale_y',
      'scale_z',
      'roll_deg',
      'yaw_deg',
      'pitch_deg',
      'target_regime',
    ];
    const rows = graph.wormholes.map((gen) => {
      const [simX, simY, simZ] = gen.mouthA.position;
      const [screenX, screenY] = simToScreen(simX, simY, viewport);
      const adjX = simToReal(simX, DEFAULT_CALIBRATION_SPAN, axisDomains.x);
      const adjY = simToReal(simY, DEFAULT_CALIBRATION_SPAN, axisDomains.y);
      const [yawDeg, pitchDeg, rollDeg] = eulerDegFromQuaternion(gen.mouthA.quaternion);
      const fieldMeta =
        MOUTH_FIELD_TYPES.find((f) => f.id === (gen.fieldType ?? 0)) ??
        MOUTH_FIELD_TYPES[0];
      const shapeMeta = WORMHOLE_SHAPES[gen.shape] ?? { label: `poly ${gen.shape}`, category: 'Polyhedra' };
      return [
        gen.id,
        gen.name,
        fieldMeta.shortLabel,
        shapeMeta?.label ?? String(gen.shape),
        screenX.toFixed(1),
        screenY.toFixed(1),
        adjX.toFixed(axisDomains.x.decimals),
        adjY.toFixed(axisDomains.y.decimals),
        simX.toFixed(4),
        simY.toFixed(4),
        simZ.toFixed(4),
        gen.gravityRatio.toFixed(3),
        gen.radius.toFixed(3),
        gen.scale[0].toFixed(3),
        gen.scale[1].toFixed(3),
        gen.scale[2].toFixed(3),
        Math.round(rollDeg),
        Math.round(yawDeg),
        Math.round(pitchDeg),
        gen.mouthB.universeId,
      ];
    });
    triggerCsvFileDownload(
      rowsToDelimitedText(headers, rows, ','),
      'catastrophe-fold-generators'
    );
  };

  const exportGraphsCsv = () => {
    const headers = [
      'id',
      'equation',
      'leading_ops',
      'op_var',
      'op_from',
      'op_to',
      'op_step',
      'op_end_color',
      'assumed_type',
      'visible',
      'color',
      'origin_x',
      'origin_y',
      `adj_origin_x (${xColTitle})`,
      `adj_origin_y (${yColTitle})`,
      't_min',
      't_max',
      'steps',
      'show_key_points',
      'symbols',
    ];
    const rows = graphExpressions.map((expr) => {
      const compiled = compiledGraphExpressions.get(expr.id);
      const ox = expr.origin?.[0] ?? 0;
      const oy = expr.origin?.[1] ?? 0;
      const opCsv = formatLeadingOpsCsvColumns(expr.leadingOps);
      return [
        expr.id,
        expr.source,
        opCsv.leading_ops,
        opCsv.op_var,
        opCsv.op_from,
        opCsv.op_to,
        opCsv.op_step,
        opCsv.op_end_color,
        formatGraphExpressionAssumedType(compiled, expr.source),
        expr.visible ? 'true' : 'false',
        expr.color,
        ox.toFixed(4),
        oy.toFixed(4),
        simToReal(ox, DEFAULT_CALIBRATION_SPAN, axisDomains.x).toFixed(axisDomains.x.decimals),
        simToReal(oy, DEFAULT_CALIBRATION_SPAN, axisDomains.y).toFixed(axisDomains.y.decimals),
        expr.tMin ?? '',
        expr.tMax ?? '',
        expr.steps ?? 'auto',
        expr.showKeyPoints === false ? 'false' : 'true',
        compiled?.symbols.join(' ') ?? '',
      ];
    });
    triggerCsvFileDownload(
      rowsToDelimitedText(headers, rows, ','),
      'catastrophe-graph-expressions'
    );
  };

  const exportMatricesCsv = () => {
    const headers = [
      'id',
      'glyph',
      'matrix',
      'name',
      'visible',
      'color',
      'origin_x',
      'origin_y',
      `adj_origin_x (${xColTitle})`,
      `adj_origin_y (${yColTitle})`,
      'clip_radius',
      'algebra',
      'layer_bands',
      'layer_vectors',
      'layer_grid',
      'layer_folds',
      'layer_zeros',
      'warp_strength',
      'shading_opacity',
      'band_spacing',
      'band_mode',
      'band_contrast',
      'eigenvalues_origin',
    ];
    const rows = matrixEquations.map((eq) => {
      const compiled = compiledEquations.get(eq.id);
      const eig =
        compiled && !compiled.hasErrors
          ? formatEigenvaluesMat3(
              eigenvaluesMat3(evalCompiledMatrix3x3Numeric(compiled, paramValues, 0, 0))
            )
          : '';
      return [
        eq.id,
        eq.glyph ?? '',
        formatMatrix3x3NestedString(eq.matrix),
        eq.name,
        eq.visible ? 'true' : 'false',
        eq.color,
        eq.origin[0].toFixed(4),
        eq.origin[1].toFixed(4),
        simToReal(eq.origin[0], DEFAULT_CALIBRATION_SPAN, axisDomains.x).toFixed(
          axisDomains.x.decimals
        ),
        simToReal(eq.origin[1], DEFAULT_CALIBRATION_SPAN, axisDomains.y).toFixed(
          axisDomains.y.decimals
        ),
        eq.clipRadius !== null ? eq.clipRadius.toFixed(3) : 'inf',
        eq.algebra,
        eq.layers.bands,
        eq.layers.vectors,
        eq.layers.warpedGrid,
        eq.layers.folds,
        eq.layers.zeroCurves,
        eq.layers.warpStrength.toFixed(3),
        eq.shading.opacity.toFixed(3),
        eq.shading.bandSpacing.toFixed(3),
        eq.shading.bandMode,
        eq.shading.bandContrast.toFixed(3),
        eig,
      ];
    });
    triggerCsvFileDownload(
      rowsToDelimitedText(headers, rows, ','),
      'catastrophe-matrix-equations'
    );
  };

  const exportParametersCsv = () => {
    const headers = ['name', 'value', 'min', 'max', 'step', 'animated', 'speed'];
    const rows = mathParameters.map((p) => [
      p.name,
      p.value.toFixed(4),
      p.min.toFixed(4),
      p.max.toFixed(4),
      p.step.toFixed(4),
      p.animated ? 'true' : 'false',
      p.speed.toFixed(3),
    ]);
    triggerCsvFileDownload(
      rowsToDelimitedText(headers, rows, ','),
      'catastrophe-parameters'
    );
  };

  const exportParticlesCsv = () => {
    const list = getParticlesSnapshot();
    const headers = [
      'id',
      'sim_x',
      'sim_y',
      `adj_x (${xColTitle})`,
      `adj_y (${yColTitle})`,
      'vx',
      'vy',
      'speed',
      'regime',
      'crossings',
      'age_sec',
      'trail_points',
    ];
    const rows = list.map((p) => [
      p.id,
      p.x.toFixed(5),
      p.y.toFixed(5),
      simToReal(p.x, DEFAULT_CALIBRATION_SPAN, axisDomains.x).toFixed(axisDomains.x.decimals),
      simToReal(p.y, DEFAULT_CALIBRATION_SPAN, axisDomains.y).toFixed(axisDomains.y.decimals),
      p.vx.toFixed(5),
      p.vy.toFixed(5),
      Math.hypot(p.vx, p.vy).toFixed(5),
      graph.universes[p.universeIdx]?.id ?? `R${p.universeIdx}`,
      p.crossings,
      p.age.toFixed(3),
      p.trail.length,
    ]);
    triggerCsvFileDownload(
      rowsToDelimitedText(headers, rows, ','),
      'catastrophe-particles'
    );
  };

  const exportRegimesCsv = () => {
    const headers = [
      'id',
      'name',
      'sky_mode',
      'connected_generators',
      'grid_vertical_color',
      'grid_horizontal_color',
    ];
    const rows = graph.universes.map((u) => {
      const count = graph.wormholes.filter(
        (w) => w.mouthA.universeId === u.id || w.mouthB.universeId === u.id
      ).length;
      return [
        u.id,
        u.name,
        u.skyMode,
        count,
        u.gridVerticalColor,
        u.gridHorizontalColor,
      ];
    });
    triggerCsvFileDownload(
      rowsToDelimitedText(headers, rows, ','),
      'catastrophe-regimes'
    );
  };

  const vectorFieldCount = 4 + matrixEquations.length;

  const tabs: readonly { id: DataGridTabId; label: string; count: number }[] = [
    { id: 'generators', label: 'Generators', count: graph.wormholes.length },
    { id: 'graphs', label: 'Graphs', count: graphExpressions.length },
    { id: 'matrices', label: 'Matrices', count: matrixEquations.length },
    { id: 'vector-fields', label: 'Vector Fields', count: vectorFieldCount },
    { id: 'parameters', label: 'Parameters', count: mathParameters.length },
    { id: 'particles', label: 'Particles', count: particleCount },
    { id: 'regimes', label: 'Regimes', count: graph.universes.length },
  ];

  return (
    <section
      aria-label="Catastrophe Lab Spreadsheet Data Grid"
      className={`fixed z-30 flex flex-col overflow-hidden rounded-lg border border-slate-700/90 bg-[var(--theme-panel)]/96 text-slate-100 shadow-2xl backdrop-blur-md transition-all duration-150 ${
        expanded
          ? 'inset-4'
          : 'bottom-4 left-4 right-4 h-[58vh] min-h-[360px] max-h-[calc(100vh-5rem)]'
      }`}
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/90 px-3 py-2">
        <div className="flex items-center gap-2.5">
          <Table2 className="h-3.5 w-3.5 text-cyan-400" />
          <span className="text-[11px] font-semibold tracking-wide text-slate-100 whitespace-nowrap">
            Catastrophe Lab Data Grid
          </span>
          <span className="hidden text-slate-600 sm:inline" aria-hidden="true">
            ·
          </span>
          <span className="hidden font-mono text-[9.5px] text-slate-400 tabular-nums sm:inline">
            Viewport {Math.round(viewport.width)}×{Math.round(viewport.height)} px
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Contextual Add / Export Actions for Active Tab */}
          {activeTab === 'generators' && (
            <>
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
              <button
                type="button"
                onClick={exportGeneratorsCsv}
                disabled={graph.wormholes.length === 0}
                className="flex items-center gap-1 whitespace-nowrap rounded border border-emerald-500/50 bg-emerald-950/35 px-2 py-1 text-[10px] font-medium text-emerald-200 transition hover:border-emerald-400 disabled:opacity-40"
              >
                <Download className="h-3 w-3" />
                <span>CSV</span>
              </button>
            </>
          )}

          {activeTab === 'graphs' && (
            <>
              <button
                type="button"
                onClick={onAddGraphExpression}
                className="flex items-center gap-1 whitespace-nowrap rounded border border-cyan-500/60 bg-cyan-950/45 px-2 py-1 text-[10px] font-medium text-cyan-100 transition hover:border-cyan-400"
              >
                <Plus className="h-3 w-3" />
                <span>Add Expression</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenPresetLibrary('graph-expressions')}
                className="flex items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 transition hover:border-cyan-400/70 hover:text-cyan-100"
              >
                <Library className="h-3 w-3 text-cyan-300" />
                <span>Presets</span>
              </button>
              <button
                type="button"
                onClick={exportGraphsCsv}
                disabled={graphExpressions.length === 0}
                className="flex items-center gap-1 whitespace-nowrap rounded border border-emerald-500/50 bg-emerald-950/35 px-2 py-1 text-[10px] font-medium text-emerald-200 transition hover:border-emerald-400 disabled:opacity-40"
              >
                <Download className="h-3 w-3" />
                <span>CSV</span>
              </button>
            </>
          )}

          {activeTab === 'matrices' && (
            <>
              <button
                type="button"
                onClick={() => onAddEquation()}
                className="flex items-center gap-1 whitespace-nowrap rounded border border-cyan-500/60 bg-cyan-950/45 px-2 py-1 text-[10px] font-medium text-cyan-100 transition hover:border-cyan-400"
              >
                <Plus className="h-3 w-3" />
                <span>Add Matrix</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenPresetLibrary('matrix-equations')}
                className="flex items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 transition hover:border-cyan-400/70 hover:text-cyan-100"
              >
                <Library className="h-3 w-3 text-cyan-300" />
                <span>Presets</span>
              </button>
              <button
                type="button"
                onClick={exportMatricesCsv}
                disabled={matrixEquations.length === 0}
                className="flex items-center gap-1 whitespace-nowrap rounded border border-emerald-500/50 bg-emerald-950/35 px-2 py-1 text-[10px] font-medium text-emerald-200 transition hover:border-emerald-400 disabled:opacity-40"
              >
                <Download className="h-3 w-3" />
                <span>CSV</span>
              </button>
            </>
          )}

          {activeTab === 'parameters' && (
            <button
              type="button"
              onClick={exportParametersCsv}
              disabled={mathParameters.length === 0}
              className="flex items-center gap-1 whitespace-nowrap rounded border border-emerald-500/50 bg-emerald-950/35 px-2 py-1 text-[10px] font-medium text-emerald-200 transition hover:border-emerald-400 disabled:opacity-40"
            >
              <Download className="h-3 w-3" />
              <span>CSV</span>
            </button>
          )}

          {activeTab === 'particles' && (
            <>
              <button
                type="button"
                onClick={onSpawnWavefront}
                className="flex items-center gap-1 whitespace-nowrap rounded border border-cyan-500/60 bg-cyan-950/45 px-2 py-1 text-[10px] font-medium text-cyan-100 transition hover:border-cyan-400"
              >
                <Waves className="h-3 w-3" />
                <span>Wavefront</span>
              </button>
              <button
                type="button"
                onClick={() => setParticleSnapshotTick((t) => t + 1)}
                className="flex items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-medium text-slate-200 transition hover:border-cyan-400/70"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={exportParticlesCsv}
                disabled={particleCount === 0}
                className="flex items-center gap-1 whitespace-nowrap rounded border border-emerald-500/50 bg-emerald-950/35 px-2 py-1 text-[10px] font-medium text-emerald-200 transition hover:border-emerald-400 disabled:opacity-40"
              >
                <Download className="h-3 w-3" />
                <span>CSV</span>
              </button>
            </>
          )}

          {activeTab === 'regimes' && (
            <button
              type="button"
              onClick={exportRegimesCsv}
              disabled={graph.universes.length === 0}
              className="flex items-center gap-1 whitespace-nowrap rounded border border-emerald-500/50 bg-emerald-950/35 px-2 py-1 text-[10px] font-medium text-emerald-200 transition hover:border-emerald-400 disabled:opacity-40"
            >
              <Download className="h-3 w-3" />
              <span>CSV</span>
            </button>
          )}

          <div className="mx-0.5 h-4 w-px bg-slate-800" />

          <button
            type="button"
            onClick={() => setUseSharedGrid((v) => !v)}
            className={`flex items-center gap-1 whitespace-nowrap rounded border px-2 py-1 text-[10px] font-medium transition ${
              useSharedGrid
                ? 'border-cyan-500/60 bg-cyan-950/40 text-cyan-200'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
            title="Switch between grid-core shared engine and legacy table"
          >
            <span>{useSharedGrid ? 'grid-core' : 'Legacy Table'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowControlSpace((v) => !v)}
            className={`flex items-center gap-1 whitespace-nowrap rounded border px-2 py-1 text-[10px] font-medium transition ${
              showControlSpace
                ? 'border-cyan-500/60 bg-cyan-950/40 text-cyan-200'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
            title="Show or hide Control Space axis calibration and viewport strip"
          >
            {showControlSpace ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
            <span>Control Space</span>
          </button>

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
            {expanded ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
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

      {/* Object Type Sheet Tabs */}
      <div
        role="tablist"
        aria-label="Data Grid Object Sheets"
        className="flex items-center gap-1 overflow-x-auto border-b border-slate-800 bg-slate-950/75 px-3 py-1.5"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded px-2.5 py-1 text-[10.5px] font-medium transition ${
                isActive
                  ? 'bg-cyan-950/70 text-cyan-100 ring-1 ring-cyan-500/60'
                  : 'text-slate-400 hover:bg-slate-900/80 hover:text-slate-200'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`font-mono text-[9.5px] tabular-nums ${
                  isActive ? 'text-cyan-300' : 'text-slate-500'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Collapsible Control Space Strip */}
      {showControlSpace && (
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
      )}

      {/* Active Sheet Viewport */}
      <div className="min-h-0 flex-1 overflow-auto">
        {/* ================================================================= */}
        {/* TAB 1: FOLD GENERATORS                                            */}
        {/* ================================================================= */}
        {activeTab === 'generators' &&
          (graph.wormholes.length === 0 ? (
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
          ) : useSharedGrid ? (
            <GeneratorsSharedGrid
              graph={graph}
              axisDomains={axisDomains}
              viewport={viewport}
              xColTitle={xColTitle}
              yColTitle={yColTitle}
              onSelectGenerator={onSelectGenerator}
              onUpdateGenerator={updateGenerator}
              onUpdateGeneratorPosition={updateGeneratorPosition}
              onDuplicateGenerator={handleDuplicateRow}
              onDeleteGenerator={handleDeleteRow}
            />
          ) : (
            <table className="w-max min-w-full border-collapse text-left font-mono text-[10.5px]">
              <thead className="sticky top-0 z-10 bg-slate-950">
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

                <tr className="border-b border-slate-800 bg-slate-900/80 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="w-8 border-r border-slate-800/70 px-2 py-1.5 text-center">#</th>
                  <th className="min-w-[9.5rem] border-r border-slate-800/70 px-2 py-1.5">Name</th>
                  <th className="min-w-[7rem] border-r border-slate-800/70 px-2 py-1.5">
                    Field Type
                  </th>
                  <th className="min-w-[6.75rem] border-r border-slate-800 px-2 py-1.5">
                    SDF Shape
                  </th>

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
                  const [yawDeg, pitchDeg, rollDeg] = eulerDegFromQuaternion(
                    gen.mouthA.quaternion
                  );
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
                      <td className="border-r border-slate-800 px-1 py-1">
                        <PolyhedronShapePicker
                          value={gen.shape}
                          onChange={(shape) =>
                            updateGenerator(gen.id, (g) => ({
                              ...g,
                              shape,
                            }))
                          }
                          selectClassName="w-full rounded border border-transparent bg-slate-950/70 px-1 py-0.5 text-[10px] text-slate-200 outline-none transition hover:border-slate-700 focus:border-cyan-500/80"
                        />
                      </td>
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
          ))}

        {/* ================================================================= */}
        {/* TAB 2: GRAPH EXPRESSIONS (Equation leftmost!)                     */}
        {/* ================================================================= */}
        {activeTab === 'graphs' &&
          (graphExpressions.length === 0 ? (
            <div className="flex h-full min-h-[150px] flex-col items-center justify-center gap-2.5 p-6 text-center">
              <p className="font-mono text-xs text-slate-400">
                No graph expressions defined yet. Add an explicit, implicit, parametric, polar, or
                piecewise equation.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onAddGraphExpression}
                  className="flex items-center gap-1 rounded border border-cyan-500/60 bg-cyan-950/45 px-2.5 py-1 text-[11px] font-medium text-cyan-100 transition hover:border-cyan-400"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Graph Expression</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenPresetLibrary('graph-expressions')}
                  className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-cyan-400/70"
                >
                  <Library className="h-3.5 w-3.5 text-cyan-300" />
                  <span>Browse Presets</span>
                </button>
              </div>
            </div>
          ) : useSharedGrid ? (
            <GraphsSharedGrid
              graphExpressions={graphExpressions}
              compiledGraphExpressions={compiledGraphExpressions}
              axisDomains={axisDomains}
              xColTitle={xColTitle}
              yColTitle={yColTitle}
              onSelectGraphExpression={onSelectGraphExpression}
              onUpdateGraphExpression={onUpdateGraphExpression}
              onDuplicateGraphExpression={onDuplicateGraphExpression}
              onDeleteGraphExpression={onDeleteGraphExpression}
            />
          ) : (
            <table className="w-max min-w-full border-collapse text-left font-mono text-[10.5px]">
              <thead className="sticky top-0 z-10 bg-slate-950">
                <tr className="border-b border-slate-800/90 text-[8.5px] uppercase tracking-wider">
                  <th
                    colSpan={6}
                    className="border-r border-slate-800 bg-slate-900/90 px-2 py-1 text-cyan-300"
                  >
                    Graph Expression
                  </th>
                  <th
                    colSpan={2}
                    className="border-r border-slate-800 bg-slate-900/90 px-2 py-1 text-center text-slate-300"
                  >
                    Origin (Sim)
                  </th>
                  <th
                    colSpan={2}
                    className="border-r border-slate-800 bg-emerald-950/35 px-2 py-1 text-center text-emerald-300"
                  >
                    Adjusted Origin (Domain)
                  </th>
                  <th
                    colSpan={4}
                    className="border-r border-slate-800 bg-indigo-950/35 px-2 py-1 text-center text-indigo-300"
                  >
                    Range &amp; Sampling
                  </th>
                  <th
                    colSpan={2}
                    className="bg-slate-900/90 px-2 py-1 text-center text-slate-400"
                  >
                    Analysis
                  </th>
                </tr>
                <tr className="border-b border-slate-800 bg-slate-900/80 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="w-8 border-r border-slate-800/70 px-2 py-1.5 text-center">#</th>
                  <th className="min-w-[8rem] border-r border-slate-800/70 px-2 py-1.5 text-cyan-300/90">
                    Op
                  </th>
                  <th className="min-w-[18rem] border-r border-slate-800/70 px-2 py-1.5 text-cyan-300">
                    Equation
                  </th>
                  <th className="min-w-[8.5rem] border-r border-slate-800/70 px-2 py-1.5">
                    Assumed Type
                  </th>
                  <th className="w-10 border-r border-slate-800/70 px-2 py-1.5 text-center">
                    Vis
                  </th>
                  <th className="w-12 border-r border-slate-800 px-2 py-1.5 text-center">Color</th>

                  <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">Origin X</th>
                  <th className="border-r border-slate-800 px-2 py-1.5 text-right">Origin Y</th>

                  <th className="max-w-[9rem] truncate border-r border-slate-800/70 px-2 py-1.5 text-right text-emerald-300">
                    Adj X · {xColTitle}
                  </th>
                  <th className="max-w-[9rem] truncate border-r border-slate-800 px-2 py-1.5 text-right text-emerald-300">
                    Adj Y · {yColTitle}
                  </th>

                  <th className="border-r border-slate-800/70 px-2 py-1.5">t min</th>
                  <th className="border-r border-slate-800/70 px-2 py-1.5">t max</th>
                  <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">Steps</th>
                  <th className="border-r border-slate-800 px-2 py-1.5 text-center">Key Pts</th>

                  <th className="min-w-[8rem] border-r border-slate-800/70 px-2 py-1.5">
                    Symbols / Status
                  </th>
                  <th className="px-2 py-1.5 text-center">Actions</th>
                </tr>
              </thead>

              <tbody>
                {graphExpressions.map((expr, idx) => {
                  const compiled = compiledGraphExpressions.get(expr.id);
                  const isSelected = expr.id === selectedGraphExpressionId;
                  const assumedType = formatGraphExpressionAssumedType(compiled, expr.source);
                  const isDef = compiled?.kind === 'definition';
                  const isParametric =
                    compiled?.kind === 'parametric' ||
                    compiled?.kind === 'polar' ||
                    compiled?.kind === 'polyline-family';
                  const ox = expr.origin?.[0] ?? 0;
                  const oy = expr.origin?.[1] ?? 0;
                  const adjX = simToReal(ox, DEFAULT_CALIBRATION_SPAN, axisDomains.x);
                  const adjY = simToReal(oy, DEFAULT_CALIBRATION_SPAN, axisDomains.y);
                  const isOffset = Math.abs(ox) > 1e-4 || Math.abs(oy) > 1e-4;
                  const err = compiled?.error ?? null;

                  return (
                    <tr
                      key={expr.id}
                      onClick={() => onSelectGraphExpression(expr.id)}
                      className={`border-b border-slate-800/70 transition ${
                        err
                          ? 'bg-rose-950/20'
                          : isSelected
                            ? 'bg-cyan-950/35'
                            : idx % 2 === 0
                              ? 'bg-slate-950/40 hover:bg-slate-900/55'
                              : 'bg-slate-900/25 hover:bg-slate-900/55'
                      }`}
                    >
                      <td className="border-r border-slate-800/70 px-2 py-1 text-center text-[10px] text-slate-400 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="border-r border-slate-800/70 px-2 py-1 text-[10px]">
                        {!isDef && expr.leadingOps && expr.leadingOps.length > 0 ? (
                          (() => {
                            const unionOp = expr.leadingOps.find(
                              (op): op is UnionLeadingOperator => op.kind === 'union'
                            );
                            const endHex = unionOp
                              ? resolveUnionEndColor(expr.color, unionOp.endColor)
                              : expr.color;
                            return (
                              <div className="flex flex-col gap-0.5">
                                <span className="whitespace-nowrap font-mono text-[10px] text-cyan-200 tabular-nums">
                                  {formatLeadingOpsSummary(expr.leadingOps)}
                                </span>
                                {unionOp && (
                                  <div
                                    aria-hidden="true"
                                    className="h-1 w-full rounded-xs border border-slate-800/80"
                                    style={{
                                      background: `linear-gradient(90deg, ${expr.color} 0%, ${endHex} 100%)`,
                                    }}
                                  />
                                )}
                              </div>
                            );
                          })()
                        ) : (
                          <span
                            className="font-mono text-[10px] text-slate-500"
                            title={
                              isDef
                                ? 'Definition row (no leading operator)'
                                : 'Plot as-is'
                            }
                          >
                            {DEFAULT_OPERATOR_GLYPH}
                          </span>
                        )}
                      </td>
                      <td className="border-r border-slate-800/70 px-1 py-1">
                        <input
                          type="text"
                          spellCheck={false}
                          value={expr.source}
                          placeholder="y = sin(a x), (cos(t), sin(t)), r = 1 - cos(t)"
                          aria-label={`Graph ${idx + 1} Equation`}
                          onChange={(e) =>
                            onUpdateGraphExpression(expr.id, { source: e.target.value })
                          }
                          className={`w-full min-w-[17.5rem] rounded border px-1.5 py-0.5 font-mono text-[10.5px] outline-none transition ${
                            err
                              ? 'border-rose-500/80 bg-rose-950/40 text-rose-100'
                              : 'border-transparent bg-transparent text-slate-100 placeholder:text-slate-600 hover:border-slate-700/80 hover:bg-slate-900/70 focus:border-cyan-500/80 focus:bg-slate-950'
                          }`}
                        />
                      </td>
                      <td className="border-r border-slate-800/70 px-2 py-1 text-[10px]">
                        <span
                          className={
                            err
                              ? 'text-rose-400'
                              : isDef
                                ? 'text-amber-300'
                                : 'text-slate-300'
                          }
                        >
                          {assumedType}
                        </span>
                      </td>
                      <td className="border-r border-slate-800/70 px-1 py-1 text-center">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateGraphExpression(expr.id, { visible: !expr.visible });
                          }}
                          className={`rounded p-1 transition ${
                            expr.visible
                              ? 'text-cyan-300 hover:bg-slate-800'
                              : 'text-slate-600 hover:bg-slate-800 hover:text-slate-300'
                          }`}
                          title={expr.visible ? 'Hide expression' : 'Show expression'}
                        >
                          {expr.visible ? (
                            <Eye className="h-3 w-3" />
                          ) : (
                            <EyeOff className="h-3 w-3" />
                          )}
                        </button>
                      </td>
                      <td className="border-r border-slate-800 px-1 py-1 text-center">
                        {isDef ? (
                          <span className="text-[9.5px] text-amber-300/80">def</span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCycleGraphColor(expr);
                            }}
                            title={`Cycle color (${expr.color})`}
                            className="inline-block h-3.5 w-3.5 rounded-sm border border-white/25 transition hover:scale-110"
                            style={{
                              backgroundColor: expr.color,
                              opacity: expr.visible ? 1 : 0.35,
                            }}
                          />
                        )}
                      </td>

                      {/* Origin Sim X / Y */}
                      <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                        {isDef ? (
                          <span className="px-1.5 text-slate-600">—</span>
                        ) : (
                          <GridNumberCell
                            value={ox}
                            decimals={2}
                            min={-14}
                            max={14}
                            ariaLabel={`Graph ${idx + 1} Origin X`}
                            widthClass="w-[4rem]"
                            onCommit={(v) =>
                              onUpdateGraphExpression(expr.id, { origin: [v, oy] })
                            }
                          />
                        )}
                      </td>
                      <td className="border-r border-slate-800 px-1 py-1 text-right">
                        {isDef ? (
                          <span className="px-1.5 text-slate-600">—</span>
                        ) : (
                          <GridNumberCell
                            value={oy}
                            decimals={2}
                            min={-14}
                            max={14}
                            ariaLabel={`Graph ${idx + 1} Origin Y`}
                            widthClass="w-[4rem]"
                            onCommit={(v) =>
                              onUpdateGraphExpression(expr.id, { origin: [ox, v] })
                            }
                          />
                        )}
                      </td>

                      {/* Adjusted Origin X / Y */}
                      <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                        {isDef ? (
                          <span className="px-1.5 text-slate-600">—</span>
                        ) : (
                          <GridNumberCell
                            value={adjX}
                            decimals={axisDomains.x.decimals}
                            ariaLabel={`Graph ${idx + 1} Adjusted Origin X`}
                            accentClass="text-emerald-200"
                            widthClass="w-[5.25rem]"
                            onCommit={(nextRealX) => {
                              const nextSimX = clamp(
                                realToSim(
                                  nextRealX,
                                  DEFAULT_CALIBRATION_SPAN,
                                  axisDomains.x
                                ),
                                -14,
                                14
                              );
                              onUpdateGraphExpression(expr.id, { origin: [nextSimX, oy] });
                            }}
                          />
                        )}
                      </td>
                      <td className="border-r border-slate-800 px-1 py-1 text-right">
                        {isDef ? (
                          <span className="px-1.5 text-slate-600">—</span>
                        ) : (
                          <GridNumberCell
                            value={adjY}
                            decimals={axisDomains.y.decimals}
                            ariaLabel={`Graph ${idx + 1} Adjusted Origin Y`}
                            accentClass="text-emerald-200"
                            widthClass="w-[5.25rem]"
                            onCommit={(nextRealY) => {
                              const nextSimY = clamp(
                                realToSim(
                                  nextRealY,
                                  DEFAULT_CALIBRATION_SPAN,
                                  axisDomains.y
                                ),
                                -14,
                                14
                              );
                              onUpdateGraphExpression(expr.id, { origin: [ox, nextSimY] });
                            }}
                          />
                        )}
                      </td>

                      {/* t min / t max / Steps / Key Points */}
                      <td className="border-r border-slate-800/70 px-1 py-1">
                        {isParametric ? (
                          <input
                            type="text"
                            spellCheck={false}
                            value={expr.tMin ?? ''}
                            placeholder="0"
                            aria-label={`Graph ${idx + 1} t min`}
                            onChange={(e) =>
                              onUpdateGraphExpression(expr.id, { tMin: e.target.value })
                            }
                            className="w-[4.2rem] rounded border border-transparent bg-transparent px-1 py-0.5 font-mono text-[10px] text-indigo-200 placeholder:text-slate-600 outline-none hover:border-slate-700 focus:border-cyan-500/80 focus:bg-slate-950"
                          />
                        ) : (
                          <span className="px-1 text-slate-600">—</span>
                        )}
                      </td>
                      <td className="border-r border-slate-800/70 px-1 py-1">
                        {isParametric ? (
                          <input
                            type="text"
                            spellCheck={false}
                            value={expr.tMax ?? ''}
                            placeholder="2*pi"
                            aria-label={`Graph ${idx + 1} t max`}
                            onChange={(e) =>
                              onUpdateGraphExpression(expr.id, { tMax: e.target.value })
                            }
                            className="w-[4.2rem] rounded border border-transparent bg-transparent px-1 py-0.5 font-mono text-[10px] text-indigo-200 placeholder:text-slate-600 outline-none hover:border-slate-700 focus:border-cyan-500/80 focus:bg-slate-950"
                          />
                        ) : (
                          <span className="px-1 text-slate-600">—</span>
                        )}
                      </td>
                      <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                        {isParametric ? (
                          <input
                            type="text"
                            value={
                              expr.steps === undefined || expr.steps === 'auto'
                                ? 'auto'
                                : String(expr.steps)
                            }
                            aria-label={`Graph ${idx + 1} Steps`}
                            onChange={(e) => {
                              const raw = e.target.value.trim().toLowerCase();
                              if (raw === '' || raw === 'auto') {
                                onUpdateGraphExpression(expr.id, { steps: 'auto' });
                              } else {
                                const parsed = parseInt(raw, 10);
                                if (Number.isInteger(parsed) && parsed >= 2) {
                                  onUpdateGraphExpression(expr.id, { steps: parsed });
                                }
                              }
                            }}
                            className="w-[3.7rem] rounded border border-transparent bg-transparent px-1 py-0.5 text-right font-mono text-[10px] text-indigo-200 tabular-nums outline-none hover:border-slate-700 focus:border-cyan-500/80 focus:bg-slate-950"
                          />
                        ) : (
                          <span className="px-1 text-slate-600">—</span>
                        )}
                      </td>
                      <td className="border-r border-slate-800 px-1 py-1 text-center">
                        {compiled?.kind === 'explicit-y' || compiled?.kind === 'explicit-x' ? (
                          <input
                            type="checkbox"
                            checked={expr.showKeyPoints !== false}
                            aria-label={`Graph ${idx + 1} Show Key Points`}
                            onChange={(e) =>
                              onUpdateGraphExpression(expr.id, {
                                showKeyPoints: e.target.checked,
                              })
                            }
                            className="accent-cyan-400"
                          />
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>

                      {/* Symbols / Error */}
                      <td className="max-w-[12rem] truncate border-r border-slate-800/70 px-2 py-1 text-[10px]">
                        {err ? (
                          <span className="text-rose-400" title={err}>
                            {err}
                          </span>
                        ) : compiled && compiled.symbols.length > 0 ? (
                          <span className="text-cyan-300/90">
                            {compiled.symbols.join(', ')}
                          </span>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="px-1.5 py-1">
                        <div className="flex items-center justify-center gap-1">
                          {isOffset && !isDef && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onUpdateGraphExpression(expr.id, { origin: [0, 0] });
                              }}
                              className="rounded p-1 text-cyan-400 transition hover:bg-slate-800 hover:text-cyan-200"
                              title="Reset origin to (0, 0)"
                              aria-label={`Reset origin for graph ${idx + 1}`}
                            >
                              <RotateCcw className="h-3 w-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDuplicateGraphExpression(expr.id);
                            }}
                            className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-cyan-200"
                            title="Duplicate expression"
                            aria-label={`Duplicate graph ${idx + 1}`}
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteGraphExpression(expr.id);
                            }}
                            className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-rose-300"
                            title="Delete expression"
                            aria-label={`Delete graph ${idx + 1}`}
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
          ))}

        {/* ================================================================= */}
        {/* TAB 3: MATRIX EQUATIONS (Glyph & [[...]] Matrix leftmost!)        */}
        {/* ================================================================= */}
        {activeTab === 'matrices' && (
          <div className="flex h-full min-h-0 flex-col">
            {/* Pinned View Projection 3×3 Matrix Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/55 px-3 py-1.5 font-mono text-[10px]">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <span className="font-semibold text-cyan-300 whitespace-nowrap">
                  View Projection (3×3)
                </span>
                <select
                  value={viewProjection.preset}
                  aria-label="View Projection Preset"
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val !== 'custom') {
                      onSelectViewProjectionPreset(
                        val as Exclude<ViewProjectionPresetId, 'custom'>
                      );
                    }
                  }}
                  className="rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-200 outline-none focus:border-cyan-500/80"
                >
                  {VIEW_PROJECTION_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.shortLabel}
                    </option>
                  ))}
                  {viewProjection.preset === 'custom' && (
                    <option value="custom">Custom</option>
                  )}
                </select>
                <div className="min-w-[20rem] flex-1">
                  <GridMatrixStringCell
                    matrix={viewProjection.entries}
                    hasCompileError={evaluatedViewProjection.hasErrors}
                    ariaLabel="View Projection 3×3 Matrix String"
                    onCommit={(nextEntries) =>
                      onChangeViewProjection({
                        ...viewProjection,
                        preset: 'custom',
                        entries: nextEntries,
                      })
                    }
                  />
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2.5 text-[10px] tabular-nums">
                <span className="text-slate-400">
                  det{' '}
                  <span
                    className={
                      evaluatedViewProjection.isSingular
                        ? 'text-amber-400'
                        : 'text-slate-200'
                    }
                  >
                    {evaluatedViewProjection.det.toFixed(2)}
                  </span>
                </span>
                <span className="text-slate-400">
                  λ <span className="text-cyan-300">{viewProjEigenLabel}</span>
                </span>
                {!evaluatedViewProjection.isIdentity && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeViewProjection({
                        ...viewProjection,
                        preset: 'identity',
                        entries: cloneMatrix3x3Exprs(IDENTITY_MATRIX_EXPRS),
                      })
                    }
                    className="flex items-center gap-1 rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 text-[9.5px] text-cyan-300 transition hover:border-cyan-500/60"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    <span>Identity</span>
                  </button>
                )}
              </div>
            </div>

            {matrixEquations.length === 0 ? (
              <div className="flex flex-1 min-h-[150px] flex-col items-center justify-center gap-2.5 p-6 text-center">
                <p className="font-mono text-xs text-slate-400">
                  No 3×3 matrix equations placed yet. Add a matrix equation to edit its glyph,
                  nested [[...]] entries, origin, layers, and shading here.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onAddEquation()}
                    className="flex items-center gap-1 rounded border border-cyan-500/60 bg-cyan-950/45 px-2.5 py-1 text-[11px] font-medium text-cyan-100 transition hover:border-cyan-400"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Matrix Equation</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenPresetLibrary('matrix-equations')}
                    className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-cyan-400/70"
                  >
                    <Library className="h-3.5 w-3.5 text-cyan-300" />
                    <span>Browse Presets</span>
                  </button>
                </div>
              </div>
            ) : useSharedGrid ? (
              <div className="min-h-0 flex-1 overflow-hidden">
                <MatricesSharedGrid
                  matrixEquations={matrixEquations}
                  compiledEquations={compiledEquations}
                  paramValues={paramValues}
                  axisDomains={axisDomains}
                  onSelectEquation={onSelectEquation}
                  onUpdateEquation={onUpdateEquation}
                  onDuplicateEquation={onDuplicateEquation}
                  onDeleteEquation={onDeleteEquation}
                />
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-auto">
                <table className="w-max min-w-full border-collapse text-left font-mono text-[10.5px]">
                  <thead className="sticky top-0 z-10 bg-slate-950">
                    <tr className="border-b border-slate-800/90 text-[8.5px] uppercase tracking-wider">
                      <th
                        colSpan={6}
                        className="border-r border-slate-800 bg-slate-900/90 px-2 py-1 text-cyan-300"
                      >
                        Matrix Equation
                      </th>
                      <th
                        colSpan={5}
                        className="border-r border-slate-800 bg-emerald-950/35 px-2 py-1 text-center text-emerald-300"
                      >
                        Origin &amp; Bounds
                      </th>
                      <th
                        colSpan={6}
                        className="border-r border-slate-800 bg-amber-950/30 px-2 py-1 text-center text-amber-300"
                      >
                        Visual Layers
                      </th>
                      <th
                        colSpan={4}
                        className="border-r border-slate-800 bg-indigo-950/35 px-2 py-1 text-center text-indigo-300"
                      >
                        Modulus Shading
                      </th>
                      <th
                        colSpan={2}
                        className="bg-slate-900/90 px-2 py-1 text-center text-slate-400"
                      >
                        Spectrum
                      </th>
                    </tr>
                    <tr className="border-b border-slate-800 bg-slate-900/80 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="w-8 border-r border-slate-800/70 px-2 py-1.5 text-center">
                        #
                      </th>
                      <th className="w-12 border-r border-slate-800/70 px-2 py-1.5 text-center text-cyan-300">
                        Glyph
                      </th>
                      <th className="min-w-[21rem] border-r border-slate-800/70 px-2 py-1.5 text-cyan-300">
                        Matrix [[r1], [r2], [r3]]
                      </th>
                      <th className="min-w-[9rem] border-r border-slate-800/70 px-2 py-1.5">
                        Name
                      </th>
                      <th className="w-10 border-r border-slate-800/70 px-2 py-1.5 text-center">
                        Vis
                      </th>
                      <th className="w-12 border-r border-slate-800 px-2 py-1.5 text-center">
                        Color
                      </th>

                      <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">
                        Sim X
                      </th>
                      <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">
                        Sim Y
                      </th>
                      <th className="max-w-[8.5rem] truncate border-r border-slate-800/70 px-2 py-1.5 text-right text-emerald-300">
                        Adj X
                      </th>
                      <th className="max-w-[8.5rem] truncate border-r border-slate-800/70 px-2 py-1.5 text-right text-emerald-300">
                        Adj Y
                      </th>
                      <th className="border-r border-slate-800 px-2 py-1.5 text-right">Clip R</th>

                      <th className="border-r border-slate-800/70 px-1.5 py-1.5 text-center">
                        Bands
                      </th>
                      <th className="border-r border-slate-800/70 px-1.5 py-1.5 text-center">
                        Vec
                      </th>
                      <th className="border-r border-slate-800/70 px-1.5 py-1.5 text-center">
                        Grid
                      </th>
                      <th className="border-r border-slate-800/70 px-1.5 py-1.5 text-center">
                        Folds
                      </th>
                      <th className="border-r border-slate-800/70 px-1.5 py-1.5 text-center">
                        Zeros
                      </th>
                      <th className="border-r border-slate-800 px-2 py-1.5 text-right text-amber-300">
                        Warp
                      </th>

                      <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">
                        Opacity
                      </th>
                      <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">
                        Spacing
                      </th>
                      <th className="border-r border-slate-800/70 px-2 py-1.5">Mode</th>
                      <th className="border-r border-slate-800 px-2 py-1.5 text-right">
                        Contrast
                      </th>

                      <th className="min-w-[8.5rem] border-r border-slate-800/70 px-2 py-1.5 text-right">
                        λ (Origin)
                      </th>
                      <th className="px-2 py-1.5 text-center">Actions</th>
                    </tr>
                  </thead>

                  <tbody>
                    {matrixEquations.map((eq, idx) => {
                      const isSelected = eq.id === selectedEquationId;
                      const compiled = compiledEquations.get(eq.id);
                      const adjX = simToReal(
                        eq.origin[0],
                        DEFAULT_CALIBRATION_SPAN,
                        axisDomains.x
                      );
                      const adjY = simToReal(
                        eq.origin[1],
                        DEFAULT_CALIBRATION_SPAN,
                        axisDomains.y
                      );
                      const eigenLabel =
                        compiled && !compiled.hasErrors
                          ? formatEigenvaluesMat3(
                              eigenvaluesMat3(
                                evalCompiledMatrix3x3Numeric(compiled, paramValues, 0, 0)
                              )
                            )
                          : '—';

                      return (
                        <tr
                          key={eq.id}
                          onClick={() => onSelectEquation(eq.id)}
                          className={`border-b border-slate-800/70 transition ${
                            isSelected
                              ? 'bg-cyan-950/35'
                              : idx % 2 === 0
                                ? 'bg-slate-950/40 hover:bg-slate-900/55'
                                : 'bg-slate-900/25 hover:bg-slate-900/55'
                          }`}
                        >
                          <td className="border-r border-slate-800/70 px-2 py-1 text-center text-[10px] text-slate-400 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="border-r border-slate-800/70 px-1 py-1 text-center">
                            <input
                              type="text"
                              value={eq.glyph ?? ''}
                              maxLength={2}
                              placeholder="∅"
                              aria-label={`Matrix ${idx + 1} Glyph`}
                              onChange={(e) =>
                                onUpdateEquation(eq.id, (prev) => ({
                                  ...prev,
                                  glyph: e.target.value || undefined,
                                }))
                              }
                              className="w-9 rounded border border-transparent bg-transparent px-1 py-0.5 text-center font-sans text-[12px] font-semibold text-slate-100 placeholder:text-slate-600 outline-none hover:border-slate-700 focus:border-cyan-500/80 focus:bg-slate-950"
                            />
                          </td>
                          <td className="border-r border-slate-800/70 px-1 py-1">
                            <GridMatrixStringCell
                              matrix={eq.matrix}
                              hasCompileError={Boolean(compiled?.hasErrors)}
                              ariaLabel={`Matrix ${idx + 1} Entries`}
                              onCommit={(nextMatrix) =>
                                onUpdateEquation(eq.id, (prev) => ({
                                  ...prev,
                                  matrix: nextMatrix,
                                }))
                              }
                            />
                          </td>
                          <td className="border-r border-slate-800/70 px-1 py-1">
                            <input
                              type="text"
                              value={eq.name}
                              maxLength={32}
                              aria-label={`Matrix ${idx + 1} Name`}
                              onChange={(e) =>
                                onUpdateEquation(eq.id, (prev) => ({
                                  ...prev,
                                  name: e.target.value,
                                }))
                              }
                              className="w-full min-w-[8.5rem] rounded border border-transparent bg-transparent px-1.5 py-0.5 text-[10.5px] font-medium text-slate-100 outline-none hover:border-slate-700/80 hover:bg-slate-900/70 focus:border-cyan-500/80 focus:bg-slate-950"
                            />
                          </td>
                          <td className="border-r border-slate-800/70 px-1 py-1 text-center">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onUpdateEquation(eq.id, (prev) => ({
                                  ...prev,
                                  visible: !prev.visible,
                                }));
                              }}
                              className={`rounded p-1 transition ${
                                eq.visible
                                  ? 'text-cyan-300 hover:bg-slate-800'
                                  : 'text-slate-600 hover:bg-slate-800 hover:text-slate-300'
                              }`}
                              title={eq.visible ? 'Hide equation' : 'Show equation'}
                            >
                              {eq.visible ? (
                                <Eye className="h-3 w-3" />
                              ) : (
                                <EyeOff className="h-3 w-3" />
                              )}
                            </button>
                          </td>
                          <td className="border-r border-slate-800 px-1 py-1 text-center">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleCycleEquationColor(eq);
                              }}
                              title={`Cycle color (${eq.color})`}
                              className="inline-block h-3.5 w-3.5 rounded-sm border border-white/25 transition hover:scale-110"
                              style={{
                                backgroundColor: eq.color,
                                opacity: eq.visible ? 1 : 0.35,
                              }}
                            />
                          </td>

                          {/* Origin Sim X / Y */}
                          <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                            <GridNumberCell
                              value={eq.origin[0]}
                              decimals={2}
                              min={-14}
                              max={14}
                              ariaLabel={`Matrix ${idx + 1} Sim X`}
                              widthClass="w-[3.9rem]"
                              onCommit={(v) =>
                                onUpdateEquation(eq.id, (prev) => ({
                                  ...prev,
                                  origin: [v, prev.origin[1]],
                                }))
                              }
                            />
                          </td>
                          <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                            <GridNumberCell
                              value={eq.origin[1]}
                              decimals={2}
                              min={-14}
                              max={14}
                              ariaLabel={`Matrix ${idx + 1} Sim Y`}
                              widthClass="w-[3.9rem]"
                              onCommit={(v) =>
                                onUpdateEquation(eq.id, (prev) => ({
                                  ...prev,
                                  origin: [prev.origin[0], v],
                                }))
                              }
                            />
                          </td>

                          {/* Adjusted Origin X / Y */}
                          <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                            <GridNumberCell
                              value={adjX}
                              decimals={axisDomains.x.decimals}
                              ariaLabel={`Matrix ${idx + 1} Adjusted X`}
                              accentClass="text-emerald-200"
                              widthClass="w-[5rem]"
                              onCommit={(nextRealX) => {
                                const nextSimX = clamp(
                                  realToSim(
                                    nextRealX,
                                    DEFAULT_CALIBRATION_SPAN,
                                    axisDomains.x
                                  ),
                                  -14,
                                  14
                                );
                                onUpdateEquation(eq.id, (prev) => ({
                                  ...prev,
                                  origin: [nextSimX, prev.origin[1]],
                                }));
                              }}
                            />
                          </td>
                          <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                            <GridNumberCell
                              value={adjY}
                              decimals={axisDomains.y.decimals}
                              ariaLabel={`Matrix ${idx + 1} Adjusted Y`}
                              accentClass="text-emerald-200"
                              widthClass="w-[5rem]"
                              onCommit={(nextRealY) => {
                                const nextSimY = clamp(
                                  realToSim(
                                    nextRealY,
                                    DEFAULT_CALIBRATION_SPAN,
                                    axisDomains.y
                                  ),
                                  -14,
                                  14
                                );
                                onUpdateEquation(eq.id, (prev) => ({
                                  ...prev,
                                  origin: [prev.origin[0], nextSimY],
                                }));
                              }}
                            />
                          </td>

                          {/* Clip Radius */}
                          <td className="border-r border-slate-800 px-1 py-1 text-right">
                            <input
                              type="text"
                              value={eq.clipRadius === null ? '∞' : eq.clipRadius.toFixed(2)}
                              aria-label={`Matrix ${idx + 1} Clip Radius`}
                              title="Circular clip radius around origin (enter 0 or ∞ for unbounded)"
                              onChange={(e) => {
                                const raw = e.target.value.trim().toLowerCase();
                                if (raw === '' || raw === '∞' || raw === 'inf' || raw === '0') {
                                  onUpdateEquation(eq.id, (prev) => ({
                                    ...prev,
                                    clipRadius: null,
                                  }));
                                  return;
                                }
                                const parsed = Number(raw);
                                if (Number.isFinite(parsed) && parsed > 0) {
                                  onUpdateEquation(eq.id, (prev) => ({
                                    ...prev,
                                    clipRadius: clamp(parsed, 0.4, 24),
                                  }));
                                }
                              }}
                              className="w-[3.8rem] rounded border border-transparent bg-transparent px-1 py-0.5 text-right font-mono text-[10.5px] text-slate-200 tabular-nums outline-none hover:border-slate-700 focus:border-cyan-500/80 focus:bg-slate-950"
                            />
                          </td>

                          {/* Layer Checkboxes + Warp */}
                          {(
                            [
                              ['bands', 'Bands'],
                              ['vectors', 'Vectors'],
                              ['warpedGrid', 'Grid'],
                              ['folds', 'Folds'],
                              ['zeroCurves', 'Zeros'],
                            ] as const
                          ).map(([layerKey, label]) => (
                            <td
                              key={layerKey}
                              className="border-r border-slate-800/70 px-1.5 py-1 text-center"
                            >
                              <input
                                type="checkbox"
                                checked={eq.layers[layerKey]}
                                aria-label={`Matrix ${idx + 1} ${label}`}
                                onChange={(e) =>
                                  onUpdateEquation(eq.id, (prev) => ({
                                    ...prev,
                                    layers: {
                                      ...prev.layers,
                                      [layerKey]: e.target.checked,
                                    },
                                  }))
                                }
                                className="accent-cyan-400"
                              />
                            </td>
                          ))}
                          <td className="border-r border-slate-800 px-1 py-1 text-right">
                            <GridNumberCell
                              value={eq.layers.warpStrength}
                              decimals={2}
                              min={0.02}
                              max={0.6}
                              ariaLabel={`Matrix ${idx + 1} Warp Strength`}
                              accentClass="text-amber-300"
                              widthClass="w-[3.5rem]"
                              onCommit={(v) =>
                                onUpdateEquation(eq.id, (prev) => ({
                                  ...prev,
                                  layers: { ...prev.layers, warpStrength: v },
                                }))
                              }
                            />
                          </td>

                          {/* Shading */}
                          <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                            <GridNumberCell
                              value={eq.shading.opacity}
                              decimals={2}
                              min={0.05}
                              max={0.85}
                              ariaLabel={`Matrix ${idx + 1} Shading Opacity`}
                              accentClass="text-indigo-200"
                              widthClass="w-[3.5rem]"
                              onCommit={(v) =>
                                onUpdateEquation(eq.id, (prev) => ({
                                  ...prev,
                                  shading: { ...prev.shading, opacity: v },
                                }))
                              }
                            />
                          </td>
                          <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                            <GridNumberCell
                              value={eq.shading.bandSpacing}
                              decimals={2}
                              min={0.1}
                              max={4.0}
                              ariaLabel={`Matrix ${idx + 1} Band Spacing`}
                              accentClass="text-indigo-200"
                              widthClass="w-[3.5rem]"
                              onCommit={(v) =>
                                onUpdateEquation(eq.id, (prev) => ({
                                  ...prev,
                                  shading: { ...prev.shading, bandSpacing: v },
                                }))
                              }
                            />
                          </td>
                          <td className="border-r border-slate-800/70 px-1 py-1">
                            <select
                              value={eq.shading.bandMode}
                              aria-label={`Matrix ${idx + 1} Band Mode`}
                              onChange={(e) =>
                                onUpdateEquation(eq.id, (prev) => ({
                                  ...prev,
                                  shading: {
                                    ...prev.shading,
                                    bandMode: e.target.value as EquationBandMode,
                                  },
                                }))
                              }
                              className="rounded border border-transparent bg-slate-950/70 px-1 py-0.5 text-[9.5px] text-indigo-200 outline-none hover:border-slate-700 focus:border-cyan-500/80"
                            >
                              <option value="origin-distance">Distance</option>
                              <option value="field-magnitude">Magnitude</option>
                            </select>
                          </td>
                          <td className="border-r border-slate-800 px-1 py-1 text-right">
                            <GridNumberCell
                              value={eq.shading.bandContrast}
                              decimals={2}
                              min={0.15}
                              max={1.0}
                              ariaLabel={`Matrix ${idx + 1} Band Contrast`}
                              accentClass="text-indigo-200"
                              widthClass="w-[3.5rem]"
                              onCommit={(v) =>
                                onUpdateEquation(eq.id, (prev) => ({
                                  ...prev,
                                  shading: { ...prev.shading, bandContrast: v },
                                }))
                              }
                            />
                          </td>

                          {/* Eigenvalues */}
                          <td className="border-r border-slate-800/70 px-2 py-1 text-right text-[10px] text-cyan-300 tabular-nums">
                            {eigenLabel}
                          </td>

                          {/* Actions */}
                          <td className="px-1.5 py-1">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedVectorSourceId(`matrix:${eq.id}`);
                                  setActiveTab('vector-fields');
                                }}
                                className="rounded px-1 py-0.5 text-[9.5px] text-emerald-300 transition hover:bg-slate-800"
                                title="Inspect & export vector field table for this matrix equation"
                              >
                                Field
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDuplicateEquation(eq.id);
                                }}
                                className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-cyan-200"
                                title="Duplicate matrix equation"
                                aria-label={`Duplicate ${eq.name}`}
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteEquation(eq.id);
                                }}
                                className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-rose-300"
                                title="Delete matrix equation"
                                aria-label={`Delete ${eq.name}`}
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
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 4: VECTOR FIELDS (Attributes + Exportable Values Table)       */}
        {/* ================================================================= */}
        {activeTab === 'vector-fields' && (
          <CatastropheVectorFieldSheet
            graph={graph}
            layers={layers}
            onChangeLayers={onChangeLayers}
            arrowheadStyles={arrowheadStyles}
            onChangeArrowheadStyles={onChangeArrowheadStyles}
            targetGrid={targetGrid}
            targetGridVersion={targetGridVersion}
            paintedCellCount={paintedCellCount}
            excludedPaintedCellCount={excludedPaintedCellCount}
            brushRadius={brushRadius}
            onChangeBrushRadius={onChangeBrushRadius}
            brushStrength={brushStrength}
            onChangeBrushStrength={onChangeBrushStrength}
            brushFalloff={brushFalloff}
            onChangeBrushFalloff={onChangeBrushFalloff}
            solverSeedMode={solverSeedMode}
            onChangeSolverSeedMode={onChangeSolverSeedMode}
            solverPace={solverPace}
            onChangeSolverPace={onChangeSolverPace}
            solverFitError={solverFitError}
            solverEvaluations={solverEvaluations}
            onClearPaintedField={onClearPaintedField}
            matrixEquations={matrixEquations}
            compiledEquations={compiledEquations}
            mathParamValues={paramValues}
            onUpdateEquation={onUpdateEquation}
            particleForceSource={particleForceSource}
            onChangeParticleForceSource={onChangeParticleForceSource}
            axisDomains={axisDomains}
            controlCenter={controlCenter}
            orthoScale={orthoScale}
            viewportSize={viewportSize}
            selectedSourceId={selectedVectorSourceId}
            onSelectSourceId={setSelectedVectorSourceId}
          />
        )}

        {/* ================================================================= */}
        {/* TAB 5: SHARED MATH PARAMETERS                                     */}
        {/* ================================================================= */}
        {activeTab === 'parameters' &&
          (mathParameters.length === 0 ? (
            <div className="flex h-full min-h-[150px] flex-col items-center justify-center gap-2 p-6 text-center">
              <p className="font-mono text-xs text-slate-400">
                No free parameters detected yet. Introduce variables like{' '}
                <code className="text-cyan-300">a</code>, <code className="text-cyan-300">k</code>,
                or <code className="text-cyan-300">sx</code> in Graph Expressions, Matrix Equations,
                or View Projection to auto-create parameters here.
              </p>
            </div>
          ) : useSharedGrid ? (
            <ParametersSharedGrid
              mathParameters={mathParameters}
              onChangeMathParameter={onChangeMathParameter}
            />
          ) : (
            <table className="w-max min-w-full border-collapse text-left font-mono text-[10.5px]">
              <thead className="sticky top-0 z-10 bg-slate-950">
                <tr className="border-b border-slate-800/90 text-[8.5px] uppercase tracking-wider">
                  <th
                    colSpan={4}
                    className="border-r border-slate-800 bg-slate-900/90 px-2 py-1 text-cyan-300"
                  >
                    Parameter
                  </th>
                  <th
                    colSpan={3}
                    className="border-r border-slate-800 bg-emerald-950/35 px-2 py-1 text-center text-emerald-300"
                  >
                    Slider Range
                  </th>
                  <th
                    colSpan={2}
                    className="bg-amber-950/30 px-2 py-1 text-center text-amber-300"
                  >
                    Animation
                  </th>
                </tr>
                <tr className="border-b border-slate-800 bg-slate-900/80 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="w-8 border-r border-slate-800/70 px-2 py-1.5 text-center">#</th>
                  <th className="min-w-[6rem] border-r border-slate-800/70 px-2 py-1.5 text-cyan-300">
                    Symbol
                  </th>
                  <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">Value</th>
                  <th className="min-w-[12rem] border-r border-slate-800 px-2 py-1.5">Scrub</th>

                  <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">Min</th>
                  <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">Max</th>
                  <th className="border-r border-slate-800 px-2 py-1.5 text-right">Step</th>

                  <th className="border-r border-slate-800/70 px-2 py-1.5 text-center">Play</th>
                  <th className="px-2 py-1.5 text-right">Speed</th>
                </tr>
              </thead>
              <tbody>
                {mathParameters.map((param, idx) => (
                  <tr
                    key={param.name}
                    className={`border-b border-slate-800/70 ${
                      idx % 2 === 0 ? 'bg-slate-950/40' : 'bg-slate-900/25'
                    }`}
                  >
                    <td className="border-r border-slate-800/70 px-2 py-1 text-center text-[10px] text-slate-400 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="border-r border-slate-800/70 px-2 py-1 font-semibold text-cyan-300">
                      {param.name}
                    </td>
                    <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                      <GridNumberCell
                        value={param.value}
                        decimals={3}
                        ariaLabel={`Parameter ${param.name} Value`}
                        accentClass="text-cyan-200"
                        widthClass="w-[4.75rem]"
                        onCommit={(v) => onChangeMathParameter(param.name, { value: v })}
                      />
                    </td>
                    <td className="border-r border-slate-800 px-2 py-1">
                      <input
                        type="range"
                        min={param.min}
                        max={param.max}
                        step={param.step}
                        value={param.value}
                        aria-label={`Scrub ${param.name}`}
                        onChange={(e) =>
                          onChangeMathParameter(param.name, {
                            value: parseFloat(e.target.value),
                          })
                        }
                        className="h-1.5 w-full cursor-pointer accent-cyan-400"
                      />
                    </td>
                    <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                      <GridNumberCell
                        value={param.min}
                        decimals={2}
                        ariaLabel={`Parameter ${param.name} Min`}
                        widthClass="w-[4.25rem]"
                        onCommit={(v) => onChangeMathParameter(param.name, { min: v })}
                      />
                    </td>
                    <td className="border-r border-slate-800/70 px-1 py-1 text-right">
                      <GridNumberCell
                        value={param.max}
                        decimals={2}
                        ariaLabel={`Parameter ${param.name} Max`}
                        widthClass="w-[4.25rem]"
                        onCommit={(v) => onChangeMathParameter(param.name, { max: v })}
                      />
                    </td>
                    <td className="border-r border-slate-800 px-1 py-1 text-right">
                      <GridNumberCell
                        value={param.step}
                        decimals={3}
                        min={0.001}
                        max={2}
                        ariaLabel={`Parameter ${param.name} Step`}
                        widthClass="w-[4rem]"
                        onCommit={(v) => onChangeMathParameter(param.name, { step: v })}
                      />
                    </td>
                    <td className="border-r border-slate-800/70 px-1 py-1 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          onChangeMathParameter(param.name, { animated: !param.animated })
                        }
                        className={`rounded border p-1 transition ${
                          param.animated
                            ? 'border-amber-500/80 bg-amber-950/60 text-amber-200'
                            : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                        }`}
                        title={param.animated ? 'Pause animation' : 'Animate parameter'}
                      >
                        {param.animated ? (
                          <Pause className="h-3 w-3" />
                        ) : (
                          <Play className="h-3 w-3" />
                        )}
                      </button>
                    </td>
                    <td className="px-1 py-1 text-right">
                      <GridNumberCell
                        value={param.speed}
                        decimals={2}
                        min={0.05}
                        max={4}
                        ariaLabel={`Parameter ${param.name} Speed`}
                        accentClass="text-amber-200"
                        widthClass="w-[3.9rem]"
                        onCommit={(v) => onChangeMathParameter(param.name, { speed: v })}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}

        {/* ================================================================= */}
        {/* TAB 6: PARTICLES (Simulation Controls + Live Particle Table)      */}
        {/* ================================================================= */}
        {activeTab === 'particles' && (
          <div className="flex h-full min-h-0 flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/55 px-3 py-1.5 font-mono text-[10px]">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onToggleParticlesRunning}
                  className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium transition ${
                    particlesRunning
                      ? 'border-emerald-500/60 bg-emerald-950/40 text-emerald-200'
                      : 'border-slate-700 bg-slate-900 text-slate-300'
                  }`}
                >
                  {particlesRunning ? (
                    <>
                      <Pause className="h-3 w-3" />
                      <span>Running</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3" />
                      <span>Paused</span>
                    </>
                  )}
                </button>
                <label className="flex items-center gap-1.5 text-slate-400">
                  <span>Speed</span>
                  <GridNumberCell
                    value={particleSpeed}
                    decimals={2}
                    min={0.1}
                    max={4.0}
                    ariaLabel="Particle Speed"
                    widthClass="w-[3.7rem] border-slate-800 bg-slate-950"
                    onCommit={onChangeParticleSpeed}
                  />
                </label>
                <label className="flex items-center gap-1.5 text-slate-400">
                  <span>Damping</span>
                  <GridNumberCell
                    value={particleDamping}
                    decimals={2}
                    min={0}
                    max={3.0}
                    ariaLabel="Particle Damping"
                    widthClass="w-[3.7rem] border-slate-800 bg-slate-950"
                    onCommit={onChangeParticleDamping}
                  />
                </label>
                <label className="flex items-center gap-1.5 text-slate-400">
                  <span>Force</span>
                  <select
                    value={particleForceSource}
                    aria-label="Particles Force Source"
                    onChange={(e) =>
                      onChangeParticleForceSource(e.target.value as ParticleForceSource)
                    }
                    className="rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 text-[10px] text-cyan-200 outline-none focus:border-cyan-500/80"
                  >
                    <option value="combined">Combined</option>
                    <option value="sdf-only">SDF Only</option>
                    <option value="equations-only">Equations Only</option>
                  </select>
                </label>
              </div>
              {particleCount > 0 && (
                <button
                  type="button"
                  onClick={onClearParticles}
                  className="flex items-center gap-1 rounded border border-rose-500/40 bg-rose-950/30 px-2 py-0.5 text-[10px] text-rose-200 transition hover:border-rose-400"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Clear ({particleCount})</span>
                </button>
              )}
            </div>

            {particleRows.length === 0 ? (
              <div className="flex flex-1 min-h-[150px] flex-col items-center justify-center gap-2.5 p-6 text-center">
                <p className="font-mono text-xs text-slate-400">
                  No active particles on the control plane. Launch a wavefront or fire probes on
                  the canvas.
                </p>
                <button
                  type="button"
                  onClick={onSpawnWavefront}
                  className="flex items-center gap-1 rounded border border-cyan-500/60 bg-cyan-950/45 px-2.5 py-1 text-[11px] font-medium text-cyan-100 transition hover:border-cyan-400"
                >
                  <Waves className="h-3.5 w-3.5" />
                  <span>Spawn Wavefront (24)</span>
                </button>
              </div>
            ) : useSharedGrid ? (
              <div className="min-h-0 flex-1 overflow-hidden">
                <ParticlesSharedGrid
                  getParticlesSnapshot={getParticlesSnapshot}
                  particleCount={particleCount}
                  particlesRunning={particlesRunning}
                  snapshotTick={particleSnapshotTick}
                  graph={graph}
                  axisDomains={axisDomains}
                />
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-auto">
                <table className="w-max min-w-full border-collapse text-left font-mono text-[10.5px]">
                  <thead className="sticky top-0 z-10 bg-slate-950">
                    <tr className="border-b border-slate-800/90 text-[8.5px] uppercase tracking-wider">
                      <th
                        colSpan={2}
                        className="border-r border-slate-800 bg-slate-900/90 px-2 py-1 text-slate-300"
                      >
                        Particle
                      </th>
                      <th
                        colSpan={2}
                        className="border-r border-slate-800 bg-cyan-950/35 px-2 py-1 text-center text-cyan-300"
                      >
                        Location (Sim)
                      </th>
                      <th
                        colSpan={2}
                        className="border-r border-slate-800 bg-emerald-950/35 px-2 py-1 text-center text-emerald-300"
                      >
                        Adjusted Location
                      </th>
                      <th
                        colSpan={3}
                        className="border-r border-slate-800 bg-amber-950/30 px-2 py-1 text-center text-amber-300"
                      >
                        Velocity
                      </th>
                      <th
                        colSpan={4}
                        className="bg-slate-900/90 px-2 py-1 text-center text-slate-400"
                      >
                        Trajectory State
                      </th>
                    </tr>
                    <tr className="border-b border-slate-800 bg-slate-900/80 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="w-8 border-r border-slate-800/70 px-2 py-1.5 text-center">
                        #
                      </th>
                      <th className="border-r border-slate-800 px-2 py-1.5 text-right">ID</th>

                      <th className="border-r border-slate-800/70 px-2 py-1.5 text-right text-cyan-300">
                        Sim X
                      </th>
                      <th className="border-r border-slate-800 px-2 py-1.5 text-right text-cyan-300">
                        Sim Y
                      </th>

                      <th className="border-r border-slate-800/70 px-2 py-1.5 text-right text-emerald-300">
                        Adj X
                      </th>
                      <th className="border-r border-slate-800 px-2 py-1.5 text-right text-emerald-300">
                        Adj Y
                      </th>

                      <th className="border-r border-slate-800/70 px-2 py-1.5 text-right text-amber-300">
                        Vx
                      </th>
                      <th className="border-r border-slate-800/70 px-2 py-1.5 text-right text-amber-300">
                        Vy
                      </th>
                      <th className="border-r border-slate-800 px-2 py-1.5 text-right text-amber-300">
                        |V|
                      </th>

                      <th className="border-r border-slate-800/70 px-2 py-1.5 text-center">
                        Regime
                      </th>
                      <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">
                        Crossings
                      </th>
                      <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">
                        Age (s)
                      </th>
                      <th className="px-2 py-1.5 text-right">Trail Pts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {particleRows.map((p, idx) => (
                      <tr
                        key={p.id}
                        className={`border-b border-slate-800/60 tabular-nums ${
                          idx % 2 === 0 ? 'bg-slate-950/40' : 'bg-slate-900/20'
                        }`}
                      >
                        <td className="border-r border-slate-800/70 px-2 py-1 text-center text-[10px] text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="border-r border-slate-800 px-2 py-1 text-right text-slate-300">
                          #{p.id}
                        </td>
                        <td className="border-r border-slate-800/70 px-2 py-1 text-right text-cyan-200">
                          {p.x.toFixed(3)}
                        </td>
                        <td className="border-r border-slate-800 px-2 py-1 text-right text-cyan-200">
                          {p.y.toFixed(3)}
                        </td>
                        <td className="border-r border-slate-800/70 px-2 py-1 text-right text-emerald-200">
                          {simToReal(p.x, DEFAULT_CALIBRATION_SPAN, axisDomains.x).toFixed(
                            axisDomains.x.decimals
                          )}
                        </td>
                        <td className="border-r border-slate-800 px-2 py-1 text-right text-emerald-200">
                          {simToReal(p.y, DEFAULT_CALIBRATION_SPAN, axisDomains.y).toFixed(
                            axisDomains.y.decimals
                          )}
                        </td>
                        <td className="border-r border-slate-800/70 px-2 py-1 text-right text-amber-200">
                          {p.vx.toFixed(3)}
                        </td>
                        <td className="border-r border-slate-800/70 px-2 py-1 text-right text-amber-200">
                          {p.vy.toFixed(3)}
                        </td>
                        <td className="border-r border-slate-800 px-2 py-1 text-right text-amber-300">
                          {Math.hypot(p.vx, p.vy).toFixed(3)}
                        </td>
                        <td className="border-r border-slate-800/70 px-2 py-1 text-center text-cyan-300">
                          {graph.universes[p.universeIdx]?.id ?? `R${p.universeIdx}`}
                        </td>
                        <td className="border-r border-slate-800/70 px-2 py-1 text-right text-slate-300">
                          {p.crossings}
                        </td>
                        <td className="border-r border-slate-800/70 px-2 py-1 text-right text-slate-400">
                          {p.age.toFixed(1)}
                        </td>
                        <td className="px-2 py-1 text-right text-slate-400">{p.trail.length}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 7: REGIMES & MANIFOLD                                         */}
        {/* ================================================================= */}
        {activeTab === 'regimes' && (
          <div className="flex h-full min-h-0 flex-col">
            {/* Manifold / Metric Mode Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/55 px-3 py-1.5 font-mono text-[10px]">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-cyan-300">Manifold Solver</span>
                <select
                  value={metricState.solverMode}
                  aria-label="Manifold Solver Mode"
                  onChange={(e) =>
                    onChangeMetricState({
                      ...metricState,
                      solverMode: e.target.value as 'sdf' | 'metric',
                    })
                  }
                  className="rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-100 outline-none focus:border-cyan-500/80"
                >
                  <option value="sdf">SDF Catastrophe Mode</option>
                  <option value="metric">Formal Metric Mode</option>
                </select>
                <select
                  value={metricState.metricPreset}
                  aria-label="Metric Preset"
                  onChange={(e) =>
                    onChangeMetricState({
                      ...metricState,
                      metricPreset: e.target.value as MetricPresetId,
                    })
                  }
                  className="rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-200 outline-none focus:border-cyan-500/80"
                >
                  {METRIC_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1 text-slate-400">
                  <span>Pin X</span>
                  <GridNumberCell
                    value={metricState.priorPin[0]}
                    decimals={2}
                    min={-14}
                    max={14}
                    ariaLabel="Metric Prior Pin X"
                    widthClass="w-[3.7rem] border-slate-800 bg-slate-950"
                    onCommit={(v) =>
                      onChangeMetricState({
                        ...metricState,
                        priorPin: [v, metricState.priorPin[1]],
                      })
                    }
                  />
                </label>
                <label className="flex items-center gap-1 text-slate-400">
                  <span>Pin Y</span>
                  <GridNumberCell
                    value={metricState.priorPin[1]}
                    decimals={2}
                    min={-14}
                    max={14}
                    ariaLabel="Metric Prior Pin Y"
                    widthClass="w-[3.7rem] border-slate-800 bg-slate-950"
                    onCommit={(v) =>
                      onChangeMetricState({
                        ...metricState,
                        priorPin: [metricState.priorPin[0], v],
                      })
                    }
                  />
                </label>
                <label className="flex cursor-pointer items-center gap-1.5 text-slate-300">
                  <input
                    type="checkbox"
                    checked={metricState.showDistanceRings}
                    onChange={(e) =>
                      onChangeMetricState({
                        ...metricState,
                        showDistanceRings: e.target.checked,
                      })
                    }
                    className="accent-cyan-400"
                  />
                  <span>Distance Rings</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5 text-slate-300">
                  <input
                    type="checkbox"
                    checked={metricState.showCurvature}
                    onChange={(e) =>
                      onChangeMetricState({
                        ...metricState,
                        showCurvature: e.target.checked,
                      })
                    }
                    className="accent-cyan-400"
                  />
                  <span>Curvature</span>
                </label>
              </div>
            </div>

            {useSharedGrid ? (
              <div className="min-h-0 flex-1 overflow-hidden">
                <RegimesSharedGrid graph={graph} onChangeGraph={onChangeGraph} />
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-auto">
                <table className="w-max min-w-full border-collapse text-left font-mono text-[10.5px]">
                <thead className="sticky top-0 z-10 bg-slate-950">
                  <tr className="border-b border-slate-800 bg-slate-900/80 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="w-8 border-r border-slate-800/70 px-2 py-1.5 text-center">#</th>
                    <th className="min-w-[6rem] border-r border-slate-800/70 px-2 py-1.5 text-cyan-300">
                      Regime ID
                    </th>
                    <th className="min-w-[14rem] border-r border-slate-800/70 px-2 py-1.5">
                      Regime Name
                    </th>
                    <th className="min-w-[9rem] border-r border-slate-800/70 px-2 py-1.5">
                      Sheet Surface
                    </th>
                    <th className="border-r border-slate-800/70 px-2 py-1.5 text-right">
                      Connected Generators
                    </th>
                    <th className="min-w-[12rem] px-2 py-1.5">Grid Accent Colors</th>
                  </tr>
                </thead>
                <tbody>
                  {graph.universes.map((u, idx) => {
                    const connected = graph.wormholes.filter(
                      (w) => w.mouthA.universeId === u.id || w.mouthB.universeId === u.id
                    );
                    return (
                      <tr
                        key={u.id}
                        className={`border-b border-slate-800/70 ${
                          idx % 2 === 0 ? 'bg-slate-950/40' : 'bg-slate-900/25'
                        }`}
                      >
                        <td className="border-r border-slate-800/70 px-2 py-1 text-center text-[10px] text-slate-400 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="border-r border-slate-800/70 px-2 py-1 font-semibold text-cyan-300">
                          {u.id}
                        </td>
                        <td className="border-r border-slate-800/70 px-1 py-1">
                          <input
                            type="text"
                            value={u.name}
                            maxLength={40}
                            aria-label={`Regime ${u.id} Name`}
                            onChange={(e) =>
                              onChangeGraph({
                                ...graph,
                                universes: graph.universes.map((node) =>
                                  node.id === u.id
                                    ? { ...node, name: e.target.value }
                                    : node
                                ),
                              })
                            }
                            className="w-full rounded border border-transparent bg-transparent px-1.5 py-0.5 text-[10.5px] font-medium text-slate-100 outline-none hover:border-slate-700/80 hover:bg-slate-900/70 focus:border-cyan-500/80 focus:bg-slate-950"
                          />
                        </td>
                        <td className="border-r border-slate-800/70 px-2 py-1 text-[10px] text-slate-300">
                          {u.skyMode}
                        </td>
                        <td className="border-r border-slate-800/70 px-2 py-1 text-right text-slate-200 tabular-nums">
                          {connected.length}
                        </td>
                        <td className="px-2 py-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="inline-block h-3 w-3 rounded-sm border border-white/20"
                              style={{ backgroundColor: u.gridVerticalColor }}
                              title={`Vertical: ${u.gridVerticalColor}`}
                            />
                            <span
                              className="inline-block h-3 w-3 rounded-sm border border-white/20"
                              style={{ backgroundColor: u.gridHorizontalColor }}
                              title={`Horizontal: ${u.gridHorizontalColor}`}
                            />
                            <span className="text-[9.5px] text-slate-400 tabular-nums">
                              {u.gridCols}×{u.gridRows}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
