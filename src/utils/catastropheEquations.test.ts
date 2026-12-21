import assert from 'node:assert/strict';
import test from 'node:test';
import {
  IDENTITY_MAT3,
  compileViewProjection,
  controlToScreenProjected,
  createDefaultViewProjectionState,
  createPlacedMatrixEquation,
  determinantMat3,
  eigenvaluesMat3,
  evalCompiledMatrix3x3Numeric,
  evalMatrixEquationsField2D,
  evaluateViewProjection,
  extractEquationContours,
  formatEigenvaluesMat3,
  getAlgebraBackend,
  invertMat3,
  screenToControlProjected,
  syncMathParameters,
  validateCompiledMatrix3x3AtParams,
  type Mat3RowMajor,
  type Matrix3x3Exprs,
} from './catastropheEquations.ts';
import {
  parseCatastropheLabSceneJson,
  serializeCatastropheLabScene,
} from './sceneExportJson.ts';
import { exportCatastropheLabSvg } from './vectorLayerExport.ts';
import { createCatastropheLabGraph } from './wormholeMultiverse.ts';
import { createBlankAxisDomains } from './catastropheDomain.ts';
import { DEFAULT_CATASTROPHE_ARROWHEADS } from './catastropheArrowheads.ts';
import { createDefaultMetricState } from './catastropheMetric.ts';
import { DEFAULT_ISO_LAYER_VISIBILITY } from './catastropheIso.ts';
import { createTargetVectorGrid } from './catastropheSolver.ts';
import { getPaletteTheme } from './paletteTheme.ts';
import { MATH_GLYPH_CATALOG, filterGlyphCatalog } from './mathGlyphCatalog.ts';

test('3×3 homogeneous matrix equation evaluates M(x, y) · [x, y, 1]^T with affine & projective rows', () => {
  const backend = getAlgebraBackend('real-homogeneous-2d');

  // Affine matrix with column-3 cos(x) forcing and trailing 1
  const affineMat: Matrix3x3Exprs = [
    ['0', '-1', 'cos(x)'],
    ['1', '0', 'k'],
    ['0', '0', '1'],
  ];
  const compiled = backend.compileMatrix3x3(affineMat);
  assert.equal(compiled.hasErrors, false);
  assert.deepEqual(compiled.symbols, ['k']);

  const res = backend.evalField(compiled, 0, 2, { k: 0.5 });
  assert.equal(res.nearHorizon, false);
  assert.ok(Math.abs(res.w - 1) < 1e-9);
  // u = 0*0 + (-1)*2 + cos(0)*1 = -1; v = 1*0 + 0*2 + 0.5*1 = 0.5
  assert.ok(Math.abs(res.vx - -1) < 1e-9, `expected vx=-1, got ${res.vx}`);
  assert.ok(Math.abs(res.vy - 0.5) < 1e-9, `expected vy=0.5, got ${res.vy}`);

  // Projective row-3 division: w = 0.25*x + 1
  const projMat: Matrix3x3Exprs = [
    ['1', '0', '0'],
    ['0', '1', '0'],
    ['0.25', '0', '1'],
  ];
  const compiledProj = backend.compileMatrix3x3(projMat);
  const resProj = backend.evalField(compiledProj, 4, 2, {});
  assert.equal(resProj.nearHorizon, false);
  assert.ok(Math.abs(resProj.w - 2) < 1e-9);
  assert.ok(Math.abs(resProj.vx - 2) < 1e-9);
  assert.ok(Math.abs(resProj.vy - 1) < 1e-9);

  // Horizon guard when w -> 0 (0.25 * (-4) + 1 = 0)
  const horizonRes = backend.evalField(compiledProj, -4, 2, {});
  assert.equal(horizonRes.nearHorizon, true);
  assert.ok(Number.isFinite(horizonRes.vx) && Number.isFinite(horizonRes.vy));
});

