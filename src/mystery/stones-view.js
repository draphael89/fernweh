// Standing stones, taller than a person, with writing that is faintly its own light.
import { program, mesh } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { HERD_GLYPH_GLSL } from '../shaders/marks.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';
import { createRng, noise3 } from '../core/rng.js';
import { V, TAU } from '../core/math.js';

const SHARED = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
`;

const VS = `
${SHARED}
${PROJECT_GLSL}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 iAt;      // x, z, turn, size
layout(location = 3) in vec4 iInfo;    // read, the first stone, seed, being sung to
out vec3 vRel;
out vec3 vNormal;
out vec3 vLocal;
out vec3 vFace;
out vec4 vInfo;
out float vGround;
flat out float vHerd;
vec3 turned(vec3 v) {
  float c = cos(iAt.z), s = sin(iAt.z);
  return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}
void main() {
  float ground = terrainAt(iAt.xy, finestLod(iAt.xy)).x;
  vec3 world = turned(aPos * iAt.w) + vec3(iAt.x, ground - 0.24, iAt.y);
  vRel = world - uCamPos;
  vNormal = turned(aNormal);
  vLocal = aPos;
  vFace = aNormal;
  vInfo = vec4(iInfo.xy, abs(iInfo.z), iInfo.w);
  vHerd = float(iInfo.z < 0.0);
  vGround = ground;
  gl_Position = project(vRel);
}`;

const FS = `
${SHARED}
${HERD_GLYPH_GLSL}
uniform sampler2DArray uDetail;
uniform float uFrame;
uniform float uNight;
uniform float uTime;
in vec3 vRel;
in vec3 vNormal;
in vec3 vLocal;
in vec3 vFace;
in vec4 vInfo;
in float vGround;
flat in float vHerd;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;

// Rows of strokes that were somebody's letters.
float script(vec2 q, float seed) {
  vec2 g = vec2((q.x + 0.32) / 0.16, (q.y - 0.62) / 0.215);
  ivec2 c = ivec2(floor(g));
  if (c.x < 0 || c.x > 3 || c.y < 0 || c.y > 6) return 0.0;
  vec2 f = fract(g) - 0.5;
  vec4 h = hash42(c + ivec2(int(seed * 997.0), 3), 71u);
  float d = 1.0;
  if (h.x > 0.35) d = min(d, abs(f.x - (h.y - 0.5) * 0.4) + step(0.33, abs(f.y)));
  if (h.y > 0.45) d = min(d, abs(f.y - (h.z - 0.5) * 0.5) + step(0.3, abs(f.x)));
  if (h.z > 0.52) d = min(d, abs(f.x - f.y * (h.w > 0.5 ? 1.0 : -1.0)) * 0.7 + step(0.3, abs(f.y)));
  if (h.w > 0.82) d = min(d, abs(length(f) - 0.2));
  return 1.0 - smoothstep(0.045, 0.085, d);
}

// Tilts a normal by a height field known only per pixel (metres).
vec3 relief(vec3 n, vec3 pos, float h) {
  vec3 dx = dFdx(pos), dy = dFdy(pos);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}

