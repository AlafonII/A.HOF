import * as band from './band.js';
import { SHEETS, PLATES, PITCH, plate, board, weave, cord } from './compose.js';
import { paintArt, paintPegs, paintNear, paintMaking, itemsOf, stand, standing, posts } from './print.js';
import { numbered, repaper, place, PIECES, INK } from './poster.js';
import { encode, decode, toHash, fromHash, importClassic, regrid, morph } from './doc.js';
import { write, lines, clean } from './letters.js';
import * as sound from './sound.js';
import { save, give } from './export.js';
import { Wall } from './wall.js';

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
let sc = $('#stage');
const app = $('#app'), pc = $('#print'), oc = $('#over'), px = pc.getContext('2d'), ox = oc.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const query = new URLSearchParams(location.search);
const embed = query.has('embed');
const small = () => innerWidth < 900 || innerHeight < 520;

/* ---- state ---- */
const S = {
  doc: null, rings: [], at: 0, mat: 'print', tool: 'draw', sel: null,
  next: { ink: 0, w: 26, style: 'line', neg: false, echo: 0 },
  live: null, ghosts: [], tasks: [], hot: new Set(), play: null, tempo: 1, shape: 0, path: [], key: null, touched: false, later: null,
};
const B = () => S.doc.boards[S.at];
const pegsOf = (c, b = B()) => band.on(b.pegs, c.l); // the pegs this cord knows about
const view = { k: 1, cx: 0, cy: 0, ox: 0, oy: 0, w: 1, h: 1 };
const look = { rise: 0, lit: 0, px: 0, py: 0, tx: 0, ty: 0, spin: 0, lean: 0, zoom: 1, dx: 0, dy: 0 };
let stage = null, stageLoading = null, dpr = 1, dirty = true, geo = true, fit = true, lastMove = performance.now();

/* ---- undo: every step is the drawing itself, as text ---- */
let past = [], future = [], now = '';
function commit(word) {
  clearTimeout(timer); const same = word === true && S.run; S.run = word === true;
  const t = encode(S.doc);
  if (t === now) return;
  mine();
  if (now && !same) past.push([now, S.at]); // a word being typed is one step
  if (past.length > 200) past.shift();
  future = []; now = t; keep(); ui(); touch();
}
// a drawing opened from a link is only kept once it is changed
const keep = () => { try { if (S.touched) localStorage.setItem('ahof-mat', S.mat[0]); if (!S.guest) localStorage.setItem('ahof', S.mat[0] + '|' + now); } catch { /* private window */ } };
const mine = () => { if (!S.guest) return; S.guest = false; if (location.hash) history.replaceState(null, '', location.pathname + location.search); };
function step(from, to) {
  if (hold) return;
  settle(); stop(); commit();
  if (!from.length) return;
  mine(); const [t, at] = from.pop(); to.push([now, at]);
  const was = S.at, old = B(); unsay(); now = t; S.doc = decode(t); S.at = Math.min(at, S.doc.boards.length - 1); S.sel = null;
  if (was === S.at && !calm.matches) {
    // what goes unravels, what comes weaves itself
    const id = (c) => JSON.stringify(c.nodes.map((n) => [n.p, n.d])), had = new Set(old.cords.map(id)), has = new Set(B().cords.map(id));
    S.ghosts = itemsOf(old).filter((i) => i.segs.length && i.c.style !== 'solid' && !has.has(id(i.c))).map((i) => ({ ...i, part: 1, ghost: true }));
    const back = B().cords.filter((c) => !had.has(id(c))); if (back.length) weaveIn(back, 0, 420, 60);
  }
  S.soft = fit = true; keep(); ui(); touch();
}
const touch = () => { dirty = geo = true; };

/* ---- fitting the board into the free part of the window ---- */
/* the free rectangle: [top, right, bottom, left] taken by the interface */
function margins(w, h, sheet) {
  if (app.classList.contains('writing')) return [72, 18, Math.max(0, innerHeight - (window.visualViewport?.height || innerHeight)) + 16, 18];
  if (app.classList.contains('bare')) return [h * 0.05, w * 0.05, h * 0.05, w * 0.05];
  if (innerHeight < 520 && w > innerHeight) return [10, app.classList.contains('editing') ? (w < 740 ? 256 : 316) : 190, 34, app.classList.contains('editing') ? 190 : 190];
  if (small()) return sheet ? [54, 18, 8, 18] : [58, 18, S.doc && S.doc.boards.length > 1 ? 250 : 196, 18];
  const side = w >= 1700 ? 330 : 264;
  const wide = w >= 2200 ? 420 : side;
  return [80, wide, 100, w >= 1200 ? wide : Math.max(150, w * 0.15)]; // even on both sides, so the board sits in the middle of the page
}
function bounds(b = B(), doc = S.doc) {
  const { cols, rows, crop } = doc, P = b.pegs;
  if (cols) return [0, 0, (cols - 1) * PITCH, (rows - 1) * PITCH];
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const g of P) { const e = crop ? g.r - b.r : 0; x0 = Math.min(x0, g.x - e); x1 = Math.max(x1, g.x + e); y0 = Math.min(y0, g.y - e); y1 = Math.max(y1, g.y + e); }
  return [x0, y0, x1, y1];
}
/* The sheet it is printed on: always 5 by 7, standing or lying, with air around the
   drawing. A poster brings its own, and runs off it. */
export function leaf(doc = S.doc) {
  if (doc.crop) { const [x, y, w, h = w * 1.4] = doc.crop; return [x, y, w, h]; }
  const E = doc.boards.map((b) => extent(b, doc)), [x0, y0, x1, y1] = [0, 1, 2, 3].map((i) => Math[i < 2 ? 'min' : 'max'](...E.map((e) => e[i]))), w = x1 - x0, h = y1 - y0, m = Math.max(w, h) * 0.07, r = w > h ? 1.4 : 1 / 1.4, W = Math.max(w + 2 * m, (h + 2 * m) * r);
  return [(x0 + x1 - W) / 2, (y0 + y1 - W / r) / 2, W, W / r];
}
function frameView() {
  const tight = small() && !(innerHeight < 520 && innerWidth > innerHeight), sheet = tight && app.classList.contains('editing');
  const w = innerWidth, h = Math.round(innerHeight * (sheet ? 0.46 : 1));
  pc.style.height = sc.style.height = oc.style.height = h + 'px';
  dpr = Math.min(2, devicePixelRatio || 1);
  if (S.wall) { const b = $('#bar').getBoundingClientRect(), wide = innerWidth > innerHeight, W = wide ? innerWidth - b.width : innerWidth, H = wide ? innerHeight : Math.round(innerHeight - b.height); sc.style.width = W + 'px'; sc.style.height = H + 'px'; stage.resize(W, H, dpr); const [x0, y0, x1, y1] = extent(); Object.assign(view, { w: W, h: H, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 }); view.base = null; return; }
  if (pc.width !== Math.round(w * dpr) || pc.height !== Math.round(h * dpr)) { oc.width = pc.width = Math.round(w * dpr); oc.height = pc.height = Math.round(h * dpr); if (stage) stage.resize(w, h, dpr); }
  const pad = margins(w, h, sheet); if (small()) { const c = getComputedStyle($('#insets')); pad[0] += parseFloat(c.paddingTop) || 0; if (!sheet) pad[2] += parseFloat(c.paddingBottom) || 0; }
  const was = S.soft && view.base ? { ...view } : null; S.soft = false;
  const [lx, ly, lw, lh] = leaf(), [x0, y0, x1, y1] = [lx, ly, lx + lw, ly + lh], aw = Math.max(40, w - pad[1] - pad[3]), ah = Math.max(40, h - pad[0] - pad[2]);
  const k = Math.min(aw / (x1 - x0), ah / (y1 - y0), 2.1);
  view.area = [pad[3], pad[0], aw, ah];
  Object.assign(view, { w, h, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, k, ox: pad[3] + aw / 2, oy: pad[0] + ah / 2 });
  view.base = { k: view.k, ox: view.ox, oy: view.oy }; view.solid = null;
  // while you write, the board grows under a camera that glides after it
  if (was) {
    const dx = view.cx - was.cx, dy = view.cy - was.cy, a = { k: was.k, ox: was.ox + dx * was.k, oy: was.oy + dy * was.k }, b = view.base, t0 = performance.now();
    view.slid = [dx, dy]; Object.assign(view, a);
    S.tasks.push(() => { if (b !== view.base) return false; const u = calm.matches ? 1 : Math.min(1, (performance.now() - t0) / 420), e = 1 - (1 - u) ** 3; for (const k of ['k', 'ox', 'oy']) view[k] = a[k] + (b[k] - a[k]) * e; touch(); return u < 1; });
  } else view.slid = null;
  zoomed();
}
/* pinch, wheel and two-finger pan sit on top of the fitted view */
function zoomed() {
  const b = view.base; if (!b) return;
  look.zoom = Math.max(0.9, Math.min(4, look.zoom)); if (look.zoom <= 1) look.dx = look.dy = 0; $('#fit').hidden = look.zoom < 1.02;
  const lim = Math.max(0, look.zoom - 1) * 0.6; look.dx = Math.max(-view.w * lim, Math.min(view.w * lim, look.dx)); look.dy = Math.max(-view.h * lim, Math.min(view.h * lim, look.dy));
  view.k = b.k * look.zoom; const [ax, ay, aw, ah] = view.area, mx = ax + aw / 2, my = ay + ah / 2;
  view.ox = mx + (b.ox - mx) * look.zoom + look.dx; view.oy = my + (b.oy - my) * look.zoom + look.dy; dirty = true;
}
function zoomAt(f, x, y) {
  homing++;
  const z = Math.max(pinch ? 0.9 : 1, Math.min(4, look.zoom * f)), g = z / look.zoom, [ax, ay, aw, ah] = view.area, mx = ax + aw / 2, my = ay + ah / 2;
  look.dx = (x - mx) * (1 - g) + look.dx * g; look.dy = (y - my) * (1 - g) + look.dy * g; look.zoom = z; zoomed();
}
/* the board with its cords and echoes: what has to fit */
function extent(b = B(), doc = S.doc) {
  let wide = 24, echo = 0; for (const c of b.cords) { if (c.style !== 'solid') wide = Math.max(wide, c.w); echo = Math.max(echo, c.echo); }
  const [x0, y0, x1, y1] = bounds(b, doc), m = b.r + wide / 2 + 6; return [x0 - m - echo * 11, y0 - m, x1 + m, y1 + m + echo * 13];
}
/* the standing board, seen from where it is now, fills the same rectangle */
function fit3d(tilt) {
  const e = extent(), key = [tilt.map((v) => v.toFixed(3)), stage.max | 0, e].join();
  if (view.solid && view.solid.key === key) return view.solid;
  Object.assign(stage.view, { w: view.w, h: view.h, cx: view.cx, cy: view.cy });
  return (view.solid = { ...stage.fit(tilt, view.base, view.area, e, 2.1), key });
}
/* A pile that grows taller changes the fit. Never under the hand: the view waits, then glides. */
let cam = null;
function glide(tilt, dt) {
  const q = fit3d(tilt), why = tilt.map((v) => v.toFixed(3)).join();
  if (cam && view.slid) { cam.ox += view.slid[0] * cam.k; cam.oy += view.slid[1] * cam.k; cam.base = view.base; view.slid = null; }
  if (!cam || cam.base !== view.base || cam.why !== why || calm.matches) return (cam = { k: q.k, ox: q.ox, oy: q.oy, base: view.base, why });
  if (hold) return cam;
  const far = Math.max(Math.abs(q.k - cam.k) * 600, Math.abs(q.ox - cam.ox), Math.abs(q.oy - cam.oy)), f = far < 0.05 ? 1 : 1 - Math.exp(-dt * 7);
  for (const k of ['k', 'ox', 'oy']) cam[k] += (q[k] - cam[k]) * f;
  cam.going = f < 1; return cam;
}
const flatAt = (x, y) => ({ x: (x - view.ox) / view.k + view.cx, y: (y - view.oy) / view.k + view.cy });
const toBoard = (x, y) => { const p = look.rise > 0.04 && stage && stage.pick(x, y, hold ? hold.z : (stage.top || 0) * 0.55); return p && Number.isFinite(p.x + p.y) ? p : flatAt(x, y); };
const toScreen = (x, y, z) => (look.rise > 0.04 && stage ? stage.project(x, y, z ?? (stage.top || 0)) : [(x - view.cx) * view.k + view.ox, (y - view.cy) * view.k + view.oy]);

/* ---- strings ---- */
const omega = (L) => Math.PI * 2 * (7 + 900 / (L + 60));
function kick(n, L, a, at = 0.5, dir = 1) {
  const v = n.v || (n.v = { x: 0, u: 0, y: 0, q: 0, L });
  v.L = L;
  a = Math.min(a, L * 0.09, 17);
  v.u += dir * a * Math.sin(Math.PI * at); v.q += dir * a * 0.45 * Math.sin(2 * Math.PI * at);
  const lim = Math.min(20, L * 0.11); v.u = Math.max(-lim, Math.min(lim, v.u));
  dirty = geo = true;
}
function ring(c, a = 8, loud = 0.5) {
  if (calm.matches) a = 0;
  if (!c.nodes.length || c.style === 'solid') return;
  const spans = band.outline(c.nodes, true, pegsOf(c)).filter((s) => s.t === 'L' && s.L > 12);
  spans.forEach((s, i) => kick(s.n, s.L, a * (0.5 + Math.random() * 0.5), 0.3 + Math.random() * 0.4, i % 2 ? 1 : -1));
  spans.sort((p, q) => q.L - p.L).slice(0, 3).forEach((s, i) => sound.pluck(s.L, loud * (1 - i * 0.2), pan((s.x0 + s.x1) / 2), S.mat, i * 0.045));
}
const pan = (x) => ((x - view.cx) * view.k) / (view.w / 2);
function vibrate(dt) {
  let any = false;
  for (const c of B().cords) for (const n of c.nodes) {
    const v = n.v; if (!v) continue;
    const w = omega(v.L);
    for (const [a, b, f, d] of [['x', 'u', w, 3.4], ['y', 'q', w * 2, 5.5]]) {
      const cs = Math.cos(f * dt), sn = Math.sin(f * dt), e = Math.exp(-d * dt), x = v[a], u = v[b];
      v[a] = (x * cs + u * sn) * e; v[b] = (u * cs - x * sn) * e;
    }
    if (Math.hypot(v.x, v.u) + Math.hypot(v.y, v.q) < 0.12) n.v = null; else any = true;
  }
  return any;
}
function tapString(p, slop) {
  const hit = cordAt(p, slop); if (!hit || !hit.n) return;
  const s = band.outline(hit.c.nodes, true, pegsOf(hit.c)).filter((q) => q.t === 'L' && q.L > 14).sort((a, b) => (b.n === hit.n) - (a.n === hit.n) || b.L - a.L)[0]; if (!s) return;
  kick(s.n, s.L, 11, 0.5, 1); sound.pluck(s.L, 0.55, pan(p.x), S.mat); touch();
}
const ampOf = (c) => { let a = 0; for (const n of c.nodes) if (n.v) a = Math.max(a, Math.hypot(n.v.x, n.v.u)); return a; };

