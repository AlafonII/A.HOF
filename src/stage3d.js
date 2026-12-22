/* Cord and light: the same bands as real things. One scene serves both. `lit`
   goes from 0 (elastic cord under a studio light) to 1 (neon flex in the dark). */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Group, Mesh, InstancedMesh, BufferGeometry, BufferAttribute,
  LatheGeometry, PlaneGeometry, ExtrudeGeometry, SphereGeometry, Shape, Vector2, Vector3, Matrix4, Raycaster, Plane,
  MeshPhysicalMaterial, MeshStandardMaterial, MeshBasicMaterial, ShadowMaterial, DirectionalLight, HemisphereLight,
  CanvasTexture, SRGBColorSpace, RepeatWrapping, PCFSoftShadowMap, AdditiveBlending, PMREMGenerator, DynamicDrawUsage,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { swing, inkOf, rails, paintCord } from './print.js';
import { SHEETS } from './compose.js';

const RADIAL = 14;
const MAXPTS = 1600;
const FOV = 26;
const SQUASH = 0.84; // cords are pressed a little flat, and pack by the same amount

/* A braided sleeve, as a normal map: two sets of strands crossing over and under. */
function braid() {
  const N = 128, h = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    const a = (u + v) * 2, b = (u - v) * 2 + 4;
    const fa = Math.abs((a % 1) - 0.5) * 2, fb = Math.abs((b % 1) - 0.5) * 2;
    const over = (Math.floor(a) + Math.floor(b)) % 2 === 0;
    const sa = Math.sqrt(Math.max(0, 1 - fa * fa)), sb = Math.sqrt(Math.max(0, 1 - fb * fb));
    h[y * N + x] = over ? Math.max(sa, sb * 0.55) : Math.max(sb, sa * 0.55);
  }
  const c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'), im = x.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const at = (a, b) => h[((b + N) % N) * N + ((a + N) % N)];
    const dx = (at(i - 1, j) - at(i + 1, j)) * 2.2, dy = (at(i, j - 1) - at(i, j + 1)) * 2.2;
    const L = Math.hypot(dx, dy, 1), k = (j * N + i) * 4;
    im.data[k] = (dx / L * 0.5 + 0.5) * 255; im.data[k + 1] = (dy / L * 0.5 + 0.5) * 255; im.data[k + 2] = (1 / L * 0.5 + 0.5) * 255; im.data[k + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 4;
  return t;
}

/* Blur by halving and doubling: works in every browser, costs almost nothing. */
class Pyramid {
  constructor(size, levels) {
    this.c = Array.from({ length: levels }, (_, i) => { const c = document.createElement('canvas'); c.width = c.height = size >> i; return c; });
    this.x = this.c.map((c) => { const x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; return x; });
  }
  down() {
    for (let i = 1; i < this.c.length; i++) { const x = this.x[i], s = this.c[i].width; x.globalCompositeOperation = 'copy'; x.drawImage(this.c[i - 1], 0, 0, s, s); }
  }
  /* writes level `from` back up to level `to`, leaving the result there */
  up(from, to) {
    for (let i = from - 1; i >= to; i--) { const x = this.x[i], s = this.c[i].width; x.globalCompositeOperation = 'copy'; x.drawImage(this.c[i + 1], 0, 0, s, s); }
    return this.c[to];
  }
}

