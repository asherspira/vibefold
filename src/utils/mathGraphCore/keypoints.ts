/**
 * Key-point detection for explicit Catastrophe Lab graph rows.
 *
 * Intentionally depends ONLY on sibling mathGraphCore files.
 */

import {
  sampleExplicitCurve,
  type CompiledGraphExpr,
  type GraphBounds,
  type SampledCurve,
} from './graphCore.ts';
import { isCompiledParametric, sampleParametricCurve } from './parametric.ts';
import { isCompiledPointList } from './tuples.ts';
import { isCompiledGeometry } from './geometry.ts';
import { sampleImplicitField } from './implicit.ts';

export type KeyPointKind = 'root' | 'y-intercept' | 'x-intercept' | 'extremum' | 'intersection';

export interface KeyPoint {
  x: number;
  y: number;
  kind: KeyPointKind;
  rowIds: readonly string[];
  label?: string;
}

export interface KeyPointRow {
  id: string;
  expr: CompiledGraphExpr;
  origin?: readonly [number, number];
  sampled?: SampledCurve | { strips?: Float64Array[]; polylines?: Float64Array[] };
  showKeyPoints?: boolean;
}

const MAX_POINTS = 200;

function spanOf(bounds: GraphBounds): number {
  return Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, 1e-9);
}

function nearlyEqual(a: number, b: number, eps: number): boolean {
  return Math.abs(a - b) <= eps;
}

function mergePoints(points: KeyPoint[], eps: number): KeyPoint[] {
  const out: KeyPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    let merged = false;
    for (let j = 0; j < out.length; j++) {
      if (nearlyEqual(out[j].x, p.x, eps) && nearlyEqual(out[j].y, p.y, eps)) {
        const ids = new Set<string>([...out[j].rowIds, ...p.rowIds]);
        out[j] = {
          ...out[j],
          rowIds: Array.from(ids),
          kind: out[j].kind === 'intersection' || p.kind === 'intersection' ? 'intersection' : out[j].kind,
        };
        merged = true;
        break;
      }
    }
    if (!merged) out.push(p);
    if (out.length >= MAX_POINTS) break;
  }
  return out;
}

function bisectRoot(
  f: (t: number) => number,
  a: number,
  b: number,
  fa: number,
  fb: number
): number {
  let lo = a;
  let hi = b;
  let flo = fa;
  for (let i = 0; i < 40; i++) {
    const mid = 0.5 * (lo + hi);
    const fm = f(mid);
    if (!Number.isFinite(fm)) break;
    if (flo === 0) return lo;
    if (flo * fm <= 0) {
      hi = mid;
    } else {
      lo = mid;
      flo = fm;
    }
  }
  return 0.5 * (lo + hi);
}

function newtonRefine(
  f: (t: number) => number,
  df: ((t: number) => number) | null,
  t0: number
): number {
  let t = t0;
  for (let i = 0; i < 8; i++) {
    const ft = f(t);
    if (!Number.isFinite(ft)) break;
    let slope: number;
    if (df) {
      slope = df(t);
    } else {
      const h = 1e-6 * Math.max(1, Math.abs(t));
      slope = (f(t + h) - f(t - h)) / (2 * h);
    }
    if (!Number.isFinite(slope) || Math.abs(slope) < 1e-14) break;
    const next = t - ft / slope;
    if (!Number.isFinite(next)) break;
    if (Math.abs(next - t) < 1e-12) {
      t = next;
      break;
    }
    t = next;
  }
  return t;
}

function sampleRow(
  row: KeyPointRow,
  params: Readonly<Record<string, number>>,
  bounds: GraphBounds
): Float64Array[] {
  if (row.sampled) {
    if ('strips' in row.sampled && row.sampled.strips) return row.sampled.strips;
    if ('polylines' in row.sampled && row.sampled.polylines) return row.sampled.polylines;
  }
  const expr = row.expr;
  if (expr.error !== null) return [];
  if (expr.kind === 'explicit-y' || expr.kind === 'explicit-x') {
    return sampleExplicitCurve(expr, params, bounds, 240).strips;
  }
  if (isCompiledParametric(expr)) {
    const [lo, hi] = expr.evaluateRange(params);
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return [];
    return sampleParametricCurve(expr, params, lo, hi, bounds, 240).strips;
  }
  if (isCompiledPointList(expr)) {
    const verts = expr.evaluateVertices(0, params);
    const flat: number[] = [];
    for (let i = 0; i < verts.length; i++) {
      if (!Number.isFinite(verts[i][0]) || !Number.isFinite(verts[i][1])) continue;
      flat.push(verts[i][0], verts[i][1]);
    }
    return flat.length >= 2 ? [Float64Array.from(flat)] : [];
  }
  if (isCompiledGeometry(expr)) {
    const outlines = expr.evaluateOutline(params, 0);
    return outlines.map((poly) => {
      const flat: number[] = [];
      for (let i = 0; i < poly.length; i++) flat.push(poly[i][0], poly[i][1]);
      return Float64Array.from(flat);
    });
  }
  if (expr.kind === 'implicit' || expr.kind === 'inequality') {
    const field = sampleImplicitField(expr, params, bounds, 64);
    const strips: Float64Array[] = [];
    for (let i = 0; i + 3 < field.segments.length; i += 4) {
      strips.push(
        Float64Array.from([
          field.segments[i],
          field.segments[i + 1],
          field.segments[i + 2],
          field.segments[i + 3],
        ])
      );
    }
    return strips;
  }
  return [];
}

