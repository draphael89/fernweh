// The horse: built in Blender (tools/blender/horse.py), posed live by the mount record
// (horse-pose.js) and lit here. The coat carries its grain, sheen and dapples per pixel from
// the rest pose; mane, forelock and tail are cards cut into strands by an atlas made here with
// the same rule as tools/blender/horse_hair.py.
import { program, texture, generateMips } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL, WORLD_GLSL } from '../shaders/world.js';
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
uniform float uFrame;
uniform float uWetCoat;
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
  vec4 land = terrainAt(wp.xz, finestLod(wp.xz));
  float near = keyShadow(wp, n, 0.035, ign(gl_FragCoord.xy, uFrame) * TAU);
  if (vKind == 3) near = mix(0.35, 1.0, near);
  float shadow = horizonLight(wp.y, max(land.x, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp) * near;
  float day = sunDayMix();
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
      albedo = mix(albedo, vec3(0.282, 0.284, 0.304), zone * (1.0 - spot) * clamp(0.62 + speckle * 0.5 * (1.0 - far), 0.0, 1.0));
      albedo = mix(albedo, vec3(0.742, 0.708, 0.640), zone * spot * 0.34);
    }
    // Dark stockings and a cool flank give the pale back a clear edge at galloping distance.
    float stocking = 1.0 - smoothstep(0.35, 0.91, vRest.y);
    float flank = smoothstep(0.15, 0.36, abs(vRest.x)) * (1.0 - smoothstep(1.12, 1.55, vRest.y));
    albedo *= mix(vec3(1.0), vec3(0.47, 0.51, 0.62), max(stocking * 0.85, flank * 0.50));
    albedo *= 1.0 + grain;
    // Cavities stay darker even in full sun, or a white coat shows no muscle at all.
    float hollow = smoothstep(0.30, 0.96, ao);
    albedo *= mix(vec3(0.665, 0.672, 0.712), vec3(1.0), mix(1.0, hollow, 0.85));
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
    float wrapped = pow(clamp((ndl + 0.75) / 1.75, 0.0, 1.0), 1.5);
    float deep = mix(1.0, ao, 0.55);
    col = albedo * (sun * wrapped * deep + skyLight(n) * ao * 0.96 + uMoonLight * max(dot(n, uMoonDir) * 0.6 + 0.4, 0.0)) / PI;
    // Sunlight comes through the locks, warm, and burns gold against a low sun.
    float behind = 0.16 * max(-ndl, 0.0) + 0.55 * pow(toSun, 3.0);
    col += albedo * mix(vec3(1.0, 0.94, 0.84), vec3(1.25, 0.82, 0.42), toSun) * sunLight(wp.y) * day * cloudShadow(wp) * behind * 0.22 * (0.35 + 0.65 * vCard.x);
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
  col += rim * (sun * pow(toSun, 2.0) * 0.050 + skyLight(vec3(0.0, 1.0, 0.0)) * 0.022) * (0.12 + albedo * 1.1) * ao;
  col += vColor * vec3(0.020, 0.036, 0.064) * uNight * (1.0 + rim * 5.0);
  if (uAppear < 0.999) col += vec3(1.0, 0.72, 0.34) * (1.0 - smoothstep(0.0, 0.16, born)) * 2.2;
  oColor = vec4(col, 1.0);
  oDist = -length(vRel);
}`;

// ------------------------------------------------------------------------------ mounted crimson-cloaked rider

const RIDER_ROBE = [0.22, 0.024, 0.018];
const RIDER_FOLD = [0.095, 0.012, 0.010];
const RIDER_IN = [0.044, 0.008, 0.008];
const RIDER_GOLD = [0.56, 0.36, 0.095];
const RIDER_SCARF = [0.64, 0.34, 0.055];
const RIDER_SCARF_DEEP = [0.42, 0.19, 0.032];
const RIDER_WRAP = [0.045, 0.038, 0.033];
const RIDER_WRAP_L = [0.092, 0.078, 0.060];
const RIDER_BOOT = [0.052, 0.034, 0.022];
const RIDER_SKIN = [0.011, 0.009, 0.009];
const RIDER_EYE = [0.95, 0.86, 0.68];

const rRx = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const rRy = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
const rRz = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
const rMm = (a, b) => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
];
const rMv = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const rMvT = (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
const rAdd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const rSub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const rScl = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const rCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const rNrm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const R_TAU = Math.PI * 2;

const RIDER_VS = `
${PROJECT_GLSL}
uniform vec3 uOffset;
uniform mat4 uRiderBones[10];  // 0..6 torso/head/arms, 7..8 articulated L/R legs, 9 identity for cloth
uniform float uGlowBoost;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aCol;     // linear rgb, glow
layout(location = 3) in float aBone;
out vec3 vRel;
out vec3 vNormal;
out vec3 vColor;
out float vGlow;
out vec3 vRest;
void main() {
  mat4 M = uRiderBones[int(aBone + 0.5)];
  vec3 p = (M * vec4(aPos, 1.0)).xyz;
  vRel = uOffset + p;
  vNormal = mat3(M) * aNormal;
  vColor = aCol.rgb;
  vGlow = aCol.a * (aBone < 8.5 ? uGlowBoost : 1.0);
  vRest = p;
  gl_Position = project(vRel);
}`;

const RIDER_SHADOW_FS = `
uniform float uAppear;
in vec3 vRest;
float noise3r(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n = dot(i, vec3(1.0, 57.0, 113.0));
  vec4 a = fract(sin(vec4(n, n + 1.0, n + 57.0, n + 58.0)) * 43758.5453);
  vec4 b = fract(sin(vec4(n + 113.0, n + 114.0, n + 170.0, n + 171.0)) * 43758.5453);
  vec4 c = mix(a, b, f.z);
  vec2 d = mix(c.xz, c.yw, f.x);
  return mix(d.x, d.y, f.y);
}
void main() {
  if (uAppear < 0.999) {
    float n = noise3r(vRest * 15.0) * 0.55 + noise3r(vRest * 5.0) * 0.45;
    if (uAppear * 1.25 - 0.12 - n * 0.9 - vRest.y * 0.04 + 0.1 < 0.0) discard;
  }
}`;

const RIDER_FS = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
${BIOME_GLSL}
${WORLD_GLSL}
uniform float uNight;
uniform float uFrame;
uniform float uAppear;
uniform float uSing;
uniform float uRead;
in vec3 vRel;
in vec3 vNormal;
in vec3 vColor;
in float vGlow;
in vec3 vRest;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
float noise3r(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n = dot(i, vec3(1.0, 57.0, 113.0));
  vec4 a = fract(sin(vec4(n, n + 1.0, n + 57.0, n + 58.0)) * 43758.5453);
  vec4 b = fract(sin(vec4(n + 113.0, n + 114.0, n + 170.0, n + 171.0)) * 43758.5453);
  vec4 c = mix(a, b, f.z);
  vec2 d = mix(c.xz, c.yw, f.x);
  return mix(d.x, d.y, f.y);
}
void main() {
  float born = 1.0;
  if (uAppear < 0.999) {
    float n = noise3r(vRest * 15.0) * 0.55 + noise3r(vRest * 5.0) * 0.45;
    born = uAppear * 1.25 - 0.12 - n * 0.9 - vRest.y * 0.04 + 0.1;
    if (born < 0.0) discard;
  }
  float dist = length(vRel);
  vec3 view = vRel / max(dist, 1e-4);
  vec3 n = normalize(vNormal);
  if (dot(n, view) > 0.0) n = -n;
  vec3 wp = uCamPos + vRel;
  vec4 land = terrainAt(wp.xz, finestLod(wp.xz));
  float near = keyShadow(wp, n, 0.035, ign(gl_FragCoord.xy, uFrame) * TAU);
  float shadow = horizonLight(wp.y, max(land.x, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp) * near;
  float day = sunDayMix();
  vec3 albedo = vColor;
  float weave = gnoise(vRest.xy * 78.0) * 0.055 + gnoise(vRest.zy * 34.0) * 0.045;
  albedo *= 1.0 + weave;
  vec3 col = litSurface(albedo, n, wp.y, shadow, 0.96);
  vec3 sun = sunLight(wp.y) * mix(1.0, shadow, day) * day;
  float behind = max(-dot(n, uSunDir), 0.0);
  float toSun = max(dot(view, uSunDir), 0.0);
  // Warm crimson translucency where low sun passes through the cloak and scarf.
  col += albedo * vec3(1.15, 0.44, 0.22) * sun * behind * (0.08 + 0.16 * toSun * toSun);
  float rim = pow(1.0 - max(-dot(view, n), 0.0), 3.0);
  col += rim * (sun * toSun * toSun * 0.075 + skyLight(vec3(0.0, 1.0, 0.0)) * 0.045) * (0.35 + albedo);
  col += albedo * vec3(0.032, 0.038, 0.068) * uNight * (1.0 + rim * 4.5);
  // Subtle warm golden resonance on 'sing' and gentle glyph shimmer on 'read'.
  float resonance = uSing * (0.6 + 0.4 * rim) + uRead * 0.22;
  col += vec3(1.0, 0.74, 0.34) * (vGlow * (0.35 + 1.5 * uNight + 1.55 * uSing + 0.45 * uRead) + rim * resonance * 0.34);
  if (uAppear < 0.999) col += vec3(1.0, 0.68, 0.28) * (1.0 - smoothstep(0.0, 0.16, born)) * 2.5;
  oColor = vec4(col, 1.0);
  oDist = -dist;
}`;

