// Gravitational wormhole integrator adapted from Kirill Osipov ("Zabidon"),
// Shadertoy 4dccRr "Working wormhole" (MIT), upgraded to WebGL2 / GLSL ES 3.00
// with multi-mouth per-universe raymarching, oriented mouth transforms,
// two-tier near/far-field gravity evaluation, cluster escape, and portal bounce caps.
//
// Each wormhole bridges two mouths that share the same signed distance field
// shape, radius, scale, and gravity ratio (see src/utils/wormholeSdf.ts and
// src/utils/wormholeMultiverse.ts). Every throat shape is symmetric across its
// local XY plane, f(x, y, -z) = f(x, y, z), so gluing across R_z = diag(1, 1, -1)
// with exit direction R_z * reflect(incoming, normal) in mouth-local coordinates
// is an orientation-preserving SO(3) transition (det = +1) that keeps world +Y
// upright across the threshold instead of flipping the far sky upside down.

import { buildGlslLibrary } from 'sdf-core';
import { isPolyhedronShape } from '../utils/polyhedra/polyhedronLibrary.ts';
import {
  GLSL_POLYHEDRON,
  GLSL_POLYHEDRON_CONVEX,
} from '../utils/polyhedra/polyhedronGlsl.ts';
import { allActivePolyhedraUseConvexFastPath } from '../utils/polyhedra/polyhedronGpu.ts';

type SdfCorePrimitiveName =
  | 'sphere'
  | 'box'
  | 'roundedBox'
  | 'torus'
  | 'capsule'
  | 'cylinder'
  | 'cappedCone'
  | 'octahedron'
  | 'hemisphere'
  | 'cutSphere'
  | 'cutHollowSphere'
  | 'tube'
  | 'cappedTorus'
  | 'roundCone'
  | 'roundedCylinder'
  | 'boxFrame'
  | 'hexPrism'
  | 'triPrism'
  | 'pyramid'
  | 'link'
  | 'solidAngle'
  | 'bicone'
  | 'deathStar'
  | 'rhombicPrism'
  | 'starPrism'
  | 'facetedGem'
  | 'spurGear'
  | 'supertoroid';

type ComposedHelperId =
  | 'tetra'
  | 'stepPyramid'
  | 'pipeElbow'
  | 'pipeTee'
  | 'pipeY'
  | 'pipeCross';

interface ShapeShaderSpec {
  primitives: readonly SdfCorePrimitiveName[];
  needsOperations?: boolean;
  needsYUpToZUp?: boolean;
  helper?: ComposedHelperId;
  caseGlsl?: string;
}

const SHAPE_SHADER_SPECS: Record<number, ShapeShaderSpec> = {
  0: { primitives: ['sphere'] },
  1: { primitives: ['box'] },
  2: { primitives: ['cylinder'], caseGlsl: '    case 2: return sMin * sdCylinder(q, 0.85 * r, 1.45 * r);' },
  3: { primitives: ['torus'], needsYUpToZUp: true, caseGlsl: '    case 3: return sMin * sdTorus(yUpToZUp(q), r, 0.36 * r);' },
  4: { primitives: ['octahedron'], caseGlsl: '    case 4: return sMin * sdOctahedron(q, 1.55 * r);' },
  5: { primitives: ['bicone'], caseGlsl: '    case 5: return sMin * sdBicone(q, r, 1.5 * r);' },
  6: { primitives: ['roundCone'], helper: 'tetra', caseGlsl: '    case 6: return sMin * sdTetraEquipotential(q, r);' },
  7: { primitives: ['tube'], needsYUpToZUp: true, caseGlsl: '    case 7: return sMin * sdTube(yUpToZUp(q), 0.77 * r, 1.13 * r, 0.42 * r);' },
  8: { primitives: ['cappedTorus'], needsYUpToZUp: true, caseGlsl: '    case 8: return sMin * sdCappedTorus(yUpToZUp(q), r, 0.32 * r, 2.15);' },
  9: { primitives: ['link'], caseGlsl: '    case 9: return sMin * sdLink(q, 0.48 * r, 0.72 * r, 0.28 * r);' },
  10: { primitives: ['hemisphere'], caseGlsl: '    case 10: return sMin * sdHemisphere(vec3(q.x, q.y - 0.225 * r, q.z), 1.15 * r);' },
  11: { primitives: ['cutSphere'], caseGlsl: '    case 11: return sMin * sdCutSphere(vec3(q.x, q.y + 0.62 * r, q.z), 1.15 * r, 0.28 * r);' },
  12: { primitives: ['cutHollowSphere'], caseGlsl: '    case 12: return sMin * sdCutHollowSphere(vec3(q.x, q.y - 0.15 * r, q.z), 1.1 * r, 0.16 * r, 0.14 * r);' },
  13: { primitives: ['deathStar'], caseGlsl: '    case 13: return sMin * sdDeathStar(vec3(-q.y, q.x, q.z), 1.1 * r, 0.85 * r, 0.95 * r);' },
  14: { primitives: ['solidAngle'], caseGlsl: '    case 14: return sMin * sdSolidAngle(vec3(q.x, q.y + 0.58 * r, q.z), 1.35 * r, 0.65);' },
  15: { primitives: ['capsule'], caseGlsl: '    case 15: return sMin * sdCapsule(q, 0.85 * r, 0.55 * r);' },
  16: { primitives: ['roundCone'], caseGlsl: '    case 16: return sMin * sdRoundCone(q, 0.72 * r, 0.28 * r, 1.5 * r);' },
  17: { primitives: ['cappedCone'], caseGlsl: '    case 17: return sMin * sdCappedCone(q, 1.05 * r, 0.95 * r, 0.42 * r);' },
  18: { primitives: ['roundedCylinder'], caseGlsl: '    case 18: return sMin * sdRoundedCylinder(q, 0.9 * r, 0.25 * r, 1.15 * r);' },
  19: { primitives: ['roundedBox'], caseGlsl: '    case 19: return sMin * sdRoundedBox(q, vec3(1.15, 0.85, 0.95) * r, 0.28 * r);' },
  20: { primitives: ['boxFrame'], caseGlsl: '    case 20: return sMin * sdBoxFrame(q, vec3(1.05, 1.05, 1.05) * r, 0.18 * r);' },
  21: { primitives: ['hexPrism'], needsYUpToZUp: true, caseGlsl: '    case 21: return sMin * sdHexPrism(yUpToZUp(q), 0.98 * r, 0.72 * r);' },
  22: { primitives: ['triPrism'], needsYUpToZUp: true, caseGlsl: '    case 22: return sMin * sdTriPrism(yUpToZUp(q), 1.15 * r, 0.72 * r);' },
  23: { primitives: ['rhombicPrism'], needsYUpToZUp: true, caseGlsl: '    case 23: return sMin * sdRhombicPrism(yUpToZUp(q), 1.2 * r, 0.75 * r, 0.62 * r, 0.08 * r);' },
  24: { primitives: ['starPrism'], needsYUpToZUp: true, caseGlsl: '    case 24: return sMin * sdStarPrism(yUpToZUp(q), 1.18 * r, 5.0, 3.15, 0.62 * r);' },
  25: {
    primitives: ['pyramid'],
    caseGlsl:
      '    case 25: {\n      float h = 1.8 * 0.95 * r;\n      return sMin * sdPyramid(vec3(q.x, q.y - 0.08 * h, q.z), 0.9 * r, h);\n    }',
  },
  26: { primitives: ['supertoroid'], needsYUpToZUp: true, caseGlsl: '    case 26: return sMin * sdSupertoroid(yUpToZUp(q), 0.98 * r, 0.36 * r, 0.55, 0.55);' },
  27: { primitives: ['facetedGem'], caseGlsl: '    case 27: return sMin * sdFacetedGem(vec3(q.x, q.y + 0.52 * r, q.z), 1.05 * r, 0.58 * r, 0.38 * r, 0.92 * r, 8.0);' },
  28: { primitives: ['box'], needsOperations: true, helper: 'stepPyramid', caseGlsl: '    case 28: return sMin * sdStepPyramid(q, r);' },
  29: { primitives: ['cylinder', 'sphere'], needsOperations: true, helper: 'pipeElbow', caseGlsl: '    case 29: return sMin * sdPipeElbowXY(q, r);' },
  30: { primitives: ['cylinder', 'sphere'], needsOperations: true, helper: 'pipeTee', caseGlsl: '    case 30: return sMin * sdPipeTeeXY(q, r);' },
  31: { primitives: ['cylinder', 'sphere'], needsOperations: true, helper: 'pipeY', caseGlsl: '    case 31: return sMin * sdPipeYXY(q, r);' },
  32: { primitives: ['cylinder', 'sphere'], needsOperations: true, helper: 'pipeCross', caseGlsl: '    case 32: return sMin * sdPipeCrossXY(q, r);' },
  33: { primitives: ['spurGear'], caseGlsl: '    case 33: return sMin * sdSpurGear(vec3(-q.y, -q.z, q.x), 0.74 * r, 1.06 * r, 0.30 * r, 10.0, 0.18, 0.07, 0.28 * r);' },
};

const ALL_SHAPE_IDS: readonly number[] = Array.from({ length: 34 }, (_, i) => i);

const GLSL_YUP_TO_ZUP = `
// Proper rotation (+90 deg about +X) matching sdf-core's yUpToZUp: maps Y-axis primitives to Z-facing throats.
vec3 yUpToZUp(vec3 p) {
  return vec3(p.x, -p.z, p.y);
}
`;

const GLSL_HELPER_TETRA = `
// Single teardrop lobe delegated directly to sdf-core's sdRoundCone along unit axis.
float sdTetraLobe(vec3 p, vec3 axis, float y1, float y2, float r1, float r2) {
  float proj = dot(p, axis);
  float rho = length(p - axis * proj);
  float midY = 0.5 * (y1 + y2);
  return sdRoundCone(vec3(rho, proj - midY, 0.0), r1, r2, y2 - y1);
}

// 6. 3D equipotential surface of four separate teardrop lobes with exact tetrahedral symmetry
// aligned to preserve f(x, y, -z) = f(x, y, z) portal gluing.
float sdTetraEquipotential(vec3 p, float radius) {
  const float S23 = 0.81649658093; // sqrt(2/3)
  const float S13 = 0.57735026919; // sqrt(1/3)
  float y1 = 0.30 * radius;
  float y2 = 0.98 * radius;
  float r1 = 0.045 * radius;
  float r2 = 0.43 * radius;
  float beta = 14.0 / radius;

  float d0 = sdTetraLobe(p, vec3( S23,  S13,  0.0), y1, y2, r1, r2);
  float d1 = sdTetraLobe(p, vec3(-S23,  S13,  0.0), y1, y2, r1, r2);
  float d2 = sdTetraLobe(p, vec3( 0.0, -S13,  S23), y1, y2, r1, r2);
  float d3 = sdTetraLobe(p, vec3( 0.0, -S13, -S23), y1, y2, r1, r2);

  float m = min(min(d0, d1), min(d2, d3));
  float sum =
    exp(-beta * (d0 - m)) +
    exp(-beta * (d1 - m)) +
    exp(-beta * (d2 - m)) +
    exp(-beta * (d3 - m));
  return m - log(sum) / beta;
}
`;

const GLSL_HELPER_STEP_PYRAMID = `
// 28. Step pyramid / 5-tier ziggurat composed from sdf-core sdBox + opUnion.
float sdStepPyramid(vec3 p, float r) {
  float hStep = 0.16 * r;
  float baseY = -0.8 * r;
  float d = 1e9;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float w = (1.15 - fi * 0.2) * r;
    float cy = baseY + (2.0 * fi + 1.0) * hStep;
    d = opUnion(d, sdBox(vec3(p.x, p.y - cy, p.z), vec3(w, hStep, w)));
  }
  return d;
}
`;

const GLSL_HELPER_PIPE_SEG = `
// Helper: exact capped cylinder segment lying in the XY plane (z=0), delegated to sdf-core sdCylinder.
float sdCappedCylSegmentXY(vec3 p, vec2 a, vec2 b, float rad) {
  vec2 ba = b - a;
  float len = length(ba);
  if (len < 1e-6) return sdSphere(p - vec3(a, 0.0), rad);
  vec2 u = ba / len;
  float halfLen = len * 0.5;
  vec2 m = p.xy - (a + b) * 0.5;
  float axial = dot(m, u);
  float perpXY = m.x * (-u.y) + m.y * u.x;
  return sdCylinder(vec3(perpXY, axial, p.z), rad, halfLen);
}
`;

const GLSL_HELPER_PIPE_ELBOW = `
// 29. Hollow pipe elbow (90-degree L-joint in XY plane, composed via sdf-core)
float sdPipeElbowXY(vec3 p, float r) {
  float L = 1.2 * r;
  float rOut = 0.42 * r;
  float rIn = 0.27 * r;
  float ext = 0.2 * r;
  vec3 o = vec3(p.x + 0.25 * r, p.y + 0.25 * r, p.z);
  float outer = opUnion(
    opUnion(
      sdCappedCylSegmentXY(o, vec2(-L, 0.0), vec2(0.0, 0.0), rOut),
      sdCappedCylSegmentXY(o, vec2(0.0, 0.0), vec2(0.0, L), rOut)
    ),
    sdSphere(o, rOut)
  );
  float inner = opUnion(
    opUnion(
      sdCappedCylSegmentXY(o, vec2(-L - ext, 0.0), vec2(0.0, 0.0), rIn),
      sdCappedCylSegmentXY(o, vec2(0.0, 0.0), vec2(0.0, L + ext), rIn)
    ),
    sdSphere(o, rIn)
  );
  return opSubtraction(outer, inner);
}
`;

