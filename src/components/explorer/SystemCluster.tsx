import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, EyeOff, HelpCircle, Moon, Palette, Sun, Type, X } from 'lucide-react';
import {
  PALETTES as PHOTOGRAPHIC_PALETTES,
  type ResolvedPaletteTheme,
} from '../../utils/paletteTheme';
import type { UniverseNode } from '../../utils/wormholeMultiverse';
import { CornerTicks } from '../ui/Dock';

export type SystemPopoverId = 'mode' | 'palette' | 'font' | 'help';

type TempFontPreset = 'default' | 'ibm-plex';

const TEMP_FONT_STORAGE_KEY = 'wormhole-temp-font-preset';

const TEMP_FONT_OPTIONS: ReadonlyArray<{
  id: TempFontPreset;
  label: string;
  shortLabel: string;
  subtitle: string;
}> = [
  {
    id: 'default',
    label: 'UI Default',
    shortLabel: 'Default',
    subtitle: 'System Sans · System Mono',
  },
  {
    id: 'ibm-plex',
    label: 'IBM Plex',
    shortLabel: 'IBM Plex',
    subtitle: 'IBM Plex Sans · IBM Plex Mono',
  },
];

export interface SystemClusterProps {
  appMode: 'explorer' | 'catastrophe';
  onSwitchAppMode: (mode: 'explorer' | 'catastrophe') => void;
  activeTheme: ResolvedPaletteTheme;
  onSelectPalette: (paletteId: string) => void;
  /** Shared single-popover slot coordinated with the bottom Dock. */
  activePopover: string | null;
  onChangePopover: (next: string | null) => void;
  onHideUi: () => void;
  /** Observer badge data (Explorer mode only). */
  universes?: readonly UniverseNode[];
  activeUniverseIndex?: number;
  onSwapObserverUniverse?: () => void;
  /** Positioning class override (e.g. shifted beside CatastrophePanel in Catastrophe Lab). */
  positionClassName?: string;
}

