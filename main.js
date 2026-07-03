// --- Global State ---
// `poles` and `ropes` always point at the CURRENT frame's arrays. The master
// list of frames lives in `frames`; each frame is { poles:[], ropes:[] }.
let frames = [];
let currentFrameIndex = 0;
let poles = [];
let ropes = [];
let selectedPoles = [];
let hoverPoles = [];
let currentRopePoints = [];
let selectedRope;

// Signature of whatever the contextual top bar is currently showing, so we only
// rebuild its DOM when the selection actually changes (and don't clobber a field
// the user is typing into).
let ctxSignature = null;

// Colour applied to newly drawn shapes (HSB). Updated by the colour picker.
let activeColor = null;

// Opacity applied to newly drawn shapes (0..1). Updated by the opacity slider.
let activeOpacity = 0.9;

// Optional background reference image to trace over. It is drawn only in the
// editing view (never on the playback/export path), so it can never end up in
// the SVG/GIF/video output. Position is the image CENTRE in canvas coords.
const bgImage = {
  img: null,
  x: 0,
  y: 0,
  baseW: 0,
  baseH: 0,
  scale: 1,
  opacity: 0.6,
  visible: false,
  dragOffset: null,
};

// Monotonic source of stable Rope uids (see Rope.uid). Never reused, so
// circle→stroke assignments stay valid across reindexing, undo and save/load.
let ropeUidSeq = 1;
function nextRopeUid() {
  return ropeUidSeq++;
}
// After loading a project or restoring state, make sure new ropes won't collide
// with uids that already exist.
function reserveRopeUids(usedUids) {
  for (const u of usedUids) {
    if (typeof u === "number" && u >= ropeUidSeq) ropeUidSeq = u + 1;
  }
}

// --- Layers ---
// Layers are GLOBAL (shared across every animation board). Each is z-ordered by
// its position in `layers` (index 0 = back, last = front). Every Rope carries a
// `layerId`; shapes are drawn layer-by-layer, back to front, so they stack with
// real depth. A layer has its own opacity and blend mode (Normal / Multiply),
// which is what makes overlapping translucent colours blend into new colours.
let layers = [];
let activeLayerId = 1; // layer that newly drawn shapes are assigned to
let layerIdSeq = 1;
function nextLayerId() {
  return layerIdSeq++;
}
// The blend a new (auto) layer should use for the current background. On a LIGHT
// canvas, MULTIPLY gives true subtractive / overprint mixing (blue+yellow->green,
// yellow+red->orange). On a DARK canvas, multiply would turn light shapes black
// and hide them — white-on-black being the worst case — so we default to SCREEN
// (additive), which keeps light shapes visible and still mixes overlaps.
function autoBlendForBg() {
  return currentColors.bgMain[2] < 50 ? "screen" : "multiply";
}
function makeLayer(name) {
  const id = nextLayerId();
  return {
    id,
    name: name || "Layer " + id,
    // Set true only when the user renames the layer by hand; until then the panel
    // shows a clean sequential number (1,2,3…) derived from z-order, so deleting
    // and re-adding layers never leaves gaps like "Layer 221".
    userNamed: false,
    opacity: 1,
    blend: autoBlendForBg(), // "normal" | "multiply" | "screen"
    autoBlend: true,
    // Per-layer ink: when set, every shape on the layer renders in this colour
    // (HSB array). null => each shape keeps its own colour.
    color: null,
    // Per-layer line width — every (non-frozen) shape on the layer draws at this
    // width. Seeds from the current Style line-width slider when available.
    lineWidth:
      uiElements && uiElements.strokeSlider
        ? parseFloat(uiElements.strokeSlider.value)
        : 10,
    visible: true,
    // Locked layers can't be edited (no drawing, no selecting, no peg moves).
    locked: false,
  };
}

// True when a layer id refers to a locked layer.
function layerLocked(id) {
  const l = getLayer(id);
  return !!(l && l.locked);
}

// Re-pick the blend of every auto-blend layer for the current background, so a
// light->dark (or dark->light) background swap keeps shapes visible instead of
// silently multiplying white shapes to black.
function refreshAutoBlends() {
  for (const l of layers) {
    if (l.autoBlend && !l.isDepth) l.blend = autoBlendForBg();
  }
  if (typeof rebuildLayerPanel === "function") rebuildLayerPanel();
}

// Maps a layer blend name to the p5 blendMode constant.
function blendConst(name) {
  if (name === "multiply") return MULTIPLY;
  if (name === "screen") return SCREEN;
  return BLEND;
}
// Guarantee at least one layer exists and that `activeLayerId` is valid.
function ensureLayers() {
  if (!layers || layers.length === 0) {
    const l = makeLayer("Layer 1");
    layers = [l];
    activeLayerId = l.id;
  }
  if (!layers.some((l) => l.id === activeLayerId)) {
    activeLayerId = layers[layers.length - 1].id;
  }
}
function getLayer(id) {
  for (const l of layers) if (l.id === id) return l;
  return layers[layers.length - 1] || null;
}
// The layer a rope belongs to, snapping unknown ids to the back layer.
function layerOfRope(rope) {
  return getLayer(rope.layerId);
}
// Reserve the layer id sequence past any ids already in use (after load).
function reserveLayerIds(usedIds) {
  for (const u of usedIds) {
    if (typeof u === "number" && u >= layerIdSeq) layerIdSeq = u + 1;
  }
}
// Move a layer up/down in the z-order (dir = +1 toward front, -1 toward back).
function moveLayer(id, dir) {
  const i = layers.findIndex((l) => l.id === id);
  if (i < 0) return;
  const j = i + dir;
  if (j < 0 || j >= layers.length) return;
  const tmp = layers[i];
  layers[i] = layers[j];
  layers[j] = tmp;
  rebuildLayerPanel();
}
// Add a new layer on top and make it active. The new layer starts as an
// independent COPY of the previously active layer's current peg layout (circles
// + any edits, e.g. a deleted peg), so you can build variations off the last
// arrangement. After creation the two layers are fully independent — the copies
// are plain circles (not the regenerating peg-grid), so deleting one on either
// layer never touches the other.
function addLayer() {
  const prevId = activeLayerId;
  const l = makeLayer();
  // Inherit the previous layer's presets (opacity, blend, colour, line width) so
  // a new layer starts looking like the one it was created from.
  const prev = getLayer(prevId);
  if (prev && !prev.isDepth) {
    l.opacity = prev.opacity;
    l.blend = prev.blend;
    l.autoBlend = prev.autoBlend;
    l.color = prev.color ? [...prev.color] : null;
    l.lineWidth = layerLineWidth(prev);
  }
  layers.push(l);
  // Clone the previous layer's pegs onto the new layer.
  const copies = [];
  for (const p of poles) {
    if (p.layerId !== prevId) continue;
    const dup = deepCopyPole(p);
    dup.layerId = l.id;
    dup.generated = false; // a static snapshot, not the live regenerating grid
    dup.isSelected = false;
    dup.lastSelected = false;
    copies.push(dup);
  }
  for (const c of copies) poles.push(c);
  activeLayerId = l.id;
  commitFrame();
  selectedPoles = [];
  selectedRope = null;
  syncShapeControls();
  rebuildLayerPanel();
  saveState();
}
// Remove a layer; its shapes fall back to the nearest remaining layer so nothing
// silently disappears. The last layer can't be removed.
function deleteLayer(id) {
  if (layers.length <= 1) return;
  const i = layers.findIndex((l) => l.id === id);
  if (i < 0) return;
  layers.splice(i, 1);
  const fallback = layers[Math.min(i, layers.length - 1)].id;
  // Delete the shapes AND pegs that lived on this layer — they go away with the
  // layer instead of being moved onto a remaining layer. (Shared pegs with no
  // layer, layerId == null, are kept.)
  for (const f of frames) {
    f.ropes = f.ropes.filter((r) => r.layerId !== id);
    f.poles = f.poles.filter((p) => p.layerId !== id);
  }
  // Re-point the live arrays at the current frame's now-filtered arrays.
  poles = frames[currentFrameIndex].poles;
  ropes = frames[currentFrameIndex].ropes;
  // Drop any selection that referenced the deleted content.
  selectedPoles = selectedPoles.filter((p) => p.layerId !== id);
  if (selectedRope && selectedRope.layerId === id) selectedRope = null;
  if (activeLayerId === id) activeLayerId = fallback;
  rebuildLayerPanel();
  saveState();
}

// --- Settings ---
const ropeSettings = {
  minDrawDistSq: 8 * 8,
};

// How far a fully-slack line floats off the pegs (px). The Style "tightness"
// slider maps 100 → 0 (string tight on the rims) down to 0 → SLACK_MAX.
const SLACK_MAX = 60;
function currentSlackPad() {
  const v = parseFloat(uiElements.thresholdSlider.value);
  if (!Number.isFinite(v)) return 0;
  return ((100 - constrain(v, 0, 100)) / 100) * SLACK_MAX;
}

const poleSettings = {
  defaultRadius: 40,
  minRadius: 5,
  maxRadius: 200,
};

const gridSettings = {
  rows: 5,
  cols: 5,
  cellSize: 25,
  // Snap/reference grid cell size — independent of the peg spacing, so grid
  // density is adjustable while the pegboard stays put.
  snapCell: 40,
};

const sketchDimensions = {
  width: 800,
  height: 800,
};

// --- Interaction State ---
const interactionState = {
  modes: ["rope", "pole_adjust"],
  currentMode: "pole_adjust",
  // Active palette tool: "select" | "circle" | "pen". currentMode is derived
  // from this (pen -> rope draw bg, otherwise pole-adjust styling).
  tool: "select",
  // Whether the reference/snap grid is shown.
  showGrid: false,
  // The circle currently being dragged out by the Circle tool (radius drag).
  newCircle: null,
  // Active line drag: {rope, translate} — translate=true moves a free-floating
  // line bodily; otherwise the cursor is a pinned contact the string wraps.
  ropeDrag: null,
  poleInteractionTarget: null,
  poleDragOffset: null,
  snapModeEnabled: false,
  isDraggingOverTrashcan: false,
  isDragging: false,
  isDrawingRope: false,
  selectionStartX: 0,
  selectionStartY: 0,
  selectionEndX: 0,
  selectionEndY: 0,
  isDraggingSelection: false,
  crosshairToggle: false,
  // When true, freshly drawn shapes are created as negatives (holes).
  drawNegative: false,
  // Smart-alignment guide lines shown while Ctrl-dragging a circle.
  alignGuides: [],
  // When on, canvas drag/scroll moves & resizes the background reference image
  // instead of driving the active tool.
  bgEditMode: false,
  bgSnap: false,
};

const renderState = {
  ropeRenderModes: ["wireframe", "fill"],
  // Default to wireframe: drawn lines start as wireframe outlines (toggle with w).
  currentRopeRenderModeIndex: 0,
};

// Striped line (Style panel): when enabled, the WIREFRAME outline is dashed —
// width = dash (stripe) length, gap = space between dashes. Only affects
// wireframe mode (press w); the solid fill is unchanged.
const stripeSettings = {
  enabled: false,
  width: 8,
  gap: 8,
};

// --- Animation State ---
const animation = {
  playing: false,
  loop: true,
  duration: 1.0, // seconds spent morphing between two frames
  hold: 0.4, // seconds each frame is held before morphing
  startMillis: 0,
  sampleCount: 140, // resolution of each morphed outline
  // When `manualClock` is on, the animation advances by `clockMs` instead of the
  // wall clock. Used so GIF export renders one deterministic frame per step.
  manualClock: false,
  clockMs: 0,
  clockStep: 0,
  exporting: false,
};

// --- UI Elements ---
const uiElements = {
  thresholdSlider: null,
  offsetSlider: null,
  chaosSlider: null,
  strokeSlider: null,
  colorPicker: null,
  speedSlider: null,
  textSelectedPole: null,
  textSelectedMode: null,
  textSelectedSnap: null,
  textSelectedStatus: null,
  textSelectedInfo: null,
  textSelectedMeta: null,
  textSelectedWireframe: null,
  frameStrip: null,
  playButton: null,
};

let screenBoundsRect;
let trashcan;
// The actual <canvas> DOM element (set in setup). Used to ignore mouse presses
// that land on a floating UI control (toolbar, top bar) rather than the artboard.
let mainCanvasEl = null;
let textRadius = 0;
const gridParams = {};

const currentColors = {
  textMain: [210, 10, 20], // dark blue-gray text (default shape ink)
  bgMain: [0, 0, 100], // background colour (adjustable, HSB)
  bgMuted: [10, 10, 95], // light gray background
  border: [0, 0, 80], // medium gray border
  link: [5, 79, 95], // accent
  // Contrast colour for construction guides (poles, snap grid, default-coloured
  // shapes). Recomputed from the background brightness so guides stay legible on
  // any background — light guides on a dark canvas, dark guides on a light one.
  guide: [210, 10, 20],
};

// Picks a legible guide colour for the current background and refreshes it.
// Called whenever the background colour changes.
function updateGuideColor() {
  const b = currentColors.bgMain[2]; // brightness, 0..100
  currentColors.guide = b < 50 ? [0, 0, 92] : [210, 10, 20];
}

// Applies a new background colour (HSB array) and keeps guides legible. Also
// keeps the canvas element's CSS background in sync so transparent negative
// cut-outs (erased to nothing) read as the background colour rather than the
// page behind the canvas, and re-picks auto blend modes so shapes stay visible
// on a dark canvas (white-on-black multiply would otherwise vanish).
function setBackgroundColor(hsb) {
  currentColors.bgMain = [...hsb];
  updateGuideColor();
  syncCanvasBg();
  if (typeof layers !== "undefined" && layers.length) refreshAutoBlends();
}

// Mirror the p5 background colour onto the #canvas element so erased holes show
// the background colour instead of the (often dark) page underneath.
function syncCanvasBg() {
  const el = document.getElementById("canvas");
  if (el) el.style.background = hsbToHex(currentColors.bgMain);
}

// --- Undo/Redo (per current frame) ---
let undoStack = [];
let redoStack = [];
const MAX_UNDO_STATES = 50;

// --- Main p5.js functions ---

function setup() {
  const container = document.getElementById("canvas");
  let p5canvas = createCanvas(container.offsetWidth, container.offsetHeight);
  p5canvas.parent(container);
  // Remember the actual <canvas> DOM node so input handlers can tell a click on
  // the artboard apart from a click on a floating UI control over it.
  mainCanvasEl = p5canvas.elt;

  sketchDimensions.width = width;
  sketchDimensions.height = height;

  colorMode(HSB, 360, 100, 100, 1.0);
  angleMode(DEGREES);

  activeColor = [...currentColors.textMain];
  updateGuideColor();
  syncCanvasBg();
  ensureLayers();

  initializeUI();

  // Start on a single board pre-filled with a 5×5 peg grid, so the website lands
  // on a ready-to-use pegboard rather than a blank canvas.
  frames = [createFrame()];
  currentFrameIndex = 0;
  poles = frames[0].poles;
  ropes = frames[0].ropes;

  calculateGridParameters(2);
  gridSettings.rows = 5;
  gridSettings.cols = 5;
  resetGrid(); // lay down the default 5×5 pegboard
  saveState(); // Save the starting stage

  rebuildFrameStrip();
  setTool("pen");

  screenBoundsRect = { xMin: 0, xMax: width, yMin: 0, yMax: height };
  trashcan = { r: 150 };

  // The canvas must fill its container. Because the grid layout can still be
  // settling when setup() runs (the right panel reflows into place), the first
  // measurement can be wrong — so keep the canvas in sync with its container
  // via a ResizeObserver and on window resize.
  if (window.ResizeObserver) {
    new ResizeObserver(fitCanvasToContainer).observe(container);
  }
  fitCanvasToContainer();
}

// Resize the canvas to match its container, keeping all the size-derived state
// (sketch dimensions, screen bounds, grid metrics) consistent.
function fitCanvasToContainer() {
  const container = document.getElementById("canvas");
  if (!container) return;
  const w = container.offsetWidth;
  const h = container.offsetHeight;
  if (w < 1 || h < 1) return;
  if (w === width && h === height) return;
  resizeCanvas(w, h);
  sketchDimensions.width = width;
  sketchDimensions.height = height;
  screenBoundsRect = { xMin: 0, xMax: width, yMin: 0, yMax: height };
  if (uiElements.offsetSlider) calculateGridParameters(2);
  updateDynamicRanges();
  // The container can still be settling when setup() lays down the default peg
  // grid, so re-fit a live generated grid to the final canvas size. Guarded by
  // hasActiveGeneratedGrid so it never disturbs a hand-built board.
  if (typeof hasActiveGeneratedGrid === "function" && hasActiveGeneratedGrid()) {
    fitPegSpacingToCanvas();
    initializePoles();
    // A layout-driven refit on a virgin session must REBASE history — the
    // setup-time baseline was captured for the pre-layout container size and
    // restoring it would paste a tiny corner board (the undo-corruption bug).
    if (undoStack.length <= 1 && redoStack.length === 0) resetUndo();
  }
}

function windowResized() {
  fitCanvasToContainer();
}

function draw() {
  let ropeThickness = parseFloat(uiElements.strokeSlider.value);
  clear();

  // --- Playback path: render the morphing animation, skip editing visuals ---
  if (animation.playing) {
    background(...currentColors.bgMain);
    drawAnimation(ropeThickness);
    updateUIText();
    // Advance the deterministic clock used during GIF export so each captured
    // frame steps the morph forward.
    if (animation.manualClock) animation.clockMs += animation.clockStep;
    return;
  }

  background(...currentColors.bgMain);
  drawBackgroundImage();
  handleBackground();
  updateGeometry();
  drawPoles();
  // The live canvas uses the native p5 render (sharp); the vivid linear-light
  // compositor is applied on PNG export only.
  drawRopesOnly(ropeThickness);
  drawSketchLine();
  drawAssignments();
  drawAlignGuides();
  drawCreatePoleCrosshair();
  drawSelectionBox();
  drawTrashcan();
  updateUIText();
  updateContextBar();
  // Keep the bottom layer thumbnails live (a few times per second is plenty).
  if (frameCount % 15 === 0) refreshThumbImages();
}

// --- Tools, grid & contextual bar ---

// Switches the active palette tool. currentMode is derived so the existing
// pole/rope draw + styling logic keeps working unchanged.
function setTool(tool) {
  interactionState.tool = tool;
  interactionState.currentMode = tool === "pen" ? "rope" : "pole_adjust";

  // Drop any in-flight interaction so tools don't bleed into each other.
  if (interactionState.ropeDrag) endRopeDrag(false);
  interactionState.isDrawingRope = false;
  currentRopePoints = [];
  interactionState.newCircle = null;
  interactionState.poleInteractionTarget = null;
  interactionState.poleDragOffset = null;
  interactionState.isDraggingSelection = false;

  document.querySelectorAll(".tool-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tool === tool);
  });
  updateContextBar();
}

// Show/hide the reference + snap grid. They move together: showing the grid
// turns on snapping, hiding it returns to fully free placement.
function toggleGrid(force) {
  const on = typeof force === "boolean" ? force : !interactionState.showGrid;
  interactionState.showGrid = on;
  interactionState.snapModeEnabled = on;
  const cb = document.getElementById("grid-toggle");
  if (cb) cb.checked = on;
  const density = document.getElementById("grid-density-row");
  if (density) density.hidden = !on;
  syncRailToggles();
}

// Snaps a point to the grid when the grid is on; otherwise returns it untouched.
function snapPoint(x, y) {
  if (!interactionState.showGrid) return { x, y };
  return snapToGrid(x, y);
}

// Sets the snap-grid spacing (cell size in px). Tightening the grid turns
// interlocking lines into more isolated shapes, per the reference.
function setGridSpacing(px) {
  gridSettings.cellSize = constrain(Math.round(px), 4, 200);
}

// Unconditional snap to the reference grid (ignores whether the grid is shown).
function snapToGrid(x, y) {
  const cell = gridSettings.snapCell;
  const offsetX = gridParams.paddingHorizontal % cell;
  const offsetY = gridParams.paddingVertical % cell;
  return {
    x: round((x - offsetX) / cell) * cell + offsetX,
    y: round((y - offsetY) / cell) * cell + offsetY,
  };
}

// --- Contextual top toolbar ---

// A stable string describing what the bar should show. Only when it changes do
// we rebuild the DOM (so typing in a numeric field isn't interrupted).
function contextSignature() {
  if (selectedPoles.length === 1)
    return "circle:" + poles.indexOf(selectedPoles[0]);
  if (selectedPoles.length === 2) return "circles2";
  if (selectedPoles.length > 1) return "circles:" + selectedPoles.length;
  if (selectedRope) return "line:" + ropes.indexOf(selectedRope);
  return "tool:" + interactionState.tool;
}

// Signed angle (degrees, 0–360) of the vector a→b, measured clockwise from the
// +x axis in screen space (y down). Uses Math.* so it's independent of p5's
// angleMode (the sketch runs in DEGREES).
function angleBetween(a, b) {
  let deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  return deg;
}

// Illustrator-style alignment chips shown when 2+ circles are selected.
function alignButtonsHTML() {
  return (
    '<span class="ctx-chip ctx-align">' +
    '<label>align</label>' +
    '<button type="button" class="ctx-btn" id="ctx-align-h" title="Align horizontally (same row)">⬌</button>' +
    '<button type="button" class="ctx-btn" id="ctx-align-v" title="Align vertically (same column)">⬍</button>' +
    '<button type="button" class="ctx-btn" id="ctx-align-c" title="Centre on each other">＋</button>' +
    "</span>"
  );
}

// Aligns the selected circles. mode:
//  "h" -> share a horizontal line (common y = average y)
//  "v" -> share a vertical line   (common x = average x)
//  "c" -> stack on a common centre (both x and y = average)
function alignSelectedPoles(mode) {
  const ps = selectedPoles.filter((p) => p && p.pos);
  if (ps.length < 2) return;
  let cx = 0;
  let cy = 0;
  for (const p of ps) {
    cx += p.pos.x;
    cy += p.pos.y;
  }
  cx /= ps.length;
  cy /= ps.length;
  for (const p of ps) {
    if (mode === "h" || mode === "c") p.pos.y = cy;
    if (mode === "v" || mode === "c") p.pos.x = cx;
  }
  saveState();
}

function contextHTML() {
  if (selectedPoles.length === 1) {
    const p = selectedPoles[0];
    let html =
      '<span class="ctx-chip ctx-title">Circle</span>' +
      '<span class="ctx-chip"><label>r</label><input class="ctx-input" id="ctx-r" type="number" min="' +
      poleSettings.minRadius +
      '" step="1" value="' +
      round(p.radius) +
      '"></span>' +
      '<span class="ctx-chip"><label>x</label><input class="ctx-input" id="ctx-x" type="number" step="1" value="' +
      round(p.pos.x) +
      '"></span>' +
      '<span class="ctx-chip"><label>y</label><input class="ctx-input" id="ctx-y" type="number" step="1" value="' +
      round(p.pos.y) +
      '"></span>';
    return html;
  }
  if (selectedPoles.length === 2) {
    const a = selectedPoles[0].pos;
    const b = selectedPoles[1].pos;
    return (
      '<span class="ctx-chip ctx-title">2 circles</span>' +
      '<span class="ctx-chip"><label>∠</label><input class="ctx-input" id="ctx-angle" type="number" step="0.5" value="' +
      angleBetween(a, b).toFixed(1) +
      '"><span class="ctx-unit">°</span></span>' +
      '<span class="ctx-chip"><label>dist</label><input class="ctx-input" id="ctx-dist" type="number" min="0" step="1" value="' +
      round(dist(a.x, a.y, b.x, b.y)) +
      '"></span>' +
      alignButtonsHTML()
    );
  }
  if (selectedPoles.length > 1) {
    return (
      '<span class="ctx-chip ctx-title">' +
      selectedPoles.length +
      " circles</span>" +
      alignButtonsHTML() +
      '<span class="ctx-chip ctx-hint">scroll to resize · drag to move</span>'
    );
  }
  if (selectedRope) {
    return '<span class="ctx-chip ctx-title">Line</span>';
  }
  // No tool shows a hint chip — the top-left bar stays empty (and hidden) when a
  // tool is selected with nothing on the canvas selected, so only real selection
  // controls ever appear there. (The Export button lives separately, top-right.)
  return "";
}

function wireContextInputs() {
  const r = document.getElementById("ctx-r");
  const x = document.getElementById("ctx-x");
  const y = document.getElementById("ctx-y");
  if (r)
    r.addEventListener("change", () => {
      const p = selectedPoles[0];
      if (!p) return;
      // Cap so a typed radius can't make it overlap its neighbours.
      p.radius = capPoleRadius(p, parseFloat(r.value) || poleSettings.minRadius);
      textRadius = p.radius;
      r.value = round(p.radius);
      saveState();
    });
  if (x)
    x.addEventListener("change", () => {
      const p = selectedPoles[0];
      if (!p) return;
      p.pos.x = parseFloat(x.value) || 0;
      saveState();
    });
  if (y)
    y.addEventListener("change", () => {
      const p = selectedPoles[0];
      if (!p) return;
      p.pos.y = parseFloat(y.value) || 0;
      saveState();
    });

  // Alignment chips (2+ circles): line them up like Illustrator.
  const alignH = document.getElementById("ctx-align-h");
  const alignV = document.getElementById("ctx-align-v");
  const alignC = document.getElementById("ctx-align-c");
  if (alignH) alignH.addEventListener("click", () => alignSelectedPoles("h"));
  if (alignV) alignV.addEventListener("click", () => alignSelectedPoles("v"));
  if (alignC) alignC.addEventListener("click", () => alignSelectedPoles("c"));

  // Two-circle angle / distance: reposition the 2nd circle relative to the 1st.
  const angle = document.getElementById("ctx-angle");
  const distInput = document.getElementById("ctx-dist");
  const reposition = () => {
    if (selectedPoles.length !== 2) return;
    const a = selectedPoles[0].pos;
    const b = selectedPoles[1].pos;
    const ang =
      angle && angle.value !== "" ? parseFloat(angle.value) : angleBetween(a, b);
    const d =
      distInput && distInput.value !== ""
        ? max(0, parseFloat(distInput.value))
        : dist(a.x, a.y, b.x, b.y);
    const rad = (ang * Math.PI) / 180;
    b.x = a.x + d * Math.cos(rad);
    b.y = a.y + d * Math.sin(rad);
    saveState();
  };
  if (angle) angle.addEventListener("change", reposition);
  if (distInput) distInput.addEventListener("change", reposition);
}

