# Architecture & Incremental Untangling Guide

> **Standing instruction for upcoming changes:** This repository currently hosts two closely related visual apps—**Wormhole Explorer** (3D real-time portal raymarching & multiverse scene authoring) and **Catastrophe Lab** (2D/3D acoustic metric, inverse solver, caustics & raytracing)—inside a single Vite/React application. Splitting into two separate repositories is intentionally deferred, so **untangle gradually within this repo** whenever touching related areas rather than doing a risky big-bang rewrite.

---

## 1. Guiding Principles ("Within Reason")

1. **No new cross-mode coupling**
   - Do not add Explorer-only flags or state branches into Catastrophe Lab logic, and do not add Catastrophe-only flags into Explorer logic.
   - If a new capability is genuinely shared (theming, SDF primitives, WebGL2 quad/framebuffer plumbing, telemetry), place it in a shared module.
2. **Boy Scout extraction on touch**
   - `src/components/WormholeTab.tsx` (~6.9k lines) and `src/components/wormholeShader.ts` (~1.7k lines) are the main monoliths.
   - Avoid growing `WormholeTab.tsx` further. When making non-trivial edits to a cohesive subsystem inside it (e.g., 2D canvas overlay, orbit/camera controls, movie export, Catastrophe pointer interaction, WebGL uniform binding), extract that subsystem into a focused hook or helper module as part of the change.
3. **Prefer clean internal boundaries before repo splitting**
   - Once Explorer and Catastrophe only communicate through thin shared utilities and a top-level mode switcher, splitting into two apps (or a workspace monorepo) becomes mechanical.
4. **Let data models diverge naturally**
   - Catastrophe Lab (especially Metric Mode and inverse-solver fields) should not be forced to fit 3D portal structures in `wormholeMultiverse.ts` when a dedicated state slice is cleaner.
5. **Keep verification green at every step**
   - Every extraction step should leave `npm test`, `npm run lint`, and `npm run build` passing with zero behavioral regressions.

---

## 2. Target Internal Module Layout

Move files toward three clear domains incrementally (no need to relocate everything at once):

### `src/shared/` (Shared core — future shared package candidates)
- **Theming & Palettes:** `src/data/palettes.json`, `src/utils/paletteTheme.ts` (+ tests)
- **SDF Catalog & Glue:** `src/utils/wormholeSdf.ts` (+ tests) — thin adapter over `asherspira/sdf-core`
- **WebGL2 / Performance Harness:** `src/utils/wormholePerfMonitor.ts` (+ tests), `src/components/MathTelemetryHud.tsx`, plus a future shared fullscreen-quad / program-compilation / resize-loop helper extracted from `WormholeTab.tsx`
- **Shared GLSL Chunks:** SDF library assembly, float texture packing/unpacking, and palette theme uniform blocks extracted from `src/components/wormholeShader.ts`

### `src/explorer/` (Wormhole Explorer)
- Viewport controller & WebGL render loop (extracted from `WormholeTab.tsx`)
- `src/components/MultiverseWorkspaceDrawer.tsx`
- `src/components/GridLineOverridesEditor.tsx`
- `src/utils/wormholeMultiverse.ts` (+ tests)
- `src/utils/wormholeOverlay3d.ts`
- `src/utils/wormholeSkyArray.ts`, `src/utils/wormholeHdri.ts`
- `src/utils/wormholeAnimation.ts` (+ tests), `src/utils/wormholeMovieRenderer.ts`
- Explorer-only fragment shader entry point (split from `wormholeShader.ts`)

### `src/catastrophe/` (Catastrophe Lab)
- Viewport controller & 2D/3D canvas interaction (extracted from `WormholeTab.tsx`)
- `src/components/CatastrophePanel.tsx`
- `src/components/CatastropheSpreadsheetModal.tsx`
- `src/components/catastropheIsoShader.ts`
- `src/utils/catastropheIso.ts`
- `src/utils/catastropheSolver.ts` (+ tests)
- `src/utils/catastropheMetric.ts` (+ tests)
- `src/utils/catastropheDomain.ts` (+ tests)
- `src/utils/catastropheParticles.ts` (+ tests)
- `src/utils/catastropheArrowheads.ts` (+ tests)
- Catastrophe-only fragment shader entry point (split from `wormholeShader.ts`)

