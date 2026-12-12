# Wormhole Explorer — UI Implementation Spec

> **How to use this document:** This is the implementation spec for refactoring the Wormhole Explorer UI. Part 1 is the current inventory. Part 2 is what to build. **Decisions are in Part 2, Section 5.** Ship the work in the phases in Section 8. Every Part 1 subsection must land on exactly one row of the appendix matrix.
>
> Tags: `[SLIDER]` raw `<input type="range">` (touch-accident prone). `[DUP]` same concern implemented in both the left sidebar and the Multiverse Architect. `[KEEP]` stays in the product, at the matrix destination. `[MERGE]` copies become one implementation (a shared component may still render in more than one place). `[HIDE]` stays in the product, out of the default chrome. `[DROP]` remove from the UI.

---

## Part 1 — Complete Current Inventory (Wormhole Explorer)

### A. Left Control Sidebar (`WormholeTab.tsx`)

Single scrollable `w-80` panel, pinned top-left (`left-4 top-4`, `max-h-[calc(100%-5.5rem)]`). Hidden when the UI overlay is off or a movie is rendering. **10 sections:**

#### 1. Sidebar Header
- Title: `Wormhole` + count badge (`{N}U · {M}W`)
- Button: `HUD` (toggles top-right `MathTelemetryHud`)
- Button: `Hide` (hotkey `Shift`). Hides the sidebar, the legend pill, and the Math HUD. Does **not** hide the bottom-left Mode / Palette dock (C1). A movie render hides that dock as well.

#### 2. Observer Status & Navigation
- Readout: `Observer` + active universe name (fallback `Universe A`)
- Button: `Enter throat` / `Enter nearest` (one wormhole vs several). Disabled when there are zero wormholes.
- Button: `Swap side` / `Next univ` (label is `Next univ` when there are more than 2 universes). Disabled when there is only one universe.

#### 3. Multiverse Topology & Render Mode
- Status tag: active preset badge, or `Custom`
- Preset grid (3 buttons) from `MULTIVERSE_PRESETS`: `Classic` (`2U · 1W`), `Trinity` (`3U · 3W`), `Portal Hall` (`2U · 2W`)
- Button: `Multiverse Architect` / `Hide Architect`
- Toggle: `3D` (translucent wireframe cages over mouths) `[DUP]`
- **Render Mode** (3 buttons):
  - `Normal` — sky grid / HDRI
  - `Diagnostic` — phase tints + `|det J|` fold contours. Legend: `Flat tints = (universe, crossings) · Gold/white = caustic folds (det J = 0)`
  - `Raw Data` — RGBA float map. Legend: `R: u · G: v · B: uIdx + xings/max (-1 cap) · A: foldMetric`
- Alert button, only when overlaps exist: `{N} mouth overlap(s) — click to fix` (opens Architect on the first offending mouth)

#### 4. Camera Animation & Movie Render
- Header `Camera Animation` + `Clear` (only when a keyframe exists)
- `Add Keyframe`, `Auto Tour`
- Empty copy when there are 0 keyframes; second-pose copy when there is 1
- Keyframe list (scrollable, max height 40): jump row (`#N`, universe swatch, universe id, `x,y,z`), icon `Overwrite`, `Move Up`, `Move Down`, `Delete`
- Route summary when ≥ 2 keyframes: pose count, portal crossings, route chain, disconnected-jump warning
- **Interpolation** (3 buttons + formula): `LERP` (`u(t) = t`), `Smoothstep` (`u(t) = 3t² − 2t³`), `Exp Decay` (`u(t) = (1 − e⁻⁵ᵗ) / (1 − e⁻⁵)`)
- **Duration (sec)**: `<input type="number">` (`0.5–60`, step `0.5`). Not a slider.
- **Format**: `MP4` / `WEBM`
- **Timeline** when ≥ 2 keyframes: elapsed / percent / duration + `[SLIDER]` (`0–1`, step `0.002`)
- Transport: `Play` / `Pause`, icon-only loop (`Repeat`, no text label), `Render {MP4|WEBM}`
- Helper note (frame count at 30fps, UI and 3D guides excluded) + success/error notice banner

#### 5. Keyboard Flight & Controls (Static Cheat Sheet)
- Heading `Keyboard Flight & Controls` + `6-DOF` badge
- `W/S` forward/back, `A/D` strafe, `Space/C` up/down, `Q/E` rotate, `H/Z` center level, `Shift` hide/show UI
- Footer: `R/F` up/down, `Arrows`

#### 6. Quick Universe Sky Cards (`UniverseSource`, defined in `WormholeTab.tsx`) `[DUP]`
- 1–2 universes: one card each. 3+ universes: active universe only, plus `Inspect all {N} universes & {M} wormholes in Architect →`
- Header: name, longitude + latitude color dots, `HDRI` badge when an HDR file is loaded, detail readout:
  - Grid: `{cols}×{rows} · Rot {yaw}°`
  - HDR loaded: `HDRI · {EV} EV`
  - Otherwise: `Rot {yaw}°`
