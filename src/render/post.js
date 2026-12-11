// Screen-sized targets, the temporal filter and the final image.
import { program, texture, target, destroyTarget, destroyTexture, bindTarget, fullscreen } from '../gl/gl.js';
import { TAA_FS, BLOOM_DOWN_FS, BLOOM_UP_FS, ADAPT_FS, SHAFT_MASK_FS, SHAFT_BLUR_FS, FINAL_FS } from '../shaders/post.js';

const BLOOM_STEPS = 6;
const HALF = [0.5, 0.5], STILL = [0, 1, 0];

export class Post {
  constructor(gl) {
    this.gl = gl;
    this.programs = {
      taa: program(gl, 'taa', null, TAA_FS),
      down: program(gl, 'bloom-down', null, BLOOM_DOWN_FS),
      up: program(gl, 'bloom-up', null, BLOOM_UP_FS),
      adapt: program(gl, 'eye-adapt', null, ADAPT_FS),
      mask: program(gl, 'shaft-mask', null, SHAFT_MASK_FS),
      blur: program(gl, 'shaft-blur', null, SHAFT_BLUR_FS),
      final: program(gl, 'final', null, FINAL_FS),
    };
    const makeAdapt = () => {
      const tex = texture(gl, { w: 1, h: 1, format: 'rgba16f', filter: 'nearest' });
      return { tex, target: target(gl, [tex]) };
    };
    this.adapt = [makeAdapt(), makeAdapt()];
    this.adaptFlip = 0;
    this.adaptReset = true;
    this.lastAdaptTime = null;
    this.owned = [];
    this.width = 0;
    this.height = 0;
    this.viewW = 0;
    this.viewH = 0;
    this.uvScale = [1, 1];
    this.prevUvScale = [1, 1];
  }

  resize(w, h) {
    if (w === this.width && h === this.height) return false;
    const { gl } = this;
    for (const { slot } of this.owned) {
      destroyTarget(gl, slot.target);
      destroyTexture(gl, slot.tex);
    }
    this.owned = [];
    this.width = w;
    this.height = h;
    const make = (width, height, format = 'rgba16f', filter = 'linear') => {
      const tex = texture(gl, { w: Math.max(1, width), h: Math.max(1, height), format, filter });
      const slot = { tex, target: target(gl, [tex]) };
      this.owned.push({ slot });
      return slot;
    };
    // The opaque world: colour, distance and depth.
    const color = texture(gl, { w, h, format: 'rgba16f' });
    const dist = texture(gl, { w, h, format: 'r32f', filter: 'nearest' });
    this.opaque = { tex: color, dist, target: target(gl, [color, dist], { depth: true }) };
    this.owned.push({ slot: { tex: color, target: this.opaque.target } }, { slot: { tex: dist, target: { fb: null } } });
    const c2 = texture(gl, { w, h, format: 'rgba16f' });
    const d2 = texture(gl, { w, h, format: 'r32f', filter: 'nearest' });
    this.world = { tex: c2, dist: d2, target: target(gl, [c2, d2]) };
    this.owned.push({ slot: { tex: c2, target: this.world.target } }, { slot: { tex: d2, target: { fb: null } } });
    this.scene = make(w, h);
    const makeHistory = () => {
      const hCol = texture(gl, { w, h, format: 'rgba16f' });
      const hDist = texture(gl, { w, h, format: 'r32f', filter: 'nearest' });
      const slot = { tex: hCol, dist: hDist, target: target(gl, [hCol, hDist]) };
      this.owned.push({ slot: { tex: hCol, target: slot.target } }, { slot: { tex: hDist, target: { fb: null } } });
      return slot;
    };
    this.history = [makeHistory(), makeHistory()];
    this.bloom = [];
    let bw = w, bh = h;
    for (let i = 0; i < BLOOM_STEPS; i++) {
      bw = Math.max(1, bw >> 1);
      bh = Math.max(1, bh >> 1);
      this.bloom.push(make(bw, bh));
    }
    this.shaftMask = make(w >> 2, h >> 2);
    this.shaftA = make(w >> 2, h >> 2);
    this.shaftB = make(w >> 2, h >> 2);
    this.flip = 0;
    this.reset = true;
    this.setViewport(w, h);
    this.prevUvScale = [...this.uvScale];
    return true;
  }

  // Dynamic resolution without destroying FBOs or resetting temporal history.
  setViewport(vw, vh) {
    this.viewW = Math.max(16, Math.min(this.width, vw));
    this.viewH = Math.max(16, Math.min(this.height, vh));
    this.uvScale = [this.viewW / this.width, this.viewH / this.height];
    for (const s of [this.opaque, this.world, this.scene, this.history[0], this.history[1]]) {
      s.target.vw = this.viewW;
      s.target.vh = this.viewH;
    }
    let bw = this.viewW, bh = this.viewH;
    for (let i = 0; i < BLOOM_STEPS; i++) {
      bw = Math.max(1, bw >> 1);
      bh = Math.max(1, bh >> 1);
      this.bloom[i].target.vw = bw;
      this.bloom[i].target.vh = bh;
    }
    const sw = Math.max(1, this.viewW >> 2), sh = Math.max(1, this.viewH >> 2);
    for (const s of [this.shaftMask, this.shaftA, this.shaftB]) {
      s.target.vw = sw;
      s.target.vh = sh;
    }
  }

