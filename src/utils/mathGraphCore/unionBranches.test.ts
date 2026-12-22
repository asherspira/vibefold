import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_IMPLICIT_UNION_BRANCHES,
  MAX_UNION_BRANCHES,
  MAX_UNION_FAMILY_PRODUCT,
  checkLeadingOpShadowing,
  extractLeadingOpsRangeSymbols,
  planIndexBranches,
  validateUnionIndexName,
} from './unionBranches.ts';
import { compileGraphList } from './graphCore.ts';

describe('unionBranches planning, validation, caps, and shadowing (§1.3, §1.4, §1.6)', () => {
  it('plans integer, fractional, descending, and single-point ranges', () => {
    const basic = planIndexBranches({ var: 'k', from: '1', to: '6' }, {});
    assert.equal(basic.error, null);
    assert.equal(basic.note, null);
    assert.deepEqual(basic.values, [1, 2, 3, 4, 5, 6]);

    const frac = planIndexBranches({ var: 'k', from: '0', to: '1', step: '0.25' }, {});
    assert.equal(frac.error, null);
    assert.deepEqual(frac.values, [0, 0.25, 0.5, 0.75, 1]);

    const desc = planIndexBranches({ var: 'k', from: '5', to: '1', step: '-1' }, {});
    assert.equal(desc.error, null);
    assert.deepEqual(desc.values, [5, 4, 3, 2, 1]);

    const single = planIndexBranches({ var: 'k', from: '3', to: '3', step: '1' }, {});
    assert.equal(single.error, null);
    assert.deepEqual(single.values, [3]);
  });

  it('rejects step = 0 and warns on wrong-direction steps (0 branches)', () => {
    const zero = planIndexBranches({ var: 'k', from: '1', to: '6', step: '0' }, {});
    assert.equal(zero.error, 'Union step must be nonzero');
    assert.equal(zero.count, 0);

    const wrongDir = planIndexBranches({ var: 'k', from: '6', to: '1', step: '1' }, {});
    assert.equal(wrongDir.error, null);
    assert.equal(wrongDir.count, 0);
    assert.equal(wrongDir.note, 'Union step goes away from the upper bound');
  });

  it('rejects invalid index names and reserved names', () => {
    assert.equal(validateUnionIndexName('123').error, 'Index must be a single letter or name');
    assert.equal(validateUnionIndexName('').error, 'Index must be a single letter or name');
    for (const reserved of ['x', 'y', 't', 'theta', 'pi', 'e', 'i', 'tau', 'phi', 'euler']) {
      assert.equal(validateUnionIndexName(reserved).error, `Index '${reserved}' is reserved`);
    }
    assert.equal(validateUnionIndexName('k').error, null);
    assert.equal(validateUnionIndexName('n_1').error, null);
  });

  it('rejects bounds referencing x, y, own index, or evaluating to non-finite', () => {
    const badX = planIndexBranches({ var: 'k', from: '1', to: 'x + 2' }, {});
    assert.equal(badX.error, 'Invalid union bound: x + 2');

    const badSelf = planIndexBranches({ var: 'k', from: '1', to: 'k + 1' }, {});
    assert.equal(badSelf.error, 'Invalid union bound: k + 1');

    const badDiv0 = planIndexBranches({ var: 'k', from: '1', to: '1/0' }, {});
    assert.equal(badDiv0.error, 'Invalid union bound: 1/0');
  });

  it('evaluates dynamic bounds from sliders and sheet definitions', () => {
    const compiled = compileGraphList([
      { id: 'def1', source: 'n = 4' },
      {
        id: 'u1',
        source: 'x^2 + y^2 = k^2',
        leadingOps: [{ kind: 'union', var: 'k', from: '1', to: 'n + a' }],
      },
    ]);
    const u1 = compiled.get('u1')!;
    const plan = planIndexBranches(
      { var: 'k', from: '1', to: 'n + a' },
      { a: 2 },
      { resolvedDefs: u1.resolvedDefinitions }
    );
    assert.equal(plan.error, null);
    assert.deepEqual(plan.values, [1, 2, 3, 4, 5, 6]);

    // Extract range symbols finds `a`, not defined constant `n` and not own index `k`
    const rangeSyms = extractLeadingOpsRangeSymbols(
      [{ kind: 'union', var: 'k', from: '0.5', to: 'n + a - 0.5', step: '0.5' }],
      u1.resolvedDefinitions
    );
    assert.deepEqual(rangeSyms, ['a']);
  });

  it('enforces explicit (200), implicit (60), and union x family (2000) branch caps', () => {
    const explicitCap = planIndexBranches({ var: 'k', from: '1', to: '500' }, {});
    assert.equal(explicitCap.count, MAX_UNION_BRANCHES);
    assert.equal(explicitCap.clamped, true);
    assert.equal(explicitCap.note, `Union limited to ${MAX_UNION_BRANCHES} branches`);

    const implicitCap = planIndexBranches(
      { var: 'k', from: '1', to: '100' },
      {},
      { isImplicit: true }
    );
    assert.equal(implicitCap.count, MAX_IMPLICIT_UNION_BRANCHES);
    assert.equal(implicitCap.clamped, true);
    assert.equal(implicitCap.note, `Union limited to ${MAX_IMPLICIT_UNION_BRANCHES} branches`);

    const familyCap = planIndexBranches(
      { var: 'k', from: '1', to: '100' },
      {},
      { familySteps: 100 }
    );
    assert.equal(familyCap.count, Math.floor(MAX_UNION_FAMILY_PRODUCT / 100));
    assert.equal(familyCap.clampedByFamilyBudget, true);
    assert.equal(familyCap.note, `Union + family limited to ${MAX_UNION_FAMILY_PRODUCT} curves`);
  });

  it('reports shadowing warnings and isolates row-local bound index from sheet definitions', () => {
    const warnings = checkLeadingOpShadowing(
      [{ kind: 'union', var: 'a', from: '1', to: '3' }],
      new Set(['b']),
      new Set(['a'])
    );
    assert.deepEqual(warnings, ["Index 'a' hides definition 'a' inside this row"]);

    const sliderWarnings = checkLeadingOpShadowing(
      [{ kind: 'union', var: 'b', from: '1', to: '3' }],
      new Set(['b']),
      new Set()
    );
    assert.deepEqual(sliderWarnings, ["Index 'b' hides slider 'b' inside this row"]);

    // Row with leading union `a = 1..3` shadows definition `a = 10` inside that row,
    // while another row still sees `a = 10`.
    const compiled = compileGraphList([
      { id: 'defA', source: 'a = 10' },
      {
        id: 'unionRow',
        source: 'y = x + a',
        leadingOps: [{ kind: 'union', var: 'a', from: '1', to: '3' }],
      },
      { id: 'otherRow', source: 'y = x + a' },
    ]);
    const unionRow = compiled.get('unionRow')!;
    const otherRow = compiled.get('otherRow')!;
    assert.equal(unionRow.evaluate({ x: 0, a: 2 }), 2);
    assert.equal(otherRow.evaluate({ x: 0 }), 10);
  });
});
