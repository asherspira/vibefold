/**
 * Unified searchable & filterable index combining the 34 built-in procedural
 * SDF throat shapes and all 1,101 polyhedra from George W. Hart's Virtual
 * Polyhedra (georgehart.com/virtual-polyhedra).
 *
 * Only lightweight metadata is indexed upfront; individual polyhedron meshes
 * and rendered thumbnails are lazy-loaded on demand as cards enter view.
 */

import { WORMHOLE_SHAPES, type WormholeShapeId } from '../wormholeSdf.ts';
import type {
  PolyhedronGlueMode,
  PolyhedronGridKind,
  PolyhedronIndex,
  PolyhedronIndexModel,
  PolyhedronSdfSign,
  PolyhedronSeverity,
} from './polyhedronTypes.ts';

export type ShapeSourceFilter = 'all' | 'sdf' | 'polyhedron';
export type ShapeGlueFilter = 'all' | PolyhedronGlueMode;
export type ShapeGridFilter = 'all' | 'analytic' | PolyhedronGridKind;
export type ShapeQualityFilter =
  | 'all'
  | 'sdf-capable'
  | 'ok'
  | 'minor'
  | 'major'
  | 'closed'
  | 'shell'
  | 'single-component'
  | 'multi-component';
export type ShapeSortOrder =
  | 'default'
  | 'name-asc'
  | 'faces-asc'
  | 'faces-desc'
  | 'vertices-asc';

export interface ShapeCatalogFilters {
  query: string;
  source: ShapeSourceFilter;
  category: string;
  glueMode: ShapeGlueFilter;
  grid: ShapeGridFilter;
  quality: ShapeQualityFilter;
  sort: ShapeSortOrder;
}

export const DEFAULT_SHAPE_CATALOG_FILTERS: ShapeCatalogFilters = {
  query: '',
  source: 'all',
  category: 'all',
  glueMode: 'all',
  grid: 'all',
  quality: 'sdf-capable',
  sort: 'default',
};

export interface ShapeCatalogEntry {
  /** Unique numeric WormholeShapeId (0..33 for built-in SDFs, 64..1164 for Hart polyhedra). */
  shapeId: WormholeShapeId;
  source: 'sdf' | 'polyhedron';
  name: string;
  slug: string;
  category: string;
  description: string;
  glueMode: PolyhedronGlueMode;
  grid: 'analytic' | PolyhedronGridKind;
  sdfSign: 'analytic' | PolyhedronSdfSign;
  sdfCapable: boolean;
  unavailableReason: string | null;
  severity: PolyhedronSeverity;
  vertices: number | null;
  faces: number | null;
  components: number;
  closed: boolean;
  /** Pre-lowercased searchable string for fast substring matching. */
  searchHaystack: string;
  /** Original Hart model metadata when source === 'polyhedron'. */
  polyModel: PolyhedronIndexModel | null;
}

export interface CategoryOption {
  value: string;
  label: string;
  count: number;
  source: 'sdf' | 'polyhedron';
}

export function buildShapeCatalogEntries(
  polyIndex: PolyhedronIndex | null
): ShapeCatalogEntry[] {
  const entries: ShapeCatalogEntry[] = [];

  for (let i = 0; i < WORMHOLE_SHAPES.length; i++) {
    const s = WORMHOLE_SHAPES[i];
    const slug = `sdf:${s.id}`;
    entries.push({
      shapeId: s.id,
      source: 'sdf',
      name: s.label,
      slug,
      category: s.category,
      description: s.title,
      glueMode: 'mirror-xy',
      grid: 'analytic',
      sdfSign: 'analytic',
      sdfCapable: true,
      unavailableReason: null,
      severity: 'ok',
      vertices: null,
      faces: null,
      components: 1,
      closed: true,
      searchHaystack: `${s.label} ${s.category} ${s.title} analytic sdf`.toLowerCase(),
      polyModel: null,
    });
  }

  if (polyIndex) {
    for (let i = 0; i < polyIndex.models.length; i++) {
      const m = polyIndex.models[i];
      entries.push({
        shapeId: m.shapeId,
        source: 'polyhedron',
        name: m.name,
        slug: m.slug,
        category: m.category,
        description: m.quality.glue_note,
        glueMode: m.glueMode,
        grid: m.quality.grid,
        sdfSign: m.sdfSign,
        sdfCapable: m.sdfCapable,
        unavailableReason: m.unavailableReason,
        severity: m.quality.severity,
        vertices: m.vertices,
        faces: m.faces,
        components: m.quality.components,
        closed: m.closed,
        searchHaystack: `${m.name} ${m.slug} ${m.category} ${m.glueMode} ${m.quality.grid} ${m.quality.flags.join(' ')}`.toLowerCase(),
        polyModel: m,
      });
    }
  }

  return entries;
}

