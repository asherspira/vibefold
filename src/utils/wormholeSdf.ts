// Signed distances for the wormhole throat. Every shape is centered near the
// origin and symmetric across the XY plane — in particular
// f(x, y, -z) = f(x, y, z) — so gluing across R_z = diag(1, 1, -1) maps any
// surface point to a matching surface point while keeping world +Y upright.
// Proportions are multiples of the radius slider and must match sdMouth in
// wormholeShader.ts.
//
// All 28 base primitives and CSG operations are sourced directly from
// `asherspira/sdf-core` (dual-target TS + GLSL ES 3.00 in Y-UP-RH); the
// remaining 6 composite shapes (tetrahedral lobes, step pyramid, pipe joints)
// are composed from `sdf-core` primitives and CSG operations.

import {
  opSubtraction,
  opUnion,
  sdBicone,
  sdBox,
  sdBoxFrame,
  sdCappedCone,
  sdCappedTorus,
  sdCapsule,
  sdCutHollowSphere,
  sdCutSphere,
  sdCylinder,
  sdDeathStar,
  sdFacetedGem,
  sdHemisphere,
  sdHexPrism,
  sdLink,
  sdOctahedron,
  sdPyramid,
  sdRhombicPrism,
  sdRoundCone,
  sdRoundedBox,
  sdRoundedCylinder,
  sdSolidAngle,
  sdSphere,
  sdSpurGear,
  sdStarPrism,
  sdSupertoroid,
  sdTorus,
  sdTriPrism,
  sdTube,
  yUpToZUp,
} from 'sdf-core';
import {
  gluePolyhedronDirection,
  gluePolyhedronPoint,
} from './polyhedra/polyhedronGlue.ts';
import {
  getLoadedPolyhedron,
  getPolyhedronMeta,
  isPolyhedronShape,
  parsePolyhedronShapeName,
  polyhedronShapeName,
  POLYHEDRON_COUNT,
  POLYHEDRON_SHAPE_BASE,
} from './polyhedra/polyhedronLibrary.ts';
import { sdPolyhedronMesh } from './polyhedra/polyhedronSdf.ts';

export type WormholeShapeCategory =
  | 'Core'
  | 'Rings & Arcs'
  | 'Cut Spheres'
  | 'Solids & Prisms'
  | 'Extra Objects';

export const WORMHOLE_SHAPE_CATEGORIES: readonly WormholeShapeCategory[] = [
  'Core',
  'Rings & Arcs',
  'Cut Spheres',
  'Solids & Prisms',
  'Extra Objects',
] as const;

