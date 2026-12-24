import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { evaluate as globalEvaluate } from 'mathjs';
import {
  compileGraphList,
  isCompiledGeometry,
  isCompiledParametric,
  isCompiledPointList,
  mathjsEvaluator,
  resolveSteps,
  sampleExplicitCurve,
  sampleParametricCurve,
} from './mathGraphCore/graphCore.ts';
import { findKeyPoints } from './mathGraphCore/keypoints.ts';
import {
  dragTargetsFromSource,
  rewriteLiteralInSource,
  splitTupleList,
} from './mathGraphCore/tuples.ts';
import { rewriteGraphSyntax } from './mathGraphCore/rewrite.ts';
import {
  sampleImplicitContours,
  sampleImplicitField,
} from './mathGraphCore/implicit.ts';
import { EULER_MASCHERONI } from './mathGraphCore/functions.ts';
import {
  GRAPH_EXPRESSION_PRESETS,
  GRAPH_PRESET_CATEGORIES,
  findGraphExpressionPreset,
  groupGraphPresetsByCategory,
} from './mathGraphCore/presets.ts';

test('mathjsEvaluator classifies explicit, implicit, inequality, and rejects invalid/chained forms', () => {
  const sinExpr = mathjsEvaluator.compile('y = sin(a x)');
  assert.equal(sinExpr.error, null);
  assert.equal(sinExpr.kind, 'explicit-y');
  assert.equal(sinExpr.op, '=');
  assert.deepEqual(sinExpr.symbols, ['a']);
  assert.ok(Math.abs(sinExpr.evaluate({ x: Math.PI / 4, a: 2 }) - 1) < 1e-9);

  const bareParabola = mathjsEvaluator.compile('x^2');
  assert.equal(bareParabola.error, null);
  assert.equal(bareParabola.kind, 'explicit-y');
  assert.equal(bareParabola.op, '=');
  assert.deepEqual(bareParabola.symbols, []);
  assert.equal(bareParabola.evaluate({ x: -3 }), 9);

  const explicitY = mathjsEvaluator.compile('y = x^2');
  assert.equal(explicitY.error, null);
  assert.equal(explicitY.kind, 'explicit-y');
  assert.equal(explicitY.op, '=');

  const sidewaysParabola = mathjsEvaluator.compile('x = y^2');
  assert.equal(sidewaysParabola.error, null);
  assert.equal(sidewaysParabola.kind, 'explicit-x');
  assert.equal(sidewaysParabola.op, '=');
  assert.deepEqual(sidewaysParabola.symbols, []);
  assert.equal(sidewaysParabola.evaluate({ y: -2.5 }), 6.25);

  // Implicit equations (two-sided, or dependent var appears on RHS)
  const circle = mathjsEvaluator.compile('x^2 + y^2 = 4');
  assert.equal(circle.error, null);
  assert.equal(circle.kind, 'implicit');
  assert.equal(circle.op, '=');
  assert.deepEqual(circle.symbols, []);
  assert.equal(circle.evaluate({ x: 2, y: 0 }), 0);
  assert.equal(circle.evaluate({ x: 0, y: 0 }), -4);
  assert.equal(circle.evaluate({ x: 3, y: 0 }), 5);

  const selfRefY = mathjsEvaluator.compile('y = x + y^2');
  assert.equal(selfRefY.error, null);
  assert.equal(selfRefY.kind, 'implicit');
  assert.equal(selfRefY.op, '=');
  assert.equal(selfRefY.evaluate({ x: 1, y: 2 }), 2 - (1 + 4));

  const trigImplicit = mathjsEvaluator.compile('sin(x) + cos(y) = a');
  assert.equal(trigImplicit.error, null);
  assert.equal(trigImplicit.kind, 'implicit');
  assert.equal(trigImplicit.op, '=');
  assert.deepEqual(trigImplicit.symbols, ['a']);

  // Inequalities (ASCII and Unicode ≤, ≥) with sign convention F(x, y) = lhs - rhs
  const strictLt = mathjsEvaluator.compile('y < sin(x)');
  assert.equal(strictLt.error, null);
  assert.equal(strictLt.kind, 'inequality');
  assert.equal(strictLt.op, '<');
  assert.ok(strictLt.evaluate({ x: 0, y: -1 }) < 0);
  assert.ok(strictLt.evaluate({ x: 0, y: 1 }) > 0);

  const discLe = mathjsEvaluator.compile('x^2 + y^2 <= r^2');
  assert.equal(discLe.error, null);
  assert.equal(discLe.kind, 'inequality');
  assert.equal(discLe.op, '<=');
  assert.deepEqual(discLe.symbols, ['r']);
  assert.equal(discLe.evaluate({ x: 1, y: 0, r: 2 }), -3);

  const unicodeLe = mathjsEvaluator.compile('x^2 + y^2 ≤ r^2');
  assert.equal(unicodeLe.error, null);
  assert.equal(unicodeLe.kind, 'inequality');
  assert.equal(unicodeLe.op, '<=');
  assert.deepEqual(unicodeLe.symbols, ['r']);

  const unicodeGe = mathjsEvaluator.compile('y ≥ x^2 - 1');
  assert.equal(unicodeGe.error, null);
  assert.equal(unicodeGe.kind, 'inequality');
  assert.equal(unicodeGe.op, '>=');
  assert.equal(unicodeGe.evaluate({ x: 0, y: 0 }), 1);

  const empty = mathjsEvaluator.compile('   ');
  assert.equal(empty.kind, null);
  assert.equal(empty.op, null);
  assert.equal(empty.error, null);
  assert.ok(Number.isNaN(empty.evaluate({ x: 1 })));

  // Chained, mixed, invalid operators, bare y expressions
  for (const invalid of [
    '0 < y < 1',
    'y = x = 1',
    'x <= y = 1',
    'x != 0',
    'x == 1',
    'x + y',
  ]) {
    const res = mathjsEvaluator.compile(invalid);
    assert.equal(res.kind, null, `expected null kind for "${invalid}"`);
    assert.ok(res.error !== null && res.error.length > 0, `expected error for "${invalid}"`);
    assert.ok(Number.isNaN(res.evaluate({ x: 1, y: 1 })));
  }
});

test('mathjsEvaluator reports parse errors, unknown functions, and never silently falls back to 0', () => {
  const syntaxErr = mathjsEvaluator.compile('y = sqrt(');
  assert.equal(syntaxErr.kind, null);
  assert.ok(syntaxErr.error !== null && syntaxErr.error.length > 0);
  assert.ok(Number.isNaN(syntaxErr.evaluate({ x: 2 })));

  const unknownFn = mathjsEvaluator.compile('y = bogusFn(x)');
  assert.equal(unknownFn.kind, null);
  assert.ok(
    unknownFn.error !== null && unknownFn.error.toLowerCase().includes('undefined function'),
    `expected unknown function error, got "${unknownFn.error}"`
  );
  assert.ok(Number.isNaN(unknownFn.evaluate({ x: 2 })));

  const missingRhs = mathjsEvaluator.compile('y = ');
  assert.equal(missingRhs.kind, null);
  assert.ok(missingRhs.error !== null);

  // Domain-undefined points (sqrt of negative, division by zero) return NaN, never 0
  const sqrtExpr = mathjsEvaluator.compile('y = sqrt(x)');
  assert.equal(sqrtExpr.error, null);
  assert.ok(Number.isNaN(sqrtExpr.evaluate({ x: -1 })), 'sqrt(-1) must return NaN, not 0');
  assert.equal(sqrtExpr.evaluate({ x: 9 }), 3);

  const invExpr = mathjsEvaluator.compile('y = 1 / x');
  assert.equal(invExpr.error, null);
  assert.ok(Number.isNaN(invExpr.evaluate({ x: 0 })), '1/0 must return NaN, not Infinity or 0');
});

test('mathjsEvaluator extracts free variables while ignoring x, y, and reserved constants', () => {
  const expr = mathjsEvaluator.compile('y = a * sin(b * x + pi) + k * cos(tau * x) + e - phi');
  assert.equal(expr.error, null);
  assert.equal(expr.kind, 'explicit-y');
  assert.deepEqual(expr.symbols, ['a', 'b', 'k']);

  // Complex imaginary unit i is reserved and not surfaced as a slider
  const imagExpr = mathjsEvaluator.compile('y = a * x + i');
  assert.equal(imagExpr.error, null);
  assert.deepEqual(imagExpr.symbols, ['a']);
  assert.ok(Number.isNaN(imagExpr.evaluate({ x: 1, a: 2 })), 'complex result must return NaN');
});

test('sampleExplicitCurve plots continuous explicit-y and explicit-x curves and breaks cleanly at asymptotes', () => {
  const bounds = { minX: -4, maxX: 4, minY: -4, maxY: 4 };

  // Continuous bare parabola x^2 -> 1 strip
  const para = sampleExplicitCurve(mathjsEvaluator.compile('x^2'), {}, bounds, 200);
  assert.equal(para.strips.length, 1);
  assert.equal(para.strips[0].length, 200 * 2);
  assert.ok(Math.abs(para.strips[0][0] - -4) < 1e-9);
  assert.ok(Math.abs(para.strips[0][1] - 16) < 1e-9);

  // Explicit-x curve x = y^2 -> [x, y] pairs with x = y^2
  const sideways = sampleExplicitCurve(mathjsEvaluator.compile('x = y^2'), {}, bounds, 160);
  assert.equal(sideways.strips.length, 1);
  for (let i = 0; i < sideways.strips[0].length; i += 2) {
    const x = sideways.strips[0][i];
    const y = sideways.strips[0][i + 1];
    assert.ok(Math.abs(x - y * y) < 1e-9, `expected x=${y * y}, got ${x}`);
  }

  // y = 1/x with EVEN sample count (so x = 0 is straddled, never directly sampled) -> 2 strips, no segment crosses x = 0
  const inv = sampleExplicitCurve(mathjsEvaluator.compile('y = 1/x'), {}, bounds, 300);
  assert.equal(inv.strips.length, 2, `expected 2 strips for y = 1/x, got ${inv.strips.length}`);
  for (const strip of inv.strips) {
    for (let i = 0; i + 2 < strip.length; i += 2) {
      const x0 = strip[i];
      const x1 = strip[i + 2];
      assert.ok(x0 * x1 > 0, `strip segment must not bridge x=0 asymptote: [${x0}, ${x1}]`);
    }
  }

  // y = tan(x) over [-4, 4] has vertical asymptotes at -pi/2 and +pi/2 -> 3 continuous strips
  const tan = sampleExplicitCurve(mathjsEvaluator.compile('y = tan(x)'), {}, bounds, 400);
  assert.equal(tan.strips.length, 3, `expected 3 strips for y = tan(x) on [-4, 4], got ${tan.strips.length}`);
  const poles = [-Math.PI / 2, Math.PI / 2];
  for (const strip of tan.strips) {
    for (let i = 0; i + 2 < strip.length; i += 2) {
      const x0 = strip[i];
      const x1 = strip[i + 2];
      for (const pole of poles) {
        assert.ok(
          (x0 - pole) * (x1 - pole) > 0,
          `tan(x) strip must not bridge pole ${pole.toFixed(4)}: [${x0}, ${x1}]`
        );
      }
    }
  }

  // y = sqrt(x) over [-4, 4] skips negative x (NaN) and produces 1 strip on [0, 4]
  const sqrtCurve = sampleExplicitCurve(mathjsEvaluator.compile('y = sqrt(x)'), {}, bounds, 201);
  assert.equal(sqrtCurve.strips.length, 1);
  for (let i = 0; i < sqrtCurve.strips[0].length; i += 2) {
    assert.ok(sqrtCurve.strips[0][i] >= -1e-12);
    assert.ok(sqrtCurve.strips[0][i + 1] >= 0);
  }

  // Errored expression samples zero strips
  const errored = sampleExplicitCurve(mathjsEvaluator.compile('y = sqrt('), {}, bounds, 100);
  assert.equal(errored.strips.length, 0);
});

