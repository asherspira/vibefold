import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Brush,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  ClipboardPaste,
  Code2,
  Compass,
  Cpu,
  Crosshair,
  Download,
  EyeOff,
  FilePlus2,
  Grid,
  Hand,
  Layers,
  MapPin,
  MoveUpRight,
  Pause,
  Pipette,
  Play,
  Plus,
  RotateCcw,
  Scan,
  Sigma,
  Sparkles,
  Square,
  Table2,
  Trash2,
  Upload,
  Waves,
  X,
} from 'lucide-react';
import {
  WORMHOLE_SHAPE_CATEGORIES,
  WORMHOLE_SHAPES,
  type WormholeShapeId,
} from '../utils/wormholeSdf';
import {
  CATASTROPHE_PRESETS,
  createCatastropheGenerator,
  eulerDegFromQuaternion,
  MOUTH_FIELD_TYPES,
  quaternionFromEulerDeg,
  type CatastropheLabPresetId,
  type MouthFieldType,
  type MultiverseGraph,
  type WormholeEdge,
} from '../utils/wormholeMultiverse';
import type {
  CatastropheInteractionMode,
  CatastropheProbeSample,
  ProbeSheetSample,
} from '../utils/catastropheParticles';
import {
  BRUSH_FALLOFF_PROFILES,
  SOLVER_PACE_OPTIONS,
  type BrushFalloffProfile,
  type SolverPace,
  type SolverSeedMode,
} from '../utils/catastropheSolver';
import {
  DEFAULT_CALIBRATION_SPAN,
  formatAxisValue,
  inferAxisDecimals,
  simToReal,
  WORLD_ANCHOR_MAX,
  WORLD_ANCHOR_MIN,
  type AxisDomain,
  type ControlAxisDomains,
} from '../utils/catastropheDomain';
import {
  ARROWHEAD_LAYER_META,
  ARROWHEAD_STYLES,
  DEFAULT_CATASTROPHE_ARROWHEADS,
  getArrowheadMeta,
  getArrowheadSvgGeometry,
  type ArrowheadLayerKey,
  type ArrowheadStyleId,
  type CatastropheArrowheadConfig,
} from '../utils/catastropheArrowheads';
import {
  getMetricPresetMeta,
  METRIC_PRESETS,
  type CatastropheMetricState,
} from '../utils/catastropheMetric';
import type { CatastropheThemeColors } from '../utils/paletteTheme';
import {
  CatastropheEquationsSection,
  type CatastropheEquationsSectionProps,
} from './CatastropheEquationsSection';
import type { ParticleForceSource } from '../utils/catastropheEquations';

export interface CatastropheLayersState {
  cartesianGrid: boolean;
  displacementVectors: boolean;
  forceVectors: boolean;
  bifurcationFolds: boolean;
  phaseRegimes: boolean;
  calcBoundary: boolean;
}

interface CatastrophePanelProps {
  visible: boolean;
  graph: MultiverseGraph;
  onChangeGraph: (next: MultiverseGraph) => void;
  activePreset: CatastropheLabPresetId | 'custom';
  onSelectPreset: (preset: CatastropheLabPresetId) => void;
  selectedGeneratorId: string | null;
  onSelectGenerator: (id: string | null) => void;
  orthoScale: number;
  onChangeOrthoScale: (scale: number) => void;
  controlCenter: [number, number];
  onResetControlView: () => void;
  gridDensity: number;
  onChangeGridDensity: (density: number) => void;
  axisDomains: ControlAxisDomains;
  onChangeAxisDomains: (domains: ControlAxisDomains) => void;
  layers: CatastropheLayersState;
  onChangeLayers: (layers: CatastropheLayersState) => void;
  arrowheadStyles: CatastropheArrowheadConfig;
  onChangeArrowheadStyles: (styles: CatastropheArrowheadConfig) => void;
  interactionMode: CatastropheInteractionMode;
  onChangeInteractionMode: (mode: CatastropheInteractionMode) => void;
  particlesRunning: boolean;
  onToggleParticlesRunning: () => void;
  particleCount: number;
  onSpawnWavefront: () => void;
  onClearParticles: () => void;
  particleSpeed: number;
  onChangeParticleSpeed: (speed: number) => void;
  particleDamping: number;
  onChangeParticleDamping: (damping: number) => void;
  brushRadius: number;
  onChangeBrushRadius: (radius: number) => void;
  brushStrength: number;
  onChangeBrushStrength: (strength: number) => void;
  brushFalloff: BrushFalloffProfile;
  onChangeBrushFalloff: (falloff: BrushFalloffProfile) => void;
  paintedCellCount: number;
  excludedPaintedCellCount: number;
  totalGridCells: number;
  onClearPaintedField: () => void;
  solverSeedMode: SolverSeedMode;
  onChangeSolverSeedMode: (mode: SolverSeedMode) => void;
  solverPace: SolverPace;
  onChangeSolverPace: (pace: SolverPace) => void;
  isSolving: boolean;
  onToggleSolveField: () => void;
  solverFitError: number | null;
  solverEvaluations: number;
  spreadsheetOpen: boolean;
  onToggleSpreadsheet: () => void;
  onCreateBlankSetup: () => void;
  metricState: CatastropheMetricState;
  onChangeMetricState: (next: CatastropheMetricState) => void;
  mathHudOpen: boolean;
  onToggleMathHud: () => void;
  onDownloadSceneJson: () => void;
  onUploadSceneJson: (file: File) => Promise<void>;
  onCopySceneJson: () => Promise<void>;
  onPasteSceneJson: () => Promise<void>;
  onOpenJsonEditor: () => void;
  onOpenVectorExport: () => void;
  onToggleUi: () => void;
  /** 3×3 View Projection Matrix, shared parameter sliders, placed 3×3 Matrix Equations, and explicit Graph Expressions. */
  equationsProps: Omit<
    CatastropheEquationsSectionProps,
    'controlCenter' | 'interactionMode' | 'onChangeInteractionMode'
  >;
  particleForceSource: ParticleForceSource;
  onChangeParticleForceSource: (source: ParticleForceSource) => void;
  onOpenWarpSolver?: () => void;
}

