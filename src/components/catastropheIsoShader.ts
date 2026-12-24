// Composites the 7 Catastrophe Lab MRT sheets (isoFlat..isoVecTurn) into a
// vertically exploded isometric glass-plate stack with:
// - Interactive 3D orthographic rotation (azimuth yaw, elevation pitch) & zoom
// - Per-layer dynamic Z offsets (Explode Spread 0.0x..2.0x & Pair Vectors to Sheets)
// - Per-layer smooth opacity (Hover-to-Solo dimming to 15%)
// - Optional vertex-displaced Riemann Sheet Fold joining Layer 0 & Layer 1 along det(J) = 0

export const CATASTROPHE_ISO_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

layout(location = 0) out vec4 fragColor;

uniform vec2 uResolution;
uniform float uGap;
uniform float uScale;        // edgeScale = baseScale * zoom
uniform float uPlaneScale;   // baseScale * zoom * sqrt(3/2)
uniform float uZScale;       // (cos(pitch) / cos(pitch0)) * zoom
uniform vec2 uYawCosSin;     // (cos(yaw), sin(yaw))
uniform vec2 uPitchSinCos;   // (sin(pitch), cos(pitch))
uniform int uLayerMask;
uniform int uSkipBaseLayers;
uniform float uLayerZOff[7];
uniform float uLayerOpacity[7];
uniform sampler2D uLayer0;
uniform sampler2D uLayer1;
uniform sampler2D uLayer2;
uniform sampler2D uLayer3;
uniform sampler2D uLayer4;
uniform sampler2D uLayer5;
uniform sampler2D uLayer6;
uniform vec3 uBgBottom;
uniform vec3 uBgTop;
uniform vec3 uGlassBase;
uniform vec3 uRimColors[7];

vec2 isoUvForZOff(vec2 fragPos, float zOff) {
  vec2 halfRes = uResolution * 0.5;
  float u = fragPos.x - halfRes.x;
  float v = fragPos.y - halfRes.y;
  float rx = u / max(uPlaneScale, 1e-4);
  float ry = (v - zOff * uZScale) / max(uPlaneScale * uPitchSinCos.x, 1e-4);
  float dx = rx * uYawCosSin.x + ry * uYawCosSin.y;
  float dy = -rx * uYawCosSin.y + ry * uYawCosSin.x;
  return (vec2(dx, dy) + halfRes) / max(uResolution, vec2(1.0));
}

void compositeSheet(
  inout vec3 col,
  vec2 fragPos,
  float zOff,
  float layerAlpha,
  sampler2D tex,
  vec3 rimColor,
  float glassTint,
  bool opaqueBase
) {
  if (layerAlpha <= 0.001) return;
  vec2 uv = isoUvForZOff(fragPos, zOff);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return;

  vec2 edgeDistPx = min(uv, 1.0 - uv) * uResolution * uScale;
  float minEdge = min(edgeDistPx.x, edgeDistPx.y);
  float border = 1.0 - smoothstep(0.6, 1.8, minEdge);

  vec4 sampleCol = texture(tex, uv);
  if (opaqueBase) {
    col = mix(col, sampleCol.rgb, clamp(layerAlpha, 0.0, 1.0));
  } else {
    col = mix(col, mix(uGlassBase, rimColor, 0.25), glassTint * layerAlpha);
    col = mix(col, sampleCol.rgb, clamp(sampleCol.a, 0.0, 1.0) * layerAlpha);
  }
  col = mix(col, rimColor, border * 0.68 * layerAlpha);
}