export const WORMHOLE_SHAPES = [
  // Core (0..6)
  {
    id: 0,
    label: 'Sphere',
    category: 'Core' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Round throat. The normal points away from the center.',
  },
  {
    id: 1,
    label: 'Cuboid',
    category: 'Core' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Rectangular box. The normal is constant on each face.',
  },
  {
    id: 2,
    label: 'Cylinder',
    category: 'Core' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Capped cylinder along Y.',
  },
  {
    id: 3,
    label: 'Torus',
    category: 'Core' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Ring with the hole facing the default view. The hole is outside the throat.',
  },
  {
    id: 4,
    label: 'Octahedron',
    category: 'Core' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Regular octahedron, eight triangular faces.',
  },
  {
    id: 5,
    label: 'Cone',
    category: 'Core' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Double cone, symmetric across both the XY and XZ planes.',
  },
  {
    id: 6,
    label: 'Tetrahedral',
    category: 'Core' as WormholeShapeCategory,
    centrosymmetric: false,
    title: '3D equipotential surface of four separate teardrop lobes with tetrahedral symmetry.',
  },

  // Rings, tubes and arcs (7..9)
  {
    id: 7,
    label: 'Tube / Washer',
    category: 'Rings & Arcs' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Exact hollow cylinder / flat washer ring with bore along Z.',
  },
  {
    id: 8,
    label: 'Capped Torus',
    category: 'Rings & Arcs' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Exact open C-ring arc with rounded caps and hole along Z.',
  },
  {
    id: 9,
    label: 'Chain Link',
    category: 'Rings & Arcs' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Exact elongated oval stadium ring link with hole along Z.',
  },

  // Half and cut spheres (10..14)
  {
    id: 10,
    label: 'Hemisphere',
    category: 'Cut Spheres' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Exact upper half-sphere with a crisp horizontal cut plane.',
  },
  {
    id: 11,
    label: 'Cut Sphere',
    category: 'Cut Spheres' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Exact spherical dome cap sliced horizontally above the equator.',
  },
  {
    id: 12,
    label: 'Hollow Bowl',
    category: 'Cut Spheres' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Exact cut hollow spherical shell forming an upward-opening bowl.',
  },
  {
    id: 13,
    label: 'Death Star',
    category: 'Cut Spheres' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Exact boolean sphere minus offset sphere crater along +X.',
  },
  {
    id: 14,
    label: 'Solid Angle',
    category: 'Cut Spheres' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Exact spherical cone sector (ice-cream wedge) along +Y.',
  },

  // Revolved solids, boxes, prisms and pyramids (15..25)
  {
    id: 15,
    label: 'Capsule',
    category: 'Solids & Prisms' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Exact vertical pill / capsule with hemispherical end caps.',
  },
  {
    id: 16,
    label: 'Round Cone',
    category: 'Solids & Prisms' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Exact smooth tapered cone joining a broad base ball to a smaller top ball.',
  },
  {
    id: 17,
    label: 'Capped Cone',
    category: 'Solids & Prisms' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Exact flat-capped conical frustum along Y.',
  },
  {
    id: 18,
    label: 'Rounded Cyl',
    category: 'Solids & Prisms' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Exact cylinder with filleted top and bottom edges along Y.',
  },
  {
    id: 19,
    label: 'Round Box',
    category: 'Solids & Prisms' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Exact beveled cuboid matching Blender Round Cube.',
  },
  {
    id: 20,
    label: 'Box Frame',
    category: 'Solids & Prisms' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Exact hollow wireframe cube with solid square edge bars.',
  },
  {
    id: 21,
    label: 'Hex Prism',
    category: 'Solids & Prisms' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Exact regular hexagonal prism extruded symmetrically along Z.',
  },
  {
    id: 22,
    label: 'Tri Prism',
    category: 'Solids & Prisms' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Exact equilateral triangular prism extruded along Z.',
  },
  {
    id: 23,
    label: 'Rhombic Prism',
    category: 'Solids & Prisms' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Exact filleted diamond / rhombic prism extruded along Z.',
  },
  {
    id: 24,
    label: 'Star Prism',
    category: 'Solids & Prisms' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Exact 5-pointed star prism extruded along Z.',
  },
  {
    id: 25,
    label: 'Square Pyramid',
    category: 'Solids & Prisms' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Exact four-sided square-base pyramid with apex along +Y.',
  },

  // Blender Extra Objects shapes (26..33)
  {
    id: 26,
    label: 'Supertoroid',
    category: 'Extra Objects' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Squircle super-torus with rounded-square outline and cross-section along Z.',
  },
  {
    id: 27,
    label: 'Faceted Gem',
    category: 'Extra Objects' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Octagonal brilliant-cut diamond with flat table, crown, girdle, and pavilion.',
  },
  {
    id: 28,
    label: 'Step Pyramid',
    category: 'Extra Objects' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Five-tier ziggurat step pyramid stacked along Y.',
  },
  {
    id: 29,
    label: 'Pipe Elbow',
    category: 'Extra Objects' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Hollow 90-degree pipe elbow joint kept in the XY plane.',
  },
  {
    id: 30,
    label: 'Pipe T-Joint',
    category: 'Extra Objects' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Hollow three-way T-junction pipe kept in the XY plane.',
  },
  {
    id: 31,
    label: 'Pipe Y-Joint',
    category: 'Extra Objects' as WormholeShapeCategory,
    centrosymmetric: false,
    title: 'Hollow symmetric Y-branch pipe joint kept in the XY plane.',
  },
  {
    id: 32,
    label: 'Pipe Cross',
    category: 'Extra Objects' as WormholeShapeCategory,
    centrosymmetric: true,
    title: 'Hollow four-way cross pipe manifold kept in the XY plane.',
  },
  {
    id: 33,
    label: 'Gear',
    category: 'Extra Objects' as WormholeShapeCategory,
    centrosymmetric: true,
    title: '10-tooth spur gear with trapezoidal teeth and central bore along Z.',
  },
] as const;

export type WormholeShapeId = number;

export type WormholeShapeName = string;

export const MAX_WORMHOLE_SHAPE_ID = WORMHOLE_SHAPES[WORMHOLE_SHAPES.length - 1].id;
export const MAX_POLYHEDRON_SHAPE_ID = POLYHEDRON_SHAPE_BASE + POLYHEDRON_COUNT - 1;

