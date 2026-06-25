class SpringJoint {
  constructor(pos, vel, mass) {
    this.pos = pos.copy();
    this.vel = vel.copy();
    this.mass = mass;
    this.connections = [];
    this.baseDamping = 0.975;
  }
  applyForce(force) {
    this.vel.add(p5.Vector.div(force, this.mass));
  }
  resolve() {
    for (let n = 0; n < this.connections.length; n++) {
      let neighbor = this.connections[n][0];
      let restLength = this.connections[n][1];
      let springiness = this.connections[n][2];
      let difference = p5.Vector.sub(neighbor.pos, this.pos);
      let currentLength = difference.mag();
      if (currentLength === 0) currentLength = 0.0001;
      let extension = currentLength - restLength;
      let springForceMagnitude = springiness * extension;
      let springForce = difference
        .copy()
        .normalize()
        .mult(springForceMagnitude);
      this.applyForce(springForce);
      neighbor.applyForce(p5.Vector.mult(springForce, -1));
    }
  }
  update() {
    this.pos.add(this.vel);
    this.vel.mult(this.baseDamping);
  }
  addConnection(joint, length, springiness, dampingFactor) {
    this.connections.push([joint, length, springiness, dampingFactor]);
  }
  bounce(friction, xMin, xMax, yMin, yMax) {
    if (this.pos.x < xMin) {
      this.pos.x = xMin;
      this.vel.x *= -friction;
    } else if (this.pos.x > xMax) {
      this.pos.x = xMax;
      this.vel.x *= -friction;
    }
    if (this.pos.y < yMin) {
      this.pos.y = yMin;
      this.vel.y *= -friction;
    } else if (this.pos.y > yMax) {
      this.pos.y = yMax;
      this.vel.y *= -friction;
    }
  }
}

class Rope {
  constructor(id, pathPoints, initialSpringiness, jointDamping) {
    this.id = id;
    // Stable identity that survives reindexing on delete, undo/redo and
    // save/load. Circle→stroke assignments reference this, not the array index.
    this.uid = typeof nextRopeUid === "function" ? nextRopeUid() : id;
    this.joints = [];
    this.springiness = initialSpringiness;
    this.jointDamping = jointDamping;
    this.strokeW = 6;
    this.selected = false;
    this.inverted = false;
    // Per-shape colour (HSB array). null => fall back to the global text colour.
    this.color = null;
    // Per-shape opacity (0..1). Multiplied by the owning layer's opacity at draw
    // time so overlapping translucent shapes blend into new colours.
    this.opacity = 0.9;
    // Which layer this shape belongs to (see `layers` in main.js). Defaults to the
    // active layer at creation time; falls back to layer 1 before layers exist.
    this.layerId = typeof activeLayerId === "number" ? activeLayerId : 1;
    // Frozen shapes are skipped by the physics solver — used for the static,
    // duplicated copies that make up a depth grid so they don't drift.
    this.frozen = false;

    if (!pathPoints || pathPoints.length < 2) return;
    for (let p of pathPoints) {
      let joint = new SpringJoint(
        p,
        createVector(random(-0.5, 0.5), random(-0.5, 0.5)),
        1
      );
      joint.baseDamping = this.jointDamping;
      this.joints.push(joint);
    }

    let numJoints = this.joints.length;
    for (let i = 0; i < numJoints; i++) {
      let jointA = this.joints[i];
      let jointB = this.joints[(i + 1) % numJoints];
      jointA.addConnection(
        jointB,
        ropeSettings.targetSegmentRestLength,
        this.springiness,
        0.1
      );
    }
  }

  updateSpringiness(newSpringiness) {
    this.springiness = newSpringiness;
    for (let joint of this.joints) {
      for (let conn of joint.connections) {
        conn[2] = this.springiness;
      }
    }
  }

