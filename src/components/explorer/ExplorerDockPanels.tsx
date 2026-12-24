import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Check,
  ChevronDown,
  ClipboardCopy,
  ClipboardPaste,
  Code2,
  Compass,
  Crosshair,
  Download,
  Gamepad2,
  GitBranch,
  Layers,
  MousePointerClick,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scan,
  Send,
  Sigma,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  MULTIVERSE_PRESETS,
  type MouthOverlapWarning,
  type MultiverseGraph,
  type MultiversePresetId,
  type UniverseNode,
  type WormholeEdge,
} from '../../utils/wormholeMultiverse';
import type { ResolvedPaletteTheme } from '../../utils/paletteTheme';
import {
  resolveSkyUniverseId,
  resolveThroatWormholeId,
  type ExplorerSelection,
} from '../../utils/explorerSelection';
import { TouchNumberField } from '../ui/TouchNumberField';
import { MultiversePresetBar } from './MultiversePresetBar';
import { ThroatPanel } from './ThroatPanel';
import { SkyPanel, type UniverseSkyMeta } from './SkyPanel';
import type { UniverseGridLinePreview } from '../GridLineOverridesEditor';
import type { ExplorerParticleAimMode } from '../../utils/wormholeParticles3d';

// ---------------------------------------------------------------------------
// 1. Navigate Panel
// ---------------------------------------------------------------------------

export interface NavigateDockPanelProps {
  activeUniverseName: string;
  universeCount: number;
  wormholeCount: number;
  onEnterThroat: () => void;
  onSwapUniverse: () => void;
  onCenterLevel: () => void;
  onFrameThroat: () => void;
  onResetCamera: () => void;
  virtualSticksEnabled: boolean;
  onToggleVirtualSticks: () => void;
}

export const NavigateDockPanel: React.FC<NavigateDockPanelProps> = ({
  activeUniverseName,
  universeCount,
  wormholeCount,
  onEnterThroat,
  onSwapUniverse,
  onCenterLevel,
  onFrameThroat,
  onResetCamera,
  virtualSticksEnabled,
  onToggleVirtualSticks,
}) => (
  <div className="flex flex-col gap-2.5">
    <div className="flex items-center justify-between gap-2 border-b border-slate-800/90 pb-2">
      <div className="flex min-w-0 flex-col">
        <span className="text-[10px] font-medium text-slate-400">Observer</span>
        <span className="truncate font-mono text-xs font-semibold text-slate-100">
          {activeUniverseName}
        </span>
      </div>
      <div className="flex shrink-0 gap-1.5">
        <button
          type="button"
          onClick={onEnterThroat}
          disabled={wormholeCount === 0}
          className="min-h-[34px] whitespace-nowrap rounded border border-fuchsia-400/60 bg-fuchsia-950/75 px-2.5 py-1 text-[10.5px] font-semibold text-fuchsia-100 transition hover:bg-fuchsia-900/80 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {wormholeCount === 1 ? 'Enter throat' : 'Enter nearest'}
        </button>
        <button
          type="button"
          onClick={onSwapUniverse}
          disabled={universeCount <= 1}
          className="min-h-[34px] whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[10.5px] font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          {universeCount > 2 ? 'Next univ' : 'Swap side'}
        </button>
      </div>
    </div>

    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={onCenterLevel}
        title="Center at exact height and horizontal position directly facing the wormhole (Hotkey: H or Z)"
        className="flex min-h-[38px] items-center justify-center gap-2 rounded border border-fuchsia-400/80 bg-fuchsia-950/80 px-3 py-1.5 text-xs font-semibold text-fuchsia-100 transition hover:border-fuchsia-300 hover:bg-fuchsia-900/80"
      >
        <Crosshair className="h-3.5 w-3.5 text-fuchsia-300" />
        <span>Center Level</span>
        <kbd className="ml-auto rounded border border-fuchsia-500/40 bg-slate-950 px-1.5 py-0.5 font-mono text-[9.5px] text-fuchsia-200">
          H
        </kbd>
      </button>

      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={onFrameThroat}
          className="flex min-h-[36px] items-center justify-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-fuchsia-400/60 hover:text-white"
        >
          <Compass className="h-3.5 w-3.5 text-fuchsia-300" />
          <span>Frame throat</span>
        </button>

        <button
          type="button"
          onClick={onResetCamera}
          title="Return camera to default view without changing wormholes, skies, or keyframes"
          className="flex min-h-[36px] items-center justify-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white"
        >
          <RotateCcw className="h-3.5 w-3.5 text-slate-300" />
          <span>Reset camera</span>
        </button>
      </div>
    </div>

    <div className="border-t border-slate-800/90 pt-2">
      <button
        type="button"
        aria-pressed={virtualSticksEnabled}
        onClick={onToggleVirtualSticks}
        className={`flex min-h-[38px] w-full items-center justify-between rounded border px-2.5 py-1.5 text-[11px] font-semibold transition ${
          virtualSticksEnabled
            ? 'border-cyan-400/80 bg-cyan-950/75 text-cyan-100'
            : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-white'
        }`}
      >
        <span className="flex items-center gap-2">
          <Gamepad2 className="h-3.5 w-3.5" />
          <span>Virtual Touch Sticks</span>
        </span>
        <span className="font-mono text-[10px]">
          {virtualSticksEnabled ? 'On' : 'Off'}
        </span>
      </button>
    </div>
  </div>
);