function setFieldIfBlurred(id, val) {
  const el = document.getElementById(id);
  if (el && document.activeElement !== el) el.value = val;
}

function refreshContextValues() {
  if (selectedPoles.length === 1) {
    const p = selectedPoles[0];
    setFieldIfBlurred("ctx-r", round(p.radius));
    setFieldIfBlurred("ctx-x", round(p.pos.x));
    setFieldIfBlurred("ctx-y", round(p.pos.y));
  } else if (selectedPoles.length === 2) {
    const a = selectedPoles[0].pos;
    const b = selectedPoles[1].pos;
    setFieldIfBlurred("ctx-angle", angleBetween(a, b).toFixed(1));
    setFieldIfBlurred("ctx-dist", round(dist(a.x, a.y, b.x, b.y)));
  }
}

function updateContextBar() {
  const bar = document.getElementById("context-bar");
  if (!bar) return;
  const sig = contextSignature();
  if (sig !== ctxSignature) {
    ctxSignature = sig;
    bar.innerHTML = contextHTML();
    wireContextInputs();
    // Selection changed — mirror the (de)selected shape into the Shape panel
    // and swap the inspector to the matching context.
    syncShapeControls();
    updateInspector();
  } else {
    refreshContextValues();
  }
}

// Shows/hides the inspector panels for the current selection context. Panels
// carry data-ctx="always" | "none" | "line" | "circle" (space-separable).
function updateInspector() {
  const kind =
    selectedPoles.length > 0 ? "circle" : selectedRope ? "line" : "none";
  document.querySelectorAll("#inspector [data-ctx]").forEach((el) => {
    const ctx = el.dataset.ctx.split(" ");
    el.hidden = !(ctx.includes("always") || ctx.includes(kind));
  });
  const hint = document.getElementById("ink-scope-hint");
  if (hint) hint.textContent = kind === "line" ? "selected line" : "new lines";
}

// --- Tools + export panel wiring ---

function initToolsAndExport() {
  document.querySelectorAll(".tool-btn[data-tool]").forEach((btn) => {
    btn.addEventListener("click", () => setTool(btn.dataset.tool));
  });

  const gridToggle = document.getElementById("grid-toggle");
  if (gridToggle) {
    gridToggle.checked = interactionState.showGrid;
    gridToggle.addEventListener("change", () => toggleGrid(gridToggle.checked));
  }
  addClickHandler("ui-clear-pegs", clearPegs);

  // Rail view toggles.
  addClickHandler("rail-grid", () => toggleGrid());
  addClickHandler("rail-wire", toggleWireframe);
  addClickHandler("rail-negative", () => {
    interactionState.drawNegative = !interactionState.drawNegative;
    const cb = document.getElementById("draw-negative-toggle");
    if (cb) cb.checked = interactionState.drawNegative;
    syncRailToggles();
  });
  // Selection action buttons in the inspector.
  addClickHandler("ui-line-delete", deleteSelection);
  addClickHandler("ui-line-negative", toggleSubtractSelected);
  addClickHandler("ui-circle-delete", deleteSelection);
  addClickHandler("ui-circle-toggle", toggleSelectedPoles);

  syncRailToggles();
  updateInspector();

  addClickHandler("ui-export-open", toggleExportPanel);
  addClickHandler("ui-export-close", closeExportPanel);
  addClickHandler("ui-export-png", () => {
    closeExportPanel();
    exportPNG();
  });
  addClickHandler("ui-export-svg", exportSVGActive);
  addClickHandler("ui-export-gif", () => {
    closeExportPanel();
    exportGif();
  });
  addClickHandler("ui-export-video", () => {
    closeExportPanel();
    exportVideo();
  });

  // Click anywhere outside the rail closes its floating panels.
  document.addEventListener("click", (e) => {
    if (e.target.closest("#toolbar")) return;
    closeExportPanel();
    const help = document.getElementById("help-panel");
    if (help) help.hidden = true;
  });

  // Help chooser: guided walkthrough or the reference manual.
  addClickHandler("rail-help", () => {
    const help = document.getElementById("help-panel");
    if (help) help.hidden = !help.hidden;
    closeExportPanel();
  });
  addClickHandler("ui-help-close", () => {
    const help = document.getElementById("help-panel");
    if (help) help.hidden = true;
  });
  addClickHandler("ui-help-tour", () => {
    const help = document.getElementById("help-panel");
    if (help) help.hidden = true;
    startTour();
  });
  addClickHandler("ui-help-manual", () => {
    const help = document.getElementById("help-panel");
    if (help) help.hidden = true;
    openManual();
  });
  addClickHandler("ui-manual-close", closeManual);

  initRecordingMode();
}

function openExportPanel() {
  const panel = document.getElementById("export-panel");
  if (!panel) return;
  updateExportAvailability();
  panel.hidden = false;
  const btn = document.getElementById("ui-export-open");
  if (btn) btn.classList.add("is-open");
}

function closeExportPanel() {
  const panel = document.getElementById("export-panel");
  if (panel) panel.hidden = true;
  const btn = document.getElementById("ui-export-open");
  if (btn) btn.classList.remove("is-open");
}

function toggleExportPanel() {
  const panel = document.getElementById("export-panel");
  if (!panel) return;
  if (panel.hidden) openExportPanel();
  else closeExportPanel();
}

// GIF/Video only make sense when there's an animation to capture (grid tab with
// at least two boards). SVG is always available.
function updateExportAvailability() {
  const gifBtn = document.getElementById("ui-export-gif");
  const vidBtn = document.getElementById("ui-export-video");
  const note = document.getElementById("export-note");
  const hasAnimation = frames.length >= 2;
  if (gifBtn) gifBtn.disabled = !hasAnimation;
  if (vidBtn) vidBtn.disabled = !hasAnimation;
  if (note) {
    note.textContent = hasAnimation
      ? ""
      : "Add a second board (Animation panel) to export a GIF/video.";
  }
}

function exportSVGActive() {
  closeExportPanel();
  exportAsSVG();
}

// --- Recording mode -----------------------------------------------------------
// A chrome-free capture view: all editor UI hides, the artboard letterboxes to
// a chosen aspect preset on a dark stage. The generated peg grid re-fits the
// reframed artboard automatically (same path as a window resize).
const RECORD_PRESETS = [
  { key: "916", label: "9:16", w: 1080, h: 1920, tip: "Reels / TikTok / Shorts (1080×1920)" },
  { key: "iphone", label: "iPhone", w: 1179, h: 2556, tip: "iPhone portrait (1179×2556)" },
  { key: "11", label: "1:1", w: 1080, h: 1080, tip: "Instagram square (1080×1080)" },
  { key: "45", label: "4:5", w: 1080, h: 1350, tip: "Instagram portrait (1080×1350)" },
  { key: "169", label: "16:9", w: 1920, h: 1080, tip: "Desktop / YouTube (1920×1080)" },
  { key: "full", label: "fill", w: 0, h: 0, tip: "Fill the whole window" },
];
const recording = { active: false, preset: RECORD_PRESETS[0] };

function initRecordingMode() {
  const host = document.getElementById("record-presets");
  if (host) {
    host.innerHTML = "";
    for (const p of RECORD_PRESETS) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "preset-btn";
      b.textContent = p.label;
      b.dataset.tip = p.tip;
      b.addEventListener("click", () => setRecordPreset(p));
      host.appendChild(b);
    }
  }
  addClickHandler("rail-record", () => setRecordingMode(true));
  addClickHandler("ui-record-exit", () => setRecordingMode(false));
  addClickHandler("ui-record-capture", captureRecordingFrame);
  // Keep the letterboxed frame fitted when the window changes size.
  window.addEventListener("resize", () => {
    if (recording.active) setTimeout(() => setRecordPreset(recording.preset), 60);
  });
}

// Applies the preset: the artboard letterboxes inside the window at the
// preset's aspect ratio (CSS vars drive #canvas size; the ResizeObserver then
// resizes the p5 canvas and re-fits the peg grid).
function setRecordPreset(p) {
  recording.preset = p;
  document.querySelectorAll("#record-presets .preset-btn").forEach((b) => {
    b.classList.toggle("active", b.textContent === p.label);
  });
  const stage = document.querySelector(".canvas-area");
  if (!stage) return;
  const margin = 56; // room for the floating bar + breathing space
  const availW = stage.clientWidth - margin;
  const availH = stage.clientHeight - margin;
  let w = availW;
  let h = availH;
  if (p.w && p.h) {
    const s = Math.min(availW / p.w, availH / p.h);
    w = Math.round(p.w * s);
    h = Math.round(p.h * s);
  }
  document.body.style.setProperty("--rec-w", w + "px");
  document.body.style.setProperty("--rec-h", h + "px");
}

function setRecordingMode(on) {
  if (recording.active === !!on) return;
  recording.active = !!on;
  document.body.classList.toggle("recording", recording.active);
  const bar = document.getElementById("record-bar");
  if (bar) bar.hidden = !recording.active;
  if (recording.active) {
    // Drop selections so no selection chrome shows on the artboard.
    selectedPoles = [];
    if (selectedRope) selectedRope.selected = false;
    selectedRope = null;
    if (interactionState.ropeDrag) endRopeDrag(false);
    setRecordPreset(recording.preset);
  } else {
    document.body.style.removeProperty("--rec-w");
    document.body.style.removeProperty("--rec-h");
  }
  // The canvas container just changed size; refit immediately.
  setTimeout(fitCanvasToContainer, 30);
}

// Renders the current board into a buffer at EXACTLY the preset's pixel size
// (the artboard scaled to fit) and downloads it — a capture-ready still.
function captureRecordingFrame() {
  const p = recording.preset;
  const W = p.w || Math.round(width);
  const H = p.h || Math.round(height);
  const g = createGraphics(W, H);
  g.pixelDensity(1);
  g.colorMode(HSB, 360, 100, 100, 1.0);
  g.background(...currentColors.bgMain);
  const s = Math.min(W / width, H / height);
  g.push();
  g.translate((W - width * s) / 2, (H - height * s) / 2);
  g.scale(s);
  paintExport(g, 0, 0);
  g.pop();
  const done = () => setTimeout(() => g.remove && g.remove(), 0);
  const filename = "ahof_rec_" + Date.now() + ".png";
  if (g.elt && g.elt.toBlob) {
    g.elt.toBlob((blob) => {
      if (blob) downloadBlob(blob, filename);
      else save(g, filename);
      done();
    }, "image/png");
  } else {
    save(g, filename);
    done();
  }
}

// --- Context-derived control ranges --------------------------------------------
// Slider ranges are derived from the live board (canvas size, peg layout)
// instead of static numbers, so the full travel of every slider maps to a
// real, visible change.
function updateDynamicRanges() {
  const setRange = (id, min, max) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.min = min;
    el.max = max;
    const num = document.querySelector('input[data-slider="' + id + '"]');
    if (num) {
      num.min = min;
      num.max = max;
    }
  };
  // Circle Ø: up to the largest uniform size that doesn't overlap neighbours
  // (the true visual maximum the old static 400 pretended to reach).
  if (poles.length > 1) {
    const maxD = Math.max(24, Math.round(maxUniformPoleRadius() * 2));
    setRange("all-diameter-slider", 10, maxD);
  } else {
    setRange("all-diameter-slider", 10, Math.round(Math.min(width, height) * 0.6));
  }
  // Peg spacing: up to the largest spacing whose rows×cols block still fits
  // the artboard — beyond that the board can't grow, so the slider stops there.
  const maxS = Math.max(24, Math.round(fitPegSpacing()));
  setRange("grid-spacing-slider", 12, maxS);
  // A single placed circle may grow until it spans a third of the artboard.
  poleSettings.maxRadius = Math.round(Math.min(width, height) * 0.35);
  // Snap-grid density: cells from 8px up to a quarter of the artboard.
  setRange("grid-density-slider", 8, Math.round(Math.min(width, height) / 4));
}

// --- Frame Management ---

function createFrame(copyPolesFrom) {
  const f = { poles: [], ropes: [] };
  if (copyPolesFrom) {
    f.poles = copyPolesFrom.poles.map((p) => deepCopyPole(p));
  }
  return f;
}

// Write the live arrays back into the active frame so they are not lost when we
// switch frames or rebuild references.
function commitFrame() {
  if (frames[currentFrameIndex]) {
    frames[currentFrameIndex].poles = poles;
    frames[currentFrameIndex].ropes = ropes;
  }
}

function loadFrame(i) {
  commitFrame();
  currentFrameIndex = constrain(i, 0, frames.length - 1);
  poles = frames[currentFrameIndex].poles;
  ropes = frames[currentFrameIndex].ropes;
  selectedPoles = [];
  selectedRope = null;
  // Frames can share identical peg layouts, so the change-signature can't be
  // trusted across a switch — force one fresh solve of this frame's ropes.
  lastGeometrySig = null;
  resetUndo();
  rebuildFrameStrip();
}

function addFrame() {
  commitFrame();
  // Copy the current pole layout so shapes stay aligned across boards.
  const f = createFrame(frames[currentFrameIndex]);
  frames.push(f);
  loadFrame(frames.length - 1);
}

function duplicateFrame() {
  commitFrame();
  const src = frames[currentFrameIndex];
  const f = {
    poles: src.poles.map((p) => deepCopyPole(p)),
    ropes: src.ropes.map((r) => deepCopyRope(r)),
  };
  frames.splice(currentFrameIndex + 1, 0, f);
  loadFrame(currentFrameIndex + 1);
}

function removeFrame() {
  if (frames.length <= 1) return;
  frames.splice(currentFrameIndex, 1);
  currentFrameIndex = constrain(currentFrameIndex, 0, frames.length - 1);
  poles = frames[currentFrameIndex].poles;
  ropes = frames[currentFrameIndex].ropes;
  selectedPoles = [];
  selectedRope = null;
  resetUndo();
  rebuildFrameStrip();
}

function rebuildFrameStrip() {
  const strip = uiElements.frameStrip;
  if (!strip) return;
  strip.innerHTML = "";
  for (let i = 0; i < frames.length; i++) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "frame-chip" + (i === currentFrameIndex ? " active" : "");
    chip.textContent = i + 1;
    chip.title = "Board " + (i + 1);
    chip.addEventListener("click", () => {
      if (!animation.playing) loadFrame(i);
    });
    strip.appendChild(chip);
  }
}

// --- Animation / Morph Engine ---

function toggleAnimation() {
  if (animation.exporting) return;
  if (animation.playing) {
    stopAnimation();
  } else {
    playAnimation();
  }
}

function playAnimation() {
  commitFrame();
  animation.playing = true;
  animation.manualClock = false;
  animation.startMillis = millis();
  setPlayButtonState(true);
}

function stopAnimation() {
  animation.playing = false;
  animation.manualClock = false;
  setPlayButtonState(false);
}

function drawAnimation(ropeThickness) {
  const n = frames.length;
  if (n === 0) return;
  if (n === 1) {
    drawFrameStatic(frames[0], ropeThickness);
    return;
  }

  const segs = animation.loop ? n : n - 1;
  const segDurMs = (animation.hold + animation.duration) * 1000;
  const holdMs = animation.hold * 1000;
  const durMs = animation.duration * 1000;
  const totalMs = segs * segDurMs;

  const nowMs = animation.manualClock ? animation.clockMs : millis();
  let elapsed = nowMs - animation.startMillis;
  let tt;
  if (animation.loop) {
    tt = elapsed % totalMs;
  } else {
    if (elapsed >= totalMs) {
      // Animation finished: hold on the final frame.
      drawFrameStatic(frames[n - 1], ropeThickness);
      stopAnimation();
      return;
    }
    tt = elapsed;
  }

  const segIndex = floor(tt / segDurMs);
  const local = tt - segIndex * segDurMs;
  const from = frames[segIndex % n];
  const to = frames[(segIndex + 1) % n];

  let mt = local < holdMs ? 0 : (local - holdMs) / durMs;
  mt = easeInOutCubic(constrain(mt, 0, 1));

  renderMorph(from, to, mt, ropeThickness);
}

// Renders a single frame's shapes without physics (used at the ends of a
// non-looping animation, or when there is only one board).
// z-index of a layer (its position in `layers`); unknown ids sort to the back.
function layerZ(id) {
  const i = layers.findIndex((l) => l.id === id);
  return i < 0 ? 0 : i;
}

function drawFrameStatic(frame, ropeThickness) {
  const shapes = [];
  for (const r of frame.ropes) {
    const pts = resampleClosed(r.getOutline(), animation.sampleCount);
    if (pts.length < 3) continue;
    const col = r.inverted ? currentColors.bgMain : r.color || currentColors.guide;
    const layer = getLayer(r.layerId);
    if (layer && !layer.visible) continue;
    shapes.push({
      pts,
      col,
      invScore: r.inverted ? 1 : 0,
      opacity: (r.opacity != null ? r.opacity : 0.9) * (layer ? layer.opacity : 1),
      z: layerZ(r.layerId),
      blend: layer ? layer.blend : "normal",
    });
  }
  paintShapes(shapes, ropeThickness);
}

function renderMorph(from, to, t, ropeThickness) {
  const pairs = matchRopes(from.ropes, to.ropes);
  const shapes = [];
  for (const [a, b] of pairs) {
    const s = morphPair(a, b, t);
    if (s) shapes.push(s);
  }
  paintShapes(shapes, ropeThickness);
}

// Pairs up the shapes of two boards so each shape morphs into its true
// counterpart instead of whatever happens to share its array index. Matching is
// greedy by centroid proximity, and shapes of the same kind (solid vs negative)
// are strongly preferred. A shape present in both boards at the same spot maps
// to itself, so it stays perfectly still through the morph. Shapes with no
// counterpart are returned paired with null (they grow from / shrink to their
// own centroid).
function matchRopes(fromRopes, toRopes) {
  const pairs = [];
  const usedTo = new Set();

  // Pre-compute centroids once.
  const fromInfo = fromRopes.map((r) => ({ r, c: r.centroid() }));
  const toInfo = toRopes.map((r, i) => ({ r, c: r.centroid(), i }));

  // Build all candidate pairings, sorted by cost, then assign greedily. This is
  // stable and symmetric enough for the handful of shapes on a board.
  const candidates = [];
  for (let fi = 0; fi < fromInfo.length; fi++) {
    for (const t2 of toInfo) {
      const sameKind = !!fromInfo[fi].r.inverted === !!t2.r.inverted;
      const d =
        distSq(fromInfo[fi].c.x, fromInfo[fi].c.y, t2.c.x, t2.c.y) +
        (sameKind ? 0 : 1e7);
      candidates.push({ fi, ti: t2.i, d });
    }
  }
  candidates.sort((a, b) => a.d - b.d);

  const usedFrom = new Set();
  for (const cand of candidates) {
    if (usedFrom.has(cand.fi) || usedTo.has(cand.ti)) continue;
    usedFrom.add(cand.fi);
    usedTo.add(cand.ti);
    pairs.push([fromRopes[cand.fi], toRopes[cand.ti]]);
  }

  // Leftover shapes that never found a partner.
  for (let fi = 0; fi < fromRopes.length; fi++) {
    if (!usedFrom.has(fi)) pairs.push([fromRopes[fi], null]);
  }
  for (const t2 of toInfo) {
    if (!usedTo.has(t2.i)) pairs.push([null, t2.r]);
  }
  return pairs;
}

// Paint shapes back-to-front by layer z-order, with solids before "negative"
// (hole) shapes within a layer so subtracted regions punch through correctly.
// Each shape composites with its layer's blend mode and effective opacity.
function paintShapes(shapes, ropeThickness) {
  shapes.sort((a, b) => (a.z || 0) - (b.z || 0) || a.invScore - b.invScore);
  for (const s of shapes) {
    blendMode(blendConst(s.blend));
    drawClosedShape(window, s.pts, s.col, ropeThickness, s.opacity);
  }
  blendMode(BLEND);
}

// Builds the interpolated outline + colour for one pair of shapes (either side
// may be missing, in which case the shape grows from / shrinks to its centroid).
function morphPair(a, b, t) {
  const N = animation.sampleCount;
  let pa;
  let pb;
  let colA;
  let colB;
  let invA;
  let invB;

  const effColor = (r) => (r.inverted ? currentColors.bgMain : r.color || currentColors.guide);
  const effOpacity = (r) => {
    const layer = getLayer(r.layerId);
    return (r.opacity != null ? r.opacity : 0.9) * (layer ? layer.opacity : 1);
  };
  // The shape that owns the depth/blend metadata for this pair (prefer `a`).
  const metaRope = a || b;
  const metaLayer = getLayer(metaRope.layerId);

  if (a && b) {
    pa = resampleClosed(a.getOutline(), N);
    pb = resampleClosed(b.getOutline(), N);
    if (pa.length < 3 || pb.length < 3) return null;
    // Match winding direction first, otherwise the outline turns inside-out as
    // it morphs (every point crossing the shape). Then align the start point so
    // matching features travel the shortest path.
    if (signedArea(pa) * signedArea(pb) < 0) pb = pb.slice().reverse();
    pb = rotateArray(pb, bestRotationOffset(pa, pb));
    colA = effColor(a);
    colB = effColor(b);
    invA = a.inverted ? 1 : 0;
    invB = b.inverted ? 1 : 0;
  } else if (a && !b) {
    pa = resampleClosed(a.getOutline(), N);
    if (pa.length < 3) return null;
    const c = pointsCentroid(pa);
    pb = pa.map(() => ({ x: c.x, y: c.y }));
    colA = colB = effColor(a);
    invA = invB = a.inverted ? 1 : 0;
  } else if (!a && b) {
    pb = resampleClosed(b.getOutline(), N);
    if (pb.length < 3) return null;
    const c = pointsCentroid(pb);
    pa = pb.map(() => ({ x: c.x, y: c.y }));
    colA = colB = effColor(b);
    invA = invB = b.inverted ? 1 : 0;
  } else {
    return null;
  }

  const pts = [];
  for (let k = 0; k < N; k++) {
    pts.push({
      x: pa[k].x + (pb[k].x - pa[k].x) * t,
      y: pa[k].y + (pb[k].y - pa[k].y) * t,
    });
  }

  const opA = a ? effOpacity(a) : effOpacity(b);
  const opB = b ? effOpacity(b) : effOpacity(a);

  return {
    pts,
    col: lerpHSB(colA, colB, t),
    invScore: invA + (invB - invA) * t,
    opacity: opA + (opB - opA) * t,
    z: layerZ(metaRope.layerId),
    blend: metaLayer ? metaLayer.blend : "normal",
  };
}

// --- Drawing Functions ---
// Draws the background reference image (editing view only — see bgImage). When
// in background-edit mode, a dashed frame shows it's the thing being moved.
function drawBackgroundImage() {
  if (!bgImage.visible || !bgImage.img) return;
  const w = bgImage.baseW * bgImage.scale;
  const h = bgImage.baseH * bgImage.scale;
  push();
  imageMode(CENTER);
  // White tint with alpha => full-colour image at the chosen opacity (HSB mode).
  tint(0, 0, 100, bgImage.opacity);
  image(bgImage.img, bgImage.x, bgImage.y, w, h);
  noTint();
  if (interactionState.bgEditMode) {
    setLineDash([6, 4]);
    stroke(...currentColors.link, 0.9);
    strokeWeight(1);
    noFill();
    rectMode(CENTER);
    rect(bgImage.x, bgImage.y, w, h);
    setLineDash([]);
  }
  pop();
}

function handleBackground() {
  if (!interactionState.showGrid) return;
  // Reference + snap grid (only shown when the grid is toggled on). Uses the
  // contrast guide colour so it stays visible on any background.
  setLineDash([]);
  stroke(...currentColors.guide, 0.18);
  strokeWeight(0.5);
  const cell = gridSettings.snapCell;
  const startX = gridParams.paddingHorizontal % cell;
  const startY = gridParams.paddingVertical % cell;
  for (let x = startX; x < width; x += cell) {
    line(x, 0, x, height);
  }
  for (let y = startY; y < height; y += cell) {
    line(0, y, width, y);
  }
  noStroke();
}

// --- Elastic wrap relaxation (the classic shrink-wrap behaviour) -------------

// The padded discs a rope can catch on: enabled pegs on its layer (or shared),
// honouring per-circle stroke assignments, inflated by the current slack.
function obstaclesFor(rope, polesList, pad) {
  const out = [];
  for (const pole of polesList) {
    if (!pole.isEnabled || !pole.pos) continue;
    if (pole.layerId != null && pole.layerId !== rope.layerId) continue;
    if (pole.assignedRopeUid != null && pole.assignedRopeUid !== rope.uid)
      continue;
    out.push({
      x: pole.pos.x,
      y: pole.pos.y,
      r: pole.radius + pad,
    });
  }
  return out;
}

