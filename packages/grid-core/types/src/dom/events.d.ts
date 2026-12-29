/**
 * Registers a grid root element so `isGridEventTarget` recognizes events inside it.
 * @param {HTMLElement} el
 * @returns {void}
 */
export declare function registerGridRoot(el: HTMLElement): void;
/**
 * Unregisters a grid root element on `destroy()`.
 * @param {HTMLElement} el
 * @returns {void}
 */
export declare function unregisterGridRoot(el: HTMLElement): void;
/**
 * Registers a portaled popover element so `isGridEventTarget` recognizes events inside it.
 * @param {HTMLElement} el
 * @returns {void}
 */
export declare function registerPopoverRoot(el: HTMLElement): void;
/**
 * Unregisters a portaled popover element on close/destroy.
 * @param {HTMLElement} el
 * @returns {void}
 */
export declare function unregisterPopoverRoot(el: HTMLElement): void;
/**
 * Returns `true` when an Event or EventTarget originated inside any active `grid-core`
 * instance or one of its portaled popovers.
 * @param {Event | EventTarget | Node | null | undefined} eventOrTarget
 * @param {{ root?: HTMLElement | null }} [options]
 * @returns {boolean}
 */
export declare function isGridEventTarget(eventOrTarget: Event | EventTarget | Node | null | undefined, options?: {
    root?: HTMLElement | null;
}): boolean;
/**
 * Returns the number of currently registered roots and popovers.
 * @returns {{ grids: number, popovers: number }}
 */
export declare function getRegisteredGridCounts(): {
    grids: number;
    popovers: number;
};
