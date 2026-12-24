import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  CircleDot,
  Compass,
  Grid2x2,
  Grid3x3,
  History,
  Layers,
  Orbit,
  Redo2,
  SlidersHorizontal,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { WORMHOLE_SHAPES } from '../../utils/wormholeSdf';
import { getPolyhedronMeta, isPolyhedronShape } from '../../utils/polyhedra/polyhedronLibrary.ts';
import { HartCreditCaption, PolyhedronBadges, PolyhedronSourceLine } from '../../components/polyhedra/PolyhedronBadges';
import { SolverShapeGroups } from './SolverShapeGroups';
import {
  DEFAULT_SOLVER_GROUPS,
  candidateSdfIdsFromGroups,
  polyhedraTicked,
  type SolverGroupSelection,
} from './polyhedraSolverGroups';
import { getCachedPolyhedronIndex, loadPolyhedronIndex, ensurePolyhedraForShapes } from '../../utils/polyhedra/polyhedronLibrary.ts';
import { parseShapeId } from './evaluator';
import { setRadialGluePassThrough, getRadialGluePassThrough } from '../../utils/polyhedra/polyhedronGlue.ts';
import { SOLVER_BOUNDS, reevaluateCandidate } from './evaluator';
import {
  RECOMMENDED_PIN_MAX,
  RECOMMENDED_PIN_MIN,
  applySymmetryThroatToggle,
  buildSolverConstraints,
  createSeedPatternPins,
  formatPinCoord,
  summarizeWarpPins,
} from './pinUtils';
import type {
  FieldTypeFilter,
  PlacementMode,
  SolvedCandidate,
  SymmetryMode,
  ViewLayerMode,
  WarpPin,
  WarpSeedPattern,
} from './types';
import { useWarpFitSolver } from './useWarpFitSolver';
import { WarpPointMapCanvas } from './WarpPointMapCanvas';

export interface WarpFitSolverModalProps {
  open: boolean;
  onClose: () => void;
  /** Number of generators currently in the active Catastrophe Lab world. */
  existingGeneratorCount?: number;
  /** Session-retained pins from the previous time the modal was closed. */
  lastSessionPins: readonly WarpPin[];
  /** Persist the current sketch to session memory whenever pins change or modal closes. */
  onSaveSessionPins: (pins: WarpPin[]) => void;
  /** Write-once handoff callback invoked when the user commits a solved candidate to the world. */
  onCommitCandidate?: (candidate: SolvedCandidate, mode: PlacementMode) => void;
}

const FIELD_FILTER_OPTIONS: readonly { id: FieldTypeFilter; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'attractor', label: 'Attractor' },
  { id: 'repeller', label: 'Repeller' },
  { id: 'cusp', label: 'Cusp' },
];

const SYMMETRY_OPTIONS: readonly { id: SymmetryMode; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'radial4', label: 'Radial 4×' },
  { id: 'mirrorXY', label: 'Mirror X/Y' },
];

const POLARITY_LABEL: Record<string, string> = {
  unwarped: 'Unwarped',
  attractor: 'Attractor / Sink',
  repeller: 'Repeller / Barrier',
  cusp: 'Cusp / Fold Shear',
};

const FIELD_BADGE_LABEL: Record<SolvedCandidate['fieldType'], string> = {
  attractor: 'Attractor',
  repeller: 'Repeller',
  cusp: 'Cusp',
};

function formatMatchScoreTone(score: number): string {
  if (score >= 80) return 'text-emerald-300';
  if (score >= 55) return 'text-cyan-300';
  return 'text-amber-300';
}

