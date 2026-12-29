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
import {
  buildWormholeFragmentShader,
  shaderShapeCacheKey,
} from '../../components/wormholeShader.ts';
import {
  packActivePolyhedra,
  POLY_SDF_CONVEX,
  POLY_SDF_CONVEX_UNION,
} from './polyhedronGpu.ts';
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

test('shader specialization uses zero-stack convex/union fast path and single-pass BVH for non-convex meshes', async () => {
  const sphereGlsl = buildWormholeFragmentShader([0], false);
  assert.ok(!sphereGlsl.includes('sdPolyhedron'), 'non-polyhedron shader omits sdPolyhedron');
  assert.ok(!sphereGlsl.includes('gluePolyDir'), 'non-polyhedron shader omits gluePolyDir');
  assert.ok(!sphereGlsl.includes('/*POLY_GLUE_BRANCH*/'));
  assert.ok(!sphereGlsl.includes('/*EVAL_MOUTH_NEAR*/'));

  resetPolyhedronLibraryForTest();
  const cube = await loadPolyhedronMesh('vrml__cube');
  const j58 = await loadPolyhedronMesh('vrml__augmented_dodecahedron_(J58)');
  const fiveCubes = await loadPolyhedronMesh('vrml__compound_of_5_cubes');
  const fiveCubesSym = await loadPolyhedronMesh('vrml__cubes_A5_A4');
  const greatIcosa = await loadPolyhedronMesh('vrml__stellated_icosahedron_(7)_(5_color)');
  assert.ok(cube && j58 && fiveCubes && fiveCubesSym && greatIcosa);
  const cubeId = polyhedronShapeFromSlug('vrml__cube')!;
  const j58Id = polyhedronShapeFromSlug('vrml__augmented_dodecahedron_(J58)')!;
  const fiveCubesId = polyhedronShapeFromSlug('vrml__compound_of_5_cubes')!;
  const fiveCubesSymId = polyhedronShapeFromSlug('vrml__cubes_A5_A4')!;
  const greatIcosaId = polyhedronShapeFromSlug('vrml__stellated_icosahedron_(7)_(5_color)')!;

  assert.equal(shaderShapeCacheKey([cubeId], false), 'flat:polyC');
  assert.equal(
    shaderShapeCacheKey([cubeId], false),
    shaderShapeCacheKey([j58Id], false),
    'convex polyhedra reuse the zero-stack convex shader cache key'
  );
  assert.equal(
    shaderShapeCacheKey([fiveCubesId], false),
    'flat:polyC',
    'compound of 5 cubes uses the zero-stack convex-union shader cache key'
  );
  assert.equal(
    shaderShapeCacheKey([fiveCubesSymId], false),
    'flat:polyC',
    'symmetric compound of 5 cubes uses the zero-stack convex-union shader cache key'
  );
  assert.equal(shaderShapeCacheKey([greatIcosaId], false), 'flat:polyM');

  const convexGlsl = buildWormholeFragmentShader([fiveCubesId], false);
  assert.ok(convexGlsl.includes('polyConvexUnionDistAndNormal'), 'convex shader supports convex unions');
  assert.ok(convexGlsl.includes('evalPolyAnalytical'), 'convex shader uses single-pass analytical evaluation');
  assert.ok(convexGlsl.includes('gluePolyPoint('), 'polyhedron shader invokes gluePolyPoint');
  assert.ok(convexGlsl.includes('gluePolyDir('), 'polyhedron shader invokes gluePolyDir');
  assert.ok(!convexGlsl.includes('polyUnsignedDistAndNormalBvh'), 'convex shader omits BVH traversal');
  assert.ok(!convexGlsl.includes('int stack['), 'convex shader has zero local stack arrays');
  assert.ok(!convexGlsl.includes('/*POLY_GLUE_BRANCH*/'), 'no unreplaced glue placeholder');

  const bvhGlsl = buildWormholeFragmentShader([greatIcosaId], false);
  assert.ok(bvhGlsl.includes('polyUnsignedDistAndNormalBvh'), 'non-convex shader uses single-pass BVH distance + normal');
  assert.ok(bvhGlsl.includes('polyWindingBvh'), 'non-convex shader uses BVH winding');
  assert.ok(bvhGlsl.includes('evalPolyAnalytical'), 'non-convex shader evaluates distance + normal in one pass');
  assert.ok(!bvhGlsl.includes('sdfPolyNormalFast'), '4-tap finite-difference BVH normal helper removed');
  assert.ok(!bvhGlsl.includes('int stack[32]'), 'BVH stack shrunk from 32 to 16');
  assert.ok(bvhGlsl.includes('gluePolyPoint('), 'non-convex shader invokes gluePolyPoint');

  const packedConvex = packActivePolyhedra([j58Id]);
  assert.equal(packedConvex.activeCount, 1);
  assert.equal(packedConvex.data[3], POLY_SDF_CONVEX, 'J58 packs with convex half-space code');
  assert.equal(packedConvex.data[2], j58!.convexPlaneCount, 'J58 packs exact convex plane count');
  assert.equal(packedConvex.data[2 * 4 + 2], 0, 'single convex solid skips component/BVH table');

  const packedFiveCubes = packActivePolyhedra([fiveCubesId]);
  assert.equal(packedFiveCubes.activeCount, 1);
  assert.equal(packedFiveCubes.data[3], POLY_SDF_CONVEX_UNION, 'compound of 5 cubes packs as convex union');
  assert.equal(packedFiveCubes.data[2], 30, 'compound of 5 cubes packs 5 x 6 = 30 half-space planes');
  assert.equal(packedFiveCubes.data[2 * 4 + 2], 5, 'compound of 5 cubes packs 5 convex components');

  const packedBvh = packActivePolyhedra([greatIcosaId]);
  assert.equal(packedBvh.activeCount, 1);
  const bvhOffset = packedBvh.data[2 * 4 + 1];
  const bvhNodeCount = packedBvh.data[2 * 4 + 2];
  assert.ok(bvhOffset > 0, 'non-convex BVH offset packed into header');
  assert.equal(bvhNodeCount, greatIcosa!.bvhNodes.length, 'BVH node count matches mesh BVH');
});

