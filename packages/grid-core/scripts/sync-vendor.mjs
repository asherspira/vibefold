#!/usr/bin/env node
// Zero-dependency vendoring & drift-check script for grid-core.
// Usage:
//   node packages/grid-core/scripts/sync-vendor.mjs <target-dir>
//   node packages/grid-core/scripts/sync-vendor.mjs --check <target-dir>

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PKG_ROOT = path.resolve(__dirname, '..');

const INCLUDE_ITEMS = [
  'VERSION',
  'CHANGELOG.md',
  'README.md',
  'index.js',
  'grid-core.css',
  'src',
  'types',
];

function collectFiles(baseDir) {
  const out = [];
  for (const item of INCLUDE_ITEMS) {
    const abs = path.join(baseDir, item);
    if (!fs.existsSync(abs)) continue;
    const stat = fs.statSync(abs);
    if (stat.isFile()) out.push(item);
    else if (stat.isDirectory()) walkDir(baseDir, abs, out);
  }
  return out.sort();
}

function walkDir(root, dir, acc) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walkDir(root, abs, acc);
    else if (entry.isFile()) acc.push(path.relative(root, abs).replace(/\\/g, '/'));
  }
}

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const targetArg = args.find((a) => !a.startsWith('--'));

if (!targetArg) {
  console.error('Usage: node sync-vendor.mjs [--check] <target-dir>');
  process.exit(2);
}

const targetDir = path.resolve(process.cwd(), targetArg);
const sourceFiles = collectFiles(PKG_ROOT);

if (checkOnly) {
  if (!fs.existsSync(targetDir)) {
    console.error(`Vendored target directory does not exist: ${targetDir}`);
    process.exit(1);
  }
  const targetFiles = collectFiles(targetDir);
  const diffs = [];
  const targetSet = new Set(targetFiles);
  const sourceSet = new Set(sourceFiles);

  for (const rel of sourceFiles) {
    if (!targetSet.has(rel)) {
      diffs.push(`MISSING in target: ${rel}`);
      continue;
    }
    if (!fs.readFileSync(path.join(PKG_ROOT, rel)).equals(fs.readFileSync(path.join(targetDir, rel)))) {
      diffs.push(`MODIFIED: ${rel}`);
    }
  }
  for (const rel of targetFiles) {
    if (!sourceSet.has(rel)) diffs.push(`EXTRA in target: ${rel}`);
  }

  if (diffs.length > 0) {
    console.error(`grid-core vendor drift detected (${diffs.length} difference(s)):`);
    for (const d of diffs) console.error(`  - ${d}`);
    process.exit(1);
  }
  const version = fs.readFileSync(path.join(PKG_ROOT, 'VERSION'), 'utf8').trim();
  console.log(`grid-core v${version} matches vendored copy at ${targetDir} (${sourceFiles.length} files).`);
  process.exit(0);
}

fs.mkdirSync(targetDir, { recursive: true });
for (const rel of sourceFiles) {
  const src = path.join(PKG_ROOT, rel);
  const dst = path.join(targetDir, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}
const version = fs.readFileSync(path.join(PKG_ROOT, 'VERSION'), 'utf8').trim();
console.log(`Synced grid-core v${version} (${sourceFiles.length} files) to ${targetDir}`);
