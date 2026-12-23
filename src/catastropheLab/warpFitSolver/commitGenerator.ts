import {
  createCatastropheGenerator,
  quaternionFromEulerDeg,
  type MultiverseGraph,
  type WormholeEdge,
} from '../../utils/wormholeMultiverse.ts';
import { WORMHOLE_SHAPES } from '../../utils/wormholeSdf.ts';
import {
  clampCandidateParams,
  parseShapeId,
  warpFieldTypeToMouthFieldType,
} from './evaluator.ts';
import type { SolvedCandidate } from './types.ts';

const RAD_TO_DEG = 180 / Math.PI;

function roundParam(v: number, decimals = 3): number {
  const factor = 10 ** decimals;
  const r = Math.round(v * factor) / factor;
  return r === 0 ? 0 : r;
}

/**
 * Phase 3 Write-Once Handoff:
 * Translates a SolvedCandidate from the isolated Warp-to-SDF solver into a standard
 * Catastrophe Lab `WormholeEdge` generator ready to append to `MultiverseGraph.wormholes`.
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
  const fieldLabel =
    candidate.fieldType === 'cusp'
      ? 'Cusp'
      : candidate.fieldType === 'repeller'
        ? 'Barrier'
        : 'Sink';

  const pos: [number, number, number] = [
    roundParam(params.x, 3),
    roundParam(params.y, 3),
    roundParam(params.z, 3),
  ];

  // Match wormholeMultiverse.ts exact intrinsic Y (yaw) -> X (pitch) -> Z (roll) order
  const quat = quaternionFromEulerDeg(
    params.rotY * RAD_TO_DEG,
    params.rotX * RAD_TO_DEG,
    params.rotation * RAD_TO_DEG
  );

  const scale: [number, number, number] = [
    roundParam(params.scaleX, 3),
    roundParam(params.scaleY, 3),
    roundParam(params.scaleZ, 3),
  ];

  return {
    ...base,
    name: `Fitted ${shapeMeta?.label ?? 'SDF'} (${fieldLabel})`,
    shape: shapeId,
    fieldType: mouthField,
    radius: roundParam(params.throatRadius, 3),
    scale,
    gravityRatio: roundParam(params.distortionStrength, 3),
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
