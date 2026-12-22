/* Letters made the way everything here is made: a cord goes round some pegs and
   pulls tight. Each letter is only a set of pegs, seven high. The V in the H, the
   blade of the T and the waist of the B are what the tension does by itself. */
import { bandsOf, board, cord, makePegs } from './compose.js';
import { pack, unpack } from './band.js';

const G = {};
`A ###/#.#/#.#/###/#.#/#.#/#.#
B ###/#.#/#.#/##./#.#/#.#/###
C .##/#../#../#../#../#../.##
D ##./#.#/#.#/#.#/#.#/#.#/##.
E ###/#../#../###/#../#../###
F ###/#../#../###/#../#../#..
G .###/#.../#.../#.##/#..#/#..#/.###
H #..#/#..#/#..#/####/#..#/#..#/#..#
I #/#/#/#/#/#/#
J ..#/..#/..#/..#/..#/#.#/###
K #..#/#.#./##../#.../##../#.#./#..#
L #../#../#../#../#../#../###
M #...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#
N #...#/##..#/##..#/#.#.#/#..##/#..##/#...#
O ###/#.#/#.#/#.#/#.#/#.#/###
P ###/#.#/#.#/###/#../#../#..
Q ###./#.#./#.#./#.#./#.#./#.#./####
R ###/#.#/#.#/##./##./#.#/#.#
S .##/#../#../###/..#/..#/##.
T ###/.#./.#./.#./.#./.#./.#.
U #..#/#..#/#..#/#..#/#..#/#..#/####
V #.#/#.#/#.#/#.#/#.#/#.#/.#.
W #...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#
X #.#/#.#/#.#/.#./#.#/#.#/#.#
Y #.#/#.#/#.#/###/.#./.#./.#.
Z ###/..#/..#/.#./#../#../###
0 ###/#.#/#.#/#.#/#.#/#.#/###
1 ##/.#/.#/.#/.#/.#/.#
2 ##./..#/..#/###/#../#../###
3 ###/..#/..#/.##/..#/..#/###
4 #.#/#.#/#.#/###/..#/..#/..#
5 ###/#../#../###/..#/..#/###
6 ###/#../#../###/#.#/#.#/###
7 ###/..#/..#/.#./.#./.#./.#.
8 ###/#.#/#.#/###/#.#/#.#/###
9 ###/#.#/#.#/###/..#/..#/###
! #/#/#/#/#/./#
? ###/..#/..#/.##/.#./.../.#.
. ./././././././#
- .../.../.../###/.../.../...
♥ .../##.##/#####/#####/.###./..#../.....`.split('\n').forEach((l) => { G[l[0]] = l[0] === '.' ? ['', '', '', '', '', '', '#'] : l.slice(2).split('/'); });
const HIGH = 7;
export const wide = (ch) => (ch === ' ' ? 1 : Math.max(...G[ch].map((r) => r.length)));

/* what can be written: accents are dropped, everything unknown too */
export const clean = (t) => [...t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/<3|[❤💛💙💚🧡💜🖤🤍]\uFE0F?/gu, '♥')].filter((c) => G[c] || c === ' ').join('').replace(/ +/g, ' ').replace(/^ /, '').slice(0, 24);

const made = {};
/* a letter is worked out once, on a board of its own */
export function shape(ch, r) {
  return (made[ch + r] ||= (() => {
    const w = wide(ch), pegs = makePegs(w, HIGH, r), cells = G[ch].flatMap((row, y) => [...row].flatMap((c, x) => (c === '#' ? [[x, y]] : [])));
    return { w, cords: bandsOf(cells, pegs).map((n) => pack(n)) };
  })());
}

/* The lines that show the word biggest in a space of this shape. Words stay whole when they can. */
export function lines(text, aspect) {
  const t = text.trim(), size = (L) => Math.min(aspect / Math.max(...L.map((l) => [...l].reduce((s, c) => s + wide(c), 0))), 1 / (L.length * HIGH));
  let best = [t], top = size([t]);
  const chars = [...t];
  const walk = (from, left, L) => {
    if (left === 0) { const last = chars.slice(from).join('').trim(); if (!last) return; const all = [...L, last]; let s = size(all); for (let i = 0, p = 0; i < all.length - 1; i++) { p = chars.join('').indexOf(all[i], p) + all[i].length; if (chars[p] !== ' ') s *= t.includes(' ') ? 0.62 : 0.5; } if (s > top) { top = s; best = all; } return; }
    for (let i = from + 1; i < chars.length; i++) { const l = chars.slice(from, i).join('').trim(); if (l) walk(i, left - 1, [...L, l]); }
  };
  for (let n = 1; n < Math.min(4, chars.length); n++) walk(0, n, []);
  return best;
}

/* The word as a drawing. `kept` holds cords that stand already, so they are not woven twice. */
export function write(text, aspect, { inks, w = 20, r = 30, sheet = 'white' }) {
  const L = lines(text, aspect), len = L.map((l) => [...l].reduce((s, c) => s + wide(c), 0)), cols = Math.max(...len, 2), rows = L.length * HIGH;
  const b = board(cols, rows, r); let n = 0;
  L.forEach((l, k) => {
    let x = Math.floor((cols - len[k]) / 2);
    // an odd one out moves over half a step, so every line sits in the middle
    if ((cols - len[k]) % 2) for (let y = 0; y < HIGH; y++) for (let q = 0; q < cols; q++) { const g = b.pegs[(k * HIGH + y) * cols + q]; g.x += 50; if (q === cols - 1) g.off = true; }
    for (const ch of l) {
      if (ch !== ' ') {
        const s = shape(ch, r), ink = inks[n % inks.length];
        for (const c of s.cords) { const q = cord(unpack(c.map(([p, d, sweep]) => [Math.floor(p / s.w + k * HIGH) * cols + (p % s.w) + x, d, sweep]), b.pegs), { ink, w }); q.at = n; b.cords.push(q); }
        n++;
      }
      x += wide(ch);
    }
  });
  return { cols, rows, sheet, boards: [b] };
}