test('3×3 View Projection Matrix evaluates trig expressions, inverts cleanly, guards singularities, and round-trips screen/control coords', () => {
  const rotExprs: Matrix3x3Exprs = [
    ['cos(a)', '-sin(a)', '0.35'],
    ['sin(a)', 'cos(a)', '-0.2'],
    ['0.05', '-0.02', '1'],
  ];
  const compiled = compileViewProjection(rotExprs);
  assert.equal(compiled.hasErrors, false);
  assert.deepEqual(compiled.symbols, ['a']);

  const evaluated = evaluateViewProjection(compiled, { a: Math.PI / 5 });
  assert.equal(evaluated.hasErrors, false);
  assert.equal(evaluated.isSingular, false);
  assert.ok(Math.abs(evaluated.det) > 0.5);

  const invCheck = invertMat3(evaluated.mat);
  assert.ok(invCheck !== null);
  assert.ok(Math.abs(determinantMat3(evaluated.mat) - evaluated.det) < 1e-9);

  // Round-trip control <-> screen under rotation + affine translation + projective tilt
  const testPts: [number, number][] = [
    [0, 0],
    [1.75, -1.2],
    [-2.4, 0.85],
  ];
  for (const [wx, wy] of testPts) {
    const screen = controlToScreenProjected(wx, wy, 1280, 720, [0.4, -0.3], 4.0, evaluated.mat);
    assert.ok(screen !== null, `expected point (${wx}, ${wy}) to project in front of horizon`);
    const back = screenToControlProjected(
      screen[0],
      screen[1],
      1280,
      720,
      [0.4, -0.3],
      4.0,
      evaluated.inv
    );
    assert.ok(back !== null);
    assert.ok(Math.abs(back[0] - wx) < 1e-6, `round-trip x mismatch: ${back[0]} vs ${wx}`);
    assert.ok(Math.abs(back[1] - wy) < 1e-6, `round-trip y mismatch: ${back[1]} vs ${wy}`);
  }

  // Singular projection matrix falls back to previous valid matrix and flags isSingular
  const singularCompiled = compileViewProjection([
    ['1', '0', '0'],
    ['0', '0', '0'],
    ['0', '0', '1'],
  ]);
  const singularEval = evaluateViewProjection(
    singularCompiled,
    {},
    evaluated.mat,
    evaluated.inv
  );
  assert.equal(singularEval.isSingular, true);
  assert.deepEqual(singularEval.mat, evaluated.mat);
});

test('eigenvaluesMat3 computes exact real, complex conjugate, and projective 3×3 eigenvalues and formats concisely', () => {
  // Affine vortex [[0,-1,0],[1,0,0],[0,0,1]] -> ±1i, 1
  const vortexEigs = eigenvaluesMat3([0, -1, 0, 1, 0, 0, 0, 0, 1]);
  assert.equal(formatEigenvaluesMat3(vortexEigs), '±1i, 1');

  // Affine saddle [[0.85,0,0],[0,-0.85,0],[0,0,1]] -> 1, 0.85, -0.85
  const saddleEigs = eigenvaluesMat3([0.85, 0, 0, 0, -0.85, 0, 0, 0, 1]);
  assert.equal(formatEigenvaluesMat3(saddleEigs), '1, 0.85, -0.85');

  // Spiral sink [[-0.35,-0.95,0],[0.95,-0.35,0],[0,0,1]] -> -0.35±0.95i, 1
  const spiralEigs = eigenvaluesMat3([-0.35, -0.95, 0, 0.95, -0.35, 0, 0, 0, 1]);
  assert.equal(formatEigenvaluesMat3(spiralEigs), '-0.35±0.95i, 1');

  // General projective 3×3 matrix: trace == sum(λ) and det == prod(λ)
  const projMat = [0.9, -0.5, 0.35, 0.5, 0.9, -0.25, 0.18, 0, 1] as const;
  const projEigs = eigenvaluesMat3(projMat);
  const sumRe = projEigs[0].re + projEigs[1].re + projEigs[2].re;
  const sumIm = projEigs[0].im + projEigs[1].im + projEigs[2].im;
  assert.ok(Math.abs(sumRe - (0.9 + 0.9 + 1)) < 1e-6, `trace mismatch: ${sumRe}`);
  assert.ok(Math.abs(sumIm) < 1e-6, `imaginary sum should cancel: ${sumIm}`);

  // Product of all 3 complex eigenvalues must equal det(projMat)
  const mul = (u: { re: number; im: number }, v: { re: number; im: number }) => ({
    re: u.re * v.re - u.im * v.im,
    im: u.re * v.im + u.im * v.re,
  });
  const prod = mul(mul(projEigs[0], projEigs[1]), projEigs[2]);
  const det = determinantMat3(projMat);
  assert.ok(Math.abs(prod.re - det) < 1e-6, `det mismatch: ${prod.re} vs ${det}`);
  assert.ok(Math.abs(prod.im) < 1e-6);

  // Coordinate-dependent compiled matrix tracks usesCoords and evaluates cleanly at origin
  const backend = getAlgebraBackend('real-homogeneous-2d');
  const compiled = backend.compileMatrix3x3([
    ['-0.6*x', '0.9', '0'],
    ['0', '-0.75', '0'],
    ['0', '0', '1'],
  ]);
  assert.equal(compiled.usesCoords, true);
  const atOrigin = evalCompiledMatrix3x3Numeric(compiled, {}, 0, 0);
  assert.equal(formatEigenvaluesMat3(eigenvaluesMat3(atOrigin)), '1, 0, -0.75');
});