// Rigid parts of the mounted rider in saddle-local bone space (+X right, +Y up, -Z forward).
// Bones: 0 seat/pelvis, 1 chest, 2 head/hood, 3/4 upper arm L/R, 5/6 forearm L/R.
function buildRiderParts() {
  const parts = [];
  const push = (bone, p, n, c, g = 0) => parts.push({ bone, p, n, c, g });
  const emit = (bone, nu, nv, at, close = true) => {
    const G = [];
    for (let i = 0; i <= nu; i++) { G.push([]); for (let j = 0; j <= nv; j++) G[i].push(at(i, j)); }
    const gn = (i, j) => {
      const a = G[Math.min(i + 1, nu)][j].p, b = G[Math.max(i - 1, 0)][j].p;
      const jn = j + 1 > nv ? (close ? 1 : nv) : j + 1, jp = j - 1 < 0 ? (close ? nv - 1 : 0) : j - 1;
      const n = rCross(rSub(G[i][jn].p, G[i][jp].p), rSub(a, b));
      return Math.hypot(n[0], n[1], n[2]) < 1e-9 ? [0, 1, 0] : rNrm(n);
    };
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        for (const [x, y] of [[i, j], [i + 1, j], [i, j + 1], [i, j + 1], [i + 1, j], [i + 1, j + 1]]) {
          const v = G[x][y];
          push(bone, v.p, v.n || gn(x, y), v.c, v.g || 0);
        }
      }
    }
  };
  // Loft along bone-local Y, rings [y, rx, rz, cz, cx].
  const loft = (bone, rings, nv, col, glow = () => 0) => {
    emit(bone, rings.length + 1, nv, (i, j) => {
      const k = Math.min(Math.max(i - 1, 0), rings.length - 1);
      const r = rings[k], a = (j / nv) * R_TAU, cap = i === 0 || i === rings.length + 1;
      return { p: [(r[4] || 0) + (cap ? 0 : Math.sin(a) * r[1]), r[0], (r[3] || 0) + (cap ? 0 : -Math.cos(a) * r[2])], c: col(k, a), g: glow(k, a) };
    });
  };
  // Crimson-and-gold saddle cloth draped cleanly over the horse's barrel (halfW ~ 0.27).
  const clothRows = 6, clothCols = 10;
  for (const [off, flip, inner] of [[0.012, 1, false], [0.004, -1, true]]) {
    emit(0, clothRows, clothCols, (i, j) => {
      const u = i / clothRows, v = (j / clothCols) * 2 - 1;       // u front..back, v left..right
      const z = lerp(-0.26, 0.34, u);
      const arch = Math.abs(v);
      const x = Math.sign(v) * (0.285 + off) * Math.sin(arch * Math.PI * 0.52);
      const y = 0.018 + off - 0.35 * (arch * arch) + 0.025 * Math.max(0, u - 0.5);
      const trim = !inner && (arch > 0.84 || u > 0.88 || u < 0.10);
      return { p: [x, y, z], c: inner ? RIDER_IN : trim ? RIDER_GOLD : RIDER_ROBE, g: trim ? 0.14 : 0 };
    }, false);
    if (flip < 0) {
      const nVerts = clothRows * clothCols * 6;
      for (let q = parts.length - nVerts; q < parts.length; q += 3) {
        const tmp = parts[q + 1]; parts[q + 1] = parts[q + 2]; parts[q + 2] = tmp;
        parts[q].n = rScl(parts[q].n, -1); parts[q + 1].n = rScl(parts[q + 1].n, -1); parts[q + 2].n = rScl(parts[q + 2].n, -1);
      }
    }
  }
  // Astride legs hugging outside the horse's barrel with smooth Frenet-frame rings & boots.
  for (const side of [-1, 1]) {
    const legBone = side < 0 ? 7 : 8;
    const hip = [side * 0.145, 0.055, 0.04];
    const legTube = (pts, nv, col) => {
      const m = pts.length;
      const frames = pts.map((_, i) => {
        const prev = i > 0 ? rNrm(rSub(pts[i], pts[i - 1])) : null;
        const next = i < m - 1 ? rNrm(rSub(pts[i + 1], pts[i])) : null;
        const T = prev && next ? rNrm(rAdd(prev, next)) : (next || prev);
        // Right-handed tangent-orthogonal frame (B, T, N): B x T = +N (strictly outward on both sides).
        const B = rNrm(rCross(T, [1, 0, 0]));
        const N = rNrm(rCross(B, T));
        return { N, B };
      });
      emit(legBone, m - 1, nv, (i, j) => {
        const [cx, cy, cz, rx_, rz_] = pts[i], a = (j / nv) * R_TAU;
        const ca = Math.cos(a) * rx_, sa = Math.sin(a) * rz_;
        const { N, B } = frames[i];
        return {
          p: [
            cx - hip[0] + N[0] * ca + B[0] * sa,
            cy - hip[1] + N[1] * ca + B[1] * sa,
            cz - hip[2] + N[2] * ca + B[2] * sa,
          ],
          c: col(i),
        };
      });
    };
    legTube([
      [side * 0.145, 0.055, 0.040, 0.080, 0.086],
      [side * 0.232, -0.035, -0.035, 0.075, 0.080],
      [side * 0.290, -0.125, -0.120, 0.068, 0.072],
      [side * 0.304, -0.195, -0.162, 0.062, 0.065],
      [side * 0.304, -0.260, -0.148, 0.058, 0.060],
      [side * 0.298, -0.365, -0.082, 0.052, 0.054],
      [side * 0.292, -0.455, -0.032, 0.047, 0.049],
      [side * 0.290, -0.520, -0.012, 0.045, 0.047],
    ], 10, (k) => (k < 3 ? RIDER_FOLD : k >= 7 ? RIDER_BOOT : k % 2 ? RIDER_WRAP_L : RIDER_WRAP));
    // Soft leather riding boot seated astride the barrel (heels well above the belly line).
    emit(legBone, 5, 8, (i, j) => {
      const u = clamp((i - 1) / 3, 0, 1), a = (j / 8) * R_TAU, cap = i === 0 || i === 5;
      const z = lerp(0.035, -0.155, u), w = 0.044 * Math.sin(lerp(0.6, 2.7, u)) + 0.01, h = lerp(0.060, 0.032, u);
      const c = [side * 0.292 - hip[0], -0.542 + h * 0.32 + u * 0.022 - hip[1], z - hip[2]];
      return { p: cap ? c : [c[0] + Math.sin(a) * w, c[1] + Math.cos(a) * h * 0.5, c[2]], c: RIDER_BOOT };
    });
  }
  // Seated crimson tunic pelvis & overlapping torso so forward gallop lean never opens a waist gap.
  loft(0, [[-0.04, 0.168, 0.128], [0.05, 0.175, 0.132], [0.13, 0.166, 0.125], [0.21, 0.154, 0.116]], 12, (k) => (k === 0 ? RIDER_FOLD : RIDER_ROBE));
  loft(1, [
    [-0.095, 0.160, 0.124], [-0.03, 0.168, 0.126], [0.035, 0.164, 0.122], [0.08, 0.168, 0.124],
    [0.18, 0.178, 0.125], [0.32, 0.200, 0.124], [0.40, 0.212, 0.118], [0.46, 0.135, 0.088], [0.51, 0.065, 0.058],
  ], 12, (k) => (k === 2 || k === 3 ? RIDER_GOLD : RIDER_ROBE), (k) => (k === 2 || k === 3 ? 0.12 : 0));
  // Arms in crimson bell sleeves with gold cuffs & dark wrapped hands.
  for (const [up, fo] of [[3, 5], [4, 6]]) {
    loft(up, [[0.03, 0.062, 0.066], [-0.12, 0.068, 0.070], [-0.29, 0.062, 0.064]], 8, () => RIDER_ROBE);
    loft(fo, [[0.02, 0.062, 0.064], [-0.12, 0.070, 0.072], [-0.22, 0.086, 0.084], [-0.245, 0.090, 0.088]], 8, (k) => (k >= 3 ? RIDER_GOLD : RIDER_ROBE), (k) => (k >= 3 ? 0.16 : 0));
    loft(fo, [[-0.245, 0.032, 0.034], [-0.31, 0.034, 0.038, -0.01], [-0.36, 0.024, 0.028, -0.015]], 6, () => RIDER_WRAP);
  }
  // Shadowed head & two quiet warm-gold spectral eyes facing -Z.
  loft(2, [[-0.03, 0.05, 0.05], [0.05, 0.092, 0.098], [0.14, 0.098, 0.102], [0.22, 0.062, 0.068]], 8, () => RIDER_SKIN);
  for (const s of [-1, 1]) {
    loft(2, [[0.115, 0.013, 0.005, -0.090, s * 0.036], [0.104, 0.013, 0.005, -0.090, s * 0.036]], 6, () => RIDER_EYE, () => 1.0);
  }
  // Iconic peaked crimson hood (Wanderer silhouette, oriented facing -Z with peak trailing +Z).
  const hoodN = 12, hoodM = 16;
  const hoodAt = (inset) => (i, j) => {
    const u = i / hoodN, a = (j / hoodM) * R_TAU, front = Math.cos(a);
    const r = (u < 0.25 ? lerp(0.205, 0.152, u / 0.25) : 0.152 * Math.sin(lerp(1.57, 2.95, (u - 0.25) / 0.75)) + 0.012) - inset;
    let y = lerp(-0.12, 0.295, u);
    let x = Math.sin(a) * r * 1.02, z = -Math.cos(a) * r * 0.96 + 0.02;
    if (front > 0.3 && u > 0.18 && u < 0.78) z -= (front - 0.3) * 0.052;
    const peak = smoothstep(0.60, 1, u);
    y -= smoothstep(0.80, 1, u) * 0.032;
    z += peak * 0.185 + smoothstep(0.84, 1, u) * 0.10;
    const fold = u < 0.3 ? Math.sin(a * 7) * 0.008 * (1 - u / 0.3) : 0;
    return [x + Math.sin(a) * fold, y, z - Math.cos(a) * fold];
  };
  for (const [inset, colour, flip] of [[0, RIDER_ROBE, 1], [0.012, RIDER_IN, -1]]) {
    const at = hoodAt(inset);
    for (let i = 0; i < hoodN; i++) {
      for (let j = 0; j < hoodM; j++) {
        const ac = Math.cos(((j + 0.5) / hoodM) * R_TAU), uc = (i + 0.5) / hoodN;
        if (ac > 0.45 && uc > 0.2 && uc < 0.72) continue;
        for (const [x, y] of [[i, j], [i + 1, j], [i, j + 1], [i, j + 1], [i + 1, j], [i + 1, j + 1]]) {
          const pt = at(x, y);
          const n = rNrm([pt[0], (pt[1] - 0.1) * 0.5, pt[2] - 0.02]);
          const rim = Math.cos((y / hoodM) * R_TAU) > 0.40 && x > 2 && x < hoodN - 3;
          const shade = 0.78 + 0.22 * Math.sin((y / hoodM) * R_TAU * 7) * (x < 5 ? 1 : 0.2);
          push(2, pt, rScl(n, flip), flip > 0 ? (rim ? RIDER_GOLD : [RIDER_ROBE[0] * shade, RIDER_ROBE[1] * shade, RIDER_ROBE[2] * shade]) : colour, flip > 0 && rim ? 0.16 : 0);
        }
      }
    }
  }
  return parts;
}