function formatTransformSummary(params: SolvedCandidate['params']): string | null {
  const parts: string[] = [];
  const hasAniso =
    Math.abs(params.scaleX - 1) > 0.03 ||
    Math.abs(params.scaleY - 1) > 0.03 ||
    Math.abs(params.scaleZ - 1) > 0.03;
  if (hasAniso) {
    parts.push(
      `scale ${params.scaleX.toFixed(2)}×${params.scaleY.toFixed(2)}×${params.scaleZ.toFixed(2)}`
    );
  }
  const rx = Math.round((params.rotX * 180) / Math.PI);
  const ry = Math.round((params.rotY * 180) / Math.PI);
  const rz = Math.round((params.rotation * 180) / Math.PI);
  if (rx !== 0 || ry !== 0) {
    parts.push(`tilt ${rx}°/${ry}°/${rz}°`);
  } else if (rz !== 0) {
    parts.push(`rot ${rz}°`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

export const WarpFitSolverModal: React.FC<WarpFitSolverModalProps> = ({
  open,
  onClose,
  existingGeneratorCount = 0,
  lastSessionPins,
  onSaveSessionPins,
  onCommitCandidate,
}) => {
  const [pins, setPins] = useState<WarpPin[]>([]);
  const [undoStack, setUndoStack] = useState<WarpPin[][]>([]);
  const [redoStack, setRedoStack] = useState<WarpPin[][]>([]);
  const [selectedPinId, setSelectedPinId] = useState<number | null>(null);
  const [symmetry, setSymmetry] = useState<SymmetryMode>('none');
  const [viewLayer, setViewLayer] = useState<ViewLayerMode>('vectors-only');
  const [fieldFilter, setFieldFilter] = useState<FieldTypeFilter>('auto');
  const [shapeGroups, setShapeGroups] = useState<SolverGroupSelection>(DEFAULT_SOLVER_GROUPS);
  const [radialPassThrough, setRadialPassThrough] = useState<boolean>(getRadialGluePassThrough());
  const [allowAniso, setAllowAniso] = useState<boolean>(true);
  const [optimizeZDepth, setOptimizeZDepth] = useState<boolean>(false);
  const [fixedZDepth, setFixedZDepth] = useState<number>(0);
  const [autoSolve, setAutoSolve] = useState<boolean>(false);
  const [placementMode, setPlacementMode] = useState<PlacementMode>('replace');
  const [selectedCandidateIdx, setSelectedCandidateIdx] = useState<number | null>(null);
  const [resultsStale, setResultsStale] = useState<boolean>(false);
  const [fineTuneOpen, setFineTuneOpen] = useState<boolean>(false);
  const [validationHint, setValidationHint] = useState<string | null>(null);

  const {
    isSolving,
    isInterim,
    progress,
    candidates,
    lastRunMeta,
    error: solverError,
    runSolve,
    cancelSolve,
    clearResults,
    updateCandidateAt,
  } = useWarpFitSolver();

  const autoSolveTimerRef = useRef<number | null>(null);
  const userToggledViewLayerRef = useRef<boolean>(false);
  const summary = useMemo(() => summarizeWarpPins(pins), [pins]);

  const candidateCount = candidateSdfIdsFromGroups(shapeGroups, getCachedPolyhedronIndex()).length;

  const selectedPin = useMemo(
    () => pins.find((p) => p.id === selectedPinId) ?? null,
    [pins, selectedPinId]
  );

  // Automatically select top candidate & reveal the fitted grid preview when results arrive
  useEffect(() => {
    if (candidates.length > 0) {
      setSelectedCandidateIdx((prev) =>
        prev !== null && prev < candidates.length ? prev : 0
      );
      if (!userToggledViewLayerRef.current) {
        setViewLayer('fitted-grid');
      }
    } else {
      setSelectedCandidateIdx(null);
      setFineTuneOpen(false);
    }
  }, [candidates.length]);

  const selectedCandidate =
    selectedCandidateIdx !== null ? candidates[selectedCandidateIdx] ?? null : null;

  const selectedPinOutcome = useMemo(() => {
    if (!selectedPin || !selectedCandidate) return null;
    return selectedCandidate.pinOutcomes.find((o) => o.pinId === selectedPin.id) ?? null;
  }, [selectedCandidate, selectedPin]);

  const canSolveSketch = summary.displacedCount >= 2 || summary.throatCount >= 1;

  const triggerSolve = useCallback(
    (
      targetPins: readonly WarpPin[],
      filter: FieldTypeFilter,
      groups: SolverGroupSelection,
      aniso: boolean,
      zVal: number,
      optZ: boolean
    ) => {
      const s = summarizeWarpPins(targetPins);
      if (targetPins.length === 0) {
        setValidationHint('Place pins or choose a seed pattern, then drag ghosts to sketch a warp.');
        return;
      }
      if (s.displacedCount < 2 && s.throatCount === 0) {
        setValidationHint(
          `Drag at least 2 pin ghosts (currently ${s.displacedCount} displaced) to constrain an SDF fit.`
        );
        return;
      }
      setValidationHint(null);
      setResultsStale(false);
      setSelectedCandidateIdx(0);
      const start = async () => {
        let index = getCachedPolyhedronIndex();
        if (polyhedraTicked(groups)) {
          index = await loadPolyhedronIndex();
          const ids = candidateSdfIdsFromGroups(groups, index)
            .map((id) => parseShapeId(id))
            .filter((id) => isPolyhedronShape(id));
          await ensurePolyhedraForShapes(ids);
        }
        const constraints = buildSolverConstraints(filter, 'all-core', zVal, aniso, optZ);
        constraints.candidateSdfIds = candidateSdfIdsFromGroups(groups, index);
        if (constraints.candidateSdfIds.length === 0) {
          setValidationHint('Tick at least one shape group before solving.');
          return;
        }
        runSolve(targetPins, constraints);
      };
      void start();
    },
    [runSolve]
  );

  const scheduleAutoSolve = useCallback(
    (
      nextPins: readonly WarpPin[],
      filter: FieldTypeFilter,
      groups: SolverGroupSelection,
      aniso: boolean,
      zVal: number,
      optZ: boolean
    ) => {
      if (autoSolveTimerRef.current !== null) {
        window.clearTimeout(autoSolveTimerRef.current);
        autoSolveTimerRef.current = null;
      }
      if (candidates.length > 0) {
        setResultsStale(true);
      }
      if (!autoSolve) {
        return;
      }
      const s = summarizeWarpPins(nextPins);
      if (s.displacedCount < 2 && s.throatCount === 0) return;

      autoSolveTimerRef.current = window.setTimeout(() => {
        autoSolveTimerRef.current = null;
        triggerSolve(nextPins, filter, groups, aniso, zVal, optZ);
      }, 320);
    },
    [autoSolve, candidates.length, triggerSolve]
  );

  useEffect(() => {
    return () => {
      if (autoSolveTimerRef.current !== null) {
        window.clearTimeout(autoSolveTimerRef.current);
      }
    };
  }, []);

  const commitPins = useCallback(
    (nextPins: WarpPin[], previousPins?: WarpPin[]) => {
      const snapshot = previousPins ?? pins;
      setUndoStack((prev) => [...prev.slice(-39), snapshot]);
      setRedoStack([]);
      setPins(nextPins);
      setValidationHint(null);
      if (nextPins.length > 0) {
        onSaveSessionPins(nextPins);
        scheduleAutoSolve(
          nextPins,
          fieldFilter,
          shapeGroups,
          allowAniso,
          fixedZDepth,
          optimizeZDepth
        );
      } else {
        setResultsStale(false);
        clearResults();
      }
    },
    [
      allowAniso,
      clearResults,
      fieldFilter,
      fixedZDepth,
      onSaveSessionPins,
      optimizeZDepth,
      pins,
      scheduleAutoSolve,
      shapeGroups,
    ]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      setRedoStack((r) => [...r.slice(-39), pins]);
      setPins(restored);
      setValidationHint(null);
      if (restored.length > 0) {
        onSaveSessionPins(restored);
        scheduleAutoSolve(
          restored,
          fieldFilter,
          shapeGroups,
          allowAniso,
          fixedZDepth,
          optimizeZDepth
        );
      } else {
        setResultsStale(false);
        clearResults();
      }
      return prev.slice(0, -1);
    });
  }, [
    allowAniso,
    clearResults,
    fieldFilter,
    fixedZDepth,
    onSaveSessionPins,
    optimizeZDepth,
    pins,
    scheduleAutoSolve,
    shapeGroups,
  ]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      setUndoStack((u) => [...u.slice(-39), pins]);
      setPins(restored);
      setValidationHint(null);
      if (restored.length > 0) {
        onSaveSessionPins(restored);
        scheduleAutoSolve(
          restored,
          fieldFilter,
          shapeGroups,
          allowAniso,
          fixedZDepth,
          optimizeZDepth
        );
      } else {
        setResultsStale(false);
        clearResults();
      }
      return prev.slice(0, -1);
    });
  }, [
    allowAniso,
    clearResults,
    fieldFilter,
    fixedZDepth,
    onSaveSessionPins,
    optimizeZDepth,
    pins,
    scheduleAutoSolve,
    shapeGroups,
  ]);

  const handleSeedPattern = (pattern: WarpSeedPattern) => {
    const seeded = createSeedPatternPins(pattern, 1);
    clearResults();
    commitPins(seeded, [...pins]);
    setSelectedPinId(seeded[0]?.id ?? null);
  };

  const handleClearPins = () => {
    if (pins.length === 0) return;
    clearResults();
    commitPins([], [...pins]);
    setSelectedPinId(null);
  };

  const handleRestoreLastSketch = () => {
    if (lastSessionPins.length === 0) return;
    const restored = lastSessionPins.map((p) => ({
      ...p,
      startXY: [...p.startXY] as [number, number],
      targetXY: [...p.targetXY] as [number, number],
    }));
    commitPins(restored, [...pins]);
    setSelectedPinId(restored[0]?.id ?? null);
  };

  const handleToggleSelectedPinThroat = () => {
    if (!selectedPin) return;
    const next = applySymmetryThroatToggle(pins, selectedPin.id, symmetry);
    commitPins(next, [...pins]);
  };

  const handleSelectedPinWeightChange = (weight: number) => {
    if (!selectedPin) return;
    const clamped = Math.max(0.25, Math.min(3, Math.round(weight * 20) / 20));
    const next = pins.map((p) =>
      p.id === selectedPin.id ? { ...p, weight: clamped } : p
    );
    commitPins(next, [...pins]);
  };

  const handleDeleteSelectedPin = () => {
    if (!selectedPin) return;
    const next = pins.filter((p) => p.id !== selectedPin.id);
    commitPins(next, [...pins]);
    setSelectedPinId(null);
  };

  const handleFieldFilterChange = (nextFilter: FieldTypeFilter) => {
    setFieldFilter(nextFilter);
    setValidationHint(null);
    scheduleAutoSolve(pins, nextFilter, shapeGroups, allowAniso, fixedZDepth, optimizeZDepth);
  };

  const handleShapeGroupsChange = (next: SolverGroupSelection) => {
    setShapeGroups(next);
    setValidationHint(null);
    scheduleAutoSolve(pins, fieldFilter, next, allowAniso, fixedZDepth, optimizeZDepth);
  };

  const handleAnisoChange = (nextAniso: boolean) => {
    setAllowAniso(nextAniso);
    setValidationHint(null);
    scheduleAutoSolve(pins, fieldFilter, shapeGroups, nextAniso, fixedZDepth, optimizeZDepth);
  };

  const handleOptimizeZChange = (nextOptZ: boolean) => {
    setOptimizeZDepth(nextOptZ);
    setValidationHint(null);
    scheduleAutoSolve(pins, fieldFilter, shapeGroups, allowAniso, fixedZDepth, nextOptZ);
  };

  const handleFixedZChange = (nextZ: number) => {
    setFixedZDepth(nextZ);
    setValidationHint(null);
    scheduleAutoSolve(pins, fieldFilter, shapeGroups, allowAniso, nextZ, optimizeZDepth);
  };

  const handleFineTuneParam = (
    key: keyof SolvedCandidate['params'],
    value: number
  ) => {
    if (!selectedCandidate || selectedCandidateIdx === null) return;
    const patched: SolvedCandidate = {
      ...selectedCandidate,
      params: {
        ...selectedCandidate.params,
        [key]: value,
      },
    };
    const rescored = reevaluateCandidate(pins, patched, 80);
    updateCandidateAt(selectedCandidateIdx, rescored);
  };

  const handleRequestClose = useCallback(() => {
    if (autoSolveTimerRef.current !== null) {
      window.clearTimeout(autoSolveTimerRef.current);
      autoSolveTimerRef.current = null;
    }
    cancelSolve();
    if (pins.length > 0) {
      onSaveSessionPins(pins);
    }
    onClose();
  }, [cancelSolve, onClose, onSaveSessionPins, pins]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const inInput =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement;

      if (e.key === 'Escape') {
        e.preventDefault();
        handleRequestClose();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (!inInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === '1' && candidates.length >= 1) {
          setSelectedCandidateIdx(0);
          return;
        }
        if (e.key === '2' && candidates.length >= 2) {
          setSelectedCandidateIdx(1);
          return;
        }
        if (e.key === '3' && candidates.length >= 3) {
          setSelectedCandidateIdx(2);
          return;
        }
      }
      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        selectedPinId !== null &&
        !inInput
      ) {
        e.preventDefault();
        const next = pins.filter((p) => p.id !== selectedPinId);
        commitPins(next, [...pins]);
        setSelectedPinId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    candidates.length,
    commitPins,
    handleRedo,
    handleRequestClose,
    handleUndo,
    open,
    pins,
    selectedPinId,
  ]);

  if (!open) return null;

  const pinCountTone =
    pins.length === 0
      ? 'text-slate-500'
      : pins.length < RECOMMENDED_PIN_MIN
        ? 'text-amber-300'
        : pins.length <= RECOMMENDED_PIN_MAX
          ? 'text-emerald-300'
          : 'text-cyan-300';

  const canRestoreSession = pins.length === 0 && lastSessionPins.length > 0;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Warp-to-SDF Inverse Solver"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleRequestClose();
      }}
    >
      <section className="flex h-[min(86vh,780px)] w-[min(92vw,1220px)] flex-col overflow-hidden rounded-lg border border-slate-700/90 bg-[var(--theme-panel)] text-slate-100 shadow-2xl">
        {/* Top Modal Header */}
        <header className="flex items-center justify-between gap-4 border-b border-slate-800 bg-slate-950/95 px-4 py-3">
          <div className="flex min-w-0 items-baseline gap-3">
            <div className="flex items-center gap-2">
              <Orbit className="h-4 w-4 shrink-0 text-cyan-400" />
              <h2 className="whitespace-nowrap text-sm font-semibold tracking-tight text-slate-100">
                Fit SDF from Warp
              </h2>
            </div>
            <span className="hidden truncate font-mono text-[11px] text-slate-400 md:inline">
              1. Sketch Pin Map · 2. Solve &amp; Compare · 3. Place in World
            </span>
          </div>

          <button
            type="button"
            onClick={handleRequestClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-800 bg-slate-900 text-slate-300 transition hover:border-rose-500/70 hover:text-rose-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
            title="Close Warp Solver (Esc)"
            aria-label="Close Warp Solver"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </header>

        {/* Main 70 / 30 Workspace Split */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[7fr_3fr]">
          {/* Left Pane (70%): Quick-Start Toolbar + Point-Map Canvas */}
          <div className="flex min-h-0 flex-col border-b border-slate-800 lg:border-r lg:border-b-0">
            {/* Quick-Start Helpers Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/75 px-3 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Seed
                </span>
                <button
                  type="button"
                  onClick={() => handleSeedPattern('concentric-ring')}
                  className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-700/90 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:border-cyan-500/70 hover:text-cyan-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
                  title="Drop 12 unwarped pins in two concentric rings (4 inner + 8 outer)"
                >
                  <CircleDot className="h-3 w-3 text-cyan-400" />
                  <span>Concentric Ring</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSeedPattern('patch-3x3')}
                  className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-700/90 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:border-cyan-500/70 hover:text-cyan-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
                  title="Drop a centered 3×3 patch of 9 unwarped pins"
                >
                  <Grid3x3 className="h-3 w-3 text-cyan-400" />
                  <span>3×3 Patch</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSeedPattern('patch-4x4')}
                  className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-700/90 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:border-cyan-500/70 hover:text-cyan-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
                  title="Drop a centered 4×4 patch of 16 unwarped pins"
                >
                  <Grid2x2 className="h-3 w-3 text-cyan-400" />
                  <span>4×4 Patch</span>
                </button>

                <span className="mx-1 hidden h-4 w-px bg-slate-800 sm:inline-block" />

                {/* Symmetry Brush Segmented Toggle */}
                <span className="mr-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Symmetry
                </span>
                <div
                  role="group"
                  aria-label="Symmetry Brush"
                  className="flex items-center rounded border border-slate-800 bg-slate-950 p-0.5"
                >
                  {SYMMETRY_OPTIONS.map((opt) => {
                    const active = symmetry === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSymmetry(opt.id)}
                        aria-pressed={active}
                        className={`shrink-0 whitespace-nowrap rounded px-2 py-0.5 text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400 ${
                          active
                            ? 'bg-slate-800 text-cyan-200'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Side Toolbar Controls: View Layer, Undo, Clear, Restore */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    userToggledViewLayerRef.current = true;
                    setViewLayer((prev) =>
                      prev === 'vectors-only' ? 'fitted-grid' : 'vectors-only'
                    );
                  }}
                  aria-pressed={viewLayer === 'fitted-grid'}
                  className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded border px-2 py-1 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400 ${
                    viewLayer === 'fitted-grid'
                      ? 'border-cyan-500/60 bg-cyan-950/45 text-cyan-200'
                      : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-slate-100'
                  }`}
                  title="Toggle fitted Verlet grid overlay preview"
                >
                  <Layers className="h-3 w-3" />
                  <span>{viewLayer === 'fitted-grid' ? 'Grid Overlay' : 'Vectors Only'}</span>
                </button>

                {canRestoreSession && (
                  <button
                    type="button"
                    onClick={handleRestoreLastSketch}
                    className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-cyan-500/50 bg-cyan-950/35 px-2 py-1 text-[11px] font-medium text-cyan-200 transition hover:border-cyan-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
                    title={`Restore previous sketch (${lastSessionPins.length} pins)`}
                  >
                    <History className="h-3 w-3" />
                    <span>Restore Last Sketch</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={undoStack.length === 0}
                  className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:border-slate-700 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
                  title="Undo last pin action (Ctrl/Cmd+Z)"
                >
                  <Undo2 className="h-3 w-3" />
                  <span>Undo</span>
                </button>

                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={redoStack.length === 0}
                  className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:border-slate-700 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
                  title="Redo pin action (Ctrl/Cmd+Shift+Z)"
                  aria-label="Redo"
                >
                  <Redo2 className="h-3 w-3" />
                </button>

                <button
                  type="button"
                  onClick={handleClearPins}
                  disabled={pins.length === 0}
                  className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:border-rose-500/60 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
                  title="Clear all pins from the point map"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Clear</span>
                </button>
              </div>
            </div>

            {/* Dual-Sheet Interactive Point-Map Canvas */}
            <WarpPointMapCanvas
              pins={pins}
              selectedPinId={selectedPinId}
              symmetry={symmetry}
              viewLayer={viewLayer}
              summary={summary}
              activeCandidate={selectedCandidate}
              onSelectPin={setSelectedPinId}
              onPreviewPins={(nextPins) => {
                setPins(nextPins);
                if (candidates.length > 0) setResultsStale(true);
              }}
              onCommitPins={commitPins}
            />

            {/* Bottom Pin Count & Gesture Legend Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-950/85 px-3 py-1.5 font-mono text-[10px]">
              <div className="flex items-center gap-2 tabular-nums">
                <span className={pinCountTone}>
                  {pins.length} {pins.length === 1 ? 'pin' : 'pins'}
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-slate-400">
                  sweet spot {RECOMMENDED_PIN_MIN}–{RECOMMENDED_PIN_MAX}
                </span>
                {summary.throatCount > 0 && (
                  <>
                    <span className="text-slate-600">·</span>
                    <span className="text-purple-300">
                      {summary.throatCount} throat
                    </span>
                  </>
                )}
              </div>

              <span className="text-slate-500">
                Drag empty: add pin · Drag ring/dot: move · Double-click ring: throat · Right-click: delete
              </span>
            </div>
          </div>

          {/* Right Pane (30%): Solver Inspector */}
          <aside className="flex min-h-0 flex-col bg-slate-950/60">
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
              {/* Field Type Filter */}
              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Field Type Filter
                </label>
                <div
                  role="group"
                  aria-label="Field Type Filter"
                  className="grid grid-cols-4 gap-0.5 rounded border border-slate-800 bg-slate-950 p-0.5"
                >
                  {FIELD_FILTER_OPTIONS.map((opt) => {
                    const active = fieldFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleFieldFilterChange(opt.id)}
                        aria-pressed={active}
                        className={`whitespace-nowrap rounded px-1.5 py-1 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400 ${
                          active
                            ? 'bg-slate-800 text-cyan-200'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Shape groups + 3D Tilt & Stretch Option */}
              <div className="flex flex-col gap-2">
                <SolverShapeGroups groups={shapeGroups} onChange={handleShapeGroupsChange} />
                <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px] text-slate-300">
                  <span>Radial glue: pass direction through (debug)</span>
                  <input
                    type="checkbox"
                    checked={radialPassThrough}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setRadialPassThrough(next);
                      setRadialGluePassThrough(next);
                    }}
                    className="h-3.5 w-3.5 accent-cyan-400"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px] text-slate-300">
                  <span>Optimize 3D tilt &amp; axis stretch</span>
                  <input
                    type="checkbox"
                    checked={allowAniso}
                    onChange={(e) => handleAnisoChange(e.target.checked)}
                    className="h-3.5 w-3.5 accent-cyan-400"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px] text-slate-300">
                  <span>Optimize Z-depth ([-1.5, 1.5])</span>
                  <input
                    type="checkbox"
                    checked={optimizeZDepth}
                    onChange={(e) => handleOptimizeZChange(e.target.checked)}
                    className="h-3.5 w-3.5 accent-cyan-400"
                  />
                </label>

                {!optimizeZDepth && (
                  <div className="flex items-center gap-2 font-mono text-[10px] text-slate-400">
                    <span className="shrink-0">Fixed Z</span>
                    <input
                      type="range"
                      min={SOLVER_BOUNDS.zMin}
                      max={SOLVER_BOUNDS.zMax}
                      step={0.05}
                      value={fixedZDepth}
                      onChange={(e) => handleFixedZChange(Number(e.target.value))}
                      className="h-1 flex-1 accent-cyan-400"
                      aria-label="Fixed Z depth"
                    />
                    <span className="w-10 shrink-0 text-right tabular-nums text-slate-200">
                      {formatPinCoord(fixedZDepth)}
                    </span>
                  </div>
                )}
              </div>

              {/* Live Sketch Telemetry (Stage 0 Geometric Preview) */}
              <div className="flex flex-col gap-2 border-t border-slate-800/80 pt-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Warp Sketch Summary
                  </span>
                  {summary.centroid && (
                    <span className="font-mono text-[10px] tabular-nums text-slate-400">
                      center ({formatPinCoord(summary.centroid[0])}, {formatPinCoord(summary.centroid[1])})
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
                  <div className="rounded border border-slate-800/90 bg-slate-950/70 px-2.5 py-1.5">
                    <div className="text-[9px] uppercase tracking-wider text-slate-500">
                      Displaced Pins
                    </div>
                    <div className="mt-0.5 text-slate-100">
                      {summary.displacedCount} / {summary.pinCount}
                    </div>
                  </div>
                  <div className="rounded border border-slate-800/90 bg-slate-950/70 px-2.5 py-1.5">
                    <div className="text-[9px] uppercase tracking-wider text-slate-500">
                      Mean Pull
                    </div>
                    <div className="mt-0.5 text-slate-100">
                      {summary.meanDisplacement.toFixed(2)} u
                    </div>
                  </div>
                  <div className="col-span-2 rounded border border-slate-800/90 bg-slate-950/70 px-2.5 py-1.5">
                    <div className="text-[9px] uppercase tracking-wider text-slate-500">
                      Estimated Polarity
                    </div>
                    <div className="mt-0.5 text-cyan-200">
                      {POLARITY_LABEL[summary.estimatedPolarity]}
                    </div>
                  </div>
                </div>
              </div>

              {/* Selected Pin Quick Controls */}
              {selectedPin && (
                <div className="flex flex-col gap-2 border-t border-slate-800/80 pt-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Pin #{selectedPin.id}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-slate-400">
                      ({formatPinCoord(selectedPin.startXY[0])}, {formatPinCoord(selectedPin.startXY[1])})
                      {' → '}
                      ({formatPinCoord(selectedPin.targetXY[0])}, {formatPinCoord(selectedPin.targetXY[1])})
                    </span>
                  </div>

                  {selectedPinOutcome && (
                    <div className="flex items-baseline justify-between gap-2 font-mono text-[10px] tabular-nums">
                      <span className="text-slate-500">Fitted landing</span>
                      {selectedPin.expectThroat !== selectedPinOutcome.crossedThroat ? (
                        <span className="text-rose-300">
                          {selectedPin.expectThroat ? 'Missed throat' : 'Swallowed unexpectedly'}
                        </span>
                      ) : selectedPin.expectThroat ? (
                        <span className="text-purple-300">Captured by throat</span>
                      ) : (
                        <span
                          className={
                            selectedPinOutcome.errorDist < 0.15
                              ? 'text-emerald-300'
                              : selectedPinOutcome.errorDist < 0.45
                                ? 'text-amber-300'
                                : 'text-rose-300'
                          }
                        >
                          err {selectedPinOutcome.errorDist.toFixed(3)} u
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-2 font-mono text-[10px] text-slate-400">
                    <span className="shrink-0">Weight</span>
                    <input
                      type="range"
                      min={0.25}
                      max={3}
                      step={0.25}
                      value={selectedPin.weight ?? 1}
                      onChange={(e) => handleSelectedPinWeightChange(Number(e.target.value))}
                      className="h-1 flex-1 accent-cyan-400"
                      aria-label={`Weight for pin ${selectedPin.id}`}
                    />
                    <span className="w-9 shrink-0 text-right tabular-nums text-slate-200">
                      {(selectedPin.weight ?? 1).toFixed(2)}×
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleToggleSelectedPinThroat}
                      aria-pressed={selectedPin.expectThroat}
                      className={`flex-1 whitespace-nowrap rounded border px-2 py-1 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400 ${
                        selectedPin.expectThroat
                          ? 'border-purple-400/70 bg-purple-950/50 text-purple-200'
                          : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-purple-500/50 hover:text-purple-200'
                      }`}
                    >
                      {selectedPin.expectThroat ? 'Throat / Swallowed: On' : 'Mark Throat / Swallowed'}
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteSelectedPin}
                      className="flex shrink-0 items-center justify-center rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-400 transition hover:border-rose-500/60 hover:text-rose-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
                      title="Delete selected pin (Delete)"
                      aria-label={`Delete pin ${selectedPin.id}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Primary Solve Action + Auto-Solve Toggle + Live Progress */}
              <div className="flex flex-col gap-2 border-t border-slate-800/80 pt-3">
                {isSolving ? (
                  <button
                    type="button"
                    onClick={cancelSolve}
                    className="flex w-full items-center justify-center gap-2 whitespace-nowrap rounded border border-rose-500/70 bg-rose-950/45 px-3 py-2 text-xs font-semibold text-rose-100 transition hover:border-rose-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rose-300"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span>Cancel Solve</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      triggerSolve(
                        pins,
                        fieldFilter,
                        shapeGroups,
                        allowAniso,
                        fixedZDepth,
                        optimizeZDepth
                      )
                    }
                    className="flex w-full items-center justify-center gap-2 whitespace-nowrap rounded border border-cyan-500/70 bg-cyan-950/55 px-3 py-2 text-xs font-semibold text-cyan-100 transition hover:border-cyan-400 hover:bg-cyan-900/55 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-300"
                  >
                    <Compass className="h-3.5 w-3.5" />
                    <span>{resultsStale ? 'Re-Solve SDF' : 'Solve SDF'}</span>
                  </button>
                )}

                <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px] text-slate-300">
                  <span>Auto-Solve on pin release</span>
                  <input
                    type="checkbox"
                    checked={autoSolve}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setAutoSolve(next);
                      if (next && canSolveSketch && !isSolving) {
                        triggerSolve(
                          pins,
                          fieldFilter,
                          shapeGroups,
                          allowAniso,
                          fixedZDepth,
                          optimizeZDepth
                        );
                      }
                    }}
                    className="h-3.5 w-3.5 accent-cyan-400"
                  />
                </label>

                {isSolving && progress && (
                  <div className="flex flex-col gap-1.5 rounded border border-slate-800 bg-slate-950/90 px-2.5 py-2">
                    <div className="flex items-baseline justify-between gap-2 font-mono text-[10px]">
                      <span className="truncate text-slate-300">{progress.detail}</span>
                      <span className="shrink-0 tabular-nums text-cyan-300">
                        {progress.shapesTotal
                          ? `${progress.shapesDone ?? 0}/${progress.shapesTotal}`
                          : `${progress.percent}%`}
                      </span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded bg-slate-800">
                      <div
                        className="h-full bg-cyan-400 transition-[width] duration-150"
                        style={{ width: `${Math.max(4, Math.min(100, progress.percent))}%` }}
                      />
                    </div>
                    {progress.bestLabel && (
                      <p className="font-mono text-[10px] text-slate-400">
                        Best so far: {progress.bestLabel}
                        {progress.bestScore !== undefined ? ` · ${progress.bestScore.toFixed(1)}` : ''}
                      </p>
                    )}
                  </div>
                )}

                {(validationHint || solverError) && (
                  <p className="rounded border border-amber-500/40 bg-amber-950/30 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-amber-200">
                    {solverError ?? validationHint}
                  </p>
                )}
              </div>

              {/* Ranked Results List (Top 3 Matches) */}
              <div className="flex flex-1 flex-col gap-2 border-t border-slate-800/80 pt-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Ranked Results
                  </span>
                  <span
                    className={`font-mono text-[10px] tabular-nums ${
                      isInterim
                        ? 'text-cyan-300'
                        : resultsStale
                          ? 'text-amber-300'
                          : 'text-slate-500'
                    }`}
                  >
                    {isSolving && isInterim
                      ? 'Converging…'
                      : resultsStale
                        ? 'Out of sync · Re-solve'
                        : lastRunMeta
                          ? `${lastRunMeta.evaluations} evals · ${lastRunMeta.elapsedMs} ms`
                          : 'Top 3 Matches'}
                  </span>
                </div>

                <p className="rounded border border-slate-800/80 bg-slate-950/60 px-2.5 py-1.5 text-[10px] leading-relaxed text-slate-400">
                  Single-generator fit scored on an empty field. Multiple 3D parameter sets (e.g. z,
                  radius, strength, scaleZ) can yield similar 2D warps.
                </p>

                {candidates.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center rounded border border-dashed border-slate-800/90 bg-slate-950/40 px-3 py-5 text-center">
                    <p className="text-[11px] font-medium text-slate-300">
                      {isSolving ? 'Fitting SDF candidates…' : 'No fitted SDF candidates yet'}
                    </p>
                    <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                      Sketch 6–20 warped pins on the canvas and run Solve SDF to
                      rank the best matching SDF geometry, field type, and landing RMS.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {candidates.slice(0, 3).map((cand, idx) => {
                      const active = selectedCandidateIdx === idx;
                      const shapeId = parseShapeId(cand.sdfId);
                      const shapeMeta = WORMHOLE_SHAPES.find(
                        (s) => String(s.id) === cand.sdfId
                      );
                      const polyMeta = isPolyhedronShape(shapeId) ? getPolyhedronMeta(shapeId) : null;
                      const transformLine = formatTransformSummary(cand.params);
                      const zSuffix =
                        Math.abs(cand.params.z) > 0.015
                          ? `, ${formatPinCoord(cand.params.z)}`
                          : '';
                      return (
                        <button
                          key={`${cand.sdfId}-${cand.fieldType}-${idx}`}
                          type="button"
                          onClick={() => setSelectedCandidateIdx(idx)}
                          aria-pressed={active}
                          className={`flex flex-col gap-1 rounded border px-2.5 py-2 text-left transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400 ${
                            active
                              ? 'border-cyan-500/80 bg-cyan-950/40 text-slate-100'
                              : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-xs font-medium">
                              #{idx + 1} {polyMeta?.name ?? shapeMeta?.label ?? cand.sdfId} ·{' '}
                              {FIELD_BADGE_LABEL[cand.fieldType]}
                            </span>
                            <span
                              title="Heuristic fit score (0–100%, normalized from landing RMS and throat match rate)"
                              className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums ${formatMatchScoreTone(
                                cand.matchScore
                              )}`}
                            >
                              Fit {cand.matchScore.toFixed(1)}%
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] tabular-nums text-slate-400">
                            <span title="Pure Euclidean RMS landing error across matched non-throat pins">
                              Landing RMS {cand.rmsError.toFixed(3)} u
                            </span>
                            {cand.throatMismatches > 0 && (
                              <>
                                <span>·</span>
                                <span className="text-rose-300">
                                  {cand.throatMismatches} throat{' '}
                                  {cand.throatMismatches === 1 ? 'miss' : 'misses'}
                                </span>
                              </>
                            )}
                            <span>·</span>
                            <span>str {cand.params.distortionStrength.toFixed(2)}</span>
                            <span>·</span>
                            <span>r {cand.params.throatRadius.toFixed(2)}</span>
                          </div>
                          <div className="font-mono text-[9.5px] tabular-nums text-slate-500">
                            pos ({formatPinCoord(cand.params.x)}, {formatPinCoord(cand.params.y)}
                            {zSuffix})
                            {transformLine ? ` · ${transformLine}` : ''}
                          </div>
                          {polyMeta && (
                            <div className="flex flex-col gap-0.5">
                              <PolyhedronBadges model={polyMeta} />
                              <PolyhedronSourceLine model={polyMeta} />
                            </div>
                          )}
                        </button>
                      );
                    })}

                    {/* Collapsible Candidate Fine-Tune Drawer */}
                    {selectedCandidate && !isSolving && !resultsStale && (
                      <div className="mt-1 rounded border border-slate-800/90 bg-slate-950/75">
                        <button
                          type="button"
                          onClick={() => setFineTuneOpen((prev) => !prev)}
                          aria-expanded={fineTuneOpen}
                          className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:text-cyan-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
                        >
                          <span className="flex items-center gap-1.5">
                            <SlidersHorizontal className="h-3 w-3 text-cyan-400" />
                            <span>Fine-Tune Selected Candidate</span>
                          </span>
                          {fineTuneOpen ? (
                            <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
                          )}
                        </button>

                        {fineTuneOpen && (
                          <div className="flex flex-col gap-1.5 border-t border-slate-800/80 px-2.5 py-2 font-mono text-[10px] text-slate-400">
                            <div className="flex items-center gap-2">
                              <span className="w-12 shrink-0">Pos X</span>
                              <input
                                type="range"
                                min={SOLVER_BOUNDS.xMin}
                                max={SOLVER_BOUNDS.xMax}
                                step={0.05}
                                value={selectedCandidate.params.x}
                                onChange={(e) => handleFineTuneParam('x', Number(e.target.value))}
                                className="h-1 flex-1 accent-cyan-400"
                              />
                              <span className="w-11 text-right tabular-nums text-slate-200">
                                {formatPinCoord(selectedCandidate.params.x)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="w-12 shrink-0">Pos Y</span>
                              <input
                                type="range"
                                min={SOLVER_BOUNDS.yMin}
                                max={SOLVER_BOUNDS.yMax}
                                step={0.05}
                                value={selectedCandidate.params.y}
                                onChange={(e) => handleFineTuneParam('y', Number(e.target.value))}
                                className="h-1 flex-1 accent-cyan-400"
                              />
                              <span className="w-11 text-right tabular-nums text-slate-200">
                                {formatPinCoord(selectedCandidate.params.y)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="w-12 shrink-0">Pos Z</span>
                              <input
                                type="range"
                                min={SOLVER_BOUNDS.zMin}
                                max={SOLVER_BOUNDS.zMax}
                                step={0.05}
                                value={selectedCandidate.params.z}
                                onChange={(e) => handleFineTuneParam('z', Number(e.target.value))}
                                className="h-1 flex-1 accent-cyan-400"
                              />
                              <span className="w-11 text-right tabular-nums text-slate-200">
                                {formatPinCoord(selectedCandidate.params.z)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="w-12 shrink-0">Strength</span>
                              <input
                                type="range"
                                min={SOLVER_BOUNDS.strengthMin}
                                max={SOLVER_BOUNDS.strengthMax}
                                step={0.05}
                                value={selectedCandidate.params.distortionStrength}
                                onChange={(e) =>
                                  handleFineTuneParam('distortionStrength', Number(e.target.value))
                                }
                                className="h-1 flex-1 accent-cyan-400"
                              />
                              <span className="w-11 text-right tabular-nums text-slate-200">
                                {selectedCandidate.params.distortionStrength.toFixed(2)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="w-12 shrink-0">Radius</span>
                              <input
                                type="range"
                                min={SOLVER_BOUNDS.radiusMin}
                                max={SOLVER_BOUNDS.radiusMax}
                                step={0.02}
                                value={selectedCandidate.params.throatRadius}
                                onChange={(e) =>
                                  handleFineTuneParam('throatRadius', Number(e.target.value))
                                }
                                className="h-1 flex-1 accent-cyan-400"
                              />
                              <span className="w-11 text-right tabular-nums text-slate-200">
                                {selectedCandidate.params.throatRadius.toFixed(2)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="w-12 shrink-0">Scale Z</span>
                              <input
                                type="range"
                                min={SOLVER_BOUNDS.scaleMin}
                                max={SOLVER_BOUNDS.scaleMax}
                                step={0.05}
                                value={selectedCandidate.params.scaleZ}
                                onChange={(e) =>
                                  handleFineTuneParam('scaleZ', Number(e.target.value))
                                }
                                className="h-1 flex-1 accent-cyan-400"
                              />
                              <span className="w-11 text-right tabular-nums text-slate-200">
                                {selectedCandidate.params.scaleZ.toFixed(2)}×
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="w-12 shrink-0">Roll</span>
                              <input
                                type="range"
                                min={-180}
                                max={180}
                                step={2}
                                value={Math.round(
                                  (selectedCandidate.params.rotation * 180) / Math.PI
                                )}
                                onChange={(e) =>
                                  handleFineTuneParam(
                                    'rotation',
                                    (Number(e.target.value) * Math.PI) / 180
                                  )
                                }
                                className="h-1 flex-1 accent-cyan-400"
                              />
                              <span className="w-11 text-right tabular-nums text-slate-200">
                                {Math.round((selectedCandidate.params.rotation * 180) / Math.PI)}°
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Footer Actions */}
            <footer className="flex flex-col gap-2 border-t border-slate-800 bg-slate-950/90 px-4 py-3">
              {existingGeneratorCount > 0 && (
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="text-slate-400">
                    World has {existingGeneratorCount}{' '}
                    {existingGeneratorCount === 1 ? 'generator' : 'generators'}
                  </span>
                  <div
                    role="group"
                    aria-label="Placement mode"
                    className="flex items-center rounded border border-slate-800 bg-slate-950 p-0.5 font-mono"
                  >
                    <button
                      type="button"
                      onClick={() => setPlacementMode('replace')}
                      aria-pressed={placementMode === 'replace'}
                      title="Replace existing generators so the placed world matches this empty-field fit"
                      className={`rounded px-1.5 py-0.5 transition ${
                        placementMode === 'replace'
                          ? 'bg-slate-800 text-cyan-200'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Replace (Exact)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlacementMode('append')}
                      aria-pressed={placementMode === 'append'}
                      title="Append onto existing generators (combined fields will shift pin landings)"
                      className={`rounded px-1.5 py-0.5 transition ${
                        placementMode === 'append'
                          ? 'bg-slate-800 text-amber-200'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Append
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleRequestClose}
                  className="whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-600 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    !selectedCandidate ||
                    !onCommitCandidate ||
                    resultsStale ||
                    isSolving ||
                    isInterim
                  }
                  onClick={() => {
                    if (
                      selectedCandidate &&
                      onCommitCandidate &&
                      !resultsStale &&
                      !isSolving &&
                      !isInterim
                    ) {
                      const mode: PlacementMode =
                        existingGeneratorCount > 0 ? placementMode : 'replace';
                      onCommitCandidate(selectedCandidate, mode);
                      handleRequestClose();
                    }
                  }}
                  className="whitespace-nowrap rounded border border-cyan-500/70 bg-cyan-600/80 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-cyan-500/85 disabled:cursor-not-allowed disabled:border-slate-800 disabled:bg-slate-900 disabled:text-slate-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-300"
                  title={
                    isSolving || isInterim
                      ? 'Wait for the solver to finish before placing in the world'
                      : resultsStale
                        ? 'Sketch or solver settings changed — click Re-Solve SDF to refresh the fit'
                        : !selectedCandidate
                          ? 'Solve and select a candidate SDF before placing it in the world'
                          : existingGeneratorCount > 0 && placementMode === 'append'
                            ? 'Append this generator to existing world generators (combined warp will differ from empty-field fit)'
                            : existingGeneratorCount > 0
                              ? 'Replace existing generators with this single fitted SDF so world landings match the inverse model'
                              : 'Place the selected fitted SDF generator into the Catastrophe Lab world'
                  }
                >
                  {existingGeneratorCount > 0
                    ? placementMode === 'replace'
                      ? 'Replace World'
                      : 'Append to World'
                    : 'Place in World'}
                </button>
              </div>
              <HartCreditCaption />
            </footer>
          </aside>
        </div>
      </section>
    </div>
  );
};
