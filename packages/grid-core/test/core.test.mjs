import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  BUILTIN_CELL_TYPES,
  MIXED,
  actionType,
  applyClippedMatrixPaste,
  booleanType,
  clampCoord,
  cleanFloat,
  colorType,
  computeDeterminant,
  computeTrace,
  createDefaultRegistry,
  createIdentityMatrix,
  createNavigationState,
  createTypeRegistry,
  createZeroMatrix,
  enumType,
  expandType,
  extractMatrixLines,
  formatCellValue,
  formatCleanNumber,
  formatColorValue,
  formatMatrixTextBlock,
  getEnumChoices,
  getSelectedRange,
  getVisibleColumns,
  hasMixedComponent,
  invertMatrix,
  isMixed,
  isNullish,
  isPrintableKey,
  matrixType,
  moveFocus,
  moveHomeEnd,
  moveTab,
  negateMatrix,
  normalizeMatrixTextInput,
  numberType,
  parseColorInput,
  parseMatrixBlockTokens,
  parseTsvBlock,
  pickerType,
  planGridPaste,
  readonlyType,
  reorderArray,
  resolveCellSchema,
  safeEquals,
  safeSerializeValue,
  serializeSelectionToTsv,
  snapToStep,
  splitMatrixRowTokens,
  stepNestedMatrixNav,
  stepPrecision,
  textType,
  thumbnailType,
  toNumericMatrix,
  toggleExpandedRow,
  transposeMatrix,
  vectorType,
} from '../src/core/index.js';

describe('symbols & MIXED sentinel', () => {
  it('detects MIXED, nullish, and nested mixed components', () => {
    assert.equal(isMixed(MIXED), true);
    assert.equal(isMixed('Multiple'), false);
    assert.equal(isNullish(null), true);
    assert.equal(isNullish(undefined), true);
    assert.equal(isNullish(0), false);
    assert.equal(hasMixedComponent(MIXED), true);
    assert.equal(hasMixedComponent([1, MIXED, 3]), true);
    assert.equal(hasMixedComponent([[1, 2], [3, MIXED]]), true);
    assert.equal(hasMixedComponent({ kind: 'rgba', r: 10, g: 20, b: 30, a: MIXED }), true);
    assert.equal(hasMixedComponent({ kind: 'rgba', r: 10, g: 20, b: 30, a: 1 }), false);
    assert.equal(hasMixedComponent(null), false);
    assert.equal(hasMixedComponent(42), false);
  });
});

describe('numberFormat (float drift & VibeFold rules)', () => {
  it('cleans -0, near-zero, and float drift cleanly', () => {
    assert.equal(Object.is(cleanFloat(-0), 0), true);
    assert.equal(cleanFloat(1e-13), 0);
    assert.equal(cleanFloat(0.1 + 0.2), 0.3);
    assert.equal(cleanFloat(NaN), NaN);
  });

  it('computes step precision and snaps without drift', () => {
    assert.equal(stepPrecision(0.05), 2);
    assert.equal(stepPrecision(1), 0);
    assert.equal(stepPrecision(1e-4), 4);
    assert.equal(stepPrecision(0), 0);
    assert.equal(snapToStep(0.30000000000000004, 0.05, 0), 0.3);
    assert.equal(snapToStep(0.37, 0.1, 0), 0.4);
    assert.equal(snapToStep(1.23, 0, 0), 1.23);
  });

  it('formats numbers with optional fixed decimals and trims default drift', () => {
    assert.equal(formatCleanNumber(-0), '0');
    assert.equal(formatCleanNumber(0.30000000000000004), '0.3');
    assert.equal(formatCleanNumber(2.0), '2');
    assert.equal(formatCleanNumber(3.14159, 2), '3.14');
    assert.equal(formatCleanNumber(2.0, 2), '2.00');
    assert.equal(formatCleanNumber(NaN), '');
  });
});

