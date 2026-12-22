/**
 * Leading Operator schema, static registry, normalization, and formatting helpers
 * for Catastrophe Lab Graph Expressions (§2.1, §4.1).
 *
 * Stored as an outermost-first array `leadingOps?: LeadingOperator[]` on each
 * GraphExpression row. Omitted or `[]` means "Plot as-is" (`ƒ`).
 *
 * Intentionally zero React, DOM, Canvas, or application-specific imports.
 */

export type LeadingOperatorKind =
  | 'union'
  | 'intersection' // Phase 2 (menu preview only in Phase 1)
  | 'sum' // reserved, not in the menu
  | 'product' // reserved, not in the menu
  | 'integral'; // reserved, not in the menu

/** Index range shared by every indexed operator. All fields are expression strings. */
export interface IndexRange {
  var: string; // default 'k'
  from: string; // default '1'
  to: string; // default '6'
  step?: string; // default '1' when omitted
}

/** Rendering metadata shared by set-level operators. */
export interface BranchStyle {
  /** End colour of the two-colour branch gradient, '#rrggbb'. Start colour is the row colour. */
  endColor?: string;
}

export type UnionLeadingOperator = { kind: 'union' } & IndexRange & BranchStyle;
export type IntersectionLeadingOperator = { kind: 'intersection' } & IndexRange & BranchStyle;
export type SumLeadingOperator = { kind: 'sum' } & IndexRange;
export type ProductLeadingOperator = { kind: 'product' } & IndexRange;
export interface IntegralLeadingOperator {
  kind: 'integral';
  var: string; // continuous variable
  from: string;
  to: string;
  samples?: string; // quadrature resolution, expression string
}

export type LeadingOperator =
  | UnionLeadingOperator
  | IntersectionLeadingOperator
  | SumLeadingOperator
  | ProductLeadingOperator
  | IntegralLeadingOperator;

export type OperatorLevel = 'set' | 'value';

export interface LeadingOperatorMeta {
  kind: LeadingOperatorKind;
  glyph: string; // '⋃', '⋂', '∑', '∏', '∫'
  label: string;
  hint: string;
  level: OperatorLevel;
  implemented: boolean; // Phase 1: union only
  shownInMenu: boolean; // Phase 1: union, intersection
  usesIndex: boolean;
}

export const DEFAULT_OPERATOR_GLYPH = 'ƒ';
export const DEFAULT_OPERATOR_LABEL = 'Plot as-is';

export const LEADING_OPERATOR_REGISTRY: readonly LeadingOperatorMeta[] = [
  {
    kind: 'union',
    glyph: '⋃',
    label: 'Indexed union',
    hint: 'Plot the equation once for each index value and draw all of them',
    level: 'set',
    implemented: true,
    shownInMenu: true,
    usesIndex: true,
  },
  {
    kind: 'intersection',
    glyph: '⋂',
    label: 'Indexed intersection',
    hint: 'Keep only what every index value has in common (Phase 2)',
    level: 'set',
    implemented: false,
    shownInMenu: true,
    usesIndex: true,
  },
  {
    kind: 'sum',
    glyph: '∑',
    label: 'Indexed sum',
    hint: 'Sum values across index values before plotting',
    level: 'value',
    implemented: false,
    shownInMenu: false,
    usesIndex: true,
  },
  {
    kind: 'product',
    glyph: '∏',
    label: 'Indexed product',
    hint: 'Multiply values across index values before plotting',
    level: 'value',
    implemented: false,
    shownInMenu: false,
    usesIndex: true,
  },
  {
    kind: 'integral',
    glyph: '∫',
    label: 'Definite integral',
    hint: 'Integrate over a continuous parameter range',
    level: 'value',
    implemented: false,
    shownInMenu: false,
    usesIndex: true,
  },
];

const KNOWN_KINDS = new Set<string>(LEADING_OPERATOR_REGISTRY.map((m) => m.kind));
const HEX6_RE = /^#[0-9a-fA-F]{6}$/;

export function getLeadingOperatorMeta(
  kind: LeadingOperatorKind
): LeadingOperatorMeta | undefined {
  return LEADING_OPERATOR_REGISTRY.find((m) => m.kind === kind);
}

export function createDefaultUnionOperator(): UnionLeadingOperator {
  return {
    kind: 'union',
    var: 'k',
    from: '1',
    to: '6',
  };
}

export function cloneLeadingOperator(op: LeadingOperator): LeadingOperator {
  return { ...op };
}

export function cloneLeadingOps(
  ops: readonly LeadingOperator[] | undefined
): LeadingOperator[] | undefined {
  if (!ops || ops.length === 0) return undefined;
  return ops.map((op) => ({ ...op }));
}

export interface NormalizeLeadingOpsResult {
  ops: LeadingOperator[] | undefined;
  warnings: string[];
}

/**
 * Normalizes a persisted or raw `leadingOps` array: drops null/non-object/unknown
 * operator kinds (recording warnings), preserves known kinds, ignores invalid
 * `endColor` values silently (§1.6), and returns `undefined` when empty.
 */
