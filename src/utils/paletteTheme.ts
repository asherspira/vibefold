import palettesJson from '../data/palettes.json' with { type: 'json' };

export interface PaletteDefinition {
  id: string;
  name: string;
  isDark: boolean;
  hues: readonly string[];
  backgroundHues: readonly string[];
}

export interface PaletteCollection {
  targetApplication: string;
  paletteSet: string;
  description: string;
  ordering: string;
  palettes: readonly PaletteDefinition[];
}

export const PALETTE_COLLECTION: PaletteCollection = palettesJson as PaletteCollection;
export const PALETTES: readonly PaletteDefinition[] = PALETTE_COLLECTION.palettes;

export const DEFAULT_PALETTE_ID = 'matrix';
export const PALETTE_STORAGE_KEY = 'wormhole-active-palette-id';

export type Rgb01 = readonly [number, number, number];
export type Rgb255 = readonly [number, number, number];

export interface WormholeThemeColors {
  /** Background void/paper color behind procedural lat/long grids. */
  skyBgHex: string;
  skyBgRgb: Rgb01;
  /** Default (verticalColor, horizontalColor) grid pairs for Universe 0, 1, 2, ... */
  universeGridPairs: readonly { verticalColor: string; horizontalColor: string; name: string }[];
  /** Quick-select grid color presets derived from the active palette's 9 slots. */
  gridPresets: readonly { v: string; h: string; name: string }[];
  /** Diagnostic mode phase-region fills (6 distinct regions) + bounce cap + caustic curves. */
  diagnosticRegions: readonly Rgb01[];
  diagnosticBounceCap: Rgb01;
  diagnosticFoldGlow: Rgb01;
  diagnosticFoldCore: Rgb01;
  /** 3D wireframe placement overlay colors (hex numbers for THREE.Color). */
  overlay3d: {
    normal: number;
    selected: number;
    partner: number;
    overlap: number;
    axisNormal: number;
    axisSelected: number;
    axisOverlap: number;
    cameraPath: number;
    keyframeStart: number;
    keyframeMid: number;
    keyframeEnd: number;
  };
}

export interface CatastropheThemeColors {
  flatSheet: Rgb01;
  foldedSheet: Rgb01;
  bounceCap: Rgb01;
  regimes: readonly Rgb01[];
  gridX: Rgb01;
  gridY: Rgb01;
  gridAxis: Rgb01;
  arrowFlat: Rgb01;
  arrowFlatHi: Rgb01;
  arrowOther: Rgb01;
  arrowOtherHi: Rgb01;
  arrowTurned: Rgb01;
  arrowTurnedHi: Rgb01;
  foldGlow: Rgb01;
  foldCore: Rgb01;
  doorRim: Rgb01;
  doorCore: Rgb01;
  topoSeam: Rgb01;
  metricBase: Rgb01;
  metricSpoke: Rgb01;
  metricRing: Rgb01;
  metricPin: Rgb01;
  isoBgBottom: Rgb01;
  isoBgTop: Rgb01;
  isoGlassBase: Rgb01;
  /** 7 rim colors (bottom -> top) matching ISO_LAYERS. */
  isoRimRgb: readonly Rgb01[];
  isoRimHex: readonly string[];
  /** Legend swatches (matches CatastropheSheetLegend). */
  legend: {
    baseFlat: string;
    baseFolded: string;
    forceField: string;
    doorRim: string;
    crease: string;
    otherRoom: string;
  };
  /** 2D Canvas overlay palette for Catastrophe Lab + Telemetry Hexagon. */
  overlay2d: {
    calcExclusionWash: string;
    calcOrigin: string;
    calcBorder: string;
    calcBracket: string;
    calcTick: string;
    calcTickMid: string;
    calcLabelBg: string;
    calcLabelText: string;
    calcLabelTextMid: string;
    calcTopLabelLeft: string;
    calcTopLabelRight: string;
    forceRgb: Rgb255;
    forceHeadRgb: Rgb255;
    paintedInRgb: Rgb255;
    paintedInHeadRgb: Rgb255;
    paintedOutRgb: Rgb255;
    paintedOutHeadRgb: Rgb255;
    brushRgb: Rgb255;
    brushInnerRgb: Rgb255;
    brushCore: string;
    brushTagBg: string;
    brushTagText: string;
    slingshotRgb: Rgb255;
    slingshotCore: string;
    slingshotText: string;
    probeStroke: string;
    genAttractorRgb: Rgb255;
    genCuspRgb: Rgb255;
    genRepellerRgb: Rgb255;
    genNodeFill: string;
    genTagBg: string;
    genTagBgActive: string;
    genTagText: string;
    genTagTextActive: string;
    regimeParticles: readonly { core: string; glow: string; trailRgb: Rgb255 }[];
    hexExplorer: string;
    hexExplorerActive: string;
    hexExplorerGlow: string;
    hexCatastrophe: string;
    hexCatastropheActive: string;
    hexCatastropheGlow: string;
    hexMetric: string;
    hexMetricActive: string;
    hexMetricGlow: string;
    hexHalo: string;
    hexCenterFill: string;
  };
}

