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
function twin(c, r, pegs, R, { ways = 1, fill = 0.55, diag = 0.3, thin = 0.75, tries = 60, at = [0, 0], bends = 0, grown } = {}) {
  let best = [], top = -1e9, keep = []; const C = Math.ceil(c / 2), Q = ways > 1 ? Math.ceil(r / 2) : r;
  for (let i = 0; i < tries; i++) {
    const half = grow(C, Q, R, fill * (0.85 + R() * 0.3), diag, thin); if (!half.some(([x]) => x === C - 1) || (ways > 1 && !half.some(([, y]) => y === Q - 1))) continue;
    const all = new Map(); for (const [x, y] of half) for (const X of [x, c - 1 - x]) for (const Y of ways > 1 ? [y, r - 1 - y] : [y]) all.set(X + ',' + Y, [X + at[0], Y + at[1]]);
    if (grown) sizes([...all.values()], pegs, c, r, grown);
    const L = bandsOf([...all.values()], pegs).sort((a, b) => b.length - a.length), s = read(L, pegs, c, r) - (all.size > 0.86 * c * r ? 4 : 0) - (bends ? flat(L[0], pegs, c, r) * bends : 0); if (s > top) { top = s; best = L; keep = [...all.values()]; }
  }
  if (grown && keep.length) sizes(keep, pegs, c, r, grown); return best;
}
/* straight runs along the outside, where a bend would be better */
function flat(loop, pegs, c, r) {
  if (!loop) return 9; let n = 0; const W = (c - 1) * PITCH, H = (r - 1) * PITCH; for (const q of segsOf(loop, pegs)) if (q.t === 'L' && q.L > 0.8 * PITCH && ((Math.abs(q.x0 - q.x1) < 9 && (q.x0 < 0 || q.x0 > W)) || (Math.abs(q.y0 - q.y1) < 9 && (q.y0 < 0 || q.y0 > H)))) n += q.L / PITCH; return n;
}
/* Pegs of different sizes. The ends of the arms take the biggest ones, the bends between them the
   next, and what is left has to make do with the room, so an arm gets narrow on its way in. */
