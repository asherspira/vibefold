/**
 * Famous Curves presets adapted from the MacTutor History of Mathematics Archive,
 * University of St Andrews: https://mathshistory.st-andrews.ac.uk/Curves/
 *
 * Attribution & License:
 *   Except where otherwise noted, the text of MacTutor by JOC / EFR is licensed
 *   under a Creative Commons Attribution-ShareAlike 4.0 International License
 *   (CC BY-SA 4.0): https://creativecommons.org/licenses/by-sa/4.0/
 *   Copyright notice: https://mathshistory.st-andrews.ac.uk/Miscellaneous/copyright/
 *   MacTutor images are excluded from that licence and are not used here.
 *
 * Adaptations made:
 *   - Equations rewritten in Catastrophe Lab ASCII syntax (explicit `*`, `^`, `theta`).
 *   - Selected equations rearranged into equivalent forms (noted per curve), including
 *     `abs()` guards for fractional/even powers over negative coordinates, `g` in place
 *     of reserved `e` in Newton's Trident, `R` in Spiric Sections, and an equivalent
 *     implicit form derived from MacTutor's polar `±` equation for Watt's Curve.
 *   - Default parameter values, recommended `tMin`/`tMax` ranges, and `previewBounds`
 *     chosen so each curve plots cleanly inside Catastrophe Lab's viewport.
 *
 * Under CC BY-SA 4.0, redistributed adaptations of this catalog must retain this
 * attribution and remain under CC BY-SA 4.0.
 *
 * Intentionally zero React, DOM, Canvas, or application-specific imports so
 * `mathGraphCore` remains completely portable.
 */

import type {
  GraphExpressionPreset,
  GraphPresetCategoryMeta,
  PresetAttribution,
} from './presets.ts';

const MACTUTOR_BASE_URL = 'https://mathshistory.st-andrews.ac.uk/Curves/';

export const MACTUTOR_CURVES_ATTRIBUTION: PresetAttribution = {
  sourceName: 'MacTutor History of Mathematics Archive — Famous Curves Index',
  sourceUrl: MACTUTOR_BASE_URL,
  institution: 'University of St Andrews',
  authors: 'JOC / EFR',
  licenseName: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  note: 'Equations adapted to Catastrophe Lab syntax with default parameters and ranges chosen for framing.',
};

function makeMacTutorAttribution(
  slug: string,
  adaptationNote?: string
): PresetAttribution {
  return {
    ...MACTUTOR_CURVES_ATTRIBUTION,
    sourceUrl: `${MACTUTOR_BASE_URL}${slug}/`,
    ...(adaptationNote ? { note: adaptationNote } : {}),
  };
}

export const MACTUTOR_PRESET_CATEGORIES: readonly GraphPresetCategoryMeta[] = [
  {
    id: 'mactutor-implicit-conics-cubics',
    label: 'MacTutor: Conics & Cubics',
    description:
      'Classic conics and cubic curves in implicit Cartesian form (MacTutor Famous Curves Index, CC BY-SA 4.0).',
    attribution: MACTUTOR_CURVES_ATTRIBUTION,
  },
  {
    id: 'mactutor-implicit-quartics',
    label: 'MacTutor: Quartics & Higher',
    description:
      'Classic quartic, sextic, and higher algebraic curves in implicit form (MacTutor Famous Curves Index, CC BY-SA 4.0).',
    attribution: MACTUTOR_CURVES_ATTRIBUTION,
  },
  {
    id: 'mactutor-explicit',
    label: 'MacTutor: Explicit Curves',
    description:
      'Classic curves written as y = f(x) (MacTutor Famous Curves Index, CC BY-SA 4.0).',
    attribution: MACTUTOR_CURVES_ATTRIBUTION,
  },
  {
    id: 'mactutor-polar',
    label: 'MacTutor: Polar & Spirals',
    description:
      'Classic polar curves r = f(theta) and spirals (MacTutor Famous Curves Index, CC BY-SA 4.0).',
    attribution: MACTUTOR_CURVES_ATTRIBUTION,
  },
  {
    id: 'mactutor-parametric',
    label: 'MacTutor: Parametric & Roulettes',
    description:
      'Classic parametric curves (x(t), y(t)) and roulettes (MacTutor Famous Curves Index, CC BY-SA 4.0).',
    attribution: MACTUTOR_CURVES_ATTRIBUTION,
  },
];

