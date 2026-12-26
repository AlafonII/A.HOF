/* Compositions: the pegboard, the inks, and ways to fill a board. */
import { trace, node } from './band.js';

export const PITCH = 100; // distance between pegs, in board units

/* A sheet is a paper and the inks that work on it. The interface takes its own
   colour from the sheet, so the tool always looks like the print. */
export const SHEETS = {
  white: { peg: '#D9BE97', paper: '#FAFCFD', ink: '#15181B', blend: 'multiply', inks: ['#F56400', '#F98BC5', '#4DB8EC', '#FAD51E', '#35C98A', '#8A5BE8', '#15181B'], names: ['orange', 'pink', 'blue', 'yellow', 'green', 'violet', 'black'] },
  cream: { peg: '#D9BE97', paper: '#F5F1E6', ink: '#17160F', blend: 'multiply', inks: ['#F56400', '#F98BC5', '#4DB4F0', '#FFD928', '#35C98A', '#7F55DB', '#17160F'], names: ['orange', 'pink', 'blue', 'yellow', 'green', 'violet', 'black'] },
  black: { peg: '#2A2B2E', paper: '#0C0C0D', ink: '#FAFCFD', blend: 'screen', inks: ['#E8291C', '#8F1410', '#F56400', '#FAFCFD', '#6E7479', '#2B6BF3', '#F7C51E'], names: ['red', 'dark red', 'orange', 'white', 'grey', 'blue', 'yellow'] },
  yellow: { peg: '#E3B400', paper: '#FFE61F', ink: '#1A1712', blend: 'multiply', inks: ['#FF8A1F', '#F4511E', '#F56400', '#1A1712', '#EF7BB0', '#29A3DB', '#FFFFFF'], names: ['light orange', 'vermilion', 'orange', 'black', 'pink', 'blue', 'white'] },
  blue: { peg: '#3E5BF0', paper: '#1F3FE0', ink: '#FFFFFF', blend: 'source-over', inks: ['#FFFFFF', '#FF8FC6', '#F56400', '#8FD4FF', '#0B1A66', '#FFE61F', '#37D39B'], names: ['white', 'pink', 'orange', 'pale blue', 'navy', 'yellow', 'green'] },
  orange: { peg: '#FF9A4D', paper: '#F56400', ink: '#17160F', blend: 'source-over', inks: ['#17160F', '#FAFCFD', '#FFD928', '#FFB3D6', '#8E2A00', '#1F3FE0', '#F5F1E6'], names: ['black', 'white', 'yellow', 'pink', 'brown', 'blue', 'cream'] },
  pink: { peg: '#F08FBC', paper: '#FFB4D6', ink: '#1C1116', blend: 'source-over', inks: ['#F2331F', '#1F3FE0', '#FFFFFF', '#FF7A14', '#1C1116', '#FFE14D', '#8A2BB8'], names: ['red', 'blue', 'white', 'orange', 'black', 'yellow', 'violet'] },
  green: { peg: '#2A8A70', paper: '#0D5C49', ink: '#FFFFFF', blend: 'source-over', inks: ['#FFFFFF', '#FF9CCB', '#FF6A14', '#8BE3BC', '#FFD92B', '#08332A', '#B9A6FF'], names: ['white', 'pink', 'orange', 'mint', 'yellow', 'dark green', 'lilac'] },
  sky: { peg: '#6FBCE6', paper: '#9BD8F8', ink: '#101A33', blend: 'source-over', inks: ['#1F3FE0', '#FFFFFF', '#F5400F', '#FF8FC6', '#101A33', '#FFE14D', '#0B7358'], names: ['blue', 'white', 'red', 'pink', 'black', 'yellow', 'green'] },
  stone: { peg: '#D9BE97', paper: '#C9CED2', ink: '#15181B', blend: 'source-over', inks: ['#F56400', '#15181B', '#FFFFFF', '#5C6B78', '#D8344A', '#2F6FD6', '#F3C623'], names: ['orange', 'black', 'white', 'slate', 'red', 'blue', 'yellow'] },
};
for (const k in SHEETS) SHEETS[k].name = k;

export function makePegs(cols, rows, r) {
  const out = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) out.push({ x: x * PITCH, y: y * PITCH, r });
  return out;
}

let cid = 1;
export const cord = (nodes, o = {}) => ({ id: cid++, nodes, ink: 0, w: 24, style: 'line', neg: false, echo: 0, ...o });

