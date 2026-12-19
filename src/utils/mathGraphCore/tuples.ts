/**
 * Tuple-list parser and point/polyline/family helpers for Catastrophe Lab.
 *
 * Intentionally depends ONLY on mathjs types and sibling mathGraphCore files.
 */

import type { EvalFunction, MathNode } from 'mathjs';
import type { ResolvedDefinitions } from './definitions.ts';
import { beginSampleEval, type CompiledGraphExpr } from './graphCore.ts';
import type { ParametricAstInspection, ParametricCompileHelpers } from './parametric.ts';

export type SplitTupleListResult =
  | { matched: false }
  | {
      matched: true;
      tuples: {
        xExpr: string;
        yExpr: string;
        xStart: number;
        xEnd: number;
        yStart: number;
        yEnd: number;
      }[];
      error: null;
    }
  | { matched: true; tuples: []; error: string };

export type DragTarget =
  | { kind: 'literal'; tupleIndex: number; component: 0 | 1; start: number; end: number }
  | { kind: 'symbol'; tupleIndex: number; component: 0 | 1; name: string }
  | { kind: 'fixed'; tupleIndex: number; component: 0 | 1 };

export interface CompiledPointList extends CompiledGraphExpr {
  kind: 'point' | 'polyline' | 'polyline-family';
  vertexCount: number;
  evaluateVertices(
    t: number,
    vars: Readonly<Record<string, number>>
  ): [number, number][];
  evaluateRange?(vars: Readonly<Record<string, number>>): [number, number];
  dragTargets: readonly DragTarget[];
}

export function isCompiledPointList(
  e: CompiledGraphExpr | null | undefined
): e is CompiledPointList {
  return (
    !!e &&
    (e.kind === 'point' || e.kind === 'polyline' || e.kind === 'polyline-family') &&
    typeof (e as CompiledPointList).evaluateVertices === 'function'
  );
}

const LITERAL_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function skipWs(src: string, idx: number): number {
  while (idx < src.length && /\s/.test(src[idx])) idx++;
  return idx;
}

type TupleSpan = {
  xExpr: string;
  yExpr: string;
  xStart: number;
  xEnd: number;
  yStart: number;
  yEnd: number;
};

function matchClosingParen(source: string, open: number): number {
  let depth = 0;
  for (let j = open; j < source.length; j++) {
    const ch = source[j];
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return j;
    }
  }
  return -1;
}

function shiftTuples(tuples: TupleSpan[], offset: number): TupleSpan[] {
  if (offset === 0) return tuples;
  return tuples.map((tuple) => ({
    ...tuple,
    xStart: tuple.xStart + offset,
    xEnd: tuple.xEnd + offset,
    yStart: tuple.yStart + offset,
    yEnd: tuple.yEnd + offset,
  }));
}

/**
 * If `source` is wrapped in one pair of parentheses that cover the whole row,
 * return the interior slice and its offset in `source`.
 */
function unwrapWholeRowParens(source: string): { inner: string; offset: number } | null {
  const start = skipWs(source, 0);
  if (source[start] !== '(') return null;
  const close = matchClosingParen(source, start);
  if (close < 0) return null;
  if (skipWs(source, close + 1) < source.length) return null;
  return { inner: source.slice(start + 1, close), offset: start + 1 };
}

/**
 * Detects a sequence of `(x, y)` tuples separated by top-level commas.
 * Does not unwrap an extra outer pair of parentheses.
 */
