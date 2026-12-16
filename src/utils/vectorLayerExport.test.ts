import test from 'node:test';
import assert from 'node:assert/strict';

import {
  exportCatastropheLabSvg,
  exportWormholeExplorerSvg,
  type CatastropheVectorLayerFlags,
  type ExplorerVectorLayerFlags,
} from './vectorLayerExport.ts';
import {
  createCatastropheLabGraph,
  createPresetMultiverseGraph,
  type MultiverseGraph,
  type TwoUniverseSceneParams,
} from './wormholeMultiverse.ts';
import { createBlankAxisDomains } from './catastropheDomain.ts';
import {
  compileCpuMultiverse,
  createDefaultMetricState,
  testSelfMarkerWorldSegment,
  traceCpuRay,
} from './catastropheMetric.ts';
import { createTargetVectorGrid } from './catastropheSolver.ts';
import { getPaletteTheme } from './paletteTheme.ts';

function makeExplorerParams(): TwoUniverseSceneParams {
  return {
    position: [0, 0, 3],
    radius: 1.0,
    shape: 0,
    scale: [1, 1, 1],
    gravityRatio: 0.5,
    universeA: {
      mode: 'grid',
      grid: {
        verticalColor: '#ff0000',
        horizontalColor: '#0000ff',
        cols: 18,
        rows: 9,
        rotationY: 0,
        rotationX: 0,
      },
      isHdr: false,
      exposureEv: 0,
      textureLayer: -1,
    },
    universeB: {
      mode: 'grid',
      grid: {
        verticalColor: '#00ffff',
        horizontalColor: '#ff00ff',
        cols: 18,
        rows: 9,
        rotationY: 0,
        rotationX: 0,
      },
      isHdr: false,
      exposureEv: 0,
      textureLayer: -1,
    },
  };
}

const DEFAULT_CAT_LAYERS: CatastropheVectorLayerFlags = {
  phaseRegimes: true,
  cartesianGrid: true,
  bifurcationFolds: true,
  displacementVectors: true,
  forceVectors: false,
  metricRings: true,
  calcBoundary: true,
  generatorOutlines: true,
  paintedField: false,
  particles: false,
  axisRulers: true,
};

const DEFAULT_EXP_LAYERS: ExplorerVectorLayerFlags = {
  diagnosticRegions: false,
  skyGrid: true,
  throatSilhouettes: true,
  wireframeCages: true,
  animationPath: false,
};

