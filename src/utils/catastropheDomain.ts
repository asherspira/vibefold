export interface AxisDomain {
  label: string; // e.g., "Cash Rate"
  unit: string; // e.g., "%" or "$B/mo"
  min: number; // Real-world value mapped to -orthoScale (e.g., 0.25)
  max: number; // Real-world value mapped to +orthoScale (e.g., 7.50)
  decimals: number; // Formatting precision (e.g., 2)
}

export interface ControlAxisDomains {
  x: AxisDomain;
  y: AxisDomain;
}

/**
 * Fixed world-space simulation bounds that domain.min and domain.max are
 * anchored to, independent of viewport pan or zoom (orthoScale).
 */
export const WORLD_ANCHOR_MIN = -4.0;
export const WORLD_ANCHOR_MAX = 4.0;
export const DEFAULT_CALIBRATION_SPAN = WORLD_ANCHOR_MAX;

/**
 * Linearly maps a normalized simulation coordinate in [-orthoScale, +orthoScale]
 * into the real-world domain [domain.min, domain.max].
 */
export function simToReal(
  simVal: number,
  orthoScale: number,
  domain: AxisDomain
): number {
  const safeScale = Math.max(Math.abs(orthoScale), 1e-6);
  const t = (simVal + safeScale) / (2 * safeScale);
  return domain.min + t * (domain.max - domain.min);
}

/**
 * Maps a world-space simulation coordinate directly using the fixed
 * [WORLD_ANCHOR_MIN, WORLD_ANCHOR_MAX] = [-4.0, +4.0] reference box.
 */
export function worldToReal(simVal: number, domain: AxisDomain): number {
  return simToReal(simVal, DEFAULT_CALIBRATION_SPAN, domain);
}

/**
 * Scales a world-space displacement directly using the fixed [-4.0, +4.0] anchor.
 */
export function worldDeltaToReal(simDelta: number, domain: AxisDomain): number {
  return simDeltaToReal(simDelta, DEFAULT_CALIBRATION_SPAN, domain);
}

/**
 * Linearly scales a simulation-space vector displacement (ΔX or ΔY) into
 * real-world units for the given axis domain.
 */
export function simDeltaToReal(
  simDelta: number,
  orthoScale: number,
  domain: AxisDomain
): number {
  const safeScale = Math.max(Math.abs(orthoScale), 1e-6);
  return (simDelta / (2 * safeScale)) * (domain.max - domain.min);
}

/**
 * Inverse of simToReal: maps a real-world coordinate back to simulation space.
 */
export function realToSim(
  realVal: number,
  orthoScale: number,
  domain: AxisDomain
): number {
  const safeScale = Math.max(Math.abs(orthoScale), 1e-6);
  const span = domain.max - domain.min;
  if (Math.abs(span) < 1e-9) return 0;
  const t = (realVal - domain.min) / span;
  return (t * 2 - 1) * safeScale;
}

export interface ControlViewportMetrics {
  width: number;
  height: number;
  orthoScale: number;
  controlCenter: readonly [number, number];
}

/**
 * Converts a simulation-space (X, Y) coordinate into canvas screen pixel coordinates (px).
 */
export function simToScreen(
  simX: number,
  simY: number,
  viewport: ControlViewportMetrics
): [number, number] {
  const w = Math.max(viewport.width, 1);
  const h = Math.max(viewport.height, 1);
  const pxPerUnit = (h * 0.5) / Math.max(viewport.orthoScale, 1e-4);
  const [cx, cy] = viewport.controlCenter;
  return [
    w * 0.5 + (simX - cx) * pxPerUnit,
    h * 0.5 - (simY - cy) * pxPerUnit,
  ];
}

/**
 * Inverse of simToScreen: converts canvas screen pixel coordinates (px) back to simulation (X, Y).
 */
export function screenToSim(
  screenX: number,
  screenY: number,
  viewport: ControlViewportMetrics
): [number, number] {
  const w = Math.max(viewport.width, 1);
  const h = Math.max(viewport.height, 1);
  const pxPerUnit = (h * 0.5) / Math.max(viewport.orthoScale, 1e-4);
  const [cx, cy] = viewport.controlCenter;
  return [
    cx + (screenX - w * 0.5) / pxPerUnit,
    cy - (screenY - h * 0.5) / pxPerUnit,
  ];
}

/**
 * Creates a clean blank 1:1 Control Space domain configuration anchored to [-4, +4].
 */
export function createBlankAxisDomains(): ControlAxisDomains {
  return {
    x: {
      label: 'X Variable',
      unit: '',
      min: WORLD_ANCHOR_MIN,
      max: WORLD_ANCHOR_MAX,
      decimals: 2,
    },
    y: {
      label: 'Y Variable',
      unit: '',
      min: WORLD_ANCHOR_MIN,
      max: WORLD_ANCHOR_MAX,
      decimals: 2,
    },
  };
}

function clampDecimals(decimals: number): number {
  if (!Number.isFinite(decimals)) return 2;
  return Math.max(0, Math.min(6, Math.round(decimals)));
}

function normalizeZero(val: number, decimals: number): number {
  const eps = 0.5 * Math.pow(10, -decimals);
  return Math.abs(val) < eps ? 0 : val;
}

const CURRENCY_PREFIX_RE = /^([$€£¥])(.*)$/;
const TIGHT_SUFFIX_RE = /^(%|°|′|″|x|×)/;

function applyUnit(
  absFormatted: string,
  sign: string,
  rawUnit: string
): string {
  const unit = rawUnit.trim();
  if (!unit) {
    return `${sign}${absFormatted}`;
  }

  const currencyMatch = CURRENCY_PREFIX_RE.exec(unit);
  if (currencyMatch) {
    const [, symbol, rest] = currencyMatch;
    return `${sign}${symbol}${absFormatted}${rest}`;
  }

  if (TIGHT_SUFFIX_RE.test(unit)) {
    return `${sign}${absFormatted}${unit}`;
  }

  return `${sign}${absFormatted} ${unit}`;
}

/**
 * Formats a real-world axis value with its configured decimal precision and unit
 * (e.g., "4.35%", "$18.4B/mo", "200°C", "125 atm").
 */
export function formatAxisValue(realVal: number, domain: AxisDomain): string {
  if (!Number.isFinite(realVal)) return '—';
  const decimals = clampDecimals(domain.decimals);
  const clean = normalizeZero(realVal, decimals);
  const sign = clean < 0 ? '-' : '';
  const absFormatted = Math.abs(clean).toFixed(decimals);
  return applyUnit(absFormatted, sign, domain.unit);
}

/**
 * Formats a signed real-world displacement/drift delta with an explicit + / -
 * sign (e.g., "+0.42%", "+$1.8B/mo", "-12 atm").
 */
export function formatAxisDelta(realDelta: number, domain: AxisDomain): string {
  if (!Number.isFinite(realDelta)) return '—';
  const decimals = clampDecimals(domain.decimals);
  const clean = normalizeZero(realDelta, decimals);
  const sign = clean < 0 ? '-' : '+';
  const absFormatted = Math.abs(clean).toFixed(decimals);
  return applyUnit(absFormatted, sign, domain.unit);
}

/**
 * Infers a clean display precision from a user-entered [min, max] range when
 * editing axis calibration bounds.
 */
export function inferAxisDecimals(min: number, max: number): number {
  const span = Math.abs(max - min);
  if (!Number.isFinite(span) || span <= 0) return 2;
  if (span < 1) return 3;
  if (span < 15) return 2;
  if (span < 120) return 1;
  return 0;
}
