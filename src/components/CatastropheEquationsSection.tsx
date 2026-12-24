import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Library,
  MapPin,
  Maximize2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  ALGEBRA_REGISTRY,
  EQUATION_COLOR_PALETTE,
  IDENTITY_MATRIX_EXPRS,
  MATRIX_EQUATION_PRESETS,
  VIEW_PROJECTION_PRESETS,
  cloneMatrix3x3Exprs,
  eigenvaluesMat3,
  evalCompiledMatrix3x3Numeric,
  formatEigenvaluesMat3,
  parameterValuesMap,
  validateCompiledMatrix3x3AtParams,
  type CompiledMatrix3x3,
  type EvaluatedViewProjection,
  type MathParameterDef,
  type Matrix3x3Exprs,
  type MatrixEquationPresetId,
  type PlacedMatrixEquation,
  type ViewProjectionPresetId,
  type ViewProjectionState,
} from '../utils/catastropheEquations';
import type { CatastropheInteractionMode } from '../utils/catastropheParticles';
import {
  DEFAULT_FAMILY_STEPS,
  STEPS_PRESETS,
  isCompiledGeometry,
  isCompiledParametric,
  isCompiledPointList,
  beginSampleEval,
  resolveSteps,
  sampleBudgetError,
  validateStepsInput,
  type CompiledGraphExpr,
  type GraphExpression,
  type StepsKind,
} from '../utils/mathGraphCore/graphCore';
import {
  cloneLeadingOps,
  createDefaultUnionOperator,
  type LeadingOperator,
  type UnionLeadingOperator,
} from '../utils/mathGraphCore/leadingOperators';
import {
  evaluateLeadingChain,
  leafPlotSet,
} from '../utils/mathGraphCore/leadingChain';
import { checkLeadingOpShadowing } from '../utils/mathGraphCore/unionBranches';
import {
  DEFAULT_PLECCATIVE_VIEW,
  formatComplexPart,
  formatPleccativeBasis6,
  project6,
  type PleccativeViewConfig,
} from '../utils/mathGraphCore/pleccativeDual';
import {
  LeadingOperatorDropdown,
  type LeadingOperatorSelection,
} from './leadingOperator/LeadingOperatorDropdown';
import { UnionBoundsStrip } from './leadingOperator/UnionBoundsStrip';
import type { PresetObjectTypeId } from '../utils/catastrophePresetLibrary';

interface Matrix3x3GridEditorProps {
  matrix: Matrix3x3Exprs;
  errors?: (string | null)[];
  ariaPrefix: string;
  onChangeCell: (row: 0 | 1 | 2, col: 0 | 1 | 2, value: string) => void;
  vectorCue?: readonly [string, string, string];
  onOpenPopout?: () => void;
  popoutAriaLabel?: string;
}

const Matrix3x3GridEditor: React.FC<Matrix3x3GridEditorProps> = ({
  matrix,
  errors,
  ariaPrefix,
  onChangeCell,
  vectorCue = ['x', 'y', '1'],
  onOpenPopout,
  popoutAriaLabel,
}) => {
  const firstError = errors?.find((e) => e !== null) ?? null;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        {/* Bracketed 3×3 homogeneous matrix */}
        <div className="relative flex-1 rounded-sm border-x-2 border-slate-600/80 px-1.5 py-1">
          <div className="pointer-events-none absolute top-0 left-0 h-[1.5px] w-1.5 bg-slate-600/80" />
          <div className="pointer-events-none absolute bottom-0 left-0 h-[1.5px] w-1.5 bg-slate-600/80" />
          <div className="pointer-events-none absolute top-0 right-0 h-[1.5px] w-1.5 bg-slate-600/80" />
          <div className="pointer-events-none absolute right-0 bottom-0 h-[1.5px] w-1.5 bg-slate-600/80" />

          <div className="grid grid-cols-3 gap-1">
            {([0, 1, 2] as const).map((r) =>
              ([0, 1, 2] as const).map((c) => {
                const idx = r * 3 + c;
                const cellErr = errors?.[idx] ?? null;
                const isHomogRow = r === 2;
                return (
                  <input
                    key={`${r}-${c}`}
                    type="text"
                    spellCheck={false}
                    aria-label={`${ariaPrefix} row ${r + 1} col ${c + 1}`}
                    value={matrix[r][c]}
                    onChange={(e) => onChangeCell(r, c, e.target.value)}
                    title={cellErr ?? `Entry (${r + 1}, ${c + 1})`}
                    className={`min-w-0 rounded border px-1.5 py-0.5 text-center font-mono text-[10px] tabular-nums outline-none transition ${
                      cellErr
                        ? 'border-rose-500/90 bg-rose-950/40 text-rose-200'
                        : isHomogRow
                          ? 'border-slate-800/70 bg-slate-950/50 text-slate-400 focus:border-cyan-500/70 focus:text-slate-100'
                          : 'border-slate-800 bg-slate-950 text-slate-100 focus:border-cyan-500/70'
                    }`}
                  />
                );
              })
            )}
          </div>
        </div>

        {/* Homogeneous column vector multiplier cue × [x, y, 1]^T */}
        <div className="flex shrink-0 items-center gap-1 font-mono text-[9.5px] text-slate-500 select-none">
          <span>×</span>
          <div className="flex flex-col items-center rounded-sm border-x border-slate-700/80 px-1 py-0.5 leading-[1.35] text-slate-400">
            <span>{vectorCue[0]}</span>
            <span>{vectorCue[1]}</span>
            <span className="text-slate-500">{vectorCue[2]}</span>
          </div>
        </div>
      </div>

      {firstError && (
        <div className="flex items-center gap-1 font-mono text-[9px] text-rose-400">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          <span className="truncate">{firstError}</span>
        </div>
      )}

      {onOpenPopout && (
        <button
          type="button"
          onClick={onOpenPopout}
          aria-label={popoutAriaLabel ?? `Open Matrix Editor for ${ariaPrefix}`}
          className="mt-0.5 flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded border border-slate-800 bg-slate-900/60 px-2 py-1 font-mono text-[9.5px] text-slate-400 transition hover:border-cyan-500/70 hover:text-cyan-100"
        >
          <Maximize2 className="h-2.5 w-2.5 shrink-0" />
          <span>Matrix Editor…</span>
        </button>
      )}
    </div>
  );
};

