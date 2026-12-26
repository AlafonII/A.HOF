/* Print: flat ink on paper, drawn with exact arcs. */
import { outline, radii, solve, TAU } from './band.js';
import { SHEETS } from './compose.js';

export const tone = (ink, sheet) => (typeof ink === 'string' ? ink : SHEETS[sheet].inks[ink % 7]);
export const inkOf = (c, sheet) => tone(c.ink, sheet);

/* A span's sideways swing at fraction t of its length. */
export const swing = (v, t) => (v ? v.x * Math.sin(Math.PI * t) + v.y * Math.sin(TAU * t) : 0);
const live = (v) => v && Math.abs(v.x) + Math.abs(v.y) > 0.06;

/* Adds a band to a path, `off` units to the side of its centreline. */
export function tracePath(ctx, segs, closed, off = 0) {
  let first = true;
  const to = (x, y) => { if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y); };
  for (const s of segs) {
    if (s.t === 'A') {
      const r = Math.max(0, s.r - Math.sign(s.da) * off);
      if (first) { ctx.moveTo(s.x + r * Math.cos(s.a0), s.y + r * Math.sin(s.a0)); first = false; }
      ctx.arc(s.x, s.y, r, s.a0, s.a0 + s.da, s.da < 0);
    } else if (s.t === 'P') {
      const P = s.pts, m = P.length;
      for (let i = 0; i < m; i++) {
        if (!off) { to(P[i][0], P[i][1]); continue; }
        const a = P[(i - 1 + m) % m], b = P[(i + 1) % m];
        const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
        to(P[i][0] - (dy / L) * off, P[i][1] + (dx / L) * off);
      }
    } else {
      const nx = -Math.sin(s.th), ny = Math.cos(s.th);
      to(s.x0 + nx * off, s.y0 + ny * off);
      if (live(s.n.v)) {
        for (let i = 1; i < 20; i++) {
          const t = i / 20, h = off + swing(s.n.v, t);
          to(s.x0 + (s.x1 - s.x0) * t + nx * h, s.y0 + (s.y1 - s.y0) * t + ny * h);
        }
      }
      to(s.x1 + nx * off, s.y1 + ny * off);
    }
  }
  if (closed) ctx.closePath();
}

export function rails(w, n = 3) {
  // three rails and two gaps, or five and four, whatever the width
  const k = w / (2 * n - 1);
  return { w: k * (n > 3 ? 1.04 : 1.12), off: Array.from({ length: n }, (_, i) => (2 * i - n + 1) * k) };
}
export const railed = (c) => (c.style === 'inline' ? rails(c.w) : c.style === 'five' ? rails(c.w, 5) : null);
export const filled = (c) => c.style === 'solid';

/* swell: the same cord drawn again while its pegs grow, from pins to full size */
const TURNS = 7, thin = (w) => Math.max(1, w * 0.11);
function swells(nodes, pegs) {
  const out = [];
  for (let i = 0; i < TURNS; i++) { const f = 1 - (i / TURNS) * 0.96, P = pegs.map((g) => ({ ...g, r: g.r * f })), n = nodes.map((q) => ({ ...q, v: null })); solve(n, true, P); out.push(outline(n, true, P, radii(P, n))); }
  return out;
}
export const itemsOf = (b) => b.cords.map((c) => {
  const closed = c.closed !== false, it = { c, segs: outline(c.nodes, closed, b.pegs), closed };
  if (c.style === 'swell' && closed && it.segs.length) it.turns = swells(c.nodes, b.pegs); return it;
});