test('syncMathParameters discovers free symbols while ignoring coordinates and math built-ins', () => {
  const backend = getAlgebraBackend('real-homogeneous-2d');
  const compiled = backend.compileMatrix3x3([
    ['cos(a) * sx', '-sin(a)', 'cos(x + pi)'],
    ['sin(a)', 'cos(a) * sy', 'sin(y) * k'],
    ['0', '0', '1'],
  ]);
  assert.equal(compiled.hasErrors, false);
  assert.deepEqual(compiled.symbols, ['a', 'k', 'sx', 'sy']);

  const synced = syncMathParameters([], compiled.symbols, { a: 0.75, sx: 1.4 });
  assert.equal(synced.length, 4);
  assert.equal(synced.find((p) => p.name === 'a')?.value, 0.75);
  assert.equal(synced.find((p) => p.name === 'sx')?.value, 1.4);
  assert.equal(synced.find((p) => p.name === 'sy')?.value, 0.8);
});

test('extractEquationContours detects fold curves (det(J_warp) = 0), nullclines, and equilibria', () => {
  const eq = createPlacedMatrixEquation(0, [1.0, -0.5], 'nonlinear-fold');
  const compiled = getAlgebraBackend(eq.algebra).compileMatrix3x3(eq.matrix);
  const contours = extractEquationContours(
    eq,
    compiled,
    { a: 0.45 },
    { minX: -3, maxX: 5, minY: -4.5, maxY: 3.5 },
    40,
    40
  );

  assert.ok(contours.zeroXSegments.length > 0, 'expected Fx = 0 nullcline segments');
  assert.ok(contours.zeroYSegments.length > 0, 'expected Fy = 0 nullcline segments');
  assert.ok(contours.foldSegments.length > 0, 'expected det(J_warp) = 0 fold curve segments');
  assert.ok(contours.equilibria.length > 0, 'expected at least one F = 0 equilibrium point');

  // Verify rolling particle field contribution evaluates cleanly near equation origin
  const [fx, fy] = evalMatrixEquationsField2D(
    [eq],
    new Map([[eq.id, compiled]]),
    { a: 0.45 },
    1.5,
    -0.2
  );
  assert.ok(Number.isFinite(fx) && Number.isFinite(fy));
  assert.ok(Math.hypot(fx, fy) > 1e-4);
});