describe('matrixMath (VibeFold depth-aware paste & algebra)', () => {
  it('normalizes CRLF, NBSP, and Unicode minus', () => {
    assert.equal(normalizeMatrixTextInput('1\u00A0\u22122\r\n\u20133'), '1 -2\n-3');
  });

  it('preserves function calls like max(1, 2) as single cells when tab-delimited', () => {
    const parsed = parseMatrixBlockTokens('max(1, 2)\t7\nsin(a + b)\tcos(c)');
    assert.deepEqual(parsed, [
      ['max(1, 2)', '7'],
      ['sin(a + b)', 'cos(c)'],
    ]);
  });

  it('parses brackets, pipes, parens, CSV, MATLAB semicolons, and LaTeX bmatrix', () => {
    assert.deepEqual(parseMatrixBlockTokens('[[1, 0], [0, 1]]'), [['1', '0'], ['0', '1']]);
    assert.deepEqual(parseMatrixBlockTokens('[1 2; 3 4]'), [['1', '2'], ['3', '4']]);
    assert.deepEqual(parseMatrixBlockTokens('\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}'), [['1', '2'], ['3', '4']]);
    assert.deepEqual(parseMatrixBlockTokens('| 1 2 |\n| 3 4 |'), [['1', '2'], ['3', '4']]);
    assert.deepEqual(parseMatrixBlockTokens('(1, 2)\n(3, 4)'), [['1', '2'], ['3', '4']]);
    assert.deepEqual(parseMatrixBlockTokens('(1 2)\n(3 4)'), [['1', '2'], ['3', '4']]);
    assert.deepEqual(parseMatrixBlockTokens('[\n  [1, 2],\n  [3, 4]\n]'), [['1', '2'], ['3', '4']]);
    assert.deepEqual(extractMatrixLines('   '), []);
    assert.deepEqual(splitMatrixRowTokens(', 1, 2;').map((t) => t.text), ['1', '2']);
    assert.deepEqual(splitMatrixRowTokens('(a + b)').map((t) => t.text), ['(a + b)']);
    assert.deepEqual(splitMatrixRowTokens('[ 1 2').map((t) => t.text), ['1', '2']);
    assert.deepEqual(splitMatrixRowTokens('3 4 ]').map((t) => t.text), ['3', '4']);
  });

  it('formats compact and aligned text blocks including MIXED', () => {
    assert.equal(formatMatrixTextBlock([]), '');
    assert.equal(formatMatrixTextBlock([[1, 2], [3, MIXED]], { compact: true }), '[[1, 2], [3, Multiple]]');
    assert.equal(formatMatrixTextBlock([[1, 20], [300, 4]], { compact: false }), '  1  20\n300   4');
  });

  it('applies clipped pastes in numeric and expression modes and rejects bad numeric input', () => {
    const base = [[1, 0], [0, 1]];
    const okNum = applyClippedMatrixPaste(base, [['5', '6', '99'], ['7', '8', '99']], 0, 0, { mode: 'numeric' });
    assert.equal(okNum.ok, true);
    assert.equal(okNum.appliedCount, 4);
    assert.deepEqual(okNum.value, [[5, 6], [7, 8]]);

    assert.equal(applyClippedMatrixPaste(base, [['1,5']], 0, 0, { mode: 'numeric' }).ok, false);
    assert.equal(applyClippedMatrixPaste(base, [['abc']], 0, 0, { mode: 'numeric' }).ok, false);

    const okExpr = applyClippedMatrixPaste([['a', 'b'], ['c', 'd']], [['max(1, 2)', '7']], 1, 0, { mode: 'expression' });
    assert.equal(okExpr.ok, true);
    assert.deepEqual(okExpr.value, [['a', 'b'], ['max(1, 2)', '7']]);
  });

  it('computes identity, zero, transpose, negate, det, trace, and inverse', () => {
    assert.deepEqual(createIdentityMatrix(2, 2), [[1, 0], [0, 1]]);
    assert.deepEqual(createIdentityMatrix(2, 2, 'expression'), [['1', '0'], ['0', '1']]);
    assert.deepEqual(createZeroMatrix(2, 2), [[0, 0], [0, 0]]);
    assert.deepEqual(createZeroMatrix(2, 2, 'expression'), [['0', '0'], ['0', '0']]);
    assert.deepEqual(transposeMatrix([[1, 2, 3], [4, 5, 6]]), [[1, 4], [2, 5], [3, 6]]);
    assert.deepEqual(negateMatrix([[1, -2, MIXED], ['a + b', '-x', '-(c + d)']]), [[-1, 2, MIXED], ['-(a + b)', 'x', 'c + d']]);
    assert.deepEqual(negateMatrix([['-a + b', '3', '']]), [['-(-a + b)', '-3', '']]);

    assert.equal(toNumericMatrix([]), null);
    assert.equal(toNumericMatrix([[MIXED]]), null);
    assert.equal(toNumericMatrix([['sin(x)']]), null);
    assert.deepEqual(toNumericMatrix([['1', '2'], [3, 4]]), [[1, 2], [3, 4]]);

    assert.equal(computeDeterminant([[5]]), 5);
    assert.equal(computeDeterminant([[1, 2], [3, 4]]), -2);
    assert.equal(computeDeterminant([[0, 2, 1], [1, -2, -3], [-1, 1, 2]]), 1);
    assert.equal(computeDeterminant([[1, 2, 3], [2, 4, 6], [3, 6, 9]]), 0);
    assert.equal(computeDeterminant([[1, 2]]), null);
    assert.equal(computeTrace([[1, 2], [3, 4]]), 5);
    assert.equal(computeTrace([[1, 2]]), null);

    const inv = invertMatrix([[4, 7], [2, 6]]);
    assert.equal(inv.ok, true);
    if (inv.ok) assert.deepEqual(inv.value, [[0.6, -0.7], [-0.2, 0.4]]);

    const invExpr = invertMatrix([[2, 0], [0, 4]], 'expression');
    assert.equal(invExpr.ok, true);
    if (invExpr.ok) assert.deepEqual(invExpr.value, [['0.5', '0'], ['0', '0.25']]);

    assert.equal(invertMatrix([[1, 2], [2, 4]]).ok, false);
    assert.equal(invertMatrix([[1, 2]]).ok, false);
    assert.equal(invertMatrix([['x']]).ok, false);
  });
});

