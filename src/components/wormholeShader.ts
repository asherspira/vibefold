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
uniform highp sampler2D uGridLineOverrides; // width = 112, height = max(1, uUniverseCount), RGBA8
uniform highp sampler2DArray uSkyArray;     // RGBA16F equirectangular sky layers (bottom-up v=0..1)

const float PI = 3.14159265359;
const float PI2 = 6.28318530718;
const float LIGHT_SPEED = 0.3;
const float TAN_HALF_FOV = 0.57735026919; // 60 degree vertical field of view
const int MAX_MOUTHS_PER_UNIVERSE = 32;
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
  m.fieldType = packedShapeField / 64;
  m.shape = packedShapeField - m.fieldType * 64;
  m.gravityRatio = t3.x;
  m.universeIdx = int(floor(t3.y + 0.5));
  m.destUniverseIdx = int(floor(t3.z + 0.5));
  m.destMouthIdx = int(floor(t3.w + 0.5));
  return m;
}

// Proportions match wormholeSdf.ts. Each field is XY-plane symmetric: f(x, y, -z) = f(x, y, z).
float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

float sdCappedCylinder(vec3 p, float h, float r) {
  vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r, h);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}

float sdTorus(vec3 p, float major, float minor) {
  return length(vec2(length(p.xy) - major, p.z)) - minor;
}

float sdOctahedron(vec3 p, float s) {
  p = abs(p);
  float m = p.x + p.y + p.z - s;
  vec3 q;
  if (3.0 * p.x < m) q = p.xyz;
  else if (3.0 * p.y < m) q = p.yzx;
  else if (3.0 * p.z < m) q = p.zxy;
  else return m * 0.57735026919;
  float k = clamp(0.5 * (q.z - q.y + s), 0.0, s);
  return length(vec3(q.x, q.y - s + k, q.z - k));
}

float distToSegment(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float denom = dot(ab, ab);
  float t = denom > 0.0 ? clamp(dot(p - a, ab) / denom, 0.0, 1.0) : 0.0;
  return length(p - a - ab * t);
}

float sdBicone(vec3 p, float h, float r) {
  float rho = length(p.xz);
  vec2 q = vec2(rho, p.y);
  float d = min(
    distToSegment(q, vec2(0.0, h), vec2(r, 0.0)),
    distToSegment(q, vec2(0.0, -h), vec2(r, 0.0))
  );
  float limit = r * (1.0 - abs(p.y) / h);
  return (abs(p.y) <= h && rho <= limit) ? -d : d;
}

float sdTetraLobe(vec3 p, vec3 axis, float y1, float y2, float r1, float r2) {
  float proj = dot(p, axis);
  float rho = length(p - axis * proj);
  float h = y2 - y1;
  float qy = proj - y1;
  float b = (r1 - r2) / h;
  float a = sqrt(max(1.0 - b * b, 0.0));
  float k = -rho * b + qy * a;
  if (k < 0.0) return length(vec2(rho, qy)) - r1;
  if (k > a * h) return length(vec2(rho, qy - h)) - r2;
  return rho * a + qy * b - r1;
}

// 3D equipotential surface of four separate teardrop lobes with exact tetrahedral symmetry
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

float sd2(vec2 d) {
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}

float sd3(vec3 d) {
  return length(max(d, 0.0)) + min(max(d.x, max(d.y, d.z)), 0.0);
}

// 7. Tube / hollow cylinder / washer (exact, bore along Z)
float sdTubeZ(vec3 p, float R, float t, float h) {
  return sd2(vec2(abs(length(p.xy) - R) - t * 0.5, abs(p.z) - h));
}

// 8. Capped torus / open ring (exact, hole along Z)
float sdCappedTorusZ(vec3 p, vec2 sc, float ra, float rb) {
  float ax = abs(p.x);
  float k = (sc.y * ax > sc.x * p.y) ? (ax * sc.x + p.y * sc.y) : length(vec2(ax, p.y));
  return sqrt(max(0.0, dot(p, p) + ra * ra - 2.0 * ra * k)) - rb;
}

// 9. Chain link (exact, hole along Z)
float sdChainLinkZ(vec3 p, float le, float r1, float r2) {
  vec3 q = vec3(p.x, max(abs(p.y) - le, 0.0), p.z);
  return length(vec2(length(q.xy) - r1, q.z)) - r2;
}

// 10 & 11. Cut sphere / hemisphere (exact, keeps y >= h)
float sdCutSphere(vec3 p, float r, float h) {
  float rho = length(p.xz);
  float w = sqrt(max(r * r - h * h, 0.0));
  float s = max((h - r) * rho * rho + w * w * (h + r - 2.0 * p.y), h * rho - w * p.y);
  if (s < 0.0) return length(vec2(rho, p.y)) - r;
  return (rho < w) ? (h - p.y) : length(vec2(rho - w, p.y - h));
}

// 12. Cut hollow sphere / bowl (exact, keeps y <= h, upward-opening bowl)
float sdCutHollowSphere(vec3 p, float r, float h, float t) {
  float rho = length(p.xz);
  float w = sqrt(max(r * r - h * h, 0.0));
  float d = (h * rho < w * p.y)
    ? length(vec2(rho - w, p.y - h))
    : abs(length(vec2(rho, p.y)) - r);
  return d - t;
}

