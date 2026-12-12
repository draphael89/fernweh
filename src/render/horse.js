// The horse: built in Blender (tools/blender/horse.py), posed live by the mount record
// (horse-pose.js) and lit here. The coat carries its grain, sheen and dapples per pixel from
// the rest pose; mane, forelock and tail are cards cut into strands by an atlas made here with
// the same rule as tools/blender/horse_hair.py.
import { program, texture, generateMips } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL, WORLD_GLSL, LIT_AT } from '../shaders/world.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { HeroMesh, SKIN_GLSL, fetchHero } from './hero-mesh.js';
import { poseHorse } from './horse-pose.js';
import { windAt } from '../world/gust.js';
import { V, boxVisible, clamp, lerp, smoothstep } from '../core/math.js';

const URL_HERO = new URL('../../assets/horse.hero', import.meta.url).href;

// ------------------------------------------------------------------------------ strands

const TILE_W = 64, TILE_H = 256, VARIANTS = 4;
const STRANDS = [17, 13, 9, 5];                     // dense, full, wisp, lash
const WIDTH = [0.84, 0.60, 0.42, 0.40];
const LENGTH = [0.90, 0.80, 0.68, 0.80];

function strandHash(i, s) {
  let x = (Math.imul(i, 374761393) + Math.imul(s, 668265263)) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  return (x & 0xffff) / 65535;
}

// Red: the strands. Green: each strand's shade, shared in part by its clump. Blue: the same
// lock as a few tapering clumps of strands, which the shader fades to once single strands
// grow finer than pixels, so a far mane stays hair rather than turning to paper.
const CLUMPS = [3, 3, 2, 2];
const CLUMP_WIDTH = [1.40, 1.08, 0.82, 0.80];
export function strandAtlas() {
  const width = TILE_W * 4 * VARIANTS;
  const data = new Uint8Array(width * TILE_H * 4);
  for (let cls = 0; cls < 4; cls++) {
    const n = STRANDS[cls];
    for (let variant = 0; variant < VARIANTS; variant++) {
      const seed = cls * 16 + variant + 1;
      const lanes = Array.from({ length: n }, (_, i) => {
        const [h1, h2, h3, h4] = [0, 1, 2, 3].map((k) => strandHash(i * 4 + k, seed));
        return { x0: (i + 0.5 + (h1 - 0.5) * 0.8) / n, h2, h3, length: Math.min(1, LENGTH[cls] + (1.02 - LENGTH[cls]) * h4), shade: 0.22 + 0.78 * strandHash(i + 97, seed) };
      });
      const edge = cls === 0 ? 0.16 : 0.07;
      const locks = Array.from({ length: CLUMPS[cls] }, (_, i) => {
        const [h1, h2, h3, h4] = [0, 1, 2, 3].map((k) => strandHash(i * 4 + k + 211, seed));
        const m = CLUMPS[cls];
        return { x0: (i + 0.5 + (h1 - 0.5) * 0.35) / m, h2, h3, half: (0.5 / m) * CLUMP_WIDTH[cls] * (0.8 + 0.35 * h4), length: 0.70 + 0.30 * strandHash(i + 307, seed), shade: 0.15 + 0.85 * strandHash(i + 401, seed) };
      });
      for (let row = 0; row < TILE_H; row++) {
        const u = (row + 0.5) / TILE_H;
        const at = lanes.map((l) => {
          let x = l.x0 + 0.045 * Math.sin(u * (5 + 6 * l.h2) + l.h3 * 6.283) * (0.25 + u);
          x += (0.5 + (l.x0 - 0.5) * 0.55 - x) * u ** 2.2 * 0.7;
          const half = u < l.length ? (WIDTH[cls] / n) * (1 - 0.9 * smoothstep(0.35 * l.length, l.length, u)) : 0;
          return [x, half, l.shade];
        });
        for (let col = 0; col < TILE_W; col++) {
          const v = (col + 0.5) / TILE_W;
          let cover = 0, shade = 0.45;
          for (const [x, half, s] of at) {
            if (half <= 0) continue;
            const c = clamp((half - Math.abs(v - x)) / (1.4 / TILE_W) + 0.5);
            if (c > cover) { cover = c; shade = s; }
          }
          if (cls === 0) cover = Math.max(cover, smoothstep(0.46, 0.20, u));
          let frame = smoothstep(0, edge, v) * smoothstep(1, 1 - edge, v);
          if (cls !== 3) {
            const jag = 0.030 * (1 + Math.sin(v * 37 + variant * 2.1)) + 0.012 * Math.sin(v * 91 + variant);
            frame *= smoothstep(-0.005, 0.075, u - Math.max(jag, 0));
          }
          frame *= smoothstep(1, 0.965, u);
          let solid = 0, tone = 0.5, near = 9;
          for (const k of locks) {
            let x = k.x0 + 0.05 * Math.sin(u * (3.5 + 3 * k.h2) + k.h3 * 6.283) * (0.3 + u);
            x += (0.5 + (k.x0 - 0.5) * 0.6 - x) * u ** 2.4 * 0.6;
            const half = u < k.length ? k.half * (1 - 0.88 * smoothstep(0.30 * k.length, k.length, u)) : 0;
            if (half > 0) solid = Math.max(solid, clamp((half - Math.abs(v - x)) / (2.2 / TILE_W) + 0.5));
            if (Math.abs(v - x) < near) { near = Math.abs(v - x); tone = k.shade; }
          }
          if (cls === 0) solid = Math.max(solid, smoothstep(0.55, 0.28, u) * smoothstep(0.46, 0.36, Math.abs(v - 0.5)));
          solid *= smoothstep(0.0, 0.07, u) * smoothstep(0.0, 0.05, v) * smoothstep(1.0, 0.95, v);
          const o = (row * width + (cls * VARIANTS + variant) * TILE_W + col) * 4;
          data[o] = Math.round(cover * frame * 255);
          data[o + 1] = Math.round(lerp(shade, tone, 0.5) * 255);
          data[o + 2] = Math.round(solid * 255);
          data[o + 3] = 255;
        }
      }
    }
  }
  return { w: width, h: TILE_H, data };
}