const SHAPE_NAME_BY_ID: Record<WormholeShapeId, WormholeShapeName> = {
  0: 'sphere',
  1: 'cuboid',
  2: 'cylinder',
  3: 'torus',
  4: 'octahedron',
  5: 'cone',
  6: 'tetrahedral',
  7: 'tube / washer',
  8: 'capped torus',
  9: 'chain link',
  10: 'hemisphere',
  11: 'cut sphere',
  12: 'hollow bowl',
  13: 'death star',
  14: 'solid angle',
  15: 'capsule',
  16: 'round cone',
  17: 'capped cone',
  18: 'rounded cyl',
  19: 'round box',
  20: 'box frame',
  21: 'hex prism',
  22: 'tri prism',
  23: 'rhombic prism',
  24: 'star prism',
  25: 'square pyramid',
  26: 'supertoroid',
  27: 'faceted gem',
  28: 'step pyramid',
  29: 'pipe elbow',
  30: 'pipe t-joint',
  31: 'pipe y-joint',
  32: 'pipe cross',
  33: 'gear',
};

const SHAPE_ID_BY_NAME: Record<string, WormholeShapeId> = {
  sphere: 0,
  cuboid: 1,
  cube: 1,
  box: 1,
  cylinder: 2,
  torus: 3,
  ring: 3,
  octahedron: 4,
  cone: 5,
  'double-cone': 5,
  'double cone': 5,
  tetrahedral: 6,
  tetrahedron: 6,
  tetra: 6,
  'tetra-lobes': 6,
  teardrop: 6,
  equipotential: 6,
  tube: 7,
  washer: 7,
  'hollow cylinder': 7,
  'tube / washer': 7,
  'capped torus': 8,
  'capped-torus': 8,
  'open ring': 8,
  arc: 8,
  'chain link': 9,
  'chain-link': 9,
  link: 9,
  hemisphere: 10,
  'half sphere': 10,
  'cut sphere': 11,
  'cut-sphere': 11,
  dome: 11,
  'hollow bowl': 12,
  'cut hollow sphere': 12,
  bowl: 12,
  'death star': 13,
  'death-star': 13,
  'boolean bowl': 13,
  'solid angle': 14,
  'solid-angle': 14,
  'cone sector': 14,
  capsule: 15,
  pill: 15,
  'round cone': 16,
  'round-cone': 16,
  'capped cone': 17,
  'capped-cone': 17,
  frustum: 17,
  'rounded cyl': 18,
  'rounded cylinder': 18,
  'rounded-cylinder': 18,
  'round box': 19,
  'round-box': 19,
  'round cube': 19,
  'box frame': 20,
  'box-frame': 20,
  wireframe: 20,
  'hex prism': 21,
  'hex-prism': 21,
  'hexagonal prism': 21,
  'tri prism': 22,
  'tri-prism': 22,
  'triangular prism': 22,
  'rhombic prism': 23,
  'rhombic-prism': 23,
  rhombus: 23,
  'star prism': 24,
  'star-prism': 24,
  star: 24,
  'square pyramid': 25,
  'square-pyramid': 25,
  pyramid: 25,
  supertoroid: 26,
  'super-toroid': 26,
  'faceted gem': 27,
  'faceted-gem': 27,
  gem: 27,
  diamond: 27,
  'step pyramid': 28,
  'step-pyramid': 28,
  ziggurat: 28,
  'pipe elbow': 29,
  'pipe-elbow': 29,
  elbow: 29,
  'pipe t-joint': 30,
  'pipe-t-joint': 30,
  'pipe t': 30,
  'pipe y-joint': 31,
  'pipe-y-joint': 31,
  'pipe y': 31,
  'pipe cross': 32,
  'pipe-cross': 32,
  'pipe joint': 30,
  gear: 33,
  cog: 33,
};

export function wormholeShapeIdToName(id: WormholeShapeId): WormholeShapeName {
  const poly = polyhedronShapeName(id);
  if (poly) return poly;
  return SHAPE_NAME_BY_ID[id as keyof typeof SHAPE_NAME_BY_ID] ?? 'sphere';
}

function isKnownShapeId(n: number): boolean {
  return (
    Number.isInteger(n) &&
    ((n >= 0 && n <= MAX_WORMHOLE_SHAPE_ID) || isPolyhedronShape(n))
  );
}

/**
 * Parses a wormhole shape from either a human-readable name (e.g. "torus", "Gear"),
 * a polyhedron name (`poly:<slug>`), or a numeric ID. Returns null if unrecognized.
 * Polyhedron slugs keep their original casing.
 */
export function parseWormholeShape(value: unknown): WormholeShapeId | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const poly = parsePolyhedronShapeName(trimmed);
    if (poly !== null) return poly;
    const normalized = trimmed.toLowerCase();
    if (normalized in SHAPE_ID_BY_NAME) {
      return SHAPE_ID_BY_NAME[normalized];
    }
    if (/^\d+$/.test(normalized)) {
      const n = Number(normalized);
      if (isKnownShapeId(n)) {
        return n;
      }
    }
    return null;
  }
  if (typeof value === 'number' && isKnownShapeId(value)) {
    return value;
  }
  return null;
}

