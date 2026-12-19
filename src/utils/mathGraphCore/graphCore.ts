/**
 * Pure, framework-agnostic mathematical graphing core for explicit 2D curves
 * (`y = f(x)`, bare `f(x)`, `x = g(y)`), implicit equations (`F(x, y) = 0`),
 * 2D inequalities (`<`, `<=`, `>`, `>=`, including Unicode `≤` and `≥`),
 * piecewise expressions (ternaries & Nivalis `{...}` sugar), and user-defined
 * functions/constants (`f(x) = ...`, `g(x, y) = ...`, `a = 3`).
 *
 * Intentionally depends ONLY on `mathjs` and sibling `mathGraphCore` files —
 * zero React, DOM, Canvas, or application-specific imports so it can be
 * extracted into a shared library.
 */

import { all, create, type EvalFunction, type MathNode } from 'mathjs';
import { GRAPH_CONSTANTS, GRAPH_FUNCTION_ARITY, GRAPH_FUNCTIONS } from './functions.ts';
import {
  detectDefinitionHeader,
  resolveDefinitions,
  type DefinitionCandidate,
  type GraphDefinition,
  type GraphScope,
  type ResolvedDefinitions,
} from './definitions.ts';
import {
  DEFAULT_PARAMETRIC_T_MAX,
  DEFAULT_PARAMETRIC_T_MIN,
  compileParametricTuple,
  compilePolarRow,
  isCompiledParametric,
  isPolarRhsInfo,
  sampleParametricCurve,
  splitParametricTuple,
  type CompiledParametric,
  type ParametricCompileHelpers,
  type SplitTupleResult,
} from './parametric.ts';

export type { GraphDefinition, GraphScope, CompiledParametric };
export {
  DEFAULT_PARAMETRIC_T_MIN,
  DEFAULT_PARAMETRIC_T_MAX,
  isCompiledParametric,
  sampleParametricCurve,
};

const graphMath = create(all, {});
graphMath.import(GRAPH_FUNCTIONS, { override: true });

export type GraphPlotKind =
  | 'explicit-y'
  | 'explicit-x'
  | 'implicit'
  | 'inequality'
  | 'definition'
  | 'parametric'
  | 'polar';
export type InequalityOp = '<' | '<=' | '>' | '>=';

export interface GraphExpression {
  id: string;
  source: string; // raw text as typed
  visible: boolean;
  color: string; // from EQUATION_COLOR_PALETTE
  /** Optional control-plane origin offset `[ox, oy]` for dragging the curve (default `[0, 0]`). */
  origin?: [number, number];
  /** Optional parameter lower bound expression for parametric/polar rows (default '0'). */
  tMin?: string;
  /** Optional parameter upper bound expression for parametric/polar rows (default '2*pi'). */
  tMax?: string;
}

export interface CompiledGraphExpr {
  kind: GraphPlotKind | null;
  op: '=' | InequalityOp | null; // relation of the row
  symbols: readonly string[]; // free variables -> sliders
  error: string | null; // shown on the row; never silently treated as 0
  /** explicit-*: right-hand side. implicit/inequality: F(x, y) = lhs - rhs. NaN when undefined. */
  evaluate(vars: Readonly<Record<string, number>>): number;
}

export interface MathEvaluator {
  compile(source: string): CompiledGraphExpr;
}

export interface GraphBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface SampledCurve {
  /** Continuous pieces in control-plane (world) coords; flat [x0, y0, x1, y1, ...]. */
  strips: Float64Array[];
}

const RESERVED_SYMBOLS = new Set<string>([
  'x',
  'y',
  'pi',
  'PI',
  'e',
  'E',
  'tau',
  'phi',
  'euler',
  'i',
  'Infinity',
  'NaN',
  'true',
  'false',
]);

const BUILTIN_CONSTANTS: Readonly<Record<string, number>> = {
  pi: Math.PI,
  PI: Math.PI,
  e: Math.E,
  E: Math.E,
  tau: Math.PI * 2,
  phi: 1.618033988749895,
  ...GRAPH_CONSTANTS,
};

const UNSUPPORTED_NODE_TYPES = new Set<string>([
  'AssignmentNode',
  'BlockNode',
  'FunctionAssignmentNode',
  'ArrayNode',
  'ObjectNode',
  'RangeNode',
]);

const graphMathRecord = graphMath as unknown as Record<string, unknown>;

function isReservedDefinitionName(name: string): boolean {
  if (RESERVED_SYMBOLS.has(name)) return true;
  if (Object.prototype.hasOwnProperty.call(GRAPH_FUNCTIONS, name)) return true;
  const val = graphMathRecord[name];
  return typeof val === 'function' || typeof val === 'number';
}

function makeErrorExpr(
  error: string | null,
  kind: GraphPlotKind | null = null
): CompiledGraphExpr {
  return {
    kind,
    op: null,
    symbols: [],
    error,
    evaluate: () => NaN,
  };
}

interface ParsedRelation {
  op: '=' | InequalityOp | null;
  lhs: string | null;
  rhs: string;
  error: string | null;
}

interface DepthZeroScan {
  relations: { op: string; index: number }[];
  hasQuestion: boolean;
}

function scanDepthZeroTokens(src: string): DepthZeroScan {
  const relations: { op: string; index: number }[] = [];
  let hasQuestion = false;
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '(') {
      parenDepth++;
      continue;
    }
    if (ch === ')') {
      if (parenDepth > 0) parenDepth--;
      continue;
    }
    if (ch === '[') {
      bracketDepth++;
      continue;
    }
    if (ch === ']') {
      if (bracketDepth > 0) bracketDepth--;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      continue;
    }
    if (ch === '}') {
      if (braceDepth > 0) braceDepth--;
      continue;
    }
    if (parenDepth !== 0 || bracketDepth !== 0 || braceDepth !== 0) continue;

    if (ch === '?') {
      hasQuestion = true;
      continue;
    }

    const two = src.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '!=' || two === '==') {
      relations.push({ op: two, index: i });
      i++;
      continue;
    }
    if (ch === '<' || ch === '>' || ch === '=') {
      relations.push({ op: ch, index: i });
    }
  }

  return { relations, hasQuestion };
}