describe('TypeRegistry & resolveCellSchema', () => {
  it('registers, lists, extends types, and resolves per-row schemas', () => {
    const reg = createDefaultRegistry();
    assert.equal(reg.list().length, BUILTIN_CELL_TYPES.length);
    assert.equal(reg.has('number'), true);

    const opacity = reg.extend('number', { name: 'opacity', min: 0, max: 1, step: 0.05, decimals: 2 });
    assert.equal(opacity.name, 'opacity');
    const ctx = { column: { key: 'op', label: 'Opacity', type: 'opacity' }, options: opacity.defaults ?? {} };
    assert.deepEqual(opacity.parse('1.5', ctx), { ok: true, value: 1 });
    assert.deepEqual(opacity.parse('-0.2', ctx), { ok: true, value: 0 });

    const { type, options } = resolveCellSchema(
      { key: 'value', label: 'Value', type: 'per-row' },
      { key: 'alpha', label: 'Alpha', type: 'opacity', step: 0.1 },
      reg,
    );
    assert.equal(type.name, 'opacity');
    assert.equal(options.step, 0.1);
    assert.equal(options.max, 1);

    assert.throws(() => reg.register(/** @type {any} */ ({ name: '' })));
    assert.throws(() => reg.extend('missing', { name: 'x' }));
    assert.throws(() => reg.extend('number', /** @type {any} */ ({ name: '' })));
    assert.throws(() => resolveCellSchema({ key: 'a', label: 'A', type: 'unknown' }, undefined, createTypeRegistry()));
  });
});

