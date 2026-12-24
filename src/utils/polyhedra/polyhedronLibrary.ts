/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 *
 * Lazy loader: the catalog and meshes are fetched only when a polyhedron is
 * needed (solver groups ticked, or a saved scene uses a poly:<slug> shape).
 */

import {
  POLYHEDRON_COUNT,
  POLYHEDRON_SHAPE_BASE,
  POLYHEDRON_SLUGS,
} from './polyhedronSlugIndex.ts';
import { buildRadialCubeMap } from './polyhedronGlue.ts';
import { buildPolyhedronBvh, triangulateFaces } from './polyhedronSdf.ts';
import {
  POLYHEDRON_ASSET_ROOT,
  RADIAL_FACE_SIZE,
  type LoadedPolyhedron,
  type PackedPolyhedronModel,
  type PolyhedronIndex,
  type PolyhedronIndexModel,
} from './polyhedronTypes.ts';

export {
  POLYHEDRON_COUNT,
  POLYHEDRON_SHAPE_BASE,
  POLYHEDRON_SLUGS,
};

const slugToIndex = new Map<string, number>();
for (let i = 0; i < POLYHEDRON_SLUGS.length; i++) {
  slugToIndex.set(POLYHEDRON_SLUGS[i], i);
}

let indexCache: PolyhedronIndex | null = null;
let indexPromise: Promise<PolyhedronIndex> | null = null;
const meshCache = new Map<string, LoadedPolyhedron>();
const meshPromises = new Map<string, Promise<LoadedPolyhedron | null>>();
const listeners = new Set<() => void>();
let loadGeneration = 0;

export function isPolyhedronShape(shape: number): boolean {
  return Number.isInteger(shape) && shape >= POLYHEDRON_SHAPE_BASE && shape < POLYHEDRON_SHAPE_BASE + POLYHEDRON_COUNT;
}

export function polyhedronIndexFromShape(shape: number): number {
  return shape - POLYHEDRON_SHAPE_BASE;
}

export function polyhedronShapeId(index: number): number {
  return POLYHEDRON_SHAPE_BASE + index;
}

export function polyhedronSlugFromShape(shape: number): string | null {
  if (!isPolyhedronShape(shape)) return null;
  return POLYHEDRON_SLUGS[polyhedronIndexFromShape(shape)] ?? null;
}

export function polyhedronShapeFromSlug(slug: string): number | null {
  const idx = slugToIndex.get(slug);
  return idx === undefined ? null : polyhedronShapeId(idx);
}

export function polyhedronShapeName(shape: number): string | null {
  const slug = polyhedronSlugFromShape(shape);
  return slug ? `poly:${slug}` : null;
}

export function parsePolyhedronShapeName(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed.toLowerCase().startsWith('poly:')) {
    return polyhedronShapeFromSlug(trimmed.slice(5));
  }
  return polyhedronShapeFromSlug(trimmed);
}

