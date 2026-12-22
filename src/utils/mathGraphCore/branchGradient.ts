/**
 * Two-colour sRGB linear branch gradient helpers for Indexed Union (§1.5).
 *
 * Pure module — zero React, DOM, Canvas, or application-specific imports.
 */

/** Mirrors `EQUATION_COLOR_PALETTE` in catastropheEquations.ts. */
export const GRAPH_BRANCH_PALETTE: readonly string[] = [
  '#38bdf8', // sky cyan
  '#f59e0b', // warm amber
  '#10b981', // emerald
  '#f43f5e', // rose
  '#a855f7', // ultraviolet
  '#3b82f6', // cobalt
];

export const GRAPH_BRANCH_PALETTE_NAMES: readonly { hex: string; name: string }[] = [
  { hex: '#38bdf8', name: 'Sky Cyan' },
  { hex: '#f59e0b', name: 'Warm Amber' },
  { hex: '#10b981', name: 'Emerald' },
  { hex: '#f43f5e', name: 'Rose' },
  { hex: '#a855f7', name: 'Ultraviolet' },
  { hex: '#3b82f6', name: 'Cobalt' },
];

const HEX6_RE = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(value: string | undefined | null): value is string {
  return typeof value === 'string' && HEX6_RE.test(value.trim());
}

function parseHexBytes(hex: string): [number, number, number] {
  const clean = hex.trim();
  if (!HEX6_RE.test(clean)) return [56, 189, 248]; // fallback sky cyan
  return [
    parseInt(clean.slice(1, 3), 16),
    parseInt(clean.slice(3, 5), 16),
    parseInt(clean.slice(5, 7), 16),
  ];
}

function toHexByte(n: number): string {
  const clamped = Math.max(0, Math.min(255, Math.round(n)));
  return clamped.toString(16).padStart(2, '0');
}

/**
 * Default end colour when `endColor` is unset: two steps ahead in the 6-colour
 * equation palette `(paletteIndex(rowColor) + 2) mod 6`, or `#f43f5e` if the
 * row colour is not in the palette (§1.5).
 */
export function getDefaultUnionEndColor(rowColor: string): string {
  const normalized = rowColor.trim().toLowerCase();
  const idx = GRAPH_BRANCH_PALETTE.findIndex((c) => c.toLowerCase() === normalized);
  if (idx < 0) return '#f43f5e';
  return GRAPH_BRANCH_PALETTE[(idx + 2) % GRAPH_BRANCH_PALETTE.length];
}

/**
 * Resolves the effective end colour: valid stored `endColor`, otherwise computed default.
 * Invalid stored strings are ignored silently (§1.6).
 */
export function resolveUnionEndColor(
  rowColor: string,
  endColor?: string | null
): string {
  if (isValidHexColor(endColor)) {
    return endColor.trim().toLowerCase();
  }
  return getDefaultUnionEndColor(rowColor);
}

/**
 * Per-channel linear interpolation in sRGB bytes between two `#rrggbb` colours (§1.5).
 */
export function lerpHexSrgb(startHex: string, endHex: string, t: number): string {
  const clampedT = !Number.isFinite(t) ? 0 : Math.max(0, Math.min(1, t));
  if (clampedT <= 0 && isValidHexColor(startHex)) return startHex.trim().toLowerCase();
  if (clampedT >= 1 && isValidHexColor(endHex)) return endHex.trim().toLowerCase();

  const [sr, sg, sb] = parseHexBytes(startHex);
  const [er, eg, eb] = parseHexBytes(endHex);

  const r = sr + (er - sr) * clampedT;
  const g = sg + (eg - sg) * clampedT;
  const b = sb + (eb - sb) * clampedT;

  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

/**
 * Resolves the colour for branch position `colorT ∈ [0, 1]` given the row's start
 * colour and optional union `endColor`.
 */
export function resolveBranchColor(
  rowColor: string,
  endColor: string | undefined,
  colorT: number
): string {
  const end = resolveUnionEndColor(rowColor, endColor);
  return lerpHexSrgb(rowColor, end, colorT);
}
