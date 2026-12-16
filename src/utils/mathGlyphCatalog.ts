import type { MatrixEquationPresetId } from './catastropheEquations';

export type GlyphCategoryId =
  | 'all'
  | 'greek-lower'
  | 'greek-upper'
  | 'calculus'
  | 'algebra'
  | 'relations'
  | 'geometry';

export interface GlyphCategoryMeta {
  id: GlyphCategoryId;
  label: string;
  shortLabel: string;
}

export interface MathGlyphEntry {
  char: string;
  name: string;
  category: Exclude<GlyphCategoryId, 'all'>;
  codePoint: string;
  keywords: string;
  defaultPreset: MatrixEquationPresetId;
}

export const GLYPH_CATEGORIES: readonly GlyphCategoryMeta[] = [
  { id: 'all', label: 'All Glyphs', shortLabel: 'All' },
  { id: 'greek-lower', label: 'Greek Lowercase', shortLabel: 'α–ω' },
  { id: 'greek-upper', label: 'Greek Uppercase', shortLabel: 'Γ–Ω' },
  { id: 'calculus', label: 'Calculus & Operators', shortLabel: '∂∇' },
  { id: 'algebra', label: 'Algebra & Sets', shortLabel: 'ℝ⊗' },
  { id: 'relations', label: 'Relations & Arrows', shortLabel: '→≈' },
  { id: 'geometry', label: 'Logic & Geometry', shortLabel: '∀◇' },
];

