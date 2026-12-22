import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateLeadingChain,
  leafPlotSet,
} from './leadingChain.ts';
import { compileGraphList } from './graphCore.ts';
import { GRAPH_EXPRESSION_PRESETS } from './presets.ts';

describe('leadingChain PlotSet composition & presets (§2.2, §2.3, §3.6)', () => {
  it('returns leaf PlotSet unchanged for empty or omitted leadingOps', () => {
    const expr = compileGraphList([{ id: 'r1', source: 'y = x^2' }]).get('r1')!;
    const leaf = leafPlotSet(expr, { a: 1 });
    assert.equal(evaluateLeadingChain(undefined, leaf, { params: { a: 1 } }), leaf);
    assert.equal(evaluateLeadingChain([], leaf, { params: { a: 1 } }), leaf);
    assert.equal(leaf.branches[0].colorT, 0);
  });

  it('evaluates single union with normalized colorT = j/(N-1) and 0 for N = 1', () => {
    const expr = compileGraphList([{ id: 'r1', source: 'y = x + k' }]).get('r1')!;
    const res = evaluateLeadingChain(
      [{ kind: 'union', var: 'k', from: '1', to: '6' }],
      leafPlotSet(expr, {}),
      { params: {} }
    );
    assert.equal(res.error, null);
    assert.equal(res.branches.length, 6);
    assert.deepEqual(
      res.branches.map((b) => Number(b.colorT.toFixed(4))),
      [0, 0.2, 0.4, 0.6, 0.8, 1]
    );
    assert.deepEqual(
      res.branches.map((b) => b.scope.k),
      [1, 2, 3, 4, 5, 6]
    );

    const single = evaluateLeadingChain(
      [{ kind: 'union', var: 'k', from: '4', to: '4' }],
      leafPlotSet(expr, {}),
      { params: {} }
    );
    assert.equal(single.branches.length, 1);
    assert.equal(single.branches[0].colorT, 0);
  });

  it('folds a synthetic 2-operator chain innermost-to-outermost and multiplies branch counts', () => {
    const expr = compileGraphList([{ id: 'r1', source: 'y = m*x + k' }]).get('r1')!;
    const res = evaluateLeadingChain(
      [
        { kind: 'union', var: 'm', from: '1', to: '2' },
        { kind: 'union', var: 'k', from: '0', to: '2' },
      ],
      leafPlotSet(expr, {}),
      { params: {} }
    );
    assert.equal(res.error, null);
    assert.equal(res.branches.length, 6);
    assert.deepEqual(
      res.branches.map((b) => [b.scope.m, b.scope.k]),
      [
        [1, 0],
        [1, 1],
        [1, 2],
        [2, 0],
        [2, 1],
        [2, 2],
      ]
    );
    assert.equal(res.branches[0].colorT, 0);
    assert.equal(res.branches[res.branches.length - 1].colorT, 1);
  });

  it('skips unimplemented operator kinds with a non-blocking note', () => {
    const expr = compileGraphList([{ id: 'r1', source: 'y = x + k' }]).get('r1')!;
    const res = evaluateLeadingChain(
      [{ kind: 'intersection', var: 'k', from: '1', to: '4' }],
      leafPlotSet(expr, {}),
      { params: {} }
    );
    assert.equal(res.error, null);
    assert.equal(res.branches.length, 1);
    assert.equal(res.notes.length, 1);
    assert.match(res.notes[0], /not implemented yet/i);
  });

  it('compiles and evaluates all 7 Indexed Union presets cleanly without errors', () => {
    const unionPresets = GRAPH_EXPRESSION_PRESETS.filter(
      (p) => p.category === 'indexed-union'
    );
    assert.equal(unionPresets.length, 7);

    for (const preset of unionPresets) {
      const compiledMap = compileGraphList(
        preset.expressions.map((source, idx) => ({
          id: `${preset.id}-${idx}`,
          source,
          tMin: preset.tMinByRow?.[idx],
          tMax: preset.tMaxByRow?.[idx],
          leadingOps: preset.leadingOpsByRow?.[idx]
            ? preset.leadingOpsByRow[idx]!.map((op) => ({ ...op }))
            : undefined,
        }))
      );
      const params = preset.defaultParams ?? {};
      preset.expressions.forEach((_, idx) => {
        const compiled = compiledMap.get(`${preset.id}-${idx}`)!;
        assert.equal(compiled.error, null, `${preset.id} compile error: ${compiled.error}`);
        const plotSet = evaluateLeadingChain(
          preset.leadingOpsByRow?.[idx],
          leafPlotSet(compiled, params),
          {
            params,
            isImplicit: compiled.kind === 'implicit' || compiled.kind === 'inequality',
            resolvedDefs: compiled.resolvedDefinitions,
          }
        );
        assert.equal(plotSet.error, null, `${preset.id} union error: ${plotSet.error}`);
        assert.ok(plotSet.branches.length >= 3, `${preset.id} expected >= 3 branches`);
      });
    }
  });

  it('parses y=kx in Indexed Union mode as k * x fanning through the origin, not a single kx variable', () => {
    const unionOp = [{ kind: 'union' as const, var: 'k', from: '-2', to: '2' }];
    const compiled = compileGraphList([
      { id: 'fan', source: 'y=kx', leadingOps: unionOp },
    ]).get('fan')!;

    assert.equal(compiled.error, null);
    assert.equal(compiled.kind, 'explicit-y');
    assert.deepEqual(compiled.symbols, ['k']);

    const plotSet = evaluateLeadingChain(unionOp, leafPlotSet(compiled, {}), {
      params: {},
      resolvedDefs: compiled.resolvedDefinitions,
    });
    assert.equal(plotSet.error, null);
    assert.equal(plotSet.branches.length, 5);

    // Every branch passes through (0, 0) and has slope k = -2, -1, 0, 1, 2
    const slopes = plotSet.branches.map((branch) => {
      assert.equal(compiled.evaluate({ ...branch.scope, x: 0 }) + 0, 0);
      const yAtTwo = compiled.evaluate({ ...branch.scope, x: 2 });
      const slope = compiled.evaluateSlope?.({ ...branch.scope, x: 2 });
      assert.equal(yAtTwo, 2 * branch.scope.k);
      assert.equal(slope, branch.scope.k);
      return branch.scope.k;
    });
    assert.deepEqual(slopes, [-2, -1, 0, 1, 2]);
  });

  it('handles juxtaposed multiplication precedence, union/parametric/polar forms, and preserves multi-letter & defined names', () => {
    const unionK = [{ kind: 'union' as const, var: 'k', from: '1', to: '3' }];
    const compiled = compileGraphList([
      { id: 'defDx', source: 'dx = 0.5' },
      { id: 'plainKx', source: 'y = kx' },
      { id: 'powPrec', source: 'y = kx^2', leadingOps: unionK },
      { id: 'sinKx', source: 'y = sin(kx)', leadingOps: unionK },
      { id: 'kSinX', source: 'y = ksin(x)', leadingOps: unionK },
      { id: 'vertUnion', source: 'kx = 1', leadingOps: unionK },
      { id: 'hyperbola', source: 'xy = 1' },
      { id: 'lineMb', source: 'y = mx + b' },
      { id: 'explicitX', source: 'x = ky', leadingOps: unionK },
      { id: 'paramKt', source: '(cos(kt), sin(kt))', leadingOps: unionK },
      { id: 'polarKtheta', source: 'r = cos(ktheta)', leadingOps: unionK },
      { id: 'sumKx', source: 'y = sum(k=1, 3)[kx]' },
      { id: 'diffKx2', source: 'y = diff(kx^2, x)' },
      { id: 'usesDx', source: 'y = sin(x + dx)' },
      { id: 'greekAndSub', source: 'y = alpha * x + x0 + 1e-3 * freq' },
    ]);

    // Plain y = kx (without union) uses slider k, not slider kx
    const plainKx = compiled.get('plainKx')!;
    assert.equal(plainKx.error, null);
    assert.deepEqual(plainKx.symbols, ['k']);
    assert.equal(plainKx.evaluate({ x: 4, k: 3 }), 12);

    // Precedence: y = kx^2 must be k * (x^2), NOT (k * x)^2
    const powPrec = compiled.get('powPrec')!;
    assert.equal(powPrec.error, null);
    assert.deepEqual(powPrec.symbols, ['k']);
    assert.equal(powPrec.evaluate({ x: 3, k: 2 }), 18);

    // sin(kx) and ksin(x)
    const sinKx = compiled.get('sinKx')!;
    assert.equal(sinKx.error, null);
    assert.ok(Math.abs(sinKx.evaluate({ x: Math.PI / 4, k: 2 }) - 1) < 1e-9);

    const kSinX = compiled.get('kSinX')!;
    assert.equal(kSinX.error, null);
    assert.ok(Math.abs(kSinX.evaluate({ x: Math.PI / 2, k: 3 }) - 3) < 1e-9);

    // kx = 1 under union k is implicit (not a constant definition)
    const vertUnion = compiled.get('vertUnion')!;
    assert.equal(vertUnion.error, null);
    assert.equal(vertUnion.kind, 'implicit');
    assert.equal(vertUnion.evaluate({ x: 0.5, y: 0, k: 2 }), 0);

    // xy = 1 is implicit hyperbola (not a constant definition)
    const hyperbola = compiled.get('hyperbola')!;
    assert.equal(hyperbola.error, null);
    assert.equal(hyperbola.kind, 'implicit');
    assert.equal(hyperbola.evaluate({ x: 2, y: 0.5 }), 0);

    // y = mx + b
    const lineMb = compiled.get('lineMb')!;
    assert.equal(lineMb.error, null);
    assert.deepEqual(lineMb.symbols, ['b', 'm']);
    assert.equal(lineMb.evaluate({ x: 3, m: 2, b: 1 }), 7);

    // x = ky is explicit-x
    const explicitX = compiled.get('explicitX')!;
    assert.equal(explicitX.error, null);
    assert.equal(explicitX.kind, 'explicit-x');
    assert.equal(explicitX.evaluate({ y: 4, k: 2 }), 8);

    // Parametric (cos(kt), sin(kt)) and polar r = cos(ktheta)
    const paramKt = compiled.get('paramKt')!;
    assert.equal(paramKt.error, null);
    assert.equal(paramKt.kind, 'parametric');
    assert.deepEqual(paramKt.symbols, ['k']);

    const polarKtheta = compiled.get('polarKtheta')!;
    assert.equal(polarKtheta.error, null);
    assert.equal(polarKtheta.kind, 'polar');
    assert.deepEqual(polarKtheta.symbols, ['k']);

    // sum(k=1, 3)[kx] = 6x, diff(kx^2, x) = 2kx
    const sumKx = compiled.get('sumKx')!;
    assert.equal(sumKx.error, null);
    assert.deepEqual(sumKx.symbols, []);
    assert.equal(sumKx.evaluate({ x: 2 }), 12);

    const diffKx2 = compiled.get('diffKx2')!;
    assert.equal(diffKx2.error, null);
    assert.deepEqual(diffKx2.symbols, ['k']);
    assert.equal(diffKx2.evaluate({ x: 3, k: 2 }), 12);

    // User-defined dx = 0.5 stays intact as dx in y = sin(x + dx)
    const usesDx = compiled.get('usesDx')!;
    assert.equal(usesDx.error, null);
    assert.deepEqual(usesDx.symbols, []);
    assert.ok(Math.abs(usesDx.evaluate({ x: 0 }) - Math.sin(0.5)) < 1e-9);

    // Greek names, subscripted names, multi-letter sliders, and scientific notation stay intact
    const greekAndSub = compiled.get('greekAndSub')!;
    assert.equal(greekAndSub.error, null);
    assert.deepEqual(greekAndSub.symbols, ['alpha', 'freq', 'x0']);
    assert.ok(
      Math.abs(
        greekAndSub.evaluate({ x: 2, alpha: 3, x0: 1, freq: 1000 }) - 8
      ) < 1e-9
    );
  });
});
