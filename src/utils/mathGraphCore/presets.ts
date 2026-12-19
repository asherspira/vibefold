/**
 * Pure, extensible registry of predefined Graph Expressions for Catastrophe Lab.
 *
 * Each preset can insert one or more rows (supporting single equations,
 * inequalities, piecewise constructions, or multi-row definitions + callers)
 * along with recommended default parameter slider values and framing bounds
 * for live preview boxes.
 *
 * Intentionally zero React, DOM, Canvas, or application-specific imports so
 * `mathGraphCore` stays completely portable.
 */

export type GraphPresetCategory =
  | 'piecewise'
  | 'implicit'
  | 'inequality'
  | 'explicit'
  | 'study';

export interface GraphPresetCategoryMeta {
  id: GraphPresetCategory;
  label: string;
  description: string;
}

export interface GraphPreviewBounds {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export interface GraphExpressionPreset {
  id: string;
  name: string;
  category: GraphPresetCategory;
  description: string;
  /** One or more expression rows added together into Graph Expressions. */
  expressions: readonly string[];
  /** Optional default slider values applied when the preset is inserted. */
  defaultParams?: Readonly<Record<string, number>>;
  /** Optional viewport framing used by live preview canvases. */
  previewBounds?: GraphPreviewBounds;
}

export const GRAPH_PRESET_CATEGORIES: readonly GraphPresetCategoryMeta[] = [
  {
    id: 'piecewise',
    label: 'Piecewise & Sawtooth',
    description: 'Branching ternaries, fractional waves, and discontinuous structures.',
  },
  {
    id: 'implicit',
    label: 'Implicit Curves',
    description: 'Zero-level contours F(x, y) = 0 extracted via marching squares.',
  },
  {
    id: 'inequality',
    label: 'Inequalities & Regions',
    description: 'Shaded 2D regions bounded by solid or dashed contours.',
  },
  {
    id: 'explicit',
    label: 'Explicit Functions',
    description: 'Single-valued y = f(x) and x = g(y) curves.',
  },
  {
    id: 'study',
    label: 'Studies & Multi-Row',
    description: 'Reusable helper definitions paired with plotted expressions.',
  },
];

export const DEFAULT_GRAPH_PREVIEW_BOUNDS: GraphPreviewBounds = {
  xMin: -3,
  xMax: 3,
  yMin: -2,
  yMax: 2,
};

export const GRAPH_EXPRESSION_PRESETS: readonly GraphExpressionPreset[] = [
  {
    id: 'sawtooth-capsules',
    name: 'Sawtooth Capsules',
    category: 'piecewise',
    description:
      'Alternating frac(x) lanes with implicit vertical sawtooth capsules whose heights taper linearly from y = 0 to y = 1.',
    expressions: ['y = frac(x) > 0.5 ? 1 : frac(y/a)'],
    defaultParams: { a: 0.2 },
    previewBounds: { xMin: -2.1, xMax: 2.1, yMin: -0.35, yMax: 1.45 },
  },
  {
    id: 'sawtooth-capsules-filled',
    name: 'Sawtooth Capsules (Filled)',
    category: 'inequality',
    description:
      'Translucent inequality fill highlighting the duty-cycle land regions inside the sawtooth capsules.',
    expressions: ['y > (frac(x) > 0.5 ? 1 : frac(y/a))'],
    defaultParams: { a: 0.2 },
    previewBounds: { xMin: -2.1, xMax: 2.1, yMin: -0.35, yMax: 1.45 },
  },
  {
    id: 'radiating-sawtooth-fan',
    name: 'Radiating Sawtooth Fan',
    category: 'implicit',
    description:
      'Implicit sawtooth rays fanning out from the origin across 0 ≤ y ≤ 1 as vertical frequency scales with 1/x.',
    expressions: ['y = frac(y / (x * a))'],
    defaultParams: { a: 0.3 },
    previewBounds: { xMin: -1.6, xMax: 1.6, yMin: -0.2, yMax: 1.3 },
  },
];

export interface GraphPresetCategoryGroup {
  category: GraphPresetCategoryMeta;
  presets: readonly GraphExpressionPreset[];
}

export function findGraphExpressionPreset(
  id: string
): GraphExpressionPreset | undefined {
  return GRAPH_EXPRESSION_PRESETS.find((preset) => preset.id === id);
}

export function groupGraphPresetsByCategory(
  presets: readonly GraphExpressionPreset[] = GRAPH_EXPRESSION_PRESETS,
  includeEmpty = false
): GraphPresetCategoryGroup[] {
  const byCat = new Map<GraphPresetCategory, GraphExpressionPreset[]>();
  for (const preset of presets) {
    const bucket = byCat.get(preset.category);
    if (bucket) {
      bucket.push(preset);
    } else {
      byCat.set(preset.category, [preset]);
    }
  }

  const groups: GraphPresetCategoryGroup[] = [];
  for (const category of GRAPH_PRESET_CATEGORIES) {
    const items = byCat.get(category.id) ?? [];
    if (includeEmpty || items.length > 0) {
      groups.push({ category, presets: items });
    }
  }
  return groups;
}
