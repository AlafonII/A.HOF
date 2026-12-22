/* Print: flat ink on paper, drawn with exact arcs. */
import { outline, radii, on, TAU } from './band.js';
import { SHEETS } from './compose.js';

export const inkOf = (c, sheet) => (typeof c.ink === 'string' ? c.ink : SHEETS[sheet].inks[c.ink % 7]);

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

export function rails(w) {
  // an inline cord is three rails and two gaps, whatever its width
  const k = w / 5;
  return { w: k * 1.12, off: [-2 * k, 0, 2 * k] };
}

/* a ripple is one line, then a wider one behind it, and another: rings of ink and paper
   that go on until they leave the sheet */
const RINGS = 23;
export const rings = (w) => Array.from({ length: RINGS * 2 - 1 }, (_, i) => ({ w: w * (RINGS * 4 - 3 - i * 2), ink: i % 2 === 0 }));
export const filled = (c) => c.style === 'solid' || c.style === 'shape';

/* segs may come from a band or from a morph; both are lists of arcs and lines */
export function paintCord(ctx, c, segs, color, closed = true, part = 1, paper, leaf) {
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  if (filled(c) && closed) {
    ctx.beginPath(); tracePath(ctx, segs, true); ctx.fillStyle = color;
    if (part < 1 && c.style === 'shape') { roll(ctx, boxOf(segs), poured(part), () => { ctx.beginPath(); tracePath(ctx, segs, true); ctx.fill(); }); return; }
    const a = ctx.globalAlpha; if (part < 1) ctx.globalAlpha = a * part; ctx.fill(); ctx.globalAlpha = a;
    return;
  }
  if (c.style === 'ripple' && closed) {
    const draw = () => { for (const r of rings(c.w)) { ctx.beginPath(); tracePath(ctx, segs, true); ctx.lineWidth = r.w; ctx.strokeStyle = r.ink ? color : paper || '#fff'; ctx.stroke(); } };
    if (part < 1) roll(ctx, leaf, poured(part), draw); else draw(); return;
  }
  ctx.strokeStyle = color;
  if (part < 1) {
    let L = 0; for (const s of segs) L += s.t === 'A' ? Math.abs(s.da) * s.r : s.L;
    ctx.setLineDash([L * part, L * 2]);
  }
  ctx.beginPath();
  if (c.style === 'inline') {
    const k = rails(c.w);
    ctx.lineWidth = k.w;
    for (const o of k.off) tracePath(ctx, segs, closed && part >= 1, o);
  } else {
    ctx.lineWidth = filled(c) ? 3 : c.w;
    tracePath(ctx, segs, closed && part >= 1);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}
/* How a shape is made: first its pegs, then a cord goes round them, then the ink comes down. */
const poured = (part) => Math.max(0, (part - 0.6) / 0.4), pulled = (part) => Math.max(0, Math.min(1, (part - 0.12) / 0.48));
function boxOf(segs) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const s of segs) for (const [x, y, r] of s.t === 'A' ? [[s.x, s.y, s.r]] : s.t === 'P' ? s.pts.map((p) => [...p, 0]) : [[s.x0, s.y0, 0], [s.x1, s.y1, 0]]) { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); } return [x0, y0, x1 - x0, y1 - y0]; }
export const inHand = (it) => it.part < 1 && it.c.l !== undefined && (it.c.style === 'shape' || it.c.style === 'ripple');
/* the pegs and the cord of whatever is being made right now */
export function paintMaking(ctx, items, pegs, sheet, px) {
  for (const it of items) {
    if (!inHand(it) || it.part <= 0 || !it.segs.length) continue; const { c, segs, part } = it, S = SHEETS[sheet], fade = 1 - poured(part) ** 2, come = Math.min(1, part / 0.1), ink = c.neg ? S.ink : inkOf(c, sheet);
    ctx.save(); ctx.lineJoin = ctx.lineCap = 'round'; ctx.globalAlpha = fade;
    if (pulled(part) > 0) { let L = 0; for (const s of segs) L += s.t === 'A' ? Math.abs(s.da) * s.r : s.L; ctx.setLineDash([L * pulled(part), L * 2]); ctx.beginPath(); tracePath(ctx, segs, pulled(part) >= 1); ctx.lineWidth = 7 * px; ctx.strokeStyle = S.paper; ctx.stroke(); ctx.lineWidth = 3.5 * px; ctx.strokeStyle = ink; ctx.stroke(); ctx.setLineDash([]); }
    for (const g of pegs) if (g.l === c.l && !g.off) for (const [w, col] of g.r === 1 ? [[0, S.ink]] : [[2.4, S.paper], [0, S.ink]]) { ctx.beginPath(); ctx.fillStyle = col; ctx.arc(g.x, g.y, ((g.r === 1 ? 1.7 : 3.6) * come + w) * px, 0, TAU); ctx.fill(); }
    ctx.restore();
  }
}
/* the ink comes down like a blind */
function roll(ctx, leaf, part, draw) {
  if (!leaf) return draw(); if (part <= 0) return;
  ctx.save(); ctx.beginPath(); ctx.rect(leaf[0] - 9, leaf[1] - 9, leaf[2] + 18, (leaf[3] + 18) * part); ctx.clip(); draw(); ctx.restore();
}

