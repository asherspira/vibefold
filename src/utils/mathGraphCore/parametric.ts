/**
 * Pure, framework-agnostic parametric `(x(t), y(t))` and polar `r = f(t)` /
 * `r = f(theta)` curve parser, compiler, and sampler for Catastrophe Lab.
 *
 * Intentionally depends ONLY on `mathjs` and sibling `mathGraphCore` files —
 * zero React, DOM, Canvas, or application-specific imports so `mathGraphCore`
 * can be extracted into a shared library.
 */

import type { EvalFunction, MathNode } from 'mathjs';
import type { ResolvedDefinitions } from './definitions.ts';
import {
  beginSampleEval,
  type CompiledGraphExpr,
  type GraphBounds,
  type SampledCurve,
} from './graphCore.ts';

export const DEFAULT_PARAMETRIC_T_MIN = '0';
export const DEFAULT_PARAMETRIC_T_MAX = '2*pi';

export interface CompiledParametric extends CompiledGraphExpr {
  kind: 'parametric' | 'polar';
  /** Control-plane point at parameter t. Returns [NaN, NaN] when undefined. */
  evaluatePoint(
    t: number,
    vars: Readonly<Record<string, number>>
  ): [number, number];
  /** Evaluates the [tMin, tMax] domain expressions against current parameters. */
  evaluateRange(vars: Readonly<Record<string, number>>): [number, number];
}

export function isCompiledParametric(
  expr: CompiledGraphExpr | null | undefined
): expr is CompiledParametric {
  return (
    !!expr &&
    (expr.kind === 'parametric' || expr.kind === 'polar') &&
    typeof (expr as Partial<CompiledParametric>).evaluatePoint === 'function'
  );
}

export interface ParametricAstInspection {
  symbols: string[];
  calledFunctions: string[];
  usesX: boolean;
  usesY: boolean;
  unsupported: boolean;
}

export interface ParametricCompileHelpers {
  parseExpr: (
    src: string,
    opts?: { allowCoords?: boolean; allowCurveParams?: boolean }
  ) => { ast: MathNode | null; error: string | null };
  inspectAst: (node: MathNode) => ParametricAstInspection;
  compileAndProbe: (
    ast: MathNode,
    probeScope: Record<string, unknown>
  ) => { compiled: EvalFunction | null; error: string | null };
  resolveRowSymbols: (
    rawSymbols: readonly string[],
    calledFunctions: readonly string[],
    resolvedDefs: ResolvedDefinitions
  ) => { symbols: string[]; unavailableName: string | null };
  builtinConstants: Readonly<Record<string, number>>;
  coerceReal: (v: unknown) => number;
  validateAst?: (ast: MathNode) => string | null;
  expressionLeaksOuterXY?: (info: ParametricAstInspection) => boolean;
}

export type SplitTupleResult =
  | { matched: false }
  | { matched: true; xExpr: string; yExpr: string; error: null }
  | { matched: true; xExpr: ''; yExpr: ''; error: string };

/**
 * Detects a top-level `(xExpr, yExpr)` tuple by verifying that the opening `(`
 * matches the final `)` and splitting on the top-level comma inside.
 *
 * Returns `{ matched: false }` for non-tuple parenthesized expressions like
 * `(x + 1) * (x - 1)` or `(x^2 + 1)`.
 */
export function splitParametricTuple(source: string): SplitTupleResult {
  const trimmed = source.trim();
  if (!trimmed.startsWith('(') || !trimmed.endsWith(')')) {
    return { matched: false };
  }

  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  const commaIndices: number[] = [];

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '(') {
      parenDepth++;
    } else if (ch === ')') {
      parenDepth--;
      if (parenDepth < 0) return { matched: false };
      // If outer '(' closes before the final character, this is NOT a single outer tuple
      // (e.g. `(x + 1) * (x - 1)` or `(1, 2), (3, 4)`).
      if (parenDepth === 0 && i !== trimmed.length - 1) {
        return { matched: false };
      }
    } else if (ch === '[') {
      bracketDepth++;
    } else if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
    } else if (ch === '{') {
      braceDepth++;
    } else if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
    } else if (
      ch === ',' &&
      parenDepth === 1 &&
      bracketDepth === 0 &&
      braceDepth === 0
    ) {
      commaIndices.push(i);
    }
  }

  if (parenDepth !== 0) {
    return { matched: false };
  }

  // No top-level comma inside outer parentheses -> ordinary parenthesized expression `(x^2)`
  if (commaIndices.length === 0) {
    return { matched: false };
  }

  if (commaIndices.length > 1) {
    return {
      matched: true,
      xExpr: '',
      yExpr: '',
      error: 'Parametric tuple must have exactly two components (x(t), y(t))',
    };
  }

  const commaIdx = commaIndices[0];
  const xExpr = trimmed.slice(1, commaIdx).trim();
  const yExpr = trimmed.slice(commaIdx + 1, trimmed.length - 1).trim();

  if (!xExpr || !yExpr) {
    return {
      matched: true,
      xExpr: '',
      yExpr: '',
      error: 'Parametric tuple must have both x(t) and y(t) expressions',
    };
  }

  return { matched: true, xExpr, yExpr, error: null };
}

