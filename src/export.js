/* Pictures, vectors, loops. Everything is drawn again at full size. */
import { SHEETS } from './compose.js';
import { itemsOf, standing, boxOf } from './print.js';
import { encode, morph, toSVG, toPDF } from './doc.js';

/* on a phone the picture goes to the share sheet, where it can reach photos or a friend */
export async function give(blob, ext, name = 'a.hof') {
  const f = new File([blob], name + '.' + ext, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return ''; } catch (e) { if (e.name === 'AbortError') return ''; if (e.name === 'NotAllowedError' && !navigator.userActivation?.isActive) return 'again'; } } // too long since the tap
  down(blob, ext, name); return 'saved';
}
const down = (blob, ext, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${name}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.${ext}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); };

function box(e, m = 48) { const [x0, y0, x1, y1] = e; return [x0 - m, y0 - m, x1 - x0 + 2 * m, y1 - y0 + 2 * m]; }
function shaped([x, y, w, h], ratio) {
  if (!ratio) return [x, y, w, h];
  const W = Math.max(w, h * ratio), H = W / ratio; return [x - (W - w) / 2, y - (H - h) / 2, W, H];
}

/* Draws one frame into cv, in whatever material is showing. */
function shot(cv, s, area, o) {
  const { S, look, stage } = o, [x, y, w, h] = area, sheet = S.doc.sheet, c = cv.getContext('2d');
  const v = { k: cv.width / w, cx: x + w / 2, cy: y + h / 2, ox: cv.width / 2, oy: cv.height / 2, w: cv.width, h: cv.height };
  if (S.mat === 'print') {
    // the sheet itself; in another shape, the sheet lying on the table
    const L = o.leaf, k = v.k, X = (L[0] - x) * k, Y = (L[1] - y) * k, W = L[2] * k, H = L[3] * k;
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#E3E6E8'; c.fillRect(0, 0, cv.width, cv.height); c.fillStyle = SHEETS[sheet].paper;
    if (S.shape) { c.shadowColor = 'rgb(20 24 28 / .3)'; c.shadowBlur = cv.width * 0.03; c.shadowOffsetY = cv.width * 0.012; } c.fillRect(X, Y, W, H); c.shadowColor = 'transparent';
    c.beginPath(); c.rect(X, Y, W, H); c.clip(); o.paintBoard(c, s, v, 1, sheet, { drawn: S.doc.drawn && S.doc.boards[S.at], make: s.make }); c.restore();
    return;
  }
  stage.resize(cv.width, cv.height, 1);
  stage.tilt = o.tilt || [0.5 + look.lean, 0.2 + look.spin]; stage.rise = 1;
  // one camera for the whole loop, wide enough for every board in it
  if (!o.cam || o.cam.w !== cv.width) { Object.assign(stage.view, v); stage.stack(standing(s.items), s.pegs); const p = cv.width * 0.05, q = cv.height * 0.05; o.cam = { ...v, ...stage.fit(stage.tilt, v, [p, q, cv.width - 2 * p, cv.height - 2 * q], o.outer, 99) }; }
  Object.assign(stage.view, o.cam); stage.lit = S.mat === 'light' ? 1 : 0;
  stage.aim(); stage.set({ items: standing(s.items), pegs: s.pegs, sheet }); stage.render();
  c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(stage.r.domElement, 0, 0);
}
/* one flat picture: on its paper, or `bare`, the shapes alone with nothing behind them */
export async function picture(doc, paintBoard, bare) {
  const b = doc.boards[0], items = itemsOf(b); let [x0, y0, x1, y1] = [1e9, 1e9, -1e9, -1e9];
  for (const { c, segs } of items) { if (!segs.length) continue; const [x, y, w, h] = boxOf(segs), m = (c.style === 'solid' ? 0 : c.w / 2) + 2, e = c.echo || 0; x0 = Math.min(x0, x - m - e * 15); y0 = Math.min(y0, y - m); x1 = Math.max(x1, x + w + m); y1 = Math.max(y1, y + h + m + e * 17); }
  const side = Math.max(x1 - x0, y1 - y0) * (bare ? 1.04 : 1.5), area = [(x0 + x1 - side) / 2, (y0 + y1 - side) / 2, side, side]; // always square, always in the middle
  const cv = canvasFor(area, 2000), c = cv.getContext('2d'), v = { k: cv.width / area[2], cx: area[0] + area[2] / 2, cy: area[1] + area[3] / 2, ox: cv.width / 2, oy: cv.height / 2 };
  if (!bare) { c.fillStyle = SHEETS[doc.sheet].paper; c.fillRect(0, 0, cv.width, cv.height); }
  paintBoard(c, { items, pegs: b.pegs }, v, 1, doc.sheet, { firm: true }); return new Promise((ok) => cv.toBlob(ok, 'image/png'));
}
/* the same frame, exposed again and again until the shadows go soft. Slow phones stop sooner. */
async function expose(cv, o, most = 96) {
  const t0 = performance.now(), breathe = () => new Promise((ok) => setTimeout(ok));
  for (let i = 0; i < most; i++) {
    o.stage.develop(most); const t = performance.now() - t0; if (i > 32 && t > 7000) break;
    if (i % 4 === 3) { o.hint(`${Math.round((i / most) * 100)}%`); o.stage.r.getContext().finish(); await breathe(); if (o.job.stop) return false; }
  }
  o.stage.lens.show(o.stage.lit); cv.getContext('2d').drawImage(o.stage.r.domElement, 0, 0); return true;
}
const canvasFor = (area, long) => { const c = document.createElement('canvas'), k = long / Math.max(area[2], area[3]); c.width = 2 * Math.round((area[2] * k) / 2); c.height = 2 * Math.round((area[3] * k) / 2); return c; };

