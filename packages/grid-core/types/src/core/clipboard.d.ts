export type GridNavigationState = import('./navigation.js').GridNavigationState;
export type ColumnDef = import('./registry.js').ColumnDef;
export type TypeRegistry = import('./registry.js').TypeRegistry;
export type ChangeItem = import('./registry.js').ChangeItem;
/**
 * Serializes ONLY the currently selected cell or rectangular range as TSV.
 * @param {{
 *   rows: readonly Record<string, any>[],
 *   columns: readonly ColumnDef[],
 *   navState: GridNavigationState,
 *   registry: TypeRegistry,
 *   getRowKey: (row: any, index: number) => string,
 *   resolvePickerLabel?: (id: string, ctx: any) => string,
 * }} args
 * @returns {string}
 */
export declare function serializeSelectionToTsv(args: {
    rows: readonly Record<string, any>[];
    columns: readonly ColumnDef[];
    navState: GridNavigationState;
    registry: TypeRegistry;
    getRowKey: (row: any, index: number) => string;
    resolvePickerLabel?: (id: string, ctx: any) => string;
}): string;
/**
 * Parses a TSV clipboard string into a 2D array of raw cell strings.
 * @param {string} raw
 * @returns {string[][]}
 */
export declare function parseTsvBlock(raw: string): string[][];
/**
 * Plans a clipped multi-cell clipboard paste starting at the active selection.
 * @param {{
 *   rawText: string,
 *   rows: readonly Record<string, any>[],
 *   columns: readonly ColumnDef[],
 *   navState: GridNavigationState,
 *   registry: TypeRegistry,
 *   getRowKey: (row: any, index: number) => string,
 * }} args
 * @returns {{ ok: boolean, changes: ChangeItem[], errors: Array<{ row: number, col: number, error: string }> }}
 */
export declare function planGridPaste(args: {
    rawText: string;
    rows: readonly Record<string, any>[];
    columns: readonly ColumnDef[];
    navState: GridNavigationState;
    registry: TypeRegistry;
    getRowKey: (row: any, index: number) => string;
}): {
    ok: boolean;
    changes: ChangeItem[];
    errors: Array<{
        row: number;
        col: number;
        error: string;
    }>;
};
