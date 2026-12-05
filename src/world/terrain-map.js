// The land lives in GPU textures: nested squares around the traveller, each twice the
// size of the last. Collision and placement read the same texels back.
import { cutDrop } from './carving.js';
import { IceMap } from './ice-map.js';
import { program, texture, target, bindTarget, fullscreen } from '../gl/gl.js';
import { TERRAIN_GEN_FS } from '../shaders/terrain-gen.js';
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { WORLD_GLSL } from '../shaders/world.js';

export const LEVELS = 7;
const SIZE = 1024;
const TEXEL0 = 2;
const SNAP = 64;
const QUERY_MAX = 1024;

const SHIFT_SHADE_FS = `
uniform sampler2DArray uShade;
uniform int uLevel;
uniform ivec2 uShift;
out vec2 oShade;
void main() {
  ivec2 q = clamp(ivec2(gl_FragCoord.xy) + uShift, ivec2(0), ivec2(${SIZE - 1}));
  oShade = texelFetch(uShade, ivec3(q, uLevel), 0).rg;
}`;

const SHADE_FS = `
${COMMON}
${BIOME_GLSL}
${WORLD_GLSL}
uniform int uLevel;
uniform vec3 uKeyDir;
out vec2 oShade;
void main() {
  float texel = uClip[uLevel].w;
  vec2 p = uClip[uLevel].xy + gl_FragCoord.xy * texel;
  float h0 = texelFetch(uHeight, ivec3(ivec2(gl_FragCoord.xy), uLevel), 0).x;
  float len = max(length(uKeyDir.xz), 1e-4);
  vec2 dir = uKeyDir.xz / len;
  float rise = max(uKeyDir.y, 0.0) / len;
  float best = -4000.0;
  float t = texel * 1.5;
  for (int i = 0; i < 48; i++) {
    float lod = max(float(uLevel), log2(max(t * 0.045, 2.0) / 2.0));
    float h = max(terrainAt(p + dir * t, lod).x, 0.0);
    best = max(best, h - t * rise - max(h0, 0.0));
    t += max(texel * 1.25, t * 0.115);
    if (t > 24000.0 || max(h0, 0.0) + t * rise > 3000.0) break;
  }
  float occ = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7853982 + 0.39;
    vec2 d = vec2(cos(a), sin(a));
    float m = 0.0;
    for (int k = 0; k < 3; k++) {
      float r = k == 0 ? max(texel * 2.5, 22.0) : k == 1 ? max(texel * 7.0, 95.0) : max(texel * 18.0, 430.0);
      float h = terrainAt(p + d * r, float(uLevel + k)).x;
      m = max(m, (max(h, 0.0) - max(h0, 0.0)) / r);
    }
    occ += m / sqrt(1.0 + m * m);
  }
  oShade = vec2(best, clamp(1.0 - occ / 8.0 * 1.15, 0.12, 1.0));
}`;

class Probe {
  constructor(gl, owner, size, texel) {
    Object.assign(this, { gl, owner, size, texel });
    this.tex = texture(gl, { w: size, h: size, format: 'rgba32f', filter: 'nearest' });
    this.target = target(gl, [this.tex]);
    this.pbo = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, size * size * 16, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.data = new Float32Array(size * size * 4);
    this.origin = null;
    this.pending = null;
    this.version = 0;
  }

