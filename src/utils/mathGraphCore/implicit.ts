/**
 * Pure marching-squares contour extractor and inequality fill triangulator for
 * 2D implicit equations (`F(x, y) = 0`) and inequalities (`F < 0`, `F <= 0`,
 * `F > 0`, `F >= 0`).
 *
 * Intentionally zero React, DOM, Canvas, or application-specific imports so
 * `mathGraphCore` can be extracted into a shared library.
 */

import type { CompiledGraphExpr, GraphBounds } from './graphCore';

export interface ImplicitSampleResult {
  /** F = 0 contour in control-plane coords; flat [x0, y0, x1, y1, ...] per segment. */
  segments: Float64Array;
  /** True when the boundary is strict (< or >): draw dashed. */
  dashed: boolean;
  /** Inequality fill in control-plane coords; flat triangles [x0, y0, x1, y1, x2, y2, ...]. Empty for equations. */
  fill: Float64Array;
}

function interpZero(a: number, b: number, va: number, vb: number): number {
  const denom = va - vb;
  if (Math.abs(denom) < 1e-12) return (a + b) * 0.5;
  const t = va / denom;
  if (t <= 0) return a;
  if (t >= 1) return b;
  return a + t * (b - a);
}

function pushTri(
  out: number[],
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number
): void {
  out.push(ax, ay, bx, by, cx, cy);
}

function pushQuad(
  out: number[],
  x0: number,
  y0: number,
  x1: number,
  y1: number
): void {
  out.push(x0, y0, x1, y0, x1, y1, x0, y0, x1, y1, x0, y1);
}

function pushConvexFan(
  out: number[],
  px: Float64Array,
  py: Float64Array,
  count: number
): void {
  if (count < 3) return;
  const x0 = px[0];
  const y0 = py[0];
  for (let k = 1; k + 1 < count; k++) {
    out.push(x0, y0, px[k], py[k], px[k + 1], py[k + 1]);
  }
}

function resolveSaddleCenterSign(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  v00: number,
  v10: number,
  v11: number,
  v01: number,
  centerAt?: (x: number, y: number) => number
): boolean {
  if (centerAt) {
    const vc = centerAt(0.5 * (x0 + x1), 0.5 * (y0 + y1));
    if (Number.isFinite(vc)) {
      return vc >= 0;
    }
  }
  return 0.25 * (v00 + v10 + v11 + v01) >= 0;
}

/**
 * Marching squares on scalar field `F` over a `(cols + 1) x (rows + 1)` node grid.
 * Reusable for any scalar field; returns flat segment endpoints `[x0, y0, x1, y1, ...]`.
 *
 * Cells containing any NaN/Infinity corner are skipped cleanly.
 * Saddle cells (4 crossings) are disambiguated using `centerAt(mx, my)` when provided,
 * falling back to the 4-corner average otherwise.
 */