function splitRelation(source: string): ParsedRelation {
  const trimmed = source.trim();
  if (!trimmed) {
    return { op: null, lhs: null, rhs: '', error: null };
  }

  // Normalise Unicode inequality operators ≤ and ≥
  const normalized = trimmed.replace(/≤/g, '<=').replace(/≥/g, '>=');

  const scan = scanDepthZeroTokens(normalized);

  if (scan.hasQuestion) {
    // Expressions with top-level ternary `? :` may contain comparison operators
    // (`<`, `<=`, `>`, `>=`, `==`, `!=`) inside ternary conditions/branches.
    // A single `=` at depth 0 is still the top-level row equation separator.
    const eqMatches = scan.relations.filter((r) => r.op === '=');
    if (eqMatches.length > 1) {
      return {
        op: null,
        lhs: null,
        rhs: '',
        error: 'Chained or mixed relations are not supported',
      };
    }

    if (eqMatches.length === 1) {
      const idx = eqMatches[0].index;
      const lhs = normalized.slice(0, idx).trim();
      const rhs = normalized.slice(idx + 1).trim();
      if (!lhs) {
        return { op: null, lhs: null, rhs: '', error: 'Missing expression before =' };
      }
      if (!rhs) {
        return { op: null, lhs: null, rhs: '', error: 'Missing expression after =' };
      }
      // Reject stray non-ternary relational operators on a side that has no `?`
      const lhsScan = scanDepthZeroTokens(lhs);
      const rhsScan = scanDepthZeroTokens(rhs);
      if (
        (!lhsScan.hasQuestion && lhsScan.relations.length > 0) ||
        (!rhsScan.hasQuestion && rhsScan.relations.length > 0)
      ) {
        return {
          op: null,
          lhs: null,
          rhs: '',
          error: 'Chained or mixed relations are not supported',
        };
      }
      return { op: '=', lhs, rhs, error: null };
    }

    // No top-level `=`: bare ternary expression (e.g. `x < 0 ? -x : x^2`)
    return { op: '=', lhs: null, rhs: normalized, error: null };
  }

  if (scan.relations.length === 0) {
    return { op: '=', lhs: null, rhs: normalized, error: null };
  }

  if (scan.relations.length > 1) {
    return {
      op: null,
      lhs: null,
      rhs: '',
      error: 'Chained or mixed relations are not supported',
    };
  }

  const match = scan.relations[0];
  const rawOp = match.op;
  if (rawOp === '!=' || rawOp === '==') {
    return {
      op: null,
      lhs: null,
      rhs: '',
      error: `Unsupported operator ${rawOp}`,
    };
  }

  const op = rawOp as '=' | InequalityOp;
  const idx = match.index;
  const lhs = normalized.slice(0, idx).trim();
  const rhs = normalized.slice(idx + rawOp.length).trim();

  if (!lhs) {
    return { op: null, lhs: null, rhs: '', error: `Missing expression before ${op}` };
  }
  if (!rhs) {
    return { op: null, lhs: null, rhs: '', error: `Missing expression after ${op}` };
  }

  return { op, lhs, rhs, error: null };
}

/**
 * Rewrites Nivalis-style piecewise groups `{cond1: val1, cond2: val2, fallback}`
 * into nested ternary expressions before mathjs parsing.
 * When no unconditional else branch is provided, the default branch is `NaN`,
 * which cleanly breaks curve strips outside defined regions.
 */
function rewritePiecewiseBraces(src: string): { text: string; error: string | null } {
  if (!src.includes('{') && !src.includes('}')) {
    return { text: src, error: null };
  }

  let out = '';
  let i = 0;

  while (i < src.length) {
    const ch = src[i];
    if (ch === '}') {
      return { text: '', error: 'Unmatched closing brace in piecewise expression' };
    }
    if (ch !== '{') {
      out += ch;
      i++;
      continue;
    }

    // Find matching '}' tracking nested braces
    let depth = 1;
    let j = i + 1;
    while (j < src.length && depth > 0) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}') depth--;
      j++;
    }
    if (depth !== 0) {
      return { text: '', error: 'Unmatched opening brace in piecewise expression' };
    }

    const inner = src.slice(i + 1, j - 1).trim();
    if (!inner) {
      return { text: '', error: 'Empty piecewise expression' };
    }

    // Split inner on top-level commas
    const entries: string[] = [];
    let pDepth = 0;
    let bDepth = 0;
    let cDepth = 0;
    let start = 0;
    for (let k = 0; k < inner.length; k++) {
      const c = inner[k];
      if (c === '(') pDepth++;
      else if (c === ')') pDepth = Math.max(0, pDepth - 1);
      else if (c === '[') bDepth++;
      else if (c === ']') bDepth = Math.max(0, bDepth - 1);
      else if (c === '{') cDepth++;
      else if (c === '}') cDepth = Math.max(0, cDepth - 1);
      else if (c === ',' && pDepth === 0 && bDepth === 0 && cDepth === 0) {
        entries.push(inner.slice(start, k).trim());
        start = k + 1;
      }
    }
    entries.push(inner.slice(start).trim());

    const branches: { cond: string | null; val: string }[] = [];
    for (let eIdx = 0; eIdx < entries.length; eIdx++) {
      const rawEntry = entries[eIdx];
      if (!rawEntry) {
        return { text: '', error: 'Invalid piecewise branch' };
      }

      // Find top-level ':' outside (), [], {} and not paired with an inner '?'
      let epDepth = 0;
      let ebDepth = 0;
      let ecDepth = 0;
      let ternaryDepth = 0;
      let colonIdx = -1;
      for (let k = 0; k < rawEntry.length; k++) {
        const c = rawEntry[k];
        if (c === '(') epDepth++;
        else if (c === ')') epDepth = Math.max(0, epDepth - 1);
        else if (c === '[') ebDepth++;
        else if (c === ']') ebDepth = Math.max(0, ebDepth - 1);
        else if (c === '{') ecDepth++;
        else if (c === '}') ecDepth = Math.max(0, ecDepth - 1);
        else if (epDepth === 0 && ebDepth === 0 && ecDepth === 0) {
          if (c === '?') {
            ternaryDepth++;
          } else if (c === ':') {
            if (ternaryDepth > 0) {
              ternaryDepth--;
            } else {
              colonIdx = k;
              break;
            }
          }
        }
      }

      if (colonIdx !== -1) {
        const condRaw = rawEntry.slice(0, colonIdx).trim();
        const valRaw = rawEntry.slice(colonIdx + 1).trim();
        if (!condRaw || !valRaw) {
          return { text: '', error: 'Invalid piecewise branch' };
        }
        const condRewritten = rewritePiecewiseBraces(condRaw);
        if (condRewritten.error !== null) return condRewritten;
        const valRewritten = rewritePiecewiseBraces(valRaw);
        if (valRewritten.error !== null) return valRewritten;
        branches.push({ cond: condRewritten.text, val: valRewritten.text });
      } else {
        if (eIdx !== entries.length - 1) {
          return { text: '', error: 'Piecewise else branch must be last' };
        }
        const valRewritten = rewritePiecewiseBraces(rawEntry);
        if (valRewritten.error !== null) return valRewritten;
        branches.push({ cond: null, val: valRewritten.text });
      }
    }

    let acc: string;
    let lastCondIdx: number;
    const lastBranch = branches[branches.length - 1];
    if (lastBranch.cond === null) {
      acc = `(${lastBranch.val})`;
      lastCondIdx = branches.length - 2;
    } else {
      acc = 'NaN';
      lastCondIdx = branches.length - 1;
    }

    for (let b = lastCondIdx; b >= 0; b--) {
      const br = branches[b];
      acc = `((${br.cond}) ? (${br.val}) : ${acc})`;
    }

    out += `(${acc})`;
    i = j;
  }

  return { text: out, error: null };
}