function makeParametricError(
  kind: 'parametric' | 'polar',
  error: string,
  symbols: readonly string[] = []
): CompiledParametric {
  return {
    kind,
    op: '=',
    symbols,
    error,
    evaluate: () => NaN,
    evaluatePoint: () => [NaN, NaN],
    evaluateRange: () => [NaN, NaN],
  };
}

function parseAndInspectRangeBound(
  rawText: string | undefined,
  fallbackText: string,
  label: 't min' | 't max',
  helpers: ParametricCompileHelpers
): { ast: MathNode | null; info: ParametricAstInspection | null; error: string | null } {
  const text = (rawText ?? '').trim() || fallbackText;
  const parsed = helpers.parseExpr(text, { allowCoords: false, allowCurveParams: false });
  if (parsed.error !== null || !parsed.ast) {
    return { ast: null, info: null, error: `Invalid ${label}: ${parsed.error ?? 'syntax error'}` };
  }
  const info = helpers.inspectAst(parsed.ast);
  if (info.unsupported) {
    return { ast: null, info: null, error: `Invalid ${label}: unsupported expression form` };
  }
  if (
    info.usesX ||
    info.usesY ||
    info.symbols.includes('t') ||
    info.symbols.includes('theta')
  ) {
    return {
      ast: null,
      info: null,
      error: `${label} cannot depend on x, y, t, or theta`,
    };
  }
  if (helpers.validateAst) {
    const arityError = helpers.validateAst(parsed.ast);
    if (arityError !== null) {
      return { ast: null, info: null, error: `Invalid ${label}: ${arityError}` };
    }
  }
  return { ast: parsed.ast, info, error: null };
}

interface PreparedRange {
  minCompiled: EvalFunction;
  maxCompiled: EvalFunction;
  rangeSymbols: string[];
  error: string | null;
}

