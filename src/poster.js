/* Posters. A grid of pegs and a few cords pulled round them, nothing else: every one of
   these can be drawn by hand on the same pegs. What makes a good one is the choice, so
   many are tried and the best is kept. */
import { board, bandsOf, cord, rng, PITCH } from './compose.js';
import { decode } from './doc.js';
import { READY, READY_SIZED } from './chosen.js';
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
/* a sign that is the same on both sides (`ways` 1), or top and bottom too (`ways` 2) */
function twin(c, r, pegs, R, { ways = 1, fill = 0.55, diag = 0.3, thin = 0.75, tries = 60, at = [0, 0] } = {}) {
  let best = [], top = -1e9; const C = Math.ceil(c / 2), Q = ways > 1 ? Math.ceil(r / 2) : r;
  for (let i = 0; i < tries; i++) {
    const half = grow(C, Q, R, fill * (0.85 + R() * 0.3), diag, thin); if (!half.some(([x]) => x === C - 1) || (ways > 1 && !half.some(([, y]) => y === Q - 1))) continue;
    const all = new Map(); for (const [x, y] of half) for (const X of [x, c - 1 - x]) for (const Y of ways > 1 ? [y, r - 1 - y] : [y]) all.set(X + ',' + Y, [X + at[0], Y + at[1]]);
    const L = bandsOf([...all.values()], pegs).sort((a, b) => b.length - a.length), s = read(L, pegs, c, r) - (all.size > 0.86 * c * r ? 4 : 0); if (s > top) { top = s; best = L; }
  }
  return best;
}
/* signs that share the pegs and never touch the same one, so they fit into each other */
function share(c, r, pegs, R, tries = 60, many = 2) {
  let best = [], top = -1e9;
  /* the biggest patch of pegs that nobody has yet */
  const rest = (has) => { const seen = new Set(has); let most = []; for (let y = 0; y < r; y++) for (let x = 0; x < c; x++) { if (seen.has([x, y] + '')) continue; const part = [], todo = [[x, y]]; seen.add([x, y] + ''); while (todo.length) { const p = todo.pop(); part.push(p); for (const [a, b] of N4) { const q = [p[0] + a, p[1] + b]; if (q[0] < 0 || q[1] < 0 || q[0] >= c || q[1] >= r || seen.has(q + '')) continue; seen.add(q + ''); todo.push(q); } } if (part.length > most.length) most = part; } return most; };
  for (let i = 0; i < tries; i++) {
    const parts = [grow(c, r, R, (0.68 + R() * 0.4) / many, many > 2 ? 0 : 0.05, 0.75)], has = new Set(parts[0].map(String));
    if (many > 2) { const free = rest(has), take = new Set(), F = new Set(free.map(String)); let h = pick(R, free); if (!h) continue; const L = [h]; take.add(h + ''); let g = 0; while (L.length < free.length * 0.5 && g++ < 200) { h = R() < 0.3 ? pick(R, L) : L[L.length - 1]; const d = pick(R, N4), q = [h[0] + d[0], h[1] + d[1]]; if (F.has(q + '') && !take.has(q + '')) { take.add(q + ''); L.push(q); } } parts.push(L); L.forEach((p) => has.add(p + '')); }
    parts.push(rest(has)); if (parts.some((P) => P.length < (0.42 / many) * c * r)) continue;
    const L = parts.map((P) => bandsOf(P, pegs).sort((a, b) => b.length - a.length)), n = parts.reduce((a, P) => a + P.length, 0), s = L.reduce((a, l) => a + read(l, pegs, c, r) - (l.length > 1 ? 9 : 0), 0) + (n / (c * r)) * 8 * many; if (s > top) { top = s; best = L; }
  }
  return best;
}
/* one long cord from peg to peg, in any direction, over itself */
function roam(c, r, pegs, R, n, over = 4, tries = 44) {
  let best = null, top = -1e9;
  for (let i = 0; i < tries; i++) {
    const P = []; let p = [Math.floor(R() * c), Math.floor(R() * r)], guard = 0;
    while (P.length < n && guard++ < 300) { const a = pick(R, N8), k = 1 + Math.floor(R() * Math.max(3, c * 0.6)), q = [p[0] + a[0] * k, p[1] + a[1] * k]; if (q[0] < 0 || q[1] < 0 || q[0] >= c || q[1] >= r || P.some((o) => o + '' === q + '')) continue; P.push((p = q)); }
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
  sign(R, sheet, z) { const [c, r] = z || pick(R, [[4, 6], [4, 6], [5, 7]]), b = board(c, r, 46); solid(b, sign(c, r, b.pegs, R, { tries: tries(c, r, 44) }), LIGHT[sheet]); return [c, r, b]; },
  big(R, sheet, z = [3, 4]) { return LAYOUTS.sign(R, sheet, z); },
  two(R, sheet, [c, r] = [5, 7]) { const b = board(c, r, 46), [i, j] = pick(R, PAIRS); for (const ink of [i, j]) solid(b, sign(c, r, b.pegs, R, { fill: 0.5, diag: 0.25, thin: 0.8, tries: tries(c, r, 44) }), ink); return [c, r, b]; },
  cross(R, sheet, [c, r] = [4, 6]) { const b = board(c, r, 31); put(b, [roam(c, r, b.pegs, R, Math.round(4 + c * r * 0.21), 5)], { style: 'solid', ink: LIGHT[sheet] }); return [c, r, b]; },
  table(R, sheet, [m, n] = [3, 3]) {  const b = board(m * 4 - 1, n * 5 - 1, 46), hot = Math.floor(R() * m * n); for (let i = 0; i < m * n; i++) solid(b, sign(3, 4, b.pegs, R, { fill: 0.58, tries: 24, at: [(i % m) * 4, Math.floor(i / m) * 5] }), i === hot ? HOT[sheet] : LIGHT[sheet]); return [m * 4 - 1, n * 5 - 1, b]; },
  track(R, sheet, [c, r] = [4, 6]) { const b = board(c, r, 40); put(b, sign(c, r, b.pegs, R, { fill: 0.5, diag: 0.12, thin: 0.92, tries: tries(c, r, 44) }), { style: 'five', ink: LIGHT[sheet], w: 64 }); return [c, r, b]; },
  drawn(R, sheet, z) { const [c, r, b] = LAYOUTS.sign(R, sheet, z); b.cords.forEach((q) => { if (!q.neg) q.ink = HOT[sheet]; }); return [c, r, b, true]; },
  mirror(R, sheet, [c, r] = [5, 7], ways = 1) { const b = board(c, r, 46); solid(b, twin(c, r, b.pegs, R, { ways, tries: tries(c, r, 70) }), LIGHT[sheet]); return [c, r, b]; },
  both(R, sheet, z = [5, 5]) { return LAYOUTS.mirror(R, sheet, z, 2); },
  rails(R, sheet, [c, r] = [5, 7]) { const b = board(c, r, 40); put(b, twin(c, r, b.pegs, R, { fill: 0.5, diag: 0.1, thin: 0.92, tries: tries(c, r, 70) }), { style: 'five', ink: LIGHT[sheet], w: 64 }); return [c, r, b]; },
  pair(R, sheet, [c, r] = [5, 7]) { const b = board(c, r, 46), L = share(c, r, b.pegs, R, tries(c, r, 70)), I = { cream: [6, 0], white: [3, 1], black: [3, 0], yellow: [3, 0], blue: [0, 1], orange: [0, 1] }[sheet]; L.forEach((l, i) => solid(b, l, I[i])); return [c, r, b]; },
  trio(R, sheet, [c, r] = [6, 6]) { const b = board(c, r, 46), I = { cream: [6, 0, 5], white: [3, 1, 6], black: [3, 0, 1], yellow: [3, 0, 2], blue: [0, 1, 2], orange: [0, 1, 2] }[sheet]; share(c, r, b.pegs, R, tries(c, r, 90), 3).forEach((l, i) => solid(b, l, I[i])); return [c, r, b]; },
  signs(R, sheet, [m, n, a = 3, h = 3] = [3, 4]) { const b = board(m * (a + 1) - 1, n * (h + 1) - 1, 46), hot = Math.floor(R() * m * n); for (let i = 0; i < m * n; i++) solid(b, (R() < 0.6 ? twin : sign)(a, h, b.pegs, R, { fill: 0.6, tries: 24, at: [(i % m) * (a + 1), Math.floor(i / m) * (h + 1)] }), i === hot ? HOT[sheet] : LIGHT[sheet]); return [m * (a + 1) - 1, n * (h + 1) - 1, b]; },
  body(R, sheet, [c, r] = [4, 6]) { const b = board(c, r, 46); solid(b, sign(c, r, b.pegs, R, { tries: tries(c, r, 44) }), 0); b.cords.forEach((q) => { if (!q.neg) q.echo = 3; }); return [c, r, b]; },
  over(R, sheet, [c, r] = [5, 7]) { const b = board(c, r, 40); solid(b, sign(c, r, b.pegs, R, { fill: 0.5, tries: tries(c, r, 44) }), HOT[sheet]); put(b, sign(c, r, b.pegs, R, { fill: 0.45, diag: 0.1, thin: 0.92, tries: tries(c, r, 44) }).slice(0, 1), { style: 'five', ink: LIGHT[sheet], w: 64 }); return [c, r, b]; },
  echo(R, sheet, [c, r] = [5, 7]) { const b = board(c, r, 36); [0, 0].forEach((ink, i) => put(b, sign(c, r, b.pegs, R, { fill: i ? 0.3 : 0.42, diag: 0, thin: 0.95, tries: tries(c, r, 44) }), { ink, w: 34, echo: i ? 2 : 3 })); return [c, r, b]; },
};
const tries = (c, r, n) => Math.max(4, Math.round(haste * Math.max(10, n * Math.min(1, 40 / (c * r)))));
export const KINDS = Object.keys(LAYOUTS);
export function poster({ layout, seed, sheet, size }) {
  const [cols, rows, b, drawn] = LAYOUTS[layout](rng(seed), sheet, size);
  return { cols, rows, sheet, boards: [b], ...(drawn ? { drawn: true } : {}) };
}
/* Boards to choose from, across by down, and what looks good on each. */
export const SIZES = [[3, 3], [4, 6], [6, 6], [9, 5], [3, 8], [7, 9]];
const SUITS = [['two', 'pair', 'big', 'track', 'body', 'both'], ['pair', 'over', 'sign', 'trio', 'track', 'body', 'two', 'drawn', 'mirror'], ['trio', 'mirror', 'pair', 'drawn', 'sign', 'body'], ['pair', 'track', 'trio', 'sign'], ['pair', 'two', 'track', 'sign', 'body'], ['table', 'trio', 'pair']];
/* the ones picked by eye for each board come first, then it is by lot */
export const PICKED = [[1, 3, 5, 13, 8, 6, 10, 15], [0, 1, 5, 3, 7, 12, 16, 14], [2, 1, 6, 4, 5, 3, 13, 18], [4, 5, 6, 7, 0, 2, 11, 17], [5, 2, 0, 8, 1, 14, 15, 17], [6, 4, 7, 3, 5, 10, 13, 15]];
export function lot(k, n) { const R = rng(n * 7919 + k), layout = SUITS[k][n % SUITS[k].length]; return poster({ layout, seed: n * 31 + 7, sheet: pick(R, WHERE[layout]), size: layout === 'table' ? [2, 2] : SIZES[k] }); }
export function sized(k, n) { return READY_SIZED[k]?.[n] ? decode(READY_SIZED[k][n]) : hurry(() => lot(k, n + 12)); }
/* made on the spot, on a phone maybe: fewer tries, so nobody waits */
let haste = 1; const hurry = (f) => { haste = 0.4; try { return f(); } finally { haste = 1; } };
/* Every poster has a number and keeps it, so a link can bring it back. These are the ones
   that stayed, in the order shuffle shows them. Their drawings are in scripts/posters.json. */
export const ORDER = [15, 18, 61, 37, 10, 31, 62, 38, 2, 80, 13, 63, 28, 14, 67, 11, 88, 54, 65, 46, 91, 26, 73, 42, 64, 33, 60, 76, 57, 87, 70, 71, 52, 94, 81, 4, 74, 44, 68, 86, 19, 100, 29, 83, 66, 82, 35, 78, 77, 75, 93, 90, 27, 89, 98, 20, 72, 104, 97, 101, 85, 69, 105, 107, 92, 99, 95, 23, 103, 102, 106, 96, 84, 108, 79];
const WHERE = { sign: ['cream', 'black', 'orange', 'yellow', 'white'], big: ['orange', 'black', 'cream', 'blue'], two: ['cream', 'white'], cross: ['black', 'cream', 'orange'], table: ['cream', 'black', 'stone'], track: ['blue', 'cream', 'black'], drawn: ['cream', 'white'], mirror: ['black', 'cream', 'blue', 'orange', 'yellow'], both: ['blue', 'black', 'orange'], rails: ['blue', 'black', 'orange'], trio: ['cream', 'black', 'blue', 'orange'], pair: ['cream', 'black', 'blue', 'yellow'], signs: ['cream', 'black', 'blue'], body: ['black', 'blue'], over: ['cream', 'black'], echo: ['black'] };
export const next = (n) => { const i = ORDER.indexOf(n); return i < 0 ? (n >= 1000 ? n + 1 : ORDER[0]) : ORDER[i + 1] ?? 1000; };
/* after those it goes on by lot, from 1000 */
export function numbered(n) { return READY[n] ? decode(READY[n]) : hurry(() => lot((n * 5 + 1) % 6, n)); }
