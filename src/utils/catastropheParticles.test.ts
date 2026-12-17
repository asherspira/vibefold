import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createCatastropheLabGraph,
  type MultiverseGraph,
} from './wormholeMultiverse.ts';
import {
  createParticle,
  evalCatastropheField2D,
  getRegimeParticleColors,
  sampleCatastropheProbe,
  spawnWavefrontBurst,
  stepCatastropheParticles,
} from './catastropheParticles.ts';

function makeSingleGeneratorGraph(fieldType: 0 | 1 | 2): MultiverseGraph {
  const base = createCatastropheLabGraph('cusp-fold');
  return {
    universes: base.universes,
    wormholes: [
      {
        id: 'gen-test',
        name: 'Test Generator',
        shape: 0,
        fieldType,
        radius: 0.9,
        scale: [1, 1, 1],
        gravityRatio: 1.0,
        mouthA: { universeId: 'R0', position: [0, 0, 0], quaternion: [0, 0, 0, 1] },
        mouthB: { universeId: 'R1', position: [0, 0, 0], quaternion: [0, 0, 0, 1] },
      },
    ],
  };
}

test('evalCatastropheField2D mirrors Attractor pull, Repeller push, and asymmetric Cusp shear', () => {
  const attractor = makeSingleGeneratorGraph(0);
  const fAttr = evalCatastropheField2D(attractor, 0, 2.0, 0.0);
  assert.ok(fAttr.ax < -0.5, `expected inward -X pull from attractor, got ax=${fAttr.ax}`);
  assert.ok(Math.abs(fAttr.ay) < 1e-4);

  const repeller = makeSingleGeneratorGraph(2);
  const fRepel = evalCatastropheField2D(repeller, 0, 2.0, 0.0);
  assert.ok(fRepel.ax > 0.5, `expected outward +X push from repeller, got ax=${fRepel.ax}`);
  assert.ok(Math.abs(fRepel.ay) < 1e-4);

  const cusp = makeSingleGeneratorGraph(1);
  const fTop = evalCatastropheField2D(cusp, 0, 0.0, 0.8);
  const fBot = evalCatastropheField2D(cusp, 0, 0.0, -0.8);
  assert.ok(
    fTop.ax > 0.5 && fBot.ax < -0.5,
    `expected opposite-sign shear across y for cusp fold, got top=${fTop.ax}, bot=${fBot.ax}`
  );
});

test('stepCatastropheParticles transitions particle regime and trail color when crossing an SDF throat', () => {
  const attractor = makeSingleGeneratorGraph(0);
  // Start just outside the r=0.9 attractor with inward velocity so it crosses into R1
  const particle = createParticle(1.35, 0, -2.5, 0, 0);
  const particles = [particle];

  for (let i = 0; i < 45; i++) {
    stepCatastropheParticles(particles, attractor, {
      dtSeconds: 1 / 60,
      speedScale: 1.0,
      damping: 0.6,
    });
  }

  assert.equal(particles.length, 1);
  assert.equal(particle.universeIdx, 1, 'particle should transition from R0 (0) to R1 (1)');
  assert.ok(particle.crossings >= 1, 'particle should record at least one throat crossing');
  assert.ok(particle.trail.length >= 4, 'particle should accumulate trail samples');
  assert.equal(particle.trail[0].universeIdx, 0, 'trail start should remain colored for R0');
  assert.equal(
    particle.trail[particle.trail.length - 1].universeIdx,
    1,
    'trail head should switch color to R1 after threshold crossing'
  );

  const c0 = getRegimeParticleColors(0);
  const c1 = getRegimeParticleColors(1);
  const c2 = getRegimeParticleColors(2);
  assert.notDeepEqual(c0.trailRgb, c1.trailRgb);
  assert.notDeepEqual(c1.trailRgb, c2.trailRgb);
});

test('sampleCatastropheProbe lists one shove per sheet and the door at a spherical sink', () => {
  const attractor = makeSingleGeneratorGraph(0);
  const outside = sampleCatastropheProbe(attractor, 2, 0);
  const baseline = outside.sheets[0];
  const partner = outside.sheets.find((s) => s.universeId === 'R1');

  assert.ok(baseline, 'baseline sheet is always listed');
  assert.equal(baseline.universeName, 'Baseline Sheet');
  assert.ok(baseline.ax < -0.5, `expected an inward shove, got ax=${baseline.ax}`);
  assert.equal(baseline.insideShape, false);
  assert.equal(baseline.onDoorRim, false);
  assert.equal(baseline.nearestField, 0);
  assert.equal(baseline.destUniverseId, 'R1');
  assert.ok(partner, 'the partner room is its own sheet');
  assert.ok(partner.ax < -0.5);
  assert.equal(partner.destUniverseId, 'R0');
  assert.equal(
    outside.sheets.some((s) => s.universeId === 'R2'),
    false,
    'empty rooms are omitted'
  );

  const inside = sampleCatastropheProbe(attractor, 0, 0);
  assert.equal(inside.sheets[0].insideShape, true);
  assert.ok(Math.abs(inside.sheets[0].ax) < 0.05);
  assert.ok(Math.abs(inside.sheets[0].ay) < 0.05);
  assert.equal(inside.sheets[0].nearestName, 'Test Generator');
});

test('spawnWavefrontBurst creates 24 evenly spaced particles alternating line and ring patterns', () => {
  const line = spawnWavefrontBurst(4.0, [0, 0], 16 / 9, 0, 24);
  assert.equal(line.length, 24);
  const y0 = line[0].y;
  for (const p of line) {
    assert.ok(Math.abs(p.y - y0) < 1e-6, 'line wavefront should share uniform y');
    assert.equal(p.universeIdx, 0);
  }

  const ring = spawnWavefrontBurst(4.0, [1, -0.5], 16 / 9, 1, 24);
  assert.equal(ring.length, 24);
  const expectedR = 4.0 * 0.56;
  for (const p of ring) {
    const r = Math.hypot(p.x - 1, p.y + 0.5);
    assert.ok(Math.abs(r - expectedR) < 1e-5, `ring wavefront particle should lie on radius ${expectedR}`);
  }
});

test('stepCatastropheParticles catches fast particles at 3x speed crossing a small 0.1-radius mouth without tunneling', () => {
  const graph = makeSingleGeneratorGraph(0);
  graph.wormholes[0].radius = 0.1;
  graph.wormholes[0].gravityRatio = 0.0;

  const particles = Array.from({ length: 20 }, (_, i) => {
    const startX = 1.5 + i * 0.09;
    return createParticle(startX, 0, -16, 0, 0);
  });

  for (let frame = 0; frame < 10; frame++) {
    stepCatastropheParticles(particles, graph, {
      dtSeconds: 0.05,
      speedScale: 3.0,
      damping: 0.0,
    });
  }

  const crossed = particles.filter((p) => p.crossings >= 1 && p.universeIdx === 1).length;
  assert.equal(
    crossed,
    20,
    `expected all 20 fast 2D particles to cross the 0.1-radius mouth at 3x speed, got ${crossed}/20`
  );
});

