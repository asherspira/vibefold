/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 */

import { WORMHOLE_SHAPES } from '../../utils/wormholeSdf.ts';
import { glueModeAnnotation } from '../../utils/polyhedra/polyhedronGlue.ts';
import { matchesQualityFilters } from '../../utils/polyhedra/polyhedronQuality.ts';
import type { PolyhedronIndex, PolyhedronIndexModel } from '../../utils/polyhedra/polyhedronTypes.ts';

export type SolverPresetId =
  | 'core-only'
  | 'core-exact'
  | 'everything-clean'
  | 'everything-approx';

export interface SolverGroupSelection {
  core: boolean;
  mirrorCategories: Record<string, boolean>;
  radial: boolean;
  approximate: boolean;
  integerGridOnly: boolean;
  hideMajor: boolean;
}

export const DEFAULT_SOLVER_GROUPS: SolverGroupSelection = {
  core: true,
  mirrorCategories: {},
  radial: false,
  approximate: false,
  integerGridOnly: false,
  hideMajor: false,
};

export const SOLVER_PRESETS: ReadonlyArray<{ id: SolverPresetId; label: string }> = [
  { id: 'core-only', label: 'Core only' },
  { id: 'core-exact', label: 'Core + exact polyhedra' },
  { id: 'everything-clean', label: 'Everything clean' },
  { id: 'everything-approx', label: 'Everything incl. approximate' },
];

export function mirrorCategoriesFromIndex(index: PolyhedronIndex | null): string[] {
  if (!index) return [];
  const cats = new Set<string>();
  for (const model of index.models) {
    if (model.glueMode === 'mirror-xy') cats.add(model.category);
  }
  return [...cats].sort((a, b) => a.localeCompare(b));
}

export function applySolverPreset(
  preset: SolverPresetId,
  index: PolyhedronIndex | null
): SolverGroupSelection {
  const cats = mirrorCategoriesFromIndex(index);
  const mirrorCategories: Record<string, boolean> = {};
  const tickExact = preset === 'core-exact' || preset === 'everything-clean' || preset === 'everything-approx';
  for (const cat of cats) mirrorCategories[cat] = tickExact;
  return {
    core: true,
    mirrorCategories,
    radial: preset === 'everything-clean' || preset === 'everything-approx',
    approximate: preset === 'everything-approx',
    integerGridOnly: false,
    hideMajor: preset === 'everything-clean',
  };
}

function includeModel(model: PolyhedronIndexModel, groups: SolverGroupSelection): boolean {
  if (!model.sdfCapable) return false;
  if (!matchesQualityFilters(model.quality, groups)) return false;
  if (model.glueMode === 'mirror-xy') return Boolean(groups.mirrorCategories[model.category]);
  if (model.glueMode === 'radial-star') return groups.radial;
  return groups.approximate;
}

export function candidateSdfIdsFromGroups(
  groups: SolverGroupSelection,
  index: PolyhedronIndex | null
): string[] {
  const ids: string[] = [];
  if (groups.core) {
    for (const shape of WORMHOLE_SHAPES) ids.push(String(shape.id));
  }
  if (index) {
    for (const model of index.models) {
      if (includeModel(model, groups)) ids.push(String(model.shapeId));
    }
  }
  return ids;
}

export function polyhedraTicked(groups: SolverGroupSelection): boolean {
  if (groups.radial || groups.approximate) return true;
  return Object.values(groups.mirrorCategories).some(Boolean);
}

export function annotationForGlue(mode: 'core' | PolyhedronIndexModel['glueMode']): string {
  return glueModeAnnotation(mode);
}