// Regular tetrahedron unit axes aligned so both the XY plane (z -> -z) and YZ plane (x -> -x)
// are exact mirror symmetry planes, preserving R_z portal gluing while keeping all 6 pairwise
// dot products equal to -1/3 (exact 109.4712° tetrahedral symmetry).
const TETRA_S23 = 0.816496580927726; // sqrt(2/3)
const TETRA_S13 = 0.5773502691896257; // sqrt(1/3)

export const TETRA_LOBE_AXES: readonly (readonly [number, number, number])[] = [
  [TETRA_S23, TETRA_S13, 0],
  [-TETRA_S23, TETRA_S13, 0],
  [0, -TETRA_S13, TETRA_S23],
  [0, -TETRA_S13, -TETRA_S23],
];

// Single teardrop lobe delegated directly to sdf-core's `sdRoundCone` along unit axis (vx, vy, vz).
function sdTetraLobe(
  px: number,
  py: number,
  pz: number,
  vx: number,
  vy: number,
  vz: number,
  y1: number,
  y2: number,
  r1: number,
  r2: number
): number {
  const proj = px * vx + py * vy + pz * vz;
  const rx = px - proj * vx;
  const ry = py - proj * vy;
  const rz = pz - proj * vz;
  const rho = Math.hypot(rx, ry, rz);
  const midY = 0.5 * (y1 + y2);
  return sdRoundCone([rho, proj - midY, 0], r1, r2, y2 - y1);
}

// 6. 3D equipotential surface sum_k exp(-beta * d_k(p)) = 1 of four separate teardrop lobes
// arranged with exact tetrahedral symmetry around the origin. Log-sum-exp guarantees
// strict 1-Lipschitz distance (|grad f| <= 1 everywhere) and C^infinity smooth gravity
// across the Voronoi symmetry planes between lobes.
function sdTetraEquipotential(px: number, py: number, pz: number, radius: number): number {
  const y1 = 0.30 * radius;
  const y2 = 0.98 * radius;
  const r1 = 0.045 * radius;
  const r2 = 0.43 * radius;
  const beta = 14.0 / radius;

  const d0 = sdTetraLobe(px, py, pz, TETRA_S23, TETRA_S13, 0, y1, y2, r1, r2);
  const d1 = sdTetraLobe(px, py, pz, -TETRA_S23, TETRA_S13, 0, y1, y2, r1, r2);
  const d2 = sdTetraLobe(px, py, pz, 0, -TETRA_S13, TETRA_S23, y1, y2, r1, r2);
  const d3 = sdTetraLobe(px, py, pz, 0, -TETRA_S13, -TETRA_S23, y1, y2, r1, r2);

  const m = Math.min(d0, d1, d2, d3);
  const sum =
    Math.exp(-beta * (d0 - m)) +
    Math.exp(-beta * (d1 - m)) +
    Math.exp(-beta * (d2 - m)) +
    Math.exp(-beta * (d3 - m));
  return m - Math.log(sum) / beta;
}

// 28. Step pyramid / 5-tier ziggurat composed from sdf-core `sdBox` + `opUnion`.
function sdStepPyramid(px: number, py: number, pz: number, r: number): number {
  const hStep = 0.16 * r;
  const baseY = -0.8 * r;
  let d = Infinity;
  for (let i = 0; i < 5; i++) {
    const w = (1.15 - i * 0.2) * r;
    const cy = baseY + (2 * i + 1) * hStep;
    d = opUnion(d, sdBox([px, py - cy, pz], [w, hStep, w]));
  }
  return d;
}

// Helper: exact capped cylinder segment lying in the XY plane (z=0), delegated to sdf-core `sdCylinder`.
function sdCappedCylSegmentXY(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  rad: number
): number {
  const bax = bx - ax;
  const bay = by - ay;
  const len = Math.hypot(bax, bay);
  if (len < 1e-6) return sdSphere([px - ax, py - ay, pz], rad);
  const ux = bax / len;
  const uy = bay / len;
  const halfLen = len * 0.5;
  const mx = px - (ax + bx) * 0.5;
  const my = py - (ay + by) * 0.5;
  const axial = mx * ux + my * uy;
  const perpXY = mx * -uy + my * ux;
  return sdCylinder([perpXY, axial, pz], rad, halfLen);
}

