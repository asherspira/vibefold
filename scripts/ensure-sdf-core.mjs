import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const pkgRoot = resolve('node_modules/sdf-core');
const distEntry = resolve(pkgRoot, 'dist/index.js');
const srcRegistry = resolve(pkgRoot, 'src/registry.ts');
const buildConfig = resolve(pkgRoot, 'tsconfig.build.json');
const tscBin = resolve(
  'node_modules/.bin',
  process.platform === 'win32' ? 'tsc.cmd' : 'tsc'
);

const needsBuild =
  !existsSync(distEntry) ||
  (existsSync(srcRegistry) && statSync(srcRegistry).mtimeMs > statSync(distEntry).mtimeMs);

// Git installs/updates of asherspira/sdf-core under package managers that skip
// `prepare` scripts (such as Bun) leave `dist/` missing or stale. Compile it on
// demand using the workspace TypeScript compiler.
if (needsBuild && existsSync(buildConfig) && existsSync(tscBin)) {
  execFileSync(tscBin, ['-p', buildConfig], { stdio: 'inherit' });
}
