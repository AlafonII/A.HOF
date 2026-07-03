/* =============================================================================
 * Rope & Pole — elastic shrink-wrap model (position-based).
 *
 * A Rope is a dense closed chain of points seeded from the drawn stroke. Each
 * frame it RELAXES: every point eases toward the midpoint of its neighbours
 * (the elastic contraction), free spans between peg contacts straighten toward
 * their chords (a taut string is straight between pegs), and any point inside
 * a peg disc is projected back to the rim (pegs push the string). This is the
 * same behaviour as the original spring simulation — the stroke visibly
 * tightens onto whatever pegs it was drawn around, pegs shove the line as
 * they move, and dragged lines drape over pegs — but implemented WITHOUT
 * velocities or forces, so there is nothing to oscillate: every step only
 * moves points toward equilibrium, and once movement dies out the rope goes
 * to sleep and costs nothing until something wakes it.
 * ========================================================================== */

// Target gap between chain points. Dense enough that every peg reads as a
// smooth arc; periodic resampling keeps this spacing as the loop stretches or
// contracts (the old fixed-joint-count "chord" artifact can't happen).
const ROPE_SPACING = 4.5;

// Resamples a closed loop of {x,y} points to ~ROPE_SPACING px per segment.
function densifyLoopPts(pts, spacing) {
  spacing = spacing || ROPE_SPACING;
  const m = pts.length;
  if (m < 3) return pts.map((p) => ({ x: p.x, y: p.y }));
  let perim = 0;
  const segLen = new Array(m);
  for (let i = 0; i < m; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % m];
    segLen[i] = Math.hypot(b.x - a.x, b.y - a.y);
    perim += segLen[i];
  }
  if (perim === 0) return [{ x: pts[0].x, y: pts[0].y }];
  const n = Math.max(32, Math.min(1400, Math.round(perim / spacing)));
  const out = [];
  const step = perim / n;
  let idx = 0;
  let acc = 0;
  for (let k = 0; k < n; k++) {
    const target = k * step;
    while (idx < m - 1 && acc + segLen[idx] < target) {
      acc += segLen[idx];
      idx++;
    }
    const a = pts[idx % m];
    const b = pts[(idx + 1) % m];
    const f = segLen[idx % m] > 0 ? (target - acc) / segLen[idx % m] : 0;
    out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  }
  return out;
}

// CSS colour string from an HSB array + alpha (for direct canvas drawing).
function cssColor(hsb, alpha) {
  const rgb = hsbToRgb(hsb[0], hsb[1], hsb[2]);
  const a = alpha == null ? 1 : Math.max(0, Math.min(1, alpha));
  return "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + a + ")";
}

class Rope {
  constructor(id, pathPoints) {
    this.id = id;
    // Stable identity that survives reindexing on delete, undo/redo and
    // save/load. Circle→stroke assignments reference this, not the array index.
    this.uid = typeof nextRopeUid === "function" ? nextRopeUid() : id;
    this.strokeW = 6;
    this.selected = false;
    this.inverted = false;
    // Per-shape colour (HSB array). null => fall back to the global text colour.
    this.color = null;
    // Per-shape opacity (0..1), multiplied by the owning layer's opacity.
    this.opacity = 0.9;
    // Which layer this shape belongs to (see `layers` in main.js).
    this.layerId = typeof activeLayerId === "number" ? activeLayerId : 1;
    // Frozen shapes skip relaxation entirely (static depth-grid copies).
    this.frozen = false;

    // --- Elastic chain ---
    this.drawnPath = (pathPoints || []).map((p) => ({ x: p.x, y: p.y }));
    this.outline = densifyLoopPts(this.drawnPath);
    // Sleeps when relaxed; anything that can change the wrap wakes it.
    this.settled = false;
    // Cursor pin while the line is being dragged: [{idx, ox, oy}], anchored
    // at (pinX, pinY).
    this.pin = null;
    this.pinX = 0;
    this.pinY = 0;
    this._tick = 0;
  }

  wake() {
    this.settled = false;
    this._age = 0;
    this._calm = 0;
  }

