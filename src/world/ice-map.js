import { bindTarget, fullscreen, program, target, texture } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { WORLD_GLSL } from '../shaders/world.js';
import { SEA_ICE_GLSL } from '../shaders/sea-ice.js';

const TILE = 128;
const STEP = 0.75;
const SIDE = TILE + 1;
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

// A small tile is read once when a swimmer, wing or hoof approaches a floe.
// The extra row and column let movement sample continuously across tile edges.
export class IceMap {
  constructor(land) {
    this.land = land;
    this.tiles = new Map();
    const { gl } = land;
    this.paint = program(gl, 'ice-query', null, FS);
    this.target = target(gl, [texture(gl, { w: SIDE, h: SIDE, format: 'rgba8', filter: 'nearest' })]);
  }

  read(i, j) {
    const { gl } = this.land;
    const key = i + ',' + j;
    if (this.tiles.has(key)) {
      const pixels = this.tiles.get(key);
      this.tiles.delete(key);
      this.tiles.set(key, pixels);
      return pixels;
    }
    const pixels = new Uint8Array(SIDE * SIDE * 4);
    const st = gl._state;
    const draw = st ? st.drawFb : gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
    const read = st ? st.readFb : gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    const vp = st ? [st.vpX, st.vpY, st.vpW, st.vpH] : gl.getParameter(gl.VIEWPORT);
    gl.disable(gl.BLEND);
    bindTarget(gl, this.target);
    this.paint.use({
      uHeight: this.land.height,
      uClip: this.land.clip,
      uSeed: this.land.seed,
      uOrigin: [i * TILE * STEP, j * TILE * STEP],
    });
    fullscreen(gl);
    gl.readPixels(0, 0, SIDE, SIDE, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    gl.viewport(vp[0], vp[1], vp[2], vp[3]);
    if (this.tiles.size >= 16) this.tiles.delete(this.tiles.keys().next().value);
    this.tiles.set(key, pixels);
    return pixels;
  }

  draftAt(x, z) {
    const gx = x / STEP,
      gz = z / STEP,
      i = Math.floor(gx / TILE),
      j = Math.floor(gz / TILE);
    const pixels = this.read(i, j);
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
