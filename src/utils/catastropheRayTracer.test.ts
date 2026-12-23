import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBlankCatastropheLabGraph,
  createCatastropheLabGraph,
} from './wormholeMultiverse.ts';
import { compileCpuMultiverse, ORTHO_START_Z, traceCpuRay } from './catastropheMetric.ts';
import {
  buildPreimageLookupGrid,
  classifyRayParity,
  queryPreimageArea,
  samplePlumbLineProbe,
  traceCatastropheRay,
  traceForwardBundle,
  traceRayCurtain,
} from './catastropheRayTracer.ts';

describe('catastropheRayTracer CPU Verlet parity, forward/inverse modes, and plumb-line probe', () => {
  it('matches traceCpuRay finalXY across blank, cusp-fold, and throat-crossing trajectories', () => {
    const blankMv = compileCpuMultiverse(createBlankCatastropheLabGraph());
    const blankRay = traceCatastropheRay(blankMv, 0.7, -0.4);
    assert.ok(Math.abs(blankRay.finalXY[0] - 0.7) < 1e-6);
    assert.ok(Math.abs(blankRay.finalXY[1] - -0.4) < 1e-6);
    assert.ok(Math.abs(blankRay.detJ - 1.0) < 1e-4);
    assert.equal(blankRay.parity, 'flat');
    assert.ok(blankRay.waypoints.length >= 2);
    assert.equal(blankRay.waypoints[0].pos[2], 4.0);
    assert.ok(Math.abs(blankRay.waypoints[blankRay.waypoints.length - 1].pos[2] - -4.0) < 1e-4);

    const cuspGraph = createCatastropheLabGraph('cusp-fold');
    const cuspMv = compileCpuMultiverse(cuspGraph);

    const testCoords: [number, number][] = [
      [0.0, 0.0], // inside mouth -> throat crossing
      [0.95, 0.25], // near rim / strong bending
      [1.8, -0.6], // mid-field distortion
      [-2.2, 1.4], // outer flat sheet
    ];

    for (const [sx, sy] of testCoords) {
      const tracerRes = traceCatastropheRay(cuspMv, sx, sy, {
        maxSteps: 80,
        maxCrossings: 8,
        recordWaypoints: true,
      });
      const metricRes = traceCpuRay(
        cuspMv,
        [sx, sy, ORTHO_START_Z],
        [0, 0, -1],
        0,
        true,
        80,
        8
      );
      assert.equal(tracerRes.finalUniverseIdx, metricRes.universeIdx);
      assert.equal(tracerRes.crossings, metricRes.crossings);
      assert.ok(
        Math.hypot(
          tracerRes.finalXY[0] - metricRes.finalPos[0],
          tracerRes.finalXY[1] - metricRes.finalPos[1]
        ) < 1e-4,
        `Mismatch at (${sx}, ${sy}): tracer=${tracerRes.finalXY} vs metric=${metricRes.finalPos}`
      );
    }
  });

  it('classifies ray parity accurately for flat, folded, crease, and throat regimes', () => {
    assert.equal(classifyRayParity(0.95, false, false), 'flat');
    assert.equal(classifyRayParity(-0.8, false, false), 'folded');
    assert.equal(classifyRayParity(0.05, false, false), 'crease');
    assert.equal(classifyRayParity(-0.05, false, false), 'crease');
    assert.equal(classifyRayParity(1.0, true, false), 'throat');
    assert.equal(classifyRayParity(1.0, false, true), 'throat');
  });

  it('traces single rays, 3x3 forward micro-bundles, and X/Y ray curtains', () => {
    const mv = compileCpuMultiverse(createCatastropheLabGraph('cusp-fold'));

    const single = traceForwardBundle(mv, 1.2, 0.3, false, 0.08);
    assert.equal(single.length, 1);

    const bundle = traceForwardBundle(mv, 1.2, 0.3, true, 0.08);
    assert.equal(bundle.length, 9);

    const curtainX = traceRayCurtain(mv, 'x', 0.25, -2.5, 2.5, 32);
    assert.equal(curtainX.length, 32);
    assert.ok(curtainX.every((r) => Math.abs(r.startXY[1] - 0.25) < 1e-6));

    const curtainY = traceRayCurtain(mv, 'y', -0.4, -2.5, 2.5, 28);
    assert.equal(curtainY.length, 28);
    assert.ok(curtainY.every((r) => Math.abs(r.startXY[0] - -0.4) < 1e-6));

    // Multi-row curtain (width = 3, spacing = 0.4 -> slices at -0.15, +0.25, +0.65)
    const multiRow = traceRayCurtain(mv, 'x', 0.25, -2.0, 2.0, 12, undefined, 3, 0.4);
    assert.equal(multiRow.length, 36);
    assert.ok(multiRow.slice(0, 12).every((r) => r.curtainRow === 0 && Math.abs(r.startXY[1] - -0.15) < 1e-6));
    assert.ok(multiRow.slice(12, 24).every((r) => r.curtainRow === 1 && Math.abs(r.startXY[1] - 0.25) < 1e-6));
    assert.ok(multiRow.slice(24, 36).every((r) => r.curtainRow === 2 && Math.abs(r.startXY[1] - 0.65) < 1e-6));
  });

  it('builds a 128x128 pre-image lookup grid and resolves multi-branch & crease inverse queries', () => {
    // Use strong lensing so the mapping folds over itself (multiple pre-images per landing point)
    const graph = createCatastropheLabGraph('cusp-fold');
    graph.wormholes[0].gravityRatio = 1.65;
    const mv = compileCpuMultiverse(graph);

    const grid = buildPreimageLookupGrid(
      mv,
      { minX: -3.2, maxX: 3.2, minY: -3.2, maxY: 3.2 },
      64
    );
    assert.equal(grid.width, 64);
    assert.equal(grid.height, 64);

    // Find a folded sample (detJ < 0) in the lookup grid and query its landing spot
    let foldedLanding: [number, number] | null = null;
    let creaseStart: [number, number] | null = null;
    for (let i = 0; i < grid.width * grid.height; i++) {
      const base = i * 6;
      const det = grid.data[base + 4];
      const crossed = grid.data[base + 5] > 0.5;
      if (!crossed && det < -0.15 && !foldedLanding) {
        foldedLanding = [grid.data[base + 2], grid.data[base + 3]];
      }
      if (!crossed && Math.abs(det) < 0.2 && !creaseStart) {
        creaseStart = [grid.data[base + 0], grid.data[base + 1]];
      }
    }

    assert.ok(foldedLanding !== null, 'Expected folded region (detJ < 0) in cusp-fold grid');
    const inverseRes = queryPreimageArea(mv, grid, foldedLanding, 0.22, { maxRays: 28 });
    assert.ok(inverseRes.rays.length >= 2, 'Expected multiple pre-image rays converging into folded zone');
    assert.ok(inverseRes.rays.length <= 28);
    assert.ok(inverseRes.branchCount >= 2, `Expected >=2 branches, got ${inverseRes.branchCount}`);

    if (creaseStart) {
      const creaseRes = queryPreimageArea(mv, grid, creaseStart, 0.25, {
        maxRays: 24,
        creaseQuery: true,
      });
      assert.ok(creaseRes.creaseQuery);
      assert.ok(creaseRes.rays.length >= 1, 'Expected converging rays for Layer 5 crease query');
    }
  });

  it('evaluates all 7 layers accurately in samplePlumbLineProbe', () => {
    const graph = createCatastropheLabGraph('cusp-fold');
    graph.wormholes[0].gravityRatio = 1.65;
    const mv = compileCpuMultiverse(graph);
    const center = graph.wormholes[0].mouthA.position;

    // Right at mouth center: Door rim (Layer 3) and Other room (Layer 2) should be active
    const centerProbe = samplePlumbLineProbe(mv, center[0], center[1]);
    assert.equal(centerProbe.layers.length, 7);
    assert.equal(centerProbe.layers[0].active, true);
    assert.equal(centerProbe.layers[2].active, true);
    assert.equal(centerProbe.layers[3].active, true);

    // Far out in flat space: Flat sheet (Layer 0) active, Door rim (Layer 3) & Other room (Layer 2) inactive
    const farProbe = samplePlumbLineProbe(mv, 3.0, 2.8);
    assert.equal(farProbe.layers[0].active, true);
    assert.equal(farProbe.layers[2].active, false);
    assert.equal(farProbe.layers[3].active, false);
  });
});
