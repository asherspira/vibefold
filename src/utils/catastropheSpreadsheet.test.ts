import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createPlacedMatrixEquation,
  getAlgebraBackend,
  type Matrix3x3Exprs,
} from './catastropheEquations.ts';
import { createTargetVectorGrid } from './catastropheSolver.ts';
import {
  csvEscapeCell,
  formatMatrix3x3NestedString,
  parseMatrix3x3NestedString,
  rowsToDelimitedText,
  sampleVectorFieldTable,
  vectorFieldTableToCsv,
  vectorFieldTableToTsv,
} from './catastropheSpreadsheet.ts';
import { createCatastropheLabGraph } from './wormholeMultiverse.ts';
import type { ControlAxisDomains } from './catastropheDomain.ts';

const SAMPLE_DOMAINS: ControlAxisDomains = {
  x: { label: 'Cash Rate', unit: '%', min: 0, max: 8, decimals: 2 },
  y: { label: 'Credit Flow', unit: 'bn', min: -40, max: 40, decimals: 1 },
};

test('formatMatrix3x3NestedString and parseMatrix3x3NestedString round-trip with nested function commas', () => {
  const original: Matrix3x3Exprs = [
    ['-0.6*x', 'max(x, y)', '0.35*cos(a)'],
    ['atan2(y, x)', '-0.75', '0.4*sin(x)'],
    ['0', '0', '1'],
  ];
  const formatted = formatMatrix3x3NestedString(original);
  assert.equal(
    formatted,
    '[[-0.6*x, max(x, y), 0.35*cos(a)], [atan2(y, x), -0.75, 0.4*sin(x)], [0, 0, 1]]'
  );

  const parsed = parseMatrix3x3NestedString(formatted);
  assert.equal(parsed.error, null);
  assert.deepEqual(parsed.matrix, original);

  // Semicolon row shorthand is also accepted
  const semi = parseMatrix3x3NestedString('[1, 0, 0; 0, 1, 0; 0, 0, 1]');
  assert.equal(semi.error, null);
  assert.deepEqual(semi.matrix, [
    ['1', '0', '0'],
    ['0', '1', '0'],
    ['0', '0', '1'],
  ]);

  // Invalid dimensions and unbalanced brackets produce clear errors
  assert.ok(parseMatrix3x3NestedString('[[1, 0], [0, 1]]').error);
  assert.ok(parseMatrix3x3NestedString('[[1, 0, 0], [0, 1], [0, 0, 1]]').error);
  assert.ok(parseMatrix3x3NestedString('[[1, 0, 0], [0, 1, 0], [0, 0, 1]').error);
});

test('sampleVectorFieldTable exports painted vector cells with location keys and vector components', () => {
  const graph = createCatastropheLabGraph('cusp-fold');
  const targetGrid = createTargetVectorGrid();
  const ix = 10;
  const iy = 12;
  const x = targetGrid.simMin + (ix + 0.5) * targetGrid.cellSize;
  const y = targetGrid.simMin + (iy + 0.5) * targetGrid.cellSize;
  targetGrid.cells.set(`${ix},${iy}`, {
    ix,
    iy,
    x,
    y,
    vx: 1.5,
    vy: -2.0,
    weight: 0.85,
    inBounds: true,
  });

  const table = sampleVectorFieldTable({
    sourceId: 'painted',
    graph,
    targetGrid,
    matrixEquations: [],
    compiledEquations: new Map(),
    mathParamValues: {},
    particleForceSource: 'combined',
    axisDomains: SAMPLE_DOMAINS,
    controlCenter: [0, 0],
    orthoScale: 4,
    viewportAspect: 1.5,
    boundsMode: 'calc-bounds',
    resolution: 10,
    paintedOnly: true,
  });

  assert.equal(table.rows.length, 1);
  assert.equal(table.rows[0].ix, ix);
  assert.equal(table.rows[0].iy, iy);
  assert.equal(table.rows[0].vx, 1.5);
  assert.equal(table.rows[0].vy, -2.0);
  assert.ok(Math.abs(table.rows[0].magnitude - 2.5) < 1e-6);

  // Location keys come first, followed by vector components
  const headers = table.columns.map((c) => c.key);
  assert.deepEqual(headers.slice(0, 6), ['ix', 'iy', 'simX', 'simY', 'adjX', 'adjY']);
  assert.deepEqual(headers.slice(6, 10), ['vx', 'vy', 'magnitude', 'angleDeg']);

  const csv = vectorFieldTableToCsv(table);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('ix,iy,sim_x,sim_y,'));

  const tsv = vectorFieldTableToTsv(table);
  assert.equal(tsv.split('\n').length, 2);
  assert.ok(tsv.includes('\t'));
});

test('sampleVectorFieldTable samples local-force, base-flow, combined, and matrix equation fields', () => {
  const graph = createCatastropheLabGraph('cusp-fold');
  const targetGrid = createTargetVectorGrid();
  const vortex = createPlacedMatrixEquation(0, [0, 0], 'vortex', { glyph: 'Ω' });
  const compiledMap = new Map([
    [vortex.id, getAlgebraBackend(vortex.algebra).compileMatrix3x3(vortex.matrix)],
  ]);

  const baseOpts = {
    graph,
    targetGrid,
    matrixEquations: [vortex],
    compiledEquations: compiledMap,
    mathParamValues: {},
    particleForceSource: 'combined' as const,
    axisDomains: SAMPLE_DOMAINS,
    controlCenter: [0, 0] as const,
    orthoScale: 4,
    viewportAspect: 1.5,
    boundsMode: 'calc-bounds' as const,
    resolution: 4,
  };

  const localForce = sampleVectorFieldTable({ ...baseOpts, sourceId: 'local-force' });
  assert.equal(localForce.rows.length, 16);
  assert.ok(localForce.rows.some((r) => r.magnitude > 0));

  const baseFlow = sampleVectorFieldTable({ ...baseOpts, sourceId: 'base-flow' });
  assert.equal(baseFlow.rows.length, 16);
  assert.ok(baseFlow.columns.some((c) => c.key === 'regime'));

  const combined = sampleVectorFieldTable({ ...baseOpts, sourceId: 'combined' });
  assert.equal(combined.rows.length, 16);

  const matrixField = sampleVectorFieldTable({
    ...baseOpts,
    sourceId: `matrix:${vortex.id}`,
  });
  assert.equal(matrixField.rows.length, 16);
  assert.ok(matrixField.columns.some((c) => c.key === 'homogeneousW'));
  // Vortex matrix [[0, -1, 0], [1, 0, 0], [0, 0, 1]] has vx = -ly, vy = lx
  const sample = matrixField.rows[0];
  assert.ok(Math.abs(sample.vx - -(sample.localY ?? 0)) < 1e-6);
  assert.ok(Math.abs(sample.vy - (sample.localX ?? 0)) < 1e-6);
});

test('csvEscapeCell and rowsToDelimitedText handle commas, quotes, and newlines', () => {
  assert.equal(csvEscapeCell('plain'), 'plain');
  assert.equal(csvEscapeCell('[[1, 0, 0], [0, 1, 0], [0, 0, 1]]'), '"[[1, 0, 0], [0, 1, 0], [0, 0, 1]]"');
  assert.equal(csvEscapeCell('say "hi"'), '"say ""hi"""');
  const csv = rowsToDelimitedText(['a', 'b'], [['x,y', 42]], ',');
  assert.equal(csv, 'a,b\n"x,y",42');
});
