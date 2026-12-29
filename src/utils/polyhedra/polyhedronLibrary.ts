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

function isVertexSetZSymmetric(vertices: number[][], circumradius: number): boolean {
  const tolSq = (Math.max(circumradius, 1e-4) * 5e-3) ** 2;
  for (let i = 0; i < vertices.length; i++) {
    const v = vertices[i];
    let found = false;
    for (let j = 0; j < vertices.length; j++) {
      const u = vertices[j];
      const dx = u[0] - v[0];
      const dy = u[1] - v[1];
      const dz = u[2] + v[2];
      if (dx * dx + dy * dy + dz * dz <= tolSq) {
        found = true;
        break;
      }
    }
    if (!found) return false;
  }
  return true;
}

function findExactMirrorNormal(vertices: number[][], circumradius: number): [number, number, number] | null {
  const tol = Math.max(circumradius, 1e-4) * 5e-3;
  const tolSq = tol * tol;
  const check = (nx: number, ny: number, nz: number): boolean => {
    for (let i = 0; i < vertices.length; i++) {
      const v = vertices[i];
      const dot = v[0] * nx + v[1] * ny + v[2] * nz;
      const rx = v[0] - 2 * dot * nx;
      const ry = v[1] - 2 * dot * ny;
      const rz = v[2] - 2 * dot * nz;
      let found = false;
      for (let j = 0; j < vertices.length; j++) {
        const u = vertices[j];
        const dx = u[0] - rx;
        const dy = u[1] - ry;
        const dz = u[2] - rz;
        if (dx * dx + dy * dy + dz * dz <= tolSq) {
          found = true;
          break;
        }
      }
      if (!found) return false;
    }
    return true;
  };

  const tried: [number, number, number][] = [];
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      const dx = vertices[i][0] - vertices[j][0];
      const dy = vertices[i][1] - vertices[j][1];
      const dz = vertices[i][2] - vertices[j][2];
      const len = Math.hypot(dx, dy, dz);
      if (len < tol) continue;
      const nx = dx / len;
      const ny = dy / len;
      const nz = dz / len;
      let dup = false;
      for (let k = 0; k < tried.length; k++) {
        const t = tried[k];
        if (Math.abs(t[0] * nx + t[1] * ny + t[2] * nz) > 0.9999) {
          dup = true;
          break;
        }
      }
      if (dup) continue;
      tried.push([nx, ny, nz]);
      if (check(nx, ny, nz)) return [nx, ny, nz];
    }
  }
  return null;
}

/**
 * Rotates vertices so that a mirror-xy polyhedron whose integer-grid rotation
 * tilted its mirror plane off z = 0 is aligned back onto the exact z = 0 plane.
 */
