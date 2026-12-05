// Draws the land as a quadtree of identical patches, finer near the traveller.
import { program, mesh, texture, target, destroyTarget, bindTarget, fullscreen, generateMips } from '../gl/gl.js';
import { TERRAIN_VS, TERRAIN_FS } from '../shaders/terrain.js';
import { DETAIL_BAKE_FS } from '../shaders/detail.js';
import { boxVisible } from '../core/math.js';
import { nearCut } from '../world/carving.js';

const DETAIL = 512;

// The close-up pictures of rock, earth and sward, baked once.
function bakeDetail(gl, seed) {
  const bake = program(gl, 'detail-bake', null, DETAIL_BAKE_FS);
  const tex = texture(gl, { w: DETAIL, h: DETAIL, d: 3, array: true, wrap: 'repeat', mips: true });
  for (let layer = 0; layer < 3; layer++) {
    const t = target(gl, [[tex, layer]]);
    bindTarget(gl, t);
    bake.use({ uSeed: seed >>> 0, uLayer: layer, uSize: DETAIL });
    fullscreen(gl);
    destroyTarget(gl, t);
  }
  generateMips(gl, tex);
  bake.destroy();
  // Read the 1x1 top mip of layer 2 once instead of sampling mip 12 per terrain pixel.
  const mipFb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, mipFb);
  gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex.tex, Math.floor(Math.log2(DETAIL)), 2);
  let detailEven = 0.35;
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
    const px = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    detailEven = px[2] / 255 - 0.02;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl._target = null;
  gl.deleteFramebuffer(mipFb);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) {
    const maxAniso = gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1;
    gl.bindTexture(tex.target, tex.tex);
    gl.texParameterf(tex.target, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, maxAniso));
  }
  return { tex, detailEven };
}

const GRID = 32;
const LEAF = 64;
const TOP = 8;
const REACH = 4.5;
const MAX_NODES = 2048;

export class Ground {
  constructor(gl, seed) {
    this.gl = gl;
    const baked = bakeDetail(gl, seed);
    this.detail = baked.tex;
    this.detailEven = baked.detailEven;
    this.program = program(gl, 'terrain', TERRAIN_VS, TERRAIN_FS);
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
    ], new Uint32Array(idx));
    this.count = 0;
  }

  select(cam, planes) {
    this.count = 0;
    const size = LEAF * 2 ** TOP;
    const cx = Math.floor(cam[0] / size), cz = Math.floor(cam[2] / size);
    this.found = [];
    for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) this.visit((cx + i) * size, (cz + j) * size, TOP, cam, planes);
    // Nearest first, so the depth test can spare the hidden ground behind.
    this.found.sort((a, b) => a[4] - b[4]);
    this.count = Math.min(this.found.length, MAX_NODES);
    for (let k = 0; k < this.count; k++) {
      const n = this.found[k];
      this.nodes[k * 4] = n[0];
      this.nodes[k * 4 + 1] = n[1];
      this.nodes[k * 4 + 2] = n[2];
      this.nodes[k * 4 + 3] = n[3];
    }
    this.mesh.update(1, this.nodes.subarray(0, this.count * 4));
  }

  visit(x, z, level, cam, planes) {
    const size = LEAF * 2 ** level;
    const dx = Math.max(x - cam[0], 0, cam[0] - x - size);
    const dz = Math.max(z - cam[2], 0, cam[2] - z - size);
    const d = Math.hypot(dx, dz);
    if (d > 72000) return;
    if (!boxVisible(planes, x - cam[0], -320 - cam[1], z - cam[2], x + size - cam[0], 2900 - cam[1], z + size - cam[2])) return;
    // Round the carved trench the ground is meshed down to half a metre.
    const finer = level > 0 || (level > -2 && this.carved && nearCut(x, z, size));
    if (finer && d <= LEAF * REACH * 2 ** (level - 1)) {
      const h = size / 2;
      this.visit(x, z, level - 1, cam, planes);
      this.visit(x + h, z, level - 1, cam, planes);
      this.visit(x, z + h, level - 1, cam, planes);
      this.visit(x + h, z + h, level - 1, cam, planes);
    } else {
      this.found.push([x, z, size, level, d]);
    }
  }

  draw(frame) {
    this.program.use(frame, { uRange0: LEAF * REACH, uDetailEven: this.detailEven });
    this.mesh.draw(this.count);
  }
}