// ------------------------------------------------------------------------------ shaders

const VS = `
${PROJECT_GLSL}
${SKIN_GLSL}
uniform vec3 uOffset;          // the mount relative to the camera
uniform float uTime;
uniform float uStir;           // how hard the air tugs at loose ends
out vec3 vRel;
out vec3 vNormal;
out vec3 vFlow;
out vec3 vColor;
out float vAo;
out vec3 vRest;
out vec2 vCard;                // along the card, across it
out vec2 vExtra;               // dapple zone, spare
flat out int vKind;
flat out int vByte;
// Which way mane and tail run, at rest: down, back over the croup, forward off the brow.
// Smooth over every card, so the sheen on them never breaks into facets.
vec3 hang(vec3 p) {
  vec3 way = vec3(0.0, -1.0, 0.12);
  way = mix(way, vec3(0.0, -0.42, 1.0), smoothstep(1.30, 1.44, p.y) * smoothstep(0.55, 0.78, p.z));
  way = mix(way, vec3(0.0, -0.72, -0.70), smoothstep(-1.0, -1.08, p.z) * smoothstep(1.72, 1.84, p.y));
  return normalize(way);
}
// Which way the hair of the coat lies, at rest.
vec3 lie(vec3 p, vec3 n) {
  vec3 flow = vec3(0.0, -0.45, 1.0);                                          // barrel: back and down
  float legs = 1.0 - smoothstep(0.78, 1.02, p.y);
  flow = mix(flow, vec3(0.0, -1.0, 0.08), legs);
  float neck = smoothstep(-0.45, -0.70, p.z) * smoothstep(1.05, 1.3, p.y);
  flow = mix(flow, vec3(0.0, -0.72, 0.68), neck);
  float face = smoothstep(-1.04, -1.12, p.z) * smoothstep(1.38, 1.5, p.y);
  flow = mix(flow, vec3(0.0, 0.75, 0.66), face);
  flow += vec3(0.35 * sin(p.z * 5.3 + p.y * 3.1), 0.12 * sin(p.z * 9.0), 0.0) * (1.0 - face);
  flow -= n * dot(flow, n);
  return normalize(flow + vec3(1e-4, 0.0, 0.0));
}
void main() {
  int kind = int(aExtra.x * 255.0 + 0.5);
  vec3 p = aPos;
  if (kind == 3 && aPos.y > 0.3 && aExtra.y * 255.0 < 191.5) {
    // Loose ends shiver on their own, over the swing of their chains (not lashes or the
    // short hair over the hooves).
    float u = aExtra.z;
    float seed = aExtra.y * 255.0 * 1.7 + dot(floor(aPos * 11.0), vec3(1.3, 3.7, 2.1));
    p.x += sin(uTime * (5.0 + uStir * 6.0) + seed + u * 7.0) * u * u * (0.006 + 0.016 * uStir);
    p.y += cos(uTime * (4.1 + uStir * 5.0) + seed * 1.3 + u * 6.0) * u * u * (0.003 + 0.008 * uStir);
  }
  mat4 skin = skinMatrix();
  vRel = uOffset + (skin * vec4(p, 1.0)).xyz;
  vNormal = mat3(skin) * aNormal;
  vFlow = mat3(skin) * (kind == 3 ? hang(aPos) : lie(aPos, normalize(aNormal)));
  vColor = aColor.rgb;
  vAo = aColor.a;
  vRest = aPos;
  vCard = aExtra.zw;
  vExtra = aExtra.zw;
  vKind = kind;
  vByte = int(aExtra.y * 255.0 + 0.5);
  gl_Position = project(vRel);
}`;

