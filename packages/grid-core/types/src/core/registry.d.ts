export type ParseResult = {
    ok: boolean;
    value?: any;
    error?: string;
};
export type A11yDescriptor = {
    role?: string;
    label: string;
    state?: Record<string, string | boolean>;
};
export type CellContext = {
    column: ColumnDef;
    row?: Record<string, any>;
    rowKey?: string;
    rowIndex?: number;
    colIndex?: number;
    options: Record<string, any>;
    registry?: TypeRegistry;
    resolveColor?: (color: ColorValue) => string | null;
    resolvePickerLabel?: (id: string, ctx: CellContext) => string;
    onAction?: (ctx: CellContext) => void;
};
export type ColorValue = {
    kind: 'slot';
    side: 'fg' | 'bg';
    id: string;
} | {
    kind: 'rgba';
    r: number;
    g: number;
    b: number;
    a: number | symbol;
};
export type CellEditorSpec = {
    kind: 'inline' | 'popover' | 'nested' | 'none';
    open?: (td: HTMLElement, value: any, ctx: CellContext, done: (result: {
        committed: boolean;
        value?: any;
        cancelled?: boolean;
    }) => void) => (() => void) | void;
};
export type CellType = {
    name: string;
    baseType?: string;
    defaults?: Record<string, any>;
    parse: (raw: any, ctx: CellContext) => ParseResult;
    format: (value: any, ctx: CellContext) => string;
    validate?: (value: any, ctx: CellContext) => ParseResult;
    serialize?: (value: any, ctx?: CellContext) => any;
    equals?: (a: any, b: any, ctx?: CellContext) => boolean;
    compare?: (a: any, b: any, ctx?: CellContext) => number;
    render?: (td: HTMLElement, value: any, ctx: CellContext) => void;
    editor?: CellEditorSpec;
    keys?: (event: {
        key: string;
        ctrlKey?: boolean;
        metaKey?: boolean;
        shiftKey?: boolean;
        altKey?: boolean;
    }, value: any, ctx: CellContext) => 'edit' | 'toggle' | 'open' | 'commit' | 'cancel' | 'action' | 'expand' | null;
    a11y: (value: any, ctx: CellContext) => A11yDescriptor;
};
export type ColumnDef = {
    key: string;
    label: string;
    group?: string;
    type?: string;
    width?: number;
    minWidth?: number;
    hidden?: boolean;
    align?: 'left' | 'center' | 'right';
    nullable?: boolean;
    readonly?: boolean;
    className?: string;
    options?: Record<string, any>;
    getValue?: (row: any, ctx: CellContext) => any;
    onAction?: (row: any, ctx: CellContext) => void;
    draw?: (canvas: HTMLCanvasElement, row: any, ctx: CellContext) => void;
    getThumbnailKey?: (row: any, ctx: CellContext) => string | number;
    renderDetail?: (row: any, ctx: CellContext) => HTMLElement | null;
    openPicker?: (ctx: {
        value: any;
        row: any;
        column: ColumnDef;
        anchorEl: HTMLElement;
        commit: (val: any) => void;
        close: () => void;
    }) => {
        element: HTMLElement;
        presentation?: 'popover' | 'modal';
        destroy?: () => void;
    } | void;
};
export type PropertyRowDef = {
    key: string;
    label: string;
    type: string;
    value: any;
    options?: Record<string, any>;
};
export type ChangeItem = {
    rowKey: string;
    columnKey: string;
    value: any;
    previousValue: any;
    serialized: any;
};
export type ChangeEvent = {
    phase: 'preview' | 'commit' | 'cancel';
    transactionId: string;
    source: 'edit' | 'scrub' | 'paste' | 'op' | 'reorder' | 'toggle' | 'picker';
    changes: ChangeItem[];
};
export type TypeRegistry = {
    register: (typeDef: CellType) => TypeRegistry;
    get: (name: string) => CellType | undefined;
    has: (name: string) => boolean;
    list: () => string[];
    extend: (baseName: string, overrides: Partial<CellType> & {
        name: string;
        [key: string]: any;
    }) => CellType;
};
/**
 * Creates a mutable CellType registry supporting `register`, `get`, `has`, `list`, and `extend`.
 * @param {CellType[]} [builtins=[]]
 * @returns {TypeRegistry}
 */
export declare function createTypeRegistry(builtins?: CellType[]): TypeRegistry;
/**
 * Resolves the effective CellType and merged options for a cell (column-typed OR per-row property grid).
 * @param {ColumnDef} column
 * @param {Record<string, any> | undefined} row
 * @param {TypeRegistry} registry
 * @returns {{ type: CellType, options: Record<string, any> }}
 */
export declare function resolveCellSchema(column: ColumnDef, row: Record<string, any> | undefined, registry: TypeRegistry): {
    type: CellType;
    options: Record<string, any>;
};
