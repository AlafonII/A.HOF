# A.HOF — Code Explanation

> **If you are a Claude Code agent reading this file, you must keep it updated
> automatically as you work — record what you change, what you add, and what
> works.** Update it at the end of every session. Keep it accurate: if you
> change behaviour, change the matching description here in the same session.

A.HOF is a browser sketch (vanilla JS + [p5.js] with the [p5.js-svg] add-on) for
building Aphex‑Twin‑style "free flow" logotypes: you place **circles**, trace a
**line** that shrink‑wraps around them into a smooth gooey/metaball shape, then
refine it. It runs as a static site — open `index.html` (served over HTTP, e.g.
`python3 -m http.server`).

---

## Files

| File | Role |
|------|------|
| `index.html` | Markup: left tool palette, top context bar + export button, the right‑hand control panel (now **collapsible `<details>` panels** for progressive disclosure), and the canvas mount (`#canvas`). Loads p5, then `utility.js`, `classes.js`, `main.js`, then p5.js‑svg. |
| `styles.css` | All styling. Layout grid, panels, **collapsible panels**, **layers list**, selects, sliders, tool palette, context bar, export panel, animation drop‑up, tooltips. |
| `utility.js` | Pure helpers: colour conversions, `distSq`, `pointInPolygon`, `loopWrapsAnyPole`, grid math (`calculateGridParameters`), outline resampling/centroid/rotation used by the morph engine, easing, `setLineDash`. |
| `classes.js` | The simulation classes: `SpringJoint`, `Rope`, `Pole`, plus `drawClosedShape`. |
| `main.js` | Everything else: global state, the p5 `setup`/`draw` loop, tools & interaction, contextual bar, grid/pegs, animation/morph engine, export (SVG/GIF/video), project save/load, background image, tooltips. |

---

## Core data model

- **`Pole`** (`classes.js`) — a circle. `pos`, `radius`, `isEnabled`, and
  `assignedRopeUid` (see *Per‑stroke engine* below; normally `null`).
- **`SpringJoint`** — a point mass on a rope, connected to its neighbours by
  springs; integrates velocity with damping.
- **`Rope`** — a closed loop of joints (the traced line). Has a stable `uid`
  (survives reindexing/undo/save), `color`, `inverted` (cut‑out), `strokeW`,
  plus the depth/layering fields: **`opacity`** (0–1, per‑shape), **`layerId`**
  (which layer it lives on), and **`frozen`** (a static snapshot the physics
  solver skips — used for depth‑grid copies). `draw(g, layerAlpha)` multiplies
  per‑shape opacity by the owning layer's opacity.
  - `updatePhysics(poles, bounds)` — spring resolve + integrate, then push any
    joint that is inside an **assigned** pole out to that pole's surface
    (removing only the inward velocity component — a clean inelastic stop). This
    is the shrink‑wrap.
  - `smoothOutline(poles)` — one gentle neighbour‑averaging pass per frame that
    de‑kinks the spans crossing open space while leaving joints that touch a
    circle (keeps the wrap tight) and any pinned/dragged joint untouched.
  - `draw`, `getOutline`, `centroid`.
- **Frames** — `frames` is an array of boards `{poles, ropes}`; `poles`/`ropes`
  always point at the current board's arrays. Animation morphs between boards.
- **Undo/redo** — `undoStack`/`redoStack` of deep‑copied `{ropes, poles}`
  snapshots (`saveState`, `saveStateIfCalm` waits for motion to settle).

## The draw loop (`main.js draw()`)

Two paths:
- **Playback** (`animation.playing`): paints `currentColors.bgMain`, paints the
  morph (layer‑ordered, per‑shape opacity + blend via `paintShapes`), returns.
  It does **not** draw the grid or the background image — so neither appears in
  GIF/video capture.
- **Editing**: `background(bgMain)` → `drawBackgroundImage()` → grid →
  `updatePhysics` (substeps + `smoothOutline`, **skips `frozen` ropes**) →
  poles → ropes (**layer by layer** via `drawRopes`) → assignment overlay →
  align guides → circle ghost → marquee → trashcan → UI text → context bar.

