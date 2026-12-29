/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 */

const GLSL_POLY_COMMON_HEAD = `
vec4 polyTexel(int index) {
  int w = max(uPolyTexWidth, 1);
  return texelFetch(uPolyData, ivec2(index - (index / w) * w, index / w), 0);
}

int polySlotForShape(int shape) {
  for (int i = 0; i < 32; i++) {
    if (i >= uPolyActiveCount) break;
    vec4 h0 = polyTexel(i * 3);
    if (int(h0.x + 0.5) == shape) return i;
  }
  return -1;
}

// Single convex half-space distance: exact inside & on faces, 1-Lipschitz everywhere outside.
float polyConvexDist(int planeOffset, int planeCount, vec3 mp) {
  float maxD = -1e20;
  for (int i = 0; i < 128; i++) {
    if (i >= planeCount) break;
    vec4 pl = polyTexel(planeOffset + i);
    maxD = max(maxD, dot(pl.xyz, mp) - pl.w);
  }
  return maxD;
}

// Single-stage convex distance + analytical smooth outward normal:
// - On flat face interiors: exact constant face normal (zero finite-difference jitter).
// - Near edges/vertices & in empty space: smooth softmax blend of active face normals
//   (no gravitational lensing ridge seams, zero 4-tap SDF re-evaluations).
void polyConvexDistAndNormal(
  int planeOffset,
  int planeCount,
  float circum,
  vec3 mp,
  out float distOut,
  out vec3 normalOut
) {
  float maxD = -1e20;
  vec3 bestN = vec3(0.0, 0.0, 1.0);
  for (int i = 0; i < 128; i++) {
    if (i >= planeCount) break;
    vec4 pl = polyTexel(planeOffset + i);
    float d = dot(pl.xyz, mp) - pl.w;
    if (d > maxD) {
      maxD = d;
      bestN = pl.xyz;
    }
  }
  distOut = maxD;

  float k = max(0.22 * max(maxD, 0.0), 0.004 * circum);
  float invK = 1.0 / max(k, 1e-5);
  float cutoff = maxD - 6.0 * k;
  vec3 accumN = vec3(0.0);
  for (int i = 0; i < 128; i++) {
    if (i >= planeCount) break;
    vec4 pl = polyTexel(planeOffset + i);
    float d = dot(pl.xyz, mp) - pl.w;
    if (d > cutoff) {
      accumN += pl.xyz * exp((d - maxD) * invK);
    }
  }
  float nLen = length(accumN);
  normalOut = nLen > 1e-6 ? accumN / nLen : bestN;
}

// Union of convex components (e.g. compound of 5 cubes, 4 dodecahedra, 10 tetrahedra):
// exact zero-stack SDF = min_c max_{i in c} (dot(n_i, mp) - d_i).
float polyConvexUnionDist(int compOffset, int compCount, vec3 mp) {
  float minD = 1e20;
  for (int c = 0; c < 32; c++) {
    if (c >= compCount) break;
    vec4 ch = polyTexel(compOffset + c);
    int pOff = int(ch.x + 0.5);
    int pCnt = int(ch.y + 0.5);
    float compMax = -1e20;
    for (int i = 0; i < 64; i++) {
      if (i >= pCnt) break;
      vec4 pl = polyTexel(pOff + i);
      compMax = max(compMax, dot(pl.xyz, mp) - pl.w);
    }
    minD = min(minD, compMax);
  }
  return minD;
}

// Single-stage convex-union distance + analytical smooth outward normal (zero stack, zero BVH).
void polyConvexUnionDistAndNormal(
  int compOffset,
  int compCount,
  float circum,
  vec3 mp,
  out float distOut,
  out vec3 normalOut
) {
  float minD = 1e20;
  vec3 bestN = vec3(0.0, 0.0, 1.0);
  for (int c = 0; c < 32; c++) {
    if (c >= compCount) break;
    vec4 ch = polyTexel(compOffset + c);
    int pOff = int(ch.x + 0.5);
    int pCnt = int(ch.y + 0.5);
    float compMax = -1e20;
    vec3 compBestN = vec3(0.0, 0.0, 1.0);
    for (int i = 0; i < 64; i++) {
      if (i >= pCnt) break;
      vec4 pl = polyTexel(pOff + i);
      float d = dot(pl.xyz, mp) - pl.w;
      if (d > compMax) {
        compMax = d;
        compBestN = pl.xyz;
      }
    }
    if (compMax < minD) {
      minD = compMax;
      bestN = compBestN;
    }
  }
  distOut = minD;

  float k = max(0.20 * max(minD, 0.0), 0.004 * circum);
  float invK = 1.0 / max(k, 1e-5);
  float unionCutoff = minD + 6.0 * k;
  vec3 accumN = vec3(0.0);

  for (int c = 0; c < 32; c++) {
    if (c >= compCount) break;
    vec4 ch = polyTexel(compOffset + c);
    int pOff = int(ch.x + 0.5);
    int pCnt = int(ch.y + 0.5);
    float compMax = -1e20;
    for (int i = 0; i < 64; i++) {
      if (i >= pCnt) break;
      vec4 pl = polyTexel(pOff + i);
      compMax = max(compMax, dot(pl.xyz, mp) - pl.w);
    }
    if (compMax >= unionCutoff) continue;

    float faceCutoff = compMax - 6.0 * k;
    vec3 compN = vec3(0.0);
    for (int i = 0; i < 64; i++) {
      if (i >= pCnt) break;
      vec4 pl = polyTexel(pOff + i);
      float d = dot(pl.xyz, mp) - pl.w;
      if (d > faceCutoff) {
        compN += pl.xyz * exp((d - compMax) * invK);
      }
    }
    float cnLen = length(compN);
    if (cnLen > 1e-6) {
      accumN += (compN / cnLen) * exp(-(compMax - minD) * invK);
    }
  }
  float nLen = length(accumN);
  normalOut = nLen > 1e-6 ? accumN / nLen : bestN;
}

// Exact piecewise-analytical ray-surface radius r(dir) = min(d_i / dot(n_i, dir))
// for convex polyhedra containing the origin (eliminates 32x32 cube-map seams).
float polySampleRadialConvex(int planeOffset, int planeCount, float circum, vec3 dir) {
  float bestT = 1e20;
  for (int i = 0; i < 128; i++) {
    if (i >= planeCount) break;
    vec4 pl = polyTexel(planeOffset + i);
    float denom = dot(pl.xyz, dir);
    if (denom > 1e-6) {
      bestT = min(bestT, pl.w / denom);
    }
  }
  return bestT < 1e19 ? bestT : circum;
}

// Exact ray-surface radius for union of origin-containing convex components: max_c r_c(dir).
float polySampleRadialConvexUnion(int compOffset, int compCount, float circum, vec3 dir) {
  float maxT = 0.0;
  for (int c = 0; c < 32; c++) {
    if (c >= compCount) break;
    vec4 ch = polyTexel(compOffset + c);
    int pOff = int(ch.x + 0.5);
    int pCnt = int(ch.y + 0.5);
    float bestT = 1e20;
    for (int i = 0; i < 64; i++) {
      if (i >= pCnt) break;
      vec4 pl = polyTexel(pOff + i);
      float denom = dot(pl.xyz, dir);
      if (denom > 1e-6) {
        bestT = min(bestT, pl.w / denom);
      }
    }
    if (bestT < 1e19) {
      maxT = max(maxT, bestT);
    }
  }
  return maxT > 0.0 ? maxT : circum;
}
`;

