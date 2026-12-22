/**
 * Rewrites Nivalis sum/prod/diff syntax into internal helper calls before
 * mathjs parsing. Pure: no React, DOM, Canvas, or app imports.
 */

const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const INTERNAL_NAMES = new Set(['__gsum', '__gprod', '__gdiff']);

export interface RewriteResult {
  text: string;
  error: string | null;
}

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_]/.test(ch);
}

function isIdentPart(ch: string): boolean {
  return /[A-Za-z0-9_]/.test(ch);
}

function skipWs(src: string, i: number): number {
  while (i < src.length && (src[i] === ' ' || src[i] === '\t' || src[i] === '\n' || src[i] === '\r')) {
    i++;
  }
  return i;
}

function matchBalanced(src: string, openIdx: number, open: string, close: string): number {
  let depth = 0;
  for (let i = openIdx; i < src.length; i++) {
    const ch = src[i];
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevelComma(src: string): string[] | null {
  const parts: string[] = [];
  let start = 0;
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '(') paren++;
    else if (ch === ')') paren--;
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket--;
    else if (ch === '{') brace++;
    else if (ch === '}') brace--;
    else if (ch === ',' && paren === 0 && bracket === 0 && brace === 0) {
      parts.push(src.slice(start, i).trim());
      start = i + 1;
    }
    if (paren < 0 || bracket < 0 || brace < 0) return null;
  }
  parts.push(src.slice(start).trim());
  return parts;
}

function rewriteIndexedCall(
  kind: 'sum' | 'prod',
  inner: string,
  bracketBody: string | null
): RewriteResult {
  const helper = kind === 'sum' ? '__gsum' : '__gprod';
  if (bracketBody !== null) {
    const parts = splitTopLevelComma(inner);
    if (!parts || parts.length !== 2) {
      return { text: '', error: `${kind} bounds must be ${kind}(index=lo, hi)[expr]` };
    }
    const assign = parts[0];
    const eq = assign.indexOf('=');
    if (eq < 0) {
      return { text: '', error: `${kind} index must use ${kind}(k=lo, hi)[expr]` };
    }
    const index = assign.slice(0, eq).trim();
    const lo = assign.slice(eq + 1).trim();
    const hi = parts[1];
    if (!IDENT_RE.test(index) || !lo || !hi || !bracketBody.trim()) {
      return { text: '', error: `Invalid ${kind} expression` };
    }
    const body = rewriteGraphSyntax(bracketBody);
    if (body.error !== null) return body;
    const loR = rewriteGraphSyntax(lo);
    if (loR.error !== null) return loR;
    const hiR = rewriteGraphSyntax(hi);
    if (hiR.error !== null) return hiR;
    return {
      text: `${helper}(${loR.text}, ${hiR.text}, ${index}, ${body.text})`,
      error: null,
    };
  }

  const parts = splitTopLevelComma(inner);
  if (!parts) return { text: '', error: `Invalid ${kind} expression` };
  if (parts.length === 3 && parts[0].includes('=')) {
    const eq = parts[0].indexOf('=');
    const index = parts[0].slice(0, eq).trim();
    const lo = parts[0].slice(eq + 1).trim();
    if (!IDENT_RE.test(index) || !lo || !parts[1] || !parts[2]) {
      return { text: '', error: `Invalid ${kind} expression` };
    }
    const body = rewriteGraphSyntax(parts[2]);
    if (body.error !== null) return body;
    const loR = rewriteGraphSyntax(lo);
    if (loR.error !== null) return loR;
    const hiR = rewriteGraphSyntax(parts[1]);
    if (hiR.error !== null) return hiR;
    return {
      text: `${helper}(${loR.text}, ${hiR.text}, ${index}, ${body.text})`,
      error: null,
    };
  }

  // Existing mathjs array/variadic sum/prod stays unchanged, but nested
  // indexed forms inside arguments still need rewriting.
  const rewrittenParts: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = rewriteGraphSyntax(parts[i]);
    if (part.error !== null) return part;
    rewrittenParts.push(part.text);
  }
  return { text: `${kind}(${rewrittenParts.join(', ')})`, error: null };
}

