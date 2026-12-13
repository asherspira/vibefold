import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { WormholeEdge } from '../../utils/wormholeMultiverse';
import {
  DEFAULT_SHAPE_SCALE,
  WORMHOLE_SHAPE_CATEGORIES,
  WORMHOLE_SHAPES,
  type WormholeShapeId,
} from '../../utils/wormholeSdf';
import { TouchNumberField } from '../ui/TouchNumberField';
import { LinkedScaleField } from '../ui/LinkedScaleField';
import { Vec3Field } from '../ui/Vec3Field';

const RADIUS_PRESETS = [
  { label: '0.5', value: 0.5 },
  { label: '1.0', value: 1 },
  { label: '2.5', value: 2.5 },
] as const;

export interface ThroatPanelProps {
  wormhole: WormholeEdge | null;
  onUpdateWormhole: (wormholeId: string, updater: (wh: WormholeEdge) => WormholeEdge) => void;
  /** When true (Dock Throat popover), includes collapsible Advanced placement X/Y/Z. */
  showPlacement?: boolean;
  /** Optional subtitle right-aligned next to the Throat Geometry header (e.g. "Matched on A & B"). */
  headerNote?: string;
}

export const ThroatPanel: React.FC<ThroatPanelProps> = ({
  wormhole,
  onUpdateWormhole,
  showPlacement = false,
  headerNote,
}) => {
  const [scaleLocked, setScaleLocked] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  if (!wormhole) {
    return (
      <div className="rounded border border-dashed border-slate-700/90 bg-slate-950/80 px-3 py-4 text-center text-[11px] text-slate-400">
        No wormhole selected. Add a wormhole in Multiverse or choose one above to edit throat geometry.
      </div>
    );
  }

  const shapeMeta = WORMHOLE_SHAPES[wormhole.shape] ?? WORMHOLE_SHAPES[0];

  return (
    <div className="flex flex-col gap-2.5">
      {/* Shape selector header */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-semibold text-slate-200">Throat shape</span>
        <span className="font-mono text-[9.5px] text-slate-400 tabular-nums">
          {headerNote ? `${headerNote} · ` : ''}
          {shapeMeta.category} · {wormhole.shape + 1}/{WORMHOLE_SHAPES.length}
        </span>
      </div>

      {/* Shape prev / categorized select / next */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="Previous throat shape"
          onClick={() =>
            onUpdateWormhole(wormhole.id, (wh) => ({
              ...wh,
              shape: ((wh.shape - 1 + WORMHOLE_SHAPES.length) %
                WORMHOLE_SHAPES.length) as WormholeShapeId,
            }))
          }
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-slate-700 bg-slate-900 text-sm font-bold text-slate-200 transition hover:border-fuchsia-400/70 hover:text-fuchsia-100"
        >
          ‹
        </button>
        <select
          aria-label="Throat shape"
          value={wormhole.shape}
          onChange={(e) =>
            onUpdateWormhole(wormhole.id, (wh) => ({
              ...wh,
              shape: Number(e.target.value) as WormholeShapeId,
            }))
          }
          className="h-9 min-w-0 flex-1 rounded border border-fuchsia-400/55 bg-slate-900 px-2 text-xs font-semibold text-fuchsia-100 outline-none transition hover:border-fuchsia-400 focus:border-fuchsia-400"
        >
          {WORMHOLE_SHAPE_CATEGORIES.map((category) => (
            <optgroup key={category} label={category} className="bg-slate-950 text-slate-300">
              {WORMHOLE_SHAPES.filter((opt) => opt.category === category).map((opt) => (
                <option key={opt.id} value={opt.id} className="bg-slate-900 text-slate-100">
                  {opt.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button
          type="button"
          aria-label="Next throat shape"
          onClick={() =>
            onUpdateWormhole(wormhole.id, (wh) => ({
              ...wh,
              shape: ((wh.shape + 1) % WORMHOLE_SHAPES.length) as WormholeShapeId,
            }))
          }
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-slate-700 bg-slate-900 text-sm font-bold text-slate-200 transition hover:border-fuchsia-400/70 hover:text-fuchsia-100"
        >
          ›
        </button>
      </div>

      <div className="flex flex-col gap-0.5">
        <p className="text-[10.5px] leading-snug text-slate-300">{shapeMeta.title}</p>
        <p className="text-[10px] leading-snug text-slate-500">
          Light bends along the surface normal. Crossing the throat preserves vertical orientation across universes without flipping the horizon.
        </p>
      </div>

      {/* Radius (0.1 - 5, step 0.01, presets 0.5 / 1.0 / 2.5) */}
      <TouchNumberField
        label="Wormhole radius"
        min={0.1}
        max={5}
        step={0.01}
        value={wormhole.radius}
        display={wormhole.radius.toFixed(2)}
        presets={RADIUS_PRESETS}
        resetValue={1}
        onChange={(v) => onUpdateWormhole(wormhole.id, (wh) => ({ ...wh, radius: v }))}
      />

      {/* Width / Height / Length with Link-Lock */}
      <div className="border-t border-slate-800/90 pt-2">
        <LinkedScaleField
          label="Shape Dimensions"
          values={wormhole.scale}
          locked={scaleLocked}
          onLockedChange={setScaleLocked}
          onChange={(nextScale) =>
            onUpdateWormhole(wormhole.id, (wh) => ({ ...wh, scale: nextScale }))
          }
          onReset={() =>
            onUpdateWormhole(wormhole.id, (wh) => ({
              ...wh,
              scale: [...DEFAULT_SHAPE_SCALE],
            }))
          }
        />
      </div>

      {/* Optional Advanced collapse: Placement X/Y/Z (-10..10, step 0.05) */}
      {showPlacement && (
        <div className="border-t border-slate-800/90 pt-2">
          <button
            type="button"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((prev) => !prev)}
            className="flex w-full items-center justify-between py-1 text-[10.5px] font-semibold text-slate-300 transition hover:text-slate-100"
          >
            <span>Advanced · Placement</span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                advancedOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
          {advancedOpen && (
            <div className="mt-1.5">
              <Vec3Field
                axisLabels={['Pos X', 'Pos Y', 'Pos Z']}
                values={wormhole.mouthA.position}
                min={-10}
                max={10}
                step={0.05}
                display={(v) => v.toFixed(2)}
                onChange={(nextPos, editedAxis) =>
                  onUpdateWormhole(wormhole.id, (wh) => {
                    const nextA: [number, number, number] = [...wh.mouthA.position];
                    const nextB: [number, number, number] = [...wh.mouthB.position];
                    nextA[editedAxis] = nextPos[editedAxis];
                    if (wh.mouthA.universeId !== wh.mouthB.universeId) {
                      nextB[editedAxis] = nextPos[editedAxis];
                    }
                    return {
                      ...wh,
                      mouthA: { ...wh.mouthA, position: nextA },
                      mouthB: { ...wh.mouthB, position: nextB },
                    };
                  })
                }
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
