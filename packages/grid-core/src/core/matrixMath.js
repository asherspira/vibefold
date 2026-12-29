// @ts-check

import { cleanFloat, formatCleanNumber } from './numberFormat.js';
import { MIXED, isMixed } from './symbols.js';

/**
 * @typedef {number | string | typeof MIXED} MatrixCellValue
 * @typedef {MatrixCellValue[][]} MatrixData
 * @typedef {{ text: string, colStart: number, colEnd: number }} RowToken
 */

/**
 * Normalizes line endings, non-breaking spaces, and Unicode minus/en-dash characters.
 * Ported directly from VibeFold's tested `textBlock.ts`.
 * @param {string} raw
 * @returns {string}
 */
export function normalizeMatrixTextInput(raw) {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2212\u2013]/g, '-');
}

/**
 * Splits a single matrix row string into cell tokens while tracking parenthesis,
 * bracket, and brace depth so expressions such as `max(1, 2)` stay intact.
 * @param {string} line
 * @returns {RowToken[]}
 */
export function splitMatrixRowTokens(line) {
  /** @type {RowToken[]} */
  const tokens = [];
  let startBound = 0;
  let endBound = line.length;

  const trimOuterSpace = () => {
    while (startBound < endBound && /\s/.test(line[startBound])) startBound++;
    while (endBound > startBound && /\s/.test(line[endBound - 1])) endBound--;
  };

  trimOuterSpace();

  while (endBound > startBound) {
    if (endBound - startBound >= 2 && line.slice(endBound - 2, endBound) === '\\\\') {
      endBound -= 2;
      trimOuterSpace();
      continue;
    }
    const lastCh = line[endBound - 1];
    if (lastCh === ';' || lastCh === ',') {
      endBound -= 1;
      trimOuterSpace();
      continue;
    }
    break;
  }

  while (startBound < endBound && (line[startBound] === ',' || line[startBound] === ';')) {
    startBound++;
    trimOuterSpace();
  }

  let changed = true;
  while (changed && startBound < endBound) {
    changed = false;
    const first = line[startBound];
    const last = line[endBound - 1];
    if ((first === '[' && last === ']') || (first === '|' && last === '|')) {
      if (first === '[') {
        let depth = 0;
        let closesEarly = false;
        for (let k = startBound; k < endBound; k++) {
          if (line[k] === '[') depth++;
          else if (line[k] === ']') {
            depth--;
            if (depth === 0 && k < endBound - 1) {
              closesEarly = true;
              break;
            }
          }
        }
        if (!closesEarly) {
          startBound++;
          endBound--;
          trimOuterSpace();
          changed = true;
        }
      } else {
        startBound++;
        endBound--;
        trimOuterSpace();
        changed = true;
      }
    } else if (first === '(' && last === ')') {
      let depth = 0;
      let closesEarly = false;
      let hasExplicitDelimiter = false;
      for (let k = startBound; k < endBound; k++) {
        const ch = line[k];
        if (ch === '(' || ch === '[' || ch === '{') depth++;
        else if (ch === ')' || ch === ']' || ch === '}') {
          depth--;
          if (depth === 0 && k < endBound - 1) {
            closesEarly = true;
            break;
          }
        } else if (depth === 1 && (ch === ',' || ch === '\t' || ch === '&')) {
          hasExplicitDelimiter = true;
        }
      }
      let isSpaceSeparatedRow = false;
      if (!closesEarly && !hasExplicitDelimiter) {
        /** @type {string[]} */
        const innerTokens = [];
        let innerDepth = 0;
        let tokStart = -1;
        for (let k = startBound + 1; k < endBound - 1; k++) {
          const ch = line[k];
          if (ch === '(' || ch === '[' || ch === '{') {
            if (tokStart < 0) tokStart = k;
            innerDepth++;
          } else if (ch === ')' || ch === ']' || ch === '}') {
            if (tokStart < 0) tokStart = k;
            innerDepth = Math.max(0, innerDepth - 1);
          } else if (innerDepth === 0 && (ch === ' ' || ch === '\t')) {
            if (tokStart >= 0) {
              innerTokens.push(line.slice(tokStart, k));
              tokStart = -1;
            }
          } else if (tokStart < 0) {
            tokStart = k;
          }
        }
        if (tokStart >= 0) {
          innerTokens.push(line.slice(tokStart, endBound - 1));
        }
        if (innerTokens.length > 1) {
          const looksLikeInfixExpr = innerTokens.some(
            (tok) =>
              /^[+\-*/^%]$/.test(tok) ||
              /[+\-*/^%]$/.test(tok) ||
              /^[*/^%]/.test(tok)
          );
          isSpaceSeparatedRow = !looksLikeInfixExpr;
        }
      }
      if (!closesEarly && (hasExplicitDelimiter || isSpaceSeparatedRow)) {
        startBound++;
        endBound--;
        trimOuterSpace();
        changed = true;
      }
    }
  }

  if (startBound < endBound) {
    const first = line[startBound];
    if (first === '[' || first === '|') {
      let hasClose = false;
      for (let k = startBound + 1; k < endBound; k++) {
        if ((first === '[' && line[k] === ']') || (first === '|' && line[k] === '|')) {
          hasClose = true;
          break;
        }
      }
      if (!hasClose) {
        startBound++;
        trimOuterSpace();
      }
    }
  }
  if (startBound < endBound) {
    const last = line[endBound - 1];
    if (last === ']' || last === '|') {
      let hasOpen = false;
      for (let k = startBound; k < endBound - 1; k++) {
        if ((last === ']' && line[k] === '[') || (last === '|' && line[k] === '|')) {
          hasOpen = true;
          break;
        }
      }
      if (!hasOpen) {
        endBound--;
        trimOuterSpace();
      }
    }
  }

  while (endBound > startBound && (line[endBound - 1] === ',' || line[endBound - 1] === ';')) {
    endBound--;
    trimOuterSpace();
  }

  let hasHardDelim = false;
  {
    let d = 0;
    for (let k = startBound; k < endBound; k++) {
      const ch = line[k];
      if (ch === '(' || ch === '[' || ch === '{') d++;
      else if (ch === ')' || ch === ']' || ch === '}') d = Math.max(0, d - 1);
      else if (d === 0 && (ch === '\t' || ch === ',' || ch === '&')) {
        hasHardDelim = true;
        break;
      }
    }
  }

  let depth = 0;
  let tokStart = -1;
  /** @param {number} endIdx */
  const flushToken = (endIdx) => {
    if (tokStart < 0) return;
    let s = tokStart;
    let e = endIdx;
    while (s < e && /\s/.test(line[s])) s++;
    while (e > s && /\s/.test(line[e - 1])) e--;
    if (e > s) {
      tokens.push({ text: line.slice(s, e), colStart: s, colEnd: e });
    }
    tokStart = -1;
  };

  for (let i = startBound; i < endBound; i++) {
    const ch = line[i];
    if (ch === '(' || ch === '[' || ch === '{') {
      if (tokStart < 0) tokStart = i;
      depth++;
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      if (tokStart < 0) tokStart = i;
      depth = Math.max(0, depth - 1);
      continue;
    }
    const isDelim = hasHardDelim
      ? ch === '\t' || ch === ',' || ch === '&'
      : ch === ' ' || ch === '\t' || ch === ',' || ch === '&';
    if (depth === 0 && isDelim) {
      flushToken(i);
      continue;
    }
    if (tokStart < 0) tokStart = i;
  }
  flushToken(endBound);

  return tokens;
}

