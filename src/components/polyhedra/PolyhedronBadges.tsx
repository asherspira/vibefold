/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 */

import React from 'react';
import { glueModeAnnotation } from '../../utils/polyhedra/polyhedronGlue.ts';
import { qualityTooltip } from '../../utils/polyhedra/polyhedronQuality.ts';
import type { PolyhedronIndexModel } from '../../utils/polyhedra/polyhedronTypes.ts';
import { HART_CREDIT_CAPTION, HART_VP_URL } from '../../utils/polyhedra/polyhedronTypes.ts';

export function PolyhedronBadges({
  model,
  compact = false,
}: {
  model: PolyhedronIndexModel;
  compact?: boolean;
}) {
  const warn = model.quality.severity !== 'ok';
  return (
    <span
      className="inline-flex flex-wrap items-center gap-0.5"
      title={qualityTooltip(model)}
    >
      <span className="rounded bg-slate-800 px-1 py-px font-mono text-[8px] uppercase tracking-wide text-slate-300">
        {model.quality.grid === 'integer' ? 'int' : 'scaled'}
      </span>
      <span className="rounded bg-slate-800 px-1 py-px text-[8px] text-slate-300">
        {glueModeAnnotation(model.glueMode)}
      </span>
      {warn && (
        <span
          className={`rounded px-1 py-px text-[8px] font-semibold ${
            model.quality.severity === 'major'
              ? 'bg-rose-950 text-rose-200'
              : 'bg-amber-950 text-amber-200'
          }`}
        >
          {model.quality.severity === 'major' ? '!' : '·'}
        </span>
      )}
      {!compact && model.sdfSign === 'shell' && (
        <span className="rounded bg-violet-950 px-1 py-px text-[8px] text-violet-200">shell</span>
      )}
    </span>
  );
}

export function HartCreditCaption({ className = '' }: { className?: string }) {
  return (
    <p className={`text-[10px] leading-snug text-slate-400 ${className}`}>
      <a
        href={HART_VP_URL}
        target="_blank"
        rel="noreferrer"
        className="text-cyan-300 underline decoration-cyan-700/80 underline-offset-2 hover:text-cyan-200"
      >
        {HART_CREDIT_CAPTION}
      </a>
    </p>
  );
}

export function PolyhedronSourceLine({ model }: { model: PolyhedronIndexModel }) {
  return (
    <p className="text-[10px] leading-snug text-slate-400">
      Source:{' '}
      <a
        href={model.source_url}
        target="_blank"
        rel="noreferrer"
        className="text-cyan-300 underline decoration-cyan-700/80 underline-offset-2 hover:text-cyan-200"
      >
        George W. Hart, Virtual Polyhedra
      </a>
      {' · '}
      {model.category}
    </p>
  );
}
