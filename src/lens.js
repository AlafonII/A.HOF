/* The camera behind the picture. A frame is drawn in light, not in screen colours:
   what is brighter than white spills over, and exposures can be added up. */
import { WebGLRenderTarget, HalfFloatType, LinearFilter, Scene, OrthographicCamera, Mesh, PlaneGeometry, ShaderMaterial, NoBlending, CustomBlending, OneFactor, AddEquation } from 'three';

const V = 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const LEVELS = 6;

export class Lens {
  constructor(r) {
    this.r = r; this.n = 0; this.w = this.h = 0;
    this.on = r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float');
    this.quad = new Mesh(new PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.sc = new Scene(); this.sc.add(this.quad); this.eye = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const mat = (uniforms, fragmentShader, o = {}) => new ShaderMaterial({ uniforms, vertexShader: V, fragmentShader: 'varying vec2 u;' + fragmentShader, depthTest: false, depthWrite: false, blending: NoBlending, ...o });
    const add = { blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, transparent: true };
    this.copy = mat({ t: { value: null } }, 'uniform sampler2D t; void main() { gl_FragColor = texture2D(t, u); }', add);
    // halving, with the bright part kept the first time
    this.down = mat({ t: { value: null }, px: { value: [0, 0] }, first: { value: 0 } }, `uniform sampler2D t; uniform vec2 px; uniform float first;
      vec3 g(vec2 o) { vec3 c = texture2D(t, u + o * px).rgb; return first > .5 ? min(c, vec3(4.)) * smoothstep(.18, .7, max(c.r, max(c.g, c.b))) : c; }
      void main() { gl_FragColor = vec4(g(vec2(0.)) * .5 + (g(vec2(1., 1.)) + g(vec2(-1., 1.)) + g(vec2(1., -1.)) + g(vec2(-1., -1.))) * .125, 1.); }`);
    this.up = mat({ t: { value: null }, px: { value: [0, 0] }, k: { value: 1 } }, `uniform sampler2D t; uniform vec2 px; uniform float k;
      vec3 g(float x, float y) { return texture2D(t, u + vec2(x, y) * px).rgb; }
      void main() { gl_FragColor = vec4((g(0., 0.) * 4. + (g(1., 0.) + g(-1., 0.) + g(0., 1.) + g(0., -1.)) * 2. + g(1., 1.) + g(-1., 1.) + g(1., -1.) + g(-1., -1.)) / 16. * k, 0.); }`, add);
    this.out = mat({ a: { value: null }, b: { value: null }, m: { value: 0 }, n: { value: 1 }, glow: { value: null }, g: { value: 0 }, lit: { value: 0 }, dim: { value: 0 } }, `uniform sampler2D a, b, glow; uniform float m, n, g, lit, dim;
      float r(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        vec4 c = texture2D(a, u); if (m > 0.) c = mix(c, texture2D(b, u) / n, m);
        c.rgb += texture2D(glow, u).rgb * g;
        // film: what is brighter than white keeps its colour at first, then loses it
        float top = max(c.r, max(c.g, c.b)); vec3 hot = c.rgb / max(top, 1e-4); float over = max(0., top - .75);
        vec3 s = mix(hot, vec3(1., .88 + .12 * hot.b, .62 + .38 * hot.b), mix(.34, .55, smoothstep(0., .5, hot.b)) * (1. - exp(-over * over * .22))) * (.75 + .25 * (1. - exp(-over * 2.2)));
        c.rgb = mix(c.rgb, top > .75 ? s : c.rgb, lit);
        c.a = max(c.a, dim * (1. - c.a) + c.a);
        gl_FragColor = c;
        #include <colorspace_fragment>
        gl_FragColor.rgb += (r(gl_FragCoord.xy) - .5) / 255.;
      }`);
  }

  size(w, h) {
    if (w === this.w && h === this.h) return; this.w = w; this.h = h; this.n = 0; if (!this.on) return;
    for (const t of [this.a, this.b, ...(this.mips || [])]) t && t.dispose();
    const o = { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter };
    this.a = new WebGLRenderTarget(w, h, { ...o, samples: 4 }); this.b = null; this.c = null;
    this.mips = Array.from({ length: LEVELS }, (_, i) => new WebGLRenderTarget(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1)), { ...o, depthBuffer: false }));
  }

  pass(mat, to, clear = true) { const r = this.r, was = r.autoClear; this.quad.material = mat; r.autoClear = clear; r.setRenderTarget(to); r.render(this.sc, this.eye); r.autoClear = was; }

  now(scene, cam, lit) {
    const r = this.r; this.n = 0;
    if (!this.on) { r.setRenderTarget(null); r.render(scene, cam); return; }
    r.setRenderTarget(this.a); r.render(scene, cam);
    if (lit > 0.01) {
      const M = this.mips, D = this.down.uniforms, U = this.up.uniforms;
      M.forEach((t, i) => { const s = i ? M[i - 1] : this.a; D.t.value = s.texture; D.px.value = [1 / s.width, 1 / s.height]; D.first.value = i ? 0 : 1; this.pass(this.down, t); });
      for (let i = LEVELS - 1; i > 0; i--) { U.t.value = M[i].texture; U.px.value = [1 / M[i].width, 1 / M[i].height]; U.k.value = 0.9; this.pass(this.up, M[i - 1], false); }
    }
    this.show(lit);
  }

  more(scene, cam, lit) {
    if (!this.on) { this.n = 1e9; return; }
    const r = this.r, o = { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter };
    this.b ||= new WebGLRenderTarget(this.w, this.h, { ...o, depthBuffer: false }); this.c ||= new WebGLRenderTarget(this.w, this.h, { ...o, samples: 2 });
    r.setRenderTarget(this.c); r.render(scene, cam);
    this.copy.uniforms.t.value = this.c.texture; this.pass(this.copy, this.b, this.n === 0); this.n++;
    this.show(lit);
  }

  show(lit) {
    const O = this.out.uniforms, u = Math.max(0, Math.min(1, (this.n - 3) / 20));
    O.a.value = this.a.texture; O.b.value = this.b ? this.b.texture : null; O.n.value = Math.max(1, this.n); O.m.value = u * u * (3 - 2 * u);
    O.glow.value = this.mips[0].texture; O.g.value = 0.2 * lit; O.lit.value = lit;
    this.pass(this.out, null);
  }
}