export function normalizeLeadingOpsWithWarnings(raw: unknown): NormalizeLeadingOpsResult {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ops: undefined, warnings: [] };
  }

  const out: LeadingOperator[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') {
      warnings.push(`Ignored invalid leading operator at index ${i}`);
      continue;
    }
    const rec = item as Record<string, unknown>;
    const kind = rec.kind;
    if (typeof kind !== 'string' || !KNOWN_KINDS.has(kind)) {
      warnings.push(`Dropped unknown leading operator kind '${String(kind)}'`);
      continue;
    }

    const v = typeof rec.var === 'string' ? rec.var : 'k';
    const from = typeof rec.from === 'string' ? rec.from : '1';
    const to = typeof rec.to === 'string' ? rec.to : '6';

    if (kind === 'integral') {
      const op: IntegralLeadingOperator = {
        kind: 'integral',
        var: v,
        from,
        to,
        ...(typeof rec.samples === 'string' && rec.samples.trim() !== ''
          ? { samples: rec.samples }
          : {}),
      };
      out.push(op);
      continue;
    }

    const step =
      typeof rec.step === 'string' && rec.step.trim() !== '' ? rec.step : undefined;

    if (kind === 'union' || kind === 'intersection') {
      const endColor =
        typeof rec.endColor === 'string' && HEX6_RE.test(rec.endColor.trim())
          ? rec.endColor.trim().toLowerCase()
          : undefined;
      const op: UnionLeadingOperator | IntersectionLeadingOperator = {
        kind,
        var: v,
        from,
        to,
        ...(step !== undefined ? { step } : {}),
        ...(endColor !== undefined ? { endColor } : {}),
      };
      out.push(op);
      continue;
    }

    if (kind === 'sum' || kind === 'product') {
      const op: SumLeadingOperator | ProductLeadingOperator = {
        kind,
        var: v,
        from,
        to,
        ...(step !== undefined ? { step } : {}),
      };
      out.push(op);
    }
  }

  return {
    ops: out.length > 0 ? out : undefined,
    warnings,
  };
}

export function normalizeLeadingOps(raw: unknown): LeadingOperator[] | undefined {
  return normalizeLeadingOpsWithWarnings(raw).ops;
}

/**
 * Returns every valid identifier bound by an operator in `ops`.
 */
export function getLeadingOpBoundVars(
  ops: readonly LeadingOperator[] | undefined
): string[] {
  if (!ops || ops.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < ops.length; i++) {
    const v = ops[i].var.trim();
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(v) && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

/**
 * Deterministic key describing `leadingOps` for renderer caching (§3.5).
 */
export function serializeLeadingOpsKey(
  ops: readonly LeadingOperator[] | undefined
): string {
  if (!ops || ops.length === 0) return '';
  return ops
    .map((op) => {
      if (op.kind === 'integral') {
        return `${op.kind}:${op.var}:${op.from}:${op.to}:${op.samples ?? ''}`;
      }
      const endColor =
        op.kind === 'union' || op.kind === 'intersection' ? (op.endColor ?? '') : '';
      return `${op.kind}:${op.var}:${op.from}:${op.to}:${op.step ?? ''}:${endColor}`;
    })
    .join(';');
}

/**
 * Compact human-readable label for a row's leading operator chain, e.g. `⋃ k=1..6`.
 */
export function formatLeadingOpsSummary(
  ops: readonly LeadingOperator[] | undefined
): string {
  if (!ops || ops.length === 0) return '';
  return ops
    .map((op) => {
      const glyph = getLeadingOperatorMeta(op.kind)?.glyph ?? op.kind;
      const base = `${glyph} ${op.var.trim() || '?'}=${op.from.trim()}..${op.to.trim()}`;
      if (op.kind !== 'integral' && op.step && op.step.trim() !== '' && op.step.trim() !== '1') {
        return `${base} (step ${op.step.trim()})`;
      }
      return base;
    })
    .join(' ');
}

export interface LeadingOpsCsvColumns {
  leading_ops: string;
  op_var: string;
  op_from: string;
  op_to: string;
  op_step: string;
  op_end_color: string;
}

/**
 * Produces the 6 CSV export columns defined in §4.1 (blank for plain rows;
 * space-joined in chain order for multi-operator chains).
 */
export function formatLeadingOpsCsvColumns(
  ops: readonly LeadingOperator[] | undefined
): LeadingOpsCsvColumns {
  if (!ops || ops.length === 0) {
    return {
      leading_ops: '',
      op_var: '',
      op_from: '',
      op_to: '',
      op_step: '',
      op_end_color: '',
    };
  }

  const kinds: string[] = [];
  const vars: string[] = [];
  const froms: string[] = [];
  const tos: string[] = [];
  const steps: string[] = [];
  const endColors: string[] = [];

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    kinds.push(op.kind);
    vars.push(op.var.trim());
    froms.push(op.from.trim());
    tos.push(op.to.trim());
    if (op.kind !== 'integral' && op.step && op.step.trim() !== '') {
      steps.push(op.step.trim());
    }
    if (
      (op.kind === 'union' || op.kind === 'intersection') &&
      op.endColor &&
      HEX6_RE.test(op.endColor.trim())
    ) {
      endColors.push(op.endColor.trim().toLowerCase());
    }
  }

  return {
    leading_ops: kinds.join(' '),
    op_var: vars.join(' '),
    op_from: froms.join(' '),
    op_to: tos.join(' '),
    op_step: steps.join(' '),
    op_end_color: endColors.join(' '),
  };
}
