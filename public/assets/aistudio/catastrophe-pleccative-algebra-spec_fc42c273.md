# Catastrophe Lab: Pleccative Cube-Root Dual Algebra (`u³ + 1 = ε`) · Final Spec

**Status: Final (locked Dec 23, 2026).** All three design decisions (§8) are confirmed by Asher. Ready for implementation.

## §0 Grounding

- Repo `asherspira/vibefold`, branch `main`, commit **`1310312e31940cffcf840a500c196c43fe57fef3`**, "feat(catastrophe): integrate warp fit solver and Riemann shaders" (Dec 23, 2026, 4:34 PM AEDT).
- Baseline at that commit: `tsc --noEmit` is clean, and `npm test` passes 204 of 204.
- Intent (Asher, Dec 23): graph "such a number system", "with the assumptions that I've made, about cube roots". That means **`u³ + 1 = ε`**, where `ε` is the dual infinitesimal (`ε² = 0`, `ε ≠ 0`) and `u ≠ -1`. The geometry is the isometric cube: looking down `(1, 1, 1)` turns the cube's axes into rays 120° apart.
- Constraint: VibeFold is getting bloated, so this adds **one small pure module, one sheet-level view setting, and one overlay pass**. It adds no new row kinds and no per-sample algebra dispatch.

### 0.1 What exists today that this plugs into

| Area | Today at `1310312` |
| --- | --- |
| Matrix algebra | `AlgebraKind = 'real-homogeneous-2d' \| 'complex-2d' \| 'pga-2d'` (`catastropheEquations.ts:29`). Only `real-homogeneous-2d` works. This is for 3×3 matrix equations. |
| Graph algebra hook | `AlgebraId = 'real' \| 'complex' \| 'tropical-min-plus' \| 'dual' \| 'split-complex' \| 'clifford-2d' \| 'clifford-3d'` (`mathGraphCore/algebra.ts`). Only `real` works. `dual` is a placeholder that throws. `evaluateLeadingChain` looks it up but never uses it on the hot path. |
| Graph rows | `GraphExpression` rows support explicit, implicit, inequality, parametric, polar, point, polyline, families, geometry and definitions. `evaluate()` returns a **real** number. |
| Complex input | `i`, `2i`, `sqrt(-1)` and `(-1)^(1/3)` compile, but evaluate to `NaN`, because `coerceRealNumber` drops non-real values. |
| \| syntax | A leading `\|` is a syntax error (`\|2` gives "Value expected"). An infix `\|` is bitwise OR (`2\|3` = 3, `a\|2` = 3). |
| Names | `omega`, `epsilon`, `p`, `ω` and `ε` are ordinary free symbols, so each one gets a slider. |
| Grid | The background grid is a Cartesian grid drawn in the WebGL shader (`evalCartesianGrid`, `wormholeShader.ts:1222`), with the `x = 0` and `y = 0` axes highlighted. It goes through the 3×3 View Projection `P`. |
| Persistence | Graph Expression rows are **not** written to Scene JSON today. |

## §1 Mathematics

Work in `R = ℝ[u]/((u³ + 1)²)`. Its dimension is 6, with basis `{1, u, u², u³, u⁴, u⁵}`.

Because `(u³ + 1)² = (u + 1)² (u² − u + 1)²`, the Chinese Remainder Theorem splits the ring:

`R ≅ ℝ[δ]/(δ²) × ℂ[η]/(η²)`. The complex factor is 2 complex dimensions, which is 4 real dimensions, so 2 + 4 = 6 real dimensions.

- **Real dual factor (2D)**, around the real root `u = −1`: `u = −(1 − δ/3)`.
- **Complex dual factor (4D)**, around the conjugate pair `ρ± = e^{±iπ/3} = ½ ± i√3/2`: `u = ρ± (1 − η/3)`.

Check: `[ρ(1 − ε/3)]³ = ρ³(1 − ε) = (−1)(1 − ε) = −1 + ε`, using `ε² = 0`.

