/**
 * Lazy 3D studio thumbnail renderer for built-in SDFs and George W. Hart
 * polyhedra. Uses a single reusable offscreen Canvas 2D context (zero extra
 * WebGL contexts, zero GPU context-loss risk) with three-point studio lighting,
 * painter's algorithm shading for polyhedra, and sphere-traced normal shading
 * for analytic SDFs.
 *
 * Results are cached in an LRU Map<shapeId, dataUrl> and queued with bounded
 * concurrency so scrolling rapidly through 1,100+ shapes stays smooth.
 */

import { wormholeSdf } from '../wormholeSdf.ts';
import {
  isPolyhedronShape,
  loadPolyhedronMesh,
  polyhedronSlugFromShape,
} from './polyhedronLibrary.ts';
import type { LoadedPolyhedron } from './polyhedronTypes.ts';

const THUMB_SIZE = 144;
const SS_FACTOR = 2;
const RASTER_SIZE = THUMB_SIZE * SS_FACTOR; // 288x288 supersampled -> 144x144 (4x MSAA)
const SDF_TRACE_SIZE = 72;
const MAX_CACHE_ENTRIES = 600;
const MAX_CONCURRENT_JOBS = 3;

const thumbnailCache = new Map<number, string>();
let sharedCanvas: HTMLCanvasElement | null = null;
let sharedCtx: CanvasRenderingContext2D | null = null;
let sdfCanvas: HTMLCanvasElement | null = null;
let sdfCtx: CanvasRenderingContext2D | null = null;

// Reusable offscreen raster buffers (allocated once, zero per-thumbnail GC churn)
let zBuffer: Float32Array | null = null;
let colorBuffer: Uint8ClampedArray | null = null;
let backdropBuffer: Uint8ClampedArray | null = null;
let edgeStampBuffer: Uint32Array | null = null;
let edgeStampToken = 0;
let downsampledImageData: ImageData | null = null;

// 3/4 isometric-like studio view rotation (yaw = 32 deg, pitch = 24 deg)
const YAW = (32 * Math.PI) / 180;
const PITCH = (24 * Math.PI) / 180;
const COS_Y = Math.cos(YAW);
const SIN_Y = Math.sin(YAW);
const COS_P = Math.cos(PITCH);
const SIN_P = Math.sin(PITCH);

// Three-point studio light directions (in view space: +X right, +Y up, +Z toward viewer)
const KEY_L = normalize3(0.56, 0.68, 0.48);
const FILL_L = normalize3(-0.72, 0.18, 0.67);
const RIM_L = normalize3(-0.25, 0.55, -0.79);

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function getShared2d(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sharedCanvas) {
    sharedCanvas = document.createElement('canvas');
    sharedCanvas.width = THUMB_SIZE;
    sharedCanvas.height = THUMB_SIZE;
    sharedCtx = sharedCanvas.getContext('2d');
  }
  return sharedCtx;
}

function getSdf2d(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sdfCanvas) {
    sdfCanvas = document.createElement('canvas');
    sdfCanvas.width = SDF_TRACE_SIZE;
    sdfCanvas.height = SDF_TRACE_SIZE;
    sdfCtx = sdfCanvas.getContext('2d');
  }
  return sdfCtx;
}

