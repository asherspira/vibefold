/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 *
 * Exact mesh SDF: unsigned distance to the triangulated surface, signed by the
 * generalized winding number. Open surfaces use a thin-shell SDF instead
 * (unsigned distance minus a small thickness) because inside/outside is
 * ill-defined when the mesh has boundary edges.
 */

import type { LoadedPolyhedron, PolyhedronBvhNode } from './polyhedronTypes.ts';

// Closed meshes wind to about ±1 inside. A hair under 0.5 still counts as
// inside so float error (seen in the browser as 0.49999999999999994) does not
// flip the sign. 0.25 also covers meshes whose orientation is only partial.
const WINDING_INSIDE = 0.25;

function closestPointOnTriangle(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const acx = cx - ax;
  const acy = cy - ay;
  const acz = cz - az;
  const apx = px - ax;
  const apy = py - ay;
  const apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) {
    return apx * apx + apy * apy + apz * apz;
  }
  const bpx = px - bx;
  const bpy = py - by;
  const bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) {
    return bpx * bpx + bpy * bpy + bpz * bpz;
  }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    const qx = ax + v * abx - px;
    const qy = ay + v * aby - py;
    const qz = az + v * abz - pz;
    return qx * qx + qy * qy + qz * qz;
  }
  const cpx = px - cx;
  const cpy = py - cy;
  const cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) {
    return cpx * cpx + cpy * cpy + cpz * cpz;
  }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    const qx = ax + w * acx - px;
    const qy = ay + w * acy - py;
    const qz = az + w * acz - pz;
    return qx * qx + qy * qy + qz * qz;
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    const qx = bx + w * (cx - bx) - px;
    const qy = by + w * (cy - by) - py;
    const qz = bz + w * (cz - bz) - pz;
    return qx * qx + qy * qy + qz * qz;
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  const qx = ax + abx * v + acx * w - px;
  const qy = ay + aby * v + acy * w - py;
  const qz = az + abz * v + acz * w - pz;
  return qx * qx + qy * qy + qz * qz;
}

function triangleWinding(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number
): number {
  const axx = ax - px;
  const ayy = ay - py;
  const azz = az - pz;
  const bxx = bx - px;
  const byy = by - py;
  const bzz = bz - pz;
  const cxx = cx - px;
  const cyy = cy - py;
  const czz = cz - pz;
  const al = Math.hypot(axx, ayy, azz);
  const bl = Math.hypot(bxx, byy, bzz);
  const cl = Math.hypot(cxx, cyy, czz);
  if (al < 1e-12 || bl < 1e-12 || cl < 1e-12) return 0;
  const nx = byy * czz - bzz * cyy;
  const ny = bzz * cxx - bxx * czz;
  const nz = bxx * cyy - byy * cxx;
  const num = axx * nx + ayy * ny + azz * nz;
  const den = al * bl * cl + (axx * bxx + ayy * byy + azz * bzz) * cl
    + (bxx * cxx + byy * cyy + bzz * czz) * al
    + (cxx * axx + cyy * ayy + czz * azz) * bl;
  return Math.atan2(num, den);
}

function aabbDistanceSq(node: PolyhedronBvhNode, px: number, py: number, pz: number): number {
  const dx = px < node.minX ? node.minX - px : px > node.maxX ? px - node.maxX : 0;
  const dy = py < node.minY ? node.minY - py : py > node.maxY ? py - node.maxY : 0;
  const dz = pz < node.minZ ? node.minZ - pz : pz > node.maxZ ? pz - node.maxZ : 0;
  return dx * dx + dy * dy + dz * dz;
}

function triangleVerts(
  mesh: LoadedPolyhedron,
  tri: number
): [number, number, number, number, number, number, number, number, number] {
  const i0 = mesh.indices[tri * 3] * 3;
  const i1 = mesh.indices[tri * 3 + 1] * 3;
  const i2 = mesh.indices[tri * 3 + 2] * 3;
  const p = mesh.positions;
  return [p[i0], p[i0 + 1], p[i0 + 2], p[i1], p[i1 + 1], p[i1 + 2], p[i2], p[i2 + 1], p[i2 + 2]];
}

export function unsignedDistanceToMesh(mesh: LoadedPolyhedron, px: number, py: number, pz: number): number {
  let best = Infinity;
  const nodes = mesh.bvhNodes;
  if (nodes.length === 0) {
    for (let t = 0; t < mesh.triangleCount; t++) {
      const v = triangleVerts(mesh, t);
      const d2 = closestPointOnTriangle(px, py, pz, v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8]);
      if (d2 < best) best = d2;
    }
    return Math.sqrt(best);
  }
  const stack = [0];
  while (stack.length > 0) {
    const ni = stack.pop()!;
    const node = nodes[ni];
    if (aabbDistanceSq(node, px, py, pz) >= best) continue;
    if (node.count > 0) {
      for (let i = 0; i < node.count; i++) {
        const t = mesh.bvhOrder[node.start + i];
        const v = triangleVerts(mesh, t);
        const d2 = closestPointOnTriangle(px, py, pz, v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8]);
        if (d2 < best) best = d2;
      }
    } else {
      if (node.left >= 0) stack.push(node.left);
      if (node.right >= 0) stack.push(node.right);
    }
  }
  return Math.sqrt(best);
}

