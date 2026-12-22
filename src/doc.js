/* The document: saving, links, old project files, morphs and SVG. */
import { pack, unpack, trace, outline, radii, solve, loosen, release } from './band.js';
import { makePegs, cord, SHEETS, PITCH } from './compose.js';
import { inkOf, rails, itemsOf } from './print.js';

const STYLES = ['line', 'inline', 'solid'];
const r1 = (v) => Math.round(v * 10) / 10;

/* Pegs are only written down when they differ from the plain grid. */
export function encode(doc) {
  const { cols, rows } = doc;
  const b = doc.boards.map((q) => {
    const grid = makePegs(cols, rows, q.r), diff = [];
    q.pegs.forEach((g, i) => {
      const e = grid[i];
      if (!e || e.x !== g.x || e.y !== g.y || g.off || Math.abs(g.r - q.r) > 0.05) diff.push([i, r1(g.x), r1(g.y), r1(g.r), g.off ? 1 : 0]);
    });
    return [r1(q.r), diff, q.cords.filter((c) => c.nodes.length && c.closed !== false).map((c) => [c.ink, r1(c.w), STYLES.indexOf(c.style), c.neg ? 1 : 0, c.echo, pack(c.nodes).flat()])];
  });
  return JSON.stringify([1, cols, rows, doc.sheet, b]);
}

