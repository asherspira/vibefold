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
  WORLD_ANCHOR_MAX,
  WORLD_ANCHOR_MIN,
  formatAxisValue,
  simToReal,
  type AxisDomain,
  type ControlAxisDomains,
} from './catastropheDomain.ts';
import {
  DEFAULT_CATASTROPHE_ARROWHEADS,
  type ArrowheadStyleId,
  type CatastropheArrowheadConfig,
} from './catastropheArrowheads.ts';
import { ISO_LAYERS } from './catastropheIso.ts';
import {
  getPersistedAxisLabels,
  sanitizeImportedAxisLabels,
} from './matrixEditor/labels.ts';
import {
  METRIC_PRESETS,
  createDefaultMetricState,
  getMetricPresetMeta,
  type CatastropheMetricState,
  type CatastropheSolverMode,
  type MathTelemetrySample,
  type MetricPresetId,
} from './catastropheMetric.ts';
import type {
  CatastropheInteractionMode,
  CatastropheParticle,
} from './catastropheParticles.ts';
import {
  TARGET_VECTOR_GRID_SIZE,
  createTargetVectorGrid,
  isCellInCalcBounds,
  type BrushFalloffProfile,
  type SolverPace,
  type SolverSeedMode,
  type TargetVectorGrid,
} from './catastropheSolver.ts';
import type { InterpolationMode } from './wormholeAnimation.ts';
import {
  CATASTROPHE_PRESETS,
  MULTIVERSE_PRESETS,
  createBlankCatastropheLabGraph,
  eulerDegFromQuaternion,
  mouthFieldTypeToName,
  MOUTH_FIELD_TYPES,
  normalizeQuaternion,
  parseMouthFieldType,
  parseMultiverseGraphJson,
  quaternionFromEulerDeg,
  type CatastropheLabPresetId,
  type MouthFieldType,
  type MouthOverlapWarning,
  type MultiverseGraph,
  type MultiversePresetId,
  type SerializedCameraKeyframe,
  type UniverseNode,
  type UniverseSkyMode,
  type WormholeEdge,
} from './wormholeMultiverse.ts';
import {
  WORMHOLE_SHAPES,
  parseWormholeShape,
  wormholeShapeIdToName,
} from './wormholeSdf.ts';
import {
  EQUATION_COLOR_PALETTE,
  IDENTITY_MATRIX_EXPRS,
  cloneMatrix3x3Exprs,
  createDefaultMathParameter,
  createDefaultViewProjectionState,
  type AlgebraKind,
  type EquationBandMode,
  type MathParameterDef,
  type Matrix3x3Exprs,
  type ParticleForceSource,
  type PlacedMatrixEquation,
  type ViewProjectionPresetId,
  type ViewProjectionState,
} from './catastropheEquations.ts';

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
  viewProjection?: ViewProjectionState;
  mathParameters?: readonly MathParameterDef[];
  matrixEquations?: readonly PlacedMatrixEquation[];
  selectedEquationId?: string | null;
  particleForceSource?: ParticleForceSource;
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
    showSelfMarker?: boolean;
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
    category: meta?.category ?? (shapeId >= 64 ? 'Polyhedra' : 'Core'),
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
    graphingCalculator: {
      viewProjection: (() => {
        const vp = input.viewProjection ?? createDefaultViewProjectionState();
        const persistedVpLabels = getPersistedAxisLabels(
          'view-projection',
          vp.rowLabels,
          vp.colLabels
        );
        return {
          preset: vp.preset,
          entries: cloneMatrix3x3Exprs(vp.entries),
          ...(persistedVpLabels.rowLabels ? { rowLabels: persistedVpLabels.rowLabels } : {}),
          ...(persistedVpLabels.colLabels ? { colLabels: persistedVpLabels.colLabels } : {}),
        };
      })(),
      parameters: (input.mathParameters ?? []).map((p) => ({
        name: p.name,
        value: roundNum(p.value),
        min: roundNum(p.min),
        max: roundNum(p.max),
        step: roundNum(p.step),
        animated: p.animated,
        speed: roundNum(p.speed),
      })),
      selectedEquationId: input.selectedEquationId ?? null,
      particleForceSource: input.particleForceSource ?? 'combined',
      equations: (input.matrixEquations ?? []).map((eq) => {
        const persistedEqLabels = getPersistedAxisLabels(
          'matrix-equation',
          eq.rowLabels,
          eq.colLabels
        );
        return {
          id: eq.id,
          name: eq.name,
          ...(eq.glyph ? { glyph: eq.glyph } : {}),
          ...(persistedEqLabels.rowLabels ? { rowLabels: persistedEqLabels.rowLabels } : {}),
          ...(persistedEqLabels.colLabels ? { colLabels: persistedEqLabels.colLabels } : {}),
          visible: eq.visible,
          algebra: eq.algebra,
          color: eq.color,
          origin: [roundNum(eq.origin[0]), roundNum(eq.origin[1])] as [number, number],
          matrix: cloneMatrix3x3Exprs(eq.matrix),
          clipRadius: eq.clipRadius !== null ? roundNum(eq.clipRadius) : null,
          shading: {
            enabled: eq.shading.enabled,
            opacity: roundNum(eq.shading.opacity),
            bandSpacing: roundNum(eq.shading.bandSpacing),
            bandMode: eq.shading.bandMode,
            bandContrast: roundNum(eq.shading.bandContrast),
          },
          layers: {
            bands: eq.layers.bands,
            vectors: eq.layers.vectors,
            warpedGrid: eq.layers.warpedGrid,
            folds: eq.layers.folds,
            zeroCurves: eq.layers.zeroCurves,
            warpStrength: roundNum(eq.layers.warpStrength),
          },
        };
      }),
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
      showSelfMarker: input.rendering.showSelfMarker ?? true,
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

/**
 * Copies a JSON string to the system clipboard, falling back to a temporary
 * off-screen textarea when the Async Clipboard API is unavailable.
 */
export async function copyJsonToClipboard(json: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(json);
      return;
    } catch {
      // Fall through to execCommand fallback in restricted iframes
    }
  }
  if (typeof document !== 'undefined') {
    const textarea = document.createElement('textarea');
    textarea.value = json;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    if (ok) return;
  }
  throw new Error('Clipboard write is blocked by your browser.');
}

