// Half-resolution GTAO + screen-space sun contact shadows with zero-alloc DRS support.
import { program, texture, target, destroyTarget, destroyTexture, bindTarget, fullscreen } from '../gl/gl.js';
import { GTAO_FS, GTAO_BLUR_FS } from '../shaders/gtao.js';

export class Gtao {
  constructor(gl) {
    this.gl = gl;
    this.aoProg = program(gl, 'gtao', null, GTAO_FS);
    this.blurProg = program(gl, 'gtao-blur', null, GTAO_BLUR_FS);
    this.a = null;
    this.b = null;
    this.width = 0;
    this.height = 0;
    this.viewW = 0;
    this.viewH = 0;
    this.uvScale = [1, 1];
  }

  get tex() { return this.b?.tex; }

  resize(w, h) {
    const hw = Math.max(16, w >> 1), hh = Math.max(16, h >> 1);
    if (hw === this.width && hh === this.height) return;
    const { gl } = this;
    for (const s of [this.a, this.b]) {
      if (!s) continue;
      destroyTarget(gl, s.target);
      destroyTexture(gl, s.tex);
    }
    const make = () => {
      const tex = texture(gl, { w: hw, h: hh, format: 'rgba8', filter: 'linear' });
      return { tex, target: target(gl, [tex]) };
    };
    this.a = make();
    this.b = make();
    this.width = hw;
    this.height = hh;
    this.setViewport(w, h);
  }

  setViewport(vw, vh) {
    this.viewW = Math.max(8, Math.min(this.width, vw >> 1));
    this.viewH = Math.max(8, Math.min(this.height, vh >> 1));
    this.uvScale = [this.viewW / this.width, this.viewH / this.height];
    for (const s of [this.a, this.b]) {
      if (!s) continue;
      s.target.vw = this.viewW;
      s.target.vh = this.viewH;
    }
  }

  render(frame, post) {
    const { gl } = this;
    // Raw half-res GTAO + 4-tap contact shadows into A.
    bindTarget(gl, this.a.target);
    this.aoProg.use(frame, { uDist: post.opaque.dist });
    fullscreen(gl);
    // Single-pass rotated diagonal depth-aware bilateral blur: A -> B.
    bindTarget(gl, this.b.target);
    this.blurProg.use({
      uSource: this.a.tex, uDist: post.opaque.dist,
      uSrcScale: this.uvScale, uUvScale: post.uvScale,
      uDir: [1 / this.viewW, 1 / this.viewH],
    });
    fullscreen(gl);
  }
}
