// Screen-sized targets, the temporal filter and the final image.
import { program, texture, target, destroyTarget, bindTarget, fullscreen } from '../gl/gl.js';
import { TAA_FS, BLOOM_DOWN_FS, BLOOM_UP_FS, EXPOSURE_FS, SHAFT_MASK_FS, SHAFT_BLUR_FS, FINAL_FS } from '../shaders/post.js';

const BLOOM_STEPS = 6;
const HALF = [0.5, 0.5], STILL = [0, 1, 0];

export class Post {
  constructor(gl) {
    this.gl = gl;
    this.programs = {
      taa: program(gl, 'taa', null, TAA_FS),
      down: program(gl, 'bloom-down', null, BLOOM_DOWN_FS),
      up: program(gl, 'bloom-up', null, BLOOM_UP_FS),
      adapt: program(gl, 'exposure', null, EXPOSURE_FS),
      mask: program(gl, 'shaft-mask', null, SHAFT_MASK_FS),
      blur: program(gl, 'shaft-blur', null, SHAFT_BLUR_FS),
      final: program(gl, 'final', null, FINAL_FS),
    };
    this.adapt = [0, 1].map(() => {
      const tex = texture(gl, { w: 1, h: 1, format: 'r32f', filter: 'nearest' });
      return { tex, target: target(gl, [tex]) };
    });
    this.adaptFlip = 0;
    this.adaptReset = true;
    this.adaptTime = null;
    this.owned = [];
    this.width = 0;
    this.height = 0;
  }

  resize(w, h) {
    if (w === this.width && h === this.height) return false;
    const { gl } = this;
    for (const { slot } of this.owned) {
      destroyTarget(gl, slot.target);
      gl.deleteTexture(slot.tex.tex);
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
    this.history = [make(w, h), make(w, h)];
    this.bloom = [];
    this.bloomUp = [];
    let bw = w, bh = h;
    for (let i = 0; i < BLOOM_STEPS; i++) {
      bw = Math.max(1, bw >> 1);
      bh = Math.max(1, bh >> 1);
      this.bloom.push(make(bw, bh));
      this.bloomUp.push(make(bw, bh));
    }
    this.shaftMask = make(w >> 2, h >> 2);
    this.shaftA = make(w >> 2, h >> 2);
    this.shaftB = make(w >> 2, h >> 2);
    this.flip = 0;
    this.reset = true;
    this.adaptReset = true;
    this.adaptTime = null;
    return true;
  }

  pass(slot, prog, uniforms) {
    bindTarget(this.gl, slot ? slot.target : null);
    prog.use(uniforms);
    fullscreen(this.gl);
  }

  // Steadies this.scene against the previous frame; returns the result texture.
  resolve(u) {
    if (this.reset) {
      this.adaptReset = true;
      this.adaptTime = null;
    }
    const next = this.history[this.flip];
    const prev = this.history[1 - this.flip];
    this.pass(next, this.programs.taa, {
      ...u, uCurrent: this.scene.tex, uDist: this.world.dist, uHistory: prev.tex, uReset: this.reset ? 1 : 0,
    });
    this.flip = 1 - this.flip;
    this.reset = false;
    this.resolved = next.tex;
    return next.tex;
  }

  // Draws unfiltered details (spray, motes) on a copy of the steadied frame.
  overlay(draw) {
    const { gl } = this;
    this.copy ||= program(gl, 'copy', null, `uniform sampler2D uColor; in vec2 vUv; out vec4 oColor; void main() { oColor = texture(uColor, vUv); }`);
    this.pass(this.scene, this.copy, { uColor: this.resolved });
    draw();
    this.resolved = this.scene.tex;
  }

  present(opts) {
    const { gl, programs } = this;
    const source = this.resolved;
    let src = source;
    for (let i = 0; i < BLOOM_STEPS; i++) {
      this.pass(this.bloom[i], programs.down, { uSource: src, uFirst: i === 0 ? 1 : 0 });
      src = this.bloom[i].tex;
    }
    let acc = this.bloom[BLOOM_STEPS - 1].tex;
    for (let i = BLOOM_STEPS - 2; i >= 0; i--) {
      const slot = this.bloomUp[i];
      this.pass(slot, programs.up, { uLow: acc, uHigh: this.bloom[i].tex });
      acc = slot.tex;
    }
    const nextAdapt = this.adapt[this.adaptFlip];
    const prevAdapt = this.adapt[1 - this.adaptFlip];
    const resetAdapt = this.adaptReset || opts.immediate;
    let dt = 1 / 60;
    if (Number.isFinite(opts.dt)) {
      dt = Math.min(Math.max(opts.dt, 0), 0.1);
    } else if (Number.isFinite(opts.time)) {
      dt = (resetAdapt || this.adaptTime === null || opts.time < this.adaptTime)
        ? 1 / 60
        : Math.min(Math.max(opts.time - this.adaptTime, 0), 0.1);
      this.adaptTime = opts.time;
    }
    const adaptRate = 1 - Math.exp(-dt * 4.8);
    this.pass(nextAdapt, programs.adapt, {
      uGlance: this.bloom[BLOOM_STEPS - 1].tex, uPrevAdapt: prevAdapt.tex,
      uExposure: opts.exposure, uNight: opts.night, uReset: resetAdapt ? 1 : 0,
      uAdaptRate: adaptRate,
    });
    this.adaptFlip = 1 - this.adaptFlip;
    this.adaptReset = false;
    let shaftAmount = opts.shaftAmount;
    if (shaftAmount > 0.001) {
      this.pass(this.shaftMask, programs.mask, { uColor: this.scene.tex, uDist: this.world.dist, uSunUv: opts.sunUv, uAspect: this.width / this.height });
      this.pass(this.shaftA, programs.blur, { uSource: this.shaftMask.tex, uSunUv: opts.sunUv, uSpread: 0.85 });
      this.pass(this.shaftB, programs.blur, { uSource: this.shaftA.tex, uSunUv: opts.sunUv, uSpread: 0.3 });
    } else {
      shaftAmount = 0;
    }
    this.pass(null, programs.final, {
      uColor: source, uBloom: acc, uAdapt: nextAdapt.tex, uShafts: this.shaftB.tex, uShaftAmount: shaftAmount,
      uExposure: opts.exposure, uRush: opts.rush, uFade: opts.fade, uFlash: opts.flash,
      uNight: opts.night, uFrame: opts.frame, uTime: opts.time,
      uResolution: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      uDread: opts.dread || 0, uCaught: opts.caught || 0,
      uWarp: opts.warp || 0, uWarpAt: opts.warpAt || HALF, uRipple: opts.ripple || STILL, uHeat: opts.heat || 0,
    });
  }
}
