import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Minus, Plus, RotateCcw } from 'lucide-react';
import { clampAndStep, nudgeWrappedAngle } from '../../utils/explorerSelection';
import { useDragFade } from './DragFadeContext';

export interface TouchNumberPreset {
  label: string;
  value: number;
}

export interface TouchNumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  display?: string;
  presets?: readonly TouchNumberPreset[];
  resetValue?: number;
  disabled?: boolean;
  suffix?: string;
  /** Optional custom +/- nudge delta (e.g. 5 for 5° yaw/pitch steps). Defaults to `step`. */
  nudgeStep?: number;
  /** When true, +/- nudge wraps around [min, max] (used for -180..180° angles). */
  wrapNudge?: boolean;
  accent?: 'fuchsia' | 'amber' | 'sky';
  /** Controlled open state (used by Vec3Field so only one axis opens at a time). */
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Optional drag lifecycle callback in addition to DragFadeContext. */
  onDragStateChange?: (dragging: boolean) => void;
  /** Optional footer caption inside the expanded editor (e.g. "ACES Filmic"). */
  caption?: string;
  /** When true, renders only the resting compact trigger cell; caller renders the editor panel separately via TouchNumberEditor. */
  compactCell?: boolean;
}

interface TouchNumberEditorProps {
  controlId: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  nudgeStep?: number;
  wrapNudge?: boolean;
  suffix?: string;
  presets?: readonly TouchNumberPreset[];
  resetValue?: number;
  disabled?: boolean;
  accent: 'fuchsia' | 'amber' | 'sky';
  caption?: string;
  onChange: (value: number) => void;
  onDragStateChange?: (dragging: boolean) => void;
}

const ACCENT_STYLES = {
  fuchsia: {
    valText: 'text-fuchsia-200',
    activeBorder: 'border-fuchsia-400/75',
    fillBg: 'bg-fuchsia-500/80',
    thumbBorder: 'border-fuchsia-300',
    presetActive: 'border-fuchsia-400 bg-fuchsia-950/90 text-fuchsia-100',
    focusRing: 'focus:border-fuchsia-400',
  },
  amber: {
    valText: 'text-amber-200',
    activeBorder: 'border-amber-400/75',
    fillBg: 'bg-amber-400/85',
    thumbBorder: 'border-amber-300',
    presetActive: 'border-amber-400 bg-amber-950/90 text-amber-100',
    focusRing: 'focus:border-amber-400',
  },
  sky: {
    valText: 'text-sky-200',
    activeBorder: 'border-sky-400/75',
    fillBg: 'bg-sky-400/85',
    thumbBorder: 'border-sky-300',
    presetActive: 'border-sky-400 bg-sky-950/90 text-sky-100',
    focusRing: 'focus:border-sky-400',
  },
} as const;

