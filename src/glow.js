/* What the tubes do to the board. Every point of the board looks around itself in
   a dozen directions, further and further out and less and less sharply, and adds up
   the light it can see. Pegs are in the way, so pegs throw shadows, soft ones, in the
   colour of every other tube. */
import { WebGLRenderTarget, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, CanvasTexture, SRGBColorSpace, ShaderMaterial, Mesh, PlaneGeometry, Scene, OrthographicCamera, NoBlending } from 'three';

const N = 512;
const sheet = (size) => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
const tex = (c) => { const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; return t; };

export class Glow {
  constructor(r) {
    this.r = r; this.tubes = sheet(N); this.pegs = sheet(N); this.a = tex(this.tubes); this.b = tex(this.pegs);
    // two sizes: a small one while things move, the full one for a picture that is standing still
    [this.quick, this.full] = [N / 2, N].map((n) => new WebGLRenderTarget(n, n, { type: r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float') ? HalfFloatType : undefined, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false }));
    this.texture = { value: this.quick.texture };
    this.u = { a: { value: this.a }, b: { value: this.b }, area: { value: 1000 }, h: { value: 26 }, spin: { value: 0 }, n: { value: 14 } };
    const m = new ShaderMaterial({ uniforms: this.u, depthTest: false, depthWrite: false, blending: NoBlending, vertexShader: 'varying vec2 q; void main() { q = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: `
      varying vec2 q; uniform sampler2D a, b; uniform float area, h, spin, n;
      void main() {
        vec3 sum = vec3(0.); float px = area / ${N}.;
        for (float i = 0.; i < 14.; i++) {
          if (i >= n) break; float t = (i + spin) * 6.2831853 / n, r = h * .16 * pow(1.5, fract(i * .618 + spin) - .5), see = 1.; vec2 d = vec2(cos(t), sin(t));
          for (int k = 0; k < 13; k++) {
            float R = r * 1.5, m = r * 1.25; vec2 p = q + d * m / area; if (p.x < 0. || p.y < 0. || p.x > 1. || p.y > 1.) break;
            float lod = log2(max(1., m * 6.2831853 / n / px));
            float e = h * (R - r) * m / pow(m * m + h * h, 1.5);
            sum += textureLod(a, p, lod).rgb * e * see;
            see *= 1. - .96 * textureLod(b, p, lod).a; if (see < .02) break; r = R;
          }
        }
        sum = sum / n * 2.; vec2 e = smoothstep(vec2(0.), vec2(.18), q) * smoothstep(vec2(0.), vec2(.18), 1. - q);
        gl_FragColor = vec4(sum * e.x * e.y, 1.);
      }` });
    this.quad = new Mesh(new PlaneGeometry(2, 2), m); this.quad.frustumCulled = false; this.sc = new Scene(); this.sc.add(this.quad); this.eye = new OrthographicCamera(-1, 1, 1, -1, 0, 1); this.turn = 0;
  }

  /* draw(ctx) in board units, y down, the middle of the board at 0 */
  paint(area, h, tubes, pegs, sig) {
    this.u.area.value = area; this.u.h.value = h;
    const go = (c, draw) => { const x = c.getContext('2d'), k = N / area; x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, N, N); x.setTransform(k, 0, 0, k, N / 2, N / 2); draw(x); };
    go(this.tubes, (x) => { x.fillStyle = '#000'; x.fillRect(-area, -area, area * 2, area * 2); tubes(x); }); this.a.needsUpdate = true;
    if (sig !== this.sig) { this.sig = sig; go(this.pegs, pegs); this.b.needsUpdate = true; }
    this.old = true;
  }

  /* `more` turns the directions a little, so that many exposures see all of them */
  gather(more) {
    if (!this.old && !more) { this.texture.value = this.quick.texture; return; } if (!more) this.old = false;
    this.turn = more ? (this.turn + 0.618034) % 1 : 0; this.u.spin.value = this.turn; this.u.n.value = more ? 14 : 11; const to = more ? this.full : this.quick; this.texture.value = to.texture;
    const r = this.r, was = r.getRenderTarget(); r.setRenderTarget(to); r.render(this.sc, this.eye); r.setRenderTarget(was);
  }
}