export interface CatastropheEquationsSectionProps {
  viewProjection: ViewProjectionState;
  evaluatedViewProjection: EvaluatedViewProjection;
  onChangeViewProjection: (next: ViewProjectionState) => void;
  onSelectViewProjectionPreset: (preset: Exclude<ViewProjectionPresetId, 'custom'>) => void;
  mathParameters: readonly MathParameterDef[];
  onChangeMathParameter: (name: string, patch: Partial<MathParameterDef>) => void;
  equations: readonly PlacedMatrixEquation[];
  compiledEquations: ReadonlyMap<string, CompiledMatrix3x3>;
  selectedEquationId: string | null;
  onSelectEquation: (id: string | null) => void;
  onAddEquation: (presetId?: MatrixEquationPresetId) => void;
  onDuplicateEquation: (id: string) => void;
  onUpdateEquation: (id: string, updater: (eq: PlacedMatrixEquation) => PlacedMatrixEquation) => void;
  onDeleteEquation: (id: string) => void;
  onApplyEquationPreset: (id: string, presetId: MatrixEquationPresetId) => void;
  controlCenter: readonly [number, number];
  interactionMode: CatastropheInteractionMode;
  onChangeInteractionMode: (mode: CatastropheInteractionMode) => void;
  glyphViewerOpen?: boolean;
  onToggleGlyphViewer?: () => void;
  graphExpressions: readonly GraphExpression[];
  compiledGraphExpressions: ReadonlyMap<string, CompiledGraphExpr>;
  selectedGraphExpressionId?: string | null;
  onSelectGraphExpression?: (id: string | null) => void;
  onAddGraphExpression: () => void;
  presetLibraryOpen?: boolean;
  onOpenPresetLibrary: (objectType: PresetObjectTypeId) => void;
  onUpdateGraphExpression: (id: string, patch: Partial<GraphExpression>) => void;
  onDeleteGraphExpression: (id: string) => void;
  onOpenViewProjectionMatrixEditor?: () => void;
  onOpenEquationMatrixEditor?: (equationId: string) => void;
  pleccativeView?: PleccativeViewConfig;
  onChangePleccativeView?: (next: PleccativeViewConfig) => void;
}

function formatAssumedGraphType(
  compiled: CompiledGraphExpr | undefined,
  source: string
): string {
  if (source.trim() === '') return 'empty';
  if (compiled?.pleccativeDual) return 'pleccative point';
  switch (compiled?.kind) {
    case 'parametric':
      return 'parametric';
    case 'polar':
      return 'polar';
    case 'point':
      return 'point';
    case 'polyline':
      return 'polyline';
    case 'polyline-family':
      return 'polyline family';
    case 'geometry':
      return 'geometry';
    case 'explicit-y':
      return 'explicit · y = f(x)';
    case 'explicit-x':
      return 'explicit · x = g(y)';
    case 'implicit':
      return 'implicit';
    case 'inequality':
      return 'inequality';
    case 'definition':
      return 'definition';
    default:
      return compiled?.error ? 'invalid expression' : 'expression';
  }
}

