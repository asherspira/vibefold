/**
 * Pure spreadsheet formatting, parsing, vector-field sampling, and CSV/TSV export
 * utilities for the Catastrophe Lab Data Grid.
 */

import {
  DEFAULT_CALIBRATION_SPAN,
  WORLD_ANCHOR_MAX,
  WORLD_ANCHOR_MIN,
  simToReal,
  type ControlAxisDomains,
} from './catastropheDomain.ts';
import {
  evalMatrixEquationsField2D,
  getAlgebraBackend,
  type CompiledMatrix3x3,
  type Matrix3x3Exprs,
  type ParticleForceSource,
  type PlacedMatrixEquation,
} from './catastropheEquations.ts';
import {
  ORTHO_START_Z,
  compileCpuMultiverse,
  traceCpuRay,
} from './catastropheMetric.ts';
import {
  compileMouthsForUniverse,
  evalCompiledMouths2D,
} from './catastropheParticles.ts';
import type { TargetVectorGrid } from './catastropheSolver.ts';
import type { CompiledGraphExpr } from './mathGraphCore/graphCore.ts';
import type { MultiverseGraph } from './wormholeMultiverse.ts';

// ---------------------------------------------------------------------------
// 1. Nested 3×3 Matrix String Formatter & Parser: `[[a, b, c], [d, e, f], [g, h, i]]`
// ---------------------------------------------------------------------------

/**
 * Formats a 3×3 symbolic matrix into a compact nested bracket string:
 * `[[m00, m01, m02], [m10, m11, m12], [m20, m21, m22]]`.
 */
export function formatMatrix3x3NestedString(matrix: Matrix3x3Exprs): string {
  const rowStr = (row: readonly [string, string, string]) =>
    `[${row.map((cell) => cell.trim() || '0').join(', ')}]`;
  return `[${rowStr(matrix[0])}, ${rowStr(matrix[1])}, ${rowStr(matrix[2])}]`;
}

/**
 * Splits a string on a single-character separator at depth 0 (ignoring characters
 * inside `(...)`, `[...]`, or `{...}`). Returns `null` if brackets are unbalanced.
 */
function splitDepthZero(input: string, separator: ',' | ';'): string[] | null {
  const parts: string[] = [];
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let start = 0;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '(') parenDepth++;
    else if (ch === ')') {
      parenDepth--;
      if (parenDepth < 0) return null;
    } else if (ch === '[') bracketDepth++;
    else if (ch === ']') {
      bracketDepth--;
      if (bracketDepth < 0) return null;
    } else if (ch === '{') braceDepth++;
    else if (ch === '}') {
      braceDepth--;
      if (braceDepth < 0) return null;
    } else if (
      ch === separator &&
      parenDepth === 0 &&
      bracketDepth === 0 &&
      braceDepth === 0
    ) {
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }

  if (parenDepth !== 0 || bracketDepth !== 0 || braceDepth !== 0) {
    return null;
  }

  parts.push(input.slice(start).trim());
  return parts;
}

export interface Matrix3x3ParseResult {
  matrix: Matrix3x3Exprs | null;
  error: string | null;
}

/**
 * Parses a nested bracket 3×3 matrix string such as
 * `[[0, -1, 0], [1, 0, 0], [0, 0, 1]]` (or MATLAB-style `[0, -1, 0; 1, 0, 0; 0, 0, 1]`)
 * back into a `Matrix3x3Exprs` tuple. Safely preserves commas inside function calls
 * such as `max(x, y)` or `atan2(y, x)`.
 */
