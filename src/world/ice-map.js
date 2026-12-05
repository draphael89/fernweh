import { bindTarget, fullscreen, program, target, texture } from '../gl/gl.js';
import { smoothstep, TAU } from '../core/math.js';
import { pcg } from '../core/rng.js';
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { WORLD_GLSL } from '../shaders/world.js';
import { SEA_ICE_GLSL } from '../shaders/sea-ice.js';

const TILE = 128;
const STEP = 0.75;
const SIDE = TILE + 1;
const BYTE_SIZE = SIDE * SIDE * 4;
const PBO_SLOTS = 4;
const FS = `
${COMMON}
${BIOME_GLSL}
${WORLD_GLSL}
${SEA_ICE_GLSL}
uniform vec2 uOrigin;
out vec4 result;
void main() {
  vec2 p=uOrigin+(gl_FragCoord.xy-0.5)*${STEP};
  vec4 land=terrainAt(p,finestLod(p));
  float frost=biomeAt(land.zw).frost;
  vec2 ice=seaIce(p,max(0.0,-land.x),frost,0.0);
  result=vec4(ice.x,iceDraft(p)*0.5,0.0,1.0);
}`;

// Bit-matched CPU mirror of SEA_ICE_GLSL + shaders/common.js so cold tiles answer
// immediately without blocking the GPU while their async PBO readback is in flight.
function cellHash(cx, cy, salt, seed) {
  return pcg((Math.imul(cx | 0, 0x8da6b343) ^ pcg((Math.imul(cy | 0, 0xd8163841) ^ salt ^ seed) >>> 0)) >>> 0);
}
function hash12(cx, cy, salt, seed) {
  return cellHash(cx, cy, salt, seed) / 4294967295;
}
function hash22(cx, cy, salt, seed) {
  const a = cellHash(cx, cy, salt, seed);
  const b = pcg(a);
  return [a / 4294967295, b / 4294967295];
}
function gnoise(px, py, seed) {
  const ix = Math.floor(px),
    iy = Math.floor(py);
  const fx = px - ix,
    fy = py - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const gd = (cx, cy, dx, dy) => {
    const a = hash12(cx, cy, 7, seed) * TAU;
    return Math.cos(a) * dx + Math.sin(a) * dy;
  };
  const va = gd(ix, iy, fx, fy);
  const vb = gd(ix + 1, iy, fx - 1, fy);
  const vc = gd(ix, iy + 1, fx, fy - 1);
  const vd = gd(ix + 1, iy + 1, fx - 1, fy - 1);
  const k = va - vb - vc + vd;
  return (va + ux * (vb - va) + uy * (vc - va) + ux * uy * k) * 1.41;
}
function cpuDraftAt(land, x, z) {
  const info = land.infoAt(x, z);
  const bedDepth = Math.max(0, -info.h);
  const frost = 1 - smoothstep(0.25, 0.35, info.temp);
  if (frost <= 0.02) return 0;
  const seed = land.seed >>> 0;
  const gx = x / 46 + gnoise(x / 80, z / 80, seed) * 0.8;
  const gz = z / 46 + gnoise(x / 80 + 9, z / 80 + 9, seed) * 0.8;
  const cx = Math.floor(gx),
    cz = Math.floor(gz);
  let ox = cx,
    oz = cz,
    best = 9,
    second = 9;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const qx = cx + i,
        qz = cz + j;
      const [hx, hz] = hash22(qx, qz, 71, seed);
      const d = Math.hypot(qx + hx - gx, qz + hz - gz);
      if (d < best) {
        second = best;
        best = d;
        ox = qx;
        oz = qz;
      } else if (d < second) {
        second = d;
      }
    }
  }
  const cold = smoothstep(0.35, 0.8, frost);
  const field = smoothstep(
    0.02,
    0.42,
    gnoise(x / 640, z / 640, seed) + (frost - 0.55) * 0.9 + 0.25 * (1 - smoothstep(0, 30, bedDepth))
  );
  const solid = hash12(ox, oz, 83, seed) <= field * cold * 1.15 ? 1 : 0;
  const edge = second - best + gnoise(x / 7, z / 7, seed) * 0.035;
  const cover = smoothstep(0.07, 0.12, edge) * solid;
  if (cover < 0.5) return 0;
  return 1.14 + 0.25 * gnoise(x * 0.086, z * 0.086, seed);
}

// A small tile is transferred asynchronously through pooled PBOs when a swimmer,
// wing or hoof approaches a floe. The extra row and column keep tile edges continuous.
export class IceMap {
  constructor(land) {
    this.land = land;
    this.tiles = new Map();
    this.pending = new Map();
    const { gl } = land;
    this.paint = program(gl, 'ice-query', null, FS);
    this.target = target(gl, [texture(gl, { w: SIDE, h: SIDE, format: 'rgba8', filter: 'nearest' })]);
    this.pool = [];
    for (let k = 0; k < PBO_SLOTS; k++) {
      const pbo = gl.createBuffer();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, BYTE_SIZE, gl.STREAM_READ);
      this.pool.push({ pbo, sync: null, key: null });
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  }

