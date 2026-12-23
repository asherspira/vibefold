import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Crosshair,
  Grid,
  Pin,
  PinOff,
  Radio,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  RayCurtainAxis,
  RayInspectorMode,
  RayParity,
} from '../utils/catastropheRayTracer';
import { rayParityStrokeColor } from '../utils/catastropheIsoOverlay';

export interface CatastropheIsoToolbarProps {
  mode: RayInspectorMode;
  onChangeMode: (mode: RayInspectorMode) => void;
  forwardBundle3x3: boolean;
  onToggleForwardBundle3x3: () => void;
  forwardGridSnap: boolean;
  onToggleForwardGridSnap: () => void;
  inverseRadius: number;
  onChangeInverseRadius: (radius: number) => void;
  inversePulseDir: 'down' | 'up';
  onToggleInversePulseDir: () => void;
  curtainAxis: RayCurtainAxis;
  onChangeCurtainAxis: (axis: RayCurtainAxis) => void;
  curtainSlice: number;
  curtainSpan: number;
  onChangeCurtainSlice: (pos: number) => void;
  curtainRayCount: number;
  onChangeCurtainRayCount: (count: number) => void;
  curtainWidth: number;
  onChangeCurtainWidth: (width: number) => void;
  pinned: boolean;
  onTogglePinned: () => void;
  rayCount: number;
  branchCount: number;
  isDark: boolean;
  onClear: () => void;
}

const RAY_LEGEND_ITEMS: readonly {
  parity: RayParity;
  label: string;
  detail: string;
  dashed?: boolean;
}[] = [
  { parity: 'flat', label: 'Flat', detail: 'det J > 0' },
  { parity: 'folded', label: 'Folded', detail: 'det J < 0' },
  { parity: 'crease', label: 'Crease', detail: 'det J ≈ 0' },
  { parity: 'throat', label: 'Throat', detail: 'Other room', dashed: true },
];

