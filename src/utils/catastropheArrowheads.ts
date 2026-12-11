/**
 * STIXGeneral mathematical delimiter arrowhead styles for Catastrophe Lab.
 *
 * Each style corresponds 1:1 (IDs 0..13) to the right-facing delimiter glyph
 * from the STIXGeneral reference sheet and shares identical normalized tip-local
 * proportions with `sdStixArrowHead` in `src/components/wormholeShader.ts`.
 */

export type ArrowheadStyleId =
  | 0
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13;

export type ArrowheadLayerKey =
  | 'baseFlat'
  | 'baseFolded'
  | 'baseOtherWorld'
  | 'forceField'
  | 'probeResult'
  | 'paintedTarget'
  | 'slingshot';

export interface ArrowheadStyleMeta {
  id: ArrowheadStyleId;
  key: string;
  label: string;
  shortLabel: string;
  glyph: string;
  row: 1 | 2 | 3;
  /** Fraction of `headLen` to trim from the shaft tip so hollow heads stay clean. */
  shaftTrimRatio: number;
  /** Whether the body includes a filled solid region (Solid Tortoise). */
  filled?: boolean;
}

export const ARROWHEAD_STYLES: readonly ArrowheadStyleMeta[] = [
  // Row 1 of STIXGeneral sheet
  { id: 0, key: 'paren', label: 'Paren Arc', shortLabel: 'Paren', glyph: ')', row: 1, shaftTrimRatio: 0.0 },
  { id: 1, key: 'square', label: 'Square Bracket', shortLabel: 'Square', glyph: ']', row: 1, shaftTrimRatio: 0.0 },
  { id: 2, key: 'curly', label: 'Curly Brace', shortLabel: 'Curly', glyph: '}', row: 1, shaftTrimRatio: 0.0 },
  { id: 3, key: 'angle', label: 'Angle Chevron', shortLabel: 'Angle', glyph: '⟩', row: 1, shaftTrimRatio: 0.0 },
  // Row 2 of STIXGeneral sheet
  { id: 4, key: 'double-square', label: 'Double Square', shortLabel: 'Dbl Sq', glyph: '⟧', row: 2, shaftTrimRatio: 0.46 },
  { id: 5, key: 'double-angle', label: 'Double Angle', shortLabel: 'Dbl Ang', glyph: '⟫', row: 2, shaftTrimRatio: 0.44 },
  { id: 6, key: 'bevel-bar', label: 'Bevel Bar', shortLabel: 'Bevel', glyph: '⦊', row: 2, shaftTrimRatio: 0.52 },
  { id: 7, key: 'slim-paren', label: 'Slim Paren', shortLabel: 'Slim', glyph: '⟯', row: 2, shaftTrimRatio: 0.0 },
  { id: 8, key: 'tortoise', label: 'Tortoise Shell', shortLabel: 'Tortoise', glyph: '〕', row: 2, shaftTrimRatio: 0.0 },
  // Row 3 of STIXGeneral sheet
  { id: 9, key: 'hollow-curly', label: 'Hollow Curly', shortLabel: 'H-Curly', glyph: '⦄', row: 3, shaftTrimRatio: 0.58 },
  { id: 10, key: 'crescent-paren', label: 'Crescent Paren', shortLabel: 'Crescent', glyph: '⦆', row: 3, shaftTrimRatio: 0.45 },
  { id: 11, key: 'd-lens', label: 'D-Lens', shortLabel: 'D-Lens', glyph: '⦈', row: 3, shaftTrimRatio: 1.0 },
  { id: 12, key: 'hollow-triangle', label: 'Hollow Triangle', shortLabel: 'Tri', glyph: '▷', row: 3, shaftTrimRatio: 1.0 },
  { id: 13, key: 'solid-tortoise', label: 'Solid Tortoise', shortLabel: 'Solid', glyph: '⦘', row: 3, shaftTrimRatio: 0.52, filled: true },
] as const;

