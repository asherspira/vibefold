/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  WORMHOLE_SHAPE_CATEGORIES,
  WORMHOLE_SHAPES,
  type WormholeShapeId,
} from '../../utils/wormholeSdf';
import {
  getCachedPolyhedronIndex,
  isPolyhedronShape,
  loadPolyhedronIndex,
  loadPolyhedronShape,
  subscribePolyhedronLibrary,
} from '../../utils/polyhedra/polyhedronLibrary.ts';
import type { PolyhedronIndex } from '../../utils/polyhedra/polyhedronTypes.ts';
import { HartCreditCaption, PolyhedronBadges, PolyhedronSourceLine } from './PolyhedronBadges';

export function PolyhedronShapePicker({
  value,
  onChange,
  selectClassName,
}: {
  value: number;
  onChange: (shape: WormholeShapeId) => void;
  selectClassName: string;
}) {
  const [index, setIndex] = useState<PolyhedronIndex | null>(getCachedPolyhedronIndex());
  const [query, setQuery] = useState('');
  const [openPoly, setOpenPoly] = useState(isPolyhedronShape(value));

  useEffect(() => subscribePolyhedronLibrary(() => setIndex(getCachedPolyhedronIndex())), []);

  useEffect(() => {
    if (!openPoly && !isPolyhedronShape(value)) return;
    void loadPolyhedronIndex().then(setIndex);
  }, [openPoly, value]);

  useEffect(() => {
    if (isPolyhedronShape(value)) void loadPolyhedronShape(value);
  }, [value]);

  const selectedPoly = useMemo(() => {
    if (!index || !isPolyhedronShape(value)) return null;
    return index.models.find((m) => m.shapeId === value) ?? null;
  }, [index, value]);

  const filtered = useMemo(() => {
    if (!index) return [];
    const q = query.trim().toLowerCase();
    return index.models.filter((m) => {
      if (!q) return true;
      return m.name.toLowerCase().includes(q) || m.slug.toLowerCase().includes(q) || m.category.toLowerCase().includes(q);
    });
  }, [index, query]);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <select
        aria-label="SDF Geometry"
        value={isPolyhedronShape(value) ? `poly:${value}` : String(value)}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === 'poly-open') {
            setOpenPoly(true);
            return;
          }
          if (raw.startsWith('poly:')) {
            onChange(Number(raw.slice(5)));
            return;
          }
          onChange(Number(raw));
        }}
        className={selectClassName}
        onFocus={() => {
          setOpenPoly(true);
          void loadPolyhedronIndex().then(setIndex);
        }}
      >
        {WORMHOLE_SHAPE_CATEGORIES.map((category) => (
          <optgroup key={category} label={category} className="bg-slate-950 text-slate-300">
            {WORMHOLE_SHAPES.filter((s) => s.category === category).map((s) => (
              <option key={s.id} value={s.id} className="bg-slate-900 text-slate-100">
                {s.label}
              </option>
            ))}
          </optgroup>
        ))}
        <optgroup label="Polyhedra" className="bg-slate-950 text-slate-300">
          {!index && <option value="poly-open">Load Hart polyhedra…</option>}
          {filtered.map((m) => (
            <option
              key={m.slug}
              value={`poly:${m.shapeId}`}
              disabled={!m.sdfCapable}
              className="bg-slate-900 text-slate-100"
            >
              {m.sdfCapable
                ? `${m.name} · ${m.category}`
                : `${m.name} · ${m.category} (unavailable)`}
            </option>
          ))}
        </optgroup>
      </select>
      {openPoly && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter polyhedra"
          className="rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-200 outline-none"
        />
      )}
      {selectedPoly && (
        <div className="flex flex-col gap-0.5">
          <PolyhedronBadges model={selectedPoly} />
          <PolyhedronSourceLine model={selectedPoly} />
          <HartCreditCaption />
        </div>
      )}
    </div>
  );
}