class MountedRider {
  constructor(gl) {
    this.gl = gl;
    this.program = program(gl, 'horse-rider', RIDER_VS, RIDER_FS);
    this.depth = program(gl, 'horse-rider-shadow', RIDER_VS, RIDER_SHADOW_FS);
    // Static GPU-skinned VAO for rigid body, saddle cloth, legs, arms, head & peaked hood (zero per-frame CPU work!).
    const parts = buildRiderParts();
    this.staticCount = parts.length;
    const sPos = new Float32Array(this.staticCount * 3);
    const sNor = new Float32Array(this.staticCount * 3);
    const sCol = new Float32Array(this.staticCount * 4);
    const sBone = new Float32Array(this.staticCount);
    for (let i = 0; i < this.staticCount; i++) {
      const v = parts[i];
      sPos[i * 3] = v.p[0]; sPos[i * 3 + 1] = v.p[1]; sPos[i * 3 + 2] = v.p[2];
      sNor[i * 3] = v.n[0]; sNor[i * 3 + 1] = v.n[1]; sNor[i * 3 + 2] = v.n[2];
      sCol[i * 4] = v.c[0]; sCol[i * 4 + 1] = v.c[1]; sCol[i * 4 + 2] = v.c[2]; sCol[i * 4 + 3] = v.g;
      sBone[i] = v.bone;
    }
    this.staticVao = gl.createVertexArray();
    gl.bindVertexArray(this.staticVao);
    for (const [loc, arr, size] of [[0, sPos, 3], [1, sNor, 3], [2, sCol, 4], [3, sBone, 1]]) {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    }
    gl.bindVertexArray(null);

    // Dynamic VAO for flowing mantle, crimson cloak & twin gold-banded scarf ribbons (~2400 verts max).
    this.capacity = 3200;
    this.pos = new Float32Array(this.capacity * 3);
    this.nor = new Float32Array(this.capacity * 3);
    this.col = new Float32Array(this.capacity * 4);
    const dBone = new Float32Array(this.capacity).fill(9);
    this.count = 0;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    this.buffers = [[0, 3], [1, 3], [2, 4]].map(([loc, size]) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, this.capacity * size * 4, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      return b;
    });
    const boneBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, boneBuf);
    gl.bufferData(gl.ARRAY_BUFFER, dBone, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.vao = vao;

    // Preallocated 10 bone matrices (9 articulated + identity slot 9 for cloth) + reusable cloth grids.
    this.boneMats = new Float32Array(10 * 16);
    this.boneMats.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 9 * 16);
    this.mg = Array.from({ length: 7 }, () => new Float32Array(18 * 3));
    this.cg = Array.from({ length: 7 }, () => new Float32Array(9 * 3));
    this.scarfE = [new Float32Array(11 * 9), new Float32Array(8 * 9)];
    this.snap();
  }

  snap() {
    this.cloak = null;
    this.scarf = null;
    this.lastTime = null;
    this.lastAt = null;
    this.clock = 0;
  }

  bones(r) {
    const breath = Math.sin(r.life * 1.7);
    const windup = r.windup || 0;
    const tuck = r.legTuck || 0;
    const chestR = rMm(rRz(-r.sideLean), rRx(-r.brace - 0.018 * breath));
    const headR = rMm(chestR, rMm(rRy(r.headYaw), rRx(-r.headPitch)));
    const armFwd = 0.72 + r.brace * 0.45 - windup * 0.28;
    const armSpread = 0.18 + r.sing * 0.48 + windup * 0.58;
    const armL = rMm(chestR, rMm(rRz(-armSpread), rRx(armFwd + r.sing * 0.35)));
    const armR = rMm(chestR, rMm(rRz(armSpread + r.read * 0.14), rRx(armFwd + r.sing * 0.35 + r.read * 0.55)));
    const foreL = rMm(armL, rRx(0.65 - r.sing * 0.32 - windup * 0.38));
    const foreR = rMm(armR, rRx(0.65 - r.sing * 0.32 - windup * 0.38 + r.read * 0.35));
    const legR = rRx(tuck);
    const seatY = 0.02 + r.bob * 0.25 + windup * 0.055;
    const p1 = [0, seatY + 0.135, 0.008];
    const p2 = rAdd(p1, rMv(chestR, [0, 0.475, -0.01]));
    const p3 = rAdd(p1, rMv(chestR, [-0.19, 0.405, 0.0]));
    const p4 = rAdd(p1, rMv(chestR, [0.19, 0.405, 0.0]));
    const p5 = rAdd(p3, rMv(armL, [0, -0.28, 0]));
    const p6 = rAdd(p4, rMv(armR, [0, -0.28, 0]));
    const hipY = seatY + 0.055 + tuck * 0.22;
    return [
      { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, seatY, 0] },
      { R: chestR, t: p1 },
      { R: headR, t: p2 },
      { R: armL, t: p3 },
      { R: armR, t: p4 },
      { R: foreL, t: p5 },
      { R: foreR, t: p6 },
      { R: legR, t: [-0.145, hipY, 0.04] },
      { R: legR, t: [0.145, hipY, 0.04] },
    ];
  }

  simulate(dt, mount, saddle, B) {
    const fwdX = Math.sin(mount.heading), fwdZ = -Math.cos(mount.heading);
    const breeze = mount.breeze || [0.83, 0.56];
    const wind = 3.2 * (mount.gust ?? 0.8);
    let awX = breeze[0] * wind - fwdX * mount.speed;
    let awY = (mount.anim === 'jump' ? clamp(-(mount.vy || 0) * 0.35, -3, 3) : 0) + (mount.windup || 0) * 5.2;
    let awZ = breeze[1] * wind - fwdZ * mount.speed;
    const gale = Math.hypot(awX, awY, awZ);
    if (gale > 24) {
      const k = (24 + 22 * (1 - Math.exp(-(gale - 24) / 22))) / gale;
      awX *= k; awY *= k; awZ *= k;
    }
    const S = saddle.basis, O = saddle.pos;
    const airX = S[0] * awX + S[3] * awY + S[6] * awZ;
    const airY = S[1] * awX + S[4] * awY + S[7] * awZ;
    const airZ = S[2] * awX + S[5] * awY + S[8] * awZ;
    const gust = Math.hypot(airX, airY, airZ);
    // Transform live croup & tail-dock capsules into saddle-local space so cloak & scarf drape cleanly over them.
    const toSaddle = (w) => rMvT(S, rSub(w, O));
    const croupA = saddle.croupStart ? toSaddle(saddle.croupStart) : [0, -0.245, 0.26];
    const croupB = saddle.croupEnd ? toSaddle(saddle.croupEnd) : [0, -0.255, 0.66];
    const croupTop = saddle.croup ? toSaddle(saddle.croup) : [0, 0.075, 0.44];
    const dockA = saddle.tailDock ? toSaddle(saddle.tailDock[0]) : [0, -0.07, 0.72];
    const dockRawB = saddle.tailDock ? toSaddle(saddle.tailDock[1]) : [0, -0.13, 0.98];
    const dockDir = rNrm(rSub(dockRawB, dockA));
    const dockB = [dockRawB[0] + dockDir[0] * 0.22, dockRawB[1] + dockDir[1] * 0.22, dockRawB[2] + dockDir[2] * 0.22];
    const barrelA = [0, -0.29, -0.22];
    const collideBody = (arr, j, pad = 0.015) => {
      const pushCap = (ax, ay, az, bx, by, bz, ra, rb, liftBias) => {
        const abx = bx - ax, aby = by - ay, abz = bz - az;
        const l2 = abx * abx + aby * aby + abz * abz || 1e-6;
        const t = clamp(((arr[j] - ax) * abx + (arr[j + 1] - ay) * aby + (arr[j + 2] - az) * abz) / l2);
        const cx = ax + abx * t, cy = ay + aby * t, cz = az + abz * t;
        const dx = arr[j] - cx, dy = arr[j + 1] - cy, dz = arr[j + 2] - cz;
        const rad = ra + (rb - ra) * t + pad;
        const d = Math.hypot(dx, dy, dz);
        if (d < rad) {
          let nx, ny, nz;
          if (d > 1e-5) { nx = dx / d; ny = dy / d; nz = dz / d; }
          else { nx = 0; ny = 1; nz = 0; }
          // Bias top-side contacts upward so cloth drapes OVER the croup & tail dock and never clips under the tail.
          if (liftBias > 0 && dy > -rad * 0.65) {
            ny = Math.max(ny, liftBias);
            const nl = Math.hypot(nx, ny, nz) || 1;
            nx /= nl; ny /= nl; nz /= nl;
          }
          arr[j] = cx + nx * rad;
          arr[j + 1] = cy + ny * rad;
          arr[j + 2] = cz + nz * rad;
        }
      };
      pushCap(barrelA[0], barrelA[1], barrelA[2], croupA[0], croupA[1], croupA[2], 0.335, 0.355, 0.25);
      pushCap(croupA[0], croupA[1], croupA[2], croupB[0], croupB[1], croupB[2], 0.355, 0.330, 0.42);
      pushCap(dockA[0], dockA[1], dockA[2], dockB[0], dockB[1], dockB[2], 0.170, 0.145, 0.62);
      // Keep central cloak hem smoothly above the live croup crest.
      const dz = arr[j + 2] - croupTop[2], ax = Math.abs(arr[j]);
      if (dz > -0.32 && dz < 0.48 && ax < 0.34) {
        const crestY = croupTop[1] + 0.035 + pad - ax * ax * 0.85 - Math.max(0, dz - 0.15) * 0.18;
        if (arr[j + 1] < crestY) arr[j + 1] = crestY;
      }
    };

    const SPINES = 5, NODES = 7, SEG = 0.185;
    const cR = B[1].R, cT = B[1].t;
    const fresh = !this.cloak || (this.lastAt && Math.hypot(mount.x - this.lastAt[0], mount.z - this.lastAt[2]) > 8);
    this.lastAt = [mount.x, mount.y, mount.z];
    if (fresh) {
      this.cloak = Array.from({ length: SPINES }, (_, s) => {
        const u = (s / (SPINES - 1)) * 2 - 1;
        const lx = u * 0.21, ly = 0.395 - Math.abs(u) * 0.04, lz = 0.11 - Math.abs(u) * 0.04;
        const ax = cT[0] + cR[0] * lx + cR[1] * ly + cR[2] * lz;
        const ay = cT[1] + cR[3] * lx + cR[4] * ly + cR[5] * lz;
        const az = cT[2] + cR[6] * lx + cR[7] * ly + cR[8] * lz;
        const p = new Float32Array(NODES * 3), o = new Float32Array(NODES * 3);
        for (let i = 0; i < NODES; i++) {
          p[i * 3] = o[i * 3] = ax + u * i * 0.045;
          p[i * 3 + 1] = o[i * 3 + 1] = ay - i * SEG * 0.45 + Math.min(i, 2) * 0.04;
          p[i * 3 + 2] = o[i * 3 + 2] = az + i * SEG * 0.86;
        }
        return { p, o };
      });
      this.scarf = [[11, 0.105, -0.02, 0.455], [8, 0.095, 0.05, 0.435]].map(([cnt, seg, lx, ly], idx) => {
        const ax = cT[0] + cR[0] * lx + cR[1] * ly + cR[2] * 0.10;
        const ay = cT[1] + cR[3] * lx + cR[4] * ly + cR[5] * 0.10;
        const az = cT[2] + cR[6] * lx + cR[7] * ly + cR[8] * 0.10;
        const p = new Float32Array(cnt * 3), o = new Float32Array(cnt * 3);
        for (let i = 0; i < cnt; i++) {
          p[i * 3] = o[i * 3] = ax + idx * 0.03;
          p[i * 3 + 1] = o[i * 3 + 1] = ay - i * seg * 0.40;
          p[i * 3 + 2] = o[i * 3 + 2] = az + i * seg * 0.90;
        }
        return { cnt, seg, ph: idx * 2.2, lx, ly, p, o };
      });
    }
    const steps = fresh ? 6 : Math.min(Math.max(Math.ceil(dt / (1 / 90)), 1), 8);
    const h = fresh ? 1 / 90 : (dt > 0 ? dt / steps : 0);
    const h2 = h * h, billow = 0.62 + clamp(gust / 12, 0, 2.0), lift = clamp(gust * 0.24, 0, 4.4);
    const solveLink = (a, ia, b, ib, rest, kA, kB) => {
      const dx = b[ib] - a[ia], dy = b[ib + 1] - a[ia + 1], dz = b[ib + 2] - a[ia + 2];
      const l = Math.hypot(dx, dy, dz) || 1e-6;
      const diff = (l - rest) / l;
      if (kA) { a[ia] += dx * diff * kA; a[ia + 1] += dy * diff * kA; a[ia + 2] += dz * diff * kA; }
      if (kB) { b[ib] -= dx * diff * kB; b[ib + 1] -= dy * diff * kB; b[ib + 2] -= dz * diff * kB; }
    };
    for (let step = 0; step < steps && h > 0; step++) {
      const T = this.clock;
      // Integrate all 5 cloak spines together before coupled structural + shear constraint solves.
      for (let s = 0; s < SPINES; s++) {
        const { p, o } = this.cloak[s], u = (s / (SPINES - 1)) * 2 - 1;
        const lx = u * 0.21, ly = 0.395 - Math.abs(u) * 0.04, lz = 0.11 - Math.abs(u) * 0.04;
        p[0] = o[0] = cT[0] + cR[0] * lx + cR[1] * ly + cR[2] * lz;
        p[1] = o[1] = cT[1] + cR[3] * lx + cR[4] * ly + cR[5] * lz;
        p[2] = o[2] = cT[2] + cR[6] * lx + cR[7] * ly + cR[8] * lz;
        for (let i = 1; i < NODES; i++) {
          const j = i * 3, k = i / (NODES - 1);
          const px = p[j], py = p[j + 1], pz = p[j + 2];
          const vx = px - o[j], vy = py - o[j + 1], vz = pz - o[j + 2];
          o[j] = px; o[j + 1] = py; o[j + 2] = pz;
          const wave = Math.sin(T * (4.6 + gust * 0.24) - i * 0.72 + s * 0.34) * billow * (0.35 + k * 1.15);
          const ax = airX * (1.05 + k * 0.85) + u * (1.1 + k * 2.1) + wave * 0.55;
          const ay = airY * 0.75 - 6.4 + wave * 1.2 + lift;
          const az = airZ * (1.25 + k * 1.05) + 2.5 + Math.cos(T * 3.8 - i * 0.55 + s * 0.35) * billow * 0.35;
          p[j] = px + vx * 0.91 + ax * h2;
          p[j + 1] = py + vy * 0.91 + ay * h2;
          p[j + 2] = pz + vz * 0.91 + az * h2;
        }
      }
      // 4 coupled iterations of warp, weft, diagonal shear, anti-fold bend, and live body/croup/tail collisions.
      for (let it = 0; it < 4; it++) {
        // Longitudinal (warp) structural constraints along each spine.
        for (let s = 0; s < SPINES; s++) {
          const p = this.cloak[s].p;
          for (let i = 1; i < NODES; i++) {
            const j = i * 3;
            solveLink(p, j - 3, p, j, SEG, i === 1 ? 0 : 0.5, i === 1 ? 1.0 : 0.5);
          }
          // Gentle 2-hop bend limit prevents sharp 180-degree origami folds.
          for (let i = 2; i < NODES; i++) {
            const j = i * 3, q = j - 6;
            const dx = p[j] - p[q], dy = p[j + 1] - p[q + 1], dz = p[j + 2] - p[q + 2];
            const l = Math.hypot(dx, dy, dz) || 1e-6, minL = SEG * 1.65;
            if (l < minL) {
              const push = ((minL - l) / l) * 0.35;
              if (i > 2) { p[q] -= dx * push * 0.5; p[q + 1] -= dy * push * 0.5; p[q + 2] -= dz * push * 0.5; }
              p[j] += dx * push * (i > 2 ? 0.5 : 1); p[j + 1] += dy * push * (i > 2 ? 0.5 : 1); p[j + 2] += dz * push * (i > 2 ? 0.5 : 1);
            }
          }
        }
        // Cross-spine (weft) structural & diagonal shear constraints across adjacent spines.
        for (let i = 1; i < NODES; i++) {
          const j = i * 3, q = j - 3;
          const restW = 0.108 + i * 0.024;
          const restWPrev = 0.108 + (i - 1) * 0.024;
          const restDiag = Math.hypot(SEG, 0.5 * (restW + restWPrev));
          for (let s = 0; s < SPINES - 1; s++) {
            const pa = this.cloak[s].p, pb = this.cloak[s + 1].p;
            solveLink(pa, j, pb, j, restW, 0.44, 0.44);
            solveLink(pa, q, pb, j, restDiag, i === 1 ? 0 : 0.22, i === 1 ? 0.44 : 0.22);
            solveLink(pb, q, pa, j, restDiag, i === 1 ? 0 : 0.22, i === 1 ? 0.44 : 0.22);
          }
        }
        // Live horse barrel, croup, and tail-dock collisions.
        for (let s = 0; s < SPINES; s++) {
          const p = this.cloak[s].p;
          for (let i = 1; i < NODES; i++) collideBody(p, i * 3, 0.016);
        }
      }
      for (let idx = 0; idx < 2; idx++) {
        const sc = this.scarf[idx], { cnt, seg, ph, lx, ly, p, o } = sc;
        p[0] = o[0] = cT[0] + cR[0] * lx + cR[1] * ly + cR[2] * 0.10;
        p[1] = o[1] = cT[1] + cR[3] * lx + cR[4] * ly + cR[5] * 0.10;
        p[2] = o[2] = cT[2] + cR[6] * lx + cR[7] * ly + cR[8] * 0.10;
        for (let i = 1; i < cnt; i++) {
          const j = i * 3, k = i / cnt;
          const px = p[j], py = p[j + 1], pz = p[j + 2];
          const vx = px - o[j], vy = py - o[j + 1], vz = pz - o[j + 2];
          o[j] = px; o[j + 1] = py; o[j + 2] = pz;
          const wave = Math.sin(T * (5.8 + gust * 0.30) + ph - i * 0.62) * (1.1 + gust * 0.38) * (0.3 + k);
          const flick = Math.sin(T * 9.8 + ph * 2.5 + i * 1.1) * (0.32 + gust * 0.20) * k;
          p[j] = px + vx * 0.92 + (airX * (1.35 + k * 0.7) + wave * 0.8 + flick) * h2;
          p[j + 1] = py + vy * 0.92 + (airY * 0.7 - 2.8 + wave * 1.45 + lift * 0.85) * h2;
          p[j + 2] = pz + vz * 0.92 + (airZ * (1.4 + k * 0.8) + 2.8 + flick * 0.45) * h2;
        }
        for (let it = 0; it < 3; it++) {
          for (let i = 1; i < cnt; i++) {
            const j = i * 3;
            solveLink(p, j - 3, p, j, seg, i === 1 ? 0 : 0.5, i === 1 ? 1.0 : 0.5);
            collideBody(p, j, 0.032);
          }
        }
      }
      this.clock += h;
    }
    return gust;
  }

  prepare(mount, saddle, time) {
    const { gl } = this;
    const dt = this.lastTime === null ? 0 : clamp(time - this.lastTime, 0, 0.15);
    this.lastTime = time;
    const r = saddle.rider;
    const B = this.bones(r);
    const gust = this.simulate(dt, mount, saddle, B);
    const S = saddle.basis, O = saddle.pos, bm = this.boneMats;
    // Pack 9 articulated bone transforms (saddle * B[i]) column-major for GPU skinning of rigid rider mesh.
    for (let i = 0; i < 9; i++) {
      const R = B[i].R, t = B[i].t, o = i * 16;
      const w0 = S[0] * R[0] + S[1] * R[3] + S[2] * R[6], w1 = S[0] * R[1] + S[1] * R[4] + S[2] * R[7], w2 = S[0] * R[2] + S[1] * R[5] + S[2] * R[8];
      const w3 = S[3] * R[0] + S[4] * R[3] + S[5] * R[6], w4 = S[3] * R[1] + S[4] * R[4] + S[5] * R[7], w5 = S[3] * R[2] + S[4] * R[5] + S[5] * R[8];
      const w6 = S[6] * R[0] + S[7] * R[3] + S[8] * R[6], w7 = S[6] * R[1] + S[7] * R[4] + S[8] * R[7], w8 = S[6] * R[2] + S[7] * R[5] + S[8] * R[8];
      bm[o] = w0; bm[o + 1] = w3; bm[o + 2] = w6; bm[o + 3] = 0;
      bm[o + 4] = w1; bm[o + 5] = w4; bm[o + 6] = w7; bm[o + 7] = 0;
      bm[o + 8] = w2; bm[o + 9] = w5; bm[o + 10] = w8; bm[o + 11] = 0;
      bm[o + 12] = O[0] + S[0] * t[0] + S[1] * t[1] + S[2] * t[2];
      bm[o + 13] = O[1] + S[3] * t[0] + S[4] * t[1] + S[5] * t[2];
      bm[o + 14] = O[2] + S[6] * t[0] + S[7] * t[1] + S[8] * t[2];
      bm[o + 15] = 1;
    }

    // Build ONLY dynamic cloth (mantle, sweeping cloak, scarf) with zero array allocations.
    let n = 0;
    const { pos, nor, col } = this;
    const put = (px, py, pz, nx, ny, nz, cr, cg_, cb, g) => {
      if (n >= this.capacity) return;
      const o3 = n * 3, o4 = n * 4;
      pos[o3] = O[0] + S[0] * px + S[1] * py + S[2] * pz;
      pos[o3 + 1] = O[1] + S[3] * px + S[4] * py + S[5] * pz;
      pos[o3 + 2] = O[2] + S[6] * px + S[7] * py + S[8] * pz;
      nor[o3] = S[0] * nx + S[1] * ny + S[2] * nz;
      nor[o3 + 1] = S[3] * nx + S[4] * ny + S[5] * nz;
      nor[o3 + 2] = S[6] * nx + S[7] * ny + S[8] * nz;
      col[o4] = cr; col[o4 + 1] = cg_; col[o4 + 2] = cb; col[o4 + 3] = g;
      n++;
    };
    const emitSheet = (grid, rows, cols, wrap, colorOf, glowOf, inner) => {
      const endC = wrap ? cols : cols - 1;
      const vert = (rr, cc, flip) => {
        const y = wrap ? cc % cols : cc;
        const rA = Math.min(rr + 1, rows - 1), rB = Math.max(rr - 1, 0);
        const cA = wrap ? (y + 1) % cols : Math.min(y + 1, cols - 1);
        const cB = wrap ? (y - 1 + cols) % cols : Math.max(y - 1, 0);
        const gR = grid[rr], gA = grid[rA], gB = grid[rB];
        const i3 = y * 3, cA3 = cA * 3, cB3 = cB * 3;
        const ux = gR[cA3] - gR[cB3], uy = gR[cA3 + 1] - gR[cB3 + 1], uz = gR[cA3 + 2] - gR[cB3 + 2];
        const vx = gA[i3] - gB[i3], vy = gA[i3 + 1] - gB[i3 + 1], vz = gA[i3 + 2] - gB[i3 + 2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx = (nx / l) * flip; ny = (ny / l) * flip; nz = (nz / l) * flip;
        const px = gR[i3] + (flip < 0 ? nx * 0.005 : 0);
        const py = gR[i3 + 1] + (flip < 0 ? ny * 0.005 : 0);
        const pz = gR[i3 + 2] + (flip < 0 ? nz * 0.005 : 0);
        if (flip > 0) {
          const c = colorOf(rr, y);
          put(px, py, pz, nx, ny, nz, c[0], c[1], c[2], glowOf(rr, y));
        } else {
          put(px, py, pz, nx, ny, nz, inner[0], inner[1], inner[2], 0);
        }
      };
      for (let rr = 0; rr < rows - 1; rr++) {
        for (let cc = 0; cc < endC; cc++) {
          vert(rr, cc, 1); vert(rr + 1, cc, 1); vert(rr, cc + 1, 1);
          vert(rr, cc + 1, 1); vert(rr + 1, cc, 1); vert(rr + 1, cc + 1, 1);
          vert(rr, cc, -1); vert(rr, cc + 1, -1); vert(rr + 1, cc, -1);
          vert(rr, cc + 1, -1); vert(rr + 1, cc + 1, -1); vert(rr + 1, cc, -1);
        }
      }
    };

    // 1) Scalloped shoulder mantle with gold trim.
    const MH = 18, MU = [0, 0.18, 0.42, 0.68, 0.88, 0.96, 1];
    const T = this.clock, sway = clamp(gust * 0.008, 0, 0.08);
    const cR = B[1].R, cT = B[1].t;
    for (let rr = 0; rr < 7; rr++) {
      const u = MU[rr], row = this.mg[rr];
      const rxBase = lerp(0.085, 0.33, u ** 0.38), rzBase = lerp(0.075, 0.25, u ** 0.38);
      for (let i = 0; i < MH; i++) {
        const a = (i / MH) * R_TAU, sa = Math.sin(a), ca = Math.cos(a);
        const back = Math.max(0, -ca);
        const scallop = u > 0.78 ? Math.abs(Math.sin(a * 6)) * 0.018 : 0;
        const drop = lerp(0.485, 0.135, u) - scallop - back * 0.055 * u;
        const wave = 1 + 0.04 * Math.sin(a * 8) * u;
        const lift = back * u * (sway + 0.014 * Math.sin(T * 6.5 + a * 3));
        const lx = sa * rxBase * wave, ly = drop + lift * 0.6, lz = -ca * rzBase * wave + 0.01 + lift;
        row[i * 3] = cT[0] + cR[0] * lx + cR[1] * ly + cR[2] * lz;
        row[i * 3 + 1] = cT[1] + cR[3] * lx + cR[4] * ly + cR[5] * lz;
        row[i * 3 + 2] = cT[2] + cR[6] * lx + cR[7] * ly + cR[8] * lz;
      }
    }
    const tmpCol = [0, 0, 0];
    emitSheet(this.mg, 7, MH, true, (x, y) => {
      if (x >= 5) return RIDER_GOLD;
      const sh = 0.85 + 0.15 * Math.sin((y / MH) * R_TAU * 8);
      tmpCol[0] = RIDER_ROBE[0] * sh; tmpCol[1] = RIDER_ROBE[1] * sh; tmpCol[2] = RIDER_ROBE[2] * sh;
      return tmpCol;
    }, (x) => (x >= 5 ? 0.14 : 0), RIDER_FOLD);

    // 2) Sweeping crimson cloak over horse's croup (Catmull-Rom smooth across the 5 simulated spines).
    const ROWS = 7, COLS = 9;
    for (let rr = 0; rr < ROWS; rr++) {
      const u = rr / (ROWS - 1), row = this.cg[rr], j = rr * 3;
      for (let cc = 0; cc < COLS; cc++) {
        const pleat = Math.sin((cc / (COLS - 1)) * Math.PI * 6 + T * 2.1 - rr * 0.45) * 0.014 * u;
        if ((cc & 1) === 0) {
          const p = this.cloak[cc >> 1].p;
          row[cc * 3] = p[j];
          row[cc * 3 + 1] = p[j + 1] + pleat;
          row[cc * 3 + 2] = p[j + 2] + Math.abs(pleat) * 0.45;
        } else {
          const s0 = cc >> 1;
          const pm = this.cloak[Math.max(0, s0 - 1)].p;
          const pa = this.cloak[s0].p;
          const pb = this.cloak[s0 + 1].p;
          const pp = this.cloak[Math.min(4, s0 + 2)].p;
          row[cc * 3] = (9 * (pa[j] + pb[j]) - (pm[j] + pp[j])) * 0.0625;
          row[cc * 3 + 1] = (9 * (pa[j + 1] + pb[j + 1]) - (pm[j + 1] + pp[j + 1])) * 0.0625 + pleat;
          row[cc * 3 + 2] = (9 * (pa[j + 2] + pb[j + 2]) - (pm[j + 2] + pp[j + 2])) * 0.0625 + Math.abs(pleat) * 0.45;
        }
      }
    }
    emitSheet(this.cg, ROWS, COLS, false, (x, y) => {
      if (x === ROWS - 1 || y === 0 || y === COLS - 1) return RIDER_GOLD;
      const k = (0.5 + 0.5 * Math.sin((y / (COLS - 1)) * Math.PI * 6)) * (x / (ROWS - 1)) * 0.75;
      tmpCol[0] = lerp(RIDER_ROBE[0], RIDER_FOLD[0], k);
      tmpCol[1] = lerp(RIDER_ROBE[1], RIDER_FOLD[1], k);
      tmpCol[2] = lerp(RIDER_ROBE[2], RIDER_FOLD[2], k);
      return tmpCol;
    }, (x) => (x === ROWS - 1 ? 0.18 : 0), RIDER_IN);

    // 3) Scarf collar + twin gold-banded ribbons streaming in the wind.
    const nX = cT[0] + cR[1] * 0.455, nY = cT[1] + cR[4] * 0.455, nZ = cT[2] + cR[7] * 0.455;
    const putRing = (ang, dy, cc) => {
      const sa = Math.sin(ang), ca = Math.cos(ang);
      const lx = sa * 0.102, ly = dy + 0.01 * Math.sin(ang * 3), lz = -ca * 0.098;
      put(nX + cR[0] * lx + cR[1] * ly + cR[2] * lz, nY + cR[3] * lx + cR[4] * ly + cR[5] * lz, nZ + cR[6] * lx + cR[7] * ly + cR[8] * lz,
        cR[0] * sa - cR[2] * ca, cR[3] * sa - cR[5] * ca, cR[6] * sa - cR[8] * ca, cc[0], cc[1], cc[2], 0);
    };
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * R_TAU, a1 = ((i + 1) / 16) * R_TAU;
      putRing(a0, -0.042, RIDER_SCARF_DEEP); putRing(a0, 0.042, RIDER_SCARF); putRing(a1, -0.042, RIDER_SCARF_DEEP);
      putRing(a1, -0.042, RIDER_SCARF_DEEP); putRing(a0, 0.042, RIDER_SCARF); putRing(a1, 0.042, RIDER_SCARF);
    }
    for (let idx = 0; idx < 2; idx++) {
      const sc = this.scarf[idx], N = sc.cnt, p = sc.p, E = this.scarfE[idx];
      let psX = 0, psY = 1, psZ = 0;
      for (let i = 0; i < N; i++) {
        const i0 = Math.max(i - 1, 0) * 3, i1 = Math.min(i + 1, N - 1) * 3, j = i * 3;
        let dx = p[i1] - p[i0], dy = p[i1 + 1] - p[i0 + 1], dz = p[i1 + 2] - p[i0 + 2];
        const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
        const cx = psY * dz - psZ * dy, cy = psZ * dx - psX * dz, cz = psX * dy - psY * dx;
        let sx = dy * cz - dz * cy, sy = dz * cx - dx * cz, sz = dx * cy - dy * cx;
        const sl = Math.hypot(sx, sy, sz);
        if (sl < 1e-4) { sx = psX; sy = psY; sz = psZ; } else { sx /= sl; sy /= sl; sz /= sl; psX = sx; psY = sy; psZ = sz; }
        const k = i / N, tw = Math.sin(i * 0.38 + T * 1.9 + idx * 2) * k + idx * 0.55, ct = Math.cos(tw), st = Math.sin(tw);
        const ux = dy * sz - dz * sy, uy = dz * sx - dx * sz, uz = dx * sy - dy * sx;
        let sdX = sx * ct + ux * st, sdY = sy * ct + uy * st, sdZ = sz * ct + uz * st;
        const sdl = Math.hypot(sdX, sdY, sdZ) || 1; sdX /= sdl; sdY /= sdl; sdZ /= sdl;
        let fX = dy * sdZ - dz * sdY, fY = dz * sdX - dx * sdZ, fZ = dx * sdY - dy * sdX;
        const fl = Math.hypot(fX, fY, fZ) || 1; fX /= fl; fY /= fl; fZ /= fl;
        const wdt = 0.074 * (1 - 0.30 * k) * (idx ? 0.85 : 1);
        const rip = Math.sin(T * 8.5 - i * 0.9 + idx) * 0.02 * (0.3 + k);
        const mx = p[j] + fX * rip, my = p[j + 1] + fY * rip, mz = p[j + 2] + fZ * rip;
        const eo = i * 9;
        E[eo] = mx - sdX * wdt; E[eo + 1] = my - sdY * wdt; E[eo + 2] = mz - sdZ * wdt;
        E[eo + 3] = mx + sdX * wdt; E[eo + 4] = my + sdY * wdt; E[eo + 5] = mz + sdZ * wdt;
        E[eo + 6] = fX; E[eo + 7] = fY; E[eo + 8] = fZ;
      }
      for (let i = 0; i < N - 1; i++) {
        const a = i * 9, b = a + 9;
        const rune = i % 3 === 2, g = (rune ? 0.72 : 0) * (0.22 + r.sing);
        const cA = i >= N - 2 ? RIDER_SCARF_DEEP : rune ? RIDER_GOLD : RIDER_SCARF;
        const cB = i + 1 >= N - 2 ? RIDER_SCARF_DEEP : (i + 1) % 3 === 2 ? RIDER_GOLD : RIDER_SCARF;
        const fx = E[a + 6], fy = E[a + 7], fz = E[a + 8];
        put(E[a], E[a + 1], E[a + 2], fx, fy, fz, cA[0], cA[1], cA[2], g);
        put(E[b], E[b + 1], E[b + 2], fx, fy, fz, cB[0], cB[1], cB[2], g);
        put(E[a + 3], E[a + 4], E[a + 5], fx, fy, fz, cA[0], cA[1], cA[2], g);
        put(E[a + 3], E[a + 4], E[a + 5], fx, fy, fz, cA[0], cA[1], cA[2], g);
        put(E[b], E[b + 1], E[b + 2], fx, fy, fz, cB[0], cB[1], cB[2], g);
        put(E[b + 3], E[b + 4], E[b + 5], fx, fy, fz, cB[0], cB[1], cB[2], g);
        put(E[a], E[a + 1], E[a + 2], -fx, -fy, -fz, cA[0] * 0.8, cA[1] * 0.8, cA[2] * 0.8, g);
        put(E[a + 3], E[a + 4], E[a + 5], -fx, -fy, -fz, cA[0] * 0.8, cA[1] * 0.8, cA[2] * 0.8, g);
        put(E[b], E[b + 1], E[b + 2], -fx, -fy, -fz, cB[0] * 0.8, cB[1] * 0.8, cB[2] * 0.8, g);
        put(E[a + 3], E[a + 4], E[a + 5], -fx, -fy, -fz, cA[0] * 0.8, cA[1] * 0.8, cA[2] * 0.8, g);
        put(E[b + 3], E[b + 4], E[b + 5], -fx, -fy, -fz, cB[0] * 0.8, cB[1] * 0.8, cB[2] * 0.8, g);
        put(E[b], E[b + 1], E[b + 2], -fx, -fy, -fz, cB[0] * 0.8, cB[1] * 0.8, cB[2] * 0.8, g);
      }
    }
    // 4) Warm golden glyph shimmer in the raised hand while reading a standing stone.
    if (r.read > 0.08) {
      const hR = B[6].R, hT = B[6].t;
      const hx = hT[0] - hR[1] * 0.34 - hR[2] * 0.05, hy = hT[1] - hR[4] * 0.34 - hR[5] * 0.05, hz = hT[2] - hR[7] * 0.34 - hR[8] * 0.05;
      const gx = cR[1] * 0.5 + cR[2] * 0.85, gy = cR[4] * 0.5 + cR[5] * 0.85, gz = cR[7] * 0.5 + cR[8] * 0.85;
      for (const [x, y] of [[-0.075, -0.05], [0.075, -0.05], [-0.075, 0.05], [-0.075, 0.05], [0.075, -0.05], [0.075, 0.05]]) {
        const ly = y * 0.7, lz = -0.05 - y * 0.4;
        put(hx + cR[0] * x + cR[1] * ly + cR[2] * lz, hy + cR[3] * x + cR[4] * ly + cR[5] * lz, hz + cR[6] * x + cR[7] * ly + cR[8] * lz, gx, gy, gz, 0.68, 0.52, 0.28, 0.95 * r.read);
      }
    }
    this.count = n;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[0]);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos, 0, n * 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[1]);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, nor, 0, n * 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[2]);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, col, 0, n * 4);
  }

  draw(shader, frame, view, extra) {
    const { gl } = this, m = view.mount;
    const r = this.riderState;
    const sing = Math.max(r?.sing || 0, (r?.windup || 0) * 0.72), read = r?.read || 0;
    shader.use(frame, {
      uOffset: V.sub([m.x, m.y, m.z], view.camera.pos),
      uRiderBones: this.boneMats,
      uGlowBoost: 0.55 + sing * 0.9 + read * 0.35,
      uAppear: m.appear ?? 1,
      uSing: sing,
      uRead: read,
    }, extra);
    gl.bindVertexArray(this.staticVao);
    gl.drawArrays(gl.TRIANGLES, 0, this.staticCount);
    if (this.count) {
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.count);
    }
    gl.bindVertexArray(null);
  }
}

