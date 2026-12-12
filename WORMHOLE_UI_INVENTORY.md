# Wormhole Explorer — Current UI Inventory & Overhaul Plan

> **How to use this document:** Part 1 lists **everything** currently rendered in the Wormhole Explorer interface, grouped by where it lives on screen today. Part 2 is a starter reorganization plan (icon dock + focused drawers + touch-safe numeric inputs). Feel free to cut, rearrange, rename, mark items as `[KEEP]`, `[MERGE]`, `[HIDE]`, or `[DROP]`, add notes, and send it back.
>
> Tags used below: `[SLIDER]` = raw `<input type="range">` (touch-accident prone today), `[DUP]` = duplicated between the Left Sidebar and Multiverse Architect.

---

## Part 1 — Complete Current Inventory (Wormhole Explorer)

### A. Left Control Sidebar (`WormholeTab.tsx`)
Currently a single scrollable `w-80` panel pinned top-left containing **10 sections**:

#### 1. Sidebar Header
- Title: `Wormhole` + count badge (`{N}U · {M}W`)
- Button: `HUD` (toggles top-right `MathTelemetryHud`)
- Button: `Hide` (hides all UI overlays; hotkey `Shift`)

#### 2. Observer Status & Navigation
- Readout: Active universe name (`Observer`)
- Button: `Enter throat` / `Enter nearest` (flies camera into wormhole)
- Button: `Swap side` / `Next univ` (teleports observer to next universe)

#### 3. Multiverse Topology & Render Mode
- Status tag: Active preset badge or `Custom`
- Preset grid (3 buttons): `MULTIVERSE_PRESETS` (`Classic Bridge`, etc.)
- Button: `Multiverse Architect` / `Hide Architect` (opens right slide-over drawer)
- Toggle button: `3D` (toggles 3D wireframe placement cages over wormhole mouths) `[DUP]`
- **Render Mode** segmented buttons (3 options):
  - `Normal` (standard sky grid / HDRI)
  - `Diagnostic` (topological phase tints + `|det J|` caustic fold contours + legend text)
  - `Raw Data` (RGBA float map + channel legend text)
- Conditional alert button: `{N} mouth overlap(s) — click to fix` (opens Architect on offending mouth)

#### 4. Camera Animation & Movie Render
- Header + conditional `Clear` button (clears all keyframes)
- Action buttons: `Add Keyframe`, `Auto Tour`
- Keyframe list (scrollable):
  - Each row: Clickable jump label (`#1`, universe color swatch, ID, `x,y,z`), `Overwrite` (refresh icon), `Move Up`, `Move Down`, `Delete`
- Route summary (when ≥ 2 keyframes): pose count, portal crossings count, route chain label, disconnected-jump warning
- **Interpolation** (3 buttons + formula readout): e.g., Linear / Smoothstep / Cubic
- **Duration (sec)**: numeric input (`0.5–60`, step `0.5`)
- **Format** (2 buttons): `MP4` / `WEBM`
- **Timeline Scrubber** (when ≥ 2 keyframes): time readout + `[SLIDER]` (`0–1`, step `0.002`)
- Transport bar: `Play`/`Pause`, `Loop` toggle, `Render MP4/WEBM`
- Helper note + render status notice banner

#### 5. Keyboard Flight & Controls (Static Cheat Sheet)
- Static reference box listing: `W/S`, `A/D`, `Space/C`, `Q/E`, `H/Z`, `Shift`, plus `R/F` & `Arrows`

#### 6. Quick Universe Sky Cards (`UniverseSource`) `[DUP]`
Shows cards for Universe A & B (in 2-universe scenes), or Active Universe + `"Inspect all N universes & M wormholes in Architect →"` button (in 3+ universe scenes). Each card contains:
- Header: Universe title, lon/lat color dots, `HDRI` badge, summary readout (`cols×rows · Rot` or `EV`)
- Mode toggle (2 buttons): `Grid Pattern` / `Image / HDRI`
- **When `Image / HDRI` + HDR file loaded:**
  - `HDRI Exposure`: `[SLIDER]` (`-4` to `+4`, step `0.1`) + 5 EV preset buttons (`-2`, `-1`, `0`, `+1`, `+2`)
