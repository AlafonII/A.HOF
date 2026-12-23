/* Every span is a string: long ones are low, short ones are high. Three voices,
   one per material: a muffled thump, a plucked string, a glass bell. */
const NOTES = [38, 45, 50, 54, 57, 59, 62, 64, 66, 69, 71, 74, 76, 78, 81, 83];
let ac = null, out = null;
export let on = false;
const cache = new Map();

export function toggle() {
  on = !on;
  if (on && !ac) {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    out = ac.createGain(); out.gain.value = 0.5;
    const comp = ac.createDynamicsCompressor(), room = ac.createConvolver(), wet = ac.createGain();
    const n = ac.sampleRate * 1.6, ir = ac.createBuffer(2, n, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.2; }
    room.buffer = ir; wet.gain.value = 0.22;
    out.connect(comp); out.connect(room); room.connect(wet); wet.connect(comp); comp.connect(ac.destination);
  }
  if (ac) ac[on ? 'resume' : 'suspend']();
  if (on) ready();
  return on;
}

/* the notes are made while nobody is playing, so the first one is on time */
function ready(i = 0) {
  const later = window.requestIdleCallback || ((f) => setTimeout(f, 30));
  if (i < NOTES.length * 3) later(() => { voice(['print', 'cord', 'light'][Math.floor(i / NOTES.length)], NOTES[i % NOTES.length]); ready(i + 1); });
}

function voice(kind, note) {
  const key = kind + note;
  if (cache.has(key)) return cache.get(key);
  const sr = ac.sampleRate, f = 440 * 2 ** ((note - 69) / 12);
  const len = kind === 'print' ? 0.5 : kind === 'cord' ? 1.9 : 2.6;
  const b = ac.createBuffer(1, sr * len, sr), d = b.getChannelData(0), n = d.length;
  if (kind === 'light') {
    for (let i = 0; i < n; i++) {
      const t = i / sr, w = 2 * Math.PI * f * t;
      d[i] = (Math.sin(w) * Math.exp(-t * 1.9) + 0.38 * Math.sin(w * 2.76) * Math.exp(-t * 4.5) + 0.16 * Math.sin(w * 5.4) * Math.exp(-t * 9)) * 0.42 * Math.min(1, i / 60);
    }
  } else {
    const N = Math.round(sr / f), ring = new Float32Array(N);
    let prev = 0;
    for (let i = 0; i < N; i++) { const r = Math.random() * 2 - 1; prev = prev * 0.55 + r * 0.45; ring[i] = prev; }
    const damp = kind === 'print' ? 0.965 : 0.9965;
    for (let i = 0, p = 0; i < n; i++) { const q = (p + 1) % N, v = ring[p]; d[i] = v * 1.5; ring[p] = (v + ring[q]) * 0.5 * damp; p = q; }
  }
  const fade = sr * 0.05; for (let i = 0; i < fade; i++) d[n - 1 - i] *= i / fade;
  cache.set(key, b);
  return b;
}

export function pluck(length, force, pan, kind, wait = 0) {
  if (!on || !ac) return;
  const k = 1 - Math.log(Math.max(30, Math.min(720, length)) / 30) / Math.log(24);
  const s = ac.createBufferSource(), g = ac.createGain(), p = ac.createStereoPanner ? ac.createStereoPanner() : null;
  s.buffer = voice(kind, NOTES[Math.round(k * (NOTES.length - 1))]);
  g.gain.value = Math.min(1, 0.15 + force * 0.85) * 0.7;
  s.connect(g);
  if (p) { p.pan.value = Math.max(-0.8, Math.min(0.8, pan)); g.connect(p); p.connect(out); } else g.connect(out);
  s.start(ac.currentTime + wait);
}