function splitTupleListUnwrapped(source: string): SplitTupleListResult {
  const trimmed = source.trim();
  if (!trimmed.startsWith('(')) return { matched: false };

  const tuples: TupleSpan[] = [];

  let i = skipWs(source, 0);
  while (i < source.length) {
    if (source[i] !== '(') return { matched: false };
    const open = i;
    const close = matchClosingParen(source, open);
    if (close < 0) {
      return { matched: true, tuples: [], error: 'Parenthesis ) expected' };
    }

    const inner = source.slice(open + 1, close);
    const commaIdxs: number[] = [];
    let p = 0;
    let b = 0;
    let c = 0;
    for (let k = 0; k < inner.length; k++) {
      const ch = inner[k];
      if (ch === '(') p++;
      else if (ch === ')') p--;
      else if (ch === '[') b++;
      else if (ch === ']') b--;
      else if (ch === '{') c++;
      else if (ch === '}') c--;
      else if (ch === ',' && p === 0 && b === 0 && c === 0) commaIdxs.push(k);
    }

    if (commaIdxs.length !== 1) {
      const after = skipWs(source, close + 1);
      if (tuples.length > 0) {
        return {
          matched: true,
          tuples: [],
          error: 'Each point must have exactly two coordinates (x, y)',
        };
      }
      if (commaIdxs.length === 0) {
        return { matched: false };
      }
      if (after < source.length && source[after] !== ',') {
        return { matched: false };
      }
      return {
        matched: true,
        tuples: [],
        error: 'Each point must have exactly two coordinates (x, y)',
      };
    }

    const comma = commaIdxs[0];
    const xRaw = inner.slice(0, comma);
    const yRaw = inner.slice(comma + 1);
    const xExpr = xRaw.trim();
    const yExpr = yRaw.trim();
    if (!xExpr || !yExpr) {
      return {
        matched: true,
        tuples: [],
        error: 'Each point must have exactly two coordinates (x, y)',
      };
    }
    const xStart = open + 1 + (xRaw.length - xRaw.trimStart().length);
    const yStart = open + 1 + comma + 1 + (yRaw.length - yRaw.trimStart().length);
    tuples.push({
      xExpr,
      yExpr,
      xStart,
      xEnd: xStart + xExpr.length,
      yStart,
      yEnd: yStart + yExpr.length,
    });

    i = skipWs(source, close + 1);
    if (i >= source.length) break;
    if (source[i] !== ',') {
      return { matched: false };
    }
    i = skipWs(source, i + 1);
    if (i >= source.length) {
      return { matched: true, tuples: [], error: "Expected a point (x, y) after ','" };
    }
  }

  if (tuples.length === 0) return { matched: false };
  return { matched: true, tuples, error: null };
}

/**
 * Detects a whole-row sequence of `(x, y)` tuples separated by top-level commas.
 * Optional outer parentheses wrapping 2+ tuples are ignored, so
 * `((0, 0), (1, 1))` is the same polyline as `(0, 0), (1, 1)`.
 * A single tuple whose coordinates are grouped, such as `((t + 1), (2 * t))`,
 * stays a single point / parametric curve.
 */
export function splitTupleList(source: string): SplitTupleListResult {
  let current = source;
  let offset = 0;
  for (let depth = 0; depth < 8; depth++) {
    const wrapped = unwrapWholeRowParens(current);
    if (!wrapped) break;
    const innerSplit = splitTupleListUnwrapped(wrapped.inner);
    if (innerSplit.matched && innerSplit.error === null && innerSplit.tuples.length >= 2) {
      return {
        matched: true,
        tuples: shiftTuples(innerSplit.tuples, offset + wrapped.offset),
        error: null,
      };
    }
    if (innerSplit.matched && innerSplit.error !== null) {
      return innerSplit;
    }
    const nested = splitTupleList(wrapped.inner);
    if (nested.matched && nested.error === null && nested.tuples.length >= 2) {
      return {
        matched: true,
        tuples: shiftTuples(nested.tuples, offset + wrapped.offset),
        error: null,
      };
    }
    if (nested.matched && nested.error !== null) {
      return nested;
    }
    break;
  }

  const split = splitTupleListUnwrapped(source);
  if (!split.matched || split.error !== null) return split;
  return split;
}

export function classifyDragComponent(
  expr: string,
  tupleIndex: number,
  component: 0 | 1,
  start: number,
  end: number,
  definedNames: ReadonlySet<string>
): DragTarget {
  const trimmed = expr.trim();
  if (LITERAL_RE.test(trimmed)) {
    return { kind: 'literal', tupleIndex, component, start, end };
  }
  if (IDENT_RE.test(trimmed) && !definedNames.has(trimmed)) {
    return { kind: 'symbol', tupleIndex, component, name: trimmed };
  }
  return { kind: 'fixed', tupleIndex, component };
}

export function formatDragLiteral(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 1000) / 1000;
  let text = rounded.toFixed(3).replace(/\.?0+$/, '');
  if (text === '-0') text = '0';
  return text;
}

export function rewriteLiteralInSource(
  source: string,
  start: number,
  end: number,
  value: number
): string {
  return source.slice(0, start) + formatDragLiteral(value) + source.slice(end);
}