// Cheap change signature over everything that affects the wraps. While it is
// unchanged, settled ropes sleep — the steady state does zero physics work and
// therefore cannot drift, shake or burn CPU.
let lastGeometrySig = null;
function polesSignature(pad) {
  let h = pad * 0.7071 + poles.length * 977;
  for (const p of poles) {
    if (!p.pos) continue;
    h +=
      p.pos.x * 12.9898 +
      p.pos.y * 78.233 +
      p.radius * 37.719 +
      (p.isEnabled ? 17.29 : 3.31) +
      (p.layerId == null ? 0 : p.layerId * 5.113) +
      (p.assignedRopeUid == null ? 0 : p.assignedRopeUid * 2.741) +
      p.puid * 0.1234;
  }
  return h;
}

// Relaxes every awake rope; wakes everything when pegs / slack change. A rope
// that has settled is skipped entirely until something wakes it.
function updateGeometry() {
  const pad = currentSlackPad();
  const drag = interactionState.ropeDrag;
  const sig = polesSignature(pad);
  const changed = sig !== lastGeometrySig;
  lastGeometrySig = sig;

  for (const rope of ropes) {
    if (rope.frozen) continue;
    if (changed) rope.wake();
    const isDragged = drag && drag.rope === rope;
    if (isDragged) rope.movePin(mouseX, mouseY);
    if (rope.settled) continue;
    rope.relax(obstaclesFor(rope, poles, pad), isDragged);
  }
}

// Starts dragging a line: pins a short span of the chain to the cursor so a
// region of the string follows it rigidly and can be draped over other pegs.
function beginRopeDrag(rope, x, y) {
  selectedRope = rope;
  selectedPoles = [];
  for (const r of ropes) r.selected = r === rope;
  rope.beginPin(x, y);
  interactionState.ropeDrag = { rope };
  syncShapeControls();
}

// Ends a line drag: releases the pin and lets the band settle onto whatever
// it was draped over (or dropped on the trashcan: deletes the line).
function endRopeDrag(deleteRope) {
  const drag = interactionState.ropeDrag;
  interactionState.ropeDrag = null;
  if (!drag || !drag.rope) return;
  const rope = drag.rope;
  rope.endPin();
  if (deleteRope) {
    const i = ropes.indexOf(rope);
    if (i > -1) {
      releaseAssignments(rope.uid);
      ropes.splice(i, 1);
      for (let j = i; j < ropes.length; j++) ropes[j].id = j;
    }
    selectedRope = null;
  }
  saveState();
}

// Builds a Rope from a hand-drawn loop. The chain then relaxes onto the pegs
// over the next frames (the visible tightening). Loops that don't wrap at
// least one peg are discarded so stray scribbles don't leave junk shapes.
function createRopeFromDrawn(pts) {
  if (layerLocked(activeLayerId)) return null; // locked layer: no new lines
  if (!pts || pts.length < 3) return null;
  const rope = new Rope(ropes.length, pts);
  rope.color = activeColor ? [...activeColor] : null;
  rope.opacity = activeOpacity;
  rope.layerId = activeLayerId;
  rope.inverted = interactionState.drawNegative;
  // Must catch at least one of the pegs it can interact with.
  const pegs = poles.filter(
    (p) =>
      p.isEnabled &&
      p.pos &&
      (p.layerId == null || p.layerId === rope.layerId)
  );
  if (!loopWrapsAnyPole(rope.outline, pegs)) return null;
  rope.wake();
  return rope;
}

// True when a peg belongs to the active layer (or to no layer at all, i.e. a
// shared peg from an older project). Pegs are layer-focused: you only see and
// edit the active layer's pegs, so deleting one never touches another layer.
function poleOnActiveLayer(p) {
  return p.layerId == null || p.layerId === activeLayerId;
}

// True when a peg may be selected/moved right now (visible AND not locked).
function poleIsEditable(p) {
  if (!poleOnActiveLayer(p)) return false;
  return !layerLocked(p.layerId == null ? activeLayerId : p.layerId);
}

// True when a rope can be edited/selected right now: it lives on the ACTIVE
// layer, that layer isn't locked, and it isn't a frozen depth copy. Selecting
// a layer scopes editing to that layer only.
function ropeIsEditable(r) {
  return !r.frozen && r.layerId === activeLayerId && !layerLocked(r.layerId);
}

function drawPoles() {
  for (let pole of poles) {
    if (!poleOnActiveLayer(pole)) continue;
    pole.draw();
  }
}

// Draws the shapes layer by layer, back to front. Each layer is composited with
// its own blend mode (Normal or Multiply) and opacity, so stacked translucent
// colours blend into new colours and depth reads correctly.
function drawRopes(ropeThickness) {
  drawRopesOnly(ropeThickness);
  drawSketchLine();
}

// The shape stack only (no in-progress sketch line). Drawn layer by layer, back
// to front, each composited with its own canvas blend mode + opacity.
function drawRopesOnly(ropeThickness) {
  for (const layer of layers) {
    if (!layer.visible) continue;
    const inLayer = ropes.filter((r) => r.layerId === layer.id);
    if (inLayer.length === 0) continue;
    // MULTIPLY darken-blends overlaps (colour reference); SCREEN lighten-blends
    // (dark depth-grid look); NORMAL is straight alpha-over.
    blendMode(blendConst(layer.blend));
    for (const rope of inLayer) {
      // Depth-grid copies keep their own width; live shapes track the LAYER's
      // line width.
      if (!rope.frozen) rope.strokeW = layerLineWidth(layer);
      rope.draw(window, layer.opacity);
    }
    blendMode(BLEND);
  }
}

// The in-progress pen trace (a thin guide line that follows the cursor).
function drawSketchLine() {
  if (
    interactionState.currentMode === "rope" &&
    interactionState.isDrawingRope &&
    currentRopePoints.length > 0
  ) {
    stroke(...(activeColor || currentColors.link));
    strokeWeight(1.5);
    noFill();
    beginShape();
    for (let p of currentRopePoints) vertex(p.x, p.y);
    vertex(mouseX, mouseY);
    endShape();
  }
}

// Circle-tool preview: a dashed ghost of the circle you'd drop, plus a small
// crosshair, snapped to the grid when it's on.
function drawCreatePoleCrosshair() {
  if (interactionState.tool !== "circle") return;
  if (interactionState.newCircle) return; // already placing one
  if (mouseX < 0 || mouseX > width || mouseY < 0 || mouseY > height) return;
  // Over a selectable object the tool is "deactivated" — hide the ghost so it's
  // clear no circle will be dropped here.
  if (selectableAtPoint(mouseX, mouseY)) return;

  const s = snapPoint(mouseX, mouseY);
  noFill();
  setLineDash([4, 4]);
  stroke(...currentColors.link, 0.5);
  strokeWeight(1);
  ellipse(s.x, s.y, poleSettings.defaultRadius * 2, poleSettings.defaultRadius * 2);
  setLineDash([]);
  stroke(...currentColors.link, 0.7);
  line(s.x - 6, s.y, s.x + 6, s.y);
  line(s.x, s.y - 6, s.x, s.y + 6);
  noStroke();
}

function ropeByUid(uid) {
  for (const r of ropes) if (r.uid === uid) return r;
  return null;
}

// Nearest point on a rope's outline to (x,y), as {x,y}.
function nearestPointOnRope(rope, x, y) {
  let best = null;
  let bestSq = Infinity;
  const pts = rope.getOutline();
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq > 0 ? ((x - a.x) * dx + (y - a.y) * dy) / lenSq : 0;
    t = constrain(t, 0, 1);
    const cx = a.x + t * dx;
    const cy = a.y + t * dy;
    const dSq = distSq(x, y, cx, cy);
    if (dSq < bestSq) {
      bestSq = dSq;
      best = { x: cx, y: cy };
    }
  }
  return best;
}

// Traces a rope's outline as a stroke-only overlay (used to highlight an
// assigned / targeted stroke without disturbing its fill).
function outlineRope(rope, col, weight) {
  const ctx = drawingContext;
  ctx.save();
  ctx.setLineDash([]);
  ctx.strokeStyle = cssColor(col, col.length > 3 ? col[3] : 1);
  ctx.lineWidth = weight;
  ctx.beginPath();
  rope.tracePathInto(ctx);
  ctx.stroke();
  ctx.restore();
}

// Visualises circle→stroke bindings: if a selected circle carries an assignment
// (e.g. from a loaded project), highlights its assigned stroke and draws a
// connector. Assignment is no longer authored in the UI, so this is normally
// dormant.
function drawAssignments() {
  if (animation.playing) return;
  const accent = currentColors.link;

  for (const p of selectedPoles) {
    if (p.assignedRopeUid == null) continue;
    const rope = ropeByUid(p.assignedRopeUid);
    if (!rope) continue;
    const np = nearestPointOnRope(rope, p.pos.x, p.pos.y);
    if (np) {
      setLineDash([4, 4]);
      stroke(...accent, 0.55);
      strokeWeight(1.2);
      line(p.pos.x, p.pos.y, np.x, np.y);
      setLineDash([]);
      noStroke();
      fill(...accent, 0.8);
      ellipse(np.x, np.y, 5, 5);
    }
    outlineRope(rope, [...accent, 0.9], 2.5);
  }
  setLineDash([]);
  noStroke();
}

// Dashed full-canvas smart guides shown while a dragged circle is snapping.
// Peg-alignment guides are dashed; page centre/edge guides are dotted.
function drawAlignGuides() {
  if (!interactionState.alignGuides || interactionState.alignGuides.length === 0)
    return;
  strokeWeight(1);
  for (const g of interactionState.alignGuides) {
    setLineDash(g.kind === "peg" ? [5, 4] : [2, 4]);
    stroke(...currentColors.link, g.kind === "peg" ? 0.75 : 0.55);
    if (g.axis === "v") line(g.at, 0, g.at, height);
    else line(0, g.at, width, g.at);
  }
  setLineDash([]);
  noStroke();
}

function drawSelectionBox() {
  if (interactionState.isDraggingSelection) {
    stroke(color(...currentColors.link, 0.25));
    fill(color(...currentColors.link, 0.05));
    strokeWeight(1);
    setLineDash([3, 3]);
    rect(
      min(interactionState.selectionStartX, interactionState.selectionEndX),
      min(interactionState.selectionStartY, interactionState.selectionEndY),
      abs(interactionState.selectionStartX - interactionState.selectionEndX),
      abs(interactionState.selectionStartY - interactionState.selectionEndY)
    );
  }
  setLineDash([]);
  noStroke();
}

// Delete target in the BOTTOM-LEFT corner. Shown whenever a line is being
// dragged (any tool); dropping a line here deletes it.
function drawTrashcan() {
  if (!interactionState.ropeDrag) return;
  const cx = 0;
  const cy = sketchDimensions.height;
  const over = interactionState.isDraggingOverTrashcan;
  const alpha = over ? 0.95 : 0.5;

  setLineDash([3, 3]);
  stroke(...currentColors.link, alpha);
  fill(...currentColors.link, over ? 0.18 : 0.05);
  strokeWeight(1);
  ellipse(cx, cy, trashcan.r);
  setLineDash([]);
  noStroke();
  fill(...currentColors.link, alpha);
  // An X mark inside the corner area.
  drawCross(cx + 34, cy - 34, over ? 26 : 16, 1, 45);
}

function updateUIText() {
  if (animation.playing) {
    uiElements.textSelectedMode.textContent = "ANIMATION PLAYING";
    uiElements.textSelectedInfo.innerHTML =
      "Morphing board to board. Press space to stop.";
    uiElements.textSelectedStatus.innerHTML = "";
    uiElements.textSelectedMeta.innerHTML = "Boards: " + frames.length;
    uiElements.textSelectedSnap.innerHTML = "";
    uiElements.textSelectedPole.innerHTML = "";
    uiElements.textSelectedWireframe.innerHTML = "";
    return;
  }

  const toolNames = {
    select: "SELECT / EDIT",
    circle: "CIRCLE",
    pen: "TRACE LINE",
  };
  const toolInfo = {
    select: "Drag circles to move (guides snap) · grab a line to reshape it",
    circle: "Click to drop a circle · drag out to set its radius",
    pen: "Drag a loose loop around pegs — it pulls itself taut around them",
  };

  uiElements.textSelectedMode.textContent = toolNames[interactionState.tool] || "";
  uiElements.textSelectedInfo.innerHTML = toolInfo[interactionState.tool] || "";
  uiElements.textSelectedSnap.innerHTML =
    "Grid: " +
    (interactionState.showGrid
      ? '<span class="text-link">ON</span>'
      : "OFF");

  if (selectedPoles.length > 0) {
    uiElements.textSelectedStatus.innerHTML =
      "Selected circle(s): " + selectedPoles.length;
    uiElements.textSelectedMeta.innerHTML =
      "Radius: " + textRadius.toFixed(1) + " · del to remove";
  } else if (selectedRope) {
    uiElements.textSelectedStatus.innerHTML = "Line selected";
    uiElements.textSelectedMeta.innerHTML = "(n) negative · del to remove";
  } else {
    uiElements.textSelectedStatus.innerHTML = "";
    uiElements.textSelectedMeta.innerHTML =
      "Board " + (currentFrameIndex + 1) + " of " + frames.length;
  }
  uiElements.textSelectedPole.innerHTML = "";
  uiElements.textSelectedWireframe.innerHTML =
    "(w) wireframe: " +
    (renderState.ropeRenderModes[renderState.currentRopeRenderModeIndex] ===
    "wireframe"
      ? '<span class="text-link">ON</span>'
      : "OFF");
}

// --- UI Initialization ---

function initializeUI() {
  uiElements.thresholdSlider = document.getElementById("threshold-slider");
  uiElements.offsetSlider = document.getElementById("offset-slider");
  uiElements.chaosSlider = document.getElementById("chaos-slider");
  uiElements.strokeSlider = document.getElementById("stroke-slider");
  uiElements.colorPicker = document.getElementById("color-picker");
  uiElements.speedSlider = document.getElementById("speed-slider");
  uiElements.frameStrip = document.getElementById("frame-strip");
  uiElements.playButton = document.getElementById("ui-play");

  uiElements.offsetSlider.value = gridSettings.rows;
  uiElements.chaosSlider.value = gridSettings.cols;

  uiElements.thresholdSlider.addEventListener("input", () => {
    document.querySelector(".threshhold-output").textContent =
      uiElements.thresholdSlider.value;
  });
  // Rows/cols configure the peg-grid generator; it's applied on demand via the
  // "fill peg grid" button, not on every slider nudge.
  uiElements.offsetSlider.addEventListener("input", () => {
    gridSettings.rows = parseInt(uiElements.offsetSlider.value, 10) || gridSettings.rows;
    document.querySelector(".offset-output").textContent =
      uiElements.offsetSlider.value;
  });
  uiElements.chaosSlider.addEventListener("input", () => {
    gridSettings.cols = parseInt(uiElements.chaosSlider.value, 10) || gridSettings.cols;
    document.querySelector(".chaos-output").textContent =
      uiElements.chaosSlider.value;
  });
  // The global Style "line width" slider sets the line width on EVERY layer (the
  // per-layer "line" control in each layer block changes only that layer).
  uiElements.strokeSlider.addEventListener("input", () => {
    const v = parseFloat(uiElements.strokeSlider.value);
    for (const L of layers) if (!L.isDepth) L.lineWidth = v;
    document.querySelector(".stroke-output").textContent =
      uiElements.strokeSlider.value;
    // Mirror onto every layer's panel line-width control (no full rebuild).
    document.querySelectorAll(".layer-lw").forEach((el) => (el.value = v));
    document.querySelectorAll(".layer-lw-num").forEach((el) => {
      if (document.activeElement !== el) el.value = v;
    });
  });

  // Colour picker: sets the colour of the selected shape (or the colour that
  // new shapes will be drawn in).
  if (uiElements.colorPicker) {
    if (activeColor) uiElements.colorPicker.value = hsbToHex(activeColor);
    uiElements.colorPicker.addEventListener("input", () => {
      activeColor = hexToHsb(uiElements.colorPicker.value);
      if (selectedRope) {
        selectedRope.color = [...activeColor];
        saveState();
      } else {
        // No single line selected -> this pick is the active layer's working
        // colour. Remember it so coming back to the layer restores it.
        rememberInkOnActiveLayer();
      }
    });
    // Once the pick settles, refresh the Layers panel so each layer's swatch
    // reflects its shapes' colour.
    uiElements.colorPicker.addEventListener("change", () => rebuildLayerPanel());
  }

  // Animation speed slider drives the per-transition duration.
  if (uiElements.speedSlider) {
    uiElements.speedSlider.addEventListener("input", () => {
      animation.duration = parseFloat(uiElements.speedSlider.value);
      const out = document.querySelector(".speed-output");
      if (out) out.textContent = animation.duration.toFixed(1) + "s";
    });
    animation.duration = parseFloat(uiElements.speedSlider.value);
  }

  const loopToggle = document.getElementById("loop-toggle");
  if (loopToggle) {
    loopToggle.checked = animation.loop;
    loopToggle.addEventListener("change", () => {
      animation.loop = loopToggle.checked;
    });
  }

  // "Draw negative" mode: new shapes are drawn directly as cut-outs.
  const drawNegToggle = document.getElementById("draw-negative-toggle");
  if (drawNegToggle) {
    drawNegToggle.checked = interactionState.drawNegative;
    drawNegToggle.addEventListener("change", () => {
      interactionState.drawNegative = drawNegToggle.checked;
      syncRailToggles();
    });
  }

  updateSliderOutputs();

  document.getElementById("ui-reset").addEventListener("click", clearRopes);
  document.getElementById("ui-record").addEventListener("click", resetGrid);
  document.getElementById("ui-undo").addEventListener("click", undoLastAction);
  document.getElementById("ui-redo").addEventListener("click", redoLastAction);

  // Project save / open.
  addClickHandler("ui-save", saveProject);
  addClickHandler("ui-open", openProjectFile);
  const projectFile = document.getElementById("project-file");
  if (projectFile)
    projectFile.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          loadProject(JSON.parse(reader.result));
        } catch (err) {
          alert("Couldn't read that project file.");
        }
      };
      reader.readAsText(file);
    });

  // Frame controls
  addClickHandler("ui-frame-add", addFrame);
  addClickHandler("ui-frame-dup", duplicateFrame);
  addClickHandler("ui-frame-remove", removeFrame);

  // Shape controls
  addClickHandler("ui-play", toggleAnimation);
  initRandomControls();

  initBackgroundControls();
  initLayersDepthAndCanvas();
  initStripeControls();
  initToolsAndExport();
  initTooltips();
  initTour();

  uiElements.textSelectedPole = document.getElementById("textSelectedPole");
  uiElements.textSelectedMode = document.getElementById("textSelectedMode");
  uiElements.textSelectedSnap = document.getElementById("textSelectedSnap");
  uiElements.textSelectedStatus = document.getElementById("textSelectedStatus");
  uiElements.textSelectedInfo = document.getElementById("textSelectedInfo");
  uiElements.textSelectedMeta = document.getElementById("textSelectedMeta");
  uiElements.textSelectedWireframe = document.getElementById(
    "textSelectedWireframe"
  );
}

function addClickHandler(id, fn) {
  const el = document.getElementById(id);
  if (el) el.addEventListener("click", fn);
}

// Wires the Style panel's striped-fill controls (toggle + width / gap / angle).
function initStripeControls() {
  const tog = document.getElementById("stripe-toggle");
  if (tog) {
    tog.checked = stripeSettings.enabled;
    tog.addEventListener("change", () => (stripeSettings.enabled = tog.checked));
  }
  const bind = (id, outSel, apply, init) => {
    const el = document.getElementById(id);
    if (!el) return;
    const out = document.querySelector(outSel);
    if (init != null) el.value = init;
    if (out) out.textContent = el.value;
    el.addEventListener("input", () => {
      apply(parseFloat(el.value));
      if (out) out.textContent = el.value;
    });
  };
  bind("stripe-width-slider", ".stripe-width-output", (v) => (stripeSettings.width = v), stripeSettings.width);
  bind("stripe-gap-slider", ".stripe-gap-output", (v) => (stripeSettings.gap = v), stripeSettings.gap);
}

function updateSliderOutputs() {
  document.querySelector(".threshhold-output").textContent =
    uiElements.thresholdSlider.value;
  document.querySelector(".offset-output").textContent =
    uiElements.offsetSlider.value;
  document.querySelector(".chaos-output").textContent =
    uiElements.chaosSlider.value;
  document.querySelector(".stroke-output").textContent =
    uiElements.strokeSlider.value;
  const speedOut = document.querySelector(".speed-output");
  if (speedOut && uiElements.speedSlider)
    speedOut.textContent = parseFloat(uiElements.speedSlider.value).toFixed(1) + "s";
}

// --- Selection operations (shared by keyboard + inspector buttons) ---

// Deletes whatever is selected: circles first, else the selected line.
function deleteSelection() {
  if (selectedPoles.length > 0) {
    deletePoles(selectedPoles);
    selectedPoles = [];
    saveState();
  } else if (selectedRope) {
    const i = ropes.indexOf(selectedRope);
    if (i > -1) {
      releaseAssignments(selectedRope.uid);
      ropes.splice(i, 1);
      for (let j = i; j < ropes.length; j++) ropes[j].id = j;
    }
    selectedRope = null;
    saveState();
  }
}

// Enables/disables the selected circles (an off peg is ignored by strings).
function toggleSelectedPoles() {
  if (selectedPoles.length === 0) return;
  for (const pole of selectedPoles) pole.isEnabled = !pole.isEnabled;
  saveState();
}

// Toggles the render mode (wireframe outline vs solid fill) and syncs the
// rail button state.
function toggleWireframe() {
  renderState.currentRopeRenderModeIndex =
    (renderState.currentRopeRenderModeIndex + 1) %
    renderState.ropeRenderModes.length;
  syncRailToggles();
}

// Mirrors the current view states onto the rail toggle buttons.
function syncRailToggles() {
  const wire = document.getElementById("rail-wire");
  if (wire)
    wire.classList.toggle(
      "on",
      renderState.ropeRenderModes[renderState.currentRopeRenderModeIndex] ===
        "wireframe"
    );
  const grid = document.getElementById("rail-grid");
  if (grid) grid.classList.toggle("on", interactionState.showGrid);
  const neg = document.getElementById("rail-negative");
  if (neg) neg.classList.toggle("on", interactionState.drawNegative);
}

// --- Shape Operations (colour / subtract / shift) ---

// Toggle the selected shape between solid and "negative" (subtracts itself from
// shapes underneath — e.g. punch a circle out of a square).
function toggleSubtractSelected() {
  if (!selectedRope) return;
  selectedRope.inverted = !selectedRope.inverted;
  saveState();
}

// Shift (nudge) the whole selected shape by a pixel delta; the relaxation
// re-wraps it around whatever it lands on.
function shiftSelected(dx, dy) {
  if (!selectedRope) return;
  for (const p of selectedRope.outline) {
    p.x += dx;
    p.y += dy;
  }
  selectedRope.wake();
}

// --- Random shapes ---
// Tweakable parameters for the random generator (Random panel):
//  - weave: 0..1, how deep the boundary dips between pegs (higher = more
//    interwoven / threads further in toward the pegs).
//  - detail: harmonic count — higher = more lobes / a more intricate boundary.
//  - coverage: 0..1, the largest fraction of the layer's pegs a shape may span
//    (lower = smaller, more local shapes).
const randomSettings = {
  weave: 0.6,
  detail: 4,
  coverage: 0.7,
  // How many strands are generated per target layer per press. High values
  // stack interwoven wraps into a dense, layered composition.
  density: 3,
  // "active" = only the selected layer; "all" = every non-depth layer (each keeps
  // its own colour / line width — only the shape changes).
  scope: "active",
  // Colour behaviour for generated shapes (palette = process-ink palette):
  //  "keep"    — each layer keeps its own colour (only the shape changes);
  //  "varied"  — a random palette colour per layer, all different;
  //  "uniform" — one random palette colour applied to every target layer.
  colourMode: "keep",
};