export interface MultiverseSvgThemeColors {
  gridDot: string;
  edgeDefault: string;
  edgeSelected: string;
  edgeOverlap: string;
  badgeFill: string;
  badgeFillSelected: string;
}

export interface ResolvedPaletteTheme {
  id: string;
  name: string;
  isDark: boolean;
  definition: PaletteDefinition;
  /** CSS custom properties applied to `:root` to skin Tailwind v4 utilities + panels. */
  cssVars: Record<string, string>;
  /** Swatch preview colors (up to 9 foreground hues) for UI display. */
  swatches: readonly string[];
  wormhole: WormholeThemeColors;
  catastrophe: CatastropheThemeColors;
  multiverseSvg: MultiverseSvgThemeColors;
}

// ============================================================================
// Perceptual Color Math Helpers (zero external deps, Node & Browser safe)
// ============================================================================

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function hexToRgb255(hex: string): Rgb255 {
  const clean = hex.trim().replace('#', '');
  const full = clean.length === 3 ? clean.replace(/./g, (c) => c + c) : clean;
  const n = Number.parseInt(full, 16);
  if (!Number.isFinite(n) || full.length !== 6) return [128, 128, 128];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function hexToRgb01(hex: string): Rgb01 {
  const [r, g, b] = hexToRgb255(hex);
  return [r / 255, g / 255, b / 255];
}

export function hexToInt(hex: string): number {
  const [r, g, b] = hexToRgb255(hex);
  return (r << 16) | (g << 8) | b;
}

export function rgb255ToHex(rgb: Rgb255): string {
  const r = Math.round(Math.max(0, Math.min(255, rgb[0])));
  const g = Math.round(Math.max(0, Math.min(255, rgb[1])));
  const b = Math.round(Math.max(0, Math.min(255, rgb[2])));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

export function rgb01ToHex(rgb: Rgb01): string {
  return rgb255ToHex([rgb[0] * 255, rgb[1] * 255, rgb[2] * 255]);
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** WCAG 2.1 relative luminance in [0, 1]. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb01(hex);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

/** WCAG 2.1 contrast ratio in [1, 21]. */
export function contrastRatio(hexA: string, hexB: string): number {
  const lA = relativeLuminance(hexA);
  const lB = relativeLuminance(hexB);
  const hi = Math.max(lA, lB);
  const lo = Math.min(lA, lB);
  return (hi + 0.05) / (lo + 0.05);
}

export function rgbToHsl(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb01(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) * 0.5;
  if (d < 1e-6) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h * 360, s, l];
}

export function hslToHex(hDeg: number, s: number, l: number): string {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  const sat = clamp01(s);
  const lig = clamp01(l);
  if (sat < 1e-6) {
    const v = Math.round(lig * 255);
    return rgb255ToHex([v, v, v]);
  }
  const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
  const p = 2 * lig - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return rgb01ToHex([hue2rgb(h + 1 / 3), hue2rgb(h), hue2rgb(h - 1 / 3)]);
}

export function mixHex(hexA: string, hexB: string, t: number): string {
  const k = clamp01(t);
  const a = hexToRgb255(hexA);
  const b = hexToRgb255(hexB);
  return rgb255ToHex([
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ]);
}

function rgbaStr(rgb: Rgb255, alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;
}

function hueDistanceDeg(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/**
 * Adjusts lightness of `hex` (preserving hue and chroma) until its WCAG contrast
 * against `bgHex` reaches at least `minRatio`.
 */
export function ensureContrast(
  hex: string,
  bgHex: string,
  minRatio: number,
  preferLighter: boolean
): string {
  if (contrastRatio(hex, bgHex) >= minRatio) return hex;
  const [h, s, l0] = rgbToHsl(hex);
  const dir = preferLighter ? 1 : -1;
  let lo = 0;
  let hi = 1;
  let best = hex;
  // Binary search lightness step toward white (1) or black (0)
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) * 0.5;
    const nextL = clamp01(dir > 0 ? l0 + (1 - l0) * mid : l0 * (1 - mid));
    // Gently moderate extreme saturation at very high/low lightness so ink stays clean
    const nextS = s * (1 - mid * 0.18);
    const candidate = hslToHex(h, nextS, nextL);
    if (contrastRatio(candidate, bgHex) >= minRatio) {
      best = candidate;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  if (contrastRatio(best, bgHex) >= minRatio) return best;
  // Fallback toward crisp white or deep ink while retaining slight hue tint
  return preferLighter ? mixHex(hex, '#f8fafc', 0.92) : mixHex(hex, '#090d16', 0.92);
}

/**
 * Generates a full Tailwind v4 shade ramp (50..950) from a palette seed color.
 *
 * Shade polarity across the app:
 *   - 950 / 900: subtle tinted button/card fill (very dark on dark theme, soft pastel on light theme)
 *   - 800 / 700: hover fill / stronger surface
 *   - 600 / 500 / 400: vivid borders, icons, slider accents, active highlights
 *   - 300 / 200 / 100 / 50: legible accent text on tinted/neutral panels
 */
function buildAccentScale(
  seedHex: string,
  panelBg: string,
  isDark: boolean
): Record<string, string> {
  const [h, sRaw, lRaw] = rgbToHsl(seedHex);
  const s = Math.max(0.28, Math.min(0.92, sRaw < 0.12 ? 0.36 : sRaw));
  const vivid = isDark
    ? ensureContrast(hslToHex(h, Math.min(0.95, s * 1.05), clamp01(Math.max(0.54, Math.min(0.72, lRaw)))), panelBg, 4.2, true)
    : ensureContrast(hslToHex(h, Math.min(0.9, Math.max(0.42, s)), clamp01(Math.min(0.42, Math.max(0.26, lRaw)))), panelBg, 4.5, false);

  if (isDark) {
    const c950 = hslToHex(h, Math.min(0.65, s * 0.72), 0.10);
    const c900 = hslToHex(h, Math.min(0.68, s * 0.78), 0.16);
    const c800 = hslToHex(h, Math.min(0.72, s * 0.82), 0.24);
    const c700 = hslToHex(h, Math.min(0.78, s * 0.88), 0.34);
    const c600 = hslToHex(h, Math.min(0.84, s * 0.94), 0.44);
    const c500 = vivid;
    const c400 = ensureContrast(hslToHex(h, Math.min(0.92, s * 1.02), 0.64), panelBg, 5.2, true);
    const c300 = ensureContrast(hslToHex(h, Math.min(0.88, s * 0.95), 0.74), panelBg, 7.0, true);
    const c200 = ensureContrast(hslToHex(h, Math.min(0.80, s * 0.85), 0.83), panelBg, 9.0, true);
    const c100 = ensureContrast(hslToHex(h, Math.min(0.72, s * 0.75), 0.90), panelBg, 11.0, true);
    const c50 = ensureContrast(hslToHex(h, Math.min(0.60, s * 0.65), 0.95), panelBg, 13.0, true);
    return {
      '50': c50,
      '100': c100,
      '200': c200,
      '300': c300,
      '400': c400,
      '500': c500,
      '600': c600,
      '700': c700,
      '800': c800,
      '900': c900,
      '950': c950,
    };
  }

  // Light theme: flip shade polarity so `bg-*-950/60` is a soft light tint,
  // `border-*-500` / `accent-*-400` is a rich saturated accent,
  // and `text-*-100..300` is deep crisp ink on light paper!
  const c950 = hslToHex(h, Math.min(0.62, s * 0.68), 0.90);
  const c900 = hslToHex(h, Math.min(0.66, s * 0.74), 0.84);
  const c800 = hslToHex(h, Math.min(0.70, s * 0.80), 0.75);
  const c700 = hslToHex(h, Math.min(0.76, s * 0.85), 0.60);
  const c600 = hslToHex(h, Math.min(0.82, s * 0.92), 0.46);
  const c500 = vivid;
  const c400 = ensureContrast(hslToHex(h, Math.min(0.88, s * 0.95), 0.36), panelBg, 4.6, false);
  const c300 = ensureContrast(hslToHex(h, Math.min(0.85, s * 0.92), 0.29), panelBg, 6.2, false);
  const c200 = ensureContrast(hslToHex(h, Math.min(0.82, s * 0.88), 0.22), panelBg, 8.2, false);
  const c100 = ensureContrast(hslToHex(h, Math.min(0.76, s * 0.82), 0.16), panelBg, 10.2, false);
  const c50 = ensureContrast(hslToHex(h, Math.min(0.68, s * 0.74), 0.11), panelBg, 12.2, false);
  return {
    '50': c50,
    '100': c100,
    '200': c200,
    '300': c300,
    '400': c400,
    '500': c500,
    '600': c600,
    '700': c700,
    '800': c800,
    '900': c900,
    '950': c950,
  };
}

/**
 * Picks the best candidate color from the palette near `targetHueDeg` while
 * avoiding already-chosen slots so semantic channels remain visually distinct.
 */
function pickPaletteRoleColor(
  candidates: readonly { hex: string; h: number; s: number; l: number; lum: number; slot: number; isBg: boolean }[],
  targetHueDeg: number,
  usedSlots: Set<number>,
  isDark: boolean,
  fallbackSlot: number
): { hex: string; slot: number } {
  let best = candidates[fallbackSlot % candidates.length];
  let bestScore = -1e9;

  for (const c of candidates) {
    // Prefer foreground hues with real chroma, but allow chromatic backgroundHues
    // (critical for palettes like Sky where several fg slots are pale cream/white).
    const hueMatch = 1 - hueDistanceDeg(c.h, targetHueDeg) / 180;
    const chromaBonus = c.s * 1.15;
    // Prefer colors that aren't washed out into pure black/white
    const midLightBonus = 1 - Math.abs(c.l - (isDark ? 0.56 : 0.44)) * 1.4;
    const fgBonus = c.isBg ? -0.18 : 0.25;
    const reusePenalty = usedSlots.has(c.slot) ? -0.65 : 0;
    const score = hueMatch * 1.35 + chromaBonus + midLightBonus * 0.65 + fgBonus + reusePenalty;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }

  usedSlots.add(best.slot);
  return { hex: best.hex, slot: best.slot };
}

function buildResolvedPaletteTheme(def: PaletteDefinition): ResolvedPaletteTheme {
  const { isDark, hues, backgroundHues } = def;

  // Inspect all 18 colors (9 foreground + 9 background counterparts) by actual luminance & HSL,
  // because backgroundHues are not always darker than hues.
  const allColors = [
    ...hues.map((hex, slot) => {
      const [h, s, l] = rgbToHsl(hex);
      return { hex, h, s, l, lum: relativeLuminance(hex), slot, isBg: false };
    }),
    ...backgroundHues.map((hex, slot) => {
      const [h, s, l] = rgbToHsl(hex);
      return { hex, h, s, l, lum: relativeLuminance(hex), slot, isBg: true };
    }),
  ];

  // Determine the palette's atmospheric neutral tint hue:
  // For dark themes, derive from the darkest moderately chromatic counterpart;
  // for light themes, derive from the softest lightest color.
  const sortedByLum = [...allColors].sort((a, b) => a.lum - b.lum);
  const darkest = sortedByLum[0];
  const lightest = sortedByLum[sortedByLum.length - 1];
  const tintSeed = isDark ? darkest : lightest;
  const [neutralH, neutralSRaw] = rgbToHsl(tintSeed.hex);
  // Keep neutral surface tint refined (<= 22% HSL saturation in dark, <= 18% in light)
  const neutralS = isDark
    ? Math.min(0.24, Math.max(0.08, neutralSRaw * 0.42))
    : Math.min(0.18, Math.max(0.05, neutralSRaw * 0.32));

  // Core UI surfaces
  const canvasHex = isDark
    ? hslToHex(neutralH, neutralS, 0.035)
    : hslToHex(neutralH, neutralS, 0.955);
  const panelHex = isDark
    ? hslToHex(neutralH, neutralS * 1.05, 0.058)
    : hslToHex(neutralH, neutralS * 0.9, 0.975);
  const panelAltHex = isDark
    ? hslToHex(neutralH, neutralS * 1.05, 0.078)
    : hslToHex(neutralH, neutralS * 0.95, 0.945);
  const surfaceHex = isDark
    ? hslToHex(neutralH, neutralS * 1.1, 0.105)
    : hslToHex(neutralH, neutralS * 0.95, 0.91);

  // Neutral slate scale for Tailwind v4 utilities (bg-slate-*, text-slate-*, border-slate-*)
  const slateScale: Record<string, string> = isDark
    ? {
        '50': hslToHex(neutralH, neutralS * 0.5, 0.97),
        '100': hslToHex(neutralH, neutralS * 0.55, 0.93),
        '200': hslToHex(neutralH, neutralS * 0.6, 0.85),
        '300': hslToHex(neutralH, neutralS * 0.65, 0.74),
        '400': hslToHex(neutralH, neutralS * 0.7, 0.59),
        '500': hslToHex(neutralH, neutralS * 0.72, 0.46),
        '600': hslToHex(neutralH, neutralS * 0.78, 0.34),
        '700': hslToHex(neutralH, neutralS * 0.85, 0.24),
        '800': hslToHex(neutralH, neutralS * 0.92, 0.155),
        '900': hslToHex(neutralH, neutralS * 1.0, 0.095),
        '950': hslToHex(neutralH, neutralS * 1.05, 0.055),
      }
    : {
        // Light mode: polarity flipped cleanly so existing slate-950/900/800 surfaces
        // become airy tinted paper & hairlines, and slate-100..400 text becomes deep crisp ink!
        '50': hslToHex(neutralH, neutralS * 0.6, 0.06),
        '100': hslToHex(neutralH, neutralS * 0.65, 0.11),
        '200': hslToHex(neutralH, neutralS * 0.68, 0.19),
        '300': hslToHex(neutralH, neutralS * 0.7, 0.28),
        '400': hslToHex(neutralH, neutralS * 0.72, 0.39),
        '500': hslToHex(neutralH, neutralS * 0.7, 0.48),
        '600': hslToHex(neutralH, neutralS * 0.68, 0.62),
        '700': hslToHex(neutralH, neutralS * 0.72, 0.74),
        '800': hslToHex(neutralH, neutralS * 0.78, 0.835),
        '900': hslToHex(neutralH, neutralS * 0.82, 0.905),
        '950': hslToHex(neutralH, neutralS * 0.88, 0.95),
      };

  // Pick 7 distinct chromatic roles from the palette's 9 slots
  const usedSlots = new Set<number>();
  const cyanPick = pickPaletteRoleColor(allColors, 195, usedSlots, isDark, 5);
  const fuchsiaPick = pickPaletteRoleColor(allColors, 305, usedSlots, isDark, 7);
  const amberPick = pickPaletteRoleColor(allColors, 42, usedSlots, isDark, 1);
  const emeraldPick = pickPaletteRoleColor(allColors, 148, usedSlots, isDark, 4);
  const rosePick = pickPaletteRoleColor(allColors, 350, usedSlots, isDark, 8);
  const pinkPick = pickPaletteRoleColor(allColors, 328, usedSlots, isDark, 6);
  const indigoPick = pickPaletteRoleColor(allColors, 238, usedSlots, isDark, 2);
  const skyPick = pickPaletteRoleColor(allColors, 208, new Set([fuchsiaPick.slot, rosePick.slot]), isDark, 3);
  const purplePick = pickPaletteRoleColor(allColors, 275, new Set([cyanPick.slot, amberPick.slot]), isDark, 6);

  const cyanScale = buildAccentScale(cyanPick.hex, panelHex, isDark);
  const fuchsiaScale = buildAccentScale(fuchsiaPick.hex, panelHex, isDark);
  const amberScale = buildAccentScale(amberPick.hex, panelHex, isDark);
  const emeraldScale = buildAccentScale(emeraldPick.hex, panelHex, isDark);
  const roseScale = buildAccentScale(rosePick.hex, panelHex, isDark);
  const pinkScale = buildAccentScale(pinkPick.hex, panelHex, isDark);
  const indigoScale = buildAccentScale(indigoPick.hex, panelHex, isDark);
  const skyScale = buildAccentScale(skyPick.hex, panelHex, isDark);
  const purpleScale = buildAccentScale(purplePick.hex, panelHex, isDark);
  const redScale = buildAccentScale(rosePick.hex, panelHex, isDark);

  const cssVars: Record<string, string> = {
    '--theme-canvas': canvasHex,
    '--theme-panel': panelHex,
    '--theme-panel-alt': panelAltHex,
    '--theme-surface': surfaceHex,
    '--theme-text-strong': isDark ? '#f8fafc' : slateScale['100'],
    '--theme-swatch-border': isDark ? 'rgba(255, 255, 255, 0.26)' : 'rgba(15, 23, 42, 0.28)',
    '--theme-accent-explorer': fuchsiaScale['400'],
    '--theme-accent-catastrophe': cyanScale['400'],
    '--theme-accent-metric': emeraldScale['400'],
  };

  const assignScale = (prefix: string, scale: Record<string, string>) => {
    for (const [step, value] of Object.entries(scale)) {
      cssVars[`--color-${prefix}-${step}`] = value;
    }
  };

  assignScale('slate', slateScale);
  assignScale('cyan', cyanScale);
  assignScale('fuchsia', fuchsiaScale);
  assignScale('amber', amberScale);
  assignScale('emerald', emeraldScale);
  assignScale('rose', roseScale);
  assignScale('pink', pinkScale);
  assignScale('indigo', indigoScale);
  assignScale('sky', skyScale);
  assignScale('purple', purpleScale);
  assignScale('red', redScale);

  // ============================================================================
  // Wormhole Explorer Colors (procedural sky grids, void/paper bg, diagnostic, 3D wireframes)
  // ============================================================================
  const skyBgHex = isDark
    ? hslToHex(neutralH, neutralS * 0.9, 0.028)
    : hslToHex(neutralH, neutralS * 0.85, 0.945);
  const skyBgRgb = hexToRgb01(skyBgHex);

  // Pick contrasting (vertical, horizontal) grid pairs from the 9 palette slots.
  // Each universe gets a distinct hue pair with verified contrast against skyBgHex.
  const ensureSkyLine = (hex: string, minRatio: number) =>
    ensureContrast(hex, skyBgHex, minRatio, isDark);

  // Build 6 well-separated universe grid pairs from the 9 slots
  const universePairIndices: readonly [number, number][] = [
    [0, 5],
    [7, 2],
    [3, 8],
    [1, 6],
    [4, 0],
    [8, 4],
  ];
  const universeGridPairs = universePairIndices.map(([iA, iB], idx) => {
    const rawA = isDark ? hues[iA] : backgroundHues[iA];
    const rawB = isDark ? hues[iB] : hues[iB];
    const verticalColor = ensureSkyLine(rawA, 4.2);
    const horizontalColor = ensureSkyLine(rawB, 3.6);
    return {
      verticalColor,
      horizontalColor,
      name: `${def.name} ${idx + 1}`,
    };
  });

  // Build 6 quick-pick grid presets directly from the palette's 9 paired slots
  const presetSlots = [0, 2, 4, 5, 7, 8];
  const gridPresets = presetSlots.map((slot, idx) => {
    const fg = ensureSkyLine(hues[slot], 3.8);
    const bg = ensureSkyLine(backgroundHues[slot], 3.0);
    return {
      v: fg,
      h: bg,
      name: `${def.name} Slot ${slot + 1}` + (idx === 0 ? ' (Primary)' : ''),
    };
  });

  // Diagnostic mode phase regions (6 muted/distinct fills derived from palette slots)
  const regimeSlotIndices = [0, 2, 4, 5, 7, 8];
  const diagnosticRegions: Rgb01[] = regimeSlotIndices.map((slot) => {
    const raw = backgroundHues[slot];
    const [h, s] = rgbToHsl(raw);
    const colHex = isDark
      ? hslToHex(h, clamp01(Math.max(0.28, s * 0.72)), 0.24)
      : hslToHex(h, clamp01(Math.max(0.25, s * 0.62)), 0.80);
    return hexToRgb01(colHex);
  });
  const diagnosticBounceCap = hexToRgb01(isDark ? hslToHex(neutralH, neutralS, 0.05) : hslToHex(neutralH, neutralS, 0.82));
  const diagnosticFoldGlow = hexToRgb01(ensureContrast(amberScale['400'], skyBgHex, 4.0, isDark));
  const diagnosticFoldCore = hexToRgb01(isDark ? '#fffdf0' : '#0f172a');

  const overlay3d = {
    normal: hexToInt(cyanScale['400']),
    selected: hexToInt(fuchsiaScale['400']),
    partner: hexToInt(purpleScale['400']),
    overlap: hexToInt(roseScale['400']),
    axisNormal: hexToInt(slateScale['400']),
    axisSelected: hexToInt(amberScale['300']),
    axisOverlap: hexToInt(roseScale['300']),
    cameraPath: hexToInt(amberScale['400']),
    keyframeStart: hexToInt(emeraldScale['400']),
    keyframeMid: hexToInt(amberScale['400']),
    keyframeEnd: hexToInt(pinkScale['400']),
  };

  // ============================================================================
  // Catastrophe Lab Colors (shader, isometric glass stack, 2D canvas, legend)
  // ============================================================================
  const flatSheetHex = isDark
    ? hslToHex(neutralH, Math.min(0.32, neutralS * 1.15), 0.055)
    : hslToHex(neutralH, Math.min(0.22, neutralS * 0.95), 0.945);

  // Folded (det J < 0) sheet: distinct chromatic tint from the purple/fuchsia slot
  const [foldH, foldS] = rgbToHsl(fuchsiaPick.hex);
  const foldedSheetHex = isDark
    ? hslToHex(foldH, clamp01(Math.max(0.45, foldS * 0.85)), 0.19)
    : hslToHex(foldH, clamp01(Math.max(0.38, foldS * 0.75)), 0.82);

  const bounceCapHex = isDark
    ? hslToHex(neutralH, neutralS, 0.025)
    : hslToHex(neutralH, neutralS, 0.78);

  // 6 distinct multi-sheeted phase regime fills
  const regimeHexes = regimeSlotIndices.map((slot) => {
    const src = isDark ? backgroundHues[slot] : hues[slot];
    const [h, s] = rgbToHsl(src);
    return isDark
      ? hslToHex(h, clamp01(Math.max(0.36, s * 0.8)), 0.16)
      : hslToHex(h, clamp01(Math.max(0.28, s * 0.65)), 0.83);
  });

  const ensureSheetStroke = (hex: string, minRatio: number) =>
    ensureContrast(hex, flatSheetHex, minRatio, isDark);

  const gridXHex = ensureSheetStroke(cyanPick.hex, isDark ? 2.6 : 2.3);
  const gridYHex = ensureSheetStroke(indigoPick.hex, isDark ? 2.4 : 2.1);
  const gridAxisHex = ensureSheetStroke(cyanScale['300'], isDark ? 4.8 : 4.2);

  const arrowFlatHex = ensureSheetStroke(cyanPick.hex, 4.6);
  const arrowFlatHiHex = isDark ? mixHex(arrowFlatHex, '#ffffff', 0.6) : mixHex(arrowFlatHex, '#020617', 0.45);
  const arrowOtherHex = ensureSheetStroke(skyPick.hex, 4.4);
  const arrowOtherHiHex = isDark ? mixHex(arrowOtherHex, '#ffffff', 0.58) : mixHex(arrowOtherHex, '#020617', 0.45);
  const arrowTurnedHex = ensureSheetStroke(fuchsiaPick.hex, 4.6);
  const arrowTurnedHiHex = isDark ? mixHex(arrowTurnedHex, '#ffffff', 0.55) : mixHex(arrowTurnedHex, '#020617', 0.45);

  const foldGlowHex = ensureSheetStroke(amberPick.hex, 4.8);
  const foldCoreHex = isDark ? mixHex(foldGlowHex, '#fffbeb', 0.82) : mixHex(foldGlowHex, '#1c1917', 0.72);
  const doorRimHex = ensureSheetStroke(rosePick.hex, 4.8);
  const doorCoreHex = isDark ? mixHex(doorRimHex, '#fff1f2', 0.78) : mixHex(doorRimHex, '#1f0710', 0.72);
  const topoSeamHex = ensureSheetStroke(cyanScale['300'], 5.2);

  const metricBaseHex = flatSheetHex;
  const metricSpokeHex = ensureSheetStroke(skyPick.hex, 4.0);
  const metricRingHex = ensureSheetStroke(emeraldPick.hex, 4.6);
  const metricPinHex = ensureSheetStroke(amberPick.hex, 5.2);

  const forceStrokeHex = ensureSheetStroke(emeraldPick.hex, 4.4);
  const forceHeadHex = isDark ? mixHex(forceStrokeHex, '#ecfdf5', 0.45) : mixHex(forceStrokeHex, '#052e16', 0.35);
  const paintedInHex = ensureSheetStroke(pinkPick.hex, 4.4);
  const paintedInHeadHex = isDark ? mixHex(paintedInHex, '#fdf2f8', 0.35) : mixHex(paintedInHex, '#3b0724', 0.3);
  const paintedOutHex = ensureSheetStroke(rosePick.hex, 3.6);
  const paintedOutHeadHex = isDark ? mixHex(paintedOutHex, '#fff1f2', 0.3) : mixHex(paintedOutHex, '#4c0519', 0.3);

  const otherRoomSwatchHex = ensureSheetStroke(regimeHexes[1], 2.2);

  // 7 Isometric glass-plate rim colors matching ISO_LAYERS order:
  // [flat, fold, room, door, crease, vecFlat, vecTurn]
  const isoRimHex: readonly string[] = [
    arrowFlatHex,
    ensureSheetStroke(purplePick.hex, 3.8),
    otherRoomSwatchHex,
    doorRimHex,
    foldGlowHex,
    ensureSheetStroke(skyPick.hex, 4.2),
    arrowTurnedHex,
  ];

  const isoBgBottom = hexToRgb01(
    isDark
      ? hslToHex(neutralH, neutralS, 0.025)
      : hslToHex(neutralH, neutralS, 0.90)
  );
  const isoBgTop = hexToRgb01(
    isDark
      ? hslToHex(neutralH, neutralS * 1.1, 0.055)
      : hslToHex(neutralH, neutralS * 0.85, 0.965)
  );
  const isoGlassBase = hexToRgb01(
    isDark
      ? hslToHex(neutralH, neutralS, 0.05)
      : hslToHex(neutralH, neutralS, 0.92)
  );

  // 6 Particle regime trail & core colors
  const particleSeeds = [
    cyanPick.hex,
    skyPick.hex,
    amberPick.hex,
    emeraldPick.hex,
    rosePick.hex,
    fuchsiaPick.hex,
  ];
  const regimeParticles = particleSeeds.map((seed) => {
    const vividHex = ensureSheetStroke(seed, 4.6);
    const core = isDark ? mixHex(vividHex, '#ffffff', 0.78) : mixHex(vividHex, '#020617', 0.55);
    return {
      core,
      glow: vividHex,
      trailRgb: hexToRgb255(vividHex),
    };
  });

  const calcAccentRgb = hexToRgb255(doorRimHex);
  const calcMidRgb = hexToRgb255(arrowFlatHex);
  const panelRgb = hexToRgb255(panelHex);
  const textRgb = hexToRgb255(slateScale['100']);
  const mutedRgb = hexToRgb255(slateScale['400']);

  const hexExplorer = ensureSheetStroke(fuchsiaPick.hex, 4.6);
  const hexCatastrophe = ensureSheetStroke(cyanPick.hex, 4.6);
  const hexMetric = ensureSheetStroke(emeraldPick.hex, 4.6);

  return {
    id: def.id,
    name: def.name,
    isDark,
    definition: def,
    cssVars,
    swatches: def.hues,
    wormhole: {
      skyBgHex,
      skyBgRgb,
      universeGridPairs,
      gridPresets,
      diagnosticRegions,
      diagnosticBounceCap,
      diagnosticFoldGlow,
      diagnosticFoldCore,
      overlay3d,
    },
    catastrophe: {
      flatSheet: hexToRgb01(flatSheetHex),
      foldedSheet: hexToRgb01(foldedSheetHex),
      bounceCap: hexToRgb01(bounceCapHex),
      regimes: regimeHexes.map(hexToRgb01),
      gridX: hexToRgb01(gridXHex),
      gridY: hexToRgb01(gridYHex),
      gridAxis: hexToRgb01(gridAxisHex),
      arrowFlat: hexToRgb01(arrowFlatHex),
      arrowFlatHi: hexToRgb01(arrowFlatHiHex),
      arrowOther: hexToRgb01(arrowOtherHex),
      arrowOtherHi: hexToRgb01(arrowOtherHiHex),
      arrowTurned: hexToRgb01(arrowTurnedHex),
      arrowTurnedHi: hexToRgb01(arrowTurnedHiHex),
      foldGlow: hexToRgb01(foldGlowHex),
      foldCore: hexToRgb01(foldCoreHex),
      doorRim: hexToRgb01(doorRimHex),
      doorCore: hexToRgb01(doorCoreHex),
      topoSeam: hexToRgb01(topoSeamHex),
      metricBase: hexToRgb01(metricBaseHex),
      metricSpoke: hexToRgb01(metricSpokeHex),
      metricRing: hexToRgb01(metricRingHex),
      metricPin: hexToRgb01(metricPinHex),
      isoBgBottom,
      isoBgTop,
      isoGlassBase,
      isoRimRgb: isoRimHex.map(hexToRgb01),
      isoRimHex,
      legend: {
        baseFlat: arrowFlatHex,
        baseFolded: arrowTurnedHex,
        forceField: forceStrokeHex,
        doorRim: doorRimHex,
        crease: foldGlowHex,
        otherRoom: otherRoomSwatchHex,
      },
      overlay2d: {
        calcExclusionWash: rgbaStr(calcAccentRgb, isDark ? 0.055 : 0.075),
        calcOrigin: rgbaStr(mutedRgb, isDark ? 0.18 : 0.28),
        calcBorder: rgbaStr(calcAccentRgb, isDark ? 0.56 : 0.65),
        calcBracket: rgbaStr(calcAccentRgb, isDark ? 0.80 : 0.88),
        calcTick: rgbaStr(calcAccentRgb, isDark ? 0.54 : 0.65),
        calcTickMid: rgbaStr(calcMidRgb, isDark ? 0.78 : 0.85),
        calcLabelBg: rgbaStr(panelRgb, 0.84),
        calcLabelText: rgbaStr(textRgb, 0.88),
        calcLabelTextMid: arrowFlatHex,
        calcTopLabelLeft: rgbaStr(mutedRgb, 0.78),
        calcTopLabelRight: rgbaStr(calcAccentRgb, 0.82),
        forceRgb: hexToRgb255(forceStrokeHex),
        forceHeadRgb: hexToRgb255(forceHeadHex),
        paintedInRgb: hexToRgb255(paintedInHex),
        paintedInHeadRgb: hexToRgb255(paintedInHeadHex),
        paintedOutRgb: hexToRgb255(paintedOutHex),
        paintedOutHeadRgb: hexToRgb255(paintedOutHeadHex),
        brushRgb: hexToRgb255(paintedInHex),
        brushInnerRgb: hexToRgb255(paintedInHeadHex),
        brushCore: isDark ? '#fdf2f8' : slateScale['100'],
        brushTagBg: rgbaStr(panelRgb, 0.84),
        brushTagText: slateScale['100'],
        slingshotRgb: hexToRgb255(foldGlowHex),
        slingshotCore: foldCoreHex,
        slingshotText: foldCoreHex,
        probeStroke: rgbaStr(hexToRgb255(paintedInHex), 0.95),
        genAttractorRgb: hexToRgb255(arrowFlatHex),
        genCuspRgb: hexToRgb255(foldGlowHex),
        genRepellerRgb: hexToRgb255(doorRimHex),
        genNodeFill: rgbaStr(panelRgb, 0.86),
        genTagBg: rgbaStr(panelRgb, 0.76),
        genTagBgActive: rgbaStr(panelRgb, 0.92),
        genTagText: rgbaStr(textRgb, 0.84),
        genTagTextActive: rgbaStr(textRgb, 0.98),
        regimeParticles,
        hexExplorer,
        hexExplorerActive: isDark ? mixHex(hexExplorer, '#ffffff', 0.35) : mixHex(hexExplorer, '#020617', 0.25),
        hexExplorerGlow: rgbaStr(hexToRgb255(hexExplorer), 0.16),
        hexCatastrophe,
        hexCatastropheActive: isDark ? mixHex(hexCatastrophe, '#ffffff', 0.35) : mixHex(hexCatastrophe, '#020617', 0.25),
        hexCatastropheGlow: rgbaStr(hexToRgb255(hexCatastrophe), 0.16),
        hexMetric,
        hexMetricActive: isDark ? mixHex(hexMetric, '#ffffff', 0.35) : mixHex(hexMetric, '#020617', 0.25),
        hexMetricGlow: rgbaStr(hexToRgb255(hexMetric), 0.16),
        hexHalo: rgbaStr(panelRgb, 0.86),
        hexCenterFill: rgbaStr(panelRgb, 0.92),
      },
    },
    multiverseSvg: {
      gridDot: slateScale['800'],
      edgeDefault: slateScale['500'],
      edgeSelected: fuchsiaScale['400'],
      edgeOverlap: roseScale['400'],
      badgeFill: slateScale['900'],
      badgeFillSelected: fuchsiaScale['950'],
    },
  };
}

const resolvedThemeCache = new Map<string, ResolvedPaletteTheme>();

export function getPaletteTheme(paletteId: string): ResolvedPaletteTheme {
  const def =
    PALETTES.find((p) => p.id === paletteId) ??
    PALETTES.find((p) => p.id === DEFAULT_PALETTE_ID) ??
    PALETTES[0];
  const cached = resolvedThemeCache.get(def.id);
  if (cached) return cached;
  const resolved = buildResolvedPaletteTheme(def);
  resolvedThemeCache.set(def.id, resolved);
  return resolved;
}

export function loadSavedPaletteId(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(PALETTE_STORAGE_KEY);
      if (saved && PALETTES.some((p) => p.id === saved)) {
        return saved;
      }
    }
  } catch {
    // Ignore storage failures in sandboxed contexts
  }
  return DEFAULT_PALETTE_ID;
}

export function savePaletteId(paletteId: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PALETTE_STORAGE_KEY, paletteId);
    }
  } catch {
    // Ignore storage failures
  }
}

export function applyPaletteThemeToDocument(theme: ResolvedPaletteTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  for (const [key, value] of Object.entries(theme.cssVars)) {
    root.style.setProperty(key, value);
  }
  root.classList.toggle('dark', theme.isDark);
  root.dataset.theme = theme.isDark ? 'dark' : 'light';
  root.dataset.palette = theme.id;
  root.style.colorScheme = theme.isDark ? 'dark' : 'light';
}
