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

// Colour applied to newly drawn shapes (HSB). Updated by the colour picker.
let activeColor = null;

// --- Settings ---
const ropeSettings = {
  numSubsteps: 20,
  ropeThickness: 0.5,
  targetSegmentRestLength: 3,
  minDrawDistSq: 8 * 8,
};

const poleSettings = {
  defaultRadius: 55,
  minRadius: 5,
  maxRadius: 200,
};

const gridSettings = {
  rows: 5,
  cols: 5,
  cellSize: 10,
};

const sketchDimensions = {
  width: 800,
  height: 800,
};

// --- Interaction State ---
const interactionState = {
  modes: ["rope", "pole_adjust"],
  currentMode: "rope",
  draggedJoint: null,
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
  // Map of joint -> {ox,oy}: the span of band edge currently pinned to the cursor.
  pinned: null,
};

const renderState = {
  ropeRenderModes: ["wireframe", "fill"],
  currentRopeRenderModeIndex: 0,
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
let textRadius = 0;
const gridParams = {};

const currentColors = {
  textMain: [210, 10, 20], // dark blue-gray text
  bgMain: [0, 0, 100], // white background
  bgMuted: [10, 10, 95], // light gray background
  border: [0, 0, 80], // medium gray border
  link: [5, 79, 95], // accent
};

// --- Undo/Redo (per current frame) ---
let undoStack = [];
let redoStack = [];
const MAX_UNDO_STATES = 50;

// --- Main p5.js functions ---

function setup() {
  const container = document.getElementById("canvas");
  let p5canvas = createCanvas(container.offsetWidth, container.offsetHeight);
  p5canvas.parent(container);

  sketchDimensions.width = width;
  sketchDimensions.height = height;

  colorMode(HSB, 360, 100, 100, 1.0);
  angleMode(DEGREES);

  activeColor = [...currentColors.textMain];

  initializeUI();

  // Create the very first frame, then fill it with a default grid of poles.
  frames = [createFrame()];
  currentFrameIndex = 0;
  poles = frames[0].poles;
  ropes = frames[0].ropes;
  initializePoles();
  saveState(); // Save empty stage

  calculateGridParameters(2);
  rebuildFrameStrip();

  screenBoundsRect = { xMin: 0, xMax: width, yMin: 0, yMax: height };
  trashcan = { r: 150 };
}

function draw() {
  let currentTension = parseFloat(uiElements.thresholdSlider.value);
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

  handleBackground();
  updatePhysics(currentTension);
  drawPoles();
  drawRopes(ropeThickness);
  drawCreatePoleCrosshair();
  drawSelectionBox();
  drawTrashcan();
  updateUIText();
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
function drawFrameStatic(frame, ropeThickness) {
  const shapes = [];
  for (const r of frame.ropes) {
    const pts = resampleClosed(r.getOutline(), animation.sampleCount);
    if (pts.length < 3) continue;
    const col = r.inverted ? currentColors.bgMain : r.color || currentColors.textMain;
    shapes.push({ pts, col, invScore: r.inverted ? 1 : 0 });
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

// Draw solid shapes first, then "negative" (hole) shapes on top so subtracted
// regions punch through correctly.
function paintShapes(shapes, ropeThickness) {
  shapes.sort((a, b) => a.invScore - b.invScore);
  for (const s of shapes) {
    drawClosedShape(window, s.pts, s.col, ropeThickness);
  }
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

  const effColor = (r) => (r.inverted ? currentColors.bgMain : r.color || currentColors.textMain);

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

  return {
    pts,
    col: lerpHSB(colA, colB, t),
    invScore: invA + (invB - invA) * t,
  };
}

// --- Drawing Functions ---
function handleBackground() {
  if (
    interactionState.snapModeEnabled &&
    interactionState.currentMode === "pole_adjust"
  ) {
    // Draw continuous grid lines
    setLineDash([]);
    stroke(...currentColors.bgMuted, 1);
    strokeWeight(0.25);
    let startX = gridParams.paddingHorizontal % gridSettings.cellSize;
    let startY = gridParams.paddingVertical % gridSettings.cellSize;
    for (let x = startX; x < width; x += gridSettings.cellSize) {
      line(x, 0, x, height);
    }
    for (let y = startY; y < height; y += gridSettings.cellSize) {
      line(0, y, width, y);
    }
    noStroke();
  } else if (interactionState.currentMode === "pole_adjust") {
    background(...currentColors.textMain, 0.025);
    // Draw grid dots
    fill(...currentColors.bgMuted, 1);
    noStroke();
    const dotDiameter = 2;

    // Adjust the starting position for grid dots
    let startX = gridParams.paddingHorizontal % gridSettings.cellSize;
    let startY = gridParams.paddingVertical % gridSettings.cellSize;

    // Draw grid dots
    for (let x = startX; x < width; x += gridSettings.cellSize) {
      for (let y = startY; y < height; y += gridSettings.cellSize) {
        ellipse(x, y, dotDiameter, dotDiameter);
      }
    }
  }
}

function updatePhysics(currentTension) {
  for (let rope of ropes) rope.updateSpringiness(currentTension);
  for (let s = 0; s < ropeSettings.numSubsteps; s++) {
    for (let rope of ropes) rope.updatePhysics(poles, screenBoundsRect);
  }
}

function drawPoles() {
  for (let pole of poles) {
    pole.draw();
  }
}

function drawRopes(ropeThickness) {
  for (let rope of ropes) {
    rope.strokeW = ropeThickness;
    rope.draw();
  }
  // sketch line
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

function drawCreatePoleCrosshair() {
  if (
    keyIsDown(CONTROL) &&
    interactionState.currentMode === "pole_adjust" &&
    !interactionState.crosshairToggle
  ) {
    cursor(CROSS);
    noStroke();
    fill(color(...currentColors.textMain, 0.15));
    if (interactionState.snapModeEnabled) {
      let offsetX = gridParams.paddingHorizontal % gridSettings.cellSize;
      let offsetY = gridParams.paddingVertical % gridSettings.cellSize;
      let targetMousePosX =
        round((mouseX - offsetX) / gridSettings.cellSize) *
          gridSettings.cellSize +
        offsetX;
      let targetMousePosY =
        round((mouseY - offsetY) / gridSettings.cellSize) *
          gridSettings.cellSize +
        offsetY;
      drawCross(targetMousePosX, targetMousePosY, 0.5, 3000, 0);
    } else {
      drawCross(mouseX, mouseY, 0.5, 3000, 0);
    }
  }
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

function drawTrashcan() {
  if (
    interactionState.currentMode === "rope" &&
    interactionState.draggedJoint
  ) {
    let alpha = map(
      dist(mouseX, mouseY, sketchDimensions.height, sketchDimensions.width),
      0,
      sqrt(
        sketchDimensions.height * sketchDimensions.height +
          sketchDimensions.width * sketchDimensions.width
      ),
      1.0,
      0.25
    );
    fill(...currentColors.textMain, alpha / 4);
    strokeWeight(1);
    if (!interactionState.isDraggingOverTrashcan) {
      setLineDash([3, 3]);
      stroke(...currentColors.link, alpha);
      ellipse(sketchDimensions.width, sketchDimensions.height, trashcan.r);
      setLineDash([0]);
      noStroke();
      drawCross(
        sketchDimensions.width - 30,
        sketchDimensions.height - 30,
        15,
        1,
        45
      );
    } else {
      setLineDash([3, 3]);
      stroke(...currentColors.link, alpha);
      ellipse(sketchDimensions.width, sketchDimensions.height, trashcan.r);
      setLineDash([0]);
      noStroke();
      fill(...currentColors.link, alpha);
      drawCross(
        sketchDimensions.width - 30,
        sketchDimensions.height - 30,
        30,
        1,
        45
      );
    }
  }
}

function updateUIText() {
  if (animation.playing) {
    uiElements.textSelectedMode.textContent = " ANIMATION PLAYING";
    uiElements.textSelectedInfo.innerHTML =
      "Morphing board to board. <br/> Press play/space to stop.";
    uiElements.textSelectedStatus.innerHTML = " <br/> ";
    uiElements.textSelectedMeta.innerHTML = "Boards: " + frames.length;
    uiElements.textSelectedSnap.innerHTML = "";
    return;
  }

  if (interactionState.currentMode === "pole_adjust") {
    uiElements.textSelectedMode.textContent = " POLE ADJUSTMENT MODE";
    if (selectedPoles.length > 0) {
      let ids = selectedPoles.map((p) => p.id).join(", ");
      uiElements.textSelectedStatus.innerHTML = selectedPoles[0].isEnabled
        ? " ('d') to toggle <span class=\"text-link\"> ON  </span>"
        : "<span class=\"\"> ('d') to toggle OFF  </span>";
      uiElements.textSelectedMeta.innerHTML =
        "Adjust radius with your scroll wheel <br/> Radius: " +
        textRadius.toFixed(3) +
        "<br/>  Selected Pole(s): " +
        ids;
    } else {
      uiElements.textSelectedMeta.innerHTML = " ";
      uiElements.textSelectedStatus.innerHTML = " <br/> ";
    }
    uiElements.textSelectedInfo.innerHTML =
      "Click pole to select. <br> Shift+Click to multi select <br/> del/backspace to delete <br/> Ctrl+Click to create Pole  ";
    uiElements.textSelectedSnap.innerHTML =
      "('s') Snap to Grid: " +
      (interactionState.snapModeEnabled
        ? '<span class="text-link"> ON  </span>'
        : '<span class=""> OFF  </span>');
  } else {
    uiElements.textSelectedMode.innerHTML = "DRAWING MODE";
    uiElements.textSelectedInfo.innerHTML =
      "Draw rope around the dots. Click a shape to select it, then recolour, subtract or boost it. <br/>";
    uiElements.textSelectedSnap.innerHTML = selectedRope
      ? "Shape selected — ('n') negative · ('b') boost · arrows to shift"
      : "Grab a shape and drag it to the bottom-right to delete it.";
    uiElements.textSelectedStatus.innerHTML = " <br/> ";
    uiElements.textSelectedPole.innerHTML = "    ";
    uiElements.textSelectedMeta.innerHTML =
      "Board " + (currentFrameIndex + 1) + " of " + frames.length;
  }
  if (
    renderState.ropeRenderModes[renderState.currentRopeRenderModeIndex] ===
    "wireframe"
  ) {
    uiElements.textSelectedWireframe.innerHTML =
      "('w') to toggle wireframe: " + '<span class="text-link"> ON </span>';
  } else {
    uiElements.textSelectedWireframe.innerHTML =
      "('w') to toggle wireframe: " + "<span > OFF </span>";
  }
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
  uiElements.offsetSlider.addEventListener("input", () => {
    document.querySelector(".offset-output").textContent =
      uiElements.offsetSlider.value;
    resetGrid();
  });
  uiElements.chaosSlider.addEventListener("input", () => {
    document.querySelector(".chaos-output").textContent =
      uiElements.chaosSlider.value;
    resetGrid();
  });
  uiElements.strokeSlider.addEventListener("input", () => {
    document.querySelector(".stroke-output").textContent =
      uiElements.strokeSlider.value;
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
      }
    });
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
    });
  }

  updateSliderOutputs();

  document.getElementById("ui-reset").addEventListener("click", clearRopes);
  document.getElementById("ui-record").addEventListener("click", resetGrid);
  document.getElementById("ui-download").addEventListener("click", exportAsSVG);
  document.getElementById("ui-undo").addEventListener("click", undoLastAction);
  document.getElementById("ui-redo").addEventListener("click", redoLastAction);

  // Frame controls
  addClickHandler("ui-frame-add", addFrame);
  addClickHandler("ui-frame-dup", duplicateFrame);
  addClickHandler("ui-frame-remove", removeFrame);

  // Shape controls
  addClickHandler("ui-play", toggleAnimation);
  addClickHandler("ui-subtract", toggleSubtractSelected);
  addClickHandler("ui-boost", boostSelected);

  // Animation export
  addClickHandler("ui-export-video", exportVideo);
  addClickHandler("ui-export-gif", exportGif);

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

// --- Shape Operations (colour / subtract / boost / shift) ---

// Toggle the selected shape between solid and "negative" (subtracts itself from
// shapes underneath — e.g. punch a circle out of a square).
function toggleSubtractSelected() {
  if (!selectedRope) return;
  selectedRope.inverted = !selectedRope.inverted;
  saveState();
}

// "Boost / push out": shove the selected shape's points outward from its centre,
// which pops a rope back off a peg it wrapped incorrectly.
function boostSelected() {
  if (!selectedRope) return;
  const c = createVector(selectedRope.centroid().x, selectedRope.centroid().y);
  for (const j of selectedRope.joints) {
    let dir = p5.Vector.sub(j.pos, c);
    if (dir.mag() < 0.001) dir = createVector(random(-1, 1), random(-1, 1));
    dir.setMag(10);
    j.vel.add(dir);
  }
}

// Shift (nudge) the whole selected shape by a pixel delta.
function shiftSelected(dx, dy) {
  if (!selectedRope) return;
  for (const j of selectedRope.joints) {
    j.pos.x += dx;
    j.pos.y += dy;
  }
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
  };
  undoStack.push(stateToSave);
  if (undoStack.length > MAX_UNDO_STATES) {
    undoStack.shift();
  }
  redoStack.length = 0;
  console.log("Saved state to undo stack.");
  triggerPulse();
}

function saveStateIfCalm() {
  const VELOCITY_THRESHOLD = 0.05;
  const CHECK_INTERVAL = 100;
  const areRopesCalm = () => {
    for (const rope of ropes) {
      for (const joint of rope.joints) {
        if (joint.vel && joint.vel.mag() > VELOCITY_THRESHOLD) {
          return false;
        }
      }
    }
    return true;
  };
  if (areRopesCalm()) {
    saveState();
  } else {
    console.log("Ropes are in motion. Waiting to save...");
    setTimeout(saveStateIfCalm, CHECK_INTERVAL);
  }
}

function undoLastAction() {
  if (undoStack.length > 1) {
    const currentState = undoStack.pop();
    redoStack.push(currentState);
    const stateToRestore = undoStack[undoStack.length - 1];
    ropes = stateToRestore.ropes.map((rope) => deepCopyRope(rope));
    poles = stateToRestore.poles.map((pole) => deepCopyPole(pole));
    commitFrame();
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
    ropes = stateToRedo.ropes.map((rope) => deepCopyRope(rope));
    poles = stateToRedo.poles.map((pole) => deepCopyPole(pole));
    commitFrame();
    console.log("Redo complete.");
    triggerAnimation("ui-redo");
  } else {
    console.log("No more actions to redo.");
  }
}

function clearRopes() {
  ropes = [];
  selectedRope = null;
  commitFrame();
  saveState();
}

// --- Pole and Grid Management ---

function resetGrid() {
  calculateGridParameters();
  initializePoles();
}

function addPole(x, y) {
  const newPole = new Pole(x, y, gridParams.poleRadius);
  newPole.isEnabled = true;
  newPole.id = poles.length;
  newPole.lastSelected = false;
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
  poles = [];
  console.log("Poles initialized");
  const gp = calculateGridParameters();
  for (let r = 0; r < gp.gridRows; r++) {
    for (let c = 0; c < gp.gridCols; c++) {
      let x = gp.paddingHorizontal + c * gp.cellSize;
      let y = gp.paddingVertical + r * gp.cellSize;
      addPole(x, y);
    }
  }
  commitFrame();
}

// --- Event Handlers ---

function mousePressed() {
  if (animation.playing) return;
  if (mouseButton !== LEFT) return;
  if (mouseX < 0 || mouseX > width || mouseY < 0 || mouseY > height) {
    return;
  }

  // --- Rope Mode Mouse Press ---
  if (interactionState.currentMode === "rope") {
    let minDistSq = Infinity;
    let closestJoint = null;
    let grabRadius = poleSettings.defaultRadius * 0.5;
    let grabRadiusSq = grabRadius * grabRadius;

    selectedRope = null;
    for (let rope of ropes) {
      rope.selected = false;
    }

    for (let rope of ropes) {
      for (let joint of rope.joints) {
        if (!joint.pos) continue;
        let dSq = distSq(mouseX, mouseY, joint.pos.x, joint.pos.y);
        if (dSq < grabRadiusSq && dSq < minDistSq) {
          minDistSq = dSq;
          closestJoint = joint;
          selectedRope = rope;
        }
      }
    }

    interactionState.draggedJoint = closestJoint;
    interactionState.pinned = null;

    if (interactionState.draggedJoint) {
      // Pin a short span of the band centred on the grabbed joint so you drag an
      // edge (not a single spike) — this drapes over a new peg and wraps it.
      if (selectedRope) {
        const js = selectedRope.joints;
        const m = js.length;
        const idx = js.indexOf(closestJoint);
        const base = closestJoint.pos;
        const span = m > 8 ? 2 : 0;
        interactionState.pinned = new Map();
        for (let k = -span; k <= span; k++) {
          const j = js[((idx + k) % m + m) % m];
          interactionState.pinned.set(j, {
            ox: j.pos.x - base.x,
            oy: j.pos.y - base.y,
          });
        }
      }
      if (selectedRope) {
        selectedRope.selected = true;
        // Reflect the selected shape's colour in the picker.
        if (uiElements.colorPicker) {
          uiElements.colorPicker.value = hsbToHex(
            selectedRope.color || currentColors.textMain
          );
        }
      }
    } else {
      interactionState.isDrawingRope = true;
      currentRopePoints = [createVector(mouseX, mouseY)];
    }
  }
  // --- Pole Adjust Mode Mouse Press ---
  else if (interactionState.currentMode === "pole_adjust") {
    let clickedOnPole = null;

    for (let i = poles.length - 1; i >= 0; i--) {
      let pole = poles[i];
      pole.lastSelected = false;
      if (!pole.pos) continue;
      if (dist(mouseX, mouseY, pole.pos.x, pole.pos.y) < pole.radius + 5) {
        clickedOnPole = pole;
        pole.lastSelected = true;
        textRadius = pole.radius;
        break;
      }
    }

    if (clickedOnPole) {
      if (keyIsDown(SHIFT)) {
        const index = selectedPoles.indexOf(clickedOnPole);
        if (index > -1) {
          selectedPoles.splice(index, 1);
        } else {
          selectedPoles.push(clickedOnPole);
        }
        interactionState.poleInteractionTarget = null;
        interactionState.poleDragOffset = null;
      } else {
        if (!selectedPoles.includes(clickedOnPole)) {
          selectedPoles = [clickedOnPole];
        }
        interactionState.poleInteractionTarget = clickedOnPole;
        interactionState.poleDragOffset = p5.Vector.sub(
          clickedOnPole.pos,
          createVector(mouseX, mouseY)
        );
      }
    } else {
      if (!keyIsDown(SHIFT)) {
        selectedPoles = [];
      }
      interactionState.poleInteractionTarget = null;
      interactionState.poleDragOffset = null;

      if (!interactionState.isDragging) {
        interactionState.selectionStartX = mouseX;
        interactionState.selectionStartY = mouseY;
        interactionState.isDraggingSelection = true;
      }

      if (keyIsDown(CONTROL)) {
        if (interactionState.snapModeEnabled) {
          let offsetX = gridParams.paddingHorizontal % gridSettings.cellSize;
          let offsetY = gridParams.paddingVertical % gridSettings.cellSize;
          let targetMousePosX =
            round((mouseX - offsetX) / gridSettings.cellSize) *
              gridSettings.cellSize +
            offsetX;
          let targetMousePosY =
            round((mouseY - offsetY) / gridSettings.cellSize) *
              gridSettings.cellSize +
            offsetY;
          addPole(targetMousePosX, targetMousePosY);
        } else {
          addPole(mouseX, mouseY);
        }
      }
    }
  }
}

function mouseDragged() {
  if (animation.playing) return;
  if (mouseButton !== LEFT) return;
  interactionState.isDraggingOverTrashcan = false;
  interactionState.isDragging = true;

  // --- Rope Mode Mouse Drag ---
  if (interactionState.currentMode === "rope") {
    if (interactionState.draggedJoint) {
      if (
        dist(mouseX, mouseY, sketchDimensions.width, sketchDimensions.height) <
        trashcan.r / 2
      ) {
        interactionState.isDraggingOverTrashcan = true;
      }
    } else if (interactionState.isDrawingRope && currentRopePoints.length > 0) {
      let currentPoint = createVector(mouseX, mouseY);
      let lastPoint = currentRopePoints[currentRopePoints.length - 1];
      if (
        distSq(currentPoint.x, currentPoint.y, lastPoint.x, lastPoint.y) >
        ropeSettings.minDrawDistSq
      ) {
        currentRopePoints.push(currentPoint);
      }
    }
  }
  // --- Pole Adjust Mode Mouse Drag ---
  else if (
    interactionState.currentMode === "pole_adjust" &&
    interactionState.poleInteractionTarget &&
    interactionState.poleDragOffset
  ) {
    cursor(MOVE);
    interactionState.crosshairToggle = true;

    const leaderOriginalX = interactionState.poleInteractionTarget.pos.x;
    const leaderOriginalY = interactionState.poleInteractionTarget.pos.y;
    let newLeaderRawX = mouseX + interactionState.poleDragOffset.x;
    let newLeaderRawY = mouseY + interactionState.poleDragOffset.y;
    let finalNewLeaderX, finalNewLeaderY;

    if (interactionState.snapModeEnabled) {
      let offsetX = gridParams.paddingHorizontal % gridSettings.cellSize;
      let offsetY = gridParams.paddingVertical % gridSettings.cellSize;
      finalNewLeaderX =
        round((newLeaderRawX - offsetX) / gridSettings.cellSize) *
          gridSettings.cellSize +
        offsetX;
      finalNewLeaderY =
        round((newLeaderRawY - offsetY) / gridSettings.cellSize) *
          gridSettings.cellSize +
        offsetY;
    } else {
      finalNewLeaderX = newLeaderRawX;
      finalNewLeaderY = newLeaderRawY;
    }

    const deltaX = finalNewLeaderX - leaderOriginalX;
    const deltaY = finalNewLeaderY - leaderOriginalY;

    if (selectedPoles && selectedPoles.length > 0) {
      for (let i = 0; i < selectedPoles.length; i++) {
        const pole = selectedPoles[i];
        pole.pos.x += deltaX;
        pole.pos.y += deltaY;
      }
    }
  }

  // --- Bounding Box Selection ---
  if (
    interactionState.currentMode === "pole_adjust" &&
    interactionState.isDraggingSelection
  ) {
    interactionState.selectionEndX = mouseX;
    interactionState.selectionEndY = mouseY;
    let rX = min(
      interactionState.selectionStartX,
      interactionState.selectionEndX
    );
    let rY = min(
      interactionState.selectionStartY,
      interactionState.selectionEndY
    );
    let rW = abs(
      interactionState.selectionStartX - interactionState.selectionEndX
    );
    let rH = abs(
      interactionState.selectionStartY - interactionState.selectionEndY
    );

    if (!keyIsDown(SHIFT)) {
      selectedPoles = [];
    }
    hoverPoles = [];

    for (let pole of poles) {
      if (
        pole.pos.x >= rX &&
        pole.pos.x <= rX + rW &&
        pole.pos.y >= rY &&
        pole.pos.y <= rY + rH
      ) {
        if (!hoverPoles.includes(pole)) {
          hoverPoles.push(pole);
        }
      }
    }
  }
}

function mouseReleased() {
  if (animation.playing) return;
  if (mouseButton !== LEFT) return;
  cursor(ARROW);
  if (interactionState.crosshairToggle) {
    interactionState.crosshairToggle = false;
  }
  if (interactionState.isDragging) {
    interactionState.isDragging = false;
  }
  hoverPoles = [];

  // --- Bounding Box Selection Logic ---
  if (interactionState.isDraggingSelection) {
    interactionState.selectionEndX = mouseX;
    interactionState.isDraggingSelection = false;
    let rX = min(
      interactionState.selectionStartX,
      interactionState.selectionEndX
    );
    let rY = min(
      interactionState.selectionStartY,
      interactionState.selectionEndY
    );
    let rW = abs(
      interactionState.selectionStartX - interactionState.selectionEndX
    );
    let rH = abs(
      interactionState.selectionStartY - interactionState.selectionEndY
    );

    if (!keyIsDown(SHIFT)) {
      selectedPoles = [];
    }

    for (let pole of poles) {
      if (
        pole.pos.x >= rX &&
        pole.pos.x <= rX + rW &&
        pole.pos.y >= rY &&
        pole.pos.y <= rY + rH
      ) {
        if (!selectedPoles.includes(pole)) {
          selectedPoles.push(pole);
        }
      }
    }
  }

  // --- Rope Deleting and Drawing ---
  if (interactionState.currentMode === "rope") {
    if (
      interactionState.draggedJoint &&
      interactionState.isDraggingOverTrashcan
    ) {
      for (let i = ropes.length - 1; i >= 0; i--) {
        if (ropes[i].joints.includes(interactionState.draggedJoint)) {
          ropes.splice(i, 1);
          for (let j = i; j < ropes.length; j++) ropes[j].id = j;
          break;
        }
      }
      saveStateIfCalm();
    } else if (interactionState.isDrawingRope) {
      // Only keep the loop if it actually wraps at least one peg. A loop drawn
      // in empty space would just collapse into a meaningless wiggle, so we
      // drop it entirely.
      if (
        currentRopePoints.length >= 2 &&
        loopWrapsAnyPole(currentRopePoints, poles)
      ) {
        let newRope = new Rope(
          ropes.length,
          currentRopePoints,
          parseFloat(uiElements.thresholdSlider.value),
          0.97
        );
        // New shapes adopt the currently active colour.
        newRope.color = activeColor ? [...activeColor] : null;
        // In "draw negative" mode the new shape is a hole from the start, so you
        // can simply draw the region you want to subtract.
        newRope.inverted = interactionState.drawNegative;
        if (newRope.joints && newRope.joints.length > 0) {
          ropes.push(newRope);
          saveStateIfCalm();
        }
      }
    }
    interactionState.isDrawingRope = false;
    currentRopePoints = [];
    interactionState.draggedJoint = null;
    interactionState.pinned = null;
    interactionState.isDraggingOverTrashcan = false;
  } else if (interactionState.currentMode === "pole_adjust") {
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

  if (key === "w" || key === "W") {
    renderState.currentRopeRenderModeIndex =
      (renderState.currentRopeRenderModeIndex + 1) %
      renderState.ropeRenderModes.length;
  } else if (key === "e" || key === "E") {
    toggleInteractionMode();
  } else if (interactionState.currentMode === "pole_adjust") {
    if ((key === "d" || key === "D") && selectedPoles.length > 0) {
      for (let pole of selectedPoles) {
        pole.isEnabled = !pole.isEnabled;
      }
    }
    if (keyCode == 8 || keyCode == 46) {
      if (selectedPoles.length > 0) {
        deletePoles(selectedPoles);
        selectedPoles = [];
      }
    }
    if (key === "s" || key === "S")
      interactionState.snapModeEnabled = !interactionState.snapModeEnabled;
    if (key === "a" || key === "A") {
      if (selectedPoles.length === poles.length) {
        selectedPoles = [];
      } else {
        selectedPoles = [...poles];
      }
    }
  }

  // --- Shape operations in rope mode ---
  if (interactionState.currentMode === "rope" && selectedRope) {
    if (key === "n" || key === "N") {
      toggleSubtractSelected();
    }
    if (key === "b" || key === "B") {
      boostSelected();
    }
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

  if (key === "o" || key === "O") {
    exportAsSVG();
  }
  if (key === "i" || key === "I") {
    saveState();
  }
  if (key === "z" || key === "Z") {
    undoLastAction();
  }
  if (key === "y" || key === "Y") {
    redoLastAction();
  }
  // Frame navigation with [ and ]
  if (key === "]") {
    loadFrame((currentFrameIndex + 1) % frames.length);
  }
  if (key === "[") {
    loadFrame((currentFrameIndex - 1 + frames.length) % frames.length);
  }
}

function mouseWheel(event) {
  if (animation.playing) return;
  if (
    interactionState.currentMode === "rope" &&
    mouseX > trashcan.x &&
    mouseX < trashcan.x + trashcan.w &&
    mouseY > trashcan.y &&
    mouseY < trashcan.y + trashcan.h
  ) {
    return false;
  }

  if (
    interactionState.currentMode === "pole_adjust" &&
    selectedPoles.length > 0
  ) {
    let scrollAmount = event.delta * -0.025;
    for (let pole of selectedPoles) {
      let newRadius = pole.radius + scrollAmount;
      pole.radius = max(newRadius, poleSettings.minRadius);
      if (pole.lastSelected) {
        textRadius = pole.radius;
      }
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
  interactionState.draggedJoint = null;
  interactionState.pinned = null;
  interactionState.isDrawingRope = false;
  currentRopePoints = [];
  interactionState.poleInteractionTarget = null;
  interactionState.poleDragOffset = null;
  interactionState.isDraggingOverTrashcan = false;
  saveState();
}

function exportAsSVG() {
  let svgGfx = createGraphics(
    sketchDimensions.width,
    sketchDimensions.height,
    SVG
  );
  svgGfx.colorMode(HSB, 360, 100, 100, 1.0);
  for (let rope of ropes) {
    rope.draw(svgGfx);
  }
  let currentTime = Date.now();
  let filename = "ahof_" + currentTime + ".svg";
  save(svgGfx, filename);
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
  };

  try {
    Promise.resolve(saveGif("ahof_" + Date.now(), durSec)).then(restore, restore);
  } catch (e) {
    restore();
    alert("GIF export failed in this browser. Try the video export instead.");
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
  return copiedPole;
}

function deepCopyRope(originalRope) {
  if (!originalRope) return null;
  const copiedRope = new Rope(
    originalRope.id,
    originalRope.joints.map((joint) => joint.pos.copy()),
    originalRope.springiness,
    originalRope.jointDamping
  );
  copiedRope.strokeW = originalRope.strokeW;
  copiedRope.selected = originalRope.selected;
  copiedRope.inverted = originalRope.inverted;
  copiedRope.color = originalRope.color ? [...originalRope.color] : null;
  const jointMap = new Map();
  copiedRope.joints = originalRope.joints.map((originalJoint) => {
    const copiedJoint = new SpringJoint(
      originalJoint.pos.copy(),
      originalJoint.vel.copy(),
      originalJoint.mass
    );
    copiedJoint.baseDamping = originalJoint.baseDamping;
    jointMap.set(originalJoint, copiedJoint);
    return copiedJoint;
  });
  for (let i = 0; i < originalRope.joints.length; i++) {
    const originalJoint = originalRope.joints[i];
    const copiedJoint = copiedRope.joints[i];
    copiedJoint.connections = [];
    for (const conn of originalJoint.connections) {
      const connectedOriginalJoint = conn[0];
      const connectedCopiedJoint = jointMap.get(connectedOriginalJoint);
      if (connectedCopiedJoint) {
        copiedJoint.addConnection(
          connectedCopiedJoint,
          conn[1],
          conn[2],
          conn[3]
        );
      }
    }
  }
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
    if (rope1.joints.length !== rope2.joints.length) return false;
    if (!!rope1.inverted !== !!rope2.inverted) return false;
    for (let j = 0; j < rope1.joints.length; j++) {
      const joint1 = rope1.joints[j];
      const joint2 = rope2.joints[j];
      const dx = joint1.pos.x - joint2.pos.x;
      const dy = joint1.pos.y - joint2.pos.y;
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
