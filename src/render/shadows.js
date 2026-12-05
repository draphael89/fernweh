// Sun shadows near the traveller: three nested square maps looking along the light, each
// drawn by asking every solid that can cast to draw itself from the sun's side. Terrain is
// left out; the mountains shade by their own, longer-reaching method.
import { texture, bindTarget } from '../gl/gl.js';
import { V, clamp, smoothstep, frustumPlanes } from '../core/math.js';

export const SHADOW_SIZE = 2048;
const REACH = [13, 48, 190];          // half-width of each map, metres
const AHEAD = [0.62, 0.62, 0.5];      // how far each is pushed along the view, in half-widths
const EVERY = [1, 2, 4];              // how often each is redrawn, in frames
const DEPTH = 420;                    // metres either side of the centre along the light

export class Shadows {
  constructor(gl, device = null) {
    this.gl = gl;
    this.size = device?.shadowSize ?? SHADOW_SIZE;
    this.cascades = device?.shadowCascades ?? 3;
    const format = device?.shadowFormat ?? 'depth32f';
    this.reach = this.cascades === 2 ? [16, 72] : REACH;
    this.ahead = this.cascades === 2 ? [0.62, 0.58] : AHEAD;
    this.every = this.cascades === 2 ? [1, 2] : EVERY;
    this.map = texture(gl, { w: this.size, h: this.size, d: this.cascades, array: true, format, filter: 'linear' });
    this.empty = texture(gl, { w: 1, h: 1, d: this.cascades, array: true, format, filter: 'linear' });
    this.fbs = Array.from({ length: this.cascades }, (_, layer) => {
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, this.map.tex, 0, layer);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Shadow framebuffer incomplete');
      return fb;
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl._target = null;
    this.centres = Array(this.cascades).fill(null);
    this.keys = Array(this.cascades).fill(null);
    this.mats = Array.from({ length: 3 }, () => new Float32Array(16));
    this.frame = 0;
    this.stats = { drawn: 0 };
  }

  // A matrix taking camera-relative points into the clip cube of map k.
  matrix(k, cam) {
    const { right, up, light } = this.keys[k];
    const c = V.sub(cam, this.centres[k]);
    const h = this.reach[k];
    const m = this.mats[k];
    const rows = [
      [right[0] / h, right[1] / h, right[2] / h, V.dot(right, c) / h],
      [up[0] / h, up[1] / h, up[2] / h, V.dot(up, c) / h],
      [-light[0] / DEPTH, -light[1] / DEPTH, -light[2] / DEPTH, -V.dot(light, c) / DEPTH],
      [0, 0, 0, 1],
    ];
    for (let col = 0; col < 4; col++) for (let row = 0; row < 4; row++) m[col * 4 + row] = rows[row][col];
    return m;
  }

  place(k, view, light) {
    const cam = view.camera.pos, forward = view.camera.forward;
    const flat = V.norm([forward[0], 0, forward[2]]);
    const h = this.reach[k];
    let centre = V.mad(cam, flat, h * this.ahead[k]);
    const right = V.norm(V.cross(Math.abs(light[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0], light));
    const up = V.cross(light, right);
    // Move only by whole texels, so shadow edges do not crawl.
    const texel = (2 * h) / this.size;
    const x = V.dot(centre, right), y = V.dot(centre, up);
    centre = V.mad(V.mad(centre, right, Math.round(x / texel) * texel - x), up, Math.round(y / texel) * texel - y);
    this.centres[k] = centre;
    this.keys[k] = { right, up, light };
  }

  uniforms(cam, strength) {
    const last = this.cascades - 1;
    return {
      uSunMap: this.map,
      uSunMat0: this.centres[0] ? this.matrix(0, cam) : this.mats[0],
      uSunMat1: this.centres[1] ? this.matrix(1, cam) : this.mats[1],
      uSunMat2: this.cascades > 2 && this.centres[2] ? this.matrix(2, cam) : this.mats[last],
      uSunReach: [this.reach[last], DEPTH, this.size, strength],
      uOrtho: 0,
    };
  }

  // Draws the maps for this view and returns what lit shaders need to read them.
  render(frame, view, solids, { enabled = true, immediate = false, floor = null } = {}) {
    const { gl } = this;
    const sky = view.sky;
    const sunUp = sky.sun[1] > -0.04;
    const light = V.norm(sunUp ? sky.sun : sky.moon);
    // Under a lid of cloud the light comes from everywhere, and shadows go soft and faint.
    const overcast = smoothstep(0.62, 0.9, sky.coverage);
    const strength = enabled ? smoothstep(0.02, 0.12, light[1]) * (sunUp ? 1 : 0.8) * (1 - 0.75 * overcast) : 0;
    const groundFloor = view.floor ?? floor ?? 0;
    if (strength <= 0 || view.camera.pos[1] - groundFloor > 900) return this.uniforms(view.camera.pos, 0);
    this.frame++;
    const prevTarget = gl._target;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.6, 3.0);
    this.stats.drawn = 0;
    for (let k = 0; k < this.cascades; k++) {
      if (!immediate && this.centres[k] && (this.frame + k) % this.every[k] !== 0) continue;
      this.place(k, view, light);
      const m = this.matrix(k, view.camera.pos);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbs[k]);
      gl.viewport(0, 0, this.size, this.size);
      gl.clearDepth(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const seen = {
        ...frame,
        uViewProj: m, uOrtho: 1, uJitter: [0, 0], uPixelAngle: this.reach[k] / 600,
        uSunMap: this.empty, uSunReach: [0, 1, 1, 0], uSunMat0: m, uSunMat1: m, uSunMat2: m,
      };
      // Only the sides: anything toward the sun may cast, however high (see project()).
      const planes = frustumPlanes(m).slice(0, 4);
      for (const s of solids) s.drawShadow?.(seen, view, planes, k);
      this.stats.drawn++;
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    bindTarget(gl, prevTarget);
    return this.uniforms(view.camera.pos, clamp(strength));
  }
}
