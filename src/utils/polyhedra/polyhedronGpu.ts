/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 *
 * Packs the currently active polyhedron meshes into an RGBA32F table for the
 * wormhole fragment shader.
 */

import { getLoadedPolyhedron, isPolyhedronShape } from './polyhedronLibrary.ts';

export const POLY_TEX_WIDTH = 1024;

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

export function packActivePolyhedra(shapeIds: readonly number[]): PackedPolyGpu {
  const polys = shapeIds.filter((id) => isPolyhedronShape(id));
  const HEADER_TEXELS_PER_POLY = 3;
  const headerTexels = Math.max(1, polys.length * HEADER_TEXELS_PER_POLY);
  let cursor = headerTexels;
  const chunks: Array<{ header: number[]; payload: number[] }> = [];

  for (const shape of polys) {
    const mesh = getLoadedPolyhedron(shape);
    const payload: number[] = [];
    const triOffset = cursor;
    if (mesh) {
      for (let t = 0; t < mesh.triangleCount; t++) {
        for (let k = 0; k < 3; k++) {
          const vi = mesh.indices[t * 3 + k] * 3;
          payload.push(mesh.positions[vi], mesh.positions[vi + 1], mesh.positions[vi + 2], 0);
        }
      }
    }
    cursor += payload.length / 4;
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
        0,
        0,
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