const GLSL_HELPER_PIPE_TEE = `
// 30. Hollow pipe T-joint (in XY plane, composed via sdf-core)
float sdPipeTeeXY(vec3 p, float r) {
  float L = 1.2 * r;
  float rOut = 0.40 * r;
  float rIn = 0.25 * r;
  float ext = 0.2 * r;
  vec3 o = vec3(p.x, p.y + 0.22 * r, p.z);
  float outer = opUnion(
    sdCappedCylSegmentXY(o, vec2(-L, 0.0), vec2(L, 0.0), rOut),
    sdCappedCylSegmentXY(o, vec2(0.0, 0.0), vec2(0.0, L), rOut)
  );
  float inner = opUnion(
    sdCappedCylSegmentXY(o, vec2(-L - ext, 0.0), vec2(L + ext, 0.0), rIn),
    sdCappedCylSegmentXY(o, vec2(0.0, 0.0), vec2(0.0, L + ext), rIn)
  );
  return opSubtraction(outer, inner);
}
`;

const GLSL_HELPER_PIPE_Y = `
// 31. Hollow pipe Y-joint (in XY plane, composed via sdf-core)
float sdPipeYXY(vec3 p, float r) {
  float L = 1.18 * r;
  float rOut = 0.38 * r;
  float rIn = 0.23 * r;
  float ext = 0.2 * r;
  const float c45 = 0.70710678119;
  float outer = opUnion(
    opUnion(
      sdCappedCylSegmentXY(p, vec2(0.0, -L), vec2(0.0, 0.0), rOut),
      sdCappedCylSegmentXY(p, vec2(0.0, 0.0), vec2(L * c45, L * c45), rOut)
    ),
    opUnion(
      sdCappedCylSegmentXY(p, vec2(0.0, 0.0), vec2(-L * c45, L * c45), rOut),
      sdSphere(p, rOut)
    )
  );
  float Lext = (L + ext) * c45;
  float inner = opUnion(
    opUnion(
      sdCappedCylSegmentXY(p, vec2(0.0, -L - ext), vec2(0.0, 0.0), rIn),
      sdCappedCylSegmentXY(p, vec2(0.0, 0.0), vec2(Lext, Lext), rIn)
    ),
    opUnion(
      sdCappedCylSegmentXY(p, vec2(0.0, 0.0), vec2(-Lext, Lext), rIn),
      sdSphere(p, rIn)
    )
  );
  return opSubtraction(outer, inner);
}
`;

const GLSL_HELPER_PIPE_CROSS = `
// 32. Hollow pipe cross (4-way junction in XY plane, composed via sdf-core)
float sdPipeCrossXY(vec3 p, float r) {
  float L = 1.2 * r;
  float rOut = 0.38 * r;
  float rIn = 0.23 * r;
  float ext = 0.2 * r;
  float outer = opUnion(
    sdCappedCylSegmentXY(p, vec2(-L, 0.0), vec2(L, 0.0), rOut),
    sdCappedCylSegmentXY(p, vec2(0.0, -L), vec2(0.0, L), rOut)
  );
  float inner = opUnion(
    sdCappedCylSegmentXY(p, vec2(-L - ext, 0.0), vec2(L + ext, 0.0), rIn),
    sdCappedCylSegmentXY(p, vec2(0.0, -L - ext), vec2(0.0, L + ext), rIn)
  );
  return opSubtraction(outer, inner);
}
`;

export function normalizeActiveShapeIds(shapeIds: readonly number[]): number[] {
  const unique = new Set<number>();
  for (let i = 0; i < shapeIds.length; i++) {
    const raw = Math.round(shapeIds[i]);
    unique.add(raw >= 0 && (raw <= 33 || isPolyhedronShape(raw)) ? raw : 0);
  }
  if (unique.size === 0) unique.add(0);
  return Array.from(unique).sort((a, b) => a - b);
}

/**
 * Canonical cache key for specialized fragment shaders. Polyhedron shape IDs
 * (>= 64) collapse into two shader tiers:
 * - 'polyC': zero-stack convex half-space shader (all 92 Johnson solids, Platonic,
 *   Archimedean, Catalan, prisms, antiprisms, and other convex solids <= 128 faces).
 * - 'polyM': full BVH + Barnes-Hut winding shader for non-convex / open meshes.
 */
export function shaderShapeCacheKey(
  activeShapeIds: readonly number[],
  isometricLayers: boolean
): string {
  const normalized = normalizeActiveShapeIds(activeShapeIds);
  const polyToken = allActivePolyhedraUseConvexFastPath(normalized) ? 'polyC' : 'polyM';
  const tokens: string[] = [];
  let addedPoly = false;
  for (let i = 0; i < normalized.length; i++) {
    const id = normalized[i];
    if (isPolyhedronShape(id)) {
      if (!addedPoly) {
        tokens.push(polyToken);
        addedPoly = true;
      }
    } else {
      tokens.push(String(id));
    }
  }
  return `${isometricLayers ? 'iso' : 'flat'}:${tokens.join(',')}`;
}

function buildSdfSectionGlsl(
  activeShapeIds: readonly number[],
  convexPolyOnly: boolean
): string {
  const primitives = new Set<SdfCorePrimitiveName>(['sphere']);
  let needsOperations = false;
  let needsYUpToZUp = false;
  let hasCuboid = false;
  const helpers = new Set<ComposedHelperId>();
  const switchCases: string[] = [];
  let hasPolyhedron = false;

  for (let i = 0; i < activeShapeIds.length; i++) {
    const id = activeShapeIds[i];
    if (isPolyhedronShape(id)) {
      hasPolyhedron = true;
      continue;
    }
    const spec = SHAPE_SHADER_SPECS[id];
    if (!spec) continue;
    for (let p = 0; p < spec.primitives.length; p++) {
      primitives.add(spec.primitives[p]);
    }
    if (spec.needsOperations) needsOperations = true;
    if (spec.needsYUpToZUp) needsYUpToZUp = true;
    if (id === 1) hasCuboid = true;
    if (spec.helper) helpers.add(spec.helper);
    if (spec.caseGlsl) switchCases.push(spec.caseGlsl);
  }

  const sdfCoreGlsl = buildGlslLibrary({
    primitives: Array.from(primitives),
    operations: needsOperations,
    falloff: false,
  });

  const parts: string[] = [sdfCoreGlsl];
  if (needsYUpToZUp) parts.push(GLSL_YUP_TO_ZUP);
  if (helpers.has('tetra')) parts.push(GLSL_HELPER_TETRA);
  if (helpers.has('stepPyramid')) parts.push(GLSL_HELPER_STEP_PYRAMID);

  const hasAnyPipe =
    helpers.has('pipeElbow') ||
    helpers.has('pipeTee') ||
    helpers.has('pipeY') ||
    helpers.has('pipeCross');
  if (hasAnyPipe) {
    parts.push(GLSL_HELPER_PIPE_SEG);
    if (helpers.has('pipeElbow')) parts.push(GLSL_HELPER_PIPE_ELBOW);
    if (helpers.has('pipeTee')) parts.push(GLSL_HELPER_PIPE_TEE);
    if (helpers.has('pipeY')) parts.push(GLSL_HELPER_PIPE_Y);
    if (helpers.has('pipeCross')) parts.push(GLSL_HELPER_PIPE_CROSS);
  }

  if (hasPolyhedron) {
    parts.push(convexPolyOnly ? GLSL_POLYHEDRON_CONVEX : GLSL_POLYHEDRON);
  }

  const hasNonSphere = hasCuboid || switchCases.length > 0 || hasPolyhedron;
  const needsFiniteDiffNormal = hasCuboid || switchCases.length > 0;
  const cuboidLine = hasCuboid ? '  if (shape == 1) return sdBox(p, vec3(1.2, 0.72, 0.9) * r * s);\n' : '';
  const polyLine = hasPolyhedron ? '  if (shape >= 64) return sMin * sdPolyhedron(q, shape, r);\n' : '';
  const body =
    switchCases.length > 0
      ? `  switch (shape) {\n${switchCases.join('\n')}\n    default: return sMin * sdSphere(q, r);\n  }`
      : '  return sMin * sdSphere(q, r);';

  parts.push(`
float sdMouth(vec3 p, int shape, float radius, vec3 shapeScale) {
  float r = max(radius, 0.001);
  vec3 s = max(shapeScale, vec3(0.05));
${cuboidLine}  vec3 q = p / s;
  float sMin = min(s.x, min(s.y, s.z));
${polyLine}${body}
}
`);

  if (!hasNonSphere) {
    parts.push(`
vec3 sdfMouthNormal(vec3 p, int shape, float radius, vec3 shapeScale) {
  vec3 s = max(shapeScale, vec3(0.05));
  vec3 g = p / (s * s);
  float glen = length(g);
  if (glen > 1e-6) return g / glen;
  return vec3(0.0, 0.0, 1.0);
}
`);
  } else if (!needsFiniteDiffNormal) {
    // Pure analytical normal path (spheres + any polyhedra — zero 4-tap finite differences)
    parts.push(`
vec3 sdfMouthNormal(vec3 p, int shape, float radius, vec3 shapeScale) {
  vec3 s = max(shapeScale, vec3(0.05));
  if (shape >= 64) {
    float dummyGap;
    vec3 polyN;
    evalPolyAnalytical(p, shape, radius, s, dummyGap, polyN);
    return polyN;
  }
  vec3 g = p / (s * s);
  float glen = length(g);
  if (glen > 1e-6) return g / glen;
  return vec3(0.0, 0.0, 1.0);
}
`);
  } else {
    const polyAnalyticalCheck = hasPolyhedron
      ? `  if (shape >= 64) {
    float dummyGap;
    vec3 polyN;
    evalPolyAnalytical(p, shape, radius, s, dummyGap, polyN);
    return polyN;
  }
`
      : '';
    parts.push(`
vec3 sdfMouthNormal(vec3 p, int shape, float radius, vec3 shapeScale) {
  vec3 s = max(shapeScale, vec3(0.05));
  // Analytical exact gradient for sphere/ellipsoid: grad(|p / s|) proportional to p / (s * s)
  if (shape == 0) {
    vec3 g = p / (s * s);
    float glen = length(g);
    if (glen > 1e-6) return g / glen;
    return vec3(0.0, 0.0, 1.0);
  }
${polyAnalyticalCheck}  float sMin = min(s.x, min(s.y, s.z));
  float e = max(radius * sMin * 1.5e-3, 1e-4);
  // 4-tap tetrahedral gradient in a compact loop to avoid 4x shader inlining bloat
  vec3 g = vec3(0.0);
  for (int tap = 0; tap < 4; tap++) {
    vec3 dir = tap == 0
      ? vec3(1.0, -1.0, -1.0)
      : (tap == 1 ? vec3(-1.0, -1.0, 1.0) : (tap == 2 ? vec3(-1.0, 1.0, -1.0) : vec3(1.0, 1.0, 1.0)));
    g += dir * sdMouth(p + dir * e, shape, radius, s);
  }
  float glen = length(g);
  if (glen > 1e-6) return g / glen;
  float plen = length(p);
  if (plen > 1e-6) return p / plen;
  return vec3(0.0, 0.0, 1.0);
}
`);
  }

  return parts.join('\n');
}

export const WORMHOLE_VERTEX_SHADER = /* glsl */ `
void main() {
  // Fullscreen triangle vertices are already in clip space. Bypass the camera
  // so geometry cannot be clipped by the near plane.
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const WORMHOLE_FRAGMENT_SOURCE = /* glsl */ `
precision highp sampler2DArray;

layout(location = 0) out vec4 fragColor;
/*ISO_DECLS*/

uniform vec2 uResolution;
uniform vec3 uCameraPos;
uniform vec4 uCameraQuat;
uniform int uMaxSteps;
uniform int uMaxCrossings;
uniform int uDiagnosticMode; // 0 = normal, 1 = diagnostic view, 2 = raw RGBA float data
uniform int uAppMode;        // 0 = Wormhole Explorer, 1 = Catastrophe Lab
uniform float uOrthoScale;   // Catastrophe Lab half-height in control-plane units
uniform vec2 uControlCenter; // Catastrophe Lab 2D control-plane pan center
uniform mat3 uViewProjInv;   // Catastrophe Lab inverse 3x3 homogeneous view projection matrix P^-1
uniform float uControlGridDensity; // Catastrophe Lab Cartesian grid lines per unit
uniform vec4 uCatastropheLayers;   // (cartesianGrid, displacementVectors, bifurcationFolds, phaseRegimes)
uniform vec4 uArrowHeadStyles;     // (baseFlat, baseFolded, baseOtherWorld, reserved) STIXGeneral style IDs 0..13
uniform int uSolverMode;           // 0 = SDF Mode (existing), 1 = Formal Metric Mode
uniform int uMetricPreset;         // 0 = Euclidean (flat), reserved: 1 = Fisher, 2 = Ruppeiner/vdW
uniform vec2 uMetricPin;           // Reference origin / prior pin in control-space coordinates
uniform vec4 uMetricParams;        // (showDistanceRings, showCurvature, reserved, reserved)
uniform int uStartUniverse;
uniform int uUniverseCount;
uniform int uMouthCount;
uniform highp sampler2D uUniverseData;      // width = 5, height = max(1, uUniverseCount), RGBA32F
uniform highp sampler2D uMouthData;         // width = 4, height = max(1, uMouthCount), RGBA32F
uniform highp sampler2D uPolyData;          // packed polyhedron triangles / radial maps
uniform int uPolyActiveCount;
uniform int uPolyTexWidth;
uniform int uPolyTexHeight;
uniform int uRadialPassThrough;
uniform highp sampler2D uGridLineOverrides; // width = 112, height = max(1, uUniverseCount), RGBA8
uniform highp sampler2DArray uSkyArray;     // RGBA16F equirectangular sky layers (bottom-up v=0..1)
uniform vec3 uThemePal[36];                 // Active palette RGB01 table (sky, sheets, regimes, arrows, folds, metric, diag)
uniform float uThemeIsDark;                 // 1.0 = dark theme, 0.0 = light theme
uniform float uShowSelfMarker;              // 1.0 = render 3D observer self-reflection square marker after crossing >= 1 throat
uniform int uParticleCount;                 // Number of active 3D rolling particles (0..48)
uniform highp sampler2D uParticleData;      // width = 3, height = 48, RGBA32F (pos+r, quat, meta)
uniform vec2 uParticleUniRange[16];         // (offset, count) per universe bucket
uniform vec4 uParticleUniBound[16];         // (cx, cy, cz, radius) bounding sphere per universe bucket

