import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseCatastropheLabSceneJson,
  parseWormholeExplorerSceneJson,
  serializeCatastropheLabScene,
  serializeWormholeExplorerScene,
} from './sceneExportJson.ts';
import {
  createCatastropheLabGraph,
  createPresetMultiverseGraph,
  parseMultiverseGraphJson,
} from './wormholeMultiverse.ts';
import { DEFAULT_CATASTROPHE_ARROWHEADS } from './catastropheArrowheads.ts';
import { DEFAULT_ISO_LAYER_VISIBILITY } from './catastropheIso.ts';
import { createDefaultMetricState } from './catastropheMetric.ts';
import { createTargetVectorGrid, groomTargetVectorGrid } from './catastropheSolver.ts';

test('serializeCatastropheLabScene captures complete SDF Mode scene with generators, associations, calibrated domains, painted vectors, particles, and layers', () => {
  const graph = createCatastropheLabGraph('au-housing-credit');
  const grid = createTargetVectorGrid();
  groomTargetVectorGrid(grid, -1.2, 0.4, -0.4, 0.1, 1.4, 0.7, 'parabolic');

  const json = serializeCatastropheLabScene({
    exportedAt: '2026-12-12T15:10:00.000Z',
    theme: { paletteId: 'mandella', paletteName: 'Mandella', isDark: true },
    activePreset: 'au-housing-credit',
    graph,
    selectedGeneratorId: 'gen-1',
    controlCenter: [0.25, -0.5],
    orthoScale: 4.0,
    gridDensity: 1.5,
    axisDomains: {
      x: { label: 'Cash Rate', unit: '%', min: 0.25, max: 7.5, decimals: 2 },
      y: { label: 'Credit Flow', unit: '$B/mo', min: 5, max: 40, decimals: 1 },
    },
    layers: {
      cartesianGrid: true,
      displacementVectors: true,
      forceVectors: false,
      bifurcationFolds: true,
      phaseRegimes: true,
      calcBoundary: true,
    },
    arrowheadStyles: DEFAULT_CATASTROPHE_ARROWHEADS,
    interactionMode: 'brush',
    metricState: createDefaultMetricState(),
    isometricEnabled: true,
    isoLayerVisible: DEFAULT_ISO_LAYER_VISIBILITY.map((_, i) => i !== 2),
    brush: { radius: 1.4, strength: 0.7, falloff: 'parabolic' },
    solver: {
      seedMode: 'optimize-existing',
      pace: 'normal',
      isSolving: false,
      fitError: 0.0123,
      evaluations: 420,
    },
    targetGrid: grid,
    particles: {
      running: true,
      speed: 1.25,
      damping: 0.6,
      items: [
        {
          id: 7,
          x: -0.5,
          y: 0.25,
          vx: 0.4,
          vy: -0.2,
          universeIdx: 1,
          crossings: 2,
          insideMouthKey: null,
          lastCrossAge: 0.5,
          age: 1.75,
          trail: [{ x: -0.6, y: 0.3, universeIdx: 0 }],
        },
      ],
    },
    telemetry: {
      hudOpen: true,
      stickyCursor: true,
      cursorSimCoords: [-1.0, 0.5],
      sample: null,
    },
  });

  const parsed = JSON.parse(json);
  assert.deepEqual(parsed.schema, {
    kind: 'catastrophe-lab-scene',
    version: 1,
    exportedAt: '2026-12-12T15:10:00.000Z',
  });
  assert.equal(parsed.theme.paletteName, 'Mandella');
  assert.equal(parsed.workspace.solverMode, 'sdf');
  assert.equal(parsed.workspace.activePreset, 'au-housing-credit');
  assert.equal(parsed.controlSpace.axisDomains.x.label, 'Cash Rate');

  // Phase regimes & associations
  assert.equal(parsed.sdfMode.phaseRegimes.length, 4);
  assert.deepEqual(parsed.sdfMode.phaseRegimes[0].associations.connectedGeneratorIds, [
    'gen-1',
    'gen-2',
  ]);

  // Fold generators with placement, attributes, and regime associations
  assert.equal(parsed.sdfMode.foldGenerators.length, 2);
  const gen1 = parsed.sdfMode.foldGenerators[0];
  assert.equal(gen1.id, 'gen-1');
  assert.equal(gen1.selected, true);
  assert.equal(gen1.fieldType.name, 'attractor');
  assert.equal(gen1.shape.name, 'sphere');
  assert.equal(gen1.associations.sourceRegimeId, 'R0');
  assert.equal(gen1.associations.targetRegimeId, 'R1');
  assert.ok(gen1.placement.calibratedPosition.formattedX.includes('%'));

  // Painted target vector field & particles
  assert.ok(parsed.sdfMode.targetVectorField.inBoundsCount > 0);
  assert.ok(parsed.sdfMode.targetVectorField.cells.length > 0);
  assert.equal(parsed.sdfMode.particles.count, 1);
  assert.equal(parsed.sdfMode.particles.items[0].regimeId, 'R1');

  // Isometric & visual layers
  assert.equal(parsed.visuals.isometric.enabled, true);
  assert.equal(parsed.visuals.isometric.layers[2].visible, false);
  assert.equal(parsed.visuals.layers.forceVectors, false);
});

