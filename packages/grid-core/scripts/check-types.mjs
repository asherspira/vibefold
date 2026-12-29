#!/usr/bin/env node
// Regenerates .d.ts declarations from JSDoc into a temporary directory and fails
// if the committed types/ directory has drifted from the JavaScript sources.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PKG_ROOT = path.resolve(__dirname, '..');
const TYPES_DIR = path.join(PKG_ROOT, 'types');

function findTscBin() {
  const candidates = [
    path.join(PKG_ROOT, 'node_modules', '.bin', 'tsc'),
    path.resolve(PKG_ROOT, '..', '..', 'node_modules', '.bin', 'tsc'),
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return 'tsc';
}

function walkFiles(dir, root = dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(abs, root));
    else if (entry.isFile()) out.push(path.relative(root, abs).replace(/\\/g, '/'));
  }
  return out.sort();
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grid-core-types-'));
try {
  execFileSync(findTscBin(), ['-p', path.join(PKG_ROOT, 'tsconfig.types.json'), '--outDir', tmpDir], {
    stdio: 'pipe',
    cwd: PKG_ROOT,
  });

  const expectedFiles = walkFiles(tmpDir);
  const committedFiles = walkFiles(TYPES_DIR);
  const expectedSet = new Set(expectedFiles);
  const committedSet = new Set(committedFiles);

  const diffs = [];
  for (const rel of expectedFiles) {
    if (!committedSet.has(rel)) {
      diffs.push(`MISSING committed declaration: types/${rel}`);
      continue;
    }
    if (fs.readFileSync(path.join(tmpDir, rel), 'utf8') !== fs.readFileSync(path.join(TYPES_DIR, rel), 'utf8')) {
      diffs.push(`DRIFTED declaration: types/${rel}`);
    }
  }
  for (const rel of committedFiles) {
    if (!expectedSet.has(rel)) diffs.push(`STALE committed declaration: types/${rel}`);
  }

  if (diffs.length > 0) {
    console.error('grid-core .d.ts drift check failed:');
    for (const d of diffs) console.error(`  - ${d}`);
    process.exit(1);
  }
  console.log(`grid-core .d.ts declarations are up to date (${expectedFiles.length} files).`);
} catch (err) {
  console.error('grid-core type check failed:', err?.stdout?.toString?.() || err?.stderr?.toString?.() || err?.message);
  process.exit(1);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
