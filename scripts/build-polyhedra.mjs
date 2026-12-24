/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 *
 * Offline packer: reads schema-2 Hart JSON (from the converter) and writes
 * compact runtime assets under public/assets/polyhedra/.
 *
 * Usage:
 *   node scripts/build-polyhedra.mjs --src /path/to/hart/json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'public/assets/polyhedra');
const MODEL_DIR = path.join(OUT_DIR, 'models');
const SLUG_INDEX_TS = path.join(ROOT, 'src/utils/polyhedra/polyhedronSlugIndex.ts');

const POLYHEDRON_SHAPE_BASE = 64;
const ATTRIBUTION_NOTICE =
  "George W. Hart, Virtual Polyhedra (1996-2000, 2024), https://www.georgehart.com/virtual-polyhedra/ . Individual VRML files may be reproduced and used for any noncommercial purposes (https://www.georgehart.com/virtual-polyhedra/copyright.html).";

function parseArgs(argv) {
  let src = process.env.HART_JSON_DIR || '';
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--src' && argv[i + 1]) {
      src = argv[++i];
    }
  }
  if (!src) {
    const candidates = [
      path.join(ROOT, 'data/hart-polyhedra/json'),
      '/tmp/hart-data/json',
    ];
    src = candidates.find((p) => fs.existsSync(p)) || '';
  }
  if (!src || !fs.existsSync(src)) {
    throw new Error('Pass --src <hart json directory> containing schema-2 model files and index.json');
  }
  return src;
}

function roundCoord(n, integer) {
  if (integer) return Math.round(n);
  const r = Math.round(n * 1e6) / 1e6;
  return r === 0 ? 0 : r;
}

function circumradiusOf(vertices) {
  let maxR = 0;
  for (const v of vertices) {
    const r = Math.hypot(v[0], v[1], v[2]);
    if (r > maxR) maxR = r;
  }
  return maxR;
}

function sdfSignMode(quality, faces) {
  const flags = quality?.flags || [];
  if (!faces || faces.length === 0 || flags.includes('no-faces')) return 'none';
  if (flags.includes('open-surface')) return 'shell';
  return 'winding';
}

function compactQuality(q) {
  return {
    grid: q.grid,
    grid_note: q.grid_note,
    glue: q.glue,
    glue_note: q.glue_note,
    mirror_planes: q.mirror_planes,
    flags: q.flags || [],
    severity: q.severity,
    components: q.components,
    boundary_edges: q.boundary_edges,
    non_manifold_edges: q.non_manifold_edges,
  };
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value));
}

