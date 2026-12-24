import {
  createCatastropheGenerator,
  quaternionFromEulerDeg,
  type MultiverseGraph,
  type WormholeEdge,
} from '../../utils/wormholeMultiverse.ts';
import { WORMHOLE_SHAPES } from '../../utils/wormholeSdf.ts';
import { getPolyhedronMeta, isPolyhedronShape } from '../../utils/polyhedra/polyhedronLibrary.ts';
import {
  clampCandidateParams,
  parseShapeId,
  warpFieldTypeToMouthFieldType,
} from './evaluator.ts';
import type { PlacementMode, SolvedCandidate } from './types.ts';

const RAD_TO_DEG = 180 / Math.PI;

function roundParam(v: number, decimals = 4): number {
  const factor = 10 ** decimals;
  const r = Math.round(v * factor) / factor;
  return r === 0 ? 0 : r;
}

/**
 * Phase 3 Write-Once Handoff:
 * Translates a SolvedCandidate from the isolated Warp-to-SDF solver into a standard
 * Catastrophe Lab `WormholeEdge` generator ready to commit to `MultiverseGraph.wormholes`.
 */
export function buildGeneratorFromCandidate(
  graph: MultiverseGraph,
  candidate: SolvedCandidate
): WormholeEdge {
  const params = clampCandidateParams(candidate.params);
  const mouthField = warpFieldTypeToMouthFieldType(candidate.fieldType);
  const base = createCatastropheGenerator(graph, mouthField);
  const shapeId = parseShapeId(candidate.sdfId);
  const shapeMeta = WORMHOLE_SHAPES.find((s) => s.id === shapeId);
  const polyMeta = isPolyhedronShape(shapeId) ? getPolyhedronMeta(shapeId) : null;
  const fieldLabel =
    candidate.fieldType === 'cusp'
      ? 'Cusp'
      : candidate.fieldType === 'repeller'
        ? 'Barrier'
        : 'Sink';

  const pos: [number, number, number] = [
    roundParam(params.x, 4),
    roundParam(params.y, 4),
    roundParam(params.z, 4),
  ];

  // Match wormholeMultiverse.ts exact intrinsic Y (yaw) -> X (pitch) -> Z (roll) order
  const quat = quaternionFromEulerDeg(
    params.rotY * RAD_TO_DEG,
    params.rotX * RAD_TO_DEG,
    params.rotation * RAD_TO_DEG
  );

  const scale: [number, number, number] = [
    roundParam(params.scaleX, 4),
    roundParam(params.scaleY, 4),
    roundParam(params.scaleZ, 4),
  ];

  return {
    ...base,
    name: `Fitted ${polyMeta?.name ?? shapeMeta?.label ?? 'SDF'} (${fieldLabel})`,
    shape: shapeId,
    fieldType: mouthField,
    radius: roundParam(params.throatRadius, 4),
    scale,
    gravityRatio: roundParam(params.distortionStrength, 4),
    mouthA: {
      ...base.mouthA,
      position: pos,
      quaternion: quat,
    },
    mouthB: {
      ...base.mouthB,
      position: [...pos],
      quaternion: [...quat],
    },
  };
}

/**
 * Applies a solved single-generator candidate to a Catastrophe Lab MultiverseGraph.
 * - `'replace'` (default): replaces existing generators with the single fitted generator so
 *   the placed world matches the empty-field inverse model's predicted ray landings.
 * - `'append'`: keeps existing generators and appends the fitted generator (combined field).
 */
export function applyCandidateToGraph(
  graph: MultiverseGraph,
  candidate: SolvedCandidate,
  mode: PlacementMode = 'replace'
): { graph: MultiverseGraph; generator: WormholeEdge } {
  const baseGraph: MultiverseGraph =
    mode === 'replace' ? { ...graph, wormholes: [] } : graph;
  const generator = buildGeneratorFromCandidate(baseGraph, candidate);
  const nextGraph: MultiverseGraph = {
    ...graph,
    wormholes: mode === 'replace' ? [generator] : [...graph.wormholes, generator],
  };
  return { graph: nextGraph, generator };
}
