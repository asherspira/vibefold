import test from 'node:test';
import assert from 'node:assert/strict';
import { compileCpuMultiverse } from '../../utils/catastropheMetric.ts';
import { traceCatastropheRayEndpoint } from '../../utils/catastropheRayTracer.ts';
import {
  createBlankCatastropheLabGraph,
  createCatastropheLabGraph,
  eulerDegFromQuaternion,
  quatRotateInvVec3,
} from '../../utils/wormholeMultiverse.ts';
import { wormholeSdf, type WormholeShapeId } from '../../utils/wormholeSdf.ts';
import {
  applyCandidateToGraph,
  buildGeneratorFromCandidate,
} from './commitGenerator.ts';
import {
  buildSolvedCandidate,
  computeBaselineDisplacementRms,
  computeFittedGridMesh,
  createSingleGeneratorWorkspace,
  evaluateCandidateFast,
  reevaluateCandidate,
  updateWorkspaceCandidate,
  writeEulerRadToQuat,
  type CandidateParams,
} from './evaluator.ts';
import {
  buildSolverConstraints,
  createConcentricRingPins,
  createGridPatchPins,
} from './pinUtils.ts';
import { estimateInitialGuess, solveWarpToSdf } from './solverEngine.ts';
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

function evalGeneratorSdfAtControlPlane(
  shape: WormholeShapeId,
  params: CandidateParams,
  wx: number,
  wy: number
): number {
  const quat: [number, number, number, number] = [0, 0, 0, 1];
  writeEulerRadToQuat(params.rotY, params.rotX, params.rotation, quat);
  const rel: [number, number, number] = [wx - params.x, wy - params.y, 0 - params.z];
  const [lx, ly, lz] = quatRotateInvVec3(quat, rel);
  return wormholeSdf(shape, lx, ly, lz, params.throatRadius, [
    params.scaleX,
    params.scaleY,
    params.scaleZ,
  ]);
}

test('forward evaluator produces zero RMS error, zero throat misses, and 100% score on exact generator parameters', () => {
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
  assert.equal(fast.throatMismatches, 0);

  const baseline = computeBaselineDisplacementRms(pins);
  const full = buildSolvedCandidate(ws, pins, '0', 'attractor', truth, baseline, 80);
  assert.equal(full.matchScore, 100);
  assert.equal(full.throatMismatches, 0);
  assert.ok(full.objectiveLoss < 1e-6);
  assert.equal(full.pinOutcomes.length, pins.length);
  for (const outcome of full.pinOutcomes) {
    assert.ok(outcome.errorDist < 1e-3);
  }
});

test('rmsError reports pure Euclidean landing distance separately from throat mismatch penalties', () => {
  const truth = isoParams({
    x: 0.0,
    y: 0.0,
    distortionStrength: 1.0,
    throatRadius: 0.75,
  });
  const basePins = synthesizePinsFromGenerator(0, 'attractor', truth, createConcentricRingPins(1));
  // Add a throat pin located far outside the 0.75 radius so the truth candidate misses it
  // while matching every non-throat pin to zero Euclidean error.
  const pinsWithMissedThroat: WarpPin[] = [
    ...basePins,
    { id: 999, startXY: [2.4, 0.0], targetXY: [2.4, 0.0], expectThroat: true },
  ];

  const ws = createSingleGeneratorWorkspace();
  const fast = evaluateCandidateFast(ws, pinsWithMissedThroat, 0, 'attractor', truth, 80);
  assert.equal(fast.throatMismatches, 1);
  assert.ok(
    fast.rmsError < 1e-3,
    `Expected pure Euclidean RMS on matched non-throat pins < 1e-3, got ${fast.rmsError}`
  );
  assert.ok(
    fast.loss > 0.1,
    `Expected penalized optimization loss to reflect throat mismatch, got ${fast.loss}`
  );

  const baseline = computeBaselineDisplacementRms(pinsWithMissedThroat);
  const solved = buildSolvedCandidate(
    ws,
    pinsWithMissedThroat,
    '0',
    'attractor',
    truth,
    baseline,
    80
  );
  assert.equal(solved.throatMismatches, 1);
  assert.ok(solved.rmsError < 1e-3, `Expected pure Euclidean RMS < 1e-3, got ${solved.rmsError}`);
  assert.ok(solved.objectiveLoss > solved.rmsError);
  assert.ok(
    solved.matchScore < 90,
    `Expected display matchScore to be penalized by missed throat pin, got ${solved.matchScore}`
  );
  // Pin outcome errorDist for the missed throat pin should be pure radial gap (~1.65), not +1.65 inflated
  const missedOutcome = solved.pinOutcomes.find((o) => o.pinId === 999);
  assert.ok(missedOutcome && !missedOutcome.crossedThroat);
  assert.ok(
    Math.abs(missedOutcome.errorDist - (2.4 - 0.75)) < 0.02,
    `Expected pure radial gap ~1.65, got ${missedOutcome.errorDist}`
  );
});

