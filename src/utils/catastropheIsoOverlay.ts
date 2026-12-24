/**
 * HiDPI 2D isometric overlay renderer for Catastrophe Lab's Isometric Exploded Layers:
 * - Feature 1: Bidirectional 3D Ray Trajectories (Forward, Inverse Area + Selection Lens
 *   + Traveling Pulses, Ray Curtain ribbon)
 * - Feature 2: Vertical Plumb-Line Probe with 7 per-layer solid/hollow intersection rings
 * - Feature 4: 3D Physical SDF Wireframe ghosts centered on Layer 4 (Door rim)
 *
 * Uses the exact same isometric projection constants (`projectControlPixelToIsoScreen`,
 * `worldZToIsoZOffsetPx`, `isoLayerZOffsetPx`) as `CATASTROPHE_ISO_FRAGMENT_SHADER`.
 */

import {
  controlToScreenProjected,
  type Mat3RowMajor,
} from './catastropheEquations.ts';
import {
  ISO_GAP_CSS_PX,
  ISO_LAYERS,
  computeIsoStackMetrics,
  isoLayerZOffsetPx,
  projectControlPixelToIsoScreen,
  worldZToIsoZOffsetPx,
  type IsoStackOptions,
} from './catastropheIso.ts';
import {
  ISO_ORTHO_END_Z,
  ISO_ORTHO_START_Z,
  type PlumbLineProbeSample,
  type RayInspectorMode,
  type RayParity,
  type RayTraceResult,
} from './catastropheRayTracer.ts';
import {
  normalizeQuaternion,
  quatRotateVec3,
  type MultiverseGraph,
} from './wormholeMultiverse.ts';
import { wormholeSdf, type WormholeShapeId } from './wormholeSdf.ts';
import {
  getLoadedPolyhedron,
  isPolyhedronShape,
  polyhedronLoadGeneration,
} from './polyhedra/polyhedronLibrary.ts';

export interface IsoOverlayRenderParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  graph: MultiverseGraph;
  controlCenter: readonly [number, number];
  orthoScale: number;
  viewProj: Mat3RowMajor;
  visibleLayers: readonly boolean[];
  layerOpacities: readonly number[];
  stackOptions: IsoStackOptions;
  layerColors: readonly string[];
  isDark: boolean;
  /** Feature 4: show 3D physical SDF wireframe on Layer 4. */
  showSdfWireframe: boolean;
  /** Feature 1: active 3D ray trajectories. */
  rayMode: RayInspectorMode;
  rays: readonly RayTraceResult[];
  /** Circular selection lens in Inverse mode (targetXY, radius, clicked layer). */
  inverseLens: {
    targetXY: readonly [number, number];
    radius: number;
    layerIndex: number;
  } | null;
  /** Inverse mode pulse animation time in seconds and direction. */
  pulseTimeSec: number;
  pulseDirection: 'down' | 'up';
  /** Feature 2: Plumb-Line Probe sample (hovered or pinned). */
  plumbProbe: PlumbLineProbeSample | null;
  plumbPinned: boolean;
}

// ---------------------------------------------------------------------------
// 3D Physical SDF Wireframe Geometry Cache
// ---------------------------------------------------------------------------

interface WireframeMesh {
  /** Closed or open 3D polylines in generator-local coordinates. */
  polylines: [number, number, number][][];
  /** Quad/triangle patches for ~25% translucent interior ghost shading. */
  faces: [number, number, number][][];
}

const wireframeCache = new Map<string, WireframeMesh>();

