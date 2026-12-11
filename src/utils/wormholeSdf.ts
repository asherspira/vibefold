// Signed distances for the wormhole throat. Every shape is centered near the
// origin and symmetric across the XY plane — in particular
// f(x, y, -z) = f(x, y, z) — so gluing across R_z = diag(1, 1, -1) maps any
// surface point to a matching surface point while keeping world +Y upright.
// Proportions are multiples of the radius slider and must match sdMouth in
// wormholeShader.ts.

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

export type WormholeShapeId = (typeof WORMHOLE_SHAPES)[number]['id'];

export type WormholeShapeName = Lowercase<(typeof WORMHOLE_SHAPES)[number]['label']>;

export const MAX_WORMHOLE_SHAPE_ID = WORMHOLE_SHAPES[WORMHOLE_SHAPES.length - 1].id;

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
  return SHAPE_NAME_BY_ID[id] ?? 'sphere';
}

/**
 * Parses a wormhole shape from either a human-readable name (e.g. "torus", "Gear")
 * or a numeric ID (0..33). Returns null if the value is not a recognized shape.
 */
export function parseWormholeShape(value: unknown): WormholeShapeId | null {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized in SHAPE_ID_BY_NAME) {
      return SHAPE_ID_BY_NAME[normalized];
    }
    if (/^\d+$/.test(normalized)) {
      const n = Number(normalized);
      if (Number.isInteger(n) && n >= 0 && n <= MAX_WORMHOLE_SHAPE_ID) {
        return n as WormholeShapeId;
      }
    }
    return null;
  }
  if (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_WORMHOLE_SHAPE_ID
  ) {
    return value as WormholeShapeId;
  }
  return null;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function glslMod(x: number, y: number): number {
  return x - y * Math.floor(x / y);
}

function sd2(dx: number, dy: number): number {
  return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
}

function sd3(dx: number, dy: number, dz: number): number {
  return (
    Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) +
    Math.min(Math.max(dx, Math.max(dy, dz)), 0)
  );
}

function sdBox(px: number, py: number, pz: number, bx: number, by: number, bz: number): number {
  return sd3(Math.abs(px) - bx, Math.abs(py) - by, Math.abs(pz) - bz);
}

function sdCappedCylinder(px: number, py: number, pz: number, height: number, radius: number): number {
  return sd2(Math.hypot(px, pz) - radius, Math.abs(py) - height);
}

// Hole along Z, so the default camera (looking down Z) sees the ring.
function sdTorus(px: number, py: number, pz: number, major: number, minor: number): number {
  return Math.hypot(Math.hypot(px, py) - major, pz) - minor;
}

function sdOctahedron(px: number, py: number, pz: number, size: number): number {
  const ax = Math.abs(px);
  const ay = Math.abs(py);
  const az = Math.abs(pz);
  const m = ax + ay + az - size;
  let qx = ax;
  let qy = ay;
  let qz = az;
  if (3 * ax < m) {
    qx = ax;
    qy = ay;
    qz = az;
  } else if (3 * ay < m) {
    qx = ay;
    qy = az;
    qz = ax;
  } else if (3 * az < m) {
    qx = az;
    qy = ax;
    qz = ay;
  } else {
    return m * 0.57735026919;
  }
  const k = clamp(0.5 * (qz - qy + size), 0, size);
  return Math.hypot(qx, qy - size + k, qz - k);
}

function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const denom = abx * abx + aby * aby;
  const t = denom > 0 ? clamp(((px - ax) * abx + (py - ay) * aby) / denom, 0, 1) : 0;
  return Math.hypot(px - ax - abx * t, py - ay - aby * t);
}

// Solid of revolution of the two slanted sides. Apexes at y = ±height, equator radius `radius`.
function sdBicone(px: number, py: number, pz: number, height: number, radius: number): number {
  const rho = Math.hypot(px, pz);
  const upper = distToSegment(rho, py, 0, height, radius, 0);
  const lower = distToSegment(rho, py, 0, -height, radius, 0);
  const limit = radius * (1 - Math.abs(py) / height);
  const inside = Math.abs(py) <= height && rho <= limit;
  return inside ? -Math.min(upper, lower) : Math.min(upper, lower);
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

// Exact SDF of a single teardrop lobe (round cone from narrow inner tip y1/r1 to bulbous outer head y2/r2)
// oriented along unit axis (vx, vy, vz).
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

  const h = y2 - y1;
  const qy = proj - y1;
  const b = (r1 - r2) / h;
  const a = Math.sqrt(Math.max(1 - b * b, 0));
  const k = -rho * b + qy * a;
  if (k < 0) return Math.hypot(rho, qy) - r1;
  if (k > a * h) return Math.hypot(rho, qy - h) - r2;
  return rho * a + qy * b - r1;
}

