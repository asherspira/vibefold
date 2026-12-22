/**
 * Composable PlotSet & leading-operator chain evaluator (§2.2, §2.3, §2.5).
 *
 * Evaluates a `LeadingOperator[]` prefix chain from innermost to outermost
 * (`ops[ops.length - 1]` down to `ops[0]`) over a leaf `PlotSet`.
 *
 * Intentionally zero React, DOM, Canvas, or application-specific imports.
 */

import {
  DEFAULT_GRAPH_ALGEBRA,
  getGraphAlgebraOps,
  type AlgebraId,
  type AlgebraOps,
} from './algebra.ts';
import type { ResolvedDefinitions } from './definitions.ts';
import type { CompiledGraphExpr } from './graphCore.ts';
import {
  getLeadingOperatorMeta,
  type LeadingOperator,
  type LeadingOperatorKind,
} from './leadingOperators.ts';
import {
  MAX_IMPLICIT_UNION_BRANCHES,
  MAX_UNION_BRANCHES,
  MAX_UNION_FAMILY_PRODUCT,
  planIndexBranches,
} from './unionBranches.ts';

/** One concrete plotted member produced by evaluating a leading-operator chain. */
export interface PlotBranch {
  /** Compiled formula to draw (shared across branches for set-level ops). */
  expr: CompiledGraphExpr;
  /** Effective parameter scope for this branch (outer params + bound index values). */
  scope: Readonly<Record<string, number>>;
  /**
   * Normalized position in [0, 1] along the branch gradient (§1.5).
   * Single-branch (or plain) rows have `colorT = 0`.
   */
  colorT: number;
  /** Optional debug/tooltip tag, e.g. 'k=3' or 'm=1, k=3'. */
  label?: string;
}

export interface PlotSet {
  branches: PlotBranch[];
  /** Non-blocking warnings (branch cap hit, wrong-direction step, skipped unimplemented op). */
  notes: string[];
  /** Blocking error if any operator in the chain failed validation/evaluation. */
  error: string | null;
}

export interface OperatorEvalContext {
  /** Base parameter scope (sliders + external params). */
  params: Readonly<Record<string, number>>;
  /** Maximum branch budget for non-implicit rows (default 200). */
  maxBranches?: number;
  /** True when the leaf row is implicit or inequality (default cap 60). */
  isImplicit?: boolean;
  /** Polyline/`%poly` family step count for the combined 2000-curve budget. */
  familySteps?: number;
  /** Sheet definitions for bound expressions. */
  resolvedDefs?: ResolvedDefinitions;
  /** Active algebra hook (§2.5); defaults to `'real'`. */
  algebraId?: AlgebraId;
}

export type OperatorReducer = (
  op: LeadingOperator,
  inner: PlotSet,
  ctx: OperatorEvalContext,
  algebra: AlgebraOps<unknown>
) => PlotSet;

/** Creates the 1-branch leaf PlotSet representing a row with no leading operators. */
export function leafPlotSet(
  expr: CompiledGraphExpr,
  params: Readonly<Record<string, number>>
): PlotSet {
  return {
    branches: [{ expr, scope: params, colorT: 0 }],
    notes: [],
    error: null,
  };
}

function formatIndexValue(v: number): string {
  if (Number.isInteger(v)) return String(v);
  return Number(v.toPrecision(6)).toString();
}

function appendNote(notes: string[], note: string | null): void {
  if (note && !notes.includes(note)) notes.push(note);
}

/**
 * Union reducer (`⋃`): expands each inner branch across the arithmetic index
 * sequence produced by `planIndexBranches`, enforcing total branch caps and
 * assigning normalized `colorT ∈ [0, 1]` across the resulting branches.
 */