export function dragTargetsFromSource(
  source: string,
  definedNames: ReadonlySet<string> = new Set()
): DragTarget[] {
  const trimmed = source.trim();
  let tupleSource = source;
  let offset = 0;
  if (/^\s*%[fF]?poly\b/i.test(source)) {
    const match = /%[fF]?poly/i.exec(source);
    if (!match) return [];
    offset = match.index + match[0].length;
    tupleSource = source.slice(offset);
  } else if (!trimmed.startsWith('(')) {
    return [];
  }
  const split = splitTupleList(tupleSource);
  if (!split.matched || split.error !== null) return [];
  const targets: DragTarget[] = [];
  for (let i = 0; i < split.tuples.length; i++) {
    targets.push(
      classifyDragComponent(
        split.tuples[i].xExpr,
        i,
        0,
        offset + split.tuples[i].xStart,
        offset + split.tuples[i].xEnd,
        definedNames
      )
    );
    targets.push(
      classifyDragComponent(
        split.tuples[i].yExpr,
        i,
        1,
        offset + split.tuples[i].yStart,
        offset + split.tuples[i].yEnd,
        definedNames
      )
    );
  }
  return targets;
}

function makePointError(
  kind: 'point' | 'polyline' | 'polyline-family',
  error: string
): CompiledPointList {
  return {
    kind,
    op: '=',
    symbols: [],
    error,
    vertexCount: 0,
    evaluate: () => NaN,
    evaluateVertices: () => [],
    dragTargets: [],
  };
}

export interface PreparedRangeOk {
  minCompiled: EvalFunction;
  maxCompiled: EvalFunction;
  rangeSymbols: string[];
  error: null;
}