export function subscribePolyhedronLibrary(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(): void {
  loadGeneration += 1;
  for (const listener of listeners) listener();
}

export function polyhedronLoadGeneration(): number {
  return loadGeneration;
}

async function readJson(url: string): Promise<unknown> {
  if (typeof fetch === 'function') {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch {
      // Fall through to filesystem for Node tests.
    }
  }
  if (typeof window !== 'undefined') {
    throw new Error(`Failed to load ${url}`);
  }
  const fs = await import('node:fs');
  const path = await import('node:path');
  const decoded = decodeURIComponent(url);
  const diskPath = decoded.startsWith('/assets/')
    ? path.resolve(process.cwd(), 'public', decoded.slice(1))
    : path.resolve(process.cwd(), decoded);
  return JSON.parse(fs.readFileSync(diskPath, 'utf8'));
}

export function getCachedPolyhedronIndex(): PolyhedronIndex | null {
  return indexCache;
}

export async function loadPolyhedronIndex(): Promise<PolyhedronIndex> {
  if (indexCache) return indexCache;
  if (!indexPromise) {
    indexPromise = readJson(`${POLYHEDRON_ASSET_ROOT}/index.json`).then((raw) => {
      indexCache = raw as PolyhedronIndex;
      notify();
      return indexCache;
    });
  }
  return indexPromise;
}

export function getPolyhedronMeta(shape: number): PolyhedronIndexModel | null {
  if (!indexCache || !isPolyhedronShape(shape)) return null;
  const slug = polyhedronSlugFromShape(shape);
  return indexCache.models.find((m) => m.slug === slug) ?? indexCache.models[polyhedronIndexFromShape(shape)] ?? null;
}

export function getLoadedPolyhedron(shape: number): LoadedPolyhedron | null {
  const slug = polyhedronSlugFromShape(shape);
  return slug ? meshCache.get(slug) ?? null : null;
}

export function getLoadedPolyhedronBySlug(slug: string): LoadedPolyhedron | null {
  return meshCache.get(slug) ?? null;
}

function shellThicknessFor(circumradius: number): number {
  return Math.max(circumradius * 0.035, 0.02);
}

function buildLoaded(meta: PolyhedronIndexModel, packed: PackedPolyhedronModel): LoadedPolyhedron {
  const { positions, indices } = triangulateFaces(packed.vertices, packed.faces);
  const triangleCount = indices.length / 3;
  const circumradius = packed.circumradius || meta.circumradius || 1;
  const bvh = buildPolyhedronBvh({ positions, indices, triangleCount });
  const loaded: LoadedPolyhedron = {
    meta,
    positions,
    indices,
    triangleCount,
    circumradius,
    unitScale: circumradius > 1e-8 ? 1 / circumradius : 1,
    shellThickness: shellThicknessFor(circumradius),
    sdfSign: packed.sdfSign,
    glueMode: packed.glueMode,
    bvhNodes: bvh.nodes,
    bvhOrder: bvh.order,
    radialMap: null,
    radialFaceSize: 0,
  };
  if (packed.glueMode === 'radial-star' && triangleCount > 0) {
    loaded.radialMap = buildRadialCubeMap(loaded, RADIAL_FACE_SIZE);
    loaded.radialFaceSize = RADIAL_FACE_SIZE;
  }
  return loaded;
}

export async function loadPolyhedronMesh(slug: string): Promise<LoadedPolyhedron | null> {
  const cached = meshCache.get(slug);
  if (cached) return cached;
  const pending = meshPromises.get(slug);
  if (pending) return pending;
  const task = (async () => {
    const index = await loadPolyhedronIndex();
    const meta = index.models.find((m) => m.slug === slug);
    if (!meta) return null;
    if (!meta.sdfCapable) return null;
    const packed = (await readJson(
      `${POLYHEDRON_ASSET_ROOT}/models/${encodeURIComponent(slug)}.json`
    )) as PackedPolyhedronModel;
    const loaded = buildLoaded(meta, packed);
    meshCache.set(slug, loaded);
    notify();
    return loaded;
  })();
  meshPromises.set(slug, task);
  try {
    return await task;
  } finally {
    meshPromises.delete(slug);
  }
}

export async function loadPolyhedronShape(shape: number): Promise<LoadedPolyhedron | null> {
  const slug = polyhedronSlugFromShape(shape);
  if (!slug) return null;
  return loadPolyhedronMesh(slug);
}

export async function loadPolyhedronMeshes(slugs: readonly string[]): Promise<void> {
  await loadPolyhedronIndex();
  const unique = [...new Set(slugs)];
  const batch = 12;
  for (let i = 0; i < unique.length; i += batch) {
    await Promise.all(unique.slice(i, i + batch).map((slug) => loadPolyhedronMesh(slug)));
  }
}

export async function ensurePolyhedraForShapes(shapes: readonly number[]): Promise<void> {
  const slugs: string[] = [];
  for (const shape of shapes) {
    const slug = polyhedronSlugFromShape(shape);
    if (slug) slugs.push(slug);
  }
  if (slugs.length === 0) return;
  await loadPolyhedronMeshes(slugs);
}

/** Test helper: inject a packed model without fetching. */
export function installPolyhedronForTest(meta: PolyhedronIndexModel, packed: PackedPolyhedronModel): LoadedPolyhedron {
  const loaded = buildLoaded(meta, packed);
  meshCache.set(meta.slug, loaded);
  notify();
  return loaded;
}

export function resetPolyhedronLibraryForTest(): void {
  indexCache = null;
  indexPromise = null;
  meshCache.clear();
  meshPromises.clear();
}
