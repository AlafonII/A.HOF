/* Posters. One sheet of 50 by 70 and a few pieces: a disc, a half, a quarter, a leaf,
   a wedge, a block, a bar, or a cord pulled round any pegs. Everything here is made of
   the same pieces a hand can put down, so whatever comes out can be made, or changed,
   on the sheet. And it still turns into cord and light. */
import { cord, rng } from './compose.js';
import { unpack, on } from './band.js';
import { shape, wide } from './letters.js';

export const W = 1000, H = 1400;
const T = Math.PI * 2, D = Math.PI / 180;
const pick = (R, L) => L[Math.floor(R() * L.length)];
/* on each paper: the ink that does the work, the one that is different, and the clear ones */
export const INK = { white: [6, 0, [0, 1, 2, 3]], cream: [6, 0, [0, 1, 2, 3]], black: [3, 2, [0, 5, 6, 2]], yellow: [3, 1, [1, 5, 4, 0]], blue: [0, 2, [0, 1, 2, 3]], stone: [1, 0, [0, 5, 6, 4]] };

/* ---- the pieces ---- */
/* A curve is held by a row of pins. r 1 is a pin on a curve, 1.2 one in a corner. */
const arc = (r, a0, a1) => { const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / (2 * Math.acos(1 - 0.5 / Math.max(r, 2))))); return Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [r * Math.cos(a), r * Math.sin(a), i && i < n ? 1 : 1.2]; }); };
/* each one round the middle of its circle, or its own middle, `s` from there to the edge */
export const PIECES = {
  disc: (s) => [[0, 0, s]],
  half: (s) => arc(s, Math.PI, T),
  quarter: (s) => [[0, 0, 1.2], ...arc(s, 0, Math.PI / 2)],
  leaf: (s) => { const h = s * 0.44, R = (s * s + h * h) / (2 * h), b = Math.asin(s / R), side = arc(R, -b, b).map(([x, y, r]) => [x - R + h, y, r]); return [...side, ...side.slice(1, -1).map(([x, y, r]) => [-x, -y, r])]; },
  wedge: (s) => [[0, -s, 1.2], [s * 0.86, s, 1.2], [-s * 0.86, s, 1.2]],
  block: (s) => [[-s, -s, 1.2], [s, -s, 1.2], [s, s, 1.2], [-s, s, 1.2]],
  bar: (s) => [[0, -s * 0.72, s * 0.28], [0, s * 0.72, s * 0.28]],
};
const turned = (P, x, y, a) => { const c = Math.cos(a), s = Math.sin(a); return P.map(([u, v, r]) => [x + u * c - v * s, y + u * s + v * c, r]); };
/* which side of each peg the cord passes, so that it holds the shape */
const ring = (P) => { let A = 0; P.forEach((a, i) => { const b = P[(i + 1) % P.length]; A += a[0] * b[1] - b[0] * a[1]; }); const out = A < 0 ? -1 : 1, n = P.length; return P.map((b, i) => { const a = P[(i - 1 + n) % n], c = P[(i + 1) % n], t = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); return [i, Math.abs(t) < 1e-6 ? out : Math.sign(t), n === 1 ? 1 : 0]; }); };
/* puts a cord round pegs [x, y, r] on a board, as one piece of its own */
export function lay(b, P, o = {}) {
  const l = b.cords.reduce((m, c) => Math.max(m, c.l ?? -1), -1) + 1, base = b.pegs.length; for (const [x, y, r] of P) b.pegs.push({ x, y, r, l });
  const c = cord(unpack(ring(P).map(([p, d, k]) => [p + base, d, k]), on(b.pegs, l)), { style: 'shape', w: 30, ...o, l }); b.cords.push(c); return c;
}
export const place = (b, kind, x, y, s, turn = 0, o = {}) => lay(b, turned(PIECES[kind](s), x, y, turn), { w: Math.min(34, s * 0.4), ...o });