function parseWithPiecewise(src: string): { ast: MathNode | null; error: string | null } {
  const rewritten = rewritePiecewiseBraces(src);
  if (rewritten.error !== null) {
    return { ast: null, error: rewritten.error };
  }
  try {
    return { ast: graphMath.parse(rewritten.text), error: null };
  } catch (err) {
    return {
      ast: null,
      error: err instanceof Error ? err.message : 'Invalid expression',
    };
  }
}

function coerceRealNumber(v: unknown): number {
  if (typeof v === 'number') {
    return Number.isFinite(v) ? v : NaN;
  }
  if (v && typeof v === 'object' && 're' in v) {
    const re = (v as { re: unknown }).re;
    const im = 'im' in v ? (v as { im: unknown }).im : 0;
    if (
      typeof re === 'number' &&
      typeof im === 'number' &&
      Number.isFinite(re) &&
      Number.isFinite(im) &&
      Math.abs(im) <= 1e-9
    ) {
      return re;
    }
  }
  return NaN;
}

function isNumericOrComplexValue(v: unknown): boolean {
  if (typeof v === 'number') return true;
  if (v && typeof v === 'object' && 're' in v && typeof (v as { re: unknown }).re === 'number') {
    return true;
  }
  return false;
}

interface AstInspection {
  symbols: string[];
  calledFunctions: string[];
  usesX: boolean;
  usesY: boolean;
  unsupported: boolean;
}

function inspectAst(node: MathNode): AstInspection {
  const found = new Set<string>();
  const calledFns = new Set<string>();
  let usesX = false;
  let usesY = false;
  let unsupported = false;

  node.traverse((child: MathNode, _path: string, parent: MathNode | null) => {
    const anyChild = child as unknown as {
      type?: string;
      isSymbolNode?: boolean;
      name?: string;
    };
    if (anyChild.type && UNSUPPORTED_NODE_TYPES.has(anyChild.type)) {
      unsupported = true;
      return;
    }
    const anyParent = parent as unknown as { isFunctionNode?: boolean; fn?: unknown } | null;
    if (!anyChild.isSymbolNode || typeof anyChild.name !== 'string') return;

    const name = anyChild.name;
    if (anyParent && anyParent.isFunctionNode && anyParent.fn === child) {
      calledFns.add(name);
      return;
    }

    if (name === 'x') {
      usesX = true;
      return;
    }
    if (name === 'y') {
      usesY = true;
      return;
    }
    if (RESERVED_SYMBOLS.has(name)) return;
    found.add(name);
  });

  return {
    symbols: Array.from(found).sort(),
    calledFunctions: Array.from(calledFns).sort(),
    usesX,
    usesY,
    unsupported,
  };
}

function formatArityError(name: string, min: number, max: number): string {
  if (min === max) {
    return `${name} expects ${min} ${min === 1 ? 'argument' : 'arguments'}`;
  }
  return `${name} expects ${min} to ${max} arguments`;
}

function splitTypedSignature(sig: string): string[] {
  if (!sig) return [];
  return sig.split(',').map((part) => part.trim()).filter((part) => part.length > 0);
}

function mathjsArityRange(fn: unknown): { min: number; max: number } | null {
  if (!fn || typeof fn !== 'function') return null;
  const signatures = (fn as { signatures?: Record<string, unknown> }).signatures;
  if (!signatures) return null;
  const keys = Object.keys(signatures);
  if (keys.length === 0) return null;

  let min = Infinity;
  let max = 0;
  for (let i = 0; i < keys.length; i++) {
    const parts = splitTypedSignature(keys[i]);
    const rest = parts.some((part) => part.startsWith('...'));
    if (parts.length === 0) {
      min = Math.min(min, 0);
      max = Math.max(max, 0);
      continue;
    }
    if (rest) {
      const required = parts.filter((part) => !part.startsWith('...')).length;
      // mathjs rest signatures such as max(...any) still reject a zero-arg call
      min = Math.min(min, Math.max(required, 1));
      max = Number.POSITIVE_INFINITY;
    } else {
      min = Math.min(min, parts.length);
      max = Math.max(max, parts.length);
    }
  }
  if (!Number.isFinite(min)) return null;
  return { min, max };
}