/**
 * Extracts logical matrix row lines from plain text, TSV/CSV, nested brackets,
 * MATLAB semicolons, or LaTeX `\begin{bmatrix}...\end{bmatrix}`.
 * @param {string} raw
 * @returns {string[]}
 */
export function extractMatrixLines(raw) {
  let working = normalizeMatrixTextInput(raw).trim();
  if (!working) return [];

  const beginMatch = /\\begin\{[bBpPvV]?matrix\}/.exec(working);
  if (beginMatch) {
    working = working.slice(beginMatch.index + beginMatch[0].length);
    const endMatch = /\\end\{[bBpPvV]?matrix\}/.exec(working);
    if (endMatch) working = working.slice(0, endMatch.index);
    working = working.trim();
  }

  if (!working.includes('\n') && working.startsWith('[') && working.endsWith(']')) {
    const inner = working.slice(1, -1).trim();
    if (inner.startsWith('[') && inner.endsWith(']')) {
      /** @type {string[]} */
      const nestedRows = [];
      let depth = 0;
      let start = -1;
      for (let i = 0; i < inner.length; i++) {
        const ch = inner[i];
        if (ch === '[' || ch === '(' || ch === '{') {
          if (ch === '[' && depth === 0) start = i;
          depth++;
        } else if (ch === ']' || ch === ')' || ch === '}') {
          depth--;
          if (ch === ']' && depth === 0 && start >= 0) {
            nestedRows.push(inner.slice(start, i + 1));
            start = -1;
          }
        }
      }
      if (nestedRows.length > 0 && depth === 0) {
        return nestedRows;
      }
    }
  }

  if (!working.includes('\n') && (working.includes('\\\\') || working.includes(';'))) {
    if (working.startsWith('[') && working.endsWith(']')) {
      working = working.slice(1, -1).trim();
    }
    const sep = working.includes('\\\\') ? /\\\\/ : /;/;
    return working
      .split(sep)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  return working
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '[' && s !== ']');
}