const GLSL_POLY_GLUE_TAIL = `
float polySampleRadial(int slot, vec3 dir) {
  vec4 h0 = polyTexel(slot * 3);
  vec4 h1 = polyTexel(slot * 3 + 1);
  vec4 h2 = polyTexel(slot * 3 + 2);
  int sdfSign = int(h0.w + 0.5);
  if (h2.w > 0.5) {
    if (sdfSign == 3) {
      int planeOffset = int(h0.y + 0.5);
      int planeCount = int(h0.z + 0.5);
      return polySampleRadialConvex(planeOffset, planeCount, max(h1.x, 1e-4), dir);
    }
    if (sdfSign == 4) {
      int compOffset = int(h2.y + 0.5);
      int compCount = int(h2.z + 0.5);
      return polySampleRadialConvexUnion(compOffset, compCount, max(h1.x, 1e-4), dir);
    }
  }
  int n = int(h1.w + 0.5);
  int radialOffset = int(h2.x + 0.5);
  if (n <= 0) return max(h1.x, 1e-4);
  float ax = abs(dir.x), ay = abs(dir.y), az = abs(dir.z);
  int face;
  float u, v;
  if (ax >= ay && ax >= az) {
    float ma = max(ax, 1e-6);
    if (dir.x >= 0.0) { face = 0; u = (-dir.z / ma + 1.0) * 0.5; v = (-dir.y / ma + 1.0) * 0.5; }
    else { face = 1; u = (dir.z / ma + 1.0) * 0.5; v = (-dir.y / ma + 1.0) * 0.5; }
  } else if (ay >= ax && ay >= az) {
    float ma = max(ay, 1e-6);
    if (dir.y >= 0.0) { face = 2; u = (dir.x / ma + 1.0) * 0.5; v = (dir.z / ma + 1.0) * 0.5; }
    else { face = 3; u = (dir.x / ma + 1.0) * 0.5; v = (-dir.z / ma + 1.0) * 0.5; }
  } else {
    float ma = max(az, 1e-6);
    if (dir.z >= 0.0) { face = 4; u = (dir.x / ma + 1.0) * 0.5; v = (-dir.y / ma + 1.0) * 0.5; }
    else { face = 5; u = (-dir.x / ma + 1.0) * 0.5; v = (-dir.y / ma + 1.0) * 0.5; }
  }
  float x = clamp(u * float(n) - 0.5, 0.0, float(n - 1));
  float y = clamp(v * float(n) - 0.5, 0.0, float(n - 1));
  int x0 = int(floor(x));
  int y0 = int(floor(y));
  int x1 = min(n - 1, x0 + 1);
  int y1 = min(n - 1, y0 + 1);
  float tx = x - float(x0);
  float ty = y - float(y0);
  int base = radialOffset + face * n * n;
  float a = mix(polyTexel(base + y0 * n + x0).x, polyTexel(base + y0 * n + x1).x, tx);
  float b = mix(polyTexel(base + y1 * n + x0).x, polyTexel(base + y1 * n + x1).x, tx);
  return mix(a, b, ty);
}

vec3 gluePolyPoint(int shape, vec3 p) {
  int slot = polySlotForShape(shape);
  if (slot < 0) return vec3(p.x, p.y, -p.z);
  vec4 h1 = polyTexel(slot * 3 + 1);
  int glue = int(h1.z + 0.5);
  if (glue != 1) return vec3(p.x, p.y, -p.z);
  float r = length(p);
  if (r < 1e-8) return vec3(p.x, p.y, -p.z);
  vec3 d = p / r;
  float rd = polySampleRadial(slot, d);
  vec3 dp = vec3(d.x, d.y, -d.z);
  float rdp = polySampleRadial(slot, dp);
  float scale = rd > 1e-6 ? (r * rdp / rd) : r;
  return dp * scale;
}

vec3 gluePolyDir(int shape, vec3 hit, vec3 dir, vec3 n) {
  vec3 reflected = reflect(dir, n);
  int slot = polySlotForShape(shape);
  int glue = 0;
  if (slot >= 0) glue = int(polyTexel(slot * 3 + 1).z + 0.5);
  if (glue != 1 || uRadialPassThrough == 1) {
    reflected.z = -reflected.z;
    return normalize(reflected);
  }
  float eps = 0.001;
  vec3 p0 = gluePolyPoint(shape, hit);
  vec3 px = gluePolyPoint(shape, hit + vec3(eps, 0.0, 0.0));
  vec3 py = gluePolyPoint(shape, hit + vec3(0.0, eps, 0.0));
  vec3 pz = gluePolyPoint(shape, hit + vec3(0.0, 0.0, eps));
  mat3 J = mat3((px - p0) / eps, (py - p0) / eps, (pz - p0) / eps);
  return normalize(J * reflected);
}
`;