export function prepareParametricRange(
  tMinRaw: string | undefined,
  tMaxRaw: string | undefined,
  resolvedDefs: ResolvedDefinitions,
  helpers: ParametricCompileHelpers
): PreparedRange | { error: string } {
  const minParsed = parseAndInspectRangeBound(
    tMinRaw,
    DEFAULT_PARAMETRIC_T_MIN,
    't min',
    helpers
  );
  if (minParsed.error !== null || !minParsed.ast || !minParsed.info) {
    return { error: minParsed.error ?? 'Invalid t min' };
  }

  const maxParsed = parseAndInspectRangeBound(
    tMaxRaw,
    DEFAULT_PARAMETRIC_T_MAX,
    't max',
    helpers
  );
  if (maxParsed.error !== null || !maxParsed.ast || !maxParsed.info) {
    return { error: maxParsed.error ?? 'Invalid t max' };
  }

  const mergedRaw = Array.from(
    new Set<string>([...minParsed.info.symbols, ...maxParsed.info.symbols])
  );
  const mergedFns = Array.from(
    new Set<string>([
      ...minParsed.info.calledFunctions,
      ...maxParsed.info.calledFunctions,
    ])
  );

  const symRes = helpers.resolveRowSymbols(mergedRaw, mergedFns, resolvedDefs);
  if (symRes.unavailableName !== null) {
    return { error: `'${symRes.unavailableName}' is not available` };
  }
  if (
    helpers.expressionLeaksOuterXY &&
    (helpers.expressionLeaksOuterXY(minParsed.info) ||
      helpers.expressionLeaksOuterXY(maxParsed.info))
  ) {
    return { error: 't min/t max cannot depend on x or y' };
  }
  const rangeSymbols = symRes.symbols;

  const probeVars: Record<string, number> = {};
  for (let i = 0; i < rangeSymbols.length; i++) probeVars[rangeSymbols[i]] = 1;
  resolvedDefs.setActiveVars(probeVars);

  const probeScope: Record<string, unknown> = { ...helpers.builtinConstants };
  for (let i = 0; i < rangeSymbols.length; i++) probeScope[rangeSymbols[i]] = 1;
  resolvedDefs.applyLiveScope(probeVars, probeScope);

  const minRes = helpers.compileAndProbe(minParsed.ast, probeScope);
  if (minRes.error !== null || !minRes.compiled) {
    return { error: `Invalid t min: ${minRes.error ?? 'evaluation error'}` };
  }
  const maxRes = helpers.compileAndProbe(maxParsed.ast, probeScope);
  if (maxRes.error !== null || !maxRes.compiled) {
    return { error: `Invalid t max: ${maxRes.error ?? 'evaluation error'}` };
  }

  // If the range is independent of free sliders, verify tMax > tMin immediately
  if (rangeSymbols.length === 0) {
    let minVal = NaN;
    let maxVal = NaN;
    try {
      minVal = helpers.coerceReal(minRes.compiled.evaluate(probeScope));
      maxVal = helpers.coerceReal(maxRes.compiled.evaluate(probeScope));
    } catch {
      return { error: 'Invalid t range' };
    }
    if (!Number.isFinite(minVal)) {
      return { error: 'Invalid t min' };
    }
    if (!Number.isFinite(maxVal)) {
      return { error: 'Invalid t max' };
    }
    if (maxVal <= minVal) {
      return { error: 't max must be greater than t min' };
    }
  }

  return {
    minCompiled: minRes.compiled,
    maxCompiled: maxRes.compiled,
    rangeSymbols,
    error: null,
  };
}

function stripCurveParams(symbols: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < symbols.length; i++) {
    const s = symbols[i];
    if (s === 't' || s === 'theta') continue;
    out.push(s);
  }
  return out;
}

/**
 * Compiles a parametric curve tuple `(x(t), y(t))` together with its `tMin`/`tMax` range.
 */
