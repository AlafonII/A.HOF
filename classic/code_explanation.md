> **⚠ Partially out of date (July 2026):** the spring/`SpringJoint` physics described
> below was rebuilt as a position-based elastic relaxation (`Rope.relax` in
> `classes.js`) — same shrink-wrap behaviour, but with no velocities (nothing can
> oscillate) and sleep-when-settled (no idle cost). See the README's "How the wrapping
> works". The layer, morph, export and project-file sections below are still broadly
> accurate.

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
  `updatePhysics` (substeps + `smoothOutline`, **skips `frozen` ropes**) → poles →
  **the shape stack** (native `drawRopesOnly`) → sketch line → assignment overlay →
  align guides → circle ghost → marquee → trashcan → UI text → context bar → live
  layer thumbnails (every 15 frames). Everything draws in plain screen
  coordinates (`mouseX`/`mouseY`) — there is **no view transform**.
- The **live canvas uses the native p5 render** (`drawRopesOnly` with the canvas
  blend modes): sharp and full‑resolution. The vivid linear‑light compositor
  (`paintVivid`) is a software per‑pixel pass used **only for the PNG export**
  (running it live blitted a CSS‑resolution buffer onto a hi‑DPI canvas, which
  blurred the wrap and dropped the fill).

### Canvas controls
- **Pan/zoom of the artboard was removed** — it interfered with the blob/wrap
  logic. The canvas is a fixed 1:1 view; all interaction is in screen space.
- **Scroll wheel** sizes the to‑be‑placed circle (Circle tool) or resizes the
  selected circle(s) (Select tool) — the original behaviour. It never moves or
  scales the artboard.
- **No‑overlap cap** (`capPoleRadius` / `maxUniformPoleRadius`): every way of
  changing a circle's size — scroll resize, the contextual `r` field, dragging /
  placing with the Circle tool, and the all‑circle slider — is capped so a circle
  can never grow into a neighbouring circle **on the same layer** (`r_a + r_b ≤
  distance`). A circle with no same‑layer neighbours still grows to the full max.
- **All‑circle diameter** (`#all-diameter-slider`, Background & grid panel) sets
  the radius of every circle on the board at once, capped to half the smallest
  same‑layer peg spacing so the uniform grid never overlaps.

### Depth, layering, transparency
- **Layers** are GLOBAL (shared across boards), z‑ordered by their index in
  `layers` (0 = back, last = front). Each layer has `opacity`, `blend`
  (`"normal"` | `"multiply"` | `"screen"`), `visible` and an optional `isDepth`
  flag. Every `Rope` carries a `layerId`. `drawRopes` iterates layers
  back‑to‑front, sets `blendMode(blendConst(layer.blend))`, draws its ropes with
  `rope.draw(window, layer.opacity)`, then resets `blendMode(BLEND)`. Helpers:
  `makeLayer`, `addLayer`, `deleteLayer` (orphan ropes **and pegs** fall back to
  the nearest layer), `moveLayer`, `getLayer`, `ensureLayers`, `blendConst`.
- **Adaptive blend default** (`autoBlendForBg`): new layers default to
  **MULTIPLY on a light canvas** (true subtractive overprint: blue+yellow→green,
  yellow+red→orange) and **SCREEN on a dark canvas** (so light shapes stay
  visible — *white‑on‑black multiply would crush to black and vanish*). Each
  layer carries an `autoBlend` flag; while true the blend tracks the background
  brightness (`refreshAutoBlends`, called from `setBackgroundColor`). Picking a
  blend by hand clears the flag. **NORMAL** is straight alpha‑over.
- **Negative = TRUE transparent cut‑out**: an inverted shape `erase()`s
  (destination‑out) instead of painting an opaque background patch, so the hole
  shows through to **whatever is behind it** (lower layers, then the background).
  In the vivid compositor the erase happens inside the layer's own buffer, so the
  hole reveals the layers beneath. The `#canvas` element's CSS background tracks
  `bgMain` (`syncCanvasBg`) so holes read as the background colour, and exports
  carry genuine transparency. `Rope.traceBody(g)` issues the closed‑shape
  geometry with no styling so the fill, erase and selection‑dash passes share it.
