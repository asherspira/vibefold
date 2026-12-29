export type PopoverOptions = {
    anchorEl: HTMLElement;
    contentEl: HTMLElement;
    container?: HTMLElement | null;
    presentation?: 'popover' | 'modal';
    gridId?: string;
    returnFocusEl?: HTMLElement | null;
    label?: string;
    onClose?: () => void;
};
export type PopoverHandle = {
    element: HTMLElement;
    reposition: () => void;
    close: (restoreFocus?: boolean) => void;
};
/**
 * @param {HTMLElement} root
 * @returns {HTMLElement[]}
 */
export declare function getFocusableElements(root: HTMLElement): HTMLElement[];
/**
 * Opens a portaled popover or modal dialog with viewport clamping, focus trapping,
 * `Escape` close (Stage 1), outside-click dismissal, and focus restoration.
 * @param {PopoverOptions} options
 * @returns {PopoverHandle}
 */
export declare function openPopover(options: PopoverOptions): PopoverHandle;
