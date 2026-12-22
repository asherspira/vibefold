/**
 * Pure index-range planner, validation, bound-symbol extraction, and shadowing
 * checks for Indexed Union (`⋃`) and other indexed leading operators (§1.3, §1.4, §1.6).
 *
 * Intentionally zero React, DOM, Canvas, or application-specific imports.
 */

import type { ResolvedDefinitions } from './definitions.ts';
import {
  INDEX_RESERVED,
  compileScalarGraphExpression,
  type CompiledScalarExpr,
} from './graphCore.ts';
import type { IndexRange, LeadingOperator } from './leadingOperators.ts';

export const MAX_UNION_BRANCHES = 200;
export const MAX_IMPLICIT_UNION_BRANCHES = 60;
export const MAX_UNION_FAMILY_PRODUCT = 2000;
export const MAX_UNION_KEYPOINT_BRANCHES = 12;

export const UNION_INDEX_SUGGESTIONS: readonly string[] = ['k', 'n', 'm', 'j'];

const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const UNION_INDEX_RESERVED: ReadonlySet<string> = new Set<string>([
  ...INDEX_RESERVED,
  't',
  'theta',
]);

export interface UnionIndexValidation {
  name: string;
  error: string | null;
}

/**
 * Validates an index variable name according to §1.3 & §1.6.
 */
export function validateUnionIndexName(rawVar: string): UnionIndexValidation {
  const name = rawVar.trim();
  if (!name || !IDENT_RE.test(name)) {
    return {
      name,
      error: 'Index must be a single letter or name',
    };
  }
  if (UNION_INDEX_RESERVED.has(name)) {
    return {
      name,
      error: `Index '${name}' is reserved`,
    };
  }
  return { name, error: null };
}

/**
 * Compiles one bound expression (`from`, `to`, or `step`) forbidding `x`, `y`,
 * and the operator's own index variable.
 */
export function compileUnionBoundExpression(
  expr: string,
  ownIndex: string,
  resolvedDefs?: ResolvedDefinitions
): CompiledScalarExpr {
  const forbidden = ownIndex ? ['x', 'y', ownIndex] : ['x', 'y'];
  return compileScalarGraphExpression(expr, {
    forbiddenVars: forbidden,
    resolvedDefs,
  });
}

/**
 * Extracts free parameter symbols referenced inside a single `IndexRange`'s
 * `from`, `to`, and optional `step` expressions so slider discovery includes them (§1.3).
 */
export function extractUnionRangeSymbols(
  range: IndexRange,
  resolvedDefs?: ResolvedDefinitions
): string[] {
  const ownIndex = range.var.trim();
  const seen = new Set<string>();
  const out: string[] = [];

  const parts = [range.from, range.to, range.step ?? ''];
  for (let i = 0; i < parts.length; i++) {
    const raw = parts[i].trim();
    if (!raw) continue;
    const compiled = compileUnionBoundExpression(raw, ownIndex, resolvedDefs);
    if (compiled.error !== null) continue;
    for (let s = 0; s < compiled.symbols.length; s++) {
      const sym = compiled.symbols[s];
      if (!seen.has(sym)) {
        seen.add(sym);
        out.push(sym);
      }
    }
  }
  return out;
}

/**
 * Extracts all free parameter symbols from bound expressions across a `leadingOps` chain,
 * excluding variables bound by earlier (outer) operators in the same chain.
 */
export function extractLeadingOpsRangeSymbols(
  ops: readonly LeadingOperator[] | undefined,
  resolvedDefs?: ResolvedDefinitions
): string[] {
  if (!ops || ops.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  const outerBound = new Set<string>();

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    const syms = extractUnionRangeSymbols(
      {
        var: op.var,
        from: op.from,
        to: op.to,
        step: op.kind === 'integral' ? op.samples : op.step,
      },
      resolvedDefs
    );
    for (let s = 0; s < syms.length; s++) {
      const sym = syms[s];
      if (outerBound.has(sym) || seen.has(sym)) continue;
      seen.add(sym);
      out.push(sym);
    }
    const v = op.var.trim();
    if (IDENT_RE.test(v)) outerBound.add(v);
  }

  return out;
}

export interface PlanIndexBranchesOptions {
  /** Override max branch cap (defaults to 200, or 60 when `isImplicit` is true). */
  maxBranches?: number;
  /** True for implicit equations and 2D inequalities (cap = 60). */
  isImplicit?: boolean;
  /** Optional polyline/`%poly` family step count for the combined 2000-curve budget. */
  familySteps?: number;
  /** Optional sheet definitions so bounds can reference defined constants/functions. */
  resolvedDefs?: ResolvedDefinitions;
}

export interface IndexBranchPlan {
  varName: string;
  values: number[];
  count: number;
  clamped: boolean;
  clampedByFamilyBudget: boolean;
  error: string | null;
  note: string | null;
}

/**
 * Evaluates `from`, `to`, and `step` in `scope` and produces the arithmetic
 * sequence `lo, lo + s, lo + 2s, ...` up to `hi` with exact §1.4 & §1.6
 * epsilon, clamping, error, and warning semantics.
 */
