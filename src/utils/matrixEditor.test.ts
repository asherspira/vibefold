import test from 'node:test';
import assert from 'node:assert/strict';

import { evaluateMatrixCell, formatMatrixNumber } from './matrixEditor/cellEval.ts';
import {
  formatMatrixTextBlock,
  parseMatrixBlockUnconstrained,
  parseMatrixTextBlock,
} from './matrixEditor/textBlock.ts';
import {
  combineOuterProductTerms,
  computeMatrixRank,
  computeMatrixSvd,
  computeRank1Approximation,
  decomposeMatrixToOuterProducts,
  simplifyProductExpr,
} from './matrixEditor/outerProduct.ts';
import {
  computeConditionalProbability,
  computeProbabilityStats,
  matrixToBipartiteGraph,
  normalizeToJointDistribution,
} from './matrixEditor/matrixGraph.ts';
import { MATH3MA_PRESETS, embedPresetIn3x3 } from './matrixEditor/presets.ts';
import {
  checkInvertCapability,
  computeDeterminantNumeric,
  computeMatrixPreviewStats,
  computeTraceNumeric,
  createIdentityExprs,
  createZeroExprs,
  invertNumericMatrixExprs,
  negateMatrixExprs,
  transposeMatrixExprs,
} from './matrixEditor/ops.ts';
import {
  getDefaultAxisLabels,
  getPersistedAxisLabels,
  labelsDifferFromDefaults,
  resolveAxisLabels,
  sanitizeAxisLabel,
  sanitizeImportedAxisLabels,
} from './matrixEditor/labels.ts';
import type { ControlAxisDomains } from './catastropheDomain.ts';
import { DEFAULT_CATASTROPHE_ARROWHEADS } from './catastropheArrowheads.ts';
import { createDefaultMetricState } from './catastropheMetric.ts';
import { createTargetVectorGrid } from './catastropheSolver.ts';
import {
  createDefaultViewProjectionState,
  createPlacedMatrixEquation,
} from './catastropheEquations.ts';
import { createCatastropheLabGraph } from './wormholeMultiverse.ts';
import {
  parseCatastropheLabSceneJson,
  serializeCatastropheLabScene,
} from './sceneExportJson.ts';

const EQ_CTX = { allowCoords: true, params: { a: 0.5, b: 2 } };
const VP_CTX = { allowCoords: false, params: { a: 0.5, b: 2 } };
const DIMS_3X3 = { rows: 3, cols: 3 };

// ---------------------------------------------------------------------------
// 1. textBlock tests (§9.2)
// ---------------------------------------------------------------------------

test('textBlock parses aligned blocks, tabs, brackets, pipes, parens with spaces, CSV, LaTeX, and Unicode minus', () => {
  const aligned = [
    ' cos(a)  -sin(a)  0',
    ' sin(a)   cos(a)  0',
    '      0        0  1',
  ].join('\n');
  const r1 = parseMatrixTextBlock(aligned, DIMS_3X3, VP_CTX);
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.cells, [
    ['cos(a)', '-sin(a)', '0'],
    ['sin(a)', 'cos(a)', '0'],
    ['0', '0', '1'],
  ]);

  // Tabs, brackets, pipes, parenthesized expressions with spaces, max(a, b), Unicode minus
  const mixed = [
    '| (1 + a)\t sin( pi/4 )   max(a, b) |',
    '[ −1, 0, 1/3 ],',
    '(0, 0, 1);',
  ].join('\n');
  const r2 = parseMatrixTextBlock(mixed, DIMS_3X3, VP_CTX);
  assert.equal(r2.ok, true);
  assert.deepEqual(r2.cells, [
    ['(1 + a)', 'sin( pi/4 )', 'max(a, b)'],
    ['-1', '0', '1/3'],
    ['0', '0', '1'],
  ]);

  // LaTeX bmatrix convenience form
  const latex = '\\begin{bmatrix} 1 & 0 & 0 \\\\ 0 & 2 & 0 \\\\ 0 & 0 & 1 \\end{bmatrix}';
  const r3 = parseMatrixTextBlock(latex, DIMS_3X3, VP_CTX);
  assert.equal(r3.ok, true);
  assert.deepEqual(r3.cells, [
    ['1', '0', '0'],
    ['0', '2', '0'],
    ['0', '0', '1'],
  ]);

  // Align produces equal column widths and round-trips through parse
  const formatted = formatMatrixTextBlock(r1.cells!);
  const formattedLines = formatted.split('\n');
  assert.equal(formattedLines.length, 3);
  assert.equal(formattedLines[0].length, formattedLines[1].length);
  assert.equal(formattedLines[1].length, formattedLines[2].length);
  const roundTrip = parseMatrixTextBlock(formatted, DIMS_3X3, VP_CTX);
  assert.equal(roundTrip.ok, true);
  assert.deepEqual(roundTrip.cells, r1.cells);

  // Space-separated parenthesized rows like (1 0 0) and ((1 + a) -sin(a) 0)
  const parenSpace = [
    '(1 0 0)',
    '(cos(a) -sin(a) 0)',
    '((1 + a) 0 1)',
  ].join('\n');
  const r4 = parseMatrixTextBlock(parenSpace, DIMS_3X3, VP_CTX);
  assert.equal(r4.ok, true);
  assert.deepEqual(r4.cells, [
    ['1', '0', '0'],
    ['cos(a)', '-sin(a)', '0'],
    ['(1 + a)', '0', '1'],
  ]);

  // Single parenthesized arithmetic expression `(1 + a)` is NOT split into 3 tokens
  const singleExpr = parseMatrixBlockUnconstrained('(1 + a)');
  assert.deepEqual(singleExpr, [['(1 + a)']]);
});

