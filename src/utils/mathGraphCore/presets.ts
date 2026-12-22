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

import type { LeadingOperator } from './leadingOperators.ts';
import {
  MACTUTOR_CURVES_ATTRIBUTION,
  MACTUTOR_GRAPH_PRESETS,
  MACTUTOR_PRESET_CATEGORIES,
} from './mactutorPresets.ts';

export {
  MACTUTOR_CURVES_ATTRIBUTION,
  MACTUTOR_GRAPH_PRESETS,
  MACTUTOR_PRESET_CATEGORIES,
};

export interface PresetAttribution {
  sourceName: string;
  sourceUrl: string;
  institution?: string;
  authors?: string;
  licenseName: string;
  licenseUrl: string;
  note?: string;
}

export type GraphPresetCategory =
  | 'indexed-union'
  | 'piecewise'
  | 'implicit'
  | 'inequality'
  | 'explicit'
  | 'study'
  | 'mactutor-implicit-conics-cubics'
  | 'mactutor-implicit-quartics'
  | 'mactutor-explicit'
  | 'mactutor-polar'
  | 'mactutor-parametric';

export interface GraphPresetCategoryMeta {
  id: GraphPresetCategory;
  label: string;
  description: string;
  attribution?: PresetAttribution;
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
  /** Optional leading operator chain per expression row (parallel to `expressions`). */
  leadingOpsByRow?: readonly (readonly LeadingOperator[] | undefined)[];
  /** Optional parametric/polar lower bound per row. */
  tMinByRow?: readonly (string | undefined)[];
  /** Optional parametric/polar upper bound per row. */
  tMaxByRow?: readonly (string | undefined)[];
  /** Optional steps override per row (for parametric/polar/polyline-family). */
  stepsByRow?: readonly (number | 'auto' | undefined)[];
  /** Optional default slider values applied when the preset is inserted. */
  defaultParams?: Readonly<Record<string, number>>;
  /** Optional viewport framing used by live preview canvases. */
  previewBounds?: GraphPreviewBounds;
  /** Optional source & license attribution (e.g. CC BY-SA 4.0). */
  attribution?: PresetAttribution;
}

export const GRAPH_PRESET_CATEGORIES: readonly GraphPresetCategoryMeta[] = [
  {
    id: 'indexed-union',
    label: 'Indexed Union (⋃)',
    description: 'Families of curves, envelopes, and nested geometry swept over a leading index.',
  },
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
  ...MACTUTOR_PRESET_CATEGORIES,
];

export const DEFAULT_GRAPH_PREVIEW_BOUNDS: GraphPreviewBounds = {
  xMin: -3,
  xMax: 3,
  yMin: -2,
  yMax: 2,
};

export const GRAPH_EXPRESSION_PRESETS: readonly GraphExpressionPreset[] = [
  {
    id: 'union-concentric-circles',
    name: 'Concentric Circles',
    category: 'indexed-union',
    description:
      'Six concentric implicit circles with radius k = 1..6 coloured along a cyan-to-ultraviolet gradient.',
    expressions: ['x^2 + y^2 = k^2'],
    leadingOpsByRow: [
      [{ kind: 'union', var: 'k', from: '1', to: '6', endColor: '#a855f7' }],
    ],
    previewBounds: { xMin: -10.4, xMax: 10.4, yMin: -6.5, yMax: 6.5 },
  },
  {
    id: 'union-shifted-wave-family',
    name: 'Shifted Wave Family',
    category: 'indexed-union',
    description:
      'Thirteen phase-shifted sine waves swept across k = -6..6 showing interference ridges.',
    expressions: ['y = sin(x + k/2)'],
    leadingOpsByRow: [[{ kind: 'union', var: 'k', from: '-6', to: '6' }]],
    previewBounds: { xMin: -5.2, xMax: 5.2, yMin: -1.65, yMax: 1.65 },
  },
  {
    id: 'union-envelope-string-art',
    name: 'Envelope / String Art',
    category: 'indexed-union',
    description:
      'Fractional-step family of intercept lines forming a parabolic caustic envelope controlled by slider a.',
    expressions: ['x/k + y/(a - k) = 1'],
    leadingOpsByRow: [
      [{ kind: 'union', var: 'k', from: '0.5', to: 'a - 0.5', step: '0.5' }],
    ],
    defaultParams: { a: 5 },
    previewBounds: { xMin: -1.2, xMax: 6.8, yMin: -0.8, yMax: 5.8 },
  },
  {
    id: 'union-rotated-line-family',
    name: 'Rotated Line Family',
    category: 'indexed-union',
    description:
      'Twelve radial spokes rotated in 15-degree increments through the origin.',
    expressions: ['y = tan(k*pi/12) * x'],
    leadingOpsByRow: [[{ kind: 'union', var: 'k', from: '0', to: '11' }]],
    previewBounds: { xMin: -4, xMax: 4, yMin: -2.5, yMax: 2.5 },
  },
  {
    id: 'union-lissajous-rotation',
    name: 'Lissajous Rotation',
    category: 'indexed-union',
    description:
      'Eight phase-stepped 3:2 Lissajous parametric figures tracing a folded ribbon torus.',
    expressions: ['(sin(3*t + k*pi/8), sin(2*t))'],
    leadingOpsByRow: [[{ kind: 'union', var: 'k', from: '0', to: '7' }]],
    previewBounds: { xMin: -1.9, xMax: 1.9, yMin: -1.25, yMax: 1.25 },
  },
  {
    id: 'union-nested-squares',
    name: 'Nested Squares',
    category: 'indexed-union',
    description:
      'Five concentric %rect geometry frames expanding outward from k = 1 to k = 5.',
    expressions: ['%rect(-k, -k, 2*k, 2*k)'],
    leadingOpsByRow: [[{ kind: 'union', var: 'k', from: '1', to: '5' }]],
    previewBounds: { xMin: -8.8, xMax: 8.8, yMin: -5.5, yMax: 5.5 },
  },
  {
    id: 'union-of-families',
    name: 'Union of Families',
    category: 'indexed-union',
    description:
      'Three concentric chord families combining an indexed union over k = 1..3 with a t-parameterized polyline family.',
    expressions: ['(cos(t), sin(t)), (k*cos(t + 1.2), k*sin(t + 1.2))'],
    leadingOpsByRow: [[{ kind: 'union', var: 'k', from: '1', to: '3' }]],
    tMinByRow: ['0'],
    tMaxByRow: ['2*pi'],
    stepsByRow: [24],
    previewBounds: { xMin: -5.2, xMax: 5.2, yMin: -3.25, yMax: 3.25 },
  },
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
  ...MACTUTOR_GRAPH_PRESETS,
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
