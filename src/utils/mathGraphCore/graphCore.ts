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
  prepareParametricRange,
  sampleParametricCurve,
  splitParametricTuple,
  type CompiledParametric,
  type ParametricCompileHelpers,
  type SplitTupleResult,
} from './parametric.ts';
import {
  expandImplicitMultiplication,
  rewriteGraphSyntax,
  SUM_PROD_ITERATION_CAP,
  SUM_PROD_SAMPLE_BUDGET,
  type ImplicitMulOptions,
} from './rewrite.ts';
import {
  compilePointList,
  isCompiledPointList,
  splitTupleList,
  type CompiledPointList,
  type DragTarget,
  type SplitTupleListResult,
} from './tuples.ts';
import {
  compileGeometryRow,
  isCompiledGeometry,
  parseGeometrySource,
  type CompiledGeometry,
} from './geometry.ts';
import {
  getLeadingOpBoundVars,
  type LeadingOperator,
} from './leadingOperators.ts';
import {
  foldPleccativeConstant,
  rewritePleccativeRealConstant,
  type ComplexDual,
} from './pleccativeDual.ts';

export type { GraphDefinition, GraphScope, ResolvedDefinitions, CompiledParametric };
export type { CompiledPointList, DragTarget, SplitTupleListResult };
export type { CompiledGeometry };
export type { LeadingOperator };
export type { ComplexDual };
export {
  DEFAULT_PARAMETRIC_T_MIN,
  DEFAULT_PARAMETRIC_T_MAX,
  isCompiledParametric,
  sampleParametricCurve,
  isCompiledPointList,
  splitTupleList,
  isCompiledGeometry,
};

const graphMath = create(all, {});
graphMath.import(GRAPH_FUNCTIONS, { override: true });

let sampleLoopUsed = 0;
let sampleBudgetExceeded = false;

export const SUM_PROD_BUDGET_ERROR = 'sum/prod evaluation budget (2000) exceeded';

export function beginSampleEval(): void {
  sampleLoopUsed = 0;
  sampleBudgetExceeded = false;
}

export function sampleBudgetError(): string | null {
  return sampleBudgetExceeded ? SUM_PROD_BUDGET_ERROR : null;
}

function asFiniteInt(v: unknown): number {
  const n = coerceRealNumber(v);
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n);
}

function bindScopeValue(scope: Record<string, unknown>, name: string, value: number): void {
  const scoped = scope as Record<string, unknown> & {
    set?: (key: string, val: unknown) => void;
  };
  if (typeof scoped.set === 'function') scoped.set(name, value);
  else scope[name] = value;
}

function readScopeValue(scope: Record<string, unknown>, name: string): unknown {
  const scoped = scope as Record<string, unknown> & { get?: (key: string) => unknown };
  if (typeof scoped.get === 'function') {
    try {
      return scoped.get(name);
    } catch {
      return undefined;
    }
  }
  return scope[name];
}

function makeIndexedReducer(kind: 'sum' | 'prod') {
  const helper = function (
    args: MathNode[],
    _math: unknown,
    scope: Record<string, unknown>
  ): number {
    if (!Array.isArray(args) || args.length !== 4) return NaN;
    const lo = asFiniteInt(args[0].compile().evaluate(scope));
    const hi = asFiniteInt(args[1].compile().evaluate(scope));
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return NaN;
    if (hi < lo) return kind === 'sum' ? 0 : 1;
    const count = hi - lo + 1;
    if (count > SUM_PROD_ITERATION_CAP) return NaN;
    const indexNode = args[2] as unknown as { isSymbolNode?: boolean; name?: string };
    if (!indexNode.isSymbolNode || typeof indexNode.name !== 'string') return NaN;
    const index = indexNode.name;
    const body = args[3].compile();
    const prev = readScopeValue(scope, index);
    let acc = kind === 'sum' ? 0 : 1;
    try {
      for (let k = lo; k <= hi; k++) {
        sampleLoopUsed++;
        if (sampleLoopUsed > SUM_PROD_SAMPLE_BUDGET) {
          sampleBudgetExceeded = true;
          return NaN;
        }
        bindScopeValue(scope, index, k);
        const term = coerceRealNumber(body.evaluate(scope));
        if (!Number.isFinite(term)) return NaN;
        if (kind === 'sum') acc += term;
        else acc *= term;
      }
    } finally {
      if (prev !== undefined) bindScopeValue(scope, index, prev as number);
    }
    return acc;
  };
  (helper as unknown as { rawArgs: boolean }).rawArgs = true;
  return helper;
}

const __gsum = makeIndexedReducer('sum');
const __gprod = makeIndexedReducer('prod');
function __gdiff(): number {
  return NaN;
}
(__gdiff as unknown as { rawArgs: boolean }).rawArgs = true;

graphMath.import({ __gsum, __gprod, __gdiff }, { override: true });

export type GraphPlotKind =
  | 'explicit-y'
  | 'explicit-x'
  | 'implicit'
  | 'inequality'
  | 'definition'
  | 'parametric'
  | 'polar'
  | 'point'
  | 'polyline'
  | 'polyline-family'
  | 'geometry';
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
  /** Steps setting: undefined or 'auto' = kind default, otherwise a positive integer. */
  steps?: number | 'auto';
  /** Per-row key-point dots; default true for explicit rows. */
  showKeyPoints?: boolean;
  /** Optional prefix chain of leading operators (outermost first). Omitted or [] = plot as-is. */
  leadingOps?: LeadingOperator[];
}

export type StepsKind = 'parametric' | 'polar' | 'polyline-family';
export const STEPS_PRESETS: readonly number[] = [12, 24, 40, 80];
export const DEFAULT_FAMILY_STEPS: 24 = 24;
export const MAX_CURVE_STEPS: 8000 = 8000;
export const MAX_FAMILY_STEPS: 500 = 500;

/** Resolves a row's steps to a sample count. Returns null for Auto on curves (adaptive density). */
export function resolveSteps(
  kind: StepsKind,
  steps: number | 'auto' | undefined
): number | null {
  const max = kind === 'polyline-family' ? MAX_FAMILY_STEPS : MAX_CURVE_STEPS;
  if (steps === undefined || steps === 'auto') {
    return kind === 'polyline-family' ? DEFAULT_FAMILY_STEPS : null;
  }
  if (!Number.isInteger(steps) || steps < 2) return null;
  return Math.min(steps, max);
}

export function validateStepsInput(
  kind: StepsKind,
  steps: number | 'auto' | undefined
): { error: string | null; note: string | null; resolved: number | null } {
  if (steps === undefined || steps === 'auto') {
    return { error: null, note: null, resolved: resolveSteps(kind, steps) };
  }
  if (!Number.isInteger(steps) || steps < 2) {
    return {
      error: 'Steps must be a whole number of at least 2',
      note: null,
      resolved: null,
    };
  }
  const max = kind === 'polyline-family' ? MAX_FAMILY_STEPS : MAX_CURVE_STEPS;
  if (steps > max) {
    return { error: null, note: `Steps clamped to ${max}`, resolved: max };
  }
  return { error: null, note: null, resolved: steps };
}