test('textBlock reports row/col counts, interior blank lines, cell errors, and View Projection x/y rejections', () => {
  const wrongRows = '1 0 0\n0 1 0';
  const r1 = parseMatrixTextBlock(wrongRows, DIMS_3X3, VP_CTX);
  assert.equal(r1.ok, false);
  assert.equal(r1.rowCount, 2);
  assert.ok(r1.errors.some((e) => e.message.includes('Expected 3 rows, found 2')));

  const wrongCols = '1 0 0\n0 1 2 3\n0 0 1';
  const r2 = parseMatrixTextBlock(wrongCols, DIMS_3X3, VP_CTX);
  assert.equal(r2.ok, false);
  assert.ok(r2.errors.some((e) => e.message.includes('Row 2 has 4 entries, expected 3') && e.line === 2));

  const interiorBlank = '1 0 0\n\n0 1 0\n0 0 1';
  const r3 = parseMatrixTextBlock(interiorBlank, DIMS_3X3, VP_CTX);
  assert.equal(r3.ok, false);
  assert.ok(r3.errors.some((e) => e.message.includes('Blank line') && e.line === 2));

  const vpWithCoord = 'x 0 0\n0 1 0\n0 0 1';
  const r4 = parseMatrixTextBlock(vpWithCoord, DIMS_3X3, VP_CTX);
  assert.equal(r4.ok, false);
  assert.ok(r4.errors.some((e) => e.row === 0 && e.col === 0));

  // Same matrix is valid in Placed Matrix Equation mode where allowCoords is true
  const r5 = parseMatrixTextBlock(vpWithCoord, DIMS_3X3, EQ_CTX);
  assert.equal(r5.ok, true);

  // Unconstrained paste block helper
  const pasted = parseMatrixBlockUnconstrained('2, 3\n4, 5');
  assert.deepEqual(pasted, [
    ['2', '3'],
    ['4', '5'],
  ]);
});

// ---------------------------------------------------------------------------
// 2. outerProduct & SVD tests (§9.2)
// ---------------------------------------------------------------------------