  updatePhysics(currentPoles, screenBounds) {
    for (let joint of this.joints) {
      // Apply gravity force to each joint
      // joint.applyForce(p5.Vector.mult(gravity, joint.mass)); // Gravity acts on mass

      joint.resolve();
    }
    for (let joint of this.joints) {
      const pin =
        interactionState.pinned && interactionState.pinned.get(joint);
      if (
        pin &&
        mouseIsPressed &&
        mouseButton === LEFT &&
        interactionState.draggedJoint
      ) {
        // Move the grabbed edge of the band rigidly with the cursor so it can be
        // draped over another peg and catch on it.
        joint.pos.set(mouseX + pin.ox, mouseY + pin.oy);
        joint.vel.set(0, 0);
      } else {
        joint.update();
      }
      for (let pole of currentPoles) {
        if (!pole.isEnabled) continue;
        // Per-layer pegs: a peg bound to a layer only bends shapes on that same
        // layer. A peg with no layer (layerId == null) affects every layer,
        // preserving the original behaviour for old projects.
        if (pole.layerId != null && pole.layerId !== this.layerId) continue;
        // Per-circle assignment: a circle bound to a specific stroke only bends
        // that stroke. An unassigned circle (assignedRopeUid == null) affects
        // every stroke, preserving the original grid-style behaviour.
        if (
          pole.assignedRopeUid != null &&
          pole.assignedRopeUid !== this.uid
        )
          continue;
        let d = p5.Vector.dist(joint.pos, pole.pos);
        if (d < pole.radius && d > 0.001) {
          // Repel the joint from the pole's surface
          let offset = p5.Vector.sub(joint.pos, pole.pos);
          offset.setMag(pole.radius);
          joint.pos = p5.Vector.add(pole.pos, offset);

          // Remove only the inward velocity component so the joint slides
          // cleanly along the surface. A restitution > 1 here used to ADD
          // energy on contact, which made the wrap jitter and spike; 1.0 is a
          // stable inelastic stop.
          let normal = offset.copy().normalize();
          let vn = joint.vel.dot(normal);
          if (vn < 0) {
            joint.vel.sub(p5.Vector.mult(normal, vn * 1.0));
            // Bleed a little of the leftover (tangential) speed while the joint
            // is actively pressed onto a peg, so it settles into its wrap
            // instead of buzzing along the rim. This only ever removes energy on
            // contact — it can't push the line off its path or add wobble — and
            // a joint that's merely sliding past (not pressing in, vn >= 0) is
            // left completely alone.
            joint.vel.mult(0.92);
          }
        }
      }
      joint.bounce(
        0.5,
        screenBounds.xMin,
        screenBounds.xMax,
        screenBounds.yMin,
        screenBounds.yMax
      );
    }
  }

  // Gentle neighbour-averaging pass that removes kinks/spikes from the parts of
  // the outline spanning open space, while leaving joints that are touching a
  // circle (so the wrap stays tight) and any joint being dragged untouched.
  smoothOutline(currentPoles) {
    const js = this.joints;
    const m = js.length;
    if (m < 5) return;
    // Strength of one averaging step, and how many steps to run per frame. A
    // free span carries more joints than it needs, so its springs are slightly
    // compressed and the chain BUCKLES — on a SHORT span that's a tight kink, on
    // a LONG span (big shape, many pegs) it's a gentle low-frequency sag that a
    // few passes can't flatten, because each pass only carries the correction
    // one joint further along. So scale the pass count with the shape's size:
    // straightening a free span all the way to the straight line between its two
    // peg anchors is exactly how a real taut string sits, and the average is
    // convex so it converges ONTO that line and stops — it can't over-flatten or
    // pull the shape inward past straight. Bigger shapes simply need more passes
    // to fully settle their long runs.
    const factor = 0.3;
    const passes = constrain(Math.round(m / 10), 4, 20);
    const touching = (j) => {
      for (const p of currentPoles) {
        if (!p.isEnabled) continue;
        if (p.layerId != null && p.layerId !== this.layerId) continue;
        if (p.assignedRopeUid != null && p.assignedRopeUid !== this.uid) continue;
        if (p5.Vector.dist(j.pos, p.pos) <= p.radius + 1.5) return true;
      }
      return false;
    };
    // Joints touching a peg (the wrap + corners) or held by the cursor stay put;
    // everything else is a free-span joint we're allowed to straighten. The mask
    // is fixed for the frame so corners never drift while we iterate.
    const fixed = new Array(m);
    for (let i = 0; i < m; i++) {
      const j = js[i];
      const pinned = interactionState.pinned && interactionState.pinned.has(j);
      fixed[i] = pinned || touching(j);
    }
    const next = new Array(m);
    for (let pass = 0; pass < passes; pass++) {
      for (let i = 0; i < m; i++) {
        if (fixed[i]) {
          next[i] = { x: js[i].pos.x, y: js[i].pos.y };
          continue;
        }
        const cur = js[i].pos;
        const prev = js[(i - 1 + m) % m].pos;
        const nxt = js[(i + 1) % m].pos;
        const mx = (prev.x + nxt.x) / 2;
        const my = (prev.y + nxt.y) / 2;
        next[i] = {
          x: cur.x + (mx - cur.x) * factor,
          y: cur.y + (my - cur.y) * factor,
        };
      }
      for (let i = 0; i < m; i++) js[i].pos.set(next[i].x, next[i].y);
    }
  }