function alignMirrorVerticesToZ0(vertices: number[][], circumradius: number): number[][] {
  if (vertices.length === 0 || isVertexSetZSymmetric(vertices, circumradius)) {
    return vertices;
  }
  const n = findExactMirrorNormal(vertices, circumradius);
  if (!n) return vertices;
  let [nx, ny, nz] = n;
  if (nz < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  // Minimal Rodrigues rotation aligning (nx, ny, nz) -> (0, 0, 1)
  // axis = n x (0,0,1) = (ny, -nx, 0), sinA = hypot(nx, ny), cosA = nz
  const k2 = nx * nx + ny * ny;
  if (k2 < 1e-12) return vertices;
  const inv1pC = 1 / (1 + nz);
  // R = I + [v]_x + [v]_x^2 / (1 + cosA) where v = (ny, -nx, 0)
  const r00 = 1 - nx * nx * inv1pC;
  const r01 = -nx * ny * inv1pC;
  const r02 = -nx;
  const r10 = -nx * ny * inv1pC;
  const r11 = 1 - ny * ny * inv1pC;
  const r12 = -ny;
  const r20 = nx;
  const r21 = ny;
  const r22 = nz;
  return vertices.map((v) => [
    r00 * v[0] + r01 * v[1] + r02 * v[2],
    r10 * v[0] + r11 * v[1] + r12 * v[2],
    r20 * v[0] + r21 * v[1] + r22 * v[2],
  ]);
}

const MAX_SINGLE_CONVEX_PLANES = 128;
const MAX_COMPOUND_COMPONENTS = 32;
const MAX_COMPOUND_COMPONENT_PLANES = 64;
const MAX_COMPOUND_TOTAL_PLANES = 256;

interface ConvexDecomposition {
  planes: Float32Array | null;
  count: number;
  componentSizes: Uint16Array | null;
  originInside: boolean;
}

const EMPTY_CONVEX: ConvexDecomposition = {
  planes: null,
  count: 0,
  componentSizes: null,
  originInside: false,
};

function extractConvexDecomposition(
  vertices: number[][],
  faces: number[][],
  circumradius: number,
  closed: boolean
): ConvexDecomposition {
  if (!closed || faces.length < 4 || vertices.length < 4) {
    return EMPTY_CONVEX;
  }

  // Partition faces into edge-connected closed 2-manifold components so compounds
  // of convex solids (e.g. compound of 5 cubes, 4 dodecahedra, 10 tetrahedra)
  // decompose cleanly into exact half-space unions even when components share vertices.
  const edgeToFaces = new Map<string, number[]>();
  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi];
    const len = f.length;
    if (len < 3) continue;
    for (let k = 0; k < len; k++) {
      const a = f[k];
      const b = f[(k + 1) % len];
      if (a === b) continue;
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      let inc = edgeToFaces.get(key);
      if (!inc) {
        inc = [];
        edgeToFaces.set(key, inc);
      }
      inc.push(fi);
    }
  }

  const visited = new Uint8Array(faces.length);
  const components: number[][] = [];
  for (let fi = 0; fi < faces.length; fi++) {
    if (visited[fi] || faces[fi].length < 3) continue;
    const comp: number[] = [];
    const stack = [fi];
    visited[fi] = 1;
    while (stack.length > 0) {
      const cur = stack.pop()!;
      comp.push(cur);
      const f = faces[cur];
      const len = f.length;
      for (let k = 0; k < len; k++) {
        const a = f[k];
        const b = f[(k + 1) % len];
        if (a === b) continue;
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        const inc = edgeToFaces.get(key);
        // Multi-component decomposition requires each component to be a closed 2-manifold shell.
        if (!inc || inc.length !== 2) {
          if (components.length > 0 || faces.length > comp.length) {
            return EMPTY_CONVEX;
          }
          // Single component may still have degenerate duplicate edges; fall through safely.
          continue;
        }
        for (let m = 0; m < inc.length; m++) {
          const nb = inc[m];
          if (!visited[nb]) {
            visited[nb] = 1;
            stack.push(nb);
          }
        }
      }
    }
    components.push(comp);
    if (components.length > MAX_COMPOUND_COMPONENTS) {
      return EMPTY_CONVEX;
    }
  }

  if (components.length === 0) return EMPTY_CONVEX;
  const isSingle = components.length === 1;
  const maxPerComp = isSingle ? MAX_SINGLE_CONVEX_PLANES : MAX_COMPOUND_COMPONENT_PLANES;
  const maxTotal = isSingle ? MAX_SINGLE_CONVEX_PLANES : MAX_COMPOUND_TOTAL_PLANES;
  // 0.5% tolerance absorbs 3-decimal VRML vertex rounding in Hart's files while remaining
  // far below any genuine concave dihedral angle.
  const tol = Math.max(circumradius, 1e-4) * 5e-3;
  const allPlanes: [number, number, number, number][] = [];
  const compSizes: number[] = [];

  for (let ci = 0; ci < components.length; ci++) {
    const comp = components[ci];
    if (comp.length < 4) return EMPTY_CONVEX;

    const vSet = new Set<number>();
    for (let i = 0; i < comp.length; i++) {
      const f = faces[comp[i]];
      for (let k = 0; k < f.length; k++) vSet.add(f[k]);
    }
    const vList = Array.from(vSet);
    if (vList.length < 4) return EMPTY_CONVEX;

    const compPlanes: [number, number, number, number][] = [];
    for (let i = 0; i < comp.length; i++) {
      const f = faces[comp[i]];
      const len = f.length;
      if (len < 3) continue;
      // Newell's method averages all polygon edges for robustness against VRML vertex rounding.
      let nx = 0;
      let ny = 0;
      let nz = 0;
      for (let k = 0; k < len; k++) {
        const va = vertices[f[k]];
        const vb = vertices[f[(k + 1) % len]];
        nx += (va[1] - vb[1]) * (va[2] + vb[2]);
        ny += (va[2] - vb[2]) * (va[0] + vb[0]);
        nz += (va[0] - vb[0]) * (va[1] + vb[1]);
      }
      const nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-10) continue;
      nx /= nl;
      ny /= nl;
      nz /= nl;

      let d = 0;
      for (let k = 0; k < len; k++) {
        const v = vertices[f[k]];
        d += nx * v[0] + ny * v[1] + nz * v[2];
      }
      d /= len;

      let maxP = -Infinity;
      let minP = Infinity;
      for (let vi = 0; vi < vList.length; vi++) {
        const v = vertices[vList[vi]];
        const s = nx * v[0] + ny * v[1] + nz * v[2] - d;
        if (s > maxP) maxP = s;
        if (s < minP) minP = s;
      }
      if (maxP > tol && minP < -tol) {
        return EMPTY_CONVEX;
      }
      // Orient normal strictly outward so dot(n, v) - d <= 0 for all vertices of this component
      if (maxP > tol) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
        d = -d;
      }

      let dup = false;
      for (let k = 0; k < compPlanes.length; k++) {
        const p = compPlanes[k];
        if (p[0] * nx + p[1] * ny + p[2] * nz > 0.9995 && Math.abs(p[3] - d) < tol) {
          dup = true;
          break;
        }
      }
      if (!dup) {
        compPlanes.push([nx, ny, nz, d]);
        if (compPlanes.length > maxPerComp) {
          return EMPTY_CONVEX;
        }
      }
    }

    if (compPlanes.length < 4) return EMPTY_CONVEX;
    if (allPlanes.length + compPlanes.length > maxTotal) return EMPTY_CONVEX;
    for (let k = 0; k < compPlanes.length; k++) {
      allPlanes.push(compPlanes[k]);
    }
    compSizes.push(compPlanes.length);
  }

  const flat = new Float32Array(allPlanes.length * 4);
  let originInside = true;
  const originTol = Math.max(circumradius, 1e-4) * 1e-4;
  for (let i = 0; i < allPlanes.length; i++) {
    const p = allPlanes[i];
    flat[i * 4 + 0] = p[0];
    flat[i * 4 + 1] = p[1];
    flat[i * 4 + 2] = p[2];
    flat[i * 4 + 3] = p[3];
    if (p[3] <= originTol) originInside = false;
  }
  return {
    planes: flat,
    count: allPlanes.length,
    componentSizes: new Uint16Array(compSizes),
    originInside,
  };
}