const float PI = 3.14159265359;
const float PI2 = 6.28318530718;
const float LIGHT_SPEED = 0.3;
const float TAN_HALF_FOV = 0.57735026919; // 60 degree vertical field of view
const int MAX_MOUTHS_PER_UNIVERSE = 32;
const int MAX_EXPLORER_PARTICLES = 48;
const int MAX_PARTICLE_UNIVERSE_BUCKETS = 16;
const int GRID_OVERRIDE_MAX_LON = 72;
const int GRID_OVERRIDE_MAX_LAT = 37;
const int GRID_OVERRIDE_LAT_OFFSET = 72;

struct UniverseParams {
  int skyMode;      // 0 = procedural grid, 1 = texture
  int texLayer;     // layer index into uSkyArray, or -1 if none
  int isHdr;        // 0 = LDR sRGB, 1 = linear HDRI
  float exposure;   // linear exposure gain (2^EV)
  vec2 gridCells;   // (longitude cells, latitude cells)
  vec2 rot;         // (yaw radians, pitch radians)
  vec3 colorLon;    // sRGB 0..1
  vec3 colorLat;    // sRGB 0..1
  int mouthOffset;  // first row in uMouthData belonging to this universe
  int mouthCount;   // number of mouths in this universe
  vec3 clusterCenter;
  float clusterRadius;
};

struct MouthParams {
  vec3 center;
  float radius;
  vec4 quat;
  vec3 scale;
  int shape;
  int fieldType; // 0 = Attractor, 1 = Cusp / Fold Shear, 2 = Repeller
  float gravityRatio;
  int universeIdx;
  int destUniverseIdx;
  int destMouthIdx;
};

vec3 quatRotate(vec4 quat, vec3 dir) {
  return dir + 2.0 * cross(quat.xyz, cross(quat.xyz, dir) + quat.w * dir);
}

vec3 quatRotateInv(vec4 quat, vec3 dir) {
  vec4 inv = vec4(-quat.xyz, quat.w);
  return dir + 2.0 * cross(inv.xyz, cross(inv.xyz, dir) + inv.w * dir);
}

// ---------------------------------------------------------------------------
// 3D Observer Self-Reflection Marker (hollow square frame + +Y up-notch + -Z gaze arrow)
// Tested analytically against continuous Verlet ray segments in camera-local space
// strictly after crossing >= 1 wormhole throat and returning to uStartUniverse.
// ---------------------------------------------------------------------------
const float SELF_MARKER_BOUND_R2 = 0.2916; // 0.54^2 strictly encloses frame + notch + forward cone

bool intersectSegmentBox(
  vec3 p0,
  vec3 d,
  vec3 bMin,
  vec3 bMax,
  out float hitT,
  out vec3 hitNormal
) {
  float tMin = 0.0;
  float tMax = 1.0;
  vec3 nMin = vec3(0.0, 0.0, 1.0);

  if (abs(d.x) < 1e-7) {
    if (p0.x < bMin.x || p0.x > bMax.x) return false;
  } else {
    float inv = 1.0 / d.x;
    float t1 = (bMin.x - p0.x) * inv;
    float t2 = (bMax.x - p0.x) * inv;
    float s = -1.0;
    if (t1 > t2) { float tmp = t1; t1 = t2; t2 = tmp; s = 1.0; }
    if (t1 > tMin) { tMin = t1; nMin = vec3(s, 0.0, 0.0); }
    tMax = min(tMax, t2);
    if (tMin > tMax) return false;
  }

  if (abs(d.y) < 1e-7) {
    if (p0.y < bMin.y || p0.y > bMax.y) return false;
  } else {
    float inv = 1.0 / d.y;
    float t1 = (bMin.y - p0.y) * inv;
    float t2 = (bMax.y - p0.y) * inv;
    float s = -1.0;
    if (t1 > t2) { float tmp = t1; t1 = t2; t2 = tmp; s = 1.0; }
    if (t1 > tMin) { tMin = t1; nMin = vec3(0.0, s, 0.0); }
    tMax = min(tMax, t2);
    if (tMin > tMax) return false;
  }

  if (abs(d.z) < 1e-7) {
    if (p0.z < bMin.z || p0.z > bMax.z) return false;
  } else {
    float inv = 1.0 / d.z;
    float t1 = (bMin.z - p0.z) * inv;
    float t2 = (bMax.z - p0.z) * inv;
    float s = -1.0;
    if (t1 > t2) { float tmp = t1; t1 = t2; t2 = tmp; s = 1.0; }
    if (t1 > tMin) { tMin = t1; nMin = vec3(0.0, 0.0, s); }
    tMax = min(tMax, t2);
    if (tMin > tMax) return false;
  }

  hitT = tMin;
  hitNormal = nMin;
  return true;
}

bool intersectSegmentForwardCone(
  vec3 p0,
  vec3 d,
  out float hitT,
  out vec3 hitNormal
) {
  const float apexZ = -0.49;
  const float baseZ = -0.31;
  const float h = baseZ - apexZ;
  const float rBase = 0.082;
  const float k = rBase / h;
  const float k2 = k * k;

  bool hit = false;
  float bestT = 2.0;
  vec3 bestN = vec3(0.0, 0.0, -1.0);

  float oz = p0.z - apexZ;
  float a = d.x * d.x + d.y * d.y - k2 * d.z * d.z;
  float b = 2.0 * (p0.x * d.x + p0.y * d.y - k2 * oz * d.z);
  float c = p0.x * p0.x + p0.y * p0.y - k2 * oz * oz;

  if (abs(a) > 1e-8) {
    float disc = b * b - 4.0 * a * c;
    if (disc >= 0.0) {
      float sq = sqrt(disc);
      float inv2a = 0.5 / a;
      for (int s = 0; s < 2; s++) {
        float t = (s == 0) ? (-b - sq) * inv2a : (-b + sq) * inv2a;
        if (t >= 0.0 && t <= 1.0 && t < bestT) {
          vec3 q = p0 + d * t;
          float qz = q.z - apexZ;
          if (qz >= 0.0 && qz <= h) {
            bestT = t;
            bestN = normalize(vec3(q.x, q.y, -k2 * qz));
            hit = true;
          }
        }
      }
    }
  } else if (abs(b) > 1e-8) {
    float t = -c / b;
    if (t >= 0.0 && t <= 1.0 && t < bestT) {
      vec3 q = p0 + d * t;
      float qz = q.z - apexZ;
      if (qz >= 0.0 && qz <= h) {
        bestT = t;
        bestN = normalize(vec3(q.x, q.y, -k2 * qz));
        hit = true;
      }
    }
  }

  if (abs(d.z) > 1e-7) {
    float tCap = (baseZ - p0.z) / d.z;
    if (tCap >= 0.0 && tCap <= 1.0 && tCap < bestT) {
      vec3 q = p0 + d * tCap;
      if (q.x * q.x + q.y * q.y <= rBase * rBase) {
        bestT = tCap;
        bestN = vec3(0.0, 0.0, 1.0);
        hit = true;
      }
    }
  }

  hitT = bestT;
  hitNormal = bestN;
  return hit;
}

// Returns part ID: 0 = miss, 1 = square frame, 2 = forward gaze arrow/dot, 3 = top +Y up-notch
int testSelfMarkerWorldSegment(
  vec3 worldA,
  vec3 worldB,
  vec4 camQuat,
  out vec3 hitLocalPos,
  out vec3 hitLocalNormal
) {
  hitLocalPos = vec3(0.0);
  hitLocalNormal = vec3(0.0, 0.0, 1.0);

  vec3 segA = worldA - uCameraPos;
  vec3 segB = worldB - uCameraPos;
  vec3 segAB = segB - segA;
  float abLen2 = dot(segAB, segAB);
  float tClosest = abLen2 > 1e-10 ? clamp(-dot(segA, segAB) / abLen2, 0.0, 1.0) : 0.0;
  vec3 closestPt = segA + segAB * tClosest;
  if (dot(closestPt, closestPt) > SELF_MARKER_BOUND_R2) {
    return 0;
  }

  vec3 p0 = quatRotateInv(camQuat, segA);
  vec3 p1 = quatRotateInv(camQuat, segB);
  vec3 d = p1 - p0;

  const float S = 0.28;
  const float T = 0.042;
  const float Sin = S - T;
  const float D = 0.026;

  int bestPart = 0;
  float bestT = 2.0;
  vec3 bestN = vec3(0.0, 0.0, 1.0);

  float tHit;
  vec3 nHit;

  // 1. Hollow 3D square frame (4 perimeter rails)
  if (intersectSegmentBox(p0, d, vec3(-S, Sin, -D), vec3(S, S, D), tHit, nHit) && tHit < bestT) {
    bestT = tHit; bestN = nHit; bestPart = 1;
  }
  if (intersectSegmentBox(p0, d, vec3(-S, -S, -D), vec3(S, -Sin, D), tHit, nHit) && tHit < bestT) {
    bestT = tHit; bestN = nHit; bestPart = 1;
  }
  if (intersectSegmentBox(p0, d, vec3(-S, -Sin, -D), vec3(-Sin, Sin, D), tHit, nHit) && tHit < bestT) {
    bestT = tHit; bestN = nHit; bestPart = 1;
  }
  if (intersectSegmentBox(p0, d, vec3(Sin, -Sin, -D), vec3(S, Sin, D), tHit, nHit) && tHit < bestT) {
    bestT = tHit; bestN = nHit; bestPart = 1;
  }

  // 2. Top +Y orientation notch (immediately signals upside-down flips)
  if (intersectSegmentBox(p0, d, vec3(-0.032, S, -D), vec3(0.032, S + 0.092, D), tHit, nHit) && tHit < bestT) {
    bestT = tHit; bestN = nHit; bestPart = 3;
  }

  // 3. Center reticle dot + forward gaze indicator shaft along -Z
  if (intersectSegmentBox(p0, d, vec3(-0.028, -0.028, -0.028), vec3(0.028, 0.028, 0.028), tHit, nHit) && tHit < bestT) {
    bestT = tHit; bestN = nHit; bestPart = 2;
  }
  if (intersectSegmentBox(p0, d, vec3(-0.02, -0.02, -0.34), vec3(0.02, 0.02, -0.028), tHit, nHit) && tHit < bestT) {
    bestT = tHit; bestN = nHit; bestPart = 2;
  }

  // 4. Forward gaze conical tip pointing along -Z
  if (intersectSegmentForwardCone(p0, d, tHit, nHit) && tHit < bestT) {
    bestT = tHit; bestN = nHit; bestPart = 2;
  }

  if (bestPart > 0) {
    hitLocalPos = p0 + d * bestT;
    hitLocalNormal = bestN;
  }
  return bestPart;
}

vec3 shadeSelfMarker(int part, vec3 localPos, vec3 localNormal, vec3 localRayDir) {
  vec3 haloCol = uThemeIsDark > 0.5 ? vec3(0.04, 0.06, 0.1) : vec3(0.96, 0.97, 0.99);
  vec3 keyLight = normalize(vec3(0.45, 0.72, -0.52));
  float ndl = 0.5 + 0.5 * dot(localNormal, keyLight);
  float viewAlign = abs(dot(localNormal, normalize(localRayDir)));
  float shade = mix(0.68, 1.08, ndl);

  if (part == 2) {
    // Forward gaze indicator (-Z arrow & center dot): high-contrast warm/secondary accent
    vec3 base = mix(uThemePal[19], uThemePal[20], 0.35);
    vec3 col = clamp(base * shade, 0.0, 1.0);
    float rim = 1.0 - smoothstep(0.18, 0.42, viewAlign);
    return mix(col, haloCol, rim * 0.42);
  }

  if (part == 3) {
    // Top +Y orientation notch: bright crisp indicator
    vec3 base = mix(uThemePal[14], uThemePal[35], 0.38);
    vec3 col = clamp(base * shade, 0.0, 1.0);
    float rim = 1.0 - smoothstep(0.16, 0.38, viewAlign);
    return mix(col, haloCol, rim * 0.4);
  }

  // Square frame: subtle front (-Z facing) vs back (+Z facing) tint + crisp edge hairline
  bool isFrontFace = localNormal.z < -0.5;
  bool isBackFace = localNormal.z > 0.5;
  vec3 frontCol = mix(uThemePal[13], uThemePal[14], 0.45);
  vec3 backCol = mix(uThemePal[13], uThemePal[21], 0.35);
  vec3 sideCol = mix(uThemePal[13], uThemePal[35], 0.15);
  vec3 base = isFrontFace ? frontCol : (isBackFace ? backCol : sideCol);
  vec3 col = clamp(base * shade, 0.0, 1.0);

  // Subtle dark/light contrasting border along the outer & inner perimeter of the square
  const float S = 0.28;
  const float Sin = S - 0.042;
  float maxXY = max(abs(localPos.x), abs(localPos.y));
  float edgeDist = min(abs(S - maxXY), abs(maxXY - Sin));
  float borderMask = 1.0 - smoothstep(0.004, 0.011, edgeDist);
  return mix(col, haloCol, borderMask * 0.55);
}

// ---------------------------------------------------------------------------
// 3D Rolling Explorer Particles (raymarched spheres visible across all wormholes)
// ---------------------------------------------------------------------------
vec3 particleBaseColor(int colorIdx) {
  int idx = colorIdx - (colorIdx / 6) * 6;
  if (idx < 0) idx += 6;
  if (idx == 0) return vec3(0.22, 0.74, 0.97); // sky cyan
  if (idx == 1) return vec3(0.98, 0.75, 0.14); // warm amber
  if (idx == 2) return vec3(0.20, 0.83, 0.60); // emerald
  if (idx == 3) return vec3(0.98, 0.44, 0.52); // coral rose
  if (idx == 4) return vec3(0.75, 0.52, 0.99); // violet
  return vec3(0.98, 0.45, 0.09);               // solar orange
}