export function decode(text) {
  const [v, cols, rows, sheet, bs] = JSON.parse(text);
  if (v !== 1 || !SHEETS[sheet] || !Array.isArray(bs) || !bs.length || cols * rows > 900) throw new Error('not an a.hof drawing');
  const boards = bs.map(([r, diff, cs]) => {
    const pegs = makePegs(cols, rows, r);
    for (const [i, x, y, pr, off] of diff) pegs[i] = { x, y, r: pr, ...(off ? { off: true } : {}) };
    const cords = cs.map(([ink, w, st, neg, echo, flat]) => {
      const list = []; for (let i = 0; i < flat.length; i += 3) list.push(flat.slice(i, i + 3));
      if (list.some(([p]) => !pegs[p])) throw new Error('not an a.hof drawing');
      return cord(unpack(list, pegs), { ink: typeof ink === 'string' ? (/^#[0-9a-f]{6}$/i.test(ink) ? ink : 0) : ink | 0, w: +w, style: STYLES[st] || 'line', neg: !!neg, echo: Math.min(4, echo | 0) });
    });
    return { r, pegs, cords };
  });
  return { cols, rows, sheet, boards };
}

export const toHash = (doc, mat) => mat[0] + btoa(encode(doc)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function fromHash(h) {
  const mat = { p: 'print', c: 'cord', l: 'light' }[h[0]];
  if (!mat) throw new Error('not an a.hof link');
  return { doc: decode(atob(h.slice(1).replace(/-/g, '+').replace(/_/g, '/'))), mat };
}

/* Files saved by the first a.hof: loose outlines around loose pegs. */
export function importClassic(o) {
  const hex = ([h, s, b]) => { s /= 100; b /= 100; const f = (n) => { const k = (n + h / 60) % 6; return Math.round((b - b * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0'); }; return '#' + f(5) + f(3) + f(1); };
  const all = o.frames.flatMap((f) => f.poles);
  let near = 1e9; const p0 = o.frames[0].poles;
  for (let i = 0; i < p0.length; i++) for (let j = i + 1; j < p0.length; j++) near = Math.min(near, Math.hypot(p0[i].x - p0[j].x, p0[i].y - p0[j].y));
  const k = PITCH / (near < 1e9 ? near : 160), ox = Math.min(...all.map((p) => p.x)), oy = Math.min(...all.map((p) => p.y));
  const layer = new Map((o.layers || []).map((l) => [l.id, l]));
  const bg = o.settings?.bgColor, dark = bg && bg[2] < 35;
  return {
    cols: 0, rows: 0, sheet: dark ? 'black' : 'white',
    boards: o.frames.map((f) => {
      const pegs = f.poles.map((p) => ({ x: r1((p.x - ox) * k), y: r1((p.y - oy) * k), r: r1(Math.min(46, p.radius * k)), ...(p.isEnabled === false ? { off: true } : {}) }));
      const solid = o.settings?.renderMode === 'fill';
      return {
        r: pegs[0]?.r || 37, pegs,
        cords: f.ropes.filter((q) => q.points?.length > 2 && !q.frozen).map((q) => cord(trace(q.points.map((p) => ({ x: (p.x - ox) * k, y: (p.y - oy) * k })), pegs), {
          ink: q.color ? hex(q.color) : layer.get(q.layerId)?.color ? hex(layer.get(q.layerId).color) : 0, w: Math.max(3, Math.min(70, (layer.get(q.layerId)?.lineWidth ?? q.strokeW ?? 24) * k)), style: solid || q.inverted ? 'solid' : 'line', neg: !!q.inverted,
        })).filter((c) => c.nodes.length),
      };
    }),
  };
}

/* Changing the board keeps every cord that still has pegs to hold on to. */
export function regrid(doc, cols, rows) {
  for (const b of doc.boards) {
    let extra = cols * rows; const old = b.pegs, map = old.map((_, i) => { if (!doc.cols) return -1; if (i >= doc.cols * doc.rows) return extra++; const x = i % doc.cols, y = Math.floor(i / doc.cols); return y < doc.rows && x < cols && y < rows ? y * cols + x : -1; });
    for (let i = 0; i < old.length; i++) if (map[i] < 0) {
      const hit = b.cords.filter((c) => c.nodes.some((n) => n.p === i));
      for (const c of hit) loosen(c.nodes, i, old);
      old[i].off = true;
      for (const c of hit) release(c.nodes, old);
    }
    const next = makePegs(cols, rows, b.r);
    old.forEach((g, i) => { if (map[i] >= 0) next[map[i]] = g; });
    b.pegs = next;
    b.cords = b.cords.filter((c) => c.nodes.length);
    for (const c of b.cords) { for (const n of c.nodes) n.p = map[n.p]; }
    for (const c of b.cords) solve(c.nodes, true, next); // new pegs may stand in the way
  }
  doc.cols = cols; doc.rows = rows;
}

/* ---- morphs between boards ---- */
const M = 260;
function sample(segs) {
  const len = segs.map((s) => (s.t === 'A' ? Math.abs(s.da) * s.r : s.L)), T = len.reduce((a, b) => a + b, 0), out = [];
  let i = 0, acc = 0;
  for (let k = 0; k < M; k++) {
    const d = (k / M) * T;
    while (i < segs.length - 1 && acc + len[i] < d) acc += len[i++];
    const s = segs[i], t = len[i] ? (d - acc) / len[i] : 0;
    out.push(s.t === 'A' ? [s.x + s.r * Math.cos(s.a0 + s.da * t), s.y + s.r * Math.sin(s.a0 + s.da * t)] : [s.x0 + (s.x1 - s.x0) * t, s.y0 + (s.y1 - s.y0) * t]);
  }
  let area = 0; out.forEach((p, k) => { const q = out[(k + 1) % M]; area += p[0] * q[1] - q[0] * p[1]; });
  return area < 0 ? out.reverse() : out;
}
const mid = (P) => P.reduce((a, p) => [a[0] + p[0] / M, a[1] + p[1] / M], [0, 0]);

export function morph(A, B, sheet) {
  const a = itemsOf(A).filter((i) => i.segs.length).map((i) => ({ c: i.c, P: sample(i.segs) })), b = itemsOf(B).filter((i) => i.segs.length).map((i) => ({ c: i.c, P: sample(i.segs) }));
  a.forEach((q) => (q.m = mid(q.P))); b.forEach((q) => (q.m = mid(q.P)));
  const pairs = [], left = new Set(b);
  for (const p of a) {
    let best = null, d = 1e9;
    for (const q of left) { if (!!p.c.neg !== !!q.c.neg) continue; const e = Math.hypot(p.m[0] - q.m[0], p.m[1] - q.m[1]) + (inkOf(p.c, sheet) === inkOf(q.c, sheet) ? 0 : 60); if (e < d) { d = e; best = q; } }
    if (best) left.delete(best);
    pairs.push([p, best]);
  }
  for (const q of left) pairs.push([null, q]);
  pairs.sort((x, y) => (x[0] || x[1]).c.neg - (y[0] || y[1]).c.neg);
  const ready = pairs.map(([p, q]) => {
    const P = p ? p.P : q.P.map(() => q.m), Q = q ? q.P : p.P.map(() => p.m);
    let shift = 0, best = 1e18;
    if (p && q) for (let s = 0; s < M; s += 4) { let e = 0; for (let k = 0; k < M; k += 8) { const u = P[k], v = Q[(k + s) % M]; e += (u[0] - p.m[0] - v[0] + q.m[0]) ** 2 + (u[1] - p.m[1] - v[1] + q.m[1]) ** 2; } if (e < best) { best = e; shift = s; } }
    return { p: !!p, q: !!q, P, Q, shift, c0: (p || q).c, c1: (q || p).c, k0: inkOf((p || q).c, sheet), k1: inkOf((q || p).c, sheet), w0: p ? p.c.w : 0.5, w1: q ? q.c.w : 0.5 };
  });
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  // a shape with nowhere to go closes up in the first third; a new one opens in the last
  const pace = (r, t) => (r.w1 === 0.5 && !r.q ? Math.min(1, t * 3) : r.w0 === 0.5 && !r.p ? Math.max(0, t * 3 - 2) : t);
  return (t) => ({
    items: ready.filter((r) => (r.p || pace(r, t) > 0.04) && (r.q || pace(r, t) < 0.96)).map((r) => {
      const w = pace(r, t), pts = r.P.map((p, k) => { const q = r.Q[(k + r.shift) % M]; return [p[0] + (q[0] - p[0]) * w, p[1] + (q[1] - p[1]) * w]; });
      // ink changes hands quickly, halfway, so black never turns to mud on its way to orange
      const u = rgb(r.k0), v = rgb(r.k1), h = Math.max(0, Math.min(1, (t - 0.44) / 0.12)), c = t < 0.5 ? r.c0 : r.c1;
      let L = 0; for (let i = 0; i < M; i++) L += Math.hypot(pts[i][0] - pts[(i + 1) % M][0], pts[i][1] - pts[(i + 1) % M][1]);
      return { c: { ...c, w: r.w0 + (r.w1 - r.w0) * t }, color: '#' + u.map((x, i) => Math.round(x + (v[i] - x) * h).toString(16).padStart(2, '0')).join(''), segs: [{ t: 'P', pts, L }] };
    }),
    pegs: A.pegs.length === B.pegs.length ? A.pegs.map((g, i) => { const h = B.pegs[i]; return { x: g.x + (h.x - g.x) * t, y: g.y + (h.y - g.y) * t, r: g.r + (h.r - g.r) * t, off: t < 0.5 ? g.off : h.off }; }) : t < 0.5 ? A.pegs : B.pegs,
  });
}

/* ---- SVG: true arcs and lines ---- */
const f2 = (v) => +v.toFixed(2);
function dOf(segs, off = 0) {
  let d = '';
  const go = (x, y) => { d += `${d ? 'L' : 'M'}${f2(x)} ${f2(y)}`; };
  for (const s of segs) {
    if (s.t === 'A') {
      const r = Math.max(0, s.r - Math.sign(s.da) * off), at = (a) => [s.x + r * Math.cos(a), s.y + r * Math.sin(a)];
      go(...at(s.a0));
      const parts = Math.ceil(Math.abs(s.da) / 3);
      for (let i = 1; i <= parts; i++) { const [x, y] = at(s.a0 + (s.da * i) / parts); d += `A${f2(r)} ${f2(r)} 0 0 ${s.da > 0 ? 1 : 0} ${f2(x)} ${f2(y)}`; }
    } else { const nx = -Math.sin(s.th) * off, ny = Math.cos(s.th) * off; go(s.x0 + nx, s.y0 + ny); go(s.x1 + nx, s.y1 + ny); }
  }
  return d + 'Z';
}
export function toSVG(b, sheet, box) {
  const S = SHEETS[sheet]; let art = '', masks = '', m = 0;
  for (const { c, segs } of itemsOf(b)) {
    if (!segs.length) continue;
    const col = inkOf(c, sheet), k = rails(c.w);
    const shape = (color) => c.style === 'solid' ? `<path d="${dOf(segs)}" fill="${color}"/>`
      : `<path d="${c.style === 'inline' ? k.off.map((o) => dOf(segs, o)).join('') : dOf(segs)}" fill="none" stroke="${color}" stroke-width="${f2(c.style === 'inline' ? k.w : c.w)}" stroke-linejoin="round"/>`;
    if (c.neg) { masks += `<mask id="m${m}" maskUnits="userSpaceOnUse" x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}"><rect x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}" fill="#fff"/>${shape('#000')}</mask>`; art = `<g mask="url(#m${m++})">${art}</g>`; continue; }
    for (let e = c.echo; e > 0; e--) art += `<g transform="translate(${-11 * e} ${13 * e})" opacity="${f2(0.52 ** e)}" style="mix-blend-mode:${S.blend === 'source-over' ? 'normal' : S.blend}">${shape(col)}</g>`;
    art += `<g style="mix-blend-mode:${S.blend === 'source-over' ? 'normal' : S.blend}">${shape(col)}</g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map(f2).join(' ')}"><defs>${masks}</defs><rect x="${f2(box[0])}" y="${f2(box[1])}" width="${f2(box[2])}" height="${f2(box[3])}" fill="${S.paper}"/><g style="isolation:isolate">${art}</g></svg>`;
}
export { outline, radii };
