import test from 'node:test';
import assert from 'node:assert/strict';
import { traceCatastropheRayEndpoint } from '../../utils/catastropheRayTracer.ts';
import {
  createBlankCatastropheLabGraph,
  eulerDegFromQuaternion,
} from '../../utils/wormholeMultiverse.ts';
import type { WormholeShapeId } from '../../utils/wormholeSdf.ts';
import { buildGeneratorFromCandidate } from './commitGenerator.ts';
import {
  buildSolvedCandidate,
  computeBaselineDisplacementRms,
  computeFittedGridMesh,
  createSingleGeneratorWorkspace,
  evaluateCandidateFast,
  reevaluateCandidate,
  updateWorkspaceCandidate,
  type CandidateParams,
} from './evaluator.ts';
import {
  buildSolverConstraints,
  createConcentricRingPins,
  createGridPatchPins,
} from './pinUtils.ts';
import { solveWarpToSdf } from './solverEngine.ts';
import type { WarpFieldType, WarpPin } from './types.ts';

function isoParams(
  partial: Partial<CandidateParams> &
    Pick<CandidateParams, 'x' | 'y' | 'distortionStrength' | 'throatRadius'>
): CandidateParams {
  return {
    z: 0,
    rotation: 0,
    rotX: 0,
    rotY: 0,
    scaleX: 1,
    scaleY: 1,
    scaleZ: 1,
    ...partial,
  };
}

function synthesizePinsFromGenerator(
  shape: WormholeShapeId,
  fieldType: WarpFieldType,
  params: CandidateParams,
  seedPins: readonly WarpPin[]
): WarpPin[] {
  const ws = createSingleGeneratorWorkspace();
  updateWorkspaceCandidate(ws, shape, fieldType, params);
  return seedPins.map((pin) => {
    const out = traceCatastropheRayEndpoint(ws.mv, pin.startXY[0], pin.startXY[1], {
      startUniverse: 0,
      maxSteps: 80,
      maxCrossings: 2,
    });
    return {
      ...pin,
      targetXY: [out.finalX, out.finalY] as [number, number],
      expectThroat: out.crossedThroat,
    };
  });
}

test('forward evaluator produces zero RMS error and 100% score on exact generator parameters', () => {
  const truth = isoParams({
    x: 0.4,
    y: -0.35,
    distortionStrength: 1.05,
    throatRadius: 0.8,
  });
  const pins = synthesizePinsFromGenerator(0, 'attractor', truth, createConcentricRingPins(1));
  const ws = createSingleGeneratorWorkspace();
  const fast = evaluateCandidateFast(ws, pins, 0, 'attractor', truth, 80);
  assert.ok(fast.rmsError < 1e-4, `Expected near-zero RMS error, got ${fast.rmsError}`);

  const baseline = computeBaselineDisplacementRms(pins);
  const full = buildSolvedCandidate(ws, pins, '0', 'attractor', truth, baseline, 80);
  assert.equal(full.matchScore, 100);
  assert.equal(full.pinOutcomes.length, pins.length);
  for (const outcome of full.pinOutcomes) {
    assert.ok(outcome.errorDist < 1e-3);
  }
});

test('solveWarpToSdf recovers an off-center Sphere Attractor from synthetic warp pins', () => {
  const truth = isoParams({
    x: 0.55,
    y: -0.4,
    distortionStrength: 1.15,
    throatRadius: 0.68,
  });
  const pins = synthesizePinsFromGenerator(0, 'attractor', truth, createConcentricRingPins(1));
  const constraints = buildSolverConstraints('auto', 'fast-subset', 0, true);

  const result = solveWarpToSdf(pins, constraints);
  assert.equal(result.aborted, false);
  assert.ok(result.candidates.length >= 1 && result.candidates.length <= 3);

  const top = result.candidates[0];
  assert.equal(top.fieldType, 'attractor');
  assert.ok(top.rmsError < 0.08, `Expected RMS < 0.08, got ${top.rmsError}`);
  assert.ok(top.matchScore > 82, `Expected matchScore > 82, got ${top.matchScore}`);
  assert.ok(
    Math.hypot(top.params.x - truth.x, top.params.y - truth.y) < 0.25,
    `Expected center near (${truth.x}, ${truth.y}), got (${top.params.x}, ${top.params.y})`
  );
});

test('solveWarpToSdf recovers a Repeller / Barrier field from outward warp pins', () => {
  const truth = isoParams({
    x: -0.45,
    y: 0.4,
    distortionStrength: 1.2,
    throatRadius: 0.72,
  });
  const pins = synthesizePinsFromGenerator(0, 'repeller', truth, createConcentricRingPins(1));
  const constraints = buildSolverConstraints('auto', 'fast-subset', 0, true);

  const result = solveWarpToSdf(pins, constraints);
  const top = result.candidates[0];
  assert.ok(top, 'Expected at least one solved candidate');
  assert.equal(top.fieldType, 'repeller');
  assert.ok(top.rmsError < 0.08, `Expected RMS < 0.08, got ${top.rmsError}`);
  assert.ok(top.matchScore > 82, `Expected matchScore > 82, got ${top.matchScore}`);
});

