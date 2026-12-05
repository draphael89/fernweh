// The cloud passes, and a one-pixel probe that tells the traveller when they are inside one.
import { program, prelink, texture, target, destroyTarget, bindTarget, fullscreen } from '../gl/gl.js';
import { CLOUD_MARCH_FS, CLOUD_STEADY_FS, CLOUD_JOIN_FS, CLOUD_PROBE_FS } from '../shaders/clouds.js';

export class Clouds {
  constructor(gl, device = null) {
    this.gl = gl;
    this.scale = device?.cloudScale ?? 2;
    this.march = program(gl, 'cloud-march', null, CLOUD_MARCH_FS);
    this.steady = program(gl, 'cloud-steady', null, CLOUD_STEADY_FS);
    this.join = program(gl, 'cloud-join', null, CLOUD_JOIN_FS);
    this.probe = program(gl, 'cloud-probe', null, CLOUD_PROBE_FS);
    prelink(gl, [this.march, this.steady, this.join]);
    const tex = texture(gl, { w: 1, h: 1, format: 'rgba32f', filter: 'nearest' });
    this.probeTarget = target(gl, [tex]);
    this.pbo = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, 16, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.pending = null;
    this.probeOut = new Float32Array(4);
    this.inside = 0;
    this.slots = [];
    this.flip = 0;
    this.reset = true;
  }

  resize(w, h) {
    const { gl } = this;
    const hw = Math.max(1, Math.ceil(w / this.scale)), hh = Math.max(1, Math.ceil(h / this.scale));
    for (const s of this.slots) {
      destroyTarget(gl, s.target);
      gl.deleteTexture(s.color.tex);
      if (s.dist) gl.deleteTexture(s.dist.tex);
    }
    const make = (withDist) => {
      const color = texture(gl, { w: hw, h: hh, format: 'rgba16f' });
      if (!withDist) return { color, dist: null, target: target(gl, [color]) };
      const dist = texture(gl, { w: hw, h: hh, format: 'rg32f', filter: 'nearest' });
      return { color, dist, target: target(gl, [color, dist]) };
    };
    this.slots = [make(false), make(false), make(true)];
    this.reset = true;
  }

  // Cloud density at a point, read back a few frames late (or at once when stepping).
  measure(frame, point, immediate) {
    const { gl } = this;
    const base = frame.uCloud ? frame.uCloud[1] : 1500;
    const top = frame.uCloud ? frame.uCloud[2] : 3500;
    if (point[1] < base - 50 || point[1] > top + 50) {
      if (this.pending) {
        gl.deleteSync(this.pending);
        this.pending = null;
      }
      this.inside = 0;
      return 0;
    }
    const out = this.probeOut;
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
    this.probe.use(frame, { uProbe: point });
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

  render(frame, view, post) {
    const { gl, slots } = this;
    const raw = slots[2];
    const next = slots[this.flip], past = slots[1 - this.flip];
    bindTarget(gl, raw.target);
    this.march.use(frame, { uSceneDist: post.world.dist });
    fullscreen(gl);
    bindTarget(gl, next.target);
    this.steady.use(frame, { uRaw: raw.color, uRawDist: raw.dist, uPast: past.color, uReset: this.reset ? 1 : 0 });
    fullscreen(gl);
    bindTarget(gl, post.scene.target);
    this.join.use({ uColor: post.world.tex, uDist: post.world.dist, uCloudColor: next.color, uCloudDist: raw.dist });
    fullscreen(gl);
    this.flip = 1 - this.flip;
    this.reset = false;
  }
}
