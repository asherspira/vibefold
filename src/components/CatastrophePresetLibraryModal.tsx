import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Library,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import {
  EQUATION_COLOR_PALETTE,
  evalCompiledMatrix3x3Numeric,
  getAlgebraBackend,
  type MatrixEquationPresetId,
} from '../utils/catastropheEquations';
import {
  compileGraphList,
  isCompiledParametric,
  sampleExplicitCurve,
  sampleParametricCurve,
  type GraphBounds,
  type GraphPlotKind,
} from '../utils/mathGraphCore/graphCore';
import { sampleImplicitField } from '../utils/mathGraphCore/implicit';
import {
  DEFAULT_GRAPH_PREVIEW_BOUNDS,
  type GraphExpressionPreset,
} from '../utils/mathGraphCore/presets';
import {
  PRESET_OBJECT_TYPES,
  getCatalogGroupsForObjectType,
  getPresetCountForObjectType,
  type CatalogPresetItem,
  type PresetObjectTypeId,
} from '../utils/catastrophePresetLibrary';

export interface CatastrophePresetLibraryModalProps {
  open: boolean;
  initialObjectType: PresetObjectTypeId;
  onClose: () => void;
  onAddGraphPreset: (
    presetId: string,
    paramOverrides?: Readonly<Record<string, number>>
  ) => void;
  onAddMatrixEquationPreset: (presetId: MatrixEquationPresetId) => void;
}

function formatPlotKindLabel(kind: GraphPlotKind | null): string {
  switch (kind) {
    case 'explicit-y':
      return 'Explicit y = f(x)';
    case 'explicit-x':
      return 'Explicit x = g(y)';
    case 'implicit':
      return 'Implicit contour';
    case 'inequality':
      return '2D inequality';
    case 'definition':
      return 'Definition';
    case 'parametric':
      return 'Parametric curve';
    case 'polar':
      return 'Polar curve';
    default:
      return 'Expression';
  }
}

function computePreviewSliderRange(defaultVal: number): {
  min: number;
  max: number;
  step: number;
} {
  if (defaultVal > 0 && defaultVal <= 1) {
    return { min: 0.05, max: 1.5, step: 0.01 };
  }
  const mag = Math.max(Math.abs(defaultVal) * 2.5, 2);
  return {
    min: Number((-mag).toFixed(2)),
    max: Number(mag.toFixed(2)),
    step: mag <= 5 ? 0.05 : 0.1,
  };
}

function drawPreviewGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  bounds: GraphBounds
): {
  toSx: (x: number) => number;
  toSy: (y: number) => number;
} {
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;
  const toSx = (x: number) => ((x - bounds.minX) / spanX) * w;
  const toSy = (y: number) => ((bounds.maxY - y) / spanY) * h;

  ctx.fillStyle = '#070b12';
  ctx.fillRect(0, 0, w, h);

  const pickStep = (span: number) => {
    const raw = span / 6;
    const pow = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-6))));
    const norm = raw / pow;
    if (norm <= 1.5) return pow;
    if (norm <= 3.5) return 2 * pow;
    if (norm <= 7.5) return 5 * pow;
    return 10 * pow;
  };

  const stepX = pickStep(spanX);
  const stepY = pickStep(spanY);

  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.11)';

  const firstX = Math.ceil(bounds.minX / stepX) * stepX;
  for (let gx = firstX; gx <= bounds.maxX + 1e-9; gx += stepX) {
    const sx = Math.round(toSx(gx)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, h);
    ctx.stroke();
  }

  const firstY = Math.ceil(bounds.minY / stepY) * stepY;
  for (let gy = firstY; gy <= bounds.maxY + 1e-9; gy += stepY) {
    const sy = Math.round(toSy(gy)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(w, sy);
    ctx.stroke();
  }

  // Primary axes (x = 0 and y = 0)
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.36)';
  ctx.lineWidth = 1.15;
  if (bounds.minX <= 0 && bounds.maxX >= 0) {
    const ax = Math.round(toSx(0)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(ax, 0);
    ctx.lineTo(ax, h);
    ctx.stroke();
  }
  if (bounds.minY <= 0 && bounds.maxY >= 0) {
    const ay = Math.round(toSy(0)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, ay);
    ctx.lineTo(w, ay);
    ctx.stroke();
  }
  ctx.restore();

  return { toSx, toSy };
}