class Sheet {
  constructor(sheet, seed) { this.sheet = sheet; this.R = rng(seed); this.b = { r: 20, pegs: [], cords: [] }; [this.main, this.hot, this.set] = INK[sheet]; }
  put(kind, x, y, s, turn, o) { return place(this.b, kind, x, y, s, turn, { ink: this.main, ...o }); }
  hull(P, o) { return lay(this.b, P, { ink: this.main, ...o }); }
  dot(x, y, r, o) { return this.put('disc', x, y, r, 0, o); }
  box(x0, y0, x1, y1, o) { return this.hull([[x0, y0, 1.2], [x1, y0, 1.2], [x1, y1, 1.2], [x0, y1, 1.2]], o); }
  /* a letter is cords round pegs too: several in one piece */
  add(all, list, o) {
    const used = [...new Set(list.flatMap(([n]) => n.map((q) => q[0])))].sort((a, b) => a - b), { b } = this, l = b.cords.reduce((m, c) => Math.max(m, c.l ?? -1), -1) + 1, base = b.pegs.length;
    for (const i of used) b.pegs.push({ ...all[i], l }); for (const [nodes, q] of list) b.cords.push(cord(unpack(nodes.map(([p, d, k]) => [base + used.indexOf(p), d, k]), on(b.pegs, l)), { style: 'shape', ink: this.main, w: 14, ...o, ...q, l }));
  }
  letter(ch, x, y, s, o = {}, f = 0.3, turn = 0) {
    const g = shape(ch, f * 100), P = [];
    for (let b = 0; b < 7; b++) for (let a = 0; a < g.w; a++) P.push({ x: turn ? x + b * s : x + a * s, y: turn ? y - a * s : y + b * s, r: f * s });
    this.add(P, (o.style === 'ripple' ? g.cords.slice(0, 1) : g.cords).map((c, i) => [c, i ? { neg: !o.neg } : {}]), { w: s * 0.2, ...o });
  }
  word(t, x, y, s, o = {}, f = 0.3, gap = 0.9, turn = 0) { let q = 0, i = 0; for (const ch of t) { if (ch !== ' ') this.letter(ch, turn ? x : x + q, turn ? y - q : y, s, typeof o === 'function' ? o(i++) : o, f, turn); q += step(ch, gap) * s; } }
  done() { return { cols: 0, rows: 0, sheet: this.sheet, crop: [0, 0, W], boards: [this.b] }; }
}

const step = (c, gap) => (c === ' ' ? 1 : wide(c) - 1 + gap);
const span = (t, gap = 0.9) => [...t].reduce((s, c) => s + step(c, gap), 0) - gap;
/* the biggest step at which a line is `w` wide, counting its edges */
const fit = (t, w, f, gap) => w / (span(t, gap) + 2 * f);
const letters = (t, n = 12) => [...t].filter((c) => !' .-'.includes(c)).slice(0, n);
function split(t) { const w = t.split(' ').filter(Boolean); if (w.length > 1) return w.slice(0, 5); const n = t.length, k = n < 3 ? 1 : n < 7 ? 2 : n < 13 ? 3 : 4, m = Math.ceil(n / k); return Array.from({ length: k }, (_, i) => t.slice(i * m, i * m + m)).filter(Boolean); }