// 13. Death Star / boolean bowl (exact, X-axis crater preserving z -> -z symmetry)
float sdDeathStarX(vec3 p, float ra, float rb, float d) {
  float a = (ra * ra - rb * rb + d * d) / (2.0 * d);
  float b = sqrt(max(ra * ra - a * a, 0.0));
  vec2 q = vec2(p.x, length(p.yz));
  if (q.x * b - q.y * a > d * max(b - q.y, 0.0)) {
    return length(q - vec2(a, b));
  }
  return max(length(q) - ra, -(length(q - vec2(d, 0.0)) - rb));
}

// 14. Solid angle / cone sector (exact, aperture along +Y)
float sdSolidAngle(vec3 p, vec2 c, float ra) {
  float rho = length(p.xz);
  vec2 q = vec2(rho, p.y);
  float l = length(q) - ra;
  float proj = clamp(dot(q, c), 0.0, ra);
  float m = length(q - c * proj);
  float s = c.y * rho - c.x * p.y;
  float sgn = s > 0.0 ? 1.0 : (s < 0.0 ? -1.0 : 0.0);
  return max(l, m * sgn);
}

// 15. Capsule / pill (exact, along Y)
float sdCapsuleY(vec3 p, float h, float r) {
  p.y -= clamp(p.y, -h, h);
  return length(p) - r;
}

// 17. Capped cone / frustum (exact, IQ sdCappedCone along Y)
float sdCappedConeY(vec3 p, float h, float r1, float r2) {
  vec2 q = vec2(length(p.xz), p.y);
  vec2 k1 = vec2(r2, h);
  vec2 k2 = vec2(r2 - r1, 2.0 * h);
  vec2 ca = vec2(q.x - min(q.x, (q.y < 0.0) ? r1 : r2), abs(q.y) - h);
  vec2 cb = q - k1 + k2 * clamp(dot(k1 - q, k2) / dot(k2, k2), 0.0, 1.0);
  float s = (cb.x < 0.0 && ca.y < 0.0) ? -1.0 : 1.0;
  return s * sqrt(min(dot(ca, ca), dot(cb, cb)));
}

// 18. Rounded cylinder (exact, along Y)
float sdRoundedCylinderY(vec3 p, float ra, float rb, float h) {
  return sd2(vec2(length(p.xz) - ra + rb, abs(p.y) - h + rb)) - rb;
}

// 19. Round box (exact)
float sdRoundBox(vec3 p, vec3 b, float rad) {
  return sdBox(p, b - vec3(rad)) - rad;
}

// 20. Box frame (exact, IQ sdBoxFrame)
float sdBoxFrame(vec3 p, vec3 b, float e) {
  vec3 a = abs(p) - b;
  vec3 q = abs(a + e) - e;
  return min(min(sd3(vec3(a.x, q.y, q.z)), sd3(vec3(q.x, a.y, q.z))), sd3(vec3(q.x, q.y, a.z)));
}

// 21. Hexagonal prism (exact, IQ sdHexPrism extruded along Z)
float sdHexPrismZ(vec3 p, float hx, float hz) {
  const vec3 k = vec3(-0.86602540378, 0.5, 0.57735026919);
  vec3 a = abs(p);
  a.xy -= 2.0 * min(dot(k.xy, a.xy), 0.0) * k.xy;
  float clampedX = clamp(a.x, -k.z * hx, k.z * hx);
  float sgn = (a.y >= hx) ? 1.0 : -1.0;
  float d1 = length(vec2(a.x - clampedX, a.y - hx)) * sgn;
  return sd2(vec2(d1, a.z - hz));
}

// 22. Equilateral triangular prism (exact, extruded along Z)
float sdTriPrismZ(vec3 p, float r, float hz) {
  const float k = 1.73205080757;
  vec2 q = vec2(abs(p.x) - r, p.y + r / k);
  if (q.x + k * q.y > 0.0) {
    q = vec2(q.x - k * q.y, -k * q.x - q.y) * 0.5;
  }
  q.x -= clamp(q.x, -2.0 * r, 0.0);
  float d2 = length(q) * (q.y > 0.0 ? -1.0 : 1.0);
  return sd2(vec2(d2, abs(p.z) - hz));
}

// 23. Rhombic prism (exact, IQ sdRhombus diamond in XY extruded along Z)
float sdRhombicPrismZ(vec3 p, float la, float lb, float hz, float ra) {
  vec3 a = abs(p);
  float ndotVal = la * (la - 2.0 * a.x) - lb * (lb - 2.0 * a.y);
  float f = clamp(ndotVal / (la * la + lb * lb), -1.0, 1.0);
  float sgn = (a.x * lb + a.y * la - la * lb >= 0.0) ? 1.0 : -1.0;
  float d1 = length(vec2(a.x - 0.5 * la * (1.0 - f), a.y - 0.5 * lb * (1.0 + f))) * sgn - ra;
  return sd2(vec2(d1, a.z - hz));
}

// 24. Star prism (exact, IQ sdStar extruded along Z)
float sdStarPrismZ(vec3 p, float r, float n, float m, float hz) {
  float an = PI / n;
  float en = PI / m;
  vec2 acs = vec2(cos(an), sin(an));
  vec2 ecs = vec2(cos(en), sin(en));
  float len = length(p.xy);
  float ang = (len > 1e-6) ? atan(p.x, p.y) : 0.0;
  float bn = mod(ang, 2.0 * an) - an;
  vec2 q = len * vec2(cos(bn), abs(sin(bn))) - r * acs;
  q += ecs * clamp(-dot(q, ecs), 0.0, r * acs.y / ecs.y);
  float d2 = length(q) * (q.x >= 0.0 ? 1.0 : -1.0);
  return sd2(vec2(d2, abs(p.z) - hz));
}