/* A cut opens the shape it lies on. What was printed under that shape stays. */
function inside(segs, x, y) {
  let w = 0, a = null, z = null; const to = (p) => { if (a) { if ((a[1] > y) !== (p[1] > y) && x < ((p[0] - a[0]) * (y - a[1])) / (p[1] - a[1]) + a[0]) w ^= 1; } else z = p; a = p; };
  for (const s of segs) if (s.t === 'A') { const n = Math.max(2, Math.ceil(Math.abs(s.da) / 0.3)); for (let i = 0; i <= n; i++) { const t = s.a0 + (s.da * i) / n; to([s.x + s.r * Math.cos(t), s.y + s.r * Math.sin(t)]); } } else if (s.t === 'P') s.pts.forEach(to); else { to([s.x0, s.y0]); to([s.x1, s.y1]); }
  if (z) to(z); return !!w;
}
const heart = (segs) => { const s = segs[0]; return s.t === 'P' ? s.pts.reduce((a, p) => [a[0] + p[0] / s.pts.length, a[1] + p[1] / s.pts.length], [0, 0]) : (segs.find((q) => q.t === 'A') || { x: s.x0, y: s.y0 }); };
/* for every cut, the ink it opens: undefined when it lies on no shape, and then it opens everything */
function cuts(items) {
  const m = new Map();
  items.forEach((it, i) => {
    if (!it.c.neg || it.closed === false || !it.segs.length || it.c.hide) return; const h = heart(it.segs), [x, y] = Array.isArray(h) ? h : [h.x, h.y];
    for (let j = i - 1; j >= 0; j--) { const o = items[j]; if (filled(o.c) && !o.c.neg && !o.c.hide && o.segs.length && inside(o.segs, x, y)) { m.set(it, o.c.ink); return; } }
  });
  return m;
}
const holesIn = (items, it, m) => (filled(it.c) ? items.filter((q, i) => m.has(q) && m.get(q) === it.c.ink && i > items.indexOf(it)) : []);

/* everything after this leaves the holes open */
export function through(ctx, holes) { for (const h of holes) { ctx.beginPath(); ctx.rect(-1e4, -1e4, 3e4, 3e4); tracePath(ctx, h.segs, true); ctx.clip('evenodd'); } }
export const holesOf = (items) => { const m = items.some((i) => i.c.neg) ? cuts(items) : new Map(); return (it) => (m.size ? holesIn(items, it, m) : []); };

/* segs may come from a band or from a morph; both are lists of arcs and lines */
export function paintCord(ctx, c, segs, color, closed = true, part = 1, turns = null, leaf = null) {
  if (part <= 0) return; // a round cap would leave a dot
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  if (filled(c) && closed) return roll(ctx, segs, leaf ? poured(part) : part, () => { ctx.beginPath(); tracePath(ctx, segs, true); ctx.fillStyle = color; ctx.fill('evenodd'); });
  ctx.strokeStyle = color;
  if (turns && closed && part >= 1) { ctx.lineWidth = thin(c.w); ctx.beginPath(); for (const t of turns) tracePath(ctx, t, true); return ctx.stroke(); } // one stroke, so lines that meet don't turn dark
  if (turns && closed) { ctx.lineWidth = thin(c.w); turns.forEach((t, i) => { if (part < 1 && i > pulled(part) * 0.01 + poured(part) * TURNS) return; ctx.beginPath(); tracePath(ctx, t, true); ctx.stroke(); }); return; }
  if (part < 1) {
    let L = 0; for (const s of segs) L += s.t === 'A' ? Math.abs(s.da) * s.r : s.L;
    ctx.setLineDash([L * part, L * 2]);
  }
  ctx.beginPath(); const k = railed(c);
  ctx.lineWidth = k ? k.w : filled(c) ? 3 : c.style === 'swell' ? thin(c.w) : c.w;
  for (const o of k ? k.off : [0]) tracePath(ctx, segs, closed && part >= 1, o);
  ctx.stroke();
  ctx.setLineDash([]);
}
/* How a shape is made: a cord goes round the pegs, then the ink comes down. */
const poured = (part) => Math.max(0, (part - 0.6) / 0.4), pulled = (part) => Math.max(0, Math.min(1, part / 0.56));
export function boxOf(segs) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const s of segs) for (const [x, y, r] of s.t === 'A' ? [[s.x, s.y, s.r]] : s.t === 'P' ? s.pts.map((p) => [...p, 0]) : [[s.x0, s.y0, 0], [s.x1, s.y1, 0]]) { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); } return [x0, y0, x1 - x0, y1 - y0]; }
/* the ink comes down like a blind */
function roll(ctx, segs, part, draw) {
  if (part >= 1) return draw(); if (part <= 0) return; const [x, y, w, h] = boxOf(segs);
  ctx.save(); ctx.beginPath(); ctx.rect(x - 9, y - 9, w + 18, (h + 18) * part); ctx.clip(); draw(); ctx.restore();
}
/* the cord that is being pulled round, before there is any ink */
export function paintMaking(ctx, items, sheet, px) {
  for (const it of items) {
    if (!(it.part < 1) || it.part <= 0 || !it.segs.length || !(filled(it.c) || it.turns)) continue; const { c, segs, part } = it, S = SHEETS[sheet], p = pulled(part);
    let L = 0; for (const s of segs) L += s.t === 'A' ? Math.abs(s.da) * s.r : s.L;
    ctx.save(); ctx.lineJoin = ctx.lineCap = 'round'; ctx.globalAlpha = 1 - poured(part) ** 3; ctx.setLineDash([L * p, L * 2]);
    ctx.beginPath(); tracePath(ctx, segs, p >= 1); ctx.lineWidth = 9 * px; ctx.strokeStyle = S.paper; ctx.stroke(); ctx.lineWidth = 5 * px; ctx.strokeStyle = c.neg ? S.ink : inkOf(c, sheet); ctx.stroke(); ctx.restore();
  }
}