/**
 * Walks every FunctionNode, including untaken ternary / piecewise branches, and
 * reports the first argument-count mismatch for user-defined or built-in calls.
 */
function findCallArityError(
  ast: MathNode,
  userParamCounts: ReadonlyMap<string, number>
): string | null {
  let error: string | null = null;

  ast.traverse((child: MathNode) => {
    if (error !== null) return;
    const node = child as unknown as {
      type?: string;
      isFunctionNode?: boolean;
      fn?: { isSymbolNode?: boolean; name?: string };
      args?: unknown[];
    };
    if (!node.isFunctionNode && node.type !== 'FunctionNode') return;
    if (!node.fn || !node.fn.isSymbolNode || typeof node.fn.name !== 'string') return;
    if (!Array.isArray(node.args)) return;

    const name = node.fn.name;
    const argc = node.args.length;

    if (userParamCounts.has(name)) {
      const expected = userParamCounts.get(name)!;
      if (argc !== expected) {
        error = formatArityError(name, expected, expected);
      }
      return;
    }

    const graphArity = GRAPH_FUNCTION_ARITY[name];
    if (graphArity) {
      if (argc < graphArity.min || argc > graphArity.max) {
        error = formatArityError(name, graphArity.min, graphArity.max);
      }
      return;
    }

    const builtin = mathjsArityRange(graphMathRecord[name]);
    if (builtin && (argc < builtin.min || argc > builtin.max)) {
      error = formatArityError(name, builtin.min, builtin.max);
    }
  });

  return error;
}

function compileAndProbe(
  ast: MathNode,
  probeScope: Record<string, unknown>
): { compiled: EvalFunction | null; error: string | null } {
  let compiled: EvalFunction;
  try {
    compiled = ast.compile();
  } catch (err) {
    return {
      compiled: null,
      error: err instanceof Error ? err.message : 'Invalid expression',
    };
  }

  try {
    const probeVal = compiled.evaluate(probeScope);
    if (!isNumericOrComplexValue(probeVal)) {
      return { compiled: null, error: 'Expression must evaluate to a number' };
    }
  } catch (err) {
    return {
      compiled: null,
      error: err instanceof Error ? err.message : 'Evaluation error',
    };
  }

  return { compiled, error: null };
}

function resolveRowSymbols(
  rawSymbols: readonly string[],
  calledFunctions: readonly string[],
  resolvedDefs: ResolvedDefinitions
): { symbols: string[]; unavailableName: string | null } {
  for (let i = 0; i < rawSymbols.length; i++) {
    if (resolvedDefs.failedNames.has(rawSymbols[i])) {
      return { symbols: [], unavailableName: rawSymbols[i] };
    }
  }
  for (let i = 0; i < calledFunctions.length; i++) {
    if (resolvedDefs.failedNames.has(calledFunctions[i])) {
      return { symbols: [], unavailableName: calledFunctions[i] };
    }
  }

  const expanded = new Set<string>();
  for (let i = 0; i < rawSymbols.length; i++) {
    const sym = rawSymbols[i];
    if (resolvedDefs.definedNames.has(sym)) {
      const deps = resolvedDefs.expandedSymbolsByName.get(sym);
      if (deps) {
        for (let k = 0; k < deps.length; k++) expanded.add(deps[k]);
      }
    } else {
      expanded.add(sym);
    }
  }
  for (let i = 0; i < calledFunctions.length; i++) {
    const fnName = calledFunctions[i];
    if (resolvedDefs.definedNames.has(fnName)) {
      const deps = resolvedDefs.expandedSymbolsByName.get(fnName);
      if (deps) {
        for (let k = 0; k < deps.length; k++) expanded.add(deps[k]);
      }
    }
  }

  return {
    symbols: Array.from(expanded).sort(),
    unavailableName: null,
  };
}

function expressionLeaksOuterXY(
  info: AstInspection,
  resolvedDefs: ResolvedDefinitions
): boolean {
  if (info.usesX || info.usesY) return true;
  for (let i = 0; i < info.symbols.length; i++) {
    if (resolvedDefs.leaksOuterXYByName.get(info.symbols[i])) return true;
  }
  for (let i = 0; i < info.calledFunctions.length; i++) {
    if (resolvedDefs.leaksOuterXYByName.get(info.calledFunctions[i])) return true;
  }
  return false;
}

interface DefinitionBodyInfo {
  params: Set<string>;
  symbols: string[];
  calledFunctions: string[];
  usesX: boolean;
  usesY: boolean;
}

function collectDefinitionBodyInfo(
  candidates: readonly DefinitionCandidate[]
): Map<string, DefinitionBodyInfo> {
  const bodies = new Map<string, DefinitionBodyInfo>();
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (bodies.has(candidate.name)) continue;
    const parsed = parseWithPiecewise(candidate.body);
    if (parsed.error !== null || !parsed.ast) continue;
    const info = inspectAst(parsed.ast);
    if (info.unsupported) continue;
    bodies.set(candidate.name, {
      params: new Set(candidate.params),
      symbols: info.symbols,
      calledFunctions: info.calledFunctions,
      usesX: info.usesX,
      usesY: info.usesY,
    });
  }
  return bodies;
}

function definitionDependsOnCurveParam(
  name: string,
  bodies: ReadonlyMap<string, DefinitionBodyInfo>,
  visiting: Set<string>
): boolean {
  if (visiting.has(name)) return false;
  const body = bodies.get(name);
  if (!body) return false;
  visiting.add(name);
  for (let i = 0; i < body.symbols.length; i++) {
    const sym = body.symbols[i];
    if (body.params.has(sym)) continue;
    if (sym === 't' || sym === 'theta') {
      visiting.delete(name);
      return true;
    }
    if (definitionDependsOnCurveParam(sym, bodies, visiting)) {
      visiting.delete(name);
      return true;
    }
  }
  for (let i = 0; i < body.calledFunctions.length; i++) {
    const fnName = body.calledFunctions[i];
    if (body.params.has(fnName)) continue;
    if (definitionDependsOnCurveParam(fnName, bodies, visiting)) {
      visiting.delete(name);
      return true;
    }
  }
  visiting.delete(name);
  return false;
}

