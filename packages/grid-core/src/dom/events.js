// @ts-check

/** @type {Set<HTMLElement>} */
const registeredGridRoots = new Set();

/** @type {Set<HTMLElement>} */
const registeredPopoverRoots = new Set();

/**
 * Registers a grid root element so `isGridEventTarget` recognizes events inside it.
 * @param {HTMLElement} el
 * @returns {void}
 */
export function registerGridRoot(el) {
  if (el) registeredGridRoots.add(el);
}

/**
 * Unregisters a grid root element on `destroy()`.
 * @param {HTMLElement} el
 * @returns {void}
 */
export function unregisterGridRoot(el) {
  if (el) registeredGridRoots.delete(el);
}

/**
 * Registers a portaled popover element so `isGridEventTarget` recognizes events inside it.
 * @param {HTMLElement} el
 * @returns {void}
 */
export function registerPopoverRoot(el) {
  if (el) registeredPopoverRoots.add(el);
}

/**
 * Unregisters a portaled popover element on close/destroy.
 * @param {HTMLElement} el
 * @returns {void}
 */
export function unregisterPopoverRoot(el) {
  if (el) registeredPopoverRoots.delete(el);
}

/**
 * @param {any} node
 * @param {HTMLElement | null} [specificRoot]
 * @returns {boolean}
 */
function nodeMatchesGrid(node, specificRoot) {
  if (!node || typeof node !== 'object') return false;
  if (specificRoot) {
    if (node === specificRoot) return true;
    if (typeof specificRoot.contains === 'function' && specificRoot.contains(node)) return true;
    if (node.dataset && node.dataset.gridCorePopoverFor && node.dataset.gridCorePopoverFor === specificRoot.dataset?.gridCoreId) {
      return true;
    }
    for (const pop of registeredPopoverRoots) {
      if (
        pop.dataset?.gridCorePopoverFor === specificRoot.dataset?.gridCoreId &&
        (node === pop || (typeof pop.contains === 'function' && pop.contains(node)))
      ) {
        return true;
      }
    }
    return false;
  }

  for (const root of registeredGridRoots) {
    if (node === root || (typeof root.contains === 'function' && root.contains(node))) return true;
  }
  for (const pop of registeredPopoverRoots) {
    if (node === pop || (typeof pop.contains === 'function' && pop.contains(node))) return true;
  }
  if (typeof node.closest === 'function') {
    if (node.closest('[data-grid-core-root], [data-grid-core-popover]')) return true;
  }
  return false;
}

/**
 * Returns `true` when an Event or EventTarget originated inside any active `grid-core`
 * instance or one of its portaled popovers.
 * @param {Event | EventTarget | Node | null | undefined} eventOrTarget
 * @param {{ root?: HTMLElement | null }} [options]
 * @returns {boolean}
 */
export function isGridEventTarget(eventOrTarget, options) {
  if (!eventOrTarget) return false;
  const specificRoot = options?.root ?? null;

  if (typeof (/** @type {any} */ (eventOrTarget).composedPath) === 'function') {
    const path = /** @type {Event} */ (eventOrTarget).composedPath();
    if (Array.isArray(path) && path.length > 0) {
      for (let i = 0; i < path.length; i++) {
        if (nodeMatchesGrid(path[i], specificRoot)) return true;
      }
    }
  }

  const target = /** @type {any} */ (eventOrTarget).target ?? eventOrTarget;
  return nodeMatchesGrid(target, specificRoot);
}

/**
 * Returns the number of currently registered roots and popovers.
 * @returns {{ grids: number, popovers: number }}
 */
export function getRegisteredGridCounts() {
  return {
    grids: registeredGridRoots.size,
    popovers: registeredPopoverRoots.size,
  };
}