const CAP = new SphereGeometry(1, 18, 12);
class Tube {
  constructor(mat) {
    this.g = new BufferGeometry();
    const V = MAXPTS * (RADIAL + 1);
    for (const [n, k] of [['position', 3], ['normal', 3], ['uv', 2]]) { const a = new BufferAttribute(new Float32Array(V * k), k); a.setUsage(DynamicDrawUsage); this.g.setAttribute(n, a); }
    const ix = new Uint32Array((MAXPTS - 1) * RADIAL * 6);
    let q = 0;
    for (let i = 0; i < MAXPTS - 1; i++) for (let j = 0; j < RADIAL; j++) {
      const a = i * (RADIAL + 1) + j, b = a + RADIAL + 1;
      ix[q++] = a; ix[q++] = a + 1; ix[q++] = b; ix[q++] = a + 1; ix[q++] = b + 1; ix[q++] = b;
    }
    this.g.setIndex(new BufferAttribute(ix, 1));
    this.mesh = new Mesh(this.g, mat);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.caps = [0, 1].map(() => { const c = new Mesh(CAP, mat); c.castShadow = true; c.frustumCulled = false; this.mesh.add(c); return c; });
  }
  /* P: flat [x,y,z] list; the tube has radius rad and is shifted sideways by off */
  write(P, n, rad, off, closed, part) {
    n = Math.min(n, MAXPTS - 1);
    const pos = this.g.attributes.position.array, nor = this.g.attributes.normal.array, uv = this.g.attributes.uv.array;
    const last = closed ? n : n - 1;
    let L = 0;
    for (let i = 1; i <= last; i++) { const a = (i - 1) * 3, b = (i % n) * 3; L += Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1]); }
    const rep = Math.max(1, Math.round(L / (rad * 5))) / L;
    let run = 0, v = 0;
    for (let i = 0; i <= last; i++) {
      const c = (i % n) * 3, a = (closed ? (i - 1 + n) % n : Math.max(0, i - 1)) * 3, b = (closed ? (i + 1) % n : Math.min(n - 1, i + 1)) * 3;
      if (i) { const w = ((i - 1) % n) * 3; run += Math.hypot(P[c] - P[w], P[c + 1] - P[w + 1]); }
      let tx = P[b] - P[a], ty = P[b + 1] - P[a + 1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      const nx = -ty, ny = tx;
      for (let j = 0; j <= RADIAL; j++) {
        const f = (j / RADIAL) * Math.PI * 2, cs = Math.cos(f), sn = Math.sin(f), o = v * 3;
        nor[o] = nx * cs; nor[o + 1] = ny * cs; nor[o + 2] = sn;
        pos[o] = P[c] + nx * (off + cs * rad); pos[o + 1] = P[c + 1] + ny * (off + cs * rad); pos[o + 2] = P[c + 2] + sn * rad * SQUASH;
        uv[v * 2] = (j / RADIAL) * 3; uv[v * 2 + 1] = run * rep * 2;
        v++;
      }
    }
    for (const k of ['position', 'normal', 'uv']) { const a = this.g.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, v * a.itemSize); a.needsUpdate = true; }
    const end = Math.max(0, Math.floor(last * part));
    this.g.setDrawRange(0, end * RADIAL * 6);
    // a loose end is round
    const open = (!closed || part < 1) && end > 0;
    [0, end].forEach((i, k) => {
      const c = this.caps[k], q = i * (RADIAL + 1) * 3, h = q + (RADIAL / 2) * 3; c.visible = open; if (!open) return;
      c.position.set((pos[q] + pos[h]) / 2, (pos[q + 1] + pos[h + 1]) / 2, (pos[q + 2] + pos[h + 2]) / 2); c.scale.set(rad, rad, rad * SQUASH);
    });
  }
}

