/* Posters. A grid of pegs and a few cords pulled round them, nothing else: every one of
   these can be drawn by hand on the same pegs. What makes a good one is the choice, so
   many are tried and the best is kept. */
import { board, bandsOf, cord, rng, PITCH } from './compose.js';
import { decode } from './doc.js';
import { READY } from './chosen.js';
import { trace, outline, radii, crossings } from './band.js';

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]], N8 = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 2], [2, 1], [-1, 2], [2, -1]];
const pick = (R, L) => L[Math.floor(R() * L.length)];

/* ---- signs: letters of an alphabet nobody knows ---- */
/* pegs next to each other, sometimes only by a corner, grown the way a hand would: a run, then a turn */
function grow(c, r, R, fill, diag, thin) {
  const has = new Set(), L = [], add = (p) => { has.add(p + ''); L.push(p); };
  let h = [Math.floor(R() * c), Math.floor(R() * r)], d = pick(R, N4), guard = 0; add(h);
  while (L.length < fill * c * r && guard++ < 900) {
    if (R() < 0.36) d = pick(R, N4); if (R() < 0.08) h = pick(R, L);
    let n = [h[0] + d[0], h[1] + d[1]]; if (R() < diag) { const s = R() < 0.5 ? 1 : -1; n = [n[0] + (d[0] ? 0 : s), n[1] + (d[1] ? 0 : s)]; }
    if (n[0] < 0 || n[1] < 0 || n[0] >= c || n[1] >= r) { d = pick(R, N4); continue; }
    if (has.has(n + '')) { if (R() < 0.5) h = n; continue; }
    if (N4.filter(([a, b]) => has.has([n[0] + a, n[1] + b] + '')).length > 1 && R() < thin) continue;
    add(n); h = n;
  }
  return L;
}
const segsOf = (nodes, pegs) => outline(nodes, true, pegs, radii(pegs, nodes));
/* it should fill its grid, stand on long straight runs, lean somewhere, have a hole, and never just kink past a peg */
function read(loops, pegs, c, r) {
  if (!loops.length) return -99;
  const S = segsOf(loops[0], pegs), way = Math.sign(S.filter((q) => q.t === 'A').reduce((a, q) => a + q.da, 0)); let s = 0, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, long = 0, lean = 0, bays = 0;
  for (const q of S) if (q.t === 'A') { const a = Math.abs(q.da); if (a < 0.3) s -= 1.6; if (a > 2.6) s += 0.8; if (q.da * way < 0) bays++; x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); } else { if (q.L > 1.5 * PITCH) long++; if (q.L > 0.6 * PITCH && Math.abs(Math.sin(2 * q.th)) > 0.3) lean++; }
  return s + ((x1 - x0) / ((c - 1) * PITCH) + (y1 - y0) / ((r - 1) * PITCH)) * 6 + Math.min(3, long) * 0.6 + Math.min(3, lean) * 1.1 + Math.min(5, bays) * 0.3 + (loops.length > 1 ? 1.6 : 0) - (loops.length > 3 ? 3 : 0);
}
export function sign(c, r, pegs, R, { fill = 0.55, diag = 0.35, thin = 0.7, tries = 44, at = [0, 0] } = {}) {
  let best = [], top = -1e9;
  for (let i = 0; i < tries; i++) { const L = bandsOf(grow(c, r, R, fill * (0.85 + R() * 0.3), diag, thin).map(([x, y]) => [x + at[0], y + at[1]]), pegs).sort((a, b) => b.length - a.length), s = read(L, pegs, c, r); if (s > top) { top = s; best = L; } }
  return best;
}
/* one long cord from peg to peg, in any direction, over itself */
function roam(c, r, pegs, R, n, over = 4, tries = 44) {
  let best = null, top = -1e9;
  for (let i = 0; i < tries; i++) {
    const P = []; let p = [Math.floor(R() * c), Math.floor(R() * r)], guard = 0;
    while (P.length < n && guard++ < 300) { const a = pick(R, N8), k = 1 + Math.floor(R() * 3), q = [p[0] + a[0] * k, p[1] + a[1] * k]; if (q[0] < 0 || q[1] < 0 || q[0] >= c || q[1] >= r || P.some((o) => o + '' === q + '')) continue; P.push((p = q)); }
    if (P.length < n) continue; const nodes = pulled(P, pegs, R); if (!nodes || nodes.length < 4) continue;
    const S = segsOf(nodes, pegs), L = S.filter((q) => q.t === 'L'); let s = 0, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, long = 0;
    for (const q of S) if (q.t === 'A') { const a = Math.abs(q.da); if (a < 0.35) s -= 1.2; if (a > 2.4 && a < 4) s += 0.6; x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); } else long += q.L;
    s += ((x1 - x0) / ((c - 1) * PITCH) + (y1 - y0) / ((r - 1) * PITCH)) * 6 - Math.abs(crossings(L) - over) * 0.8 + Math.min(long / 1000, 4) * 0.4; if (s > top) { top = s; best = nodes; }
  }
  return best;
}
/* the way a hand would pull it: round the outside of every turn */
function pulled(P, pegs, R) {
  const n = P.length, pts = [];
  P.forEach((b, i) => {
    const a = P[(i - 1 + n) % n], d = P[(i + 1) % n], u = [b[0] - a[0], b[1] - a[1]], v = [d[0] - b[0], d[1] - b[1]], l = Math.hypot(...u), m = Math.hypot(...v), t = u[0] * v[1] - u[1] * v[0], s = t ? Math.sign(t) : R() < 0.5 ? 1 : -1, A = [(u[1] / l) * s, (-u[0] / l) * s], C = [(v[1] / m) * s, (-v[0] / m) * s];
    for (const k of [0, 0.5, 1]) { let q = [A[0] * (1 - k) + C[0] * k, A[1] * (1 - k) + C[1] * k], h = Math.hypot(...q); if (h < 0.1) { q = [u[0] / l, u[1] / l]; h = 1; } pts.push({ x: (b[0] + (q[0] / h) * 0.45) * PITCH, y: (b[1] + (q[1] / h) * 0.45) * PITCH }); }
  });
  return trace(pts, pegs);
}

