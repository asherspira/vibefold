/**
 * Nivalis-style geometry primitives for Catastrophe Lab graph rows.
 *
 * Intentionally depends ONLY on mathjs types and sibling mathGraphCore files.
 */

import type { EvalFunction, MathNode } from 'mathjs';
import type { ResolvedDefinitions } from './definitions.ts';
import { beginSampleEval, type CompiledGraphExpr } from './graphCore.ts';
import type { ParametricCompileHelpers } from './parametric.ts';
import {
  classifyDragComponent,
  splitTupleList,
  type DragTarget,
  type PreparedRangeOk,
} from './tuples.ts';

export type GeometryShape = 'circ' | 'rect' | 'poly';

export interface CompiledGeometry extends CompiledGraphExpr {
  kind: 'geometry';
  shape: GeometryShape;
  filled: boolean;
  outline: boolean;
  closedFamily: boolean;
  evaluateOutline(vars: Readonly<Record<string, number>>, t?: number): [number, number][][];
  evaluateFill(vars: Readonly<Record<string, number>>, t?: number): [number, number][][];
  evaluateRange?(vars: Readonly<Record<string, number>>): [number, number];
  evaluateError?(vars: Readonly<Record<string, number>>): string | null;
  dragTargets: readonly DragTarget[];
}

export function isCompiledGeometry(
  e: CompiledGraphExpr | null | undefined
): e is CompiledGeometry {
  return !!e && e.kind === 'geometry' && typeof (e as CompiledGeometry).evaluateOutline === 'function';
}

const SUPPORTED =
  '%circ, %circle, %rect, %rectangle, %poly, %fcirc, %frect, %fpoly, %Fcirc, %Frect, %Fpoly';

const CIRCLE_SEGMENTS = 128;

interface ParsedGeometry {
  shape: GeometryShape;
  filled: boolean;
  outline: boolean;
  exprs: string[];
  tuples?: ReturnType<typeof splitTupleList>;
  error: string | null;
}

function skipWs(src: string, i: number): number {
  while (i < src.length && /\s/.test(src[i])) i++;
  return i;
}

function matchBalanced(src: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevelComma(src: string): string[] | null {
  const parts: string[] = [];
  let start = 0;
  let paren = 0;
  let bracket = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '(') paren++;
    else if (ch === ')') paren--;
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket--;
    else if (ch === ',' && paren === 0 && bracket === 0) {
      parts.push(src.slice(start, i).trim());
      start = i + 1;
    }
    if (paren < 0 || bracket < 0) return null;
  }
  parts.push(src.slice(start).trim());
  return parts;
}

function parseCallArgs(rest: string): string[] | null {
  const trimmed = rest.trim();
  if (!trimmed.startsWith('(') || !trimmed.endsWith(')')) return null;
  const close = matchBalanced(trimmed, 0);
  if (close !== trimmed.length - 1) return null;
  return splitTopLevelComma(trimmed.slice(1, -1));
}

function findTopLevelAt(src: string): number {
  let paren = 0;
  for (let i = 0; i < src.length; i++) {
    if (src[i] === '(') paren++;
    else if (src[i] === ')') paren--;
    else if (src[i] === '@' && paren === 0) return i;
  }
  return -1;
}

