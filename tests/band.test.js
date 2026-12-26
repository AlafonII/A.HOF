/* node tests/band.test.js */
import { trace, outline, radii, moveFree, node, solve, release, pack, unpack, TAU } from '../src/band.js';
import { reach, shapeOf } from '../src/compose.js';
import { build, blank, read, toggle, join, regrid, twin } from '../src/dots.js';
import { encode, decode } from '../src/doc.js';
import { numbered, ORDER } from '../src/poster.js';
let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('  x ' + m); } };
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const grid = (c, r, R = 37) => { const g = []; for (let y = 0; y < r; y++) for (let x = 0; x < c; x++) g.push({ x: x * 100, y: y * 100, r: R }); return g; };
const ring = (cx, cy, rx, ry, k = 40) => Array.from({ length: k }, (_, i) => ({ x: cx + rx * Math.cos((i / k) * TAU), y: cy + ry * Math.sin((i / k) * TAU) }));
const pts = (segs) => { const o = []; for (const s of segs) { const m = 24; for (let i = 0; i < m; i++) { const t = i / m; o.push(s.t === 'L' ? [s.x0 + (s.x1 - s.x0) * t, s.y0 + (s.y1 - s.y0) * t] : [s.x + s.r * Math.cos(s.a0 + s.da * t), s.y + s.r * Math.sin(s.a0 + s.da * t)]); } } return o; };
function check(nodes, pegs, label) {
  const s = outline(nodes, true, pegs), P = pts(s);
  let pen = 0, gap = 0;
  for (const [x, y] of P) for (const g of pegs) pen = Math.max(pen, g.r - Math.hypot(x - g.x, y - g.y));
  const e = s.map((q) => q.t === 'L' ? [q.x0, q.y0, q.x1, q.y1] : [q.x + q.r * Math.cos(q.a0), q.y + q.r * Math.sin(q.a0), q.x + q.r * Math.cos(q.a0 + q.da), q.y + q.r * Math.sin(q.a0 + q.da)]);
  e.forEach((q, i) => { const w = e[(i + 1) % e.length]; gap = Math.max(gap, Math.hypot(q[2] - w[0], q[3] - w[1])); });
  ok(pen < 0.1, `${label}: inside a peg by ${pen.toFixed(3)}`);
  ok(gap < 0.01, `${label}: outline breaks by ${gap.toFixed(3)}`);
  ok(nodes.every((c) => c.p >= 0), `${label}: loose corner left`);
}
// winding number of the drawn path round each centre must equal the band's
const wind = (P, x, y) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; let d = Math.atan2(q[1] - y, q[0] - x) - Math.atan2(p[1] - y, p[0] - x); while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; a += d; } return Math.round(a / TAU); };

const one = grid(1, 1); let b = trace(ring(0, 0, 70, 70), one); ok(b.length === 1 && Math.abs(b[0].s - TAU) < 1e-6, 'ring round one peg');
b = trace(ring(300, 300, 20, 20), grid(3, 3)); ok(b.length === 0, 'empty loop disappears ' + b.length);
b = trace(ring(50, 50, 130, 130), grid(2, 2)); ok(b.length === 4, 'four corners ' + b.length); check(b, grid(2, 2), 'square');

let mism = 0, t0 = Date.now();
const N = 600;
for (let k = 0; k < N; k++) {
  const pegs = grid(5, 5);
  // a smooth random closed stroke, crossing pegs freely
  const m = 5 + Math.floor(rnd() * 5), key = Array.from({ length: m }, (_, i) => { const a = (i / m) * TAU + rnd() * 0.8, r = 90 + rnd() * 190; return [200 + r * Math.cos(a), 200 + r * Math.sin(a)]; });
  const path = []; for (let i = 0; i < m; i++) for (let j = 0; j < 14; j++) { const [a, c, d, e] = [0, 1, 2, 3].map((q) => key[(i + q) % m]), t = j / 14; const f = (u) => 0.5 * (2 * c[u] + (d[u] - a[u]) * t + (2 * a[u] - 5 * c[u] + 4 * d[u] - e[u]) * t * t + (3 * c[u] - a[u] - 3 * d[u] + e[u]) * t ** 3); path.push({ x: f(0), y: f(1) }); }
  const nodes = trace(path, pegs); check(nodes, pegs, 'random ' + k);
  const Pd = path.map((p) => [p.x, p.y]), Pb = pts(outline(nodes, true, pegs));
  if (nodes.length) for (const g of pegs) if (wind(Pd, g.x, g.y) !== wind(Pb, g.x, g.y)) { const near = Math.min(...Pd.map((q) => Math.hypot(q[0] - g.x, q[1] - g.y))); if (near > 7) mism++; if (process.env.V) console.log(k, 'near', Math.min(...Pd.map((q) => Math.hypot(q[0] - g.x, q[1] - g.y))).toFixed(1), wind(Pd, g.x, g.y), wind(Pb, g.x, g.y), JSON.stringify(pack(nodes))); break; }
  if (nodes.length > 1) { // round trip
    const r = unpack(JSON.parse(JSON.stringify(pack(nodes))), pegs);
    ok(r.length === nodes.length, `pack ${k}: ${nodes.length} -> ${r.length}`); check(r, pegs, 'unpack ' + k);
  }
}
ok(mism === 0, `${mism}/${N} bands wrap other pegs than the ones drawn round`);
console.log(`${n - fails}/${n} ok, ${((Date.now() - t0) / N).toFixed(1)} ms per band`);