/* ---- the sheets ---- */
/* two inks that make a clean third one */
const PAIRS = [[1, 2], [3, 1], [3, 0], [1, 0], [2, 5], [1, 5]];
const LIGHT = { cream: 6, white: 6, black: 3, yellow: 3, blue: 0, orange: 0, stone: 1 }, HOT = { cream: 0, white: 0, black: 2, yellow: 1, blue: 2, orange: 1, stone: 0 };
const put = (b, loops, o) => loops.forEach((n) => b.cords.push(cord(n, o)));
/* a filled sign: the cord round it, and a cut for every hole */
const solid = (b, L, ink) => L.forEach((n, i) => b.cords.push(cord(n, { style: 'solid', ink, ...(i ? { neg: true } : {}) })));
/* the same, where other inks have to show through the holes: one cord that goes round and through */
const LAYOUTS = {
  sign(R, sheet, big) { const [c, r] = big ? [3, 4] : pick(R, [[4, 6], [4, 6], [5, 7]]), b = board(c, r, 46); solid(b, sign(c, r, b.pegs, R), LIGHT[sheet]); return [c, r, b]; },
  big(R, sheet) { return LAYOUTS.sign(R, sheet, true); },
  two(R, sheet) { const b = board(5, 7, 46), [i, j] = pick(R, PAIRS); for (const ink of [i, j]) solid(b, sign(5, 7, b.pegs, R, { fill: 0.5, diag: 0.25, thin: 0.8 }), ink); return [5, 7, b]; },
  loops(R) { const b = board(5, 7, 37), [i, j] = pick(R, PAIRS); for (const ink of [i, j, pick(R, [i, j])]) put(b, sign(5, 7, b.pegs, R, { fill: 0.38, diag: 0.1, thin: 0.9 }), { ink, w: 26 }); return [5, 7, b]; },
  sun(R) { const b = board(5, 7, 36); for (const ink of [0, 0, 1]) put(b, sign(5, 7, b.pegs, R, { fill: 0.4, diag: 0.1, thin: 0.9 }), { ink, w: 28 }); return [5, 7, b]; },
  cross(R, sheet) { const b = board(4, 6, 31); put(b, [roam(4, 6, b.pegs, R, 9, 5)], { style: 'solid', ink: LIGHT[sheet] }); return [4, 6, b]; },
  rug(R, sheet) { const b = board(5, 7, 26), last = sheet === 'black' ? pick(R, [2, 3]) : LIGHT[sheet]; [4, 4, last].forEach((ink, i) => put(b, [roam(5, 7, b.pegs, R, 8 + i)], { ink, w: 24 })); return [5, 7, b]; },
  table(R, sheet) { const b = board(11, 14, 46), hot = Math.floor(R() * 9); for (let i = 0; i < 9; i++) solid(b, sign(3, 4, b.pegs, R, { fill: 0.58, tries: 24, at: [(i % 3) * 4, Math.floor(i / 3) * 5] }), i === hot ? HOT[sheet] : LIGHT[sheet]); return [11, 14, b]; },
  track(R, sheet) { const b = board(4, 6, 26); put(b, sign(4, 6, b.pegs, R, { fill: 0.45, diag: 0.1, thin: 0.95 }), { style: 'five', ink: LIGHT[sheet], w: 45 }); return [4, 6, b]; },
  swell(R, sheet) { const b = board(4, 6, 46), L = sign(4, 6, b.pegs, R, { fill: 0.5, diag: 0.3 }); put(b, L, { style: 'swell', ink: LIGHT[sheet], w: 24 }); return [4, 6, b]; },
  drawn(R, sheet) { const [c, r, b] = LAYOUTS.sign(R, sheet); b.cords.forEach((q) => { if (!q.neg) q.ink = HOT[sheet]; }); return [c, r, b, true]; },
  echo(R) { const b = board(5, 7, 36); [0, 0].forEach((ink, i) => put(b, sign(5, 7, b.pegs, R, { fill: i ? 0.3 : 0.42, diag: 0, thin: 0.95 }), { ink, w: 34, echo: i ? 2 : 3 })); return [5, 7, b]; },
};
export const KINDS = Object.keys(LAYOUTS);
export function poster({ layout, seed, sheet }) {
  const [cols, rows, b, drawn] = LAYOUTS[layout](rng(seed), sheet);
  return { cols, rows, sheet, boards: [b], ...(drawn ? { drawn: true } : {}) };
}
/* Every poster has a number, so a link can bring it back. The first ones are chosen
   (`npm run chosen` works them out once, so a phone doesn't have to), the rest are drawn by lot. */
