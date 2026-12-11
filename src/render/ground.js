// Draws the land as a quadtree of identical patches, finer near the traveller.
import { program, mesh, texture, target, destroyTarget, destroyTexture, bindTarget, fullscreen, generateMips, setCull } from '../gl/gl.js';
import { TERRAIN_VS, TERRAIN_FS } from '../shaders/terrain.js';
import { DETAIL_BAKE_FS } from '../shaders/detail.js';
import { boxVisible } from '../core/math.js';
import { nearCut } from '../world/carving.js';
import { ceilingOver, farTerrain, farTerrainVs, HOME_CEILING } from '../world/provinces.js';
import { EDITS_ON, edits, markedTerrain, firstDraw } from '../world/edits.js';
import { shock, markedGust } from '../world/shock.js';
import { skyRend, markedSkyRend } from '../world/sky-rend.js';

const DETAIL = 1024;

// The close-up paired pictures of rock, earth and sward, baked once at 1024^2.
function bakeDetail(gl, seed) {
  const bake = program(gl, 'detail-bake', null, DETAIL_BAKE_FS);
  const tex = texture(gl, { w: DETAIL, h: DETAIL, d: 3, array: true, wrap: 'repeat', mips: true });
  const extra = texture(gl, { w: DETAIL, h: DETAIL, d: 3, array: true, wrap: 'repeat', mips: true });
  for (let layer = 0; layer < 3; layer++) {
    const t = target(gl, [[tex, layer], [extra, layer]]);
    bindTarget(gl, t);
    bake.use({ uSeed: seed >>> 0, uLayer: layer, uSize: DETAIL });
    fullscreen(gl);
    destroyTarget(gl, t);
  }
  bake.destroy();
  generateMips(gl, tex);
  generateMips(gl, extra);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) {
    gl.bindTexture(tex.target, tex.tex);
    gl.texParameterf(tex.target, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    gl.bindTexture(extra.target, extra.tex);
    gl.texParameterf(extra.target, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  }
  const meanProg = program(gl, 'sward-mean', null, `uniform sampler2DArray uTex; out vec4 oColor; void main() { oColor = textureLod(uTex, vec3(0.5, 0.5, 2.0), 12.0); }`);
  const meanTex = texture(gl, { w: 1, h: 1, format: 'rgba8', filter: 'nearest' });
  const meanTgt = target(gl, [meanTex]);
  bindTarget(gl, meanTgt);
  meanProg.use({ uTex: tex });
  fullscreen(gl);
  const px = new Uint8Array(4);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  bindTarget(gl, null);
  destroyTarget(gl, meanTgt);
  meanProg.destroy();
  destroyTexture(gl, meanTex);
  tex.swardMean = px[2] / 255 - 0.02;
  return { detail: tex, detailNrm: extra };
}

const GRID = 32;
const LEAF = 64;
const TOP = 8;
const REACH = 4.5;
const MAX_NODES = 2048;
// Says only which is nearer: a whole number, where the difference would be a new one each time.
const nearer = (a, b) => (a[4] < b[4] ? -1 : a[4] > b[4] ? 1 : 0);

export class Ground {
  constructor(gl, seed) {
    this.gl = gl;
    const baked = bakeDetail(gl, seed);
    this.detail = baked.detail;
    this.detailNrm = baked.detailNrm;
    this.program = program(gl, 'terrain', TERRAIN_VS, TERRAIN_FS);
    // Once the land has an edit or active shock/sky rend, bare ground, gusts, and cloud rift shadows run marked.
    this.programMarked = EDITS_ON ? program(gl, 'terrain-marked', TERRAIN_VS, markedSkyRend(markedGust(markedTerrain(TERRAIN_FS)))) : null;
    // The far lands' ground is the same shader taught their rock, snow and lava
    // (src/world/provinces.js). Only patches that reach past home are drawn with it: the rest are
    // drawn by the shader they always were, at the cost they always had.
    this.programFar = program(gl, 'terrain-far', farTerrainVs(TERRAIN_VS), farTerrain(TERRAIN_FS));
    this.programFarMarked = EDITS_ON ? program(gl, 'terrain-far-marked', farTerrainVs(TERRAIN_VS), markedSkyRend(markedGust(markedTerrain(farTerrain(TERRAIN_FS))))) : null;
    const grid = new Float32Array((GRID + 1) * (GRID + 1) * 2);
    for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) grid.set([i, j], (j * (GRID + 1) + i) * 2);
    const idx = [];
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const a = j * (GRID + 1) + i, b = a + 1, c = a + GRID + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    this.nodes = new Float32Array(MAX_NODES * 4);
    this.mesh = mesh(gl, [
      { loc: 0, data: grid, size: 2 },
      { loc: 1, data: this.nodes, size: 4, divisor: 1, dynamic: true },
    ], new Uint16Array(idx));
    this.nodesFar = new Float32Array(MAX_NODES * 4);
    this.meshFar = mesh(gl, [
      { loc: 0, data: grid, size: 2 },
      { loc: 1, data: this.nodesFar, size: 4, divisor: 1, dynamic: true },
    ], new Uint16Array(idx));
    this.count = 0;
    this.countHome = 0;      // patches wholly about home, in `nodes`
    this.countFar = 0;       // patches that reach the far lands, in `nodesFar`
    this.farFirst = false;   // the nearest patch is one of the far lands'
    this.found = [];      // this frame's patches, each [x, z, size, level, distance]
    this.spare = [];      // the same records, kept to be filled again
    this.used = 0;
  }

  select(cam, planes) {
    this.count = 0;
    const size = LEAF * 2 ** TOP;
    const cx = Math.floor(cam[0] / size), cz = Math.floor(cam[2] / size);
    // Filled from the front and cut to length after: emptied first, an array gives its room back.
    this.used = 0;
    for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) this.visit((cx + i) * size, (cz + j) * size, TOP, cam, planes);
    this.found.length = this.used;
    // Nearest first, so the depth test can spare the hidden ground behind.
    this.found.sort(nearer);
    this.count = Math.min(this.found.length, MAX_NODES);
    this.countHome = this.countFar = 0;
    for (let k = 0; k < this.count; k++) {
      const n = this.found[k];
      const into = n[5] ? this.nodesFar : this.nodes, at = (n[5] ? this.countFar++ : this.countHome++) * 4;
      into[at] = n[0];
      into[at + 1] = n[1];
      into[at + 2] = n[2];
      into[at + 3] = n[3];
    }
    this.farFirst = this.count > 0 && this.found[0][5] === 1;
    if (this.countHome) this.mesh.update(1, this.nodes.subarray(0, this.countHome * 4));
    if (this.countFar) this.meshFar.update(1, this.nodesFar.subarray(0, this.countFar * 4));
  }

  visit(x, z, level, cam, planes) {
    const size = LEAF * 2 ** level;
    const dx = Math.max(x - cam[0], 0, cam[0] - x - size);
    const dz = Math.max(z - cam[2], 0, cam[2] - z - size);
    const d = Math.hypot(dx, dz);
    if (d > 58000) return;
    const lid = ceilingOver(x, z, size);
    if (!boxVisible(planes, x - cam[0], -320 - cam[1], z - cam[2], x + size - cam[0], lid - cam[1], z + size - cam[2])) return;
    // Round the carved trench the ground is meshed down to half a metre.
    const finer = level > 0 || (level > -2 && this.carved && nearCut(x, z, size));
    if (finer && d <= LEAF * REACH * 2 ** (level - 1)) {
      const h = size / 2;
      this.visit(x, z, level - 1, cam, planes);
      this.visit(x + h, z, level - 1, cam, planes);
      this.visit(x, z + h, level - 1, cam, planes);
      this.visit(x + h, z + h, level - 1, cam, planes);
    } else {
      const n = this.spare[this.used] ||= [0, 0, 0, 0, 0, 0];
      n[0] = x; n[1] = z; n[2] = size; n[3] = level; n[4] = d;
      n[5] = lid > HOME_CEILING ? 1 : 0;      // it reaches past home (src/world/provinces.js)
      this.found[this.used++] = n;
    }
  }

  draw(frame) {
    const mine = { uGroveGap: this.groveGap, uRange0: LEAF * REACH, uSwardMean: this.detail.swardMean };
    const some = this.countHome ? this.mesh : this.meshFar, many = this.countHome || this.countFar;
    if (!this.firstDrawn && many) {
      // The first draws of the shaders the first frame may not come to, in that frame
      // (src/world/edits.js): the ground as it is about to be drawn, with every fragment failing
      // its depth test. The marked ones wait for a first cut, the far lands' for a first sight.
      const { gl } = this, func = gl.getParameter(gl.DEPTH_FUNC);
      this.firstDrawn = true;
      gl.depthFunc(gl.NEVER);
      for (const prog of [this.programMarked, this.programFarMarked]) {
        if (!prog) continue;
        prog.use(frame, mine, shock.uniforms, skyRend.uniforms);
        firstDraw(gl, () => some.draw(many));
      }
      this.programFar.use(frame, mine);
      firstDraw(gl, () => some.draw(many));
      gl.depthFunc(func);
    }
    setCull(this.gl, true);
    const marked = !!this.programMarked && !!(edits.count || shock.count || skyRend.active);
    const pass = (prog, mesh, count) => {
      if (!count) return;
      if (marked) prog.use(frame, mine, shock.uniforms, skyRend.uniforms);
      else prog.use(frame, mine);
      mesh.draw(count);
    };
    // Nearest first, so the depth test can spare the hidden ground behind.
    if (this.farFirst) pass(marked ? this.programFarMarked : this.programFar, this.meshFar, this.countFar);
    pass(marked ? this.programMarked : this.program, this.mesh, this.countHome);
    if (!this.farFirst) pass(marked ? this.programFarMarked : this.programFar, this.meshFar, this.countFar);
    setCull(this.gl, false);
  }
}