  pass(slot, prog, uniforms, more = null) {
    bindTarget(this.gl, slot ? slot.target : null);
    prog.use(uniforms, more);
    fullscreen(this.gl);
  }

  // Steadies this.scene against the previous frame; returns the result texture.
  resolve(u) {
    const next = this.history[this.flip];
    const prev = this.history[1 - this.flip];
    this.pass(next, this.programs.taa, {
      ...u, uCurrent: this.scene.tex, uDist: this.world.dist, uHistory: prev.tex, uPrevDist: prev.dist,
      uReset: this.reset ? 1 : 0,
      uRenderSize: [this.viewW, this.viewH],
      uPrevUvScale: this.prevUvScale,
    });
    this.prevUvScale = [...this.uvScale];
    this.flip = 1 - this.flip;
    this.reset = false;
    this.resolved = next.tex;
    return next.tex;
  }

  // Draws unfiltered details (spray, motes) on a copy of the steadied frame.
  overlay(draw) {
    const { gl } = this;
    this.copy ||= program(gl, 'copy', null, `uniform sampler2D uColor; uniform vec2 uUvScale; in vec2 vUv; out vec4 oColor; void main() { oColor = texture(uColor, vUv * uUvScale); }`);
    this.pass(this.scene, this.copy, { uColor: this.resolved, uUvScale: this.uvScale });
    draw();
    this.resolved = this.scene.tex;
  }

  present(opts) {
    const { gl, programs } = this;
    const source = this.resolved;
    let src = source;
    let srcScale = this.uvScale;
    for (let i = 0; i < BLOOM_STEPS; i++) {
      this.pass(this.bloom[i], programs.down, { uSource: src, uFirst: i === 0 ? 1 : 0, uSrcScale: srcScale });
      src = this.bloom[i].tex;
      srcScale = [this.bloom[i].target.vw / this.bloom[i].tex.w, this.bloom[i].target.vh / this.bloom[i].tex.h];
    }
    // Single-pass dual-filter tent upsampling directly into bloom[i] (saves 5 13-tap passes + 6 FBOs).
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.CONSTANT_COLOR, gl.CONSTANT_COLOR);
    gl.blendColor(0.5, 0.5, 0.5, 0.5);
    for (let i = BLOOM_STEPS - 2; i >= 0; i--) {
      const up = this.bloom[i + 1];
      const upScale = [up.target.vw / up.tex.w, up.target.vh / up.tex.h];
      this.pass(this.bloom[i], programs.up, { uSource: up.tex, uSrcScale: upScale });
    }
    gl.disable(gl.BLEND);
    const acc = this.bloom[0].tex;
    const bloom0Scale = [this.bloom[0].target.vw / this.bloom[0].tex.w, this.bloom[0].target.vh / this.bloom[0].tex.h];
    const glance = this.bloom[BLOOM_STEPS - 1];
    const glanceScale = [glance.target.vw / glance.tex.w, glance.target.vh / glance.tex.h];
    // 1x1 temporal eye adaptation pass (instant settle on immediate/reset frames for determinism).
    const dt = this.lastAdaptTime === null ? 0.016 : Math.max(0, Math.min(opts.time - this.lastAdaptTime, 0.25));
    this.lastAdaptTime = opts.time;
    const adaptNext = this.adapt[this.adaptFlip], adaptPrev = this.adapt[1 - this.adaptFlip];
    this.pass(adaptNext, programs.adapt, {
      uGlance: glance.tex, uPrevAdapt: adaptPrev.tex, uGlanceScale: glanceScale,
      uExposure: opts.exposure, uNight: opts.night, uDt: dt,
      uImmediate: opts.immediate || this.adaptReset ? 1 : 0,
    });
    this.adaptFlip = 1 - this.adaptFlip;
    this.adaptReset = false;

    const shaftScale = [this.shaftB.target.vw / this.shaftB.tex.w, this.shaftB.target.vh / this.shaftB.tex.h];
    let shaftAmount = opts.shaftAmount;
    if (shaftAmount > 0.001) {
      this.pass(this.shaftMask, programs.mask, { uColor: this.scene.tex, uDist: this.world.dist, uSunUv: opts.sunUv, uAspect: this.viewW / this.viewH, uUvScale: this.uvScale });
      this.pass(this.shaftA, programs.blur, { uSource: this.shaftMask.tex, uSunUv: opts.sunUv, uSpread: 0.85, uSrcScale: shaftScale });
      this.pass(this.shaftB, programs.blur, { uSource: this.shaftA.tex, uSunUv: opts.sunUv, uSpread: 0.3, uSrcScale: shaftScale });
    } else {
      shaftAmount = 0;
    }
    this.pass(null, programs.final, {
      uColor: source, uBloom: acc, uAdapt: adaptNext.tex, uShafts: this.shaftB.tex, uShaftAmount: shaftAmount,
      uUvScale: this.uvScale, uBloomScale: bloom0Scale, uShaftScale: shaftScale,
      uExposure: opts.exposure, uRush: opts.rush, uFade: opts.fade, uFlash: opts.flash,
      uNight: opts.night, uFrame: opts.frame, uTime: opts.time,
      uResolution: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      uDread: opts.dread || 0, uCaught: opts.caught || 0,
      uWarp: opts.warp || 0, uWarpAt: opts.warpAt || HALF, uRipple: opts.ripple || STILL, uHeat: opts.heat || 0,
    }, opts.extra);
  }
}