/* the pointer went from p to q: whatever it crossed, it plucks */
function strum(p, q, t, gentle, speed) {
  const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
  if (!(d >= (gentle ? 7 : 0.5) && d < 600)) return;
  for (const c of B().cords) {
    if (c.hide || c.style === 'solid' || c.closed === false || c.busy || c.part !== undefined) continue;
    for (const s of band.outline(c.nodes, true, pegsOf(c))) {
      if (s.t !== 'L' || s.L < 14 || (s.n.p >= 0 && B().pegs[s.n.p].r === 1) || (s.n.hit && t - s.n.hit < 70)) continue;
      const ex = s.x1 - s.x0, ey = s.y1 - s.y0, D = dx * ey - dy * ex;
      if (Math.abs(D) < 1e-6) continue;
      const u = ((s.x0 - p.x) * ey - (s.y0 - p.y) * ex) / D, v = ((s.x0 - p.x) * dy - (s.y0 - p.y) * dx) / D;
      if (u < 0 || u > 1 || v < 0.02 || v > 0.98) continue;
      s.n.hit = t;
      const force = speed === undefined ? Math.min(1, d / 46) : 0.2 + 0.8 * Math.min(1, speed / 1.5), side = Math.sign(-Math.sin(s.th) * dx + Math.cos(s.th) * dy) || 1;
      kick(s.n, s.L, (4 + force * 15) * (gentle ? 0.35 : 1), v, side);
      sound.pluck(s.L, force * (gentle ? 0.5 : 1), pan(q.x), S.mat);
    }
  }
}

/* ---- finding things ---- */
function cordAt(p, slop) {
  const L = B().cords;
  for (let i = L.length - 1; i >= 0; i--) {
    const c = L[i]; if (c.hide || c.closed === false) continue;
    const inked = c.style === 'solid' || (c.style === 'shape' && S.mat === 'print'); let best = null, bd = (inked ? 0 : c.w / 2) + slop;
    for (const s of band.outline(c.nodes, true, pegsOf(c))) {
      if (s.t === 'L') {
        const ux = Math.cos(s.th), uy = Math.sin(s.th), a = Math.max(0, Math.min(s.L, (p.x - s.x0) * ux + (p.y - s.y0) * uy));
        const d = Math.hypot(p.x - s.x0 - ux * a, p.y - s.y0 - uy * a);
        if (d < bd) { bd = d; best = { c, n: s.n, on: 'L' }; }
      } else {
        const a = Math.atan2(p.y - s.y, p.x - s.x), dir = Math.sign(s.da), f = (((a - s.a0) * dir) % band.TAU + band.TAU) % band.TAU;
        const d = Math.abs(Math.hypot(p.x - s.x, p.y - s.y) - s.r);
        if (f <= Math.abs(s.da) && d < bd) { bd = d; best = { c, n: s.n, on: 'A', f }; }
      }
    }
    if (best) return best;
    if (inked) { const P = new Path2D(); const segs = band.outline(c.nodes, true, pegsOf(c)); if (segs.length) { trace(P, segs); px.setTransform(1, 0, 0, 1, 0, 0); if (px.isPointInPath(P, p.x, p.y)) return { c, n: null }; } }
  }
  return null;
}
/* on a poster only the pegs of the piece in hand count */
function pegAt(p, l = null) { const P = B().pegs; for (let i = 0; i < P.length; i++) if (!P[i].off && (l === null || P[i].l === l) && Math.hypot(p.x - P[i].x, p.y - P[i].y) < Math.max(14, P[i].r)) return i; return -1; }

/* ---- letting a cord go: it snaps tight over a few frames, then rings ---- */
function letGo(c, done, path) {
  c.busy = true;
  const b = B(), pegs = pegsOf(c, b);
  S.tasks.push((dt = 0.016) => {
    let more = true;
    for (let i = 0, n = Math.max(1, Math.round(dt * 540)); i < n && more; i++) more = band.releaseStep(c.nodes, pegs);
    touch();
    if (more && !calm.matches) return true;
    while (more) more = band.releaseStep(c.nodes, pegs);
    c.busy = false;
    // it went round nothing: hold on to the pegs it started and ended at
    if (!c.nodes.length && path && Math.max(...path.map((p) => Math.hypot(p.x - path[0].x, p.y - path[0].y))) > 60) rescue(c, path, pegs);
    if (c.neg && c.nodes.length && !cutsSomething(c, b)) { c.nodes = []; hint('nothing there to cut', 2600); }
    if (!c.nodes.length) { b.cords = b.cords.filter((q) => q !== c); if (path && !c.neg) hint('go round a peg', 2600); }
    else { ring(c, 17, 0.7); if (path) c.lit0 = performance.now(); }
    done && done();
    return false;
  });
}
function rescue(c, path, pegs) {
  const near = (p) => { let best = -1, d = 95; pegs.forEach((g, i) => { if (g.off) return; const e = Math.hypot(p.x - g.x, p.y - g.y); if (e < d) { d = e; best = i; } }); return best; };
  const far = path.reduce((m, p) => (Math.hypot(p.x - path[0].x, p.y - path[0].y) > Math.hypot(m.x - path[0].x, m.y - path[0].y) ? p : m));
  const a = near(path[0]), z = near(far), list = [a, z].filter((p) => p >= 0);
  if (list.length) c.nodes = band.around(list, pegs);
}
function cutsSomething(c, b) {
  const poly = band.outline(c.nodes, true, pegsOf(c, b)), i = b.cords.indexOf(c), P = new Path2D(); trace(P, poly);
  px.setTransform(1, 0, 0, 1, 0, 0);
  return b.cords.slice(0, i).some((q) => {
    const segs = band.outline(q.nodes, true, pegsOf(q, b)); if (q.neg || !segs.length) return false;
    const Q = new Path2D(); trace(Q, segs);
    const pts = (L) => L.flatMap((s) => (s.t === 'L' ? [0.2, 0.5, 0.8].map((t) => [s.x0 + (s.x1 - s.x0) * t, s.y0 + (s.y1 - s.y0) * t]) : [[s.x + s.r * Math.cos(s.a0 + s.da / 2), s.y + s.r * Math.sin(s.a0 + s.da / 2)]]));
    return pts(segs).some(([x, y]) => px.isPointInPath(P, x, y)) || (q.style === 'solid' && pts(poly).some(([x, y]) => px.isPointInPath(Q, x, y)));
  });
}
const trace = (P, segs) => { segs.forEach((s) => { if (s.t === 'A') P.arc(s.x, s.y, s.r, s.a0, s.a0 + s.da, s.da < 0); else { P.lineTo(s.x0, s.y0); P.lineTo(s.x1, s.y1); } }); P.closePath(); };
/* finish anything still moving, at once */
function settle() {
  if (S.live) { const c = S.live; S.live = null; if (c.closed === false) B().cords = B().cords.filter((q) => q !== c); }
  S.rush = true; for (let g = 0; S.tasks.length && g < 5000; g++) { const run = S.tasks; S.tasks = []; const keepers = run.filter((t) => t()); S.tasks = [...keepers, ...S.tasks]; }
  S.rush = false; S.ghosts = [];
  for (const b of S.doc.boards) for (const c of b.cords) c.part = undefined;
}

/* ---- pointer ---- */
let hold = null, prev = null;
const at = (e) => ({ sx: e.clientX, sy: e.clientY, ...toBoard(e.clientX, e.clientY) });

const fingers = new Map(); let pinch = null, tap = 0;
const spread = () => { const [a, b] = [...fingers.values()]; return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 }; };
const paperHit = (p) => { const [x0, y0, x1, y1] = bounds(), m = 92; return p.x < x0 - m || p.y < y0 - m || p.x > x1 + m || p.y > y1 + m; };

pc.addEventListener('pointerdown', (e) => {
  if (e.button > 0 && e.button !== 2) return;
  if (e.pointerType === 'touch' && (e.width > 48 || e.height > 48)) return; // a palm, not a finger
  // a stroke under way is left alone, unless it has barely begun: then this is a pinch
  if (hold && hold.far && hold.kind !== 'orbit' && !(hold.run < 24 && !S.hot.size && performance.now() - hold.t < 350)) return;
  closePops(); hands(); homing++; S.key = null; S.path = [];
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (fingers.size > 1) { cancel(); pinch = fingers.size === 2 ? spread() : null; return; }
  stop();
  const p = at(e); prev = p; lastMove = performance.now();
  try { pc.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
  hold = { z: ((stage && stage.top) || 0) * 0.55, id: e.pointerId, p, x: e.clientX, y: e.clientY, far: false, run: 0, touch: e.pointerType === 'touch', pen: [e.clientX, e.clientY], t: performance.now(), b: B() };
  if (e.button === 2 || (look.rise > 0.5 && S.tool !== 'pluck' && paperHit(p))) { hold.kind = 'orbit'; if (S.tool === 'move') pick(null); return; }
  if (S.sel && grip && Math.hypot(e.clientX - grip[0], e.clientY - grip[1]) < (hold.touch ? 28 : 16)) { const G = pegsIn(S.sel), c = middle(G); hold.kind = 'size'; hold.g0 = G.map((g) => ({ g, x: g.x - c[0], y: g.y - c[1], r: g.r })); hold.mid = c; hold.from = [p.x - c[0], p.y - c[1]]; app.classList.add('held'); return; }
  if (S.tool === 'draw') {
    settle(); hold.path = [p]; if (S.sel) pick(null);
    // never start exactly on a peg's centre: the side would be a coin toss
    const g = pegAt(p); let s = { x: p.x, y: p.y };
    if (g >= 0) { const q = B().pegs[g], d = Math.hypot(p.x - q.x, p.y - q.y), m = q.r * 0.3; if (d < m) s = d < 0.5 ? { x: q.x - m, y: q.y - m * 0.2 } : { x: q.x + ((p.x - q.x) / d) * m, y: q.y + ((p.y - q.y) / d) * m }; }
    const a = band.node(-1, 1, 0, s.x, s.y), b = band.node(-1, 1, 0, s.x + 0.01, s.y);
    const c = cord([a, b], { ...S.next }); if (c.neg || c.style === 'shape') c.style = 'solid'; if (c.flip && !S.doc.crop) c.flip = undefined;
    c.closed = false; hold.kind = 'draw'; hold.c = c; hold.end = b; S.live = c;
  } else if (S.tool === 'move') {
    const slop = e.pointerType === 'mouse' ? 4 / view.k : 12 / view.k;
    const type = S.doc.crop && S.mat === 'print', hit = cordAt(p, type ? slop / 2 : slop), g = type ? (hit ? pegAt(p, hit.c.l) : -1) : pegAt(p);
    const deep = g >= 0 && Math.hypot(p.x - B().pegs[g].x, p.y - B().pegs[g].y) < B().pegs[g].r * (type ? 0.36 : 0.62), alone = hit && hit.c.nodes.length < 2;
    if (type && hit && hit.c.l !== undefined && (alone || (!deep && !hit.n))) { hold.kind = 'letter'; hold.l = hit.c.l; hold.c0 = hit.c; } // take hold of the ink: the whole letter comes along
    else if (type && g < 0 && !hit) { hold.kind = 'orbit'; pick(null); }
    else if (g >= 0 && (deep || !hit || !hit.n)) { hold.kind = 'peg'; hold.g = g; hold.dx = B().pegs[g].x - p.x; hold.dy = B().pegs[g].y - p.y; S.hot.add(g); hold.also = hit; }
    else if (hit) { hold.kind = 'cord'; hold.hit = hit; pick(hit.c); }
    else { hold.kind = 'orbit'; pick(null); }
  } else hold.kind = 'pluck';
  app.classList.add('held');
  touch();
});

pc.addEventListener('pointermove', (e) => {
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch && fingers.size === 2) {
    const q = spread(); zoomAt(q.d / pinch.d, q.x, q.y);
    if (look.rise > 0.5 && look.zoom < 1.05) turnBy(q.x - pinch.x, q.y - pinch.y); else { look.dx += q.x - pinch.x; look.dy += q.y - pinch.y; zoomed(); }
    pinch = q; lastMove = performance.now(); return;
  }
  lastMove = performance.now(); S.pen = e.pointerType === 'mouse' && (e.clientX || e.clientY) ? [e.clientX, e.clientY] : null; dirty = true;
  look.tx = (e.clientX / view.w - 0.5) * 2; look.ty = (e.clientY / view.h - 0.5) * 2;
  if (!hold) {
    if (e.pointerType === 'mouse') { const p = at(e); if (prev) strum(prev, p, lastMove, S.tool !== 'pluck'); prev = p; }
    dirty = true; return;
  }
  if (e.pointerId !== hold.id) return;
  hold.run = Math.max(hold.run, Math.hypot(e.clientX - hold.x, e.clientY - hold.y)); hold.pen = [e.clientX, e.clientY];
  if (!hold.far && hold.run > 5) { hold.far = true; hold.t1 = performance.now(); }
  const list = e.getCoalescedEvents ? e.getCoalescedEvents() : []; if (!list.length) list.push(e);
  if (hold.kind === 'orbit') {
    if (look.rise > 0.5) { turnBy(e.clientX - prev.sx, e.clientY - prev.sy); const gone = Math.max(4, e.timeStamp - (hold.at || e.timeStamp - 16)), f = Math.min(1, gone / 50); hold.at = e.timeStamp; hold.v = [(e.clientX - prev.sx) / gone, (e.clientY - prev.sy) / gone].map((v, i) => (hold.v ? hold.v[i] : v) * (1 - f) + v * f); } else if (look.zoom > 1) { look.dx += e.clientX - prev.sx; look.dy += e.clientY - prev.sy; zoomed(); }
    prev = { sx: e.clientX, sy: e.clientY }; dirty = true; return;
  }
  for (const q of list) {
    const p = at(q);
    if (hold.kind === 'draw' && hold.far) {
      const c = hold.c; if (!B().cords.includes(c)) { B().cords.push(c); hint(''); }
      hold.path.push(p); const n = c.nodes.length; band.moveFree(c.nodes, false, hold.end, p.x, p.y, B().pegs);
      const hot = new Set(c.nodes.filter((k) => k.p >= 0).map((k) => k.p)), P = B().pegs, t = performance.now();
      // every peg it catches answers: a ring, a tick, and the note of the span it just made
      for (const i of hot) if (!S.hot.has(i)) { S.rings.push({ g: P[i], t }); if (hold.touch) navigator.vibrate?.(8); const g = hold.last ?? P[i]; sound.pluck(Math.max(60, Math.hypot(g.x - P[i].x, g.y - P[i].y)), c.nodes.length > n ? 0.3 : 0.15, pan(p.x), S.mat); hold.last = P[i]; }
      S.hot = hot; touch();
    } else if (hold.kind === 'size' && hold.far) { resize(hold, p); touch();
    } else if (hold.kind === 'letter' && hold.far) { const [X, Y, w, h] = leaf(), G = pegsIn(hold.c0), c = middle(G), f = hold.free || (hold.free = [...c]); f[0] += p.x - prev.x; f[1] += p.y - prev.y;
      const to = snapped(hold.c0, G, [Math.max(X, Math.min(X + w, f[0])), Math.max(Y, Math.min(Y + h, f[1]))]), dx = to[0] - c[0], dy = to[1] - c[1]; for (const g of G) { g.x += dx; g.y += dy; } touch();
    } else if (hold.kind === 'peg' && hold.far) { movePeg(hold.g, p.x + hold.dx, p.y + hold.dy); touch(); }
    else if (hold.kind === 'cord' && hold.far) {
      if (!hold.f) grab(p);
      if (hold.f) { band.moveFree(hold.hit.c.nodes, true, hold.f, p.x, p.y, pegsOf(hold.hit.c)); touch(); }
    } else if (hold.kind === 'pluck') { const gap = Math.max(1, q.timeStamp - (hold.at ?? q.timeStamp - 8)), v = Math.hypot(p.sx - prev.sx, p.sy - prev.sy) / gap, f = 1 - Math.exp(-gap / 30); hold.at = q.timeStamp; hold.speed = (hold.speed ?? v) * (1 - f) + v * f; strum(prev, p, performance.now(), false, hold.speed); }
    prev = p;
  }
});

