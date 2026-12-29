/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 */

import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ExternalLink, LayoutGrid, RotateCcw, Search, X } from 'lucide-react';
import type { WormholeShapeId } from '../../utils/wormholeSdf';
import {
  getCachedPolyhedronIndex,
  loadPolyhedronIndex,
  subscribePolyhedronLibrary,
} from '../../utils/polyhedra/polyhedronLibrary.ts';
import { glueModeAnnotation } from '../../utils/polyhedra/polyhedronGlue.ts';
import { HART_CREDIT_CAPTION, HART_VP_URL, type PolyhedronIndex } from '../../utils/polyhedra/polyhedronTypes.ts';
import {
  buildShapeCatalogEntries,
  DEFAULT_SHAPE_CATALOG_FILTERS,
  extractCategoryOptions,
  filterShapeCatalog,
  isDefaultShapeFilters,
  type ShapeCatalogEntry,
  type ShapeCatalogFilters,
  type ShapeGlueFilter,
  type ShapeGridFilter,
  type ShapeQualityFilter,
  type ShapeSortOrder,
  type ShapeSourceFilter,
} from '../../utils/polyhedra/shapeCatalogIndex.ts';
import {
  getCachedShapeThumbnail,
  requestShapeThumbnail,
} from '../../utils/polyhedra/shapeThumbnailRenderer.ts';

const PAGE_SIZE = 48;

export interface ShapeBrowserModalProps {
  open: boolean;
  selectedShapeId: number;
  onSelectShape: (shapeId: WormholeShapeId) => void;
  onClose: () => void;
  accent?: 'cyan' | 'fuchsia';
  targetLabel?: string;
}

interface ShapeThumbnailCardProps {
  entry: ShapeCatalogEntry;
  isHighlighted: boolean;
  isCurrentActive: boolean;
  accent: 'cyan' | 'fuchsia';
  scrollRoot: HTMLDivElement | null;
  onHighlight: (entry: ShapeCatalogEntry) => void;
  onApply: (entry: ShapeCatalogEntry) => void;
}

