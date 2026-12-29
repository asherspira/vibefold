export type ParseResult = import('./registry.js').ParseResult;
export type A11yDescriptor = import('./registry.js').A11yDescriptor;
export type CellContext = import('./registry.js').CellContext;
export type ColorValue = import('./registry.js').ColorValue;
export type CellEditorSpec = import('./registry.js').CellEditorSpec;
export type CellType = import('./registry.js').CellType;
export type ColumnDef = import('./registry.js').ColumnDef;
export type PropertyRowDef = import('./registry.js').PropertyRowDef;
export type ChangeItem = import('./registry.js').ChangeItem;
export type ChangeEvent = import('./registry.js').ChangeEvent;
export type TypeRegistry = import('./registry.js').TypeRegistry;
export type CellCoord = import('./navigation.js').CellCoord;
export type CellRange = import('./navigation.js').CellRange;
export type GridNavigationState = import('./navigation.js').GridNavigationState;
export type MatrixCellValue = import('./matrixMath.js').MatrixCellValue;
export type MatrixData = import('./matrixMath.js').MatrixData;
/**
 * @typedef {import('./registry.js').ParseResult} ParseResult
 * @typedef {import('./registry.js').A11yDescriptor} A11yDescriptor
 * @typedef {import('./registry.js').CellContext} CellContext
 * @typedef {import('./registry.js').ColorValue} ColorValue
 * @typedef {import('./registry.js').CellEditorSpec} CellEditorSpec
 * @typedef {import('./registry.js').CellType} CellType
 * @typedef {import('./registry.js').ColumnDef} ColumnDef
 * @typedef {import('./registry.js').PropertyRowDef} PropertyRowDef
 * @typedef {import('./registry.js').ChangeItem} ChangeItem
 * @typedef {import('./registry.js').ChangeEvent} ChangeEvent
 * @typedef {import('./registry.js').TypeRegistry} TypeRegistry
 * @typedef {import('./navigation.js').CellCoord} CellCoord
 * @typedef {import('./navigation.js').CellRange} CellRange
 * @typedef {import('./navigation.js').GridNavigationState} GridNavigationState
 * @typedef {import('./matrixMath.js').MatrixCellValue} MatrixCellValue
 * @typedef {import('./matrixMath.js').MatrixData} MatrixData
 */
export { MIXED, isMixed, isNullish, hasMixedComponent } from './symbols.js';
export { cleanFloat, stepPrecision, snapToStep, formatCleanNumber } from './numberFormat.js';
export { normalizeMatrixTextInput, splitMatrixRowTokens, extractMatrixLines, parseMatrixBlockTokens, formatMatrixTextBlock, applyClippedMatrixPaste, createIdentityMatrix, createZeroMatrix, transposeMatrix, negateMatrix, toNumericMatrix, computeDeterminant, computeTrace, invertMatrix, } from './matrixMath.js';
export { createTypeRegistry, resolveCellSchema } from './registry.js';
export { isPrintableKey, safeEquals, safeSerializeValue, formatCellValue, getEnumChoices, formatColorValue, parseColorInput, textType, numberType, booleanType, enumType, colorType, thumbnailType, actionType, expandType, matrixType, vectorType, pickerType, readonlyType, BUILTIN_CELL_TYPES, createDefaultRegistry, } from './builtinTypes.js';
export { getVisibleColumns, createNavigationState, clampCoord, moveFocus, moveTab, moveHomeEnd, getSelectedRange, stepNestedMatrixNav, toggleExpandedRow, reorderArray, } from './navigation.js';
export { serializeSelectionToTsv, parseTsvBlock, planGridPaste } from './clipboard.js';
