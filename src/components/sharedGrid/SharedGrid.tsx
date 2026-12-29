import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import { createGrid } from '../../../packages/grid-core/index.js';
import type {
  CellContext,
  CellPatch,
  ChangeEvent,
  ColorValue,
  ColumnDef,
  GridInstance,
  TypeRegistry,
} from '../../../packages/grid-core/types/index.js';
import '../../../packages/grid-core/grid-core.css';

export interface SharedGridHandle {
  patchCells: (patches: CellPatch[]) => void;
  updateCells: (patches: CellPatch[]) => void;
  flush: () => void;
  focusCell: (rowIndex: number, colIndex: number) => void;
  setRowExpanded: (rowKey: string, expanded?: boolean) => void;
  getInstance: () => GridInstance | null;
}

export interface SharedGridProps {
  columns: ColumnDef[];
  rows: Record<string, any>[];
  registry?: TypeRegistry;
  getRowKey?: (row: Record<string, any>, index: number) => string;
  reorderable?: boolean;
  resizableColumns?: boolean;
  compact?: boolean;
  ariaLabel?: string;
  emptyLabel?: string;
  popoverContainer?: HTMLElement | null;
  resolveColor?: (color: ColorValue) => string | null;
  resolvePickerLabel?: (id: string, ctx: CellContext) => string;
  onChange?: (event: ChangeEvent) => void;
  onReorder?: (event: {
    fromIndex: number;
    toIndex: number;
    rows: Record<string, any>[];
  }) => void;
  onAction?: (event: {
    rowKey: string;
    columnKey: string;
    row: Record<string, any>;
    ctx: CellContext;
  }) => void;
  onSelectionChange?: (event: {
    active: { row: number; col: number };
    anchor: { row: number; col: number };
  }) => void;
  onExpandChange?: (event: { rowKey: string; expanded: boolean }) => void;
  className?: string;
}

/**
 * Thin React adapter over the standalone zero-dependency `grid-core` DOM engine.
 * Keeps the underlying `GridInstance` mounted across React re-renders so
 * key-reconciled `setRows()` preserves focus, selection, expanded rows, and open editors.
 */
export const SharedGrid = forwardRef<SharedGridHandle, SharedGridProps>(
  function SharedGrid(
    {
      columns,
      rows,
      registry,
      getRowKey,
      reorderable = false,
      resizableColumns = true,
      compact = true,
      ariaLabel = 'Data Grid',
      emptyLabel = 'No rows',
      popoverContainer = null,
      resolveColor,
      resolvePickerLabel,
      onChange,
      onReorder,
      onAction,
      onSelectionChange,
      onExpandChange,
      className = '',
    },
    ref
  ) {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const gridRef = useRef<GridInstance | null>(null);

    const callbacksRef = useRef({
      getRowKey,
      resolveColor,
      resolvePickerLabel,
      onChange,
      onReorder,
      onAction,
      onSelectionChange,
      onExpandChange,
    });
    callbacksRef.current = {
      getRowKey,
      resolveColor,
      resolvePickerLabel,
      onChange,
      onReorder,
      onAction,
      onSelectionChange,
      onExpandChange,
    };

    const latestDataRef = useRef({ columns, rows });
    latestDataRef.current = { columns, rows };

    useEffect(() => {
      const container = hostRef.current;
      if (!container) return;

      const instance = createGrid(container, {
        columns: latestDataRef.current.columns,
        rows: latestDataRef.current.rows,
        registry,
        reorderable,
        resizableColumns,
        compact,
        ariaLabel,
        emptyLabel,
        popoverContainer,
        getRowKey: (row, idx) =>
          callbacksRef.current.getRowKey
            ? callbacksRef.current.getRowKey(row, idx)
            : String(row.id ?? row.key ?? idx),
        resolveColor: (color) =>
          callbacksRef.current.resolveColor
            ? callbacksRef.current.resolveColor(color)
            : null,
        resolvePickerLabel: (id, ctx) =>
          callbacksRef.current.resolvePickerLabel
            ? callbacksRef.current.resolvePickerLabel(id, ctx)
            : id,
        onChange: (ev) => callbacksRef.current.onChange?.(ev),
        onReorder: (ev) => callbacksRef.current.onReorder?.(ev),
        onAction: (ev) => callbacksRef.current.onAction?.(ev),
        onSelectionChange: (ev) => callbacksRef.current.onSelectionChange?.(ev),
        onExpandChange: (ev) => callbacksRef.current.onExpandChange?.(ev),
      });

      gridRef.current = instance;
      return () => {
        instance.destroy();
        gridRef.current = null;
      };
    }, [
      registry,
      reorderable,
      resizableColumns,
      compact,
      ariaLabel,
      emptyLabel,
      popoverContainer,
    ]);

    useEffect(() => {
      gridRef.current?.setColumns(columns);
    }, [columns]);

    useEffect(() => {
      gridRef.current?.setRows(rows);
    }, [rows]);

    useImperativeHandle(
      ref,
      () => ({
        patchCells: (patches) => gridRef.current?.patchCells(patches),
        updateCells: (patches) => gridRef.current?.updateCells(patches),
        flush: () => gridRef.current?.flush(),
        focusCell: (r, c) => gridRef.current?.focusCell(r, c),
        setRowExpanded: (rowKey, expanded) =>
          gridRef.current?.setRowExpanded(rowKey, expanded),
        getInstance: () => gridRef.current,
      }),
      []
    );

    return (
      <div
        ref={hostRef}
        className={`h-full w-full min-h-0 [--grid-bg:rgba(2,6,23,0.45)] [--grid-surface:rgba(15,23,42,0.85)] [--grid-header-bg:rgba(15,23,42,0.94)] [--grid-row-alt:rgba(15,23,42,0.32)] [--grid-row-hover:rgba(30,41,59,0.55)] [--grid-border:rgba(51,65,85,0.65)] [--grid-border-strong:rgba(71,85,105,0.85)] [--grid-fg:#e2e8f0] [--grid-fg-muted:#94a3b8] [--grid-accent:#22d3ee] [--grid-accent-bg:rgba(8,51,68,0.45)] [--grid-error:#fb7185] [--grid-error-bg:rgba(136,19,55,0.35)] [--grid-font-mono:'IBM_Plex_Mono',ui-monospace,monospace] [--grid-font-sans:'IBM_Plex_Sans',system-ui,sans-serif] [--grid-popover-z:60] ${className}`}
      />
    );
  }
);