const CUT_GLSL_HORSE = `
uniform sampler2D uStrands;
uniform float uAppear;
flat in int vKind;
flat in int vByte;
in vec2 vCard;
in vec3 vRest;
float noise3h(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n = dot(i, vec3(1.0, 57.0, 113.0));
  vec4 a = fract(sin(vec4(n, n + 1.0, n + 57.0, n + 58.0)) * 43758.5453);
  vec4 b = fract(sin(vec4(n + 113.0, n + 114.0, n + 170.0, n + 171.0)) * 43758.5453);
  vec4 c = mix(a, b, f.z);
  vec2 d = mix(c.xz, c.yw, f.x);
  return mix(d.x, d.y, f.y);
}
// Coverage and strand shade of a card here, read from the mip that matches the pixel (the
// blurred coverage is lifted so far locks do not thin away). Once strands grow finer than
// pixels the card turns into the solid shape of its lock, so a far mane never breaks into
// noise; one fixed cut then gives an edge that holds still without help from history.
vec2 strandAt() {
  int cls = vByte >> 6;
  int tile = cls * 4 + (vByte & 63) % 4;
  vec2 uv = vec2((float(tile) + clamp(vCard.y, 0.5 / 64.0, 1.0 - 0.5 / 64.0)) / 16.0, clamp(vCard.x, 0.5 / 256.0, 1.0 - 0.5 / 256.0));
  float spread = fwidth(vCard.y);
  float lod = clamp(log2(max(max(spread * 64.0, fwidth(vCard.x) * 160.0), 1.0)) - 0.4, 0.0, 3.0);
  float strands = textureLod(uStrands, uv, lod).r * (1.0 + lod * 0.2);
  float clumps = textureLod(uStrands, uv, min(lod, 1.6)).b;
  float shade = textureLod(uStrands, uv, max(lod - 1.1, 0.0)).g;
  float n = cls == 0 ? 17.0 : cls == 1 ? 13.0 : cls == 2 ? 9.0 : 5.0;
  float pixels = 1.0 / (n * max(spread, 1e-5));
  return vec2(mix(clumps, strands, smoothstep(1.4, 3.2, pixels)), shade);
}
// While the shapes change, the horse gathers out of drifting light.
float gathering() {
  if (uAppear >= 0.999) return 1.0;
  float n = noise3h(vRest * 17.0) * 0.55 + noise3h(vRest * 5.0) * 0.45;
  return uAppear * 1.25 - 0.12 - n * 0.9 - vRest.y * 0.04 + 0.1;
}`;

const SHADOW_FS = `
${CUT_GLSL_HORSE}
void main() {
  if (gathering() < 0.0) discard;
  if (vKind == 3 && strandAt().x < 0.45) discard;
}`;

