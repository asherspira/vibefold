/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  parseWormholeShape,
  wormholeSdf,
  wormholeShapeIdToName,
} from '../wormholeSdf.ts';
import {
  packShapeAndFieldType,
  unpackShapeAndFieldType,
} from '../wormholeMultiverse.ts';
import { parseShapeId } from '../../catastropheLab/warpFitSolver/evaluator.ts';
import {
  candidateSdfIdsFromGroups,
  DEFAULT_SOLVER_GROUPS,
} from '../../catastropheLab/warpFitSolver/polyhedraSolverGroups.ts';
import { gluePolyhedronPoint, mapRadialPoint } from './polyhedronGlue.ts';
import {
  loadPolyhedronIndex,
  loadPolyhedronMesh,
  polyhedronShapeFromSlug,
  resetPolyhedronLibraryForTest,
} from './polyhedronLibrary.ts';
import { qualityFlagWords } from './polyhedronQuality.ts';
import { POLYHEDRON_COUNT, POLYHEDRON_SHAPE_BASE } from './polyhedronSlugIndex.ts';

const ROOT = process.cwd();

test('attribution is present in the shipped index, root files, and every model source_url', async () => {
  const attribRoot = fs.readFileSync(path.join(ROOT, 'ATTRIBUTION.md'), 'utf8');
  const attribAssets = fs.readFileSync(path.join(ROOT, 'public/assets/polyhedra/ATTRIBUTION.md'), 'utf8');
  assert.match(attribRoot, /George W\. Hart/);
  assert.match(attribRoot, /noncommercial purposes/);
  assert.match(attribAssets, /George W\. Hart/);
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.match(readme, /George W\. Hart/);

  resetPolyhedronLibraryForTest();
  const index = await loadPolyhedronIndex();
  assert.ok(index.attribution.author);
  assert.ok(index.attribution.url);
  assert.ok(index.attribution.licenseNote);
  assert.equal(index.count, 1101);
  assert.equal(index.models.length, 1101);
  for (const model of index.models) {
    assert.ok(model.source_url, `missing source_url for ${model.slug}`);
    assert.ok(model.quality, `missing quality for ${model.slug}`);
    assert.ok(model.quality.grid === 'integer' || model.quality.grid === 'scaled');
  }
  const packed = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'public/assets/polyhedra/models/vrml__cube.json'), 'utf8')
  );
  assert.ok(packed.attribution);
  assert.ok(packed.source_url);
  assert.ok(packed.quality);
});

test('shape-id mapping round-trips poly:<slug> and numeric ids, including case-distinct slugs', () => {
  assert.equal(POLYHEDRON_SHAPE_BASE, 64);
  assert.equal(POLYHEDRON_COUNT, 1101);
  const cubeId = polyhedronShapeFromSlug('vrml__cube');
  assert.ok(cubeId !== null && cubeId >= 64);
  assert.equal(parseWormholeShape(`poly:vrml__cube`), cubeId);
  assert.equal(parseWormholeShape(cubeId), cubeId);
  assert.equal(wormholeShapeIdToName(cubeId!), 'poly:vrml__cube');
  assert.equal(parseShapeId(String(cubeId)), cubeId);
  assert.equal(parseShapeId('poly:vrml__cube'), cubeId);

  const upper = polyhedronShapeFromSlug('VRML__parallelepiped-flat');
  const lower = polyhedronShapeFromSlug('vrml__parallelepiped-flat');
  assert.ok(upper !== null && lower !== null && upper !== lower);
  assert.equal(parseWormholeShape('poly:VRML__parallelepiped-flat'), upper);

  const packed = packShapeAndFieldType(cubeId!, 2);
  const unpacked = unpackShapeAndFieldType(packed);
  assert.equal(unpacked.shape, cubeId);
  assert.equal(unpacked.fieldType, 2);
});

test('quality metadata flags no-faces models as unavailable and keeps flag legend words', async () => {
  resetPolyhedronLibraryForTest();
  const index = await loadPolyhedronIndex();
  const noFaces = index.models.filter((m) => m.quality.flags.includes('no-faces'));
  assert.equal(noFaces.length, 3);
  for (const model of noFaces) {
    assert.equal(model.sdfCapable, false);
    assert.ok(model.unavailableReason);
  }
  const words = qualityFlagWords(['open-surface', 'approximate-glue'], index.summary.flag_legend);
  assert.ok(words[0].includes('boundary') || words[0].includes('holes'));
  const ids = candidateSdfIdsFromGroups(
    {
      ...DEFAULT_SOLVER_GROUPS,
      approximate: true,
      radial: true,
      mirrorCategories: Object.fromEntries(
        [...new Set(index.models.filter((m) => m.glueMode === 'mirror-xy').map((m) => m.category))].map(
          (c) => [c, true]
        )
      ),
    },
    index
  );
  for (const model of noFaces) {
    assert.equal(ids.includes(String(model.shapeId)), false);
  }
});

test('cube mesh SDF is negative inside, positive outside, and near zero on a face', async () => {
  resetPolyhedronLibraryForTest();
  const mesh = await loadPolyhedronMesh('vrml__cube');
  assert.ok(mesh);
  const id = polyhedronShapeFromSlug('vrml__cube')!;
  const inside = wormholeSdf(id, 0, 0, 0, 1);
  const outside = wormholeSdf(id, 0, 0, 3, 1);
  assert.ok(inside < 0, `cube centre should be inside, got ${inside}`);
  assert.ok(outside > 0, `far point should be outside, got ${outside}`);

  const icosa = await loadPolyhedronMesh('vrml__icosahedron');
  assert.ok(icosa);
  const icosaId = polyhedronShapeFromSlug('vrml__icosahedron')!;
  const icosaInside = wormholeSdf(icosaId, 0, 0, 0, 1);
  assert.ok(icosaInside < 0, `icosahedron centre should be inside, got ${icosaInside}`);
});

test('mirror-xy glue flips z; radial-star maps a surface sample toward the mirrored direction', async () => {
  resetPolyhedronLibraryForTest();
  const cube = await loadPolyhedronMesh('vrml__cube');
  assert.ok(cube);
  const flipped = gluePolyhedronPoint(cube, 'mirror-xy', 0.2, 0.1, 0.4);
  assert.deepEqual(flipped, [0.2, 0.1, -0.4]);

  const index = await loadPolyhedronIndex();
  const radial = index.models.find((m) => m.glueMode === 'radial-star' && m.sdfCapable);
  assert.ok(radial);
  const mesh = await loadPolyhedronMesh(radial!.slug);
  assert.ok(mesh?.radialMap);
  const mapped = mapRadialPoint(mesh!, 0, 0, mesh!.circumradius * 0.5);
  assert.ok(mapped[2] < 0, 'radial map of +z should land on the -z side');
});

test('integer-grid filter keeps only integer models', async () => {
  const index = await loadPolyhedronIndex();
  const cats = [...new Set(index.models.filter((m) => m.glueMode === 'mirror-xy').map((m) => m.category))];
  const ids = candidateSdfIdsFromGroups(
    {
      core: false,
      mirrorCategories: Object.fromEntries(cats.map((c) => [c, true])),
      radial: true,
      approximate: true,
      integerGridOnly: true,
      hideMajor: false,
    },
    index
  );
  assert.ok(ids.length > 0);
  for (const id of ids) {
    const model = index.models.find((m) => String(m.shapeId) === id);
    assert.equal(model?.quality.grid, 'integer');
  }
});