export function parseGeometrySource(source: string): ParsedGeometry | null {
  const trimmed = source.trim();
  if (!trimmed.startsWith('%')) return null;

  let i = 1;
  let filled = false;
  let outline = true;
  if (trimmed[i] === 'F') {
    filled = true;
    outline = false;
    i++;
  } else if (trimmed[i] === 'f') {
    filled = true;
    outline = true;
    i++;
  }

  let j = i;
  while (j < trimmed.length && /[A-Za-z]/.test(trimmed[j])) j++;
  const rawName = trimmed.slice(i, j).toLowerCase();
  const rest = trimmed.slice(j).trim();

  let shape: GeometryShape | null = null;
  if (rawName === 'circ' || rawName === 'circle') shape = 'circ';
  else if (rawName === 'rect' || rawName === 'rectangle') shape = 'rect';
  else if (rawName === 'poly') shape = 'poly';

  if (!shape) {
    return {
      shape: 'circ',
      filled,
      outline,
      exprs: [],
      error: `Unknown geometry command. Supported: ${SUPPORTED}`,
    };
  }

  if (shape === 'circ') {
    const call = parseCallArgs(rest);
    if (call) {
      if (call.length !== 3 || call.some((p) => !p)) {
        return { shape, filled, outline, exprs: [], error: 'Circle call form is %circ(cx, cy, r)' };
      }
      return { shape, filled, outline, exprs: [call[2], call[0], call[1]], error: null };
    }
    const at = findTopLevelAt(rest);
    if (at < 0) {
      return { shape, filled, outline, exprs: [], error: 'Circle syntax is %circ radius @ (cx, cy)' };
    }
    const radius = rest.slice(0, at).trim();
    const center = splitTupleList(rest.slice(at + 1).trim());
    if (!radius || !center.matched || center.error !== null || center.tuples.length !== 1) {
      return {
        shape,
        filled,
        outline,
        exprs: [],
        error: center.matched && center.error ? center.error : 'Circle syntax is %circ radius @ (cx, cy)',
      };
    }
    return {
      shape,
      filled,
      outline,
      exprs: [radius, center.tuples[0].xExpr, center.tuples[0].yExpr],
      tuples: center,
      error: null,
    };
  }

  if (shape === 'rect') {
    const call = parseCallArgs(rest);
    if (call) {
      if (call.length !== 4 || call.some((p) => !p)) {
        return { shape, filled, outline, exprs: [], error: 'Rectangle call form is %rect(x, y, w, h)' };
      }
      return { shape, filled, outline, exprs: call, error: null };
    }
    const tuples = splitTupleList(rest.replace(/\)\s+\(/g, '), ('));
    if (!tuples.matched || tuples.error !== null || tuples.tuples.length !== 2) {
      return {
        shape,
        filled,
        outline,
        exprs: [],
        error:
          tuples.matched && tuples.error
            ? tuples.error
            : 'Rectangle syntax is %rect (ax, ay) (bx, by)',
      };
    }
    return {
      shape,
      filled,
      outline,
      exprs: [
        tuples.tuples[0].xExpr,
        tuples.tuples[0].yExpr,
        tuples.tuples[1].xExpr,
        tuples.tuples[1].yExpr,
      ],
      tuples,
      error: null,
    };
  }

  const tuples = splitTupleList(rest);
  if (!tuples.matched) {
    return { shape, filled, outline, exprs: [], error: '%poly needs at least 3 points' };
  }
  if (tuples.error !== null) {
    return { shape, filled, outline, exprs: [], error: tuples.error };
  }
  if (tuples.tuples.length < 3) {
    return { shape, filled, outline, exprs: [], error: '%poly needs at least 3 points' };
  }
  const exprs: string[] = [];
  for (let k = 0; k < tuples.tuples.length; k++) {
    exprs.push(tuples.tuples[k].xExpr, tuples.tuples[k].yExpr);
  }
  return { shape, filled, outline, exprs, tuples, error: null };
}

function makeGeometryError(error: string): CompiledGeometry {
  return {
    kind: 'geometry',
    op: '=',
    symbols: [],
    error,
    shape: 'circ',
    filled: false,
    outline: true,
    closedFamily: false,
    evaluate: () => NaN,
    evaluateOutline: () => [],
    evaluateFill: () => [],
    evaluateError: () => error,
    dragTargets: [],
  };
}

function compileExprList(
  exprs: readonly string[],
  resolvedDefs: ResolvedDefinitions,
  helpers: ParametricCompileHelpers
):
  | { error: string }
  | {
      compiled: EvalFunction[];
      symbols: string[];
      infos: ReturnType<ParametricCompileHelpers['inspectAst']>[];
    } {
  const compiled: EvalFunction[] = [];
  const rawSymbols = new Set<string>();
  const calledFns = new Set<string>();
  const infos: ReturnType<ParametricCompileHelpers['inspectAst']>[] = [];
  const asts: MathNode[] = [];

  for (let i = 0; i < exprs.length; i++) {
    const parsed = helpers.parseExpr(exprs[i]);
    if (parsed.error !== null || !parsed.ast) {
      return { error: parsed.error ?? 'Invalid geometry expression' };
    }
    const info = helpers.inspectAst(parsed.ast);
    if (info.unsupported) return { error: 'Unsupported expression form' };
    if (
      info.usesX ||
      info.usesY ||
      (helpers.expressionLeaksOuterXY && helpers.expressionLeaksOuterXY(info))
    ) {
      return { error: 'Point and polyline coordinates cannot use x or y' };
    }
    if (helpers.validateAst) {
      const arity = helpers.validateAst(parsed.ast);
      if (arity !== null) return { error: arity };
    }
    for (const s of info.symbols) rawSymbols.add(s);
    for (const f of info.calledFunctions) calledFns.add(f);
    infos.push(info);
    asts.push(parsed.ast);
  }

  const bodySymRes = helpers.resolveRowSymbols(
    Array.from(rawSymbols),
    Array.from(calledFns),
    resolvedDefs
  );
  if (bodySymRes.unavailableName !== null) {
    return { error: `'${bodySymRes.unavailableName}' is not available` };
  }
  const symbols = bodySymRes.symbols.filter((s) => s !== 't' && s !== 'theta').sort();

  const probeVars: Record<string, number> = { t: 1, theta: 1 };
  for (let i = 0; i < symbols.length; i++) probeVars[symbols[i]] = 1;
  resolvedDefs.setActiveVars(probeVars);
  const probeScope: Record<string, unknown> = { ...helpers.builtinConstants };
  for (let i = 0; i < symbols.length; i++) probeScope[symbols[i]] = 1;
  resolvedDefs.applyLiveScope(probeVars, probeScope);
  probeScope.t = 1;
  probeScope.theta = 1;

  for (let i = 0; i < asts.length; i++) {
    const res = helpers.compileAndProbe(asts[i], probeScope);
    if (res.error !== null || !res.compiled) {
      return { error: res.error ?? 'Invalid geometry expression' };
    }
    compiled.push(res.compiled);
  }

  return { compiled, symbols, infos };
}

