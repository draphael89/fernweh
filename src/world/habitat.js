// A coarse map of the living land around a point: height, forest and climate every 12 m,
// computed by the same functions that shape the terrain. The animals think with it.
import { program, texture, target, bindTarget, fullscreen } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { WORLD_GLSL } from '../shaders/world.js';
import { LAND_GLSL } from '../shaders/terrain-gen.js';
import { dominantBiome } from './biomes.js';

export const HAB_SIZE = 384;
export const HAB_TEXEL = 12;
const RECENTRE = 480;

const FS = `
${COMMON}
${BIOME_GLSL}
${LAND_GLSL}
${WORLD_GLSL}
uniform vec2 uHabOrigin;
out vec4 oData;      // height, forest density, temperature, moisture
void main() {
  vec2 p = uHabOrigin + gl_FragCoord.xy * ${HAB_TEXEL.toFixed(1)};
  vec4 t = land(p, 6.0);
  float e = 7.0;
  float hx = land(p + vec2(e, 0.0), 6.0).x, hz = land(p + vec2(0.0, e), 6.0).x;
  float steep = 1.0 - normalize(vec3(t.x - hx, e, t.x - hz)).y;
  oData = vec4(t.x, forestDensity(p, t.x, steep, t.zw), t.z, t.w);
}`;

export class Habitat {
  constructor(gl, seed) {
    this.gl = gl;
    this.seed = seed >>> 0;
    this.program = program(gl, 'habitat', null, FS);
    this.tex = texture(gl, { w: HAB_SIZE, h: HAB_SIZE, format: 'rgba32f', filter: 'nearest' });
    this.target = target(gl, [this.tex]);
    this.pbo = gl.createBuffer();
    this.data = new Float32Array(HAB_SIZE * HAB_SIZE * 4);
    this.origin = null;
    this.centre = null;
    this.pending = null;
    this.version = 0;
  }