void main() {
  vec2 fragPos = gl_FragCoord.xy;
  vec2 uvBg = fragPos / max(uResolution, vec2(1.0));
  vec3 col = mix(uBgBottom, uBgTop, uvBg.y);

  // When uSkipBaseLayers == 0, draw all layers 0..6 in painter's order.
  // When uSkipBaseLayers == 1 (Riemann Sheet Fold active), background is drawn here
  // while Layers 0 & 1 are drawn by vertex-displaced Riemann meshes, followed by the
  // transparent upper-layers pass (uSkipBaseLayers == 2).
  if (uSkipBaseLayers == 0) {
    if ((uLayerMask & (1 << 0)) != 0) compositeSheet(col, fragPos, uLayerZOff[0], uLayerOpacity[0], uLayer0, uRimColors[0], 0.0, true);
    if ((uLayerMask & (1 << 5)) != 0 && uLayerZOff[5] < uLayerZOff[1]) {
      compositeSheet(col, fragPos, uLayerZOff[5], uLayerOpacity[5], uLayer5, uRimColors[5], 0.04, false);
    }
    if ((uLayerMask & (1 << 1)) != 0) compositeSheet(col, fragPos, uLayerZOff[1], uLayerOpacity[1], uLayer1, uRimColors[1], 0.08, false);
    if ((uLayerMask & (1 << 6)) != 0 && uLayerZOff[6] < uLayerZOff[2]) {
      compositeSheet(col, fragPos, uLayerZOff[6], uLayerOpacity[6], uLayer6, uRimColors[6], 0.04, false);
    }
    if ((uLayerMask & (1 << 2)) != 0) compositeSheet(col, fragPos, uLayerZOff[2], uLayerOpacity[2], uLayer2, uRimColors[2], 0.07, false);
    if ((uLayerMask & (1 << 3)) != 0) compositeSheet(col, fragPos, uLayerZOff[3], uLayerOpacity[3], uLayer3, uRimColors[3], 0.06, false);
    if ((uLayerMask & (1 << 4)) != 0) compositeSheet(col, fragPos, uLayerZOff[4], uLayerOpacity[4], uLayer4, uRimColors[4], 0.06, false);
    if ((uLayerMask & (1 << 5)) != 0 && uLayerZOff[5] >= uLayerZOff[1]) {
      compositeSheet(col, fragPos, uLayerZOff[5], uLayerOpacity[5], uLayer5, uRimColors[5], 0.06, false);
    }
    if ((uLayerMask & (1 << 6)) != 0 && uLayerZOff[6] >= uLayerZOff[2]) {
      compositeSheet(col, fragPos, uLayerZOff[6], uLayerOpacity[6], uLayer6, uRimColors[6], 0.06, false);
    }
    fragColor = vec4(col, 1.0);
    return;
  }

  if (uSkipBaseLayers == 1) {
    // Background only (Riemann displaced meshes draw on top next)
    fragColor = vec4(col, 1.0);
    return;
  }

  // uSkipBaseLayers == 2: transparent overlay pass for Layers 2..6 (premultiplied alpha-over)
  vec3 accPremul = vec3(0.0);
  float accA = 0.0;
  for (int pass = 0; pass < 5; pass++) {
    int idx = pass + 2;
    if ((uLayerMask & (1 << idx)) == 0) continue;
    float alphaMul = uLayerOpacity[idx];
    if (alphaMul <= 0.001) continue;
    vec2 uv = isoUvForZOff(fragPos, uLayerZOff[idx]);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;

    vec2 edgeDistPx = min(uv, 1.0 - uv) * uResolution * uScale;
    float minEdge = min(edgeDistPx.x, edgeDistPx.y);
    float border = 1.0 - smoothstep(0.6, 1.8, minEdge);

    vec4 s = vec4(0.0);
    if (idx == 2) s = texture(uLayer2, uv);
    else if (idx == 3) s = texture(uLayer3, uv);
    else if (idx == 4) s = texture(uLayer4, uv);
    else if (idx == 5) s = texture(uLayer5, uv);
    else s = texture(uLayer6, uv);

    vec3 rimCol = uRimColors[idx];
    float glassA = (idx == 2 ? 0.07 : 0.06) * alphaMul;
    vec3 glassC = mix(uGlassBase, rimCol, 0.25);
    accPremul = glassC * glassA + accPremul * (1.0 - glassA);
    accA = glassA + accA * (1.0 - glassA);

    float contentA = clamp(s.a, 0.0, 1.0) * alphaMul;
    accPremul = s.rgb * contentA + accPremul * (1.0 - contentA);
    accA = contentA + accA * (1.0 - contentA);

    float bA = border * 0.68 * alphaMul;
    accPremul = rimCol * bA + accPremul * (1.0 - bA);
    accA = bA + accA * (1.0 - bA);
  }
  vec3 outRgb = accA > 1e-4 ? accPremul / accA : vec3(0.0);
  fragColor = vec4(outRgb, clamp(accA, 0.0, 1.0));
}
`;

/**
 * Vertex-displaced Riemann Sheet Fold shader for Layer 0 (Flat sheet) and Layer 1
 * (Upside-down sheet). Both sheets displace smoothly by `sign(det J) * tanh(|det J|)`
 * around their shared midpoint seam so where `det(J) = 0`, both surfaces converge to
 * zero relative offset and physically join along `5. Crease`.
 */
export const CATASTROPHE_ISO_RIEMANN_VERTEX_SHADER = /* glsl */ `
precision highp float;