export class Stage {
  constructor(canvas) {
    this.r = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = PCFSoftShadowMap; this.r.shadowMap.autoUpdate = false;
    this.scene = new Scene();
    this.cam = new PerspectiveCamera(FOV, 1, 10, 20000);
    const pm = new PMREMGenerator(this.r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture;
    this.root = new Group(); this.scene.add(this.root);
    this.key = new DirectionalLight(0xffffff, 2.1); this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048); this.key.shadow.radius = 5; this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 1.2;
    this.hemi = new HemisphereLight(0xffffff, 0xffffff, 0.5);
    this.root.add(this.key, this.key.target, this.hemi);
    this.uLit = { value: 0 }; this.uGlow = { value: null }; this.uArea = { value: new Vector3() };
    this.braid = braid();

    this.pyr = new Pyramid(256, 6);
    this.map = document.createElement('canvas'); this.map.width = this.map.height = 512;
    this.mapTex = new CanvasTexture(this.map); this.mapTex.colorSpace = SRGBColorSpace;
    this.glow = document.createElement('canvas'); this.glow.width = this.glow.height = 128;
    this.glowTex = new CanvasTexture(this.glow); this.glowTex.colorSpace = SRGBColorSpace;
    this.uGlow.value = this.glowTex;

    const flat = new PlaneGeometry(1, 1);
    this.floor = new Mesh(flat, new MeshBasicMaterial({ map: this.mapTex, dithering: true }));
    this.shade = new Mesh(flat, new ShadowMaterial({ opacity: 0.2 })); this.shade.receiveShadow = true;
    this.halo = new Mesh(flat, new MeshBasicMaterial({ map: this.glowTex, blending: AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, dithering: true }));
    this.halo.renderOrder = 5;
    this.root.add(this.floor, this.shade, this.halo);

    this.pegMat = new MeshStandardMaterial({ roughness: 0.62 });
    this.pegMat.onBeforeCompile = (s) => {
      s.uniforms.uLit = this.uLit; s.uniforms.uGlow = this.uGlow; s.uniforms.uArea = this.uArea;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vB;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = (instanceMatrix * vec4(position, 1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vB; uniform float uLit; uniform sampler2D uGlow; uniform vec3 uArea;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += texture2D(uGlow, vB.xy / uArea.z + .5).rgb * uLit * .16;\ndiffuseColor.rgb *= 1. - .9 * uLit;');
    };
    const p = [[0, 0.9], [0.09, 0.9], [0.1, 0.97], [0.12, 1], [0.93, 1], [0.985, 0.985], [1, 0.95], [1, 0]].map(([x, y]) => new Vector2(x, y)).reverse();
    this.pegGeo = new LatheGeometry(p, 56); this.pegGeo.rotateX(Math.PI / 2);
    this.pegs = null; this.tubes = []; this.slabs = [];
    this.ray = new Raycaster();
    this.P = new Float32Array(MAXPTS * 3);
    this.view = { cx: 0, cy: 0, k: 1, ox: 0, oy: 0, w: 100, h: 100 };
    this.tilt = [0, 0]; this.rise = 1; this.lit = 0;
  }

  cordMat() {
    const m = new MeshPhysicalMaterial({ roughness: 0.52, normalMap: this.braid, sheen: 0.35, sheenRoughness: 0.5 });
    m.normalScale.set(0.85, 0.85);
    m.uPulse = { value: 0 };
    m.onBeforeCompile = (s) => {
      s.uniforms.uLit = this.uLit; s.uniforms.uPulse = m.uPulse;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLit; uniform float uPulse;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, uLit));')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float facing = clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
          vec3 hue = diffuseColor.rgb;
          vec3 neon = mix(hue * (.55 + .6 * facing), vec3(1.), smoothstep(.45, 1., facing) * (.62 + .3 * uPulse));
          totalEmissiveRadiance += neon * uLit * (1. + .7 * uPulse);
          diffuseColor.rgb *= 1. - .96 * uLit;`);
    };
    return m;
  }

  resize(w, h, dpr) { this.r.setPixelRatio(dpr); this.r.setSize(w, h, false); this.view.w = w; this.view.h = h; }

  /* camera: matches the flat print pixel for pixel when tilt and rise are 0 */
  aim() {
    const v = this.view, D = v.h / v.k / 2 / Math.tan((FOV * Math.PI) / 360);
    this.cam.aspect = v.w / v.h; this.cam.near = D * 0.2; this.cam.far = D * 6;
    this.cam.position.set(0, 0, D * (1 + 0.1 * Math.min(1, Math.abs(this.tilt[0]) * 2)));
    this.cam.setViewOffset(v.w, v.h, v.w / 2 - v.ox, v.h / 2 - v.oy, v.w, v.h);
    this.cam.updateProjectionMatrix();
    this.root.rotation.set(-this.tilt[0], 0, 0); // lean the top away
    this.root.rotateZ(this.tilt[1]);
    this.root.updateMatrixWorld(true); this.cam.updateMatrixWorld(true);
  }

  pick(px, py, z = 0) {
    const v = this.view;
    this.ray.setFromCamera(new Vector2((px / v.w) * 2 - 1, 1 - (py / v.h) * 2), this.cam);
    const n = new Vector3(0, 0, 1).transformDirection(this.root.matrixWorld);
    const at = this.root.localToWorld(new Vector3(0, 0, z * this.rise));
    const hit = this.ray.ray.intersectPlane(new Plane().setFromNormalAndCoplanarPoint(n, at), new Vector3());
    if (!hit) return null;
    this.root.worldToLocal(hit);
    return { x: hit.x + v.cx, y: v.cy - hit.y };
  }

  /* Heights. A cord sits on top of whatever already lies on a peg, and hops over
     any cord it would otherwise pass through between pegs. */
  stack(items, pegs) {
    const top = new Float32Array(pegs.length).fill(4);
    let slab = 0, max = 0, lane = 0;
    const done = [];
    for (const it of items) {
      const c = it.c;
      if (c.hide) continue;
      if (c.style === 'solid') {
        const base = Math.max(slab, ...top) - (slab ? 0 : 2);
        it.z = Math.max(slab, done.length ? base : 2); it.th = c.neg ? 5 : 15;
        slab = it.z + it.th;
        for (let i = 0; i < top.length; i++) top[i] = slab + 1;
        max = Math.max(max, slab);
        continue;
      }
      const h = c.style === 'inline' ? rails(c.w).w : c.w;
      const lines = it.segs.filter((s) => s.t === 'L');
      for (const s of it.segs) {
        const n = s.n;
        if (!n || n.zf === it) continue;
        if (n.p >= 0) { n.z = top[n.p] + (h / 2) * SQUASH; top[n.p] += h * SQUASH; } else n.z = null;
        n.zf = it;
      }
      const loose = !it.segs[0].n;
      const flat = slab + (h / 2) * SQUASH + 4 + (loose ? lane++ * h * SQUASH : 0);
      if (loose) max = Math.max(max, flat + h / 2);
      it.z = flat;
      it.segs.forEach((s) => { if (s.n) { if (s.n.z == null) s.n.z = flat; max = Math.max(max, s.n.z + h / 2); s.n.zf = null; } });
      lines.forEach((s, i) => {
        s.za = s.n.z; s.zb = (lines[(i + 1) % lines.length] || s).n.z; s.h = h; s.bumps = [];
        for (const q of done) {
          const d = Math.sin(q.th - s.th); if (Math.abs(d) < 0.09) continue;
          const ex = q.x0 - s.x0, ey = q.y0 - s.y0;
          const t = (ex * Math.sin(q.th) - ey * Math.cos(q.th)) / d, u = (ex * Math.sin(s.th) - ey * Math.cos(s.th)) / d;
          if (t < 1 || u < 1 || t > s.L - 1 || u > q.L - 1) continue;
          const zq = height(q, u), zs = height(s, t), need = (q.h + h) / 2 * SQUASH;
          if (Math.abs(zs - zq) >= need) continue;
          s.bumps.push([t, zq + need - zs, h * 1.5 / Math.max(0.35, Math.abs(d))]);
          max = Math.max(max, zq + need + h / 2);
        }
        done.push(s);
      });
    }
    return max;
  }

  sample(it) {
    const P = this.P, v = this.view, up = this.rise; let n = 0;
    const put = (x, y, z) => { if (n < MAXPTS - 2) { P[n * 3] = x - v.cx; P[n * 3 + 1] = v.cy - y; P[n * 3 + 2] = z * up; n++; } };
    for (const s of it.segs) {
      if (s.t === 'A') {
        const m = Math.max(2, Math.ceil(Math.abs(s.da) / 0.13));
        for (let i = 0; i < m; i++) { const a = s.a0 + (s.da * i) / m; put(s.x + s.r * Math.cos(a), s.y + s.r * Math.sin(a), s.n.z ?? it.z); }
      } else if (s.t === 'P') {
        for (const q of s.pts) put(q[0], q[1], it.z);
      } else {
        const m = Math.max(2, Math.min(40, Math.ceil(s.L / 9))), nx = -Math.sin(s.th), ny = Math.cos(s.th);
        for (let i = 0; i < m; i++) {
          const t = i / m, h = swing(s.n.v, t);
          put(s.x0 + (s.x1 - s.x0) * t + nx * h, s.y0 + (s.y1 - s.y0) * t + ny * h, s.za == null ? it.z : height(s, t * s.L));
        }
        if (it.closed === false) { const e = it.segs[it.segs.length - 1]; if (e === s) put(s.x1, s.y1, s.za == null ? it.z : height(s, s.L)); }
      }
    }
    return n;
  }

  set({ items, pegs, sheet, hot }) {
    const S = SHEETS[sheet], v = this.view, up = this.rise, lit = this.lit;
    const shown = items.filter((i) => !i.c.hide && i.segs.length);
    const top = this.stack(shown, pegs);
    this.top = top;
    const paper = new Color(S.paper), night = paper.clone().lerp(new Color('#050607'), 0.998);
    const ground = paper.clone().lerp(night, lit);
    this.scene.background = ground;

    // pegs
    const lines = shown.some((i) => i.c.style !== 'solid') || !shown.length;
    let wide = 0; for (const i of shown) if (i.c.style !== 'solid') wide = Math.max(wide, i.c.w);
    if (!this.pegs || this.pegs.count < pegs.length) {
      if (this.pegs) this.root.remove(this.pegs);
      this.pegs = new InstancedMesh(this.pegGeo, this.pegMat, pegs.length + 40);
      this.pegs.castShadow = this.pegs.receiveShadow = true; this.pegs.frustumCulled = false; this.root.add(this.pegs);
    }
    const M = new Matrix4(), base = paper.clone().lerp(new Color('#ffffff'), 0.07), hc = new Color(S.inks[0]);
    this.pegMat.color.set('#fff');
    for (let i = 0; i < this.pegs.instanceMatrix.count; i++) {
      const g = pegs[i], r = g && !g.off ? Math.max(9, g.r - wide / 2 - 0.6) : 0;
      const h = Math.max(0.01, (lines ? Math.max(26, top + 5) : 9) * up);
      M.makeScale(r || 1e-4, r || 1e-4, h);
      if (g) M.setPosition(g.x - v.cx, v.cy - g.y, 0);
      this.pegs.setMatrixAt(i, M);
      const hh = hot && hot.has(i);
      this.pegs.setColorAt(i, hh ? base.clone().lerp(hc, 0.55) : base);
    }
    this.pegs.instanceMatrix.needsUpdate = true; this.pegs.instanceColor.needsUpdate = true;
    this.scene.environmentIntensity = 0.33 * (1 - lit) + 0.012;

    // cords and slabs
    let t = 0, b = 0;
    for (const it of shown) {
      const c = it.c, col = c.neg ? paper : lamp(new Color(it.color || inkOf(c, sheet)), lit);
      const n = this.sample(it);
      if (c.style === 'solid' && it.closed !== false) {
        const m = (this.slabs[b] ||= this.newSlab()); b++;
        m.visible = true; m.geometry.dispose();
        const sh = new Shape(); for (let i = 0; i < n; i++) sh[i ? 'lineTo' : 'moveTo'](this.P[i * 3], this.P[i * 3 + 1]);
        m.geometry = new ExtrudeGeometry(sh, { depth: Math.max(0.1, (it.th - 4) * up), bevelEnabled: true, bevelThickness: 2 * up + 0.01, bevelSize: 3, bevelOffset: -3, bevelSegments: 4, curveSegments: 1 });
        m.position.z = (it.z + 2) * up;
        m.material.color.copy(col); m.material.uPulse.value = 0; m.material.uGain.value = c.neg ? 0 : 1;
        continue;
      }
      const k = c.style === 'inline' ? rails(c.w) : { w: c.style === 'solid' ? 6 : c.w, off: [0] };
      for (const o of k.off) {
        const tube = (this.tubes[t] ||= this.newTube()); t++;
        tube.mesh.visible = true;
        tube.write(this.P, n, k.w / 2, -o, it.closed !== false, it.part ?? 1);
        const m = tube.mesh.material;
        m.color.copy(col); m.uPulse.value = Math.min(1, (it.amp || 0) / 14);
      }
    }
    for (; t < this.tubes.length; t++) this.tubes[t].mesh.visible = false;
    for (; b < this.slabs.length; b++) this.slabs[b].visible = false;

    // the ground: paper, with what the cords do to it (shade and tint, or glow)
    const xs = pegs.map((g) => g.x), ys = pegs.map((g) => g.y);
    const area = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 700;
    this.uArea.value.z = area; this.uLit.value = lit;
    this.paintGround(shown, sheet, area, paper, night);
    for (const q of [this.floor, this.shade, this.halo]) q.scale.set(area, area, 1);
    this.shade.position.z = 0.4; this.halo.position.z = top * up + 2;
    this.shade.material.color.copy(paper).multiplyScalar(0.12); this.shade.material.opacity = 0.34 * (1 - lit) * Math.min(1, up * 1.5);
    this.halo.material.opacity = 0.55 * lit; this.halo.visible = lit > 0.01;
    this.key.intensity = 1.65 * (1 - lit); this.hemi.intensity = 0.4 * (1 - lit) + 0.008;
    const R = area * 0.5; this.key.position.set(-R * 0.62, R * 0.9, R * 1.5);
    const sc = this.key.shadow.camera; sc.left = sc.bottom = -R * 0.86; sc.right = sc.top = R * 0.86; sc.near = 10; sc.far = R * 4; sc.updateProjectionMatrix();
    this.r.shadowMap.needsUpdate = lit < 0.99;
  }

  newTube() { const t = new Tube(this.cordMat()); this.root.add(t.mesh); return t; }
  newSlab() {
    const m = new MeshPhysicalMaterial({ roughness: 0.5, specularIntensity: 0.35 }); m.uPulse = { value: 0 }; m.uGain = { value: 1 };
    m.onBeforeCompile = (s) => {
      s.uniforms.uLit = this.uLit; s.uniforms.uGain = m.uGain;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLit; uniform float uGain;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float rim = 1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
          totalEmissiveRadiance += mix(diffuseColor.rgb * .55, mix(diffuseColor.rgb, vec3(1.), .55), smoothstep(.17, .5, rim)) * uLit * uGain;
          diffuseColor.rgb *= 1. - .96 * uLit;`);
    };
    const q = new Mesh(new BufferGeometry(), m); q.castShadow = q.receiveShadow = true; this.root.add(q); return q;
  }

  paintGround(items, sheet, area, paper, night) {
    const py = this.pyr, v = this.view, lit = this.lit, a = py.x[0], N = 256, k = N / area;
    a.setTransform(1, 0, 0, 1, 0, 0); a.globalCompositeOperation = 'source-over'; a.clearRect(0, 0, N, N);
    a.setTransform(k, 0, 0, k, N / 2 - v.cx * k, N / 2 - v.cy * k);
    for (const it of items) {
      a.globalAlpha = it.c.neg ? 1 : it.c.style === 'solid' && lit > 0 ? 0.95 - 0.55 * lit : 0.95;
      paintCord(a, it.c.style === 'inline' ? { ...it.c, style: 'line' } : it.c, it.segs, it.c.neg ? (lit > 0.5 ? '#000' : '#' + paper.getHexString()) : '#' + lamp(new Color(it.color || inkOf(it.c, sheet)), lit).getHexString(), it.closed !== false, it.part);
    }
    a.globalAlpha = 1; a.setTransform(1, 0, 0, 1, 0, 0);
    const m = this.map.getContext('2d'), g = this.glow.getContext('2d'), M = 512;
    m.imageSmoothingQuality = g.imageSmoothingQuality = 'high';
    m.globalAlpha = 1; m.globalCompositeOperation = 'source-over';
    m.fillStyle = '#' + paper.clone().lerp(night, lit).getHexString(); m.fillRect(0, 0, M, M);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
    const day = 1 - lit;
    // echoes stay printed on the board
    if (day > 0.01) for (const it of items) if (it.c.echo) {
      const q = M / area; m.setTransform(q, 0, 0, q, M / 2 - v.cx * q, M / 2 - v.cy * q);
      for (let e = it.c.echo; e > 0; e--) { m.save(); m.translate(-11 * e, 13 * e); m.globalAlpha = 0.5 ** e * day; paintCord(m, it.c, it.segs, it.color || inkOf(it.c, sheet), it.closed !== false, it.part); m.restore(); }
      m.setTransform(1, 0, 0, 1, 0, 0);
    }
    py.down(); const near = py.up(3, 1);
    if (day > 0.01) { m.globalCompositeOperation = 'multiply'; m.globalAlpha = 0.3 * day * this.rise; m.drawImage(near, 0, 0, M, M); }
    if (lit > 0.01) { m.globalCompositeOperation = 'lighter'; m.globalAlpha = 0.34 * lit; m.drawImage(near, 0, 0, M, M); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.6; g.drawImage(near, 0, 0, 128, 128); }
    py.down(); const wide = py.up(5, 1);
    if (day > 0.01) { m.globalCompositeOperation = 'multiply'; m.globalAlpha = 0.16 * day * this.rise; m.drawImage(wide, 0, 0, M, M); }
    if (lit > 0.01) { m.globalCompositeOperation = 'lighter'; m.globalAlpha = 0.6 * lit; m.drawImage(wide, 0, 0, M, M); g.globalAlpha = 0.6; g.drawImage(wide, 0, 0, 128, 128); }
    this.mapTex.needsUpdate = true; this.glowTex.needsUpdate = true;
  }

  render() { this.r.render(this.scene, this.cam); }
}

/* Black does not glow: in the dark it becomes a warm white tube. */
const WARM = new Color('#FFE9CF');
function lamp(c, lit) {
  const l = 0.21 * c.r + 0.72 * c.g + 0.07 * c.b;
  return l < 0.02 ? c.lerp(WARM, lit) : c;
}

/* z along a span: an even climb between its two pegs, plus its hops */
function height(s, d) {
  const t = d / s.L, e = t * t * (3 - 2 * t);
  let z = s.za + (s.zb - s.za) * e;
  for (const [at, h, w] of s.bumps) { const q = (d - at) / w; if (q > -3 && q < 3) z += h * Math.exp(-q * q * 1.6) * Math.min(1, d / 14, (s.L - d) / 14); }
  return z;
}

if (typeof window !== 'undefined') window.AhofStage = Stage;