  draw(g, layerAlpha) {
    g = g || window;

    // Effective opacity = per-shape opacity × the owning layer's opacity. This is
    // what makes stacked translucent shapes blend into new colours.
    const op = this.opacity != null ? this.opacity : 0.9;
    let alpha = op * (layerAlpha == null ? 1 : layerAlpha);
    let currentRenderMode =
      renderState.ropeRenderModes[renderState.currentRopeRenderModeIndex];

    if (this.joints.length === 0) return;
    setLineDash([]);

    // Each shape can carry its own colour; fall back to the global text colour.
    let shapeColor = this.color || currentColors.guide;

    if (currentRenderMode === "wireframe") {
      if (g.drawingContext) g.drawingContext.setLineDash([]);
      const striped =
        typeof stripeSettings !== "undefined" && stripeSettings.enabled;
      if (striped && this.joints.length >= 3) {
        // Striped line: the outline drawn as parallel sub-stripes that run ALONG
        // the line (offset across the line width), not perpendicular dashes.
        this.drawStripedOutline(g, shapeColor, alpha);
      } else {
        // Alpha is 0..1 here (colorMode max alpha is 1.0 on both the main canvas
        // and the SVG buffer), so it must NOT be scaled to 0-255 or it clamps to
        // fully opaque and translucency is lost.
        g.stroke(...shapeColor, alpha);
        g.strokeWeight(this.strokeW);
        g.noFill();
        if (this.joints.length === 1) {
          g.ellipse(
            this.joints[0].pos.x,
            this.joints[0].pos.y,
            this.strokeW,
            this.strokeW
          );
        } else if (this.joints.length === 2) {
          g.line(
            this.joints[0].pos.x,
            this.joints[0].pos.y,
            this.joints[1].pos.x,
            this.joints[1].pos.y
          );
        } else {
          g.beginShape();
          g.curveVertex(
            this.joints[this.joints.length - 1].pos.x,
            this.joints[this.joints.length - 1].pos.y
          );
          for (let joint of this.joints) {
            g.curveVertex(joint.pos.x, joint.pos.y);
          }
          g.curveVertex(this.joints[0].pos.x, this.joints[0].pos.y);
          g.curveVertex(this.joints[1].pos.x, this.joints[1].pos.y);
          g.endShape();
        }
      }
    } else {
      // 'fill' mode — a clean, solid (translucent) shape with NO visible
      // outline. Drawing a stroke as well as the fill would double the alpha
      // along the rim and show as a darker outline on top of the fill, so the
      // fill carries the whole shape and the stroke is reserved purely for the
      // dashed selection indicator below. Alpha is 0..1 (see note above).
      if (this.inverted && typeof g.erase === "function") {
        // A negative is a TRUE cut-out: erase to transparency (destination-out)
        // so it shows through to whatever is behind it, instead of painting an
        // opaque background-coloured patch over it. The hole reads as the page
        // background on-canvas (the canvas element tracks bgMain) and exports as
        // genuine transparency in the PNG.
        g.erase();
        g.noStroke();
        this.traceBody(g);
        g.noErase();
      } else {
        g.fill(...shapeColor, alpha);
        // SVG (or any renderer without erase()) falls back to a bg-colour fill.
        if (this.inverted) g.fill(...currentColors.bgMain, alpha);
        g.noStroke();
        this.traceBody(g);
      }

      // Thin dashed selection indicator, drawn as a stroke-only overlay so it
      // survives the erase pass above and never doubles the fill alpha.
      if (this.selected) {
        setLineDash([4, 4]);
        g.stroke(...currentColors.guide, 0.9);
        g.strokeWeight(1);
        g.noFill();
        this.traceBody(g);
        setLineDash([]);
      }
    }
  }