// 25. Square pyramid (exact, IQ sdPyramid scaled by baseScale and centered in Y)
float sdSquarePyramid(vec3 p, float baseScale, float hNorm) {
  vec3 q0 = p / baseScale;
  q0.y += 0.42 * hNorm;
  float m2 = hNorm * hNorm + 0.25;
  vec2 xz = abs(q0.xz);
  xz = (xz.y > xz.x) ? xz.yx : xz.xy;
  xz -= 0.5;
  vec3 q = vec3(xz.y, hNorm * q0.y - 0.5 * xz.x, hNorm * xz.x + 0.5 * q0.y);
  float s = max(-q.x, 0.0);
  float t = clamp((q.y - 0.5 * xz.y) / (m2 + 0.25), 0.0, 1.0);
  float a = m2 * (q.x + s) * (q.x + s) + q.y * q.y;
  float b = m2 * (q.x + 0.5 * t) * (q.x + 0.5 * t) + (q.y - m2 * t) * (q.y - m2 * t);
  float d2 = (min(q.y, -q.x * m2 - q.y * 0.5) > 0.0) ? 0.0 : min(a, b);
  float sgn = (max(q.z, -q0.y) >= 0.0) ? 1.0 : -1.0;
  return baseScale * sqrt((d2 + q.z * q.z) / m2) * sgn;
}

// 26. Supertoroid (strictly 1-Lipschitz implicit bound for 0 < n1, n2 <= 1, hole along Z)
float sdSupertoroidZ(vec3 p, float R, float rt, float n1, float n2) {
  float p1 = 2.0 / n1;
  float p2 = 2.0 / n2;
  float ax = max(abs(p.x), 1e-6);
  float ay = max(abs(p.y), 1e-6);
  float rhoE = pow(pow(ax, p1) + pow(ay, p1), n1 * 0.5);
  float u = max(abs(rhoE - R) / rt, 1e-6);
  float v = max(abs(p.z) / rt, 1e-6);
  float g = pow(pow(u, p2) + pow(v, p2), n2 * 0.5);
  return (g - 1.0) * rt;
}

// 27. Faceted gem / brilliant-cut diamond (strictly 1-Lipschitz bound, N=8 segments)
float sdFacetedGem(vec3 p, float r) {
  const float N = 8.0;
  float sector = PI2 / N;
  float halfSector = PI / N;
  float y = p.y + 0.25 * r;
  float rho = length(p.xz);
  float theta = (rho > 1e-6) ? atan(abs(p.z), p.x) : 0.0;
  float thetaP = mod(theta + halfSector, sector) - halfSector;
  float u = rho * cos(thetaP);

  float g = 1.05 * r;
  float t = 0.58 * r;
  float c = 0.38 * r;
  float pDepth = 0.92 * r;
  float lc = length(vec2(c, g - t));
  float lp = length(vec2(pDepth, g));

  float dTable = y - c;
  float dCrown = (c * u + (g - t) * y - c * g) / lc;
  float dPavilion = (pDepth * u - g * y - pDepth * g) / lp;
  return max(dTable, max(dCrown, dPavilion));
}

// 28. Step pyramid / 5-tier ziggurat (exact outside, strictly 1-Lipschitz)
float sdStepPyramid(vec3 p, float r) {
  float hStep = 0.16 * r;
  float baseY = -0.8 * r;
  float d = 1e9;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float w = (1.15 - fi * 0.2) * r;
    float cy = baseY + (2.0 * fi + 1.0) * hStep;
    d = min(d, sdBox(vec3(p.x, p.y - cy, p.z), vec3(w, hStep, w)));
  }
  return d;
}

// Helper: exact capped cylinder segment lying in the XY plane (z=0), preserving z -> -z symmetry.
float sdCappedCylSegmentXY(vec3 p, vec2 a, vec2 b, float rad) {
  vec2 ba = b - a;
  float len = length(ba);
  if (len < 1e-6) return length(p - vec3(a, 0.0)) - rad;
  vec2 u = ba / len;
  float halfLen = len * 0.5;
  vec2 m = p.xy - (a + b) * 0.5;
  float axial = dot(m, u);
  float perpXY = m.x * (-u.y) + m.y * u.x;
  float radial = length(vec2(perpXY, p.z));
  return sd2(vec2(radial - rad, abs(axial) - halfLen));
}

// 29. Hollow pipe elbow (90-degree L-joint in XY plane)
float sdPipeElbowXY(vec3 p, float r) {
  float L = 1.2 * r;
  float rOut = 0.42 * r;
  float rIn = 0.27 * r;
  float ext = 0.2 * r;
  vec3 o = vec3(p.x + 0.25 * r, p.y + 0.25 * r, p.z);
  float outer = min(
    min(sdCappedCylSegmentXY(o, vec2(-L, 0.0), vec2(0.0, 0.0), rOut),
        sdCappedCylSegmentXY(o, vec2(0.0, 0.0), vec2(0.0, L), rOut)),
    length(o) - rOut
  );
  float inner = min(
    min(sdCappedCylSegmentXY(o, vec2(-L - ext, 0.0), vec2(0.0, 0.0), rIn),
        sdCappedCylSegmentXY(o, vec2(0.0, 0.0), vec2(0.0, L + ext), rIn)),
    length(o) - rIn
  );
  return max(outer, -inner);
}