/**
 * Lightweight zero-stack shader module used when all active polyhedra are
 * single convex solids (all 92 Johnson solids, Platonic, Archimedean, Catalan,
 * prisms, antiprisms) or unions of convex solids (compounds of 5/10/15/20 cubes,
 * tetrahedra, octahedra, dodecahedra, etc.).
 * Contains zero BVH traversal, zero local stack arrays, and zero atan calls,
 * keeping GPU register usage tiny and warp occupancy near 100%.
 */
export const GLSL_POLYHEDRON_CONVEX = `
${GLSL_POLY_COMMON_HEAD}

float sdPolyhedron(vec3 q, int shape, float radius) {
  int slot = polySlotForShape(shape);
  if (slot < 0) return length(q) - radius;
  vec4 h0 = polyTexel(slot * 3);
  vec4 h1 = polyTexel(slot * 3 + 1);
  int planeOffset = int(h0.y + 0.5);
  int planeCount = int(h0.z + 0.5);
  int sdfSign = int(h0.w + 0.5);
  float circum = max(h1.x, 1e-4);
  if (planeCount <= 0) return length(q) - radius;
  vec3 mp = q * (circum / max(radius, 1e-4));
  if (sdfSign == 3) {
    return polyConvexDist(planeOffset, planeCount, mp) * (radius / circum);
  }
  if (sdfSign == 4) {
    vec4 h2 = polyTexel(slot * 3 + 2);
    int compOffset = int(h2.y + 0.5);
    int compCount = int(h2.z + 0.5);
    return polyConvexUnionDist(compOffset, compCount, mp) * (radius / circum);
  }
  return length(q) - radius;
}

// Single-pass analytical distance + smooth normal for convex solids & convex unions.
void evalPolyAnalytical(
  vec3 localPos,
  int shape,
  float radius,
  vec3 shapeScale,
  out float gapOut,
  out vec3 localNOut
) {
  int slot = polySlotForShape(shape);
  vec3 s = max(shapeScale, vec3(0.05));
  float sMin = min(s.x, min(s.y, s.z));
  float r = max(radius, 0.001);
  if (slot < 0) {
    vec3 q = localPos / s;
    gapOut = sMin * (length(q) - r);
    vec3 g = localPos / (s * s);
    float glen = length(g);
    localNOut = glen > 1e-6 ? g / glen : vec3(0.0, 0.0, 1.0);
    return;
  }
  vec4 h0 = polyTexel(slot * 3);
  vec4 h1 = polyTexel(slot * 3 + 1);
  int planeOffset = int(h0.y + 0.5);
  int planeCount = int(h0.z + 0.5);
  int sdfSign = int(h0.w + 0.5);
  float circum = max(h1.x, 1e-4);
  if (planeCount <= 0 || (sdfSign != 3 && sdfSign != 4)) {
    vec3 q = localPos / s;
    gapOut = sMin * (length(q) - r);
    vec3 g = localPos / (s * s);
    float glen = length(g);
    localNOut = glen > 1e-6 ? g / glen : vec3(0.0, 0.0, 1.0);
    return;
  }
  vec3 q = localPos / s;
  vec3 mp = q * (circum / r);
  float dMesh;
  vec3 nMesh;
  if (sdfSign == 4) {
    vec4 h2 = polyTexel(slot * 3 + 2);
    int compOffset = int(h2.y + 0.5);
    int compCount = int(h2.z + 0.5);
    polyConvexUnionDistAndNormal(compOffset, compCount, circum, mp, dMesh, nMesh);
  } else {
    polyConvexDistAndNormal(planeOffset, planeCount, circum, mp, dMesh, nMesh);
  }
  gapOut = sMin * dMesh * (r / circum);
  vec3 nScaled = nMesh / s;
  float nLen = length(nScaled);
  localNOut = nLen > 1e-6 ? nScaled / nLen : nMesh;
}

${GLSL_POLY_GLUE_TAIL}
`;

