/**
 * Algebra Hook for Catastrophe Lab Graph Expressions (§2.5).
 *
 * Phase 1 implements the `real` algebra and keeps the real evaluation fast path
 * direct (zero per-sample overhead). Other algebras are typed and registered as
 * unimplemented placeholders so future value-level operators (∑, ∏, ∫) and
 * non-real algebras slot into `evaluateLeadingChain` without a schema migration.
 *
 * Intentionally zero React, DOM, Canvas, or application-specific imports.
 */

import {
  PD_ONE,
  PD_ZERO,
  cdScale,
  pdAdd,
  pdMul,
  type PleccativeDual,
} from './pleccativeDual.ts';

export type AlgebraId =
  | 'real'
  | 'complex'
  | 'tropical-min-plus'
  | 'dual'
  | 'pleccative-dual'
  | 'split-complex'
  | 'clifford-2d'
  | 'clifford-3d';

export interface AlgebraOps<V = number> {
  id: AlgebraId;
  label: string;
  zero: V;
  one: V;
  add(a: V, b: V): V;
  mul(a: V, b: V): V;
  /** Optional: scalar multiple used by integral quadrature weights. */
  scale?(a: V, s: number): V;
  /** Converts a plotted value to a real residual/height for contouring or explicit plotting. */
  toReal?(v: V): number;
  /** Set-level combination semantics: how branches combine into the plotted set. */
  combineSets?: 'union' | 'intersection';
  implemented: boolean;
}

export const REAL_ALGEBRA_OPS: AlgebraOps<number> = {
  id: 'real',
  label: 'Real (ℝ)',
  zero: 0,
  one: 1,
  add: (a, b) => a + b,
  mul: (a, b) => a * b,
  scale: (a, s) => a * s,
  toReal: (v) => v,
  combineSets: 'union',
  implemented: true,
};

export const PLECCATIVE_DUAL_ALGEBRA_OPS: AlgebraOps<PleccativeDual> = {
  id: 'pleccative-dual',
  label: 'Pleccative cube-root dual',
  zero: PD_ZERO,
  one: PD_ONE,
  add: pdAdd,
  mul: pdMul,
  scale: (v, s) => ({
    a: v.a * s,
    b: v.b * s,
    c: cdScale(v.c, s),
  }),
  toReal: (v) => v.c.zr,
  combineSets: 'union',
  implemented: true,
};

function makePlaceholderAlgebra(id: AlgebraId, label: string): AlgebraOps<unknown> {
  return {
    id,
    label,
    zero: 0,
    one: 1,
    add: () => {
      throw new Error(`Algebra '${id}' is not implemented yet`);
    },
    mul: () => {
      throw new Error(`Algebra '${id}' is not implemented yet`);
    },
    implemented: false,
  };
}

export const GRAPH_ALGEBRA_REGISTRY: Readonly<Record<AlgebraId, AlgebraOps<unknown>>> = {
  real: REAL_ALGEBRA_OPS,
  complex: makePlaceholderAlgebra('complex', 'Complex (ℂ)'),
  'tropical-min-plus': makePlaceholderAlgebra('tropical-min-plus', 'Tropical (min, +)'),
  dual: makePlaceholderAlgebra('dual', 'Dual Numbers (ℝ[ε])'),
  'pleccative-dual': PLECCATIVE_DUAL_ALGEBRA_OPS as AlgebraOps<unknown>,
  'split-complex': makePlaceholderAlgebra('split-complex', 'Split-Complex (ℝ[j])'),
  'clifford-2d': makePlaceholderAlgebra('clifford-2d', 'Clifford 2D (Cl₂)'),
  'clifford-3d': makePlaceholderAlgebra('clifford-3d', 'Clifford 3D (Cl₃)'),
};

export const DEFAULT_GRAPH_ALGEBRA: AlgebraId = 'real';

export function getGraphAlgebraOps(id: AlgebraId = DEFAULT_GRAPH_ALGEBRA): AlgebraOps<unknown> {
  return GRAPH_ALGEBRA_REGISTRY[id] ?? REAL_ALGEBRA_OPS;
}