test('solveWarpToSdf recovers an off-center Sphere Attractor and its physical parameters', () => {
  const truth = isoParams({
    x: 0.55,
    y: -0.4,
    distortionStrength: 1.15,
    throatRadius: 0.68,
  });
  const pins = synthesizePinsFromGenerator(0, 'attractor', truth, createConcentricRingPins(1));
  const constraints = buildSolverConstraints('auto', 'fast-subset', 0, false);

  const result = solveWarpToSdf(pins, constraints);
  assert.equal(result.aborted, false);
  assert.ok(result.candidates.length >= 1 && result.candidates.length <= 3);

  const top = result.candidates[0];
  assert.equal(top.fieldType, 'attractor');
  assert.equal(top.throatMismatches, 0);
  assert.ok(top.rmsError < 0.08, `Expected RMS < 0.08, got ${top.rmsError}`);
  assert.ok(top.matchScore > 82, `Expected matchScore > 82, got ${top.matchScore}`);
  assert.ok(
    Math.hypot(top.params.x - truth.x, top.params.y - truth.y) < 0.15,
    `Expected center near (${truth.x}, ${truth.y}), got (${top.params.x}, ${top.params.y})`
  );
  assert.ok(
    Math.abs(top.params.throatRadius - truth.throatRadius) < 0.25,
    `Expected throatRadius near ${truth.throatRadius}, got ${top.params.throatRadius}`
  );
  assert.ok(
    Math.abs(top.params.distortionStrength - truth.distortionStrength) < 0.35,
    `Expected distortionStrength near ${truth.distortionStrength}, got ${top.params.distortionStrength}`
  );
});

test('solveWarpToSdf recovers a Repeller / Barrier field and its center/strength parameters', () => {
  const truth = isoParams({
    x: -0.45,
    y: 0.4,
    distortionStrength: 1.2,
    throatRadius: 0.72,
  });
  const pins = synthesizePinsFromGenerator(0, 'repeller', truth, createConcentricRingPins(1));
  const constraints = buildSolverConstraints('auto', 'fast-subset', 0, false);

  const result = solveWarpToSdf(pins, constraints);
  const top = result.candidates[0];
  assert.ok(top, 'Expected at least one solved candidate');
  assert.equal(top.fieldType, 'repeller');
  assert.equal(top.throatMismatches, 0);
  assert.ok(top.rmsError < 0.08, `Expected RMS < 0.08, got ${top.rmsError}`);
  assert.ok(top.matchScore > 82, `Expected matchScore > 82, got ${top.matchScore}`);
  assert.ok(
    Math.hypot(top.params.x - truth.x, top.params.y - truth.y) < 0.15,
    `Expected center near (${truth.x}, ${truth.y}), got (${top.params.x}, ${top.params.y})`
  );
  assert.ok(
    Math.abs(top.params.distortionStrength - truth.distortionStrength) < 0.35,
    `Expected distortionStrength near ${truth.distortionStrength}, got ${top.params.distortionStrength}`
  );
});