test('exportCatastropheLabSvg produces valid layered SVG with distorted grid and transparent background', () => {
  const graph = createCatastropheLabGraph('cusp-fold');
  const theme = getPaletteTheme('obsidian');
  const res = exportCatastropheLabSvg({
    width: 800,
    height: 450,
    transparentBackground: true,
    detail: 'fast',
    colorMode: 'theme',
    strokeScale: 1,
    theme,
    graph,
    controlCenter: [0, 0],
    orthoScale: 4,
    gridDensity: 1,
    axisDomains: createBlankAxisDomains(),
    metricState: createDefaultMetricState(),
    targetGrid: createTargetVectorGrid(),
    particles: [],
    maxSteps: 60,
    maxCrossings: 4,
    layers: DEFAULT_CAT_LAYERS,
  });

  assert.match(res.svg, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(res.svg, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 800 450"/);
  assert.ok(!res.layerIds.includes('background'), 'transparent background omits background layer');
  assert.ok(res.layerIds.includes('distorted-grid'), 'includes distorted wireframe grid layer');
  assert.ok(res.layerIds.includes('bifurcation-folds'), 'includes bifurcation folds layer');
  assert.ok(res.layerIds.includes('displacement-vectors'), 'includes displacement vectors layer');
  assert.ok(res.layerIds.includes('calc-boundary'), 'includes calculation boundary layer');
  assert.ok(res.layerIds.includes('axis-rulers'), 'includes axis rulers layer');
  assert.ok(res.pathCount > 5, 'emits vector path geometry');
  assert.match(res.svg, /id="distorted-grid-x"/);
  assert.match(res.svg, /id="distorted-grid-y"/);
});

test('exportCatastropheLabSvg respects layer deactivation and solid background option', () => {
  const graph = createCatastropheLabGraph('cusp-fold');
  const theme = getPaletteTheme('obsidian');
  const res = exportCatastropheLabSvg({
    width: 640,
    height: 360,
    transparentBackground: false,
    detail: 'fast',
    colorMode: 'ink-dark',
    strokeScale: 1.5,
    theme,
    graph,
    controlCenter: [0, 0],
    orthoScale: 4,
    gridDensity: 1,
    axisDomains: createBlankAxisDomains(),
    metricState: createDefaultMetricState(),
    targetGrid: createTargetVectorGrid(),
    particles: [],
    maxSteps: 40,
    maxCrossings: 4,
    layers: {
      ...DEFAULT_CAT_LAYERS,
      phaseRegimes: false,
      bifurcationFolds: false,
      displacementVectors: false,
      forceVectors: false,
      calcBoundary: false,
      generatorOutlines: false,
      axisRulers: false,
    },
  });

  assert.ok(res.layerIds.includes('background'), 'solid background adds background layer');
  assert.ok(res.layerIds.includes('distorted-grid'), 'keeps enabled distorted grid layer');
  assert.ok(!res.layerIds.includes('phase-regimes'), 'omits disabled phase-regimes');
  assert.ok(!res.layerIds.includes('bifurcation-folds'), 'omits disabled bifurcation-folds');
  assert.ok(!res.layerIds.includes('displacement-vectors'), 'omits disabled displacement-vectors');
  assert.ok(!res.layerIds.includes('calc-boundary'), 'omits disabled calc-boundary');
  assert.ok(!res.layerIds.includes('axis-rulers'), 'omits disabled axis-rulers');
  assert.match(res.svg, /fill="#ffffff"/, 'ink-dark solid background uses white paper');
});

test('exportCatastropheLabSvg exports Metric mode Euclidean grid and concentric distance rings', () => {
  const graph = createCatastropheLabGraph('cusp-fold');
  const theme = getPaletteTheme('obsidian');
  const metricState = {
    ...createDefaultMetricState(),
    solverMode: 'metric' as const,
    showDistanceRings: true,
  };
  const res = exportCatastropheLabSvg({
    width: 800,
    height: 450,
    transparentBackground: true,
    detail: 'fast',
    colorMode: 'theme',
    strokeScale: 1,
    theme,
    graph,
    controlCenter: [0, 0],
    orthoScale: 4,
    gridDensity: 1,
    axisDomains: createBlankAxisDomains(),
    metricState,
    targetGrid: createTargetVectorGrid(),
    particles: [],
    maxSteps: 40,
    maxCrossings: 4,
    layers: DEFAULT_CAT_LAYERS,
  });

  assert.ok(res.layerIds.includes('cartesian-grid'), 'metric mode emits flat Euclidean grid');
  assert.ok(res.layerIds.includes('metric-rings'), 'metric mode emits concentric distance rings');
  assert.match(res.svg, /id="metric-geodesics"/);
  assert.match(res.svg, /<circle /);
});

test('exportWormholeExplorerSvg exports curved sky grid, throat silhouettes, and 3D wireframe cages', () => {
  const graph = createPresetMultiverseGraph('classic-binary', makeExplorerParams());
  const theme = getPaletteTheme('obsidian');
  const res = exportWormholeExplorerSvg({
    width: 800,
    height: 450,
    transparentBackground: true,
    detail: 'fast',
    colorMode: 'theme',
    strokeScale: 1,
    theme,
    graph,
    activeUniverseIndex: 0,
    cameraPosition: [0, 0, 7],
    cameraQuaternion: [0, 0, 0, 1],
    maxSteps: 60,
    maxCrossings: 4,
    keyframes: [],
    interpolationMode: 'smoothstep',
    layers: DEFAULT_EXP_LAYERS,
  });

  assert.match(res.svg, /<title>Wormhole Explorer Vector Export<\/title>/);
  assert.ok(!res.layerIds.includes('background'), 'transparent background omits background rect');
  assert.ok(res.layerIds.includes('sky-grid'), 'emits curved sky wireframe grid');
  assert.ok(res.layerIds.includes('throat-silhouettes'), 'emits wormhole throat silhouettes');
  assert.ok(res.layerIds.includes('wireframe-cages'), 'emits projected 3D wireframe cages');
  assert.ok(!res.layerIds.includes('diagnostic-regions'), 'omits disabled diagnostic regions');
  assert.ok(res.pathCount >= 4, 'contains multiple vector paths');
});

test('exportWormholeExplorerSvg allows toggling off cages and throat rims while enabling diagnostic regions', () => {
  const graph = createPresetMultiverseGraph('classic-binary', makeExplorerParams());
  const theme = getPaletteTheme('obsidian');
  const res = exportWormholeExplorerSvg({
    width: 640,
    height: 360,
    transparentBackground: false,
    detail: 'fast',
    colorMode: 'theme',
    strokeScale: 1,
    theme,
    graph,
    activeUniverseIndex: 0,
    cameraPosition: [0, 0, 7],
    cameraQuaternion: [0, 0, 0, 1],
    maxSteps: 45,
    maxCrossings: 4,
    keyframes: [],
    interpolationMode: 'smoothstep',
    layers: {
      diagnosticRegions: true,
      skyGrid: true,
      throatSilhouettes: false,
      wireframeCages: false,
      animationPath: false,
    },
  });

  assert.ok(res.layerIds.includes('background'), 'solid background included');
  assert.ok(res.layerIds.includes('diagnostic-regions'), 'diagnostic regions included');
  assert.ok(res.layerIds.includes('sky-grid'), 'sky grid included');
  assert.ok(!res.layerIds.includes('throat-silhouettes'), 'throat silhouettes excluded');
  assert.ok(!res.layerIds.includes('wireframe-cages'), 'wireframe cages excluded');
});

test('testSelfMarkerWorldSegment hits hollow square frame, top notch, and -Z forward indicator while keeping interior hollow', () => {
  const camPos: [number, number, number] = [0, 0, 0];
  const camQuat: [number, number, number, number] = [0, 0, 0, 1];

  // Open interior of the square frame (offset off center dot) passes straight through!
  assert.equal(
    testSelfMarkerWorldSegment([0.12, 0.12, 2], [0.12, 0.12, -2], camPos, camQuat),
    0,
    'hollow interior lets recursive reflections pass through'
  );

  // Outer perimeter rail of the square frame
  assert.equal(
    testSelfMarkerWorldSegment([0.26, 0.0, 2], [0.26, 0.0, -2], camPos, camQuat),
    1,
    'right rail of square frame returns part 1'
  );

  // Top +Y orientation notch
  assert.equal(
    testSelfMarkerWorldSegment([0.0, 0.32, 2], [0.0, 0.32, -2], camPos, camQuat),
    3,
    'top +Y orientation notch returns part 3'
  );

  // Forward gaze indicator along -Z (viewed from side)
  assert.equal(
    testSelfMarkerWorldSegment([-1, 0, -0.38], [1, 0, -0.38], camPos, camQuat),
    2,
    'forward -Z gaze arrow cone returns part 2'
  );
});

test('self-loop wormhole reflects the observer marker only after crossing >= 1 throat and exports SVG layer when toggled on', () => {
  // Single universe with a self-loop wormhole: Mouth A at (0, 0, -2.5) and Mouth B at (0, 0, +2.5),
  // zero gravity so a ray along -Z enters Mouth A from +Z and exits Mouth B heading along -Z back into the camera at (0, 0, 0)!
  const selfLoopGraph: MultiverseGraph = {
    universes: [
      {
        id: 'A',
        name: 'Self-Loop Universe',
        skyMode: 'grid',
        gridVerticalColor: '#22d3ee',
        gridHorizontalColor: '#c084fc',
        gridCols: 12,
        gridRows: 6,
        rotationY: 0,
        rotationX: 0,
        isHdr: false,
        exposureEv: 0,
        textureLayer: -1,
      },
    ],
    wormholes: [
      {
        id: 'wh-self',
        name: 'Self Loop',
        radius: 1.0,
        shape: 0,
        scale: [1, 1, 1],
        gravityRatio: 0,
        mouthA: { universeId: 'A', position: [0, 0, -2.5], quaternion: [0, 0, 0, 1] },
        mouthB: { universeId: 'A', position: [0, 0, 2.5], quaternion: [0, 0, 0, 1] },
      },
    ],
  };

  const mv = compileCpuMultiverse(selfLoopGraph);
  const camPos: [number, number, number] = [0, 0, 0];
  const camQuat: [number, number, number, number] = [0, 0, 0, 1];

  // Ray pointing sideways away from mouths (crossings == 0) must NEVER hit the self-marker
  const noCrossRes = traceCpuRay(mv, camPos, [1, 0, 0], 0, false, 60, 4, {
    enabled: true,
    cameraPosition: camPos,
    cameraQuaternion: camQuat,
  });
  assert.equal(noCrossRes.crossings, 0);
  assert.equal(noCrossRes.selfMarkerPart, 0, 'rays with 0 crossings never hit self marker');

  // Ray pointing straight into Mouth A along -Z crosses into Mouth B and returns straight into the observer's center/forward marker!
  const hitRes = traceCpuRay(mv, camPos, [0, 0, -1], 0, false, 60, 4, {
    enabled: true,
    cameraPosition: camPos,
    cameraQuaternion: camQuat,
  });
  assert.ok(hitRes.crossings >= 1, 'ray crosses at least one throat');
  assert.equal(hitRes.selfMarkerPart, 2, 'central return ray hits forward gaze indicator/dot');

  // Vector SVG export with selfReflection: true emits named <g id="self-reflection"> layer
  const theme = getPaletteTheme('obsidian');
  const svgOn = exportWormholeExplorerSvg({
    width: 640,
    height: 360,
    transparentBackground: true,
    detail: 'standard',
    colorMode: 'theme',
    strokeScale: 1,
    theme,
    graph: selfLoopGraph,
    activeUniverseIndex: 0,
    cameraPosition: camPos,
    cameraQuaternion: camQuat,
    maxSteps: 60,
    maxCrossings: 4,
    keyframes: [],
    interpolationMode: 'smoothstep',
    layers: {
      diagnosticRegions: false,
      skyGrid: true,
      throatSilhouettes: true,
      wireframeCages: false,
      animationPath: false,
      selfReflection: true,
    },
  });
  assert.ok(svgOn.layerIds.includes('self-reflection'), 'emits self-reflection SVG layer when enabled');
  assert.match(svgOn.svg, /id="self-reflection-frame"/);

  // Vector SVG export with selfReflection: false omits <g id="self-reflection">
  const svgOff = exportWormholeExplorerSvg({
    width: 640,
    height: 360,
    transparentBackground: true,
    detail: 'fast',
    colorMode: 'theme',
    strokeScale: 1,
    theme,
    graph: selfLoopGraph,
    activeUniverseIndex: 0,
    cameraPosition: camPos,
    cameraQuaternion: camQuat,
    maxSteps: 60,
    maxCrossings: 4,
    keyframes: [],
    interpolationMode: 'smoothstep',
    layers: {
      diagnosticRegions: false,
      skyGrid: true,
      throatSilhouettes: true,
      wireframeCages: false,
      animationPath: false,
      selfReflection: false,
    },
  });
  assert.ok(!svgOff.layerIds.includes('self-reflection'), 'omits self-reflection SVG layer when disabled');
});
