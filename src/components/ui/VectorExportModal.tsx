import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  Download,
  Image as ImageIcon,
  Layers,
  Loader2,
  X,
} from 'lucide-react';
import {
  triggerPngFromSvgDownload,
  triggerSvgFileDownload,
  type CatastropheVectorLayerFlags,
  type ExplorerVectorLayerFlags,
  type VectorColorMode,
  type VectorDetailLevel,
  type VectorExportResult,
} from '../../utils/vectorLayerExport';
import { copyJsonToClipboard } from '../../utils/sceneExportJson';

export interface VectorExportModalOptions {
  width: number;
  height: number;
  transparentBackground: boolean;
  detail: VectorDetailLevel;
  colorMode: VectorColorMode;
  strokeScale: number;
  catastropheLayers: CatastropheVectorLayerFlags;
  explorerLayers: ExplorerVectorLayerFlags;
}

export interface VectorExportModalProps {
  open: boolean;
  onClose: () => void;
  mode: 'explorer' | 'catastrophe';
  isMetricMode?: boolean;
  accent: 'fuchsia' | 'cyan';
  viewportAspect: number;
  initialCatastropheLayers: CatastropheVectorLayerFlags;
  initialExplorerLayers: ExplorerVectorLayerFlags;
  hasPaintedField?: boolean;
  hasParticles?: boolean;
  hasAnimationPath?: boolean;
  filenamePrefix: string;
  generateSvg: (opts: VectorExportModalOptions) => VectorExportResult;
}

interface LayerToggleItem {
  key: string;
  label: string;
  hint: string;
  emptyHint?: string;
}

const CATASTROPHE_SDF_LAYERS: readonly LayerToggleItem[] = [
  {
    key: 'cartesianGrid',
    label: 'Distorted Wireframe Grid',
    hint: 'Warped coordinate lines & principal axes',
  },
  {
    key: 'bifurcationFolds',
    label: 'Bifurcation Folds & Silhouettes',
    hint: 'Caustic det J = 0 creases and throat rims',
  },
  {
    key: 'phaseRegimes',
    label: 'Phase Regimes',
    hint: 'Flat topological sheet tint regions',
  },
  {
    key: 'displacementVectors',
    label: 'Displacement Vectors',
    hint: 'Ray deflection arrows (flat / folded / other room)',
  },
  {
    key: 'forceVectors',
    label: 'Local Force Vectors',
    hint: 'Instantaneous 2D SDF acceleration field',
  },
  {
    key: 'generatorOutlines',
    label: 'Generator Outlines',
    hint: 'Zero-level SDF mouth contours',
  },
  {
    key: 'calcBoundary',
    label: 'Calculation Boundary',
    hint: 'Calibration domain box',
  },
  {
    key: 'paintedField',
    label: 'Painted Target Field',
    hint: 'Brush-painted inverse solver arrows',
  },
  {
    key: 'particles',
    label: 'Particle Trails',
    hint: 'Active live probe trajectories',
  },
  {
    key: 'matrixEquations',
    label: 'Placed 3×3 Matrix Equations',
    hint: 'Isolated modulus bands, folds, zero curves & origin reticles',
  },
  {
    key: 'axisRulers',
    label: 'Axis Rulers & Labels',
    hint: 'Calibrated X/Y domain labels & ticks',
  },
];

const CATASTROPHE_METRIC_LAYERS: readonly LayerToggleItem[] = [
  {
    key: 'cartesianGrid',
    label: 'Euclidean Reference Grid',
    hint: 'Orthogonal flat coordinate grid & axes',
  },
  {
    key: 'metricRings',
    label: 'Metric Distance Rings & Geodesics',
    hint: 'Concentric distance circles, radial spokes & prior pin',
  },
  {
    key: 'calcBoundary',
    label: 'Calculation Boundary',
    hint: 'Calibration domain box',
  },
  {
    key: 'matrixEquations',
    label: 'Placed 3×3 Matrix Equations',
    hint: 'Isolated modulus bands, folds, zero curves & origin reticles',
  },
  {
    key: 'axisRulers',
    label: 'Axis Rulers & Labels',
    hint: 'Calibrated X/Y domain labels & ticks',
  },
];