test('serializeCatastropheLabScene captures Metric Mode parameters cleanly', () => {
  const graph = createCatastropheLabGraph('cusp-fold');
  const metricState = {
    ...createDefaultMetricState(),
    solverMode: 'metric' as const,
    priorPin: [1.5, -2.0] as [number, number],
    showDistanceRings: true,
  };

  const json = serializeCatastropheLabScene({
    exportedAt: '2026-12-12T15:11:00.000Z',
    theme: { paletteId: 'sky', paletteName: 'Sky', isDark: false },
    activePreset: 'cusp-fold',
    graph,
    selectedGeneratorId: null,
    controlCenter: [0, 0],
    orthoScale: 4.0,
    gridDensity: 1.5,
    axisDomains: {
      x: { label: 'x', unit: '', min: -4, max: 4, decimals: 2 },
      y: { label: 'y', unit: '', min: -4, max: 4, decimals: 2 },
    },
    layers: {
      cartesianGrid: true,
      displacementVectors: true,
      forceVectors: false,
      bifurcationFolds: true,
      phaseRegimes: true,
      calcBoundary: true,
    },
    arrowheadStyles: DEFAULT_CATASTROPHE_ARROWHEADS,
    interactionMode: 'pan',
    metricState,
    isometricEnabled: false,
    isoLayerVisible: DEFAULT_ISO_LAYER_VISIBILITY,
    brush: { radius: 1.35, strength: 0.65, falloff: 'parabolic' },
    solver: {
      seedMode: 'optimize-existing',
      pace: 'normal',
      isSolving: false,
      fitError: null,
      evaluations: 0,
    },
    targetGrid: createTargetVectorGrid(),
    particles: { running: true, speed: 1, damping: 0.75, items: [] },
    telemetry: { hudOpen: true, stickyCursor: false, cursorSimCoords: [0, 0], sample: null },
  });

  const parsed = JSON.parse(json);
  assert.equal(parsed.workspace.solverMode, 'metric');
  assert.equal(parsed.metricMode.presetId, 'euclidean');
  assert.deepEqual(parsed.metricMode.priorPin.sim, [1.5, -2]);
  assert.equal(parsed.metricMode.showDistanceRings, true);
});