function ensureRasterBuffers(): {
  zBuf: Float32Array;
  cBuf: Uint8ClampedArray;
  bgBuf: Uint8ClampedArray;
  eStamp: Uint32Array;
} {
  const pixelCount = RASTER_SIZE * RASTER_SIZE;
  if (!zBuffer) zBuffer = new Float32Array(pixelCount);
  if (!colorBuffer) colorBuffer = new Uint8ClampedArray(pixelCount * 4);
  if (!edgeStampBuffer) edgeStampBuffer = new Uint32Array(pixelCount);
  if (!backdropBuffer) {
    backdropBuffer = new Uint8ClampedArray(pixelCount * 4);
    const cx = RASTER_SIZE * 0.45;
    const cy = RASTER_SIZE * 0.36;
    const maxR = RASTER_SIZE * 0.72;
    for (let y = 0; y < RASTER_SIZE; y++) {
      for (let x = 0; x < RASTER_SIZE; x++) {
        const t = Math.min(1, Math.hypot(x - cx, y - cy) / maxR);
        // Smooth radial studio gradient: #162033 -> #090e1a
        const r = Math.round(22 + (9 - 22) * t);
        const g = Math.round(32 + (14 - 32) * t);
        const b = Math.round(51 + (26 - 51) * t);
        const idx = (y * RASTER_SIZE + x) * 4;
        backdropBuffer[idx] = r;
        backdropBuffer[idx + 1] = g;
        backdropBuffer[idx + 2] = b;
        backdropBuffer[idx + 3] = 255;
      }
    }
  }
  return { zBuf: zBuffer, cBuf: colorBuffer, bgBuf: backdropBuffer, eStamp: edgeStampBuffer };
}

function cacheSet(shapeId: number, dataUrl: string): void {
  if (thumbnailCache.has(shapeId)) {
    thumbnailCache.delete(shapeId);
  } else if (thumbnailCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = thumbnailCache.keys().next().value;
    if (oldest !== undefined) thumbnailCache.delete(oldest);
  }
  thumbnailCache.set(shapeId, dataUrl);
}

export function getCachedShapeThumbnail(shapeId: number): string | null {
  const hit = thumbnailCache.get(shapeId);
  if (hit !== undefined) {
    // Refresh LRU order
    thumbnailCache.delete(shapeId);
    thumbnailCache.set(shapeId, hit);
    return hit;
  }
  return null;
}

function rotateModelToView(x: number, y: number, z: number): [number, number, number] {
  // Rotate around Y (yaw), then X (pitch)
  const x1 = x * COS_Y + z * SIN_Y;
  const z1 = -x * SIN_Y + z * COS_Y;
  const y2 = y * COS_P - z1 * SIN_P;
  const z2 = y * SIN_P + z1 * COS_P;
  return [x1, y2, z2];
}

function rotateViewToModel(x: number, y: number, z: number): [number, number, number] {
  // Inverse: -pitch around X, then -yaw around Y
  const y1 = y * COS_P + z * SIN_P;
  const z1 = -y * SIN_P + z * COS_P;
  const x2 = x * COS_Y - z1 * SIN_Y;
  const z2 = x * SIN_Y + z1 * COS_Y;
  return [x2, y1, z2];
}

function shadeStudioSurface(
  nx: number,
  ny: number,
  nz: number,
  isPoly: boolean,
  depthHint: number
): [number, number, number] {
  // Ensure normal faces viewer for open/two-sided polyhedron shells
  let fnx = nx;
  let fny = ny;
  let fnz = nz;
  if (fnz < 0) {
    fnx = -fnx;
    fny = -fny;
    fnz = -fnz;
  }
  const key = Math.max(0, fnx * KEY_L[0] + fny * KEY_L[1] + fnz * KEY_L[2]);
  const fill = Math.max(0, fnx * FILL_L[0] + fny * FILL_L[1] + fnz * FILL_L[2]);
  const rimDot = Math.max(0, fnx * RIM_L[0] + fny * RIM_L[1] + fnz * RIM_L[2]);
  const fresnel = Math.pow(1 - Math.max(0, Math.min(1, fnz)), 2.2);
  const rim = fresnel * (0.45 + 0.55 * rimDot);

  // Subtle architectural slate-silver base with warm key & cool cyan studio tint
  const baseR = isPoly ? 148 : 138;
  const baseG = isPoly ? 172 : 186;
  const baseB = isPoly ? 202 : 214;

  const ambient = 0.24;
  const depthMod = 0.84 + 0.16 * Math.max(0, Math.min(1, depthHint));

  const r =
    (baseR * (ambient + key * 0.78) + fill * 28 + rim * (isPoly ? 92 : 70)) * depthMod;
  const g =
    (baseG * (ambient + key * 0.74) + fill * 40 + rim * (isPoly ? 120 : 148)) * depthMod;
  const b =
    (baseB * (ambient + key * 0.72) + fill * 58 + rim * (isPoly ? 155 : 178)) * depthMod;

  return [
    Math.max(0, Math.min(255, Math.round(r))),
    Math.max(0, Math.min(255, Math.round(g))),
    Math.max(0, Math.min(255, Math.round(b))),
  ];
}

