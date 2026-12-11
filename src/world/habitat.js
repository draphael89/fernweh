// A coarse map of the living land around a point: height, forest and climate every 12 m,
// computed by the same functions that shape the terrain. The animals think with it.
import { program, texture, target, bindTarget, fullscreen } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { WORLD_GLSL } from '../shaders/world.js';
import { LAND_GLSL } from '../shaders/terrain-gen.js';
import { dominantBiome } from './biomes.js';
import { EDITS_ON, edits, editedLand, touches, firstDraw } from './edits.js';
import { farLand, farOnly, landParts } from './provinces.js';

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
  // `made` keeps a map of the land as it was made, whatever has been done to it since.
  constructor(gl, seed, { made = false } = {}) {
    this.gl = gl;
    this.seed = seed >>> 0;
    this.program = program(gl, 'habitat', null, FS);
    // Past home the map is made by a second shader, which knows the far lands and writes only
    // there; home is made by the first, its source untouched (src/world/provinces.js).
    const farMaker = (name, fs) => program(gl, name, null, farOnly(fs, '  vec4 t = land(p, 6.0);'));
    this.far = new Map([[this.program, farMaker('habitat-far', FS.replace(LAND_GLSL, () => farLand(LAND_GLSL)))]]);
    // The same map with the list of edits laid over the land (src/world/edits.js).
    if (EDITS_ON && !made) {
      // No forest stands on ground an edit laid bare.
      const bare = 'forestDensity(p, t.x, steep, t.zw)';
      if (FS.split(bare).length !== 2) throw new Error('habitat: its forest is not where it was');
      this.programEdited = program(gl, 'habitat-edited', null, FS.replace(LAND_GLSL, () => editedLand(LAND_GLSL)).replace(bare, `${bare} * (1.0 - freshOf(t.y))`));
      this.far.set(this.programEdited, farMaker('habitat-far-edited', FS.replace(LAND_GLSL, () => editedLand(farLand(LAND_GLSL))).replace(bare, `${bare} * (1.0 - freshOf(t.y))`)));
      // When the land changes under the map it is made again where it lies, after the land's own stores.
      // So it is when the list of edits gains its first or loses its last: the two shaders agree
      // on the land's height to the bit, but not on the last bit of how much forest stands on it,
      // and a map is all of one making.
      edits.watch(({ rect }) => [{ order: 30, name: 'habitat', run: (immediate) => {
        const origin = (this.pending || this).origin;
        if (!origin) return 0;
        if (this.made === this.maker() && !touches(rect, [origin[0], origin[1], origin[0] + HAB_SIZE * HAB_TEXEL, origin[1] + HAB_SIZE * HAB_TEXEL])) return 0;
        this.refresh(immediate);
        return HAB_SIZE * HAB_SIZE;
      } }]);
    }
    this.tex = texture(gl, { w: HAB_SIZE, h: HAB_SIZE, format: 'rgba32f', filter: 'nearest' });
    this.target = target(gl, [this.tex]);
    // The first draws of the edited map and of the far lands' (src/world/edits.js). The map is
    // made whole before it is read.
    for (const by of [this.programEdited, ...this.far.values()]) {
      if (!by) continue;
      firstDraw(gl, () => {
        bindTarget(gl, this.target);
        by.use({ uSeed: this.seed, uHabOrigin: [0, 0] }, edits.uniforms);
        fullscreen(gl);
      });
    }
    // What the seed places by this map (the mystery's stones and figures) is decided from the land
    // as it was made, however it has been cut since, so that it is the same after a reload as
    // before one: a second map, of the made land, kept wherever this one is.
    if (this.programEdited) this.asMade = new Habitat(gl, seed, { made: true });
    this.pbo = gl.createBuffer();
    this.data = new Float32Array(HAB_SIZE * HAB_SIZE * 4);
    this.origin = null;
    this.centre = null;
    this.pending = null;
    this.made = null;       // the shader that made the map as it stands
    this.version = 0;
  }

  // Keeps the map around (x, z). Immediate waits for the GPU, for stepped and headless runs.
  update(x, z, immediate = false) {
    const { gl } = this;
    this.asMade?.update(x, z, immediate);
    if (!this.collect(immediate)) return;
    if (this.centre && Math.abs(x - this.centre[0]) < RECENTRE && Math.abs(z - this.centre[1]) < RECENTRE) return;
    const centre = [Math.round(x / HAB_TEXEL) * HAB_TEXEL, Math.round(z / HAB_TEXEL) * HAB_TEXEL];
    const origin = [centre[0] - (HAB_SIZE / 2 + 0.5) * HAB_TEXEL, centre[1] - (HAB_SIZE / 2 + 0.5) * HAB_TEXEL];
    bindTarget(gl, this.target);
    this.made = this.maker();
    this.lay(origin);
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

  // Takes in a map that has come back from the GPU. False while one is still on its way.
  collect(immediate = false) {
    const { gl } = this;
    if (!this.pending) return true;
    const s = gl.clientWaitSync(this.pending.sync, 0, 0);
    if (!(immediate || s === gl.ALREADY_SIGNALED || s === gl.CONDITION_SATISFIED)) return false;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.data);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteSync(this.pending.sync);
    this.publish(this.pending.origin, this.pending.centre);
    this.pending = null;
    return true;
  }

  maker() {
    return this.programEdited && edits.count ? this.programEdited : this.program;
  }

  // Makes the map that starts at `origin` on what is bound: home with the shader that makes
  // it, then the far lands over it with that shader's twin, which leaves home as it is.
  lay(origin) {
    const { gl } = this;
    const uniforms = { uSeed: this.seed, uHabOrigin: origin };
    const parts = landParts(origin, HAB_TEXEL, [0, 0, HAB_SIZE, HAB_SIZE]);
    gl.enable(gl.SCISSOR_TEST);
    if (parts.home) {
      this.made.use(uniforms, edits.uniforms);
      gl.scissor(...parts.home);
      fullscreen(gl);
    }
    if (parts.far) {
      this.far.get(this.made).use(uniforms, edits.uniforms);
      gl.scissor(0, 0, HAB_SIZE, HAB_SIZE);
      fullscreen(gl);
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  // The land changed under the map: make it again where it lies.
  refresh(immediate = false) {
    const { gl } = this;
    const { origin, centre } = this.pending || this;
    if (!origin) return;
    if (this.pending) gl.deleteSync(this.pending.sync);
    this.pending = null;
    bindTarget(gl, this.target);
    this.made = this.maker();
    this.lay(origin);
    if (immediate) {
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