const cubic = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
/* the loop: boards morph into each other; a single board weaves itself, rests, and unravels */
function loop(S, pace) {
  const L = S.doc.boards, n = L.length;
  if (n < 2 && S.mat === 'print') { // pegs, cord, ink: the way it was made
    const { each, gap } = pace(L[0].cords.length), into = 0.4 + (each + gap * (L[0].cords.length - 1)) / 1000, T = into + 2.2;
    return { T, at(s) { const items = itemsOf(L[0]); items.forEach((it, i) => { const u = Math.max(0, Math.min(1, (s * 1000 - 300 - i * gap) / each)); if (u < 1) it.part = Math.max(0.0001, u); }); const done = (300 + (items.length - 1) * gap + each) / 1000; return { items, pegs: L[0].pegs, make: Math.max(0, Math.min(1, 1 - (s - done) / 0.6)) }; } };
  }
  if (n < 2) {
    const c = L[0].cords.length, into = 1 + c * 0.2, rest = 1.6, T = into + rest + 0.8;
    return { T, at(s) { const t = (s + into) % T, items = itemsOf(L[0]); items.forEach((it, i) => { const a = Math.max(0, Math.min(1, (t - i * 0.2) / 1)), b = Math.max(0, Math.min(1, (t - into - rest) / 0.7)); const p = cubic(a) * (1 - cubic(b)); if (p < 1) it.part = Math.max(0.001, p); }); return { items: items.filter((i) => i.part === undefined || i.part > 0.004), pegs: L[0].pegs }; } };
  }
  const still = 0.52, go = 0.78, ms = L.map((b, i) => morph(b, L[(i + 1) % n], S.doc.sheet));
  return { T: n * (still + go), at(t) { const i = Math.floor(t / (still + go)) % n, u = Math.max(0, (t % (still + go)) - still) / go; if (!u) return { items: itemsOf(L[i]), pegs: L[i].pegs }; return ms[i](u < 0.5 ? 16 * u ** 5 : 1 - (-2 * u + 2) ** 5 / 2); } };
}

