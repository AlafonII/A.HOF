import * as band from './band.js';
import { SHEETS, PLATES, plate, weave, cord, makePegs } from './compose.js';
import { paintArt, paintPegs, itemsOf } from './print.js';
import { encode, decode, toHash, fromHash, importClassic, regrid, morph } from './doc.js';
import * as sound from './sound.js';
import { save } from './export.js';

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const app = $('#app'), pc = $('#print'), sc = $('#stage'), px = pc.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const query = new URLSearchParams(location.search);
const small = () => innerWidth < 900;

/* ---- state ---- */
const S = {
  doc: null, at: 0, mat: 'print', tool: 'draw', sel: null,
  next: { ink: 0, w: 26, style: 'line', neg: false, echo: 0 },
  live: null, ghosts: [], tasks: [], hot: new Set(), play: null, tempo: 1, shape: 0,
};
const B = () => S.doc.boards[S.at];
const view = { k: 1, cx: 0, cy: 0, ox: 0, oy: 0, w: 1, h: 1 };
const look = { rise: 0, lit: 0, px: 0, py: 0, tx: 0, ty: 0, spin: 0, lean: 0 };
let stage = null, stageLoading = null, dpr = 1, dirty = true, geo = true, fit = true, lastMove = performance.now();

/* ---- undo: every step is the drawing itself, as text ---- */
let past = [], future = [], now = '';
function commit() {
  const t = encode(S.doc);
  if (t === now) return;
  if (now) past.push([now, S.at]);
  if (past.length > 200) past.shift();
  future = []; now = t; ui(); touch();
  try { localStorage.setItem('ahof', S.mat[0] + '|' + t); } catch { /* private window */ }
}
function step(from, to) {
  if (!from.length) return;
  settle(); stop();
  to.push([now, S.at]);
  const [t, at] = from.pop();
  now = t; S.doc = decode(t); S.at = Math.min(at, S.doc.boards.length - 1); S.sel = null;
  fit = true; ui(); touch();
}
const touch = () => { dirty = geo = true; };

/* ---- fitting the board into the free part of the window ---- */
function frameView() {
  const sheet = small() && app.classList.contains('editing');
  const w = innerWidth, h = Math.round(innerHeight * (sheet ? 0.46 : 1));
  pc.style.height = sc.style.height = h + 'px';
  dpr = Math.min(2, devicePixelRatio || 1);
  if (pc.width !== Math.round(w * dpr) || pc.height !== Math.round(h * dpr)) { pc.width = Math.round(w * dpr); pc.height = Math.round(h * dpr); if (stage) stage.resize(w, h, dpr); }
  const bare = app.classList.contains('bare');
  const pad = bare ? [0.05 * h, 0.05 * w, 0.05 * h, 0.05 * w] : small() ? [98, 10, sheet ? 10 : 132, 10] : h < 520 ? [62, 230, 70, 20] : [70, 246, 92, Math.max(186, w * 0.145)];
  const P = B().pegs;
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const g of P) { x0 = Math.min(x0, g.x); x1 = Math.max(x1, g.x); y0 = Math.min(y0, g.y); y1 = Math.max(y1, g.y); }
  const m = 62, aw = Math.max(40, w - pad[1] - pad[3]), ah = Math.max(40, h - pad[0] - pad[2]);
  Object.assign(view, { w, h, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, k: Math.min(aw / (x1 - x0 + 2 * m), ah / (y1 - y0 + 2 * m), 1.9), ox: pad[3] + aw / 2, oy: pad[0] + ah / 2 });
}
const toBoard = (x, y) => (look.rise > 0.5 && stage ? stage.pick(x, y, hold ? hold.z : (stage.top || 0) * 0.55) || { x: 0, y: 0 } : { x: (x - view.ox) / view.k + view.cx, y: (y - view.oy) / view.k + view.cy });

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
  if (!c.nodes.length || c.style === 'solid') return;
  const spans = band.outline(c.nodes, true, B().pegs).filter((s) => s.t === 'L' && s.L > 12);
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
const ampOf = (c) => { let a = 0; for (const n of c.nodes) if (n.v) a = Math.max(a, Math.hypot(n.v.x, n.v.u)); return a; };

/* the pointer went from p to q: whatever it crossed, it plucks */
function strum(p, q, t) {
  const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
  if (d < 0.5 || d > 600) return;
  for (const c of B().cords) {
    if (c.hide || c.style === 'solid' || c.closed === false || c.busy) continue;
    for (const s of band.outline(c.nodes, true, B().pegs)) {
      if (s.t !== 'L' || s.L < 14 || (s.n.hit && t - s.n.hit < 70)) continue;
      const ex = s.x1 - s.x0, ey = s.y1 - s.y0, D = dx * ey - dy * ex;
      if (Math.abs(D) < 1e-6) continue;
      const u = ((s.x0 - p.x) * ey - (s.y0 - p.y) * ex) / D, v = ((s.x0 - p.x) * dy - (s.y0 - p.y) * dx) / D;
      if (u < 0 || u > 1 || v < 0.02 || v > 0.98) continue;
      s.n.hit = t;
      const force = Math.min(1, d / 46), side = Math.sign(-Math.sin(s.th) * dx + Math.cos(s.th) * dy) || 1;
      kick(s.n, s.L, 4 + force * 15, v, side);
      sound.pluck(s.L, force, pan(q.x), S.mat);
    }
  }
}

