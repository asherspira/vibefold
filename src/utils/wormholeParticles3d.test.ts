import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createPresetMultiverseGraph,
  type TwoUniverseSceneParams,
} from './wormholeMultiverse.ts';
import {
  createWormholeParticle3D,
  packWormholeParticlesToFloatBuffers,
  spawnExplorerParticle,
  spawnExplorerParticleVolley,
  stepWormholeParticles3D,
} from './wormholeParticles3d.ts';

function makeClassicBinaryGraph(gravityRatio = 0.5) {
  const params: TwoUniverseSceneParams = {
    position: [0, 0, 3],
    radius: 1.0,
    shape: 0,
    scale: [1, 1, 1],
    gravityRatio,
    universeA: {
      mode: 'grid',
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
      mode: 'grid',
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
  return createPresetMultiverseGraph('classic-binary', params);
}

test('spawnExplorerParticle places ball nearby viewer and aims directly at nearest wormhole center', () => {
  const graph = makeClassicBinaryGraph(0.5);
  // Mouth A is at (0, 0, 3). Place viewer at (0, 0, -2) looking along +Z (rotated 180 deg around Y).
  const camPos: [number, number, number] = [0, 0, -2];
  const camQuat: [number, number, number, number] = [0, 1, 0, 0];

  const ball = spawnExplorerParticle(graph, 0, camPos, camQuat, {
    speed: 4.0,
    radius: 0.16,
    aimMode: 'nearest-mouth',
  });

  // Spawn position should be near camera (between 0.5 and 2.0 units away)
  const distFromCam = Math.hypot(
    ball.position[0] - camPos[0],
    ball.position[1] - camPos[1],
    ball.position[2] - camPos[2]
  );
  assert.ok(distFromCam >= 0.45 && distFromCam <= 2.2, `expected nearby spawn, got ${distFromCam}`);

  // Velocity should point directly from ball.position toward Mouth A center (0, 0, 3)
  const target = graph.wormholes[0].mouthA.position;
  const toMouthX = target[0] - ball.position[0];
  const toMouthY = target[1] - ball.position[1];
  const toMouthZ = target[2] - ball.position[2];
  const toMouthLen = Math.hypot(toMouthX, toMouthY, toMouthZ);
  const vLen = Math.hypot(ball.velocity[0], ball.velocity[1], ball.velocity[2]);
  assert.ok(Math.abs(vLen - 4.0) < 1e-5, 'launch speed matches requested speed');

  const alignment =
    (ball.velocity[0] * toMouthX + ball.velocity[1] * toMouthY + ball.velocity[2] * toMouthZ) /
    (vLen * toMouthLen);
  assert.ok(alignment > 0.9999, `expected exact aim toward nearest wormhole, dot=${alignment}`);

  // Viewport-ray placement with nearest-mouth aim spawns off-axis near camera and still aims at wormhole center
  const clickBall = spawnExplorerParticle(graph, 0, camPos, camQuat, {
    speed: 5.0,
    radius: 0.16,
    aimMode: 'nearest-mouth',
    rayDirWorld: [0.6, 0.2, 0.77459667],
  });
  assert.ok(clickBall.position[0] > 0.3, 'clicked ray offsets spawn laterally near viewer');
  const cx = target[0] - clickBall.position[0];
  const cy = target[1] - clickBall.position[1];
  const cz = target[2] - clickBall.position[2];
  const cLen = Math.hypot(cx, cy, cz);
  const cvLen = Math.hypot(clickBall.velocity[0], clickBall.velocity[1], clickBall.velocity[2]);
  const clickAlign =
    (clickBall.velocity[0] * cx + clickBall.velocity[1] * cy + clickBall.velocity[2] * cz) /
    (cvLen * cLen);
  assert.ok(clickAlign > 0.9999, 'viewport-placed ball still casts directly at wormhole center');

  // Drop mode spawns with zero velocity
  const dropBall = spawnExplorerParticle(graph, 0, camPos, camQuat, {
    speed: 4.0,
    radius: 0.16,
    aimMode: 'drop',
  });
  assert.deepEqual(dropBall.velocity, [0, 0, 0]);
});

test('stepWormholeParticles3D rolls ball orientation and traverses wormhole throat into Universe B', () => {
  const graph = makeClassicBinaryGraph(0.4);
  const ball = createWormholeParticle3D([0, 0, 0.2], [0, 0, 4.5], 0, 0.16, 0);
  const particles = [ball];

  // Step for ~1.0s in 1/60s frames — ball travels from z=0.2 into Mouth A at z=3 (r=1, entry z=2)
  // and should emerge cleanly in Universe B (universeIdx === 1)!
  for (let frame = 0; frame < 60; frame++) {
    stepWormholeParticles3D(particles, graph, {
      dtSeconds: 1 / 60,
      speedScale: 1.0,
      damping: 0.0,
    });
  }

  assert.equal(particles.length, 1, 'ball remains active after crossing');
  assert.equal(ball.universeIdx, 1, 'ball traversed into Universe B');
  assert.ok(ball.crossings >= 1, 'crossing counter incremented');

  // Rolling quaternion should have rotated away from identity and remain unit length
  const qNorm = Math.hypot(
    ball.quaternion[0],
    ball.quaternion[1],
    ball.quaternion[2],
    ball.quaternion[3]
  );
  assert.ok(Math.abs(qNorm - 1.0) < 1e-4, 'rolling quaternion stays normalized');
  assert.ok(
    Math.abs(ball.quaternion[3]) < 0.999,
    'rolling ball physically rotated along its trajectory'
  );

  // Trail records samples in both universes
  const hasU0 = ball.trail.some((pt) => pt.universeIdx === 0);
  const hasU1 = ball.trail.some((pt) => pt.universeIdx === 1);
  assert.ok(hasU0 && hasU1, 'trail spans both starting and destination universes');
});

test('spawnExplorerParticleVolley and packWormholeParticlesToFloatBuffers pack multi-universe buckets tightly', () => {
  const graph = makeClassicBinaryGraph(0.5);
  const volley = spawnExplorerParticleVolley(
    graph,
    0,
    [0, 0, -2],
    [0, 1, 0, 0],
    { speed: 3.5, radius: 0.14, aimMode: 'nearest-mouth' },
    8
  );
  assert.equal(volley.length, 8);

  // Move two balls into Universe 1 to verify per-universe sorting & bounds
  volley[0].universeIdx = 1;
  volley[1].universeIdx = 1;

  const packed = packWormholeParticlesToFloatBuffers(volley);
  assert.equal(packed.count, 8);
  // Universe 0 has 6 balls starting at offset 0; Universe 1 has 2 balls starting at offset 6
  assert.equal(packed.universeRanges[0], 0);
  assert.equal(packed.universeRanges[1], 6);
  assert.equal(packed.universeRanges[2], 6);
  assert.equal(packed.universeRanges[3], 2);
  assert.ok(packed.universeBounds[3] > 0.2, 'universe 0 bounding radius is positive');
  assert.ok(packed.universeBounds[7] > 0.14, 'universe 1 bounding radius is positive');

  // Buffer reuse keeps exact typed arrays
  const reused = packWormholeParticlesToFloatBuffers(volley, {
    data: packed.data,
    universeRanges: packed.universeRanges,
    universeBounds: packed.universeBounds,
  });
  assert.equal(reused.data, packed.data);
  assert.equal(reused.universeRanges, packed.universeRanges);
  assert.equal(reused.universeBounds, packed.universeBounds);
});

test('stepWormholeParticles3D catches fast particles at 3x speed crossing a small 0.1-radius mouth without tunneling', () => {
  const graph = makeClassicBinaryGraph(0.0);
  // Shrink mouth radius to 0.1 at (0, 0, 3) with zero gravity so crossing relies purely on path intersection
  graph.wormholes[0].radius = 0.1;

  const particles = Array.from({ length: 20 }, (_, i) => {
    // Stagger starting z across a wide range so step endpoints land randomly around the tiny throat
    const startZ = 0.2 + i * 0.07;
    return createWormholeParticle3D([0, 0, startZ], [0, 0, 18], 0, 0.05, i);
  });

  for (let frame = 0; frame < 12; frame++) {
    stepWormholeParticles3D(particles, graph, {
      dtSeconds: 0.05,
      speedScale: 3.0,
      damping: 0.0,
    });
  }

  const crossed = particles.filter((p) => p.crossings >= 1 && p.universeIdx === 1).length;
  assert.equal(
    crossed,
    20,
    `expected all 20 fast particles to cross the 0.1-radius mouth at 3x speed, got ${crossed}/20`
  );
});