export interface CompiledGraphExpr {
  kind: GraphPlotKind | null;
  op: '=' | InequalityOp | null; // relation of the row
  symbols: readonly string[]; // free variables -> sliders
  error: string | null; // shown on the row; never silently treated as 0
  /** explicit-*: right-hand side. implicit/inequality: F(x, y) = lhs - rhs. NaN when undefined. */
  evaluate(vars: Readonly<Record<string, number>>): number;
  /** Optional symbolic slope for explicit rows, used by key-point extrema. */
  evaluateSlope?(vars: Readonly<Record<string, number>>): number;
  /** Sheet-wide resolved definitions (unmasked), used by leading-operator bound expressions. */
  resolvedDefinitions?: ResolvedDefinitions;
  /** Optional folded Pleccative cube-root dual constant (z + w·η) attached to folded point rows. */
  pleccativeDual?: ComplexDual;
}

export interface CompileGraphListOptions {
  /** When true, enables pre-parse Pleccative constant folding (`ρ±`, `ω`, `η`, `i`). */
  pleccativeView?: boolean;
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
  'AccessorNode',
]);

const graphMathRecord = graphMath as unknown as Record<string, unknown>;

const SYNTAX_KEYWORDS = new Set<string>([
  'sum',
  'prod',
  'diff',
  'diff0',
  'diff1',
  'diff2',
  'diff3',
  'diff4',
  'diff5',
  '__gsum',
  '__gprod',
  '__gdiff',
  'theta',
]);

type ParseImplicitMulContext = Omit<
  ImplicitMulOptions,
  'isBuiltinIdentifier' | 'isBuiltinFunction'
> & {
  pleccativeView?: boolean;
};

function isBuiltinFunctionName(name: string): boolean {
  if (name.length < 2) return false;
  if (SYNTAX_KEYWORDS.has(name)) return true;
  if (
    Object.prototype.hasOwnProperty.call(GRAPH_FUNCTIONS, name) &&
    typeof GRAPH_FUNCTIONS[name] === 'function'
  ) {
    return true;
  }
  return typeof graphMathRecord[name] === 'function';
}

function isBuiltinIdentifier(name: string): boolean {
  if (RESERVED_SYMBOLS.has(name)) return true;
  if (SYNTAX_KEYWORDS.has(name)) return true;
  if (Object.prototype.hasOwnProperty.call(GRAPH_FUNCTIONS, name)) return true;
  const val = graphMathRecord[name];
  return typeof val === 'function' || typeof val === 'number';
}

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