bool testParticlesWorldSegment(
  vec3 worldA,
  vec3 worldB,
  int uIdx,
  out float bestHitT,
  out vec3 hitNormal,
  out vec4 hitQuat,
  out vec3 hitMeta
) {
  bestHitT = 2.0;
  hitNormal = vec3(0.0, 1.0, 0.0);
  hitQuat = vec4(0.0, 0.0, 0.0, 1.0);
  hitMeta = vec3(0.0);

  if (uParticleCount <= 0 || uIdx < 0 || uIdx >= MAX_PARTICLE_UNIVERSE_BUCKETS) return false;
  vec2 range = uParticleUniRange[uIdx];
  int count = int(floor(range.y + 0.5));
  if (count <= 0) return false;
  int offset = int(floor(range.x + 0.5));

  // O(1) per-universe bounding-sphere reject on continuous segment A -> B
  vec4 bound = uParticleUniBound[uIdx];
  vec3 ab = worldB - worldA;
  float abLen2 = dot(ab, ab);
  vec3 aToBound = worldA - bound.xyz;
  float tClosest = abLen2 > 1e-10 ? clamp(-dot(aToBound, ab) / abLen2, 0.0, 1.0) : 0.0;
  vec3 closest = aToBound + ab * tClosest;
  if (dot(closest, closest) > bound.w * bound.w) return false;

  bool hitAny = false;
  for (int k = 0; k < MAX_EXPLORER_PARTICLES; k++) {
    if (k >= count) break;
    int row = offset + k;
    vec4 t0 = texelFetch(uParticleData, ivec2(0, row), 0);
    vec3 center = t0.xyz;
    float r = max(t0.w, 0.02);

    vec3 oc = worldA - center;
    float b = dot(oc, ab);
    float c = dot(oc, oc) - r * r;
    if (c <= 0.0) {
      // Segment starts inside sphere; ignore self-occluding interior unless heading out
      continue;
    }
    if (b >= 0.0) continue;
    float disc = b * b - abLen2 * c;
    if (disc < 0.0) continue;

    float t = (-b - sqrt(disc)) / max(abLen2, 1e-10);
    if (t >= 0.0 && t <= 1.0 && t < bestHitT) {
      bestHitT = t;
      vec3 hitPos = worldA + ab * t;
      hitNormal = normalize(hitPos - center);
      hitQuat = texelFetch(uParticleData, ivec2(1, row), 0);
      vec4 t2 = texelFetch(uParticleData, ivec2(2, row), 0);
      hitMeta = t2.yzw; // (colorIndex, speedNorm, crossings)
      hitAny = true;
    }
  }
  return hitAny;
}

vec3 shadeParticleBall(
  vec3 worldNormal,
  vec3 worldRayDir,
  vec4 rollQuat,
  vec3 meta
) {
  int colorIdx = int(floor(meta.x + 0.5));
  float speedNorm = clamp(meta.y, 0.0, 1.0);
  float crossings = meta.z;

  vec3 baseCol = particleBaseColor(colorIdx);
  vec3 viewDir = normalize(-worldRayDir);

  // Rotate surface normal into the ball's live rolling frame to reveal 3D spin
  vec3 localN = quatRotateInv(normalize(rollQuat), worldNormal);

  // Crisp precision-sphere markings: equatorial band, orthogonal meridian seams, polar pips
  float eqBand = 1.0 - smoothstep(0.11, 0.16, abs(localN.y));
  float merX = 1.0 - smoothstep(0.055, 0.095, abs(localN.x));
  float merZ = 1.0 - smoothstep(0.055, 0.095, abs(localN.z));
  float polarPip = smoothstep(0.89, 0.94, abs(localN.y));
  float hemisphereTint = smoothstep(-0.04, 0.04, localN.y);

  vec3 darkShell = baseCol * 0.62;
  vec3 lightShell = mix(baseCol, vec3(1.0), 0.16);
  vec3 albedo = mix(darkShell, lightShell, hemisphereTint);

  // High-contrast equatorial stripe + crisp meridian grooves
  vec3 stripeCol = uThemeIsDark > 0.5 ? vec3(0.95, 0.97, 1.0) : vec3(0.09, 0.12, 0.18);
  vec3 grooveCol = mix(baseCol * 0.25, vec3(0.05, 0.07, 0.11), 0.55);
  albedo = mix(albedo, grooveCol, max(merX, merZ) * 0.55);
  albedo = mix(albedo, stripeCol, eqBand * 0.88);
  albedo = mix(albedo, stripeCol, polarPip * 0.72);

  // 3-point studio shading: warm key, cool hemisphere fill, crisp specular + Fresnel rim
  vec3 keyDir = normalize(vec3(0.55, 0.76, 0.34));
  vec3 fillDir = normalize(vec3(-0.65, -0.32, -0.68));
  float diffKey = max(dot(worldNormal, keyDir), 0.0);
  float diffFill = max(dot(worldNormal, fillDir), 0.0);
  float hemi = 0.5 + 0.5 * worldNormal.y;

  vec3 halfVec = normalize(keyDir + viewDir);
  float spec = pow(max(dot(worldNormal, halfVec), 0.0), 42.0);
  float fresnel = pow(1.0 - max(dot(worldNormal, viewDir), 0.0), 3.0);

  vec3 ambient = mix(vec3(0.14, 0.18, 0.24), vec3(0.28, 0.32, 0.38), hemi);
  vec3 lit = albedo * (ambient + diffKey * vec3(1.04, 1.0, 0.94) + diffFill * vec3(0.22, 0.28, 0.36));
  lit += vec3(1.0, 0.99, 0.96) * spec * 0.58;

  // Subtle rim highlight (slightly brighter after throat crossings or at high velocity)
  vec3 rimTint = crossings >= 1.0 ? mix(baseCol, vec3(1.0), 0.55) : mix(baseCol, vec3(0.92, 0.97, 1.0), 0.45);
  lit += rimTint * fresnel * (0.48 + 0.22 * speedNorm);

  return clamp(lit, 0.0, 1.0);
}

UniverseParams fetchUniverse(int uIdx) {
  int safeIdx = clamp(uIdx, 0, max(uUniverseCount - 1, 0));
  vec4 t0 = texelFetch(uUniverseData, ivec2(0, safeIdx), 0);
  vec4 t1 = texelFetch(uUniverseData, ivec2(1, safeIdx), 0);
  vec4 t2 = texelFetch(uUniverseData, ivec2(2, safeIdx), 0);
  vec4 t3 = texelFetch(uUniverseData, ivec2(3, safeIdx), 0);
  vec4 t4 = texelFetch(uUniverseData, ivec2(4, safeIdx), 0);

  UniverseParams u;
  u.skyMode = int(floor(t0.x + 0.5));
  u.texLayer = int(floor(t0.y + 0.5));
  u.isHdr = int(floor(t0.z + 0.5));
  u.exposure = t0.w;
  u.gridCells = t1.xy;
  u.rot = t1.zw;
  u.colorLon = t2.xyz;
  u.mouthOffset = int(floor(t2.w + 0.5));
  u.colorLat = t3.xyz;
  u.mouthCount = int(floor(t3.w + 0.5));
  u.clusterCenter = t4.xyz;
  u.clusterRadius = t4.w;
  return u;
}

MouthParams fetchMouth(int mIdx) {
  int safeIdx = clamp(mIdx, 0, max(uMouthCount - 1, 0));
  vec4 t0 = texelFetch(uMouthData, ivec2(0, safeIdx), 0);
  vec4 t1 = texelFetch(uMouthData, ivec2(1, safeIdx), 0);
  vec4 t2 = texelFetch(uMouthData, ivec2(2, safeIdx), 0);
  vec4 t3 = texelFetch(uMouthData, ivec2(3, safeIdx), 0);

  MouthParams m;
  m.center = t0.xyz;
  m.radius = max(t0.w, 0.001);
  m.quat = t1;
  m.scale = max(t2.xyz, vec3(0.05));
  int packedShapeField = int(floor(t2.w + 0.5));
  m.fieldType = packedShapeField / 4096;
  m.shape = packedShapeField - m.fieldType * 4096;
  m.gravityRatio = t3.x;
  m.universeIdx = int(floor(t3.y + 0.5));
  m.destUniverseIdx = int(floor(t3.z + 0.5));
  m.destMouthIdx = int(floor(t3.w + 0.5));
  return m;
}

// Core primitives, composed shapes, sdMouth, and sdfMouthNormal specialized to active shapes.
/*SDF_LIBRARY_AND_EVAL*/

// Two-tier near/far-field evaluator:
// - Spheres (shape == 0) always stay analytical (exact 1-tap SDF + exact p/(s*s) normal).
// - Complex non-sphere shapes within farStart use exact oriented SDF + 4-tap tetrahedral gradient.
// - Beyond farEnd, complex shapes blend smoothly into a fast analytical radial field with zero seam.
void evalMouthField(
  MouthParams m,
  vec3 position,
  bool allowFarApprox,
  out float gap,
  out vec3 outwardN,
  out vec3 localPos,
  out vec3 localN,
  out float dist,
  out float effectiveR,
  out float maxExtent,
  out bool isExactNear
) {
  vec3 worldOffset = position - m.center;
  dist = length(worldOffset);
  float minScale = min(m.scale.x, min(m.scale.y, m.scale.z));
  float maxScale = max(m.scale.x, max(m.scale.y, m.scale.z));
  effectiveR = max(m.radius * minScale, 0.001);
  maxExtent = m.radius * maxScale;

  bool useFar = allowFarApprox && (m.shape != 0);
  float farStart = maxExtent * (uAppMode == 1 ? 2.8 : 2.4);
  float farEnd = maxExtent * (uAppMode == 1 ? 3.8 : 3.2);

  if (useFar && dist >= farEnd) {
    float avgScale = (m.scale.x + m.scale.y + m.scale.z) * 0.33333333;
    gap = max(dist - m.radius * avgScale, 0.0);
    outwardN = dist > 1e-4 ? worldOffset / dist : vec3(0.0, 0.0, 1.0);
    localPos = vec3(0.0);
    localN = vec3(0.0, 0.0, 1.0);
    isExactNear = false;
    return;
  }

  localPos = quatRotateInv(m.quat, worldOffset);
/*EVAL_MOUTH_NEAR*/
  vec3 exactN = quatRotate(m.quat, localN);

  if (useFar && dist > farStart) {
    float blend = smoothstep(farStart, farEnd, dist);
    float avgScale = (m.scale.x + m.scale.y + m.scale.z) * 0.33333333;
    float farGap = max(dist - m.radius * avgScale, 0.0);
    vec3 farN = dist > 1e-4 ? worldOffset / dist : exactN;
    gap = mix(exactGap, farGap, blend);
    vec3 blendedN = mix(exactN, farN, blend);
    float bnLen = length(blendedN);
    outwardN = bnLen > 1e-5 ? blendedN / bnLen : exactN;
    isExactNear = false;
  } else {
    gap = exactGap;
    outwardN = exactN;
    isExactNear = true;
  }
}

// Evaluates mouth distortion acceleration according to m.fieldType:
//   0 = Attractor / Sink (existing inverse-square pull along -outwardN)
//   1 = Cusp / Fold Shear (asymmetric Whitney-cusp cubic shear aligned to m.quat & m.scale)
//   2 = Repeller / Barrier (inverted acceleration along +outwardN splitting flow across a ridge)
vec3 evalMouthAccel(
  MouthParams m,
  vec3 localPos,
  vec3 outwardN,
  float gap,
  float effectiveR
) {
  if (m.fieldType == 1) {
    vec3 lp = localPos / max(m.radius * m.scale, vec3(0.05));
    float r2 = dot(lp, lp);
    float env = exp(-0.36 * r2);
    float sdfMod = 1.0 / (1.0 + max(gap, 0.0) / max(effectiveR * 1.75, 0.1));
    // Asymmetric cubic cusp shear in mouth-local XY plane:
    // F_x = -(x^3 + 1.35 * y * x) + 0.65 * y, F_y = -0.55 * x^2 + 0.25 * x * y
    vec3 localShear = vec3(
      -(lp.x * lp.x * lp.x + 1.35 * lp.y * lp.x) + 0.65 * lp.y,
      -0.55 * lp.x * lp.x + 0.25 * lp.x * lp.y,
      0.0
    );
    float shearLen = length(localShear);
    localShear /= (1.0 + 0.12 * shearLen);
    vec3 worldShear = quatRotate(m.quat, localShear);
    float strength = 0.32 * m.gravityRatio * (LIGHT_SPEED * LIGHT_SPEED) / max(m.radius, 0.1);
    return worldShear * (strength * env * sdfMod);
  }

  float shell = effectiveR * 0.1;
  float gravityScale = m.radius * LIGHT_SPEED * LIGHT_SPEED;
  float denom = gap + m.radius * m.gravityRatio;
  float safe = max(denom, shell);
  float amount = m.gravityRatio / safe;
  float accelMag = gravityScale * amount * amount;
  if (m.fieldType == 2) {
    return outwardN * accelMag;
  }
  return -outwardN * accelMag;
}

vec2 directionToEquirect(vec3 dir, vec2 rot) {
  // Sample R^{-1} dir for a sky rotated by Rx(pitch) then Ry(yaw).
  // Both axes use the inverse: Rx(-pitch) first, then Ry(-yaw).
  float cx = cos(rot.y);
  float sx = sin(rot.y);
  vec3 pitched = vec3(
    dir.x,
    dir.y * cx + dir.z * sx,
    -dir.y * sx + dir.z * cx
  );
  float cy = cos(rot.x);
  float sy = sin(rot.x);
  vec3 rDir = vec3(
    pitched.x * cy - pitched.z * sy,
    pitched.y,
    pitched.x * sy + pitched.z * cy
  );

  // Align +Z (dir = (0, 0, 1) directly facing wormhole) to image center u = 0.5, v = 0.5
  float u = fract((atan(rDir.z, rDir.x) - 0.5 * PI) / PI2 + 0.5);
  float v = clamp(asin(clamp(rDir.y, -1.0, 1.0)) / PI + 0.5, 0.001, 0.999);
  return vec2(u, v);
}