export function sampleImplicitContours(
  field: Float64Array,
  cols: number,
  rows: number,
  bounds: GraphBounds,
  centerAt?: (x: number, y: number) => number
): Float64Array {
  const c = Math.floor(cols);
  const r = Math.floor(rows);
  if (
    c < 1 ||
    r < 1 ||
    field.length < (c + 1) * (r + 1) ||
    !Number.isFinite(bounds.minX) ||
    !Number.isFinite(bounds.maxX) ||
    !Number.isFinite(bounds.minY) ||
    !Number.isFinite(bounds.maxY) ||
    bounds.maxX <= bounds.minX ||
    bounds.maxY <= bounds.minY
  ) {
    return new Float64Array(0);
  }

  const stride = c + 1;
  const xs = new Float64Array(stride);
  const ys = new Float64Array(r + 1);
  const dx = (bounds.maxX - bounds.minX) / c;
  const dy = (bounds.maxY - bounds.minY) / r;
  for (let i = 0; i <= c; i++) {
    xs[i] = i === c ? bounds.maxX : bounds.minX + i * dx;
  }
  for (let j = 0; j <= r; j++) {
    ys[j] = j === r ? bounds.maxY : bounds.minY + j * dy;
  }

  const out: number[] = [];

  for (let j = 0; j < r; j++) {
    const y0 = ys[j];
    const y1 = ys[j + 1];
    const row0 = j * stride;
    const row1 = (j + 1) * stride;

    for (let i = 0; i < c; i++) {
      const v00 = field[row0 + i];
      const v10 = field[row0 + i + 1];
      const v11 = field[row1 + i + 1];
      const v01 = field[row1 + i];

      if (
        !Number.isFinite(v00) ||
        !Number.isFinite(v10) ||
        !Number.isFinite(v11) ||
        !Number.isFinite(v01)
      ) {
        continue;
      }

      const p00 = v00 >= 0;
      const p10 = v10 >= 0;
      const p11 = v11 >= 0;
      const p01 = v01 >= 0;
      const mask = (p00 ? 1 : 0) | (p10 ? 2 : 0) | (p11 ? 4 : 0) | (p01 ? 8 : 0);
      if (mask === 0 || mask === 15) continue;

      const x0 = xs[i];
      const x1 = xs[i + 1];

      // Canonical edge directions (L->R for horizontal, B->T for vertical) ensure
      // bit-identical crossing coordinates across shared cell edges.
      let count = 0;
      let ex0 = 0;
      let ey0 = 0;
      let ex1 = 0;
      let ey1 = 0;
      let ex2 = 0;
      let ey2 = 0;
      let ex3 = 0;
      let ey3 = 0;

      if (p00 !== p10) {
        const px = interpZero(x0, x1, v00, v10);
        ex0 = px;
        ey0 = y0;
        count++;
      }
      if (p10 !== p11) {
        const py = interpZero(y0, y1, v10, v11);
        if (count === 0) {
          ex0 = x1;
          ey0 = py;
        } else {
          ex1 = x1;
          ey1 = py;
        }
        count++;
      }
      if (p11 !== p01) {
        const px = interpZero(x0, x1, v01, v11);
        if (count === 0) {
          ex0 = px;
          ey0 = y1;
        } else if (count === 1) {
          ex1 = px;
          ey1 = y1;
        } else {
          ex2 = px;
          ey2 = y1;
        }
        count++;
      }
      if (p01 !== p00) {
        const py = interpZero(y0, y1, v00, v01);
        if (count === 1) {
          ex1 = x0;
          ey1 = py;
        } else {
          ex3 = x0;
          ey3 = py;
        }
        count++;
      }

      if (count === 2) {
        out.push(ex0, ey0, ex1, ey1);
      } else if (count === 4) {
        const centerPos = resolveSaddleCenterSign(
          x0,
          y0,
          x1,
          y1,
          v00,
          v10,
          v11,
          v01,
          centerAt
        );
        if (centerPos === p00) {
          out.push(ex0, ey0, ex1, ey1, ex2, ey2, ex3, ey3);
        } else {
          out.push(ex0, ey0, ex3, ey3, ex1, ey1, ex2, ey2);
        }
      }
    }
  }

  return Float64Array.from(out);
}

/**
 * Evaluates `F(x, y) = lhs - rhs` over a `(resolution + 1) x (resolution + 1)`
 * grid across `bounds`, extracting `F = 0` contour segments and, for inequalities,
 * boundary-aligned fill triangles on the satisfied side (`F < 0` for `<`/`<=`,
 * `F > 0` for `>`/`>=`).
 */
