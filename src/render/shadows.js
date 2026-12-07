// Sun shadows near the traveller: three nested square maps looking along the light, each
// drawn by asking every solid that can cast to draw itself from the sun's side. Terrain is
// left out; the mountains shade by their own, longer-reaching method.
import { texture } from '../gl/gl.js';
import { V, clamp, smoothstep, frustumPlanes } from '../core/math.js';

export const SHADOW_SIZE = 2048;      // texels across each map, unless the maker asks for fewer
const REACH = [13, 48, 190];          // half-width of each map, metres
const AHEAD = [0.62, 0.62, 0.5];      // how far each is pushed along the view, in half-widths
const EVERY = [1, 2, 6];              // how often each is redrawn, in frames
const DEPTH = 420;                    // metres either side of the centre along the light
// Off-range matrix forces shadowCascade/sunShadow to bypass an unrendered cascade cleanly.
const OFF_MAT = new Float32Array([
  1e-4, 0, 0, 0,
  0, 1e-4, 0, 0,
  0, 0, 1e-4, 0,
  100, 100, 100, 1,
]);

export class Shadows {
  constructor(gl, size = SHADOW_SIZE) {
    this.gl = gl;
    this.size = size;
    this.map = texture(gl, { w: size, h: size, d: 3, array: true, format: 'depth32f', filter: 'linear' });
    this.empty = texture(gl, { w: 1, h: 1, d: 3, array: true, format: 'depth32f', filter: 'linear' });
    this.fbs = [0, 1, 2].map((layer) => {
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, this.map.tex, 0, layer);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Shadow framebuffer incomplete');
      return fb;
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.centres = [null, null, null];
    this.keys = [null, null, null];
    this.lastFwd = [null, null, null];
    this.prevCamFwd = null;
    this.mats = [new Float32Array(16), new Float32Array(16), new Float32Array(16)];
    this.frame = 0;
    this.stats = { drawn: 0 };
  }

  // A matrix taking camera-relative points into the clip cube of map k.
  matrix(k, cam) {
    const { right, up, light } = this.keys[k];
    const c = V.sub(cam, this.centres[k]);
    const h = REACH[k];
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
    const h = REACH[k];
    // Vertically anchor the shadow depth range near the terrain floor so high-altitude flight still casts ground shadows.
    const anchorY = Math.min(cam[1], (view.floor ?? 0) + 150);
    let centre = [cam[0] + flat[0] * h * AHEAD[k], anchorY, cam[2] + flat[2] * h * AHEAD[k]];
    const right = V.norm(V.cross(Math.abs(light[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0], light));
    const up = V.cross(light, right);
    // Move only by whole texels, so shadow edges do not crawl.
    const texel = (2 * h) / this.size;
    const x = V.dot(centre, right), y = V.dot(centre, up);
    centre = V.mad(V.mad(centre, right, Math.round(x / texel) * texel - x), up, Math.round(y / texel) * texel - y);
    this.centres[k] = centre;
    this.lastFwd[k] = [flat[0], flat[2]];
    this.keys[k] = { right, up, light };
  }

  uniforms(cam, strength) {
    return {
      uSunMap: this.map,
      uSunMat0: this.centres[0] ? this.matrix(0, cam) : OFF_MAT,
      uSunMat1: this.centres[1] ? this.matrix(1, cam) : OFF_MAT,
      uSunMat2: this.centres[2] ? this.matrix(2, cam) : OFF_MAT,
      uSunReach: [REACH[2], DEPTH, this.size, strength],
      uOrtho: 0,
    };
  }

  // Draws the maps for this view and returns what lit shaders need to read them.
  render(frame, view, solids, { enabled = true, immediate = false } = {}) {
    const { gl } = this;
    const sky = view.sky;
    const sunUp = sky.sun[1] > -0.04;
    const light = V.norm(sunUp ? sky.sun : sky.moon);
    // Under a lid of cloud the light comes from everywhere, and shadows go soft and faint.
    const overcast = smoothstep(0.62, 0.9, sky.coverage);
    const agl = view.camera.pos[1] - (view.floor ?? 0);
    const altFade = 1 - smoothstep(420, 620, agl);
    const strength = enabled ? smoothstep(0.02, 0.12, light[1]) * (sunUp ? 1 : 0.8) * (1 - 0.75 * overcast) * altFade : 0;
    this.stats.drawn = 0;
    if (strength <= 0) {
      this.centres[0] = this.centres[1] = this.centres[2] = null;
      return this.uniforms(view.camera.pos, 0);
    }
    this.frame++;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.6, 3.0);
    const cam = view.camera.pos, fwd = view.camera.forward;
    const flat = V.norm([fwd[0], 0, fwd[2]]);
    const turning = this.prevCamFwd && (fwd[0] * this.prevCamFwd[0] + fwd[1] * this.prevCamFwd[1] + fwd[2] * this.prevCamFwd[2]) < 0.9995;
    this.prevCamFwd = [fwd[0], fwd[1], fwd[2]];
    // Disable resting half-rate cadence whenever the camera orbits so shadows never lag behind turns.
    const resting = view.playerPos && view.bird.speed < 0.5 && !turning;
    for (let k = 0; k < 3; k++) {
      // Skip tiny 13 m Cascade 0 when high above ground, and bypass it cleanly via OFF_MAT so stale maps are never sampled.
      if (k === 0 && agl > 75) {
        this.centres[0] = null;
        continue;
      }
      const cadence = resting ? EVERY[k] * 2 : EVERY[k];
      // Stagger phases so Cascade 1 (odd frames) and Cascade 2 (even frames) never collide on the same frame.
      const phase = resting ? (1 << k) - 1 : k;
      let forced = immediate || !this.centres[k];
      if (!forced) {
        const lf = this.lastFwd[k];
        const yawTurned = lf && (flat[0] * lf[0] + flat[2] * lf[1]) < 0.94; // > 20 deg rapid turn
        const targetX = cam[0] + flat[0] * REACH[k] * AHEAD[k];
        const targetZ = cam[2] + flat[2] * REACH[k] * AHEAD[k];
        const moved = Math.hypot(targetX - this.centres[k][0], targetZ - this.centres[k][2]) > REACH[k] * 0.45;
        if (yawTurned || moved) forced = true;
      }
      if (!forced && (this.frame + phase) % cadence !== 0) continue;
      this.place(k, view, light);
      const m = this.matrix(k, view.camera.pos);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbs[k]);
      gl.viewport(0, 0, this.size, this.size);
      gl.clearDepth(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const seen = {
        ...frame,
        uViewProj: m, uOrtho: 1, uJitter: [0, 0], uPixelAngle: REACH[k] / 600,
        uSunMap: this.empty, uSunReach: [0, 1, 1, 0], uSunMat0: m, uSunMat1: m, uSunMat2: m,
      };
      // Only the sides: anything toward the sun may cast, however high (see project()).
      const planes = frustumPlanes(m).slice(0, 4);
      for (const s of solids) s.drawShadow?.(seen, view, planes, k);
      this.stats.drawn++;
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    return this.uniforms(view.camera.pos, clamp(strength));
  }
}