const FS = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
${BIOME_GLSL}
${WORLD_GLSL}
${CUT_GLSL_HORSE}
uniform float uNight;
uniform float uWetCoat;
uniform float uSpirit;
uniform float uOath;
uniform float uTime;
uniform float uFrame;
in vec3 vRel;
in vec3 vNormal;
in vec3 vFlow;
in vec3 vColor;
in float vAo;
in vec2 vExtra;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;

// Noise drawn out along a lie f (square to the horse's side axis) and fine across it, at
// three sizes. Fixed axes keep it continuous over every curve of the body.
vec3 grainAlong(vec3 p, vec3 f) {
  vec3 q = vec3(dot(p, f), p.x, dot(p, vec3(0.0, f.z, -f.y)));
  return vec3(noise3h(q * vec3(34.0, 230.0, 230.0)), noise3h(q * vec3(13.0, 88.0, 88.0) + 7.0), noise3h(q * vec3(6.0, 36.0, 36.0) + 23.0)) - 0.5;
}
// Barrel, legs, neck and face each comb their own way (as lie() has it in the vertex shader).
vec3 coatGrain(vec3 p) {
  float legs = 1.0 - smoothstep(0.78, 1.02, p.y);
  float neck = smoothstep(-0.45, -0.70, p.z) * smoothstep(1.05, 1.3, p.y);
  float face = smoothstep(-1.04, -1.12, p.z) * smoothstep(1.38, 1.5, p.y);
  vec3 g = grainAlong(p, vec3(0.0, -0.41, 0.912));
  if (legs > 0.01) g = mix(g, grainAlong(p, vec3(0.0, -1.0, 0.0)), legs);
  if (neck > 0.01) g = mix(g, grainAlong(p, vec3(0.0, -0.73, 0.683)), neck);
  if (face > 0.01) g = mix(g, grainAlong(p, vec3(0.0, 0.75, 0.661)), face);
  return g;
}

// Round pale spots in a soft slate ground, of many sizes, merging here and there.
float dapples(vec3 p, float cell) {
  vec3 q = p / cell, i = floor(q - 0.5);
  float spot = 0.0;
  // no coin reaches past 0.64 of a cell, so the eight cells round the nearest corner hold them all
  for (int k = 0; k < 8; k++) {
    vec3 c = i + vec3(k & 1, (k >> 1) & 1, k >> 2);
    float n = dot(c, vec3(1.0, 57.0, 113.0));
    vec4 h = fract(sin(vec4(n, n + 1.7, n + 3.1, n + 5.3)) * 43758.5453);
    float d = length(q - c - 0.15 - h.xyz * 0.7);
    spot += (1.0 - smoothstep(0.16 + 0.26 * h.w, 0.42 + 0.22 * h.w, d)) * (0.55 + 0.45 * h.w);
  }
  return clamp(spot, 0.0, 1.0);
}