---

## 3. Incremental Untangling Roadmap

Execute these phases opportunistically as features touch the relevant code:

1. **Phase A — Split Shader Assembly (`wormholeShader.ts`)**
   - Extract shared GLSL chunks (SDF builder, theme uniforms, math helpers) from `wormholeShader.ts`.
   - Separate the `uAppMode == 0` (Explorer) and `uAppMode == 1` (Catastrophe) shader paths into distinct fragment shader builders so neither mode pays compile time or maintenance complexity for the other.
2. **Phase B — Extract Cohesive Subsystems from `WormholeTab.tsx`**
   - Pull out self-contained hooks/modules one at a time:
     - WebGL2 context/program lifecycle & uniform binding
     - Catastrophe 2D canvas overlay & pointer editing tools
     - Explorer camera/orbit/keyboard navigation & 3D wireframe overlay bridge
     - Timeline playback & movie rendering orchestration
3. **Phase C — Separate Top-Level Viewports**
   - Replace the single monolithic `WormholeTab` with a lightweight shell (`App.tsx` / workspace switcher) that mounts `<ExplorerWorkspace />` or `<CatastropheWorkspace />`, sharing only active palette/theme state and shared utilities.
4. **Phase D — Externalize Shared Libraries (Only When Needed)**
   - Push general-purpose SDF helpers upstream to `asherspira/sdf-core` (see Section 4).
   - Optionally extract the palette/theme system (`palettes.json` + `paletteTheme.ts`) into a standalone package once a second repository actually consumes it.

---

## 4. Upstream Extraction Checklist (`asherspira/sdf-core`)

`sdf-core` already provides all 28 base primitives, `opUnion`, `opSubtraction`, `yUpToZUp` (TS), and `buildGlslLibrary`. Remaining SDF code in `src/utils/wormholeSdf.ts` and `src/components/wormholeShader.ts` falls into three buckets:

### Strong Candidates for `sdf-core` (General-purpose, dual TS + GLSL)
- **GLSL coordinate-frame transforms:** Expose `yUpToZUp` (and `zUpToYUp`) from `buildGlslLibrary` so apps don't hand-declare `GLSL_YUP_TO_ZUP` alongside the TS export.
- **Composite primitives (TS + GLSL):**
  - `sdStepPyramid` (parameterized ziggurat: tiers, base width, step height, shrink delta)
  - `sdCappedCylinderSegment` (arbitrary 3D segment `a -> b` capped cylinder, generalizing our `sdCappedCylSegmentXY`)
  - Optional hollow pipe fittings built from segments/torus arcs (`sdPipeElbow`, `sdPipeTee`, `sdPipeY`, `sdPipeCross`)
- **Strict 1-Lipschitz smooth union (`opSmoothUnionExp` / `opLogSumExp`):** Log-sum-exp smooth min (`m - log(sum(exp(-beta * (d_i - m)))) / beta`), currently embedded in `sdTetraEquipotential`, which preserves `|grad f| <= 1` for accurate raymarching.
- **Tetrahedron SDF normal evaluator (`sdfNormal` in TS + GLSL):** 4-tap tetrahedron finite-difference gradient with zero-allocation `out` vector in TS (`wormholeNormalInto` / `sdfMouthNormal`), usable on any SDF.
- **Anisotropic scaling bound helper (`sdScaled`):** Generic conservative `min(sx, sy, sz) * f(p / s)` wrapper.

### Optional / Borderline
- **Normalized preset shape catalog & parser** (`WORMHOLE_SHAPES` metadata, aliases, default aspect ratios) and **active-ID GLSL switch-table builder** — only worth upstreaming if `sdf-core` wants an opinionated high-level shape registry on top of its raw primitives.

### Keep App-Specific (Do Not Move to `sdf-core`)
- `sdTetraEquipotential` (wormhole-specific $R_z$-symmetric throat proportions)
- Portal gluing & throat crossing math (`glueDirectionThroughThroat`, `throatTransitionQuaternion`)
- Three.js wireframe geometry builders (`wormholeOverlay3d.ts`)
