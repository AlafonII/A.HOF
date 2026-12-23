/* The taut band.
 *
 * A band is not a cloud of points: it is the list of pegs it touches, in order,
 * with the side it passes each one on. Everything else (tangent lines, arcs) is
 * derived exactly from that list, so a band is always perfectly tight, never
 * jitters, and exports as true arcs and lines at any size.
 *
 * node = { p, d, s, x, y, v }
 *   p  peg index, or -1 for a free point (the cursor, or a corner being let go)
 *   d  +1 / -1, the side the peg's centre lies on
 *   s  how far the band turns around it, in radians (can exceed a full turn)
 *   v  vibration of the span that leaves this node
 *
 * Things only ever move in small steps (STEP). After each step `solve` drops the
 * pegs the band has come off and adds the ones it has run into. A band passes a
 * peg on whichever side of its CENTRE it was drawn, which is what makes tracing
 * forgiving: crossing the rim of a peg by accident changes nothing.
 */
export const TAU = Math.PI * 2;
export const STEP = 4;
const EPS = 0.02;

const wrapPi = (a) => {
  a = (a + Math.PI) % TAU;
  return (a < 0 ? a + TAU : a) - Math.PI;
};

let uid = 1;
export const node = (p, d = 1, s = 0, x = 0, y = 0) => ({ id: uid++, p, d, s, x, y, v: null });

/* Effective peg radius: a free point inside a peg shrinks it, so a tangent
   always exists and the band stays on its side of the centre. */
export function radii(pegs, nodes) {
  const out = new Float64Array(pegs.length);
  const free = nodes ? nodes.filter((n) => n.p < 0) : [];
  for (let i = 0; i < pegs.length; i++) {
    const g = pegs[i];
    let r = g.off ? -1 : g.r;
    for (const f of free) {
      const dx = f.x - g.x, dy = f.y - g.y, d2 = dx * dx + dy * dy;
      if (d2 > g.r * g.r * 1.05) continue; // far enough away: the peg keeps its size
      const dist = Math.sqrt(d2);
      if (dist * 0.98 < r) r = Math.max(0.2, dist * 0.98);
    }
    out[i] = r;
  }
  return out;
}

const circleOf = (n, pegs, R) =>
  n.p < 0 ? { x: n.x, y: n.y, r: 0 } : { x: pegs[n.p].x, y: pegs[n.p].y, r: Math.max(0, R[n.p]) };

/* the line that leaves circle a (centre on side da) and lands on b (side db) */
function tangent(a, da, b, db) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = Math.sqrt(dx * dx + dy * dy) || 1e-9;
  const k = db * b.r - da * a.r;
  const th = Math.atan2(dy, dx) - Math.asin(Math.max(-1, Math.min(1, k / L)));
  const nx = -Math.sin(th), ny = Math.cos(th);
  const x0 = a.x - da * a.r * nx, y0 = a.y - da * a.r * ny;
  const x1 = b.x - db * b.r * nx, y1 = b.y - db * b.r * ny;
  return { th, x0, y0, x1, y1, L: Math.sqrt((x1 - x0) ** 2 + (y1 - y0) ** 2) };
}

export function spansOf(nodes, closed, pegs, R) {
  const n = nodes.length, out = [];
  if (n < 2) return out;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = nodes[i], b = nodes[(i + 1) % n];
    out.push(tangent(circleOf(a, pegs, R), a.d, circleOf(b, pegs, R), b.d));
  }
  return out;
}

/* Two neighbours on the same peg are one contact: add their turns. */
function mergeAt(nodes, closed) {
  let again = true;
  while (again && nodes.length > 1) {
    again = false;
    const n = nodes.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const j = (i + 1) % n;
      const a = nodes[i], b = nodes[j];
      if (i === j || a.p < 0 || a.p !== b.p) continue;
      const t = a.d * a.s + b.d * b.s;
      a.d = t < 0 ? -1 : 1;
      a.s = Math.abs(t);
      nodes.splice(j, 1);
      again = true;
      break;
    }
  }
}

/* Brings the contact list back in line with the geometry. Returns true when a
   peg was gained or lost. */