  update(x, z, immediate) {
    const { gl, size, texel } = this;
    if (this.pending && !immediate) {
      const s = gl.clientWaitSync(this.pending.sync, 0, 0);
      if (s === gl.WAIT_FAILED) {
        gl.deleteSync(this.pending.sync);
        this.pending = null;
      } else if (s !== gl.ALREADY_SIGNALED && s !== gl.CONDITION_SATISFIED) {
        return;
      } else {
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.data);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.deleteSync(this.pending.sync);
        this.origin = this.pending.origin;
        this.pending = null;
        this.version++;
      }
    }
    const step = texel * Math.max(1, size >> 3);
    const cx = Math.round(x / step) * step;
    const cz = Math.round(z / step) * step;
    const origin = [cx - (size / 2 + 0.5) * texel, cz - (size / 2 + 0.5) * texel];
    if (this.origin && this.origin[0] === origin[0] && this.origin[1] === origin[1]) return;
    this.owner.generate(this.target, origin, texel);
    if (immediate || !this.origin) {
      if (this.pending) gl.deleteSync(this.pending.sync);
      this.pending = null;
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, this.data);
      this.origin = origin;
      this.version++;
    } else {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, size * size * 16, gl.STREAM_READ);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (sync) this.pending = { origin, sync };
      gl.flush();
    }
  }

  // Bilinear sample of all four channels, or null outside the window.
  sample(x, z) {
    if (!this.origin) return null;
    const { size, texel, data } = this;
    const fx = (x - this.origin[0]) / texel - 0.5;
    const fz = (z - this.origin[1]) / texel - 0.5;
    if (fx < 0 || fz < 0 || fx >= size - 1 || fz >= size - 1) return null;
    const i = Math.floor(fx), j = Math.floor(fz);
    const u = fx - i, v = fz - j;
    const out = [0, 0, 0, 0];
    const a = (j * size + i) * 4, b = a + 4, c = a + size * 4, d = c + 4;
    for (let k = 0; k < 4; k++) {
      out[k] = (data[a + k] * (1 - u) + data[b + k] * u) * (1 - v) + (data[c + k] * (1 - u) + data[d + k] * u) * v;
    }
    return out;
  }
}

export class TerrainMap {
  constructor(gl, seed) {
    this.gl = gl;
    this.seed = seed >>> 0;
    this.carved = this.seed === 42;     // off only to judge what the cut does
    this.gen = program(gl, 'terrain-gen', null, TERRAIN_GEN_FS);
    this.bake = program(gl, 'terrain-shade', null, SHADE_FS);
    this.shift = program(gl, 'terrain-shade-shift', null, SHIFT_SHADE_FS);
    this.height = texture(gl, { w: SIZE, h: SIZE, d: LEVELS, array: true, format: 'rgba32f' });
    this.nextHeight = texture(gl, { w: SIZE, h: SIZE, format: 'rgba32f', filter: 'nearest' });
    this.nextHeightTarget = target(gl, [this.nextHeight]);
    this.shade = texture(gl, { w: SIZE, h: SIZE, d: LEVELS, array: true, format: 'rg32f' });
    this.nextShade = texture(gl, { w: SIZE, h: SIZE, format: 'rg32f', filter: 'nearest' });
    this.nextShadeTarget = target(gl, [this.nextShade]);
    this.heightTargets = [];
    this.shadeTargets = [];
    for (let l = 0; l < LEVELS; l++) {
      this.heightTargets.push(target(gl, [[this.height, l]]));
      this.shadeTargets.push(target(gl, [[this.shade, l]]));
    }
    this.clip = new Float32Array(LEVELS * 4);
    this.centers = Array(LEVELS).fill(null);
    this.shadeDir = Array(LEVELS).fill(null);
    this.shadeQueue = Array(LEVELS).fill(null);
    this.shadeWait = Array(LEVELS).fill(0);
    this.points = texture(gl, { w: QUERY_MAX, h: 1, format: 'rg32f', filter: 'nearest' });
    this.queryTex = texture(gl, { w: QUERY_MAX, h: 1, format: 'rgba32f', filter: 'nearest' });
    this.queryTarget = target(gl, [this.queryTex]);
    this.fine = new Probe(gl, this, 128, 2);
    this.wide = new Probe(gl, this, 192, 48);
    this.shadeCursor = 0;
    this.bedPatchCache = new Map();
    this.bedPbo = null;
    this.bedPending = null;
  }

