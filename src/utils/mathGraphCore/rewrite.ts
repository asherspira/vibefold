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