function drawStudioBackdrop(ctx: CanvasRenderingContext2D, size: number): void {
  const grad = ctx.createRadialGradient(
    size * 0.45,
    size * 0.36,
    size * 0.08,
    size * 0.5,
    size * 0.5,
    size * 0.72
  );
  grad.addColorStop(0, '#162033');
  grad.addColorStop(1, '#090e1a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
}

/**
 * Software Z-buffered 2x-supersampled rasterizer for polyhedra.
 * - Eliminates painter's-algorithm sorting glitches on interpenetrating compounds.
 * - Eliminates sub-pixel AA seams along internal triangulation diagonals of planar faces.
 * - Depth-tests crease/boundary edges against the Z-buffer so back edges never bleed through.
 */
export function rasterizePolyhedronToRgba(
  mesh: LoadedPolyhedron,
  outRgba: Uint8ClampedArray
): void {
  const { zBuf, cBuf, bgBuf, eStamp } = ensureRasterBuffers();
  zBuf.fill(-1e9);
  cBuf.set(bgBuf);
  edgeStampToken += 1;
  if (edgeStampToken === 0xffffffff) {
    eStamp.fill(0);
    edgeStampToken = 1;
  }
  const stampId = edgeStampToken;

  const vCount = mesh.positions.length / 3;
  if (vCount > 0 && mesh.triangleCount > 0) {
    const invR = mesh.circumradius > 1e-6 ? 1 / mesh.circumradius : 1;
    const vx = new Float32Array(vCount);
    const vy = new Float32Array(vCount);
    const vz = new Float32Array(vCount);
    const sx = new Float32Array(vCount);
    const sy = new Float32Array(vCount);
    const invZ = new Float32Array(vCount);

    const camDist = 3.25;
    const projScale = RASTER_SIZE * 1.18;
    const half = RASTER_SIZE * 0.5;

    for (let i = 0; i < vCount; i++) {
      const px = mesh.positions[i * 3] * invR;
      const py = mesh.positions[i * 3 + 1] * invR;
      const pz = mesh.positions[i * 3 + 2] * invR;
      const [rx, ry, rz] = rotateModelToView(px, py, pz);
      vx[i] = rx;
      vy[i] = ry;
      vz[i] = rz;
      const iz = 1 / Math.max(0.5, camDist - rz);
      invZ[i] = iz;
      const persp = projScale * iz;
      sx[i] = half + rx * persp;
      sy[i] = half - ry * persp;
    }

    const triCount = mesh.triangleCount;
    const idx = mesh.indices;

    // Pass 1: Z-buffered watertight triangle fill with smooth per-pixel depth shading
    for (let t = 0; t < triCount; t++) {
      let a = idx[t * 3];
      let b = idx[t * 3 + 1];
      let c = idx[t * 3 + 2];

      const abx = vx[b] - vx[a];
      const aby = vy[b] - vy[a];
      const abz = vz[b] - vz[a];
      const acx = vx[c] - vx[a];
      const acy = vy[c] - vy[a];
      const acz = vz[c] - vz[a];
      const crx = aby * acz - abz * acy;
      const cry = abz * acx - abx * acz;
      const crz = abx * acy - aby * acx;
      const crLen = Math.hypot(crx, cry, crz);
      if (crLen < 1e-8) continue;

      const nx = crx / crLen;
      const ny = cry / crLen;
      const nz = crz / crLen;
      // Base normal-only studio color (depthHint=1); smooth per-pixel depthMod is applied below
      // so adjacent coplanar triangles of a planar face have zero shading step across diagonals.
      const [baseR, baseG, baseB] = shadeStudioSurface(nx, ny, nz, true, 1.0);

      let ax = sx[a];
      let ay = sy[a];
      let bx = sx[b];
      let by = sy[b];
      let cx = sx[c];
      let cy = sy[c];
      let area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-4) continue;

      if (area < 0) {
        // Flip screen winding so edge functions stay strictly positive inside
        const tmp = b;
        b = c;
        c = tmp;
        bx = sx[b];
        by = sy[b];
        cx = sx[c];
        cy = sy[c];
        area = -area;
      }

      const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
      const maxX = Math.min(RASTER_SIZE - 1, Math.ceil(Math.max(ax, bx, cx)));
      const minY = Math.max(0, Math.floor(Math.min(ay, by, cy)));
      const maxY = Math.min(RASTER_SIZE - 1, Math.ceil(Math.max(ay, by, cy)));
      if (minX > maxX || minY > maxY) continue;

      const invArea = 1 / area;
      const izA = invZ[a];
      const izB = invZ[b];
      const izC = invZ[c];

      // Precompute edge equation deltas
      const e0dx = cy - by;
      const e0dy = bx - cx;
      const e1dx = ay - cy;
      const e1dy = cx - ax;
      const e2dx = by - ay;
      const e2dy = ax - bx;

      const startX = minX + 0.5;
      const startY = minY + 0.5;
      let w0Row = (cx - bx) * (startY - by) - (cy - by) * (startX - bx);
      let w1Row = (ax - cx) * (startY - cy) - (ay - cy) * (startX - cx);
      let w2Row = (bx - ax) * (startY - ay) - (by - ay) * (startX - ax);

      for (let py = minY; py <= maxY; py++) {
        let w0 = w0Row;
        let w1 = w1Row;
        let w2 = w2Row;
        let pIdx = py * RASTER_SIZE + minX;
        for (let px = minX; px <= maxX; px++, pIdx++) {
          if (w0 >= 0 && w1 >= 0 && w2 >= 0) {
            const b0 = w0 * invArea;
            const b1 = w1 * invArea;
            const b2 = w2 * invArea;
            // Perspective-correct screen-space linear 1/z interpolation
            const iz = b0 * izA + b1 * izB + b2 * izC;
            if (iz > zBuf[pIdx]) {
              zBuf[pIdx] = iz;
              const viewZ = camDist - 1 / iz;
              const depthHint = Math.max(0, Math.min(1, (viewZ + 1) * 0.5));
              const depthMod = 0.84 + 0.16 * depthHint;
              const c4 = pIdx * 4;
              cBuf[c4] = Math.min(255, (baseR * depthMod) | 0);
              cBuf[c4 + 1] = Math.min(255, (baseG * depthMod) | 0);
              cBuf[c4 + 2] = Math.min(255, (baseB * depthMod) | 0);
              cBuf[c4 + 3] = 255;
            }
          }
          w0 -= e0dx;
          w1 -= e1dx;
          w2 -= e2dx;
        }
        w0Row -= e0dy;
        w1Row -= e1dy;
        w2Row -= e2dy;
      }
    }

    // Pass 2: Depth-tested crisp polygon crease/boundary edges (zero X-ray back-edge bleed)
    if (mesh.faceEdges && mesh.faceEdges.length > 0 && mesh.faceEdges.length <= 36000) {
      const edges = mesh.faceEdges;
      // Adaptive subtle edge alpha so very dense meshes don't darken into moire
      const edgeCount = edges.length / 6;
      const edgeAlpha = edgeCount > 900 ? 0.22 : edgeCount > 350 ? 0.30 : 0.38;
      const invAlpha = 1 - edgeAlpha;
      const edgeR = 10 * edgeAlpha;
      const edgeG = 16 * edgeAlpha;
      const edgeB = 30 * edgeAlpha;
      // Perspective depth bias (in 1/z units) large enough to clear self-shadowing on front
      // faces, small enough to strictly reject back-side edges even inside thin acute wedges.
      const depthBias = 0.0012;

      for (let i = 0; i < edges.length; i += 6) {
        const [ax, ay, az] = rotateModelToView(
          edges[i] * invR,
          edges[i + 1] * invR,
          edges[i + 2] * invR
        );
        const [bx, by, bz] = rotateModelToView(
          edges[i + 3] * invR,
          edges[i + 4] * invR,
          edges[i + 5] * invR
        );
        const izA = 1 / Math.max(0.5, camDist - az);
        const izB = 1 / Math.max(0.5, camDist - bz);
        const x0 = half + ax * projScale * izA;
        const y0 = half - ay * projScale * izA;
        const x1 = half + bx * projScale * izB;
        const y1 = half - by * projScale * izB;

        const dx = x1 - x0;
        const dy = y1 - y0;
        const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
        if (steps > RASTER_SIZE * 2) continue;

        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const px = Math.floor(x0 + dx * t);
          const py = Math.floor(y0 + dy * t);
          const izEdge = izA + (izB - izA) * t;

          // Stamp crisp uniform supersampled crease line with strict Z occlusion & single-blend deduplication
          for (let oy = 0; oy <= 1; oy++) {
            const yy = py + oy;
            if (yy < 0 || yy >= RASTER_SIZE) continue;
            for (let ox = 0; ox <= 1; ox++) {
              const xx = px + ox;
              if (xx < 0 || xx >= RASTER_SIZE) continue;
              const pIdx = yy * RASTER_SIZE + xx;
              if (eStamp[pIdx] === stampId) continue;
              const surfaceIz = zBuf[pIdx];
              // Draw only when edge lies on/in front of the visible front surface
              if (surfaceIz > -1e8 && izEdge + depthBias >= surfaceIz) {
                eStamp[pIdx] = stampId;
                const c4 = pIdx * 4;
                cBuf[c4] = (cBuf[c4] * invAlpha + edgeR) | 0;
                cBuf[c4 + 1] = (cBuf[c4 + 1] * invAlpha + edgeG) | 0;
                cBuf[c4 + 2] = (cBuf[c4 + 2] * invAlpha + edgeB) | 0;
              }
            }
          }
        }
      }
    }
  }

  // Pass 3: 2x2 box downsample (288x288 -> 144x144) for smooth 4x MSAA edges
  for (let y = 0; y < THUMB_SIZE; y++) {
    const sy0 = y * 2;
    const row0 = sy0 * RASTER_SIZE;
    const row1 = (sy0 + 1) * RASTER_SIZE;
    for (let x = 0; x < THUMB_SIZE; x++) {
      const sx0 = x * 2;
      const i00 = (row0 + sx0) * 4;
      const i10 = (row0 + sx0 + 1) * 4;
      const i01 = (row1 + sx0) * 4;
      const i11 = (row1 + sx0 + 1) * 4;
      const dst = (y * THUMB_SIZE + x) * 4;
      outRgba[dst] = (cBuf[i00] + cBuf[i10] + cBuf[i01] + cBuf[i11]) >> 2;
      outRgba[dst + 1] = (cBuf[i00 + 1] + cBuf[i10 + 1] + cBuf[i01 + 1] + cBuf[i11 + 1]) >> 2;
      outRgba[dst + 2] = (cBuf[i00 + 2] + cBuf[i10 + 2] + cBuf[i01 + 2] + cBuf[i11 + 2]) >> 2;
      outRgba[dst + 3] = 255;
    }
  }
}

