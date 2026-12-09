import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createCatastropheLabGraph,
  eulerDegFromQuaternion,
  quaternionFromEulerDeg,
} from './wormholeMultiverse.ts';
import { evalCatastropheField2D } from './catastropheParticles.ts';
import {
  clearTargetVectorGrid,
  computeSolverFrameBudget,
  computeWeightedFieldMse,
  countExcludedPaintedCells,
  countPaintedCells,
  createAutoSeededGraph,
  createTargetVectorGrid,
  evaluateBrushFalloff,
  extractSparseTargets,
  groomTargetVectorGrid,
  interpolateCatastropheGraphs,
  InverseSdfSolver,
  slerpQuat4,
  type SparseTargetSample,
} from './catastropheSolver.ts';

test('evaluateBrushFalloff matches exact mathematical curves across all five profiles', () => {
  assert.equal(evaluateBrushFalloff(0, 'parabolic'), 1);
  assert.equal(evaluateBrushFalloff(1, 'parabolic'), 0);
  assert.ok(Math.abs(evaluateBrushFalloff(0.5, 'parabolic') - 0.5625) < 1e-9);

  assert.equal(evaluateBrushFalloff(0, 'hemispherical'), 1);
  assert.equal(evaluateBrushFalloff(1, 'hemispherical'), 0);
  assert.ok(Math.abs(evaluateBrushFalloff(0.6, 'hemispherical') - 0.8) < 1e-9);

  assert.equal(evaluateBrushFalloff(0, 'sharp'), 1);
  assert.equal(evaluateBrushFalloff(1, 'sharp'), 0);
  assert.ok(Math.abs(evaluateBrushFalloff(0.5, 'sharp') - 0.125) < 1e-9);

  assert.equal(evaluateBrushFalloff(0, 'exponential'), 1);
  assert.ok(Math.abs(evaluateBrushFalloff(0.5, 'exponential') - Math.exp(-4.5 * 0.25)) < 1e-9);

  assert.equal(evaluateBrushFalloff(0, 'constant'), 1);
  assert.equal(evaluateBrushFalloff(0.95, 'constant'), 1);
  assert.equal(evaluateBrushFalloff(1, 'constant'), 1);

  // Ordering at d = 0.5: Constant > Hemispherical > Parabolic > Exponential > Sharp
  const d = 0.5;
  assert.ok(evaluateBrushFalloff(d, 'constant') > evaluateBrushFalloff(d, 'hemispherical'));
  assert.ok(evaluateBrushFalloff(d, 'hemispherical') > evaluateBrushFalloff(d, 'parabolic'));
  assert.ok(evaluateBrushFalloff(d, 'parabolic') > evaluateBrushFalloff(d, 'exponential'));
  assert.ok(evaluateBrushFalloff(d, 'exponential') > evaluateBrushFalloff(d, 'sharp'));
});

test('slerpQuat4 takes shortest arc and interpolateCatastropheGraphs glides smoothly toward target', () => {
  // Shortest-arc test across +/-180° wrap: 170° -> -170° (20° step through 180°, not 340° through 0°)
  const qA = quaternionFromEulerDeg(0, 0, 170);
  const qB = quaternionFromEulerDeg(0, 0, -170);
  const qMid = slerpQuat4(qA, qB, 0.5);
  const [, , midRoll] = eulerDegFromQuaternion(qMid);
  assert.ok(Math.abs(Math.abs(midRoll) - 180) < 1e-3, `expected shortest-arc midpoint at ±180°, got ${midRoll}°`);

  // Dual-state graph interpolation moves smoothly and decreases residual delta each frame
  const start = createCatastropheLabGraph('cusp-fold');
  const target = createCatastropheLabGraph('cusp-fold');
  target.wormholes[0] = {
    ...target.wormholes[0],
    radius: 1.5,
    gravityRatio: 1.8,
    scale: [1.8, 0.6, 1.0],
    mouthA: { universeId: 'R0', position: [2.4, -1.6, 0], quaternion: quaternionFromEulerDeg(0, 0, 85) },
    mouthB: { universeId: 'R1', position: [2.4, -1.6, 0], quaternion: quaternionFromEulerDeg(0, 0, 85) },
  };

  let visual = start;
  let prevDelta = Infinity;
  for (let i = 0; i < 40; i++) {
    const res = interpolateCatastropheGraphs(visual, target, 1 / 60, 8.5);
    assert.ok(res.maxDelta < prevDelta, 'interpolation delta must decrease monotonically');
    prevDelta = res.maxDelta;
    visual = res.graph;
  }
  assert.ok(prevDelta < 0.02, `expected settled delta < 0.02 after 40 frames, got ${prevDelta}`);

  // Ramp-up cadence starts gentle and increases cleanly across all paces
  assert.ok(computeSolverFrameBudget(0, 'cinematic') < computeSolverFrameBudget(2.5, 'cinematic'));
  assert.ok(computeSolverFrameBudget(2.5, 'cinematic') < computeSolverFrameBudget(2.5, 'normal'));
  assert.ok(computeSolverFrameBudget(2.5, 'normal') < computeSolverFrameBudget(2.5, 'fast'));
});

