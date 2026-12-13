import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLinkedScale,
  clampAndStep,
  nudgeWrappedAngle,
  resolveSkyUniverseId,
  resolveThroatWormholeId,
} from './explorerSelection.ts';
import { createPresetMultiverseGraph } from './wormholeMultiverse.ts';

describe('clampAndStep', () => {
  it('clamps below min and above max', () => {
    assert.equal(clampAndStep(-5, 0.1, 5, 0.01), 0.1);
    assert.equal(clampAndStep(99, 0.1, 5, 0.01), 5);
  });

  it('snaps onto the step grid without floating-point drift', () => {
    assert.equal(clampAndStep(1.234, 0.1, 5, 0.05), 1.25);
    assert.equal(clampAndStep(0.30000000004, 0, 2, 0.01), 0.3);
    assert.equal(clampAndStep(19, 4, 72, 2), 20);
  });

  it('falls back to min on non-finite input', () => {
    assert.equal(clampAndStep(Number.NaN, -10, 10, 0.05), -10);
  });
});

describe('nudgeWrappedAngle', () => {
  it('wraps around -180..180 cleanly', () => {
    assert.equal(nudgeWrappedAngle(178, 5, -180, 180, 1), -177);
    assert.equal(nudgeWrappedAngle(-178, -5, -180, 180, 1), 177);
  });
});

describe('applyLinkedScale', () => {
  it('unlocked edit changes only the targeted axis', () => {
    const next = applyLinkedScale([2, 1, 1], 0, 2.5, false, 0.25, 3, 0.05);
    assert.deepEqual(next, [2.5, 1, 1]);
  });

  it('locked edit multiplies all axes by the same factor (2,1,1 -> 4,2,2)', () => {
    const next = applyLinkedScale([2, 1, 1], 0, 4, true, 0.25, 10, 0.05);
    assert.deepEqual(next, [4, 2, 2]);
  });

  it('keeps zero components at zero when locked without dividing by zero', () => {
    const zeroOther = applyLinkedScale([2, 0, 1], 0, 4, true, 0.25, 10, 0.05);
    assert.deepEqual(zeroOther, [4, 0, 2]);

    const zeroEdited = applyLinkedScale([0, 1, 2], 0, 1, true, 0.25, 10, 0.05);
    assert.deepEqual(zeroEdited, [0, 1, 2]);
  });
});

describe('selection read rules for Throat and Sky panels', () => {
  const defaults = {
    position: [0, 0, 3] as [number, number, number],
    radius: 1,
    shape: 0 as const,
    scale: [1, 1, 1] as [number, number, number],
    gravityRatio: 0.5,
    universeA: {
      mode: 'grid' as const,
      grid: {
        verticalColor: '#ff0000',
        horizontalColor: '#0000ff',
        cols: 18,
        rows: 9,
        rotationY: 0,
        rotationX: 0,
      },
      isHdr: false,
      exposureEv: 0,
      textureLayer: -1,
    },
    universeB: {
      mode: 'grid' as const,
      grid: {
        verticalColor: '#00ffff',
        horizontalColor: '#ff00ff',
        cols: 18,
        rows: 9,
        rotationY: 0,
        rotationX: 0,
      },
      isHdr: false,
      exposureEv: 0,
      textureLayer: -1,
    },
  };
  const trinity = createPresetMultiverseGraph('trinity-loop', defaults);
  const classic = createPresetMultiverseGraph('classic-binary', defaults);

  it('Throat reads wormhole or mouth directly', () => {
    const wh = trinity.wormholes[1];
    assert.equal(
      resolveThroatWormholeId({ type: 'wormhole', id: wh.id, end: 'A' }, trinity),
      wh.id
    );
    assert.equal(
      resolveThroatWormholeId({ type: 'mouth', id: wh.id, end: 'B' }, trinity),
      wh.id
    );
  });

  it('Throat reads first connected wormhole for a universe, or single wormhole for null', () => {
    const uC = trinity.universes[2];
    const expected = trinity.wormholes.find(
      (w) => w.mouthA.universeId === uC.id || w.mouthB.universeId === uC.id
    );
    assert.equal(
      resolveThroatWormholeId({ type: 'universe', id: uC.id }, trinity),
      expected?.id ?? null
    );
    // Null on multi-wormhole graph returns null until picker is used
    assert.equal(resolveThroatWormholeId(null, trinity), null);
    // Null on single-wormhole graph returns the only wormhole
    assert.equal(resolveThroatWormholeId(null, classic), classic.wormholes[0].id);
  });

  it('Throat returns null when there are zero wormholes', () => {
    const emptyGraph = { universes: classic.universes, wormholes: [] };
    assert.equal(resolveThroatWormholeId(null, emptyGraph), null);
    assert.equal(
      resolveThroatWormholeId({ type: 'universe', id: classic.universes[0].id }, emptyGraph),
      null
    );
  });

  it('Sky reads universe, mouth universe, wormhole mouth A universe, or observer fallback', () => {
    const wh = trinity.wormholes[1];
    assert.equal(
      resolveSkyUniverseId({ type: 'universe', id: trinity.universes[2].id }, trinity, 0),
      trinity.universes[2].id
    );
    assert.equal(
      resolveSkyUniverseId({ type: 'mouth', id: wh.id, end: 'B' }, trinity, 0),
      wh.mouthB.universeId
    );
    assert.equal(
      resolveSkyUniverseId({ type: 'wormhole', id: wh.id, end: 'B' }, trinity, 0),
      wh.mouthA.universeId
    );
    assert.equal(resolveSkyUniverseId(null, trinity, 2), trinity.universes[2].id);
  });
});