export function solve(nodes, closed, pegs, R = radii(pegs, nodes)) {
  let changed = false;
  for (let guard = 0; guard < 400; guard++) {
    mergeAt(nodes, closed);
    const n = nodes.length;
    if (n < 2) break;
    const sp = spansOf(nodes, closed, pegs, R);

    // 1. contacts the band has come off
    let worst = -1, worstS = 1e-5; // a contact with no turn is no contact
    for (let i = 0; i < n; i++) {
      const c = nodes[i];
      const inc = closed ? sp[(i - 1 + n) % n] : sp[i - 1];
      const out = sp[i];
      if (!inc || !out) continue;
      const raw = c.d * (out.th - inc.th);
      const s = c.s + wrapPi(raw - c.s);
      if (c.p < 0) { c.s = s; continue; }
      if (s < worstS) { worstS = s; worst = i; }
      c.next = s;
    }
    if (worst >= 0) {
      nodes.splice(worst, 1);
      changed = true;
      continue;
    }
    for (const c of nodes) if (c.next !== undefined) { c.s = Math.max(0, c.next); c.next = undefined; }

    // 2. pegs a span has run into: deepest first
    let deep = EPS, at = -1, peg = -1, side = 1;
    for (let i = 0; i < sp.length; i++) {
      const t = sp[i];
      if (t.L < 1e-6) continue;
      const ux = Math.cos(t.th), uy = Math.sin(t.th);
      const pa = nodes[i].p, pb = nodes[(i + 1) % n].p;
      for (let g = 0; g < pegs.length; g++) {
        const r = R[g];
        if (r <= 0 || g === pa || g === pb) continue;
        const cx = pegs[g].x - t.x0, cy = pegs[g].y - t.y0;
        const along = cx * ux + cy * uy;
        if (along <= 0 || along >= t.L) continue;
        const h = -cx * uy + cy * ux;
        const pen = r - Math.abs(h);
        if (pen > deep) { deep = pen; at = i; peg = g; side = h >= 0 ? 1 : -1; }
      }
    }
    if (at < 0) break;
    nodes.splice(at + 1, 0, node(peg, side, 0));
    changed = true;
  }
  return changed;
}

/* Moves a free node in safe steps. */
export function moveFree(nodes, closed, f, x, y, pegs) {
  let changed = false;
  for (let guard = 0; guard < 4000; guard++) {
    const dx = x - f.x, dy = y - f.y, L = Math.hypot(dx, dy);
    if (L < 1e-6) break;
    // finer steps close to a peg's centre, where the side is decided
    let step = STEP;
    for (const g of pegs) {
      const gx = f.x - g.x, gy = f.y - g.y, d2 = gx * gx + gy * gy;
      if (!g.off && d2 < 25 * STEP * STEP) step = Math.min(step, Math.max(0.3, Math.sqrt(d2) * 0.2));
    }
    const k = Math.min(1, step / L);
    f.x += dx * k; f.y += dy * k;
    if (solve(nodes, closed, pegs)) changed = true;
    if (k === 1) break;
  }
  return changed;
}

/* One step of letting go: every free corner is pulled in by its neighbours until
   it either straightens out or lies on a peg. Returns true while there is still
   something to let go of. */
