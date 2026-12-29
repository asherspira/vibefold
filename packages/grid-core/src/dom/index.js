// @ts-check

/**
 * @typedef {import('./popover.js').PopoverOptions} PopoverOptions
 * @typedef {import('./popover.js').PopoverHandle} PopoverHandle
 * @typedef {import('./matrixEditorDom.js').MatrixEditorOptions} MatrixEditorOptions
 * @typedef {import('./matrixEditorDom.js').MatrixEditorHandle} MatrixEditorHandle
 * @typedef {import('./gridDom.js').CellPatch} CellPatch
 * @typedef {import('./gridDom.js').GridConfig} GridConfig
 * @typedef {import('./gridDom.js').GridInstance} GridInstance
 */

export {
  registerGridRoot,
  unregisterGridRoot,
  registerPopoverRoot,
  unregisterPopoverRoot,
  isGridEventTarget,
  getRegisteredGridCounts,
} from './events.js';
export { getFocusableElements, openPopover } from './popover.js';
export { createMatrixEditor } from './matrixEditorDom.js';
export { createGrid } from './gridDom.js';