void main() {
  float born = gathering();
  if (born < 0.0) discard;
  vec3 view = normalize(vRel);
  vec3 n = normalize(vNormal);
  vec3 albedo = vColor;
  float ao = vAo;
  vec2 strand = vec2(1.0, 0.5);
  vec3 along = vec3(0.0);
  if (vKind == 3) {
    strand = strandAt();
    // One fixed cut: the resolve keeps too little history on the traveller to settle a
    // dithered edge, and the jittered samples alone soften it.
    if (strand.x < 0.5) discard;
    along = normalize(vFlow - n * dot(vFlow, n) + 1e-5);
    albedo *= 0.78 + 0.40 * strand.y;
    // Streaks of finer hair running down each lock, stable on the card.
    float lane = vCard.y * 26.0 + float(vByte & 63) * 3.7;
    float streaks = noise3h(vec3(lane, vCard.x * 7.0, float(vByte >> 6))) - 0.5;
    float streakFade = 1.0 - smoothstep(0.45, 1.2, fwidth(vCard.y * 26.0));
    albedo *= 1.0 + streaks * 0.42 * streakFade;
    n = normalize(n + (strand.y - 0.5 + streaks * 0.6 * streakFade) * 0.5 * normalize(cross(along, view) + 1e-5));
  } else if (dot(n, view) > 0.35) n = -n;

  vec3 wp = uCamPos + vRel;
  ${LIT_AT('wp')}vec3 key = uSunDir.y > -0.04 ? uSunDir : uMoonDir;
  vec4 land = terrainAt(wp.xz, finestLod(wp.xz));
  float near = keyShadow(wp, n, 0.045, ign(gl_FragCoord.xy, uFrame) * TAU);
  if (vKind == 3) near = mix(0.35, 1.0, near);
  float shadow = horizonLight(wp.y, max(land.x, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp) * near;
  albedo *= mix(1.0, 0.72, max(uWet, uWetCoat * 0.6));
  float day = step(-0.04, uSunDir.y);
  vec3 sun = sunLight(wp.y) * mix(1.0, shadow, day) * day;
  float ndl = dot(n, uSunDir);
  float toSun = max(dot(view, uSunDir), 0.0);
  vec3 H = normalize(uSunDir - view);
  float facing = max(-dot(view, n), 0.0);
  float rim = pow(1.0 - facing, 3.0);
  vec3 col;

  if (vKind == 0) {
    // Cowlicks and swirls: the lie of the hair wanders over the body.
    vec3 swirl = vec3(noise3h(vRest * 4.3), noise3h(vRest * 4.3 + 19.0), noise3h(vRest * 4.3 + 41.0)) - 0.5;
    // The grain of the coat, in three sizes so it reads from near and from the saddle's
    // distance: fine hairs, the tufts they make, and long soft streaks.
    vec3 g3 = coatGrain(vRest + swirl * 0.020);
    float foot = length(fwidth(vRest));
    float grain = g3.x * (1.0 - smoothstep(0.35, 1.15, foot * 230.0)) * 0.22
                + g3.y * (1.0 - smoothstep(0.45, 1.35, foot * 88.0)) * 0.17
                + g3.z * (1.0 - smoothstep(0.55, 1.5, foot * 36.0)) * 0.12;
    // Dapples: pale round coins in a soft slate ground, per pixel so no spot has facets.
    float zone = vExtra.x;
    if (zone > 0.004) {
      vec3 warp = vec3(noise3h(vRest * 19.0), noise3h(vRest * 19.0 + 11.0), noise3h(vRest * 19.0 + 29.0)) - 0.5;
      float spot = dapples(vRest + warp * 0.024, 0.071);
      float far = smoothstep(0.18, 0.55, length(fwidth(vRest)) / 0.071);
      spot = mix(spot, 0.45, far);
      float speckle = noise3h(vRest * 120.0) - 0.5;
      albedo = mix(albedo, vec3(0.245, 0.250, 0.278), zone * (1.0 - spot) * clamp(0.68 + speckle * 0.5 * (1.0 - far), 0.0, 1.0));
      albedo = mix(albedo, vec3(0.742, 0.708, 0.640), zone * spot * 0.34);
    }
    // Dark stockings and a cool flank give the pale back a clear edge at galloping distance.
    float stocking = 1.0 - smoothstep(0.35, 0.91, vRest.y);
    float flank = smoothstep(0.15, 0.36, abs(vRest.x)) * (1.0 - smoothstep(1.12, 1.55, vRest.y));
    albedo *= mix(vec3(1.0), vec3(0.43, 0.48, 0.59), max(stocking * 0.88, flank * 0.58));
    albedo *= 1.0 + grain;
    // Cavities stay darker even in full sun, or a white coat shows no muscle at all.
    float hollow = smoothstep(0.28, 0.96, ao);
    albedo *= mix(vec3(0.58, 0.60, 0.66), vec3(1.0), mix(1.0, hollow, 0.88));
    col = litSurface(albedo, n, wp.y, shadow, ao);
    // Light wraps a little round the hair.
    float wrapped = pow(clamp((ndl + 0.35) / 1.35, 0.0, 1.0), 2.0) - max(ndl, 0.0) * 0.55;
    col += albedo * sun * max(wrapped, 0.0) * 0.045;
    // The sheen lies across the hairs and slides over the muscles as the horse moves.
    vec3 T = vFlow + swirl * 0.4;
    T = normalize(T - n * dot(T, n) + n * (grain * 1.5));
    float th = dot(T, H);
    float across = sqrt(max(1.0 - th * th, 0.0));
    float lobe = pow(across, 60.0) * 0.80 + pow(sqrt(max(1.0 - pow(dot(T, H) + 0.24, 2.0), 0.0)), 14.0) * 0.22;
    vec3 pearl = mix(vec3(1.0, 0.92, 0.79), vec3(0.82, 0.90, 1.10), rim);
    float gloss = 0.72 + 0.9 * noise3h((vRest + swirl * 0.05) * vec3(11.0, 9.0, 6.0) + 3.0);
    col += sun * pearl * lobe * gloss * pow(max(dot(n, H), 0.0), 2.0) * smoothstep(-0.08, 0.35, ndl) * 0.105 * ao * (1.0 + grain * 3.0);
    vec3 r = reflect(view, n);
    col += skyLight(r) / PI * pearl * pow(1.0 - facing, 4.0) * 0.17 * ao * (1.0 + grain * 2.6);
    // Wet from the sea, it darkens and shines.
    float wet = uWetCoat * (1.0 - smoothstep(0.05, 0.5, wp.y));
    col = mix(col, col * 0.62 + skyLight(r) / PI * 0.06, wet);
  } else if (vKind == 3) {
    if (uOath > .5 && uSpirit < -1.5) {
      vec3 ends = uOath > 1.5 ? vec3(.65,.064,.029) : vec3(.03,.23,.31);
      albedo = mix(albedo, ends, smoothstep(.42,1.,vCard.x)*.82);
    }
    float wrapped = pow(clamp((ndl + 0.75) / 1.75, 0.0, 1.0), 1.5);
    float deep = mix(1.0, ao, 0.55);
    col = albedo * (sun * wrapped * deep + skyLight(n) * ao * 0.96 + uMoonLight * max(dot(n, uMoonDir) * 0.6 + 0.4, 0.0)) / PI;
    // Sunlight comes through the locks, warm, and burns gold against a low sun.
    float behind = 0.22 * max(-ndl, 0.0) + 0.65 * pow(toSun, 3.0);
    col += albedo * mix(vec3(1.0, 0.94, 0.84), vec3(1.30, 0.84, 0.42), toSun) * sunLight(wp.y) * day * cloudShadow(wp) * behind * 0.28 * (0.35 + 0.65 * vCard.x);
    float th = dot(along, H) + (strand.y - 0.5) * 0.35;
    float first = pow(max(1.0 - th * th, 0.0), 70.0);
    float th2 = dot(along, H) - 0.28;
    float second = pow(max(1.0 - th2 * th2, 0.0), 16.0);
    float bright = 0.25 + albedo.g * 1.25;             // dark hair keeps its darkness
    float ends = 1.0 - 0.65 * smoothstep(0.6, 1.0, vCard.x);   // thin tips never sparkle
    col += sun * (first * 0.070 * bright * ends + second * albedo * 0.18) * smoothstep(-0.35, 0.3, ndl) * deep;
  } else {
    col = litSurface(albedo, n, wp.y, shadow, ao);
    vec3 r = reflect(view, n);
    float fres = 0.04 + 0.96 * pow(1.0 - facing, 5.0);
    if (vKind == 1) {
      col += sun * pow(max(dot(n, H), 0.0), 520.0) * 20.0 * max(ndl, 0.0);
      col += skyLight(r) / PI * fres * 1.3 * ao;
      col += skyLight(vec3(0.0, 1.0, 0.0)) * pow(max(dot(r, normalize(vec3(0.2, 0.9, 0.25))), 0.0), 70.0) * 0.9;
    } else if (vKind == 2) {
      // Matte horn, striped along its growth.
      float streak = noise3h(vRest * vec3(190.0, 26.0, 190.0)) - 0.5;
      float rings = sin(vRest.y * 520.0 + noise3h(vRest * 60.0) * 4.0);
      float fade = 1.0 - smoothstep(0.5, 1.4, fwidth(vRest.y * 520.0));
      albedo *= 1.0 + streak * 0.5 + rings * 0.07 * fade;
      col = litSurface(albedo, n, wp.y, shadow, ao);
      col += sun * pow(max(dot(n, H), 0.0), 26.0) * 0.028 * max(ndl, 0.0);
      col += skyLight(r) / PI * fres * 0.12 * ao;
    } else {
      col = vColor * (skyLight(vec3(0.0, 1.0, 0.0)) * 0.75 + sun * 0.22) / PI * 2.4;
    }
  }
  col += rim * (sun * (0.025 + pow(toSun, 2.0) * 0.070) + skyLight(vec3(0.0, 1.0, 0.0)) * 0.032) * (0.14 + albedo * 1.15) * ao;
  col += vColor * vec3(0.020, 0.036, 0.064) * uNight * (1.0 + rim * 5.0);
  if (uSpirit > -1.5) {
    // A dark mare with the night sky under her skin. The crests of the
    // mane and the tail catch light first when a star is turned aside.
    vec3 tint = mix(vec3(1.0,0.047,0.012),vec3(0.21,0.79,1.0),smoothstep(-0.6,0.65,uSpirit));
    vec3 p = vRest * 28.0;
    float glint = smoothstep(0.74,0.99,noise3h(p)) * (0.4+0.4*cos(uTime*3.1+vRest.y*14.0));
    float hair = vKind == 3 ? .57 + .36 * sin(vRest.y * 8.0 + uTime) : 0.0;
    col = col * vec3(.07,.14,.31) + tint * (.055 + .82 * rim + hair + glint + max(0.,uSpirit-1.));
  }
  if (uAppear < 0.999) col += vec3(1.0, 0.72, 0.34) * (1.0 - smoothstep(0.0, 0.16, born)) * 2.2;
  oColor = vec4(col, 1.0);
  oDist = -length(vRel);
}`;

// ------------------------------------------------------------------------------ the view

const NONE = new Float32Array(16);

export class HorseView {
  static async load(gl) {
    return new HorseView(gl, await fetchHero(URL_HERO));
  }

  constructor(gl, hero) {
    this.gl = gl;
    if (hero instanceof HorseView) {
      this.program = hero.program;
      this.depth = hero.depth;
      this.hero = new HeroMesh(gl, hero.hero);
      this.strands = hero.strands;
      this.warmed = hero.warmed;
      this.snap();
      return;
    }
    this.program = program(gl, 'horse', VS, FS);
    this.depth = program(gl, 'horse-shadow', VS, SHADOW_FS);
    this.hero = new HeroMesh(gl, hero);
    const a = strandAtlas();
    this.strands = texture(gl, { w: a.w, h: a.h, data: a.data, filter: 'linear', mips: true });
    generateMips(gl, this.strands);
    this.warmed = new Set();
    this.snap();
  }

  // Forgets planted hooves and swinging hair, as after being set down somewhere else. The
  // skeleton's working tables are kept, so the next landing does not build them again.
  snap() {
    const { rig, sk } = this.memory || {};
    this.memory = sk ? { rig, sk } : {};
    this.posed = null;
    this.posedFor = null;
  }

  // Poses the skeleton once for this view, whichever of the shadow or colour passes asks first.
  prepare(view) {
    if (this.posedFor === view) return;
    const mount = view.mount;
    const height = view.heightAt || (() => mount.y);
    const gust = windAt(mount.x, mount.y + 1.5, mount.z, view.time, height).strength;
    this.posed = poseHorse({ ...mount, time: view.time, gust }, height, this.hero.header, this.memory);
    this.hooves = this.posed.hooves;
    this.stir = clamp(Math.abs(mount.speed) / 15 + gust * 0.3);
    this.hero.setBones(this.posed.matrices);
    this.posedFor = view;
  }

  seen(view, planes) {
    const m = view.mount;
    if (!m) return false;
    if (!planes) return true;
    const c = view.camera.pos;
    return boxVisible(planes, m.x - c[0] - 3, m.y - c[1] - 1, m.z - c[2] - 3, m.x - c[0] + 3, m.y - c[1] + 3.5, m.z - c[2] + 3);
  }

  render(shader, frame, view, extra) {
    const m = view.mount;
    shader.use(frame, {
      uBones: this.hero.bones, uStrands: this.strands,
      uOffset: V.sub([m.x, m.y, m.z], view.camera.pos),
      uAppear: m.appear ?? 1, uStir: this.stir, uSpirit: m.spirit ?? -2,
      uOath: !view.crossing?.oath ? 0 : view.crossing.oath === 'thorn' ? 2 : 1,
      uWetCoat: m.anim === 'swim' || m.y < 0 ? 1 : 0,
    }, extra);
    this.hero.draw();
  }

  // Posed once a frame, before the shadow maps and the picture are drawn from it, and even
  // when out of sight, so hooves and hair keep their place.
  makeReady(frame, view) {
    if (view.mount) {
      this.prepare(view);
      this.ground(frame, view);
    } else if (this.posed) this.snap();
  }

  // Where it touches the earth, for the contact shade every lit thing near it reads.
  ground(frame, view) {
    const m = view.mount;
    const height = view.heightAt || (() => m.y);
    const there = m.anim === 'swim' ? 0 : m.appear ?? 1;
    const hooves = new Float32Array(16);
    ['LH', 'RH', 'LF', 'RF'].forEach((leg, i) => {
      const p = this.hooves[leg], under = height(p[0], p[2]);
      hooves.set([p[0], under, p[2], there * clamp(1 - (p[1] - under) / 0.35)], i * 4);
    });
    const under = height(m.x, m.z);
    frame.uHooves = hooves;
    frame.uBelly = [m.x, under, m.z, m.heading];
    frame.uBellyOn = there * clamp(1 - (m.y - under) / 0.7);
  }

  // The driver builds a program for its target the first time it draws, which can stall a
  // frame; so each is drawn once with everything discarded while the bird is still aloft,
  // not at the moment of landing.
  warm(shader, frame) {
    if (this.warmed.has(shader)) return;
    this.warmed.add(shader);
    shader.use(frame, { uBones: this.hero.bones, uStrands: this.strands, uOffset: [0, -1000, 0], uAppear: 0, uStir: 0, uWetCoat: 0 }, { uBirdShade: 0 });
    this.hero.draw();
  }

  draw(frame, view, planes) {
    this.makeReady(frame, view);
    if (!view.mount) return this.warm(this.program, frame);
    if (!this.seen(view, planes)) return;
    this.warmed.add(this.program);
    // The soft mark under a high bird is for the ground; on its own back only the maps count.
    // Its own legs are not darkened by the mark it makes on the ground.
    this.render(this.program, frame, view, { uBirdShade: 0, uBellyOn: 0, uHooves: NONE });
  }

  drawShadow(frame, view) {
    if (!view.mount) return this.warm(this.depth, frame);
    this.prepare(view);
    this.warmed.add(this.depth);
    this.render(this.depth, frame, view, {});
  }
}

// The same horse as somebody else (a companion, src/net/coop.js): posed from view.friendMount.
// It leaves the ground's contact shade alone, which follows the traveller's own hooves.
export class OtherHorse extends HorseView {
  static async load(gl) {
    return new OtherHorse(gl, await fetchHero(URL_HERO));
  }

  // The picture as this horse reads it, made once a frame.
  theirs(view) {
    if (this.asked !== view) {
      this.asked = view;
      const mount = view.friendMount || view.crossing?.herd?.mare || view.crossing?.parting?.mare;
      this.seenAs = mount ? { ...view, mount } : null;
    }
    return this.seenAs;
  }

  makeReady(frame, view) {
    const v = this.theirs(view);
    if (v) this.prepare(v);
    else if (this.posed) this.snap();
  }

  draw(frame, view, planes) {
    const v = this.theirs(view);
    this.makeReady(frame, view);
    if (!v || !this.seen(v, planes)) return;
    this.render(this.program, frame, v, { uBirdShade: 0, uBellyOn: 0, uHooves: NONE });
  }

  drawShadow(frame, view) {
    const v = this.theirs(view);
    if (!v) return;
    this.prepare(v);
    this.render(this.depth, frame, v, {});
  }
}
