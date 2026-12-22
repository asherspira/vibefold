import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  GRAPH_BRANCH_PALETTE,
  getDefaultUnionEndColor,
  lerpHexSrgb,
  resolveBranchColor,
  resolveUnionEndColor,
} from './branchGradient.ts';

describe('branchGradient two-colour sRGB interpolation (§1.5)', () => {
  it('interpolates endpoints and midpoints in sRGB bytes', () => {
    assert.equal(lerpHexSrgb('#000000', '#ffffff', 0), '#000000');
    assert.equal(lerpHexSrgb('#000000', '#ffffff', 1), '#ffffff');
    assert.equal(lerpHexSrgb('#000000', '#ffffff', 0.5), '#808080');
    assert.equal(lerpHexSrgb('#38bdf8', '#10b981', 0), '#38bdf8');
    assert.equal(lerpHexSrgb('#38bdf8', '#10b981', 1), '#10b981');
  });

  it('clamps out-of-range and non-finite t values safely', () => {
    assert.equal(lerpHexSrgb('#38bdf8', '#a855f7', -0.5), '#38bdf8');
    assert.equal(lerpHexSrgb('#38bdf8', '#a855f7', 1.5), '#a855f7');
    assert.equal(lerpHexSrgb('#38bdf8', '#a855f7', Number.NaN), '#38bdf8');
  });

  it('computes default end colour as (paletteIndex + 2) mod 6 and #f43f5e for custom colours', () => {
    for (let i = 0; i < GRAPH_BRANCH_PALETTE.length; i++) {
      const expected = GRAPH_BRANCH_PALETTE[(i + 2) % GRAPH_BRANCH_PALETTE.length];
      assert.equal(getDefaultUnionEndColor(GRAPH_BRANCH_PALETTE[i]), expected);
    }
    assert.equal(getDefaultUnionEndColor('#123456'), '#f43f5e');
  });

  it('honours explicit valid endColor override and silently falls back on invalid hex', () => {
    assert.equal(resolveUnionEndColor('#38bdf8', '#a855f7'), '#a855f7');
    assert.equal(resolveUnionEndColor('#38bdf8', undefined), '#10b981');
    assert.equal(resolveUnionEndColor('#38bdf8', 'invalid'), '#10b981');
    assert.equal(resolveBranchColor('#38bdf8', '#38bdf8', 0.5), '#38bdf8');
  });
});
