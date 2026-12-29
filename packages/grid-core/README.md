# `grid-core`

Zero-dependency, pure vanilla JavaScript ESM data grid designed to be shared across hosts (such as **VibeFold** and **RazorGrid**).

## Architecture

- **Pure DOM-free core** (`src/core/`): `createTypeRegistry`, all 12 built-in cell types (`text`, `number`, `boolean`, `enum`, `color`, `thumbnail`, `action`, `expand`, `matrix`, `vector`, `picker`, `readonly`), `MIXED` sentinel, float-safe step snapping, VibeFold depth-aware matrix paste parser & algebra, navigation, and selection-only TSV clipboard planning.
- **Standalone DOM engine** (`src/dom/`): `createGrid`, `createMatrixEditor`, `openPopover`, and `isGridEventTarget`.
- **Standalone CSS** (`grid-core.css`): Uses `--grid-*` custom properties with zero Tailwind dependency and honors scroll-fade opacity (`opacity: var(--grid-opacity, var(--ui-scroll-opacity, 1))`) while pinning active editors and popovers at `opacity: 1`.
- **Single source of truth for types**: Plain ESM `.js` with `// @ts-check` + JSDoc. `.d.ts` declarations in `types/` are generated inside `grid-core` (`npm run types:emit`) and checked for drift (`npm run types:check`). Vendoring hosts never install TypeScript.

## Host Integration Requirements

### Capture-phase `window` shortcut safety (`isGridEventTarget`)

If your host application registers capture-phase listeners on `window` (for WASD movement, arrow keys, `Ctrl+Z`, or canvas pointer pan/zoom), guard them with `isGridEventTarget(event)`:

```js
import { isGridEventTarget } from './vendor/grid-core/index.js';

window.addEventListener('keydown', (event) => {
  if (isGridEventTarget(event)) return;
  // Host global shortcuts...
}, { capture: true });
```

### Transactional Undo Coalescing

`onChange` receives `{ phase: 'preview' | 'commit' | 'cancel', transactionId, source, changes }`.
- Scrub drags emit `preview` updates during drag and one `commit` (or `cancel`) with the same `transactionId`.
- Multi-cell paste, matrix toolbar ops, and row reorders emit one `commit` transaction.

### Live Data Streaming

Call `grid.patchCells([{ rowKey, columnKey, value }])` (aliased as `updateCells`) to coalesce rapid telemetry updates to a single DOM pass per animation frame without disturbing focused editors. Call `grid.flush()` to apply queued patches synchronously.

## Vendoring into Another Repo

```bash
node packages/grid-core/scripts/sync-vendor.mjs ../razorgrid/vendor/grid-core
node packages/grid-core/scripts/sync-vendor.mjs --check ../razorgrid/vendor/grid-core
```

## Explicit Non-Goals (v1)

- Built-in column sorting (host sorts rows before calling `setRows`)
- Built-in column filtering (host filters rows before calling `setRows`)
- Row virtualization (target grids are tens to low hundreds of rows)
