/* Cord and light: the same bands as real things. One scene serves both. `lit`
   goes from 0 (elastic cord under a studio light) to 1 (glass tubes in the dark). */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Group, Mesh, InstancedMesh, BufferGeometry, BufferAttribute,
  LatheGeometry, PlaneGeometry, CylinderGeometry, TorusGeometry, ExtrudeGeometry, SphereGeometry, Shape, Vector2, Vector3, Matrix4, Raycaster, Plane,
  MeshPhysicalMaterial, MeshStandardMaterial, MeshBasicMaterial, ShadowMaterial, DirectionalLight, HemisphereLight,
  CanvasTexture, DataTexture, ShaderMaterial, VideoTexture, NoColorSpace, Quaternion, DoubleSide, LinearMipmapLinearFilter, LinearFilter, SRGBColorSpace, RepeatWrapping, PCFShadowMap, AdditiveBlending, PMREMGenerator, DynamicDrawUsage,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Lens } from './lens.js';
import { Glow } from './glow.js';
import { swing, inkOf, rails, paintCord, through, holesOf, step } from './print.js';
import { SHEETS } from './compose.js';
import clip from 'polygon-clipping';
import { crossings } from './band.js';

const RADIAL = 20;
const WHITE = new Color('#fff');
const MAXPTS = 1600;
const FOV = 26;
const SQUASH = 0.84; // cords are pressed a little flat, and pack by the same amount

/* A braided sleeve: strands crossing over and under, each one spun from fibres.
   Red and green hold the slope, alpha the height. */
function braid() {
  const N = 256, h = new Float32Array(N * N);
  const yarn = (across, along) => { const q = across * 4 + along * 0.9, f = Math.abs(((q % 1) + 1) % 1 - 0.5) * 2; return Math.sqrt(1 - f * f * 0.96); };
  const tone = (a, b) => { const i = Math.floor(a), j = Math.floor(b), q = Math.sin((((i + j) % 4 + 4) % 4) * 12.9 + (((i - j) % 4 + 4) % 4) * 78.2) * 43758.5; return 0.86 + 0.14 * (q - Math.floor(q)); };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, a = (u + v) * 2, b = (u - v) * 2 + 4;
    const fa = Math.abs((a % 1) - 0.5) * 2, fb = Math.abs((b % 1) - 0.5) * 2, over = (Math.floor(a) + Math.floor(b)) % 2 === 0;
    const sa = Math.pow(1 - fa * fa, 0.75) * (0.45 + 0.55 * Math.sin((b % 1) * Math.PI)), sb = Math.pow(1 - fb * fb, 0.75) * (0.45 + 0.55 * Math.sin((a % 1) * Math.PI));
    const A = over ? sa : sa * 0.45, Bb = over ? sb * 0.45 : sb, top = A > Bb;
    const f = top ? yarn(a % 1, b % 1) : yarn(b % 1, a % 1);
    h[y * N + x] = Math.max(A, Bb) * (0.66 + 0.34 * f) * (top ? tone(a, b) : tone(b + 1, a));
  }
  const d = new Uint8Array(N * N * 4), at = (a, b) => h[((b + N) % N) * N + ((a + N) % N)];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const dx = (at(i - 1, j) - at(i + 1, j)) * 11, dy = (at(i, j - 1) - at(i, j + 1)) * 8, L = Math.hypot(dx, dy, 1), k = (j * N + i) * 4;
    d[k] = (dx / L * 0.5 + 0.5) * 255; d[k + 1] = (dy / L * 0.5 + 0.5) * 255; d[k + 2] = (1 / L * 0.5 + 0.5) * 255; d[k + 3] = Math.min(1, at(i, j)) * 255;
  }
  const t = new DataTexture(d, N, N); t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.needsUpdate = true;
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
  /* nothing reaches the edge of the sheet, or the edge would show */
  fade(c) {
    if (!this.mask) { const m = (this.mask = document.createElement('canvas')), x = m.getContext('2d'); m.width = m.height = 64; const d = x.createImageData(64, 64), e = (v) => { const u = Math.min(1, Math.min(v, 63 - v) / 14); return u * u * (3 - 2 * u); }; for (let i = 0; i < 4096; i++) d.data[i * 4 + 3] = 255 * e(i % 64) * e(i >> 6); x.putImageData(d, 0, 0); }
    const x = c.getContext('2d'); x.globalCompositeOperation = 'destination-in'; x.drawImage(this.mask, 0, 0, c.width, c.height); return c;
  }
  /* writes level `from` back up to level `to`, leaving the result there */
  up(from, to) {
    for (let i = from - 1; i >= to; i--) { const x = this.x[i], s = this.c[i].width; x.globalCompositeOperation = 'copy'; x.drawImage(this.c[i + 1], 0, 0, s, s); }
    return this.c[to];
  }
}

/* Beech, cut across: rings round a heart that is never quite in the middle, pores
   on the end, long grain down the side. No two pegs are alike. */
const WOOD = `
float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1., 0.)), f.x), mix(h1(i + vec2(0., 1.)), h1(i + 1.), f.x), f.y); }
vec3 wood(vec3 q, vec2 id) {
  float s = h1(id), a = s * 6.283; vec2 heart = vec2(cos(a), sin(a)) * (.5 + 1.3 * h1(id + 7.));
  vec2 p = q.xy - heart; float r = length(p) + .16 * n2(p * 2.1 + s * 40.) + .02 * n2(p * 14.);
  float ring = fract(r * (3.4 + 2.6 * h1(id + 3.)) + .5 * n2(vec2(r * 3., s))); ring = mix(smoothstep(0., .75, ring) * (1. - smoothstep(.88, 1., ring)), .45, smoothstep(.12, .5, fwidth(r) * 5.));
  float pore = smoothstep(.62, .95, n2(q.xy * 30. + s * 90.));
  float end = 1. - .09 * ring - .09 * pore;
  float side = 1. - .13 * n2(vec2(atan(q.y, q.x) * 9. + s * 30., q.z * 1.2)) - .1 * n2(vec2(atan(q.y, q.x) * 34., q.z * 2.5 + s * 9.));
  float v = mix(side * smoothstep(-.12, .22, q.z), end, step(.86, q.z)) * (.95 + .13 * s);
  return vec3(pow(v, .8), v, pow(v, 1.3)); // darker wood is redder
}`;

/* Light on something that stands on the board. A side facing a tube is lit by it, the
   top is above the tubes and gets next to nothing. By day the white board throws light
   back up at the sides. */
const LAMPLIGHT = `
  vec3 out3 = normalize(vN); float up3 = clamp(out3.z, 0., 1.);
  vec3 side = texture2D(uGlow, (vB.xy + out3.xy * 9.) / uArea.z + .5).rgb * uStop;
  float high = exp(-pow(max(0., vB.z - uArea.x) / uArea.x, 2.) * 1.6);
  vec3 over3 = (texture2D(uGlow, (vB.xy + vec2(26., 0.)) / uArea.z + .5).rgb + texture2D(uGlow, (vB.xy + vec2(-13., 22.5)) / uArea.z + .5).rgb + texture2D(uGlow, (vB.xy - vec2(13., 22.5)) / uArea.z + .5).rgb) / 3. * uStop;
  totalEmissiveRadiance += diffuseColor.rgb * uLit * mix(side * 1.15 * high, over3 * .2, pow(up3, 6.));
  totalEmissiveRadiance += diffuseColor.rgb * uDay * (1. - uLit) * (1. - up3) * .3 * smoothstep(-2., 9., vB.z) * (1. - .55 * smoothstep(4., 60., vB.z));
  diffuseColor.rgb *= 1. - .9 * uLit;`;