- **When `Grid Pattern`:**
  - Grid Colors: `Longitude` color picker + hex, `Latitude` color picker + hex
  - Grid Color Palettes: 6 dual-swatch quick buttons (sourced from active theme)
  - Grid Density:
    - `Longitude lines`: `-` / value / `+` steppers + `[SLIDER]` (`4–72`, step `2`)
    - `Latitude lines`: `-` / value / `+` steppers + `[SLIDER]` (`2–36`, step `1`)
    - 4 Density Presets (`8×4`, `18×9`, `36×18`, `64×32`)
  - Collapsible **Reference Lines** (`GridLineOverridesEditor`):
    - Quick waypoint toggles: `Front`, `Back`, `Left`, `Right`, `Equator`
    - Axis toggle: `Longitude` / `Latitude`
    - Line index `<select>` + color picker + `Set` button
    - Active overrides list (each row: color picker, axis badge, label, remove `×`) + `Clear all`
- **Image / Sky Rotation** (always shown on card):
  - Button: `Center on Wormhole` (resets yaw & pitch to `0°`)
  - `Horizontal Yaw (Pan)`: `-5°` / value / `+5°` + `[SLIDER]` (`-180°` to `180°`) + 4 presets (`0°`, `-90°`, `+90°`, `180°`)
  - `Vertical Pitch (Tilt)`: `-5°` / value / `+5°` + `[SLIDER]` (`-180°` to `180°`) + 4 presets (`0°`, `-90°`, `+90°`, `180°`)
- **File Upload Footer:**
  - `Upload Image / HDRI` button (`.hdr`, `.exr`, images), filename readout, `Clear` button, error message

#### 7. Quick Throat Geometry Controls (Single-Wormhole Scenes Only) `[DUP]`
- **Throat shape**: `‹` prev button, categorized `<select>` (34 SDF shapes), `›` next button + shape description + light-bending note
- **Shape Dimensions**: conditional `Reset 1:1:1` button + 3 rows:
  - `Width (X)`: `[SLIDER]` (`0.25–3.0`, step `0.05`) + presets (`0.5×`, `1×`, `2×`)
  - `Height (Y)`: `[SLIDER]` (`0.25–3.0`, step `0.05`) + presets (`0.5×`, `1×`, `2×`)
  - `Length (Z)`: `[SLIDER]` (`0.25–3.0`, step `0.05`) + presets (`0.5×`, `1×`, `2×`)
- **Throat Placement**:
  - `Position X`: `[SLIDER]` (`-8` to `8`, step `0.05`)
  - `Position Y`: `[SLIDER]` (`-8` to `8`, step `0.05`)
  - `Position Z`: `[SLIDER]` (`-8` to `8`, step `0.05`)
- **Wormhole radius**: `[SLIDER]` (`0.1–5.0`, step `0.01`) + presets (`0.5`, `1.0`, `2.5`)

#### 8. Raymarcher & Physics
- `Gravity strength` / `All wormholes gravity`: `[SLIDER]` (`0–2`, step `0.01`) + presets (`0`, `0.5`, `1.2`)
- `Max steps`: `[SLIDER]` (`20–150`, step `1`) + presets (`40`, `80`, `140`)
- `Max portal bounces`: `[SLIDER]` (`1–16`, step `1`) + presets (`2`, `6`, `12`)

#### 9. Render Scale / Performance
- `Render scale`: `[SLIDER]` (`35%–100%`, step `5%`) + auto-downscale explanation note

#### 10. Camera Action Buttons & Debug Readout
- Button: `Center Level on Wormhole` (hotkey `H`)
- Button row: `Frame throat`, `Reset` (resets everything)
- Monospace footer readout: `uMouth (x,y,z,r)`, `shape`, `scale`, `g`, `steps`, `bounces` (or multiverse summary)

---

### B. Right Slide-Over Drawer — Multiverse Architect (`MultiverseWorkspaceDrawer.tsx`)
Pinned right (`450px` compact / `780px` expanded):

