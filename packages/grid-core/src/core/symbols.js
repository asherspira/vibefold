// @ts-check

/**
 * Sentinel symbol representing heterogeneous ("Multiple") values in multi-selection
 * inspector grids — valid at the whole-value level OR per component on vectors,
 * matrices, and RGBA color alpha.
 *
 * `MIXED` is NEVER emitted by `serialize()` (returns `undefined` instead).
 * @type {unique symbol}
 */
export const MIXED = Symbol.for('grid-core.MIXED');

/**
 * Returns `true` if `value` is the `MIXED` sentinel.
 * @param {any} value
 * @returns {boolean}
 */
export function isMixed(value) {
  return value === MIXED;
}

/**
 * Returns `true` if `value` is `null` or `undefined`.
 * @param {any} value
 * @returns {boolean}
 */
export function isNullish(value) {
  return value === null || value === undefined;
}

/**
 * Recursively checks whether a value is `MIXED` or contains any `MIXED` component
 * (e.g. a vector `[1, MIXED, 3]`, matrix `[[1, MIXED]]`, or color `{ kind: 'rgba', ..., a: MIXED }`).
 * @param {any} value
 * @returns {boolean}
 */
export function hasMixedComponent(value) {
  if (value === MIXED) return true;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (hasMixedComponent(value[i])) return true;
    }
    return false;
  }
  if (value && typeof value === 'object') {
    if (value.kind === 'rgba' && value.a === MIXED) return true;
  }
  return false;
}
