/**
 * Adaptive render-scale performance monitor for the wormhole WebGL2 raymarcher.
 *
 * 1. Startup probe: forces a short burst of consecutive frames right after mount
 *    (skipping the first interval so one-time GLSL shader compilation does not
 *    trigger false throttling) to establish the device's baseline frame rate.
 *    If startup performance is already below the low-FPS threshold, it drops
 *    immediately to MIN_RENDER_QUALITY.
 * 2. Continuous monitoring: during subsequent back-to-back rendered frames
 *    (orbiting, keyboard flight, animations, heavier presets), tracks real
 *    frame-to-frame render cadence and drops to MIN_RENDER_QUALITY if sustained
 *    performance falls below the low-FPS threshold.
 * 3. Idle-safe & override-safe: pauses measurement across idle gaps, hidden
 *    tabs, and offline movie renders, and respects explicit manual overrides
 *    when the user drags the Render Scale slider.
 */

export const MIN_RENDER_QUALITY = 0.35;
export const DEFAULT_RENDER_QUALITY = 0.85;

/** FPS threshold below which the render scale automatically drops to minimum. */
export const LOW_FPS_THRESHOLD = 3.0;
/** Frame duration corresponding to LOW_FPS_THRESHOLD (~333.3 ms). */
export const SLOW_FRAME_MS = 1000 / LOW_FPS_THRESHOLD;
/** Severe frame duration (< 2 FPS) that triggers a faster 2-frame drop. */
export const SEVERE_SLOW_FRAME_MS = 500;
/** Ignore single-interval pauses longer than this (tab sleep / debugger pause). */
export const MAX_VALID_FRAME_MS = 10_000;

export interface PerfMonitorOptions {
  /** Number of initial post-first-draw intervals ignored for shader warm-up. Default: 1. */
  warmupIntervals?: number;
  /** Number of measured startup intervals used to establish baseline FPS. Default: 5. */
  startupSampleCount?: number;
  /** Threshold FPS below which throttling triggers. Default: 3.0. */
  lowFpsThreshold?: number;
  /** Consecutive slow runtime frames required to trigger throttling. Default: 3. */
  consecutiveSlowFrames?: number;
}

export class AdaptiveRenderScaleMonitor {
  private readonly warmupIntervalsTarget: number;
  private readonly startupSampleTarget: number;
  private readonly slowFrameMs: number;
  private readonly severeSlowFrameMs: number;
  private readonly consecutiveSlowTarget: number;

  private prevRenderedTimeMs: number | null = null;
  private warmupRemaining: number;
  private startupSamples: number[] = [];
  private startupComplete = false;
  private baselineFps: number | null = null;

  private recentWindowMs: number[] = [];
  private consecutiveSlow = 0;
  private consecutiveSevere = 0;
  private manualOverride = false;
  private autoThrottled = false;

  constructor(options: PerfMonitorOptions = {}) {
    this.warmupIntervalsTarget = Math.max(0, options.warmupIntervals ?? 1);
    this.startupSampleTarget = Math.max(2, options.startupSampleCount ?? 5);
    const lowFps = Math.max(0.5, options.lowFpsThreshold ?? LOW_FPS_THRESHOLD);
    this.slowFrameMs = 1000 / lowFps;
    this.severeSlowFrameMs = Math.max(this.slowFrameMs * 1.4, SEVERE_SLOW_FRAME_MS);
    this.consecutiveSlowTarget = Math.max(2, options.consecutiveSlowFrames ?? 3);
    this.warmupRemaining = this.warmupIntervalsTarget;
  }

  /**
   * Returns true while the monitor still needs forced consecutive rendered
   * frames at startup to establish the baseline frame rate.
   */
  needsStartupProbeFrame(): boolean {
    return !this.startupComplete;
  }

  /** Returns the established startup baseline FPS, or null if not yet measured. */
  getBaselineFps(): number | null {
    return this.baselineFps;
  }

  /** Returns true if auto-throttling has dropped the render scale at least once. */
  wasAutoThrottled(): boolean {
    return this.autoThrottled;
  }

  /**
   * Called whenever the user manually drags the Render Scale slider.
   * When locked above minimum, prevents the throttler from fighting the user.
   */
  setManualOverride(locked: boolean): void {
    this.manualOverride = locked;
    if (locked) {
      this.consecutiveSlow = 0;
      this.consecutiveSevere = 0;
      this.recentWindowMs = [];
    }
  }

  /**
   * Breaks the consecutive-frame chain on idle frames, hidden tabs, or offline
   * movie export so non-rendering gaps never register as slow frames.
   */
  markIdleOrPaused(): void {
    this.prevRenderedTimeMs = null;
    this.consecutiveSlow = 0;
    this.consecutiveSevere = 0;
    this.recentWindowMs = [];
  }