/* Outline of a set of cells, through the channels between the pegs. */
export function regionLoops(cells) {
  const has = new Set(cells.map(([x, y]) => x + ',' + y));
  const next = new Map();
  const edge = (a, b) => { const k = a.join(); if (!next.has(k)) next.set(k, []); next.get(k).push(b); };
  for (const [x, y] of cells) {
    if (!has.has(x + ',' + (y - 1))) edge([x, y], [x + 1, y]);
    if (!has.has(x + 1 + ',' + y)) edge([x + 1, y], [x + 1, y + 1]);
    if (!has.has(x + ',' + (y + 1))) edge([x + 1, y + 1], [x, y + 1]);
    if (!has.has(x - 1 + ',' + y)) edge([x, y + 1], [x, y]);
  }
  const loops = [];
  while (next.size) {
    // start where there is only one way to go, or two dots that touch by a corner would join or not by luck
    const start = [...next.keys()].find((k) => next.get(k).length === 1) ?? next.keys().next().value;
    let k = start, dir = null;
    const loop = [];
    do {
      const from = k.split(',').map(Number), outs = next.get(k);
      // where two cells touch at a corner, turn right: they stay two shapes joined at a neck
      let i = 0;
      if (outs.length > 1 && dir) i = outs.findIndex((b) => dir[0] * (b[1] - from[1]) - dir[1] * (b[0] - from[0]) < 0);
      const to = outs.splice(Math.max(0, i), 1)[0];
      if (!outs.length) next.delete(k);
      dir = [to[0] - from[0], to[1] - from[1]];
      loop.push({ x: (from[0] - 0.5) * PITCH, y: (from[1] - 0.5) * PITCH });
      k = to.join();
    } while (k !== start);
    loops.push(loop);
  }
  return loops;
}

export const bandsOf = (cells, pegs) => regionLoops(cells).map((l) => trace(l, pegs)).filter((n) => n.length);

/* A shape grown by tapping. The first peg starts it, every other one is reached from the
   nearest peg it already has, and a peg tapped again is let go. It can never cross itself. */
export function reach(set, q, cols) {
  const has = new Set(set); if (has.delete(q)) return [...has];
  const X = (p) => p % cols, Y = (p) => Math.floor(p / cols), far = (p) => { const a = Math.abs(X(p) - X(q)), b = Math.abs(Y(p) - Y(q)); return Math.max(a, b) + 0.3 * Math.min(a, b); };
  const from = [...has].sort((a, b) => far(a) - far(b))[0]; has.add(q);
  if (from == null) return [q];
  for (let x = X(from), y = Y(from); x !== X(q) || y !== Y(q);) {
    const a = Math.abs(X(q) - x), b = Math.abs(Y(q) - y); // straight along the long side, and at most a diagonal at the end
    if (a > b || (a === b && a > 1)) x += Math.sign(X(q) - x); else if (b > a) y += Math.sign(Y(q) - y); else { x += Math.sign(X(q) - x); y += Math.sign(Y(q) - y); }
    has.add(y * cols + x);
  }
  return [...has];
}
/* the cords round those pegs, biggest first. a filled one gets a cut for every hole */
export function shapeOf(set, cols, pegs, look) {
  const area = (l) => l.reduce((s, a, i) => { const b = l[(i + 1) % l.length]; return s + a.x * b.y - b.x * a.y; }, 0);
  return regionLoops(set.map((p) => [p % cols, Math.floor(p / cols)])).map((l) => [area(l), trace(l, pegs)]).filter(([, n]) => n.length).sort((a, b) => b[0] - a[0])
    .map(([size, n]) => cord(n, size < 0 && look.style === 'solid' ? { style: 'solid', ink: look.ink, neg: true } : { ...look }));
}

export const rng = (seed) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/* A wandering set of neighbouring pegs. `bulk` 0 gives snakes, 1 gives blocks. */
function wander(cols, rows, size, bulk, rnd) {
  const cells = [[Math.floor(rnd() * cols), Math.floor(rnd() * rows)]];
  const has = new Set([cells[0].join()]);
  let head = cells[0], guard = 0;
  while (cells.length < size && guard++ < 400) {
    const from = rnd() < 0.72 ? head : cells[Math.floor(rnd() * cells.length)];
    const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(rnd() * 4)];
    const c = [from[0] + dx, from[1] + dy];
    if (c[0] < 0 || c[1] < 0 || c[0] >= cols || c[1] >= rows || has.has(c.join())) continue;
    const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => has.has([c[0] + a, c[1] + b].join())).length;
    if (near > 1 && rnd() > bulk) continue;
    cells.push(c); has.add(c.join()); head = c;
  }
  return cells;
}