/* past the end it gives a little, and comes back when let go */
const TURN = { spin: 1.1, lean: 0.5 };
function turnBy(dx, dy) { for (const [k, d] of [['spin', dx * 0.004], ['lean', -dy * 0.003]]) { const out = Math.abs(look[k]) > TURN[k] && Math.sign(d) === Math.sign(look[k]); look[k] += d * (out ? 0.3 : 1); } dirty = true; }
/* let go while turning: it carries on a little, like a thing with weight */
function coast([vx, vy] = [0, 0]) {
  const id = ++homing, v = { spin: Math.max(-3, Math.min(3, vx * 4)), lean: Math.max(-2, Math.min(2, -vy * 3)) };
  S.tasks.push((dt = 0.016) => {
    if (id !== homing || S.rush) { for (const k in TURN) look[k] = Math.max(-TURN[k], Math.min(TURN[k], look[k])); return false; }
    let more = false;
    for (const k in TURN) {
      const lim = Math.max(-TURN[k], Math.min(TURN[k], look[k])), out = look[k] - lim; if (!calm.matches) look[k] += v[k] * dt; v[k] *= Math.exp(-dt / (out ? 0.05 : 0.26));
      if (out) look[k] -= out * (1 - Math.exp(-dt * 12)); if (calm.matches && out) look[k] = lim;
      if (Math.abs(v[k]) > 0.02 || Math.abs(out) > 0.002) more = true; else look[k] = out ? lim : look[k];
    }
    dirty = true; return more;
  });
}
/* back to the view it started with */
let homing = 0;
function straighten(zoom) { const a = { ...look }, t0 = performance.now(), id = ++homing; S.tasks.push(() => { if (id !== homing) return false; const u = calm.matches ? 1 : Math.min(1, (performance.now() - t0) / 420), e = 1 - (1 - u) ** 3; for (const k of zoom === true ? ['dx', 'dy'] : ['spin', 'lean', 'dx', 'dy']) look[k] = a[k] * (1 - e); look.zoom = 1 + (a.zoom - 1) * (1 - e); zoomed(); return u < 1; }); }

function grab(p) {
  const { c, n, on, f } = hold.hit; if (!n || c.busy) { hold.hit.n = null; return; }
  for (const k of c.nodes) k.v = null;
  const i = c.nodes.indexOf(n); if (i < 0) return;
  const q = band.node(-1, 1, 0, p.x, p.y);
  if (on === 'L') c.nodes.splice(i + 1, 0, q);
  else {
    // split the contact at the point that was picked up
    const rest = band.node(n.p, n.d, Math.max(0, n.s - f)); n.s = f;
    const g = B().pegs[n.p], a = Math.atan2(p.y - g.y, p.x - g.x); q.x = g.x + g.r * 1.01 * Math.cos(a); q.y = g.y + g.r * 1.01 * Math.sin(a);
    c.nodes.splice(i + 1, 0, q, rest);
  }
  hold.f = q; band.solve(c.nodes, true, pegsOf(c));
}

/* a piece is its pegs: move them all and it has moved, spread them and it has grown */
let grip = null;
const pegsIn = (c) => B().pegs.filter((g) => g.l === c.l && !g.off), middle = (G) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const g of G) { x0 = Math.min(x0, g.x - g.r); x1 = Math.max(x1, g.x + g.r); y0 = Math.min(y0, g.y - g.r); y1 = Math.max(y1, g.y + g.r); } return [(x0 + x1) / 2, (y0 + y1) / 2]; };
const boxIn = (G) => [Math.min(...G.map((g) => g.x - rim(g))), Math.min(...G.map((g) => g.y - rim(g))), Math.max(...G.map((g) => g.x + rim(g))), Math.max(...G.map((g) => g.y + rim(g)))], rim = (g) => (g.r < 1.5 ? 0 : g.r);
/* the lines a piece likes to stop on: the edges and the middle of the sheet, and of the other pieces */
function rails(c) {
  const [X, Y, w, h] = leaf(), at = [[X, X + w / 2, X + w], [Y, Y + h / 2, Y + h]];
  for (const l of new Set(B().cords.map((q) => q.l))) if (l !== undefined && l !== c.l) { const G = B().pegs.filter((g) => g.l === l && !g.off); if (!G.length) continue; const b = boxIn(G); at[0].push(b[0], (b[0] + b[2]) / 2, b[2]); at[1].push(b[1], (b[1] + b[3]) / 2, b[3]); }
  return at;
}
function snapped(c, G, to) {
  const at = rails(c), b = boxIn(G), m = middle(G), near = 7 / view.k; S.snap = [null, null];
  return to.map((v, i) => { let best = near, d = 0; for (const e of [(b[i] + b[i + 2]) / 2, b[i], b[i + 2]]) for (const q of at[i]) { const o = q - (e - m[i] + v); if (Math.abs(o) < best - 0.01) { best = Math.abs(o); d = o; S.snap[i] = q; } } return v + d; });
}
function resize(h, p) {
  const far = Math.max(...h.g0.map((q) => Math.hypot(q.x, q.y) + q.r)), was = Math.hypot(...h.from) || 1; let k = Math.hypot(p.x - h.mid[0], p.y - h.mid[1]) / was, a = Math.atan2(p.y - h.mid[1], p.x - h.mid[0]) - Math.atan2(h.from[1], h.from[0]);
  k = Math.max(26 / far, Math.min(1500 / far, k)); const step = Math.PI / 12, near = Math.round(a / step) * step; if (Math.abs(a - near) < 0.06) a = near; // it likes to stop every fifteen degrees
  shapeTo(h.g0, h.mid, k, a); S.snap = [null, null];
  // an edge that nearly touches something, touches it
  const c = S.sel, at = rails(c), b = boxIn(pegsIn(c)); let best = 7 / view.k, to = 1, on = null;
  for (const i of [0, 1]) for (const e of [b[i], b[i + 2]]) for (const q of at[i]) { const o = Math.abs(q - e), n = (q - h.mid[i]) / (e - h.mid[i]); if (o < best && n > 0.5 && n < 2) { best = o; to = n; on = [i, q]; } }
  if (on) { shapeTo(h.g0, h.mid, k * to, a); S.snap[on[0]] = on[1]; }
}
function shapeTo(G, [mx, my], k, a) {
  const c = Math.cos(a), s = Math.sin(a); for (const q of G) { q.g.x = mx + (q.x * c - q.y * s) * k; q.g.y = my + (q.x * s + q.y * c) * k; if (q.r > 1.5) q.g.r = Math.max(2, q.r * k); }
  for (const l of new Set(G.map((q) => q.g.l))) for (const q of B().cords) if (q.l === l) band.solve(q.nodes, true, pegsOf(q));
}
function turnPiece(by = Math.PI / 4) {
  const c = S.sel; if (!c || c.l === undefined) return; settle(); const G = pegsIn(c), m = middle(G), g0 = G.map((g) => ({ g, x: g.x - m[0], y: g.y - m[1], r: g.r })), t0 = performance.now();
  S.tasks.push(() => { const u = S.rush || calm.matches ? 1 : Math.min(1, (performance.now() - t0) / 260); shapeTo(g0, m, 1, by * (1 - (1 - u) ** 3)); touch(); if (u < 1) return true; commit(); return false; });
}
/* a new piece on the sheet. A drawing without a sheet of its own gets one. */
function addPiece(kind, at) {
  settle(); stop(); if (S.word) unsay(); if (S.mat !== 'print') setMat('print'); if (!S.doc.crop) S.doc.crop = leaf();
  const [X, Y, w, h] = leaf(), k = w / 1000, n = S.next, dark = INK[S.doc.sheet], near = at || [X + w / 2 + (Math.random() - 0.5) * 120 * k, Y + h / 2 + (Math.random() - 0.5) * 160 * k];
  const c = place(B(), kind, near[0], near[1], { disc: 190, half: 250, quarter: 340, leaf: 270, wedge: 210, block: 170, bar: 260 }[kind] * k, 0, { ink: n.ink, ...(n.flip ? { flip: true } : n.neg ? { neg: true } : {}), ...(n.style === 'ripple' ? { style: 'ripple', w: 24 } : {}) });
  setHand('move'); S.tool = 'move'; S.p = null; pick(c); if (!at) { c.part = calm.matches ? undefined : 0; c.born = performance.now(); c.each = 900; c.even = true; if (!calm.matches) watch([c]); commit(); } touch(); return c;
}

function movePeg(i, x, y) {
  const P = B().pegs, g = P[i], [x0, y0, x1, y1] = bounds(), out = S.doc.cols ? 45 : 200;
  x = Math.max(x0 - out, Math.min(x1 + out, x)); y = Math.max(y0 - out, Math.min(y1 + out, y));
  for (let guard = 0; guard < 400; guard++) {
    const dx = x - g.x, dy = y - g.y, L = Math.hypot(dx, dy); if (L < 0.05) break;
    const k = Math.min(1, 3 / L); let nx = g.x + dx * k, ny = g.y + dy * k;
    for (let r = 0; r < 3; r++) P.forEach((q, j) => { if (j === i || q.off || q.l !== g.l) return; const ex = nx - q.x, ey = ny - q.y, D = Math.hypot(ex, ey) || 1, m = q.r + g.r + 5; if (D < m) { nx = q.x + (ex / D) * m; ny = q.y + (ey / D) * m; } });
    if (Math.hypot(nx - g.x, ny - g.y) < 0.02) break;
    if (P.some((q, j) => j !== i && !q.off && q.l === g.l && Math.hypot(nx - q.x, ny - q.y) < q.r + g.r + 3)) break;
    g.x = nx; g.y = ny;
    for (const c of B().cords) if (c.l === undefined || c.l === g.l) band.solve(c.nodes, c.closed !== false, pegsOf(c));
    if (k === 1) break;
  }
}

function lift(e) { fingers.delete(e.pointerId); if (fingers.size < 2) { if (pinch && look.zoom < 1) straighten(true); pinch = null; } }
function release(e) {
  lift(e);
  if (!hold || e.pointerId !== hold.id) return;
  const h = hold; hold = null; S.snap = null; app.classList.remove('held'); S.hot = new Set();
  if (!h.far && e.type === 'pointerup') { const t = performance.now(); if (t - tap < 320 && (h.kind === 'orbit' || (paperHit(h.p) && look.zoom > 1))) straighten(); tap = t; }
  if (S.want) { const m = S.want; S.want = null; setMat(m); }
  if (h.kind === 'orbit' && h.far && look.rise > 0.5) coast(performance.now() - lastMove < 90 ? h.v : undefined);
  if (h.kind === 'pluck' && !h.far && e.type === 'pointerup') tapString(h.p, 14 / view.k);
  if (h.kind === 'draw') {
    const c = h.c; S.live = null;
    if (!h.far) { const hit = cordAt(h.p, 6 / view.k); pick(hit && hit.c); if (hit) ring(hit.c, 6, 0.4); touch(); return; }
    c.busy = true;
    // the loose end runs home, then the whole cord snaps tight
    const a = c.nodes[0], b = h.end;
    S.tasks.push((dt = 0.016) => {
      const d = Math.hypot(a.x - b.x, a.y - b.y), s = Math.max(1560 * dt, d * (1 - Math.exp(-dt * 17))); touch();
      if (d > s) { band.moveFree(c.nodes, false, b, b.x + ((a.x - b.x) / d) * s, b.y + ((a.y - b.y) / d) * s, B().pegs); return true; }
      band.close(c.nodes, B().pegs); c.closed = undefined;
      letGo(c, commit, h.path); return false;
    });
  } else if (h.kind === 'size') { if (h.far) commit();
  } else if (h.kind === 'letter') {
    pick(h.c0); if (h.far) commit();
  } else if (h.kind === 'peg') {
    if (h.far) { for (const c of B().cords) if (c.nodes.some((n) => n.p === h.g)) ring(c, 7, 0.4); commit(); }
    else { pick(h.also && h.also.c); }
  } else if (h.kind === 'cord') {
    if (h.f) letGo(h.hit.c, commit); else ring(h.hit.c, 6, 0.4);
  }
  touch();
}
function cancel() {
  if (!hold) return;
  const h = hold; hold = null; S.hot = new Set(); app.classList.remove('held');
  S.live = null; S.want = null;
  // put everything back as it was
  if (h.far && (h.kind === 'draw' || h.kind === 'cord' || h.kind === 'peg' || h.kind === 'letter' || h.kind === 'size')) { const at = S.at; S.doc = decode(now); S.at = Math.min(at, S.doc.boards.length - 1); S.sel = null; ui(); }
  touch();
}
pc.addEventListener('pointerup', release);
// the phone took the touch away: what was already round a peg counts
pc.addEventListener('pointercancel', (e) => { if (hold && e.pointerId === hold.id && hold.far && (hold.kind !== 'draw' || S.hot.size)) return release(e); lift(e); if (hold && e.pointerId === hold.id) cancel(); });
pc.addEventListener('pointerleave', () => { if (!hold) prev = null; });
pc.addEventListener('pointerleave', () => { S.pen = null; dirty = true; });
pc.addEventListener('contextmenu', (e) => e.preventDefault());
pc.addEventListener('wheel', (e) => {
  const pinching = e.ctrlKey || e.metaKey; if (embed && !pinching) return; // inside another page, that page scrolls
  e.preventDefault(); hands(); lastMove = performance.now();
  if (!pinching && look.zoom > 1 && Math.abs(e.deltaX) > Math.abs(e.deltaY)) { look.dx -= e.deltaX; look.dy -= e.deltaY; return zoomed(); }
  zoomAt(Math.exp(-e.deltaY * (pinching ? 0.01 : 0.0016)), e.clientX, e.clientY);
}, { passive: false });
/* the 3d can be taken away at any time (a sleeping phone): go flat, and build it again when asked */
sc.addEventListener('webglcontextlost', lost);
function lost(e) {
  e.preventDefault(); if (!stage) return; takeDown();
  stage = stageLoading = null; const fresh = sc.cloneNode(); sc.replaceWith(fresh); sc = fresh; sc.addEventListener('webglcontextlost', lost);
  look.rise = look.lit = go.rise.b = go.lit.b = 0; if (S.mat !== 'print') { setMat('print'); hint('the 3d fell asleep. press cord to wake it', 5000); }
}