export function parseMatrix3x3NestedString(raw: string): Matrix3x3ParseResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { matrix: null, error: 'Matrix string cannot be empty' };
  }
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) {
    return {
      matrix: null,
      error: 'Expected [[r1c1, r1c2, r1c3], [r2c1, r2c2, r2c3], [r3c1, r3c2, r3c3]]',
    };
  }

  const inner = trimmed.slice(1, -1).trim();
  if (!inner) {
    return { matrix: null, error: 'Matrix must contain 3 rows' };
  }

  // Support semicolon-delimited shorthand `[a, b, c; d, e, f; g, h, i]` as well as nested `[[...], [...], [...]]`
  const semiRows = splitDepthZero(inner, ';');
  if (semiRows === null) {
    return { matrix: null, error: 'Unmatched brackets or parentheses' };
  }

  let rowStrings: string[];
  let expectBracketedRows: boolean;
  if (semiRows.length === 3) {
    rowStrings = semiRows;
    expectBracketedRows = false;
  } else {
    const commaRows = splitDepthZero(inner, ',');
    if (commaRows === null) {
      return { matrix: null, error: 'Unmatched brackets or parentheses' };
    }
    if (commaRows.length !== 3) {
      return {
        matrix: null,
        error: `Expected 3 rows, found ${commaRows.length}`,
      };
    }
    rowStrings = commaRows;
    expectBracketedRows = true;
  }

  const parsedRows: [string, string, string][] = [];
  for (let r = 0; r < 3; r++) {
    let rowText = rowStrings[r];
    if (rowText.startsWith('[') && rowText.endsWith(']')) {
      rowText = rowText.slice(1, -1).trim();
    } else if (expectBracketedRows) {
      return {
        matrix: null,
        error: `Row ${r + 1} must be wrapped in [...]`,
      };
    }

    const cols = splitDepthZero(rowText, ',');
    if (cols === null) {
      return {
        matrix: null,
        error: `Unmatched parentheses or brackets in row ${r + 1}`,
      };
    }
    if (cols.length !== 3) {
      return {
        matrix: null,
        error: `Row ${r + 1} must have 3 entries, found ${cols.length}`,
      };
    }
    for (let c = 0; c < 3; c++) {
      if (!cols[c]) {
        return {
          matrix: null,
          error: `Empty entry at row ${r + 1}, col ${c + 1}`,
        };
      }
    }
    parsedRows.push([cols[0], cols[1], cols[2]]);
  }

  return {
    matrix: [parsedRows[0], parsedRows[1], parsedRows[2]],
    error: null,
  };
}

// ---------------------------------------------------------------------------
// 2. Graph Expression Assumed Type Formatter
// ---------------------------------------------------------------------------

export function formatGraphExpressionAssumedType(
  compiled: CompiledGraphExpr | undefined,
  source: string
): string {
  if (source.trim() === '') return 'empty';
  switch (compiled?.kind) {
    case 'parametric':
      return 'parametric';
    case 'polar':
      return 'polar';
    case 'point':
      return 'point';
    case 'polyline':
      return 'polyline';
    case 'polyline-family':
      return 'polyline family';
    case 'geometry':
      return 'geometry';
    case 'explicit-y':
      return 'explicit · y = f(x)';
    case 'explicit-x':
      return 'explicit · x = g(y)';
    case 'implicit':
      return 'implicit';
    case 'inequality':
      return 'inequality';
    case 'definition':
      return 'definition';
    default:
      return compiled?.error ? 'invalid' : 'expression';
  }
}

// ---------------------------------------------------------------------------
// 3. Vector Field Table Sampling & Export
// ---------------------------------------------------------------------------

export type VectorFieldSourceId =
  | 'painted'
  | 'local-force'
  | 'base-flow'
  | 'combined'
  | `matrix:${string}`;

export type VectorFieldBoundsMode = 'calc-bounds' | 'viewport';

export interface VectorFieldSampleRow {
  /** Grid column index (key). */
  ix: number;
  /** Grid row index (key). */
  iy: number;
  /** Control-space X coordinate (key). */
  simX: number;
  /** Control-space Y coordinate (key). */
  simY: number;
  /** Domain-calibrated X coordinate (key). */
  adjX: number;
  /** Domain-calibrated Y coordinate (key). */
  adjY: number;
  /** Vector X component. */
  vx: number;
  /** Vector Y component. */
  vy: number;
  /** Vector magnitude |V|. */
  magnitude: number;
  /** Vector angle in degrees [-180, 180]. */
  angleDeg: number;
  /** Painted field weight (painted field only). */
  weight?: number;
  /** Whether cell lies inside [-4, 4] calculation bounds (painted field only). */
  inBounds?: boolean;
  /** Destination regime ID (base flow only). */
  regime?: string;
  /** Portal crossing count (base flow only). */
  crossings?: number;
  /** Local coordinates relative to equation origin (matrix equation field only). */
  localX?: number;
  localY?: number;
  /** Homogeneous divisor w (matrix equation field only). */
  homogeneousW?: number;
  /** Whether sample lies inside clip radius (matrix equation field only). */
  inClip?: boolean;
}

