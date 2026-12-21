/**
 * Mode 2 — Fixed-Width Text Block Parser & Formatter (§5.2 & §5.3).
 *
 * Pure module (no React, no DOM). Supports whitespace, tab, comma-separated,
 * bracketed/[ ]/( )/| |, and LaTeX \begin{bmatrix}...\end{bmatrix} inputs,
 * tracks parenthesis depth so expressions like `max(a, b)` or `sin( pi/4 )`
 * stay intact, and reports 1-based line/column error positions.
 */

import { evaluateMatrixCell } from './cellEval.ts';
import type { CellEvalContext, MatrixDims, MatrixExprs } from './types.ts';

export interface TextBlockError {
  message: string;
  /** 1-based line number in the input text. */
  line: number;
  /** 1-based column number in the line. */
  column: number;
  /** 0-based start character offset in the normalized input text. */
  from: number;
  /** 0-based end character offset in the normalized input text. */
  to: number;
  /** Optional matrix row/col (0-based) for cell-level errors. */
  row?: number;
  col?: number;
}

export interface TextBlockParseResult {
  ok: boolean;
  cells: MatrixExprs | null;
  errors: TextBlockError[];
  rowCount: number;
  colCount: number;
}

interface RawLine {
  text: string;
  lineNumber: number; // 1-based
  lineStart: number; // 0-based offset in normalized text
}

interface ParsedToken {
  text: string;
  colStart: number; // 0-based offset within line
  colEnd: number; // 0-based exclusive offset within line
}

/**
 * Normalizes line endings, non-breaking spaces, and Unicode minus signs (§9.1).
 */
export function normalizeMatrixTextInput(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2212\u2013]/g, '-');
}

/**
 * Splits a single row string into cell tokens while respecting parenthesis,
 * bracket, and brace nesting depth. Commas and whitespace split only at depth 0.
 */
