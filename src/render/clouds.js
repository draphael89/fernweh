// The cloud passes, and a one-pixel probe that tells the traveller when they are inside one.
import { program, texture, target, destroyTarget, destroyTexture, bindTarget, fullscreen } from '../gl/gl.js';
import { CLOUD_MARCH_FS, CLOUD_STEADY_FS, CLOUD_JOIN_FS, CLOUD_PROBE_FS } from '../shaders/clouds.js';
import { EDITS_ON } from '../world/edits.js';
import { skyRend, markedSkyRend, markedCloudSteady } from '../world/sky-rend.js';

export class Clouds {
  constructor(gl) {
    this.gl = gl;
    this.march = program(gl, 'cloud-march', null, CLOUD_MARCH_FS);
    this.steady = program(gl, 'cloud-steady', null, CLOUD_STEADY_FS);
    this.join = program(gl, 'cloud-join', null, CLOUD_JOIN_FS);
    this.probe = program(gl, 'cloud-probe', null, CLOUD_PROBE_FS);
    this.marchMarked = EDITS_ON ? program(gl, 'cloud-march-marked', null, markedSkyRend(CLOUD_MARCH_FS)) : null;
    this.steadyMarked = EDITS_ON ? program(gl, 'cloud-steady-marked', null, markedCloudSteady(CLOUD_STEADY_FS)) : null;
    this.probeMarked = EDITS_ON ? program(gl, 'cloud-probe-marked', null, markedSkyRend(CLOUD_PROBE_FS)) : null;
    this.disableSkyReject = false;
    const tex = texture(gl, { w: 1, h: 1, format: 'rgba32f', filter: 'nearest' });
    this.probeTarget = target(gl, [tex]);
    this.pbo = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, 16, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.pending = null;
    this.inside = 0;
    this.slots = [];
    this.flip = 0;
    this.reset = true;
    this.maxW = 0;
    this.maxH = 0;
    this.viewW = 0;
    this.viewH = 0;
    this.uvScale = [1, 1];
    this.prevUvScale = [1, 1];
    this.prevWind = null;
    this.phase = 0;
  }

  resize(w, h) {
    const { gl } = this;
    const hw = Math.max(1, Math.ceil(w / 2)), hh = Math.max(1, Math.ceil(h / 2));
    if (hw === this.maxW && hh === this.maxH) {
      this.setViewport(w, h);
      return;
    }
    this.maxW = hw;
    this.maxH = hh;
    for (const s of this.slots) {
      destroyTarget(gl, s.target);
      destroyTexture(gl, s.color);
      destroyTexture(gl, s.dist);
    }
    const make = () => {
      const color = texture(gl, { w: hw, h: hh, format: 'rgba16f' });
      const dist = texture(gl, { w: hw, h: hh, format: 'rg32f', filter: 'nearest' });
      return { color, dist, target: target(gl, [color, dist]) };
    };
    this.slots = [make(), make(), make()];
    this.reset = true;
    this.setViewport(w, h);
    this.prevUvScale = [...this.uvScale];
  }

  setViewport(w, h) {
    this.viewW = Math.max(1, Math.min(this.maxW, Math.ceil(w / 2)));
    this.viewH = Math.max(1, Math.min(this.maxH, Math.ceil(h / 2)));
    this.uvScale = [this.viewW / this.maxW, this.viewH / this.maxH];
    for (const s of this.slots) {
      s.target.vw = this.viewW;
      s.target.vh = this.viewH;
    }
  }

  // Cloud density at a point, read back a few frames late (or at once when stepping).
  measure(frame, point, immediate) {
    const { gl } = this;
    // cloudDensity is exactly zero outside this layer. Ground travel and ordinary low
    // flight can return that answer without a framebuffer switch, readback or fence.
    if (point[1] <= frame.uCloud[1] || point[1] >= frame.uCloud[2]) {
      if (this.pending) gl.deleteSync(this.pending);
      this.pending = null;
      this.inside = 0;
      return 0;
    }
    const out = new Float32Array(4);
    if (this.pending) {
      const s = gl.clientWaitSync(this.pending, 0, 0);
      if (!immediate && s !== gl.ALREADY_SIGNALED && s !== gl.CONDITION_SATISFIED) return this.inside;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteSync(this.pending);
      this.pending = null;
      this.inside = out[0];
    }
    bindTarget(gl, this.probeTarget);
    const probeProg = this.probeMarked && skyRend.active ? this.probeMarked : this.probe;
    probeProg.use(frame, probeProg === this.probeMarked ? skyRend.uniforms : {}, { uProbe: point });
    fullscreen(gl);
    if (immediate) {
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, out);
      this.inside = out[0];
    } else {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, 16, gl.STREAM_READ);   // fresh storage, so the browser keeps its fast path
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      this.pending = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    }
    return this.inside;
  }

  render(frame, view, post, froxels) {
    const { gl, slots } = this;
    const raw = slots[2];
    const next = slots[this.flip], past = slots[1 - this.flip];
    const skyOn = !!(this.marchMarked && skyRend.active);
    // Use 4-frame quarter-res checkerboard in live flight, full half-res on immediate/reset/active-sky-tear frames.
    const useChecker = !view.immediate && !this.reset && !(skyOn && skyRend.uniforms.uSkyReact > 0.5);
    const BAYER = [[0, 0], [1, 1], [1, 0], [0, 1]];
    const checkerOff = useChecker ? BAYER[this.phase & 3] : [-1, -1];
    const rawW = useChecker ? Math.max(1, Math.ceil(this.viewW / 2)) : this.viewW;
    const rawH = useChecker ? Math.max(1, Math.ceil(this.viewH / 2)) : this.viewH;
    raw.target.vw = rawW;
    raw.target.vh = rawH;
    bindTarget(gl, raw.target);
    (skyOn ? this.marchMarked : this.march).use(frame, skyOn ? skyRend.uniforms : {}, {
      uSceneDist: post.world.dist, uUvScale: post.uvScale,
      uFullCloudSize: [this.viewW, this.viewH], uCheckerOff: checkerOff,
    });
    fullscreen(gl);

    const wind = frame.uWind || [0, 0];
    const windDelta = this.prevWind && !this.reset ? [wind[0] - this.prevWind[0], wind[1] - this.prevWind[1]] : [0, 0];
    this.prevWind = [wind[0], wind[1]];
    bindTarget(gl, next.target);
    const useSteady = skyOn && !this.disableSkyReject ? this.steadyMarked : this.steady;
    useSteady.use(frame, skyOn && !this.disableSkyReject ? skyRend.uniforms : {}, {
      uRaw: raw.color, uRawDist: raw.dist, uPast: past.color, uPastDist: past.dist,
      uSceneDist: post.world.dist, uUvScale: post.uvScale,
      uReset: this.reset ? 1 : 0,
      uCloudSize: [this.viewW, this.viewH], uRawSize: [rawW, rawH],
      uCheckerOff: checkerOff, uWindDelta: windDelta,
      uPrevCloudScale: this.prevUvScale,
    });
    fullscreen(gl);
    if (skyOn) skyRend.onFrame();
    bindTarget(gl, post.scene.target);
    this.join.use({
      uColor: post.world.tex, uDist: post.world.dist, uUvScale: post.uvScale,
      uCloudColor: next.color, uCloudDist: next.dist, uCloudSize: [this.viewW, this.viewH],
      ...(froxels ? froxels.uniforms : {}),
    });
    fullscreen(gl);
    this.prevUvScale = [...this.uvScale];
    this.flip = 1 - this.flip;
    this.phase = (this.phase + 1) & 3;
    this.reset = false;
  }
}
