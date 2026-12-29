// @ts-check

/**
 * Cleans IEEE-754 float drift (`0.1 + 0.2 -> 0.3`), eliminates `-0`, and clamps
 * sub-epsilon noise (`|n| < 1e-12 -> 0`). Matches VibeFold's `formatMatrixNumber` discipline.
 * @param {number} n
 * @returns {number}
 */
export function cleanFloat(n) {
  if (!Number.isFinite(n)) return n;
  if (Math.abs(n) < 1e-12) return 0;
  const rounded = Number(n.toPrecision(12));
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Computes decimal precision needed to represent `step` cleanly (supports scientific notation like `1e-4`).
 * @param {number} step
 * @returns {number}
 */
export function stepPrecision(step) {
  if (!Number.isFinite(step) || step <= 0) return 0;
  const s = String(step);
  const expIdx = s.search(/[eE]/);
  if (expIdx >= 0) {
    const exp = parseInt(s.slice(expIdx + 1), 10);
    const mantissa = s.slice(0, expIdx);
    const dotIdx = mantissa.indexOf('.');
    const fracLen = dotIdx >= 0 ? mantissa.length - dotIdx - 1 : 0;
    return Math.max(0, fracLen - exp);
  }
  const dotIdx = s.indexOf('.');
  return dotIdx >= 0 ? s.length - dotIdx - 1 : 0;
}

/**
 * Snaps `value` to the nearest multiple of `step` from `base`, avoiding floating-point drift.
 * @param {number} value
 * @param {number} step
 * @param {number} [base=0]
 * @returns {number}
 */
export function snapToStep(value, step, base = 0) {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) {
    return cleanFloat(value);
  }
  const snapped = base + Math.round((value - base) / step) * step;
  const prec = Math.min(12, Math.max(stepPrecision(step), stepPrecision(base)));
  const fixed = Number(snapped.toFixed(prec));
  return cleanFloat(fixed);
}

/**
 * Formats a number cleanly for display without `-0` or float-drift tails.
 * When `decimals` is provided, uses fixed decimal places for crisp tabular alignment.
 * @param {number} n
 * @param {number} [decimals]
 * @returns {string}
 */
export function formatCleanNumber(n, decimals) {
  if (!Number.isFinite(n)) return '';
  const c = cleanFloat(n);
  if (typeof decimals === 'number' && Number.isInteger(decimals) && decimals >= 0) {
    const fixed = c.toFixed(decimals);
    return fixed === '-0' || /^-0\.0+$/.test(fixed) ? fixed.slice(1) : fixed;
  }
  return String(c);
}