export const CatastropheIsoToolbar: React.FC<CatastropheIsoToolbarProps> = ({
  mode,
  onChangeMode,
  forwardBundle3x3,
  onToggleForwardBundle3x3,
  forwardGridSnap,
  onToggleForwardGridSnap,
  inverseRadius,
  onChangeInverseRadius,
  inversePulseDir,
  onToggleInversePulseDir,
  curtainAxis,
  onChangeCurtainAxis,
  curtainSlice,
  curtainSpan,
  onChangeCurtainSlice,
  curtainRayCount,
  onChangeCurtainRayCount,
  curtainWidth,
  onChangeCurtainWidth,
  pinned,
  onTogglePinned,
  rayCount,
  branchCount,
  isDark,
  onClear,
}) => {
  const safeSpan = Math.max(0.5, curtainSpan);

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute top-14 left-1/2 z-30 flex max-w-[min(94vw,860px)] -translate-x-1/2 flex-col gap-1.5 rounded-lg border border-slate-700/90 bg-[var(--theme-panel)]/95 px-2.5 py-1.5 text-[11px] text-slate-200 shadow-xl"
    >
      <div className="flex flex-wrap items-center gap-2">
        {/* Segmented Mode Toggle: Forward | Inverse (Area) | Ray Curtain */}
        <div
          role="radiogroup"
          aria-label="3D Ray Trajectory Inspector Mode"
          className="flex items-center rounded border border-slate-700/80 bg-slate-950/80 p-0.5"
        >
          {(
            [
              { id: 'forward', label: 'Forward', icon: <Crosshair className="h-3 w-3" /> },
              { id: 'inverse', label: 'Inverse (Area)', icon: <Radio className="h-3 w-3" /> },
              { id: 'curtain', label: 'Ray Curtain', icon: <Sparkles className="h-3 w-3" /> },
            ] as const
          ).map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChangeMode(item.id)}
                className={`flex items-center gap-1 rounded px-2 py-1 font-medium transition ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-200 shadow-inner ring-1 ring-cyan-400/50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Mode-specific inline controls */}
        {mode === 'forward' && (
          <div className="flex items-center gap-1.5 border-l border-slate-700/70 pl-2">
            <button
              type="button"
              aria-pressed={forwardBundle3x3}
              onClick={onToggleForwardBundle3x3}
              title="Trace a tight 3x3 micro-bundle to visualize local stretching and parity flipping"
              className={`rounded border px-2 py-1 font-mono text-[10.5px] transition ${
                forwardBundle3x3
                  ? 'border-cyan-400/70 bg-cyan-950/75 text-cyan-200'
                  : 'border-slate-700 bg-slate-900/90 text-slate-300 hover:border-slate-500'
              }`}
            >
              {forwardBundle3x3 ? '3×3 Bundle' : '1 Ray'}
            </button>
            <button
              type="button"
              aria-pressed={forwardGridSnap}
              onClick={onToggleForwardGridSnap}
              title="Snap clicks to Cartesian grid intersections"
              className={`flex items-center gap-1 rounded border px-2 py-1 font-mono text-[10.5px] transition ${
                forwardGridSnap
                  ? 'border-cyan-400/70 bg-cyan-950/75 text-cyan-200'
                  : 'border-slate-700 bg-slate-900/90 text-slate-300 hover:border-slate-500'
              }`}
            >
              <Grid className="h-3 w-3" />
              <span>Snap</span>
            </button>
          </div>
        )}

        {mode === 'inverse' && (
          <div className="flex items-center gap-2 border-l border-slate-700/70 pl-2">
            <label className="flex items-center gap-1.5 font-mono text-[10.5px] text-slate-300">
              <span>R</span>
              <input
                type="range"
                min={0.05}
                max={0.8}
                step={0.01}
                value={inverseRadius}
                onChange={(e) => onChangeInverseRadius(parseFloat(e.target.value))}
                className="h-1.5 w-20 accent-amber-400"
              />
              <span className="w-8 text-right tabular-nums text-amber-200">
                {inverseRadius.toFixed(2)}
              </span>
            </label>
            <button
              type="button"
              onClick={onToggleInversePulseDir}
              title="Toggle traveling pulse direction along converging rays"
              className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900/90 px-1.5 py-1 font-mono text-[10px] text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
            >
              {inversePulseDir === 'down' ? (
                <ArrowDown className="h-3 w-3 text-cyan-300" />
              ) : (
                <ArrowUp className="h-3 w-3 text-amber-300" />
              )}
              <span>Pulse</span>
            </button>
          </div>
        )}

        {mode === 'curtain' && (
          <div className="flex flex-wrap items-center gap-2 border-l border-slate-700/70 pl-2">
            <div className="flex items-center rounded border border-slate-700 bg-slate-950/80 p-0.5 font-mono text-[10px]">
              {(['x', 'y'] as const).map((ax) => (
                <button
                  key={ax}
                  type="button"
                  aria-pressed={curtainAxis === ax}
                  onClick={() => onChangeCurtainAxis(ax)}
                  className={`rounded px-1.5 py-0.5 uppercase transition ${
                    curtainAxis === ax
                      ? 'bg-cyan-500/25 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {ax}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 font-mono text-[10.5px] text-slate-300">
              <span>{curtainAxis === 'x' ? 'y' : 'x'}</span>
              <input
                type="range"
                min={-safeSpan}
                max={safeSpan}
                step={0.05}
                value={curtainSlice}
                onChange={(e) => onChangeCurtainSlice(parseFloat(e.target.value))}
                className="h-1.5 w-20 accent-cyan-400"
              />
              <span className="w-9 text-right tabular-nums text-cyan-200">
                {curtainSlice.toFixed(2)}
              </span>
            </label>
            <label
              className="flex items-center gap-1 font-mono text-[10.5px] text-slate-300"
              title="Rays per curtain row or column"
            >
              <span>N</span>
              <input
                type="range"
                min={25}
                max={40}
                step={1}
                value={curtainRayCount}
                onChange={(e) => onChangeCurtainRayCount(parseInt(e.target.value, 10))}
                className="h-1.5 w-12 accent-cyan-400"
              />
              <span className="w-5 text-right tabular-nums text-slate-200">{curtainRayCount}</span>
            </label>
            <label
              className="flex items-center gap-1 font-mono text-[10.5px] text-slate-300"
              title={`Ray curtain width: number of parallel ${curtainAxis === 'x' ? 'rows' : 'columns'}`}
            >
              <span>Width</span>
              <input
                type="range"
                aria-label="Ray curtain width"
                min={1}
                max={7}
                step={1}
                value={curtainWidth}
                onChange={(e) => onChangeCurtainWidth(parseInt(e.target.value, 10))}
                className="h-1.5 w-14 accent-cyan-400"
              />
              <span className="w-4 text-right tabular-nums text-cyan-200">{curtainWidth}</span>
            </label>
          </div>
        )}

        {/* Pin, Clear & Readout */}
        <div className="flex items-center gap-1.5 border-l border-slate-700/70 pl-2">
          <button
            type="button"
            aria-pressed={pinned}
            onClick={onTogglePinned}
            title="Pin selection (or Shift + Click) to watch rays bend live while dragging generator sliders"
            className={`flex items-center gap-1 rounded border px-2 py-1 font-mono text-[10.5px] transition ${
              pinned
                ? 'border-amber-400/80 bg-amber-950/75 text-amber-200'
                : 'border-slate-700 bg-slate-900/90 text-slate-300 hover:border-slate-500'
            }`}
          >
            {pinned ? <Pin className="h-3 w-3" /> : <PinOff className="h-3 w-3" />}
            <span>{pinned ? 'Pinned' : 'Pin'}</span>
          </button>

          {rayCount > 0 && mode !== 'curtain' && (
            <button
              type="button"
              onClick={onClear}
              title="Clear active ray selection"
              className="flex items-center rounded border border-slate-700 bg-slate-900/90 p-1 text-slate-400 transition hover:border-slate-500 hover:text-slate-100"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}

          <span className="font-mono text-[10px] tabular-nums text-slate-400">
            {rayCount > 0
              ? mode === 'inverse'
                ? `${rayCount} rays · ${branchCount} ${branchCount === 1 ? 'branch' : 'branches'}`
                : mode === 'curtain' && curtainWidth > 1
                  ? `${rayCount} rays · ${curtainWidth} ${curtainAxis === 'x' ? 'rows' : 'cols'}`
                  : `${rayCount} ${rayCount === 1 ? 'ray' : 'rays'}`
              : mode === 'forward'
                ? 'Click grid to trace'
                : 'Click or drag target'}
          </span>
        </div>
      </div>

      {/* Probe Ray Colour Legend */}
      <div
        aria-label="Probe ray colour legend"
        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-slate-700/60 pt-1 text-[10px] text-slate-300"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {RAY_LEGEND_ITEMS.map((item) => {
            const stroke = rayParityStrokeColor(item.parity, isDark);
            return (
              <span key={item.parity} className="inline-flex items-center gap-1.5">
                <svg
                  width="18"
                  height="8"
                  viewBox="0 0 18 8"
                  aria-hidden="true"
                  className="shrink-0"
                >
                  <line
                    x1="1"
                    y1="4"
                    x2="17"
                    y2="4"
                    stroke={stroke}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeDasharray={item.dashed ? '4 3' : undefined}
                  />
                </svg>
                <span className="font-medium text-slate-200">{item.label}</span>
                <span className="font-mono text-[9.5px] text-slate-400">{item.detail}</span>
              </span>
            );
          })}
        </div>
        <div className="flex items-center gap-2.5 font-mono text-[9.5px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span
              className="inline-block h-2 w-2 rounded-full border border-cyan-400 bg-white"
              aria-hidden="true"
            />
            <span>Origin (z=+4)</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="inline-block h-2 w-2 rounded-full border border-white bg-cyan-400"
              aria-hidden="true"
            />
            <span>Landing (z=−4)</span>
          </span>
        </div>
      </div>
    </div>
  );
};
