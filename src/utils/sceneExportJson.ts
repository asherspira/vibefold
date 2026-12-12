/**
 * Complete scene JSON serialization for both Catastrophe Lab (SDF Mode + Metric Mode)
 * and Wormhole Explorer.
 *
 * Captures every placed object, geometric/physical attribute, universe/regime
 * association, calibrated control space, visual layer state, painted target
 * vector field, active particles, camera/observer state, and theme palette.
 */

import {
  DEFAULT_CALIBRATION_SPAN,
  formatAxisValue,
  simToReal,
  type ControlAxisDomains,
} from './catastropheDomain.ts';
import type { CatastropheArrowheadConfig } from './catastropheArrowheads.ts';
import { ISO_LAYERS } from './catastropheIso.ts';
import {
  getMetricPresetMeta,
  type CatastropheMetricState,
  type MathTelemetrySample,
} from './catastropheMetric.ts';
import type {
  CatastropheInteractionMode,
  CatastropheParticle,
} from './catastropheParticles.ts';
import type {
  BrushFalloffProfile,
  SolverPace,
  SolverSeedMode,
  TargetVectorGrid,
} from './catastropheSolver.ts';
import type { InterpolationMode } from './wormholeAnimation.ts';
import {
  eulerDegFromQuaternion,
  mouthFieldTypeToName,
  MOUTH_FIELD_TYPES,
  normalizeQuaternion,
  type CatastropheLabPresetId,
  type MouthFieldType,
  type MouthOverlapWarning,
  type MultiverseGraph,
  type MultiversePresetId,
  type SerializedCameraKeyframe,
  type UniverseNode,
  type WormholeEdge,
} from './wormholeMultiverse.ts';
import { WORMHOLE_SHAPES, wormholeShapeIdToName } from './wormholeSdf.ts';

export interface SceneExportThemeInfo {
  paletteId: string;
  paletteName: string;
  isDark: boolean;
}

export interface CatastropheLayersExport {
  cartesianGrid: boolean;
  displacementVectors: boolean;
  forceVectors: boolean;
  bifurcationFolds: boolean;
  phaseRegimes: boolean;
  calcBoundary: boolean;
}

export interface CatastropheSceneExportInput {
  exportedAt?: string;
  theme: SceneExportThemeInfo;
  activePreset: CatastropheLabPresetId | 'custom';
  graph: MultiverseGraph;
  selectedGeneratorId: string | null;
  controlCenter: readonly [number, number];
  orthoScale: number;
  gridDensity: number;
  axisDomains: ControlAxisDomains;
  layers: CatastropheLayersExport;
  arrowheadStyles: CatastropheArrowheadConfig;
  interactionMode: CatastropheInteractionMode;
  metricState: CatastropheMetricState;
  isometricEnabled: boolean;
  isoLayerVisible: readonly boolean[];
  brush: {
    radius: number;
    strength: number;
    falloff: BrushFalloffProfile;
  };
  solver: {
    seedMode: SolverSeedMode;
    pace: SolverPace;
    isSolving: boolean;
    fitError: number | null;
    evaluations: number;
  };
  targetGrid: TargetVectorGrid;
  particles: {
    running: boolean;
    speed: number;
    damping: number;
    items: readonly CatastropheParticle[];
  };
  telemetry: {
    hudOpen: boolean;
    stickyCursor: boolean;
    cursorSimCoords: readonly [number, number];
    sample: MathTelemetrySample | null;
  };
}