// Cosine threshold (~3.1 deg) below which two adjacent faces are treated as coplanar.
const COPLANAR_EDGE_DOT = 0.9985;

function buildFaceEdgeSegments(vertices: number[][], faces: number[][]): Float32Array | null {
  const faceNormals: Array<[number, number, number] | null> = new Array(faces.length);
  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi];
    const len = f.length;
    if (len < 3) {
      faceNormals[fi] = null;
      continue;
    }
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let k = 0; k < len; k++) {
      const va = vertices[f[k]];
      const vb = vertices[f[(k + 1) % len]];
      if (!va || !vb) continue;
      nx += (va[1] - vb[1]) * (va[2] + vb[2]);
      ny += (va[2] - vb[2]) * (va[0] + vb[0]);
      nz += (va[0] - vb[0]) * (va[1] + vb[1]);
    }
    const nl = Math.hypot(nx, ny, nz);
    faceNormals[fi] = nl > 1e-10 ? [nx / nl, ny / nl, nz / nl] : null;
  }

  const edgeIncidence = new Map<string, { a: number; b: number; faces: number[] }>();
  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi];
    const len = f.length;
    if (len < 2) continue;
    for (let k = 0; k < len; k++) {
      const a = f[k];
      const b = f[(k + 1) % len];
      if (a === b) continue;
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      let rec = edgeIncidence.get(key);
      if (!rec) {
        rec = { a, b, faces: [] };
        edgeIncidence.set(key, rec);
      }
      rec.faces.push(fi);
    }
  }

  const coords: number[] = [];
  for (const rec of edgeIncidence.values()) {
    // Skip internal edges shared by two coplanar faces (e.g. pre-triangulated flat polygons).
    if (rec.faces.length === 2) {
      const n0 = faceNormals[rec.faces[0]];
      const n1 = faceNormals[rec.faces[1]];
      if (n0 && n1) {
        const dot = Math.abs(n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2]);
        if (dot > COPLANAR_EDGE_DOT) continue;
      }
    }
    const va = vertices[rec.a];
    const vb = vertices[rec.b];
    if (!va || !vb) continue;
    coords.push(va[0], va[1], va[2], vb[0], vb[1], vb[2]);
  }
  return coords.length > 0 ? new Float32Array(coords) : null;
}

function buildLoaded(meta: PolyhedronIndexModel, packed: PackedPolyhedronModel): LoadedPolyhedron {
  const circumradius = packed.circumradius || meta.circumradius || 1;
  const alignedVertices =
    packed.glueMode === 'mirror-xy'
      ? alignMirrorVerticesToZ0(packed.vertices, circumradius)
      : packed.vertices;
  const { positions, indices } = triangulateFaces(alignedVertices, packed.faces);
  const triangleCount = indices.length / 3;
  const bvh = buildPolyhedronBvh({ positions, indices, triangleCount });
  const convex =
    packed.sdfSign === 'winding'
      ? extractConvexDecomposition(alignedVertices, packed.faces, circumradius, packed.closed)
      : EMPTY_CONVEX;
  const faceEdges = buildFaceEdgeSegments(alignedVertices, packed.faces);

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
    convexPlanes: convex.planes,
    convexPlaneCount: convex.count,
    convexComponentSizes: convex.componentSizes,
    convexOriginInside: convex.originInside,
    faceEdges,
  };
  if (packed.glueMode === 'radial-star' && triangleCount > 0) {
    loaded.radialMap = buildRadialCubeMap(loaded, RADIAL_FACE_SIZE);
    loaded.radialFaceSize = RADIAL_FACE_SIZE;
  }
  return loaded;
}

export async function loadPolyhedronMesh(
  slug: string,
  options?: { silent?: boolean }
): Promise<LoadedPolyhedron | null> {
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
    if (!options?.silent) {
      notify();
    }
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
    const results = await Promise.all(
      unique.slice(i, i + batch).map((slug) => loadPolyhedronMesh(slug, { silent: true }))
    );
    if (results.some((r) => r !== null)) {
      notify();
    }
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