export function releaseStep(nodes, pegs, step = STEP) {
  const free = nodes.filter((n) => n.p < 0);
  if (!free.length) return false;
  for (const f of free) {
    const i = nodes.indexOf(f);
    if (i < 0) continue;
    if (nodes.length < 2) { nodes.length = 0; return false; }
    const R = radii(pegs, nodes);
    const sp = spansOf(nodes, true, pegs, R);
    const n = nodes.length;
    const inc = sp[(i - 1 + n) % n], out = sp[i];
    const prev = nodes[(i - 1 + n) % n], next = nodes[(i + 1) % n];
    // inside a peg: get out of it first
    let inside = -1;
    for (let g = 0; g < pegs.length; g++) {
      if (pegs[g].off) continue;
      if (Math.hypot(f.x - pegs[g].x, f.y - pegs[g].y) < pegs[g].r) inside = g;
    }
    const turn = Math.abs(wrapPi(out.th - inc.th));
    const both = prev.p >= 0 && prev.p === next.p;
    if (n === 2 && both === false && prev === next) { /* one peg and one corner */ }
    if (inside < 0 && turn < 0.03) { drop(nodes, i, pegs); continue; }
    if (both && inside >= 0) { drop(nodes, i, pegs); continue; }
    if (inside >= 0) {
      const g = pegs[inside];
      const dx = f.x - g.x, dy = f.y - g.y, D = Math.hypot(dx, dy) || 1;
      const want = Math.min(g.r * 1.004, D + step);
      f.x = g.x + (dx / D) * want; f.y = g.y + (dy / D) * want;
      if (D === 1 && !dx && !dy) f.x = g.x + want;
      solve(nodes, true, pegs);
      continue;
    }
    // pull toward the chord between the two neighbours
    const ax = inc.x0, ay = inc.y0, bx = out.x1, by = out.y1;
    const cx = bx - ax, cy = by - ay, cc = cx * cx + cy * cy || 1e-9;
    const t = Math.max(0, Math.min(1, ((f.x - ax) * cx + (f.y - ay) * cy) / cc));
    let tx = ax + cx * t, ty = ay + cy * t;
    let dx = tx - f.x, dy = ty - f.y;
    const L = Math.hypot(dx, dy);
    if (L < 0.05) { drop(nodes, i, pegs); continue; }
    const k = Math.min(1, step / L);
    let nx = f.x + dx * k, ny = f.y + dy * k, hit = -1;
    for (let g = 0; g < pegs.length; g++) {
      const q = pegs[g];
      if (q.off) continue;
      const ex = nx - q.x, ey = ny - q.y, D = Math.hypot(ex, ey) || 1e-9;
      if (D < q.r * 1.004) { nx = q.x + (ex / D) * q.r * 1.004; ny = q.y + (ey / D) * q.r * 1.004; hit = g; }
    }
    const moved = Math.hypot(nx - f.x, ny - f.y);
    f.x = nx; f.y = ny;
    solve(nodes, true, pegs);
    f.calm = moved < 0.02 ? (f.calm || 0) + 1 : 0;
    const j = nodes.indexOf(f), m = nodes.length;
    const p2 = nodes[(j - 1 + m) % m], n2 = nodes[(j + 1) % m];
    if (hit >= 0 && ((p2.p === hit && n2.p === hit) || f.calm > 3)) drop(nodes, j, pegs);
  }
  return nodes.some((n) => n.p < 0);
}

function drop(nodes, i, pegs) {
  nodes.splice(i, 1);
  if (nodes.length === 1 && nodes[0].p >= 0) {
    // back round to itself: either a full ring or nothing
    const k = Math.round(nodes[0].s / TAU);
    nodes[0].s = k * TAU;
    if (!k) nodes.length = 0;
    return;
  }
  solve(nodes, true, pegs);
  if (nodes.length === 1 && nodes[0].p >= 0) {
    const k = Math.round(nodes[0].s / TAU);
    nodes[0].s = k * TAU;
    if (!k) nodes.length = 0;
  }
}

export function release(nodes, pegs) {
  for (let i = 0; i < 4000 && releaseStep(nodes, pegs); i++);
  return nodes;
}

/* A band drawn straight through a list of pegs, each passed on its outside. */
export function around(list, pegs) {
  const ring = list.filter((p, i) => p !== list[(i + 1) % list.length] || list.length === 1);
  if (ring.length < 2) return unpack([[list[0], 1, 1]], pegs);
  let area = 0;
  ring.forEach((p, i) => { const a = pegs[p], b = pegs[ring[(i + 1) % ring.length]]; area += a.x * b.y - b.x * a.y; });
  const out = area < 0 ? -1 : 1, n = ring.length;
  return unpack(ring.map((p, i) => {
    const a = pegs[ring[(i - 1 + n) % n]], b = pegs[p], c = pegs[ring[(i + 1) % n]];
    const t = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    return [p, Math.abs(t) < 1 ? out : Math.sign(t), 0];
  }), pegs);
}

/* Pull a cord along a path, close it, let go. */
export function trace(pts, pegs) {
  const a = node(-1, 1, 0, pts[0].x, pts[0].y);
  const c = node(-1, 1, 0, pts[0].x + 0.01, pts[0].y);
  const nodes = [a, c];
  for (let i = 1; i < pts.length; i++) moveFree(nodes, false, c, pts[i].x, pts[i].y, pegs);
  close(nodes, pegs);
  return release(nodes, pegs);
}

