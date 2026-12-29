# Changelog

## 0.1.0 — Initial Release

- Pure DOM-free core (`src/core/`): `createTypeRegistry` (`register`, `get`, `has`, `list`, `extend`), 12 built-in v1 cell types (`text`, `number`, `boolean`, `enum`, `color`, `thumbnail`, `action`, `expand`, `matrix`, `vector`, `picker`, `readonly`), `MIXED` sentinel (whole-value & per-component), float-safe step snapping, VibeFold depth-aware matrix paste parser & algebraic ops, navigation, and selection-only TSV clipboard engine.
- Standalone DOM engine (`src/dom/`): key-reconciled `setRows`, rAF-batched `patchCells`/`flush`, transactional `onChange` (`preview` | `commit` | `cancel`, `transactionId`, `source`), 3-stage `Escape` ladder, revert-on-blur with invalid flash & polite `aria-live`, portaled focus-trapped popovers/modals, DPR dirty-tracked `thumbnail` canvases, `isGridEventTarget` capture-phase host shortcut guard, and idempotent `destroy()`.
- Standalone `grid-core.css` with `--grid-*` tokens and scroll-fade opacity support (zero Tailwind dependency).
- JSDoc single-source-of-truth types with generated `.d.ts` declarations (`types/`) and drift checker (`scripts/check-types.mjs`), plus zero-dependency vendoring script (`scripts/sync-vendor.mjs`).
