import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AdaptiveRenderScaleMonitor,
  computeEffectivePixelRatio,
  DEFAULT_RENDER_QUALITY,
  MIN_RENDER_QUALITY,
} from './wormholePerfMonitor.ts';

describe('AdaptiveRenderScaleMonitor', () => {
  it('establishes baseline FPS on startup without throttling fast devices', () => {
    const mon = new AdaptiveRenderScaleMonitor();
    assert.equal(mon.needsStartupProbeFrame(), true);

    let t = 0;
    // Frame 0 (seed) + Frame 1 (shader compile warmup at 900ms — must NOT trigger throttle)
    assert.equal(mon.recordRenderedFrame(t, DEFAULT_RENDER_QUALITY), false);
    t += 900;
    assert.equal(mon.recordRenderedFrame(t, DEFAULT_RENDER_QUALITY), false);

    // 5 steady 60fps startup frames (~16.67ms each)
    for (let i = 0; i < 5; i++) {
      t += 16.67;
      assert.equal(mon.recordRenderedFrame(t, DEFAULT_RENDER_QUALITY), false);
    }

    assert.equal(mon.needsStartupProbeFrame(), false);
    assert.equal(mon.wasAutoThrottled(), false);
    const baseline = mon.getBaselineFps();
    assert.ok(baseline !== null && baseline > 55 && baseline < 65);
  });

  it('drops render scale quickly during startup on slow GPUs (< 3 FPS)', () => {
    const mon = new AdaptiveRenderScaleMonitor();
    let t = 0;
    // Frame 0 + warmup frame
    assert.equal(mon.recordRenderedFrame(t, DEFAULT_RENDER_QUALITY), false);
    t += 600;
    assert.equal(mon.recordRenderedFrame(t, DEFAULT_RENDER_QUALITY), false);

    // 1st post-warmup slow frame (500ms = 2 FPS)
    t += 500;
    assert.equal(mon.recordRenderedFrame(t, DEFAULT_RENDER_QUALITY), false);

    // 2nd consecutive post-warmup slow frame -> immediately drops
    t += 500;
    assert.equal(mon.recordRenderedFrame(t, DEFAULT_RENDER_QUALITY), true);
    assert.equal(mon.needsStartupProbeFrame(), false);
    assert.equal(mon.wasAutoThrottled(), true);
  });

  it('drops render scale when performance degrades mid-session, but ignores idle pauses', () => {
    const mon = new AdaptiveRenderScaleMonitor();
    let t = 0;
    // Fast startup (60 FPS)
    for (let i = 0; i < 7; i++) {
      mon.recordRenderedFrame(t, DEFAULT_RENDER_QUALITY);
      t += 16.67;
    }
    assert.equal(mon.needsStartupProbeFrame(), false);
    assert.equal(mon.wasAutoThrottled(), false);

    // Simulate 3-second idle gap (user stopped moving camera)
    mon.markIdleOrPaused();
    t += 3000;
    assert.equal(mon.recordRenderedFrame(t, DEFAULT_RENDER_QUALITY), false);
    t += 16.67;
    assert.equal(mon.recordRenderedFrame(t, DEFAULT_RENDER_QUALITY), false);

    // Now user switches to heavy multiverse scene and FPS falls to ~2.2 FPS (450ms/frame)
    t += 450;
    assert.equal(mon.recordRenderedFrame(t, DEFAULT_RENDER_QUALITY), false);
    t += 450;
    assert.equal(mon.recordRenderedFrame(t, DEFAULT_RENDER_QUALITY), false);
    t += 450;
    assert.equal(mon.recordRenderedFrame(t, DEFAULT_RENDER_QUALITY), true);
    assert.equal(mon.wasAutoThrottled(), true);

    // Once at MIN_RENDER_QUALITY, does not re-trigger
    t += 600;
    assert.equal(mon.recordRenderedFrame(t, MIN_RENDER_QUALITY), false);
  });

  it('respects manual user override after dragging the Render Scale slider', () => {
    const mon = new AdaptiveRenderScaleMonitor();
    let t = 0;
    for (let i = 0; i < 7; i++) {
      mon.recordRenderedFrame(t, DEFAULT_RENDER_QUALITY);
      t += 16.67;
    }

    mon.setManualOverride(true);
    for (let i = 0; i < 6; i++) {
      t += 700;
      assert.equal(mon.recordRenderedFrame(t, DEFAULT_RENDER_QUALITY), false);
    }

    // Reset clears override and re-arms startup probe
    mon.reset();
    assert.equal(mon.needsStartupProbeFrame(), true);
  });

  it('tapers HiDPI multiplier down to true 0.35x at minimum render scale', () => {
    assert.ok(Math.abs(computeEffectivePixelRatio(0.85, 2) - 1.5 * 0.85) < 1e-6);
    assert.ok(Math.abs(computeEffectivePixelRatio(MIN_RENDER_QUALITY, 2) - MIN_RENDER_QUALITY) < 1e-6);
    assert.ok(Math.abs(computeEffectivePixelRatio(MIN_RENDER_QUALITY, 1) - MIN_RENDER_QUALITY) < 1e-6);
  });
});