function definitionLeaksXY(
  name: string,
  bodies: ReadonlyMap<string, DefinitionBodyInfo>,
  visiting: Set<string>
): boolean {
  if (visiting.has(name)) return false;
  const body = bodies.get(name);
  if (!body) return false;
  visiting.add(name);
  if ((body.usesX && !body.params.has('x')) || (body.usesY && !body.params.has('y'))) {
    visiting.delete(name);
    return true;
  }
  for (let i = 0; i < body.symbols.length; i++) {
    const sym = body.symbols[i];
    if (body.params.has(sym)) continue;
    if (definitionLeaksXY(sym, bodies, visiting)) {
      visiting.delete(name);
      return true;
    }
  }
  for (let i = 0; i < body.calledFunctions.length; i++) {
    const fnName = body.calledFunctions[i];
    if (body.params.has(fnName)) continue;
    if (definitionLeaksXY(fnName, bodies, visiting)) {
      visiting.delete(name);
      return true;
    }
  }
  visiting.delete(name);
  return false;
}

function rhsDependsOnCurveParam(
  rhsInfo: AstInspection,
  bodies: ReadonlyMap<string, DefinitionBodyInfo>
): boolean {
  if (rhsInfo.symbols.includes('t') || rhsInfo.symbols.includes('theta')) return true;
  for (let i = 0; i < rhsInfo.symbols.length; i++) {
    if (definitionDependsOnCurveParam(rhsInfo.symbols[i], bodies, new Set())) return true;
  }
  for (let i = 0; i < rhsInfo.calledFunctions.length; i++) {
    if (definitionDependsOnCurveParam(rhsInfo.calledFunctions[i], bodies, new Set())) {
      return true;
    }
  }
  return false;
}

function rhsLeaksXY(
  rhsInfo: AstInspection,
  bodies: ReadonlyMap<string, DefinitionBodyInfo>
): boolean {
  if (rhsInfo.usesX || rhsInfo.usesY) return true;
  for (let i = 0; i < rhsInfo.symbols.length; i++) {
    if (definitionLeaksXY(rhsInfo.symbols[i], bodies, new Set())) return true;
  }
  for (let i = 0; i < rhsInfo.calledFunctions.length; i++) {
    if (definitionLeaksXY(rhsInfo.calledFunctions[i], bodies, new Set())) return true;
  }
  return false;
}

interface PreclassifiedRow {
  id: string;
  tMin?: string;
  tMax?: string;
  rel: ParsedRelation;
  isDefinitionRow: boolean;
  isPolarRow?: boolean;
  parametricTuple?: SplitTupleResult;
  headerError?: string;
}

/**
 * Compiles all rows in a graph expression list together so user-defined
 * functions (`f(x) = ...`, `g(x, y) = ...`) and named constants (`a = 3`)
 * are visible to both earlier and later rows, including parametric and polar curves.
 */