- Mode: `Grid Pattern` / `Image / HDRI`
- **Image / HDRI + HDR file loaded:**
  - `HDRI Exposure` `[SLIDER]` (`-4–+4`, step `0.1`) + presets `-2 -1 0 +1 +2` + `ACES Filmic` label
- **Grid Pattern:**
  - `Longitude` / `Latitude` color pickers + hex
  - 6 dual-swatch palette buttons from `activeTheme.wormhole.gridPresets` (hardcoded fallback `PALETTES`: Red/Blue, Cyan/Magenta, Emerald, Solar, Violet, Mono — Architect fallback differs, see B5)
  - Density:
    - `Longitude lines`: `-` / value / `+` + `[SLIDER]` (`4–72`, step `2`)
    - `Latitude lines`: `-` / value / `+` + `[SLIDER]` (`2–36`, step `1`)
    - Presets `8×4`, `18×9`, `36×18`, `64×32`
  - Collapsible **Reference Lines** (`GridLineOverridesEditor`):
    - Waypoints: `Front`, `Back`, `Left` and `Right` only when `cols ≥ 4` and the index is distinct, `Equator` (label `Lat #N` when `rows` is odd)
    - Axis buttons: `Longitude (0–N)` / `Latitude (1–M)`
    - Line `<select>` + color picker + `Set`
    - Active overrides (color, axis badge, label, `×`). `Clear all` only when there are 2+ overrides. Out-of-range lines show `(hidden)`
- **Image / Sky Rotation** (always on the card):
  - `Center on Wormhole` (yaw 0°, pitch 0°)
  - `Horizontal Yaw (Pan)`: `-` / value / `+` (5° per click) + `[SLIDER]` (`-180°–180°`, step `1`) + presets `Center (0°)`, `Left (-90°)`, `Right (+90°)`, `Back (180°)`
  - `Vertical Pitch (Tilt)`: `-` / value / `+` (5° per click) + `[SLIDER]` (`-180°–180°`, step `1`) + presets `Level (0°)`, `Down (-90°)`, `Up (+90°)`, `Flip (180°)`
- **Footer:** `Upload Image / HDRI` (accept `image/*,.hdr,.exr,.pic,.rgbe`), filename or placeholder, `Clear`, error line

#### 7. Quick Throat Geometry (only when `wormholes.length === 1`) `[DUP]`
- Shape: `‹` / categorized `<select>` (34 shapes, ids `0–33`, 5 categories) / `›`, plus the shape `title` and a static light-bending note. Counter `{n}/{34}`
- **Shape Dimensions:** `Reset 1:1:1` only when scale ≠ 1. Three `[SLIDER]` rows (`0.25–3`, step `0.05`) — `Width (X)`, `Height (Y)`, `Length (Z)` — presets `0.5×`, `1×`, `2×`
- **Throat Placement** `[SLIDER]` `Position X/Y/Z` (`-8–8`, step `0.05`). Writes mouth A. When the mouths are in different universes, that axis is copied onto mouth B.
- **Wormhole radius** `[SLIDER]` (`0.1–5`, step `0.01`) + presets `0.5`, `1.0`, `2.5`

#### 8. Raymarcher & Physics
- `Gravity strength` / `All wormholes gravity` `[SLIDER]` (`0–2`, step `0.01`) + presets `0`, `0.5`, `1.2`. Sets every wormhole's `gravityRatio`. Omitted when there are zero wormholes. Displays the average.
- `Max steps` `[SLIDER]` (`20–150`, step `1`) + presets `40`, `80`, `140`
- `Max portal bounces` `[SLIDER]` (`1–16`, step `1`) + presets `2`, `6`, `12`

#### 9. Render Scale / Performance
- `Render scale` `[SLIDER]` (`35%–100%`, step `5%`)
- Note: auto-drops to 35% under ~3 fps. Pixel ratio capped at 1.5 and tapers at low scale.

#### 10. Camera Action Buttons & Debug Readout
- `Center Level on Wormhole` (hotkey `H`; `Z` does the same). Calls `centerWormholeDirectly`: level with the mouth cluster, camera stays on its current Z side.
- `Frame throat` — calls `frameWormhole`: slightly above the cluster, approached from −Z. Different pose from Center Level.
- `Reset` — calls `resetAll`: stops playback, clears keyframes and skies, rebuilds the `Classic` preset, selects universe A, restores steps / bounces / render scale, returns the observer to universe A, then `centerWormholeDirectly`. Does not reset palette, render mode, or Math HUD open state.
- Monospace footer: single wormhole → `uMouth (x,y,z,r)`, shape, scale, `g`, steps, bounces. Otherwise → `{N}U · {M}W`, active universe, steps, bounces.

---

### B. Right Slide-Over — Multiverse Architect (`MultiverseWorkspaceDrawer.tsx`)

Pinned right, `top-4 bottom-4`. Compact `min(450px, 100%-2rem)`, expanded `min(780px, 100%-2rem)`.

