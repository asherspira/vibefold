export type CellCoord = {
    row: number;
    col: number;
};
export type GridNavigationState = {
    anchor: CellCoord | null;
    focus: CellCoord | null;
    expandedKeys: Set<string>;
};
export type CellRange = {
    minRow: number;
    maxRow: number;
    minCol: number;
    maxCol: number;
};
/**
 * @typedef {{ row: number, col: number }} CellCoord
 * @typedef {{ anchor: CellCoord | null, focus: CellCoord | null, expandedKeys: Set<string> }} GridNavigationState
 * @typedef {{ minRow: number, maxRow: number, minCol: number, maxCol: number }} CellRange
 */
/**
 * @template {{ hidden?: boolean }} T
 * @param {readonly T[]} columns
 * @returns {T[]}
 */
export declare function getVisibleColumns<T extends {
    hidden?: boolean;
}>(columns: readonly T[]): T[];
/**
 * @returns {GridNavigationState}
 */
export declare function createNavigationState(): GridNavigationState;
/**
 * @param {CellCoord | null} coord
 * @param {number} rowCount
 * @param {number} colCount
 * @returns {CellCoord | null}
 */
export declare function clampCoord(coord: CellCoord | null, rowCount: number, colCount: number): CellCoord | null;
/**
 * @param {GridNavigationState} state
 * @param {number} dRow
 * @param {number} dCol
 * @param {{ rowCount: number, colCount: number, wrap?: boolean, extendSelection?: boolean }} opts
 * @returns {GridNavigationState}
 */
export declare function moveFocus(state: GridNavigationState, dRow: number, dCol: number, opts: {
    rowCount: number;
    colCount: number;
    wrap?: boolean;
    extendSelection?: boolean;
}): GridNavigationState;
/**
 * @param {GridNavigationState} state
 * @param {boolean} backwards
 * @param {{ rowCount: number, colCount: number, wrapGrid?: boolean }} opts
 * @returns {{ state: GridNavigationState, exited: 'start' | 'end' | null }}
 */
export declare function moveTab(state: GridNavigationState, backwards: boolean, opts: {
    rowCount: number;
    colCount: number;
    wrapGrid?: boolean;
}): {
    state: GridNavigationState;
    exited: 'start' | 'end' | null;
};
/**
 * @param {GridNavigationState} state
 * @param {'home' | 'end'} kind
 * @param {{ rowCount: number, colCount: number, ctrlKey?: boolean, extendSelection?: boolean }} opts
 * @returns {GridNavigationState}
 */
export declare function moveHomeEnd(state: GridNavigationState, kind: 'home' | 'end', opts: {
    rowCount: number;
    colCount: number;
    ctrlKey?: boolean;
    extendSelection?: boolean;
}): GridNavigationState;
/**
 * @param {GridNavigationState} state
 * @param {number} rowCount
 * @param {number} colCount
 * @returns {CellRange | null}
 */
export declare function getSelectedRange(state: GridNavigationState, rowCount: number, colCount: number): CellRange | null;
/**
 * @param {number} row
 * @param {number} col
 * @param {'up' | 'down' | 'left' | 'right'} dir
 * @param {number} rows
 * @param {number} cols
 * @returns {{ inside: true, row: number, col: number } | { inside: false, exitDir: 'up' | 'down' | 'left' | 'right' }}
 */
export declare function stepNestedMatrixNav(row: number, col: number, dir: 'up' | 'down' | 'left' | 'right', rows: number, cols: number): {
    inside: true;
    row: number;
    col: number;
} | {
    inside: false;
    exitDir: 'up' | 'down' | 'left' | 'right';
};
/**
 * @param {GridNavigationState} state
 * @param {string} rowKey
 * @param {boolean} [force]
 * @returns {GridNavigationState}
 */
export declare function toggleExpandedRow(state: GridNavigationState, rowKey: string, force?: boolean): GridNavigationState;
/**
 * @template T
 * @param {readonly T[]} rows
 * @param {number} fromIndex
 * @param {number} toIndex
 * @returns {T[]}
 */
export declare function reorderArray<T>(rows: readonly T[], fromIndex: number, toIndex: number): T[];
