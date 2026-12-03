// Standing stones, taller than a person, with writing that is faintly its own light.
import { program, mesh } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';
import { createRng } from '../core/rng.js';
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
  vInfo = iInfo;
  vGround = ground;
  gl_Position = project(vRel);
}`;

const FS = `
${SHARED}
uniform float uNight;
uniform float uTime;
in vec3 vRel;
in vec3 vNormal;
in vec3 vLocal;
in vec3 vFace;
in vec4 vInfo;
in float vGround;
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

void main() {
  float dist = length(vRel);
  vec3 n = normalize(vNormal);
  vec3 wp = uCamPos + vRel;
  float grain = gnoise(vLocal.xy * 6.0 + vLocal.z * 5.0) * 0.6 + gnoise(vLocal.zy * 19.0) * 0.35;
  float pit = gnoise(vLocal.xy * 31.0 + 5.0);
  vec3 albedo = vec3(0.165, 0.158, 0.148) * (1.0 + grain * 0.42 + pit * 0.12);
  float moss = smoothstep(0.1, -0.2, vLocal.y - 0.42 - grain * 0.5) + smoothstep(0.6, 0.95, n.y) * smoothstep(-0.1, 0.3, grain);
  albedo = mix(albedo, vec3(0.048, 0.082, 0.018), clamp(moss, 0.0, 1.0) * 0.82);
  float front = smoothstep(0.55, 0.75, vFace.z);
  float cut = front * script(vLocal.xy + vec2(gnoise(vLocal.xy * 9.0), 0.0) * 0.012, vInfo.z);
  float ring = front * vInfo.y * (1.0 - smoothstep(0.012, 0.032, abs(length(vLocal.xy - vec2(0.0, 2.3)) - 0.12)));
  albedo *= 1.0 - max(cut, ring) * 0.6;
  float shadow = horizonLight(wp.y, max(vGround, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp);
  vec3 col = litSurface(albedo, n, wp.y, shadow, mix(0.45, 1.0, smoothstep(0.1, 0.8, vLocal.y)));
  float breath = 0.65 + 0.35 * sin(uTime * 1.25 + vInfo.z * 20.0 - vLocal.y * 3.2);
  float call = mix(1.0, 0.28, vInfo.x);
  col += vec3(0.2, 0.95, 0.74) * cut * breath * call * (0.07 + 0.42 * uNight + vInfo.w * 0.9);
  col += vec3(1.0, 0.7, 0.26) * ring * breath * (0.14 + 0.55 * uNight + vInfo.w * 2.2);
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;

// A rough tapering slab: rings of points, each nudged, joined by flat facets.
function slab() {
  const rng = createRng(0x51ab);
  const levels = [[0, 0.5, 0.31], [0.45, 0.47, 0.28], [1.05, 0.46, 0.26], [1.65, 0.43, 0.235], [2.2, 0.38, 0.2], [2.55, 0.27, 0.15], [2.74, 0.09, 0.07]];
  const AROUND = 12;
  const rings = levels.map(([y, w, d], l) => Array.from({ length: AROUND }, (_, k) => {
    const a = (k / AROUND) * TAU;
    // Squarish in plan, with broad faces front and back.
    const c = Math.cos(a), s = Math.sin(a);
    const x = Math.sign(c) * Math.pow(Math.abs(c), 0.55) * w, z = Math.sign(s) * Math.pow(Math.abs(s), 0.42) * d;
    const rough = l === 0 ? 0.02 : 0.034;
    return [x + rng.range(-rough, rough) + y * 0.02, y + rng.range(-rough, rough), z + rng.range(-rough, rough) * 0.6];
  }));
  const pos = [], nor = [];
  const tri = (a, b, c) => {
    const n = V.norm(V.cross(V.sub(b, a), V.sub(c, a)));
    for (const p of [a, b, c]) {
      pos.push(...p);
      nor.push(...n);
    }
  };
  for (let l = 0; l + 1 < rings.length; l++) {
    for (let k = 0; k < AROUND; k++) {
      const a = rings[l][k], b = rings[l][(k + 1) % AROUND], c = rings[l + 1][k], d = rings[l + 1][(k + 1) % AROUND];
      tri(a, c, b);
      tri(b, c, d);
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

  draw(frame, view) {
    const list = view.stones;
    if (!list?.length) return;
    const n = Math.min(list.length, MAX);
    for (let i = 0; i < n; i++) {
      const s = list[i];
      this.at.set([s.x, s.z, s.yaw, s.scale], i * 4);
      this.info.set([s.read, s.heart, s.seed, s.heart ? Math.max(s.song, s.answered * 0.35) : 0], i * 4);
    }
    this.mesh.update(2, this.at);
    this.mesh.update(3, this.info);
    this.program.use(frame, {});
    this.mesh.draw(n, this.gl.TRIANGLES, this.mesh.count);
  }
}