/* ---- with a word ---- */
const WORD = {
  /* letters pulled out of shape until they are nearly something else */
  warp(p, t) {
    const R = p.R, rows = split(t), n = rows.length, k = R() * T, a = 0.55, b = pick(R, [0.5, -0.5]), m = 34, f = 0.4;
    const heavy = rows.map((_, i) => 1 + (n > 1 ? 0.45 * Math.cos(Math.PI * i / (n - 1) + (b > 0 ? 0 : Math.PI)) : 0)), sum = heavy.reduce((x, y) => x + y, 0), gap = 22; let top = m;
    rows.forEach((l, j) => {
      const h = ((H - 2 * m - gap * (n - 1)) * heavy[j]) / sum, long = span(l, 1.05), wx = (u) => { const q = u + (a / T) * Math.sin(T * u + k + j * 2.1) - (a / T) * Math.sin(k + j * 2.1); return q; }, vy = (v, u) => v + (b / T) * Math.sin(T * v + u * 2.4) * 0.8 - ((b / T) * Math.sin(u * 2.4) * 0.8);
      const s = (W - 2 * m) / (long + 2 * f), ry = h / (6 + 2 * f), top0 = top; let q = 0;
      for (const ch of l) { const g = shape(ch, 30), P = []; for (let y = 0; y < 7; y++) for (let x = 0; x < g.w; x++) { const u = (q + x) / Math.max(1, long); P.push({ x: m + f * s + wx(u) * long * s, y: top0 + f * ry + vy(y / 6, u) * 6 * ry, r: 0 }); } for (const g of P) { let d = 1e9; for (const o of P) if (o !== g) d = Math.min(d, Math.hypot(o.x - g.x, o.y - g.y)); g.want = Math.min(d * 0.42, ry * f); } for (const g of P) { g.r = g.want; delete g.want; } p.add(P, g.cords.map((c, i) => [c, i ? { neg: true } : {}]), { w: 20 }); q += step(ch, 1.05); }
      top += h + gap;
    });
  },
  /* clear inks, one letter printed over the next */
  over(p, t) {
    const L = letters(t, 8), n = L.length, f = 0.38, m = 44, box = 2 * f, two = n > 4, rows = two ? [L.slice(0, Math.ceil(n / 2)), L.slice(Math.ceil(n / 2))] : [L];
    const s = two ? Math.min(...rows.map((r) => (W - 2 * m) / (r.reduce((q, c) => q + wide(c) - 1 + 0.42, -0.42) + box)), (H - 2 * m) / (12 + 2 * box + 0.3)) : n < 2 ? 190 : 176 - n * 10, hh = (6 + box) * s, ink = (i) => ({ ink: p.set[[0, 1, 2, 1, 3, 1][i % 6]] });
    if (two) return rows.forEach((r, j) => { let x = m + f * s; const long = (r.reduce((q, c) => q + wide(c) - 1 + 0.42, -0.42) + box) * s; if (j) x = W - m - long + f * s; r.forEach((c, i) => { p.letter(c, x, (j ? H - m - hh : m) + f * s, s, ink(i + j * 2), f); x += (wide(c) - 1 + 0.42) * s; }); });
    L.forEach((c, i) => { const ww = (wide(c) - 1 + box) * s, u = n < 2 ? 0.5 : i / (n - 1); p.letter(c, m + u * (W - 2 * m - ww) + f * s, m + u * (H - 2 * m - hh) + f * s, s, ink(i), f); });
  },
  /* a letter that rings, out to the edges of the sheet */
  ripple(p, t) {
    const L = letters(t), ch = L[Math.floor(p.R() * L.length)] || t[0], f = 0.32, s = Math.min(112, 430 / (wide(ch) - 1 + 2 * f)); p.word(ch, (W - (wide(ch) - 1) * s) / 2, H / 2 - 3 * s, s, { style: 'ripple', w: 22 }, f);
  },
};

/* ---- without one: shapes, cut hard and set against each other ---- */
const shuffled = (R, L) => { const Q = [...L]; for (let i = Q.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [Q[i], Q[j]] = [Q[j], Q[i]]; } return Q; };
const Q1 = Math.PI / 2;
/* clear inks that stay clean where they cross: red, violet, orange */
const PAIRS = [[1, 0], [1, 2], [3, 1]];
/* a stripe across the sheet at an angle, long enough to leave it on both sides */
function stripe(p, off, w, a, o) {
  const ux = Math.cos(a), uy = Math.sin(a), cx = W / 2 - uy * off, cy = H / 2 + ux * off, m = 60; let t0 = -1e9, t1 = 1e9;
  for (const [c, u, max] of [[cx, ux, W], [cy, uy, H]]) { if (Math.abs(u) < 1e-9) { if (c < -m || c > max + m) return; continue; } const a1 = (-m - c) / u, a2 = (max + m - c) / u; t0 = Math.max(t0, Math.min(a1, a2)); t1 = Math.min(t1, Math.max(a1, a2)); }
  if (t1 - t0 < 40) return; const mid = (t0 + t1) / 2, half = (t1 - t0) / 2; p.hull(turned([[-half, -w / 2, 1.2], [half, -w / 2, 1.2], [half, w / 2, 1.2], [-half, w / 2, 1.2]], cx + ux * mid, cy + uy * mid, a), { w: 26, ...o });
}

