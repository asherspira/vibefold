/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 *
 * Glue modes:
 * - mirror-xy: exit point (x, y, -z)
 * - radial-star: p = s r(d) d maps to s r(d') d' with d' = R_z d
 * - approximate: falls back to the XY flip and may show seams
 */

import type { LoadedPolyhedron, PolyhedronGlueMode } from './polyhedronTypes.ts';
import { RADIAL_FACE_SIZE } from './polyhedronTypes.ts';

let radialPassThrough = false;

export function setRadialGluePassThrough(enabled: boolean): void {
  radialPassThrough = enabled;
}

export function getRadialGluePassThrough(): boolean {
  return radialPassThrough;
}

export function glueModeAnnotation(mode: PolyhedronGlueMode | 'core'): string {
  if (mode === 'radial-star') return 'Radial (star-shaped)';
  if (mode === 'approximate') return 'Approximate';
  return 'Exact mirror';
}

function cubeFaceUv(dx: number, dy: number, dz: number): { face: number; u: number; v: number } {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const az = Math.abs(dz);
  if (ax >= ay && ax >= az) {
    const ma = ax || 1;
    return dx >= 0
      ? { face: 0, u: (-dz / ma + 1) * 0.5, v: (-dy / ma + 1) * 0.5 }
      : { face: 1, u: (dz / ma + 1) * 0.5, v: (-dy / ma + 1) * 0.5 };
  }
  if (ay >= ax && ay >= az) {
    const ma = ay || 1;
    return dy >= 0
      ? { face: 2, u: (dx / ma + 1) * 0.5, v: (dz / ma + 1) * 0.5 }
      : { face: 3, u: (dx / ma + 1) * 0.5, v: (-dz / ma + 1) * 0.5 };
  }
  const ma = az || 1;
  return dz >= 0
    ? { face: 4, u: (dx / ma + 1) * 0.5, v: (-dy / ma + 1) * 0.5 }
    : { face: 5, u: (-dx / ma + 1) * 0.5, v: (-dy / ma + 1) * 0.5 };
}

export function cubeFaceDirection(face: number, u: number, v: number): [number, number, number] {
  const uc = u * 2 - 1;
  const vc = v * 2 - 1;
  let x = 0;
  let y = 0;
  let z = 0;
  if (face === 0) { x = 1; y = -vc; z = -uc; }
  else if (face === 1) { x = -1; y = -vc; z = uc; }
  else if (face === 2) { x = uc; y = 1; z = vc; }
  else if (face === 3) { x = uc; y = -1; z = -vc; }
  else if (face === 4) { x = uc; y = -vc; z = 1; }
  else { x = -uc; y = -vc; z = -1; }
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function rayTriangle(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number
): number {
  const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
  const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det;
  const tx = ox - ax, ty = oy - ay, tz = oz - az;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t > 1e-8 ? t : -1;
}

export function radialDistanceAlong(mesh: LoadedPolyhedron, dx: number, dy: number, dz: number): number {
  let best = -1;
  const p = mesh.positions;
  for (let t = 0; t < mesh.triangleCount; t++) {
    const i0 = mesh.indices[t * 3] * 3;
    const i1 = mesh.indices[t * 3 + 1] * 3;
    const i2 = mesh.indices[t * 3 + 2] * 3;
    const hit = rayTriangle(
      0, 0, 0, dx, dy, dz,
      p[i0], p[i0 + 1], p[i0 + 2],
      p[i1], p[i1 + 1], p[i1 + 2],
      p[i2], p[i2 + 1], p[i2 + 2]
    );
    if (hit > best) best = hit;
  }
  return best > 0 ? best : mesh.circumradius;
}

export function buildRadialCubeMap(mesh: LoadedPolyhedron, faceSize = RADIAL_FACE_SIZE): Float32Array {
  const map = new Float32Array(6 * faceSize * faceSize);
  for (let face = 0; face < 6; face++) {
    for (let y = 0; y < faceSize; y++) {
      for (let x = 0; x < faceSize; x++) {
        const u = (x + 0.5) / faceSize;
        const v = (y + 0.5) / faceSize;
        const d = cubeFaceDirection(face, u, v);
        map[(face * faceSize + y) * faceSize + x] = radialDistanceAlong(mesh, d[0], d[1], d[2]);
      }
    }
  }
  return map;
}

export function sampleRadialMap(mesh: LoadedPolyhedron, dx: number, dy: number, dz: number): number {
  if (mesh.convexPlanes && mesh.convexPlaneCount > 0 && mesh.convexOriginInside) {
    const planes = mesh.convexPlanes;
    const compSizes = mesh.convexComponentSizes;
    if (compSizes && compSizes.length > 1) {
      let maxCompT = 0;
      let offset = 0;
      for (let c = 0; c < compSizes.length; c++) {
        const count = compSizes[c];
        let bestT = Infinity;
        for (let i = 0; i < count; i++) {
          const b = (offset + i) * 4;
          const denom = planes[b] * dx + planes[b + 1] * dy + planes[b + 2] * dz;
          if (denom > 1e-8) {
            const t = planes[b + 3] / denom;
            if (t < bestT) bestT = t;
          }
        }
        offset += count;
        if (bestT < Infinity && bestT > maxCompT) maxCompT = bestT;
      }
      if (maxCompT > 0) return maxCompT;
    } else {
      let bestT = Infinity;
      for (let i = 0; i < mesh.convexPlaneCount; i++) {
        const b = i * 4;
        const denom = planes[b] * dx + planes[b + 1] * dy + planes[b + 2] * dz;
        if (denom > 1e-8) {
          const t = planes[b + 3] / denom;
          if (t < bestT) bestT = t;
        }
      }
      if (bestT < Infinity) return bestT;
    }
  }
  const map = mesh.radialMap;
  const n = mesh.radialFaceSize;
  if (!map || n <= 0) return radialDistanceAlong(mesh, dx, dy, dz);
  const { face, u, v } = cubeFaceUv(dx, dy, dz);
  const x = Math.min(n - 1, Math.max(0, u * n - 0.5));
  const y = Math.min(n - 1, Math.max(0, v * n - 0.5));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(n - 1, x0 + 1);
  const y1 = Math.min(n - 1, y0 + 1);
  const tx = x - x0;
  const ty = y - y0;
  const at = (ix: number, iy: number) => map[(face * n + iy) * n + ix];
  const a = at(x0, y0) * (1 - tx) + at(x1, y0) * tx;
  const b = at(x0, y1) * (1 - tx) + at(x1, y1) * tx;
  return a * (1 - ty) + b * ty;
}

export function mapRadialPoint(
  mesh: LoadedPolyhedron,
  x: number,
  y: number,
  z: number
): [number, number, number] {
  const r = Math.hypot(x, y, z);
  if (r < 1e-10) return [x, y, -z];
  const dx = x / r;
  const dy = y / r;
  const dz = z / r;
  const rd = sampleRadialMap(mesh, dx, dy, dz);
  const rdx = dx;
  const rdy = dy;
  const rdz = -dz;
  const rdp = sampleRadialMap(mesh, rdx, rdy, rdz);
  const scale = rd > 1e-8 ? (r * rdp) / rd : r;
  return [rdx * scale, rdy * scale, rdz * scale];
}

export function gluePolyhedronPoint(
  mesh: LoadedPolyhedron | null,
  glueMode: PolyhedronGlueMode,
  x: number,
  y: number,
  z: number
): [number, number, number] {
  if (glueMode === 'radial-star' && mesh) {
    return mapRadialPoint(mesh, x, y, z);
  }
  return [x, y, -z];
}

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const len = Math.hypot(x, y, z);
  if (len > 1e-8) return [x / len, y / len, z / len];
  return [0, 0, 1];
}

export function gluePolyhedronDirection(
  mesh: LoadedPolyhedron | null,
  glueMode: PolyhedronGlueMode,
  px: number,
  py: number,
  pz: number,
  dx: number,
  dy: number,
  dz: number,
  nx: number,
  ny: number,
  nz: number
): [number, number, number] {
  const reflectedX = dx - 2 * (dx * nx + dy * ny + dz * nz) * nx;
  const reflectedY = dy - 2 * (dx * nx + dy * ny + dz * nz) * ny;
  const reflectedZ = dz - 2 * (dx * nx + dy * ny + dz * nz) * nz;
  if (glueMode !== 'radial-star' || !mesh || radialPassThrough) {
    return normalize3(reflectedX, reflectedY, -reflectedZ);
  }
  const eps = 1e-3 * Math.max(mesh.circumradius, 1e-3);
  const p0 = mapRadialPoint(mesh, px, py, pz);
  const px1 = mapRadialPoint(mesh, px + eps, py, pz);
  const py1 = mapRadialPoint(mesh, px, py + eps, pz);
  const pz1 = mapRadialPoint(mesh, px, py, pz + eps);
  const jxx = (px1[0] - p0[0]) / eps;
  const jyx = (px1[1] - p0[1]) / eps;
  const jzx = (px1[2] - p0[2]) / eps;
  const jxy = (py1[0] - p0[0]) / eps;
  const jyy = (py1[1] - p0[1]) / eps;
  const jzy = (py1[2] - p0[2]) / eps;
  const jxz = (pz1[0] - p0[0]) / eps;
  const jyz = (pz1[1] - p0[1]) / eps;
  const jzz = (pz1[2] - p0[2]) / eps;
  return normalize3(
    jxx * reflectedX + jxy * reflectedY + jxz * reflectedZ,
    jyx * reflectedX + jyy * reflectedY + jyz * reflectedZ,
    jzx * reflectedX + jzy * reflectedY + jzz * reflectedZ
  );
}
