import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ISO_LAYER_VISIBILITY,
  ISO_COS30,
  ISO_DEFAULT_PITCH_DEG,
  ISO_DEFAULT_YAW_DEG,
  ISO_DEFAULT_ZOOM,
  ISO_GAP_CSS_PX,
  ISO_LAYERS,
  ISO_MAX_PITCH_DEG,
  ISO_MAX_ZOOM,
  ISO_MIN_PITCH_DEG,
  ISO_MIN_ZOOM,
  ISO_SIN30,
  clampIsoPitchDeg,
  clampIsoZoom,
  computeIsoStackMetrics,
  isoLayerHeightSlot,
  isoLayerVisibilityMask,
  isoLayerZOffsetPx,
  isometricLayerAnchor,
  isometricScale,
  isometricSourcePixel,
  normalizeIsoYawDeg,
  projectControlPixelToIsoScreen,
  resolveIsoCameraBasis,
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

  it('reproduces classic COS30/SIN30 projection identically at default camera pose', () => {
    const w = 1280;
    const h = 720;
    const opts = {
      spread: 1.0,
      yawDeg: ISO_DEFAULT_YAW_DEG,
      pitchDeg: ISO_DEFAULT_PITCH_DEG,
      zoom: ISO_DEFAULT_ZOOM,
    };
    const scale = isometricScale(w, h, ISO_GAP_CSS_PX, opts);
    const cam = resolveIsoCameraBasis(scale, opts);
    assert.ok(Math.abs(cam.zScale - 1.0) < 1e-9);
    assert.ok(Math.abs(cam.planeScale * cam.yawCos - scale * ISO_COS30) < 1e-9);
    assert.ok(Math.abs(cam.planeScale * cam.yawSin * cam.pitchSin - scale * ISO_SIN30) < 1e-9);

    const srcX = 910;
    const srcYTop = 215;
    const zOff = 48;
    const [sx, sy] = projectControlPixelToIsoScreen(srcX, srcYTop, zOff, w, h, scale, opts);
    const dx = srcX - w * 0.5;
    const dy = h - srcYTop - h * 0.5;
    const classicX = w * 0.5 + (dx - dy) * scale * ISO_COS30;
    const classicY = h - (h * 0.5 + (dx + dy) * scale * ISO_SIN30 + zOff);
    assert.ok(Math.abs(sx - classicX) < 1e-6);
    assert.ok(Math.abs(sy - classicY) < 1e-6);
  });

  it('round-trips projectControlPixelToIsoScreen through isometricSourcePixel across arbitrary yaw, pitch, and zoom', () => {
    const w = 1200;
    const h = 800;
    const onlyLayer3 = ISO_LAYERS.map((_, i) => i === 3);
    const poses = [
      { spread: 1.15, yawDeg: 45, pitchDeg: ISO_DEFAULT_PITCH_DEG, zoom: 1.0 },
      { spread: 1.0, yawDeg: 0, pitchDeg: 30, zoom: 1.5 },
      { spread: 1.4, yawDeg: 90, pitchDeg: 65, zoom: 0.7 },
      { spread: 0.8, yawDeg: 180, pitchDeg: 12, zoom: 2.25 },
      { spread: 1.2, yawDeg: -135, pitchDeg: 80, zoom: 3.1 },
    ];

    for (const opts of poses) {
      const metrics = computeIsoStackMetrics(w, h, ISO_GAP_CSS_PX, opts);
      const srcX = 640;
      const srcYTop = 310;
      const [sx, sy] = projectControlPixelToIsoScreen(
        srcX,
        srcYTop,
        metrics.zOffsets[3],
        w,
        h,
        metrics.scale,
        opts
      );

      const hit = isometricSourcePixel(sx, sy, w, h, onlyLayer3, opts);
      assert.ok(hit !== null, `expected hit for pose ${JSON.stringify(opts)}`);
      assert.equal(hit.layerIndex, 3);
      assert.ok(Math.abs(hit.x - srcX) < 1e-4);
      assert.ok(Math.abs(hit.yTop - srcYTop) < 1e-4);
    }
  });

  it('tracks the rightmost projected corner in isometricLayerAnchor across 360-degree rotation and zoom', () => {
    const w = 1000;
    const h = 700;

    // Default pose matches classic right corner (w, h)
    const defaultOpts = { spread: 1.0, pairVectors: false };
    const defaultScale = isometricScale(w, h, ISO_GAP_CSS_PX, defaultOpts);
    const z4 = isoLayerZOffsetPx(4, ISO_GAP_CSS_PX, defaultOpts);
    const [expectedX, expectedY] = projectControlPixelToIsoScreen(
      w,
      h,
      z4,
      w,
      h,
      defaultScale,
      defaultOpts
    );
    const defaultAnchor = isometricLayerAnchor(4, w, h, defaultOpts);
    assert.ok(Math.abs(defaultAnchor.cornerX - expectedX) < 1e-6);
    assert.ok(Math.abs(defaultAnchor.cornerY - expectedY) < 1e-6);

    // Across arbitrary yaw angles and zoom levels, the anchor is always the maximum screen-X corner
    for (const yawDeg of [-150, -60, 0, 45, 110, 175]) {
      const opts = { spread: 1.0, yawDeg, pitchDeg: 40, zoom: 1.8 };
      const scale = isometricScale(w, h, ISO_GAP_CSS_PX, opts);
      const zLayer = isoLayerZOffsetPx(2, ISO_GAP_CSS_PX, opts);
      const corners: [number, number][] = [
        [0, 0],
        [w, 0],
        [w, h],
        [0, h],
      ];
      let maxCornerX = -Infinity;
      for (const [cx, cy] of corners) {
        const [sx] = projectControlPixelToIsoScreen(cx, cy, zLayer, w, h, scale, opts);
        if (sx > maxCornerX) maxCornerX = sx;
      }
      const anchor = isometricLayerAnchor(2, w, h, opts);
      assert.ok(Math.abs(anchor.cornerX - maxCornerX) < 1e-6);
    }

    // Zoom scales distance from viewport center linearly
    const anchor1x = isometricLayerAnchor(5, w, h, { spread: 1.0, zoom: 1.0 });
    const anchor2x = isometricLayerAnchor(5, w, h, { spread: 1.0, zoom: 2.0 });
    assert.ok(Math.abs((anchor2x.cornerX - w * 0.5) - 2 * (anchor1x.cornerX - w * 0.5)) < 1e-6);
    assert.ok(Math.abs((anchor2x.cornerY - h * 0.5) - 2 * (anchor1x.cornerY - h * 0.5)) < 1e-6);
  });

  it('normalizes yaw and clamps pitch and zoom to safe bounds', () => {
    assert.equal(normalizeIsoYawDeg(225), -135);
    assert.equal(normalizeIsoYawDeg(-225), 135);
    assert.equal(normalizeIsoYawDeg(180), 180);
    assert.equal(normalizeIsoYawDeg(-180), 180);
    assert.equal(normalizeIsoYawDeg(Number.NaN), ISO_DEFAULT_YAW_DEG);

    assert.equal(clampIsoPitchDeg(0), ISO_MIN_PITCH_DEG);
    assert.equal(clampIsoPitchDeg(90), ISO_MAX_PITCH_DEG);
    assert.equal(clampIsoPitchDeg(42), 42);
    assert.equal(clampIsoPitchDeg(Number.NaN), ISO_DEFAULT_PITCH_DEG);

    assert.equal(clampIsoZoom(0.1), ISO_MIN_ZOOM);
    assert.equal(clampIsoZoom(10), ISO_MAX_ZOOM);
    assert.equal(clampIsoZoom(1.75), 1.75);
    assert.equal(clampIsoZoom(Number.NaN), ISO_DEFAULT_ZOOM);
  });
});