describe('All 12 built-in cell types', () => {
  const mkCtx = (col, options = {}, extra = {}) => ({ column: { key: 'v', label: 'Val', ...col }, options, ...extra });

  it('text: trim, allowEmpty, maxLength, nullable, printable key', () => {
    const c = mkCtx({ type: 'text' }, { trim: true, allowEmpty: false, maxLength: 5 });
    assert.deepEqual(textType.parse('  hi  ', c), { ok: true, value: 'hi' });
    assert.equal(textType.parse('   ', c).ok, false);
    assert.equal(textType.parse('abcdef', c).ok, false);
    assert.deepEqual(textType.parse(null, mkCtx({}, { nullable: true })), { ok: true, value: null });
    assert.deepEqual(textType.parse(null, mkCtx({}, { allowEmpty: true })), { ok: true, value: '' });
    assert.equal(textType.parse(null, mkCtx({}, { allowEmpty: false })).ok, false);
    assert.equal(textType.validate?.(null, mkCtx({}, { nullable: false })).ok, false);
    assert.equal(textType.format(null, c), '');
    assert.equal(textType.serialize?.('a'), 'a');
    assert.equal(textType.compare?.('a', 'b') < 0, true);
    assert.equal(textType.keys?.({ key: 'a' }, 'x', c), 'edit');
    assert.equal(textType.keys?.({ key: 'Enter' }, 'x', c), 'edit');
    assert.equal(textType.keys?.({ key: 'a', ctrlKey: true }, 'x', c), null);
    assert.equal(isPrintableKey({ key: 'k' }), true);
    assert.equal(textType.a11y(MIXED, c).label.includes('Multiple'), true);
    assert.equal(formatCellValue(textType, MIXED, c), 'Multiple');
    assert.equal(formatCellValue(textType, null, c), '—');
  });

  it('number: scientific notation, -0, units, comma rejection, empty != 0, clamp, snap, integer', () => {
    const c = mkCtx({ type: 'number' }, { min: -10, max: 10, step: 0.25, snapToStep: true, unit: 'px', units: ['cell'] });
    assert.deepEqual(numberType.parse('1e-2', mkCtx({}, {})), { ok: true, value: 0.01 });
    assert.equal(Object.is(numberType.parse('-0', mkCtx({}, {})).value, 0), true);
    assert.deepEqual(numberType.parse('\u22122px', c), { ok: true, value: -2 });
    assert.deepEqual(numberType.parse('0.5cell', c), { ok: true, value: 0.5 });
    assert.equal(numberType.parse('1,5', c).ok, false);
    assert.equal(numberType.parse('', c).ok, false);
    assert.deepEqual(numberType.parse('', mkCtx({}, { nullable: true })), { ok: true, value: null });
    assert.deepEqual(numberType.parse(null, mkCtx({}, { nullable: true })), { ok: true, value: null });
    assert.equal(numberType.parse(Infinity, c).ok, false);
    assert.equal(numberType.parse('abc', c).ok, false);
    assert.deepEqual(numberType.parse(999, c), { ok: true, value: 10 });
    assert.deepEqual(numberType.parse(-999, c), { ok: true, value: -10 });
    assert.deepEqual(numberType.parse(1.37, c), { ok: true, value: 1.25 });
    assert.deepEqual(numberType.parse(2.6, mkCtx({}, { integer: true })), { ok: true, value: 3 });
    assert.equal(numberType.format(2.5, c), '2.5px');
    assert.equal(numberType.serialize?.(2.5), 2.5);
    assert.equal(numberType.equals?.(0.1 + 0.2, 0.3), true);
    assert.equal(numberType.equals?.(MIXED, 1), false);
    assert.equal(numberType.compare?.(1, 2) < 0, true);
    assert.equal(numberType.keys?.({ key: '5' }, 1, c), 'edit');
    assert.equal(numberType.keys?.({ key: 'a' }, 1, c), null);
    assert.equal(numberType.a11y(null, c).label.includes('Empty'), true);
  });

  it('boolean: parses aliases, handles MIXED, Space/Enter toggles', () => {
    const c = mkCtx({ type: 'boolean' }, { trueLabel: 'Yes', falseLabel: 'No' });
    assert.deepEqual(booleanType.parse('on', c), { ok: true, value: true });
    assert.deepEqual(booleanType.parse('OFF', c), { ok: true, value: false });
    assert.deepEqual(booleanType.parse(1, c), { ok: true, value: true });
    assert.deepEqual(booleanType.parse(0, c), { ok: true, value: false });
    assert.equal(booleanType.parse(2, c).ok, false);
    assert.equal(booleanType.parse('maybe', c).ok, false);
    assert.deepEqual(booleanType.parse(null, mkCtx({}, { nullable: true })), { ok: true, value: null });
    assert.equal(booleanType.validate?.('bad', c).ok, false);
    assert.equal(booleanType.format(true, c), 'Yes');
    assert.equal(booleanType.format(false, c), 'No');
    assert.equal(booleanType.serialize?.(true), true);
    assert.equal(booleanType.compare?.(false, true) < 0, true);
    assert.equal(booleanType.keys?.({ key: ' ' }, true, c), 'toggle');
    assert.equal(booleanType.a11y(MIXED, c).state?.['aria-pressed'], 'mixed');
  });

  it('enum: preserves numeric JS values, disabled guard, label lookup', () => {
    const c = mkCtx({ type: 'enum' }, {
      choices: [
        { value: 0, label: 'Normal' },
        { value: 1, label: 'Multiply' },
        { value: 2, label: 'Locked', disabled: true },
        'custom',
      ],
    });
    assert.equal(getEnumChoices(c).length, 4);
    const parsedNum = enumType.parse('1', c);
    assert.strictEqual(parsedNum.value, 1);
    assert.strictEqual(typeof parsedNum.value, 'number');
    assert.strictEqual(enumType.parse('normal', c).value, 0);
    assert.equal(enumType.parse(2, c).ok, false);
    assert.equal(enumType.parse('unknown', c).ok, false);
    assert.equal(enumType.validate?.(1, c).ok, true);
    assert.equal(enumType.validate?.(99, c).ok, false);
    assert.equal(enumType.format(1, c), 'Multiply');
    assert.equal(enumType.serialize?.(1), 1);
    assert.equal(enumType.compare?.(0, 1, c) < 0, true);
    assert.equal(enumType.keys?.({ key: 'Enter' }, 0, c), 'open');
    assert.equal(enumType.a11y(1, c).label.includes('Multiply'), true);
  });

  it('color: hex, slots, MIXED alpha, safeSerializeValue', () => {
    const c = mkCtx({ type: 'color' }, {});
    assert.deepEqual(parseColorInput('#f0a'), { ok: true, value: { kind: 'rgba', r: 255, g: 0, b: 170, a: 1 } });
    assert.deepEqual(parseColorInput('#f0a8'), { ok: true, value: { kind: 'rgba', r: 255, g: 0, b: 170, a: 0.533333333333 } });
    assert.deepEqual(parseColorInput('#112233'), { ok: true, value: { kind: 'rgba', r: 17, g: 34, b: 51, a: 1 } });
    assert.deepEqual(parseColorInput('#112233ff'), { ok: true, value: { kind: 'rgba', r: 17, g: 34, b: 51, a: 1 } });
    assert.deepEqual(parseColorInput('slot:fg:accent'), { ok: true, value: { kind: 'slot', side: 'fg', id: 'accent' } });
    assert.deepEqual(parseColorInput('bg:canvas'), { ok: true, value: { kind: 'slot', side: 'bg', id: 'canvas' } });
    assert.equal(parseColorInput('#zzzzzz').ok, false);
    assert.equal(parseColorInput('#12').ok, false);
    assert.equal(parseColorInput('notacolor').ok, false);
    assert.equal(parseColorInput({ kind: 'bad' }).ok, false);
    assert.equal(parseColorInput({ kind: 'slot', side: 'fg', id: '' }).ok, false);
    assert.equal(parseColorInput({ kind: 'rgba', r: NaN, g: 0, b: 0, a: 1 }).ok, false);

    const mixedAlpha = { kind: 'rgba', r: 255, g: 0, b: 0, a: MIXED };
    assert.equal(parseColorInput(mixedAlpha).ok, true);
    assert.equal(formatColorValue(mixedAlpha), '#ff0000 (α: Multiple)');
    assert.equal(formatColorValue({ kind: 'slot', side: 'fg', id: 'accent' }), 'fg:accent');
    assert.equal(formatColorValue({ kind: 'rgba', r: 255, g: 0, b: 0, a: 0.5 }), '#ff000080');
    assert.equal(safeSerializeValue(colorType, mixedAlpha, c), undefined);
    assert.deepEqual(safeSerializeValue(colorType, { kind: 'slot', side: 'fg', id: 'accent' }, c), { kind: 'slot', side: 'fg', id: 'accent' });
    assert.equal(colorType.keys?.({ key: ' ' }, null, c), 'open');
    assert.equal(colorType.a11y(mixedAlpha, c).label.includes('#ff0000'), true);
  });

  it('thumbnail, action, expand, readonly', () => {
    const c = mkCtx({}, {});
    assert.equal(thumbnailType.parse('x', c).ok, false);
    assert.equal(thumbnailType.format(null, c), 'Val');
    assert.equal(thumbnailType.serialize?.(null), null);
    assert.equal(thumbnailType.keys?.({ key: 'Enter' }, null, c), null);
    assert.equal(thumbnailType.a11y(null, c).label.includes('preview'), true);

    assert.equal(actionType.parse('x', c).ok, false);
    assert.equal(actionType.format(null, mkCtx({}, { actionLabel: 'Reset' })), 'Reset');
    assert.equal(actionType.keys?.({ key: 'Enter' }, null, c), 'action');
    assert.equal(actionType.keys?.({ key: ' ' }, null, c), 'action');
    assert.equal(actionType.keys?.({ key: 'a' }, null, c), null);
    assert.equal(actionType.a11y('Run', c).label, 'Run');

    assert.deepEqual(expandType.parse(1, c), { ok: true, value: true });
    assert.equal(expandType.format(true, c), 'Expanded');
    assert.equal(expandType.format(false, c), 'Collapsed');
    assert.equal(expandType.keys?.({ key: ' ' }, false, c), 'expand');
    assert.equal(expandType.a11y(true, c).state?.['aria-expanded'], 'true');

    assert.equal(readonlyType.parse('x', c).ok, false);
    assert.equal(readonlyType.format(3.14159, mkCtx({}, { decimals: 2, unit: 's' })), '3.14s');
    assert.equal(readonlyType.format(5, mkCtx({}, { formatter: (v) => `#${v}` })), '#5');
    assert.equal(readonlyType.compare?.(1, 2) < 0, true);
    assert.equal(readonlyType.keys?.({ key: 'a' }, 1, c), null);
    assert.equal(readonlyType.a11y(5, c).label.includes('5'), true);
  });

  it('matrix, vector, and picker types', () => {
    const mc = mkCtx({ type: 'matrix' }, { rows: 2, cols: 2, mode: 'numeric' });
    assert.deepEqual(matrixType.parse('1 2\n3 4', mc), { ok: true, value: [[1, 2], [3, 4]] });
    assert.equal(matrixType.parse('1,5 2\n3 4', mc).ok, false);
    assert.equal(matrixType.parse('1 2', mc).ok, false);
    assert.equal(matrixType.validate?.([[1, MIXED], [3, 4]], mc).ok, true);
    assert.equal(safeSerializeValue(matrixType, [[1, MIXED], [3, 4]], mc), undefined);
    assert.deepEqual(safeSerializeValue(matrixType, [[1, 2], [3, 4]], mc), [[1, 2], [3, 4]]);
    assert.equal(matrixType.a11y([[1, 2], [3, 4]], mc).label.includes('2x2'), true);

    const mec = mkCtx({ type: 'matrix' }, { mode: 'expression', evaluateCell: (s) => (s === 'BAD' ? { ok: false, error: 'Bad' } : { ok: true }) });
    assert.equal(matrixType.parse('max(1, 2)\t7', mec).ok, true);
    assert.equal(matrixType.parse('BAD\t7', mec).ok, false);

    const vc = mkCtx({ type: 'vector' }, { length: 3, min: [0, -1, -1], max: [10, 1, 1] });
    assert.deepEqual(vectorType.parse('[15, -2, 0.5]', vc), { ok: true, value: [10, -1, 0.5] });
    assert.deepEqual(vectorType.parse('1, Multiple, 0', vc), { ok: true, value: [1, MIXED, 0] });
    assert.equal(vectorType.format([1, MIXED, 0], vc), '1, Multiple, 0');
    assert.equal(safeSerializeValue(vectorType, [1, MIXED, 0], vc), undefined);
    assert.deepEqual(safeSerializeValue(vectorType, [1, 0, 0], vc), [1, 0, 0]);
    assert.equal(vectorType.parse('1 2', vc).ok, false);
    assert.equal(vectorType.parse('1 bad 3', vc).ok, false);
    assert.equal(vectorType.keys?.({ key: '[' }, [0, 0, 0], vc), 'edit');

    const pc = mkCtx({ type: 'picker' }, { validIds: ['cube', 'sphere'], allowUnknown: true }, { resolvePickerLabel: (id) => (id === 'cube' ? 'Cube Solid' : '') });
    assert.deepEqual(pickerType.parse('unknown_legacy_id', pc), { ok: true, value: 'unknown_legacy_id' });
    assert.equal(pickerType.format('cube', pc), 'Cube Solid');
    assert.equal(pickerType.format('unknown_legacy_id', pc), 'unknown_legacy_id');
    assert.equal(pickerType.validate?.('bad', mkCtx({}, { validIds: ['cube'], allowUnknown: false })).ok, false);
    assert.equal(pickerType.keys?.({ key: 'Enter' }, 'cube', pc), 'open');
  });

  it('safeEquals compares arrays, objects, MIXED, and primitives', () => {
    assert.equal(safeEquals([1, 2], [1, 2]), true);
    assert.equal(safeEquals([1, 2], [1, 3]), false);
    assert.equal(safeEquals({ a: 1, b: MIXED }, { a: 1, b: MIXED }), true);
    assert.equal(safeEquals({ a: 1 }, { a: 1, b: 2 }), false);
    assert.equal(safeEquals(MIXED, 1), false);
    assert.equal(safeEquals(null, 1), false);
  });
});

