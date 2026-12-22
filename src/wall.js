/* On a wall: the drawing hangs in the room you are in. The camera is the ground it
   stands on, the phone's own sense of direction keeps it in its place, and the
   neon lights what the camera sees. Without a camera, a photo of a wall will do. */
const RAD = Math.PI / 180;

/* which way the phone looks, as a quaternion [x, y, z, w]; y is up */
export function facing(e, turn = 0) {
  const X = (e.beta * RAD) / 2, Y = (e.alpha * RAD) / 2, Z = (-e.gamma * RAD) / 2, o = (-turn * RAD) / 2;
  const [a, b, c, d, f, g] = [Math.cos(X), Math.cos(Y), Math.cos(Z), Math.sin(X), Math.sin(Y), Math.sin(Z)];
  let q = [d * b * c + a * f * g, a * f * c - d * b * g, a * b * g - d * f * c, a * b * c + d * f * g]; // YXZ
  q = times(q, [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]); // out of the back of the phone, not the top
  return times(q, [0, 0, Math.sin(o), Math.cos(o)]);
}
export const times = ([a, b, c, d], [e, f, g, h]) => [d * e + a * h + b * g - c * f, d * f - a * g + b * h + c * e, d * g + a * f - b * e + c * h, d * h - a * e - b * f - c * g];
const turned = ([x, y, z, w], [a, b, c]) => { const t = [2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)]; return [a + w * t[0] + y * t[2] - z * t[1], b + w * t[1] + z * t[0] - x * t[2], c + w * t[2] + x * t[1] - y * t[0]]; };
const towards = (a, b, t) => { const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1, q = a.map((v, i) => v + (b[i] * s - v) * t), l = Math.hypot(...q); return q.map((v) => v / l); };
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = ([a, b, c], [d, e, f]) => [b * f - c * e, c * d - a * f, a * e - b * d];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const LONG = 64 * RAD; // the long side of what a phone camera sees

const ASK = { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } };

export class Wall {
  constructor({ size }) {
    this.size = size; this.q = [0, 0, 0, 1]; this.goal = null; this.at = null; this.room = [1, 1, 1]; this.sense = false; this.still = false;
    this.eye = document.createElement('canvas'); this.eye.width = this.eye.height = 12; this.see = this.eye.getContext('2d', { willReadFrequently: true });
    this.heard = (e) => { if (e.alpha === null || this.photo) return; this.sense = true; this.goal = facing(e, screen.orientation?.angle ?? window.orientation ?? 0); };
  }

