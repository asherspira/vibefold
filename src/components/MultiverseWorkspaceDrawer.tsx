import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ClipboardCopy,
  ClipboardPaste,
  Code2,
  Compass,
  Download,
  GitBranch,
  Link2,
  Maximize2,
  Minimize2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  createDefaultUniverseNode,
  createDefaultWormholeEdge,
  eulerDegFromQuaternion,
  parseMultiverseGraphJson,
  quaternionFromEulerDeg,
  serializeMultiverseGraph,
  type MouthOverlapWarning,
  type MultiverseGraph,
  type MultiversePresetId,
  type SerializedCameraKeyframe,
  type UniverseNode,
  type WormholeEdge,
  type WormholeMouthPlacement,
} from '../utils/wormholeMultiverse';
import { WORMHOLE_SHAPES } from '../utils/wormholeSdf';
import type { ResolvedPaletteTheme } from '../utils/paletteTheme';
import {
  type ExplorerSelection,
  type WorkspaceSelection,
} from '../utils/explorerSelection';
import {
  copyJsonToClipboard,
  readJsonFromClipboard,
} from '../utils/sceneExportJson';
import { MultiversePresetBar } from './explorer/MultiversePresetBar';
import { SkyPanel, type UniverseSkyMeta } from './explorer/SkyPanel';
import type { UniverseGridLinePreview } from './GridLineOverridesEditor';
import { ThroatPanel } from './explorer/ThroatPanel';
import { TouchNumberField } from './ui/TouchNumberField';
import { Vec3Field } from './ui/Vec3Field';

export type { UniverseSkyMeta, WorkspaceSelection };

interface MultiverseWorkspaceDrawerProps {
  open: boolean;
  onClose: () => void;
  graph: MultiverseGraph;
  onChangeGraph: (updater: (prev: MultiverseGraph) => MultiverseGraph) => void;
  activePreset: MultiversePresetId | 'custom';
  onLoadPreset: (preset: MultiversePresetId) => void;
  activeUniverseIndex: number;
  onTeleportToUniverse: (universeIndex: number) => void;
  onFrameMouth: (universeIndex: number, position: [number, number, number], radius: number) => void;
  selection: ExplorerSelection;
  onSelect: (selection: ExplorerSelection) => void;
  overlaps: readonly MouthOverlapWarning[];
  skyMetaById: Record<string, UniverseSkyMeta>;
  onUploadUniverseSky: (universeId: string, file: File) => void;
  onClearUniverseSky: (universeId: string) => void;
  onDeleteUniverseCleanup: (universeId: string) => void;
  keyframes?: readonly SerializedCameraKeyframe[];
  onImportGraph: (
    graph: MultiverseGraph,
    keyframes: SerializedCameraKeyframe[],
    warnings: string[]
  ) => void;
  onOpenJsonEditor?: () => void;
  onPreviewGridLine?: (preview: UniverseGridLinePreview | null) => void;
  activeTheme: ResolvedPaletteTheme;
}

const GRAPH_VIEW_W = 480;
const GRAPH_VIEW_H = 240;
const NODE_RADIUS = 24;

function computeDefaultNodePosition(index: number, total: number): { x: number; y: number } {
  const cx = GRAPH_VIEW_W / 2;
  const cy = GRAPH_VIEW_H / 2;
  if (total <= 1) return { x: cx, y: cy };
  if (total === 2) {
    return { x: index === 0 ? cx - 120 : cx + 120, y: cy };
  }
  const rx = Math.min(165, 105 + total * 10);
  const ry = Math.min(82, 62 + total * 4);
  const angle = -Math.PI / 2 + (index / total) * Math.PI * 2;
  return {
    x: cx + Math.cos(angle) * rx,
    y: cy + Math.sin(angle) * ry,
  };
}