So every element is `(a + bδ,\; z + wη)`, where `a, b ∈ ℝ` and `z, w ∈ ℂ`. That is six real numbers: `a, b, Re z, Im z, Re w, Im w`.

**Geometry.** The roots of `u³ = −1` sit at 60°, 180° and 300°. The roots of `u³ = 1` (the pleccative signs `+`, `−`, `|`) sit at 0°, 120° and 240°. Together they make a **6-ray star** spaced every 60°. The three `u³ = 1` rays are exactly the isometric cube axes.

In the 4D branch, `u² − u + 1 = ε` is **not** literally the relation. `ρ(1 − ε/3)` satisfies `u² − u + 1 = ρ²ε/3`, which is `ε` scaled by a unit. It defines the same 4D ring `ℂ[η]/(η²)`.

**Automatic differentiation view.** For a polynomial `f`, `f(z + wη) = f(z) + f′(z)·w·η`. So the dual part is a first-order "velocity" or tangent attached to the base point. That is what gets drawn.

## §2 Representation and evaluation (proposed)

- **New pure module** `src/utils/mathGraphCore/pleccativeDual.ts`, with no React, DOM or app imports:
  - `type ComplexDual = { zr: number; zi: number; wr: number; wi: number }`
  - `type PleccativeDual = { a: number; b: number; c: ComplexDual }`, the 6D CRT form.
  - `cdAdd`, `cdMul`, `cdScale`, `cdPow(v, n)` for integer `n`, `cdInv` and `cdEvalPoly(coeffs, v)`. Also `lift6` and `project6`, which move between the `u`-basis coefficients and the CRT form using exact rational CRT idempotents.
  - `PLECCATIVE_ROOTS`: the six unit-circle points at multiples of 60°, each tagged `cubeRootOf: 1 | -1`.
- **Registry:** add `'pleccative-dual'` to `AlgebraId`, with label "Pleccative cube-root dual". Implement it in `GRAPH_ALGEBRA_REGISTRY` with `AlgebraOps<PleccativeDual>`, `toReal` = `zr`, and `implemented: true`. The existing `'dual'` placeholder stays unchanged.
- **Fast path:** graph rows keep evaluating as real numbers exactly as today. The algebra module is used only for constant folding, tests and the read-out. It is never called per pixel or per sample.

### 2.1 Constants in formulas (rewrite, no parser change)

Add a small pre-parse pass in `pleccativeDual.ts`, called only when Pleccative view is on:

| Typed | Folded value | Notes |
| --- | --- | --- |
| `ρ+`, `rho+` | `0.5 + 0.8660254037844386 i` | root `e^{iπ/3}` |
| `ρ-`, `rho-` | `0.5 - 0.8660254037844386 i` | root `e^{-iπ/3}` |
| `ω` | `-0.5 + 0.8660254037844386 i` | `e^{2iπ/3}`, a pleccative ray |
| `η`, `eta` | internal marker `__eta` | dual unit. `__eta` never reaches mathjs; the constant folder handles it itself (see below). |

A small dedicated folder, not mathjs, evaluates constant-only expressions (numbers, `i`, `__eta`, `ρ±`, `ω`, `+ − * / ^` with integer powers) into a `ComplexDual`, using `i² = −1` and `η² = 0`. Rows that use `x`, `y` or other symbols are not folded and compile as today. A row that folds completely becomes a **point row** at its base `z`, which keeps a bare constant from being drawn as the horizontal line `y = c` (today `−1` is `explicit-y`). For example, `ρ+*(1 - η/3)` folds to `z = ρ+`, `w = −ρ+/3`.

A folded constant used as a whole row draws its **base point `z`** as a point marker, plus a **dual tick** for `w` (§3). `omega` and `epsilon` written in Latin letters stay sliders, so existing sheets don't change.

## §3 Graphing and visualization (proposed)

**Pleccative view** is a sheet-level toggle in the Graph Expressions header, stored as `pleccativeView?: { enabled: boolean; dualScale: number; showStar: boolean; showLattice: boolean }`. It is off by default, and when off, rendering is byte-for-byte what it is today.