export function compileGraphList(
  rows: readonly Pick<GraphExpression, 'id' | 'source' | 'tMin' | 'tMax'>[]
): Map<string, CompiledGraphExpr> {
  const result = new Map<string, CompiledGraphExpr>();
  if (rows.length === 0) return result;

  const preclassified: PreclassifiedRow[] = [];
  const defCandidates: DefinitionCandidate[] = [];

  // Phase 1: Detect parametric tuples, split relations, detect polar rows and definition rows
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];

    const tuple = splitParametricTuple(row.source);
    if (tuple.matched) {
      preclassified.push({
        id: row.id,
        tMin: row.tMin,
        tMax: row.tMax,
        rel: { op: '=', lhs: null, rhs: row.source.trim(), error: null },
        isDefinitionRow: false,
        parametricTuple: tuple,
      });
      continue;
    }

    const rel = splitRelation(row.source);

    if (rel.error !== null || rel.op === null || rel.op !== '=' || rel.lhs === null) {
      preclassified.push({ id: row.id, tMin: row.tMin, tMax: row.tMax, rel, isDefinitionRow: false });
      continue;
    }

    const header = detectDefinitionHeader(rel.lhs);
    if (header === null) {
      preclassified.push({ id: row.id, tMin: row.tMin, tMax: row.tMax, rel, isDefinitionRow: false });
      continue;
    }

    if ('error' in header) {
      preclassified.push({
        id: row.id,
        tMin: row.tMin,
        tMax: row.tMax,
        rel,
        isDefinitionRow: true,
        headerError: header.error,
      });
      continue;
    }

    if (header.isFunction) {
      defCandidates.push({
        rowId: row.id,
        name: header.name,
        params: header.params,
        isFunction: true,
        body: rel.rhs,
      });
      preclassified.push({ id: row.id, tMin: row.tMin, tMax: row.tMax, rel, isDefinitionRow: true });
      continue;
    }

    // Single-identifier LHS with '=': distinguish explicit curves (`y = ...`, `x = g(y)`),
    // polar curves (`r = f(t)` / `r = f(theta)`), and implicit equations (`a = x^2 + y^2`,
    // `r = 2x`) from named constant definitions (`a = 3`, `pi = 3`, `x = 2`).
    if (header.name === 'y') {
      preclassified.push({ id: row.id, tMin: row.tMin, tMax: row.tMax, rel, isDefinitionRow: false });
      continue;
    }

    const rhsParsed = parseWithPiecewise(rel.rhs);
    if (rhsParsed.error === null && rhsParsed.ast) {
      const rhsInfo = inspectAst(rhsParsed.ast);
      if (header.name === 'r' && isPolarRhsInfo(rhsInfo)) {
        preclassified.push({
          id: row.id,
          tMin: row.tMin,
          tMax: row.tMax,
          rel,
          isDefinitionRow: false,
          isPolarRow: true,
        });
        continue;
      }
      if (rhsInfo.usesX || rhsInfo.usesY) {
        // RHS references x or y (e.g. `x = y^2`, `x = x^2`, `r = 2x`, `a = x^2 + y^2`) -> plotted equation
        preclassified.push({ id: row.id, tMin: row.tMin, tMax: row.tMax, rel, isDefinitionRow: false });
        continue;
      }
    } else if (header.name === 'x' || header.name === 'r') {
      // Malformed RHS on `x = ...` or `r = ...` -> report parse error as plotted row
      preclassified.push({ id: row.id, tMin: row.tMin, tMax: row.tMax, rel, isDefinitionRow: false });
      continue;
    }

    // Constant assignment (e.g. `a = 3`, `b = a + 1`, `pi = 3`, `euler = 1`, `x = 2`)
    defCandidates.push({
      rowId: row.id,
      name: header.name,
      params: [],
      isFunction: false,
      body: rel.rhs,
    });
    preclassified.push({ id: row.id, tMin: row.tMin, tMax: row.tMax, rel, isDefinitionRow: true });
  }

  // Reclassify `r = ...` rows that depend on t/theta only through referenced definitions.
  const definitionBodies = collectDefinitionBodyInfo(defCandidates);
  for (let i = 0; i < preclassified.length; i++) {
    const item = preclassified[i];
    if (!item.isDefinitionRow || item.headerError || item.rel.lhs !== 'r' || item.rel.error !== null) {
      continue;
    }
    const rhsParsed = parseWithPiecewise(item.rel.rhs);
    if (rhsParsed.error !== null || !rhsParsed.ast) continue;
    const rhsInfo = inspectAst(rhsParsed.ast);
    if (rhsInfo.unsupported) continue;
    if (rhsLeaksXY(rhsInfo, definitionBodies)) continue;
    if (!rhsDependsOnCurveParam(rhsInfo, definitionBodies)) continue;
    if (rhsInfo.symbols.includes('r')) continue;

    item.isDefinitionRow = false;
    item.isPolarRow = true;
    for (let d = defCandidates.length - 1; d >= 0; d--) {
      if (defCandidates[d].rowId === item.id) {
        defCandidates.splice(d, 1);
      }
    }
  }

  const userParamCounts = new Map<string, number>();
  for (let i = 0; i < defCandidates.length; i++) {
    const candidate = defCandidates[i];
    if (
      candidate.isFunction &&
      !isReservedDefinitionName(candidate.name) &&
      !userParamCounts.has(candidate.name)
    ) {
      userParamCounts.set(candidate.name, candidate.params.length);
    }
  }
  const validateAst = (ast: MathNode): string | null => findCallArityError(ast, userParamCounts);

  // Phase 2: Resolve all definitions in topological order
  const resolvedDefs = resolveDefinitions(defCandidates, {
    parseExpr: parseWithPiecewise,
    inspectAst,
    isReservedName: isReservedDefinitionName,
    builtinConstants: BUILTIN_CONSTANTS,
    coerceReal: coerceRealNumber,
    isNumericOrComplex: isNumericOrComplexValue,
    validateAst,
  });

  const parametricHelpers: ParametricCompileHelpers = {
    parseExpr: parseWithPiecewise,
    inspectAst,
    compileAndProbe,
    resolveRowSymbols,
    builtinConstants: BUILTIN_CONSTANTS,
    coerceReal: coerceRealNumber,
    validateAst,
    expressionLeaksOuterXY: (info) => expressionLeaksOuterXY(info, resolvedDefs),
  };

  // Phase 3: Build CompiledGraphExpr for every row
  for (let i = 0; i < preclassified.length; i++) {
    const item = preclassified[i];
    const { id, rel, isDefinitionRow, headerError } = item;

    if (item.parametricTuple?.matched) {
      if (item.parametricTuple.error !== null) {
        result.set(id, makeErrorExpr(item.parametricTuple.error, null));
        continue;
      }
      result.set(
        id,
        compileParametricTuple(
          item.parametricTuple.xExpr,
          item.parametricTuple.yExpr,
          item.tMin,
          item.tMax,
          resolvedDefs,
          parametricHelpers
        )
      );
      continue;
    }

    if (isDefinitionRow) {
      if (headerError) {
        result.set(id, makeErrorExpr(headerError, null));
        continue;
      }
      const defErr = resolvedDefs.errorsByRowId.get(id) ?? null;
      if (defErr !== null) {
        result.set(id, makeErrorExpr(defErr, null));
        continue;
      }
      const defSyms = resolvedDefs.expandedSymbolsByRowId.get(id) ?? [];
      result.set(id, {
        kind: 'definition',
        op: '=',
        symbols: defSyms,
        error: null,
        evaluate: () => NaN,
      });
      continue;
    }

    if (rel.error !== null || rel.op === null) {
      result.set(id, makeErrorExpr(rel.error));
      continue;
    }

    const rhsParsed = parseWithPiecewise(rel.rhs);
    if (rhsParsed.error !== null || !rhsParsed.ast) {
      result.set(id, makeErrorExpr(rhsParsed.error));
      continue;
    }
    const rhsAst = rhsParsed.ast;
    const rhsInfo = inspectAst(rhsAst);
    if (rhsInfo.unsupported) {
      result.set(id, makeErrorExpr('Unsupported expression form'));
      continue;
    }

    if (item.isPolarRow) {
      result.set(
        id,
        compilePolarRow(
          rhsAst,
          rhsInfo,
          item.tMin,
          item.tMax,
          resolvedDefs,
          parametricHelpers
        )
      );
      continue;
    }

    // Bare expression (no top-level relational operator): explicit-y f(x)
    if (rel.lhs === null) {
      if (rhsInfo.usesY) {
        result.set(id, makeErrorExpr('Use = or an inequality for expressions with y'));
        continue;
      }

      const symRes = resolveRowSymbols(
        rhsInfo.symbols,
        rhsInfo.calledFunctions,
        resolvedDefs
      );
      if (symRes.unavailableName !== null) {
        result.set(id, makeErrorExpr(`'${symRes.unavailableName}' is not available`));
        continue;
      }
      const symbols = symRes.symbols;

      const probeVars: Record<string, number> = { x: 1, y: 1 };
      for (let k = 0; k < symbols.length; k++) probeVars[symbols[k]] = 1;
      resolvedDefs.setActiveVars(probeVars);

      const probeScope: Record<string, unknown> = {
        ...BUILTIN_CONSTANTS,
        x: 1,
        y: 1,
      };
      for (let k = 0; k < symbols.length; k++) probeScope[symbols[k]] = 1;
      resolvedDefs.applyLiveScope(probeVars, probeScope);

      const arityError = validateAst(rhsAst);
      if (arityError !== null) {
        result.set(id, makeErrorExpr(arityError));
        continue;
      }

      const { compiled, error } = compileAndProbe(rhsAst, probeScope);
      if (error !== null || !compiled) {
        result.set(id, makeErrorExpr(error));
        continue;
      }

      const evalScope: Record<string, unknown> = {
        ...BUILTIN_CONSTANTS,
        x: NaN,
        y: NaN,
      };
      for (let k = 0; k < symbols.length; k++) evalScope[symbols[k]] = 0;
      resolvedDefs.applyLiveScope({}, evalScope);

      result.set(id, {
        kind: 'explicit-y',
        op: '=',
        symbols,
        error: null,
        evaluate(vars: Readonly<Record<string, number>>): number {
          resolvedDefs.setActiveVars(vars);
          evalScope.x = vars.x ?? NaN;
          evalScope.y = vars.y ?? NaN;
          for (let k = 0; k < symbols.length; k++) {
            const name = symbols[k];
            const val = vars[name];
            evalScope[name] = typeof val === 'number' ? val : 0;
          }
          resolvedDefs.applyLiveScope(vars, evalScope);
          try {
            return coerceRealNumber(compiled.evaluate(evalScope));
          } catch {
            return NaN;
          }
        },
      });
      continue;
    }

    // Two-sided relation: parse and inspect LHS as well
    const lhsParsed = parseWithPiecewise(rel.lhs);
    if (lhsParsed.error !== null || !lhsParsed.ast) {
      result.set(id, makeErrorExpr(lhsParsed.error));
      continue;
    }
    const lhsAst = lhsParsed.ast;
    const lhsInfo = inspectAst(lhsAst);
    if (lhsInfo.unsupported) {
      result.set(id, makeErrorExpr('Unsupported expression form'));
      continue;
    }

    // Fast explicit path for y = f(x) (no y on RHS) and x = g(y) (no x on RHS)
    const isExplicitY = rel.op === '=' && rel.lhs === 'y' && !rhsInfo.usesY;
    const isExplicitX = rel.op === '=' && rel.lhs === 'x' && !rhsInfo.usesX;

    if (isExplicitY || isExplicitX) {
      const symRes = resolveRowSymbols(
        rhsInfo.symbols,
        rhsInfo.calledFunctions,
        resolvedDefs
      );
      if (symRes.unavailableName !== null) {
        result.set(id, makeErrorExpr(`'${symRes.unavailableName}' is not available`));
        continue;
      }
      const symbols = symRes.symbols;

      const probeVars: Record<string, number> = { x: 1, y: 1 };
      for (let k = 0; k < symbols.length; k++) probeVars[symbols[k]] = 1;
      resolvedDefs.setActiveVars(probeVars);

      const probeScope: Record<string, unknown> = {
        ...BUILTIN_CONSTANTS,
        x: 1,
        y: 1,
      };
      for (let k = 0; k < symbols.length; k++) probeScope[symbols[k]] = 1;
      resolvedDefs.applyLiveScope(probeVars, probeScope);

      const arityError = validateAst(rhsAst);
      if (arityError !== null) {
        result.set(id, makeErrorExpr(arityError));
        continue;
      }

      const { compiled, error } = compileAndProbe(rhsAst, probeScope);
      if (error !== null || !compiled) {
        result.set(id, makeErrorExpr(error));
        continue;
      }

      const evalScope: Record<string, unknown> = {
        ...BUILTIN_CONSTANTS,
        x: NaN,
        y: NaN,
      };
      for (let k = 0; k < symbols.length; k++) evalScope[symbols[k]] = 0;
      resolvedDefs.applyLiveScope({}, evalScope);

      const kind: GraphPlotKind = isExplicitY ? 'explicit-y' : 'explicit-x';
      result.set(id, {
        kind,
        op: '=',
        symbols,
        error: null,
        evaluate(vars: Readonly<Record<string, number>>): number {
          resolvedDefs.setActiveVars(vars);
          evalScope.x = vars.x ?? NaN;
          evalScope.y = vars.y ?? NaN;
          for (let k = 0; k < symbols.length; k++) {
            const name = symbols[k];
            const val = vars[name];
            evalScope[name] = typeof val === 'number' ? val : 0;
          }
          resolvedDefs.applyLiveScope(vars, evalScope);
          try {
            return coerceRealNumber(compiled.evaluate(evalScope));
          } catch {
            return NaN;
          }
        },
      });
      continue;
    }

    // Implicit equation (lhs = rhs) or 2D inequality (lhs < / <= / > / >= rhs)
    // Sign convention: F(x, y) = lhs - rhs
    const mergedRawSyms = Array.from(new Set<string>([...lhsInfo.symbols, ...rhsInfo.symbols]));
    const mergedCalledFns = Array.from(
      new Set<string>([...lhsInfo.calledFunctions, ...rhsInfo.calledFunctions])
    );
    const symRes = resolveRowSymbols(mergedRawSyms, mergedCalledFns, resolvedDefs);
    if (symRes.unavailableName !== null) {
      result.set(id, makeErrorExpr(`'${symRes.unavailableName}' is not available`));
      continue;
    }
    const symbols = symRes.symbols;

    const probeVars: Record<string, number> = { x: 1, y: 1 };
    for (let k = 0; k < symbols.length; k++) probeVars[symbols[k]] = 1;
    resolvedDefs.setActiveVars(probeVars);

    const probeScope: Record<string, unknown> = {
      ...BUILTIN_CONSTANTS,
      x: 1,
      y: 1,
    };
    for (let k = 0; k < symbols.length; k++) probeScope[symbols[k]] = 1;
    resolvedDefs.applyLiveScope(probeVars, probeScope);

    const lhsArityError = validateAst(lhsAst);
    if (lhsArityError !== null) {
      result.set(id, makeErrorExpr(lhsArityError));
      continue;
    }
    const rhsArityError = validateAst(rhsAst);
    if (rhsArityError !== null) {
      result.set(id, makeErrorExpr(rhsArityError));
      continue;
    }

    const lhsRes = compileAndProbe(lhsAst, probeScope);
    if (lhsRes.error !== null || !lhsRes.compiled) {
      result.set(id, makeErrorExpr(lhsRes.error));
      continue;
    }
    const rhsRes = compileAndProbe(rhsAst, probeScope);
    if (rhsRes.error !== null || !rhsRes.compiled) {
      result.set(id, makeErrorExpr(rhsRes.error));
      continue;
    }

    const lhsCompiled = lhsRes.compiled;
    const rhsCompiled = rhsRes.compiled;

    const evalScope: Record<string, unknown> = {
      ...BUILTIN_CONSTANTS,
      x: NaN,
      y: NaN,
    };
    for (let k = 0; k < symbols.length; k++) evalScope[symbols[k]] = 0;
    resolvedDefs.applyLiveScope({}, evalScope);

    const kind: GraphPlotKind = rel.op === '=' ? 'implicit' : 'inequality';
    const op = rel.op;
    result.set(id, {
      kind,
      op,
      symbols,
      error: null,
      evaluate(vars: Readonly<Record<string, number>>): number {
        resolvedDefs.setActiveVars(vars);
        evalScope.x = vars.x ?? NaN;
        evalScope.y = vars.y ?? NaN;
        for (let k = 0; k < symbols.length; k++) {
          const name = symbols[k];
          const val = vars[name];
          evalScope[name] = typeof val === 'number' ? val : 0;
        }
        resolvedDefs.applyLiveScope(vars, evalScope);
        try {
          const lv = coerceRealNumber(lhsCompiled.evaluate(evalScope));
          if (!Number.isFinite(lv)) return NaN;
          const rv = coerceRealNumber(rhsCompiled.evaluate(evalScope));
          if (!Number.isFinite(rv)) return NaN;
          const diff = lv - rv;
          return Number.isFinite(diff) ? diff : NaN;
        } catch {
          return NaN;
        }
      },
    });
  }

  return result;
}