uniform vec2 uResolution;
uniform float uScale;
uniform float uPlaneScale;
uniform float uZScale;
uniform vec2 uYawCosSin;
uniform vec2 uPitchSinCos;
uniform float uSeamZ;
uniform float uHalfGap;
uniform float uSheetRole; // 0.0 = Flat sheet (det J >= 0), 1.0 = Upside-down sheet (det J < 0)
uniform sampler2D uLayer0; // .a packs 0.5 + 0.5 * sign(detJ) * tanh(|detJ|)

out vec2 vUv;
out float vFoldH;

void main() {
  vUv = uv;
  float encodedH = texture(uLayer0, uv).a;
  float foldH = clamp(encodedH * 2.0 - 1.0, -1.0, 1.0);
  vFoldH = foldH;

  // Map plane UV [0, 1] -> source pixel offset (dx, dy) matching isoUvForZOff
  vec2 halfRes = uResolution * 0.5;
  vec2 dxy = (uv - 0.5) * uResolution;

  // Smooth Z-displacement proportional to sign(det J) * tanh(|det J|):
  // Flat sheet (det J > 0) sits below seam; Upside-down sheet (det J < 0) sits above seam;
  // at det J = 0 (foldH == 0), both sheets meet cleanly at uSeamZ!
  float zOff = uSeamZ - uHalfGap * foldH;
  // Tiny sub-pixel separation for the upside-down overlay sheet so it never Z-fights at the crease
  if (uSheetRole > 0.5) {
    zOff += 0.35;
  }

  float rx = dxy.x * uYawCosSin.x - dxy.y * uYawCosSin.y;
  float ry = dxy.x * uYawCosSin.y + dxy.y * uYawCosSin.x;
  float u = rx * uPlaneScale;
  float v = ry * uPitchSinCos.x * uPlaneScale + zOff * uZScale;

  vec2 ndc = vec2(u, v) / max(halfRes, vec2(1.0));
  // Orthographic depth ordering: higher zOff & nearer front-edge (-ry) sit closer to camera
  float camDist = (zOff * uZScale * uPitchSinCos.x - ry * uPitchSinCos.y * uPlaneScale) * 0.25;
  float depthZ = clamp(0.5 - camDist / max(uResolution.y, 1.0), -0.9, 0.9);
  gl_Position = vec4(ndc, depthZ, 1.0);
}
`;

export const CATASTROPHE_ISO_RIEMANN_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

layout(location = 0) out vec4 fragColor;

uniform vec2 uResolution;
uniform float uScale;
uniform float uSheetRole; // 0.0 = Flat sheet, 1.0 = Upside-down sheet
uniform float uOpacity;
uniform vec3 uRimColor;
uniform vec3 uGlassBase;
uniform vec3 uCreaseColor;
uniform sampler2D uLayer0;
uniform sampler2D uLayer1;

in vec2 vUv;
in float vFoldH;

void main() {
  if (uOpacity <= 0.001) discard;

  vec2 edgeDistPx = min(vUv, 1.0 - vUv) * uResolution * uScale;
  float minEdge = min(edgeDistPx.x, edgeDistPx.y);
  float border = 1.0 - smoothstep(0.6, 1.8, minEdge);

  // Subtle slope shading along the Riemann fold curve + crease sheen at det(J) = 0
  float creaseProx = 1.0 - smoothstep(0.0, 0.16, abs(vFoldH));
  float slopeShade = 0.92 + 0.12 * vFoldH;

  if (uSheetRole < 0.5) {
    vec4 s0 = texture(uLayer0, vUv);
    vec3 col = s0.rgb * slopeShade;
    col = mix(col, uCreaseColor, creaseProx * 0.22);
    col = mix(col, uRimColor, border * 0.68);
    fragColor = vec4(col, clamp(uOpacity, 0.0, 1.0));
  } else {
    vec4 s1 = texture(uLayer1, vUv);
    float contentA = clamp(s1.a, 0.0, 1.0);
    float glassA = 0.07;
    float outA = max(max(contentA, glassA), border * 0.68) * uOpacity;
    if (outA <= 0.002) discard;
    vec3 col = mix(uGlassBase, uRimColor, 0.25);
    col = mix(col, s1.rgb * slopeShade, contentA);
    col = mix(col, uCreaseColor, creaseProx * contentA * 0.35);
    col = mix(col, uRimColor, border * 0.72);
    fragColor = vec4(col, clamp(outA, 0.0, 1.0));
  }
}
`;