test('outerProduct computes u v^T, simplifies expressions, sums terms, and detects rank accurately', () => {
  assert.equal(simplifyProductExpr('0', 'cos(a)'), '0');
  assert.equal(simplifyProductExpr('1', 'cos(a)'), 'cos(a)');
  assert.equal(simplifyProductExpr('-1', 'cos(a)'), '-cos(a)');
  assert.equal(simplifyProductExpr('2', '0.5'), '1');

  const m1 = combineOuterProductTerms(
    [{ id: 't1', u: ['1', '0', '0.5'], v: ['2', '0', '0.5'] }],
    DIMS_3X3
  );
  assert.deepEqual(m1, [
    ['2', '0', '0.5'],
    ['0', '0', '0'],
    ['1', '0', '0.25'],
  ]);

  const mSum = combineOuterProductTerms(
    [
      { id: 't1', u: ['1', '0', '0'], v: ['1', '0', '0'] },
      { id: 't2', u: ['0', '1', '0'], v: ['0', '1', '0'] },
    ],
    DIMS_3X3
  );
  assert.deepEqual(mSum, [
    ['1', '0', '0'],
    ['0', '1', '0'],
    ['0', '0', '0'],
  ]);

  // Rank detection: Identity (3), 2D planar rotation embedded with zero z-row (2), rank-1 (1), zero (0)
  assert.equal(
    computeMatrixRank([
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]),
    3
  );
  const theta = 0.7;
  assert.equal(
    computeMatrixRank([
      [Math.cos(theta), -Math.sin(theta), 0],
      [Math.sin(theta), Math.cos(theta), 0],
      [0, 0, 0],
    ]),
    2
  );
  assert.equal(
    computeMatrixRank([
      [2, 0, 1],
      [0, 0, 0],
      [1, 0, 0.5],
    ]),
    1
  );
  assert.equal(
    computeMatrixRank([
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ]),
    0
  );
});

test('outerProduct SVD reconstructs general 3x3 matrices within 1e-9 and matches exact Frobenius rank-1 error', () => {
  const testMatrices = [
    [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    [
      [0.8, -0.6, 0.4],
      [0.6, 0.8, -0.2],
      [0, 0, 1],
    ],
    [
      [-1, 2, 0],
      [4, -3, 0],
      [1, 2, 0],
    ],
  ];

  for (const M of testMatrices) {
    const svd = computeMatrixSvd(M);
    // Reconstruct M = Σ sigma_k a_k b_k^T directly from SVD vectors
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let k = 0; k < svd.rank; k++) {
          sum += svd.singularValues[k] * svd.leftVectors[k][r] * svd.rightVectors[k][c];
        }
        assert.ok(
          Math.abs(sum - M[r][c]) < 1e-9,
          `SVD reconstruction mismatch at (${r},${c}): got ${sum}, expected ${M[r][c]}`
        );
      }
    }

    // Verify decomposeMatrixToOuterProducts returns `rank` terms
    const decomp = decomposeMatrixToOuterProducts(M);
    assert.equal(decomp.terms.length, svd.rank);

    // Verify rank-1 approximation Frobenius error equals sqrt(sigma_2^2 + sigma_3^2)
    const approx = computeRank1Approximation(M);
    let actualFrobSq = 0;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const diff = M[r][c] - approx.numericMatrix[r][c];
        actualFrobSq += diff * diff;
      }
    }
    const expectedFrob = Math.sqrt(
      (svd.singularValues[1] ?? 0) ** 2 + (svd.singularValues[2] ?? 0) ** 2
    );
    assert.ok(Math.abs(approx.frobeniusError - expectedFrob) < 1e-9);
    assert.ok(Math.abs(Math.sqrt(actualFrobSq) - expectedFrob) < 1e-9);
  }
});

test('outerProduct factors clean rank-1 matrices and diagonal terms without sqrt rounding drift', () => {
  const rank1Clean = [
    [2, 0, 1],
    [0, 0, 0],
    [1, 0, 0.5],
  ];
  const d1 = decomposeMatrixToOuterProducts(rank1Clean);
  assert.equal(d1.rank, 1);
  assert.equal(d1.terms.length, 1);
  assert.deepEqual(combineOuterProductTerms(d1.terms, DIMS_3X3), [
    ['2', '0', '1'],
    ['0', '0', '0'],
    ['1', '0', '0.5'],
  ]);

  const rank1Int = [
    [1, 2, 3],
    [2, 4, 6],
    [3, 6, 9],
  ];
  const d2 = decomposeMatrixToOuterProducts(rank1Int);
  assert.equal(d2.rank, 1);
  assert.deepEqual(combineOuterProductTerms(d2.terms, DIMS_3X3), [
    ['1', '2', '3'],
    ['2', '4', '6'],
    ['3', '6', '9'],
  ]);

  const diag = [
    [2, 0, 0],
    [0, 3, 0],
    [0, 0, 5],
  ];
  const d3 = decomposeMatrixToOuterProducts(diag);
  assert.equal(d3.rank, 3);
  assert.deepEqual(combineOuterProductTerms(d3.terms, DIMS_3X3), [
    ['2', '0', '0'],
    ['0', '3', '0'],
    ['0', '0', '5'],
  ]);
});

