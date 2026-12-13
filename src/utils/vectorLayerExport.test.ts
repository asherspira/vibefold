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
  type TwoUniverseSceneParams,
} from './wormholeMultiverse.ts';
import { createBlankAxisDomains } from './catastropheDomain.ts';
import { createDefaultMetricState } from './catastropheMetric.ts';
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