/**
 * Reads a JSON string directly from the system clipboard.
 */
export async function readJsonFromClipboard(): Promise<string> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
    throw new Error(
      'Direct clipboard reading is blocked in this browser. Open Edit JSON (Code view) and paste with Ctrl/Cmd+V.'
    );
  }
  try {
    const text = await navigator.clipboard.readText();
    if (!text || !text.trim()) {
      throw new Error('Clipboard is empty.');
    }
    return text;
  } catch (err) {
    if (err instanceof Error && err.message === 'Clipboard is empty.') {
      throw err;
    }
    throw new Error(
      'Clipboard permission was denied. Allow clipboard access or open Edit JSON (Code view) to paste directly.'
    );
  }
}

export interface ParsedCatastropheLabScene {
  themePaletteId?: string;
  activePreset: CatastropheLabPresetId | 'custom';
  graph: MultiverseGraph;
  selectedGeneratorId: string | null;
  controlCenter: [number, number];
  orthoScale: number;
  gridDensity: number;
  axisDomains: ControlAxisDomains;
  layers: CatastropheLayersExport;
  arrowheadStyles: CatastropheArrowheadConfig;
  interactionMode: CatastropheInteractionMode;
  metricState: CatastropheMetricState;
  isometricEnabled: boolean;
  isoLayerVisible: boolean[];
  brush: {
    radius: number;
    strength: number;
    falloff: BrushFalloffProfile;
  };
  solver: {
    seedMode: SolverSeedMode;
    pace: SolverPace;
  };
  targetGrid: TargetVectorGrid;
  particles: {
    running: boolean;
    speed: number;
    damping: number;
    items: CatastropheParticle[];
  };
  telemetry: {
    hudOpen: boolean;
    stickyCursor: boolean;
    cursorSimCoords: [number, number];
  };
  viewProjection: ViewProjectionState;
  mathParameters: MathParameterDef[];
  matrixEquations: PlacedMatrixEquation[];
  selectedEquationId: string | null;
  particleForceSource: ParticleForceSource;
  warnings: string[];
}

