import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { UniverseNode, UniverseSkyMode } from '../../utils/wormholeMultiverse';
import type { ResolvedPaletteTheme } from '../../utils/paletteTheme';
import {
  GridLineOverridesEditor,
  type GridLinePreviewSelection,
  type UniverseGridLinePreview,
} from '../GridLineOverridesEditor';
import { TouchNumberField } from '../ui/TouchNumberField';

export interface UniverseSkyMeta {
  fileLabel: string | null;
  isLoading: boolean;
  error: string | null;
}

const EXPOSURE_PRESETS = [
  { label: '-2', value: -2 },
  { label: '-1', value: -1 },
  { label: '0', value: 0 },
  { label: '+1', value: 1 },
  { label: '+2', value: 2 },
] as const;

const DENSITY_PRESETS = [
  { label: '8×4', c: 8, r: 4 },
  { label: '18×9', c: 18, r: 9 },
  { label: '36×18', c: 36, r: 18 },
  { label: '64×32', c: 64, r: 32 },
] as const;

const YAW_PRESETS = [
  { label: 'Center (0°)', value: 0 },
  { label: 'Left (-90°)', value: -90 },
  { label: 'Right (+90°)', value: 90 },
  { label: 'Back (180°)', value: 180 },
] as const;

const PITCH_PRESETS = [
  { label: 'Level (0°)', value: 0 },
  { label: 'Down (-90°)', value: -90 },
  { label: 'Up (+90°)', value: 90 },
  { label: 'Flip (180°)', value: 180 },
] as const;

export interface SkyPanelProps {
  universe: UniverseNode | null;
  meta: UniverseSkyMeta;
  onUpdateUniverse: (universeId: string, patch: Partial<UniverseNode>) => void;
  onUpload: (universeId: string, file: File) => void;
  onClear: (universeId: string) => void;
  onPreviewGridLine?: (preview: UniverseGridLinePreview | null) => void;
  activeTheme: ResolvedPaletteTheme;
}