test('Catastrophe Lab JSON export/import and SVG export preserve 3×3 view projection and placed equations', () => {
  const graph = createCatastropheLabGraph('cusp-fold');
  const eq1 = createPlacedMatrixEquation(0, [-1.5, 0.75], 'vortex');
  const eq2 = createPlacedMatrixEquation(1, [1.8, -0.4], 'cosine-wave');
  const vp = createDefaultViewProjectionState();
  vp.preset = 'rotate';
  vp.entries = [
    ['cos(a)', '-sin(a)', '0'],
    ['sin(a)', 'cos(a)', '0'],
    ['0', '0', '1'],
  ];
  const params = syncMathParameters([], ['a', 'k'], { a: 0.5, k: 0.8 });

  const json = serializeCatastropheLabScene({
    theme: { paletteId: 'obsidian', paletteName: 'Obsidian', isDark: true },
    activePreset: 'cusp-fold',
    graph,
    selectedGeneratorId: graph.wormholes[0]?.id ?? null,
    controlCenter: [0, 0],
    orthoScale: 4,
    gridDensity: 1.5,
    axisDomains: createBlankAxisDomains(),
    layers: {
      cartesianGrid: true,
      displacementVectors: true,
      forceVectors: true,
      bifurcationFolds: true,
      phaseRegimes: true,
      calcBoundary: true,
    },
    arrowheadStyles: { ...DEFAULT_CATASTROPHE_ARROWHEADS },
    interactionMode: 'place-equation',
    metricState: createDefaultMetricState(),
    isometricEnabled: false,
    isoLayerVisible: [...DEFAULT_ISO_LAYER_VISIBILITY],
    brush: { radius: 1.35, strength: 0.65, falloff: 'parabolic' },
    solver: { seedMode: 'optimize-existing', pace: 'normal', isSolving: false, fitError: null, evaluations: 0 },
    targetGrid: createTargetVectorGrid(),
    particles: { running: true, speed: 1, damping: 0.75, items: [] },
    telemetry: { hudOpen: true, stickyCursor: false, cursorSimCoords: [0, 0], sample: null },
    viewProjection: vp,
    mathParameters: params,
    matrixEquations: [eq1, eq2],
    selectedEquationId: eq2.id,
    particleForceSource: 'equations-only',
  });

  const parsed = parseCatastropheLabSceneJson(json);
  assert.equal(parsed.interactionMode, 'place-equation');
  assert.equal(parsed.viewProjection.preset, 'rotate');
  assert.equal(parsed.viewProjection.entries[0][0], 'cos(a)');
  assert.equal(parsed.matrixEquations.length, 2);
  assert.deepEqual(parsed.matrixEquations[0].origin, [-1.5, 0.75]);
  assert.equal(parsed.selectedEquationId, eq2.id);
  assert.equal(parsed.particleForceSource, 'equations-only');
  assert.equal(parsed.mathParameters.find((p) => p.name === 'a')?.value, 0.5);

  const svgResult = exportCatastropheLabSvg({
    width: 800,
    height: 600,
    transparentBackground: false,
    detail: 'fast',
    colorMode: 'theme',
    strokeScale: 1,
    theme: getPaletteTheme('obsidian'),
    graph,
    controlCenter: [0, 0],
    orthoScale: 4,
    gridDensity: 1.5,
    axisDomains: createBlankAxisDomains(),
    metricState: createDefaultMetricState(),
    targetGrid: createTargetVectorGrid(),
    particles: [],
    viewProj: IDENTITY_MAT3,
    viewProjInv: IDENTITY_MAT3,
    matrixEquations: [eq1, eq2],
    mathParameterValues: { a: 0.5, k: 0.8 },
    maxSteps: 40,
    maxCrossings: 4,
    layers: {
      phaseRegimes: false,
      cartesianGrid: false,
      bifurcationFolds: false,
      displacementVectors: false,
      forceVectors: false,
      metricRings: false,
      calcBoundary: false,
      generatorOutlines: false,
      paintedField: false,
      particles: false,
      matrixEquations: true,
      axisRulers: false,
    },
  });

  assert.ok(svgResult.svg.includes('id="matrix-equations"'), 'expected matrix-equations SVG layer');
  assert.ok(svgResult.layerIds.includes('matrix-equations'), 'expected matrix-equations in layerIds');
  assert.ok(svgResult.pathCount > 0, 'expected non-zero vector elements for matrix equations');
});