test('groomTargetVectorGrid combs vectors across full visible world while excluding out-of-bounds cells from solver', () => {
  const grid = createTargetVectorGrid(20, -4, 4);
  assert.equal(countPaintedCells(grid), 0);
  assert.equal(countExcludedPaintedCells(grid), 0);

  // Brush rightward across the center (inside [-4, +4])
  const touched = groomTargetVectorGrid(grid, -1.0, 0.0, 1.0, 0.0, 1.2, 0.7, 'hemispherical');
  assert.ok(touched > 0, 'brush stroke should touch grid cells');

  const samples = extractSparseTargets(grid);
  assert.ok(samples.length > 5 && samples.length < 180, `expected localized sparse patch, got ${samples.length}`);

  for (const s of samples) {
    assert.ok(s.vx > 0.5, `expected rightward groomed vector, got vx=${s.vx}`);
    assert.ok(Math.abs(s.vy) < 1e-4, `expected near-zero vy on horizontal drag, got vy=${s.vy}`);
    assert.ok(s.weight > 0 && s.weight <= 1.0);
  }

  // Brush well outside the [-4, +4] calculation box — stored visually but excluded from solver samples
  const outTouched = groomTargetVectorGrid(grid, 6.2, 0.0, 7.6, 0.0, 0.9, 0.7, 'parabolic');
  assert.ok(outTouched > 0, 'brush stroke outside [-4, +4] should still paint visible cells');
  assert.ok(countExcludedPaintedCells(grid) > 0, 'outside cells should be tracked as excluded');
  assert.equal(
    extractSparseTargets(grid).length,
    samples.length,
    'out-of-bounds painted cells must be excluded from solver targets'
  );

  clearTargetVectorGrid(grid);
  assert.equal(countPaintedCells(grid), 0);
  assert.equal(countExcludedPaintedCells(grid), 0);
});

test('computeWeightedFieldMse returns 0 on exact ground truth and ignores unpainted cells', () => {
  const groundTruth = createCatastropheLabGraph('capital-sink');
  const samples: SparseTargetSample[] = [];
  for (let x = -3; x <= 3; x += 1.5) {
    for (let y = -3; y <= 3; y += 1.5) {
      const f = evalCatastropheField2D(groundTruth, 0, x, y);
      samples.push({ x, y, vx: f.ax, vy: f.ay, weight: 0.8 });
    }
  }

  const exactMse = computeWeightedFieldMse(groundTruth, samples);
  assert.ok(exactMse < 1e-9, `expected exact ground-truth MSE ~0, got ${exactMse}`);

  // Different configuration should have clearly positive MSE
  const other = createCatastropheLabGraph('cusp-fold');
  const otherMse = computeWeightedFieldMse(other, samples);
  assert.ok(otherMse > 0.1, `expected mismatched graph MSE > 0.1, got ${otherMse}`);
});

test('InverseSdfSolver reduces Fit Error on sparse target field in both optimize-existing and auto-seed modes', () => {
  // Ground truth: a single attractor shifted to (1.4, -0.8)
  const truth = createCatastropheLabGraph('cusp-fold');
  truth.wormholes[0] = {
    ...truth.wormholes[0],
    fieldType: 0,
    shape: 0,
    radius: 0.85,
    scale: [1, 1, 1],
    gravityRatio: 1.25,
    mouthA: { universeId: 'R0', position: [1.4, -0.8, 0], quaternion: [0, 0, 0, 1] },
    mouthB: { universeId: 'R1', position: [1.4, -0.8, 0], quaternion: [0, 0, 0, 1] },
  };

  // Sample a sparse grid around the attractor
  const samples: SparseTargetSample[] = [];
  for (let x = -2.5; x <= 3.0; x += 1.1) {
    for (let y = -2.5; y <= 2.5; y += 1.1) {
      const f = evalCatastropheField2D(truth, 0, x, y);
      samples.push({ x, y, vx: f.ax, vy: f.ay, weight: 1.0 });
    }
  }

  // 1. Optimize existing single attractor displaced far away at (-2.2, 1.8)
  const startExisting = createCatastropheLabGraph('cusp-fold');
  startExisting.wormholes[0] = {
    ...truth.wormholes[0],
    radius: 0.55,
    gravityRatio: 0.5,
    mouthA: { universeId: 'R0', position: [-2.2, 1.8, 0], quaternion: [0, 0, 0, 1] },
    mouthB: { universeId: 'R1', position: [-2.2, 1.8, 0], quaternion: [0, 0, 0, 1] },
  };
  const initialErr = computeWeightedFieldMse(startExisting, samples);
  const solver = new InverseSdfSolver(startExisting, samples, 42);
  for (let frame = 0; frame < 35; frame++) {
    solver.step(30);
  }
  const finalErr = solver.getBestError();
  assert.ok(
    finalErr < initialErr * 0.25,
    `expected optimize-existing solver to cut MSE by >75%: initial=${initialErr.toFixed(4)}, final=${finalErr.toFixed(4)}`
  );

  // 2. Auto-seed 3 shapes and verify solver converges cleanly
  const seeded = createAutoSeededGraph(truth, samples);
  assert.equal(seeded.wormholes.length, 3);
  const seededInitErr = computeWeightedFieldMse(seeded, samples);
  const seededSolver = new InverseSdfSolver(seeded, samples, 99);
  for (let frame = 0; frame < 30; frame++) {
    seededSolver.step(30);
  }
  assert.ok(
    seededSolver.getBestError() < seededInitErr * 0.45,
    `expected auto-seed solver to reduce MSE strongly: initial=${seededInitErr.toFixed(4)}, final=${seededSolver.getBestError().toFixed(4)}`
  );
});
