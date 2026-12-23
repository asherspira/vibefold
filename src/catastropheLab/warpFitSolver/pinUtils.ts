import { WORMHOLE_SHAPES } from '../../utils/wormholeSdf.ts';
import type {
  FieldTypeFilter,
  PlotSquare,
  SdfScopeId,
  SolverConstraints,
  SymmetryMode,
  WarpFieldType,
  WarpPin,
  WarpPinHit,
  WarpPinSummary,
  WarpPolarityEstimate,
  WarpSeedPattern,
} from './types.ts';

export const WARP_DOMAIN_MIN = -4;
export const WARP_DOMAIN_MAX = 4;
export const WARP_DOMAIN_SPAN = WARP_DOMAIN_MAX - WARP_DOMAIN_MIN;

export const RECOMMENDED_PIN_MIN = 6;
export const RECOMMENDED_PIN_MAX = 20;

export const DISPLACEMENT_EPSILON = 0.05;

/** Distinct, high-contrast pin colors calibrated for dark scientific canvas backgrounds. */
export const PIN_COLORS: readonly string[] = [
  '#22d3ee', // cyan
  '#f59e0b', // amber
  '#a78bfa', // violet
  '#34d399', // emerald
  '#fb7185', // rose
  '#60a5fa', // blue
  '#facc15', // yellow
  '#f472b6', // pink
  '#2dd4bf', // teal
  '#fb923c', // orange
  '#818cf8', // indigo
  '#a3e635', // lime
] as const;

export const FAST_SUBSET_SHAPE_IDS: readonly number[] = [0, 1, 2, 3, 4, 5] as const;

export function getPinColor(pinId: number): string {
  const index = Math.abs(pinId - 1) % PIN_COLORS.length;
  return PIN_COLORS[index];
}

export function clampToDomain(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(WARP_DOMAIN_MIN, Math.min(WARP_DOMAIN_MAX, value));
}