test('math glyph catalog filtering and glyph-backed placed equation round-trip', () => {
  assert.ok(MATH_GLYPH_CATALOG.length >= 100);
  const nablaMatches = filterGlyphCatalog('U+2207', 'all');
  assert.equal(nablaMatches.length, 1);
  assert.equal(nablaMatches[0].char, '∇');

  const greekUpper = filterGlyphCatalog('omega', 'greek-upper');
  assert.equal(greekUpper.length, 1);
  assert.equal(greekUpper[0].char, 'Ω');

  const glyphEq = createPlacedMatrixEquation(0, [1.25, -0.5], 'vortex', { glyph: 'Ω' });
  assert.equal(glyphEq.glyph, 'Ω');
  assert.equal(glyphEq.name, 'Ω · Vortex');

  const graph = createCatastropheLabGraph();
  const json = serializeCatastropheLabScene({
    theme: { paletteId: 'obsidian', paletteName: 'Obsidian', isDark: true },
    graph,
    activePreset: 'custom',
    selectedGeneratorId: null,
    controlCenter: [0, 0],
    orthoScale: 4,
    gridDensity: 1.5,
    axisDomains: createBlankAxisDomains(),
    layers: {
      cartesianGrid: true,
      displacementVectors: true,
      forceVectors: false,
      bifurcationFolds: true,
      phaseRegimes: true,
      calcBoundary: false,
    },
    arrowheadStyles: { ...DEFAULT_CATASTROPHE_ARROWHEADS },
    interactionMode: 'pan',
    metricState: createDefaultMetricState(),
    isometricEnabled: false,
    isoLayerVisible: [...DEFAULT_ISO_LAYER_VISIBILITY],
    brush: { radius: 1.35, strength: 0.65, falloff: 'parabolic' },
    solver: { seedMode: 'optimize-existing', pace: 'normal', isSolving: false, fitError: null, evaluations: 0 },
    targetGrid: createTargetVectorGrid(),
    particles: { running: true, speed: 1, damping: 0.75, items: [] },
    telemetry: { hudOpen: false, stickyCursor: false, cursorSimCoords: [0, 0], sample: null },
    viewProjection: createDefaultViewProjectionState(),
    mathParameters: [],
    matrixEquations: [glyphEq],
    selectedEquationId: glyphEq.id,
    particleForceSource: 'combined',
  });
  const parsed = parseCatastropheLabSceneJson(json);
  assert.equal(parsed.matrixEquations.length, 1);
  assert.equal(parsed.matrixEquations[0].glyph, 'Ω');
  assert.equal(parsed.matrixEquations[0].name, 'Ω · Vortex');
});

test('eigenvaluesMat3 stays accurate on small projective matrices and formats small spectra cleanly', () => {
  const mul = (u: { re: number; im: number }, v: { re: number; im: number }) => ({
    re: u.re * v.re - u.im * v.im,
    im: u.re * v.im + u.im * v.re,
  });

  // Companion matrix with exact eigenvalues 0.0057 and -0.0004 ± 0.0035i
  const r1 = 0.0057;
  const a = -0.0004;
  const b = 0.0035;
  const tr = r1 + 2 * a;
  const p2 = 2 * r1 * a + (a * a + b * b);
  const det = r1 * (a * a + b * b);
  const targetSmall: Mat3RowMajor = [0, 1, 0, 0, 0, 1, det, -p2, tr];
  const smallEigs = eigenvaluesMat3(targetSmall);
  const realRoot = smallEigs.find((e) => Math.abs(e.im) < 1e-6);
  const complexRoots = smallEigs.filter((e) => Math.abs(e.im) >= 1e-6);
  assert.ok(realRoot && Math.abs(realRoot.re - r1) < 1e-7, `expected real root ${r1}, got ${JSON.stringify(smallEigs)}`);
  assert.equal(complexRoots.length, 2, `expected complex conjugate pair, got ${JSON.stringify(smallEigs)}`);
  assert.ok(Math.abs(complexRoots[0].re - a) < 1e-7);
  assert.ok(Math.abs(Math.abs(complexRoots[0].im) - b) < 1e-7);
  const label = formatEigenvaluesMat3(smallEigs);
  assert.ok(label.includes('0.0057') && label.includes('0.0035i'), `unexpected small spectrum label: ${label}`);

  // 50 deterministic pseudo-random small projective matrices (entries in [-0.015, 0.015])
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  for (let trial = 0; trial < 50; trial++) {
    const scale = trial < 25 ? 0.01 : 0.0015;
    const m: Mat3RowMajor = [
      nextRand() * scale,
      nextRand() * scale,
      nextRand() * scale,
      nextRand() * scale,
      nextRand() * scale,
      nextRand() * scale,
      nextRand() * scale,
      nextRand() * scale,
      nextRand() * scale,
    ];
    const eigs = eigenvaluesMat3(m);
    const trace = m[0] + m[4] + m[8];
    const mDet = determinantMat3(m);
    const sumRe = eigs[0].re + eigs[1].re + eigs[2].re;
    const sumIm = eigs[0].im + eigs[1].im + eigs[2].im;
    const prod = mul(mul(eigs[0], eigs[1]), eigs[2]);
    const mMax = Math.max(...m.map(Math.abs), 1e-12);
    assert.ok(Math.abs(sumRe - trace) < 1e-6 * mMax, `trial ${trial}: trace ${sumRe} vs ${trace}`);
    assert.ok(Math.abs(sumIm) < 1e-6 * mMax, `trial ${trial}: sumIm ${sumIm}`);
    assert.ok(
      Math.abs(prod.re - mDet) < 1e-5 * mMax * mMax * mMax,
      `trial ${trial}: det ${prod.re} vs ${mDet}`
    );
    assert.ok(Math.abs(prod.im) < 1e-5 * mMax * mMax * mMax);
  }
});