export function extractCategoryOptions(
  entries: readonly ShapeCatalogEntry[],
  sourceFilter: ShapeSourceFilter
): CategoryOption[] {
  const counts = new Map<string, { count: number; source: 'sdf' | 'polyhedron' }>();
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (sourceFilter !== 'all' && e.source !== sourceFilter) continue;
    const prev = counts.get(e.category);
    if (prev) {
      prev.count += 1;
    } else {
      counts.set(e.category, { count: 1, source: e.source });
    }
  }
  const list: CategoryOption[] = [];
  for (const [cat, meta] of counts.entries()) {
    list.push({
      value: cat,
      label: cat,
      count: meta.count,
      source: meta.source,
    });
  }
  list.sort((a, b) => {
    if (a.source !== b.source) return a.source === 'sdf' ? -1 : 1;
    return a.label.localeCompare(b.label);
  });
  return list;
}

export function filterShapeCatalog(
  entries: readonly ShapeCatalogEntry[],
  filters: ShapeCatalogFilters
): ShapeCatalogEntry[] {
  const rawQuery = filters.query.trim().toLowerCase();
  const terms = rawQuery.length > 0 ? rawQuery.split(/\s+/).filter(Boolean) : [];

  const matched: ShapeCatalogEntry[] = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (filters.source !== 'all' && e.source !== filters.source) continue;
    if (filters.category !== 'all' && e.category !== filters.category) continue;
    if (filters.glueMode !== 'all' && e.glueMode !== filters.glueMode) continue;
    if (filters.grid !== 'all' && e.grid !== filters.grid) continue;

    switch (filters.quality) {
      case 'sdf-capable':
        if (!e.sdfCapable) continue;
        break;
      case 'ok':
        if (e.severity !== 'ok' || !e.sdfCapable) continue;
        break;
      case 'minor':
        if (e.severity !== 'minor') continue;
        break;
      case 'major':
        if (e.severity !== 'major') continue;
        break;
      case 'closed':
        if (!e.closed || !e.sdfCapable) continue;
        break;
      case 'shell':
        if (e.sdfSign !== 'shell') continue;
        break;
      case 'single-component':
        if (e.components !== 1 || !e.sdfCapable) continue;
        break;
      case 'multi-component':
        if (e.components <= 1) continue;
        break;
      default:
        break;
    }

    if (terms.length > 0) {
      let allMatch = true;
      for (let t = 0; t < terms.length; t++) {
        if (!e.searchHaystack.includes(terms[t])) {
          allMatch = false;
          break;
        }
      }
      if (!allMatch) continue;
    }

    matched.push(e);
  }

  switch (filters.sort) {
    case 'name-asc':
      matched.sort((a, b) => a.name.localeCompare(b.name));
      break;
    case 'faces-asc':
      matched.sort((a, b) => (a.faces ?? -1) - (b.faces ?? -1) || a.name.localeCompare(b.name));
      break;
    case 'faces-desc':
      matched.sort((a, b) => (b.faces ?? -1) - (a.faces ?? -1) || a.name.localeCompare(b.name));
      break;
    case 'vertices-asc':
      matched.sort((a, b) => (a.vertices ?? -1) - (b.vertices ?? -1) || a.name.localeCompare(b.name));
      break;
    default:
      break;
  }

  return matched;
}

export function isDefaultShapeFilters(filters: ShapeCatalogFilters): boolean {
  return (
    filters.query.trim() === '' &&
    filters.source === DEFAULT_SHAPE_CATALOG_FILTERS.source &&
    filters.category === DEFAULT_SHAPE_CATALOG_FILTERS.category &&
    filters.glueMode === DEFAULT_SHAPE_CATALOG_FILTERS.glueMode &&
    filters.grid === DEFAULT_SHAPE_CATALOG_FILTERS.grid &&
    filters.quality === DEFAULT_SHAPE_CATALOG_FILTERS.quality &&
    filters.sort === DEFAULT_SHAPE_CATALOG_FILTERS.sort
  );
}