vec2 directionToEquirectDiagnostic(vec3 dir, vec2 rot, out float cosLat) {
  float cx = cos(rot.y);
  float sx = sin(rot.y);
  vec3 pitched = vec3(
    dir.x,
    dir.y * cx + dir.z * sx,
    -dir.y * sx + dir.z * cx
  );
  float cy = cos(rot.x);
  float sy = sin(rot.x);
  vec3 rDir = vec3(
    pitched.x * cy - pitched.z * sy,
    pitched.y,
    pitched.x * sy + pitched.z * cy
  );

  float clampedY = clamp(rDir.y, -1.0, 1.0);
  cosLat = sqrt(max(1.0 - clampedY * clampedY, 1e-6));
  float u = fract((atan(rDir.z, rDir.x) - 0.5 * PI) / PI2 + 0.5);
  float v = asin(clampedY) / PI + 0.5;
  return vec2(u, v);
}

vec3 hslToRgb(float h, float s, float l) {
  vec3 rgb = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return l + s * (rgb - 0.5) * (1.0 - abs(2.0 * l - 1.0));
}

// Distinct flat muted/pastel tint per discrete (universe, crossings) phase region
vec3 diagnosticRegionColor(int uIdx, int crossings, bool hitCap) {
  if (hitCap) {
    return uThemePal[27];
  }
  int slot = (uIdx + crossings * 2) % 6;
  if (slot < 0) slot += 6;
  vec3 base = uThemePal[28 + slot];
  float band = mod(float(crossings), 3.0) / 2.0;
  vec3 modTarget = uThemeIsDark > 0.5 ? min(base * 1.38 + vec3(0.03), vec3(1.0)) : base * 0.84;
  return mix(base, modTarget, band * 0.45);
}

float gridLine(float coord, float cells, float derivCoord) {
  float x = coord * cells;
  float distToLine = min(fract(x), 1.0 - fract(x));
  // Cap filter width strictly below 0.5 (0.32 * 1.35 = 0.432) so extreme derivative
  // jumps across discontinuities can never light up the empty centers of grid cells.
  float fw = clamp(derivCoord * cells, 0.0, 0.32);
  float width = max(fw * 1.35, 0.018);
  return 1.0 - smoothstep(width * 0.15, width, distToLine);
}

// Longitude (U) uses verticalColor, latitude (V) uses horizontalColor, with optional
// per-line color overrides fetched from uGridLineOverrides for spatial landmarks/waypoints.
vec3 proceduralGrid(
  vec2 uv,
  vec2 uvDeriv,
  int safeUIdx,
  vec2 cells,
  vec3 verticalColor,
  vec3 horizontalColor
) {
  float cols = max(cells.x, 1.0);
  float rows = max(cells.y, 1.0);
  float vertical = gridLine(uv.x, cols, uvDeriv.x);
  float horizontal = gridLine(uv.y, rows, uvDeriv.y);

  vec3 lonCol = verticalColor;
  if (vertical > 0.001) {
    int colCount = max(int(floor(cols + 0.5)), 1);
    int lonIdx = int(floor(uv.x * cols + 0.5)) % colCount;
    if (lonIdx < 0) lonIdx += colCount;
    if (lonIdx < GRID_OVERRIDE_MAX_LON) {
      vec4 ov = texelFetch(uGridLineOverrides, ivec2(lonIdx, safeUIdx), 0);
      if (ov.a > 0.5) lonCol = ov.rgb;
    }
  }

  vec3 latCol = horizontalColor;
  if (horizontal > 0.001) {
    int rowCount = max(int(floor(rows + 0.5)), 1);
    int latIdx = clamp(int(floor(uv.y * rows + 0.5)), 0, rowCount);
    if (latIdx < GRID_OVERRIDE_MAX_LAT) {
      vec4 ov = texelFetch(uGridLineOverrides, ivec2(GRID_OVERRIDE_LAT_OFFSET + latIdx, safeUIdx), 0);
      if (ov.a > 0.5) latCol = ov.rgb;
    }
  }

  vec3 col = uThemePal[0];
  col = mix(col, lonCol, vertical);
  col = mix(col, latCol, horizontal * (1.0 - vertical * 0.35));
  return clamp(col, 0.0, 1.0);
}

// ACES Filmic tone mapping (Narkowicz 2015) + IEC sRGB OETF for linear HDRIs
vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
  vec3 clamped = max(c, vec3(0.0));
  vec3 low = clamped * 12.92;
  vec3 high = 1.055 * pow(clamped, vec3(1.0 / 2.4)) - 0.055;
  return mix(low, high, step(vec3(0.0031308), clamped));
}

vec3 sampleSkyLayer(vec2 uv, int layer, int isHdr, float exposure) {
  vec3 rgb = texture(uSkyArray, vec3(uv, float(layer))).rgb;
  if (isHdr == 1) {
    rgb = max(rgb, vec3(0.0)) * max(exposure, 0.0);
    rgb = linearToSrgb(acesToneMap(rgb));
  }
  return rgb;
}

vec3 sampleUniverse(vec3 dir, int uIdx) {
  int safeIdx = clamp(uIdx, 0, max(uUniverseCount - 1, 0));
  UniverseParams u = fetchUniverse(safeIdx);
  vec2 uv = directionToEquirect(dir, u.rot);
  // Evaluate unwrapped screen-space derivatives unconditionally in uniform control
  // flow before branching between procedural grid and sky texture modes.
  float duDx = dFdx(uv.x);
  duDx -= round(duDx);
  float duDy = dFdy(uv.x);
  duDy -= round(duDy);
  vec2 uvDeriv = vec2(abs(duDx) + abs(duDy), fwidth(uv.y));
  if (u.skyMode == 0 || u.texLayer < 0) {
    return proceduralGrid(uv, uvDeriv, safeIdx, u.gridCells, u.colorLon, u.colorLat);
  }
  return sampleSkyLayer(uv, u.texLayer, u.isHdr, u.exposure);
}

float sdSegment2d(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}

// Distinct analytical phase-regime palette for Catastrophe Lab multi-sheeted regions.
vec3 catastropheRegimeColor(int universeIdx, int crossings, float signedRatio2d, bool hitBounceCap) {
  if (hitBounceCap) {
    return uThemePal[3];
  }
  if (universeIdx == 0 && crossings == 0) {
    vec3 flatSheet = uThemePal[1];
    // Upside-down copy of the same sheet (det J < 0), kept distinct from phase-regime fills.
    vec3 foldedSheet = uThemePal[2];
    return signedRatio2d < 0.0 ? foldedSheet : flatSheet;
  }
  int idx = universeIdx - (universeIdx / 6) * 6;
  if (idx < 0) idx += 6;
  vec3 base = uThemePal[4 + idx];

  float depthShift = clamp(float(max(crossings - 1, 0)) * 0.12, 0.0, 0.36);
  vec3 shiftTarget = uThemeIsDark > 0.5 ? (base * 1.45 + vec3(0.04)) : (base * 0.82);
  vec3 tinted = mix(base, shiftTarget, depthShift);
  if (signedRatio2d < 0.0) {
    tinted = mix(tinted, uThemePal[2], 0.38);
  }
  return tinted;
}

vec3 evalCartesianGrid(
  vec2 finalXY,
  vec2 dFinalX,
  vec2 dFinalY,
  float density,
  vec3 baseCol
) {
  float safeDensity = max(density, 0.25);
  vec2 gCoord = finalXY * safeDensity;
  vec2 gDeriv = max(abs(dFinalX * safeDensity) + abs(dFinalY * safeDensity), vec2(1e-5));

  vec2 gridDist = abs(fract(gCoord - 0.5) - 0.5) / gDeriv;
  float lineX = 1.0 - smoothstep(0.45, 1.35, gridDist.x);
  float lineY = 1.0 - smoothstep(0.45, 1.35, gridDist.y);

  // Softly fade moire where manifold folds compress cells below ~2px
  lineX *= 1.0 - smoothstep(0.32, 0.72, gDeriv.x);
  lineY *= 1.0 - smoothstep(0.32, 0.72, gDeriv.y);

  // Calibrated origin axes (final x = 0, final y = 0)
  vec2 axisDeriv = max(abs(dFinalX) + abs(dFinalY), vec2(1e-5));
  float axisX = 1.0 - smoothstep(0.65, 1.75, abs(finalXY.x) / axisDeriv.x);
  float axisY = 1.0 - smoothstep(0.65, 1.75, abs(finalXY.y) / axisDeriv.y);

  vec3 col = baseCol;
  col = mix(col, uThemePal[10], lineX * 0.62);
  col = mix(col, uThemePal[11], lineY * 0.55);
  col = mix(col, uThemePal[12], max(axisX, axisY) * 0.82);
  return col;
}

float stixArrowShaftTrim(int styleId) {
  if (styleId == 4) return 0.46;
  if (styleId == 5) return 0.44;
  if (styleId == 6 || styleId == 13) return 0.52;
  if (styleId == 9) return 0.58;
  if (styleId == 10) return 0.45;
  if (styleId == 11 || styleId == 12) return 1.0;
  return 0.0;
}

float sdParabolicHalfArc(vec2 a, float xTip, float xBack, float W) {
  vec2 p0 = vec2(xTip, 0.0);
  vec2 p1 = vec2(mix(xTip, xBack, 0.09), W * 0.30);
  vec2 p2 = vec2(mix(xTip, xBack, 0.34), W * 0.58);
  vec2 p3 = vec2(mix(xTip, xBack, 0.67), W * 0.82);
  vec2 p4 = vec2(xBack, W);
  float d = sdSegment2d(a, p0, p1);
  d = min(d, sdSegment2d(a, p1, p2));
  d = min(d, sdSegment2d(a, p2, p3));
  d = min(d, sdSegment2d(a, p3, p4));
  return d;
}

// Signed distance to any of the 14 STIXGeneral delimiter arrowheads in tip-local
// coordinates (tip at (0, 0), pointing +X, spanning x in [-L, 0], y in [-W, +W]).
float sdStixArrowHead(vec2 p, float L, float W, int styleId) {
  vec2 a = vec2(p.x, abs(p.y));

  if (styleId == 0) {
    // ) Paren Arc
    return sdParabolicHalfArc(a, 0.0, -L, W);
  }
  if (styleId == 1) {
    // ] Square Bracket
    return min(
      sdSegment2d(a, vec2(0.0, 0.0), vec2(0.0, W)),
      sdSegment2d(a, vec2(0.0, W), vec2(-L, W))
    );
  }
  if (styleId == 2) {
    // } Curly Brace
    vec2 c0 = vec2(0.0, 0.0);
    vec2 c1 = vec2(-L * 0.38, W * 0.16);
    vec2 c2 = vec2(-L * 0.48, W * 0.52);
    vec2 c3 = vec2(-L * 0.58, W * 0.86);
    vec2 c4 = vec2(-L, W);
    float d = sdSegment2d(a, c0, c1);
    d = min(d, sdSegment2d(a, c1, c2));
    d = min(d, sdSegment2d(a, c2, c3));
    d = min(d, sdSegment2d(a, c3, c4));
    return d;
  }
  if (styleId == 3) {
    // ⟩ Angle Chevron
    return sdSegment2d(a, vec2(0.0, 0.0), vec2(-L, W));
  }
  if (styleId == 4) {
    // ⟧ Double Square
    float ix = -L * 0.46;
    float d = sdSegment2d(a, vec2(0.0, 0.0), vec2(0.0, W));
    d = min(d, sdSegment2d(a, vec2(ix, 0.0), vec2(ix, W)));
    d = min(d, sdSegment2d(a, vec2(0.0, W), vec2(-L, W)));
    return d;
  }
  if (styleId == 5) {
    // ⟫ Double Angle
    float leg = L * 0.72;
    float sh = L * 0.44;
    return min(
      sdSegment2d(a, vec2(0.0, 0.0), vec2(-leg, W)),
      sdSegment2d(a, vec2(-sh, 0.0), vec2(-sh - leg, W))
    );
  }
  if (styleId == 6) {
    // ⦊ Bevel Bar
    float ix = -L * 0.52;
    float sy = W * 0.52;
    float by = W * 0.77;
    float d = sdSegment2d(a, vec2(0.0, 0.0), vec2(0.0, sy));
    d = min(d, sdSegment2d(a, vec2(0.0, sy), vec2(-L, W)));
    d = min(d, sdSegment2d(a, vec2(ix, 0.0), vec2(ix, by)));
    return d;
  }
  if (styleId == 7) {
    // ⟯ Slim Paren (flatter vertical middle with tapered tips)
    vec2 s0 = vec2(0.0, 0.0);
    vec2 s1 = vec2(-L * 0.03, W * 0.36);
    vec2 s2 = vec2(-L * 0.14, W * 0.64);
    vec2 s3 = vec2(-L * 0.38, W * 0.86);
    vec2 s4 = vec2(-L * 0.72, W);
    float d = sdSegment2d(a, s0, s1);
    d = min(d, sdSegment2d(a, s1, s2));
    d = min(d, sdSegment2d(a, s2, s3));
    d = min(d, sdSegment2d(a, s3, s4));
    return d;
  }
  if (styleId == 8) {
    // 〕 Tortoise Shell
    float sy = W * 0.52;
    return min(
      sdSegment2d(a, vec2(0.0, 0.0), vec2(0.0, sy)),
      sdSegment2d(a, vec2(0.0, sy), vec2(-L, W))
    );
  }
  if (styleId == 9) {
    // ⦄ Hollow Curly
    float ix = -L * 0.58;
    float d = sdSegment2d(a, vec2(ix, 0.0), vec2(ix, W));
    d = min(d, sdSegment2d(a, vec2(ix, W), vec2(-L, W)));
    vec2 c0 = vec2(0.0, 0.0);
    vec2 c1 = vec2(-L * 0.28, W * 0.18);
    vec2 c2 = vec2(-L * 0.34, W * 0.56);
    vec2 c3 = vec2(-L * 0.42, W * 0.88);
    vec2 c4 = vec2(ix, W);
    d = min(d, sdSegment2d(a, c0, c1));
    d = min(d, sdSegment2d(a, c1, c2));
    d = min(d, sdSegment2d(a, c2, c3));
    d = min(d, sdSegment2d(a, c3, c4));
    return d;
  }
  if (styleId == 10) {
    // ⦆ Crescent Paren
    return min(
      sdParabolicHalfArc(a, 0.0, -L, W),
      sdParabolicHalfArc(a, -L * 0.45, -L, W)
    );
  }
  if (styleId == 11) {
    // ⦈ D-Lens
    return min(
      sdParabolicHalfArc(a, 0.0, -L, W),
      sdSegment2d(a, vec2(-L, 0.0), vec2(-L, W))
    );
  }
  if (styleId == 12) {
    // ▷ Hollow Triangle
    return min(
      sdSegment2d(a, vec2(0.0, 0.0), vec2(-L, W)),
      sdSegment2d(a, vec2(-L, 0.0), vec2(-L, W))
    );
  }
  // 13: ⦘ Solid Tortoise
  float ix = -L * 0.52;
  float sy = W * 0.52;
  float by = W * 0.77;
  vec2 nTop = normalize(vec2(by - sy, -ix));
  float dFill = max(max(a.x, ix - a.x), dot(a - vec2(0.0, sy), nTop));
  float dWing = sdSegment2d(a, vec2(ix, by), vec2(-L, W));
  return min(dFill, dWing);
}