pc.addEventListener('dblclick', (e) => {
  if (S.tool !== 'move') return;
  const p = at(e), g = pegAt(p), P = B().pegs, [x0, y0, x1, y1] = bounds(); settle();
  if (g < 0 && S.doc.cols && (p.x < x0 - 55 || p.y < y0 - 55 || p.x > x1 + 55 || p.y > y1 + 55)) return;
  if (g >= 0) {
    if (P.filter((q) => !q.off).length < 3) return;
    const hit = B().cords.filter((c) => c.nodes.some((n) => n.p === g));
    for (const c of hit) band.loosen(c.nodes, g, pegsOf(c));
    P[g].off = true;
    let left = hit.length; if (!left) commit(); else hit.forEach((c) => letGo(c, () => --left || commit()));
  } else if (!cordAt(p, 4 / view.k)) {
    let r = B().r; for (const q of P) if (!q.off) r = Math.min(r, Math.hypot(p.x - q.x, p.y - q.y) - q.r - 5);
    if (r < 6) return;
    const back = P.findIndex((q) => q.off && Math.hypot(p.x - q.x, p.y - q.y) < 45);
    if (back >= 0) { P[back].off = undefined; P[back].r = r; P[back].x = p.x; P[back].y = p.y; } else P.push({ x: Math.round(p.x), y: Math.round(p.y), r: Math.round(r * 10) / 10 });
    for (const c of B().cords) band.solve(c.nodes, true, pegsOf(c));
    commit();
  }
  touch();
});

/* ---- bringing in a whole new drawing: the old one unravels, the new one weaves itself ---- */
function enter(doc, auto) { if (S.next.style === 'line' && arguments[0].crop) S.next.style = 'solid';
  unsay();
  hint(''); if (S.doc) { settle(); stop(); }
  if (doc.crop && S.doc && S.mat === 'print') turnSheet();
  else if (S.doc && !calm.matches) S.ghosts = itemsOf(B()).filter((i) => i.segs.length && i.c.style !== 'solid').map((i) => ({ ...i, part: 1, ghost: true }));
  S.doc = doc; S.at = 0; S.sel = null; fit = true; look.zoom = 1;
  if (doc.crop) { setHand('move'); if (S.mat === 'print') return ink(); } else if (S.tool === 'move' && !S.chose) setHand('draw');
  weaveIn();
  if (auto && doc.boards.length > 1 && !calm.matches) S.later = setTimeout(play, 1500);
}
const setHand = (t) => { if (!S.chose) { S.tool = t; S.sel = null; } };
/* a new sheet slides over the old one, blank */
function turnSheet() {
  if (calm.matches || look.rise > 0 || !view.base) return;
  const c = S.under || document.createElement('canvas'); c.width = pc.width; c.height = pc.height; c.getContext('2d').drawImage(pc, 0, 0); S.under = c; look.slide = 1; const t0 = performance.now();
  S.tasks.push(() => { const u = S.rush ? 1 : Math.min(1, (performance.now() - t0) / 380); look.slide = (1 - u) ** 3; touch(); if (u < 1) return true; S.under = null; return false; });
}
/* how fast: one shape at a time, and never a long wait */
const pace = (n, slow) => (slow ? { each: 1500, gap: Math.min(900, 9000 / n) } : { each: 1000, gap: Math.min(420, 1500 / n) });
function ink(slow, wait = S.under ? 330 : 420) {
  const L = B().cords, { each, gap } = pace(L.length, slow); if (calm.matches && !slow) return touch();
  const t0 = performance.now() + wait; L.forEach((c, i) => { c.part = 0; c.born = t0 + i * gap; c.each = each; c.even = true; }); watch(L);
}
/* the poster on screen, made again, slowly enough to follow */
function remake() { settle(); stop(); pick(null); if (S.mat !== 'print') { setMat('print'); setTimeout(() => ink(true), 950); } else ink(true, 200); }
function weaveIn(list = B().cords, wait = 120, each = Math.min(1150, 600 + list.length * 90), gap = 190) {
  if (calm.matches) return touch();
  const t0 = performance.now() + wait; list.forEach((c, i) => { c.part = 0; c.born = t0 + i * gap; c.each = each; c.even = false; }); watch(list);
}
function watch(list) {
  S.tasks.push(() => {
    const t = performance.now(); let more = false;
    for (const c of list) {
      if (c.part === undefined) continue;
      const u = Math.min(1, Math.max(0, (t - c.born) / c.each)), was = c.part;
      c.part = c.even ? u : u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
      if (u >= 1) { c.part = undefined; if (was < 1 && !(S.mat === 'print' && S.doc.crop)) ring(c, 12, 0.6); } else more = true;
    }
    touch(); return more && !S.rush;
  });
}