  // Issues the closed-shape geometry (begin/vertices/end) for the current joints
  // WITHOUT setting any fill/stroke styling, so callers can fill, erase or stroke
  // the same body. Mirrors the fill-mode shaping used above.
  traceBody(g) {
    g = g || window;
    if (this.joints.length === 1) {
      g.ellipse(
        this.joints[0].pos.x,
        this.joints[0].pos.y,
        this.strokeW * 1.5,
        this.strokeW * 1.5
      );
    } else if (this.joints.length === 2) {
      let p1 = this.joints[0].pos;
      let p2 = this.joints[1].pos;
      let thickness = max(this.strokeW, 1.5);
      let angle = atan2(p2.y - p1.y, p2.x - p1.x);
      let dxOffset = (thickness / 2) * sin(angle);
      let dyOffset = (thickness / 2) * cos(angle);
      g.beginShape();
      g.vertex(p1.x + dxOffset, p1.y - dyOffset);
      g.vertex(p2.x + dxOffset, p2.y - dyOffset);
      g.vertex(p2.x - dxOffset, p2.y + dyOffset);
      g.vertex(p1.x - dxOffset, p1.y + dyOffset);
      g.endShape(CLOSE);
    } else {
      g.beginShape();
      g.curveVertex(
        this.joints[this.joints.length - 1].pos.x,
        this.joints[this.joints.length - 1].pos.y
      );
      for (let joint of this.joints) {
        g.curveVertex(joint.pos.x, joint.pos.y);
      }
      g.curveVertex(this.joints[0].pos.x, this.joints[0].pos.y);
      g.curveVertex(this.joints[1].pos.x, this.joints[1].pos.y);
      g.endShape(CLOSE);
    }
  }

  // Draws the wireframe outline as several thin parallel "rails" that run ALONG
  // the line: copies of the outline offset across the line width by ± multiples
  // of (stripe + gap). Use a thick line width to fit more rails.
  drawStripedOutline(g, shapeColor, alpha) {
    const js = this.joints;
    const m = js.length;
    const W = Math.max(this.strokeW, 1); // total band = the line width
    const sw = Math.max(0.5, stripeSettings.width);
    const gap = Math.max(0, stripeSettings.gap);
    const period = Math.max(0.5, sw + gap);
    if (g.drawingContext) g.drawingContext.setLineDash([]);
    g.noFill();
    g.stroke(...shapeColor, alpha);
    g.strokeWeight(sw);

    // Unit normal at joint i (perpendicular to the local tangent next-prev).
    const normal = (i) => {
      const a = js[(i - 1 + m) % m].pos;
      const c = js[(i + 1) % m].pos;
      const tx = c.x - a.x;
      const ty = c.y - a.y;
      const L = Math.hypot(tx, ty) || 1;
      return { x: -ty / L, y: tx / L };
    };
    // Draw the outline offset perpendicular by `d`.
    const drawAt = (d) => {
      const P = (i) => {
        const n = normal(i);
        return [js[i].pos.x + n.x * d, js[i].pos.y + n.y * d];
      };
      g.beginShape();
      let p = P(m - 1);
      g.curveVertex(p[0], p[1]);
      for (let i = 0; i < m; i++) {
        p = P(i);
        g.curveVertex(p[0], p[1]);
      }
      p = P(0);
      g.curveVertex(p[0], p[1]);
      p = P(1);
      g.curveVertex(p[0], p[1]);
      g.endShape();
    };

    // Spread the rails across the band [-W/2, W/2], centred.
    const half = Math.max(0, W / 2 - sw / 2);
    const n = Math.floor((2 * half) / period); // extra rails beyond the centre one
    const start = -(n * period) / 2;
    for (let k = 0; k <= n; k++) drawAt(start + k * period);
  }

  /**
   * Returns the shape's current outline as a plain array of {x,y} points.
   * Used by the morph engine to interpolate between shapes on different frames.
   */
  getOutline() {
    return this.joints.map((j) => ({ x: j.pos.x, y: j.pos.y }));
  }

  /**
   * Centroid of the shape, in canvas coordinates.
   */
  centroid() {
    return pointsCentroid(this.getOutline());
  }
}

