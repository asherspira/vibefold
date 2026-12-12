// Composites the 7 Catastrophe Lab MRT sheets (isoFlat..isoVecTurn) into a
// vertically exploded isometric glass-plate stack.

export const CATASTROPHE_ISO_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

layout(location = 0) out vec4 fragColor;

uniform vec2 uResolution;
uniform float uGap;
uniform float uScale;
uniform int uLayerMask;
uniform sampler2D uLayer0;
uniform sampler2D uLayer1;
uniform sampler2D uLayer2;
uniform sampler2D uLayer3;
uniform sampler2D uLayer4;
uniform sampler2D uLayer5;
uniform sampler2D uLayer6;

const float COS30 = 0.86602540378;
const float SIN30 = 0.5;
const float CENTER_LAYER = 3.0;

vec2 isoUvForLayer(vec2 fragPos, float layerIdx) {
  vec2 halfRes = uResolution * 0.5;
  float u = fragPos.x - halfRes.x;
  float v = fragPos.y - halfRes.y;
  float zOff = (layerIdx - CENTER_LAYER) * uGap;
  float a = u / max(uScale * COS30, 1e-4);
  float b = (v - zOff) / max(uScale * SIN30, 1e-4);
  float dx = 0.5 * (a + b);
  float dy = 0.5 * (b - a);
  return (vec2(dx, dy) + halfRes) / max(uResolution, vec2(1.0));
}

void compositeSheet(
  inout vec3 col,
  vec2 fragPos,
  float layerIdx,
  sampler2D tex,
  vec3 rimColor,
  float glassTint,
  bool opaqueBase
) {
  vec2 uv = isoUvForLayer(fragPos, layerIdx);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return;

  vec2 edgeDistPx = min(uv, 1.0 - uv) * uResolution * uScale;
  float minEdge = min(edgeDistPx.x, edgeDistPx.y);
  float border = 1.0 - smoothstep(0.6, 1.8, minEdge);

  vec4 sampleCol = texture(tex, uv);
  if (opaqueBase) {
    col = sampleCol.rgb;
  } else {
    col = mix(col, rimColor * 0.25 + vec3(0.03, 0.05, 0.08), glassTint);
    col = mix(col, sampleCol.rgb, clamp(sampleCol.a, 0.0, 1.0));
  }
  col = mix(col, rimColor, border * 0.62);
}

void main() {
  vec2 fragPos = gl_FragCoord.xy;
  vec2 uvBg = fragPos / max(uResolution, vec2(1.0));
  vec3 col = mix(vec3(0.018, 0.026, 0.044), vec3(0.032, 0.044, 0.072), uvBg.y);

  if ((uLayerMask & (1 << 0)) != 0) compositeSheet(col, fragPos, 0.0, uLayer0, vec3(0.22, 0.74, 0.97), 0.0, true);
  if ((uLayerMask & (1 << 1)) != 0) compositeSheet(col, fragPos, 1.0, uLayer1, vec3(0.68, 0.36, 0.96), 0.08, false);
  if ((uLayerMask & (1 << 2)) != 0) compositeSheet(col, fragPos, 2.0, uLayer2, vec3(0.08, 0.56, 0.68), 0.07, false);
  if ((uLayerMask & (1 << 3)) != 0) compositeSheet(col, fragPos, 3.0, uLayer3, vec3(0.96, 0.34, 0.55), 0.06, false);
  if ((uLayerMask & (1 << 4)) != 0) compositeSheet(col, fragPos, 4.0, uLayer4, vec3(0.98, 0.75, 0.14), 0.06, false);
  if ((uLayerMask & (1 << 5)) != 0) compositeSheet(col, fragPos, 5.0, uLayer5, vec3(0.13, 0.83, 0.93), 0.06, false);
  if ((uLayerMask & (1 << 6)) != 0) compositeSheet(col, fragPos, 6.0, uLayer6, vec3(0.78, 0.38, 0.98), 0.06, false);

  fragColor = vec4(col, 1.0);
}
`;