test('solveWarpToSdf recovers a Cusp / Fold Shear generator from sheared warp pins', () => {
  const truth = isoParams({
    x: 0.25,
    y: -0.15,
    rotation: 0.4,
    distortionStrength: 1.45,
    throatRadius: 0.85,
  });
  const pins = synthesizePinsFromGenerator(0, 'cusp', truth, createConcentricRingPins(1));
  const constraints = buildSolverConstraints('auto', 'fast-subset', 0, true);

  const result = solveWarpToSdf(pins, constraints);
  const top = result.candidates[0];
  assert.ok(top, 'Expected at least one solved candidate');
  assert.equal(top.fieldType, 'cusp');
  assert.ok(top.rmsError < 0.14, `Expected RMS < 0.14, got ${top.rmsError}`);
  assert.ok(top.matchScore > 72, `Expected matchScore > 72, got ${top.matchScore}`);
});

test('anisotropic scaling and 3D tilt optimization outperforms isotropic-only fit on a stretched rotated ellipsoid', () => {
  const truth = isoParams({
    x: 0.15,
    y: -0.1,
    rotation: 0.55,
    scaleX: 1.8,
    scaleY: 0.58,
    scaleZ: 1.0,
    distortionStrength: 1.15,
    throatRadius: 0.75,
  });
  const pins = synthesizePinsFromGenerator(0, 'repeller', truth, createGridPatchPins(4, 1));

  const isoResult = solveWarpToSdf(
    pins,
    { allowedFieldTypes: ['repeller'], candidateSdfIds: ['0'], zDepth: 0, allowAnisotropicTransform: false }
  );
  const anisoResult = solveWarpToSdf(
    pins,
    { allowedFieldTypes: ['repeller'], candidateSdfIds: ['0'], zDepth: 0, allowAnisotropicTransform: true }
  );

  const isoTop = isoResult.candidates[0];
  const anisoTop = anisoResult.candidates[0];
  assert.ok(isoTop && anisoTop);
  assert.ok(
    anisoTop.rmsError < isoTop.rmsError,
    `Expected anisotropic RMS (${anisoTop.rmsError}) < isotropic RMS (${isoTop.rmsError})`
  );
  const ratio = Math.max(
    anisoTop.params.scaleX / anisoTop.params.scaleY,
    anisoTop.params.scaleY / anisoTop.params.scaleX
  );
  assert.ok(ratio > 1.35, `Expected recovered anisotropy ratio > 1.35, got ${ratio}`);
});

test('solveWarpToSdf honors expectThroat pin capture without swallowing outer pins', () => {
  const pins: WarpPin[] = [
    { id: 1, startXY: [0.3, 0.2], targetXY: [0.3, 0.2], expectThroat: true },
    { id: 2, startXY: [2.1, 0.2], targetXY: [1.65, 0.2], expectThroat: false },
    { id: 3, startXY: [-1.5, 0.2], targetXY: [-1.05, 0.2], expectThroat: false },
    { id: 4, startXY: [0.3, 2.0], targetXY: [0.3, 1.55], expectThroat: false },
    { id: 5, startXY: [0.3, -1.6], targetXY: [0.3, -1.15], expectThroat: false },
    { id: 6, startXY: [1.6, 1.5], targetXY: [1.25, 1.15], expectThroat: false },
  ];
  const constraints = buildSolverConstraints('attractor', 'fast-subset', 0, true);

  const result = solveWarpToSdf(pins, constraints);
  const top = result.candidates[0];
  assert.ok(top, 'Expected a solved candidate');

  const throatOutcome = top.pinOutcomes.find((o) => o.pinId === 1);
  assert.ok(throatOutcome?.crossedThroat, 'Expected pin #1 to be captured by the throat');

  const outerSwallowed = top.pinOutcomes.filter((o) => o.pinId !== 1 && o.crossedThroat);
  assert.equal(outerSwallowed.length, 0, 'Expected outer non-throat pins to stay outside the throat');
});

test('computeFittedGridMesh produces deformed Verlet grid and exact SDF zero-isosurface contours', () => {
  const truth = isoParams({
    x: 0.35,
    y: -0.25,
    rotation: 0.45,
    rotX: 0.3,
    rotY: -0.2,
    scaleX: 1.4,
    scaleY: 0.8,
    scaleZ: 1.0,
    distortionStrength: 1.0,
    throatRadius: 0.75,
  });
  const ws = createSingleGeneratorWorkspace();
  const candidate = buildSolvedCandidate(ws, createConcentricRingPins(1), '1', 'repeller', truth, 1.0, 80);

  const mesh = computeFittedGridMesh(candidate, 11);
  assert.equal(mesh.resolution, 11);
  assert.equal(mesh.vertices.length, 121);
  assert.ok(mesh.contourSegments.length > 8, 'Expected non-empty marching-squares SDF contour segments');
  // At least some non-throat vertices should exhibit measurable Verlet warp deflection
  const maxWarp = mesh.vertices.reduce(
    (m, v) => (v.crossedThroat ? m : Math.max(m, Math.hypot(v.finalX - v.startX, v.finalY - v.startY))),
    0
  );
  assert.ok(maxWarp > 0.1, `Expected visible grid warp deflection, got ${maxWarp}`);
});