### Depth, layering, transparency (added this session)
- **Layers** are GLOBAL (shared across boards), z‑ordered by their index in
  `layers` (0 = back, last = front). Each layer has `opacity`, `blend`
  (`"normal"` | `"multiply"`) and `visible`. Every `Rope` carries a `layerId`.
  `drawRopes` iterates layers back‑to‑front, sets `blendMode(MULTIPLY|BLEND)`
  for the layer, draws its ropes with `rope.draw(window, layer.opacity)`, then
  resets `blendMode(BLEND)`. Helpers: `makeLayer`, `addLayer`, `deleteLayer`
  (orphans fall back to the back layer), `moveLayer`, `getLayer`, `ensureLayers`.
- **Transparency / colour blending**: shapes render in their **true colour** in
  every mode now (the old `pole_adjust` grey‑dim was removed so you can see the
  composition while editing). Alpha is `opacity × layerAlpha` in **0–1** units —
  the old `alpha * 255` clamped to opaque under the HSB `colorMode(...,1.0)`, so
  it was a no‑op that hid all transparency. Overlapping translucent shapes blend
  into new colours (alpha‑over), and a **Multiply** layer darken‑blends them
  (yellow + blue → green), matching the colour reference.
- **Depth grids** (`buildDepthGrid`): takes the live (non‑frozen) shapes as the
  bright front, then stacks `depthGrid.steps` darker, offset, rotated **frozen**
  copies into new layers **behind** it, each step lerped toward `bgMain` by
  `falloff` — the brightness‑falloff depth fake of the B&W reference.
  `clearDepthGrid` removes all frozen copies and their now‑empty depth layers.
- **Background & grid**: `setBackgroundColor` updates `currentColors.bgMain` and
  `updateGuideColor` (contrast‑aware `currentColors.guide` used for the snap grid
  and pole/cross guides, so they stay legible on any background). `setGridSpacing`
  drives `gridSettings.cellSize` (tighter grid → more isolated shapes).
- **Persistence**: project files are **version 2** — they store `layers`,
  `activeLayerId`, per‑rope `opacity`/`layerId`/`frozen`, plus `bgColor` and
  `gridSpacing`. `loadProject` synthesises a single layer for older (v1) files.
  `deepCopyRope` and `areStatesEqual` carry the new fields so undo/redo and
  duplicate preserve colour/opacity/layer/frozen.

The canvas is sized to its container and kept in sync via a `ResizeObserver`
and `windowResized` (`fitCanvasToContainer`), which fixed a layout‑reflow race
that could leave it mis‑sized.

---

## Tools & interactions

Left palette (creation/navigation only): **Select (v)**, **Circle (c)**,
**Trace line / pen (p)**.

- **Circle tool** — click to drop a circle, drag to set its radius.
  - **Scroll wheel** sizes the *to‑be‑placed* circle: `Ctrl` = ±1 unit (fine),
    snap‑grid on = ±1 grid unit (radius stays grid‑aligned), else smooth.
  - **Deactivates over a selectable** (circle, line point, or outline): the
    ghost hides and a click falls back to select — so it never drops a circle
    behind an existing object.
- **Select tool** — grab a line point to reshape (pins a small span so a region
  follows the cursor); click a circle to select/move; marquee on empty space.
  - **Scroll** resizes selected circle(s) (same Ctrl/grid stepping).
  - **Alt+drag** a circle duplicates it (same size) and drags the copy.
  - **Ctrl while moving** shows Illustrator‑style smart guides and snaps the
    circle's centre to align H/V with another circle.
- **Pen / trace tool** — drag to trace a path that becomes a shrink‑wrapping
  line. A line that wraps **no** circle is discarded (no stray squiggles,
  via `loopWrapsAnyPole`). Hovering an **existing line's outline** lets you grab
  and drag it (shared `beginJointDrag`), e.g. to pull it over another circle.
- **Delete a line** — drag any of its points into the **bottom‑left** trashcan
  target (shown whenever a point is being dragged).
- Keyboard: `n` negative, `b` boost, arrows nudge a selected line, `del`
  removes the selection, `w` wireframe, `g` grid, `z`/`y` undo/redo,
  `[`/`]` switch boards, `space` play/stop.

### Contextual top bar
Rebuilds only when the selection signature changes. Shows: one circle →
`r / x / y / snap`; two circles → exact **angle** + **distance** entry (places
the 2nd circle relative to the 1st; mode‑independent `Math` trig); a line →
hint text; otherwise the active tool's hint.

