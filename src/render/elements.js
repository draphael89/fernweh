// Weather and fire made visible: rain, lightning, flames and their smoke.
import { program, mesh } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';
import { createRng } from '../core/rng.js';
import { V, clamp } from '../core/math.js';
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
uniform float uTime;
void hideBehind(vec3 rel) {
  if (length(rel) > abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r)) discard;
}`;

const RAIN_VS = `
${COMMON}
${PROJECT_GLSL}
${QUAD}
uniform vec3 uCamPos, uCamRight, uSlant;
uniform float uTime;
out vec3 vRel;
out vec2 vUv;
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
  gl_Position = project(vRel);
}`;
const RAIN_FS = `
${BASE}
uniform float uAmount;
in vec3 vRel;
in vec2 vUv;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float d = length(vRel);
  float a = uAmount * 0.34 * (1.0 - vUv.x * vUv.x) * sin(vUv.y * 3.14159) * smoothstep(1.0, 3.5, d) * (1.0 - smoothstep(15.0, 23.0, d));
  vec3 c = (skyLight(vec3(0.0, 1.0, 0.0)) * 0.5 + sunLight(400.0) * (0.06 + 0.5 * pow(max(dot(normalize(vRel), uSunDir), 0.0), 8.0))) / PI * 2.0 + uMoonLight * 0.4;
  oColor = vec4(c * a, a * 0.7);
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
  float tall = (2.2 + h.z * 4.6) * (0.35 + aCell.z * 0.65) * (0.75 + 0.35 * sin(uTime * (5.0 + h.w * 4.0) + h.z * 30.0));
  float wide = tall * 0.42;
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
${WORLD_GLSL}
${PROJECT_GLSL}
uniform vec3 uCamPos, uCamRight, uCamUp;
uniform float uTime;
layout(location = 0) in vec4 aCell;
out vec3 vRel;
out vec2 vUv;
out vec3 vInfo;
void main() {
  int k = gl_VertexID / 6;
  vec4 h = hash42(ivec2(int(aCell.w * 4096.0), k + 11), 137u);
  float life = fract(uTime * (0.035 + h.x * 0.012) + h.y);
  float ground = terrainAt(aCell.xy, finestLod(aCell.xy)).x;
  vec3 at = vec3(aCell.x, ground + 3.0 + life * life * 40.0 + life * 85.0, aCell.y);
  at.xz += vec2(0.83, 0.56) * life * life * 120.0 + (h.zw - 0.5) * (6.0 + life * 30.0);
  const vec2 q[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
  vec2 c = q[gl_VertexID % 6];
  float size = 3.5 + life * 26.0;
  float turn = h.z * 6.28 + life * 2.0;
  vec2 r = vec2(cos(turn) * c.x - sin(turn) * c.y, sin(turn) * c.x + cos(turn) * c.y);
  vRel = at - uCamPos + (uCamRight * r.x + uCamUp * r.y) * size;
  vUv = c;
  vInfo = vec3(life, aCell.z, h.w);
  gl_Position = project(vRel);
}`;
const SMOKE_FS = `
${BASE}
in vec3 vRel;
in vec2 vUv;
in vec3 vInfo;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float r = length(vUv);
  float n = gnoise(vUv * 2.2 + vInfo.z * 30.0 + vec2(0.0, -uTime * 0.25)) + gnoise(vUv * 5.0 + vInfo.z * 11.0) * 0.5;
  float a = smoothstep(1.0, 0.15, r + n * 0.35) * smoothstep(0.0, 0.07, vInfo.x) * (1.0 - smoothstep(0.55, 1.0, vInfo.x)) * 0.42 * vInfo.y * smoothstep(8.0, 30.0, length(vRel));
  if (a < 0.004) discard;
  vec3 lit = (sunLight(uCamPos.y + vRel.y) * (0.25 + 0.2 * vUv.y) + skyLight(vec3(0.0, 1.0, 0.0)) + uMoonLight) / PI * mix(0.09, 0.26, vInfo.x);
  lit += vec3(1.0, 0.27, 0.04) * (1.0 - smoothstep(0.0, 0.3, vInfo.x)) * 0.55;
  oColor = vec4(lit * a, a);
}`;

const MAX_FLAMES = 420;
const CALM_BOLT_VERTS = 6 * 620;      // what the calm game's bolts are drawn within, as they always were
const BOLT_VERTS = 6 * 1400;          // room for a bolt that asks to be broken finely (Unbound's storms)

export class Elements {
  constructor(gl) {
    this.gl = gl;
    this.programs = {
      rain: program(gl, 'rain', RAIN_VS, RAIN_FS),
      bolt: program(gl, 'bolt', BOLT_VS, BOLT_FS),
      flame: program(gl, 'flame', FLAME_VS, FLAME_FS),
      smoke: program(gl, 'smoke', SMOKE_VS, SMOKE_FS),
    };
    this.empty = gl.createVertexArray();
    this.cells = new Float32Array(MAX_FLAMES * 4);
    this.flames = mesh(gl, [{ loc: 0, data: this.cells, size: 4, divisor: 1, dynamic: true }]);
    this.boltPoints = new Float32Array(BOLT_VERTS * 4);
    this.boltSides = new Float32Array(BOLT_VERTS);
    this.bolts = mesh(gl, [{ loc: 0, data: this.boltPoints, size: 4, dynamic: true }, { loc: 1, data: this.boltSides, size: 1, dynamic: true }]);
  }

  gather(cam, fire) {
    if (!fire?.burning.length) return 0;
    const list = [];
    for (const k of fire.burning) {
      const x = fire.origin[0] + ((k % FIRE_SIZE) + 0.5) * FIRE_CELL, z = fire.origin[1] + (Math.floor(k / FIRE_SIZE) + 0.5) * FIRE_CELL;
      const d = (x - cam[0]) ** 2 + (z - cam[2]) ** 2;
      if (d < 2600 * 2600) list.push([d, x, z, clamp(fire.left[k] / 8, 0.15, 1), (k % 4093) / 4093]);
    }
    list.sort((a, b) => b[0] - a[0]);
    const take = list.slice(-MAX_FLAMES);
    take.forEach((c, i) => this.cells.set([c[1], c[2], c[3], c[4]], i * 4));
    this.flames.update(0, this.cells);
    return take.length;
  }

  buildBolts(cam, bolts, ground) {
    let v = 0;
    const room = bolts.some((b) => b.fine) ? BOLT_VERTS : CALM_BOLT_VERTS;
    const ribbon = (a, b, wa, wb, glow) => {
      if (v + 6 > room) return;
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
      // A bolt may say how long it burns, how bright, where it ends and where in the cloud it
      // began (Unbound's storms do: src/unbound/living/storm.js). One that says nothing is the
      // bolt it always was.
      const glow = Math.max(0, 1 - bolt.age / (bolt.life ?? 0.5)) * (Math.sin(bolt.age * 70) > -0.4 ? 1 : 0.2) * (bolt.power ?? 1);
      if (glow <= 0.01) continue;
      const base = bolt.y ?? Math.max(ground(bolt.x, bolt.z), 0);
      const drawn = [bolt.x + rng.range(-240, 240), 1650, bolt.z + rng.range(-240, 240)];
      const top = bolt.top ?? drawn;
      const wide = bolt.wide ?? 2.7;
      // (and how finely it is broken: one that falls beside the eye is seen a few metres at a time)
      const main = jagged(rng, top, [bolt.x, base, bolt.z], 6 + (bolt.fine ?? 0), 0.17, [top]);
      for (let i = 1; i < main.length; i++) ribbon(main[i - 1], main[i], wide, wide, glow);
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
  draw(frame, view, distTex) {
    const { gl, programs } = this;
    const e = view.elements;
    if (!e) return;
    const cam = view.camera.pos;
    const common = { uSceneDist: distTex };
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const n = this.gather(cam, e.fire);
    if (n) {
      gl.bindVertexArray(this.flames.vao);
      programs.smoke.use(frame, common);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6 * 3, n);
      programs.flame.use(frame, common);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6 * 3, n);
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