function rewriteDiffCall(
  order: number,
  inner: string,
  bracketBody: string | null
): RewriteResult {
  if (order < 0 || order > 5) {
    return { text: '', error: 'Derivative order must be between 0 and 5' };
  }
  if (bracketBody !== null) {
    const variable = inner.trim();
    if (!IDENT_RE.test(variable) || !bracketBody.trim()) {
      return { text: '', error: 'diff variable must be a symbol' };
    }
    const body = rewriteGraphSyntax(bracketBody);
    if (body.error !== null) return body;
    return { text: `__gdiff(${variable}, ${order}, ${body.text})`, error: null };
  }

  const parts = splitTopLevelComma(inner);
  if (!parts || (parts.length !== 2 && parts.length !== 3)) {
    return { text: '', error: 'Invalid diff expression' };
  }
  const variable = parts[1].trim();
  if (!IDENT_RE.test(variable)) {
    return { text: '', error: 'diff variable must be a symbol' };
  }
  let useOrder = order;
  if (parts.length === 3) {
    const parsed = Number(parts[2]);
    if (!Number.isInteger(parsed)) {
      return { text: '', error: 'Derivative order must be between 0 and 5' };
    }
    useOrder = parsed;
  }
  if (useOrder < 0 || useOrder > 5) {
    return { text: '', error: 'Derivative order must be between 0 and 5' };
  }
  const body = rewriteGraphSyntax(parts[0]);
  if (body.error !== null) return body;
  return { text: `__gdiff(${variable}, ${useOrder}, ${body.text})`, error: null };
}

/**
 * Converts Nivalis/comma sum, prod, and diff forms into internal helper calls.
 * Existing mathjs `sum(1, 2, 3)` is left intact.
 */
export function rewriteGraphSyntax(src: string): RewriteResult {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (!isIdentStart(ch)) {
      out += ch;
      i++;
      continue;
    }
    let j = i + 1;
    while (j < src.length && isIdentPart(src[j])) j++;
    const name = src.slice(i, j);
    if (INTERNAL_NAMES.has(name)) {
      return { text: '', error: `'${name}' is reserved` };
    }

    const afterName = skipWs(src, j);
    const diffOrder =
      name === 'diff' ? 1 : /^diff([0-5])$/.exec(name) ? Number(name.slice(4)) : null;
    const isSum = name === 'sum' || name === 'prod';
    if ((isSum || diffOrder !== null) && src[afterName] === '(') {
      const close = matchBalanced(src, afterName, '(', ')');
      if (close < 0) {
        return { text: '', error: 'Parenthesis ) expected' };
      }
      const inner = src.slice(afterName + 1, close);
      const afterClose = skipWs(src, close + 1);
      let bracketBody: string | null = null;
      let end = close + 1;
      if (src[afterClose] === '[') {
        const closeB = matchBalanced(src, afterClose, '[', ']');
        if (closeB < 0) {
          return { text: '', error: 'Parenthesis ] expected' };
        }
        bracketBody = src.slice(afterClose + 1, closeB);
        end = closeB + 1;
      }

      let rewritten: RewriteResult;
      if (isSum) {
        rewritten = rewriteIndexedCall(name as 'sum' | 'prod', inner, bracketBody);
      } else if (bracketBody !== null || splitTopLevelComma(inner)?.length !== 1) {
        rewritten = rewriteDiffCall(diffOrder ?? 1, inner, bracketBody);
      } else {
        // Bare diff(expr) is not a supported form; leave mathjs to report it
        // unless it is clearly a comma/bracket derivative.
        rewritten = { text: src.slice(i, end), error: null };
      }
      if (rewritten.error !== null) return rewritten;
      out += rewritten.text;
      i = end;
      continue;
    }

    out += name;
    i = j;
  }
  return { text: out, error: null };
}

export const SUM_PROD_ITERATION_CAP = 500;
export const SUM_PROD_SAMPLE_BUDGET = 2000;

const GREEK_IDENTIFIER_NAMES = new Set<string>([
  'alpha',
  'beta',
  'gamma',
  'delta',
  'epsilon',
  'zeta',
  'eta',
  'theta',
  'iota',
  'kappa',
  'lambda',
  'mu',
  'nu',
  'xi',
  'omicron',
  'pi',
  'rho',
  'sigma',
  'tau',
  'upsilon',
  'phi',
  'chi',
  'psi',
  'omega',
]);

const ALPHA_ONLY_RE = /^[A-Za-z]+$/;

export interface ImplicitMulOptions {
  /** Row-local bound variables (e.g. union index `k`, function params, `sum`/`prod` index). */
  boundVars?: ReadonlySet<string>;
  /** Sheet-defined constant/function names that must stay intact when matched whole. */
  definedNames?: ReadonlySet<string>;
  /** Whether `x` and `y` are active coordinate variables (default true). */
  allowCoords?: boolean;
  /** Whether `t` and `theta` are active curve parameters (parametric/polar/tuples/geometry). */
  allowCurveParams?: boolean;
  /** Returns true if `name` is a built-in constant, function, or reserved symbol. */
  isBuiltinIdentifier(name: string): boolean;
  /** Returns true if `name` is a built-in function name (length >= 2). */
  isBuiltinFunction(name: string): boolean;
}