function drawGraphPresetPreview(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  preset: GraphExpressionPreset,
  params: Readonly<Record<string, number>>
): void {
  const pb = preset.previewBounds ?? DEFAULT_GRAPH_PREVIEW_BOUNDS;
  const bounds: GraphBounds = {
    minX: pb.xMin,
    maxX: pb.xMax,
    minY: pb.yMin,
    maxY: pb.yMax,
  };

  const { toSx, toSy } = drawPreviewGrid(ctx, w, h, bounds);

  const compiledMap = compileGraphList(
    preset.expressions.map((source, idx) => ({ id: `p-${idx}`, source }))
  );

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  preset.expressions.forEach((_, idx) => {
    const compiled = compiledMap.get(`p-${idx}`);
    if (
      !compiled ||
      compiled.error !== null ||
      compiled.kind === null ||
      compiled.kind === 'definition'
    ) {
      return;
    }

    const color = EQUATION_COLOR_PALETTE[idx % EQUATION_COLOR_PALETTE.length];

    if (compiled.kind === 'explicit-y' || compiled.kind === 'explicit-x') {
      const sampled = sampleExplicitCurve(compiled, params, bounds, 320);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash([]);
      for (const strip of sampled.strips) {
        if (strip.length < 4) continue;
        ctx.beginPath();
        ctx.moveTo(toSx(strip[0]), toSy(strip[1]));
        for (let k = 2; k < strip.length; k += 2) {
          ctx.lineTo(toSx(strip[k]), toSy(strip[k + 1]));
        }
        ctx.stroke();
      }
      return;
    }

    if (isCompiledParametric(compiled)) {
      const [tMin, tMax] = compiled.evaluateRange(params);
      if (!Number.isFinite(tMin) || !Number.isFinite(tMax) || tMax <= tMin) {
        return;
      }
      const turns = Math.max(1, (tMax - tMin) / (2 * Math.PI));
      const sampled = sampleParametricCurve(
        compiled,
        params,
        tMin,
        tMax,
        bounds,
        Math.min(2400, Math.round(360 * Math.min(turns, 6)))
      );
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash([]);
      for (const strip of sampled.strips) {
        if (strip.length < 4) continue;
        ctx.beginPath();
        ctx.moveTo(toSx(strip[0]), toSy(strip[1]));
        for (let k = 2; k < strip.length; k += 2) {
          ctx.lineTo(toSx(strip[k]), toSy(strip[k + 1]));
        }
        ctx.stroke();
      }
      return;
    }

    // Implicit equation or 2D inequality
    const sampled = sampleImplicitField(compiled, params, bounds, 128);

    if (sampled.fill.length >= 6) {
      ctx.save();
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      const fill = sampled.fill;
      for (let k = 0; k < fill.length; k += 6) {
        ctx.moveTo(toSx(fill[k]), toSy(fill[k + 1]));
        ctx.lineTo(toSx(fill[k + 2]), toSy(fill[k + 3]));
        ctx.lineTo(toSx(fill[k + 4]), toSy(fill[k + 5]));
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }

    if (sampled.segments.length >= 4) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.75;
      ctx.setLineDash(sampled.dashed ? [5, 4] : []);
      ctx.beginPath();
      const segs = sampled.segments;
      for (let k = 0; k < segs.length; k += 4) {
        ctx.moveTo(toSx(segs[k]), toSy(segs[k + 1]));
        ctx.lineTo(toSx(segs[k + 2]), toSy(segs[k + 3]));
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
  });

  ctx.restore();
}

function drawMatrixPresetPreview(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  item: Extract<CatalogPresetItem, { objectType: 'matrix-equations' }>,
  params: Readonly<Record<string, number>>
): void {
  const bounds: GraphBounds = { minX: -2.4, maxX: 2.4, minY: -1.5, maxY: 1.5 };
  const { toSx, toSy } = drawPreviewGrid(ctx, w, h, bounds);

  const compiled = getAlgebraBackend('real-homogeneous-2d').compileMatrix3x3(
    item.preset.matrix
  );

  const evalField = (x: number, y: number): [number, number] | null => {
    const m = evalCompiledMatrix3x3Numeric(compiled, params, x, y);
    const u = m[0] * x + m[1] * y + m[2];
    const v = m[3] * x + m[4] * y + m[5];
    const denom = m[6] * x + m[7] * y + m[8];
    if (!Number.isFinite(denom) || Math.abs(denom) < 1e-4) return null;
    const vx = u / denom;
    const vy = v / denom;
    if (!Number.isFinite(vx) || !Number.isFinite(vy)) return null;
    return [vx, vy];
  };

  // Streamlines seeded on a balanced lattice
  ctx.save();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.36)';
  ctx.lineWidth = 1.15;
  ctx.lineCap = 'round';
  const seedCols = 9;
  const seedRows = 6;
  for (let r = 0; r < seedRows; r++) {
    for (let c = 0; c < seedCols; c++) {
      let x = bounds.minX + ((c + 0.5) / seedCols) * (bounds.maxX - bounds.minX);
      let y = bounds.minY + ((r + 0.5) / seedRows) * (bounds.maxY - bounds.minY);
      ctx.beginPath();
      ctx.moveTo(toSx(x), toSy(y));
      for (let step = 0; step < 18; step++) {
        const f = evalField(x, y);
        if (!f) break;
        const mag = Math.hypot(f[0], f[1]);
        if (mag < 1e-4) break;
        const dt = 0.055 / Math.max(mag, 0.5);
        x += f[0] * dt;
        y += f[1] * dt;
        if (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY) {
          break;
        }
        ctx.lineTo(toSx(x), toSy(y));
      }
      ctx.stroke();
    }
  }

  // Calibrated directional vector arrows
  const cols = 13;
  const rows = 8;
  ctx.strokeStyle = '#38bdf8';
  ctx.fillStyle = '#38bdf8';
  ctx.lineWidth = 1.25;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = bounds.minX + ((c + 0.5) / cols) * (bounds.maxX - bounds.minX);
      const y = bounds.minY + ((r + 0.5) / rows) * (bounds.maxY - bounds.minY);
      const f = evalField(x, y);
      if (!f) continue;
      const mag = Math.hypot(f[0], f[1]);
      if (mag < 1e-4) continue;
      const nx = f[0] / mag;
      const ny = f[1] / mag;
      const lenPx = Math.min(13, 5 + Math.log1p(mag) * 4.5);
      const cx = toSx(x);
      const cy = toSy(y);
      const ex = cx + nx * lenPx;
      const ey = cy - ny * lenPx;

      ctx.beginPath();
      ctx.moveTo(cx - nx * lenPx * 0.35, cy + ny * lenPx * 0.35);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      const angle = Math.atan2(ey - cy, ex - cx);
      const head = 3.5;
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - head * Math.cos(angle - 0.55), ey - head * Math.sin(angle - 0.55));
      ctx.lineTo(ex - head * Math.cos(angle + 0.55), ey - head * Math.sin(angle + 0.55));
      ctx.closePath();
      ctx.fill();
    }
  }

  // Placed origin marker
  const ox = toSx(0);
  const oy = toSy(0);
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(ox, oy, 3.5, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

export const CatastrophePresetLibraryModal: React.FC<
  CatastrophePresetLibraryModalProps
> = ({
  open,
  initialObjectType,
  onClose,
  onAddGraphPreset,
  onAddMatrixEquationPreset,
}) => {
  const [activeObjectType, setActiveObjectType] =
    useState<PresetObjectTypeId>(initialObjectType);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [previewParams, setPreviewParams] = useState<Record<string, number>>({});
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Sync tab when modal opens
  useEffect(() => {
    if (!open) return;
    setActiveObjectType(initialObjectType);
    setSearchQuery('');
    setSelectedCategoryId('all');
    setJustAddedId(null);
  }, [open, initialObjectType]);

  // Escape key closes modal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const allGroups = useMemo(
    () => getCatalogGroupsForObjectType(activeObjectType),
    [activeObjectType]
  );

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allGroups
      .filter(
        (group) =>
          selectedCategoryId === 'all' || group.categoryId === selectedCategoryId
      )
      .map((group) => ({
        ...group,
        items: q
          ? group.items.filter((item) => item.searchText.includes(q))
          : group.items,
      }))
      .filter((group) => group.items.length > 0);
  }, [allGroups, searchQuery, selectedCategoryId]);

  const flatVisibleItems = useMemo(
    () => filteredGroups.flatMap((g) => g.items),
    [filteredGroups]
  );

  const selectedItem = useMemo<CatalogPresetItem | null>(() => {
    if (flatVisibleItems.length === 0) return null;
    if (selectedPresetId) {
      const exact = flatVisibleItems.find((i) => i.id === selectedPresetId);
      if (exact) return exact;
    }
    return flatVisibleItems[0];
  }, [flatVisibleItems, selectedPresetId]);

  // Reset preview parameter overrides whenever selected preset changes
  useEffect(() => {
    if (!selectedItem) {
      setPreviewParams({});
      return;
    }
    if (selectedItem.objectType === 'graph-expressions') {
      setPreviewParams({ ...(selectedItem.preset.defaultParams ?? {}) });
    } else if (selectedItem.objectType === 'matrix-equations') {
      setPreviewParams({ ...(selectedItem.preset.defaultParams ?? {}) });
    } else {
      setPreviewParams({});
    }
  }, [selectedItem]);

  // Render live canvas preview
  useEffect(() => {
    if (!open || !selectedItem) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(240, Math.round(rect.width || 440));
    const cssH = Math.max(160, Math.round(rect.height || 260));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (selectedItem.objectType === 'graph-expressions') {
      drawGraphPresetPreview(ctx, cssW, cssH, selectedItem.preset, previewParams);
    } else if (selectedItem.objectType === 'matrix-equations') {
      drawMatrixPresetPreview(ctx, cssW, cssH, selectedItem, previewParams);
    }
  }, [open, selectedItem, previewParams]);

  // Brief confirmation indicator reset
  useEffect(() => {
    if (!justAddedId) return;
    const timer = window.setTimeout(() => setJustAddedId(null), 1500);
    return () => window.clearTimeout(timer);
  }, [justAddedId]);

  const selectedGraphMeta = useMemo(() => {
    if (!selectedItem || selectedItem.objectType !== 'graph-expressions') {
      return null;
    }
    const compiled = compileGraphList(
      selectedItem.preset.expressions.map((source, idx) => ({
        id: `meta-${idx}`,
        source,
      }))
    );
    const first = compiled.get('meta-0');
    return {
      kindLabel: formatPlotKindLabel(first?.kind ?? null),
      rowCount: selectedItem.preset.expressions.length,
      bounds: selectedItem.preset.previewBounds ?? DEFAULT_GRAPH_PREVIEW_BOUNDS,
      defaultParams: selectedItem.preset.defaultParams ?? {},
    };
  }, [selectedItem]);

  const activeObjectMeta = useMemo(
    () =>
      PRESET_OBJECT_TYPES.find((t) => t.id === activeObjectType) ??
      PRESET_OBJECT_TYPES[0],
    [activeObjectType]
  );

  if (!open) return null;

  const handleInsertItem = (item: CatalogPresetItem, closeAfter: boolean) => {
    if (item.objectType === 'graph-expressions') {
      const overrides =
        Object.keys(previewParams).length > 0
          ? previewParams
          : item.preset.defaultParams;
      onAddGraphPreset(item.id, overrides);
      setJustAddedId(item.id);
      if (closeAfter) onClose();
    } else if (item.objectType === 'matrix-equations') {
      onAddMatrixEquationPreset(item.id);
      setJustAddedId(item.id);
      if (closeAfter) onClose();
    }
  };

  const defaultParamEntries: [string, number][] =
    selectedItem?.objectType === 'graph-expressions'
      ? Object.entries(selectedItem.preset.defaultParams ?? {})
      : selectedItem?.objectType === 'matrix-equations'
        ? Object.entries(selectedItem.preset.defaultParams ?? {})
        : [];

  const paramsModified = defaultParamEntries.some(
    ([k, v]) => Math.abs((previewParams[k] ?? v) - v) > 1e-6
  );

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Catastrophe Lab Preset Library"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="flex h-[min(640px,calc(100vh-2.5rem))] w-[min(940px,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg border border-slate-700/90 bg-[var(--theme-panel)]/98 text-slate-100 shadow-2xl">
        {/* Top Window Header */}
        <header className="flex items-center justify-between gap-4 border-b border-slate-800 bg-slate-950/90 px-4 py-3">
          <div className="flex min-w-0 items-baseline gap-3">
            <div className="flex items-center gap-2">
              <Library className="h-4 w-4 shrink-0 text-cyan-400" />
              <h2 className="text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap">
                Preset Library
              </h2>
            </div>
            <span className="hidden truncate text-xs text-slate-400 sm:inline">
              {activeObjectMeta.description}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-800 bg-slate-900 text-slate-300 transition hover:border-rose-500/70 hover:text-rose-200"
            title="Close Preset Library (Esc)"
            aria-label="Close Preset Library"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </header>

        {/* Object-Type Switcher Strip (Extensible for Graphs, Matrices, Particles, Manifolds) */}
        <div
          role="tablist"
          aria-label="Preset object types"
          className="flex items-center gap-1 overflow-x-auto border-b border-slate-800 bg-slate-950/60 px-4 py-2"
        >
          {PRESET_OBJECT_TYPES.map((objType) => {
            const count = getPresetCountForObjectType(objType.id);
            const active = objType.id === activeObjectType;
            return (
              <button
                key={objType.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveObjectType(objType.id);
                  setSelectedCategoryId('all');
                  setSearchQuery('');
                  setSelectedPresetId(null);
                }}
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-slate-800/95 text-cyan-200 ring-1 ring-inset ring-cyan-500/40'
                    : 'text-slate-400 hover:bg-slate-900/70 hover:text-slate-200'
                }`}
              >
                <span>{objType.label}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    active ? 'text-cyan-400' : 'text-slate-500'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Main Two-Column Content */}
        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(265px,0.92fr)_minmax(340px,1.25fr)]">
          {/* Left Pane: Search + Category Filter + Categorized Equation List */}
          <div className="flex min-h-0 flex-col border-b border-slate-800 md:border-r md:border-b-0">
            <div className="flex flex-col gap-2 border-b border-slate-800/80 px-4 py-3">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Filter ${activeObjectMeta.label.toLowerCase()}...`}
                  aria-label="Filter presets"
                  className="w-full rounded border border-slate-800 bg-slate-950 py-1.5 pr-7 pl-8 text-xs text-slate-100 placeholder:text-slate-500 outline-none transition focus:border-cyan-500/70"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear filter"
                    className="absolute right-2 text-slate-500 transition hover:text-slate-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              {allGroups.length > 1 && (
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryId('all')}
                    className={`whitespace-nowrap rounded px-2 py-1 text-[11px] font-medium transition ${
                      selectedCategoryId === 'all'
                        ? 'bg-slate-800 text-cyan-200'
                        : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                    }`}
                  >
                    All
                  </button>
                  {allGroups.map((group) => (
                    <button
                      key={group.categoryId}
                      type="button"
                      onClick={() => setSelectedCategoryId(group.categoryId)}
                      className={`whitespace-nowrap rounded px-2 py-1 text-[11px] font-medium transition ${
                        selectedCategoryId === group.categoryId
                          ? 'bg-slate-800 text-cyan-200'
                          : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                      }`}
                    >
                      {group.categoryLabel}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Grouped Preset List */}
            <div className="flex-1 overflow-y-auto px-3 py-3">
              {filteredGroups.length === 0 ? (
                <div className="px-2 py-8 text-center">
                  <p className="text-xs leading-relaxed text-slate-400">
                    {activeObjectMeta.emptyHint}
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-5">
                  {filteredGroups.map((group) => (
                    <div key={group.categoryId} className="flex flex-col gap-1">
                      <div className="flex items-baseline justify-between gap-2 border-b border-slate-800/70 px-1.5 pb-1">
                        <h3 className="text-xs font-semibold text-slate-300">
                          {group.categoryLabel}
                        </h3>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {group.items.length}
                        </span>
                      </div>

                      <div className="flex flex-col gap-0.5 pt-0.5">
                        {group.items.map((item) => {
                          const isSelected = selectedItem?.id === item.id;
                          const formulaPreview =
                            item.objectType === 'graph-expressions'
                              ? item.preset.expressions.join(' ; ')
                              : item.objectType === 'matrix-equations'
                                ? `[${item.preset.matrix[0].join(', ')}] · [${item.preset.matrix[1].join(', ')}]`
                                : '';
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setSelectedPresetId(item.id)}
                              onDoubleClick={() => handleInsertItem(item, true)}
                              className={`flex flex-col gap-0.5 rounded-md px-2.5 py-2 text-left transition ${
                                isSelected
                                  ? 'bg-slate-800/90 text-slate-50 ring-1 ring-inset ring-cyan-500/45'
                                  : 'text-slate-300 hover:bg-slate-900/70 hover:text-slate-100'
                              }`}
                            >
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="truncate text-xs font-medium">
                                  {item.name}
                                </span>
                                {justAddedId === item.id && (
                                  <span className="flex shrink-0 items-center gap-0.5 font-mono text-[10px] text-emerald-400">
                                    <Check className="h-3 w-3" />
                                    Added
                                  </span>
                                )}
                              </div>
                              {formulaPreview && (
                                <span className="truncate font-mono text-[11px] text-slate-400">
                                  {formulaPreview}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Pane: Live Preview Box + Parameters + Expression Details + Actions */}
          <div className="flex min-h-0 flex-col bg-slate-950/35">
            {!selectedItem ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 px-8 text-center">
                <p className="text-sm font-medium text-slate-300">
                  {activeObjectMeta.label}
                </p>
                <p className="max-w-sm text-xs leading-relaxed text-slate-500">
                  {activeObjectMeta.emptyHint}
                </p>
              </div>
            ) : (
              <>
                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
                  {/* Live 2D Preview Box */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-[11px] text-slate-400">
                      <span className="font-medium text-slate-300">
                        Live Preview
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {selectedItem.objectType === 'graph-expressions' &&
                        selectedGraphMeta
                          ? `x ∈ [${selectedGraphMeta.bounds.xMin}, ${selectedGraphMeta.bounds.xMax}] · y ∈ [${selectedGraphMeta.bounds.yMin}, ${selectedGraphMeta.bounds.yMax}]`
                          : 'x ∈ [-2.4, 2.4] · y ∈ [-1.5, 1.5]'}
                      </span>
                    </div>

                    <div className="relative aspect-[16/10] w-full overflow-hidden rounded-md border border-slate-800 bg-[#070b12]">
                      <canvas
                        ref={canvasRef}
                        className="block h-full w-full"
                        aria-label={`Live mathematical preview of ${selectedItem.name}`}
                      />
                    </div>
                  </div>

                  {/* Interactive Preview Parameter Sliders */}
                  {defaultParamEntries.length > 0 && (
                    <div className="flex flex-col gap-2 border-t border-slate-800/80 pt-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-300">
                          Parameters
                        </span>
                        {paramsModified && (
                          <button
                            type="button"
                            onClick={() => {
                              const reset: Record<string, number> = {};
                              for (const [k, v] of defaultParamEntries) {
                                reset[k] = v;
                              }
                              setPreviewParams(reset);
                            }}
                            className="flex items-center gap-1 text-[11px] text-cyan-400 transition hover:text-cyan-200"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Reset defaults</span>
                          </button>
                        )}
                      </div>

                      <div className="flex flex-col gap-2">
                        {defaultParamEntries.map(([name, defaultVal]) => {
                          const { min, max, step } =
                            computePreviewSliderRange(defaultVal);
                          const currentVal = previewParams[name] ?? defaultVal;
                          return (
                            <label
                              key={name}
                              className="grid grid-cols-[2.5rem_1fr_3.5rem] items-center gap-2.5 text-xs"
                            >
                              <span className="font-mono font-medium text-cyan-300">
                                {name}
                              </span>
                              <input
                                type="range"
                                min={min}
                                max={max}
                                step={step}
                                value={currentVal}
                                onChange={(e) => {
                                  const nextVal = Number(e.target.value);
                                  if (Number.isFinite(nextVal)) {
                                    setPreviewParams((prev) => ({
                                      ...prev,
                                      [name]: nextVal,
                                    }));
                                  }
                                }}
                                className="h-1.5 w-full cursor-pointer accent-cyan-400"
                              />
                              <span className="text-right font-mono text-slate-200 tabular-nums">
                                {currentVal.toFixed(2)}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Preset Title, Metadata, Description & Formula Readout */}
                  <div className="flex flex-col gap-2 border-t border-slate-800/80 pt-3">
                    <div className="flex flex-col gap-0.5">
                      <h3 className="text-sm font-semibold text-slate-100">
                        {selectedItem.name}
                      </h3>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                        <span>{selectedItem.categoryLabel}</span>
                        <span aria-hidden="true">·</span>
                        {selectedItem.objectType === 'graph-expressions' &&
                        selectedGraphMeta ? (
                          <>
                            <span>{selectedGraphMeta.kindLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {selectedGraphMeta.rowCount}{' '}
                              {selectedGraphMeta.rowCount === 1 ? 'row' : 'rows'}
                            </span>
                          </>
                        ) : (
                          <span>3×3 homogeneous matrix</span>
                        )}
                      </div>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-300">
                      {selectedItem.description}
                    </p>

                    {selectedItem.objectType === 'graph-expressions' && (
                      <div className="flex flex-col gap-1 rounded border border-slate-800 bg-slate-950/90 px-3 py-2 font-mono text-xs text-cyan-200">
                        {selectedItem.preset.expressions.map((expr, idx) => (
                          <div key={idx} className="break-all">
                            {expr}
                          </div>
                        ))}
                      </div>
                    )}

                    {selectedItem.objectType === 'matrix-equations' && (
                      <div className="flex items-center gap-2 rounded border border-slate-800 bg-slate-950/90 px-3 py-2 font-mono text-xs text-cyan-200">
                        <div className="grid flex-1 grid-cols-3 gap-x-3 gap-y-1 text-center tabular-nums">
                          {selectedItem.preset.matrix.flat().map((cell, idx) => (
                            <span
                              key={idx}
                              className={idx >= 6 ? 'text-slate-400' : 'text-cyan-200'}
                            >
                              {cell}
                            </span>
                          ))}
                        </div>
                        <span className="shrink-0 text-slate-500">× [x, y, 1]ᵀ</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Modal Action Footer */}
                <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-950/85 px-4 py-3">
                  <span className="text-[11px] text-slate-500">
                    Double-click any preset row to add immediately
                  </span>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleInsertItem(selectedItem, false)}
                      className="whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
                    >
                      Add &amp; Keep Open
                    </button>
                    <button
                      type="button"
                      onClick={() => handleInsertItem(selectedItem, true)}
                      className="flex items-center gap-1.5 whitespace-nowrap rounded border border-cyan-500/70 bg-cyan-600/90 px-3.5 py-1.5 text-xs font-medium text-slate-950 transition hover:bg-cyan-500"
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {selectedItem.objectType === 'graph-expressions'
                          ? 'Add to Graph Expressions'
                          : 'Add Matrix Equation'}
                      </span>
                    </button>
                  </div>
                </footer>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