// 3D equipotential surface sum_k exp(-beta * d_k(p)) = 1 of four separate teardrop lobes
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

// 7. Tube / hollow cylinder / washer (exact, bore along Z)
function sdTubeZ(px: number, py: number, pz: number, R: number, t: number, h: number): number {
  return sd2(Math.abs(Math.hypot(px, py) - R) - t * 0.5, Math.abs(pz) - h);
}

// 8. Capped torus / open ring (exact, hole along Z)
function sdCappedTorusZ(
  px: number,
  py: number,
  pz: number,
  scX: number,
  scY: number,
  ra: number,
  rb: number
): number {
  const ax = Math.abs(px);
  const k = scY * ax > scX * py ? ax * scX + py * scY : Math.hypot(ax, py);
  return Math.sqrt(Math.max(0, px * px + py * py + pz * pz + ra * ra - 2 * ra * k)) - rb;
}

// 9. Chain link (exact, hole along Z)
function sdChainLinkZ(px: number, py: number, pz: number, le: number, r1: number, r2: number): number {
  const qy = Math.max(Math.abs(py) - le, 0);
  return Math.hypot(Math.hypot(px, qy) - r1, pz) - r2;
}

// 10 & 11. Cut sphere / hemisphere (exact, keeps y >= h)
function sdCutSphere(px: number, py: number, pz: number, r: number, h: number): number {
  const rho = Math.hypot(px, pz);
  const w = Math.sqrt(Math.max(r * r - h * h, 0));
  const s = Math.max((h - r) * rho * rho + w * w * (h + r - 2 * py), h * rho - w * py);
  if (s < 0) return Math.hypot(rho, py) - r;
  return rho < w ? h - py : Math.hypot(rho - w, py - h);
}

// 12. Cut hollow sphere / bowl (exact, keeps y <= h, upward-opening bowl)
function sdCutHollowSphere(
  px: number,
  py: number,
  pz: number,
  r: number,
  h: number,
  t: number
): number {
  const rho = Math.hypot(px, pz);
  const w = Math.sqrt(Math.max(r * r - h * h, 0));
  const d =
    h * rho < w * py ? Math.hypot(rho - w, py - h) : Math.abs(Math.hypot(rho, py) - r);
  return d - t;
}

// 13. Death Star / boolean bowl (exact, X-axis crater preserving z -> -z symmetry)
function sdDeathStarX(px: number, py: number, pz: number, ra: number, rb: number, d: number): number {
  const a = (ra * ra - rb * rb + d * d) / (2 * d);
  const b = Math.sqrt(Math.max(ra * ra - a * a, 0));
  const qx = px;
  const qy = Math.hypot(py, pz);
  if (qx * b - qy * a > d * Math.max(b - qy, 0)) {
    return Math.hypot(qx - a, qy - b);
  }
  return Math.max(Math.hypot(qx, qy) - ra, -(Math.hypot(qx - d, qy) - rb));
}

// 14. Solid angle / cone sector (exact, aperture along +Y)
function sdSolidAngle(
  px: number,
  py: number,
  pz: number,
  cx: number,
  cy: number,
  ra: number
): number {
  const rho = Math.hypot(px, pz);
  const l = Math.hypot(rho, py) - ra;
  const proj = clamp(rho * cx + py * cy, 0, ra);
  const m = Math.hypot(rho - cx * proj, py - cy * proj);
  const s = cy * rho - cx * py;
  const sgn = s > 0 ? 1 : s < 0 ? -1 : 0;
  return Math.max(l, m * sgn);
}

// 15. Capsule / pill (exact, along Y)
function sdCapsuleY(px: number, py: number, pz: number, h: number, r: number): number {
  const cy = py - clamp(py, -h, h);
  return Math.hypot(px, cy, pz) - r;
}