/* ---- writing: a word, letter by letter, in whatever material is showing ---- */
const say = $('#say'), GOOD = { white: [0, 1, 2, 3, 4, 5], cream: [0, 1, 2, 3, 4, 5], black: [0, 2, 3, 5, 6], yellow: [1, 3, 5, 4, 6], blue: [0, 1, 2, 3, 5], stone: [0, 1, 2, 4, 5] };
const free = () => { const [t, r, b, l] = margins(innerWidth, innerHeight, false); return Math.max(40, innerWidth - l - r) / Math.max(40, innerHeight - t - b); };
const wordDoc = (t, sheet = 'white') => write(t, free(), { inks: GOOD[sheet], sheet });
/* the next poster: of your word, or of nothing in particular */
function next() { settle(); stop(); if (S.sel) pick(null); const w = S.word; S.p = S.last = (S.p ?? S.last ?? -1) + 1; const was = say.value; enter(numbered(w, S.p)); if (w) { S.word = w; say.value = was; S.code = encode(S.doc); pill(); } colours(); commit(); ui(); hint(''); }
function unsay() { if (say.value || S.word) { say.value = ''; S.word = S.before = null; pill(); } }
const thumbs = matchMedia('(pointer: coarse)');
function pill() { const typed = !!say.value.trim(); $('#weave').textContent = app.classList.contains('writing') ? 'done' : typed && S.mat !== 'print' ? (thumbs.matches ? 'share' : 'copy link') : 'shuffle'; app.classList.toggle('typed', (typed && S.mat !== 'print') || app.classList.contains('writing')); }
function spell(raw) {
  const t = clean(raw), had = S.word || '';
  if (t.trim() === had.trim()) return;
  // letters still weaving go on from where they are, wherever they land
  const young = new Map(), nth = {}, name = (c) => c.at + '.' + (nth[c.at] = (nth[c.at] ?? -1) + 1);
  for (const c of B().cords) { const k = name(c); if (c.part !== undefined) young.set(k, c.born); } for (const k in nth) delete nth[k];
  hands(); settle(); stop(); if (S.sel) pick(null);
  if (!S.before) S.before = encode(S.doc);
  if (!t.trim()) { S.doc = decode(S.before); S.at = Math.min(S.at, S.doc.boards.length - 1); S.word = null; S.soft = fit = true; later(true); touch(); return; }
  if (S.mat === 'print') { S.ghosts = []; S.p ??= 0; S.doc = numbered(t, S.p); S.at = 0; S.word = t; S.code = encode(S.doc); S.soft = fit = true; setHand('move'); colours(); later(true); return touch(); }
  S.p = null; const A = [...had].filter((c) => c !== ' '), Z = [...t].filter((c) => c !== ' '); let same = 0; while (same < A.length && A[same] === Z[same]) same++;
  S.ghosts = []; S.doc = wordDoc(t, S.doc.sheet); S.at = 0; S.word = t; S.lines = lines(t, free()).join('/'); S.code = encode(S.doc); S.soft = fit = true;
  const on = [], next = []; for (const c of B().cords) { const t0 = young.get(name(c)); if (c.at >= same) next.push(c); else if (t0 !== undefined) on.push([c, t0]); }
  weaveIn(next, 0, 480, 70); if (on.length && !calm.matches) { weaveIn(on.map((q) => q[0]), 0, 480, 0); for (const [c, t0] of on) c.born = t0; } later(true); touch();
}
/* a link anyone can read: ?w=alex. A drawing that was changed since travels whole. */
function linkTo() {
  const base = location.href.split(/[?#]/)[0]; if (S.doc.crop && S.p != null && encode(numbered(S.word, S.p)) === encode(S.doc)) return base + '?' + (S.word?.trim() ? 'w=' + encodeURIComponent(S.word.trim().toLowerCase()).replace(/%20/g, '+') + '&' : '') + 'p=' + S.p;
  const w = S.word && encode(wordDoc(S.word, 'white')) === encode(S.doc) && S.word.trim();
  return w ? base + '?w=' + encodeURIComponent(w.toLowerCase()).replace(/%20/g, '+') : base + '#' + toHash(S.doc, S.mat);
}
async function send() {
  settle(); const url = linkTo();
  if (matchMedia('(pointer: coarse)').matches && navigator.share) { try { await navigator.share({ url }); } catch { /* closed */ } return; }
  try { await navigator.clipboard.writeText(url); hint('link copied', 3000); } catch { prompt('copy this link', url); }
}
function writing(on) {
  if (on === app.classList.contains('writing')) return;
  app.classList.toggle('writing', on); pill(); S.soft = fit = true; dirty = true;
  if (!on) { commit(true); relay(); if (S.word && !S.shown && matchMedia('(pointer: coarse)').matches) { S.shown = true; hint('now hang it on your wall', 6000); } }
}
/* the free space changed shape: break the lines again */
function relay() {
  if (!S.word || S.doc.crop || S.doc.boards.length > 1) return;
  const L = lines(S.word, free()).join('/'); if (L === S.lines || now !== S.code) return;
  S.lines = L; S.doc = wordDoc(S.word, S.doc.sheet); S.code = now = encode(S.doc); S.soft = fit = true; keep(); touch();
}

/* ---- on a wall: the drawing hangs in the room you are in ---- */
function drawWall() {
  const w = S.wall; if (!w.at) w.hang(view.w, view.h);
  const s = scene(); stage.wall = w; Object.assign(stage.view, { w: view.w, h: view.h, cx: view.cx, cy: view.cy }); stage.rise = Math.max(0.04, look.rise);
  s.pegs = posts(s.items, s.pegs); s.items = standing(s.items);
  if (geo) stage.stack(s.items, s.pegs);
  if (geo || stage.lit !== look.lit || stage.risen !== look.rise) { stage.lit = look.lit; stage.risen = look.rise; stage.set({ items: s.items, pegs: s.pegs, sheet: S.doc.sheet }); }
  stage.aim(); stage.render();
}
function onPaper() {
  const [x0, y0, w, h] = leaf(), x1 = x0 + w, y1 = y0 + h, k = 2000 / Math.max(w, h), c = document.createElement('canvas'); c.width = w * k; c.height = h * k; const x = c.getContext('2d');
  x.fillStyle = SHEETS[S.doc.sheet].paper; x.fillRect(0, 0, c.width, c.height); paintBoard(x, { items: itemsOf(B()), pegs: B().pegs }, { k, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, ox: c.width / 2, oy: c.height / 2 }, 1, S.doc.sheet, 0); stage.paper(c, w, h);
}
const aim = (t, ms) => { const a = $('#aim'); clearTimeout(aim.t); a.textContent = t; a.classList.toggle('on', !!t); if (ms) aim.t = setTimeout(() => a.classList.remove('on'), ms); };
async function hangUp() {
  if (S.wall || S.hanging) return; hands(); settle(); stop(); pick(null); closePops(); hint('');
  const w = (S.hanging = new Wall({ size: () => { if (S.mat === 'print') return leaf().slice(2); const [a, b, c, d] = extent(); return [c - a, d - b]; } })), cam = w.open(); // asked for right away: a phone only listens to a tap
  app.classList.add('walled'); aim(''); setTimeout(() => { if (S.hanging === w && !S.wall && !$('#aim').textContent) aim('opening the camera'); }, 300); $('meta[name=theme-color]').content = '#08090A'; $('#shutter').focus({ focusVisible: false });
  try { history.pushState({ wall: 1 }, ''); S.stepped = true; } catch { /* a page that may not */ } // the phone's own back closes the camera, not the site
  try { await need3d(); } catch { takeDown(); return hint('no 3d on this device', 4000); }
  try { await cam; } catch { if (S.hanging === w && !S.wall) aim('no camera. pick a photo of a wall'); return; }
  if (S.hanging === w && !w.photo) begin(w);
}
function begin(w) {
  S.wall = w; look.zoom = 1; stage.hang(w); onPaper(); fit = true; touch(); aim(w.photo ? 'drag, pinch, twist' : w.sense ? 'tap where you want it' : 'hold still, then drag it into place', 3600);
  if (S.mat === 'print') { look.rise = go.rise.b = 0; } else if (!calm.matches) { go.rise = { a: 0, b: 1, t0: performance.now() + 250, d: 1250 }; look.rise = 0; if (S.mat === 'light') { look.lit = 0; aimAt('lit', 1, 420); go.lit.t0 += 1300; } }
}
function takeDown() {
  const w = S.wall || S.hanging; if (!w) return; w.close(); S.wall = S.hanging = S.shot = null; app.classList.remove('walled'); sc.style.width = ''; $('#shutter').classList.remove('share'); $('#wall').classList.remove('snap'); colours(); relay(); $('#hang').focus({ focusVisible: false });
  if (S.stepped) { S.stepped = false; if (history.state?.wall) history.back(); }
  stage?.hang(null); look.rise = go.rise.b = S.mat === 'print' ? 0 : 1; look.lit = go.lit.b = S.mat === 'light' ? 1 : 0; pc.width = 1; fit = true; touch(); ui();
}
/* the shutter: hold the picture still, let it develop, hand it over */
async function snap() {
  const w = S.wall, el = $('#wall'); if (!w) return $('#wallfile').click();
  if (S.shot) { const b = S.shot; S.shot = null; $('#shutter').classList.remove('share'); aim(''); return void give(b, 'jpg'); }
  if (w.still) return; w.still = true; el.classList.add('snap'); navigator.vibrate?.(12); setTimeout(() => el.classList.remove('snap'), 70);
  try {
    await new Promise((ok) => setTimeout(ok, 60)); const t0 = performance.now(); draw(t0, 0); stage.lens.n = 0;
    for (let i = 0; i < 64 && (i < 16 || performance.now() - t0 < 1600); i++) { stage.develop(64); if (i % 4 === 3) { await new Promise((ok) => requestAnimationFrame(ok)); if (S.wall !== w) return; stage.lens.show(look.lit); } }
    stage.lens.show(look.lit); const blob = await new Promise((ok) => sc.toBlob(ok, 'image/jpeg', 0.94)); if (S.wall !== w || !blob) return;
    el.classList.remove('snap'); const said = await give(blob, 'jpg');
    if (said === 'again') { S.shot = blob; $('#shutter').classList.add('share'); aim('tap again to share it'); } else if (said) aim(said, 2000);
  } catch { aim('that didn\u2019t work. try again', 3000); }
  finally { el.classList.remove('snap'); w.still = false; dirty = geo = true; }
}
function wallHands() {
  const el = $('#wall'), at = new Map(); let gap = 0, slant = 0, far = false;
  el.onpointerdown = (e) => { if (!S.wall) return; el.setPointerCapture(e.pointerId); at.set(e.pointerId, [e.clientX, e.clientY]); far = at.size > 1; gap = 0; el.x0 = [e.clientX, e.clientY]; };
  el.onpointermove = (e) => {
    const was = at.get(e.pointerId), w = S.wall; if (!was || !w) return; const p = [e.clientX, e.clientY];
    if (at.size === 1) { if (!far && Math.hypot(p[0] - el.x0[0], p[1] - el.x0[1]) < 8) return; far = true; w.drag(...was, ...p, view.w, view.h); }
    at.set(e.pointerId, p);
    if (at.size === 2) { const [a, b] = [...at.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), t = Math.atan2(b[1] - a[1], b[0] - a[0]); if (gap) { w.scale(d / gap); w.twist(-Math.atan2(Math.sin(t - slant), Math.cos(t - slant)) * 0.8); } gap = d; slant = t; }
  };
  el.onpointerup = el.onpointercancel = (e) => { if (at.delete(e.pointerId) && !far && e.type === 'pointerup' && S.wall) { S.wall.hang(view.w, view.h, e.clientX, e.clientY); aim(''); sound.pluck(90, 0.5, 0, 'cord'); navigator.vibrate?.(12); if (S.mat !== 'print' && !calm.matches) { go.rise = { a: 0.35, b: 1, t0: performance.now(), d: 700 }; look.rise = 0.35; } } gap = 0; };
  el.onwheel = (e) => { e.preventDefault(); S.wall?.scale(Math.exp(-e.deltaY * 0.0016)); };
  $('#wallfile').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; const w = S.wall || S.hanging; if (!f || !w) return; try { await w.pick(f); begin(w); } catch { aim('that photo won\u2019t open', 3000); } };
  $('#hang').onclick = hangUp; $('#down').onclick = takeDown; $('#shutter').onclick = snap; $('#photo').onclick = () => $('#wallfile').click();
  // coming back to the page: the phone may have taken the camera away meanwhile
  document.addEventListener('visibilitychange', async () => { const w = S.wall; if (document.hidden || !w || w.photo) return; try { if (await w.wake()) { if (S.wall === w) stage.hang(w); } } catch { if (S.wall === w) aim('no camera. pick a photo of a wall'); } });
  addEventListener('popstate', () => { if (S.wall || S.hanging) { S.stepped = false; takeDown(); } });
}

/* ---- boards ---- */
function play() {
  if (S.doc.boards.length < 2) return;
  settle(); pick(null);
  S.play = { i: S.at, t0: performance.now(), m: null }; ui();
}
function stop() { clearTimeout(S.later); if (!S.play) return; S.at = S.play.i; S.play = null; ui(); touch(); }
function playing(t) {
  const p = S.play, n = S.doc.boards.length, still = 520 / S.tempo, go = 780 / S.tempo;
  let e = t - p.t0;
  if (e > still + go) { p.i = (p.i + 1) % n; p.t0 = t; p.m = null; e = 0; if (sound.on) { const s = itemsOf(S.doc.boards[p.i]).flatMap((i) => i.segs).filter((q) => q.t === 'L').sort((a, b) => b.L - a.L); s.slice(0, 3).forEach((q, k) => sound.pluck(q.L, 0.5, 0, S.mat, k * 0.05)); } S.at = p.i; }
  p.m ||= morph(S.doc.boards[p.i], S.doc.boards[(p.i + 1) % n], S.doc.sheet);
  const u = Math.max(0, Math.min(1, (e - still) / go)); marks(u > 0 ? (p.i + 1) % n : p.i);
  return u === 0 ? null : p.m(u < 0.5 ? 16 * u ** 5 : 1 - (-2 * u + 2) ** 5 / 2);
}

/* ---- held in the hand: the board leans with the phone. Where you hold it becomes the new middle. ---- */
let rest = null;
function felt(e) {
  if (e.gamma === null || S.wall || hold) return;
  const turn = screen.orientation?.angle ?? window.orientation ?? 0, side = turn === 90 ? [e.beta, -e.gamma] : turn === 270 || turn === -90 ? [-e.beta, e.gamma] : [e.gamma, e.beta], t = performance.now();
  if (!rest) { rest = [...side, t]; return; }
  const f = 1 - Math.exp(-(t - rest[2]) / 2600), lim = (v) => Math.max(-1, Math.min(1, v / 16)); rest[2] = t;
  const d = [0, 1].map((i) => { const v = side[i] - rest[i]; if (Math.abs(v) > 60) rest[i] = side[i]; else rest[i] += v * f; return lim(side[i] - rest[i]); });
  if (!S.tilt && Math.abs(d[0]) + Math.abs(d[1]) < 0.12) return; // a phone lying on a table stays out of it
  S.tilt = true; if (Math.abs(d[0] - look.tx) + Math.abs(d[1] - look.ty) > 0.05) { look.tx = d[0]; look.ty = d[1]; }
}
if (matchMedia('(pointer: coarse)').matches) addEventListener('deviceorientation', felt);

/* ---- the frame ---- */
let last = performance.now(), slow = 0;
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const go = { rise: { a: 0, b: 0, t0: 0, d: 1 }, lit: { a: 0, b: 0, t0: 0, d: 1 } };
const aimAt = (k, b, d, out) => { go[k] = { a: look[k], b, t0: performance.now(), d: calm.matches ? 1 : d, out }; };

/* tubes catch one after the other: nothing, a flash, a stutter, then it holds */
const beat = (n) => Math.min(230, 1400 / n);
const spark = (ms) => (calm.matches || ms > 620 ? 1 : ms < 0 ? 0 : ms < 50 ? 0.9 : ms < 120 ? 0.05 : ms < 170 ? 0.7 : ms < 290 ? 0.12 : 0.6 + 0.4 * ((ms - 290) / 330));

export function scene(t = performance.now()) {
  const m = S.play && playing(t);
  if (m) return { items: m.items, pegs: m.pegs, moving: true };
  const items = itemsOf(B());
  for (const i of items) { i.part = i.c.part; i.amp = ampOf(i.c); i.picked = i.c === S.sel; }
  if (S.mat === 'light' && look.rise > 0) items.forEach((i, n) => { i.on = i.c.closed === false || i.c.busy ? 0.5 : spark(t - Math.max(i.c.lit0 || 0, go.lit.t0 + 260 + n * beat(items.length))); });
  return { items: [...S.ghosts, ...items], pegs: B().pegs };
}

function tick(t) {
  requestAnimationFrame(tick);
  if (document.hidden) { last = t; return; }
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (fit) { frameView(); fit = false; touch(); }
  if (S.tasks.length) { const run = S.tasks; S.tasks = []; const more = run.filter((f) => f(dt)); S.tasks = [...more, ...S.tasks]; }
  if (S.ghosts.length) { for (const g of S.ghosts) g.part = Math.max(0, g.part - dt * 3.4); S.ghosts = S.ghosts.filter((g) => g.part > 0.01); touch(); }
  if (vibrate(dt)) touch();
  if (S.play || (S.mat === 'light' && look.rise > 0 && (t - go.lit.t0 < 2600 || B().cords.some((c) => c.lit0 && t - c.lit0 < 680)))) touch();
  if (stage && look.rise > 0 && stage.max !== undefined && stage.tall !== stage.max) { const d = stage.max - (stage.tall ?? stage.max); stage.tall = Math.abs(d) < 0.4 || calm.matches ? stage.max : stage.max - d * Math.exp(-dt * 11); touch(); }
  for (const k of ['rise', 'lit']) {
    const g = go[k]; if (look[k] === g.b) continue;
    const u = Math.min(1, Math.max(0, (t - g.t0) / g.d));
    const v = g.a + (g.b - g.a) * (g.out ? 1 - (1 - u) ** 3 : ease(u));
    look[k] = u >= 1 ? g.b : v; touch();
  }
  if (S.wall) { if (S.wall.step(dt) && !S.wall.still) draw(t, dt); geo = false; return; }
  { const want = hold || S.key != null || (S.pen && S.tool !== 'pluck') ? 1 : 0; if (look.ring !== want && look.rise < 1) { const d = want - (look.ring ?? 0); look.ring = Math.abs(d) < 0.02 || calm.matches ? want : (look.ring ?? 0) + d * (1 - Math.exp(-dt * 9)); dirty = true; } }
  // the board leans with the mouse or the phone. When both are still, the picture develops.
  if (look.rise > 0 && !calm.matches && !hold) {
    const free = matchMedia('(hover: none)').matches && !S.tilt, live = t - lastMove < 3200;
    const gx = free ? (live ? Math.sin(t / 1500) * 0.7 : 0) : look.tx, gy = free ? (live ? Math.cos(t / 1900) * 0.5 : 0) : look.ty;
    const f = 1 - Math.exp(-dt * 4), ex = gx - look.px, ey = gy - look.py;
    if (Math.abs(ex) + Math.abs(ey) > 0.006) { look.px += ex * f; look.py += ey * f; dirty = true; }
  }
  if (!dirty) { if (stage && look.rise === 1 && !hold && !S.play && slow < 5) { if (stage.develop(72)) slow = dt >= 0.05 ? slow + 1 : 0; } return; } // a phone that struggles is left alone
  again = false; draw(t, dt); dirty = again || !!(cam && cam.going && look.rise > 0); geo = false;
}

function draw(t, dt) {
  if (S.wall) return drawWall(t);
  const s = scene(t), flat = 1 - Math.min(1, Math.max(0, (look.rise - 0.02) / 0.2));
  if (stage && look.rise > 0) {
    const up = look.rise, w = Math.max(0, (up - 0.02) / 0.98), tall = small() && view.h > view.w, held = S.tilt ? 1 : 0, base = [tall ? 0.42 : 0.5, tall ? 0.1 : 0.2];
    s.up = standing(s.items); s.posts = posts(s.items, s.pegs); if (geo) stage.stack(s.up, s.posts);
    const q = glide([base[0] + look.lean, base[1] + look.spin], dt), z = look.zoom, [ax, ay, aw, ah] = view.area, mx = ax + aw / 2, my = ay + ah / 2, mix = (a, b) => a + (b - a) * w;
    stage.tilt = [w * (base[0] + look.lean + look.py * (held ? 0.12 : -0.07)), w * (base[1] + look.spin + look.px * (held ? 0 : 0.07)), w * held * look.px * 0.34];
    stage.rise = Math.max(0.04, up);
    Object.assign(stage.view, { w: view.w, h: view.h, cx: view.cx, cy: view.cy, k: mix(view.base.k, q.k) * z, ox: mx + (mix(view.base.ox, q.ox) - mx) * z + look.dx, oy: my + (mix(view.base.oy, q.oy) - my) * z + look.dy });
    stage.aim();
    if (geo || stage.lit !== look.lit) { stage.lit = look.lit; stage.set({ items: s.up, pegs: s.posts, sheet: S.doc.sheet, hot: S.hot }); }
    stage.render();
  }
  pc.style.opacity = flat;
  if (flat > 0) {
    // standing up, the sheet grows until it is the table
    const u = Math.min(1, look.rise / 0.13), g = u * u * (3 - 2 * u), L = leaf(), k = view.k * dpr, W = pc.width, H = pc.height, mix = (a, b) => a + (b - a) * g, drop = (look.slide || 0) * H * 1.05;
    const X = mix((L[0] - view.cx) * k + view.ox * dpr, 0), Y = mix((L[1] - view.cy) * k + view.oy * dpr, 0), w = mix(L[2] * k, W), h = mix(L[3] * k, H), kv = drop ? { ...view, oy: view.oy + drop / dpr } : view;
    px.setTransform(1, 0, 0, 1, 0, 0); if (drop && S.under) px.drawImage(S.under, 0, 0, W, H); else { px.fillStyle = PAGE.paper; px.fillRect(0, 0, W, H); }
    px.save(); px.fillStyle = SHEETS[S.doc.sheet].paper; if (g < 1) for (const [a, b, c] of [[0.16, 3, 1], [0.15, 34, 13]]) { px.shadowColor = `rgb(20 24 28 / ${a * (1 - g)})`; px.shadowBlur = b * dpr; px.shadowOffsetY = c * dpr; px.fillRect(X, Y + drop, w, h); }
    px.shadowColor = 'transparent'; px.beginPath(); px.rect(X, Y + drop, w, h); px.clip(); px.fill();
    paintBoard(px, s, kv, dpr, S.doc.sheet, S.doc.crop ? 0 : 1, S.hot, look.ring, L);
    if (S.doc.crop && (look.ring > 0 || hold) && !(hold && (hold.kind === 'letter' || hold.kind === 'size'))) paintNear(px, S.tool === 'draw' ? s.pegs : s.pegs.map((g) => (g.l === undefined ? { ...g, off: true } : g)), hold ? toBoard(...hold.pen) : S.pen && toBoard(...S.pen), 190 / Math.max(0.4, view.k), S.tool === 'draw' ? 0.5 * look.ring : 0, S.hot, 1 / view.k);
    px.restore();
  }
  guides(s);
}

/* What the hand needs to see, over whichever material is showing: the picked cord,
   the way home while pulling, the edge of a cut, the keyboard's place. */
function guides(s) {
  ox.setTransform(1, 0, 0, 1, 0, 0); ox.clearRect(0, 0, oc.width, oc.height);
  const lines = [], dark = S.mat === 'light', ink = dark ? '#FAFCFD' : SHEETS[S.doc.sheet].ink, paper = dark ? '#08090A' : SHEETS[S.doc.sheet].paper;
  const draw = (pts, shut) => { ox.beginPath(); pts.forEach((p, i) => { if (!p[2]) ox[i && !pts[i - 1][2] ? 'lineTo' : 'moveTo'](p[0], p[1]); }); if (shut && !pts[0][2] && !pts[pts.length - 1][2]) ox.lineTo(pts[0][0], pts[0][1]); };
  const along = (c) => {
    if (look.rise > 0.5 && stage) { const L = stage.line(stand(c), s.pegs); return L && L.length ? L : null; }
    return flatLine(c);
  };
  const flatLine = (c) => { const it = s.items.find((i) => i.c === c); if (!it || !it.segs.length) return null; const P = []; for (const q of it.segs) { if (q.t === 'A') { const n = Math.max(2, Math.ceil(Math.abs(q.da) / 0.15)); for (let i = 0; i < n; i++) { const a = q.a0 + (q.da * i) / n; P.push([q.x + q.r * Math.cos(a), q.y + q.r * Math.sin(a)]); } } else P.push([q.x0, q.y0], [q.x1, q.y1]); } return P.map(([x, y]) => toScreen(x, y)); };
  let tag = null;
  if (S.sel) { const p = along(S.sel); if (p) { lines.push([p, true]); if (!hold) tag = p.filter((q) => !q[2]); } }
  grip = null; const piece = S.sel && S.sel.l !== undefined; $('#turn').hidden = !piece;
  const el = $('#sel'); el.classList.toggle('on', !!(tag && tag.length));
  if (tag && tag.length) {
    // over the middle of the cord, or under it when there is no room above
    const xs = tag.map((q) => q[0]), ys = tag.map((q) => q[1]), half = el.offsetWidth / 2, tall = el.offsetHeight, gap = S.sel.w * view.k * 0.5 + 10;
    const x = (Math.min(...xs) + Math.max(...xs)) / 2, above = Math.min(...ys) - gap - tall, below = Math.min(Math.max(...ys) + gap, view.area[1] + view.area[3] - tall);
    el.style.transform = `translate(${Math.round(Math.max(half + 8, Math.min(view.w - half - 8, x)) - half)}px, ${Math.round(above < 56 ? below : above)}px)`;
  }
  if (piece && look.rise === 0 && (!hold || hold.kind === 'size') && S.sel.part === undefined) {
    const G = pegsIn(S.sel), m = middle(G), tip = G.map((g) => { const x = g.x - m[0], y = g.y - m[1], d = Math.hypot(x, y); return [d + g.r + (x + y) * 0.02, d < 1 ? 1 : x, d < 1 ? 1 : y]; }).reduce((p, q) => (q[0] > p[0] ? q : p)), a = hold ? [toBoard(...hold.pen).x - m[0], toBoard(...hold.pen).y - m[1]] : [tip[1], tip[2]], e = Math.max(...G.map((g) => Math.hypot(g.x - m[0], g.y - m[1]) + g.r)), d = Math.hypot(...a) || 1; let q = toScreen(m[0] + (a[0] / d) * e, m[1] + (a[1] / d) * e), o = toScreen(...m);
    const [ax, ay, aw, ah] = view.area; if (!hold) { q = [Math.max(16, Math.min(view.w - 16, q[0])), Math.max(16, Math.min(ay + ah + 20, q[1]))]; const n = Math.hypot(q[0] - o[0], q[1] - o[1]); if (n < 34) q = [o[0] + ((q[0] - o[0]) / n) * 34, o[1] + ((q[1] - o[1]) / n) * 34]; }
    grip = q; ox.setTransform(dpr, 0, 0, dpr, 0, 0); ox.beginPath(); ox.arc(q[0], q[1], 8, 0, 7); ox.fillStyle = PAGE.ink; ox.fill(); ox.lineWidth = 2.5; ox.strokeStyle = '#fff'; ox.stroke();
  }
  if (S.snap && hold && (hold.kind === 'letter' || hold.kind === 'size')) {
    const [X, Y, w, h] = leaf(); ox.setTransform(dpr, 0, 0, dpr, 0, 0);
    S.snap.forEach((v, i) => { if (v === null) return; const a = i ? toScreen(X, v) : toScreen(v, Y), b = i ? toScreen(X + w, v) : toScreen(v, Y + h); for (const [lw, col] of [[3, 'rgba(255,255,255,.75)'], [1, PAGE.ink]]) { ox.beginPath(); ox.moveTo(...a); ox.lineTo(...b); ox.lineWidth = lw; ox.strokeStyle = col; ox.stroke(); } });
  }
  if (hold && hold.kind === 'draw' && hold.far && hold.c) {
    const a = hold.c.nodes[0], b = hold.end; lines.push([[toScreen(a.x, a.y, 0), toScreen(b.x, b.y, 0)], false, 0.55]);
    if (hold.c.neg) { const p = along(hold.c); if (p) lines.push([p, false]); }
  }
  // in the dark the pegs are hard to see: while a cord is being pulled they get a dot each
  if (dark && hold && hold.kind === 'draw' && hold.far) {
    ox.setTransform(dpr, 0, 0, dpr, 0, 0); ox.fillStyle = ink; const a = calm.matches ? 1 : Math.min(1, (performance.now() - hold.t1) / 200); if (a < 1) again = true;
    B().pegs.forEach((g, i) => { if (g.off) return; const [x, y] = toScreen(g.x, g.y, hold.z), on = S.hot.has(i); ox.globalAlpha = a * (on ? 1 : 0.5); ox.beginPath(); ox.arc(x, y, on ? 2.6 : 1.7, 0, 7); ox.fill(); }); ox.globalAlpha = 1;
  }
  if (S.key != null && document.activeElement === pc) {
    const g = B().pegs[S.key], [x, y] = toScreen(g.x, g.y), P = S.path.map((i) => toScreen(B().pegs[i].x, B().pegs[i].y));
    if (P.length) lines.push([[...P, [x, y]], false]);
    ox.setTransform(dpr, 0, 0, dpr, 0, 0); for (const [c, w] of [[paper, 7], [ink, 3]]) { ox.beginPath(); ox.arc(x, y, Math.max(11, g.r * view.k * 0.5), 0, 7); ox.strokeStyle = c; ox.lineWidth = w; ox.stroke(); }
  }
  ox.setTransform(dpr, 0, 0, dpr, 0, 0); ox.lineJoin = 'round';
  // the mouse carries the next cord: its colour, its thickness
  if (S.pen && S.tool === 'draw' && !hold && !S.play) {
    const n = S.next, r = Math.max(4, ((n.style === 'solid' ? 14 : n.w) / 2) * view.k), s2 = SHEETS[S.doc.sheet];
    ox.beginPath(); ox.arc(S.pen[0], S.pen[1], r, 0, 7);
    if (n.neg) { ox.setLineDash([4, 4]); ox.lineWidth = 2; ox.strokeStyle = ink; ox.stroke(); ox.setLineDash([]); }
    else { ox.fillStyle = s2.inks[n.ink] || ink; ox.fill(); ox.lineWidth = 1.5; ox.strokeStyle = paper; ox.stroke(); }
  }
  for (const [p, shut, a = 1] of lines) { ox.globalAlpha = a; draw(p, shut); ox.setLineDash([]); ox.lineWidth = 3.4; ox.strokeStyle = paper; ox.stroke(); ox.setLineDash([6, 5]); ox.lineWidth = 1.8; ox.strokeStyle = ink; ox.stroke(); }
  ox.setLineDash([]); ox.globalAlpha = 1;
  const t = performance.now(), own = hold && hold.c && SHEETS[S.doc.sheet].inks[hold.c.ink]; S.rings = S.rings.filter((q) => t - q.t < 240);
  for (const q of S.rings) {
    const u = (t - q.t) / 240, e = 1 - (1 - u) ** 3, [x, y] = toScreen(q.g.x, q.g.y, hold?.z), r0 = q.g.r * view.k; q.c ||= own || ink;
    ox.beginPath(); ox.arc(x, y, r0 + (34 - r0 * 0.3) * e, 0, 7); ox.globalAlpha = 1 - u; ox.lineWidth = 3 * (1 - e) + 0.5; ox.strokeStyle = apart(q.c, dark ? '#08090A' : paper) < 1.6 ? ink : q.c; ox.stroke();
  }
  ox.globalAlpha = 1; if (S.rings.length) again = true;
  if (hold && hold.touch && hold.far && hold.kind !== 'orbit' && hold.kind !== 'pluck' && hold.kind !== 'letter' && hold.kind !== 'size') loupe(t, ink, paper);
}
/* close pegs hide under a fingertip: show them above it, twice as large */
let again = false;
function loupe(t, ink, paper) {
  if (hold.near === undefined) { const P = B().pegs.filter((g) => !g.off); let d = 1e9; P.forEach((a, i) => { for (let j = i + 1; j < P.length; j++) d = Math.min(d, Math.hypot(a.x - P[j].x, a.y - P[j].y)); }); hold.near = d * view.k; }
  if (hold.near > 48) return;
  const [x, y] = hold.pen, R = 52, a = calm.matches ? 1 : Math.min(1, (t - hold.t1) / 120), aside = Math.max(0, Math.min(1, (190 - y) / 60)), left = hold.side ??= x > view.w / 2 ? -1 : 1;
  const cx = Math.max(R + 8, Math.min(view.w - R - 8, x + left * 92 * aside)), cy = Math.max(R + 8, y - 88 * (1 - aside) + 4 * aside);
  ox.save(); ox.globalAlpha = a; ox.beginPath(); ox.arc(cx, cy, R, 0, 7); ox.fillStyle = paper; ox.fill(); ox.save(); ox.clip();
  for (const [cv, on] of [[sc, look.rise > 0 && stage], [pc, look.rise < 0.1]]) if (on) { const f = cv.width / view.w, m = R / 2; ox.drawImage(cv, (x - m) * f, (y - m) * f, 2 * m * f, 2 * m * f, cx - R, cy - R, 2 * R, 2 * R); }
  if (S.mat === 'light') { ox.fillStyle = ink; for (const g of B().pegs) { if (g.off) continue; const [gx, gy] = toScreen(g.x, g.y, hold.z); ox.globalAlpha = a * 0.6; ox.beginPath(); ox.arc(cx + (gx - x) * 2, cy + (gy - y) * 2, 3.4, 0, 7); ox.fill(); } ox.globalAlpha = a; }
  ox.restore(); ox.beginPath(); ox.arc(cx, cy, R, 0, 7); ox.lineWidth = 5; ox.strokeStyle = paper; ox.stroke(); ox.lineWidth = 2; ox.strokeStyle = ink; ox.stroke(); ox.restore();
  if (a < 1) again = true;
}

export function paintBoard(ctx, s, v, scale, sheet, pegs, hot, ring = 1, leaf) {
  const k = v.k * scale; ctx.setTransform(k, 0, 0, k, v.ox * scale - v.cx * k, v.oy * scale - v.cy * k);
  const under = pegs ? () => paintPegs(ctx, s.pegs, SHEETS[sheet].ink, 0.75 * pegs, hot, 1 / v.k, ring) : null;
  under && under(); paintArt(ctx, s.items, sheet, { pegs: under, leaf }); paintMaking(ctx, s.items, s.pegs, sheet, 1 / v.k);
}

/* ---- material ---- */
export function need3d() {
  if (stage) return Promise.resolve(stage);
  stageLoading ||= new Promise((ok, no) => {
    const make = () => { try { stage = new window.AhofStage(sc); stage.resize(view.w, view.h, dpr); fit = true; ok(stage); } catch (e) { no(e); } };
    if (window.AhofStage) return make();
    const s = document.createElement('script'); s.src = 'stage3d.js'; s.onerror = no;
    s.onload = make;
    document.head.append(s);
  });
  stageLoading.catch(() => { stageLoading = null; });
  return stageLoading;
}
function setMat(m) {
  if (S.wall) $('#aim').classList.remove('on');
  if (hold && hold.kind !== 'orbit') { S.want = m; return; }
  const was = S.mat; S.mat = m; keep(); ui(); colours();
  if (m === 'print') { aimAt('rise', 0, 900, S.touched); aimAt('lit', 0, 400); return; }
  const slow = setTimeout(() => hint('one second'), 500);
  need3d().then(() => {
    clearTimeout(slow); if ($('#hint').textContent === 'one second') hint(S.touched ? '' : S.first || '');
    if (S.mat !== m) return;
    if (look.rise < 1) aimAt('rise', 1, S.touched ? 900 : 1250, S.touched); // asked for by hand: it starts at once
    aimAt('lit', m === 'light' ? 1 : 0, m === 'light' ? 420 : 500);
    if (m === 'light') go.lit.t0 += was === 'print' && look.rise < 1 && !calm.matches ? (S.touched ? 450 : 750) : 0;
    if (m === 'light' && was !== 'light') B().cords.forEach((c, i, L) => sound.pluck(80 + i * 60, 0.35, 0, 'light', (260 + go.lit.t0 - performance.now() + i * beat(L.length)) / 1000));
    colours(); touch();
    if (S.touched && !S.told && !S.wall) { S.told = true; hint('drag the paper to turn it', 3600); }
  }).catch(() => { clearTimeout(slow); S.mat = 'print'; ui(); colours(); hint(window.AhofStage ? 'no 3d on this device' : 'the 3d didn\u2019t load. try again', 4000); });
}
/* how far apart two colours read, 1 to 21 */
const light = (h) => [1, 3, 5].reduce((sum, i, k) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return sum + [0.2126, 0.7152, 0.0722][k] * (v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0);
const apart = (a, b) => { const x = light(a) + 0.05, y = light(b) + 0.05; return x > y ? x / y : y / x; };
/* in print the interface stays on the table, beside the sheet */
const PAGE = { paper: '#E3E6E8', ink: '#15181B' };
function colours() {
  const flat = S.mat === 'print', s = flat ? { ...SHEETS[S.doc.sheet], ...PAGE } : SHEETS[S.doc.sheet], dark = S.mat === 'light', r = document.documentElement.style;
  r.setProperty('--paper', dark ? '#08090A' : s.paper); r.setProperty('--ink', dark ? '#FAFCFD' : s.ink); r.setProperty('--one', flat ? '#F56400' : s.inks.find((q) => apart(q, dark ? '#08090A' : s.paper) > 2.5) || s.ink);
  $('meta[name=theme-color]').content = dark ? '#08090A' : s.paper;
}

/* ---- interface ---- */
const target = () => S.sel || S.next;
function pick(c) { S.sel = c || null; ui(); touch(); }
function change(o) {
  const c = target(); S.want = null; Object.assign(c, o); Object.assign(S.next, { ink: c.ink, w: c.w, style: c.style === 'shape' && !S.doc.crop ? 'solid' : c.style, neg: c.neg, flip: c.flip, over: c.over, echo: c.echo });
  ui(); touch(); if (S.sel) { if ('w' in o) later(); else commit(); }
}
let timer; const later = (word) => { clearTimeout(timer); timer = setTimeout(commit, 350, word); };
const press = (el, on) => el.setAttribute('aria-pressed', on);

function ui() {
  if (!S.doc) return;
  const c = target(), s = SHEETS[S.doc.sheet];
  const piece = S.sel && S.sel.l !== undefined, type = !!S.doc.crop; $('#who').textContent = S.sel ? (piece ? 'this shape' : 'this cord') : type && S.tool !== 'draw' ? 'next shape' : 'next cord';
  app.classList.toggle('sheet', type && S.mat === 'print'); $('#made').hidden = !(type && S.mat === 'print'); $$('#lap button').forEach((b) => press(b, (b.dataset.n === '1') === !!c.over)); $('#wrow').classList.toggle('idle', S.mat === 'print' && (c.style === 'shape' || c.style === 'solid' || c.neg));
  $('#weave').disabled = !S.doc.cols && !S.doc.crop;
  $$('[data-tool]').forEach((b) => press(b, b.dataset.tool === S.tool)); app.dataset.t = S.tool; app.dataset.m = S.mat;
  $$('[data-mat]').forEach((b) => press(b, b.dataset.mat === S.mat));
  $$('#inks button').forEach((b, i) => { const glows = S.mat === 'light' && s.names[i] === 'black'; b.firstChild.style.setProperty('--c', glows ? '#E4ECFB' : s.inks[i]); press(b, c.ink === i && !c.neg); b.setAttribute('aria-label', glows ? 'white' : s.names[i]); });
  $$('#styles button').forEach((b) => press(b, b.dataset.style === (c.neg ? 'cut' : c.flip ? 'swap' : c.style === 'shape' ? 'solid' : c.style)));
  $$('#echo button').forEach((b) => press(b, +b.dataset.n === c.echo));
  $$('#papers button').forEach((b) => press(b, b.dataset.sheet === S.doc.sheet));
  $$('#shape button').forEach((b) => press(b, +b.dataset.shape === S.shape));
  $('#w').value = c.w; if (document.activeElement !== $('#r')) $('#r').value = B().r; $('#cols').textContent = S.doc.cols || '·'; $('#rows').textContent = S.doc.rows || '·';
  $('.hist').classList.toggle('none', !past.length && !future.length); $('#undo').disabled = !past.length; $('#redo').disabled = !future.length;
  strip();
}
function thumb(cv, b, sheet) {
  const n = cv.width, x = cv.getContext('2d'), items = itemsOf(b); let x1 = -1e9, y1 = -1e9, x0 = 1e9, y0 = 1e9;
  const see = (px, py, r) => { x0 = Math.min(x0, px - r); y0 = Math.min(y0, py - r); x1 = Math.max(x1, px + r); y1 = Math.max(y1, py + r); };
  for (const { c, segs } of items) for (const s of segs) { const r = c.style === 'solid' ? 0 : c.w / 2; for (const e of [0, c.echo || 0]) if (s.t === 'A') { for (let i = 0; i <= 4; i++) see(s.x + s.r * Math.cos(s.a0 + (s.da * i) / 4) - 11 * e, s.y + s.r * Math.sin(s.a0 + (s.da * i) / 4) + 13 * e, r); } else if (s.t !== 'P') { see(s.x0 - 11 * e, s.y0 + 13 * e, r); see(s.x1 - 11 * e, s.y1 + 13 * e, r); } }
  if (x1 < x0) for (const g of b.pegs) see(g.x, g.y, 30);
  x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = SHEETS[sheet].paper; x.fillRect(0, 0, n, n);
  paintBoard(x, { items, pegs: b.pegs }, { k: (n * 0.8) / Math.max(x1 - x0, y1 - y0), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, ox: n / 2, oy: n / 2 }, 1, sheet, 0);
}
function sheetThumb(cv, d) { const L = leaf(d), k = cv.width / L[2], h = L[3] * k, x = cv.getContext('2d'), v = { k: Math.min(k, cv.height / L[3]), cx: L[0] + L[2] / 2, cy: L[1] + L[3] / 2, ox: cv.width / 2, oy: cv.height / 2 }; x.fillStyle = SHEETS[d.sheet].paper; x.fillRect(0, 0, cv.width, cv.height); paintBoard(x, { items: itemsOf(d.boards[0]), pegs: [] }, v, 1, d.sheet, 0, null, 1, L); }
function strip() {
  marked = -1;
  const w = $('#boards'), k = $('#boardkeys'), many = S.doc.boards.length > 1, focus = document.activeElement?.closest?.('.foot') && document.activeElement.getAttribute('aria-label'), was = w.scrollLeft;
  w.textContent = k.textContent = ''; w.hidden = !many;
  if (app.classList.contains('many') !== many) { app.classList.toggle('many', many); fit = true; }
  if (many) S.doc.boards.forEach((b, i) => {
    const e = document.createElement('button'); e.className = 'b'; e.setAttribute('aria-label', 'board ' + (i + 1)); press(e, i === S.at);
    const c = document.createElement('canvas'); c.width = c.height = 92; thumb(c, b, S.doc.sheet); e.append(c); e.onclick = () => turn(i); w.append(e);
  });
  const add = (t, f, l) => { const e = document.createElement('button'); e.className = 't'; if (t === '-') e.innerHTML = '<i class="less"></i>'; else if (t[0] === '+') { e.innerHTML = '<i class="more"></i>'; e.append(t.slice(1)); } else e.textContent = t; e.setAttribute('aria-label', l || t); e.onclick = f; k.append(e); };
  if (S.doc.boards.length < 12) { const more = $('#addboard').onclick = () => { settle(); stop(); const b = decode(encode(S.doc)).boards[S.at]; S.doc.boards.splice(S.at + 1, 0, b); S.at++; S.sel = null; fit = true; commit(); hint('change this one, then press play', 4200); }; if (many || (past.length && !small())) add(many ? '+' : '+ board', more, 'add a board'); }
  if (many) { add('-', () => { settle(); stop(); S.doc.boards.splice(S.at, 1); S.at = Math.max(0, S.at - 1); S.sel = null; commit(); }, 'remove this board'); add(S.play ? 'stop' : 'play', () => (S.play ? stop() : play())); }
  w.scrollLeft = was; reveal(w.children[S.at]);
  if (focus) [...w.children, ...k.children].find((e) => e.getAttribute('aria-label') === focus || (focus === 'play' && e.textContent === 'stop'))?.focus();
}
const reveal = (e) => { const w = $('#boards'); if (e && (e.offsetLeft < w.scrollLeft + 8 || e.offsetLeft + 54 > w.scrollLeft + w.clientWidth)) w.scrollLeft = e.offsetLeft - w.clientWidth / 2 + 23; };
let marked = -1; const marks = (k) => { if (k === marked) return; marked = k; $$('#boards .b').forEach((e, i) => { press(e, i === k); if (i === k) reveal(e); }); };
function turn(i) { settle(); stop(); S.at = i; S.sel = null; fit = true; ui(); touch(); }

/* every peg grows in proportion, and stops when it is about to touch another */
function setSize(r) {
  settle(); const b = B(), P = b.pegs, f = r / b.r, goal = P.map((g) => (g.want = (g.want ?? g.r) * f));
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) if (!P[i].off && !P[j].off && P[i].l === P[j].l) { const room = Math.hypot(P[i].x - P[j].x, P[i].y - P[j].y) - 5, sum = goal[i] + goal[j]; if (sum > room) { goal[i] *= room / sum; goal[j] *= room / sum; } }
  const from = P.map((g) => g.r), n = Math.ceil(Math.max(...P.map((g, i) => Math.abs(goal[i] - g.r))) / 1.5) || 1;
  for (let k = 1; k <= n; k++) { P.forEach((g, i) => (g.r = from[i] + ((goal[i] - from[i]) * k) / n)); for (const c of b.cords) band.solve(c.nodes, true, pegsOf(c, b)); }
  b.r = r; touch(); later();
}
function grow(k, d) {
  settle(); stop(); if (S.doc.crop) return clear(); let { cols, rows } = S.doc; if (!cols) cols = rows = 5;
  if (k === 'cols') cols += d; else rows += d;
  if (cols < 2 || rows < 2 || (d > 0 && (cols > 14 || rows > 14))) return;
  regrid(S.doc, cols, rows); S.sel = null; fit = true; commit();
}
let last_plate = 0;
function reweave() {
  if (S.doc.crop || (S.word && S.mat === 'print')) return next();
  unsay(); settle(); stop();
  const b = B(), { cols, rows } = S.doc; if (!cols) return;
  if (look.zoom > 1) straighten();
  const old = itemsOf(b).filter((i) => i.segs.length && i.c.style !== 'solid').map((i) => ({ ...i, part: 1, ghost: true }));
  const n = S.next, solid = n.style === 'solid';
  const c0 = Math.floor(Math.random() * 5);
  const area = cols * rows, count = solid ? 3 : Math.max(2, Math.min(6, Math.round(area / 8)));
  b.cords = weave(b, cols, rows, { n: count, w: n.w, style: n.style, echo: n.echo, bulk: solid ? 0.8 : 0.12, inks: Array.from({ length: count }, (_, i) => (c0 + i) % (S.doc.sheet === 'white' ? 5 : S.doc.sheet === 'black' ? 4 : 5)) });
  S.ghosts = calm.matches ? [] : old; S.sel = null; weaveIn(); commit(); hint('');
}
function usePlate(i) {
  last_plate = i; const p = PLATES[i];
  enter(plate(p, small() && innerHeight > innerWidth), true);
  Object.assign(S.next, { ink: p.inks[0], w: p.w || 26, style: p.style || 'line', neg: false, echo: p.echo || 0 });
  colours(); commit(); ui(); hint('');
}
function clear() { unsay(); settle(); stop(); if (S.doc.crop) { S.doc = { cols: 5, rows: 7, sheet: S.doc.sheet, boards: [board(5, 7, 37)] }; S.at = 0; S.p = null; fit = true; } S.ghosts = itemsOf(B()).filter((i) => i.c.style !== 'solid' && i.segs.length).map((i) => ({ ...i, part: 1, ghost: true })); B().cords = []; S.sel = null; commit(); setTool('draw'); hint('pull a cord round some pegs'); }
function drop() { if (!S.sel) return; const c = S.sel; settle(); B().cords = B().cords.filter((q) => q !== c); if (c.style !== 'solid' && c.nodes.length) S.ghosts.push({ ...itemsOf({ cords: [c], pegs: B().pegs })[0], part: 1, ghost: true }); S.sel = null; commit(); }
function shift(end) { if (!S.sel) return; const c = S.sel, L = B().cords.filter((q) => q !== c); if (end) L.push(c); else L.unshift(c); B().cords = L; commit(); }
const TOLD = {};
function setTool(t) {
  S.chose = true;
  S.tool = t; if (t !== 'move') S.sel = null; ui(); touch();
  if (TOLD[t]) return; TOLD[t] = true;
  if (t === 'move') hint('pull a cord, or push a peg', 3200);
  if (t === 'pluck') { if (!sound.on) $('#sound').click(); hint('drag across the cords to play', 3600); };
}
/* a hand on the board: from here on nothing moves by itself */
function hands() { if (!S.touched && S.first) hint(''); S.touched = true; clearTimeout(S.later); }

let hintT; export function hint(t, ms) { const h = $('#hint'); clearTimeout(hintT); if (t) h.textContent = t; h.classList.toggle('on', !!t); if (ms) hintT = setTimeout(() => h.classList.remove('on'), ms); }
function closePops(back) { for (const [b, p] of [['#save', '#savebox'], ['#help', '#helpbox']]) { if (back && !$(p).hidden) $(b).focus(); $(p).hidden = true; $(b).setAttribute('aria-expanded', false); } app.classList.remove('popped'); }
function pop(b, p) { const open = $(p).hidden; closePops(); $(p).hidden = !open; $(b).setAttribute('aria-expanded', open); app.classList.toggle('popped', open); if (open && $(b).matches(':focus-visible')) $(p).querySelector('button,a').focus(); }

const ICON = { disc: '<circle r="9.5"/>', half: '<path d="M-10 5a10 10 0 0 1 20 0z"/>', quarter: '<path d="M-8 -8H9A17 17 0 0 1 -8 9z"/>', leaf: '<path d="M0 -11A15 15 0 0 1 0 11A15 15 0 0 1 0 -11z"/>', wedge: '<path d="M0 -9.5L9.5 8.5H-9.5z"/>', block: '<path d="M-8.5 -8.5h17v17h-17z"/>', bar: '<rect x="-3.6" y="-10.5" width="7.2" height="21" rx="3.6"/>' };
function build() {
  $('#inks').innerHTML = SHEETS.white.inks.map((_, i) => `<button><i></i></button>`).join('');
  $$('#inks button').forEach((b, i) => (b.onclick = () => change({ ink: i, neg: false })));
  $('#papers').innerHTML = Object.entries(SHEETS).map(([k, s]) => `<button data-sheet="${k}" aria-label="${k === 'stone' ? 'grey' : k}" style="--c:${s.paper}"></button>`).join('');
  $$('#papers button').forEach((b) => (b.onclick = () => { repaper(S.doc, b.dataset.sheet); colours(); commit(); }));
  $$('#styles button').forEach((b) => (b.onclick = () => {
    const k = b.dataset.style, sheet = S.doc.crop || S.sel?.l !== undefined; change({ neg: k === 'cut', flip: k === 'swap' || undefined, style: k === 'cut' || k === 'swap' || k === 'solid' ? (sheet && (S.sel ? S.sel.l !== undefined : true) ? 'shape' : 'solid') : k });
  }));
  $$('#lap button').forEach((b) => (b.onclick = () => change({ over: b.dataset.n === '1' || undefined, lay: undefined })));
  $('#turn').onclick = () => turnPiece(); $('#made').onclick = remake;
  $('#pieces').innerHTML = Object.keys(PIECES).map((k) => `<button data-piece="${k}" aria-label="add a ${k}"><svg viewBox="-12 -12 24 24" aria-hidden="true">${ICON[k]}</svg></button>`).join('');
  $$('#pieces button').forEach((b) => {
    b.onclick = () => addPiece(b.dataset.piece);
    // or pull it straight onto the sheet
    let from = null; b.onpointerdown = (e) => { from = [e.clientX, e.clientY]; try { b.setPointerCapture(e.pointerId); } catch { /* synthetic */ } };
    b.onpointermove = (e) => {
      if (!from || Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 12 || hold) return; if (small() && Math.abs(e.clientY - from[1]) < 12) return; from = null; hands();
      if (S.mat !== 'print') return; const at = toBoard(e.clientX, e.clientY), c = addPiece(b.dataset.piece, [at.x, at.y]), p = { sx: e.clientX, sy: e.clientY, ...toBoard(e.clientX, e.clientY) };
      prev = p; hold = { z: 0, id: e.pointerId, p, x: e.clientX, y: e.clientY, far: true, run: 20, t1: performance.now(), touch: e.pointerType === 'touch', pen: [e.clientX, e.clientY], t: performance.now(), b: B(), kind: 'letter', l: c.l, c0: c }; fingers.set(e.pointerId, [e.clientX, e.clientY]);
      b.releasePointerCapture?.(e.pointerId); pc.setPointerCapture(e.pointerId); b.onclick = (q) => { q.preventDefault(); b.onclick = () => addPiece(b.dataset.piece); }; setTimeout(() => { b.onclick = () => addPiece(b.dataset.piece); }, 900);
    };
    b.onpointerup = b.onpointercancel = () => { from = null; };
  });
  $$('#echo button').forEach((b) => (b.onclick = () => change({ echo: +b.dataset.n })));
  $$('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
  $$('[data-mat]').forEach((b) => (b.onclick = () => setMat(b.dataset.mat)));
  $$('[data-step]').forEach((b) => (b.onclick = () => { const [k, d] = b.dataset.step.split(','); grow(k, +d); }));
  $$('#shape button').forEach((b) => (b.onclick = () => { S.shape = +b.dataset.shape; ui(); }));
  $('#w').oninput = (e) => change({ w: +e.target.value });
  $('#r').oninput = (e) => setSize(+e.target.value);
  $('#undo').onclick = () => step(past, future); $('#redo').onclick = () => step(future, past);
  $('#front').onclick = () => shift(true); $('#back').onclick = () => shift(false); $('#del').onclick = drop;
  $('#clear').onclick = clear;
  $('#weave').onclick = () => (app.classList.contains('writing') ? say.blur() : say.value.trim() && S.mat !== 'print' ? send() : reweave());
  say.oninput = () => { if (!say.isComposing) { spell(say.value); pill(); } };
  say.onfocus = () => { hint(''); closePops(); if (small()) writing(true); };
  say.onblur = () => { writing(false); if (S.run || S.word) { commit(true); S.run = false; } };
  say.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); say.blur(); } };
  window.visualViewport?.addEventListener('resize', () => { if (app.classList.contains('writing')) { S.soft = fit = true; dirty = true; scrollTo(0, 0); } });
  $('#sound').onclick = () => { const on = sound.toggle(); press($('#sound'), on); if (on) { B().cords.forEach((c, i) => setTimeout(() => ring(c, 10, 0.7), i * 130)); hint('drag across the cords to play', 3200); } };
  $('#save').onclick = () => S.again ? (again => { S.again = null; $('#save').textContent = 'save'; hint(''); again(); })(S.again) : S.saving ? (S.saving.stop = true) : pop('#save', '#savebox'); $('#help').onclick = () => pop('#help', '#helpbox');
  $('#edit').onclick = () => { const on = app.classList.toggle('editing'); hint(''); $('#edit').textContent = on ? 'done' : 'edit'; $('#edit').setAttribute('aria-expanded', on); S.soft = fit = true; };
  swipeAway();
  $$('[data-save]').forEach((b) => (b.onclick = () => doSave(b.dataset.save)));
  $('#file').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const o = JSON.parse(await f.text()); const doc = o.format === 'ahof-project' ? importClassic(o) : decode(JSON.stringify(o.ahof)); if (!doc.boards.length) throw 0; enter(doc); if (o.mat && o.mat !== S.mat) setMat(o.mat); colours(); commit(); ui(); } catch { hint('that is not an a.hof drawing', 3500); }
  };
  const P = $('#plates');
  for (const n of [0, 1, 2, 7]) { const b = document.createElement('button'), c = document.createElement('canvas'), d = numbered('', n); b.setAttribute('aria-label', 'poster'); c.width = 150; c.height = 210; sheetThumb(c, d); b.append(c); b.onclick = () => { S.p = n; enter(numbered('', n)); colours(); commit(); ui(); hint(''); }; P.append(b); }
  PLATES.forEach((p, i) => { if (p.sign || p.letters) return; const b = document.createElement('button'); b.setAttribute('aria-label', p.name); const c = document.createElement('canvas'); c.width = 150; c.height = 210; const d = plate(p, true); sheetThumb(c, d); b.append(c); b.onclick = () => usePlate(i); P.append(b); });

  // a mouse click leaves no focus behind, so space keeps meaning play
  document.addEventListener('click', (e) => { const b = e.target.closest?.('button'); if (b) { hands(); if (e.detail > 0) { b.blur(); if (document.activeElement?.closest?.('.foot')) document.activeElement.blur(); } if (!b.closest('.pop') && !b.matches('#save,#help')) closePops(); } });
  addEventListener('keydown', (e) => {
    hands();
    if (hold && e.key !== 'Escape' && !'123'.includes(e.key)) return; // one thing at a time
    if (e.repeat && !'[]zZ'.includes(e.key) && !e.key.startsWith('Arrow')) return;
    if (document.activeElement === pc && onBoard(e)) { e.preventDefault(); return; }
    if (e.target.matches?.('input[type=range]') && e.key.startsWith('Arrow')) return;
    const k = e.key.toLowerCase(), mod = e.metaKey || e.ctrlKey;
    if (k === 'z') { e.preventDefault(); return e.shiftKey ? step(future, past) : step(past, future); }
    if (mod || e.altKey) return;
    if (k === ' ' && e.target.matches?.('button')) return;
    const f = { d: () => setTool('draw'), m: () => setTool('move'), k: () => setTool('pluck'), 1: () => setMat('print'), 2: () => setMat('cord'), 3: () => setMat('light'), w: reweave, r: () => turnPiece(e.shiftKey ? -Math.PI / 12 : Math.PI / 12),
      '[': () => change({ w: Math.max(4, target().w - 2) }), ']': () => change({ w: Math.min(70, target().w + 2) }), ',': () => turn((S.at - 1 + S.doc.boards.length) % S.doc.boards.length), '.': () => turn((S.at + 1) % S.doc.boards.length),
      ' ': () => (S.play ? stop() : play()), delete: drop, backspace: drop, 0: straighten, h: () => { if (embed) return; app.classList.toggle('bare'); fit = true; }, escape: () => { if (S.wall || S.hanging) return takeDown(); if (S.saving) { S.saving.stop = true; return; } const o = app.classList.contains('popped'); closePops(true); if (o) return; cancel(); S.path = []; if (app.classList.contains('bare') && !embed) { app.classList.remove('bare'); fit = true; } pick(null); } }[k];
    if (f) { e.preventDefault(); f(); }
  });
  addEventListener('resize', () => { fit = true; dirty = true; if (!app.classList.contains('writing') && !S.wall && !S.hanging) relay(); });
  addEventListener('hashchange', () => { if (!openLink() && S.guest && past.length) step(past, future); }); // back brings your own drawing back
  pc.addEventListener('focus', () => { if (pc.matches(':focus-visible') && S.key == null) { S.key = B().pegs.findIndex((g) => !g.off); dirty = true; } });
  pc.addEventListener('blur', () => { dirty = true; });
  $('#fit').onclick = straighten; wallHands();
}

