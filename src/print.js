/* Print: flat ink on paper, drawn with exact arcs. */
import { outline, radii, TAU } from './band.js';
import { SHEETS } from './compose.js';

export const inkOf = (c, sheet) => (typeof c.ink === 'string' ? c.ink : SHEETS[sheet].inks[c.ink % 7]);

/* A span's sideways swing at fraction t of its length. */
export const swing = (v, t) => (v ? v.x * Math.sin(Math.PI * t) + v.y * Math.sin(TAU * t) : 0);
const live = (v) => v && Math.abs(v.x) + Math.abs(v.y) > 0.06;

/* Adds a band to a path, `off` units to the side of its centreline. */
export function tracePath(ctx, segs, closed, off = 0) {
  let first = true;
  const to = (x, y) => { if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y); };
  for (const s of segs) {
    if (s.t === 'A') {
      const r = Math.max(0, s.r - Math.sign(s.da) * off);
      if (first) { ctx.moveTo(s.x + r * Math.cos(s.a0), s.y + r * Math.sin(s.a0)); first = false; }
      ctx.arc(s.x, s.y, r, s.a0, s.a0 + s.da, s.da < 0);
    } else if (s.t === 'P') {
      const P = s.pts, m = P.length;
      for (let i = 0; i < m; i++) {
        if (!off) { to(P[i][0], P[i][1]); continue; }
        const a = P[(i - 1 + m) % m], b = P[(i + 1) % m];
        const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
        to(P[i][0] - (dy / L) * off, P[i][1] + (dx / L) * off);
      }
    } else {
      const nx = -Math.sin(s.th), ny = Math.cos(s.th);
      to(s.x0 + nx * off, s.y0 + ny * off);
      if (live(s.n.v)) {
        for (let i = 1; i < 20; i++) {
          const t = i / 20, h = off + swing(s.n.v, t);
          to(s.x0 + (s.x1 - s.x0) * t + nx * h, s.y0 + (s.y1 - s.y0) * t + ny * h);
        }
      }
      to(s.x1 + nx * off, s.y1 + ny * off);
    }
  }
  if (closed) ctx.closePath();
}

export function rails(w) {
  // an inline cord is three rails and two gaps, whatever its width
  const k = w / 5;
  return { w: k * 1.12, off: [-2 * k, 0, 2 * k] };
}

/* segs may come from a band or from a morph; both are lists of arcs and lines */
export function paintCord(ctx, c, segs, color, closed = true, part = 1) {
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  if (c.style === 'solid' && closed) {
    ctx.beginPath(); tracePath(ctx, segs, true); ctx.fillStyle = color;
    const a = ctx.globalAlpha; if (part < 1) ctx.globalAlpha = a * part; ctx.fill(); ctx.globalAlpha = a;
    return;
  }
  ctx.strokeStyle = color;
  if (part < 1) {
    let L = 0; for (const s of segs) L += s.t === 'A' ? Math.abs(s.da) * s.r : s.L;
    ctx.setLineDash([L * part, L * 2]);
  }
  ctx.beginPath();
  if (c.style === 'inline') {
    const k = rails(c.w);
    ctx.lineWidth = k.w;
    for (const o of k.off) tracePath(ctx, segs, closed && part >= 1, o);
  } else {
    ctx.lineWidth = c.style === 'solid' ? 3 : c.w;
    tracePath(ctx, segs, closed && part >= 1);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

const ECHO = { x: -11, y: 13, fade: 0.52 };

/* Pale ink has to cover, or it would vanish into the paper. */
export const blendOf = (color, S) => (S.blend === 'multiply' && [1, 3, 5].every((i) => parseInt(color.slice(i, i + 2), 16) > 215) ? 'source-over' : S.blend);

/* The art. A cut opens onto the paper and the pegs under it, not through them. */
export function paintArt(ctx, items, sheet, opt = {}) {
  const S = SHEETS[sheet];
  for (const it of items) {
    const { c, segs } = it;
    if (c.hide || !segs.length) continue;
    const color = it.color || inkOf(c, sheet);
    if (c.neg) {
      if (it.closed === false) continue;
      ctx.save(); ctx.globalCompositeOperation = 'source-over';
      ctx.beginPath(); tracePath(ctx, segs, true); ctx.fillStyle = S.paper; ctx.globalAlpha = it.part ?? 1; ctx.fill();
      if (opt.pegs && (it.part ?? 1) > 0.5) { ctx.clip(); opt.pegs(); }
      ctx.restore(); continue;
    }
    ctx.globalCompositeOperation = blendOf(color, S);
    if (!opt.noEcho) for (let k = c.echo; k > 0; k--) {
      ctx.save();
      ctx.translate(ECHO.x * k, ECHO.y * k);
      ctx.globalAlpha = ECHO.fade ** k;
      paintCord(ctx, c, segs, color, it.closed !== false, it.part);
      ctx.restore();
    }
    ctx.globalAlpha = S.blend === 'source-over' ? 0.94 : 1;
    paintCord(ctx, c, segs, color, it.closed !== false, it.part);
    ctx.globalAlpha = 1;
  }
  ctx.globalCompositeOperation = 'source-over';
}

export function paintPegs(ctx, pegs, color, alpha, hot, px = 1, ring = 1) {
  if (alpha <= 0) return;
  ctx.strokeStyle = ctx.fillStyle = color;
  for (let i = 0; i < pegs.length; i++) {
    const g = pegs[i];
    if (g.off) continue;
    const h = hot && hot.has(i);
    ctx.globalAlpha = alpha * (h ? 1 : 0.42 * ring);
    ctx.lineWidth = (h ? 2 : 1) * px;
    ctx.beginPath(); ctx.arc(g.x, g.y, Math.max(0, g.r), 0, TAU); ctx.stroke();
    ctx.globalAlpha = alpha * (h ? 1 : 0.45 + 0.55 * ring);
    ctx.beginPath(); ctx.arc(g.x, g.y, (h ? 3.4 : 1.8) * px, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

export const itemsOf = (b) => b.cords.map((c) => ({ c, segs: outline(c.nodes, c.closed !== false, b.pegs, radii(b.pegs, c.nodes)), closed: c.closed !== false }));