export function splitMatrixRowTokens(line: string): ParsedToken[] {
  const tokens: ParsedToken[] = [];
  const len = line.length;
  let i = 0;

  // Strip optional leading/trailing outer delimiters like [ ... ], ( ... ), | ... |, and trailing ; or ,
  let startBound = 0;
  let endBound = len;

  const trimOuterSpace = () => {
    while (startBound < endBound && /\s/.test(line[startBound])) startBound++;
    while (endBound > startBound && /\s/.test(line[endBound - 1])) endBound--;
  };

  trimOuterSpace();

  // Strip optional trailing LaTeX row separator \\ or semicolon / trailing comma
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

  // Strip optional leading comma or semicolon
  while (startBound < endBound && (line[startBound] === ',' || line[startBound] === ';')) {
    startBound++;
    trimOuterSpace();
  }

  // Strip matching or single outer line delimiters: [ ... ], ( ... ), | ... |
  const stripMatchingDelimiters = () => {
    let changed = true;
    while (changed && startBound < endBound) {
      changed = false;
      const first = line[startBound];
      const last = line[endBound - 1];
      if (
        (first === '[' && last === ']') ||
        (first === '|' && last === '|')
      ) {
        // Ensure first bracket actually closes at the very end (not `[a] [b]`)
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
        // Strip outer parens when the opening '(' matches the final ')' AND the interior
        // represents multiple row entries (comma/tab/& separated OR space-separated entries
        // like `(1 0 0)` / `(cos(a) -sin(a) 0)`), while preserving a single parenthesized
        // arithmetic expression like `(1 + a)` or rows starting with a group like `(1 + a) 0 0`.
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
          const innerTokens: string[] = [];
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
            // Distinguish `(1 0 0)` or `((1 + a) -sin(a) 0)` from a single arithmetic expression `(1 + a)`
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
  };

  stripMatchingDelimiters();

  // Also strip lone outer delimiters from multi-line bracketed forms, e.g. `[ 1 0 0` or `0 0 1 ]` or `| 1 0 0 |`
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

  // Re-strip trailing comma/semicolon after bracket removal (e.g. `[1, 0, 0],`)
  while (endBound > startBound && (line[endBound - 1] === ',' || line[endBound - 1] === ';')) {
    endBound--;
    trimOuterSpace();
  }

  // Split tokens at depth 0 on whitespace, commas, or LaTeX `&`
  i = startBound;
  let depth = 0;
  let tokStart = -1;

  const flushToken = (endIdx: number) => {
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

  while (i < endBound) {
    const ch = line[i];
    if (ch === '(' || ch === '[' || ch === '{') {
      if (tokStart < 0) tokStart = i;
      depth++;
      i++;
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      if (tokStart < 0) tokStart = i;
      depth = Math.max(0, depth - 1);
      i++;
      continue;
    }

    if (depth === 0 && (ch === ' ' || ch === '\t' || ch === ',' || ch === '&')) {
      flushToken(i);
      i++;
      continue;
    }

    if (tokStart < 0) tokStart = i;
    i++;
  }
  flushToken(endBound);

  return tokens;
}

/**
 * Strips optional LaTeX matrix environment wrappers and expands `\\` row breaks
 * while retaining approximate line numbers and offsets.
 */
function extractMatrixLines(normalized: string): {
  lines: RawLine[];
  interiorBlankLines: RawLine[];
} {
  // Check for LaTeX \begin{...matrix}...\end{...matrix}
  const latexBeginRe = /\\begin\{[bBpPvV]?matrix\}/;
  const latexEndRe = /\\end\{[bBpPvV]?matrix\}/;
  let working = normalized;
  let baseOffset = 0;
  let baseLineOffset = 0;

  const beginMatch = latexBeginRe.exec(working);
  if (beginMatch) {
    const afterBegin = beginMatch.index + beginMatch[0].length;
    baseLineOffset = working.slice(0, afterBegin).split('\n').length - 1;
    baseOffset = afterBegin;
    working = working.slice(afterBegin);
    const endMatch = latexEndRe.exec(working);
    if (endMatch) {
      working = working.slice(0, endMatch.index);
    }
  }

  // If the text is a single line using `\\` or `;` as row separators (e.g. LaTeX or MATLAB style), split rows
  const hasNewlines = working.trim().includes('\n');
  if (!hasNewlines && (working.includes('\\\\') || working.includes(';'))) {
    const sepRe = working.includes('\\\\') ? /\\\\/g : /;/g;
    const rawLines: RawLine[] = [];
    let lastIdx = 0;
    let match: RegExpExecArray | null;
    while ((match = sepRe.exec(working)) !== null) {
      const seg = working.slice(lastIdx, match.index);
      if (seg.trim().length > 0) {
        rawLines.push({
          text: seg,
          lineNumber: baseLineOffset + 1,
          lineStart: baseOffset + lastIdx,
        });
      }
      lastIdx = match.index + match[0].length;
    }
    const tail = working.slice(lastIdx);
    if (tail.trim().length > 0) {
      rawLines.push({
        text: tail,
        lineNumber: baseLineOffset + 1,
        lineStart: baseOffset + lastIdx,
      });
    }
    return { lines: rawLines, interiorBlankLines: [] };
  }

  const rawParts = working.split('\n');
  const allLines: RawLine[] = [];
  let cursor = baseOffset;
  for (let idx = 0; idx < rawParts.length; idx++) {
    const text = rawParts[idx];
    allLines.push({
      text,
      lineNumber: baseLineOffset + idx + 1,
      lineStart: cursor,
    });
    cursor += text.length + 1;
  }

  // Ignore leading/trailing blank lines or delimiter-only lines (like standalone `[` or `]`)
  const isBlank = (s: string) => s.trim().length === 0;
  let firstNonBlank = 0;
  while (firstNonBlank < allLines.length && isBlank(allLines[firstNonBlank].text)) {
    firstNonBlank++;
  }
  let lastNonBlank = allLines.length - 1;
  while (lastNonBlank >= firstNonBlank && isBlank(allLines[lastNonBlank].text)) {
    lastNonBlank--;
  }

  if (firstNonBlank > lastNonBlank) {
    return { lines: [], interiorBlankLines: [] };
  }

  const lines: RawLine[] = [];
  const interiorBlankLines: RawLine[] = [];

  for (let i = firstNonBlank; i <= lastNonBlank; i++) {
    const entry = allLines[i];
    if (isBlank(entry.text)) {
      interiorBlankLines.push(entry);
    } else {
      lines.push(entry);
    }
  }

  return { lines, interiorBlankLines };
}

/**
 * Parses an unconstrained block of rows/columns (used for Grid Mode multi-cell paste §6).
 */
export function parseMatrixBlockUnconstrained(raw: string): MatrixExprs {
  const normalized = normalizeMatrixTextInput(raw);
  const { lines } = extractMatrixLines(normalized);
  const rows: MatrixExprs = [];
  for (const line of lines) {
    const tokens = splitMatrixRowTokens(line.text);
    if (tokens.length > 0) {
      rows.push(tokens.map((t) => t.text));
    }
  }
  return rows;
}

/**
 * Parses and validates a fixed-width text block against expected matrix dimensions
 * and the host's cell compiler (§5.2).
 */
export function parseMatrixTextBlock(
  raw: string,
  dims: MatrixDims,
  evalCtx: CellEvalContext
): TextBlockParseResult {
  const normalized = normalizeMatrixTextInput(raw);
  const { lines, interiorBlankLines } = extractMatrixLines(normalized);
  const errors: TextBlockError[] = [];

  for (const blank of interiorBlankLines) {
    errors.push({
      message: 'Blank line inside matrix',
      line: blank.lineNumber,
      column: 1,
      from: blank.lineStart,
      to: blank.lineStart + Math.max(1, blank.text.length),
    });
  }

  const parsedRows: { line: RawLine; tokens: ParsedToken[] }[] = [];
  let maxCols = 0;

  for (const line of lines) {
    const tokens = splitMatrixRowTokens(line.text);
    if (tokens.length > maxCols) maxCols = tokens.length;
    parsedRows.push({ line, tokens });
  }

  const rowCount = parsedRows.length;

  if (rowCount !== dims.rows) {
    const errLine = parsedRows[parsedRows.length - 1]?.line ?? {
      lineNumber: 1,
      lineStart: 0,
      text: normalized,
    };
    errors.push({
      message: `Expected ${dims.rows} rows, found ${rowCount}`,
      line: errLine.lineNumber,
      column: 1,
      from: errLine.lineStart,
      to: errLine.lineStart + Math.max(1, errLine.text.length),
    });
  }

  const cells: MatrixExprs = [];

  for (let r = 0; r < parsedRows.length; r++) {
    const { line, tokens } = parsedRows[r];
    if (tokens.length !== dims.cols) {
      errors.push({
        message: `Row ${r + 1} has ${tokens.length} entries, expected ${dims.cols}`,
        line: line.lineNumber,
        column: 1,
        from: line.lineStart,
        to: line.lineStart + Math.max(1, line.text.length),
        row: r,
      });
    }

    const rowExprs: string[] = [];
    for (let c = 0; c < tokens.length; c++) {
      const tok = tokens[c];
      rowExprs.push(tok.text);
      const evalRes = evaluateMatrixCell(tok.text, evalCtx);
      if (evalRes.kind === 'error') {
        errors.push({
          message: `Row ${r + 1}, column ${c + 1}: ${evalRes.message}`,
          line: line.lineNumber,
          column: tok.colStart + 1,
          from: line.lineStart + tok.colStart,
          to: line.lineStart + tok.colEnd,
          row: r,
          col: c,
        });
      }
    }
    cells.push(rowExprs);
  }

  if (errors.length > 0) {
    return {
      ok: false,
      cells: null,
      errors,
      rowCount,
      colCount: maxCols,
    };
  }

  return {
    ok: true,
    cells,
    errors: [],
    rowCount,
    colCount: dims.cols,
  };
}

/**
 * Formats an expression matrix as a right-aligned fixed-width block with
 * two spaces between columns (§5.3). Never alters cell contents.
 */
export function formatMatrixTextBlock(cells: MatrixExprs): string {
  if (cells.length === 0) return '';
  const numCols = Math.max(...cells.map((r) => r.length), 0);
  const colWidths = new Array<number>(numCols).fill(0);

  const trimmedCells = cells.map((row) => row.map((cell) => cell.trim()));

  for (let r = 0; r < trimmedCells.length; r++) {
    for (let c = 0; c < trimmedCells[r].length; c++) {
      const w = trimmedCells[r][c].length;
      if (w > colWidths[c]) colWidths[c] = w;
    }
  }

  return trimmedCells
    .map((row) =>
      row
        .map((cell, c) => cell.padStart(colWidths[c], ' '))
        .join('  ')
    )
    .join('\n');
}
