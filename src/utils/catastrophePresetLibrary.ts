/**
 * Unified, extensible Preset Library catalog for Catastrophe Lab.
 *
 * Organizes presets by top-level object type (Graph Expressions, Matrix
 * Equations, and future Particles and Manifolds) and sub-categories within
 * each object type so the Preset Library popup can grow cleanly without
 * structural rewrites.
 */

import {
  MATRIX_EQUATION_PRESETS,
  type MatrixEquationPresetId,
  type MatrixEquationPresetMeta,
} from './catastropheEquations';
import {
  GRAPH_EXPRESSION_PRESETS,
  groupGraphPresetsByCategory,
  type GraphExpressionPreset,
} from './mathGraphCore/presets';

export type PresetObjectTypeId =
  | 'graph-expressions'
  | 'matrix-equations'
  | 'particles'
  | 'manifolds';

export interface PresetObjectTypeMeta {
  id: PresetObjectTypeId;
  label: string;
  shortLabel: string;
  description: string;
  emptyHint: string;
}

export const PRESET_OBJECT_TYPES: readonly PresetObjectTypeMeta[] = [
  {
    id: 'graph-expressions',
    label: 'Graph Expressions',
    shortLabel: 'Graphs',
    description: 'Explicit curves, implicit contours, inequalities, and piecewise formulas.',
    emptyHint: 'No graph expression presets match the current filter.',
  },
  {
    id: 'matrix-equations',
    label: 'Matrix Equations',
    shortLabel: 'Matrices',
    description: '3×3 homogeneous vector-field equations placed in Control Space.',
    emptyHint: 'No matrix equation presets match the current filter.',
  },
  {
    id: 'particles',
    label: 'Particles',
    shortLabel: 'Particles',
    description: 'Particle emitter patterns, wavefront bursts, and trajectory setups.',
    emptyHint: 'Particle presets are not registered yet. Future emitter and wavefront presets will appear here.',
  },
  {
    id: 'manifolds',
    label: 'Manifolds',
    shortLabel: 'Manifolds',
    description: 'Catastrophe fold generators, barrier arrangements, and control-space surfaces.',
    emptyHint: 'Manifold presets are not registered yet. Future fold and surface presets will appear here.',
  },
];

export type CatalogPresetItem =
  | {
      objectType: 'graph-expressions';
      id: string;
      name: string;
      categoryId: string;
      categoryLabel: string;
      description: string;
      searchText: string;
      preset: GraphExpressionPreset;
    }
  | {
      objectType: 'matrix-equations';
      id: MatrixEquationPresetId;
      name: string;
      categoryId: string;
      categoryLabel: string;
      description: string;
      searchText: string;
      preset: MatrixEquationPresetMeta;
    }
  | {
      objectType: 'particles';
      id: string;
      name: string;
      categoryId: string;
      categoryLabel: string;
      description: string;
      searchText: string;
    }
  | {
      objectType: 'manifolds';
      id: string;
      name: string;
      categoryId: string;
      categoryLabel: string;
      description: string;
      searchText: string;
    };

export interface CatalogPresetGroup {
  categoryId: string;
  categoryLabel: string;
  categoryDescription: string;
  items: readonly CatalogPresetItem[];
}

const MATRIX_CATEGORY_BY_ID: Record<
  MatrixEquationPresetId,
  { id: string; label: string; description: string }
> = {
  vortex: {
    id: 'linear-flows',
    label: 'Linear Flows',
    description: 'Constant-coefficient circulation, saddles, and spirals.',
  },
  saddle: {
    id: 'linear-flows',
    label: 'Linear Flows',
    description: 'Constant-coefficient circulation, saddles, and spirals.',
  },
  'spiral-sink': {
    id: 'linear-flows',
    label: 'Linear Flows',
    description: 'Constant-coefficient circulation, saddles, and spirals.',
  },
  'cosine-wave': {
    id: 'nonlinear-projective',
    label: 'Nonlinear & Projective',
    description: 'Periodic forcing, quadratic folds, and rational homographies.',
  },
  'nonlinear-fold': {
    id: 'nonlinear-projective',
    label: 'Nonlinear & Projective',
    description: 'Periodic forcing, quadratic folds, and rational homographies.',
  },
  'projective-flow': {
    id: 'nonlinear-projective',
    label: 'Nonlinear & Projective',
    description: 'Periodic forcing, quadratic folds, and rational homographies.',
  },
};

export function getCatalogGroupsForObjectType(
  objectType: PresetObjectTypeId
): CatalogPresetGroup[] {
  if (objectType === 'graph-expressions') {
    return groupGraphPresetsByCategory(GRAPH_EXPRESSION_PRESETS, false).map(
      ({ category, presets }) => ({
        categoryId: category.id,
        categoryLabel: category.label,
        categoryDescription: category.description,
        items: presets.map((preset) => ({
          objectType: 'graph-expressions' as const,
          id: preset.id,
          name: preset.name,
          categoryId: category.id,
          categoryLabel: category.label,
          description: preset.description,
          searchText: `${preset.name} ${category.label} ${preset.description} ${preset.expressions.join(' ')}`.toLowerCase(),
          preset,
        })),
      })
    );
  }

  if (objectType === 'matrix-equations') {
    const groupsMap = new Map<
      string,
      { label: string; description: string; items: CatalogPresetItem[] }
    >();
    for (const preset of MATRIX_EQUATION_PRESETS) {
      const cat = MATRIX_CATEGORY_BY_ID[preset.id];
      const item: CatalogPresetItem = {
        objectType: 'matrix-equations',
        id: preset.id,
        name: preset.label,
        categoryId: cat.id,
        categoryLabel: cat.label,
        description: preset.description,
        searchText: `${preset.label} ${preset.shortLabel} ${cat.label} ${preset.description} ${preset.matrix.flat().join(' ')}`.toLowerCase(),
        preset,
      };
      const existing = groupsMap.get(cat.id);
      if (existing) {
        existing.items.push(item);
      } else {
        groupsMap.set(cat.id, {
          label: cat.label,
          description: cat.description,
          items: [item],
        });
      }
    }
    return Array.from(groupsMap.entries()).map(([categoryId, entry]) => ({
      categoryId,
      categoryLabel: entry.label,
      categoryDescription: entry.description,
      items: entry.items,
    }));
  }

  // Future object types ('particles', 'manifolds') start empty until registered.
  return [];
}

export function getPresetCountForObjectType(objectType: PresetObjectTypeId): number {
  return getCatalogGroupsForObjectType(objectType).reduce(
    (sum, group) => sum + group.items.length,
    0
  );
}
