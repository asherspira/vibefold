/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 */

export const GLSL_POLYHEDRON = `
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

float polyClosestTriangle(vec3 p, vec3 a, vec3 b, vec3 c) {
  vec3 ab = b - a;
  vec3 ac = c - a;
  vec3 ap = p - a;
  float d1 = dot(ab, ap);
  float d2 = dot(ac, ap);
  if (d1 <= 0.0 && d2 <= 0.0) return dot(ap, ap);
  vec3 bp = p - b;
  float d3 = dot(ab, bp);
  float d4 = dot(ac, bp);
  if (d3 >= 0.0 && d4 <= d3) return dot(bp, bp);
  float vc = d1 * d4 - d3 * d2;
  if (vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0) {
    float v = d1 / (d1 - d3);
    vec3 q = a + v * ab - p;
    return dot(q, q);
  }
  vec3 cp = p - c;
  float d5 = dot(ab, cp);
  float d6 = dot(ac, cp);
  if (d6 >= 0.0 && d5 <= d6) return dot(cp, cp);
  float vb = d5 * d2 - d1 * d6;
  if (vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0) {
    float w = d2 / (d2 - d6);
    vec3 q = a + w * ac - p;
    return dot(q, q);
  }
  float va = d3 * d6 - d5 * d4;
  if (va <= 0.0 && (d4 - d3) >= 0.0 && (d5 - d6) >= 0.0) {
    float w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    vec3 q = b + w * (c - b) - p;
    return dot(q, q);
  }
  float denom = 1.0 / (va + vb + vc);
  float v = vb * denom;
  float w = vc * denom;
  vec3 q = a + ab * v + ac * w - p;
  return dot(q, q);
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

float sdPolyhedron(vec3 q, int shape, float radius) {
  int slot = polySlotForShape(shape);
  if (slot < 0) return length(q) - radius;
  vec4 h0 = polyTexel(slot * 3);
  vec4 h1 = polyTexel(slot * 3 + 1);
  int triOffset = int(h0.y + 0.5);
  int triCount = int(h0.z + 0.5);
  int sdfSign = int(h0.w + 0.5);
  float circum = max(h1.x, 1e-4);
  float shell = h1.y;
  if (triCount <= 0 || sdfSign == 2) return length(q) - radius;
  vec3 mp = q * (circum / max(radius, 1e-4));
  float best = 1e20;
  float winding = 0.0;
  for (int t = 0; t < 4096; t++) {
    if (t >= triCount) break;
    int base = triOffset + t * 3;
    vec3 a = polyTexel(base).xyz;
    vec3 b = polyTexel(base + 1).xyz;
    vec3 c = polyTexel(base + 2).xyz;
    best = min(best, polyClosestTriangle(mp, a, b, c));
    if (sdfSign == 0) winding += polyWindingTriangle(mp, a, b, c);
  }
  float unsignedDist = sqrt(max(best, 0.0));
  float meshDist = sdfSign == 1 ? unsignedDist - shell : ((abs(winding) / 12.5663706144) >= 0.25 ? -unsignedDist : unsignedDist);
  return meshDist * (radius / circum);
}

vec3 polyCubeDir(int face, float u, float v) {
  float uc = u * 2.0 - 1.0;
  float vc = v * 2.0 - 1.0;
  vec3 d = vec3(0.0);
  if (face == 0) d = vec3(1.0, -vc, -uc);
  else if (face == 1) d = vec3(-1.0, -vc, uc);
  else if (face == 2) d = vec3(uc, 1.0, vc);
  else if (face == 3) d = vec3(uc, -1.0, -vc);
  else if (face == 4) d = vec3(uc, -vc, 1.0);
  else d = vec3(-uc, -vc, -1.0);
  return normalize(d);
}

float polySampleRadial(int slot, vec3 dir) {
  vec4 h1 = polyTexel(slot * 3 + 1);
  vec4 h2 = polyTexel(slot * 3 + 2);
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