// 29. Hollow pipe elbow (90-degree L-joint in XY plane, composed via sdf-core)
function sdPipeElbowXY(px: number, py: number, pz: number, r: number): number {
  const L = 1.2 * r;
  const rOut = 0.42 * r;
  const rIn = 0.27 * r;
  const ext = 0.2 * r;
  const ox = px + 0.25 * r;
  const oy = py + 0.25 * r;
  const outer = opUnion(
    opUnion(
      sdCappedCylSegmentXY(ox, oy, pz, -L, 0, 0, 0, rOut),
      sdCappedCylSegmentXY(ox, oy, pz, 0, 0, 0, L, rOut)
    ),
    sdSphere([ox, oy, pz], rOut)
  );
  const inner = opUnion(
    opUnion(
      sdCappedCylSegmentXY(ox, oy, pz, -L - ext, 0, 0, 0, rIn),
      sdCappedCylSegmentXY(ox, oy, pz, 0, 0, 0, L + ext, rIn)
    ),
    sdSphere([ox, oy, pz], rIn)
  );
  return opSubtraction(outer, inner);
}

// 30. Hollow pipe T-joint (in XY plane, composed via sdf-core)
function sdPipeTeeXY(px: number, py: number, pz: number, r: number): number {
  const L = 1.2 * r;
  const rOut = 0.40 * r;
  const rIn = 0.25 * r;
  const ext = 0.2 * r;
  const oy = py + 0.22 * r;
  const outer = opUnion(
    sdCappedCylSegmentXY(px, oy, pz, -L, 0, L, 0, rOut),
    sdCappedCylSegmentXY(px, oy, pz, 0, 0, 0, L, rOut)
  );
  const inner = opUnion(
    sdCappedCylSegmentXY(px, oy, pz, -L - ext, 0, L + ext, 0, rIn),
    sdCappedCylSegmentXY(px, oy, pz, 0, 0, 0, L + ext, rIn)
  );
  return opSubtraction(outer, inner);
}

// 31. Hollow pipe Y-joint (in XY plane, composed via sdf-core)
function sdPipeYXY(px: number, py: number, pz: number, r: number): number {
  const L = 1.18 * r;
  const rOut = 0.38 * r;
  const rIn = 0.23 * r;
  const ext = 0.2 * r;
  const c45 = 0.7071067811865476;
  const outer = opUnion(
    opUnion(
      sdCappedCylSegmentXY(px, py, pz, 0, -L, 0, 0, rOut),
      sdCappedCylSegmentXY(px, py, pz, 0, 0, L * c45, L * c45, rOut)
    ),
    opUnion(
      sdCappedCylSegmentXY(px, py, pz, 0, 0, -L * c45, L * c45, rOut),
      sdSphere([px, py, pz], rOut)
    )
  );
  const inner = opUnion(
    opUnion(
      sdCappedCylSegmentXY(px, py, pz, 0, -L - ext, 0, 0, rIn),
      sdCappedCylSegmentXY(px, py, pz, 0, 0, (L + ext) * c45, (L + ext) * c45, rIn)
    ),
    opUnion(
      sdCappedCylSegmentXY(px, py, pz, 0, 0, -(L + ext) * c45, (L + ext) * c45, rIn),
      sdSphere([px, py, pz], rIn)
    )
  );
  return opSubtraction(outer, inner);
}

// 32. Hollow pipe cross (4-way junction in XY plane, composed via sdf-core)
function sdPipeCrossXY(px: number, py: number, pz: number, r: number): number {
  const L = 1.2 * r;
  const rOut = 0.38 * r;
  const rIn = 0.23 * r;
  const ext = 0.2 * r;
  const outer = opUnion(
    sdCappedCylSegmentXY(px, py, pz, -L, 0, L, 0, rOut),
    sdCappedCylSegmentXY(px, py, pz, 0, -L, 0, L, rOut)
  );
  const inner = opUnion(
    sdCappedCylSegmentXY(px, py, pz, -L - ext, 0, L + ext, 0, rIn),
    sdCappedCylSegmentXY(px, py, pz, 0, -L - ext, 0, L + ext, rIn)
  );
  return opSubtraction(outer, inner);
}

export type ShapeScale = readonly [number, number, number];

export const DEFAULT_SHAPE_SCALE: [number, number, number] = [1, 1, 1];