// ---------------------------------------------------------------------------
// 3. matrixGraph & Probability tests (§9.2)
// ---------------------------------------------------------------------------

test('matrixGraph omits zero edges, computes Math3ma joint marginals and p(x3 | y2) = 2/3, stochastic flags, and normalization', () => {
  const jointPreset = MATH3MA_PRESETS.find((p) => p.id === 'joint-probability')!;
  assert.ok(jointPreset);

  const graph = matrixToBipartiteGraph(jointPreset.entries, jointPreset.labels, EQ_CTX);
  // 3×2 has 6 entries, 2 are zeros -> 4 active edges, 2 ghost edges
  assert.equal(graph.edges.length, 4);
  assert.equal(graph.ghostEdges.length, 2);
  assert.ok(graph.edges.every((e) => !e.isZero));

  const prob = computeProbabilityStats(jointPreset.entries, EQ_CTX);
  assert.equal(prob.isJointDistribution, true);
  assert.equal(prob.jointIssues.length, 0);

  // Row marginals p(x) = 1/8, 5/8, 1/4
  assert.ok(Math.abs((prob.rowMarginals[0] ?? 0) - 1 / 8) < 1e-12);
  assert.ok(Math.abs((prob.rowMarginals[1] ?? 0) - 5 / 8) < 1e-12);
  assert.ok(Math.abs((prob.rowMarginals[2] ?? 0) - 1 / 4) < 1e-12);

  // Col marginals p(y) = 5/8, 3/8
  assert.ok(Math.abs((prob.colMarginals[0] ?? 0) - 5 / 8) < 1e-12);
  assert.ok(Math.abs((prob.colMarginals[1] ?? 0) - 3 / 8) < 1e-12);

  // Conditional p(x3 | y2) = (1/4) / (3/8) = 2/3
  const cond = computeConditionalProbability(
    jointPreset.entries,
    jointPreset.labels,
    EQ_CTX,
    2,
    1,
    'col'
  );
  assert.ok(cond.value !== null && Math.abs(cond.value - 2 / 3) < 1e-12);

  // Column-stochastic vs Row-stochastic detection
  const colStoch = [
    ['0.2', '0.5', '0'],
    ['0.8', '0.5', '0'],
    ['0', '0', '1'],
  ];
  const colStats = computeProbabilityStats(colStoch, EQ_CTX);
  assert.equal(colStats.isColumnStochastic, true);
  assert.equal(colStats.isRowStochastic, false);

  const rowStoch = [
    ['0.2', '0.8', '0'],
    ['0.5', '0.5', '0'],
    ['0', '0', '1'],
  ];
  const rowStats = computeProbabilityStats(rowStoch, EQ_CTX);
  assert.equal(rowStats.isRowStochastic, true);
  assert.equal(rowStats.isColumnStochastic, false);

  // Normalization to joint distribution
  const unnormalized = [
    ['1', '1', '0'],
    ['2', '0', '0'],
    ['0', '0', '0'],
  ];
  const normRes = normalizeToJointDistribution(unnormalized, EQ_CTX);
  assert.equal(normRes.ok, true);
  if (normRes.ok) {
    const afterStats = computeProbabilityStats(normRes.cells, EQ_CTX);
    assert.equal(afterStats.isJointDistribution, true);
  }

  // Refuses negative normalization
  const withNeg = [
    ['-1', '2', '0'],
    ['0', '1', '0'],
    ['0', '0', '1'],
  ];
  const negRes = normalizeToJointDistribution(withNeg, EQ_CTX);
  assert.equal(negRes.ok, false);
});

// ---------------------------------------------------------------------------
// 4. presets tests (§9.2)
// ---------------------------------------------------------------------------