/* the edit sheet follows a finger pulling it down, and closes */
function swipeAway() {
  const el = $('#side'), box = $('.scroll'); let from = null, d = 0;
  el.addEventListener('touchstart', (e) => { from = small() && box.scrollTop <= 0 && e.touches.length === 1 && !e.target.closest('input, .plates') ? [e.touches[0].clientX, e.touches[0].clientY] : null; d = 0; }, { passive: true });
  el.addEventListener('touchmove', (e) => { if (!from) return; const x = e.touches[0].clientX - from[0], y = e.touches[0].clientY - from[1]; if (!d && (y < 6 || Math.abs(x) > y)) { if (Math.hypot(x, y) > 12) from = null; return; } d = Math.max(0, y); el.style.transform = `translateY(${d}px)`; $('#edit').style.opacity = 0; }, { passive: true });
  const end = () => { if (!from) return; from = null; el.style.transition = 'transform .2s ease-out'; const shut = d > 60; el.style.transform = shut ? 'translateY(100%)' : ''; setTimeout(() => { el.style.transition = el.style.transform = $('#edit').style.opacity = ''; if (shut) $('#edit').click(); }, d ? 200 : 0); d = 0; };
  el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
}

/* drawing by keyboard: arrows walk the pegs, enter picks them up, enter on the first one closes */
function onBoard(e) {
  const P = B().pegs, dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (dir) {
    stop();
    const g = P[S.key ?? P.findIndex((q) => !q.off)]; let best = S.key ?? P.indexOf(g), d = 1e9;
    if (S.key != null) P.forEach((q, i) => { if (q.off || q === g) return; const x = q.x - g.x, y = q.y - g.y, f = x * dir[0] + y * dir[1], s = Math.abs(x * dir[1]) + Math.abs(y * dir[0]); if (f > 8 && f + s * 2.4 < d) { d = f + s * 2.4; best = i; } });
    S.key = best; dirty = true; if (S.path.length === 0) hint('enter picks up a peg', 2600); return true;
  }
  if (e.key !== 'Enter' || S.key == null) return false;
  stop();
  if (S.path.length && (S.path[0] === S.key || S.path[S.path.length - 1] === S.key)) {
    settle(); const c = cord(band.around(S.path, P), { ...S.next }); S.path = []; if (c.neg || c.style === 'shape') c.style = 'solid';
    B().cords.push(c); if (c.neg && !cutsSomething(c, B())) { B().cords.pop(); hint('nothing there to cut', 2600); } else { ring(c, 17, 0.7); hint(''); commit(); }
  } else { S.path.push(S.key); hint(S.path.length === 1 ? 'keep going. enter twice to close' : '', 3000); }
  dirty = true; return true;
}