- **Transparency**: shapes render in their **true colour**; alpha is
  `opacity × layerAlpha` in **0–1** units.
- **Filled vs wireframe**: in fill mode a shape is a clean solid (translucent)
  blob with **no outline**; the dashed stroke is reserved purely for the
  selection indicator (drawn as a separate overlay pass in vivid mode). Wireframe
  mode strokes the outline at the (max 300) line width.
- **Striped line** (`stripeSettings`, Style panel + `Rope.drawStripedOutline`):
  when "striped line" is on, the **wireframe** outline is drawn as several thin
  parallel "rails" running ALONG the line — copies of the outline offset across
  the line width (by ± multiples of stripe+gap, along each joint's normal), each
  stroked at the stripe width. So the stripes run lengthwise, not as perpendicular
  dashes; use a thicker **line width** to fit more rails. Controls: **stripe
  width** (rail thickness), **gap width**. Only affects wireframe mode (press
  `w`); the solid fill is unchanged. (`index.html` also carries no‑cache meta tags
  + `?v=` script versions so reloads don't serve a stale `classes.js`.)

### Vivid linear‑light blending (`paintVivid`)
Canvas/SVG `multiply` composites in gamma‑encoded sRGB, which **darkens and
muddies** overlaps (red over blue → near‑black). The vivid compositor
(`blendSettings.vivid`, default **on**) instead blends the layer stack in
**linear light**: it renders each visible layer flat into a reusable buffer
(`vivInk`), decodes its pixels to linear RGB (`SRGB2LIN` LUT), applies the
layer's blend there with the W3C blend formula, accumulates straight‑alpha
linear values, then re‑encodes to sRGB (`lin2srgb255`) and blits over the target
with source‑over. It is used by the **PNG export** (over the export bounding
box); the live canvas uses the native blend. Three controls (Colour blending
panel):
- **ink strength** (`inkStrength`, ~0.85) — treats multiply/screen fills as
  translucent printing ink so heavy overlaps stay luminous instead of crushing.
- **shadow lift** (`shadowFloor`) — a floor on the composited result so the
  darkest overlaps can't collapse to pure black.
- **process‑ink palette** (`INK_PALETTE`) — an 18‑swatch set of luminous
  printing‑ink colours (cyan‑leaning blue, magenta‑leaning pink, clean yellow,
  plus teal / coral / lime / indigo / amber / mint etc.) whose overlaps make
  bright greens / oranges / violets (pure RGB primaries multiply to mud; process
  inks don't). Click a swatch to set the current ink / recolour the selected line.
The compositor renders the **PNG export** (its buffers are forced to
`pixelDensity(1)` so the per‑pixel read/write is deterministic and 1:1); the live
canvas stays on the native sharp blend. Toggle vivid off to export with the plain
sRGB `paintExport` path instead.
- **Depth grids** (`buildDepthGrid`): rebuilds into **one** layer behind the
  front (capped `DEPTH_MAX_STEPS = 12`), stacking that many darker/offset/rotated
  **frozen** copies of the live shapes, deepest first, each lerped toward
  `bgMain` by `falloff`. Once built, `depthGrid.active` is on and any value change
  **re‑applies live** (`applyDepthGridLive`): 'input' rebuilds without an undo
  snapshot, 'change' records one. The depth layer auto‑picks SCREEN on a dark
  canvas, NORMAL on a light one. `clearDepthGridSilent` drops the depth copies +
  layer; `clearDepthGrid` also turns live re‑apply off.
- **Per‑layer pegs**: `Pole.layerId` binds a peg to a layer; the physics only
  bends a rope around pegs on its own layer (`layerId == null` = shared, for old
  projects). You only see/select the active layer's pegs (`poleOnActiveLayer`),
  so deleting a peg never touches another layer. `Pole.generated` marks peg‑grid
  pegs (vs hand‑placed circles).
- **Peg spacing**: `gridSettings.cellSize` is the uniform gap between adjacent
  peg centres. `initializePoles` lays a centred rows×cols block at that spacing
  (peg radius scales with it), **keeping** manual circles and other layers' pegs.
  Changing spacing / rows / cols re‑lays the active layer's grid **live**
  (`hasActiveGeneratedGrid` / `refreshPegGridLive`).
- **Background & grid**: `setBackgroundColor` updates `currentColors.bgMain` and
  `updateGuideColor` (contrast‑aware `currentColors.guide` for the snap grid and
  pole guides). 
- **Persistence**: project files are **version 2** — `layers` (incl. `isDepth`,
  `userNamed`, `autoBlend`, per‑layer `color`), `activeLayerId`, per‑rope
  `opacity`/`layerId`/`frozen`, per‑peg `layerId`/`generated`, plus `bgColor` and
  `gridSpacing`. (Older files load with `autoBlend=false` so their saved blend is
  kept.) `loadProject`
  synthesises a single layer for older (v1) files. `deepCopyRope`/`deepCopyPole`
  and `areStatesEqual` carry the new fields so undo/redo and duplicate preserve
  them.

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

**Always-fits sizing**: the peg block can never run off-screen. `fitPegSpacing()`
computes the largest gap whose rows×cols block (including the outer pegs' radii)
fits inside the canvas with a side buffer, and `initializePoles` caps the spacing
to it on every (re)lay — so adding rows/columns scales the gap *and* the peg
radius (`= 0.375 × spacing`) down proportionally, keeping the whole board on
screen with consistent margins. "fill peg grid" (`fitPegSpacingToCanvas`) sizes a
fresh board to fill the canvas; the spacing slider can tighten it further (and is
re-synced when the cap kicks in).

---

## Other features

- **Random** (collapsible **Random** panel, `addRandomShapePerLayer`) — adds ONE
  random woven shape per target layer. **apply to** chooses the targets: *active
  layer* (just the selected one) or *all layers* (every non‑depth layer). In every
  case each shape keeps its layer's presets — **only the shape changes**: the
  colour stays the layer's own (captured via `layerColor` before the old shape is
  removed, so a red layer stays red and a blue layer stays blue), the line width
  is the layer's, the opacity the active per‑shape value — that's the **keep per
  layer** colour mode. A **colours** dropdown (`randomSettings.colourMode`)
  switches that off: **random · different** gives each layer a colour from the
  process‑ink palette (`INK_PALETTE`) handed out from a `shuffle`d queue so no two
  layers match, and **random · all same** picks one palette colour for every
  target layer. In either random mode the layer adopts the colour (its swatch
  follows). The panel also exposes three tweakable parameters (`randomSettings`,
  wired by `initRandomControls`):
  - **interweave** — how much the line threads between the pegs. The generator
    sorts the subset's pegs by angle and makes **alternate** pegs "pockets" (with
    probability = interweave): a pocket peg sits just OUTSIDE the loop so its
    outward push holds a slit cutting in toward it, while wrapped pegs ride the
    outer extent (`randomWovenPath` / `radiusAtAngle`). So 0% is a clean blob and
    100% is a deep gear that weaves in and out between many pegs.
  - **complexity** — harmonic count / frequency, i.e. how intricate the boundary.
  - **coverage** — the largest fraction of the layer's pegs a shape may span
    (smaller = more local shapes).
  `randomPegSubset` picks the k‑nearest pegs to a random seed (k bounded by
  *coverage*) so each press wraps a *different* set of pegs — that, plus the
  irregular random‑harmonic radius profile in `randomWovenPath`, is what makes
  the settled shapes genuinely vary (the shrink‑wrap otherwise relaxes any start
  shape to a similar wrap of the same pegs). The shape keeps the layer's presets
  — colour (the layer's, else the active ink), line width and opacity. Shapes are
  tagged `generatedRandom`, so pressing again **deletes this layer's previous
  random shape and regenerates from scratch** (other layers and hand‑drawn lines
  untouched).
- **Background reference image** (`bgImage`, panel "Background") — upload an
  image to trace over; **move/resize** mode (toggle) lets you drag it on the
  canvas and scroll to resize, with optional **snap to grid**; **opacity** and
  **scale** sliders. Drawn only in the editing path, and the SVG export only
  renders ropes, so it can **never** appear in SVG/GIF/video output.
- **Animation** — pinned drop‑up bar at the bottom of the panel (always
  reachable, opens upward). Add/duplicate/remove boards, play, morph time, loop.
  The morph engine pairs shapes between boards by centroid/kind and interpolates
  resampled outlines.
- **Export** (top‑right button → panel): **PNG** (static raster), **SVG**
  (static vector), **animated GIF** (via p5 `saveGif`), **video** (.webm via
  `MediaRecorder`). The leftover p5 "Downloading your GIF" notice is swept after
  export.
  - **Auto‑sized to content** (`exportBox`/`contentBounds`): the static exports
    are cropped to the bounding box of the visible shapes plus an
    `EXPORT_MARGIN`, and `contentBounds` already pads by each rope's half stroke
    width so thick strokes are never clipped.
  - **Colour‑accurate**: `paintExport` redraws layer‑by‑layer honouring blend /
    opacity / visibility (default), matching the screen; the vivid `paintVivid`
    compositor is used only when the vivid toggle is on.
  - **High‑resolution PNG**: the export is **supersampled** by `EXPORT_SCALE`
    (4×, capped to a max dimension — 4096 native, 2048 for the vivid compositor's
    per‑pixel accumulator). The whole drawing is rendered scaled‑up into a bigger
    buffer (vector curves and stroke widths scale cleanly) and saved via `toBlob`,
    so the PNG is much crisper than the old 1:1 content‑size render.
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
(ordered via `order`, so the DOM is unchanged). The panel scrolls internally.

### UI simplification (progressive disclosure)
The panel no longer exposes everything at once. **Shape** (colour, opacity, the
negative toggle + button) and **Layers** stay open as the controls you reach for
most; the active draw layer is chosen by clicking a layer (no separate dropdown),
`boost` lives on the `b` key, and **Depth grid**, **Background & grid**, **Style**, **Reference image**,
**Animation** and **Project** are collapsible `<details class="collapsible">`
sections (Animation now uses the same dropdown pattern as the rest, no longer a
pinned bottom bar). The contextual top bar still shows selection‑specific fields.
The **Layers** panel (`rebuildLayerPanel`) renders one row per layer (front at
the top): a head line (visibility eye, name, a **colour swatch**, reorder ▲▼,
delete) plus an opacity row and a **blend** row.
- **Sequential numbering** (`layerDisplayName`): until a layer is renamed by hand
  (`userNamed`) it shows `Layer <n>` where *n* counts the non‑depth layers from
  back (1) to front — so deleting/re‑adding layers never leaves gaps like
  "Layer 221". The generated depth layer always shows "Depth".
- **Per‑layer colour** (`recolorLayer` / `layerColor`): the head swatch
  **represents the layer's actual colour** — its explicitly‑set colour, else the
  colour of a shape on it, else the active ink (no longer a shared default) —
  and recolours **every** line on that layer at once when changed; to recolour
  one line, click it and use the Shape colour.
- **Per‑layer line width** (`layer.lineWidth` / `layerLineWidth`): each layer
  block has a **"line"** slider+number that changes **only that layer's** width;
  every non‑frozen shape on the layer draws at it (live and in exports). The
  global **Style "line width"** slider sets the width on **every layer at once**
  (and updates each layer's panel control); it shows the active layer's width
  (`syncStrokeSliderToActiveLayer`, synced on each panel rebuild). New layers seed
  from the current slider; v1/older projects fall back to the saved global width.
- **Per‑layer editing scope** (`ropeIsEditable` = on the active layer & not
  frozen): selecting/dragging/reshaping lines and the circle‑tool hit‑tests are
  all restricted to the active layer, so editing one layer never disturbs others.
- **New‑layer inheritance** (`addLayer`): a new layer starts as an independent
  **copy of the previously active layer's pegs** (circles + edits) **and inherits
  its presets** (opacity, blend + autoBlend, colour, line width); the peg copies
  are plain circles (`generated=false`), so the two layers are fully independent
  afterward (deleting a peg on one never touches the other).
- **Bottom thumbnail strip** (`renderLayerThumbs` builds the DOM,
  `refreshThumbImages` repaints the tile canvases every 15 frames via
  `paintLayerThumb`): clean white tiles with a thin faint outline, docked
  bottom‑left (front layer at the left). Each tile **centres that layer's own
  content** (`thumbFrame(layerId)` frames just that layer, independent of the
  artboard's on‑screen position), with a small visibility eye in the corner and
  no text label. `thumbBuf` is `pixelDensity(1)` so the copy is 1:1 on any
  display. Click a tile to make the layer active.
`syncShapeControls`/`populateShapeLayerSelect` mirror the selected shape (depth
layers are excluded as assignment targets).

### Sliders + direct numeric entry
Every numeric control is a range slider **paired with a number input** (`.num`,
markup carries `data-slider="<sliderId>"`). `linkSliderNumbers` binds them both
ways: dragging the slider updates the number; typing a number (or pressing enter)
clamps to the slider range, sets the slider and fires its `input`/`change`
handlers, so all existing slider logic is reused. The per‑layer opacity row is
bound inline in `rebuildLayerPanel`.

## Known‑working (regression fixes, verified headless)
Pan/zoom of the artboard was **removed** (it broke the blob/wrap logic); the
canvas is back to a fixed 1:1 screen‑space view and the scroll wheel resizes
circles (original behaviour). Live fills are visible and the wraps are sharp
(native render path, not the hi‑DPI software compositor); peg/wrapping physics is
byte‑identical to the last‑good commit; white‑on‑black visible (autoBlend→screen);
a fresh pegboard is centred on the canvas; bottom previews are clean white tiles
(no grey container, thin outline, no label) each centring its own layer, docked
bottom‑left; PNG/SVG export auto‑sized and colour‑accurate (vivid composites at
density 1).

## Known‑working (verified, headless browser — this session)
Transparent negative cut‑out (erases to alpha 0; reveals the layer behind it);
white‑on‑black auto‑blend (dark bg flips auto layers to SCREEN + syncs canvas
CSS bg, light bg back to MULTIPLY); sequential layer numbering (Layer 1/2/3, no
gaps); new‑layer peg inheritance (copies
the active layer's pegs, then independent — deleting one doesn't affect the
other); bottom layer thumbnails render per layer; per‑layer colour swatch +
visibility; PNG/SVG export auto‑sized to content (200‑Ø circle → 256×253) and
colour‑accurate; **vivid linear‑light blending** (process blue+yellow overlap →
luminous green, brighter than the sRGB path; red+blue → luminous violet, *not*
muddy black; ink‑strength + shadow‑lift + process palette all live); depth‑grid
build/clear with the new layer model.

## Known‑working (earlier, verified)
Per‑layer pegs (fill on layer 1 = 9 pegs, add layer + fill = 4 more, delete on
the active layer leaves the other layer's pegs intact); uniform peg spacing
(50px slider → 50px gaps) with live re‑lay on spacing/rows/cols change; filled
shapes render with **no outline**; default **Multiply** blend (yellow+blue→green)
+ Screen; live depth grid (single layer, steps via slider **or number input**
rebuilds 6→3 frozen copies); line‑width max 300; numeric inputs two‑way bound to
every slider; Animation as a collapsible dropdown; v2 serialize/load round‑trip.

### Earlier (verified)
Layers (add/reorder/visibility/opacity/blend); per‑shape opacity (slider mirrors
selection); depth grid build/clear; adjustable background colour with
contrast‑aware guides;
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
