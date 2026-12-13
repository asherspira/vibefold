import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Clapperboard,
  Compass,
  Download,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  INTERPOLATION_OPTIONS,
  resolveKeyframeUniverseIndex,
  type CameraKeyframe,
  type InterpolationMode,
  type MovieFormat,
  type MultiverseTimeline,
} from '../../utils/wormholeAnimation';
import type { MultiverseGraph } from '../../utils/wormholeMultiverse';
import type { ResolvedPaletteTheme } from '../../utils/paletteTheme';
import { CornerTicks } from '../ui/Dock';
import { useDragFade } from '../ui/DragFadeContext';

export interface MovieRenderStatus {
  active: boolean;
  frame: number;
  total: number;
  width: number;
  height: number;
  format: MovieFormat;
}

export interface MovieRenderProgressHudProps {
  renderStatus: MovieRenderStatus;
  onCancel: () => void;
}

/**
 * Single Movie Render Progress HUD rendered in the Animate bar slot while rendering.
 */
export const MovieRenderProgressHud: React.FC<MovieRenderProgressHudProps> = ({
  renderStatus,
  onCancel,
}) => {
  const renderPct =
    renderStatus.total > 0
      ? Math.min(100, Math.round((renderStatus.frame / renderStatus.total) * 100))
      : 0;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-auto relative flex w-[min(28rem,calc(100vw-2rem))] flex-col gap-2 rounded-lg border border-fuchsia-400/75 bg-[var(--theme-panel)] p-3 shadow-2xl"
    >
      <CornerTicks />
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-fuchsia-100">
          <Clapperboard className="h-3.5 w-3.5 text-fuchsia-300" />
          <span>Rendering {renderStatus.format.toUpperCase()}</span>
        </span>
        <span className="font-mono text-xs font-semibold text-fuchsia-100 tabular-nums">
          {renderPct}%
        </span>
      </div>

      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className="h-full bg-fuchsia-400 transition-[width] duration-100"
          style={{ width: `${renderPct}%` }}
        />
      </div>

      <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-slate-300 tabular-nums">
        <span>
          Frame {renderStatus.frame} / {renderStatus.total}
          {renderStatus.width > 0 ? ` · ${renderStatus.width}×${renderStatus.height}` : ''}
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="flex items-center gap-1 rounded border border-red-500/55 bg-red-950/75 px-2.5 py-1 text-[10.5px] font-semibold text-red-100 transition hover:bg-red-900/80"
        >
          <Square className="h-2.5 w-2.5 fill-current" />
          <span>Cancel</span>
        </button>
      </div>
    </div>
  );
};

export interface AnimateBarProps {
  graph: MultiverseGraph;
  activeTheme: ResolvedPaletteTheme;
  keyframes: readonly CameraKeyframe[];
  timeline: MultiverseTimeline;
  routeChainLabel: string;
  interpMode: InterpolationMode;
  onChangeInterpMode: (mode: InterpolationMode) => void;
  slowAtThroat: boolean;
  onToggleSlowAtThroat: () => void;
  durationSec: number;
  durationInput: string;
  onChangeDurationInput: (raw: string) => void;
  onBlurDurationInput: () => void;
  movieFormat: MovieFormat;
  onChangeMovieFormat: (fmt: MovieFormat) => void;
  animProgress: number;
  isPlayingAnim: boolean;
  loopAnim: boolean;
  onTogglePlay: () => void;
  onToggleLoop: () => void;
  onScrub: (t: number) => void;
  onAddKeyframe: () => void;
  onGenerateAutoTour: () => void;
  onUpdateKeyframe: (idx: number) => void;
  onMoveKeyframe: (idx: number, delta: -1 | 1) => void;
  onDeleteKeyframe: (idx: number) => void;
  onJumpToKeyframe: (idx: number) => void;
  onClearKeyframes: () => void;
  onRenderMovie: () => void;
  renderNotice: { kind: 'success' | 'error'; text: string } | null;
  popoverOpen: boolean;
  onTogglePopover: () => void;
  onClosePopover: () => void;
}

