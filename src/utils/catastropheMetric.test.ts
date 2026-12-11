import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultMetricState,
  evalExplorerRayTelemetry,
  evalMetricTelemetry,
  evalSdfJacobianTelemetry,
  METRIC_PRESETS,
} from './catastropheMetric.ts';
import { createBlankAxisDomains } from './catastropheDomain.ts';
import {
  createBlankCatastropheLabGraph,
  createCatastropheLabGraph,
} from './wormholeMultiverse.ts';

test('Euclidean Metric Mode returns exact identity g_ij, J, det(J)=1, and R=0', () => {
  const state = createDefaultMetricState();
  assert.equal(state.solverMode, 'sdf');
  assert.equal(state.metricPreset, 'euclidean');
  assert.ok(METRIC_PRESETS.length >= 1);

  const domains = createBlankAxisDomains();
  const sample = evalMetricTelemetry(
    { ...state, solverMode: 'metric', priorPin: [1, -1] },
    4,
    3,
    domains
  );

  assert.equal(sample.mode, 'catastrophe-metric');
  assert.deepEqual(sample.metricTensor, [
    [1, 0],
    [0, 1],
  ]);
  assert.equal(sample.detG, 1);
  assert.deepEqual(sample.jacobian, [
    [1, 0],
    [0, 1],
  ]);
  assert.equal(sample.detJ, 1);
  assert.equal(sample.scalarCurvature, 0);
  assert.equal(sample.parityFlipped, false);
  // Distance from (1, -1) to (4, 3) is sqrt(3^2 + 4^2) = 5
  assert.ok(Math.abs((sample.geodesicDistance ?? 0) - 5) < 1e-9);
});

test('SDF Mode Jacobian telemetry returns exact identity on a blank graph', () => {
  const blank = createBlankCatastropheLabGraph();
  const domains = createBlankAxisDomains();
  const sample = evalSdfJacobianTelemetry(blank, 1.25, -0.75, 4.0, domains);

  assert.equal(sample.mode, 'catastrophe-sdf');
  assert.ok(Math.abs(sample.detJ - 1.0) < 1e-6);
  assert.ok(Math.abs(sample.jacobian[0][0] - 1.0) < 1e-6);
  assert.ok(Math.abs(sample.jacobian[1][1] - 1.0) < 1e-6);
  assert.ok(Math.abs(sample.jacobian[0][1]) < 1e-6);
  assert.ok(Math.abs(sample.jacobian[1][0]) < 1e-6);
  assert.equal(sample.parityFlipped, false);
  assert.equal(sample.crossings, 0);
});

test('SDF Mode Jacobian telemetry captures real warping near a cusp fold generator', () => {
  const cusp = createCatastropheLabGraph('cusp-fold');
  const domains = createBlankAxisDomains();
  const sample = evalSdfJacobianTelemetry(cusp, 0.4, 0.25, 4.0, domains);

  assert.equal(sample.mode, 'catastrophe-sdf');
  assert.ok(Number.isFinite(sample.detJ));
  assert.ok(Math.abs(sample.detJ - 1.0) > 1e-3, 'expected non-trivial Jacobian distortion near cusp');
  assert.ok(sample.displacement && Math.hypot(sample.displacement[0], sample.displacement[1]) > 1e-4);
});

test('3D Wormhole Explorer telemetry produces normalized det(J) ≈ 1 on an empty universe', () => {
  const empty = createBlankCatastropheLabGraph();
  const sample = evalExplorerRayTelemetry(
    empty,
    0,
    [0, 0, 0],
    [0, 0, 0, 1],
    0.15,
    -0.1,
    16 / 9
  );

  assert.equal(sample.mode, 'explorer-3d');
  assert.ok(Math.abs(sample.detJ - 1.0) < 0.02, `expected detJ near 1, got ${sample.detJ}`);
  assert.equal(sample.crossings, 0);
  assert.equal(sample.parityFlipped, false);
  assert.ok(Number.isFinite(sample.skyLonDeg ?? NaN));
  assert.ok(Number.isFinite(sample.skyLatDeg ?? NaN));
});