/* ---- finding things ---- */
function cordAt(p, slop) {
  const L = B().cords;
  for (let i = L.length - 1; i >= 0; i--) {
    const c = L[i]; if (c.hide || c.closed === false) continue;
    let best = null, bd = (c.style === 'solid' ? 0 : c.w / 2) + slop;
    for (const s of band.outline(c.nodes, true, B().pegs)) {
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
    if (c.style === 'solid') { const P = new Path2D(); const segs = band.outline(c.nodes, true, B().pegs); if (segs.length) { segs.forEach((s, j) => { if (s.t === 'A') P.arc(s.x, s.y, s.r, s.a0, s.a0 + s.da, s.da < 0); else P.lineTo(s.x1, s.y1); }); px.setTransform(1, 0, 0, 1, 0, 0); if (px.isPointInPath(P, p.x, p.y)) return { c, n: null }; } }
  }
  return null;
}
function pegAt(p) { const P = B().pegs; for (let i = 0; i < P.length; i++) if (!P[i].off && Math.hypot(p.x - P[i].x, p.y - P[i].y) < Math.max(14, P[i].r)) return i; return -1; }

/* ---- letting a cord go: it snaps tight over a few frames, then rings ---- */
function letGo(c, done) {
  c.busy = true;
  const pegs = B().pegs;
  const run = () => {
    let more = true;
    for (let i = 0; i < 9 && more; i++) more = band.releaseStep(c.nodes, pegs);
    touch();
    if (more) return true;
    c.busy = false;
    if (!c.nodes.length) B().cords = B().cords.filter((q) => q !== c);
    else ring(c, 13, 0.7);
    done && done();
    return false;
  };
  S.tasks.push(run);
}
/* finish anything still moving, at once */
function settle() {
  if (S.live) { const c = S.live; S.live = null; if (c.closed === false) B().cords = B().cords.filter((q) => q !== c); }
  for (let g = 0; S.tasks.length && g < 5000; g++) S.tasks = S.tasks.filter((t) => t());
  S.ghosts = [];
  for (const b of S.doc.boards) for (const c of b.cords) c.part = undefined;
}

/* ---- pointer ---- */
let hold = null, prev = null, touches = 0;
const at = (e) => ({ sx: e.clientX, sy: e.clientY, ...toBoard(e.clientX, e.clientY) });

pc.addEventListener('pointerdown', (e) => {
  if (e.button > 0 && e.button !== 2) return;
  closePops();
  touches++;
  if (touches > 1) { cancel(); return; }
  stop();
  const p = at(e); prev = p; lastMove = performance.now();
  try { pc.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
  hold = { z: ((stage && stage.top) || 0) * 0.55, id: e.pointerId, p, x: e.clientX, y: e.clientY, far: false };
  if (e.button === 2) { hold.kind = 'orbit'; return; }
  if (S.tool === 'draw') {
    settle();
    // never start exactly on a peg's centre: the side would be a coin toss
    const g = pegAt(p); let s = { x: p.x, y: p.y };
    if (g >= 0) { const q = B().pegs[g], d = Math.hypot(p.x - q.x, p.y - q.y), m = q.r * 0.3; if (d < m) s = d < 0.5 ? { x: q.x - m, y: q.y - m * 0.2 } : { x: q.x + ((p.x - q.x) / d) * m, y: q.y + ((p.y - q.y) / d) * m }; }
    const a = band.node(-1, 1, 0, s.x, s.y), b = band.node(-1, 1, 0, s.x + 0.01, s.y);
    const c = cord([a, b], { ...S.next }); if (c.neg) c.style = 'solid';
    c.closed = false; hold.kind = 'draw'; hold.c = c; hold.end = b; S.live = c;
  } else if (S.tool === 'move') {
    const slop = e.pointerType === 'mouse' ? 4 / view.k : 12 / view.k;
    const hit = cordAt(p, slop), g = pegAt(p);
    const deep = g >= 0 && Math.hypot(p.x - B().pegs[g].x, p.y - B().pegs[g].y) < B().pegs[g].r * 0.62;
    if (g >= 0 && (deep || !hit || !hit.n)) { hold.kind = 'peg'; hold.g = g; hold.dx = B().pegs[g].x - p.x; hold.dy = B().pegs[g].y - p.y; S.hot.add(g); hold.also = hit; }
    else if (hit) { hold.kind = 'cord'; hold.hit = hit; pick(hit.c); }
    else { hold.kind = 'orbit'; pick(null); }
  } else hold.kind = 'pluck';
  app.classList.add('held');
  touch();
});

pc.addEventListener('pointermove', (e) => {
  lastMove = performance.now();
  look.tx = (e.clientX / view.w - 0.5) * 2; look.ty = (e.clientY / view.h - 0.5) * 2;
  if (!hold) {
    if (e.pointerType === 'mouse') { const p = at(e); if (prev) strum(prev, p, lastMove); prev = p; }
    dirty = true; return;
  }
  if (e.pointerId !== hold.id) return;
  if (Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 5) hold.far = true;
  const list = e.getCoalescedEvents ? e.getCoalescedEvents() : []; if (!list.length) list.push(e);
  if (hold.kind === 'orbit') {
    look.spin = Math.max(-0.9, Math.min(0.9, look.spin + (e.clientX - prev.sx) * 0.004)); look.lean = Math.max(-0.62, Math.min(0.45, look.lean + (e.clientY - prev.sy) * -0.003));
    prev = { sx: e.clientX, sy: e.clientY }; dirty = true; return;
  }
  for (const q of list) {
    const p = at(q);
    if (hold.kind === 'draw' && hold.far) {
      const c = hold.c; if (!B().cords.includes(c)) { B().cords.push(c); hint(''); }
      const n = c.nodes.length; band.moveFree(c.nodes, false, hold.end, p.x, p.y, B().pegs);
      if (c.nodes.length > n) { sound.pluck(90, 0.12, pan(p.x), 'print'); if (e.pointerType === 'touch' && navigator.vibrate) navigator.vibrate(6); }
      S.hot = new Set(c.nodes.filter((k) => k.p >= 0).map((k) => k.p)); touch();
    } else if (hold.kind === 'peg' && hold.far) { movePeg(hold.g, p.x + hold.dx, p.y + hold.dy); touch(); }
    else if (hold.kind === 'cord' && hold.far) {
      if (!hold.f) grab(p);
      if (hold.f) { band.moveFree(hold.hit.c.nodes, true, hold.f, p.x, p.y, B().pegs); touch(); }
    } else if (hold.kind === 'pluck') strum(prev, p, performance.now());
    prev = p;
  }
});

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
  hold.f = q; band.solve(c.nodes, true, B().pegs);
}

function movePeg(i, x, y) {
  const P = B().pegs, g = P[i];
  for (let guard = 0; guard < 400; guard++) {
    const dx = x - g.x, dy = y - g.y, L = Math.hypot(dx, dy); if (L < 0.05) break;
    const k = Math.min(1, 3 / L); let nx = g.x + dx * k, ny = g.y + dy * k;
    for (let r = 0; r < 3; r++) P.forEach((q, j) => { if (j === i || q.off) return; const ex = nx - q.x, ey = ny - q.y, D = Math.hypot(ex, ey) || 1, m = q.r + g.r + 5; if (D < m) { nx = q.x + (ex / D) * m; ny = q.y + (ey / D) * m; } });
    if (Math.hypot(nx - g.x, ny - g.y) < 0.02) break;
    if (P.some((q, j) => j !== i && !q.off && Math.hypot(nx - q.x, ny - q.y) < q.r + g.r + 3)) break;
    g.x = nx; g.y = ny;
    for (const c of B().cords) band.solve(c.nodes, c.closed !== false, P);
    if (k === 1) break;
  }
}

function release(e) {
  touches = Math.max(0, touches - 1);
  if (!hold || e.pointerId !== hold.id) return;
  const h = hold; hold = null; app.classList.remove('held'); S.hot = new Set();
  if (h.kind === 'draw') {
    const c = h.c; S.live = null;
    if (!h.far) { const hit = cordAt(h.p, 6 / view.k); pick(hit && hit.c); if (hit) ring(hit.c, 6, 0.4); touch(); return; }
    c.busy = true;
    // the loose end runs home, then the whole cord snaps tight
    const a = c.nodes[0], b = h.end;
    S.tasks.push(() => {
      const d = Math.hypot(a.x - b.x, a.y - b.y), s = Math.max(26, d * 0.24); touch();
      if (d > s) { band.moveFree(c.nodes, false, b, b.x + ((a.x - b.x) / d) * s, b.y + ((a.y - b.y) / d) * s, B().pegs); return true; }
      band.close(c.nodes, B().pegs); c.closed = undefined;
      letGo(c, commit); return false;
    });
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
  if (h.kind === 'draw') { B().cords = B().cords.filter((c) => c !== h.c); S.live = null; }
  if (h.kind === 'cord' && h.f) letGo(h.hit.c, commit);
  if (h.kind === 'peg' && h.far) commit();
  touch();
}
pc.addEventListener('pointerup', release);
pc.addEventListener('pointercancel', (e) => { touches = Math.max(0, touches - 1); if (hold && e.pointerId === hold.id) cancel(); });
pc.addEventListener('pointerleave', () => { if (!hold) prev = null; });
pc.addEventListener('contextmenu', (e) => e.preventDefault());

pc.addEventListener('dblclick', (e) => {
  if (S.tool !== 'move') return;
  const p = at(e), g = pegAt(p), P = B().pegs; settle();
  if (g >= 0) {
    if (P.filter((q) => !q.off).length < 3) return;
    const hit = B().cords.filter((c) => c.nodes.some((n) => n.p === g));
    for (const c of hit) band.loosen(c.nodes, g, P);
    P[g].off = true;
    if (hit.length) hit.forEach((c, i) => letGo(c, i === hit.length - 1 ? commit : null)); else commit();
  } else if (!cordAt(p, 4 / view.k)) {
    let r = B().r; for (const q of P) if (!q.off) r = Math.min(r, Math.hypot(p.x - q.x, p.y - q.y) - q.r - 5);
    if (r < 6) return;
    const back = P.findIndex((q) => q.off && Math.hypot(p.x - q.x, p.y - q.y) < 45);
    if (back >= 0) { P[back].off = undefined; P[back].r = r; P[back].x = p.x; P[back].y = p.y; } else P.push({ x: Math.round(p.x), y: Math.round(p.y), r: Math.round(r * 10) / 10 });
    for (const c of B().cords) band.solve(c.nodes, true, P);
    commit();
  }
  touch();
});

/* ---- bringing in a whole new drawing: the old one unravels, the new one weaves itself ---- */
function enter(doc, mat) {
  if (S.doc) { settle(); stop(); }
  if (S.doc && !calm.matches) S.ghosts = itemsOf(B()).filter((i) => i.segs.length && i.c.style !== 'solid').map((i) => ({ ...i, part: 1 }));
  S.doc = doc; S.at = 0; S.sel = null; fit = true;
  if (mat) setMat(mat);
  weaveIn();
  if (doc.boards.length > 1) S.tasks.push(waitThen(1500, play));
}
function weaveIn() {
  if (calm.matches) return touch();
  const list = B().cords, t0 = performance.now(), each = Math.min(1150, 600 + list.length * 90), gap = 190;
  list.forEach((c) => (c.part = 0));
  S.tasks.push(() => {
    const t = performance.now() - t0; let more = false;
    list.forEach((c, i) => {
      if (c.part === undefined) return;
      const u = Math.min(1, Math.max(0, (t - 120 - i * gap) / each)), was = c.part;
      c.part = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
      if (u >= 1) { c.part = undefined; if (was < 1) ring(c, 12, 0.6); } else more = true;
    });
    touch(); return more;
  });
}
const waitThen = (ms, fn) => { const t0 = performance.now(); return () => { if (performance.now() - t0 < ms) return true; fn(); return false; }; };

/* ---- boards ---- */
function play() {
  if (S.doc.boards.length < 2) return;
  settle(); pick(null);
  S.play = { i: S.at, t0: performance.now(), m: null }; ui();
}
function stop() { if (!S.play) return; S.at = S.play.i; S.play = null; ui(); touch(); }
function playing(t) {
  const p = S.play, n = S.doc.boards.length, still = 520 / S.tempo, go = 780 / S.tempo;
  let e = t - p.t0;
  if (e > still + go) { p.i = (p.i + 1) % n; p.t0 = t; p.m = null; e = 0; if (sound.on) { const s = itemsOf(S.doc.boards[p.i]).flatMap((i) => i.segs).filter((q) => q.t === 'L').sort((a, b) => b.L - a.L); s.slice(0, 3).forEach((q, k) => sound.pluck(q.L, 0.5, 0, S.mat, k * 0.05)); } S.at = p.i; marks(); }
  p.m ||= morph(S.doc.boards[p.i], S.doc.boards[(p.i + 1) % n], S.doc.sheet);
  const u = Math.max(0, Math.min(1, (e - still) / go));
  return u === 0 ? null : p.m(u < 0.5 ? 16 * u ** 5 : 1 - (-2 * u + 2) ** 5 / 2);
}

/* ---- the frame ---- */
let last = performance.now();
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const go = { rise: { a: 0, b: 0, t0: 0, d: 1 }, lit: { a: 0, b: 0, t0: 0, d: 1 } };
const aimAt = (k, b, d) => { go[k] = { a: look[k], b, t0: performance.now(), d: calm.matches ? 1 : d }; };

export function scene(t = performance.now()) {
  const m = S.play && playing(t);
  if (m) return { items: m.items, pegs: m.pegs, moving: true };
  const items = itemsOf(B());
  for (const i of items) { i.part = i.c.part; i.amp = ampOf(i.c); }
  return { items: [...S.ghosts, ...items], pegs: B().pegs };
}

function tick(t) {
  requestAnimationFrame(tick);
  if (document.hidden) { last = t; return; }
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (fit) { frameView(); fit = false; touch(); }
  if (S.tasks.length) { const run = S.tasks; S.tasks = []; const keep = run.filter((f) => f()); S.tasks = [...keep, ...S.tasks]; }
  if (S.ghosts.length) { for (const g of S.ghosts) g.part = Math.max(0, g.part - dt * 3.4); S.ghosts = S.ghosts.filter((g) => g.part > 0.01); touch(); }
  if (vibrate(dt)) touch();
  if (S.play) touch();
  for (const k of ['rise', 'lit']) {
    const g = go[k]; if (look[k] === g.b) continue;
    const u = Math.min(1, Math.max(0, (t - g.t0) / g.d));
    let v = g.a + (g.b - g.a) * ease(u);
    // neon does not fade in, it stutters
    if (k === 'lit' && g.b === 1 && u < 1) v = u < 0.18 ? 0 : u < 0.24 ? 0.7 : u < 0.36 ? 0.08 : u < 0.44 ? 0.85 : u < 0.52 ? 0.25 : 0.5 + 0.5 * ((u - 0.52) / 0.48);
    look[k] = u >= 1 ? g.b : v; touch();
  }
  // 3d keeps breathing for a while after the last touch, then rests
  if (look.rise > 0) {
    const idle = t - lastMove > 25000, sway = calm.matches ? 0 : 1;
    if (!idle && sway && !hold) {
      const auto = matchMedia('(hover: none)').matches;
      const gx = auto ? Math.sin(t / 2600) * 0.8 : look.tx, gy = auto ? Math.cos(t / 3300) * 0.6 : look.ty;
      const f = 1 - Math.exp(-dt * 3.2); look.px += (gx - look.px) * f; look.py += (gy - look.py) * f; dirty = true;
    }
  }
  if (!dirty) return;
  draw(t); dirty = geo = false;
}

function draw(t) {
  const s = scene(t), flat = 1 - Math.min(1, Math.max(0, (look.rise - 0.02) / 0.2));
  if (stage && look.rise > 0) {
    const up = look.rise, w = Math.max(0, (up - 0.15) / 0.85), tall = small() && view.h > view.w;
    stage.tilt = [w * ((tall ? 0.44 : 0.5) + look.lean + look.py * -0.07), w * ((tall ? 0.1 : 0.2) + look.spin + look.px * 0.07)];
    stage.rise = Math.max(0.04, up);
    const lift = 1 - w * (tall ? 0.1 : 0.06);
    Object.assign(stage.view, view, { k: view.k * lift, oy: view.oy + w * view.h * 0.012 });
    stage.aim();
    if (geo || stage.lit !== look.lit) { stage.lit = look.lit; stage.set({ items: s.items, pegs: s.pegs, sheet: S.doc.sheet, hot: S.hot }); }
    stage.render();
  }
  pc.style.opacity = flat;
  if (flat > 0) {
    px.setTransform(1, 0, 0, 1, 0, 0); px.fillStyle = SHEETS[S.doc.sheet].paper; px.fillRect(0, 0, pc.width, pc.height);
    paintBoard(px, s, view, dpr, S.doc.sheet, 1, S.hot, S.sel);
  }
}

/* art goes on its own layer so a cut opens onto the paper, not through it */
const layer = document.createElement('canvas');
export function paintBoard(ctx, s, v, scale, sheet, pegs, hot, sel) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const cuts = s.items.some((i) => i.c.neg);
  let a = ctx;
  if (cuts) { if (layer.width !== w || layer.height !== h) { layer.width = w; layer.height = h; } a = layer.getContext('2d'); a.setTransform(1, 0, 0, 1, 0, 0); a.clearRect(0, 0, w, h); }
  const k = v.k * scale, m = [k, 0, 0, k, v.ox * scale - v.cx * k, v.oy * scale - v.cy * k];
  if (pegs) { ctx.setTransform(...m); paintPegs(ctx, s.pegs, SHEETS[sheet].ink, 0.75 * pegs, hot, 1 / v.k); }
  a.setTransform(...m); paintArt(a, s.items, sheet);
  if (cuts) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = SHEETS[sheet].blend; ctx.drawImage(layer, 0, 0); ctx.globalCompositeOperation = 'source-over'; }
  if (sel) {
    const it = s.items.find((i) => i.c === sel);
    if (it) { ctx.setTransform(...m); ctx.beginPath(); it.segs.forEach((q) => { if (q.t === 'A') ctx.arc(q.x, q.y, q.r, q.a0, q.a0 + q.da, q.da < 0); else ctx.lineTo(q.x1, q.y1); }); ctx.closePath(); ctx.setLineDash([5 / v.k, 5 / v.k]); ctx.lineWidth = 2 / v.k; ctx.strokeStyle = SHEETS[sheet].paper; ctx.stroke(); ctx.lineDashOffset = 5 / v.k; ctx.strokeStyle = SHEETS[sheet].ink; ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0; }
  }
}