test('serializeWormholeExplorerScene captures complete Explorer scene and stays compatible with parseMultiverseGraphJson', () => {
  const graph = createPresetMultiverseGraph('trinity-loop', {
    position: [0, 0, 3],
    radius: 1,
    shape: 0,
    gravityRatio: 0.5,
    universeA: {
      mode: 'grid',
      grid: { verticalColor: '#ff0000', horizontalColor: '#0000ff', cols: 18, rows: 9, rotationY: 0, rotationX: 0 },
      isHdr: false,
      exposureEv: 0,
      textureLayer: -1,
    },
    universeB: {
      mode: 'grid',
      grid: { verticalColor: '#00ffff', horizontalColor: '#ff00ff', cols: 18, rows: 9, rotationY: 0, rotationX: 0 },
      isHdr: false,
      exposureEv: 0,
      textureLayer: -1,
    },
  });

  const json = serializeWormholeExplorerScene({
    exportedAt: '2026-12-12T15:12:00.000Z',
    theme: { paletteId: 'crt1', paletteName: 'CRT1', isDark: true },
    activePreset: 'trinity-loop',
    graph,
    activeUniverseIndex: 1,
    camera: {
      position: [0, 0.5, -1.2],
      quaternion: [0, 0, 0, 1],
      target: [0, 0, 3],
      clearance: 2.4,
    },
    rendering: {
      maxSteps: 96,
      maxCrossings: 8,
      diagnosticMode: 1,
      quality: 0.85,
      showOverlay3d: true,
      showSelfMarker: false,
    },
    keyframes: [
      {
        id: 'kf-1',
        universeId: 'B',
        room: 1,
        position: [0, 0.5, -1.2],
        quaternion: [0, 0, 0, 1],
        target: [0, 0, 3],
      },
    ],
    animation: {
      interpolation: 'smoothstep',
      durationSec: 8,
      loop: true,
      format: 'mp4',
    },
  });

  const parsed = JSON.parse(json);
  assert.equal(parsed.schema.kind, 'wormhole-explorer-scene');
  assert.equal(parsed.observer.activeUniverseId, 'B');
  assert.equal(parsed.rendering.diagnosticModeName, 'diagnostic');
  assert.equal(parsed.rendering.showOverlay3d, true);
  assert.equal(parsed.rendering.showSelfMarker, false);
  const restoredExplorer = parseWormholeExplorerSceneJson(json);
  assert.equal(restoredExplorer.rendering?.showSelfMarker, false);
  assert.deepEqual(parsed.universes[0].associations.connectedWormholeIds, [
    'wh-ab-sphere',
    'wh-ac-torus',
  ]);
  assert.equal(parsed.wormholes[1].shapeMeta.name, 'torus');
  assert.ok(parsed.wormholes[1].mouthA.eulerDeg);

  // Must remain directly re-importable via Multiverse Architect's parser
  const reimported = parseMultiverseGraphJson(json);
  assert.equal(reimported.graph.universes.length, 3);
  assert.equal(reimported.graph.wormholes.length, 3);
  assert.equal(reimported.keyframes.length, 1);

  // Full Wormhole Explorer round-trip restores observer camera, rendering, animation & theme
  const restored = parseWormholeExplorerSceneJson(json);
  assert.equal(restored.themePaletteId, 'crt1');
  assert.equal(restored.activePreset, 'trinity-loop');
  assert.equal(restored.observer?.activeUniverseIndex, 1);
  assert.deepEqual(restored.observer?.camera?.position, [0, 0.5, -1.2]);
  assert.equal(restored.rendering?.maxSteps, 96);
  assert.equal(restored.rendering?.diagnosticMode, 1);
  assert.equal(restored.rendering?.showOverlay3d, true);
  assert.equal(restored.animation?.interpolation, 'smoothstep');
  assert.equal(restored.animation?.durationSec, 8);
  assert.equal(restored.animation?.loop, true);
  assert.equal(restored.keyframes.length, 1);

  // Rejects Catastrophe Lab JSON uploaded to Explorer
  assert.throws(
    () => parseCatastropheLabSceneJson(json),
    /Wormhole Explorer scene/
  );
});