test('sampleImplicitField extracts accurate circle, lemniscate, and elliptic curve contours', () => {
  const bounds = { minX: -3, maxX: 3, minY: -3, maxY: 3 };

  // Circle x^2 + y^2 = 4 -> all endpoints near radius 2, covering all 4 quadrants, empty fill
  const circleExpr = mathjsEvaluator.compile('x^2 + y^2 = 4');
  const circle = sampleImplicitField(circleExpr, {}, bounds, 80);
  assert.equal(circle.dashed, false);
  assert.equal(circle.fill.length, 0);
  assert.ok(circle.segments.length >= 4 * 80, 'expected dense circle contour');

  let q1 = false;
  let q2 = false;
  let q3 = false;
  let q4 = false;
  for (let i = 0; i < circle.segments.length; i += 2) {
    const x = circle.segments[i];
    const y = circle.segments[i + 1];
    const r = Math.hypot(x, y);
    assert.ok(Math.abs(r - 2) < 0.02, `expected radius ~2, got ${r} at (${x}, ${y})`);
    if (x > 0 && y > 0) q1 = true;
    if (x < 0 && y > 0) q2 = true;
    if (x < 0 && y < 0) q3 = true;
    if (x > 0 && y < 0) q4 = true;
  }
  assert.ok(q1 && q2 && q3 && q4, 'circle contour must span all four quadrants');

  // Lemniscate (x^2 + y^2)^2 = x^2 - y^2
  const lemnExpr = mathjsEvaluator.compile('(x^2 + y^2)^2 = x^2 - y^2');
  const lemn = sampleImplicitField(lemnExpr, {}, { minX: -1.5, maxX: 1.5, minY: -1.5, maxY: 1.5 }, 72);
  assert.equal(lemn.fill.length, 0);
  assert.ok(lemn.segments.length > 40, 'lemniscate should produce contour segments');
  for (let i = 0; i < lemn.segments.length; i += 2) {
    const x = lemn.segments[i];
    const y = lemn.segments[i + 1];
    const err = Math.abs((x * x + y * y) ** 2 - (x * x - y * y));
    assert.ok(err < 0.05, `lemniscate point residual too large: ${err}`);
  }

  // Elliptic curve y^2 = x^3 - x
  const ellipticExpr = mathjsEvaluator.compile('y^2 = x^3 - x');
  const elliptic = sampleImplicitField(ellipticExpr, {}, { minX: -2, maxX: 2.5, minY: -2.5, maxY: 2.5 }, 72);
  assert.equal(elliptic.fill.length, 0);
  assert.ok(elliptic.segments.length > 40, 'elliptic curve should produce contour segments');
});

test('sampleImplicitContours disambiguates saddle cells using centerAt instead of corner average', () => {
  // Single cell [0, 1] x [0, 1] with mask 5: v00=+2, v10=-1, v11=+2, v01=-1
  // Corner average is (+2 - 1 + 2 - 1) / 4 = +0.5 (positive!), so corner average connects BL & TR.
  const field = new Float64Array([2, -1, -1, 2]);
  const bounds = { minX: 0, maxX: 1, minY: 0, maxY: 1 };

  // When centerAt returns +0.2 (same sign as v00), connects bottom-right and top-left
  const segPos = sampleImplicitContours(field, 1, 1, bounds, () => 0.2);
  assert.equal(segPos.length, 8);
  // Segment 1: bottom (y=0) to right (x=1)
  assert.equal(segPos[1], 0);
  assert.equal(segPos[2], 1);
  // Segment 2: top (y=1) to left (x=0)
  assert.equal(segPos[5], 1);
  assert.equal(segPos[6], 0);

  // When centerAt returns -0.2 (OPPOSITE of corner average +0.5!), connects bottom-left and right-top
  const segNeg = sampleImplicitContours(field, 1, 1, bounds, () => -0.2);
  assert.equal(segNeg.length, 8);
  // Segment 1: bottom (y=0) to left (x=0)
  assert.equal(segNeg[1], 0);
  assert.equal(segNeg[2], 0);
  // Segment 2: right (x=1) to top (y=1)
  assert.equal(segNeg[4], 1);
  assert.equal(segNeg[7], 1);
});

test('sampleImplicitContours and sampleImplicitField skip NaN/Infinity cells cleanly', () => {
  const fieldWithNan = new Float64Array([
    NaN, -1, 1,
    -1, -1, 1,
    -1, -1, 1,
  ]);
  const segs = sampleImplicitContours(fieldWithNan, 2, 2, { minX: 0, maxX: 2, minY: 0, maxY: 2 });
  assert.ok(segs.length > 0);
  for (let i = 0; i < segs.length; i++) {
    assert.ok(Number.isFinite(segs[i]), 'contour segments must not contain NaN/Infinity');
  }

  // Inequality with sqrt(x) over [-2, 2]: negative-x cells have NaN and must be skipped cleanly
  const expr = mathjsEvaluator.compile('y < sqrt(x)');
  const res = sampleImplicitField(expr, {}, { minX: -2, maxX: 2, minY: -2, maxY: 2 }, 40);
  assert.equal(res.dashed, true);
  assert.ok(res.segments.length > 0);
  assert.ok(res.fill.length > 0);
  for (let i = 0; i < res.segments.length; i += 2) {
    assert.ok(Number.isFinite(res.segments[i]) && Number.isFinite(res.segments[i + 1]));
    assert.ok(res.segments[i] >= -1e-9, `expected x >= 0, got ${res.segments[i]}`);
  }
  for (let i = 0; i < res.fill.length; i += 2) {
    assert.ok(Number.isFinite(res.fill[i]) && Number.isFinite(res.fill[i + 1]));
    assert.ok(res.fill[i] >= -1e-9, `expected fill x >= 0, got ${res.fill[i]}`);
  }
});

test('sampleImplicitField fills on the correct side and sets dashed flag for strict inequalities', () => {
  const bounds = { minX: -3, maxX: 3, minY: -3, maxY: 3 };

  const triangleAreaSum = (fill: Float64Array): number => {
    let area = 0;
    for (let i = 0; i < fill.length; i += 6) {
      const ax = fill[i];
      const ay = fill[i + 1];
      const bx = fill[i + 2];
      const by = fill[i + 3];
      const cx = fill[i + 4];
      const cy = fill[i + 5];
      area += 0.5 * Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay));
    }
    return area;
  };

  // Disc x^2 + y^2 <= r^2 (r = 2): solid boundary, area ~ pi * 4, all centroids inside disc
  const discExpr = mathjsEvaluator.compile('x^2 + y^2 <= r^2');
  const disc = sampleImplicitField(discExpr, { r: 2 }, bounds, 72);
  assert.equal(disc.dashed, false);
  assert.equal(disc.fill.length % 6, 0);
  const discArea = triangleAreaSum(disc.fill);
  const expectedArea = Math.PI * 4;
  assert.ok(
    Math.abs(discArea - expectedArea) / expectedArea < 0.02,
    `expected disc area ~${expectedArea.toFixed(3)}, got ${discArea.toFixed(3)}`
  );
  for (let i = 0; i < disc.fill.length; i += 6) {
    const cx = (disc.fill[i] + disc.fill[i + 2] + disc.fill[i + 4]) / 3;
    const cy = (disc.fill[i + 1] + disc.fill[i + 3] + disc.fill[i + 5]) / 3;
    assert.ok(cx * cx + cy * cy <= 4.08, `disc fill centroid outside disc: (${cx}, ${cy})`);
  }

  // y < sin(x): dashed boundary, all centroids have y <= sin(x)
  const belowSinExpr = mathjsEvaluator.compile('y < sin(x)');
  const belowSin = sampleImplicitField(belowSinExpr, {}, bounds, 60);
  assert.equal(belowSin.dashed, true);
  assert.ok(belowSin.fill.length > 0);
  for (let i = 0; i < belowSin.fill.length; i += 6) {
    const cx = (belowSin.fill[i] + belowSin.fill[i + 2] + belowSin.fill[i + 4]) / 3;
    const cy = (belowSin.fill[i + 1] + belowSin.fill[i + 3] + belowSin.fill[i + 5]) / 3;
    assert.ok(cy <= Math.sin(cx) + 0.08, `y < sin(x) fill centroid above curve: (${cx}, ${cy})`);
  }

  // y > x^2 - 1: dashed boundary, all centroids have y >= x^2 - 1
  const aboveParaExpr = mathjsEvaluator.compile('y > x^2 - 1');
  const abovePara = sampleImplicitField(aboveParaExpr, {}, bounds, 60);
  assert.equal(abovePara.dashed, true);
  assert.ok(abovePara.fill.length > 0);
  for (let i = 0; i < abovePara.fill.length; i += 6) {
    const cx = (abovePara.fill[i] + abovePara.fill[i + 2] + abovePara.fill[i + 4]) / 3;
    const cy = (abovePara.fill[i + 1] + abovePara.fill[i + 3] + abovePara.fill[i + 5]) / 3;
    assert.ok(cy >= cx * cx - 1 - 0.12, `y > x^2 - 1 fill centroid below curve: (${cx}, ${cy})`);
  }
});

