// The land lives in GPU textures: nested squares around the traveller, each twice the
// size of the last. Collision and placement read the same texels back.
import { cutDrop } from './carving.js';
import { IceMap } from './ice-map.js';
import { program, texture, target, bindTarget, fullscreen } from '../gl/gl.js';
import { TERRAIN_GEN_FS, LAND_GLSL } from '../shaders/terrain-gen.js';
import { EDITS_ON, edits, editedLand, storageKey, firstDraw } from './edits.js';
import { farLand, farOnly, landParts, pointParts, FAR_FROM, LAND_CEILING } from './provinces.js';
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { WORLD_GLSL } from '../shaders/world.js';

export const LEVELS = 7;
const SIZE = 1024;
const SHADE_SIZE = 512;
const SHADE_RATIO = SIZE / SHADE_SIZE;
const TEXEL0 = 2;
const SNAP = 64;
const QUERY_MAX = 1024;

// Static horizon sky visibility (baked only when height moves, never on sun rotation).
const AO_FS = `
${COMMON}
${BIOME_GLSL}
${WORLD_GLSL}
uniform int uLevel;
out float oAo;
void main() {
  float texel = uClip[uLevel].w;
  float step_ = texel * ${SHADE_RATIO}.0;
  vec2 p = uClip[uLevel].xy + gl_FragCoord.xy * step_;
  float h0 = textureLod(uHeight, vec3(gl_FragCoord.xy / ${SHADE_SIZE}.0, float(uLevel)), 0.0).x;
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
  oAo = clamp(1.0 - occ / 8.0 * 1.15, 0.12, 1.0);
}`;