  /* has to be called from a tap */
  async open() {
    const ask = window.DeviceOrientationEvent?.requestPermission, may = ask ? ask.call(DeviceOrientationEvent).catch(() => 'no') : 'granted';
    const cam = navigator.mediaDevices?.getUserMedia ? navigator.mediaDevices.getUserMedia(ASK) : Promise.reject(new Error('no camera'));
    cam.catch(() => {});
    await may; addEventListener('deviceorientation', this.heard);
    await this.film(cam);
    // the compass needs a moment to say where it is
    for (let i = 0; i < 12 && !this.goal; i++) await new Promise((ok) => setTimeout(ok, 40));
    if (!this.photo) this.use(this.tape, this.tape.videoWidth, this.tape.videoHeight);
  }
  async film(cam) {
    const stream = await cam; if (this.shut || this.photo) { stream.getTracks().forEach((t) => t.stop()); throw new Error('too late'); }
    const v = document.createElement('video'); v.playsInline = v.muted = true; v.setAttribute('playsinline', ''); v.srcObject = stream; this.release(); this.stream = stream; this.tape = v;
    await v.play(); await new Promise((ok) => (v.videoWidth ? ok() : (v.onloadeddata = ok)));
  }
  /* true when there is a new picture to show */
  async wake() {
    if (this.stream?.getVideoTracks()[0]?.readyState === 'live') { await this.src.play(); return false; }
    await this.film(navigator.mediaDevices.getUserMedia(ASK)); this.src = this.tape; return true;
  }
  async pick(file) {
    const img = new Image(); img.src = URL.createObjectURL(file); await img.decode();
    const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas'); c.width = img.naturalWidth * k; c.height = img.naturalHeight * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src);
    this.release(); this.photo = true; this.goal = null; this.q = [0, 0, 0, 1]; this.use(c, c.width, c.height);
  }
  /* no camera: a plain wall, with daylight coming in from the left */
  plain() {
    const c = document.createElement('canvas'), W = (c.width = 1500), H = (c.height = 2000), x = c.getContext('2d'), wash = (g, stops) => { stops.forEach(([k, v]) => g.addColorStop(k, v)); x.fillStyle = g; x.fillRect(0, 0, W, H); };
    wash(x.createLinearGradient(0, 0, W, H * 0.4), [[0, '#EFE9DF'], [0.55, '#DDD5C8'], [1, '#BFB5A6']]); wash(x.createRadialGradient(W * 0.2, H * 0.3, 0, W * 0.2, H * 0.3, W), [[0, 'rgb(255 250 240 / .55)'], [1, 'rgb(255 250 240 / 0)']]);
    for (let i = 0; i < 26000; i++) { x.fillStyle = i % 2 ? 'rgb(255 255 255 / .05)' : 'rgb(70 60 45 / .045)'; x.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 3, 1 + Math.random() * 3); }
    this.release(); this.photo = true; this.goal = null; this.q = [0, 0, 0, 1]; this.use(c, W, H);
  }
  use(src, w, h) { this.src = src; this.fresh = true; this.w = w; this.h = h; if (this.goal) this.q = this.goal; this.at = null; this.look(true); }
  release() { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; }
  close() { this.shut = true; this.release(); removeEventListener('deviceorientation', this.heard); }

  /* how much of the picture fits the window, and how wide that is as an angle */
  lens(W, H) {
    const w = this.src.videoWidth || this.w, h = this.src.videoHeight || this.h; this.w = w; this.h = h;
    const s = Math.max(W / w, H / h), f = Math.max(w, h) / 2 / Math.tan(LONG / 2);
    return { fov: (2 * Math.atan(H / s / 2 / f)) / RAD, part: [W / s / w, H / s / h] };
  }
  ray(x, y, W, H) { const t = Math.tan((this.lens(W, H).fov * RAD) / 2); return unit(turned(this.q, [((x / W) * 2 - 1) * t * (W / H), (1 - (y / H) * 2) * t, -1])); }

  /* Hang it where you look: upright on a wall, or flat on a table when you look down. */
  hang(W, H, x = W / 2, y = H / 2) {
    const d = this.ray(x, y, W, H), mid = this.ray(W / 2, H / 2, W, H), flat = Math.abs(mid[1]) > 0.72;
    const n = flat ? [0, -Math.sign(mid[1]), 0] : unit([-mid[0], 0, -mid[2]]);
    let up = [0, 1, 0]; if (flat) { const u = turned(this.q, [0, 1, 0]); up = unit([u[0], 0, u[2]]); }
    const [bw, bh] = this.size(), t = Math.tan((this.lens(W, H).fov * RAD) / 2);
    const far = this.at ? this.at.far : Math.max(bw / (0.62 * 2 * t * (W / H)), bh / (0.58 * 2 * t));
    // everything on the same wall is as far as the wall is
    const across = Math.max(0.35, -dot(d, n)), depth = this.at ? this.at.far : far; this.at = { p: d.map((v) => (v * depth) / across), n, up, right: cross(up, n), far };
  }
  drag(x0, y0, x1, y1, W, H) {
    const A = this.at; if (!A) return; const plane = dot(A.p, A.n), hit = (x, y) => { const r = this.ray(x, y, W, H), k = dot(r, A.n); return k > -0.12 ? null : r.map((v) => (v * plane) / k); };
    const a = hit(x0, y0), b = hit(x1, y1); if (a && b) A.p = A.p.map((v, i) => v + b[i] - a[i]);
  }
  scale(f) { const A = this.at; if (!A) return; const [bw, bh] = this.size(), b = Math.max(bw, bh), g = Math.max(b * 0.45, Math.min(b * 9, A.far / f)) / A.far; A.far *= g; A.p = A.p.map((v) => v * g); }

  /* round its own upright, to lie along a wall you are not square to */
  twist(a) { const A = this.at; if (!A) return; const q = [...A.up.map((v) => v * Math.sin(a / 2)), Math.cos(a / 2)]; A.n = unit(turned(q, A.n)); A.right = cross(A.up, A.n); }

  /* once a frame. Says whether anything moved. */
  step(dt) {
    if (!this.src) return false;
    if (this.goal && !this.still) this.q = towards(this.q, this.goal, 1 - Math.exp(-dt * 24));
    this.count = (this.count || 0) + dt; if (this.count > 0.25 && !this.still) { this.count = 0; this.look(); }
    return true;
  }
  /* the light in the room, so the cords stand in the same one */
  look(now) {
    try { this.see.drawImage(this.src, 0, 0, 12, 12); } catch { return; }
    const d = this.see.getImageData(0, 0, 12, 12).data, s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += (d[i + k] / 255) ** 2.2;
    const c = s.map((v) => v / 144); this.room = this.room.map((v, i) => (now ? c[i] : v + (c[i] - v) * 0.3));
  }
}