export function compileParametricTuple(
  xExpr: string,
  yExpr: string,
  tMinRaw: string | undefined,
  tMaxRaw: string | undefined,
  resolvedDefs: ResolvedDefinitions,
  helpers: ParametricCompileHelpers
): CompiledParametric {
  const xParsed = helpers.parseExpr(xExpr);
  if (xParsed.error !== null || !xParsed.ast) {
    return makeParametricError('parametric', xParsed.error ?? 'Invalid x(t) expression');
  }
  const yParsed = helpers.parseExpr(yExpr);
  if (yParsed.error !== null || !yParsed.ast) {
    return makeParametricError('parametric', yParsed.error ?? 'Invalid y(t) expression');
  }

  const xInfo = helpers.inspectAst(xParsed.ast);
  const yInfo = helpers.inspectAst(yParsed.ast);

  if (xInfo.unsupported || yInfo.unsupported) {
    return makeParametricError('parametric', 'Unsupported expression form');
  }
  if (
    xInfo.usesX ||
    xInfo.usesY ||
    yInfo.usesX ||
    yInfo.usesY ||
    (helpers.expressionLeaksOuterXY &&
      (helpers.expressionLeaksOuterXY(xInfo) || helpers.expressionLeaksOuterXY(yInfo)))
  ) {
    return makeParametricError(
      'parametric',
      'Parametric expressions cannot use x or y'
    );
  }

  if (helpers.validateAst) {
    const xArity = helpers.validateAst(xParsed.ast);
    if (xArity !== null) {
      return makeParametricError('parametric', xArity);
    }
    const yArity = helpers.validateAst(yParsed.ast);
    if (yArity !== null) {
      return makeParametricError('parametric', yArity);
    }
  }

  const rawBodySyms = Array.from(new Set<string>([...xInfo.symbols, ...yInfo.symbols]));
  const bodyFns = Array.from(
    new Set<string>([...xInfo.calledFunctions, ...yInfo.calledFunctions])
  );
  const bodySymRes = helpers.resolveRowSymbols(rawBodySyms, bodyFns, resolvedDefs);
  if (bodySymRes.unavailableName !== null) {
    return makeParametricError(
      'parametric',
      `'${bodySymRes.unavailableName}' is not available`
    );
  }
  bodySymRes.symbols = stripCurveParams(bodySymRes.symbols);

  const rangeRes = prepareParametricRange(tMinRaw, tMaxRaw, resolvedDefs, helpers);
  if (rangeRes.error !== null || !('minCompiled' in rangeRes)) {
    return makeParametricError('parametric', rangeRes.error ?? 'Invalid t range', bodySymRes.symbols);
  }

  const symbols = Array.from(
    new Set<string>([...bodySymRes.symbols, ...rangeRes.rangeSymbols])
  ).sort();

  const probeVars: Record<string, number> = { t: 1, theta: 1 };
  for (let i = 0; i < symbols.length; i++) probeVars[symbols[i]] = 1;
  resolvedDefs.setActiveVars(probeVars);

  const probeScope: Record<string, unknown> = {
    ...helpers.builtinConstants,
  };
  for (let i = 0; i < symbols.length; i++) probeScope[symbols[i]] = 1;
  resolvedDefs.applyLiveScope(probeVars, probeScope);
  probeScope.t = 1;
  probeScope.theta = 1;

  const xCompiledRes = helpers.compileAndProbe(xParsed.ast, probeScope);
  if (xCompiledRes.error !== null || !xCompiledRes.compiled) {
    return makeParametricError('parametric', xCompiledRes.error ?? 'Invalid x(t) expression', symbols);
  }
  const yCompiledRes = helpers.compileAndProbe(yParsed.ast, probeScope);
  if (yCompiledRes.error !== null || !yCompiledRes.compiled) {
    return makeParametricError('parametric', yCompiledRes.error ?? 'Invalid y(t) expression', symbols);
  }

  const xCompiled = xCompiledRes.compiled;
  const yCompiled = yCompiledRes.compiled;
  const { minCompiled, maxCompiled } = rangeRes;

  const evalScope: Record<string, unknown> = { ...helpers.builtinConstants };
  for (let i = 0; i < symbols.length; i++) evalScope[symbols[i]] = 0;
  resolvedDefs.applyLiveScope({}, evalScope);

  const rangeScope: Record<string, unknown> = { ...helpers.builtinConstants };
  for (let i = 0; i < symbols.length; i++) rangeScope[symbols[i]] = 0;
  resolvedDefs.applyLiveScope({}, rangeScope);

  return {
    kind: 'parametric',
    op: '=',
    symbols,
    error: null,
    evaluate: () => NaN,
    evaluatePoint(
      t: number,
      vars: Readonly<Record<string, number>>
    ): [number, number] {
      if (!Number.isFinite(t)) return [NaN, NaN];
      beginSampleEval();
      const liveVars: Record<string, number> = { ...vars, t, theta: t };
      resolvedDefs.setActiveVars(liveVars);
      for (let i = 0; i < symbols.length; i++) {
        const name = symbols[i];
        const val = vars[name];
        evalScope[name] = typeof val === 'number' ? val : 0;
      }
      resolvedDefs.applyLiveScope(liveVars, evalScope);
      evalScope.t = t;
      evalScope.theta = t;
      try {
        const px = helpers.coerceReal(xCompiled.evaluate(evalScope));
        if (!Number.isFinite(px)) return [NaN, NaN];
        const py = helpers.coerceReal(yCompiled.evaluate(evalScope));
        if (!Number.isFinite(py)) return [NaN, NaN];
        return [px, py];
      } catch {
        return [NaN, NaN];
      }
    },
    evaluateRange(vars: Readonly<Record<string, number>>): [number, number] {
      beginSampleEval();
      resolvedDefs.setActiveVars(vars);
      for (let i = 0; i < symbols.length; i++) {
        const name = symbols[i];
        const val = vars[name];
        rangeScope[name] = typeof val === 'number' ? val : 0;
      }
      resolvedDefs.applyLiveScope(vars, rangeScope);
      try {
        const lo = helpers.coerceReal(minCompiled.evaluate(rangeScope));
        const hi = helpers.coerceReal(maxCompiled.evaluate(rangeScope));
        return [lo, hi];
      } catch {
        return [NaN, NaN];
      }
    },
  };
}

/**
 * Checks whether a parsed `r = rhs` row qualifies as a polar curve:
 * - LHS is exactly `r`
 * - RHS does not reference `x`, `y`, or `r`
 * - RHS uses `t` or `theta` as the angle parameter
 */