export const TouchNumberEditor: React.FC<TouchNumberEditorProps> = ({
  controlId,
  label,
  value,
  min,
  max,
  step,
  nudgeStep,
  wrapNudge = false,
  suffix,
  presets,
  resetValue,
  disabled = false,
  accent,
  caption,
  onChange,
  onDragStateChange,
}) => {
  const { setDraggingControl, draggingControlId } = useDragFade();
  const [draft, setDraft] = useState<string>(() => String(value));
  const [editingText, setEditingText] = useState(false);
  const [localDragging, setLocalDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const style = ACCENT_STYLES[accent];
  const isThisDragging = localDragging || draggingControlId === controlId;

  useEffect(() => {
    if (!editingText) {
      setDraft(String(Number(value.toFixed(4))));
    }
  }, [value, editingText]);

  useEffect(() => {
    return () => {
      if (activePointerIdRef.current !== null) {
        setDraggingControl(null);
        onDragStateChange?.(false);
      }
    };
  }, [onDragStateChange, setDraggingControl]);

  const span = Math.max(1e-9, max - min);
  const pct = Math.max(0, Math.min(100, ((value - min) / span) * 100));
  const delta = nudgeStep ?? step;

  const updateFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const next = clampAndStep(min + ratio * span, min, max, step);
    if (Math.abs(next - value) > 1e-9) {
      onChange(next);
    }
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    activePointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setLocalDragging(true);
    setDraggingControl(controlId);
    onDragStateChange?.(true);
    updateFromClientX(e.clientX);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    updateFromClientX(e.clientX);
  };

  const endTrackDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setLocalDragging(false);
    setDraggingControl(null);
    onDragStateChange?.(false);
  };

  const commitDraft = () => {
    setEditingText(false);
    const parsed = parseFloat(draft.replace(/[^\d.eE+-]/g, ''));
    if (Number.isFinite(parsed)) {
      const next = clampAndStep(parsed, min, max, step);
      onChange(next);
      setDraft(String(next));
    } else {
      setDraft(String(Number(value.toFixed(4))));
    }
  };

  const handleNudge = (dir: -1 | 1) => {
    if (disabled) return;
    const next = wrapNudge
      ? nudgeWrappedAngle(value, dir * delta, min, max, step)
      : clampAndStep(value + dir * delta, min, max, step);
    onChange(next);
  };

  return (
    <div
      data-touch-editor-active={isThisDragging ? 'true' : undefined}
      className={`mt-1.5 flex flex-col gap-2 rounded-md border bg-[var(--theme-panel-alt)] p-2 transition-opacity ${
        style.activeBorder
      }`}
    >
      {/* Numeric entry + +/- steppers + optional Reset */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => handleNudge(-1)}
          aria-label={`Decrease ${label}`}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-slate-700 bg-slate-900 text-slate-200 transition hover:border-slate-500 hover:text-white active:scale-95 disabled:opacity-40"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <div className="flex min-w-0 flex-1 items-center rounded border border-slate-700 bg-slate-950 px-2 py-1 focus-within:border-fuchsia-400">
          <input
            type="text"
            inputMode="decimal"
            aria-label={`${label} value`}
            disabled={disabled}
            value={draft}
            onFocus={() => setEditingText(true)}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitDraft();
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setEditingText(false);
                setDraft(String(Number(value.toFixed(4))));
                e.currentTarget.blur();
              }
            }}
            className="w-full min-w-0 bg-transparent text-center font-mono text-xs text-slate-100 outline-none tabular-nums"
          />
          {suffix && <span className="ml-1 font-mono text-[10px] text-slate-400">{suffix}</span>}
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={() => handleNudge(1)}
          aria-label={`Increase ${label}`}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-slate-700 bg-slate-900 text-slate-200 transition hover:border-slate-500 hover:text-white active:scale-95 disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        {resetValue !== undefined && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(clampAndStep(resetValue, min, max, step))}
            aria-label={`Reset ${label}`}
            title={`Reset to ${resetValue}${suffix ?? ''}`}
            className="flex h-8 shrink-0 items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 text-[10px] font-medium text-slate-300 transition hover:border-slate-500 hover:text-white disabled:opacity-40"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        )}
      </div>

      {/* Tall touch-safe pointer slider track (thumb >= 28px, no native range input) */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-disabled={disabled}
        onPointerDown={handleTrackPointerDown}
        onPointerMove={handleTrackPointerMove}
        onPointerUp={endTrackDrag}
        onPointerCancel={endTrackDrag}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault();
            handleNudge(-1);
          } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault();
            handleNudge(1);
          } else if (e.key === 'Home') {
            e.preventDefault();
            onChange(min);
          } else if (e.key === 'End') {
            e.preventDefault();
            onChange(max);
          }
        }}
        className={`relative flex h-9 w-full cursor-ew-resize select-none items-center touch-none rounded px-3.5 outline-none focus-visible:ring-1 focus-visible:ring-fuchsia-400 ${
          disabled ? 'pointer-events-none opacity-45' : ''
        }`}
      >
        <div className="relative h-2 w-full rounded-full bg-slate-800/95">
          <div
            className={`absolute inset-y-0 left-0 rounded-full ${style.fillBg}`}
            style={{ width: `${pct}%` }}
          />
          <div
            className={`absolute top-1/2 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 bg-[var(--theme-panel)] shadow-md transition-transform ${
              style.thumbBorder
            } ${isThisDragging ? 'scale-110' : ''}`}
            style={{ left: `${pct}%` }}
          >
            <span className="h-2.5 w-0.5 rounded-full bg-slate-200/90" />
          </div>
        </div>
      </div>

      {/* Presets and/or caption */}
      {(presets && presets.length > 0) || caption ? (
        <div className="flex flex-wrap items-center justify-between gap-1">
          {presets && presets.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {presets.map((preset) => {
                const isActive = Math.abs(value - preset.value) < Math.max(step / 2, 1e-4);
                return (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={disabled}
                    onClick={() => onChange(clampAndStep(preset.value, min, max, step))}
                    className={`rounded border px-2 py-1 font-mono text-[10px] transition ${
                      isActive
                        ? style.presetActive
                        : 'border-slate-700/90 bg-slate-900/90 text-slate-300 hover:border-slate-500 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          )}
          {caption && <span className="font-mono text-[9px] text-slate-400">{caption}</span>}
        </div>
      ) : null}
    </div>
  );
};

export const TouchNumberField: React.FC<TouchNumberFieldProps> = ({
  label,
  value,
  min,
  max,
  step,
  onChange,
  display,
  presets,
  resetValue,
  disabled = false,
  suffix,
  nudgeStep,
  wrapNudge = false,
  accent = 'fuchsia',
  isOpen: controlledOpen,
  onOpenChange,
  onDragStateChange,
  caption,
  compactCell = false,
}) => {
  const controlId = useId();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (onOpenChange) onOpenChange(next);
    else setUncontrolledOpen(next);
  };

  const formattedValue =
    display ?? `${Number(value.toFixed(4))}${suffix ? suffix : ''}`;
  const style = ACCENT_STYLES[accent];

  if (compactCell) {
    return (
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`flex min-h-[42px] w-full flex-col items-start justify-center rounded border px-2 py-1 text-left transition ${
          open
            ? `${style.activeBorder} bg-[var(--theme-panel-alt)]`
            : 'border-slate-700/85 bg-slate-900/90 hover:border-slate-500'
        } disabled:cursor-not-allowed disabled:opacity-45`}
      >
        <span className="text-[9.5px] font-medium text-slate-400 whitespace-nowrap truncate w-full">
          {label}
        </span>
        <span className={`font-mono text-[11px] font-semibold tabular-nums ${style.valText}`}>
          {formattedValue}
        </span>
      </button>
    );
  }

  return (
    <div className="flex flex-col">
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`flex min-h-[38px] w-full items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-left transition ${
          open
            ? `${style.activeBorder} bg-[var(--theme-panel-alt)]`
            : 'border-slate-800 bg-slate-900/85 hover:border-slate-600'
        } disabled:cursor-not-allowed disabled:opacity-45`}
      >
        <span className="truncate text-[11px] font-medium text-slate-200">{label}</span>
        <span className="flex shrink-0 items-center gap-1.5">
          <span className={`font-mono text-[11px] font-semibold tabular-nums ${style.valText}`}>
            {formattedValue}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
              open ? 'rotate-180 text-slate-200' : ''
            }`}
          />
        </span>
      </button>

      {open && (
        <TouchNumberEditor
          controlId={controlId}
          label={label}
          value={value}
          min={min}
          max={max}
          step={step}
          nudgeStep={nudgeStep}
          wrapNudge={wrapNudge}
          suffix={suffix}
          presets={presets}
          resetValue={resetValue}
          disabled={disabled}
          accent={accent}
          caption={caption}
          onChange={onChange}
          onDragStateChange={onDragStateChange}
        />
      )}
    </div>
  );
};