const ECHO = { x: -11, y: 13, fade: 0.52 };

/* Pale ink has to cover, or it would vanish into the paper. So does black: it only has one black. */
export const blendOf = (color, S) => { const v = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)); return S.blend === 'multiply' && (v.every((q) => q > 215) || v.every((q) => q < 50)) ? 'source-over' : S.blend; };

/* clear ink mixes with other colours, but on black it would drown: there it covers */
const wet = (h, p) => '#' + [1, 3, 5].map((i) => Math.round((parseInt(h.slice(i, i + 2), 16) * parseInt(p.slice(i, i + 2), 16)) / 255).toString(16).padStart(2, '0')).join('');
const isDark = (h) => [1, 3, 5].every((i) => parseInt(h.slice(i, i + 2), 16) < 50);
const drowned = (items, it, sheet) => (it.c.l === undefined || it.c.neg || it.c.flip || it.c.over || it.c.style === 'ripple' || SHEETS[sheet].blend !== 'multiply' || isDark(inkOf(it.c, sheet)) ? [] : items.slice(0, items.indexOf(it)).filter((o) => filled(o.c) && !o.c.neg && !o.c.flip && !o.c.hide && o.segs.length && isDark(inkOf(o.c, sheet))));
/* what a shape that changes sides has under it */
export const beneath = (items, it) => items.slice(0, items.indexOf(it)).filter((o) => filled(o.c) && !o.c.neg && !o.c.hide && o.segs.length && (o.c.flip || o.c.ink === it.c.ink) && !(o.part < 0.8));

/* The art. A cut opens onto the paper and the pegs under it, not through them. */
export function paintArt(ctx, items, sheet, opt = {}) {
  const S = SHEETS[sheet];
  for (const it of items) {
    const { c, segs } = it;
    if (c.hide || !segs.length) continue;
    const color = it.color || inkOf(c, sheet);
    if (c.flip && it.closed !== false) { // it changes sides on whatever dark shape it lies on
      const put = (q) => paintCord(ctx, c, segs, q, true, it.part, S.paper, opt.leaf);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; put(color); ctx.save(); ctx.beginPath(); for (const o of beneath(items, it)) tracePath(ctx, o.segs, true); ctx.clip('evenodd'); put(S.paper); ctx.restore(); continue;
    }
    if (c.neg) {
      if (it.closed === false) continue;
      ctx.save(); ctx.globalCompositeOperation = 'source-over';
      if (c.style === 'shape') paintCord(ctx, c, segs, S.paper, true, it.part, S.paper, opt.leaf); else { ctx.beginPath(); tracePath(ctx, segs, true); ctx.fillStyle = S.paper; ctx.globalAlpha = it.part ?? 1; ctx.fill(); }
      if (c.style !== 'shape' && opt.pegs && (it.part ?? 1) > 0.5) { ctx.clip(); opt.pegs(); }
      ctx.restore(); continue;
    }
    ctx.globalCompositeOperation = c.over || c.style === 'ripple' ? 'source-over' : blendOf(color, S);
    if (!opt.noEcho) for (let k = c.echo; k > 0; k--) {
      ctx.save();
      ctx.translate(ECHO.x * k, ECHO.y * k);
      ctx.globalAlpha = ECHO.fade ** k;
      paintCord(ctx, c, segs, color, it.closed !== false, it.part, S.paper, opt.leaf);
      ctx.restore();
    }
    ctx.globalAlpha = S.blend === 'source-over' && !c.over ? 0.94 : 1;
    paintCord(ctx, c, segs, color, it.closed !== false, it.part, S.paper, opt.leaf);
    ctx.globalAlpha = 1; if (it.closed !== false) for (const o of drowned(items, it, sheet)) { ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.beginPath(); tracePath(ctx, o.segs, true); ctx.clip(); paintCord(ctx, c, segs, wet(color, S.paper), true, it.part, S.paper, opt.leaf); ctx.restore(); }
  }
  ctx.globalCompositeOperation = 'source-over';
}