/* ---- material ---- */
export function need3d() {
  if (stage) return Promise.resolve(stage);
  stageLoading ||= new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = 'stage3d.js'; s.onerror = no;
    s.onload = () => { try { stage = new window.AhofStage(sc); stage.resize(view.w, view.h, dpr); fit = true; ok(stage); } catch (e) { no(e); } };
    document.head.append(s);
  });
  return stageLoading;
}
function setMat(m) {
  const was = S.mat; S.mat = m; ui(); colours();
  if (m === 'print') { aimAt('rise', 0, 900); aimAt('lit', 0, 400); return; }
  need3d().then(() => {
    if (S.mat !== m) return;
    if (look.rise < 1) aimAt('rise', 1, 1250);
    aimAt('lit', m === 'light' ? 1 : 0, m === 'light' ? 1000 : 500);
    if (m === 'light') go.lit.t0 += was === 'print' && look.rise < 1 && !calm.matches ? 750 : 0;
    colours(); touch();
  }).catch(() => { S.mat = 'print'; ui(); colours(); hint('no 3d on this device'); });
}
function colours() {
  const s = SHEETS[S.doc.sheet], dark = S.mat === 'light', r = document.documentElement.style;
  r.setProperty('--paper', dark ? '#08090A' : s.paper); r.setProperty('--ink', dark ? '#FAFCFD' : s.ink);
  $('meta[name=theme-color]').content = dark ? '#08090A' : s.paper;
}

