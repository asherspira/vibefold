import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GripHorizontal, MapPin, Search, X } from 'lucide-react';
import {
  GLYPH_CATEGORIES,
  MATH_GLYPH_CATALOG,
  filterGlyphCatalog,
  type GlyphCategoryId,
  type MathGlyphEntry,
} from '../utils/mathGlyphCatalog';
import {
  MATRIX_EQUATION_PRESETS,
  type MatrixEquationPresetId,
} from '../utils/catastropheEquations';

export interface GlyphCanvasDropResolution {
  world: [number, number] | null;
  overCanvas: boolean;
}

export interface CatastropheGlyphViewerProps {
  /** Color that will be assigned to the next created equation object. */
  nextEquationColor: string;
  /** Projects client coordinates to Catastrophe Lab control-space world coordinates and checks if over canvas. */
  resolveDropAtClientPoint: (clientX: number, clientY: number) => GlyphCanvasDropResolution;
  /** Called when a glyph is dropped onto the canvas at a valid world coordinate. */
  onDropGlyphAtWorld: (
    glyph: MathGlyphEntry,
    world: [number, number],
    presetId: MatrixEquationPresetId
  ) => void;
  /** Called when the user clicks "Place" to create an equation at the current viewport center. */
  onPlaceGlyphAtCenter: (glyph: MathGlyphEntry, presetId: MatrixEquationPresetId) => void;
  /** Notifies parent when a glyph drag is actively in progress so the popover can fade out of the way. */
  onDraggingChange?: (dragging: boolean) => void;
}

interface ActiveGlyphDrag {
  glyph: MathGlyphEntry;
  presetId: MatrixEquationPresetId;
  clientX: number;
  clientY: number;
  world: [number, number] | null;
  overCanvas: boolean;
}

const DRAG_THRESHOLD_PX = 6;