export function compilePointList(
  tuples: readonly {
    xExpr: string;
    yExpr: string;
    xStart: number;
    xEnd: number;
    yStart: number;
    yEnd: number;
  }[],
  kind: 'point' | 'polyline' | 'polyline-family',
  tMinRaw: string | undefined,
  tMaxRaw: string | undefined,
  resolvedDefs: ResolvedDefinitions,
  helpers: ParametricCompileHelpers,
  prepareRange: (
    tMinRaw: string | undefined,
    tMaxRaw: string | undefined,
    resolvedDefs: ResolvedDefinitions,
    helpers: ParametricCompileHelpers
  ) => PreparedRangeOk | { error: string }
): CompiledPointList {
  const astPairs: { xAst: MathNode; yAst: MathNode }[] = [];
  const rawSymbols = new Set<string>();
  const calledFns = new Set<string>();

  for (let i = 0; i < tuples.length; i++) {
    const xParsed = helpers.parseExpr(tuples[i].xExpr);
    if (xParsed.error !== null || !xParsed.ast) {
      return makePointError(kind, xParsed.error ?? 'Invalid x coordinate');
    }
    const yParsed = helpers.parseExpr(tuples[i].yExpr);
    if (yParsed.error !== null || !yParsed.ast) {
      return makePointError(kind, yParsed.error ?? 'Invalid y coordinate');
    }
    const xInfo = helpers.inspectAst(xParsed.ast);
    const yInfo = helpers.inspectAst(yParsed.ast);
    if (xInfo.unsupported || yInfo.unsupported) {
      return makePointError(kind, 'Unsupported expression form');
    }
    if (
      xInfo.usesX ||
      xInfo.usesY ||
      yInfo.usesX ||
      yInfo.usesY ||
      (helpers.expressionLeaksOuterXY &&
        (helpers.expressionLeaksOuterXY(xInfo) || helpers.expressionLeaksOuterXY(yInfo)))
    ) {
      return makePointError(kind, 'Point and polyline coordinates cannot use x or y');
    }
    if (helpers.validateAst) {
      const xArity = helpers.validateAst(xParsed.ast);
      if (xArity !== null) return makePointError(kind, xArity);
      const yArity = helpers.validateAst(yParsed.ast);
      if (yArity !== null) return makePointError(kind, yArity);
    }
    for (const s of xInfo.symbols) rawSymbols.add(s);
    for (const s of yInfo.symbols) rawSymbols.add(s);
    for (const f of xInfo.calledFunctions) calledFns.add(f);
    for (const f of yInfo.calledFunctions) calledFns.add(f);
    astPairs.push({ xAst: xParsed.ast, yAst: yParsed.ast });
  }

  const bodySymRes = helpers.resolveRowSymbols(
    Array.from(rawSymbols),
    Array.from(calledFns),
    resolvedDefs
  );
  if (bodySymRes.unavailableName !== null) {
    return makePointError(kind, `'${bodySymRes.unavailableName}' is not available`);
  }

  let rangeSymbols: string[] = [];
  let minCompiled: EvalFunction | null = null;
  let maxCompiled: EvalFunction | null = null;
  if (kind === 'polyline-family') {
    const rangeRes = prepareRange(tMinRaw, tMaxRaw, resolvedDefs, helpers);
    if (!('minCompiled' in rangeRes)) {
      return makePointError(kind, rangeRes.error);
    }
    minCompiled = rangeRes.minCompiled;
    maxCompiled = rangeRes.maxCompiled;
    rangeSymbols = rangeRes.rangeSymbols;
  }

  const symbols = Array.from(
    new Set<string>([
      ...bodySymRes.symbols.filter((s) => s !== 't' && s !== 'theta'),
      ...rangeSymbols,
    ])
  ).sort();

  const probeVars: Record<string, number> = { t: 1, theta: 1 };
  for (let i = 0; i < symbols.length; i++) probeVars[symbols[i]] = 1;
  resolvedDefs.setActiveVars(probeVars);
  const probeScope: Record<string, unknown> = { ...helpers.builtinConstants };
  for (let i = 0; i < symbols.length; i++) probeScope[symbols[i]] = 1;
  resolvedDefs.applyLiveScope(probeVars, probeScope);
  probeScope.t = 1;
  probeScope.theta = 1;

  const evaluators: { x: EvalFunction; y: EvalFunction }[] = [];
  for (let i = 0; i < astPairs.length; i++) {
    const xRes = helpers.compileAndProbe(astPairs[i].xAst, probeScope);
    if (xRes.error !== null || !xRes.compiled) {
      return makePointError(kind, xRes.error ?? 'Invalid x coordinate');
    }
    const yRes = helpers.compileAndProbe(astPairs[i].yAst, probeScope);
    if (yRes.error !== null || !yRes.compiled) {
      return makePointError(kind, yRes.error ?? 'Invalid y coordinate');
    }
    evaluators.push({ x: xRes.compiled, y: yRes.compiled });
  }

  const dragTargets: DragTarget[] = [];
  for (let i = 0; i < tuples.length; i++) {
    dragTargets.push(
      classifyDragComponent(
        tuples[i].xExpr,
        i,
        0,
        tuples[i].xStart,
        tuples[i].xEnd,
        resolvedDefs.definedNames
      )
    );
    dragTargets.push(
      classifyDragComponent(
        tuples[i].yExpr,
        i,
        1,
        tuples[i].yStart,
        tuples[i].yEnd,
        resolvedDefs.definedNames
      )
    );
  }

  const evalScope: Record<string, unknown> = { ...helpers.builtinConstants };
  for (let i = 0; i < symbols.length; i++) evalScope[symbols[i]] = 0;
  resolvedDefs.applyLiveScope({}, evalScope);

  const rangeScope: Record<string, unknown> = { ...helpers.builtinConstants };
  for (let i = 0; i < symbols.length; i++) rangeScope[symbols[i]] = 0;
  resolvedDefs.applyLiveScope({}, rangeScope);

  const compiled: CompiledPointList = {
    kind,
    op: '=',
    symbols,
    error: null,
    vertexCount: tuples.length,
    dragTargets,
    evaluate: () => NaN,
    evaluateVertices(t: number, vars: Readonly<Record<string, number>>): [number, number][] {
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
      const out: [number, number][] = [];
      for (let i = 0; i < evaluators.length; i++) {
        try {
          const px = helpers.coerceReal(evaluators[i].x.evaluate(evalScope));
          const py = helpers.coerceReal(evaluators[i].y.evaluate(evalScope));
          out.push([Number.isFinite(px) ? px : NaN, Number.isFinite(py) ? py : NaN]);
        } catch {
          out.push([NaN, NaN]);
        }
      }
      return out;
    },
  };

  if (kind === 'polyline-family' && minCompiled && maxCompiled) {
    compiled.evaluateRange = (vars) => {
      beginSampleEval();
      resolvedDefs.setActiveVars(vars);
      for (let i = 0; i < symbols.length; i++) {
        const name = symbols[i];
        const val = vars[name];
        rangeScope[name] = typeof val === 'number' ? val : 0;
      }
      resolvedDefs.applyLiveScope(vars, rangeScope);
      try {
        const lo = helpers.coerceReal(minCompiled!.evaluate(rangeScope));
        const hi = helpers.coerceReal(maxCompiled!.evaluate(rangeScope));
        return [lo, hi];
      } catch {
        return [NaN, NaN];
      }
    };
  }

  return compiled;
}