// Procedural 2D displacement arrow overlay in control space: returns vec2(alpha, normalizedMag).
vec2 evalDisplacementArrow(vec2 startXY, vec2 disp, float orthoScale, float pixelWorld, int styleId) {
  float dLen = length(disp);
  float magNorm = clamp(dLen / max(orthoScale * 0.65, 0.25), 0.0, 1.0);
  if (dLen < 1e-4) return vec2(0.0, 0.0);

  float cellSize = max(orthoScale / 6.5, 0.12);
  vec2 local = (fract(startXY / cellSize + 0.5) - 0.5) * cellSize;
  vec2 dir = disp / dLen;
  vec2 perp = vec2(-dir.y, dir.x);
  vec2 q = vec2(dot(local, dir), dot(local, perp));

  float shaftHalf = cellSize * mix(0.14, 0.38, smoothstep(0.02, 0.75, magNorm));
  float headLen = cellSize * 0.155;
  float headHalfW = cellSize * 0.108;
  float shaftEnd = max(-shaftHalf, shaftHalf - stixArrowShaftTrim(styleId) * headLen);

  float dShaft = sdSegment2d(q, vec2(-shaftHalf, 0.0), vec2(shaftEnd, 0.0));
  float dHead = sdStixArrowHead(q - vec2(shaftHalf, 0.0), headLen, headHalfW, styleId);
  float dArrow = min(dShaft, dHead);

  float strokeHalf = max(pixelWorld * 0.85, cellSize * 0.021);
  float aa = max(pixelWorld * 1.15, cellSize * 0.018);
  float alpha = (1.0 - smoothstep(strokeHalf, strokeHalf + aa, dArrow)) * smoothstep(0.015, 0.08, magNorm);
  return vec2(alpha, magNorm);
}

// Signed distance on the z = 0 control plane to the nearest mouth placed on the
// starting sheet. The zero contour is the door rim (the shape's edge), separate
// from the gold crease where det J = 0.
float controlPlaneDoorGap(vec2 xy) {
  int uIdx = clamp(uStartUniverse, 0, max(uUniverseCount - 1, 0));
  UniverseParams sheet = fetchUniverse(uIdx);
  int count = min(sheet.mouthCount, MAX_MOUTHS_PER_UNIVERSE);
  if (count <= 0) return 1e3;

  float best = 1e3;
  for (int k = 0; k < MAX_MOUTHS_PER_UNIVERSE; k++) {
    if (k >= count) break;
    MouthParams m = fetchMouth(sheet.mouthOffset + k);
    vec3 localPos = quatRotateInv(m.quat, vec3(xy, 0.0) - m.center);
    best = min(best, sdMouth(localPos, m.shape, m.radius, m.scale));
  }
  return best;
}

/*ISO_CLEAR*/