export function planIndexBranches(
  range: IndexRange,
  scope: Readonly<Record<string, number>>,
  opts: PlanIndexBranchesOptions = {}
): IndexBranchPlan {
  const indexCheck = validateUnionIndexName(range.var);
  if (indexCheck.error !== null) {
    return {
      varName: indexCheck.name,
      values: [],
      count: 0,
      clamped: false,
      clampedByFamilyBudget: false,
      error: indexCheck.error,
      note: null,
    };
  }
  const varName = indexCheck.name;

  const fromTrim = range.from.trim();
  const toTrim = range.to.trim();
  const stepTrim = (range.step ?? '').trim() || '1';

  const fromCompiled = compileUnionBoundExpression(fromTrim, varName, opts.resolvedDefs);
  if (fromCompiled.error !== null) {
    return {
      varName,
      values: [],
      count: 0,
      clamped: false,
      clampedByFamilyBudget: false,
      error: `Invalid union bound: ${range.from}`,
      note: null,
    };
  }
  const toCompiled = compileUnionBoundExpression(toTrim, varName, opts.resolvedDefs);
  if (toCompiled.error !== null) {
    return {
      varName,
      values: [],
      count: 0,
      clamped: false,
      clampedByFamilyBudget: false,
      error: `Invalid union bound: ${range.to}`,
      note: null,
    };
  }
  const stepCompiled = compileUnionBoundExpression(stepTrim, varName, opts.resolvedDefs);
  if (stepCompiled.error !== null) {
    return {
      varName,
      values: [],
      count: 0,
      clamped: false,
      clampedByFamilyBudget: false,
      error: `Invalid union bound: ${range.step ?? stepTrim}`,
      note: null,
    };
  }

  const lo = fromCompiled.evaluate(scope);
  if (!Number.isFinite(lo)) {
    return {
      varName,
      values: [],
      count: 0,
      clamped: false,
      clampedByFamilyBudget: false,
      error: `Invalid union bound: ${range.from}`,
      note: null,
    };
  }

  const hi = toCompiled.evaluate(scope);
  if (!Number.isFinite(hi)) {
    return {
      varName,
      values: [],
      count: 0,
      clamped: false,
      clampedByFamilyBudget: false,
      error: `Invalid union bound: ${range.to}`,
      note: null,
    };
  }

  const s = stepCompiled.evaluate(scope);
  if (!Number.isFinite(s) || s === 0) {
    return {
      varName,
      values: [],
      count: 0,
      clamped: false,
      clampedByFamilyBudget: false,
      error: 'Union step must be nonzero',
      note: null,
    };
  }

  const eps = 1e-9 * Math.max(1, Math.abs(hi));

  // Single-point range: lo === hi (within eps) draws 1 branch regardless of step sign.
  if (Math.abs(hi - lo) <= eps) {
    return {
      varName,
      values: [lo],
      count: 1,
      clamped: false,
      clampedByFamilyBudget: false,
      error: null,
      note: null,
    };
  }

  // Wrong-direction step: draws 0 branches with a non-blocking warning (§1.6).
  if ((s > 0 && hi < lo - eps) || (s < 0 && hi > lo + eps)) {
    return {
      varName,
      values: [],
      count: 0,
      clamped: false,
      clampedByFamilyBudget: false,
      error: null,
      note: 'Union step goes away from the upper bound',
    };
  }

  const baseCap =
    opts.maxBranches ??
    (opts.isImplicit ? MAX_IMPLICIT_UNION_BRANCHES : MAX_UNION_BRANCHES);
  const familySteps =
    typeof opts.familySteps === 'number' && opts.familySteps > 0
      ? Math.floor(opts.familySteps)
      : 0;
  const familyCap =
    familySteps > 0 ? Math.max(1, Math.floor(MAX_UNION_FAMILY_PRODUCT / familySteps)) : Infinity;
  const effectiveCap = Math.max(1, Math.min(baseCap, familyCap));

  const values: number[] = [];
  let clamped = false;
  let j = 0;

  while (true) {
    const val = lo + j * s;
    const within = s > 0 ? val <= hi + eps : val >= hi - eps;
    if (!within) break;
    if (values.length >= effectiveCap) {
      clamped = true;
      break;
    }
    // Clean tiny floating-point drift at zero so e.g. -0.5 + 1*0.5 is 0, not -1e-16
    values.push(Math.abs(val) <= 1e-12 * Math.max(1, Math.abs(lo), Math.abs(hi)) ? 0 : val);
    j++;
  }

  const clampedByFamilyBudget = clamped && familyCap < baseCap;
  let note: string | null = null;
  if (clampedByFamilyBudget) {
    note = `Union + family limited to ${MAX_UNION_FAMILY_PRODUCT} curves`;
  } else if (clamped) {
    note = `Union limited to ${baseCap} branches`;
  }

  return {
    varName,
    values,
    count: values.length,
    clamped,
    clampedByFamilyBudget,
    error: null,
    note,
  };
}

/**
 * Checks whether any leading operator index name shadows an existing slider or
 * sheet definition, returning non-blocking warning strings (§1.3, §1.6).
 */
export function checkLeadingOpShadowing(
  ops: readonly LeadingOperator[] | undefined,
  sliderNames: ReadonlySet<string>,
  definedNames: ReadonlySet<string>
): string[] {
  if (!ops || ops.length === 0) return [];
  const warnings: string[] = [];
  const reported = new Set<string>();

  for (let i = 0; i < ops.length; i++) {
    const name = ops[i].var.trim();
    if (!IDENT_RE.test(name) || reported.has(name)) continue;
    if (definedNames.has(name)) {
      warnings.push(`Index '${name}' hides definition '${name}' inside this row`);
      reported.add(name);
    } else if (sliderNames.has(name)) {
      warnings.push(`Index '${name}' hides slider '${name}' inside this row`);
      reported.add(name);
    }
  }
  return warnings;
}