const EXPLORER_LAYERS: readonly LayerToggleItem[] = [
  {
    key: 'skyGrid',
    label: 'Distorted Sky Wireframe Grid',
    hint: 'Ray-traced curved longitude & latitude grid across all visible universes',
  },
  {
    key: 'throatSilhouettes',
    label: 'Throat Silhouettes & Rings',
    hint: 'Wormhole horizon rims and multi-bounce Einstein rings',
  },
  {
    key: 'wireframeCages',
    label: '3D Wireframe Cages',
    hint: 'Projected 3D mouth placement cages & orientation axes',
  },
  {
    key: 'selfReflection',
    label: 'Observer Self-Reflection',
    hint: 'Ray-traced 3D square marker & forward indicator seen through wormhole loops',
  },
  {
    key: 'diagnosticRegions',
    label: 'Diagnostic Phase Regions',
    hint: 'Flat topological tints by destination universe & crossing count',
  },
  {
    key: 'animationPath',
    label: 'Camera Animation Path',
    hint: 'Projected spline trajectory & keyframe markers',
  },
];

const WIDTH_PRESETS = [1200, 1600, 2400] as const;
const STROKE_PRESETS = [0.5, 1, 1.5, 2] as const;

const DETAIL_OPTIONS: readonly { id: VectorDetailLevel; label: string }[] = [
  { id: 'fast', label: 'Fast' },
  { id: 'standard', label: 'Standard' },
  { id: 'fine', label: 'Fine' },
];

const COLOR_OPTIONS: readonly { id: VectorColorMode; label: string }[] = [
  { id: 'theme', label: 'Theme' },
  { id: 'ink-dark', label: 'Dark Ink' },
  { id: 'ink-light', label: 'Light Ink' },
];