const FREE = {
  /* two halves, back to back, slipped along each other */
  slip(p) {
    const R = p.R, l = R() < 0.5 ? 1 : -1, r = pick(R, [430, 466]), d = pick(R, [0.75, 1]) * r / 2, h = R() < 0.35;
    p.put('half', 500, H / 2 - d, r, -l * Q1); p.put('half', 500, H / 2 + d, r, l * Q1, h ? { ink: p.hot } : {}); if (!h) p.dot(500 + l * (r - 96), H / 2 - d - r + 96, 96, { ink: p.hot });
  },
  /* two leaves crossing, clear ink on clear ink */
  leaves(p) { const R = p.R, [a, b] = pick(R, PAIRS), s = R() < 0.5 ? 1 : -1; p.put('leaf', 500, 700, 660, s * 33 * D, { ink: p.sheet === 'white' || p.sheet === 'cream' ? a : p.set[1] }); p.put('leaf', 500, 700, 660, -s * 33 * D, { ink: p.sheet === 'white' || p.sheet === 'cream' ? b : p.set[2] }); },
  /* a tile each, black on white, white on black, one in colour */
  tiles(p) {
    const R = p.R, s = W / 2, h = H / 3, hot = Math.floor(R() * 6), kinds = shuffled(R, ['disc', 'half', 'quarter', 'leaf', 'wedge', 'bar', 'eye']);
    for (let i = 0; i < 6; i++) {
      const a = i % 2, b = i >> 1, dark = (a + b) % 2 === hot % 2, full = dark || i === hot, o = full ? { neg: true } : {}, cx = a * s + s / 2, cy = b * h + h / 2, k = Math.floor(R() * 4), e = (v, end) => (v < 1 ? -30 : v > end - 1 ? end + 30 : v);
      if (full) p.box(e(a * s, W), e(b * h, H), e(a * s + s, W), e(b * h + h, H), { ink: i === hot ? p.hot : p.main }); if (i === hot) o.ink = p.hot;
      ({ disc: () => p.dot(cx, cy, 168, o), half: () => p.put('half', cx, k % 2 ? b * h - (full ? 2 : 0) : b * h + h + (full ? 2 : 0), 210, k % 2 ? Math.PI : 0, o), quarter: () => p.put('quarter', a * s + (k === 0 || k === 3 ? 0 : s), b * h + (k < 2 ? 0 : h), 438, k * Q1, o), leaf: () => p.put('leaf', cx, cy, 300, (k % 2 ? 1 : -1) * 47 * D, o), wedge: () => p.hull(k % 2 ? [[a * s, b * h, 1.2], [a * s + s, cy, 1.2], [a * s, b * h + h, 1.2]] : [[a * s + s, b * h, 1.2], [a * s + s, b * h + h, 1.2], [a * s, cy, 1.2]], o), bar: () => p.put('bar', cx, cy, 206, (k % 2 ? 1 : -1) * 45 * D, o), eye: () => { p.dot(cx, cy, 186, o); p.dot(cx, cy, 78, { ...o, neg: !o.neg }); } })[kinds[i]]();
    }
  },
  /* a disc, and stripes that change sides on it */
  through(p) {
    const R = p.R, n = pick(R, [9, 11, 13]), h = H / n, a = pick(R, [0, 28, -28, 45, 90]) * D; p.dot(pick(R, [420, 500, 580]), pick(R, [560, 700, 840]), pick(R, [330, 380]));
    for (let i = -n * 2; i < n * 2; i += 2) stripe(p, i * h, h, a, { flip: true });
  },
  /* two masses that almost touch */
  pinch(p) { const R = p.R, l = R() < 0.5 ? 1 : -1, m = (x) => 500 + l * x, y = pick(R, [520, 620, 880]); p.dot(m(-640), y + 60, 628); p.dot(m(520), y - 60, 520); p.dot(m(-20), y > 700 ? 170 : 1190, 84, { ink: p.hot }); },
  /* clear discs, a chain of them */
  lenses(p) { const R = p.R, s = R() < 0.5 ? 1 : -1, m = (x) => 500 + s * x, u = R() < 0.5, [a, b, c] = u ? [3, 1, 2] : [2, 1, 3]; p.dot(m(-150), 372, 318, { ink: a }); p.dot(m(130), 720, 262, { ink: b }); p.dot(m(-120), 1040, 312, { ink: c }); },
  /* black paper, and two long shapes pulled round pegs */
  away(p) {
    const R = p.R, l = R() < 0.5 ? 1 : -1, v = Math.floor(R() * 3), hull = (P, o) => p.hull(P.map(([x, y, q]) => [500 + l * x, y, q]), o);
    if (v === 0) { hull([[-420, 160, 220], [120, 520, 130], [-300, 760, 40]]); hull([[420, 820, 260], [40, 1290, 200]]); p.dot(500 + l * 270, 230, 118, { ink: p.hot }); }
    if (v === 1) { hull([[-140, 300, 230], [-140, 1010, 60]]); hull([[250, 1080, 180], [250, 420, 46]]); p.dot(500 - l * 140, 300, 96, { ink: p.hot, over: true }); }
    if (v === 2) { p.dot(500 + l * 30, 610, 440); hull([[-600, 1330, 58], [560, 0, 58]], { neg: true }); hull([[-600, 1130, 17], [560, -200, 17]], { neg: true }); p.dot(500 + l * 250, 1220, 96, { ink: p.hot }); }
  },
  /* bars inside bars, one ink, one cut, one ink */
  arches(p) { const R = p.R, k = 4, w = 58, up = R() < 0.5, hot = Math.floor(R() * k), y = up ? 560 : H - 560, e = up ? H + 160 : -160; for (let j = 0; j < k * 2; j++) { const r = 456 - j * w; p.hull([[500, y, r], [500, up ? e + r : e - r, r]], j % 2 ? { neg: true } : { ink: j / 2 === hot ? p.hot : p.main }); } },
  /* a point, and what it carries */
  poise(p) { const R = p.R, l = R() < 0.5 ? 1 : -1, m = (x) => 500 + l * x, r = pick(R, [250, 300]), up = R() < 0.4, y = (v) => (up ? H - v : v); p.hull([[m(-40), y(2 * r + 116), 6], [m(520), y(H + 40), 6], [m(-640), y(H + 40), 6]]); p.dot(m(-40), y(r + 86), r, { ink: p.hot }); },
  /* quarters inside quarters, turned from field to field */
  currents(p) {
    const R = p.R, s = 500, k = pick(R, [3, 4]), hot = Math.floor(R() * 6), w = s / (k * 2);
    for (let i = 0; i < 6; i++) { const q = Math.floor(R() * 4), x = (i % 2) * s + (q === 1 || q === 2 ? s : 0), y = (i >> 1) * s - 50 + (q > 1 ? s : 0); for (let j = 0; j < k * 2; j++) p.put('quarter', x, y, s - w * j, q * Q1, { w: 24, ...(j % 2 ? { neg: true } : { ink: i === hot ? p.hot : p.main }) }); }
  },
  /* bars from above and below, passing each other */
  comb(p) {
    const R = p.R, n = pick(R, [5, 7]), g = 26, w = (W - 60 - g * (n - 1)) / n, r = w / 2, hot = 1 + Math.floor(R() * (n - 2)), mid = pick(R, [480, 700, 900]);
    for (let i = 0; i < n; i++) { const x = 30 + r + i * (w + g), up = i % 2 === 0, d = (R() - 0.5) * 300, e = up ? mid + 260 + d : mid - 260 + d; p.hull([[x, up ? -r - 60 : H + r + 60, r], [x, e, r]], { ink: i === hot ? p.hot : p.main, w: 26 }); }
  },
  /* one cord pulled tight round a few pegs, and everything around it ringing */
  ringing(p) { p.hull(pick(p.R, [[[330, 420, 70], [650, 640, 40], [420, 980, 120]], [[500, 330, 40], [700, 860, 130], [330, 1010, 40]], [[300, 960, 150], [720, 420, 90]]]), { style: 'ripple', w: pick(p.R, [20, 26, 34]) }); },
  /* half the sheet dark, and shapes that change sides on it */
  shared(p) {
    const R = p.R, a = pick(R, [[500, 500], [160, 840], [840, 160]]), left = R() < 0.5, o = { flip: true }, c = (x, y) => [x, y, 1.2]; p.hull(left ? [c(-60, -60), c(a[0], -60), c(a[1], H + 60), c(-60, H + 60)] : [c(a[0], -60), c(W + 60, -60), c(W + 60, H + 60), c(a[1], H + 60)]);
    [() => { p.dot(500, 470, 330, o); p.put('half', 500, 1300, 330, 0, o); }, () => { p.put('leaf', 500, 700, 620, 0, o); p.dot(500, 700, 120, o); }, () => { for (const [y, r] of [[250, 190], [700, 230], [1180, 170]]) p.dot(500, y, r, o); }][Math.floor(R() * 3)]();
  },
  /* wedges out of one point */
  rays(p) {
    const R = p.R, l = R() < 0.5, y = pick(R, [250, 1150]), n = 9, a0 = -78 * D, st = (156 * D) / (n * 2 - 1), hot = 2 + Math.floor(R() * 5), x = l ? -8 : W + 8, m = 190, d = l ? 1 : -1;
    const far = (a) => { const c = Math.cos(a), s = Math.sin(a), t = Math.min((W + m) / c, s > 0 ? (H + m - y) / s : s < 0 ? (y + m) / -s : 1e9); return [x + d * c * t, y + s * t, 1.2]; };
    for (let i = 0; i < n; i++) { const a = a0 + i * 2 * st; p.hull([[x, y, 1.2], far(a), far(a + st)], { w: 24, ink: i === hot ? p.hot : p.main }); }
  },
  /* one cord pulled tight round a few pegs */
  taut(p) {
    const P = pick(p.R, [[[180, 170, 150], [830, 420, 60], [420, 700, 26], [860, 1180, 190], [170, 1240, 40]], [[760, 210, 180], [840, 1240, 60], [520, 760, 40], [190, 1220, 160], [160, 330, 30]], [[260, 250, 230], [880, 180, 40], [560, 800, 30], [830, 1210, 140], [130, 1290, 50]]]), [x, y, r] = P[0], q = P[3];
    p.hull(P); p.dot(x, y, r * 0.55, { neg: true }); p.dot(q[0], q[1], q[2] * 0.6, { ink: p.hot, over: true });
  },
  /* a big disc with a bite out of it */
  bite(p) { const l = p.R() < 0.5 ? 1 : -1, m = (x) => 500 + l * x; p.dot(m(-60), 640, 560); p.dot(m(190), 420, 330, { neg: true }); p.dot(m(330), 1230, 74, { ink: p.hot }); },
  /* clear inks, long stretched shapes, never more than two deep */
  inks(p) { const R = p.R, l = R() < 0.5 ? 1 : -1, m = (x) => 500 + l * x, u = R() < 0.5; p.hull([[m(-250), 250, 180], [m(180), 230, 150], [m(-60), 1100, 130]], { ink: 1 }); p.hull([[m(-300), 1190, 130], [m(300), 860, 130]], { ink: u ? 2 : 3 }); p.dot(m(290), 330, 170, { ink: u ? 3 : 2 }); },
  /* halves inside halves, rising like the rows of a theatre */
  rows(p) { const R = p.R, up = R() < 0.5, x = pick(R, [280, 500, 720]), w = 96, y = up ? H : 0; for (let j = 0; j < 12; j++) p.put('half', x, y, 1230 - j * w, up ? 0 : Math.PI, { w: 26, ...(j % 2 ? { neg: true } : {}) }); p.dot(x, up ? H - 60 : 60, 108, { ink: p.hot }); },
  /* a field of dots, and one that is different */
  dots(p) {
    const R = p.R, n = 8, m = 11, d = 118, x0 = (W - (n - 1) * d) / 2, y0 = (H - (m - 1) * d) / 2, cx = pick(R, [1.5, 5.5]), cy = pick(R, [2.5, 7.5]), hot = [Math.round(7 - cx), Math.round(10 - cy)];
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const h = i === hot[0] && j === hot[1], r = 57 * Math.max(0.1, 1 - (Math.hypot(i - cx, j - cy) / 7.5) * 1.02); p.dot(x0 + i * d, y0 + j * d, h ? 57 : r, h ? { ink: p.hot } : {}); }
  },
  /* bars, thick to thin */
  bars(p) { const n = 9, up = p.R() < 0.5, hot = 4 + Math.floor(p.R() * 3); let y = -10; for (let i = 0; i < n; i++) { const u = i / (n - 1), h = 206 * (1 - u) ** 1.5 + 8, c = y + h / 2; p.hull([[-120, up ? H - c : c, h / 2], [W + 120, up ? H - c : c, h / 2]], { ink: i === hot ? p.hot : p.main, w: Math.min(20, h * 0.6) }); y += h + 30 + 74 * u; } },
  /* the biggest against the smallest */
  pair(p) { const l = p.R() < 0.5; p.dot(l ? 300 : 700, 520, 640); p.dot(l ? 852 : 148, 1262, 62, { ink: p.hot }); },
};

