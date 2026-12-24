import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeFittedGridMesh } from './evaluator';
import {
  DISPLACEMENT_EPSILON,
  WARP_DOMAIN_MAX,
  WARP_DOMAIN_MIN,
  WARP_DOMAIN_SPAN,
  applySymmetryMove,
  applySymmetryThroatToggle,
  canvasToSim,
  computePlotSquare,
  createSymmetricPins,
  formatPinCoord,
  getNextPinId,
  getPinColor,
  hitTestWarpPins,
  simToCanvas,
} from './pinUtils';
import type {
  PlotSquare,
  SolvedCandidate,
  SymmetryMode,
  ViewLayerMode,
  WarpPin,
  WarpPinHit,
  WarpPinSummary,
} from './types';

export interface WarpPointMapCanvasProps {
  pins: readonly WarpPin[];
  selectedPinId: number | null;
  symmetry: SymmetryMode;
  viewLayer: ViewLayerMode;
  summary: WarpPinSummary;
  activeCandidate?: SolvedCandidate | null;
  onSelectPin: (pinId: number | null) => void;
  /** Called during continuous dragging without pushing undo snapshots. */
  onPreviewPins: (nextPins: WarpPin[]) => void;
  /** Called once at gesture completion (or click action) to commit an undoable pin state. */
  onCommitPins: (nextPins: WarpPin[], previousPins: WarpPin[]) => void;
}