// 30. Hollow pipe T-joint (in XY plane)
float sdPipeTeeXY(vec3 p, float r) {
  float L = 1.2 * r;
  float rOut = 0.40 * r;
  float rIn = 0.25 * r;
  float ext = 0.2 * r;
  vec3 o = vec3(p.x, p.y + 0.22 * r, p.z);
  float outer = min(
    sdCappedCylSegmentXY(o, vec2(-L, 0.0), vec2(L, 0.0), rOut),
    sdCappedCylSegmentXY(o, vec2(0.0, 0.0), vec2(0.0, L), rOut)
  );
  float inner = min(
    sdCappedCylSegmentXY(o, vec2(-L - ext, 0.0), vec2(L + ext, 0.0), rIn),
    sdCappedCylSegmentXY(o, vec2(0.0, 0.0), vec2(0.0, L + ext), rIn)
  );
  return max(outer, -inner);
}

// 31. Hollow pipe Y-joint (in XY plane)
float sdPipeYXY(vec3 p, float r) {
  float L = 1.18 * r;
  float rOut = 0.38 * r;
  float rIn = 0.23 * r;
  float ext = 0.2 * r;
  const float c45 = 0.70710678119;
  float outer = min(
    min(sdCappedCylSegmentXY(p, vec2(0.0, -L), vec2(0.0, 0.0), rOut),
        sdCappedCylSegmentXY(p, vec2(0.0, 0.0), vec2(L * c45, L * c45), rOut)),
    min(sdCappedCylSegmentXY(p, vec2(0.0, 0.0), vec2(-L * c45, L * c45), rOut),
        length(p) - rOut)
  );
  float Lext = (L + ext) * c45;
  float inner = min(
    min(sdCappedCylSegmentXY(p, vec2(0.0, -L - ext), vec2(0.0, 0.0), rIn),
        sdCappedCylSegmentXY(p, vec2(0.0, 0.0), vec2(Lext, Lext), rIn)),
    min(sdCappedCylSegmentXY(p, vec2(0.0, 0.0), vec2(-Lext, Lext), rIn),
        length(p) - rIn)
  );
  return max(outer, -inner);
}

// 32. Hollow pipe cross (4-way junction in XY plane)
float sdPipeCrossXY(vec3 p, float r) {
  float L = 1.2 * r;
  float rOut = 0.38 * r;
  float rIn = 0.23 * r;
  float ext = 0.2 * r;
  float outer = min(
    sdCappedCylSegmentXY(p, vec2(-L, 0.0), vec2(L, 0.0), rOut),
    sdCappedCylSegmentXY(p, vec2(0.0, -L), vec2(0.0, L), rOut)
  );
  float inner = min(
    sdCappedCylSegmentXY(p, vec2(-L - ext, 0.0), vec2(L + ext, 0.0), rIn),
    sdCappedCylSegmentXY(p, vec2(0.0, -L - ext), vec2(0.0, L + ext), rIn)
  );
  return max(outer, -inner);
}

// Exact 2D isosceles trapezoid SDF (IQ sdTrapezoid)
float sdTrapezoid2D(vec2 p, float r1, float r2, float he) {
  float ax = abs(p.x);
  vec2 ca = vec2(ax - min(ax, (p.y < 0.0) ? r1 : r2), abs(p.y) - he);
  vec2 k1 = vec2(r2, he);
  vec2 k2 = vec2(r2 - r1, 2.0 * he);
  vec2 q = vec2(ax, p.y);
  vec2 cb = q - k1 + k2 * clamp(dot(k1 - q, k2) / dot(k2, k2), 0.0, 1.0);
  float s = (cb.x < 0.0 && ca.y < 0.0) ? -1.0 : 1.0;
  return s * sqrt(min(dot(ca, ca), dot(cb, cb)));
}

// 33. Spur gear (polar-folded root cylinder + trapezoidal teeth + central bore, extruded along Z)
float sdGearZ(vec3 p, float r) {
  const float N = 10.0;
  float sector = PI2 / N;
  float halfSector = PI / N;
  float rho = length(p.xy);
  float angle = (rho > 1e-6) ? atan(p.y, p.x) : 0.0;
  float an = mod(angle + halfSector, sector) - halfSector;
  float u = rho * cos(an);
  float v = abs(rho * sin(an));

  float rRoot = 0.74 * r;
  float rTip = 1.06 * r;
  float rBore = 0.30 * r;
  float hz = 0.28 * r;

  float uBase = rRoot - 0.06 * r;
  float uMid = (uBase + rTip) * 0.5;
  float toothHalfH = (rTip - uBase) * 0.5;
  float w1 = 0.14 * r;
  float w2 = 0.072 * r;

  float dRoot = rho - rRoot;
  float dTooth = sdTrapezoid2D(vec2(v, u - uMid), w1, w2, toothHalfH);
  float d2 = max(min(dRoot, dTooth), rBore - rho);
  return sd2(vec2(d2, abs(p.z) - hz));
}

