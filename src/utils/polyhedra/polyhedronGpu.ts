/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 *
 * Packs the currently active polyhedron meshes into an RGBA32F table for the
 * wormhole fragment shader:
 * - Closed convex polyhedra (<= 128 faces, including all 92 Johnson solids)
 *   pack solely as contiguous outward half-space planes vec4(nx, ny, nz, d)
 *   with sdfSignCode = 3, avoiding triangles, BVH stacks, and cube maps.
 * - Non-convex / open / high-face polyhedra pack triangles in BVH leaf order
 *   alongside BVH AABBs + Barnes-Hut monopole winding moments and radial maps.
 */

import { getLoadedPolyhedron, isPolyhedronShape } from './polyhedronLibrary.ts';
import type { LoadedPolyhedron } from './polyhedronTypes.ts';

export const POLY_TEX_WIDTH = 1024;
export const POLY_BVH_TEXELS_PER_NODE = 4;
export const POLY_SDF_CONVEX = 3;
export const POLY_SDF_CONVEX_UNION = 4;

export interface PackedPolyGpu {
  data: Float32Array;
  width: number;
  height: number;
  activeCount: number;
}

function sdfSignCode(sign: string): number {
  if (sign === 'shell') return 1;
  if (sign === 'none') return 2;
  return 0;
}

function glueCode(mode: string): number {
  if (mode === 'radial-star') return 1;
  if (mode === 'approximate') return 2;
  return 0;
}

/**
 * Returns true when every loaded polyhedron in `shapeIds` can use the
 * zero-stack convex half-space shader (all 92 Johnson solids, Platonic,
 * Archimedean, Catalan, prisms, antiprisms, and compounds of convex solids
 * such as compounds of 5/10/15/20 cubes, tetrahedra, octahedra, and dodecahedra).
 * Unloaded polyhedra fall back to a sphere until fetched, so they do not force
 * compilation of the heavier BVH mesh shader unless they turn out non-convex.
 */
export function allActivePolyhedraUseConvexFastPath(shapeIds: readonly number[]): boolean {
  for (let i = 0; i < shapeIds.length; i++) {
    const id = shapeIds[i];
    if (!isPolyhedronShape(id)) continue;
    const mesh = getLoadedPolyhedron(id);
    if (mesh && !(mesh.convexPlanes && mesh.convexPlaneCount > 0)) {
      return false;
    }
  }
  return true;
}

interface BvhMonopole {
  area: number;
  wx: number;
  wy: number;
  wz: number;
  hx: number;
  hy: number;
  hz: number;
}

/**
 * Packs BVH nodes as 4 RGBA32F texels per node:
 *   n0 = (minX, minY, minZ, leaf ? -1 - start : left)
 *   n1 = (maxX, maxY, maxZ, leaf ? count      : right)
 *   n2 = (cx,   cy,   cz,   nodeRadius)
 *   n3 = (hx,   hy,   hz,   0)
 */
