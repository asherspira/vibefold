import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WARP_DOMAIN_MAX,
  WARP_DOMAIN_MIN,
  applySymmetryMove,
  applySymmetryThroatToggle,
  buildSolverConstraints,
  canvasToSim,
  computePlotSquare,
  createConcentricRingPins,
  createGridPatchPins,
  createSymmetricPins,
  hitTestWarpPins,
  simToCanvas,
  summarizeWarpPins,
} from './pinUtils.ts';
import type { WarpPin } from './types.ts';

test('simToCanvas and canvasToSim round-trip accurately inside [-4, +4]', () => {
  const plot = computePlotSquare(800, 600, 40);
  const samples: [number, number][] = [
    [-4, -4],
    [0, 0],
    [2.5, -1.75],
    [4, 4],
  ];
  for (const [x, y] of samples) {
    const [cx, cy] = simToCanvas(x, y, plot);
    const [rx, ry] = canvasToSim(cx, cy, plot);
    assert.ok(Math.abs(rx - x) < 1e-6, `Expected x=${x}, got ${rx}`);
    assert.ok(Math.abs(ry - y) < 1e-6, `Expected y=${y}, got ${ry}`);
  }
});

test('createConcentricRingPins creates 12 unwarped pins within domain bounds', () => {
  const pins = createConcentricRingPins(1);
  assert.equal(pins.length, 12);
  const ids = new Set(pins.map((p) => p.id));
  assert.equal(ids.size, 12);
  for (const pin of pins) {
    assert.deepEqual(pin.targetXY, pin.startXY);
    assert.equal(pin.expectThroat, false);
    assert.ok(pin.startXY[0] >= WARP_DOMAIN_MIN && pin.startXY[0] <= WARP_DOMAIN_MAX);
    assert.ok(pin.startXY[1] >= WARP_DOMAIN_MIN && pin.startXY[1] <= WARP_DOMAIN_MAX);
  }
});

test('createGridPatchPins generates 3x3 (9 pins) and 4x4 (16 pins) centered layouts', () => {
  const patch3 = createGridPatchPins(3, 1);
  assert.equal(patch3.length, 9);
  // Center pin of 3x3 should sit at (0, 0)
  assert.deepEqual(patch3[4].startXY, [0, 0]);

  const patch4 = createGridPatchPins(4, 1);
  assert.equal(patch4.length, 16);
  const avgX = patch4.reduce((acc, p) => acc + p.startXY[0], 0) / patch4.length;
  const avgY = patch4.reduce((acc, p) => acc + p.startXY[1], 0) / patch4.length;
  assert.ok(Math.abs(avgX) < 1e-6);
  assert.ok(Math.abs(avgY) < 1e-6);
});

test('hitTestWarpPins prioritizes destination ghost over overlapping start pin', () => {
  const unwarped: WarpPin[] = [
    { id: 1, startXY: [1, 1], targetXY: [1, 1], expectThroat: false },
  ];
  const hitUnwarped = hitTestWarpPins(unwarped, 1.05, 1.0, 0.25);
  assert.deepEqual(hitUnwarped, { pinId: 1, handle: 'target' });

  const warped: WarpPin[] = [
    { id: 1, startXY: [1, 1], targetXY: [2.5, 1], expectThroat: false },
  ];
  assert.deepEqual(hitTestWarpPins(warped, 1.02, 1.0, 0.25), {
    pinId: 1,
    handle: 'start',
  });
  assert.deepEqual(hitTestWarpPins(warped, 2.48, 1.0, 0.25), {
    pinId: 1,
    handle: 'target',
  });
});