test('previously misaligned integer-grid Johnson solids align their mirror plane to z = 0', async () => {
  resetPolyhedronLibraryForTest();
  const index = await loadPolyhedronIndex();
  const targets = index.models.filter((m) => /\(J(1|3|12|27|65)\)$/.test(m.slug));
  assert.equal(targets.length, 5);
  for (const model of targets) {
    const mesh = await loadPolyhedronMesh(model.slug);
    assert.ok(mesh, `failed to load ${model.slug}`);
    assert.ok(mesh!.convexPlanes && mesh!.convexPlaneCount > 0, `${model.slug} should use convex planes`);
    const samples: Array<[number, number, number]> = [
      [0.35, 0.25, 0.45],
      [-0.4, 0.55, 0.3],
      [0.2, -0.5, 0.6],
    ];
    for (const [x, y, z] of samples) {
      const dPos = wormholeSdf(model.shapeId, x, y, z, 1);
      const dNeg = wormholeSdf(model.shapeId, x, y, -z, 1);
      assert.ok(
        Math.abs(dPos - dNeg) < 1e-3,
        `${model.slug} not z=0 symmetric at (${x},${y},${z}): ${dPos} vs ${dNeg}`
      );
    }
  }
});

test('shape catalog index combines built-in SDFs and Hart polyhedra and filters by metadata', async () => {
  const {
    buildShapeCatalogEntries,
    DEFAULT_SHAPE_CATALOG_FILTERS,
    extractCategoryOptions,
    filterShapeCatalog,
    isDefaultShapeFilters,
  } = await import('./shapeCatalogIndex.ts');

  resetPolyhedronLibraryForTest();
  const index = await loadPolyhedronIndex();
  const entries = buildShapeCatalogEntries(index);

  assert.equal(entries.length, 34 + index.models.length);
  assert.equal(isDefaultShapeFilters(DEFAULT_SHAPE_CATALOG_FILTERS), true);

  // Default filter keeps SDF-capable shapes and hides unavailable no-faces entries
  const defaultVisible = filterShapeCatalog(entries, DEFAULT_SHAPE_CATALOG_FILTERS);
  assert.ok(defaultVisible.every((e) => e.sdfCapable));
  assert.ok(defaultVisible.length < entries.length);

  // Source filter
  const onlySdfs = filterShapeCatalog(entries, { ...DEFAULT_SHAPE_CATALOG_FILTERS, source: 'sdf' });
  assert.equal(onlySdfs.length, 34);
  assert.ok(onlySdfs.every((e) => e.source === 'sdf' && e.grid === 'analytic'));

  // Category extraction respects source filter
  const sdfCats = extractCategoryOptions(entries, 'sdf');
  assert.ok(sdfCats.length >= 4 && sdfCats.every((c) => c.source === 'sdf'));
  const allCats = extractCategoryOptions(entries, 'all');
  assert.ok(allCats.some((c) => c.value === 'Johnson Solids' && c.count === 92));

  // Metadata dropdown filters: category + grid + glueMode + quality
  const johnsonInt = filterShapeCatalog(entries, {
    ...DEFAULT_SHAPE_CATALOG_FILTERS,
    source: 'polyhedron',
    category: 'Johnson Solids',
    grid: 'integer',
    glueMode: 'mirror-xy',
    quality: 'closed',
  });
  assert.ok(johnsonInt.length > 0);
  assert.ok(
    johnsonInt.every(
      (e) =>
        e.category === 'Johnson Solids' &&
        e.grid === 'integer' &&
        e.glueMode === 'mirror-xy' &&
        e.closed
    )
  );

  // Multi-component & multi-term search + sort by faces descending
  const cubeCompounds = filterShapeCatalog(entries, {
    ...DEFAULT_SHAPE_CATALOG_FILTERS,
    quality: 'multi-component',
    query: 'five cubes',
    sort: 'faces-desc',
  });
  assert.ok(cubeCompounds.length > 0);
  assert.ok(cubeCompounds.every((e) => e.components > 1));
  for (let i = 1; i < cubeCompounds.length; i++) {
    assert.ok((cubeCompounds[i - 1].faces ?? -1) >= (cubeCompounds[i].faces ?? -1));
  }
});