void main() {
  /*ISO_CLEAR_CALL*/
  vec2 p = (gl_FragCoord.xy / uResolution) * 2.0 - 1.0;
  p.x *= uResolution.x / max(uResolution.y, 1.0);

  const float ORTHO_START_Z = 4.0;
  const float ORTHO_END_Z = -4.0;
  float orthoScale = max(uOrthoScale, 0.25);

  vec3 camRayRaw = vec3(p * TAN_HALF_FOV, -1.0);
  vec3 ray;
  vec3 position;
  vec3 startPos;

  bool behindProjHorizon = false;

  if (uAppMode == 1) {
    // Catastrophe Lab: map screen coordinates through inverse 3x3 View Projection Matrix P^-1
    vec3 projWorld = uViewProjInv * vec3(p * orthoScale, 1.0);
    behindProjHorizon = projWorld.z <= 1e-4;
    float safeProjW = behindProjHorizon ? 1e-4 : projWorld.z;
    startPos = vec3(projWorld.xy / safeProjW + uControlCenter, ORTHO_START_Z);
    position = startPos;
    ray = vec3(0.0, 0.0, -1.0);

    // Formal Metric Mode (uSolverMode == 1): bypass 3D SDF raymarching completely
    if (uSolverMode == 1) {
      vec2 dStartX = dFdx(startPos.xy);
      vec2 dStartY = dFdy(startPos.xy);
      float basePixelWorld = (2.0 * orthoScale) / max(uResolution.y, 1.0);
      float pixelWorld = max(0.5 * (length(dStartX) + length(dStartY)), basePixelWorld * 0.25);

      if (behindProjHorizon) {
        vec3 hCol = uThemePal[1] * (uThemeIsDark > 0.5 ? 0.72 : 0.94);
        fragColor = vec4(hCol, 1.0);
        return;
      }

      vec3 metricBase = uThemePal[1];
      vec3 col = metricBase;

      // 1. Reuse flat Cartesian coordinate grid (g_ij = I_2 -> unwarped Euclidean lattice)
      if (uCatastropheLayers.x > 0.5) {
        col = evalCartesianGrid(startPos.xy, dStartX, dStartY, uControlGridDensity, col);
      }

      // 2. Concentric Euclidean geodesic distance rings & orthogonal radial straight geodesics
      vec2 rel = startPos.xy - uMetricPin;
      float r = length(rel);
      float dr = max(fwidth(r), pixelWorld);
      float ringAlpha = 0.0;
      float spokeAlpha = 0.0;
      float pinAlpha = 0.0;

      if (uMetricParams.x > 0.5) {
        // Concentric distance circles at r = 1, 2, 3, ...
        float ringPhase = abs(fract(r + 0.5) - 0.5);
        float ringPx = ringPhase / max(dr, 1e-5);
        float majorRing = (abs(fract(r * 0.5 + 0.5) - 0.5) < 0.05) ? 1.0 : 0.0;
        ringAlpha = (1.0 - smoothstep(0.65, 1.75, ringPx)) * smoothstep(0.18, 0.45, r);
        ringAlpha *= mix(0.52, 0.86, majorRing);

        // 8 straight Euclidean radial geodesics orthogonal to every distance ring
        float ang = atan(rel.y, rel.x);
        float sector = ang * (8.0 / PI2);
        float spokePhase = abs(fract(sector + 0.5) - 0.5);
        float spokeWorldDist = spokePhase * (PI2 / 8.0) * r;
        spokeAlpha = (1.0 - smoothstep(pixelWorld * 0.55, pixelWorld * 1.55, spokeWorldDist))
          * smoothstep(0.12, 0.32, r) * 0.42;

        // Reference pin reticle at uMetricPin
        float pinRing = 1.0 - smoothstep(pixelWorld * 0.65, pixelWorld * 1.65, abs(r - pixelWorld * 7.5));
        float pinDot = 1.0 - smoothstep(pixelWorld * 1.8, pixelWorld * 3.2, r);
        pinAlpha = max(pinRing * 0.9, pinDot);

        col = mix(col, uThemePal[24], spokeAlpha);
        col = mix(col, uThemePal[25], ringAlpha);
        col = mix(col, uThemePal[26], pinAlpha);
      }

      /*ISO_METRIC_WRITES*/

      fragColor = vec4(col, 1.0);
      return;
    }
  } else {
    ray = normalize(camRayRaw);
    ray = quatRotate(normalize(uCameraQuat), ray);
    position = uCameraPos;
    startPos = uCameraPos;
  }

  int currentUniverse = clamp(uStartUniverse, 0, max(uUniverseCount - 1, 0));
  UniverseParams activeU = fetchUniverse(currentUniverse);

  int maxCrossings = max(uMaxCrossings, 1);
  int crossings = 0;
  bool hitBounceCap = false;
  int lastExitedMouth = -1;
  int exitGuardSteps = 0;
  bool hitOrthoPlane = false;
  vec3 finalPos = position;
  vec4 normCamQuat = normalize(uCameraQuat);
  int selfMarkerPart = 0;
  vec3 selfMarkerLocalPos = vec3(0.0);
  vec3 selfMarkerLocalNormal = vec3(0.0, 0.0, 1.0);
  vec3 selfMarkerLocalRay = vec3(0.0, 0.0, -1.0);
  bool hitParticleBall = false;
  vec3 particleHitNormal = vec3(0.0, 1.0, 0.0);
  vec3 particleHitRay = vec3(0.0, 0.0, -1.0);
  vec4 particleHitQuat = vec4(0.0, 0.0, 0.0, 1.0);
  vec3 particleHitMeta = vec3(0.0);

  // Velocity Verlet FSAL (First Same As Last) cache:
  // When Pass 2 sees no mouth within hitEps, reuse its exact acceleration & safe dt
  // as the next iteration's Pass 1, cutting per-step SDF evaluations nearly in half.
  bool hasCachedField = false;
  vec3 cachedAccel = vec3(0.0);
  float cachedDt = 0.0;

  for (int i = 0; i < 150; i++) {
    if (i >= uMaxSteps || uMouthCount <= 0 || activeU.mouthCount <= 0) break;

    // Cluster escape (Explorer mode only): stop integrating once outbound well past every mouth.
    if (uAppMode == 0) {
      vec3 clusterOffset = position - activeU.clusterCenter;
      float clusterDist = length(clusterOffset);
      vec3 fromCluster = clusterDist > 1e-4 ? clusterOffset / clusterDist : vec3(0.0, 0.0, 1.0);
      if (dot(ray, fromCluster) > 0.05 && clusterDist > max(activeU.clusterRadius, 0.001) * 16.0) {
        break;
      }
    }

    int localMouthCount = min(activeU.mouthCount, MAX_MOUTHS_PER_UNIVERSE);
    // Non-sphere attractors & repellers can smoothly blend into the fast radial far-field
    // outside [2.4..3.2]*maxExtent (Explorer) or [2.8..3.8]*maxExtent (Catastrophe Lab).
    bool allowFar = true;

    int hitMouthIdx = -1;
    MouthParams hitMouth;
    vec3 hitLocalPos = vec3(0.0);
    vec3 hitLocalN = vec3(0.0, 0.0, 1.0);
    vec3 hitLocalRay = ray;
    float hitEffectiveR = 0.1;
    float hitEpsBest = 1e-4;
    float hitGap = 1e9;

    vec3 accel1 = cachedAccel;
    float dt = cachedDt;

    // Pass 1: evaluate all mouths in the current universe only on step 0, after a crossing,
    // or whenever the previous step ended within crossing epsilon of any mouth.
    if (!hasCachedField) {
      accel1 = vec3(0.0);
      dt = uAppMode == 1 ? 0.72 : 1e9;

      for (int k = 0; k < MAX_MOUTHS_PER_UNIVERSE; k++) {
        if (k >= localMouthCount) break;
        int mIdx = activeU.mouthOffset + k;
        MouthParams m = fetchMouth(mIdx);

        float gap;
        vec3 outwardN;
        vec3 localPos;
        vec3 localN;
        float dist;
        float effectiveR;
        float maxExtent;
        bool isExactNear;

        evalMouthField(
          m,
          position,
          allowFar && (m.fieldType != 1),
          gap,
          outwardN,
          localPos,
          localN,
          dist,
          effectiveR,
          maxExtent,
          isExactNear
        );

        float hitEps = max(effectiveR * 0.02, 1e-4);
        bool guarded = (mIdx == lastExitedMouth && exitGuardSteps > 0);

        if (isExactNear && !guarded && gap < hitEps) {
          vec3 localRay = quatRotateInv(m.quat, ray);
          if (dot(localRay, localN) < 0.15 && gap < hitGap) {
            hitMouthIdx = mIdx;
            hitMouth = m;
            hitLocalPos = localPos;
            hitLocalN = localN;
            hitLocalRay = localRay;
            hitEffectiveR = effectiveR;
            hitEpsBest = hitEps;
            hitGap = gap;
          }
        }

        // Per-mouth adaptive step size and field acceleration
        float scale = max(dist, effectiveR);
        float scaled = effectiveR * clamp(0.18 * scale / effectiveR, 0.05, 1.1);
        float legacy = clamp(0.18 * scale, 0.05, 1.1);
        float dtM = max(max(scaled, legacy), effectiveR * 0.015);

        vec3 accelM = evalMouthAccel(m, localPos, outwardN, gap, effectiveR);
        float accelMag = length(accelM);

        float bend = accelMag * dtM / LIGHT_SPEED;
        if (bend > 0.35) dtM *= 0.35 / bend;

        if (dot(ray, outwardN) < 0.0) {
          float cover = 0.85 * max(gap, effectiveR * 0.004) / LIGHT_SPEED;
          if (dtM > cover) dtM = cover;
        }

        dt = min(dt, dtM);
        accel1 += accelM;
      }
    }

    if (hitMouthIdx >= 0) {
      crossings += 1;
      if (crossings > maxCrossings) {
        hitBounceCap = true;
        break;
      }

      // Heading into the surface: glue across R_z = diag(1, 1, -1) with direction
      // R_z * reflect(hitLocalRay, hitLocalN) in mouth-local coordinates. Both bridged
      // mouths share the same throat shape/radius/scale so exitLocal sits on the
      // exact partner surface with zero vertical flip.
      vec3 exitLocalRay = reflect(hitLocalRay, hitLocalN);
      vec3 exitLocalPos = vec3(hitLocalPos.x, hitLocalPos.y, -hitLocalPos.z);
/*POLY_GLUE_BRANCH*/
      vec3 exitLocalN = vec3(hitLocalN.x, hitLocalN.y, -hitLocalN.z);
      float cosOut = clamp(dot(exitLocalRay, exitLocalN), 0.0, 1.0);
      float exitStep = mix(0.28, 0.06, smoothstep(0.15, 0.65, cosOut));
      vec3 exitLocal = exitLocalPos + exitLocalRay * hitEffectiveR * exitStep;
      float left = sdMouth(exitLocal, hitMouth.shape, hitMouth.radius, hitMouth.scale);
      if (left < hitEpsBest) {
        vec3 nExit = sdfMouthNormal(exitLocal, hitMouth.shape, hitMouth.radius, hitMouth.scale);
        exitLocal += nExit * (hitEpsBest - left + hitEffectiveR * 0.04);
      }

      MouthParams destMouth = fetchMouth(hitMouth.destMouthIdx);
      currentUniverse = hitMouth.destUniverseIdx;
      position = destMouth.center + quatRotate(destMouth.quat, exitLocal);
      ray = normalize(quatRotate(destMouth.quat, exitLocalRay));

      lastExitedMouth = hitMouth.destMouthIdx;
      exitGuardSteps = 2;
      activeU = fetchUniverse(currentUniverse);
      hasCachedField = false;
    } else {
      if (exitGuardSteps > 0) exitGuardSteps -= 1;

      vec3 prevPos = position;

      // Velocity Verlet kick, then evaluate second-half multi-body acceleration
      vec3 velocity = ray * LIGHT_SPEED + 0.5 * accel1 * dt;
      position += velocity * dt;

      if (uAppMode == 0) {
        bool segHitSelf = false;
        vec3 mLocalPos = vec3(0.0);
        vec3 mLocalN = vec3(0.0, 0.0, 1.0);
        int mPart = 0;
        if (
          uShowSelfMarker > 0.5 &&
          crossings >= 1 &&
          currentUniverse == uStartUniverse
        ) {
          mPart = testSelfMarkerWorldSegment(prevPos, position, normCamQuat, mLocalPos, mLocalN);
          segHitSelf = (mPart > 0);
        }

        bool segHitBall = false;
        float ballHitT = 2.0;
        vec3 ballN = vec3(0.0, 1.0, 0.0);
        vec4 ballQ = vec4(0.0, 0.0, 0.0, 1.0);
        vec3 ballMeta = vec3(0.0);
        if (uParticleCount > 0) {
          segHitBall = testParticlesWorldSegment(
            prevPos,
            position,
            currentUniverse,
            ballHitT,
            ballN,
            ballQ,
            ballMeta
          );
        }

        if (segHitBall && (!segHitSelf || ballHitT < 0.99)) {
          hitParticleBall = true;
          particleHitNormal = ballN;
          particleHitRay = ray;
          particleHitQuat = ballQ;
          particleHitMeta = ballMeta;
          break;
        }
        if (segHitSelf) {
          selfMarkerPart = mPart;
          selfMarkerLocalPos = mLocalPos;
          selfMarkerLocalNormal = mLocalN;
          selfMarkerLocalRay = quatRotateInv(normCamQuat, ray);
          break;
        }
      }

      if (uAppMode == 1 && position.z <= ORTHO_END_Z) {
        float dz = position.z - prevPos.z;
        float tHit = abs(dz) > 1e-6 ? clamp((ORTHO_END_Z - prevPos.z) / dz, 0.0, 1.0) : 1.0;
        finalPos = mix(prevPos, position, tHit);
        hitOrthoPlane = true;
        break;
      }

      float vMidLen = length(velocity);
      vec3 rayMid = vMidLen > 1e-5 ? velocity / vMidLen : ray;

      vec3 accel2 = vec3(0.0);
      float dt2 = uAppMode == 1 ? 0.72 : 1e9;
      bool nearHit2 = false;

      for (int k = 0; k < MAX_MOUTHS_PER_UNIVERSE; k++) {
        if (k >= localMouthCount) break;
        int mIdx = activeU.mouthOffset + k;
        MouthParams m = fetchMouth(mIdx);

        float gap2;
        vec3 n2;
        vec3 lp2;
        vec3 ln2;
        float d2;
        float effR2;
        float maxExt2;
        bool exact2;

        evalMouthField(
          m,
          position,
          allowFar && (m.fieldType != 1),
          gap2,
          n2,
          lp2,
          ln2,
          d2,
          effR2,
          maxExt2,
          exact2
        );

        float hitEps2 = max(effR2 * 0.02, 1e-4);
        if (exact2 && gap2 < hitEps2) {
          nearHit2 = true;
        }

        float scale2 = max(d2, effR2);
        float scaled2 = effR2 * clamp(0.18 * scale2 / effR2, 0.05, 1.1);
        float legacy2 = clamp(0.18 * scale2, 0.05, 1.1);
        float dtM2 = max(max(scaled2, legacy2), effR2 * 0.015);

        vec3 accelM2 = evalMouthAccel(m, lp2, n2, gap2, effR2);
        float accelMag2 = length(accelM2);

        float bend2 = accelMag2 * dtM2 / LIGHT_SPEED;
        if (bend2 > 0.35) dtM2 *= 0.35 / bend2;

        if (dot(rayMid, n2) < 0.05) {
          float cover2 = 0.85 * max(gap2, effR2 * 0.004) / LIGHT_SPEED;
          if (dtM2 > cover2) dtM2 = cover2;
        }

        dt2 = min(dt2, dtM2);
        accel2 += accelM2;
      }

      velocity += 0.5 * accel2 * dt;
      float speed = length(velocity);
      if (speed > 1e-5) ray = velocity / speed;

      cachedAccel = accel2;
      cachedDt = dt2;
      hasCachedField = !nearHit2;
    }
  }

  // Catastrophe Lab (uAppMode == 1): orthographic 2D control-space manifold & bifurcation render
  if (uAppMode == 1) {
    if (!hitOrthoPlane) {
      if (ray.z < -0.05 && position.z > ORTHO_END_Z) {
        float tRem = min((ORTHO_END_Z - position.z) / ray.z, 12.0);
        finalPos = position + ray * tRem;
      } else {
        finalPos = position;
      }
    }

    // Evaluate all screen-space derivatives unconditionally in uniform control flow
    vec2 dStartX = dFdx(startPos.xy);
    vec2 dStartY = dFdy(startPos.xy);
    float startDet2d = dStartX.x * dStartY.y - dStartY.x * dStartX.y;

    vec2 dFinalX = dFdx(finalPos.xy);
    vec2 dFinalY = dFdy(finalPos.xy);
    float detJ2d = dFinalX.x * dFinalY.y - dFinalY.x * dFinalX.y;

    float basePixelWorld = (2.0 * orthoScale) / max(uResolution.y, 1.0);
    float pixelWorld = max(0.5 * (length(dStartX) + length(dStartY)), basePixelWorld * 0.25);
    float baselineDet2d = basePixelWorld * basePixelWorld;
    float signedRatio2d = abs(startDet2d) > 1e-12
      ? (detJ2d / startDet2d)
      : (detJ2d / max(baselineDet2d, 1e-12));

    if (behindProjHorizon) {
      vec3 hCol = uThemePal[1] * (uThemeIsDark > 0.5 ? 0.72 : 0.94);
      fragColor = vec4(hCol, 1.0);
      return;
    }

    float absRatio2d = abs(signedRatio2d);
    float foldMetric2d = clamp(absRatio2d / (absRatio2d + 0.22), 0.0, 1.0);

    float topoState2d = hitBounceCap
      ? -1.0
      : float(currentUniverse) + float(crossings) / float(maxCrossings);
    float topoJump2d = fwidth(topoState2d);
    float detSign2d = signedRatio2d >= 0.0 ? 1.0 : -1.0;
    float detSignJump2d = fwidth(detSign2d);

    bool isTopoSeam2d = (topoJump2d > 1e-4) || hitBounceCap;
    float parityEdge2d = (!isTopoSeam2d && detSignJump2d > 0.5) ? 1.0 : 0.0;

    // 1. Base / Phase Regime Shading
    vec2 disp = finalPos.xy - startPos.xy;
    bool upsideDown = signedRatio2d < 0.0;
    vec2 arrowInfo = vec2(0.0);
    if (uCatastropheLayers.y > 0.5 && !isTopoSeam2d) {
      int baseArrowStyle = (currentUniverse > 0)
        ? int(floor(uArrowHeadStyles.z + 0.5))
        : (upsideDown
            ? int(floor(uArrowHeadStyles.y + 0.5))
            : int(floor(uArrowHeadStyles.x + 0.5)));
      arrowInfo = evalDisplacementArrow(startPos.xy, disp, orthoScale, pixelWorld, baseArrowStyle);
    }

    float foldGlow2d = 0.0;
    float foldCore2d = 0.0;
    if (uCatastropheLayers.z > 0.5 && !isTopoSeam2d) {
      foldGlow2d = 1.0 - smoothstep(0.0, 0.14, foldMetric2d);
      foldCore2d = max(1.0 - smoothstep(0.0, 0.038, foldMetric2d), parityEdge2d * 0.92);
    }

    // 5. Door rim: the shape's edge on the control plane, drawn in rose so it
    // does not share the gold crease (det J = 0).
    float doorGap = controlPlaneDoorGap(startPos.xy);
    float doorSpan = max(fwidth(doorGap) * 1.35, pixelWorld * 1.25);
    float doorRim = 1.0 - smoothstep(doorSpan * 0.15, doorSpan, abs(doorGap));
    float doorCore = 1.0 - smoothstep(0.0, doorSpan * 0.42, abs(doorGap));

    /*ISO_SHADE_OR_FLAT*/
    return;
  }

  // Wormhole Explorer (uAppMode == 0): exact existing perspective pipeline
  // Also test the straight escape ray in case cluster escape broke early (or universe has 0 mouths).
  if (!hitParticleBall && selfMarkerPart == 0 && !hitBounceCap) {
    vec3 escapeEnd = position + ray * 80.0;
    if (uParticleCount > 0) {
      float escBallT;
      vec3 escBallN;
      vec4 escBallQ;
      vec3 escBallMeta;
      if (
        testParticlesWorldSegment(
          position,
          escapeEnd,
          currentUniverse,
          escBallT,
          escBallN,
          escBallQ,
          escBallMeta
        )
      ) {
        hitParticleBall = true;
        particleHitNormal = escBallN;
        particleHitRay = ray;
        particleHitQuat = escBallQ;
        particleHitMeta = escBallMeta;
      }
    }
    if (
      !hitParticleBall &&
      uShowSelfMarker > 0.5 &&
      crossings >= 1 &&
      currentUniverse == uStartUniverse
    ) {
      vec3 mLocalPos;
      vec3 mLocalN;
      int mPart = testSelfMarkerWorldSegment(
        position,
        escapeEnd,
        normCamQuat,
        mLocalPos,
        mLocalN
      );
      if (mPart > 0) {
        selfMarkerPart = mPart;
        selfMarkerLocalPos = mLocalPos;
        selfMarkerLocalNormal = mLocalN;
        selfMarkerLocalRay = quatRotateInv(normCamQuat, ray);
      }
    }
  }

  if (uDiagnosticMode == 0) {
    if (hitParticleBall) {
      vec3 ballCol = shadeParticleBall(
        particleHitNormal,
        particleHitRay,
        particleHitQuat,
        particleHitMeta
      );
      fragColor = vec4(ballCol, 1.0);
      return;
    }
    if (selfMarkerPart > 0) {
      vec3 markerCol = shadeSelfMarker(
        selfMarkerPart,
        selfMarkerLocalPos,
        selfMarkerLocalNormal,
        selfMarkerLocalRay
      );
      fragColor = vec4(markerCol, 1.0);
      return;
    }
    vec3 color = sampleUniverse(ray, currentUniverse);
    if (hitBounceCap) {
      color = mix(color, uThemePal[27], 0.86);
    }
    fragColor = vec4(color, 1.0);
    return;
  }

  // Diagnostic Caustic & Topology Mode (uniform control flow for dFdx/dFdy)
  int safeFinalU = clamp(currentUniverse, 0, max(uUniverseCount - 1, 0));
  UniverseParams finalU = fetchUniverse(safeFinalU);
  float cosLat;
  vec2 diagUv = directionToEquirectDiagnostic(ray, finalU.rot, cosLat);

  // Unwrap screen-space longitude derivatives across the u = 0 <-> 1 seam
  // (all derivatives evaluated unconditionally in uniform control flow)
  float du_dx = dFdx(diagUv.x);
  du_dx -= round(du_dx);
  float du_dy = dFdy(diagUv.x);
  du_dy -= round(du_dy);
  float dv_dx = dFdx(diagUv.y);
  float dv_dy = dFdy(diagUv.y);
  vec3 dRay_dx = dFdx(ray);
  vec3 dRay_dy = dFdy(ray);

  // 2x2 Jacobian determinant of equirectangular (u, v) w.r.t. screen pixels (x, y)
  float detJ = du_dx * dv_dy - du_dy * dv_dx;

  // Unlensed baseline pixel solid angle & latitude-adjusted baseline Jacobian
  float pixelAng = (2.0 * TAN_HALF_FOV) / max(uResolution.y, 1.0);
  float camRayLen2 = dot(camRayRaw, camRayRaw);
  float baselineSolidAngle = (pixelAng * pixelAng) / (camRayLen2 * sqrt(camRayLen2));
  float baselineDetJ = baselineSolidAngle / max(2.0 * PI * PI * cosLat, 1e-6);

  // Near the exact north/south equirectangular poles (within ~1 deg), fall back to the
  // algebraically equivalent spherical triple product (sign-matched to (u, v)) so polar
  // atan() wrap cannot spuriously zero detJ or flip parity.
  float sphDet = -dot(ray, cross(dRay_dx, dRay_dy));
  float signedRatio = cosLat < 0.02
    ? sphDet / max(baselineSolidAngle, 1e-12)
    : detJ / max(baselineDetJ, 1e-12);

  // Normalized fold metric: 0.0 right on caustic folds (det(J) = 0),
  // ~0.8 in unwarped space (|signedRatio| = 1.0), approaching 1.0 under demagnification.
  float absRatio = abs(signedRatio);
  float foldMetric = clamp(absRatio / (absRatio + 0.25), 0.0, 1.0);

  // Encoded topological state: currentUniverse + crossings / max(uMaxCrossings, 1), or -1.0 if bounce-capped
  float topoState = hitBounceCap
    ? -1.0
    : float(currentUniverse) + float(crossings) / float(maxCrossings);

  if (uDiagnosticMode == 2) {
    fragColor = vec4(diagUv.x, diagUv.y, topoState, foldMetric);
    return;
  }

  // uDiagnosticMode == 1: Human-readable topological phase regions + caustic fold curves
  vec3 regionCol = diagnosticRegionColor(currentUniverse, crossings, hitBounceCap);

  float topoJump = fwidth(topoState);
  float detSign = signedRatio >= 0.0 ? 1.0 : -1.0;
  float detSignJump = fwidth(detSign);

  bool isTopoSeam = (topoJump > 1e-4) || hitBounceCap;
  float parityEdge = (!isTopoSeam && detSignJump > 0.5) ? 1.0 : 0.0;

  float foldGlow = isTopoSeam ? 0.0 : (1.0 - smoothstep(0.0, 0.08, foldMetric));
  float foldCore = isTopoSeam ? 0.0 : max(1.0 - smoothstep(0.0, 0.025, foldMetric), parityEdge * 0.85);

  vec3 diagCol = regionCol;
  if (!hitBounceCap && topoJump > 1e-4) {
    diagCol = mix(diagCol, uThemePal[27], 0.35);
  }
  diagCol = mix(diagCol, uThemePal[34], foldGlow * 0.85);
  diagCol = mix(diagCol, uThemePal[35], foldCore);

  if (hitParticleBall) {
    vec3 ballCol = shadeParticleBall(
      particleHitNormal,
      particleHitRay,
      particleHitQuat,
      particleHitMeta
    );
    diagCol = mix(diagCol, ballCol, 0.94);
  } else if (selfMarkerPart > 0) {
    vec3 markerCol = shadeSelfMarker(
      selfMarkerPart,
      selfMarkerLocalPos,
      selfMarkerLocalNormal,
      selfMarkerLocalRay
    );
    diagCol = mix(diagCol, markerCol, 0.92);
  }

  fragColor = vec4(diagCol, 1.0);
}
`;

const ISO_LAYER_DECLS = `
layout(location = 1) out vec4 isoFlat;
layout(location = 2) out vec4 isoFold;
layout(location = 3) out vec4 isoRoom;
layout(location = 4) out vec4 isoDoor;
layout(location = 5) out vec4 isoCrease;
layout(location = 6) out vec4 isoVecFlat;
layout(location = 7) out vec4 isoVecTurn;
`;

const ISO_LAYER_CLEAR = `
void clearIsoLayers() {
  isoFlat = vec4(0.0);
  isoFold = vec4(0.0);
  isoRoom = vec4(0.0);
  isoDoor = vec4(0.0);
  isoCrease = vec4(0.0);
  isoVecFlat = vec4(0.0);
  isoVecTurn = vec4(0.0);
}
`;

const FLAT_CATASTROPHE_SHADE = `
    vec3 col = uCatastropheLayers.w > 0.5
      ? catastropheRegimeColor(currentUniverse, crossings, signedRatio2d, hitBounceCap)
      : uThemePal[1];

    // Subtle flow-magnitude undertone when Displacement Vectors layer is active.
    if (uCatastropheLayers.y > 0.5 && !isTopoSeam2d) {
      vec3 undertoneTarget = upsideDown ? uThemePal[17] : uThemePal[13];
      col = mix(col, undertoneTarget, arrowInfo.y * (uThemeIsDark > 0.5 ? 0.12 : 0.09));
    }

    // 2. Flat Cartesian Output Grid evaluated directly on finalPos.xy
    if (uCatastropheLayers.x > 0.5) {
      col = evalCartesianGrid(finalPos.xy, dFinalX, dFinalY, uControlGridDensity, col);
    }

    // Crisp phase-transition boundary hairline between crossed sheets
    if (uCatastropheLayers.w > 0.5 && !hitBounceCap && topoJump2d > 1e-4) {
      col = mix(col, uThemePal[23], 0.72);
    }

    // 3. Procedural 2D Base Displacement Vector Field Overlay (from lines at infinity)
    if (uCatastropheLayers.y > 0.5 && !isTopoSeam2d && arrowInfo.x > 0.001) {
      vec3 flatArrow = mix(uThemePal[13], uThemePal[14], arrowInfo.y);
      vec3 otherWorldArrow = mix(uThemePal[15], uThemePal[16], arrowInfo.y);
      vec3 turnedArrow = mix(uThemePal[17], uThemePal[18], arrowInfo.y);
      vec3 arrowCol = upsideDown
        ? turnedArrow
        : (currentUniverse > 0 ? otherWorldArrow : flatArrow);
      col = mix(col, arrowCol, arrowInfo.x * 0.88);
    }

    // 4. Bifurcation Fold Curves (det J = 0)
    if (uCatastropheLayers.z > 0.5) {
      col = mix(col, uThemePal[19], foldGlow2d * 0.82);
      col = mix(col, uThemePal[20], foldCore2d);
    }

    col = mix(col, uThemePal[21], doorRim * 0.92);
    col = mix(col, uThemePal[22], doorCore);
    fragColor = vec4(col, 1.0);