// 17. Capped cone / frustum (exact, IQ sdCappedCone along Y)
function sdCappedConeY(
  px: number,
  py: number,
  pz: number,
  h: number,
  r1: number,
  r2: number
): number {
  const qx = Math.hypot(px, pz);
  const qy = py;
  const k1x = r2;
  const k1y = h;
  const k2x = r2 - r1;
  const k2y = 2 * h;
  const cax = qx - Math.min(qx, qy < 0 ? r1 : r2);
  const cay = Math.abs(qy) - h;
  const t = clamp(((k1x - qx) * k2x + (k1y - qy) * k2y) / (k2x * k2x + k2y * k2y), 0, 1);
  const cbx = qx - k1x + k2x * t;
  const cby = qy - k1y + k2y * t;
  const s = cbx < 0 && cay < 0 ? -1 : 1;
  return s * Math.sqrt(Math.min(cax * cax + cay * cay, cbx * cbx + cby * cby));
}

// 18. Rounded cylinder (exact, along Y)
function sdRoundedCylinderY(
  px: number,
  py: number,
  pz: number,
  ra: number,
  rb: number,
  h: number
): number {
  return sd2(Math.hypot(px, pz) - ra + rb, Math.abs(py) - h + rb) - rb;
}

// 19. Round box (exact)
function sdRoundBox(
  px: number,
  py: number,
  pz: number,
  bx: number,
  by: number,
  bz: number,
  rad: number
): number {
  return sdBox(px, py, pz, bx - rad, by - rad, bz - rad) - rad;
}

// 20. Box frame (exact, IQ sdBoxFrame)
function sdBoxFrame(
  px: number,
  py: number,
  pz: number,
  bx: number,
  by: number,
  bz: number,
  e: number
): number {
  const ax = Math.abs(px) - bx;
  const ay = Math.abs(py) - by;
  const az = Math.abs(pz) - bz;
  const qx = Math.abs(ax + e) - e;
  const qy = Math.abs(ay + e) - e;
  const qz = Math.abs(az + e) - e;
  return Math.min(sd3(ax, qy, qz), sd3(qx, ay, qz), sd3(qx, qy, az));
}

// 21. Hexagonal prism (exact, IQ sdHexPrism extruded along Z)
function sdHexPrismZ(px: number, py: number, pz: number, hx: number, hz: number): number {
  const kx = -0.8660254037844386;
  const ky = 0.5;
  const kz = 0.5773502691896257;
  let ax = Math.abs(px);
  let ay = Math.abs(py);
  const az = Math.abs(pz);
  const dotK = 2 * Math.min(kx * ax + ky * ay, 0);
  ax -= dotK * kx;
  ay -= dotK * ky;
  const clampedX = clamp(ax, -kz * hx, kz * hx);
  const sgn = ay >= hx ? 1 : -1;
  const d1 = Math.hypot(ax - clampedX, ay - hx) * sgn;
  const d2 = az - hz;
  return sd2(d1, d2);
}

// 22. Equilateral triangular prism (exact, extruded along Z)
function sdTriPrismZ(px: number, py: number, pz: number, r: number, hz: number): number {
  const k = 1.7320508075688772;
  let ax = Math.abs(px) - r;
  let ay = py + r / k;
  if (ax + k * ay > 0) {
    const nx = (ax - k * ay) * 0.5;
    const ny = (-k * ax - ay) * 0.5;
    ax = nx;
    ay = ny;
  }
  ax -= clamp(ax, -2 * r, 0);
  const d2 = Math.hypot(ax, ay) * (ay > 0 ? -1 : 1);
  return sd2(d2, Math.abs(pz) - hz);
}

// 23. Rhombic prism (exact, IQ sdRhombus diamond in XY extruded along Z)
function sdRhombicPrismZ(
  px: number,
  py: number,
  pz: number,
  la: number,
  lb: number,
  hz: number,
  ra: number
): number {
  const ax = Math.abs(px);
  const ay = Math.abs(py);
  const az = Math.abs(pz);
  const ndotVal = la * (la - 2 * ax) - lb * (lb - 2 * ay);
  const f = clamp(ndotVal / (la * la + lb * lb), -1, 1);
  const sgn = ax * lb + ay * la - la * lb >= 0 ? 1 : -1;
  const d1 = Math.hypot(ax - 0.5 * la * (1 - f), ay - 0.5 * lb * (1 + f)) * sgn - ra;
  return sd2(d1, az - hz);
}