// Adds ONE random woven shape per TARGET layer. The scope setting decides the
// targets: "active" = just the selected layer; "all" = every non-depth layer. In
// every case each shape keeps its layer's presets — only the SHAPE changes:
// colour stays the layer's own colour (so a red layer stays red, a blue layer
// stays blue), line width is the layer's, opacity the active per-shape value.
// Pressing again first DELETES the random shapes it put on the target layers, so
// it regenerates from scratch instead of stacking (other layers and any
// hand-drawn lines are left untouched).
function addRandomShapePerLayer() {
  const targets =
    randomSettings.scope === "all"
      ? layers.filter((l) => !l.isDepth)
      : [getLayer(activeLayerId)].filter((l) => l && !l.isDepth);
  if (targets.length === 0) return;

  // Capture each target layer's colour BEFORE removing its old shapes, so a
  // layer whose only colour came from its (about-to-be-replaced) random shape
  // still keeps that colour.
  const colourOf = new Map();
  for (const layer of targets) colourOf.set(layer.id, layerColor(layer));

  // Colour source for this run:
  //  - "varied": a SHUFFLED palette queue so no two layers get the same colour;
  //  - "uniform": one random palette colour shared by every target layer;
  //  - otherwise ("keep"): each layer's own captured colour.
  const mode = randomSettings.colourMode;
  let colQueue =
    mode === "varied" && INK_PALETTE.length ? shuffle(INK_PALETTE.slice()) : null;
  let colIdx = 0;
  const uniformCol =
    mode === "uniform" && INK_PALETTE.length
      ? hexToHsb(INK_PALETTE[Math.floor(random(INK_PALETTE.length))])
      : null;

  const targetIds = new Set(targets.map((l) => l.id));
  for (const f of frames)
    f.ropes = f.ropes.filter(
      (r) => !(r.generatedRandom && targetIds.has(r.layerId))
    );
  ropes = frames[currentFrameIndex].ropes;
  selectedRope = null;

  for (const layer of targets) {
    const pegs = poles.filter(
      (p) => p.isEnabled && (p.layerId === layer.id || p.layerId == null)
    );
    if (pegs.length === 0) continue;

    // Colour per the selected mode; when a palette colour is used the layer
    // adopts it so its swatch follows.
    let col;
    if (uniformCol) {
      col = uniformCol;
      layer.color = [...col];
    } else if (colQueue) {
      if (colIdx >= colQueue.length) {
        colQueue = shuffle(INK_PALETTE.slice());
        colIdx = 0;
      }
      col = hexToHsb(colQueue[colIdx++]);
      layer.color = [...col];
    } else {
      col = colourOf.get(layer.id);
    }

    // Density strands per layer, each a fresh random contact sequence —
    // stacked they read as dense, interwoven wrapping rather than one loop.
    const strands = constrain(Math.round(randomSettings.density), 1, 12);
    for (let s = 0; s < strands; s++) {
      const rope = randomWovenRope(pegs, layer.id);
      if (!rope) continue;
      rope.color = col ? [...col] : null;
      rope.opacity = activeOpacity;
      rope.inverted = interactionState.drawNegative;
      rope.generatedRandom = true;
      rope.id = ropes.length;
      ropes.push(rope);
    }
  }
  commitFrame();
  saveState();
  rebuildLayerPanel();
}

// One random strand: a woven seed path through a random sub-cluster of pegs
// (bulges around wrapped pegs, slits dipping toward "pocket" pegs), which the
// relaxation then shrink-wraps. Interweave controls how many pockets there
// are; complexity adds harmonics-like irregularity via the anchor jitter.
function randomWovenRope(pegs, layerId) {
  const path = randomWovenPath(pegs);
  if (!path || path.length < 3) return null;
  const rope = new Rope(ropes.length, path);
  rope.layerId = layerId;
  rope.wake();
  return rope;
}

// A random closed path that WEAVES through a random sub-cluster of pegs
// instead of hugging the outer hull (ported from the classic generator).
function randomWovenPath(pegs) {
  const subset = randomPegSubset(pegs);
  if (subset.length === 0) return null;
  let cx = 0;
  let cy = 0;
  for (const p of subset) {
    cx += p.pos.x;
    cy += p.pos.y;
  }
  cx /= subset.length;
  cy /= subset.length;
  let maxR = 0;
  for (const p of subset) {
    const d = dist(cx, cy, p.pos.x, p.pos.y) + p.radius;
    if (d > maxR) maxR = d;
  }
  maxR = Math.max(30, maxR + 22);
  const w = constrain(randomSettings.weave, 0, 1);
  const margin = 9;

  // Sorted by angle, alternate pegs become pockets with probability `weave`:
  // the boundary dips toward them (they end up just outside the loop and hold
  // the dent), while wrapped pegs sit inside near the outer extent.
  const anchors = subset
    .map((p) => ({
      ang: Math.atan2(p.pos.y - cy, p.pos.x - cx),
      d: dist(cx, cy, p.pos.x, p.pos.y),
      r: p.radius,
    }))
    .sort((a, b) => a.ang - b.ang);
  let pockets = 0;
  const jitter = 0.02 * constrain(randomSettings.detail, 1, 8);
  anchors.forEach((an, i) => {
    const pocket = i % 2 === 1 && random() < w;
    if (pocket) {
      an.rad = Math.max(8, an.d - an.r - margin);
      pockets++;
    } else {
      an.rad = maxR * random(0.9 - jitter, 1.0);
    }
  });
  if (pockets === 0) {
    for (const an of anchors) an.rad = maxR * random(0.82, 1);
  }

  const N = Math.max(80, anchors.length * 8, Math.round(maxR / 3));
  const pts = [];
  for (let i = 0; i < N; i++) {
    const a = -Math.PI + (i / N) * Math.PI * 2;
    pts.push({
      x: cx + Math.cos(a) * radiusAtAngle(anchors, a),
      y: cy + Math.sin(a) * radiusAtAngle(anchors, a),
    });
  }
  return pts;
}

// Smoothly interpolates an anchor radius (`an.rad` at angle `an.ang`) to an
// arbitrary angle, wrapping around the full circle (anchors sorted by angle).
function radiusAtAngle(anchors, a) {
  const n = anchors.length;
  if (n === 0) return 0;
  if (n === 1) return anchors[0].rad;
  let loi = n - 1;
  for (let k = 0; k < n; k++) if (anchors[k].ang <= a) loi = k;
  const hii = (loi + 1) % n;
  let aLo = anchors[loi].ang;
  let aHi = anchors[hii].ang;
  if (aHi <= aLo) aHi += Math.PI * 2;
  let aa = a < aLo ? a + Math.PI * 2 : a;
  let t = (aa - aLo) / (aHi - aLo || 1);
  t = t * t * (3 - 2 * t); // smoothstep
  return anchors[loi].rad + (anchors[hii].rad - anchors[loi].rad) * t;
}

// A random subset (sub-cluster) of pegs: the k pegs nearest a random seed peg,
// with k random. Different presses wrap a different set of pegs, which is what
// makes the SETTLED shapes genuinely vary (the shrink-wrap otherwise relaxes any
// starting shape to a similar wrap of the same pegs).
function randomPegSubset(pegs) {
  if (pegs.length <= 3) return pegs.slice();
  const seed = pegs[Math.floor(random(pegs.length))];
  const maxK = Math.max(
    3,
    Math.round(pegs.length * constrain(randomSettings.coverage, 0.05, 1))
  );
  const k = Math.max(3, Math.round(random(3, maxK + 1)));
  return pegs
    .slice()
    .sort(
      (a, b) =>
        distSq(seed.pos.x, seed.pos.y, a.pos.x, a.pos.y) -
        distSq(seed.pos.x, seed.pos.y, b.pos.x, b.pos.y)
    )
    .slice(0, k);
}

// Wires the Random panel: the three parameter sliders (interweave / complexity /
// coverage) and the "random" button.
function initRandomControls() {
  const bind = (id, outSel, apply, fmtToSlider) => {
    const el = document.getElementById(id);
    if (!el) return;
    const out = document.querySelector(outSel);
    if (fmtToSlider != null) el.value = fmtToSlider;
    if (out) out.textContent = el.value;
    el.addEventListener("input", () => {
      apply(parseFloat(el.value));
      if (out) out.textContent = el.value;
    });
  };
  bind(
    "rnd-density-slider",
    ".rnd-density-output",
    (v) => (randomSettings.density = Math.round(v)),
    randomSettings.density
  );
  bind(
    "rnd-weave-slider",
    ".rnd-weave-output",
    (v) => (randomSettings.weave = v / 100),
    Math.round(randomSettings.weave * 100)
  );
  bind(
    "rnd-detail-slider",
    ".rnd-detail-output",
    (v) => (randomSettings.detail = Math.round(v)),
    randomSettings.detail
  );
  bind(
    "rnd-coverage-slider",
    ".rnd-coverage-output",
    (v) => (randomSettings.coverage = v / 100),
    Math.round(randomSettings.coverage * 100)
  );
  const scope = document.getElementById("rnd-scope");
  if (scope) {
    scope.value = randomSettings.scope;
    scope.addEventListener("change", () => (randomSettings.scope = scope.value));
  }
  const rndCol = document.getElementById("rnd-colours");
  if (rndCol) {
    rndCol.value = randomSettings.colourMode;
    rndCol.addEventListener(
      "change",
      () => (randomSettings.colourMode = rndCol.value)
    );
  }
  addClickHandler("ui-random-shapes", addRandomShapePerLayer);
}

// --- Depth grids (brightness falloff) ---
// A depth grid stacks copies of the current shapes behind the live "front"
// layer, each step pushed deeper, fading toward the background colour — the way
// the black-and-white reference fakes depth: bright in front, progressively
// darker toward the back. The copies are frozen (no physics) so they hold still.
const depthGrid = {
  steps: 6, // how many depth copies stacked behind the front (capped low)
  falloff: 0.16, // brightness lerp toward the background per step (0..1)
  offset: 7, // pixel shift per step (parallax)
  rotate: 2, // degrees of rotation per step
  active: false, // once built, depth re-applies live as the values change
};
const DEPTH_MAX_STEPS = 12; // keep the number of generated copies controlled

// Rotates a rope's outline about its centroid by `deg` then translates it
// (used for the frozen depth-grid copies).
function transformRopeJoints(rope, dx, dy, deg) {
  const c = rope.centroid();
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rot = (p) => {
    const x = p.x - c.x;
    const y = p.y - c.y;
    p.x = c.x + x * cos - y * sin + dx;
    p.y = c.y + x * sin + y * cos + dy;
  };
  for (const p of rope.outline) rot(p);
  for (const p of rope.drawnPath) rot(p);
}

// Removes the current depth grid (all frozen copies + the single depth layer)
// without touching the live front shapes or recording undo. Used internally
// before every rebuild so depth stays a clean, single, re-derived layer.
function clearDepthGridSilent() {
  for (const f of frames) f.ropes = f.ropes.filter((r) => !r.frozen);
  ropes = frames[currentFrameIndex].ropes;
  layers = layers.filter((l) => !l.isDepth);
  ensureLayers();
}

// (Re)builds the depth grid from the live shapes into ONE layer behind the
// active/front layer: `steps` progressively darker, offset, rotated FROZEN
// copies, deepest first. Front stays brightest; each copy fades toward the
// background colour (the brightness‑falloff depth fake of the B&W reference).
// `silent` skips the undo snapshot — used while a slider is being dragged.
function buildDepthGrid(silent) {
  clearDepthGridSilent();
  const source = ropes.filter((r) => !r.frozen);
  if (source.length === 0) {
    if (!silent) {
      depthGrid.active = false;
      alert("Draw at least one shape first, then build a depth grid from it.");
    }
    rebuildLayerPanel();
    return;
  }
  depthGrid.active = true;
  const steps = constrain(Math.round(depthGrid.steps), 1, DEPTH_MAX_STEPS);
  const falloff = depthGrid.falloff;

  const depthLayer = makeLayer("Depth");
  depthLayer.isDepth = true;
  depthLayer.autoBlend = false; // depth picks its own blend from the bg below
  // On a dark canvas, SCREEN (additive) brightens overlaps like the black depth
  // reference; on a light canvas straight alpha-over reads as depth.
  depthLayer.blend = currentColors.bgMain[2] < 50 ? "screen" : "normal";
  const at = Math.max(0, layers.findIndex((l) => l.id === activeLayerId));
  layers.splice(at, 0, depthLayer);

  // Deepest copy first so the depth layer's array order runs back → front.
  for (let k = steps; k >= 1; k--) {
    const factor = Math.min(1, k * falloff); // 0 = front colour, 1 = background
    for (const src of source) {
      const copy = deepCopyRope(src);
      copy.uid = nextRopeUid();
      copy.frozen = true;
      copy.selected = false;
      copy.layerId = depthLayer.id;
      const base = src.color || currentColors.guide;
      copy.color = lerpHSB(base, currentColors.bgMain, factor);
      copy.opacity = constrain((src.opacity != null ? src.opacity : 0.9) * (1 - factor * 0.25), 0.05, 1);
      transformRopeJoints(copy, k * depthGrid.offset, k * depthGrid.offset, k * depthGrid.rotate);
      ropes.push(copy);
    }
  }
  commitFrame();
  rebuildLayerPanel();
  if (!silent) saveState();
}

// Re-applies the depth grid live when a depth value changes, but only once it's
// been turned on (built at least once) and there are live shapes to derive from.
function applyDepthGridLive(silent) {
  if (!depthGrid.active) return;
  buildDepthGrid(silent);
}

// Removes the depth grid and turns live re-apply off.
function clearDepthGrid() {
  depthGrid.active = false;
  clearDepthGridSilent();
  rebuildLayerPanel();
  saveState();
}

// --- State Management ---

function resetUndo() {
  undoStack = [];
  redoStack = [];
  saveState();
}

function saveState() {
  const lastSavedState =
    undoStack.length > 0 ? undoStack[undoStack.length - 1] : null;
  const currentStateForComparison = { ropes, poles };
  if (
    lastSavedState &&
    areStatesEqual(currentStateForComparison, lastSavedState)
  ) {
    console.log("State has not changed. Not saving.");
    return;
  }
  const stateToSave = {
    ropes: ropes.map((rope) => deepCopyRope(rope)),
    poles: poles.map((pole) => deepCopyPole(pole)),
    // Snapshot the frame of reference too: restoring a state captured at a
    // different canvas size must rescale, never paste tiny/huge boards.
    canvasW: width,
    canvasH: height,
    grid: {
      rows: gridSettings.rows,
      cols: gridSettings.cols,
      cellSize: gridSettings.cellSize,
    },
  };
  undoStack.push(stateToSave);
  if (undoStack.length > MAX_UNDO_STATES) {
    undoStack.shift();
  }
  redoStack.length = 0;
  triggerPulse();
  updateDynamicRanges();
}

// The taut model settles instantly (the settle animation is purely visual),
// so states can always be saved immediately. Kept as an alias for old callers.
function saveStateIfCalm() {
  saveState();
}

// Restores a history snapshot. States captured at a different canvas size are
// rescaled proportionally (pegs by position + radius, outlines likewise) and
// every string re-solves exactly against the rescaled pegs — so history stays
// valid across window resizes and the earliest (pre-layout) baseline can
// never paste a tiny corner board.
function applySnapshot(state) {
  ropes = state.ropes.map((rope) => deepCopyRope(rope));
  poles = state.poles.map((pole) => deepCopyPole(pole));
  if (state.grid) {
    gridSettings.rows = state.grid.rows;
    gridSettings.cols = state.grid.cols;
    gridSettings.cellSize = state.grid.cellSize;
  }
  if (
    state.canvasW &&
    state.canvasH &&
    (state.canvasW !== width || state.canvasH !== height)
  ) {
    const sx = width / state.canvasW;
    const sy = height / state.canvasH;
    const sr = Math.min(sx, sy);
    for (const p of poles) {
      p.pos.x *= sx;
      p.pos.y *= sy;
      p.radius *= sr;
    }
    for (const r of ropes) {
      for (const q of r.outline) {
        q.x *= sx;
        q.y *= sy;
      }
      for (const q of r.drawnPath) {
        q.x *= sx;
        q.y *= sy;
      }
    }
    gridSettings.cellSize *= sr;
  }
  // Restored chains re-settle in a few frames (idempotent at equilibrium).
  for (const r of ropes) if (!r.frozen) r.wake();
  // Reflect restored grid settings in the panel without firing re-lay events.
  if (uiElements.offsetSlider) uiElements.offsetSlider.value = gridSettings.rows;
  if (uiElements.chaosSlider) uiElements.chaosSlider.value = gridSettings.cols;
  syncGridSpacingSlider();
  updateSliderOutputs();
  selectedPoles = [];
  if (selectedRope) selectedRope = null;
  lastGeometrySig = null;
  commitFrame();
}

function undoLastAction() {
  if (undoStack.length > 1) {
    const currentState = undoStack.pop();
    redoStack.push(currentState);
    applySnapshot(undoStack[undoStack.length - 1]);
    console.log("Undo complete.");
    triggerAnimation("ui-undo");
  } else {
    console.log("No more actions to undo.");
  }
}

function redoLastAction() {
  if (redoStack.length > 0) {
    const stateToRedo = redoStack.pop();
    undoStack.push(stateToRedo);
    applySnapshot(stateToRedo);
    console.log("Redo complete.");
    triggerAnimation("ui-redo");
  } else {
    console.log("No more actions to redo.");
  }
}

// When a stroke is removed, any circle bound to it falls back to affecting all
// strokes so it doesn't silently stop bending anything.
function releaseAssignments(ropeUid, poleList) {
  const list = poleList || poles;
  for (const p of list) {
    if (p.assignedRopeUid === ropeUid) p.assignedRopeUid = null;
  }
}

function clearRopes() {
  for (const p of poles) p.assignedRopeUid = null;
  ropes = [];
  selectedRope = null;
  commitFrame();
  saveState();
}

// --- Pole and Grid Management ---

function resetGrid() {
  // Size the generated peg grid to fill the canvas (as it did originally) so a
  // fresh pegboard appears at a good, visible size rather than a tiny cluster.
  fitPegSpacingToCanvas();
  calculateGridParameters();
  initializePoles();
  saveState();
}

// Largest peg spacing whose rows×cols block still fits inside the canvas with a
// buffer on every side. The pegs' radius scales with this gap, so the whole board
// (and its circles) shrink proportionally as you add rows/columns and never run
// off-screen or touch the edges.
function fitPegSpacing() {
  const pad = 0.06; // small outer margin so the board fills more of the canvas
  const fill = 0.99; // breathing room so the board doesn't quite touch the sides
  const usableW = width * (1 - 2 * pad) * fill;
  const usableH = height * (1 - 2 * pad) * fill;
  // The board's full extent includes the outer pegs' radii (radius = 0.375 ×
  // spacing, so the two outer pegs add 0.75 × spacing). Folding that into the
  // denominator keeps the side buffer consistent whether there are few big pegs
  // or many small ones.
  const RADIUS_K = 0.75;
  const sx = usableW / (gridSettings.cols - 1 + RADIUS_K);
  const sy = usableH / (gridSettings.rows - 1 + RADIUS_K);
  return Math.min(sx, sy);
}

// Mirror the current peg spacing into the spacing slider + its number input.
function syncGridSpacingSlider() {
  const slider = document.getElementById("grid-spacing-slider");
  if (!slider) return;
  slider.value = gridSettings.cellSize;
  const out = document.querySelector(".grid-spacing-output");
  if (out) out.textContent = gridSettings.cellSize;
  const num = document.querySelector('input[data-slider="grid-spacing-slider"]');
  if (num) num.value = gridSettings.cellSize;
}

// Size the peg spacing to fill the canvas for the current rows/cols and sync the
// slider (used by "fill peg grid" so a fresh board fills the canvas nicely).
function fitPegSpacingToCanvas() {
  setGridSpacing(fitPegSpacing());
  syncGridSpacingSlider();
}

// Remove every peg/circle on the current board (keeps the drawn lines).
function clearPegs() {
  poles = [];
  selectedPoles = [];
  commitFrame();
  saveState();
}

// Two pegs are "shown together" (and so must not overlap) when they share a
// layer — same layerId, or either is a shared/null-layer peg.
function polesShareLayer(a, b) {
  return a.layerId == null || b.layerId == null || a.layerId === b.layerId;
}

// Largest radius `pole` can take WITHOUT overlapping any other peg on its layer:
// for each neighbour, pole.r + neighbour.r <= distance, i.e. r <= dist - n.r.
function capPoleRadius(pole, desired) {
  let cap = poleSettings.maxRadius;
  for (const other of poles) {
    if (other === pole || !other.isEnabled || !other.pos) continue;
    if (!polesShareLayer(pole, other)) continue;
    const allowed =
      dist(pole.pos.x, pole.pos.y, other.pos.x, other.pos.y) - other.radius;
    if (allowed < cap) cap = allowed;
  }
  return constrain(
    desired,
    poleSettings.minRadius,
    Math.max(poleSettings.minRadius, cap)
  );
}

// Largest UNIFORM radius (all pegs the same size) that keeps same-layer pegs from
// overlapping: half the smallest distance between any two same-layer pegs.
function maxUniformPoleRadius() {
  let minD = poleSettings.maxRadius * 2;
  for (let i = 0; i < poles.length; i++) {
    const a = poles[i];
    if (!a.isEnabled || !a.pos) continue;
    for (let j = i + 1; j < poles.length; j++) {
      const b = poles[j];
      if (!b.isEnabled || !b.pos || !polesShareLayer(a, b)) continue;
      const d = dist(a.pos.x, a.pos.y, b.pos.x, b.pos.y);
      if (d < minD) minD = d;
    }
  }
  return minD / 2;
}

function addPole(x, y, generated) {
  const newPole = new Pole(x, y, gridParams.poleRadius);
  newPole.isEnabled = true;
  newPole.id = poles.length;
  newPole.lastSelected = false;
  // Generated pegs belong to the peg-grid and are re-laid when spacing/rows/cols
  // change; manually placed circles are left alone.
  newPole.generated = !!generated;
  poles.push(newPole);
}

function deletePoles(polesToDelete) {
  const polesToRemove = Array.isArray(polesToDelete)
    ? polesToDelete
    : [polesToDelete];
  poles = poles.filter((pole) => !polesToRemove.includes(pole));
  commitFrame();
}

function initializePoles() {
  // Peg spacing IS the uniform gap between adjacent peg centres (above, below,
  // left, right). The rows×cols block is centred on the canvas, so changing the
  // spacing cleanly changes the gap while pegs stay evenly distributed. The snap
  // grid is anchored to this same block so peg centres sit on its intersections.
  // Keep manual circles and other layers' pegs; only (re)lay the active layer's
  // generated peg grid, so changing spacing/rows/cols updates it live without
  // wiping hand-placed circles. Existing generated pegs are REUSED (moved) so
  // they keep their identity — strings wrapped around them follow the re-lay
  // instead of detaching.
  const reusable = poles.filter((p) => p.generated && poleOnActiveLayer(p));
  poles = poles.filter((p) => !(p.generated && poleOnActiveLayer(p)));
  // Cap the spacing so the whole rows×cols block always fits on screen with a
  // side buffer — when there are many rows/columns the gap (and the pegs) scale
  // down proportionally instead of running off the canvas.
  const fit = fitPegSpacing();
  if (gridSettings.cellSize > fit) {
    setGridSpacing(fit);
    syncGridSpacingSlider();
  }
  updateDynamicRanges();
  const spacing = gridSettings.cellSize;
  const rows = gridSettings.rows;
  const cols = gridSettings.cols;
  const totalW = (cols - 1) * spacing;
  const totalH = (rows - 1) * spacing;
  const startX = (width - totalW) / 2;
  const startY = (height - totalH) / 2;
  gridParams.paddingHorizontal = startX;
  gridParams.paddingVertical = startY;
  // Peg radius scales with the gap: tighter spacing -> smaller pegs -> more
  // isolated shapes (per the reference).
  gridParams.poleRadius = (spacing / 2) * 0.75;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = startX + c * spacing;
      const y = startY + r * spacing;
      const old = reusable.shift();
      if (old) {
        // Move the existing peg so wrapped strings follow it.
        old.pos.set(x, y);
        old.radius = gridParams.poleRadius;
        old.isEnabled = true;
        poles.push(old);
      } else {
        addPole(x, y, true);
      }
    }
  }
  commitFrame();
}

// True when the active layer currently has a generated peg grid (so spacing /
// rows / cols changes should re-lay it live).
function hasActiveGeneratedGrid() {
  return poles.some((p) => p.generated && poleOnActiveLayer(p));
}

// Re-lay the live peg grid (and refresh undo) if one exists on the active layer.
function refreshPegGridLive() {
  if (!hasActiveGeneratedGrid()) return;
  initializePoles();
  saveState();
}

// --- Event Handlers ---

function mousePressed(event) {
  if (animation.playing) return;
  if (mouseButton !== LEFT) return;
  if (mouseX < 0 || mouseX > width || mouseY < 0 || mouseY > height) return;
  // Ignore presses on the floating UI (tool palette, top bar, export panel) that
  // overlap the canvas — otherwise the Circle tool drops a peg behind a button
  // when you click it, and the tool stays "active" over non-artboard chrome.
  if (event && event.target && mainCanvasEl && event.target !== mainCanvasEl)
    return;

  // Background-edit mode: drag the reference image instead of using a tool.
  if (interactionState.bgEditMode && bgImage.visible) {
    bgImage.dragOffset = { x: bgImage.x - mouseX, y: bgImage.y - mouseY };
    return;
  }

  const tool = interactionState.tool;
  if (tool === "circle") return pressCircleTool();
  if (tool === "pen") return pressPenTool();
  pressSelectTool();
}

// Squared distance from (px,py) to segment (ax,ay)-(bx,by).
function distToSegmentSq(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq > 0 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
  t = constrain(t, 0, 1);
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return distSq(px, py, cx, cy);
}

// Returns the rope whose outline passes closest to (x,y) within `tol` px, or
// null. Used by the Assign tool and stroke-picking.
function ropeAtPoint(x, y, tol) {
  const tolSq = tol * tol;
  let best = null;
  let bestSq = Infinity;
  for (const rope of ropes) {
    if (!ropeIsEditable(rope)) continue; // only the active layer is interactive
    const pts = rope.getOutline();
    if (!pts || pts.length < 2) continue;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const dSq = distToSegmentSq(x, y, a.x, a.y, b.x, b.y);
      if (dSq < tolSq && dSq < bestSq) {
        bestSq = dSq;
        best = rope;
      }
    }
  }
  return best;
}