export interface WormholeExplorerSceneExportInput {
  exportedAt?: string;
  theme: SceneExportThemeInfo;
  activePreset: MultiversePresetId | 'custom';
  graph: MultiverseGraph;
  activeUniverseIndex: number;
  camera: {
    position: readonly [number, number, number];
    quaternion: readonly [number, number, number, number];
    target: readonly [number, number, number];
    clearance?: number;
  };
  rendering: {
    maxSteps: number;
    maxCrossings: number;
    diagnosticMode: 0 | 1 | 2;
    quality: number;
    showOverlay3d: boolean;
  };
  skyFileLabelsByUniverseId?: Readonly<Record<string, string | null | undefined>>;
  overlaps?: readonly MouthOverlapWarning[];
  keyframes?: readonly SerializedCameraKeyframe[];
  animation?: {
    interpolation: InterpolationMode;
    durationSec: number;
    loop: boolean;
    format: 'mp4' | 'webm';
  };
  telemetry?: {
    hudOpen: boolean;
    stickyCursor: boolean;
    sample: MathTelemetrySample | null;
  };
}

function roundNum(v: number, digits = 6): number {
  if (!Number.isFinite(v)) return 0;
  const scale = Math.pow(10, digits);
  const rounded = Math.round(v * scale) / scale;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function roundVec3(v: readonly [number, number, number]): [number, number, number] {
  return [roundNum(v[0]), roundNum(v[1]), roundNum(v[2])];
}

function roundQuat(q: readonly [number, number, number, number]): [number, number, number, number] {
  const n = normalizeQuaternion(q);
  return [roundNum(n[0]), roundNum(n[1]), roundNum(n[2]), roundNum(n[3])];
}

function describeShape(shapeId: WormholeEdge['shape']) {
  const meta = WORMHOLE_SHAPES[shapeId];
  return {
    id: shapeId,
    name: wormholeShapeIdToName(shapeId),
    label: meta?.label ?? wormholeShapeIdToName(shapeId),
    category: meta?.category ?? 'Core',
  };
}

function describeFieldType(fieldType?: MouthFieldType) {
  const safe: MouthFieldType = fieldType === 1 ? 1 : fieldType === 2 ? 2 : 0;
  const meta = MOUTH_FIELD_TYPES.find((f) => f.id === safe) ?? MOUTH_FIELD_TYPES[0];
  return {
    id: safe,
    name: mouthFieldTypeToName(safe),
    label: meta.label,
    shortLabel: meta.shortLabel,
  };
}

function buildUniverseAssociations(graph: MultiverseGraph) {
  const byUniverse = new Map<
    string,
    {
      connectedWormholeIds: string[];
      mouths: Array<{
        wormholeId: string;
        wormholeName: string;
        end: 'A' | 'B';
        partnerUniverseId: string;
      }>;
    }
  >();

  for (const u of graph.universes) {
    byUniverse.set(u.id, { connectedWormholeIds: [], mouths: [] });
  }

  for (const wh of graph.wormholes) {
    const recA = byUniverse.get(wh.mouthA.universeId);
    if (recA) {
      if (!recA.connectedWormholeIds.includes(wh.id)) recA.connectedWormholeIds.push(wh.id);
      recA.mouths.push({
        wormholeId: wh.id,
        wormholeName: wh.name,
        end: 'A',
        partnerUniverseId: wh.mouthB.universeId,
      });
    }
    const recB = byUniverse.get(wh.mouthB.universeId);
    if (recB) {
      if (!recB.connectedWormholeIds.includes(wh.id)) recB.connectedWormholeIds.push(wh.id);
      recB.mouths.push({
        wormholeId: wh.id,
        wormholeName: wh.name,
        end: 'B',
        partnerUniverseId: wh.mouthA.universeId,
      });
    }
  }

  return byUniverse;
}

/**
 * Serializes the complete Catastrophe Lab scene (both SDF Mode and Metric Mode state,
 * fold generators, phase regimes & associations, calibrated axis domains, visual layers,
 * arrowhead styles, isometric layer flags, painted target vector field, particles,
 * telemetry snapshot, and active color palette) into formatted JSON.
 */
export function serializeCatastropheLabScene(input: CatastropheSceneExportInput): string {
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const universeNameById = new Map(input.graph.universes.map((u) => [u.id, u.name]));
  const assocByUniverse = buildUniverseAssociations(input.graph);

  const centerRealX = simToReal(
    input.controlCenter[0],
    DEFAULT_CALIBRATION_SPAN,
    input.axisDomains.x
  );
  const centerRealY = simToReal(
    input.controlCenter[1],
    DEFAULT_CALIBRATION_SPAN,
    input.axisDomains.y
  );

  const pinRealX = simToReal(
    input.metricState.priorPin[0],
    DEFAULT_CALIBRATION_SPAN,
    input.axisDomains.x
  );
  const pinRealY = simToReal(
    input.metricState.priorPin[1],
    DEFAULT_CALIBRATION_SPAN,
    input.axisDomains.y
  );
  const metricPresetMeta = getMetricPresetMeta(input.metricState.metricPreset);

  const paintedCells = Array.from(input.targetGrid.cells.values())
    .sort((a, b) => (a.iy !== b.iy ? a.iy - b.iy : a.ix - b.ix))
    .map((cell) => ({
      ix: cell.ix,
      iy: cell.iy,
      simPosition: [roundNum(cell.x), roundNum(cell.y)] as [number, number],
      calibratedPosition: [
        roundNum(simToReal(cell.x, DEFAULT_CALIBRATION_SPAN, input.axisDomains.x)),
        roundNum(simToReal(cell.y, DEFAULT_CALIBRATION_SPAN, input.axisDomains.y)),
      ] as [number, number],
      vector: [roundNum(cell.vx), roundNum(cell.vy)] as [number, number],
      weight: roundNum(cell.weight),
      inBounds: cell.inBounds,
    }));

  const inBoundsCellCount = paintedCells.filter((c) => c.inBounds).length;
  const excludedCellCount = paintedCells.length - inBoundsCellCount;

  const phaseRegimes = input.graph.universes.map((u, index) => {
    const assoc = assocByUniverse.get(u.id) ?? { connectedWormholeIds: [], mouths: [] };
    return {
      index,
      id: u.id,
      name: u.name,
      skyMode: u.skyMode,
      gridVerticalColor: u.gridVerticalColor,
      gridHorizontalColor: u.gridHorizontalColor,
      gridCols: u.gridCols,
      gridRows: u.gridRows,
      rotationY: roundNum(u.rotationY),
      rotationX: roundNum(u.rotationX),
      associations: {
        connectedGeneratorIds: assoc.connectedWormholeIds,
        mouths: assoc.mouths,
      },
    };
  });

  const foldGenerators = input.graph.wormholes.map((gen, index) => {
    const qA = normalizeQuaternion(gen.mouthA.quaternion);
    const euler = eulerDegFromQuaternion(qA);
    const realX = simToReal(gen.mouthA.position[0], DEFAULT_CALIBRATION_SPAN, input.axisDomains.x);
    const realY = simToReal(gen.mouthA.position[1], DEFAULT_CALIBRATION_SPAN, input.axisDomains.y);
    return {
      index,
      id: gen.id,
      name: gen.name,
      selected: gen.id === input.selectedGeneratorId,
      shape: describeShape(gen.shape),
      fieldType: describeFieldType(gen.fieldType),
      attributes: {
        radius: roundNum(gen.radius),
        scale: roundVec3(gen.scale),
        distortionStrength: roundNum(gen.gravityRatio),
        gravityRatio: roundNum(gen.gravityRatio),
      },
      placement: {
        simPosition: roundVec3(gen.mouthA.position),
        calibratedPosition: {
          x: roundNum(realX),
          y: roundNum(realY),
          z: roundNum(gen.mouthA.position[2]),
          formattedX: formatAxisValue(realX, input.axisDomains.x),
          formattedY: formatAxisValue(realY, input.axisDomains.y),
        },
        quaternion: roundQuat(qA),
        eulerDeg: {
          yaw: roundNum(euler[0], 3),
          pitch: roundNum(euler[1], 3),
          roll: roundNum(euler[2], 3),
        },
      },
      associations: {
        sourceRegimeId: gen.mouthA.universeId,
        sourceRegimeName: universeNameById.get(gen.mouthA.universeId) ?? gen.mouthA.universeId,
        targetRegimeId: gen.mouthB.universeId,
        targetRegimeName: universeNameById.get(gen.mouthB.universeId) ?? gen.mouthB.universeId,
        mouthA: {
          universeId: gen.mouthA.universeId,
          position: roundVec3(gen.mouthA.position),
          quaternion: roundQuat(gen.mouthA.quaternion),
        },
        mouthB: {
          universeId: gen.mouthB.universeId,
          position: roundVec3(gen.mouthB.position),
          quaternion: roundQuat(gen.mouthB.quaternion),
        },
      },
    };
  });

  const particleItems = input.particles.items.map((p) => {
    const regimeId = input.graph.universes[p.universeIdx]?.id ?? `R${p.universeIdx}`;
    return {
      id: p.id,
      simPosition: [roundNum(p.x), roundNum(p.y)] as [number, number],
      calibratedPosition: [
        roundNum(simToReal(p.x, DEFAULT_CALIBRATION_SPAN, input.axisDomains.x)),
        roundNum(simToReal(p.y, DEFAULT_CALIBRATION_SPAN, input.axisDomains.y)),
      ] as [number, number],
      velocity: [roundNum(p.vx), roundNum(p.vy)] as [number, number],
      universeIndex: p.universeIdx,
      regimeId,
      crossings: p.crossings,
      age: roundNum(p.age, 4),
      trail: p.trail.map((pt) => ({
        x: roundNum(pt.x),
        y: roundNum(pt.y),
        universeIndex: pt.universeIdx,
      })),
    };
  });

  const payload = {
    schema: {
      kind: 'catastrophe-lab-scene' as const,
      version: 1 as const,
      exportedAt,
    },
    theme: {
      paletteId: input.theme.paletteId,
      paletteName: input.theme.paletteName,
      isDark: input.theme.isDark,
    },
    workspace: {
      solverMode: input.metricState.solverMode,
      activePreset: input.activePreset,
      interactionMode: input.interactionMode,
      selectedGeneratorId: input.selectedGeneratorId,
    },
    controlSpace: {
      calibrationSpan: DEFAULT_CALIBRATION_SPAN,
      orthoScale: roundNum(input.orthoScale),
      gridDensity: roundNum(input.gridDensity),
      center: {
        sim: [roundNum(input.controlCenter[0]), roundNum(input.controlCenter[1])] as [number, number],
        calibrated: [roundNum(centerRealX), roundNum(centerRealY)] as [number, number],
        formatted: [
          formatAxisValue(centerRealX, input.axisDomains.x),
          formatAxisValue(centerRealY, input.axisDomains.y),
        ] as [string, string],
      },
      axisDomains: {
        x: { ...input.axisDomains.x },
        y: { ...input.axisDomains.y },
      },
    },
    metricMode: {
      presetId: input.metricState.metricPreset,
      label: metricPresetMeta.label,
      lineElement: metricPresetMeta.lineElement,
      metricFormula: metricPresetMeta.metricFormula,
      curvatureFormula: metricPresetMeta.curvatureFormula,
      priorPin: {
        sim: [roundNum(input.metricState.priorPin[0]), roundNum(input.metricState.priorPin[1])] as [
          number,
          number,
        ],
        calibrated: [roundNum(pinRealX), roundNum(pinRealY)] as [number, number],
        formatted: [
          formatAxisValue(pinRealX, input.axisDomains.x),
          formatAxisValue(pinRealY, input.axisDomains.y),
        ] as [string, string],
      },
      showDistanceRings: input.metricState.showDistanceRings,
      showCurvature: input.metricState.showCurvature,
    },
    sdfMode: {
      phaseRegimes,
      foldGenerators,
      brush: {
        radius: roundNum(input.brush.radius),
        strength: roundNum(input.brush.strength),
        falloff: input.brush.falloff,
      },
      solver: {
        seedMode: input.solver.seedMode,
        pace: input.solver.pace,
        isSolving: input.solver.isSolving,
        fitError: input.solver.fitError !== null ? roundNum(input.solver.fitError) : null,
        evaluations: input.solver.evaluations,
      },
      targetVectorField: {
        gridSize: input.targetGrid.size,
        simMin: input.targetGrid.simMin,
        simMax: input.targetGrid.simMax,
        cellSize: roundNum(input.targetGrid.cellSize),
        inBoundsCount: inBoundsCellCount,
        excludedCount: excludedCellCount,
        cells: paintedCells,
      },
      particles: {
        running: input.particles.running,
        speed: roundNum(input.particles.speed),
        damping: roundNum(input.particles.damping),
        count: particleItems.length,
        items: particleItems,
      },
    },
    visuals: {
      layers: { ...input.layers },
      arrowheadStyles: { ...input.arrowheadStyles },
      isometric: {
        enabled: input.isometricEnabled,
        layers: ISO_LAYERS.map((layer, idx) => ({
          id: layer.id,
          label: layer.label,
          visible: input.isoLayerVisible[idx] !== false,
        })),
      },
    },
    telemetry: {
      hudOpen: input.telemetry.hudOpen,
      stickyCursor: input.telemetry.stickyCursor,
      cursorSimCoords: [
        roundNum(input.telemetry.cursorSimCoords[0]),
        roundNum(input.telemetry.cursorSimCoords[1]),
      ] as [number, number],
      sample: input.telemetry.sample,
    },
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Serializes the complete Wormhole Explorer scene into formatted JSON.
 *
 * Keeps top-level `version`, `universes`, `wormholes`, and `keyframes` 100% compatible
 * with `parseMultiverseGraphJson` so downloaded files can also be re-imported directly
 * into Multiverse Architect, while adding full scene metadata, camera pose, observer
 * state, rendering settings, associations, Euler orientations, overlaps, and theme.
 */
export function serializeWormholeExplorerScene(input: WormholeExplorerSceneExportInput): string {
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const safeRoom = Math.max(
    0,
    Math.min(Math.max(0, input.graph.universes.length - 1), Math.round(input.activeUniverseIndex))
  );
  const activeUniverse: UniverseNode | undefined = input.graph.universes[safeRoom];
  const universeNameById = new Map(input.graph.universes.map((u) => [u.id, u.name]));
  const assocByUniverse = buildUniverseAssociations(input.graph);

  const serializedKeyframes: SerializedCameraKeyframe[] | undefined =
    input.keyframes && input.keyframes.length > 0
      ? input.keyframes.map((kf, idx) => {
          const roomIdx = Math.max(
            0,
            Math.min(Math.max(0, input.graph.universes.length - 1), Math.round(kf.room))
          );
          return {
            id: kf.id ?? `kf-${idx + 1}`,
            ...(kf.label ? { label: kf.label } : {}),
            universeId: kf.universeId ?? input.graph.universes[roomIdx]?.id,
            room: roomIdx,
            position: roundVec3(kf.position),
            quaternion: roundQuat(kf.quaternion),
            target: roundVec3(kf.target),
          };
        })
      : undefined;

  const diagnosticModeName =
    input.rendering.diagnosticMode === 1
      ? 'diagnostic'
      : input.rendering.diagnosticMode === 2
        ? 'raw-data'
        : 'normal';

  const payload = {
    version: 1 as const,
    schema: {
      kind: 'wormhole-explorer-scene' as const,
      version: 1 as const,
      exportedAt,
    },
    theme: {
      paletteId: input.theme.paletteId,
      paletteName: input.theme.paletteName,
      isDark: input.theme.isDark,
    },
    preset: input.activePreset,
    observer: {
      activeUniverseIndex: safeRoom,
      activeUniverseId: activeUniverse?.id ?? null,
      activeUniverseName: activeUniverse?.name ?? null,
      camera: {
        position: roundVec3(input.camera.position),
        quaternion: roundQuat(input.camera.quaternion),
        target: roundVec3(input.camera.target),
        ...(input.camera.clearance !== undefined
          ? { clearance: roundNum(input.camera.clearance) }
          : {}),
      },
    },
    rendering: {
      maxSteps: Math.round(input.rendering.maxSteps),
      maxCrossings: Math.round(input.rendering.maxCrossings),
      diagnosticMode: input.rendering.diagnosticMode,
      diagnosticModeName,
      quality: roundNum(input.rendering.quality),
      showOverlay3d: input.rendering.showOverlay3d,
    },
    universes: input.graph.universes.map((u, index) => {
      const { textureLayer, ...rest } = u;
      const fileLabel = input.skyFileLabelsByUniverseId?.[u.id] ?? null;
      const assoc = assocByUniverse.get(u.id) ?? { connectedWormholeIds: [], mouths: [] };
      return {
        ...rest,
        index,
        ...(u.skyMode === 'texture' || textureLayer >= 0 ? { hadCustomTexture: true } : {}),
        ...(fileLabel ? { customSkyFileLabel: fileLabel } : {}),
        associations: {
          connectedWormholeIds: assoc.connectedWormholeIds,
          mouths: assoc.mouths,
        },
      };
    }),
    wormholes: input.graph.wormholes.map((wh, index) => {
      const eulerA = eulerDegFromQuaternion(wh.mouthA.quaternion);
      const eulerB = eulerDegFromQuaternion(wh.mouthB.quaternion);
      return {
        index,
        id: wh.id,
        name: wh.name,
        shape: wormholeShapeIdToName(wh.shape),
        shapeMeta: describeShape(wh.shape),
        ...(wh.fieldType !== undefined && wh.fieldType !== 0
          ? { fieldType: mouthFieldTypeToName(wh.fieldType) }
          : {}),
        radius: roundNum(wh.radius),
        scale: roundVec3(wh.scale),
        gravityRatio: roundNum(wh.gravityRatio),
        mouthA: {
          universeId: wh.mouthA.universeId,
          universeName: universeNameById.get(wh.mouthA.universeId) ?? wh.mouthA.universeId,
          position: roundVec3(wh.mouthA.position),
          quaternion: roundQuat(wh.mouthA.quaternion),
          eulerDeg: {
            yaw: roundNum(eulerA[0], 3),
            pitch: roundNum(eulerA[1], 3),
            roll: roundNum(eulerA[2], 3),
          },
        },
        mouthB: {
          universeId: wh.mouthB.universeId,
          universeName: universeNameById.get(wh.mouthB.universeId) ?? wh.mouthB.universeId,
          position: roundVec3(wh.mouthB.position),
          quaternion: roundQuat(wh.mouthB.quaternion),
          eulerDeg: {
            yaw: roundNum(eulerB[0], 3),
            pitch: roundNum(eulerB[1], 3),
            roll: roundNum(eulerB[2], 3),
          },
        },
        associations: {
          isSameUniverseShortcut: wh.mouthA.universeId === wh.mouthB.universeId,
          bridges: [wh.mouthA.universeId, wh.mouthB.universeId] as [string, string],
        },
      };
    }),
    ...(serializedKeyframes ? { keyframes: serializedKeyframes } : {}),
    ...(input.animation ? { animation: { ...input.animation } } : {}),
    ...(input.overlaps && input.overlaps.length > 0 ? { overlaps: [...input.overlaps] } : {}),
    ...(input.telemetry ? { telemetry: { ...input.telemetry } } : {}),
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Triggers a client-side JSON file download with a timestamped filename.
 */
export function triggerJsonFileDownload(json: string, filenamePrefix: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `${filenamePrefix}-${stamp}.json`;
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