export const SystemCluster: React.FC<SystemClusterProps> = ({
  appMode,
  onSwitchAppMode,
  activeTheme,
  onSelectPalette,
  activePopover,
  onChangePopover,
  onHideUi,
  universes = [],
  activeUniverseIndex = 0,
  onSwapObserverUniverse,
  positionClassName = 'left-4 top-4',
}) => {
  const isCatastropheMode = appMode === 'catastrophe';
  const modeOpen = activePopover === 'mode';
  const paletteOpen = activePopover === 'palette';
  const fontOpen = activePopover === 'font';
  const helpOpen = activePopover === 'help';

  /* Temporary Font Switcher state */
  const [fontPreset, setFontPreset] = useState<TempFontPreset>(() => {
    try {
      return window.localStorage.getItem(TEMP_FONT_STORAGE_KEY) === 'ibm-plex'
        ? 'ibm-plex'
        : 'default';
    } catch {
      return 'default';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (fontPreset === 'ibm-plex') {
      root.dataset.fontPreset = 'ibm-plex';
    } else {
      delete root.dataset.fontPreset;
    }
    try {
      window.localStorage.setItem(TEMP_FONT_STORAGE_KEY, fontPreset);
    } catch {
      // ignore storage errors in restricted environments
    }
  }, [fontPreset]);

  const activeFontOption =
    TEMP_FONT_OPTIONS.find((opt) => opt.id === fontPreset) ?? TEMP_FONT_OPTIONS[0];

  const activeUniverse = universes[activeUniverseIndex] ?? universes[0];
  const canSwapUniverse = universes.length > 1;

  return (
    <div
      className={`pointer-events-none absolute z-30 flex max-w-[calc(100vw-2rem)] flex-wrap items-start gap-2 ${positionClassName}`}
    >
      {/* Top-Left Observer Badge + Universe Color Chip (Explorer mode) */}
      {!isCatastropheMode && activeUniverse && (
        <button
          type="button"
          disabled={!canSwapUniverse}
          onClick={onSwapObserverUniverse}
          title={
            canSwapUniverse
              ? universes.length > 2
                ? `Observer in ${activeUniverse.name} — tap for next universe`
                : `Observer in ${activeUniverse.name} — tap to swap side`
              : `Observer in ${activeUniverse.name}`
          }
          className="pointer-events-auto relative flex min-h-[40px] max-w-full items-center gap-2.5 rounded-lg border border-slate-700/90 bg-[var(--theme-panel)] px-2.5 py-1.5 text-left shadow-xl transition hover:border-fuchsia-400/75 disabled:cursor-default disabled:hover:border-slate-700/90"
        >
          <CornerTicks />
          <span className="flex min-w-0 items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-sm border border-[var(--theme-swatch-border)]"
              style={{ backgroundColor: activeUniverse.gridVerticalColor }}
            />
            <span className="max-w-[8.5rem] truncate text-xs font-semibold text-slate-100">
              {activeUniverse.name}
            </span>
          </span>

          {/* Color key chip: up to 6 universes + "+N" (replaces C2 legend pill) */}
          <span
            aria-label="Universe color key"
            className="hidden items-center gap-2 border-l border-slate-800 pl-2.5 font-mono text-[10px] sm:flex"
          >
            {universes.slice(0, 6).map((u, idx) => (
              <span
                key={u.id}
                className={`inline-flex items-center gap-1 ${
                  idx === activeUniverseIndex ? 'font-semibold text-slate-100' : 'text-slate-400'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-sm border border-[var(--theme-swatch-border)]"
                  style={{ backgroundColor: u.gridVerticalColor }}
                />
                <span
                  className="h-2 w-2 rounded-sm border border-[var(--theme-swatch-border)]"
                  style={{ backgroundColor: u.gridHorizontalColor }}
                />
                <span>{u.id}</span>
              </span>
            ))}
            {universes.length > 6 && (
              <span className="text-slate-400 tabular-nums">+{universes.length - 6}</span>
            )}
          </span>
        </button>
      )}

      {/* System Cluster: Mode, Palette, Help (Explorer), Hide UI (Explorer) */}
      <div className="pointer-events-auto relative flex items-center gap-1 rounded-lg border border-slate-700/90 bg-[var(--theme-panel)] p-1 shadow-xl">
        <CornerTicks />

        {/* Mode Switcher */}
        <div className="relative">
          <button
            type="button"
            onClick={() => onChangePopover(modeOpen ? null : 'mode')}
            aria-haspopup="menu"
            aria-expanded={modeOpen}
            aria-label="Switch workspace mode"
            title={
              isCatastropheMode
                ? 'Workspace: Catastrophe Lab (click to switch)'
                : 'Workspace: Wormhole Explorer (click to switch)'
            }
            className={`flex h-8 w-8 items-center justify-center rounded border transition ${
              modeOpen
                ? 'border-cyan-400 bg-cyan-950/80 text-cyan-100'
                : isCatastropheMode
                  ? 'border-cyan-500/50 bg-[var(--theme-panel-alt)] text-cyan-200 hover:border-cyan-400'
                  : 'border-slate-800 bg-[var(--theme-panel-alt)] text-slate-300 hover:border-slate-500 hover:text-slate-100'
            }`}
          >
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.25"
              className="h-4 w-4"
              aria-hidden="true"
            >
              <path d="M2.5 11.5L8 14L13.5 11.5M2.5 8L8 10.5L13.5 8M8 2L13.5 4.5L8 7L2.5 4.5L8 2Z" />
            </svg>
          </button>

          {modeOpen && (
            <div
              role="menu"
              aria-label="Workspace Mode"
              className="absolute left-0 top-full mt-2 w-60 rounded-lg border border-slate-700/90 bg-[var(--theme-panel)] p-1.5 text-slate-200 shadow-2xl"
            >
              <div className="border-b border-slate-800 px-2 py-1 font-mono text-[9.5px] font-semibold text-slate-400">
                Workspace Mode
              </div>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={!isCatastropheMode}
                onClick={() => {
                  onChangePopover(null);
                  onSwitchAppMode('explorer');
                }}
                className={`mt-1 flex w-full flex-col gap-0.5 rounded px-2 py-1.5 text-left transition ${
                  !isCatastropheMode
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-medium">
                  <span>Wormhole Explorer</span>
                  <span className="font-mono text-[9px] text-slate-400">
                    {!isCatastropheMode ? 'Active' : '3D'}
                  </span>
                </div>
                <span className="text-[9.5px] text-slate-500">
                  Perspective camera &amp; spherical sky-grid lensing
                </span>
              </button>

              <button
                type="button"
                role="menuitemradio"
                aria-checked={isCatastropheMode}
                onClick={() => {
                  onChangePopover(null);
                  onSwitchAppMode('catastrophe');
                }}
                className={`mt-0.5 flex w-full flex-col gap-0.5 rounded px-2 py-1.5 text-left transition ${
                  isCatastropheMode
                    ? 'bg-cyan-950/80 text-cyan-100'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-medium">
                  <span>Catastrophe Lab</span>
                  <span className="font-mono text-[9px] text-cyan-300">
                    {isCatastropheMode ? 'Active' : '2D'}
                  </span>
                </div>
                <span className="text-[9.5px] text-slate-500">
                  Orthographic manifold folding &amp; bifurcation folds
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Palette Switcher */}
        <div className="relative">
          <button
            type="button"
            onClick={() => onChangePopover(paletteOpen ? null : 'palette')}
            aria-haspopup="menu"
            aria-expanded={paletteOpen}
            aria-label={`Color palette: ${activeTheme.name}`}
            title={`Color Palette: ${activeTheme.name} (${activeTheme.isDark ? 'Dark' : 'Light'})`}
            className={`flex h-8 items-center gap-1.5 rounded border px-2 font-mono text-[10px] transition ${
              paletteOpen
                ? 'border-cyan-400 bg-cyan-950/80 text-cyan-100'
                : 'border-slate-800 bg-[var(--theme-panel-alt)] text-slate-200 hover:border-slate-500'
            }`}
          >
            <Palette className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
            <span className="hidden max-w-[5.5rem] truncate sm:inline">{activeTheme.name}</span>
            <span className="flex h-2.5 w-8 overflow-hidden rounded-sm border border-[var(--theme-swatch-border)]">
              {[0, 2, 5, 7].map((slot) => (
                <span
                  key={slot}
                  className="h-full flex-1"
                  style={{ backgroundColor: activeTheme.swatches[slot] }}
                />
              ))}
            </span>
          </button>

          {paletteOpen && (
            <div
              role="menu"
              aria-label="Color Palette"
              className="absolute left-0 top-full mt-2 flex max-h-[min(28rem,calc(100vh-6rem))] w-72 flex-col overflow-hidden rounded-lg border border-slate-700/90 bg-[var(--theme-panel)] text-slate-200 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-slate-800 bg-[var(--theme-panel-alt)] px-2.5 py-1.5">
                <span className="font-mono text-[10px] font-semibold text-slate-300">
                  Color Palette
                </span>
                <span className="flex items-center gap-1 font-mono text-[9.5px] text-slate-400">
                  {activeTheme.isDark ? (
                    <Moon className="h-2.5 w-2.5 text-cyan-400" />
                  ) : (
                    <Sun className="h-2.5 w-2.5 text-amber-400" />
                  )}
                  <span>{activeTheme.isDark ? 'Dark' : 'Light'}</span>
                </span>
              </div>
              <div className="flex flex-col gap-0.5 overflow-y-auto overscroll-contain p-1">
                {PHOTOGRAPHIC_PALETTES.map((pal) => {
                  const isSelected = pal.id === activeTheme.id;
                  return (
                    <button
                      key={pal.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isSelected}
                      onClick={() => {
                        onSelectPalette(pal.id);
                        onChangePopover(null);
                      }}
                      className={`flex w-full flex-col gap-1 rounded px-2 py-1.5 text-left transition ${
                        isSelected
                          ? 'border border-cyan-500/70 bg-cyan-950/60 text-slate-100'
                          : 'border border-transparent text-slate-300 hover:bg-slate-900 hover:text-slate-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[11px] font-medium">
                          {isSelected ? (
                            <Check className="h-3 w-3 shrink-0 text-cyan-400" />
                          ) : (
                            <span className="h-3 w-3 shrink-0" />
                          )}
                          <span>{pal.name}</span>
                        </span>
                        <span className="flex items-center gap-1 font-mono text-[9px] text-slate-400">
                          {pal.isDark ? (
                            <Moon className="h-2.5 w-2.5 opacity-75" />
                          ) : (
                            <Sun className="h-2.5 w-2.5 text-amber-400" />
                          )}
                          <span>{pal.isDark ? 'Dark' : 'Light'}</span>
                        </span>
                      </div>
                      <div className="flex flex-col overflow-hidden rounded-sm border border-[var(--theme-swatch-border)]">
                        <div className="flex h-2 w-full">
                          {pal.hues.map((hex, i) => (
                            <span
                              key={`fg-${i}`}
                              className="h-full flex-1"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                        <div className="flex h-1 w-full opacity-90">
                          {pal.backgroundHues.map((hex, i) => (
                            <span
                              key={`bg-${i}`}
                              className="h-full flex-1"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Temporary Font Switcher */}
        <div className="relative">
          <button
            type="button"
            onClick={() => onChangePopover(fontOpen ? null : 'font')}
            aria-haspopup="menu"
            aria-expanded={fontOpen}
            aria-label={`UI Font: ${activeFontOption.label}`}
            title={`UI Font (Temporary): ${activeFontOption.label}`}
            className={`flex h-8 items-center gap-1.5 rounded border px-2 font-mono text-[10px] transition ${
              fontOpen
                ? 'border-cyan-400 bg-cyan-950/80 text-cyan-100'
                : 'border-slate-800 bg-[var(--theme-panel-alt)] text-slate-200 hover:border-slate-500'
            }`}
          >
            <Type className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
            <span className="hidden sm:inline">{activeFontOption.shortLabel}</span>
            <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
          </button>

          {fontOpen && (
            <div
              role="menu"
              aria-label="UI Font"
              className="absolute left-0 top-full mt-2 w-56 rounded-lg border border-slate-700/90 bg-[var(--theme-panel)] p-1.5 text-slate-200 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-slate-800 px-2 py-1 font-mono text-[9.5px] font-semibold text-slate-400">
                <span>UI Font</span>
                <span className="text-[9px] font-normal text-slate-500">Temp</span>
              </div>
              <div className="mt-1 flex flex-col gap-0.5">
                {TEMP_FONT_OPTIONS.map((opt) => {
                  const isSelected = opt.id === fontPreset;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isSelected}
                      onClick={() => {
                        setFontPreset(opt.id);
                        onChangePopover(null);
                      }}
                      className={`flex w-full flex-col gap-0.5 rounded px-2 py-1.5 text-left transition ${
                        isSelected
                          ? 'border border-cyan-500/70 bg-cyan-950/60 text-slate-100'
                          : 'border border-transparent text-slate-300 hover:bg-slate-900 hover:text-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-[11px] font-medium">
                        {isSelected ? (
                          <Check className="h-3 w-3 shrink-0 text-cyan-400" />
                        ) : (
                          <span className="h-3 w-3 shrink-0" />
                        )}
                        <span>{opt.label}</span>
                      </span>
                      <span className="pl-[18px] font-mono text-[9.5px] text-slate-400">
                        {opt.subtitle}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Help Cheat Sheet (Explorer mode) */}
        {!isCatastropheMode && (
          <div className="relative">
            <button
              type="button"
              onClick={() => onChangePopover(helpOpen ? null : 'help')}
              aria-expanded={helpOpen}
              aria-label="Keyboard flight and controls help"
              title="Keyboard Flight & Controls"
              className={`flex h-8 w-8 items-center justify-center rounded border transition ${
                helpOpen
                  ? 'border-fuchsia-400 bg-fuchsia-950/90 text-fuchsia-100'
                  : 'border-slate-800 bg-[var(--theme-panel-alt)] text-slate-300 hover:border-slate-500 hover:text-slate-100'
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>

            {helpOpen && (
              <div
                role="dialog"
                aria-label="Keyboard Flight and Controls"
                className="absolute left-0 top-full mt-2 w-72 rounded-lg border border-slate-700/90 bg-[var(--theme-panel)] p-3 text-slate-200 shadow-2xl"
              >
                <div className="mb-2 flex items-center justify-between border-b border-slate-800 pb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-100">
                      Keyboard Flight &amp; Controls
                    </span>
                    <span className="font-mono text-[9.5px] text-fuchsia-300">6-DOF</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangePopover(null)}
                    aria-label="Close help"
                    className="rounded p-0.5 text-slate-400 hover:text-slate-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10.5px] text-slate-300">
                  <div>
                    <span className="font-mono font-semibold text-slate-100">W / S</span> forward / back
                  </div>
                  <div>
                    <span className="font-mono font-semibold text-slate-100">A / D</span> strafe left / right
                  </div>
                  <div>
                    <span className="font-mono font-semibold text-slate-100">Space / C</span> move up / down
                  </div>
                  <div>
                    <span className="font-mono font-semibold text-slate-100">Q / E</span> rotate left / right
                  </div>
                  <div>
                    <span className="font-mono font-semibold text-fuchsia-300">H / Z</span> center level
                  </div>
                  <div>
                    <span className="font-mono font-semibold text-cyan-300">Shift</span> hide / show UI
                  </div>
                </div>

                <div className="mt-2 border-t border-slate-800 pt-1.5 text-[10px] text-slate-400">
                  Also supports <span className="font-mono text-slate-200">R / F</span> (up/down) and{' '}
                  <span className="font-mono text-slate-200">Arrows</span>. Enable Virtual Sticks in Navigate for touch flight.
                </div>
              </div>
            )}
          </div>
        )}

        {/* Hide UI button (Explorer mode — hides dock, popovers, Animate bar, system cluster, badge, sticks & HUD) */}
        {!isCatastropheMode && (
          <button
            type="button"
            onClick={onHideUi}
            aria-label="Hide user interface"
            title="Hide user interface (Press Shift)"
            className="flex h-8 items-center gap-1 rounded border border-slate-800 bg-[var(--theme-panel-alt)] px-2 text-[10px] font-semibold text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
          >
            <EyeOff className="h-3.5 w-3.5 text-slate-400" />
            <span className="hidden sm:inline">Hide</span>
          </button>
        )}
      </div>
    </div>
  );
};