  getOutline() {
    return this.outline;
  }

  centroid() {
    return pointsCentroid(this.outline);
  }

  // Index of the chain point nearest to (x,y).
  nearestIndex(x, y) {
    let best = 0;
    let bestSq = Infinity;
    for (let i = 0; i < this.outline.length; i++) {
      const p = this.outline[i];
      const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
      if (d < bestSq) {
        bestSq = d;
        best = i;
      }
    }
    return best;
  }

  // Pins a short span of the chain to the cursor so a region of the line
  // follows it rigidly and can be draped over other pegs (old drag feel).
  beginPin(x, y) {
    const idx = this.nearestIndex(x, y);
    const m = this.outline.length;
    const span = m > 8 ? 2 : 0;
    this.pin = [];
    for (let k = -span; k <= span; k++) {
      const i = (((idx + k) % m) + m) % m;
      this.pin.push({
        idx: i,
        ox: this.outline[i].x - x,
        oy: this.outline[i].y - y,
      });
    }
    this.pinX = x;
    this.pinY = y;
    this.wake();
  }

  movePin(x, y) {
    this.pinX = x;
    this.pinY = y;
    this.wake();
  }

  endPin() {
    this.pin = null;
    this.wake();
  }

  /**
   * One frame of relaxation against the padded discs. Runs several passes of
   * [shorten segments (elastic tension) → smooth → straighten free spans →
   * project out of discs]; purely positional, so there are no velocities and
   * nothing can oscillate. Sets `settled` once movement dies out; a settled
   * rope returns immediately until something wakes it.
   */
  relax(discs, dragged) {
    if (this.settled && !dragged && !this.pin) return;
    const pts = this.outline;
    const m = pts.length;
    if (m < 5) {
      this.settled = true;
      return;
    }
    const pinnedIdx = new Set();
    if (this.pin) for (const p of this.pin) pinnedIdx.add(p.idx);

    // Spatial index over the discs so dense boards (up to 30×30 pegs) stay
    // cheap: each point only tests the few discs near its cell.
    const CELL = 64;
    let near = () => discs;
    if (discs.length > 10) {
      const map = new Map();
      for (const d of discs) {
        const pad2 = d.r + 8;
        const x0 = Math.floor((d.x - pad2) / CELL);
        const x1 = Math.floor((d.x + pad2) / CELL);
        const y0 = Math.floor((d.y - pad2) / CELL);
        const y1 = Math.floor((d.y + pad2) / CELL);
        for (let gx = x0; gx <= x1; gx++) {
          for (let gy = y0; gy <= y1; gy++) {
            const key = gx + ":" + gy;
            let arr = map.get(key);
            if (!arr) map.set(key, (arr = []));
            arr.push(d);
          }
        }
      }
      const EMPTY = [];
      near = (x, y) =>
        map.get(Math.floor(x / CELL) + ":" + Math.floor(y / CELL)) || EMPTY;
    }

    // Push a point out of every disc it sits inside. Iterated: overlapping
    // pegs form a lens where escaping one disc can land inside the other —
    // repeating until clear projects onto the UNION boundary instead of
    // ping-ponging (which would read as jitter and block settling).
    const project = (p) => {
      for (let iter = 0; iter < 4; iter++) {
        let hit = false;
        for (const d of near(p.x, p.y)) {
          const dx = p.x - d.x;
          const dy = p.y - d.y;
          const distSqv = dx * dx + dy * dy;
          if (distSqv < d.r * d.r) {
            const dist = Math.sqrt(distSqv);
            if (dist < 1e-6) {
              p.x = d.x + d.r;
            } else {
              const s = d.r / dist;
              p.x = d.x + dx * s;
              p.y = d.y + dy * s;
            }
            hit = true;
          }
        }
        if (!hit) break;
      }
    };
    const touching = (p) => {
      for (const d of near(p.x, p.y)) {
        const dx = p.x - d.x;
        const dy = p.y - d.y;
        const rr = d.r + 1.5;
        if (dx * dx + dy * dy <= rr * rr) return true;
      }
      return false;
    };
    const insideAny = (x, y) => {
      for (const d of near(x, y)) {
        const dx = x - d.x;
        const dy = y - d.y;
        if (dx * dx + dy * dy < d.r * d.r) return true;
      }
      return false;
    };

    // More passes for bigger loops (tension propagates ~one point per pass),
    // fewer while dragging (responsiveness).
    const passes = dragged
      ? 10
      : Math.max(10, Math.min(28, Math.round(m / 12)));
    // The elastic: every segment wants to be SHORTER than the chain spacing,
    // so the loop is always under tension and contracts until the pegs stop
    // it — the exact role the old springs' short rest length played.
    const REST = ROPE_SPACING * 0.5;
    const STIFF = 0.5; // constraint strength per pass (≤ 0.5 is smooth)
    const SMOOTH = 0.2; // light kink smoothing
    const STRAIGHTEN = 0.3; // free-span pull toward its chord
    const MAX_STEP = 9; // px per pass — a span can never leap a peg

    const applyPins = () => {
      if (!this.pin) return;
      for (const p of this.pin) {
        pts[p.idx].x = this.pinX + p.ox;
        pts[p.idx].y = this.pinY + p.oy;
      }
    };

    // Frame-start snapshot: the settle decision compares real end-of-frame
    // displacement, which is honest and cannot be fooled by internal churn.
    const startX = new Float64Array(m);
    const startY = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      startX[i] = pts[i].x;
      startY[i] = pts[i].y;
    }