  /** Resets all state and re-arms the startup FPS probe (e.g. on Reset). */
  reset(): void {
    this.prevRenderedTimeMs = null;
    this.warmupRemaining = this.warmupIntervalsTarget;
    this.startupSamples = [];
    this.startupComplete = false;
    this.baselineFps = null;
    this.recentWindowMs = [];
    this.consecutiveSlow = 0;
    this.consecutiveSevere = 0;
    this.manualOverride = false;
    this.autoThrottled = false;
  }

  /**
   * Records a rendered frame timestamp (ms from requestAnimationFrame).
   * Returns true if render quality should immediately drop to MIN_RENDER_QUALITY.
   */
  recordRenderedFrame(timestampMs: number, currentQuality: number): boolean {
    if (this.prevRenderedTimeMs === null) {
      this.prevRenderedTimeMs = timestampMs;
      return false;
    }

    const dtMs = timestampMs - this.prevRenderedTimeMs;
    this.prevRenderedTimeMs = timestampMs;

    if (!Number.isFinite(dtMs) || dtMs <= 0 || dtMs > MAX_VALID_FRAME_MS) {
      this.consecutiveSlow = 0;
      this.consecutiveSevere = 0;
      this.recentWindowMs = [];
      return false;
    }

    // Discard initial shader-compilation warm-up interval(s)
    if (this.warmupRemaining > 0) {
      this.warmupRemaining -= 1;
      return false;
    }

    const canThrottle = !this.manualOverride && currentQuality > MIN_RENDER_QUALITY + 1e-3;

    // Track consecutive slow / severe intervals
    if (dtMs >= this.slowFrameMs) {
      this.consecutiveSlow += 1;
    } else {
      this.consecutiveSlow = 0;
    }

    if (dtMs >= this.severeSlowFrameMs) {
      this.consecutiveSevere += 1;
    } else {
      this.consecutiveSevere = 0;
    }

    // Sliding window of the latest 4 consecutive rendered frames
    this.recentWindowMs.push(dtMs);
    if (this.recentWindowMs.length > 4) {
      this.recentWindowMs.shift();
    }

    // Phase 1: Startup baseline probe
    if (!this.startupComplete) {
      this.startupSamples.push(dtMs);

      // Early exit during startup if 2 consecutive post-warmup frames are already too slow
      if (this.consecutiveSlow >= 2) {
        this.finalizeStartupBaseline();
        if (canThrottle) {
          return this.triggerThrottle();
        }
        return false;
      }

      if (this.startupSamples.length >= this.startupSampleTarget) {
        this.finalizeStartupBaseline();
        if (
          canThrottle &&
          this.baselineFps !== null &&
          this.baselineFps < 1000 / this.slowFrameMs
        ) {
          return this.triggerThrottle();
        }
      }
      return false;
    }

    // Phase 2: Ongoing runtime monitoring
    if (!canThrottle) {
      return false;
    }

    const rollingAvgMs =
      this.recentWindowMs.length >= this.consecutiveSlowTarget
        ? this.recentWindowMs.reduce((sum, v) => sum + v, 0) / this.recentWindowMs.length
        : 0;

    if (
      this.consecutiveSevere >= 2 ||
      this.consecutiveSlow >= this.consecutiveSlowTarget ||
      (rollingAvgMs >= this.slowFrameMs && this.recentWindowMs.length >= this.consecutiveSlowTarget)
    ) {
      return this.triggerThrottle();
    }

    return false;
  }

  private finalizeStartupBaseline(): void {
    this.startupComplete = true;
    if (this.startupSamples.length === 0) {
      this.baselineFps = null;
      return;
    }
    const sorted = [...this.startupSamples].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const medianMs =
      sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
    this.baselineFps = medianMs > 0 ? 1000 / medianMs : null;
  }

  private triggerThrottle(): boolean {
    this.autoThrottled = true;
    this.prevRenderedTimeMs = null;
    this.consecutiveSlow = 0;
    this.consecutiveSevere = 0;
    this.recentWindowMs = [];
    return true;
  }
}

/**
 * Computes effective WebGL pixel ratio from the user's render scale.
 * At higher scales (>= 0.65), preserves up to 1.5x HiDPI sharpness;
 * at MIN_RENDER_QUALITY (0.35), tapers out the HiDPI multiplier so older
 * Retina laptops genuinely drop down to 0.35x CSS resolution.
 */
export function computeEffectivePixelRatio(renderScale: number, devicePixelRatio: number): number {
  const scale = Math.min(1, Math.max(MIN_RENDER_QUALITY, renderScale));
  const rawDpr = Math.min(Math.max(devicePixelRatio || 1, 1), 1.5);
  const dprBlend = Math.min(1, Math.max(0, (scale - MIN_RENDER_QUALITY) / 0.3));
  const effectiveDpr = 1 + (rawDpr - 1) * dprBlend;
  return Math.max(effectiveDpr * scale, MIN_RENDER_QUALITY);
}