export const LAYOUTS = { word: Object.keys(WORD), free: Object.keys(FREE) };
export function poster(text, { layout, seed = 1, sheet = 'cream' } = {}) {
  const p = new Sheet(sheet, seed * 7919 + 13), t = (text || '').trim(), set = layout in FREE || !letters(t).length ? FREE : WORD; (set[layout] || Object.values(set)[0])(p, t); return cover(p.done());
}
/* an empty sheet to work on */
export const blank = (sheet = 'cream') => new Sheet(sheet, 1).done();

/* Every poster has a number, so a link can bring it back. The first few are chosen, the rest are drawn by lot. */
const NAMED = [['warp'], ['over'], ['warp', 'yellow'], ['ripple', 'black'], ['warp', 'blue'], ['warp', 'black']];
const PLAIN = [['slip'], ['leaves'], ['tiles'], ['through', 'black'], ['pinch', 'yellow'], ['lenses', 'white'], ['away', 'black'], ['arches'], ['poise'], ['currents', 'blue'], ['comb'], ['ringing'], ['shared'], ['rays', 'black'], ['taut'], ['bite', 'yellow'], ['inks', 'white'], ['rows', 'stone'], ['dots'], ['bars'], ['pair']];
const PAPERS = ['cream', 'cream', 'white', 'yellow', 'black', 'blue', 'stone'];
export function numbered(text, n) {
  const L = letters((text || '').trim()).length ? NAMED : PLAIN, R = rng(n * 31 + 5); R(); const [layout, sheet = 'cream'] = L[n % L.length];
  return poster(text, { layout, seed: n + 1, sheet: n < L.length || layout === 'away' ? sheet : ['over', 'inks', 'leaves', 'lenses'].includes(layout) ? pick(R, ['cream', 'white']) : pick(R, PAPERS) });
}
/* on grey and on blue the inks have to cover, or they turn to mud */
const cover = (doc) => { for (const b of doc.boards) for (const c of b.cords) if (doc.sheet === 'stone' || doc.sheet === 'blue') { if (!c.over) c.over = c.lay = true; } else if (c.lay) c.over = c.lay = undefined; return doc; };
/* the same poster on another paper: the working ink stays the working ink */
export function repaper(doc, sheet) {
  const [a, b, c] = INK[doc.sheet], [x, y, z] = INK[sheet]; if (doc.crop) for (const o of doc.boards) for (const q of o.cords) if (typeof q.ink === 'number') q.ink = q.ink === a ? x : q.ink === b ? y : z[Math.max(0, c.indexOf(q.ink))]; doc.sheet = sheet; if (doc.crop) cover(doc);
}
