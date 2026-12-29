import { MIXED } from './symbols.js';
export type MatrixCellValue = number | string | typeof MIXED;
export type MatrixData = MatrixCellValue[][];
export type RowToken = {
    text: string;
    colStart: number;
    colEnd: number;
};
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
export declare function normalizeMatrixTextInput(raw: string): string;
/**
 * Splits a single matrix row string into cell tokens while tracking parenthesis,
 * bracket, and brace depth so expressions such as `max(1, 2)` stay intact.
 * @param {string} line
 * @returns {RowToken[]}
 */
export declare function splitMatrixRowTokens(line: string): RowToken[];
/**
 * Extracts logical matrix row lines from plain text, TSV/CSV, nested brackets,
 * MATLAB semicolons, or LaTeX `\begin{bmatrix}...\end{bmatrix}`.
 * @param {string} raw
 * @returns {string[]}
 */
export declare function extractMatrixLines(raw: string): string[];
/**
 * Parses an unconstrained block of rows/columns into raw string tokens.
 * @param {string} raw
 * @returns {string[][]}
 */
export declare function parseMatrixBlockTokens(raw: string): string[][];
/**
 * Formats a matrix as a right-aligned text block (or compact nested bracket string).
 * @param {MatrixData} matrix
 * @param {{ compact?: boolean, decimals?: number }} [options]
 * @returns {string}
 */
export declare function formatMatrixTextBlock(matrix: MatrixData, options?: {
    compact?: boolean;
    decimals?: number;
}): string;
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
export declare function applyClippedMatrixPaste(target: MatrixData, pastedTokens: string[][], startRow: number, startCol: number, options?: {
    mode?: 'numeric' | 'expression';
}): {
    ok: boolean;
    value?: MatrixData;
    appliedCount: number;
    error?: string;
};
/**
 * Creates an `rows × cols` identity matrix.
 * @param {number} rows
 * @param {number} cols
 * @param {'numeric' | 'expression'} [mode='numeric']
 * @returns {(number | string)[][]}
 */
export declare function createIdentityMatrix(rows: number, cols: number, mode?: 'numeric' | 'expression'): (number | string)[][];
/**
 * Creates an `rows × cols` zero matrix.
 * @param {number} rows
 * @param {number} cols
 * @param {'numeric' | 'expression'} [mode='numeric']
 * @returns {(number | string)[][]}
 */
export declare function createZeroMatrix(rows: number, cols: number, mode?: 'numeric' | 'expression'): (number | string)[][];
/**
 * Transposes a 2D matrix.
 * @param {MatrixData} matrix
 * @returns {MatrixData}
 */
export declare function transposeMatrix(matrix: MatrixData): MatrixData;
/**
 * Negates every cell of a numeric or expression matrix.
 * @param {MatrixData} matrix
 * @returns {MatrixData}
 */
export declare function negateMatrix(matrix: MatrixData): MatrixData;
/**
 * Converts a purely numeric matrix to `number[][]`, or `null` if symbolic/mixed.
 * @param {MatrixData} matrix
 * @returns {number[][] | null}
 */
export declare function toNumericMatrix(matrix: MatrixData): number[][] | null;
/**
 * Computes the determinant of a square numeric matrix.
 * @param {MatrixData} matrix
 * @returns {number | null}
 */
export declare function computeDeterminant(matrix: MatrixData): number | null;
/**
 * Computes the trace of a square numeric matrix.
 * @param {MatrixData} matrix
 * @returns {number | null}
 */
export declare function computeTrace(matrix: MatrixData): number | null;
/**
 * Inverts a purely numeric square matrix via Gauss-Jordan elimination.
 * @param {MatrixData} matrix
 * @param {'numeric' | 'expression'} [mode='numeric']
 * @returns {{ ok: true, value: (number | string)[][] } | { ok: false, error: string }}
 */
export declare function invertMatrix(matrix: MatrixData, mode?: 'numeric' | 'expression'): {
    ok: true;
    value: (number | string)[][];
} | {
    ok: false;
    error: string;
};