/* the echo: flat steps from the ink to the paper. Each one only covers what is paler than it, so they never add up to a glow */
const ECHO = { x: -15, y: 17, fade: 0.52 };
/* `into` is the colour it fades to: the paper, unless the cord has another ink for that */
export const step = (color, S, k, c) => { const own = c?.into != null, a = rgb(own ? tone(c.into, S.name) : S.paper), f = own ? 1 - k / c.echo : ECHO.fade ** k; return '#' + rgb(color).map((v, i) => Math.round(a[i] + (v - a[i]) * f).toString(16).padStart(2, '0')).join(''); }, flat = (S, c) => (c?.into != null ? 'source-over' : S.blend === 'screen' ? 'lighten' : S.blend === 'multiply' ? 'darken' : 'source-over');

/* Pale ink has to cover, or it would vanish into the paper. So does black: it only has one black.
   And two inks only print over each other when the third colour is a clean one. Orange on blue
   turns to mud, so there the last one covers. */
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), over = (a, b) => a.map((v, i) => (v * b[i]) / 255);
const black = (v) => v.every((q) => q < 50), muddy = (m) => {
  const top = Math.max(...m), d = top - Math.min(...m), [r, g, b] = m, hue = 60 * (!d ? 0 : top === r ? ((g - b) / d + 6) % 6 : top === g ? (b - r) / d + 2 : (r - g) / d + 4);
  return (hue > 45 && hue < 160 && top < 200) || (hue > 8 && hue <= 45 && top < 150) || (d / top < 0.52 && top < 125);
};
export function blendOf(items, it, sheet) {
  const S = SHEETS[sheet], color = (i) => i.color || inkOf(i.c, sheet), v = rgb(color(it)), P = rgb(S.paper), on = over(v, P);
  if (it.c.cross != null || (it.c.echo && it.c.into != null)) return 'source-over'; if (S.blend !== 'multiply') return S.blend;
  if (v.every((q) => q > 215) || black(v) || (muddy(on) && !muddy(v)) || Math.hypot(...on.map((q, i) => q - v[i])) > 110) return 'source-over';
  for (const o of items) { if (o === it) break; if (o.c.neg || o.c.hide) continue; const u = rgb(color(o)); if (!black(u) && color(o) !== color(it) && muddy(over(u, on))) return 'source-over'; }
  return 'multiply';
}

/* the filled shapes under a cord, where it can print in a colour of its own */
const under = (items, it) => (it.c.cross == null ? [] : items.slice(0, items.indexOf(it)).filter((o) => filled(o.c) && !o.c.neg && !o.c.hide && o.closed !== false && o.segs.length && o.c.ink !== it.c.ink));