// ------------------------------------------------------------------------------ the view

const NONE = new Float32Array(16);
const HOOF_LEGS = ['LH', 'RH', 'LF', 'RF'];

export class HorseView {
  static async load(gl) {
    return new HorseView(gl, await fetchHero(URL_HERO));
  }

  constructor(gl, hero) {
    this.gl = gl;
    this.program = program(gl, 'horse', VS, FS);
    this.depth = program(gl, 'horse-shadow', VS, SHADOW_FS);
    this.hero = new HeroMesh(gl, hero);
    this.rider = new MountedRider(gl);
    const a = strandAtlas();
    this.strands = texture(gl, { w: a.w, h: a.h, data: a.data, filter: 'linear', mips: true });
    generateMips(gl, this.strands);
    this.hoofUniform = new Float32Array(16);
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
    this.rider?.snap();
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
    if (this.posed.saddle) {
      this.rider.riderState = this.posed.saddle.rider;
      this.rider.prepare({ ...mount, gust }, this.posed.saddle, view.time);
    }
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
      uAppear: m.appear ?? 1, uStir: this.stir,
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
    const hooves = this.hoofUniform;
    for (let i = 0; i < 4; i++) {
      const p = this.hooves[HOOF_LEGS[i]], under = height(p[0], p[2]);
      const o = i * 4;
      hooves[o] = p[0]; hooves[o + 1] = under; hooves[o + 2] = p[2];
      hooves[o + 3] = there * clamp(1 - (p[1] - under) / 0.35);
    }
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
    const rs = shader === this.depth ? this.rider.depth : this.rider.program;
    rs.use(frame, { uOffset: [0, -1000, 0], uRiderBones: this.rider.boneMats, uGlowBoost: 1, uAppear: 0, uSing: 0, uRead: 0 }, { uBirdShade: 0 });
    this.gl.bindVertexArray(this.rider.staticVao);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
    this.gl.bindVertexArray(null);
  }

  draw(frame, view, planes) {
    this.makeReady(frame, view);
    if (!view.mount) return this.warm(this.program, frame);
    if (!this.seen(view, planes)) return;
    this.warmed.add(this.program);
    const noSelf = { uBirdShade: 0, uBellyOn: 0, uHooves: NONE };
    // The soft mark under a high bird is for the ground; on its own back only the maps count.
    // Its own legs are not darkened by the mark it makes on the ground.
    this.render(this.program, frame, view, noSelf);
    // In saddle view (first-person horseback), render the horse's neck/mane/ears cleanly while
    // hiding the rider torso/hood behind the camera. Never hide the rider in Photo Mode.
    const saddleView = !view.photoMode && Boolean(view.saddleView || view.camera?.mode === 'foot' || view.camera?.mode === 'eyes');
    if (!saddleView) this.rider.draw(this.rider.program, frame, view, noSelf);
  }

  drawShadow(frame, view, planes, cascade) {
    if (cascade > 1) return;
    if (!view.mount) return this.warm(this.depth, frame);
    this.prepare(view);
    this.warmed.add(this.depth);
    this.render(this.depth, frame, view, {});
    this.rider.draw(this.rider.depth, frame, view, {});
  }
}
