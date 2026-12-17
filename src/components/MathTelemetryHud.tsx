import React, { useState } from 'react';
import { ChevronDown, Crosshair, Hexagon, Sigma, X } from 'lucide-react';
import {
  getMetricPresetMeta,
  type CatastropheMetricState,
  type Mat2,
  type MathTelemetrySample,
} from '../utils/catastropheMetric';

interface MathTelemetryHudProps {
  open: boolean;
  onToggleOpen: () => void;
  appMode: 'explorer' | 'catastrophe';
  metricState: CatastropheMetricState;
  sample: MathTelemetrySample | null;
  /** Whether the hexagon telemetry cursor sticks where placed/dragged vs follows hover. */
  stickyCursor: boolean;
  onToggleStickyCursor: () => void;
  onRecenterCursor: () => void;
  /** Context metadata for the governing-equation header. */
  sdfGeneratorCount: number;
  explorerUniverseCount: number;
  explorerWormholeCount: number;
  explorerActiveUniverseName: string;
  explorerCameraPos: readonly [number, number, number];
  explorerClearance: number;
  /** Optional debug lines (uMouth, shape, scale, g, steps, bounces) shown in collapsed Debug row. */
  explorerDebugLines?: readonly string[];
}

function fmtNum(v: number, digits: number = 3): string {
  if (!Number.isFinite(v)) return '∞';
  const clean = Math.abs(v) < 0.5 * Math.pow(10, -digits) ? 0 : v;
  return clean.toFixed(digits);
}

function fmtSigned(v: number, digits: number = 3): string {
  if (!Number.isFinite(v)) return v > 0 ? '+∞' : '−∞';
  const clean = Math.abs(v) < 0.5 * Math.pow(10, -digits) ? 0 : v;
  const sign = clean < 0 ? '−' : '+';
  return `${sign}${Math.abs(clean).toFixed(digits)}`;
}

function Matrix2x2({
  label,
  m,
  digits = 3,
}: {
  label: string;
  m: Mat2;
  digits?: number;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[9.5px] text-slate-400">{label}</span>
      <div className="flex items-center gap-1 font-mono text-[9.5px] text-slate-100 tabular-nums">
        <span className="text-slate-500">[</span>
        <div className="grid grid-cols-2 gap-x-2 text-right leading-tight">
          <span>{fmtSigned(m[0][0], digits)}</span>
          <span>{fmtSigned(m[0][1], digits)}</span>
          <span>{fmtSigned(m[1][0], digits)}</span>
          <span>{fmtSigned(m[1][1], digits)}</span>
        </div>
        <span className="text-slate-500">]</span>
      </div>
    </div>
  );
}