When it is on, one 2D canvas pass runs just before `renderGraphExpressionsOverlay`. It projects through the existing View Projection `P`, the same way `drawWarpedGridForEquation` does:

1. **Base plane.** The canvas `x + iy` **is** the base part `z`. Existing curves, implicits, parametric rows and unions are drawn unchanged on top of it.
2. **6-ray star.** Rays from the origin at `k·60°`, labelled `1, ρ+, ω, −1, ω², ρ−`. The three `u³ = 1` rays (0°, 120°, 240°) are drawn stronger, as the isometric cube axes. The three roots of `u³ = −1` get small ring markers.
3. **Optional triangular lattice** of the Eisenstein integers `ℤ[ω]`, clipped to the visible bounds. Its spacing follows `gridDensity`.
4. **Dual part `w` as tangent ticks.** Any folded constant point row that carries a dual part gets an arrow from its base point in the direction of `w`, with length `dualScale·|w|` in world units (default `dualScale = 1`). For `ρ+(1 − η/3)`, the tick points from `ρ+` toward the origin with length 1/3.
5. **Read-out.** Selecting such a row shows `z = …`, `w = …` and the 6 coefficients in the `u` basis in the row details.

Curves of the algebra itself are ordinary real implicits, so marching squares is reused as-is. For example, `|z³ + 1| = ε` is the level set of `((x³ − 3xy² + 1)² + (3x²y − y³)²) = eps²`, with `eps` as a slider.

**Not in this phase:** domain colouring, per-row algebra selection, a `|` prefix sign, 3-ray tug-of-war addition (non-associative), and changes to the WebGL grid shader. tug-of-war and the `|` sign are deferred. If the `|` prefix is ever added, the rewrite must only touch a `|` in prefix position, because infix `|` is bitwise OR today.

## §4 Starter presets (new category `pleccative` in `presets.ts`)

1. **Cube roots of −1 with dual ticks:** rows `ρ+*(1 - η/3)`, `ρ-*(1 - η/3)`, `(−1, 0)` (the tuple form, since a bare `−1` plots the line `y = −1`). This shows the three roots and the inward dual nudge of length 1/3.
2. **Isometric cube star:** the star and lattice overlays, plus `%circ(0, 0, 1)` (the unit circle through all six roots).
3. **Infinitesimal neighbourhoods `|z³ + 1| = eps`:** `((x^3 - 3*x*y^2 + 1)^2 + (3*x^2*y - y^3)^2) = eps^2`, `defaultParams: { eps: 0.15 }`. Three small loops around 60°, 180° and 300°.
4. **3-fold symmetry `Re(z³) = c`:** `x^3 - 3*x*y^2 = c`, `defaultParams: { c: 1 }`. Three branches aligned with the 0°/120°/240° cube axes.
5. **Eisenstein unit circle in norm form:** `x^2 + y^2 = 1`, together with the triangular lattice. Optionally add Fermat `x^3 + y^3 = 1`, whose asymptote direction is the 180° ray.

## §5 File plan

| File | Change |
| --- | --- |
| `src/utils/mathGraphCore/pleccativeDual.ts` (new, about 250 lines) | Types, arithmetic, CRT lift and projection, roots table, constant rewrite and folding |
| `src/utils/mathGraphCore/pleccativeDual.test.ts` (new) | Tests from §6. Add it to the `test` script in `package.json`. |
| `src/utils/mathGraphCore/algebra.ts` | Add `'pleccative-dual'` to `AlgebraId` and the registry |
| `src/utils/mathGraphCore/graphCore.ts` | Call the constant rewrite inside `parseWithPiecewise` only when the view flag is set. Turn a fully folded constant row into a point row that carries its `ComplexDual`. |
| `src/utils/mathGraphCore/presets.ts` | Category `pleccative` and the 5 presets |
| `src/utils/catastropheEquationRenderer.ts` | `drawPleccativeOverlay` (star, lattice, ticks), called before the graph rows |
| `src/components/CatastropheEquationsSection.tsx` | View toggle, star and lattice checkboxes, `dualScale` field |
| `src/components/WormholeTab.tsx` | Hold the `pleccativeView` state and pass it to compile and render |