export const mathjsEvaluator: MathEvaluator = {
  compile(source: string): CompiledGraphExpr {
    return (
      compileGraphList([{ id: '_single', source }]).get('_single') ??
      makeErrorExpr(null)
    );
  },
};

/**
 * Samples an explicit curve (`explicit-y`: y = f(x) or `explicit-x`: x = g(y))
 * across the visible control-plane bounds, splitting into continuous strips at
 * NaN/Infinity values and asymptote jumps where the midpoint does not lie between
 * consecutive endpoints.
 */
export function sampleExplicitCurve(
  expr: CompiledGraphExpr,
  params: Readonly<Record<string, number>>,
  bounds: GraphBounds,
  samples: number
): SampledCurve {
  if (
    expr.error !== null ||
    (expr.kind !== 'explicit-y' && expr.kind !== 'explicit-x')
  ) {
    return { strips: [] };
  }

  const n = Math.max(2, Math.floor(samples));
  const isY = expr.kind === 'explicit-y';
  const tMin = isY ? bounds.minX : bounds.minY;
  const tMax = isY ? bounds.maxX : bounds.maxY;
  const depMin = isY ? bounds.minY : bounds.minX;
  const depMax = isY ? bounds.maxY : bounds.maxX;

  if (
    !Number.isFinite(tMin) ||
    !Number.isFinite(tMax) ||
    tMax <= tMin ||
    !Number.isFinite(depMin) ||
    !Number.isFinite(depMax)
  ) {
    return { strips: [] };
  }

  const depSpan = Math.max(depMax - depMin, 1e-6);
  const jumpCheckThreshold = depSpan * 0.35;

  const vars: Record<string, number> = { ...params, x: 0, y: 0 };
  const evalAt = (t: number): number => {
    if (isY) {
      vars.x = t;
      vars.y = NaN;
    } else {
      vars.x = NaN;
      vars.y = t;
    }
    return expr.evaluate(vars);
  };

  const strips: Float64Array[] = [];
  let current: number[] = [];

  const flush = () => {
    if (current.length >= 4) {
      strips.push(Float64Array.from(current));
    }
    current = [];
  };

  let prevT = NaN;
  let prevV = NaN;
  let hasPrev = false;

  const dt = (tMax - tMin) / (n - 1);

  for (let i = 0; i < n; i++) {
    const t = i === n - 1 ? tMax : tMin + i * dt;
    const v = evalAt(t);

    if (!Number.isFinite(v)) {
      flush();
      hasPrev = false;
      continue;
    }

    if (hasPrev) {
      const jump = Math.abs(v - prevV);
      if (jump > jumpCheckThreshold) {
        const midT = 0.5 * (prevT + t);
        const midV = evalAt(midT);
        const lo = prevV < v ? prevV : v;
        const hi = prevV < v ? v : prevV;
        if (!Number.isFinite(midV) || midV < lo || midV > hi) {
          flush();
        }
      }
    }

    if (isY) {
      current.push(t, v);
    } else {
      current.push(v, t);
    }
    prevT = t;
    prevV = v;
    hasPrev = true;
  }

  flush();
  return { strips };
}