/**
 * Renders a loaded polyhedron mesh into a studio-lit 2D thumbnail with
 * 2x supersampled Z-buffered shading and depth-tested crease edges.
 */
export function renderPolyhedronThumbnail(mesh: LoadedPolyhedron): string | null {
  const ctx = getShared2d();
  if (!ctx || !sharedCanvas) return null;
  if (!downsampledImageData) {
    downsampledImageData = ctx.createImageData(THUMB_SIZE, THUMB_SIZE);
  }
  rasterizePolyhedronToRgba(mesh, downsampledImageData.data);
  ctx.putImageData(downsampledImageData, 0, 0);
  return sharedCanvas.toDataURL('image/png');
}

/**
 * Renders one of the 34 built-in procedural SDF shapes by sphere-tracing
 * wormholeSdf() on a compact 72x72 grid and upscaling smoothly to 144x144.
 */
export function renderAnalyticSdfThumbnail(shapeId: number): string | null {
  const sCtx = getSdf2d();
  const outCtx = getShared2d();
  if (!sCtx || !sdfCanvas || !outCtx || !sharedCanvas) return null;

  const w = SDF_TRACE_SIZE;
  const h = SDF_TRACE_SIZE;
  const img = sCtx.createImageData(w, h);
  const data = img.data;

  // Camera in view space at (0, 0, camDist) looking down -Z
  const camDist = 4.2;
  const fovHalf = 1.65;
  const [roX, roY, roZ] = rotateViewToModel(0, 0, camDist);

  const eps = 0.004;
  const maxT = 7.5;
  const hitEps = 0.0035;

  for (let py = 0; py < h; py++) {
    const ny = 1 - ((py + 0.5) / h) * 2;
    for (let px = 0; px < w; px++) {
      const nx = ((px + 0.5) / w) * 2 - 1;
      const [rdViewX, rdViewY, rdViewZ] = normalize3(nx * fovHalf, ny * fovHalf, -camDist);
      const [rdX, rdY, rdZ] = rotateViewToModel(rdViewX, rdViewY, rdViewZ);

      // Ray-sphere bounding test (radius 2.25 safely encloses all 34 SDFs at r=1)
      const b = roX * rdX + roY * rdY + roZ * rdZ;
      const c = roX * roX + roY * roY + roZ * roZ - 2.25 * 2.25;
      const disc = b * b - c;

      const idx4 = (py * w + px) * 4;
      if (disc < 0) {
        data[idx4 + 3] = 0;
        continue;
      }

      const sqrtDisc = Math.sqrt(disc);
      let t = Math.max(0.1, -b - sqrtDisc);
      const tEnd = Math.min(maxT, -b + sqrtDisc);
      let hit = false;

      for (let step = 0; step < 34; step++) {
        if (t > tEnd) break;
        const qx = roX + rdX * t;
        const qy = roY + rdY * t;
        const qz = roZ + rdZ * t;
        const d = wormholeSdf(shapeId, qx, qy, qz, 1);
        if (d < hitEps) {
          hit = true;
          break;
        }
        t += Math.max(d * 0.9, 0.008);
      }

      if (!hit) {
        data[idx4 + 3] = 0;
        continue;
      }

      const hx = roX + rdX * t;
      const hy = roY + rdY * t;
      const hz = roZ + rdZ * t;

      // 4-tap tetrahedral normal in model space
      const d1 = wormholeSdf(shapeId, hx + eps, hy - eps, hz - eps, 1);
      const d2 = wormholeSdf(shapeId, hx - eps, hy - eps, hz + eps, 1);
      const d3 = wormholeSdf(shapeId, hx - eps, hy + eps, hz - eps, 1);
      const d4 = wormholeSdf(shapeId, hx + eps, hy + eps, hz + eps, 1);
      const [mnX, mnY, mnZ] = normalize3(
        d1 - d2 - d3 + d4,
        -d1 - d2 + d3 + d4,
        -d1 + d2 - d3 + d4
      );
      const [vnX, vnY, vnZ] = rotateModelToView(mnX, mnY, mnZ);

      // Cheap 2-tap ambient occlusion along surface normal
      const ao1 = wormholeSdf(shapeId, hx + mnX * 0.14, hy + mnY * 0.14, hz + mnZ * 0.14, 1);
      const ao2 = wormholeSdf(shapeId, hx + mnX * 0.34, hy + mnY * 0.34, hz + mnZ * 0.34, 1);
      const ao = Math.max(0.45, Math.min(1, 0.55 + (ao1 / 0.14) * 0.25 + (ao2 / 0.34) * 0.2));

      const depthHint = 1 - Math.max(0, Math.min(1, (t - 2.4) / 3.2));
      const [r, g, bl] = shadeStudioSurface(vnX, vnY, vnZ, false, depthHint * ao);

      data[idx4] = r;
      data[idx4 + 1] = g;
      data[idx4 + 2] = bl;
      data[idx4 + 3] = 255;
    }
  }

  sCtx.putImageData(img, 0, 0);
  drawStudioBackdrop(outCtx, THUMB_SIZE);
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(sdfCanvas, 0, 0, THUMB_SIZE, THUMB_SIZE);
  return sharedCanvas.toDataURL('image/png');
}

