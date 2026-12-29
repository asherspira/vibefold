// @ts-check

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
export function getVisibleColumns(columns) {
  return columns.filter((c) => !c.hidden);
}

/**
 * @returns {GridNavigationState}
 */
export function createNavigationState() {
  return { anchor: null, focus: null, expandedKeys: new Set() };
}

/**
 * @param {CellCoord | null} coord
 * @param {number} rowCount
 * @param {number} colCount
 * @returns {CellCoord | null}
 */
export function clampCoord(coord, rowCount, colCount) {
  if (!coord || rowCount <= 0 || colCount <= 0) return null;
  return {
    row: Math.max(0, Math.min(rowCount - 1, coord.row)),
    col: Math.max(0, Math.min(colCount - 1, coord.col)),
  };
}

/**
 * @param {GridNavigationState} state
 * @param {number} dRow
 * @param {number} dCol
 * @param {{ rowCount: number, colCount: number, wrap?: boolean, extendSelection?: boolean }} opts
 * @returns {GridNavigationState}
 */
export function moveFocus(state, dRow, dCol, opts) {
  const { rowCount, colCount, wrap = false, extendSelection = false } = opts;
  if (rowCount <= 0 || colCount <= 0) return { ...state, anchor: null, focus: null };
  const cur = clampCoord(state.focus, rowCount, colCount) ?? { row: 0, col: 0 };
  let nextRow = cur.row + dRow;
  let nextCol = cur.col + dCol;

  if (wrap) {
    if (nextCol >= colCount) {
      nextCol = 0;
      nextRow += 1;
    } else if (nextCol < 0) {
      nextCol = colCount - 1;
      nextRow -= 1;
    }
    nextRow = ((nextRow % rowCount) + rowCount) % rowCount;
    nextCol = ((nextCol % colCount) + colCount) % colCount;
  } else {
    nextRow = Math.max(0, Math.min(rowCount - 1, nextRow));
    nextCol = Math.max(0, Math.min(colCount - 1, nextCol));
  }

  const nextFocus = { row: nextRow, col: nextCol };
  const nextAnchor = extendSelection ? (clampCoord(state.anchor, rowCount, colCount) ?? cur) : nextFocus;
  return { ...state, anchor: nextAnchor, focus: nextFocus };
}

/**
 * @param {GridNavigationState} state
 * @param {boolean} backwards
 * @param {{ rowCount: number, colCount: number, wrapGrid?: boolean }} opts
 * @returns {{ state: GridNavigationState, exited: 'start' | 'end' | null }}
 */
export function moveTab(state, backwards, opts) {
  const { rowCount, colCount, wrapGrid = false } = opts;
  if (rowCount <= 0 || colCount <= 0) return { state, exited: backwards ? 'start' : 'end' };
  const cur = clampCoord(state.focus, rowCount, colCount) ?? { row: 0, col: 0 };
  const flat = cur.row * colCount + cur.col + (backwards ? -1 : 1);
  const total = rowCount * colCount;
  if (flat < 0) {
    if (!wrapGrid) return { state, exited: 'start' };
    const wrapped = { row: rowCount - 1, col: colCount - 1 };
    return { state: { ...state, anchor: wrapped, focus: wrapped }, exited: null };
  }
  if (flat >= total) {
    if (!wrapGrid) return { state, exited: 'end' };
    const wrapped = { row: 0, col: 0 };
    return { state: { ...state, anchor: wrapped, focus: wrapped }, exited: null };
  }
  const next = { row: Math.floor(flat / colCount), col: flat % colCount };
  return { state: { ...state, anchor: next, focus: next }, exited: null };
}

/**
 * @param {GridNavigationState} state
 * @param {'home' | 'end'} kind
 * @param {{ rowCount: number, colCount: number, ctrlKey?: boolean, extendSelection?: boolean }} opts
 * @returns {GridNavigationState}
 */
export function moveHomeEnd(state, kind, opts) {
  const { rowCount, colCount, ctrlKey = false, extendSelection = false } = opts;
  if (rowCount <= 0 || colCount <= 0) return state;
  const cur = clampCoord(state.focus, rowCount, colCount) ?? { row: 0, col: 0 };
  const nextFocus =
    kind === 'home'
      ? { row: ctrlKey ? 0 : cur.row, col: 0 }
      : { row: ctrlKey ? rowCount - 1 : cur.row, col: colCount - 1 };
  const nextAnchor = extendSelection ? (clampCoord(state.anchor, rowCount, colCount) ?? cur) : nextFocus;
  return { ...state, anchor: nextAnchor, focus: nextFocus };
}

/**
 * @param {GridNavigationState} state
 * @param {number} rowCount
 * @param {number} colCount
 * @returns {CellRange | null}
 */
export function getSelectedRange(state, rowCount, colCount) {
  const focus = clampCoord(state.focus, rowCount, colCount);
  if (!focus) return null;
  const anchor = clampCoord(state.anchor, rowCount, colCount) ?? focus;
  return {
    minRow: Math.min(anchor.row, focus.row),
    maxRow: Math.max(anchor.row, focus.row),
    minCol: Math.min(anchor.col, focus.col),
    maxCol: Math.max(anchor.col, focus.col),
  };
}

/**
 * @param {number} row
 * @param {number} col
 * @param {'up' | 'down' | 'left' | 'right'} dir
 * @param {number} rows
 * @param {number} cols
 * @returns {{ inside: true, row: number, col: number } | { inside: false, exitDir: 'up' | 'down' | 'left' | 'right' }}
 */
export function stepNestedMatrixNav(row, col, dir, rows, cols) {
  if (dir === 'up') return row > 0 ? { inside: true, row: row - 1, col } : { inside: false, exitDir: 'up' };
  if (dir === 'down') return row < rows - 1 ? { inside: true, row: row + 1, col } : { inside: false, exitDir: 'down' };
  if (dir === 'left') return col > 0 ? { inside: true, row, col: col - 1 } : { inside: false, exitDir: 'left' };
  return col < cols - 1 ? { inside: true, row, col: col + 1 } : { inside: false, exitDir: 'right' };
}

/**
 * @param {GridNavigationState} state
 * @param {string} rowKey
 * @param {boolean} [force]
 * @returns {GridNavigationState}
 */
export function toggleExpandedRow(state, rowKey, force) {
  const next = new Set(state.expandedKeys);
  const shouldOpen = force !== undefined ? force : !next.has(rowKey);
  if (shouldOpen) next.add(rowKey);
  else next.delete(rowKey);
  return { ...state, expandedKeys: next };
}

/**
 * @template T
 * @param {readonly T[]} rows
 * @param {number} fromIndex
 * @param {number} toIndex
 * @returns {T[]}
 */
export function reorderArray(rows, fromIndex, toIndex) {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= rows.length || toIndex >= rows.length) {
    return rows.slice();
  }
  const next = rows.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}