export function wormholeSdf(
  shape: number,
  x: number,
  y: number,
  z: number,
  radius: number,
  scale: ShapeScale = DEFAULT_SHAPE_SCALE
): number {
  const r = Math.max(radius, 1e-4);
  const sx = Math.max(scale[0], 0.05);
  const sy = Math.max(scale[1], 0.05);
  const sz = Math.max(scale[2], 0.05);
  if (shape === 1) return sdBox([x, y, z], [1.2 * r * sx, 0.72 * r * sy, 0.9 * r * sz]);
  const qx = x / sx;
  const qy = y / sy;
  const qz = z / sz;
  const q: readonly [number, number, number] = [qx, qy, qz];
  const sMin = Math.min(sx, sy, sz);
  if (isPolyhedronShape(shape)) {
    const mesh = getLoadedPolyhedron(shape);
    if (!mesh) {
      return sMin * (Math.hypot(qx, qy, qz) - r);
    }
    const toMesh = mesh.circumradius / r;
    const dist = sdPolyhedronMesh(mesh, qx * toMesh, qy * toMesh, qz * toMesh);
    return sMin * dist * (r / mesh.circumradius);
  }
  switch (shape) {
    case 2:
      return sMin * sdCylinder(q, 0.85 * r, 1.45 * r);
    case 3:
      // Rotate Y-axis torus from sdf-core to Z-axis hole via proper rotation yUpToZUp(q) = [qx, -qz, qy]
      return sMin * sdTorus(yUpToZUp(q), r, 0.36 * r);
    case 4:
      return sMin * sdOctahedron(q, 1.55 * r);
    case 5:
      return sMin * sdBicone(q, r, 1.5 * r);
    case 6:
      return sMin * sdTetraEquipotential(qx, qy, qz, r);
    case 7:
      // sdf-core sdTube uses (innerRadius, outerRadius, halfHeight) along Y -> map bore to Z
      return sMin * sdTube(yUpToZUp(q), 0.77 * r, 1.13 * r, 0.42 * r);
    case 8:
      // sdf-core sdCappedTorus lies in XZ symmetric about +Z -> map hole to Z, arc symmetric about +Y
      return sMin * sdCappedTorus(yUpToZUp(q), r, 0.32 * r, 2.15);
    case 9:
      return sMin * sdLink(q, 0.48 * r, 0.72 * r, 0.28 * r);
    case 10:
      // sdf-core sdHemisphere centers internally by +0.5*radius (+0.575r); -0.225r keeps exact +0.35r placement
      return sMin * sdHemisphere([qx, qy - 0.225 * r, qz], 1.15 * r);
    case 11:
      return sMin * sdCutSphere([qx, qy + 0.62 * r, qz], 1.15 * r, 0.28 * r);
    case 12:
      return sMin * sdCutHollowSphere([qx, qy - 0.15 * r, qz], 1.1 * r, 0.16 * r, 0.14 * r);
    case 13:
      // sdf-core sdDeathStar places crater along +Y -> +90 deg Z rotation [-qy, qx, qz] aligns crater along +X
      return sMin * sdDeathStar([-qy, qx, qz], 1.1 * r, 0.85 * r, 0.95 * r);
    case 14:
      return sMin * sdSolidAngle([qx, qy + 0.58 * r, qz], 1.35 * r, 0.65);
    case 15:
      return sMin * sdCapsule(q, 0.85 * r, 0.55 * r);
    case 16:
      return sMin * sdRoundCone(q, 0.72 * r, 0.28 * r, 1.5 * r);
    case 17:
      return sMin * sdCappedCone(q, 1.05 * r, 0.95 * r, 0.42 * r);
    case 18:
      return sMin * sdRoundedCylinder(q, 0.9 * r, 0.25 * r, 1.15 * r);
    case 19:
      return sMin * sdRoundedBox(q, [1.15 * r, 0.85 * r, 0.95 * r], 0.28 * r);
    case 20:
      return sMin * sdBoxFrame(q, [1.05 * r, 1.05 * r, 1.05 * r], 0.18 * r);
    case 21:
      // sdf-core sdHexPrism extrudes along Y -> map extrusion axis to Z
      return sMin * sdHexPrism(yUpToZUp(q), 0.98 * r, 0.72 * r);
    case 22:
      // sdf-core sdTriPrism extrudes along Y with apex +Z -> map extrusion to Z with apex +Y
      return sMin * sdTriPrism(yUpToZUp(q), 1.15 * r, 0.72 * r);
    case 23:
      // sdf-core sdRhombicPrism extrudes along Y -> map extrusion axis to Z
      return sMin * sdRhombicPrism(yUpToZUp(q), 1.2 * r, 0.75 * r, 0.62 * r, 0.08 * r);
    case 24:
      // sdf-core sdStarPrism extrudes along Y with first tip +Z -> map extrusion to Z with first tip +Y
      return sMin * sdStarPrism(yUpToZUp(q), 1.18 * r, 5, 3.15, 0.62 * r);
    case 25: {
      // sdf-core sdPyramid centers base at -0.5*height (with exact under-base & interior fixes);
      // shifting by -0.08*height preserves our -0.42*height vertical alignment.
      const h = 1.8 * 0.95 * r;
      return sMin * sdPyramid([qx, qy - 0.08 * h, qz], 0.9 * r, h);
    }
    case 26:
      // sdf-core sdSupertoroid has hole along Y -> map hole to Z
      return sMin * sdSupertoroid(yUpToZUp(q), 0.98 * r, 0.36 * r, 0.55, 0.55);
    case 27:
      // sdf-core sdFacetedGem centers bounding box at y=0 (girdle at +0.27r); +0.52r aligns girdle to -0.25r
      return sMin * sdFacetedGem([qx, qy + 0.52 * r, qz], 1.05 * r, 0.58 * r, 0.38 * r, 0.92 * r, 8);
    case 28:
      return sMin * sdStepPyramid(qx, qy, qz, r);
    case 29:
      return sMin * sdPipeElbowXY(qx, qy, qz, r);
    case 30:
      return sMin * sdPipeTeeXY(qx, qy, qz, r);
    case 31:
      return sMin * sdPipeYXY(qx, qy, qz, r);
    case 32:
      return sMin * sdPipeCrossXY(qx, qy, qz, r);
    case 33:
      // sdf-core sdSpurGear extrudes along Y with tooth 0 along +Z -> proper rotation [-qy, -qz, qx] extrudes along Z with tooth 0 along +X
      return sMin * sdSpurGear([-qy, -qz, qx], 0.74 * r, 1.06 * r, 0.30 * r, 10, 0.18, 0.07, 0.28 * r);
    default:
      return sMin * sdSphere(q, r);
  }
}