export const INDEX_RESERVED = new Set<string>([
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

function nodeType(node: MathNode): string {
  return (node as unknown as { type?: string }).type ?? '';
}

function functionName(node: MathNode): string | null {
  const fn = node as unknown as {
    isFunctionNode?: boolean;
    fn?: { name?: string };
  };
  if (!fn.isFunctionNode && nodeType(node) !== 'FunctionNode') return null;
  return typeof fn.fn?.name === 'string' ? fn.fn.name : null;
}

function functionArgs(node: MathNode): MathNode[] {
  const args = (node as unknown as { args?: MathNode[] }).args;
  return Array.isArray(args) ? args : [];
}

function mapNodeChildren(node: MathNode, mapper: (child: MathNode) => MathNode): MathNode {
  const anyNode = node as unknown as {
    map?: (cb: (child: MathNode) => MathNode) => MathNode;
  };
  if (typeof anyNode.map === 'function') {
    return anyNode.map(mapper);
  }
  return node;
}

interface DiffDefinition {
  params: readonly string[];
  ast: MathNode;
}

let activeDiffDefs = new Map<string, DiffDefinition>();

function cloneAst(node: MathNode): MathNode {
  return graphMath.parse(node.toString());
}

function substituteParams(
  body: MathNode,
  params: readonly string[],
  args: readonly MathNode[]
): MathNode {
  const mapping = new Map<string, MathNode>();
  for (let i = 0; i < params.length; i++) mapping.set(params[i], args[i]);
  return cloneAst(body).transform((node, _path, parent) => {
    const anyNode = node as unknown as { isSymbolNode?: boolean; name?: string };
    if (!anyNode.isSymbolNode || typeof anyNode.name !== 'string') return node;
    const replacement = mapping.get(anyNode.name);
    if (!replacement) return node;
    const anyParent = parent as unknown as { isFunctionNode?: boolean; fn?: MathNode } | null;
    if (anyParent?.isFunctionNode && anyParent.fn === node) return node;
    return cloneAst(replacement);
  });
}

function expandUserFunctions(
  node: MathNode,
  visiting: Set<string>
): { ast: MathNode | null; error: string | null } {
  let error: string | null = null;
  const mapped = mapNodeChildren(node, (child) => {
    if (error !== null) return child;
    const inner = expandUserFunctions(child, visiting);
    if (inner.error !== null || !inner.ast) {
      error = inner.error ?? 'Cannot differentiate this expression';
      return child;
    }
    return inner.ast;
  });
  if (error !== null) return { ast: null, error };

  const fname = functionName(mapped);
  if (!fname) return { ast: mapped, error: null };
  const def = activeDiffDefs.get(fname);
  if (!def) return { ast: mapped, error: null };
  if (visiting.has(fname)) {
    return { ast: null, error: 'Cannot differentiate this expression' };
  }
  const args = functionArgs(mapped);
  if (args.length !== def.params.length) {
    return { ast: null, error: 'Cannot differentiate this expression' };
  }
  visiting.add(fname);
  const substituted = substituteParams(def.ast, def.params, args);
  const expanded = expandUserFunctions(substituted, visiting);
  visiting.delete(fname);
  return expanded;
}

function differentiateOnce(
  ast: MathNode,
  variable: string
): { ast: MathNode | null; error: string | null } {
  const type = nodeType(ast);
  if (type === 'ParenthesisNode') {
    const content = (ast as unknown as { content: MathNode }).content;
    return differentiateOnce(content, variable);
  }
  if (type === 'ConditionalNode') {
    const cond = ast as unknown as {
      condition: MathNode;
      trueExpr: MathNode;
      falseExpr: MathNode;
    };
    const dTrue = differentiateOnce(cond.trueExpr, variable);
    if (dTrue.error !== null || !dTrue.ast) return dTrue;
    const dFalse = differentiateOnce(cond.falseExpr, variable);
    if (dFalse.error !== null || !dFalse.ast) return dFalse;
    try {
      return {
        ast: graphMath.parse(
          `(${cond.condition.toString()}) ? (${dTrue.ast.toString()}) : (${dFalse.ast.toString()})`
        ),
        error: null,
      };
    } catch {
      return { ast: null, error: 'Cannot differentiate this expression' };
    }
  }

  const fname = functionName(ast);
  if (fname === 'sgn' || fname === 'sign') {
    return { ast: graphMath.parse('0'), error: null };
  }
  if (fname === '__gsum' || fname === '__gprod') {
    if (fname === '__gprod') {
      return { ast: null, error: 'Cannot differentiate this expression' };
    }
    const args = functionArgs(ast);
    if (args.length !== 4) {
      return { ast: null, error: 'Cannot differentiate this expression' };
    }
    const dBody = differentiateOnce(args[3], variable);
    if (dBody.error !== null || !dBody.ast) return dBody;
    try {
      return {
        ast: graphMath.parse(
          `__gsum(${args[0].toString()}, ${args[1].toString()}, ${args[2].toString()}, ${dBody.ast.toString()})`
        ),
        error: null,
      };
    } catch {
      return { ast: null, error: 'Cannot differentiate this expression' };
    }
  }

  try {
    const derived = graphMath.derivative(ast, variable);
    const simplified = graphMath.simplify(derived);
    return { ast: simplified, error: null };
  } catch {
    return { ast: null, error: 'Cannot differentiate this expression' };
  }
}

function lowerDiffAst(node: MathNode): { ast: MathNode | null; error: string | null } {
  let error: string | null = null;
  const lowered = mapNodeChildren(node, (child) => {
    if (error !== null) return child;
    const inner = lowerDiffAst(child);
    if (inner.error !== null || !inner.ast) {
      error = inner.error ?? 'Cannot differentiate this expression';
      return child;
    }
    return inner.ast;
  });
  if (error !== null) return { ast: null, error };

  const fname = functionName(lowered);
  if (fname !== '__gdiff') return { ast: lowered, error: null };

  const args = functionArgs(lowered);
  if (args.length !== 3) {
    return { ast: null, error: 'Cannot differentiate this expression' };
  }
  const varNode = args[0] as unknown as { isSymbolNode?: boolean; name?: string };
  if (!varNode.isSymbolNode || typeof varNode.name !== 'string') {
    return { ast: null, error: 'diff variable must be a symbol' };
  }
  const orderVal = Number(args[1].toString());
  if (!Number.isInteger(orderVal) || orderVal < 0 || orderVal > 5) {
    return { ast: null, error: 'Derivative order must be between 0 and 5' };
  }

  const expanded = expandUserFunctions(args[2], new Set());
  if (expanded.error !== null || !expanded.ast) {
    return { ast: null, error: expanded.error ?? 'Cannot differentiate this expression' };
  }
  let current = expanded.ast;
  for (let i = 0; i < orderVal; i++) {
    const next = differentiateOnce(current, varNode.name);
    if (next.error !== null || !next.ast) return next;
    current = next.ast;
  }
  try {
    return { ast: graphMath.simplify(current), error: null };
  } catch {
    return { ast: current, error: null };
  }
}

function constantIntValue(node: MathNode): number | null {
  const info = inspectAst(node);
  if (
    info.symbols.length > 0 ||
    info.calledFunctions.length > 0 ||
    info.usesX ||
    info.usesY
  ) {
    return null;
  }
  try {
    const n = asFiniteInt(node.compile().evaluate({}));
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function constantSampleCost(node: MathNode): number | null {
  const name = functionName(node);
  if (name === '__gsum' || name === '__gprod') {
    const args = functionArgs(node);
    if (args.length !== 4) return 0;
    const loCost = constantSampleCost(args[0]);
    const hiCost = constantSampleCost(args[1]);
    const bodyCost = constantSampleCost(args[3]);
    if (loCost === null || hiCost === null || bodyCost === null) return null;
    const lo = constantIntValue(args[0]);
    const hi = constantIntValue(args[1]);
    if (lo === null || hi === null) return null;
    if (hi < lo) return loCost + hiCost;
    const count = hi - lo + 1;
    return loCost + hiCost + count * (1 + bodyCost);
  }
  let total = 0;
  let dynamic = false;
  const anyNode = node as unknown as { forEach?: (cb: (child: MathNode) => void) => void };
  if (typeof anyNode.forEach === 'function') {
    anyNode.forEach((child) => {
      const childCost = constantSampleCost(child);
      if (childCost === null) dynamic = true;
      else total += childCost;
    });
  }
  return dynamic ? null : total;
}

function findIndexedCompileError(ast: MathNode): string | null {
  let error: string | null = null;
  ast.traverse((child: MathNode) => {
    if (error !== null) return;
    const name = functionName(child);
    if (name !== '__gsum' && name !== '__gprod') return;
    const args = functionArgs(child);
    if (args.length !== 4) {
      error = `${name === '__gsum' ? 'sum' : 'prod'} expects index, bounds, and a body`;
      return;
    }
    const indexNode = args[2] as unknown as { isSymbolNode?: boolean; name?: string };
    if (!indexNode.isSymbolNode || typeof indexNode.name !== 'string') {
      error = 'sum/prod index must be an identifier';
      return;
    }
    if (INDEX_RESERVED.has(indexNode.name)) {
      error = `sum/prod index '${indexNode.name}' is reserved`;
      return;
    }
    const loInfo = inspectAst(args[0]);
    const hiInfo = inspectAst(args[1]);
    if (
      loInfo.symbols.length === 0 &&
      hiInfo.symbols.length === 0 &&
      loInfo.calledFunctions.length === 0 &&
      hiInfo.calledFunctions.length === 0 &&
      !loInfo.usesX &&
      !loInfo.usesY &&
      !hiInfo.usesX &&
      !hiInfo.usesY
    ) {
      try {
        const lo = asFiniteInt(args[0].compile().evaluate({}));
        const hi = asFiniteInt(args[1].compile().evaluate({}));
        if (Number.isFinite(lo) && Number.isFinite(hi) && hi >= lo) {
          if (hi - lo + 1 > SUM_PROD_ITERATION_CAP) {
            error = 'sum/prod iteration limit (500) exceeded';
          }
        }
      } catch {
        // Dynamic or invalid constant bounds are handled at evaluation time.
      }
    }
  });
  if (error !== null) return error;
  const cost = constantSampleCost(ast);
  if (cost !== null && cost > SUM_PROD_SAMPLE_BUDGET) {
    return SUM_PROD_BUDGET_ERROR;
  }
  return null;
}

function parseAndLower(
  src: string,
  mulCtx?: ParseImplicitMulContext
): { ast: MathNode | null; error: string | null } {
  const parsed = parseWithPiecewise(src, mulCtx);
  if (parsed.error !== null || !parsed.ast) return parsed;
  const lowered = lowerDiffAst(parsed.ast);
  if (lowered.error !== null || !lowered.ast) {
    return { ast: null, error: lowered.error ?? 'Cannot differentiate this expression' };
  }
  const indexedError = findIndexedCompileError(lowered.ast);
  if (indexedError !== null) {
    return { ast: null, error: indexedError };
  }
  return { ast: lowered.ast, error: null };
}

function parseWithPiecewise(
  src: string,
  mulCtx?: ParseImplicitMulContext
): { ast: MathNode | null; error: string | null } {
  const preSrc = mulCtx?.pleccativeView ? rewritePleccativeRealConstant(src) : src;
  const syntax = rewriteGraphSyntax(preSrc);
  if (syntax.error !== null) {
    return { ast: null, error: syntax.error };
  }
  const rewritten = rewritePiecewiseBraces(syntax.text);
  if (rewritten.error !== null) {
    return { ast: null, error: rewritten.error };
  }
  const expandedText = expandImplicitMultiplication(rewritten.text, {
    ...mulCtx,
    isBuiltinIdentifier,
    isBuiltinFunction: isBuiltinFunctionName,
  });
  try {
    const parsed = graphMath.parse(expandedText);
    const indexedError = findIndexedCompileError(parsed);
    if (indexedError !== null) {
      return { ast: null, error: indexedError };
    }
    return { ast: parsed, error: null };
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

  const walk = (child: MathNode, parent: MathNode | null, locals: ReadonlySet<string>) => {
    const anyChild = child as unknown as {
      type?: string;
      isSymbolNode?: boolean;
      name?: string;
    };
    if (anyChild.type && UNSUPPORTED_NODE_TYPES.has(anyChild.type)) {
      unsupported = true;
    }

    const fname = functionName(child);
    if (fname === '__gsum' || fname === '__gprod') {
      const args = functionArgs(child);
      calledFns.add(fname);
      const nextLocals = new Set(locals);
      if (args.length >= 3) {
        const indexNode = args[2] as unknown as { isSymbolNode?: boolean; name?: string };
        if (indexNode.isSymbolNode && typeof indexNode.name === 'string') {
          nextLocals.add(indexNode.name);
        }
      }
      if (args[0]) walk(args[0], child, locals);
      if (args[1]) walk(args[1], child, locals);
      if (args[3]) walk(args[3], child, nextLocals);
      return;
    }

    if (anyChild.isSymbolNode && typeof anyChild.name === 'string') {
      const name = anyChild.name;
      const anyParent = parent as unknown as { isFunctionNode?: boolean; fn?: unknown } | null;
      if (anyParent && anyParent.isFunctionNode && anyParent.fn === child) {
        calledFns.add(name);
        return;
      }
      if (locals.has(name)) return;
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
      return;
    }

    const children = (child as unknown as { forEach?: (cb: (n: MathNode) => void) => void });
    if (typeof children.forEach === 'function') {
      children.forEach((n) => walk(n, child, locals));
    }
  };

  walk(node, null, new Set());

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

    if (name === '__gsum' || name === '__gprod') {
      if (argc !== 4) {
        error = `${name === '__gsum' ? 'sum' : 'prod'} expects index, bounds, and a body`;
      }
      return;
    }
    if (name === '__gdiff') {
      if (argc !== 3) {
        error = 'diff expects a variable, order, and a body';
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
    beginSampleEval();
    const probeVal = compiled.evaluate(probeScope);
    const budgetError = sampleBudgetError();
    if (budgetError !== null) {
      return { compiled: null, error: budgetError };
    }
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
  const candidateNames = new Set<string>(candidates.map((c) => c.name));
  const bodies = new Map<string, DefinitionBodyInfo>();
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (bodies.has(candidate.name)) continue;
    const parsed = parseWithPiecewise(candidate.body, {
      boundVars: candidate.params.length > 0 ? new Set(candidate.params) : undefined,
      definedNames: candidateNames,
      allowCoords: true,
      allowCurveParams: false,
    });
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
  source: string;
  tMin?: string;
  tMax?: string;
  leadingOps?: readonly LeadingOperator[];
  rel: ParsedRelation;
  isDefinitionRow: boolean;
  isPolarRow?: boolean;
  parametricTuple?: SplitTupleResult;
  tupleList?: SplitTupleListResult;
  isGeometryRow?: boolean;
  headerError?: string;
}

/**
 * Masks sheet-level constant/function definitions shadowed by a row's leading
 * operator bound index variables so row-local bindings take precedence (§1.3).
 */
function maskResolvedDefinitions(
  base: ResolvedDefinitions,
  boundVars: ReadonlySet<string>
): ResolvedDefinitions {
  if (boundVars.size === 0) return base;
  const maskedDefinedNames = new Set<string>();
  base.definedNames.forEach((name) => {
    if (!boundVars.has(name)) maskedDefinedNames.add(name);
  });
  const maskedFailedNames = new Set<string>();
  base.failedNames.forEach((name) => {
    if (!boundVars.has(name)) maskedFailedNames.add(name);
  });
  const maskedExpandedByName = new Map<string, readonly string[]>();
  base.expandedSymbolsByName.forEach((syms, name) => {
    if (!boundVars.has(name)) maskedExpandedByName.set(name, syms);
  });
  return {
    ...base,
    definedNames: maskedDefinedNames,
    failedNames: maskedFailedNames,
    expandedSymbolsByName: maskedExpandedByName,
    applyLiveScope(vars, target) {
      base.applyLiveScope(vars, target);
      boundVars.forEach((bv) => {
        const val = vars[bv];
        target[bv] = typeof val === 'number' ? val : 0;
      });
    },
  };
}

export interface CompiledScalarExpr {
  symbols: readonly string[];
  error: string | null;
  evaluate(vars: Readonly<Record<string, number>>): number;
}

/**
 * Compiles a scalar bound expression (e.g. union `from`, `to`, `step`) using the
 * same math parser, constants, functions, and optional resolved sheet definitions
 * as parametric `tMin`/`tMax`.
 */
export function compileScalarGraphExpression(
  source: string,
  opts?: {
    forbiddenVars?: readonly string[];
    resolvedDefs?: ResolvedDefinitions;
  }
): CompiledScalarExpr {
  const trimmed = source.trim();
  if (!trimmed) {
    return { symbols: [], error: 'Expression is empty', evaluate: () => NaN };
  }

  const parsed = parseAndLower(trimmed, {
    definedNames: opts?.resolvedDefs?.definedNames,
    allowCoords: false,
    allowCurveParams: false,
  });
  if (parsed.error !== null || !parsed.ast) {
    return {
      symbols: [],
      error: parsed.error ?? 'Invalid expression',
      evaluate: () => NaN,
    };
  }

  const ast = parsed.ast;
  const info = inspectAst(ast);
  if (info.unsupported) {
    return { symbols: [], error: 'Unsupported expression form', evaluate: () => NaN };
  }

  const forbidden = new Set<string>(opts?.forbiddenVars ?? ['x', 'y']);
  if ((forbidden.has('x') && info.usesX) || (forbidden.has('y') && info.usesY)) {
    return { symbols: [], error: 'Cannot reference x or y', evaluate: () => NaN };
  }
  for (let i = 0; i < info.symbols.length; i++) {
    if (forbidden.has(info.symbols[i])) {
      return {
        symbols: [],
        error: `Cannot reference '${info.symbols[i]}'`,
        evaluate: () => NaN,
      };
    }
  }

  const resolvedDefs = opts?.resolvedDefs;
  if (
    resolvedDefs &&
    (forbidden.has('x') || forbidden.has('y')) &&
    expressionLeaksOuterXY(info, resolvedDefs)
  ) {
    return { symbols: [], error: 'Cannot reference x or y', evaluate: () => NaN };
  }

  let symbols: string[];
  if (resolvedDefs) {
    const symRes = resolveRowSymbols(info.symbols, info.calledFunctions, resolvedDefs);
    if (symRes.unavailableName !== null) {
      return {
        symbols: [],
        error: `'${symRes.unavailableName}' is not available`,
        evaluate: () => NaN,
      };
    }
    symbols = symRes.symbols;
  } else {
    symbols = [...info.symbols];
  }

  const arityErr = findCallArityError(ast, resolvedDefs?.paramCountByName ?? new Map());
  if (arityErr !== null) {
    return { symbols: [], error: arityErr, evaluate: () => NaN };
  }

  const probeVars: Record<string, number> = {};
  const probeScope: Record<string, unknown> = { ...BUILTIN_CONSTANTS };
  for (let i = 0; i < symbols.length; i++) {
    probeVars[symbols[i]] = 1;
    probeScope[symbols[i]] = 1;
  }
  if (resolvedDefs) {
    resolvedDefs.setActiveVars(probeVars);
    resolvedDefs.applyLiveScope(probeVars, probeScope);
  }

  const { compiled, error } = compileAndProbe(ast, probeScope);
  if (error !== null || !compiled) {
    return { symbols: [], error: error ?? 'Invalid expression', evaluate: () => NaN };
  }

  const evalScope: Record<string, unknown> = { ...BUILTIN_CONSTANTS };
  for (let i = 0; i < symbols.length; i++) evalScope[symbols[i]] = 0;
  if (resolvedDefs) {
    resolvedDefs.applyLiveScope({}, evalScope);
  }

  return {
    symbols,
    error: null,
    evaluate(vars: Readonly<Record<string, number>>): number {
      beginSampleEval();
      if (resolvedDefs) resolvedDefs.setActiveVars(vars);
      for (let i = 0; i < symbols.length; i++) {
        const name = symbols[i];
        const val = vars[name];
        evalScope[name] = typeof val === 'number' ? val : 0;
      }
      if (resolvedDefs) resolvedDefs.applyLiveScope(vars, evalScope);
      try {
        return coerceRealNumber(compiled.evaluate(evalScope));
      } catch {
        return NaN;
      }
    },
  };
}

function tupleListDependsOnCurveParam(
  tuples: readonly { xExpr: string; yExpr: string }[],
  bodies: ReadonlyMap<string, DefinitionBodyInfo>,
  boundVars?: ReadonlySet<string>,
  definedNames?: ReadonlySet<string>
): boolean {
  const mulCtx: ParseImplicitMulContext = {
    boundVars,
    definedNames,
    allowCoords: true,
    allowCurveParams: true,
  };
  for (let i = 0; i < tuples.length; i++) {
    const xParsed = parseWithPiecewise(tuples[i].xExpr, mulCtx);
    const yParsed = parseWithPiecewise(tuples[i].yExpr, mulCtx);
    if (xParsed.ast && rhsDependsOnCurveParam(inspectAst(xParsed.ast), bodies)) return true;
    if (yParsed.ast && rhsDependsOnCurveParam(inspectAst(yParsed.ast), bodies)) return true;
  }
  return false;
}

function attachSlope(
  compiled: CompiledGraphExpr,
  rhsAst: MathNode,
  variable: 'x' | 'y',
  symbols: readonly string[],
  resolvedDefs: ResolvedDefinitions
): void {
  const expanded = expandUserFunctions(rhsAst, new Set());
  const derived = differentiateOnce(expanded.ast ?? rhsAst, variable);
  if (derived.error !== null || !derived.ast) return;
  let slopeCompiled;
  try {
    slopeCompiled = derived.ast.compile();
  } catch {
    return;
  }
  const evalScope: Record<string, unknown> = {
    ...BUILTIN_CONSTANTS,
    x: NaN,
    y: NaN,
  };
  for (let k = 0; k < symbols.length; k++) evalScope[symbols[k]] = 0;
  resolvedDefs.applyLiveScope({}, evalScope);
  compiled.evaluateSlope = (vars) => {
    beginSampleEval();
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
      return coerceRealNumber(slopeCompiled.evaluate(evalScope));
    } catch {
      return NaN;
    }
  };
}

/**
 * Compiles all rows in a graph expression list together so user-defined
 * functions (`f(x) = ...`, `g(x, y) = ...`) and named constants (`a = 3`)
 * are visible to both earlier and later rows, including parametric and polar curves.
 */
export function compileGraphList(
  rows: readonly Pick<GraphExpression, 'id' | 'source' | 'tMin' | 'tMax' | 'leadingOps'>[],
  options?: CompileGraphListOptions
): Map<string, CompiledGraphExpr> {
  const result = new Map<string, CompiledGraphExpr>();
  if (rows.length === 0) return result;
  const pleccativeView = options?.pleccativeView === true;

  const preclassified: PreclassifiedRow[] = [];
  const defCandidates: DefinitionCandidate[] = [];

  // Phase 1: Detect geometry, tuple lists, split relations, detect polar rows and definition rows
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];

    if (row.source.trim().startsWith('%')) {
      preclassified.push({
        id: row.id,
        source: row.source,
        tMin: row.tMin,
        tMax: row.tMax,
        leadingOps: row.leadingOps,
        rel: { op: '=', lhs: null, rhs: row.source.trim(), error: null },
        isDefinitionRow: false,
        isGeometryRow: true,
      });
      continue;
    }

    const tupleList = splitTupleList(row.source);
    if (tupleList.matched) {
      preclassified.push({
        id: row.id,
        source: row.source,
        tMin: row.tMin,
        tMax: row.tMax,
        leadingOps: row.leadingOps,
        rel: { op: '=', lhs: null, rhs: row.source.trim(), error: null },
        isDefinitionRow: false,
        tupleList,
      });
      continue;
    }

    const tuple = splitParametricTuple(row.source);
    if (tuple.matched) {
      preclassified.push({
        id: row.id,
        source: row.source,
        tMin: row.tMin,
        tMax: row.tMax,
        leadingOps: row.leadingOps,
        rel: { op: '=', lhs: null, rhs: row.source.trim(), error: null },
        isDefinitionRow: false,
        parametricTuple: tuple,
      });
      continue;
    }

    const rel = splitRelation(row.source);

    if (rel.error !== null || rel.op === null || rel.op !== '=' || rel.lhs === null) {
      preclassified.push({
        id: row.id,
        source: row.source,
        tMin: row.tMin,
        tMax: row.tMax,
        leadingOps: row.leadingOps,
        rel,
        isDefinitionRow: false,
      });
      continue;
    }

    const rowBoundVars = new Set<string>(getLeadingOpBoundVars(row.leadingOps));
    const lhsIsPureCoordProduct =
      rel.lhs.length >= 2 && /^[xy]+$/.test(rel.lhs);
    const lhsSplitsWithBoundVar =
      rowBoundVars.size > 0 &&
      expandImplicitMultiplication(rel.lhs, {
        boundVars: rowBoundVars,
        allowCoords: true,
        allowCurveParams: false,
        isBuiltinIdentifier,
        isBuiltinFunction: isBuiltinFunctionName,
      }) !== rel.lhs;

    const header =
      lhsIsPureCoordProduct || lhsSplitsWithBoundVar
        ? null
        : detectDefinitionHeader(rel.lhs);
    if (header === null) {
      preclassified.push({
        id: row.id,
        source: row.source,
        tMin: row.tMin,
        tMax: row.tMax,
        leadingOps: row.leadingOps,
        rel,
        isDefinitionRow: false,
      });
      continue;
    }

    if ('error' in header) {
      preclassified.push({
        id: row.id,
        source: row.source,
        tMin: row.tMin,
        tMax: row.tMax,
        leadingOps: row.leadingOps,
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
      preclassified.push({
        id: row.id,
        source: row.source,
        tMin: row.tMin,
        tMax: row.tMax,
        leadingOps: row.leadingOps,
        rel,
        isDefinitionRow: true,
      });
      continue;
    }

    // Single-identifier LHS with '=': distinguish explicit curves (`y = ...`, `x = g(y)`),
    // polar curves (`r = f(t)` / `r = f(theta)`), and implicit equations (`a = x^2 + y^2`,
    // `r = 2x`) from named constant definitions (`a = 3`, `pi = 3`, `x = 2`).
    if (header.name === 'y') {
      preclassified.push({
        id: row.id,
        source: row.source,
        tMin: row.tMin,
        tMax: row.tMax,
        leadingOps: row.leadingOps,
        rel,
        isDefinitionRow: false,
      });
      continue;
    }

    const rhsParsed = parseWithPiecewise(rel.rhs, {
      boundVars: rowBoundVars.size > 0 ? rowBoundVars : undefined,
      allowCoords: true,
      allowCurveParams: header.name === 'r',
      pleccativeView,
    });
    if (rhsParsed.error === null && rhsParsed.ast) {
      const rhsInfo = inspectAst(rhsParsed.ast);
      if (header.name === 'r' && isPolarRhsInfo(rhsInfo)) {
        preclassified.push({
          id: row.id,
          source: row.source,
          tMin: row.tMin,
          tMax: row.tMax,
          leadingOps: row.leadingOps,
          rel,
          isDefinitionRow: false,
          isPolarRow: true,
        });
        continue;
      }
      if (rhsInfo.usesX || rhsInfo.usesY) {
        // RHS references x or y (e.g. `x = y^2`, `x = x^2`, `r = 2x`, `a = x^2 + y^2`) -> plotted equation
        preclassified.push({
          id: row.id,
          source: row.source,
          tMin: row.tMin,
          tMax: row.tMax,
          leadingOps: row.leadingOps,
          rel,
          isDefinitionRow: false,
        });
        continue;
      }
    } else if (header.name === 'x' || header.name === 'r') {
      // Malformed RHS on `x = ...` or `r = ...` -> report parse error as plotted row
      preclassified.push({
        id: row.id,
        source: row.source,
        tMin: row.tMin,
        tMax: row.tMax,
        leadingOps: row.leadingOps,
        rel,
        isDefinitionRow: false,
      });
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
    preclassified.push({
      id: row.id,
      source: row.source,
      tMin: row.tMin,
      tMax: row.tMax,
      leadingOps: row.leadingOps,
      rel,
      isDefinitionRow: true,
    });
  }

  // Reclassify `r = ...` rows that depend on t/theta only through referenced definitions.
  const definitionBodies = collectDefinitionBodyInfo(defCandidates);
  const candidateDefNames = new Set<string>(defCandidates.map((c) => c.name));
  for (let i = 0; i < preclassified.length; i++) {
    const item = preclassified[i];
    if (!item.isDefinitionRow || item.headerError || item.rel.lhs !== 'r' || item.rel.error !== null) {
      continue;
    }
    const itemBoundVars = new Set<string>(getLeadingOpBoundVars(item.leadingOps));
    const rhsParsed = parseWithPiecewise(item.rel.rhs, {
      boundVars: itemBoundVars.size > 0 ? itemBoundVars : undefined,
      definedNames: candidateDefNames,
      allowCoords: true,
      allowCurveParams: true,
    });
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

  const finalDefCandidateNames = new Set<string>(defCandidates.map((c) => c.name));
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

  activeDiffDefs = new Map();
  for (let i = 0; i < defCandidates.length; i++) {
    const candidate = defCandidates[i];
    if (activeDiffDefs.has(candidate.name)) continue;
    const parsed = parseWithPiecewise(candidate.body, {
      boundVars: candidate.params.length > 0 ? new Set(candidate.params) : undefined,
      definedNames: finalDefCandidateNames,
      allowCoords: true,
      allowCurveParams: false,
    });
    if (parsed.error !== null || !parsed.ast) continue;
    activeDiffDefs.set(candidate.name, { params: candidate.params, ast: parsed.ast });
  }

  // Phase 2: Resolve all definitions in topological order
  const resolvedDefs = resolveDefinitions(defCandidates, {
    parseExpr: (src, params) =>
      parseAndLower(src, {
        boundVars: params && params.length > 0 ? new Set(params) : undefined,
        definedNames: finalDefCandidateNames,
        allowCoords: true,
        allowCurveParams: false,
        pleccativeView,
      }),
    inspectAst,
    isReservedName: isReservedDefinitionName,
    builtinConstants: BUILTIN_CONSTANTS,
    coerceReal: coerceRealNumber,
    isNumericOrComplex: isNumericOrComplexValue,
    validateAst,
  });

  const baseParametricHelpers: Omit<ParametricCompileHelpers, 'parseExpr'> = {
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

    const boundVars = new Set<string>(
      isDefinitionRow ? [] : getLeadingOpBoundVars(item.leadingOps)
    );
    const rowDefs =
      boundVars.size > 0 ? maskResolvedDefinitions(resolvedDefs, boundVars) : resolvedDefs;
    const rowBoundOpt = boundVars.size > 0 ? boundVars : undefined;
    const rowParametricHelpers: ParametricCompileHelpers = {
      ...baseParametricHelpers,
      parseExpr: (src, opts) =>
        parseAndLower(src, {
          boundVars: rowBoundOpt,
          definedNames: rowDefs.definedNames,
          allowCoords: opts?.allowCoords ?? true,
          allowCurveParams: opts?.allowCurveParams ?? true,
          pleccativeView,
        }),
      expressionLeaksOuterXY:
        boundVars.size > 0
          ? (info) => expressionLeaksOuterXY(info, rowDefs)
          : baseParametricHelpers.expressionLeaksOuterXY,
    };

    if (item.isGeometryRow) {
      const compiledGeo = compileGeometryRow(
        item.source,
        item.tMin,
        item.tMax,
        rowDefs,
        rowParametricHelpers,
        (info) => rhsDependsOnCurveParam(info, definitionBodies),
        prepareParametricRange
      );
      compiledGeo.resolvedDefinitions = resolvedDefs;
      result.set(id, compiledGeo);
      continue;
    }

    if (item.tupleList?.matched) {
      if (item.tupleList.error !== null) {
        const errExpr = makeErrorExpr(item.tupleList.error, null);
        errExpr.resolvedDefinitions = resolvedDefs;
        result.set(id, errExpr);
        continue;
      }
      const tuples = item.tupleList.tuples;
      const dependsOnParam = tupleListDependsOnCurveParam(
        tuples,
        definitionBodies,
        rowBoundOpt,
        rowDefs.definedNames
      );
      if (tuples.length === 1 && dependsOnParam) {
        const compiledParam = compileParametricTuple(
          tuples[0].xExpr,
          tuples[0].yExpr,
          item.tMin,
          item.tMax,
          rowDefs,
          rowParametricHelpers
        );
        compiledParam.resolvedDefinitions = resolvedDefs;
        result.set(id, compiledParam);
        continue;
      }
      const kind =
        tuples.length === 1 ? 'point' : dependsOnParam ? 'polyline-family' : 'polyline';
      const compiledPts = compilePointList(
        tuples,
        kind,
        item.tMin,
        item.tMax,
        rowDefs,
        rowParametricHelpers,
        prepareParametricRange
      );
      compiledPts.resolvedDefinitions = resolvedDefs;
      result.set(id, compiledPts);
      continue;
    }

    if (item.parametricTuple?.matched) {
      if (item.parametricTuple.error !== null) {
        const errExpr = makeErrorExpr(item.parametricTuple.error, null);
        errExpr.resolvedDefinitions = resolvedDefs;
        result.set(id, errExpr);
        continue;
      }
      const compiledParam = compileParametricTuple(
        item.parametricTuple.xExpr,
        item.parametricTuple.yExpr,
        item.tMin,
        item.tMax,
        rowDefs,
        rowParametricHelpers
      );
      compiledParam.resolvedDefinitions = resolvedDefs;
      result.set(id, compiledParam);
      continue;
    }

    if (isDefinitionRow) {
      if (headerError) {
        const errExpr = makeErrorExpr(headerError, null);
        errExpr.resolvedDefinitions = resolvedDefs;
        result.set(id, errExpr);
        continue;
      }
      const defErr = resolvedDefs.errorsByRowId.get(id) ?? null;
      if (defErr !== null) {
        const errExpr = makeErrorExpr(defErr, null);
        errExpr.resolvedDefinitions = resolvedDefs;
        result.set(id, errExpr);
        continue;
      }
      const defSyms = resolvedDefs.expandedSymbolsByRowId.get(id) ?? [];
      result.set(id, {
        kind: 'definition',
        op: '=',
        symbols: defSyms,
        error: null,
        resolvedDefinitions: resolvedDefs,
        evaluate: () => NaN,
      });
      continue;
    }

    if (rel.error !== null || rel.op === null) {
      const errExpr = makeErrorExpr(rel.error);
      errExpr.resolvedDefinitions = resolvedDefs;
      result.set(id, errExpr);
      continue;
    }

    if (pleccativeView && rel.lhs === null && rel.op === '=' && rel.error === null) {
      const folded = foldPleccativeConstant(rel.rhs);
      if (folded.folded) {
        if (folded.error !== null || folded.value === null) {
          const errExpr = makeErrorExpr(
            folded.error ?? 'Invalid pleccative constant',
            null
          );
          errExpr.resolvedDefinitions = resolvedDefs;
          result.set(id, errExpr);
          continue;
        }
        const v = folded.value;
        const ptExpr: CompiledPointList = {
          kind: 'point',
          op: null,
          symbols: [],
          error: null,
          vertexCount: 1,
          evaluate: () => v.zr,
          evaluateVertices: () => [[v.zr, v.zi]],
          dragTargets: [
            { kind: 'fixed', tupleIndex: 0, component: 0 },
            { kind: 'fixed', tupleIndex: 0, component: 1 },
          ],
          resolvedDefinitions: resolvedDefs,
          pleccativeDual: v,
        };
        result.set(id, ptExpr);
        continue;
      }
    }

    const rowMulCtx: ParseImplicitMulContext = {
      boundVars: rowBoundOpt,
      definedNames: rowDefs.definedNames,
      allowCoords: true,
      allowCurveParams: item.isPolarRow === true,
      pleccativeView,
    };
    const rhsParsed = parseAndLower(rel.rhs, rowMulCtx);
    if (rhsParsed.error !== null || !rhsParsed.ast) {
      const errExpr = makeErrorExpr(rhsParsed.error);
      errExpr.resolvedDefinitions = resolvedDefs;
      result.set(id, errExpr);
      continue;
    }
    const rhsAst = rhsParsed.ast;
    const rhsInfo = inspectAst(rhsAst);
    if (rhsInfo.unsupported) {
      const errExpr = makeErrorExpr('Unsupported expression form');
      errExpr.resolvedDefinitions = resolvedDefs;
      result.set(id, errExpr);
      continue;
    }

    if (item.isPolarRow) {
      const compiledPolar = compilePolarRow(
        rhsAst,
        rhsInfo,
        item.tMin,
        item.tMax,
        rowDefs,
        rowParametricHelpers
      );
      compiledPolar.resolvedDefinitions = resolvedDefs;
      result.set(id, compiledPolar);
      continue;
    }

    // Bare expression (no top-level relational operator): explicit-y f(x)
    if (rel.lhs === null) {
      if (rhsInfo.usesY) {
        const errExpr = makeErrorExpr('Use = or an inequality for expressions with y');
        errExpr.resolvedDefinitions = resolvedDefs;
        result.set(id, errExpr);
        continue;
      }

      const symRes = resolveRowSymbols(
        rhsInfo.symbols,
        rhsInfo.calledFunctions,
        rowDefs
      );
      if (symRes.unavailableName !== null) {
        const errExpr = makeErrorExpr(`'${symRes.unavailableName}' is not available`);
        errExpr.resolvedDefinitions = resolvedDefs;
        result.set(id, errExpr);
        continue;
      }
      const symbols = symRes.symbols;

      const probeVars: Record<string, number> = { x: 1, y: 1 };
      for (let k = 0; k < symbols.length; k++) probeVars[symbols[k]] = 1;
      rowDefs.setActiveVars(probeVars);

      const probeScope: Record<string, unknown> = {
        ...BUILTIN_CONSTANTS,
        x: 1,
        y: 1,
      };
      for (let k = 0; k < symbols.length; k++) probeScope[symbols[k]] = 1;
      rowDefs.applyLiveScope(probeVars, probeScope);

      const arityError = validateAst(rhsAst);
      if (arityError !== null) {
        const errExpr = makeErrorExpr(arityError);
        errExpr.resolvedDefinitions = resolvedDefs;
        result.set(id, errExpr);
        continue;
      }

      const { compiled, error } = compileAndProbe(rhsAst, probeScope);
      if (error !== null || !compiled) {
        const errExpr = makeErrorExpr(error);
        errExpr.resolvedDefinitions = resolvedDefs;
        result.set(id, errExpr);
        continue;
      }

      const evalScope: Record<string, unknown> = {
        ...BUILTIN_CONSTANTS,
        x: NaN,
        y: NaN,
      };
      for (let k = 0; k < symbols.length; k++) evalScope[symbols[k]] = 0;
      rowDefs.applyLiveScope({}, evalScope);

      result.set(id, {
        kind: 'explicit-y',
        op: '=',
        symbols,
        error: null,
        resolvedDefinitions: resolvedDefs,
        evaluate(vars: Readonly<Record<string, number>>): number {
          beginSampleEval();
          rowDefs.setActiveVars(vars);
          evalScope.x = vars.x ?? NaN;
          evalScope.y = vars.y ?? NaN;
          for (let k = 0; k < symbols.length; k++) {
            const name = symbols[k];
            const val = vars[name];
            evalScope[name] = typeof val === 'number' ? val : 0;
          }
          rowDefs.applyLiveScope(vars, evalScope);
          try {
            return coerceRealNumber(compiled.evaluate(evalScope));
          } catch {
            return NaN;
          }
        },
      });
      const bareCompiled = result.get(id)!;
      attachSlope(bareCompiled, rhsAst, 'x', symbols, rowDefs);
      continue;
    }

    // Two-sided relation: parse and inspect LHS as well
    const lhsParsed = parseAndLower(rel.lhs, rowMulCtx);
    if (lhsParsed.error !== null || !lhsParsed.ast) {
      const errExpr = makeErrorExpr(lhsParsed.error);
      errExpr.resolvedDefinitions = resolvedDefs;
      result.set(id, errExpr);
      continue;
    }
    const lhsAst = lhsParsed.ast;
    const lhsInfo = inspectAst(lhsAst);
    if (lhsInfo.unsupported) {
      const errExpr = makeErrorExpr('Unsupported expression form');
      errExpr.resolvedDefinitions = resolvedDefs;
      result.set(id, errExpr);
      continue;
    }

    // Fast explicit path for y = f(x) (no y on RHS) and x = g(y) (no x on RHS)
    const isExplicitY = rel.op === '=' && rel.lhs === 'y' && !rhsInfo.usesY;
    const isExplicitX = rel.op === '=' && rel.lhs === 'x' && !rhsInfo.usesX;

    if (isExplicitY || isExplicitX) {
      const symRes = resolveRowSymbols(
        rhsInfo.symbols,
        rhsInfo.calledFunctions,
        rowDefs
      );
      if (symRes.unavailableName !== null) {
        const errExpr = makeErrorExpr(`'${symRes.unavailableName}' is not available`);
        errExpr.resolvedDefinitions = resolvedDefs;
        result.set(id, errExpr);
        continue;
      }
      const symbols = symRes.symbols;

      const probeVars: Record<string, number> = { x: 1, y: 1 };
      for (let k = 0; k < symbols.length; k++) probeVars[symbols[k]] = 1;
      rowDefs.setActiveVars(probeVars);

      const probeScope: Record<string, unknown> = {
        ...BUILTIN_CONSTANTS,
        x: 1,
        y: 1,
      };
      for (let k = 0; k < symbols.length; k++) probeScope[symbols[k]] = 1;
      rowDefs.applyLiveScope(probeVars, probeScope);

      const arityError = validateAst(rhsAst);
      if (arityError !== null) {
        const errExpr = makeErrorExpr(arityError);
        errExpr.resolvedDefinitions = resolvedDefs;
        result.set(id, errExpr);
        continue;
      }

      const { compiled, error } = compileAndProbe(rhsAst, probeScope);
      if (error !== null || !compiled) {
        const errExpr = makeErrorExpr(error);
        errExpr.resolvedDefinitions = resolvedDefs;
        result.set(id, errExpr);
        continue;
      }

      const evalScope: Record<string, unknown> = {
        ...BUILTIN_CONSTANTS,
        x: NaN,
        y: NaN,
      };
      for (let k = 0; k < symbols.length; k++) evalScope[symbols[k]] = 0;
      rowDefs.applyLiveScope({}, evalScope);

      const kind: GraphPlotKind = isExplicitY ? 'explicit-y' : 'explicit-x';
      result.set(id, {
        kind,
        op: '=',
        symbols,
        error: null,
        resolvedDefinitions: resolvedDefs,
        evaluate(vars: Readonly<Record<string, number>>): number {
          beginSampleEval();
          rowDefs.setActiveVars(vars);
          evalScope.x = vars.x ?? NaN;
          evalScope.y = vars.y ?? NaN;
          for (let k = 0; k < symbols.length; k++) {
            const name = symbols[k];
            const val = vars[name];
            evalScope[name] = typeof val === 'number' ? val : 0;
          }
          rowDefs.applyLiveScope(vars, evalScope);
          try {
            return coerceRealNumber(compiled.evaluate(evalScope));
          } catch {
            return NaN;
          }
        },
      });
      attachSlope(result.get(id)!, rhsAst, isExplicitY ? 'x' : 'y', symbols, rowDefs);
      continue;
    }

    // Implicit equation (lhs = rhs) or 2D inequality (lhs < / <= / > / >= rhs)
    // Sign convention: F(x, y) = lhs - rhs
    const mergedRawSyms = Array.from(new Set<string>([...lhsInfo.symbols, ...rhsInfo.symbols]));
    const mergedCalledFns = Array.from(
      new Set<string>([...lhsInfo.calledFunctions, ...rhsInfo.calledFunctions])
    );
    const symRes = resolveRowSymbols(mergedRawSyms, mergedCalledFns, rowDefs);
    if (symRes.unavailableName !== null) {
      const errExpr = makeErrorExpr(`'${symRes.unavailableName}' is not available`);
      errExpr.resolvedDefinitions = resolvedDefs;
      result.set(id, errExpr);
      continue;
    }
    const symbols = symRes.symbols;

    const probeVars: Record<string, number> = { x: 1, y: 1 };
    for (let k = 0; k < symbols.length; k++) probeVars[symbols[k]] = 1;
    rowDefs.setActiveVars(probeVars);

    const probeScope: Record<string, unknown> = {
      ...BUILTIN_CONSTANTS,
      x: 1,
      y: 1,
    };
    for (let k = 0; k < symbols.length; k++) probeScope[symbols[k]] = 1;
    rowDefs.applyLiveScope(probeVars, probeScope);

    const lhsArityError = validateAst(lhsAst);
    if (lhsArityError !== null) {
      const errExpr = makeErrorExpr(lhsArityError);
      errExpr.resolvedDefinitions = resolvedDefs;
      result.set(id, errExpr);
      continue;
    }
    const rhsArityError = validateAst(rhsAst);
    if (rhsArityError !== null) {
      const errExpr = makeErrorExpr(rhsArityError);
      errExpr.resolvedDefinitions = resolvedDefs;
      result.set(id, errExpr);
      continue;
    }

    const lhsRes = compileAndProbe(lhsAst, probeScope);
    if (lhsRes.error !== null || !lhsRes.compiled) {
      const errExpr = makeErrorExpr(lhsRes.error);
      errExpr.resolvedDefinitions = resolvedDefs;
      result.set(id, errExpr);
      continue;
    }
    const rhsRes = compileAndProbe(rhsAst, probeScope);
    if (rhsRes.error !== null || !rhsRes.compiled) {
      const errExpr = makeErrorExpr(rhsRes.error);
      errExpr.resolvedDefinitions = resolvedDefs;
      result.set(id, errExpr);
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
    rowDefs.applyLiveScope({}, evalScope);

    const kind: GraphPlotKind = rel.op === '=' ? 'implicit' : 'inequality';
    const op = rel.op;
    result.set(id, {
      kind,
      op,
      symbols,
      error: null,
      resolvedDefinitions: resolvedDefs,
      evaluate(vars: Readonly<Record<string, number>>): number {
        beginSampleEval();
        rowDefs.setActiveVars(vars);
        evalScope.x = vars.x ?? NaN;
        evalScope.y = vars.y ?? NaN;
        for (let k = 0; k < symbols.length; k++) {
          const name = symbols[k];
          const val = vars[name];
          evalScope[name] = typeof val === 'number' ? val : 0;
        }
        rowDefs.applyLiveScope(vars, evalScope);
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