/**
 * Parses an unconstrained block of rows/columns into raw string tokens.
 * @param {string} raw
 * @returns {string[][]}
 */
export function parseMatrixBlockTokens(raw) {
  const lines = extractMatrixLines(raw);
  /** @type {string[][]} */
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const toks = splitMatrixRowTokens(lines[i]);
    if (toks.length > 0) {
      rows.push(toks.map((t) => t.text));
    }
  }
  return rows;
}

/**
 * Formats a matrix as a right-aligned text block (or compact nested bracket string).
 * @param {MatrixData} matrix
 * @param {{ compact?: boolean, decimals?: number }} [options]
 * @returns {string}
 */
export function formatMatrixTextBlock(matrix, options = {}) {
  if (!Array.isArray(matrix) || matrix.length === 0) return '';
  const strRows = matrix.map((row) =>
    row.map((cell) => {
      if (isMixed(cell)) return 'Multiple';
      if (typeof cell === 'number') return formatCleanNumber(cell, options.decimals);
      return String(cell ?? '').trim();
    })
  );
  if (options.compact) {
    return `[${strRows.map((r) => `[${r.join(', ')}]`).join(', ')}]`;
  }
  const numCols = Math.max(0, ...strRows.map((r) => r.length));
  const widths = new Array(numCols).fill(0);
  for (let r = 0; r < strRows.length; r++) {
    for (let c = 0; c < strRows[r].length; c++) {
      if (strRows[r][c].length > widths[c]) widths[c] = strRows[r][c].length;
    }
  }
  return strRows
    .map((r) => r.map((cell, c) => cell.padStart(widths[c], ' ')).join('  '))
    .join('\n');
}

/**
 * Pastes a 2D block into an existing matrix starting at `(startRow, startCol)`,
 * clipping cleanly to target bounds.
 * @param {MatrixData} target
 * @param {string[][]} pastedTokens
 * @param {number} startRow
 * @param {number} startCol
 * @param {{ mode?: 'numeric' | 'expression' }} [options]
 * @returns {{ ok: boolean, value?: MatrixData, appliedCount: number, error?: string }}
 */