test('Phase 3A: community-standard aliases, euler constant, and tiny helpers evaluate accurately', () => {
  const approx = (actual: number, expected: number, tol = 1e-9, label = '') => {
    assert.ok(
      Math.abs(actual - expected) <= tol,
      `${label ? label + ': ' : ''}expected ${expected}, got ${actual}`
    );
  };

  // euler constant is reserved and creates no slider
  const eulerExpr = mathjsEvaluator.compile('y = x + euler');
  assert.equal(eulerExpr.error, null);
  assert.deepEqual(eulerExpr.symbols, []);
  approx(eulerExpr.evaluate({ x: 1 }), 1 + EULER_MASCHERONI, 1e-12, 'euler');

  // Aliases
  approx(mathjsEvaluator.compile('ln(x)').evaluate({ x: Math.E }), 1, 1e-12, 'ln');
  assert.ok(Number.isNaN(mathjsEvaluator.compile('ln(x)').evaluate({ x: -1 })));
  approx(mathjsEvaluator.compile('arcsin(x)').evaluate({ x: 0.5 }), Math.PI / 6, 1e-12, 'arcsin');
  approx(mathjsEvaluator.compile('arccos(x)').evaluate({ x: 0.5 }), Math.PI / 3, 1e-12, 'arccos');
  approx(mathjsEvaluator.compile('arctan(x)').evaluate({ x: 1 }), Math.PI / 4, 1e-12, 'arctan');
  approx(
    mathjsEvaluator.compile('arctan2(1, x)').evaluate({ x: -1 }),
    (3 * Math.PI) / 4,
    1e-12,
    'arctan2'
  );
  approx(mathjsEvaluator.compile('Gamma(x)').evaluate({ x: 5 }), 24, 1e-9, 'Gamma(5)');
  approx(
    mathjsEvaluator.compile('Gamma(x)').evaluate({ x: 0.5 }),
    Math.sqrt(Math.PI),
    1e-9,
    'Gamma(0.5)'
  );
  assert.ok(Number.isNaN(mathjsEvaluator.compile('Gamma(x)').evaluate({ x: -1 })));

  assert.equal(mathjsEvaluator.compile('sgn(x)').evaluate({ x: -4 }), -1);
  assert.equal(mathjsEvaluator.compile('sgn(x)').evaluate({ x: 0 }), 0);
  assert.equal(mathjsEvaluator.compile('sgn(x)').evaluate({ x: 7 }), 1);

  approx(mathjsEvaluator.compile('exp2(x)').evaluate({ x: 3 }), 8, 1e-12, 'exp2');
  approx(mathjsEvaluator.compile('fact(x)').evaluate({ x: 5 }), 120, 1e-9, 'fact');
  approx(mathjsEvaluator.compile('ifact(x)').evaluate({ x: 5 }), 120, 1e-9, 'ifact');
  approx(
    mathjsEvaluator.compile('fact(x)').evaluate({ x: 0.5 }),
    Math.sqrt(Math.PI) / 2,
    1e-9,
    'fact(0.5)'
  );
  assert.ok(Number.isNaN(mathjsEvaluator.compile('fact(x)').evaluate({ x: -1 })));
  assert.ok(Number.isNaN(mathjsEvaluator.compile('ifact(x)').evaluate({ x: -3 })));

  assert.equal(mathjsEvaluator.compile('choose(x, 2)').evaluate({ x: 5 }), 10);
  assert.equal(mathjsEvaluator.compile('choose(x, 7)').evaluate({ x: 5 }), 0);
  approx(
    mathjsEvaluator.compile('choose(x, 2)').evaluate({ x: 4.5 }),
    (4.5 * 3.5) / 2,
    1e-9,
    'choose real'
  );

  approx(
    mathjsEvaluator.compile('N(x)').evaluate({ x: 0 }),
    1 / Math.sqrt(2 * Math.PI),
    1e-12,
    'N(0)'
  );
  approx(
    mathjsEvaluator.compile('gausspdf(x)').evaluate({ x: 1 }),
    Math.exp(-0.5) / Math.sqrt(2 * Math.PI),
    1e-12,
    'gausspdf(1)'
  );
  approx(mathjsEvaluator.compile('B(x, 3)').evaluate({ x: 2 }), 1 / 12, 1e-9, 'B(2,3)');
  approx(mathjsEvaluator.compile('lg(x)').evaluate({ x: 1000 }), 3, 1e-12, 'lg(1000)');

  // Tiny helpers: beta, erfc, sigmoid, softplus, fafact, rifact, numeric logic
  approx(mathjsEvaluator.compile('beta(x, 3)').evaluate({ x: 2 }), 1 / 12, 1e-9, 'beta(2,3)');
  approx(mathjsEvaluator.compile('beta(x, 2)').evaluate({ x: -0.5 }), -4, 1e-9, 'beta(-0.5,2)');
  assert.ok(Number.isNaN(mathjsEvaluator.compile('beta(x, 2)').evaluate({ x: -1 })));
  assert.ok(Number.isFinite(mathjsEvaluator.compile('beta(x, x)').evaluate({ x: 100 })));

  approx(mathjsEvaluator.compile('erfc(x)').evaluate({ x: 0 }), 1, 1e-12, 'erfc(0)');
  approx(mathjsEvaluator.compile('erfc(x)').evaluate({ x: 1 }), 0.15729920705028513, 1e-6, 'erfc(1)');

  approx(mathjsEvaluator.compile('sigmoid(x)').evaluate({ x: 0 }), 0.5, 1e-12, 'sigmoid(0)');
  assert.equal(mathjsEvaluator.compile('sigmoid(x)').evaluate({ x: -1000 }), 0);
  assert.equal(mathjsEvaluator.compile('sigmoid(x)').evaluate({ x: 1000 }), 1);

  approx(mathjsEvaluator.compile('softplus(x)').evaluate({ x: 0 }), Math.LN2, 1e-12, 'softplus(0)');
  assert.equal(mathjsEvaluator.compile('softplus(x)').evaluate({ x: 20 }), 20);
  assert.equal(mathjsEvaluator.compile('softplus(x)').evaluate({ x: 1000 }), 1000);

  approx(mathjsEvaluator.compile('fafact(x, 3)').evaluate({ x: 5 }), 60, 1e-9, 'fafact(5,3)');
  approx(mathjsEvaluator.compile('fafact(x, 2)').evaluate({ x: 4.5 }), 4.5 * 3.5, 1e-9, 'fafact real');
  approx(mathjsEvaluator.compile('rifact(x, 3)').evaluate({ x: 3 }), 60, 1e-9, 'rifact(3,3)');
  approx(mathjsEvaluator.compile('rifact(x, 2)').evaluate({ x: 0.5 }), 0.75, 1e-9, 'rifact real');

  // Numeric logic & plotting y = and(x > 0, x < 1)
  assert.equal(mathjsEvaluator.compile('and(x, 2)').evaluate({ x: 3 }), 1);
  assert.equal(mathjsEvaluator.compile('and(x, 0)').evaluate({ x: 3 }), 0);
  assert.equal(mathjsEvaluator.compile('or(x, 0)').evaluate({ x: -2 }), 1);
  assert.equal(mathjsEvaluator.compile('or(x, 0)').evaluate({ x: 0 }), 0);
  assert.equal(mathjsEvaluator.compile('xor(x, 1)').evaluate({ x: 2 }), 0);
  assert.equal(mathjsEvaluator.compile('xor(x, 0)').evaluate({ x: 2 }), 1);
  assert.equal(mathjsEvaluator.compile('not(x)').evaluate({ x: 0 }), 1);
  assert.equal(mathjsEvaluator.compile('not(x)').evaluate({ x: 5 }), 0);

  const boxcar = mathjsEvaluator.compile('y = and(x > 0, x < 1)');
  assert.equal(boxcar.error, null);
  assert.equal(boxcar.kind, 'explicit-y');
  assert.equal(boxcar.evaluate({ x: -0.5 }), 0);
  assert.equal(boxcar.evaluate({ x: 0.5 }), 1);
  assert.equal(boxcar.evaluate({ x: 1.5 }), 0);
});

