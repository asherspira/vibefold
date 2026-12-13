import React, { createContext, useContext } from 'react';

export interface DragFadeContextValue {
  /** True while a slider or scrubber drag is actively in progress inside the shell. */
  isDraggingValue: boolean;
  /** Unique identifier of the currently dragging control so it stays crisp while siblings fade. */
  draggingControlId: string | null;
  /** Called by TouchNumberField / AnimateBar scrubber on drag start and drag end. */
  setDraggingControl: (controlId: string | null) => void;
}

export const DragFadeContext = createContext<DragFadeContextValue>({
  isDraggingValue: false,
  draggingControlId: null,
  setDraggingControl: () => {},
});

export function useDragFade(): DragFadeContextValue {
  return useContext(DragFadeContext);
}