async function doSave(kind) {
  closePops(); settle();
  if (kind === 'open') return $('#file').click();
  if (kind === 'link') {
    const url = linkTo();
    try { await navigator.clipboard.writeText(url); hint('link copied', 2200); } catch { prompt('copy this link', url); }
    return;
  }
  stop();
  // work from a copy: you can keep drawing while it saves
  const job = (S.saving = { stop: false }), copy = { doc: decode(encode(S.doc)), at: S.at, mat: S.mat, shape: S.shape };
  $('#save').textContent = 'stop';
  try { const said = await save(kind, { small: matchMedia('(pointer: coarse)').matches, S: copy, look: { ...look }, job, hint, paintBoard, extent, leaf: leaf(), pace, need3d }); if (said?.again) { S.again = said.again; hint('tap share', 6000); } else hint(said || '', 2600); } catch (e) { console.error(e); hint('that didn\u2019t save. try again', 3000); }
  S.saving = null; $('#save').textContent = S.again ? 'share' : 'save'; if (document.activeElement === document.body) $('#save').focus({ focusVisible: false });
  touch();
}

/* A shared drawing opens as one more step, so undo brings your own back. */
function openLink() {
  if (location.hash.length < 4) return false;
  let h; try { h = fromHash(location.hash.slice(1)); } catch { hint('that link is broken', 3000); return false; }
  const own = S.doc ? now : saved && encode(saved.doc);
  S.guest = true; enter(h.doc); if (own) past.push([own, 0]); now = encode(S.doc); future = [];
  if (S.mat !== h.mat) setTimeout(() => S.touched || setMat(h.mat), calm.matches ? 0 : 900);
  colours(); ui(); return true;
}