/* ---- interface ---- */
const target = () => S.sel || S.next;
function pick(c) { S.sel = c || null; ui(); touch(); }
function change(o) {
  const c = target(); Object.assign(c, o); Object.assign(S.next, { ink: c.ink, w: c.w, style: c.style, neg: c.neg, echo: c.echo });
  ui(); touch(); if (S.sel) later();
}
let timer; const later = () => { clearTimeout(timer); timer = setTimeout(commit, 350); };
const press = (el, on) => el.setAttribute('aria-pressed', on);

function ui() {
  if (!S.doc) return;
  const c = target(), s = SHEETS[S.doc.sheet];
  $('#who').textContent = S.sel ? 'this cord' : 'next cord';
  $('#sel').hidden = !S.sel;
  $$('[data-tool]').forEach((b) => press(b, b.dataset.tool === S.tool)); app.dataset.t = S.tool;
  $$('[data-mat]').forEach((b) => press(b, b.dataset.mat === S.mat));
  $$('#inks button').forEach((b, i) => { b.firstChild.style.setProperty('--c', s.inks[i]); press(b, c.ink === i && !c.neg); });
  $$('#styles button').forEach((b) => press(b, b.dataset.style === (c.neg ? 'cut' : c.style)));
  $$('#echo button').forEach((b) => press(b, +b.dataset.n === c.echo));
  $$('#papers button').forEach((b) => press(b, b.dataset.sheet === S.doc.sheet));
  $$('#shape button').forEach((b) => press(b, +b.dataset.shape === S.shape));
  $('#w').value = c.w; $('#r').value = B().r; $('#cols').textContent = S.doc.cols || '·'; $('#rows').textContent = S.doc.rows || '·';
  $('#undo').disabled = !past.length; $('#redo').disabled = !future.length;
  $$('.anim').forEach((b) => (b.hidden = S.doc.boards.length < 2));
  strip();
}
function thumb(cv, b, sheet) {
  const n = cv.width, x = cv.getContext('2d'); let x1 = 0, y1 = 0, x0 = 1e9, y0 = 1e9;
  for (const g of b.pegs) { x0 = Math.min(x0, g.x); y0 = Math.min(y0, g.y); x1 = Math.max(x1, g.x); y1 = Math.max(y1, g.y); }
  x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = SHEETS[sheet].paper; x.fillRect(0, 0, n, n);
  paintBoard(x, { items: itemsOf(b), pegs: b.pegs }, { k: n / (Math.max(x1 - x0, y1 - y0) + 130), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, ox: n / 2, oy: n / 2 }, 1, sheet, 0);
}
function strip() {
  const w = $('#boards'), many = S.doc.boards.length > 1; w.textContent = '';
  if (many) S.doc.boards.forEach((b, i) => {
    const e = document.createElement('button'); e.className = 'b'; e.setAttribute('aria-label', 'board ' + (i + 1)); press(e, i === S.at);
    const c = document.createElement('canvas'); c.width = c.height = 92; thumb(c, b, S.doc.sheet); e.append(c); e.onclick = () => turn(i); w.append(e);
  });
  const add = (t, f, l) => { const e = document.createElement('button'); e.className = 't'; e.textContent = t; if (l) e.setAttribute('aria-label', l); e.onclick = f; w.append(e); };
  if (S.doc.boards.length < 12) add(many ? '+' : '+ board', () => { settle(); stop(); const b = decode(encode(S.doc)).boards[S.at]; S.doc.boards.splice(S.at + 1, 0, b); S.at++; S.sel = null; commit(); }, many ? 'add a board' : null);
  if (many) { add('−', () => { settle(); stop(); S.doc.boards.splice(S.at, 1); S.at = Math.max(0, S.at - 1); S.sel = null; commit(); }, 'remove this board'); add(S.play ? 'stop' : 'play', () => (S.play ? stop() : play())); }
}
const marks = () => $$('#boards .b').forEach((e, i) => press(e, i === S.at));
function turn(i) { settle(); stop(); S.at = i; S.sel = null; fit = true; ui(); touch(); }