void main() {
  float dist = length(vRel);
  float farFade = 1.0 - smoothstep(750.0, 900.0, dist);
  if (farFade < 0.999 && ign(gl_FragCoord.xy, uFrame) > farFade) discard;
  vec3 n = normalize(vNormal);
  vec3 plain = n;
  vec3 wp = uCamPos + vRel;
  float grain = gnoise(vLocal.xy * 6.0 + vLocal.z * 5.0) * 0.6 + gnoise(vLocal.zy * 19.0) * 0.35;
  float pit = gnoise(vLocal.xy * 31.0 + 5.0);
  // Weathered stone: the same broken faces as the cliffs, small, with lichen and moss.
  vec4 weather = texture(uDetail, vec3(vec2(vLocal.x + vLocal.z * 0.7, vLocal.y) / 2.3 + vInfo.z, 0.0));
  vec3 albedo = vec3(0.19, 0.176, 0.155) * (1.0 + grain * 0.3 + pit * 0.1) * (0.55 + 0.95 * weather.b);
  albedo = mix(albedo, albedo * vec3(1.18, 1.04, 0.84), smoothstep(0.45, 0.75, weather.a));
  albedo = mix(albedo, vec3(0.36, 0.37, 0.25), smoothstep(0.38, 0.55, gnoise(vLocal.xy * 7.3 + vLocal.z * 9.0) + gnoise(vLocal.zy * 17.0) * 0.4) * 0.5);
  albedo = mix(albedo, vec3(0.42, 0.24, 0.06), smoothstep(0.5, 0.62, gnoise(vLocal.yx * 11.0 + 4.0)) * 0.35);
  float moss = smoothstep(0.1, -0.2, vLocal.y - 0.46 - grain * 0.55) + smoothstep(0.6, 0.95, n.y) * smoothstep(-0.2, 0.25, grain);
  albedo = mix(albedo, mix(vec3(0.035, 0.07, 0.012), vec3(0.12, 0.18, 0.03), clamp(pit * 1.6 + 0.5, 0.0, 1.0)), clamp(moss, 0.0, 1.0) * 0.9);
  float front = smoothstep(0.55, 0.75, vFace.z);
  float cut = front * script(vLocal.xy + vec2(gnoise(vLocal.xy * 9.0), 0.0) * 0.012, vInfo.z);
  if (vHerd > 0.5 && dist < 65.0) {
    vec2 seal = (vLocal.xy - vec2(0.025, 1.72)) / vec2(0.37, 0.39);
    seal.y = -seal.y;
    float d = carvedHerd(seal + vec2(grain, pit) * 0.009);
    float width = max(dist * 0.0009, 0.013);
    float incised = (1.0 - smoothstep(0.025, 0.035 + width, d)) * (1.0 - smoothstep(0.90, 0.98, length(seal)));
    cut = mix(cut, front * incised, (1.0 - smoothstep(0.95, 1.1, length(seal))) * (1.0 - smoothstep(36.0, 65.0, dist)));
  }
  float ring = front * vInfo.y * (1.0 - smoothstep(0.012, 0.032, abs(length(vLocal.xy - vec2(0.0, 2.3)) - 0.12)));
  albedo *= 1.0 - max(cut, ring) * 0.6;
  float keepFine = 1.0 - smoothstep(14.0, 50.0, dist);
  n = relief(n, vRel, (weather.b * 0.05 + grain * 0.008 + pit * 0.003 - max(cut, ring) * 0.014) * keepFine);
  float shadow = horizonLight(wp.y, max(vGround, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp)
    * keyShadow(wp, plain, 0.05, ign(gl_FragCoord.xy, uFrame) * TAU);
  float ao = mix(0.38, 1.0, smoothstep(0.1, 0.9, vLocal.y)) * (0.7 + 0.55 * min(weather.b, 0.6));
  albedo *= mix(1.0, 0.62, uWet);
  vec3 col = litPBR(albedo, n, normalize(vRel), wp.y, shadow, ao, mix(0.64, 0.20, uWet), 0.0);
  col += albedo * vec3(0.6, 0.62, 0.35) * sunLight(wp.y) * max(uSunDir.y, 0.0) * 0.028 * ao;
  float breath = 0.65 + 0.35 * sin(uTime * 1.25 + vInfo.z * 20.0 - vLocal.y * 3.2);
  float call = mix(1.0, 0.28, vInfo.x);
  col += vec3(0.2, 0.95, 0.74) * cut * breath * call * (0.07 + 0.42 * uNight + vInfo.w * 0.9);
  col += vec3(1.0, 0.7, 0.26) * ring * breath * (0.14 + 0.55 * uNight + vInfo.w * 2.2);
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;

// A rough tapering slab: rings of points, weathered and chipped, the front face kept flat
// enough to carry its writing.
function slab() {
  const rng = createRng(0x51ab);
  const levels = [[0, 0.5, 0.31], [0.45, 0.47, 0.28], [1.05, 0.46, 0.26], [1.65, 0.43, 0.235], [2.2, 0.38, 0.2], [2.55, 0.27, 0.15], [2.74, 0.09, 0.07]];
  const AROUND = 28, SUB = 4;
  const fine = [];
  for (let l = 0; l + 1 < levels.length; l++) {
    for (let s = 0; s < SUB; s++) fine.push(levels[l].map((v, i) => v + (levels[l + 1][i] - v) * (s / SUB)));
  }
  fine.push(levels.at(-1));
  const rings = fine.map(([y, w, d], l) => Array.from({ length: AROUND }, (_, k) => {
    const a = (k / AROUND) * TAU;
    // Squarish in plan, with broad faces front and back.
    const c = Math.cos(a), s = Math.sin(a);
    const x = Math.sign(c) * Math.pow(Math.abs(c), 0.55) * w, z = Math.sign(s) * Math.pow(Math.abs(s), 0.42) * d;
    const front = s > 0.55;
    const lump = noise3(x * 4.1, y * 3.3, z * 4.1, 17) * 0.05 + noise3(x * 11, y * 9, z * 11, 23) * 0.022;
    const chip = Math.max(0, noise3(x * 2.3 + 7, y * 2.1, z * 2.3, 31) - 0.35) * 0.14;
    const keep = front ? 0.28 : 1;
    const swell = 1 + (lump - chip) * keep / Math.max(w, 0.2);
    const rough = (l === 0 ? 0.008 : 0.01) * keep;
    return [x * swell + rng.range(-rough, rough) + y * 0.02, y + rng.range(-rough, rough) + (front ? 0 : lump * 0.4), z * swell + rng.range(-rough, rough) * 0.6];
  }));
  const pos = [], nor = [];
  // Normals softened across the grid, then pulled back toward the facet so edges stay crisp.
  const soft = rings.map((ring, l) => ring.map((p, k) => {
    const up = rings[Math.min(l + 1, rings.length - 1)][k], down = rings[Math.max(l - 1, 0)][k];
    return V.norm(V.cross(V.sub(ring[(k + AROUND - 1) % AROUND], ring[(k + 1) % AROUND]), V.sub(up, down)));
  }));
  const tri = (a, b, c, na, nb, nc) => {
    const flat = V.norm(V.cross(V.sub(b, a), V.sub(c, a)));
    [[a, na], [b, nb], [c, nc]].forEach(([p, n]) => {
      pos.push(...p);
      const m = n ? V.norm(V.lerp(flat, V.dot(n, flat) < 0 ? V.scale(n, -1) : n, 0.55)) : flat;
      nor.push(...m);
    });
  };
  for (let l = 0; l + 1 < rings.length; l++) {
    for (let k = 0; k < AROUND; k++) {
      const j = (k + 1) % AROUND;
      tri(rings[l][k], rings[l + 1][k], rings[l][j], soft[l][k], soft[l + 1][k], soft[l][j]);
      tri(rings[l][j], rings[l + 1][k], rings[l + 1][j], soft[l][j], soft[l + 1][k], soft[l + 1][j]);
    }
  }
  const top = rings.at(-1);
  for (let k = 1; k + 1 < AROUND; k++) tri(top[0], top[k + 1], top[k]);
  return { pos: new Float32Array(pos), nor: new Float32Array(nor) };
}

const MAX = 24;

export class StonesView {
  constructor(gl) {
    this.gl = gl;
    this.program = program(gl, 'stones', VS, FS);
    this.cast = program(gl, 'stones-shadow', VS, 'void main() {}');
    const m = slab();
    this.at = new Float32Array(MAX * 4);
    this.info = new Float32Array(MAX * 4);
    this.mesh = mesh(gl, [
      { loc: 0, data: m.pos, size: 3 },
      { loc: 1, data: m.nor, size: 3 },
      { loc: 2, data: this.at, size: 4, divisor: 1, dynamic: true },
      { loc: 3, data: this.info, size: 4, divisor: 1, dynamic: true },
    ]);
    this.mesh.count = m.pos.length / 3;
  }

  drawShadow(frame, view) {
    this.draw(frame, view, null, this.cast);
  }

  draw(frame, view, planes, using = null) {
    const list = view.stones;
    if (!list?.length) return;
    const n = Math.min(list.length, MAX);
    for (let i = 0; i < n; i++) {
      const s = list[i];
      this.at.set([s.x, s.z, s.yaw, s.scale], i * 4);
      // A negative noise seed marks the journey stone without another instance attribute.
      this.info.set([s.read, s.heart, s.id === 'sjourney' ? -s.seed : s.seed, s.heart ? Math.max(s.song, s.answered * 0.35) : 0], i * 4);
    }
    this.mesh.update(2, this.at);
    this.mesh.update(3, this.info);
    (using || this.program).use(frame);
    this.mesh.draw(n, this.gl.TRIANGLES, this.mesh.count);
  }
}