/* Weave: n cords that together cover as much of the board as they can. */
export function weave(board, cols, rows, opt = {}) {
  const rnd = rng(opt.seed ?? Math.floor(Math.random() * 1e9));
  const n = opt.n ?? 4, bulk = opt.bulk ?? 0.12;
  const area = cols * rows, pegs = board.pegs, out = [];
  const seen = new Map();
  for (let i = 0; i < n; i++) {
    let best = null, score = -1e9, nodes = null;
    for (let k = 0; k < 14; k++) {
      const size = Math.max(3, Math.round((area / n) * (0.85 + rnd() * 0.75)));
      const cells = wander(cols, rows, size, bulk, rnd);
      const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]);
      const spread = Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys);
      let s = spread * 0.7;
      for (const c of cells) s += [1.4, 0.25, -1.2, -3][Math.min(3, seen.get(c.join()) || 0)];
      // long quiet lines: every slight kink past a peg counts against it
      const line = bandsOf(cells, pegs).sort((a, b) => b.length - a.length)[0]; if (!line) continue;
      if (opt.style !== 'solid') for (const q of line) if (q.s < 0.4) s -= 1.1;
      if (s > score) { score = s; best = cells; nodes = line; }
    }
    if (!nodes) continue;
    for (const c of best) seen.set(c.join(), (seen.get(c.join()) || 0) + 1);
    out.push(cord(nodes, { ink: opt.inks ? opt.inks[i % opt.inks.length] : i, w: opt.w ?? 24, style: opt.style ?? 'line', echo: opt.echo ?? 0 }));
  }
  return out;
}

const glyph = (rowsText) => rowsText.flatMap((r, y) => [...r].flatMap((c, x) => (c === '#' ? [[x, y]] : [])));
const LETTERS = {
  a: ['####', '#..#', '####', '#..#', '#..#'],
  h: ['#..#', '#..#', '####', '#..#', '#..#'],
  o: ['####', '#..#', '#..#', '#..#', '####'],
  f: ['####', '#...', '###.', '#...', '#...'],
};

/* the sign: tall letters, one tube each */
const TALL = {
  a: ['###', '#.#', '#.#', '###', '#.#', '#.#', '#.#'],
  '.': ['#'],
  h: ['#..#', '#..#', '#..#', '####', '#..#', '#..#', '#..#'],
  o: ['###', '#.#', '#.#', '#.#', '#.#', '#.#', '###'],
  f: ['###', '#..', '#..', '###', '#..', '#..', '#..'],
};
function sign(p, portrait) {
  const at = portrait ? { a: [0, 0], '.': [3, 6], h: [4, 0], o: [0, 7], f: [4, 7] } : { a: [0, 0], '.': [3, 6], h: [4, 0], o: [8, 0], f: [11, 0] };
  const cols = portrait ? 8 : 14, rows = portrait ? 14 : 7, b = board(cols, rows, p.r);
  Object.entries(at).forEach(([ch, [x, y]], i) => { for (const n of bandsOf(glyph(TALL[ch]).map(([a, c]) => [a + x, c + y]), b.pegs)) b.cords.push(cord(n, { ink: p.inks[i], w: p.w })); });
  return { cols, rows, sheet: p.sheet, boards: [b] };
}

export function board(cols, rows, r = 37) { return { r, pegs: makePegs(cols, rows, r), cords: [] }; }

function letter(ch, ink) {
  const b = board(4, 5, 41);
  const [outer, ...holes] = bandsOf(glyph(LETTERS[ch]), b.pegs);
  b.cords.push(cord(outer, { style: 'solid', ink }));
  for (const h of holes) b.cords.push(cord(h, { style: 'solid', neg: true }));
  return b;
}

/* The plates: finished boards to start from. Each is made, never stored. */
export const PLATES = [
  { id: 'sign', name: 'a.hof, as a sign', sheet: 'white', cols: 14, rows: 7, sign: true, w: 20, r: 30, inks: [0, 6, 1, 2, 3] },
  { id: 'cord', name: 'five cords on white', sheet: 'white', cols: 7, rows: 5, seed: 13, n: 5, w: 26, r: 37, inks: [0, 1, 2, 3, 4] },
  { id: 'red', name: 'red echo on black', sheet: 'black', cols: 6, rows: 6, seed: 5, n: 2, w: 34, r: 36, inks: [0, 0], echo: 3 },
  { id: 'sun', name: 'orange on yellow', sheet: 'yellow', cols: 6, rows: 6, seed: 23, n: 5, w: 36, r: 36, inks: [0, 1, 0, 2, 0] },
  { id: 'rail', name: 'triple lines on blue', sheet: 'blue', cols: 7, rows: 5, seed: 34, n: 4, w: 44, r: 38, inks: [0, 1, 2, 3], style: 'inline' },
  { id: 'a.hof', name: 'the letters a h o f', sheet: 'white', cols: 4, rows: 5, letters: 'ahof', style: 'solid', inks: [6, 6, 6, 0] },
];

/* On a phone the board stands up: columns and rows swap. */
export function plate(p, portrait) {
  if (p.sign) return sign(p, portrait);
  let { cols, rows } = p;
  if (portrait && cols > rows) [cols, rows] = [rows, cols];
  else if (portrait && cols === rows && !p.letters) { cols = Math.min(5, cols); rows = cols + 2; }
  if (p.letters) return { cols, rows, sheet: p.sheet, boards: [...p.letters].map((c, i) => letter(c, p.inks[i])) };
  const b = board(cols, rows, p.r);
  b.cords = weave(b, cols, rows, p);
  return { cols, rows, sheet: p.sheet, boards: [b] };
}
export { node };