test('invertMat3 and evaluateViewProjection use scale-invariant singularity threshold and reject complex/non-finite cells', () => {
  // 0.02 * I has det = 8e-6 but is well-conditioned and must invert to 50 * I
  const scaledI: Mat3RowMajor = [0.02, 0, 0, 0, 0.02, 0, 0, 0, 0.02];
  const invScaledI = invertMat3(scaledI);
  assert.ok(invScaledI !== null, '0.02 * I should not be flagged singular');
  assert.ok(Math.abs(invScaledI.inv[0] - 50) < 1e-6);
  assert.ok(Math.abs(invScaledI.inv[4] - 50) < 1e-6);
  assert.ok(Math.abs(invScaledI.inv[8] - 50) < 1e-6);

  const vpScaled = evaluateViewProjection(
    compileViewProjection([
      ['0.02', '0', '0'],
      ['0', '0.02', '0'],
      ['0', '0', '0.02'],
    ]),
    {}
  );
  assert.equal(vpScaled.isSingular, false);
  assert.equal(vpScaled.hasErrors, false);

  // Constant bad cell entries (sqrt(-1), 1/0) must report errors instead of silently becoming 0
  const backend = getAlgebraBackend('real-homogeneous-2d');
  const badComplex = backend.compileMatrix3x3([
    ['sqrt(-1)', '0', '0'],
    ['0', '1', '0'],
    ['0', '0', '1'],
  ]);
  assert.equal(badComplex.hasErrors, true);
  assert.ok(badComplex.errors[0] !== null, 'sqrt(-1) should produce a cell error');

  const badInf = backend.compileMatrix3x3([
    ['1/0', '0', '0'],
    ['0', '1', '0'],
    ['0', '0', '1'],
  ]);
  assert.equal(badInf.hasErrors, true);
  assert.ok(badInf.errors[0] !== null, '1/0 should produce a cell error');

  // Parameter-dependent sqrt(a) is valid for a >= 0 and reports runtime error when a < 0
  const paramSqrt = backend.compileMatrix3x3([
    ['sqrt(a)', '0', '0'],
    ['0', '1', '0'],
    ['0', '0', '1'],
  ]);
  assert.equal(paramSqrt.hasErrors, false);
  const okCheck = validateCompiledMatrix3x3AtParams(paramSqrt, { a: 4 });
  assert.equal(okCheck.hasErrors, false);
  const badCheck = validateCompiledMatrix3x3AtParams(paramSqrt, { a: -1 });
  assert.equal(badCheck.hasErrors, true);
  assert.ok(badCheck.errors[0] !== null);

  // View projection runtime validation catches sqrt(a) when a = -1
  const vpParam = compileViewProjection([
    ['sqrt(a)', '0', '0'],
    ['0', '1', '0'],
    ['0', '0', '1'],
  ]);
  const vpBad = evaluateViewProjection(vpParam, { a: -1 });
  assert.equal(vpBad.hasErrors, true);
  assert.ok(vpBad.errors[0] !== null);
});

test('extractEquationContours suppresses fake fold lines along projective w = 0 horizon when clipRadius is widened', () => {
  const eq = createPlacedMatrixEquation(0, [0, 0], 'projective-flow');
  // Widen clip radius past the projective horizon x = -1 / 0.18 ≈ -5.556
  eq.clipRadius = 10;
  const compiled = getAlgebraBackend(eq.algebra).compileMatrix3x3(eq.matrix);
  const contours = extractEquationContours(
    eq,
    compiled,
    {},
    { minX: -10, maxX: 10, minY: -10, maxY: 10 },
    48,
    48
  );

  const horizonX = -1 / 0.18;
  const horizonCrossingFolds = contours.foldSegments.filter((s) => {
    const crosses = (s.x0 - horizonX) * (s.x1 - horizonX) <= 0;
    const nearHorizon =
      Math.abs(s.x0 - horizonX) < 0.45 && Math.abs(s.x1 - horizonX) < 0.45;
    return crosses || nearHorizon;
  });
  assert.equal(
    horizonCrossingFolds.length,
    0,
    `expected no fake fold segments along horizon x=${horizonX.toFixed(2)}, got ${horizonCrossingFolds.length}`
  );
});

