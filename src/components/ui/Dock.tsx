import React from 'react';
import { X } from 'lucide-react';
import { useDragFade } from './DragFadeContext';

export interface DockTool {
  id: string;
  label: string;
  icon: React.ReactNode;
  content?: React.ReactNode;
  /** Optional small alert badge count (e.g. overlap count). */
  badge?: number;
  /** Subtle indicator that a background feature managed by this tool is active (e.g. 3D guides, isometric layers). */
  indicatorActive?: boolean;
  /** When true, clicking activates the tool without rendering a standard DockPopover (e.g. AnimateBar or direct toggle). */
  customSurface?: boolean;
}

export interface DockPopoverProps {
  title: string;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  widthClassName?: string;
}

/**
 * Corner registration ticks reinforcing the matte instrument surface direction
 * without adding heavy decorative chrome.
 */
export const CornerTicks: React.FC = () => (
  <span aria-hidden="true" className="pointer-events-none absolute inset-0">
    <span className="absolute left-0 top-0 h-2 w-2 border-l border-t border-slate-400/50" />
    <span className="absolute right-0 top-0 h-2 w-2 border-r border-t border-slate-400/50" />
    <span className="absolute bottom-0 left-0 h-2 w-2 border-b border-l border-slate-400/50" />
    <span className="absolute bottom-0 right-0 h-2 w-2 border-b border-r border-slate-400/50" />
  </span>
);

export const DockPopover: React.FC<DockPopoverProps> = ({
  title,
  subtitle,
  onClose,
  children,
  widthClassName = 'w-[min(23rem,calc(100vw-2rem))]',
}) => {
  const { isDraggingValue } = useDragFade();

  return (
    <section
      aria-label={title}
      data-popover-fading={isDraggingValue ? 'true' : undefined}
      className={`relative flex max-h-[calc(100dvh-9.5rem)] flex-col overflow-hidden rounded-lg border border-slate-700/90 bg-[var(--theme-panel)] text-slate-100 shadow-2xl transition-[opacity,background-color,border-color] duration-150 ${widthClassName}`}
    >
      <CornerTicks />
      <div
        data-popover-chrome="true"
        className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-800 bg-[var(--theme-panel-alt)] px-3 py-2 transition-opacity duration-150"
      >
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-xs font-semibold tracking-wide text-slate-100">
            {title}
          </h2>
          {subtitle && (
            <span className="shrink-0 font-mono text-[10px] text-slate-400 tabular-nums">
              {subtitle}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${title}`}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-700/80 bg-slate-900 text-slate-400 transition hover:border-slate-500 hover:text-slate-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div
        data-popover-body="true"
        className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain p-3"
      >
        {children}
      </div>
    </section>
  );
};

export interface DockProps {
  tools: readonly DockTool[];
  activeId: string | null;
  onActiveChange: (nextId: string | null) => void;
  /** Optional title/subtitle override map or default to tool.label. */
  popoverSubtitles?: Record<string, React.ReactNode>;
  /** Optional custom surface rendered above the dock (e.g. AnimateBar). */
  aboveDockSlot?: React.ReactNode;
  /** Temporarily dim and pass pointer events through the open popover (e.g. while dragging a glyph onto canvas). */
  popoverDimmed?: boolean;
  ariaLabel?: string;
}

export const Dock: React.FC<DockProps> = ({
  tools,
  activeId,
  onActiveChange,
  popoverSubtitles,
  aboveDockSlot,
  popoverDimmed = false,
  ariaLabel = 'Workspace tools dock',
}) => {
  const activeTool = tools.find((t) => t.id === activeId) ?? null;
  const showStandardPopover = Boolean(activeTool && !activeTool.customSurface && activeTool.content);

  return (
    <div className="pointer-events-none absolute bottom-4 left-4 z-30 flex max-w-[calc(100vw-2rem)] flex-col items-start gap-2">
      {aboveDockSlot && <div className="pointer-events-auto">{aboveDockSlot}</div>}

      {showStandardPopover && activeTool && (
        <div
          className={`transition-opacity duration-150 ${
            popoverDimmed ? 'pointer-events-none opacity-25' : 'pointer-events-auto opacity-100'
          }`}
        >
          <DockPopover
            title={activeTool.label}
            subtitle={popoverSubtitles?.[activeTool.id]}
            onClose={() => onActiveChange(null)}
          >
            {activeTool.content}
          </DockPopover>
        </div>
      )}

      <nav
        aria-label={ariaLabel}
        className="pointer-events-auto relative flex items-center gap-1 rounded-lg border border-slate-700/90 bg-[var(--theme-panel)] p-1.5 shadow-2xl"
      >
        <CornerTicks />
        {tools.slice(0, 7).map((tool) => {
          const isActive = activeId === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              aria-pressed={isActive}
              aria-label={tool.label}
              title={tool.label}
              onClick={() => onActiveChange(isActive ? null : tool.id)}
              className={`relative flex h-11 min-w-[54px] flex-col items-center justify-center gap-0.5 rounded border px-1.5 transition ${
                isActive
                  ? 'border-fuchsia-400/90 bg-fuchsia-950/90 text-fuchsia-100'
                  : tool.indicatorActive
                    ? 'border-cyan-500/60 bg-cyan-950/50 text-cyan-100 hover:border-cyan-400'
                    : 'border-slate-800 bg-[var(--theme-panel-alt)] text-slate-300 hover:border-slate-600 hover:text-slate-100'
              }`}
            >
              <span className="flex h-4 w-4 items-center justify-center">{tool.icon}</span>
              <span className="whitespace-nowrap text-[9.5px] font-semibold leading-none tracking-tight">
                {tool.label}
              </span>
              {tool.badge !== undefined && tool.badge > 0 && (
                <span className="absolute right-1 top-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-sm bg-rose-600 px-0.5 font-mono text-[8px] font-bold text-white tabular-nums">
                  {tool.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
};
