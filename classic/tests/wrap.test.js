/* Unit tests for the elastic wrap relaxation. Run with:  node tests/wrap.test.js */
"use strict";
const { Rope, densifyLoopPts } = require("../classes.js");

let failures = 0;
let checks = 0;
function ok(cond, msg) {
  checks++;
  if (!cond) {
    failures++;
    console.error("  ✗ " + msg);
  }
}
function section(name) {
  console.log("• " + name);
}

// --- helpers -----------------------------------------------------------------
function circleLoop(cx, cy, r, n) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}
// Relax until settled (or the frame budget runs out); returns frames used.
function settle(rope, discs, maxFrames) {
  maxFrames = maxFrames || 400;
  let f = 0;
  while (!rope.settled && f < maxFrames) {
    rope.relax(discs, false);
    f++;
  }
  return f;
}
// Deepest penetration of the chain into any disc (should be ~0).
function worstPen(rope, discs) {
  let worst = -1e9;
  for (const d of discs) {
    for (const p of rope.outline) {
      const pen = d.r - Math.hypot(p.x - d.x, p.y - d.y);
      if (pen > worst) worst = pen;
    }
  }
  return worst;
}
function snapshot(rope) {
  return JSON.stringify(rope.outline.map((p) => [p.x.toFixed(4), p.y.toFixed(4)]));
}
function makeRope(pts) {
  const r = new Rope(0, pts);
  return r;
}

// --- 1. wraps two pegs and goes to sleep --------------------------------------
section("two-peg wrap settles and sleeps");
{
  const discs = [
    { x: 150, y: 150, r: 40 },
    { x: 450, y: 180, r: 55 },
  ];
  const rope = makeRope(circleLoop(300, 165, 260, 80));
  const frames = settle(rope, discs);
  ok(rope.settled, "settled within budget (" + frames + " frames)");
  ok(frames < 300, "settles briskly: " + frames + " frames");
  ok(worstPen(rope, discs) < 0.6, "no chord through a peg: " + worstPen(rope, discs).toFixed(2));
  // The wrap should hug both pegs (some points near each rim).
  for (const d of discs) {
    const near = rope.outline.some(
      (p) => Math.abs(Math.hypot(p.x - d.x, p.y - d.y) - d.r) < 3
    );
    ok(near, "chain hugs the peg at " + d.x + "," + d.y);
  }
  // Sleeping: further relax calls change NOTHING (this is the no-jitter core).
  const before = snapshot(rope);
  for (let i = 0; i < 10; i++) rope.relax(discs, false);
  ok(snapshot(rope) === before, "settled rope is perfectly still");
  // Equilibrium is a fixed point: waking it doesn't disturb it.
  rope.wake();
  rope.relax(discs, false);
  let drift = 0;
  const after = JSON.parse(snapshot(rope));
  const b4 = JSON.parse(before);
  if (after.length === b4.length) {
    for (let i = 0; i < after.length; i++) {
      drift = Math.max(
        drift,
        Math.hypot(after[i][0] - b4[i][0], after[i][1] - b4[i][1])
      );
    }
  }
  ok(drift < 0.35, "woken equilibrium barely moves: " + drift.toFixed(3) + "px");
}

// --- 2. determinism -----------------------------------------------------------
section("determinism");
{
  const discs = [
    { x: 200, y: 200, r: 45 },
    { x: 420, y: 260, r: 45 },
    { x: 300, y: 430, r: 45 },
  ];
  const a = makeRope(circleLoop(310, 290, 300, 90));
  const b = makeRope(circleLoop(310, 290, 300, 90));
  settle(a, discs);
  settle(b, discs);
  ok(snapshot(a) === snapshot(b), "identical inputs give identical wraps");
}

// --- 3. L-shape regression: hugs the pegs it was drawn around -----------------
section("L-shape wrap");
{
  const discs = [];
  const S = 165, R = 62;
  for (let r = 0; r < 5; r++)
    for (let c = 0; c < 5; c++)
      discs.push({ x: 200 + c * S, y: 200 + r * S, r: R });
  const at = (r, c) => discs[r * 5 + c];
  const m = R + 26;
  const corners = [
    { x: at(0,0).x - m, y: at(0,0).y - m }, { x: at(0,0).x + m, y: at(0,0).y - m },
    { x: at(0,0).x + m, y: at(2,0).y - m }, { x: at(2,2).x + m, y: at(2,0).y - m },
    { x: at(2,2).x + m, y: at(2,2).y + m }, { x: at(0,0).x - m, y: at(2,2).y + m },
  ];
  const rope = makeRope(densifyLoopPts(corners, 6));
  const frames = settle(rope, discs, 600);
  ok(rope.settled, "settled (" + frames + " frames)");
  ok(worstPen(rope, discs) < 0.6, "no chords: " + worstPen(rope, discs).toFixed(2));
  // Hugs the far corners of the L it was drawn around...
  for (const [r, c] of [[0, 0], [2, 0], [2, 2]]) {
    const d = at(r, c);
    const near = rope.outline.some(
      (p) => Math.abs(Math.hypot(p.x - d.x, p.y - d.y) - d.r) < 4
    );
    ok(near, "hugs peg " + r + "," + c);
  }
  // ...and stays away from pegs on the far side of the board.
  for (const [r, c] of [[0, 3], [0, 4], [3, 3], [4, 4], [4, 0]]) {
    const d = at(r, c);
    const near = rope.outline.some(
      (p) => Math.hypot(p.x - d.x, p.y - d.y) < d.r + 6
    );
    ok(!near, "clear of far peg " + r + "," + c);
  }
}