function buildSphereWireframe(r: number, sx: number, sy: number, sz: number): WireframeMesh {
  const polylines: [number, number, number][][] = [];
  const faces: [number, number, number][][] = [];
  const rx = r * sx;
  const ry = r * sy;
  const rz = r * sz;

  const latRings = [-60, -30, 0, 30, 60];
  const segs = 28;
  for (const deg of latRings) {
    const phi = (deg * Math.PI) / 180;
    const c = Math.cos(phi);
    const s = Math.sin(phi);
    const ring: [number, number, number][] = [];
    for (let i = 0; i <= segs; i++) {
      const th = (i / segs) * Math.PI * 2;
      ring.push([rx * c * Math.cos(th), ry * c * Math.sin(th), rz * s]);
    }
    polylines.push(ring);
  }

  const lonCount = 8;
  const merSegs = 20;
  for (let m = 0; m < lonCount; m++) {
    const th = (m / lonCount) * Math.PI;
    const ct = Math.cos(th);
    const st = Math.sin(th);
    const ring: [number, number, number][] = [];
    for (let i = 0; i <= merSegs; i++) {
      const phi = (i / merSegs) * Math.PI * 2;
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      ring.push([rx * cp * ct, ry * cp * st, rz * sp]);
    }
    polylines.push(ring);
  }

  // Translucent latitude-longitude quads for ~25% fill
  const fLat = 6;
  const fLon = 12;
  for (let j = 0; j < fLat; j++) {
    const p0 = -Math.PI * 0.5 + (j / fLat) * Math.PI;
    const p1 = -Math.PI * 0.5 + ((j + 1) / fLat) * Math.PI;
    for (let i = 0; i < fLon; i++) {
      const t0 = (i / fLon) * Math.PI * 2;
      const t1 = ((i + 1) / fLon) * Math.PI * 2;
      faces.push([
        [rx * Math.cos(p0) * Math.cos(t0), ry * Math.cos(p0) * Math.sin(t0), rz * Math.sin(p0)],
        [rx * Math.cos(p0) * Math.cos(t1), ry * Math.cos(p0) * Math.sin(t1), rz * Math.sin(p0)],
        [rx * Math.cos(p1) * Math.cos(t1), ry * Math.cos(p1) * Math.sin(t1), rz * Math.sin(p1)],
        [rx * Math.cos(p1) * Math.cos(t0), ry * Math.cos(p1) * Math.sin(t0), rz * Math.sin(p1)],
      ]);
    }
  }

  return { polylines, faces };
}

function buildCuboidWireframe(r: number, sx: number, sy: number, sz: number): WireframeMesh {
  const hx = r * 0.85 * sx;
  const hy = r * 0.85 * sy;
  const hz = r * 0.85 * sz;
  const v: [number, number, number][] = [
    [-hx, -hy, -hz],
    [hx, -hy, -hz],
    [hx, hy, -hz],
    [-hx, hy, -hz],
    [-hx, -hy, hz],
    [hx, -hy, hz],
    [hx, hy, hz],
    [-hx, hy, hz],
  ];
  const polylines: [number, number, number][][] = [
    [v[0], v[1], v[2], v[3], v[0]],
    [v[4], v[5], v[6], v[7], v[4]],
    [v[0], v[4]],
    [v[1], v[5]],
    [v[2], v[6]],
    [v[3], v[7]],
  ];
  const faces: [number, number, number][][] = [
    [v[0], v[1], v[2], v[3]],
    [v[4], v[5], v[6], v[7]],
    [v[0], v[1], v[5], v[4]],
    [v[2], v[3], v[7], v[6]],
    [v[1], v[2], v[6], v[5]],
    [v[3], v[0], v[4], v[7]],
  ];
  return { polylines, faces };
}

function buildTorusWireframe(r: number, sx: number, sy: number, sz: number): WireframeMesh {
  // Torus in wormholeSdf has its hole facing Z (major ring in XY plane)
  const major = r * 0.72;
  const minor = r * 0.28;
  const polylines: [number, number, number][][] = [];
  const faces: [number, number, number][][] = [];
  const uSegs = 24;
  const vSegs = 12;

  const pt = (u: number, v: number): [number, number, number] => {
    const rad = major + minor * Math.cos(v);
    return [rad * Math.cos(u) * sx, rad * Math.sin(u) * sy, minor * Math.sin(v) * sz];
  };

  for (let vi = 0; vi < 4; vi++) {
    const v = (vi / 4) * Math.PI * 2;
    const loop: [number, number, number][] = [];
    for (let ui = 0; ui <= uSegs; ui++) {
      loop.push(pt((ui / uSegs) * Math.PI * 2, v));
    }
    polylines.push(loop);
  }
  for (let ui = 0; ui < 10; ui++) {
    const u = (ui / 10) * Math.PI * 2;
    const loop: [number, number, number][] = [];
    for (let vi = 0; vi <= vSegs; vi++) {
      loop.push(pt(u, (vi / vSegs) * Math.PI * 2));
    }
    polylines.push(loop);
  }

  for (let ui = 0; ui < 16; ui++) {
    const u0 = (ui / 16) * Math.PI * 2;
    const u1 = ((ui + 1) / 16) * Math.PI * 2;
    for (let vi = 0; vi < 8; vi++) {
      const v0 = (vi / 8) * Math.PI * 2;
      const v1 = ((vi + 1) / 8) * Math.PI * 2;
      faces.push([pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1)]);
    }
  }
  return { polylines, faces };
}