test('parseCatastropheLabSceneJson round-trips complete SDF + Metric scene and rejects mismatched files', () => {
  const graph = createCatastropheLabGraph('au-housing-credit');
  const grid = createTargetVectorGrid();
  groomTargetVectorGrid(grid, -1.2, 0.4, -0.4, 0.1, 1.4, 0.7, 'sharp');

  const json = serializeCatastropheLabScene({
    theme: { paletteId: 'mandella', paletteName: 'Mandella', isDark: true },
    activePreset: 'au-housing-credit',
    graph,
    selectedGeneratorId: 'gen-2',
    controlCenter: [0.35, -0.75],
    orthoScale: 5.5,
    gridDensity: 2.0,
    axisDomains: {
      x: { label: 'Cash Rate', unit: '%', min: 0.25, max: 7.5, decimals: 2 },
      y: { label: 'Credit Flow', unit: '$B/mo', min: 5, max: 40, decimals: 1 },
    },
    layers: {
      cartesianGrid: true,
      displacementVectors: false,
      forceVectors: true,
      bifurcationFolds: true,
      phaseRegimes: false,
      calcBoundary: true,
    },
    arrowheadStyles: { ...DEFAULT_CATASTROPHE_ARROWHEADS, forceField: 7 },
    interactionMode: 'fire',
    metricState: {
      ...createDefaultMetricState(),
      solverMode: 'metric',
      priorPin: [1.2, -0.9],
      showDistanceRings: true,
    },
    isometricEnabled: true,
    isoLayerVisible: DEFAULT_ISO_LAYER_VISIBILITY.map((_, i) => i !== 1),
    brush: { radius: 1.8, strength: 0.85, falloff: 'sharp' },
    solver: {
      seedMode: 'auto-seed',
      pace: 'fast',
      isSolving: false,
      fitError: 0.01,
      evaluations: 200,
    },
    targetGrid: grid,
    particles: {
      running: false,
      speed: 1.6,
      damping: 0.4,
      items: [
        {
          id: 9,
          x: -0.25,
          y: 0.75,
          vx: 0.5,
          vy: -0.3,
          universeIdx: 1,
          crossings: 3,
          insideMouthKey: null,
          lastCrossAge: 0,
          age: 2.5,
          trail: [{ x: -0.4, y: 0.8, universeIdx: 0 }],
        },
      ],
    },
    telemetry: {
      hudOpen: false,
      stickyCursor: true,
      cursorSimCoords: [0.5, -1.25],
      sample: null,
    },
  });

  const restored = parseCatastropheLabSceneJson(json);
  assert.equal(restored.themePaletteId, 'mandella');
  assert.equal(restored.activePreset, 'au-housing-credit');
  assert.equal(restored.selectedGeneratorId, 'gen-2');
  assert.deepEqual(restored.controlCenter, [0.35, -0.75]);
  assert.equal(restored.orthoScale, 5.5);
  assert.equal(restored.gridDensity, 2.0);
  assert.equal(restored.axisDomains.x.label, 'Cash Rate');
  assert.equal(restored.layers.displacementVectors, false);
  assert.equal(restored.layers.phaseRegimes, false);
  assert.equal(restored.arrowheadStyles.forceField, 7);
  assert.equal(restored.interactionMode, 'fire');
  assert.equal(restored.metricState.solverMode, 'metric');
  assert.deepEqual(restored.metricState.priorPin, [1.2, -0.9]);
  assert.equal(restored.metricState.showDistanceRings, true);
  assert.equal(restored.isometricEnabled, true);
  assert.equal(restored.isoLayerVisible[1], false);
  assert.equal(restored.brush.falloff, 'sharp');
  assert.equal(restored.solver.seedMode, 'auto-seed');
  assert.equal(restored.solver.pace, 'fast');
  assert.equal(restored.graph.universes.length, 4);
  assert.equal(restored.graph.wormholes.length, 2);
  assert.equal(restored.targetGrid.cells.size, grid.cells.size);
  assert.equal(restored.particles.running, false);
  assert.equal(restored.particles.items.length, 1);
  assert.equal(restored.particles.items[0].crossings, 3);
  assert.equal(restored.telemetry.hudOpen, false);
  assert.equal(restored.telemetry.stickyCursor, true);
  assert.deepEqual(restored.telemetry.cursorSimCoords, [0.5, -1.25]);

  // Rejects Catastrophe Lab JSON when passed to Explorer parser
  assert.throws(
    () => parseWormholeExplorerSceneJson(json),
    /Catastrophe Lab scene/
  );
  // Rejects invalid syntax
  assert.throws(() => parseCatastropheLabSceneJson('{bad json'), /Invalid JSON/);
});