export const CatastropheEquationsSection: React.FC<CatastropheEquationsSectionProps> = ({
  viewProjection,
  evaluatedViewProjection,
  onChangeViewProjection,
  onSelectViewProjectionPreset,
  mathParameters,
  onChangeMathParameter,
  equations,
  compiledEquations,
  selectedEquationId,
  onSelectEquation,
  onAddEquation,
  onDuplicateEquation,
  onUpdateEquation,
  onDeleteEquation,
  onApplyEquationPreset,
  controlCenter,
  interactionMode,
  onChangeInteractionMode,
  glyphViewerOpen = false,
  onToggleGlyphViewer,
  graphExpressions,
  compiledGraphExpressions,
  selectedGraphExpressionId = null,
  onSelectGraphExpression,
  onAddGraphExpression,
  presetLibraryOpen = false,
  onOpenPresetLibrary,
  onUpdateGraphExpression,
  onDeleteGraphExpression,
  onOpenViewProjectionMatrixEditor,
  onOpenEquationMatrixEditor,
  pleccativeView = DEFAULT_PLECCATIVE_VIEW,
  onChangePleccativeView,
}) => {
  const [openProjection, setOpenProjection] = useState<boolean>(true);
  const [openEquations, setOpenEquations] = useState<boolean>(true);
  const [openGraphs, setOpenGraphs] = useState<boolean>(true);

  const selectedEquation =
    equations.find((e) => e.id === selectedEquationId) ?? equations[0] ?? null;
  const selectedCompiled = selectedEquation
    ? compiledEquations.get(selectedEquation.id)
    : undefined;

  const paramValues = useMemo(() => parameterValuesMap(mathParameters), [mathParameters]);

  const equationValidationById = useMemo(() => {
    const map = new Map<string, { hasErrors: boolean; errors: (string | null)[] }>();
    for (const eq of equations) {
      const comp = compiledEquations.get(eq.id);
      if (comp) {
        map.set(eq.id, validateCompiledMatrix3x3AtParams(comp, paramValues));
      }
    }
    return map;
  }, [equations, compiledEquations, paramValues]);

  const selectedValidation = selectedEquation
    ? equationValidationById.get(selectedEquation.id)
    : undefined;

  const viewProjEigenLabel = useMemo(() => {
    if (evaluatedViewProjection.hasErrors) return '—';
    return formatEigenvaluesMat3(eigenvaluesMat3(evaluatedViewProjection.rawMat));
  }, [evaluatedViewProjection.hasErrors, evaluatedViewProjection.rawMat]);

  const selectedEqEigenLabel = useMemo(() => {
    if (!selectedCompiled || selectedCompiled.hasErrors || selectedValidation?.hasErrors) return '—';
    const numericMat = evalCompiledMatrix3x3Numeric(selectedCompiled, paramValues, 0, 0);
    return formatEigenvaluesMat3(eigenvaluesMat3(numericMat));
  }, [selectedCompiled, selectedValidation, paramValues]);

  const handleProjectionCellChange = (r: 0 | 1 | 2, c: 0 | 1 | 2, value: string) => {
    const nextEntries = cloneMatrix3x3Exprs(viewProjection.entries);
    nextEntries[r][c] = value;
    onChangeViewProjection({ ...viewProjection, preset: 'custom', entries: nextEntries });
  };

  const handleEquationCellChange = (
    eq: PlacedMatrixEquation,
    r: 0 | 1 | 2,
    c: 0 | 1 | 2,
    value: string
  ) => {
    onUpdateEquation(eq.id, (prev) => {
      const nextMat = cloneMatrix3x3Exprs(prev.matrix);
      nextMat[r][c] = value;
      return { ...prev, matrix: nextMat };
    });
  };

  const visibleEqCount = equations.filter((e) => e.visible).length;
  const visibleGraphCount = graphExpressions.filter((e) => e.visible).length;

  // Session-only memory so toggling ⋃ → ƒ → ⋃ restores prior bounds & endColor (§1.2)
  const rememberedLeadingOpsRef = useRef<Map<string, LeadingOperator[]>>(new Map());

  const sliderNameSet = useMemo(
    () => new Set<string>(mathParameters.map((p) => p.name)),
    [mathParameters]
  );

  const definedNameSet = useMemo(() => {
    for (const compiled of compiledGraphExpressions.values()) {
      if (compiled.resolvedDefinitions) {
        return compiled.resolvedDefinitions.definedNames;
      }
    }
    return new Set<string>();
  }, [compiledGraphExpressions]);

  const handleSelectLeadingOperator = (
    expr: GraphExpression,
    next: LeadingOperatorSelection
  ) => {
    if (next === 'none') {
      if (expr.leadingOps && expr.leadingOps.length > 0) {
        const cloned = cloneLeadingOps(expr.leadingOps);
        if (cloned) rememberedLeadingOpsRef.current.set(expr.id, cloned);
      }
      onUpdateGraphExpression(expr.id, { leadingOps: undefined });
      return;
    }
    const remembered = rememberedLeadingOpsRef.current.get(expr.id);
    const nextOps =
      remembered && remembered.length > 0
        ? cloneLeadingOps(remembered)
        : [createDefaultUnionOperator()];
    onUpdateGraphExpression(expr.id, { leadingOps: nextOps });
  };

  const handleUpdateUnionOperator = (
    expr: GraphExpression,
    patch: Partial<UnionLeadingOperator>
  ) => {
    const current = expr.leadingOps ?? [];
    const idx = current.findIndex((op) => op.kind === 'union');
    if (idx < 0) return;
    const base = current[idx] as UnionLeadingOperator;
    const updated: UnionLeadingOperator = { ...base, ...patch };
    if (updated.step === undefined) delete updated.step;
    if (updated.endColor === undefined) delete updated.endColor;
    const nextOps = current.map((op, i) => (i === idx ? updated : { ...op }));
    rememberedLeadingOpsRef.current.set(expr.id, cloneLeadingOps(nextOps) ?? []);
    onUpdateGraphExpression(expr.id, { leadingOps: nextOps });
  };

  const handleCycleGraphColor = (expr: GraphExpression) => {
    const idx = EQUATION_COLOR_PALETTE.indexOf(expr.color);
    const nextColor =
      EQUATION_COLOR_PALETTE[(idx + 1 + EQUATION_COLOR_PALETTE.length) % EQUATION_COLOR_PALETTE.length];
    onUpdateGraphExpression(expr.id, { color: nextColor });
  };

  return (
    <div className="flex flex-col gap-2.5 border-t border-slate-800/90 pt-2.5">
      {/* ===================================================================== */}
      {/* 1. Independent 3×3 View Projection Matrix (Canvas Transform)          */}
      {/* ===================================================================== */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={() => setOpenProjection((v) => !v)}
            className="flex min-w-0 items-center gap-1 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-300 hover:text-slate-100"
          >
            {openProjection ? (
              <ChevronDown className="h-3 w-3 shrink-0 text-slate-500" />
            ) : (
              <ChevronRight className="h-3 w-3 shrink-0 text-slate-500" />
            )}
            <span className="truncate">View Projection (3×3)</span>
          </button>

          <div className="flex shrink-0 items-center gap-1.5 font-mono text-[9.5px] tabular-nums">
            {evaluatedViewProjection.isSingular ? (
              <span className="flex items-center gap-0.5 text-amber-400" title="Determinant near zero; holding last invertible transform">
                <AlertTriangle className="h-2.5 w-2.5" />
                <span>Singular</span>
              </span>
            ) : (
              <span className="text-slate-400">
                det {evaluatedViewProjection.det.toFixed(2)}
              </span>
            )}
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
                className="rounded border border-slate-800 bg-slate-900/70 p-0.5 text-slate-400 transition hover:border-slate-700 hover:text-cyan-200"
                title="Reset View Projection Matrix to Identity"
                aria-label="Reset View Projection Matrix"
              >
                <RotateCcw className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        </div>

        {openProjection && (
          <div className="flex flex-col gap-1.5 rounded border border-slate-800/80 bg-slate-950/45 p-2">
            <div className="grid grid-cols-3 gap-1">
              {VIEW_PROJECTION_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectViewProjectionPreset(preset.id)}
                  title={preset.description}
                  className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-[9.5px] font-medium transition ${
                    viewProjection.preset === preset.id
                      ? 'border-cyan-500/80 bg-cyan-950/60 text-cyan-100'
                      : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {preset.shortLabel}
                </button>
              ))}
            </div>

            <Matrix3x3GridEditor
              matrix={viewProjection.entries}
              errors={evaluatedViewProjection.errors}
              ariaPrefix="View Projection"
              onChangeCell={handleProjectionCellChange}
              vectorCue={['wx', 'wy', '1']}
              onOpenPopout={onOpenViewProjectionMatrixEditor}
              popoutAriaLabel="Open Matrix Editor for View Projection"
            />

            <div
              className="flex items-baseline justify-between gap-2 font-mono text-[9.5px] tabular-nums"
              title="Eigenvalues of the 3×3 View Projection Matrix P"
            >
              <span className="shrink-0 text-slate-500">λ</span>
              <span className="truncate text-right text-cyan-300/90">
                {viewProjEigenLabel}
              </span>
            </div>

            <p className="font-mono text-[8.5px] leading-snug text-slate-500">
              Transforms 2D view · Supports cos(a), sin(a), affine shift (col 3), projective tilt (row 3)
            </p>
          </div>
        )}
      </div>

      {/* ===================================================================== */}
      {/* 2. Auto-Detected Shared Parameter Sliders (e.g. a, k, sx, sy, t)      */}
      {/* ===================================================================== */}
      {mathParameters.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded border border-slate-800/80 bg-slate-950/45 p-2">
          <div className="flex items-center justify-between text-[9.5px]">
            <span className="font-semibold uppercase tracking-wider text-slate-400">
              Parameters
            </span>
            <span className="font-mono text-slate-500 tabular-nums">
              {mathParameters.length} active
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            {mathParameters.map((param) => (
              <div key={param.name} className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1.5 text-[10px]">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onChangeMathParameter(param.name, { animated: !param.animated })
                      }
                      className={`rounded border p-0.5 transition ${
                        param.animated
                          ? 'border-amber-500/80 bg-amber-950/60 text-amber-200'
                          : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                      }`}
                      title={param.animated ? `Pause ${param.name}` : `Animate ${param.name}`}
                      aria-label={param.animated ? `Pause ${param.name}` : `Animate ${param.name}`}
                    >
                      {param.animated ? (
                        <Pause className="h-2.5 w-2.5" />
                      ) : (
                        <Play className="h-2.5 w-2.5" />
                      )}
                    </button>
                    <span className="font-mono font-semibold text-slate-200">
                      {param.name}
                    </span>
                  </div>
                  <span className="font-mono text-cyan-300 tabular-nums">
                    {param.value.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={param.min}
                  max={param.max}
                  step={param.step}
                  value={param.value}
                  aria-label={`Parameter ${param.name}`}
                  onChange={(e) =>
                    onChangeMathParameter(param.name, {
                      value: parseFloat(e.target.value),
                    })
                  }
                  className="h-1.5 w-full cursor-pointer accent-cyan-400"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 3. Placed 3×3 Matrix Equations (Isolated, Color-Coded, Own Origin)    */}
      {/* ===================================================================== */}
      <div className="flex flex-col gap-1.5 border-t border-slate-800/80 pt-2">
        <div className="flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={() => setOpenEquations((v) => !v)}
            className="flex min-w-0 items-center gap-1 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-300 hover:text-slate-100"
          >
            {openEquations ? (
              <ChevronDown className="h-3 w-3 shrink-0 text-slate-500" />
            ) : (
              <ChevronRight className="h-3 w-3 shrink-0 text-slate-500" />
            )}
            <span className="truncate">Matrix Equations (3×3)</span>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <span className="font-mono text-[9.5px] text-slate-500 tabular-nums">
              {visibleEqCount}/{equations.length}
            </span>
            {onToggleGlyphViewer && (
              <button
                type="button"
                onClick={onToggleGlyphViewer}
                className={`flex items-center gap-0.5 whitespace-nowrap rounded border px-1.5 py-0.5 text-[9.5px] font-medium transition ${
                  glyphViewerOpen
                    ? 'border-fuchsia-400/90 bg-fuchsia-950/60 text-fuchsia-100'
                    : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700 hover:text-slate-100'
                }`}
                title="Open scrollable Glyph Viewer and drag any glyph onto the canvas to create a new equation"
              >
                <span className="font-sans text-[10px] leading-none">Ω</span>
                <span>Glyphs</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onChangeInteractionMode(
                  interactionMode === 'place-equation' ? 'pan' : 'place-equation'
                )
              }
              className={`flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[9.5px] font-medium transition ${
                interactionMode === 'place-equation'
                  ? 'border-emerald-400/90 bg-emerald-950/60 text-emerald-100'
                  : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700 hover:text-slate-100'
              }`}
              title="Click anywhere on the canvas to place a new 3×3 matrix equation at that origin"
            >
              <MapPin className="h-2.5 w-2.5 shrink-0" />
              <span>Place</span>
            </button>
            <button
              type="button"
              onClick={() => onAddEquation()}
              className="flex items-center gap-0.5 whitespace-nowrap rounded border border-cyan-500/60 bg-cyan-950/50 px-1.5 py-0.5 text-[9.5px] font-medium text-cyan-100 transition hover:border-cyan-400"
              title="Add a new 3×3 matrix equation at the current view center"
            >
              <Plus className="h-2.5 w-2.5 shrink-0" />
              <span>Add</span>
            </button>
          </div>
        </div>

        {openEquations && (
          <div className="flex flex-col gap-2">
            {equations.length === 0 ? (
              <div className="rounded border border-slate-800/80 bg-slate-950/40 px-2.5 py-2 text-[10px] leading-relaxed text-slate-400">
                No matrix equations placed yet. Click <span className="font-medium text-cyan-300">Add</span> or{' '}
                <span className="font-medium text-emerald-300">Place</span> to drop an isolated color-coded{' '}
                <span className="font-mono text-slate-200">3×3</span> equation anywhere on the canvas alongside SDF shapes.
              </div>
            ) : (
              <>
                {/* Placed Equations List */}
                <div className="flex flex-col gap-1">
                  {equations.map((eq) => {
                    const isSelected = selectedEquation?.id === eq.id;
                    const comp = compiledEquations.get(eq.id);
                    const val = equationValidationById.get(eq.id);
                    const eqHasErrors = Boolean(comp?.hasErrors || val?.hasErrors);
                    return (
                      <div
                        key={eq.id}
                        className={`flex items-center justify-between gap-1 rounded border px-1.5 py-1 transition ${
                          isSelected
                            ? 'border-cyan-500/70 bg-slate-900/90'
                            : 'border-slate-800/80 bg-slate-950/50 hover:border-slate-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectEquation(eq.id)}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        >
                          {eq.glyph ? (
                            <span
                              className="flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border text-[10.5px] font-semibold leading-none text-slate-100"
                              style={{
                                borderColor: eq.color,
                                backgroundColor: 'rgba(15, 23, 42, 0.9)',
                              }}
                              title={`Glyph: ${eq.glyph}`}
                            >
                              {eq.glyph}
                            </span>
                          ) : (
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-sm border border-white/25"
                              style={{ backgroundColor: eq.color }}
                            />
                          )}
                          <span className="truncate text-[10px] font-medium text-slate-200">
                            {eq.name}
                          </span>
                          <span className="shrink-0 font-mono text-[9px] text-slate-500 tabular-nums">
                            ({eq.origin[0].toFixed(1)}, {eq.origin[1].toFixed(1)})
                          </span>
                          {eqHasErrors && (
                            <AlertTriangle className="h-3 w-3 shrink-0 text-rose-400" />
                          )}
                        </button>

                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateEquation(eq.id, (prev) => ({
                                ...prev,
                                visible: !prev.visible,
                              }))
                            }
                            className={`rounded p-0.5 transition ${
                              eq.visible
                                ? 'text-slate-300 hover:text-cyan-200'
                                : 'text-slate-600 hover:text-slate-400'
                            }`}
                            title={eq.visible ? 'Hide equation' : 'Show equation'}
                            aria-label={eq.visible ? `Hide ${eq.name}` : `Show ${eq.name}`}
                          >
                            {eq.visible ? (
                              <Eye className="h-3 w-3" />
                            ) : (
                              <EyeOff className="h-3 w-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicateEquation(eq.id)}
                            className="rounded p-0.5 text-slate-500 transition hover:text-slate-200"
                            title="Duplicate equation"
                            aria-label={`Duplicate ${eq.name}`}
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteEquation(eq.id)}
                            className="rounded p-0.5 text-slate-500 transition hover:text-rose-400"
                            title="Remove equation"
                            aria-label={`Delete ${eq.name}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Selected Equation Inspector */}
                {selectedEquation && (
                  <div className="flex flex-col gap-2 rounded border border-slate-800/90 bg-slate-950/60 p-2">
                    {/* Glyph + Name + Color Swatches */}
                    <div className="flex items-center justify-between gap-1.5">
                      <input
                        type="text"
                        value={selectedEquation.glyph ?? ''}
                        maxLength={2}
                        placeholder="∅"
                        aria-label="Equation Glyph"
                        title="Origin medallion glyph (leave blank for standard crosshair)"
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          onUpdateEquation(selectedEquation.id, (prev) => ({
                            ...prev,
                            glyph: raw || undefined,
                          }));
                        }}
                        className="w-7 shrink-0 rounded border border-slate-800 bg-slate-950 py-0.5 text-center text-[11px] font-semibold text-slate-100 placeholder:text-slate-600 outline-none focus:border-cyan-500/70"
                      />
                      <input
                        type="text"
                        value={selectedEquation.name}
                        maxLength={28}
                        aria-label="Equation Name"
                        onChange={(e) =>
                          onUpdateEquation(selectedEquation.id, (prev) => ({
                            ...prev,
                            name: e.target.value,
                          }))
                        }
                        className="min-w-0 flex-1 rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 text-[10px] font-medium text-slate-100 outline-none focus:border-cyan-500/70"
                      />
                      <div className="flex shrink-0 items-center gap-1">
                        {EQUATION_COLOR_PALETTE.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() =>
                              onUpdateEquation(selectedEquation.id, (prev) => ({
                                ...prev,
                                color: hex,
                              }))
                            }
                            aria-label={`Set color ${hex}`}
                            className={`h-3.5 w-3.5 rounded-sm border transition ${
                              selectedEquation.color === hex
                                ? 'scale-110 border-white'
                                : 'border-white/20 opacity-70 hover:opacity-100'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>

                    {/* Equation Presets */}
                    <div className="grid grid-cols-3 gap-1">
                      {MATRIX_EQUATION_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => onApplyEquationPreset(selectedEquation.id, preset.id)}
                          title={preset.description}
                          className="whitespace-nowrap rounded border border-slate-800 bg-slate-900/70 px-1.5 py-0.5 text-[9.5px] font-medium text-slate-300 transition hover:border-cyan-500/70 hover:text-cyan-100"
                        >
                          {preset.shortLabel}
                        </button>
                      ))}
                    </div>

                    {/* 3×3 Homogeneous Equation Matrix */}
                    <Matrix3x3GridEditor
                      matrix={selectedEquation.matrix}
                      errors={selectedValidation?.errors ?? selectedCompiled?.errors}
                      ariaPrefix="Equation Matrix"
                      onChangeCell={(r, c, val) =>
                        handleEquationCellChange(selectedEquation, r, c, val)
                      }
                      vectorCue={['x', 'y', '1']}
                      onOpenPopout={
                        onOpenEquationMatrixEditor
                          ? () => onOpenEquationMatrixEditor(selectedEquation.id)
                          : undefined
                      }
                      popoutAriaLabel={`Open Matrix Editor for ${selectedEquation.name}`}
                    />

                    <div
                      className="flex items-baseline justify-between gap-2 font-mono text-[9.5px] tabular-nums"
                      title={
                        selectedCompiled?.usesCoords
                          ? 'Eigenvalues of M(0, 0) evaluated at this equation’s local origin'
                          : 'Eigenvalues of this 3×3 equation matrix M'
                      }
                    >
                      <span className="shrink-0 text-slate-500">
                        {selectedCompiled?.usesCoords ? 'λ(0,0)' : 'λ'}
                      </span>
                      <span className="truncate text-right text-cyan-300/90">
                        {selectedEqEigenLabel}
                      </span>
                    </div>

                    {/* Local Origin (ox, oy) & Algebra Metadata */}
                    <div className="grid grid-cols-[1fr_1fr_auto] items-center gap-1">
                      <label className="flex items-center justify-between gap-1 rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 focus-within:border-cyan-500/70">
                        <span className="font-mono text-[9px] text-slate-500">ox</span>
                        <input
                          type="number"
                          step={0.1}
                          value={selectedEquation.origin[0]}
                          aria-label="Equation Origin X"
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (Number.isFinite(v)) {
                              onUpdateEquation(selectedEquation.id, (prev) => ({
                                ...prev,
                                origin: [v, prev.origin[1]],
                              }));
                            }
                          }}
                          className="w-14 min-w-0 bg-transparent text-right font-mono text-[10px] text-slate-100 tabular-nums outline-none"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-1 rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 focus-within:border-cyan-500/70">
                        <span className="font-mono text-[9px] text-slate-500">oy</span>
                        <input
                          type="number"
                          step={0.1}
                          value={selectedEquation.origin[1]}
                          aria-label="Equation Origin Y"
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (Number.isFinite(v)) {
                              onUpdateEquation(selectedEquation.id, (prev) => ({
                                ...prev,
                                origin: [prev.origin[0], v],
                              }));
                            }
                          }}
                          className="w-14 min-w-0 bg-transparent text-right font-mono text-[10px] text-slate-100 tabular-nums outline-none"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateEquation(selectedEquation.id, (prev) => ({
                            ...prev,
                            origin: [
                              Math.round(controlCenter[0] * 100) / 100,
                              Math.round(controlCenter[1] * 100) / 100,
                            ],
                          }))
                        }
                        className="whitespace-nowrap rounded border border-slate-800 bg-slate-900/70 px-1.5 py-0.5 text-[9px] font-medium text-slate-300 transition hover:border-slate-700 hover:text-cyan-200"
                        title="Move origin to viewport center (or drag its crosshair directly on the canvas)"
                      >
                        Center
                      </button>
                    </div>

                    {/* Isolated SDF-Style Modulus Bands & Overlay Shading */}
                    <div className="flex flex-col gap-1.5 border-t border-slate-800/70 pt-1.5">
                      <div className="flex items-center justify-between text-[9.5px]">
                        <span className="font-semibold uppercase tracking-wider text-slate-400">
                          Modulus Bands & Shading
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateEquation(selectedEquation.id, (prev) => ({
                                ...prev,
                                shading: { ...prev.shading, bandMode: 'origin-distance' },
                              }))
                            }
                            className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-[9px] transition ${
                              selectedEquation.shading.bandMode === 'origin-distance'
                                ? 'border-cyan-500/80 bg-cyan-950/60 text-cyan-100'
                                : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                            }`}
                            title="Modulus bands by distance r from equation origin (classic SDF style)"
                          >
                            Origin r
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateEquation(selectedEquation.id, (prev) => ({
                                ...prev,
                                shading: { ...prev.shading, bandMode: 'field-magnitude' },
                              }))
                            }
                            className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-[9px] transition ${
                              selectedEquation.shading.bandMode === 'field-magnitude'
                                ? 'border-cyan-500/80 bg-cyan-950/60 text-cyan-100'
                                : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                            }`}
                            title="Modulus bands by vector magnitude |F(x, y)|"
                          >
                            |F|
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center justify-between text-[9.5px]">
                            <span className="text-slate-400">Band Mod</span>
                            <span className="font-mono text-cyan-300 tabular-nums">
                              {selectedEquation.shading.bandSpacing.toFixed(2)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.12}
                            max={2.0}
                            step={0.04}
                            value={selectedEquation.shading.bandSpacing}
                            aria-label="Modulus Band Spacing"
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              onUpdateEquation(selectedEquation.id, (prev) => ({
                                ...prev,
                                shading: { ...prev.shading, bandSpacing: v },
                              }));
                            }}
                            className="h-1.5 w-full cursor-pointer accent-cyan-400"
                          />
                        </div>

                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center justify-between text-[9.5px]">
                            <span className="text-slate-400">Opacity</span>
                            <span className="font-mono text-amber-300 tabular-nums">
                              {Math.round(selectedEquation.shading.opacity * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.05}
                            max={0.85}
                            step={0.05}
                            value={selectedEquation.shading.opacity}
                            aria-label="Shading Opacity"
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              onUpdateEquation(selectedEquation.id, (prev) => ({
                                ...prev,
                                shading: { ...prev.shading, opacity: v },
                              }));
                            }}
                            className="h-1.5 w-full cursor-pointer accent-amber-400"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center justify-between text-[9.5px]">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateEquation(selectedEquation.id, (prev) => ({
                                  ...prev,
                                  clipRadius: prev.clipRadius === null ? 3.2 : null,
                                }))
                              }
                              className="text-slate-400 underline decoration-slate-700 underline-offset-2 hover:text-slate-200"
                              title="Toggle circular isolation radius around this equation's origin"
                            >
                              {selectedEquation.clipRadius === null ? 'Radius (Full)' : 'Clip Radius'}
                            </button>
                            <span className="font-mono text-cyan-300 tabular-nums">
                              {selectedEquation.clipRadius === null
                                ? '∞'
                                : selectedEquation.clipRadius.toFixed(1)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.8}
                            max={8.0}
                            step={0.2}
                            disabled={selectedEquation.clipRadius === null}
                            value={selectedEquation.clipRadius ?? 3.2}
                            aria-label="Clip Radius"
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              onUpdateEquation(selectedEquation.id, (prev) => ({
                                ...prev,
                                clipRadius: v,
                              }));
                            }}
                            className="h-1.5 w-full cursor-pointer accent-cyan-400 disabled:opacity-35"
                          />
                        </div>

                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center justify-between text-[9.5px]">
                            <span className="text-slate-400">Grid Warp</span>
                            <span className="font-mono text-amber-300 tabular-nums">
                              {selectedEquation.layers.warpStrength.toFixed(2)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.02}
                            max={0.6}
                            step={0.02}
                            value={selectedEquation.layers.warpStrength}
                            aria-label="Equation Grid Warp Strength"
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              onUpdateEquation(selectedEquation.id, (prev) => ({
                                ...prev,
                                layers: { ...prev.layers, warpStrength: v },
                              }));
                            }}
                            className="h-1.5 w-full cursor-pointer accent-amber-400"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Per-Equation Visualization Layer Toggles */}
                    <div className="grid grid-cols-5 gap-1 pt-0.5">
                      {(
                        [
                          { key: 'bands', label: 'Bands' },
                          { key: 'vectors', label: 'Vectors' },
                          { key: 'warpedGrid', label: 'Grid' },
                          { key: 'folds', label: 'Folds' },
                          { key: 'zeroCurves', label: 'Zeros' },
                        ] as const
                      ).map((item) => {
                        const active = selectedEquation.layers[item.key];
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() =>
                              onUpdateEquation(selectedEquation.id, (prev) => ({
                                ...prev,
                                layers: { ...prev.layers, [item.key]: !prev.layers[item.key] },
                              }))
                            }
                            className={`whitespace-nowrap rounded border px-1 py-0.5 text-[9px] font-medium transition ${
                              active
                                ? 'border-cyan-500/70 bg-cyan-950/60 text-cyan-100'
                                : 'border-slate-800 bg-slate-900/60 text-slate-500 hover:text-slate-300'
                            }`}
                          >
                            {item.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Algebra Backend Selector (Real 3×3 active, Complex & PGA reserved) */}
                    <div className="flex items-center justify-between gap-2 border-t border-slate-800/70 pt-1.5 text-[9px]">
                      <span className="font-mono text-slate-500">Algebra</span>
                      <select
                        value={selectedEquation.algebra}
                        aria-label="Equation Algebra Backend"
                        onChange={(e) =>
                          onUpdateEquation(selectedEquation.id, (prev) => ({
                            ...prev,
                            algebra: e.target.value as PlacedMatrixEquation['algebra'],
                          }))
                        }
                        className="rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300 outline-none focus:border-cyan-500/70"
                      >
                        {ALGEBRA_REGISTRY.map((alg) => (
                          <option key={alg.kind} value={alg.kind} disabled={!alg.supported}>
                            {alg.shortLabel}
                            {alg.supported ? '' : ' (Planned)'}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* ===================================================================== */}
      {/* 4. Explicit Graph Expressions (y = f(x), bare f(x), x = g(y))         */}
      {/* ===================================================================== */}
      <div className="flex flex-col gap-1.5 border-t border-slate-800/80 pt-2">
        <div className="flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={() => setOpenGraphs((v) => !v)}
            className="flex min-w-0 items-center gap-1 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-300 hover:text-slate-100"
          >
            {openGraphs ? (
              <ChevronDown className="h-3 w-3 shrink-0 text-slate-500" />
            ) : (
              <ChevronRight className="h-3 w-3 shrink-0 text-slate-500" />
            )}
            <span className="truncate">Graph Expressions</span>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <span className="font-mono text-[9.5px] text-slate-500 tabular-nums">
              {visibleGraphCount}/{graphExpressions.length}
            </span>
            {onChangePleccativeView && (
              <button
                type="button"
                aria-pressed={pleccativeView.enabled}
                onClick={() =>
                  onChangePleccativeView({
                    ...pleccativeView,
                    enabled: !pleccativeView.enabled,
                  })
                }
                className={`whitespace-nowrap rounded border px-1.5 py-0.5 font-mono text-[9px] font-medium transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400 ${
                  pleccativeView.enabled
                    ? 'border-amber-400/75 bg-amber-950/50 text-amber-200'
                    : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
                title="Toggle Pleccative cube-root dual view (u³ + 1 = ε): 6-ray star, Eisenstein lattice, and dual ticks"
              >
                u³+1=ε
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenPresetLibrary('graph-expressions')}
              className={`flex items-center gap-0.5 whitespace-nowrap rounded border px-1.5 py-0.5 text-[9.5px] font-medium transition ${
                presetLibraryOpen
                  ? 'border-cyan-400/90 bg-cyan-950/60 text-cyan-100'
                  : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700 hover:text-slate-100'
              }`}
              title="Open the Preset Library popup with categorized equations and live preview"
            >
              <Library className="h-2.5 w-2.5 shrink-0" />
              <span>Presets</span>
            </button>
            <button
              type="button"
              onClick={onAddGraphExpression}
              className="flex items-center gap-0.5 whitespace-nowrap rounded border border-cyan-500/60 bg-cyan-950/50 px-1.5 py-0.5 text-[9.5px] font-medium text-cyan-100 transition hover:border-cyan-400"
              title="Add a new graph expression row (explicit, implicit, inequality, or piecewise)"
            >
              <Plus className="h-2.5 w-2.5 shrink-0" />
              <span>Add</span>
            </button>
          </div>
        </div>

        {openGraphs && (
          <div className="flex flex-col gap-1.5">
            {onChangePleccativeView && pleccativeView.enabled && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/35 bg-slate-950/75 px-2 py-1 font-mono text-[9.5px] text-slate-300">
                <div className="flex items-center gap-2.5">
                  <label className="flex cursor-pointer items-center gap-1 select-none">
                    <input
                      type="checkbox"
                      checked={pleccativeView.showStar}
                      onChange={(e) =>
                        onChangePleccativeView({
                          ...pleccativeView,
                          showStar: e.target.checked,
                        })
                      }
                      className="h-3 w-3 accent-amber-400"
                    />
                    <span>Star</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-1 select-none">
                    <input
                      type="checkbox"
                      checked={pleccativeView.showLattice}
                      onChange={(e) =>
                        onChangePleccativeView({
                          ...pleccativeView,
                          showLattice: e.target.checked,
                        })
                      }
                      className="h-3 w-3 accent-amber-400"
                    />
                    <span>Lattice</span>
                  </label>
                </div>
                <label className="flex items-center gap-1.5 text-slate-400">
                  <span className="select-none">Dual scale</span>
                  <input
                    type="number"
                    step={0.25}
                    min={0}
                    max={10}
                    aria-label="Pleccative dual tick scale"
                    value={pleccativeView.dualScale}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      onChangePleccativeView({
                        ...pleccativeView,
                        dualScale: Number.isFinite(val) ? Math.max(0, Math.min(10, val)) : 1,
                      });
                    }}
                    className="w-12 rounded border border-slate-800 bg-slate-900 px-1 py-0.5 text-right font-mono text-[9.5px] text-slate-100 tabular-nums outline-none transition focus:border-amber-400/70"
                  />
                </label>
              </div>
            )}
            {graphExpressions.length === 0 ? (
              <div className="rounded border border-slate-800/80 bg-slate-950/40 px-2.5 py-2 text-[10px] leading-relaxed text-slate-400">
                No graph curves yet. Click <span className="font-medium text-cyan-300">Add</span> or open{' '}
                <span className="font-medium text-slate-200">Presets</span> to browse categorized formulas with a live preview.
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {graphExpressions.map((expr, idx) => {
                  const compiled = compiledGraphExpressions.get(expr.id);
                  const isDefinition = compiled?.kind === 'definition';
                  const unionOp = expr.leadingOps?.find(
                    (op): op is UnionLeadingOperator => op.kind === 'union'
                  );
                  const hasLeadingOps = Boolean(expr.leadingOps && expr.leadingOps.length > 0);
                  const activeLeadingKind: LeadingOperatorSelection = unionOp ? 'union' : 'none';
                  const isFamilyRow =
                    compiled?.kind === 'polyline-family' ||
                    (isCompiledGeometry(compiled) && compiled.closedFamily);
                  const isParametricRow =
                    compiled?.kind === 'parametric' ||
                    compiled?.kind === 'polar' ||
                    isFamilyRow;
                  const stepsKind: StepsKind | null =
                    compiled?.kind === 'parametric' || compiled?.kind === 'polar'
                      ? compiled.kind
                      : isFamilyRow
                        ? 'polyline-family'
                        : null;
                  const stepsCheck = stepsKind
                    ? validateStepsInput(stepsKind, expr.steps)
                    : { error: null, note: null, resolved: null };

                  const familySteps = isFamilyRow
                    ? (resolveSteps('polyline-family', expr.steps) ?? DEFAULT_FAMILY_STEPS)
                    : undefined;

                  const plotSet =
                    !isDefinition && hasLeadingOps && compiled
                      ? evaluateLeadingChain(expr.leadingOps, leafPlotSet(compiled, paramValues), {
                          params: paramValues,
                          isImplicit:
                            compiled.kind === 'implicit' || compiled.kind === 'inequality',
                          familySteps,
                          resolvedDefs: compiled.resolvedDefinitions,
                        })
                      : null;

                  const probeParams =
                    plotSet && plotSet.branches.length > 0
                      ? plotSet.branches[0].scope
                      : paramValues;

                  let dynamicRangeError: string | null = null;
                  if (
                    compiled &&
                    compiled.error === null &&
                    isCompiledParametric(compiled)
                  ) {
                    const [tLo, tHi] = compiled.evaluateRange(probeParams);
                    if (!Number.isFinite(tLo) || !Number.isFinite(tHi)) {
                      dynamicRangeError = 'Invalid t range';
                    } else if (tHi <= tLo) {
                      dynamicRangeError = 't max must be greater than t min';
                    }
                  } else if (
                    compiled &&
                    compiled.error === null &&
                    isFamilyRow &&
                    ((isCompiledPointList(compiled) && compiled.evaluateRange) ||
                      (isCompiledGeometry(compiled) && compiled.evaluateRange))
                  ) {
                    const rangeFn = isCompiledPointList(compiled)
                      ? compiled.evaluateRange
                      : isCompiledGeometry(compiled)
                        ? compiled.evaluateRange
                        : undefined;
                    if (rangeFn) {
                      const [tLo, tHi] = rangeFn(probeParams);
                      if (!Number.isFinite(tLo) || !Number.isFinite(tHi)) {
                        dynamicRangeError = 'Invalid t range';
                      } else if (tHi <= tLo) {
                        dynamicRangeError = 't max must be greater than t min';
                      }
                    }
                  }
                  if (
                    compiled &&
                    compiled.error === null &&
                    isCompiledGeometry(compiled) &&
                    compiled.evaluateError
                  ) {
                    dynamicRangeError = compiled.evaluateError(probeParams) ?? dynamicRangeError;
                  }
                  if (compiled && compiled.error === null && compiled.kind !== 'definition') {
                    beginSampleEval();
                    compiled.evaluate({ ...probeParams, x: 0, y: 0 });
                    const budgetError = sampleBudgetError();
                    if (budgetError !== null) dynamicRangeError = budgetError;
                  }

                  const operatorError = plotSet?.error ?? null;
                  const rowError =
                    compiled?.error ?? operatorError ?? dynamicRangeError ?? stepsCheck.error;

                  const rowNotes: string[] = [];
                  if (isDefinition && hasLeadingOps) {
                    rowNotes.push('Leading operator ignored on definition rows');
                  }
                  if (plotSet) {
                    for (const note of plotSet.notes) {
                      if (!rowNotes.includes(note)) rowNotes.push(note);
                    }
                  }
                  if (!isDefinition && hasLeadingOps) {
                    const shadowWarnings = checkLeadingOpShadowing(
                      expr.leadingOps,
                      sliderNameSet,
                      definedNameSet
                    );
                    for (const w of shadowWarnings) {
                      if (!rowNotes.includes(w)) rowNotes.push(w);
                    }
                  }
                  if (stepsCheck.note && !rowError) {
                    rowNotes.push(stepsCheck.note);
                  }

                  const isExplicitRow =
                    compiled?.kind === 'explicit-y' || compiled?.kind === 'explicit-x';
                  const isSelectedGraph = expr.id === selectedGraphExpressionId;
                  const baseAssumedTypeLabel = formatAssumedGraphType(compiled, expr.source);
                  const assumedTypeLabel =
                    !isDefinition && unionOp
                      ? `Indexed union · ${baseAssumedTypeLabel}`
                      : baseAssumedTypeLabel;
                  const ox = expr.origin?.[0] ?? 0;
                  const oy = expr.origin?.[1] ?? 0;
                  const isOriginOffset = Math.abs(ox) > 1e-4 || Math.abs(oy) > 1e-4;
                  const showOriginMeta =
                    !isDefinition &&
                    Boolean(compiled && compiled.error === null && compiled.kind !== null);
                  return (
                    <div
                      key={expr.id}
                      onMouseDown={() => onSelectGraphExpression?.(expr.id)}
                      onKeyDown={(e) => {
                        if (
                          !isDefinition &&
                          e.altKey &&
                          e.shiftKey &&
                          e.key.toLowerCase() === 'u'
                        ) {
                          e.preventDefault();
                          handleSelectLeadingOperator(
                            expr,
                            activeLeadingKind === 'union' ? 'none' : 'union'
                          );
                        }
                      }}
                      className={`flex flex-col gap-1 rounded border px-1.5 py-1 transition ${
                        rowError
                          ? 'border-rose-500/70 bg-rose-950/20'
                          : isSelectedGraph
                            ? 'border-cyan-500/65 bg-slate-900/80'
                            : 'border-slate-800/80 bg-slate-950/50 hover:border-slate-700/90'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        {isDefinition ? (
                          <span
                            title="Definition row (draws no curve; available to all other rows)"
                            className="shrink-0 rounded-sm border border-amber-500/40 bg-amber-950/40 px-1 py-0.5 font-mono text-[8.5px] font-semibold leading-none uppercase tracking-wider text-amber-300/90 select-none"
                          >
                            def
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleCycleGraphColor(expr)}
                            title={
                              unionOp
                                ? 'Click to cycle start colour'
                                : 'Click to cycle curve color'
                            }
                            aria-label={`Change color for expression ${idx + 1}`}
                            className="h-3.5 w-3.5 shrink-0 rounded-sm border border-white/25 transition hover:scale-110"
                            style={{
                              backgroundColor: expr.color,
                              opacity: expr.visible ? 1 : 0.35,
                            }}
                          />
                        )}

                        <LeadingOperatorDropdown
                          rowIndex={idx}
                          activeKind={isDefinition ? 'none' : activeLeadingKind}
                          disabled={isDefinition}
                          onSelect={(next) => handleSelectLeadingOperator(expr, next)}
                        />

                        <input
                          type="text"
                          spellCheck={false}
                          value={expr.source}
                          placeholder="y = sin(a x), (cos(t), sin(t)), or r = 1 - cos(t)"
                          aria-label={`Graph expression ${idx + 1}`}
                          onFocus={() => onSelectGraphExpression?.(expr.id)}
                          onChange={(e) =>
                            onUpdateGraphExpression(expr.id, { source: e.target.value })
                          }
                          className={`min-w-0 flex-1 rounded border px-1.5 py-0.5 font-mono text-[10px] outline-none transition ${
                            rowError
                              ? 'border-rose-500/80 bg-rose-950/40 text-rose-100 placeholder:text-rose-300/50'
                              : expr.visible
                                ? 'border-slate-800 bg-slate-950 text-slate-100 placeholder:text-slate-600 focus:border-cyan-500/70'
                                : 'border-slate-800/70 bg-slate-950/60 text-slate-500 placeholder:text-slate-700 focus:border-cyan-500/60'
                          }`}
                        />

                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateGraphExpression(expr.id, { visible: !expr.visible })
                            }
                            className={`rounded p-0.5 transition ${
                              expr.visible
                                ? 'text-slate-300 hover:text-cyan-200'
                                : 'text-slate-600 hover:text-slate-400'
                            }`}
                            title={expr.visible ? 'Hide curve' : 'Show curve'}
                            aria-label={
                              expr.visible
                                ? `Hide expression ${idx + 1}`
                                : `Show expression ${idx + 1}`
                            }
                          >
                            {expr.visible ? (
                              <Eye className="h-3 w-3" />
                            ) : (
                              <EyeOff className="h-3 w-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteGraphExpression(expr.id)}
                            className="rounded p-0.5 text-slate-500 transition hover:text-rose-400"
                            title="Delete expression"
                            aria-label={`Delete expression ${idx + 1}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {!isDefinition && unionOp && (
                        <UnionBoundsStrip
                          exprId={expr.id}
                          rowIndex={idx}
                          rowColor={expr.color}
                          operator={unionOp}
                          branchCount={plotSet ? plotSet.branches.length : null}
                          hasOperatorError={operatorError !== null}
                          hasWarning={Boolean(
                            plotSet &&
                              (plotSet.notes.length > 0 || plotSet.branches.length === 0)
                          )}
                          onChangeOperator={(patch) =>
                            handleUpdateUnionOperator(expr, patch)
                          }
                        />
                      )}

                      {isParametricRow && (
                        <div className="flex items-center gap-1.5 pl-5">
                          <label className="flex min-w-0 flex-1 items-center gap-1 font-mono text-[9px] text-slate-400">
                            <span className="shrink-0 select-none">t min</span>
                            <input
                              type="text"
                              spellCheck={false}
                              value={expr.tMin ?? ''}
                              placeholder="0"
                              aria-label={`Expression ${idx + 1} t min`}
                              onChange={(e) =>
                                onUpdateGraphExpression(expr.id, { tMin: e.target.value })
                              }
                              className="min-w-0 flex-1 rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-200 placeholder:text-slate-600 outline-none transition focus:border-cyan-500/70"
                            />
                          </label>
                          <label className="flex min-w-0 flex-1 items-center gap-1 font-mono text-[9px] text-slate-400">
                            <span className="shrink-0 select-none">t max</span>
                            <input
                              type="text"
                              spellCheck={false}
                              value={expr.tMax ?? ''}
                              placeholder="2*pi"
                              aria-label={`Expression ${idx + 1} t max`}
                              onChange={(e) =>
                                onUpdateGraphExpression(expr.id, { tMax: e.target.value })
                              }
                              className="min-w-0 flex-1 rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-200 placeholder:text-slate-600 outline-none transition focus:border-cyan-500/70"
                            />
                          </label>
                          <label className="flex min-w-0 items-center gap-1 font-mono text-[9px] text-slate-400">
                            <span className="shrink-0 select-none">steps</span>
                            <input
                              type="text"
                              spellCheck={false}
                              list={`graph-steps-${expr.id}`}
                              value={
                                expr.steps === undefined || expr.steps === 'auto'
                                  ? isFamilyRow
                                    ? '24'
                                    : 'Auto'
                                  : String(expr.steps)
                              }
                              placeholder="Auto"
                              aria-label={`Expression ${idx + 1} steps`}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                if (raw === '' || raw.toLowerCase() === 'auto') {
                                  onUpdateGraphExpression(expr.id, { steps: 'auto' });
                                  return;
                                }
                                const parsed = Number(raw);
                                onUpdateGraphExpression(expr.id, {
                                  steps: Number.isFinite(parsed) ? parsed : (raw as unknown as number),
                                });
                              }}
                              className="w-14 rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-200 placeholder:text-slate-600 outline-none transition focus:border-cyan-500/70"
                            />
                            <datalist id={`graph-steps-${expr.id}`}>
                              <option value="Auto" />
                              {STEPS_PRESETS.map((n) => (
                                <option key={n} value={String(n)} />
                              ))}
                            </datalist>
                          </label>
                        </div>
                      )}
                      {isExplicitRow && (
                        <label className="flex items-center gap-1.5 pl-5 font-mono text-[9px] text-slate-400">
                          <input
                            type="checkbox"
                            checked={expr.showKeyPoints !== false}
                            onChange={(e) =>
                              onUpdateGraphExpression(expr.id, { showKeyPoints: e.target.checked })
                            }
                          />
                          key points
                        </label>
                      )}
                      {rowNotes.length > 0 && !rowError && (
                        <div className="flex flex-col gap-0.5 pl-5">
                          {rowNotes.map((note, nIdx) => (
                            <div
                              key={nIdx}
                              className="font-mono text-[9px] text-amber-300/90"
                            >
                              {note}
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pl-5 text-[9px]">
                        <span
                          className={`truncate ${
                            rowError
                              ? 'text-rose-400/90'
                              : isDefinition
                                ? 'text-amber-300/80'
                                : 'text-slate-400'
                          }`}
                        >
                          {assumedTypeLabel}
                        </span>

                        {showOriginMeta && (
                          <div className="flex shrink-0 items-center gap-1.5 font-mono text-[9px] text-slate-500 tabular-nums">
                            <span title="Drag the curve's origin handle on the canvas to reposition it">
                              ({ox.toFixed(2)}, {oy.toFixed(2)})
                            </span>
                            {isOriginOffset && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onUpdateGraphExpression(expr.id, { origin: [0, 0] });
                                }}
                                title="Reset origin to (0, 0)"
                                className="text-cyan-400/90 transition hover:text-cyan-200"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {isSelectedGraph && compiled?.pleccativeDual && !rowError && (() => {
                        const d = compiled.pleccativeDual;
                        const basis6 = project6({ a: 0, b: 0, c: d });
                        return (
                          <div className="ml-5 flex flex-col gap-0.5 rounded border border-slate-800/90 bg-slate-950/80 px-1.5 py-1 font-mono text-[9px] text-slate-300 tabular-nums">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-slate-500">z</span>
                              <span className="truncate text-cyan-200">
                                {formatComplexPart(d.zr, d.zi)}
                              </span>
                            </div>
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-slate-500">w (η)</span>
                              <span className="truncate text-amber-200">
                                {formatComplexPart(d.wr, d.wi)}
                              </span>
                            </div>
                            <div className="flex items-baseline justify-between gap-2 border-t border-slate-800/70 pt-0.5">
                              <span className="shrink-0 text-slate-500">u⁰..u⁵</span>
                              <span
                                className="truncate text-slate-300"
                                title={`u-basis coefficients: ${formatPleccativeBasis6(basis6, 5)}`}
                              >
                                {formatPleccativeBasis6(basis6, 3)}
                              </span>
                            </div>
                          </div>
                        );
                      })()}

                      {rowError && (
                        <div className="flex items-center gap-1 pl-5 font-mono text-[9px] text-rose-400">
                          <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                          <span className="truncate" title={rowError}>
                            {rowError}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