test('solveWarpToSdf recovers a Cusp / Fold Shear generator and its center from sheared warp pins', () => {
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
  assert.equal(top.throatMismatches, 0);
  assert.ok(top.rmsError < 0.14, `Expected RMS < 0.14, got ${top.rmsError}`);
  assert.ok(top.matchScore > 72, `Expected matchScore > 72, got ${top.matchScore}`);
  assert.ok(
    Math.hypot(top.params.x - truth.x, top.params.y - truth.y) < 0.35,
    `Expected center near (${truth.x}, ${truth.y}), got (${top.params.x}, ${top.params.y})`
  );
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

  const isoResult = solveWarpToSdf(pins, {
    allowedFieldTypes: ['repeller'],
    candidateSdfIds: ['0'],
    zDepth: 0,
    allowAnisotropicTransform: false,
  });
  const anisoResult = solveWarpToSdf(pins, {
    allowedFieldTypes: ['repeller'],
    candidateSdfIds: ['0'],
    zDepth: 0,
    allowAnisotropicTransform: true,
  });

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

test('Sphere anisotropic search unlocks scaleZ and outperforms scaleZ=1 isotropic fit on a scaleZ = 1.8 sphere', () => {
  const truth = isoParams({
    x: 0.2,
    y: -0.15,
    scaleX: 1.0,
    scaleY: 1.0,
    scaleZ: 1.8,
    distortionStrength: 1.15,
    throatRadius: 0.75,
  });
  const pins = synthesizePinsFromGenerator(0, 'repeller', truth, createGridPatchPins(4, 1));

  // Verify scaleZ = 1.8 is strongly visible in the warp when scaleZ is frozen at 1.0
  const ws = createSingleGeneratorWorkspace();
  const frozenEval = evaluateCandidateFast(
    ws,
    pins,
    0,
    'repeller',
    { ...truth, scaleZ: 1.0 },
    80
  );
  assert.ok(
    frozenEval.rmsError > 1.0,
    `Expected scaleZ = 1.0 mismatch to be strongly visible (rms > 1.0), got ${frozenEval.rmsError}`
  );

  const isoResult = solveWarpToSdf(pins, {
    allowedFieldTypes: ['repeller'],
    candidateSdfIds: ['0'],
    zDepth: 0,
    allowAnisotropicTransform: false,
  });
  const anisoResult = solveWarpToSdf(pins, {
    allowedFieldTypes: ['repeller'],
    candidateSdfIds: ['0'],
    zDepth: 0,
    allowAnisotropicTransform: true,
  });
  const isoTop = isoResult.candidates[0];
  const anisoTop = anisoResult.candidates[0];
  assert.ok(isoTop && anisoTop, 'Expected solved candidates');
  assert.equal(anisoTop.throatMismatches, 0);
  assert.ok(
    anisoTop.rmsError < isoTop.rmsError,
    `Expected unlocked scaleZ RMS (${anisoTop.rmsError}) < frozen-scaleZ isotropic RMS (${isoTop.rmsError})`
  );
  assert.ok(anisoTop.rmsError < 0.08, `Expected low RMS with unlocked scaleZ, got ${anisoTop.rmsError}`);
  assert.ok(
    anisoTop.params.scaleZ > 1.08,
    `Expected Sphere search to unlock scaleZ > 1.08 for truth 1.8, got ${anisoTop.params.scaleZ}`
  );
});

test('estimateInitialGuess throat radius strictly contains farthest expectThroat pin', () => {
  const pins: WarpPin[] = [
    { id: 1, startXY: [0.0, 0.0], targetXY: [0.0, 0.0], expectThroat: true },
    { id: 2, startXY: [0.9, 0.0], targetXY: [0.9, 0.0], expectThroat: true },
    { id: 3, startXY: [-0.9, 0.0], targetXY: [-0.9, 0.0], expectThroat: true },
    { id: 4, startXY: [2.2, 0.0], targetXY: [1.7, 0.0], expectThroat: false },
    { id: 5, startXY: [-2.2, 0.0], targetXY: [-1.7, 0.0], expectThroat: false },
    { id: 6, startXY: [0.0, 2.2], targetXY: [0.0, 1.7], expectThroat: false },
    { id: 7, startXY: [0.0, -2.2], targetXY: [0.0, -1.7], expectThroat: false },
  ];
  const guess = estimateInitialGuess(pins);
  assert.ok(
    guess.throatRadius >= 0.9,
    `Expected initial throatRadius >= 0.90 to contain throat pins, got ${guess.throatRadius}`
  );
  assert.ok(
    guess.throatRadius < 2.2,
    `Expected initial throatRadius < 2.20 to stay inside outer non-throat pins, got ${guess.throatRadius}`
  );
});

test('estimateInitialGuess distinguishes axisymmetric sphere radial lines from non-radial rotated cuboid', () => {
  const sphereTruth = isoParams({
    x: 0.4,
    y: -0.3,
    distortionStrength: 1.1,
    throatRadius: 0.72,
  });
  const spherePins = synthesizePinsFromGenerator(
    0,
    'attractor',
    sphereTruth,
    createConcentricRingPins(1)
  );
  const sphereGuess = estimateInitialGuess(spherePins);
  assert.ok(
    sphereGuess.radialLineResidual !== null && sphereGuess.radialLineResidual < 0.03,
    `Expected near-zero radial line residual for sphere, got ${sphereGuess.radialLineResidual}`
  );
  assert.ok(
    Math.hypot(
      sphereGuess.attractorCenter[0] - sphereTruth.x,
      sphereGuess.attractorCenter[1] - sphereTruth.y
    ) < 0.05
  );

  // Rotated elongated cuboid has non-central face-normal deflection lines
  const cuboidTruth = isoParams({
    x: 0.5,
    y: -0.35,
    rotation: 0.65,
    scaleX: 1.7,
    scaleY: 0.65,
    distortionStrength: 1.25,
    throatRadius: 0.78,
  });
  const cuboidPins = synthesizePinsFromGenerator(
    1,
    'repeller',
    cuboidTruth,
    createGridPatchPins(4, 1)
  );
  const cuboidGuess = estimateInitialGuess(cuboidPins);
  assert.ok(
    cuboidGuess.radialLineResidual === null || cuboidGuess.radialLineResidual > 0.1,
    `Expected elevated radial line residual for rotated cuboid, got ${cuboidGuess.radialLineResidual}`
  );
  assert.ok(
    Math.hypot(
      cuboidGuess.repellerCenter[0] - cuboidTruth.x,
      cuboidGuess.repellerCenter[1] - cuboidTruth.y
    ) < 0.9,
    `Expected cuboid fallback center near truth (${cuboidTruth.x}, ${cuboidTruth.y}), got (${cuboidGuess.repellerCenter[0]}, ${cuboidGuess.repellerCenter[1]})`
  );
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
  assert.equal(top.throatMismatches, 0);

  const throatOutcome = top.pinOutcomes.find((o) => o.pinId === 1);
  assert.ok(throatOutcome?.crossedThroat, 'Expected pin #1 to be captured by the throat');

  const outerSwallowed = top.pinOutcomes.filter((o) => o.pinId !== 1 && o.crossedThroat);
  assert.equal(outerSwallowed.length, 0, 'Expected outer non-throat pins to stay outside the throat');
});

test('computeFittedGridMesh extracts exact z = 0 control-plane SDF zero-set contours at z = 0, z = 0.65, and off-plane z = 1.2', () => {
  const ws = createSingleGeneratorWorkspace();

  // Case 1: Tilted, stretched cuboid at z = 0
  const onPlaneParams = isoParams({
    x: 0.35,
    y: -0.25,
    z: 0,
    rotation: 0.45,
    rotX: 0.3,
    rotY: -0.2,
    scaleX: 1.4,
    scaleY: 0.8,
    scaleZ: 1.0,
    distortionStrength: 1.0,
    throatRadius: 0.75,
  });
  const onPlaneCand = buildSolvedCandidate(
    ws,
    createConcentricRingPins(1),
    '1',
    'repeller',
    onPlaneParams,
    1.0,
    80
  );
  const onPlaneMesh = computeFittedGridMesh(onPlaneCand, 11);
  assert.equal(onPlaneMesh.resolution, 11);
  assert.equal(onPlaneMesh.vertices.length, 121);
  assert.ok(onPlaneMesh.contourSegments.length > 8);
  let maxAbsSdfOnPlane = 0;
  for (const [x0, y0, x1, y1] of onPlaneMesh.contourSegments) {
    maxAbsSdfOnPlane = Math.max(
      maxAbsSdfOnPlane,
      Math.abs(evalGeneratorSdfAtControlPlane(1, onPlaneParams, x0, y0)),
      Math.abs(evalGeneratorSdfAtControlPlane(1, onPlaneParams, x1, y1))
    );
  }
  assert.ok(
    maxAbsSdfOnPlane < 0.015,
    `Expected z = 0 contour endpoints on SDF zero set (< 0.015), got max |SDF| = ${maxAbsSdfOnPlane}`
  );

  // Case 2: Sphere off the control plane at z = 0.65 (intersects z = 0 at radius sqrt(0.85^2 - 0.65^2) = 0.5477)
  const offPlaneParams = isoParams({
    x: 0.1,
    y: -0.1,
    z: 0.65,
    distortionStrength: 1.25,
    throatRadius: 0.85,
  });
  const offPlaneCand = buildSolvedCandidate(
    ws,
    createConcentricRingPins(1),
    '0',
    'attractor',
    offPlaneParams,
    1.0,
    80
  );
  const offPlaneMesh = computeFittedGridMesh(offPlaneCand, 11);
  assert.ok(offPlaneMesh.contourSegments.length > 8);
  let sumAbsSdf = 0;
  let countPts = 0;
  let maxAbsSdfOffPlane = 0;
  for (const [x0, y0, x1, y1] of offPlaneMesh.contourSegments) {
    const s0 = Math.abs(evalGeneratorSdfAtControlPlane(0, offPlaneParams, x0, y0));
    const s1 = Math.abs(evalGeneratorSdfAtControlPlane(0, offPlaneParams, x1, y1));
    sumAbsSdf += s0 + s1;
    countPts += 2;
    maxAbsSdfOffPlane = Math.max(maxAbsSdfOffPlane, s0, s1);
  }
  const meanAbsSdf = sumAbsSdf / Math.max(1, countPts);
  assert.ok(
    meanAbsSdf < 0.005 && maxAbsSdfOffPlane < 0.01,
    `Expected z = 0.65 contour slice on true z = 0 zero set, got mean |SDF| = ${meanAbsSdf}, max = ${maxAbsSdfOffPlane}`
  );

  // Case 3: Sphere completely above z = 0 (r = 0.6, z = 1.2 -> no intersection with z = 0)
  const disjointParams = isoParams({
    x: 0,
    y: 0,
    z: 1.2,
    distortionStrength: 1.0,
    throatRadius: 0.6,
  });
  const disjointCand = buildSolvedCandidate(
    ws,
    createConcentricRingPins(1),
    '0',
    'attractor',
    disjointParams,
    1.0,
    80
  );
  const disjointMesh = computeFittedGridMesh(disjointCand, 9);
  assert.equal(
    disjointMesh.contourSegments.length,
    0,
    'Expected zero z = 0 contour segments when generator does not intersect the control plane'
  );
});

test('applyCandidateToGraph replace mode reproduces solver pins on the placed Catastrophe Lab world while append preserves existing generators', () => {
  const existingGraph = createCatastropheLabGraph('cusp-fold');
  const initialCount = existingGraph.wormholes.length;
  assert.ok(initialCount >= 1, 'Expected default cusp-fold preset to have at least one generator');

  const truth = isoParams({
    x: 0.45,
    y: -0.35,
    z: 0.1,
    distortionStrength: 1.15,
    throatRadius: 0.72,
  });
  const pins = synthesizePinsFromGenerator(0, 'attractor', truth, createConcentricRingPins(1));
  const ws = createSingleGeneratorWorkspace();
  const candidate = buildSolvedCandidate(
    ws,
    pins,
    '0',
    'attractor',
    truth,
    computeBaselineDisplacementRms(pins),
    80
  );

  // Replace mode clears existing preset generators so world replay matches the single-generator inverse model
  const replaced = applyCandidateToGraph(existingGraph, candidate, 'replace');
  assert.equal(replaced.graph.wormholes.length, 1);

  const replacedMv = compileCpuMultiverse(replaced.graph);
  let sumErr = 0;
  let maxErr = 0;
  for (const pin of pins) {
    const out = traceCatastropheRayEndpoint(replacedMv, pin.startXY[0], pin.startXY[1], {
      startUniverse: 0,
      maxSteps: 80,
      maxCrossings: 2,
    });
    assert.equal(out.crossedThroat, Boolean(pin.expectThroat));
    if (!pin.expectThroat) {
      const d = Math.hypot(out.finalX - pin.targetXY[0], out.finalY - pin.targetXY[1]);
      sumErr += d;
      maxErr = Math.max(maxErr, d);
    }
  }
  const meanErr = sumErr / Math.max(1, pins.filter((p) => !p.expectThroat).length);
  assert.ok(
    meanErr < 0.005 && maxErr < 0.01,
    `Expected placed world (replace mode) to replay solver pins exactly, got mean=${meanErr}, max=${maxErr}`
  );

  // Append mode keeps the pre-existing Whitney Cusp Fold generator alongside the new one
  const appended = applyCandidateToGraph(existingGraph, candidate, 'append');
  assert.equal(appended.graph.wormholes.length, initialCount + 1);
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
    throatMismatches: 0,
    objectiveLoss: 0.0016,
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
  assert.equal(restored.throatMismatches, 0);
  assert.equal(restored.matchScore, 100);
});

test('optimizeZDepth stays within [-1.5, 1.5], recovers off-plane Z-depth warps, and captures non-unique (z, strength, radius) trade-off', () => {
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
  assert.equal(top.throatMismatches, 0);
  assert.ok(top.params.z >= -1.5 && top.params.z <= 1.5);
  assert.ok(top.rmsError < 0.08, `Expected low RMS error with Z optimization, got ${top.rmsError}`);
  // The 2D inverse problem has a genuine (z, strength, throatRadius) near-degeneracy,
  // but center (x, y) and off-plane Z magnitude remain well-constrained:
  assert.ok(
    Math.hypot(top.params.x - truth.x, top.params.y - truth.y) < 0.15,
    `Expected recovered center near (${truth.x}, ${truth.y}), got (${top.params.x}, ${top.params.y})`
  );
  assert.ok(
    Math.abs(top.params.z - truth.z) < 0.25,
    `Expected recovered z near ${truth.z} (allowing known 2D inverse trade-off), got ${top.params.z}`
  );
});