1. **Header Bar:** Title + `{N}U · {M}W`, `3D Guides` toggle `[DUP]`, `Import` JSON, `Export` JSON, `Expand/Compact`, `Close`
2. **Templates & Creation Bar:** Template presets `[DUP]`, `+ Universe`, `+ Wormhole`, `Connect` (2-click bridge mode)
3. **Banners:** Import/export status notice, clickable mouth overlap warnings
4. **Interactive 2D Topology Graph (SVG):** Draggable universe nodes (with sky color swatches & mouth counts), clickable wormhole edges (and self-loops), `Auto-layout` button
5. **Context-Sensitive Inspector:**
   - **When a Universe is selected:**
     - Name text input, `Visit` (teleport camera), `Delete` universe
     - Sky Environment `[DUP]`: `Grid Pattern` / `Image / HDRI`, Upload/Clear file, `HDRI Exposure` `[SLIDER]`, Longitude/Latitude color pickers + palette swatches, `Longitude Lines` `[SLIDER]`, `Latitude Lines` `[SLIDER]`, `GridLineOverridesEditor`, `Sky Yaw` `[SLIDER]`, `Sky Pitch` `[SLIDER]` + `Reset 0°`
     - List of Wormhole Mouths inside this universe + `Add Bridge` button
   - **When a Wormhole is selected:**
     - Name text input, `Delete` wormhole
     - Shared Throat Geometry `[DUP]`: `‹` / `<select>` / `›`, `Throat Radius` `[SLIDER]`, `Gravity Ratio` `[SLIDER]`, `Width X` / `Height Y` / `Length Z` `[SLIDER]`s + `Reset 1:1:1`
     - Mouth A / Mouth B tabs:
       - Residing Universe `<select>` + `Frame` camera button
       - `Pos X` / `Pos Y` / `Pos Z` `[SLIDER]`s + `Match Mouth A/B`
       - `Yaw (Y)` / `Pitch (X)` / `Roll (Z)` `[SLIDER]`s + `Reset 0°`

---

### C. Floating Viewport Overlays & Corner Controls

1. **Bottom-Left Dock (Always visible unless rendering movie):**
   - **Workspace Mode Switcher** (compact square icon button → upward popover: `Wormhole Explorer` / `Catastrophe Lab`)
   - **Color Palette Switcher** (compact icon + name + 4-swatch strip → upward scrollable popover of 14 photographic palettes with Dark/Light indicator)
2. **Bottom-Center Legend Pill (Explorer, hidden when Architect open or narrow screen):**
   - Universe color swatches (`U1..U6`), keyboard shortcut summary, live `cam x, y, z · Δ clearance`
3. **Top-Right Stack:**
   - **Math Telemetry HUD** (`MathTelemetryHud.tsx`): collapsed `Math HUD` button or expanded card (Governing Law, active universe/camera/clearance, Pinned/Unpinned hexagon cursor toggle, Recenter cursor button, live Jacobian `J` & `det(J)`, ray direction `d̂`)
   - **Offline Movie Render Progress HUD** (only while rendering: format, %, progress bar, frame count, resolution, `Cancel`)
   - **Show UI Pill** (only when UI is hidden via `Shift` / `Hide`)
4. **Bottom-Right Error Toast:** `shaderError` banner (only on WebGL shader error)

---

## Part 2 — Proposed Reorganization Plan (Editable Draft)

### 1. Core Layout Concept: Bottom Icon Dock + Focused Popover Drawers
Instead of one tall scrolling sidebar that covers the left third of the viewport, extend the **compact bottom-left icon switcher** aesthetic into a clean **tool dock** (bottom edge or left rail — pick preference below):
- **Default state:** Full, unobstructed 3D viewport with only the slim icon dock visible (plus optional minimal observer badge).
- **Single-active drawer (or toggleable popovers):** Tapping any dock icon opens just that focused tool panel directly above/beside the icon, leaving the rest of the canvas clear for touch orbit/flight.

### 2. Proposed Icon Dock Breakdown (Wormhole Explorer)