function segmentIntersection(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): [number, number] | null {
  const rX = bx - ax;
  const rY = by - ay;
  const sX = dx - cx;
  const sY = dy - cy;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-14) return null;
  const t = ((cx - ax) * sY - (cy - ay) * sX) / denom;
  const u = ((cx - ax) * rY - (cy - ay) * rX) / denom;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return [ax + t * rX, ay + t * rY];
}

function polylineIntersections(a: Float64Array[], b: Float64Array[]): [number, number][] {
  const hits: [number, number][] = [];
  for (let i = 0; i < a.length; i++) {
    const pa = a[i];
    for (let j = 0; j < b.length; j++) {
      const pb = b[j];
      for (let p = 0; p + 3 < pa.length; p += 2) {
        for (let q = 0; q + 3 < pb.length; q += 2) {
          const hit = segmentIntersection(
            pa[p],
            pa[p + 1],
            pa[p + 2],
            pa[p + 3],
            pb[q],
            pb[q + 1],
            pb[q + 2],
            pb[q + 3]
          );
          if (hit) hits.push(hit);
        }
      }
    }
  }
  return hits;
}

/**
 * Finds roots, intercepts, extrema, and intersections for the visible rows.
 * Coordinates are row-local control-plane values (origin already subtracted
 * from bounds by the caller when used from the renderer).
 */
