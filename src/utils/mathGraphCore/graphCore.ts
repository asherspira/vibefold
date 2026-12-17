/**
 * Pure, framework-agnostic mathematical graphing core for explicit 2D curves
 * (`y = f(x)`, bare `f(x)`, `x = g(y)`), implicit equations (`F(x, y) = 0`),
 * and 2D inequalities (`<`, `<=`, `>`, `>=`, including Unicode `≤` and `≥`).
 *
 * Intentionally depends ONLY on `mathjs` — zero React, DOM, Canvas, or
 * application-specific imports so it can be extracted into a shared library.
 */

import { parse, type EvalFunction, type MathNode } from 'mathjs';

export type GraphPlotKind = 'explicit-y' | 'explicit-x' | 'implicit' | 'inequality';
export type InequalityOp = '<' | '<=' | '>' | '>=';

export interface GraphExpression {
  id: string;
  source: string; // raw text as typed
  visible: boolean;
  color: string; // from EQUATION_COLOR_PALETTE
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
};

const UNSUPPORTED_NODE_TYPES = new Set<string>([
  'AssignmentNode',
  'BlockNode',
  'FunctionAssignmentNode',
  'ArrayNode',
  'ObjectNode',
  'RangeNode',
]);

function makeErrorExpr(error: string | null): CompiledGraphExpr {
  return {
    kind: null,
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

const RELATION_OP_REGEX = /<=|>=|!=|==|[<>=]/g;

function splitRelation(source: string): ParsedRelation {
  const trimmed = source.trim();
  if (!trimmed) {
    return { op: null, lhs: null, rhs: '', error: null };
  }

  // Normalise Unicode inequality operators ≤ and ≥
  const normalized = trimmed.replace(/≤/g, '<=').replace(/≥/g, '>=');

  const matches = Array.from(normalized.matchAll(RELATION_OP_REGEX));
  if (matches.length === 0) {
    return { op: '=', lhs: null, rhs: normalized, error: null };
  }

  if (matches.length > 1) {
    return {
      op: null,
      lhs: null,
      rhs: '',
      error: 'Chained or mixed relations are not supported',
    };
  }

  const match = matches[0];
  const rawOp = match[0];
  if (rawOp === '!=' || rawOp === '==') {
    return {
      op: null,
      lhs: null,
      rhs: '',
      error: `Unsupported operator ${rawOp}`,
    };
  }

  const op = rawOp as '=' | InequalityOp;
  const idx = match.index ?? 0;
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
  usesX: boolean;
  usesY: boolean;
  unsupported: boolean;
}

function inspectAst(node: MathNode): AstInspection {
  const found = new Set<string>();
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
    if (anyParent && anyParent.isFunctionNode && anyParent.fn === child) return;

    const name = anyChild.name;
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
    usesX,
    usesY,
    unsupported,
  };
}

function compileAndProbe(
  ast: MathNode,
  probeScope: Record<string, number>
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

export const mathjsEvaluator: MathEvaluator = {
  compile(source: string): CompiledGraphExpr {
    const rel = splitRelation(source);
    if (rel.error !== null || rel.op === null) {
      return makeErrorExpr(rel.error);
    }

    let rhsAst: MathNode;
    try {
      rhsAst = parse(rel.rhs);
    } catch (err) {
      return makeErrorExpr(err instanceof Error ? err.message : 'Invalid expression');
    }

    const rhsInfo = inspectAst(rhsAst);
    if (rhsInfo.unsupported) {
      return makeErrorExpr('Unsupported expression form');
    }

    // Bare expression (no relational operator): explicit-y f(x)
    if (rel.lhs === null) {
      if (rhsInfo.usesY) {
        return makeErrorExpr('Use = or an inequality for expressions with y');
      }

      const symbols = rhsInfo.symbols;
      const probeScope: Record<string, number> = {
        ...BUILTIN_CONSTANTS,
        x: 1,
        y: 1,
      };
      for (let k = 0; k < symbols.length; k++) {
        probeScope[symbols[k]] = 1;
      }

      const { compiled, error } = compileAndProbe(rhsAst, probeScope);
      if (error !== null || !compiled) {
        return makeErrorExpr(error);
      }

      const evalScope: Record<string, number> = {
        ...BUILTIN_CONSTANTS,
        x: NaN,
        y: NaN,
      };
      for (let k = 0; k < symbols.length; k++) {
        evalScope[symbols[k]] = 0;
      }

      return {
        kind: 'explicit-y',
        op: '=',
        symbols,
        error: null,
        evaluate(vars: Readonly<Record<string, number>>): number {
          evalScope.x = vars.x ?? NaN;
          evalScope.y = vars.y ?? NaN;
          for (let k = 0; k < symbols.length; k++) {
            const name = symbols[k];
            const val = vars[name];
            evalScope[name] = typeof val === 'number' ? val : 0;
          }
          try {
            return coerceRealNumber(compiled.evaluate(evalScope));
          } catch {
            return NaN;
          }
        },
      };
    }

    // Two-sided relation: parse and inspect LHS as well
    let lhsAst: MathNode;
    try {
      lhsAst = parse(rel.lhs);
    } catch (err) {
      return makeErrorExpr(err instanceof Error ? err.message : 'Invalid expression');
    }

    const lhsInfo = inspectAst(lhsAst);
    if (lhsInfo.unsupported) {
      return makeErrorExpr('Unsupported expression form');
    }

    // Fast explicit path for y = f(x) (no y on RHS) and x = g(y) (no x on RHS)
    const isExplicitY = rel.op === '=' && rel.lhs === 'y' && !rhsInfo.usesY;
    const isExplicitX = rel.op === '=' && rel.lhs === 'x' && !rhsInfo.usesX;

    if (isExplicitY || isExplicitX) {
      const symbols = rhsInfo.symbols;
      const probeScope: Record<string, number> = {
        ...BUILTIN_CONSTANTS,
        x: 1,
        y: 1,
      };
      for (let k = 0; k < symbols.length; k++) {
        probeScope[symbols[k]] = 1;
      }

      const { compiled, error } = compileAndProbe(rhsAst, probeScope);
      if (error !== null || !compiled) {
        return makeErrorExpr(error);
      }

      const evalScope: Record<string, number> = {
        ...BUILTIN_CONSTANTS,
        x: NaN,
        y: NaN,
      };
      for (let k = 0; k < symbols.length; k++) {
        evalScope[symbols[k]] = 0;
      }

      const kind: GraphPlotKind = isExplicitY ? 'explicit-y' : 'explicit-x';
      return {
        kind,
        op: '=',
        symbols,
        error: null,
        evaluate(vars: Readonly<Record<string, number>>): number {
          evalScope.x = vars.x ?? NaN;
          evalScope.y = vars.y ?? NaN;
          for (let k = 0; k < symbols.length; k++) {
            const name = symbols[k];
            const val = vars[name];
            evalScope[name] = typeof val === 'number' ? val : 0;
          }
          try {
            return coerceRealNumber(compiled.evaluate(evalScope));
          } catch {
            return NaN;
          }
        },
      };
    }

    // Implicit equation (lhs = rhs) or 2D inequality (lhs < / <= / > / >= rhs)
    // Sign convention: F(x, y) = lhs - rhs
    const mergedSet = new Set<string>(lhsInfo.symbols);
    for (let k = 0; k < rhsInfo.symbols.length; k++) {
      mergedSet.add(rhsInfo.symbols[k]);
    }
    const symbols = Array.from(mergedSet).sort();

    const probeScope: Record<string, number> = {
      ...BUILTIN_CONSTANTS,
      x: 1,
      y: 1,
    };
    for (let k = 0; k < symbols.length; k++) {
      probeScope[symbols[k]] = 1;
    }

    const lhsRes = compileAndProbe(lhsAst, probeScope);
    if (lhsRes.error !== null || !lhsRes.compiled) {
      return makeErrorExpr(lhsRes.error);
    }
    const rhsRes = compileAndProbe(rhsAst, probeScope);
    if (rhsRes.error !== null || !rhsRes.compiled) {
      return makeErrorExpr(rhsRes.error);
    }

    const lhsCompiled = lhsRes.compiled;
    const rhsCompiled = rhsRes.compiled;

    const evalScope: Record<string, number> = {
      ...BUILTIN_CONSTANTS,
      x: NaN,
      y: NaN,
    };
    for (let k = 0; k < symbols.length; k++) {
      evalScope[symbols[k]] = 0;
    }

    const kind: GraphPlotKind = rel.op === '=' ? 'implicit' : 'inequality';
    const op = rel.op;
    return {
      kind,
      op,
      symbols,
      error: null,
      evaluate(vars: Readonly<Record<string, number>>): number {
        evalScope.x = vars.x ?? NaN;
        evalScope.y = vars.y ?? NaN;
        for (let k = 0; k < symbols.length; k++) {
          const name = symbols[k];
          const val = vars[name];
          evalScope[name] = typeof val === 'number' ? val : 0;
        }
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
    };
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