/* Walk the loose end back to where the cord started and join the two. */
export function close(nodes, pegs) {
  const a = nodes[0], c = nodes[nodes.length - 1];
  moveFree(nodes, false, c, a.x, a.y, pegs);
  nodes.pop();
  if (nodes.length > 1) solve(nodes, true, pegs);
}

/* A contact on a peg that no longer exists becomes a loose corner. */
export function loosen(nodes, peg, pegs) {
  const R = radii(pegs);
  R[peg] = pegs[peg].r;
  const sp = spansOf(nodes, true, pegs, R);
  const n = nodes.length;
  if (n < 2) { if (n && nodes[0].p === peg) nodes.length = 0; return; }
  const at = nodes.map((c, i) => {
    if (c.p !== peg) return null;
    const m = sp[(i - 1 + n) % n].th + (c.d * c.s) / 2;
    const r = pegs[peg].r;
    return { x: pegs[peg].x + c.d * r * Math.sin(m), y: pegs[peg].y - c.d * r * Math.cos(m) };
  });
  nodes.forEach((c, i) => { if (at[i]) { c.p = -1; c.x = at[i].x; c.y = at[i].y; c.s = 0; } });
}

/* Exact outline: [{t:'L',x0,y0,x1,y1,n}, {t:'A',x,y,r,a0,da,n}] in order,
   starting with the arc of node 0. `n` is the node that owns the segment. */
export function outline(nodes, closed, pegs, R = radii(pegs, nodes)) {
  const n = nodes.length, segs = [];
  if (!n) return segs;
  if (n === 1) {
    const c = nodes[0];
    if (c.p < 0) return segs;
    segs.push({ t: 'A', x: pegs[c.p].x, y: pegs[c.p].y, r: R[c.p], a0: -Math.PI / 2, da: c.d * TAU, n: c });
    return segs;
  }
  const sp = spansOf(nodes, closed, pegs, R);
  for (let i = 0; i < n; i++) {
    const c = nodes[i];
    const inc = closed ? sp[(i - 1 + n) % n] : sp[i - 1];
    if (c.p >= 0 && inc && c.s > 1e-6) {
      segs.push({ t: 'A', x: pegs[c.p].x, y: pegs[c.p].y, r: R[c.p], a0: inc.th - (c.d * Math.PI) / 2, da: c.d * c.s, n: c });
    }
    const t = sp[i];
    if (t) segs.push({ t: 'L', x0: t.x0, y0: t.y0, x1: t.x1, y1: t.y1, th: t.th, L: t.L, n: c });
  }
  return segs;
}

/* Compact form: [peg, side, extra whole turns]. The turn itself is geometry. */
export const pack = (nodes) => nodes.filter((n) => n.p >= 0).map((n) => [n.p, n.d, Math.floor((n.s + 1e-6) / TAU)]);

export function unpack(list, pegs) {
  const nodes = list.map(([p, d, k]) => node(p, d, (k || 0) * TAU));
  if (nodes.length === 1) { nodes[0].s = Math.max(1, list[0][2] || 1) * TAU; return nodes; }
  const R = radii(pegs), sp = spansOf(nodes, true, pegs, R), n = nodes.length;
  nodes.forEach((c, i) => {
    let raw = (c.d * (sp[i].th - sp[(i - 1 + n) % n].th)) % TAU;
    if (raw < -1e-6) raw += TAU;
    if (raw > TAU - 1e-6) raw = 0;
    c.s = Math.max(0, raw) + (list[i][2] || 0) * TAU;
  });
  solve(nodes, true, pegs, R);
  return nodes;
}

/* how often a band's straight stretches cross each other */
export function crossings(L) {
  const f = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); let n = 0;
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], b = L[j]; if (f(a.x0, a.y0, a.x1, a.y1, b.x0, b.y0) * f(a.x0, a.y0, a.x1, a.y1, b.x1, b.y1) < 0 && f(b.x0, b.y0, b.x1, b.y1, a.x0, a.y0) * f(b.x0, b.y0, b.x1, b.y1, a.x1, a.y1) < 0) n++; }
  return n;
}