/**
 * Partitions `src` completely into >= `minParts` tokens from `atoms`, preferring
 * longer atoms at each step. Returns null if no exact partition exists.
 */
function partitionIntoAtoms(
  src: string,
  atoms: readonly string[],
  minParts: number
): string[] | null {
  const n = src.length;
  const memo = new Map<number, string[] | null>();

  const dfs = (pos: number): string[] | null => {
    if (pos === n) return [];
    if (memo.has(pos)) return memo.get(pos)!;
    for (let i = 0; i < atoms.length; i++) {
      const atom = atoms[i];
      if (atom.length === 0 || pos + atom.length > n) continue;
      if (src.startsWith(atom, pos)) {
        const rest = dfs(pos + atom.length);
        if (rest !== null) {
          const res = [atom, ...rest];
          memo.set(pos, res);
          return res;
        }
      }
    }
    memo.set(pos, null);
    return null;
  };

  const parts = dfs(0);
  if (!parts || parts.length < minParts) return null;
  return parts;
}

function splitJuxtaposedIdentifier(
  ident: string,
  isCall: boolean,
  opts: ImplicitMulOptions
): string[] | null {
  if (ident.length < 2) return null;
  if (opts.boundVars?.has(ident)) return null;
  if (opts.definedNames?.has(ident)) return null;
  if (opts.isBuiltinIdentifier(ident)) return null;
  if (GREEK_IDENTIFIER_NAMES.has(ident.toLowerCase())) return null;

  const allowCoords = opts.allowCoords !== false;
  const allowCurveParams = opts.allowCurveParams === true;
  const boundVars = opts.boundVars;

  // Function-call position (e.g. `ksin(x)`, `xsin(x)`, `kxcos(x)`):
  // Only split when a known prefix of bound/coordinate/curve atoms precedes a
  // known built-in function of length >= 2. Unknown function calls like `bogusFn(x)`
  // remain intact so they report the expected undefined-function error.
  if (isCall) {
    const prefixSet = new Set<string>();
    if (boundVars) boundVars.forEach((v) => prefixSet.add(v));
    if (allowCoords) {
      prefixSet.add('x');
      prefixSet.add('y');
    }
    if (allowCurveParams) {
      prefixSet.add('t');
      prefixSet.add('theta');
    }
    if (prefixSet.size === 0) return null;
    const prefixAtoms = Array.from(prefixSet).sort((a, b) => b.length - a.length);
    for (let splitAt = 1; splitAt <= ident.length - 2; splitAt++) {
      const fnSuffix = ident.slice(splitAt);
      if (!opts.isBuiltinFunction(fnSuffix)) continue;
      const prefixParts = partitionIntoAtoms(ident.slice(0, splitAt), prefixAtoms, 1);
      if (prefixParts) {
        return [...prefixParts, fnSuffix];
      }
    }
    return null;
  }

  // Tier 1: Exact partition into known active variables/constants
  // (e.g. `kx`, `xk`, `kxy`, `xy`, `kt`, `ktheta`, `kpi`, `mx` when `m` is defined).
  const coreAtomSet = new Set<string>(['pi', 'tau', 'phi', 'theta']);
  if (boundVars) boundVars.forEach((v) => coreAtomSet.add(v));
  if (allowCoords) {
    coreAtomSet.add('x');
    coreAtomSet.add('y');
  }
  if (allowCurveParams || (boundVars && boundVars.size > 0)) {
    coreAtomSet.add('t');
  }

  const exactAtomSet = new Set<string>(coreAtomSet);
  if (opts.definedNames) {
    opts.definedNames.forEach((name) => {
      if (name.length === 1 && ALPHA_ONLY_RE.test(name)) {
        exactAtomSet.add(name);
      }
    });
  }

  const exactAtoms = Array.from(exactAtomSet).sort((a, b) => b.length - a.length);
  const exactParts = partitionIntoAtoms(ident, exactAtoms, 2);
  if (exactParts && exactParts.some((part) => coreAtomSet.has(part))) {
    return exactParts;
  }

  // Never split subscripted/numbered names (e.g. `x0`, `k1`, `a_1`, `v_x`) beyond Tier 1.
  if (!ALPHA_ONLY_RE.test(ident)) return null;

  // Tier 2a: Single-letter coefficient + `theta` (e.g. `ntheta`, `atheta`, `ktheta`).
  if (ident.length === 6 && ident.endsWith('theta')) {
    return [ident[0], 'theta'];
  }

  const strongSingles = new Set<string>();
  if (boundVars) {
    boundVars.forEach((v) => {
      if (v.length === 1) strongSingles.add(v);
    });
  }
  if (allowCoords) {
    strongSingles.add('x');
    strongSingles.add('y');
  }
  if (allowCurveParams) {
    strongSingles.add('t');
  }
  if (strongSingles.size === 0) return null;

  // Tier 2b: 2-letter juxtaposition with an active coordinate, curve param, or bound index
  // (e.g. `kx`, `mx`, `ax`, `bx`, `ky`, `xk`, `ka`, `at` in parametric).
  if (ident.length === 2) {
    if (strongSingles.has(ident[0]) || strongSingles.has(ident[1])) {
      return [ident[0], ident[1]];
    }
    return null;
  }

  // Tier 2c: 3-letter juxtaposition where at least 2 letters are active atoms
  // (e.g. `akx`, `kax`, `axy`, `xay`), avoiding false positives on 3-letter words like `box`/`ray`.
  if (ident.length === 3) {
    const strongCount =
      (strongSingles.has(ident[0]) ? 1 : 0) +
      (strongSingles.has(ident[1]) ? 1 : 0) +
      (strongSingles.has(ident[2]) ? 1 : 0);
    if (strongCount >= 2) {
      return [ident[0], ident[1], ident[2]];
    }
  }

  return null;
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

/**
 * Expands juxtaposed algebraic identifiers such as `kx`, `mx`, `xy`, `sin(kx)`,
 * `ksin(x)`, and `cos(kt)` into space-separated implicit multiplication (`k x`,
 * `m x`, `x y`, `sin(k x)`, `k sin(x)`, `cos(k t)`) before mathjs parses the
 * expression, preserving operator precedence (`kx^2` -> `k * (x^2)`) and leaving
 * built-ins, Greek names, defined variables, and subscripted identifiers intact.
 */
export function expandImplicitMultiplication(
  src: string,
  opts: ImplicitMulOptions
): string {
  let out = '';
  let i = 0;

  while (i < src.length) {
    const ch = src[i];

    // Consume numeric literals (including decimals and scientific notation like `1e-3`)
    // intact so `e` / `E` inside an exponent is never treated as an identifier.
    if (isDigit(ch) || (ch === '.' && i + 1 < src.length && isDigit(src[i + 1]))) {
      let j = i;
      while (j < src.length && isDigit(src[j])) j++;
      if (j < src.length && src[j] === '.') {
        j++;
        while (j < src.length && isDigit(src[j])) j++;
      }
      if (j < src.length && (src[j] === 'e' || src[j] === 'E')) {
        let expEnd = j + 1;
        if (expEnd < src.length && (src[expEnd] === '+' || src[expEnd] === '-')) {
          expEnd++;
        }
        if (expEnd < src.length && isDigit(src[expEnd])) {
          while (expEnd < src.length && isDigit(src[expEnd])) expEnd++;
          j = expEnd;
        }
      }
      out += src.slice(i, j);
      i = j;
      continue;
    }

    if (!isIdentStart(ch)) {
      out += ch;
      i++;
      continue;
    }

    let j = i + 1;
    while (j < src.length && isIdentPart(src[j])) j++;
    const name = src.slice(i, j);
    const afterName = skipWs(src, j);

    // Handle rewritten internal helpers so index/diff variable arguments are preserved
    // and local sum/prod indices are added to `boundVars` inside the body.
    if (
      (name === '__gsum' || name === '__gprod' || name === '__gdiff') &&
      src[afterName] === '('
    ) {
      const close = matchBalanced(src, afterName, '(', ')');
      if (close > afterName) {
        const inner = src.slice(afterName + 1, close);
        const parts = splitTopLevelComma(inner);
        if (parts) {
          if ((name === '__gsum' || name === '__gprod') && parts.length === 4) {
            const lo = expandImplicitMultiplication(parts[0], opts);
            const hi = expandImplicitMultiplication(parts[1], opts);
            const idx = parts[2].trim();
            const innerBound = new Set<string>(opts.boundVars);
            if (IDENT_RE.test(idx)) innerBound.add(idx);
            const body = expandImplicitMultiplication(parts[3], {
              ...opts,
              boundVars: innerBound,
            });
            out += `${name}(${lo}, ${hi}, ${idx}, ${body})`;
            i = close + 1;
            continue;
          }
          if (name === '__gdiff' && parts.length === 3) {
            const variable = parts[0].trim();
            const order = parts[1].trim();
            const body = expandImplicitMultiplication(parts[2], opts);
            out += `${name}(${variable}, ${order}, ${body})`;
            i = close + 1;
            continue;
          }
        }
      }
    }

    const isCall = src[afterName] === '(';
    const split = splitJuxtaposedIdentifier(name, isCall, opts);
    out += split ? split.join(' ') : name;
    i = j;
  }

  return out;
}