function buildOctahedronWireframe(r: number, sx: number, sy: number, sz: number): WireframeMesh {
  const rx = r * 1.15 * sx;
  const ry = r * 1.15 * sy;
  const rz = r * 1.15 * sz;
  const px: [number, number, number] = [rx, 0, 0];
  const nx: [number, number, number] = [-rx, 0, 0];
  const py: [number, number, number] = [0, ry, 0];
  const ny: [number, number, number] = [0, -ry, 0];
  const pz: [number, number, number] = [0, 0, rz];
  const nz: [number, number, number] = [0, 0, -rz];

  const polylines: [number, number, number][][] = [
    [px, py, nx, ny, px],
    [px, pz, nx, nz, px],
    [py, pz, ny, nz, py],
  ];
  const faces: [number, number, number][][] = [
    [px, py, pz],
    [py, nx, pz],
    [nx, ny, pz],
    [ny, px, pz],
    [px, py, nz],
    [py, nx, nz],
    [nx, ny, nz],
    [ny, px, nz],
  ];
  return { polylines, faces };
}

function buildCylinderWireframe(r: number, sx: number, sy: number, sz: number): WireframeMesh {
  // Cylinder along Y in wormholeSdf
  const radX = r * 0.72 * sx;
  const radZ = r * 0.72 * sz;
  const halfY = r * 0.92 * sy;
  const segs = 24;
  const top: [number, number, number][] = [];
  const mid: [number, number, number][] = [];
  const bot: [number, number, number][] = [];
  for (let i = 0; i <= segs; i++) {
    const th = (i / segs) * Math.PI * 2;
    const cx = radX * Math.cos(th);
    const cz = radZ * Math.sin(th);
    top.push([cx, halfY, cz]);
    mid.push([cx, 0, cz]);
    bot.push([cx, -halfY, cz]);
  }
  const polylines: [number, number, number][][] = [top, mid, bot];
  for (let i = 0; i < 8; i++) {
    const idx = Math.round((i / 8) * segs);
    polylines.push([bot[idx], top[idx]]);
  }
  const faces: [number, number, number][][] = [];
  for (let i = 0; i < 12; i++) {
    const i0 = Math.round((i / 12) * segs);
    const i1 = Math.round(((i + 1) / 12) * segs);
    faces.push([bot[i0], bot[i1], top[i1], top[i0]]);
  }
  return { polylines, faces };
}

/**
 * Universal SDF spherical-surface wireframe sampler for any of the 34 shapes
 * in `wormholeSdf.ts` (casts inward rays from outside the bounding sphere).
 */
function buildGenericSdfWireframe(
  shape: WormholeShapeId,
  r: number,
  scale: readonly [number, number, number]
): WireframeMesh {
  const maxS = Math.max(scale[0], scale[1], scale[2]);
  const bound = r * maxS * 1.55;
  const latSteps = 7;
  const lonSteps = 16;

  const sampleSurface = (dx: number, dy: number, dz: number): [number, number, number] => {
    // Sphere-trace inward from bound along -dir to find outer surface of SDF
    let t = bound;
    for (let step = 0; step < 26; step++) {
      const px = dx * t;
      const py = dy * t;
      const pz = dz * t;
      const d = wormholeSdf(shape, px, py, pz, r, scale);
      if (d <= 0.002 * r) break;
      t -= Math.max(d * 0.85, 0.01 * r);
      if (t <= 0) {
        t = 0;
        break;
      }
    }
    return [dx * t, dy * t, dz * t];
  };

  const grid: [number, number, number][][] = [];
  for (let j = 0; j <= latSteps; j++) {
    const phi = -Math.PI * 0.48 + (j / latSteps) * (Math.PI * 0.96);
    const cp = Math.cos(phi);
    const sp = Math.sin(phi);
    const ring: [number, number, number][] = [];
    for (let i = 0; i <= lonSteps; i++) {
      const th = (i / lonSteps) * Math.PI * 2;
      ring.push(sampleSurface(cp * Math.cos(th), cp * Math.sin(th), sp));
    }
    grid.push(ring);
  }

  const polylines: [number, number, number][][] = [];
  for (let j = 1; j < latSteps; j++) {
    polylines.push(grid[j]);
  }
  for (let i = 0; i < lonSteps; i += 2) {
    const mer: [number, number, number][] = [];
    for (let j = 0; j <= latSteps; j++) {
      mer.push(grid[j][i]);
    }
    polylines.push(mer);
  }

  const faces: [number, number, number][][] = [];
  for (let j = 0; j < latSteps; j++) {
    for (let i = 0; i < lonSteps; i++) {
      faces.push([grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]]);
    }
  }
  return { polylines, faces };
}

