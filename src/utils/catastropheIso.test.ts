import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ISO_LAYER_VISIBILITY,
  ISO_GAP_CSS_PX,
  ISO_LAYERS,
  computeIsoStackMetrics,
  isoLayerHeightSlot,
  isoLayerVisibilityMask,
  isoLayerZOffsetPx,
  isometricLayerAnchor,
  isometricScale,
  isometricSourcePixel,
  projectControlPixelToIsoScreen,
  worldZToIsoZOffsetPx,
} from './catastropheIso.ts';

describe('catastropheIso stack geometry & projection', () => {
  it('packs 7-bit visibility masks accurately', () => {
    assert.equal(isoLayerVisibilityMask(DEFAULT_ISO_LAYER_VISIBILITY), 0b1111111);
    assert.equal(isoLayerVisibilityMask([false, false, false, false, false, false, false]), 0);
    assert.equal(isoLayerVisibilityMask([true, false, true, false, false, false, true]), 0b1000101);
  });

  it('respects Explode Spread from 0.0x (flat collapse) to 2.0x (wide)', () => {
    for (let i = 0; i < ISO_LAYERS.length; i++) {
      assert.equal(isoLayerZOffsetPx(i, ISO_GAP_CSS_PX, { spread: 0 }), 0);
    }
    const z1 = isoLayerZOffsetPx(6, ISO_GAP_CSS_PX, { spread: 1.0 });
    const z2 = isoLayerZOffsetPx(6, ISO_GAP_CSS_PX, { spread: 2.0 });
    assert.ok(Math.abs(z2 - z1 * 2) < 1e-6);
    assert.equal(isoLayerZOffsetPx(3, ISO_GAP_CSS_PX, { spread: 1.0 }), 0);
  });

  it('collapses vector layers onto Flat and Upside-down sheets when pairVectors is enabled', () => {
    assert.equal(isoLayerHeightSlot(5, false), 5);
    assert.equal(isoLayerHeightSlot(6, false), 6);
    assert.equal(isoLayerHeightSlot(5, true), 0);
    assert.equal(isoLayerHeightSlot(6, true), 1);

    const z0 = isoLayerZOffsetPx(0, ISO_GAP_CSS_PX, { pairVectors: true, spread: 1.0 });
    const z1 = isoLayerZOffsetPx(1, ISO_GAP_CSS_PX, { pairVectors: true, spread: 1.0 });
    const z5 = isoLayerZOffsetPx(5, ISO_GAP_CSS_PX, { pairVectors: true, spread: 1.0 });
    const z6 = isoLayerZOffsetPx(6, ISO_GAP_CSS_PX, { pairVectors: true, spread: 1.0 });
    // Paired vector layers sit just slightly above their host sheets (0.06 * gap)
    assert.ok(z5 > z0 && z5 - z0 < ISO_GAP_CSS_PX * 0.15);
    assert.ok(z6 > z1 && z6 - z1 < ISO_GAP_CSS_PX * 0.15);
    // And both stay well below Layer 2 (Other room)
    const z2 = isoLayerZOffsetPx(2, ISO_GAP_CSS_PX, { pairVectors: true, spread: 1.0 });
    assert.ok(z6 < z2);
  });

  it('maps physical ray worldZ [-4, 0, +4] cleanly onto isometric stack Z-offsets', () => {
    const opts = { spread: 1.25, pairVectors: false };
    const zBottom = isoLayerZOffsetPx(0, ISO_GAP_CSS_PX, opts);
    const zDoor = isoLayerZOffsetPx(3, ISO_GAP_CSS_PX, opts);
    const zTop = isoLayerZOffsetPx(6, ISO_GAP_CSS_PX, opts);
    assert.ok(Math.abs(worldZToIsoZOffsetPx(-4, ISO_GAP_CSS_PX, opts) - zBottom) < 1e-6);
    assert.ok(Math.abs(worldZToIsoZOffsetPx(0, ISO_GAP_CSS_PX, opts) - zDoor) < 1e-6);
    assert.ok(Math.abs(worldZToIsoZOffsetPx(4, ISO_GAP_CSS_PX, opts) - zTop) < 1e-6);
  });

  it('round-trips projectControlPixelToIsoScreen through isometricSourcePixel', () => {
    const w = 1200;
    const h = 800;
    const opts = { spread: 1.15, pairVectors: false };
    const metrics = computeIsoStackMetrics(w, h, ISO_GAP_CSS_PX, opts);
    const onlyLayer3 = ISO_LAYERS.map((_, i) => i === 3);

    const srcX = 640;
    const srcYTop = 310;
    const [sx, sy] = projectControlPixelToIsoScreen(
      srcX,
      srcYTop,
      metrics.zOffsets[3],
      w,
      h,
      metrics.scale
    );

    const hit = isometricSourcePixel(sx, sy, w, h, onlyLayer3, opts);
    assert.ok(hit !== null);
    assert.equal(hit.layerIndex, 3);
    assert.ok(Math.abs(hit.x - srcX) < 1e-4);
    assert.ok(Math.abs(hit.yTop - srcYTop) < 1e-4);
  });

  it('computes isometricLayerAnchor matching the right-hand corner of each sheet', () => {
    const w = 1000;
    const h = 700;
    const opts = { spread: 1.0, pairVectors: false };
    const scale = isometricScale(w, h, ISO_GAP_CSS_PX, opts);
    const z4 = isoLayerZOffsetPx(4, ISO_GAP_CSS_PX, opts);
    const [expectedX, expectedY] = projectControlPixelToIsoScreen(w, h, z4, w, h, scale);
    const anchor = isometricLayerAnchor(4, w, h, opts);
    assert.ok(Math.abs(anchor.cornerX - expectedX) < 1e-6);
    assert.ok(Math.abs(anchor.cornerY - expectedY) < 1e-6);
  });
});