export function roundCoord(value: number): number {
  const rounded = Math.round(clampToDomain(value) * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}

export function computePlotSquare(
  canvasWidth: number,
  canvasHeight: number,
  padding = 36
): PlotSquare {
  const availW = Math.max(40, canvasWidth - padding * 2);
  const availH = Math.max(40, canvasHeight - padding * 2);
  const size = Math.min(availW, availH);
  const left = (canvasWidth - size) * 0.5;
  const top = (canvasHeight - size) * 0.5;
  return { left, top, size };
}

export function simToCanvas(
  simX: number,
  simY: number,
  plot: PlotSquare
): [number, number] {
  const u = (simX - WARP_DOMAIN_MIN) / WARP_DOMAIN_SPAN;
  const v = (WARP_DOMAIN_MAX - simY) / WARP_DOMAIN_SPAN;
  return [plot.left + u * plot.size, plot.top + v * plot.size];
}

export function canvasToSim(
  canvasX: number,
  canvasY: number,
  plot: PlotSquare
): [number, number] {
  const u = (canvasX - plot.left) / plot.size;
  const v = (canvasY - plot.top) / plot.size;
  const simX = WARP_DOMAIN_MIN + u * WARP_DOMAIN_SPAN;
  const simY = WARP_DOMAIN_MAX - v * WARP_DOMAIN_SPAN;
  return [clampToDomain(simX), clampToDomain(simY)];
}

export function getNextPinId(pins: readonly WarpPin[]): number {
  let maxId = 0;
  for (const pin of pins) {
    if (pin.id > maxId) maxId = pin.id;
  }
  return maxId + 1;
}

export function createConcentricRingPins(startId = 1): WarpPin[] {
  const pins: WarpPin[] = [];
  let id = startId;

  // Inner ring: 4 pins at radius 1.25, angled at 45°, 135°, 225°, 315°
  const innerRadius = 1.25;
  for (let i = 0; i < 4; i++) {
    const theta = (Math.PI / 4) + (i * Math.PI) / 2;
    const x = roundCoord(Math.cos(theta) * innerRadius);
    const y = roundCoord(Math.sin(theta) * innerRadius);
    pins.push({
      id: id++,
      startXY: [x, y],
      targetXY: [x, y],
      expectThroat: false,
      weight: 1,
    });
  }

  // Outer ring: 8 pins at radius 2.6, spaced every 45°
  const outerRadius = 2.6;
  for (let i = 0; i < 8; i++) {
    const theta = (i * Math.PI) / 4;
    const x = roundCoord(Math.cos(theta) * outerRadius);
    const y = roundCoord(Math.sin(theta) * outerRadius);
    pins.push({
      id: id++,
      startXY: [x, y],
      targetXY: [x, y],
      expectThroat: false,
      weight: 1,
    });
  }

  return pins;
}

export function createGridPatchPins(gridSize: 3 | 4, startId = 1): WarpPin[] {
  const pins: WarpPin[] = [];
  let id = startId;
  const extent = gridSize === 3 ? 1.8 : 2.25;
  const step = (extent * 2) / (gridSize - 1);

  for (let row = 0; row < gridSize; row++) {
    const y = roundCoord(extent - row * step);
    for (let col = 0; col < gridSize; col++) {
      const x = roundCoord(-extent + col * step);
      pins.push({
        id: id++,
        startXY: [x, y],
        targetXY: [x, y],
        expectThroat: false,
        weight: 1,
      });
    }
  }

  return pins;
}

export function createSeedPatternPins(pattern: WarpSeedPattern, startId = 1): WarpPin[] {
  switch (pattern) {
    case 'concentric-ring':
      return createConcentricRingPins(startId);
    case 'patch-3x3':
      return createGridPatchPins(3, startId);
    case 'patch-4x4':
      return createGridPatchPins(4, startId);
  }
}

type PointTransform = (x: number, y: number) => [number, number];

function getSymmetryPartnerTransforms(mode: SymmetryMode): PointTransform[] {
  if (mode === 'radial4') {
    return [
      (x, y) => [-y, x],
      (x, y) => [-x, -y],
      (x, y) => [y, -x],
    ];
  }
  if (mode === 'mirrorXY') {
    return [
      (x, y) => [-x, y],
      (x, y) => [x, -y],
      (x, y) => [-x, -y],
    ];
  }
  return [];
}

function dist2D(a: readonly [number, number], b: readonly [number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/**
 * Create a new pin plus any symmetric partner pins according to the active Symmetry Brush.
 * Deduplicates points that collapse onto an axis or the origin.
 */
export function createSymmetricPins(
  startXY: [number, number],
  targetXY: [number, number],
  nextId: number,
  symmetry: SymmetryMode
): WarpPin[] {
  const sx = roundCoord(startXY[0]);
  const sy = roundCoord(startXY[1]);
  const tx = roundCoord(targetXY[0]);
  const ty = roundCoord(targetXY[1]);

  const created: WarpPin[] = [
    {
      id: nextId,
      startXY: [sx, sy],
      targetXY: [tx, ty],
      expectThroat: false,
      weight: 1,
    },
  ];

  const transforms = getSymmetryPartnerTransforms(symmetry);
  let idCounter = nextId + 1;

  for (const transform of transforms) {
    const [psx, psy] = transform(sx, sy);
    const candidateStart: [number, number] = [roundCoord(psx), roundCoord(psy)];
    const tooClose = created.some((p) => dist2D(p.startXY, candidateStart) < 0.15);
    if (tooClose) continue;

    const [ptx, pty] = transform(tx, ty);
    created.push({
      id: idCounter++,
      startXY: candidateStart,
      targetXY: [roundCoord(ptx), roundCoord(pty)],
      expectThroat: false,
      weight: 1,
    });
  }

  return created;
}

/**
 * Update a single pin's start or target handle, and if Symmetry Brush is active,
 * propagate the mirrored/rotated update to existing symmetric counterpart pins.
 */
export function applySymmetryMove(
  pins: readonly WarpPin[],
  movedPinId: number,
  handle: 'start' | 'target',
  nextXY: [number, number],
  symmetry: SymmetryMode
): WarpPin[] {
  const sourcePin = pins.find((p) => p.id === movedPinId);
  if (!sourcePin) return [...pins];

  const clampedNext: [number, number] = [roundCoord(nextXY[0]), roundCoord(nextXY[1])];
  const transforms = getSymmetryPartnerTransforms(symmetry);

  if (transforms.length === 0) {
    return pins.map((pin) => {
      if (pin.id !== movedPinId) return pin;
      return handle === 'start'
        ? { ...pin, startXY: clampedNext }
        : { ...pin, targetXY: clampedNext };
    });
  }

  // Match partner pins by comparing their startXY against symmetric images of sourcePin.startXY
  const partnerUpdates = new Map<number, [number, number]>();
  const matchTolerance = 0.35;

  for (const transform of transforms) {
    const expectedStart = transform(sourcePin.startXY[0], sourcePin.startXY[1]);
    let bestPin: WarpPin | null = null;
    let bestDist = matchTolerance;

    for (const candidate of pins) {
      if (candidate.id === movedPinId || partnerUpdates.has(candidate.id)) continue;
      const d = dist2D(candidate.startXY, expectedStart);
      if (d < bestDist) {
        bestDist = d;
        bestPin = candidate;
      }
    }

    if (bestPin) {
      const transformedNext = transform(clampedNext[0], clampedNext[1]);
      partnerUpdates.set(bestPin.id, [
        roundCoord(transformedNext[0]),
        roundCoord(transformedNext[1]),
      ]);
    }
  }

  return pins.map((pin) => {
    if (pin.id === movedPinId) {
      return handle === 'start'
        ? { ...pin, startXY: clampedNext }
        : { ...pin, targetXY: clampedNext };
    }
    const partnerNext = partnerUpdates.get(pin.id);
    if (!partnerNext) return pin;
    return handle === 'start'
      ? { ...pin, startXY: partnerNext }
      : { ...pin, targetXY: partnerNext };
  });
}

/**
 * Toggle expectThroat on a pin, and when a Symmetry Brush is active, synchronize
 * the toggled throat flag across its symmetric counterpart pins as well.
 */
export function applySymmetryThroatToggle(
  pins: readonly WarpPin[],
  pinId: number,
  symmetry: SymmetryMode
): WarpPin[] {
  const sourcePin = pins.find((p) => p.id === pinId);
  if (!sourcePin) return [...pins];

  const nextThroat = !sourcePin.expectThroat;
  const transforms = getSymmetryPartnerTransforms(symmetry);
  const affectedIds = new Set<number>([pinId]);

  if (transforms.length > 0) {
    const matchTolerance = 0.35;
    for (const transform of transforms) {
      const expectedStart = transform(sourcePin.startXY[0], sourcePin.startXY[1]);
      let bestPin: WarpPin | null = null;
      let bestDist = matchTolerance;
      for (const candidate of pins) {
        if (affectedIds.has(candidate.id)) continue;
        const d = dist2D(candidate.startXY, expectedStart);
        if (d < bestDist) {
          bestDist = d;
          bestPin = candidate;
        }
      }
      if (bestPin) {
        affectedIds.add(bestPin.id);
      }
    }
  }

  return pins.map((pin) =>
    affectedIds.has(pin.id) ? { ...pin, expectThroat: nextThroat } : pin
  );
}

/**
 * Hit-test pins in simulation coordinates.
 * Destination ghosts ('target') take priority over start pins ('start') so unwarped
 * seed pins (where targetXY === startXY) immediately pull out their destination ghost on drag.
 */
export function hitTestWarpPins(
  pins: readonly WarpPin[],
  simX: number,
  simY: number,
  hitRadiusSim: number
): WarpPinHit | null {
  // Pass 1: check destination ghosts (top-most first)
  let bestTarget: { pinId: number; dist: number } | null = null;
  for (let i = pins.length - 1; i >= 0; i--) {
    const pin = pins[i];
    const d = Math.hypot(simX - pin.targetXY[0], simY - pin.targetXY[1]);
    if (d <= hitRadiusSim && (!bestTarget || d < bestTarget.dist)) {
      bestTarget = { pinId: pin.id, dist: d };
    }
  }
  if (bestTarget) {
    return { pinId: bestTarget.pinId, handle: 'target' };
  }

  // Pass 2: check start pins (top-most first)
  let bestStart: { pinId: number; dist: number } | null = null;
  for (let i = pins.length - 1; i >= 0; i--) {
    const pin = pins[i];
    const d = Math.hypot(simX - pin.startXY[0], simY - pin.startXY[1]);
    if (d <= hitRadiusSim && (!bestStart || d < bestStart.dist)) {
      bestStart = { pinId: pin.id, dist: d };
    }
  }
  if (bestStart) {
    return { pinId: bestStart.pinId, handle: 'start' };
  }

  return null;
}

/**
 * Stage 0 live heuristic summary of the user's sketched pin map:
 * computes displacement statistics, weighted deflection centroid, and inferred field polarity.
 */
export function summarizeWarpPins(pins: readonly WarpPin[]): WarpPinSummary {
  const pinCount = pins.length;
  if (pinCount === 0) {
    return {
      pinCount: 0,
      displacedCount: 0,
      throatCount: 0,
      meanDisplacement: 0,
      maxDisplacement: 0,
      centroid: null,
      estimatedPolarity: 'unwarped',
    };
  }

  let displacedCount = 0;
  let throatCount = 0;
  let sumDisp = 0;
  let maxDisp = 0;
  let weightedX = 0;
  let weightedY = 0;
  let totalWeight = 0;

  for (const pin of pins) {
    if (pin.expectThroat) throatCount++;
    const dx = pin.targetXY[0] - pin.startXY[0];
    const dy = pin.targetXY[1] - pin.startXY[1];
    const mag = Math.hypot(dx, dy);
    sumDisp += mag;
    if (mag > maxDisp) maxDisp = mag;
    if (mag > DISPLACEMENT_EPSILON || pin.expectThroat) {
      displacedCount++;
      const w = (pin.weight ?? 1) * (mag * mag + (pin.expectThroat ? 0.5 : 0));
      // Weight toward the midpoint of start and target so inward convergence locates the sink center
      const mx = (pin.startXY[0] + pin.targetXY[0]) * 0.5;
      const my = (pin.startXY[1] + pin.targetXY[1]) * 0.5;
      weightedX += mx * w;
      weightedY += my * w;
      totalWeight += w;
    }
  }

  const meanDisplacement = sumDisp / pinCount;

  if (displacedCount === 0 || totalWeight <= 1e-6) {
    return {
      pinCount,
      displacedCount: 0,
      throatCount,
      meanDisplacement,
      maxDisplacement: maxDisp,
      centroid: null,
      estimatedPolarity: 'unwarped',
    };
  }

  const centroid: [number, number] = [
    roundCoord(weightedX / totalWeight),
    roundCoord(weightedY / totalWeight),
  ];

  // Radial convergence test relative to the estimated centroid
  let radialScoreSum = 0;
  let radialCount = 0;
  for (const pin of pins) {
    const dx = pin.targetXY[0] - pin.startXY[0];
    const dy = pin.targetXY[1] - pin.startXY[1];
    const dispMag = Math.hypot(dx, dy);
    if (dispMag <= DISPLACEMENT_EPSILON) continue;

    const toCenterX = centroid[0] - pin.startXY[0];
    const toCenterY = centroid[1] - pin.startXY[1];
    const toCenterMag = Math.hypot(toCenterX, toCenterY);
    if (toCenterMag <= 0.1) continue;

    const dot = (dx * toCenterX + dy * toCenterY) / (dispMag * toCenterMag);
    radialScoreSum += dot;
    radialCount++;
  }

  let estimatedPolarity: WarpPolarityEstimate = 'cusp';
  if (radialCount > 0) {
    const avgRadial = radialScoreSum / radialCount;
    if (avgRadial > 0.35) {
      estimatedPolarity = 'attractor';
    } else if (avgRadial < -0.35) {
      estimatedPolarity = 'repeller';
    } else {
      estimatedPolarity = 'cusp';
    }
  } else if (throatCount > 0) {
    estimatedPolarity = 'attractor';
  }

  return {
    pinCount,
    displacedCount,
    throatCount,
    meanDisplacement,
    maxDisplacement: maxDisp,
    centroid,
    estimatedPolarity,
  };
}

export function getCandidateSdfIdsForScope(scope: SdfScopeId): string[] {
  if (scope === 'fast-subset') {
    return WORMHOLE_SHAPES.filter((s) =>
      FAST_SUBSET_SHAPE_IDS.includes(s.id)
    ).map((s) => String(s.id));
  }
  if (scope === 'all-core') {
    return WORMHOLE_SHAPES.filter((s) => s.category === 'Core').map((s) =>
      String(s.id)
    );
  }
  return WORMHOLE_SHAPES.map((s) => String(s.id));
}

export function buildSolverConstraints(
  fieldFilter: FieldTypeFilter,
  sdfScope: SdfScopeId,
  zDepth = 0,
  allowAnisotropicTransform = true,
  optimizeZDepth = false
): SolverConstraints {
  const allowedFieldTypes: WarpFieldType[] =
    fieldFilter === 'auto' ? ['attractor', 'repeller', 'cusp'] : [fieldFilter];
  return {
    allowedFieldTypes,
    candidateSdfIds: getCandidateSdfIdsForScope(sdfScope),
    zDepth,
    allowAnisotropicTransform,
    optimizeZDepth,
  };
}

export function formatPinCoord(v: number): string {
  const fixed = v.toFixed(2);
  return fixed === '-0.00' ? '0.00' : fixed;
}