test('presets match Math3ma table and zero-pad 3x2 and 2x2 matrices into 3x3', () => {
  assert.equal(MATH3MA_PRESETS.length, 7);
  const hostDefaults = getDefaultAxisLabels('matrix-equation', DIMS_3X3);

  // 3×2 preset -> zero third column, third col label from host default ('1')
  const opening = MATH3MA_PRESETS.find((p) => p.id === 'every-matrix-is-a-graph')!;
  assert.deepEqual(opening.nativeDims, { rows: 3, cols: 2 });
  const emb32 = embedPresetIn3x3(opening, hostDefaults);
  assert.deepEqual(emb32.cells, [
    ['-1', '0', '0'],
    ['4', '-3', '0'],
    ['0', '2', '0'],
  ]);
  assert.deepEqual(emb32.paddedRows, []);
  assert.deepEqual(emb32.paddedCols, [2]);
  assert.deepEqual(emb32.labels.cols, ['y₁', 'y₂', '1']);

  // 2×2 preset N -> zero third column AND zero third row
  const multN = MATH3MA_PRESETS.find((p) => p.id === 'multiplication-paths-n')!;
  assert.deepEqual(multN.nativeDims, { rows: 2, cols: 2 });
  const emb22 = embedPresetIn3x3(multN, hostDefaults);
  assert.deepEqual(emb22.cells, [
    ['5', '1', '0'],
    ['-7', '-1', '0'],
    ['0', '0', '0'],
  ]);
  assert.deepEqual(emb22.paddedRows, [2]);
  assert.deepEqual(emb22.paddedCols, [2]);
  assert.deepEqual(emb22.labels.rows, ['y₁', 'y₂', 'w']);
  assert.deepEqual(emb22.labels.cols, ['z₁', 'z₂', '1']);

  // 3×3 symmetric preset -> direct load, no padding
  const sym = MATH3MA_PRESETS.find((p) => p.id === 'symmetric-pattern')!;
  assert.deepEqual(sym.nativeDims, { rows: 3, cols: 3 });
  const emb33 = embedPresetIn3x3(sym, hostDefaults);
  assert.deepEqual(emb33.paddedRows, []);
  assert.deepEqual(emb33.paddedCols, []);
  assert.deepEqual(emb33.cells, sym.entries);
});

// ---------------------------------------------------------------------------
// 5. ops tests (§9.2)
// ---------------------------------------------------------------------------

test('ops handles identity, zero, transpose, negate, det, trace, and numeric/symbolic/singular invert', () => {
  assert.deepEqual(createIdentityExprs(DIMS_3X3), [
    ['1', '0', '0'],
    ['0', '1', '0'],
    ['0', '0', '1'],
  ]);
  assert.deepEqual(createZeroExprs(DIMS_3X3), [
    ['0', '0', '0'],
    ['0', '0', '0'],
    ['0', '0', '0'],
  ]);

  const sample = [
    ['1', '2', '3'],
    ['0', '4', '5'],
    ['0', '0', '2'],
  ];
  assert.deepEqual(transposeMatrixExprs(sample), [
    ['1', '0', '0'],
    ['2', '4', '0'],
    ['3', '5', '2'],
  ]);
  assert.deepEqual(negateMatrixExprs([['1', '-cos(a)', '0']]), [['-1', 'cos(a)', '0']]);

  assert.equal(
    computeDeterminantNumeric([
      [1, 2, 3],
      [0, 4, 5],
      [0, 0, 2],
    ]),
    8
  );
  assert.equal(
    computeTraceNumeric([
      [1, 2, 3],
      [0, 4, 5],
      [0, 0, 2],
    ]),
    7
  );

  // Invert numeric invertible matrix
  const invRes = invertNumericMatrixExprs(sample, VP_CTX);
  assert.equal(invRes.ok, true);
  if (invRes.ok) {
    assert.equal(invRes.cells[0][0], '1');
    assert.equal(invRes.cells[1][1], '0.25');
    assert.equal(invRes.cells[2][2], '0.5');
  }

  // Refuse singular matrix
  const singular = [
    ['1', '2', '0'],
    ['2', '4', '0'],
    ['0', '0', '0'],
  ];
  assert.equal(checkInvertCapability(singular, VP_CTX).canInvert, false);
  assert.equal(invertNumericMatrixExprs(singular, VP_CTX).ok, false);

  // Refuse symbolic matrix
  const symbolic = [
    ['cos(a)', '-sin(a)', '0'],
    ['sin(a)', 'cos(a)', '0'],
    ['0', '0', '1'],
  ];
  const symCap = checkInvertCapability(symbolic, VP_CTX);
  assert.equal(symCap.canInvert, false);
  assert.ok(symCap.reason?.includes('symbolic'));

  // Preview stats formatting
  const stats = computeMatrixPreviewStats(sample, VP_CTX);
  assert.equal(stats.det, 8);
  assert.equal(stats.trace, 7);
  assert.equal(stats.rank, 3);
  assert.equal(formatMatrixNumber(-0), '0');
  assert.equal(evaluateMatrixCell('1/3', VP_CTX).kind, 'number');
});