float sdMouth(vec3 p, int shape, float radius, vec3 shapeScale) {
  float r = max(radius, 0.001);
  vec3 s = max(shapeScale, vec3(0.05));
  if (shape == 1) return sdBox(p, vec3(1.2, 0.72, 0.9) * r * s);
  vec3 q = p / s;
  float sMin = min(s.x, min(s.y, s.z));
  switch (shape) {
    case 2: return sMin * sdCappedCylinder(q, 1.45 * r, 0.85 * r);
    case 3: return sMin * sdTorus(q, r, 0.36 * r);
    case 4: return sMin * sdOctahedron(q, 1.55 * r);
    case 5: return sMin * sdBicone(q, 1.5 * r, r);
    case 6: return sMin * sdTetraEquipotential(q, r);
    case 7: return sMin * sdTubeZ(q, 0.95 * r, 0.36 * r, 0.42 * r);
    case 8: return sMin * sdCappedTorusZ(q, vec2(sin(2.15), cos(2.15)), r, 0.32 * r);
    case 9: return sMin * sdChainLinkZ(q, 0.48 * r, 0.72 * r, 0.28 * r);
    case 10: return sMin * sdCutSphere(vec3(q.x, q.y + 0.35 * r, q.z), 1.15 * r, 0.0);
    case 11: return sMin * sdCutSphere(vec3(q.x, q.y + 0.62 * r, q.z), 1.15 * r, 0.28 * r);
    case 12: return sMin * sdCutHollowSphere(vec3(q.x, q.y - 0.15 * r, q.z), 1.1 * r, 0.16 * r, 0.14 * r);
    case 13: return sMin * sdDeathStarX(q, 1.1 * r, 0.85 * r, 0.95 * r);
    case 14: return sMin * sdSolidAngle(vec3(q.x, q.y + 0.58 * r, q.z), vec2(sin(0.65), cos(0.65)), 1.35 * r);
    case 15: return sMin * sdCapsuleY(q, 0.85 * r, 0.55 * r);
    case 16: return sMin * sdTetraLobe(q, vec3(0.0, 1.0, 0.0), -0.75 * r, 0.75 * r, 0.72 * r, 0.28 * r);
    case 17: return sMin * sdCappedConeY(q, 1.05 * r, 0.95 * r, 0.42 * r);
    case 18: return sMin * sdRoundedCylinderY(q, 0.9 * r, 0.25 * r, 1.15 * r);
    case 19: return sMin * sdRoundBox(q, vec3(1.15, 0.85, 0.95) * r, 0.28 * r);
    case 20: return sMin * sdBoxFrame(q, vec3(1.05, 1.05, 1.05) * r, 0.18 * r);
    case 21: return sMin * sdHexPrismZ(q, 0.98 * r, 0.72 * r);
    case 22: return sMin * sdTriPrismZ(q, 1.15 * r, 0.72 * r);
    case 23: return sMin * sdRhombicPrismZ(q, 1.2 * r, 0.75 * r, 0.62 * r, 0.08 * r);
    case 24: return sMin * sdStarPrismZ(q, 1.18 * r, 5.0, 3.15, 0.62 * r);
    case 25: return sMin * sdSquarePyramid(q, 1.8 * r, 0.95);
    case 26: return sMin * sdSupertoroidZ(q, 0.98 * r, 0.36 * r, 0.55, 0.55);
    case 27: return sMin * sdFacetedGem(q, r);
    case 28: return sMin * sdStepPyramid(q, r);
    case 29: return sMin * sdPipeElbowXY(q, r);
    case 30: return sMin * sdPipeTeeXY(q, r);
    case 31: return sMin * sdPipeYXY(q, r);
    case 32: return sMin * sdPipeCrossXY(q, r);
    case 33: return sMin * sdGearZ(q, r);
    default: return sMin * (length(q) - r);
  }
}

vec3 sdfMouthNormal(vec3 p, int shape, float radius, vec3 shapeScale) {
  vec3 s = max(shapeScale, vec3(0.05));
  float sMin = min(s.x, min(s.y, s.z));
  float e = max(radius * sMin * 1.5e-3, 1e-4);
  vec3 g = vec3(
    sdMouth(p + vec3(e, 0.0, 0.0), shape, radius, s) - sdMouth(p - vec3(e, 0.0, 0.0), shape, radius, s),
    sdMouth(p + vec3(0.0, e, 0.0), shape, radius, s) - sdMouth(p - vec3(0.0, e, 0.0), shape, radius, s),
    sdMouth(p + vec3(0.0, 0.0, e), shape, radius, s) - sdMouth(p - vec3(0.0, 0.0, e), shape, radius, s)
  );
  float glen = length(g);
  if (glen > 1e-6) return g / glen;
  float plen = length(p);
  if (plen > 1e-6) return p / plen;
  return vec3(0.0, 0.0, 1.0);
}