`catastropheEquations.ts` (`AlgebraKind`, the matrix pipeline) and `wormholeShader.ts` are **not touched**. `AlgebraKind` describes 3×3 matrix fields, and graph formulas live in the `AlgebraId` hook, which was designed for exactly this kind of extension. Adding `pleccative-dual` there keeps the change out of the matrix path.

## §6 Tests

1. `cdMul`: `η·η = 0`. `(1 + η)(1 − η) = 1`. `cdPow(ρ+*(1 − η/3), 3)` gives `z = −1`, `w = 1`.
2. `cdInv(z + wη) = 1/z − (w/z²)η`. `z = 0` gives a non-finite result and no throw.
3. CRT round trip: `project6(lift6(c)) = c` for 20 random 6-vectors, within 1e-12. `u⁶ = 1 − 2ε + …` reduces consistently in both forms.
4. Roots table: 6 points on the unit circle. `cubeRootOf === -1` at 60°, 180° and 300°.
5. Rewrite (view on): `ρ+*(1 - η/3)` compiles to a point row at `(0.5, 0.8660)` with dual `(−0.1667, −0.2887)`. `ω^3` folds to 1. `eta` alone folds to dual 1.
6. Rewrite (view off): `ω`, `η` and `rho+` behave exactly as today (free symbols or errors). `2|3` is still 3.
7. Preset 3 with `eps = 0.15`: the real root `−1` lies on the curve, since `|(−1)³ + 1| = 0`. The point just left of it, `(−1.15, 0)`, gives `|z³ + 1| ≈ 0.521`, so it is outside the loop. A contour vertex found by marching squares satisfies `|F| < 1e-3`. With `eps = 0`, the residual is 0 at all three roots.
8. Registry: `getGraphAlgebraOps('pleccative-dual').implemented === true`. `'dual'` still throws.
9. Regression: all 204 existing tests pass, and `tsc --noEmit` and `npm run build` are clean. With the view off, a rendered frame is unchanged.

### 6.1 Worked numeric example (for the read-out and tests)

Take `v = ρ+·(1 − η/3)`, the complex dual root.

- Base: `z = ½ + i√3/2 ≈ (0.5, 0.8660)`.
- Dual: `w = −ρ+/3 ≈ (−0.1667, −0.2887)`, so `|w| = 1/3` and the tick points back toward the origin.
- Cube: `v³ = −1 + η`, so the base is `(−1, 0)` and the dual is `1`. This matches `u³ + 1 = ε`.
- 6D lift: the real dual component is `(a, b) = (0, 0)` when only the complex branch is used. The element `−(1 − δ/3)` has `(a, b) = (−1, 1/3)` and a zero complex component.

## §7 Non-goals

Domain colouring, dual-slope shading of whole regions, a per-row algebra dropdown, matrix-equation algebras, tug-of-war addition, Scene JSON persistence of graph rows (they aren't persisted today), and 3D views of the 4D or 6D space.

## §8 Locked Decisions (Confirmed Dec 23, 2026)

| # | Decision | Locked Choice |
| --- | --- | --- |
| D1 | Target ring | **Full 6D ring `ℝ[u]/((u³+1)²)`** stored in CRT form `ℝ[δ]/(δ²) × ℂ[η]/(η²)` (includes real dual branch at `−1`; 4D complex branch is simply `a = b = 0`). |
| D2 | Dual `ε` visualization | **Tangent arrows/ticks from each base point**, scaled by `dualScale`. |
| D3 | Formula unit syntax | **`ρ+`, `ρ-`, `ω`, `η`** (with typed `rho+`, `rho-`, `eta` aliases), active only when **Pleccative view** is enabled (leaving slider names and infix bitwise `\|` untouched). |