export function isPolarRhsInfo(rhsInfo: ParametricAstInspection): boolean {
  if (rhsInfo.usesX || rhsInfo.usesY) return false;
  if (rhsInfo.symbols.includes('r')) return false;
  return rhsInfo.symbols.includes('t') || rhsInfo.symbols.includes('theta');
}

/**
 * Compiles a polar curve `r = f(t)` / `r = f(theta)` together with its `tMin`/`tMax` range.
 * Converts polar `(r, t)` to Cartesian `(r * cos(t), r * sin(t))`.
 */
export function compilePolarRow(
  rhsAst: MathNode,
  rhsInfo: ParametricAstInspection,
  tMinRaw: string | undefined,
  tMaxRaw: string | undefined,
  resolvedDefs: ResolvedDefinitions,
  helpers: ParametricCompileHelpers
): CompiledParametric {
  if (rhsInfo.unsupported) {
    return makeParametricError('polar', 'Unsupported expression form');
  }
  if (
    rhsInfo.usesX ||
    rhsInfo.usesY ||
    (helpers.expressionLeaksOuterXY && helpers.expressionLeaksOuterXY(rhsInfo))
  ) {
    return makeParametricError('polar', 'Polar expressions cannot use x or y');
  }
  if (helpers.validateAst) {
    const arityError = helpers.validateAst(rhsAst);
    if (arityError !== null) {
      return makeParametricError('polar', arityError);
    }
  }

  const bodySymRes = helpers.resolveRowSymbols(
    rhsInfo.symbols,
    rhsInfo.calledFunctions,
    resolvedDefs
  );
  if (bodySymRes.unavailableName !== null) {
    return makeParametricError(
      'polar',
      `'${bodySymRes.unavailableName}' is not available`
    );
  }
  bodySymRes.symbols = stripCurveParams(bodySymRes.symbols);

  const rangeRes = prepareParametricRange(tMinRaw, tMaxRaw, resolvedDefs, helpers);
  if (rangeRes.error !== null || !('minCompiled' in rangeRes)) {
    return makeParametricError('polar', rangeRes.error ?? 'Invalid t range', bodySymRes.symbols);
  }

  const symbols = Array.from(
    new Set<string>([...bodySymRes.symbols, ...rangeRes.rangeSymbols])
  ).sort();

  const probeVars: Record<string, number> = { t: 1, theta: 1 };
  for (let i = 0; i < symbols.length; i++) probeVars[symbols[i]] = 1;
  resolvedDefs.setActiveVars(probeVars);

  const probeScope: Record<string, unknown> = {
    ...helpers.builtinConstants,
  };
  for (let i = 0; i < symbols.length; i++) probeScope[symbols[i]] = 1;
  resolvedDefs.applyLiveScope(probeVars, probeScope);
  probeScope.t = 1;
  probeScope.theta = 1;

  const rCompiledRes = helpers.compileAndProbe(rhsAst, probeScope);
  if (rCompiledRes.error !== null || !rCompiledRes.compiled) {
    return makeParametricError('polar', rCompiledRes.error ?? 'Invalid polar expression', symbols);
  }

  const rCompiled = rCompiledRes.compiled;
  const { minCompiled, maxCompiled } = rangeRes;

  const evalScope: Record<string, unknown> = { ...helpers.builtinConstants };
  for (let i = 0; i < symbols.length; i++) evalScope[symbols[i]] = 0;
  resolvedDefs.applyLiveScope({}, evalScope);

  const rangeScope: Record<string, unknown> = { ...helpers.builtinConstants };
  for (let i = 0; i < symbols.length; i++) rangeScope[symbols[i]] = 0;
  resolvedDefs.applyLiveScope({}, rangeScope);

  const evalRadius = (
    t: number,
    vars: Readonly<Record<string, number>>
  ): number => {
    if (!Number.isFinite(t)) return NaN;
    beginSampleEval();
    const liveVars: Record<string, number> = { ...vars, t, theta: t };
    resolvedDefs.setActiveVars(liveVars);
    for (let i = 0; i < symbols.length; i++) {
      const name = symbols[i];
      const val = vars[name];
      evalScope[name] = typeof val === 'number' ? val : 0;
    }
    resolvedDefs.applyLiveScope(liveVars, evalScope);
    evalScope.t = t;
    evalScope.theta = t;
    try {
      return helpers.coerceReal(rCompiled.evaluate(evalScope));
    } catch {
      return NaN;
    }
  };

  return {
    kind: 'polar',
    op: '=',
    symbols,
    error: null,
    evaluate(vars: Readonly<Record<string, number>>): number {
      const tVal = typeof vars.t === 'number' ? vars.t : vars.theta;
      return typeof tVal === 'number' ? evalRadius(tVal, vars) : NaN;
    },
    evaluatePoint(
      t: number,
      vars: Readonly<Record<string, number>>
    ): [number, number] {
      const r = evalRadius(t, vars);
      if (!Number.isFinite(r)) return [NaN, NaN];
      const px = r * Math.cos(t);
      const py = r * Math.sin(t);
      if (!Number.isFinite(px) || !Number.isFinite(py)) return [NaN, NaN];
      return [px, py];
    },
    evaluateRange(vars: Readonly<Record<string, number>>): [number, number] {
      beginSampleEval();
      resolvedDefs.setActiveVars(vars);
      for (let i = 0; i < symbols.length; i++) {
        const name = symbols[i];
        const val = vars[name];
        rangeScope[name] = typeof val === 'number' ? val : 0;
      }
      resolvedDefs.applyLiveScope(vars, rangeScope);
      try {
        const lo = helpers.coerceReal(minCompiled.evaluate(rangeScope));
        const hi = helpers.coerceReal(maxCompiled.evaluate(rangeScope));
        return [lo, hi];
      } catch {
        return [NaN, NaN];
      }
    },
  };
}

