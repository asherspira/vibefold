/**
 * Sentinel symbol representing heterogeneous ("Multiple") values in multi-selection
 * inspector grids — valid at the whole-value level OR per component on vectors,
 * matrices, and RGBA color alpha.
 *
 * `MIXED` is NEVER emitted by `serialize()` (returns `undefined` instead).
 * @type {unique symbol}
 */
export declare const MIXED: unique symbol;
/**
 * Returns `true` if `value` is the `MIXED` sentinel.
 * @param {any} value
 * @returns {boolean}
 */
export declare function isMixed(value: any): boolean;
/**
 * Returns `true` if `value` is `null` or `undefined`.
 * @param {any} value
 * @returns {boolean}
 */
export declare function isNullish(value: any): boolean;
/**
 * Recursively checks whether a value is `MIXED` or contains any `MIXED` component
 * (e.g. a vector `[1, MIXED, 3]`, matrix `[[1, MIXED]]`, or color `{ kind: 'rgba', ..., a: MIXED }`).
 * @param {any} value
 * @returns {boolean}
 */
export declare function hasMixedComponent(value: any): boolean;