export function applyClippedMatrixPaste(target, pastedTokens, startRow, startCol, options = {}) {
  const mode = options.mode ?? 'numeric';
  const rows = target.length;
  const cols = target[0]?.length ?? 0;
  const next = target.map((r) => r.slice());
  let appliedCount = 0;

  for (let dr = 0; dr < pastedTokens.length; dr++) {
    const r = startRow + dr;
    if (r < 0 || r >= rows) continue;
    for (let dc = 0; dc < pastedTokens[dr].length; dc++) {
      const c = startCol + dc;
      if (c < 0 || c >= cols) continue;
      const rawCell = pastedTokens[dr][dc].trim();
      if (mode === 'numeric') {
        if (!rawCell || rawCell.includes(',')) {
          return {
            ok: false,
            appliedCount: 0,
            error: `Invalid numeric entry "${rawCell}" at (${r + 1}, ${c + 1})`,
          };
        }
        const n = Number(rawCell);
        if (!Number.isFinite(n)) {
          return {
            ok: false,
            appliedCount: 0,
            error: `Non-numeric entry "${rawCell}" at (${r + 1}, ${c + 1})`,
          };
        }
        next[r][c] = cleanFloat(n);
      } else {
        next[r][c] = rawCell;
      }
      appliedCount++;
    }
  }
  return { ok: true, value: next, appliedCount };
}

/**
 * Creates an `rows × cols` identity matrix.
 * @param {number} rows
 * @param {number} cols
 * @param {'numeric' | 'expression'} [mode='numeric']
 * @returns {(number | string)[][]}
 */
export function createIdentityMatrix(rows, cols, mode = 'numeric') {
  return Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) =>
      mode === 'expression' ? (r === c ? '1' : '0') : r === c ? 1 : 0
    )
  );
}

/**
 * Creates an `rows × cols` zero matrix.
 * @param {number} rows
 * @param {number} cols
 * @param {'numeric' | 'expression'} [mode='numeric']
 * @returns {(number | string)[][]}
 */
export function createZeroMatrix(rows, cols, mode = 'numeric') {
  return Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => (mode === 'expression' ? '0' : 0))
  );
}

/**
 * Transposes a 2D matrix.
 * @param {MatrixData} matrix
 * @returns {MatrixData}
 */
export function transposeMatrix(matrix) {
  const rows = matrix.length;
  const cols = matrix[0]?.length ?? 0;
  return Array.from({ length: cols }, (_, c) =>
    Array.from({ length: rows }, (_, r) => matrix[r][c])
  );
}

/**
 * Negates a single symbolic or numeric matrix cell cleanly.
 * @param {MatrixCellValue} cell
 * @returns {MatrixCellValue}
 */
function negateSingleCell(cell) {
  if (isMixed(cell)) return MIXED;
  if (typeof cell === 'number') return cleanFloat(-cell);
  const t = String(cell).trim();
  if (!t) return '';
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(t)) {
    const n = Number(t);
    if (Number.isFinite(n)) return formatCleanNumber(-n);
  }
  if (t.startsWith('-')) {
    const rest = t.slice(1).trim();
    let depth = 0;
    let hasTopAddSub = false;
    for (let i = 0; i < rest.length; i++) {
      const ch = rest[i];
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
      else if (depth === 0 && i > 0 && (ch === '+' || ch === '-')) {
        hasTopAddSub = true;
        break;
      }
    }
    if (!hasTopAddSub) {
      return rest.startsWith('(') && rest.endsWith(')') ? rest.slice(1, -1).trim() : rest;
    }
  }
  let depth = 0;
  let needsParens = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    else if (depth === 0 && i > 0 && (ch === '+' || ch === '-')) {
      needsParens = true;
      break;
    }
  }
  return needsParens ? `-(${t})` : `-${t}`;
}

/**
 * Negates every cell of a numeric or expression matrix.
 * @param {MatrixData} matrix
 * @returns {MatrixData}
 */
export function negateMatrix(matrix) {
  return matrix.map((row) => row.map((cell) => negateSingleCell(cell)));
}

/**
 * Converts a purely numeric matrix to `number[][]`, or `null` if symbolic/mixed.
 * @param {MatrixData} matrix
 * @returns {number[][] | null}
 */