export const MACTUTOR_GRAPH_PRESETS: readonly GraphExpressionPreset[] = [
  // ---------------------------------------------------------------------------
  // Implicit: Conics & Cubics (11)
  // ---------------------------------------------------------------------------
  {
    id: 'mactutor-circle',
    name: 'Circle',
    category: 'mactutor-implicit-conics-cubics',
    description: 'MacTutor Famous Curves: Circle. Radius a.',
    expressions: ['x^2 + y^2 = a^2'],
    defaultParams: { a: 3 },
    previewBounds: { xMin: -3.48, xMax: 3.48, yMin: -3.48, yMax: 3.48 },
    attribution: makeMacTutorAttribution('Circle'),
  },
  {
    id: 'mactutor-ellipse',
    name: 'Ellipse',
    category: 'mactutor-implicit-conics-cubics',
    description:
      'MacTutor Famous Curves: Ellipse. Semi-axes a, b. b defaults to 0 as a slider, so b is set explicitly.',
    expressions: ['x^2/a^2 + y^2/b^2 = 1'],
    defaultParams: { a: 4, b: 2 },
    previewBounds: { xMin: -4.64, xMax: 4.64, yMin: -2.32, yMax: 2.32 },
    attribution: makeMacTutorAttribution('Ellipse'),
  },
  {
    id: 'mactutor-hyperbola',
    name: 'Hyperbola',
    category: 'mactutor-implicit-conics-cubics',
    description:
      'MacTutor Famous Curves: Hyperbola. Opens left/right; asymptotes y = ±(b/a)x.',
    expressions: ['x^2/a^2 - y^2/b^2 = 1'],
    defaultParams: { a: 2, b: 1.5 },
    previewBounds: { xMin: -6.96, xMax: 6.96, yMin: -4.92, yMax: 4.92 },
    attribution: makeMacTutorAttribution('Hyperbola'),
  },
  {
    id: 'mactutor-cissoid',
    name: 'Cissoid of Diocles',
    category: 'mactutor-implicit-conics-cubics',
    description:
      'MacTutor Famous Curves: Cissoid of Diocles. Multiplied through by (2a - x) to avoid the pole at x = 2a; cusp at origin, asymptote x = 2a.',
    expressions: ['y^2*(2*a - x) = x^3'],
    defaultParams: { a: 2 },
    previewBounds: { xMin: -0.25, xMax: 3.39, yMin: -6.96, yMax: 6.96 },
    attribution: makeMacTutorAttribution(
      'Cissoid',
      'Rearranged from y^2 = x^3/(2a - x) by multiplying through by (2a - x) to avoid the pole at x = 2a.'
    ),
  },
  {
    id: 'mactutor-foliumd',
    name: 'Folium of Descartes',
    category: 'mactutor-implicit-conics-cubics',
    description:
      'MacTutor Famous Curves: Folium of Descartes. Loop in the first quadrant plus asymptote x + y + a = 0.',
    expressions: ['x^3 + y^3 = 3*a*x*y'],
    defaultParams: { a: 2 },
    previewBounds: { xMin: -6.81, xMax: 4.9, yMin: -6.81, yMax: 4.9 },
    attribution: makeMacTutorAttribution('Foliumd'),
  },
  {
    id: 'mactutor-serpentine',
    name: 'Serpentine',
    category: 'mactutor-implicit-conics-cubics',
    description:
      'MacTutor Famous Curves: Serpentine. Equivalent explicit form y = a^2*x/(x^2 + a*b).',
    expressions: ['x^2*y + a*b*y - a^2*x = 0'],
    defaultParams: { a: 2, b: 2 },
    previewBounds: { xMin: -6.96, xMax: 6.96, yMin: -1.16, yMax: 1.16 },
    attribution: makeMacTutorAttribution('Serpentine'),
  },
  {
    id: 'mactutor-trident',
    name: 'Trident of Newton',
    category: 'mactutor-implicit-conics-cubics',
    description:
      'MacTutor Famous Curves: Trident of Newton. Uses g where MacTutor writes e (reserved constant); explicit form y = c*x^2 + d*x + g + f/x.',
    expressions: ['x*y = c*x^3 + d*x^2 + g*x + f'],
    defaultParams: { c: 1, d: 0, g: -2, f: 0.5 },
    previewBounds: { xMin: -3.31, xMax: 3.25, yMin: -6.96, yMax: 6.96 },
    attribution: makeMacTutorAttribution(
      'Trident',
      'Parameter e renamed to g because e is reserved for Euler’s number in Catastrophe Lab.'
    ),
  },
  {
    id: 'mactutor-right',
    name: 'Right Strophoid',
    category: 'mactutor-implicit-conics-cubics',
    description:
      'MacTutor Famous Curves: Right Strophoid. Node at origin, asymptote x = -a.',
    expressions: ['y^2*(a + x) = x^2*(a - x)'],
    defaultParams: { a: 3 },
    previewBounds: { xMin: -2.68, xMax: 3.42, yMin: -6.96, yMax: 6.96 },
    attribution: makeMacTutorAttribution(
      'Right',
      'Cleared denominator (a + x) from y^2 = x^2(a - x)/(a + x).'
    ),
  },
  {
    id: 'mactutor-trisectrix',
    name: 'Trisectrix of Maclaurin',
    category: 'mactutor-implicit-conics-cubics',
    description:
      'MacTutor Famous Curves: Trisectrix of Maclaurin. Loop to the right, asymptote x = -a.',
    expressions: ['y^2*(a + x) = x^2*(3*a - x)'],
    defaultParams: { a: 1.5 },
    previewBounds: { xMin: -1.71, xMax: 4.96, yMin: -6.96, yMax: 6.96 },
    attribution: makeMacTutorAttribution('Trisectrix'),
  },
  {
    id: 'mactutor-newtons',
    name: "Newton's Diverging Parabolas",
    category: 'mactutor-implicit-conics-cubics',
    description:
      "MacTutor Famous Curves: Newton's Diverging Parabolas. c = -4, b = 0 gives a bell-shaped branch with a separate oval (MacTutor case i).",
    expressions: ['a*y^2 = x*(x^2 - 2*b*x + c)'],
    defaultParams: { a: 1, b: 0, c: -4 },
    previewBounds: { xMin: -2.46, xMax: 4.16, yMin: -6.96, yMax: 6.96 },
    attribution: makeMacTutorAttribution('Newtons'),
  },
  {
    id: 'mactutor-witch',
    name: 'Witch of Agnesi',
    category: 'mactutor-implicit-conics-cubics',
    description: 'MacTutor Famous Curves: Witch of Agnesi. Bell curve, peak (0, a).',
    expressions: ['y*(x^2 + a^2) = a^3'],
    defaultParams: { a: 2 },
    previewBounds: { xMin: -6.96, xMax: 6.96, yMin: 0.06, yMax: 2.14 },
    attribution: makeMacTutorAttribution('Witch'),
  },

  // ---------------------------------------------------------------------------
  // Implicit: Quartics & Higher (24)
  // ---------------------------------------------------------------------------
  {
    id: 'mactutor-astroid',
    name: 'Astroid',
    category: 'mactutor-implicit-quartics',
    description:
      'MacTutor Famous Curves: Astroid. abs() added so fractional powers evaluate across all four quadrants.',
    expressions: ['abs(x)^(2/3) + abs(y)^(2/3) = a^(2/3)'],
    defaultParams: { a: 4 },
    previewBounds: { xMin: -4.64, xMax: 4.64, yMin: -4.64, yMax: 4.64 },
    attribution: makeMacTutorAttribution(
      'Astroid',
      'Uses abs(x)^(2/3) + abs(y)^(2/3) = a^(2/3) so negative coordinates remain real-valued.'
    ),
  },
  {
    id: 'mactutor-bicorn',
    name: 'Bicorn',
    category: 'mactutor-implicit-quartics',
    description: 'MacTutor Famous Curves: Bicorn. Cocked-hat curve.',
    expressions: ['y^2*(a^2 - x^2) = (x^2 + 2*a*y - a^2)^2'],
    defaultParams: { a: 3 },
    previewBounds: { xMin: -3.48, xMax: 3.48, yMin: -0.24, yMax: 3.24 },
    attribution: makeMacTutorAttribution('Bicorn'),
  },
  {
    id: 'mactutor-cardioid',
    name: 'Cardioid',
    category: 'mactutor-implicit-quartics',
    description: 'MacTutor Famous Curves: Cardioid. Cusp at origin.',
    expressions: ['(x^2 + y^2 - 2*a*x)^2 = 4*a^2*(x^2 + y^2)'],
    defaultParams: { a: 1.2 },
    previewBounds: { xMin: -1.03, xMax: 5.23, yMin: -3.62, yMax: 3.62 },
    attribution: makeMacTutorAttribution('Cardioid'),
  },
  {
    id: 'mactutor-cartesian',
    name: 'Cartesian Oval',
    category: 'mactutor-implicit-quartics',
    description:
      'MacTutor Famous Curves: Cartesian Oval. Two nested ovals for these defaults.',
    expressions: [
      '((1 - m^2)*(x^2 + y^2) + 2*m^2*c*x + a^2 - m^2*c^2)^2 = 4*a^2*(x^2 + y^2)',
    ],
    defaultParams: { a: 4, c: 2, m: 0.5 },
    previewBounds: { xMin: -2.64, xMax: 6.64, yMin: -6.96, yMax: 6.96 },
    attribution: makeMacTutorAttribution('Cartesian'),
  },
  {
    id: 'mactutor-cassinian',
    name: 'Cassinian Ovals',
    category: 'mactutor-implicit-quartics',
    description:
      'MacTutor Famous Curves: Cassinian Ovals. c > a gives one oval; c = a is the lemniscate; c < a gives two ovals.',
    expressions: ['(x^2 + y^2)^2 - 2*a^2*(x^2 - y^2) + a^4 - c^4 = 0'],
    defaultParams: { a: 2, c: 2.2 },
    previewBounds: { xMin: -3.45, xMax: 3.45, yMin: -1.4, yMax: 1.4 },
    attribution: makeMacTutorAttribution('Cassinian'),
  },
  {
    id: 'mactutor-cayleys',
    name: "Cayley's Sextic",
    category: 'mactutor-implicit-quartics',
    description: "MacTutor Famous Curves: Cayley's Sextic. Heart-like sextic.",
    expressions: ['4*(x^2 + y^2 - a*x)^3 = 27*a^2*(x^2 + y^2)^2'],
    defaultParams: { a: 1.2 },
    previewBounds: { xMin: -1.68, xMax: 5.28, yMin: -4.06, yMax: 4.06 },
    attribution: makeMacTutorAttribution('Cayleys'),
  },
  {
    id: 'mactutor-conchoid',
    name: 'Conchoid (of Nicomedes)',
    category: 'mactutor-implicit-quartics',
    description:
      'MacTutor Famous Curves: Conchoid (of Nicomedes). b > a gives a loop; asymptote x = b.',
    expressions: ['(x - b)^2*(x^2 + y^2) - a^2*x^2 = 0'],
    defaultParams: { a: 2, b: 3 },
    previewBounds: { xMin: 0.68, xMax: 5.32, yMin: -6.96, yMax: 6.96 },
    attribution: makeMacTutorAttribution('Conchoid'),
  },
  {
    id: 'mactutor-conchoidsl',
    name: 'Conchoid of de Sluze',
    category: 'mactutor-implicit-quartics',
    description:
      'MacTutor Famous Curves: Conchoid of de Sluze. k defaults to 0.35 as a slider, so it is set explicitly.',
    expressions: ['a*(x + a)*(x^2 + y^2) = k^2*x^2'],
    defaultParams: { a: 1, k: 3 },
    previewBounds: { xMin: -1.38, xMax: 6.55, yMin: -6.96, yMax: 6.96 },
    attribution: makeMacTutorAttribution('Conchoidsl'),
  },
  {
    id: 'mactutor-devils',
    name: "Devil's Curve",
    category: 'mactutor-implicit-quartics',
    description:
      "MacTutor Famous Curves: Devil's Curve. a < 0 < b gives the figure-eight-with-branches shape.",
    expressions: ['y^4 - x^4 + a*y^2 + b*x^2 = 0'],
    defaultParams: { a: -4, b: 9 },
    previewBounds: { xMin: -6.96, xMax: 6.96, yMin: -6.69, yMax: 6.69 },
    attribution: makeMacTutorAttribution('Devils'),
  },
  {
    id: 'mactutor-double',
    name: 'Double Folium',
    category: 'mactutor-implicit-quartics',
    description: 'MacTutor Famous Curves: Double Folium. Two leaves.',
    expressions: ['(x^2 + y^2)^2 = 4*a*x*y^2'],
    defaultParams: { a: 2 },
    previewBounds: { xMin: -0.16, xMax: 2.16, yMin: -3.01, yMax: 3.01 },
    attribution: makeMacTutorAttribution('Double'),
  },
  {
    id: 'mactutor-durers',
    name: "Durer's Shell Curves",
    category: 'mactutor-implicit-quartics',
    description: "MacTutor Famous Curves: Durer's Shell Curves.",
    expressions: ['(x^2 + x*y + a*x - b^2)^2 = (b^2 - x^2)*(x - y + a)^2'],
    defaultParams: { a: 1, b: 3 },
    previewBounds: { xMin: -3.48, xMax: 3.48, yMin: -6.96, yMax: 6.96 },
    attribution: makeMacTutorAttribution('Durers'),
  },
  {
    id: 'mactutor-eight',
    name: 'Figure Eight Curve (lemniscate of Gerono)',
    category: 'mactutor-implicit-quartics',
    description:
      'MacTutor Famous Curves: Figure Eight Curve (lemniscate of Gerono).',
    expressions: ['x^4 = a^2*(x^2 - y^2)'],
    defaultParams: { a: 4 },
    previewBounds: { xMin: -4.64, xMax: 4.64, yMin: -2.32, yMax: 2.32 },
    attribution: makeMacTutorAttribution('Eight'),
  },
  {
    id: 'mactutor-folium',
    name: 'Folium (simple folium)',
    category: 'mactutor-implicit-quartics',
    description: 'MacTutor Famous Curves: Folium (simple folium).',
    expressions: ['(x^2 + y^2)*(y^2 + x*(x + b)) = 4*a*x*y^2'],
    defaultParams: { a: 2, b: 1 },
    previewBounds: { xMin: -1.2, xMax: 1.73, yMin: -2.52, yMax: 2.52 },
    attribution: makeMacTutorAttribution('Folium'),
  },
  {
    id: 'mactutor-kampyle',
    name: 'Kampyle of Eudoxus',
    category: 'mactutor-implicit-quartics',
    description:
      'MacTutor Famous Curves: Kampyle of Eudoxus. Two bell-shaped branches.',
    expressions: ['a^2*x^4 = b^4*(x^2 + y^2)'],
    defaultParams: { a: 1, b: 2 },
    previewBounds: { xMin: -6.69, xMax: 6.69, yMin: -6.96, yMax: 6.96 },
    attribution: makeMacTutorAttribution('Kampyle'),
  },
  {
    id: 'mactutor-kappa',
    name: 'Kappa Curve',
    category: 'mactutor-implicit-quartics',
    description: 'MacTutor Famous Curves: Kappa Curve. Asymptotes y = ±a.',
    expressions: ['y^2*(x^2 + y^2) = a^2*x^2'],
    defaultParams: { a: 2 },
    previewBounds: { xMin: -6.96, xMax: 6.96, yMin: -2.21, yMax: 2.21 },
    attribution: makeMacTutorAttribution('Kappa'),
  },
  {
    id: 'mactutor-lame',
    name: 'Lamé Curve (superellipse)',
    category: 'mactutor-implicit-quartics',
    description:
      'MacTutor Famous Curves: Lamé Curve (superellipse). abs() added so fractional/even n works for negative x, y (MacTutor draws n = 4).',
    expressions: ['abs(x/a)^n + abs(y/b)^n = 1'],
    defaultParams: { a: 4, b: 3, n: 4 },
    previewBounds: { xMin: -4.64, xMax: 4.64, yMin: -3.48, yMax: 3.48 },
    attribution: makeMacTutorAttribution(
      'Lame',
      'Uses abs(x/a)^n + abs(y/b)^n = 1 so fractional or even exponents evaluate across all quadrants.'
    ),
  },
  {
    id: 'mactutor-lemniscate',
    name: 'Lemniscate of Bernoulli',
    category: 'mactutor-implicit-quartics',
    description: 'MacTutor Famous Curves: Lemniscate of Bernoulli.',
    expressions: ['(x^2 + y^2)^2 = a^2*(x^2 - y^2)'],
    defaultParams: { a: 4 },
    previewBounds: { xMin: -4.64, xMax: 4.64, yMin: -1.64, yMax: 1.64 },
    attribution: makeMacTutorAttribution('Lemniscate'),
  },
  {
    id: 'mactutor-limacon',
    name: 'Limacon of Pascal',
    category: 'mactutor-implicit-quartics',
    description:
      'MacTutor Famous Curves: Limacon of Pascal. b < 2a gives an inner loop.',
    expressions: ['(x^2 + y^2 - 2*a*x)^2 = b^2*(x^2 + y^2)'],
    defaultParams: { a: 1, b: 3 },
    previewBounds: { xMin: -1.61, xMax: 5.49, yMin: -4.04, yMax: 4.04 },
    attribution: makeMacTutorAttribution('Limacon'),
  },
  {
    id: 'mactutor-pearls',
    name: 'Pearls of Sluze',
    category: 'mactutor-implicit-quartics',
    description:
      'MacTutor Famous Curves: Pearls of Sluze. MacTutor example n = 4, k = 2, a = 4, p = 3, m = 2.',
    expressions: ['y^n = k*(a - x)^p*x^m'],
    defaultParams: { n: 4, k: 2, a: 4, p: 3, m: 2 },
    previewBounds: { xMin: -1.4, xMax: 4.4, yMin: -4.61, yMax: 4.61 },
    attribution: makeMacTutorAttribution('Pearls'),
  },
  {
    id: 'mactutor-pearshaped',
    name: 'Pear-shaped Quartic',
    category: 'mactutor-implicit-quartics',
    description:
      'MacTutor Famous Curves: Pear-shaped Quartic. Lies in 0 ≤ x ≤ a.',
    expressions: ['b^2*y^2 = x^3*(a - x)'],
    defaultParams: { a: 4, b: 2 },
    previewBounds: { xMin: -0.32, xMax: 4.32, yMin: -3.01, yMax: 3.01 },
    attribution: makeMacTutorAttribution('Pearshaped'),
  },
  {
    id: 'mactutor-spiric',
    name: 'Spiric Sections (of Perseus)',
    category: 'mactutor-implicit-quartics',
    description:
      "MacTutor Famous Curves: Spiric Sections (of Perseus). MacTutor's torus radius r is renamed R to distinguish it from the polar radius.",
    expressions: ['(R^2 - a^2 + c^2 + x^2 + y^2)^2 = 4*R^2*(x^2 + c^2)'],
    defaultParams: { R: 2, a: 1.5, c: 1 },
    previewBounds: { xMin: -3.89, xMax: 3.89, yMin: -1.74, yMax: 1.74 },
    attribution: makeMacTutorAttribution(
      'Spiric',
      'Torus radius parameter r renamed to R for clarity alongside polar rows.'
    ),
  },
  {
    id: 'mactutor-tricuspoid',
    name: 'Tricuspoid (deltoid)',
    category: 'mactutor-implicit-quartics',
    description: 'MacTutor Famous Curves: Tricuspoid (deltoid).',
    expressions: ['(x^2 + y^2 + 12*a*x + 9*a^2)^2 = 4*a*(2*x + 3*a)^3'],
    defaultParams: { a: 1.5 },
    previewBounds: { xMin: -2.73, xMax: 5.04, yMin: -4.39, yMax: 4.39 },
    attribution: makeMacTutorAttribution('Tricuspoid'),
  },
  {
    id: 'mactutor-trifolium',
    name: 'Trifolium',
    category: 'mactutor-implicit-quartics',
    description: 'MacTutor Famous Curves: Trifolium.',
    expressions: ['(x^2 + y^2)*(y^2 + x*(x + a)) = 4*a*x*y^2'],
    defaultParams: { a: 3 },
    previewBounds: { xMin: -3.37, xMax: 2.06, yMin: -3.06, yMax: 3.06 },
    attribution: makeMacTutorAttribution('Trifolium'),
  },
  {
    id: 'mactutor-watts',
    name: "Watt's Curve",
    category: 'mactutor-implicit-quartics',
    description:
      "MacTutor Famous Curves: Watt's Curve. Equivalent implicit form derived from MacTutor's polar ± equation so both branches plot together.",
    expressions: [
      '((b^2 - c^2 - (x^2 + y^2))*(x^2 + y^2) + a^2*(x^2 - y^2))^2 = 4*a^2*y^2*(c^2*(x^2 + y^2) - a^2*x^2)',
    ],
    defaultParams: { a: 1, b: 2.5, c: 1 },
    previewBounds: { xMin: -2.89, xMax: 2.89, yMin: -2.9, yMax: 2.9 },
    attribution: makeMacTutorAttribution(
      'Watts',
      'Converted from MacTutor’s polar ± form into an equivalent implicit Cartesian equation covering both branches.'
    ),
  },

  // ---------------------------------------------------------------------------
  // Explicit Curves y = f(x) (7)
  // ---------------------------------------------------------------------------
  {
    id: 'mactutor-catenary',
    name: 'Catenary',
    category: 'mactutor-explicit',
    description: 'MacTutor Famous Curves: Catenary.',
    expressions: ['y = a*cosh(x/a)'],
    defaultParams: { a: 1.5 },
    previewBounds: { xMin: -3.59, xMax: 3.59, yMin: 1.14, yMax: 6.36 },
    attribution: makeMacTutorAttribution('Catenary'),
  },
  {
    id: 'mactutor-frequency',
    name: 'Frequency Curve (normal curve)',
    category: 'mactutor-explicit',
    description:
      'MacTutor Famous Curves: Frequency Curve (normal curve). Kept as printed by MacTutor with sqrt(2*pi) (peak ≈ 2.507).',
    expressions: ['y = sqrt(2*pi)*exp(-x^2/2)'],
    previewBounds: { xMin: -6.96, xMax: 6.96, yMin: -0.2, yMax: 2.71 },
    attribution: makeMacTutorAttribution('Frequency'),
  },
  {
    id: 'mactutor-neiles',
    name: "Neile's Semi-cubical Parabola",
    category: 'mactutor-explicit',
    description:
      "MacTutor Famous Curves: Neile's Semi-cubical Parabola. Solved for y from y^3 = a*x^2.",
    expressions: ['y = nthRoot(a*x^2, 3)'],
    defaultParams: { a: 1 },
    previewBounds: { xMin: -6.96, xMax: 6.96, yMin: -0.25, yMax: 3.56 },
    attribution: makeMacTutorAttribution(
      'Neiles',
      'Solved explicitly for y as y = nthRoot(a*x^2, 3) from y^3 = a*x^2.'
    ),
  },
  {
    id: 'mactutor-parabola',
    name: 'Parabola',
    category: 'mactutor-explicit',
    description: 'MacTutor Famous Curves: Parabola.',
    expressions: ['y = a*x^2 + b*x + c'],
    defaultParams: { a: 0.5, b: 0, c: -2 },
    previewBounds: { xMin: -4.64, xMax: 4.64, yMin: -2.64, yMax: 6.64 },
    attribution: makeMacTutorAttribution('Parabola'),
  },
  {
    id: 'mactutor-pursuit',
    name: 'Pursuit Curve',
    category: 'mactutor-explicit',
    description:
      'MacTutor Famous Curves: Pursuit Curve. Uses ln() for natural log; defined for x > 0 only.',
    expressions: ['y = c*x^2 - ln(x)'],
    defaultParams: { c: 0.25 },
    previewBounds: { xMin: -0.44, xMax: 6, yMin: -0.31, yMax: 6.46 },
    attribution: makeMacTutorAttribution(
      'Pursuit',
      'Uses ln(x) for the natural logarithm.'
    ),
  },
  {
    id: 'mactutor-quadratrix',
    name: 'Quadratrix of Hippias',
    category: 'mactutor-explicit',
    description:
      'MacTutor Famous Curves: Quadratrix of Hippias. Central branch between the asymptotes x = ±2a.',
    expressions: ['y = x*cot(pi*x/(2*a))'],
    defaultParams: { a: 3 },
    previewBounds: { xMin: -5.48, xMax: 5.48, yMin: -6.61, yMax: 2.54 },
    attribution: makeMacTutorAttribution('Quadratrix'),
  },
  {
    id: 'mactutor-straight',
    name: 'Straight Line',
    category: 'mactutor-explicit',
    description: 'MacTutor Famous Curves: Straight Line.',
    expressions: ['y = m*x + c'],
    defaultParams: { m: 0.5, c: 1 },
    previewBounds: { xMin: -6.96, xMax: 6.96, yMin: -2.48, yMax: 4.48 },
    attribution: makeMacTutorAttribution('Straight'),
  },

  // ---------------------------------------------------------------------------
  // Polar Curves & Spirals (9)
  // ---------------------------------------------------------------------------
  {
    id: 'mactutor-cochleoid',
    name: 'Cochleoid',
    category: 'mactutor-polar',
    description: 'MacTutor Famous Curves: Cochleoid. r → a as θ → 0.',
    expressions: ['r = a*sin(theta)/theta'],
    defaultParams: { a: 4 },
    previewBounds: { xMin: -1.26, xMax: 4.39, yMin: -0.23, yMax: 3.13 },
    attribution: makeMacTutorAttribution('Cochleoid'),
  },
  {
    id: 'mactutor-equiangular',
    name: 'Equiangular (logarithmic) Spiral',
    category: 'mactutor-polar',
    description:
      'MacTutor Famous Curves: Equiangular (logarithmic) Spiral. Plotted across θ ∈ [-2π, 4π] for multiple turns.',
    expressions: ['r = a*exp(theta*cot(b))'],
    tMinByRow: ['-2*pi'],
    tMaxByRow: ['4*pi'],
    defaultParams: { a: 0.6, b: 1.3 },
    previewBounds: { xMin: -6, xMax: 6, yMin: -6, yMax: 6 },
    attribution: makeMacTutorAttribution('Equiangular'),
  },
  {
    id: 'mactutor-fermats',
    name: "Fermat's Spiral",
    category: 'mactutor-polar',
    description:
      "MacTutor Famous Curves: Fermat's Spiral. Two rows draw both ±√θ arms across θ ∈ [0, 6π].",
    expressions: ['r = a*sqrt(theta)', 'r = -a*sqrt(theta)'],
    tMinByRow: ['0', '0'],
    tMaxByRow: ['6*pi', '6*pi'],
    defaultParams: { a: 1.5 },
    previewBounds: { xMin: -6.8, xMax: 6.8, yMin: -6.8, yMax: 6.8 },
    attribution: makeMacTutorAttribution(
      'Fermats',
      'Split r^2 = a^2*theta into positive and negative polar branches across [0, 6*pi].'
    ),
  },
  {
    id: 'mactutor-freeths',
    name: "Freeth's Nephroid",
    category: 'mactutor-polar',
    description:
      "MacTutor Famous Curves: Freeth's Nephroid. Traces both outer and inner loops over θ ∈ [0, 4π].",
    expressions: ['r = a*(1 + 2*sin(theta/2))'],
    tMinByRow: ['0'],
    tMaxByRow: ['4*pi'],
    defaultParams: { a: 1.5 },
    previewBounds: { xMin: -5.02, xMax: 2.49, yMin: -4.35, yMax: 4.35 },
    attribution: makeMacTutorAttribution('Freeths'),
  },
  {
    id: 'mactutor-hyperbolic',
    name: 'Hyperbolic Spiral',
    category: 'mactutor-polar',
    description:
      'MacTutor Famous Curves: Hyperbolic Spiral. Asymptote y = a; plotted over θ ∈ [0.2, 8π] to stay clear of the θ = 0 singularity.',
    expressions: ['r = a/theta'],
    tMinByRow: ['0.2'],
    tMaxByRow: ['8*pi'],
    defaultParams: { a: 4 },
    previewBounds: { xMin: -5.5, xMax: 6.5, yMin: -2.2, yMax: 4.5 },
    attribution: makeMacTutorAttribution('Hyperbolic'),
  },
  {
    id: 'mactutor-lituus',
    name: 'Lituus',
    category: 'mactutor-polar',
    description:
      'MacTutor Famous Curves: Lituus. Two rows draw both ±1/√θ branches over θ ∈ [0.1, 8π].',
    expressions: ['r = a/sqrt(theta)', 'r = -a/sqrt(theta)'],
    tMinByRow: ['0.1', '0.1'],
    tMaxByRow: ['8*pi', '8*pi'],
    defaultParams: { a: 3 },
    previewBounds: { xMin: -6.95, xMax: 6.95, yMin: -3.5, yMax: 3.5 },
    attribution: makeMacTutorAttribution(
      'Lituus',
      'Split r^2 = a^2/theta into positive and negative polar branches across [0.1, 8*pi].'
    ),
  },
  {
    id: 'mactutor-rhodonea',
    name: 'Rhodonea (rose) Curves',
    category: 'mactutor-polar',
    description:
      'MacTutor Famous Curves: Rhodonea (rose) Curves. Odd integer k gives k petals.',
    expressions: ['r = a*sin(k*theta)'],
    defaultParams: { a: 4, k: 3 },
    previewBounds: { xMin: -4.08, xMax: 4.08, yMin: -4.5, yMax: 2.75 },
    attribution: makeMacTutorAttribution('Rhodonea'),
  },
  {
    id: 'mactutor-sinusoidal',
    name: 'Sinusoidal Spirals',
    category: 'mactutor-polar',
    description:
      'MacTutor Famous Curves: Sinusoidal Spirals. Solved for r with sign/abs so negative cos values stay real; p = 3 gives a trifolium.',
    expressions: ['r = a*sign(cos(p*theta))*abs(cos(p*theta))^(1/p)'],
    defaultParams: { a: 4, p: 3 },
    previewBounds: { xMin: -3.04, xMax: 4.52, yMin: -4.18, yMax: 4.18 },
    attribution: makeMacTutorAttribution(
      'Sinusoidal',
      'Solved r^p = a^p*cos(p*theta) for real r using sign/abs.'
    ),
  },
  {
    id: 'mactutor-spiral',
    name: 'Spiral of Archimedes',
    category: 'mactutor-polar',
    description:
      'MacTutor Famous Curves: Spiral of Archimedes. Plotted over θ ∈ [0, 6π] for three full turns.',
    expressions: ['r = a*theta'],
    tMinByRow: ['0'],
    tMaxByRow: ['6*pi'],
    defaultParams: { a: 0.6 },
    previewBounds: { xMin: -10, xMax: 12, yMin: -10.5, yMax: 9.5 },
    attribution: makeMacTutorAttribution('Spiral'),
  },

  // ---------------------------------------------------------------------------
  // Parametric Curves & Roulettes (11)
  // ---------------------------------------------------------------------------
  {
    id: 'mactutor-cycloid',
    name: 'Cycloid',
    category: 'mactutor-parametric',
    description:
      'MacTutor Famous Curves: Cycloid. Cusps sit on y = 0; plotted across t ∈ [-2π, 4π] for three arches.',
    expressions: ['(a*t - h*sin(t), a - h*cos(t))'],
    tMinByRow: ['-2*pi'],
    tMaxByRow: ['4*pi'],
    defaultParams: { a: 1, h: 1 },
    previewBounds: { xMin: -6.8, xMax: 13.1, yMin: -0.6, yMax: 2.6 },
    attribution: makeMacTutorAttribution('Cycloid'),
  },
  {
    id: 'mactutor-epicycloid',
    name: 'Epicycloid',
    category: 'mactutor-parametric',
    description:
      'MacTutor Famous Curves: Epicycloid. a/b = 3 gives 3 cusps, closing in 0..2π.',
    expressions: [
      '((a + b)*cos(t) - b*cos((a/b + 1)*t), (a + b)*sin(t) - b*sin((a/b + 1)*t))',
    ],
    defaultParams: { a: 3, b: 1 },
    previewBounds: { xMin: -5.72, xMax: 4.77, yMin: -5.52, yMax: 5.52 },
    attribution: makeMacTutorAttribution('Epicycloid'),
  },
  {
    id: 'mactutor-epitrochoid',
    name: 'Epitrochoid',
    category: 'mactutor-parametric',
    description:
      'MacTutor Famous Curves: Epitrochoid. a/b = 3 closes in 0..2π.',
    expressions: [
      '((a + b)*cos(t) - c*cos((a/b + 1)*t), (a + b)*sin(t) - c*sin((a/b + 1)*t))',
    ],
    defaultParams: { a: 3, b: 1, c: 1.8 },
    previewBounds: { xMin: -6.64, xMax: 5.6, yMin: -6.42, yMax: 6.42 },
    attribution: makeMacTutorAttribution('Epitrochoid'),
  },
  {
    id: 'mactutor-hypocycloid',
    name: 'Hypocycloid',
    category: 'mactutor-parametric',
    description:
      'MacTutor Famous Curves: Hypocycloid. a/b = 4 gives the astroid, closing in 0..2π.',
    expressions: [
      '((a - b)*cos(t) + b*cos((a/b - 1)*t), (a - b)*sin(t) - b*sin((a/b - 1)*t))',
    ],
    defaultParams: { a: 4, b: 1 },
    previewBounds: { xMin: -4.64, xMax: 4.64, yMin: -4.64, yMax: 4.64 },
    attribution: makeMacTutorAttribution('Hypocycloid'),
  },
  {
    id: 'mactutor-hypotrochoid',
    name: 'Hypotrochoid',
    category: 'mactutor-parametric',
    description: 'MacTutor Famous Curves: Hypotrochoid.',
    expressions: [
      '((a - b)*cos(t) + c*cos((a/b - 1)*t), (a - b)*sin(t) - c*sin((a/b - 1)*t))',
    ],
    defaultParams: { a: 4, b: 1, c: 2 },
    previewBounds: { xMin: -5.8, xMax: 5.8, yMin: -5.8, yMax: 5.8 },
    attribution: makeMacTutorAttribution('Hypotrochoid'),
  },
  {
    id: 'mactutor-involute',
    name: 'Involute of a Circle',
    category: 'mactutor-parametric',
    description:
      'MacTutor Famous Curves: Involute of a Circle. Plotted across t ∈ [0, 4π] for two unwinding turns.',
    expressions: ['(a*(cos(t) + t*sin(t)), a*(sin(t) - t*cos(t)))'],
    tMinByRow: ['0'],
    tMaxByRow: ['4*pi'],
    defaultParams: { a: 0.6 },
    previewBounds: { xMin: -6.8, xMax: 8.2, yMin: -8.2, yMax: 6.2 },
    attribution: makeMacTutorAttribution('Involute'),
  },
  {
    id: 'mactutor-lissajous',
    name: 'Lissajous Curves',
    category: 'mactutor-parametric',
    description:
      'MacTutor Famous Curves: Lissajous Curves. c is the phase here (MacTutor notation).',
    expressions: ['(a*sin(n*t + c), b*sin(t))'],
    defaultParams: { a: 4, b: 3, n: 3, c: 0 },
    previewBounds: { xMin: -4.64, xMax: 4.64, yMin: -3.48, yMax: 3.48 },
    attribution: makeMacTutorAttribution('Lissajous'),
  },
  {
    id: 'mactutor-nephroid',
    name: 'Nephroid',
    category: 'mactutor-parametric',
    description: 'MacTutor Famous Curves: Nephroid.',
    expressions: ['(a*(3*cos(t) - cos(3*t)), a*(3*sin(t) - sin(3*t)))'],
    defaultParams: { a: 1.2 },
    previewBounds: { xMin: -3.94, xMax: 3.94, yMin: -5.57, yMax: 5.57 },
    attribution: makeMacTutorAttribution('Nephroid'),
  },
  {
    id: 'mactutor-plateau',
    name: 'Plateau Curves',
    category: 'mactutor-parametric',
    description:
      'MacTutor Famous Curves: Plateau Curves. MacTutor example m = 5, n = 3.',
    expressions: [
      '(a*sin((m + n)*t)/sin((m - n)*t), 2*a*sin(m*t)*sin(n*t)/sin((m - n)*t))',
    ],
    defaultParams: { a: 1, m: 5, n: 3 },
    previewBounds: { xMin: -3.97, xMax: 4.59, yMin: -6.88, yMax: 6.88 },
    attribution: makeMacTutorAttribution('Plateau'),
  },
  {
    id: 'mactutor-talbots',
    name: "Talbot's Curve",
    category: 'mactutor-parametric',
    description:
      "MacTutor Famous Curves: Talbot's Curve. f^2 > a^2/2 gives four cusps and two nodes.",
    expressions: [
      '((a^2 + f^2*sin(t)^2)*cos(t)/a, (a^2 - 2*f^2 + f^2*sin(t)^2)*sin(t)/b)',
    ],
    defaultParams: { a: 4, b: 2.5, f: 3 },
    previewBounds: { xMin: -4.65, xMax: 4.65, yMin: -3.25, yMax: 3.25 },
    attribution: makeMacTutorAttribution('Talbots'),
  },
  {
    id: 'mactutor-tractrix',
    name: 'Tractrix',
    category: 'mactutor-parametric',
    description:
      'MacTutor Famous Curves: Tractrix. Scaled by a (MacTutor uses a = 1) and plotted over t ∈ [-4, 4] to show both symmetric branches.',
    expressions: ['(a/cosh(t), a*(t - tanh(t)))'],
    tMinByRow: ['-4'],
    tMaxByRow: ['4'],
    defaultParams: { a: 2 },
    previewBounds: { xMin: -0.25, xMax: 2.35, yMin: -6.48, yMax: 6.48 },
    attribution: makeMacTutorAttribution(
      'Tractrix',
      'Scaled by a for viewport visibility and plotted across t in [-4, 4] for both branches.'
    ),
  },
];