test('buildGeneratorFromCandidate creates a valid Catastrophe Lab WormholeEdge preserving 3D tilt and anisotropic scale', () => {
  const graph = createBlankCatastropheLabGraph();
  const candidate = {
    sdfId: '1',
    fieldType: 'cusp' as const,
    params: isoParams({
      x: 0.75,
      y: -0.5,
      z: 0.1,
      rotation: (30 * Math.PI) / 180,
      rotX: (20 * Math.PI) / 180,
      rotY: (-15 * Math.PI) / 180,
      scaleX: 1.5,
      scaleY: 0.75,
      scaleZ: 1.1,
      distortionStrength: 1.35,
      throatRadius: 0.82,
    }),
    rmsError: 0.04,
    matchScore: 95,
    pinOutcomes: [],
  };

  const edge = buildGeneratorFromCandidate(graph, candidate);
  assert.equal(edge.shape, 1);
  assert.equal(edge.fieldType, 1);
  assert.equal(edge.radius, 0.82);
  assert.equal(edge.gravityRatio, 1.35);
  assert.deepEqual(edge.scale, [1.5, 0.75, 1.1]);
  assert.deepEqual(edge.mouthA.position, [0.75, -0.5, 0.1]);
  assert.deepEqual(edge.mouthB.position, [0.75, -0.5, 0.1]);

  const [yawDeg, pitchDeg, rollDeg] = eulerDegFromQuaternion(edge.mouthA.quaternion);
  assert.ok(Math.abs(yawDeg - -15) < 0.2, `Expected yaw -15, got ${yawDeg}`);
  assert.ok(Math.abs(pitchDeg - 20) < 0.2, `Expected pitch 20, got ${pitchDeg}`);
  assert.ok(Math.abs(rollDeg - 30) < 0.2, `Expected roll 30, got ${rollDeg}`);
});

test('solveWarpToSdf reports stage progress, streams interim candidates, and supports cooperative abort', () => {
  const pins = createConcentricRingPins(1).map((p) => ({
    ...p,
    targetXY: [p.startXY[0] * 0.78, p.startXY[1] * 0.78] as [number, number],
  }));
  const constraints = buildSolverConstraints('attractor', 'fast-subset', 0, true);

  const stages = new Set<string>();
  const interimBatches: number[] = [];
  const completed = solveWarpToSdf(pins, constraints, {
    onProgress: (evt) => stages.add(evt.stage),
    onInterimCandidates: (cands) => interimBatches.push(cands.length),
    topKFinalists: 2,
  });
  assert.equal(completed.aborted, false);
  assert.ok(stages.has('heuristic'));
  assert.ok(stages.has('coarse'));
  assert.ok(stages.has('refine'));
  assert.ok(stages.has('finalize'));
  assert.ok(
    interimBatches.length >= 2 && interimBatches.every((n) => n >= 1 && n <= 3),
    `Expected at least 2 interim candidate previews, got ${JSON.stringify(interimBatches)}`
  );

  const aborted = solveWarpToSdf(pins, constraints, {
    shouldAbort: () => true,
  });
  assert.equal(aborted.aborted, true);
  assert.equal(aborted.candidates.length, 0);
});

test('reevaluateCandidate updates RMS and matchScore immediately when fine-tuning parameters', () => {
  const truth = isoParams({
    x: 0.2,
    y: -0.25,
    distortionStrength: 1.0,
    throatRadius: 0.75,
  });
  const pins = synthesizePinsFromGenerator(0, 'repeller', truth, createConcentricRingPins(1));
  const ws = createSingleGeneratorWorkspace();
  const exact = buildSolvedCandidate(ws, pins, '0', 'repeller', truth, 1.0, 80);

  const perturbed = reevaluateCandidate(pins, {
    ...exact,
    params: { ...exact.params, x: exact.params.x + 1.2 },
  });
  assert.ok(perturbed.rmsError > exact.rmsError + 0.1);
  assert.ok(perturbed.matchScore < exact.matchScore);

  const restored = reevaluateCandidate(pins, {
    ...perturbed,
    params: truth,
  });
  assert.ok(restored.rmsError < 1e-3);
  assert.equal(restored.matchScore, 100);
});

test('optimizeZDepth stays within [-1.5, 1.5] and recovers off-plane Z-depth warps', () => {
  const truth = isoParams({
    x: 0.1,
    y: -0.1,
    z: 0.65,
    distortionStrength: 1.25,
    throatRadius: 0.85,
  });
  const pins = synthesizePinsFromGenerator(0, 'attractor', truth, createConcentricRingPins(1));
  const constraints = buildSolverConstraints('attractor', 'fast-subset', 0, false, true);

  const result = solveWarpToSdf(pins, constraints, { topKFinalists: 3 });
  const top = result.candidates[0];
  assert.ok(top);
  assert.ok(top.params.z >= -1.5 && top.params.z <= 1.5);
  assert.ok(top.rmsError < 0.08, `Expected low RMS error with Z optimization, got ${top.rmsError}`);
});