export interface ParsedWormholeExplorerScene {
  graph: MultiverseGraph;
  keyframes: SerializedCameraKeyframe[];
  warnings: string[];
  themePaletteId?: string;
  activePreset: MultiversePresetId | 'custom';
  observer?: {
    activeUniverseIndex: number;
    camera?: {
      position: [number, number, number];
      quaternion: [number, number, number, number];
      target: [number, number, number];
    };
  };
  rendering?: {
    maxSteps?: number;
    maxCrossings?: number;
    diagnosticMode?: 0 | 1 | 2;
    quality?: number;
    showOverlay3d?: boolean;
    showSelfMarker?: boolean;
  };
  animation?: {
    interpolation?: InterpolationMode;
    durationSec?: number;
    loop?: boolean;
    format?: 'mp4' | 'webm';
  };
  telemetry?: {
    hudOpen?: boolean;
    stickyCursor?: boolean;
  };
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function finiteOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function clampRange(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function parseVec2(v: unknown, fallback: [number, number]): [number, number] {
  if (Array.isArray(v) && v.length >= 2) {
    return [finiteOr(v[0], fallback[0]), finiteOr(v[1], fallback[1])];
  }
  return [...fallback];
}

function parseVec3(v: unknown, fallback: [number, number, number]): [number, number, number] {
  if (Array.isArray(v) && v.length >= 3) {
    return [
      finiteOr(v[0], fallback[0]),
      finiteOr(v[1], fallback[1]),
      finiteOr(v[2], fallback[2]),
    ];
  }
  return [...fallback];
}

function parseQuat4(
  v: unknown,
  fallback: [number, number, number, number] = [0, 0, 0, 1]
): [number, number, number, number] {
  if (Array.isArray(v) && v.length >= 4) {
    const q: [number, number, number, number] = [
      finiteOr(v[0], fallback[0]),
      finiteOr(v[1], fallback[1]),
      finiteOr(v[2], fallback[2]),
      finiteOr(v[3], fallback[3]),
    ];
    return normalizeQuaternion(q);
  }
  return normalizeQuaternion(fallback);
}

function parseAxisDomain(raw: unknown, fallback: AxisDomain): AxisDomain {
  const obj = asRecord(raw);
  if (!obj) return { ...fallback };
  const min = finiteOr(obj.min, fallback.min);
  const max = finiteOr(obj.max, fallback.max);
  return {
    label: typeof obj.label === 'string' ? obj.label : fallback.label,
    unit: typeof obj.unit === 'string' ? obj.unit : fallback.unit,
    min,
    max: Math.abs(max - min) < 1e-6 ? min + 1 : max,
    decimals: Math.round(clampRange(finiteOr(obj.decimals, fallback.decimals), 0, 6)),
  };
}

function parseArrowheadId(raw: unknown, fallback: ArrowheadStyleId): ArrowheadStyleId {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 13) {
    return raw as ArrowheadStyleId;
  }
  return fallback;
}

const VALID_SKY_MODES = new Set<UniverseSkyMode>(['grid', 'texture']);

const VALID_INTERACTION_MODES = new Set<CatastropheInteractionMode>([
  'pan',
  'fire',
  'brush',
  'probe',
  'place-equation',
]);

const VALID_BRUSH_FALLOFFS = new Set<BrushFalloffProfile>([
  'parabolic',
  'hemispherical',
  'sharp',
  'exponential',
  'constant',
]);

const VALID_SOLVER_SEED_MODES = new Set<SolverSeedMode>(['optimize-existing', 'auto-seed']);
const VALID_SOLVER_PACES = new Set<SolverPace>(['cinematic', 'normal', 'fast']);
const VALID_INTERP_MODES = new Set<InterpolationMode>(['lerp', 'smoothstep', 'exp_decay']);

const CATASTROPHE_PRESET_IDS = new Set<string>(CATASTROPHE_PRESETS.map((p) => p.id));
const MULTIVERSE_PRESET_IDS = new Set<string>(MULTIVERSE_PRESETS.map((p) => p.id));
const METRIC_PRESET_IDS = new Set<string>(METRIC_PRESETS.map((p) => p.id));

/**
 * Parses a JSON file previously downloaded via `serializeCatastropheLabScene`
 * back into the complete Catastrophe Lab workspace state.
 */
export function parseCatastropheLabSceneJson(json: string): ParsedCatastropheLabScene {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (err) {
    throw new Error(
      `Invalid JSON file: ${err instanceof Error ? err.message : 'syntax error'}`
    );
  }

  const root = asRecord(raw);
  if (!root) {
    throw new Error('Scene JSON must be a JSON object.');
  }

  const schema = asRecord(root.schema);
  if (schema?.kind === 'wormhole-explorer-scene') {
    throw new Error(
      'This file is a Wormhole Explorer scene. Switch to Explorer mode to upload it.'
    );
  }

  const isCatastropheSchema =
    schema?.kind === 'catastrophe-lab-scene' ||
    Boolean(asRecord(root.sdfMode) || asRecord(root.controlSpace) || asRecord(root.metricMode));
  if (!isCatastropheSchema) {
    throw new Error(
      'Unrecognized JSON format. Please upload a Catastrophe Lab scene JSON file.'
    );
  }

  const warnings: string[] = [];
  const blankGraph = createBlankCatastropheLabGraph();
  const themeObj = asRecord(root.theme);
  const workspaceObj = asRecord(root.workspace);
  const controlObj = asRecord(root.controlSpace);
  const metricObj = asRecord(root.metricMode);
  const sdfObj = asRecord(root.sdfMode);
  const visualsObj = asRecord(root.visuals);
  const telemetryObj = asRecord(root.telemetry);

  const themePaletteId =
    typeof themeObj?.paletteId === 'string' && themeObj.paletteId.trim().length > 0
      ? themeObj.paletteId.trim()
      : undefined;

  const rawPreset = workspaceObj?.activePreset;
  const activePreset: CatastropheLabPresetId | 'custom' =
    typeof rawPreset === 'string' && CATASTROPHE_PRESET_IDS.has(rawPreset)
      ? (rawPreset as CatastropheLabPresetId)
      : 'custom';

  const rawInteraction = workspaceObj?.interactionMode;
  const interactionMode: CatastropheInteractionMode =
    typeof rawInteraction === 'string' &&
    VALID_INTERACTION_MODES.has(rawInteraction as CatastropheInteractionMode)
      ? (rawInteraction as CatastropheInteractionMode)
      : 'pan';

  // Control space & axis domains
  const centerObj = asRecord(controlObj?.center);
  const controlCenter = parseVec2(centerObj?.sim, [0, 0]);
  const orthoScale = clampRange(finiteOr(controlObj?.orthoScale, 4.0), 0.35, 32);
  const gridDensity = clampRange(finiteOr(controlObj?.gridDensity, 1.5), 0.25, 8);
  const domainsObj = asRecord(controlObj?.axisDomains);
  const defaultPresetMeta = CATASTROPHE_PRESETS[0];
  const axisDomains: ControlAxisDomains = {
    x: parseAxisDomain(domainsObj?.x, defaultPresetMeta.xAxis),
    y: parseAxisDomain(domainsObj?.y, defaultPresetMeta.yAxis),
  };

  // Metric mode state
  const defaultMetric = createDefaultMetricState();
  const rawSolverMode = workspaceObj?.solverMode;
  const solverMode: CatastropheSolverMode =
    rawSolverMode === 'metric' || rawSolverMode === 'sdf'
      ? rawSolverMode
      : defaultMetric.solverMode;
  const rawMetricPreset = metricObj?.presetId;
  const metricPreset: MetricPresetId =
    typeof rawMetricPreset === 'string' && METRIC_PRESET_IDS.has(rawMetricPreset)
      ? (rawMetricPreset as MetricPresetId)
      : defaultMetric.metricPreset;
  const pinObj = asRecord(metricObj?.priorPin);
  const priorPin = parseVec2(pinObj?.sim, defaultMetric.priorPin);
  const metricState: CatastropheMetricState = {
    solverMode,
    metricPreset,
    priorPin,
    showDistanceRings:
      typeof metricObj?.showDistanceRings === 'boolean'
        ? metricObj.showDistanceRings
        : defaultMetric.showDistanceRings,
    showCurvature:
      typeof metricObj?.showCurvature === 'boolean'
        ? metricObj.showCurvature
        : defaultMetric.showCurvature,
  };

  // Phase regimes (universes)
  const rawRegimes = Array.isArray(sdfObj?.phaseRegimes) ? sdfObj.phaseRegimes : [];
  const universes: UniverseNode[] = [];
  const seenUniverseIds = new Set<string>();
  for (let i = 0; i < rawRegimes.length; i++) {
    const rec = asRecord(rawRegimes[i]);
    if (!rec) continue;
    const fallbackU = blankGraph.universes[i] ?? blankGraph.universes[0];
    const id =
      typeof rec.id === 'string' && rec.id.trim().length > 0
        ? rec.id.trim()
        : `R${i}`;
    if (seenUniverseIds.has(id)) continue;
    seenUniverseIds.add(id);
    const rawSky = rec.skyMode;
    const skyMode: UniverseSkyMode =
      typeof rawSky === 'string' && VALID_SKY_MODES.has(rawSky as UniverseSkyMode)
        ? (rawSky as UniverseSkyMode)
        : fallbackU.skyMode;
    universes.push({
      id,
      name: typeof rec.name === 'string' && rec.name.trim() ? rec.name : fallbackU.name,
      skyMode,
      textureLayer: -1,
      isHdr: typeof rec.isHdr === 'boolean' ? rec.isHdr : fallbackU.isHdr,
      exposureEv: finiteOr(rec.exposureEv, fallbackU.exposureEv),
      gridVerticalColor:
        typeof rec.gridVerticalColor === 'string'
          ? rec.gridVerticalColor
          : fallbackU.gridVerticalColor,
      gridHorizontalColor:
        typeof rec.gridHorizontalColor === 'string'
          ? rec.gridHorizontalColor
          : fallbackU.gridHorizontalColor,
      gridCols: Math.round(clampRange(finiteOr(rec.gridCols, fallbackU.gridCols), 4, 64)),
      gridRows: Math.round(clampRange(finiteOr(rec.gridRows, fallbackU.gridRows), 2, 32)),
      rotationY: finiteOr(rec.rotationY, fallbackU.rotationY),
      rotationX: finiteOr(rec.rotationX, fallbackU.rotationX),
    });
  }
  if (universes.length === 0) {
    universes.push(...blankGraph.universes.map((u) => ({ ...u })));
  }

  const fallbackSourceId = universes[0].id;
  const fallbackTargetId = universes[1]?.id ?? universes[0].id;

  // Fold generators (wormholes)
  const rawGenerators = Array.isArray(sdfObj?.foldGenerators) ? sdfObj.foldGenerators : [];
  const wormholes: WormholeEdge[] = [];
  let selectedFromGenerator: string | null = null;
  for (let i = 0; i < rawGenerators.length; i++) {
    const rec = asRecord(rawGenerators[i]);
    if (!rec) continue;
    const id =
      typeof rec.id === 'string' && rec.id.trim().length > 0
        ? rec.id.trim()
        : `gen-${i + 1}`;
    const name =
      typeof rec.name === 'string' && rec.name.trim().length > 0
        ? rec.name
        : `Generator ${i + 1}`;

    if (rec.selected === true && selectedFromGenerator === null) {
      selectedFromGenerator = id;
    }

    const shapeObj = asRecord(rec.shape);
    const parsedShape =
      parseWormholeShape(shapeObj?.id ?? shapeObj?.name ?? rec.shape) ?? 0;

    const fieldObj = asRecord(rec.fieldType);
    const parsedField =
      parseMouthFieldType(fieldObj?.id ?? fieldObj?.name ?? rec.fieldType) ?? 0;

    const attrs = asRecord(rec.attributes);
    const radius = clampRange(finiteOr(attrs?.radius, 0.7), 0.08, 6.0);
    const rawScale = parseVec3(attrs?.scale, [1, 1, 1]);
    const scale: [number, number, number] = [
      clampRange(rawScale[0], 0.15, 5.0),
      clampRange(rawScale[1], 0.15, 5.0),
      clampRange(rawScale[2], 0.15, 5.0),
    ];
    const gravityRatio = clampRange(
      finiteOr(attrs?.gravityRatio ?? attrs?.distortionStrength, 0.4),
      0,
      4.0
    );

    const placement = asRecord(rec.placement);
    const eulerObj = asRecord(placement?.eulerDeg);
    const fallbackQuat = eulerObj
      ? quaternionFromEulerDeg(
          finiteOr(eulerObj.yaw, 0),
          finiteOr(eulerObj.pitch, 0),
          finiteOr(eulerObj.roll, 0)
        )
      : ([0, 0, 0, 1] as [number, number, number, number]);
    const placementPos = parseVec3(placement?.simPosition, [0, 0, 0]);
    const placementQuat = placement?.quaternion
      ? parseQuat4(placement.quaternion, fallbackQuat)
      : fallbackQuat;

    const assoc = asRecord(rec.associations);
    const rawMouthA = asRecord(assoc?.mouthA);
    const rawMouthB = asRecord(assoc?.mouthB);

    const rawSrcId =
      (typeof rawMouthA?.universeId === 'string' && rawMouthA.universeId) ||
      (typeof assoc?.sourceRegimeId === 'string' && assoc.sourceRegimeId) ||
      fallbackSourceId;
    const rawDstId =
      (typeof rawMouthB?.universeId === 'string' && rawMouthB.universeId) ||
      (typeof assoc?.targetRegimeId === 'string' && assoc.targetRegimeId) ||
      fallbackTargetId;

    const mouthAUniverseId = seenUniverseIds.has(rawSrcId) ? rawSrcId : fallbackSourceId;
    const mouthBUniverseId = seenUniverseIds.has(rawDstId) ? rawDstId : fallbackTargetId;
    const mouthAPos = rawMouthA?.position
      ? parseVec3(rawMouthA.position, placementPos)
      : placementPos;
    const mouthBPos = rawMouthB?.position
      ? parseVec3(rawMouthB.position, mouthAPos)
      : ([...mouthAPos] as [number, number, number]);
    const mouthAQuat = rawMouthA?.quaternion
      ? parseQuat4(rawMouthA.quaternion, placementQuat)
      : placementQuat;
    const mouthBQuat = rawMouthB?.quaternion
      ? parseQuat4(rawMouthB.quaternion, mouthAQuat)
      : ([...mouthAQuat] as [number, number, number, number]);

    wormholes.push({
      id,
      name,
      shape: parsedShape,
      fieldType: parsedField,
      radius,
      scale,
      gravityRatio,
      mouthA: {
        universeId: mouthAUniverseId,
        position: mouthAPos,
        quaternion: mouthAQuat,
      },
      mouthB: {
        universeId: mouthBUniverseId,
        position: mouthBPos,
        quaternion: mouthBQuat,
      },
    });
  }

  const graph: MultiverseGraph = { universes, wormholes };

  const workspaceSelId =
    typeof workspaceObj?.selectedGeneratorId === 'string'
      ? workspaceObj.selectedGeneratorId
      : null;
  const candidateSelId = workspaceSelId ?? selectedFromGenerator;
  const selectedGeneratorId =
    candidateSelId && wormholes.some((w) => w.id === candidateSelId)
      ? candidateSelId
      : wormholes[0]?.id ?? null;

  // Brush & solver
  const brushObj = asRecord(sdfObj?.brush);
  const rawFalloff = brushObj?.falloff;
  const brush = {
    radius: clampRange(finiteOr(brushObj?.radius, 1.35), 0.25, 5.0),
    strength: clampRange(finiteOr(brushObj?.strength, 0.65), 0.05, 1.0),
    falloff: (typeof rawFalloff === 'string' &&
    VALID_BRUSH_FALLOFFS.has(rawFalloff as BrushFalloffProfile)
      ? rawFalloff
      : 'parabolic') as BrushFalloffProfile,
  };

  const solverObj = asRecord(sdfObj?.solver);
  const rawSeedMode = solverObj?.seedMode;
  const rawPace = solverObj?.pace;
  const solver = {
    seedMode: (typeof rawSeedMode === 'string' &&
    VALID_SOLVER_SEED_MODES.has(rawSeedMode as SolverSeedMode)
      ? rawSeedMode
      : 'optimize-existing') as SolverSeedMode,
    pace: (typeof rawPace === 'string' && VALID_SOLVER_PACES.has(rawPace as SolverPace)
      ? rawPace
      : 'normal') as SolverPace,
  };

  // Painted target vector field
  const fieldObj = asRecord(sdfObj?.targetVectorField);
  const gridSize = Math.round(
    clampRange(finiteOr(fieldObj?.gridSize, TARGET_VECTOR_GRID_SIZE), 4, 64)
  );
  const simMin = finiteOr(fieldObj?.simMin, WORLD_ANCHOR_MIN);
  const simMax = finiteOr(fieldObj?.simMax, WORLD_ANCHOR_MAX);
  const targetGrid = createTargetVectorGrid(
    gridSize,
    simMin,
    simMax > simMin + 1e-4 ? simMax : simMin + 8.0
  );
  const rawCells = Array.isArray(fieldObj?.cells) ? fieldObj.cells : [];
  for (const rawCell of rawCells) {
    const rec = asRecord(rawCell);
    if (!rec) continue;
    const ix = Math.round(finiteOr(rec.ix, NaN));
    const iy = Math.round(finiteOr(rec.iy, NaN));
    if (!Number.isFinite(ix) || !Number.isFinite(iy)) continue;
    const fallbackX = targetGrid.simMin + (ix + 0.5) * targetGrid.cellSize;
    const fallbackY = targetGrid.simMin + (iy + 0.5) * targetGrid.cellSize;
    const [x, y] = parseVec2(rec.simPosition, [fallbackX, fallbackY]);
    const [vx, vy] = parseVec2(rec.vector, [0, 0]);
    const weight = clampRange(finiteOr(rec.weight, 0), 0, 1);
    if (weight <= 0) continue;
    const inBounds = isCellInCalcBounds(targetGrid, ix, iy);
    targetGrid.cells.set(`${ix},${iy}`, {
      ix,
      iy,
      x,
      y,
      vx,
      vy,
      weight,
      inBounds,
    });
    if (inBounds) {
      const idx = iy * targetGrid.size + ix;
      targetGrid.vx[idx] = vx;
      targetGrid.vy[idx] = vy;
      targetGrid.weight[idx] = weight;
    }
  }

  // Particles
  const particlesObj = asRecord(sdfObj?.particles);
  const rawItems = Array.isArray(particlesObj?.items) ? particlesObj.items : [];
  const particleItems: CatastropheParticle[] = [];
  for (let i = 0; i < rawItems.length; i++) {
    const rec = asRecord(rawItems[i]);
    if (!rec) continue;
    const [x, y] = parseVec2(rec.simPosition, [0, 0]);
    const [vx, vy] = parseVec2(rec.velocity, [0, 0]);
    const uIdx = Math.round(
      clampRange(finiteOr(rec.universeIndex, 0), 0, Math.max(0, universes.length - 1))
    );
    const rawTrail = Array.isArray(rec.trail) ? rec.trail : [];
    const trail = rawTrail
      .map((pt) => asRecord(pt))
      .filter((pt): pt is Record<string, unknown> => pt !== null)
      .map((pt) => ({
        x: finiteOr(pt.x, x),
        y: finiteOr(pt.y, y),
        universeIdx: Math.round(
          clampRange(finiteOr(pt.universeIndex, uIdx), 0, Math.max(0, universes.length - 1))
        ),
      }));
    particleItems.push({
      id: Math.round(finiteOr(rec.id, i + 1)),
      x,
      y,
      vx,
      vy,
      universeIdx: uIdx,
      crossings: Math.max(0, Math.round(finiteOr(rec.crossings, 0))),
      insideMouthKey: null,
      lastCrossAge: 0,
      age: Math.max(0, finiteOr(rec.age, 0)),
      trail,
    });
  }
  const particles = {
    running: typeof particlesObj?.running === 'boolean' ? particlesObj.running : true,
    speed: clampRange(finiteOr(particlesObj?.speed, 1.0), 0.1, 4.0),
    damping: clampRange(finiteOr(particlesObj?.damping, 0.75), 0.0, 4.0),
    items: particleItems,
  };

  // Visual layers, arrowheads, isometric
  const layersObj = asRecord(visualsObj?.layers);
  const layers: CatastropheLayersExport = {
    cartesianGrid:
      typeof layersObj?.cartesianGrid === 'boolean' ? layersObj.cartesianGrid : true,
    displacementVectors:
      typeof layersObj?.displacementVectors === 'boolean'
        ? layersObj.displacementVectors
        : true,
    forceVectors:
      typeof layersObj?.forceVectors === 'boolean' ? layersObj.forceVectors : true,
    bifurcationFolds:
      typeof layersObj?.bifurcationFolds === 'boolean' ? layersObj.bifurcationFolds : true,
    phaseRegimes:
      typeof layersObj?.phaseRegimes === 'boolean' ? layersObj.phaseRegimes : true,
    calcBoundary:
      typeof layersObj?.calcBoundary === 'boolean' ? layersObj.calcBoundary : true,
  };

  const arrowObj = asRecord(visualsObj?.arrowheadStyles);
  const arrowheadStyles: CatastropheArrowheadConfig = {
    baseFlat: parseArrowheadId(arrowObj?.baseFlat, DEFAULT_CATASTROPHE_ARROWHEADS.baseFlat),
    baseFolded: parseArrowheadId(
      arrowObj?.baseFolded,
      DEFAULT_CATASTROPHE_ARROWHEADS.baseFolded
    ),
    baseOtherWorld: parseArrowheadId(
      arrowObj?.baseOtherWorld,
      DEFAULT_CATASTROPHE_ARROWHEADS.baseOtherWorld
    ),
    forceField: parseArrowheadId(
      arrowObj?.forceField,
      DEFAULT_CATASTROPHE_ARROWHEADS.forceField
    ),
    probeResult: parseArrowheadId(
      arrowObj?.probeResult,
      DEFAULT_CATASTROPHE_ARROWHEADS.probeResult
    ),
    paintedTarget: parseArrowheadId(
      arrowObj?.paintedTarget,
      DEFAULT_CATASTROPHE_ARROWHEADS.paintedTarget
    ),
    slingshot: parseArrowheadId(arrowObj?.slingshot, DEFAULT_CATASTROPHE_ARROWHEADS.slingshot),
  };

  const isoObj = asRecord(visualsObj?.isometric);
  const isometricEnabled = typeof isoObj?.enabled === 'boolean' ? isoObj.enabled : false;
  const isoVisById = new Map<string, boolean>();
  if (Array.isArray(isoObj?.layers)) {
    for (const item of isoObj.layers) {
      const rec = asRecord(item);
      if (rec && typeof rec.id === 'string' && typeof rec.visible === 'boolean') {
        isoVisById.set(rec.id, rec.visible);
      }
    }
  }
  const isoLayerVisible = ISO_LAYERS.map((layer) => isoVisById.get(layer.id) ?? true);

  // Telemetry
  const telemetry = {
    hudOpen: typeof telemetryObj?.hudOpen === 'boolean' ? telemetryObj.hudOpen : true,
    stickyCursor:
      typeof telemetryObj?.stickyCursor === 'boolean' ? telemetryObj.stickyCursor : false,
    cursorSimCoords: parseVec2(telemetryObj?.cursorSimCoords, [0, 0]),
  };

  // Graphing Calculator (3×3 View Projection, Shared Parameters & Placed 3×3 Matrix Equations)
  const parseMatrix3x3Exprs = (rawMat: unknown, fallback: Matrix3x3Exprs): Matrix3x3Exprs => {
    if (!Array.isArray(rawMat) || rawMat.length !== 3) return cloneMatrix3x3Exprs(fallback);
    const out: Matrix3x3Exprs = cloneMatrix3x3Exprs(fallback);
    for (let r = 0; r < 3; r++) {
      const row = rawMat[r];
      if (!Array.isArray(row) || row.length !== 3) return cloneMatrix3x3Exprs(fallback);
      for (let c = 0; c < 3; c++) {
        out[r][c] = typeof row[c] === 'string' ? row[c] : String(row[c] ?? fallback[r][c]);
      }
    }
    return out;
  };

  const graphCalcObj = asRecord(root.graphingCalculator);
  const rawProjObj = asRecord(graphCalcObj?.viewProjection);
  const validProjPresets = new Set<ViewProjectionPresetId>([
    'identity',
    'rotate',
    'affine-skew',
    'scale',
    'projective-tilt',
    'reflect',
    'custom',
  ]);
  const vpLabels = getPersistedAxisLabels(
    'view-projection',
    sanitizeImportedAxisLabels(rawProjObj?.rowLabels, 3),
    sanitizeImportedAxisLabels(rawProjObj?.colLabels, 3)
  );
  const viewProjection: ViewProjectionState = {
    preset:
      typeof rawProjObj?.preset === 'string' &&
      validProjPresets.has(rawProjObj.preset as ViewProjectionPresetId)
        ? (rawProjObj.preset as ViewProjectionPresetId)
        : 'identity',
    entries: parseMatrix3x3Exprs(rawProjObj?.entries, IDENTITY_MATRIX_EXPRS),
    ...(vpLabels.rowLabels ? { rowLabels: vpLabels.rowLabels } : {}),
    ...(vpLabels.colLabels ? { colLabels: vpLabels.colLabels } : {}),
  };

  const rawParams = Array.isArray(graphCalcObj?.parameters) ? graphCalcObj.parameters : [];
  const mathParameters: MathParameterDef[] = [];
  for (const item of rawParams) {
    const rec = asRecord(item);
    if (!rec || typeof rec.name !== 'string' || !rec.name.trim()) continue;
    const base = createDefaultMathParameter(rec.name.trim());
    mathParameters.push({
      name: rec.name.trim(),
      value: finiteOr(rec.value, base.value),
      min: finiteOr(rec.min, base.min),
      max: finiteOr(rec.max, base.max),
      step: Math.max(0.005, finiteOr(rec.step, base.step)),
      animated: typeof rec.animated === 'boolean' ? rec.animated : false,
      speed: clampRange(finiteOr(rec.speed, base.speed), 0.1, 4.0),
    });
  }

  const rawEqs = Array.isArray(graphCalcObj?.equations) ? graphCalcObj.equations : [];
  const matrixEquations: PlacedMatrixEquation[] = [];
  for (let i = 0; i < rawEqs.length; i++) {
    const rec = asRecord(rawEqs[i]);
    if (!rec) continue;
    const shadingRec = asRecord(rec.shading);
    const layersRec = asRecord(rec.layers);
    const rawAlg = rec.algebra;
    const algebra: AlgebraKind =
      rawAlg === 'complex-2d' || rawAlg === 'pga-2d' ? rawAlg : 'real-homogeneous-2d';
    const rawBandMode = shadingRec?.bandMode;
    const bandMode: EquationBandMode =
      rawBandMode === 'field-magnitude' ? 'field-magnitude' : 'origin-distance';
    const rawClip = rec.clipRadius;
    const clipRadius =
      rawClip === null
        ? null
        : typeof rawClip === 'number' && Number.isFinite(rawClip) && rawClip > 0
          ? clampRange(rawClip, 0.5, 16)
          : 3.2;

    const rawGlyph =
      typeof rec.glyph === 'string' && rec.glyph.trim() ? rec.glyph.trim().slice(0, 4) : undefined;
    const eqLabels = getPersistedAxisLabels(
      'matrix-equation',
      sanitizeImportedAxisLabels(rec.rowLabels, 3),
      sanitizeImportedAxisLabels(rec.colLabels, 3)
    );
    matrixEquations.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id : `eq-import-${i + 1}`,
      name: typeof rec.name === 'string' && rec.name.trim() ? rec.name : `Eq ${i + 1}`,
      ...(rawGlyph ? { glyph: rawGlyph } : {}),
      ...(eqLabels.rowLabels ? { rowLabels: eqLabels.rowLabels } : {}),
      ...(eqLabels.colLabels ? { colLabels: eqLabels.colLabels } : {}),
      visible: typeof rec.visible === 'boolean' ? rec.visible : true,
      algebra,
      color:
        typeof rec.color === 'string' && /^#[0-9a-fA-F]{3,6}$/.test(rec.color)
          ? rec.color
          : EQUATION_COLOR_PALETTE[i % EQUATION_COLOR_PALETTE.length],
      origin: parseVec2(rec.origin, [0, 0]),
      matrix: parseMatrix3x3Exprs(rec.matrix, IDENTITY_MATRIX_EXPRS),
      clipRadius,
      shading: {
        enabled: typeof shadingRec?.enabled === 'boolean' ? shadingRec.enabled : true,
        opacity: clampRange(finiteOr(shadingRec?.opacity, 0.42), 0.05, 0.85),
        bandSpacing: clampRange(finiteOr(shadingRec?.bandSpacing, 0.5), 0.1, 4.0),
        bandMode,
        bandContrast: clampRange(finiteOr(shadingRec?.bandContrast, 0.72), 0.15, 1.0),
      },
      layers: {
        bands: typeof layersRec?.bands === 'boolean' ? layersRec.bands : true,
        vectors: typeof layersRec?.vectors === 'boolean' ? layersRec.vectors : true,
        warpedGrid: typeof layersRec?.warpedGrid === 'boolean' ? layersRec.warpedGrid : true,
        folds: typeof layersRec?.folds === 'boolean' ? layersRec.folds : true,
        zeroCurves: typeof layersRec?.zeroCurves === 'boolean' ? layersRec.zeroCurves : true,
        warpStrength: clampRange(finiteOr(layersRec?.warpStrength, 0.24), 0.02, 0.6),
      },
    });
  }

  const rawSelEqId =
    typeof graphCalcObj?.selectedEquationId === 'string' ? graphCalcObj.selectedEquationId : null;
  const selectedEquationId =
    rawSelEqId && matrixEquations.some((e) => e.id === rawSelEqId)
      ? rawSelEqId
      : matrixEquations[0]?.id ?? null;

  const rawForceSource = graphCalcObj?.particleForceSource;
  const particleForceSource: ParticleForceSource =
    rawForceSource === 'sdf-only' || rawForceSource === 'equations-only'
      ? rawForceSource
      : 'combined';

  return {
    themePaletteId,
    activePreset,
    graph,
    selectedGeneratorId,
    controlCenter,
    orthoScale,
    gridDensity,
    axisDomains,
    layers,
    arrowheadStyles,
    interactionMode,
    metricState,
    isometricEnabled,
    isoLayerVisible,
    brush,
    solver,
    targetGrid,
    particles,
    telemetry,
    viewProjection,
    mathParameters,
    matrixEquations,
    selectedEquationId,
    particleForceSource,
    warnings,
  };
}

