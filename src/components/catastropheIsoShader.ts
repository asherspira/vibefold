import { ISO_COS30, ISO_LAYER_COUNT, ISO_SIN30 } from '../utils/catastropheIso';

/**
 * Draws the already-split catastrophe layers as stacked isometric planes.
 * The ray march stays in the main shader; this pass only projects.
 */
export const CATASTROPHE_ISO_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

layout(location = 0) out vec4 fragColor;

uniform vec2 uResolution;
uniform float uGap;
uniform float uScale;
uniform sampler2D uLayer0;
uniform sampler2D uLayer1;
uniform sampler2D uLayer2;
uniform sampler2D uLayer3;
uniform sampler2D uLayer4;
uniform sampler2D uLayer5;
uniform sampler2D uLayer6;

const float ISO_COS30 = ${ISO_COS30.toFixed(16)};
const float ISO_SIN30 = ${ISO_SIN30.toFixed(16)};
const float LIFT_COUNT = float(${ISO_LAYER_COUNT});

struct IsoHit {
  vec2 uv;
  float inside;
};

IsoHit projectLayer(float lift) {
  vec2 centered = gl_FragCoord.xy - uResolution * 0.5;
  // gl_FragCoord is y-up. The stack is centered, so the stored height is
  // screen-up plus half the stack, matching isometricSourcePixel.
  centered.y += (LIFT_COUNT - 1.0) * uGap * 0.5;
  float u = centered.x / ISO_COS30;
  float v = (centered.y - lift) / ISO_SIN30;
  vec2 c = vec2(0.5 * (u + v), 0.5 * (v - u)) / max(uScale, 1e-4);
  vec2 uv = c / uResolution + 0.5;
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  return IsoHit(uv, inside);
}

vec4 sampleLayer(int index, vec2 uv) {
  if (index == 0) return texture(uLayer0, uv);
  if (index == 1) return texture(uLayer1, uv);
  if (index == 2) return texture(uLayer2, uv);
  if (index == 3) return texture(uLayer3, uv);
  if (index == 4) return texture(uLayer4, uv);
  if (index == 5) return texture(uLayer5, uv);
  return texture(uLayer6, uv);
}

vec3 layerTint(int index) {
  if (index == 0) return vec3(0.49, 0.83, 0.99);
  if (index == 1) return vec3(0.78, 0.38, 0.98);
  if (index == 2) return vec3(0.13, 0.83, 0.93);
  if (index == 3) return vec3(0.96, 0.34, 0.55);
  if (index == 4) return vec3(0.98, 0.75, 0.14);
  if (index == 5) return vec3(0.40, 0.91, 0.98);
  return vec3(0.91, 0.84, 1.0);
}

void main() {
  vec3 acc = vec3(0.012, 0.016, 0.028);

  for (int i = 0; i < ${ISO_LAYER_COUNT}; i++) {
    float lift = float(i) * uGap;
    IsoHit shadow = projectLayer(lift - 8.0);
    if (shadow.inside > 0.5) {
      acc *= 0.78;
    }

    IsoHit hit = projectLayer(lift);
    if (hit.inside < 0.5) continue;

    vec3 tint = layerTint(i);
    acc = mix(acc, tint * 0.22 + vec3(0.02, 0.025, 0.04), 0.55);

    vec4 sampleColor = sampleLayer(i, clamp(hit.uv, 0.0, 1.0));
    acc = sampleColor.rgb * sampleColor.a + acc * (1.0 - sampleColor.a);

    float edge = min(min(hit.uv.x, 1.0 - hit.uv.x), min(hit.uv.y, 1.0 - hit.uv.y));
    float fw = max(fwidth(edge), 1e-4);
    float border = 1.0 - smoothstep(0.0, fw * 1.8, edge);
    acc = mix(acc, tint, border * 0.9);
  }

  fragColor = vec4(acc, 1.0);
}
`;