1. **Header:** `Multiverse Architect` + spelled-out `{N} Universes · {M} Wormholes`. `3D Guides` toggle `[DUP]`. `Import` / `Export` JSON (text labels hidden below `sm`; icons stay). `Expand` / `Compact` (hidden below `sm`). `Close`.
2. **Templates & creation:** `Templates` presets `[DUP]` (`Classic`, `Trinity`, `Portal Hall`), `+ Universe`, `+ Wormhole`, `Connect` (label becomes `Click Target…` while a source universe is armed; second click on a node, including the same node, bridges a wormhole).
3. **Banners:** import/export notice (dismissable). Overlap banner with up to 4 jump buttons (selects that mouth and teleports).
4. **Topology graph (SVG):** draggable universe nodes (sky swatches, mouth counts), clickable wormhole edges and self-loops, `Auto-layout`. Edge click selects the wormhole with `end: 'A'`.
5. **Inspector** (current `WorkspaceSelection`: `{ kind: 'universe', id }` | `{ kind: 'wormhole', id, end: 'A' | 'B' }` | `null`):
   - **Universe:** name input (max 48), `Visit`, icon-only `Delete` (disabled at 1 universe). Sky Environment `[DUP]`: `Grid Pattern` / `Image / HDRI`, upload (`Upload .hdr / .exr / Image`, same accept list as A6) / `Clear` / error, `HDRI Exposure (ACES Filmic)` `[SLIDER]` (`-4–+4`, step `0.1`, no EV preset chips), longitude/latitude pickers + 6 theme swatches (fallback `GRID_PALETTES`: Red/Blue, Cyan/Magenta, Amber/Emerald, Violet/Sky, Coral/Gold, Mono), `Longitude Lines` `[SLIDER]` (`4–72`, step `2`) and `Latitude Lines` `[SLIDER]` (`2–36`, step `1`) with no steppers and no density presets, `GridLineOverridesEditor`, `Sky Yaw` / `Sky Pitch` `[SLIDER]` (`-180–180`, step `1`) + `Reset 0°` (no ±5° nudge, no named presets). Mouth list in this universe + `Add Bridge`.
   - **Wormhole:** name input (max 48), labeled `Delete`. Shared Throat Geometry `[DUP]`: `‹` / `<select>` / `›`, shape `title`, `Throat Radius` `[SLIDER]` (`0.15–4.5`, step `0.05`, no presets), `Gravity Ratio` `[SLIDER]` (`0–2`, step `0.02`, this wormhole only), `Width X` / `Height Y` / `Length Z` `[SLIDER]` (`0.25–3`, step `0.05`) + `Reset 1:1:1` always shown. Mouth A / B tabs. Residing-universe `<select>` (partner universe tagged `Same-universe shortcut`) + `Frame`. `Pos X/Y/Z` `[SLIDER]` (`-10–10`, step `0.05`) + `Match Mouth A/B` (copies position and quaternion; only when the mouths are in different universes). `Yaw (Y)` `[SLIDER]` (`-180–180`), `Pitch (X)` `[SLIDER]` (`-89–89`), `Roll (Z)` `[SLIDER]` (`-180–180`), step `1`, + `Reset 0°`.

---

### C. Floating Viewport Overlays

1. **Bottom-left dock** (hidden only while a movie renders; **stays up** when `Shift` / `Hide` hides the sidebar):
   - **Mode** — square icon, upward popover: `Wormhole Explorer` / `Catastrophe Lab`
   - **Palette** — icon + name (name hidden below `sm`) + 4-swatch strip, upward scrollable popover of 14 photographic palettes, each with a Dark/Light mark
   - In Catastrophe Lab the same dock gains an isometric-layers toggle (out of Explorer scope; the shell is shared)
2. **Bottom-center legend pill** (Explorer only; hidden when Architect is open, below the `sm` breakpoint, or the UI overlay is off):
   - Up to 6 universes, each with longitude + latitude swatches and its id (`A`, `B`, …), then `+N`. Not `U1..U6`
   - Shortcut line: `WASD` move, `Space/C` up/down, `Q/E` turn, `H` center, `Shift` UI
   - `cam x, y, z · Δ clearance`
3. **Top-right corner** — three overlays share the corner and do not show together:
   - **Math HUD** (`MathTelemetryHud.tsx`), while the UI is visible and no movie is rendering. Collapsed: `Math HUD` button. Expanded: `3D EXPLORER` badge, Governing Law (`v̇ = −c² r (γ/d)² n̂ · R_z throat gluing`), active universe, `{N}U · {M}W`, camera, `Δ` clearance, `Pinned` / `Unpinned`, icon-only recenter (crosshair), sample coordinates, Jacobian `J`, `det(J)` with status `INVERTED` / `FOLD` / `FLAT`, ray direction `d̂`
   - **Movie progress HUD**, only while rendering (format, %, bar, frame count, resolution, `Cancel`). Math HUD unmounts for the duration
   - **Show UI** pill (`Show UI` + `Shift`), only when the overlay is hidden and no movie is rendering
4. **Bottom-right shader banner** (`shaderError`, `bottom-16 right-4`), only on a WebGL shader error

---

## Part 2 — Implementation Spec

### Core Principles