function setSize(r) {
  settle(); const b = B(); let lim = 46;
  for (let i = 0; i < b.pegs.length; i++) for (let j = i + 1; j < b.pegs.length; j++) if (!b.pegs[i].off && !b.pegs[j].off) lim = Math.min(lim, Math.hypot(b.pegs[i].x - b.pegs[j].x, b.pegs[i].y - b.pegs[j].y) / 2 - 2.5);
  r = Math.min(r, lim);
  while (Math.abs(b.r - r) > 0.01) { b.r += Math.max(-1.5, Math.min(1.5, r - b.r)); for (const g of b.pegs) g.r = b.r; for (const c of b.cords) band.solve(c.nodes, true, b.pegs); }
  touch(); later();
}
function grow(k, d) {
  settle(); stop(); let { cols, rows } = S.doc; if (!cols) cols = rows = 5;
  if (k === 'cols') cols += d; else rows += d;
  if (cols < 2 || rows < 2 || cols > 14 || rows > 14) return;
  regrid(S.doc, cols, rows); S.sel = null; fit = true; commit();
}
let last_plate = 0;
function reweave() {
  settle(); stop();
  const b = B(), { cols, rows } = S.doc; if (!cols) return;
  const old = itemsOf(b).filter((i) => i.segs.length && i.c.style !== 'solid').map((i) => ({ ...i, part: 1 }));
  const n = S.next, solid = n.style === 'solid';
  b.pegs = makePegs(cols, rows, b.r);
  const c0 = Math.floor(Math.random() * 5);
  const area = cols * rows, count = solid ? 3 : Math.max(2, Math.min(6, Math.round(area / 8)));
  b.cords = weave(b, cols, rows, { n: count, w: n.w, style: n.style, echo: n.echo, bulk: solid ? 0.8 : 0.12, inks: Array.from({ length: count }, (_, i) => (c0 + i) % (S.doc.sheet === 'white' ? 5 : S.doc.sheet === 'black' ? 4 : 5)) });
  S.ghosts = calm.matches ? [] : old; S.sel = null; weaveIn(); commit(); hint('');
}
function usePlate(i) {
  last_plate = i; const p = PLATES[i];
  enter(plate(p, small() && innerHeight > innerWidth));
  Object.assign(S.next, { ink: p.inks[0], w: p.w || 26, style: p.style || 'line', neg: false, echo: p.echo || 0 });
  colours(); commit(); ui(); hint('');
}
function clear() { settle(); stop(); S.ghosts = itemsOf(B()).filter((i) => i.c.style !== 'solid' && i.segs.length).map((i) => ({ ...i, part: 1 })); B().cords = []; S.sel = null; commit(); setTool('draw'); hint('pull a cord round some pegs'); }
function drop() { if (!S.sel) return; const c = S.sel; settle(); B().cords = B().cords.filter((q) => q !== c); if (c.style !== 'solid' && c.nodes.length) S.ghosts.push({ ...itemsOf({ cords: [c], pegs: B().pegs })[0], part: 1 }); S.sel = null; commit(); }
function shift(end) { if (!S.sel) return; const c = S.sel, L = B().cords.filter((q) => q !== c); if (end) L.push(c); else L.unshift(c); B().cords = L; commit(); }
function setTool(t) { S.tool = t; if (t !== 'move') S.sel = null; ui(); touch(); }