`;

const ISO_LAYER_WRITES = `
    vec3 sheetFlat = uThemePal[1];
    if (uCatastropheLayers.x > 0.5) {
      sheetFlat = evalCartesianGrid(finalPos.xy, dFinalX, dFinalY, uControlGridDensity, sheetFlat);
    }
    float riemannH = (hitBounceCap || currentUniverse > 0)
      ? 0.0
      : clamp(sign(signedRatio2d) * tanh(abs(signedRatio2d)), -1.0, 1.0);
    isoFlat = vec4(sheetFlat, 0.5 + 0.5 * riemannH);

    bool baselineSheet = currentUniverse == 0 && crossings == 0 && !hitBounceCap;
    isoFold = vec4(
      uThemePal[2],
      (uCatastropheLayers.w > 0.5 && baselineSheet && upsideDown) ? 1.0 : 0.0
    );

    bool otherRoom = uCatastropheLayers.w > 0.5 && !hitBounceCap && !baselineSheet;
    vec3 roomCol = otherRoom
      ? catastropheRegimeColor(currentUniverse, crossings, signedRatio2d, false)
      : vec3(0.0);
    if (uCatastropheLayers.w > 0.5 && !hitBounceCap && topoJump2d > 1e-4) {
      roomCol = mix(max(roomCol, vec3(0.02)), uThemePal[23], 0.85);
      otherRoom = true;
    }
    isoRoom = vec4(roomCol, otherRoom ? 1.0 : 0.0);

    float doorA = max(doorRim * 0.95, doorCore);
    isoDoor = vec4(mix(uThemePal[21], uThemePal[22], clamp(doorCore, 0.0, 1.0)), doorA);

    isoCrease = vec4(uThemePal[19], max(foldGlow2d * 0.9, foldCore2d));

    vec3 isoFlatArrow = mix(uThemePal[13], uThemePal[14], arrowInfo.y);
    vec3 isoTurnedArrow = mix(uThemePal[17], uThemePal[18], arrowInfo.y);
    float vecA = (uCatastropheLayers.y > 0.5 && !isTopoSeam2d) ? arrowInfo.x : 0.0;
    isoVecFlat = vec4(isoFlatArrow, upsideDown ? 0.0 : vecA);
    isoVecTurn = vec4(isoTurnedArrow, upsideDown ? vecA : 0.0);
    fragColor = vec4(sheetFlat, 1.0);
`;

const ISO_METRIC_WRITES = `
vec3 mSheet = uThemePal[1];
if (uCatastropheLayers.x > 0.5) {
  mSheet = evalCartesianGrid(startPos.xy, dStartX, dStartY, uControlGridDensity, mSheet);
}
isoFlat = vec4(mSheet, 1.0);
isoFold = vec4(0.0);
isoRoom = vec4(0.0);
isoDoor = vec4(uThemePal[26], pinAlpha);
isoCrease = vec4(uThemePal[25], ringAlpha);
isoVecFlat = vec4(uThemePal[24], spokeAlpha);
isoVecTurn = vec4(0.0);
`;

const specializedShaderCache = new Map<string, string>();

/**
 * Builds (and caches) a fragment shader specialized to only the active mouth shape IDs
 * in the current scene, omitting unused sdf-core primitives and switch branches to reduce
 * GPU register pressure and compile time.
 */
export function buildWormholeFragmentShader(
  activeShapeIds: readonly number[],
  isometricLayers: boolean
): string {
  const normalized = normalizeActiveShapeIds(activeShapeIds);
  const cacheKey = shaderShapeCacheKey(normalized, isometricLayers);
  const cached = specializedShaderCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const hasPolyhedron = normalized.some((id) => isPolyhedronShape(id));
  const convexPolyOnly = hasPolyhedron && allActivePolyhedraUseConvexFastPath(normalized);
  const sdfSection = buildSdfSectionGlsl(normalized, convexPolyOnly);

  let evalMouthNearGlsl: string;
  if (!hasPolyhedron) {
    evalMouthNearGlsl = `  float exactGap = sdMouth(localPos, m.shape, m.radius, m.scale);
  float hitEps = max(effectiveR * 0.02, 1e-4);
  if (m.fieldType == 1 && exactGap >= hitEps) {
    float lLen = length(localPos);
    localN = lLen > 1e-5 ? localPos / lLen : vec3(0.0, 0.0, 1.0);
    outwardN = dist > 1e-4 ? worldOffset / dist : vec3(0.0, 0.0, 1.0);
    gap = exactGap;
    isExactNear = true;
    return;
  }
  localN = sdfMouthNormal(localPos, m.shape, m.radius, m.scale);`;
  } else {
    evalMouthNearGlsl = `  float exactGap;
  float hitEps = max(effectiveR * 0.02, 1e-4);
  if (m.shape >= 64) {
    evalPolyAnalytical(localPos, m.shape, m.radius, m.scale, exactGap, localN);
    if (m.fieldType == 1 && exactGap >= hitEps) {
      float lLen = length(localPos);
      localN = lLen > 1e-5 ? localPos / lLen : vec3(0.0, 0.0, 1.0);
      outwardN = dist > 1e-4 ? worldOffset / dist : vec3(0.0, 0.0, 1.0);
      gap = exactGap;
      isExactNear = true;
      return;
    }
  } else {
    exactGap = sdMouth(localPos, m.shape, m.radius, m.scale);
    if (m.fieldType == 1 && exactGap >= hitEps) {
      float lLen = length(localPos);
      localN = lLen > 1e-5 ? localPos / lLen : vec3(0.0, 0.0, 1.0);
      outwardN = dist > 1e-4 ? worldOffset / dist : vec3(0.0, 0.0, 1.0);
      gap = exactGap;
      isExactNear = true;
      return;
    }
    localN = sdfMouthNormal(localPos, m.shape, m.radius, m.scale);
  }`;
  }

  const polyGlueGlsl = hasPolyhedron
    ? `      if (hitMouth.shape >= 64) {
        vec3 sGlue = max(hitMouth.scale, vec3(0.05));
        vec3 qHit = hitLocalPos / sGlue;
        exitLocalPos = gluePolyPoint(hitMouth.shape, qHit) * sGlue;
        exitLocalRay = gluePolyDir(hitMouth.shape, qHit, hitLocalRay, hitLocalN);
      } else {
        exitLocalRay.z = -exitLocalRay.z;
      }`
    : '      exitLocalRay.z = -exitLocalRay.z;';

  const glsl = WORMHOLE_FRAGMENT_SOURCE.replace('/*SDF_LIBRARY_AND_EVAL*/', sdfSection)
    .replace('/*EVAL_MOUTH_NEAR*/', evalMouthNearGlsl)
    .replace('/*POLY_GLUE_BRANCH*/', polyGlueGlsl)
    .replace('/*ISO_DECLS*/', isometricLayers ? ISO_LAYER_DECLS : '')
    .replace('/*ISO_CLEAR*/', isometricLayers ? ISO_LAYER_CLEAR : '')
    .replace('/*ISO_CLEAR_CALL*/', isometricLayers ? 'clearIsoLayers();' : '')
    .replace('/*ISO_SHADE_OR_FLAT*/', isometricLayers ? ISO_LAYER_WRITES : FLAT_CATASTROPHE_SHADE)
    .replace('/*ISO_METRIC_WRITES*/', isometricLayers ? ISO_METRIC_WRITES : '');

  specializedShaderCache.set(cacheKey, glsl);
  return glsl;
}

/** Screen path with all shapes compiled (legacy/fallback). */
export const WORMHOLE_FRAGMENT_SHADER = buildWormholeFragmentShader(ALL_SHAPE_IDS, false);

/** Isometric MRT path with all shapes compiled (legacy/fallback). */
export const WORMHOLE_FRAGMENT_SHADER_ISO = buildWormholeFragmentShader(ALL_SHAPE_IDS, true);