// Is there a selectable object (a circle or a line outline) under (x,y)?
// Used so the Circle tool won't drop a circle behind something.
function selectableAtPoint(x, y) {
  for (let i = poles.length - 1; i >= 0; i--) {
    const p = poles[i];
    if (!poleOnActiveLayer(p)) continue;
    if (p.pos && dist(x, y, p.pos.x, p.pos.y) < p.radius + 5) return true;
  }
  if (ropeAtPoint(x, y, max(10, poleSettings.defaultRadius * 0.4))) return true;
  return false;
}

// Circle tool: drop a circle and start dragging to set its radius. When the
// cursor is over an existing selectable object the tool "deactivates" and falls
// back to select/edit behaviour, so we never drop a circle behind something.
function pressCircleTool() {
  if (layerLocked(activeLayerId)) return; // locked layer: no new pegs
  if (selectableAtPoint(mouseX, mouseY)) {
    pressSelectTool();
    return;
  }
  const s = snapPoint(mouseX, mouseY);
  const pole = new Pole(s.x, s.y, poleSettings.defaultRadius);
  pole.isEnabled = true;
  pole.id = poles.length;
  poles.push(pole);
  // Cap the placed circle so it doesn't start out overlapping existing pegs.
  pole.radius = capPoleRadius(pole, poleSettings.defaultRadius);
  interactionState.newCircle = pole;
  selectedPoles = [pole];
  selectedRope = null;
  for (const r of ropes) r.selected = false;
  textRadius = pole.radius;
}

// Pen tool: if the cursor is over an existing line's outline, grab it and drag
// it (same as the Select tool — e.g. to pull it over another circle). Otherwise
// begin a fresh trace.
function pressPenTool() {
  // Only grab an existing line when the press is right ON it — on a crowded
  // canvas a generous tolerance here steals the press and no trace starts.
  const hovered = ropeAtPoint(mouseX, mouseY, 6);
  if (hovered) {
    beginRopeDrag(hovered, mouseX, mouseY);
    return;
  }
  selectedRope = null;
  selectedPoles = [];
  for (const r of ropes) r.selected = false;
  interactionState.isDrawingRope = true;
  currentRopePoints = [createVector(mouseX, mouseY)];
}

// Select tool: grab a line to reshape, else select/move a circle, else
// start a marquee.
function pressSelectTool() {
  // 1) A line outline within grab range.
  const hitRope = ropeAtPoint(mouseX, mouseY, poleSettings.defaultRadius * 0.45);
  if (hitRope) {
    beginRopeDrag(hitRope, mouseX, mouseY);
    return;
  }

  // 2) A circle (topmost first).
  let clicked = null;
  for (let i = poles.length - 1; i >= 0; i--) {
    const pole = poles[i];
    pole.lastSelected = false;
    if (!pole.pos) continue;
    if (!poleIsEditable(pole)) continue;
    if (dist(mouseX, mouseY, pole.pos.x, pole.pos.y) < pole.radius + 5) {
      clicked = pole;
      pole.lastSelected = true;
      textRadius = pole.radius;
      break;
    }
  }
  if (clicked) {
    selectedRope = null;
    for (const r of ropes) r.selected = false;
    // Alt+click-drag duplicates the circle (same size) and drags the copy.
    if (keyIsDown(ALT)) {
      const dup = new Pole(clicked.pos.x, clicked.pos.y, clicked.radius);
      dup.isEnabled = clicked.isEnabled;
      dup.assignedRopeUid = clicked.assignedRopeUid;
      dup.layerId = clicked.layerId;
      dup.id = poles.length;
      poles.push(dup);
      selectedPoles = [dup];
      dup.lastSelected = true;
      textRadius = dup.radius;
      interactionState.poleInteractionTarget = dup;
      interactionState.poleDragOffset = p5.Vector.sub(
        dup.pos,
        createVector(mouseX, mouseY)
      );
      return;
    }
    if (keyIsDown(SHIFT)) {
      const index = selectedPoles.indexOf(clicked);
      if (index > -1) selectedPoles.splice(index, 1);
      else selectedPoles.push(clicked);
      interactionState.poleInteractionTarget = null;
      interactionState.poleDragOffset = null;
    } else {
      if (!selectedPoles.includes(clicked)) selectedPoles = [clicked];
      interactionState.poleInteractionTarget = clicked;
      interactionState.poleDragOffset = p5.Vector.sub(
        clicked.pos,
        createVector(mouseX, mouseY)
      );
    }
    return;
  }

  // 3) Empty space: deselect and start a marquee.
  if (!keyIsDown(SHIFT)) selectedPoles = [];
  selectedRope = null;
  for (const r of ropes) r.selected = false;
  interactionState.poleInteractionTarget = null;
  interactionState.poleDragOffset = null;
  interactionState.selectionStartX = mouseX;
  interactionState.selectionStartY = mouseY;
  interactionState.isDraggingSelection = true;
}

function mouseDragged() {
  if (animation.playing) return;
  if (mouseButton !== LEFT) return;

  // Background-edit mode: move the reference image (snap to grid if asked).
  if (interactionState.bgEditMode && bgImage.visible && bgImage.dragOffset) {
    let nx = mouseX + bgImage.dragOffset.x;
    let ny = mouseY + bgImage.dragOffset.y;
    if (interactionState.bgSnap) {
      const s = snapToGrid(nx, ny);
      nx = s.x;
      ny = s.y;
    }
    bgImage.x = nx;
    bgImage.y = ny;
    return;
  }

  interactionState.isDraggingOverTrashcan = false;
  interactionState.isDragging = true;

  const tool = interactionState.tool;

  // Circle tool: drag out the radius of the circle just placed. If we didn't
  // actually place one (cursor was over a selectable, so we delegated to
  // select), fall through to the select-tool drag logic below.
  if (tool === "circle" && interactionState.newCircle) {
    const c = interactionState.newCircle.pos;
    // Cap so the new circle can't be dragged out over its neighbours.
    interactionState.newCircle.radius = capPoleRadius(
      interactionState.newCircle,
      dist(c.x, c.y, mouseX, mouseY)
    );
    textRadius = interactionState.newCircle.radius;
    return;
  }

  // Pen tool while tracing: keep appending points to the path. (If the pen
  // grabbed an existing outline instead, ropeDrag is set and we fall
  // through to the shared line-drag logic below.)
  if (tool === "pen" && interactionState.isDrawingRope) {
    if (currentRopePoints.length > 0) {
      const cur = createVector(mouseX, mouseY);
      const last = currentRopePoints[currentRopePoints.length - 1];
      if (distSq(cur.x, cur.y, last.x, last.y) > ropeSettings.minDrawDistSq) {
        currentRopePoints.push(cur);
      }
    }
    return;
  }

  // Dragging a line (Select tool, or Pen grabbing an outline). A pinned cursor
  // contact follows the mouse inside the solver; a free-floating line is
  // translated bodily. Either way, watch for a drop on the trashcan.
  if (interactionState.ropeDrag) {
    const drag = interactionState.ropeDrag;
    if (drag.translate && drag.rope) {
      const dx = mouseX - drag.lastX;
      const dy = mouseY - drag.lastY;
      drag.lastX = mouseX;
      drag.lastY = mouseY;
      for (const p of drag.rope.outline) {
        p.x += dx;
        p.y += dy;
      }
    }
    if (dist(mouseX, mouseY, 0, sketchDimensions.height) < trashcan.r / 2) {
      interactionState.isDraggingOverTrashcan = true;
    }
    return;
  }

  // Moving selected circles.
  if (interactionState.poleInteractionTarget && interactionState.poleDragOffset) {
    cursor(MOVE);
    interactionState.crosshairToggle = true;
    const lead = interactionState.poleInteractionTarget;
    const leadX = lead.pos.x;
    const leadY = lead.pos.y;
    const snapped = snapPoint(
      mouseX + interactionState.poleDragOffset.x,
      mouseY + interactionState.poleDragOffset.y
    );
    // Illustrator-style smart guides, ON by default (hold Ctrl to move freely):
    // snap the dragged circle to align with other circles (same x / same y),
    // to the page centre, and to the page edges (rim touching the edge).
    interactionState.alignGuides = [];
    if (!keyIsDown(CONTROL)) {
      const thresh = 6;
      const r = lead.radius;
      // Candidate targets: {at: snapped coordinate, guide: guide line coord}.
      const candX = [
        { at: width / 2, guide: width / 2, kind: "center" },
        { at: r, guide: 0, kind: "edge" },
        { at: width - r, guide: width, kind: "edge" },
      ];
      const candY = [
        { at: height / 2, guide: height / 2, kind: "center" },
        { at: r, guide: 0, kind: "edge" },
        { at: height - r, guide: height, kind: "edge" },
      ];
      for (const other of poles) {
        if (selectedPoles.includes(other) || !other.pos) continue;
        if (!poleOnActiveLayer(other)) continue;
        candX.push({ at: other.pos.x, guide: other.pos.x, kind: "peg" });
        candY.push({ at: other.pos.y, guide: other.pos.y, kind: "peg" });
      }
      let bestX = null;
      let bestXd = thresh;
      for (const c of candX) {
        const d = Math.abs(snapped.x - c.at);
        if (d < bestXd) {
          bestXd = d;
          bestX = c;
        }
      }
      let bestY = null;
      let bestYd = thresh;
      for (const c of candY) {
        const d = Math.abs(snapped.y - c.at);
        if (d < bestYd) {
          bestYd = d;
          bestY = c;
        }
      }
      if (bestX) {
        snapped.x = bestX.at;
        interactionState.alignGuides.push({ axis: "v", at: bestX.guide, kind: bestX.kind });
      }
      if (bestY) {
        snapped.y = bestY.at;
        interactionState.alignGuides.push({ axis: "h", at: bestY.guide, kind: bestY.kind });
      }
    }
    const dX = snapped.x - leadX;
    const dY = snapped.y - leadY;
    for (const pole of selectedPoles) {
      pole.pos.x += dX;
      pole.pos.y += dY;
    }
    return;
  }

  // Marquee selection.
  if (interactionState.isDraggingSelection) {
    interactionState.selectionEndX = mouseX;
    interactionState.selectionEndY = mouseY;
    const rX = min(interactionState.selectionStartX, mouseX);
    const rY = min(interactionState.selectionStartY, mouseY);
    const rW = abs(interactionState.selectionStartX - mouseX);
    const rH = abs(interactionState.selectionStartY - mouseY);
    if (!keyIsDown(SHIFT)) selectedPoles = [];
    hoverPoles = [];
    for (const pole of poles) {
      if (!poleIsEditable(pole)) continue;
      if (
        pole.pos.x >= rX &&
        pole.pos.x <= rX + rW &&
        pole.pos.y >= rY &&
        pole.pos.y <= rY + rH
      ) {
        if (!hoverPoles.includes(pole)) hoverPoles.push(pole);
      }
    }
  }
}

function mouseReleased() {
  if (animation.playing) return;
  if (mouseButton !== LEFT) return;

  // End a background-image drag.
  if (interactionState.bgEditMode && bgImage.dragOffset) {
    bgImage.dragOffset = null;
    return;
  }

  cursor(ARROW);
  interactionState.crosshairToggle = false;
  interactionState.isDragging = false;
  hoverPoles = [];

  interactionState.alignGuides = [];

  const tool = interactionState.tool;

  // Circle tool: finalise the placed circle. If none was placed (delegated to
  // select), fall through to the select-tool release logic.
  if (tool === "circle" && interactionState.newCircle) {
    interactionState.newCircle = null;
    saveState();
    return;
  }

  // Pen tool while tracing: turn the path into a taut line — but only if it
  // actually catches at least one circle. A line traced over empty space
  // attaches to nothing and is discarded. (If the pen was dragging an
  // existing outline instead, isDrawingRope is false and we fall through.)
  if (tool === "pen" && interactionState.isDrawingRope) {
    const pts = currentRopePoints.map((p) => ({ x: p.x, y: p.y }));
    if (pts.length >= 3) {
      const newRope = createRopeFromDrawn(pts);
      if (newRope) {
        ropes.push(newRope);
        selectedRope = newRope;
        newRope.selected = true;
        saveState();
        // Reflect the new shape's colour in its layer's panel swatch.
        rebuildLayerPanel();
      }
    }
    interactionState.isDrawingRope = false;
    currentRopePoints = [];
    return;
  }

  // Select tool.
  // Finished dragging a line (or dropped it on the trashcan to delete).
  if (interactionState.ropeDrag) {
    endRopeDrag(interactionState.isDraggingOverTrashcan);
    interactionState.isDraggingOverTrashcan = false;
    return;
  }

  // Finished a marquee selection.
  if (interactionState.isDraggingSelection) {
    interactionState.isDraggingSelection = false;
    const rX = min(interactionState.selectionStartX, mouseX);
    const rY = min(interactionState.selectionStartY, mouseY);
    const rW = abs(interactionState.selectionStartX - mouseX);
    const rH = abs(interactionState.selectionStartY - mouseY);
    if (!keyIsDown(SHIFT)) selectedPoles = [];
    for (const pole of poles) {
      if (!poleIsEditable(pole)) continue;
      if (
        pole.pos.x >= rX &&
        pole.pos.x <= rX + rW &&
        pole.pos.y >= rY &&
        pole.pos.y <= rY + rH
      ) {
        if (!selectedPoles.includes(pole)) selectedPoles.push(pole);
      }
    }
  }

  // Finished moving circles.
  if (interactionState.poleInteractionTarget) {
    interactionState.poleInteractionTarget = null;
    interactionState.poleDragOffset = null;
    saveState();
  }
}

function keyPressed() {
  // Spacebar toggles playback from anywhere.
  if (key === " ") {
    toggleAnimation();
    return false;
  }
  if (animation.playing) return;

  // Don't hijack typing in the contextual numeric fields.
  const ae = document.activeElement;
  if (ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA")) return;

  // Tool switching.
  if (key === "v" || key === "V") return setTool("select");
  if (key === "c" || key === "C") return setTool("circle");
  if (key === "p" || key === "P") return setTool("pen");

  // Escape exits recording mode, else clears the selection.
  if (keyCode === 27 && recording.active) {
    setRecordingMode(false);
    return false;
  }
  if (keyCode === 27) {
    if (interactionState.ropeDrag) endRopeDrag(false);
    selectedPoles = [];
    if (selectedRope) selectedRope.selected = false;
    selectedRope = null;
    return false;
  }

  if (key === "w" || key === "W") toggleWireframe();
  if (key === "g" || key === "G") toggleGrid();

  // Delete the current selection (circles or a line).
  if (keyCode === 8 || keyCode === 46) {
    deleteSelection();
    return false;
  }

  // Toggle a selected circle on/off (peg behaviour).
  if ((key === "d" || key === "D") && selectedPoles.length > 0) {
    toggleSelectedPoles();
  }

  // Shape operations on a selected line.
  if (selectedRope) {
    if (key === "n" || key === "N") toggleSubtractSelected();
    if (keyCode === LEFT_ARROW) {
      shiftSelected(-5, 0);
      return false;
    }
    if (keyCode === RIGHT_ARROW) {
      shiftSelected(5, 0);
      return false;
    }
    if (keyCode === UP_ARROW) {
      shiftSelected(0, -5);
      return false;
    }
    if (keyCode === DOWN_ARROW) {
      shiftSelected(0, 5);
      return false;
    }
  }

  if (key === "o" || key === "O") exportAsSVG();
  if (key === "z" || key === "Z") undoLastAction();
  if (key === "y" || key === "Y") redoLastAction();
  if (key === "]") loadFrame((currentFrameIndex + 1) % frames.length);
  if (key === "[") loadFrame((currentFrameIndex - 1 + frames.length) % frames.length);
}

// How much one wheel notch changes a radius:
//   Ctrl     -> ±1 unit (fine)
//   grid on  -> ±1 grid unit (so the diameter steps by 2 grid units, staying
//               grid-aligned)
//   default  -> smooth
function wheelRadiusStep(event) {
  const dir = event.delta > 0 ? -1 : 1; // scroll up grows
  if (keyIsDown(CONTROL)) return dir * 1;
  if (interactionState.showGrid) return dir * gridSettings.snapCell;
  return event.delta * -0.05;
}

// Keep a radius on the grid (multiple of a cell) when snapping is on and we're
// not doing fine Ctrl steps.
function applyGridRadius(r) {
  if (interactionState.showGrid && !keyIsDown(CONTROL)) {
    const cell = gridSettings.snapCell;
    r = max(cell, round(r / cell) * cell);
  }
  return r;
}

// Zooms the view toward the cursor so the world point under the pointer stays
// fixed (exactly like Photoshop). Only the view changes — never the geometry.
function mouseWheel(event) {
  if (animation.playing) return;

  // Background-edit mode: the wheel resizes the reference image.
  if (interactionState.bgEditMode && bgImage.visible) {
    const factor = event.delta > 0 ? 0.92 : 1.08;
    bgImage.scale = constrain(bgImage.scale * factor, 0.05, 20);
    syncBgControls();
    return false;
  }

  const step = wheelRadiusStep(event);

  // Circle tool: the wheel sizes the to-be-placed circle (and the one being
  // dragged out, if mid-placement).
  if (interactionState.tool === "circle") {
    let r = applyGridRadius(poleSettings.defaultRadius + step);
    r = constrain(r, poleSettings.minRadius, poleSettings.maxRadius);
    poleSettings.defaultRadius = r;
    if (interactionState.newCircle) {
      interactionState.newCircle.radius = r;
      textRadius = r;
    }
    return false;
  }

  // Otherwise resize the selected circle(s) — capped so a circle can't grow into
  // its neighbours on the same layer.
  if (selectedPoles.length > 0 && interactionState.tool !== "pen") {
    for (const pole of selectedPoles) {
      pole.radius = capPoleRadius(pole, applyGridRadius(pole.radius + step));
      if (pole.lastSelected) textRadius = pole.radius;
    }
    return false;
  }
  return true;
}

// --- Other Functions ---

function toggleInteractionMode() {
  let currentIndex = interactionState.modes.indexOf(
    interactionState.currentMode
  );
  currentIndex = (currentIndex + 1) % interactionState.modes.length;
  interactionState.currentMode = interactionState.modes[currentIndex];
  if (interactionState.ropeDrag) endRopeDrag(false);
  interactionState.isDrawingRope = false;
  currentRopePoints = [];
  interactionState.poleInteractionTarget = null;
  interactionState.poleDragOffset = null;
  interactionState.isDraggingOverTrashcan = false;
  saveState();
}

// Margin (px) added around the content bounds on every static export, on top of
// the half-stroke padding contentBounds already includes, so thick strokes are
// never clipped at the edge.
const EXPORT_MARGIN = 24;

// Supersample factor for PNG export — the drawing is rendered this many times
// larger (then capped by a max dimension) for a high-resolution, crisp PNG.
const EXPORT_SCALE = 4;

// Computes the auto-sized export box for the current drawing: the bounding box of
// all visible shapes (already padded by half their stroke width) plus a uniform
// margin. Returns { w, h, offX, offY } where (offX,offY) maps world → buffer.
function exportBox() {
  const b = contentBounds({ visibleOnly: true });
  const w = Math.max(1, Math.ceil(b.maxX - b.minX) + EXPORT_MARGIN * 2);
  const h = Math.max(1, Math.ceil(b.maxY - b.minY) + EXPORT_MARGIN * 2);
  return { w, h, offX: EXPORT_MARGIN - b.minX, offY: EXPORT_MARGIN - b.minY };
}

// Paints the drawing into a graphics target, layer by layer (back to front),
// honouring per-layer blend, opacity and visibility — so the export matches what
// is on screen exactly, including the multiply overprint. `offX/offY` shift world
// coordinates into the (auto-sized) buffer.
function paintExport(g, offX, offY) {
  const prevMode = interactionState.currentMode;
  const prevSelected = ropes.map((r) => r.selected);
  interactionState.currentMode = "rope";
  for (const rope of ropes) rope.selected = false;
  g.push();
  g.translate(offX, offY);
  for (const layer of layers) {
    if (!layer.visible) continue;
    if (typeof g.blendMode === "function") g.blendMode(blendConst(layer.blend));
    for (const rope of ropes) {
      if (rope.layerId !== layer.id) continue;
      if (!rope.frozen) rope.strokeW = layerLineWidth(layer);
      rope.draw(g, layer.opacity);
    }
    if (typeof g.blendMode === "function") g.blendMode(BLEND);
  }
  g.pop();
  interactionState.currentMode = prevMode;
  ropes.forEach((r, i) => (r.selected = prevSelected[i]));
}

// PNG export — raster, auto-sized to the content, colour-accurate including the
// multiply blend (the background is painted first so multiply overprints exactly
// as on screen; negative cut-outs erase to genuine transparency).
function exportPNG() {
  const box = exportBox();
  // Supersample the export to a much higher resolution for a crisp PNG. The
  // whole drawing is rendered scaled-up into a bigger buffer (vector curves +
  // stroke widths scale cleanly), capped so the buffer stays sane — the vivid
  // software compositor keeps a per-pixel accumulator so it gets a tighter cap.
  const vivid = blendSettings.vivid;
  const MAX_DIM = vivid ? 2048 : 4096;
  const scale = Math.max(
    1,
    Math.min(EXPORT_SCALE, MAX_DIM / Math.max(box.w, box.h))
  );
  const W = Math.max(1, Math.round(box.w * scale));
  const H = Math.max(1, Math.round(box.h * scale));
  const g = createGraphics(W, H);
  g.pixelDensity(1); // deterministic 1:1 pixels (the scale is baked into W/H)
  g.colorMode(HSB, 360, 100, 100, 1.0);
  g.background(...currentColors.bgMain);
  if (vivid) {
    // Composite the vivid linear-light blend over the background so the export
    // matches the exact colours on screen.
    paintVivid(g, {
      w: W,
      h: H,
      thickness: null,
      applyTransform: (gg) => {
        gg.scale(scale);
        gg.translate(box.offX, box.offY);
      },
      region: { x: 0, y: 0, w: W, h: H },
    });
  } else {
    g.push();
    g.scale(scale);
    paintExport(g, box.offX, box.offY);
    g.pop();
  }
  // Save the offscreen buffer EXPLICITLY (it only ever contains the shapes, never
  // the construction circles/pegs). p5's save(graphics,…) can grab the main
  // canvas on some browsers — which would leak the pegs into the PNG — so we
  // download the buffer's own canvas via toBlob instead.
  const filename = "ahof_" + Date.now() + ".png";
  const done = () => setTimeout(() => g.remove && g.remove(), 0);
  if (g.elt && g.elt.toBlob) {
    g.elt.toBlob((blob) => {
      if (blob) downloadBlob(blob, filename);
      else save(g, filename);
      done();
    }, "image/png");
  } else {
    save(g, filename);
    done();
  }
}

function exportAsSVG() {
  const box = exportBox();
  let svgGfx = createGraphics(box.w, box.h, SVG);
  svgGfx.colorMode(HSB, 360, 100, 100, 1.0);
  svgGfx.background(...currentColors.bgMain);
  // SVG stays a vector export and composites in sRGB; PNG is the fully
  // colour-accurate raster export of the vivid linear-light blend.
  paintExport(svgGfx, box.offX, box.offY);
  save(svgGfx, "ahof_" + Date.now() + ".svg");
}

// --- Vivid linear-light compositor (gamma-correct screenprint/Riso overprint) -
// The canvas/SVG `multiply` blend composites in gamma-encoded sRGB, which darkens
// and muddies overlaps (red over blue -> near-black). This compositor blends the
// LAYER stack in linear-light: it decodes each layer's pixels to linear RGB,
// applies the layer's blend there, then re-encodes to sRGB. Overlaps of two inks
// produce a clean, luminous third colour instead of mud. It runs only over the
// content's bounding box, so it stays affordable in the live editor.
const blendSettings = {
  // OFF by default so the PNG export matches the on-screen colours EXACTLY (same
  // native sRGB blend). Turn on for the brighter gamma-correct linear overprint.
  vivid: false,
  inkStrength: 0.85, // treat fills as ~85% translucent ink so overlaps stay bright
  shadowFloor: 0.05, // lift on the darkest overlaps so heavy stacks don't crush
};

// sRGB(0..255) -> linear(0..1) lookup, and linear(0..1) -> sRGB(0..255).
const SRGB2LIN = (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    t[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  return t;
})();
function lin2srgb255(c) {
  if (c <= 0) return 0;
  if (c >= 1) return 255;
  const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return v * 255;
}
function blendChannel(mode, b, s) {
  if (mode === "multiply") return b * s;
  if (mode === "screen") return b + s - b * s;
  return s; // normal
}

// Reusable buffers for the compositor.
let vivInk = null; // single-layer render target
let vivOut = null; // plain canvas used to blit the composited result
let vivAccR = null, vivAccG = null, vivAccB = null, vivAccA = null; // linear accum
let vivW = 0, vivH = 0;
function ensureVivid(w, h) {
  if (vivW === w && vivH === h && vivInk) return;
  vivInk = createGraphics(w, h);
  // Force 1:1 device pixels so getImageData/putImageData line up with the (w,h)
  // CSS coordinates regardless of the display's pixel density.
  vivInk.pixelDensity(1);
  vivInk.colorMode(HSB, 360, 100, 100, 1.0);
  vivOut = document.createElement("canvas");
  vivOut.width = w;
  vivOut.height = h;
  vivAccR = new Float32Array(w * h);
  vivAccG = new Float32Array(w * h);
  vivAccB = new Float32Array(w * h);
  vivAccA = new Float32Array(w * h);
  vivW = w;
  vivH = h;
}

// Composites the layer stack into `target` (the main canvas window, or an export
// graphics buffer) using linear-light blending, then draws it over whatever is
// already on the target (background, grid, reference image) with source-over so
// negative cut-outs stay transparent. `opts.applyTransform(g)` positions the
// world content into the target; `opts.region` (target px) bounds the work.
function paintVivid(target, opts) {
  const w = opts.w, h = opts.h;
  ensureVivid(w, h);
  let rx = Math.max(0, Math.floor(opts.region.x));
  let ry = Math.max(0, Math.floor(opts.region.y));
  let rw = Math.min(w - rx, Math.ceil(opts.region.x + opts.region.w) - rx);
  let rh = Math.min(h - ry, Math.ceil(opts.region.y + opts.region.h) - ry);
  if (rw <= 0 || rh <= 0) return;

  // Reset the accumulator region to fully transparent.
  for (let yy = 0; yy < rh; yy++) {
    let row = (ry + yy) * w + rx;
    for (let xx = 0; xx < rw; xx++) {
      const p = row + xx;
      vivAccR[p] = 0; vivAccG[p] = 0; vivAccB[p] = 0; vivAccA[p] = 0;
    }
  }

  const prevMode = interactionState.currentMode;
  interactionState.currentMode = "rope";
  const is = blendSettings.inkStrength;

  for (const layer of layers) {
    if (!layer.visible) continue;
    const inLayer = ropes.filter((r) => r.layerId === layer.id);
    if (inLayer.length === 0) continue;

    // Render this one layer flat (within-layer = alpha-over; negatives erase).
    vivInk.clear();
    vivInk.push();
    opts.applyTransform(vivInk);
    for (const rope of inLayer) {
      const wasSel = rope.selected;
      rope.selected = false;
      if (!rope.frozen) rope.strokeW = layerLineWidth(layer);
      rope.draw(vivInk, layer.opacity);
      rope.selected = wasSel;
    }
    vivInk.pop();

    const img = vivInk.drawingContext.getImageData(rx, ry, rw, rh);
    const d = img.data;
    const mode = layer.blend;
    // Treat multiply/screen layers as translucent ink so overlaps stay luminous.
    const damp = mode === "multiply" || mode === "screen" ? is : 1;

    for (let yy = 0; yy < rh; yy++) {
      for (let xx = 0; xx < rw; xx++) {
        const di = (yy * rw + xx) * 4;
        let aS = d[di + 3] / 255;
        if (aS === 0) continue;
        aS *= damp;
        const sR = SRGB2LIN[d[di]], sG = SRGB2LIN[d[di + 1]], sB = SRGB2LIN[d[di + 2]];
        const p = (ry + yy) * w + (rx + xx);
        const ab = vivAccA[p];
        const bR = vivAccR[p], bG = vivAccG[p], bB = vivAccB[p];
        // W3C blend formula, evaluated in linear light.
        const BR = blendChannel(mode, bR, sR);
        const BG = blendChannel(mode, bG, sG);
        const BB = blendChannel(mode, bB, sB);
        const ao = aS + ab - aS * ab;
        const CoR = aS * (1 - ab) * sR + aS * ab * BR + ab * (1 - aS) * bR;
        const CoG = aS * (1 - ab) * sG + aS * ab * BG + ab * (1 - aS) * bG;
        const CoB = aS * (1 - ab) * sB + aS * ab * BB + ab * (1 - aS) * bB;
        vivAccA[p] = ao;
        if (ao > 0) {
          vivAccR[p] = CoR / ao;
          vivAccG[p] = CoG / ao;
          vivAccB[p] = CoB / ao;
        }
      }
    }
  }
  interactionState.currentMode = prevMode;

  // Encode the linear accumulator back to sRGB, applying the luminosity floor so
  // heavy overlaps can't crush to pure black, then blit over the target.
  const out = vivInk.drawingContext.createImageData(rw, rh);
  const od = out.data;
  const floor = blendSettings.shadowFloor;
  for (let yy = 0; yy < rh; yy++) {
    for (let xx = 0; xx < rw; xx++) {
      const p = (ry + yy) * w + (rx + xx);
      const oi = (yy * rw + xx) * 4;
      const aa = vivAccA[p];
      let R = vivAccR[p], G = vivAccG[p], B = vivAccB[p];
      if (floor > 0 && aa > 0) {
        R = floor + (1 - floor) * R;
        G = floor + (1 - floor) * G;
        B = floor + (1 - floor) * B;
      }
      od[oi] = lin2srgb255(R);
      od[oi + 1] = lin2srgb255(G);
      od[oi + 2] = lin2srgb255(B);
      od[oi + 3] = aa * 255;
    }
  }
  const octx = vivOut.getContext("2d");
  octx.clearRect(0, 0, rw, rh);
  octx.putImageData(out, 0, 0);
  // drawImage composites with the target's CURRENT transform; callers invoke
  // paintVivid with the identity transform so (rx,ry) lands in target pixels.
  (target || window).drawingContext.drawImage(
    vivOut, 0, 0, rw, rh, rx, ry, rw, rh
  );
}

// --- Animation export (video / GIF) ---

// Total wall-clock length of one full pass through the animation, in ms.
function animationLoopMs() {
  const n = frames.length;
  if (n <= 1) return max(1, (animation.hold + animation.duration) * 1000);
  const segs = animation.loop ? n : n - 1;
  return segs * (animation.hold + animation.duration) * 1000;
}

function setPlayButtonState(playing) {
  if (!uiElements.playButton) return;
  uiElements.playButton.textContent = playing ? "■ stop" : "▶ play";
  uiElements.playButton.classList.toggle("is-playing", playing);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Records the live, real-time animation off the canvas into a .webm video using
// the browser's MediaRecorder. No external library required.
function exportVideo() {
  if (animation.exporting) return;
  if (frames.length < 2) {
    alert("Add at least two boards before exporting an animation.");
    return;
  }
  const canvasEl = document.querySelector("#canvas canvas");
  if (!canvasEl || !canvasEl.captureStream) {
    alert("This browser can't capture the canvas to video.");
    return;
  }

  commitFrame();
  const prevLoop = animation.loop;
  animation.loop = true;
  animation.manualClock = false;
  animation.exporting = true;
  animation.playing = true;
  animation.startMillis = millis();
  setPlayButtonState(true);

  const fps = 30;
  const stream = canvasEl.captureStream(fps);
  let mime = "video/webm;codecs=vp9";
  if (!window.MediaRecorder || !MediaRecorder.isTypeSupported(mime)) {
    mime = "video/webm";
  }
  let rec;
  try {
    rec = new MediaRecorder(stream, { mimeType: mime });
  } catch (e) {
    alert("Video recording isn't supported here. Try the GIF export instead.");
    animation.loop = prevLoop;
    animation.exporting = false;
    stopAnimation();
    return;
  }

  const chunks = [];
  rec.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data);
  };
  rec.onstop = () => {
    const blob = new Blob(chunks, { type: "video/webm" });
    downloadBlob(blob, "ahof_" + Date.now() + ".webm");
    animation.loop = prevLoop;
    animation.exporting = false;
    stopAnimation();
  };
  rec.start();
  // Record exactly one full loop (plus a small tail so the last frame lands).
  setTimeout(() => {
    if (rec.state !== "inactive") rec.stop();
  }, animationLoopMs() + 150);
}