export function wormholeNormalInto(
  shape: number,
  x: number,
  y: number,
  z: number,
  radius: number,
  scale: ShapeScale,
  out: [number, number, number]
): void {
  const sx = Math.max(scale[0], 0.05);
  const sy = Math.max(scale[1], 0.05);
  const sz = Math.max(scale[2], 0.05);
  if (shape === 0) {
    const gx = x / (sx * sx);
    const gy = y / (sy * sy);
    const gz = z / (sz * sz);
    const glen = Math.hypot(gx, gy, gz);
    if (glen > 1e-8) {
      out[0] = gx / glen;
      out[1] = gy / glen;
      out[2] = gz / glen;
    } else {
      out[0] = 0;
      out[1] = 0;
      out[2] = 1;
    }
    return;
  }
  const sMin = Math.min(sx, sy, sz);
  const e = Math.max(radius * sMin * 1.5e-3, 1e-4);
  const f1 = wormholeSdf(shape, x + e, y - e, z - e, radius, scale);
  const f2 = wormholeSdf(shape, x - e, y - e, z + e, radius, scale);
  const f3 = wormholeSdf(shape, x - e, y + e, z - e, radius, scale);
  const f4 = wormholeSdf(shape, x + e, y + e, z + e, radius, scale);
  const dx = f1 - f2 - f3 + f4;
  const dy = -f1 - f2 + f3 + f4;
  const dz = -f1 + f2 - f3 + f4;
  const glen = Math.hypot(dx, dy, dz);
  if (glen > 1e-8) {
    out[0] = dx / glen;
    out[1] = dy / glen;
    out[2] = dz / glen;
    return;
  }
  const plen = Math.hypot(x, y, z);
  if (plen > 1e-8) {
    out[0] = x / plen;
    out[1] = y / plen;
    out[2] = z / plen;
    return;
  }
  out[0] = 0;
  out[1] = 0;
  out[2] = 1;
}

export function wormholeNormal(
  shape: number,
  x: number,
  y: number,
  z: number,
  radius: number,
  scale: ShapeScale = DEFAULT_SHAPE_SCALE
): [number, number, number] {
  const out: [number, number, number] = [0, 0, 1];
  wormholeNormalInto(shape, x, y, z, radius, scale, out);
  return out;
}

/**
 * Maps a ray or camera direction across the throat surface with outward unit
 * normal (nx, ny, nz) using the orientation-preserving SO(3) transition
 * T(d) = R_z * reflect(d, n), where R_z = diag(1, 1, -1).
 */
export function glueDirectionThroughThroat(
  dx: number,
  dy: number,
  dz: number,
  nx: number,
  ny: number,
  nz: number,
  shape?: number,
  px?: number,
  py?: number,
  pz?: number
): [number, number, number] {
  if (shape !== undefined && isPolyhedronShape(shape)) {
    const meta = getPolyhedronMeta(shape);
    const mesh = getLoadedPolyhedron(shape);
    const mode = mesh?.glueMode ?? meta?.glueMode ?? 'approximate';
    return gluePolyhedronDirection(
      mesh,
      mode,
      px ?? 0,
      py ?? 0,
      pz ?? 0,
      dx,
      dy,
      dz,
      nx,
      ny,
      nz
    );
  }
  const dn = dx * nx + dy * ny + dz * nz;
  const rx = dx - 2 * dn * nx;
  const ry = dy - 2 * dn * ny;
  const rz = -(dz - 2 * dn * nz);
  const len = Math.hypot(rx, ry, rz);
  if (len > 1e-8) return [rx / len, ry / len, rz / len];
  return [nx, ny, -nz];
}