/**
 * Samples a compiled parametric or polar curve across `[tMin, tMax]`,
 * splitting into continuous strips at non-finite samples and at jumps larger
 * than 35% of the visible span (in either x or y) where the midpoint does not
 * fall between consecutive endpoints.
 */
export function sampleParametricCurve(
  expr: CompiledParametric,
  params: Readonly<Record<string, number>>,
  tMin: number,
  tMax: number,
  bounds: GraphBounds,
  samples: number
): SampledCurve {
  if (
    expr.error !== null ||
    (expr.kind !== 'parametric' && expr.kind !== 'polar') ||
    !Number.isFinite(tMin) ||
    !Number.isFinite(tMax) ||
    tMax <= tMin ||
    !Number.isFinite(bounds.minX) ||
    !Number.isFinite(bounds.maxX) ||
    !Number.isFinite(bounds.minY) ||
    !Number.isFinite(bounds.maxY)
  ) {
    return { strips: [] };
  }

  const n = Math.max(2, Math.floor(samples));
  const spanX = Math.max(bounds.maxX - bounds.minX, 1e-6);
  const spanY = Math.max(bounds.maxY - bounds.minY, 1e-6);
  const jumpThreshX = spanX * 0.35;
  const jumpThreshY = spanY * 0.35;

  const strips: Float64Array[] = [];
  let current: number[] = [];

  const flush = () => {
    if (current.length >= 4) {
      strips.push(Float64Array.from(current));
    }
    current = [];
  };

  let prevT = NaN;
  let prevX = NaN;
  let prevY = NaN;
  let hasPrev = false;

  const dt = (tMax - tMin) / (n - 1);

  for (let i = 0; i < n; i++) {
    const t = i === n - 1 ? tMax : tMin + i * dt;
    const [x, y] = expr.evaluatePoint(t, params);

    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      flush();
      hasPrev = false;
      continue;
    }

    if (hasPrev) {
      const jumpX = Math.abs(x - prevX);
      const jumpY = Math.abs(y - prevY);
      if (jumpX > jumpThreshX || jumpY > jumpThreshY) {
        const midT = 0.5 * (prevT + t);
        const [midX, midY] = expr.evaluatePoint(midT, params);
        const loX = prevX < x ? prevX : x;
        const hiX = prevX < x ? x : prevX;
        const loY = prevY < y ? prevY : y;
        const hiY = prevY < y ? y : prevY;

        const broken =
          !Number.isFinite(midX) ||
          !Number.isFinite(midY) ||
          (jumpX > jumpThreshX && (midX < loX || midX > hiX)) ||
          (jumpY > jumpThreshY && (midY < loY || midY > hiY));

        if (broken) {
          flush();
        }
      }
    }

    current.push(x, y);
    prevT = t;
    prevX = x;
    prevY = y;
    hasPrev = true;
  }

  flush();
  return { strips };
}