// Renders one deterministic loop to an animated GIF via p5's saveGif. Because
// saveGif drives draw() synchronously (freezing the wall clock), we advance the
// morph with the manual clock so every captured frame is distinct.
function exportGif() {
  if (animation.exporting) return;
  if (typeof saveGif !== "function") {
    alert("GIF export needs p5.js 1.5 or newer.");
    return;
  }
  if (frames.length < 2) {
    alert("Add at least two boards before exporting an animation.");
    return;
  }

  commitFrame();
  const fps = frameRate() || 60;
  const durSec = max(0.1, animationLoopMs() / 1000);
  const prevLoop = animation.loop;

  animation.loop = true;
  animation.playing = true;
  animation.exporting = true;
  animation.manualClock = true;
  animation.clockMs = 0;
  animation.clockStep = 1000 / fps;
  animation.startMillis = 0;
  setPlayButtonState(true);

  const restore = () => {
    animation.manualClock = false;
    animation.exporting = false;
    animation.loop = prevLoop;
    stopAnimation();
    // p5's saveGif leaves a "Done. Downloading your GIF" notice on screen that
    // never clears itself — sweep it shortly after (a few times, since the
    // final message appears slightly after the promise resolves).
    dismissGifNotifications();
    [400, 1200, 2500].forEach((ms) => setTimeout(dismissGifNotifications, ms));
  };

  try {
    Promise.resolve(saveGif("ahof_" + Date.now(), durSec)).then(restore, restore);
  } catch (e) {
    restore();
    alert("GIF export failed in this browser. Try the video export instead.");
  }
}

// Removes p5's leftover GIF progress / "Downloading your GIF" notification
// element. Matches p5's exact wording so it can never hit our own UI.
function dismissGifNotifications() {
  const els = document.body.querySelectorAll("*");
  for (const el of els) {
    if (el.children.length > 1) continue; // only the small notice, not a wrapper
    const t = (el.textContent || "").trim().toLowerCase();
    if (
      t.startsWith("saving gif") ||
      t.includes("downloading your gif") ||
      (t.includes("gif") && t.includes("%"))
    ) {
      el.remove();
    }
  }
}

// --- Onboarding tour (skippable, non-blocking coach marks) ---

const TOUR_DONE_KEY = "ahof-tour-done";
const tourState = { step: -1, ring: null };

const TOUR_STEPS = [
  {
    target: () => document.querySelector("#canvas canvas"),
    title: "The pegboard",
    text:
      "Everything is built on pegs. Drag any circle to move it (lines follow " +
      "and re-wrap live), scroll over it to resize, press D to switch it off. " +
      "The Pegboard panel on the right refills the whole grid.",
    place: "center",
  },
  {
    target: () => document.querySelector('.tool-btn[data-tool="circle"]'),
    title: "Circle tool (C)",
    text:
      "Click anywhere to drop a free circle, drag outward to set its size. " +
      "Free circles behave exactly like grid pegs — strings wrap them.",
    place: "right",
  },
  {
    target: () => document.querySelector('.tool-btn[data-tool="pen"]'),
    title: "Trace a line (P)",
    text:
      "Drag a loose loop around a few pegs and let go — it pulls itself taut " +
      "around exactly the pegs you enclosed. Dip between pegs to thread " +
      "pockets. Grab any finished line and pull to reshape it.",
    place: "right",
  },
  {
    target: () => document.getElementById("rail-wire"),
    title: "Wireframe or solid (W)",
    text:
      "Toggle between the string outline and a solid filled shape. Solid " +
      "translucent shapes blend into new colours where they overlap.",
    place: "right",
  },
  {
    target: () => document.getElementById("ui-threshold"),
    title: "Tightness",
    text:
      "At 100 the string hugs the pegs; lower it and the whole line floats " +
      "off them — a looser, rounder wrap. It interacts with peg spacing: " +
      "slack lines between close pegs merge into soft blobs.",
    place: "left",
  },
  {
    target: () => document.getElementById("color-picker"),
    title: "Ink",
    text:
      "Colour and opacity apply to the selected line — or to the next lines " +
      "you draw. The overlap palette holds inks that stay bright where " +
      "translucent shapes cross. Draw negative cuts holes instead.",
    place: "left",
  },
  {
    target: () => document.querySelector(".layers-dock"),
    title: "Layers",
    text:
      "Each layer has its own colour, line width, opacity and blend mode — " +
      "and its own pegs. Click a row to work on that layer; lock 🔒 protects " +
      "it, drag rows to restack, double-click a name to rename.",
    place: "left",
  },
  {
    target: () => document.getElementById("ui-random-shapes"),
    title: "Random strands",
    text:
      "Generate dense interwoven wraps: density stacks more strands, " +
      "interweave threads them between pegs, coverage picks how much of the " +
      "board each strand spans. Press again to re-roll.",
    place: "left",
    open: true,
  },
  {
    target: () => document.getElementById("rail-grid"),
    title: "Snap grid (G)",
    text:
      "Turns on a reference grid — pegs and circle sizes snap to it while " +
      "it's visible. A grid-cell slider appears in the Pegboard panel to " +
      "change its density.",
    place: "right",
  },
  {
    target: () => document.getElementById("ui-export-open"),
    title: "Export",
    text:
      "PNG and SVG capture the artwork auto-cropped to its content. With " +
      "two or more animation boards you can also export a GIF or video of " +
      "the morph.",
    place: "right",
  },
  {
    target: () => document.getElementById("rail-record"),
    title: "Recording mode",
    text:
      "Hides every scrap of UI and letterboxes the artboard to a preset " +
      "aspect (9:16, 1:1, 16:9, iPhone…) — a clean, capture-ready frame for " +
      "screen recording. Esc exits; \u201ccapture\u201d saves a PNG at the exact " +
      "preset resolution.",
    place: "right",
  },
  {
    target: () => document.getElementById("rail-help"),
    title: "That's the essentials",
    text:
      "This button always brings back the walkthrough — or opens the manual, " +
      "which documents every function and how they combine. Have fun.",
    place: "right",
  },
];

function startTour() {
  tourState.step = -1;
  const overlay = document.getElementById("tour-overlay");
  if (!overlay) return;
  overlay.hidden = false;
  if (!tourState.ring) {
    tourState.ring = document.createElement("div");
    tourState.ring.className = "tour-ring";
    overlay.appendChild(tourState.ring);
  }
  nextTourStep();
}

function endTour() {
  const overlay = document.getElementById("tour-overlay");
  if (overlay) overlay.hidden = true;
  tourState.step = -1;
  try {
    localStorage.setItem(TOUR_DONE_KEY, "1");
  } catch (e) {}
}

function nextTourStep() {
  tourState.step++;
  if (tourState.step >= TOUR_STEPS.length) {
    endTour();
    return;
  }
  positionTourStep();
}

function positionTourStep() {
  const step = TOUR_STEPS[tourState.step];
  if (!step) return;
  const card = document.getElementById("tour-card");
  const ring = tourState.ring;
  const target = step.target();
  if (!card) return;
  if (step.open && target) {
    // Reveal a target tucked inside collapsed panels.
    let el = target.parentElement;
    while (el) {
      if (el.tagName === "DETAILS") el.open = true;
      if (el.dataset && el.dataset.ctx && el.hidden) el.hidden = false;
      el = el.parentElement;
    }
  }
  document.getElementById("tour-step-label").textContent =
    "Step " + (tourState.step + 1) + " of " + TOUR_STEPS.length;
  document.getElementById("tour-title").textContent = step.title;
  document.getElementById("tour-text").textContent = step.text;
  document.getElementById("tour-next").textContent =
    tourState.step === TOUR_STEPS.length - 1 ? "done" : "next";

  const pad = 8;
  const r = target
    ? target.getBoundingClientRect()
    : { left: 100, top: 100, width: 200, height: 100, right: 300, bottom: 200 };
  if (ring) {
    if (step.place === "center") {
      // Whole-canvas steps get a modest ring in the middle, not a full border.
      ring.style.left = r.left + r.width * 0.28 + "px";
      ring.style.top = r.top + r.height * 0.28 + "px";
      ring.style.width = r.width * 0.44 + "px";
      ring.style.height = r.height * 0.44 + "px";
    } else {
      ring.style.left = r.left - pad + "px";
      ring.style.top = r.top - pad + "px";
      ring.style.width = r.width + pad * 2 + "px";
      ring.style.height = r.height + pad * 2 + "px";
    }
  }
  // Card placement relative to the target.
  const cw = 270;
  const ch = card.offsetHeight || 170;
  let left;
  let top;
  if (step.place === "right") {
    left = r.right + 16;
    top = r.top;
  } else if (step.place === "left") {
    left = r.left - cw - 16;
    top = r.top;
  } else {
    left = r.left + r.width / 2 - cw / 2;
    top = r.top + r.height / 2 + 40;
  }
  left = Math.max(8, Math.min(left, window.innerWidth - cw - 8));
  top = Math.max(8, Math.min(top, window.innerHeight - ch - 8));
  card.style.left = left + "px";
  card.style.top = top + "px";
}

// --- Reference manual (browsable at any time from the help button) ---

const MANUAL_TOPICS = [
  {
    id: "model",
    title: "How the string works",
    html:
      "<h3>How the string works</h3>" +
      "<p>Every line is an <b>elastic band</b> around the circles (pegs). When you trace a loop, the band contracts under tension and the pegs push back \u2014 you watch it tighten onto exactly the pegs you drew around, straight runs between pegs, smooth wraps on them.</p>" +
      "<p>The relaxation is purely positional: once the band settles it is perfectly still \u2014 no vibration, no drift \u2014 and costs nothing until something wakes it. Drag a peg into a line and the band <b>dents and catches</b>; pull the peg out (or push it far past) and the band <b>releases</b>.</p>" +
      "<h4>pockets</h4>" +
      "<p>Dip your trace between two pegs and around a third: the line hooks it from the far side \u2014 a <i>pocket</i>. Pockets are what make woven, gear-like shapes.</p>",
  },
  {
    id: "tools",
    title: "Tools",
    html:
      "<h3>Tools</h3>" +
      "<h4>select <kbd>V</kbd></h4>" +
      "<p>Click circles to select (shift-click or marquee for several), drag to move \u2014 smart guides snap to other pegs, the page centre and edges (hold <kbd>Ctrl</kbd> to move freely). Scroll resizes. <kbd>Alt</kbd>-drag duplicates. Grab any line and pull: a span of string follows your cursor and can be draped over other pegs.</p>" +
      "<h4>circle <kbd>C</kbd></h4>" +
      "<p>Click to drop a circle, drag out for size. Free circles and grid pegs behave identically.</p>" +
      "<h4>trace <kbd>P</kbd></h4>" +
      "<p>Drag a loop; on release it tightens onto the pegs it enclosed. Loops that catch nothing are discarded. Press directly on an existing line to reshape it instead.</p>",
  },
  {
    id: "tightness",
    title: "Tightness & spacing",
    html:
      "<h3>Tightness & spacing</h3>" +
      "<p><b>Tightness</b> (String panel) is how hard the line hugs the pegs: 100 sits on the rims; lower values float the whole line off them, rounding every wrap.</p>" +
      "<p>It <b>interacts with peg spacing</b>: the slack distance is added around every peg, so when pegs sit close together a loose line bridges the gaps and reads as a soft blob, while widely spaced pegs keep distinct lobes. For crisp string-art keep tightness at 100; for organic shapes drop it and tighten the peg grid.</p>",
  },
  {
    id: "pegboard",
    title: "Pegboard & circles",
    html:
      "<h3>Pegboard & circles</h3>" +
      "<p><b>fill peg grid</b> lays a rows \u00d7 columns grid, centred and sized to the artboard. Spacing and circle \u00d8 sliders adapt their ranges to what actually fits \u2014 the maximum diameter is the largest size where circles still don't overlap, and the maximum spacing is what the artboard can hold.</p>" +
      "<p>Pegs can be switched <b>off</b> (<kbd>D</kbd>): they stay visible as dashed outlines but strings ignore them \u2014 handy for sculpting a wrap without deleting layout. Deleting a peg releases every string that wrapped it.</p>" +
      "<p>Each layer owns its pegs: a new layer copies the current arrangement, after which the two are independent.</p>",
  },
  {
    id: "ink",
    title: "Ink, colours & negatives",
    html:
      "<h3>Ink, colours & negatives</h3>" +
      "<p>The Ink panel drives the <b>selected line</b>, or \u2014 with nothing selected \u2014 the colour new lines are drawn in. Each line keeps its own colour and opacity.</p>" +
      "<h4>how colours meet layers</h4>" +
      "<p>A layer's swatch recolours <i>every</i> line on it at once, and the layer's blend mode (multiply / screen / normal) decides how its colours mix with the layers below. Translucent inks from the <b>overlap palette</b> are tuned to stay luminous under multiply \u2014 overlaps become clean third colours instead of mud.</p>" +
      "<h4>negatives</h4>" +
      "<p><b>draw negative</b> makes new shapes cut holes through everything beneath them on the same layer; <kbd>N</kbd> toggles an existing line. Negatives export as true transparency in PNG.</p>",
  },
  {
    id: "layers",
    title: "Layers",
    html:
      "<h3>Layers</h3>" +
      "<p>Layers stack back-to-front (top row = front). The <b>active</b> layer is the one you draw on and edit \u2014 clicking rows switches; everything else is untouchable, so you can never disturb finished work.</p>" +
      "<p>Per row: visibility, lock (blocks every edit on that layer), colour swatch (recolours the layer), delete, and the \u25b8 expander for opacity, line width, blend mode and z-order. Drag rows to restack. Double-click the name to rename.</p>" +
      "<p>The small thumbnails above the dock preview each layer live; click one to activate that layer.</p>",
  },
  {
    id: "grid",
    title: "Snap grid",
    html:
      "<h3>Snap grid</h3>" +
      "<p>Toggle with <kbd>G</kbd> or the rail button. While it's on, placed circles, peg drags and wheel-resizing snap to grid intersections, and the <b>grid cell</b> slider (Pegboard panel) sets the grid density \u2014 its range adapts to the artboard size.</p>" +
      "<p>The snap grid is independent of peg spacing, so you can lay pegs on a coarse rhythm and still nudge them on a fine grid.</p>",
  },
  {
    id: "random",
    title: "Random generator",
    html:
      "<h3>Random generator</h3>" +
      "<p>Generates taut strands directly \u2014 every press replaces its previous batch, so it's safe to re-roll.</p>" +
      "<p><b>density</b>: strands per layer per press. <b>interweave</b>: chance each strand hooks pegs from the far side (pockets) \u2014 high values give threaded, gear-like weaves. <b>complexity</b>: shuffles the visiting order, adding deliberate crossings. <b>coverage</b>: how much of the board each strand spans.</p>" +
      "<p><b>apply to</b> targets the active layer or all layers; <b>colours</b> keeps each layer's ink or deals fresh palette colours.</p>",
  },
  {
    id: "animation",
    title: "Animation boards",
    html:
      "<h3>Animation boards</h3>" +
      "<p>Under More \u25b8 animation: each <b>board</b> is a keyframe with its own lines (pegs carry over). Press <b>play</b> (<kbd>space</kbd>) and boards morph one into the next \u2014 shapes are matched by position and kind, resampled and eased, colours blending through the morph. <kbd>[</kbd> / <kbd>]</kbd> switch boards.</p>" +
      "<p>GIF and video export capture one full loop; they unlock once a second board exists.</p>",
  },
  {
    id: "export",
    title: "Export & recording",
    html:
      "<h3>Export & recording</h3>" +
      "<p><b>PNG</b> renders a high-resolution raster auto-cropped to the artwork (negatives become real transparency). <b>SVG</b> is a true vector export with exact arcs. <b>GIF / video</b> capture the board-to-board animation.</p>" +
      "<h4>recording mode</h4>" +
      "<p>The \u25c9 rail button hides all UI and letterboxes the artboard to a preset (Reels 9:16, square 1:1, 16:9, iPhone\u2026) on a dark stage \u2014 clean for screen recording. You can still draw and drag pegs while it's active. <b>capture</b> saves a PNG at the preset's exact pixel size; <kbd>Esc</kbd> exits.</p>",
  },
  {
    id: "shortcuts",
    title: "Shortcuts",
    html:
      "<h3>Shortcuts</h3>" +
      "<p><kbd>V</kbd> select \u00b7 <kbd>C</kbd> circle \u00b7 <kbd>P</kbd> trace</p>" +
      "<p><kbd>W</kbd> wireframe/fill \u00b7 <kbd>G</kbd> snap grid \u00b7 <kbd>N</kbd> negative \u00b7 <kbd>D</kbd> peg on/off</p>" +
      "<p><kbd>Z</kbd> undo \u00b7 <kbd>Y</kbd> redo \u00b7 <kbd>Del</kbd> delete selection \u00b7 <kbd>Esc</kbd> deselect / exit recording</p>" +
      "<p><kbd>space</kbd> play/stop \u00b7 <kbd>[</kbd>/<kbd>]</kbd> boards \u00b7 <kbd>O</kbd> SVG export</p>" +
      "<p><kbd>Ctrl</kbd>-drag moves pegs without snapping \u00b7 <kbd>Alt</kbd>-drag duplicates a peg \u00b7 <kbd>Shift</kbd>-click multi-selects</p>",
  },
];

function openManual(topicId) {
  const overlay = document.getElementById("manual-overlay");
  const nav = document.getElementById("manual-nav");
  const article = document.getElementById("manual-article");
  if (!overlay || !nav || !article) return;
  if (!nav.childElementCount) {
    for (const t of MANUAL_TOPICS) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = t.title;
      b.addEventListener("click", () => showManualTopic(t.id));
      b.dataset.topic = t.id;
      nav.appendChild(b);
    }
  }
  overlay.hidden = false;
  showManualTopic(topicId || MANUAL_TOPICS[0].id);
}

function showManualTopic(id) {
  const t = MANUAL_TOPICS.find((x) => x.id === id) || MANUAL_TOPICS[0];
  const article = document.getElementById("manual-article");
  if (article) article.innerHTML = t.html;
  document.querySelectorAll("#manual-nav button").forEach((b) => {
    b.classList.toggle("active", b.dataset.topic === t.id);
  });
}

function closeManual() {
  const overlay = document.getElementById("manual-overlay");
  if (overlay) overlay.hidden = true;
}

