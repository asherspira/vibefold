/**
 * Cleans IEEE-754 float drift (`0.1 + 0.2 -> 0.3`), eliminates `-0`, and clamps
 * sub-epsilon noise (`|n| < 1e-12 -> 0`). Matches VibeFold's `formatMatrixNumber` discipline.
 * @param {number} n
 * @returns {number}
 */
export declare function cleanFloat(n: number): number;
/**
 * Computes decimal precision needed to represent `step` cleanly (supports scientific notation like `1e-4`).
 * @param {number} step
 * @returns {number}
 */
export declare function stepPrecision(step: number): number;
/**
 * Snaps `value` to the nearest multiple of `step` from `base`, avoiding floating-point drift.
 * @param {number} value
 * @param {number} step
 * @param {number} [base=0]
 * @returns {number}
 */
export declare function snapToStep(value: number, step: number, base?: number): number;
/**
 * Formats a number cleanly for display without `-0` or float-drift tails.
 * When `decimals` is provided, uses fixed decimal places for crisp tabular alignment.
 * @param {number} n
 * @param {number} [decimals]
 * @returns {string}
 */
export declare function formatCleanNumber(n: number, decimals?: number): string;