export const CHOSEN = [
  ['two', 6, 'cream'], ['big', 1, 'orange'], ['rug', 18, 'black'], ['sign', 7, 'cream'], ['loops', 5, 'white'], ['cross', 8, 'black'],
  ['swell', 6, 'cream'], ['two', 31, 'cream'], ['echo', 14, 'black'], ['table', 4, 'cream'], ['track', 8, 'blue'], ['sun', 9, 'yellow'],
  ['drawn', 9, 'cream'], ['sign', 22, 'black'], ['two', 10, 'cream'], ['cross', 36, 'orange'], ['loops', 6, 'white'], ['track', 17, 'black'],
  ['big', 17, 'blue'], ['two', 20, 'cream'], ['rug', 2, 'black'], ['swell', 1, 'cream'], ['sign', 12, 'cream'], ['sun', 24, 'yellow'],
  ['echo', 15, 'black'], ['table', 5, 'black'], ['cross', 22, 'cream'], ['two', 36, 'cream'], ['drawn', 10, 'cream'], ['loops', 22, 'white'],
  ['sign', 8, 'yellow'], ['track', 9, 'blue'], ['two', 5, 'cream'], ['rug', 22, 'black'], ['big', 7, 'orange'], ['swell', 19, 'cream'],
];
const WHERE = { sign: ['cream', 'black', 'orange', 'yellow', 'white'], big: ['orange', 'black', 'cream', 'blue'], two: ['cream', 'white'], loops: ['white', 'cream'], sun: ['yellow'], cross: ['black', 'cream', 'orange'], rug: ['black'], table: ['cream', 'black', 'stone'], track: ['blue', 'cream', 'black'], swell: ['cream', 'black'], drawn: ['cream', 'white'], echo: ['black'] };
export function numbered(n) {
  if (READY[n]) return decode(READY[n]);
  const layout = KINDS[(n * 7 + 3) % KINDS.length], R = rng(n * 7919 + 17); return poster({ layout, seed: n * 31 + 5, sheet: pick(R, WHERE[layout]) });
}