export interface VectorFieldTableColumn {
  key: keyof VectorFieldSampleRow;
  header: string;
  group: 'location' | 'vector' | 'meta';
  decimals?: number;
}

export interface VectorFieldTableResult {
  sourceId: VectorFieldSourceId;
  title: string;
  slug: string;
  columns: readonly VectorFieldTableColumn[];
  rows: readonly VectorFieldSampleRow[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
}

export interface SampleVectorFieldTableOptions {
  sourceId: VectorFieldSourceId;
  graph: MultiverseGraph;
  targetGrid: TargetVectorGrid;
  matrixEquations: readonly PlacedMatrixEquation[];
  compiledEquations: ReadonlyMap<string, CompiledMatrix3x3>;
  mathParamValues: Readonly<Record<string, number>>;
  particleForceSource: ParticleForceSource;
  axisDomains: ControlAxisDomains;
  controlCenter: readonly [number, number];
  orthoScale: number;
  viewportAspect: number;
  boundsMode: VectorFieldBoundsMode;
  resolution: number;
  /** For `painted` field: if true, include only cells with weight > 0 (default true). */
  paintedOnly?: boolean;
}

function makeAxisHeader(prefix: string, label: string, unit: string): string {
  const cleanLabel = label.trim() || prefix;
  const cleanUnit = unit.trim();
  return cleanUnit ? `${cleanLabel} (${cleanUnit})` : cleanLabel;
}

function safeAngleDeg(vx: number, vy: number): number {
  if (Math.hypot(vx, vy) < 1e-9) return 0;
  return (Math.atan2(vy, vx) * 180) / Math.PI;
}

export function sampleVectorFieldTable(
  opts: SampleVectorFieldTableOptions
): VectorFieldTableResult {
  const {
    sourceId,
    graph,
    targetGrid,
    matrixEquations,
    compiledEquations,
    mathParamValues,
    particleForceSource,
    axisDomains,
    controlCenter,
    orthoScale,
    viewportAspect,
    boundsMode,
    paintedOnly = true,
  } = opts;

  const res = Math.max(4, Math.min(48, Math.round(opts.resolution)));
  const xDomainHeader = `adj_x (${makeAxisHeader('X', axisDomains.x.label, axisDomains.x.unit)})`;
  const yDomainHeader = `adj_y (${makeAxisHeader('Y', axisDomains.y.label, axisDomains.y.unit)})`;

  const baseLocationCols: VectorFieldTableColumn[] = [
    { key: 'ix', header: 'ix', group: 'location', decimals: 0 },
    { key: 'iy', header: 'iy', group: 'location', decimals: 0 },
    { key: 'simX', header: 'sim_x', group: 'location', decimals: 4 },
    { key: 'simY', header: 'sim_y', group: 'location', decimals: 4 },
    {
      key: 'adjX',
      header: xDomainHeader,
      group: 'location',
      decimals: Math.max(2, axisDomains.x.decimals),
    },
    {
      key: 'adjY',
      header: yDomainHeader,
      group: 'location',
      decimals: Math.max(2, axisDomains.y.decimals),
    },
  ];

  const baseVectorCols: VectorFieldTableColumn[] = [
    { key: 'vx', header: 'vx', group: 'vector', decimals: 5 },
    { key: 'vy', header: 'vy', group: 'vector', decimals: 5 },
    { key: 'magnitude', header: 'magnitude', group: 'vector', decimals: 5 },
    { key: 'angleDeg', header: 'angle_deg', group: 'vector', decimals: 2 },
  ];

  const safeAspect = Math.max(0.4, Math.min(3.5, viewportAspect || 1.6));
  const bounds =
    boundsMode === 'viewport'
      ? {
          minX: controlCenter[0] - orthoScale * safeAspect,
          maxX: controlCenter[0] + orthoScale * safeAspect,
          minY: controlCenter[1] - orthoScale,
          maxY: controlCenter[1] + orthoScale,
        }
      : {
          minX: WORLD_ANCHOR_MIN,
          maxX: WORLD_ANCHOR_MAX,
          minY: WORLD_ANCHOR_MIN,
          maxY: WORLD_ANCHOR_MAX,
        };

  // 1. Painted Target Vector Field
  if (sourceId === 'painted') {
    const columns: VectorFieldTableColumn[] = [
      ...baseLocationCols,
      ...baseVectorCols,
      { key: 'weight', header: 'weight', group: 'meta', decimals: 4 },
      { key: 'inBounds', header: 'in_bounds', group: 'meta' },
    ];
    const rows: VectorFieldSampleRow[] = [];

    if (paintedOnly) {
      const sortedCells = Array.from(targetGrid.cells.values()).sort((a, b) =>
        a.iy !== b.iy ? a.iy - b.iy : a.ix - b.ix
      );
      for (const cell of sortedCells) {
        const mag = Math.hypot(cell.vx, cell.vy);
        rows.push({
          ix: cell.ix,
          iy: cell.iy,
          simX: cell.x,
          simY: cell.y,
          adjX: simToReal(cell.x, DEFAULT_CALIBRATION_SPAN, axisDomains.x),
          adjY: simToReal(cell.y, DEFAULT_CALIBRATION_SPAN, axisDomains.y),
          vx: cell.vx,
          vy: cell.vy,
          magnitude: mag,
          angleDeg: safeAngleDeg(cell.vx, cell.vy),
          weight: cell.weight,
          inBounds: cell.inBounds,
        });
      }
    } else {
      const n = targetGrid.size;
      for (let iy = 0; iy < n; iy++) {
        for (let ix = 0; ix < n; ix++) {
          const idx = iy * n + ix;
          const x = targetGrid.simMin + (ix + 0.5) * targetGrid.cellSize;
          const y = targetGrid.simMin + (iy + 0.5) * targetGrid.cellSize;
          const vx = targetGrid.vx[idx] ?? 0;
          const vy = targetGrid.vy[idx] ?? 0;
          const weight = targetGrid.weight[idx] ?? 0;
          const mag = Math.hypot(vx, vy);
          rows.push({
            ix,
            iy,
            simX: x,
            simY: y,
            adjX: simToReal(x, DEFAULT_CALIBRATION_SPAN, axisDomains.x),
            adjY: simToReal(y, DEFAULT_CALIBRATION_SPAN, axisDomains.y),
            vx,
            vy,
            magnitude: mag,
            angleDeg: safeAngleDeg(vx, vy),
            weight,
            inBounds: true,
          });
        }
      }
    }

    return {
      sourceId,
      title: 'Painted Target Vector Field',
      slug: 'painted-target-vector-field',
      columns,
      rows,
      bounds: {
        minX: targetGrid.simMin,
        maxX: targetGrid.simMax,
        minY: targetGrid.simMin,
        maxY: targetGrid.simMax,
      },
    };
  }

  // Helper to iterate cell centers across bounds
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;

  // 2. Local Force Vector Field (SDF)
  if (sourceId === 'local-force') {
    const mouths = compileMouthsForUniverse(graph, 0);
    const rows: VectorFieldSampleRow[] = [];
    for (let iy = 0; iy < res; iy++) {
      const y = bounds.minY + ((iy + 0.5) / res) * spanY;
      const adjY = simToReal(y, DEFAULT_CALIBRATION_SPAN, axisDomains.y);
      for (let ix = 0; ix < res; ix++) {
        const x = bounds.minX + ((ix + 0.5) / res) * spanX;
        const adjX = simToReal(x, DEFAULT_CALIBRATION_SPAN, axisDomains.x);
        const f = evalCompiledMouths2D(mouths, x, y);
        const mag = Math.hypot(f.ax, f.ay);
        rows.push({
          ix,
          iy,
          simX: x,
          simY: y,
          adjX,
          adjY,
          vx: f.ax,
          vy: f.ay,
          magnitude: mag,
          angleDeg: safeAngleDeg(f.ax, f.ay),
        });
      }
    }
    return {
      sourceId,
      title: 'Local Force Vector Field (SDF)',
      slug: 'local-force-vector-field',
      columns: [...baseLocationCols, ...baseVectorCols],
      rows,
      bounds,
    };
  }

  // 3. Base Displacement Flow (∞)
  if (sourceId === 'base-flow') {
    const mv = compileCpuMultiverse(graph);
    const columns: VectorFieldTableColumn[] = [
      ...baseLocationCols,
      ...baseVectorCols,
      { key: 'regime', header: 'regime', group: 'meta' },
      { key: 'crossings', header: 'crossings', group: 'meta', decimals: 0 },
    ];
    const rows: VectorFieldSampleRow[] = [];
    for (let iy = 0; iy < res; iy++) {
      const y = bounds.minY + ((iy + 0.5) / res) * spanY;
      const adjY = simToReal(y, DEFAULT_CALIBRATION_SPAN, axisDomains.y);
      for (let ix = 0; ix < res; ix++) {
        const x = bounds.minX + ((ix + 0.5) / res) * spanX;
        const adjX = simToReal(x, DEFAULT_CALIBRATION_SPAN, axisDomains.x);
        const tr = traceCpuRay(mv, [x, y, ORTHO_START_Z], [0, 0, -1], 0, true, 96, 8);
        const vx = tr.finalPos[0] - x;
        const vy = tr.finalPos[1] - y;
        const mag = Math.hypot(vx, vy);
        rows.push({
          ix,
          iy,
          simX: x,
          simY: y,
          adjX,
          adjY,
          vx,
          vy,
          magnitude: mag,
          angleDeg: safeAngleDeg(vx, vy),
          regime: mv.universeNames[tr.universeIdx] ?? `R${tr.universeIdx}`,
          crossings: tr.crossings,
        });
      }
    }
    return {
      sourceId,
      title: 'Base Flow Displacement Field (∞)',
      slug: 'base-flow-vector-field',
      columns,
      rows,
      bounds,
    };
  }

  // 4. Combined Particle Force Field
  if (sourceId === 'combined') {
    const mouths = compileMouthsForUniverse(graph, 0);
    const includeSdf = particleForceSource !== 'equations-only';
    const includeEqs = particleForceSource !== 'sdf-only';
    const rows: VectorFieldSampleRow[] = [];
    for (let iy = 0; iy < res; iy++) {
      const y = bounds.minY + ((iy + 0.5) / res) * spanY;
      const adjY = simToReal(y, DEFAULT_CALIBRATION_SPAN, axisDomains.y);
      for (let ix = 0; ix < res; ix++) {
        const x = bounds.minX + ((ix + 0.5) / res) * spanX;
        const adjX = simToReal(x, DEFAULT_CALIBRATION_SPAN, axisDomains.x);
        let vx = 0;
        let vy = 0;
        if (includeSdf) {
          const f = evalCompiledMouths2D(mouths, x, y);
          vx += f.ax;
          vy += f.ay;
        }
        if (includeEqs && matrixEquations.length > 0) {
          const [ex, ey] = evalMatrixEquationsField2D(
            matrixEquations,
            compiledEquations,
            mathParamValues,
            x,
            y
          );
          vx += ex;
          vy += ey;
        }
        const mag = Math.hypot(vx, vy);
        rows.push({
          ix,
          iy,
          simX: x,
          simY: y,
          adjX,
          adjY,
          vx,
          vy,
          magnitude: mag,
          angleDeg: safeAngleDeg(vx, vy),
        });
      }
    }
    return {
      sourceId,
      title: `Combined Force Field (${particleForceSource})`,
      slug: `combined-force-field-${particleForceSource}`,
      columns: [...baseLocationCols, ...baseVectorCols],
      rows,
      bounds,
    };
  }

  // 5. Individual Placed 3×3 Matrix Equation Vector Field (`matrix:<id>`)
  const eqId = sourceId.slice('matrix:'.length);
  const eq = matrixEquations.find((m) => m.id === eqId);
  const compiled = eq ? compiledEquations.get(eq.id) : undefined;
  const columns: VectorFieldTableColumn[] = [
    ...baseLocationCols,
    ...baseVectorCols,
    { key: 'localX', header: 'local_x', group: 'meta', decimals: 4 },
    { key: 'localY', header: 'local_y', group: 'meta', decimals: 4 },
    { key: 'homogeneousW', header: 'w', group: 'meta', decimals: 4 },
    { key: 'inClip', header: 'in_clip', group: 'meta' },
  ];
  const rows: VectorFieldSampleRow[] = [];

  if (eq && compiled && !compiled.hasErrors) {
    const backend = getAlgebraBackend(eq.algebra);
    const ox = eq.origin[0];
    const oy = eq.origin[1];
    const clipR = eq.clipRadius !== null && eq.clipRadius > 0 ? eq.clipRadius : null;

    for (let iy = 0; iy < res; iy++) {
      const y = bounds.minY + ((iy + 0.5) / res) * spanY;
      const adjY = simToReal(y, DEFAULT_CALIBRATION_SPAN, axisDomains.y);
      const ly = y - oy;
      for (let ix = 0; ix < res; ix++) {
        const x = bounds.minX + ((ix + 0.5) / res) * spanX;
        const adjX = simToReal(x, DEFAULT_CALIBRATION_SPAN, axisDomains.x);
        const lx = x - ox;
        const inClip = clipR === null ? true : Math.hypot(lx, ly) <= clipR;
        const ev = backend.evalField(compiled, lx, ly, mathParamValues);
        const vx = ev.nearHorizon || !Number.isFinite(ev.vx) ? 0 : ev.vx;
        const vy = ev.nearHorizon || !Number.isFinite(ev.vy) ? 0 : ev.vy;
        const mag = Math.hypot(vx, vy);
        rows.push({
          ix,
          iy,
          simX: x,
          simY: y,
          adjX,
          adjY,
          vx,
          vy,
          magnitude: mag,
          angleDeg: safeAngleDeg(vx, vy),
          localX: lx,
          localY: ly,
          homogeneousW: Number.isFinite(ev.w) ? ev.w : 0,
          inClip,
        });
      }
    }
  }

  const safeSlug = (eq?.name ?? 'matrix-equation')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return {
    sourceId,
    title: eq ? `Matrix Field: ${eq.name}` : 'Matrix Equation Vector Field',
    slug: `matrix-field-${safeSlug || 'equation'}`,
    columns,
    rows,
    bounds,
  };
}

// ---------------------------------------------------------------------------
// 4. CSV / TSV Serialization & Browser Export Helpers
// ---------------------------------------------------------------------------

export function csvEscapeCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function rowsToDelimitedText(
  headers: readonly string[],
  rows: readonly (readonly unknown[])[],
  delimiter: ',' | '\t' = ','
): string {
  const formatCell = (val: unknown) => {
    if (delimiter === '\t') {
      if (val === null || val === undefined) return '';
      return String(val).replace(/[\t\r\n]+/g, ' ');
    }
    return csvEscapeCell(val);
  };
  const lines: string[] = [headers.map(formatCell).join(delimiter)];
  for (let i = 0; i < rows.length; i++) {
    lines.push(rows[i].map(formatCell).join(delimiter));
  }
  return lines.join('\n');
}

function formatVectorCellValue(
  row: VectorFieldSampleRow,
  col: VectorFieldTableColumn
): string {
  const raw = row[col.key];
  if (raw === undefined || raw === null) return '';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return '';
    return col.decimals !== undefined ? raw.toFixed(col.decimals) : String(raw);
  }
  if (typeof raw === 'boolean') return raw ? 'true' : 'false';
  return String(raw);
}

export function vectorFieldTableToCsv(table: VectorFieldTableResult): string {
  const headers = table.columns.map((c) => c.header);
  const rows = table.rows.map((row) =>
    table.columns.map((col) => formatVectorCellValue(row, col))
  );
  return rowsToDelimitedText(headers, rows, ',');
}

export function vectorFieldTableToTsv(table: VectorFieldTableResult): string {
  const headers = table.columns.map((c) => c.header);
  const rows = table.rows.map((row) =>
    table.columns.map((col) => formatVectorCellValue(row, col))
  );
  return rowsToDelimitedText(headers, rows, '\t');
}

export function triggerCsvFileDownload(csvText: string, filenameBase: string): void {
  const cleanBase = filenameBase.replace(/\.csv$/i, '').replace(/[^a-z0-9._-]+/gi, '-');
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${cleanBase || 'data-grid'}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