// 24. Star prism (exact, IQ sdStar extruded along Z)
function sdStarPrismZ(
  px: number,
  py: number,
  pz: number,
  r: number,
  n: number,
  m: number,
  hz: number
): number {
  const an = Math.PI / n;
  const en = Math.PI / m;
  const acsX = Math.cos(an);
  const acsY = Math.sin(an);
  const ecsX = Math.cos(en);
  const ecsY = Math.sin(en);
  const bn = glslMod(Math.atan2(px, py), 2 * an) - an;
  const len = Math.hypot(px, py);
  let qx = len * Math.cos(bn) - r * acsX;
  let qy = Math.abs(len * Math.sin(bn)) - r * acsY;
  const k = clamp(-(qx * ecsX + qy * ecsY), 0, (r * acsY) / ecsY);
  qx += ecsX * k;
  qy += ecsY * k;
  const d2 = Math.hypot(qx, qy) * (qx >= 0 ? 1 : -1);
  return sd2(d2, Math.abs(pz) - hz);
}

// 25. Square pyramid (exact, IQ sdPyramid scaled by `baseScale` and centered in Y)
function sdSquarePyramid(px: number, py: number, pz: number, baseScale: number, hNorm: number): number {
  const inv = 1 / baseScale;
  const x0 = px * inv;
  const y0 = py * inv + 0.42 * hNorm;
  const z0 = pz * inv;

  const m2 = hNorm * hNorm + 0.25;
  let ax = Math.abs(x0);
  let az = Math.abs(z0);
  if (az > ax) {
    const tmp = ax;
    ax = az;
    az = tmp;
  }
  ax -= 0.5;
  az -= 0.5;

  const qx = az;
  const qy = hNorm * y0 - 0.5 * ax;
  const qz = hNorm * ax + 0.5 * y0;
  const s = Math.max(-qx, 0);
  const t = clamp((qy - 0.5 * az) / (m2 + 0.25), 0, 1);
  const a = m2 * (qx + s) * (qx + s) + qy * qy;
  const b = m2 * (qx + 0.5 * t) * (qx + 0.5 * t) + (qy - m2 * t) * (qy - m2 * t);
  const d2 = Math.min(qy, -qx * m2 - qy * 0.5) > 0 ? 0 : Math.min(a, b);
  const sgn = Math.max(qz, -y0) >= 0 ? 1 : -1;
  return baseScale * Math.sqrt((d2 + qz * qz) / m2) * sgn;
}

// 26. Supertoroid (strictly 1-Lipschitz implicit bound for 0 < n1, n2 <= 1, hole along Z)
function sdSupertoroidZ(
  px: number,
  py: number,
  pz: number,
  R: number,
  rt: number,
  n1: number,
  n2: number
): number {
  const p1 = 2 / n1;
  const p2 = 2 / n2;
  const ax = Math.max(Math.abs(px), 1e-6);
  const ay = Math.max(Math.abs(py), 1e-6);
  const rhoE = Math.pow(Math.pow(ax, p1) + Math.pow(ay, p1), n1 * 0.5);
  const u = Math.max(Math.abs(rhoE - R) / rt, 1e-6);
  const v = Math.max(Math.abs(pz) / rt, 1e-6);
  const g = Math.pow(Math.pow(u, p2) + Math.pow(v, p2), n2 * 0.5);
  return (g - 1) * rt;
}

// 27. Faceted gem / brilliant-cut diamond (strictly 1-Lipschitz bound, N=8 segments)
function sdFacetedGem(px: number, py: number, pz: number, r: number): number {
  const N = 8;
  const sector = (2 * Math.PI) / N;
  const halfSector = Math.PI / N;
  const y = py + 0.25 * r;
  const rho = Math.hypot(px, pz);
  const theta = Math.atan2(Math.abs(pz), px);
  const thetaP = glslMod(theta + halfSector, sector) - halfSector;
  const u = rho * Math.cos(thetaP);

  const g = 1.05 * r;
  const t = 0.58 * r;
  const c = 0.38 * r;
  const pDepth = 0.92 * r;
  const lc = Math.hypot(c, g - t);
  const lp = Math.hypot(pDepth, g);

  const dTable = y - c;
  const dCrown = (c * u + (g - t) * y - c * g) / lc;
  const dPavilion = (pDepth * u - g * y - pDepth * g) / lp;
  return Math.max(dTable, dCrown, dPavilion);
}