/* On a poster the pegs keep out of sight, and come up around the pointer. White on dark, dark on white. */
export function paintNear(ctx, pegs, at, reach, all, hot, px) {
  ctx.save(); ctx.globalCompositeOperation = 'difference'; ctx.strokeStyle = ctx.fillStyle = '#fff';
  pegs.forEach((g, i) => {
    if (g.off || g.r === 1) return; const h = hot && hot.has(i), a = h ? 1 : Math.max(all, at ? 1 - (Math.hypot(at.x - g.x, at.y - g.y) - g.r) / reach : 0) * 0.8; if (a <= 0.02) return;
    ctx.globalAlpha = Math.min(1, a); ctx.lineWidth = (h ? 2 : 1.2) * px; if (g.r > 3) { ctx.beginPath(); ctx.arc(g.x, g.y, g.r, 0, TAU); ctx.stroke(); } ctx.beginPath(); ctx.arc(g.x, g.y, (h ? 4.6 : 3.2) * px, 0, TAU); ctx.fill();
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

export const itemsOf = (b) => b.cords.map((c) => { const P = on(b.pegs, c.l), segs = outline(c.nodes, c.closed !== false, P, radii(P, c.nodes)); return { c, segs: c.l !== undefined && c.closed !== false && c.nodes.length > 2 && c.nodes.some((n) => n.p >= 0 && P[n.p].r < 1.5) ? rounded(segs, P) : segs, closed: c.closed !== false }; });

/* A curve is held by a row of pins. Where they still lie on one circle, it is drawn as one. */
const off = (o, q) => Math.abs(Math.hypot(q.x - o.x, q.y - o.y) - o.r);
function circle(a, b, c) {
  const d = 2 * ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)); if (Math.abs(d) <= 1) return null;
  const p = (b.x - a.x) ** 2 + (b.y - a.y) ** 2, q = (c.x - a.x) ** 2 + (c.y - a.y) ** 2, o = { x: a.x + ((c.y - a.y) * p - (b.y - a.y) * q) / d, y: a.y + ((b.x - a.x) * q - (c.x - a.x) * p) / d, d: Math.sign(d) };
  o.r = Math.hypot(a.x - o.x, a.y - o.y); return o;
}
function rounded(segs, P) {
  const at = segs.filter((s) => s.t === 'A').map((s) => ({ s, g: s.n.p >= 0 ? P[s.n.p] : null, x: s.x + s.r * Math.cos(s.a0 + s.da / 2), y: s.y + s.r * Math.sin(s.a0 + s.da / 2) })), n = at.length; if (n < 4) return segs;
  let k = at.findIndex((q) => !q.g || q.g.r !== 1); if (k < 0) k = 0; const V = [...at.slice(k), ...at.slice(0, k)]; V.push(V[0]);
  const out = [], curve = (q) => q.g && q.g.r === 1; let i = 0;
  while (i < n) {
    if (!curve(V[i])) out.push(V[i].s);
    let j = i, o = null; const a = V[i], b = V[i + 1], c = V[i + 2];
    if (c && i + 2 <= n && curve(b)) {
      /* as far as the pins stay on one circle; the circle is taken from the widest three */
      j = i + 2; o = circle(a, b, c);
      for (let more = true; o && more;) {
        more = false; while (j < n && curve(V[j]) && !V[j].s.n.v && off(o, V[j + 1]) < (curve(V[j + 1]) ? 0.9 : 1.8)) { j++; more = true; }
        const lo = j - i > 4 ? i + 1 : i, hi = j - i > 4 ? j - 1 : j, q = circle(V[lo], V[(lo + hi) >> 1], V[hi]);
        if (q && more && V.slice(i + 1, j).every((v) => off(q, v) < 0.9)) o = q; else more = false;
      }
    }
    const quick = o && o.r < 3000 && (j - i > 2 || (j - i === 2 && curve(c) === false)) && !a.s.n.v;
    if (quick) { const a0 = Math.atan2(a.y - o.y, a.x - o.x); let da = Math.atan2(V[j].y - o.y, V[j].x - o.x) - a0; while (da * o.d <= 0) da += o.d * TAU; out.push({ t: 'A', x: o.x, y: o.y, r: o.r, a0, da, n: a.s.n }); i = j; }
    else { const z = V[i + 1], dx = z.x - a.x, dy = z.y - a.y; out.push({ t: 'L', x0: a.x, y0: a.y, x1: z.x, y1: z.y, th: Math.atan2(dy, dx), L: Math.hypot(dx, dy), n: a.s.n }); i++; }
  }
  return out;
}

/* Off the paper, a printed shape is the cord it was drawn with. */
const up = new WeakMap();
export const stand = (c) => { if (c.style !== 'shape' && c.style !== 'ripple') return c; if (!up.has(c)) up.set(c, Object.create(c, { style: { value: 'line' }, neg: { value: false }, flip: { value: false } })); return up.get(c); };
/* and the pegs that stand up with it: none inside a hoop */
export const posts = (items, pegs) => { if (!items.some((i) => i.c.l !== undefined)) return pegs; const lone = new Set(); for (const { c } of items) if (c.l !== undefined && c.nodes.length === 1 && pegs[c.nodes[0].p]?.r > 45) lone.add(c.nodes[0].p); return pegs.map((g, i) => (lone.has(i) ? { ...g, off: true } : g)); };
export const standing = (items) => items.filter((i) => !i.c.hide && i.segs.length).map((i) => ({ ...i, c: stand(i.c) }));

/* What a drawing is on paper, as a list: which outline, filled or stroked how wide, in
   which colour, laid over the rest in which way, `clip` if only over what lies under it.
   Files are written from this. */
export function plan(b, sheet) {
  const S = SHEETS[sheet], out = [];
  const items = itemsOf(b);
  for (const it of items) {
    const { c, segs } = it; if (!segs.length || c.hide) continue;
    const own = inkOf({ ...c, neg: false }, sheet), col = c.neg ? S.paper : own, mode = c.flip || c.neg || c.over || c.style === 'ripple' ? 'source-over' : blendOf(col, S), k = rails(c.w);
    const put = (o) => out.push({ segs, color: col, mode, alpha: 1, dx: 0, dy: 0, off: [0], ...o });
    const one = (o = {}) => { if (filled(c) || c.neg) put({ fill: true, ...o }); else if (c.style === 'inline') put({ w: k.w, off: k.off, ...o }); else put({ w: c.w, ...o }); };
    if (!c.neg && !c.flip) for (let e = c.echo; e > 0; e--) one({ dx: ECHO.x * e, dy: ECHO.y * e, alpha: ECHO.fade ** e });
    if (c.style === 'ripple' && !c.neg) for (const r of rings(c.w)) put({ w: r.w, color: r.ink ? col : S.paper }); else one();
    for (const o of drowned(items, it, sheet)) one({ mode: 'source-over', color: wet(col, S.paper), clip: [o.segs] });
    if (c.flip) one({ color: S.paper, clip: beneath(items, it).map((o) => o.segs) });
  }
  return out;
}
