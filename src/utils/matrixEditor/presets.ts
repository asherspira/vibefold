/**
 * Math3ma homage presets after Tai-Danae Bradley,
 * "Viewing Matrices & Probability as Graphs" (math3ma.com) (§7.3).
 *
 * Includes the single pure embedding function `embedPresetIn3x3` that pads
 * non-3×3 presets with zeros (decision §10.3).
 */

import type { MatrixAxisLabels, MatrixDims, MatrixExprs } from './types.ts';

export interface Math3maPreset {
  id: string;
  name: string;
  shortName: string;
  nativeDims: MatrixDims;
  entries: MatrixExprs;
  labels: MatrixAxisLabels;
  notes: string;
  isJointProbability?: boolean;
}

export const MATH3MA_PRESETS: readonly Math3maPreset[] = [
  {
    id: 'every-matrix-is-a-graph',
    name: 'Math3ma · Every matrix is a graph',
    shortName: 'Every matrix is a graph',
    nativeDims: { rows: 3, cols: 2 },
    entries: [
      ['-1', '0'],
      ['4', '-3'],
      ['0', '2'],
    ],
    labels: {
      rows: ['x₁', 'x₂', 'x₃'],
      cols: ['y₁', 'y₂'],
    },
    notes: 'Opening figure; edges −1, 4, −3, 2; two zeros omitted.',
  },
  {
    id: 'multiplication-paths-m',
    name: 'Math3ma · Multiplication paths: M',
    shortName: 'Multiplication paths: M',
    nativeDims: { rows: 3, cols: 2 },
    entries: [
      ['-1', '2'],
      ['4', '-3'],
      ['1', '2'],
    ],
    labels: {
      rows: ['x₁', 'x₂', 'x₃'],
      cols: ['y₁', 'y₂'],
    },
    notes: 'Left factor in the multiplication paths figure.',
  },
  {
    id: 'multiplication-paths-n',
    name: 'Math3ma · Multiplication paths: N',
    shortName: 'Multiplication paths: N',
    nativeDims: { rows: 2, cols: 2 },
    entries: [
      ['5', '1'],
      ['-7', '-1'],
    ],
    labels: {
      rows: ['y₁', 'y₂'],
      cols: ['z₁', 'z₂'],
    },
    notes: 'Right factor; product MN = [[-19, -3], [41, 7], [-9, -1]].',
  },
  {
    id: 'symmetric-pattern',
    name: 'Math3ma · Symmetric pattern',
    shortName: 'Symmetric pattern',
    nativeDims: { rows: 3, cols: 3 },
    entries: [
      ['1', '0', '1'],
      ['0', '1', '0'],
      ['1', '0', '1'],
    ],
    labels: {
      rows: ['x₁', 'x₂', 'x₃'],
      cols: ['y₁', 'y₂', 'y₃'],
    },
    notes: 'Symmetric 3×3 pattern from the MMᵀ / MᵀM discussion.',
  },
  {
    id: 'complete-bipartite',
    name: 'Math3ma · Complete bipartite',
    shortName: 'Complete bipartite',
    nativeDims: { rows: 3, cols: 2 },
    entries: [
      ['-1', '2'],
      ['4', '-3'],
      ['1', '2'],
    ],
    labels: {
      rows: ['x₁', 'x₂', 'x₃'],
      cols: ['y₁', 'y₂'],
    },
    notes: 'No zeros — every row vertex connects to every column vertex.',
  },
  {
    id: 'joint-probability',
    name: 'Math3ma · Joint probability',
    shortName: 'Joint probability',
    nativeDims: { rows: 3, cols: 2 },
    entries: [
      ['1/8', '0'],
      ['1/2', '1/8'],
      ['0', '1/4'],
    ],
    labels: {
      rows: ['x₁', 'x₂', 'x₃'],
      cols: ['y₁', 'y₂'],
    },
    notes: 'Joint distribution; marginals p(x) = 1/8, 5/8, 1/4, p(y) = 5/8, 3/8; p(x₃ | y₂) = 2/3.',
    isJointProbability: true,
  },
  {
    id: 'relation-z2',
    name: 'Math3ma · Relation over ℤ₂',
    shortName: 'Relation over ℤ₂',
    nativeDims: { rows: 3, cols: 2 },
    entries: [
      ['1', '0'],
      ['1', '1'],
      ['0', '1'],
    ],
    labels: {
      rows: ['x₁', 'x₂', 'x₃'],
      cols: ['y₁', 'y₂'],
    },
    notes: 'Addendum: relation over ℤ₂ as a 0/1 adjacency matrix.',
  },
];

export interface EmbeddedPresetResult {
  cells: MatrixExprs;
  labels: MatrixAxisLabels;
  paddedRows: number[];
  paddedCols: number[];
}

/**
 * Embeds a Math3ma preset into a 3×3 matrix using the zero-padding rule (§7.3 & §10.3):
 * - 3×3 presets load directly with no padding.
 * - 3×2 presets append a zero third column and use the host's default third column label.
 * - 2×2 presets place the block top-left and pad both row 3 and col 3 with zeros,
 *   using the host's default third row and third column labels.
 */
export function embedPresetIn3x3(
  preset: Math3maPreset,
  hostDefaultLabels: MatrixAxisLabels
): EmbeddedPresetResult {
  const cells: MatrixExprs = [
    ['0', '0', '0'],
    ['0', '0', '0'],
    ['0', '0', '0'],
  ];

  const rowsToCopy = Math.min(3, preset.nativeDims.rows);
  const colsToCopy = Math.min(3, preset.nativeDims.cols);

  for (let r = 0; r < rowsToCopy; r++) {
    for (let c = 0; c < colsToCopy; c++) {
      cells[r][c] = preset.entries[r][c];
    }
  }

  const paddedRows: number[] = [];
  const paddedCols: number[] = [];

  const rowLabels: string[] = [];
  for (let r = 0; r < 3; r++) {
    if (r < preset.nativeDims.rows) {
      rowLabels.push(preset.labels.rows[r] ?? hostDefaultLabels.rows[r] ?? `x${r + 1}`);
    } else {
      paddedRows.push(r);
      rowLabels.push(hostDefaultLabels.rows[r] ?? `x${r + 1}`);
    }
  }

  const colLabels: string[] = [];
  for (let c = 0; c < 3; c++) {
    if (c < preset.nativeDims.cols) {
      colLabels.push(preset.labels.cols[c] ?? hostDefaultLabels.cols[c] ?? `y${c + 1}`);
    } else {
      paddedCols.push(c);
      colLabels.push(hostDefaultLabels.cols[c] ?? `y${c + 1}`);
    }
  }

  return {
    cells,
    labels: { rows: rowLabels, cols: colLabels },
    paddedRows,
    paddedCols,
  };
}