test('coplanar internal edges are stripped from faceEdges while true creases and rims are kept', async () => {
  resetPolyhedronLibraryForTest();
  await loadPolyhedronIndex();

  // fifteen circles: 15 discs x 32 wedges = 480 boundary rim edges + 480 coplanar internal spokes
  const fifteen = await loadPolyhedronMesh('sculpture__fifteen_circles');
  assert.ok(fifteen?.faceEdges);
  assert.equal(fifteen!.faceEdges!.length / 6, 480, 'all 480 coplanar radial spokes removed');

  // idea: 4200 total edges, 2520 coplanar internal diagonals -> 1680 true structural creases
  const idea = await loadPolyhedronMesh('sculpture__idea_57');
  assert.ok(idea?.faceEdges);
  assert.equal(idea!.faceEdges!.length / 6, 1680, 'all 2520 coplanar internal diagonals removed');

  // not for soccer: 120 sharp edges between pentagons & hexagons, all preserved
  const soccer = await loadPolyhedronMesh('sculpture__not_for_soccer');
  assert.ok(soccer?.faceEdges);
  assert.equal(soccer!.faceEdges!.length / 6, 120, 'all 120 sharp edges preserved');
});

test('triangulateFaces ear-clips concave polygons strictly inside the face with exact signed area', async () => {
  const { triangulateFaces } = await import('./polyhedronSdf.ts');
  // Non-convex L-shaped polygon in the XY plane (area = 4 - 1 = 3)
  const verts = [
    [0, 0, 0],
    [2, 0, 0],
    [2, 1, 0],
    [1, 1, 0],
    [1, 2, 0],
    [0, 2, 0],
  ];
  const { positions, indices } = triangulateFaces(verts, [[0, 1, 2, 3, 4, 5]]);
  assert.equal(indices.length / 3, 4);
  let totalArea = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const ia = indices[t] * 3;
    const ib = indices[t + 1] * 3;
    const ic = indices[t + 2] * 3;
    const crossZ =
      (positions[ib] - positions[ia]) * (positions[ic + 1] - positions[ia + 1]) -
      (positions[ib + 1] - positions[ia + 1]) * (positions[ic] - positions[ia]);
    assert.ok(crossZ > 0, 'every clipped ear triangle preserves positive CCW orientation');
    totalArea += 0.5 * crossZ;
  }
  assert.ok(Math.abs(totalArea - 3) < 1e-9, `expected exact area 3, got ${totalArea}`);
});

test('Z-buffered thumbnail rasterizer renders sculpture polyhedra cleanly without X-ray back edges', async () => {
  const { rasterizePolyhedronToRgba } = await import('./shapeThumbnailRenderer.ts');
  resetPolyhedronLibraryForTest();
  await loadPolyhedronIndex();

  const rgba = new Uint8ClampedArray(144 * 144 * 4);
  for (const slug of [
    'sculpture__not_for_soccer',
    'sculpture__holyhedron-1',
    'sculpture__fifteen_circles',
    'sculpture__idea_57',
  ]) {
    const mesh = await loadPolyhedronMesh(slug);
    assert.ok(mesh, `loaded ${slug}`);
    rasterizePolyhedronToRgba(mesh!, rgba);
    // Verify opaque foreground pixels exist inside the center region (not blank or corrupted)
    let brightPixels = 0;
    for (let y = 32; y < 112; y++) {
      for (let x = 32; x < 112; x++) {
        const i = (y * 144 + x) * 4;
        if (rgba[i] > 60 || rgba[i + 1] > 70 || rgba[i + 2] > 90) brightPixels++;
      }
    }
    assert.ok(brightPixels > 1200, `${slug} rendered ${brightPixels} shaded foreground pixels`);
  }
});
