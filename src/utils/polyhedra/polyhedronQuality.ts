/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 */

import type { PolyhedronIndexModel, PolyhedronQuality } from './polyhedronTypes.ts';
import { glueModeAnnotation } from './polyhedronGlue.ts';

export const DEFAULT_FLAG_LEGEND: Record<string, string> = {
  'no-faces': 'edges/points only (wireframe); no surface for an SDF',
  'open-surface': 'has boundary edges (holes); inside/outside is ill-defined',
  'non-manifold-edges': 'edges shared by 3+ faces (self-touching or overlapping parts)',
  'isolated-vertices': 'vertices not used by any face',
  'multiple-components': 'several separate pieces (e.g. compounds)',
  'integer-search-timeout': 'integer-grid search gave up; may still have an integer embedding',
  'approximate-glue': 'wormhole gluing will be imperfect',
};

export function qualityFlagWords(
  flags: readonly string[],
  legend: Record<string, string> = DEFAULT_FLAG_LEGEND
): string[] {
  return flags.map((flag) => legend[flag] ?? flag);
}

export function qualityTooltip(
  model: Pick<PolyhedronIndexModel, 'quality' | 'glueMode' | 'sdfSign' | 'sdfCapable' | 'unavailableReason'>,
  legend: Record<string, string> = DEFAULT_FLAG_LEGEND
): string {
  const q = model.quality;
  const lines = [
    q.grid === 'integer' ? 'Integer grid' : 'Scaled (shortest edge = 1)',
    glueModeAnnotation(model.glueMode),
    q.glue_note,
    q.grid_note,
  ];
  if (!model.sdfCapable) {
    lines.push(model.unavailableReason || 'Not available as an SDF throat.');
  } else if (model.sdfSign === 'shell') {
    lines.push('Open surface: rendered as a thin solid shell.');
  } else if (q.non_manifold_edges > 0) {
    lines.push('Non-manifold edges: signed with the generalized winding number.');
  }
  const words = qualityFlagWords(q.flags, legend);
  if (words.length > 0) lines.push(...words);
  return lines.filter(Boolean).join('\n');
}

export function matchesQualityFilters(
  quality: PolyhedronQuality,
  filters: { integerGridOnly: boolean; hideMajor: boolean }
): boolean {
  if (filters.integerGridOnly && quality.grid !== 'integer') return false;
  if (filters.hideMajor && quality.severity === 'major') return false;
  return true;
}