  poll() {
    if (!this.pending.size) return;
    const { gl } = this.land;
    for (const [key, slot] of this.pending) {
      const status = gl.clientWaitSync(slot.sync, 0, 0);
      if (status === gl.WAIT_FAILED) {
        gl.deleteSync(slot.sync);
        slot.sync = null;
        slot.key = null;
        this.pending.delete(key);
        continue;
      }
      if (status !== gl.ALREADY_SIGNALED && status !== gl.CONDITION_SATISFIED) continue;
      const pixels = new Uint8Array(BYTE_SIZE);
      const prevPack = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.pbo);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, prevPack);
      gl.deleteSync(slot.sync);
      slot.sync = null;
      slot.key = null;
      this.pending.delete(key);
      if (this.tiles.size >= 16) this.tiles.delete(this.tiles.keys().next().value);
      this.tiles.set(key, pixels);
    }
  }

  enqueue(i, j) {
    const key = i + ',' + j;
    if (this.tiles.has(key) || this.pending.has(key)) return;
    const slot = this.pool.find((s) => !s.sync);
    if (!slot) return;
    const { gl } = this.land;
    const draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
    const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    const viewport = gl.getParameter(gl.VIEWPORT);
    const blend = gl.isEnabled(gl.BLEND);
    const prevPack = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING);
    if (blend) gl.disable(gl.BLEND);
    bindTarget(gl, this.target);
    this.paint.use({
      uHeight: this.land.height,
      uClip: this.land.clip,
      uSeed: this.land.seed,
      uOrigin: [i * TILE * STEP, j * TILE * STEP],
    });
    fullscreen(gl);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.pbo);
    // Always orphan PBO storage before async readPixels to avoid driver pipeline stalls.
    gl.bufferData(gl.PIXEL_PACK_BUFFER, BYTE_SIZE, gl.STREAM_READ);
    gl.readPixels(0, 0, SIDE, SIDE, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, prevPack);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (sync) {
      slot.sync = sync;
      slot.key = key;
      this.pending.set(key, slot);
    }
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    gl.viewport(...viewport);
    if (blend) gl.enable(gl.BLEND);
    gl.flush();
  }

  read(i, j) {
    this.poll();
    const key = i + ',' + j;
    if (this.tiles.has(key)) {
      const pixels = this.tiles.get(key);
      this.tiles.delete(key);
      this.tiles.set(key, pixels);
      return pixels;
    }
    this.enqueue(i, j);
    return null;
  }

  draftAt(x, z) {
    const gx = x / STEP,
      gz = z / STEP,
      i = Math.floor(gx / TILE),
      j = Math.floor(gz / TILE);
    const pixels = this.read(i, j);
    if (!pixels) return cpuDraftAt(this.land, x, z);
    const px = Math.floor(gx),
      pz = Math.floor(gz),
      u = gx - px,
      v = gz - pz;
    const a = ((pz - j * TILE) * SIDE + px - i * TILE) * 4,
      b = a + SIDE * 4;
    const coverage =
      (pixels[a] * (1 - u) + pixels[a + 4] * u) * (1 - v) + (pixels[b] * (1 - u) + pixels[b + 4] * u) * v;
    return coverage < 128 ? 0 : (pixels[a + 1] * 2) / 255;
  }
}

// Preference goes to an open patch near the current heading, with enough room
// at the surface for both fins. World-space positions stay fixed while turning.
export function openWaterAt(land, x, z) {
  return !(
    land.iceDraftAt?.(x, z) ||
    land.iceDraftAt?.(x - 1.6, z) ||
    land.iceDraftAt?.(x + 1.6, z) ||
    land.iceDraftAt?.(x, z - 1.6) ||
    land.iceDraftAt?.(x, z + 1.6)
  );
}

export function openLead(land, x, z, yaw) {
  const fits = (px, pz) => land.heightAt(px, pz) < -3.0 && openWaterAt(land, px, pz);
  if (fits(x, z)) return { x, z };
  for (let radius = 4; radius <= 144; radius += 4) {
    const steps = Math.ceil((Math.PI * radius) / 3.5);
    for (let k = 0; k < 2 * steps; k++) {
      const angle = yaw + ((k % 2 ? -1 : 1) * Math.ceil(k / 2) * Math.PI) / steps;
      const px = x + Math.sin(angle) * radius,
        pz = z - Math.cos(angle) * radius;
      if (!fits(px, pz)) continue;
      // A narrow headland can place two leads close together on the map.
      // Seek one this swimmer can reach without crossing its shore.
      let navigable = true;
      for (let t = 3; t < radius; t += 3) {
        const f = t / radius;
        if (land.heightAt(x + (px - x) * f, z + (pz - z) * f) >= -2.7) {
          navigable = false;
          break;
        }
      }
      if (navigable) return { x: px, z: pz };
    }
  }
  return null;
}
