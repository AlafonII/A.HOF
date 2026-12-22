/* Pictures, vectors, loops. Everything is drawn again at full size. */
import { SHEETS } from './compose.js';
import { itemsOf } from './print.js';
import { encode, morph, toSVG } from './doc.js';

const down = (blob, ext) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `a.hof-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.${ext}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); };

function box(b) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const g of b.pegs) { x0 = Math.min(x0, g.x); y0 = Math.min(y0, g.y); x1 = Math.max(x1, g.x); y1 = Math.max(y1, g.y); }
  const m = 110; return [x0 - m, y0 - m, x1 - x0 + 2 * m, y1 - y0 + 2 * m];
}
function shaped([x, y, w, h], ratio) {
  if (!ratio) return [x, y, w, h];
  const W = Math.max(w, h * ratio), H = W / ratio; return [x - (W - w) / 2, y - (H - h) / 2, W, H];
}

/* Draws one frame into cv, in whatever material is showing. */
function shot(cv, s, area, o) {
  const { S, look, stage } = o, [x, y, w, h] = area, sheet = S.doc.sheet, c = cv.getContext('2d');
  const v = { k: cv.width / w, cx: x + w / 2, cy: y + h / 2, ox: cv.width / 2, oy: cv.height / 2, w: cv.width, h: cv.height };
  if (S.mat === 'print') {
    c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = SHEETS[sheet].paper; c.fillRect(0, 0, cv.width, cv.height);
    o.paintBoard(c, s, v, 1, sheet, 0);
    return;
  }
  stage.r.setPixelRatio(1); stage.r.setSize(cv.width, cv.height, false);
  Object.assign(stage.view, v, { k: v.k * 0.94 }); stage.tilt = [0.5 + look.lean, 0.2 + look.spin]; stage.rise = 1; stage.lit = S.mat === 'light' ? 1 : 0;
  stage.aim(); stage.set({ items: s.items, pegs: s.pegs, sheet }); stage.render();
  c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(stage.r.domElement, 0, 0);
}
const canvasFor = (area, long) => { const c = document.createElement('canvas'), k = long / Math.max(area[2], area[3]); c.width = 2 * Math.round((area[2] * k) / 2); c.height = 2 * Math.round((area[3] * k) / 2); return c; };

/* the loop: hold, morph, hold, morph */
function loop(S) {
  const n = S.doc.boards.length, still = 0.52, go = 0.78, ms = S.doc.boards.map((b, i) => morph(b, S.doc.boards[(i + 1) % n], S.doc.sheet));
  return { T: n * (still + go), at(t) { const i = Math.floor(t / (still + go)) % n, u = Math.max(0, (t % (still + go)) - still) / go; if (!u) return { items: itemsOf(S.doc.boards[i]), pegs: S.doc.boards[i].pegs }; return ms[i](u < 0.5 ? 16 * u ** 5 : 1 - (-2 * u + 2) ** 5 / 2); } };
}

export async function save(kind, o) {
  const { S, hint } = o;
  if (kind === 'file') return down(new Blob([JSON.stringify({ ahof: JSON.parse(encode(S.doc)), mat: S.mat })], { type: 'application/json' }), 'json');
  const b = S.doc.boards[S.at], area = shaped(box(b), S.shape);
  if (kind === 'svg') return down(new Blob([toSVG(b, S.doc.sheet, area)], { type: 'image/svg+xml' }), 'svg');
  if (S.mat !== 'print') o.stage = await o.need3d();
  if (kind === 'png') {
    const cv = canvasFor(area, S.mat === 'print' ? 4000 : 3000); shot(cv, { items: itemsOf(b), pegs: b.pegs }, area, o);
    return down(await new Promise((ok) => cv.toBlob(ok, 'image/png')), 'png');
  }
  const L = loop(S), breathe = () => new Promise((ok) => setTimeout(ok));
  if (kind === 'gif') {
    const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
    const cv = canvasFor(area, 720), g = GIFEncoder(), fps = 25, n = Math.round(L.T * fps), c = cv.getContext('2d', { willReadFrequently: true });
    let pal = null;
    for (let i = 0; i < n; i++) {
      shot(cv, L.at(i / fps), area, o); const d = c.getImageData(0, 0, cv.width, cv.height).data;
      if (!pal || i % 8 === 0) pal = quantize(d, 256);
      g.writeFrame(applyPalette(d, pal), cv.width, cv.height, { palette: pal, delay: 1000 / fps });
      hint(`${Math.round((i / n) * 100)}%`); await breathe();
    }
    g.finish(); hint(''); return down(new Blob([g.bytes()], { type: 'image/gif' }), 'gif');
  }
  const cv = canvasFor(area, 1080), type = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  shot(cv, L.at(0), area, o);
  const rec = new MediaRecorder(cv.captureStream(60), { mimeType: type, videoBitsPerSecond: 12e6 }), bits = []; rec.ondataavailable = (e) => bits.push(e.data);
  const end = new Promise((ok) => (rec.onstop = ok)); rec.start();
  const t0 = performance.now(), T = L.T * 2;
  await new Promise((ok) => { const f = () => { const t = (performance.now() - t0) / 1000; if (t >= T) return ok(); shot(cv, L.at(t % L.T), area, o); hint(`${Math.round((t / T) * 100)}%`); requestAnimationFrame(f); }; f(); });
  rec.stop(); await end; hint('');
  down(new Blob(bits, { type }), type.includes('mp4') ? 'mp4' : 'webm');
}
