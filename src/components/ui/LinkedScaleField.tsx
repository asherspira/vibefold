import React from 'react';
import { Link2, Unlink } from 'lucide-react';
import { applyLinkedScale } from '../../utils/explorerSelection';
import { Vec3Field } from './Vec3Field';

const SCALE_PRESETS = [
  { label: '0.5×', value: 0.5 },
  { label: '1×', value: 1 },
  { label: '2×', value: 2 },
] as const;

export interface LinkedScaleFieldProps {
  label?: string;
  values: readonly [number, number, number];
  onChange: (next: [number, number, number]) => void;
  locked: boolean;
  onLockedChange: (locked: boolean) => void;
  onReset: () => void;
  disabled?: boolean;
}

export const LinkedScaleField: React.FC<LinkedScaleFieldProps> = ({
  label = 'Shape Dimensions',
  values,
  onChange,
  locked,
  onLockedChange,
  onReset,
  disabled = false,
}) => {
  return (
    <Vec3Field
      label={label}
      axisLabels={['Width (X)', 'Height (Y)', 'Length (Z)']}
      values={values}
      min={0.25}
      max={3}
      step={0.05}
      suffix="×"
      display={(v) => `${v.toFixed(2)}×`}
      presets={SCALE_PRESETS}
      disabled={disabled}
      resetLabel="Reset 1:1:1"
      onReset={onReset}
      headerAccessory={
        <button
          type="button"
          disabled={disabled}
          aria-pressed={locked}
          aria-label={locked ? 'Unlock uniform scale' : 'Lock uniform scale'}
          title={
            locked
              ? 'Proportional scale locked — editing one axis scales all three by the same factor'
              : 'Independent axis scale — click to lock proportions'
          }
          onClick={() => onLockedChange(!locked)}
          className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] font-medium transition ${
            locked
              ? 'border-fuchsia-400 bg-fuchsia-950/90 text-fuchsia-100'
              : 'border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500 hover:text-slate-200'
          }`}
        >
          {locked ? <Link2 className="h-2.5 w-2.5" /> : <Unlink className="h-2.5 w-2.5" />}
          <span>{locked ? 'Linked' : 'Free'}</span>
        </button>
      }
      onChange={(nextRaw, editedAxis) => {
        const next = applyLinkedScale(
          values,
          editedAxis,
          nextRaw[editedAxis],
          locked,
          0.25,
          3,
          0.05
        );
        onChange(next);
      }}
    />
  );
};