export const SkyPanel: React.FC<SkyPanelProps> = ({
  universe,
  meta,
  onUpdateUniverse,
  onUpload,
  onClear,
  onPreviewGridLine,
  activeTheme,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const universeId = universe?.id ?? null;
  const handlePreviewLine = useCallback(
    (selection: GridLinePreviewSelection | null) => {
      if (!onPreviewGridLine) return;
      if (!selection || !universeId) {
        onPreviewGridLine(null);
      } else {
        onPreviewGridLine({ ...selection, universeId });
      }
    },
    [onPreviewGridLine, universeId]
  );

  // Clear any temporary preview if the active universe changes, sky mode switches, or section collapses
  useEffect(() => {
    if (!advancedOpen || universe?.skyMode !== 'grid') {
      onPreviewGridLine?.(null);
    }
    return () => {
      onPreviewGridLine?.(null);
    };
  }, [advancedOpen, universe?.id, universe?.skyMode, onPreviewGridLine]);

  if (!universe) {
    return (
      <div className="rounded border border-dashed border-slate-700/90 bg-slate-950/80 px-3 py-4 text-center text-[11px] text-slate-400">
        No universe available.
      </div>
    );
  }

  const hasLoadedHdr = universe.isHdr && universe.textureLayer >= 0;
  const gridPresets = activeTheme.wormhole.gridPresets;
  const detailText =
    universe.skyMode === 'grid'
      ? `${universe.gridCols}×${universe.gridRows} · Rot ${Math.round(universe.rotationY)}°`
      : hasLoadedHdr
        ? `HDRI · ${universe.exposureEv >= 0 ? '+' : ''}${universe.exposureEv.toFixed(1)} EV`
        : `Rot ${Math.round(universe.rotationY)}°`;

  return (
    <div className="flex flex-col gap-2.5">
      {/* Header summary */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[11px] font-semibold text-slate-100">{universe.name}</span>
          <span className="flex shrink-0 items-center gap-1">
            <span
              className="h-2.5 w-2.5 rounded-full border border-[var(--theme-swatch-border)]"
              style={{ backgroundColor: universe.gridVerticalColor }}
              title={`Longitude: ${universe.gridVerticalColor}`}
            />
            <span
              className="h-2.5 w-2.5 rounded-full border border-[var(--theme-swatch-border)]"
              style={{ backgroundColor: universe.gridHorizontalColor }}
              title={`Latitude: ${universe.gridHorizontalColor}`}
            />
          </span>
          {hasLoadedHdr && (
            <span className="font-mono text-[9px] font-semibold text-amber-300">HDRI</span>
          )}
        </div>
        <span className="shrink-0 font-mono text-[10px] text-slate-400 tabular-nums">
          {detailText}
        </span>
      </div>

      {/* Mode toggle */}
      <div className="grid grid-cols-2 gap-1.5">
        {(['grid', 'texture'] as UniverseSkyMode[]).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => {
              onUpdateUniverse(universe.id, { skyMode: mode });
              if (
                mode === 'texture' &&
                !meta.fileLabel &&
                universe.textureLayer < 0 &&
                !meta.isLoading
              ) {
                fileInputRef.current?.click();
              }
            }}
            className={`min-h-[34px] rounded border px-2 py-1 text-[10.5px] font-semibold transition ${
              universe.skyMode === mode
                ? 'border-fuchsia-400 bg-fuchsia-950/90 text-fuchsia-100'
                : 'border-slate-700 bg-slate-900/90 text-slate-400 hover:border-slate-500 hover:text-slate-100'
            }`}
          >
            {mode === 'grid' ? 'Grid Pattern' : 'Image / HDRI'}
          </button>
        ))}
      </div>

      {/* Upload row */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={meta.isLoading}
          onClick={() => fileInputRef.current?.click()}
          className="min-h-[32px] whitespace-nowrap rounded border border-fuchsia-500/50 bg-fuchsia-950/60 px-2.5 py-1 text-[10px] font-semibold text-fuchsia-100 transition hover:bg-fuchsia-900/70 disabled:opacity-50"
        >
          {meta.isLoading ? 'Loading…' : 'Upload Image / HDRI'}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,.hdr,.exr,.pic,.rgbe"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUpload(universe.id, file);
            e.target.value = '';
          }}
        />
        <span
          className="min-w-0 flex-1 truncate font-mono text-[10px] text-slate-400"
          title={meta.fileLabel ?? undefined}
        >
          {meta.isLoading
            ? 'Decoding sky map…'
            : (meta.fileLabel ??
              (universe.skyMode === 'texture' ? '.hdr, .exr, or image' : 'Procedural lat/long'))}
        </span>
        {(meta.fileLabel || universe.textureLayer >= 0) && !meta.isLoading && (
          <button
            type="button"
            onClick={() => onClear(universe.id)}
            className="rounded px-1.5 py-1 text-[10px] font-medium text-slate-400 transition hover:text-slate-100"
          >
            Clear
          </button>
        )}
      </div>

      {meta.error && (
        <p className="rounded border border-red-500/45 bg-red-950/80 px-2 py-1 text-[10px] text-red-200">
          {meta.error}
        </p>
      )}

      {/* HDRI Exposure */}
      {universe.skyMode === 'texture' && hasLoadedHdr && (
        <TouchNumberField
          label="HDRI Exposure"
          min={-4}
          max={4}
          step={0.1}
          value={universe.exposureEv}
          display={`${universe.exposureEv >= 0 ? '+' : ''}${universe.exposureEv.toFixed(1)} EV`}
          presets={EXPOSURE_PRESETS}
          resetValue={0}
          suffix="EV"
          accent="amber"
          caption="ACES Filmic"
          onChange={(ev) => onUpdateUniverse(universe.id, { exposureEv: ev })}
        />
      )}

      {/* Grid Pattern controls */}
      {universe.skyMode === 'grid' && (
        <div className="flex flex-col gap-2 border-t border-slate-800/90 pt-2">
          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex min-h-[34px] cursor-pointer items-center justify-between rounded border border-slate-800 bg-slate-900/90 px-2 py-1 transition hover:border-slate-600">
              <span className="flex min-w-0 items-center gap-1.5 text-[10px] text-slate-200">
                <span
                  className="h-3.5 w-3.5 shrink-0 rounded border border-[var(--theme-swatch-border)]"
                  style={{ backgroundColor: universe.gridVerticalColor }}
                />
                <span className="truncate">Longitude</span>
              </span>
              <input
                type="color"
                value={universe.gridVerticalColor}
                onChange={(e) =>
                  onUpdateUniverse(universe.id, { gridVerticalColor: e.target.value })
                }
                className="h-0 w-0 opacity-0"
              />
              <span className="ml-1 font-mono text-[9px] uppercase text-slate-400">
                {universe.gridVerticalColor}
              </span>
            </label>

            <label className="flex min-h-[34px] cursor-pointer items-center justify-between rounded border border-slate-800 bg-slate-900/90 px-2 py-1 transition hover:border-slate-600">
              <span className="flex min-w-0 items-center gap-1.5 text-[10px] text-slate-200">
                <span
                  className="h-3.5 w-3.5 shrink-0 rounded border border-[var(--theme-swatch-border)]"
                  style={{ backgroundColor: universe.gridHorizontalColor }}
                />
                <span className="truncate">Latitude</span>
              </span>
              <input
                type="color"
                value={universe.gridHorizontalColor}
                onChange={(e) =>
                  onUpdateUniverse(universe.id, { gridHorizontalColor: e.target.value })
                }
                className="h-0 w-0 opacity-0"
              />
              <span className="ml-1 font-mono text-[9px] uppercase text-slate-400">
                {universe.gridHorizontalColor}
              </span>
            </label>
          </div>

          {/* Theme-derived grid palettes only (no hardcoded fallback) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[9.5px] text-slate-400">Palettes</span>
            {gridPresets.map((pal) => (
              <button
                key={pal.name}
                type="button"
                title={pal.name}
                aria-label={`Apply ${pal.name} grid palette`}
                onClick={() =>
                  onUpdateUniverse(universe.id, {
                    gridVerticalColor: pal.v,
                    gridHorizontalColor: pal.h,
                  })
                }
                className="flex h-5 w-8 overflow-hidden rounded border border-slate-700 transition hover:scale-105 hover:border-slate-400"
              >
                <span className="h-full w-1/2" style={{ backgroundColor: pal.v }} />
                <span className="h-full w-1/2" style={{ backgroundColor: pal.h }} />
              </button>
            ))}
          </div>

          {/* Grid density */}
          <div className="flex flex-col gap-1.5 border-t border-slate-800/80 pt-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold text-slate-300">Grid Density</span>
              <div className="flex items-center gap-1">
                {DENSITY_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() =>
                      onUpdateUniverse(universe.id, { gridCols: p.c, gridRows: p.r })
                    }
                    className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] transition ${
                      universe.gridCols === p.c && universe.gridRows === p.r
                        ? 'border-fuchsia-400 bg-fuchsia-950/90 text-fuchsia-100'
                        : 'border-slate-700/90 bg-slate-900 text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <TouchNumberField
              label="Longitude lines"
              min={4}
              max={72}
              step={2}
              value={universe.gridCols}
              display={String(universe.gridCols)}
              onChange={(v) => onUpdateUniverse(universe.id, { gridCols: Math.round(v) })}
            />
            <TouchNumberField
              label="Latitude lines"
              min={2}
              max={36}
              step={1}
              value={universe.gridRows}
              display={String(universe.gridRows)}
              onChange={(v) => onUpdateUniverse(universe.id, { gridRows: Math.round(v) })}
            />
          </div>
        </div>
      )}

      {/* Sky Rotation */}
      <div className="flex flex-col gap-1.5 border-t border-slate-800/90 pt-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold text-slate-300">Image / Sky Rotation</span>
          <button
            type="button"
            onClick={() => onUpdateUniverse(universe.id, { rotationY: 0, rotationX: 0 })}
            title="Align image center directly with the wormhole (0° yaw, 0° pitch)"
            className="rounded border border-fuchsia-500/45 bg-fuchsia-950/60 px-2 py-0.5 font-mono text-[9.5px] text-fuchsia-200 transition hover:bg-fuchsia-900/70"
          >
            Center on Wormhole
          </button>
        </div>

        <TouchNumberField
          label="Horizontal Yaw (Pan)"
          min={-180}
          max={180}
          step={1}
          nudgeStep={5}
          wrapNudge
          suffix="°"
          value={universe.rotationY}
          display={`${universe.rotationY > 0 ? '+' : ''}${Math.round(universe.rotationY)}°`}
          presets={YAW_PRESETS}
          resetValue={0}
          onChange={(v) => onUpdateUniverse(universe.id, { rotationY: v })}
        />

        <TouchNumberField
          label="Vertical Pitch (Tilt)"
          min={-180}
          max={180}
          step={1}
          nudgeStep={5}
          wrapNudge
          suffix="°"
          value={universe.rotationX}
          display={`${universe.rotationX > 0 ? '+' : ''}${Math.round(universe.rotationX)}°`}
          presets={PITCH_PRESETS}
          resetValue={0}
          onChange={(v) => onUpdateUniverse(universe.id, { rotationX: v })}
        />
      </div>

      {/* Advanced: Reference Lines (GridLineOverridesEditor) */}
      {universe.skyMode === 'grid' && (
        <div className="border-t border-slate-800/90 pt-2">
          <button
            type="button"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((prev) => !prev)}
            className="flex w-full items-center justify-between py-1 text-[10.5px] font-semibold text-slate-300 transition hover:text-slate-100"
          >
            <span>Advanced · Reference Lines</span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                advancedOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
          {advancedOpen && (
            <div className="mt-1.5">
              <GridLineOverridesEditor
                cols={universe.gridCols}
                rows={universe.gridRows}
                lonOverrides={universe.gridLonOverrides}
                latOverrides={universe.gridLatOverrides}
                onChangeLonOverrides={(next) =>
                  onUpdateUniverse(universe.id, { gridLonOverrides: next })
                }
                onChangeLatOverrides={(next) =>
                  onUpdateUniverse(universe.id, { gridLatOverrides: next })
                }
                onPreviewLine={handlePreviewLine}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
