/* Compositions: the pegboard, the inks, and ways to fill a board. */
import { trace, node } from './band.js';

export const PITCH = 100; // distance between pegs, in board units

/* A sheet is a paper and the inks that work on it. The interface takes its own
   colour from the sheet, so the tool always looks like the print. */
export const SHEETS = {
  white: { paper: '#FAFCFD', ink: '#15181B', blend: 'multiply', inks: ['#F56400', '#F98BC5', '#4DB8EC', '#FAD51E', '#35C98A', '#8A5BE8', '#15181B'], names: ['orange', 'pink', 'blue', 'yellow', 'green', 'violet', 'black'] },
  black: { paper: '#0C0C0D', ink: '#FAFCFD', blend: 'screen', inks: ['#E8291C', '#8F1410', '#F56400', '#FAFCFD', '#6E7479', '#2B6BF3', '#F7C51E'], names: ['red', 'dark red', 'orange', 'white', 'grey', 'blue', 'yellow'] },
  yellow: { paper: '#FFE61F', ink: '#1A1712', blend: 'multiply', inks: ['#FF8A1F', '#F4511E', '#F56400', '#1A1712', '#EF7BB0', '#29A3DB', '#FFFFFF'], names: ['light orange', 'vermilion', 'orange', 'black', 'pink', 'blue', 'white'] },
  blue: { paper: '#1F3FE0', ink: '#FFFFFF', blend: 'source-over', inks: ['#FFFFFF', '#FF8FC6', '#F56400', '#8FD4FF', '#0B1A66', '#FFE61F', '#37D39B'], names: ['white', 'pink', 'orange', 'pale blue', 'navy', 'yellow', 'green'] },
  stone: { paper: '#C9CED2', ink: '#15181B', blend: 'multiply', inks: ['#F56400', '#15181B', '#FFFFFF', '#5C6B78', '#D8344A', '#2F6FD6', '#F3C623'], names: ['orange', 'black', 'white', 'slate', 'red', 'blue', 'yellow'] },
};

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
    const start = next.keys().next().value;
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
    let best = null, score = -1e9;
    for (let k = 0; k < 10; k++) {
      const size = Math.max(3, Math.round((area / n) * (0.85 + rnd() * 0.75)));
      const cells = wander(cols, rows, size, bulk, rnd);
      const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]);
      const spread = Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys);
      let s = spread * 0.7;
      for (const c of cells) s += [1.4, 0.25, -1.2, -3][Math.min(3, seen.get(c.join()) || 0)];
      if (s > score) { score = s; best = cells; }
    }
    for (const c of best) seen.set(c.join(), (seen.get(c.join()) || 0) + 1);
    const nodes = bandsOf(best, pegs).sort((a, b) => b.length - a.length)[0];
    if (nodes) out.push(cord(nodes, { ink: opt.inks ? opt.inks[i % opt.inks.length] : i, w: opt.w ?? 24, style: opt.style ?? 'line', echo: opt.echo ?? 0 }));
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
  { id: 'cord', name: 'five cords on white', sheet: 'white', cols: 7, rows: 5, seed: 11, n: 5, w: 26, r: 37, inks: [0, 1, 2, 3, 4] },
  { id: 'red', name: 'red echo on black', sheet: 'black', cols: 6, rows: 6, seed: 5, n: 2, w: 34, r: 36, inks: [0, 0], echo: 3 },
  { id: 'sun', name: 'orange on yellow', sheet: 'yellow', cols: 6, rows: 6, seed: 21, n: 5, w: 36, r: 36, inks: [0, 1, 0, 2, 0] },
  { id: 'solid', name: 'solid shapes on grey', sheet: 'stone', cols: 5, rows: 5, seed: 8, n: 3, w: 24, r: 40, inks: [0, 1, 2], style: 'solid', bulk: 0.8 },
  { id: 'rail', name: 'triple lines on blue', sheet: 'blue', cols: 7, rows: 5, seed: 31, n: 4, w: 44, r: 38, inks: [0, 1, 2, 3], style: 'inline' },
  { id: 'a.hof', name: 'the letters a h o f', sheet: 'white', cols: 4, rows: 5, letters: 'ahof', style: 'solid', inks: [6, 6, 6, 0] },
];

/* On a phone the board stands up: columns and rows swap. */
export function plate(p, portrait) {
  let { cols, rows } = p;
  if (portrait && cols > rows) [cols, rows] = [rows, cols];
  else if (portrait && cols === rows && !p.letters) { cols = Math.min(5, cols); rows = cols + 2; }
  if (p.letters) return { cols, rows, sheet: p.sheet, boards: [...p.letters].map((c, i) => letter(c, p.inks[i])) };
  const b = board(cols, rows, p.r);
  b.cords = weave(b, cols, rows, p);
  return { cols, rows, sheet: p.sheet, boards: [b] };
}
export { node };