function packMeshBvhNodes(mesh: LoadedPolyhedron): number[] {
  const nodes = mesh.bvhNodes;
  const nodeCount = nodes.length;
  if (nodeCount === 0) return [];

  const out = new Array<number>(nodeCount * POLY_BVH_TEXELS_PER_NODE * 4);
  const pos = mesh.positions;
  const idx = mesh.indices;
  const order = mesh.bvhOrder;

  const computeNode = (ni: number): BvhMonopole => {
    const n = nodes[ni];
    let area = 0;
    let wx = 0;
    let wy = 0;
    let wz = 0;
    let hx = 0;
    let hy = 0;
    let hz = 0;

    if (n.count > 0) {
      for (let i = 0; i < n.count; i++) {
        const t = order[n.start + i];
        const i0 = idx[t * 3] * 3;
        const i1 = idx[t * 3 + 1] * 3;
        const i2 = idx[t * 3 + 2] * 3;
        const ax = pos[i0];
        const ay = pos[i0 + 1];
        const az = pos[i0 + 2];
        const bx = pos[i1];
        const by = pos[i1 + 1];
        const bz = pos[i1 + 2];
        const cx0 = pos[i2];
        const cy0 = pos[i2 + 1];
        const cz0 = pos[i2 + 2];
        const abx = bx - ax;
        const aby = by - ay;
        const abz = bz - az;
        const acx = cx0 - ax;
        const acy = cy0 - ay;
        const acz = cz0 - az;
        const crx = aby * acz - abz * acy;
        const cry = abz * acx - abx * acz;
        const crz = abx * acy - aby * acx;
        const a = 0.5 * Math.hypot(crx, cry, crz);
        area += a;
        wx += (a * (ax + bx + cx0)) / 3;
        wy += (a * (ay + by + cy0)) / 3;
        wz += (a * (az + bz + cz0)) / 3;
        hx += 0.25 * crx;
        hy += 0.25 * cry;
        hz += 0.25 * crz;
      }
    } else {
      if (n.left >= 0) {
        const L = computeNode(n.left);
        area += L.area;
        wx += L.wx;
        wy += L.wy;
        wz += L.wz;
        hx += L.hx;
        hy += L.hy;
        hz += L.hz;
      }
      if (n.right >= 0) {
        const R = computeNode(n.right);
        area += R.area;
        wx += R.wx;
        wy += R.wy;
        wz += R.wz;
        hx += R.hx;
        hy += R.hy;
        hz += R.hz;
      }
    }

    const ncx = area > 1e-12 ? wx / area : 0.5 * (n.minX + n.maxX);
    const ncy = area > 1e-12 ? wy / area : 0.5 * (n.minY + n.maxY);
    const ncz = area > 1e-12 ? wz / area : 0.5 * (n.minZ + n.maxZ);
    const rx = Math.max(Math.abs(n.minX - ncx), Math.abs(n.maxX - ncx));
    const ry = Math.max(Math.abs(n.minY - ncy), Math.abs(n.maxY - ncy));
    const rz = Math.max(Math.abs(n.minZ - ncz), Math.abs(n.maxZ - ncz));
    const nodeRadius = Math.hypot(rx, ry, rz);

    const base = ni * POLY_BVH_TEXELS_PER_NODE * 4;
    const isLeaf = n.count > 0;
    out[base + 0] = n.minX;
    out[base + 1] = n.minY;
    out[base + 2] = n.minZ;
    out[base + 3] = isLeaf ? -1 - n.start : n.left;

    out[base + 4] = n.maxX;
    out[base + 5] = n.maxY;
    out[base + 6] = n.maxZ;
    out[base + 7] = isLeaf ? n.count : n.right;

    out[base + 8] = ncx;
    out[base + 9] = ncy;
    out[base + 10] = ncz;
    out[base + 11] = nodeRadius;

    out[base + 12] = hx;
    out[base + 13] = hy;
    out[base + 14] = hz;
    out[base + 15] = 0;

    return { area, wx, wy, wz, hx, hy, hz };
  };

  computeNode(0);
  return out;
}