export function generalizedWindingNumber(mesh: LoadedPolyhedron, px: number, py: number, pz: number): number {
  let sum = 0;
  for (let t = 0; t < mesh.triangleCount; t++) {
    const v = triangleVerts(mesh, t);
    sum += triangleWinding(px, py, pz, v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8]);
  }
  return sum / (2 * Math.PI * 2);
}

export function sdPolyhedronMesh(mesh: LoadedPolyhedron, px: number, py: number, pz: number): number {
  if (mesh.sdfSign === 'none' || mesh.triangleCount === 0) {
    return Math.hypot(px, py, pz) - Math.max(mesh.circumradius, 1e-4);
  }
  const unsigned = unsignedDistanceToMesh(mesh, px, py, pz);
  if (mesh.sdfSign === 'shell') {
    return unsigned - mesh.shellThickness;
  }
  const winding = generalizedWindingNumber(mesh, px, py, pz);
  return Math.abs(winding) >= WINDING_INSIDE ? -unsigned : unsigned;
}

function triangleAabb(mesh: LoadedPolyhedron, tri: number): PolyhedronBvhNode {
  const v = triangleVerts(mesh, tri);
  return {
    minX: Math.min(v[0], v[3], v[6]),
    minY: Math.min(v[1], v[4], v[7]),
    minZ: Math.min(v[2], v[5], v[8]),
    maxX: Math.max(v[0], v[3], v[6]),
    maxY: Math.max(v[1], v[4], v[7]),
    maxZ: Math.max(v[2], v[5], v[8]),
    left: -1,
    right: -1,
    start: 0,
    count: 0,
  };
}

export function buildPolyhedronBvh(mesh: {
  positions: Float32Array;
  indices: Uint32Array;
  triangleCount: number;
}): { nodes: PolyhedronBvhNode[]; order: Uint32Array } {
  const order = new Uint32Array(mesh.triangleCount);
  for (let i = 0; i < mesh.triangleCount; i++) order[i] = i;
  const nodes: PolyhedronBvhNode[] = [];
  const fake: LoadedPolyhedron = {
    meta: null as never,
    positions: mesh.positions,
    indices: mesh.indices,
    triangleCount: mesh.triangleCount,
    circumradius: 1,
    unitScale: 1,
    shellThickness: 0,
    sdfSign: 'winding',
    glueMode: 'mirror-xy',
    bvhNodes: [],
    bvhOrder: order,
    radialMap: null,
    radialFaceSize: 0,
    convexPlanes: null,
    convexPlaneCount: 0,
    convexComponentSizes: null,
    convexOriginInside: false,
    faceEdges: null,
  };

  const build = (start: number, count: number): number => {
    const nodeIndex = nodes.length;
    const bounds: PolyhedronBvhNode = {
      minX: Infinity, minY: Infinity, minZ: Infinity,
      maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity,
      left: -1, right: -1, start, count,
    };
    nodes.push(bounds);
    for (let i = 0; i < count; i++) {
      const box = triangleAabb(fake, order[start + i]);
      bounds.minX = Math.min(bounds.minX, box.minX);
      bounds.minY = Math.min(bounds.minY, box.minY);
      bounds.minZ = Math.min(bounds.minZ, box.minZ);
      bounds.maxX = Math.max(bounds.maxX, box.maxX);
      bounds.maxY = Math.max(bounds.maxY, box.maxY);
      bounds.maxZ = Math.max(bounds.maxZ, box.maxZ);
    }
    if (count <= 4) return nodeIndex;
    const ex = bounds.maxX - bounds.minX;
    const ey = bounds.maxY - bounds.minY;
    const ez = bounds.maxZ - bounds.minZ;
    const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
    const mid = start + (count >> 1);
    const slice = Array.from(order.subarray(start, start + count));
    slice.sort((ia, ib) => {
      const a = triangleAabb(fake, ia);
      const b = triangleAabb(fake, ib);
      const ca = axis === 0 ? a.minX + a.maxX : axis === 1 ? a.minY + a.maxY : a.minZ + a.maxZ;
      const cb = axis === 0 ? b.minX + b.maxX : axis === 1 ? b.minY + b.maxY : b.minZ + b.maxZ;
      return ca - cb;
    });
    order.set(slice, start);
    bounds.count = 0;
    bounds.left = build(start, mid - start);
    bounds.right = build(mid, start + count - mid);
    return nodeIndex;
  };

  if (mesh.triangleCount > 0) build(0, mesh.triangleCount);
  return { nodes, order };
}