export const unionOperatorReducer: OperatorReducer = (op, inner, ctx) => {
  if (op.kind !== 'union') return inner;
  if (inner.error !== null) return inner;

  const isImplicit =
    ctx.isImplicit ??
    (inner.branches[0]?.expr.kind === 'implicit' ||
      inner.branches[0]?.expr.kind === 'inequality');

  const baseCap =
    ctx.maxBranches ??
    (isImplicit ? MAX_IMPLICIT_UNION_BRANCHES : MAX_UNION_BRANCHES);
  const familySteps =
    typeof ctx.familySteps === 'number' && ctx.familySteps > 0
      ? Math.floor(ctx.familySteps)
      : 0;
  const familyCap =
    familySteps > 0 ? Math.max(1, Math.floor(MAX_UNION_FAMILY_PRODUCT / familySteps)) : Infinity;
  const totalCap = Math.max(1, Math.min(baseCap, familyCap));

  const resolvedDefs = ctx.resolvedDefs ?? inner.branches[0]?.expr.resolvedDefinitions;

  const plan = planIndexBranches(op, ctx.params, {
    maxBranches: baseCap,
    isImplicit,
    familySteps: familySteps || undefined,
    resolvedDefs,
  });

  if (plan.error !== null) {
    return {
      branches: [],
      notes: [...inner.notes],
      error: plan.error,
    };
  }

  const notes = [...inner.notes];
  appendNote(notes, plan.note);

  if (plan.values.length === 0 || inner.branches.length === 0) {
    return { branches: [], notes, error: null };
  }

  const expanded: PlotBranch[] = [];
  let clampedTotal = false;

  outerLoop: for (let j = 0; j < plan.values.length; j++) {
    const val = plan.values[j];
    const tag = `${plan.varName}=${formatIndexValue(val)}`;

    for (let b = 0; b < inner.branches.length; b++) {
      if (expanded.length >= totalCap) {
        clampedTotal = true;
        break outerLoop;
      }
      const branch = inner.branches[b];
      expanded.push({
        expr: branch.expr,
        scope: { ...branch.scope, [plan.varName]: val },
        colorT: 0, // assigned below once final count is known
        label: branch.label ? `${tag}, ${branch.label}` : tag,
      });
    }
  }

  if (clampedTotal) {
    if (familyCap < baseCap) {
      appendNote(notes, `Union + family limited to ${MAX_UNION_FAMILY_PRODUCT} curves`);
    } else {
      appendNote(notes, `Union limited to ${baseCap} branches`);
    }
  }

  const n = expanded.length;
  for (let i = 0; i < n; i++) {
    expanded[i].colorT = n <= 1 ? 0 : i / (n - 1);
  }

  return {
    branches: expanded,
    notes,
    error: null,
  };
};

const DEFAULT_REDUCERS: Partial<Record<LeadingOperatorKind, OperatorReducer>> = {
  union: unionOperatorReducer,
};

/**
 * Evaluates a `LeadingOperator[]` prefix chain from innermost to outermost
 * (`ops[ops.length - 1]` down to `ops[0]`) over `leaf` (§2.3).
 *
 * When `ops` is empty or undefined, returns `leaf` directly with zero overhead.
 */
export function evaluateLeadingChain(
  ops: readonly LeadingOperator[] | undefined,
  leaf: PlotSet,
  ctx: OperatorEvalContext,
  customReducers?: Partial<Record<LeadingOperatorKind, OperatorReducer>>
): PlotSet {
  if (!ops || ops.length === 0) return leaf;

  const algebra = getGraphAlgebraOps(ctx.algebraId ?? DEFAULT_GRAPH_ALGEBRA);
  let current = leaf;

  for (let i = ops.length - 1; i >= 0; i--) {
    const op = ops[i];
    const reducer = customReducers?.[op.kind] ?? DEFAULT_REDUCERS[op.kind];
    if (!reducer) {
      const meta = getLeadingOperatorMeta(op.kind);
      const label = meta ? `${meta.label} (${meta.glyph})` : op.kind;
      const notes = [...current.notes];
      appendNote(notes, `${label} is not implemented yet — skipped`);
      current = { ...current, notes };
      continue;
    }
    current = reducer(op, current, ctx, algebra);
    if (current.error !== null) return current;
  }

  return current;
}