test('createSymmetricPins and applySymmetryMove mirror radial4 and mirrorXY gestures', () => {
  const radial = createSymmetricPins([2, 0], [1, 0], 1, 'radial4');
  assert.equal(radial.length, 4);
  assert.deepEqual(
    radial.map((p) => p.startXY),
    [
      [2, 0],
      [0, 2],
      [-2, 0],
      [0, -2],
    ]
  );
  assert.deepEqual(
    radial.map((p) => p.targetXY),
    [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]
  );

  const movedRadial = applySymmetryMove(radial, 1, 'target', [0.5, 0.2], 'radial4');
  assert.deepEqual(movedRadial[0].targetXY, [0.5, 0.2]);
  assert.deepEqual(movedRadial[1].targetXY, [-0.2, 0.5]);
  assert.deepEqual(movedRadial[2].targetXY, [-0.5, -0.2]);
  assert.deepEqual(movedRadial[3].targetXY, [0.2, -0.5]);

  const mirrored = createSymmetricPins([2, 1], [3, 1.5], 1, 'mirrorXY');
  assert.equal(mirrored.length, 4);
  assert.deepEqual(mirrored[1].targetXY, [-3, 1.5]);
  assert.deepEqual(mirrored[2].targetXY, [3, -1.5]);
  assert.deepEqual(mirrored[3].targetXY, [-3, -1.5]);
});

test('summarizeWarpPins infers attractor, repeller, cusp, and unwarped polarities', () => {
  const unwarped = createConcentricRingPins(1);
  assert.equal(summarizeWarpPins(unwarped).estimatedPolarity, 'unwarped');

  // Pull all pins inward toward origin -> attractor
  const inward = unwarped.map((p) => ({
    ...p,
    targetXY: [p.startXY[0] * 0.5, p.startXY[1] * 0.5] as [number, number],
  }));
  const inwardSummary = summarizeWarpPins(inward);
  assert.equal(inwardSummary.estimatedPolarity, 'attractor');
  assert.equal(inwardSummary.displacedCount, 12);

  // Push all pins outward -> repeller
  const outward = unwarped.map((p) => ({
    ...p,
    targetXY: [p.startXY[0] * 1.35, p.startXY[1] * 1.35] as [number, number],
  }));
  assert.equal(summarizeWarpPins(outward).estimatedPolarity, 'repeller');

  // Uniform lateral shift -> cusp / shear
  const shear = unwarped.map((p) => ({
    ...p,
    targetXY: [p.startXY[0] + 0.8, p.startXY[1]] as [number, number],
  }));
  assert.equal(summarizeWarpPins(shear).estimatedPolarity, 'cusp');
});

test('buildSolverConstraints maps field filter, SDF scope, and optional Z-depth cleanly', () => {
  const autoCore = buildSolverConstraints('auto', 'all-core', 0);
  assert.deepEqual(autoCore.allowedFieldTypes, ['attractor', 'repeller', 'cusp']);
  assert.ok(autoCore.candidateSdfIds.length >= 6);
  assert.equal(autoCore.optimizeZDepth, false);

  const cuspFast = buildSolverConstraints('cusp', 'fast-subset', 0.25, false, true);
  assert.deepEqual(cuspFast.allowedFieldTypes, ['cusp']);
  assert.equal(cuspFast.candidateSdfIds.length, 6);
  assert.equal(cuspFast.zDepth, 0.25);
  assert.equal(cuspFast.allowAnisotropicTransform, false);
  assert.equal(cuspFast.optimizeZDepth, true);
});

test('applySymmetryThroatToggle synchronizes expectThroat across radial4 and mirrorXY partners', () => {
  const radial = createSymmetricPins([1.2, 0], [1.2, 0], 1, 'radial4');
  const toggledRadial = applySymmetryThroatToggle(radial, 1, 'radial4');
  assert.equal(toggledRadial.every((p) => p.expectThroat === true), true);

  const toggledSingle = applySymmetryThroatToggle(toggledRadial, 1, 'none');
  assert.equal(toggledSingle[0].expectThroat, false);
  assert.equal(toggledSingle[1].expectThroat, true);

  const mirrored = createSymmetricPins([1.0, 1.0], [1.0, 1.0], 1, 'mirrorXY');
  const toggledMirror = applySymmetryThroatToggle(mirrored, 1, 'mirrorXY');
  assert.equal(toggledMirror.every((p) => p.expectThroat === true), true);
});