function initTour() {
  addClickHandler("tour-next", nextTourStep);
  addClickHandler("tour-skip", endTour);
  // Click the dimmed backdrop (not the box) to close the manual.
  const mOverlay = document.getElementById("manual-overlay");
  if (mOverlay)
    mOverlay.addEventListener("click", (e) => {
      if (e.target === mOverlay) closeManual();
    });
  window.addEventListener("resize", () => {
    if (tourState.step >= 0) positionTourStep();
  });
  // First visit: offer the tour automatically (still one click to dismiss).
  let done = "1";
  try {
    done = localStorage.getItem(TOUR_DONE_KEY) || "";
  } catch (e) {}
  if (!done) setTimeout(startTour, 900);
}

// --- Tooltips ---

// One delayed, floating tooltip for every control with a data-tip attribute.
// Tips for the side panel are assigned here by id so the markup stays clean;
// the tool-palette buttons already carry their own data-tip.
function initTooltips() {
  const TIPS = {
    "color-picker": "Colour for the selected shape (or new shapes)",
    "draw-negative-toggle": "Draw new shapes as cut-outs (negative space)",
    "threshold-slider":
      "Tightness — 100 hugs the circles, lower floats the line off them",
    "stroke-slider": "Line width of the shapes",
    "grid-toggle": "Show the reference grid and snap to it  (g)",
    "offset-slider": "Rows of pegs created by “fill peg grid”",
    "chaos-slider": "Columns of pegs created by “fill peg grid”",
    "ui-record": "Fill the canvas with a grid of pegs, centred on grid points",
    "ui-clear-pegs": "Remove all pegs/circles (keeps the lines)",
    "ui-bg-upload": "Upload a background image to trace over (never exported)",
    "ui-bg-remove": "Remove the background reference image",
    "bg-edit-toggle": "Move/resize the background — drag to move, scroll to resize",
    "bg-snap-toggle": "Snap the background image to the grid while moving it",
    "bg-opacity-slider": "Background image opacity",
    "bg-scale-slider": "Background image size",
    "ui-undo": "Undo the last change  (z)",
    "ui-redo": "Redo  (y)",
    "ui-reset": "Delete all lines (keeps the circles)",
    "ui-save": "Save the whole construction to a .json project file",
    "ui-open": "Open a .json project file",
    "ui-frame-add": "Add a new animation board (keeps the current circles)",
    "ui-frame-dup": "Duplicate the current board",
    "ui-frame-remove": "Delete the current board",
    "ui-play": "Play / stop the morph animation across boards  (space)",
    "speed-slider": "How long each board-to-board morph takes",
    "loop-toggle": "Loop the animation continuously",
    "ui-export-open": "Open the export panel (SVG, GIF, video)",
    "rnd-density-slider": "How many strands are generated per press",
    "rnd-weave-slider": "How much strands thread between pegs (reverse pockets)",
    "rnd-detail-slider": "Crossings — higher shuffles the visiting order",
    "rnd-coverage-slider": "How much of the board each strand may span",
    "ui-random-shapes": "Generate random interwoven strands (replaces the last batch)",
    "shape-opacity-slider": "Opacity of the selected line (or of new lines)",
    "bg-color": "Artboard background colour",
    "grid-spacing-slider": "Gap between peg centres — max is what still fits the artboard",
    "all-diameter-slider": "Diameter of every circle — max is the largest non-overlapping size",
    "grid-density-slider": "Snap-grid cell size (visible while the grid is on)",
    "stripe-toggle": "Split the line into parallel rails (wireframe mode)",
    "stripe-width-slider": "Width of each stripe rail",
    "stripe-gap-slider": "Gap between stripe rails",
    "ui-line-negative": "Toggle the selected line as a cut-out  (N)",
    "ui-line-delete": "Delete the selected line  (Del)",
    "ui-circle-toggle": "Switch the selected circles on/off  (D)",
    "ui-circle-delete": "Delete the selected circles  (Del)",
    "ui-layer-add": "Add a layer (copies the current layer's pegs)",
    "shape-layer": "Which layer the selected line lives on",
    "rnd-scope": "Generate on the active layer only, or on every layer",
    "rnd-colours": "Keep each layer's colour, or pick fresh palette colours",
    "ui-export-svg": "Export the artwork as a static SVG",
    "ui-export-gif": "Export the animation as an animated GIF",
    "ui-export-video": "Export the animation as a .webm video",
  };
  for (const id in TIPS) {
    const el = document.getElementById(id);
    if (el) el.setAttribute("data-tip", TIPS[id]);
  }

  const tip = document.createElement("div");
  tip.className = "tooltip";
  document.body.appendChild(tip);
  let timer = null;
  let current = null;

  const hide = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    tip.classList.remove("show");
    current = null;
  };
  const show = (el) => {
    tip.textContent = el.getAttribute("data-tip") || "";
    tip.classList.add("show");
    const r = el.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    let left = r.left + r.width / 2 - tr.width / 2;
    let top = r.top - tr.height - 8;
    if (top < 4) top = r.bottom + 8; // flip below if no room above
    left = Math.max(6, Math.min(left, window.innerWidth - tr.width - 6));
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  };

  document.addEventListener("mouseover", (e) => {
    const el = e.target.closest && e.target.closest("[data-tip]");
    if (!el || el === current) return;
    hide();
    current = el;
    timer = setTimeout(() => {
      if (current === el && el.getAttribute("data-tip")) show(el);
    }, 650);
  });
  document.addEventListener("mouseout", (e) => {
    const el = e.target.closest && e.target.closest("[data-tip]");
    if (el && el === current) hide();
  });
  document.addEventListener("mousedown", hide, true);
  window.addEventListener("scroll", hide, true);
}

// --- Background reference image ---

function initBackgroundControls() {
  addClickHandler("ui-bg-upload", () => {
    const f = document.getElementById("bg-file");
    if (f) {
      f.value = "";
      f.click();
    }
  });
  addClickHandler("ui-bg-remove", removeBackgroundImage);

  const file = document.getElementById("bg-file");
  if (file)
    file.addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => loadBackgroundImageFromURL(reader.result);
      reader.readAsDataURL(f);
    });

  const editToggle = document.getElementById("bg-edit-toggle");
  if (editToggle)
    editToggle.addEventListener("change", () => {
      interactionState.bgEditMode = editToggle.checked;
    });

  const snapToggle = document.getElementById("bg-snap-toggle");
  if (snapToggle)
    snapToggle.addEventListener("change", () => {
      interactionState.bgSnap = snapToggle.checked;
    });

  const op = document.getElementById("bg-opacity-slider");
  if (op)
    op.addEventListener("input", () => {
      bgImage.opacity = parseFloat(op.value) / 100;
      const out = document.querySelector(".bg-opacity-output");
      if (out) out.textContent = op.value + "%";
    });

  const sc = document.getElementById("bg-scale-slider");
  if (sc)
    sc.addEventListener("input", () => {
      bgImage.scale = parseFloat(sc.value) / 100;
      const out = document.querySelector(".bg-scale-output");
      if (out) out.textContent = sc.value + "%";
    });
}

// --- Layers, depth grid, background colour & grid spacing wiring ---

function initLayersDepthAndCanvas() {
  // Per-shape opacity: affects the selected shape, otherwise sets the opacity
  // new shapes are drawn with.
  const opSlider = document.getElementById("shape-opacity-slider");
  if (opSlider)
    opSlider.addEventListener("input", () => {
      const v = parseFloat(opSlider.value) / 100;
      const out = document.querySelector(".shape-opacity-output");
      if (out) out.textContent = opSlider.value + "%";
      if (selectedRope) selectedRope.opacity = v;
      else activeOpacity = v;
    });
  if (opSlider)
    opSlider.addEventListener("change", () => {
      if (selectedRope) saveState();
    });

  // Per-shape layer assignment.
  const shapeLayer = document.getElementById("shape-layer");
  if (shapeLayer)
    shapeLayer.addEventListener("change", () => {
      const id = parseInt(shapeLayer.value, 10);
      if (selectedRope) {
        selectedRope.layerId = id;
        saveState();
      } else {
        activeLayerId = id;
        adoptActiveLayerInk();
        syncShapeControls();
      }
      rebuildLayerPanel();
    });

  // Add-layer button.
  addClickHandler("ui-layer-add", addLayer);

  // Background colour.
  const bgColor = document.getElementById("bg-color");
  if (bgColor) {
    bgColor.value = hsbToHex(currentColors.bgMain);
    bgColor.addEventListener("input", () => {
      setBackgroundColor(hexToHsb(bgColor.value));
    });
  }

  // Grid spacing / density — re-lays the peg grid live if one exists.
  const spacing = document.getElementById("grid-spacing-slider");
  if (spacing) {
    spacing.value = gridSettings.cellSize;
    const out = document.querySelector(".grid-spacing-output");
    if (out) out.textContent = gridSettings.cellSize;
    spacing.addEventListener("input", () => {
      setGridSpacing(parseFloat(spacing.value));
      if (out) out.textContent = gridSettings.cellSize;
      if (hasActiveGeneratedGrid()) initializePoles();
    });
    spacing.addEventListener("change", () => {
      if (hasActiveGeneratedGrid()) saveState();
    });
  }
  // Snap-grid density (cell size). Only visible while the grid is on.
  const density = document.getElementById("grid-density-slider");
  if (density) {
    density.value = gridSettings.snapCell;
    const out = document.querySelector(".grid-density-output");
    if (out) out.textContent = gridSettings.snapCell;
    density.addEventListener("input", () => {
      gridSettings.snapCell = constrain(Math.round(parseFloat(density.value)), 4, 600);
      if (out) out.textContent = gridSettings.snapCell;
    });
  }

  // Rows/cols also re-lay the live peg grid (handlers set gridSettings above).
  if (uiElements.offsetSlider)
    uiElements.offsetSlider.addEventListener("input", () => {
      if (hasActiveGeneratedGrid()) initializePoles();
    });
  if (uiElements.chaosSlider)
    uiElements.chaosSlider.addEventListener("input", () => {
      if (hasActiveGeneratedGrid()) initializePoles();
    });

  // "All circle Ø": set the diameter of every circle on the board at once.
  const allDia = document.getElementById("all-diameter-slider");
  if (allDia) {
    const out = document.querySelector(".all-diameter-output");
    if (out) out.textContent = allDia.value;
    allDia.addEventListener("input", () => {
      // Cap so growing all circles uniformly never makes same-layer pegs overlap.
      const r = constrain(
        parseFloat(allDia.value) / 2,
        poleSettings.minRadius,
        Math.max(poleSettings.minRadius, maxUniformPoleRadius())
      );
      for (const p of poles) p.radius = r;
      textRadius = r;
      if (out) out.textContent = allDia.value;
    });
    allDia.addEventListener("change", () => saveState());
  }

  // Depth-grid parameters. Once depth is on, changing any value re-applies it
  // live (no need to keep clicking "build"). 'input' is live (no undo spam),
  // 'change' records one undo step.
  const wireDepth = (id, outSel, key, fmt) => {
    const el = document.getElementById(id);
    if (!el) return;
    const out = document.querySelector(outSel);
    el.addEventListener("input", () => {
      depthGrid[key] = parseFloat(el.value);
      if (out) out.textContent = fmt ? fmt(el.value) : el.value;
      applyDepthGridLive(true);
    });
    el.addEventListener("change", () => applyDepthGridLive(false));
  };
  wireDepth("depth-steps-slider", ".depth-steps-output", "steps");
  wireDepth("depth-falloff-slider", ".depth-falloff-output", "falloff");
  wireDepth("depth-offset-slider", ".depth-offset-output", "offset");
  wireDepth("depth-rotate-slider", ".depth-rotate-output", "rotate", (v) => v + "°");
  addClickHandler("ui-depth-build", () => buildDepthGrid(false));
  addClickHandler("ui-depth-clear", clearDepthGrid);

  initBlendControls();

  // Collapse / expand the layers dock via its header label.
  const dockHead = document.querySelector(".layers-dock-head .panel-label");
  if (dockHead) {
    dockHead.style.cursor = "pointer";
    dockHead.dataset.tip = "Click to collapse / expand the layers panel";
    dockHead.addEventListener("click", () => {
      const dockEl = document.querySelector(".layers-dock");
      if (dockEl) dockEl.classList.toggle("collapsed");
    });
  }

  // Dock / undock the bottom preview strip.
  const dock = document.getElementById("layer-thumbs-dock");
  if (dock) {
    dock.addEventListener("click", () => {
      const wrap = document.getElementById("layer-thumbs-wrap");
      if (!wrap) return;
      const docked = wrap.classList.toggle("docked");
      dock.textContent = docked ? "▴" : "▾";
      dock.title = docked ? "Show layer previews" : "Hide layer previews";
    });
  }

  rebuildLayerPanel();
  linkSliderNumbers();
}

// Process / printing-ink palette: cyan-leaning blue, magenta-leaning pink and a
// clean yellow whose overlaps make bright green / orange / violet, plus those
// secondaries. Built to stay luminous under multiply (unlike pure RGB primaries,
// which multiply to mud). Clicking a swatch sets the current ink (and recolours
// the selected line, if any).
const INK_PALETTE = [
  "#1ba3e0", // process cyan-blue
  "#e0218a", // process magenta-pink
  "#f6d500", // process yellow
  "#16a34a", // green (cyan×yellow)
  "#f97316", // orange (magenta×yellow)
  "#7c3aed", // violet (cyan×magenta)
  // Extended set — same luminous printing-ink style (Riso/screenprint), not pure
  // RGB primaries, so overlaps stay clean.
  "#00b3a4", // teal
  "#ff5a5f", // coral red
  "#8bc34a", // lime
  "#ff8ac4", // soft pink
  "#3b5bdb", // indigo blue
  "#a259ff", // purple
  "#ffb703", // amber / gold
  "#06d6a0", // mint
  "#0096c7", // sky blue
  "#d62828", // poppy red
  "#5bc0eb", // light cyan
  "#c77dff", // lilac
];

function initBlendControls() {
  // The vivid-blend / ink-strength / shadow-lift controls were removed (too
  // fiddly); blendSettings keeps its defaults so the PNG export matches the
  // on-screen colours. Only the overlap-colour palette remains.
  const pal = document.getElementById("ink-palette");
  if (pal) {
    pal.innerHTML = "";
    for (const hex of INK_PALETTE) {
      const sw = document.createElement("button");
      sw.type = "button";
      sw.className = "ink-swatch";
      sw.style.background = hex;
      sw.title = "Use " + hex;
      sw.addEventListener("click", () => {
        activeColor = hexToHsb(hex);
        if (uiElements.colorPicker) uiElements.colorPicker.value = hex;
        if (selectedRope) {
          selectedRope.color = [...activeColor];
          saveState();
        } else {
          // No single line selected -> bind this Colour-blending pick to the
          // active layer so re-selecting the layer brings it back.
          rememberInkOnActiveLayer();
          rebuildLayerPanel();
        }
      });
      pal.appendChild(sw);
    }
  }
}


// Pairs every range slider with an optional number input (markup carries
// `data-slider="<sliderId>"`). Dragging the slider updates the number; typing a
// number (or pressing enter) drives the slider and fires its input/change
// handlers, clamped to the slider's min/max. This gives slider + direct numeric
// entry everywhere, without duplicating each control's logic.
function linkSliderNumbers() {
  document.querySelectorAll("input[type=number][data-slider]").forEach((num) => {
    const slider = document.getElementById(num.dataset.slider);
    if (!slider || num.dataset.linked) return;
    num.dataset.linked = "1";
    if (!num.getAttribute("min") && slider.min) num.min = slider.min;
    if (!num.getAttribute("max") && slider.max) num.max = slider.max;
    if (!num.getAttribute("step") && slider.step) num.step = slider.step;
    num.value = slider.value;
    slider.addEventListener("input", () => {
      if (document.activeElement !== num) num.value = slider.value;
    });
    const push = (fireChange) => {
      if (num.value === "" || num.value === "-") return;
      let v = parseFloat(num.value);
      if (isNaN(v)) return;
      const mn = parseFloat(slider.min);
      const mx = parseFloat(slider.max);
      if (!isNaN(mn)) v = Math.max(mn, v);
      if (!isNaN(mx)) v = Math.min(mx, v);
      slider.value = v;
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      if (fireChange) slider.dispatchEvent(new Event("change", { bubbles: true }));
    };
    num.addEventListener("input", () => push(false));
    num.addEventListener("change", () => push(true));
  });
}

// Renders the Layers panel: one row per layer (top of the list = front), with
// visibility, name (click to make active), opacity, blend mode, reorder and
// delete. Also refreshes the Shape panel's layer dropdown.
// Just the layer's sequential number (or "D" for the generated depth layer), for
// the small badge shown on each preview tile.
function layerNumber(l) {
  if (l.isDepth) return "D";
  let n = 0;
  for (const x of layers) {
    if (x.isDepth) continue;
    n++;
    if (x === l) return String(n);
  }
  return "";
}

// Clean, always-sequential display name for a layer. Until the user renames it
// by hand, a normal layer shows "Layer <n>" where n counts the non-depth layers
// from back (1) to front — so deleting and re-adding layers never leaves gaps.
function layerDisplayName(l) {
  if (l.userNamed) return l.name;
  if (l.isDepth) return "Depth";
  let n = 0;
  for (const x of layers) {
    if (x.isDepth) continue;
    n++;
    if (x === l) return "Layer " + n;
  }
  return l.name;
}

// Recolour every shape sitting on a layer to a single colour (HSB array). Used by
// the per-layer colour swatch: pick a colour on the layer and all its lines take
// it; to recolour just one line, click that line and use the Shape colour.
function recolorLayer(layerId, hsb) {
  let changed = false;
  for (const f of frames) {
    for (const r of f.ropes) {
      if (r.layerId === layerId && !r.frozen) {
        r.color = [...hsb];
        changed = true;
      }
    }
  }
  return changed;
}

// The colour that represents a layer in its panel swatch: the layer's
// explicitly-set colour, otherwise the colour of a shape that lives on it,
// otherwise the active ink. This makes each layer's swatch show that layer's
// actual colour instead of a shared default.
function layerColor(l) {
  if (l.color) return l.color;
  for (const r of ropes) {
    if (r.layerId === l.id && !r.frozen && r.color) return r.color;
  }
  return activeColor || currentColors.textMain;
}

// The line width every (non-frozen) shape on a layer draws at; falls back to 6
// for layers from before per-layer width existed.
function layerLineWidth(l) {
  return l && typeof l.lineWidth === "number" ? l.lineWidth : 6;
}

// Make the active layer's remembered ink (l.color) the current drawing colour and
// reflect it in the colour picker. Called whenever a layer becomes active, so
// switching to a layer restores the colour you last chose for it. A layer with no
// remembered colour (l.color == null) leaves the current colour untouched, so this
// never overwrites your colour for a layer you never assigned one to.
function adoptActiveLayerInk() {
  const l = getLayer(activeLayerId);
  if (l && l.color) {
    activeColor = [...l.color];
    if (uiElements.colorPicker)
      uiElements.colorPicker.value = hsbToHex(activeColor);
  }
}

// Remember the current activeColor as the active layer's ink, so re-selecting the
// layer restores it (see adoptActiveLayerInk). Used by the colour picker and the
// Colour-blending palette when NO single shape is selected — i.e. when the pick is
// choosing the layer's working colour, not recolouring one line. It only stores
// the preference; existing shapes are left as they are (the per-layer swatch is
// still the explicit "recolour every line" control).
function rememberInkOnActiveLayer() {
  const l = getLayer(activeLayerId);
  if (l && !l.isDepth && activeColor) l.color = [...activeColor];
}

// Mirror the active layer's line width onto the global Style "line width" slider
// (which edits the active layer), without re-firing its input handler.
function syncStrokeSliderToActiveLayer() {
  const L = getLayer(activeLayerId);
  if (!L || !uiElements.strokeSlider) return;
  const v = layerLineWidth(L);
  uiElements.strokeSlider.value = v;
  const num = document.querySelector('input[data-slider="stroke-slider"]');
  if (num && document.activeElement !== num) num.value = v;
}

// Axis-aligned bounding box of the drawn content (rope outlines), expanded by
// each rope's half stroke width so thick strokes aren't clipped. Used for the
// layer thumbnails and the auto-sized exports. Falls back to the full canvas
// when there's nothing drawn yet.
function contentBounds(opts) {
  opts = opts || {};
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let any = false;
  for (const r of ropes) {
    if (opts.visibleOnly) {
      const ly = getLayer(r.layerId);
      if (ly && !ly.visible) continue;
    }
    if (opts.layerId != null && r.layerId !== opts.layerId) continue;
    const hw = (r.strokeW || 0) / 2 + 1;
    for (const p of r.getOutline()) {
      minX = Math.min(minX, p.x - hw);
      minY = Math.min(minY, p.y - hw);
      maxX = Math.max(maxX, p.x + hw);
      maxY = Math.max(maxY, p.y + hw);
      any = true;
    }
  }
  if (opts.includePoles) {
    for (const p of poles) {
      if (opts.layerId != null && !(p.layerId == null || p.layerId === opts.layerId))
        continue;
      if (!p.pos) continue;
      minX = Math.min(minX, p.pos.x - p.radius);
      minY = Math.min(minY, p.pos.y - p.radius);
      maxX = Math.max(maxX, p.pos.x + p.radius);
      maxY = Math.max(maxY, p.pos.y + p.radius);
      any = true;
    }
  }
  if (!any) return { minX: 0, minY: 0, maxX: width, maxY: height, empty: true };
  return { minX, minY, maxX, maxY, empty: false };
}

// Reusable offscreen buffer for the layer thumbnails.
let thumbBuf = null;
const THUMB_W = 104;
const THUMB_H = 66;

// Framing for ONE layer's thumbnail: centres that layer's own content inside the
// tile, independent of where the artboard sits on screen and of the other layers.
function thumbFrame(layerId) {
  const b = contentBounds({ includePoles: true, layerId });
  const bw = Math.max(1, b.maxX - b.minX);
  const bh = Math.max(1, b.maxY - b.minY);
  const pad = 8;
  const s = Math.min((THUMB_W - pad * 2) / bw, (THUMB_H - pad * 2) / bh);
  return { b, ox: (THUMB_W - bw * s) / 2, oy: (THUMB_H - bh * s) / 2, s };
}

// Paints one layer's shapes into thumbBuf at thumbnail scale (its own content
// centred), then copies the pixels into the given <canvas>. Editing mode is
// forced to "rope" so the miniature uses the clean full-colour fill render.
function paintLayerThumb(layer, canvasEl) {
  if (!thumbBuf) {
    thumbBuf = createGraphics(THUMB_W, THUMB_H);
    // 1:1 pixels so drawImage copies the buffer at its true size on any display.
    thumbBuf.pixelDensity(1);
    thumbBuf.colorMode(HSB, 360, 100, 100, 1.0);
  }
  const frame = thumbFrame(layer.id);
  const prevMode = interactionState.currentMode;
  interactionState.currentMode = "rope";
  thumbBuf.push();
  thumbBuf.clear();
  thumbBuf.background(...currentColors.bgMain);
  thumbBuf.translate(frame.ox, frame.oy);
  thumbBuf.scale(frame.s);
  thumbBuf.translate(-frame.b.minX, -frame.b.minY);
  thumbBuf.blendMode(blendConst(layer.blend));
  for (const r of ropes) {
    if (r.layerId !== layer.id) continue;
    const wasSel = r.selected;
    r.selected = false;
    r.draw(thumbBuf, layer.opacity);
    r.selected = wasSel;
  }
  thumbBuf.blendMode(BLEND);
  thumbBuf.pop();
  interactionState.currentMode = prevMode;
  const ctx = canvasEl.getContext("2d");
  ctx.clearRect(0, 0, THUMB_W, THUMB_H);
  ctx.drawImage(thumbBuf.elt, 0, 0);
}

// Renders the bottom layer-preview strip: one small thumbnail per layer (front
// layer at the LEFT), each a live miniature of just that layer's shapes. Click a
// tile to make the layer active; the eye toggles its visibility.
function renderLayerThumbs() {
  const host = document.getElementById("layer-thumbs");
  if (!host || typeof createGraphics !== "function") return;
  host.innerHTML = "";
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    const tile = document.createElement("div");
    tile.className =
      "thumb-tile" +
      (l.id === activeLayerId ? " active" : "") +
      (l.visible ? "" : " off");
    tile.title =
      layerDisplayName(l) + " — click to edit · double-click the eye to hide";

    const c = document.createElement("canvas");
    c.width = THUMB_W;
    c.height = THUMB_H;
    c.className = "thumb-canvas";
    paintLayerThumb(l, c);
    c.addEventListener("click", () => {
      if (l.isDepth) return;
      activeLayerId = l.id;
      adoptActiveLayerInk();
      syncShapeControls();
      rebuildLayerPanel();
    });

    // A small visibility eye, overlaid in the corner (no large text label).
    const eye = document.createElement("button");
    eye.type = "button";
    eye.className = "thumb-eye" + (l.visible ? "" : " off");
    eye.textContent = l.visible ? "◉" : "○";
    eye.title = l.visible ? "Hide layer" : "Show layer";
    eye.addEventListener("click", (e) => {
      e.stopPropagation();
      l.visible = !l.visible;
      rebuildLayerPanel();
    });

    // Small layer-number badge in the top-right corner of the preview.
    const num = document.createElement("span");
    num.className = "thumb-num";
    num.textContent = layerNumber(l);

    tile.appendChild(c);
    tile.appendChild(eye);
    tile.appendChild(num);
    host.appendChild(tile);
  }
}

