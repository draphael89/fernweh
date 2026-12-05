// Weather and fire made visible: rain, lightning, flames and their smoke.
import { program, mesh, texture, target, destroyTarget, bindTarget, fullscreen } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';
import { createRng } from '../core/rng.js';
import { V, clamp, boxVisible } from '../core/math.js';
import { FIRE_CELL, FIRE_SIZE } from '../life/fire.js';

const QUAD = `
vec2 corner() {
  const vec2 c[6] = vec2[6](vec2(-1.0, 0.0), vec2(1.0, 0.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, 0.0), vec2(1.0, 1.0));
  return c[gl_VertexID % 6];
}`;
const BASE = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
uniform sampler2D uSceneDist;
uniform vec2 uDistScale;
uniform float uTime;
void hideBehind(vec3 rel) {
  ivec2 maxPx = textureSize(uSceneDist, 0) - 1;
  ivec2 px = clamp(ivec2(gl_FragCoord.xy * uDistScale), ivec2(0), maxPx);
  if (length(rel) > abs(texelFetch(uSceneDist, px, 0).r)) discard;
}`;

const RAIN_VS = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
${PROJECT_GLSL}
${QUAD}
uniform vec3 uCamRight, uSlant;
uniform float uTime;
out vec3 vRel;
out vec2 vUv;
out vec3 vLit;
void main() {
  vec4 h = hash42(ivec2(gl_InstanceID, 41), 97u);
  const float BOX = 46.0;
  vec3 fall = uSlant * (21.0 + h.w * 5.0);
  vec3 p = h.xyz * BOX + fall * uTime;
  vec3 rel = mod(p - uCamPos, BOX) - BOX * 0.5;
  vec2 c = corner();
  vec3 dir = normalize(fall);
  vRel = rel + dir * (c.y - 0.5) * (0.5 + h.w * 0.55) + uCamRight * c.x * 0.0085;
  vUv = c;
  vLit = (skyLight(vec3(0.0, 1.0, 0.0)) * 0.5 + sunLight(400.0) * (0.06 + 0.5 * pow(max(dot(normalize(rel + 1e-4), uSunDir), 0.0), 8.0))) / PI * 2.0 + uMoonLight * 0.4;
  gl_Position = project(vRel);
}`;
const RAIN_FS = `
${BASE}
uniform float uAmount;
in vec3 vRel;
in vec2 vUv;
in vec3 vLit;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float d = length(vRel);
  float a = uAmount * 0.34 * (1.0 - vUv.x * vUv.x) * sin(vUv.y * 3.14159) * smoothstep(1.0, 3.5, d) * (1.0 - smoothstep(15.0, 23.0, d));
  oColor = vec4(vLit * a, a * 0.7);
}`;

const BOLT_VS = `
${PROJECT_GLSL}
layout(location = 0) in vec4 aPoint;    // relative to the camera, brightness
layout(location = 1) in float aSide;
out vec3 vRel;
out vec2 vInfo;
void main() {
  vRel = aPoint.xyz;
  vInfo = vec2(aPoint.w, aSide);
  gl_Position = project(vRel);
}`;
const BOLT_FS = `
${BASE}
in vec3 vRel;
in vec2 vInfo;
out vec4 oColor;
void main() {
  if (length(vRel) > abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r) + 30.0) discard;
  // A hair of white fire inside a faint violet sleeve.
  float y2 = vInfo.y * vInfo.y;
  float core = exp(-y2 * 55.0), sleeve = exp(-y2 * 4.5) * (1.0 - y2);
  oColor = vec4((vec3(0.82, 0.86, 1.0) * core * 30.0 + vec3(0.42, 0.4, 1.0) * sleeve * 0.9) * vInfo.x, 0.0);
}`;