/* a film takes longer to make than a phone remembers the tap, so it may ask for a second one */
export async function save(kind, o) {
  let last; o.give = async (blob, ext) => { last = [blob, ext]; return give(blob, ext); };
  const said = await make(kind, o); return said === 'again' ? { again: () => give(...last) } : said;
}
async function make(kind, o) {
  const { give } = o;
  const { S, hint } = o;
  if (kind === 'file') return give(new Blob([JSON.stringify({ ahof: JSON.parse(encode(S.doc)), mat: S.mat })], { type: 'application/json' }), 'json');
  const b = S.doc.boards[S.at], all = kind === 'gif' || kind === 'video' ? S.doc.boards : [b], E = all.map((q) => o.extent(q));
  o.outer = [0, 1, 2, 3].map((i) => Math[i < 2 ? 'min' : 'max'](...E.map((e) => e[i]))); const [lx, ly, lw, lh] = o.leaf, area = S.mat === 'print' ? shaped(S.shape ? [lx - lw * 0.09, ly - lh * 0.09, lw * 1.18, lh * 1.18] : o.leaf, S.shape) : shaped(box(o.outer), S.shape);
  if (kind === 'svg') { const said = await give(new Blob([toSVG(b, S.doc.sheet, o.leaf, S.doc.drawn)], { type: 'image/svg+xml' }), 'svg'); return said && S.mat !== 'print' ? 'saved, as flat print' : said; }
  if (kind === 'pdf') { const t = toPDF(b, S.doc.sheet, o.leaf, S.doc.drawn, Math.abs(lw - lh) < 1 ? 500 : 700), said = await give(new Blob([t], { type: 'application/pdf' }), 'pdf'); [a, z] = [lw, lh].map((v) => Math.round((v / Math.max(lw, lh)) * (Math.abs(lw - lh) < 1 ? 50 : 70)));
    return said === 'saved' ? `saved, ${a} \u00d7 ${z} cm` : said; }
  // a stage of its own, so the one on screen is left alone
  if (S.mat !== 'print') { await o.need3d(); o.stage = new window.AhofStage(document.createElement('canvas')); }
  try { return await render(kind, o, b, area); } finally { if (o.stage) o.stage.dispose(); }
}

async function render(kind, o, b, area) {
  const { S, hint, give } = o;
  if (kind === 'png') {
    const cv = canvasFor(area, S.mat === 'print' ? 4000 : o.small ? 2000 : 3000); shot(cv, { items: itemsOf(b), pegs: b.pegs }, area, o);
    if (o.stage && !(await expose(cv, o))) return 'stopped';
    return give(await new Promise((ok) => cv.toBlob(ok, 'image/png')), 'png');
  }
  const L = loop(S, o.pace), breathe = () => new Promise((ok) => setTimeout(ok));
  if (kind === 'gif') {
    const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
    const solid = S.mat !== 'print', cv = canvasFor(area, solid ? 600 : 720), g = GIFEncoder(), fps = solid ? 20 : 25, n = Math.round(L.T * fps), c = cv.getContext('2d', { willReadFrequently: true });
    let pal = null;
    for (let i = 0; i < n; i++) {
      shot(cv, L.at(i / fps), area, o); const d = c.getImageData(0, 0, cv.width, cv.height).data;
      if (!pal || i % 8 === 0) pal = quantize(d, 256);
      g.writeFrame(applyPalette(d, pal), cv.width, cv.height, { palette: pal, delay: 1000 / fps });
      hint(`${Math.round((i / n) * 100)}%`); await breathe(); if (o.job.stop) return 'stopped';
    }
    g.finish(); return give(new Blob([g.bytes()], { type: 'image/gif' }), 'gif');
  }
  const cv = canvasFor(area, 1080), type = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  shot(cv, L.at(0), area, o);
  const rec = new MediaRecorder(cv.captureStream(60), { mimeType: type, videoBitsPerSecond: 12e6 }), bits = []; rec.ondataavailable = (e) => bits.push(e.data);
  const end = new Promise((ok) => (rec.onstop = ok)); rec.start();
  const t0 = performance.now(), T = L.T * 2;
  await new Promise((ok) => { const f = () => { const t = (performance.now() - t0) / 1000; if (t >= T || o.job.stop) return ok(); shot(cv, L.at(t % L.T), area, o); hint(`${Math.round((t / T) * 100)}%`); requestAnimationFrame(f); }; f(); });
  rec.stop(); await end; if (o.job.stop) return 'stopped';
  return give(new Blob(bits, { type }), type.includes('mp4') ? 'mp4' : 'webm');
}