// Lightweight per-tick refresh: just repaint the existing tile canvases so the
// previews stay live as you draw, without rebuilding the DOM (which would drop
// listeners and flicker). Falls back to a full rebuild if the strip is stale.
function refreshThumbImages() {
  const host = document.getElementById("layer-thumbs");
  if (!host) return;
  const canvases = host.querySelectorAll("canvas.thumb-canvas");
  if (canvases.length !== layers.length) {
    renderLayerThumbs();
    return;
  }
  // Tiles are laid out front-first (layers reversed); match that order here.
  let k = 0;
  for (let i = layers.length - 1; i >= 0; i--) {
    paintLayerThumb(layers[i], canvases[k++]);
  }
}

// Layers whose detail controls (opacity / width / blend) are expanded.
const expandedLayers = new Set();

function rebuildLayerPanel() {
  renderLayerThumbs();
  const list = document.getElementById("layer-list");
  if (list) {
    list.innerHTML = "";
    // Show front layer (last in z-order) at the TOP of the list.
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      const row = document.createElement("div");
      row.className =
        "layer-row" +
        (l.id === activeLayerId ? " active" : "") +
        (l.locked ? " locked" : "");

      // Drag-and-drop reordering (front layer at the top of the list).
      row.draggable = true;
      row.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/plain", String(l.id));
        e.dataTransfer.effectAllowed = "move";
      });
      row.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      });
      row.addEventListener("drop", (e) => {
        e.preventDefault();
        const fromId = parseInt(e.dataTransfer.getData("text/plain"), 10);
        if (!Number.isFinite(fromId) || fromId === l.id) return;
        const from = layers.findIndex((x) => x.id === fromId);
        const to = layers.findIndex((x) => x.id === l.id);
        if (from < 0 || to < 0) return;
        const [moved] = layers.splice(from, 1);
        layers.splice(to, 0, moved);
        rebuildLayerPanel();
        saveState();
      });

      const vis = document.createElement("button");
      vis.type = "button";
      vis.className = "layer-vis" + (l.visible ? "" : " off");
      vis.textContent = l.visible ? "◉" : "○";
      vis.title = l.visible ? "Hide layer" : "Show layer";
      vis.addEventListener("click", () => {
        l.visible = !l.visible;
        rebuildLayerPanel();
      });

      const lock = document.createElement("button");
      lock.type = "button";
      lock.className = "layer-lock" + (l.locked ? " on" : "");
      // Monochrome padlock (open when unlocked) — no emoji colour noise.
      lock.innerHTML = l.locked
        ? '<svg viewBox="0 0 24 24" width="13" height="13"><rect x="5" y="10" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 10V7a4 4 0 018 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>'
        : '<svg viewBox="0 0 24 24" width="13" height="13"><rect x="5" y="10" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 10V7a4 4 0 018 0" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
      lock.title = l.locked ? "Unlock layer" : "Lock layer (blocks all edits)";
      lock.addEventListener("click", () => {
        l.locked = !l.locked;
        if (l.locked) {
          // Drop any selection living on the freshly locked layer.
          selectedPoles = selectedPoles.filter((p) => p.layerId !== l.id);
          if (selectedRope && selectedRope.layerId === l.id) {
            selectedRope.selected = false;
            selectedRope = null;
          }
        }
        rebuildLayerPanel();
      });

      const name = document.createElement("span");
      name.className = "layer-name";
      name.textContent = layerDisplayName(l);
      name.title = "Click to make this the active layer · double-click to rename";
      name.addEventListener("click", () => {
        if (l.isDepth) return; // depth is generated; never the active draw layer
        activeLayerId = l.id;
        adoptActiveLayerInk();
        syncShapeControls();
        rebuildLayerPanel();
      });
      // Inline rename on double-click (no blocking prompt).
      name.addEventListener("dblclick", () => {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "layer-rename";
        input.value = layerDisplayName(l);
        name.replaceWith(input);
        input.focus();
        input.select();
        const commit = () => {
          const v = input.value.trim();
          if (v) {
            l.name = v;
            l.userNamed = true;
          }
          rebuildLayerPanel();
        };
        input.addEventListener("blur", commit);
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") input.blur();
          if (e.key === "Escape") {
            input.value = "";
            input.blur();
          }
          e.stopPropagation();
        });
      });

      // Per-layer colour swatch: recolours every line on this layer at once.
      const swatch = document.createElement("input");
      swatch.type = "color";
      swatch.className = "layer-color";
      swatch.title = "Recolour every line on this layer";
      swatch.value = hsbToHex(layerColor(l));
      swatch.addEventListener("input", () => {
        const hsb = hexToHsb(swatch.value);
        l.color = hsb;
        recolorLayer(l.id, hsb);
        renderLayerThumbs();
        if (selectedRope && selectedRope.layerId === l.id) syncShapeControls();
      });
      swatch.addEventListener("change", () => saveState());

      const move = document.createElement("div");
      move.className = "layer-move";
      const up = document.createElement("button");
      up.type = "button";
      up.textContent = "▲";
      up.title = "Move toward front";
      up.addEventListener("click", () => moveLayer(l.id, 1));
      const down = document.createElement("button");
      down.type = "button";
      down.textContent = "▼";
      down.title = "Move toward back";
      down.addEventListener("click", () => moveLayer(l.id, -1));
      move.appendChild(up);
      move.appendChild(down);

      const del = document.createElement("button");
      del.type = "button";
      del.className = "layer-del";
      del.textContent = "×";
      del.title = "Delete layer";
      del.addEventListener("click", () => deleteLayer(l.id));

      // Opacity row: slider + direct numeric entry.
      const opRow = document.createElement("div");
      opRow.className = "layer-ctrls";
      const opLabel = document.createElement("span");
      opLabel.className = "layer-sublabel";
      opLabel.textContent = "opacity";
      const op = document.createElement("input");
      op.type = "range";
      op.className = "slider layer-op";
      op.min = "0";
      op.max = "100";
      op.step = "1";
      op.value = Math.round(l.opacity * 100);
      op.title = "Layer opacity";
      const opNum = document.createElement("input");
      opNum.type = "number";
      opNum.className = "num layer-num";
      opNum.min = "0";
      opNum.max = "100";
      opNum.step = "1";
      opNum.value = Math.round(l.opacity * 100);
      const setOp = (v) => {
        v = constrain(Math.round(v), 0, 100);
        l.opacity = v / 100;
        op.value = v;
        opNum.value = v;
      };
      op.addEventListener("input", () => setOp(parseFloat(op.value)));
      opNum.addEventListener("input", () => {
        if (opNum.value !== "") setOp(parseFloat(opNum.value));
      });
      opRow.appendChild(opLabel);
      opRow.appendChild(op);
      opRow.appendChild(opNum);

      // Line-width row: per-layer stroke width (slider + direct numeric entry).
      const lwRow = document.createElement("div");
      lwRow.className = "layer-ctrls";
      const lwLabel = document.createElement("span");
      lwLabel.className = "layer-sublabel";
      lwLabel.textContent = "line";
      const lw = document.createElement("input");
      lw.type = "range";
      lw.className = "slider layer-lw";
      lw.dataset.layer = l.id;
      lw.min = "0.5";
      lw.max = "300";
      lw.step = "0.5";
      lw.value = layerLineWidth(l);
      lw.title = "Layer line width";
      const lwNum = document.createElement("input");
      lwNum.type = "number";
      lwNum.className = "num layer-num layer-lw-num";
      lwNum.dataset.layer = l.id;
      lwNum.min = "0.5";
      lwNum.max = "300";
      lwNum.step = "0.5";
      lwNum.value = layerLineWidth(l);
      const setLw = (v) => {
        v = constrain(v, 0.5, 300);
        l.lineWidth = v;
        lw.value = v;
        lwNum.value = v;
        if (l.id === activeLayerId) syncStrokeSliderToActiveLayer();
      };
      lw.addEventListener("input", () => setLw(parseFloat(lw.value)));
      lwNum.addEventListener("input", () => {
        if (lwNum.value !== "") setLw(parseFloat(lwNum.value));
      });
      lwRow.appendChild(lwLabel);
      lwRow.appendChild(lw);
      lwRow.appendChild(lwNum);

      // Blend row: the Normal / Multiply / Screen control lives cleanly inside
      // the layer block, not floating beside it.
      const blendRow = document.createElement("div");
      blendRow.className = "layer-ctrls";
      const blendLabel = document.createElement("span");
      blendLabel.className = "layer-sublabel";
      blendLabel.textContent = "blend";
      const blend = document.createElement("select");
      blend.className = "layer-blend";
      blend.title = "Blend mode";
      for (const mode of ["normal", "multiply", "screen"]) {
        const o = document.createElement("option");
        o.value = mode;
        o.textContent = mode;
        if (l.blend === mode) o.selected = true;
        blend.appendChild(o);
      }
      blend.addEventListener("change", () => {
        l.blend = blend.value;
        // A hand-picked blend stops tracking the background brightness.
        l.autoBlend = false;
      });
      blendRow.appendChild(blendLabel);
      blendRow.appendChild(blend);

      // Compact row: one line; detail controls tucked behind an expander.
      const expanded = expandedLayers.has(l.id);
      const expand = document.createElement("button");
      expand.type = "button";
      expand.className = "layer-expand";
      expand.textContent = expanded ? "▾" : "▸";
      expand.dataset.tip = "Opacity, line width, blend, reorder";
      expand.addEventListener("click", () => {
        if (expandedLayers.has(l.id)) expandedLayers.delete(l.id);
        else expandedLayers.add(l.id);
        rebuildLayerPanel();
      });

      const head = document.createElement("div");
      head.className = "layer-head";
      head.appendChild(expand);
      head.appendChild(vis);
      head.appendChild(lock);
      head.appendChild(name);
      head.appendChild(swatch);
      head.appendChild(del);

      const body = document.createElement("div");
      body.className = "layer-body";
      body.hidden = !expanded;
      const moveRow = document.createElement("div");
      moveRow.className = "layer-ctrls";
      const moveLabel = document.createElement("span");
      moveLabel.className = "layer-sublabel";
      moveLabel.textContent = "order";
      moveRow.appendChild(moveLabel);
      moveRow.appendChild(move);
      body.appendChild(opRow);
      body.appendChild(lwRow);
      body.appendChild(blendRow);
      body.appendChild(moveRow);

      row.appendChild(head);
      row.appendChild(body);
      list.appendChild(row);
    }
  }
  populateShapeLayerSelect();
  syncStrokeSliderToActiveLayer();
}

// Fills the Shape panel's layer dropdown and selects the current shape's layer
// (or the active layer when nothing is selected).
function populateShapeLayerSelect() {
  const sel = document.getElementById("shape-layer");
  if (!sel) return;
  sel.innerHTML = "";
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    if (l.isDepth) continue; // depth is generated; not a shape-assignment target
    const o = document.createElement("option");
    o.value = l.id;
    o.textContent = layerDisplayName(l);
    sel.appendChild(o);
  }
  sel.value = selectedRope ? selectedRope.layerId : activeLayerId;
}

// Mirrors the selected shape's appearance into the Shape panel controls.
function syncShapeControls() {
  if (uiElements.colorPicker)
    uiElements.colorPicker.value = hsbToHex(
      (selectedRope && selectedRope.color) || activeColor || currentColors.textMain
    );
  const opSlider = document.getElementById("shape-opacity-slider");
  if (opSlider) {
    const v = selectedRope ? selectedRope.opacity : activeOpacity;
    opSlider.value = Math.round((v != null ? v : 0.9) * 100);
    const num = document.getElementById("shape-opacity-num");
    if (num && document.activeElement !== num) num.value = opSlider.value;
  }
  populateShapeLayerSelect();
}

// Keeps the background-colour picker in sync after load.
function syncBackgroundColorControl() {
  const bgColor = document.getElementById("bg-color");
  if (bgColor) bgColor.value = hsbToHex(currentColors.bgMain);
}

function loadBackgroundImageFromURL(url) {
  loadImage(
    url,
    (img) => {
      bgImage.img = img;
      bgImage.baseW = img.width;
      bgImage.baseH = img.height;
      // Fit comfortably inside the canvas to start.
      const fit = Math.min(width / img.width, height / img.height) * 0.8;
      bgImage.scale = fit > 0 ? fit : 1;
      bgImage.x = width / 2;
      bgImage.y = height / 2;
      bgImage.visible = true;
      syncBgControls();
    },
    () => alert("Couldn't load that image.")
  );
}

function removeBackgroundImage() {
  bgImage.img = null;
  bgImage.visible = false;
  bgImage.dragOffset = null;
  interactionState.bgEditMode = false;
  const editToggle = document.getElementById("bg-edit-toggle");
  if (editToggle) editToggle.checked = false;
}

// Reflect bgImage.scale/opacity back into the sliders (e.g. after a wheel-resize
// or a fresh upload).
function syncBgControls() {
  const sc = document.getElementById("bg-scale-slider");
  if (sc) {
    sc.value = Math.round(bgImage.scale * 100);
    const out = document.querySelector(".bg-scale-output");
    if (out) out.textContent = sc.value + "%";
  }
  const op = document.getElementById("bg-opacity-slider");
  if (op) {
    op.value = Math.round(bgImage.opacity * 100);
    const out = document.querySelector(".bg-opacity-output");
    if (out) out.textContent = op.value + "%";
  }
}

// --- Project save / load (JSON) ---

// Captures the full construction — every board's circles (with their stroke
// assignments) and strokes — plus the editor settings, into a plain object.
function serializeProject() {
  commitFrame();
  return {
    format: "ahof-project",
    version: 2,
    currentFrameIndex,
    settings: {
      tightness: parseFloat(uiElements.thresholdSlider.value),
      strokeW: parseFloat(uiElements.strokeSlider.value),
      gridRows: gridSettings.rows,
      gridCols: gridSettings.cols,
      gridSpacing: gridSettings.cellSize,
      snapCell: gridSettings.snapCell,
      showGrid: interactionState.showGrid,
      bgColor: [...currentColors.bgMain],
    },
    layers: layers.map((l) => ({
      id: l.id,
      name: l.name,
      userNamed: !!l.userNamed,
      opacity: l.opacity,
      blend: l.blend,
      autoBlend: !!l.autoBlend,
      color: l.color ? [...l.color] : null,
      lineWidth: layerLineWidth(l),
      visible: l.visible,
      locked: !!l.locked,
      isDepth: !!l.isDepth,
    })),
    activeLayerId,
    frames: frames.map((f) => ({
      poles: f.poles.map((p) => ({
        x: p.pos.x,
        y: p.pos.y,
        radius: p.radius,
        isEnabled: p.isEnabled,
        puid: p.puid,
        assignedRopeUid: p.assignedRopeUid ?? null,
        layerId: p.layerId ?? null,
        generated: !!p.generated,
      })),
      ropes: f.ropes.map((r) => ({
        uid: r.uid,
        color: r.color ? [...r.color] : null,
        inverted: !!r.inverted,
        strokeW: r.strokeW,
        opacity: r.opacity != null ? r.opacity : 0.9,
        layerId: r.layerId,
        frozen: !!r.frozen,
        points: r.getOutline().map((p) => ({
          x: Math.round(p.x * 100) / 100,
          y: Math.round(p.y * 100) / 100,
        })),
      })),
    })),
  };
}

function saveProject() {
  const blob = new Blob([JSON.stringify(serializeProject())], {
    type: "application/json",
  });
  downloadBlob(blob, "ahof_" + Date.now() + ".json");
}

function poleFromData(d) {
  const p = new Pole(d.x, d.y, d.radius);
  p.isEnabled = d.isEnabled !== false;
  if (typeof d.puid === "number") p.puid = d.puid;
  p.assignedRopeUid = d.assignedRopeUid ?? null;
  p.layerId = d.layerId ?? null;
  p.generated = !!d.generated;
  return p;
}

function ropeFromData(d, index) {
  const pts = (d.points || []).map((pt) => ({ x: pt.x, y: pt.y }));
  const rope = new Rope(index, pts);
  if (typeof d.uid === "number") rope.uid = d.uid;
  rope.color = d.color ? [...d.color] : null;
  rope.inverted = !!d.inverted;
  if (typeof d.strokeW === "number") rope.strokeW = d.strokeW;
  if (typeof d.opacity === "number") rope.opacity = d.opacity;
  if (typeof d.layerId === "number") rope.layerId = d.layerId;
  rope.frozen = !!d.frozen;
  // The saved points ARE the settled shape; it re-settles (idempotently) on
  // the first frames after load.
  if (!rope.frozen) rope.wake();
  else rope.settled = true;
  return rope;
}

function loadProject(obj) {
  if (!obj || obj.format !== "ahof-project" || !Array.isArray(obj.frames)) {
    alert("That doesn't look like an A.HOF project file.");
    return;
  }
  const usedUids = [];
  const usedPoleUids = [];
  const newFrames = obj.frames.map((f) => ({
    poles: (f.poles || []).map((p) => {
      const pole = poleFromData(p);
      usedPoleUids.push(pole.puid);
      return pole;
    }),
    ropes: (f.ropes || []).map((r, i) => {
      const rope = ropeFromData(r, i);
      usedUids.push(rope.uid);
      return rope;
    }),
  }));
  if (newFrames.length === 0) newFrames.push({ poles: [], ropes: [] });

  if (animation.playing) stopAnimation();
  frames = newFrames;
  reserveRopeUids(usedUids);
  reservePoleUids(usedPoleUids);
  lastGeometrySig = null; // force a fresh solve of the loaded board

  // Restore layers (or synthesise one for older, layer-less project files).
  if (Array.isArray(obj.layers) && obj.layers.length > 0) {
    layers = obj.layers.map((l) => ({
      id: l.id,
      name: l.name || "Layer " + l.id,
      userNamed: !!l.userNamed,
      opacity: typeof l.opacity === "number" ? l.opacity : 1,
      blend: ["multiply", "screen", "normal"].includes(l.blend) ? l.blend : "multiply",
      // Older files have no autoBlend flag; treat their saved blend as a manual
      // choice (don't let it get re-picked under the cursor).
      autoBlend: l.autoBlend === true,
      color: Array.isArray(l.color) ? [...l.color] : null,
      // Older files have no per-layer line width: fall back to the saved global
      // stroke width so they look the same.
      lineWidth:
        typeof l.lineWidth === "number"
          ? l.lineWidth
          : obj.settings && typeof obj.settings.strokeW === "number"
          ? obj.settings.strokeW
          : 6,
      visible: l.visible !== false,
      locked: !!l.locked,
      isDepth: !!l.isDepth,
    }));
    reserveLayerIds(layers.map((l) => l.id));
    activeLayerId =
      typeof obj.activeLayerId === "number" ? obj.activeLayerId : layers[0].id;
  } else {
    layers = [makeLayer("Layer 1")];
    activeLayerId = layers[0].id;
  }
  ensureLayers();
  // If a saved depth layer came back, leave depth live re-apply on.
  depthGrid.active = layers.some((l) => l.isDepth);
  // The active layer must never be the (frozen) depth layer.
  if (getLayer(activeLayerId) && getLayer(activeLayerId).isDepth) {
    const live = layers.filter((l) => !l.isDepth);
    if (live.length) activeLayerId = live[live.length - 1].id;
  }
  // Snap any rope pointing at a missing layer onto the back layer.
  const validLayerIds = new Set(layers.map((l) => l.id));
  for (const f of frames) {
    for (const r of f.ropes)
      if (!validLayerIds.has(r.layerId)) r.layerId = layers[0].id;
  }
  currentFrameIndex = constrain(
    obj.currentFrameIndex || 0,
    0,
    frames.length - 1
  );
  poles = frames[currentFrameIndex].poles;
  ropes = frames[currentFrameIndex].ropes;
  selectedPoles = [];
  selectedRope = null;

  const s = obj.settings || {};
  if (typeof s.tightness === "number" && uiElements.thresholdSlider) {
    uiElements.thresholdSlider.value = s.tightness;
  } else if (typeof s.tension === "number" && uiElements.thresholdSlider) {
    // Legacy spring-era files: any tension meant "settles fully taut".
    uiElements.thresholdSlider.value = 100;
  }
  if (typeof s.strokeW === "number" && uiElements.strokeSlider)
    uiElements.strokeSlider.value = s.strokeW;
  if (typeof s.gridRows === "number") {
    gridSettings.rows = s.gridRows;
    if (uiElements.offsetSlider) uiElements.offsetSlider.value = s.gridRows;
  }
  if (typeof s.gridCols === "number") {
    gridSettings.cols = s.gridCols;
    if (uiElements.chaosSlider) uiElements.chaosSlider.value = s.gridCols;
  }
  if (typeof s.gridSpacing === "number") setGridSpacing(s.gridSpacing);
  if (typeof s.snapCell === "number") gridSettings.snapCell = s.snapCell;
  if (Array.isArray(s.bgColor)) setBackgroundColor(s.bgColor);
  toggleGrid(!!s.showGrid);
  syncBackgroundColorControl();
  updateSliderOutputs();
  rebuildLayerPanel();

  resetUndo();
  rebuildFrameStrip();
}

function openProjectFile() {
  const input = document.getElementById("project-file");
  if (input) {
    input.value = "";
    input.click();
  }
}

// --- Deep Copy Functions ---
function deepCopyPole(originalPole) {
  if (!originalPole) return null;
  const copiedPole = new Pole(
    originalPole.pos.x,
    originalPole.pos.y,
    originalPole.radius
  );
  copiedPole.isEnabled = originalPole.isEnabled;
  copiedPole.isSelected = originalPole.isSelected;
  copiedPole.lastSelected = originalPole.lastSelected;
  copiedPole.id = originalPole.id;
  // Contacts reference pegs by puid, so copies (undo snapshots, frame copies)
  // must keep the SAME identity as the pole they mirror.
  copiedPole.puid = originalPole.puid;
  copiedPole.assignedRopeUid = originalPole.assignedRopeUid ?? null;
  copiedPole.layerId = originalPole.layerId ?? null;
  copiedPole.generated = !!originalPole.generated;
  return copiedPole;
}

function deepCopyRope(originalRope) {
  if (!originalRope) return null;
  const copiedRope = new Rope(originalRope.id, []);
  copiedRope.uid = originalRope.uid; // preserve stable identity for assignments
  copiedRope.strokeW = originalRope.strokeW;
  copiedRope.selected = originalRope.selected;
  copiedRope.inverted = originalRope.inverted;
  copiedRope.color = originalRope.color ? [...originalRope.color] : null;
  copiedRope.opacity = originalRope.opacity != null ? originalRope.opacity : 0.9;
  copiedRope.layerId = originalRope.layerId;
  copiedRope.frozen = !!originalRope.frozen;
  copiedRope.generatedRandom = !!originalRope.generatedRandom;
  copiedRope.drawnPath = originalRope.drawnPath.map((p) => ({ x: p.x, y: p.y }));
  copiedRope.outline = originalRope.outline.map((p) => ({ x: p.x, y: p.y }));
  copiedRope.settled = !!originalRope.settled;
  return copiedRope;
}

function areStatesEqual(state1, state2) {
  const DISTANCE_THRESHOLD = 0.75;
  const THRESHOLD_SQUARED = DISTANCE_THRESHOLD * DISTANCE_THRESHOLD;
  if (
    state1.ropes.length !== state2.ropes.length ||
    state1.poles.length !== state2.poles.length
  ) {
    return false;
  }
  for (let i = 0; i < state1.ropes.length; i++) {
    const rope1 = state1.ropes[i];
    const rope2 = state2.ropes[i];
    const o1 = rope1.getOutline ? rope1.getOutline() : rope1.outline;
    const o2 = rope2.getOutline ? rope2.getOutline() : rope2.outline;
    if (o1.length !== o2.length) return false;
    if (!!rope1.inverted !== !!rope2.inverted) return false;
    // Treat appearance changes (colour, opacity, layer) as real edits so they
    // land their own undo step even when the geometry is unchanged.
    if (!!rope1.frozen !== !!rope2.frozen) return false;
    if (rope1.layerId !== rope2.layerId) return false;
    if (Math.abs((rope1.opacity ?? 0.9) - (rope2.opacity ?? 0.9)) > 0.001)
      return false;
    const c1 = rope1.color, c2 = rope2.color;
    if (!!c1 !== !!c2) return false;
    if (c1 && c2 && (c1[0] !== c2[0] || c1[1] !== c2[1] || c1[2] !== c2[2]))
      return false;
    for (let j = 0; j < o1.length; j++) {
      const dx = o1[j].x - o2[j].x;
      const dy = o1[j].y - o2[j].y;
      if (dx * dx + dy * dy > THRESHOLD_SQUARED) return false;
    }
  }
  for (let i = 0; i < state1.poles.length; i++) {
    const pole1 = state1.poles[i];
    const pole2 = state2.poles[i];
    const dx = pole1.pos.x - pole2.pos.x;
    const dy = pole1.pos.y - pole2.pos.y;
    if (dx * dx + dy * dy > THRESHOLD_SQUARED) return false;
    if (pole1.radius !== pole2.radius || pole1.isEnabled !== pole2.isEnabled)
      return false;
  }
  return true;
}

function triggerPulse() {
  const blob = document.getElementById("ui-undo");
  if (!blob) return;
  blob.classList.add("is-pulsing");
  blob.addEventListener(
    "animationend",
    () => {
      blob.classList.remove("is-pulsing");
    },
    { once: true }
  );
}

function triggerAnimation(element) {
  const animator = document.getElementById(element);
  if (!animator) return;
  animator.classList.add("is-active");
  animator.addEventListener(
    "animationend",
    () => {
      animator.classList.remove("is-active");
    },
    { once: true }
  );
}