export interface CatastropheArrowheadConfig {
  /** Base manifold vectors from infinity on the right-side-up sheet (det J >= 0). */
  baseFlat: ArrowheadStyleId;
  /** Base manifold vectors from infinity on folded / upside-down sheets (det J < 0). */
  baseFolded: ArrowheadStyleId;
  /** Base manifold vectors arriving from lines at infinity of other worlds. */
  baseOtherWorld: ArrowheadStyleId;
  /** Actual summed local force vectors evaluated at each control-plane position. */
  forceField: ArrowheadStyleId;
  /** Per-sheet resulting force vectors shown at the interactive Probe point. */
  probeResult: ArrowheadStyleId;
  /** Groomed target vector field painted with the Brush Field tool. */
  paintedTarget: ArrowheadStyleId;
  /** Slingshot initial velocity vector when firing particle probes. */
  slingshot: ArrowheadStyleId;
}

/**
 * Distinct default STIXGeneral arrowheads so base vectors from infinity
 * (open delimiters) immediately read differently from actual local forces
 * and resulting vectors (closed / solid delimiters).
 */
export const DEFAULT_CATASTROPHE_ARROWHEADS: CatastropheArrowheadConfig = {
  baseFlat: 3,       // ⟩ Angle Chevron (base flat sheet from infinity)
  baseFolded: 8,     // 〕 Tortoise Shell (folded / upside-down sheet)
  baseOtherWorld: 1, // ] Square Bracket (other-world rays from infinity)
  forceField: 12,    // ▷ Hollow Triangle (actual local force at each position)
  probeResult: 13,   // ⦘ Solid Tortoise (resulting per-sheet probe force)
  paintedTarget: 10, // ⦆ Crescent Paren (groomed brush target field)
  slingshot: 5,      // ⟫ Double Angle (particle launch velocity)
};

export interface ArrowheadLayerMeta {
  key: ArrowheadLayerKey;
  label: string;
  group: 'base' | 'forces' | 'tools';
  swatch: string;
  hint: string;
}

export const ARROWHEAD_LAYER_META: readonly ArrowheadLayerMeta[] = [
  {
    key: 'baseFlat',
    label: 'Base Flow (Flat ∞)',
    group: 'base',
    swatch: '#22d3ee',
    hint: 'Base displacement vectors from infinity on the right-side-up sheet.',
  },
  {
    key: 'baseFolded',
    label: 'Base Flow (Folded ∞)',
    group: 'base',
    swatch: '#c761fa',
    hint: 'Base displacement vectors from infinity where the sheet turned over.',
  },
  {
    key: 'baseOtherWorld',
    label: 'Base Flow (Other Worlds)',
    group: 'base',
    swatch: '#38bdf8',
    hint: 'Base displacement vectors arriving from lines at infinity in another world.',
  },
  {
    key: 'forceField',
    label: 'Local Force Field',
    group: 'forces',
    swatch: '#34d399',
    hint: 'Actual summed local forces evaluated directly at each position.',
  },
  {
    key: 'probeResult',
    label: 'Probe Resulting Force',
    group: 'forces',
    swatch: '#fbbf24',
    hint: 'Resulting per-sheet force vectors at the interactive Probe cursor.',
  },
  {
    key: 'paintedTarget',
    label: 'Painted Target Vectors',
    group: 'tools',
    swatch: '#f472b6',
    hint: 'Groomed target vectors painted by the Brush Field tool.',
  },
  {
    key: 'slingshot',
    label: 'Launch Velocity Vector',
    group: 'tools',
    swatch: '#fde047',
    hint: 'Slingshot launch direction in Fire Probe mode.',
  },
] as const;

export function getArrowheadMeta(styleId: ArrowheadStyleId): ArrowheadStyleMeta {
  const idx = Math.max(0, Math.min(ARROWHEAD_STYLES.length - 1, Math.round(styleId)));
  return ARROWHEAD_STYLES[idx];
}

export function getArrowheadShaftTrim(styleId: ArrowheadStyleId, headLen: number): number {
  return getArrowheadMeta(styleId).shaftTrimRatio * headLen;
}

/**
 * Draws any of the 14 STIXGeneral delimiter arrowheads onto a 2D canvas context
 * with its front tip at `(tipX, tipY)` oriented along unit vector `(ux, uy)`.
 */