/**
 * Exact unit quaternion [x, y, z, w] for the SO(3) throat transition
 * T(v) = R_z * reflect(v, n). Since reflect(v, n) = n v n and R_z(w) = k w k,
 * T(v) = (k n) v (k n)^(-1), giving q = (ny, -nx, 0, nz) (sign-flipped so w >= 0).
 */
export function throatTransitionQuaternion(
  nx: number,
  ny: number,
  nz: number
): [number, number, number, number] {
  const nLen = Math.hypot(nx, ny, nz);
  const ux = nLen > 1e-8 ? nx / nLen : 0;
  const uy = nLen > 1e-8 ? ny / nLen : 0;
  const uz = nLen > 1e-8 ? nz / nLen : 1;
  if (uz < 0) {
    return [-uy, ux, 0, -uz];
  }
  return [uy, -ux, 0, uz];
}

/**
 * Closest point on the throat, then its R_z-reflected portal point (x, y, -z),
 * pushed just outside. `normal` is the outward normal at the entry point, for
 * the ray gluing.
 */
export function throatCrossing(
  x: number,
  y: number,
  z: number,
  shape: number,
  radius: number,
  scale: ShapeScale = DEFAULT_SHAPE_SCALE
): { exitX: number; exitY: number; exitZ: number; nx: number; ny: number; nz: number } {
  const r = Math.max(radius, 1e-4);
  const sMin = Math.min(Math.max(scale[0], 0.05), Math.max(scale[1], 0.05), Math.max(scale[2], 0.05));
  const effR = Math.max(r * sMin, 1e-4);
  let sx = x;
  let sy = y;
  let sz = z;
  let sn = wormholeNormal(shape, sx, sy, sz, r, scale);
  for (let i = 0; i < 6; i++) {
    const f = wormholeSdf(shape, sx, sy, sz, r, scale);
    sn = wormholeNormal(shape, sx, sy, sz, r, scale);
    if (Math.abs(f) < effR * 1e-3) break;
    sx -= sn[0] * f;
    sy -= sn[1] * f;
    sz -= sn[2] * f;
  }
  let ex = sx;
  let ey = sy;
  let ez = -sz;
  if (isPolyhedronShape(shape)) {
    const meta = getPolyhedronMeta(shape);
    const mesh = getLoadedPolyhedron(shape);
    const mapped = gluePolyhedronPoint(mesh, mesh?.glueMode ?? meta?.glueMode ?? 'approximate', sx, sy, sz);
    ex = mapped[0];
    ey = mapped[1];
    ez = mapped[2];
  }
  for (let i = 0; i < 5; i++) {
    const ef = wormholeSdf(shape, ex, ey, ez, r, scale);
    if (ef > effR * 0.12) break;
    const en = wormholeNormal(shape, ex, ey, ez, r, scale);
    const push = effR * 0.12 - ef + effR * 0.03;
    ex += en[0] * push;
    ey += en[1] * push;
    ez += en[2] * push;
  }
  return { exitX: ex, exitY: ey, exitZ: ez, nx: sn[0], ny: sn[1], nz: sn[2] };
}

/**
 * Maps a mouth-local hit point and incoming direction across the throat.
 * Core shapes and mirror-xy / approximate polyhedra use R_z. Radial-star
 * polyhedra remap the point through r(d) and, by default, the Jacobian.
 */
export function glueMouthLocal(
  shape: number,
  hitX: number,
  hitY: number,
  hitZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  nx: number,
  ny: number,
  nz: number
): { exitX: number; exitY: number; exitZ: number; dirX: number; dirY: number; dirZ: number } {
  if (isPolyhedronShape(shape)) {
    const meta = getPolyhedronMeta(shape);
    const mesh = getLoadedPolyhedron(shape);
    const mode = mesh?.glueMode ?? meta?.glueMode ?? 'approximate';
    const mapped = gluePolyhedronPoint(mesh, mode, hitX, hitY, hitZ);
    const dir = gluePolyhedronDirection(mesh, mode, hitX, hitY, hitZ, dirX, dirY, dirZ, nx, ny, nz);
    return {
      exitX: mapped[0],
      exitY: mapped[1],
      exitZ: mapped[2],
      dirX: dir[0],
      dirY: dir[1],
      dirZ: dir[2],
    };
  }
  const dir = glueDirectionThroughThroat(dirX, dirY, dirZ, nx, ny, nz);
  return {
    exitX: hitX,
    exitY: hitY,
    exitZ: -hitZ,
    dirX: dir[0],
    dirY: dir[1],
    dirZ: dir[2],
  };
}