test('Phase 3A: shader-style functions match GLSL/razorgrid results and report arity errors', () => {
  const approx = (actual: number, expected: number, tol = 1e-9, label = '') => {
    assert.ok(
      Math.abs(actual - expected) <= tol,
      `${label ? label + ': ' : ''}expected ${expected}, got ${actual}`
    );
  };

  assert.equal(mathjsEvaluator.compile('clamp(x, 0, 2)').evaluate({ x: 5 }), 2);
  assert.equal(mathjsEvaluator.compile('clamp(x, 0, 2)').evaluate({ x: -3 }), 0);
  // Does not swap lo/hi silently: min(max(1, 5), 2) = 2
  assert.equal(mathjsEvaluator.compile('clamp(x, 5, 2)').evaluate({ x: 1 }), 2);

  assert.equal(mathjsEvaluator.compile('saturate(x)').evaluate({ x: -1 }), 0);
  approx(mathjsEvaluator.compile('saturate(x)').evaluate({ x: 0.4 }), 0.4);
  assert.equal(mathjsEvaluator.compile('saturate(x)').evaluate({ x: 2 }), 1);

  approx(mathjsEvaluator.compile('lerp(2, 10, x)').evaluate({ x: 0.25 }), 4);
  approx(mathjsEvaluator.compile('mix(2, 10, x)').evaluate({ x: 1.5 }), 14);

  assert.equal(mathjsEvaluator.compile('step(0.5, x)').evaluate({ x: 0.49 }), 0);
  assert.equal(mathjsEvaluator.compile('step(0.5, x)').evaluate({ x: 0.5 }), 1);
  assert.equal(mathjsEvaluator.compile('step(0.5, x)').evaluate({ x: 0.8 }), 1);

  assert.equal(mathjsEvaluator.compile('smoothstep(0, 1, x)').evaluate({ x: -0.5 }), 0);
  approx(mathjsEvaluator.compile('smoothstep(0, 1, x)').evaluate({ x: 0.5 }), 0.5);
  assert.equal(mathjsEvaluator.compile('smoothstep(0, 1, x)').evaluate({ x: 1.5 }), 1);
  assert.equal(mathjsEvaluator.compile('smoothstep(1, 1, x)').evaluate({ x: 0.5 }), 0);
  assert.equal(mathjsEvaluator.compile('smoothstep(1, 1, x)').evaluate({ x: 1.5 }), 1);

  approx(mathjsEvaluator.compile('fract(x)').evaluate({ x: 1.25 }), 0.25);
  approx(mathjsEvaluator.compile('frac(x)').evaluate({ x: -0.25 }), 0.75);
  assert.equal(mathjsEvaluator.compile('mod(x, 3)').evaluate({ x: -1 }), 2);
  assert.equal(mathjsEvaluator.compile('mod(x, -3)').evaluate({ x: 1 }), -2);

  approx(mathjsEvaluator.compile('inverseLerp(2, 6, x)').evaluate({ x: 3 }), 0.25);
  assert.equal(mathjsEvaluator.compile('inverseLerp(2, 2, x)').evaluate({ x: 5 }), 0);
  approx(mathjsEvaluator.compile('remap(x, 0, 10, -1, 1)').evaluate({ x: 5 }), 0);

  approx(mathjsEvaluator.compile('pingpong(x)').evaluate({ x: 0.5 }), 0.5);
  approx(mathjsEvaluator.compile('pingpong(x)').evaluate({ x: 1.5 }), 0.5);
  approx(mathjsEvaluator.compile('pingpong(x, 2)').evaluate({ x: 2.5 }), 1.5);
  assert.equal(mathjsEvaluator.compile('pingpong(x, 0)').evaluate({ x: 1 }), 0);

  assert.equal(mathjsEvaluator.compile('quant(x)').evaluate({ x: -0.5 }), 0);
  assert.equal(mathjsEvaluator.compile('quant(x)').evaluate({ x: 1.5 }), 1);
  const qMid = mathjsEvaluator.compile('quant(x, 4)').evaluate({ x: 0.6 });
  assert.ok(qMid >= 0 && qMid <= 1);

  const hashExpr = mathjsEvaluator.compile('hash(x)');
  const h1 = hashExpr.evaluate({ x: 1.25 });
  assert.equal(h1, hashExpr.evaluate({ x: 1.25 }), 'hash must be deterministic');
  assert.ok(h1 >= 0 && h1 < 1, `hash must be in [0, 1), got ${h1}`);
  assert.notEqual(h1, hashExpr.evaluate({ x: 2.25 }));

  const hash2Expr = mathjsEvaluator.compile('hash2(x, 3.5)');
  const h2 = hash2Expr.evaluate({ x: 1.25 });
  assert.equal(h2, hash2Expr.evaluate({ x: 1.25 }), 'hash2 must be deterministic');
  assert.ok(h2 >= 0 && h2 < 1, `hash2 must be in [0, 1), got ${h2}`);
  assert.notEqual(h2, hash2Expr.evaluate({ x: 2.25 }));

  approx(mathjsEvaluator.compile('radians(x)').evaluate({ x: 180 }), Math.PI, 1e-12);
  approx(mathjsEvaluator.compile('degrees(x)').evaluate({ x: Math.PI }), 180, 1e-12);

  assert.equal(mathjsEvaluator.compile('mandel(x, 0)').evaluate({ x: 0 }), 1);
  assert.equal(mathjsEvaluator.compile('mandel(x, 0)').evaluate({ x: 3 }), 1 / 12);
  const mHigh = mathjsEvaluator.compile('mandel(x, 0, 500)').evaluate({ x: 0 });
  assert.equal(mHigh, 1);

  assert.equal(mathjsEvaluator.compile('julia(x, 0)').evaluate({ x: 3 }), 0);
  const jCenter = mathjsEvaluator.compile('julia(x, 0)').evaluate({ x: 0 });
  assert.ok(jCenter > 0 && jCenter <= 1, `expected julia(0, 0) in (0, 1], got ${jCenter}`);

  // Argument-count errors surface on the row rather than silently returning NaN
  const badClamp = mathjsEvaluator.compile('y = clamp(x, 0)');
  assert.equal(badClamp.kind, null);
  assert.ok(
    badClamp.error !== null && badClamp.error.includes('clamp expects 3 arguments'),
    `expected arity error for clamp, got "${badClamp.error}"`
  );

  const badLerp = mathjsEvaluator.compile('y = lerp(x, 1)');
  assert.equal(badLerp.kind, null);
  assert.ok(
    badLerp.error !== null && badLerp.error.includes('lerp expects 3 arguments'),
    `expected arity error for lerp, got "${badLerp.error}"`
  );
});

test('Phase 3A: global mathjs is unchanged and digamma/trigamma/polygamma remain unimplemented with TODO comment', () => {
  // Global mathjs still returns boolean from and(...) and does not have private clamp(...)
  assert.strictEqual(globalEvaluate('and(1, 2)'), true);
  assert.throws(() => globalEvaluate('clamp(1, 0, 2)'));

  // digamma, trigamma, polygamma are not implemented in Phase 3
  for (const name of ['digamma(x)', 'trigamma(x)', 'polygamma(1, x)']) {
    const res = mathjsEvaluator.compile(`y = ${name}`);
    assert.equal(res.kind, null);
    assert.ok(res.error !== null && res.error.toLowerCase().includes('undefined function'));
  }

  // functions.ts contains the future-idea comment
  const fnPath = path.resolve(process.cwd(), 'src/utils/mathGraphCore/functions.ts');
  const fnSrc = fs.readFileSync(fnPath, 'utf8');
  assert.ok(fnSrc.includes('digamma') && fnSrc.includes('trigamma') && fnSrc.includes('polygamma'));
});

test('Phase 3B: piecewise ternaries and Nivalis brace sugar plot cleanly while chained relations still error', () => {
  // Bare ternary x < 0 ? -x : x^2
  const absOrSq = mathjsEvaluator.compile('x < 0 ? -x : x^2');
  assert.equal(absOrSq.error, null);
  assert.equal(absOrSq.kind, 'explicit-y');
  assert.equal(absOrSq.evaluate({ x: -3 }), 3);
  assert.equal(absOrSq.evaluate({ x: 0 }), 0);
  assert.equal(absOrSq.evaluate({ x: 2 }), 4);

  // Nested ternary y = x > 1 ? 1 : x < -1 ? -1 : x
  const clamped = mathjsEvaluator.compile('y = x > 1 ? 1 : x < -1 ? -1 : x');
  assert.equal(clamped.error, null);
  assert.equal(clamped.kind, 'explicit-y');
  assert.equal(clamped.evaluate({ x: -2.5 }), -1);
  assert.equal(clamped.evaluate({ x: 0.25 }), 0.25);
  assert.equal(clamped.evaluate({ x: 4 }), 1);

  // Nivalis piecewise sugar with else branch
  const braceElse = mathjsEvaluator.compile('{x < 0: -x, x^2}');
  assert.equal(braceElse.error, null);
  assert.equal(braceElse.kind, 'explicit-y');
  assert.equal(braceElse.evaluate({ x: -4 }), 4);
  assert.equal(braceElse.evaluate({ x: 3 }), 9);

  // Nivalis elif chain without else returns NaN outside branches and breaks strips
  const braceElif = mathjsEvaluator.compile('{x < -1: -1, x > 1: 1}');
  assert.equal(braceElif.error, null);
  assert.equal(braceElif.kind, 'explicit-y');
  assert.equal(braceElif.evaluate({ x: -2 }), -1);
  assert.ok(Number.isNaN(braceElif.evaluate({ x: 0 })), 'unmatched piecewise branch must yield NaN');
  assert.equal(braceElif.evaluate({ x: 2 }), 1);
  const strips = sampleExplicitCurve(braceElif, {}, { minX: -3, maxX: 3, minY: -2, maxY: 2 }, 121);
  assert.equal(strips.strips.length, 2, 'NaN gap between -1 and 1 must split curve into 2 strips');

  // Nivalis covering chain {x < 0: x, x >= 0: x^2}
  const braceCover = mathjsEvaluator.compile('{x < 0: x, x >= 0: x^2}');
  assert.equal(braceCover.error, null);
  assert.equal(braceCover.evaluate({ x: -2 }), -2);
  assert.equal(braceCover.evaluate({ x: 0 }), 0);
  assert.equal(braceCover.evaluate({ x: 3 }), 9);

  // Real chained relations outside ?: and {} still fail
  const chained = mathjsEvaluator.compile('x^2 < y < x + 1');
  assert.equal(chained.kind, null);
  assert.equal(chained.error, 'Chained or mixed relations are not supported');
});

test('Phase 3B: user-defined functions and named constants resolve across rows in any order', () => {
  // Caller placed BEFORE definitions; includes 1-arg function, 2-arg function, and named constant
  const compiled = compileGraphList([
    { id: 'call', source: 'y = f(x - a) + k' },
    { id: 'implicitCall', source: 'g(x, y) - 0.5 = 0' },
    { id: 'defF', source: 'f(x) = x^2 + b' },
    { id: 'defG', source: 'g(x, y) = sin(x) + cos(y)' },
    { id: 'defA', source: 'a = 3' },
  ]);

  const defF = compiled.get('defF')!;
  assert.equal(defF.error, null);
  assert.equal(defF.kind, 'definition');
  assert.deepEqual(defF.symbols, ['b']);

  const defG = compiled.get('defG')!;
  assert.equal(defG.error, null);
  assert.equal(defG.kind, 'definition');
  assert.deepEqual(defG.symbols, []);

  const defA = compiled.get('defA')!;
  assert.equal(defA.error, null);
  assert.equal(defA.kind, 'definition');
  assert.deepEqual(defA.symbols, []);

  // y = f(x - a) + k expands free symbols to ['b', 'k'] (excluding defined a and param x)
  const call = compiled.get('call')!;
  assert.equal(call.error, null);
  assert.equal(call.kind, 'explicit-y');
  assert.deepEqual(call.symbols, ['b', 'k']);
  // Even if an external slider value for 'a' is passed in vars, named constant a = 3 wins
  assert.equal(call.evaluate({ x: 5, a: 99, b: 1, k: 2 }), (5 - 3) ** 2 + 1 + 2);

  // 2-arg function usable inside implicit rows
  const imp = compiled.get('implicitCall')!;
  assert.equal(imp.error, null);
  assert.equal(imp.kind, 'implicit');
  assert.ok(Math.abs(imp.evaluate({ x: 0, y: 0 }) - (0 + 1 - 0.5)) < 1e-12);
});