function getSdfWireframeMesh(
  shape: WormholeShapeId,
  radius: number,
  scale: readonly [number, number, number]
): WireframeMesh {
  const key = `${shape}:${radius.toFixed(3)}:${scale[0].toFixed(2)},${scale[1].toFixed(2)},${scale[2].toFixed(2)}:p${polyhedronLoadGeneration()}`;
  const cached = wireframeCache.get(key);
  if (cached) return cached;
  if (isPolyhedronShape(shape) && !getLoadedPolyhedron(shape)) {
    return buildSphereWireframe(radius, scale[0], scale[1], scale[2]);
  }

  let mesh: WireframeMesh;
  if (shape === 0) {
    mesh = buildSphereWireframe(radius, scale[0], scale[1], scale[2]);
  } else if (shape === 1) {
    mesh = buildCuboidWireframe(radius, scale[0], scale[1], scale[2]);
  } else if (shape === 2) {
    mesh = buildCylinderWireframe(radius, scale[0], scale[1], scale[2]);
  } else if (shape === 3) {
    mesh = buildTorusWireframe(radius, scale[0], scale[1], scale[2]);
  } else if (shape === 4) {
    mesh = buildOctahedronWireframe(radius, scale[0], scale[1], scale[2]);
  } else {
    mesh = buildGenericSdfWireframe(shape, radius, scale);
  }

  if (wireframeCache.size > 64) {
    wireframeCache.clear();
  }
  wireframeCache.set(key, mesh);
  return mesh;
}

// ---------------------------------------------------------------------------
// Color Helpers
// ---------------------------------------------------------------------------

export function rayParityStrokeColor(parity: RayParity, isDark: boolean): string {
  switch (parity) {
    case 'flat':
      return isDark ? '#38bdf8' : '#0284c7'; // Cyan / Blue
    case 'folded':
      return isDark ? '#e879f9' : '#c026d3'; // Magenta / Pink
    case 'crease':
      return isDark ? '#fbbf24' : '#d97706'; // Gold
    case 'throat':
      return isDark ? '#a78bfa' : '#7c3aed'; // Violet
  }
}

// ---------------------------------------------------------------------------
// Main Isometric Overlay Renderer
// ---------------------------------------------------------------------------

