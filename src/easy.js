/* The simple mode: tap dots, a shape grows. Five tools under the thumb, everything else one tap away.
   It keeps its own drawing (dots.js) and hands main.js a normal one after every change. */
import { SHEETS, PITCH } from './compose.js';
import { build, blank, read, toggle, join, regrid, fits, twin, sized, cordsOf, MOST, LEAST } from './dots.js';
import { numbered } from './poster.js';
import { encode } from './doc.js';
import { picture, give } from './export.js';
import * as sound from './sound.js';

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
/* posters that can be taken apart dot by dot */
const IDEAS = [110, 79, 127, 63, 111, 69, 60, 23, 4, 166, 87, 157, 19, 81, 83, 31, 158, 162, 183];
/* what the ghost finger draws while nobody has touched anything */
const SHOWS = [
  { at: [21, 6, 8, 23, 17], ink: 0 }, { at: [1, 3, 13, 22, 11], ink: 2 }, { at: [3, 1, 11, 13, 23, 21], ink: 1 },
];
const INAPP = /Instagram|FBAN|FBAV|FB_IAB|Threads|Barcelona|musical_ly|Bytedance|TikTok|Snapchat|Pinterest|LinkedInApp/i.test(navigator.userAgent), FRAMED = self !== top;
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* private window */ } return null; };