const CAP = new SphereGeometry(1, 18, 12);
class Tube {
  constructor(mat) {
    this.g = new BufferGeometry();
    const V = MAXPTS * (RADIAL + 1);
    for (const [n, k] of [['position', 3], ['normal', 3], ['uv', 2], ['dim', 1]]) { const a = new BufferAttribute(new Float32Array(V * k), k); a.setUsage(DynamicDrawUsage); this.g.setAttribute(n, a); }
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
  write(P, n, rad, off, closed, part, squash = SQUASH, bends) {
    n = Math.min(n, MAXPTS - 1);
    const pos = this.g.attributes.position.array, nor = this.g.attributes.normal.array, uv = this.g.attributes.uv.array, dim = this.g.attributes.dim.array;
    const last = closed ? n : n - 1;
    let L = 0;
    for (let i = 1; i <= last; i++) { const a = (i - 1) * 3, b = (i % n) * 3; L += Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1]); }
    const rep = Math.max(1, Math.round(L / (rad * 8))) / L;
    let run = 0, v = 0, far = 0, all = 0; const step3 = (c, w) => Math.hypot(P[c] - P[w], P[c + 1] - P[w + 1], P[c + 2] - P[w + 2]);
    if (bends) for (let i = 1; i < n; i++) all += step3(i * 3, i * 3 - 3);
    for (let i = 0; i <= last; i++) {
      const c = (i % n) * 3, a = (closed ? (i - 1 + n) % n : Math.max(0, i - 1)) * 3, b = (closed ? (i + 1) % n : Math.min(n - 1, i + 1)) * 3;
      if (i) { const w = ((i - 1) % n) * 3; run += Math.hypot(P[c] - P[w], P[c + 1] - P[w + 1]); }
      let dark = 0; if (bends) { if (i) far += step3(c, c - 3); const u = Math.max(0, Math.min(1, (Math.min(far, all - far) / (rad * 2) - 0.75) / 0.9)); dark = 1 - u * u * (3 - 2 * u); } // no light at the electrodes
      let tx = P[b] - P[a], ty = P[b + 1] - P[a + 1]; const l = Math.hypot(tx, ty) || 1;
      let nx = -ty / l, ny = tx / l, ux = 0, uy = 0, uz = 1;
      if (bends) { // glass turns down through the board, so its ring has to turn with it
        const tz = P[b + 2] - P[a + 2], q = Math.hypot(l, tz); if (l < q * 0.05) { nx = bends[0]; ny = bends[1]; if (i > n / 2) { nx = bends[2]; ny = bends[3]; } }
        ux = -tz / q * ny; uy = tz / q * nx; uz = (tx * ny - ty * nx) / q;
      }
      for (let j = 0; j <= RADIAL; j++) {
        const f = (j / RADIAL) * Math.PI * 2, cs = Math.cos(f), sn = Math.sin(f), o = v * 3;
        nor[o] = nx * cs + ux * sn; nor[o + 1] = ny * cs + uy * sn; nor[o + 2] = uz * sn;
        pos[o] = P[c] + nx * (off + cs * rad) + ux * sn * rad * squash; pos[o + 1] = P[c + 1] + ny * (off + cs * rad) + uy * sn * rad * squash; pos[o + 2] = P[c + 2] + uz * sn * rad * squash;
        uv[v * 2] = (j / RADIAL) * 2; uv[v * 2 + 1] = run * rep * 2; dim[v] = dark;
        v++;
      }
    }
    for (const k of ['position', 'normal', 'uv', 'dim']) { const a = this.g.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, v * a.itemSize); a.needsUpdate = true; }
    const end = Math.max(0, Math.floor(last * part));
    this.g.setDrawRange(0, end * RADIAL * 6);
    // a loose end is round
    const open = (!closed || part < 1) && end > 0;
    [0, end].forEach((i, k) => {
      const c = this.caps[k], q = i * (RADIAL + 1) * 3, h = q + (RADIAL / 2) * 3; c.visible = open && !bends; if (!c.visible) return;
      c.position.set((pos[q] + pos[h]) / 2, (pos[q + 1] + pos[h + 1]) / 2, (pos[q + 2] + pos[h + 2]) / 2); c.scale.set(rad, rad, rad * squash);
    });
  }
}

export class Stage {
  constructor(canvas) {
    this.r = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = PCFShadowMap; this.r.shadowMap.autoUpdate = false;
    this.lens = new Lens(this.r);
    this.scene = new Scene();
    this.cam = new PerspectiveCamera(FOV, 1, 10, 20000);
    const pm = new PMREMGenerator(this.r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture;
    this.root = new Group(); this.scene.add(this.root);
    this.key = new DirectionalLight(0xffffff, 2.1); this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048); this.key.shadow.radius = 5; this.key.shadow.bias = -0.00025; this.key.shadow.normalBias = 0.12;
    this.hemi = new HemisphereLight(0xffffff, 0xffffff, 0.5);
    this.root.add(this.key, this.key.target, this.hemi);
    this.uLit = { value: 0 }; this.uGlow = { value: null }; this.uArea = { value: new Vector3(26, 0, 1000) }; this.uDay = { value: new Color('#fff') }; this.uStop = { value: 1 };
    this.braid = braid();

    this.pyr = new Pyramid(256, 6);
    this.map = document.createElement('canvas'); this.map.width = this.map.height = 1024;
    this.mapTex = new CanvasTexture(this.map); this.mapTex.colorSpace = SRGBColorSpace;
    this.light = new Glow(this.r); Object.assign(this, { uGlow: this.light.texture });

    const flat = new PlaneGeometry(1, 1);
    this.floor = new Mesh(flat, new ShaderMaterial({ uniforms: { map: { value: this.mapTex }, glow: this.uGlow, lit: this.uLit, stop: this.uStop }, transparent: true,
      vertexShader: 'varying vec2 q; void main() { q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying vec2 q; uniform sampler2D map, glow; uniform float lit, stop;\nvoid main() { gl_FragColor = vec4(texture2D(map, q).rgb + texture2D(glow, q).rgb * lit * .28 * stop, 1.);\n#include <colorspace_fragment>\n}' }));
    this.shade = new Mesh(flat, new ShadowMaterial({ opacity: 0.2 })); this.shade.receiveShadow = true;
    this.floor.renderOrder = -2; this.shade.renderOrder = -1;
    this.root.add(this.floor, this.shade);
    this.hardware();

    this.pegMat = new MeshStandardMaterial({ roughness: 0.62, shadowSide: DoubleSide });
    this.pegMat.onBeforeCompile = (s) => {
      s.uniforms.uLit = this.uLit; s.uniforms.uGlow = this.uGlow; s.uniforms.uArea = this.uArea; s.uniforms.uDay = this.uDay; s.uniforms.uStop = this.uStop;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vB; varying vec3 vL; varying vec3 vN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = (instanceMatrix * vec4(position, 1.)).xyz; vL = position; vN = normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vB; varying vec3 vL; varying vec3 vN; uniform float uLit; uniform sampler2D uGlow; uniform vec3 uArea; uniform vec3 uDay; uniform float uStop;' + WOOD)
        .replace('#include <color_fragment>', '#include <color_fragment>\nvec3 grain = wood(vL, floor(vB.xy / 50. + .5)); diffuseColor.rgb *= grain;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = roughnessFactor + (1. - grain.g) * .4;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${LAMPLIGHT}`);
    };
    const p = [[0, 1], [0.8, 1], [0.88, 0.992], [0.95, 0.965], [0.99, 0.92], [1, 0.87], [1, 0]].map(([x, y]) => new Vector2(x, y)).reverse();
    this.pegGeo = new LatheGeometry(p, 72); this.pegGeo.rotateX(Math.PI / 2);
    this.pegs = null; this.tubes = []; this.slabs = [];
    this.ray = new Raycaster();
    this.P = new Float32Array(MAXPTS * 3);
    this.view = { cx: 0, cy: 0, k: 1, ox: 0, oy: 0, w: 100, h: 100 };
    this.tilt = [0, 0]; this.rise = 1; this.lit = 0; this.mem = new Map(); this.sig = '';
  }

  cordMat() {
    const m = new MeshPhysicalMaterial({ roughness: 0.72, normalMap: this.braid, sheen: 0.6, sheenRoughness: 0.5, specularIntensity: 0.45, shadowSide: DoubleSide });
    m.normalScale.set(1.1, 1.1);
    m.uPulse = { value: 0 }; m.uOn = { value: 1 }; m.uClear = { value: 0 }; m.uGain = { value: 2.7 }; m.uFat = { value: 0 };
    m.onBeforeCompile = (s) => {
      s.uniforms.uLit = this.uLit; s.uniforms.uDay = this.uDay; s.uniforms.uPulse = m.uPulse; s.uniforms.uOn = m.uOn; s.uniforms.uClear = m.uClear; s.uniforms.uGain = m.uGain; s.uniforms.uFat = m.uFat;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float dim; varying float vDim; varying vec3 vB; varying vec3 vN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = position; vN = normal; vDim = dim;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLit; uniform float uPulse; uniform float uOn; uniform float uClear; uniform float uGain; uniform float uFat; uniform vec3 uDay; varying float vDim; varying vec3 vB; varying vec3 vN;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec4 weave = texture2D(normalMap, vNormalMapUv); float deep = weave.a;
          diffuseColor.rgb *= mix((.5 + .62 * smoothstep(0., .95, deep)), 1., uLit);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          float edge = dot(nonPerturbedNormal, normalize(vViewPosition));
          if (uLit < .5 && edge < .3 * (1. - deep)) discard; // the outline is bumpy, as the braid is
          normal = normalize(mix(normal, nonPerturbedNormal, uLit));`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float facing = clamp(dot(nonPerturbedNormal, normalize(vViewPosition)), 0., 1.);
          vec3 hue = diffuseColor.rgb;
          // clear glass is bright in the middle, coated glass is the same all across
          vec3 neon = hue * (.3 * hue + .7) * mix(.3 + .95 * facing * facing, .22 + 1.02 * facing * facing, uClear) * uGain * mix(1.25, 1.1, uClear) + hue * .12;
          // a wide tube: deep colour at the edge, the discharge a hot line down the middle
          neon = mix(neon, hue * (.5 * hue + .5) * mix(.36 + .6 * facing * facing + pow(facing, 9.), .2 + .5 * facing * facing + 1.5 * pow(facing, 9.), uClear) * uGain + hue * .06, uFat * .85);
          float line = pow(1. - facing, 4.) * .03;
          totalEmissiveRadiance += (neon * (.012 + .988 * uOn * (1. - .97 * vDim)) * (1. + .5 * uPulse) + line * (.15 + .85 * uOn)) * uLit;
          totalEmissiveRadiance += hue * uDay * (1. - uLit) * (1. - clamp(vN.z, -1., 1.)) * .16 * smoothstep(-2., 14., vB.z);
          diffuseColor.rgb *= 1. - .96 * uLit;`);
    };
    return m;
  }