// shoving a peg about: the band keeps wrapping what it wrapped
for (let k = 0; k < 100; k++) {
  const pegs = grid(4, 4), nodes = trace(ring(150, 150, 60 + rnd() * 160, 60 + rnd() * 160), pegs); if (nodes.length < 2) continue;
  const before = pts(outline(nodes, true, pegs)), W = pegs.map((g) => wind(before, g.x, g.y));
  const g = pegs[Math.floor(rnd() * 16)]; const tx = g.x + (rnd() - 0.5) * 50, ty = g.y + (rnd() - 0.5) * 50;
  for (let i = 0; i < 20; i++) { g.x += (tx - g.x) / (20 - i); g.y += (ty - g.y) / (20 - i); solve(nodes, true, pegs); }
  check(nodes, pegs, 'shove ' + k);
  const after = pts(outline(nodes, true, pegs)); ok(pegs.every((q, i) => wind(after, q.x, q.y) === W[i]), 'shove changed the wrap ' + k);
}
// tapping pegs: the shape holds every peg it should and no other, however many taps
for (let k = 0; k < 200; k++) {
  const cols = 4 + Math.floor(rnd() * 3), pegs = grid(cols, 6); let set = [];
  for (let i = 0; i < 4 + k % 30; i++) { const q = Math.floor(rnd() * cols * 6), had = set.includes(q); set = reach(set, q, cols); ok(set.includes(q) === !had, 'tap ' + k); }
  const loops = shapeOf(set, cols, pegs, { style: 'solid' }).map((c) => pts(outline(c.nodes, true, pegs)));
  ok(pegs.every((g, i) => (loops.reduce((n, l) => n + wind(l, g.x, g.y), 0) !== 0) === set.includes(i)), 'taps hold other pegs ' + k);
}
// the simple mode: dots to a drawing and back, with any sizes, mirrored or not
for (let k = 0; k < 200; k++) {
  const n = 3 + Math.floor(rnd() * 5), mirror = k % 3 === 0; let d = blank({ cols: n, rows: n, soft: k % 2 === 0 }), last = null, set = [];
  for (let i = 0; i < 3 + k % 14; i++) { const q = Math.floor(rnd() * n * n); if (rnd() < 0.6) set = toggle(set, q, n, mirror); else set = join(set, last, q, n, mirror); last = q; }
  if (mirror) ok(set.every((p) => set.includes(twin(p, n))), 'mirror ' + k); if (!set.length) continue;
  d.shapes[0].set = set; for (let i = 0; i < k % 4; i++) d.own[Math.floor(rnd() * n * n)] = 14 + rnd() * 64;
  const doc = build(d), P = doc.boards[0].pegs; ok(P.every((a, i) => P.every((b, j) => i === j || Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r)), 'dots touch ' + k);
  for (const c of doc.boards[0].cords) check(c.nodes, P, 'dots ' + k);
  const back = read(decode(encode(doc))); ok(back && back.shapes[0].set.length <= set.length, 'read back ' + k); if (back) ok([...back.shapes.flatMap((s) => s.set)].sort().join() === [...set].sort().join(), 'the same dots ' + k);
  const g = regrid(d, n + 2, n + 2); ok(g.shapes[0].set.length === set.length, 'more dots ' + k);
}
ok(ORDER.filter((n) => read(numbered(n))).length > 30, 'posters open as dots');
console.log(fails ? `${fails} FAILED of ${n}` : `all ${n} passed`); process.exit(fails ? 1 : 0);