let hintT; export function hint(t, ms) { const h = $('#hint'); clearTimeout(hintT); if (t) h.textContent = t; h.classList.toggle('on', !!t); if (ms) hintT = setTimeout(() => h.classList.remove('on'), ms); }
function closePops() { for (const [b, p] of [['#save', '#savebox'], ['#help', '#helpbox']]) { $(p).hidden = true; $(b).setAttribute('aria-expanded', false); } }
function pop(b, p) { const open = $(p).hidden; closePops(); $(p).hidden = !open; $(b).setAttribute('aria-expanded', open); }

function build() {
  $('#inks').innerHTML = SHEETS.white.inks.map((_, i) => `<button aria-label="ink ${i + 1}"><i></i></button>`).join('');
  $$('#inks button').forEach((b, i) => (b.onclick = () => change({ ink: i, neg: false })));
  $('#papers').innerHTML = Object.entries(SHEETS).map(([k, s]) => `<button data-sheet="${k}" aria-label="${k}" style="--c:${s.paper}"></button>`).join('');
  $$('#papers button').forEach((b) => (b.onclick = () => { S.doc.sheet = b.dataset.sheet; colours(); commit(); }));
  $$('#styles button').forEach((b) => (b.onclick = () => change(b.dataset.style === 'cut' ? { neg: true, style: 'solid' } : { neg: false, style: b.dataset.style })));
  $$('#echo button').forEach((b) => (b.onclick = () => change({ echo: +b.dataset.n })));
  $$('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
  $$('[data-mat]').forEach((b) => (b.onclick = () => setMat(b.dataset.mat)));
  $$('[data-step]').forEach((b) => (b.onclick = () => { const [k, d] = b.dataset.step.split(','); grow(k, +d); }));
  $$('#shape button').forEach((b) => (b.onclick = () => { S.shape = +b.dataset.shape; ui(); }));
  $('#w').oninput = (e) => change({ w: +e.target.value });
  $('#r').oninput = (e) => setSize(+e.target.value);
  $('#undo').onclick = () => step(past, future); $('#redo').onclick = () => step(future, past);
  $('#front').onclick = () => shift(true); $('#back').onclick = () => shift(false); $('#del').onclick = drop;
  $('#clear').onclick = clear; $('#weave').onclick = reweave;
  $('#sound').onclick = () => { const on = sound.toggle(); $('#sound').textContent = on ? 'sound on' : 'sound off'; press($('#sound'), on); if (on) { B().cords.forEach((c, i) => setTimeout(() => ring(c, 10, 0.7), i * 130)); hint('every cord is a string', 3200); } };
  $('#save').onclick = () => pop('#save', '#savebox'); $('#help').onclick = () => pop('#help', '#helpbox');
  $('#edit').onclick = () => { const on = app.classList.toggle('editing'); $('#edit').textContent = on ? 'done' : 'edit'; $('#edit').setAttribute('aria-expanded', on); fit = true; };
  $$('[data-save]').forEach((b) => (b.onclick = () => doSave(b.dataset.save)));
  $('#file').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const o = JSON.parse(await f.text()); const doc = o.format === 'ahof-project' ? importClassic(o) : decode(JSON.stringify(o.ahof)); if (!doc.boards.length) throw 0; enter(doc, o.mat || 'print'); colours(); commit(); ui(); } catch { hint('that file is not an a.hof drawing', 3500); }
  };
  const P = $('#plates');
  PLATES.forEach((p, i) => { const b = document.createElement('button'); b.setAttribute('aria-label', p.id); const c = document.createElement('canvas'); c.width = c.height = 120; const d = plate(p); thumb(c, d.boards[0], d.sheet); b.append(c); b.onclick = () => usePlate(i); P.append(b); });

  addEventListener('keydown', (e) => {
    if (e.target.matches?.('input[type=range]') && e.key.startsWith('Arrow')) return;
    const k = e.key.toLowerCase(), mod = e.metaKey || e.ctrlKey;
    if (k === 'z') { e.preventDefault(); return e.shiftKey ? step(future, past) : step(past, future); }
    if (mod || e.altKey) return;
    if (k === ' ' && e.target.matches?.('button')) return;
    const f = { d: () => setTool('draw'), m: () => setTool('move'), k: () => setTool('pluck'), 1: () => setMat('print'), 2: () => setMat('cord'), 3: () => setMat('light'), w: reweave,
      '[': () => change({ w: Math.max(4, target().w - 2) }), ']': () => change({ w: Math.min(70, target().w + 2) }), ',': () => turn((S.at - 1 + S.doc.boards.length) % S.doc.boards.length), '.': () => turn((S.at + 1) % S.doc.boards.length),
      ' ': () => (S.play ? stop() : play()), delete: drop, backspace: drop, h: () => { app.classList.toggle('bare'); fit = true; }, escape: () => { closePops(); cancel(); if (app.classList.contains('bare')) { app.classList.remove('bare'); fit = true; } pick(null); } }[k];
    if (f) { e.preventDefault(); f(); }
  });
  addEventListener('resize', () => { fit = true; dirty = true; });
}