interface ThumbnailJob {
  shapeId: number;
  resolve: (url: string | null) => void;
  canceled: boolean;
}

const pendingQueue: ThumbnailJob[] = [];
const inFlightByShape = new Map<number, Promise<string | null>>();
let activeJobs = 0;

function pumpQueue(): void {
  while (activeJobs < MAX_CONCURRENT_JOBS && pendingQueue.length > 0) {
    const job = pendingQueue.shift()!;
    if (job.canceled) {
      job.resolve(null);
      continue;
    }
    const cached = getCachedShapeThumbnail(job.shapeId);
    if (cached !== null) {
      job.resolve(cached);
      continue;
    }

    activeJobs += 1;
    const run = async (): Promise<string | null> => {
      try {
        if (isPolyhedronShape(job.shapeId)) {
          const slug = polyhedronSlugFromShape(job.shapeId);
          if (!slug) return null;
          // Silent load avoids re-rendering the main Wormhole WebGL canvas while browsing thumbnails.
          const mesh = await loadPolyhedronMesh(slug, { silent: true });
          if (!mesh || job.canceled) return null;
          const url = renderPolyhedronThumbnail(mesh);
          if (url) cacheSet(job.shapeId, url);
          return url;
        }
        // Yield a frame slice before CPU raymarching an analytic SDF so scrolling stays 60fps
        await new Promise<void>((r) => setTimeout(r, 0));
        if (job.canceled) return null;
        const url = renderAnalyticSdfThumbnail(job.shapeId);
        if (url) cacheSet(job.shapeId, url);
        return url;
      } catch {
        return null;
      }
    };

    const existing = inFlightByShape.get(job.shapeId);
    const promise = existing ?? run();
    if (!existing) inFlightByShape.set(job.shapeId, promise);

    void promise.then((url) => {
      if (!existing) inFlightByShape.delete(job.shapeId);
      activeJobs -= 1;
      job.resolve(url);
      pumpQueue();
    });
  }
}

/**
 * Enqueues lazy rendering of a shape thumbnail. Returns a handle with a
 * `cancel()` method so cards that scroll offscreen before rendering starts
 * do not waste network or CPU time.
 */
export function requestShapeThumbnail(shapeId: number): {
  promise: Promise<string | null>;
  cancel: () => void;
} {
  const cached = getCachedShapeThumbnail(shapeId);
  if (cached !== null) {
    return { promise: Promise.resolve(cached), cancel: () => {} };
  }
  let jobRef: ThumbnailJob | null = null;
  const promise = new Promise<string | null>((resolve) => {
    jobRef = { shapeId, resolve, canceled: false };
    pendingQueue.push(jobRef);
    pumpQueue();
  });
  return {
    promise,
    cancel: () => {
      if (jobRef) jobRef.canceled = true;
    },
  };
}
