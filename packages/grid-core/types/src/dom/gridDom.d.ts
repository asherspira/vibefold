export type ColumnDef = import('../core/registry.js').ColumnDef;
export type CellContext = import('../core/registry.js').CellContext;
export type CellType = import('../core/registry.js').CellType;
export type ChangeEvent = import('../core/registry.js').ChangeEvent;
export type ChangeItem = import('../core/registry.js').ChangeItem;
export type ColorValue = import('../core/registry.js').ColorValue;
export type TypeRegistry = import('../core/registry.js').TypeRegistry;
export type PopoverHandle = import('./popover.js').PopoverHandle;
export type MatrixEditorHandle = import('./matrixEditorDom.js').MatrixEditorHandle;
export type CellPatch = {
    rowKey: string;
    columnKey: string;
    value: any;
};
export type GridConfig = {
    columns: ColumnDef[];
    rows?: Record<string, any>[];
    registry?: TypeRegistry;
    getRowKey?: (row: Record<string, any>, index: number) => string;
    reorderable?: boolean;
    resizableColumns?: boolean;
    compact?: boolean;
    ariaLabel?: string;
    emptyLabel?: string;
    popoverContainer?: HTMLElement | null;
    resolveColor?: (color: ColorValue) => string | null;
    resolvePickerLabel?: (id: string, ctx: CellContext) => string;
    onChange?: (event: ChangeEvent) => void;
    onReorder?: (event: {
        fromIndex: number;
        toIndex: number;
        rows: Record<string, any>[];
    }) => void;
    onAction?: (event: {
        rowKey: string;
        columnKey: string;
        row: Record<string, any>;
        ctx: CellContext;
    }) => void;
    onSelectionChange?: (event: {
        active: {
            row: number;
            col: number;
        };
        anchor: {
            row: number;
            col: number;
        };
    }) => void;
    onExpandChange?: (event: {
        rowKey: string;
        expanded: boolean;
    }) => void;
};
export type GridInstance = {
    element: HTMLElement;
    registry: TypeRegistry;
    setRows: (rows: Record<string, any>[]) => void;
    setColumns: (columns: ColumnDef[]) => void;
    patchCells: (patches: CellPatch[]) => void;
    updateCells: (patches: CellPatch[]) => void;
    flush: () => void;
    focusCell: (rowIndex: number, colIndex: number) => void;
    setRowExpanded: (rowKey: string, expanded?: boolean) => void;
    getState: () => {
        active: {
            row: number;
            col: number;
        };
        anchor: {
            row: number;
            col: number;
        };
        expandedKeys: string[];
        isEditing: boolean;
        hasOpenPopover: boolean;
    };
    destroy: () => void;
};
/**
 * Creates a standalone, zero-dependency DOM data grid inside `container`.
 * @param {HTMLElement} container
 * @param {GridConfig} config
 * @returns {GridInstance}
 */
export declare function createGrid(container: HTMLElement, config: GridConfig): GridInstance;