/* The art. */
export function paintArt(ctx, items, sheet, opt = {}) {
  const S = SHEETS[sheet], m = items.some((i) => i.c.neg) ? cuts(items) : new Map();
  for (const it of items) {
    const { c, segs } = it;
    if (c.hide || !segs.length) continue;
    const color = it.color || inkOf(c, sheet);
    if (c.neg) {
      if (it.closed === false || m.has(it)) continue;
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; paintCord(ctx, c, segs, S.paper, true, it.part, null, opt.leaf); continue;
    }
    ctx.save();
    const holes = (m.size ? holesIn(items, it, m) : []).filter((h) => (h.part ?? 1) > 0.6);
    ctx.globalCompositeOperation = blendOf(items, it, sheet);
    if (!opt.noEcho) for (let k = c.echo; k > 0; k--) {
      ctx.save();
      ctx.translate(ECHO.x * k, ECHO.y * k); through(ctx, holes); // every step has the holes too, so they show it fading away
      ctx.globalCompositeOperation = flat(S, c);
      paintCord(ctx, c, segs, step(color, S, k, c), it.closed !== false, it.part, it.turns, opt.leaf);
      ctx.restore();
    }
    through(ctx, holes); ctx.globalAlpha = !opt.firm && S.blend === 'source-over' && c.into == null && c.cross == null ? 0.94 : 1;
    paintCord(ctx, c, segs, color, it.closed !== false, it.part, it.turns, opt.leaf);
    ctx.globalAlpha = 1; for (const o of under(items, it)) {
      ctx.save(); ctx.beginPath(); tracePath(ctx, o.segs, true); ctx.clip('evenodd'); through(ctx, m.size ? holesIn(items, o, m) : []);
      paintCord(ctx, c, segs, tone(c.cross, sheet), it.closed !== false, it.part, it.turns, opt.leaf); ctx.restore();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}

/* The drawing left in: every peg with its centre, and the straight runs carried on past them. */
const LONG = 0.6;
export const drafting = (b) => [...b.pegs.filter((g) => !g.off).map((g) => ({ t: 'A', x: g.x, y: g.y, r: g.r, a0: 0, da: TAU, n: {} })), ...itemsOf(b).filter((i) => i.closed && !i.c.hide).flatMap((i) => i.segs.filter((s) => s.t === 'L' && s.L > 1).map((s) => { const dx = Math.cos(s.th) * b.r * LONG * 2, dy = Math.sin(s.th) * b.r * LONG * 2; return { ...s, x0: s.x0 - dx, y0: s.y0 - dy, x1: s.x1 + dx, y1: s.y1 + dy, n: {} }; }))];
export function paintDraft(ctx, b, sheet, a = 1) {
  if (a <= 0) return; ctx.save(); ctx.globalAlpha = a; ctx.strokeStyle = ctx.fillStyle = SHEETS[sheet].ink; ctx.lineWidth = 1; ctx.beginPath(); for (const s of drafting(b)) { if (s.t === 'A') ctx.moveTo(s.x + s.r, s.y); else ctx.moveTo(s.x0, s.y0); if (s.t === 'A') ctx.arc(s.x, s.y, s.r, 0, TAU); else ctx.lineTo(s.x1, s.y1); } ctx.stroke();
  for (const g of b.pegs) if (!g.off) { ctx.beginPath(); ctx.arc(g.x, g.y, 2.6, 0, TAU); ctx.fill(); } ctx.restore();
}

/* In print the pegs keep out of sight, and come up around the pointer. White on dark, dark on white. */
export function paintNear(ctx, pegs, at, reach, all, hot, px, S) {
  ctx.save();
  pegs.forEach((g, i) => {
    if (g.off) return; const h = hot && hot.has(i), near = at ? 1 - (Math.hypot(at.x - g.x, at.y - g.y) - g.r) / reach : 0, a = h ? 1 : Math.max(all * 0.62, near * 0.8); if (a <= 0.02) return;
    // a pale edge first, so that a peg under black ink can be found too
    for (const [color, wide, by] of h || near > all ? [[S.paper, 2.4, 0.7], [S.ink, 0, 1]] : [[S.ink, 0, 1]]) {
      ctx.globalAlpha = Math.min(1, a) * by; ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = ((h ? 2 : 1.2) + wide) * px;
      if (g.r > 3) { ctx.beginPath(); ctx.arc(g.x, g.y, g.r, 0, TAU); ctx.stroke(); } ctx.beginPath(); ctx.arc(g.x, g.y, ((h ? 4.6 : 3.2) + wide / 2) * px, 0, TAU); ctx.fill();
    }
  });
  ctx.restore();
}

export function paintPegs(ctx, pegs, color, alpha, hot, px = 1, ring = 1) {
  if (alpha <= 0) return;
  ctx.strokeStyle = ctx.fillStyle = color;
  for (let i = 0; i < pegs.length; i++) {
    const g = pegs[i];
    if (g.off) continue;
    const h = hot && hot.has(i);
    ctx.globalAlpha = alpha * (h ? 1 : 0.42 * ring);
    ctx.lineWidth = (h ? 2 : 1) * px;
    ctx.beginPath(); ctx.arc(g.x, g.y, Math.max(0, g.r), 0, TAU); ctx.stroke();
    ctx.globalAlpha = alpha * (h ? 1 : 0.45 + 0.55 * ring);
    ctx.beginPath(); ctx.arc(g.x, g.y, (h ? 3.4 : 1.8) * px, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/* Off the paper, a swell is the one cord it was drawn with. */
const up = new WeakMap();
export const stand = (c) => { if (c.style !== 'swell' && c.style !== 'five') return c; if (!up.has(c)) up.set(c, Object.create(c, { style: { value: c.style === 'five' ? 'inline' : 'line' } })); return up.get(c); };
export const standing = (items) => items.filter((i) => !i.c.hide && i.segs.length).map((i) => ({ ...i, c: stand(i.c) }));

/* What a drawing is on paper, as a list: which outline, filled or stroked how wide, in
   which colour, laid over the rest in which way, `holes` cut out of it one after the other,
   and only `within` another outline if there is one.
   Files are written from this. */
export function plan(b, sheet, drawn) {
  const S = SHEETS[sheet], out = [], items = itemsOf(b), m = cuts(items);
  for (const it of items) {
    const { c, segs } = it; if (!segs.length || c.hide || m.has(it)) continue;
    const col = c.neg ? S.paper : inkOf(c, sheet), k = railed(c), holes = holesIn(items, it, m).map((h) => h.segs);
    const one = (o = {}) => { for (const s of it.turns || [segs]) out.push({ segs: s, color: col, mode: c.neg ? 'source-over' : blendOf(items, it, sheet), alpha: 1, dx: 0, dy: 0, off: k && !c.neg ? k.off : [0], holes, ...(filled(c) || c.neg ? { fill: true } : { w: k ? k.w : it.turns ? thin(c.w) : c.w }), ...o }); };
    if (!c.neg) for (let e = c.echo; e > 0; e--) one({ dx: ECHO.x * e, dy: ECHO.y * e, color: step(col, S, e, c), mode: flat(S, c) });
    one(); for (const o of under(items, it)) one({ color: tone(c.cross, sheet), mode: 'source-over', holes: [...holes, ...holesIn(items, o, m).map((h) => h.segs)], within: o.segs });
  }
  if (drawn) for (const s of [...drafting(b).map((q) => [q, 0]), ...b.pegs.filter((g) => !g.off).map((g) => [{ t: 'A', x: g.x, y: g.y, r: 2.6, a0: 0, da: TAU, n: {} }, 1])]) out.push({ segs: [s[0]], color: S.ink, mode: 'source-over', alpha: 1, dx: 0, dy: 0, off: [0], holes: [], ...(s[1] ? { fill: true } : { w: 1 }) });
  return out;
}