    for (let pass = 0; pass < passes; pass++) {
      applyPins();

      // 1) Tension: shorten every over-long segment (Gauss-Seidel, alternate
      // sweep direction so the contraction propagates both ways).
      const fwd = pass % 2 === 0;
      for (let k = 0; k < m; k++) {
        const i = fwd ? k : m - 1 - k;
        const a = pts[i];
        const b = pts[(i + 1) % m];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len <= REST || len < 1e-6) continue;
        const corr = ((len - REST) / len) * STIFF * 0.5;
        const aPin = pinnedIdx.has(i);
        const bPin = pinnedIdx.has((i + 1) % m);
        if (!aPin) {
          a.x += dx * corr * (bPin ? 2 : 1);
          a.y += dy * corr * (bPin ? 2 : 1);
        }
        if (!bPin) {
          b.x -= dx * corr * (aPin ? 2 : 1);
          b.y -= dy * corr * (aPin ? 2 : 1);
        }
      }

      // 2) Light smoothing so the chain can't kink.
      for (let i = 0; i < m; i++) {
        if (pinnedIdx.has(i)) continue;
        const a = pts[(i - 1 + m) % m];
        const b = pts[(i + 1) % m];
        const p = pts[i];
        p.x += ((a.x + b.x) / 2 - p.x) * SMOOTH;
        p.y += ((a.y + b.y) / 2 - p.y) * SMOOTH;
      }

      // 3) Pegs push the string out (this is what shapes the wrap).
      for (let i = 0; i < m; i++) {
        if (!pinnedIdx.has(i)) project(pts[i]);
      }