// 28. Step pyramid / 5-tier ziggurat (exact outside, strictly 1-Lipschitz)
function sdStepPyramid(px: number, py: number, pz: number, r: number): number {
  const hStep = 0.16 * r;
  const baseY = -0.8 * r;
  let d = Infinity;
  for (let i = 0; i < 5; i++) {
    const w = (1.15 - i * 0.2) * r;
    const cy = baseY + (2 * i + 1) * hStep;
    const tier = sdBox(px, py - cy, pz, w, hStep, w);
    if (tier < d) d = tier;
  }
  return d;
}

// Helper: exact capped cylinder segment lying in the XY plane (z=0), preserving z -> -z symmetry.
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
  if (len < 1e-6) return Math.hypot(px - ax, py - ay, pz) - rad;
  const ux = bax / len;
  const uy = bay / len;
  const halfLen = len * 0.5;
  const mx = px - (ax + bx) * 0.5;
  const my = py - (ay + by) * 0.5;
  const axial = mx * ux + my * uy;
  const perpXY = mx * -uy + my * ux;
  const radial = Math.hypot(perpXY, pz);
  return sd2(radial - rad, Math.abs(axial) - halfLen);
}

// 29. Hollow pipe elbow (90-degree L-joint in XY plane)
function sdPipeElbowXY(px: number, py: number, pz: number, r: number): number {
  const L = 1.2 * r;
  const rOut = 0.42 * r;
  const rIn = 0.27 * r;
  const ext = 0.2 * r;
  const ox = px + 0.25 * r;
  const oy = py + 0.25 * r;
  const outer = Math.min(
    sdCappedCylSegmentXY(ox, oy, pz, -L, 0, 0, 0, rOut),
    sdCappedCylSegmentXY(ox, oy, pz, 0, 0, 0, L, rOut),
    Math.hypot(ox, oy, pz) - rOut
  );
  const inner = Math.min(
    sdCappedCylSegmentXY(ox, oy, pz, -L - ext, 0, 0, 0, rIn),
    sdCappedCylSegmentXY(ox, oy, pz, 0, 0, 0, L + ext, rIn),
    Math.hypot(ox, oy, pz) - rIn
  );
  return Math.max(outer, -inner);
}

// 30. Hollow pipe T-joint (in XY plane)
function sdPipeTeeXY(px: number, py: number, pz: number, r: number): number {
  const L = 1.2 * r;
  const rOut = 0.40 * r;
  const rIn = 0.25 * r;
  const ext = 0.2 * r;
  const oy = py + 0.22 * r;
  const outer = Math.min(
    sdCappedCylSegmentXY(px, oy, pz, -L, 0, L, 0, rOut),
    sdCappedCylSegmentXY(px, oy, pz, 0, 0, 0, L, rOut)
  );
  const inner = Math.min(
    sdCappedCylSegmentXY(px, oy, pz, -L - ext, 0, L + ext, 0, rIn),
    sdCappedCylSegmentXY(px, oy, pz, 0, 0, 0, L + ext, rIn)
  );
  return Math.max(outer, -inner);
}

// 31. Hollow pipe Y-joint (in XY plane)
function sdPipeYXY(px: number, py: number, pz: number, r: number): number {
  const L = 1.18 * r;
  const rOut = 0.38 * r;
  const rIn = 0.23 * r;
  const ext = 0.2 * r;
  const c45 = 0.7071067811865476;
  const outer = Math.min(
    sdCappedCylSegmentXY(px, py, pz, 0, -L, 0, 0, rOut),
    sdCappedCylSegmentXY(px, py, pz, 0, 0, L * c45, L * c45, rOut),
    sdCappedCylSegmentXY(px, py, pz, 0, 0, -L * c45, L * c45, rOut),
    Math.hypot(px, py, pz) - rOut
  );
  const inner = Math.min(
    sdCappedCylSegmentXY(px, py, pz, 0, -L - ext, 0, 0, rIn),
    sdCappedCylSegmentXY(px, py, pz, 0, 0, (L + ext) * c45, (L + ext) * c45, rIn),
    sdCappedCylSegmentXY(px, py, pz, 0, 0, -(L + ext) * c45, (L + ext) * c45, rIn),
    Math.hypot(px, py, pz) - rIn
  );
  return Math.max(outer, -inner);
}