export const AnimateBar: React.FC<AnimateBarProps> = ({
  graph,
  activeTheme,
  keyframes,
  timeline,
  routeChainLabel,
  interpMode,
  onChangeInterpMode,
  slowAtThroat,
  onToggleSlowAtThroat,
  durationSec,
  durationInput,
  onChangeDurationInput,
  onBlurDurationInput,
  movieFormat,
  onChangeMovieFormat,
  animProgress,
  isPlayingAnim,
  loopAnim,
  onTogglePlay,
  onToggleLoop,
  onScrub,
  onAddKeyframe,
  onGenerateAutoTour,
  onUpdateKeyframe,
  onMoveKeyframe,
  onDeleteKeyframe,
  onJumpToKeyframe,
  onClearKeyframes,
  onRenderMovie,
  renderNotice,
  popoverOpen,
  onTogglePopover,
  onClosePopover,
}) => {
  const scrubberControlId = useId();
  const { setDraggingControl, isDraggingValue } = useDragFade();
  const [scrubDragging, setScrubDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pointerIdRef.current !== null) {
        setDraggingControl(null);
      }
    };
  }, [setDraggingControl]);

  const hasReadyTimeline = keyframes.length >= 2 && timeline.segments.length > 0;
  const activeInterpOption =
    INTERPOLATION_OPTIONS.find((opt) => opt.id === interpMode) ?? INTERPOLATION_OPTIONS[1];
  const pct = Math.max(0, Math.min(100, animProgress * 100));

  const scrubFromClientX = (clientX: number) => {
    if (!hasReadyTimeline) return;
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const t = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onScrub(t);
  };

  const handleScrubPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasReadyTimeline) return;
    e.preventDefault();
    e.stopPropagation();
    pointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setScrubDragging(true);
    setDraggingControl(scrubberControlId);
    scrubFromClientX(e.clientX);
  };

  const handleScrubPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    scrubFromClientX(e.clientX);
  };

  const endScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    pointerIdRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setScrubDragging(false);
    setDraggingControl(null);
  };

  return (
    <div className="flex w-[min(36rem,calc(100vw-2rem))] flex-col items-start gap-2">
      {/* Keyframes & Settings Popover above the Animate bar */}
      {popoverOpen && (
        <section
          aria-label="Camera Animation Keyframes"
          className={`relative flex max-h-[calc(100dvh-14.5rem)] w-[min(25rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg border border-slate-700/90 bg-[var(--theme-panel)] text-slate-100 shadow-2xl transition-opacity duration-150 ${
            isDraggingValue ? 'opacity-15 pointer-events-none' : 'opacity-100'
          }`}
        >
          <CornerTicks />
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-800 bg-[var(--theme-panel-alt)] px-3 py-2">
            <div className="flex items-center gap-2">
              <Clapperboard className="h-3.5 w-3.5 text-fuchsia-300" />
              <span className="text-xs font-semibold text-slate-100">Camera Animation</span>
              <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                {keyframes.length} {keyframes.length === 1 ? 'pose' : 'poses'}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {keyframes.length > 0 && (
                <button
                  type="button"
                  onClick={onClearKeyframes}
                  className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300 transition hover:border-slate-500 hover:text-white"
                  title="Clear all captured keyframes"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                  <span>Clear</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClosePopover}
                aria-label="Close keyframe settings"
                className="flex h-7 w-7 items-center justify-center rounded border border-slate-700/80 bg-slate-900 text-slate-400 transition hover:border-slate-500 hover:text-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain p-3">
            {/* Auto Tour action + Throat Slowdown toggle */}
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={onGenerateAutoTour}
                title="Automatically build a collision-free tour visiting every connected universe"
                className="flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded border border-amber-500/50 bg-amber-950/45 px-2.5 py-1 text-[11px] font-semibold text-amber-100 transition hover:border-amber-400 hover:bg-amber-900/60"
              >
                <Compass className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                <span>Auto Tour</span>
              </button>

              <button
                type="button"
                aria-pressed={slowAtThroat}
                onClick={onToggleSlowAtThroat}
                title="Smoothly decelerate camera movement and rotation while gliding across each wormhole throat"
                className={`flex min-h-[34px] w-full items-center justify-between gap-2 rounded border px-2.5 py-1 text-left transition ${
                  slowAtThroat
                    ? 'border-fuchsia-400/75 bg-fuchsia-950/65 text-fuchsia-100'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-slate-100'
                }`}
              >
                <span className="flex flex-col leading-tight">
                  <span className="text-[10.5px] font-semibold">Slow across throat</span>
                  <span className="text-[9px] text-slate-400">
                    Eases speed &amp; rotation at portal crossings
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[10px] font-semibold">
                  {slowAtThroat ? 'On' : 'Off'}
                </span>
              </button>
            </div>

            {/* Keyframes list or helper copy */}
            {keyframes.length === 0 ? (
              <p className="text-[10.5px] leading-snug text-slate-400">
                Capture 2+ poses across any universes, or click Auto Tour for an instant multiverse
                flythrough.
              </p>
            ) : (
              <div className="flex flex-col gap-1 pr-0.5">
                {keyframes.map((kf, idx) => {
                  const uIdx = resolveKeyframeUniverseIndex(kf, graph);
                  const uNode = graph.universes[uIdx];
                  return (
                    <div
                      key={kf.id ?? `kf-${idx}`}
                      className="flex items-center gap-1 rounded border border-slate-800 bg-slate-900/80 px-1.5 py-1 text-[10px]"
                    >
                      <button
                        type="button"
                        onClick={() => onJumpToKeyframe(idx)}
                        className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-left transition hover:text-fuchsia-100"
                        title={`Jump camera to Keyframe #${idx + 1} (${uNode?.name ?? `Universe ${uIdx + 1}`})`}
                      >
                        <span className="font-mono text-[9.5px] font-semibold text-fuchsia-300 tabular-nums">
                          #{idx + 1}
                        </span>
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-sm border border-[var(--theme-swatch-border)]"
                          style={{
                            backgroundColor: uNode?.gridVerticalColor ?? activeTheme.swatches[0],
                          }}
                        />
                        <span className="shrink-0 font-mono text-[9.5px] font-semibold text-slate-200">
                          {uNode?.id ?? `U${uIdx + 1}`}
                        </span>
                        <span className="truncate font-mono text-[9.5px] text-slate-400 tabular-nums">
                          {kf.position[0].toFixed(1)},{kf.position[1].toFixed(1)},
                          {kf.position[2].toFixed(1)}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onUpdateKeyframe(idx)}
                        className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-emerald-300"
                        title="Overwrite this keyframe with current camera pose"
                      >
                        <RefreshCw className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onMoveKeyframe(idx, -1)}
                        className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100 disabled:opacity-25"
                        title="Move earlier"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === keyframes.length - 1}
                        onClick={() => onMoveKeyframe(idx, 1)}
                        className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100 disabled:opacity-25"
                        title="Move later"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteKeyframe(idx)}
                        className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-rose-300"
                        title="Delete keyframe"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {keyframes.length === 1 && (
              <p className="text-[10px] leading-snug text-slate-400">
                Move or cross into another universe and add a second keyframe to build the route.
              </p>
            )}

            {hasReadyTimeline && (
              <div className="flex flex-col gap-1.5 border-t border-slate-800 pt-2">
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-slate-400 tabular-nums">
                  <span>{keyframes.length} poses</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {timeline.totalHops} portal {timeline.totalHops === 1 ? 'crossing' : 'crossings'}
                  </span>
                  {routeChainLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[9.5px] text-fuchsia-200">
                        {routeChainLabel}
                      </span>
                    </>
                  )}
                </div>

                {timeline.disconnectedSegmentIndices.length > 0 && (
                  <div className="flex items-start gap-1.5 rounded border border-amber-500/45 bg-amber-950/60 px-2 py-1 text-[10px] leading-snug text-amber-200">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-300" />
                    <span>
                      {timeline.disconnectedSegmentIndices.length} disconnected jump
                      {timeline.disconnectedSegmentIndices.length > 1 ? 's' : ''} (no wormhole
                      bridge — cuts directly).
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Interpolation */}
            <div className="flex flex-col gap-1.5 border-t border-slate-800 pt-2">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-semibold text-slate-300">Interpolation</span>
                <span className="font-mono text-[9.5px] text-fuchsia-300">
                  {activeInterpOption.formula}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {INTERPOLATION_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeInterpMode(opt.id)}
                    title={opt.description}
                    className={`min-h-[32px] rounded border px-1.5 py-1 text-[10px] font-semibold transition ${
                      interpMode === opt.id
                        ? 'border-fuchsia-400 bg-fuchsia-950/85 text-fuchsia-100'
                        : 'border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500 hover:text-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Duration & Format */}
            <div className="grid grid-cols-2 gap-2 border-t border-slate-800 pt-2">
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold text-slate-300">Duration (sec)</span>
                <div className="flex h-8 items-center rounded border border-slate-700 bg-slate-900 px-2 focus-within:border-fuchsia-400">
                  <input
                    type="number"
                    min={0.5}
                    max={60}
                    step={0.5}
                    value={durationInput}
                    onChange={(e) => onChangeDurationInput(e.target.value)}
                    onBlur={onBlurDurationInput}
                    aria-label="Animation duration in seconds"
                    className="w-full bg-transparent font-mono text-xs text-fuchsia-100 outline-none tabular-nums"
                  />
                  <span className="ml-1 font-mono text-[10px] text-slate-400">s</span>
                </div>
              </label>

              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold text-slate-300">Format</span>
                <div className="grid h-8 grid-cols-2 gap-1">
                  {(['mp4', 'webm'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => onChangeMovieFormat(fmt)}
                      className={`rounded border font-mono text-[10px] font-semibold uppercase transition ${
                        movieFormat === fmt
                          ? 'border-fuchsia-400 bg-fuchsia-950/85 text-fuchsia-100'
                          : 'border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500 hover:text-slate-100'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <p className="text-[9.5px] leading-snug text-slate-500">
              Renders {Math.max(2, Math.round(durationSec * 30))} frames one-by-one at 30fps
              directly from the shader — UI &amp; 3D guides excluded. Enable 3D guides to preview
              the camera path.
            </p>

            {renderNotice && (
              <div
                className={`rounded border px-2 py-1.5 text-[10px] leading-snug ${
                  renderNotice.kind === 'success'
                    ? 'border-emerald-500/45 bg-emerald-950/75 text-emerald-100'
                    : 'border-amber-500/45 bg-amber-950/75 text-amber-100'
                }`}
              >
                {renderNotice.text}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Slim Bottom Animate Transport & Scrubber Bar */}
      <div
        aria-label="Animation timeline transport"
        className="relative flex w-full flex-col gap-1.5 rounded-lg border border-slate-700/90 bg-[var(--theme-panel)] px-2.5 py-2 shadow-2xl"
      >
        <CornerTicks />

        {/* Persistent tall touch-safe timeline scrubber (thumb >= 28px, NOT a native range input) */}
        <div className="flex items-center gap-2">
          <span className="w-10 shrink-0 font-mono text-[10px] text-slate-300 tabular-nums">
            {(animProgress * durationSec).toFixed(1)}s
          </span>

          <div
            ref={trackRef}
            role="slider"
            tabIndex={hasReadyTimeline ? 0 : -1}
            aria-label="Animation timeline scrubber"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(pct)}
            aria-disabled={!hasReadyTimeline}
            onPointerDown={handleScrubPointerDown}
            onPointerMove={handleScrubPointerMove}
            onPointerUp={endScrub}
            onPointerCancel={endScrub}
            onKeyDown={(e) => {
              if (!hasReadyTimeline) return;
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                onScrub(Math.max(0, animProgress - 0.02));
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                onScrub(Math.min(1, animProgress + 0.02));
              }
            }}
            className={`relative flex h-9 min-w-0 flex-1 select-none items-center touch-none px-3.5 outline-none focus-visible:ring-1 focus-visible:ring-fuchsia-400 ${
              hasReadyTimeline ? 'cursor-ew-resize' : 'cursor-not-allowed opacity-40'
            }`}
          >
            <div className="relative h-2.5 w-full rounded-full bg-slate-800">
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-fuchsia-500/85"
                style={{ width: `${pct}%` }}
              />
              <div
                className={`absolute top-1/2 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-fuchsia-300 bg-[var(--theme-panel)] shadow-md transition-transform ${
                  scrubDragging ? 'scale-110' : ''
                }`}
                style={{ left: `${pct}%` }}
              >
                <span className="h-2.5 w-0.5 rounded-full bg-fuchsia-200" />
              </div>
            </div>
          </div>

          <span className="shrink-0 font-mono text-[10px] text-fuchsia-300 tabular-nums">
            {Math.round(pct)}%
          </span>
          <span className="hidden w-9 shrink-0 text-right font-mono text-[10px] text-slate-400 tabular-nums sm:inline">
            {durationSec.toFixed(1)}s
          </span>
        </div>

        {/* Transport row */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={!hasReadyTimeline}
              onClick={onTogglePlay}
              className="flex h-9 items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-semibold text-slate-100 transition hover:border-fuchsia-400/70 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isPlayingAnim ? (
                <>
                  <Pause className="h-3.5 w-3.5 text-fuchsia-300" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 text-fuchsia-300" />
                  <span>Play</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleLoop}
              aria-pressed={loopAnim}
              aria-label="Toggle loop playback"
              title={loopAnim ? 'Loop playback enabled' : 'Loop playback disabled'}
              className={`flex h-9 w-9 items-center justify-center rounded border transition ${
                loopAnim
                  ? 'border-fuchsia-400 bg-fuchsia-950/90 text-fuchsia-100'
                  : 'border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500 hover:text-slate-100'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onAddKeyframe}
              title="Capture current camera position, orientation, and active universe as next keyframe"
              className="flex h-9 items-center gap-1 rounded border border-fuchsia-500/55 bg-fuchsia-950/65 px-2.5 text-[11px] font-semibold text-fuchsia-100 transition hover:border-fuchsia-400 hover:bg-fuchsia-900/75"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">Add Keyframe</span>
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onTogglePopover}
              aria-expanded={popoverOpen}
              className={`flex h-9 items-center gap-1 rounded border px-2.5 text-[10.5px] font-semibold transition ${
                popoverOpen
                  ? 'border-fuchsia-400 bg-fuchsia-950/85 text-fuchsia-100'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-white'
              }`}
            >
              <span>Poses ({keyframes.length})</span>
              <ChevronDown
                className={`h-3 w-3 transition-transform ${popoverOpen ? 'rotate-180' : ''}`}
              />
            </button>

            <button
              type="button"
              disabled={!hasReadyTimeline}
              onClick={onRenderMovie}
              className="flex h-9 items-center gap-1.5 rounded border border-fuchsia-400/75 bg-fuchsia-950/90 px-2.5 text-[11px] font-semibold text-fuchsia-100 transition hover:border-fuchsia-300 hover:bg-fuchsia-900 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5 text-fuchsia-200" />
              <span className="whitespace-nowrap">Render {movieFormat.toUpperCase()}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