test('Phase 3B: definition errors cover cycles, reserved names, duplicates, wrong arity, and broken bodies', () => {
  // Cycles: mutual (a <-> b) and self (f -> f), plus downstream caller
  const cycleMap = compileGraphList([
    { id: 'a', source: 'a = b + 1' },
    { id: 'b', source: 'b = a' },
    { id: 'self', source: 'f(x) = f(x)' },
    { id: 'useA', source: 'y = a * x' },
  ]);
  assert.equal(cycleMap.get('a')!.error, 'Circular definition: a → b → a');
  assert.equal(cycleMap.get('b')!.error, 'Circular definition: b → a → b');
  assert.equal(cycleMap.get('self')!.error, 'Circular definition: f → f');
  assert.equal(cycleMap.get('useA')!.kind, null);
  assert.equal(cycleMap.get('useA')!.error, "'a' is not available");

  // Reserved names and built-ins
  const reservedMap = compileGraphList([
    { id: 'rx', source: 'x = 2' },
    { id: 'rpi', source: 'pi = 3' },
    { id: 'reuler', source: 'euler = 1' },
    { id: 'rsin', source: 'sin(x) = x' },
  ]);
  assert.equal(reservedMap.get('rx')!.error, "'x' is reserved");
  assert.equal(reservedMap.get('rpi')!.error, "'pi' is reserved");
  assert.equal(reservedMap.get('reuler')!.error, "'euler' is reserved");
  assert.equal(reservedMap.get('rsin')!.error, "'sin' is reserved");

  // Duplicate definitions: first succeeds, second reports error
  const dupMap = compileGraphList([
    { id: 'f1', source: 'f(x) = x^2' },
    { id: 'f2', source: 'f(x) = x^3' },
  ]);
  assert.equal(dupMap.get('f1')!.error, null);
  assert.equal(dupMap.get('f1')!.kind, 'definition');
  assert.equal(dupMap.get('f2')!.error, "'f' is defined more than once");

  // Wrong number of arguments
  const arityMap = compileGraphList([
    { id: 'f', source: 'f(x) = x^2' },
    { id: 'bad', source: 'y = f(1, 2)' },
  ]);
  assert.equal(arityMap.get('f')!.error, null);
  assert.equal(arityMap.get('bad')!.kind, null);
  assert.equal(arityMap.get('bad')!.error, 'f expects 1 argument');

  // Errored definition body propagates "'f' is not available" to callers
  const brokenMap = compileGraphList([
    { id: 'f', source: 'f(x) = bogusFn(x)' },
    { id: 'useF', source: 'y = f(x)' },
  ]);
  assert.ok(brokenMap.get('f')!.error !== null);
  assert.equal(brokenMap.get('useF')!.kind, null);
  assert.equal(brokenMap.get('useF')!.error, "'f' is not available");
});

test('predefined graph expression presets compile cleanly with valid default parameters', () => {
  assert.ok(GRAPH_EXPRESSION_PRESETS.length >= 3);
  const seenIds = new Set<string>();

  for (const preset of GRAPH_EXPRESSION_PRESETS) {
    assert.ok(preset.id.length > 0);
    assert.ok(!seenIds.has(preset.id), `duplicate preset id "${preset.id}"`);
    seenIds.add(preset.id);
    assert.equal(findGraphExpressionPreset(preset.id), preset);
    assert.ok(preset.expressions.length > 0);

    const compiled = compileGraphList(
      preset.expressions.map((source, idx) => {
        const ops = preset.leadingOpsByRow?.[idx];
        return {
          id: `${preset.id}-${idx}`,
          source,
          tMin: preset.tMinByRow?.[idx],
          tMax: preset.tMaxByRow?.[idx],
          leadingOps: ops ? [...ops] : undefined,
        };
      }),
      { pleccativeView: preset.pleccativeView === true }
    );

    const allSymbols = new Set<string>();
    for (const [rowId, expr] of compiled.entries()) {
      assert.equal(
        expr.error,
        null,
        `preset "${preset.id}" row "${rowId}" failed to compile: ${expr.error}`
      );
      assert.ok(expr.kind !== null, `preset "${preset.id}" row "${rowId}" has null kind`);
      for (const s of expr.symbols) allSymbols.add(s);
    }

    if (preset.defaultParams) {
      for (const param of Object.keys(preset.defaultParams)) {
        assert.ok(
          allSymbols.has(param),
          `preset "${preset.id}" defines defaultParam "${param}" not present in compiled symbols`
        );
      }
    }

    if (preset.previewBounds) {
      const { xMin, xMax, yMin, yMax } = preset.previewBounds;
      assert.ok(xMax > xMin && yMax > yMin, `preset "${preset.id}" has invalid previewBounds`);
    }
  }

  assert.equal(findGraphExpressionPreset('does-not-exist'), undefined);

  // Category grouping returns non-empty categories by default and all categories when requested
  const populatedGroups = groupGraphPresetsByCategory();
  assert.ok(populatedGroups.length >= 3);
  const groupedCount = populatedGroups.reduce((n, g) => n + g.presets.length, 0);
  assert.equal(groupedCount, GRAPH_EXPRESSION_PRESETS.length);
  assert.equal(
    groupGraphPresetsByCategory(GRAPH_EXPRESSION_PRESETS, true).length,
    GRAPH_PRESET_CATEGORIES.length
  );

  // Spot-check the featured initial presets
  const capsules = findGraphExpressionPreset('sawtooth-capsules')!;
  const capsulesCompiled = compileGraphList([{ id: 'c', source: capsules.expressions[0] }]);
  assert.equal(capsulesCompiled.get('c')!.kind, 'implicit');
  assert.deepEqual(capsulesCompiled.get('c')!.symbols, ['a']);

  const filled = findGraphExpressionPreset('sawtooth-capsules-filled')!;
  const filledCompiled = compileGraphList([{ id: 'f', source: filled.expressions[0] }]);
  assert.equal(filledCompiled.get('f')!.kind, 'inequality');
  assert.equal(filledCompiled.get('f')!.op, '>');
  assert.deepEqual(filledCompiled.get('f')!.symbols, ['a']);

  const fan = findGraphExpressionPreset('radiating-sawtooth-fan')!;
  const fanCompiled = compileGraphList([{ id: 'r', source: fan.expressions[0] }]);
  assert.equal(fanCompiled.get('r')!.kind, 'implicit');
  assert.deepEqual(fanCompiled.get('r')!.symbols, ['a']);
});

test('Phase 3C: parametric tuples compile, evaluate, sample circles & Lissajous, and bind t/theta', () => {
  const circle = mathjsEvaluator.compile('(cos(t), sin(t))');
  assert.equal(circle.error, null);
  assert.equal(circle.kind, 'parametric');
  assert.deepEqual(circle.symbols, []);
  assert.ok(isCompiledParametric(circle));

  const [t0, t1] = circle.evaluateRange({});
  assert.ok(Math.abs(t0 - 0) < 1e-12);
  assert.ok(Math.abs(t1 - 2 * Math.PI) < 1e-12);

  const sampled = sampleParametricCurve(
    circle,
    {},
    t0,
    t1,
    { minX: -2, maxX: 2, minY: -2, maxY: 2 },
    256
  );
  assert.equal(sampled.strips.length, 1);
  const strip = sampled.strips[0];
  assert.equal(strip.length, 256 * 2);
  for (let i = 0; i < strip.length; i += 2) {
    const r = Math.hypot(strip[i], strip[i + 1]);
    assert.ok(Math.abs(r - 1) < 1e-9, `expected unit circle radius 1, got ${r}`);
  }

  // Nivalis Lissajous example
  const lissajous = mathjsEvaluator.compile('(4sin(4t), 3sin(3t))');
  assert.equal(lissajous.error, null);
  assert.equal(lissajous.kind, 'parametric');
  assert.deepEqual(lissajous.symbols, []);
  assert.ok(isCompiledParametric(lissajous));
  const [lx, ly] = lissajous.evaluatePoint(Math.PI / 8, {});
  assert.ok(Math.abs(lx - 4) < 1e-9);
  assert.ok(Math.abs(ly - 3 * Math.sin((3 * Math.PI) / 8)) < 1e-9);

  // theta is bound and free parameters become sliders
  const ellipse = mathjsEvaluator.compile('(a * cos(theta), b * sin(theta))');
  assert.equal(ellipse.error, null);
  assert.equal(ellipse.kind, 'parametric');
  assert.deepEqual(ellipse.symbols, ['a', 'b']);
  assert.ok(isCompiledParametric(ellipse));
  const [ex, ey] = ellipse.evaluatePoint(Math.PI / 2, { a: 3, b: 5 });
  assert.ok(Math.abs(ex) < 1e-9);
  assert.ok(Math.abs(ey - 5) < 1e-9);

  // Non-tuple parenthesized expression stays explicit-y
  const factored = mathjsEvaluator.compile('(x + 1) * (x - 1)');
  assert.equal(factored.error, null);
  assert.equal(factored.kind, 'explicit-y');
  assert.equal(factored.evaluate({ x: 3 }), 8);

  // Parametric tuples cannot use x or y, and must have exactly 2 components
  const badXY = mathjsEvaluator.compile('(x, sin(t))');
  assert.ok(badXY.error !== null);
  const badTriple = mathjsEvaluator.compile('(cos(t), sin(t), t)');
  assert.ok(badTriple.error !== null);
});

test('Phase 3C: polar curves compile with t and theta, keep r = 2x implicit, and keep t free elsewhere', () => {
  const cardioid = mathjsEvaluator.compile('r = 1 - cos(t)');
  assert.equal(cardioid.error, null);
  assert.equal(cardioid.kind, 'polar');
  assert.deepEqual(cardioid.symbols, []);
  assert.ok(isCompiledParametric(cardioid));

  const [x0, y0] = cardioid.evaluatePoint(0, {});
  assert.ok(Math.abs(x0) < 1e-9 && Math.abs(y0) < 1e-9);
  const [xHalf, yHalf] = cardioid.evaluatePoint(Math.PI / 2, {});
  assert.ok(Math.abs(xHalf) < 1e-9 && Math.abs(yHalf - 1) < 1e-9);
  const [xPi, yPi] = cardioid.evaluatePoint(Math.PI, {});
  assert.ok(Math.abs(xPi - -2) < 1e-9 && Math.abs(yPi) < 1e-9);

  // theta alias
  const cardioidTheta = mathjsEvaluator.compile('r = 1 - cos(theta)');
  assert.equal(cardioidTheta.error, null);
  assert.equal(cardioidTheta.kind, 'polar');
  assert.deepEqual(cardioidTheta.symbols, []);
  assert.ok(isCompiledParametric(cardioidTheta));
  const [tx, ty] = cardioidTheta.evaluatePoint(Math.PI, {});
  assert.ok(Math.abs(tx - -2) < 1e-9 && Math.abs(ty) < 1e-9);

  // Polar with free slider parameter
  const rose = mathjsEvaluator.compile('r = a * sin(3 * t)');
  assert.equal(rose.error, null);
  assert.equal(rose.kind, 'polar');
  assert.deepEqual(rose.symbols, ['a']);

  // Phase 2 fallback preserved when RHS uses x or y
  const implicitLine = mathjsEvaluator.compile('r = 2x');
  assert.equal(implicitLine.error, null);
  assert.equal(implicitLine.kind, 'implicit');
  assert.deepEqual(implicitLine.symbols, ['r']);

  // Constant assignment r = 3 stays a definition row (Phase 3B)
  const constMap = compileGraphList([
    { id: 'rad', source: 'r = 3' },
    { id: 'circ', source: 'x^2 + y^2 = r^2' },
  ]);
  assert.equal(constMap.get('rad')!.kind, 'definition');
  assert.equal(constMap.get('circ')!.kind, 'implicit');
  assert.deepEqual(constMap.get('circ')!.symbols, []);

  // Outside parametric/polar rows, t remains a free slider symbol
  const explicitWithT = mathjsEvaluator.compile('y = sin(t * x)');
  assert.equal(explicitWithT.error, null);
  assert.equal(explicitWithT.kind, 'explicit-y');
  assert.deepEqual(explicitWithT.symbols, ['t']);
});