export function simple(m) {
  const { S, app, view } = m, box = $('#ez');
  let d = blank(), tab = 'draw', hold = null, shown = null, speed = null, run = 0, demo = null, woke = 0, dealt = -1, mirror = false;
  const memo = new Map(), shape = () => d.shapes[d.at], going = () => box.classList.contains('going'), art = () => d.shapes.some((s) => s.set.length);
  const copy = (o) => JSON.parse(JSON.stringify(o));

  /* ---- from dots to a drawing ---- */
  /* `fresh` dots blow up from nothing, all the others move to their new size */
  function show(fresh = []) {
    const doc = build(d), b = doc.boards[0], goal = b.pegs.map((g) => g.r), old = shown && shown.length === goal.length ? shown : goal.slice();
    S.doc = doc; S.at = 0; S.sel = null; shown = old; speed = speed && speed.length === goal.length ? speed : goal.map(() => 0); for (const p of fresh) { shown[p] = 10; speed[p] = 0; }
    const id = ++run; m.touch(); if (m.calm.matches) { shown = goal; return; }
    const put = () => { b.pegs.forEach((g, i) => { g.r = shown[i]; }); b.cords = cordsOf(d, b.pegs); m.touch(); };
    S.tasks.push((dt = 0.016) => {
      if (id !== run || !shown) return false; let still = true;
      for (let k = 0; k < 4 && !S.rush; k++) goal.forEach((g, i) => { const h = dt / 4; speed[i] += ((g - shown[i]) * 420 - speed[i] * 25) * h; shown[i] += speed[i] * h; });
      goal.forEach((g, i) => { if (Math.abs(g - shown[i]) > 0.25 || Math.abs(speed[i]) > 4) still = false; });
      if (still || S.rush) { shown = goal.slice(); speed = null; put(); return false; }
      // nobody grows into a neighbour, however hard it bounces
      const s = shown.slice(); goal.forEach((_, i) => { const x = i % d.cols; for (const j of [x + 1 < d.cols ? i + 1 : -1, i + d.cols]) if (j >= 0 && j < s.length) { const over = s[i] + s[j] - (PITCH - 2); if (over > 0) { s[i] -= over / 2; s[j] -= over / 2; } } });
      const real = shown; shown = s.map((v) => Math.max(4, v)); put(); shown = real; return true;
    });
    put();
  }
  function done() { const final = build(d); const now = S.doc; S.doc = final; m.commit(); S.doc = now; memo.set(encode(final), copy(d)); note(encode(final)); woke = performance.now(); ui(); }
  const note = (t) => store('ahof-easy', JSON.stringify([t, d]));
  function set(next, fresh, quiet) { d = next; show(fresh); if (!quiet) done(); else ui(); }
  const withSet = (s) => ({ ...d, shapes: d.shapes.map((q, i) => (i === d.at ? { ...q, set: s } : q)) });
  const withLook = (o) => ({ ...d, shapes: d.shapes.map((q, i) => (i === d.at ? { ...q, look: { ...q.look, ...o } } : q)) });

  /* ---- fingers ---- */
  const near = (p, reach = 72) => { const x = Math.round(p.x / PITCH), y = Math.round(p.y / PITCH); return x < 0 || y < 0 || x >= d.cols || y >= d.rows || Math.hypot(p.x - x * PITCH, p.y - y * PITCH) > reach ? -1 : y * d.cols + x; };
  const tick = (q) => { navigator.vibrate?.(8); sound.pluck(70 + (q % d.cols) * 22 + Math.floor(q / d.cols) * 34, 0.35, 0, 'print'); S.rings.push({ g: S.doc.boards[0].pegs[q], t: performance.now() }); };
  const top = (q) => { for (let i = d.shapes.length - 1; i >= 0; i--) if (d.shapes[i].set.includes(q)) return i; return -1; };
  function wake() { if (demo) { demo = null; d = blank(); show(); } if (!going()) { box.classList.add('going'); S.touched = true; ui(); } woke = performance.now(); m.hint(''); }
  let heard = 0; // when a finger was last seen
  function click(e) { if (performance.now() - heard < 900) return; const q = { pointerId: -1, clientX: e.clientX, clientY: e.clientY, type: 'pointerup' }; down(q); up(q); }
  function down(e) {
    m.shut(); heard = performance.now();
    if (hold) { if (hold.was) { d = hold.was; show(); ui(); } hold = null; return; } // a second finger: never mind
    wake(); const p = m.at(e), q = near(p); if (q < 0) return; hold = { id: e.pointerId, q, last: q, was: copy(d), p, x: e.clientX, y: e.clientY };
    if (tab === 'size') { hold.r = S.doc.boards[0].pegs[q].r; hold.kind = 'size'; S.rings.push({ g: S.doc.boards[0].pegs[q], t: performance.now() }); return; }
    if (tab !== 'draw') { const i = top(q); hold = null; if (i >= 0) { pick(i); tick(q); ui(); } return; }
    hold.kind = 'draw'; hold.had = shape().set.includes(q); if (!hold.had) { const now = toggle(shape().set, q, d.cols, mirror); set(withSet(now), now.filter((k) => !shape().set.includes(k) || k === q), true); tick(q); }
  }
  function move(e) {
    if (!hold || e.pointerId !== hold.id) return; const list = e.getCoalescedEvents?.() || []; for (const c of list.length ? list : [e]) {
      const p = m.at(c);
      if (hold.kind === 'size') {
        if (!hold.far && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) < 9) continue;
        const g = S.doc.boards[0].pegs[hold.q], far = Math.hypot(p.x - g.x, p.y - g.y); hold.from ??= far; hold.far = true; const r = Math.round(Math.max(LEAST, Math.min(MOST, far))); resize(hold.q, r); show(); continue;
      }
      const q = near(p, 44); if (q < 0 || q === hold.last) continue; const was = shape().set, now = join(was, hold.last, q, d.cols, mirror), fresh = now.filter((k) => !was.includes(k)); hold.last = q; hold.far = true; if (fresh.length) { set(withSet(now), fresh, true); } tick(q);
    }
  }
  function resize(q, r) { const own = { ...d.own }; for (const k of mirror ? [q, twin(q, d.cols)] : [q]) if (r == null) delete own[k]; else own[k] = r; d = { ...d, own }; }
  function up(e) {
    if (!hold || e.pointerId !== hold.id) return; const h = hold; hold = null; heard = performance.now(); // a tap that the phone takes away half way still counts
    if (h.kind === 'size') { if (!h.far) { const r = d.own[h.q], base = sized({ ...d, own: {} }).pegs[h.q].r; resize(h.q, r == null ? (base > 55 ? 24 : 70) : r > 50 ? 24 : null); navigator.vibrate?.(8); } show(); done(); return; }
    if (!h.far && h.had) { set(withSet(toggle(shape().set, h.q, d.cols, mirror)), [], true); tick(h.q); }
    done();
  }

  /* ---- the dots, drawn on the sheet ---- */
  const light = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return (r * 299 + g * 587 + b * 114) / 1000; };
  function paint(ctx, now) {
    const Z = SHEETS[d.sheet], P = S.doc.boards[0].pegs, dark = light(Z.paper) < 110, idle = art() && !demo && !hold && going() ? Math.min(1, Math.max(0, (now - woke - 4500) / 900)) : 0, a = 1 - 0.45 * idle, in_ = new Map();
    d.shapes.forEach((s) => s.set.forEach((p) => in_.set(p, s))); ctx.save();
    P.forEach((g, i) => {
      const s = in_.get(i), ink = s && s.look.style === 'solid' ? (light(Z.inks[s.look.ink % 7]) > 150 ? '#15181B' : '#FFFFFF') : Z.ink;
      if (!s) { ctx.globalAlpha = (dark ? 0.16 : 0.075) * a; ctx.fillStyle = Z.ink; ctx.beginPath(); ctx.arc(g.x, g.y, Math.max(12, g.r - 5), 0, 7); ctx.fill(); }
      if (tab === 'size' && !demo) { ctx.globalAlpha = (s ? 0.75 : 0.32) * a; ctx.strokeStyle = ink; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(g.x, g.y, Math.max(4, g.r - 5), 0, 7); ctx.stroke(); }
      ctx.globalAlpha = (s ? 0.55 : 0.5) * a; ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(g.x, g.y, 5.5, 0, 7); ctx.fill();
    });
    ctx.restore(); return art() && !hold && !demo && idle < 1;
  }
  /* the ghost finger */
  function over(ox, now) {
    if (!demo) return false; const [x, y] = m.toScreen(demo.x, demo.y), k = demo.press; ox.globalAlpha = demo.a; ox.fillStyle = 'rgb(21 24 27 / .16)'; ox.strokeStyle = '#15181B'; ox.lineWidth = 2; ox.beginPath(); ox.arc(x, y, 23 - 6 * k, 0, 7); ox.fill(); ox.stroke(); ox.globalAlpha = 1; return true;
  }
  const smooth = (u) => u * u * (3 - 2 * u);
  function play() {
    if (m.calm.matches || demo || going()) return; let n = 0, i = 0, t0 = performance.now() + 500, from = null; demo = { x: 200, y: 520, a: 0, press: 0 };
    const mine = demo, HOP = 620, start = () => { const s = SHOWS[n % SHOWS.length]; d = blank({ soft: true, shapes: [{ set: [], look: { style: 'solid', ink: s.ink, w: 26 } }] }); show(); i = 0; from = [demo.x, demo.y]; }; start();
    S.tasks.push(() => {
      if (demo !== mine || S.rush) return demo === mine; const now = performance.now(), L = SHOWS[n % SHOWS.length].at, t = now - t0; m.touch(); if (t < 0) return true;
      if (i < L.length) {
        const [x, y] = [(L[i] % d.cols) * PITCH, Math.floor(L[i] / d.cols) * PITCH], u = Math.min(1, t / (HOP - 170)); demo.x = from[0] + (x - from[0]) * smooth(u); demo.y = from[1] + (y - from[1]) * smooth(u); demo.a = Math.min(1, demo.a + 0.08);
        demo.press = u < 1 ? Math.max(0, demo.press - 0.12) : 1; if (u === 1 && !demo.did) { demo.did = true; const was = shape().set, set_ = toggle(was, L[i], d.cols); d = withSet(set_); show(set_.filter((q) => !was.includes(q))); S.rings.push({ g: S.doc.boards[0].pegs[L[i]], t: now }); }
        if (t > HOP) { demo.did = false; i++; from = [x, y]; t0 = now; }
      } else { demo.press = Math.max(0, demo.press - 0.12); demo.a = Math.max(0, demo.a - 0.05); if (t > 1900) { n++; t0 = now; start(); } }
      return true;
    });
  }

  /* ---- the buttons ---- */
  function ui() {
    if (!S.easy) return; const Z = SHEETS[d.sheet], look = shape().look; box.dataset.tab = tab;
    $$('#ez [data-tab]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === tab)); $$('#ez .tray').forEach((t) => { t.hidden = t.dataset.for !== tab; });
    $$('#ezinks button').forEach((b, i) => { b.firstChild.style.setProperty('--c', Z.inks[i]); b.setAttribute('aria-label', Z.names[i]); b.setAttribute('aria-pressed', look.ink === i); });
    $$('#ezpapers button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.sheet === d.sheet));
    const st = look.style === 'solid' && look.echo ? 'fade' : look.style === 'five' ? 'inline' : look.style; $$('#ezstyles button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.style === st));
    $$('#ezsoft button').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.soft ? !!d.soft : !d.soft && !Object.keys(d.own).length)); $('#ezmirror').setAttribute('aria-pressed', mirror);
    $('#ezgrid').textContent = d.cols + ' × ' + d.rows; $('#ezless').disabled = Math.max(d.cols, d.rows) <= 3 || !fits(d, less(d.cols), less(d.rows)); $('#ezmore').disabled = Math.min(d.cols, d.rows) >= most();
    const chips = $('#ezshapes'); chips.textContent = ''; d.shapes.forEach((s, i) => { const b = document.createElement('button'), c = document.createElement('i'); c.style.setProperty('--c', Z.inks[s.look.ink % 7]); b.append(c); b.setAttribute('aria-label', 'shape ' + (i + 1)); b.setAttribute('aria-pressed', i === d.at); b.onclick = () => { pick(i); ui(); m.touch(); }; chips.append(b); }); chips.hidden = d.shapes.length < 2; const on = chips.children[d.at]; if (on) chips.scrollLeft = on.offsetLeft - chips.offsetLeft - chips.clientWidth / 2 + 19;
    $('#ezadd').disabled = d.shapes.length > 5 || !shape().set.length;
    const [u, r] = m.can(); $('#ezundo').disabled = !u; $('#ezredo').disabled = !r; $('#ezsave').disabled = !art() || !!demo; $('#ezempty').disabled = !art();
  }
  /* another shape: an empty one is not worth keeping */
  function pick(i) { if (i === d.at) return; const to = d.shapes[i], left = d.shapes.filter((s) => s === to || s.set.length); d = { ...d, shapes: left, at: left.indexOf(to) }; mirror = false; }
  const most = () => (innerWidth < 360 ? 6 : 8), less = (n) => Math.max(3, n - 1);
  const change = (f) => { wake(); f(); ui(); };
  function idea() {
    wake(); dealt = (dealt + 1) % IDEAS.length; const next = read(numbered(IDEAS[dealt])); if (!next) return; tab = 'draw'; mirror = false; shown = null; const grid = [d.cols, d.rows].join();
    d = next; show(d.shapes.flatMap((s) => s.set)); m.refit(grid === [d.cols, d.rows].join()); m.colours(); done();
  }
  function restart() { wake(); const { sheet } = d, look = { style: 'solid', ink: shape().look.ink, w: 26 }; tab = 'draw'; const grid = d.cols === 5 && d.rows === 5; set(blank({ sheet, soft: d.soft, shapes: [{ set: [], look }] })); m.refit(grid); }
  function grid(n) { change(() => { const c = n < 0 ? less(d.cols) : Math.min(8, d.cols + 1), r = n < 0 ? less(d.rows) : Math.min(8, d.rows + 1); shown = null; set(regrid(d, c, r)); m.refit(); }); }
  const lum = (h) => [1, 3, 5].reduce((s, i, k) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return s + [0.2126, 0.7152, 0.0722][k] * (v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0.05), apart = (p, q) => Math.max(lum(p), lum(q)) / Math.min(lum(p), lum(q));
  function paper(to) {
    // every ink stays as close as it can to what it was, and never the colour of the paper
    const A = SHEETS[d.sheet], Z = SHEETS[to], rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), far = (p, q) => Math.hypot(...rgb(p).map((v, i) => v - rgb(q)[i])), taken = new Set();
    const ink = (k) => { const best = Z.inks.map((q, i) => [far(q, A.inks[k % 7]) + (apart(q, Z.paper) < 1.45 ? 900 : 0) + (taken.has(i) ? 400 : 0), i]).sort((a, b) => a[0] - b[0])[0][1]; taken.add(best); return best; };
    const map = {}; d.shapes.forEach((s) => { map[s.look.ink] ??= ink(s.look.ink); }); set({ ...d, sheet: to, shapes: d.shapes.map((s) => ({ ...s, look: { ...s.look, ink: map[s.look.ink], cross: undefined, into: undefined } })) }); m.colours();
  }

  /* ---- saving ---- */
  let pic = null, bare = false;
  async function preview() { const n = (preview.n = (preview.n || 0) + 1), b = await picture(build(d), m.paintBoard, bare); if (n !== preview.n) return; pic = b; const r = new FileReader(); r.onload = () => { if (n === preview.n) $('#ezpic').src = r.result; }; r.readAsDataURL(b); $('#ezpic').classList.toggle('bare', bare); }
  function sheet(on) { $('#ezbox').hidden = !on; box.classList.toggle('saving', on); if (on) { S.rush = false; m.settle(); preview(); $('#ezkeep').focus({ focusVisible: false }); } else $('#ezsave').focus({ focusVisible: false }); }
  const say = (t) => { const p = $('#eztell'); p.textContent = t; };
  const held = () => (INAPP || FRAMED) && (FRAMED || !navigator.canShare);
  const tell = () => { $('#ezbox').classList.toggle('hold', held()); $('#ezkeep').hidden = held(); say(held() ? 'press and hold the picture to save it' : matchMedia('(pointer: coarse)').matches ? 'or press and hold the picture' : ''); };
  async function keep() {
    if (!pic) return; const f = new File([pic], 'my-logo.png', { type: 'image/png' }), can = !FRAMED && navigator.canShare?.({ files: [f] });
    if ((INAPP || FRAMED) && !can) return say('press and hold the picture above to save it'); const said = await give(pic, 'png', 'my-logo'); if (said) say(said === 'again' ? 'tap once more' : said);
  }
  const film = (on) => { const f = $('#film'), v = f.querySelector('video'); if (on) { if (!v.src) v.src = v.dataset.src; f.hidden = false; v.currentTime = 0; v.play().catch(() => {}); $('#filmshut').focus({ focusVisible: false }); } else { v.pause(); f.hidden = true; store('ahof-film', '1'); fold(); } };
  const fold = () => { if (store('ahof-film') && !box.classList.contains('seen')) { box.classList.add('seen'); if (S.easy) m.refit(true); } };

  /* ---- in and out ---- */
  const agree = () => { const t = encode(build(d)); memo.set(t, copy(d)); m.same(t); note(t); };
  function enter(doc, memory) {
    const own = doc && ((memory && memory[0] === encode(doc) && memory[1]) || memo.get(encode(doc)) || read(doc)); S.easy = api; app.classList.add('easy'); store('ahof-mode', 'easy'); tab = 'draw'; shown = null; m.flat(); m.hint('');
    if (own) { d = copy(own); if (d.shapes.some((s) => s.set.length)) box.classList.add('going'); show(); agree(); } else { d = blank(); show(); }
    m.refit(); m.colours(); ui(); if (!art()) play(); return !!own;
  }
  function leave() { S.touched = true; if (demo) { demo = null; d = blank(); show(); } m.settle(); S.easy = null; app.classList.remove('easy'); store('ahof-mode', 'full'); m.back(); }
  /* after undo */
  function sync() { const own = memo.get(encode(S.doc)) || read(S.doc); if (!own) return leave(); const grid = [d.cols, d.rows, d.sheet].join(); if (!hold) { d = copy(own); d.at = Math.min(d.at, d.shapes.length - 1); if (grid !== [d.cols, d.rows, d.sheet].join()) { shown = null; m.colours(); m.refit(); } show(); agree(); } woke = performance.now(); ui(); }

  function make() {
    $('#ezinks').innerHTML = SHEETS.white.inks.map(() => '<button><i></i></button>').join(''); $$('#ezinks button').forEach((b, i) => { b.onclick = () => change(() => set(withLook({ ink: i }))); });
    $('#ezpapers').innerHTML = Object.entries(SHEETS).map(([k, s]) => `<button data-sheet="${k}" aria-label="${k === 'stone' ? 'grey' : k} paper"><i style="--c:${s.paper}"></i></button>`).join(''); $$('#ezpapers button').forEach((b) => { b.onclick = () => change(() => paper(b.dataset.sheet)); });
    $$('#ezstyles button').forEach((b) => { b.onclick = () => change(() => { const s = b.dataset.style; set(withLook(s === 'fade' ? { style: 'solid', echo: 3 } : { style: s, echo: 0, w: s === 'line' ? 26 : 56 })); }); });
    $$('#ezsoft button').forEach((b) => { b.onclick = () => change(() => set({ ...d, soft: !!+b.dataset.soft, own: {} })); });
    $$('#ez [data-tab]').forEach((b) => { b.onclick = () => change(() => { tab = b.dataset.tab; m.touch(); }); });
    $('#ezmirror').onclick = () => change(() => { mirror = !mirror; if (mirror && shape().set.length) { const was = shape().set, now = [...new Set([...was, ...was.map((p) => twin(p, d.cols))])], own = { ...d.own }; for (const p in d.own) own[twin(+p, d.cols)] = d.own[p]; if (now.length > was.length) { d = { ...d, own }; set(withSet(now), now.filter((p) => !was.includes(p))); } } });
    $('#ezadd').onclick = () => change(() => { const used = new Set(d.shapes.map((s) => s.look.ink)), pal = SHEETS[d.sheet].inks, ink = pal.findIndex((_, i) => !used.has(i) && i !== 6); d = { ...d, shapes: [...d.shapes, { set: [], look: { ...shape().look, ink: Math.max(0, ink) } }], at: d.shapes.length }; });
    $('#ezless').onclick = () => grid(-1); $('#ezmore').onclick = () => grid(1); $('#ezundo').onclick = m.undo; $('#ezredo').onclick = m.redo; $('#ezidea').onclick = $('#ezidea2').onclick = idea; $('#ezempty').onclick = restart;
    $('#ezall').onclick = leave; $('#simple').onclick = () => { if (!enter(S.doc)) { shown = null; done(); m.hint('a fresh board. undo brings yours back', 4000); } };
    $('#ezsave').onclick = () => { tell(); sheet(true); if (INAPP && !FRAMED) try { history.replaceState(null, '', m.link(build(d))); } catch { /* fine without */ } }; /* "open in browser" takes the logo along */ $('#ezshut').onclick = () => sheet(false); $('#ezkeep').onclick = keep; $('#ezlink').onclick = async () => { const u = m.link(build(d)); try { await navigator.clipboard.writeText(u); say('link copied'); } catch { prompt('copy this link', u); } };
    $$('#ezbg button').forEach((b) => { b.onclick = () => { bare = !!+b.dataset.bare; $$('#ezbg button').forEach((q) => q.setAttribute('aria-pressed', q === b)); preview(); }; });
    $('#ezwall').onclick = () => { sheet(false); m.wall(); }; $('#ezvideo').onclick = () => { sheet(false); m.save('video'); }; $('#ezother').onclick = () => { sheet(false); m.formats(); };
    $('#ezbox').onclick = (e) => { if (e.target.id === 'ezbox') sheet(false); }; for (const b of $$('.how')) b.onclick = () => film(true); $('#filmshut').onclick = () => film(false); $('#film').onclick = (e) => { if (e.target.id === 'film') film(false); }; const v = $('#film video'), bar = $('#filmbar'); v.onended = () => film(false); v.onclick = () => (v.paused ? v.play() : v.pause()); v.ontimeupdate = () => bar.style.setProperty('--at', v.currentTime / (v.duration || 1)); v.onplay = v.onpause = () => $('#film').classList.toggle('paused', v.paused);
    bar.onpointerdown = bar.onpointermove = (e) => { if (e.type === 'pointermove' && !e.buttons) return; const r = bar.getBoundingClientRect(); if (v.duration) v.currentTime = Math.max(0, Math.min(0.99, (e.clientX - r.left) / r.width)) * v.duration; };
    fold();
  }
  const api = { click, down, move, up, paint, over, sync, ui, enter, leave, make, wake, busy: () => !!demo, escape() { if (!$('#film').hidden) film(false); else if (!$('#ezbox').hidden) sheet(false); }, get d() { return d; }, get tab() { return tab; }, memory: () => { try { return JSON.parse(store('ahof-easy')); } catch { return null; } }, mode: () => store('ahof-mode') };
  return api;
}