export function renderCatastropheIsoOverlay(params: IsoOverlayRenderParams): void {
  const {
    ctx,
    width,
    height,
    graph,
    controlCenter,
    orthoScale,
    viewProj,
    visibleLayers,
    layerOpacities,
    stackOptions,
    layerColors,
    isDark,
    showSdfWireframe,
    rayMode,
    rays,
    inverseLens,
    pulseTimeSec,
    pulseDirection,
    plumbProbe,
    plumbPinned,
  } = params;

  const metrics = computeIsoStackMetrics(width, height, ISO_GAP_CSS_PX, stackOptions);
  const { scale, camera } = metrics;

  const projectWorldAtZOff = (
    wx: number,
    wy: number,
    zOffPx: number
  ): [number, number] | null => {
    const src = controlToScreenProjected(
      wx,
      wy,
      width,
      height,
      controlCenter,
      orthoScale,
      viewProj
    );
    if (!src) return null;
    return projectControlPixelToIsoScreen(
      src[0],
      src[1],
      zOffPx,
      width,
      height,
      scale,
      stackOptions
    );
  };

  const projectWorld3D = (
    wx: number,
    wy: number,
    wz: number
  ): [number, number] | null => {
    const zOff = worldZToIsoZOffsetPx(wz, ISO_GAP_CSS_PX, stackOptions);
    return projectWorldAtZOff(wx, wy, zOff);
  };

  // -------------------------------------------------------------------------
  // 1. Feature 4: 3D Physical SDF Wireframe on Layer 4 (4. Door rim)
  // -------------------------------------------------------------------------
  const doorVisible = visibleLayers[3] !== false;
  const doorOpacity = Math.max(0, Math.min(1, layerOpacities[3] ?? 1));
  if (showSdfWireframe && doorVisible && doorOpacity > 0.05 && graph.wormholes.length > 0) {
    const doorHex = layerColors[3] || ISO_LAYERS[3].color;
    const primaryUniverseId = graph.universes[0]?.id;

    ctx.save();
    for (let i = 0; i < graph.wormholes.length; i++) {
      const wh = graph.wormholes[i];
      if (primaryUniverseId && wh.mouthA.universeId !== primaryUniverseId) continue;

      const center = wh.mouthA.position;
      const quat = normalizeQuaternion(wh.mouthA.quaternion);
      const radius = Math.max(wh.radius, 0.05);
      const gScale: [number, number, number] = [
        Math.max(wh.scale[0], 0.05),
        Math.max(wh.scale[1], 0.05),
        Math.max(wh.scale[2], 0.05),
      ];
      const mesh = getSdfWireframeMesh(wh.shape, radius, gScale);

      // Subtle translucent ~24% fill (doesn't occlude rays passing through)
      ctx.fillStyle = isDark ? 'rgba(245, 86, 140, 0.22)' : 'rgba(225, 29, 72, 0.16)';
      ctx.globalAlpha = doorOpacity;
      for (let f = 0; f < mesh.faces.length; f++) {
        const face = mesh.faces[f];
        let valid = true;
        ctx.beginPath();
        for (let k = 0; k < face.length; k++) {
          const rot = quatRotateVec3(quat, face[k]);
          const pt = projectWorld3D(center[0] + rot[0], center[1] + rot[1], center[2] + rot[2]);
          if (!pt) {
            valid = false;
            break;
          }
          if (k === 0) ctx.moveTo(pt[0], pt[1]);
          else ctx.lineTo(pt[0], pt[1]);
        }
        if (valid) {
          ctx.closePath();
          ctx.fill();
        }
      }

      // Crisp ~52% wireframe lines
      ctx.strokeStyle = doorHex;
      ctx.lineWidth = 1.05;
      ctx.globalAlpha = doorOpacity * 0.54;
      for (let p = 0; p < mesh.polylines.length; p++) {
        const line = mesh.polylines[p];
        ctx.beginPath();
        let started = false;
        for (let k = 0; k < line.length; k++) {
          const rot = quatRotateVec3(quat, line[k]);
          const pt = projectWorld3D(center[0] + rot[0], center[1] + rot[1], center[2] + rot[2]);
          if (!pt) {
            started = false;
            continue;
          }
          if (!started) {
            ctx.moveTo(pt[0], pt[1]);
            started = true;
          } else {
            ctx.lineTo(pt[0], pt[1]);
          }
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 2. Inverse Mode Circular Selection Lens (projected onto the clicked plane)
  // -------------------------------------------------------------------------
  if (rayMode === 'inverse' && inverseLens) {
    const lensZOff = isoLayerZOffsetPx(inverseLens.layerIndex, ISO_GAP_CSS_PX, stackOptions);
    const segs = 40;
    const [tx, ty] = inverseLens.targetXY;
    const r = inverseLens.radius;

    ctx.save();
    ctx.beginPath();
    let started = false;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const pt = projectWorldAtZOff(tx + Math.cos(a) * r, ty + Math.sin(a) * r, lensZOff);
      if (!pt) continue;
      if (!started) {
        ctx.moveTo(pt[0], pt[1]);
        started = true;
      } else {
        ctx.lineTo(pt[0], pt[1]);
      }
    }
    if (started) {
      ctx.closePath();
      ctx.fillStyle = isDark ? 'rgba(251, 191, 36, 0.16)' : 'rgba(217, 119, 6, 0.14)';
      ctx.fill();
      ctx.strokeStyle = isDark ? 'rgba(253, 224, 71, 0.92)' : 'rgba(180, 83, 9, 0.92)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Center crosshair on landing plane
    const centerPt = projectWorldAtZOff(tx, ty, lensZOff);
    if (centerPt) {
      ctx.fillStyle = isDark ? '#fde047' : '#b45309';
      ctx.beginPath();
      ctx.arc(centerPt[0], centerPt[1], 3.0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 3. Feature 1: 3D Ray Trajectories (Forward, Inverse, Ray Curtain)
  // -------------------------------------------------------------------------
  if (rays.length > 0) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // In Ray Curtain mode, draw a subtle translucent ribbon connecting adjacent rays within the same row/column
    if (rayMode === 'curtain' && rays.length >= 2) {
      const zSamples = rays.length > 64 ? 10 : 14;
      const multiRow = rays.some((r) => (r.curtainRow ?? 0) > 0);
      const foldedRibbonAlpha = multiRow ? (isDark ? 0.05 : 0.045) : isDark ? 0.08 : 0.07;
      const flatRibbonAlpha = multiRow ? (isDark ? 0.045 : 0.04) : isDark ? 0.07 : 0.06;
      for (let i = 0; i < rays.length - 1; i++) {
        const rA = rays[i];
        const rB = rays[i + 1];
        if ((rA.curtainRow ?? 0) !== (rB.curtainRow ?? 0)) continue;
        if (rA.crossedThroat || rB.crossedThroat) continue;
        if (rA.waypoints.length < 2 || rB.waypoints.length < 2) continue;

        const isFoldedRibbon = rA.parity === 'folded' || rB.parity === 'folded';
        ctx.fillStyle = isFoldedRibbon
          ? isDark
            ? `rgba(232, 121, 249, ${foldedRibbonAlpha})`
            : `rgba(192, 38, 211, ${foldedRibbonAlpha})`
          : isDark
            ? `rgba(56, 189, 248, ${flatRibbonAlpha})`
            : `rgba(2, 132, 199, ${flatRibbonAlpha})`;

        for (let s = 0; s < zSamples; s++) {
          const t0 = s / zSamples;
          const t1 = (s + 1) / zSamples;
          const pA0 = sampleWaypointFraction(rA, t0);
          const pA1 = sampleWaypointFraction(rA, t1);
          const pB1 = sampleWaypointFraction(rB, t1);
          const pB0 = sampleWaypointFraction(rB, t0);
          const sA0 = projectWorld3D(pA0[0], pA0[1], pA0[2]);
          const sA1 = projectWorld3D(pA1[0], pA1[1], pA1[2]);
          const sB1 = projectWorld3D(pB1[0], pB1[1], pB1[2]);
          const sB0 = projectWorld3D(pB0[0], pB0[1], pB0[2]);
          if (sA0 && sA1 && sB1 && sB0) {
            ctx.beginPath();
            ctx.moveTo(sA0[0], sA0[1]);
            ctx.lineTo(sA1[0], sA1[1]);
            ctx.lineTo(sB1[0], sB1[1]);
            ctx.lineTo(sB0[0], sB0[1]);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
    }

    // Depth-sort rays back-to-front along the active isometric camera azimuth so nearer curves draw cleanly on top
    const sortedRays = [...rays].sort((a, b) => {
      const depthA = -(a.startXY[0] * camera.yawSin + a.startXY[1] * camera.yawCos);
      const depthB = -(b.startXY[0] * camera.yawSin + b.startXY[1] * camera.yawCos);
      return depthA - depthB;
    });

    const strokeAlpha = rays.length > 64 ? 0.72 : rays.length > 16 ? 0.84 : 0.94;
    const baseLineWidth =
      rays.length > 64 ? 1.2 : rays.length > 18 ? 1.55 : rays.length > 4 ? 1.85 : 2.25;
    const violetColor = isDark ? '#a78bfa' : '#7c3aed';

    for (let rIdx = 0; rIdx < sortedRays.length; rIdx++) {
      const ray = sortedRays[rIdx];
      const wps = ray.waypoints;
      if (wps.length < 2) continue;

      const primaryColor = rayParityStrokeColor(ray.parity, isDark);

      // Project all waypoints once for both polyline drawing and pulse animation
      const projected: ({ x: number; y: number; sheetId: number; z: number } | null)[] =
        new Array(wps.length);
      for (let k = 0; k < wps.length; k++) {
        const wp = wps[k];
        const pt = projectWorld3D(wp.pos[0], wp.pos[1], wp.pos[2]);
        projected[k] = pt ? { x: pt[0], y: pt[1], sheetId: wp.sheetId, z: wp.pos[2] } : null;
      }

      // Draw contiguous runs grouped by whether segment is on primary sheet (sheetId === 0)
      // or crossed throat (sheetId > 0 -> Violet / Dashed)
      let segStart = 0;
      while (segStart < wps.length - 1) {
        const segSheet = wps[segStart + 1].sheetId;
        let segEnd = segStart + 1;
        while (segEnd < wps.length - 1 && wps[segEnd + 1].sheetId === segSheet) {
          segEnd++;
        }

        const isThroatSeg = segSheet > 0;
        const segColor = isThroatSeg ? violetColor : primaryColor;

        // Subtle dark halo for crisp contrast over bright grid sheets
        ctx.save();
        ctx.strokeStyle = isDark ? 'rgba(2, 6, 23, 0.55)' : 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = baseLineWidth + 2.0;
        if (isThroatSeg) ctx.setLineDash([6, 4]);
        traceProjectedPath(ctx, projected, segStart, segEnd);
        ctx.stroke();

        // Main colored trajectory stroke
        ctx.strokeStyle = segColor;
        ctx.globalAlpha = strokeAlpha;
        ctx.lineWidth = baseLineWidth;
        traceProjectedPath(ctx, projected, segStart, segEnd);
        ctx.stroke();
        ctx.restore();

        segStart = segEnd;
      }

      // Glowing origin dot at z = +4
      const originPt = projected[0];
      if (originPt) {
        drawGlowDot(ctx, originPt.x, originPt.y, primaryColor, rays.length > 16 ? 2.6 : 3.6, true);
      }

      // Glowing landing dot at z = -4 (or final waypoint)
      const landPt = projected[projected.length - 1];
      if (landPt) {
        const landCol = landPt.sheetId > 0 ? violetColor : primaryColor;
        drawGlowDot(ctx, landPt.x, landPt.y, landCol, rays.length > 16 ? 2.8 : 3.8, false);
      }

      // Inverse Mode: subtle traveling light pulses along converging trajectories
      if (rayMode === 'inverse') {
        const phaseOffset = (rIdx * 0.137) % 1.0;
        const rawT = (pulseTimeSec * 0.55 + phaseOffset) % 1.0;
        const t = pulseDirection === 'down' ? rawT : 1.0 - rawT;
        const pulsePt = sampleProjectedArc(projected, t);
        if (pulsePt) {
          const pulseCol = pulsePt.sheetId > 0 ? violetColor : primaryColor;
          ctx.save();
          ctx.fillStyle = pulseCol;
          ctx.globalAlpha = 0.32;
          ctx.beginPath();
          ctx.arc(pulsePt.x, pulsePt.y, 5.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#ffffff';
          ctx.globalAlpha = 0.95;
          ctx.beginPath();
          ctx.arc(pulsePt.x, pulsePt.y, 2.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 4. Feature 2: Vertical Plumb-Line Probe across all visible planes
  // -------------------------------------------------------------------------
  if (plumbProbe) {
    const [wx, wy] = plumbProbe.worldXY;
    const src = controlToScreenProjected(
      wx,
      wy,
      width,
      height,
      controlCenter,
      orthoScale,
      viewProj
    );
    if (src) {
      let minZOff = Infinity;
      let maxZOff = -Infinity;
      const ringNodes: {
        layerIndex: number;
        x: number;
        y: number;
        active: boolean;
        color: string;
        opacity: number;
      }[] = [];

      for (let i = 0; i < ISO_LAYERS.length; i++) {
        if (visibleLayers[i] === false) continue;
        const zOff = isoLayerZOffsetPx(i, ISO_GAP_CSS_PX, stackOptions);
        if (zOff < minZOff) minZOff = zOff;
        if (zOff > maxZOff) maxZOff = zOff;
        const pt = projectControlPixelToIsoScreen(
          src[0],
          src[1],
          zOff,
          width,
          height,
          scale,
          stackOptions
        );
        const layerSample = plumbProbe.layers[i];
        ringNodes.push({
          layerIndex: i,
          x: pt[0],
          y: pt[1],
          active: layerSample ? layerSample.active : false,
          color: layerColors[i] || ISO_LAYERS[i].color,
          opacity: Math.max(0.2, layerOpacities[i] ?? 1),
        });
      }

      if (ringNodes.length > 0 && Number.isFinite(minZOff) && Number.isFinite(maxZOff)) {
        const botPt = projectControlPixelToIsoScreen(
          src[0],
          src[1],
          minZOff - 6,
          width,
          height,
          scale,
          stackOptions
        );
        const topPt = projectControlPixelToIsoScreen(
          src[0],
          src[1],
          maxZOff + 6,
          width,
          height,
          scale,
          stackOptions
        );

        ctx.save();
        // Outer soft glow beam
        ctx.strokeStyle = plumbPinned
          ? isDark
            ? 'rgba(251, 191, 36, 0.34)'
            : 'rgba(217, 119, 6, 0.28)'
          : isDark
            ? 'rgba(56, 189, 248, 0.28)'
            : 'rgba(2, 132, 199, 0.24)';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(botPt[0], botPt[1]);
        ctx.lineTo(topPt[0], topPt[1]);
        ctx.stroke();

        // Crisp vertical core line
        ctx.strokeStyle = plumbPinned
          ? isDark
            ? 'rgba(254, 240, 138, 0.92)'
            : 'rgba(180, 83, 9, 0.88)'
          : isDark
            ? 'rgba(224, 242, 254, 0.85)'
            : 'rgba(15, 23, 42, 0.72)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(botPt[0], botPt[1]);
        ctx.lineTo(topPt[0], topPt[1]);
        ctx.stroke();

        // Per-layer intersection rings (Bright / Solid Ring if active; Dim / Hollow Dot if empty)
        for (let k = 0; k < ringNodes.length; k++) {
          const node = ringNodes[k];
          ctx.save();
          ctx.globalAlpha = node.opacity;
          if (node.active) {
            // Outer glow
            ctx.fillStyle = node.color;
            ctx.globalAlpha = node.opacity * 0.28;
            ctx.beginPath();
            ctx.arc(node.x, node.y, 7.0, 0, Math.PI * 2);
            ctx.fill();

            // Bright solid ring
            ctx.globalAlpha = node.opacity;
            ctx.fillStyle = node.color;
            ctx.beginPath();
            ctx.arc(node.x, node.y, 4.1, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = isDark ? '#020617' : '#ffffff';
            ctx.lineWidth = 1.2;
            ctx.stroke();

            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(node.x, node.y, 1.4, 0, Math.PI * 2);
            ctx.fill();
          } else {
            // Dim hollow dot
            ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.75)' : 'rgba(248, 250, 252, 0.85)';
            ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(71, 85, 105, 0.45)';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.arc(node.x, node.y, 2.7, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        }

        ctx.restore();
      }
    }
  }

  // Silence unused constant lint if ISO_ORTHO_START_Z/END_Z are referenced only conceptually
  void ISO_ORTHO_START_Z;
  void ISO_ORTHO_END_Z;
}

function traceProjectedPath(
  ctx: CanvasRenderingContext2D,
  projected: ({ x: number; y: number; sheetId: number; z: number } | null)[],
  startIdx: number,
  endIdx: number
): void {
  ctx.beginPath();
  let started = false;
  for (let i = startIdx; i <= endIdx; i++) {
    const p = projected[i];
    if (!p) {
      started = false;
      continue;
    }
    if (!started) {
      ctx.moveTo(p.x, p.y);
      started = true;
    } else {
      ctx.lineTo(p.x, p.y);
    }
  }
}

function drawGlowDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  radius: number,
  isOrigin: boolean
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.28;
  ctx.beginPath();
  ctx.arc(x, y, radius * 2.15, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 0.96;
  ctx.fillStyle = isOrigin ? '#ffffff' : color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = isOrigin ? color : '#ffffff';
  ctx.lineWidth = 1.15;
  ctx.stroke();
  ctx.restore();
}

function sampleWaypointFraction(
  ray: RayTraceResult,
  t: number
): [number, number, number] {
  const wps = ray.waypoints;
  if (wps.length === 0) return [ray.startXY[0], ray.startXY[1], ISO_ORTHO_START_Z];
  if (wps.length === 1) return wps[0].pos;
  const f = Math.max(0, Math.min(1, t)) * (wps.length - 1);
  const idx = Math.min(wps.length - 2, Math.floor(f));
  const frac = f - idx;
  const a = wps[idx].pos;
  const b = wps[idx + 1].pos;
  return [
    a[0] + (b[0] - a[0]) * frac,
    a[1] + (b[1] - a[1]) * frac,
    a[2] + (b[2] - a[2]) * frac,
  ];
}

function sampleProjectedArc(
  projected: ({ x: number; y: number; sheetId: number; z: number } | null)[],
  t: number
): { x: number; y: number; sheetId: number } | null {
  const valid: { x: number; y: number; sheetId: number }[] = [];
  for (let i = 0; i < projected.length; i++) {
    const p = projected[i];
    if (p) valid.push(p);
  }
  if (valid.length < 2) return null;

  let totalLen = 0;
  const segLens: number[] = new Array(valid.length - 1);
  for (let i = 0; i < valid.length - 1; i++) {
    const d = Math.hypot(valid[i + 1].x - valid[i].x, valid[i + 1].y - valid[i].y);
    segLens[i] = d;
    totalLen += d;
  }
  if (totalLen < 1e-4) return valid[0];

  const target = Math.max(0, Math.min(1, t)) * totalLen;
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i];
    if (acc + len >= target || i === segLens.length - 1) {
      const frac = len > 1e-5 ? (target - acc) / len : 0;
      const a = valid[i];
      const b = valid[i + 1];
      return {
        x: a.x + (b.x - a.x) * frac,
        y: a.y + (b.y - a.y) * frac,
        sheetId: b.sheetId,
      };
    }
    acc += len;
  }
  return valid[valid.length - 1];
}