test('Phase 3C: tMin/tMax expressions, range errors, asymptote breaks, and user definitions', () => {
  // Parameterized tMin / tMax expressions discover slider symbols
  const rangedMap = compileGraphList([
    { id: 'arc', source: '(cos(t), sin(t))', tMin: 'pi/2', tMax: '2*a' },
  ]);
  const arc = rangedMap.get('arc')!;
  assert.equal(arc.error, null);
  assert.equal(arc.kind, 'parametric');
  assert.deepEqual(arc.symbols, ['a']);
  assert.ok(isCompiledParametric(arc));
  const [lo, hi] = arc.evaluateRange({ a: 2 });
  assert.ok(Math.abs(lo - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(hi - 4) < 1e-9);

  // Invalid tMin / tMax syntax and tMax <= tMin report row errors while keeping kind
  const badRanges = compileGraphList([
    { id: 'badSyntax', source: '(cos(t), sin(t))', tMin: '0', tMax: 'pi/' },
    { id: 'reversed', source: '(cos(t), sin(t))', tMin: '2*pi', tMax: '0' },
    { id: 'equal', source: 'r = 1 - cos(t)', tMin: '1', tMax: '1' },
    { id: 'usesT', source: '(cos(t), sin(t))', tMin: 't', tMax: '2*pi' },
  ]);
  assert.equal(badRanges.get('badSyntax')!.kind, 'parametric');
  assert.ok(badRanges.get('badSyntax')!.error !== null);
  assert.equal(badRanges.get('reversed')!.kind, 'parametric');
  assert.equal(badRanges.get('reversed')!.error, 't max must be greater than t min');
  assert.equal(badRanges.get('equal')!.kind, 'polar');
  assert.equal(badRanges.get('equal')!.error, 't max must be greater than t min');
  assert.ok(badRanges.get('usesT')!.error !== null);

  // Discontinuity / asymptote breaking on parametric curves
  const tanCurve = mathjsEvaluator.compile('(t, tan(t))');
  assert.ok(isCompiledParametric(tanCurve));
  const tanSampled = sampleParametricCurve(
    tanCurve,
    {},
    0,
    Math.PI,
    { minX: 0, maxX: 4, minY: -4, maxY: 4 },
    200
  );
  assert.ok(
    tanSampled.strips.length >= 2,
    `expected asymptote split into >= 2 strips, got ${tanSampled.strips.length}`
  );

  // Non-finite samples cleanly split/trim strips
  const sqrtCurve = mathjsEvaluator.compile('(t, sqrt(t))');
  assert.ok(isCompiledParametric(sqrtCurve));
  const sqrtSampled = sampleParametricCurve(
    sqrtCurve,
    {},
    -1,
    1,
    { minX: -2, maxX: 2, minY: -2, maxY: 2 },
    101
  );
  assert.equal(sqrtSampled.strips.length, 1);
  assert.ok(sqrtSampled.strips[0][0] >= 0);

  // User definitions work inside parametric & polar rows; bound t shadows outer constant t
  const defMap = compileGraphList([
    { id: 'fn', source: 'f(u) = cos(u)' },
    { id: 'k', source: 'k = 2' },
    { id: 'outerT', source: 't = 5' },
    { id: 'p', source: '(k * f(t), sin(t))' },
  ]);
  const p = defMap.get('p')!;
  assert.equal(p.error, null);
  assert.equal(p.kind, 'parametric');
  assert.deepEqual(p.symbols, []);
  assert.ok(isCompiledParametric(p));
  const [px, py] = p.evaluatePoint(0, {});
  assert.ok(Math.abs(px - 2) < 1e-9);
  assert.ok(Math.abs(py - 0) < 1e-9);
});

test('Phase 3A review: hash, quant, and mandel match razorgrid field helpers', () => {
  const hash17 = mathjsEvaluator.compile('hash(1.7)').evaluate({});
  assert.ok(Math.abs(hash17 - 0.5081244609318674) < 1e-12, `hash(1.7) got ${hash17}`);
  assert.equal(mathjsEvaluator.compile('hash(0.5)').evaluate({}), 0);
  assert.equal(
    mathjsEvaluator.compile('hash2(1.7, 0)').evaluate({}),
    hash17,
    'hash2(a, 0) must match hash(a)'
  );

  const badHash = mathjsEvaluator.compile('hash(1, 2)');
  assert.equal(badHash.kind, null);
  assert.ok(badHash.error !== null && badHash.error.includes('hash expects 1 argument'));

  assert.equal(mathjsEvaluator.compile('quant(0.5, 2.6)').evaluate({}), 0.5);
  assert.ok(
    Math.abs(mathjsEvaluator.compile('quant(0.5, 0)').evaluate({}) - 1 / 3) < 1e-12,
    'quant(0.5, 0) falls back to 4 levels'
  );
  assert.equal(mathjsEvaluator.compile('quant(-0.5)').evaluate({}), 0);
  assert.equal(mathjsEvaluator.compile('quant(1.5)').evaluate({}), 1);

  assert.equal(mathjsEvaluator.compile('mandel(3, 0)').evaluate({}), 1 / 12);
  assert.equal(mathjsEvaluator.compile('mandel(0, 0)').evaluate({}), 1);
  assert.equal(mathjsEvaluator.compile('julia(3, 0)').evaluate({}), 0);
  const jCenter = mathjsEvaluator.compile('julia(0, 0)').evaluate({});
  assert.ok(jCenter > 0 && jCenter <= 1, `expected julia(0, 0) in (0, 1], got ${jCenter}`);
});

test('Phase 3A review: beta and choose return NaN at denominator gamma poles', () => {
  assert.ok(
    Number.isNaN(mathjsEvaluator.compile('beta(0.5, -0.5)').evaluate({})),
    'beta(0.5, -0.5) must be NaN at the Gamma(0) pole'
  );
  assert.ok(Number.isNaN(mathjsEvaluator.compile('B(0.5, -0.5)').evaluate({})));
  assert.ok(
    Number.isNaN(mathjsEvaluator.compile('choose(0.5, -1)').evaluate({})),
    'choose must be NaN when Gamma(k+1) hits a pole'
  );
  assert.ok(Math.abs(mathjsEvaluator.compile('beta(2, 3)').evaluate({}) - 1 / 12) < 1e-9);
});

test('Phase 3B review: wrong arity in untaken ternary and piecewise branches is a row error', () => {
  const ternaryMap = compileGraphList([
    { id: 'f', source: 'f(x) = x' },
    { id: 'bad', source: 'y = x > 5 ? f(1, 2) : 0' },
  ]);
  assert.equal(ternaryMap.get('f')!.error, null);
  assert.equal(ternaryMap.get('bad')!.kind, null);
  assert.equal(ternaryMap.get('bad')!.error, 'f expects 1 argument');

  const braceMap = compileGraphList([
    { id: 'f', source: 'f(x) = x' },
    { id: 'bad', source: '{x < 0: f(x, 1), 0}' },
  ]);
  assert.equal(braceMap.get('bad')!.kind, null);
  assert.equal(braceMap.get('bad')!.error, 'f expects 1 argument');

  const builtin = mathjsEvaluator.compile('y = x > 5 ? sin(1, 2) : 0');
  assert.equal(builtin.kind, null);
  assert.ok(
    builtin.error !== null && builtin.error.includes('sin expects 1 argument'),
    `expected sin arity error, got "${builtin.error}"`
  );

  const takenStillWorks = mathjsEvaluator.compile('y = x > 5 ? 1 : 0');
  assert.equal(takenStillWorks.error, null);
  assert.equal(takenStillWorks.evaluate({ x: 1 }), 0);
});

test('Phase 3C review: parametric rows reject x/y leaked through definitions', () => {
  const leakMap = compileGraphList([
    { id: 'g', source: 'g(u) = u + x' },
    { id: 'p', source: '(g(t), t)' },
  ]);
  assert.equal(leakMap.get('g')!.error, null);
  assert.equal(leakMap.get('p')!.kind, 'parametric');
  assert.ok(
    leakMap.get('p')!.error !== null &&
      leakMap.get('p')!.error!.toLowerCase().includes('cannot use x or y'),
    `expected parametric x-leak error, got "${leakMap.get('p')!.error}"`
  );

  const nestedMap = compileGraphList([
    { id: 'h', source: 'h(v) = v + y' },
    { id: 'g', source: 'g(u) = h(u)' },
    { id: 'p', source: '(g(t), t)' },
  ]);
  assert.ok(nestedMap.get('p')!.error !== null);

  const okMap = compileGraphList([
    { id: 'g', source: 'g(u) = u + 1' },
    { id: 'p', source: '(g(t), t)' },
  ]);
  assert.equal(okMap.get('p')!.error, null);
  assert.equal(okMap.get('p')!.kind, 'parametric');
});

test('Phase 3C review: polar classification looks through referenced definitions', () => {
  const polarMap = compileGraphList([
    { id: 'k', source: 'k = t' },
    { id: 'r', source: 'r = k' },
  ]);
  assert.equal(polarMap.get('k')!.kind, 'definition');
  assert.equal(polarMap.get('k')!.error, null);
  assert.equal(polarMap.get('r')!.error, null);
  assert.equal(polarMap.get('r')!.kind, 'polar');
  assert.deepEqual(polarMap.get('r')!.symbols, []);
  const polarR = polarMap.get('r')!;
  assert.ok(isCompiledParametric(polarR));
  const [px, py] = polarR.evaluatePoint(Math.PI / 2, {});
  assert.ok(Math.abs(px) < 1e-9);
  assert.ok(Math.abs(py - Math.PI / 2) < 1e-9);

  const nested = compileGraphList([
    { id: 'k', source: 'k = theta' },
    { id: 'm', source: 'm = k' },
    { id: 'r', source: 'r = m' },
  ]);
  assert.equal(nested.get('r')!.kind, 'polar');
  assert.equal(nested.get('r')!.error, null);

  const stillConst = compileGraphList([
    { id: 'rad', source: 'r = 3' },
    { id: 'circ', source: 'x^2 + y^2 = r^2' },
  ]);
  assert.equal(stillConst.get('rad')!.kind, 'definition');
});

test('Phase 3D: tuple rows classify as points, polylines, and envelope families', () => {
  const circle = mathjsEvaluator.compile('(cos(t), sin(t))');
  assert.equal(circle.kind, 'parametric');
  assert.equal(circle.error, null);

  const viaDef = compileGraphList([
    { id: 'k', source: 'k = t' },
    { id: 'p', source: '(k, 1)' },
  ]);
  assert.equal(viaDef.get('p')!.kind, 'parametric');
  assert.equal(viaDef.get('p')!.error, null);

  const point = mathjsEvaluator.compile('(1, 1)');
  assert.equal(point.error, null);
  assert.equal(point.kind, 'point');
  assert.ok(isCompiledPointList(point));
  assert.deepEqual(point.evaluateVertices(0, {}), [[1, 1]]);

  const sliderPoint = mathjsEvaluator.compile('(a, b)');
  assert.equal(sliderPoint.kind, 'point');
  assert.deepEqual(sliderPoint.symbols, ['a', 'b']);
  assert.ok(isCompiledPointList(sliderPoint));
  assert.deepEqual(sliderPoint.evaluateVertices(0, { a: 2, b: -3 }), [[2, -3]]);

  const poly = mathjsEvaluator.compile('(0, 0), (1, 2), (3, 1)');
  assert.equal(poly.error, null);
  assert.equal(poly.kind, 'polyline');
  assert.ok(isCompiledPointList(poly));
  assert.deepEqual(poly.evaluateVertices(0, {}), [
    [0, 0],
    [1, 2],
    [3, 1],
  ]);

  const sliderPoly = mathjsEvaluator.compile('(0, 0), (a, b)');
  assert.equal(sliderPoly.kind, 'polyline');
  assert.deepEqual(sliderPoly.symbols, ['a', 'b']);

  const family = compileGraphList([
    { id: 'f', source: '(t, 0), (0, 1 - t)', tMin: '0', tMax: '1' },
  ]).get('f')!;
  assert.equal(family.error, null);
  assert.equal(family.kind, 'polyline-family');
  assert.ok(isCompiledPointList(family));
  assert.deepEqual(family.evaluateVertices(0, {}), [
    [0, 0],
    [0, 1],
  ]);
  assert.deepEqual(family.evaluateVertices(1, {}), [
    [1, 0],
    [0, 0],
  ]);
  assert.deepEqual(family.symbols, []);

  const familyDef = compileGraphList([
    { id: 'k', source: 'k = t' },
    { id: 'f', source: '(k, 0), (0, 1 - k)', tMin: '0', tMax: '1' },
  ]);
  assert.equal(familyDef.get('f')!.kind, 'polyline-family');

  const leak = mathjsEvaluator.compile('(x, 1)');
  assert.equal(leak.error, 'Point and polyline coordinates cannot use x or y');

  const badPair = splitTupleList('(1, 2, 3)');
  assert.equal(badPair.matched, true);
  if (badPair.matched) {
    assert.equal(badPair.error, 'Each point must have exactly two coordinates (x, y)');
  }
  const trailing = mathjsEvaluator.compile('(1, 1),');
  assert.equal(trailing.error, "Expected a point (x, y) after ','");

  assert.equal(resolveSteps('parametric', 'auto'), null);
  assert.equal(resolveSteps('polyline-family', undefined), 24);
  assert.equal(resolveSteps('parametric', 9000), 8000);
  assert.equal(resolveSteps('polyline-family', 900), 500);
});

test('Phase 3D: indexed sum/prod and inline diff compile symbolically', () => {
  const rewritten = rewriteGraphSyntax('sum(k=1, 10)[k]');
  assert.equal(rewritten.error, null);
  assert.equal(rewritten.text, '__gsum(1, 10, k, k)');

  const sumComma = mathjsEvaluator.compile('y = sum(k = 1, 3, k)');
  assert.equal(sumComma.error, null);
  assert.equal(sumComma.evaluate({ x: 0 }), 6);
  assert.deepEqual(sumComma.symbols, []);

  const sumBracket = mathjsEvaluator.compile('y = sum(k=1, 10)[k]');
  assert.equal(sumBracket.evaluate({ x: 1 }), 55);

  const arraySum = mathjsEvaluator.compile('y = sum(1, 2, 3)');
  assert.equal(arraySum.error, null);
  assert.equal(arraySum.evaluate({ x: 0 }), 6);

  const prod = mathjsEvaluator.compile('y = prod(k=1, 5)[k]');
  assert.equal(prod.evaluate({ x: 0 }), 120);

  const inverted = mathjsEvaluator.compile('y = sum(k=5, 1)[k]');
  assert.equal(inverted.evaluate({ x: 0 }), 0);
  const invertedProd = mathjsEvaluator.compile('y = prod(k=5, 1)[k]');
  assert.equal(invertedProd.evaluate({ x: 0 }), 1);

  const capped = mathjsEvaluator.compile('y = sum(k=1, 501)[k]');
  assert.equal(capped.error, 'sum/prod iteration limit (500) exceeded');

  const withSlider = mathjsEvaluator.compile('y = sum(k=1, 3)[k + a]');
  assert.deepEqual(withSlider.symbols, ['a']);
  assert.equal(withSlider.evaluate({ x: 0, a: 1 }), 9);

  const fourier = mathjsEvaluator.compile('y = sum(k=1, 9)[sin((2k - 1) x) / (2k - 1)]');
  assert.equal(fourier.error, null);
  assert.ok(Math.abs(fourier.evaluate({ x: Math.PI / 2 }) - 0.8130914836797192) < 1e-9);

  const diffComma = mathjsEvaluator.compile('y = diff(sin(x^2), x)');
  assert.equal(diffComma.error, null);
  assert.ok(Math.abs(diffComma.evaluate({ x: 2 }) - 4 * Math.cos(4)) < 1e-9);

  const diffBracket = mathjsEvaluator.compile('y = diff(x)[sin(x^2)]');
  assert.equal(diffBracket.error, null);
  assert.ok(Math.abs(diffBracket.evaluate({ x: 2 }) - 4 * Math.cos(4)) < 1e-9);

  const unsupported = mathjsEvaluator.compile('y = diff(floor(x), x)');
  assert.equal(unsupported.error, 'Cannot differentiate this expression');

  const badOrder = mathjsEvaluator.compile('y = diff(sin(x), x, 9)');
  assert.equal(badOrder.error, 'Derivative order must be between 0 and 5');
});

test('Phase 3D: key points, geometry primitives, and draggable literal offsets', () => {
  const parabola = mathjsEvaluator.compile('y = x^2 - 1');
  const line = mathjsEvaluator.compile('y = x/2');
  const keys = findKeyPoints(
    [
      { id: 'p', expr: parabola },
      { id: 'l', expr: line },
    ],
    {},
    { minX: -3, maxX: 3, minY: -3, maxY: 3 }
  );
  assert.ok(keys.some((k) => k.kind === 'root' && Math.abs(k.x + 1) < 1e-3));
  assert.ok(keys.some((k) => k.kind === 'root' && Math.abs(k.x - 1) < 1e-3));
  assert.ok(keys.some((k) => k.kind === 'extremum' && Math.abs(k.x) < 1e-3 && Math.abs(k.y + 1) < 1e-3));
  assert.ok(keys.some((k) => k.kind === 'intersection'));

  const circ = mathjsEvaluator.compile('%circ 1 @ (0, 0)');
  assert.equal(circ.error, null);
  assert.equal(circ.kind, 'geometry');
  assert.ok(isCompiledGeometry(circ));
  const outline = circ.evaluateOutline({});
  assert.equal(outline[0].length, 129);
  assert.ok(Math.abs(outline[0][0][0] - 1) < 1e-9);

  const filled = mathjsEvaluator.compile('%fcirc 1 @ (0, 0)');
  assert.ok(isCompiledGeometry(filled) && filled.filled && filled.outline);
  const fillOnly = mathjsEvaluator.compile('%Fcirc 1 @ (0, 0)');
  assert.ok(isCompiledGeometry(fillOnly) && fillOnly.filled && !fillOnly.outline);

  const rect = mathjsEvaluator.compile('%rect (0, 0) (2, 1)');
  assert.ok(isCompiledGeometry(rect));
  assert.deepEqual(rect.evaluateOutline({})[0][2], [2, 1]);

  const rectCall = mathjsEvaluator.compile('%rect(0, 0, 2, 1)');
  assert.ok(isCompiledGeometry(rectCall));
  assert.deepEqual(rectCall.evaluateOutline({})[0][2], [2, 1]);

  const poly = mathjsEvaluator.compile('%poly (0, 0), (1, 0), (0, 1)');
  assert.equal(poly.error, null);
  assert.ok(isCompiledGeometry(poly));
  assert.equal(poly.evaluateOutline({})[0].length, 4);

  const tooFew = mathjsEvaluator.compile('%poly (0, 0), (1, 0)');
  assert.equal(tooFew.error, '%poly needs at least 3 points');

  const unknown = mathjsEvaluator.compile('%foo 1');
  assert.ok(unknown.error !== null && unknown.error.startsWith('Unknown geometry command'));

  const neg = mathjsEvaluator.compile('%circ -1 @ (0, 0)');
  assert.equal(neg.error, 'Circle radius must be non-negative');

  const point = mathjsEvaluator.compile('(1, 2)');
  assert.ok(isCompiledPointList(point));
  assert.equal(point.dragTargets[0].kind, 'literal');
  assert.equal(rewriteLiteralInSource('(1, 2)', 1, 2, 1.5), '(1.5, 2)');
  const moved = rewriteLiteralInSource('(1, 2)', 1, 2, 1.596);
  const movedTargets = dragTargetsFromSource(moved);
  assert.equal(movedTargets[0].kind, 'literal');
  if (movedTargets[0].kind === 'literal' && movedTargets[1].kind === 'literal') {
    const next = rewriteLiteralInSource(moved, movedTargets[1].start, movedTargets[1].end, 0.5);
    assert.equal(next, '(1.596, 0.5)');
  }

  const slider = mathjsEvaluator.compile('(a, 2)');
  assert.ok(isCompiledPointList(slider));
  assert.equal(slider.dragTargets[0].kind, 'symbol');
  assert.equal(slider.dragTargets[1].kind, 'literal');

  const compound = mathjsEvaluator.compile('(a + 1, 2)');
  assert.ok(isCompiledPointList(compound));
  assert.equal(compound.dragTargets[0].kind, 'fixed');
});

test('Phase 3D review: polyline wrapping, origins, plateaus, drag constants, diffs, and polish', () => {
  const polyCases = [
    '(0,0), (1,1)',
    '(0, 0), (1, 1)',
    '((0,0), (1,1))',
    '((0, 0), (1, 1))',
    '((0,0), (1,1), (2,0))',
  ];
  for (const source of polyCases) {
    const compiled = mathjsEvaluator.compile(source);
    assert.equal(compiled.error, null, source);
    assert.equal(compiled.kind, 'polyline', source);
    assert.ok(isCompiledPointList(compiled), source);
    assert.ok(compiled.evaluateVertices(0, {}).length >= 2, source);
  }

  const familyCases = ['(t,0), (1,1)', '(t, 0), (1, 1)', '((t,0), (1,1))', '((t, 0), (1, 1))'];
  for (const source of familyCases) {
    const compiled = compileGraphList([{ id: 'f', source, tMin: '0', tMax: '1' }]).get('f')!;
    assert.equal(compiled.error, null, source);
    assert.equal(compiled.kind, 'polyline-family', source);
    assert.ok(isCompiledPointList(compiled), source);
    assert.deepEqual(compiled.evaluateVertices(0, {}), [
      [0, 0],
      [1, 1],
    ]);
  }

  const grouped = mathjsEvaluator.compile('((t + 1), (2 * t))');
  assert.equal(grouped.error, null);
  assert.equal(grouped.kind, 'parametric');

  const wrappedGrouped = splitTupleList('((t + 1), (2 * t))');
  assert.equal(wrappedGrouped.matched, true);
  if (wrappedGrouped.matched) {
    assert.equal(wrappedGrouped.error, null);
    assert.equal(wrappedGrouped.tuples.length, 1);
  }

  const malformed = mathjsEvaluator.compile('(1, 2), (3)');
  assert.equal(malformed.error, 'Each point must have exactly two coordinates (x, y)');
  const malformedWrapped = mathjsEvaluator.compile('((1, 2), (3))');
  assert.equal(malformedWrapped.error, 'Each point must have exactly two coordinates (x, y)');

  const parabola = mathjsEvaluator.compile('y = x^2 - 1');
  const shiftedMin = findKeyPoints(
    [{ id: 'p', expr: parabola, origin: [0, 1.5] }],
    {},
    { minX: -3, maxX: 3, minY: -3, maxY: 3 }
  ).find((k) => k.kind === 'extremum');
  assert.ok(shiftedMin);
  assert.ok(Math.abs(shiftedMin!.x) < 1e-3);
  assert.ok(Math.abs(shiftedMin!.y - 0.5) < 1e-3);

  const line = mathjsEvaluator.compile('y = x - 1');
  const shiftedRoot = findKeyPoints(
    [{ id: 'l', expr: line, origin: [2, 0] }],
    {},
    { minX: -1, maxX: 5, minY: -3, maxY: 3 }
  ).find((k) => k.kind === 'root');
  assert.ok(shiftedRoot);
  assert.ok(Math.abs(shiftedRoot!.x - 3) < 1e-3);
  assert.ok(Math.abs(shiftedRoot!.y) < 1e-3);

  const floor = mathjsEvaluator.compile('y = floor(x)');
  const floorRoots = findKeyPoints(
    [{ id: 'f', expr: floor }],
    {},
    { minX: -2, maxX: 2, minY: -2, maxY: 2 }
  ).filter((k) => k.kind === 'root');
  assert.ok(floorRoots.length < 5, `floor plateau produced ${floorRoots.length} roots`);

  const definedPoint = compileGraphList([
    { id: 'k', source: 'k = 2' },
    { id: 'p', source: '(k, 1)' },
  ]).get('p')!;
  assert.ok(isCompiledPointList(definedPoint));
  assert.equal(definedPoint.dragTargets[0].kind, 'fixed');
  assert.equal(dragTargetsFromSource('(k, 1)', new Set(['k']))[0].kind, 'fixed');
  assert.equal(dragTargetsFromSource('(k, 1)')[0].kind, 'symbol');

  const differentiated = compileGraphList([
    { id: 'f', source: 'f(u) = u^3' },
    { id: 'y', source: 'y = diff(f(x), x)' },
  ]).get('y')!;
  assert.equal(differentiated.error, null);
  assert.ok(Math.abs(differentiated.evaluate({ x: 2 }) - 12) < 1e-9);

  const nestedDiff = compileGraphList([
    { id: 'f', source: 'f(u) = u^3' },
    { id: 'g', source: 'g(v) = f(v) + 1' },
    { id: 'y', source: 'y = diff(g(x), x)' },
  ]).get('y')!;
  assert.equal(nestedDiff.error, null);
  assert.ok(Math.abs(nestedDiff.evaluate({ x: 2 }) - 12) < 1e-9);

  const nestedSum = mathjsEvaluator.compile('y = sum(k=1, 60)[sum(j=1, 60)[1]]');
  assert.equal(nestedSum.error, 'sum/prod evaluation budget (2000) exceeded');

  const dynCirc = mathjsEvaluator.compile('%circ -a @ (0, 0)');
  assert.equal(dynCirc.error, null);
  assert.ok(isCompiledGeometry(dynCirc));
  assert.equal(dynCirc.evaluateError?.({ a: 1 }), 'Circle radius must be non-negative');
  assert.equal(dynCirc.evaluateOutline({ a: 1 }).length, 0);
  assert.equal(dynCirc.evaluateError?.({ a: -2 }), null);
  assert.equal(dynCirc.evaluateOutline({ a: -2 }).length, 1);

  const circle = mathjsEvaluator.compile('%circ 1 @ (0, 0)');
  const tangentHits = findKeyPoints(
    [
      { id: 'p', expr: parabola },
      { id: 'c', expr: circle },
    ],
    {},
    { minX: -3, maxX: 3, minY: -3, maxY: 3 }
  ).filter((k) => k.kind === 'intersection' && Math.abs(k.x) < 0.2 && k.y < -0.8);
  assert.equal(tangentHits.length, 1);

  const hiddenHits = findKeyPoints(
    [
      { id: 'p', expr: parabola, showKeyPoints: false },
      { id: 'c', expr: circle },
    ],
    {},
    { minX: -3, maxX: 3, minY: -3, maxY: 3 }
  ).filter((k) => k.kind === 'intersection');
  assert.equal(hiddenHits.length, 0);
});

test('mathGraphCore modules remain pure with no React, DOM, Canvas, or catastrophe* imports', () => {
  const allowedTargets: Record<string, Set<string>> = {
    'graphCore.ts': new Set([
      'mathjs',
      './functions',
      './functions.ts',
      './definitions',
      './definitions.ts',
      './parametric',
      './parametric.ts',
      './rewrite',
      './rewrite.ts',
      './tuples',
      './tuples.ts',
      './geometry',
      './geometry.ts',
      './leadingOperators',
      './leadingOperators.ts',
      './pleccativeDual',
      './pleccativeDual.ts',
    ]),
    'functions.ts': new Set(['mathjs']),
    'definitions.ts': new Set(['mathjs']),
    'parametric.ts': new Set([
      'mathjs',
      './definitions',
      './definitions.ts',
      './graphCore',
      './graphCore.ts',
    ]),
    'implicit.ts': new Set(['./graphCore', './graphCore.ts']),
    'presets.ts': new Set([
      './leadingOperators',
      './leadingOperators.ts',
      './mactutorPresets',
      './mactutorPresets.ts',
    ]),
    'mactutorPresets.ts': new Set(['./presets', './presets.ts']),
    'rewrite.ts': new Set([]),
    'pleccativeDual.ts': new Set([]),
    'algebra.ts': new Set(['./pleccativeDual', './pleccativeDual.ts']),
    'leadingOperators.ts': new Set([]),
    'branchGradient.ts': new Set([]),
    'unionBranches.ts': new Set([
      './definitions',
      './definitions.ts',
      './graphCore',
      './graphCore.ts',
      './leadingOperators',
      './leadingOperators.ts',
    ]),
    'leadingChain.ts': new Set([
      './algebra',
      './algebra.ts',
      './definitions',
      './definitions.ts',
      './graphCore',
      './graphCore.ts',
      './leadingOperators',
      './leadingOperators.ts',
      './unionBranches',
      './unionBranches.ts',
    ]),
    'tuples.ts': new Set([
      'mathjs',
      './definitions',
      './definitions.ts',
      './graphCore',
      './graphCore.ts',
      './parametric',
      './parametric.ts',
    ]),
    'geometry.ts': new Set([
      'mathjs',
      './definitions',
      './definitions.ts',
      './graphCore',
      './graphCore.ts',
      './parametric',
      './parametric.ts',
      './tuples',
      './tuples.ts',
    ]),
    'keypoints.ts': new Set([
      './graphCore',
      './graphCore.ts',
      './parametric',
      './parametric.ts',
      './tuples',
      './tuples.ts',
      './geometry',
      './geometry.ts',
      './implicit',
      './implicit.ts',
    ]),
  };

  for (const [file, allowed] of Object.entries(allowedTargets)) {
    const fullPath = path.resolve(process.cwd(), 'src/utils/mathGraphCore', file);
    const src = fs.readFileSync(fullPath, 'utf8');
    const imports = Array.from(
      src.matchAll(/^\s*import\s+[\s\S]*?from\s+['"]([^'"]+)['"]/gm)
    );
    for (const m of imports) {
      const target = m[1];
      assert.ok(
        allowed.has(target),
        `${file} has disallowed import "${target}"`
      );
    }
  }
});
