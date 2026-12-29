// @ts-check

import { registerPopoverRoot, unregisterPopoverRoot } from './events.js';

/**
 * @typedef {Object} PopoverOptions
 * @property {HTMLElement} anchorEl
 * @property {HTMLElement} contentEl
 * @property {HTMLElement | null} [container]
 * @property {'popover' | 'modal'} [presentation='popover']
 * @property {string} [gridId]
 * @property {HTMLElement | null} [returnFocusEl]
 * @property {string} [label='Grid popover']
 * @property {() => void} [onClose]
 */

/**
 * @typedef {Object} PopoverHandle
 * @property {HTMLElement} element
 * @property {() => void} reposition
 * @property {(restoreFocus?: boolean) => void} close
 */

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * @param {HTMLElement} root
 * @returns {HTMLElement[]}
 */
export function getFocusableElements(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  const list = Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR));
  return /** @type {HTMLElement[]} */ (
    list.filter((el) => {
      if (/** @type {any} */ (el).disabled) return false;
      if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return false;
      return true;
    })
  );
}

/**
 * Opens a portaled popover or modal dialog with viewport clamping, focus trapping,
 * `Escape` close (Stage 1), outside-click dismissal, and focus restoration.
 * @param {PopoverOptions} options
 * @returns {PopoverHandle}
 */
export function openPopover(options) {
  const {
    anchorEl,
    contentEl,
    container,
    presentation = 'popover',
    gridId = '',
    returnFocusEl = anchorEl,
    label = 'Grid popover',
    onClose,
  } = options;

  const doc = anchorEl?.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
  if (!doc) throw new Error('openPopover requires a DOM document');
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);
  const portalHost = container ?? doc.body ?? doc.documentElement;

  const wrapper = doc.createElement('div');
  wrapper.className = presentation === 'modal' ? 'gc-popover-backdrop' : 'gc-popover';
  wrapper.dataset.gridCorePopover = 'true';
  if (gridId) wrapper.dataset.gridCorePopoverFor = gridId;
  wrapper.setAttribute('role', 'dialog');
  wrapper.setAttribute('aria-modal', 'true');
  wrapper.setAttribute('aria-label', label);
  wrapper.tabIndex = -1;

  /** @type {HTMLElement} */
  let surfaceEl = wrapper;
  if (presentation === 'modal') {
    const dialog = doc.createElement('div');
    dialog.className = 'gc-popover-modal';
    dialog.appendChild(contentEl);
    wrapper.appendChild(dialog);
    surfaceEl = dialog;
  } else {
    wrapper.appendChild(contentEl);
  }

  portalHost.appendChild(wrapper);
  registerPopoverRoot(wrapper);

  let closed = false;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const signal = controller?.signal;

  function reposition() {
    if (closed || presentation === 'modal') return;
    if (!anchorEl || typeof anchorEl.getBoundingClientRect !== 'function') return;
    const anchorRect = anchorEl.getBoundingClientRect();
    const popRect =
      typeof wrapper.getBoundingClientRect === 'function'
        ? wrapper.getBoundingClientRect()
        : { width: 260, height: 220 };
    const vw = win?.innerWidth ?? 1280;
    const vh = win?.innerHeight ?? 800;
    const margin = 8;
    const gap = 4;

    const popW = popRect.width || 260;
    const popH = popRect.height || 220;

    let top = anchorRect.bottom + gap;
    if (top + popH > vh - margin && anchorRect.top - gap - popH >= margin) {
      top = anchorRect.top - gap - popH;
    }
    top = Math.max(margin, Math.min(vh - margin - popH, top));

    let left = anchorRect.left;
    if (left + popW > vw - margin) {
      left = vw - margin - popW;
    }
    left = Math.max(margin, left);

    wrapper.style.top = `${Math.round(top)}px`;
    wrapper.style.left = `${Math.round(left)}px`;
  }

  /** @param {boolean} [restoreFocus=true] */
  function close(restoreFocus = true) {
    if (closed) return;
    closed = true;
    if (controller) {
      controller.abort();
    } else {
      doc.removeEventListener('pointerdown', onDocumentPointerDown, true);
      doc.removeEventListener('mousedown', onDocumentPointerDown, true);
      wrapper.removeEventListener('keydown', onKeyDown);
      win?.removeEventListener('resize', reposition);
      win?.removeEventListener('scroll', reposition, true);
    }
    unregisterPopoverRoot(wrapper);
    if (wrapper.parentNode) {
      wrapper.parentNode.removeChild(wrapper);
    }
    if (restoreFocus && returnFocusEl && typeof returnFocusEl.focus === 'function') {
      try {
        returnFocusEl.focus();
      } catch {
        // Ignore focus errors if detached
      }
    }
    if (typeof onClose === 'function') onClose();
  }

  /** @param {Event} ev */
  function onDocumentPointerDown(ev) {
    if (closed) return;
    const target = /** @type {Node | null} */ (ev.target);
    if (!target) return;
    if (presentation === 'modal') {
      if (target === wrapper) close(true);
      return;
    }
    if (wrapper === target || (typeof wrapper.contains === 'function' && wrapper.contains(target))) return;
    if (anchorEl && (anchorEl === target || (typeof anchorEl.contains === 'function' && anchorEl.contains(target)))) return;
    close(true);
  }

  /** @param {KeyboardEvent} ev */
  function onKeyDown(ev) {
    if (closed) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      close(true);
      return;
    }
    if (ev.key === 'Tab') {
      const focusables = getFocusableElements(surfaceEl);
      if (focusables.length === 0) {
        ev.preventDefault();
        wrapper.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = doc.activeElement;
      if (ev.shiftKey) {
        if (active === first || active === wrapper || !surfaceEl.contains(active)) {
          ev.preventDefault();
          last.focus();
        }
      } else if (active === last || !surfaceEl.contains(active)) {
        ev.preventDefault();
        first.focus();
      }
    }
  }

  const listenerOpts = signal ? { capture: true, signal } : true;
  doc.addEventListener('pointerdown', onDocumentPointerDown, listenerOpts);
  doc.addEventListener('mousedown', onDocumentPointerDown, listenerOpts);
  wrapper.addEventListener('keydown', onKeyDown, signal ? { signal } : false);
  if (win && presentation === 'popover') {
    win.addEventListener('resize', reposition, signal ? { signal } : false);
    win.addEventListener('scroll', reposition, listenerOpts);
  }

  reposition();

  const initialFocusables = getFocusableElements(surfaceEl);
  if (initialFocusables.length > 0 && typeof initialFocusables[0].focus === 'function') {
    initialFocusables[0].focus();
  } else if (typeof wrapper.focus === 'function') {
    wrapper.focus();
  }

  return { element: wrapper, reposition, close };
}
