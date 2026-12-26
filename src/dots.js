/* Drawing by dots: a drawing kept as the dots each shape holds, instead of as cords.
   The simple mode works on this, and turns it into a normal drawing after every tap. */
import { board, cord, reach, shapeOf, PITCH } from './compose.js';
import { outline, TAU } from './band.js';
import { sizes } from './poster.js';

export const EVEN = 46, MOST = 78, LEAST = 14, GAP = 3;

/* The size of every dot. `own` holds the ones set by hand: they come first, and the dots
   around them make room. */
export function sized(d) {
  const { cols, rows } = d, b = board(cols, rows, EVEN), P = b.pegs, all = d.shapes.find((s) => s.set.length)?.set || []; // the first shape sets the sizes, so it stays as it is when more are added
  if (d.soft && all.length) sizes(all.map((p) => [p % cols, Math.floor(p / cols)]), P, cols, rows);
  const own = Object.entries(d.own || {}).map(([p, r]) => [+p, r]).filter(([p]) => P[p]).sort((a, z) => z[1] - a[1]);
  own.forEach(([p, r]) => { P[p].r = r; });
  const held = new Set(own.map(([p]) => p));
  // two big ones next to each other share the room, and everyone else takes what is left
  for (const [p] of own) for (const [q] of own) if (p !== q) { const D = Math.hypot(P[p].x - P[q].x, P[p].y - P[q].y) - GAP, sum = P[p].r + P[q].r; if (sum > D) { const k = D / sum; P[p].r *= k; P[q].r *= k; } }
  P.forEach((g, i) => { if (!held.has(i)) for (const [p] of own) g.r = Math.min(g.r, Math.hypot(g.x - P[p].x, g.y - P[p].y) - GAP - P[p].r); });
  P.forEach((g) => { g.r = Math.max(8, Math.round(g.r * 10) / 10); });
  return b;
}
export const cordsOf = (d, P) => d.shapes.flatMap((s) => shapeOf(s.set, d.cols, P, s.look));
export function build(d) { const b = sized(d); b.cords = cordsOf(d, b.pegs); return { cols: d.cols, rows: d.rows, sheet: d.sheet, boards: [b] }; }
export const blank = (o = {}) => ({ cols: 5, rows: 5, sheet: 'white', shapes: [{ set: [], look: { style: 'solid', ink: 0, w: 26 } }], at: 0, own: {}, soft: false, ...o });

/* the dots a cord goes round */
function held(nodes, P) {
  const L = outline(nodes, true, P), pts = []; for (const s of L) if (s.t === 'A') { const n = Math.max(2, Math.ceil(Math.abs(s.da) / 0.2)); for (let i = 0; i < n; i++) { const a = s.a0 + (s.da * i) / n; pts.push([s.x + s.r * Math.cos(a), s.y + s.r * Math.sin(a)]); } } else pts.push([s.x0, s.y0]);
  return P.flatMap((g, i) => { let t = 0; pts.forEach((p, k) => { const q = pts[(k + 1) % pts.length]; let a = Math.atan2(q[1] - g.y, q[0] - g.x) - Math.atan2(p[1] - g.y, p[0] - g.x); while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; t += a; }); return Math.abs(t) > 3 ? [i] : []; });
}
const same = (a, b) => { const all = (L) => L.map((c) => (c.neg ? '-' : '+') + c.nodes.map((n) => n.p + ':' + n.d).sort().join()).sort().join(' '); return all(a) === all(b); };
/* Any drawing whose pegs are still in their places can be taken over, if the dots alone give back the same cords. */
export function read(doc) {
  const { cols, rows } = doc, b = doc.boards[0], P = b?.pegs; if (doc.boards.length !== 1 || !cols || cols > 9 || rows > 9 || doc.drawn || P.length !== cols * rows) return null;
  if (P.some((g, i) => g.off || Math.abs(g.x - (i % cols) * PITCH) > 1 || Math.abs(g.y - Math.floor(i / cols) * PITCH) > 1)) return null;
  const shapes = []; for (const c of b.cords) {
    const set = held(c.nodes, P); if (c.closed === false || !set.length) return null;
    if (c.neg) { const s = shapes.findLast((q) => q.look.style === 'solid' && set.every((p) => q.set.includes(p))); if (!s) return null; s.set = s.set.filter((p) => !set.includes(p)); continue; }
    const { style, ink, w, echo, cross, into } = c; shapes.push({ set, look: { style, ink, w, echo, ...(cross == null ? {} : { cross }), ...(into == null ? {} : { into }) } });
  }
  const own = {}; P.forEach((g, i) => { if (Math.abs(g.r - EVEN) > 0.6) own[i] = g.r; });
  const d = { cols, rows, sheet: doc.sheet, shapes: shapes.length ? shapes : blank().shapes, at: Math.max(0, shapes.length - 1), own, soft: false };
  const made = cordsOf(d, P); return same(made, b.cords) ? d : null;
}

/* ---- what a finger does ---- */
export const twin = (p, cols) => Math.floor(p / cols) * cols + cols - 1 - (p % cols);
/* a tap: the dot joins, or is let go */
export function toggle(set, q, cols, mirror) {
  const out = new Set(reach(set, q, cols)), on = out.has(q); if (mirror) { const m = (L) => L.map((p) => twin(p, cols)); if (on) m([...out].filter((p) => !set.includes(p))).forEach((p) => out.add(p)); else out.delete(twin(q, cols)); }
  return [...out];
}
/* a finger going from one dot to the next: only ever adds */
export function join(set, from, q, cols, mirror) { const add = from == null ? [q] : reach([from], q, cols); return [...new Set([...set, ...add, ...(mirror ? add.map((p) => twin(p, cols)) : [])])]; }
/* another number of dots. One more and one less undo each other, and the drawing slides along before anything is cut off */
const span = (d, at) => { const L = d.shapes.flatMap((s) => s.set.map(at)); return L.length ? [Math.min(...L), Math.max(...L)] : [0, 0]; };
const across = (d) => (p) => p % d.cols, down = (d) => (p) => Math.floor(p / d.cols);
export const fits = (d, cols, rows) => [[across(d), cols], [down(d), rows]].every(([at, n]) => { const [a, z] = span(d, at); return z - a < n; });
export function regrid(d, cols, rows) {
  const by = (was, n, at) => { const [a, z] = span(d, at), go = n > was ? (was % 2 ? 0 : 1) : n < was ? (was % 2 ? -1 : 0) : 0; return Math.max(-a, Math.min(n - 1 - z, go)); };
  const dx = by(d.cols, cols, across(d)), dy = by(d.rows, rows, down(d)), to = (p) => { const x = (p % d.cols) + dx, y = Math.floor(p / d.cols) + dy; return x < 0 || y < 0 || x >= cols || y >= rows ? -1 : y * cols + x; };
  return { ...d, cols, rows, shapes: d.shapes.map((s) => ({ ...s, set: s.set.map(to).filter((p) => p >= 0) })), own: Object.fromEntries(Object.entries(d.own).map(([p, r]) => [to(+p), r]).filter(([p]) => p >= 0)) };
}
