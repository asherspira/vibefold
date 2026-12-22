/**
 * Verification suite for the MacTutor Famous Curves presets (`mactutorPresets.ts`).
 *
 * Covers:
 * - Preset counts, category membership, unique IDs, and registry lookup
 * - Complete CC BY-SA 4.0 attribution metadata on every preset and category
 * - Clean compilation, expected plot kinds, and full defaultParams coverage
 * - Real sampler geometry inside both the default [-6, 6] x [-6, 6] viewport and
 *   each preset's previewBounds
 * - Mathematical spot-checks for adapted formulas (Watt's Curve polar-to-implicit
 *   equivalence, Astroid/Lamé 4-quadrant abs(), Trident `g` parameter, Cissoid
 *   pole removal, Tractrix two-branch symmetry, Fermat/Lituus opposite arms)
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compileGraphList,
  isCompiledParametric,
  sampleExplicitCurve,
  sampleParametricCurve,
  type GraphBounds,
  type GraphPlotKind,
} from './graphCore.ts';
import { sampleImplicitField } from './implicit.ts';
import {
  GRAPH_EXPRESSION_PRESETS,
  GRAPH_PRESET_CATEGORIES,
  MACTUTOR_CURVES_ATTRIBUTION,
  MACTUTOR_GRAPH_PRESETS,
  MACTUTOR_PRESET_CATEGORIES,
  findGraphExpressionPreset,
  type GraphExpressionPreset,
  type GraphPresetCategory,
} from './presets.ts';

const DEFAULT_VIEWPORT: GraphBounds = {
  minX: -6,
  maxX: 6,
  minY: -6,
  maxY: 6,
};

const EXPECTED_CATEGORY_COUNTS: Record<string, number> = {
  'mactutor-implicit-conics-cubics': 11,
  'mactutor-implicit-quartics': 24,
  'mactutor-explicit': 7,
  'mactutor-polar': 9,
  'mactutor-parametric': 11,
};

const EXPECTED_CATEGORY_KIND: Record<string, GraphPlotKind> = {
  'mactutor-implicit-conics-cubics': 'implicit',
  'mactutor-implicit-quartics': 'implicit',
  'mactutor-explicit': 'explicit-y',
  'mactutor-polar': 'polar',
  'mactutor-parametric': 'parametric',
};

const EXPECTED_CUSTOM_RANGE_IDS = new Set([
  'mactutor-equiangular',
  'mactutor-fermats',
  'mactutor-freeths',
  'mactutor-hyperbolic',
  'mactutor-lituus',
  'mactutor-spiral',
  'mactutor-cycloid',
  'mactutor-involute',
  'mactutor-tractrix',
]);

function compilePreset(preset: GraphExpressionPreset) {
  return compileGraphList(
    preset.expressions.map((source, idx) => {
      const ops = preset.leadingOpsByRow?.[idx];
      return {
        id: `${preset.id}-${idx}`,
        source,
        tMin: preset.tMinByRow?.[idx],
        tMax: preset.tMaxByRow?.[idx],
        leadingOps: ops ? [...ops] : undefined,
      };
    })
  );
}

function countPointsInBounds(
  strips: readonly Float64Array[],
  bounds: GraphBounds
): number {
  let count = 0;
  for (const strip of strips) {
    for (let i = 0; i + 1 < strip.length; i += 2) {
      const x = strip[i];
      const y = strip[i + 1];
      if (
        Number.isFinite(x) &&
        Number.isFinite(y) &&
        x >= bounds.minX &&
        x <= bounds.maxX &&
        y >= bounds.minY &&
        y <= bounds.maxY
      ) {
        count++;
      }
    }
  }
  return count;
}

function countSegmentsInBounds(
  segments: Float64Array,
  bounds: GraphBounds
): number {
  let count = 0;
  for (let i = 0; i + 3 < segments.length; i += 4) {
    const x0 = segments[i];
    const y0 = segments[i + 1];
    const x1 = segments[i + 2];
    const y1 = segments[i + 3];
    if (
      Number.isFinite(x0) &&
      Number.isFinite(y0) &&
      Number.isFinite(x1) &&
      Number.isFinite(y1) &&
      ((x0 >= bounds.minX &&
        x0 <= bounds.maxX &&
        y0 >= bounds.minY &&
        y0 <= bounds.maxY) ||
        (x1 >= bounds.minX &&
          x1 <= bounds.maxX &&
          y1 >= bounds.minY &&
          y1 <= bounds.maxY))
    ) {
      count++;
    }
  }
  return count;
}

test('MacTutor preset catalog registers all 62 curves (64 rows) across 5 categories', () => {
  assert.equal(MACTUTOR_PRESET_CATEGORIES.length, 5);
  assert.equal(MACTUTOR_GRAPH_PRESETS.length, 62);

  const totalRows = MACTUTOR_GRAPH_PRESETS.reduce(
    (acc, preset) => acc + preset.expressions.length,
    0
  );
  assert.equal(totalRows, 64);

  const categoryIds = new Set<GraphPresetCategory>(
    GRAPH_PRESET_CATEGORIES.map((c) => c.id)
  );
  const countsByCategory: Record<string, number> = {};
  const seenIds = new Set<string>();

  for (const cat of MACTUTOR_PRESET_CATEGORIES) {
    assert.ok(categoryIds.has(cat.id), `category "${cat.id}" missing from registry`);
    countsByCategory[cat.id] = 0;
  }

  for (const preset of MACTUTOR_GRAPH_PRESETS) {
    assert.ok(preset.id.startsWith('mactutor-'), `unexpected id "${preset.id}"`);
    assert.ok(!seenIds.has(preset.id), `duplicate id "${preset.id}"`);
    seenIds.add(preset.id);

    assert.equal(
      findGraphExpressionPreset(preset.id),
      preset,
      `preset "${preset.id}" not returned by findGraphExpressionPreset`
    );
    assert.ok(
      GRAPH_EXPRESSION_PRESETS.includes(preset),
      `preset "${preset.id}" not included in GRAPH_EXPRESSION_PRESETS`
    );

    countsByCategory[preset.category] =
      (countsByCategory[preset.category] ?? 0) + 1;
  }

  assert.deepEqual(countsByCategory, EXPECTED_CATEGORY_COUNTS);
});

test('every MacTutor category and preset carries complete CC BY-SA 4.0 attribution', () => {
  assert.equal(MACTUTOR_CURVES_ATTRIBUTION.authors, 'JOC / EFR');
  assert.equal(MACTUTOR_CURVES_ATTRIBUTION.licenseName, 'CC BY-SA 4.0');
  assert.equal(
    MACTUTOR_CURVES_ATTRIBUTION.licenseUrl,
    'https://creativecommons.org/licenses/by-sa/4.0/'
  );
  assert.equal(
    MACTUTOR_CURVES_ATTRIBUTION.sourceUrl,
    'https://mathshistory.st-andrews.ac.uk/Curves/'
  );

  for (const cat of MACTUTOR_PRESET_CATEGORIES) {
    assert.ok(cat.attribution, `category "${cat.id}" missing attribution`);
    assert.equal(cat.attribution.authors, 'JOC / EFR');
    assert.equal(cat.attribution.licenseName, 'CC BY-SA 4.0');
    assert.equal(
      cat.attribution.licenseUrl,
      'https://creativecommons.org/licenses/by-sa/4.0/'
    );
    assert.ok(
      cat.attribution.sourceUrl.startsWith(
        'https://mathshistory.st-andrews.ac.uk/Curves/'
      )
    );
  }

  for (const preset of MACTUTOR_GRAPH_PRESETS) {
    assert.ok(preset.attribution, `preset "${preset.id}" missing attribution`);
    assert.equal(preset.attribution.authors, 'JOC / EFR');
    assert.equal(preset.attribution.licenseName, 'CC BY-SA 4.0');
    assert.equal(
      preset.attribution.licenseUrl,
      'https://creativecommons.org/licenses/by-sa/4.0/'
    );
    assert.ok(
      preset.attribution.sourceUrl.startsWith(
        'https://mathshistory.st-andrews.ac.uk/Curves/'
      ) && preset.attribution.sourceUrl.endsWith('/'),
      `preset "${preset.id}" has malformed sourceUrl "${preset.attribution.sourceUrl}"`
    );
  }
});

test('all 62 MacTutor presets compile cleanly, match expected plot kind, and cover all free symbols', () => {
  for (const preset of MACTUTOR_GRAPH_PRESETS) {
    const compiled = compilePreset(preset);
    const expectedKind = EXPECTED_CATEGORY_KIND[preset.category];
    const defaultParams = preset.defaultParams ?? {};

    if (EXPECTED_CUSTOM_RANGE_IDS.has(preset.id)) {
      assert.ok(
        preset.tMinByRow && preset.tMaxByRow,
        `preset "${preset.id}" should specify custom tMinByRow/tMaxByRow`
      );
      assert.equal(preset.tMinByRow.length, preset.expressions.length);
      assert.equal(preset.tMaxByRow.length, preset.expressions.length);
    }

    const usedSymbols = new Set<string>();
    for (let idx = 0; idx < preset.expressions.length; idx++) {
      const rowId = `${preset.id}-${idx}`;
      const expr = compiled.get(rowId);
      assert.ok(expr, `missing compiled row "${rowId}"`);
      assert.equal(
        expr.error,
        null,
        `preset "${preset.id}" row ${idx} failed to compile: ${expr.error}`
      );
      assert.equal(
        expr.kind,
        expectedKind,
        `preset "${preset.id}" row ${idx} compiled as "${expr.kind}", expected "${expectedKind}"`
      );
      for (const sym of expr.symbols) {
        usedSymbols.add(sym);
        assert.ok(
          Object.prototype.hasOwnProperty.call(defaultParams, sym),
          `preset "${preset.id}" row ${idx} uses symbol "${sym}" missing from defaultParams`
        );
        assert.ok(
          Number.isFinite(defaultParams[sym]),
          `preset "${preset.id}" defaultParams["${sym}"] must be finite`
        );
      }
    }

    for (const key of Object.keys(defaultParams)) {
      assert.ok(
        usedSymbols.has(key),
        `preset "${preset.id}" declares unused defaultParam "${key}"`
      );
    }
  }
});

test('every MacTutor curve row produces visible geometry in default viewport and previewBounds', () => {
  for (const preset of MACTUTOR_GRAPH_PRESETS) {
    const compiled = compilePreset(preset);
    const params = preset.defaultParams ?? {};
    const previewBounds: GraphBounds = preset.previewBounds
      ? {
          minX: preset.previewBounds.xMin,
          maxX: preset.previewBounds.xMax,
          minY: preset.previewBounds.yMin,
          maxY: preset.previewBounds.yMax,
        }
      : DEFAULT_VIEWPORT;

    for (let idx = 0; idx < preset.expressions.length; idx++) {
      const rowId = `${preset.id}-${idx}`;
      const expr = compiled.get(rowId);
      assert.ok(expr && expr.error === null);

      const checkBounds = (bounds: GraphBounds, label: string) => {
        if (expr.kind === 'implicit') {
          const res = sampleImplicitField(expr, params, bounds, 128);
          const count = countSegmentsInBounds(res.segments, bounds);
          assert.ok(
            count >= 4,
            `implicit preset "${preset.id}" row ${idx} produced only ${count} segments in ${label}`
          );
        } else if (expr.kind === 'explicit-y' || expr.kind === 'explicit-x') {
          const sampled = sampleExplicitCurve(expr, params, bounds, 512);
          const count = countPointsInBounds(sampled.strips, bounds);
          assert.ok(
            count >= 10,
            `explicit preset "${preset.id}" row ${idx} produced only ${count} visible points in ${label}`
          );
        } else if (isCompiledParametric(expr)) {
          const [tMin, tMax] = expr.evaluateRange(params);
          assert.ok(
            Number.isFinite(tMin) && Number.isFinite(tMax) && tMax > tMin,
            `preset "${preset.id}" row ${idx} has invalid range [${tMin}, ${tMax}]`
          );
          const sampled = sampleParametricCurve(
            expr,
            params,
            tMin,
            tMax,
            bounds,
            1024
          );
          const count = countPointsInBounds(sampled.strips, bounds);
          assert.ok(
            count >= 10,
            `${expr.kind} preset "${preset.id}" row ${idx} produced only ${count} visible points in ${label}`
          );
        } else {
          assert.fail(
            `unexpected plot kind "${expr.kind}" for preset "${preset.id}" row ${idx}`
          );
        }
      };

      checkBounds(DEFAULT_VIEWPORT, 'default viewport [-6, 6]^2');
      checkBounds(previewBounds, 'previewBounds');
    }
  }
});

test('mathematical spot-check: Watt’s Curve implicit form matches MacTutor polar ± branches', () => {
  const preset = findGraphExpressionPreset('mactutor-watts');
  assert.ok(preset);
  const compiled = compilePreset(preset).get('mactutor-watts-0');
  assert.ok(compiled && compiled.error === null && compiled.kind === 'implicit');

  const params = preset.defaultParams!;
  const { a, b, c } = params;
  let checkedPoints = 0;

  for (let k = 0; k < 48; k++) {
    const theta = (k / 48) * 2 * Math.PI;
    const disc = c * c - a * a * Math.cos(theta) * Math.cos(theta);
    if (disc < 0) continue;
    const root = Math.sqrt(disc);
    for (const sign of [-1, 1]) {
      const rSq = b * b - (a * Math.sin(theta) + sign * root) ** 2;
      if (rSq < 0) continue;
      const r = Math.sqrt(rSq);
      const x = r * Math.cos(theta);
      const y = r * Math.sin(theta);
      const val = compiled.evaluate({ ...params, x, y });
      assert.ok(
        Math.abs(val) < 1e-8,
        `Watt's Curve residual ${val} at theta=${theta}, sign=${sign}`
      );
      checkedPoints++;
    }
  }

  assert.ok(checkedPoints >= 40, `expected >= 40 valid Watt's Curve points, got ${checkedPoints}`);
});

test('mathematical spot-check: Astroid and Lamé Curve stay real and symmetric in all four quadrants', () => {
  const astroid = findGraphExpressionPreset('mactutor-astroid')!;
  const astroidExpr = compilePreset(astroid).get('mactutor-astroid-0')!;
  const aVal = astroid.defaultParams!.a;
  for (const theta of [0.35, 1.1]) {
    const x = aVal * Math.cos(theta) ** 3;
    const y = aVal * Math.sin(theta) ** 3;
    for (const [sx, sy] of [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ]) {
      const residual = astroidExpr.evaluate({
        ...astroid.defaultParams!,
        x: sx * x,
        y: sy * y,
      });
      assert.ok(
        Math.abs(residual) < 1e-9,
        `Astroid residual ${residual} at (${sx * x}, ${sy * y})`
      );
    }
  }

  const lame = findGraphExpressionPreset('mactutor-lame')!;
  const lameExpr = compilePreset(lame).get('mactutor-lame-0')!;
  const { a, b, n } = lame.defaultParams!;
  const x0 = a * 0.6;
  const y0 = b * (1 - (x0 / a) ** n) ** (1 / n);
  for (const [sx, sy] of [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ]) {
    const residual = lameExpr.evaluate({
      ...lame.defaultParams!,
      x: sx * x0,
      y: sy * y0,
    });
    assert.ok(
      Math.abs(residual) < 1e-9,
      `Lamé residual ${residual} at (${sx * x0}, ${sy * y0})`
    );
  }
});

test('mathematical spot-check: Trident of Newton uses `g` instead of reserved Euler `e`', () => {
  const trident = findGraphExpressionPreset('mactutor-trident')!;
  const expr = compilePreset(trident).get('mactutor-trident-0')!;
  assert.ok(expr.symbols.includes('g'));
  assert.ok(!expr.symbols.includes('e'));

  const params = trident.defaultParams!;
  const { c, d, g, f } = params;
  for (const x of [-2, -0.5, 0.5, 2]) {
    const y = c * x * x + d * x + g + f / x;
    const residual = expr.evaluate({ ...params, x, y });
    assert.ok(
      Math.abs(residual) < 1e-9,
      `Trident residual ${residual} at x=${x}, y=${y}`
    );
  }
});

test('mathematical spot-check: Cissoid of Diocles removes the x = 2a division pole', () => {
  const cissoid = findGraphExpressionPreset('mactutor-cissoid')!;
  const expr = compilePreset(cissoid).get('mactutor-cissoid-0')!;
  const params = cissoid.defaultParams!;
  const { a } = params;

  // Cusp at origin
  assert.ok(Math.abs(expr.evaluate({ ...params, x: 0, y: 0 })) < 1e-12);
  // At asymptote x = 2a, polynomial form stays finite (no division by zero)
  const atAsymptote = expr.evaluate({ ...params, x: 2 * a, y: 1 });
  assert.ok(Number.isFinite(atAsymptote));
  // Valid curve point x = a -> y = ±a
  assert.ok(Math.abs(expr.evaluate({ ...params, x: a, y: a })) < 1e-12);
  assert.ok(Math.abs(expr.evaluate({ ...params, x: a, y: -a })) < 1e-12);
});

test('mathematical spot-check: Tractrix covers both symmetric y branches on [-4, 4]', () => {
  const tractrix = findGraphExpressionPreset('mactutor-tractrix')!;
  const expr = compilePreset(tractrix).get('mactutor-tractrix-0')!;
  assert.ok(isCompiledParametric(expr));
  const params = tractrix.defaultParams!;
  const [tMin, tMax] = expr.evaluateRange(params);
  assert.equal(tMin, -4);
  assert.equal(tMax, 4);

  const [xp, yp] = expr.evaluatePoint(1.5, params);
  const [xn, yn] = expr.evaluatePoint(-1.5, params);
  assert.ok(Math.abs(xp - xn) < 1e-9, 'Tractrix x(t) should be even');
  assert.ok(Math.abs(yp + yn) < 1e-9, 'Tractrix y(t) should be odd');
  assert.ok(yp > 0 && yn < 0);
});

test('mathematical spot-check: Fermat’s Spiral and Lituus dual rows are exact opposite arms', () => {
  for (const id of ['mactutor-fermats', 'mactutor-lituus']) {
    const preset = findGraphExpressionPreset(id)!;
    assert.equal(preset.expressions.length, 2);
    const compiled = compilePreset(preset);
    const arm0 = compiled.get(`${id}-0`)!;
    const arm1 = compiled.get(`${id}-1`)!;
    assert.ok(isCompiledParametric(arm0) && isCompiledParametric(arm1));

    const params = preset.defaultParams!;
    for (const t of [0.5, 2.0, 5.0, 10.0]) {
      const [x0, y0] = arm0.evaluatePoint(t, params);
      const [x1, y1] = arm1.evaluatePoint(t, params);
      assert.ok(Number.isFinite(x0) && Number.isFinite(y0));
      assert.ok(
        Math.abs(x0 + x1) < 1e-9 && Math.abs(y0 + y1) < 1e-9,
        `${id} arms at t=${t} should be opposite: (${x0}, ${y0}) vs (${x1}, ${y1})`
      );
    }
  }
});