test('SVG export omits behind-horizon points and produces no -10000 fallback artifacts under projective view tilt', () => {
  const graph = createCatastropheLabGraph('cusp-fold');
  const eq = createPlacedMatrixEquation(0, [0, 0], 'vortex');
  // Projective tilt whose horizon x = -1 / 0.4 = -2.5 cuts right through [-4, 4]
  const tiltMat: Mat3RowMajor = [1, 0, 0, 0, 1, 0, 0.4, 0, 1];
  const tiltInv = invertMat3(tiltMat);
  assert.ok(tiltInv !== null);

  const svgResult = exportCatastropheLabSvg({
    width: 800,
    height: 600,
    transparentBackground: false,
    detail: 'fast',
    colorMode: 'theme',
    strokeScale: 1,
    theme: getPaletteTheme('obsidian'),
    graph,
    controlCenter: [0, 0],
    orthoScale: 4,
    gridDensity: 1.5,
    axisDomains: createBlankAxisDomains(),
    metricState: createDefaultMetricState(),
    targetGrid: createTargetVectorGrid(),
    particles: [
      {
        id: 1,
        x: -3.5,
        y: 0.2,
        vx: -1,
        vy: 0,
        universeIdx: 0,
        crossings: 0,
        age: 1,
        insideMouthKey: null,
        lastCrossAge: -1,
        trail: [
          { x: 1.0, y: 0.2, universeIdx: 0 },
          { x: -1.5, y: 0.2, universeIdx: 0 },
          { x: -3.5, y: 0.2, universeIdx: 0 },
        ],
      },
    ],
    viewProj: tiltMat,
    viewProjInv: tiltInv.inv,
    matrixEquations: [eq],
    mathParameterValues: {},
    maxSteps: 40,
    maxCrossings: 4,
    layers: {
      phaseRegimes: true,
      cartesianGrid: true,
      bifurcationFolds: true,
      displacementVectors: true,
      forceVectors: true,
      metricRings: false,
      calcBoundary: true,
      generatorOutlines: true,
      paintedField: false,
      particles: true,
      matrixEquations: true,
      axisRulers: false,
    },
  });

  assert.equal(
    svgResult.svg.includes('-10000'),
    false,
    'SVG export must never emit -10000 behind-horizon fallback coordinates'
  );
  assert.equal(
    svgResult.svg.includes('NaN'),
    false,
    'SVG export must never emit NaN coordinates'
  );
});

test('typing cos(b) incrementally in View Projection never turns cos into a parameter or poisons _evalScope', () => {
  const keystrokes = ['c', 'co', 'cos', 'cos(', 'cos(b', 'cos(b)'];
  let params = syncMathParameters([], ['a']);

  for (const typed of keystrokes) {
    const entries: Matrix3x3Exprs = [
      ['1', '0', '0'],
      [typed, '1', '0'],
      ['0', '0', '1'],
    ];
    const compiled = compileViewProjection(entries);
    // Built-in math function name "cos" must never be discovered as a free parameter
    assert.equal(compiled.symbols.includes('cos'), false);
    params = syncMathParameters(params, compiled.symbols);
    assert.equal(
      params.some((p) => p.name === 'cos'),
      false,
      `syncMathParameters must not create a "cos" slider on keystroke "${typed}"`
    );

    const paramMap: Record<string, number> = {};
    for (const p of params) paramMap[p.name] = p.value;
    // Also simulate a legacy/stale params object containing { cos: 1 }
    const evaluated = evaluateViewProjection(compiled, { ...paramMap, cos: 1 });

    if (typed === 'cos(b)') {
      assert.equal(evaluated.hasErrors, false, `cos(b) should evaluate cleanly, got ${evaluated.errors[3]}`);
      assert.equal(evaluated.errors[3], null);
      assert.ok(Math.abs(evaluated.rawMat[3] - Math.cos(paramMap.b)) < 1e-12);
    }
  }
});



