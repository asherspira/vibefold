import React from 'react';
import {
  MULTIVERSE_PRESETS,
  type MultiversePresetId,
} from '../../utils/wormholeMultiverse';

export interface MultiversePresetBarProps {
  activePreset: MultiversePresetId | 'custom';
  onSelectPreset: (preset: MultiversePresetId) => void;
  /** Shows the compact badge (e.g. "2U · 1W") below each label. */
  showBadges?: boolean;
  /** Compact horizontal button layout for the Architect toolbar vs 3-column grid for the dock. */
  variant?: 'grid' | 'inline';
}

export const MultiversePresetBar: React.FC<MultiversePresetBarProps> = ({
  activePreset,
  onSelectPreset,
  showBadges = false,
  variant = 'grid',
}) => {
  if (variant === 'inline') {
    return (
      <div className="flex items-center gap-1">
        {MULTIVERSE_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onSelectPreset(p.id)}
            className={`whitespace-nowrap rounded border px-2 py-0.5 text-[10px] font-semibold transition ${
              activePreset === p.id
                ? 'border-fuchsia-400 bg-fuchsia-950 text-fuchsia-100'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-fuchsia-500/50 hover:text-slate-100'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-3 gap-1.5">
      {MULTIVERSE_PRESETS.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => onSelectPreset(option.id)}
          className={`flex flex-col items-center justify-center rounded border px-2 py-1.5 text-center transition ${
            activePreset === option.id
              ? 'border-fuchsia-400 bg-fuchsia-950/90 text-fuchsia-100'
              : 'border-slate-700 bg-slate-900/90 text-slate-300 hover:border-fuchsia-500/50 hover:text-fuchsia-100'
          }`}
        >
          <span className="whitespace-nowrap text-[10.5px] font-semibold leading-tight">
            {option.label}
          </span>
          {showBadges && (
            <span className="mt-0.5 font-mono text-[9px] text-fuchsia-300/80 tabular-nums">
              {option.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  );
};