export function toNumericMatrix(matrix) {
  if (!Array.isArray(matrix) || matrix.length === 0) return null;
  /** @type {number[][]} */
  const out = [];
  for (let r = 0; r < matrix.length; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) return null;
    /** @type {number[]} */
    const numRow = [];
    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      if (isMixed(cell)) return null;
      if (typeof cell === 'number') {
        if (!Number.isFinite(cell)) return null;
        numRow.push(cell);
      } else {
        const t = String(cell).trim();
        if (!t || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(t)) return null;
        const n = Number(t);
        if (!Number.isFinite(n)) return null;
        numRow.push(n);
      }
    }
    out.push(numRow);
  }
  return out;
}

/**
 * Computes the determinant of a square numeric matrix.
 * @param {MatrixData} matrix
 * @returns {number | null}
 */
export function computeDeterminant(matrix) {
  const M = toNumericMatrix(matrix);
  if (!M) return null;
  const n = M.length;
  if (n === 0 || M.some((r) => r.length !== n)) return null;
  if (n === 1) return cleanFloat(M[0][0]);
  if (n === 2) return cleanFloat(M[0][0] * M[1][1] - M[0][1] * M[1][0]);

  const A = M.map((r) => r.slice());
  let sign = 1;
  for (let k = 0; k < n; k++) {
    let pivotRow = k;
    for (let i = k + 1; i < n; i++) {
      if (Math.abs(A[i][k]) > Math.abs(A[pivotRow][k])) pivotRow = i;
    }
    if (Math.abs(A[pivotRow][k]) < 1e-15) return 0;
    if (pivotRow !== k) {
      [A[k], A[pivotRow]] = [A[pivotRow], A[k]];
      sign = -sign;
    }
    for (let i = k + 1; i < n; i++) {
      const factor = A[i][k] / A[k][k];
      for (let j = k + 1; j < n; j++) {
        A[i][j] -= factor * A[k][j];
      }
    }
  }
  let det = sign;
  for (let i = 0; i < n; i++) det *= A[i][i];
  return cleanFloat(det);
}

/**
 * Computes the trace of a square numeric matrix.
 * @param {MatrixData} matrix
 * @returns {number | null}
 */
export function computeTrace(matrix) {
  const M = toNumericMatrix(matrix);
  if (!M) return null;
  const n = M.length;
  if (n === 0 || M.some((r) => r.length !== n)) return null;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += M[i][i];
  return cleanFloat(sum);
}

/**
 * Inverts a purely numeric square matrix via Gauss-Jordan elimination.
 * @param {MatrixData} matrix
 * @param {'numeric' | 'expression'} [mode='numeric']
 * @returns {{ ok: true, value: (number | string)[][] } | { ok: false, error: string }}
 */
export function invertMatrix(matrix, mode = 'numeric') {
  const M = toNumericMatrix(matrix);
  if (!M) {
    return { ok: false, error: 'Inverse requires a purely numeric matrix' };
  }
  const n = M.length;
  if (n === 0 || M.some((r) => r.length !== n)) {
    return { ok: false, error: 'Only square matrices can be inverted' };
  }
  const aug = M.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(aug[r][col]) > Math.abs(aug[pivot][col])) pivot = r;
    }
    if (Math.abs(aug[pivot][col]) <= 1e-12) {
      return { ok: false, error: 'Matrix is singular (|det| <= 1e-12)' };
    }
    if (pivot !== col) [aug[col], aug[pivot]] = [aug[pivot], aug[col]];
    const diag = aug[col][col];
    for (let j = 0; j < 2 * n; j++) aug[col][j] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      for (let j = 0; j < 2 * n; j++) aug[r][j] -= factor * aug[col][j];
    }
  }
  const result = aug.map((row) =>
    row.slice(n).map((v) => {
      const clean = cleanFloat(v);
      return mode === 'expression' ? formatCleanNumber(clean) : clean;
    })
  );
  return { ok: true, value: result };
}