/**
 * Draws a closed, smooth shape from a list of {x,y} points using the same
 * curveVertex styling as Rope's fill mode. Shared by the morph renderer so an
 * animated shape looks identical to a hand-drawn board.
 * @param {object} g           p5 graphics target (or window)
 * @param {Array}  pts         outline points
 * @param {Array}  fillColor   HSB colour array
 * @param {number} strokeW     stroke weight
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

class Pole {
  constructor(x, y, radius) {
    this.pos = createVector(x, y);
    this.radius = radius;
    this.isEnabled = true;
    this.isSelected = false;
    this.lastSelected = false;
    this.id;
    // uid of the stroke this circle is bound to; null => affects all strokes.
    this.assignedRopeUid = null;
    // Which layer this peg belongs to; only shapes on the same layer wrap it.
    // null => affects all layers (old projects / shared pegs). New pegs are
    // bound to the active layer so deleting one only affects that layer.
    this.layerId = typeof activeLayerId === "number" ? activeLayerId : null;
  }

  draw() {
    let foundClosestPole = false;
    setLineDash([]); // CORE FIX: Reset dash style to solid for each pole at the start.
    let currentPoleStrokeWeight = 1.5; // Default strokeWeight
    let isSelected = selectedPoles.includes(this);
    let isHovered = hoverPoles.includes(this);
    let isPrimaryInteraction = this === interactionState.poleInteractionTarget;
    let poleFillColor;
    let poleStrokeColor = null; // null means noStroke() will be called
    let closestPole = false;

    // --- Pole drawing logic for 'pole_adjust' mode ---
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

      // Style for selected poles
      if (isSelected) {
        poleStrokeColor = isPrimaryInteraction
          ? color(...currentColors.guide, 0.05)
          : color(...currentColors.guide, 0.05);
        poleFillColor = isPrimaryInteraction
          ? color(...currentColors.link, 0.5)
          : color(...currentColors.link, 0.45);
      } else {
        // Style for non-selected poles
        setLineDash([3, 3]); // Reset dash style to solid for each this at the start.
        poleFillColor = color(...currentColors.guide, 0.05); // A muted blue for non-selected poles
        poleStrokeColor = color(...currentColors.guide, 0.15); // No stroke for non-selected enabled poles

        // Style for hovered poles
        if (isHovered) {
          setLineDash([3, 3]); // Reset dash style to solid for each this at the start.
          poleFillColor = color(...currentColors.link, 0.15); // A muted blue for non-selected poles
          poleStrokeColor = color(...currentColors.link, 0.15); // No stroke for non-selected enabled poles
        }
      }

      // Style for disabled poles
      if (!this.isEnabled) {
        setLineDash([6, 6]); // Apply dash for disabled this in rope mode
        poleStrokeColor = color(...currentColors.guide, 0.25);
        poleFillColor = color(...currentColors.guide, 0.2);
      }

      // Style for disabled and selected poles
      if (!this.isEnabled && isSelected) {
        setLineDash([6, 6]); // Apply dash for disabled this in rope mode
        poleStrokeColor = color(...currentColors.link, 0.25);
        poleFillColor = color(...currentColors.link, 0.2);
      }

      // Style for the closest pole to the mouse
      if (closestPole) {
        setLineDash([5, 5]); // Apply dash for disabled this in rope mode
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

      // this movement crosshair
      if (interactionState.crosshairToggle && isPrimaryInteraction) {
        fill(color(...currentColors.guide, 0.15));
        drawCross(this.pos.x, this.pos.y, 0.5, 3000, 0);
      }
    } else {
      // --- Pole drawing logic for 'rope' mode ---

      if (mouseX > 0 || mouseX < width || mouseY > 0 || mouseY > height) {
        cursor("/rogo/pen_small.cur");
      }

      // Style for enabled poles
      if (this.isEnabled) {
        poleFillColor = color(...currentColors.guide, 0.1);
        poleStrokeColor = null; // No stroke for enabled poles in rope mode
      } else {
        // Style for disabled poles
        poleFillColor = null; // noFill()
        poleStrokeColor = color(...currentColors.guide, 0.25);
        currentPoleStrokeWeight = 1;
        setLineDash([6, 6]); // Apply dash for disabled this in rope mode
      }
    }

    // --- Apply the determined styles and draw the pole ---
    strokeWeight(currentPoleStrokeWeight);
    if (poleFillColor) {
      fill(poleFillColor);
    } else {
      noFill();
    }
    if (poleStrokeColor) {
      stroke(poleStrokeColor);
    } else {
      noStroke();
    }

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