// ---------------------------------------------------------------------------
// 6. labels & Scene JSON persistence tests (§9.2 & §7.4.1)
// ---------------------------------------------------------------------------

test('labels supply host defaults, sanitize custom labels, and omit defaults independently', () => {
  const vpDef = getDefaultAxisLabels('view-projection');
  assert.deepEqual(vpDef, { rows: ['x′', 'y′', 'w′'], cols: ['wx', 'wy', '1'] });

  const eqDef = getDefaultAxisLabels('matrix-equation');
  assert.deepEqual(eqDef, { rows: ['u', 'v', 'w'], cols: ['x', 'y', '1'] });

  assert.equal(sanitizeAxisLabel('   ', 'u'), 'u');
  assert.equal(sanitizeAxisLabel('VeryLongCustomLabelName', 'u'), 'VeryLongCust');
  assert.equal(sanitizeImportedAxisLabels(['Sunny', 'Rainy'], 3), undefined);
  assert.equal(sanitizeImportedAxisLabels(['Sunny', '', 'Cloudy'], 3), undefined);
  assert.deepEqual(sanitizeImportedAxisLabels([' Sunny ', 'Rainy', 'Cloudy'], 3), [
    'Sunny',
    'Rainy',
    'Cloudy',
  ]);

  assert.equal(labelsDifferFromDefaults(eqDef.rows, eqDef.rows), false);
  assert.equal(labelsDifferFromDefaults(['Sunny', 'Rainy', 'Cloudy'], eqDef.rows), true);

  // Only colLabels customized -> rowLabels omitted
  const partial = getPersistedAxisLabels('matrix-equation', eqDef.rows, [
    'Sunny',
    'Rainy',
    'Cloudy',
  ]);
  assert.equal(partial.rowLabels, undefined);
  assert.deepEqual(partial.colLabels, ['Sunny', 'Rainy', 'Cloudy']);

  // Fallback resolution
  const resolved = resolveAxisLabels('matrix-equation', DIMS_3X3, undefined, [
    'Sunny',
    ' ',
    'Cloudy',
  ]);
  assert.deepEqual(resolved.rows, eqDef.rows);
  assert.deepEqual(resolved.cols, ['Sunny', 'y', 'Cloudy']);
});