function sampleCircle(cx: number, cy: number, r: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= CIRCLE_SEGMENTS; i++) {
    const a = (i / CIRCLE_SEGMENTS) * Math.PI * 2;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

function fillCircle(cx: number, cy: number, r: number): [number, number][][] {
  const tris: [number, number][][] = [];
  for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
    const a0 = (i / CIRCLE_SEGMENTS) * Math.PI * 2;
    const a1 = ((i + 1) / CIRCLE_SEGMENTS) * Math.PI * 2;
    tris.push([
      [cx, cy],
      [cx + r * Math.cos(a0), cy + r * Math.sin(a0)],
      [cx + r * Math.cos(a1), cy + r * Math.sin(a1)],
    ]);
  }
  return tris;
}

function fillPolygon(pts: readonly [number, number][]): [number, number][][] {
  if (pts.length < 3) return [];
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    cx += pts[i][0];
    cy += pts[i][1];
  }
  cx /= pts.length;
  cy /= pts.length;
  const tris: [number, number][][] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    tris.push([[cx, cy], a, b]);
  }
  return tris;
}

export function compileGeometryRow(
  source: string,
  tMinRaw: string | undefined,
  tMaxRaw: string | undefined,
  resolvedDefs: ResolvedDefinitions,
  helpers: ParametricCompileHelpers,
  dependsOnCurveParam: (info: ReturnType<ParametricCompileHelpers['inspectAst']>) => boolean,
  prepareRange: (
    tMinRaw: string | undefined,
    tMaxRaw: string | undefined,
    resolvedDefs: ResolvedDefinitions,
    helpers: ParametricCompileHelpers
  ) => PreparedRangeOk | { error: string }
): CompiledGeometry {
  const parsed = parseGeometrySource(source);
  if (!parsed) return makeGeometryError('Unknown geometry command. Supported: ' + SUPPORTED);
  if (parsed.error !== null) return makeGeometryError(parsed.error);

  const compiledRes = compileExprList(parsed.exprs, resolvedDefs, helpers);
  if ('error' in compiledRes) return makeGeometryError(compiledRes.error);

  let closedFamily = false;
  if (parsed.shape === 'poly') {
    for (let i = 0; i < compiledRes.infos.length; i++) {
      if (dependsOnCurveParam(compiledRes.infos[i])) {
        closedFamily = true;
        break;
      }
    }
  }

  let rangeSymbols: string[] = [];
  let minCompiled: EvalFunction | null = null;
  let maxCompiled: EvalFunction | null = null;
  if (closedFamily) {
    const rangeRes = prepareRange(tMinRaw, tMaxRaw, resolvedDefs, helpers);
    if (!('minCompiled' in rangeRes)) {
      return makeGeometryError(rangeRes.error);
    }
    minCompiled = rangeRes.minCompiled;
    maxCompiled = rangeRes.maxCompiled;
    rangeSymbols = rangeRes.rangeSymbols;
  }

  const symbols = Array.from(new Set<string>([...compiledRes.symbols, ...rangeSymbols])).sort();
  const evalScope: Record<string, unknown> = { ...helpers.builtinConstants };
  for (let i = 0; i < symbols.length; i++) evalScope[symbols[i]] = 0;
  resolvedDefs.applyLiveScope({}, evalScope);
  const rangeScope: Record<string, unknown> = { ...helpers.builtinConstants };
  for (let i = 0; i < symbols.length; i++) rangeScope[symbols[i]] = 0;
  resolvedDefs.applyLiveScope({}, rangeScope);

  const evalNumbers = (
    vars: Readonly<Record<string, number>>,
    t: number
  ): number[] | null => {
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
    const nums: number[] = [];
    for (let i = 0; i < compiledRes.compiled.length; i++) {
      try {
        const v = helpers.coerceReal(compiledRes.compiled[i].evaluate(evalScope));
        if (!Number.isFinite(v)) return null;
        nums.push(v);
      } catch {
        return null;
      }
    }
    return nums;
  };

  const dragTargets: DragTarget[] = [];
  if (parsed.shape === 'poly' && parsed.tuples && parsed.tuples.matched && parsed.tuples.error === null) {
    const restStart = source.search(/%[fF]?poly/i);
    const afterCmd = restStart >= 0 ? source.slice(restStart).replace(/^%[fF]?poly/i, '') : '';
    const restOffset = restStart >= 0 ? restStart + (source.slice(restStart).length - afterCmd.length) : 0;
    const retuples = splitTupleList(afterCmd);
    if (retuples.matched && retuples.error === null) {
      for (let i = 0; i < retuples.tuples.length; i++) {
        dragTargets.push(
          classifyDragComponent(
            retuples.tuples[i].xExpr,
            i,
            0,
            restOffset + retuples.tuples[i].xStart,
            restOffset + retuples.tuples[i].xEnd,
            resolvedDefs.definedNames
          )
        );
        dragTargets.push(
          classifyDragComponent(
            retuples.tuples[i].yExpr,
            i,
            1,
            restOffset + retuples.tuples[i].yStart,
            restOffset + retuples.tuples[i].yEnd,
            resolvedDefs.definedNames
          )
        );
      }
    }
  }

  const compiled: CompiledGeometry = {
    kind: 'geometry',
    op: '=',
    symbols,
    error: null,
    shape: parsed.shape,
    filled: parsed.filled,
    outline: parsed.outline,
    closedFamily,
    dragTargets,
    evaluate: () => NaN,
    evaluateError(vars) {
      if (parsed.shape !== 'circ') return null;
      const nums = evalNumbers(vars, 0);
      if (!nums) return null;
      if (nums[0] < 0) return 'Circle radius must be non-negative';
      return null;
    },
    evaluateOutline(vars, t = 0) {
      const nums = evalNumbers(vars, t);
      if (!nums) return [];
      if (parsed.shape === 'circ') {
        const r = nums[0];
        if (r < 0) return [];
        return [sampleCircle(nums[1], nums[2], r)];
      }
      if (parsed.shape === 'rect') {
        if (parsed.exprs.length === 4 && source.includes('(') && /%\w+\s*\(/.test(source.trim()) && !source.includes('@')) {
          // Could be call form %rect(x,y,w,h) or Nivalis tuples. Detect call form by absence of nested tuple commas pattern.
        }
        const callForm = /^\s*%[fF]?(rect|rectangle)\s*\(/i.test(source);
        let x0: number;
        let y0: number;
        let x1: number;
        let y1: number;
        if (callForm) {
          x0 = nums[0];
          y0 = nums[1];
          x1 = nums[0] + nums[2];
          y1 = nums[1] + nums[3];
        } else {
          x0 = nums[0];
          y0 = nums[1];
          x1 = nums[2];
          y1 = nums[3];
        }
        return [[
          [x0, y0],
          [x1, y0],
          [x1, y1],
          [x0, y1],
          [x0, y0],
        ]];
      }
      const pts: [number, number][] = [];
      for (let i = 0; i < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
      if (pts.length > 0) pts.push([pts[0][0], pts[0][1]]);
      return [pts];
    },
    evaluateFill(vars, t = 0) {
      if (!parsed.filled) return [];
      const nums = evalNumbers(vars, t);
      if (!nums) return [];
      if (parsed.shape === 'circ') {
        if (nums[0] < 0) return [];
        return fillCircle(nums[1], nums[2], nums[0]);
      }
      const outline = compiled.evaluateOutline(vars, t)[0] ?? [];
      const pts = outline.length > 1 ? outline.slice(0, -1) : outline;
      return fillPolygon(pts);
    },
  };

  // Radius check for constant circles happens at evaluate time if non-finite;
  // compile-time check when radius is a numeric literal.
  if (parsed.shape === 'circ') {
    const radiusParsed = helpers.parseExpr(parsed.exprs[0]);
    if (radiusParsed.ast) {
      const info = helpers.inspectAst(radiusParsed.ast);
      if (info.symbols.length === 0 && info.calledFunctions.length === 0) {
        const probe = evalNumbers({}, 0);
        if (!probe || !Number.isFinite(probe[0]) || probe[0] < 0) {
          return makeGeometryError('Circle radius must be non-negative');
        }
      }
    }
  }

  if (closedFamily && minCompiled && maxCompiled) {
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
        return [
          helpers.coerceReal(minCompiled!.evaluate(rangeScope)),
          helpers.coerceReal(maxCompiled!.evaluate(rangeScope)),
        ];
      } catch {
        return [NaN, NaN];
      }
    };
  }

  return compiled;
}

export function geometryUsesSteps(compiled: CompiledGeometry | null | undefined): boolean {
  return !!compiled && compiled.closedFamily;
}
