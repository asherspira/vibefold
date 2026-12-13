import React, { useId, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  TouchNumberEditor,
  TouchNumberField,
  type TouchNumberPreset,
} from './TouchNumberField';

type PerAxis<T> = T | readonly [T, T, T];

function pickAxis<T>(spec: PerAxis<T>, axis: 0 | 1 | 2): T {
  return Array.isArray(spec) ? (spec as readonly [T, T, T])[axis] : (spec as T);
}

export interface Vec3FieldProps {
  /** Optional header title above the 3-cell row. */
  label?: string;
  axisLabels: readonly [string, string, string];
  values: readonly [number, number, number];
  min: PerAxis<number>;
  max: PerAxis<number>;
  step: PerAxis<number>;
  onChange: (next: [number, number, number], editedAxis: 0 | 1 | 2) => void;
  display?: (value: number, axis: 0 | 1 | 2) => string;
  presets?: readonly TouchNumberPreset[];
  suffix?: string;
  accent?: 'fuchsia' | 'amber' | 'sky';
  disabled?: boolean;
  /** Optional row-level Reset action. */
  onReset?: () => void;
  resetLabel?: string;
  /** Optional row-level Match action (e.g. "Match Mouth A"). */
  onMatch?: () => void;
  matchLabel?: string;
  /** Optional extra element rendered on the header row (e.g. link-lock button). */
  headerAccessory?: React.ReactNode;
}

export const Vec3Field: React.FC<Vec3FieldProps> = ({
  label,
  axisLabels,
  values,
  min,
  max,
  step,
  onChange,
  display,
  presets,
  suffix,
  accent = 'fuchsia',
  disabled = false,
  onReset,
  resetLabel = 'Reset',
  onMatch,
  matchLabel = 'Match',
  headerAccessory,
}) => {
  const baseId = useId();
  const [activeAxis, setActiveAxis] = useState<0 | 1 | 2 | null>(null);

  const hasHeader = Boolean(label || headerAccessory || onMatch || onReset);

  return (
    <div className="flex flex-col gap-1.5">
      {hasHeader && (
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {label && (
              <span className="truncate text-[10px] font-semibold text-slate-300">{label}</span>
            )}
            {headerAccessory}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {onMatch && (
              <button
                type="button"
                disabled={disabled}
                onClick={onMatch}
                className="rounded border border-sky-500/40 bg-sky-950/50 px-1.5 py-0.5 font-mono text-[9.5px] text-sky-200 transition hover:border-sky-400 hover:text-white disabled:opacity-40"
              >
                {matchLabel}
              </button>
            )}
            {onReset && (
              <button
                type="button"
                disabled={disabled}
                onClick={onReset}
                className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900/90 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300 transition hover:border-slate-500 hover:text-white disabled:opacity-40"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                <span>{resetLabel}</span>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-1.5">
        {([0, 1, 2] as const).map((axis) => (
          <TouchNumberField
            key={axisLabels[axis]}
            compactCell
            label={axisLabels[axis]}
            value={values[axis]}
            min={pickAxis(min, axis)}
            max={pickAxis(max, axis)}
            step={pickAxis(step, axis)}
            display={display ? display(values[axis], axis) : undefined}
            suffix={suffix}
            accent={accent}
            disabled={disabled}
            isOpen={activeAxis === axis}
            onOpenChange={(nextOpen) => setActiveAxis(nextOpen ? axis : null)}
            onChange={(v) => {
              const next: [number, number, number] = [values[0], values[1], values[2]];
              next[axis] = v;
              onChange(next, axis);
            }}
          />
        ))}
      </div>

      {activeAxis !== null && (
        <TouchNumberEditor
          controlId={`${baseId}-axis-${activeAxis}`}
          label={axisLabels[activeAxis]}
          value={values[activeAxis]}
          min={pickAxis(min, activeAxis)}
          max={pickAxis(max, activeAxis)}
          step={pickAxis(step, activeAxis)}
          suffix={suffix}
          presets={presets}
          disabled={disabled}
          accent={accent}
          onChange={(v) => {
            const next: [number, number, number] = [values[0], values[1], values[2]];
            next[activeAxis] = v;
            onChange(next, activeAxis);
          }}
        />
      )}
    </div>
  );
};