  /* What holds a sign up: black sleeves where a tube ends and goes through the board,
     and glass posts with a turn of wire round the tube. All in tube widths. */
  hardware() {
    const glass = `\n${LAMPLIGHT}`, dress = (m, k = '') => { m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uStop: this.uStop, uLit: this.uLit, uGlow: this.uGlow, uArea: this.uArea, uDay: this.uDay });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vB; varying vec3 vN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = (instanceMatrix * vec4(position, 1.)).xyz; vN = normalize(mat3(instanceMatrix) * normal);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vB; varying vec3 vN; uniform float uLit; uniform sampler2D uGlow; uniform vec3 uArea; uniform vec3 uDay; uniform float uStop;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + glass + k); }; return m; };
    const lot = (g, m) => { const q = new InstancedMesh(g, m, 160); q.frustumCulled = false; q.count = 0; q.castShadow = true; this.root.add(q); return q; };
    const sleeve = new LatheGeometry([[0, 1], [0.5, 1], [0.56, 0.96], [0.58, 0.9], [0.58, 0.12], [0.72, 0.06], [0.74, 0]].reverse().map(([x, y]) => new Vector2(x, y)), 28); sleeve.rotateX(Math.PI / 2);
    this.boots = lot(sleeve, dress(new MeshStandardMaterial({ color: '#1b1c1e', roughness: 0.55, side: DoubleSide })));
    const post = new CylinderGeometry(0.17, 0.24, 1, 14); post.rotateX(Math.PI / 2); post.translate(0, 0, 0.5);
    this.posts = lot(post, dress(new MeshStandardMaterial({ color: '#dfe6ea', roughness: 0.15 }), '\ntotalEmissiveRadiance += side * uLit * .06;'));
    const join = new LatheGeometry([[0.5, -0.62], [0.545, -0.6], [0.555, -0.55], [0.555, -0.28], [0.525, -0.22], [0.525, 0.22], [0.555, 0.28], [0.555, 0.55], [0.545, 0.6], [0.5, 0.62]].map(([x, y]) => new Vector2(x, y)), 32); join.rotateZ(Math.PI / 2);
    this.joins = lot(join, dress(new MeshStandardMaterial({ color: '#c9ccd0', roughness: 0.34, metalness: 0.85, side: DoubleSide })));
    const wire = new TorusGeometry(0.535, 0.045, 8, 28); wire.rotateY(Math.PI / 2);
    this.wires = lot(wire, dress(new MeshStandardMaterial({ color: '#3a3330', roughness: 0.4, metalness: 0.6 })));
  }

  resize(w, h, dpr) { this.r.setPixelRatio(dpr); this.r.setSize(w, h, false); this.lens.size(Math.round(w * dpr), Math.round(h * dpr)); this.view.w = w; this.view.h = h; }

  /* A wall behind it: the camera picture, or a photo. The board stands on that. */
  hang(wall) {
    this.wall = wall; this.sig = ''; this.risen = -1; this.lens.n = 0;
    if (!wall) { for (const m of [this.back, this.near, this.sheet]) if (m) { m.visible = false; } this.feed?.dispose(); this.feed = null; this.floor.visible = true; this.root.position.set(0, 0, 0); this.cam.quaternion.set(0, 0, 0, 1); this.hemi.color.set('#fff'); this.key.color.set('#fff'); if (this.pegs) this.pegs.visible = true; return; }
    if (!this.back) {
      const u = (this.wallU = { t: { value: null }, map: { value: this.mapTex }, glow: this.uGlow, part: { value: new Vector2(1, 1) }, px: { value: new Vector2(1, 1) }, lit: this.uLit, avg: { value: 0.3 }, dim: { value: 0.06 } });
      const look = `uniform sampler2D t, map, glow; uniform vec2 part, px; uniform float lit, avg, dim;
        vec3 wall(vec3 ground, vec3 light, vec2 from) {
          vec3 c = texture2D(t, (gl_FragCoord.xy / px - .5) * part + .5).rgb; c = mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c));
          vec3 paint = mix(vec3(dot(c, vec3(.3333))), c, .6) / max(.1, avg) * .5; // the wall's own colour, without the light that was on it
          // bricks and plaster stand out a little: light from the side catches one edge of them and misses the other
          vec2 at = (gl_FragCoord.xy / px - .5) * part + .5, st = 2.5 / px; const vec3 Y = vec3(.3, .6, .1);
          vec2 slope = vec2(dot(texture2D(t, at + vec2(st.x, 0.)).rgb - texture2D(t, at - vec2(st.x, 0.)).rgb, Y), dot(texture2D(t, at + vec2(0., st.y)).rgb - texture2D(t, at - vec2(0., st.y)).rgb, Y));
          float relief = clamp(1. - dot(slope, from) * 2.6, .35, 1.9);
          return c * mix(ground, vec3(.8, .92, 1.25) * dim, lit) + min(paint, vec3(1.)) * light * relief * lit * 1.5; }`;
      this.back = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ uniforms: u, depthTest: false, depthWrite: false, vertexShader: 'void main() { gl_Position = vec4(position.xy, 1., 1.); }', fragmentShader: look + 'void main() { gl_FragColor = vec4(wall(vec3(1. - lit), vec3(0.), vec2(0.)), 1.); }' }));
      this.near = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, vertexShader: 'varying vec2 q; void main() { q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: look + `varying vec2 q; void main() { vec2 e = smoothstep(vec2(0.), vec2(.16), q) * smoothstep(vec2(0.), vec2(.16), 1. - q); vec3 l = texture2D(glow, q).rgb; const vec3 Y = vec3(.33);
          vec2 g = vec2(dot(texture2D(glow, q + vec2(.012, 0.)).rgb - texture2D(glow, q - vec2(.012, 0.)).rgb, Y), dot(texture2D(glow, q + vec2(0., .012)).rgb - texture2D(glow, q - vec2(0., .012)).rgb, Y)); g /= length(g) + .02 * dot(l, Y) + 1e-4;
          gl_FragColor = vec4(wall(mix(vec3(1. - lit), texture2D(map, q).rgb, e.x * e.y), l, g), 1.); }` }));
      this.sheet = new Mesh(new PlaneGeometry(1, 1), new MeshStandardMaterial({ roughness: 0.95, transparent: true, color: '#e6e6e6' })); this.sheet.castShadow = true;
      this.back.frustumCulled = false; this.back.renderOrder = -9; this.near.renderOrder = -2; this.scene.add(this.back); this.root.add(this.near, this.sheet);
    }
    this.feed = wall.photo ? new CanvasTexture(wall.src) : new VideoTexture(wall.src); this.feed.colorSpace = NoColorSpace; this.feed.generateMipmaps = false; this.feed.minFilter = LinearFilter; this.feed.needsUpdate = true; this.wallU.t.value = this.feed;
    this.back.visible = this.near.visible = true; this.floor.visible = false;
  }
  /* the print, as a sheet of paper on that wall */
  paper(cv, w, h) { const m = this.sheet.material; m.map?.dispose(); m.map = new CanvasTexture(cv); m.map.colorSpace = SRGBColorSpace; m.map.anisotropy = 8; m.needsUpdate = true; this.sheet.scale.set(w, h, 1); }

  /* camera: matches the flat print pixel for pixel when tilt and rise are 0 */
  aim() {
    if (this.wall) return this.stand();
    const v = this.view, D = v.h / v.k / 2 / Math.tan((FOV * Math.PI) / 360); this.cam.fov = FOV; this.D = 0;
    this.cam.aspect = v.w / v.h; this.cam.near = D * 0.2; this.cam.far = D * 6;
    this.cam.position.set(0, 0, D * (1 + 0.1 * Math.min(1, Math.abs(this.tilt[0]) * 2)));
    this.cam.setViewOffset(v.w, v.h, v.w / 2 - v.ox, v.h / 2 - v.oy, v.w, v.h);
    this.cam.updateProjectionMatrix();
    this.root.rotation.set(-this.tilt[0], this.tilt[2] || 0, 0); // lean the top away, turn with the hand
    this.root.rotateZ(this.tilt[1]);
    const at = this.tilt.join(); if (at !== this.stood) { this.stood = at; this.r.shadowMap.needsUpdate = this.lit < 0.99; } // the light turns with the board
    this.root.updateMatrixWorld(true); this.cam.updateMatrixWorld(true);
  }

  /* the camera is where the phone is, and the board where it was hung */
  stand() {
    const W = this.wall, v = this.view, A = W.at, { fov, part } = W.lens(v.w, v.h), D = (this.D = Math.hypot(...A.p));
    this.cam.clearViewOffset(); this.cam.fov = fov; this.cam.aspect = v.w / v.h; this.cam.near = D * 0.08; this.cam.far = D * 8; this.cam.position.set(0, 0, 0); this.cam.quaternion.set(...W.q); this.cam.updateProjectionMatrix();
    this.root.position.set(...A.p); this.root.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(...A.right), new Vector3(...A.up), new Vector3(...A.n)));
    const at = [A.p, A.n].join(); if (at !== this.stood) { this.stood = at; this.r.shadowMap.needsUpdate = this.lit < 0.99; }
    this.root.updateMatrixWorld(true); this.cam.updateMatrixWorld(true);
    this.wallU.part.value.set(...part); this.wallU.px.value.set(this.lens.w, this.lens.h); this.wallU.avg.value = (W.room[0] + W.room[1] + W.room[2]) / 3;
    // the same light as the room: as strong, and a little of its colour
    const c = W.room, l = Math.max(0.001, (c[0] + c[1] + c[2]) / 3), day = 1 - this.lit; this.k = Math.max(0.45, Math.min(1.25, 0.5 + l * 1.5));
    this.key.color.setRGB(c[0] / l, c[1] / l, c[2] / l).lerp(WHITE, 0.6); this.hemi.color.copy(this.key.color);
    this.key.intensity = 1.65 * day * this.k; this.hemi.intensity = 0.4 * day * this.k + 0.008; this.scene.environmentIntensity = 0.33 * day * this.k + 0.012;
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

  /* Heights. The board is a height field. Each cord is laid on what is already
     there, touching but never entering it, then eased so it climbs and falls the
     way a stretched cord would. Later cords go on top, and so does the later half
     of a cord that crosses itself. */
  stack(all, pegs) {
    const items = all.filter((i) => !i.ghost), sig = items.map(sigOf).join() + '|' + pegs.length;
    if (sig !== this.sig || items.some((i) => !this.mem.has(i.c))) { // a copy has the same shape but cords of its own
      this.sig = sig; const was = this.mem; this.mem = new Map();
      this.max = this.lay(items, pegs); this.maxG = 0; for (const it of items) it.gap = it.n ? this.seam(it, items) : null;
      for (const it of items) { const { X, Y, Z, A, D, T, n, th, z, gap } = it; this.mem.set(it.c, { X, Y, Z, A, D, T, n, th, z, gap }); }
      for (const it of all) if (it.ghost && was.has(it.c)) this.mem.set(it.c, was.get(it.c));
    }
    if (this.lit > 0.4 && !this.maxG) {
      const Zs = items.map((it) => it.Z), zs = items.map((it) => it.z); this.maxG = this.lay(items, pegs, true);
      items.forEach((it, i) => { const m = this.mem.get(it.c); m.G = it.Z; it.Z = Zs[i]; it.z = zs[i]; });
    }
    for (const it of all) { it.G = it.gap = undefined; Object.assign(it, this.mem.get(it.c) || { z: 3 }); }
    return this.max;
  }

  /* Where a tube starts and ends: on a straight stretch, next to a peg, low down,
     and clear of every other tube. */
  seam(it, items) {
    if (it.closed === false || it.c.style === 'solid') return null;
    const w = it.c.w, best = { y: -1e9 }; let run = 0;
    for (const s of it.segs) {
      const L = s.t === 'A' ? Math.abs(s.da) * s.r : s.L;
      if (s.t !== 'A' && s.t !== 'P' && L > w * 3.4) for (const u of [Math.min(L / 2, w * 2.1), Math.max(L / 2, L - w * 2.1)]) {
        const x = s.x0 + (s.x1 - s.x0) * u / L, y = s.y0 + (s.y1 - s.y0) * u / L; if (y < best.y + 1) continue;
        let free = true;
        for (const o of items) { for (let i = 0; i < o.n && free; i += 2) { const d = Math.hypot(o.X[i] - x, o.Y[i] - y); if (d < (w + o.c.w) / 2 + w && (o !== it || Math.min(Math.abs(o.A[i] - run - u), it.T - Math.abs(o.A[i] - run - u)) > w * 3)) free = false; } if (!free) break; }
        if (free) { best.y = y; best.s = run + u; }
      }
      run += L;
    }
    return best.s ?? null;
  }

  /* The same tube, opened at s: both ends turn a quarter circle and go down. */
  open(P, n, it, gap, g) {
    const A = it.A, T = it.T, w = it.c.w, k = it.c.style === 'inline' ? rails(w).w : w, r = k * 0.62, half = (k * 0.68 + r) * g, out = [];
    const at = (s) => { s = ((s % T) + T) % T; let i = 0, j = n - 1; while (i < j) { const m = (i + j + 1) >> 1; if (A[m] <= s) i = m; else j = m - 1; } const q = (i + 1) % n, f = Math.min(1, (s - A[i]) / Math.max(1e-6, (q ? A[q] : T) - A[i])); return [0, 1, 2].map((e) => P[i * 3 + e] + (P[q * 3 + e] - P[i * 3 + e]) * f); };
    const a = at(gap + half), a2 = at(gap + half + 2), b = at(gap - half), b2 = at(gap - half - 2);
    const dir = (p, q) => { const l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [(p[0] - q[0]) / l, (p[1] - q[1]) / l]; }, u = dir(a, a2), v = dir(b, b2);
    const turn = (p, d) => { const L = []; for (let i = 1; i <= 7; i++) { const f = (i / 7) * Math.PI / 2; L.push([p[0] + d[0] * r * Math.sin(f), p[1] + d[1] * r * Math.sin(f), p[2] - r * (1 - Math.cos(f)) * g]); } const e = L[6]; L.push([e[0], e[1], Math.min(e[2] - 0.5, e[2] * (1 - g))]); return L; };
    out.push(...turn(a, u).reverse(), a); for (let i = 0, s0 = gap + half, m = A.findIndex((q) => q > ((s0 % T) + T) % T); i < n; i++) { const j = ((m < 0 ? 0 : m) + i) % n, s = (((A[j] - s0) % T) + T) % T; if (s > 1 && s < T - half * 2 - 1) out.push([P[j * 3], P[j * 3 + 1], P[j * 3 + 2]]); } out.push(b, ...turn(b, v));
    const e = out[0], f = out[out.length - 1];
    return { P: Float32Array.from(out.flat()), n: out.length, bends: [u[1], -u[0], -v[1], v[0]], ends: [[e[0], e[1], a[2] - r, u[1], -u[0]], [f[0], f[1], b[2] - r, -v[1], v[0]]], k };
  }

  lay(items, pegs, glass) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const g of pegs) { x0 = Math.min(x0, g.x); y0 = Math.min(y0, g.y); x1 = Math.max(x1, g.x); y1 = Math.max(y1, g.y); }
    const C = 5, M = 130; x0 -= M; y0 -= M; const W = Math.ceil((x1 - x0 + M) / C), Hh = Math.ceil((y1 - y0 + M) / C);
    const F = this.field && this.field.length === W * Hh ? this.field.fill(3) : (this.field = new Float32Array(W * Hh).fill(3));
    let max = 0, floor = 0;
    for (const it of items) {
      if (it.c.style === 'solid' && it.closed !== false) {
        it.th = 15; it.z = floor || max ? max + 0.5 : 2;
        if (it.c.neg) { it.z = max; continue; }
        max = floor = it.z + it.th; for (let i = 0; i < F.length; i++) F[i] = Math.max(F[i], max + 0.5);
        continue;
      }
      const c = it.c, flat = c.style === 'inline', R = (c.style === 'solid' ? 6 : c.w) / 2, rz = (flat ? rails(c.w).w / 2 : R) * SQUASH;
      this.trail(it);
      const n = it.n, X = it.X, Y = it.Y, Z = (it.Z = new Float32Array(n)), k = Math.ceil(R / C), loop = it.closed !== false;
      const base = glass ? 3 + Math.min(c.w * 1.25, 14 + c.w * 0.55) : 3 + rz;
      const cell = (x, y) => { const a = Math.round((x - x0) / C), b = Math.round((y - y0) / C); return a < 0 || b < 0 || a >= W || b >= Hh ? -1 : b * W + a; };
      const lift = (d) => (flat ? rz : rz * Math.sqrt(Math.max(0, 1 - (d / (R + 2)) ** 2)));
      for (let i = 0; i < n; i++) {
        let z = base;
        for (let b = -k; b <= k; b++) for (let a = -k; a <= k; a++) {
          const d = Math.hypot(a, b) * C; if (d > R + 1) continue;
          const q = cell(X[i] + a * C, Y[i] + b * C); if (q >= 0) z = Math.max(z, F[q] + lift(d));
        }
        Z[i] = z;
      }
      ease(Z, it.D, loop, glass ? 0.12 : 0.5);
      // where it crosses itself, the later pass climbs over the earlier one
      const gap = R * 3;
      for (let pass = 0; pass < 2; pass++) {
        let hit = false;
        for (let i = 0; i < n; i += 2) for (let j = 0; j < i; j += 2) {
          const along = it.A[i] - it.A[j]; if (along < gap || (loop && it.T - along < gap)) continue;
          const d = Math.hypot(X[i] - X[j], Y[i] - Y[j]); if (d > R * 2 + 1) continue;
          const need = Z[j] + 2 * lift(d / 2);
          if (Z[i] < need) { Z[i] = need; if (i + 1 < n) Z[i + 1] = Math.max(Z[i + 1], need); hit = true; }
        }
        if (!hit) break; ease(Z, it.D, loop, glass ? 0.12 : 0.5);
      }
      for (let i = 0; i < n; i++) {
        max = Math.max(max, Z[i] + rz);
        for (let b = -k; b <= k; b++) for (let a = -k; a <= k; a++) {
          const d = Math.hypot(a, b) * C; if (d > R + 1) continue;
          const q = cell(X[i] + a * C, Y[i] + b * C); if (q >= 0) F[q] = Math.max(F[q], Z[i] + lift(d));
        }
      }
      it.z = Z[0];
    }
    return max;
  }

  /* The centreline of a cord as points, with the running length. */
  trail(it) {
    const X = [], Y = [], A = [], D = []; let T = 0;
    const put = (x, y) => { const n = X.length; if (n >= MAXPTS - 2) return; if (n) { const d = Math.hypot(x - X[n - 1], y - Y[n - 1]); T += d; D.push(d); } X.push(x); Y.push(y); A.push(T); };
    walk(it, put, false);
    const n = X.length; if (n) { const d = Math.hypot(X[0] - X[n - 1], Y[0] - Y[n - 1]); D.push(d); if (it.closed !== false) T += d; }
    Object.assign(it, { X, Y, A, D, T, n });
  }

  high(it, i) { const a = it.Z ? it.Z[Math.min(i, it.Z.length - 1)] : it.z, g = this.glass; return g && it.G ? a + (it.G[Math.min(i, it.G.length - 1)] - a) * g : a; }

  sample(it) {
    const P = this.P, v = this.view, up = this.rise; let n = 0;
    walk(it, (x, y) => { if (n < MAXPTS - 2) { P[n * 3] = x - v.cx; P[n * 3 + 1] = v.cy - y; P[n * 3 + 2] = this.high(it, n) * up; n++; } }, true);
    return n;
  }

  set({ items, pegs, sheet, hot }) {
    const S = SHEETS[sheet], v = this.view, up = this.rise, lit = this.lit;
    const shown = items.filter((i) => !i.c.hide && i.segs.length);
    { const q = Math.max(0, Math.min(1, (lit - 0.45) / 0.35)); this.glass = q * q * (3 - 2 * q); }
    const low = this.stack(shown, pegs), top = low + (Math.max(low, this.maxG || 0) - low) * this.glass; this.top = top;
    this.high26 = Math.max(26, (this.tall ?? low) + 4) * (1 - this.glass) + Math.max(26, (this.maxG || 0) + 5) * this.glass;
    const paper = new Color(this.wall ? '#fff' : S.paper); if (paper.r + paper.g + paper.b < 0.02) paper.lerp(new Color('#191a1c'), up * (1 - lit)); // black board, not a hole
    const night = this.wall ? new Color('#000') : paper.clone().lerp(new Color('#050607'), 0.998);
    const ground = paper.clone().lerp(night, lit);
    this.scene.background = this.wall ? null : ground;

    // pegs
    const lines = shown.some((i) => i.c.style !== 'solid') || !shown.length;
    let wide = 0; for (const i of shown) if (i.c.style !== 'solid') wide = Math.max(wide, i.c.w);
    if (!this.pegs || this.pegs.count < pegs.length) {
      if (this.pegs) this.root.remove(this.pegs);
      this.pegs = new InstancedMesh(this.pegGeo, this.pegMat, pegs.length + 40);
      this.pegs.castShadow = this.pegs.receiveShadow = true; this.pegs.frustumCulled = false; this.root.add(this.pegs);
    }
    // a peg that a slab covers is not there: nothing may glint through
    const cuts = shown.map((it, i) => (it.c.neg && it.closed !== false && (it.part ?? 1) > 0.5 ? { i, poly: this.polygon(it) } : null)).filter((q) => q && q.poly.length > 3);
    const slabs = shown.map((it, i) => (it.c.style === 'solid' && !it.c.neg && it.closed !== false && (it.part ?? 1) > 0.9 ? { i, poly: this.polygon(it) } : null)).filter(Boolean);
    const under = (g) => !lines && slabs.some((q) => within(q.poly, g.x - v.cx, v.cy - g.y) && !cuts.some((k) => k.i > q.i && within(k.poly, g.x - v.cx, v.cy - g.y)));
    const M = new Matrix4(), base = new Color(S.peg), hc = new Color(S.inks[0]);
    this.pegMat.color.set('#fff');
    this.feet = [];
    const left = Math.min(...pegs.map((g) => g.x)), wideX = Math.max(1, Math.max(...pegs.map((g) => g.x)) - left);
    for (let i = 0; i < this.pegs.instanceMatrix.count; i++) {
      const g = pegs[i], r = g && !g.off && !under(g) ? Math.max(8, Math.min(g.r * 0.74, g.r - wide / 2 - 0.25)) : 0;
      // standing up, a wave runs through the pegs from left to right
      const wave = up < 1 && g ? Math.min(1, (1 - up) * 4) * Math.exp(-(((up * 1.5 - 0.2 - (g.x - left) / wideX) / 0.17) ** 2)) : 0;
      const h = Math.max(0.01, (lines ? this.high26 * (1 + 0.03 * odd(i, 1)) : 9) * up * (1 + 1.1 * wave));
      M.makeScale(r || 1e-4, r || 1e-4, h); if (r) { M.elements[8] = h * 0.016 * odd(i, 2); M.elements[9] = h * 0.016 * odd(i, 3); } // nobody drills a perfectly straight hole
      if (r) this.feet.push([g.x, g.y, r + 3]);
      if (g) M.setPosition(g.x - v.cx, v.cy - g.y, 0);
      this.pegs.setMatrixAt(i, M);
      const hh = hot && hot.has(i);
      this.pegs.setColorAt(i, hh ? base.clone().lerp(hc, 0.55) : base);
    }
    this.pegs.instanceMatrix.needsUpdate = true; this.pegs.instanceColor.needsUpdate = true;
    this.scene.environmentIntensity = 0.33 * (1 - lit) + (shown.length ? 0.012 : 0.05 + 0.2 * lit); // an empty board at night still shows its pegs

    // a cut opens everything laid down before it
    const cutSig = cuts.map((q) => q.i + ':' + sigOf(shown[q.i])).join();

    // a board full of light needs a shorter exposure
    let long = 0; for (const it of shown) if (it.c.style !== 'solid') long += (it.T || 0) * it.c.w * (it.c.style === 'inline' ? 0.6 : 1);
    const xs = pegs.map((g) => g.x), ys = pegs.map((g) => g.y), room = (Math.max(...xs) - Math.min(...xs) + 160) * (Math.max(...ys) - Math.min(...ys) + 160);
    this.stop = Math.max(0.5, Math.min(1, (0.26 * room) / Math.max(1, long))); this.uStop.value = this.stop;

    // cords and slabs
    let t = 0, b = 0; const ends = [], holds = [], joins = [], glass = this.glass;
    for (const [at, it] of shown.entries()) {
      const over = cuts.filter((q) => q.i > at);
      if (it.c.neg && it.closed !== false) continue;
      const c = it.c, col = lamp(c.neg ? new Color(S.ink) : new Color(it.color || inkOf(c, sheet)), lit);
      const n = this.sample(it);
      if (c.style === 'solid' && it.closed !== false) {
        const m = (this.slabs[b] ||= this.newSlab()); b++;
        m.visible = true; m.geometry.dispose();
        const ring = plain(Array.from({ length: n }, (_, i) => [this.P[i * 3], this.P[i * 3 + 1]]));
        let parts = [[ring]];
        // a cord that crosses itself fills in and out by turns, as it does on paper
        try { if (over.length) parts = clip.difference([ring], ...over.map((q) => [q.poly])); else if (crossings(it.segs.filter((q) => q.t === 'L'))) parts = clip.union([ring]); } catch { /* keep it whole */ }
        const path = (R) => { const sh = new Shape(); R.forEach((p, i) => sh[i ? 'lineTo' : 'moveTo'](p[0], p[1])); return sh; };
        const shapes = parts.map(([o, ...h]) => { const sh = path(o); sh.holes = h.map(path); return sh; });
        m.geometry = new ExtrudeGeometry(shapes, { depth: Math.max(0.1, (it.th - 4) * up * (it.part ?? 1)), bevelEnabled: true, bevelThickness: 2 * up + 0.01, bevelSize: 2.4, bevelOffset: -2.4, bevelSegments: 3, curveSegments: 1 });
        m.position.z = (it.z + 2) * up;
        m.material.color.copy(col); m.material.uPulse.value = 0; m.material.uOn.value = it.on ?? 1;
        continue;
      }
      const still = !it.segs.some((q) => q.n?.v), sig = this.sig;
      const k = c.style === 'inline' ? rails(c.w) : { w: c.style === 'solid' ? 6 : c.w, off: [0] };
      const op = glass > 0 && it.gap != null && !over.length && it.closed !== false && (it.part ?? 1) >= 1 ? this.open(this.P, n, it, it.gap, glass) : null;
      if (glass < 1 && it.gap != null && !over.length && (it.part ?? 1) >= 1) { // where the cord was joined into a loop
        let i = it.A.findIndex((a) => a >= it.gap); if (i < 1) i = 1; const P = this.P, j = Math.min(n - 1, i + 1), th = Math.atan2(P[j * 3 + 1] - P[i * 3 - 2], P[j * 3] - P[i * 3 - 3]);
        for (const o of k.off) joins.push([P[i * 3] + Math.sin(th) * o, P[i * 3 + 1] - Math.cos(th) * o, P[i * 3 + 2], th, k.w]);
      }
      if (glass > 0 && it.G && !over.length && it.closed !== false) this.holders(it, k, col, holds);
      const pieces = op ? [[op.P, op.n, false, op.bends]] : over.length ? this.outside(n, over, it.closed !== false) : [[this.P, n, it.closed !== false]];
      for (const [Q, qn, shut, bends] of pieces) for (const o of k.off) {
        const tube = (this.tubes[t] ||= this.newTube()); t++;
        tube.mesh.visible = true; if (op) for (const e of op.ends) ends.push([e[0] - e[3] * o * (e === op.ends[0] ? 1 : 1), e[1] - e[4] * o, e[2], k.w, glass]);
        // a cord that has not moved since the last frame is left as it is
        const key = still ? [sigOf(it), sig, cutSig, up, o, it.part ?? 1, qn, v.cx, v.cy, glass, op && it.gap].join() : 0;
        if (!key || tube.key !== key) tube.write(Q, qn, k.w / 2, -o, shut, it.part ?? 1, SQUASH + (1 - SQUASH) * glass, bends);
        tube.key = key; const m = tube.mesh.material;
        m.color.copy(col); m.sheenColor.copy(col).lerp(WHITE, 0.25); m.uPulse.value = Math.max(it.picked ? 0.9 : 0, Math.min(1, (it.amp || 0) / 14)); m.uOn.value = it.on ?? 1; m.uGain.value = 2.7 * Math.max(0.58, Math.min(0.72, 24 / Math.max(k.w, 1) * this.stop)); m.uFat.value = Math.max(0.8, Math.min(1, (k.w - 20) / 14)); m.uClear.value = col.r > 0.5 && col.b < 0.12 && col.g < 0.6 ? 1 : 0;
      }
    }
    for (; t < this.tubes.length; t++) this.tubes[t].mesh.visible = false;
    this.fix(ends, holds, joins, up);
    for (; b < this.slabs.length; b++) this.slabs[b].visible = false;

    // the ground: paper, with what the cords do to it (shade and tint, or glow)
    const area = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 700;
    this.uArea.value.set(Math.max(16, ...shown.map((i) => (i.G ? i.G[0] : 16))), 0, area); this.uLit.value = lit; this.uDay.value.copy(paper).multiplyScalar(this.wall ? 0.5 * this.k || 0.5 : 1);
    this.paintGround(shown, sheet, area, paper, night);
    for (const q of [this.floor, this.shade]) q.scale.set(area, area, 1);
    this.shade.position.z = 0.15;
    this.shade.material.color.copy(paper).multiplyScalar(0.12); this.shade.material.opacity = 0.34 * (1 - lit) * Math.min(1, up * 1.5);
    this.key.intensity = 1.65 * (1 - lit); this.hemi.intensity = 0.4 * (1 - lit) + 0.008;
    const R = area * 0.5; this.key.position.set(-R * 0.62, R * 0.9, R * 1.5);
    const sc = this.key.shadow.camera; sc.left = sc.bottom = -R * 0.86; sc.right = sc.top = R * 0.86; sc.near = 10; sc.far = R * 4; sc.updateProjectionMatrix();
    this.r.shadowMap.needsUpdate = lit < 0.99;
    if (this.wall) {
      this.near.scale.set(area, area, 1); this.near.position.z = 0.1;
      this.shade.material.opacity *= 1.9; this.shade.material.color.setRGB(0.02, 0.02, 0.025);
      const flat = 1 - Math.min(1, Math.max(0, (this.rise - 0.05) / 0.2)); this.sheet.visible = flat > 0; this.sheet.material.opacity = flat; this.sheet.castShadow = flat > 0.5; this.sheet.position.z = 1.6;
      this.pegs.visible = this.rise > 0.041; if (flat > 0.99) { for (const q of this.tubes) q.mesh.visible = false; for (const q of this.slabs) q.visible = false; }
      if (flat > 0) { this.near.visible = flat < 1; }  else this.near.visible = true;
    }
  }

  polygon(it) { const n = this.sample(it); return Array.from({ length: n }, (_, i) => [this.P[i * 3], this.P[i * 3 + 1]]); }

  /* the stretches of a cord that no cut has removed */
  outside(n, cuts, closed) {
    const P = this.P, out = [], inside = (x, y) => cuts.some(({ poly }) => within(poly, x, y));
    const cut = Array.from({ length: n }, (_, i) => inside(P[i * 3], P[i * 3 + 1])), s0 = cut.indexOf(true);
    if (s0 < 0) return [[P, n, closed]];
    let run = [];
    for (let k = 1; k <= n; k++) { const i = (s0 + k) % n; if (cut[i]) { if (run.length > 6) out.push(run); run = []; } else run.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); }
    return out.map((r) => [Float32Array.from(r), r.length / 3, false]);
  }

  /* two or three posts under every tube, half way along its longest stretches */
  holders(it, k, col, out) {
    let run = 0; const L = [];
    for (const s of it.segs) { const l = s.t === 'A' ? Math.abs(s.da) * s.r : s.L; if (s.t !== 'A' && s.t !== 'P' && l > it.c.w * 4) L.push([l, run + l * 0.5, s]); run += l; }
    L.sort((a, b) => b[0] - a[0]);
    const took = [];
    for (const [l, at, s] of L) {
      if (took.length > 3 || (it.gap != null && Math.abs(at - it.gap) < it.c.w * 2.6)) continue;
      const x = (s.x0 + s.x1) / 2, y = (s.y0 + s.y1) / 2; if (took.some((q) => Math.hypot(q[0] - x, q[1] - y) < it.c.w * 9)) continue;
      let i = it.A.findIndex((a) => a >= at); if (i < 0) i = 0;
      took.push([x, y]); const th = Math.atan2(-(s.y1 - s.y0), s.x1 - s.x0);
      for (const o of it.c.style === 'inline' ? [0] : k.off) out.push([x - this.view.cx + Math.sin(th) * o, this.view.cy - y - Math.cos(th) * o, this.high(it, i), th, k.w]);
    }
  }
  fix(ends, holds, joins, up) {
    const g = this.glass; let on = up > 0.9 && g < 0.02;
    const M = new Matrix4(), S = new Matrix4(), put = (q, L, f) => { q.count = on ? Math.min(160, L.length) : 0; for (let i = 0; i < q.count; i++) { f(L[i]); q.setMatrixAt(i, M); } q.instanceMatrix.needsUpdate = true; q.visible = q.count > 0; };
    put(this.joins, joins, ([x, y, z, th, w]) => M.makeRotationZ(th).multiply(S.makeScale(w, w, w * SQUASH)).setPosition(x, y, z));
    on = up > 0.5 && g > 0.02;
    put(this.boots, ends, ([x, y, z, w]) => M.makeScale(w, w, Math.max(0.5, (z + w * 0.06) * g)).setPosition(x, y, 0));
    put(this.posts, holds, ([x, y, z, , w]) => M.makeScale(w, w, Math.max(0.5, (z - w * 0.42) * g)).setPosition(x, y, 0));
    put(this.wires, holds, ([x, y, z, th, w]) => { M.makeRotationZ(th + 0.06).multiply(S.makeScale(w, w, w)).setPosition(x, y, z); });
  }

  newTube() {
    const t = new Tube(this.cordMat()); this.root.add(t.mesh); return t;
  }
  newSlab() {
    const m = new MeshPhysicalMaterial({ roughness: 0.5, specularIntensity: 0.35 }); m.uPulse = { value: 0 }; m.uOn = { value: 1 };
    m.onBeforeCompile = (s) => {
      s.uniforms.uLit = this.uLit; s.uniforms.uOn = m.uOn;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLit; uniform float uOn;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float rim = 1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
          float top = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), pale = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)) / max(top, .001);
          float bright = mix(.55, 1.15, smoothstep(.62, .95, pale) * smoothstep(.25, .48, top)); // white at half strength is only grey
          totalEmissiveRadiance += mix(diffuseColor.rgb * bright, mix(diffuseColor.rgb, vec3(1.), .55), smoothstep(.17, .5, rim)) * uLit * (.04 + .96 * uOn);
          diffuseColor.rgb *= 1. - .96 * uLit;`);
    };
    const q = new Mesh(new BufferGeometry(), m); q.castShadow = q.receiveShadow = true; this.root.add(q); return q;
  }

  paintGround(items, sheet, area, paper, night) {
    const py = this.pyr, v = this.view, lit = this.lit, a = py.x[0], N = 256, k = N / area;
    a.setTransform(1, 0, 0, 1, 0, 0); a.globalCompositeOperation = 'source-over'; a.clearRect(0, 0, N, N);
    a.setTransform(k, 0, 0, k, N / 2 - v.cx * k, N / 2 - v.cy * k);
    for (const it of items) {
      a.globalAlpha = it.c.neg ? 1 : 0.95;
      paintCord(a, it.c.style === 'inline' ? { ...it.c, style: 'line' } : it.c, it.segs, it.c.neg ? '#' + paper.getHexString() : it.color || inkOf(it.c, sheet), it.closed !== false, it.part);
    }
    if (lit < 1) { a.globalAlpha = 0.5 * (1 - lit); a.fillStyle = '#555b61'; for (const g of this.feet) { a.beginPath(); a.arc(g[0], g[1], g[2], 0, 7); a.fill(); } }
    a.globalAlpha = 1; a.setTransform(1, 0, 0, 1, 0, 0);
    const m = this.map.getContext('2d'), M = 1024;
    m.imageSmoothingQuality = 'high';
    m.globalAlpha = 1; m.globalCompositeOperation = 'source-over';
    m.fillStyle = '#' + paper.clone().lerp(night, lit).getHexString(); m.fillRect(0, 0, M, M);
    const day = 1 - lit;
    // echoes stay printed on the board
    const ground = paper.clone().lerp(night, lit);
    const holes = holesOf(items); for (const it of items) if (it.c.echo && !it.c.neg) {
      const q = M / area; m.setTransform(q, 0, 0, q, M / 2 - v.cx * q, M / 2 - v.cy * q);
      for (let e = it.c.echo; e > 0; e--) { m.save(); m.translate(-15 * e, 17 * e); through(m, holes(it)); paintCord(m, it.c, it.segs, it.c.into != null ? '#' + ground.clone().lerp(new Color(step(it.color || inkOf(it.c, sheet), SHEETS[sheet], e, it.c)), 1 - 0.88 * lit).getHexString() : '#' + ground.clone().lerp(new Color(it.color || inkOf(it.c, sheet)), 0.62 ** e * (1 - 0.88 * lit)).getHexString(), it.closed !== false, it.part); m.restore(); }
      m.setTransform(1, 0, 0, 1, 0, 0);
    }
    if (day > 0.01) { // a cord tints the board next to it, and no further
      m.globalCompositeOperation = 'multiply'; py.down(); const near = py.fade(py.up(3, 1)); m.globalAlpha = 0.16 * day * this.rise; m.drawImage(near, 0, 0, M, M);
      py.down(); const wide = py.fade(py.up(5, 1)); m.globalAlpha = 0.02 * day * this.rise; m.drawImage(wide, 0, 0, M, M);
    }
    this.mapTex.needsUpdate = true;
    if (lit > 0.01) {
      const tubes = (x) => { x.translate(-v.cx, -v.cy); for (const it of items) {
        x.globalAlpha = it.c.neg ? 1 : (it.c.style === 'solid' && it.closed !== false ? 0.3 : 1) * (it.on ?? 1); // a tube that is still dark throws no light
        paintCord(x, it.c, it.segs, it.c.neg ? '#000' : '#' + lamp(new Color(it.color || inkOf(it.c, sheet)), lit).getHexString(), it.closed !== false, it.part); } x.globalAlpha = 1; };
      const pegs = (x) => { x.fillStyle = '#000'; for (const g of this.feet) { x.beginPath(); x.arc(g[0] - v.cx, g[1] - v.cy, g[2] - 3, 0, 7); x.fill(); } };
      this.light.paint(area, this.uArea.value.x, tubes, pegs, [this.feet.length, this.feet[0], area, v.cx, v.cy, this.feet.reduce((q, g) => q * 1.7 % 9973 + g[0] + g[1] * 3 + g[2], 0)].join());
    }
  }


  /* The view in which the standing board, seen from this tilt, fills a rectangle. */
  fit(tilt, start, [ax, ay, aw, ah], [x0, y0, x1, y1], most) {
    const was = [this.tilt, this.rise, { ...this.view }], q = { ...start }, top = Math.max(20, this.max || 40);
    this.tilt = tilt; this.rise = 1;
    for (let i = 0; i < 5; i++) {
      Object.assign(this.view, q); this.aim();
      let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
      for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [0, top]) { const [u, v] = this.project(x, y, z); a = Math.min(a, u); c = Math.max(c, u); b = Math.min(b, v); d = Math.max(d, v); }
      q.ox += ax + aw / 2 - (a + c) / 2; q.oy += ay + ah / 2 - (b + d) / 2; q.k *= Math.min(aw / (c - a), ah / (d - b), most / q.k);
    }
    [this.tilt, this.rise] = was; Object.assign(this.view, was[2]);
    return q;
  }

  /* The middle of a cord on screen, with the parts that stand behind a peg marked. */
  line(c, pegs) {
    const m = this.mem.get(c); if (!m || !m.Z) return null;
    const eye = this.root.worldToLocal(this.cam.position.clone()), v = this.view, h = this.high26 || 26, lift = c.w * 0.36;
    return Array.from({ length: m.n }, (_, i) => {
      const x = m.X[i], y = m.Y[i], z = this.high(m, i) + lift, dx = eye.x + v.cx - x, dy = v.cy - eye.y - y, dz = eye.z - z, L = dx * dx + dy * dy;
      const hid = pegs.some((g) => { if (g.off) return false; const gx = g.x - x, gy = g.y - y, t = (gx * dx + gy * dy) / L; if (t < 0 || z + t * dz > h) return false; const r = g.r * 0.6; return (gx - t * dx) ** 2 + (gy - t * dy) ** 2 < r * r; });
      return [...this.project(x, y, z), hid];
    });
  }

  /* where a point of the board lands on screen */
  project(x, y, z = 0) {
    const q = new Vector3(x - this.view.cx, this.view.cy - y, z * this.rise).applyMatrix4(this.root.matrixWorld).project(this.cam);
    return [((q.x + 1) / 2) * this.view.w, ((1 - q.y) / 2) * this.view.h];
  }

  dispose() { this.r.dispose(); this.r.forceContextLoss(); }

  /* One frame, now. */
  render() { if (this.lit > 0.01) this.light.gather(); this.lens.now(this.scene, this.cam, this.lit); }

  /* One more exposure of the same moment. The lamp is a soft box and the sky a dome:
     every exposure lights the board from one more point of them, and from one more
     point of the lens. After a few dozen the shadows are those of a real room. */
  develop(most = 72) {
    const n = this.lens.n; if (n >= most) return false;
    const k = this.key, was = [k.position.clone(), k.intensity, this.shade.material.opacity, this.hemi.intensity, k.shadow.radius], lit = this.lit, R = this.uArea.value.z * 0.5;
    const u = halton(n + 1, 2), v = halton(n + 1, 3), w = halton(n + 1, 5), q = halton(n + 1, 7), sky = n % 2 === 1;
    if (lit < 0.99) {
      const K = this.wall ? this.k : 1;
      if (sky) { const r = Math.sqrt(u) * 0.97, a = v * Math.PI * 2; k.position.set(r * Math.cos(a) * R * 2, r * Math.sin(a) * R * 2, Math.sqrt(1 - r * r) * R * 2 + 1); k.intensity = 0.95 * (1 - lit) * K; this.shade.material.opacity = 0.85 * (1 - lit); }
      else { const r = Math.sqrt(u) * R * 0.3, a = v * Math.PI * 2; k.position.x += r * Math.cos(a); k.position.y += r * Math.sin(a); k.intensity = 2.75 * (1 - lit) * K; this.shade.material.opacity = 0.68 * (1 - lit); }
      this.hemi.intensity *= 0.55; k.shadow.radius = 1.5; this.r.shadowMap.needsUpdate = true;
    }
    const D = this.D || this.cam.position.z, lens = D * 0.0035, la = w * Math.PI * 2, lr = Math.sqrt(q) * lens, dx = lr * Math.cos(la), dy = lr * Math.sin(la), P = this.cam.projectionMatrix.elements;
    const pw = this.lens.w, ph = this.lens.h, e8 = P[8], e9 = P[9];
    P[8] += (-P[0] * dx) / D + ((halton(n + 1, 11) - 0.5) * 2) / pw; P[9] += (-P[5] * dy) / D + ((halton(n + 1, 13) - 0.5) * 2) / ph;
    const at = this.cam.position.clone(); this.cam.translateX(dx); this.cam.translateY(dy); this.cam.updateMatrixWorld(true); this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert();
    if (lit > 0.01 && n % 3 === 0) this.light.gather(true);
    this.lens.more(this.scene, this.cam, lit);
    P[8] = e8; P[9] = e9; this.cam.position.copy(at); this.cam.updateMatrixWorld(true); this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert();
    k.position.copy(was[0]); k.intensity = was[1]; this.shade.material.opacity = was[2]; this.hemi.intensity = was[3]; k.shadow.radius = was[4]; this.r.shadowMap.needsUpdate = lit < 0.99;
    return true;
  }
}