  // Keeps the map around (x, z). Immediate waits for the GPU, for stepped and headless runs.
  update(x, z, immediate = false) {
    const { gl } = this;
    if (this.pending) {
      const pc = this.pending.centre;
      if (immediate && (Math.abs(x - pc[0]) >= RECENTRE || Math.abs(z - pc[1]) >= RECENTRE)) {
        // Relocation will overwrite this window immediately; skip draining the stale PBO.
        gl.deleteSync(this.pending.sync);
        this.pending = null;
      } else {
        const s = gl.clientWaitSync(this.pending.sync, 0, 0);
        if (immediate || s === gl.ALREADY_SIGNALED || s === gl.CONDITION_SATISFIED) {
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
          gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.data);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          gl.deleteSync(this.pending.sync);
          this.publish(this.pending.origin, this.pending.centre);
          this.pending = null;
        } else return;
      }
    }
    if (this.centre && Math.abs(x - this.centre[0]) < RECENTRE && Math.abs(z - this.centre[1]) < RECENTRE) return;
    const centre = [Math.round(x / HAB_TEXEL) * HAB_TEXEL, Math.round(z / HAB_TEXEL) * HAB_TEXEL];
    const origin = [centre[0] - (HAB_SIZE / 2 + 0.5) * HAB_TEXEL, centre[1] - (HAB_SIZE / 2 + 0.5) * HAB_TEXEL];
    bindTarget(gl, this.target);
    this.program.use({ uSeed: this.seed, uHabOrigin: origin });
    fullscreen(gl);
    if (immediate || !this.origin) {
      gl.readPixels(0, 0, HAB_SIZE, HAB_SIZE, gl.RGBA, gl.FLOAT, this.data);
      this.publish(origin, centre);
    } else {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, this.data.byteLength, gl.STREAM_READ);
      gl.readPixels(0, 0, HAB_SIZE, HAB_SIZE, gl.RGBA, gl.FLOAT, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      this.pending = { origin, centre, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) };
      gl.flush();
    }
  }

  publish(origin, centre) {
    this.origin = origin;
    this.centre = centre;
    this.version++;
  }

  // One-off CPU snapshot of height and forest around (x, z), reusing this map's shader and FBO
  // without disturbing its live window or allocating a second GPU Habitat.
  snapshot(x, z) {
    const { gl } = this;
    const centreX = Math.round(x / HAB_TEXEL) * HAB_TEXEL;
    const centreZ = Math.round(z / HAB_TEXEL) * HAB_TEXEL;
    const ox = centreX - (HAB_SIZE / 2 + 0.5) * HAB_TEXEL;
    const oz = centreZ - (HAB_SIZE / 2 + 0.5) * HAB_TEXEL;
    bindTarget(gl, this.target);
    this.program.use({ uSeed: this.seed, uHabOrigin: [ox, oz] });
    fullscreen(gl);
    const raw = new Float32Array(HAB_SIZE * HAB_SIZE * 4);
    gl.readPixels(0, 0, HAB_SIZE, HAB_SIZE, gl.RGBA, gl.FLOAT, raw);
    const hf = new Float32Array(HAB_SIZE * HAB_SIZE * 2);
    for (let i = 0, j = 0; j < hf.length; i += 4, j += 2) {
      hf[j] = raw[i];
      hf[j + 1] = raw[i + 1];
    }
    return {
      height(a, b) {
        const fx = (a - ox) / HAB_TEXEL - 0.5, fz = (b - oz) / HAB_TEXEL - 0.5;
        if (!(fx >= 0 && fz >= 0 && fx < HAB_SIZE - 1 && fz < HAB_SIZE - 1)) return -80;
        const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
        const k = (j * HAB_SIZE + i) * 2, c = k + HAB_SIZE * 2;
        return (hf[k] * (1 - u) + hf[k + 2] * u) * (1 - v) + (hf[c] * (1 - u) + hf[c + 2] * u) * v;
      },
      forest(a, b) {
        const i = Math.round((a - ox) / HAB_TEXEL - 0.5);
        const j = Math.round((b - oz) / HAB_TEXEL - 0.5);
        return i < 1 || j < 1 || i >= HAB_SIZE - 1 || j >= HAB_SIZE - 1 ? 0 : hf[(j * HAB_SIZE + i) * 2 + 1];
      },
    };
  }

  index(x, z) {
    if (!this.origin) return -1;
    const i = Math.round((x - this.origin[0]) / HAB_TEXEL - 0.5);
    const j = Math.round((z - this.origin[1]) / HAB_TEXEL - 0.5);
    return i < 1 || j < 1 || i >= HAB_SIZE - 1 || j >= HAB_SIZE - 1 ? -1 : (j * HAB_SIZE + i) * 4;
  }

  covers(x, z) {
    return this.index(x, z) >= 0;
  }

  // Bilinear land height; deep water outside the map, so nothing wanders off the edge.
  height(x, z) {
    if (!this.origin) return -80;
    const fx = (x - this.origin[0]) / HAB_TEXEL - 0.5, fz = (z - this.origin[1]) / HAB_TEXEL - 0.5;
    if (!(fx >= 0 && fz >= 0 && fx < HAB_SIZE - 1 && fz < HAB_SIZE - 1)) return -80;
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, d = this.data;
    const a = (j * HAB_SIZE + i) * 4, c = a + HAB_SIZE * 4;
    return (d[a] * (1 - u) + d[a + 4] * u) * (1 - v) + (d[c] * (1 - u) + d[c + 4] * u) * v;
  }

  slope(x, z) {
    const k = this.index(x, z);
    if (k < 0) return 1;
    const d = this.data, w = HAB_SIZE * 4;
    return Math.hypot(d[k + 4] - d[k - 4], d[k + w] - d[k - w]) / (2 * HAB_TEXEL);
  }

  forest(x, z) {
    const k = this.index(x, z);
    return k < 0 ? 0 : this.data[k + 1];
  }

  biome(x, z) {
    const k = this.index(x, z);
    return k < 0 ? 'verdant' : dominantBiome(this.data[k + 2], this.data[k + 3]);
  }

  // How much grazing a spot offers, before anything has eaten it.
  grass(x, z) {
    const k = this.index(x, z);
    if (k < 0) return 0;
    const h = this.data[k], temp = this.data[k + 2], moist = this.data[k + 3];
    if (h < 1.5 || h > 1300 || this.slope(x, z) > 0.7) return 0;
    const dry = temp > 0.66 && moist < 0.5 ? 0.18 : temp < 0.3 ? 0.35 : 1;
    return dry * (1 - 0.55 * this.data[k + 1]);
  }
}