const FLAME_VS = `
${COMMON}
${BIOME_GLSL}
${WORLD_GLSL}
${PROJECT_GLSL}
${QUAD}
uniform vec3 uCamPos;
uniform float uTime;
layout(location = 0) in vec4 aCell;   // x, z, strength, seed
out vec3 vRel;
out vec2 vUv;
out vec2 vFlame;
void main() {
  int k = gl_VertexID / 6;
  vec4 h = hash42(ivec2(int(aCell.w * 4096.0), k), 131u);
  vec2 wp = aCell.xy + (h.xy - 0.5) * ${FIRE_CELL.toFixed(1)} * 1.25;
  float ground = terrainAt(wp, finestLod(wp)).x;
  float tall = (2.4 + h.z * 4.8) * (0.35 + aCell.z * 0.65) * (0.75 + 0.35 * sin(uTime * (5.0 + h.w * 4.0) + h.z * 30.0));
  float wide = tall * 0.48;
  vec2 c = corner();
  vec3 base = vec3(wp.x, ground - 0.3, wp.y) - uCamPos;
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), base));
  vRel = base + side * c.x * wide + vec3(0.83, 0.0, 0.56) * c.y * c.y * tall * 0.3 + vec3(0.0, c.y * tall, 0.0);
  vUv = c;
  vFlame = vec2(h.w * 20.0, aCell.z);
  gl_Position = project(vRel);
}`;
const FLAME_FS = `
${BASE}
in vec3 vRel;
in vec2 vUv;
in vec2 vFlame;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float n = gnoise(vec2(vUv.x * 2.1 + vFlame.x, vUv.y * 2.6 - uTime * 3.1)) * 0.65 + gnoise(vec2(vUv.x * 5.3, vUv.y * 5.1 - uTime * 5.7 + vFlame.x)) * 0.35;
  float shape = 1.0 - smoothstep(0.1, 1.0, abs(vUv.x + n * 0.45 * vUv.y) / max(1.0 - vUv.y * 0.85, 0.08));
  float body = shape * smoothstep(-0.25, 0.35, n + 0.55 - vUv.y * 0.95) * smoothstep(0.0, 0.08, vUv.y);
  if (body < 0.01) discard;
  vec3 col = mix(vec3(1.0, 0.13, 0.008), vec3(1.0, 0.55, 0.08), smoothstep(0.1, 0.75, body * (1.0 - vUv.y)));
  col = mix(col, vec3(1.0, 0.88, 0.55), smoothstep(0.62, 0.95, body * (1.0 - vUv.y * 1.6)));
  oColor = vec4(col * body * (2.2 + 3.4 * (1.0 - vUv.y)) * vFlame.y, body * 0.28);
}`;

