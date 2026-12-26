/* The "how it works" film: the real page, driven by a drawn finger, one frame at a time.
   node scripts/film.cjs <out folder> [fps] [from second] [to second]
   Needs playwright, and the site served on http://localhost:8101. Then ffmpeg turns the frames into film/how.mp4:
   ffmpeg -framerate 30 -i out/%05d.jpg -c:v libx264 -crf 24 -preset slow -pix_fmt yuv420p -movflags +faststart film/how.mp4 */
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const [out, fps = 30, from = 0, to = 999] = process.argv.slice(2), DT = 1000 / fps; fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 396, height: 704 }, deviceScaleFactor: 720 / 396, isMobile: true, hasTouch: true }), p = await c.newPage();
  p.on('pageerror', (e) => console.log('page:', e.message)); await p.clock.install({ time: 0 }); await p.goto('http://localhost:8101/index.html?simple'); await p.evaluate(() => document.fonts.ready);
  await p.addStyleTag({ content: `#ezcard { display: none !important; } #ez .ez-top .how, #hint { visibility: hidden; } #ezcard + * { } #cap { position: absolute; left: 18px; right: 18px; top: 54px; height: 66px; display: grid; align-content: center; font: 400 25px/1.04 'Archivo Black', sans-serif; letter-spacing: -.025em; color: #15181B; z-index: 5; pointer-events: none; text-wrap: balance; } #cap.on-dark { color: #FAFCFD; z-index: 9; }
    #tip { position: absolute; left: 0; top: 0; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%; background: rgb(21 24 27 / .2); box-shadow: inset 0 0 0 2px #15181B, 0 0 0 1.5px rgb(250 252 253 / .8); z-index: 9; pointer-events: none; opacity: 0; } .going .ez-top { opacity: 1; }` });
  await p.evaluate(() => { const a = document.querySelector('#app'), cap = document.createElement('p'), tip = document.createElement('i'); cap.id = 'cap'; tip.id = 'tip'; a.append(cap, tip); const card = document.querySelector('#ezcard'); Object.defineProperty(card, 'offsetHeight', { get: () => 58 }); dispatchEvent(new Event('resize')); });
  const cdp = await c.newCDPSession(p), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  let n = 0, t = 0, X = 330, Y = 640, A = 0, K = 0, held = false, next = '', capT = 0;
  const frame = async () => {
    await p.clock.runFor(DT); t += DT; capT += DT;
    await p.evaluate(([x, y, a, k, cap, u, dt]) => { const q = document.querySelector('#tip'), w = document.querySelector('#cap'); q.style.transform = `translate(${x}px,${y}px) scale(${1.12 - 0.3 * k})`; q.style.opacity = a; if (w.textContent !== cap) w.textContent = cap; const e = 1 - (1 - Math.min(1, u / 260)) ** 3; w.style.opacity = e; w.style.transform = `translateY(${(1 - e) * 14}px)`; for (const z of document.getAnimations()) { z.pause(); z.at = (z.at || 0) + dt; z.currentTime = z.at; if (z.at > 1500) z.finish(); } }, [X, Y, A, K, next, capT, DT]);
    if (t / 1000 >= from && t / 1000 <= to) await p.screenshot({ path: path.join(out, String(n++).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 93 });
  };
  const wait = async (ms) => { for (let i = 0; i < Math.round(ms / DT); i++) await frame(); };
  const say = (s) => { next = s; capT = 0; };
  const go = async ([x, y], ms = 420) => { const x0 = X, y0 = Y, m = Math.max(1, Math.round(ms / DT)); for (let i = 1; i <= m; i++) { const u = i / m, e = u * u * (3 - 2 * u); X = x0 + (x - x0) * e; Y = y0 + (y - y0) * e; A = Math.min(1, A + 0.12); if (held) await touch('touchMove', X, Y); await frame(); } };
  const press = async () => { K = 0.5; await frame(); K = 1; held = true; await touch('touchStart', X, Y); await frame(); }, lift = async () => { await frame(); held = false; await touch('touchEnd'); K = 0.5; await frame(); K = 0; };
  const dot = (q) => p.evaluate((i) => { const v = ahof.view, g = ahof.S.doc.boards[0].pegs[i]; return [(g.x - v.cx) * v.k + v.ox, (g.y - v.cy) * v.k + v.oy]; }, q), el = (s) => p.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, s);
  const tap = async (at, ms, rest = 160) => { await go(at, ms); await press(); await lift(); await wait(rest); }, tapDot = async (q, ms, rest) => tap(await dot(q), ms, rest), hit = async (s, ms, rest) => { await tap(await el(s), ms, 0); await wait(rest ?? 260); };

  await p.evaluate(() => { ahof.S.simple.wake(); }); await p.clock.runFor(900);
  say('Tap the dots.'); await wait(500); await tapDot(1, 420, 160); await tapDot(3, 300, 180); await tapDot(13, 300, 380);
  say('Or drag across a few.'); await wait(200); await go(await dot(13), 60); await press(); for (const q of [12, 11, 16, 21, 22, 23]) await go(await dot(q), 170); await lift(); await wait(600);
  say('Tap one again to take it out.'); await wait(300); await tapDot(11, 340, 750); await tapDot(11, 60, 420);
  say('Make it bubbly.'); await hit('[data-tab=size]', 380, 160); await hit('[data-soft="1"]', 300, 800);
  say('Pull a dot to make it bigger.'); { await go(await dot(3), 380); await press(); const [x, y] = await dot(3); await go([x + 46, y - 12], 480); await wait(100); await lift(); await wait(150); const z = await dot(21); await go(z, 360); await press(); await go([z[0] - 44, z[1] + 8], 420); await lift(); await wait(450); }
  say('Add a second shape.'); await hit('[data-tab=draw]', 360, 100); await hit('#ezadd', 300, 100); await go(await dot(5), 340); await press(); for (const q of [6, 7, 12, 17, 18, 19]) await go(await dot(q), 130); await lift(); await wait(750);
  say('Pick your colours.'); await hit('[data-tab=colour]', 360, 160); await hit('#ezinks button:nth-child(3)', 300, 360); await hit('#ezinks button:nth-child(4)', 220, 360); await hit('#ezpapers button:nth-child(5)', 340, 750);
  say('Faded, or just lines.'); await hit('[data-tab=style]', 360, 160); await hit('#ezstyles [data-style=fade]', 300, 650); await hit('#ezstyles [data-style=inline]', 300, 750);
  say('Changed your mind? Undo.'); for (let i = 0; i < 2; i++) await hit('#ezundo', i ? 60 : 380, 320); await wait(250);
  say('Mirror draws both sides.'); await hit('[data-tab=draw]', 340, 80); await hit('#ezempty', 280, 140); await hit('#ezmirror', 340, 160); await tapDot(0, 340, 120); await tapDot(6, 200, 120); await tapDot(12, 200, 120); await tapDot(22, 220, 750);
  say('No idea? Start from one of mine.'); for (let i = 0; i < 4; i++) { await hit('#ezidea', i ? 40 : 360, i === 3 ? 700 : 520); if (i === 2) break; }
  say('It’s all dots, so change it.'); await wait(200); await tapDot(12, 340, 420); await tapDot(10, 280, 350); await tapDot(14, 280, 420); await hit('[data-tab=colour]', 340, 120); await hit('#ezinks button:nth-child(3)', 280, 600);
  say('Save it. The paper is optional.'); await go(await el('#ezsave'), 420); await press(); await lift(); await p.evaluate(() => document.querySelector('#cap').classList.add('on-dark')); await wait(900); await hit('[data-bare="1"]', 360, 1200); await go(await el('#ezshut'), 340); await press(); await lift(); await p.evaluate(() => document.querySelector('#cap').classList.remove('on-dark')); await wait(100);
  say('Want more? Open all the tools.'); await go(await el('#ezall'), 420); await p.evaluate(() => { document.querySelector('#insets').style.paddingTop = '66px'; }); await press(); await lift(); await wait(900); await hit('#weave', 340, 1500); await hit('#weave', 60, 1500);
  say('Your turn.'); await go(await el('#simple'), 420); await p.evaluate(() => { document.querySelector('#insets').style.paddingTop = ''; }); await press(); await lift(); await wait(450); await p.evaluate(() => { document.querySelector('#ezpapers [data-sheet=white]').click(); document.querySelector('#ezempty').click(); }); await go([330, 760], 420); await wait(1500);
  fs.writeFileSync(path.join(out, 'time.txt'), String(t / 1000)); console.log((t / 1000).toFixed(1) + ' s', n + ' frames'); await b.close();
})();
