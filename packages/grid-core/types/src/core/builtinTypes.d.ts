export type CellType = import('./registry.js').CellType;
export type CellContext = import('./registry.js').CellContext;
export type ColorValue = import('./registry.js').ColorValue;
export type ParseResult = import('./registry.js').ParseResult;
export type TypeRegistry = import('./registry.js').TypeRegistry;
/**
 * @typedef {import('./registry.js').CellType} CellType
 * @typedef {import('./registry.js').CellContext} CellContext
 * @typedef {import('./registry.js').ColorValue} ColorValue
 * @typedef {import('./registry.js').ParseResult} ParseResult
 * @typedef {import('./registry.js').TypeRegistry} TypeRegistry
 */
/**
 * Printable single-character key helper (ignores Ctrl/Meta/Alt shortcuts).
 * @param {{ key: string, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean }} ev
 * @returns {boolean}
 */
export declare function isPrintableKey(ev: {
    key: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
}): boolean;
/**
 * Safe equality helper that understands `MIXED`, arrays, and `ColorValue` objects.
 * @param {any} a
 * @param {any} b
 * @returns {boolean}
 */
export declare function safeEquals(a: any, b: any): boolean;
/**
 * Safe serializer wrapper: `serialize` NEVER emits `MIXED` (returns `undefined` instead).
 * @param {CellType} typeDef
 * @param {any} value
 * @param {CellContext} [ctx]
 * @returns {any}
 */
export declare function safeSerializeValue(typeDef: CellType, value: any, ctx?: CellContext): any;
/**
 * Formats a value using grid-level `MIXED` / `null` interception first.
 * @param {CellType} typeDef
 * @param {any} value
 * @param {CellContext} ctx
 * @returns {string}
 */
export declare function formatCellValue(typeDef: CellType, value: any, ctx: CellContext): string;
/** @type {CellType} */
export declare const textType: CellType;
/** @type {CellType} */
export declare const numberType: CellType;
/** @type {CellType} */
export declare const booleanType: CellType;
/**
 * Normalizes enum choice definitions.
 * @param {CellContext} ctx
 * @returns {Array<{ value: string | number, label: string, icon?: string, disabled?: boolean }>}
 */
export declare function getEnumChoices(ctx: CellContext): Array<{
    value: string | number;
    label: string;
    icon?: string;
    disabled?: boolean;
}>;
/** @type {CellType} */
export declare const enumType: CellType;
/**
 * Formats an RGBA or palette-slot color value.
 * @param {ColorValue} color
 * @returns {string}
 */
export declare function formatColorValue(color: ColorValue): string;
/**
 * Parses hex, `slot:fg:id` / `fg:id`, or structured color object.
 * @param {any} raw
 * @returns {ParseResult}
 */
export declare function parseColorInput(raw: any): ParseResult;
/** @type {CellType} */
export declare const colorType: CellType;
/** @type {CellType} */
export declare const thumbnailType: CellType;
/** @type {CellType} */
export declare const actionType: CellType;
/** @type {CellType} */
export declare const expandType: CellType;
/** @type {CellType} */
export declare const matrixType: CellType;
/** @type {CellType} */
export declare const vectorType: CellType;
/** @type {CellType} */
export declare const pickerType: CellType;
/** @type {CellType} */
export declare const readonlyType: CellType;
/** @type {CellType[]} */
export declare const BUILTIN_CELL_TYPES: CellType[];
/**
 * Creates a fresh TypeRegistry pre-populated with all 12 v1 built-in types.
 * @returns {TypeRegistry}
 */
export declare function createDefaultRegistry(): TypeRegistry;