1. **Single source of truth per concern.** Every `[DUP]` item is built once and rendered in more than one place. No copied logic. Exception: the `3D` / `3D Guides` pair becomes one control (see Decisions and the cuts table).
2. **Shared selection model.** One `selection` state (`{ type: 'universe' | 'wormhole' | 'mouth', id }`). Tapping a mouth in the 3D view, a graph node, or a picker in a panel all write the same selection. Throat and Sky panels read from it.
   - Migrate `workspaceSelection` / `WorkspaceSelection` (`WormholeTab.tsx`, `MultiverseWorkspaceDrawer.tsx`). Rename `kind` → `type`. `null` stays legal.
   - `mouth` also stores `end: 'A' | 'B'` (already on wormhole selection). `id` is the universe id or the wormhole id.
   - Writers: graph node → `universe`; graph edge → `wormhole` (keep today's `end: 'A'` default); mouth row, mouth tab, overlap jump → `mouth`; 3D cage click → `mouth` (new — cages in `wormholeOverlay3d.ts` are display-only today, and only while `3D Guides` is on); dock pickers → `universe` or `wormhole`.
   - Throat reads: `wormhole` or `mouth` → that wormhole; `universe` → first wormhole with a mouth there, else the only wormhole, else empty; `null` → the only wormhole, else empty until the picker is used.
   - Sky reads: `universe` → that id; `mouth` → that mouth's universe; `wormhole` → mouth A's universe (derived, does not write selection); `null` → the observer's active universe.
3. **Dock is a shared shell.** Catastrophe Lab uses the same `Dock` (new) with its own tool list. Mode and Palette stay in the system cluster in both modes.
4. **Viewport first.** Default state shows only the dock, the observer badge, and any enabled HUD.
5. **Touch safe.** No raw `<input type="range">` exposed in a scrolling panel.

Default chrome that satisfies rule 4: bottom-center dock, top-left observer badge (with the universe color chip), system cluster beside the badge, Math HUD only when enabled. Popovers, the Architect drawer, the Animate bar, and virtual sticks are closed.

### 1. Layout

- Horizontal dock, bottom-center. Popovers open upward.
- One `DockPopover` (new) at a time. The Architect drawer and the Animate bar may stay open with it.
- Sidebar (`w-80`) is removed in Phase 3, after its controls have moved. Do not delete a section until its matrix destination exists.

### 2. Dock

Max 7 icons, sized to fit ~380px at touch size. This pass uses 6.

| Icon/Tool | Contents | Part 1 sources | Notes |
|---|---|---|---|
| **Navigate** | Observer status. `Enter throat` / `Enter nearest`. `Swap side` / `Next univ`. `Center Level (H)`. `Frame throat`. `Reset camera` (new). Virtual-sticks toggle (new, off by default). | A2, A10 | Same disabled rules as A2. `Reset camera` does not call `resetAll`. Pose: see Unresolved. |
| **Throat** | Wormhole picker, only if more than one wormhole. Shape `‹` / select / `›`. Radius. Width / Height / Length with a link-lock for uniform scale. `Advanced` collapse: Placement X/Y/Z. | A7, B5 wormhole inspector | Renders `ThroatPanel` (new). Picker writes `selection`. |
| **Sky** | Universe picker, only if more than one universe. Grid vs Image/HDRI. HDRI exposure + upload. Grid colors, palettes, density. Sky yaw and pitch. `Advanced` collapse: Reference Lines. | A6, B5 universe inspector | Renders `SkyPanel` (new). Picker writes `selection`. |
| **Multiverse** | Topology presets. `+ Universe`. `+ Wormhole`. `3D Guides` (single copy). Overlap badge + fix link. `Open Architect` / `Hide Architect`. Count line `{N}U · {M}W`. | A3, B1, B2 | Preset control is the same component as the Architect templates bar. |
| **Animate** | Not a popover. Activating the icon opens the Animate bar (Section 3). | A4 | Closes any other popover. |
| **Render** | Render Mode (`Normal` / `Diagnostic` / `Raw Data`, Raw Data last) and the Math HUD toggle at the top. `Advanced` collapse: Gravity (all wormholes), Max steps, Max portal bounces, Render scale, `Reset all` (confirm). | A3 render mode, A8, A9, A1 HUD | Diagnostic and Raw Data legend lines stay under the mode buttons. |

**System cluster** — separate from the dock, top-left, beside the observer badge:

| Control | Contents | Part 1 sources | Notes |
|---|---|---|---|
| Mode | `Wormhole Explorer` / `Catastrophe Lab` | C1 | Existing upward popover. Counts toward the one-popover rule. |
| Palette | 14 palettes, Dark/Light marks, 4-swatch strip | C1 | Same. |
| Help | A5 cheat sheet (`6-DOF` heading, `W/S`, `A/D`, `Space/C`, `Q/E`, `H/Z`, `Shift`, plus `R/F` and arrows) | A5, C2 shortcut line | C2's shortcut line is a subset of A5. |
| Hide UI | Hides dock, popovers, Animate bar, system cluster, observer badge, color chip, and Math HUD. `Shift`. | A1 | Behavior change from today: C1 no longer survives Hide. `Show UI` pill (C3) stays. |

**Observer badge** — top-left, visible whenever the UI is shown:

| Element | Contents | Part 1 sources | Notes |
|---|---|---|---|
| Badge | Active universe name + longitude color swatch. Tap runs `Swap side` / `Next univ` (disabled at one universe). | A2 | Name comes from the observer universe, not from `selection`. |
| Color chip | Up to 6 universes, longitude + latitude swatches, id, then `+N` | C2 | Sits on the badge. Replaces the legend pill. |

### 3. Animate Bar

Animate is not a popover. While its dock icon is active:

- A slim **bottom bar** (above the dock) holds: Play/Pause, Loop, time readout (elapsed, percent, duration), timeline scrubber, `Add Keyframe`, `Render MP4/WEBM`.
- A **popover above the bar** holds: keyframe list (jump, overwrite, move up/down, delete), `Auto Tour`, `Clear`, Interpolation, Duration, Format, route summary, disconnected-jump warning, the empty-state and one-keyframe helper lines, the 30fps helper note, and the success/error notice.
- The scrubber is a tall track on the bar (thumb ≥ 28px). It is not a default `<input type="range">`. `TouchNumberField` (new) is the wrong resting state here — the track stays visible.
- The keyframe popover is the single allowed popover while Animate is active. Opening another tool closes it and deactivates the bar.
- While a movie renders, the bar is replaced by the existing progress HUD (C3). Do not build a second progress UI. Dock stays hidden for the duration, matching today.

### 4. Visual Styling — **TBD**

- Current dock buttons: 1px borders, `--theme-panel`, hover opacity shift.
- **Constraint:** panels must be mostly opaque. Translucent panels become unreadable over bright HDRI skies.
- Suggested direction: matte cards, hairline borders, corner ticks.
- Final surface treatment: **TBD**. Listed under Still open.

### 5. Decisions

| Question | Decision |
|---|---|
| Dock placement | Horizontal dock, bottom-center. Popovers open upward. Mode and Palette move out of the bottom-left into the system cluster (Section 2). |
| Multiple drawers | One popover at a time. The Architect side drawer and the Animate bottom bar may coexist with it. Mode, Palette, Help, and dock tools share that one popover slot. |
| Touch flight | Optional virtual stick pair (move/strafe left, look/vertical right) in the bottom corners, toggled from Navigate. Off by default. Hidden when the UI is hidden or a movie is rendering. Must not cover the dock. |
| Drop or hide | See Section 7. |
| `3D` / `3D Guides` | One control, in the Multiverse panel. Remove the Architect header copy. |
| Presets, Sky, Throat | One component each. Presets render in the Multiverse popover and the Architect templates bar. `SkyPanel` renders in the Sky popover and the universe inspector. `ThroatPanel` renders in the Throat popover and the wormhole inspector. |
| Color key | Chip on the observer badge (same 6 + `+N` cap as C2). |
| `Reset all` | Render → Advanced, confirm dialog. Confirmed action is today's `resetAll`. Dialog states that it restores the Classic preset, clears keyframes and skies, and restores steps, bounces, and render scale. |
| Gravity scope | Render → Advanced sets every wormhole (today's A8). Architect inspector keeps a per-wormhole Gravity Ratio (today's B5). Same min/max (`0–2`); both use step `0.01`. Presets `0`, `0.5`, `1.2` on the Render control only. |
| Shared numeric ranges | Radius `0.1–5`, step `0.01`, presets `0.5` / `1.0` / `2.5` (widen B5's `0.15–4.5` / `0.05`). Scale `0.25–3`, step `0.05`, presets `0.5×` / `1×` / `2×`. Dock placement and per-mouth position both `-10–10`, step `0.05` (widen A7's `-8–8`). Dock placement still mirrors mouth B when the universes differ. Pitch stays `-89–89`. Yaw and roll `-180–180`. |
| Grid palettes | `activeTheme.wormhole.gridPresets` only. Delete the `PALETTES` and `GRID_PALETTES` fallbacks. |
| Link-lock | Default unlocked. Locked: one edit scales Width, Height, and Length by the same factor. `Reset 1:1:1` remains. |

### 6. Shared Components

`TouchNumberField` replaces `SliderRow` (`WormholeTab.tsx`), `NumericSlider` (`MultiverseWorkspaceDrawer.tsx`), and the raw ranges in `UniverseSource` (exposure, density, yaw, pitch). One slider primitive. The timeline scrubber is the exception: Phase 1 may swap it in place, and Phase 4 puts a persistent tall track on the Animate bar (Section 3).

#### `TouchNumberField` (new)

Already planned. Not in the repo.

| | |
|---|---|
| Purpose | One numeric value. Scrolling a panel must not change it. |
| Props | `label`, `value`, `min`, `max`, `step`, `onChange(value)`, optional `display`, `presets: { label, value }[]`, `resetValue`, `disabled`, `suffix` |
| States | **Resting:** label + tappable value. **Active:** inline or anchored popover. **Dragging:** reports drag start/end so the parent popover can fade. |

Active popover contains: numeric entry (`inputMode="decimal"`), a tall slider (thumb ≥ 28px), `-` / `+` nudge, presets, Reset when `resetValue` is set.

- [ ] Resting row has no range track.
- [ ] Wheel and touch-scroll over a resting row do not change `value`.
- [ ] Commit clamps to `[min, max]` on the `step` grid.
- [ ] Presets and Reset call `onChange` once.
- [ ] Drag start/end fire so Section 3 / Dock fade can hook them.
- [ ] Usable at the sidebar's current type size before any layout move (Phase 1).

#### `Vec3Field` (new)

| | |
|---|---|
| Purpose | One row of three `TouchNumberField` cells. Replaces the separate X/Y/Z and Yaw/Pitch/Roll slider stacks (~12 rows in A7 + B5). |
| Props | `axisLabels: [string, string, string]`, `values: [number, number, number]`, per-axis or shared `min` / `max` / `step`, `onChange(next)`, optional `presets`, optional row actions `onReset`, `onMatch` (`label` such as `Match Mouth A`) |
| States | Resting row. One cell active at a time (opening a cell closes the others). |

Used for throat placement, mouth position, and mouth rotation.

- [ ] Three cells, one row, each a `TouchNumberField`.
- [ ] `Match` and `Reset` are row actions, present only when the callback is passed.
- [ ] Mouth rotation passes Pitch `min={-89}` `max={89}`.
- [ ] No raw range input in the resting row.

#### `LinkedScaleField` (new)

Thin wrapper over `Vec3Field`: a lock toggle plus `link` behavior. Not a second slider implementation.

| | |
|---|---|
| Purpose | Width / Height / Length. Locked means one edit multiplies all three by the same factor. |
| Props | `values`, `onChange(next)`, `locked`, `onLockedChange`, `onReset` (`Reset 1:1:1`) |
| States | Unlocked (default): each axis edits alone. Locked: the edited axis drives the other two. |

- [ ] Unlocked edit changes one component.
- [ ] Locked edit of an axis at `2` to `4` turns `(2, 1, 1)` into `(4, 2, 2)`, not `(4, 4, 4)`.
- [ ] A zero component stays zero when locked (no divide-by-zero).
- [ ] `Reset 1:1:1` sets `(1, 1, 1)` and does not force the lock on.

#### `Dock` / `DockPopover` / `AnimateBar` (new)

| | |
|---|---|
| `Dock` | Horizontal bar. Props: `tools` (max 7: `id`, `label`, `icon`, `content`), `activeId`, `onActiveChange`. Renders the active tool's popover, except `animate`, which renders `AnimateBar`. Catastrophe Lab passes its own `tools`. |
| `DockPopover` | Upward panel. Capped at ~45% of viewport height. Scrolls inside. One open at a time. While a value drag is active, opacity drops so the 3D view shows through; the active thumb stays visible. |
| `AnimateBar` | Section 3. Props mirror A4 state: keyframes, transport, interpolation, duration, format, scrub, render status. While `renderStatus.active`, render the existing progress HUD in the bar slot. |

- [ ] 6 Explorer tools fit in ~380px at a ≥ 44px hit target.
- [ ] Opening a tool closes the previous popover, including Mode, Palette, and Help.
- [ ] Architect drawer can stay open beside a popover.
- [ ] Animate bar can stay open beside the Architect drawer.
- [ ] Popover body scrolls; the page behind it does not.
- [ ] A drag fades the popover; releasing restores it.
- [ ] Movie render shows one progress HUD, in the bar slot, and hides the dock.

#### `ThroatPanel` (new) and `SkyPanel` (new)

Refactor of the A7 throat block, the B5 throat block, `UniverseSource`, and the B5 sky block. Both are controlled by `selection` (principle 2). Callers own the picker: the dock shows it only when there is more than one wormhole or universe; the Architect inspector does not show a second picker (the graph already selected the node).

`ThroatPanel` props: `wormholeId`, graph read/write, `showPlacement`. Contents: shape prev/select/next, `title`, light-bending note, radius, `LinkedScaleField`, and, when `showPlacement` is set, an `Advanced` collapse with a placement `Vec3Field` (writes mouth A, mirrors that axis onto mouth B when the universes differ). The dock sets `showPlacement`. The inspector leaves it unset so position is edited once, on the mouth tabs.

Per-mouth position, rotation, residing universe, `Frame`, and per-wormhole gravity stay in the inspector, outside the panel, and use `Vec3Field` / `TouchNumberField`.

`SkyPanel` props: `universeId`, sky read/write, upload/clear handlers, `activeTheme`. Contents: mode toggle, HDRI exposure (with the five EV presets), upload row, grid colors, theme palettes, density (steppers + four presets), yaw/pitch (5° nudge, named presets, `Center on Wormhole`), `Advanced` → existing `GridLineOverridesEditor`.

- [ ] Sidebar and Architect import these panels. No second copy of shape, radius, scale, sky mode, exposure, density, or yaw/pitch logic.
- [ ] Changing a value in the dock updates the Architect inspector immediately, and the reverse.
- [ ] Ranges match Section 5 (Shared numeric ranges).
- [ ] Zero wormholes: Throat shows an empty state and no sliders.
- [ ] `GridLineOverridesEditor` is used, not rewritten.
- [ ] After Phase 2, no `[DUP]` sky or throat logic remains.

### 7. Cuts and Changes

| Item | Part 1 ref | Action | Destination or reason |
|---|---|---|---|
| Static keyboard cheat sheet | A5 | `[MERGE]` | Help in the system cluster |
| Debug footer string | A10 | `[MERGE]` | Math HUD, collapsed `Debug` row (shape, scale, `g`, steps, bounces, `uMouth`). Camera and clearance already sit in the Governing Law block |
| Legend pill camera `x,y,z · Δ clearance` | C2 | `[DROP]` | Already in the Math HUD |
| Legend pill universe color key | C2 | `[KEEP]` | Chip on the observer badge |
| Legend shortcut line | C2 | `[MERGE]` | Help (subset of A5) |
| `Reset` beside `Frame throat` | A10 | `[KEEP]` | Split: `Reset camera` in Navigate; `Reset all` under Render → Advanced with a confirm dialog |
| `Raw Data` render mode | A3 | `[KEEP]` | Listed last in Render Mode |
| `3D` toggle and `3D Guides` toggle | A3, B1 | `[MERGE]` | One control in the Multiverse panel |
| Quick Universe Sky Cards and Architect Sky Environment | A6, B5 | `[MERGE]` | `SkyPanel` |
| Quick Throat Geometry and Architect Shared Throat Geometry | A7, B5 | `[MERGE]` | `ThroatPanel` |
| Sidebar title `Wormhole` | A1 | `[DROP]` | Mode switcher already says `Wormhole Explorer` |
| Sidebar count badge `{N}U · {M}W` | A1 | `[MERGE]` | Multiverse panel header. Architect header keeps the spelled-out count |
| `HUD` button | A1 | `[MERGE]` | Render panel, top, beside Render Mode |
| `Hide` | A1 | `[KEEP]` | System cluster. Also hides the system cluster and the dock (change from C1) |
| Per-wormhole `Gravity Ratio` | B5 | `[KEEP]` | Wormhole inspector. Distinct from Render's all-wormholes gravity |
| Import, Export, Expand, Close, `Connect`, graph, `Auto-layout`, name / Visit / Delete / `Add Bridge` / `Frame` | B1–B5 | `[KEEP]` | Stay on the Architect drawer |
| Show UI pill | C3 | `[KEEP]` | Top-right, only while the UI is hidden |
| Shader error banner | C4 | `[KEEP]` | Bottom-right |
| Math HUD card and movie progress HUD | C3 | `[KEEP]` | HUD stays top-right until a render starts; then the existing progress HUD occupies the Animate bar slot |

Nothing in this table is `[HIDE]`. The tag is reserved; this pass does not park a control off the default chrome without a destination.

### 8. Implementation Plan

Each phase ships on its own. Later phases assume the earlier acceptance checks.

#### Phase 1 — Foundations

Build `TouchNumberField`, `Vec3Field`, `LinkedScaleField`, and the `selection` shape. Swap every existing `[SLIDER]` to `TouchNumberField` in place. No layout move yet. Do not mount `Vec3Field` in the sidebar yet (that would change layout).

- [ ] Scrolling the sidebar or the Architect does not change a value.
- [ ] Presets, steppers, and displayed units match Part 1.
- [ ] `workspaceSelection` uses `type`. Existing graph, mouth-list, overlap, and tab writers still select the same object.
- [ ] Unit checks cover clamp/step, link-lock scaling (including a zero axis), and the Throat/Sky read rules.

#### Phase 2 — Dedupe

Extract `ThroatPanel` and `SkyPanel`. Mount them in the sidebar and in the Architect. Presets become one component used in both preset bars. Both `3D` buttons call one setter (the extra button is removed in Phase 3).

- [ ] No forked sky, throat, or preset logic. `[DUP]` on A6, A7, B2 presets, and B5 sky/throat is gone.
- [ ] Architect gains the sidebar's EV presets, density steppers, density presets, and named yaw/pitch presets, because those live in `SkyPanel`.
- [ ] Radius, placement, and gravity ranges match Section 5.
- [ ] Sidebar layout can still scroll; dock does not exist yet.

#### Phase 3 — Dock shell

Build `Dock`, `DockPopover`, the system cluster, and the observer badge. Move Navigate, Throat, Sky, Multiverse, and Render out of the sidebar one at a time. Help opens with the A5 content before the cheat sheet is deleted. Delete the sidebar when it is empty.

- [ ] Default chrome matches principle 4 (dock, badge + color chip, system cluster, HUD only if on).
- [ ] One popover, including Mode, Palette, and Help.
- [ ] `3D Guides` exists only in the Multiverse panel.
- [ ] `Reset all` has the confirm dialog. `Reset camera` is in Navigate and does not call `resetAll`.
- [ ] Sidebar DOM node is gone. Architect drawer still opens.
- [ ] Catastrophe Lab renders `Dock`. Its isometric-layers toggle still works. Further Lab tools are Still open.

#### Phase 4 — Animate bar

Move A4 out of the sidebar (already gone) into `AnimateBar` plus its popover.

- [ ] Transport, scrubber, and render button are on the bar. Keyframe editing, interpolation, duration, format, and warnings are in the popover.
- [ ] Scrubber thumb ≥ 28px and is not a default range input.
- [ ] A running render shows the existing progress HUD in the bar slot and no second progress UI.
- [ ] Play, loop, scrub, add, overwrite, reorder, delete, auto tour, and clear behave as they do today.

#### Phase 5 — Touch extras and polish

Virtual sticks, drag-to-fade, Help pass, and the Section 4 visual pass.

- [ ] Sticks toggle in Navigate, off by default, bottom corners, hidden while the UI is hidden or a movie renders, and they do not cover the dock.
- [ ] Dragging a `TouchNumberField` or the scrubber fades the open popover.
- [ ] Help includes the A5 bindings. No separate legend shortcut line remains.
- [ ] Panels meet the Section 4 opacity constraint once a visual direction is chosen. Until then, do not ship translucent panels over the viewport.

---

## Appendix — Traceability Matrix

One row per Part 1 subsection. Split subsections list every tag in the destination.

| Part 1 | Action | Destination |
|---|---|---|
| A1 Sidebar header | `[MERGE]` | `HUD` → Render top. Count badge → Multiverse panel header. `Hide` → system cluster `[KEEP]`. Title `Wormhole` `[DROP]`. |
| A2 Observer & navigation | `[KEEP]` | Navigate. Name and tap-to-swap also on the observer badge. |
| A3 Topology & render mode | `[KEEP]` | Presets, overlap badge, `Open Architect`, count → Multiverse. Render Mode → Render (`Raw Data` last). `3D` `[MERGE]` with B1 into the Multiverse panel. |
| A4 Camera animation | `[KEEP]` | Animate bar + popover (Section 3). Progress HUD stays the C3 component. |
| A5 Keyboard cheat sheet | `[MERGE]` | Help. |
| A6 Quick sky cards | `[MERGE]` | `SkyPanel`, dock Sky popover and universe inspector. |
| A7 Quick throat | `[MERGE]` | `ThroatPanel`, dock Throat popover and wormhole inspector. Placement mirror behavior kept. |
| A8 Raymarcher & physics | `[KEEP]` | Render → Advanced (all-wormholes gravity, steps, bounces). |
| A9 Render scale | `[KEEP]` | Render → Advanced. |
| A10 Camera buttons & debug | `[KEEP]` | `Center Level`, `Frame throat`, `Reset camera` → Navigate. `Reset all` → Render → Advanced `[KEEP]`. Debug footer `[MERGE]` → Math HUD `Debug` row. |
| B1 Architect header | `[KEEP]` | Stays on the drawer. `3D Guides` `[MERGE]` into the Multiverse control and leaves the header. |
| B2 Templates & creation | `[MERGE]` | Preset buttons: one component, Multiverse popover and this bar. `+ Universe`, `+ Wormhole` also in the Multiverse popover (same handlers). `Connect` stays here. |
| B3 Banners | `[KEEP]` | Stay on the drawer. The sidebar overlap button's job moves to the Multiverse badge (A3). |
| B4 Topology graph | `[KEEP]` | Stays on the drawer. Node and edge clicks write `selection`. |
| B5 Inspector | `[MERGE]` | Sky block → `SkyPanel`. Shared throat (shape, radius, scale) → `ThroatPanel`. Name, Visit, Delete, mouth list, `Add Bridge`, mouth tabs, residing universe, `Frame`, per-mouth position and rotation, per-wormhole gravity `[KEEP]` on the inspector, using `Vec3Field` / `TouchNumberField`. |
| C1 Bottom-left dock | `[KEEP]` | Mode and Palette → system cluster. Catastrophe isometric toggle stays a Lab dock tool. |
| C2 Legend pill | `[KEEP]` | Color key → observer-badge chip. Shortcut line `[MERGE]` → Help. Camera readout `[DROP]`. |
| C3 Top-right corner | `[KEEP]` | Math HUD stays, toggle moves to Render. Progress HUD replaces the Animate bar while rendering. Show UI pill stays for the hidden state. |
| C4 Shader banner | `[KEEP]` | Bottom-right. |

---

## Still open

- **Section 4 visual styling (TBD).** Opacity constraint and the matte-card direction are in Section 4. Corner treatment, type, and motion are not chosen.
- **Catastrophe Lab dock tools.** The Lab reuses `Dock`. The only Lab-specific control on today's bottom-left dock is the isometric-layers toggle. Any further Lab tools are out of this spec.

## Unresolved

- **`Reset camera` pose.** The button is in Navigate and must not call `resetAll` (no graph, keyframe, sky, steps, bounces, or render-scale changes). `Center Level (H)` already calls `centerWormholeDirectly`, and `Frame throat` already calls `frameWormhole`. Which pose `Reset camera` uses, and whether it also returns the observer to universe A, is not decided.