// 32. Hollow pipe cross (4-way junction in XY plane)
function sdPipeCrossXY(px: number, py: number, pz: number, r: number): number {
  const L = 1.2 * r;
  const rOut = 0.38 * r;
  const rIn = 0.23 * r;
  const ext = 0.2 * r;
  const outer = Math.min(
    sdCappedCylSegmentXY(px, py, pz, -L, 0, L, 0, rOut),
    sdCappedCylSegmentXY(px, py, pz, 0, -L, 0, L, rOut)
  );
  const inner = Math.min(
    sdCappedCylSegmentXY(px, py, pz, -L - ext, 0, L + ext, 0, rIn),
    sdCappedCylSegmentXY(px, py, pz, 0, -L - ext, 0, L + ext, rIn)
  );
  return Math.max(outer, -inner);
}

// Exact 2D isosceles trapezoid SDF (IQ sdTrapezoid) centered at origin with half-height he,
// bottom half-width r1 (at y = -he), top half-width r2 (at y = +he).
function sdTrapezoid2D(px: number, py: number, r1: number, r2: number, he: number): number {
  const ax = Math.abs(px);
  const cax = ax - Math.min(ax, py < 0 ? r1 : r2);
  const cay = Math.abs(py) - he;
  const k1x = r2;
  const k1y = he;
  const k2x = r2 - r1;
  const k2y = 2 * he;
  const t = clamp(((k1x - ax) * k2x + (k1y - py) * k2y) / (k2x * k2x + k2y * k2y), 0, 1);
  const cbx = ax - k1x + k2x * t;
  const cby = py - k1y + k2y * t;
  const s = cbx < 0 && cay < 0 ? -1 : 1;
  return s * Math.sqrt(Math.min(cax * cax + cay * cay, cbx * cbx + cby * cby));
}