export const MathTelemetryHud: React.FC<MathTelemetryHudProps> = React.memo(({
  open,
  onToggleOpen,
  appMode,
  metricState,
  sample,
  stickyCursor,
  onToggleStickyCursor,
  onRecenterCursor,
  sdfGeneratorCount,
  explorerUniverseCount,
  explorerWormholeCount,
  explorerActiveUniverseName,
  explorerCameraPos,
  explorerClearance,
  explorerDebugLines,
}) => {
  const [debugOpen, setDebugOpen] = useState(false);
  const isCatastrophe = appMode === 'catastrophe';
  const isMetric = isCatastrophe && metricState.solverMode === 'metric';
  const presetMeta = getMetricPresetMeta(metricState.metricPreset);

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggleOpen}
        aria-label="Open Math Telemetry HUD"
        className="pointer-events-auto flex items-center gap-1.5 self-end rounded border border-slate-700/80 bg-[var(--theme-panel)]/92 px-2.5 py-1 font-mono text-[10px] font-medium text-slate-300 shadow-lg transition hover:border-cyan-400/70 hover:text-cyan-100"
      >
        <Sigma className="h-3 w-3 text-cyan-400" />
        <span>Math HUD</span>
      </button>
    );
  }

  const modeBadge = !isCatastrophe
    ? { label: '3D EXPLORER', cls: 'border-fuchsia-500/50 bg-fuchsia-950/50 text-fuchsia-200' }
    : isMetric
      ? { label: 'METRIC MODE', cls: 'border-emerald-500/55 bg-emerald-950/50 text-emerald-200' }
      : { label: 'SDF MODE', cls: 'border-cyan-500/55 bg-cyan-950/50 text-cyan-200' };

  const detColor = !sample
    ? 'text-slate-400'
    : sample.detJ < 0
      ? 'text-fuchsia-300'
      : Math.abs(sample.detJ) < 0.16
        ? 'text-amber-300'
        : 'text-cyan-300';

  const detStatus = !sample
    ? ''
    : sample.detJ < 0
      ? 'INVERTED'
      : Math.abs(sample.detJ) < 0.16
        ? 'FOLD'
        : 'FLAT';

  return (
    <section
      aria-label="Live Math Telemetry HUD"
      aria-live="polite"
      className="pointer-events-auto w-[18.5rem] max-w-[calc(100vw-2rem)] rounded-lg border border-slate-800/95 bg-[var(--theme-panel)]/95 p-2.5 font-mono text-[10px] text-slate-200 shadow-2xl tabular-nums"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/90 pb-1.5">
        <div className="flex items-center gap-1.5">
          <Sigma className="h-3.5 w-3.5 text-cyan-400" />
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-100">
            Math Telemetry
          </span>
          <span className={`rounded border px-1.5 py-0.5 text-[8.5px] font-semibold ${modeBadge.cls}`}>
            {modeBadge.label}
          </span>
        </div>
        <button
          type="button"
          onClick={onToggleOpen}
          aria-label="Close Math Telemetry HUD"
          title="Collapse Math Telemetry HUD"
          className="rounded p-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-3 w-3" />
        </button>
      </div>

      {/* Governing Equation */}
      <div className="mt-1.5 flex flex-col gap-0.5 rounded border border-slate-800/80 bg-slate-950/75 px-2 py-1.5 text-[9.5px]">
        <span className="text-[8.5px] uppercase tracking-wider text-slate-500">
          Governing Law
        </span>
        {!isCatastrophe ? (
          <>
            <div className="text-fuchsia-200">
              v̇ = −c² r (γ/d)² n̂ · R_z throat gluing
            </div>
            <div className="flex items-center justify-between text-[9px] text-slate-400">
              <span className="truncate">{explorerActiveUniverseName}</span>
              <span className="shrink-0">
                {explorerUniverseCount}U · {explorerWormholeCount}W
              </span>
            </div>
            <div className="flex items-center justify-between text-[9px] text-slate-400">
              <span>
                cam ({fmtNum(explorerCameraPos[0], 2)}, {fmtNum(explorerCameraPos[1], 2)},{' '}
                {fmtNum(explorerCameraPos[2], 2)})
              </span>
              <span>Δ {fmtNum(explorerClearance, 2)}</span>
            </div>
          </>
        ) : isMetric ? (
          <>
            <div className="text-emerald-200">
              {presetMeta.lineElement} · {presetMeta.metricFormula}
            </div>
            <div className="flex items-center justify-between text-[9px] text-slate-400">
              <span>{presetMeta.label}</span>
              <span className="text-emerald-300/90">{presetMeta.curvatureFormula}</span>
            </div>
          </>
        ) : (
          <>
            <div className="text-cyan-200">
              ẍ = Σ F_SDF(x, y, z) · z: +4 → −4
            </div>
            <div className="flex items-center justify-between text-[9px] text-slate-400">
              <span>det(J) = ∂(x′, y′) / ∂(x, y)</span>
              <span>{sdfGeneratorCount} SDF</span>
            </div>
          </>
        )}
      </div>

      {/* Live / Sticky Hexagon Cursor Probe */}
      <div className="mt-2 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <Hexagon
              className={`h-3 w-3 shrink-0 ${
                !isCatastrophe
                  ? 'text-fuchsia-400'
                  : isMetric
                    ? 'text-emerald-400'
                    : 'text-cyan-400'
              }`}
            />
            <span className="text-[8.5px] uppercase tracking-wider text-slate-400">
              Cursor
            </span>
            <button
              type="button"
              onClick={onToggleStickyCursor}
              aria-pressed={stickyCursor}
              className={`rounded border px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-wide transition ${
                stickyCursor
                  ? !isCatastrophe
                    ? 'border-fuchsia-500/70 bg-fuchsia-950/70 text-fuchsia-100'
                    : isMetric
                      ? 'border-emerald-500/70 bg-emerald-950/70 text-emerald-100'
                      : 'border-cyan-500/70 bg-cyan-950/70 text-cyan-100'
                  : 'border-slate-700/90 bg-slate-900/80 text-slate-400 hover:border-slate-500 hover:text-slate-200'
              }`}
              title={
                stickyCursor
                  ? 'Pinned: hexagon stays stuck where placed/dragged (click to unpin and follow cursor)'
                  : 'Unpinned: hexagon follows cursor hover (click or Shift+click canvas to pin in place)'
              }
            >
              {stickyCursor ? 'Pinned' : 'Unpinned'}
            </button>
            <button
              type="button"
              onClick={onRecenterCursor}
              className="rounded border border-slate-800 bg-slate-900/80 p-0.5 text-slate-400 transition hover:border-slate-600 hover:text-slate-100"
              title="Center the hexagon cursor in the current view"
              aria-label="Center hexagon cursor"
            >
              <Crosshair className="h-2.5 w-2.5" />
            </button>
          </div>
          {sample && (
            <span className="truncate text-[8.5px] text-slate-400">
              {sample.mode === 'explorer-3d'
                ? `${sample.universeName ?? 'U0'} · ${sample.crossings ?? 0}×`
                : sample.mode === 'catastrophe-sdf'
                  ? `${sample.universeName ?? 'R0'} · ${sample.crossings ?? 0}×`
                  : `d_g = ${fmtNum(sample.geodesicDistance ?? 0, 3)}`}
            </span>
          )}
        </div>

        {!sample ? (
          <div className="rounded border border-dashed border-slate-800 px-2 py-2 text-center text-[9px] text-slate-500">
            Click canvas or drag hexagon to sample local coordinates, J, and det(J)
          </div>
        ) : (
          <div className="flex flex-col gap-1.5 rounded border border-slate-800/80 bg-slate-950/65 px-2 py-1.5">
            {/* Coordinates */}
            <div className="flex items-center justify-between gap-2 text-[9.5px]">
              <span className="truncate text-slate-400">
                ({sample.coordLabels[0]}, {sample.coordLabels[1]})
              </span>
              <span className="shrink-0 text-slate-100">
                {sample.formattedCoords[0]}, {sample.formattedCoords[1]}
              </span>
            </div>

            {sample.mode !== 'explorer-3d' && (
              <div className="flex items-center justify-between text-[9px] text-slate-500">
                <span>sim (x, y)</span>
                <span>
                  ({fmtSigned(sample.simCoords[0], 2)}, {fmtSigned(sample.simCoords[1], 2)})
                </span>
              </div>
            )}

            {/* Metric Tensor g_ij & Scalar Curvature R (Metric Mode) */}
            {sample.metricTensor && (
              <div className="border-t border-slate-800/80 pt-1">
                <Matrix2x2 label="Metric gᵢⱼ" m={sample.metricTensor} digits={3} />
                <div className="mt-1 flex items-center justify-between text-[9.5px]">
                  <span className="text-slate-400">det(g) / Ricci R</span>
                  <span>
                    <span className="text-emerald-300">{fmtNum(sample.detG ?? 1, 3)}</span>
                    <span className="mx-1 text-slate-600">/</span>
                    <span className="text-amber-300">R = {fmtNum(sample.scalarCurvature ?? 0, 3)}</span>
                  </span>
                </div>
              </div>
            )}

            {/* Jacobian J & det(J) */}
            <div className="border-t border-slate-800/80 pt-1">
              <Matrix2x2 label="Jacobian J" m={sample.jacobian} digits={3} />
              <div className="mt-1 flex items-center justify-between text-[9.5px]">
                <span className="text-slate-400">det(J)</span>
                <span className="flex items-center gap-1.5">
                  <span className={`font-semibold ${detColor}`}>
                    {fmtSigned(sample.detJ, 3)}
                  </span>
                  {detStatus && (
                    <span className="rounded bg-slate-900 px-1 py-0.5 text-[8px] text-slate-400">
                      {detStatus}
                    </span>
                  )}
                </span>
              </div>
            </div>

            {/* Mode-specific vector/ray line */}
            {sample.mode === 'catastrophe-sdf' && sample.displacement && sample.localForce && (
              <div className="flex flex-col gap-0.5 border-t border-slate-800/80 pt-1 text-[9px]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Disp Δ(x, y)</span>
                  <span className="text-cyan-200">
                    ({fmtSigned(sample.displacement[0], 3)}, {fmtSigned(sample.displacement[1], 3)})
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Force F(x, y)</span>
                  <span className="text-emerald-300">
                    ({fmtSigned(sample.localForce[0], 2)}, {fmtSigned(sample.localForce[1], 2)})
                  </span>
                </div>
              </div>
            )}

            {sample.matrixEquation && (
              <div className="flex flex-col gap-0.5 border-t border-slate-800/80 pt-1 text-[9px]">
                <div className="flex items-center justify-between gap-1">
                  <span className="flex items-center gap-1 truncate text-slate-300">
                    <span
                      className="h-2 w-2 shrink-0 rounded-sm"
                      style={{ backgroundColor: sample.matrixEquation.color }}
                    />
                    <span className="truncate">{sample.matrixEquation.name}</span>
                  </span>
                  <span className="shrink-0 text-slate-400">
                    r = {fmtNum(sample.matrixEquation.originDistance, 2)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Local (x, y)</span>
                  <span className="text-slate-200">
                    ({fmtSigned(sample.matrixEquation.localCoords[0], 2)},{' '}
                    {fmtSigned(sample.matrixEquation.localCoords[1], 2)})
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span
                    className="text-slate-400"
                    title="De-homogenized field vector [u/w, v/w] after dividing by homogeneous w"
                  >
                    (M·[x,y,1]ᵀ)/w
                  </span>
                  <span className="text-cyan-200">
                    ({fmtSigned(sample.matrixEquation.vector[0], 2)},{' '}
                    {fmtSigned(sample.matrixEquation.vector[1], 2)})
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">
                    det(J_warp){Math.abs(sample.matrixEquation.homogeneousW - 1) > 1e-3 ? ` · w=${fmtNum(sample.matrixEquation.homogeneousW, 2)}` : ''}
                  </span>
                  <span
                    className={
                      sample.matrixEquation.warpDetJ < 0 ? 'text-fuchsia-300' : 'text-emerald-300'
                    }
                  >
                    {fmtSigned(sample.matrixEquation.warpDetJ, 3)}
                  </span>
                </div>
              </div>
            )}

            {sample.mode === 'explorer-3d' && sample.rayDir && (
              <div className="flex items-center justify-between border-t border-slate-800/80 pt-1 text-[9px]">
                <span className="text-slate-400">Ray dir d̂</span>
                <span className="text-fuchsia-200">
                  ({fmtSigned(sample.rayDir[0], 2)}, {fmtSigned(sample.rayDir[1], 2)},{' '}
                  {fmtSigned(sample.rayDir[2], 2)})
                </span>
              </div>
            )}

            <div className="border-t border-slate-800/70 pt-1 text-[8px] text-slate-500">
              {stickyCursor
                ? 'Pinned · Drag ⬡ hexagon or click canvas to move'
                : 'Unpinned · Follows hover · Shift+click to pin ⬡'}
            </div>
          </div>
        )}
      </div>

      {/* Collapsed Debug Row (Explorer mode — merged from old A10 sidebar footer) */}
      {!isCatastrophe && explorerDebugLines && explorerDebugLines.length > 0 && (
        <div className="mt-2 border-t border-slate-800/90 pt-1.5">
          <button
            type="button"
            aria-expanded={debugOpen}
            onClick={() => setDebugOpen((prev) => !prev)}
            className="flex w-full items-center justify-between text-[9px] text-slate-400 transition hover:text-slate-200"
          >
            <span>Debug</span>
            <ChevronDown
              className={`h-3 w-3 transition-transform ${debugOpen ? 'rotate-180' : ''}`}
            />
          </button>
          {debugOpen && (
            <div className="mt-1 flex flex-col gap-0.5 rounded border border-slate-800/80 bg-slate-950/75 px-2 py-1 text-[8.5px] leading-relaxed text-slate-400 tabular-nums">
              {explorerDebugLines.map((line, i) => (
                <div key={i} className="break-words">
                  {line}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
});