      // 4) Every other pass: straighten each free span toward the straight
      // chord between the peg contacts (or pins) that anchor it — a real taut
      // string is straight between pegs. Runs are found cyclically starting
      // from an anchor; steps are capped and immediately projected so a
      // moving span can never leap across a peg. COARSE only: a run is pulled
      // only while it sags well clear of its chord — near convergence the
      // anchor set can flap between frames, and re-pulling nearly-straight
      // spans would yank them between configurations forever.
      if (pass % 2 === 1) {
        const anchor = new Array(m);
        let s0 = -1;
        for (let i = 0; i < m; i++) {
          anchor[i] = pinnedIdx.has(i) || touching(pts[i]);
          if (anchor[i] && s0 < 0) s0 = i;
        }
        if (s0 >= 0) {
          let k = 0;
          while (k < m) {
            // advance to the next free run after an anchor
            while (k < m && anchor[(s0 + k) % m]) k++;
            if (k >= m) break;
            const runStart = k;
            while (k < m && !anchor[(s0 + k) % m]) k++;
            const runEnd = k - 1; // inclusive, in rotated coords
            const A = pts[(s0 + runStart - 1 + m) % m];
            const B = pts[(s0 + runEnd + 1) % m];
            const len = runEnd - runStart + 2;
            // Gate: only pull runs that genuinely sag off their chord.
            let sag = 0;
            for (let j = runStart; j <= runEnd; j++) {
              const idx = (s0 + j) % m;
              const f = (j - runStart + 1) / len;
              const dx = pts[idx].x - (A.x + (B.x - A.x) * f);
              const dy = pts[idx].y - (A.y + (B.y - A.y) * f);
              const d2 = dx * dx + dy * dy;
              if (d2 > sag) sag = d2;
            }
            if (sag < 64) continue; // < 8px: leave to the gentle steps
            for (let j = runStart; j <= runEnd; j++) {
              const idx = (s0 + j) % m;
              const f = (j - runStart + 1) / len;
              const tx = A.x + (B.x - A.x) * f;
              const ty = A.y + (B.y - A.y) * f;
              // A chord target inside a peg means this span is BLOCKED — the
              // gentle tension/projection steps drape it around the peg.
              // Pulling toward the blocked chord would just cycle against the
              // projection forever (visible as endless micro-motion).
              if (insideAny(tx, ty)) continue;
              let dx = (tx - pts[idx].x) * STRAIGHTEN;
              let dy = (ty - pts[idx].y) * STRAIGHTEN;
              const dd = Math.hypot(dx, dy);
              if (dd > MAX_STEP) {
                dx *= MAX_STEP / dd;
                dy *= MAX_STEP / dd;
              }
              pts[idx].x += dx;
              pts[idx].y += dy;
              project(pts[idx]);
            }
          }
        }
      }

    }
    applyPins();

    // How far did the frame actually move anything?
    let maxDispSq = 0;
    for (let i = 0; i < m; i++) {
      const dx = pts[i].x - startX[i];
      const dy = pts[i].y - startY[i];
      const d = dx * dx + dy * dy;
      if (d > maxDispSq) maxDispSq = d;
    }

    // Keep the chain evenly spaced as it stretches/contracts, so every wrap
    // stays a smooth arc (this is what prevents the old "chord" artifacts).
    // Never while pinned (indices must stay stable).
    this._tick++;
    if (!this.pin && this._tick % 6 === 0) {
      this.outline = densifyLoopPts(this.outline);
      for (const p of this.outline) project(p);
    }

    const disp = Math.sqrt(maxDispSq);

    // Settle once whole-frame movement has been sub-pixel for a few frames —
    // invisible residual creep must not keep the simulation running. The age
    // failsafe guarantees a rope can NEVER relax forever.
    this._age = (this._age || 0) + 1;
    if (!dragged && !this.pin && disp < 0.15) {
      this._calm = (this._calm || 0) + 1;
      if (this._calm >= 3) this.settled = true;
    } else {
      this._calm = 0;
    }
    if (!dragged && !this.pin && this._age > 300) this.settled = true;
  }

  // --- Drawing -------------------------------------------------------------

  // Appends the closed chain to a Canvas2D context.
  tracePathInto(ctx) {
    const pts = this.outline;
    if (!pts || pts.length < 2) return;
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
  }

  draw(g, layerAlpha) {
    g = g || window;
    const ctx = g.drawingContext;
    if (!ctx) return;
    if (!this.outline || this.outline.length < 2) return;

    const op = this.opacity != null ? this.opacity : 0.9;
    const alpha = op * (layerAlpha == null ? 1 : layerAlpha);
    const mode =
      renderState.ropeRenderModes[renderState.currentRopeRenderModeIndex];
    const shapeColor = this.color || currentColors.guide;

    ctx.save();
    ctx.setLineDash([]);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    if (mode === "wireframe") {
      const striped =
        typeof stripeSettings !== "undefined" && stripeSettings.enabled;
      if (striped && this.outline.length >= 8) {
        this.drawStripedOutline(ctx, shapeColor, alpha);
      } else {
        ctx.strokeStyle = cssColor(shapeColor, alpha);
        ctx.lineWidth = this.strokeW;
        ctx.beginPath();
        this.tracePathInto(ctx);
        ctx.stroke();
      }
    } else {
      // 'fill' mode — solid translucent shape, no outline.
      const canErase =
        typeof CanvasRenderingContext2D !== "undefined" &&
        ctx instanceof CanvasRenderingContext2D;
      if (this.inverted && canErase) {
        ctx.globalCompositeOperation = "destination-out";
        ctx.fillStyle = "rgba(0,0,0," + alpha + ")";
      } else if (this.inverted) {
        ctx.fillStyle = cssColor(currentColors.bgMain, alpha);
      } else {
        ctx.fillStyle = cssColor(shapeColor, alpha);
      }
      ctx.beginPath();
      this.tracePathInto(ctx);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
    }

    if (this.selected) {
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = cssColor(currentColors.link, 0.9);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      this.tracePathInto(ctx);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // Striped line: parallel offset "rails" of the chain, spread across the
  // line width (offset along each point's local normal).
  drawStripedOutline(ctx, shapeColor, alpha) {
    const pts = this.outline;
    const m = pts.length;
    const W = Math.max(this.strokeW, 1);
    const sw = Math.max(0.5, stripeSettings.width);
    const gap = Math.max(0, stripeSettings.gap);
    const period = Math.max(0.5, sw + gap);
    const half = Math.max(0, W / 2 - sw / 2);
    const n = Math.floor((2 * half) / period);
    const start = -(n * period) / 2;
    ctx.strokeStyle = cssColor(shapeColor, alpha);
    ctx.lineWidth = sw;
    const normal = (i) => {
      const a = pts[(i - 1 + m) % m];
      const b = pts[(i + 1) % m];
      const tx = b.x - a.x;
      const ty = b.y - a.y;
      const L = Math.hypot(tx, ty) || 1;
      return { x: -ty / L, y: tx / L };
    };
    for (let k = 0; k <= n; k++) {
      const d = start + k * period;
      ctx.beginPath();
      for (let i = 0; i < m; i++) {
        const nv = normal(i);
        const x = pts[i].x + nv.x * d;
        const y = pts[i].y + nv.y * d;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }
}

/**
 * Draws a closed, smooth shape from a list of {x,y} points (morph renderer).
 */
function drawClosedShape(g, pts, fillColor, strokeW, opacity) {
  g = g || window;
  if (!pts || pts.length < 3) return;
  const alpha = opacity == null ? 0.9 : opacity;
  setLineDash([]);
  g.fill(...fillColor, alpha);
  g.stroke(...fillColor, alpha);
  g.strokeWeight(strokeW);
  g.beginShape();
  g.curveVertex(pts[pts.length - 1].x, pts[pts.length - 1].y);
  for (const p of pts) g.curveVertex(p.x, p.y);
  g.curveVertex(pts[0].x, pts[0].y);
  g.curveVertex(pts[1].x, pts[1].y);
  g.endShape(CLOSE);
}

// Monotonic source of stable Pole uids (survive undo/redo and save/load).
let poleUidSeq = 1;
function nextPoleUid() {
  return poleUidSeq++;
}
function reservePoleUids(usedUids) {
  for (const u of usedUids) {
    if (typeof u === "number" && u >= poleUidSeq) poleUidSeq = u + 1;
  }
}

class Pole {
  constructor(x, y, radius) {
    this.pos = createVector(x, y);
    this.radius = radius;
    this.isEnabled = true;
    this.isSelected = false;
    this.lastSelected = false;
    this.id;
    this.puid = nextPoleUid();
    // uid of the stroke this circle is bound to; null => affects all strokes.
    this.assignedRopeUid = null;
    // Which layer this peg belongs to; null => affects all layers.
    this.layerId = typeof activeLayerId === "number" ? activeLayerId : null;
  }

  draw() {
    let foundClosestPole = false;
    setLineDash([]);
    let currentPoleStrokeWeight = 1.5;
    let isSelected = selectedPoles.includes(this);
    let isHovered = hoverPoles.includes(this);
    let isPrimaryInteraction = this === interactionState.poleInteractionTarget;
    let poleFillColor;
    let poleStrokeColor = null;
    let closestPole = false;

    if (interactionState.currentMode === "pole_adjust") {
      if (!interactionState.isDraggingSelection) {
        if (dist(mouseX, mouseY, this.pos.x, this.pos.y) < this.radius + 5) {
          closestPole = true;
          foundClosestPole = true;
        }
        interactionState.selectionStartX = mouseX;
        interactionState.selectionStartY = mouseY;
        interactionState.selectionEndX = mouseX;
        interactionState.selectionEndY = mouseY;
      }

      if (isSelected) {
        poleStrokeColor = color(...currentColors.guide, 0.05);
        poleFillColor = isPrimaryInteraction
          ? color(...currentColors.link, 0.5)
          : color(...currentColors.link, 0.45);
      } else {
        setLineDash([3, 3]);
        poleFillColor = color(...currentColors.guide, 0.05);
        poleStrokeColor = color(...currentColors.guide, 0.15);
        if (isHovered) {
          setLineDash([3, 3]);
          poleFillColor = color(...currentColors.link, 0.15);
          poleStrokeColor = color(...currentColors.link, 0.15);
        }
      }

      if (!this.isEnabled) {
        setLineDash([6, 6]);
        poleStrokeColor = color(...currentColors.guide, 0.25);
        poleFillColor = color(...currentColors.guide, 0.2);
      }
      if (!this.isEnabled && isSelected) {
        setLineDash([6, 6]);
        poleStrokeColor = color(...currentColors.link, 0.25);
        poleFillColor = color(...currentColors.link, 0.2);
      }

      if (closestPole) {
        setLineDash([5, 5]);
        poleStrokeColor = color(...currentColors.link, 0.3);
        poleFillColor = color(...currentColors.link, 0.1);
        if (!interactionState.isDragging) {
          cursor(HAND);
        }
      }
      if (!foundClosestPole || this.length == 0) {
        if (!interactionState.isDragging) {
          cursor(ARROW);
        }
      }

      if (interactionState.crosshairToggle && isPrimaryInteraction) {
        fill(color(...currentColors.guide, 0.15));
        drawCross(this.pos.x, this.pos.y, 0.5, 3000, 0);
      }
    } else {
      if (mouseX > 0 || mouseX < width || mouseY > 0 || mouseY > height) {
        cursor(CROSS);
      }
      if (this.isEnabled) {
        poleFillColor = color(...currentColors.guide, 0.1);
        poleStrokeColor = null;
      } else {
        poleFillColor = null;
        poleStrokeColor = color(...currentColors.guide, 0.25);
        currentPoleStrokeWeight = 1;
        setLineDash([6, 6]);
      }
    }

    strokeWeight(currentPoleStrokeWeight);
    if (poleFillColor) fill(poleFillColor);
    else noFill();
    if (poleStrokeColor) stroke(poleStrokeColor);
    else noStroke();

    if (this.pos && typeof this.radius === "number" && this.radius > 0) {
      ellipse(this.pos.x, this.pos.y, this.radius * 2, this.radius * 2);
    }
    fill(...currentColors.guide, 0.5);
    noStroke();
    if (interactionState.modes === "pole_adjust") {
      if (this.isEnabled) {
        fill(currentColors.guide, 1);
        drawCross(this.pos.x, this.pos.y, this.radius / 3, 0.5);
      } else {
        drawCross(this.pos.x, this.pos.y, this.radius / 3, 0.5, 0, true);
      }
    } else if (this.isEnabled) {
      drawCross(this.pos.x, this.pos.y, this.radius / 3, 0.5, 0);
    } else if (!this.isEnabled) {
      drawCross(this.pos.x, this.pos.y, this.radius / 3, 0.5, 0, true);
    }
  }
}

// Node export for unit tests (browser usage relies on the globals above).
if (typeof module !== "undefined" && module.exports) {
  module.exports = { Rope, densifyLoopPts, ROPE_SPACING };
}