export function sizes(set, pegs, c, r, { end = 64, bend = 52, least = 16 } = {}) {
  const has = new Set(set.map(String)), at = (x, y) => (x < 0 || y < 0 || x >= c || y >= r ? null : pegs[y * c + x]), near = (x, y) => N4.map(([a, b]) => [x + a, y + b]).filter(([a, b]) => at(a, b)), done = new Map();
  const room = (x, y, most) => { let m = most; for (let Y = 0; Y < r; Y++) for (let X = 0; X < c; X++) if (done.has(X + ',' + Y)) m = Math.min(m, PITCH * Math.hypot(X - x, Y - y) - 3 - done.get(X + ',' + Y)); return m; };
  const all = pegs.slice(0, c * r).map((_, i) => [i % c, Math.floor(i / c)]), links = ([x, y]) => near(x, y).filter((p) => has.has(p + '')).length;
  const rank = [[all.filter((p) => has.has(p + '') && links(p) <= 1), end], [all.filter((p) => !has.has(p + '') && links(p) >= 2), bend]];
  for (const [L, want] of rank) { const top = L.map((p) => [p, room(...p, want)]); for (const [p, m] of top) { let k = Math.max(least, m); for (const [q] of top) if (q !== p) { const d = PITCH * Math.hypot(q[0] - p[0], q[1] - p[1]); k = Math.min(k, (d - 3) / 2 > want ? want : Math.max((d - 3) / 2, 0)); } done.set(p + '', Math.max(least, Math.min(m, k))); } }
  const left = all.filter((p) => !done.has(p + '')), got = left.map((p) => { let m = room(...p, 46); for (const q of near(...p)) if (!done.has(q + '')) m = Math.min(m, (PITCH - 3) / 2); return Math.max(least, m); });
  left.forEach((p, i) => done.set(p + '', got[i])); for (const [k, v] of done) { const [x, y] = k.split(',').map(Number); at(x, y).r = Math.round(v); }
}
/* a sign drawn by hand, one letter per peg */
const drawnBy = (rows) => rows.flatMap((q, y) => [...q].flatMap((k, x) => (k === 'x' ? [[x, y]] : [])));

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
  table(R, sheet, [m, n] = [3, 3]) {  const b = board(m * 4 - 1, n * 5 - 1, 46), hot = Math.floor(R() * m * n); for (let i = 0; i < m * n; i++) solid(b, sign(3, 4, b.pegs, R, { fill: 0.58, tries: 24, at: [(i % m) * 4, Math.floor(i / m) * 5] }), i === hot ? HOT[sheet] : LIGHT[sheet]); return [m * 4 - 1, n * 5 - 1, b]; },
  track(R, sheet, [c, r] = [4, 6]) { const b = board(c, r, 40); put(b, sign(c, r, b.pegs, R, { fill: 0.5, diag: 0.12, thin: 0.92, tries: tries(c, r, 44) }), { style: 'five', ink: LIGHT[sheet], w: 64 }); return [c, r, b]; },
  drawn(R, sheet, z) { const [c, r, b] = LAYOUTS.sign(R, sheet, z); b.cords.forEach((q) => { if (!q.neg) q.ink = HOT[sheet]; }); return [c, r, b, true]; },
  mirror(R, sheet, [c, r] = [5, 7], ways = 1) { const b = board(c, r, 46); solid(b, twin(c, r, b.pegs, R, { ways, tries: tries(c, r, 70) }), LIGHT[sheet]); return [c, r, b]; },
  both(R, sheet, z = [5, 5]) { return LAYOUTS.mirror(R, sheet, z, 2); },
  body(R, sheet, [c, r] = [4, 6]) { const b = board(c, r, 46); solid(b, sign(c, r, b.pegs, R, { tries: tries(c, r, 44) }), 0); b.cords.forEach((q) => { if (!q.neg) q.echo = 3; }); return [c, r, b]; },
  over(R, sheet, [c, r] = [5, 7]) { const b = board(c, r, 40); solid(b, sign(c, r, b.pegs, R, { fill: 0.5, tries: tries(c, r, 44) }), HOT[sheet]); put(b, sign(c, r, b.pegs, R, { fill: 0.45, diag: 0.1, thin: 0.92, tries: tries(c, r, 44) }).slice(0, 1), { style: 'five', ink: LIGHT[sheet], w: 64 }); return [c, r, b]; },
  /* the same on both sides, bends all round, and pegs of different sizes when `grown` */
  bloom(R, sheet, [c, r] = [5, 5], { ways = 2, grown, bends = 1.2, style = 'solid', ink, echo = 0, rows, drawn, fill = 0.55, diag = 0.35, thin = 0.75, w = 64 } = {}) {
    const b = board(c, r, style === 'five' ? 40 : 46); let L; if (rows) { const set = drawnBy(rows); if (grown) sizes(set, b.pegs, c, r, grown); L = bandsOf(set, b.pegs).sort((p, q) => q.length - p.length); } else L = twin(c, r, b.pegs, R, { ways, grown, bends, fill, diag, thin, tries: tries(c, r, 90) });
    const k = ink ?? (drawn ? HOT[sheet] : LIGHT[sheet]); if (style === 'solid') solid(b, L, k); else put(b, L, { style, ink: k, w }); b.cords.forEach((q) => { if (!q.neg) q.echo = echo; }); return [c, r, b, drawn];
  },
  /* two of them, one filled and one in five lines, on the same pegs */
  duet(R, sheet, [c, r] = [5, 7], { ways = [1, 1], under = HOT[sheet], line = LIGHT[sheet], echo = 0 } = {}) {
    const b = board(c, r, 40), T = tries(c, r, 90); solid(b, twin(c, r, b.pegs, R, { ways: ways[0], bends: 1, fill: 0.55, tries: T }), under); b.cords.forEach((q) => { if (!q.neg) q.echo = echo; });
    put(b, twin(c, r, b.pegs, R, { ways: ways[1], fill: 0.45, diag: 0.1, thin: 0.92, tries: T }).slice(0, 1), { style: 'five', ink: line, w: 64 }); return [c, r, b];
  },
  /* a page of them */
  page(R, sheet, [m, n, a = 5, h = 5] = [2, 2], { grown, ways = 2, echo = 0 } = {}) {
    const C = m * (a + 1) - 1, D = n * (h + 1) - 1, b = board(C, D, 46), hot = Math.floor(R() * m * n);
    if (grown) b.pegs.forEach((g, p) => { if (p % C % (a + 1) === a || Math.floor(p / C) % (h + 1) === h) g.r = 30; });
    for (let i = 0; i < m * n; i++) { const x = (i % m) * (a + 1), y = Math.floor(i / m) * (h + 1), own = board(a, h, 46), L = twin(a, h, own.pegs, R, { ways: ways || 1 + Math.floor(R() * 2), grown, bends: 1.2, fill: 0.5, tries: 40 }), home = (p) => (p < 0 ? p : (Math.floor(p / a) + y) * C + (p % a) + x);
      own.pegs.forEach((g, p) => { b.pegs[home(p)].r = g.r; }); L.forEach((q, j) => b.cords.push(cord(q.map((k) => ({ ...k, p: home(k.p) })), { style: 'solid', ink: i === hot ? HOT[sheet] : LIGHT[sheet], ...(j ? { neg: true } : { echo }) }))); }
    return [C, D, b];
  },
};
const tries = (c, r, n) => Math.max(4, Math.round(haste * Math.max(10, n * Math.min(1, 40 / (c * r)))));
export function poster({ layout, seed, sheet, size, more }) {
  const [cols, rows, b, drawn] = LAYOUTS[layout](rng(seed), sheet, size, more);
  return { cols, rows, sheet, boards: [b], ...(drawn ? { drawn: true } : {}) };
}
/* Boards to choose from, across by down, and what looks good on each. */
export const SIZES = [[3, 3], [4, 6], [6, 6], [9, 5], [3, 8], [7, 9]];
/* the ways to make one: a layout, the papers it looks good on, what to ask of it */
const ENDS = { end: 80, bend: 40, least: 14 }, BENDS = { end: 34, bend: 70, least: 14 }, SOFT = { end: 64, bend: 52 };
const WAYS = {
  sign: ['sign', ['cream', 'black', 'orange', 'yellow', 'white']], two: ['two', ['cream', 'white']], over: ['over', ['cream', 'black']], track: ['track', ['blue', 'cream', 'black']],
  mirror: ['mirror', ['black', 'cream', 'blue', 'orange', 'yellow']], both: ['both', ['blue', 'black', 'orange']], table: ['table', ['cream', 'black', 'stone'], {}, [2, 2]],
  fade: ['body', ['blue', 'black', 'orange']], glow: ['bloom', ['blue', 'black', 'orange'], { echo: 3, ways: 1, grown: SOFT }],
  ends: ['bloom', ['blue', 'black', 'orange'], { grown: ENDS, thin: 0.9, fill: 0.45 }], bends: ['bloom', ['blue', 'black', 'orange'], { grown: BENDS }],
  five: ['bloom', ['blue', 'black', 'orange'], { style: 'five', thin: 0.92, diag: 0.15, fill: 0.5 }], duet: ['duet', ['black', 'blue', 'cream']],
  drawn: ['bloom', ['blue', 'black', 'yellow'], { drawn: true, grown: SOFT }], page: ['page', ['blue', 'black', 'orange'], { grown: SOFT }, [1, 2, 7, 4]],
};
const SUITS = [['both', 'two', 'ends', 'fade', 'track', 'mirror'], ['fade', 'ends', 'duet', 'mirror', 'glow', 'five', 'over', 'drawn', 'sign'], ['ends', 'glow', 'five', 'mirror', 'drawn', 'bends', 'fade'], ['glow', 'five', 'both', 'ends', 'fade', 'duet'], ['mirror', 'fade', 'five', 'ends', 'duet', 'drawn'], ['table', 'bends', 'glow', 'page', 'five', 'ends']];
/* the ones picked by eye for each board come first, then it is by lot */
export const PICKED = [[2, 1, 3, 6, 4, 9, 13, 12], [0, 11, 3, 2, 7, 13, 8, 15], [8, 3, 11, 0, 13, 9, 12, 7], [0, 3, 11, 7, 2, 6, 10, 5], [1, 15, 10, 8, 0, 7, 3, 11], [5, 11, 8, 7, 6, 10, 9, 14]];
export function lot(k, n) { const R = rng(n * 7919 + k), [layout, papers, more, size = SIZES[k]] = WAYS[SUITS[k][n % SUITS[k].length]]; return poster({ layout, seed: n * 31 + 7, sheet: pick(R, papers), size, more }); }
export function sized(k, n) { return READY_SIZED[k]?.[n] ? decode(READY_SIZED[k][n]) : hurry(() => lot(k, n + 12)); }
/* made on the spot, on a phone maybe: fewer tries, so nobody waits */
let haste = 1; const hurry = (f) => { haste = 0.4; try { return f(); } finally { haste = 1; } };
/* Every poster has a number and keeps it, so a link can bring it back. These are the ones
   that stayed, in the order shuffle shows them. Their drawings are in scripts/posters.json. */
export const ORDER = [79, 63, 15, 117, 109, 18, 37, 119, 28, 85, 113, 10, 2, 124, 65, 31, 133, 14, 120, 38, 136, 11, 87, 144, 13, 111, 73, 54, 138, 42, 26, 115, 81, 33, 145, 99, 46, 121, 60, 68, 116, 57, 155, 89, 52, 129, 4, 112, 146, 78, 83, 150, 44, 103, 128, 19, 141, 75, 20, 148, 29, 137, 35, 122, 92, 151, 69, 132, 27, 123, 140, 102, 110, 147, 23, 125, 97, 143, 152, 108, 139, 84, 127, 95, 149, 118, 130, 154, 131, 135, 114, 142, 126, 153, 134];
export const next = (n) => { const i = ORDER.indexOf(n); return i < 0 ? (n >= 1000 ? n + 1 : ORDER[0]) : ORDER[i + 1] ?? 1000; };
/* after those it goes on by lot, from 1000 */
export function numbered(n) { return READY[n] ? decode(READY[n]) : hurry(() => lot((n * 5 + 1) % 6, n)); }
