import type { MultiverseGraph } from './wormholeMultiverse.ts';

/**
 * Unified selection state shared across the 3D viewport cages,
 * Multiverse Architect topology graph, inspector tabs, and Dock pickers.
 */
export type ExplorerSelection =
  | { type: 'universe'; id: string }
  | { type: 'wormhole'; id: string; end: 'A' | 'B' }
  | { type: 'mouth'; id: string; end: 'A' | 'B' }
  | null;

/** Alias kept for Architect drawer callers. */
export type WorkspaceSelection = ExplorerSelection;

/**
 * Resolves which wormhole the Throat panel should display for the given selection.
 *
 * Rules (WORMHOLE_UI_INVENTORY.md §2 Principle 2):
 * - `wormhole` or `mouth` -> that wormhole (if still in the graph)
 * - `universe` -> first wormhole with a mouth in that universe, else the only wormhole, else null
 * - `null` (or stale) -> the only wormhole, else null
 */
export function resolveThroatWormholeId(
  selection: ExplorerSelection,
  graph: MultiverseGraph
): string | null {
  if (graph.wormholes.length === 0) return null;

  if (selection && (selection.type === 'wormhole' || selection.type === 'mouth')) {
    const found = graph.wormholes.find((w) => w.id === selection.id);
    if (found) return found.id;
  }

  if (selection && selection.type === 'universe') {
    const connected = graph.wormholes.find(
      (w) => w.mouthA.universeId === selection.id || w.mouthB.universeId === selection.id
    );
    if (connected) return connected.id;
  }

  return graph.wormholes.length === 1 ? graph.wormholes[0].id : null;
}

/**
 * Resolves which universe the Sky panel should display for the given selection.
 *
 * Rules (WORMHOLE_UI_INVENTORY.md §2 Principle 2):
 * - `universe` -> that universe id (if present)
 * - `mouth` -> that mouth's residing universe
 * - `wormhole` -> mouth A's residing universe (derived, does not mutate selection)
 * - `null` (or stale) -> observer's active universe
 */
export function resolveSkyUniverseId(
  selection: ExplorerSelection,
  graph: MultiverseGraph,
  activeUniverseIndex: number
): string | null {
  if (graph.universes.length === 0) return null;

  if (selection?.type === 'universe') {
    const exists = graph.universes.some((u) => u.id === selection.id);
    if (exists) return selection.id;
  }

  if (selection?.type === 'mouth') {
    const wh = graph.wormholes.find((w) => w.id === selection.id);
    if (wh) {
      const targetId =
        selection.end === 'A' ? wh.mouthA.universeId : wh.mouthB.universeId;
      if (graph.universes.some((u) => u.id === targetId)) return targetId;
    }
  }

  if (selection?.type === 'wormhole') {
    const wh = graph.wormholes.find((w) => w.id === selection.id);
    if (wh) {
      const targetId = wh.mouthA.universeId;
      if (graph.universes.some((u) => u.id === targetId)) return targetId;
    }
  }

  const clampedIdx = Math.max(0, Math.min(graph.universes.length - 1, activeUniverseIndex));
  return graph.universes[clampedIdx]?.id ?? graph.universes[0]?.id ?? null;
}

/**
 * Extracts selected wormhole id and optional mouth end for 3D wireframe highlighting.
 */
export function getSelectedMouthHighlight(selection: ExplorerSelection): {
  wormholeId: string | null;
  end: 'A' | 'B' | null;
} {
  if (!selection) return { wormholeId: null, end: null };
  if (selection.type === 'mouth' || selection.type === 'wormhole') {
    return { wormholeId: selection.id, end: selection.end };
  }
  return { wormholeId: null, end: null };
}

/**
 * Computes decimal precision needed to round a step cleanly without IEEE-754 drift.
 */
function stepPrecision(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 4;
  const s = step.toString();
  if (s.includes('e-')) {
    const exp = Number(s.split('e-')[1]);
    return Number.isFinite(exp) ? Math.min(8, exp) : 4;
  }
  const dot = s.indexOf('.');
  return dot === -1 ? 0 : Math.min(8, s.length - dot - 1);
}

/**
 * Clamps a numeric value to [min, max] and snaps it onto the step grid anchored at `min`.
 */
export function clampAndStep(
  value: number,
  min: number,
  max: number,
  step: number
): number {
  if (!Number.isFinite(value)) return min;
  const clamped = Math.max(min, Math.min(max, value));
  if (!Number.isFinite(step) || step <= 0) return clamped;
  const snapped = min + Math.round((clamped - min) / step) * step;
  const precision = Math.max(stepPrecision(step), stepPrecision(min), stepPrecision(max));
  const rounded = Number(snapped.toFixed(precision));
  return Math.max(min, Math.min(max, rounded));
}

/**
 * Wraps an angular nudge cleanly within [min, max] (e.g. [-180, 180]).
 */
export function nudgeWrappedAngle(
  value: number,
  delta: number,
  min: number,
  max: number,
  step: number
): number {
  const span = max - min;
  if (span <= 0) return min;
  let next = value + delta;
  while (next > max) next -= span;
  while (next < min) next += span;
  return clampAndStep(next, min, max, step);
}

/**
 * Applies a single-axis edit to a 3D scale vector, optionally locked proportionally.
 *
 * - Unlocked: only the edited axis changes.
 * - Locked: multiplies all non-zero axes by `nextAxisValue / current[axis]`.
 * - Zero components stay zero when locked (never divides by zero).
 */
export function applyLinkedScale(
  current: readonly [number, number, number],
  axis: 0 | 1 | 2,
  rawNextAxisValue: number,
  locked: boolean,
  min = 0.25,
  max = 3,
  step = 0.05
): [number, number, number] {
  const nextVal = clampAndStep(rawNextAxisValue, min, max, step);
  if (!locked) {
    const out: [number, number, number] = [current[0], current[1], current[2]];
    out[axis] = nextVal;
    return out;
  }

  const prevAxis = current[axis];
  if (Math.abs(prevAxis) < 1e-9) {
    // Avoid divide-by-zero: preserve zero components and do not blow up other axes.
    return [current[0], current[1], current[2]];
  }

  const factor = nextVal / prevAxis;
  const out: [number, number, number] = [current[0], current[1], current[2]];
  for (let i = 0; i < 3; i++) {
    if (i === axis) {
      out[i] = nextVal;
    } else if (Math.abs(current[i]) < 1e-9) {
      out[i] = 0;
    } else {
      out[i] = clampAndStep(current[i] * factor, min, max, step);
    }
  }
  return out;
}
