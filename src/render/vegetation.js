// Forests, meadows and the small things at your feet. A patch of ground is planted once, on
// the GPU, the first time it comes within range; the result is kept and only the plants that
// took are drawn.
import { program, texture, target, bindTarget, fullscreen } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';
import { GROUND_GLSL } from '../shaders/terrain.js';
import { boxVisible } from '../core/math.js';
import { SPECIES, CLUTTER, TRUNK_RADIUS, FLOATS, grassClump } from './plant-meshes.js';

const WIDTH = 1024, ROWS = 16;            // one planting batch: this many cells
const CELLS = WIDTH * ROWS;

const PLANT_PASS_FS = `
${COMMON}
${BIOME_GLSL}
${WORLD_GLSL}
${GROUND_GLSL}
uniform int uKind;          // 0 trees, 1 grass, 2 things at your feet
uniform int uN;
uniform float uCell, uLod;
uniform sampler2D uTiles;
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oB;
layout(location = 2) out vec4 oC;
layout(location = 3) out vec4 oD;

float snowAt(float h, vec2 clim, Biome b) {
  return max(smoothstep(0.0, 160.0, h - mix(-90.0, 1510.0, smoothstep(0.21, 0.62, clim.x)) + 90.0), b.frost * 0.8);
}

void main() {
  int id = int(gl_FragCoord.y) * ${WIDTH} + int(gl_FragCoord.x);
  vec2 tile = texelFetch(uTiles, ivec2(id / (uN * uN), 0), 0).xy;
  int k = id % (uN * uN);
  ivec2 cell = ivec2(floor(tile + 0.5)) + ivec2(k % uN, k / uN);
  oA = oB = oC = oD = vec4(0.0);

  vec4 r = hash42(cell, uKind == 0 ? 201u : uKind == 1 ? 301u : 401u);
  vec4 r2 = hash42(cell, uKind == 2 ? 411u : 211u);
  vec2 wp = (vec2(cell) + (uKind == 0 ? 0.12 + 0.76 * r.xy : r.xy)) * uCell;
  float lod = max(uLod, finestLod(wp));
  vec4 t = terrainAt(wp, lod);
  vec2 clim = t.zw;
  Biome b = biomeAt(clim);
  float e = uKind == 0 ? 3.5 : 2.0;
  vec3 ground = normalize(vec3(t.x - terrainAt(wp + vec2(e, 0.0), lod).x, e, t.x - terrainAt(wp + vec2(0.0, e), lod).x));
  float steep = 1.0 - ground.y;

  if (uKind == 0) {
    float pineShare = clamp(smoothstep(0.64, 0.38, clim.x) + smoothstep(170.0, 620.0, t.x) * 0.65, 0.0, 1.0);
    pineShare *= (1.0 - b.blossom * 0.92) * (1.0 - b.steppe * 0.7) * (1.0 - b.karst * 0.85);
    pineShare = clamp(pineShare + gnoise(wp / 260.0 + 2.0) * 0.45, 0.0, 1.0);
    int species = r2.z < b.lagoon * 0.8 ? 2 : r2.z < b.lagoon * 0.8 + b.desert ? 3 : (r2.w < pineShare ? 0 : 1);
    float density = forestDensity(wp, t.x, steep, clim);
    if (species == 3) density = max(density, b.desert * 0.06 * step(steep, 0.18) * step(4.0, t.x));
    bool stray = false, boulder = false;
    if (r.z > density) {
      // Where no tree took: now and then a bush, or a rock shouldering through the turf.
      float extra = fract(r2.z * 31.7 + r.y * 11.3);
      float patchy = smoothstep(-0.15, 0.45, gnoise(wp / 74.0 + 13.0));
      stray = t.x > 3.0 && t.x < treeLine(clim.x) + 380.0 && steep < 0.33 && extra < 0.17 * patchy * (1.0 - b.frost * 0.7);
      boulder = !stray && t.x > 0.5 && steep > 0.07 && steep < 0.42 && extra > 1.0 - 0.07 * smoothstep(-0.1, 0.5, gnoise(wp / 108.0 + 29.0));
      if (!stray && !boulder) return;
      species = boulder ? 4 : 3;
    }
    float line = treeLine(clim.x);
    float scale = mix(0.6, 1.32, r.w * r.w * 0.6 + r.w * 0.4) * (1.0 - 0.45 * smoothstep(line - 230.0, line + 40.0, t.x)) * mix(0.76, 1.0, smoothstep(0.1, 0.65, density));
    float mixk = r2.x;
    vec3 col;
    if (species == 0) col = mix(vec3(0.020, 0.062, 0.030), vec3(0.052, 0.100, 0.032), mixk);
    else if (species == 1) {
      col = mix(vec3(0.046, 0.112, 0.024), vec3(0.112, 0.160, 0.030), mixk * mixk);
      float hue = fract(r.x * 7.31 + gnoise(wp / 180.0) * 0.6);
      vec3 autumn = hue < 0.38 ? vec3(0.50, 0.115, 0.014) : hue < 0.72 ? vec3(0.66, 0.335, 0.020) : hue < 0.88 ? vec3(0.36, 0.045, 0.018) : vec3(0.22, 0.20, 0.025);
      col = mix(col, autumn, step(r.y, b.steppe));
      vec3 bloom = hue < 0.55 ? vec3(0.72, 0.29, 0.40) : hue < 0.8 ? vec3(0.84, 0.54, 0.58) : vec3(0.88, 0.80, 0.78);
      col = mix(col, bloom, step(r2.z, b.blossom * 0.95) * step(r.x, 0.82));
      col = mix(col, vec3(0.030, 0.118, 0.030), b.karst);
    } else if (species == 2) col = mix(vec3(0.045, 0.155, 0.030), vec3(0.140, 0.220, 0.038), mixk);
    else col = mix(vec3(0.120, 0.135, 0.055), vec3(0.215, 0.165, 0.065), mixk);
    float snow = snowAt(t.x, clim, b);
    if (stray) {
      scale = 0.34 + 0.62 * r.w * r.w;
      col = meadowColor(b, gnoise(wp / 290.0), gnoise(wp / 53.0 + 3.0)) * mix(0.5, 0.85, r2.x);
      col = mix(col, vec3(0.70, 0.28, 0.40), b.blossom * step(r.x, 0.4));
    }
    float sink = 0.35;
    if (boulder) {
      scale = 0.45 + 2.1 * r.w * r.w * r.w;
      col = mix(vec3(0.155, 0.145, 0.135), vec3(0.30, 0.27, 0.23), r2.x);
      col = mix(col, vec3(0.40, 0.17, 0.08), b.desert);
      col = mix(col, vec3(0.36, 0.35, 0.32), b.karst);
      sink = 0.42 * scale;
    }
    oA = vec4(wp.x, t.x - sink - uLod * 0.45, wp.y, scale);
    oB = vec4(col, float(species) + 1.0);
    oC = vec4(r2.y * TAU, 0.88 + 0.28 * r2.x, snow, r.x);
    return;
  }

  float n1 = gnoise(wp / 290.0), n2 = gnoise(wp / 53.0 + 3.0);
  float line = treeLine(clim.x);
  float snowLine = mix(-90.0, 1510.0, smoothstep(0.21, 0.62, clim.x)) + n1 * 150.0;

  if (uKind == 2) {
    // Stones, ferns, flowers, mushrooms, fallen wood and bushes, by what the land is like.
    if (t.x < 0.35) return;
    float forest = forestDensity(wp, t.x, steep, clim);
    float beach = (1.0 - smoothstep(2.6, 6.2, t.x + n2 * 2.2)) * (1.0 - smoothstep(0.12, 0.3, steep));
    float grassy = (1.0 - smoothstep(0.3, 0.45, steep)) * (1.0 - smoothstep(line + 150.0, line + 450.0, t.x));
    float snow = snowAt(t.x, clim, b) * smoothstep(snowLine - 60.0, snowLine + 60.0, t.x + 90.0);
    float soft = (1.0 - beach) * grassy * (1.0 - snow * 0.8);
    float w0 = 0.035 + smoothstep(0.1, 0.4, steep) * 0.45 + beach * 0.16 + b.desert * 0.22 + b.frost * 0.2 + b.karst * 0.08;
    float w1 = (forest * 0.5 * (1.0 - b.desert) * (1.0 - b.frost * 0.8) * (1.0 - b.steppe * 0.5) + b.karst * 0.12 + b.lagoon * 0.05) * soft;
    float w2 = flowerPatch(wp, b) * 0.34 * (1.0 - forest * 0.7) * soft * smoothstep(3.0, 8.0, t.x);
    float w3 = smoothstep(0.3, 0.75, forest) * 0.08 * (1.0 - b.desert) * (1.0 - b.frost * 0.6) * soft;
    float w4 = forest * 0.04 * (1.0 - b.desert) * soft;
    float w5 = (0.03 + forest * 0.05) * soft * (1.0 - b.desert * 0.6) * smoothstep(3.0, 6.0, t.x);
    float pick = r.z;
    int species = pick < w0 ? 0 : pick < w0 + w1 ? 1 : pick < w0 + w1 + w2 ? 2 : pick < w0 + w1 + w2 + w3 ? 3 : pick < w0 + w1 + w2 + w3 + w4 ? 4 : pick < w0 + w1 + w2 + w3 + w4 + w5 ? 5 : -1;
    if (species < 0) return;
    vec3 col;
    float scale = 1.0, sink = 0.0;
    if (species == 0) {
      col = mix(vec3(0.20, 0.19, 0.175), vec3(0.40, 0.37, 0.33), r2.x);
      col = mix(col, vec3(0.50, 0.25, 0.12), b.desert);
      col = mix(col, vec3(0.50, 0.47, 0.42), max(b.karst, beach * b.lagoon));
      col = mix(col, vec3(0.13, 0.14, 0.16), b.frost * 0.6);
      scale = mix(0.55, 1.7, r.w * r.w);
      sink = 0.04 * scale;
    } else if (species == 1) {
      col = mix(vec3(0.045, 0.115, 0.022), vec3(0.11, 0.19, 0.035), r2.x);
      col = mix(col, vec3(0.36, 0.15, 0.035), b.steppe * 0.85);
      scale = mix(0.7, 1.35, r.w);
    } else if (species == 2) {
      float k2 = r2.x;
      col = k2 < 0.25 ? vec3(0.86, 0.85, 0.80) : k2 < 0.45 ? vec3(0.85, 0.62, 0.05) : k2 < 0.6 ? vec3(0.38, 0.18, 0.70) : flowerColor(wp, b) * 1.08;
      col = mix(col, vec3(0.78, 0.07, 0.04), b.steppe * step(0.5, k2));
      scale = mix(0.8, 1.25, r.w);
    } else if (species == 3) {
      col = r2.x < 0.3 ? vec3(0.50, 0.06, 0.03) : r2.x < 0.75 ? vec3(0.30, 0.17, 0.08) : vec3(0.42, 0.34, 0.24);
      scale = mix(0.7, 1.5, r.w);
    } else if (species == 4) {
      col = mix(vec3(0.13, 0.11, 0.09), vec3(0.24, 0.21, 0.17), r2.x);
      scale = mix(0.75, 1.25, r.w);
      sink = 0.05;
    } else {
      col = meadowColor(b, n1, n2) * mix(0.55, 0.9, r2.x);
      col = mix(col, vec3(0.75, 0.32, 0.45), b.blossom * step(r.x, 0.5));
      col = mix(col, vec3(0.42, 0.14, 0.03), b.steppe * step(r.x, 0.6));
      scale = mix(0.75, 1.6, r.w);
    }
    oA = vec4(wp.x, t.x - sink, wp.y, scale);
    oB = vec4(col, float(species) + 1.0);
    oC = vec4(r2.y * TAU, 0.85 + 0.3 * r2.z, snow, r.x);
    return;
  }

  float density = (1.0 - smoothstep(0.17, 0.33, steep + n2 * 0.07)) * smoothstep(3.0, 5.5, t.x + n2 * 2.0)
                * (1.0 - b.desert * 0.9) * (1.0 - b.frost * 0.75) * (1.0 - smoothstep(line, line + 330.0, t.x))
                * (1.0 - smoothstep(snowLine - 60.0, snowLine + 40.0, t.x));
  if (r.z > density) return;
  bool fine = uCell < 0.8;
  float flowers = flowerPatch(wp, b) * smoothstep(3.0, 8.0, t.x) * (fine ? 0.5 : 1.0);
  // Mostly ankle to knee; lusher in patches, short on dry or high ground.
  float lush = smoothstep(-0.35, 0.45, gnoise(wp / 19.0)) * 0.7 + smoothstep(-0.2, 0.6, gnoise(wp / 5.0 + 9.0)) * 0.3;
  float tall = mix(0.55, 1.2, r.w) * (0.7 + 0.75 * lush) * (1.0 - b.desert * 0.35) * (1.0 - b.steppe * 0.2) * (1.0 - 0.4 * smoothstep(line - 200.0, line + 200.0, t.x));
  vec3 base = meadowColor(b, n1, n2) * (0.86 + 0.32 * r.y);
  base = mix(base, base * 0.55, forestDensity(wp, t.x, steep, clim));
  oA = vec4(wp.x, t.x - 0.04, wp.y, tall);
  oB = vec4(base, 1.0);
  oC = vec4(ground.x, ground.z, r.x * 91.0, fract(r.y * 13.7) <= flowers ? 1.0 : 0.0);
  oD = vec4(flowerColor(wp + r.xy * 9.0, b) * 1.08, 0.035 * (1.0 - b.karst));
}`;

