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
  for (let i = 0; i < tries; i++) { const set = grow(c, r, R, fill * (0.85 + R() * 0.3), diag, thin).map(([x, y]) => [x + at[0], y + at[1]]), L = bandsOf(set, pegs).sort((a, b) => b.length - a.length), s = read(L, pegs, c, r); if (s > top) { top = s; best = Object.assign(L, { set }); } }
  return best;
}
/* a sign that is the same on both sides (`ways` 1), or top and bottom too (`ways` 2) */
function twin(c, r, pegs, R, { ways = 1, fill = 0.55, diag = 0.3, thin = 0.75, tries = 60, at = [0, 0], bends = 0, grown } = {}) {
  let best = [], top = -1e9, keep = []; const C = Math.ceil(c / 2), Q = ways > 1 ? Math.ceil(r / 2) : r;
  for (let i = 0; i < tries; i++) {
    const half = grow(C, Q, R, fill * (0.85 + R() * 0.3), diag, thin); if (!half.some(([x]) => x === C - 1) || (ways > 1 && !half.some(([, y]) => y === Q - 1))) continue;
    const all = new Map(); for (const [x, y] of half) for (const X of [x, c - 1 - x]) for (const Y of ways > 1 ? [y, r - 1 - y] : [y]) all.set(X + ',' + Y, [X + at[0], Y + at[1]]);
    if (grown) sizes([...all.values()], pegs, c, r, grown);
    const L = bandsOf([...all.values()], pegs).sort((a, b) => b.length - a.length); if (!even(L[0], pegs, at[0] + (c - 1) / 2)) continue; const s = read(L, pegs, c, r) - (all.size > 0.86 * c * r ? 4 : 0) - (bends ? flat(L[0], pegs, c, r) * bends : 0); if (s > top) { top = s; best = L; keep = [...all.values()]; }
  }
  if (grown && keep.length) sizes(keep, pegs, c, r, grown); return Object.assign(best, { set: keep });
}
/* pegs that only touch by a corner can end up on one side and not on the other */
const even = (loop, pegs, mid) => { if (!loop) return false; const at = loop.map(({ p }) => [pegs[p].x / PITCH - mid, pegs[p].y]); return at.every(([x, y]) => at.some(([a, b]) => Math.abs(a + x) < 0.1 && b === y)); };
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
const LIGHT = { cream: 6, white: 6, black: 3, yellow: 3, blue: 0, orange: 0, pink: 1, green: 0, sky: 0, stone: 1 }, HOT = { cream: 0, white: 0, black: 2, yellow: 1, blue: 2, orange: 1, pink: 0, green: 1, sky: 2, stone: 0 };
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
  /* the same on both sides, bends all round, and pegs of different sizes when `grown` */
  bloom(R, sheet, [c, r] = [5, 5], { ways = 2, grown, bends = 1.2, style = 'solid', ink, echo = 0, rows, drawn, fill = 0.55, diag = 0.35, thin = 0.75, w = 64 } = {}) {
    const b = board(c, r, style === 'five' ? 40 : 46); let L; if (rows) { const set = drawnBy(rows); if (grown) sizes(set, b.pegs, c, r, grown); L = bandsOf(set, b.pegs).sort((p, q) => q.length - p.length); } else L = twin(c, r, b.pegs, R, { ways, grown, bends, fill, diag, thin, tries: tries(c, r, 90) });
    const k = ink ?? (drawn ? HOT[sheet] : LIGHT[sheet]); if (style === 'solid') solid(b, L, k); else put(b, L, { style, ink: k, w }); b.cords.forEach((q) => { if (!q.neg) q.echo = echo; }); return [c, r, b, drawn];
  },
  /* a few of them on the same pegs, every one in its own ink, and a colour of its own where they
     cross. `of` takes the shape of an earlier one: moved, turned a quarter or upside down */
  mix(R, sheet, [c, r] = [5, 5], { parts, grown } = {}) {
    const b = board(c, r, parts.some((q) => q.style) ? 40 : 46), sets = [];
    parts.forEach(({ of, by = [0, 0], turn = 0, rows, size = [c, r], ways = 2, fill = 0.5, diag = 0.35, thin = 0.8, bends = 1.2, ...look }, i) => {
      const [a, h] = size; let set = rows ? drawnBy(rows) : of != null ? sets[of] : (ways ? twin : sign)(a, h, board(a, h, b.r).pegs, R, { ways, fill, diag, thin, bends, tries: tries(a, h, 90) }).set;
      for (let k = 0; k < turn; k++) set = set.map(([x, y]) => [h - 1 - y, x]); set = set.map(([x, y]) => [x + by[0], y + by[1]]).filter(([x, y]) => x >= 0 && y >= 0 && x < c && y < r); sets.push(set);
      if (!i && grown) sizes(set, b.pegs, c, r, grown); const L = bandsOf(set, b.pegs).sort((p, q) => q.length - p.length);
      if (look.style) put(b, L.slice(0, 1), { w: 64, ...look }); else L.forEach((n, j) => b.cords.push(cord(n, { style: 'solid', ...look, ...(j ? { neg: true, echo: 0, cross: undefined, into: undefined } : {}) })));
    });
    return [c, r, b];
  },
  /* a page of them */
  page(R, sheet, [m, n, a = 5, h = 5] = [2, 2], { grown, ways = 2, echo = 0, inks, into } = {}) {
    const C = m * (a + 1) - 1, D = n * (h + 1) - 1, b = board(C, D, 46), hot = Math.floor(R() * m * n);
    if (grown) b.pegs.forEach((g, p) => { if (p % C % (a + 1) === a || Math.floor(p / C) % (h + 1) === h) g.r = 30; });
    for (let i = 0; i < m * n; i++) { const x = (i % m) * (a + 1), y = Math.floor(i / m) * (h + 1), own = board(a, h, 46), L = twin(a, h, own.pegs, R, { ways: ways || 1 + Math.floor(R() * 2), grown, bends: 1.2, fill: 0.5, tries: 40 }), home = (p) => (p < 0 ? p : (Math.floor(p / a) + y) * C + (p % a) + x), ink = inks ? inks[i % inks.length] : i === hot ? HOT[sheet] : LIGHT[sheet];
      own.pegs.forEach((g, p) => { b.pegs[home(p)].r = g.r; }); L.forEach((q, j) => b.cords.push(cord(q.map((k) => ({ ...k, p: home(k.p) })), { style: 'solid', ink, ...(j ? { neg: true } : { echo, ...(into ? { into: into[i % into.length] } : {}) }) }))); }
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
/* what goes together on each paper: two inks, and the third one where they cross */
const MEET = {
  cream: [[1, 2, 5], [3, 1, 0], [2, 3, 4], [0, 2, 6], [5, 0, 1], [4, 1, 6]], black: [[0, 5, 3], [2, 5, 3], [3, 2, 0], [5, 6, 3], [6, 0, 2]],
  blue: [[0, 2, 1], [1, 5, 2], [3, 0, 4], [5, 6, 0], [2, 5, 0]], orange: [[1, 5, 0], [3, 5, 1], [2, 3, 1], [5, 2, 0], [3, 0, 1]], yellow: [[5, 4, 3], [1, 5, 3], [5, 6, 3], [0, 5, 3], [4, 5, 6]],
  pink: [[0, 1, 6], [5, 0, 3], [2, 1, 0], [1, 3, 2], [4, 2, 0], [6, 5, 0]], green: [[1, 3, 0], [2, 6, 0], [4, 1, 2], [3, 4, 0]], sky: [[2, 0, 4], [0, 3, 1], [5, 3, 2], [1, 2, 3], [0, 5, 6]],
};
/* an ink, and the one it fades into */
const FADES = { cream: [[1, 5], [3, 0], [0, 1]], black: [[6, 0], [3, 0], [3, 5]], blue: [[1, 2], [0, 1], [5, 2], [5, 1]], orange: [[1, 5], [2, 1], [3, 1]], pink: [[2, 0], [5, 3], [0, 6]], green: [[4, 2], [0, 3], [1, 4]], sky: [[1, 0], [3, 0], [5, 2]] };
const ALL = Object.keys(MEET);
/* the ways to make one: a layout, the papers it looks good on, what to ask of it */
const ENDS = { end: 80, bend: 40, least: 14 }, BENDS = { end: 34, bend: 70, least: 14 }, SOFT = { end: 64, bend: 52 };
const WAYS = {
  sign: ['sign', ['cream', 'black', 'orange', 'yellow', 'white']], two: ['two', ['cream', 'white']], track: ['track', ['blue', 'cream', 'black']],
  mirror: ['mirror', ['black', 'cream', 'blue', 'orange', 'yellow']], both: ['both', ['blue', 'black', 'orange']], table: ['table', ['cream', 'black', 'stone'], {}, [2, 2]],
  fade: ['body', ['blue', 'black', 'orange']], glow: ['bloom', ['blue', 'black', 'orange'], { echo: 3, ways: 1, grown: SOFT }],
  ends: ['bloom', ['blue', 'black', 'orange'], { grown: ENDS, thin: 0.9, fill: 0.45 }], bends: ['bloom', ['blue', 'black', 'orange'], { grown: BENDS }],
  five: ['bloom', ['blue', 'black', 'orange'], { style: 'five', thin: 0.92, diag: 0.15, fill: 0.5 }],
  drawn: ['bloom', ['blue', 'black', 'yellow'], { drawn: true, grown: SOFT }], page: ['page', ['blue', 'black', 'orange'], { grown: SOFT }, [1, 2, 7, 4]],
  cross: ['mix', ALL, (R, s) => { const [a, b, x] = pick(R, MEET[s]), ways = pick(R, [1, 2]); return { parts: [{ ink: a, ways }, { ink: b, cross: x, ways }] }; }],
  step: ['mix', ALL, (R, s, [c, r]) => { const [a, b, x] = pick(R, MEET[s]), by = c > r ? [2, 0] : [0, 2], size = [c - by[0], r - by[1]]; return { parts: [{ ink: a, size, ways: pick(R, [1, 2]) }, { ink: b, cross: x, of: 0, by }] }; }],
  into: ['mix', Object.keys(FADES), (R, s) => { const [ink, into] = pick(R, FADES[s]); return { grown: SOFT, parts: [{ ink, into, echo: 4, ways: pick(R, [0, 1]) }] }; }],
};
const SUITS = [['both', 'two', 'into', 'sign', 'ends', 'cross', 'track'], ['sign', 'into', 'two', 'five', 'mirror', 'cross', 'ends', 'track', 'fade', 'drawn', 'both'], ['cross', 'into', 'ends', 'sign', 'five', 'glow', 'mirror'], ['into', 'five', 'sign', 'both'], ['cross', 'into', 'five', 'sign', 'step', 'mirror'], ['page', 'into', 'table', 'ends', 'five', 'page', 'bends']];
/* the ones picked by eye for each board come first, then it is by lot */
export const PICKED = [[1, 2, 10, 9, 6, 11, 8, 14], [1, 2, 4, 7, 12, 9, 15, 13], [0, 4, 8, 13, 9, 12, 11, 6], [1, 0, 2, 15, 9, 8, 7, 11], [4, 5, 1, 2, 10, 3, 7, 11], [0, 5, 6, 10, 7, 2, 13, 14]];
export function lot(k, n) { const R = rng(n * 7919 + k), [layout, papers, more, size = SIZES[k]] = WAYS[SUITS[k][n % SUITS[k].length]], sheet = pick(R, papers); return poster({ layout, seed: n * 31 + 7, sheet, size, more: more?.call ? more(R, sheet, size) : more }); }
export function sized(k, n) { return READY_SIZED[k]?.[n] ? decode(READY_SIZED[k][n]) : hurry(() => lot(k, n + 12)); }
/* made on the spot, on a phone maybe: fewer tries, so nobody waits */
let haste = 1; const hurry = (f) => { haste = 0.4; try { return f(); } finally { haste = 1; } };
/* Every poster has a number and keeps it, so a link can bring it back. These are the ones
   that stayed, in the order shuffle shows them. Their drawings are in scripts/posters.json. */
export const ORDER = [110, 15, 63, 158, 79, 117, 28, 185, 111, 60, 27, 68, 208, 75, 10, 89, 19, 29, 69, 78, 175, 23, 166, 85, 33, 31, 44, 11, 81, 162, 127, 83, 161, 183, 114, 73, 92, 191, 203, 57, 87, 102, 157, 99, 65, 4, 199, 167, 13, 26, 119, 20];
export const next = (n) => { const i = ORDER.indexOf(n); return i < 0 ? (n >= 1000 ? n + 1 : ORDER[0]) : ORDER[i + 1] ?? 1000; };
/* after those it goes on by lot, from 1000 */
export function numbered(n) { return READY[n] ? decode(READY[n]) : hurry(() => lot((n * 5 + 1) % 6, n)); }