function ArrowheadPreviewSvg({
  styleId,
  color = 'currentColor',
  width = 28,
  height = 16,
  className = '',
  rotationDeg = 0,
}: {
  styleId: ArrowheadStyleId;
  color?: string;
  width?: number;
  height?: number;
  className?: string;
  rotationDeg?: number;
}) {
  const geom = getArrowheadSvgGeometry(styleId);
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 28 18"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      style={rotationDeg ? { transform: `rotate(${rotationDeg}deg)` } : undefined}
    >
      <line
        x1="2"
        y1="9"
        x2={geom.shaftX2}
        y2="9"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      {geom.fillPath && <path d={geom.fillPath} fill={color} stroke={color} strokeWidth="0.9" strokeLinejoin="round" />}
      <path
        d={geom.strokePath}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const SHEET_LEGEND: readonly {
  legendKey: keyof CatastropheThemeColors['legend'];
  color: string;
  label: string;
  hint: string;
  arrowKey?: ArrowheadLayerKey;
}[] = [
  {
    legendKey: 'baseFlat',
    color: '#22d3ee',
    label: 'Base flat (∞)',
    hint: 'Base arrows from lines at infinity. Grid is right-side up.',
    arrowKey: 'baseFlat',
  },
  {
    legendKey: 'baseFolded',
    color: '#c761fa',
    label: 'Base folded (∞)',
    hint: 'Base arrows where the sheet has turned over.',
    arrowKey: 'baseFolded',
  },
  {
    legendKey: 'forceField',
    color: '#34d399',
    label: 'Local forces',
    hint: 'Arrows showing the actual local force vector at each position.',
    arrowKey: 'forceField',
  },
  { legendKey: 'doorRim', color: '#f5568c', label: 'Door rim', hint: 'Outline of a shape, the door into another room.' },
  { legendKey: 'crease', color: '#fbbf24', label: 'Crease', hint: 'Curve where the stretch hits zero (det J = 0).' },
  { legendKey: 'otherRoom', color: '#0e7490', label: 'Other room', hint: 'Colored fill. The ray went through a door.' },
];

export function CatastropheSheetLegend({
  arrowheadStyles = DEFAULT_CATASTROPHE_ARROWHEADS,
  legendColors,
}: {
  arrowheadStyles?: CatastropheArrowheadConfig;
  legendColors?: CatastropheThemeColors['legend'];
}) {
  return (
    <div
      aria-label="Sheet legend"
      className="pointer-events-none absolute bottom-4 right-4 z-20 flex max-w-[calc(100%-23rem)] flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-slate-800 bg-[var(--theme-panel)]/94 px-2.5 py-1.5 shadow-lg"
    >
      {SHEET_LEGEND.map((item) => {
        const swatchColor = legendColors ? legendColors[item.legendKey] : item.color;
        return (
          <span
            key={item.label}
            title={item.hint}
            className="flex items-center gap-1 font-mono text-[10px] text-slate-200"
          >
            {item.arrowKey ? (
              <ArrowheadPreviewSvg
                styleId={arrowheadStyles[item.arrowKey]}
                color={swatchColor}
                width={22}
                height={13}
              />
            ) : (
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-sm border border-[var(--theme-swatch-border)]"
                style={{ backgroundColor: swatchColor }}
              />
            )}
            {item.label}
          </span>
        );
      })}
    </div>
  );
}

function formatSigned(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const sign = value < 0 ? '−' : '+';
  return `${sign}${Math.abs(value).toFixed(2)}`;
}

function VectorGlyph({
  x,
  y,
  styleId,
}: {
  x: number;
  y: number;
  styleId: ArrowheadStyleId;
}) {
  const mag = Math.hypot(x, y);
  if (mag < 0.04) {
    return <span className="inline-block h-1.5 w-1.5 rounded-full bg-slate-500" title="Still" />;
  }
  const deg = (Math.atan2(-y, x) * 180) / Math.PI;
  return (
    <ArrowheadPreviewSvg
      styleId={styleId}
      color="currentColor"
      width={28}
      height={16}
      rotationDeg={deg}
    />
  );
}

function sheetStatus(sheet: ProbeSheetSample): string {
  if (!sheet.hasMouths || !sheet.nearestName) return 'No generator on this sheet.';
  const door = sheet.destUniverseName
    ? `Door opens into ${sheet.destUniverseName}.`
    : 'This generator stays in this room.';
  if (sheet.insideShape) return `Inside ${sheet.nearestName}. ${door}`;
  if (sheet.onDoorRim) return `On the door rim of ${sheet.nearestName}. ${door}`;
  return `Outside the doors. Nearest is ${sheet.nearestName}.`;
}

export function CatastropheProbeCard({
  sample,
  axisDomains,
  arrowheadStyle = DEFAULT_CATASTROPHE_ARROWHEADS.probeResult,
  stacked = false,
}: {
  sample: CatastropheProbeSample | null;
  axisDomains: ControlAxisDomains;
  arrowheadStyle?: ArrowheadStyleId;
  stacked?: boolean;
}) {
  return (
    <div
      aria-live="polite"
      className={`pointer-events-none ${
        stacked ? '' : 'absolute right-4 top-4 z-20 '
      }w-72 max-w-[calc(100%-2rem)] rounded-lg border border-fuchsia-500/40 bg-[var(--theme-panel)]/95 p-3 text-slate-100 shadow-2xl`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-fuchsia-200">
          Sheet probe
        </span>
        {sample && (
          <span className="font-mono text-[10px] text-slate-300 tabular-nums">
            {formatAxisValue(simToReal(sample.x, DEFAULT_CALIBRATION_SPAN, axisDomains.x), axisDomains.x)}
            {' · '}
            {formatAxisValue(simToReal(sample.y, DEFAULT_CALIBRATION_SPAN, axisDomains.y), axisDomains.y)}
          </span>
        )}
      </div>

      {!sample ? (
        <p className="pt-2 font-mono text-[10px] leading-relaxed text-slate-400">
          Hover or drag across the picture. Each sheet shows its one shove vector.
        </p>
      ) : (
        <ul className="mt-2 flex max-h-[min(24rem,calc(100vh-8rem))] flex-col gap-2 overflow-y-auto">
          {sample.sheets.map((sheet) => {
            const fieldMeta =
              sheet.nearestField === null
                ? null
                : MOUTH_FIELD_TYPES.find((f) => f.id === sheet.nearestField);
            return (
              <li
                key={sheet.universeId}
                className="rounded border border-slate-800 bg-slate-950/70 px-2 py-1.5"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[10px] font-medium text-slate-100">
                    {sheet.universeId} · {sheet.universeName}
                  </span>
                  {fieldMeta && (
                    <span className="shrink-0 font-mono text-[9px] text-slate-400">
                      {fieldMeta.shortLabel}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-2 text-cyan-200">
                  <VectorGlyph x={sheet.ax} y={sheet.ay} styleId={arrowheadStyle} />
                  <span className="font-mono text-[10px] tabular-nums text-slate-200">
                    {formatSigned(sheet.ax)}, {formatSigned(sheet.ay)}
                  </span>
                </div>
                <p className="mt-1 font-mono text-[9px] leading-snug text-slate-400">
                  {sheetStatus(sheet)}
                </p>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-2 border-t border-slate-800 pt-1.5 font-mono text-[9px] leading-snug text-slate-500">
        One shove per sheet. This point is not a polynomial, so there are no extra roots.
      </p>
    </div>
  );
}

interface LabSliderProps {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  display: string;
  onChange: (value: number) => void;
  accent?: 'cyan' | 'amber';
}

const LabSlider: React.FC<LabSliderProps> = ({
  label,
  min,
  max,
  step,
  value,
  display,
  onChange,
  accent = 'cyan',
}) => (
  <div className="flex flex-col gap-0.5">
    <div className="flex items-center justify-between text-[10px]">
      <span className="font-medium text-slate-300">{label}</span>
      <span
        className={`font-mono tabular-nums ${
          accent === 'amber' ? 'text-amber-300' : 'text-cyan-300'
        }`}
      >
        {display}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className={`h-1.5 w-full cursor-pointer ${
        accent === 'amber' ? 'accent-amber-400' : 'accent-cyan-400'
      }`}
    />
  </div>
);

interface AxisDomainEditorProps {
  axisTitle: string;
  domain: AxisDomain;
  onChange: (next: AxisDomain) => void;
}

const AxisDomainEditor: React.FC<AxisDomainEditorProps> = ({
  axisTitle,
  domain,
  onChange,
}) => {
  const [minText, setMinText] = useState<string>(String(domain.min));
  const [maxText, setMaxText] = useState<string>(String(domain.max));

  useEffect(() => {
    setMinText(String(domain.min));
  }, [domain.min]);

  useEffect(() => {
    setMaxText(String(domain.max));
  }, [domain.max]);

  const countTypedDecimals = (raw: string): number => {
    const dot = raw.indexOf('.');
    if (dot < 0) return 0;
    const frac = raw.slice(dot + 1).replace(/[^0-9]/g, '');
    return Math.min(4, frac.length);
  };

  const commitMin = (raw: string) => {
    setMinText(raw);
    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed)) {
      const decimals = Math.max(
        inferAxisDecimals(parsed, domain.max),
        countTypedDecimals(raw)
      );
      onChange({ ...domain, min: parsed, decimals });
    }
  };

  const commitMax = (raw: string) => {
    setMaxText(raw);
    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed)) {
      const decimals = Math.max(
        inferAxisDecimals(domain.min, parsed),
        countTypedDecimals(raw)
      );
      onChange({ ...domain, max: parsed, decimals });
    }
  };

  return (
    <div className="flex flex-col gap-1 rounded border border-slate-800/80 bg-slate-950/60 p-1.5">
      <span className="font-mono text-[9px] font-semibold uppercase tracking-wider text-slate-400">
        {axisTitle}
      </span>
      <div className="grid grid-cols-[1fr_4.25rem] gap-1">
        <input
          type="text"
          value={domain.label}
          maxLength={28}
          aria-label={`${axisTitle} Label`}
          placeholder="Label"
          onChange={(e) => onChange({ ...domain, label: e.target.value })}
          className="min-w-0 rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 outline-none transition focus:border-cyan-500/70"
        />
        <input
          type="text"
          value={domain.unit}
          maxLength={12}
          aria-label={`${axisTitle} Unit`}
          placeholder="Unit"
          onChange={(e) => onChange({ ...domain, unit: e.target.value })}
          className="min-w-0 rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200 placeholder:text-slate-600 outline-none transition focus:border-cyan-500/70"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label className="flex items-center justify-between gap-1.5 rounded border border-slate-800/90 bg-slate-950 px-1.5 py-0.5 focus-within:border-cyan-500/70">
          <span className="shrink-0 font-mono text-[8.5px] text-slate-400 tabular-nums">
            Sim {WORLD_ANCHOR_MIN.toFixed(1)} → <span className="uppercase text-slate-300">Min</span>
          </span>
          <input
            type="text"
            inputMode="decimal"
            aria-label={`${axisTitle} Min`}
            value={minText}
            onChange={(e) => commitMin(e.target.value)}
            onBlur={() => setMinText(String(domain.min))}
            className="w-20 min-w-0 bg-transparent text-right font-mono text-[10px] text-slate-100 tabular-nums outline-none"
          />
        </label>
        <label className="flex items-center justify-between gap-1.5 rounded border border-slate-800/90 bg-slate-950 px-1.5 py-0.5 focus-within:border-cyan-500/70">
          <span className="shrink-0 font-mono text-[8.5px] text-slate-400 tabular-nums">
            Sim +{WORLD_ANCHOR_MAX.toFixed(1)} → <span className="uppercase text-slate-300">Max</span>
          </span>
          <input
            type="text"
            inputMode="decimal"
            aria-label={`${axisTitle} Max`}
            value={maxText}
            onChange={(e) => commitMax(e.target.value)}
            onBlur={() => setMaxText(String(domain.max))}
            className="w-20 min-w-0 bg-transparent text-right font-mono text-[10px] text-slate-100 tabular-nums outline-none"
          />
        </label>
      </div>
    </div>
  );
};

export const CatastrophePanel: React.FC<CatastrophePanelProps> = ({
  visible,
  graph,
  onChangeGraph,
  activePreset,
  onSelectPreset,
  selectedGeneratorId,
  onSelectGenerator,
  orthoScale,
  onChangeOrthoScale,
  controlCenter,
  onResetControlView,
  gridDensity,
  onChangeGridDensity,
  axisDomains,
  onChangeAxisDomains,
  layers,
  onChangeLayers,
  arrowheadStyles = DEFAULT_CATASTROPHE_ARROWHEADS,
  onChangeArrowheadStyles,
  interactionMode,
  onChangeInteractionMode,
  particlesRunning,
  onToggleParticlesRunning,
  particleCount,
  onSpawnWavefront,
  onClearParticles,
  particleSpeed,
  onChangeParticleSpeed,
  particleDamping,
  onChangeParticleDamping,
  brushRadius,
  onChangeBrushRadius,
  brushStrength,
  onChangeBrushStrength,
  brushFalloff,
  onChangeBrushFalloff,
  paintedCellCount,
  excludedPaintedCellCount,
  totalGridCells,
  onClearPaintedField,
  solverSeedMode,
  onChangeSolverSeedMode,
  solverPace,
  onChangeSolverPace,
  isSolving,
  onToggleSolveField,
  solverFitError,
  solverEvaluations,
  spreadsheetOpen,
  onToggleSpreadsheet,
  onCreateBlankSetup,
  metricState,
  onChangeMetricState,
  mathHudOpen,
  onToggleMathHud,
  onDownloadSceneJson,
  onUploadSceneJson,
  onCopySceneJson,
  onPasteSceneJson,
  onOpenJsonEditor,
  onOpenVectorExport,
  onToggleUi,
  equationsProps,
  particleForceSource,
  onChangeParticleForceSource,
  onOpenWarpSolver,
}) => {
  const isMetricMode = metricState.solverMode === 'metric';
  const activeMetricPreset = getMetricPresetMeta(metricState.metricPreset);
  const [activeArrowheadLayer, setActiveArrowheadLayer] = useState<ArrowheadLayerKey | null>(null);
  const [arrowheadSectionOpen, setArrowheadSectionOpen] = useState<boolean>(true);
  const [jsonStatus, setJsonStatus] = useState<'saved' | 'loaded' | 'copied' | 'pasted' | null>(
    null
  );
  const [jsonUploadError, setJsonUploadError] = useState<string | null>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!jsonStatus) return;
    const timer = window.setTimeout(() => setJsonStatus(null), 1800);
    return () => window.clearTimeout(timer);
  }, [jsonStatus]);

  const handleJsonFileChange = async (file: File) => {
    setJsonUploadError(null);
    try {
      await onUploadSceneJson(file);
      setJsonStatus('loaded');
    } catch (err) {
      setJsonUploadError(
        err instanceof Error ? err.message : 'Failed to load scene JSON file.'
      );
    }
  };

  const handleCopyJson = async () => {
    setJsonUploadError(null);
    try {
      await onCopySceneJson();
      setJsonStatus('copied');
    } catch (err) {
      setJsonUploadError(
        err instanceof Error ? err.message : 'Failed to copy JSON to clipboard.'
      );
    }
  };

  const handlePasteJson = async () => {
    setJsonUploadError(null);
    try {
      await onPasteSceneJson();
      setJsonStatus('pasted');
    } catch (err) {
      setJsonUploadError(
        err instanceof Error ? err.message : 'Failed to paste JSON from clipboard.'
      );
    }
  };

  const selectedGen = useMemo<WormholeEdge | null>(() => {
    if (graph.wormholes.length === 0) return null;
    return (
      graph.wormholes.find((w) => w.id === selectedGeneratorId) ??
      graph.wormholes[0] ??
      null
    );
  }, [graph.wormholes, selectedGeneratorId]);

  const selectedEuler = useMemo<[number, number, number]>(() => {
    if (!selectedGen) return [0, 0, 0];
    return eulerDegFromQuaternion(selectedGen.mouthA.quaternion);
  }, [selectedGen]);

  const updateGenerator = (
    id: string,
    updater: (gen: WormholeEdge) => WormholeEdge
  ) => {
    onChangeGraph({
      ...graph,
      wormholes: graph.wormholes.map((w) => (w.id === id ? updater(w) : w)),
    });
  };

  const handleAddGenerator = (fieldType: MouthFieldType) => {
    const nextGen = createCatastropheGenerator(graph, fieldType);
    onChangeGraph({
      ...graph,
      wormholes: [...graph.wormholes, nextGen],
    });
    onSelectGenerator(nextGen.id);
  };

  const handleDeleteGenerator = (id: string) => {
    const remaining = graph.wormholes.filter((w) => w.id !== id);
    onChangeGraph({
      ...graph,
      wormholes: remaining,
    });
    if (selectedGeneratorId === id) {
      onSelectGenerator(remaining[0]?.id ?? null);
    }
  };

  const updateSelectedPosition = (axis: 0 | 1 | 2, value: number) => {
    if (!selectedGen) return;
    updateGenerator(selectedGen.id, (gen) => {
      const nextPos: [number, number, number] = [...gen.mouthA.position];
      nextPos[axis] = value;
      return {
        ...gen,
        mouthA: { ...gen.mouthA, position: nextPos },
        mouthB: { ...gen.mouthB, position: [...nextPos] },
      };
    });
  };

  const updateSelectedEuler = (axis: 0 | 1 | 2, deg: number) => {
    if (!selectedGen) return;
    const nextEuler: [number, number, number] = [...selectedEuler];
    nextEuler[axis] = deg;
    const q = quaternionFromEulerDeg(nextEuler[0], nextEuler[1], nextEuler[2]);
    updateGenerator(selectedGen.id, (gen) => ({
      ...gen,
      mouthA: { ...gen.mouthA, quaternion: q },
      mouthB: { ...gen.mouthB, quaternion: [...q] },
    }));
  };

  const updateSelectedScale = (axis: 0 | 1 | 2, value: number) => {
    if (!selectedGen) return;
    updateGenerator(selectedGen.id, (gen) => {
      const nextScale: [number, number, number] = [...gen.scale];
      nextScale[axis] = value;
      return { ...gen, scale: nextScale };
    });
  };

  const isPanned =
    Math.abs(controlCenter[0]) > 0.01 ||
    Math.abs(controlCenter[1]) > 0.01 ||
    Math.abs(orthoScale - 4.0) > 0.01;

  const activeFieldMeta =
    MOUTH_FIELD_TYPES.find((f) => f.id === (selectedGen?.fieldType ?? 0)) ??
    MOUTH_FIELD_TYPES[0];

  return (
    <aside
      aria-label="Catastrophe Lab Controls"
      className={`absolute left-4 top-4 z-10 flex max-h-[calc(100%-5.25rem)] w-80 max-w-[calc(100%-2rem)] flex-col gap-3 overflow-y-auto rounded-lg border border-slate-800 bg-[var(--theme-panel)]/95 p-3.5 text-slate-100 transition-all duration-200 ${
        visible
          ? 'translate-x-0 opacity-100'
          : 'pointer-events-none -translate-x-6 opacity-0'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-1.5 border-b border-slate-800 pb-2.5">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="truncate text-xs font-semibold uppercase tracking-wider text-slate-100">
            Catastrophe Lab
          </span>
          <span
            className={`shrink-0 font-mono text-[10px] tabular-nums ${
              isMetricMode ? 'text-emerald-400' : 'text-cyan-400'
            }`}
          >
            {isMetricMode ? 'Metric' : `${graph.wormholes.length} SDF`}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onToggleMathHud}
            className={`flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
              mathHudOpen
                ? 'border-cyan-500/70 bg-cyan-950/60 text-cyan-200'
                : 'border-slate-800 bg-slate-900/90 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
            title="Toggle Live Math Telemetry HUD (Jacobian, metric tensor, and governing equations)"
          >
            <Sigma className="h-3 w-3" />
            <span>HUD</span>
          </button>
          <button
            type="button"
            onClick={onToggleUi}
            className="flex items-center gap-1 whitespace-nowrap rounded border border-slate-800 bg-slate-900/90 px-2 py-0.5 text-[10px] font-medium text-slate-300 transition hover:border-slate-700 hover:text-cyan-200"
            title="Hide interface (Shift)"
          >
            <EyeOff className="h-3 w-3 text-slate-400" />
            <span>Hide</span>
          </button>
        </div>
      </div>

      {/* Scene JSON I/O + Inline Editor Strip */}
      <div className="grid grid-cols-5 gap-1">
        <button
          type="button"
          onClick={() => {
            setJsonUploadError(null);
            onOpenJsonEditor();
          }}
          className="flex min-h-[28px] items-center justify-center gap-1 rounded border border-cyan-500/45 bg-cyan-950/50 px-1.5 py-1 text-[10px] font-semibold text-cyan-100 transition hover:border-cyan-400 hover:bg-cyan-900/60"
          title="Edit Catastrophe Lab scene JSON inline (Tree & Code views)"
        >
          <Code2 className="h-3 w-3 shrink-0 text-cyan-300" />
          <span>Edit</span>
        </button>

        <button
          type="button"
          onClick={() => jsonInputRef.current?.click()}
          className={`flex min-h-[28px] items-center justify-center gap-1 rounded border px-1.5 py-1 text-[10px] font-medium transition ${
            jsonStatus === 'loaded'
              ? 'border-emerald-500/70 bg-emerald-950/60 text-emerald-200'
              : 'border-slate-800 bg-slate-900/90 text-slate-300 hover:border-cyan-500/70 hover:text-cyan-200'
          }`}
          title="Upload a Catastrophe Lab scene JSON file"
        >
          {jsonStatus === 'loaded' ? (
            <Check className="h-3 w-3 shrink-0 text-emerald-300" />
          ) : (
            <Upload className="h-3 w-3 shrink-0 text-cyan-400" />
          )}
          <span>{jsonStatus === 'loaded' ? 'OK' : 'Load'}</span>
        </button>
        <input
          ref={jsonInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleJsonFileChange(file);
            e.target.value = '';
          }}
        />

        <button
          type="button"
          onClick={() => {
            setJsonUploadError(null);
            onDownloadSceneJson();
            setJsonStatus('saved');
          }}
          className={`flex min-h-[28px] items-center justify-center gap-1 rounded border px-1.5 py-1 text-[10px] font-medium transition ${
            jsonStatus === 'saved'
              ? 'border-emerald-500/70 bg-emerald-950/60 text-emerald-200'
              : 'border-slate-800 bg-slate-900/90 text-slate-300 hover:border-cyan-500/70 hover:text-cyan-200'
          }`}
          title="Download complete Catastrophe Lab scene definition as JSON"
        >
          {jsonStatus === 'saved' ? (
            <Check className="h-3 w-3 shrink-0 text-emerald-300" />
          ) : (
            <Download className="h-3 w-3 shrink-0 text-cyan-400" />
          )}
          <span>{jsonStatus === 'saved' ? 'OK' : 'Save'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handlePasteJson()}
          className={`flex min-h-[28px] items-center justify-center gap-1 rounded border px-1.5 py-1 text-[10px] font-medium transition ${
            jsonStatus === 'pasted'
              ? 'border-emerald-500/70 bg-emerald-950/60 text-emerald-200'
              : 'border-slate-800 bg-slate-900/90 text-slate-300 hover:border-cyan-500/70 hover:text-cyan-200'
          }`}
          title="Paste Catastrophe Lab scene JSON from clipboard"
        >
          {jsonStatus === 'pasted' ? (
            <Check className="h-3 w-3 shrink-0 text-emerald-300" />
          ) : (
            <ClipboardPaste className="h-3 w-3 shrink-0 text-cyan-400" />
          )}
          <span>{jsonStatus === 'pasted' ? 'OK' : 'Paste'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleCopyJson()}
          className={`flex min-h-[28px] items-center justify-center gap-1 rounded border px-1.5 py-1 text-[10px] font-medium transition ${
            jsonStatus === 'copied'
              ? 'border-emerald-500/70 bg-emerald-950/60 text-emerald-200'
              : 'border-slate-800 bg-slate-900/90 text-slate-300 hover:border-cyan-500/70 hover:text-cyan-200'
          }`}
          title="Copy Catastrophe Lab scene JSON to clipboard"
        >
          {jsonStatus === 'copied' ? (
            <Check className="h-3 w-3 shrink-0 text-emerald-300" />
          ) : (
            <ClipboardCopy className="h-3 w-3 shrink-0 text-cyan-400" />
          )}
          <span>{jsonStatus === 'copied' ? 'OK' : 'Copy'}</span>
        </button>
      </div>

      <button
        type="button"
        onClick={() => {
          setJsonUploadError(null);
          onOpenVectorExport();
        }}
        title="Export current view as editable raw vector SVG layers (distorted wireframe grid, folds, vectors, rings)"
        className="flex min-h-[30px] w-full items-center justify-center gap-1.5 rounded border border-cyan-500/45 bg-cyan-950/50 px-2.5 py-1 text-[10.5px] font-semibold text-cyan-100 transition hover:border-cyan-400 hover:bg-cyan-900/65"
      >
        <Layers className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
        <span>Export Vector Layers (SVG)</span>
      </button>

      {jsonUploadError && (
        <div className="flex items-start justify-between gap-2 rounded border border-rose-500/50 bg-rose-950/75 px-2.5 py-1.5 text-[10.5px] text-rose-100">
          <span className="leading-snug">{jsonUploadError}</span>
          <button
            type="button"
            onClick={() => setJsonUploadError(null)}
            aria-label="Dismiss upload error"
            className="shrink-0 text-rose-300 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Top-Level Solver Pipeline Switcher: SDF Mode vs Formal Metric Mode */}
      <div
        role="tablist"
        aria-label="Catastrophe Lab Solver Mode"
        className="grid grid-cols-2 gap-1 rounded border border-slate-800/90 bg-slate-950/90 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={!isMetricMode}
          onClick={() =>
            onChangeMetricState({
              ...metricState,
              solverMode: 'sdf',
            })
          }
          className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded px-2 py-1 text-[10px] font-semibold transition ${
            !isMetricMode
              ? 'bg-cyan-950/80 text-cyan-100 ring-1 ring-inset ring-cyan-500/70'
              : 'text-slate-400 hover:bg-slate-900/80 hover:text-slate-200'
          }`}
          title="3D Signed Distance Field raymarching, fold generators, brush grooming, and inverse solver"
        >
          <span>SDF Mode</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={isMetricMode}
          onClick={() =>
            onChangeMetricState({
              ...metricState,
              solverMode: 'metric',
            })
          }
          className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded px-2 py-1 text-[10px] font-semibold transition ${
            isMetricMode
              ? 'bg-emerald-950/80 text-emerald-100 ring-1 ring-inset ring-emerald-500/70'
              : 'text-slate-400 hover:bg-slate-900/80 hover:text-slate-200'
          }`}
          title="Formal Riemannian metric pipeline (Phase 1: clean flat Euclidean reference manifold)"
        >
          <span>Metric Mode</span>
        </button>
      </div>

      {isMetricMode ? (
        <>
          {/* Phase 1 Metric Presets */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Metric Manifold
              </span>
              <span className="font-mono text-[9px] text-emerald-300/90">
                Phase 1 · Analytical
              </span>
            </div>
            <div className="flex flex-col gap-1">
              {METRIC_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    onChangeMetricState({
                      ...metricState,
                      metricPreset: preset.id,
                    })
                  }
                  className={`flex flex-col gap-0.5 rounded border px-2.5 py-1.5 text-left transition ${
                    metricState.metricPreset === preset.id
                      ? 'border-emerald-500/80 bg-emerald-950/50 text-emerald-100'
                      : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700 hover:text-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold">{preset.label}</span>
                    <span className="font-mono text-[9px] text-emerald-300">
                      {preset.shortLabel}
                    </span>
                  </div>
                  <span className="font-mono text-[9px] text-slate-400">
                    {preset.lineElement} · {preset.metricFormula}
                  </span>
                </button>
              ))}
            </div>
            <p className="rounded border border-slate-800/80 bg-slate-950/70 px-2 py-1.5 font-mono text-[9px] leading-relaxed text-slate-400">
              {activeMetricPreset.description}
            </p>
          </div>

          {/* Metric Reference Pin */}
          <div className="flex flex-col gap-1.5 border-t border-slate-800/90 pt-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Reference Pin (x₀, y₀)
              </span>
              {(Math.abs(metricState.priorPin[0]) > 0.001 ||
                Math.abs(metricState.priorPin[1]) > 0.001) && (
                <button
                  type="button"
                  onClick={() =>
                    onChangeMetricState({
                      ...metricState,
                      priorPin: [0, 0],
                    })
                  }
                  className="flex items-center gap-1 whitespace-nowrap font-mono text-[9px] text-emerald-400 transition hover:text-emerald-200"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  <span>Origin</span>
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex items-center justify-between gap-1 rounded border border-slate-800 bg-slate-950/90 px-2 py-1">
                <span className="font-mono text-[9px] text-slate-400">x₀</span>
                <input
                  type="number"
                  step={0.25}
                  min={-12}
                  max={12}
                  value={Number(metricState.priorPin[0].toFixed(2))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (!Number.isFinite(v)) return;
                    onChangeMetricState({
                      ...metricState,
                      priorPin: [Math.max(-12, Math.min(12, v)), metricState.priorPin[1]],
                    });
                  }}
                  className="w-16 bg-transparent text-right font-mono text-[10px] text-slate-100 tabular-nums outline-none"
                />
              </label>
              <label className="flex items-center justify-between gap-1 rounded border border-slate-800 bg-slate-950/90 px-2 py-1">
                <span className="font-mono text-[9px] text-slate-400">y₀</span>
                <input
                  type="number"
                  step={0.25}
                  min={-12}
                  max={12}
                  value={Number(metricState.priorPin[1].toFixed(2))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (!Number.isFinite(v)) return;
                    onChangeMetricState({
                      ...metricState,
                      priorPin: [metricState.priorPin[0], Math.max(-12, Math.min(12, v))],
                    });
                  }}
                  className="w-16 bg-transparent text-right font-mono text-[10px] text-slate-100 tabular-nums outline-none"
                />
              </label>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Quick Workspace Actions: Data Grid & New Blank Setup */}
          <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={onToggleSpreadsheet}
          className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded border px-2 py-1.5 text-[10px] font-semibold transition ${
            spreadsheetOpen
              ? 'border-cyan-400/90 bg-cyan-950/70 text-cyan-100'
              : 'border-slate-700/90 bg-slate-900/90 text-slate-200 hover:border-cyan-500/70 hover:text-cyan-100'
          }`}
          title="Open spreadsheet datagrid for all fold generators and Control Space (screen & adjusted coordinates)"
        >
          <Table2 className="h-3 w-3 shrink-0 text-cyan-300" />
          <span>{spreadsheetOpen ? 'Hide Data Grid' : 'Data Grid'}</span>
        </button>

        <button
          type="button"
          onClick={onCreateBlankSetup}
          className="flex items-center justify-center gap-1.5 whitespace-nowrap rounded border border-slate-700/90 bg-slate-900/90 px-2 py-1.5 text-[10px] font-semibold text-slate-200 transition hover:border-amber-400/70 hover:text-amber-100"
          title="Start a clean blank setup with 0 generators and reset Control Space"
        >
          <FilePlus2 className="h-3 w-3 shrink-0 text-amber-300" />
          <span>New Blank</span>
        </button>
      </div>

      {/* Presets */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Manifold Presets
          </span>
          <span className="font-mono text-[9px] text-slate-500">
            {activePreset === 'custom' ? 'Modified' : 'Calibrated'}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1">
          {CATASTROPHE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelectPreset(preset.id)}
              title={`${preset.description} (${preset.xAxis.label} ${formatAxisValue(preset.xAxis.min, preset.xAxis)}–${formatAxisValue(preset.xAxis.max, preset.xAxis)} × ${preset.yAxis.label} ${formatAxisValue(preset.yAxis.min, preset.yAxis)}–${formatAxisValue(preset.yAxis.max, preset.yAxis)})`}
              className={`truncate whitespace-nowrap rounded border px-2 py-1 text-left text-[10px] font-medium transition ${
                activePreset === preset.id
                  ? 'border-cyan-500/80 bg-cyan-950/60 text-cyan-100'
                  : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700 hover:text-slate-100'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Vector Brush & Inverse SDF Solver */}
      <div className="flex flex-col gap-2 border-t border-slate-800/90 pt-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Vector Brush &amp; Solver
          </span>
          <span className="font-mono text-[9px] text-pink-300 tabular-nums">
            {paintedCellCount}/{totalGridCells}
            {excludedPaintedCellCount > 0 ? (
              <span className="text-rose-400/90"> (+{excludedPaintedCellCount} excl)</span>
            ) : (
              ' cells'
            )}
          </span>
        </div>

        {/* Control-plane tools: pan, fire, brush, sheet probe, place equation */}
        <div className="grid grid-cols-5 gap-1">
          <button
            type="button"
            onClick={() => onChangeInteractionMode('pan')}
            className={`flex items-center justify-center gap-0.5 whitespace-nowrap rounded border px-1 py-1 text-[9.5px] font-medium transition ${
              interactionMode === 'pan'
                ? 'border-cyan-500/80 bg-cyan-950/60 text-cyan-100'
                : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
            title="Drag viewport to pan, or drag any equation origin reticle"
          >
            <Hand className="h-3 w-3 shrink-0" />
            <span>Pan</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeInteractionMode('fire')}
            className={`flex items-center justify-center gap-0.5 whitespace-nowrap rounded border px-1 py-1 text-[9.5px] font-medium transition ${
              interactionMode === 'fire'
                ? 'border-amber-400/90 bg-amber-950/60 text-amber-100'
                : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
            title="Click to drop a particle, or drag to slingshot with velocity"
          >
            <Crosshair className="h-3 w-3 shrink-0" />
            <span>Fire</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeInteractionMode('brush')}
            className={`flex items-center justify-center gap-0.5 whitespace-nowrap rounded border px-1 py-1 text-[9.5px] font-medium transition ${
              interactionMode === 'brush'
                ? 'border-pink-400/90 bg-pink-950/60 text-pink-100'
                : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
            title="Drag anywhere on the visible canvas to groom target vectors (outside [-4, +4] is excluded from solver)"
          >
            <Brush className="h-3 w-3 shrink-0" />
            <span>Brush</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeInteractionMode('probe')}
            className={`flex items-center justify-center gap-0.5 whitespace-nowrap rounded border px-1 py-1 text-[9.5px] font-medium transition ${
              interactionMode === 'probe'
                ? 'border-fuchsia-400/90 bg-fuchsia-950/60 text-fuchsia-100'
                : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
            title="Hover or drag to read the shove vector on every sheet"
          >
            <Pipette className="h-3 w-3 shrink-0" />
            <span>Probe</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeInteractionMode('place-equation')}
            className={`flex items-center justify-center gap-0.5 whitespace-nowrap rounded border px-1 py-1 text-[9.5px] font-medium transition ${
              interactionMode === 'place-equation'
                ? 'border-emerald-400/90 bg-emerald-950/60 text-emerald-100'
                : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
            title="Click anywhere on the canvas to place a new 3×3 matrix equation with its own origin"
          >
            <MapPin className="h-3 w-3 shrink-0" />
            <span>Eq</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <LabSlider
            label="Brush Radius"
            min={0.5}
            max={3.0}
            step={0.05}
            value={brushRadius}
            display={brushRadius.toFixed(2)}
            onChange={onChangeBrushRadius}
          />
          <LabSlider
            label="Brush Strength"
            min={0.1}
            max={1.0}
            step={0.05}
            value={brushStrength}
            display={`${Math.round(brushStrength * 100)}%`}
            accent="amber"
            onChange={onChangeBrushStrength}
          />
        </div>

        {/* Blender-Style Brush Falloff Profile */}
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 font-mono text-[9px] uppercase tracking-wider text-slate-400">
            Brush Falloff
          </span>
          <select
            value={brushFalloff}
            aria-label="Brush Falloff"
            onChange={(e) =>
              onChangeBrushFalloff(e.target.value as BrushFalloffProfile)
            }
            className="min-w-0 flex-1 rounded border border-slate-800 bg-slate-950 px-2 py-1 font-mono text-[10px] text-pink-200 outline-none transition focus:border-pink-400/70"
          >
            {BRUSH_FALLOFF_PROFILES.map((p) => (
              <option key={p.id} value={p.id} title={p.description}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        {interactionMode === 'brush' && (
          <p className="font-mono text-[8.5px] leading-snug text-slate-500">
            Scroll: radius · Shift+Scroll: strength · Ctrl+Scroll: zoom
          </p>
        )}

        {/* Solver Pace Control */}
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 font-mono text-[9px] uppercase tracking-wider text-slate-400">
            Solver Pace
          </span>
          <div className="grid flex-1 grid-cols-3 gap-1">
            {SOLVER_PACE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeSolverPace(opt.id)}
                className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-[9.5px] font-medium transition ${
                  solverPace === opt.id
                    ? 'border-cyan-400/80 bg-cyan-950/60 text-cyan-100'
                    : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
                title={`${opt.label}: ${opt.initialBudget}→${opt.targetBudget} trials/frame, smooth damping ${opt.smoothSpeed}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Solver Seed Strategy */}
        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={() => onChangeSolverSeedMode('optimize-existing')}
            disabled={isSolving}
            className={`truncate whitespace-nowrap rounded border px-1.5 py-1 text-[9.5px] font-medium transition disabled:opacity-50 ${
              solverSeedMode === 'optimize-existing'
                ? 'border-cyan-500/70 bg-cyan-950/50 text-cyan-100'
                : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
            title="Optimize the current SDF generators in place"
          >
            Optimize Existing
          </button>
          <button
            type="button"
            onClick={() => onChangeSolverSeedMode('auto-seed')}
            disabled={isSolving}
            className={`truncate whitespace-nowrap rounded border px-1.5 py-1 text-[9.5px] font-medium transition disabled:opacity-50 ${
              solverSeedMode === 'auto-seed'
                ? 'border-pink-400/80 bg-pink-950/50 text-pink-100'
                : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
            title="Auto-seed 1 Attractor, 1 Repeller, and 1 Cusp/Fold around painted vectors before solving"
          >
            Auto-Seed 3 Shapes
          </button>
        </div>

        {/* Solve / Stop + Clear Painted Field */}
        <div className="grid grid-cols-[1fr_auto] gap-1">
          <button
            type="button"
            onClick={onToggleSolveField}
            disabled={!isSolving && paintedCellCount === 0}
            className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded border px-2 py-1 text-[10px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
              isSolving
                ? 'border-rose-400/90 bg-rose-950/70 text-rose-100 hover:border-rose-300'
                : 'border-pink-400/80 bg-pink-950/55 text-pink-100 hover:border-pink-300 hover:bg-pink-900/55'
            }`}
            title={
              isSolving
                ? 'Stop live inverse SDF optimization'
                : 'Run live simulated annealing to fit 3D SDFs to the painted vectors'
            }
          >
            {isSolving ? (
              <>
                <Square className="h-2.5 w-2.5 fill-current" />
                <span>Stop Solver</span>
              </>
            ) : (
              <>
                <Cpu className="h-3 w-3 shrink-0" />
                <span>Solve Field</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClearPaintedField}
            disabled={paintedCellCount === 0 && excludedPaintedCellCount === 0 && !isSolving}
            className="flex items-center justify-center gap-1 whitespace-nowrap rounded border border-slate-800 bg-slate-900/80 px-2 py-1 text-[10px] font-medium text-slate-300 transition hover:border-slate-700 hover:text-rose-300 disabled:opacity-40"
            title="Clear painted target vector grid"
          >
            <Trash2 className="h-3 w-3 shrink-0" />
            <span>Clear</span>
          </button>
        </div>

        {(solverFitError !== null || isSolving) && (
          <div className="flex items-center justify-between rounded border border-slate-800/80 bg-slate-950/80 px-2 py-1 font-mono text-[9.5px] tabular-nums">
            <span className="text-slate-400">
              Fit Error <span className="text-slate-500">(MSE)</span>
            </span>
            <span className="flex items-center gap-2">
              <span className={isSolving ? 'text-pink-300' : 'text-emerald-300'}>
                {solverFitError !== null ? solverFitError.toFixed(4) : '—'}
              </span>
              <span className="text-slate-500">{solverEvaluations} evals</span>
            </span>
          </div>
        )}
      </div>

      {/* Particle Probes & Emitter */}
      <div className="flex flex-col gap-2 border-t border-slate-800/90 pt-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Particle Probes
          </span>
          <span className="font-mono text-[9px] text-cyan-400 tabular-nums">
            {particleCount} active
          </span>
        </div>

        <div className="grid grid-cols-[1fr_auto_auto] gap-1">
          <button
            type="button"
            onClick={onSpawnWavefront}
            className="flex items-center justify-center gap-1.5 whitespace-nowrap rounded border border-cyan-500/60 bg-cyan-950/45 px-2 py-1 text-[10px] font-medium text-cyan-100 transition hover:border-cyan-400 hover:bg-cyan-900/50"
            title="Spawn 24 evenly spaced particles across the control plane (alternates line & ring)"
          >
            <Waves className="h-3 w-3 shrink-0 text-cyan-300" />
            <span>Wavefront Burst</span>
          </button>

          <button
            type="button"
            onClick={onToggleParticlesRunning}
            className={`flex items-center justify-center rounded border px-2 py-1 text-[10px] font-medium transition ${
              particlesRunning
                ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-600'
                : 'border-amber-500/70 bg-amber-950/50 text-amber-200 hover:border-amber-400'
            }`}
            title={particlesRunning ? 'Pause particle simulation' : 'Resume particle simulation'}
            aria-label={particlesRunning ? 'Pause particles' : 'Play particles'}
          >
            {particlesRunning ? (
              <Pause className="h-3 w-3" />
            ) : (
              <Play className="h-3 w-3" />
            )}
          </button>

          <button
            type="button"
            onClick={onClearParticles}
            disabled={particleCount === 0}
            className="flex items-center justify-center rounded border border-slate-800 bg-slate-900/80 px-2 py-1 text-[10px] font-medium text-slate-400 transition hover:border-slate-700 hover:text-rose-300 disabled:opacity-40"
            title="Clear all particles"
            aria-label="Clear particles"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <LabSlider
            label="Speed"
            min={0.25}
            max={2.5}
            step={0.05}
            value={particleSpeed}
            display={`${particleSpeed.toFixed(2)}×`}
            onChange={onChangeParticleSpeed}
          />
          <LabSlider
            label="Damping"
            min={0.05}
            max={2.5}
            step={0.05}
            value={particleDamping}
            display={particleDamping.toFixed(2)}
            accent="amber"
            onChange={onChangeParticleDamping}
          />
        </div>

        {/* Particle force source when Matrix Equations coexist with SDF shapes */}
        <div className="flex items-center justify-between gap-1.5 pt-0.5 text-[9.5px]">
          <span className="font-medium text-slate-400">Field Source</span>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: 'combined', label: 'Both' },
                { id: 'sdf-only', label: 'SDF' },
                { id: 'equations-only', label: 'Eqs' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeParticleForceSource(opt.id)}
                className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-[9px] font-medium transition ${
                  particleForceSource === opt.id
                    ? 'border-cyan-500/80 bg-cyan-950/60 text-cyan-100'
                    : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>
        </>
      )}

      {/* 3×3 View Projection Matrix, Auto-Detected Parameters, Placed 3×3 Matrix Equations & Graph Expressions */}
      <CatastropheEquationsSection
        {...equationsProps}
        controlCenter={controlCenter}
        interactionMode={interactionMode}
        onChangeInteractionMode={onChangeInteractionMode}
      />

      {/* Visual Layers */}
      <div className="flex flex-col gap-1.5 border-t border-slate-800/90 pt-2.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Visual Layers
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() =>
              onChangeLayers({ ...layers, cartesianGrid: !layers.cartesianGrid })
            }
            className={`flex items-center gap-1.5 whitespace-nowrap rounded border px-2 py-1.5 text-[10px] font-medium transition ${
              layers.cartesianGrid
                ? 'border-cyan-500/70 bg-cyan-950/50 text-cyan-100'
                : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
          >
            <Grid className="h-3 w-3 shrink-0" />
            <span>Cartesian Grid</span>
          </button>

          {isMetricMode ? (
            <button
              type="button"
              onClick={() =>
                onChangeMetricState({
                  ...metricState,
                  showDistanceRings: !metricState.showDistanceRings,
                })
              }
              className={`flex items-center gap-1.5 whitespace-nowrap rounded border px-2 py-1.5 text-[10px] font-medium transition ${
                metricState.showDistanceRings
                  ? 'border-emerald-500/70 bg-emerald-950/50 text-emerald-100'
                  : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
              title="Toggle concentric Euclidean distance rings and radial straight geodesics around the reference pin"
            >
              <Crosshair className="h-3 w-3 shrink-0" />
              <span>Distance Rings</span>
            </button>
          ) : (
            <>

          <button
            type="button"
            onClick={() =>
              onChangeLayers({
                ...layers,
                displacementVectors: !layers.displacementVectors,
              })
            }
            className={`flex items-center gap-1.5 whitespace-nowrap rounded border px-2 py-1.5 text-[10px] font-medium transition ${
              layers.displacementVectors
                ? 'border-cyan-500/70 bg-cyan-950/50 text-cyan-100'
                : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
            title="Base raymarched displacement vectors from lines at infinity in each world"
          >
            <MoveUpRight className="h-3 w-3 shrink-0" />
            <span>Base Flow (∞)</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeLayers({
                ...layers,
                forceVectors: !layers.forceVectors,
              })
            }
            className={`flex items-center gap-1.5 whitespace-nowrap rounded border px-2 py-1.5 text-[10px] font-medium transition ${
              layers.forceVectors
                ? 'border-emerald-500/75 bg-emerald-950/50 text-emerald-100'
                : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
            title="Actual summed local force vectors evaluated at each control-plane position"
          >
            <Compass className="h-3 w-3 shrink-0" />
            <span>Local Forces</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeLayers({
                ...layers,
                bifurcationFolds: !layers.bifurcationFolds,
              })
            }
            className={`flex items-center gap-1.5 whitespace-nowrap rounded border px-2 py-1.5 text-[10px] font-medium transition ${
              layers.bifurcationFolds
                ? 'border-amber-500/80 bg-amber-950/50 text-amber-100'
                : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
          >
            <Sparkles className="h-3 w-3 shrink-0" />
            <span>Folds (det J=0)</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeLayers({ ...layers, phaseRegimes: !layers.phaseRegimes })
            }
            className={`flex items-center gap-1.5 whitespace-nowrap rounded border px-2 py-1.5 text-[10px] font-medium transition ${
              layers.phaseRegimes
                ? 'border-cyan-500/70 bg-cyan-950/50 text-cyan-100'
                : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
          >
            <Layers className="h-3 w-3 shrink-0" />
            <span>Phase Regimes</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeLayers({ ...layers, calcBoundary: !layers.calcBoundary })
            }
            className={`flex items-center justify-between gap-1.5 whitespace-nowrap rounded border px-2 py-1.5 text-[10px] font-medium transition ${
              layers.calcBoundary
                ? 'border-rose-500/70 bg-rose-950/40 text-rose-100'
                : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
            title="Show or hide the dashed red calculation bounding box [-4, +4] marking what is excluded from solving"
          >
            <span className="flex items-center gap-1.5 truncate">
              <Scan className="h-3 w-3 shrink-0" />
              <span className="truncate">Calc Bounds</span>
            </span>
            <span className="font-mono text-[8.5px] opacity-75">±4</span>
          </button>
            </>
          )}
        </div>
      </div>

      {/* Per-Layer STIXGeneral Arrowhead Customization (SDF Mode only) */}
      {!isMetricMode && (
      <div className="flex flex-col gap-1.5 border-t border-slate-800/90 pt-2.5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setArrowheadSectionOpen((prev) => !prev)}
            className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 transition hover:text-slate-200"
          >
            {arrowheadSectionOpen ? (
              <ChevronDown className="h-3 w-3 text-slate-500" />
            ) : (
              <ChevronRight className="h-3 w-3 text-slate-500" />
            )}
            <span>Arrowhead Styles</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeArrowheadStyles({ ...DEFAULT_CATASTROPHE_ARROWHEADS })}
            className="flex items-center gap-1 whitespace-nowrap font-mono text-[9px] text-slate-400 transition hover:text-cyan-300"
            title="Reset all vector layer arrowheads to defaults"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            <span>Reset</span>
          </button>
        </div>

        {arrowheadSectionOpen && (
          <div className="flex flex-col gap-1">
            {ARROWHEAD_LAYER_META.map((layer) => {
              const currentId = arrowheadStyles[layer.key];
              const currentMeta = getArrowheadMeta(currentId);
              const isExpanded = activeArrowheadLayer === layer.key;
              return (
                <div
                  key={layer.key}
                  className={`rounded border transition ${
                    isExpanded
                      ? 'border-cyan-500/60 bg-slate-950/90'
                      : 'border-slate-800/80 bg-slate-900/45'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setActiveArrowheadLayer(isExpanded ? null : layer.key)
                    }
                    title={layer.hint}
                    className="flex w-full items-center justify-between gap-2 px-2 py-1 text-left transition hover:bg-slate-800/40"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: layer.swatch }}
                      />
                      <span className="truncate text-[10px] font-medium text-slate-200">
                        {layer.label}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <span className="font-mono text-[9px] text-slate-400">
                        {currentMeta.shortLabel}
                      </span>
                      <span className="flex items-center justify-center rounded border border-slate-700/80 bg-slate-950 px-1 py-0.5">
                        <ArrowheadPreviewSvg
                          styleId={currentId}
                          color={layer.swatch}
                          width={24}
                          height={14}
                        />
                      </span>
                    </span>
                  </button>

                  {isExpanded && (
                    <div className="flex flex-col gap-1.5 border-t border-slate-800/80 px-2 py-2">
                      {([1, 2, 3] as const).map((rowNum) => {
                        const rowStyles = ARROWHEAD_STYLES.filter((s) => s.row === rowNum);
                        return (
                          <div
                            key={rowNum}
                            className={`grid gap-1 ${
                              rowStyles.length === 4 ? 'grid-cols-4' : 'grid-cols-5'
                            }`}
                          >
                            {rowStyles.map((style) => {
                              const selected = currentId === style.id;
                              return (
                                <button
                                  key={style.id}
                                  type="button"
                                  onClick={() => {
                                    onChangeArrowheadStyles({
                                      ...arrowheadStyles,
                                      [layer.key]: style.id,
                                    });
                                  }}
                                  title={`${style.label} (${style.glyph})`}
                                  className={`flex flex-col items-center justify-center gap-0.5 rounded border px-1 py-1 transition ${
                                    selected
                                      ? 'border-cyan-400 bg-cyan-950/65 text-cyan-50 shadow-sm'
                                      : 'border-slate-800 bg-slate-900/75 text-slate-300 hover:border-slate-600 hover:bg-slate-800/80'
                                  }`}
                                >
                                  <ArrowheadPreviewSvg
                                    styleId={style.id}
                                    color={selected ? layer.swatch : 'currentColor'}
                                    width={26}
                                    height={15}
                                  />
                                  <span className="w-full truncate text-center font-mono text-[7.5px] leading-none text-slate-400">
                                    {style.shortLabel}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {/* Control Space */}
      <div className="flex flex-col gap-2 border-t border-slate-800/90 pt-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Control Space
          </span>
          {isPanned && (
            <button
              type="button"
              onClick={onResetControlView}
              className="flex items-center gap-1 whitespace-nowrap font-mono text-[9px] text-cyan-400 transition hover:text-cyan-200"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              <span>Reset View</span>
            </button>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <AxisDomainEditor
            axisTitle="X Variable"
            domain={axisDomains.x}
            onChange={(nextX) => onChangeAxisDomains({ ...axisDomains, x: nextX })}
          />
          <AxisDomainEditor
            axisTitle="Y Variable"
            domain={axisDomains.y}
            onChange={(nextY) => onChangeAxisDomains({ ...axisDomains, y: nextY })}
          />
        </div>

        <LabSlider
          label="Viewport Zoom (Ortho Span)"
          min={1.2}
          max={9.0}
          step={0.05}
          value={orthoScale}
          display={`±${orthoScale.toFixed(2)}`}
          onChange={onChangeOrthoScale}
        />

        <p className="font-mono text-[8.5px] leading-snug text-slate-500">
          Min/Max stay anchored to the fixed Sim [-4.0, +4.0] chart box while panning or zooming.
        </p>

        <LabSlider
          label="Cartesian Grid Density"
          min={0.5}
          max={4.0}
          step={0.1}
          value={gridDensity}
          display={`${gridDensity.toFixed(1)} /u`}
          onChange={onChangeGridDensity}
        />
      </div>

      {/* Fold Generators (SDFs — SDF Mode only) */}
      {!isMetricMode && (
      <div className="flex flex-col gap-2 border-t border-slate-800/90 pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Fold Generators
          </span>
          <div className="flex flex-wrap items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => handleAddGenerator(1)}
              className="flex items-center gap-0.5 whitespace-nowrap rounded border border-amber-500/50 bg-amber-950/40 px-1.5 py-0.5 text-[9px] font-medium text-amber-200 transition hover:border-amber-400"
              title="Add Cusp / Fold Shear generator"
            >
              <Plus className="h-2.5 w-2.5" />
              <span>Cusp</span>
            </button>
            <button
              type="button"
              onClick={() => handleAddGenerator(2)}
              className="flex items-center gap-0.5 whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[9px] font-medium text-slate-200 transition hover:border-cyan-500/60"
              title="Add Repeller / Barrier generator"
            >
              <Plus className="h-2.5 w-2.5" />
              <span>Barrier</span>
            </button>
            <button
              type="button"
              onClick={() => handleAddGenerator(0)}
              className="flex items-center gap-0.5 whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[9px] font-medium text-slate-200 transition hover:border-cyan-500/60"
              title="Add Attractor / Sink generator"
            >
              <Plus className="h-2.5 w-2.5" />
              <span>Sink</span>
            </button>
            {onOpenWarpSolver && (
              <button
                type="button"
                onClick={onOpenWarpSolver}
                className="flex items-center gap-0.5 whitespace-nowrap rounded border border-cyan-500/55 bg-cyan-950/40 px-1.5 py-0.5 text-[9px] font-medium text-cyan-200 transition hover:border-cyan-400 hover:text-cyan-100"
                title="Sketch a space warp with point pins to fit an SDF generator"
              >
                <Plus className="h-2.5 w-2.5" />
                <MoveUpRight className="h-2.5 w-2.5 text-cyan-300" />
                <span>From Warp</span>
              </button>
            )}
          </div>
        </div>

        {graph.wormholes.length === 0 ? (
          <p className="font-mono text-[10px] leading-relaxed text-slate-500">
            No active generators — control plane is flat (det J = 1.00). Add a
            Cusp, Barrier, or Sink above.
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            {graph.wormholes.map((gen) => {
              const isSelected = selectedGen?.id === gen.id;
              const ft = gen.fieldType ?? 0;
              const fieldCode = ft === 1 ? 'CUSP' : ft === 2 ? 'BARR' : 'SINK';
              return (
                <div
                  key={gen.id}
                  className={`flex items-center justify-between gap-1 rounded border px-2 py-1 text-[10px] transition ${
                    isSelected
                      ? 'border-cyan-500/80 bg-cyan-950/40 text-slate-100'
                      : 'border-slate-800/90 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectGenerator(gen.id)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    <span
                      className={`font-mono text-[9px] font-semibold ${
                        ft === 1
                          ? 'text-amber-300'
                          : ft === 2
                            ? 'text-rose-300'
                            : 'text-cyan-300'
                      }`}
                    >
                      {fieldCode}
                    </span>
                    <span className="truncate font-medium">{gen.name}</span>
                    <span className="ml-auto shrink-0 font-mono text-[9px] text-slate-500 tabular-nums">
                      →{gen.mouthB.universeId}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteGenerator(gen.id)}
                    className="rounded p-0.5 text-slate-500 transition hover:bg-slate-800 hover:text-rose-300"
                    title="Remove generator"
                    aria-label={`Remove ${gen.name}`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {graph.wormholes.length > 0 && (
          <p className="font-mono text-[8.5px] leading-snug text-slate-500">
            Click &amp; drag generator handles on canvas in Pan mode to select or move.
          </p>
        )}

        {/* Selected Generator Inspector */}
        {selectedGen && (
          <div className="flex flex-col gap-2.5 border-t border-slate-800/70 pt-2.5">
            {/* Generator Name */}
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                Name
              </span>
              <input
                type="text"
                value={selectedGen.name}
                maxLength={32}
                aria-label="Generator Name"
                placeholder="Generator name"
                onChange={(e) =>
                  updateGenerator(selectedGen.id, (gen) => ({
                    ...gen,
                    name: e.target.value,
                  }))
                }
                className="min-w-0 flex-1 rounded border border-slate-800 bg-slate-950 px-2 py-1 font-mono text-[10px] text-slate-100 placeholder:text-slate-600 outline-none transition focus:border-cyan-500/70"
              />
            </div>

            {/* Field Potential Mode */}
            <div className="flex flex-col gap-1">
              <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                Potential Field
              </span>
              <div className="grid grid-cols-3 gap-1">
                {MOUTH_FIELD_TYPES.map((ft) => {
                  const active = (selectedGen.fieldType ?? 0) === ft.id;
                  return (
                    <button
                      key={ft.id}
                      type="button"
                      onClick={() =>
                        updateGenerator(selectedGen.id, (gen) => ({
                          ...gen,
                          fieldType: ft.id,
                        }))
                      }
                      title={ft.description}
                      className={`whitespace-nowrap rounded border px-1.5 py-1 text-[10px] font-medium transition ${
                        active
                          ? ft.id === 1
                            ? 'border-amber-400/90 bg-amber-950/60 text-amber-100'
                            : 'border-cyan-400/80 bg-cyan-950/60 text-cyan-100'
                          : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      {ft.shortLabel}
                    </button>
                  );
                })}
              </div>
              <p className="text-[9px] leading-snug text-slate-500">
                {activeFieldMeta.description}
              </p>
            </div>

            {/* SDF Geometry */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                  SDF Geometry
                </span>
                <span className="font-mono text-[9px] text-slate-500">
                  {WORMHOLE_SHAPES[selectedGen.shape]?.category ?? 'Core'} ·{' '}
                  {selectedGen.shape + 1}/{WORMHOLE_SHAPES.length}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Previous SDF geometry"
                  onClick={() =>
                    updateGenerator(selectedGen.id, (gen) => ({
                      ...gen,
                      shape: ((gen.shape - 1 + WORMHOLE_SHAPES.length) %
                        WORMHOLE_SHAPES.length) as WormholeShapeId,
                    }))
                  }
                  className="rounded border border-slate-800 bg-slate-900/80 px-1.5 py-1 text-[10px] font-bold text-slate-300 transition hover:border-cyan-400/60 hover:text-cyan-100"
                >
                  ‹
                </button>
                <select
                  aria-label="SDF Geometry"
                  value={selectedGen.shape}
                  onChange={(e) =>
                    updateGenerator(selectedGen.id, (gen) => ({
                      ...gen,
                      shape: Number(e.target.value) as WormholeShapeId,
                    }))
                  }
                  className="min-w-0 flex-1 rounded border border-cyan-500/40 bg-slate-900/90 px-1.5 py-1 text-[10px] font-semibold text-cyan-100 outline-none transition hover:border-cyan-400/80 focus:border-cyan-400"
                >
                  {WORMHOLE_SHAPE_CATEGORIES.map((category) => (
                    <optgroup key={category} label={category} className="bg-slate-950 text-slate-300">
                      {WORMHOLE_SHAPES.filter((s) => s.category === category).map((s) => (
                        <option key={s.id} value={s.id} className="bg-slate-900 text-slate-100">
                          {s.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label="Next SDF geometry"
                  onClick={() =>
                    updateGenerator(selectedGen.id, (gen) => ({
                      ...gen,
                      shape: ((gen.shape + 1) % WORMHOLE_SHAPES.length) as WormholeShapeId,
                    }))
                  }
                  className="rounded border border-slate-800 bg-slate-900/80 px-1.5 py-1 text-[10px] font-bold text-slate-300 transition hover:border-cyan-400/60 hover:text-cyan-100"
                >
                  ›
                </button>
              </div>
              <p className="text-[9px] leading-snug text-slate-500">
                {WORMHOLE_SHAPES[selectedGen.shape]?.title}
              </p>
            </div>

            {/* Distortion Strength & Radius */}
            <LabSlider
              label="Distortion Strength"
              min={0}
              max={2.0}
              step={0.02}
              value={selectedGen.gravityRatio}
              display={selectedGen.gravityRatio.toFixed(2)}
              accent="amber"
              onChange={(val) =>
                updateGenerator(selectedGen.id, (gen) => ({
                  ...gen,
                  gravityRatio: val,
                }))
              }
            />

            <LabSlider
              label="Throat Radius"
              min={0.2}
              max={2.2}
              step={0.02}
              value={selectedGen.radius}
              display={selectedGen.radius.toFixed(2)}
              onChange={(val) =>
                updateGenerator(selectedGen.id, (gen) => ({
                  ...gen,
                  radius: val,
                }))
              }
            />

            {/* Position (X, Y, Z) */}
            <div className="flex flex-col gap-1.5 border-t border-slate-800/60 pt-2">
              <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                Position (Control Plane)
              </span>
              <LabSlider
                label={`X (${axisDomains.x.label.trim() || 'X'})`}
                min={Math.min(-8, Math.floor(selectedGen.mouthA.position[0]))}
                max={Math.max(8, Math.ceil(selectedGen.mouthA.position[0]))}
                step={0.05}
                value={selectedGen.mouthA.position[0]}
                display={formatAxisValue(
                  simToReal(
                    selectedGen.mouthA.position[0],
                    DEFAULT_CALIBRATION_SPAN,
                    axisDomains.x
                  ),
                  axisDomains.x
                )}
                onChange={(v) => updateSelectedPosition(0, v)}
              />
              <LabSlider
                label={`Y (${axisDomains.y.label.trim() || 'Y'})`}
                min={Math.min(-8, Math.floor(selectedGen.mouthA.position[1]))}
                max={Math.max(8, Math.ceil(selectedGen.mouthA.position[1]))}
                step={0.05}
                value={selectedGen.mouthA.position[1]}
                display={formatAxisValue(
                  simToReal(
                    selectedGen.mouthA.position[1],
                    DEFAULT_CALIBRATION_SPAN,
                    axisDomains.y
                  ),
                  axisDomains.y
                )}
                onChange={(v) => updateSelectedPosition(1, v)}
              />
              <LabSlider
                label="Z Depth"
                min={-2.5}
                max={2.5}
                step={0.05}
                value={selectedGen.mouthA.position[2]}
                display={selectedGen.mouthA.position[2].toFixed(2)}
                onChange={(v) => updateSelectedPosition(2, v)}
              />
            </div>

            {/* Orientation (Yaw, Pitch, Roll) */}
            <div className="flex flex-col gap-1.5 border-t border-slate-800/60 pt-2">
              <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                Orientation (Shear Axis)
              </span>
              <LabSlider
                label="Roll (XY Plane)"
                min={-180}
                max={180}
                step={1}
                value={Math.round(selectedEuler[2])}
                display={`${Math.round(selectedEuler[2])}°`}
                onChange={(v) => updateSelectedEuler(2, v)}
              />
              <LabSlider
                label="Yaw"
                min={-180}
                max={180}
                step={1}
                value={Math.round(selectedEuler[0])}
                display={`${Math.round(selectedEuler[0])}°`}
                onChange={(v) => updateSelectedEuler(0, v)}
              />
              <LabSlider
                label="Pitch"
                min={-180}
                max={180}
                step={1}
                value={Math.round(selectedEuler[1])}
                display={`${Math.round(selectedEuler[1])}°`}
                onChange={(v) => updateSelectedEuler(1, v)}
              />
            </div>

            {/* Anisotropic Scale */}
            <div className="flex flex-col gap-1.5 border-t border-slate-800/60 pt-2">
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                  Anisotropic Scale
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateGenerator(selectedGen.id, (gen) => ({
                      ...gen,
                      scale: [1, 1, 1],
                    }))
                  }
                  className="font-mono text-[9px] text-slate-500 transition hover:text-cyan-300"
                >
                  1:1:1
                </button>
              </div>
              <LabSlider
                label="Scale X"
                min={0.3}
                max={2.4}
                step={0.05}
                value={selectedGen.scale[0]}
                display={selectedGen.scale[0].toFixed(2)}
                onChange={(v) => updateSelectedScale(0, v)}
              />
              <LabSlider
                label="Scale Y"
                min={0.3}
                max={2.4}
                step={0.05}
                value={selectedGen.scale[1]}
                display={selectedGen.scale[1].toFixed(2)}
                onChange={(v) => updateSelectedScale(1, v)}
              />
              <LabSlider
                label="Scale Z"
                min={0.3}
                max={2.4}
                step={0.05}
                value={selectedGen.scale[2]}
                display={selectedGen.scale[2].toFixed(2)}
                onChange={(v) => updateSelectedScale(2, v)}
              />
            </div>

            {/* Target Phase Regime */}
            <div className="flex items-center justify-between gap-2 border-t border-slate-800/60 pt-2">
              <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                Target Phase Regime
              </span>
              <select
                value={selectedGen.mouthB.universeId}
                onChange={(e) =>
                  updateGenerator(selectedGen.id, (gen) => ({
                    ...gen,
                    mouthB: { ...gen.mouthB, universeId: e.target.value },
                  }))
                }
                aria-label="Target Phase Regime"
                className="rounded border border-slate-800 bg-slate-950 px-2 py-1 font-mono text-[10px] text-slate-200 outline-none focus:border-cyan-500/70"
              >
                {graph.universes.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.id} — {u.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Footer note */}
      <p className="border-t border-slate-800/80 pt-2 font-mono text-[9px] leading-relaxed text-slate-500 tabular-nums">
        {interactionMode === 'place-equation'
          ? 'Click canvas to place a 3×3 matrix equation origin'
          : isMetricMode
            ? 'Drag viewport to pan · Drag equation origins · Hover for live telemetry'
            : interactionMode === 'brush'
              ? 'Drag to groom target vectors'
              : interactionMode === 'fire'
                ? 'Click to drop · Drag to launch'
                : interactionMode === 'probe'
                  ? 'Drag to read each sheet’s vector'
                  : 'Drag viewport to pan · Drag equation origins'}{' '}
        · Scroll to zoom · Center (
        {formatAxisValue(
          simToReal(controlCenter[0], DEFAULT_CALIBRATION_SPAN, axisDomains.x),
          axisDomains.x
        )}
        ,{' '}
        {formatAxisValue(
          simToReal(controlCenter[1], DEFAULT_CALIBRATION_SPAN, axisDomains.y),
          axisDomains.y
        )}
        )
      </p>
    </aside>
  );
};
