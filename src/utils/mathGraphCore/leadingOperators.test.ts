import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LEADING_OPERATOR_REGISTRY,
  cloneLeadingOps,
  createDefaultUnionOperator,
  formatLeadingOpsCsvColumns,
  formatLeadingOpsSummary,
  getLeadingOpBoundVars,
  normalizeLeadingOps,
  normalizeLeadingOpsWithWarnings,
  serializeLeadingOpsKey,
} from './leadingOperators.ts';
import { compileGraphList } from './graphCore.ts';

describe('leadingOperators schema, registry, and normalization', () => {
  it('exposes exactly union and intersection in menu, with union implemented and intersection disabled', () => {
    const shown = LEADING_OPERATOR_REGISTRY.filter((m) => m.shownInMenu);
    assert.deepEqual(
      shown.map((m) => ({ kind: m.kind, implemented: m.implemented })),
      [
        { kind: 'union', implemented: true },
        { kind: 'intersection', implemented: false },
      ]
    );
    const reserved = LEADING_OPERATOR_REGISTRY.filter((m) => !m.shownInMenu);
    assert.deepEqual(
      reserved.map((m) => m.kind),
      ['sum', 'product', 'integral']
    );
  });

  it('normalizes valid leadingOps and drops unknown kinds with warnings', () => {
    const res = normalizeLeadingOpsWithWarnings([
      { kind: 'union', var: 'k', from: '1', to: '6', endColor: '#A855F7' },
      { kind: 'future_op', var: 'm', from: '0', to: '3' },
      { kind: 'sum', var: 'j', from: '1', to: '4', step: '1' },
      null,
    ]);
    assert.equal(res.ops?.length, 2);
    assert.deepEqual(res.ops?.[0], {
      kind: 'union',
      var: 'k',
      from: '1',
      to: '6',
      endColor: '#a855f7',
    });
    assert.deepEqual(res.ops?.[1], {
      kind: 'sum',
      var: 'j',
      from: '1',
      to: '4',
      step: '1',
    });
    assert.equal(res.warnings.length, 2);
  });

  it('ignores invalid stored endColor strings silently during normalization', () => {
    const ops = normalizeLeadingOps([
      { kind: 'union', var: 'k', from: '1', to: '6', endColor: 'not-a-hex' },
    ]);
    assert.equal(ops?.length, 1);
    assert.equal((ops?.[0] as { endColor?: string }).endColor, undefined);
  });

  it('deep-clones leadingOps so duplicating a row does not share mutable operator objects', () => {
    const orig = [createDefaultUnionOperator()];
    const copy = cloneLeadingOps(orig)!;
    copy[0].to = '12';
    assert.equal(orig[0].to, '6');
    assert.equal(copy[0].to, '12');
  });

  it('formats summary, cache keys, bound vars, and 6 CSV columns cleanly', () => {
    assert.deepEqual(formatLeadingOpsCsvColumns(undefined), {
      leading_ops: '',
      op_var: '',
      op_from: '',
      op_to: '',
      op_step: '',
      op_end_color: '',
    });

    const ops = [
      { kind: 'union' as const, var: 'k', from: '0.5', to: 'a - 0.5', step: '0.5', endColor: '#a855f7' },
    ];
    assert.equal(formatLeadingOpsSummary(ops), '⋃ k=0.5..a - 0.5 (step 0.5)');
    assert.deepEqual(getLeadingOpBoundVars(ops), ['k']);
    assert.equal(
      serializeLeadingOpsKey(ops),
      'union:k:0.5:a - 0.5:0.5:#a855f7'
    );
    assert.deepEqual(formatLeadingOpsCsvColumns(ops), {
      leading_ops: 'union',
      op_var: 'k',
      op_from: '0.5',
      op_to: 'a - 0.5',
      op_step: '0.5',
      op_end_color: '#a855f7',
    });
  });

  it('never parses union(...) text syntax as a leading operator (no text syntax §1.1)', () => {
    const compiled = compileGraphList([
      { id: 'r1', source: 'union(k=1, 6)[x^2 + y^2 = k^2]' },
    ]).get('r1')!;
    assert.notEqual(compiled.error, null);
  });
});