export const VectorExportModal: React.FC<VectorExportModalProps> = ({
  open,
  onClose,
  mode,
  isMetricMode = false,
  accent,
  viewportAspect,
  initialCatastropheLayers,
  initialExplorerLayers,
  hasPaintedField = false,
  hasParticles = false,
  hasAnimationPath = false,
  filenamePrefix,
  generateSvg,
}) => {
  const [transparentBackground, setTransparentBackground] = useState(true);
  const [detail, setDetail] = useState<VectorDetailLevel>('standard');
  const [colorMode, setColorMode] = useState<VectorColorMode>('theme');
  const [strokeScale, setStrokeScale] = useState<number>(1);
  const [exportWidth, setExportWidth] = useState<number>(1600);
  const [catLayers, setCatLayers] =
    useState<CatastropheVectorLayerFlags>(initialCatastropheLayers);
  const [expLayers, setExpLayers] =
    useState<ExplorerVectorLayerFlags>(initialExplorerLayers);

  const [result, setResult] = useState<VectorExportResult | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isExportingPng, setIsExportingPng] = useState(false);

  const generateSvgRef = useRef(generateSvg);
  generateSvgRef.current = generateSvg;

  const safeAspect = Number.isFinite(viewportAspect)
    ? Math.max(0.5, Math.min(2.6, viewportAspect))
    : 16 / 9;
  const exportHeight = Math.max(240, Math.round(exportWidth / safeAspect));

  // Sync initial layers each time modal opens
  useEffect(() => {
    if (!open) return;
    setCatLayers({ ...initialCatastropheLayers });
    setExpLayers({ ...initialExplorerLayers });
    setErrorMsg(null);
    setStatusMsg(null);
  }, [open, initialCatastropheLayers, initialExplorerLayers]);

  // Escape key closes modal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  // Clear transient status banner
  useEffect(() => {
    if (!statusMsg) return;
    const t = window.setTimeout(() => setStatusMsg(null), 2000);
    return () => window.clearTimeout(t);
  }, [statusMsg]);

  // Regenerate vector SVG whenever options change while modal is open
  useEffect(() => {
    if (!open) return;
    setIsGenerating(true);
    setErrorMsg(null);
    const timer = window.setTimeout(() => {
      try {
        const next = generateSvgRef.current({
          width: exportWidth,
          height: exportHeight,
          transparentBackground,
          detail,
          colorMode,
          strokeScale,
          catastropheLayers: catLayers,
          explorerLayers: expLayers,
        });
        setResult(next);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Failed to generate SVG vector layers.'
        );
      } finally {
        setIsGenerating(false);
      }
    }, 35);
    return () => window.clearTimeout(timer);
  }, [
    open,
    exportWidth,
    exportHeight,
    transparentBackground,
    detail,
    colorMode,
    strokeScale,
    catLayers,
    expLayers,
  ]);

  // Create and cleanly revoke object URL for safe <img src={...}> preview
  useEffect(() => {
    if (!open || !result) {
      setPreviewUrl(null);
      return;
    }
    const blob = new Blob([result.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [open, result]);

  const activeLayerItems = useMemo<readonly LayerToggleItem[]>(() => {
    if (mode === 'explorer') return EXPLORER_LAYERS;
    return isMetricMode ? CATASTROPHE_METRIC_LAYERS : CATASTROPHE_SDF_LAYERS;
  }, [mode, isMetricMode]);

  if (!open) return null;

  const isLayerChecked = (key: string): boolean => {
    if (mode === 'explorer') {
      return Boolean(expLayers[key as keyof ExplorerVectorLayerFlags]);
    }
    return Boolean(catLayers[key as keyof CatastropheVectorLayerFlags]);
  };

  const toggleLayer = (key: string) => {
    if (mode === 'explorer') {
      setExpLayers((prev) => ({
        ...prev,
        [key]: !prev[key as keyof ExplorerVectorLayerFlags],
      }));
    } else {
      setCatLayers((prev) => ({
        ...prev,
        [key]: !prev[key as keyof CatastropheVectorLayerFlags],
      }));
    }
  };

  const setAllLayers = (enabled: boolean) => {
    if (mode === 'explorer') {
      setExpLayers({
        diagnosticRegions: enabled,
        skyGrid: enabled,
        throatSilhouettes: enabled,
        wireframeCages: enabled,
        animationPath: enabled,
        selfReflection: enabled,
      });
    } else {
      setCatLayers((prev) => {
        const next = { ...prev };
        for (const item of activeLayerItems) {
          next[item.key as keyof CatastropheVectorLayerFlags] = enabled;
        }
        return next;
      });
    }
  };

  const enabledLayerCount = activeLayerItems.filter((item) => isLayerChecked(item.key)).length;

  const handleDownloadSvg = () => {
    if (!result) return;
    setErrorMsg(null);
    triggerSvgFileDownload(result.svg, filenamePrefix);
    setStatusMsg('SVG downloaded');
  };

  const handleCopySvg = async () => {
    if (!result) return;
    setErrorMsg(null);
    try {
      await copyJsonToClipboard(result.svg);
      setStatusMsg('SVG copied to clipboard');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to copy SVG to clipboard.');
    }
  };

  const handleDownloadPng = async () => {
    if (!result) return;
    setErrorMsg(null);
    setIsExportingPng(true);
    try {
      await triggerPngFromSvgDownload(
        result.svg,
        result.width,
        result.height,
        filenamePrefix,
        2
      );
      setStatusMsg('2× PNG downloaded');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to rasterize SVG to PNG.');
    } finally {
      setIsExportingPng(false);
    }
  };

  const accentBorder =
    accent === 'cyan' ? 'border-cyan-400/70' : 'border-fuchsia-400/70';
  const accentChipActive =
    accent === 'cyan'
      ? 'border-cyan-400/80 bg-cyan-950/80 text-cyan-100'
      : 'border-fuchsia-400/80 bg-fuchsia-950/80 text-fuchsia-100';
  const accentPrimaryBtn =
    accent === 'cyan'
      ? 'border-cyan-400 bg-cyan-600/90 text-slate-950 hover:bg-cyan-500'
      : 'border-fuchsia-400 bg-fuchsia-600/90 text-white hover:bg-fuchsia-500';
  const accentIcon = accent === 'cyan' ? 'text-cyan-300' : 'text-fuchsia-300';

  const sizeKb = result ? (result.byteLength / 1024).toFixed(1) : '—';

  const title =
    mode === 'explorer'
      ? 'Export Wormhole Explorer Vector Layers'
      : isMetricMode
        ? 'Export Catastrophe Metric Vector Layers'
        : 'Export Catastrophe Lab Vector Layers';

  const subtitle =
    mode === 'explorer'
      ? 'Named SVG vector layers (curved sky grid, throat rims, 3D cages) editable in Illustrator, Figma & Inkscape'
      : 'Named SVG vector layers (distorted wireframe grid, folds, vectors & boundaries) editable in Illustrator, Figma & Inkscape';

  const checkerboardBg =
    colorMode === 'ink-dark'
      ? 'bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] bg-[length:14px_14px] bg-slate-100'
      : 'bg-[radial-gradient(#334155_1px,transparent_1px)] bg-[length:14px_14px] bg-slate-900';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onKeyDown={(e) => e.stopPropagation()}
      onKeyUp={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 backdrop-blur-sm sm:p-5"
    >
      <div
        className={`flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border ${accentBorder} bg-slate-950 text-slate-100 shadow-2xl`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 px-4 py-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <div className="mt-0.5 rounded-lg border border-slate-800 bg-slate-900 p-1.5">
              <Layers className={`h-4 w-4 ${accentIcon}`} />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-slate-100">{title}</h2>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close vector export dialog"
            className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 transition hover:border-slate-600 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Main Split Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1.35fr)_minmax(290px,0.95fr)] lg:overflow-hidden">
          {/* Left: Live Vector Preview */}
          <div className="flex min-h-[260px] flex-col border-b border-slate-800 bg-slate-950 p-4 lg:min-h-0 lg:border-b-0 lg:border-r">
            <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold uppercase tracking-wider text-slate-400">
                Live Vector Preview
              </span>
              <span className="flex items-center gap-1.5 font-mono text-[10.5px] text-slate-400 tabular-nums">
                {isGenerating && <Loader2 className={`h-3 w-3 animate-spin ${accentIcon}`} />}
                <span>
                  {exportWidth} × {exportHeight}
                </span>
                <span className="text-slate-600">·</span>
                <span>{result ? `${result.layerIds.length} layers` : '—'}</span>
                <span className="text-slate-600">·</span>
                <span>{result ? `${result.pathCount} paths` : '—'}</span>
                <span className="text-slate-600">·</span>
                <span>{sizeKb} KB</span>
              </span>
            </div>

            <div
              className={`relative flex min-h-[220px] flex-1 items-center justify-center overflow-hidden rounded-lg border border-slate-800 p-3 ${
                transparentBackground ? checkerboardBg : 'bg-slate-950'
              }`}
            >
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Live SVG vector layer preview"
                  className="max-h-[54vh] max-w-full rounded object-contain shadow-md lg:max-h-[60vh]"
                />
              ) : (
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <Loader2 className={`h-4 w-4 animate-spin ${accentIcon}`} />
                  <span>Tracing vector contours…</span>
                </div>
              )}

              {transparentBackground && (
                <span className="pointer-events-none absolute bottom-2 left-2 rounded border border-slate-700/80 bg-slate-950/85 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                  Transparent background
                </span>
              )}
            </div>

            {errorMsg && (
              <div className="mt-2.5 flex items-center justify-between gap-2 rounded border border-rose-500/50 bg-rose-950/75 px-3 py-1.5 text-[11px] text-rose-100">
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  className="text-rose-300 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Right: Options & Layer Toggles */}
          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4">
            {/* Layer Selection */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  Raw Layers ({enabledLayerCount}/{activeLayerItems.length})
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAllLayers(true)}
                    disabled={enabledLayerCount === activeLayerItems.length}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-200 transition hover:border-slate-500 disabled:opacity-40"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllLayers(false)}
                    disabled={enabledLayerCount === 0}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-300 transition hover:border-slate-500 disabled:opacity-40"
                  >
                    None
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                {activeLayerItems.map((item) => {
                  const checked = isLayerChecked(item.key);
                  let subtleNote: string | null = null;
                  if (item.key === 'paintedField' && !hasPaintedField) {
                    subtleNote = 'empty';
                  } else if (item.key === 'particles' && !hasParticles) {
                    subtleNote = 'none active';
                  } else if (item.key === 'animationPath' && !hasAnimationPath) {
                    subtleNote = 'needs 2+ keyframes';
                  }

                  return (
                    <label
                      key={item.key}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2 transition ${
                        checked
                          ? 'border-slate-700 bg-slate-900/90 text-slate-100'
                          : 'border-slate-800/80 bg-slate-950/60 text-slate-500 hover:border-slate-700/80 hover:text-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleLayer(item.key)}
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-cyan-400"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2 text-[11.5px] font-semibold leading-tight">
                          <span className="truncate">{item.label}</span>
                          {subtleNote && (
                            <span className="shrink-0 font-mono text-[9.5px] font-normal text-slate-500">
                              {subtleNote}
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 block text-[10px] leading-snug text-slate-400">
                          {item.hint}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Background Transparency */}
            <div className="border-t border-slate-800 pt-3">
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/75 px-3 py-2.5">
                <div className="min-w-0">
                  <div className="text-[11.5px] font-semibold text-slate-100">
                    Transparent Background
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Omit solid backdrop rect so layers composite cleanly
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={transparentBackground}
                  onChange={(e) => setTransparentBackground(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-cyan-400"
                />
              </label>
            </div>

            {/* Color Style */}
            <div className="flex flex-col gap-1.5">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                Color Style
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {COLOR_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setColorMode(opt.id)}
                    className={`min-h-[32px] rounded border px-2 py-1 text-[11px] font-semibold transition ${
                      colorMode === opt.id
                        ? accentChipActive
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-600 hover:text-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Detail & Stroke Weight */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                  Contour Detail
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {DETAIL_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDetail(opt.id)}
                      className={`min-h-[30px] rounded border px-1.5 py-1 text-[10.5px] font-semibold transition ${
                        detail === opt.id
                          ? accentChipActive
                          : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-600 hover:text-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                  Stroke Weight
                </span>
                <div className="grid grid-cols-4 gap-1">
                  {STROKE_PRESETS.map((scale) => (
                    <button
                      key={scale}
                      type="button"
                      onClick={() => setStrokeScale(scale)}
                      className={`min-h-[30px] rounded border px-1 py-1 font-mono text-[10.5px] font-semibold transition ${
                        strokeScale === scale
                          ? accentChipActive
                          : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-600 hover:text-slate-100'
                      }`}
                    >
                      {scale}×
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Canvas Width */}
            <div className="flex flex-col gap-1.5">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                Artboard Width
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {WIDTH_PRESETS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setExportWidth(w)}
                    className={`min-h-[30px] rounded border px-2 py-1 font-mono text-[10.5px] font-semibold transition ${
                      exportWidth === w
                        ? accentChipActive
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-600 hover:text-slate-100'
                    }`}
                  >
                    {w}px
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-950/95 px-4 py-3">
          <div className="text-[11px] font-medium text-emerald-300">
            {statusMsg ? (
              <span className="flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5" />
                <span>{statusMsg}</span>
              </span>
            ) : (
              <span className="text-slate-500">
                Each layer exports as an editable SVG &lt;g&gt; group
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!result || isGenerating}
              onClick={() => void handleCopySvg()}
              className="flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white disabled:opacity-40"
            >
              <ClipboardCopy className="h-3.5 w-3.5" />
              <span>Copy SVG</span>
            </button>

            <button
              type="button"
              disabled={!result || isGenerating || isExportingPng}
              onClick={() => void handleDownloadPng()}
              className="flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white disabled:opacity-40"
              title="Rasterize the selected vector layers to a 2× PNG image"
            >
              {isExportingPng ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5" />
              )}
              <span>Download PNG</span>
            </button>

            <button
              type="button"
              disabled={!result || isGenerating}
              onClick={handleDownloadSvg}
              className={`flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition disabled:opacity-40 ${accentPrimaryBtn}`}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download SVG</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