export const CatastropheGlyphViewer: React.FC<CatastropheGlyphViewerProps> = ({
  nextEquationColor,
  resolveDropAtClientPoint,
  onDropGlyphAtWorld,
  onPlaceGlyphAtCenter,
  onDraggingChange,
}) => {
  const [query, setQuery] = useState<string>('');
  const [category, setCategory] = useState<GlyphCategoryId>('all');
  const [fontStyle, setFontStyle] = useState<'sans' | 'mono'>('sans');
  const [presetMode, setPresetMode] = useState<'auto' | MatrixEquationPresetId>('auto');
  const [focusedGlyph, setFocusedGlyph] = useState<MathGlyphEntry>(MATH_GLYPH_CATALOG[0]);
  const [hoveredGlyph, setHoveredGlyph] = useState<MathGlyphEntry | null>(null);
  const [activeDrag, setActiveDrag] = useState<ActiveGlyphDrag | null>(null);

  const resolveDropRef = useRef(resolveDropAtClientPoint);
  resolveDropRef.current = resolveDropAtClientPoint;
  const onDropRef = useRef(onDropGlyphAtWorld);
  onDropRef.current = onDropGlyphAtWorld;
  const onDraggingChangeRef = useRef(onDraggingChange);
  onDraggingChangeRef.current = onDraggingChange;

  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const filteredGlyphs = useMemo(() => filterGlyphCatalog(query, category), [query, category]);

  const resolvePresetForGlyph = (entry: MathGlyphEntry): MatrixEquationPresetId =>
    presetMode === 'auto' ? entry.defaultPreset : presetMode;

  const inspectGlyph = hoveredGlyph ?? focusedGlyph;
  const inspectPresetId = resolvePresetForGlyph(inspectGlyph);
  const inspectPresetMeta =
    MATRIX_EQUATION_PRESETS.find((p) => p.id === inspectPresetId) ?? MATRIX_EQUATION_PRESETS[0];

  const handleTilePointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    entry: MathGlyphEntry
  ) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    dragCleanupRef.current?.();

    const startX = event.clientX;
    const startY = event.clientY;
    const pointerId = event.pointerId;
    const chosenPreset = resolvePresetForGlyph(entry);
    let dragging = false;
    let lastClientX = startX;
    let lastClientY = startY;

    const finishDrag = (commit: boolean) => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      window.removeEventListener('keydown', handleKeyDown);
      dragCleanupRef.current = null;

      if (dragging) {
        document.body.style.cursor = '';
        onDraggingChangeRef.current?.(false);
        setActiveDrag(null);
        if (commit) {
          const drop = resolveDropRef.current(lastClientX, lastClientY);
          if (drop.overCanvas && drop.world) {
            onDropRef.current(entry, drop.world, chosenPreset);
          }
        }
      }
    };

    const handleMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      lastClientX = moveEvent.clientX;
      lastClientY = moveEvent.clientY;

      if (!dragging) {
        const dist = Math.hypot(lastClientX - startX, lastClientY - startY);
        if (dist < DRAG_THRESHOLD_PX) return;
        dragging = true;
        setFocusedGlyph(entry);
        document.body.style.cursor = 'grabbing';
        onDraggingChangeRef.current?.(true);
      }

      moveEvent.preventDefault();
      const drop = resolveDropRef.current(lastClientX, lastClientY);
      setActiveDrag({
        glyph: entry,
        presetId: chosenPreset,
        clientX: lastClientX,
        clientY: lastClientY,
        world: drop.world,
        overCanvas: drop.overCanvas,
      });
    };

    const handleUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return;
      lastClientX = upEvent.clientX;
      lastClientY = upEvent.clientY;
      finishDrag(true);
    };

    const handleCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId !== pointerId) return;
      finishDrag(false);
    };

    const handleKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape') {
        finishDrag(false);
      }
    };

    window.addEventListener('pointermove', handleMove, { passive: false });
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
    window.addEventListener('keydown', handleKeyDown);

    dragCleanupRef.current = () => finishDrag(false);
  };

  return (
    <div className="flex flex-col gap-2">
      {/* Search + Font Preview Switch */}
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search glyph, name, U+..."
            aria-label="Search mathematical glyphs"
            className="w-full rounded border border-slate-800 bg-slate-950 py-1 pl-7 pr-6 text-[11px] text-slate-100 placeholder:text-slate-500 outline-none transition focus:border-cyan-500/70"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear glyph search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-500 hover:text-slate-200"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Glyph preview font face"
          className="flex shrink-0 overflow-hidden rounded border border-slate-800 bg-slate-950 p-0.5"
        >
          <button
            type="button"
            onClick={() => setFontStyle('sans')}
            className={`rounded-sm px-1.5 py-0.5 text-[9.5px] font-medium transition ${
              fontStyle === 'sans'
                ? 'bg-cyan-950/80 text-cyan-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title="Preview glyphs in primary Sans font"
          >
            Sans
          </button>
          <button
            type="button"
            onClick={() => setFontStyle('mono')}
            className={`rounded-sm px-1.5 py-0.5 font-mono text-[9.5px] font-medium transition ${
              fontStyle === 'mono'
                ? 'bg-cyan-950/80 text-cyan-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title="Preview glyphs in Monospace font"
          >
            Mono
          </button>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div
        role="tablist"
        aria-label="Glyph categories"
        className="flex flex-wrap gap-1"
      >
        {GLYPH_CATEGORIES.map((cat) => {
          const active = category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCategory(cat.id)}
              title={cat.label}
              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                active
                  ? 'border-cyan-500/80 bg-cyan-950/70 text-cyan-100'
                  : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
            >
              {cat.shortLabel}
            </button>
          );
        })}
      </div>

      {/* Equation Template Selector for Dragged Glyphs */}
      <div className="flex items-center justify-between gap-2 rounded border border-slate-800/80 bg-slate-950/60 px-2 py-1 text-[10px]">
        <span className="flex items-center gap-1 text-slate-400">
          <GripHorizontal className="h-3 w-3 text-cyan-400" />
          <span>Drag onto canvas</span>
        </span>
        <label className="flex items-center gap-1.5">
          <span className="font-mono text-[9px] text-slate-500">Matrix</span>
          <select
            value={presetMode}
            onChange={(e) => setPresetMode(e.target.value as 'auto' | MatrixEquationPresetId)}
            aria-label="Default matrix preset for dragged glyph"
            className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-200 outline-none focus:border-cyan-500/70"
          >
            <option value="auto">Auto (by glyph)</option>
            {MATRIX_EQUATION_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.shortLabel}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Scrollable Glyph Grid */}
      <div
        role="listbox"
        aria-label="Scrollable mathematical glyph list"
        className="max-h-[15.5rem] overflow-y-auto overscroll-contain rounded border border-slate-800/90 bg-slate-950/70 p-1.5"
      >
        {filteredGlyphs.length === 0 ? (
          <div className="py-6 text-center font-mono text-[10.5px] text-slate-500">
            No matching glyphs
          </div>
        ) : (
          <div className="grid grid-cols-6 gap-1">
            {filteredGlyphs.map((entry) => {
              const isFocused = focusedGlyph.char === entry.char;
              return (
                <button
                  key={`${entry.category}-${entry.char}`}
                  type="button"
                  role="option"
                  aria-selected={isFocused}
                  onPointerDown={(e) => handleTilePointerDown(e, entry)}
                  onMouseEnter={() => setHoveredGlyph(entry)}
                  onMouseLeave={() => setHoveredGlyph((prev) => (prev?.char === entry.char ? null : prev))}
                  onClick={() => setFocusedGlyph(entry)}
                  onDoubleClick={() => onPlaceGlyphAtCenter(entry, resolvePresetForGlyph(entry))}
                  title={`${entry.name} (${entry.codePoint}) — drag onto canvas or double-click to place`}
                  className={`flex h-10 select-none items-center justify-center rounded border text-[18px] leading-none transition cursor-grab active:cursor-grabbing ${
                    fontStyle === 'mono' ? 'font-mono' : 'font-sans'
                  } ${
                    isFocused
                      ? 'border-cyan-400/80 bg-cyan-950/60 text-white shadow-inner'
                      : 'border-slate-800/80 bg-slate-900/80 text-slate-200 hover:border-slate-600 hover:bg-slate-800/90 hover:text-white'
                  }`}
                >
                  {entry.char}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Focused / Hovered Glyph Detail Footer + Quick Place */}
      <div className="flex items-center justify-between gap-2 rounded border border-slate-800/90 bg-[var(--theme-panel-alt)] px-2 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded border bg-slate-950 text-[18px] leading-none text-slate-100 ${
              fontStyle === 'mono' ? 'font-mono' : 'font-sans'
            }`}
            style={{ borderColor: nextEquationColor }}
          >
            {inspectGlyph.char}
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-[11px] font-medium text-slate-100">
              {inspectGlyph.name}
            </span>
            <span className="truncate font-mono text-[9.5px] text-slate-400">
              {inspectGlyph.codePoint} · {inspectPresetMeta.shortLabel}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onPlaceGlyphAtCenter(inspectGlyph, inspectPresetId)}
          title={`Create ${inspectGlyph.char} (${inspectPresetMeta.shortLabel}) equation at current viewport center`}
          className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-cyan-500/70 bg-cyan-950/60 px-2 py-1 text-[10px] font-semibold text-cyan-100 transition hover:border-cyan-400 hover:bg-cyan-900/70"
        >
          <MapPin className="h-3 w-3 shrink-0" />
          <span>Place</span>
        </button>
      </div>

      {/* Live Floating Drag Ghost Portal */}
      {activeDrag &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            aria-hidden="true"
            className="pointer-events-none fixed left-0 top-0 z-50"
            style={{
              transform: `translate3d(${activeDrag.clientX}px, ${activeDrag.clientY}px, 0)`,
            }}
          >
            {/* Centered Origin Medallion Preview */}
            <div className="relative -translate-x-1/2 -translate-y-1/2">
              <div
                className={`flex h-9 w-9 items-center justify-center rounded-full border-2 shadow-2xl transition-transform ${
                  activeDrag.overCanvas
                    ? 'scale-105 bg-slate-950/95 text-white'
                    : 'scale-95 bg-slate-950/75 text-slate-400'
                }`}
                style={{
                  borderColor: activeDrag.overCanvas ? nextEquationColor : 'rgba(148,163,184,0.5)',
                }}
              >
                <span
                  className={`text-[16px] font-semibold leading-none ${
                    fontStyle === 'mono' ? 'font-mono' : 'font-sans'
                  }`}
                >
                  {activeDrag.glyph.char}
                </span>
              </div>

              {/* Crosshair registration ticks */}
              <span
                className="absolute left-1/2 -top-2 h-1.5 w-[1.5px] -translate-x-1/2"
                style={{ backgroundColor: activeDrag.overCanvas ? nextEquationColor : '#64748b' }}
              />
              <span
                className="absolute left-1/2 -bottom-2 h-1.5 w-[1.5px] -translate-x-1/2"
                style={{ backgroundColor: activeDrag.overCanvas ? nextEquationColor : '#64748b' }}
              />
              <span
                className="absolute top-1/2 -left-2 h-[1.5px] w-1.5 -translate-y-1/2"
                style={{ backgroundColor: activeDrag.overCanvas ? nextEquationColor : '#64748b' }}
              />
              <span
                className="absolute top-1/2 -right-2 h-[1.5px] w-1.5 -translate-y-1/2"
                style={{ backgroundColor: activeDrag.overCanvas ? nextEquationColor : '#64748b' }}
              />

              {/* Coordinate / Status Chip */}
              <div
                className="absolute left-6 -top-3 whitespace-nowrap rounded border bg-slate-950/92 px-1.5 py-0.5 font-mono text-[10px] font-medium shadow-xl tabular-nums"
                style={{
                  borderColor: activeDrag.overCanvas ? nextEquationColor : 'rgba(148,163,184,0.35)',
                  color: activeDrag.overCanvas ? '#f8fafc' : '#94a3b8',
                }}
              >
                {activeDrag.overCanvas && activeDrag.world
                  ? `${activeDrag.glyph.char} (${activeDrag.world[0].toFixed(2)}, ${activeDrag.world[1].toFixed(2)})`
                  : 'Drag onto canvas'}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