export const MultiverseWorkspaceDrawer: React.FC<MultiverseWorkspaceDrawerProps> = ({
  open,
  onClose,
  graph,
  onChangeGraph,
  activePreset,
  onLoadPreset,
  activeUniverseIndex,
  onTeleportToUniverse,
  onFrameMouth,
  selection,
  onSelect,
  overlaps,
  skyMetaById,
  onUploadUniverseSky,
  onClearUniverseSky,
  onDeleteUniverseCleanup,
  keyframes,
  onImportGraph,
  onOpenJsonEditor,
  onPreviewGridLine,
  activeTheme,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [linkSourceId, setLinkSourceId] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [nodePositions, setNodePositions] = useState<Record<string, { x: number; y: number }>>({});
  const draggingRef = useRef<{
    id: string;
    moved: boolean;
    startClientX: number;
    startClientY: number;
  } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setNodePositions((prev) => {
      const next: Record<string, { x: number; y: number }> = {};
      let changed = false;
      const total = graph.universes.length;
      graph.universes.forEach((u, idx) => {
        if (prev[u.id]) {
          next[u.id] = prev[u.id];
        } else {
          next[u.id] = computeDefaultNodePosition(idx, total);
          changed = true;
        }
      });
      if (Object.keys(prev).length !== Object.keys(next).length) changed = true;
      return changed ? next : prev;
    });
  }, [graph.universes]);

  const resetGraphLayout = () => {
    const next: Record<string, { x: number; y: number }> = {};
    graph.universes.forEach((u, idx) => {
      next[u.id] = computeDefaultNodePosition(idx, graph.universes.length);
    });
    setNodePositions(next);
  };

  const selectedUniverse: UniverseNode | null = useMemo(() => {
    if (selection?.type === 'universe') {
      return graph.universes.find((u) => u.id === selection.id) ?? null;
    }
    return null;
  }, [graph.universes, selection]);

  const selectedWormhole: WormholeEdge | null = useMemo(() => {
    if (selection && (selection.type === 'wormhole' || selection.type === 'mouth')) {
      return graph.wormholes.find((w) => w.id === selection.id) ?? null;
    }
    return null;
  }, [graph.wormholes, selection]);

  const selectedEnd: 'A' | 'B' =
    selection && (selection.type === 'wormhole' || selection.type === 'mouth')
      ? selection.end
      : 'A';

  useEffect(() => {
    if (!open) return;
    if (selection?.type === 'universe' && selectedUniverse) return;
    if ((selection?.type === 'wormhole' || selection?.type === 'mouth') && selectedWormhole) return;
    const fallbackU = graph.universes[activeUniverseIndex] ?? graph.universes[0];
    if (fallbackU) {
      onSelect({ type: 'universe', id: fallbackU.id });
    }
  }, [open, selection, selectedUniverse, selectedWormhole, graph.universes, activeUniverseIndex, onSelect]);

  const mouthCountsByUniverse = useMemo(() => {
    const counts = new Map<string, number>();
    for (const u of graph.universes) counts.set(u.id, 0);
    for (const wh of graph.wormholes) {
      counts.set(wh.mouthA.universeId, (counts.get(wh.mouthA.universeId) ?? 0) + 1);
      counts.set(wh.mouthB.universeId, (counts.get(wh.mouthB.universeId) ?? 0) + 1);
    }
    return counts;
  }, [graph]);

  const overlappingWormholeIds = useMemo(() => {
    const set = new Set<string>();
    for (const w of overlaps) {
      set.add(w.wormholeAId);
      set.add(w.wormholeBId);
    }
    return set;
  }, [overlaps]);

  const edgeLayoutMeta = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const wh of graph.wormholes) {
      const a = wh.mouthA.universeId;
      const b = wh.mouthB.universeId;
      const key = a <= b ? `${a}::${b}` : `${b}::${a}`;
      const list = groups.get(key) ?? [];
      list.push(wh.id);
      groups.set(key, list);
    }
    const meta = new Map<string, { index: number; total: number }>();
    for (const list of groups.values()) {
      list.forEach((id, idx) => {
        meta.set(id, { index: idx, total: list.length });
      });
    }
    return meta;
  }, [graph.wormholes]);

  if (!open) return null;

  const activeUniverseId = graph.universes[activeUniverseIndex]?.id ?? graph.universes[0]?.id ?? '';

  const handleAddUniverse = () => {
    const newNode = createDefaultUniverseNode(graph.universes);
    onChangeGraph((prev) => ({
      ...prev,
      universes: [...prev.universes, newNode],
    }));
    setLinkSourceId(null);
    onSelect({ type: 'universe', id: newNode.id });
  };

  const handleAddWormhole = (fromId?: string, toId?: string) => {
    if (graph.universes.length === 0) return;
    const sourceId =
      fromId ??
      (selection?.type === 'universe' ? selection.id : activeUniverseId) ??
      graph.universes[0].id;
    let targetId = toId;
    if (!targetId) {
      const other = graph.universes.find((u) => u.id !== sourceId);
      targetId = other ? other.id : sourceId;
    }
    const newWh = createDefaultWormholeEdge(graph, sourceId, targetId);
    onChangeGraph((prev) => ({
      ...prev,
      wormholes: [...prev.wormholes, newWh],
    }));
    setLinkSourceId(null);
    onSelect({ type: 'wormhole', id: newWh.id, end: 'A' });
  };

  const handleDeleteUniverse = (universeId: string) => {
    if (graph.universes.length <= 1) return;
    onDeleteUniverseCleanup(universeId);
    onChangeGraph((prev) => {
      const nextUniverses = prev.universes.filter((u) => u.id !== universeId);
      const nextWormholes = prev.wormholes.filter(
        (w) => w.mouthA.universeId !== universeId && w.mouthB.universeId !== universeId
      );
      return { universes: nextUniverses, wormholes: nextWormholes };
    });
    const fallback = graph.universes.find((u) => u.id !== universeId);
    onSelect(fallback ? { type: 'universe', id: fallback.id } : null);
  };

  const handleDeleteWormhole = (wormholeId: string) => {
    onChangeGraph((prev) => ({
      ...prev,
      wormholes: prev.wormholes.filter((w) => w.id !== wormholeId),
    }));
    const fallbackU = graph.universes[activeUniverseIndex] ?? graph.universes[0];
    onSelect(fallbackU ? { type: 'universe', id: fallbackU.id } : null);
  };

  const updateUniverse = (universeId: string, patch: Partial<UniverseNode>) => {
    onChangeGraph((prev) => ({
      ...prev,
      universes: prev.universes.map((u) => (u.id === universeId ? { ...u, ...patch } : u)),
    }));
  };

  const updateWormhole = (wormholeId: string, updater: (wh: WormholeEdge) => WormholeEdge) => {
    onChangeGraph((prev) => ({
      ...prev,
      wormholes: prev.wormholes.map((w) => (w.id === wormholeId ? updater(w) : w)),
    }));
  };

  const updateSelectedMouth = (
    wormholeId: string,
    end: 'A' | 'B',
    patch: Partial<WormholeMouthPlacement>
  ) => {
    updateWormhole(wormholeId, (wh) =>
      end === 'A'
        ? { ...wh, mouthA: { ...wh.mouthA, ...patch } }
        : { ...wh, mouthB: { ...wh.mouthB, ...patch } }
    );
  };

  const handleExportJson = () => {
    const json = serializeMultiverseGraph(graph, keyframes);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    a.download = `wormhole-multiverse-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    const kfNote = keyframes && keyframes.length > 0 ? ` and ${keyframes.length} keyframe(s)` : '';
    setImportNotice({
      kind: 'info',
      text: `Exported ${graph.universes.length} universe(s), ${graph.wormholes.length} wormhole(s)${kfNote}.`,
    });
  };

  const importMultiverseJsonText = (text: string, sourceLabel: string) => {
    const parsed = parseMultiverseGraphJson(text);
    onImportGraph(parsed.graph, parsed.keyframes, parsed.warnings);
    const nextPositions: Record<string, { x: number; y: number }> = {};
    parsed.graph.universes.forEach((u, idx) => {
      nextPositions[u.id] = computeDefaultNodePosition(idx, parsed.graph.universes.length);
    });
    setNodePositions(nextPositions);
    const kfNote = parsed.keyframes.length > 0 ? ` · ${parsed.keyframes.length} keyframes` : '';
    setImportNotice({
      kind: 'info',
      text:
        parsed.warnings.length > 0
          ? `${sourceLabel} ${parsed.graph.universes.length}U / ${parsed.graph.wormholes.length}W${kfNote}. ${parsed.warnings[0]}`
          : `${sourceLabel} ${parsed.graph.universes.length} universe(s), ${parsed.graph.wormholes.length} wormhole(s)${kfNote}.`,
    });
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      importMultiverseJsonText(text, 'Imported');
    } catch (err) {
      setImportNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to parse multiverse JSON.',
      });
    }
  };

  const handleCopyJson = async () => {
    try {
      const json = serializeMultiverseGraph(graph, keyframes);
      await copyJsonToClipboard(json);
      const kfNote = keyframes && keyframes.length > 0 ? ` and ${keyframes.length} keyframe(s)` : '';
      setImportNotice({
        kind: 'info',
        text: `Copied ${graph.universes.length} universe(s), ${graph.wormholes.length} wormhole(s)${kfNote} to clipboard.`,
      });
    } catch (err) {
      setImportNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to copy JSON to clipboard.',
      });
    }
  };

  const handlePasteJson = async () => {
    try {
      const text = await readJsonFromClipboard();
      importMultiverseJsonText(text, 'Pasted');
    } catch (err) {
      setImportNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to paste multiverse JSON.',
      });
    }
  };

  const clientToSvgPoint = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: GRAPH_VIEW_W / 2, y: GRAPH_VIEW_H / 2 };
    const rect = svg.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(rect.width, 1)) * GRAPH_VIEW_W;
    const y = ((clientY - rect.top) / Math.max(rect.height, 1)) * GRAPH_VIEW_H;
    return {
      x: Math.max(NODE_RADIUS + 14, Math.min(GRAPH_VIEW_W - NODE_RADIUS - 14, x)),
      y: Math.max(NODE_RADIUS + 14, Math.min(GRAPH_VIEW_H - NODE_RADIUS - 18, y)),
    };
  };

  const handleNodePointerDown = (e: React.PointerEvent<SVGGElement>, universeId: string) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    draggingRef.current = {
      id: universeId,
      moved: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
    };
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = draggingRef.current;
    if (!drag) return;
    if (!drag.moved) {
      const dist = Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY);
      if (dist < 4) return;
      drag.moved = true;
    }
    const pt = clientToSvgPoint(e.clientX, e.clientY);
    setNodePositions((prev) => ({ ...prev, [drag.id]: pt }));
  };

  const handleSvgPointerUp = () => {
    const drag = draggingRef.current;
    draggingRef.current = null;
    if (!drag) return;
    if (!drag.moved) {
      if (linkSourceId) {
        handleAddWormhole(linkSourceId, drag.id);
      } else {
        onSelect({ type: 'universe', id: drag.id });
      }
    }
  };

  const selectedUniverseMeta: UniverseSkyMeta = selectedUniverse
    ? skyMetaById[selectedUniverse.id] ?? { fileLabel: null, isLoading: false, error: null }
    : { fileLabel: null, isLoading: false, error: null };

  const activeMouth: WormholeMouthPlacement | null = selectedWormhole
    ? selectedEnd === 'A'
      ? selectedWormhole.mouthA
      : selectedWormhole.mouthB
    : null;
  const partnerMouth: WormholeMouthPlacement | null = selectedWormhole
    ? selectedEnd === 'A'
      ? selectedWormhole.mouthB
      : selectedWormhole.mouthA
    : null;

  const activeMouthEuler: [number, number, number] = activeMouth
    ? eulerDegFromQuaternion(activeMouth.quaternion)
    : [0, 0, 0];

  const universeNameById = new Map(graph.universes.map((u) => [u.id, u.name]));
  const universeIndexById = new Map(graph.universes.map((u, i) => [u.id, i]));

  return (
    <aside
      aria-label="Multiverse Architect Workspace"
      className={`absolute right-4 top-4 bottom-4 z-20 flex flex-col overflow-hidden rounded-lg border border-slate-700/85 bg-[var(--theme-panel)] text-slate-100 shadow-2xl transition-[width] duration-200 ${
        expanded ? 'w-[min(780px,calc(100%-2rem))]' : 'w-[min(450px,calc(100%-2rem))]'
      }`}
    >
      {/* Top Studio Header (3D Guides removed — single copy lives in Multiverse dock panel) */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-[var(--theme-panel-alt)] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-fuchsia-500/40 bg-fuchsia-950/70 text-fuchsia-300">
            <GitBranch className="h-3.5 w-3.5" />
          </div>
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-xs font-bold tracking-wide text-slate-100">
              Multiverse Architect
            </span>
            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
              {graph.universes.length} {graph.universes.length === 1 ? 'Universe' : 'Universes'} ·{' '}
              {graph.wormholes.length} {graph.wormholes.length === 1 ? 'Wormhole' : 'Wormholes'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {onOpenJsonEditor && (
            <button
              type="button"
              onClick={onOpenJsonEditor}
              title="Open inline Scene JSON Editor (Tree & Code)"
              className="flex items-center gap-1 rounded border border-fuchsia-500/45 bg-fuchsia-950/60 px-2 py-1 text-[10px] font-semibold text-fuchsia-100 transition hover:border-fuchsia-300 hover:bg-fuchsia-900/70"
            >
              <Code2 className="h-3 w-3 text-fuchsia-300" />
              <span className="hidden sm:inline">Edit</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handlePasteJson()}
            title="Paste Multiverse JSON from clipboard"
            className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
          >
            <ClipboardPaste className="h-3 w-3" />
            <span className="hidden md:inline">Paste</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyJson()}
            title="Copy Multiverse JSON to clipboard"
            className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
          >
            <ClipboardCopy className="h-3 w-3" />
            <span className="hidden md:inline">Copy</span>
          </button>

          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            title="Import Multiverse JSON"
            className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
          >
            <Upload className="h-3 w-3" />
            <span className="hidden sm:inline">Import</span>
          </button>
          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleImportFile(file);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={handleExportJson}
            title="Export Multiverse Topology as JSON"
            className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
          >
            <Download className="h-3 w-3" />
            <span className="hidden sm:inline">Export</span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            title={expanded ? 'Compact panel' : 'Expand panel'}
            className="hidden sm:flex h-7 w-7 items-center justify-center rounded border border-slate-700 bg-slate-900 text-slate-400 transition hover:border-slate-500 hover:text-slate-100"
          >
            {expanded ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Close Multiverse Architect"
            className="flex h-7 w-7 items-center justify-center rounded border border-slate-700 bg-slate-900 text-slate-400 transition hover:border-slate-500 hover:text-slate-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Shared Templates Preset Bar & Creation Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-[var(--theme-panel)] px-3.5 py-2">
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-semibold text-slate-400">Templates</span>
          <MultiversePresetBar
            variant="inline"
            activePreset={activePreset}
            onSelectPreset={(presetId) => {
              setImportNotice(null);
              setLinkSourceId(null);
              onLoadPreset(presetId);
            }}
          />
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleAddUniverse}
            className="flex items-center gap-1 rounded border border-emerald-500/50 bg-emerald-950/60 px-2 py-0.5 text-[10px] font-semibold text-emerald-100 transition hover:bg-emerald-900/70"
          >
            <Plus className="h-3 w-3" />
            <span>Universe</span>
          </button>
          <button
            type="button"
            onClick={() => handleAddWormhole()}
            disabled={graph.universes.length === 0}
            className="flex items-center gap-1 rounded border border-fuchsia-500/50 bg-fuchsia-950/60 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-100 transition hover:bg-fuchsia-900/70 disabled:opacity-40"
          >
            <Plus className="h-3 w-3" />
            <span>Wormhole</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (linkSourceId) {
                setLinkSourceId(null);
              } else {
                const startId =
                  selection?.type === 'universe' ? selection.id : activeUniverseId;
                setLinkSourceId(startId || graph.universes[0]?.id || null);
              }
            }}
            disabled={graph.universes.length === 0}
            title="Click a second universe node (or the same node) in the graph to bridge a new wormhole"
            className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold transition disabled:opacity-40 ${
              linkSourceId
                ? 'border-amber-400 bg-amber-950 text-amber-100'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
            }`}
          >
            <Link2 className="h-3 w-3" />
            <span>{linkSourceId ? 'Click Target…' : 'Connect'}</span>
          </button>
        </div>
      </div>

      {importNotice && (
        <div
          className={`flex items-center justify-between gap-2 border-b px-3.5 py-1.5 text-[10px] ${
            importNotice.kind === 'error'
              ? 'border-red-500/40 bg-red-950/85 text-red-100'
              : 'border-sky-500/30 bg-sky-950/70 text-sky-100'
          }`}
        >
          <span className="leading-snug">{importNotice.text}</span>
          <button
            type="button"
            onClick={() => setImportNotice(null)}
            className="shrink-0 text-slate-400 hover:text-slate-100"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Overlap Validation Warnings */}
      {overlaps.length > 0 && (
        <div className="flex flex-col gap-1 border-b border-rose-500/40 bg-rose-950/80 px-3.5 py-2">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold text-rose-200">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-300" />
            <span>
              Mouth overlap detected ({overlaps.length}) — separate mouths in same universe
            </span>
          </div>
          <div className="flex flex-wrap gap-1">
            {overlaps.slice(0, 4).map((w, idx) => (
              <button
                key={`${w.wormholeAId}-${w.endA}-${w.wormholeBId}-${w.endB}-${idx}`}
                type="button"
                onClick={() => {
                  onSelect({ type: 'mouth', id: w.wormholeAId, end: w.endA });
                  const uIdx = universeIndexById.get(w.universeId);
                  if (uIdx !== undefined) onTeleportToUniverse(uIdx);
                }}
                className="rounded border border-rose-400/50 bg-rose-950 px-2 py-0.5 text-[10px] text-rose-100 transition hover:bg-rose-900"
              >
                {w.universeName}: {w.wormholeAName} ({w.endA}) × {w.wormholeBName} ({w.endB})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div
        className={`flex min-h-0 flex-1 ${
          expanded ? 'flex-col md:flex-row' : 'flex-col'
        }`}
      >
        {/* Interactive 2D Topology Graph Canvas */}
        <div
          className={`flex flex-col border-slate-800 ${
            expanded
              ? 'h-56 shrink-0 border-b md:h-auto md:w-[46%] md:border-b-0 md:border-r'
              : 'h-52 shrink-0 border-b'
          }`}
        >
          <div className="flex items-center justify-between border-b border-slate-800/80 bg-[var(--theme-panel-alt)] px-3 py-1.5">
            <span className="text-[10px] font-semibold text-slate-400">
              {linkSourceId
                ? `Select target universe to bridge from ${universeNameById.get(linkSourceId) ?? linkSourceId}`
                : 'Topology Graph — Drag nodes · Click to inspect'}
            </span>
            <button
              type="button"
              onClick={resetGraphLayout}
              className="text-[10px] text-slate-400 transition hover:text-slate-200"
              title="Arrange universe nodes evenly"
            >
              Auto-layout
            </button>
          </div>

          <div className="relative flex-1 bg-[var(--theme-canvas)]">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${GRAPH_VIEW_W} ${GRAPH_VIEW_H}`}
              className="h-full w-full select-none touch-none"
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
              onPointerCancel={handleSvgPointerUp}
            >
              <defs>
                <pattern
                  id="multiverse-grid-dots"
                  width="24"
                  height="24"
                  patternUnits="userSpaceOnUse"
                >
                  <circle cx="2" cy="2" r="0.9" fill={activeTheme.multiverseSvg.gridDot} />
                </pattern>
              </defs>
              <rect width={GRAPH_VIEW_W} height={GRAPH_VIEW_H} fill="url(#multiverse-grid-dots)" />

              {/* Wormhole Edges */}
              {graph.wormholes.map((wh) => {
                const pA = nodePositions[wh.mouthA.universeId];
                const pB = nodePositions[wh.mouthB.universeId];
                if (!pA || !pB) return null;

                const isSelected =
                  (selection?.type === 'wormhole' || selection?.type === 'mouth') &&
                  selection.id === wh.id;
                const isOverlapping = overlappingWormholeIds.has(wh.id);
                const layout = edgeLayoutMeta.get(wh.id) ?? { index: 0, total: 1 };
                const shapeLabel = WORMHOLE_SHAPES[wh.shape]?.label ?? 'Sphere';

                const strokeColor = isOverlapping
                  ? activeTheme.multiverseSvg.edgeOverlap
                  : isSelected
                    ? activeTheme.multiverseSvg.edgeSelected
                    : activeTheme.multiverseSvg.edgeDefault;

                if (wh.mouthA.universeId === wh.mouthB.universeId) {
                  const vx = pA.x - GRAPH_VIEW_W / 2;
                  const vy = pA.y - GRAPH_VIEW_H / 2;
                  const vLen = Math.hypot(vx, vy);
                  const dirX = vLen > 5 ? vx / vLen : 0;
                  const dirY = vLen > 5 ? vy / vLen : -1;
                  const perpX = -dirY;
                  const perpY = dirX;
                  const loopReach = 54 + layout.index * 22;
                  const spread = 32 + layout.index * 10;

                  const c1x = pA.x + dirX * loopReach + perpX * spread;
                  const c1y = pA.y + dirY * loopReach + perpY * spread;
                  const c2x = pA.x + dirX * loopReach - perpX * spread;
                  const c2y = pA.y + dirY * loopReach - perpY * spread;
                  const d = `M ${pA.x} ${pA.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${pA.x} ${pA.y}`;
                  const labelX = pA.x + dirX * (loopReach * 0.78);
                  const labelY = pA.y + dirY * (loopReach * 0.78);

                  return (
                    <g
                      key={wh.id}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setLinkSourceId(null);
                        onSelect({ type: 'wormhole', id: wh.id, end: 'A' });
                      }}
                    >
                      <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
                      <path
                        d={d}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth={isSelected || isOverlapping ? 2.6 : 1.8}
                        strokeDasharray="5 3"
                      />
                      <rect
                        x={labelX - 28}
                        y={labelY - 8}
                        width={56}
                        height={16}
                        rx={4}
                        fill={
                          isSelected
                            ? activeTheme.multiverseSvg.badgeFillSelected
                            : activeTheme.multiverseSvg.badgeFill
                        }
                        stroke={strokeColor}
                        strokeWidth={1}
                      />
                      <text
                        x={labelX}
                        y={labelY + 3}
                        textAnchor="middle"
                        className="fill-slate-100 font-mono text-[8.5px] font-semibold"
                      >
                        {shapeLabel}
                      </text>
                    </g>
                  );
                }

                const mx = (pA.x + pB.x) * 0.5;
                const my = (pA.y + pB.y) * 0.5;
                const dx = pB.x - pA.x;
                const dy = pB.y - pA.y;
                const len = Math.hypot(dx, dy) || 1;
                const nx = -dy / len;
                const ny = dx / len;
                const offsetIndex = layout.index - (layout.total - 1) / 2;
                const bend = offsetIndex * 34;
                const cx = mx + nx * bend;
                const cy = my + ny * bend;
                const d = `M ${pA.x} ${pA.y} Q ${cx} ${cy} ${pB.x} ${pB.y}`;

                const lx = 0.25 * pA.x + 0.5 * cx + 0.25 * pB.x;
                const ly = 0.25 * pA.y + 0.5 * cy + 0.25 * pB.y;

                return (
                  <g
                    key={wh.id}
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLinkSourceId(null);
                      onSelect({ type: 'wormhole', id: wh.id, end: 'A' });
                    }}
                  >
                    <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
                    <path
                      d={d}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={isSelected || isOverlapping ? 2.8 : 1.8}
                    />
                    <rect
                      x={lx - 28}
                      y={ly - 8}
                      width={56}
                      height={16}
                      rx={4}
                      fill={
                        isSelected
                          ? activeTheme.multiverseSvg.badgeFillSelected
                          : activeTheme.multiverseSvg.badgeFill
                      }
                      stroke={strokeColor}
                      strokeWidth={1}
                    />
                    <text
                      x={lx}
                      y={ly + 3}
                      textAnchor="middle"
                      className="fill-slate-100 font-mono text-[8.5px] font-semibold"
                    >
                      {shapeLabel}
                    </text>
                  </g>
                );
              })}

              {/* Universe Nodes */}
              {graph.universes.map((u) => {
                const pos = nodePositions[u.id];
                if (!pos) return null;
                const isSelected = selection?.type === 'universe' && selection.id === u.id;
                const isObserver = u.id === activeUniverseId;
                const isLinkOrigin = linkSourceId === u.id;
                const mouthCount = mouthCountsByUniverse.get(u.id) ?? 0;

                return (
                  <g
                    key={u.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    className="cursor-grab active:cursor-grabbing"
                    onPointerDown={(e) => handleNodePointerDown(e, u.id)}
                  >
                    {isObserver && (
                      <circle
                        r={NODE_RADIUS + 5}
                        fill="none"
                        stroke="var(--color-sky-400)"
                        strokeWidth={1.6}
                        strokeDasharray="4 2"
                      />
                    )}
                    {isLinkOrigin && (
                      <circle
                        r={NODE_RADIUS + 8}
                        fill="none"
                        stroke="var(--color-amber-500)"
                        strokeWidth={2}
                      />
                    )}
                    <circle
                      r={NODE_RADIUS}
                      fill="var(--theme-panel)"
                      stroke={
                        isSelected
                          ? 'var(--color-fuchsia-400)'
                          : isObserver
                            ? 'var(--color-sky-400)'
                            : 'var(--color-slate-600)'
                      }
                      strokeWidth={isSelected ? 2.4 : 1.5}
                    />
                    {u.skyMode === 'texture' && u.textureLayer >= 0 ? (
                      <circle
                        r={10}
                        cy={-4}
                        fill={u.isHdr ? 'var(--color-amber-500)' : 'var(--color-sky-400)'}
                        opacity={0.85}
                      />
                    ) : (
                      <g transform="translate(0, -4)">
                        <path d="M -8 0 A 8 8 0 0 1 8 0 Z" fill={u.gridVerticalColor} />
                        <path d="M -8 0 A 8 8 0 0 0 8 0 Z" fill={u.gridHorizontalColor} />
                        <circle
                          r={8}
                          fill="none"
                          stroke="var(--color-slate-200)"
                          strokeOpacity={0.35}
                          strokeWidth={0.8}
                        />
                      </g>
                    )}
                    <text
                      y={14}
                      textAnchor="middle"
                      className="fill-slate-300 font-mono text-[8.5px] font-semibold"
                    >
                      {mouthCount}m
                    </text>
                    <text
                      y={NODE_RADIUS + 13}
                      textAnchor="middle"
                      className="fill-slate-100 text-[10px] font-semibold"
                    >
                      {u.name.length > 14 ? `${u.name.slice(0, 13)}…` : u.name}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Context-Sensitive Inspector Pane */}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-3.5">
          {/* UNIVERSE INSPECTOR */}
          {selectedUniverse && (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-2.5">
                <div className="flex flex-1 flex-col gap-1">
                  <span className="text-[10px] font-semibold text-sky-300">Universe Inspector</span>
                  <input
                    type="text"
                    value={selectedUniverse.name}
                    maxLength={48}
                    aria-label="Universe name"
                    onChange={(e) => updateUniverse(selectedUniverse.id, { name: e.target.value })}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-semibold text-slate-100 outline-none focus:border-fuchsia-400"
                  />
                </div>
                <div className="flex items-center gap-1 pt-4">
                  <button
                    type="button"
                    onClick={() => {
                      const idx = universeIndexById.get(selectedUniverse.id);
                      if (idx !== undefined) onTeleportToUniverse(idx);
                    }}
                    className="flex items-center gap-1 rounded border border-sky-500/50 bg-sky-950/70 px-2 py-1 text-[10px] font-semibold text-sky-100 transition hover:bg-sky-900"
                    title="Move camera observer into this universe"
                  >
                    <Compass className="h-3 w-3" />
                    <span>Visit</span>
                  </button>
                  <button
                    type="button"
                    disabled={graph.universes.length <= 1}
                    onClick={() => handleDeleteUniverse(selectedUniverse.id)}
                    className="flex items-center justify-center rounded border border-red-500/40 bg-red-950/50 p-1.5 text-red-200 transition hover:bg-red-900/70 disabled:cursor-not-allowed disabled:opacity-35"
                    title={
                      graph.universes.length <= 1
                        ? 'At least one universe is required'
                        : 'Delete this universe and its connected wormholes'
                    }
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>

              {/* Shared SkyPanel */}
              <div className="border-b border-slate-800/90 pb-3">
                <SkyPanel
                  universe={selectedUniverse}
                  meta={selectedUniverseMeta}
                  onUpdateUniverse={updateUniverse}
                  onUpload={onUploadUniverseSky}
                  onClear={onClearUniverseSky}
                  onPreviewGridLine={onPreviewGridLine}
                  activeTheme={activeTheme}
                />
              </div>

              {/* Wormhole Mouths inside this Universe */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-semibold text-slate-200">
                    Mouths in {selectedUniverse.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAddWormhole(selectedUniverse.id)}
                    className="flex items-center gap-1 rounded border border-fuchsia-500/40 bg-fuchsia-950/60 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-200 hover:bg-fuchsia-900"
                  >
                    <Plus className="h-2.5 w-2.5" />
                    <span>Add Bridge</span>
                  </button>
                </div>

                {(() => {
                  const localMouths: Array<{
                    wh: WormholeEdge;
                    end: 'A' | 'B';
                    mouth: WormholeMouthPlacement;
                    destId: string;
                  }> = [];
                  for (const wh of graph.wormholes) {
                    if (wh.mouthA.universeId === selectedUniverse.id) {
                      localMouths.push({
                        wh,
                        end: 'A',
                        mouth: wh.mouthA,
                        destId: wh.mouthB.universeId,
                      });
                    }
                    if (wh.mouthB.universeId === selectedUniverse.id) {
                      localMouths.push({
                        wh,
                        end: 'B',
                        mouth: wh.mouthB,
                        destId: wh.mouthA.universeId,
                      });
                    }
                  }
                  if (localMouths.length === 0) {
                    return (
                      <p className="text-[10px] text-slate-500">
                        No wormhole mouths in this universe yet. Click Add Bridge above to connect it.
                      </p>
                    );
                  }
                  return (
                    <div className="flex flex-col gap-1">
                      {localMouths.map((entry) => (
                        <button
                          key={`${entry.wh.id}-${entry.end}`}
                          type="button"
                          onClick={() =>
                            onSelect({ type: 'mouth', id: entry.wh.id, end: entry.end })
                          }
                          className="flex items-center justify-between rounded border border-slate-800 bg-slate-900/90 px-2 py-1.5 text-left transition hover:border-fuchsia-500/60"
                        >
                          <div className="flex min-w-0 flex-col">
                            <span className="truncate text-[11px] font-semibold text-slate-100">
                              {entry.wh.name} · Mouth {entry.end}
                            </span>
                            <span className="font-mono text-[9px] text-slate-400 tabular-nums">
                              {WORMHOLE_SHAPES[entry.wh.shape]?.label} →{' '}
                              {universeNameById.get(entry.destId) ?? entry.destId} · (
                              {entry.mouth.position[0].toFixed(1)},{' '}
                              {entry.mouth.position[1].toFixed(1)},{' '}
                              {entry.mouth.position[2].toFixed(1)})
                            </span>
                          </div>
                          <span className="ml-2 shrink-0 text-[10px] font-semibold text-fuchsia-300">
                            Edit
                          </span>
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </>
          )}

          {/* WORMHOLE / MOUTH INSPECTOR */}
          {selectedWormhole && activeMouth && partnerMouth && (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-2.5">
                <div className="flex flex-1 flex-col gap-1">
                  <span className="text-[10px] font-semibold text-fuchsia-300">
                    Wormhole Inspector
                  </span>
                  <input
                    type="text"
                    value={selectedWormhole.name}
                    maxLength={48}
                    aria-label="Wormhole name"
                    onChange={(e) =>
                      updateWormhole(selectedWormhole.id, (wh) => ({ ...wh, name: e.target.value }))
                    }
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-semibold text-slate-100 outline-none focus:border-fuchsia-400"
                  />
                </div>
                <div className="flex items-center gap-1 pt-4">
                  <button
                    type="button"
                    onClick={() => handleDeleteWormhole(selectedWormhole.id)}
                    className="flex items-center gap-1 rounded border border-red-500/40 bg-red-950/60 px-2 py-1 text-[10px] font-semibold text-red-200 transition hover:bg-red-900/70"
                    title="Delete this wormhole bridge"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>

              {/* Shared ThroatPanel (no Advanced placement here — per-mouth position is below) */}
              <div className="border-b border-slate-800/90 pb-3">
                <ThroatPanel
                  wormhole={selectedWormhole}
                  onUpdateWormhole={updateWormhole}
                  showPlacement={false}
                  headerNote="Matched on A & B"
                />
              </div>

              {/* Per-wormhole Gravity Ratio (0 - 2, step 0.01, no presets) */}
              <div className="border-b border-slate-800/90 pb-3">
                <TouchNumberField
                  label="Gravity Ratio (this wormhole)"
                  min={0}
                  max={2}
                  step={0.01}
                  value={selectedWormhole.gravityRatio}
                  display={selectedWormhole.gravityRatio.toFixed(2)}
                  onChange={(v) =>
                    updateWormhole(selectedWormhole.id, (wh) => ({ ...wh, gravityRatio: v }))
                  }
                />
              </div>

              {/* Mouth A / Mouth B Placement Tabs */}
              <div className="flex flex-col gap-2.5">
                <div className="grid grid-cols-2 gap-1.5">
                  {(['A', 'B'] as const).map((end) => {
                    const m = end === 'A' ? selectedWormhole.mouthA : selectedWormhole.mouthB;
                    const uLabel = universeNameById.get(m.universeId) ?? m.universeId;
                    return (
                      <button
                        key={end}
                        type="button"
                        onClick={() =>
                          onSelect({ type: 'mouth', id: selectedWormhole.id, end })
                        }
                        className={`flex flex-col items-start rounded border px-2 py-1.5 text-left transition ${
                          selectedEnd === end
                            ? 'border-sky-400 bg-sky-950/80 text-sky-100'
                            : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <span className="text-[10px] font-bold">Mouth {end}</span>
                        <span className="w-full truncate font-mono text-[9px] text-slate-300">
                          in {uLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Target Universe Dropdown + Quick Camera Frame */}
                <div className="flex items-end gap-1.5">
                  <label className="flex flex-1 flex-col gap-1">
                    <span className="text-[10px] font-semibold text-slate-400">
                      Residing Universe (Mouth {selectedEnd})
                    </span>
                    <select
                      value={activeMouth.universeId}
                      onChange={(e) =>
                        updateSelectedMouth(selectedWormhole.id, selectedEnd, {
                          universeId: e.target.value,
                        })
                      }
                      className="h-9 rounded border border-slate-700 bg-slate-900 px-2 text-xs font-medium text-slate-100 outline-none focus:border-sky-400"
                    >
                      {graph.universes.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                          {u.id === partnerMouth.universeId ? ' (Same-universe shortcut)' : ''}
                        </option>
                      ))}
                    </select>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      const uIdx = universeIndexById.get(activeMouth.universeId);
                      if (uIdx !== undefined) {
                        onFrameMouth(uIdx, activeMouth.position, selectedWormhole.radius);
                      }
                    }}
                    className="flex h-9 items-center gap-1 rounded border border-sky-500/50 bg-sky-950/75 px-2.5 text-[10.5px] font-semibold text-sky-100 transition hover:bg-sky-900"
                    title="Jump observer to this universe and frame this mouth"
                  >
                    <Compass className="h-3.5 w-3.5" />
                    <span>Frame</span>
                  </button>
                </div>

                {/* Position X / Y / Z via Vec3Field */}
                <div className="border-t border-slate-800/80 pt-2">
                  <Vec3Field
                    label={`Position (Mouth ${selectedEnd})`}
                    axisLabels={['Pos X', 'Pos Y', 'Pos Z']}
                    values={activeMouth.position}
                    min={-10}
                    max={10}
                    step={0.05}
                    accent="sky"
                    display={(v) => v.toFixed(2)}
                    onMatch={
                      activeMouth.universeId !== partnerMouth.universeId
                        ? () =>
                            updateSelectedMouth(selectedWormhole.id, selectedEnd, {
                              position: [
                                partnerMouth.position[0],
                                partnerMouth.position[1],
                                partnerMouth.position[2],
                              ],
                              quaternion: [
                                partnerMouth.quaternion[0],
                                partnerMouth.quaternion[1],
                                partnerMouth.quaternion[2],
                                partnerMouth.quaternion[3],
                              ],
                            })
                        : undefined
                    }
                    matchLabel={`Match Mouth ${selectedEnd === 'A' ? 'B' : 'A'}`}
                    onChange={(nextPos) =>
                      updateSelectedMouth(selectedWormhole.id, selectedEnd, {
                        position: nextPos,
                      })
                    }
                  />
                </div>

                {/* Orientation Yaw / Pitch / Roll via Vec3Field */}
                <div className="border-t border-slate-800/80 pt-2">
                  <Vec3Field
                    label={`Orientation (Mouth ${selectedEnd})`}
                    axisLabels={['Yaw (Y)', 'Pitch (X)', 'Roll (Z)']}
                    values={[
                      Math.round(activeMouthEuler[0]),
                      Math.round(activeMouthEuler[1]),
                      Math.round(activeMouthEuler[2]),
                    ]}
                    min={[-180, -89, -180]}
                    max={[180, 89, 180]}
                    step={1}
                    suffix="°"
                    accent="sky"
                    display={(v) => `${Math.round(v)}°`}
                    resetLabel="Reset 0°"
                    onReset={() =>
                      updateSelectedMouth(selectedWormhole.id, selectedEnd, {
                        quaternion: [0, 0, 0, 1],
                      })
                    }
                    onChange={(nextEuler) =>
                      updateSelectedMouth(selectedWormhole.id, selectedEnd, {
                        quaternion: quaternionFromEulerDeg(
                          nextEuler[0],
                          nextEuler[1],
                          nextEuler[2]
                        ),
                      })
                    }
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </aside>
  );
};