// Two-tier near/far-field evaluator:
// - Single-mouth universes or mouths within 2.4 * maxExtent use exact oriented SDF + 6-tap gradient.
// - Distant mouths (> 3.2 * maxExtent) in multi-mouth universes use a fast analytical radial field.
// - Smoothstep blends across [2.4, 3.2] * maxExtent so there is zero lensing seam.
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

  float farStart = maxExtent * 2.4;
  float farEnd = maxExtent * 3.2;

  if (allowFarApprox && dist >= farEnd) {
    float avgScale = (m.scale.x + m.scale.y + m.scale.z) * 0.33333333;
    gap = max(dist - m.radius * avgScale, 0.0);
    outwardN = dist > 1e-4 ? worldOffset / dist : vec3(0.0, 0.0, 1.0);
    localPos = vec3(0.0);
    localN = vec3(0.0, 0.0, 1.0);
    isExactNear = false;
    return;
  }

  localPos = quatRotateInv(m.quat, worldOffset);
  float exactGap = sdMouth(localPos, m.shape, m.radius, m.scale);
  localN = sdfMouthNormal(localPos, m.shape, m.radius, m.scale);
  vec3 exactN = quatRotate(m.quat, localN);

  if (allowFarApprox && dist > farStart) {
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
    return vec3(0.06, 0.065, 0.08);
  }
  // Golden-ratio-inspired hue separation between universes and crossing orders
  float hue = fract(0.58 + float(uIdx) * 0.381966 + float(crossings) * 0.217391);
  // Modulate luminance slightly across crossing orders so adjacent bounce shells contrast crisply
  float band = mod(float(crossings), 3.0);
  float sat = 0.36 + 0.06 * mod(float(uIdx + crossings), 2.0);
  float lum = 0.27 + 0.075 * band;
  return hslToRgb(hue, sat, lum);
}