/* ---- start ---- */
build();
let saved = null, first = true;
try { const t = localStorage.getItem('ahof'); if (t) saved = { mat: { p: 'print', c: 'cord', l: 'light' }[t[0]], doc: decode(t.slice(2)) }; } catch { /* start fresh */ }
let liked = null; try { liked = { p: 'print', c: 'cord', l: 'light' }[localStorage.getItem('ahof-mat')]; } catch { /* no storage */ }
const asked = query.get('mat'), upright = small() && innerHeight > innerWidth;
const called = clean(query.get('w') || '').trim(); // a word someone sent
if (openLink()) first = false;
else if (query.has('p')) { S.guest = true; S.p = Math.min(99999, Math.max(0, parseInt(query.get('p')) || 0)); enter(numbered(called, S.p)); if (called) { S.word = called; S.code = encode(S.doc); } }
else if (called) { S.guest = true; enter(wordDoc(called)); S.word = called; S.lines = lines(called, free()).join('/'); S.code = encode(S.doc); }
else if (saved && !query.has('fresh') && !query.has('plate')) { enter(saved.doc); first = false; }
else if (!query.has('plate')) { S.guest = true; S.p = 0; enter(numbered('', 0)); }
else {
  last_plate = Math.max(0, PLATES.findIndex((q) => q.id === query.get('plate')));
  S.guest = true; // nothing of yours is replaced until you draw
  const q = PLATES[last_plate]; enter(plate(q, upright), true);
  Object.assign(S.next, { ink: q.inks[0], w: q.w || 26, style: q.style || 'line', echo: q.echo || 0 });
}
if (embed) { app.classList.add('bare', 'embed'); pc.addEventListener('click', () => app.classList.add('awake')); }
if (!now) now = encode(S.doc); colours(); ui();
requestAnimationFrame(tick);
{ const l = document.createElement('link'); l.rel = 'preload'; l.as = 'script'; l.href = 'stage3d.js'; if (!embed || (asked && asked !== 'print')) setTimeout(() => document.head.append(l), 300); } // so the first tap on cord finds it ready
// the opening: it weaves as print, stands up, and the lights go out. A hand on anything stops the show.
const inked = first && !!S.doc.crop, show = first && !asked && !query.has('p') && (called || !liked) && !query.has('plate'), want = asked || (query.has('p') ? 'print' : !called && liked) || (first ? 'print' : saved && saved.mat);
const later_ = (ms, f) => setTimeout(() => { if (!S.touched) f(); }, calm.matches ? 0 : ms);
if (show && !(inked && calm.matches)) { if (!calm.matches) later_(2900, () => setMat('cord')); later_(6200, () => setMat('light')); if (inked && !calm.matches) later_(10400, () => setMat('print')); }
else if (want && want !== 'print') later_(inked ? 2200 : 900, () => setMat(want));
if (first && !embed) setTimeout(() => { if (!S.touched && !S.play) hint((S.first = called ? 'now write yours' : inked ? 'every shape is a cord round pegs. pull one' : 'pull a cord round some pegs')); }, inked && show && !calm.matches ? 12200 : 2600);
$('details').open = small();
window.ahof = { get grip() { return grip; }, next, addPiece, remake, S, view, look, get stage() { return stage; }, setMat, usePlate, tick: draw, strum, encode: () => encode(S.doc) };
