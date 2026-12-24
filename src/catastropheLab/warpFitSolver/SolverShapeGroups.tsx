/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { HartCreditCaption, PolyhedronBadges } from '../../components/polyhedra/PolyhedronBadges';
import {
  getCachedPolyhedronIndex,
  loadPolyhedronIndex,
} from '../../utils/polyhedra/polyhedronLibrary.ts';
import type { PolyhedronIndex } from '../../utils/polyhedra/polyhedronTypes.ts';
import { glueModeAnnotation } from '../../utils/polyhedra/polyhedronGlue.ts';
import {
  SOLVER_PRESETS,
  annotationForGlue,
  applySolverPreset,
  candidateSdfIdsFromGroups,
  mirrorCategoriesFromIndex,
  polyhedraTicked,
  type SolverGroupSelection,
  type SolverPresetId,
} from './polyhedraSolverGroups';

export function SolverShapeGroups({
  groups,
  onChange,
}: {
  groups: SolverGroupSelection;
  onChange: (next: SolverGroupSelection) => void;
}) {
  const [index, setIndex] = useState<PolyhedronIndex | null>(getCachedPolyhedronIndex());
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [preset, setPreset] = useState<SolverPresetId | 'custom'>('core-only');
  const emit = (next: SolverGroupSelection) => {
    setPreset('custom');
    onChange(next);
  };

  useEffect(() => {
    if (!polyhedraTicked(groups) && !index) return;
    void loadPolyhedronIndex().then(setIndex);
  }, [groups, index]);

  const categories = useMemo(() => mirrorCategoriesFromIndex(index), [index]);
  const candidateCount = candidateSdfIdsFromGroups(groups, index).length;

  const unavailable = (index?.models ?? []).filter((m) => {
    if (m.sdfCapable) return false;
    if (m.glueMode === 'mirror-xy') return Boolean(groups.mirrorCategories[m.category]);
    if (m.glueMode === 'radial-star') return groups.radial;
    return groups.approximate;
  });

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        Shape groups
      </label>
      <select
        aria-label="Shape group preset"
        value={preset}
        onChange={(e) => {
          const next = e.target.value as SolverPresetId | 'custom';
          if (next === 'custom') return;
          setPreset(next);
          const apply = (idx: PolyhedronIndex | null) => onChange(applySolverPreset(next, idx));
          if (next === 'core-only') {
            apply(index);
            return;
          }
          void loadPolyhedronIndex().then((idx) => {
            setIndex(idx);
            apply(idx);
          });
        }}
        className="w-full rounded border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 outline-none"
      >
        {preset === 'custom' && <option value="custom">Custom</option>}
        {SOLVER_PRESETS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>

      <label className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
        <span>
          Core <span className="text-slate-500">· {annotationForGlue('core')}</span>
        </span>
        <input
          type="checkbox"
          checked={groups.core}
          onChange={(e) => emit({ ...groups, core: e.target.checked })}
          className="h-3.5 w-3.5 accent-cyan-400"
        />
      </label>

      <div className="flex flex-wrap gap-2 text-[10px] text-slate-400">
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={groups.integerGridOnly}
            onChange={(e) => emit({ ...groups, integerGridOnly: e.target.checked })}
          />
          Integer-grid only
        </label>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={groups.hideMajor}
            onChange={(e) => emit({ ...groups, hideMajor: e.target.checked })}
          />
          Hide major quality issues
        </label>
      </div>

      <details
        className="rounded border border-slate-800 bg-slate-950/60 px-2 py-1"
        onToggle={(e) => {
          if ((e.target as HTMLDetailsElement).open) {
            void loadPolyhedronIndex().then(setIndex);
          }
        }}
      >
        <summary className="flex cursor-pointer items-center justify-between gap-2 text-[11px] text-slate-300">
          <span>Exact-mirror polyhedra · {glueModeAnnotation('mirror-xy')}</span>
          <input
            type="checkbox"
            aria-label="Tick all exact-mirror polyhedra"
            checked={categories.length > 0 && categories.every((cat) => groups.mirrorCategories[cat])}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              const checked = e.target.checked;
              const apply = (idx: PolyhedronIndex | null) => {
                const nextCats: Record<string, boolean> = {};
                for (const cat of mirrorCategoriesFromIndex(idx)) nextCats[cat] = checked;
                emit({ ...groups, mirrorCategories: nextCats });
              };
              if (!index) {
                void loadPolyhedronIndex().then((idx) => {
                  setIndex(idx);
                  apply(idx);
                });
                return;
              }
              apply(index);
            }}
          />
        </summary>
        <div className="mt-1 flex max-h-40 flex-col gap-1 overflow-auto">
          {categories.map((cat) => {
            const models = (index?.models ?? []).filter(
              (m) => m.glueMode === 'mirror-xy' && m.category === cat
            );
            return (
              <div key={cat}>
                <label className="flex items-center justify-between gap-2 text-[10px] text-slate-300">
                  <button
                    type="button"
                    className="truncate text-left"
                    onClick={() => setExpanded((prev) => ({ ...prev, [cat]: !prev[cat] }))}
                  >
                    {expanded[cat] ? '▾' : '▸'} {cat} ({models.filter((m) => m.sdfCapable).length})
                  </button>
                  <input
                    type="checkbox"
                    checked={Boolean(groups.mirrorCategories[cat])}
                    onChange={(e) =>
                      emit({
                        ...groups,
                        mirrorCategories: { ...groups.mirrorCategories, [cat]: e.target.checked },
                      })
                    }
                  />
                </label>
                {expanded[cat] &&
                  models.map((m) => (
                    <div key={m.slug} className="ml-3 flex items-center justify-between gap-1 py-0.5 text-[9px] text-slate-400">
                      <span className="truncate" title={m.unavailableReason ?? m.name}>
                        {m.sdfCapable ? m.name : `${m.name} — unavailable`}
                      </span>
                      <PolyhedronBadges model={m} compact />
                    </div>
                  ))}
              </div>
            );
          })}
        </div>
      </details>

      <label className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
        <span>
          Radial-star polyhedra{' '}
          <span className="text-slate-500">· {glueModeAnnotation('radial-star')}</span>
        </span>
        <input
          type="checkbox"
          checked={groups.radial}
          onChange={(e) => {
            if (e.target.checked) void loadPolyhedronIndex().then(setIndex);
            emit({ ...groups, radial: e.target.checked });
          }}
        />
      </label>

      <label className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
        <span>
          Approximate polyhedra{' '}
          <span className="text-amber-300/80">· {glueModeAnnotation('approximate')}</span>
        </span>
        <input
          type="checkbox"
          checked={groups.approximate}
          onChange={(e) => {
            if (e.target.checked) void loadPolyhedronIndex().then(setIndex);
            emit({ ...groups, approximate: e.target.checked });
          }}
        />
      </label>

      {(polyhedraTicked(groups) || index) && <HartCreditCaption />}

      {unavailable.length > 0 && polyhedraTicked(groups) && (
        <p className="text-[9px] leading-snug text-slate-500">
          Unavailable wireframes: {unavailable.map((m) => m.name).join(', ')}. Edges/points only, no
          surface for an SDF.
        </p>
      )}

      <p className="font-mono text-[10px] text-slate-500">{candidateCount} candidate shapes</p>
    </div>
  );
}