// ---------------------------------------------------------------------------
// 2. Throat Dock Panel
// ---------------------------------------------------------------------------

export interface ThroatDockPanelProps {
  graph: MultiverseGraph;
  selection: ExplorerSelection;
  onSelect: (next: ExplorerSelection) => void;
  onUpdateWormhole: (wormholeId: string, updater: (wh: WormholeEdge) => WormholeEdge) => void;
}

export const ThroatDockPanel: React.FC<ThroatDockPanelProps> = ({
  graph,
  selection,
  onSelect,
  onUpdateWormhole,
}) => {
  const resolvedId = resolveThroatWormholeId(selection, graph);
  const wormhole = resolvedId
    ? graph.wormholes.find((w) => w.id === resolvedId) ?? null
    : null;

  return (
    <div className="flex flex-col gap-2.5">
      {graph.wormholes.length > 1 && (
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-medium text-slate-400">Wormhole</span>
          <select
            aria-label="Select wormhole"
            value={wormhole?.id ?? ''}
            onChange={(e) => {
              const id = e.target.value;
              if (id) onSelect({ type: 'wormhole', id, end: 'A' });
            }}
            className="h-9 rounded border border-slate-700 bg-slate-900 px-2 text-xs font-semibold text-slate-100 outline-none focus:border-fuchsia-400"
          >
            {!wormhole && <option value="">Choose a wormhole…</option>}
            {graph.wormholes.map((wh) => (
              <option key={wh.id} value={wh.id}>
                {wh.name} ({wh.mouthA.universeId} ↔ {wh.mouthB.universeId})
              </option>
            ))}
          </select>
        </label>
      )}

      <ThroatPanel
        wormhole={wormhole}
        onUpdateWormhole={onUpdateWormhole}
        showPlacement
      />
    </div>
  );
};

// ---------------------------------------------------------------------------
// 3. Sky Dock Panel
// ---------------------------------------------------------------------------

export interface SkyDockPanelProps {
  graph: MultiverseGraph;
  activeUniverseIndex: number;
  selection: ExplorerSelection;
  onSelect: (next: ExplorerSelection) => void;
  skyMetaById: Record<string, UniverseSkyMeta>;
  onUpdateUniverse: (universeId: string, patch: Partial<UniverseNode>) => void;
  onUploadUniverseSky: (universeId: string, file: File) => void;
  onClearUniverseSky: (universeId: string) => void;
  onPreviewGridLine?: (preview: UniverseGridLinePreview | null) => void;
  activeTheme: ResolvedPaletteTheme;
}

export const SkyDockPanel: React.FC<SkyDockPanelProps> = ({
  graph,
  activeUniverseIndex,
  selection,
  onSelect,
  skyMetaById,
  onUpdateUniverse,
  onUploadUniverseSky,
  onClearUniverseSky,
  onPreviewGridLine,
  activeTheme,
}) => {
  const resolvedUniverseId = resolveSkyUniverseId(selection, graph, activeUniverseIndex);
  const universe = resolvedUniverseId
    ? graph.universes.find((u) => u.id === resolvedUniverseId) ?? null
    : null;
  const meta: UniverseSkyMeta = universe
    ? skyMetaById[universe.id] ?? { fileLabel: null, isLoading: false, error: null }
    : { fileLabel: null, isLoading: false, error: null };

  return (
    <div className="flex flex-col gap-2.5">
      {graph.universes.length > 1 && (
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-medium text-slate-400">Universe</span>
          <select
            aria-label="Select universe sky"
            value={universe?.id ?? ''}
            onChange={(e) => {
              const id = e.target.value;
              if (id) onSelect({ type: 'universe', id });
            }}
            className="h-9 rounded border border-slate-700 bg-slate-900 px-2 text-xs font-semibold text-slate-100 outline-none focus:border-fuchsia-400"
          >
            {graph.universes.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.id})
              </option>
            ))}
          </select>
        </label>
      )}

      <SkyPanel
        universe={universe}
        meta={meta}
        onUpdateUniverse={onUpdateUniverse}
        onUpload={onUploadUniverseSky}
        onClear={onClearUniverseSky}
        onPreviewGridLine={onPreviewGridLine}
        activeTheme={activeTheme}
      />
    </div>
  );
};