async function doSave(kind) {
  closePops(); settle();
  if (kind === 'open') return $('#file').click();
  if (kind === 'link') {
    const url = location.href.split('#')[0] + '#' + toHash(S.doc, S.mat); history.replaceState(null, '', url);
    try { await navigator.clipboard.writeText(url); hint('link copied', 2200); } catch { hint('the link is in the address bar', 3000); }
    return;
  }
  const was = S.at; stop();
  try { await save(kind, { S, view, look, need3d, hint, paintBoard }); } catch (e) { console.error(e); hint('that did not save. try again?', 3000); }
  S.at = was; fit = true; if (stage) stage.resize(view.w, view.h, dpr); touch();
}

/* ---- start ---- */
build();
let saved = null, first = true;
try { const t = localStorage.getItem('ahof'); if (t) saved = { mat: { p: 'print', c: 'cord', l: 'light' }[t[0]], doc: decode(t.slice(2)) }; } catch { /* start fresh */ }
try { if (location.hash.length > 3) { const h = fromHash(location.hash.slice(1)); enter(h.doc); S.mat = h.mat; first = false; } } catch { /* start fresh */ }
if (first && saved && !query.has('fresh')) { enter(saved.doc); S.mat = saved.mat || 'print'; first = false; }
if (first) { const p = PLATES.findIndex((q) => q.id === query.get('plate')); last_plate = Math.max(0, p); enter(plate(PLATES[last_plate], small() && innerHeight > innerWidth)); const q = PLATES[last_plate]; Object.assign(S.next, { ink: q.inks[0], w: q.w || 26, style: q.style || 'line', echo: q.echo || 0 }); }
if (query.has('embed')) app.classList.add('bare');
now = encode(S.doc); colours(); ui();
requestAnimationFrame(tick);
const want = query.get('mat') || (first ? null : S.mat);
if (want === 'print') { /* stay */ } else if (want && want !== 'print') { S.mat = 'print'; setTimeout(() => setMat(want), calm.matches ? 0 : 900); }
else if (first && !calm.matches) {
  // the opening: it weaves as print, then stands up
  setTimeout(() => { if (S.mat === 'print' && !hold && past.length === 0) setMat('cord'); }, 2700);
  setTimeout(() => { if (!past.length && !query.has('embed') && !S.play) hint('pull a cord round some pegs', 6000); }, 4600);
}
window.ahof = { S, view, look, get stage() { return stage; }, setMat, usePlate, tick: draw, strum, encode: () => encode(S.doc) };