  generate(dest, origin, texel) {
    const { gl } = this;
    bindTarget(gl, dest);
    this.gen.use({ uSeed: this.seed, uMode: 0, uOrigin: origin, uTexel: texel, uPoints: this.points });
    fullscreen(gl);
  }

  // Recentring by one snap exposes a 64-texel strip in a 1024-texel layer. The rest
  // contains exactly the same world samples. Assemble the new layer offscreen so nobody
  // reads an atlas with half its texels in the old coordinate system.
  moveHeight(level, cx, cz, origin, texel) {
    const { gl } = this;
    const previous = this.centers[level];
    const dx = previous ? Math.round((cx - previous[0]) / texel) : SIZE;
    const dz = previous ? Math.round((cz - previous[1]) / texel) : SIZE;
    const w = SIZE - Math.abs(dx), h = SIZE - Math.abs(dz);
    const dest = this.heightTargets[level];
    if (w * h < SIZE * SIZE / 2 || w <= 0 || h <= 0) {
      this.generate(dest, origin, texel);
      return { full: true, dx, dz, x: 0, z: 0, w: SIZE, h: SIZE };
    }
    const x = Math.max(-dx, 0), z = Math.max(-dz, 0);
    bindTarget(gl, dest);
    gl.bindTexture(gl.TEXTURE_2D, this.nextHeight.tex);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, x, z, Math.max(dx, 0), Math.max(dz, 0), w, h);
    bindTarget(gl, this.nextHeightTarget);
    this.gen.use({ uSeed: this.seed, uMode: 0, uOrigin: origin, uTexel: texel, uPoints: this.points });
    gl.enable(gl.SCISSOR_TEST);
    if (dx) {
      gl.scissor(dx > 0 ? w : 0, 0, Math.abs(dx), SIZE);
      fullscreen(gl);
    }
    if (dz) {
      gl.scissor(x, dz > 0 ? h : 0, w, Math.abs(dz));
      fullscreen(gl);
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.height.tex);
    gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, level, 0, 0, SIZE, SIZE);
    return { full: false, dx, dz, x, z, w, h };
  }

  // Shifts existing shade texels by (dx, dz) so deferring SHADE_FS to the next frame causes zero shadow pop.
  shiftShade(level, dx, dz) {
    const { gl } = this;
    bindTarget(gl, this.nextShadeTarget);
    this.shift.use({ uShade: this.shade, uLevel: level, uShift: [dx, dz] });
    fullscreen(gl);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.nextShadeTarget.fb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.shadeTargets[level].fb);
    gl.blitFramebuffer(0, 0, SIZE, SIZE, 0, 0, SIZE, SIZE, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  }

  bakeShade(level, keyDir, strip = null) {
    const { gl } = this;
    bindTarget(gl, this.shadeTargets[level]);
    this.bake.use({ uSeed: this.seed, uHeight: this.height, uClip: this.clip, uLevel: level, uKeyDir: keyDir });
    if (strip && !strip.full) {
      gl.enable(gl.SCISSOR_TEST);
      if (strip.dx) {
        gl.scissor(strip.dx > 0 ? strip.w : 0, 0, Math.abs(strip.dx), SIZE);
        fullscreen(gl);
      }
      if (strip.dz) {
        gl.scissor(strip.x, strip.dz > 0 ? strip.h : 0, strip.w, Math.abs(strip.dz));
        fullscreen(gl);
      }
      gl.disable(gl.SCISSOR_TEST);
    } else {
      fullscreen(gl);
      this.shadeDir[level] = [...keyDir];
    }
  }

  // Synchronous height queries, for placing things. Returns [{h, ridge, temp, moist}].
  query(list, texel = 8) {
    const { gl } = this;
    const out = [];
    for (let at = 0; at < list.length; at += QUERY_MAX) {
      const part = list.slice(at, at + QUERY_MAX);
      const input = new Float32Array(part.length * 2);
      part.forEach((p, i) => input.set(p, i * 2));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.points.tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, part.length, 1, gl.RG, gl.FLOAT, input);
      bindTarget(gl, this.queryTarget);
      gl.viewport(0, 0, part.length, 1);
      this.gen.use({ uSeed: this.seed, uMode: 1, uOrigin: [0, 0], uTexel: texel, uPoints: this.points });
      fullscreen(gl);
      const data = new Float32Array(part.length * 4);
      gl.readPixels(0, 0, part.length, 1, gl.RGBA, gl.FLOAT, data);
      for (let i = 0; i < part.length; i++) {
        out.push({ h: data[i * 4], ridge: data[i * 4 + 1], temp: data[i * 4 + 2], moist: data[i * 4 + 3] });
      }
    }
    return out;
  }

  // Keep the nested squares centred. `all` rebuilds everything that is stale at once.
  update(x, z, keyDir, { all = false, immediate = false } = {}) {
    const { gl } = this;
    const stale = [];
    for (let l = LEVELS - 1; l >= 0; l--) {
      const texel = TEXEL0 * 2 ** l;
      const snap = texel * SNAP;
      const c = this.centers[l];
      if (!c || Math.abs(x - c[0]) > snap * 0.8 || Math.abs(z - c[1]) > snap * 0.8) stale.push(l);
    }
    const first = this.centers.some((c) => !c);
    const doing = all || first ? stale : stale.slice(-1); // finest first when rationed
    this.regens = (this.regens || 0) + doing.length;
    for (const l of doing) {
      const texel = TEXEL0 * 2 ** l;
      const snap = texel * SNAP;
      const cx = Math.round(x / snap) * snap;
      const cz = Math.round(z / snap) * snap;
      const origin = [cx - (SIZE / 2 + 0.5) * texel, cz - (SIZE / 2 + 0.5) * texel];
      const shift = this.moveHeight(l, cx, cz, origin, texel);
      this.clip.set([origin[0], origin[1], 1 / (SIZE * texel), texel], l * 4);
      this.centers[l] = [cx, cz];
      if (all || first || immediate) {
        this.shadeDir[l] = null;
        this.shadeQueue[l] = 'full';
      } else if (!shift.full && this.shadeDir[l]) {
        this.shiftShade(l, shift.dx, shift.dz);
        this.shadeQueue[l] = this.shadeQueue[l] ? 'full' : shift;
      } else {
        this.shadeDir[l] = null;
        this.shadeQueue[l] = 'full';
      }
      this.shadeWait[l] = 0;
    }

    // Shadows: on boot/teleport/stepped bake everything immediately; during live play split
    // SHADE_FS off moveHeight frames (deferring by 1+ frame) so they never collide!
    if (all || first || immediate) {
      for (let l = LEVELS - 1; l >= 0; l--) {
        const d = this.shadeDir[l];
        if (!d || this.shadeQueue[l] || d[0] * keyDir[0] + d[1] * keyDir[1] + d[2] * keyDir[2] < 0.99998) {
          this.bakeShade(l, keyDir, null);
          this.shadeQueue[l] = null;
          this.shadeWait[l] = 0;
        }
      }
    } else {
      let oldest = -1, oldestWait = 0;
      for (let l = 0; l < LEVELS; l++) {
        if (this.shadeQueue[l] || !this.shadeDir[l]) {
          this.shadeWait[l]++;
          if (this.shadeWait[l] > oldestWait) { oldestWait = this.shadeWait[l]; oldest = l; }
        }
      }
      // Run at most one SHADE_FS pass on frames without moveHeight (or if a level waited >= 3 frames).
      if (doing.length === 0 || oldestWait >= 3) {
        let pick = oldestWait >= 3 ? oldest : -1;
        if (pick < 0) {
          for (let l = 0; l < LEVELS; l++) {
            if (this.shadeQueue[l] || !this.shadeDir[l]) { pick = l; break; }
          }
        }
        if (pick < 0 && doing.length === 0) {
          const l = this.shadeCursor++ % LEVELS;
          const d = this.shadeDir[l];
          if (!d || d[0] * keyDir[0] + d[1] * keyDir[1] + d[2] * keyDir[2] < 0.99998) pick = l;
        }
        if (pick >= 0) {
          const job = this.shadeQueue[pick];
          const d = this.shadeDir[pick];
          const sunStable = d && d[0] * keyDir[0] + d[1] * keyDir[1] + d[2] * keyDir[2] >= 0.9995;
          this.bakeShade(pick, keyDir, job && job !== 'full' && sunStable ? job : null);
          this.shadeQueue[pick] = null;
          this.shadeWait[pick] = 0;
        }
      }
    }

    this.pollBedPatch(immediate);
    this.fine.update(x, z, immediate);
    this.wide.update(x, z, immediate);
    return doing.length;
  }

  // Land height under a point (may be below sea level).
  heightAt(x, z) {
    const s = this.fine.sample(x, z) || this.wide.sample(x, z);
    return s ? s[0] - this.cutAt(x, z) : -50;
  }

  // Follow one outgoing click through the collision terrain. The sonar's 240 m
  // beam fits in one 256 m patch if it travels past the resident two-metre probe.
  soundSeabed(body, direction, reach) {
    const [dx, dy, dz] = direction;
    const end = dy > 0 ? Math.min(reach, -body.y / dy) : reach;
    let patch;
    const bed = (x, z) => {
      if (!patch) {
        const sample = this.fine.sample(x, z);
        if (sample) return sample[0] - this.cutAt(x, z);
        patch = this.readBedPatch(body.x + dx * end / 2, body.z + dz * end / 2);
      }
      return patch(x, z);
    };
    const clearance = d => body.y + d * dy - bed(body.x + d * dx, body.z + d * dz);
    for (let lo = 0; lo < end;) {
      let hi = Math.min(lo + TEXEL0 / 2, end);
      if (clearance(hi) <= 0) {
        for (let i = 0; i < 6; i++) {
          const middle = (lo + hi) / 2;
          if (clearance(middle) > 0) lo = middle;
          else hi = middle;
        }
        const x = body.x + hi * dx, z = body.z + hi * dz;
        const slope = Math.hypot(bed(x + 1, z) - bed(x - 1, z), bed(x, z + 1) - bed(x, z - 1)) / 2;
        return { kind: slope > .8 ? 'rockFace' : 'seabed', x, y: body.y + hi * dy, z };
      }
      lo = hi;
    }
    return null;
  }

  // Take one sounding sheet from the resident 16 m terrain level when the journal opens.
  // Each entry is the elevation at a texel centre, in the same north-up grid as the sea.
  surveySeabed(x, z, yaw = 0) {
    const level = 3, step = TEXEL0 * (1 << level), size = 81, half = (size - 1) / 2;
    const left = (Math.round(x / step) - half) * step;
    const top = (Math.round(z / step) - half) * step;
    const ix = Math.round((left - this.clip[level * 4]) / step - 0.5);
    const iz = Math.round((top - this.clip[level * 4 + 1]) / step - 0.5);
    const elevations = new Float32Array(size * size);
    const { gl } = this, previous = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    if (this.centers[level] && ix >= 0 && iz >= 0 && ix + size <= SIZE && iz + size <= SIZE) {
      const pixels = new Float32Array(size * size * 4);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.heightTargets[level].fb);
      gl.readPixels(ix, iz, size, size, gl.RGBA, gl.FLOAT, pixels);
      for (let i = 0; i < elevations.length; i++) elevations[i] = pixels[i * 4];
    } else {
      // The player can open the journal on the first frame after a distant relocation.
      const draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), viewport = gl.getParameter(gl.VIEWPORT);
      const points = Array.from(elevations, (_, i) => [left + i % size * step, top + Math.floor(i / size) * step]);
      this.query(points, step).forEach((sample, i) => { elevations[i] = sample.h; });
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
      gl.viewport(...viewport);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, previous);
    for (let i = 0; i < elevations.length; i++) {
      elevations[i] -= this.cutAt(left + i % size * step, top + Math.floor(i / size) * step);
    }
    // The chart covers a coastline. Its forward section must also resolve thin
    // rock ribs that fall between 16 m chart texels. Two 256 m patches cover
    // the 400 m line at collision resolution, even on a diagonal bearing.
    const headingX = Math.sin(yaw), headingZ = -Math.cos(yaw);
    const reach = 400, profile = new Float32Array(reach / TEXEL0 + 1);
    for (let start = 0; start < reach; start += reach / 2) {
      const middle = start + reach / 4;
      const bed = this.readBedPatch(x + headingX * middle, z + headingZ * middle);
      for (let d = start; d <= start + reach / 2; d += TEXEL0) {
        profile[d / TEXEL0] = Math.max(0, -bed(x + d * headingX, z + d * headingZ));
      }
    }
    return { left, top, size, step, elevations, profile };
  }

  // How far a solid floe extends below the surface, in metres. Warm water
  // and land never allocate a texture or request a readback.
  iceDraftAt(x, z, sample = this.fine.sample(x, z) || this.wide.sample(x, z)) {
    if (!sample || sample[0] >= 0 || sample[2] >= 0.35) return 0;
    this.iceMap ??= new IceMap(this);
    return this.iceMap.draftAt(x, z);
  }

  footingAt(x, z) {
    const sample = this.fine.sample(x, z) || this.wide.sample(x, z);
    const bed = sample ? sample[0] - this.cutAt(x, z) : -50;
    return bed < 0 && this.iceDraftAt(x, z, sample) ? 0 : bed;
  }

  patchSampler(x0, z0, size, texel, data) {
    return (px, pz) => {
      const fx = Math.max(0, Math.min(size - 1.0001, (px - x0) / texel));
      const fz = Math.max(0, Math.min(size - 1.0001, (pz - z0) / texel));
      const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
      const a = (j * size + i) * 4, b = a + size * 4;
      return (data[a] * (1 - u) + data[a + 4] * u) * (1 - v) +
        (data[b] * (1 - u) + data[b + 4] * u) * v - this.cutAt(px, pz);
    };
  }

  cacheBedPatch(key, x0, z0, size, texel, pixels) {
    const copy = new Float32Array(pixels);
    this.bedPatchCache.set(key, { x0, z0, size, texel, data: copy });
    if (this.bedPatchCache.size > 12) this.bedPatchCache.delete(this.bedPatchCache.keys().next().value);
    return copy;
  }

  // Poll any in-flight async PBO bed-patch readback without stalling the GPU.
  pollBedPatch(wait = false) {
    if (!this.bedPending) return false;
    const { gl } = this;
    const p = this.bedPending;
    const s = gl.clientWaitSync(p.sync, 0, 0);
    if (s === gl.WAIT_FAILED) {
      gl.deleteSync(p.sync);
      this.bedPending = null;
      return false;
    }
    if (!wait && s !== gl.ALREADY_SIGNALED && s !== gl.CONDITION_SATISFIED) return false;
    const data = new Float32Array(p.size * p.size * 4);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.bedPbo);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, data);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteSync(p.sync);
    this.bedPending = null;
    this.bedPatchCache.set(p.key, { x0: p.x0, z0: p.z0, size: p.size, texel: p.texel, data });
    if (this.bedPatchCache.size > 12) this.bedPatchCache.delete(this.bedPatchCache.keys().next().value);
    return true;
  }

  // Non-blocking async PBO path: returns a cached sampler if ready, otherwise starts an
  // orphaned-PBO GPU readback and returns null until complete.
  readBedPatchAsync(x, z) {
    const { gl, fine } = this, size = fine.size, texel = fine.texel;
    const x0 = (Math.round(x / texel) - size / 2) * texel;
    const z0 = (Math.round(z / texel) - size / 2) * texel;
    const key = `${x0},${z0}`;
    this.pollBedPatch(false);
    const hit = this.bedPatchCache.get(key);
    if (hit) return this.patchSampler(hit.x0, hit.z0, hit.size, hit.texel, hit.data);
    if (this.bedPending) return null;
    const ix = Math.round((x0 - this.clip[0]) / texel - 0.5);
    const iz = Math.round((z0 - this.clip[1]) / texel - 0.5);
    const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    const bytes = size * size * 16;
    this.bedPbo ||= gl.createBuffer();
    if (this.centers[0] && ix >= 0 && iz >= 0 && ix + size <= SIZE && iz + size <= SIZE) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.heightTargets[0].fb);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.bedPbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
      gl.readPixels(ix, iz, size, size, gl.RGBA, gl.FLOAT, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    } else {
      const draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), viewport = gl.getParameter(gl.VIEWPORT);
      this.generate(fine.target, [x0 - texel / 2, z0 - texel / 2], texel);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fine.target.fb);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.bedPbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
      gl.viewport(...viewport);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (sync) this.bedPending = { key, x0, z0, size, texel, sync };
    gl.flush();
    return null;
  }

  // A landmark can first be seen beyond the CPU's 128 m fine probe. Read the
  // actual 2 m terrain texels once when choosing a foundation, so the choice is
  // independent of the swimmer's approach. Consults async PBO cache first.
  readBedPatch(x, z) {
    const { gl, fine } = this, size = fine.size, texel = fine.texel;
    const x0 = (Math.round(x / texel) - size / 2) * texel;
    const z0 = (Math.round(z / texel) - size / 2) * texel;
    const key = `${x0},${z0}`;
    this.pollBedPatch(false);
    const hit = this.bedPatchCache.get(key);
    if (hit) return this.patchSampler(hit.x0, hit.z0, hit.size, hit.texel, hit.data);
    if (this.bedPending && this.bedPending.key === key) {
      this.pollBedPatch(true);
      const ready = this.bedPatchCache.get(key);
      if (ready) return this.patchSampler(ready.x0, ready.z0, ready.size, ready.texel, ready.data);
    }
    const ix = Math.round((x0 - this.clip[0]) / texel - 0.5);
    const iz = Math.round((z0 - this.clip[1]) / texel - 0.5);
    const data = this.footingPixels ??= new Float32Array(size * size * 4);
    const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    if (this.centers[0] && ix >= 0 && iz >= 0 && ix + size <= SIZE && iz + size <= SIZE) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.heightTargets[0].fb);
      gl.readPixels(ix, iz, size, size, gl.RGBA, gl.FLOAT, data);
    } else {
      // Explicit remote queries and teleports can precede a clipmap recenter.
      const draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), viewport = gl.getParameter(gl.VIEWPORT);
      this.generate(fine.target, [x0 - texel / 2, z0 - texel / 2], texel);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, data);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
      gl.viewport(...viewport);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    const cached = this.cacheBedPatch(key, x0, z0, size, texel, data);
    return this.patchSampler(x0, z0, size, texel, cached);
  }

  // How deep the carved trench is under a point (src/world/carving.js).
  cutAt(x, z) {
    return this.carved ? cutDrop(x, z) : 0;
  }

  // The surface a bird can hit: land or sea.
  surfaceAt(x, z) {
    return Math.max(this.heightAt(x, z), 0);
  }

  infoAt(x, z) {
    const s = this.fine.sample(x, z) || this.wide.sample(x, z);
    return s ? { h: s[0], ridge: s[1], temp: s[2], moist: s[3] } : { h: -50, ridge: 0, temp: 0.5, moist: 0.5 };
  }
}