/* a number between -1 and 1 that is always the same for the same peg */
const odd = (i, k) => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

/* Ink that is black by day burns white at night. */
const isBlack = (c) => 0.21 * c.r + 0.72 * c.g + 0.07 * c.b < 0.02;
/* and white, which is already all the light there is, is turned down so it does not burn out */
function lamp(c, lit) {
  if (c.r > 0.5 && c.b < 0.12 && c.g < 0.35) { const q = c.clone(); q.g *= 1 + 0.75 * lit; return q; } // light looks redder than ink does, so orange has to start out warmer
  if (isBlack(c)) return new Color('#1a1c1e').lerp(new Color('#C4D4F5'), lit); const w = Math.min(c.r, c.g, c.b); return w > 0.5 ? c.clone().multiplyScalar(1 - 0.5 * lit * (w - 0.5) * 2) : c; }

const within = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [d, e] = poly[j]; if (b > y !== e > y && x < ((d - a) * (y - b)) / (e - b) + a) c = !c; } return c; };
/* corners only: points along a straight edge make slivers, and slivers let light through */
const plain = (R) => R.filter((p, i) => { const a = R[(i - 1 + R.length) % R.length], b = R[(i + 1) % R.length]; return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 0.02; });
/* a number that changes when the cord does */
function sigOf(it) {
  let h = 7; const mix = (v) => { h = (Math.imul(h, 31) + Math.round((v || 0) * 50)) | 0; };
  for (const s of it.segs) if (s.t === 'A') { mix(s.x); mix(s.y); mix(s.r); mix(s.a0); mix(s.da); } else if (s.t === 'P') { for (let i = 0; i < s.pts.length; i += 7) { mix(s.pts[i][0]); mix(s.pts[i][1]); } } else { mix(s.x0); mix(s.y0); mix(s.x1); mix(s.y1); }
  return h + it.c.style[0] + it.c.style.length + it.c.w + (it.c.neg ? 'n' : '') + (it.closed === false ? 'o' : '');
}