export function findKeyPoints(
  rows: readonly KeyPointRow[],
  params: Readonly<Record<string, number>>,
  bounds: GraphBounds
): KeyPoint[] {
  const eps = 1e-6 * spanOf(bounds);
  const points: KeyPoint[] = [];
  const sampledById = new Map<string, Float64Array[]>();

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (row.expr.error !== null) continue;
    sampledById.set(row.id, sampleRow(row, params, bounds));
  }

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const expr = row.expr;
    if (expr.error !== null) continue;
    const show = row.showKeyPoints !== false;
    if (!show) continue;
    if (expr.kind !== 'explicit-y' && expr.kind !== 'explicit-x') continue;

    const isY = expr.kind === 'explicit-y';
    const evalAt = (t: number): number => {
      if (isY) return expr.evaluate({ ...params, x: t, y: NaN });
      return expr.evaluate({ ...params, x: NaN, y: t });
    };
    const slopeFn =
      typeof (expr as CompiledGraphExpr & { evaluateSlope?: (vars: Readonly<Record<string, number>>) => number })
        .evaluateSlope === 'function'
        ? (t: number) =>
            (
              expr as CompiledGraphExpr & {
                evaluateSlope: (vars: Readonly<Record<string, number>>) => number;
              }
            ).evaluateSlope(isY ? { ...params, x: t, y: NaN } : { ...params, x: NaN, y: t })
        : null;

    const strips = sampledById.get(row.id) ?? [];
    for (let s = 0; s < strips.length; s++) {
      const strip = strips[s];
      for (let p = 0; p + 3 < strip.length; p += 2) {
        const t0 = isY ? strip[p] : strip[p + 1];
        const v0 = isY ? strip[p + 1] : strip[p];
        const t1 = isY ? strip[p + 2] : strip[p + 3];
        const v1 = isY ? strip[p + 3] : strip[p + 2];
        if (!Number.isFinite(v0) || !Number.isFinite(v1)) continue;

        if (v0 === 0 || v0 * v1 < 0) {
          let rootT = v0 === 0 ? t0 : bisectRoot(evalAt, t0, t1, v0, v1);
          rootT = newtonRefine(evalAt, slopeFn, rootT);
          const rootV = evalAt(rootT);
          if (Number.isFinite(rootT) && Number.isFinite(rootV) && Math.abs(rootV) < 1e-4 * spanOf(bounds) + 1e-6) {
            if (isY) {
              points.push({ x: rootT, y: 0, kind: 'root', rowIds: [row.id] });
            } else {
              points.push({ x: 0, y: rootT, kind: 'root', rowIds: [row.id] });
            }
          }
        }

        if (slopeFn || true) {
          const mid0 = 0.5 * (t0 + t1);
          const h = Math.max(1e-6, Math.abs(t1 - t0));
          const s0 = slopeFn ? slopeFn(t0) : (evalAt(t0 + h) - evalAt(t0 - h)) / (2 * h);
          const s1 = slopeFn ? slopeFn(t1) : (evalAt(t1 + h) - evalAt(t1 - h)) / (2 * h);
          if (Number.isFinite(s0) && Number.isFinite(s1) && s0 * s1 < 0) {
            const extT = bisectRoot(
              (t) => (slopeFn ? slopeFn(t) : (evalAt(t + h) - evalAt(t - h)) / (2 * h)),
              t0,
              t1,
              s0,
              s1
            );
            const extV = evalAt(extT);
            if (Number.isFinite(extT) && Number.isFinite(extV)) {
              const left = evalAt(extT - h);
              const right = evalAt(extT + h);
              const isMax = Number.isFinite(left) && Number.isFinite(right) && extV >= left && extV >= right;
              if (isY) {
                points.push({
                  x: extT,
                  y: extV,
                  kind: 'extremum',
                  rowIds: [row.id],
                  label: isMax ? 'local max' : 'local min',
                });
              } else {
                points.push({
                  x: extV,
                  y: extT,
                  kind: 'extremum',
                  rowIds: [row.id],
                  label: isMax ? 'local max' : 'local min',
                });
              }
            }
          }
          void mid0;
        }
      }
    }

    if (isY && bounds.minX <= 0 && bounds.maxX >= 0) {
      const yInt = expr.evaluate({ ...params, x: 0, y: NaN });
      if (Number.isFinite(yInt)) {
        points.push({ x: 0, y: yInt, kind: 'y-intercept', rowIds: [row.id] });
      }
    }
    if (!isY && bounds.minY <= 0 && bounds.maxY >= 0) {
      const xInt = expr.evaluate({ ...params, x: NaN, y: 0 });
      if (Number.isFinite(xInt)) {
        points.push({ x: xInt, y: 0, kind: 'x-intercept', rowIds: [row.id] });
      }
    }
  }

  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i];
      const b = rows[j];
      if (a.expr.error !== null || b.expr.error !== null) continue;
      const aExplicitY = a.expr.kind === 'explicit-y';
      const bExplicitY = b.expr.kind === 'explicit-y';
      if (aExplicitY && bExplicitY) {
        const fa = (x: number) => a.expr.evaluate({ ...params, x, y: NaN });
        const fb = (x: number) => b.expr.evaluate({ ...params, x, y: NaN });
        const diff = (x: number) => fa(x) - fb(x);
        const strips = sampledById.get(a.id) ?? [];
        for (let s = 0; s < strips.length; s++) {
          const strip = strips[s];
          for (let p = 0; p + 3 < strip.length; p += 2) {
            const x0 = strip[p];
            const x1 = strip[p + 2];
            const d0 = diff(x0);
            const d1 = diff(x1);
            if (!Number.isFinite(d0) || !Number.isFinite(d1)) continue;
            if (d0 === 0 || d0 * d1 < 0) {
              let x = d0 === 0 ? x0 : bisectRoot(diff, x0, x1, d0, d1);
              x = newtonRefine(diff, null, x);
              const y = fa(x);
              if (Number.isFinite(x) && Number.isFinite(y)) {
                points.push({
                  x,
                  y,
                  kind: 'intersection',
                  rowIds: [a.id, b.id],
                });
              }
            }
          }
        }
      } else {
        const hits = polylineIntersections(
          sampledById.get(a.id) ?? [],
          sampledById.get(b.id) ?? []
        );
        for (let h = 0; h < hits.length; h++) {
          points.push({
            x: hits[h][0],
            y: hits[h][1],
            kind: 'intersection',
            rowIds: [a.id, b.id],
          });
        }
      }
    }
  }

  return mergePoints(points, eps).slice(0, MAX_POINTS);
}

export function formatKeyPointLabel(
  point: KeyPoint,
  sourcesById?: ReadonlyMap<string, string>
): string {
  const xy = `(${point.x.toFixed(2)}, ${point.y.toFixed(2)})`;
  if (point.kind === 'root') return `root ${xy}`;
  if (point.kind === 'y-intercept') return `y-intercept ${xy}`;
  if (point.kind === 'x-intercept') return `x-intercept ${xy}`;
  if (point.kind === 'extremum') return `${point.label ?? 'extremum'} ${xy}`;
  if (point.kind === 'intersection') {
    const names = point.rowIds
      .map((id) => sourcesById?.get(id) ?? id)
      .join(', ');
    return `intersection ${names}`;
  }
  return xy;
}