export function drawCanvasArrowhead(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  ux: number,
  uy: number,
  headLen: number,
  headHalfW: number,
  styleId: ArrowheadStyleId,
  color: string,
  lineWidth: number = 1.45
): void {
  const L = Math.max(2.5, headLen);
  const W = Math.max(2.0, headHalfW);
  const angle = Math.atan2(uy, ux);

  ctx.save();
  ctx.translate(tipX, tipY);
  ctx.rotate(angle);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (styleId) {
    case 0: {
      // ) Paren Arc — smooth curved parenthesis arc
      ctx.beginPath();
      ctx.moveTo(-L, -W);
      ctx.quadraticCurveTo(L * 0.45, 0, -L, W);
      ctx.stroke();
      break;
    }

    case 1: {
      // ] Square Bracket — crisp front bar with top & bottom inward serifs
      ctx.beginPath();
      ctx.moveTo(-L, -W);
      ctx.lineTo(0, -W);
      ctx.lineTo(0, W);
      ctx.lineTo(-L, W);
      ctx.stroke();
      break;
    }

    case 2: {
      // } Curly Brace — classic mathematical brace peaking at (0, 0)
      ctx.beginPath();
      ctx.moveTo(-L, -W);
      ctx.bezierCurveTo(-L * 0.42, -W, -L * 0.56, -W * 0.14, 0, 0);
      ctx.bezierCurveTo(-L * 0.56, W * 0.14, -L * 0.42, W, -L, W);
      ctx.stroke();
      break;
    }

    case 3: {
      // ⟩ Angle Chevron — crisp open V-chevron
      ctx.beginPath();
      ctx.moveTo(-L, -W);
      ctx.lineTo(0, 0);
      ctx.lineTo(-L, W);
      ctx.stroke();
      break;
    }

    case 4: {
      // ⟧ Double Square — two parallel vertical bars connected by top/bottom rails + serifs
      const innerX = -L * 0.46;
      ctx.beginPath();
      ctx.moveTo(-L, -W);
      ctx.lineTo(0, -W);
      ctx.lineTo(0, W);
      ctx.lineTo(-L, W);
      ctx.moveTo(innerX, -W);
      ctx.lineTo(innerX, W);
      ctx.stroke();
      break;
    }

    case 5: {
      // ⟫ Double Angle — nested parallel double chevron
      const legBack = L * 0.72;
      const shift = L * 0.44;
      ctx.beginPath();
      ctx.moveTo(-legBack, -W);
      ctx.lineTo(0, 0);
      ctx.lineTo(-legBack, W);
      ctx.moveTo(-legBack - shift, -W);
      ctx.lineTo(-shift, 0);
      ctx.lineTo(-legBack - shift, W);
      ctx.stroke();
      break;
    }

    case 6: {
      // ⦊ Bevel Bar — chamfered outer tortoise frame with straight vertical inner bar
      const innerX = -L * 0.52;
      const shoulderY = W * 0.52;
      const barY = W * 0.77;
      ctx.beginPath();
      ctx.moveTo(-L, -W);
      ctx.lineTo(0, -shoulderY);
      ctx.lineTo(0, shoulderY);
      ctx.lineTo(-L, W);
      ctx.moveTo(innerX, -barY);
      ctx.lineTo(innerX, barY);
      ctx.stroke();
      break;
    }

    case 7: {
      // ⟯ Slim Paren — straighter-middle slender parenthesis arc
      ctx.beginPath();
      ctx.moveTo(-L * 0.72, -W);
      ctx.bezierCurveTo(L * 0.08, -W * 0.58, L * 0.08, W * 0.58, -L * 0.72, W);
      ctx.stroke();
      break;
    }

    case 8: {
      // 〕 Tortoise Shell — open 3-segment hexagonal bracket
      const shoulderY = W * 0.52;
      ctx.beginPath();
      ctx.moveTo(-L, -W);
      ctx.lineTo(0, -shoulderY);
      ctx.lineTo(0, shoulderY);
      ctx.lineTo(-L, W);
      ctx.stroke();
      break;
    }

    case 9: {
      // ⦄ Hollow Curly — curly brace backed by vertical bar & serifs
      const innerX = -L * 0.58;
      ctx.beginPath();
      ctx.moveTo(-L, -W);
      ctx.lineTo(innerX, -W);
      ctx.lineTo(innerX, W);
      ctx.lineTo(-L, W);
      ctx.moveTo(innerX, -W);
      ctx.bezierCurveTo(-L * 0.25, -W * 0.88, -L * 0.42, -W * 0.14, 0, 0);
      ctx.bezierCurveTo(-L * 0.42, W * 0.14, -L * 0.25, W * 0.88, innerX, W);
      ctx.stroke();
      break;
    }

    case 10: {
      // ⦆ Crescent Paren — white parenthesis / lunar crescent formed by two arcs
      ctx.beginPath();
      ctx.moveTo(-L, -W);
      ctx.quadraticCurveTo(L * 0.5, 0, -L, W);
      ctx.moveTo(-L, -W);
      ctx.quadraticCurveTo(-L * 0.06, 0, -L, W);
      ctx.stroke();
      break;
    }

    case 11: {
      // ⦈ D-Lens — curved arc closed by straight vertical back chord
      ctx.beginPath();
      ctx.moveTo(-L, -W);
      ctx.quadraticCurveTo(L * 0.52, 0, -L, W);
      ctx.closePath();
      ctx.stroke();
      break;
    }

    case 12: {
      // ▷ Hollow Triangle — closed open-interior triangle
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-L, -W);
      ctx.lineTo(-L, W);
      ctx.closePath();
      ctx.stroke();
      break;
    }

    case 13: {
      // ⦘ Solid Tortoise — bold filled chamfered block with crisp outer wings
      const innerX = -L * 0.52;
      const shoulderY = W * 0.52;
      const barY = W * 0.77;
      ctx.beginPath();
      ctx.moveTo(innerX, -barY);
      ctx.lineTo(0, -shoulderY);
      ctx.lineTo(0, shoulderY);
      ctx.lineTo(innerX, barY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-L, -W);
      ctx.lineTo(innerX, -barY);
      ctx.moveTo(-L, W);
      ctx.lineTo(innerX, barY);
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

/**
 * Generates clean SVG vector paths (for a `0 0 28 18` viewBox) depicting an
 * arrow shaft + the exact STIXGeneral arrowhead for UI buttons and the picker.
 */
export interface ArrowheadSvgGeometry {
  shaftX2: number;
  strokePath: string;
  fillPath?: string;
}

export function getArrowheadSvgGeometry(styleId: ArrowheadStyleId): ArrowheadSvgGeometry {
  // Tip at x = 23, center y = 9, headLen = 9, headHalfW = 6.5
  const tipX = 23;
  const cy = 9;
  const L = 9;
  const W = 6.5;
  const trim = getArrowheadShaftTrim(styleId, L);
  const shaftX2 = Number((tipX - trim).toFixed(2));

  const xBack = tipX - L; // 14
  const yTop = cy - W;    // 2.5
  const yBot = cy + W;    // 15.5

  switch (styleId) {
    case 0:
      return {
        shaftX2,
        strokePath: `M ${xBack} ${yTop} Q ${tipX + 4} ${cy} ${xBack} ${yBot}`,
      };
    case 1:
      return {
        shaftX2,
        strokePath: `M ${xBack} ${yTop} L ${tipX} ${yTop} L ${tipX} ${yBot} L ${xBack} ${yBot}`,
      };
    case 2:
      return {
        shaftX2,
        strokePath: `M ${xBack} ${yTop} C ${tipX - 3.8} ${yTop} ${tipX - 5.1} ${cy - 0.9} ${tipX} ${cy} C ${tipX - 5.1} ${cy + 0.9} ${tipX - 3.8} ${yBot} ${xBack} ${yBot}`,
      };
    case 3:
      return {
        shaftX2,
        strokePath: `M ${xBack} ${yTop} L ${tipX} ${cy} L ${xBack} ${yBot}`,
      };
    case 4: {
      const ix = Number((tipX - L * 0.46).toFixed(2));
      return {
        shaftX2,
        strokePath: `M ${xBack} ${yTop} L ${tipX} ${yTop} L ${tipX} ${yBot} L ${xBack} ${yBot} M ${ix} ${yTop} L ${ix} ${yBot}`,
      };
    }
    case 5: {
      const leg = L * 0.72;
      const sh = L * 0.44;
      const x1 = Number((tipX - leg).toFixed(2));
      const x2Tip = Number((tipX - sh).toFixed(2));
      const x2Back = Number((tipX - leg - sh).toFixed(2));
      return {
        shaftX2,
        strokePath: `M ${x1} ${yTop} L ${tipX} ${cy} L ${x1} ${yBot} M ${x2Back} ${yTop} L ${x2Tip} ${cy} L ${x2Back} ${yBot}`,
      };
    }
    case 6: {
      const ix = Number((tipX - L * 0.52).toFixed(2));
      const syTop = Number((cy - W * 0.52).toFixed(2));
      const syBot = Number((cy + W * 0.52).toFixed(2));
      const byTop = Number((cy - W * 0.77).toFixed(2));
      const byBot = Number((cy + W * 0.77).toFixed(2));
      return {
        shaftX2,
        strokePath: `M ${xBack} ${yTop} L ${tipX} ${syTop} L ${tipX} ${syBot} L ${xBack} ${yBot} M ${ix} ${byTop} L ${ix} ${byBot}`,
      };
    }
    case 7: {
      const xb = Number((tipX - L * 0.72).toFixed(2));
      return {
        shaftX2,
        strokePath: `M ${xb} ${yTop} C ${tipX + 0.8} ${cy - W * 0.58} ${tipX + 0.8} ${cy + W * 0.58} ${xb} ${yBot}`,
      };
    }
    case 8: {
      const syTop = Number((cy - W * 0.52).toFixed(2));
      const syBot = Number((cy + W * 0.52).toFixed(2));
      return {
        shaftX2,
        strokePath: `M ${xBack} ${yTop} L ${tipX} ${syTop} L ${tipX} ${syBot} L ${xBack} ${yBot}`,
      };
    }
    case 9: {
      const ix = Number((tipX - L * 0.58).toFixed(2));
      return {
        shaftX2,
        strokePath: `M ${xBack} ${yTop} L ${ix} ${yTop} L ${ix} ${yBot} L ${xBack} ${yBot} M ${ix} ${yTop} C ${tipX - 2.3} ${cy - W * 0.88} ${tipX - 3.8} ${cy - 0.9} ${tipX} ${cy} C ${tipX - 3.8} ${cy + 0.9} ${tipX - 2.3} ${cy + W * 0.88} ${ix} ${yBot}`,
      };
    }
    case 10:
      return {
        shaftX2,
        strokePath: `M ${xBack} ${yTop} Q ${tipX + 4.5} ${cy} ${xBack} ${yBot} M ${xBack} ${yTop} Q ${tipX - 0.5} ${cy} ${xBack} ${yBot}`,
      };
    case 11:
      return {
        shaftX2,
        strokePath: `M ${xBack} ${yTop} Q ${tipX + 4.6} ${cy} ${xBack} ${yBot} Z`,
      };
    case 12:
      return {
        shaftX2,
        strokePath: `M ${tipX} ${cy} L ${xBack} ${yTop} L ${xBack} ${yBot} Z`,
      };
    case 13: {
      const ix = Number((tipX - L * 0.52).toFixed(2));
      const syTop = Number((cy - W * 0.52).toFixed(2));
      const syBot = Number((cy + W * 0.52).toFixed(2));
      const byTop = Number((cy - W * 0.77).toFixed(2));
      const byBot = Number((cy + W * 0.77).toFixed(2));
      return {
        shaftX2,
        fillPath: `M ${ix} ${byTop} L ${tipX} ${syTop} L ${tipX} ${syBot} L ${ix} ${byBot} Z`,
        strokePath: `M ${xBack} ${yTop} L ${ix} ${byTop} M ${xBack} ${yBot} L ${ix} ${byBot}`,
      };
    }
  }
}