### Grid & pegs
`grid-toggle` shows the reference grid and enables snapping (`snapPoint`).
`snapToGrid` is the unconditional snap used by **fill peg grid**, so generated
peg **centres land exactly on grid intersections**.

---

## Other features

- **Background reference image** (`bgImage`, panel "Background") — upload an
  image to trace over; **move/resize** mode (toggle) lets you drag it on the
  canvas and scroll to resize, with optional **snap to grid**; **opacity** and
  **scale** sliders. Drawn only in the editing path, and the SVG export only
  renders ropes, so it can **never** appear in SVG/GIF/video output.
- **Animation** — pinned drop‑up bar at the bottom of the panel (always
  reachable, opens upward). Add/duplicate/remove boards, play, morph time, loop.
  The morph engine pairs shapes between boards by centroid/kind and interpolates
  resampled outlines.
- **Export** (top‑right button → panel): **SVG** (static; forces a clean
  full‑colour render), **animated GIF** (via p5 `saveGif`), **video** (.webm via
  `MediaRecorder`). The leftover p5 "Downloading your GIF" notice is swept from
  the DOM after export.
- **Project save/load** — `serializeProject`/`loadProject` write/read a `.json`
  with all boards (circles incl. assignment, ropes incl. uid/points/colour/
  inverted) plus settings.
- **Tooltips** — one delayed (~450ms) floating tooltip for every control with a
  `data-tip` (`initTooltips`); panel tips are assigned by id, tool buttons carry
  their own.

### Per‑stroke wrap engine (dormant)
`Rope.uid` + `Pole.assignedRopeUid` + the physics filter let a circle bend only
one specific stroke. The authoring UI (the old "Assign" tool) was **removed** on
request, so every circle is unassigned and affects all strokes (the original
behaviour). The engine and its save/load are kept so loaded projects with
assignments still render; do not remove it without asking.

---

## Layout
CSS grid: canvas on the **left** (main area), a control panel on the **right**
(ordered via `order`, so the DOM is unchanged). The panel scrolls internally;
the Animation bar is pinned to its bottom and opens upward.

### UI simplification (progressive disclosure)
The panel no longer exposes everything at once. **Shape** (colour, opacity,
layer, negative, boost) and **Layers** stay open as the controls you reach for
most; **Depth grid**, **Background & grid**, **Style**, **Reference image** and
**Project** are collapsible `<details class="collapsible">` sections, collapsed
by default. The contextual top bar still shows selection‑specific fields. All
prior functionality is kept — just tucked behind disclosure. The **Layers**
panel (`rebuildLayerPanel`) renders one row per layer (front at the top) with
visibility, name (click = make active, double‑click = rename), opacity, blend
mode, reorder ▲▼ and delete; `syncShapeControls`/`populateShapeLayerSelect`
mirror the selected shape into the Shape panel.

## Known‑working (verified, headless browser)
Layers (add/reorder/visibility/opacity/blend); per‑shape opacity (slider mirrors
selection); **Multiply** blend produces new overlap colours (yellow+blue→green);
depth grid build/clear (1 shape → N stacked frozen copies fading to bg);
adjustable background colour with contrast‑aware guides; grid‑spacing slider;
v2 project serialize/load round‑trip; undo/redo across the new fields; SVG export
(layer‑ordered, background filled); collapsible panels render and toggle.

### Earlier (still verified)
Tool palette (3 tools, no Assign); circle scroll‑resize (incl. grid stepping);
Alt‑duplicate; Ctrl smart‑align (snaps + guides); circle‑tool deactivation over
selectables; stray‑squiggle discard; bottom‑left trashcan delete; pen grabbing
an outline; smooth spike‑free wrap; peg centres on grid (0px error); background
image render + move/resize/opacity + **excluded from SVG**; GIF‑notice sweep;
tooltips on tools and panel controls; save/load round‑trip; canvas auto‑fit.

## Conventions
- Match the surrounding comment density and naming when editing.
- After implementing, **commit in logical chunks** (one feature per commit),
  and **update this file**.
- p5 runs in `angleMode(DEGREES)` and HSB colour — use `Math.*` for
  mode‑independent trig.

[p5.js]: https://p5js.org
[p5.js-svg]: https://github.com/zenozeng/p5.js-svg
