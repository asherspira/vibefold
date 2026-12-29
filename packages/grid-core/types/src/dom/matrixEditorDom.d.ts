export type MatrixCellValue = import('../core/matrixMath.js').MatrixCellValue;
export type MatrixData = import('../core/matrixMath.js').MatrixData;
export type MatrixEditorOptions = {
    value: MatrixData;
    mode?: 'numeric' | 'expression';
    decimals?: number;
    step?: number;
    showToolbar?: boolean;
    showReadout?: boolean;
    scrub?: boolean;
    evaluateCell?: (expr: string, row: number, col: number) => {
        ok: boolean;
        value?: number;
        error?: string;
    };
    onChange?: (event: {
        phase: 'preview' | 'commit' | 'cancel';
        transactionId: string;
        source: 'edit' | 'scrub' | 'paste' | 'op';
        value: MatrixData;
        previousValue: MatrixData;
    }) => void;
    onExit?: (direction: 'up' | 'down' | 'left' | 'right' | 'escape') => void;
};
export type MatrixEditorHandle = {
    element: HTMLElement;
    setValue: (nextValue: MatrixData) => void;
    focusCell: (row?: number, col?: number) => void;
    destroy: () => void;
};
/**
 * Creates a standalone interactive DOM matrix editor.
 * @param {MatrixEditorOptions} options
 * @returns {MatrixEditorHandle}
 */
export declare function createMatrixEditor(options: MatrixEditorOptions): MatrixEditorHandle;