// --- 4. peg pushed into the band dents it; pushed far past, it snaps off ----
section("catch & release");
{
  const discs = [
    { x: 100, y: 300, r: 45 },
    { x: 450, y: 300, r: 45 },
    { x: 275, y: 640, r: 35 }, // mover, starts OUTSIDE the drawn loop
  ];
  const rope = makeRope(circleLoop(300, 300, 260, 80));
  settle(rope, discs, 600);
  ok(worstPen(rope, discs) < 0.6, "initial wrap clean");
  const bandY = Math.max(...rope.outline.map((p) => p.y)); // ~345
  ok(Math.abs(bandY - 345) < 6, "band contracted to taut: bottom " + bandY.toFixed(0));

  // Phase 1: push the mover up until it dents the band (before its centre
  // crosses the band line) — the band must be caught on its rim.
  for (let y = 640; y >= bandY + 12; y -= 6) {
    discs[2] = { x: 275, y, r: 35 };
    rope.wake();
    rope.relax(discs, false);
  }
  settle(rope, discs, 200);
  let d = discs[2];
  const caught = rope.outline.some(
    (p) => Math.abs(Math.hypot(p.x - d.x, p.y - d.y) - d.r) < 3
  );
  ok(caught, "band dents around the pushing peg");
  ok(worstPen(rope, discs) < 0.6, "no penetration while pushed");

  // Phase 2: push far past the line — a frictionless band snaps off around it.
  for (let y = d.y; y >= 140; y -= 6) {
    discs[2] = { x: 275, y, r: 35 };
    rope.wake();
    rope.relax(discs, false);
  }
  settle(rope, discs, 300);
  d = discs[2];
  ok(worstPen(rope, discs) < 0.6, "clean after push-through");
  ok(rope.settled, "settled after push-through");
}

// --- 5. bulk: many loops all settle (no frozen strokes) -----------------------
section("bulk settling");
{
  const discs = [];
  const S = 94, R = 35;
  for (let r = 0; r < 5; r++)
    for (let c = 0; c < 5; c++)
      discs.push({ x: 100 + c * S, y: 100 + r * S, r: R });
  let allSettled = true;
  let worst = -1e9;
  for (let k = 0; k < 12; k++) {
    const cx = 130 + ((k * 73) % 320);
    const cy = 130 + ((k * 131) % 320);
    const rr = 70 + ((k * 37) % 150);
    const rope = makeRope(circleLoop(cx, cy, rr, 64));
    settle(rope, discs, 600);
    if (!rope.settled) allSettled = false;
    worst = Math.max(worst, worstPen(rope, discs));
  }
  ok(allSettled, "all 12 loops settle");
  ok(worst < 0.6, "all clean: worst pen " + worst.toFixed(2));
}

// --- 6. pinned drag: span follows, rest stays coherent ------------------------
section("pinned drag");
{
  const discs = [
    { x: 150, y: 300, r: 45 },
    { x: 450, y: 300, r: 45 },
  ];
  const rope = makeRope(circleLoop(300, 300, 240, 80));
  settle(rope, discs, 400);
  // Capture by VALUE — the reduce result is a live chain point that the pin
  // itself moves.
  const topPt = rope.outline.reduce((a, b) => (a.y < b.y ? a : b));
  const tx = topPt.x;
  const ty = topPt.y;
  rope.beginPin(tx, ty);
  for (let step = 1; step <= 30; step++) {
    rope.movePin(tx, ty - step * 5);
    rope.relax(discs, true);
  }
  const yMin = Math.min(...rope.outline.map((p) => p.y));
  ok(yMin < ty - 120 && yMin > ty - 220, "pinned span tracks the cursor: " + yMin.toFixed(0));
  rope.endPin();
  const frames = settle(rope, discs, 400);
  ok(rope.settled, "re-settles after release (" + frames + " frames)");
  ok(worstPen(rope, discs) < 0.6, "clean after release");
}

// --- 7. perf smoke: a big loop on a 30x30 board -------------------------------
section("30x30 perf smoke");
{
  const discs = [];
  for (let r = 0; r < 30; r++)
    for (let c = 0; c < 30; c++)
      discs.push({ x: 40 + c * 25, y: 40 + r * 25, r: 8 });
  const rope = makeRope(circleLoop(402, 402, 380, 160));
  const t0 = process.hrtime.bigint();
  const frames = settle(rope, discs, 600);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  ok(rope.settled, "settled (" + frames + " frames)");
  ok(worstPen(rope, discs) < 0.6, "clean on dense board");
  const perFrame = ms / Math.max(1, frames);
  console.log(
    `  (${frames} frames, ${ms.toFixed(0)}ms total, ${perFrame.toFixed(2)}ms/frame)`
  );
  ok(perFrame < 8, "per-frame cost fine for 60fps: " + perFrame.toFixed(2) + "ms");
}

console.log(
  failures === 0
    ? `\nAll ${checks} checks passed.`
    : `\n${failures} of ${checks} checks FAILED.`
);
process.exit(failures ? 1 : 0);
