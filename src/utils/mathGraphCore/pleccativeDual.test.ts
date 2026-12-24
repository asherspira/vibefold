import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CD_ETA,
  CD_ONE,
  CD_RHO_PLUS,
  CRT_IDEMPOTENT_COMPLEX,
  CRT_IDEMPOTENT_REAL,
  PD_U,
  PLECCATIVE_ROOTS,
  SQRT3_2,
  cdAdd,
  cdInv,
  cdIsFinite,
  cdMul,
  cdPow,
  cdScale,
  cdSub,
  foldPleccativeConstant,
  lift6,
  pdPow,
  polyMulMod6,
  project6,
  reducePolyMod6,
  type ComplexDual,
} from './pleccativeDual.ts';
import { getGraphAlgebraOps, PLECCATIVE_DUAL_ALGEBRA_OPS } from './algebra.ts';
import { compileGraphList, isCompiledPointList } from './graphCore.ts';
import { sampleImplicitField } from './implicit.ts';
import {
  findGraphExpressionPreset,
  GRAPH_EXPRESSION_PRESETS,
  GRAPH_PRESET_CATEGORIES,
} from './presets.ts';

function assertNear(actual: number, expected: number, eps = 1e-12, label = ''): void {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${label ? `${label}: ` : ''}expected ${actual} to be within ${eps} of ${expected}`
  );
}

test('1. cdMul & cdPow: η² = 0, (1+η)(1-η) = 1, and [ρ+(1 - η/3)]³ = -1 + η', () => {
  // η · η = 0
  const eta2 = cdMul(CD_ETA, CD_ETA);
  assertNear(eta2.zr, 0);
  assertNear(eta2.zi, 0);
  assertNear(eta2.wr, 0);
  assertNear(eta2.wi, 0);

  // (1 + η)(1 − η) = 1
  const onePlusEta = cdAdd(CD_ONE, CD_ETA);
  const oneMinusEta = cdSub(CD_ONE, CD_ETA);
  const prod = cdMul(onePlusEta, oneMinusEta);
  assertNear(prod.zr, 1);
  assertNear(prod.zi, 0);
  assertNear(prod.wr, 0);
  assertNear(prod.wi, 0);

  // v = ρ+ * (1 - η/3) => v^3 = -1 + η
  const oneMinusEtaOver3 = cdSub(CD_ONE, cdScale(CD_ETA, 1 / 3));
  const v = cdMul(CD_RHO_PLUS, oneMinusEtaOver3);
  assertNear(v.zr, 0.5);
  assertNear(v.zi, SQRT3_2);
  assertNear(v.wr, -0.5 / 3);
  assertNear(v.wi, -SQRT3_2 / 3);

  const v3 = cdPow(v, 3);
  assertNear(v3.zr, -1, 1e-12, 'v^3 zr');
  assertNear(v3.zi, 0, 1e-12, 'v^3 zi');
  assertNear(v3.wr, 1, 1e-12, 'v^3 wr');
  assertNear(v3.wi, 0, 1e-12, 'v^3 wi');
});

test('2. cdInv: (z + wη)⁻¹ = 1/z - (w/z²)η, and z = 0 returns non-finite without throwing', () => {
  const sample: ComplexDual = { zr: 2, zi: -3, wr: 0.75, wi: -1.25 };
  const inv = cdInv(sample);
  assert.ok(cdIsFinite(inv));

  // Verify sample * inv == 1
  const prod = cdMul(sample, inv);
  assertNear(prod.zr, 1, 1e-12, 'inv prod zr');
  assertNear(prod.zi, 0, 1e-12, 'inv prod zi');
  assertNear(prod.wr, 0, 1e-12, 'inv prod wr');
  assertNear(prod.wi, 0, 1e-12, 'inv prod wi');

  // Verify exact formula 1/z - (w/z²)η for z = 1 + i, w = 2 - i
  // 1/z = (1 - i)/2; z² = 2i => 1/z² = -i/2 => -w/z² = (2 - i)(i/2) = (1 + 2i)/2 = 0.5 + i
  const zCheck = cdInv({ zr: 1, zi: 1, wr: 2, wi: -1 });
  assertNear(zCheck.zr, 0.5);
  assertNear(zCheck.zi, -0.5);
  assertNear(zCheck.wr, 0.5);
  assertNear(zCheck.wi, 1);

  // z = 0 (pure dual or zero) returns non-finite and never throws
  assert.doesNotThrow(() => {
    const invZero = cdInv({ zr: 0, zi: 0, wr: 0, wi: 0 });
    assert.equal(cdIsFinite(invZero), false);
    const invEta = cdInv(CD_ETA);
    assert.equal(cdIsFinite(invEta), false);
  });
});

test('3. CRT round trip: project6(lift6(c)) = c within 1e-12 and u⁶ = 1 - 2ε in both forms', () => {
  // Check exact CRT idempotent properties in ℝ[u]/((u³ + 1)²)
  const eRealSq = polyMulMod6(CRT_IDEMPOTENT_REAL, CRT_IDEMPOTENT_REAL);
  const eCplxSq = polyMulMod6(CRT_IDEMPOTENT_COMPLEX, CRT_IDEMPOTENT_COMPLEX);
  const eCross = polyMulMod6(CRT_IDEMPOTENT_REAL, CRT_IDEMPOTENT_COMPLEX);
  for (let k = 0; k < 6; k++) {
    assertNear(eRealSq[k], CRT_IDEMPOTENT_REAL[k], 1e-12, `E_real^2[${k}]`);
    assertNear(eCplxSq[k], CRT_IDEMPOTENT_COMPLEX[k], 1e-12, `E_cplx^2[${k}]`);
    assertNear(eCross[k], 0, 1e-12, `E_real*E_cplx[${k}]`);
    assertNear(
      CRT_IDEMPOTENT_REAL[k] + CRT_IDEMPOTENT_COMPLEX[k],
      k === 0 ? 1 : 0,
      1e-12,
      `E_real+E_cplx[${k}]`
    );
  }

  // Deterministic LCG for 20 pseudo-random 6-vectors
  let seed = 0x51a7c3;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 10 - 5;
  };
  for (let trial = 0; trial < 20; trial++) {
    const vec = [
      nextRand(),
      nextRand(),
      nextRand(),
      nextRand(),
      nextRand(),
      nextRand(),
    ];
    const lifted = lift6(vec);
    const roundTripped = project6(lifted);
    for (let k = 0; k < 6; k++) {
      assertNear(
        roundTripped[k],
        vec[k],
        1e-12,
        `trial ${trial} coeff ${k}`
      );
    }
  }

  // u⁶ = 1 - 2ε = -1 - 2u³ reduces consistently in both u-basis and CRT form
  const u6Poly = reducePolyMod6([0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(u6Poly, [-1, 0, 0, -2, 0, 0]);

  const u6CrtFromPow = pdPow(PD_U, 6);
  const u6CrtFromLift = lift6(u6Poly);
  assertNear(u6CrtFromPow.a, 1);
  assertNear(u6CrtFromPow.b, -2);
  assertNear(u6CrtFromPow.c.zr, 1);
  assertNear(u6CrtFromPow.c.zi, 0);
  assertNear(u6CrtFromPow.c.wr, -2);
  assertNear(u6CrtFromPow.c.wi, 0);

  assertNear(u6CrtFromLift.a, u6CrtFromPow.a);
  assertNear(u6CrtFromLift.b, u6CrtFromPow.b);
  assertNear(u6CrtFromLift.c.zr, u6CrtFromPow.c.zr);
  assertNear(u6CrtFromLift.c.zi, u6CrtFromPow.c.zi);
  assertNear(u6CrtFromLift.c.wr, u6CrtFromPow.c.wr);
  assertNear(u6CrtFromLift.c.wi, u6CrtFromPow.c.wi);

  const u6Projected = project6(u6CrtFromPow);
  for (let k = 0; k < 6; k++) {
    assertNear(u6Projected[k], u6Poly[k], 1e-12, `u6 project[${k}]`);
  }
});

test('4. Roots table: 6 unit-circle points with cubeRootOf === -1 at 60°, 180°, 300°', () => {
  assert.equal(PLECCATIVE_ROOTS.length, 6);
  for (const root of PLECCATIVE_ROOTS) {
    assertNear(Math.hypot(root.x, root.y), 1, 1e-12, `unit norm at ${root.angleDeg}°`);
    assertNear(root.x, Math.cos((root.angleDeg * Math.PI) / 180), 1e-12);
    assertNear(root.y, Math.sin((root.angleDeg * Math.PI) / 180), 1e-12);
  }
  const negRoots = PLECCATIVE_ROOTS.filter((r) => r.cubeRootOf === -1).map(
    (r) => r.angleDeg
  );
  const posRoots = PLECCATIVE_ROOTS.filter((r) => r.cubeRootOf === 1).map(
    (r) => r.angleDeg
  );
  assert.deepEqual(negRoots, [60, 180, 300]);
  assert.deepEqual(posRoots, [0, 120, 240]);
});

test('5. Rewrite (view on): folds ρ+*(1 - η/3), ω^3, and eta while leaving bare -1 and Latin sliders intact', () => {
  const compiled = compileGraphList(
    [
      { id: 'r1', source: 'ρ+*(1 - η/3)' },
      { id: 'r2', source: 'ω^3' },
      { id: 'r3', source: 'eta' },
      { id: 'r4', source: 'rho-*(1 - eta/3)' },
      { id: 'r5', source: '-1' },
      { id: 'r6', source: 'y = omega * x + epsilon' },
      { id: 'r7', source: 'y = ω^3' },
    ],
    { pleccativeView: true }
  );

  // ρ+*(1 - η/3) -> point row at (0.5, 0.8660...) with dual (-0.1667..., -0.2887...)
  const r1 = compiled.get('r1')!;
  assert.equal(r1.error, null);
  assert.equal(r1.kind, 'point');
  assert.deepEqual(r1.symbols, []);
  assert.ok(isCompiledPointList(r1));
  const verts1 = r1.evaluateVertices(0, {});
  assert.equal(verts1.length, 1);
  assertNear(verts1[0][0], 0.5, 1e-12);
  assertNear(verts1[0][1], SQRT3_2, 1e-12);
  assert.ok(r1.pleccativeDual);
  assertNear(r1.pleccativeDual.zr, 0.5, 1e-12);
  assertNear(r1.pleccativeDual.zi, SQRT3_2, 1e-12);
  assertNear(r1.pleccativeDual.wr, -1 / 6, 1e-12);
  assertNear(r1.pleccativeDual.wi, -SQRT3_2 / 3, 1e-12);

  // ω^3 folds to 1
  const r2 = compiled.get('r2')!;
  assert.equal(r2.error, null);
  assert.equal(r2.kind, 'point');
  assert.ok(r2.pleccativeDual);
  assertNear(r2.pleccativeDual.zr, 1, 1e-12);
  assertNear(r2.pleccativeDual.zi, 0, 1e-12);
  assertNear(r2.pleccativeDual.wr, 0, 1e-12);
  assertNear(r2.pleccativeDual.wi, 0, 1e-12);

  const w3Fold = foldPleccativeConstant('ω^3');
  assert.ok(w3Fold.folded && w3Fold.error === null && w3Fold.value !== null);
  assertNear(w3Fold.value.zr, 1);
  assertNear(w3Fold.value.zi, 0);

  // eta alone folds to dual 1
  const r3 = compiled.get('r3')!;
  assert.equal(r3.error, null);
  assert.equal(r3.kind, 'point');
  assert.ok(r3.pleccativeDual);
  assertNear(r3.pleccativeDual.zr, 0);
  assertNear(r3.pleccativeDual.zi, 0);
  assertNear(r3.pleccativeDual.wr, 1);
  assertNear(r3.pleccativeDual.wi, 0);

  // rho-*(1 - eta/3) typed alias works identically
  const r4 = compiled.get('r4')!;
  assert.equal(r4.error, null);
  assert.equal(r4.kind, 'point');
  assert.ok(r4.pleccativeDual);
  assertNear(r4.pleccativeDual.zr, 0.5);
  assertNear(r4.pleccativeDual.zi, -SQRT3_2);
  assertNear(r4.pleccativeDual.wr, -1 / 6);
  assertNear(r4.pleccativeDual.wi, SQRT3_2 / 3);

  // Bare -1 stays explicit-y (horizontal line y = -1)
  const r5 = compiled.get('r5')!;
  assert.equal(r5.error, null);
  assert.equal(r5.kind, 'explicit-y');
  assert.equal(r5.pleccativeDual, undefined);
  assertNear(r5.evaluate({ x: 0 }), -1);

  // Latin omega & epsilon stay sliders
  const r6 = compiled.get('r6')!;
  assert.equal(r6.error, null);
  assert.equal(r6.kind, 'explicit-y');
  assert.deepEqual([...r6.symbols].sort(), ['epsilon', 'omega']);

  // Real-valued constant ω^3 rewritten inside explicit equation y = ω^3
  const r7 = compiled.get('r7')!;
  assert.equal(r7.error, null);
  assert.equal(r7.kind, 'explicit-y');
  assertNear(r7.evaluate({ x: 0 }), 1);
});

test('6. Rewrite (view off): ω, η, rho+ stay ordinary free symbols/errors and 2|3 is still 3', () => {
  const compiledOff = compileGraphList([
    { id: 'w', source: 'ω' },
    { id: 'e', source: 'η' },
    { id: 'rp', source: 'rho+' },
    { id: 'bit', source: '2|3' },
  ]);

  const wExpr = compiledOff.get('w')!;
  assert.equal(wExpr.pleccativeDual, undefined);
  assert.equal(wExpr.kind, 'explicit-y');
  assert.deepEqual(wExpr.symbols, ['ω']);

  const eExpr = compiledOff.get('e')!;
  assert.equal(eExpr.pleccativeDual, undefined);
  assert.equal(eExpr.kind, 'explicit-y');
  assert.deepEqual(eExpr.symbols, ['η']);

  const rpExpr = compiledOff.get('rp')!;
  assert.equal(rpExpr.pleccativeDual, undefined);
  assert.notEqual(rpExpr.error, null);

  const bitExpr = compiledOff.get('bit')!;
  assert.equal(bitExpr.error, null);
  assert.equal(bitExpr.kind, 'explicit-y');
  assertNear(bitExpr.evaluate({ x: 0 }), 3);
});

test('7. Preset 3 |z³ + 1| = eps: root, exterior point, marching-squares residual, and eps = 0', () => {
  const preset = findGraphExpressionPreset('pleccative-infinitesimal-neighbourhoods');
  assert.ok(preset, 'Preset 3 must exist');
  assert.equal(preset.category, 'pleccative');
  assert.equal(preset.defaultParams?.eps, 0.15);

  const compiled = compileGraphList(
    [{ id: 'p3', source: preset.expressions[0] }],
    { pleccativeView: true }
  ).get('p3')!;
  assert.equal(compiled.error, null);
  assert.equal(compiled.kind, 'implicit');
  assert.deepEqual(compiled.symbols, ['eps']);

  // With eps = 0.15: F(x,y) = |z³ + 1|² - eps²
  const fAtNeg1 = compiled.evaluate({ x: -1, y: 0, eps: 0.15 });
  // |(-1)³ + 1| = 0 => inside the loop (F = -0.15²)
  assertNear(fAtNeg1, -(0.15 * 0.15), 1e-12);
  assert.ok(fAtNeg1 < 0, 'root -1 lies inside the eps = 0.15 loop');

  // (-1.15, 0) has |z³ + 1| = |-1.520875 + 1| ≈ 0.520875 > 0.15 => outside the loop (F > 0)
  const modLeft = Math.abs(Math.pow(-1.15, 3) + 1);
  assertNear(modLeft, 0.520875, 1e-6);
  const fLeft = compiled.evaluate({ x: -1.15, y: 0, eps: 0.15 });
  assert.ok(fLeft > 0, '(-1.15, 0) lies outside the eps = 0.15 loop');
  assertNear(fLeft, modLeft * modLeft - 0.15 * 0.15, 1e-12);

  // Marching squares contour around (-1, 0) yields vertices with |F| < 1e-3
  const sampled = sampleImplicitField(
    compiled,
    { eps: 0.15 },
    { minX: -1.4, maxX: -0.6, minY: -0.4, maxY: 0.4 },
    96
  );
  assert.ok(sampled.segments.length >= 8, 'expected marching squares contour around (-1, 0)');
  let maxResidual = 0;
  for (let i = 0; i < sampled.segments.length; i += 2) {
    const x = sampled.segments[i];
    const y = sampled.segments[i + 1];
    const r = Math.abs(compiled.evaluate({ x, y, eps: 0.15 }));
    if (r > maxResidual) maxResidual = r;
  }
  assert.ok(
    maxResidual < 1e-3,
    `expected marching-squares contour vertices to satisfy |F| < 1e-3, got ${maxResidual}`
  );

  // With eps = 0, residual is 0 at all three cube roots of -1
  for (const root of PLECCATIVE_ROOTS.filter((r) => r.cubeRootOf === -1)) {
    const r0 = compiled.evaluate({ x: root.x, y: root.y, eps: 0 });
    assertNear(r0, 0, 1e-12, `eps=0 residual at ${root.label}`);
  }
});

test('8. Registry: pleccative-dual is implemented and dual placeholder still throws', () => {
  const plecOps = getGraphAlgebraOps('pleccative-dual');
  assert.equal(plecOps.implemented, true);
  assert.equal(plecOps.label, 'Pleccative cube-root dual');
  assert.equal(plecOps, PLECCATIVE_DUAL_ALGEBRA_OPS);

  const uCube = PLECCATIVE_DUAL_ALGEBRA_OPS.mul(
    PLECCATIVE_DUAL_ALGEBRA_OPS.mul(PD_U, PD_U),
    PD_U
  );
  assertNear(PLECCATIVE_DUAL_ALGEBRA_OPS.toReal!(uCube), -1, 1e-12);

  const dualOps = getGraphAlgebraOps('dual');
  assert.equal(dualOps.implemented, false);
  assert.throws(() => dualOps.add(1, 2));
  assert.throws(() => dualOps.mul(1, 2));
});

test('9. Pleccative starter presets: category and all 5 presets register and compile cleanly', () => {
  assert.ok(GRAPH_PRESET_CATEGORIES.some((c) => c.id === 'pleccative'));
  const plecPresets = GRAPH_EXPRESSION_PRESETS.filter(
    (p) => p.category === 'pleccative'
  );
  assert.equal(plecPresets.length, 5);
  for (const preset of plecPresets) {
    const compiled = compileGraphList(
      preset.expressions.map((source, idx) => ({ id: `${preset.id}-${idx}`, source })),
      { pleccativeView: true }
    );
    for (const [id, expr] of compiled.entries()) {
      assert.equal(expr.error, null, `${id} failed: ${expr.error}`);
      assert.ok(expr.kind !== null, `${id} has null kind`);
    }
  }
});