export function packActivePolyhedra(shapeIds: readonly number[]): PackedPolyGpu {
  const polys = shapeIds.filter((id) => isPolyhedronShape(id));
  const HEADER_TEXELS_PER_POLY = 3;
  const headerTexels = Math.max(1, polys.length * HEADER_TEXELS_PER_POLY);
  let cursor = headerTexels;
  const chunks: Array<{ header: number[]; payload: number[] }> = [];

  for (const shape of polys) {
    const mesh = getLoadedPolyhedron(shape);
    const payload: number[] = [];

    if (mesh && mesh.convexPlanes && mesh.convexPlaneCount > 0) {
      const planeOffset = cursor;
      for (let i = 0; i < mesh.convexPlanes.length; i++) {
        payload.push(mesh.convexPlanes[i]);
      }
      cursor += mesh.convexPlaneCount;

      const compSizes = mesh.convexComponentSizes;
      const isUnion = compSizes !== null && compSizes.length > 1;
      let compOffset = 0;
      let compCount = 0;
      if (isUnion) {
        compOffset = cursor;
        compCount = compSizes.length;
        let pCur = planeOffset;
        for (let c = 0; c < compSizes.length; c++) {
          const cnt = compSizes[c];
          payload.push(pCur, cnt, 0, 0);
          pCur += cnt;
        }
        cursor += compCount;
      }

      const radialOffset = cursor;
      let radialSize = 0;
      if (mesh.glueMode === 'radial-star' && !mesh.convexOriginInside && mesh.radialMap && mesh.radialFaceSize > 0) {
        radialSize = mesh.radialFaceSize;
        for (let i = 0; i < mesh.radialMap.length; i++) {
          payload.push(mesh.radialMap[i], 0, 0, 0);
        }
        cursor += mesh.radialMap.length;
      }

      chunks.push({
        header: [
          shape,
          planeOffset,
          mesh.convexPlaneCount,
          isUnion ? POLY_SDF_CONVEX_UNION : POLY_SDF_CONVEX,
          mesh.circumradius,
          mesh.shellThickness,
          glueCode(mesh.glueMode),
          radialSize,
          radialOffset,
          compOffset,
          compCount,
          mesh.convexOriginInside ? 1 : 0,
        ],
        payload,
      });
      continue;
    }

    const triOffset = cursor;
    if (mesh) {
      const hasOrder = mesh.bvhOrder.length === mesh.triangleCount;
      for (let i = 0; i < mesh.triangleCount; i++) {
        const t = hasOrder ? mesh.bvhOrder[i] : i;
        for (let k = 0; k < 3; k++) {
          const vi = mesh.indices[t * 3 + k] * 3;
          payload.push(mesh.positions[vi], mesh.positions[vi + 1], mesh.positions[vi + 2], 0);
        }
      }
    }
    cursor += payload.length / 4;

    const bvhOffset = cursor;
    let bvhNodeCount = 0;
    if (mesh && mesh.bvhNodes.length > 0) {
      const packedBvh = packMeshBvhNodes(mesh);
      bvhNodeCount = mesh.bvhNodes.length;
      for (let i = 0; i < packedBvh.length; i++) {
        payload.push(packedBvh[i]);
      }
      cursor += bvhNodeCount * POLY_BVH_TEXELS_PER_NODE;
    }

    const radialOffset = cursor;
    let radialSize = 0;
    if (mesh?.radialMap && mesh.radialFaceSize > 0) {
      radialSize = mesh.radialFaceSize;
      for (let i = 0; i < mesh.radialMap.length; i++) {
        payload.push(mesh.radialMap[i], 0, 0, 0);
      }
      cursor += mesh.radialMap.length;
    }

    chunks.push({
      header: [
        shape,
        triOffset,
        mesh?.triangleCount ?? 0,
        sdfSignCode(mesh?.sdfSign ?? 'none'),
        mesh?.circumradius ?? 1,
        mesh?.shellThickness ?? 0.02,
        glueCode(mesh?.glueMode ?? 'approximate'),
        radialSize,
        radialOffset,
        bvhOffset,
        bvhNodeCount,
        0,
      ],
      payload,
    });
  }

  const totalTexels = Math.max(1, cursor);
  const height = Math.ceil(totalTexels / POLY_TEX_WIDTH);
  const data = new Float32Array(POLY_TEX_WIDTH * height * 4);
  chunks.forEach((chunk, i) => {
    const base = i * HEADER_TEXELS_PER_POLY * 4;
    data.set(chunk.header, base);
    data.set(chunk.payload, chunk.header[1] * 4);
  });
  return { data, width: POLY_TEX_WIDTH, height, activeCount: polys.length };
}