float gridLine(float coord, float cells, float derivCoord) {
  float x = coord * cells;
  float distToLine = min(fract(x), 1.0 - fract(x));
  // Cap filter width strictly below 0.5 (0.32 * 1.35 = 0.432) so extreme derivative
  // jumps across discontinuities can never light up the black centers of grid cells.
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

  return clamp(lonCol * vertical + latCol * horizontal, 0.0, 1.0);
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
    return vec3(0.025, 0.028, 0.036);
  }
  if (universeIdx == 0 && crossings == 0) {
    // Baseline obsidian canvas with subtle violet-slate shading on folded (det J < 0) sheets
    vec3 flatSheet = vec3(0.032, 0.044, 0.068);
    // Upside-down copy of the same sheet (det J < 0), kept distinct from phase-regime fills.
    vec3 foldedSheet = vec3(0.24, 0.08, 0.30);
    return signedRatio2d < 0.0 ? foldedSheet : flatSheet;
  }
  int idx = universeIdx - (universeIdx / 6) * 6;
  vec3 base;
  if (idx == 0) base = vec3(0.08, 0.16, 0.24);
  else if (idx == 1) base = vec3(0.05, 0.20, 0.24);
  else if (idx == 2) base = vec3(0.24, 0.14, 0.06);
  else if (idx == 3) base = vec3(0.06, 0.21, 0.14);
  else if (idx == 4) base = vec3(0.23, 0.08, 0.14);
  else base = vec3(0.16, 0.12, 0.26);

  float depthShift = clamp(float(max(crossings - 1, 0)) * 0.12, 0.0, 0.36);
  vec3 tinted = mix(base, base * 1.45 + vec3(0.04), depthShift);
  if (signedRatio2d < 0.0) {
    tinted = mix(tinted, tinted * 1.25 + vec3(0.05, 0.02, 0.05), 0.45);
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
  col = mix(col, vec3(0.24, 0.48, 0.64), lineX * 0.65);
  col = mix(col, vec3(0.36, 0.42, 0.68), lineY * 0.58);
  col = mix(col, vec3(0.58, 0.80, 0.94), max(axisX, axisY) * 0.82);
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

  if (uAppMode == 1) {
    // Catastrophe Lab: orthographic parallel rays mapping screen (X, Y) linearly to control plane
    startPos = vec3(p.x * orthoScale + uControlCenter.x, p.y * orthoScale + uControlCenter.y, ORTHO_START_Z);
    position = startPos;
    ray = vec3(0.0, 0.0, -1.0);

    // Formal Metric Mode (uSolverMode == 1): bypass 3D SDF raymarching completely
    if (uSolverMode == 1) {
      vec2 dStartX = dFdx(startPos.xy);
      vec2 dStartY = dFdy(startPos.xy);
      float pixelWorld = (2.0 * orthoScale) / max(uResolution.y, 1.0);

      vec3 metricBase = vec3(0.030, 0.043, 0.066);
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

        col = mix(col, vec3(0.32, 0.78, 0.94), spokeAlpha);
        col = mix(col, vec3(0.18, 0.88, 0.76), ringAlpha);
        col = mix(col, vec3(0.98, 0.92, 0.65), pinAlpha);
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
    bool allowFar = (uAppMode == 0) && (localMouthCount > 1);

    int hitMouthIdx = -1;
    MouthParams hitMouth;
    vec3 hitLocalPos = vec3(0.0);
    vec3 hitLocalN = vec3(0.0, 0.0, 1.0);
    vec3 hitLocalRay = ray;
    float hitEffectiveR = 0.1;
    float hitEpsBest = 1e-4;
    float hitGap = 1e9;

    vec3 accel1 = vec3(0.0);
    float dt = uAppMode == 1 ? 0.72 : 1e9;

    // Pass 1: evaluate all mouths in the current universe for crossing + potential + safe dt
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
        allowFar && (m.fieldType == 0),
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
      exitLocalRay.z = -exitLocalRay.z;
      vec3 exitLocalN = vec3(hitLocalN.x, hitLocalN.y, -hitLocalN.z);
      float cosOut = clamp(dot(exitLocalRay, exitLocalN), 0.0, 1.0);
      float exitStep = mix(0.28, 0.06, smoothstep(0.15, 0.65, cosOut));
      vec3 exitLocal = vec3(hitLocalPos.x, hitLocalPos.y, -hitLocalPos.z) + exitLocalRay * hitEffectiveR * exitStep;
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
    } else {
      if (exitGuardSteps > 0) exitGuardSteps -= 1;

      vec3 prevPos = position;

      // Velocity Verlet kick, then evaluate second-half multi-body acceleration
      vec3 velocity = ray * LIGHT_SPEED + 0.5 * accel1 * dt;
      position += velocity * dt;

      if (uAppMode == 1 && position.z <= ORTHO_END_Z) {
        float dz = position.z - prevPos.z;
        float tHit = abs(dz) > 1e-6 ? clamp((ORTHO_END_Z - prevPos.z) / dz, 0.0, 1.0) : 1.0;
        finalPos = mix(prevPos, position, tHit);
        hitOrthoPlane = true;
        break;
      }

      vec3 accel2 = vec3(0.0);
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
          allowFar && (m.fieldType == 0),
          gap2,
          n2,
          lp2,
          ln2,
          d2,
          effR2,
          maxExt2,
          exact2
        );

        accel2 += evalMouthAccel(m, lp2, n2, gap2, effR2);
      }

      velocity += 0.5 * accel2 * dt;
      float speed = length(velocity);
      if (speed > 1e-5) ray = velocity / speed;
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
    vec2 dFinalX = dFdx(finalPos.xy);
    vec2 dFinalY = dFdy(finalPos.xy);
    float detJ2d = dFinalX.x * dFinalY.y - dFinalY.x * dFinalX.y;

    float pixelWorld = (2.0 * orthoScale) / max(uResolution.y, 1.0);
    float baselineDet2d = pixelWorld * pixelWorld;
    float signedRatio2d = detJ2d / max(baselineDet2d, 1e-12);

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
    vec3 col = uCatastropheLayers.w > 0.5
      ? catastropheRegimeColor(currentUniverse, crossings, signedRatio2d, hitBounceCap)
      : vec3(0.032, 0.044, 0.068);

    // Subtle flow-magnitude undertone when Displacement Vectors layer is active.
    // Cyan on the flat sheet, violet where the grid has turned over.
    vec2 disp = finalPos.xy - startPos.xy;
    bool upsideDown = signedRatio2d < 0.0;
    int baseArrowStyle = (currentUniverse > 0)
      ? int(floor(uArrowHeadStyles.z + 0.5))
      : (upsideDown
          ? int(floor(uArrowHeadStyles.y + 0.5))
          : int(floor(uArrowHeadStyles.x + 0.5)));
    vec2 arrowInfo = evalDisplacementArrow(startPos.xy, disp, orthoScale, pixelWorld, baseArrowStyle);
    if (uCatastropheLayers.y > 0.5 && !isTopoSeam2d) {
      vec3 undertone = upsideDown ? vec3(0.09, 0.02, 0.11) : vec3(0.015, 0.065, 0.095);
      col = mix(col, col + undertone, arrowInfo.y * 0.45);
    }

    // 2. Flat Cartesian Output Grid evaluated directly on finalPos.xy
    if (uCatastropheLayers.x > 0.5) {
      col = evalCartesianGrid(finalPos.xy, dFinalX, dFinalY, uControlGridDensity, col);
    }

    // Crisp phase-transition boundary hairline between crossed sheets
    if (uCatastropheLayers.w > 0.5 && !hitBounceCap && topoJump2d > 1e-4) {
      col = mix(col, vec3(0.62, 0.92, 0.98), 0.72);
    }

    // 3. Procedural 2D Base Displacement Vector Field Overlay (from lines at infinity)
    // Flat sheet arrows stay cyan, other-world rays shift sky-ice, upside-down sheets are violet.
    if (uCatastropheLayers.y > 0.5 && !isTopoSeam2d && arrowInfo.x > 0.001) {
      vec3 flatArrow = mix(vec3(0.12, 0.82, 0.96), vec3(0.82, 0.97, 1.0), arrowInfo.y);
      vec3 otherWorldArrow = mix(vec3(0.32, 0.74, 0.98), vec3(0.88, 0.95, 1.0), arrowInfo.y);
      vec3 turnedArrow = mix(vec3(0.78, 0.38, 0.98), vec3(0.98, 0.78, 1.0), arrowInfo.y);
      vec3 arrowCol = upsideDown
        ? turnedArrow
        : (currentUniverse > 0 ? otherWorldArrow : flatArrow);
      col = mix(col, arrowCol, arrowInfo.x * 0.88);
    }

    // 4. Bifurcation Fold Curves (det J = 0)
    if (uCatastropheLayers.z > 0.5) {
      float foldGlow2d = isTopoSeam2d ? 0.0 : (1.0 - smoothstep(0.0, 0.14, foldMetric2d));
      float foldCore2d = isTopoSeam2d
        ? 0.0
        : max(1.0 - smoothstep(0.0, 0.038, foldMetric2d), parityEdge2d * 0.92);
      col = mix(col, vec3(0.98, 0.58, 0.12), foldGlow2d * 0.82);
      col = mix(col, vec3(1.0, 0.97, 0.88), foldCore2d);
    }

    // 5. Door rim: the shape's edge on the control plane, drawn in rose so it
    // does not share the gold crease (det J = 0).
    float doorGap = controlPlaneDoorGap(startPos.xy);
    float doorSpan = max(fwidth(doorGap) * 1.35, pixelWorld * 1.25);
    float doorRim = 1.0 - smoothstep(doorSpan * 0.15, doorSpan, abs(doorGap));
    float doorCore = 1.0 - smoothstep(0.0, doorSpan * 0.42, abs(doorGap));
    col = mix(col, vec3(0.96, 0.34, 0.55), doorRim * 0.92);
    col = mix(col, vec3(1.0, 0.90, 0.93), doorCore);

    /*ISO_WRITES*/

    fragColor = vec4(col, 1.0);
    return;
  }

  // Wormhole Explorer (uAppMode == 0): exact existing perspective pipeline
  if (uDiagnosticMode == 0) {
    vec3 color = sampleUniverse(ray, currentUniverse);
    if (hitBounceCap) {
      color *= 0.12;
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
    diagCol *= 0.65;
  }
  diagCol = mix(diagCol, vec3(1.0, 0.72, 0.18), foldGlow * 0.85);
  diagCol = mix(diagCol, vec3(1.0, 0.99, 0.92), foldCore);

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

const ISO_LAYER_WRITES = `
vec3 sheetFlat = vec3(0.032, 0.044, 0.068);
if (uCatastropheLayers.x > 0.5) {
  sheetFlat = evalCartesianGrid(finalPos.xy, dFinalX, dFinalY, uControlGridDensity, sheetFlat);
}
isoFlat = vec4(sheetFlat, 1.0);

bool baselineSheet = currentUniverse == 0 && crossings == 0 && !hitBounceCap;
isoFold = vec4(
  vec3(0.24, 0.08, 0.30),
  (uCatastropheLayers.w > 0.5 && baselineSheet && upsideDown) ? 1.0 : 0.0
);

bool otherRoom = uCatastropheLayers.w > 0.5 && !hitBounceCap && !baselineSheet;
vec3 roomCol = otherRoom
  ? catastropheRegimeColor(currentUniverse, crossings, signedRatio2d, false)
  : vec3(0.0);
if (uCatastropheLayers.w > 0.5 && !hitBounceCap && topoJump2d > 1e-4) {
  roomCol = mix(max(roomCol, vec3(0.02)), vec3(0.62, 0.92, 0.98), 0.85);
  otherRoom = true;
}
isoRoom = vec4(roomCol, otherRoom ? 1.0 : 0.0);

float doorA = max(doorRim * 0.95, doorCore);
isoDoor = vec4(mix(vec3(0.96, 0.34, 0.55), vec3(1.0, 0.90, 0.93), clamp(doorCore, 0.0, 1.0)), doorA);

float creaseGlow = 0.0;
float creaseCore = 0.0;
if (uCatastropheLayers.z > 0.5) {
  creaseGlow = isTopoSeam2d ? 0.0 : (1.0 - smoothstep(0.0, 0.14, foldMetric2d));
  creaseCore = isTopoSeam2d
    ? 0.0
    : max(1.0 - smoothstep(0.0, 0.038, foldMetric2d), parityEdge2d * 0.92);
}
isoCrease = vec4(vec3(1.0, 0.86, 0.42), max(creaseGlow * 0.9, creaseCore));

vec3 isoFlatArrow = mix(vec3(0.12, 0.82, 0.96), vec3(0.82, 0.97, 1.0), arrowInfo.y);
vec3 isoTurnedArrow = mix(vec3(0.78, 0.38, 0.98), vec3(0.98, 0.78, 1.0), arrowInfo.y);
float vecA = (uCatastropheLayers.y > 0.5 && !isTopoSeam2d) ? arrowInfo.x : 0.0;
isoVecFlat = vec4(isoFlatArrow, upsideDown ? 0.0 : vecA);
isoVecTurn = vec4(isoTurnedArrow, upsideDown ? vecA : 0.0);
`;

const ISO_METRIC_WRITES = `
vec3 mSheet = vec3(0.030, 0.043, 0.066);
if (uCatastropheLayers.x > 0.5) {
  mSheet = evalCartesianGrid(startPos.xy, dStartX, dStartY, uControlGridDensity, mSheet);
}
isoFlat = vec4(mSheet, 1.0);
isoFold = vec4(0.0);
isoRoom = vec4(0.0);
isoDoor = vec4(vec3(0.98, 0.92, 0.65), pinAlpha);
isoCrease = vec4(vec3(0.18, 0.88, 0.76), ringAlpha);
isoVecFlat = vec4(vec3(0.32, 0.78, 0.94), spokeAlpha);
isoVecTurn = vec4(0.0);
`;

function wormholeFragmentShader(isometricLayers: boolean): string {
  return WORMHOLE_FRAGMENT_SOURCE.replace('/*ISO_DECLS*/', isometricLayers ? ISO_LAYER_DECLS : '')
    .replace('/*ISO_CLEAR*/', isometricLayers ? ISO_LAYER_CLEAR : '')
    .replace('/*ISO_CLEAR_CALL*/', isometricLayers ? 'clearIsoLayers();' : '')
    .replace('/*ISO_WRITES*/', isometricLayers ? ISO_LAYER_WRITES : '')
    .replace('/*ISO_METRIC_WRITES*/', isometricLayers ? ISO_METRIC_WRITES : '');
}

/** Screen path. One color output, so the flat view stays on the original shader. */
export const WORMHOLE_FRAGMENT_SHADER = wormholeFragmentShader(false);

/** Same march, plus one output per isometric sheet. Used only for the stack pass. */
export const WORMHOLE_FRAGMENT_SHADER_ISO = wormholeFragmentShader(true);