function main() {
  const srcDir = parseArgs(process.argv);
  const srcIndex = JSON.parse(fs.readFileSync(path.join(srcDir, 'index.json'), 'utf8'));
  if (!srcIndex.attribution || !srcIndex.models) {
    throw new Error('Source index.json is missing attribution or models');
  }

  fs.mkdirSync(MODEL_DIR, { recursive: true });
  for (const name of fs.readdirSync(MODEL_DIR)) {
    if (name.endsWith('.json')) fs.unlinkSync(path.join(MODEL_DIR, name));
  }

  const files = fs.readdirSync(srcDir).filter((f) => f.endsWith('.json') && f !== 'index.json');
  const bySlug = new Map();
  for (const file of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(srcDir, file), 'utf8'));
    // Keep original slug casing: Hart lists a few pairs that differ only by case
    // (VRML vs vrml paths, Zono870 vs zono870) with distinct names/source URLs.
    const slug = String(raw.slug || file.replace(/\.json$/, ''));
    bySlug.set(slug, raw);
  }

  const sortedSlugs = [...bySlug.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (sortedSlugs.length !== 1101) {
    throw new Error(`Expected 1101 models, found ${sortedSlugs.length}`);
  }

  const models = [];
  for (let i = 0; i < sortedSlugs.length; i++) {
    const slug = sortedSlugs[i];
    const raw = bySlug.get(slug);
    const integer = Boolean(raw.integer);
    const vertices = (raw.vertices || []).map((v) => [
      roundCoord(v[0], integer),
      roundCoord(v[1], integer),
      roundCoord(v[2], integer),
    ]);
    const faces = raw.faces || [];
    const quality = compactQuality(raw.quality || {});
    const sdfSign = sdfSignMode(quality, faces);
    const sdfCapable = sdfSign !== 'none';
    const circumradius = circumradiusOf(vertices);
    const shapeId = POLYHEDRON_SHAPE_BASE + i;
    const sourceUrl = raw.source_url;
    if (!sourceUrl) throw new Error(`Missing source_url for ${slug}`);
    if (!raw.attribution) throw new Error(`Missing attribution for ${slug}`);

    const packed = {
      schema: 2,
      slug,
      name: raw.name,
      category: raw.category,
      source_url: sourceUrl,
      attribution: raw.attribution || ATTRIBUTION_NOTICE,
      integer,
      glueMode: raw.glueMode,
      closed: Boolean(raw.closed),
      manifold: Boolean(raw.manifold),
      sdfCapable,
      sdfSign,
      circumradius,
      quality,
      vertices,
      faces,
    };
    writeJson(path.join(MODEL_DIR, `${slug}.json`), packed);

    models.push({
      slug,
      name: raw.name,
      category: raw.category,
      source_url: sourceUrl,
      integer,
      glueMode: raw.glueMode,
      closed: Boolean(raw.closed),
      manifold: Boolean(raw.manifold),
      sdfCapable,
      sdfSign,
      unavailableReason: sdfCapable ? null : quality.flags.includes('no-faces')
        ? 'Wireframe only: edges/points with no faces, so there is no surface for an SDF.'
        : 'Not SDF-capable.',
      vertices: vertices.length,
      faces: faces.length,
      circumradius,
      shapeId,
      quality,
    });
  }

  const index = {
    schema: 2,
    count: models.length,
    shapeIdBase: POLYHEDRON_SHAPE_BASE,
    attribution: {
      author: srcIndex.attribution.author,
      title: srcIndex.attribution.collection || 'Virtual Polyhedra',
      collection: srcIndex.attribution.collection || 'Virtual Polyhedra',
      url: srcIndex.attribution.url,
      terms_url: srcIndex.attribution.terms_url,
      licenseNote: srcIndex.attribution.terms,
      terms: srcIndex.attribution.terms,
      notice: srcIndex.attribution.notice,
      derived: srcIndex.attribution.derived,
    },
    summary: srcIndex.summary,
    sdfNotes: {
      winding:
        'Closed meshes (including non-manifold and multi-component compounds) use the exact unsigned distance to the triangulated surface, signed by the generalized winding number. Inside any shell counts as inside.',
      shell:
        'Open surfaces have no well-defined inside. They are treated as a thin solid shell: SDF = unsigned distance to the surface minus a small thickness, so the throat is a thickened sheet.',
      none: 'Models with no faces are wireframes only and cannot be used as SDF throats.',
    },
    models,
  };
  writeJson(path.join(OUT_DIR, 'index.json'), index);

  const slugLines = sortedSlugs.map((s) => `  ${JSON.stringify(s)},`).join('\n');
  const ts = `/**
 * Polyhedron geometry derived from George W. Hart's Virtual Polyhedra
 * (georgehart.com/virtual-polyhedra), used under its noncommercial terms.
 * See ATTRIBUTION.md.
 *
 * Generated by scripts/build-polyhedra.mjs. Do not edit by hand.
 */
export const POLYHEDRON_SHAPE_BASE = ${POLYHEDRON_SHAPE_BASE};
export const POLYHEDRON_COUNT = ${sortedSlugs.length};
export const POLYHEDRON_SLUGS: readonly string[] = [
${slugLines}
];
`;
  fs.mkdirSync(path.dirname(SLUG_INDEX_TS), { recursive: true });
  fs.writeFileSync(SLUG_INDEX_TS, ts);

  const attribSrc = path.join(path.dirname(srcDir), 'ATTRIBUTION.md');
  if (fs.existsSync(attribSrc)) {
    fs.copyFileSync(attribSrc, path.join(OUT_DIR, 'ATTRIBUTION.md'));
  }

  const bytes = fs.readdirSync(MODEL_DIR).reduce((n, f) => n + fs.statSync(path.join(MODEL_DIR, f)).size, 0);
  console.log(`Wrote ${models.length} models, index.json (${fs.statSync(path.join(OUT_DIR, 'index.json')).size} bytes), models ${bytes} bytes`);
}

main();