const ShapeThumbnailCard = memo(function ShapeThumbnailCard({
  entry,
  isHighlighted,
  isCurrentActive,
  accent,
  scrollRoot,
  onHighlight,
  onApply,
}: ShapeThumbnailCardProps) {
  const cardRef = useRef<HTMLButtonElement | null>(null);
  const [thumbUrl, setThumbUrl] = useState<string | null>(() =>
    getCachedShapeThumbnail(entry.shapeId)
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const cached = getCachedShapeThumbnail(entry.shapeId);
    if (cached) {
      setThumbUrl(cached);
      setFailed(false);
      return;
    }
    setThumbUrl(null);
    setFailed(false);

    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      const req = requestShapeThumbnail(entry.shapeId);
      let alive = true;
      void req.promise.then((url) => {
        if (!alive) return;
        if (url) setThumbUrl(url);
        else setFailed(true);
      });
      return () => {
        alive = false;
        req.cancel();
      };
    }

    let alive = true;
    let activeCancel: (() => void) | null = null;
    let started = false;

    const observer = new IntersectionObserver(
      (entries) => {
        const isVisible = entries.some((e) => e.isIntersecting);
        if (isVisible && !started) {
          started = true;
          const req = requestShapeThumbnail(entry.shapeId);
          activeCancel = req.cancel;
          void req.promise.then((url) => {
            if (!alive) return;
            activeCancel = null;
            if (url) {
              setThumbUrl(url);
            } else if (entry.sdfCapable) {
              setFailed(true);
            }
          });
        } else if (!isVisible && activeCancel) {
          // Cancel still-queued work when scrolled rapidly past viewport
          activeCancel();
          activeCancel = null;
          started = false;
        }
      },
      {
        root: scrollRoot,
        rootMargin: '220px 0px',
      }
    );

    observer.observe(el);
    return () => {
      alive = false;
      observer.disconnect();
      if (activeCancel) activeCancel();
    };
  }, [entry.shapeId, entry.sdfCapable, scrollRoot]);

  const highlightRing =
    accent === 'fuchsia'
      ? 'border-fuchsia-400/85 bg-fuchsia-950/30 ring-1 ring-fuchsia-400/50'
      : 'border-cyan-400/85 bg-cyan-950/30 ring-1 ring-cyan-400/50';

  const activeCheckBg =
    accent === 'fuchsia'
      ? 'bg-fuchsia-500/90 text-slate-950'
      : 'bg-cyan-400/90 text-slate-950';

  const subtitle = !entry.sdfCapable
    ? 'Unavailable'
    : entry.source === 'sdf'
      ? `${entry.category} · Analytic`
      : `${entry.category} · ${entry.faces ?? 0}f`;

  return (
    <button
      ref={cardRef}
      type="button"
      onClick={() => onHighlight(entry)}
      onDoubleClick={() => {
        if (entry.sdfCapable) onApply(entry);
      }}
      aria-pressed={isHighlighted}
      title={`${entry.name} — ${entry.category}${entry.sdfCapable ? ' (double-click to apply)' : ' (unavailable)'}`}
      className={`group flex flex-col rounded-lg border p-2 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
        !entry.sdfCapable ? 'opacity-50' : 'cursor-pointer'
      } ${
        isHighlighted
          ? highlightRing
          : 'border-slate-800/90 bg-slate-950/55 hover:border-slate-600 hover:bg-slate-900/75'
      }`}
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-md bg-[#090e1a]">
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={entry.name}
            decoding="async"
            draggable={false}
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.04]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-900 via-[#0e1628] to-[#080c16]">
            {failed || !entry.sdfCapable ? (
              <span className="font-mono text-[10px] text-slate-500">No preview</span>
            ) : (
              <div className="h-10 w-10 animate-pulse rounded-full bg-slate-800/70" />
            )}
          </div>
        )}

        {isCurrentActive && (
          <span
            title="Currently active shape"
            className={`absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full shadow-sm ${activeCheckBg}`}
          >
            <Check className="h-3 w-3 stroke-[2.75]" />
          </span>
        )}
      </div>

      <div className="mt-2 min-w-0">
        <div className="line-clamp-2 text-[12px] font-medium leading-snug text-slate-100">
          {entry.name}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 truncate text-[10.5px] tabular-nums text-slate-400">
          {entry.severity !== 'ok' && entry.sdfCapable && (
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                entry.severity === 'major' ? 'bg-rose-400' : 'bg-amber-400'
              }`}
              title={
                entry.severity === 'major'
                  ? 'Major geometry warning'
                  : 'Minor geometry note'
              }
            />
          )}
          <span className={!entry.sdfCapable ? 'text-rose-300/90' : 'truncate'}>
            {subtitle}
          </span>
        </div>
      </div>
    </button>
  );
});

export function ShapeBrowserModal({
  open,
  selectedShapeId,
  onSelectShape,
  onClose,
  accent = 'cyan',
  targetLabel,
}: ShapeBrowserModalProps) {
  const [polyIndex, setPolyIndex] = useState<PolyhedronIndex | null>(() =>
    getCachedPolyhedronIndex()
  );
  const [loadingIndex, setLoadingIndex] = useState(false);
  const [filters, setFilters] = useState<ShapeCatalogFilters>(DEFAULT_SHAPE_CATALOG_FILTERS);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [highlightedId, setHighlightedId] = useState<number>(selectedShapeId);
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => subscribePolyhedronLibrary(() => setPolyIndex(getCachedPolyhedronIndex())), []);

  useEffect(() => {
    if (!open) return;
    setHighlightedId(selectedShapeId);
    if (!getCachedPolyhedronIndex()) {
      setLoadingIndex(true);
      void loadPolyhedronIndex().then((idx) => {
        setPolyIndex(idx);
        setLoadingIndex(false);
      });
    }
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open, selectedShapeId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  const allEntries = useMemo(() => buildShapeCatalogEntries(polyIndex), [polyIndex]);

  const categoryOptions = useMemo(
    () => extractCategoryOptions(allEntries, filters.source),
    [allEntries, filters.source]
  );

  const sdfCategoryOptions = useMemo(
    () => categoryOptions.filter((c) => c.source === 'sdf'),
    [categoryOptions]
  );
  const polyCategoryOptions = useMemo(
    () => categoryOptions.filter((c) => c.source === 'polyhedron'),
    [categoryOptions]
  );

  const filteredEntries = useMemo(
    () => filterShapeCatalog(allEntries, filters),
    [allEntries, filters]
  );

  // Reset pagination & scroll position whenever filter criteria change
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
    if (scrollRoot) {
      scrollRoot.scrollTop = 0;
    }
  }, [filters, scrollRoot]);

  // Infinite-scroll sentinel to append pages lazily as user scrolls
  useEffect(() => {
    if (!open) return;
    const sentinel = sentinelRef.current;
    if (!sentinel || !scrollRoot || typeof IntersectionObserver === 'undefined') return;
    if (visibleCount >= filteredEntries.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((prev) => Math.min(filteredEntries.length, prev + PAGE_SIZE));
        }
      },
      {
        root: scrollRoot,
        rootMargin: '320px 0px',
      }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [open, scrollRoot, visibleCount, filteredEntries.length]);

  const visibleEntries = useMemo(
    () => filteredEntries.slice(0, visibleCount),
    [filteredEntries, visibleCount]
  );

  const highlightedEntry = useMemo(() => {
    const byHighlight = allEntries.find((e) => e.shapeId === highlightedId);
    if (byHighlight) return byHighlight;
    return filteredEntries[0] ?? allEntries[0] ?? null;
  }, [allEntries, filteredEntries, highlightedId]);

  const handleHighlight = useCallback((entry: ShapeCatalogEntry) => {
    setHighlightedId(entry.shapeId);
  }, []);

  const handleApply = useCallback(
    (entry: ShapeCatalogEntry) => {
      if (!entry.sdfCapable) return;
      onSelectShape(entry.shapeId);
      onClose();
    },
    [onSelectShape, onClose]
  );

  const updateSource = (source: ShapeSourceFilter) => {
    setFilters((prev) => {
      const nextCats = extractCategoryOptions(allEntries, source);
      const stillValid =
        prev.category === 'all' || nextCats.some((c) => c.value === prev.category);
      return {
        ...prev,
        source,
        category: stillValid ? prev.category : 'all',
      };
    });
  };

  if (!open) return null;

  const isDefault = isDefaultShapeFilters(filters);
  const polyCount = polyIndex?.models.length ?? 0;
  const sdfCount = allEntries.length - polyCount;

  const primaryBtnClasses =
    accent === 'fuchsia'
      ? 'border-fuchsia-400/80 bg-fuchsia-600 text-white hover:bg-fuchsia-500 disabled:border-slate-700 disabled:bg-slate-800 disabled:text-slate-500'
      : 'border-cyan-400/80 bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:border-slate-700 disabled:bg-slate-800 disabled:text-slate-500';

  const selectClass =
    'h-8 rounded-md border border-slate-700/90 bg-slate-950 px-2.5 text-[11.5px] text-slate-200 outline-none transition hover:border-slate-600 focus:border-cyan-400/80';

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="SDF and Polyhedra Browser"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-700/90 bg-[var(--theme-panel)] text-slate-100 shadow-2xl">
        {/* Window Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-800/90 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <LayoutGrid
              className={`h-4 w-4 shrink-0 ${
                accent === 'fuchsia' ? 'text-fuchsia-300' : 'text-cyan-300'
              }`}
            />
            <h2 className="truncate text-sm font-semibold tracking-tight text-slate-100">
              SDF &amp; Polyhedra Browser
            </h2>
            {targetLabel && (
              <span className="hidden truncate text-xs text-slate-400 sm:inline">
                · {targetLabel}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <span className="font-mono text-[11px] tabular-nums text-slate-400">
              {loadingIndex
                ? 'Indexing catalog…'
                : `${filteredEntries.length.toLocaleString()} of ${allEntries.length.toLocaleString()} shapes`}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close shape browser"
              className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-700/80 bg-slate-900/80 text-slate-300 transition hover:border-slate-500 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Top Filter & Dropdown Bar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-800/90 bg-slate-950/55 px-4 py-2.5">
          <div className="relative min-w-[190px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchInputRef}
              type="search"
              value={filters.query}
              onChange={(e) => setFilters((prev) => ({ ...prev, query: e.target.value }))}
              placeholder="Search name, category, or slug..."
              aria-label="Search shapes"
              className="h-8 w-full rounded-md border border-slate-700/90 bg-slate-950 pl-8 pr-2.5 text-[11.5px] text-slate-100 placeholder-slate-500 outline-none transition focus:border-cyan-400/80"
            />
          </div>

          <select
            aria-label="Filter by source"
            value={filters.source}
            onChange={(e) => updateSource(e.target.value as ShapeSourceFilter)}
            className={selectClass}
          >
            <option value="all">All sources ({allEntries.length.toLocaleString()})</option>
            <option value="sdf">Built-in SDFs ({sdfCount})</option>
            <option value="polyhedron">
              Hart Polyhedra ({polyCount.toLocaleString()})
            </option>
          </select>

          <select
            aria-label="Filter by category"
            value={filters.category}
            onChange={(e) => setFilters((prev) => ({ ...prev, category: e.target.value }))}
            className={`${selectClass} max-w-[230px]`}
          >
            <option value="all">All categories ({categoryOptions.length})</option>
            {sdfCategoryOptions.length > 0 && (
              <optgroup label="Built-in SDFs">
                {sdfCategoryOptions.map((c) => (
                  <option key={`sdf:${c.value}`} value={c.value}>
                    {c.label} ({c.count})
                  </option>
                ))}
              </optgroup>
            )}
            {polyCategoryOptions.length > 0 && (
              <optgroup label="Virtual Polyhedra">
                {polyCategoryOptions.map((c) => (
                  <option key={`poly:${c.value}`} value={c.value}>
                    {c.label} ({c.count})
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          <select
            aria-label="Filter by throat gluing mode"
            value={filters.glueMode}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, glueMode: e.target.value as ShapeGlueFilter }))
            }
            className={selectClass}
          >
            <option value="all">All glue modes</option>
            <option value="mirror-xy">Exact mirror (XY)</option>
            <option value="radial-star">Radial (star-shaped)</option>
            <option value="approximate">Approximate</option>
          </select>

          <select
            aria-label="Filter by coordinate grid"
            value={filters.grid}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, grid: e.target.value as ShapeGridFilter }))
            }
            className={selectClass}
          >
            <option value="all">All grids</option>
            <option value="analytic">Analytic SDF</option>
            <option value="integer">Integer grid</option>
            <option value="scaled">Scaled</option>
          </select>

          <select
            aria-label="Filter by quality and topology"
            value={filters.quality}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, quality: e.target.value as ShapeQualityFilter }))
            }
            className={selectClass}
          >
            <option value="sdf-capable">SDF-capable only</option>
            <option value="all">All (incl. unavailable)</option>
            <option value="ok">Clean (OK)</option>
            <option value="minor">Minor notes</option>
            <option value="major">Major warnings</option>
            <option value="closed">Closed solids</option>
            <option value="shell">Open shells</option>
            <option value="single-component">Single component</option>
            <option value="multi-component">Multi-component</option>
          </select>

          <select
            aria-label="Sort shapes"
            value={filters.sort}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, sort: e.target.value as ShapeSortOrder }))
            }
            className={selectClass}
          >
            <option value="default">Sort: Catalog order</option>
            <option value="name-asc">Sort: Name (A–Z)</option>
            <option value="faces-asc">Sort: Faces (low → high)</option>
            <option value="faces-desc">Sort: Faces (high → low)</option>
            <option value="vertices-asc">Sort: Vertices (low → high)</option>
          </select>

          {!isDefault && (
            <button
              type="button"
              onClick={() => setFilters(DEFAULT_SHAPE_CATALOG_FILTERS)}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-700/80 bg-slate-900 px-2.5 text-[11px] font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          )}
        </div>

        {/* Scrollable Lazy-Loaded Thumbnail Grid */}
        <div
          ref={setScrollRoot}
          className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
        >
          {visibleEntries.length === 0 ? (
            <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-3 text-center">
              <p className="text-sm font-medium text-slate-300">
                No shapes match the current filters.
              </p>
              <button
                type="button"
                onClick={() => setFilters(DEFAULT_SHAPE_CATALOG_FILTERS)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset all filters
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {visibleEntries.map((entry) => (
                  <ShapeThumbnailCard
                    key={entry.shapeId}
                    entry={entry}
                    isHighlighted={highlightedEntry?.shapeId === entry.shapeId}
                    isCurrentActive={entry.shapeId === selectedShapeId}
                    accent={accent}
                    scrollRoot={scrollRoot}
                    onHighlight={handleHighlight}
                    onApply={handleApply}
                  />
                ))}
              </div>

              {visibleCount < filteredEntries.length && (
                <div
                  ref={sentinelRef}
                  className="mt-5 flex items-center justify-center py-2"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setVisibleCount((prev) =>
                        Math.min(filteredEntries.length, prev + PAGE_SIZE)
                      )
                    }
                    className="rounded-md border border-slate-800 bg-slate-900/80 px-3.5 py-1.5 font-mono text-[11px] tabular-nums text-slate-300 transition hover:border-slate-600 hover:text-white"
                  >
                    Showing {visibleEntries.length.toLocaleString()} of{' '}
                    {filteredEntries.length.toLocaleString()} — Load more
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Bottom Inspector & Action Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/90 bg-slate-950/75 px-4 py-3">
          <div className="min-w-0 flex-1">
            {highlightedEntry ? (
              <>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="truncate text-[13px] font-semibold text-slate-100">
                    {highlightedEntry.name}
                  </span>
                  <span className="text-[11px] tabular-nums text-slate-400">
                    {highlightedEntry.category}
                    {' · '}
                    {glueModeAnnotation(highlightedEntry.glueMode)}
                    {' · '}
                    {highlightedEntry.grid === 'analytic'
                      ? 'Analytic SDF'
                      : highlightedEntry.grid === 'integer'
                        ? 'Integer grid'
                        : 'Scaled'}
                    {highlightedEntry.vertices !== null && highlightedEntry.faces !== null
                      ? ` · ${highlightedEntry.vertices}v / ${highlightedEntry.faces}f`
                      : ''}
                    {highlightedEntry.components > 1
                      ? ` · ${highlightedEntry.components} components`
                      : ''}
                    {highlightedEntry.sdfSign === 'shell' ? ' · Open shell' : ''}
                  </span>
                </div>

                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-slate-400">
                  {!highlightedEntry.sdfCapable ? (
                    <span className="text-rose-300">
                      Unavailable for raymarching ({highlightedEntry.unavailableReason ?? 'no faces'}).
                    </span>
                  ) : (
                    <span className="truncate">{highlightedEntry.description}</span>
                  )}
                  <span aria-hidden="true">·</span>
                  {highlightedEntry.polyModel ? (
                    <a
                      href={highlightedEntry.polyModel.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 text-cyan-300 underline decoration-cyan-700/80 underline-offset-2 hover:text-cyan-200"
                    >
                      George W. Hart, Virtual Polyhedra
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  ) : (
                    <a
                      href={HART_VP_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 text-slate-400 underline decoration-slate-700 underline-offset-2 hover:text-slate-200"
                    >
                      {HART_CREDIT_CAPTION}
                    </a>
                  )}
                </div>
              </>
            ) : (
              <span className="text-xs text-slate-400">Select a shape to inspect its metadata.</span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-md border border-slate-700/90 bg-slate-900 px-3 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!highlightedEntry || !highlightedEntry.sdfCapable}
              onClick={() => {
                if (highlightedEntry) handleApply(highlightedEntry);
              }}
              className={`h-8 rounded-md border px-3.5 text-xs font-semibold transition ${primaryBtnClasses}`}
            >
              Use Shape
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