/* Every point of a cord, in order. Spans swing when they have been plucked. */
function walk(it, put, live) {
  // a very long cord is walked in longer steps, never cut short
  let count = 0; for (const s of it.segs) count += s.t === 'A' ? Math.max(2, Math.abs(s.da) / 0.13 + 1) : s.t === 'P' ? s.pts.length : Math.max(2, Math.min(64, s.L / 7 + 1));
  const f = Math.max(1, count / (MAXPTS - 60));
  for (const s of it.segs) {
    if (s.t === 'A') {
      const m = Math.max(2, Math.ceil(Math.abs(s.da) / 0.13 / f));
      for (let i = 0; i < m; i++) { const a = s.a0 + (s.da * i) / m; put(s.x + s.r * Math.cos(a), s.y + s.r * Math.sin(a)); }
    } else if (s.t === 'P') {
      for (const q of s.pts) put(q[0], q[1]);
    } else {
      const m = Math.max(2, Math.min(64, Math.ceil(s.L / 7 / f))), nx = -Math.sin(s.th), ny = Math.cos(s.th);
      for (let i = 0; i < m; i++) { const t = i / m, h = live ? swing(s.n.v, t) : 0; put(s.x0 + (s.x1 - s.x0) * t + nx * h, s.y0 + (s.y1 - s.y0) * t + ny * h); }
      if (it.closed === false && it.segs[it.segs.length - 1] === s) put(s.x1, s.y1);
    }
  }
}

/* A cord cannot jump: limit how fast it climbs, then round the corners off, and
   never let it sink back into what it rests on. */
function ease(Z, D, loop, slope) {
  const n = Z.length; if (n < 5) return;
  for (let k = 0; k < (loop ? 2 : 1); k++) {
    for (let i = loop ? 0 : 1; i < n; i++) { const p = (i - 1 + n) % n; Z[i] = Math.max(Z[i], Z[p] - D[p] * slope); }
    for (let i = n - (loop ? 1 : 2); i >= 0; i--) { const q = (i + 1) % n; Z[i] = Math.max(Z[i], Z[q] - D[i] * slope); }
  }
  const T = Float32Array.from(Z);
  for (let k = 0; k < 6; k++) {
    let a = loop ? Z[n - 1] : Z[0]; const first = Z[0];
    for (let i = 0; i < n; i++) { const b = i + 1 < n ? Z[i + 1] : loop ? first : Z[i], c = Z[i]; Z[i] = Math.max(T[i], (a + 2 * c + b) / 4); a = c; }
  }
}

if (typeof window !== 'undefined') window.AhofStage = Stage;