export function sampleImplicitField(
  expr: CompiledGraphExpr,
  params: Readonly<Record<string, number>>,
  bounds: GraphBounds,
  resolution: number
): ImplicitSampleResult {
  const empty: ImplicitSampleResult = {
    segments: new Float64Array(0),
    dashed: false,
    fill: new Float64Array(0),
  };

  if (
    expr.error !== null ||
    (expr.kind !== 'implicit' && expr.kind !== 'inequality') ||
    !Number.isFinite(bounds.minX) ||
    !Number.isFinite(bounds.maxX) ||
    !Number.isFinite(bounds.minY) ||
    !Number.isFinite(bounds.maxY) ||
    bounds.maxX <= bounds.minX ||
    bounds.maxY <= bounds.minY
  ) {
    return empty;
  }

  const res = Math.max(2, Math.floor(resolution));
  const stride = res + 1;
  const xs = new Float64Array(stride);
  const ys = new Float64Array(stride);
  const dx = (bounds.maxX - bounds.minX) / res;
  const dy = (bounds.maxY - bounds.minY) / res;

  for (let i = 0; i <= res; i++) {
    xs[i] = i === res ? bounds.maxX : bounds.minX + i * dx;
    ys[i] = i === res ? bounds.maxY : bounds.minY + i * dy;
  }

  const field = new Float64Array(stride * stride);
  const vars: Record<string, number> = { ...params, x: 0, y: 0 };

  for (let j = 0; j <= res; j++) {
    vars.y = ys[j];
    const rowOff = j * stride;
    for (let i = 0; i <= res; i++) {
      vars.x = xs[i];
      field[rowOff + i] = expr.evaluate(vars);
    }
  }

  const centerAt = (cx: number, cy: number): number => {
    vars.x = cx;
    vars.y = cy;
    return expr.evaluate(vars);
  };

  if (expr.kind === 'implicit') {
    const segments = sampleImplicitContours(field, res, res, bounds, centerAt);
    return {
      segments,
      dashed: false,
      fill: new Float64Array(0),
    };
  }

  // Inequality: extract both F = 0 contour segments and boundary-aligned fill triangles
  // in a single pass so saddle center probes and edge crossings match identically.
  const dashed = expr.op === '<' || expr.op === '>';
  const wantPositive = expr.op === '>' || expr.op === '>=';
  const segOut: number[] = [];
  const fillOut: number[] = [];
  const polyX = new Float64Array(6);
  const polyY = new Float64Array(6);

  for (let j = 0; j < res; j++) {
    const y0 = ys[j];
    const y1 = ys[j + 1];
    const row0 = j * stride;
    const row1 = (j + 1) * stride;

    for (let i = 0; i < res; i++) {
      const v00 = field[row0 + i];
      const v10 = field[row0 + i + 1];
      const v11 = field[row1 + i + 1];
      const v01 = field[row1 + i];

      if (
        !Number.isFinite(v00) ||
        !Number.isFinite(v10) ||
        !Number.isFinite(v11) ||
        !Number.isFinite(v01)
      ) {
        continue;
      }

      const x0 = xs[i];
      const x1 = xs[i + 1];

      const p00 = v00 >= 0;
      const p10 = v10 >= 0;
      const p11 = v11 >= 0;
      const p01 = v01 >= 0;
      const mask = (p00 ? 1 : 0) | (p10 ? 2 : 0) | (p11 ? 4 : 0) | (p01 ? 8 : 0);

      if (mask === 0) {
        // All 4 corners strictly negative (F < 0)
        if (!wantPositive) {
          pushQuad(fillOut, x0, y0, x1, y1);
        }
        continue;
      }

      if (mask === 15) {
        // All 4 corners non-negative (F >= 0)
        if (wantPositive) {
          if (!dashed || v00 > 0 || v10 > 0 || v11 > 0 || v01 > 0) {
            pushQuad(fillOut, x0, y0, x1, y1);
          }
        } else if (!dashed && v00 === 0 && v10 === 0 && v11 === 0 && v01 === 0) {
          pushQuad(fillOut, x0, y0, x1, y1);
        }
        continue;
      }

      // Compute edge crossings in canonical edge directions (shared edges are bit-identical)
      const hasE0 = p00 !== p10;
      const hasE1 = p10 !== p11;
      const hasE2 = p11 !== p01;
      const hasE3 = p01 !== p00;

      const e0x = hasE0 ? interpZero(x0, x1, v00, v10) : 0;
      const e0y = y0;
      const e1x = x1;
      const e1y = hasE1 ? interpZero(y0, y1, v10, v11) : 0;
      const e2x = hasE2 ? interpZero(x0, x1, v01, v11) : 0;
      const e2y = y1;
      const e3x = x0;
      const e3y = hasE3 ? interpZero(y0, y1, v00, v01) : 0;

      const in0 = wantPositive ? p00 : !p00;
      const in1 = wantPositive ? p10 : !p10;
      const in2 = wantPositive ? p11 : !p11;
      const in3 = wantPositive ? p01 : !p01;

      // Saddle cell: 4 edge crossings (mask === 5 or mask === 10)
      if (mask === 5 || mask === 10) {
        const centerPos = resolveSaddleCenterSign(
          x0,
          y0,
          x1,
          y1,
          v00,
          v10,
          v11,
          v01,
          centerAt
        );

        if (centerPos === p00) {
          segOut.push(e0x, e0y, e1x, e1y, e2x, e2y, e3x, e3y);
        } else {
          segOut.push(e0x, e0y, e3x, e3y, e1x, e1y, e2x, e2y);
        }

        const centerIn = wantPositive ? centerPos : !centerPos;
        if (!centerIn) {
          // Two separated corner triangles
          if (in0) {
            pushTri(fillOut, x0, y0, e0x, e0y, e3x, e3y);
            pushTri(fillOut, x1, y1, e2x, e2y, e1x, e1y);
          } else {
            pushTri(fillOut, x1, y0, e1x, e1y, e0x, e0y);
            pushTri(fillOut, x0, y1, e3x, e3y, e2x, e2y);
          }
        } else {
          // Connected hexagon across the cell center (always convex: square minus 2 opposite corner triangles)
          if (in0) {
            polyX[0] = x0; polyY[0] = y0;
            polyX[1] = e0x; polyY[1] = e0y;
            polyX[2] = e1x; polyY[2] = e1y;
            polyX[3] = x1; polyY[3] = y1;
            polyX[4] = e2x; polyY[4] = e2y;
            polyX[5] = e3x; polyY[5] = e3y;
          } else {
            polyX[0] = e0x; polyY[0] = e0y;
            polyX[1] = x1; polyY[1] = y0;
            polyX[2] = e1x; polyY[2] = e1y;
            polyX[3] = e2x; polyY[3] = e2y;
            polyX[4] = x0; polyY[4] = y1;
            polyX[5] = e3x; polyY[5] = e3y;
          }
          pushConvexFan(fillOut, polyX, polyY, 6);
        }
        continue;
      }

      // Non-saddle cell: exactly 2 edge crossings -> 1 contour segment + 1 convex polygon
      let sCount = 0;
      let sx0 = 0;
      let sy0 = 0;
      let sx1 = 0;
      let sy1 = 0;
      if (hasE0) {
        sx0 = e0x;
        sy0 = e0y;
        sCount = 1;
      }
      if (hasE1) {
        if (sCount === 0) {
          sx0 = e1x;
          sy0 = e1y;
        } else {
          sx1 = e1x;
          sy1 = e1y;
        }
        sCount++;
      }
      if (hasE2) {
        if (sCount === 0) {
          sx0 = e2x;
          sy0 = e2y;
        } else {
          sx1 = e2x;
          sy1 = e2y;
        }
        sCount++;
      }
      if (hasE3) {
        sx1 = e3x;
        sy1 = e3y;
      }
      segOut.push(sx0, sy0, sx1, sy1);

      // Walk cell CCW to collect convex inside polygon
      let vCount = 0;
      if (in0) {
        polyX[vCount] = x0;
        polyY[vCount] = y0;
        vCount++;
      }
      if (hasE0) {
        polyX[vCount] = e0x;
        polyY[vCount] = e0y;
        vCount++;
      }
      if (in1) {
        polyX[vCount] = x1;
        polyY[vCount] = y0;
        vCount++;
      }
      if (hasE1) {
        polyX[vCount] = e1x;
        polyY[vCount] = e1y;
        vCount++;
      }
      if (in2) {
        polyX[vCount] = x1;
        polyY[vCount] = y1;
        vCount++;
      }
      if (hasE2) {
        polyX[vCount] = e2x;
        polyY[vCount] = e2y;
        vCount++;
      }
      if (in3) {
        polyX[vCount] = x0;
        polyY[vCount] = y1;
        vCount++;
      }
      if (hasE3) {
        polyX[vCount] = e3x;
        polyY[vCount] = e3y;
        vCount++;
      }
      pushConvexFan(fillOut, polyX, polyY, vCount);
    }
  }

  return {
    segments: Float64Array.from(segOut),
    dashed,
    fill: Float64Array.from(fillOut),
  };
}