describe('navigation & clipboard pure engines', () => {
  it('handles focus movement, shift selection, Tab wrapping, Home/End, expand, reorder, and nested matrix nav', () => {
    const cols = [{ key: 'a' }, { key: 'b', hidden: true }, { key: 'c' }];
    assert.deepEqual(getVisibleColumns(cols).map((c) => c.key), ['a', 'c']);

    let st = createNavigationState();
    assert.equal(clampCoord(null, 3, 2), null);
    st = moveFocus(st, 1, 1, { rowCount: 3, colCount: 2 });
    assert.deepEqual(st.focus, { row: 1, col: 1 });

    st = moveFocus(st, 1, 0, { rowCount: 3, colCount: 2, extendSelection: true });
    assert.deepEqual(getSelectedRange(st, 3, 2), { minRow: 1, maxRow: 2, minCol: 1, maxCol: 1 });

    const wrapped = moveFocus(st, 0, 1, { rowCount: 3, colCount: 2, wrap: true });
    assert.deepEqual(wrapped.focus, { row: 0, col: 0 });
    const wrappedBack = moveFocus(wrapped, 0, -1, { rowCount: 3, colCount: 2, wrap: true });
    assert.deepEqual(wrappedBack.focus, { row: 2, col: 1 });

    assert.equal(moveTab({ ...st, focus: { row: 2, col: 1 } }, false, { rowCount: 3, colCount: 2 }).exited, 'end');
    assert.equal(moveTab({ ...st, focus: { row: 0, col: 0 } }, true, { rowCount: 3, colCount: 2 }).exited, 'start');
    assert.deepEqual(moveTab({ ...st, focus: { row: 2, col: 1 } }, false, { rowCount: 3, colCount: 2, wrapGrid: true }).state.focus, { row: 0, col: 0 });

    const endGrid = moveHomeEnd(st, 'end', { rowCount: 3, colCount: 2, ctrlKey: true });
    assert.deepEqual(endGrid.focus, { row: 2, col: 1 });
    assert.deepEqual(moveHomeEnd(endGrid, 'home', { rowCount: 3, colCount: 2 }).focus, { row: 2, col: 0 });

    st = toggleExpandedRow(st, 'r1');
    assert.equal(st.expandedKeys.has('r1'), true);
    st = toggleExpandedRow(st, 'r1');
    assert.equal(st.expandedKeys.has('r1'), false);
    assert.deepEqual(reorderArray(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
    assert.deepEqual(reorderArray(['a', 'b'], 0, 0), ['a', 'b']);

    assert.deepEqual(stepNestedMatrixNav(0, 0, 'up', 2, 2), { inside: false, exitDir: 'up' });
    assert.deepEqual(stepNestedMatrixNav(1, 1, 'down', 2, 2), { inside: false, exitDir: 'down' });
    assert.deepEqual(stepNestedMatrixNav(0, 0, 'left', 2, 2), { inside: false, exitDir: 'left' });
    assert.deepEqual(stepNestedMatrixNav(0, 1, 'right', 2, 2), { inside: false, exitDir: 'right' });
    assert.deepEqual(stepNestedMatrixNav(0, 0, 'right', 2, 2), { inside: true, row: 0, col: 1 });
    assert.deepEqual(stepNestedMatrixNav(0, 0, 'down', 2, 2), { inside: true, row: 1, col: 0 });
  });

  it('serializes ONLY selected range to TSV and plans atomic block pastes', () => {
    const reg = createDefaultRegistry();
    const columns = [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'val', label: 'Val', type: 'number' },
      { key: 'ro', label: 'RO', type: 'readonly' },
    ];
    const rows = [
      { id: 'r1', name: 'Alpha', val: 1, ro: 'X' },
      { id: 'r2', name: 'Beta\tTab', val: 2, ro: 'Y' },
    ];
    const navState = { anchor: { row: 0, col: 0 }, focus: { row: 0, col: 1 }, expandedKeys: new Set() };

    assert.equal(serializeSelectionToTsv({ rows, columns, navState, registry: reg, getRowKey: (r) => r.id }), 'Alpha\t1');
    assert.deepEqual(parseTsvBlock('"Beta\t""Q"""\t2\n'), [['Beta\t"Q"', '2']]);

    const plan = planGridPaste({
      rawText: 'Gamma\t10\nDelta\tnotanumber',
      rows,
      columns,
      navState: { anchor: { row: 0, col: 0 }, focus: { row: 0, col: 0 }, expandedKeys: new Set() },
      registry: reg,
      getRowKey: (r) => r.id,
    });
    assert.equal(plan.ok, false);
    assert.equal(plan.changes.length, 3);
    assert.equal(plan.errors.length, 1);

    const fill = planGridPaste({
      rawText: '42',
      rows,
      columns,
      navState: { anchor: { row: 0, col: 1 }, focus: { row: 1, col: 1 }, expandedKeys: new Set() },
      registry: reg,
      getRowKey: (r) => r.id,
    });
    assert.equal(fill.ok, true);
    assert.equal(fill.changes.length, 2);

    assert.equal(
      serializeSelectionToTsv({
        rows,
        columns,
        navState: { anchor: { row: 1, col: 0 }, focus: { row: 1, col: 0 }, expandedKeys: new Set() },
        registry: reg,
        getRowKey: (r) => r.id,
      }),
      '"Beta\tTab"',
    );

    assert.equal(moveFocus(createNavigationState(), 1, 0, { rowCount: 0, colCount: 0 }).focus, null);
    assert.equal(moveTab(createNavigationState(), false, { rowCount: 0, colCount: 0 }).exited, 'end');
    assert.equal(moveTab(createNavigationState(), true, { rowCount: 2, colCount: 2, wrapGrid: true }).state.focus?.row, 1);
    assert.equal(moveTab({ anchor: { row: 0, col: 0 }, focus: { row: 0, col: 0 }, expandedKeys: new Set() }, false, { rowCount: 2, colCount: 2 }).state.focus?.col, 1);
    assert.equal(moveHomeEnd(createNavigationState(), 'home', { rowCount: 0, colCount: 0 }).focus, null);

    const roPaste = planGridPaste({
      rawText: 'ignored',
      rows,
      columns,
      navState: { anchor: { row: 0, col: 2 }, focus: { row: 0, col: 2 }, expandedKeys: new Set() },
      registry: reg,
      getRowKey: (r) => r.id,
    });
    assert.equal(roPaste.ok, true);
    assert.equal(roPaste.changes.length, 0);
  });

  it('exercises remaining nullable, validate, serialize, compare, keys, and a11y branches', () => {
    const cNull = { column: { key: 'v', label: 'Val' }, options: { nullable: true } };
    const cReq = { column: { key: 'v', label: 'Val' }, options: { nullable: false } };

    assert.equal(numberType.parse('1e999', cReq).ok, false);
    assert.equal(numberType.validate?.(null, cNull).ok, true);
    assert.equal(numberType.validate?.(null, cReq).ok, false);
    assert.equal(numberType.validate?.(NaN, cReq).ok, false);
    assert.equal(numberType.format(null, cNull), '');

    assert.equal(booleanType.validate?.(null, cNull).ok, true);
    assert.equal(booleanType.validate?.(null, cReq).ok, false);
    assert.equal(booleanType.validate?.(true, cReq).ok, true);
    assert.equal(booleanType.keys?.({ key: 'x' }, true, cReq), null);

    const cEnumNull = { column: { key: 'e', label: 'E' }, options: { nullable: true, choices: [{ value: 1, label: 'One', disabled: true }] } };
    assert.deepEqual(enumType.parse('', cEnumNull), { ok: true, value: null });
    assert.equal(enumType.parse('', cReq).ok, false);
    assert.equal(enumType.parse(1, cEnumNull).ok, false);
    assert.equal(enumType.validate?.(null, cEnumNull).ok, true);
    assert.equal(enumType.validate?.(null, cReq).ok, false);
    assert.equal(enumType.validate?.(1, cEnumNull).ok, false);
    assert.equal(enumType.keys?.({ key: 'x' }, 1, cEnumNull), null);

    assert.deepEqual(colorType.parse('', cNull), { ok: true, value: null });
    assert.equal(colorType.parse('', cReq).ok, false);
    assert.equal(colorType.parse('#00ff00', cReq).ok, true);
    assert.equal(colorType.validate?.(null, cNull).ok, true);
    assert.equal(colorType.validate?.(null, cReq).ok, false);
    assert.equal(colorType.validate?.({ kind: 'rgba', r: 1, g: 2, b: 3, a: NaN }, cReq).ok, false);
    assert.equal(colorType.validate?.({ kind: 'rgba', r: 1, g: 2, b: 3 }, cReq).ok, true);
    assert.equal(colorType.format(null, cNull), '—');
    assert.equal(colorType.format({ kind: 'rgba', r: 1, g: 2, b: 3, a: 1 }, cReq), '#010203');
    assert.deepEqual(colorType.serialize?.({ kind: 'rgba', r: 1, g: 2, b: 3, a: 1 }), { kind: 'rgba', r: 1, g: 2, b: 3, a: 1 });
    assert.equal(colorType.compare?.({ kind: 'rgba', r: 0, g: 0, b: 0, a: 1 }, { kind: 'rgba', r: 255, g: 255, b: 255, a: 1 }) < 0, true);
    assert.equal(colorType.keys?.({ key: 'x' }, null, cReq), null);

    assert.equal(actionType.serialize?.('x'), null);
    assert.equal(expandType.serialize?.(true), true);
    assert.equal(expandType.keys?.({ key: 'x' }, false, cReq), null);
    assert.equal(readonlyType.serialize?.(null), null);
    assert.equal(readonlyType.serialize?.('ok'), 'ok');
    assert.equal(readonlyType.format('plain', cReq), 'plain');

    assert.deepEqual(matrixType.parse(null, cNull), { ok: true, value: null });
    assert.equal(matrixType.parse(null, cReq).ok, false);
    assert.equal(matrixType.parse('', cReq).ok, false);
    assert.equal(matrixType.parse('1e999', cReq).ok, false);
    assert.equal(matrixType.parse([[1]], cReq).ok, true);
    assert.equal(matrixType.validate?.(null, cNull).ok, true);
    assert.equal(matrixType.validate?.(null, cReq).ok, false);
    assert.equal(matrixType.validate?.([], cReq).ok, false);
    assert.equal(matrixType.validate?.([[]], cReq).ok, false);
    assert.equal(matrixType.validate?.([[1], [1, 2]], cReq).ok, false);
    assert.equal(matrixType.validate?.([['abc']], cReq).ok, false);
    assert.equal(matrixType.format(null, cNull), '—');
    assert.equal(matrixType.format([[1, 2]], cReq), '[[1, 2]]');
    assert.equal(matrixType.keys?.({ key: 'Enter' }, [[1]], cReq), 'open');
    assert.equal(matrixType.keys?.({ key: 'x' }, [[1]], cReq), null);

    assert.deepEqual(vectorType.parse(null, cNull), { ok: true, value: null });
    assert.equal(vectorType.parse(null, cReq).ok, false);
    assert.equal(vectorType.parse('   ', cNull).value, null);
    assert.equal(vectorType.parse('   ', cReq).ok, false);
    assert.equal(vectorType.parse([1, 2, 3], cReq).ok, true);
    assert.equal(vectorType.validate?.(null, cNull).ok, true);
    assert.equal(vectorType.validate?.(null, cReq).ok, false);
    assert.equal(vectorType.validate?.([1, NaN, 3], cReq).ok, false);
    assert.equal(vectorType.format(null, cNull), '—');
    assert.equal(vectorType.keys?.({ key: 'x' }, [0, 0, 0], cReq), null);
    assert.equal(vectorType.a11y([1, 2, 3], cReq).label.includes('1, 2, 3'), true);

    assert.deepEqual(pickerType.parse('', cNull), { ok: true, value: null });
    assert.equal(pickerType.parse('', cReq).ok, false);
    assert.equal(pickerType.validate?.(null, cNull).ok, true);
    assert.equal(pickerType.validate?.(null, cReq).ok, false);
    assert.equal(pickerType.format('id1', { column: { key: 'p', label: 'P' }, options: { formatLabel: (id) => `L:${id}` } }), 'L:id1');
    assert.equal(pickerType.serialize?.('id1'), 'id1');
    assert.equal(pickerType.compare?.('a', 'b', cReq) < 0, true);
    assert.equal(pickerType.keys?.({ key: 'x' }, 'a', cReq), null);
    assert.equal(pickerType.a11y('a', cReq).label.includes('a'), true);

    const customSimple = { name: 'simple', parse: (v) => ({ ok: true, value: v }), format: String, a11y: () => ({ label: 's' }) };
    assert.equal(safeSerializeValue(customSimple, 'raw'), 'raw');
    assert.equal(stepPrecision(1e-12), 12);
    assert.equal(cleanFloat(1e-5), 0.00001);

    assert.equal(textType.serialize?.(null), null);
    assert.equal(numberType.serialize?.(null), null);
    assert.equal(booleanType.serialize?.(null), null);
    assert.equal(booleanType.format(null, cNull), '—');
    assert.equal(enumType.serialize?.(null), null);
    assert.equal(enumType.format(null, cNull), '—');
    assert.equal(enumType.format(999, cEnumNull), '999');
    assert.equal(enumType.parse('One', cEnumNull).ok, false);
    assert.equal(enumType.validate?.('x', { column: { key: 'e', label: 'E' }, options: { choices: [] } }).ok, true);
    assert.equal(enumType.compare?.('a', 'b') < 0, true);
    assert.equal(getEnumChoices({ column: { key: 'e', label: 'E' }, options: { choices: /** @type {any} */ ('bad') } }).length, 0);
    assert.deepEqual(parseColorInput({ kind: 'slot', side: 'bg', id: 'main' }), { ok: true, value: { kind: 'slot', side: 'bg', id: 'main' } });
    assert.equal(formatColorValue(/** @type {any} */ ({ kind: 'unknown' })), '');
    assert.equal(formatColorValue(/** @type {any} */ (null)), '');
    assert.equal(colorType.serialize?.(/** @type {any} */ ({ kind: 'unknown' })), null);
    assert.equal(colorType.serialize?.(null), undefined);
    assert.equal(pickerType.serialize?.(null), null);
    assert.equal(pickerType.format(null, cNull), '—');
    assert.equal(vectorType.format(/** @type {any} */ ('raw'), cReq), 'raw');
    assert.equal(vectorType.validate?.(/** @type {any} */ ('not-array'), cReq).ok, false);
    assert.equal(matrixType.serialize?.(null), undefined);
    assert.equal(numberType.equals?.(5, 5), true);
    assert.equal(numberType.compare?.(null, 1) < 0, true);
    assert.equal(readonlyType.format(null, cNull), '—');
    assert.equal(readonlyType.compare?.('a', 'b') < 0, true);
    assert.equal(actionType.equals?.(1, 2), true);
    assert.equal(splitMatrixRowTokens('1 2\\\\').map((t) => t.text).join(','), '1,2');
    assert.equal(splitMatrixRowTokens('[1] [2]').map((t) => t.text).length, 2);
    assert.equal(splitMatrixRowTokens('(1) (2)').map((t) => t.text).length, 2);
    assert.equal(serializeSelectionToTsv({ rows: [], columns: [], navState: createNavigationState(), registry: createDefaultRegistry(), getRowKey: () => '' }), '');
    assert.equal(planGridPaste({ rawText: '', rows: [{ id: '1', a: 'x' }], columns: [{ key: 'a', label: 'A', type: 'text' }], navState: { anchor: { row: 0, col: 0 }, focus: { row: 0, col: 0 }, expandedKeys: new Set() }, registry: createDefaultRegistry(), getRowKey: (r) => r.id }).changes.length, 0);
    assert.equal(planGridPaste({ rawText: 'x', rows: [], columns: [], navState: createNavigationState(), registry: createDefaultRegistry(), getRowKey: () => '' }).ok, false);
    assert.deepEqual(resolveCellSchema({ key: 'a', label: 'A', type: 'number', min: 1 }, { id: '1' }, createDefaultRegistry()).options.min, 1);
  });
});