function triangulateConcaveFace(
  vertices: number[][],
  face: number[],
  out: number[]
): void {
  const n = face.length;
  // Newell normal for the polygon plane
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < n; i++) {
    const a = vertices[face[i]];
    const b = vertices[face[(i + 1) % n]];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const nl = Math.hypot(nx, ny, nz);
  if (nl < 1e-12) {
    for (let k = 1; k < n - 1; k++) out.push(face[0], face[k], face[k + 1]);
    return;
  }
  nx /= nl;
  ny /= nl;
  nz /= nl;

  // Build right-handed orthonormal basis (u, v, n) so u x v = n
  let ux: number;
  let uy: number;
  let uz: number;
  if (Math.abs(nx) < 0.9) {
    // cross((1,0,0), n) = (0, -nz, ny)
    const l = Math.hypot(nz, ny) || 1;
    ux = 0;
    uy = -nz / l;
    uz = ny / l;
  } else {
    // cross((0,1,0), n) = (nz, 0, -nx)
    const l = Math.hypot(nz, nx) || 1;
    ux = nz / l;
    uy = 0;
    uz = -nx / l;
  }
  let vx = ny * uz - nz * uy;
  let vy = nz * ux - nx * uz;
  let vz = nx * uy - ny * ux;

  // Project vertices onto 2D plane
  const origin = vertices[face[0]];
  const px = new Float64Array(n);
  const py = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const v = vertices[face[i]];
    const dx = v[0] - origin[0];
    const dy = v[1] - origin[1];
    const dz = v[2] - origin[2];
    px[i] = dx * ux + dy * uy + dz * uz;
    py[i] = dx * vx + dy * vy + dz * vz;
  }

  // Ensure positive (CCW) signed 2D area
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area2 += px[i] * py[j] - px[j] * py[i];
  }
  if (area2 < 0) {
    vx = -vx;
    vy = -vy;
    vz = -vz;
    for (let i = 0; i < n; i++) py[i] = -py[i];
    area2 = -area2;
  }
  const eps = Math.max(area2 * 1e-9, 1e-12);

  // Convex fast path: if every turn is CCW, fan triangulation is exact and O(n)
  let isConvex = true;
  for (let i = 0; i < n; i++) {
    const a = i;
    const b = (i + 1) % n;
    const c = (i + 2) % n;
    const cross = (px[b] - px[a]) * (py[c] - py[a]) - (py[b] - py[a]) * (px[c] - px[a]);
    if (cross < -eps) {
      isConvex = false;
      break;
    }
  }
  if (isConvex) {
    for (let k = 1; k < n - 1; k++) out.push(face[0], face[k], face[k + 1]);
    return;
  }

  // Planar ear-clipping for simple concave polygons
  const ring: number[] = [];
  for (let i = 0; i < n; i++) ring.push(i);

  const cross2d = (a: number, b: number, c: number) =>
    (px[b] - px[a]) * (py[c] - py[a]) - (py[b] - py[a]) * (px[c] - px[a]);

  const pointInTri = (q: number, a: number, b: number, c: number) => {
    const d1 = cross2d(a, b, q);
    const d2 = cross2d(b, c, q);
    const d3 = cross2d(c, a, q);
    return d1 >= -eps && d2 >= -eps && d3 >= -eps;
  };

  let guard = n * n;
  while (ring.length > 3 && guard-- > 0) {
    let clipped = false;
    const m = ring.length;
    for (let i = 0; i < m; i++) {
      const prev = ring[(i + m - 1) % m];
      const curr = ring[i];
      const next = ring[(i + 1) % m];
      if (cross2d(prev, curr, next) <= eps) continue;

      let containsOther = false;
      for (let j = 0; j < m; j++) {
        const q = ring[j];
        if (q === prev || q === curr || q === next) continue;
        // Skip geometrically coincident vertices in pinched rings
        if (
          Math.hypot(px[q] - px[prev], py[q] - py[prev]) < 1e-9 ||
          Math.hypot(px[q] - px[curr], py[q] - py[curr]) < 1e-9 ||
          Math.hypot(px[q] - px[next], py[q] - py[next]) < 1e-9
        ) {
          continue;
        }
        if (pointInTri(q, prev, curr, next)) {
          containsOther = true;
          break;
        }
      }
      if (!containsOther) {
        out.push(face[prev], face[curr], face[next]);
        ring.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }

  if (ring.length === 3) {
    out.push(face[ring[0]], face[ring[1]], face[ring[2]]);
  } else if (ring.length > 3) {
    // Fallback for self-intersecting star faces where no simple ear exists
    for (let k = 1; k < ring.length - 1; k++) {
      out.push(face[ring[0]], face[ring[k]], face[ring[k + 1]]);
    }
  }
}

export function triangulateFaces(vertices: number[][], faces: number[][]): {
  positions: Float32Array;
  indices: Uint32Array;
} {
  const positions = new Float32Array(vertices.length * 3);
  for (let i = 0; i < vertices.length; i++) {
    positions[i * 3] = vertices[i][0];
    positions[i * 3 + 1] = vertices[i][1];
    positions[i * 3 + 2] = vertices[i][2];
  }
  const out: number[] = [];
  for (const face of faces) {
    if (face.length < 3) continue;
    if (face.length === 3) {
      out.push(face[0], face[1], face[2]);
    } else {
      triangulateConcaveFace(vertices, face, out);
    }
  }
  return { positions, indices: new Uint32Array(out) };
}