const SHARED = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
`;

const HEAD = `
${SHARED}
${PROJECT_GLSL}
uniform float uTime, uOuter, uInner;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aExtra;    // shade, material
layout(location = 3) in vec4 aA;
layout(location = 4) in vec4 aB;
layout(location = 5) in vec4 aC;
layout(location = 6) in vec4 aD;
layout(location = 7) in vec2 aUv;
out vec3 vRel;
out vec3 vNormal;
out vec3 vColor;
out vec3 vLight;                        // shadow, sky visibility, shade
out float vLeaf;
out vec3 vFoliage;                      // a point fixed in the crown, for leaf grain
out float vMat;
out vec2 vUv;
out vec3 vEmit;
void skip() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
// Foliage burns away; bark, stone and wood char.
bool softMat(int m) { return m != 0 && m != 6 && m != 13 && m != 14; }
`;

const TREE_VS = `
${HEAD}
uniform float uGroup;     // 0 trees, 1 things at your feet
uniform float uBlend;     // width of the hand-over between rings
void main() {
  vec2 wp = aA.xz;
  int mat = int(aExtra.y + 0.5);
  bool soft = softMat(mat);
  float jitter = fract(aC.w * 17.3);
  float fade = 1.0;
  if (uGroup > 0.5) {
    float d = distance(vec3(wp.x, aA.y, wp.y), uCamPos);
    fade = 1.0 - smoothstep(uOuter * 0.65, uOuter, d + jitter * 4.0);
    if (fade < 0.02) { skip(); return; }
  } else {
    // Neighbouring rings hand over tree by tree.
    float d = distance(wp, uCamPos.xz);
    float from = uInner > 1.0 ? uInner + jitter * uBlend : 0.0;
    float to = uOuter > 1000.0 ? uOuter - jitter * 650.0 : uOuter + jitter * uBlend;
    if (d < from || d >= to) { skip(); return; }
  }
  vec2 sc = scorchAt(wp);
  float burnt = smoothstep(0.2, 0.7, sc.x + (jitter - 0.5) * 0.25);
  if (soft && burnt > 0.55) { skip(); return; }
  int species = int(aB.w) - 1;
  float turn = aC.x;
  mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  vec3 p = aPos, n = aNormal;
  p.xz = spin * p.xz; n.xz = spin * n.xz;
  p *= aA.w * vec3(aC.y, 1.0, aC.y) * fade;
  vFoliage = aPos * aA.w + aC.w * 37.0;
  float storm = 1.0 + uStorm * 2.4;
  vec2 wind = vec2(0.83, 0.56);
  float sway = (sin(uTime * (1.35 + uStorm * 0.9) + wp.x * 0.047 + wp.y * 0.031) + 0.45 * sin(uTime * 2.8 + aC.w * 17.0)) * storm + uStorm * 1.2;
  bool card = mat == 3 || mat == 4 || mat == 5 || mat == 8;
  if (uGroup < 0.5) {
    float k = species == 2 ? 0.0042 : species == 4 ? 0.0 : species == 3 ? 0.004 : 0.0019;
    p.xz += wind * sway * p.y * abs(p.y) * k;
  } else if (soft) {
    p.xz += wind * sway * p.y * 0.09;
  }
  // Leaves flutter, more in a gale.
  if (card) p += vec3(sin(uTime * 6.1 + aPos.x * 3.1 + aC.w * 40.0), sin(uTime * 7.3 + aPos.y * 2.7), cos(uTime * 5.3 + aPos.z * 3.3)) * 0.035 * storm * min(aPos.y * 0.25, 1.0);
  vec3 world = aA.xyz + p;
  // The traveller: a low pass shakes the crowns; someone walking just brushes them aside.
  float onFoot = 1.0 - smoothstep(4.0, 14.0, uBirdPos.y - aA.y);
  vec3 off = world - uBirdPos;
  if (uGroup < 0.5) {
    float brush = exp(-dot(off, off) / 90.0) * (1.0 - onFoot);
    world.xz += vec2(sin(uTime * 17.0 + aC.w * 9.0), cos(uTime * 15.0 + aC.w * 29.0)) * brush * 0.45 * (soft ? 1.0 : 0.0);
    world.xz += normalize(off.xz + 1e-3) * exp(-dot(off, off) / 2.5) * 0.4 * onFoot * (soft ? 1.0 : 0.0);
  } else if (soft) {
    world.xz += normalize(off.xz + 1e-3) * exp(-dot(off.xz, off.xz) / 0.7) * min(p.y * 1.2, 0.5) * onFoot;
  }

  vec3 col = aB.rgb;
  float tone = 0.8 + 0.4 * fract(aC.w * 7.1);
  if (mat == 0) col = uGroup > 0.5 ? (species == 4 ? aB.rgb : vec3(0.07, 0.05, 0.035)) : (species == 0 ? vec3(0.072, 0.052, 0.040) : species == 2 ? vec3(0.21, 0.18, 0.13) : vec3(0.095, 0.085, 0.07)) * tone;
  else if (mat == 13) col = uGroup > 0.5 ? vec3(0.50, 0.46, 0.38) : vec3(0.30, 0.26, 0.20) * tone;
  else if (mat == 14) col = uGroup > 0.5 ? vec3(0.26, 0.18, 0.10) : vec3(0.22, 0.14, 0.06);
  else if (mat == 10) col = vec3(0.09, 0.17, 0.035);
  else if (mat == 9) col = vec3(0.06, 0.14, 0.03);
  else if (mat == 12) col = dot(aB.rgb, vec3(0.3, 0.6, 0.1)) > 0.45 || aB.b > aB.r ? vec3(0.80, 0.52, 0.04) : vec3(0.06, 0.04, 0.02);
  else if (mat == 1 && uGroup > 0.5 && species == 4) col = vec3(0.06, 0.13, 0.025);   // moss on a log
  // Snow on whatever faces up.
  col = mix(col, vec3(0.78, 0.84, 0.92), aC.z * smoothstep(0.15, 0.75, aNormal.y + aExtra.x * 0.4 - 0.2) * (mat == 0 ? 0.5 : 1.0));
  // Fire: char, and embers glowing in the bark while it burns.
  col = mix(col, vec3(0.018, 0.016, 0.015), burnt * (mat == 6 ? 0.6 : 1.0));
  float ember = sc.y * step(0.86, fract(aPos.y * 3.7 + aPos.x * 5.1 + aC.w * 11.0)) * (0.6 + 0.4 * sin(uTime * 7.0 + aPos.y * 5.0 + aC.w * 20.0));
  vEmit = vec3(2.6, 0.7, 0.12) * ember * step(0.5, burnt) * (mat == 0 || mat == 14 ? 1.0 : 0.0) * (1.0 - smoothstep(1.0, 6.0, aPos.y)) * 0.18;
  vec2 sh = shadeAt(wp);
  vLight = vec3(horizonLight(world.y, aA.y, sh.r) * cloudShadow(world) * birdShadow(world), sh.g, aExtra.x);
  vColor = col;
  vNormal = n;
  vLeaf = soft ? 1.0 : 0.0;
  vMat = float(mat);
  vUv = aUv;
  vRel = world - uCamPos;
  gl_Position = project(vRel);
}`;

const GRASS_VS = `
${HEAD}
uniform float uFine;      // 1 for the dense ring at your feet
void main() {
  vec2 wp = aA.xz;
  float d = distance(vec3(wp.x, aA.y, wp.y), uCamPos);
  float j = fract(aC.z * 3.7);
  float fade = 1.0 - smoothstep(uOuter * (uFine > 0.5 ? 0.7 : 0.55), uOuter, d + j * (uFine > 0.5 ? 3.0 : 20.0));
  if (uInner > 0.5) fade *= smoothstep(uInner, uInner + 7.0, d + j * 3.0);
  int mat = int(aExtra.y + 0.5);
  bool bloom = mat >= 100;
  if (bloom) mat -= 100;
  vec2 sc = scorchAt(wp);
  float burnt = sc.x + (j - 0.5) * 0.3;
  // Only some clumps have gone to seed.
  bool seed = mat == 11 || (mat == 10 && !bloom);
  if (fade < 0.04 || (bloom && aC.w < 0.5) || burnt > 0.5 || (seed && fract(aC.z * 5.31) > 0.3)) { skip(); return; }
  float tall = aA.w * fade;
  float turn = aC.z;
  mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  vec3 p = aPos;
  p.xz = spin * p.xz;
  vec3 n = aNormal; n.xz = spin * n.xz;
  float up = clamp(aPos.y / 0.5, 0.0, 1.4);
  p.y *= tall;
  vec2 wind = vec2(0.83, 0.56);
  float storm = 1.0 + uStorm * 2.2;
  float gust = gnoise((wp - wind * uTime * (11.0 + uStorm * 14.0)) / 27.0);
  vec2 bend = wind * (0.1 + 0.12 * sin(dot(wp, wind) * 0.16 - uTime * (2.7 + uStorm * 3.0) + aC.z) + gust * 0.34) * storm + wind * uStorm * 0.35;
  // The traveller parts the grass: widely when flying low, a step's width on foot.
  vec2 away = wp - uBirdPos.xz;
  float above = uBirdPos.y - aA.y;
  float reach = mix(0.55, 46.0, smoothstep(1.8, 8.0, above));
  float pass = exp(-dot(away, away) / reach) * (1.0 - smoothstep(3.0, 17.0, above));
  bend += normalize(away + vec2(0.001)) * pass * 1.3;
  p.xz += bend * up * up * tall * 0.42;
  p.y *= 1.0 - clamp(pass * 0.55 + abs(gust) * 0.08 * storm, 0.0, 0.7) * min(up, 1.0);
  vec3 world = aA.xyz + p;
  float blade = aUv.x;
  float shade = aExtra.x;
  vec3 col = aB.rgb * mix(0.5, 1.4, shade) * (0.84 + 0.32 * fract(blade * 7.31));
  // A few blades gone to straw, a few fresher.
  col = mix(col, col * vec3(1.6, 1.3, 0.55) + vec3(0.035, 0.028, 0.0), step(0.84, blade) * 0.85);
  col = mix(col, col * vec3(0.85, 1.15, 0.8), step(blade, 0.12));
  col += vec3(2.1, 1.65, 0.17) * aD.w * shade * shade;
  if (mat == 10) col = bloom ? vec3(0.08, 0.16, 0.03) : mix(aB.rgb * 1.3, vec3(0.20, 0.18, 0.08), 0.6);
  else if (mat == 11) col = mix(vec3(0.20, 0.17, 0.085), aB.rgb * 1.6, 0.35) * (0.8 + 0.4 * fract(aC.z));
  else if (mat == 2) col = aD.rgb;
  col = mix(col, vec3(0.035, 0.028, 0.022), smoothstep(0.15, 0.5, burnt));
  vec2 sh = shadeAt(wp);
  vLight = vec3(horizonLight(aA.y + 0.4, aA.y, sh.r) * cloudShadow(world) * birdShadow(world), sh.g, 0.3 + 0.7 * shade);
  vColor = col;
  vec3 ground = vec3(aC.x, sqrt(max(1.0 - dot(aC.xy, aC.xy), 0.0)), aC.y);
  vNormal = normalize(mix(ground, n, 0.4));
  vLeaf = 1.0;
  vFoliage = vec3(0.0);
  vMat = float(mat);
  vUv = aUv;
  vEmit = vec3(0.0);
  vRel = world - uCamPos;
  gl_Position = project(vRel);
}`;

// Shapes cut from cards: leaf sprays, needle sprays, palm fronds, fern fronds, petals, seeds.
const CUTS_GLSL = `
float hash11(float x) { return fract(sin(x * 91.345 + 3.1) * 43758.5453); }
float leafSpray(vec2 uv, out float vein) {
  float id = floor(uv.x);
  vec2 q = vec2(fract(uv.x), uv.y) * 2.0 - 1.0;
  vein = 0.0;
  float hit = step(abs(q.x), 0.022) * step(q.y, 0.75);
  for (int i = 0; i < 9; i++) {
    float t = float(i) / 8.0;
    float side = i == 8 ? 0.0 : (i % 2 == 0 ? 1.0 : -1.0);
    float ang = side * (0.7 + 0.4 * hash11(id * 9.0 + float(i)));
    vec2 dir = vec2(sin(ang), cos(ang));
    vec2 dq = q - vec2(0.0, mix(-0.85, 0.55, t));
    float len = i == 8 ? 0.45 : 0.36 + 0.14 * hash11(id * 3.0 + float(i) * 1.7);
    float x = dot(dq, dir) / len;
    if (x > 0.0 && x < 1.0) {
      float w = len * 0.36 * pow(sin(PI * x), 0.75) * (1.0 - 0.3 * x);
      float across = abs(dot(dq, vec2(dir.y, -dir.x)));
      if (across < w) { hit = 1.0; vein = max(vein, 1.0 - across / w); }
    }
  }
  return hit;
}
float needleSpray(vec2 uv, out float vein) {
  float outer = mod(floor(uv.x), 2.0);
  float x = fract(uv.x) * 2.0 - 1.0, ax = abs(x);
  float s = outer > 0.5 ? 0.5 + uv.y * 0.5 : uv.y * 0.5;
  float env = pow(max(sin(PI * clamp(s * 0.84 + 0.13, 0.0, 1.0)), 0.0), 0.8) * (1.08 - 0.42 * s);
  vein = 1.0 - ax / max(env, 0.05);
  if (ax < 0.045) return s < 0.985 ? 1.0 : 0.0;
  // Needles lean toward the tip, each its own length, so the edge bristles.
  float k = s * 58.0 - ax * 19.0;
  float row = floor(k) + floor(uv.x) * 13.0;
  float own = hash11(row);
  float detail = 1.0 - smoothstep(0.3, 0.75, fwidth(k));
  if (ax > env * mix(0.9, 0.62 + 0.45 * own, detail)) return 0.0;
  float tuft = fract(s * 14.0 - ax * 2.1 + hash11(floor(uv.x)));
  if (ax / env > 0.66 && tuft > 0.84 + 0.1 * own) return 0.0;
  return detail < 0.5 || ax < env * 0.2 || fract(k) < mix(0.76, 0.58, detail * smoothstep(0.35, 0.8, ax / env)) ? 1.0 : 0.0;
}
float frondCut(vec2 uv, out float vein) {
  float x = fract(uv.x) * 2.0 - 1.0, ax = abs(x);
  vein = 1.0 - ax;
  if (ax < 0.06) return 1.0;
  float k = uv.y * 26.0 + ax * 9.0;
  float f = fract(k);
  float w = 0.62 * (1.0 - ax * 0.55);
  float rag = step(ax, 0.98 - 0.25 * hash11(floor(k)) * uv.y);
  vein = 1.0 - abs(f - w * 0.5) / (w * 0.5);
  return (fwidth(k) < 0.6 ? step(f, w) : 1.0) * rag;
}
float fernCut(vec2 uv, out float vein) {
  float x = fract(uv.x) * 2.0 - 1.0, ax = abs(x);
  vein = 1.0 - ax;
  if (ax < 0.07) return 1.0;
  float k = uv.y * 18.0 + ax * 2.2;
  float f = fract(k);
  float lobe = 0.62 + 0.18 * sin(ax * 22.0);
  return (fwidth(k) < 0.6 ? step(f, lobe) : 1.0) * step(ax, 0.96 - 0.3 * f * f);
}
float petalCut(vec2 uv) {
  float x = abs(fract(uv.x) * 2.0 - 1.0), v = uv.y;
  float w = pow(max(sin(PI * clamp(v * 0.92 + 0.04, 0.0, 1.0)), 0.0), 0.55) * (0.55 + 0.45 * v);
  return step(x, w) * step(v, 0.98 - 0.1 * step(x, 0.12));
}
float seedCut(vec2 uv) {
  float x = abs(fract(uv.x) * 2.0 - 1.0), v = uv.y;
  float w = 0.9 * pow(sin(PI * v), 0.6);
  return step(x, w) * step(fract(v * 9.0 + x * 1.6), 0.7);
}
`;

const plantFs = (leafy) => `
${SHARED}
uniform float uSoft;      // how far light wraps around
${leafy ? 'uniform sampler3D uCloudDetail;' : ''}
in vec3 vFoliage;
in vec3 vRel;
in vec3 vNormal;
in vec3 vColor;
in vec3 vLight;
in float vLeaf;
in float vMat;
in vec2 vUv;
in vec3 vEmit;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
${leafy ? CUTS_GLSL : ''}
void main() {
  float dist = length(vRel);
  vec3 view = vRel / dist;
  vec3 n = normalize(vNormal);
  vec3 albedo = vColor;
  int mat = int(vMat + 0.5);
  float gloss = 0.0;
  ${leafy ? `
  float vein = 0.0;
  if (mat == 3) {
    if (leafSpray(vUv, vein) < 0.5) discard;
    albedo *= (0.72 + 0.45 * vein) * (0.85 + 0.3 * hash11(floor(vUv.x) + 0.5));
  } else if (mat == 4) {
    if (needleSpray(vUv, vein) < 0.5) discard;
    albedo *= 0.72 + 0.45 * vein;
  } else if (mat == 5) {
    if (frondCut(vUv, vein) < 0.5) discard;
    albedo *= 0.75 + 0.4 * vein;
  } else if (mat == 8) {
    if (fernCut(vUv, vein) < 0.5) discard;
    albedo *= 0.7 + 0.45 * vein;
  } else if (mat == 2) {
    if (petalCut(vUv) < 0.5) discard;
    albedo *= 0.7 + 0.35 * vUv.y;
  } else if (mat == 11) {
    if (seedCut(vUv) < 0.5) discard;
  } else if (mat == 1 && vFoliage != vec3(0.0)) {
    vec3 leaf = texture(uCloudDetail, vFoliage / 4.3).rgb;
    vec3 fine = texture(uCloudDetail, vFoliage / 1.55 + 0.31).rgb;
    float speck = leaf.g * 0.5 + fine.r * 0.5;
    float keep = 1.0 - smoothstep(120.0, 205.0, dist);
    // Ragged edges where the crown turns away.
    float facing = abs(dot(n, view));
    if (facing < 0.66 && speck < (0.75 - facing) * keep) discard;
    albedo *= mix(1.0, 0.45 + speck * speck * 1.75, keep);
    n = normalize(n + (fine - 0.42) * 0.95 * keep);
  } else if (mat == 0) {
    // Bark: furrows running up the trunk, lichen in patches.
    float furrow = abs(gnoise(vec2(vUv.x * 9.0, vUv.y * 0.8)));
    float fine = gnoise(vec2(vUv.x * 27.0, vUv.y * 3.5));
    albedo *= 0.5 + 0.8 * smoothstep(0.0, 0.55, furrow) + fine * 0.12;
    albedo = mix(albedo, vec3(0.26, 0.30, 0.19), smoothstep(0.45, 0.7, gnoise(vUv * vec2(5.0, 0.7) + 11.0)) * 0.45 * (1.0 - smoothstep(0.03, 0.1, length(albedo))));
    gloss = 0.4;
  } else if (mat == 13) {
    albedo *= 0.72 + 0.38 * smoothstep(0.25, 0.5, fract(vUv.y * 3.0)) + gnoise(vUv * vec2(14.0, 2.0)) * 0.08;
  } else if (mat == 14) {
    float rings = fract(length(vUv) * 5.0);
    albedo *= 0.75 + 0.3 * smoothstep(0.2, 0.6, rings);
  } else if (mat == 6) {
    vec3 grain = texture(uCloudDetail, vFoliage / 1.7).rgb;
    vec3 grit = texture(uCloudDetail, vFoliage / 0.45 + 0.2).rgb;
    albedo *= 0.62 + 0.62 * grain.r + (grit.g - 0.5) * 0.25;
    albedo = mix(albedo, vec3(0.38, 0.40, 0.30), smoothstep(0.6, 0.72, grain.g) * 0.6);
    albedo = mix(albedo, vec3(0.05, 0.10, 0.02), smoothstep(0.45, 0.85, n.y) * smoothstep(0.5, 0.65, grain.b) * 0.8);
    n = normalize(n + (grit - 0.5) * 0.7 + (grain - 0.5) * 0.5);
    gloss = 1.0;
  }` : ''}
  if (vLeaf < 0.5) {
    albedo *= mix(1.0, 0.6, uWet);
    gloss = max(gloss, 0.3) * uWet;
  } else gloss = uWet * 0.4;
  float y = uCamPos.y + vRel.y;
  vec3 sun = sunLight(y) * vLight.x;
  float wrap = clamp((dot(n, uSunDir) + uSoft) / (1.0 + uSoft), 0.0, 1.0);
  float inner = 0.3 + 0.7 * vLight.z;
  float moon = clamp((dot(n, uMoonDir) + 0.4) / 1.4, 0.0, 1.0);
  vec3 col = albedo * (sun * wrap * inner + uMoonLight * moon * inner + skyLight(n) * vLight.y * inner) / PI;
  float back = pow(max(dot(view, uSunDir), 0.0), 4.0);
  col += albedo * vec3(1.55, 1.2, 0.42) * sun * back * 0.24 * vLeaf * vLight.z;
  if (gloss > 0.01) col += sun * pow(max(dot(reflect(view, n), uSunDir), 0.0), 28.0) * gloss * 0.25 * inner;
  col += vEmit;
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;

const TREE_RINGS = [
  // Within `split` metres trees are cut from leaf cards; beyond, the lighter crowns.
  { n: 8, cell: 10.5, inner: 0, outer: 210, lod: 0, detail: 'near', alt: 'close', split: 50 },
  { n: 8, cell: 10.5, inner: 210, outer: 600, lod: 0.6, detail: 'mid' },
  { n: 16, cell: 10.5, inner: 600, outer: 2350, lod: 2, detail: 'far' },
];
const CLUTTER_RING = { n: 12, cell: 2.1, inner: 0, outer: 46, lod: 0, clutter: true, margin: 8, ceiling: 70 };
const GRASS_RINGS = [
  { n: 16, cell: 0.42, inner: 0, outer: 20, lod: 0, grass: true, fine: true, margin: 5, ceiling: 40 },
  { n: 12, cell: 1.12, inner: 14, outer: 130, lod: 0, grass: true, margin: 50, ceiling: 150 },
];

export class Vegetation {
  constructor(gl, land) {
    Object.assign(this, { gl, land });
    this.sow = program(gl, 'planting', null, PLANT_PASS_FS);
    this.tree = program(gl, 'tree', TREE_VS, plantFs(false));
    this.nearTree = program(gl, 'near-tree', TREE_VS, plantFs(true));
    this.grass = program(gl, 'grass', GRASS_VS, plantFs(true));
    this.out = [0, 1, 2, 3].map(() => texture(gl, { w: WIDTH, h: ROWS, format: 'rgba32f', filter: 'nearest' }));
    this.outTarget = target(gl, this.out);
    this.tileTex = texture(gl, { w: WIDTH, h: 1, format: 'rg32f', filter: 'nearest' });
    // Several batches may be on their way back from the GPU at once.
    this.slots = [0, 1, 2].map(() => {
      const pbo = gl.createBuffer();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, CELLS * 16 * 4, gl.STREAM_READ);
      return { pbo, job: null };
    });
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.read = [0, 1, 2, 3].map(() => new Float32Array(CELLS * 4));
    this.clock = 0;

    this.rings = [...TREE_RINGS, CLUTTER_RING, ...GRASS_RINGS].map((spec, index) => {
      let kinds;
      if (spec.grass) kinds = [this.kind(grassClump(spec.fine), spec.fine ? 60000 : 90000, 16)];
      else if (spec.clutter) kinds = CLUTTER.map((f) => this.kind(f(), 6000, 12));
      else kinds = SPECIES.map((s) => this.kind(s[spec.detail](), spec.detail === 'far' ? 60000 : 16000, 12, spec.alt ? s[spec.alt]() : null));
      return { ...spec, index, kinds, cache: new Map() };
    });
    this.stats = { trees: 0, grass: 0, clutter: 0 };
  }

  // A mesh drawn many times, with its own buffer of plant records (shared by a second,
  // lighter mesh when `alt` is given).
  kind(data, capacity, stride, alt = null) {
    const { gl } = this;
    const records = new Float32Array(capacity * stride);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, records.byteLength, gl.DYNAMIC_DRAW);
    const vaoFor = (mesh) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const shape = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, shape);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh), gl.STATIC_DRAW);
      [[0, 3, 0], [1, 3, 3], [2, 2, 6], [7, 2, 8]].forEach(([loc, size, at]) => {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, FLOATS * 4, at * 4);
      });
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      for (let i = 0; i < stride / 4; i++) {
        gl.enableVertexAttribArray(3 + i);
        gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, stride * 4, i * 16);
        gl.vertexAttribDivisor(3 + i, 1);
      }
      gl.bindVertexArray(null);
      return { vao, vertices: mesh.length / FLOATS };
    };
    const main = vaoFor(data);
    return { ...main, alt: alt ? vaoFor(alt) : null, buffer, records, capacity, stride, count: 0 };
  }

  // Run the planting pass over a batch of tiles from one ring.
  plant(ring, tiles, slot) {
    const { gl } = this;
    const list = new Float32Array(tiles.length * 2);
    tiles.forEach((t, i) => list.set([t.tx * ring.n, t.tz * ring.n], i * 2));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, tiles.length, 1, gl.RG, gl.FLOAT, list);
    bindTarget(gl, this.outTarget);
    const rows = Math.ceil((tiles.length * ring.n * ring.n) / WIDTH);
    gl.viewport(0, 0, WIDTH, rows);
    this.sow.use(this.frame, { uKind: ring.grass ? 1 : ring.clutter ? 2 : 0, uN: ring.n, uCell: ring.cell, uLod: ring.lod, uTiles: this.tileTex });
    fullscreen(gl);
    const attachments = ring.grass ? 4 : 3;
    if (!slot) {
      for (let a = 0; a < attachments; a++) {
        gl.readBuffer(gl.COLOR_ATTACHMENT0 + a);
        gl.readPixels(0, 0, WIDTH, rows, gl.RGBA, gl.FLOAT, this.read[a]);
      }
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      this.harvest(ring, tiles);
      return;
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, CELLS * 16 * 4, gl.STREAM_READ);
    for (let a = 0; a < attachments; a++) {
      gl.readBuffer(gl.COLOR_ATTACHMENT0 + a);
      gl.readPixels(0, 0, WIDTH, rows, gl.RGBA, gl.FLOAT, a * CELLS * 16);
    }
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    for (const t of tiles) t.asked = true;
    slot.job = { ring, tiles, rows, attachments, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) };
    gl.flush();
  }

  // Take in whatever has come back; at most one batch a frame to keep the cost even.
  collect(all) {
    const { gl } = this;
    for (const slot of this.slots) {
      const job = slot.job;
      if (!job) continue;
      const s = gl.clientWaitSync(job.sync, 0, 0);
      if (!all && s !== gl.ALREADY_SIGNALED && s !== gl.CONDITION_SATISFIED) continue;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.pbo);
      for (let a = 0; a < job.attachments; a++) {
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, a * CELLS * 16, this.read[a], 0, WIDTH * job.rows * 4);
      }
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteSync(job.sync);
      slot.job = null;
      this.harvest(job.ring, job.tiles);
      if (!all) break;
    }
  }

  // Keep only the cells where something took.
  harvest(ring, tiles) {
    const per = ring.n * ring.n;
    const [A, B] = this.read;
    const stride = ring.grass ? 16 : 12;
    const attachments = stride / 4;
    tiles.forEach((tile, t) => {
      const counts = ring.kinds.map(() => 0);
      let lo = 1e9, hi = -1e9;
      for (let k = t * per; k < (t + 1) * per; k++) {
        if (A[k * 4 + 3] <= 0) continue;
        counts[ring.grass ? 0 : B[k * 4 + 3] - 1]++;
        lo = Math.min(lo, A[k * 4 + 1]);
        hi = Math.max(hi, A[k * 4 + 1]);
      }
      const data = counts.map((c) => (c ? new Float32Array(c * stride) : null));
      const at = ring.kinds.map(() => 0);
      for (let k = t * per; k < (t + 1) * per; k++) {
        if (A[k * 4 + 3] <= 0) continue;
        const s = ring.grass ? 0 : B[k * 4 + 3] - 1;
        for (let a = 0; a < attachments; a++) data[s].set(this.read[a].subarray(k * 4, k * 4 + 4), at[s] + a * 4);
        at[s] += stride;
      }
      tile.data = data;
      tile.lo = lo;
      tile.hi = hi;
    });
  }

  // Tiles of one ring within reach, planted or not.
  around(ring, cam) {
    const size = ring.n * ring.cell;
    const margin = ring.margin ?? 50;
    const reach = Math.ceil((ring.outer + margin) / size) + 1;
    const cx = Math.floor(cam[0] / size), cz = Math.floor(cam[2] / size);
    const wanted = [];
    for (let j = -reach; j <= reach; j++) {
      for (let i = -reach; i <= reach; i++) {
        const tx = cx + i, tz = cz + j;
        const x = tx * size, z = tz * size;
        const dx = Math.max(x - cam[0], 0, cam[0] - x - size), dz = Math.max(z - cam[2], 0, cam[2] - z - size);
        const near = Math.hypot(dx, dz);
        if (near > ring.outer + margin) continue;
        const far = Math.hypot(Math.max(Math.abs(x - cam[0]), Math.abs(x + size - cam[0])), Math.max(Math.abs(z - cam[2]), Math.abs(z + size - cam[2])));
        if (far < ring.inner - margin) continue;
        const key = `${tx},${tz}`;
        let tile = ring.cache.get(key);
        if (!tile) {
          tile = { tx, tz, x, z, size, data: null, asked: false };
          ring.cache.set(key, tile);
        }
        tile.seen = this.clock;
        tile.near = near;
        wanted.push(tile);
      }
    }
    return wanted;
  }

  // Tree trunks and boulders standing within `radius` of (x, z), for walking collision.
  // Only ground already planted near the camera is known; elsewhere this returns nothing.
  trunksNear(x, z, radius) {
    const ring = this.rings[0];
    const size = ring.n * ring.cell;
    const out = [];
    const pad = radius + 3;
    for (let tz = Math.floor((z - pad) / size); tz <= Math.floor((z + pad) / size); tz++) {
      for (let tx = Math.floor((x - pad) / size); tx <= Math.floor((x + pad) / size); tx++) {
        const tile = ring.cache.get(`${tx},${tz}`);
        if (!tile || !tile.data) continue;
        tile.data.forEach((rec, s) => {
          const r0 = TRUNK_RADIUS[s];
          if (!rec || !r0) return;
          for (let k = 0; k < rec.length; k += 12) {
            const r = r0 * rec[k + 3] * rec[k + 9];
            if (Math.hypot(rec[k] - x, rec[k + 2] - z) <= radius + r) out.push({ x: rec[k], z: rec[k + 2], r });
          }
        });
      }
    }
    return out;
  }

  draw(frame, view, planes) {
    const { gl } = this;
    const cam = view.camera.pos;
    this.frame = { uSeed: frame.uSeed, uHeight: frame.uHeight, uClip: frame.uClip };
    this.clock++;
    const opaque = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    const viewport = gl.getParameter(gl.VIEWPORT);
    this.collect(view.immediate);
    const above = cam[1] - this.land.surfaceAt(cam[0], cam[2]);
    const visible = this.rings.map((ring) => (ring.ceiling && above > ring.ceiling ? [] : this.around(ring, cam)));

    // Plant what is missing: everything at once when stepping, else one batch a frame for
    // whichever ring has the gap closest in, measured against its own reach.
    gl.disable(gl.DEPTH_TEST);
    const gaps = this.rings.map((ring, i) => {
      const missing = visible[i].filter((t) => !t.data && (view.immediate || !t.asked)).sort((a, b) => a.near - b.near);
      return { ring, missing, urgency: missing.length ? 1 - missing[0].near / (ring.outer + 60) + Math.min(missing.length, 400) / 4000 : -1 };
    });
    if (view.immediate) {
      for (const { ring, missing } of gaps) {
        const batch = Math.floor(CELLS / (ring.n * ring.n));
        for (let at = 0; at < missing.length; at += batch) this.plant(ring, missing.slice(at, at + batch), null);
      }
    } else {
      const slot = this.slots.find((s) => !s.job);
      // Each ring gets a turn now and then, so none can crowd out the others.
      const turn = gaps[this.clock % gaps.length];
      const pick = this.clock % 2 && turn.missing.length ? turn : gaps.reduce((a, b) => (b.urgency > a.urgency ? b : a));
      if (slot && pick.missing.length) this.plant(pick.ring, pick.missing.slice(0, Math.floor(CELLS / (pick.ring.n * pick.ring.n))), slot);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, opaque);
    gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
    gl.enable(gl.DEPTH_TEST);

    this.stats.trees = this.stats.grass = this.stats.clutter = 0;
    this.rings.forEach((ring, i) => {
      for (const kind of ring.kinds) kind.count = 0;
      const top = ring.grass ? 2 : ring.clutter ? 6 : 22;
      for (const t of visible[i]) {
        if (!t.data || t.hi < t.lo) continue;
        if (!boxVisible(planes, t.x - cam[0] - 8, t.lo - 3 - cam[1], t.z - cam[2] - 8, t.x + t.size - cam[0] + 8, t.hi + top - cam[1], t.z + t.size - cam[2] + 8)) continue;
        t.data.forEach((records, s) => {
          if (!records) return;
          const kind = ring.kinds[s];
          const n = records.length / kind.stride;
          if (kind.count + n > kind.capacity) return;
          kind.records.set(records, kind.count * kind.stride);
          kind.count += n;
        });
      }
      for (const kind of ring.kinds) {
        if (!kind.count) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, kind.buffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, kind.records, 0, kind.count * kind.stride);
        if (ring.grass) {
          this.grass.use(frame, { uOuter: ring.outer, uInner: ring.inner, uSoft: 0.7, uFine: ring.fine ? 1 : 0 });
          this.stats.grass += kind.count;
        } else if (ring.clutter) {
          this.nearTree.use(frame, { uOuter: ring.outer, uInner: 0, uSoft: 0.55, uGroup: 1, uBlend: 0 });
          this.stats.clutter += kind.count;
        } else {
          const prog = ring.detail === 'near' ? this.nearTree : this.tree;
          prog.use(frame, { uOuter: ring.split || ring.outer, uInner: ring.inner, uSoft: 0.45, uGroup: 0, uBlend: 45 });
          this.stats.trees += kind.count;
        }
        gl.bindVertexArray(kind.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, kind.vertices, kind.count);
        if (kind.alt) {
          this.nearTree.use({ uOuter: ring.outer, uInner: ring.split });
          gl.bindVertexArray(kind.alt.vao);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, kind.alt.vertices, kind.count);
        }
      }
      // Forget patches long out of reach.
      if (this.clock % 120 === 0) for (const [key, t] of ring.cache) if (this.clock - t.seen > 240) ring.cache.delete(key);
    });
    gl.bindVertexArray(null);
  }
}