/**
 * Full polyhedron shader module supporting convex half-spaces (sdfSign == 3),
 * convex unions (sdfSign == 4), and general non-convex / open meshes via a
 * single-pass analytical closest-point BVH (zero 4-tap finite-difference BVH
 * re-evaluations, bounded stack[16] & iteration caps to prevent GPU TDR).
 */
export const GLSL_POLYHEDRON = `
${GLSL_POLY_COMMON_HEAD}

// Returns vector (p - closestPointOnTriangle) so both squared distance and
// exact analytical gradient come from one single triangle evaluation.
vec3 polyClosestTriDiff(vec3 p, vec3 a, vec3 b, vec3 c) {
  vec3 ab = b - a;
  vec3 ac = c - a;
  vec3 ap = p - a;
  float d1 = dot(ab, ap);
  float d2 = dot(ac, ap);
  if (d1 <= 0.0 && d2 <= 0.0) return ap;
  vec3 bp = p - b;
  float d3 = dot(ab, bp);
  float d4 = dot(ac, bp);
  if (d3 >= 0.0 && d4 <= d3) return bp;
  float vc = d1 * d4 - d3 * d2;
  if (vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0) {
    float v = d1 / (d1 - d3);
    return p - (a + v * ab);
  }
  vec3 cp = p - c;
  float d5 = dot(ab, cp);
  float d6 = dot(ac, cp);
  if (d6 >= 0.0 && d5 <= d6) return cp;
  float vb = d5 * d2 - d1 * d6;
  if (vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0) {
    float w = d2 / (d2 - d6);
    return p - (a + w * ac);
  }
  float va = d3 * d6 - d5 * d4;
  if (va <= 0.0 && (d4 - d3) >= 0.0 && (d5 - d6) >= 0.0) {
    float w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    return p - (b + w * (c - b));
  }
  float denom = 1.0 / (va + vb + vc);
  float v = vb * denom;
  float w = vc * denom;
  return p - (a + ab * v + ac * w);
}

float polyWindingTriangle(vec3 p, vec3 a, vec3 b, vec3 c) {
  vec3 A = a - p;
  vec3 B = b - p;
  vec3 C = c - p;
  float al = length(A);
  float bl = length(B);
  float cl = length(C);
  if (al < 1e-8 || bl < 1e-8 || cl < 1e-8) return 0.0;
  float num = dot(A, cross(B, C));
  float den = al * bl * cl + dot(A, B) * cl + dot(B, C) * al + dot(C, A) * bl;
  return atan(num, den);
}

float polyAabbDistSq(vec3 p, vec3 bMin, vec3 bMax) {
  vec3 d = max(max(bMin - p, vec3(0.0)), p - bMax);
  return dot(d, d);
}

// Single-pass BVH unsigned distance + closest-point vector + closest-triangle normal.
// Bounded stack[16] (covers up to 131k triangles) and 96-iteration cap prevent GPU TDR.
void polyUnsignedDistAndNormalBvh(
  int triOffset,
  int triCount,
  int bvhOffset,
  int bvhCount,
  vec3 mp,
  out float distOut,
  out vec3 diffOut,
  out vec3 triNormalOut
) {
  float best = 1e20;
  vec3 bestDiff = mp;
  vec3 bestCross = vec3(0.0, 0.0, 1.0);

  if (bvhCount <= 0) {
    int limit = min(triCount, 128);
    for (int t = 0; t < 128; t++) {
      if (t >= limit) break;
      int base = triOffset + t * 3;
      vec3 a = polyTexel(base).xyz;
      vec3 b = polyTexel(base + 1).xyz;
      vec3 c = polyTexel(base + 2).xyz;
      vec3 diff = polyClosestTriDiff(mp, a, b, c);
      float d2 = dot(diff, diff);
      if (d2 < best) {
        best = d2;
        bestDiff = diff;
        bestCross = cross(b - a, c - a);
      }
    }
    distOut = sqrt(max(best, 0.0));
    diffOut = bestDiff;
    float cl = length(bestCross);
    triNormalOut = cl > 1e-8 ? bestCross / cl : vec3(0.0, 0.0, 1.0);
    return;
  }

  int stack[16];
  int sp = 0;
  stack[sp++] = 0;

  for (int iter = 0; iter < 96; iter++) {
    if (sp <= 0) break;
    int ni = stack[--sp];
    int nb = bvhOffset + ni * 4;
    vec4 n0 = polyTexel(nb);
    vec4 n1 = polyTexel(nb + 1);
    if (polyAabbDistSq(mp, n0.xyz, n1.xyz) >= best) continue;

    if (n0.w < -0.5) {
      int start = -1 - int(floor(n0.w + 0.5));
      int count = int(n1.w + 0.5);
      for (int k = 0; k < 8; k++) {
        if (k >= count) break;
        int tb = triOffset + (start + k) * 3;
        vec3 a = polyTexel(tb).xyz;
        vec3 b = polyTexel(tb + 1).xyz;
        vec3 c = polyTexel(tb + 2).xyz;
        vec3 diff = polyClosestTriDiff(mp, a, b, c);
        float d2 = dot(diff, diff);
        if (d2 < best) {
          best = d2;
          bestDiff = diff;
          bestCross = cross(b - a, c - a);
        }
      }
    } else {
      int leftIdx = int(n0.w + 0.5);
      int rightIdx = int(n1.w + 0.5);
      float dL = 1e20;
      float dR = 1e20;
      if (leftIdx >= 0 && leftIdx < bvhCount) {
        int lb = bvhOffset + leftIdx * 4;
        dL = polyAabbDistSq(mp, polyTexel(lb).xyz, polyTexel(lb + 1).xyz);
      }
      if (rightIdx >= 0 && rightIdx < bvhCount) {
        int rb = bvhOffset + rightIdx * 4;
        dR = polyAabbDistSq(mp, polyTexel(rb).xyz, polyTexel(rb + 1).xyz);
      }
      if (dL < dR) {
        if (dR < best && sp < 16) stack[sp++] = rightIdx;
        if (dL < best && sp < 16) stack[sp++] = leftIdx;
      } else {
        if (dL < best && sp < 16) stack[sp++] = leftIdx;
        if (dR < best && sp < 16) stack[sp++] = rightIdx;
      }
    }
  }
  distOut = sqrt(max(best, 0.0));
  diffOut = bestDiff;
  float cl = length(bestCross);
  triNormalOut = cl > 1e-8 ? bestCross / cl : vec3(0.0, 0.0, 1.0);
}

float polyWindingBvh(int triOffset, int triCount, int bvhOffset, int bvhCount, vec3 mp, float circum) {
  if (length(mp) > circum * 1.001) return 0.0;
  if (bvhCount <= 0) {
    float winding = 0.0;
    int limit = min(triCount, 128);
    for (int t = 0; t < 128; t++) {
      if (t >= limit) break;
      int base = triOffset + t * 3;
      winding += polyWindingTriangle(
        mp,
        polyTexel(base).xyz,
        polyTexel(base + 1).xyz,
        polyTexel(base + 2).xyz
      );
    }
    return winding;
  }

  vec4 r0 = polyTexel(bvhOffset);
  vec4 r1 = polyTexel(bvhOffset + 1);
  if (
    mp.x < r0.x || mp.x > r1.x ||
    mp.y < r0.y || mp.y > r1.y ||
    mp.z < r0.z || mp.z > r1.z
  ) {
    return 0.0;
  }

  int stack[16];
  int sp = 0;
  stack[sp++] = 0;
  float winding = 0.0;

  for (int iter = 0; iter < 64; iter++) {
    if (sp <= 0) break;
    int ni = stack[--sp];
    int nb = bvhOffset + ni * 4;
    vec4 n0 = polyTexel(nb);
    vec4 n1 = polyTexel(nb + 1);

    if (n0.w < -0.5) {
      int start = -1 - int(floor(n0.w + 0.5));
      int count = int(n1.w + 0.5);
      for (int k = 0; k < 8; k++) {
        if (k >= count) break;
        int tb = triOffset + (start + k) * 3;
        winding += polyWindingTriangle(
          mp,
          polyTexel(tb).xyz,
          polyTexel(tb + 1).xyz,
          polyTexel(tb + 2).xyz
        );
      }
    } else {
      vec4 n2 = polyTexel(nb + 2);
      vec3 diff = n2.xyz - mp;
      float distSq = dot(diff, diff);
      float th = n2.w * 1.35;
      bool forceMonopole = (iter >= 52) || (sp >= 14);
      if ((distSq > th * th || forceMonopole) && distSq > 1e-10) {
        vec4 n3 = polyTexel(nb + 3);
        float invD = inversesqrt(distSq);
        winding += dot(n3.xyz, diff) * (invD * invD * invD);
      } else {
        int leftIdx = int(n0.w + 0.5);
        int rightIdx = int(n1.w + 0.5);
        if (leftIdx >= 0 && leftIdx < bvhCount && sp < 16) stack[sp++] = leftIdx;
        if (rightIdx >= 0 && rightIdx < bvhCount && sp < 16) stack[sp++] = rightIdx;
      }
    }
  }
  return winding;
}

// Single-pass analytical distance + normal for ALL polyhedra (single convex,
// convex union, and non-convex BVH). Completely eliminates 4-tap finite-difference
// BVH re-evaluations (5x faster + dramatically lower ANGLE/D3D11 register pressure).
void evalPolyAnalytical(
  vec3 localPos,
  int shape,
  float radius,
  vec3 shapeScale,
  out float gapOut,
  out vec3 localNOut
) {
  int slot = polySlotForShape(shape);
  vec3 s = max(shapeScale, vec3(0.05));
  float sMin = min(s.x, min(s.y, s.z));
  float r = max(radius, 0.001);
  if (slot < 0) {
    vec3 q = localPos / s;
    gapOut = sMin * (length(q) - r);
    vec3 g = localPos / (s * s);
    float glen = length(g);
    localNOut = glen > 1e-6 ? g / glen : vec3(0.0, 0.0, 1.0);
    return;
  }
  vec4 h0 = polyTexel(slot * 3);
  vec4 h1 = polyTexel(slot * 3 + 1);
  vec4 h2 = polyTexel(slot * 3 + 2);
  int dataOffset = int(h0.y + 0.5);
  int count = int(h0.z + 0.5);
  int sdfSign = int(h0.w + 0.5);
  float circum = max(h1.x, 1e-4);
  float shell = h1.y;
  if (count <= 0 || sdfSign == 2) {
    vec3 q = localPos / s;
    gapOut = sMin * (length(q) - r);
    vec3 g = localPos / (s * s);
    float glen = length(g);
    localNOut = glen > 1e-6 ? g / glen : vec3(0.0, 0.0, 1.0);
    return;
  }

  vec3 q = localPos / s;
  vec3 mp = q * (circum / r);
  float dMesh;
  vec3 nMesh;

  if (sdfSign == 3) {
    polyConvexDistAndNormal(dataOffset, count, circum, mp, dMesh, nMesh);
  } else if (sdfSign == 4) {
    int compOffset = int(h2.y + 0.5);
    int compCount = int(h2.z + 0.5);
    polyConvexUnionDistAndNormal(compOffset, compCount, circum, mp, dMesh, nMesh);
  } else {
    int bvhOffset = int(h2.y + 0.5);
    int bvhCount = int(h2.z + 0.5);
    float unsignedDist;
    vec3 closestDiff;
    vec3 triN;
    polyUnsignedDistAndNormalBvh(
      dataOffset,
      count,
      bvhOffset,
      bvhCount,
      mp,
      unsignedDist,
      closestDiff,
      triN
    );
    bool inside = false;
    if (sdfSign == 1) {
      dMesh = unsignedDist - shell;
    } else {
      float winding = polyWindingBvh(dataOffset, count, bvhOffset, bvhCount, mp, circum);
      inside = (abs(winding) / 12.5663706144) >= 0.25;
      dMesh = inside ? -unsignedDist : unsignedDist;
    }
    if (unsignedDist > 1e-4 * circum) {
      nMesh = (inside ? -closestDiff : closestDiff) / unsignedDist;
    } else {
      nMesh = triN;
    }
  }

  gapOut = sMin * dMesh * (r / circum);
  vec3 nScaled = nMesh / s;
  float nLen = length(nScaled);
  localNOut = nLen > 1e-6 ? nScaled / nLen : nMesh;
}

float sdPolyhedron(vec3 q, int shape, float radius) {
  int slot = polySlotForShape(shape);
  if (slot < 0) return length(q) - radius;
  vec4 h0 = polyTexel(slot * 3);
  vec4 h1 = polyTexel(slot * 3 + 1);
  vec4 h2 = polyTexel(slot * 3 + 2);
  int dataOffset = int(h0.y + 0.5);
  int count = int(h0.z + 0.5);
  int sdfSign = int(h0.w + 0.5);
  float circum = max(h1.x, 1e-4);
  float shell = h1.y;
  if (count <= 0 || sdfSign == 2) return length(q) - radius;
  vec3 mp = q * (circum / max(radius, 1e-4));
  if (sdfSign == 3) {
    return polyConvexDist(dataOffset, count, mp) * (radius / circum);
  }
  if (sdfSign == 4) {
    int compOffset = int(h2.y + 0.5);
    int compCount = int(h2.z + 0.5);
    return polyConvexUnionDist(compOffset, compCount, mp) * (radius / circum);
  }
  int bvhOffset = int(h2.y + 0.5);
  int bvhCount = int(h2.z + 0.5);
  float unsignedDist;
  vec3 closestDiff;
  vec3 triN;
  polyUnsignedDistAndNormalBvh(
    dataOffset,
    count,
    bvhOffset,
    bvhCount,
    mp,
    unsignedDist,
    closestDiff,
    triN
  );
  float meshDist;
  if (sdfSign == 1) {
    meshDist = unsignedDist - shell;
  } else {
    float winding = polyWindingBvh(dataOffset, count, bvhOffset, bvhCount, mp, circum);
    meshDist = (abs(winding) / 12.5663706144) >= 0.25 ? -unsignedDist : unsignedDist;
  }
  return meshDist * (radius / circum);
}

${GLSL_POLY_GLUE_TAIL}
`;