interface ActiveDragState {
  kind: 'create' | 'move';
  pointerId: number;
  startPinsSnapshot: WarpPin[];
  createStartXY?: [number, number];
  createCurrentXY?: [number, number];
  movePinId?: number;
  moveHandle?: 'start' | 'target';
  didMove: boolean;
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  angle: number,
  size: number,
  color: string
) {
  ctx.save();
  ctx.translate(tipX, tipY);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-size, -size * 0.52);
  ctx.lineTo(-size * 0.72, 0);
  ctx.lineTo(-size, size * 0.52);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawPinPair(
  ctx: CanvasRenderingContext2D,
  pin: WarpPin,
  plot: PlotSquare,
  opts: {
    selected: boolean;
    hoveredHandle: 'start' | 'target' | null;
    isGhostPreview?: boolean;
  }
) {
  const color = getPinColor(pin.id);
  const [sx, sy] = simToCanvas(pin.startXY[0], pin.startXY[1], plot);
  const [tx, ty] = simToCanvas(pin.targetXY[0], pin.targetXY[1], plot);
  const dx = tx - sx;
  const dy = ty - sy;
  const pxDist = Math.hypot(dx, dy);
  const simDist = Math.hypot(
    pin.targetXY[0] - pin.startXY[0],
    pin.targetXY[1] - pin.startXY[1]
  );

  const startRadius = opts.hoveredHandle === 'start' || opts.selected ? 11 : 9.5;
  const ghostRadius = opts.hoveredHandle === 'target' || opts.selected ? 12.5 : 11;

  ctx.save();
  if (opts.isGhostPreview) {
    ctx.globalAlpha = 0.75;
  }

  // 1. Connecting rubber-band vector arrow when displaced
  if (pxDist > 6) {
    const ux = dx / pxDist;
    const uy = dy / pxDist;
    const lineStartX = sx + ux * (startRadius + 1);
    const lineStartY = sy + uy * (startRadius + 1);
    const lineEndX = tx - ux * (ghostRadius + 2);
    const lineEndY = ty - uy * (ghostRadius + 2);

    const perpX = -uy;
    const perpY = ux;
    const curveOffset = Math.min(18, pxDist * 0.08);
    const ctrlX = (lineStartX + lineEndX) * 0.5 + perpX * curveOffset;
    const ctrlY = (lineStartY + lineEndY) * 0.5 + perpY * curveOffset;

    ctx.beginPath();
    ctx.setLineDash([5, 4]);
    ctx.moveTo(lineStartX, lineStartY);
    if (pxDist > 26) {
      ctx.quadraticCurveTo(ctrlX, ctrlY, lineEndX, lineEndY);
    } else {
      ctx.lineTo(lineEndX, lineEndY);
    }
    ctx.strokeStyle = pin.expectThroat ? '#c084fc' : color;
    ctx.lineWidth = opts.selected ? 2.25 : 1.75;
    ctx.stroke();
    ctx.setLineDash([]);

    if (pxDist > startRadius + ghostRadius + 6) {
      const tangentAngle =
        pxDist > 26
          ? Math.atan2(lineEndY - ctrlY, lineEndX - ctrlX)
          : Math.atan2(dy, dx);
      drawArrowhead(
        ctx,
        lineEndX,
        lineEndY,
        tangentAngle,
        8.5,
        pin.expectThroat ? '#c084fc' : color
      );
    }
  }

  // 2. Destination Ghost (translucent ring, or violet portal ring if expectThroat)
  if (simDist > DISPLACEMENT_EPSILON || pin.expectThroat || opts.hoveredHandle === 'target') {
    const ghostStroke = pin.expectThroat ? '#c084fc' : color;

    if (pin.expectThroat) {
      ctx.beginPath();
      ctx.setLineDash([3, 3]);
      ctx.arc(tx, ty, ghostRadius + 4.5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.72)';
      ctx.lineWidth = 1.35;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.beginPath();
    ctx.arc(tx, ty, ghostRadius, 0, Math.PI * 2);
    ctx.fillStyle = pin.expectThroat
      ? 'rgba(168, 85, 247, 0.24)'
      : `${color}30`;
    ctx.fill();
    ctx.lineWidth = opts.hoveredHandle === 'target' ? 2.5 : 2;
    ctx.strokeStyle = ghostStroke;
    if (pin.expectThroat) {
      ctx.setLineDash([4, 2.5]);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    if (pxDist > 16) {
      ctx.font = '600 9.5px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = pin.expectThroat ? '#f3e8ff' : '#f8fafc';
      ctx.fillText(String(pin.id), tx, ty + 0.5);
    }
  } else {
    ctx.beginPath();
    ctx.setLineDash([3, 3]);
    ctx.arc(sx, sy, startRadius + 4.5, 0, Math.PI * 2);
    ctx.strokeStyle = `${color}78`;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 3. Start Pin (solid numbered circle anchored to the grid, or violet portal ring if expectThroat)
  const pinWeight = pin.weight ?? 1;
  if (Math.abs(pinWeight - 1) > 0.08 && !pin.expectThroat) {
    ctx.beginPath();
    ctx.arc(sx, sy, startRadius + 2.5, 0, Math.PI * 2);
    ctx.strokeStyle = pinWeight > 1 ? 'rgba(250, 204, 21, 0.72)' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = pinWeight > 1 ? 1.8 : 1.0;
    ctx.stroke();
  }

  if (opts.selected) {
    ctx.beginPath();
    ctx.arc(sx, sy, startRadius + (pin.expectThroat ? 5.5 : 3.5), 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.78)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  if (pin.expectThroat) {
    // Unmistakable event-horizon portal indicator even when undisplaced
    ctx.beginPath();
    ctx.setLineDash([3, 2.5]);
    ctx.arc(sx, sy, startRadius + 4, 0, Math.PI * 2);
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(sx, sy, startRadius, 0, Math.PI * 2);
    ctx.fillStyle = '#2e1065';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#c084fc';
    ctx.stroke();

    ctx.font = '700 10px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f3e8ff';
    ctx.fillText(String(pin.id), sx, sy + 0.5);
  } else {
    ctx.beginPath();
    ctx.arc(sx, sy, startRadius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1.75;
    ctx.strokeStyle = '#050810';
    ctx.stroke();

    ctx.font = '700 10px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#04070e';
    ctx.fillText(String(pin.id), sx, sy + 0.5);
  }

  ctx.restore();
}

export const WarpPointMapCanvas: React.FC<WarpPointMapCanvasProps> = ({
  pins,
  selectedPinId,
  symmetry,
  viewLayer,
  summary,
  activeCandidate = null,
  onSelectPin,
  onPreviewPins,
  onCommitPins,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 640,
    height: 520,
  });
  const [hoveredHit, setHoveredHit] = useState<WarpPinHit | null>(null);
  const [cursorSim, setCursorSim] = useState<[number, number] | null>(null);
  const [draftCreatePins, setDraftCreatePins] = useState<WarpPin[]>([]);
  const dragRef = useRef<ActiveDragState | null>(null);

  // Phase 3/4: Compute high-resolution 21x21 Verlet-warped coordinate mesh & exact SDF contour
  const fittedMesh = useMemo(() => {
    if (!activeCandidate) return null;
    return computeFittedGridMesh(activeCandidate, 21);
  }, [activeCandidate]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.max(240, Math.floor(rect.width));
      const height = Math.max(240, Math.floor(rect.height));
      setCanvasSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height }
      );
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const getPlot = useCallback(
    () => computePlotSquare(canvasSize.width, canvasSize.height, 34),
    [canvasSize.width, canvasSize.height]
  );

  const eventToSim = useCallback(
    (clientX: number, clientY: number): [number, number] | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const cx = clientX - rect.left;
      const cy = clientY - rect.top;
      return canvasToSim(cx, cy, getPlot());
    },
    [getPlot]
  );

  const hitRadiusSim = useCallback(() => {
    const plot = getPlot();
    return (16 / Math.max(100, plot.size)) * WARP_DOMAIN_SPAN;
  }, [getPlot]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const { width, height } = canvasSize;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Background fill
    ctx.fillStyle = '#060a11';
    ctx.fillRect(0, 0, width, height);

    const plot = getPlot();

    // Plot interior
    ctx.fillStyle = '#090f1a';
    ctx.fillRect(plot.left, plot.top, plot.size, plot.size);

    // Minor half-unit grid lines
    ctx.beginPath();
    for (let u = WARP_DOMAIN_MIN + 0.5; u < WARP_DOMAIN_MAX; u += 1) {
      const [gx] = simToCanvas(u, 0, plot);
      const [, gy] = simToCanvas(0, u, plot);
      ctx.moveTo(gx, plot.top);
      ctx.lineTo(gx, plot.top + plot.size);
      ctx.moveTo(plot.left, gy);
      ctx.lineTo(plot.left + plot.size, gy);
    }
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.36)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Major integer grid lines (-4..+4)
    ctx.beginPath();
    for (let u = WARP_DOMAIN_MIN; u <= WARP_DOMAIN_MAX; u += 1) {
      const [gx] = simToCanvas(u, 0, plot);
      const [, gy] = simToCanvas(0, u, plot);
      ctx.moveTo(gx, plot.top);
      ctx.lineTo(gx, plot.top + plot.size);
      ctx.moveTo(plot.left, gy);
      ctx.lineTo(plot.left + plot.size, gy);
    }
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.52)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Phase 3: Deformed Verlet Fitted Grid Overlay
    if (viewLayer === 'fitted-grid') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(plot.left, plot.top, plot.size, plot.size);
      ctx.clip();

      if (fittedMesh && activeCandidate) {
        const res = fittedMesh.resolution;
        const verts = fittedMesh.vertices;
        const minorStroke =
          activeCandidate.fieldType === 'cusp'
            ? 'rgba(251, 191, 36, 0.24)'
            : activeCandidate.fieldType === 'repeller'
              ? 'rgba(251, 113, 133, 0.23)'
              : 'rgba(34, 211, 238, 0.24)';
        const majorStroke =
          activeCandidate.fieldType === 'cusp'
            ? 'rgba(251, 191, 36, 0.52)'
            : activeCandidate.fieldType === 'repeller'
              ? 'rgba(251, 113, 133, 0.48)'
              : 'rgba(34, 211, 238, 0.52)';

        // 1. Soft translucent violet event-horizon shadow cells for throat-captured grid regions
        ctx.fillStyle = 'rgba(168, 85, 247, 0.13)';
        for (let iy = 0; iy < res - 1; iy++) {
          for (let ix = 0; ix < res - 1; ix++) {
            const v00 = verts[iy * res + ix];
            const v10 = verts[iy * res + ix + 1];
            const v11 = verts[(iy + 1) * res + ix + 1];
            const v01 = verts[(iy + 1) * res + ix];
            const capturedCount =
              (v00.crossedThroat ? 1 : 0) +
              (v10.crossedThroat ? 1 : 0) +
              (v11.crossedThroat ? 1 : 0) +
              (v01.crossedThroat ? 1 : 0);
            if (capturedCount >= 2) {
              const [p0x, p0y] = simToCanvas(v00.startX, v00.startY, plot);
              const [p1x, p1y] = simToCanvas(v11.startX, v11.startY, plot);
              ctx.fillRect(
                Math.min(p0x, p1x),
                Math.min(p0y, p1y),
                Math.abs(p1x - p0x) + 0.5,
                Math.abs(p1y - p0y) + 0.5
              );
            }
          }
        }

        // 2. Dual-hierarchy Verlet-warped spacetime lattice (minor subdivisions + major coordinate lines)
        const maxJump = 1.65;
        const drawLatticePass = (majorOnly: boolean) => {
          ctx.beginPath();
          for (let iy = 0; iy < res; iy++) {
            const isMajorRow = iy % 5 === 0;
            if (isMajorRow !== majorOnly) continue;
            for (let ix = 0; ix < res - 1; ix++) {
              const a = verts[iy * res + ix];
              const b = verts[iy * res + ix + 1];
              if (a.crossedThroat || b.crossedThroat) continue;
              if (Math.hypot(b.finalX - a.finalX, b.finalY - a.finalY) > maxJump) continue;
              const [ax, ay] = simToCanvas(a.finalX, a.finalY, plot);
              const [bx, by] = simToCanvas(b.finalX, b.finalY, plot);
              ctx.moveTo(ax, ay);
              ctx.lineTo(bx, by);
            }
          }
          for (let ix = 0; ix < res; ix++) {
            const isMajorCol = ix % 5 === 0;
            if (isMajorCol !== majorOnly) continue;
            for (let iy = 0; iy < res - 1; iy++) {
              const a = verts[iy * res + ix];
              const b = verts[(iy + 1) * res + ix];
              if (a.crossedThroat || b.crossedThroat) continue;
              if (Math.hypot(b.finalX - a.finalX, b.finalY - a.finalY) > maxJump) continue;
              const [ax, ay] = simToCanvas(a.finalX, a.finalY, plot);
              const [bx, by] = simToCanvas(b.finalX, b.finalY, plot);
              ctx.moveTo(ax, ay);
              ctx.lineTo(bx, by);
            }
          }
          ctx.strokeStyle = majorOnly ? majorStroke : minorStroke;
          ctx.lineWidth = majorOnly ? 1.35 : 0.95;
          ctx.stroke();
        };

        drawLatticePass(false);
        drawLatticePass(true);

        // 3. Crisp violet dots at grid start points captured by the throat
        ctx.fillStyle = 'rgba(192, 132, 252, 0.42)';
        for (let i = 0; i < verts.length; i++) {
          const v = verts[i];
          if (!v.crossedThroat) continue;
          const [vx, vy] = simToCanvas(v.startX, v.startY, plot);
          ctx.beginPath();
          ctx.arc(vx, vy, 2.0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // Baseline reference grid prior to solving
        ctx.beginPath();
        const subSteps = 16;
        const step = WARP_DOMAIN_SPAN / subSteps;
        for (let i = 1; i < subSteps; i++) {
          const v = WARP_DOMAIN_MIN + i * step;
          const [gx] = simToCanvas(v, 0, plot);
          const [, gy] = simToCanvas(0, v, plot);
          ctx.moveTo(gx, plot.top);
          ctx.lineTo(gx, plot.top + plot.size);
          ctx.moveTo(plot.left, gy);
          ctx.lineTo(plot.left + plot.size, gy);
        }
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.14)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Origin axes
    const [ox, oy] = simToCanvas(0, 0, plot);
    ctx.beginPath();
    ctx.moveTo(ox, plot.top);
    ctx.lineTo(ox, plot.top + plot.size);
    ctx.moveTo(plot.left, oy);
    ctx.lineTo(plot.left + plot.size, oy);
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.72)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Active symmetry guide lines
    if (symmetry === 'mirrorXY') {
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(ox, plot.top);
      ctx.lineTo(ox, plot.top + plot.size);
      ctx.moveTo(plot.left, oy);
      ctx.lineTo(plot.left + plot.size, oy);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.42)';
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.restore();
    } else if (symmetry === 'radial4') {
      ctx.save();
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(plot.left, plot.top);
      ctx.lineTo(plot.left + plot.size, plot.top + plot.size);
      ctx.moveTo(plot.left + plot.size, plot.top);
      ctx.lineTo(plot.left, plot.top + plot.size);
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.34)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      for (const r of [1.25, 2.6]) {
        const pxR = (r / WARP_DOMAIN_SPAN) * plot.size;
        ctx.beginPath();
        ctx.arc(ox, oy, pxR, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(167, 139, 250, 0.22)';
        ctx.stroke();
      }
      ctx.restore();
    }

    // Plot border
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.85)';
    ctx.lineWidth = 1;
    ctx.strokeRect(plot.left, plot.top, plot.size, plot.size);

    // Axis tick labels (-4, -2, 0, +2, +4)
    ctx.font = '500 10px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = '#64748b';
    for (let u = WARP_DOMAIN_MIN; u <= WARP_DOMAIN_MAX; u += 2) {
      const [gx] = simToCanvas(u, 0, plot);
      const [, gy] = simToCanvas(0, u, plot);
      const label = u > 0 ? `+${u}` : String(u);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(label, gx, plot.top + plot.size + 7);

      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, plot.left - 8, gy);
    }

    // Stage 0 heuristic centroid reticle (hidden once a fitted candidate is displayed)
    if (summary.centroid && !activeCandidate) {
      const [cx, cy] = simToCanvas(summary.centroid[0], summary.centroid[1], plot);
      ctx.save();
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.42)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(cx, cy, 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(cx - 8, cy);
      ctx.lineTo(cx + 8, cy);
      ctx.moveTo(cx, cy - 8);
      ctx.lineTo(cx, cy + 8);
      ctx.stroke();
      ctx.restore();
    }

    // Phase 3 Active Candidate Diagnostics: Exact SDF Cross-Section Silhouette + Residual Error Vectors
    if (activeCandidate) {
      const { x, y, throatRadius, rotation, scaleX } = activeCandidate.params;
      const [fx, fy] = simToCanvas(x, y, plot);
      const fieldColor =
        activeCandidate.fieldType === 'cusp'
          ? '#fbbf24'
          : activeCandidate.fieldType === 'repeller'
            ? '#fb7185'
            : '#22d3ee';

      ctx.save();
      ctx.beginPath();
      ctx.rect(plot.left, plot.top, plot.size, plot.size);
      ctx.clip();

      // Exact marching-squares SDF zero-isosurface cross-section silhouette on the z = 0 control plane
      if (fittedMesh && fittedMesh.contourSegments.length > 0) {
        ctx.beginPath();
        for (let i = 0; i < fittedMesh.contourSegments.length; i++) {
          const [x1, y1, x2, y2] = fittedMesh.contourSegments[i];
          const [p1x, p1y] = simToCanvas(x1, y1, plot);
          const [p2x, p2y] = simToCanvas(x2, y2, plot);
          ctx.moveTo(p1x, p1y);
          ctx.lineTo(p2x, p2y);
        }
        ctx.strokeStyle = `${fieldColor}ee`;
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        const pxRadius = (throatRadius / WARP_DOMAIN_SPAN) * plot.size;
        const isOffPlane = Math.abs(activeCandidate.params.z) > 1e-3;
        ctx.beginPath();
        ctx.arc(fx, fy, Math.max(4, pxRadius), 0, Math.PI * 2);
        ctx.fillStyle = isOffPlane ? `${fieldColor}0a` : `${fieldColor}16`;
        ctx.fill();
        ctx.setLineDash(isOffPlane ? [2, 4] : [5, 4]);
        ctx.strokeStyle = isOffPlane ? `${fieldColor}66` : `${fieldColor}cc`;
        ctx.lineWidth = isOffPlane ? 1.2 : 1.6;
        ctx.stroke();
        ctx.setLineDash([]);
        if (isOffPlane) {
          ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
          ctx.fillStyle = `${fieldColor}bb`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(
            `off z=0 (z=${formatPinCoord(activeCandidate.params.z)})`,
            fx,
            fy - Math.max(8, pxRadius) - 3
          );
        }
      }

      // Fitted center crosshair + local X-axis orientation tick
      ctx.strokeStyle = fieldColor;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(fx - 6, fy);
      ctx.lineTo(fx + 6, fy);
      ctx.moveTo(fx, fy - 6);
      ctx.lineTo(fx, fy + 6);
      ctx.stroke();

      const orientPx = Math.max(
        14,
        ((throatRadius * scaleX) / WARP_DOMAIN_SPAN) * plot.size + 8
      );
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(
        fx + Math.cos(rotation) * orientPx,
        fy - Math.sin(rotation) * orientPx
      );
      ctx.strokeStyle = `${fieldColor}88`;
      ctx.lineWidth = 1.25;
      ctx.stroke();

      // Per-pin predicted Verlet landing markers + color-coded residual error vectors
      const pinMap = new Map<number, WarpPin>();
      for (const p of pins) pinMap.set(p.id, p);

      for (const outcome of activeCandidate.pinOutcomes) {
        const pin = pinMap.get(outcome.pinId);
        if (!pin) continue;

        const [ax, ay] = simToCanvas(outcome.actualXY[0], outcome.actualXY[1], plot);
        const [gx, gy] = simToCanvas(pin.targetXY[0], pin.targetXY[1], plot);
        const throatMismatch = pin.expectThroat !== outcome.crossedThroat;

        const errColor = throatMismatch
          ? '#fb7185'
          : outcome.errorDist < 0.15
            ? '#34d399'
            : outcome.errorDist < 0.45
              ? '#fbbf24'
              : '#fb7185';

        // Residual error vector from Verlet prediction (actualXY) to desired ghost (targetXY)
        if (!pin.expectThroat && !outcome.crossedThroat) {
          const rdx = gx - ax;
          const rdy = gy - ay;
          const rLen = Math.hypot(rdx, rdy);
          if (rLen > 3) {
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(gx, gy);
            ctx.strokeStyle = `${errColor}cc`;
            ctx.lineWidth = 1.5;
            ctx.stroke();

            if (rLen > 14) {
              drawArrowhead(ctx, gx, gy, Math.atan2(rdy, rdx), 6, errColor);
            }
          }
        } else if (throatMismatch) {
          // Highlight throat mismatch right on the pin's ghost
          ctx.beginPath();
          ctx.setLineDash([2.5, 2.5]);
          ctx.arc(gx, gy, 16, 0, Math.PI * 2);
          ctx.strokeStyle = '#fb7185';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Crisp diamond marker at predicted Verlet endpoint (or startXY if cleanly swallowed)
        const [mx, my] =
          pin.expectThroat && outcome.crossedThroat
            ? simToCanvas(pin.startXY[0], pin.startXY[1], plot)
            : [ax, ay];
        const r = 4.4;
        ctx.beginPath();
        ctx.moveTo(mx, my - r);
        ctx.lineTo(mx + r, my);
        ctx.lineTo(mx, my + r);
        ctx.lineTo(mx - r, my);
        ctx.closePath();
        ctx.fillStyle = outcome.crossedThroat && !throatMismatch ? '#c084fc' : errColor;
        ctx.fill();
        ctx.strokeStyle = '#050810';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Render committed pins
    for (const pin of pins) {
      const hoveredHandle =
        hoveredHit && hoveredHit.pinId === pin.id ? hoveredHit.handle : null;
      drawPinPair(ctx, pin, plot, {
        selected: selectedPinId === pin.id,
        hoveredHandle,
      });
    }

    // Render live in-flight created pin(s) while dragging on empty space
    for (const draftPin of draftCreatePins) {
      drawPinPair(ctx, draftPin, plot, {
        selected: true,
        hoveredHandle: 'target',
        isGhostPreview: true,
      });
    }

    ctx.restore();
  }, [
    activeCandidate,
    canvasSize,
    draftCreatePins,
    fittedMesh,
    getPlot,
    hoveredHit,
    pins,
    selectedPinId,
    summary.centroid,
    symmetry,
    viewLayer,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const sim = eventToSim(e.clientX, e.clientY);
    if (!sim) return;

    const canvas = canvasRef.current;
    if (canvas) {
      canvas.setPointerCapture(e.pointerId);
    }

    const hit = hitTestWarpPins(pins, sim[0], sim[1], hitRadiusSim());
    if (hit) {
      onSelectPin(hit.pinId);
      dragRef.current = {
        kind: 'move',
        pointerId: e.pointerId,
        startPinsSnapshot: [...pins],
        movePinId: hit.pinId,
        moveHandle: hit.handle,
        didMove: false,
      };
      return;
    }

    const nextId = getNextPinId(pins);
    const initialDraft = createSymmetricPins(sim, sim, nextId, symmetry);
    setDraftCreatePins(initialDraft);
    dragRef.current = {
      kind: 'create',
      pointerId: e.pointerId,
      startPinsSnapshot: [...pins],
      createStartXY: sim,
      createCurrentXY: sim,
      didMove: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const sim = eventToSim(e.clientX, e.clientY);
    setCursorSim(sim);
    if (!sim) return;

    const drag = dragRef.current;
    if (!drag) {
      const hit = hitTestWarpPins(pins, sim[0], sim[1], hitRadiusSim());
      setHoveredHit((prev) =>
        prev?.pinId === hit?.pinId && prev?.handle === hit?.handle ? prev : hit
      );
      return;
    }

    if (drag.kind === 'create' && drag.createStartXY) {
      drag.createCurrentXY = sim;
      drag.didMove = true;
      const nextId = getNextPinId(drag.startPinsSnapshot);
      const nextDraft = createSymmetricPins(
        drag.createStartXY,
        sim,
        nextId,
        symmetry
      );
      setDraftCreatePins(nextDraft);
      return;
    }

    if (drag.kind === 'move' && drag.movePinId !== undefined && drag.moveHandle) {
      drag.didMove = true;
      const updated = applySymmetryMove(
        drag.startPinsSnapshot,
        drag.movePinId,
        drag.moveHandle,
        sim,
        symmetry
      );
      onPreviewPins(updated);
    }
  };

  const finishPointerDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;

    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }

    if (drag.kind === 'create' && drag.createStartXY) {
      const endSim = drag.createCurrentXY ?? drag.createStartXY;
      const nextId = getNextPinId(drag.startPinsSnapshot);
      const added = createSymmetricPins(drag.createStartXY, endSim, nextId, symmetry);
      setDraftCreatePins([]);
      const nextPins = [...drag.startPinsSnapshot, ...added];
      onCommitPins(nextPins, drag.startPinsSnapshot);
      onSelectPin(added[0]?.id ?? null);
      return;
    }

    if (drag.kind === 'move' && drag.didMove && drag.movePinId !== undefined && drag.moveHandle) {
      const sim = eventToSim(e.clientX, e.clientY);
      const finalPins = sim
        ? applySymmetryMove(
            drag.startPinsSnapshot,
            drag.movePinId,
            drag.moveHandle,
            sim,
            symmetry
          )
        : [...pins];
      onCommitPins(finalPins, drag.startPinsSnapshot);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const sim = eventToSim(e.clientX, e.clientY);
    if (!sim) return;
    const hit = hitTestWarpPins(pins, sim[0], sim[1], hitRadiusSim());
    if (!hit) return;

    const nextPins = applySymmetryThroatToggle(pins, hit.pinId, symmetry);
    onCommitPins(nextPins, [...pins]);
    onSelectPin(hit.pinId);
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const sim = eventToSim(e.clientX, e.clientY);
    if (!sim) return;
    const hit = hitTestWarpPins(pins, sim[0], sim[1], hitRadiusSim());
    if (!hit) return;

    const nextPins = pins.filter((pin) => pin.id !== hit.pinId);
    onCommitPins(nextPins, [...pins]);
    if (selectedPinId === hit.pinId) {
      onSelectPin(null);
    }
    setHoveredHit(null);
  };

  const cursorClass = dragRef.current
    ? 'cursor-grabbing'
    : hoveredHit
      ? 'cursor-grab'
      : 'cursor-crosshair';

  return (
    <div
      ref={containerRef}
      className="relative flex min-h-0 flex-1 select-none overflow-hidden bg-[#060a11]"
    >
      <canvas
        ref={canvasRef}
        className={`block h-full w-full touch-none ${cursorClass}`}
        aria-label="Interactive warp point-map canvas on [-4, 4] x [-4, 4]"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointerDrag}
        onPointerCancel={finishPointerDrag}
        onPointerLeave={() => {
          setCursorSim(null);
          if (!dragRef.current) setHoveredHit(null);
        }}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
      />

      {/* Empty-state guidance overlay */}
      {pins.length === 0 && draftCreatePins.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div className="max-w-sm rounded border border-slate-800/90 bg-slate-950/85 px-4 py-3 text-center">
            <p className="text-xs font-medium text-slate-200">
              Sketch a Space Warp with Pins
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Click and drag anywhere on the grid to place a Start Pin and pull
              out its Destination Ghost, or use a quick-start seed pattern above.
            </p>
          </div>
        </div>
      )}

      {/* Corner live coordinate & handle readout */}
      <div className="pointer-events-none absolute bottom-2 left-3 flex items-center gap-2 font-mono text-[10px] tabular-nums text-slate-400">
        {cursorSim ? (
          <span>
            x {formatPinCoord(cursorSim[0])} · y {formatPinCoord(cursorSim[1])}
          </span>
        ) : (
          <span>Domain [-4, +4] × [-4, +4]</span>
        )}
        {hoveredHit && (
          <span className="text-cyan-300">
            · Pin #{hoveredHit.pinId} ({hoveredHit.handle === 'target' ? 'Ghost' : 'Start'})
          </span>
        )}
      </div>

      {/* Top-right diagnostic overlay legend */}
      {activeCandidate ? (
        <div className="pointer-events-none absolute top-2 right-3 flex items-center gap-2 font-mono text-[10px] text-slate-400">
          {viewLayer === 'fitted-grid' && (
            <span className="text-cyan-300/90">Fitted Verlet Grid</span>
          )}
          {viewLayer === 'fitted-grid' && <span>·</span>}
          <span className="text-emerald-300/90">◆ Predicted</span>
          <span>·</span>
          <span className="text-amber-300/90">→ Residual</span>
        </div>
      ) : (
        viewLayer === 'fitted-grid' && (
          <div className="pointer-events-none absolute top-2 right-3 font-mono text-[10px] text-cyan-300/80">
            Reference Grid · Fitted Verlet mesh renders after Solve
          </div>
        )
      )}
    </div>
  );
};