export function formatGlyphCodePoint(char: string): string {
  const cp = char.codePointAt(0);
  if (cp === undefined) return '';
  return `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
}

function g(
  char: string,
  name: string,
  category: Exclude<GlyphCategoryId, 'all'>,
  keywords: string,
  defaultPreset: MatrixEquationPresetId
): MathGlyphEntry {
  return {
    char,
    name,
    category,
    codePoint: formatGlyphCodePoint(char),
    keywords,
    defaultPreset,
  };
}

export const MATH_GLYPH_CATALOG: readonly MathGlyphEntry[] = [
  // Greek Lowercase
  g('α', 'Alpha', 'greek-lower', 'alpha angle', 'vortex'),
  g('β', 'Beta', 'greek-lower', 'beta bifurcation', 'nonlinear-fold'),
  g('γ', 'Gamma', 'greek-lower', 'gamma curve geodesic', 'spiral-sink'),
  g('δ', 'Delta', 'greek-lower', 'delta variation differential', 'nonlinear-fold'),
  g('ε', 'Epsilon', 'greek-lower', 'epsilon perturbation small', 'saddle'),
  g('ζ', 'Zeta', 'greek-lower', 'zeta damping', 'spiral-sink'),
  g('η', 'Eta', 'greek-lower', 'eta metric efficiency', 'projective-flow'),
  g('θ', 'Theta', 'greek-lower', 'theta angle rotation', 'vortex'),
  g('ι', 'Iota', 'greek-lower', 'iota inclusion', 'projective-flow'),
  g('κ', 'Kappa', 'greek-lower', 'kappa curvature', 'nonlinear-fold'),
  g('λ', 'Lambda', 'greek-lower', 'lambda eigenvalue wavelength', 'saddle'),
  g('μ', 'Mu', 'greek-lower', 'mu parameter measure', 'nonlinear-fold'),
  g('ν', 'Nu', 'greek-lower', 'nu frequency', 'cosine-wave'),
  g('ξ', 'Xi', 'greek-lower', 'xi coordinate', 'cosine-wave'),
  g('ο', 'Omicron', 'greek-lower', 'omicron', 'vortex'),
  g('π', 'Pi', 'greek-lower', 'pi circle harmonic', 'cosine-wave'),
  g('ρ', 'Rho', 'greek-lower', 'rho radius density', 'spiral-sink'),
  g('σ', 'Sigma', 'greek-lower', 'sigma stress deviation', 'saddle'),
  g('τ', 'Tau', 'greek-lower', 'tau torsion period', 'vortex'),
  g('υ', 'Upsilon', 'greek-lower', 'upsilon', 'nonlinear-fold'),
  g('φ', 'Phi', 'greek-lower', 'phi phase golden potential', 'spiral-sink'),
  g('χ', 'Chi', 'greek-lower', 'chi characteristic euler', 'saddle'),
  g('ψ', 'Psi', 'greek-lower', 'psi wave stream function', 'cosine-wave'),
  g('ω', 'Omega', 'greek-lower', 'omega angular velocity vorticity', 'vortex'),
  g('ϑ', 'Theta Symbol', 'greek-lower', 'vartheta angle', 'vortex'),
  g('ϕ', 'Phi Symbol', 'greek-lower', 'varphi potential', 'spiral-sink'),
  g('ϖ', 'Pi Symbol', 'greek-lower', 'varpi', 'cosine-wave'),
  g('ϱ', 'Rho Symbol', 'greek-lower', 'varrho', 'spiral-sink'),

  // Greek Uppercase
  g('Γ', 'Capital Gamma', 'greek-upper', 'gamma christoffel symbol', 'projective-flow'),
  g('Δ', 'Capital Delta', 'greek-upper', 'delta laplacian change discriminant', 'nonlinear-fold'),
  g('Θ', 'Capital Theta', 'greek-upper', 'theta angle bound', 'vortex'),
  g('Λ', 'Capital Lambda', 'greek-upper', 'lambda diagonal eigenvalue matrix', 'saddle'),
  g('Ξ', 'Capital Xi', 'greek-upper', 'xi cascade', 'cosine-wave'),
  g('Π', 'Capital Pi', 'greek-upper', 'pi product projection', 'projective-flow'),
  g('Σ', 'Capital Sigma', 'greek-upper', 'sigma sum covariance', 'nonlinear-fold'),
  g('Υ', 'Capital Upsilon', 'greek-upper', 'upsilon', 'saddle'),
  g('Φ', 'Capital Phi', 'greek-upper', 'phi flow diffeomorphism', 'spiral-sink'),
  g('Ψ', 'Capital Psi', 'greek-upper', 'psi streamfield wavefunction', 'cosine-wave'),
  g('Ω', 'Capital Omega', 'greek-upper', 'omega domain rotation manifold', 'vortex'),

  // Calculus & Operators
  g('∂', 'Partial Derivative', 'calculus', 'partial diff derivative boundary', 'nonlinear-fold'),
  g('∇', 'Nabla / Gradient', 'calculus', 'nabla del grad divergence curl', 'nonlinear-fold'),
  g('∫', 'Integral', 'calculus', 'integral integrate flow', 'spiral-sink'),
  g('∬', 'Double Integral', 'calculus', 'double integral surface', 'spiral-sink'),
  g('∭', 'Triple Integral', 'calculus', 'triple integral volume', 'spiral-sink'),
  g('∮', 'Contour Integral', 'calculus', 'contour loop circulation', 'vortex'),
  g('∑', 'N-ary Summation', 'calculus', 'sum sigma series', 'cosine-wave'),
  g('∏', 'N-ary Product', 'calculus', 'prod pi product', 'projective-flow'),
  g('√', 'Square Root', 'calculus', 'sqrt radical root', 'nonlinear-fold'),
  g('∛', 'Cube Root', 'calculus', 'cbrt cubic fold', 'nonlinear-fold'),
  g('∞', 'Infinity', 'calculus', 'infinity limit horizon', 'projective-flow'),
  g('ℏ', 'Reduced Planck', 'calculus', 'hbar quantum', 'cosine-wave'),
  g('ℓ', 'Script Small L', 'calculus', 'ell length arc', 'spiral-sink'),
  g('′', 'Prime', 'calculus', 'prime derivative', 'nonlinear-fold'),
  g('″', 'Double Prime', 'calculus', 'second derivative acceleration', 'saddle'),
  g('∘', 'Ring Composition', 'calculus', 'compose circle operator', 'vortex'),

  // Algebra, Matrices & Sets
  g('ℝ', 'Real Numbers', 'algebra', 'real R field plane', 'projective-flow'),
  g('ℂ', 'Complex Numbers', 'algebra', 'complex C imaginary plane', 'spiral-sink'),
  g('ℤ', 'Integers', 'algebra', 'integer Z lattice', 'cosine-wave'),
  g('ℕ', 'Natural Numbers', 'algebra', 'natural N', 'projective-flow'),
  g('ℚ', 'Rational Numbers', 'algebra', 'rational Q quotient', 'projective-flow'),
  g('ℍ', 'Quaternions', 'algebra', 'quaternion H rotation', 'vortex'),
  g('ℙ', 'Projective Space', 'algebra', 'projective P homography pga', 'projective-flow'),
  g('∅', 'Empty Set', 'algebra', 'empty null void zero', 'saddle'),
  g('∈', 'Element Of', 'algebra', 'in element member', 'projective-flow'),
  g('∉', 'Not Element Of', 'algebra', 'notin complement', 'saddle'),
  g('⊂', 'Subset Of', 'algebra', 'subset contained', 'spiral-sink'),
  g('⊃', 'Superset Of', 'algebra', 'superset contains', 'spiral-sink'),
  g('⊆', 'Subset or Equal', 'algebra', 'subseteq', 'spiral-sink'),
  g('⊇', 'Superset or Equal', 'algebra', 'supseteq', 'spiral-sink'),
  g('∪', 'Union', 'algebra', 'cup union join', 'nonlinear-fold'),
  g('∩', 'Intersection', 'algebra', 'cap intersection meet', 'saddle'),
  g('⊕', 'Direct Sum', 'algebra', 'oplus xor direct sum', 'saddle'),
  g('⊗', 'Tensor Product', 'algebra', 'otimes tensor outer product', 'saddle'),
  g('⊙', 'Circled Dot', 'algebra', 'odot hadamard center', 'vortex'),
  g('∧', 'Wedge / Exterior', 'algebra', 'wedge exterior bivector pga and', 'vortex'),
  g('∨', 'Vee / Regressive', 'algebra', 'vee regressive join pga or', 'projective-flow'),
  g('⊥', 'Perpendicular', 'algebra', 'perp orthogonal normal', 'saddle'),
  g('∥', 'Parallel', 'algebra', 'parallel shear', 'projective-flow'),
  g('∝', 'Proportional To', 'algebra', 'propto scale', 'projective-flow'),

  // Relations & Arrows
  g('≠', 'Not Equal', 'relations', 'neq different', 'saddle'),
  g('≈', 'Almost Equal', 'relations', 'approx wave harmonic', 'cosine-wave'),
  g('≡', 'Identical To', 'relations', 'equiv congruent modulus', 'cosine-wave'),
  g('≅', 'Approximately Equal', 'relations', 'cong isomorphic', 'projective-flow'),
  g('≤', 'Less Than or Equal', 'relations', 'leq', 'nonlinear-fold'),
  g('≥', 'Greater Than or Equal', 'relations', 'geq', 'nonlinear-fold'),
  g('≪', 'Much Less Than', 'relations', 'll scale', 'spiral-sink'),
  g('≫', 'Much Greater Than', 'relations', 'gg scale', 'projective-flow'),
  g('±', 'Plus-Minus', 'relations', 'pm bifurcation branches', 'saddle'),
  g('∓', 'Minus-Plus', 'relations', 'mp conjugate', 'saddle'),
  g('×', 'Multiplication / Cross', 'relations', 'times cross product', 'vortex'),
  g('÷', 'Division', 'relations', 'div quotient', 'projective-flow'),
  g('→', 'Right Arrow', 'relations', 'to map vector flow', 'projective-flow'),
  g('←', 'Left Arrow', 'relations', 'from inverse', 'projective-flow'),
  g('↔', 'Left-Right Arrow', 'relations', 'leftrightarrow bijection', 'saddle'),
  g('⇒', 'Double Right Arrow', 'relations', 'implies map', 'projective-flow'),
  g('⇐', 'Double Left Arrow', 'relations', 'impliedby', 'projective-flow'),
  g('⇔', 'Double Bidirectional', 'relations', 'iff equivalence', 'saddle'),
  g('↦', 'Maps To', 'relations', 'mapsto function transform', 'projective-flow'),
  g('↗', 'North-East Arrow', 'relations', 'nearrow eigen ray', 'saddle'),
  g('↘', 'South-East Arrow', 'relations', 'searrow descent', 'spiral-sink'),
  g('↺', 'Counterclockwise Loop', 'relations', 'ccw vortex curl rotation', 'vortex'),
  g('↻', 'Clockwise Loop', 'relations', 'cw vortex curl rotation', 'vortex'),
  g('∿', 'Sine Wave', 'relations', 'sine wave harmonic cosine', 'cosine-wave'),

  // Logic & Geometry
  g('∀', 'For All', 'geometry', 'forall universal quantifier', 'projective-flow'),
  g('∃', 'There Exists', 'geometry', 'exists existential root', 'nonlinear-fold'),
  g('¬', 'Logical Not', 'geometry', 'neg not negation', 'saddle'),
  g('⊢', 'Turnstile', 'geometry', 'vdash entails', 'projective-flow'),
  g('⊨', 'Double Turnstile', 'geometry', 'models satisfies', 'projective-flow'),
  g('∴', 'Therefore', 'geometry', 'therefore', 'nonlinear-fold'),
  g('∵', 'Because', 'geometry', 'because', 'nonlinear-fold'),
  g('∠', 'Angle', 'geometry', 'angle rotation', 'vortex'),
  g('∡', 'Measured Angle', 'geometry', 'measured angle arc', 'vortex'),
  g('△', 'Triangle Up', 'geometry', 'triangle simplex', 'nonlinear-fold'),
  g('▽', 'Triangle Down', 'geometry', 'nabla triangle', 'nonlinear-fold'),
  g('◇', 'Diamond', 'geometry', 'diamond saddle rhombus', 'saddle'),
  g('◈', 'Framed Diamond', 'geometry', 'diamond focus', 'saddle'),
  g('○', 'Circle', 'geometry', 'circle orbit ring', 'vortex'),
  g('◎', 'Concentric Circles', 'geometry', 'bullseye rings modulus sdf', 'spiral-sink'),
  g('◉', 'Fisheye', 'geometry', 'fisheye center attractor', 'spiral-sink'),
  g('★', 'Star', 'geometry', 'star focus singularity', 'nonlinear-fold'),
  g('✦', 'Four-Point Star', 'geometry', 'sparkle saddle cusp', 'saddle'),
  g('⌖', 'Position Indicator', 'geometry', 'reticle origin anchor', 'projective-flow'),
  g('⌘', 'Looped Square', 'geometry', 'command knot topology', 'vortex'),
  g('⋈', 'Bowtie', 'geometry', 'bowtie saddle pinch', 'saddle'),
  g('ƒ', 'Function Hook F', 'geometry', 'function map f', 'nonlinear-fold'),
];

export function filterGlyphCatalog(
  query: string,
  category: GlyphCategoryId
): MathGlyphEntry[] {
  const q = query.trim().toLowerCase();
  return MATH_GLYPH_CATALOG.filter((entry) => {
    if (category !== 'all' && entry.category !== category) return false;
    if (!q) return true;
    return (
      entry.char.toLowerCase().includes(q) ||
      entry.name.toLowerCase().includes(q) ||
      entry.keywords.toLowerCase().includes(q) ||
      entry.codePoint.toLowerCase().includes(q)
    );
  });
}