| # | Dock Icon / Tool | Contents (Mapped from Part 1) | Notes / De-duplication |
|---|---|---|---|
| 1 | **Mode** *(existing)* | Switch `Wormhole Explorer` ↔ `Catastrophe Lab` | Keep as-is on far left |
| 2 | **Palette** *(existing)* | 14 photographic color palettes | Keep as-is beside Mode |
| 3 | **Navigate / Camera** | Observer status, `Enter throat`, `Swap side`/`Next univ`, `Center Level (H)`, `Frame throat`, `Reset` | Quick 1-tap actions; great for touchscreen without keyboard |
| 4 | **Throat** | Shape selector (`‹` / dropdown / `›`), Radius, Dimensions (`X/Y/Z`), Placement (`X/Y/Z`) | In multi-wormhole scenes, includes a wormhole picker at top so it still works without opening full Architect |
| 5 | **Sky & Grid** | Universe selector (if >1), Grid vs Image/HDRI, colors & palette swatches, density, Reference Lines, Sky Yaw/Pitch, HDRI exposure | Replaces multiple stacked Universe cards with 1 focused tabbed/switched card |
| 6 | **Multiverse** | Topology presets, `+ Universe`, `+ Wormhole`, `3D Guides` toggle, overlap badge, `Open Full Architect` (2D graph + JSON import/export) | Keeps quick presets 1 tap away; full graph drawer opens on demand |
| 7 | **Animate** | Keyframes list, `Add Keyframe`, `Auto Tour`, Interpolation, Duration, Scrubber, Play/Loop, Render MP4/WEBM | Self-contained studio popover |
| 8 | **Render & Physics** | Render Mode (`Normal` / `Diagnostic` / `Raw Data`), Gravity, Max steps, Max portal bounces, Render scale | Groups all shader/integrator tuning together |
| 9 | **Math HUD** *(toggle)* | Toggles top-right `MathTelemetryHud` | Moves `HUD` button out of old sidebar header into dock |
| 10 | **Help / Keys** *(optional)* | Keyboard & touch gesture reference | Removes static cheat sheet from cluttering main controls |
| 11 | **Hide UI** *(toggle)* | Hides dock & overlays (`Shift`) | Single tap to go fullscreen |

### 3. Touchscreen-Safe Numeric Control (`TouchNumberField`)
To eliminate accidental slider drags on low-res / coarse touchscreens, replace all 20+ raw `<input type="range">` controls (`[SLIDER]` above) with a shared **Combo Value Field** component:
- **Resting state (in drawer):** Compact, scannable row showing `Label` + tappable value readout button (e.g., `1.00 ×` or `+15°`) — **no exposed live range track** while scrolling the panel!
- **Active state (on tap/click):** Expands inline or opens a small anchored popover containing:
  1. Direct numeric text/keypad entry (`inputMode="decimal"`)
  2. Large, touch-friendly slider track (tall hit target, thumb ≥ 28–32px)
  3. Coarse `-` / `+` nudge buttons + quick preset chips (e.g. `0.5×`, `1×`, `2×`)
  4. Optional `Reset` button to default value
- **Benefit:** Scrolling a drawer never accidentally bumps a value, while fine adjustments are actually *easier* on touchscreens once opened.

### 4. Visual Styling Direction (Open — Add Your Notes)
- Current dock buttons use crisp 1px borders + theme-derived surface colors (`--theme-panel`) + subtle hover opacity shift.
- Placeholder for your surface treatment ideas (avoiding standard Apple frosted glassmorphism):
  - *Ideas to consider:* crisp technical/CAD beveled or hairline-grid translucent panels, subtle noise/scanline/dither tint, palette-tinted translucent backing with sharp corner ticks, or solid matte cards with high-contrast accent rules.
  - **Your notes here:** *(TBD)*

### 5. Questions / Decisions for Your Edit Pass
- **Dock placement:** Bottom horizontal bar (extending the existing bottom-left switchers), left vertical icon rail, or split (Mode/Palette bottom-left, tool icons bottom-center)?
- **Multiple drawers vs one at a time:** Should opening a new tool icon close the previous popover (cleaner on touchscreens), or allow pinning 1–2 open?
- **Touch flight controls:** Since you use a touchscreen, should the **Navigate** tool (or an optional on-screen pad) include touch move/strafe/vertical buttons, or is pinch/drag + `Enter throat` / `Frame` enough?
- **Anything to drop or hide?** Mark any controls in Part 1 you rarely use (e.g., bottom-center legend pill, static keyboard cheat sheet, `Raw Data` mode, debug footer string).