const SMOKE_VS = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
${PROJECT_GLSL}
uniform vec3 uCamRight, uCamUp;
uniform float uTime;
layout(location = 0) in vec4 aCell;
out vec3 vRel;
out vec2 vUv;
out vec3 vInfo;
out vec3 vSun;
out vec3 vAmb;
void main() {
  int k = gl_VertexID / 6;
  vec4 h = hash42(ivec2(int(aCell.w * 4096.0), k + 11), 137u);
  float life = fract(uTime * (0.035 + h.x * 0.012) + h.y);
  float ground = terrainAt(aCell.xy, finestLod(aCell.xy)).x;
  vec3 at = vec3(aCell.x, ground + 3.0 + life * life * 40.0 + life * 85.0, aCell.y);
  at.xz += vec2(0.83, 0.56) * life * life * 120.0 + (h.zw - 0.5) * (6.0 + life * 30.0);
  float camDist = length(at - uCamPos);
  if (camDist < 7.5) {
    vRel = vec3(0.0); vUv = vec2(0.0); vInfo = vec3(0.0); vSun = vec3(0.0); vAmb = vec3(0.0);
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  const vec2 q[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
  vec2 c = q[gl_VertexID % 6];
  float size = min(3.5 + life * 24.0, max(camDist * 0.44, 5.0));
  float turn = h.z * 6.28 + life * 2.0;
  vec2 r = vec2(cos(turn) * c.x - sin(turn) * c.y, sin(turn) * c.x + cos(turn) * c.y);
  vRel = at - uCamPos + (uCamRight * r.x + uCamUp * r.y) * size;
  vUv = c;
  vInfo = vec3(life, aCell.z, h.w);
  float shade = mix(0.09, 0.26, life) / PI;
  vSun = sunLight(at.y) * shade;
  vAmb = (skyLight(vec3(0.0, 1.0, 0.0)) + uMoonLight) * shade;
  gl_Position = project(vRel);
}`;
const SMOKE_FS = `
${BASE}
in vec3 vRel;
in vec2 vUv;
in vec3 vInfo;
in vec3 vSun;
in vec3 vAmb;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float r = length(vUv);
  if (r > 1.38) discard;
  float n = gnoise(vUv * 2.2 + vInfo.z * 30.0 + vec2(0.0, -uTime * 0.25)) + gnoise(vUv * 5.0 + vInfo.z * 11.0) * 0.5;
  float a = smoothstep(1.0, 0.15, r + n * 0.35) * smoothstep(0.0, 0.07, vInfo.x) * (1.0 - smoothstep(0.55, 1.0, vInfo.x)) * 0.50 * vInfo.y * smoothstep(8.0, 30.0, length(vRel));
  if (a < 0.004) discard;
  vec3 lit = vSun * (0.25 + 0.2 * vUv.y) + vAmb;
  lit += vec3(1.0, 0.27, 0.04) * (1.0 - smoothstep(0.0, 0.3, vInfo.x)) * 0.55;
  oColor = vec4(lit * a, a);
}`;

const FIRE_JOIN_FS = `
uniform sampler2D uFireTex;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec4 c = texture(uFireTex, vUv);
  if (max(c.a, max(c.r, max(c.g, c.b))) < 0.002) discard;
  oColor = c;
}`;

const MAX_FLAMES = 280;
const BOLT_VERTS = 6 * 620;

export class Elements {
  constructor(gl) {
    this.gl = gl;
    this.programs = {
      rain: program(gl, 'rain', RAIN_VS, RAIN_FS),
      bolt: program(gl, 'bolt', BOLT_VS, BOLT_FS),
      flame: program(gl, 'flame', FLAME_VS, FLAME_FS),
      smoke: program(gl, 'smoke', SMOKE_VS, SMOKE_FS),
      join: program(gl, 'fire-join', null, FIRE_JOIN_FS),
    };
    this.fireTarget = null;
    this.empty = gl.createVertexArray();
    this.cells = new Float32Array(MAX_FLAMES * 4);
    this.flames = mesh(gl, [{ loc: 0, data: this.cells, size: 4, divisor: 1, dynamic: true }]);
    this.boltPoints = new Float32Array(BOLT_VERTS * 4);
    this.boltSides = new Float32Array(BOLT_VERTS);
    this.bolts = mesh(gl, [{ loc: 0, data: this.boltPoints, size: 4, dynamic: true }, { loc: 1, data: this.boltSides, size: 1, dynamic: true }]);
  }

  ensureFireTarget(w, h) {
    const hw = Math.max(1, Math.ceil(w / 2)), hh = Math.max(1, Math.ceil(h / 2));
    if (this.fireTarget && this.fireTarget.w === hw && this.fireTarget.h === hh) return this.fireTarget;
    const { gl } = this;
    if (this.fireTarget) {
      destroyTarget(gl, this.fireTarget.target);
      gl.deleteTexture(this.fireTarget.tex.tex);
    }
    const tex = texture(gl, { w: hw, h: hh, format: 'rgba16f', filter: 'linear' });
    this.fireTarget = { w: hw, h: hh, tex, target: target(gl, [tex]) };
    return this.fireTarget;
  }

  gather(cam, fire, planes) {
    if (!fire?.burning.length) return 0;
    const list = [];
    for (const k of fire.burning) {
      const x = fire.origin[0] + ((k % FIRE_SIZE) + 0.5) * FIRE_CELL, z = fire.origin[1] + (Math.floor(k / FIRE_SIZE) + 0.5) * FIRE_CELL;
      const dx = x - cam[0], dz = z - cam[2];
      const d = dx * dx + dz * dz;
      if (d >= 2600 * 2600) continue;
      if (planes && !boxVisible(planes, dx - 38, -2200, dz - 38, dx + 38, 2600, dz + 38)) continue;
      list.push([d, x, z, clamp(fire.left[k] / 8, 0.15, 1), (k % 4093) / 4093]);
    }
    list.sort((a, b) => b[0] - a[0]);
    const take = list.slice(-MAX_FLAMES);
    take.forEach((c, i) => this.cells.set([c[1], c[2], c[3], c[4]], i * 4));
    if (take.length) this.flames.update(0, this.cells.subarray(0, take.length * 4));
    return take.length;
  }

  buildBolts(cam, bolts, ground) {
    let v = 0;
    const ribbon = (a, b, wa, wb, glow) => {
      if (v + 6 > BOLT_VERTS) return;
      const ra = V.sub(a, cam), rb = V.sub(b, cam);
      const across = V.norm(V.cross(V.sub(rb, ra), ra));
      const dist = V.len(ra);
      const sa = Math.max(wa, dist * 0.0055), sb = Math.max(wb, dist * 0.0055);
      for (const [p, side] of [[V.mad(ra, across, -sa), -1], [V.mad(ra, across, sa), 1], [V.mad(rb, across, -sb), -1], [V.mad(rb, across, -sb), -1], [V.mad(ra, across, sa), 1], [V.mad(rb, across, sb), 1]]) {
        this.boltPoints.set([p[0], p[1], p[2], glow], v * 4);
        this.boltSides[v++] = side;
      }
    };
    // Each stroke is a straight line broken in the middle, again and again.
    const jagged = (rng, a, b, depth, sway, out) => {
      if (depth === 0) {
        out.push(b);
        return out;
      }
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * sway;
      const mid = [(a[0] + b[0]) / 2 + rng.range(-len, len), (a[1] + b[1]) / 2 + rng.range(-len, len) * 0.35, (a[2] + b[2]) / 2 + rng.range(-len, len)];
      jagged(rng, a, mid, depth - 1, sway, out);
      return jagged(rng, mid, b, depth - 1, sway, out);
    };
    for (const bolt of bolts) {
      const rng = createRng(bolt.seed);
      const glow = Math.max(0, 1 - bolt.age / 0.5) * (Math.sin(bolt.age * 70) > -0.4 ? 1 : 0.2);
      if (glow <= 0.01) continue;
      const base = Math.max(ground(bolt.x, bolt.z), 0);
      const top = [bolt.x + rng.range(-240, 240), 1650, bolt.z + rng.range(-240, 240)];
      const main = jagged(rng, top, [bolt.x, base, bolt.z], 6, 0.17, [top]);
      for (let i = 1; i < main.length; i++) ribbon(main[i - 1], main[i], 2.7, 2.7, glow);
      // A few forks that reach out and die.
      for (let f = 0; f < 6; f++) {
        const i = 4 + rng.int(main.length - 14);
        const from = main[i], reach = 70 + rng() * 190 * (1 - i / main.length);
        const to = [from[0] + rng.range(-1, 1) * reach, from[1] - reach * rng.range(0.4, 1), from[2] + rng.range(-1, 1) * reach];
        const fork = jagged(rng, from, to, 4, 0.2, [from]);
        for (let j = 1; j < fork.length; j++) {
          const thin = 1 - j / fork.length;
          ribbon(fork[j - 1], fork[j], 0.5 + thin, 0.5 + thin * 0.9, glow * (0.12 + 0.4 * thin));
        }
      }
    }
    if (v) {
      this.bolts.update(0, this.boltPoints);
      this.bolts.update(1, this.boltSides);
    }
    return v;
  }

  // Drawn after the temporal filter, over the finished scene.
  draw(frame, view, distTex, planes) {
    const { gl, programs } = this;
    const e = view.elements;
    if (!e) return;
    const cam = view.camera.pos;
    const common = { uSceneDist: distTex, uDistScale: [1, 1] };
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const n = this.gather(cam, e.fire, planes);
    if (n) {
      // Render high-overdraw wildfire smoke & flames at half resolution, then composite premultiplied.
      const wasFb = gl.getParameter(gl.FRAMEBUFFER_BINDING);
      const vp = gl.getParameter(gl.VIEWPORT);
      const slot = this.ensureFireTarget(vp[2], vp[3]);
      bindTarget(gl, slot.target);
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      const halfCommon = { uSceneDist: distTex, uDistScale: [vp[2] / slot.w, vp[3] / slot.h] };
      gl.bindVertexArray(this.flames.vao);
      programs.smoke.use(frame, halfCommon);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6 * 2, n);
      programs.flame.use(frame, halfCommon);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6 * 2, n);
      gl.bindFramebuffer(gl.FRAMEBUFFER, wasFb);
      gl.viewport(vp[0], vp[1], vp[2], vp[3]);
      programs.join.use({ uFireTex: slot.tex });
      fullscreen(gl);
    }
    if (e.bolts?.length) {
      const verts = this.buildBolts(cam, e.bolts, e.ground);
      if (verts) {
        programs.bolt.use(frame, common);
        this.bolts.draw(null, gl.TRIANGLES, verts);
      }
    }
    if (e.rain > 0.02 && cam[1] < 2200) {
      programs.rain.use(frame, common, { uAmount: e.rain, uSlant: V.norm([0.2, -1, 0.14]) });
      gl.bindVertexArray(this.empty);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, Math.round(1200 + e.rain * 3200));
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }
}