// ---------------------------------------------------------------------------
// 4. Multiverse Dock Panel
// ---------------------------------------------------------------------------

export interface MultiverseDockPanelProps {
  graph: MultiverseGraph;
  activePreset: MultiversePresetId | 'custom';
  onSelectPreset: (preset: MultiversePresetId) => void;
  onAddUniverse: () => void;
  onAddWormhole: () => void;
  showOverlay3d: boolean;
  onToggleOverlay3d: () => void;
  showSelfMarker: boolean;
  onToggleSelfMarker: () => void;
  overlaps: readonly MouthOverlapWarning[];
  onFixFirstOverlap: () => void;
  architectOpen: boolean;
  onToggleArchitect: () => void;
  onDownloadSceneJson: () => void;
  onUploadSceneJson: (file: File) => Promise<void>;
  onCopySceneJson: () => Promise<void>;
  onPasteSceneJson: () => Promise<void>;
  onOpenJsonEditor: () => void;
  onOpenVectorExport: () => void;
  jsonSaved: boolean;
}

export const MultiverseDockPanel: React.FC<MultiverseDockPanelProps> = ({
  graph,
  activePreset,
  onSelectPreset,
  onAddUniverse,
  onAddWormhole,
  showOverlay3d,
  onToggleOverlay3d,
  showSelfMarker,
  onToggleSelfMarker,
  overlaps,
  onFixFirstOverlap,
  architectOpen,
  onToggleArchitect,
  onDownloadSceneJson,
  onUploadSceneJson,
  onCopySceneJson,
  onPasteSceneJson,
  onOpenJsonEditor,
  onOpenVectorExport,
  jsonSaved,
}) => {
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const [jsonStatus, setJsonStatus] = useState<'loaded' | 'copied' | 'pasted' | null>(null);
  const [jsonUploadError, setJsonUploadError] = useState<string | null>(null);

  useEffect(() => {
    if (!jsonStatus) return;
    const timer = window.setTimeout(() => setJsonStatus(null), 1800);
    return () => window.clearTimeout(timer);
  }, [jsonStatus]);

  const handleJsonFileChange = async (file: File) => {
    setJsonUploadError(null);
    try {
      await onUploadSceneJson(file);
      setJsonStatus('loaded');
    } catch (err) {
      setJsonUploadError(
        err instanceof Error ? err.message : 'Failed to load scene JSON file.'
      );
    }
  };

  const handleCopyClick = async () => {
    setJsonUploadError(null);
    try {
      await onCopySceneJson();
      setJsonStatus('copied');
    } catch (err) {
      setJsonUploadError(
        err instanceof Error ? err.message : 'Failed to copy JSON to clipboard.'
      );
    }
  };

  const handlePasteClick = async () => {
    setJsonUploadError(null);
    try {
      await onPasteSceneJson();
      setJsonStatus('pasted');
    } catch (err) {
      setJsonUploadError(
        err instanceof Error ? err.message : 'Failed to paste JSON from clipboard.'
      );
    }
  };

  const presetStatus =
    activePreset === 'custom'
      ? 'Custom'
      : MULTIVERSE_PRESETS.find((p) => p.id === activePreset)?.badge ?? 'Preset';

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between text-[10.5px]">
        <span className="font-semibold text-slate-300">Topology Presets</span>
        <span className="font-mono text-[10px] text-fuchsia-300 tabular-nums">{presetStatus}</span>
      </div>

      <MultiversePresetBar
        variant="grid"
        showBadges
        activePreset={activePreset}
        onSelectPreset={onSelectPreset}
      />

      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={onAddUniverse}
          className="flex min-h-[34px] items-center justify-center gap-1 rounded border border-emerald-500/50 bg-emerald-950/60 px-2 py-1 text-[10.5px] font-semibold text-emerald-100 transition hover:bg-emerald-900/70"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Universe</span>
        </button>
        <button
          type="button"
          disabled={graph.universes.length === 0}
          onClick={onAddWormhole}
          className="flex min-h-[34px] items-center justify-center gap-1 rounded border border-fuchsia-500/50 bg-fuchsia-950/60 px-2 py-1 text-[10.5px] font-semibold text-fuchsia-100 transition hover:bg-fuchsia-900/70 disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Wormhole</span>
        </button>
      </div>

      {/* 3D Guides & Observer Self-Reflection toggles */}
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          aria-pressed={showOverlay3d}
          onClick={onToggleOverlay3d}
          title="Toggle translucent 3D wireframe placement cages in the viewport (tap a cage to select its mouth)"
          className={`flex min-h-[36px] items-center justify-between rounded border px-2.5 py-1.5 text-[11px] font-semibold transition ${
            showOverlay3d
              ? 'border-sky-400 bg-sky-950/85 text-sky-100'
              : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-white'
          }`}
        >
          <span className="flex items-center gap-2">
            <Box className="h-3.5 w-3.5" />
            <span>3D Guides</span>
          </span>
          <span className="font-mono text-[10px] tabular-nums">{showOverlay3d ? 'On' : 'Off'}</span>
        </button>

        <button
          type="button"
          aria-pressed={showSelfMarker}
          onClick={onToggleSelfMarker}
          title="Show a 3D square marker with forward indicator at your camera pose when seen through wormhole loops"
          className={`flex min-h-[36px] items-center justify-between rounded border px-2.5 py-1.5 text-[11px] font-semibold transition ${
            showSelfMarker
              ? 'border-cyan-400/80 bg-cyan-950/80 text-cyan-100'
              : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-white'
          }`}
        >
          <span className="flex items-center gap-2">
            <Scan className="h-3.5 w-3.5" />
            <span>Self Reflection</span>
          </span>
          <span className="font-mono text-[10px] tabular-nums">{showSelfMarker ? 'On' : 'Off'}</span>
        </button>
      </div>

      {overlaps.length > 0 && (
        <button
          type="button"
          onClick={onFixFirstOverlap}
          className="flex min-h-[36px] items-center gap-2 rounded border border-rose-500/60 bg-rose-950/85 px-2.5 py-1.5 text-left text-[10.5px] font-medium text-rose-100 transition hover:bg-rose-900/80"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-300" />
          <span className="truncate">
            {overlaps.length} mouth overlap{overlaps.length > 1 ? 's' : ''} — click to fix
          </span>
        </button>
      )}

      <div className="flex flex-col gap-1.5 border-t border-slate-800/90 pt-2">
        <button
          type="button"
          onClick={onToggleArchitect}
          className={`flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded border px-3 py-1.5 text-xs font-semibold transition ${
            architectOpen
              ? 'border-fuchsia-300 bg-fuchsia-900/90 text-fuchsia-50'
              : 'border-fuchsia-400/70 bg-fuchsia-950/80 text-fuchsia-100 hover:border-fuchsia-300 hover:bg-fuchsia-900/80'
          }`}
        >
          <GitBranch className="h-3.5 w-3.5 text-fuchsia-300" />
          <span>{architectOpen ? 'Hide Architect' : 'Open Architect'}</span>
        </button>

        <div className="mt-0.5 flex items-center justify-between text-[10px]">
          <span className="font-semibold uppercase tracking-wider text-slate-400">Scene JSON</span>
          <button
            type="button"
            onClick={() => {
              setJsonUploadError(null);
              onOpenJsonEditor();
            }}
            className="flex items-center gap-1 rounded border border-fuchsia-500/45 bg-fuchsia-950/60 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-100 transition hover:border-fuchsia-300 hover:bg-fuchsia-900/70"
            title="Edit scene JSON inline (Tree & Code views)"
          >
            <Code2 className="h-3 w-3 text-fuchsia-300" />
            <span>Edit JSON</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            title="Upload a Wormhole Explorer or Multiverse scene JSON file"
            className={`flex min-h-[34px] items-center justify-center gap-1.5 rounded border px-2 py-1 text-[10.5px] font-semibold transition ${
              jsonStatus === 'loaded'
                ? 'border-emerald-400 bg-emerald-950/80 text-emerald-100'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-fuchsia-400/70 hover:text-white'
            }`}
          >
            {jsonStatus === 'loaded' ? (
              <Check className="h-3.5 w-3.5 text-emerald-300" />
            ) : (
              <Upload className="h-3.5 w-3.5 text-fuchsia-300" />
            )}
            <span>{jsonStatus === 'loaded' ? 'Loaded' : 'Upload'}</span>
          </button>
          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleJsonFileChange(file);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={() => {
              setJsonUploadError(null);
              onDownloadSceneJson();
            }}
            title="Download complete Wormhole Explorer scene definition as JSON"
            className={`flex min-h-[34px] items-center justify-center gap-1.5 rounded border px-2 py-1 text-[10.5px] font-semibold transition ${
              jsonSaved
                ? 'border-emerald-400 bg-emerald-950/80 text-emerald-100'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-fuchsia-400/70 hover:text-white'
            }`}
          >
            {jsonSaved ? (
              <Check className="h-3.5 w-3.5 text-emerald-300" />
            ) : (
              <Download className="h-3.5 w-3.5 text-fuchsia-300" />
            )}
            <span>{jsonSaved ? 'Saved' : 'Download'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handlePasteClick()}
            title="Import scene JSON directly from clipboard"
            className={`flex min-h-[34px] items-center justify-center gap-1.5 rounded border px-2 py-1 text-[10.5px] font-semibold transition ${
              jsonStatus === 'pasted'
                ? 'border-emerald-400 bg-emerald-950/80 text-emerald-100'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-fuchsia-400/70 hover:text-white'
            }`}
          >
            {jsonStatus === 'pasted' ? (
              <Check className="h-3.5 w-3.5 text-emerald-300" />
            ) : (
              <ClipboardPaste className="h-3.5 w-3.5 text-fuchsia-300" />
            )}
            <span>{jsonStatus === 'pasted' ? 'Pasted' : 'Paste'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyClick()}
            title="Copy complete Wormhole Explorer scene JSON to clipboard"
            className={`flex min-h-[34px] items-center justify-center gap-1.5 rounded border px-2 py-1 text-[10.5px] font-semibold transition ${
              jsonStatus === 'copied'
                ? 'border-emerald-400 bg-emerald-950/80 text-emerald-100'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-fuchsia-400/70 hover:text-white'
            }`}
          >
            {jsonStatus === 'copied' ? (
              <Check className="h-3.5 w-3.5 text-emerald-300" />
            ) : (
              <ClipboardCopy className="h-3.5 w-3.5 text-fuchsia-300" />
            )}
            <span>{jsonStatus === 'copied' ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setJsonUploadError(null);
            onOpenVectorExport();
          }}
          title="Export current view as editable raw vector SVG layers (curved sky grid, throat rims, 3D cages)"
          className="mt-0.5 flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded border border-fuchsia-500/50 bg-fuchsia-950/60 px-2.5 py-1.5 text-[11px] font-semibold text-fuchsia-100 transition hover:border-fuchsia-300 hover:bg-fuchsia-900/75"
        >
          <Layers className="h-3.5 w-3.5 text-fuchsia-300" />
          <span>Export Vector Layers (SVG)</span>
        </button>

        {jsonUploadError && (
          <div className="flex items-start justify-between gap-2 rounded border border-rose-500/50 bg-rose-950/75 px-2.5 py-1.5 text-[10.5px] text-rose-100">
            <span className="leading-snug">{jsonUploadError}</span>
            <button
              type="button"
              onClick={() => setJsonUploadError(null)}
              aria-label="Dismiss upload error"
              className="shrink-0 text-rose-300 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 5. Render Dock Panel
// ---------------------------------------------------------------------------

const GRAVITY_PRESETS = [
  { label: '0', value: 0 },
  { label: '0.5', value: 0.5 },
  { label: '1.2', value: 1.2 },
] as const;

const STEPS_PRESETS = [
  { label: '40', value: 40 },
  { label: '80', value: 80 },
  { label: '140', value: 140 },
] as const;

const BOUNCES_PRESETS = [
  { label: '2', value: 2 },
  { label: '6', value: 6 },
  { label: '12', value: 12 },
] as const;

export interface RenderDockPanelProps {
  diagnosticMode: 0 | 1 | 2;
  onChangeDiagnosticMode: (mode: 0 | 1 | 2) => void;
  mathHudOpen: boolean;
  onToggleMathHud: () => void;
  wormholeCount: number;
  avgGravity: number;
  onChangeAllGravity: (value: number) => void;
  maxSteps: number;
  onChangeMaxSteps: (value: number) => void;
  maxCrossings: number;
  onChangeMaxCrossings: (value: number) => void;
  quality: number;
  minQuality: number;
  onChangeQuality: (value: number) => void;
  onResetAll: () => void;
}

export const RenderDockPanel: React.FC<RenderDockPanelProps> = ({
  diagnosticMode,
  onChangeDiagnosticMode,
  mathHudOpen,
  onToggleMathHud,
  wormholeCount,
  avgGravity,
  onChangeAllGravity,
  maxSteps,
  onChangeMaxSteps,
  maxCrossings,
  onChangeMaxCrossings,
  quality,
  minQuality,
  onChangeQuality,
  onResetAll,
}) => {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  return (
    <div className="flex flex-col gap-2.5">
      {/* Top: Render Mode + Math HUD toggle */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-semibold text-slate-200">Render Mode</span>
        <button
          type="button"
          aria-pressed={mathHudOpen}
          onClick={onToggleMathHud}
          title="Toggle Live Math Telemetry HUD (3D ray Jacobian & governing equations)"
          className={`flex min-h-[30px] items-center gap-1.5 rounded border px-2 py-1 text-[10.5px] font-semibold transition ${
            mathHudOpen
              ? 'border-cyan-400/80 bg-cyan-950/80 text-cyan-100'
              : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-white'
          }`}
        >
          <Sigma className="h-3 w-3" />
          <span>Math HUD</span>
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {(
          [
            { mode: 0 as const, label: 'Normal', title: 'Standard sky grid / HDRI render' },
            {
              mode: 1 as const,
              label: 'Diagnostic',
              title: 'Topological phase regions with caustic fold contours (|det J| → 0)',
            },
            {
              mode: 2 as const,
              label: 'Raw Data',
              title: 'Raw RGBA output: R=u, G=v, B=topology, A=foldMetric',
            },
          ] as const
        ).map((item) => (
          <button
            key={item.mode}
            type="button"
            title={item.title}
            onClick={() => onChangeDiagnosticMode(item.mode)}
            className={`min-h-[34px] rounded border px-2 py-1 text-[10.5px] font-semibold transition ${
              diagnosticMode === item.mode
                ? item.mode === 0
                  ? 'border-fuchsia-400 bg-fuchsia-950/90 text-fuchsia-100'
                  : 'border-amber-400 bg-amber-950/85 text-amber-100'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500 hover:text-slate-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {diagnosticMode === 1 && (
        <p className="font-mono text-[9.5px] leading-snug text-slate-400">
          Flat tints = (universe, crossings) · Gold/white = caustic folds (det J = 0)
        </p>
      )}
      {diagnosticMode === 2 && (
        <p className="font-mono text-[9.5px] leading-snug text-slate-400">
          R: u · G: v · B: uIdx + xings/max (-1 cap) · A: foldMetric
        </p>
      )}

      {/* Advanced: Raymarcher, Gravity, Render Scale, Reset All */}
      <div className="border-t border-slate-800/90 pt-2">
        <button
          type="button"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((prev) => !prev)}
          className="flex w-full items-center justify-between py-1 text-[10.5px] font-semibold text-slate-300 transition hover:text-slate-100"
        >
          <span>Advanced · Raymarcher &amp; Reset</span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
              advancedOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {advancedOpen && (
          <div className="mt-2 flex flex-col gap-2">
            {wormholeCount > 0 && (
              <TouchNumberField
                label={wormholeCount === 1 ? 'Gravity strength' : 'All wormholes gravity'}
                min={0}
                max={2}
                step={0.01}
                value={avgGravity}
                display={avgGravity.toFixed(2)}
                presets={GRAVITY_PRESETS}
                onChange={onChangeAllGravity}
              />
            )}

            <TouchNumberField
              label="Max steps"
              min={20}
              max={150}
              step={1}
              value={maxSteps}
              display={String(Math.round(maxSteps))}
              presets={STEPS_PRESETS}
              onChange={(v) => onChangeMaxSteps(Math.round(v))}
            />

            <TouchNumberField
              label="Max portal bounces"
              min={1}
              max={16}
              step={1}
              value={maxCrossings}
              display={String(Math.round(maxCrossings))}
              presets={BOUNCES_PRESETS}
              onChange={(v) => onChangeMaxCrossings(Math.round(v))}
            />

            <TouchNumberField
              label="Render scale"
              min={minQuality}
              max={1}
              step={0.05}
              value={quality}
              display={`${Math.round(quality * 100)}%`}
              onChange={onChangeQuality}
            />
            <p className="text-[9.5px] leading-snug text-slate-500">
              Auto-drops to 35% below ~3 fps. Pixel ratio is capped at 1.5 and tapers at low scale.
            </p>

            {/* Reset All with confirmation dialog */}
            <div className="border-t border-slate-800/90 pt-2">
              {!confirmResetOpen ? (
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(true)}
                  className="flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded border border-rose-500/45 bg-rose-950/40 px-3 py-1.5 text-[11px] font-semibold text-rose-200 transition hover:border-rose-400 hover:bg-rose-950/80"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset all…</span>
                </button>
              ) : (
                <div
                  role="alertdialog"
                  aria-label="Confirm Reset All"
                  className="flex flex-col gap-2 rounded border border-rose-500/60 bg-rose-950/75 p-2.5"
                >
                  <p className="text-[10.5px] leading-snug text-rose-100">
                    Reset all restores the Classic preset, clears keyframes and skies, and restores
                    steps, bounces, and render scale.
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setConfirmResetOpen(false)}
                      className="min-h-[32px] rounded border border-slate-600 bg-slate-900 px-2 py-1 text-[10.5px] font-semibold text-slate-200 transition hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmResetOpen(false);
                        onResetAll();
                      }}
                      className="min-h-[32px] rounded border border-rose-400 bg-rose-700 px-2 py-1 text-[10.5px] font-semibold text-white transition hover:bg-rose-600"
                    >
                      Confirm Reset
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 7. Particles Dock Panel (3D Rolling Wormhole Balls)
// ---------------------------------------------------------------------------

const THROW_SPEED_PRESETS = [
  { label: '1.5', value: 1.5 },
  { label: '3.6', value: 3.6 },
  { label: '6.5', value: 6.5 },
  { label: '10', value: 10 },
];

const BALL_RADIUS_PRESETS = [
  { label: '0.10', value: 0.1 },
  { label: '0.16', value: 0.16 },
  { label: '0.24', value: 0.24 },
];

const SIM_SPEED_PRESETS = [
  { label: '0.5×', value: 0.5 },
  { label: '1.0×', value: 1.0 },
  { label: '2.0×', value: 2.0 },
];

const DAMPING_PRESETS = [
  { label: '0', value: 0 },
  { label: '0.15', value: 0.15 },
  { label: '0.5', value: 0.5 },
];

export interface ParticlesDockPanelProps {
  particleCount: number;
  maxParticles: number;
  wormholeCount: number;
  running: boolean;
  onToggleRunning: () => void;
  showTrails: boolean;
  onToggleTrails: () => void;
  placeOnClick: boolean;
  onTogglePlaceOnClick: () => void;
  aimMode: ExplorerParticleAimMode;
  onChangeAimMode: (mode: ExplorerParticleAimMode) => void;
  throwSpeed: number;
  onChangeThrowSpeed: (speed: number) => void;
  ballRadius: number;
  onChangeBallRadius: (radius: number) => void;
  simSpeed: number;
  onChangeSimSpeed: (speed: number) => void;
  damping: number;
  onChangeDamping: (damping: number) => void;
  onThrowSingle: () => void;
  onThrowVolley: () => void;
  onClearAll: () => void;
}

export const ParticlesDockPanel: React.FC<ParticlesDockPanelProps> = ({
  particleCount,
  maxParticles,
  wormholeCount,
  running,
  onToggleRunning,
  showTrails,
  onToggleTrails,
  placeOnClick,
  onTogglePlaceOnClick,
  aimMode,
  onChangeAimMode,
  throwSpeed,
  onChangeThrowSpeed,
  ballRadius,
  onChangeBallRadius,
  simSpeed,
  onChangeSimSpeed,
  damping,
  onChangeDamping,
  onThrowSingle,
  onThrowVolley,
  onClearAll,
}) => (
  <div className="flex flex-col gap-2.5">
    {/* Primary Throw Actions */}
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-[1fr_auto] gap-1.5">
        <button
          type="button"
          onClick={onThrowSingle}
          title="Spawn a rolling 3D ball nearby and throw it toward the nearest wormhole (Hotkey: B)"
          className="flex min-h-[38px] items-center justify-center gap-2 rounded border border-fuchsia-400/80 bg-fuchsia-950/80 px-3 py-1.5 text-xs font-semibold text-fuchsia-100 transition hover:border-fuchsia-300 hover:bg-fuchsia-900/80"
        >
          <Send className="h-3.5 w-3.5 text-fuchsia-300" />
          <span>{wormholeCount > 0 ? 'Throw at Wormhole' : 'Throw Ball'}</span>
          <kbd className="ml-auto rounded border border-fuchsia-500/40 bg-slate-950 px-1.5 py-0.5 font-mono text-[9.5px] text-fuchsia-200">
            B
          </kbd>
        </button>

        <button
          type="button"
          onClick={onThrowVolley}
          title="Launch a ring of 8 rolling balls toward the nearest wormhole"
          className="flex min-h-[38px] items-center justify-center rounded border border-cyan-400/70 bg-cyan-950/75 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-100 transition hover:border-cyan-300 hover:bg-cyan-900/80 whitespace-nowrap"
        >
          Ring (8)
        </button>
      </div>

      {/* Click-in-3D-Space Placement Toggle */}
      <button
        type="button"
        aria-pressed={placeOnClick}
        onClick={onTogglePlaceOnClick}
        title="Click anywhere in the 3D viewport to place a rolling ball nearby and cast it (drag to orbit still works)"
        className={`flex min-h-[36px] w-full items-center justify-between rounded border px-2.5 py-1.5 text-[11px] font-semibold transition ${
          placeOnClick
            ? 'border-cyan-400/85 bg-cyan-950/80 text-cyan-100'
            : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-white'
        }`}
      >
        <span className="flex items-center gap-2">
          <MousePointerClick className="h-3.5 w-3.5" />
          <span>Click Viewport to Throw</span>
        </span>
        <span className="font-mono text-[10px]">{placeOnClick ? 'On' : 'Off'}</span>
      </button>

      {placeOnClick && (
        <p className="text-[10px] leading-snug text-cyan-200/80">
          Tap the 3D view to place and cast a ball near you. Dragging still orbits normally.
        </p>
      )}
    </div>

    {/* Launch Direction Mode */}
    <div className="flex flex-col gap-1 border-t border-slate-800/90 pt-2">
      <span className="text-[10px] font-medium text-slate-400">Launch Target</span>
      <div className="grid grid-cols-3 gap-1">
        {(
          [
            {
              id: 'nearest-mouth' as const,
              label: 'Wormhole',
              title: 'Aim directly at the center of the nearest wormhole mouth',
            },
            {
              id: 'ray' as const,
              label: 'View Ray',
              title: 'Throw straight along camera or clicked viewport direction',
            },
            {
              id: 'drop' as const,
              label: 'Drop',
              title: 'Place stationary near you and let local gravity pull it in',
            },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={aimMode === item.id}
            title={item.title}
            onClick={() => onChangeAimMode(item.id)}
            className={`min-h-[32px] rounded border px-1.5 py-1 text-[10.5px] font-semibold transition whitespace-nowrap ${
              aimMode === item.id
                ? 'border-fuchsia-400/85 bg-fuchsia-950/85 text-fuchsia-100'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500 hover:text-slate-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>

    {/* Playback, Trails, Clear */}
    <div className="grid grid-cols-3 gap-1.5 border-t border-slate-800/90 pt-2">
      <button
        type="button"
        aria-pressed={running}
        onClick={onToggleRunning}
        className={`flex min-h-[34px] items-center justify-center gap-1.5 rounded border px-2 py-1 text-[11px] font-semibold transition ${
          running
            ? 'border-emerald-400/70 bg-emerald-950/70 text-emerald-100'
            : 'border-amber-400/70 bg-amber-950/70 text-amber-100'
        }`}
      >
        {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        <span>{running ? 'Pause' : 'Resume'}</span>
      </button>

      <button
        type="button"
        aria-pressed={showTrails}
        onClick={onToggleTrails}
        className={`flex min-h-[34px] items-center justify-center rounded border px-2 py-1 text-[11px] font-semibold transition ${
          showTrails
            ? 'border-cyan-400/75 bg-cyan-950/75 text-cyan-100'
            : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-white'
        }`}
      >
        <span>Trails {showTrails ? 'On' : 'Off'}</span>
      </button>

      <button
        type="button"
        disabled={particleCount === 0}
        onClick={onClearAll}
        className="flex min-h-[34px] items-center justify-center gap-1 rounded border border-rose-500/45 bg-rose-950/40 px-2 py-1 text-[11px] font-semibold text-rose-200 transition hover:border-rose-400 hover:bg-rose-950/75 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Trash2 className="h-3.5 w-3.5" />
        <span>Clear</span>
      </button>
    </div>

    {/* Physics Sliders */}
    <div className="flex flex-col gap-2 border-t border-slate-800/90 pt-2">
      <TouchNumberField
        label="Throw speed"
        min={0.5}
        max={12}
        step={0.1}
        value={throwSpeed}
        display={throwSpeed.toFixed(1)}
        presets={THROW_SPEED_PRESETS}
        onChange={onChangeThrowSpeed}
      />

      <TouchNumberField
        label="Ball size"
        min={0.06}
        max={0.35}
        step={0.01}
        value={ballRadius}
        display={ballRadius.toFixed(2)}
        presets={BALL_RADIUS_PRESETS}
        onChange={onChangeBallRadius}
      />

      <TouchNumberField
        label="Sim speed"
        min={0.1}
        max={3}
        step={0.05}
        value={simSpeed}
        display={`${simSpeed.toFixed(2)}×`}
        presets={SIM_SPEED_PRESETS}
        onChange={onChangeSimSpeed}
      />

      <TouchNumberField
        label="Damping"
        min={0}
        max={1.2}
        step={0.05}
        value={damping}
        display={damping.toFixed(2)}
        presets={DAMPING_PRESETS}
        onChange={onChangeDamping}
      />
    </div>

    <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono tabular-nums">
      <span>Rolling 3D spheres · throat-traversable</span>
      <span>
        {particleCount} / {maxParticles}
      </span>
    </div>
  </div>
);