// Dynamic mountain horizon shadow (36 log steps reaching >24 km on every level, including level 0).
const SHADE_FS = `
${COMMON}
${BIOME_GLSL}
${WORLD_GLSL}
uniform sampler2DArray uSkyAo;
uniform int uLevel;
uniform vec3 uKeyDir;
out vec2 oShade;
void main() {
  float texel = uClip[uLevel].w;
  float step_ = texel * ${SHADE_RATIO}.0;
  vec2 p = uClip[uLevel].xy + gl_FragCoord.xy * step_;
  float h0 = textureLod(uHeight, vec3(gl_FragCoord.xy / ${SHADE_SIZE}.0, float(uLevel)), 0.0).x;
  float ao = texelFetch(uSkyAo, ivec3(ivec2(gl_FragCoord.xy), uLevel), 0).r;
  float len = max(length(uKeyDir.xz), 1e-4);
  vec2 dir = uKeyDir.xz / len;
  float rise = max(uKeyDir.y, 0.0) / len;
  float best = -4000.0;
  float baseH = max(h0, 0.0);
  float t = step_ * 1.25;
  // The march ends once the ray is over all the land there is. About home that is 3 km; a ray
  // that can come to the far lands must clear theirs.
  float lid = length(p) + min(24000.0, (${LAND_CEILING}.0 - baseH) / max(rise, 1e-4)) > ${FAR_FROM}.0 ? ${LAND_CEILING}.0 : 3000.0;
  for (int i = 0; i < 36; i++) {
    float lod = max(float(uLevel), log2(max(t * 0.045, 2.0) / 2.0));
    float h = max(terrainAt(p + dir * t, lod).x, 0.0);
    best = max(best, h - t * rise - baseH);
    t += max(step_ * 1.25, t * 0.25);
    if (t > 24000.0 || baseH + t * rise > lid) break;
  }
  oShade = vec2(best, ao);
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
    // A window made again where it stood (refresh) is taken in at once when nothing may wait.
    if (this.pending && (!immediate || this.pending.again)) {
      const s = gl.clientWaitSync(this.pending.sync, 0, 0);
      if (!immediate && s !== gl.ALREADY_SIGNALED && s !== gl.CONDITION_SATISFIED) return;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.data);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteSync(this.pending.sync);
      this.origin = this.pending.origin;
      this.pending = null;
      this.version++;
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
      this.pending = { origin, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) };
      gl.flush();
    }
  }

  // The land changed under the window: make it again where it stands.
  refresh(immediate) {
    const { gl, size, texel } = this;
    const origin = this.pending ? this.pending.origin : this.origin;
    if (!origin) return;
    if (this.pending) gl.deleteSync(this.pending.sync);
    this.pending = null;
    this.owner.generate(this.target, origin, texel);
    if (immediate) {
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, this.data);
      this.origin = origin;
      this.version++;
    } else {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, size * size * 16, gl.STREAM_READ);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      this.pending = { origin, again: true, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) };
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

  // Zero-allocation scalar height sample, or null outside the window.
  sampleHeight(x, z) {
    if (!this.origin) return null;
    const { size, texel, data } = this;
    const fx = (x - this.origin[0]) / texel - 0.5;
    const fz = (z - this.origin[1]) / texel - 0.5;
    if (fx < 0 || fz < 0 || fx >= size - 1 || fz >= size - 1) return null;
    const i = Math.floor(fx), j = Math.floor(fz);
    const u = fx - i, v = fz - j;
    const a = (j * size + i) * 4, b = a + 4, c = a + size * 4, d = c + 4;
    return (data[a] * (1 - u) + data[b] * u) * (1 - v) + (data[c] * (1 - u) + data[d] * u) * v;
  }
}

export class TerrainMap {
  constructor(gl, seed) {
    this.gl = gl;
    this.seed = seed >>> 0;
    this.carved = this.seed === 42;     // off only to judge what the cut does
    this.gen = program(gl, 'terrain-gen', null, TERRAIN_GEN_FS);
    // The far lands have a generator of their own, which writes nothing about home: there the
    // land is made by the one above, its source untouched, and so is the same land to the
    // last bit (src/world/provinces.js). Each generator has its twin.
    const farMaker = (name, land) => program(gl, name, null, farOnly(TERRAIN_GEN_FS.replace(LAND_GLSL, () => land), '  oData = land(p, texel);'));
    this.far = new Map([[this.gen, farMaker('terrain-gen-far', farLand(LAND_GLSL))]]);
    // The same generator with the list of edits laid over the land, made only when the
    // address asks for it (src/world/edits.js).
    if (EDITS_ON) {
      const t0 = performance.now();
      this.genEdited = program(gl, 'terrain-gen-edited', null, TERRAIN_GEN_FS.replace(LAND_GLSL, () => editedLand(LAND_GLSL)));
      edits.compileMs = performance.now() - t0;
      this.far.set(this.genEdited, farMaker('terrain-gen-far-edited', editedLand(farLand(LAND_GLSL))));
      // What this world has had done to it is in the land from its first frame. Whatever is
      // placed by the seed asks query(), which answers for the land as it was made.
      edits.attach(gl, texture);
      edits.load(storageKey(this.seed));
      edits.watch((change) => this.refreshSteps(change.rect, change.over));
    }
    this.aoBake = program(gl, 'terrain-ao', null, AO_FS);
    this.bake = program(gl, 'terrain-shade', null, SHADE_FS);
    // Safari can filter half-float graphics clipmaps. The exact nearest-filtered
    // gameplay probes remain float32; the sliding copy needs the same format as its layer.
    const heightFormat = gl.floatLinear ? 'rgba32f' : 'rgba16f';
    this.height = texture(gl, { w: SIZE, h: SIZE, d: LEVELS, array: true, format: heightFormat });
    this.nextHeight = texture(gl, { w: SIZE, h: SIZE, format: heightFormat, filter: 'nearest' });
    this.nextHeightTarget = target(gl, [this.nextHeight]);
    this.skyAo = texture(gl, { w: SHADE_SIZE, h: SHADE_SIZE, d: LEVELS, array: true, format: 'r8', filter: 'nearest' });
    this.nextAo = texture(gl, { w: SHADE_SIZE, h: SHADE_SIZE, format: 'r8', filter: 'nearest' });
    this.nextAoTarget = target(gl, [this.nextAo]);
    this.shade = texture(gl, { w: SHADE_SIZE, h: SHADE_SIZE, d: LEVELS, array: true, format: 'rg16f' });
    this.nextShade = texture(gl, { w: SHADE_SIZE, h: SHADE_SIZE, format: 'rg16f', filter: 'nearest' });
    this.nextShadeTarget = target(gl, [this.nextShade]);
    this.heightTargets = [];
    this.aoTargets = [];
    this.shadeTargets = [];
    for (let l = 0; l < LEVELS; l++) {
      this.heightTargets.push(target(gl, [[this.height, l]]));
      this.aoTargets.push(target(gl, [[this.skyAo, l]]));
      this.shadeTargets.push(target(gl, [[this.shade, l]]));
    }
    this.clip = new Float32Array(LEVELS * 4);
    this.centers = Array(LEVELS).fill(null);
    this.shadeDir = Array(LEVELS).fill(null);
    this.points = texture(gl, { w: QUERY_MAX, h: 1, format: 'rg32f', filter: 'nearest' });
    this.queryTex = texture(gl, { w: QUERY_MAX, h: 1, format: 'rgba32f', filter: 'nearest' });
    this.queryTarget = target(gl, [this.queryTex]);
    this.queryQueue = [];
    this.querySlots = [0, 1].map(() => {
      const pbo = gl.createBuffer();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, QUERY_MAX * 16, gl.STREAM_READ);
      return { pbo, job: null, buf: new Float32Array(QUERY_MAX * 4) };
    });
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.fine = new Probe(gl, this, 128, 2);
    this.wide = new Probe(gl, this, 192, 48);
    // The edited generator's first draws, into each kind of store it fills: the sheet a level is
    // made on, the row that answers a query and a window collision reads. Each is written again,
    // as far as it will be read, before anything reads it.
    // So with the far lands' generators, which home's own first draws never reach.
    const first = (by) => firstDraw(gl, () => [this.nextHeightTarget, this.queryTarget, this.fine.target].forEach((dest) => {
      bindTarget(gl, dest);
      by.use({ uSeed: this.seed, uMode: 0, uOrigin: [0, 0], uTexel: TEXEL0, uPoints: this.points }, edits.uniforms);
      fullscreen(gl);
    }));
    if (EDITS_ON) first(this.genEdited);
    for (const by of this.far.values()) first(by);
    this.shadeCursor = 0;
    this.keyDir = [0, 1, 0];
  }

  // The program that makes the land: the one it always was, until something has been cut.
  maker() {
    return this.genEdited && edits.count ? this.genEdited : this.gen;
  }

  generate(dest, origin, texel, by = this.maker(), first = false) {
    bindTarget(this.gl, dest);
    this.lay(by, origin, texel, [0, 0, dest.w, dest.h], first);
  }

  // Makes the land on the texels `box` ([i, j, wide, high]) of whatever is bound, a grid whose
  // corner is at `origin`: home with `by`, then the far lands over it with the twin of `by`,
  // which leaves home's texels as they are. `first` makes the land as it was before the far
  // lands rose: home's own generator on every texel.
  lay(by, origin, texel, box, first = false) {
    const { gl } = this;
    const uniforms = { uSeed: this.seed, uMode: 0, uSurvey: 0, uOrigin: origin, uTexel: texel, uPoints: this.points };
    const parts = first ? { home: box, far: false } : landParts(origin, texel, box);
    gl.enable(gl.SCISSOR_TEST);
    if (parts.home) {
      by.use(uniforms, edits.uniforms);
      gl.scissor(...parts.home);
      fullscreen(gl);
    }
    if (parts.far) {
      this.far.get(by).use(uniforms, edits.uniforms);
      gl.scissor(...box);
      fullscreen(gl);
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  // The land at a row of points, already in uPoints, into the row that is bound. `first` asks
  // for the land as it was before the far lands rose: home's own generator, everywhere.
  ask(by, texel, points, first = false) {
    const { gl } = this;
    const uniforms = { uSeed: this.seed, uMode: 1, uSurvey: first === 'chart' ? 1 : 0, uOrigin: [0, 0], uTexel: texel, uPoints: this.points };
    const parts = first ? { home: true, far: false } : pointParts(points);
    if (parts.home) {
      by.use(uniforms, edits.uniforms);
      fullscreen(gl);
    }
    if (parts.far) {
      this.far.get(by).use(uniforms, edits.uniforms);
      fullscreen(gl);
    }
  }

  // The texels of one level whose samples lie within `pad` metres of a rectangle of the
  // world, [x0, z0, x1, z1]: [i, j, wide, high], or null where the level does not reach.
  texelsOf(level, rect, pad, res = SIZE) {
    if (!this.centers[level]) return null;
    const texel = TEXEL0 * 2 ** level * (SIZE / res);
    const ox = this.clip[level * 4], oz = this.clip[level * 4 + 1];
    const i0 = Math.max(Math.floor((rect[0] - pad - ox) / texel - 0.5), 0), j0 = Math.max(Math.floor((rect[1] - pad - oz) / texel - 0.5), 0);
    const i1 = Math.min(Math.ceil((rect[2] + pad - ox) / texel - 0.5) + 1, res), j1 = Math.min(Math.ceil((rect[3] + pad - oz) / texel - 0.5) + 1, res);
    return i1 > i0 && j1 > j0 ? [i0, j0, i1 - i0, j1 - j0] : null;
  }

  // What brings this map's stores up to date after the land changed inside `rect`, about which
  // the ground stands no higher than `over`. In order: the heights of every level first, because
  // one level's shadows are cast by the others; then the shadows; then the two windows
  // collision reads. Each step says how many texels it made again. The list of edits runs
  // them a few a frame (src/world/edits.js); invalidate() runs them all at once.
  refreshSteps(rect, over) {
    const { gl } = this;
    const steps = [];
    const within = (box, draw) => {
      if (!box) return 0;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(...box);
      draw();
      gl.disable(gl.SCISSOR_TEST);
      return box[2] * box[3];
    };
    for (let l = LEVELS - 1; l >= 0; l--) {
      const texel = TEXEL0 * 2 ** l;
      steps.push({ order: 0, name: `height ${l}`, run: () => {
        if (!this.centers[l]) return 0;
        const box = this.texelsOf(l, rect, texel);
        if (!box) return 0;
        bindTarget(gl, this.heightTargets[l]);
        this.lay(this.maker(), [this.clip[l * 4], this.clip[l * 4 + 1]], texel, box);
        return box[2] * box[3];
      } });
    }
    for (let l = LEVELS - 1; l >= 0; l--) {
      const texel = TEXEL0 * 2 ** l;
      steps.push({ order: 10, name: `shade ${l}`, run: () => {
        if (!this.centers[l]) return 0;
        // A shadow lies downsun of what cast it, as far as its height over the sun's rise. What
        // casts it is whatever the bake reads through a changed texel, and far off that is a
        // blend with the ground beside the change, which may stand higher: hence `over`. The
        // sky a texel sees is cut off by ground up to 18 texels (or 430 m) away. And every
        // height the bake reads is a blend of texels: up to two levels coarser for the sky,
        // and coarser with distance along the line to the sun (about a seventh of it).
        const keyDir = this.keyDir;
        const flat = Math.max(Math.hypot(keyDir[0], keyDir[2]), 1e-4);
        const far = Math.min(24000, Math.max(over, 0) / Math.max(Math.max(keyDir[1], 0) / flat, 1e-4));
        const sx = -keyDir[0] / flat * far, sz = -keyDir[2] / flat * far;
        const cast = [Math.min(rect[0], rect[0] + sx), Math.min(rect[1], rect[1] + sz), Math.max(rect[2], rect[2] + sx), Math.max(rect[3], rect[3] + sz)];
        const coarse = TEXEL0 * 2 ** Math.min(l + 2, LEVELS - 1);
        const pad = Math.max(Math.max(texel * 18, 430) + 1.5 * coarse, 0.14 * far + 3 * texel) + texel;
        const aoBox = this.texelsOf(l, rect, Math.max(texel * 18, 430) + 1.5 * coarse, SHADE_SIZE);
        bindTarget(gl, this.aoTargets[l]);
        this.aoBake.use({ uSeed: this.seed, uHeight: this.height, uClip: this.clip, uLevel: l });
        const aoSpent = within(aoBox, () => fullscreen(gl));
        bindTarget(gl, this.shadeTargets[l]);
        this.bake.use({ uSeed: this.seed, uHeight: this.height, uSkyAo: this.skyAo, uClip: this.clip, uLevel: l, uKeyDir: keyDir });
        return aoSpent + within(this.texelsOf(l, cast, pad, SHADE_SIZE), () => fullscreen(gl));
      } });
    }
    steps.push({ order: 20, name: 'probes', run: (immediate) => {
      this.fine.refresh(immediate);
      this.wide.refresh(immediate);
      return this.fine.size ** 2 + this.wide.size ** 2;
    } });
    return steps;
  }

  invalidate(rect, top, keyDir, immediate = false) {
    this.keyDir = [...keyDir];
    return this.refreshSteps(rect, top).reduce((n, step) => n + step.run(immediate), 0);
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
      return;
    }
    const x = Math.max(-dx, 0), z = Math.max(-dz, 0);
    bindTarget(gl, dest);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.nextHeight.tex);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, x, z, Math.max(dx, 0), Math.max(dz, 0), w, h);
    bindTarget(gl, this.nextHeightTarget);
    if (dx) this.lay(this.maker(), origin, texel, [dx > 0 ? w : 0, 0, Math.abs(dx), SIZE]);
    if (dz) this.lay(this.maker(), origin, texel, [x, dz > 0 ? h : 0, w, Math.abs(dz)]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.height.tex);
    gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, level, 0, 0, SIZE, SIZE);
  }

  // Slide a 512x512 clipmap layer (skyAo or shade) by (sdx, sdz) texels and bake only the exposed L-strip.
  slideLayer(arrayTex, targets, stageTex, stageTarget, level, sdx, sdz, drawFn) {
    const { gl } = this;
    const w = SHADE_SIZE - Math.abs(sdx), h = SHADE_SIZE - Math.abs(sdz);
    if (w * h < SHADE_SIZE * SHADE_SIZE / 2 || w <= 0 || h <= 0) {
      bindTarget(gl, targets[level]);
      drawFn();
      return;
    }
    const x = Math.max(-sdx, 0), z = Math.max(-sdz, 0);
    bindTarget(gl, targets[level]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, stageTex.tex);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, x, z, Math.max(sdx, 0), Math.max(sdz, 0), w, h);
    bindTarget(gl, stageTarget);
    gl.enable(gl.SCISSOR_TEST);
    if (sdx) {
      gl.scissor(sdx > 0 ? w : 0, 0, Math.abs(sdx), SHADE_SIZE);
      drawFn();
    }
    if (sdz) {
      gl.scissor(x, sdz > 0 ? h : 0, w, Math.abs(sdz));
      drawFn();
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, arrayTex.tex);
    gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, level, 0, 0, SHADE_SIZE, SHADE_SIZE);
  }

  // Non-blocking height query via PBO + fence; resolves asynchronously in update().
  queryAsync(list, texel, onDone, now = false, first = false) {
    if (!list.length) { onDone([]); return; }
    this.queryQueue.push({ list: list.slice(), texel, now, first, onDone, at: 0, out: [] });
  }

  pollQueries(immediate = false) {
    const { gl } = this;
    for (const slot of this.querySlots) {
      const job = slot.job;
      if (!job) continue;
      if (!immediate) {
        const s = gl.clientWaitSync(job.sync, 0, 0);
        if (s !== gl.ALREADY_SIGNALED && s !== gl.CONDITION_SATISFIED) continue;
      }
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.pbo);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, slot.buf, 0, job.count * 4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteSync(job.sync);
      slot.job = null;
      const { req, count } = job;
      for (let i = 0; i < count; i++) {
        req.out.push({ h: slot.buf[i * 4], ridge: slot.buf[i * 4 + 1], temp: slot.buf[i * 4 + 2], moist: slot.buf[i * 4 + 3] });
      }
      if (req.out.length >= req.list.length) req.onDone(req.out);
    }
    if (immediate) {
      while (this.queryQueue.length) {
        const req = this.queryQueue.shift();
        const rest = req.at ? req.list.slice(req.at) : req.list;
        const rows = this.query(rest, req.texel, req.now, req.first);
        for (const r of rows) req.out.push(r);
        if (req.out.length >= req.list.length) req.onDone(req.out);
      }
      return;
    }
    while (this.queryQueue.length) {
      const slot = this.querySlots.find((s) => !s.job);
      if (!slot) break;
      const req = this.queryQueue[0];
      const part = req.list.slice(req.at, req.at + QUERY_MAX);
      req.at += part.length;
      if (req.at >= req.list.length) this.queryQueue.shift();
      const input = new Float32Array(part.length * 2);
      part.forEach((p, i) => input.set(p, i * 2));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.points.tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, part.length, 1, gl.RG, gl.FLOAT, input);
      bindTarget(gl, this.queryTarget, part.length, 1);
      this.ask(req.now ? this.maker() : this.gen, req.texel, part, req.first);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, QUERY_MAX * 16, gl.STREAM_READ);
      gl.readPixels(0, 0, part.length, 1, gl.RGBA, gl.FLOAT, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      slot.job = { req, count: part.length, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) };
      gl.flush();
    }
  }

  // Synchronous height queries, for placing things. Returns [{h, ridge, temp, moist}].
  // The answer is for the land as it was made, whatever has been done to it since: what the
  // seed places must stand where it always stood. `now` asks for the land as it is. `first`
  // asks for the land as it was before the far lands rose (src/world/provinces.js): what was
  // placed about home was chosen on that land, and is chosen on it still.
  // The 'chart' survey also omits the later reshaping of the home coast.
  // Only placement uses it. Collision and remote height reads need today's ground.
  query(list, texel = 8, now = false, first = false) {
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
      this.ask(now ? this.maker() : this.gen, texel, part, first);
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
    this.keyDir = keyDir;
    // Whatever a change to the land has left to do comes first, so that a level which moves
    // this frame is then made from the land as it now is.
    if (edits.queue.length) edits.run(immediate || all);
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
    const moved = [];
    for (const l of doing) {
      const texel = TEXEL0 * 2 ** l;
      const snap = texel * SNAP;
      const cx = Math.round(x / snap) * snap;
      const cz = Math.round(z / snap) * snap;
      const prev = this.centers[l];
      const dx = prev ? Math.round((cx - prev[0]) / texel) : SIZE;
      const dz = prev ? Math.round((cz - prev[1]) / texel) : SIZE;
      const origin = [cx - (SIZE / 2 + 0.5) * texel, cz - (SIZE / 2 + 0.5) * texel];
      this.moveHeight(l, cx, cz, origin, texel);
      this.clip.set([origin[0], origin[1], 1 / (SIZE * texel), texel], l * 4);
      this.centers[l] = [cx, cz];
      moved.push([l, Math.round(dx / SHADE_RATIO), Math.round(dz / SHADE_RATIO)]);
    }

    // Static sky-AO slides incrementally on moved levels (never rebaked for sun motion).
    for (const [l, sdx, sdz] of moved) {
      this.slideLayer(this.skyAo, this.aoTargets, this.nextAo, this.nextAoTarget, l, sdx, sdz, () => {
        this.aoBake.use({ uSeed: this.seed, uHeight: this.height, uClip: this.clip, uLevel: l });
        fullscreen(gl);
      });
      const d = this.shadeDir[l];
      if (d && d[0] * keyDir[0] + d[1] * keyDir[1] + d[2] * keyDir[2] >= 0.99998) {
        this.slideLayer(this.shade, this.shadeTargets, this.nextShade, this.nextShadeTarget, l, sdx, sdz, () => {
          this.bake.use({ uSeed: this.seed, uHeight: this.height, uSkyAo: this.skyAo, uClip: this.clip, uLevel: l, uKeyDir: keyDir });
          fullscreen(gl);
        });
      } else {
        this.shadeDir[l] = null;
      }
    }

    // Dynamic horizon shadows: full 512x512 bake only where uninitialized, teleported, or sun rotated.
    const dirty = [];
    for (let l = LEVELS - 1; l >= 0; l--) if (!this.shadeDir[l]) dirty.push(l);
    if (!dirty.length) {
      const l = this.shadeCursor++ % LEVELS;
      const d = this.shadeDir[l];
      if (d[0] * keyDir[0] + d[1] * keyDir[1] + d[2] * keyDir[2] < 0.99998) dirty.push(l);
    }
    for (const l of dirty) {
      bindTarget(gl, this.shadeTargets[l]);
      this.bake.use({ uSeed: this.seed, uHeight: this.height, uSkyAo: this.skyAo, uClip: this.clip, uLevel: l, uKeyDir: keyDir });
      fullscreen(gl);
      this.shadeDir[l] = [...keyDir];
    }

    this.pollQueries(immediate);
    this.fine.update(x, z, immediate);
    this.wide.update(x, z, immediate);
    return doing.length;
  }

  // Land height under a point (may be below sea level).
  heightAt(x, z) {
    const h = this.fine.sampleHeight(x, z);
    if (h !== null) return h - this.cutAt(x, z);
    const w = this.wide.sampleHeight(x, z);
    return w !== null ? w - this.cutAt(x, z) : -50;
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
      this.query(points, step, true).forEach((sample, i) => { elevations[i] = sample.h; });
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

  // A landmark can first be seen beyond the CPU's 128 m fine probe. Read the
  // actual 2 m terrain texels once when choosing a foundation, so the choice is
  // independent of the swimmer's approach. Consume the sampler before the next read.
  // `made` reads the land as it was made, as what the seed places is laid; it differs only
  // once something has been cut (src/world/edits.js). `first` reads it as it was before the far
  // lands rose (src/world/provinces.js).
  readBedPatch(x, z, made = false, first = false) {
    const { gl, fine } = this, size = fine.size, texel = fine.texel;
    const x0 = (Math.round(x / texel) - size / 2) * texel;
    const z0 = (Math.round(z / texel) - size / 2) * texel;
    const ix = Math.round((x0 - this.clip[0]) / texel - 0.5);
    const iz = Math.round((z0 - this.clip[1]) / texel - 0.5);
    const data = this.footingPixels ??= new Float32Array(size * size * 4);
    const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), asMade = made && edits.count > 0;
    if (!asMade && !first && this.centers[0] && ix >= 0 && iz >= 0 && ix + size <= SIZE && iz + size <= SIZE) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.heightTargets[0].fb);
      gl.readPixels(ix, iz, size, size, gl.RGBA, gl.FLOAT, data);
    } else {
      // Explicit remote queries and teleports can precede a clipmap recenter.
      const draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), viewport = gl.getParameter(gl.VIEWPORT);
      this.generate(fine.target, [x0 - texel / 2, z0 - texel / 2], texel, asMade ? this.gen : this.maker(), first);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, data);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
      gl.viewport(...viewport);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    return (px, pz) => {
      const fx = (px - x0) / texel, fz = (pz - z0) / texel;
      const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
      const a = (j * size + i) * 4, b = a + size * 4;
      return (data[a] * (1 - u) + data[a + 4] * u) * (1 - v) +
        (data[b] * (1 - u) + data[b + 4] * u) * v - this.cutAt(px, pz);
    };
  }

  // How deep the carved trench is under a point (src/world/carving.js).
  cutAt(x, z) {
    return this.carved ? cutDrop(x, z) : 0;
  }

  // The surface a bird can hit: land or sea.
  setSurfaceHook(fn) {
    this.surfaceHook = fn;
  }

  surfaceAt(x, z) {
    const h = this.heightAt(x, z);
    return this.surfaceHook ? this.surfaceHook(x, z, h) : Math.max(h, 0);
  }

  infoAt(x, z) {
    const s = this.fine.sample(x, z) || this.wide.sample(x, z);
    return s ? { h: s[0], ridge: s[1], temp: s[2], moist: s[3] } : { h: -50, ridge: 0, temp: 0.5, moist: 0.5 };
  }
}