// 33. Spur gear (polar-folded root cylinder + trapezoidal teeth + central bore, extruded along Z)
function sdGearZ(px: number, py: number, pz: number, r: number): number {
  const N = 10;
  const sector = (2 * Math.PI) / N;
  const halfSector = Math.PI / N;
  const rho = Math.hypot(px, py);
  const angle = Math.atan2(py, px);
  const an = glslMod(angle + halfSector, sector) - halfSector;
  const u = rho * Math.cos(an);
  const v = Math.abs(rho * Math.sin(an));

  const rRoot = 0.74 * r;
  const rTip = 1.06 * r;
  const rBore = 0.30 * r;
  const hz = 0.28 * r;

  const uBase = rRoot - 0.06 * r;
  const uMid = (uBase + rTip) * 0.5;
  const toothHalfH = (rTip - uBase) * 0.5;
  const w1 = 0.14 * r;
  const w2 = 0.072 * r;

  const dRoot = rho - rRoot;
  const dTooth = sdTrapezoid2D(v, u - uMid, w1, w2, toothHalfH);
  const d2 = Math.max(Math.min(dRoot, dTooth), rBore - rho);
  return sd2(d2, Math.abs(pz) - hz);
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
  if (shape === 1) return sdBox(x, y, z, 1.2 * r * sx, 0.72 * r * sy, 0.9 * r * sz);
  const qx = x / sx;
  const qy = y / sy;
  const qz = z / sz;
  const sMin = Math.min(sx, sy, sz);
  switch (shape) {
    case 2:
      return sMin * sdCappedCylinder(qx, qy, qz, 1.45 * r, 0.85 * r);
    case 3:
      return sMin * sdTorus(qx, qy, qz, r, 0.36 * r);
    case 4:
      return sMin * sdOctahedron(qx, qy, qz, 1.55 * r);
    case 5:
      return sMin * sdBicone(qx, qy, qz, 1.5 * r, r);
    case 6:
      return sMin * sdTetraEquipotential(qx, qy, qz, r);
    case 7:
      return sMin * sdTubeZ(qx, qy, qz, 0.95 * r, 0.36 * r, 0.42 * r);
    case 8:
      return sMin * sdCappedTorusZ(qx, qy, qz, Math.sin(2.15), Math.cos(2.15), r, 0.32 * r);
    case 9:
      return sMin * sdChainLinkZ(qx, qy, qz, 0.48 * r, 0.72 * r, 0.28 * r);
    case 10:
      return sMin * sdCutSphere(qx, qy + 0.35 * r, qz, 1.15 * r, 0);
    case 11:
      return sMin * sdCutSphere(qx, qy + 0.62 * r, qz, 1.15 * r, 0.28 * r);
    case 12:
      return sMin * sdCutHollowSphere(qx, qy - 0.15 * r, qz, 1.1 * r, 0.16 * r, 0.14 * r);
    case 13:
      return sMin * sdDeathStarX(qx, qy, qz, 1.1 * r, 0.85 * r, 0.95 * r);
    case 14:
      return sMin * sdSolidAngle(qx, qy + 0.58 * r, qz, Math.sin(0.65), Math.cos(0.65), 1.35 * r);
    case 15:
      return sMin * sdCapsuleY(qx, qy, qz, 0.85 * r, 0.55 * r);
    case 16:
      return sMin * sdTetraLobe(qx, qy, qz, 0, 1, 0, -0.75 * r, 0.75 * r, 0.72 * r, 0.28 * r);
    case 17:
      return sMin * sdCappedConeY(qx, qy, qz, 1.05 * r, 0.95 * r, 0.42 * r);
    case 18:
      return sMin * sdRoundedCylinderY(qx, qy, qz, 0.9 * r, 0.25 * r, 1.15 * r);
    case 19:
      return sMin * sdRoundBox(qx, qy, qz, 1.15 * r, 0.85 * r, 0.95 * r, 0.28 * r);
    case 20:
      return sMin * sdBoxFrame(qx, qy, qz, 1.05 * r, 1.05 * r, 1.05 * r, 0.18 * r);
    case 21:
      return sMin * sdHexPrismZ(qx, qy, qz, 0.98 * r, 0.72 * r);
    case 22:
      return sMin * sdTriPrismZ(qx, qy, qz, 1.15 * r, 0.72 * r);
    case 23:
      return sMin * sdRhombicPrismZ(qx, qy, qz, 1.2 * r, 0.75 * r, 0.62 * r, 0.08 * r);
    case 24:
      return sMin * sdStarPrismZ(qx, qy, qz, 1.18 * r, 5, 3.15, 0.62 * r);
    case 25:
      return sMin * sdSquarePyramid(qx, qy, qz, 1.8 * r, 0.95);
    case 26:
      return sMin * sdSupertoroidZ(qx, qy, qz, 0.98 * r, 0.36 * r, 0.55, 0.55);
    case 27:
      return sMin * sdFacetedGem(qx, qy, qz, r);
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
      return sMin * sdGearZ(qx, qy, qz, r);
    default:
      return sMin * (Math.hypot(qx, qy, qz) - r);
  }
}

export function wormholeNormal(
  shape: number,
  x: number,
  y: number,
  z: number,
  radius: number,
  scale: ShapeScale = DEFAULT_SHAPE_SCALE
): [number, number, number] {
  const sMin = Math.min(Math.max(scale[0], 0.05), Math.max(scale[1], 0.05), Math.max(scale[2], 0.05));
  const e = Math.max(radius * sMin * 1.5e-3, 1e-4);
  const dx = wormholeSdf(shape, x + e, y, z, radius, scale) - wormholeSdf(shape, x - e, y, z, radius, scale);
  const dy = wormholeSdf(shape, x, y + e, z, radius, scale) - wormholeSdf(shape, x, y - e, z, radius, scale);
  const dz = wormholeSdf(shape, x, y, z + e, radius, scale) - wormholeSdf(shape, x, y, z - e, radius, scale);
  const glen = Math.hypot(dx, dy, dz);
  if (glen > 1e-8) return [dx / glen, dy / glen, dz / glen];
  const plen = Math.hypot(x, y, z);
  if (plen > 1e-8) return [x / plen, y / plen, z / plen];
  return [0, 0, 1];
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
  nz: number
): [number, number, number] {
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
