import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ISO_GAP_CSS_PX,
  ISO_LAYER_COUNT,
  ISO_LAYERS,
  isometricScale,
  isometricSourcePixel,
  sourcePixelToScreen,
} from './catastropheIso.ts';

test('isometric planes are one centimeter apart and there is one plane per sheet', () => {
  assert.equal(ISO_LAYERS.length, ISO_LAYER_COUNT);
  assert.ok(Math.abs(ISO_GAP_CSS_PX - 96 / 2.54) < 1e-9);
  assert.ok(isometricScale(1200, 800, ISO_GAP_CSS_PX) > 0.1);
});

test('a pixel on the top plane round-trips through the isometric projection', () => {
  const width = 960;
  const height = 600;
  const layer = ISO_LAYER_COUNT - 1;
  const samples = [
    [80, 70],
    [480, 300],
    [900, 520],
  ];
  for (const [x, yTop] of samples) {
    const screen = sourcePixelToScreen(x, yTop, layer, width, height);
    const hit = isometricSourcePixel(screen.x, screen.yTop, width, height);
    assert.ok(hit, `expected a hit for source ${x},${yTop}`);
    assert.equal(hit.layer, layer);
    assert.ok(Math.abs(hit.x - x) < 0.6, `x ${hit.x} vs ${x}`);
    assert.ok(Math.abs(hit.yTop - yTop) < 0.6, `y ${hit.yTop} vs ${yTop}`);
  }
});

test('the pointer misses when it is outside every plane', () => {
  const hit = isometricSourcePixel(-40, -40, 800, 500);
  assert.equal(hit, null);
});