test('scene JSON omits default labels, round-trips custom labels, and defensively ignores malformed labels', () => {
  const graph = createCatastropheLabGraph('cusp-fold');
  const targetGrid = createTargetVectorGrid();
  const axisDomains: ControlAxisDomains = {
    x: { label: 'X', unit: '', min: -4, max: 4, decimals: 2 },
    y: { label: 'Y', unit: '', min: -4, max: 4, decimals: 2 },
  };
  const baseInput = {
    exportedAt: '2026-12-21T00:00:00.000Z',
    theme: { paletteId: 'midnight-lab', paletteName: 'Midnight Lab', isDark: true },
    activePreset: 'cusp-fold' as const,
    graph,
    selectedGeneratorId: graph.wormholes[0]?.id ?? null,
    controlCenter: [0, 0] as [number, number],
    orthoScale: 5,
    gridDensity: 14,
    axisDomains,
    layers: {
      cartesianGrid: true,
      displacementVectors: true,
      forceVectors: true,
      bifurcationFolds: true,
      phaseRegimes: true,
      calcBoundary: true,
    },
    arrowheadStyles: { ...DEFAULT_CATASTROPHE_ARROWHEADS },
    interactionMode: 'pan' as const,
    metricState: createDefaultMetricState(),
    isometricEnabled: false,
    isoLayerVisible: [true, true, true, true, true],
    brush: { radius: 0.75, strength: 1, falloff: 'parabolic' as const },
    solver: {
      seedMode: 'optimize-existing' as const,
      pace: 'fast' as const,
      isSolving: false,
      fitError: null,
      evaluations: 0,
    },
    targetGrid,
    particles: { running: false, speed: 1, damping: 0.75, items: [] },
    telemetry: {
      hudOpen: false,
      stickyCursor: false,
      cursorSimCoords: [0, 0] as [number, number],
      sample: null,
    },
  };

  // 1. Default labels must be omitted from exported JSON
  const defaultVp = createDefaultViewProjectionState();
  const defaultEq = createPlacedMatrixEquation(0, [0, 0], 'vortex');
  const defaultJson = serializeCatastropheLabScene({
    ...baseInput,
    viewProjection: {
      ...defaultVp,
      rowLabels: ['x′', 'y′', 'w′'],
      colLabels: ['wx', 'wy', '1'],
    },
    matrixEquations: [
      {
        ...defaultEq,
        rowLabels: ['u', 'v', 'w'],
        colLabels: ['x', 'y', '1'],
      },
    ],
  });
  const defaultParsedRaw = JSON.parse(defaultJson);
  assert.equal('rowLabels' in defaultParsedRaw.graphingCalculator.viewProjection, false);
  assert.equal('colLabels' in defaultParsedRaw.graphingCalculator.viewProjection, false);
  assert.equal('rowLabels' in defaultParsedRaw.graphingCalculator.equations[0], false);
  assert.equal('colLabels' in defaultParsedRaw.graphingCalculator.equations[0], false);

  // 2. Custom labels (e.g. Sunny, Rainy, Cloudy) round-trip cleanly
  const customJson = serializeCatastropheLabScene({
    ...baseInput,
    viewProjection: {
      ...defaultVp,
      rowLabels: ['Out X', 'Out Y', 'Out W'],
    },
    matrixEquations: [
      {
        ...defaultEq,
        rowLabels: ['Sunny', 'Rainy', 'Cloudy'],
        colLabels: ['State A', 'State B', 'State C'],
      },
    ],
  });
  const customParsedRaw = JSON.parse(customJson);
  assert.deepEqual(customParsedRaw.graphingCalculator.viewProjection.rowLabels, [
    'Out X',
    'Out Y',
    'Out W',
  ]);
  assert.equal('colLabels' in customParsedRaw.graphingCalculator.viewProjection, false);

  const reimported = parseCatastropheLabSceneJson(customJson);
  assert.deepEqual(reimported.viewProjection.rowLabels, ['Out X', 'Out Y', 'Out W']);
  assert.equal(reimported.viewProjection.colLabels, undefined);
  assert.deepEqual(reimported.matrixEquations[0].rowLabels, ['Sunny', 'Rainy', 'Cloudy']);
  assert.deepEqual(reimported.matrixEquations[0].colLabels, ['State A', 'State B', 'State C']);

  // 3. Malformed imported label arrays fall back to defaults (undefined)
  const malformedRaw = JSON.parse(customJson);
  malformedRaw.graphingCalculator.viewProjection.rowLabels = ['OnlyTwo', 'Items'];
  malformedRaw.graphingCalculator.equations[0].rowLabels = ['Good', '', 'Bad'];
  malformedRaw.graphingCalculator.equations[0].colLabels = [1, 2, 3];
  const parsedMalformed = parseCatastropheLabSceneJson(JSON.stringify(malformedRaw));
  assert.equal(parsedMalformed.viewProjection.rowLabels, undefined);
  assert.equal(parsedMalformed.matrixEquations[0].rowLabels, undefined);
  assert.equal(parsedMalformed.matrixEquations[0].colLabels, undefined);
});
