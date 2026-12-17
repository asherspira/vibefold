import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  mathjsEvaluator,
  sampleExplicitCurve,
} from './mathGraphCore/graphCore.ts';
import {
  sampleImplicitContours,
  sampleImplicitField,
} from './mathGraphCore/implicit.ts';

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

  // Chained, mixed, invalid operators, undefined functions, bare y expressions
  for (const invalid of [
    '0 < y < 1',
    'y = x = 1',
    'x <= y = 1',
    'x != 0',
    'x == 1',
    'f(x) = x^2',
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

test('mathGraphCore modules remain pure with no React, DOM, Canvas, or catastrophe* imports', () => {
  const corePath = path.resolve(process.cwd(), 'src/utils/mathGraphCore/graphCore.ts');
  const coreSrc = fs.readFileSync(corePath, 'utf8');
  const coreImports = Array.from(coreSrc.matchAll(/^\s*import\s+[\s\S]*?from\s+['"]([^'"]+)['"]/gm));
  assert.equal(coreImports.length, 1, 'expected exactly one import statement in graphCore.ts');
  assert.equal(coreImports[0][1], 'mathjs', 'graphCore.ts may only import mathjs');

  const implicitPath = path.resolve(process.cwd(), 'src/utils/mathGraphCore/implicit.ts');
  const implicitSrc = fs.readFileSync(implicitPath, 'utf8');
  const implicitImports = Array.from(
    implicitSrc.matchAll(/^\s*import\s+[\s\S]*?from\s+['"]([^'"]+)['"]/gm)
  );
  for (const m of implicitImports) {
    const target = m[1];
    assert.ok(
      target === './graphCore' || target === './graphCore.ts',
      `implicit.ts may only import from ./graphCore, found "${target}"`
    );
  }
});