/**
 * Parses either a full Wormhole Explorer scene JSON (`serializeWormholeExplorerScene`)
 * or a Multiverse Architect topology JSON (`serializeMultiverseGraph`).
 */
export function parseWormholeExplorerSceneJson(json: string): ParsedWormholeExplorerScene {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (err) {
    throw new Error(
      `Invalid JSON file: ${err instanceof Error ? err.message : 'syntax error'}`
    );
  }

  const root = asRecord(raw);
  if (!root) {
    throw new Error('Scene JSON must be a JSON object.');
  }

  const schema = asRecord(root.schema);
  if (schema?.kind === 'catastrophe-lab-scene') {
    throw new Error(
      'This file is a Catastrophe Lab scene. Switch to Catastrophe Lab to upload it.'
    );
  }

  // Core topology + keyframes validation reuses parseMultiverseGraphJson
  const base = parseMultiverseGraphJson(json);

  const themeObj = asRecord(root.theme);
  const themePaletteId =
    typeof themeObj?.paletteId === 'string' && themeObj.paletteId.trim().length > 0
      ? themeObj.paletteId.trim()
      : undefined;

  const rawPreset = root.preset;
  const activePreset: MultiversePresetId | 'custom' =
    typeof rawPreset === 'string' && MULTIVERSE_PRESET_IDS.has(rawPreset)
      ? (rawPreset as MultiversePresetId)
      : 'custom';

  const maxUniverseIdx = Math.max(0, base.graph.universes.length - 1);
  const observerObj = asRecord(root.observer);
  let observer: ParsedWormholeExplorerScene['observer'];
  if (observerObj) {
    let activeUniverseIndex = Math.round(
      clampRange(finiteOr(observerObj.activeUniverseIndex, 0), 0, maxUniverseIdx)
    );
    if (typeof observerObj.activeUniverseId === 'string') {
      const byId = base.graph.universes.findIndex(
        (u) => u.id === observerObj.activeUniverseId
      );
      if (byId >= 0) activeUniverseIndex = byId;
    }
    const camObj = asRecord(observerObj.camera);
    const camera =
      camObj && Array.isArray(camObj.position)
        ? {
            position: parseVec3(camObj.position, [0, 0, -0.15]),
            quaternion: parseQuat4(camObj.quaternion, [0, 0, 0, 1]),
            target: parseVec3(camObj.target, [0, 0, 3]),
          }
        : undefined;
    observer = { activeUniverseIndex, camera };
  }

  const renderingObj = asRecord(root.rendering);
  let rendering: ParsedWormholeExplorerScene['rendering'];
  if (renderingObj) {
    const rawDiag = renderingObj.diagnosticMode;
    const diagnosticMode: 0 | 1 | 2 | undefined =
      rawDiag === 0 || rawDiag === 1 || rawDiag === 2 ? rawDiag : undefined;
    rendering = {
      ...(typeof renderingObj.maxSteps === 'number' && Number.isFinite(renderingObj.maxSteps)
        ? { maxSteps: Math.round(clampRange(renderingObj.maxSteps, 16, 256)) }
        : {}),
      ...(typeof renderingObj.maxCrossings === 'number' &&
      Number.isFinite(renderingObj.maxCrossings)
        ? { maxCrossings: Math.round(clampRange(renderingObj.maxCrossings, 1, 24)) }
        : {}),
      ...(diagnosticMode !== undefined ? { diagnosticMode } : {}),
      ...(typeof renderingObj.quality === 'number' && Number.isFinite(renderingObj.quality)
        ? { quality: clampRange(renderingObj.quality, 0.25, 2.0) }
        : {}),
      ...(typeof renderingObj.showOverlay3d === 'boolean'
        ? { showOverlay3d: renderingObj.showOverlay3d }
        : {}),
      ...(typeof renderingObj.showSelfMarker === 'boolean'
        ? { showSelfMarker: renderingObj.showSelfMarker }
        : {}),
    };
  }

  const animObj = asRecord(root.animation);
  let animation: ParsedWormholeExplorerScene['animation'];
  if (animObj) {
    const rawInterp = animObj.interpolation;
    const rawFormat = animObj.format;
    animation = {
      ...(typeof rawInterp === 'string' &&
      VALID_INTERP_MODES.has(rawInterp as InterpolationMode)
        ? { interpolation: rawInterp as InterpolationMode }
        : {}),
      ...(typeof animObj.durationSec === 'number' && Number.isFinite(animObj.durationSec)
        ? { durationSec: clampRange(animObj.durationSec, 1, 120) }
        : {}),
      ...(typeof animObj.loop === 'boolean' ? { loop: animObj.loop } : {}),
      ...(rawFormat === 'mp4' || rawFormat === 'webm' ? { format: rawFormat } : {}),
    };
  }

  const telemetryObj = asRecord(root.telemetry);
  const telemetry = telemetryObj
    ? {
        ...(typeof telemetryObj.hudOpen === 'boolean'
          ? { hudOpen: telemetryObj.hudOpen }
          : {}),
        ...(typeof telemetryObj.stickyCursor === 'boolean'
          ? { stickyCursor: telemetryObj.stickyCursor }
          : {}),
      }
    : undefined;

  return {
    graph: base.graph,
    keyframes: base.keyframes,
    warnings: base.warnings,
    themePaletteId,
    activePreset,
    observer,
    rendering,
    animation,
    telemetry,
  };
}

