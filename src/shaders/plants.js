// The growing things: planting them, standing them in the wind, casting their shadows and
// lighting them. The lit and the shadow passes place vertices with the same code, so a shadow
// never drifts off whatever casts it.
import { COMMON } from './common.js';
import { BIOME_GLSL } from './biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from './atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL, LIT_ADD } from './world.js';
import { GROUND_GLSL } from './terrain.js';
import { GROVE_GLSL } from './grove.js';
import { GUST_GLSL } from '../world/gust.js';
import { CUT_GLSL } from '../world/carving.js';

export const BATCH_WIDTH = 1024;          // texels across one planting batch

// Records: A position and scale; B colour, and species + 1 + shelter from the wind (0..0.49
// over the whole number); C turn, aspect, snow, random (grass: ground normal, random, flower).
// A tree's snow is the fraction of that number: the whole twos above it count sevenths of how
// far the canopy is shut over it (shutOver and snowOn below; fract() in shaders/impostors.js).
export const PLANT_PASS_FS = `
${COMMON}
${CUT_GLSL}
${BIOME_GLSL}
${WORLD_GLSL}
${GROUND_GLSL}
${GUST_GLSL}
${GROVE_GLSL}
uniform int uKind;          // 0 trees, 1 grass, 2 things at your feet, 3 the understory
uniform int uN;
uniform float uCell, uLod;
uniform sampler2D uTiles;
uniform vec2 uRun[9];
uniform vec3 uBell;
uniform vec4 uHunt;
uniform vec3 uGlade;
uniform vec4 uMeadow;
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oB;
layout(location = 2) out vec4 oC;
layout(location = 3) out vec4 oD;

float snowAt(float h, vec2 clim, Biome b) {
  return max(smoothstep(0.0, 160.0, h - snowLine(clim.x) + 90.0), b.frost * 0.8);
}

// An open swathe of flowers through the wood. The lengths and the bend of
// the path are the same ones the mare follows, even in a different seed.
float clearing(vec2 p) {
  if (uBell.z < 0.5) return 1.0;
  float gap = smoothstep(40.0, 63.0, length(p - uBell.xy));
  // In other seeds the den may lie inside a forest. Keep enough space
  // to read a charge and ride from the clearing to the stone. The trail
  // fans out downhill past it so the first wingbeat clears the canopy.
  vec2 trail = uHunt.zw - uHunt.xy;
  float len = max(length(trail), .1);
  vec2 dir = trail / len;
  float run = clamp(dot(p - uHunt.zw, dir), -len, 145.);
  float side = length(p - uHunt.zw - dir * run);
  float flare = smoothstep(-16., 78., run);
  gap = min(gap, smoothstep(10.,19.,side - 16. * flare));
  gap = min(gap, smoothstep(45.,65.,length(p-uHunt.xy)));
  gap = min(gap, smoothstep(22.,35.,length(p-uHunt.zw)));
  if (uGlade.z > .5) gap = min(gap, smoothstep(43., 65., length(p - uGlade.xy)));
  if (any(lessThan(p, uMeadow.xy)) || any(greaterThan(p, uMeadow.zw))) return gap;
  float d = 100.0;
  for (int i = 1; i <= 8; i++) {
    vec2 a = uRun[i - 1], b = uRun[i] - a;
    d = min(d, length(p - a - clamp(dot(p - a, b) / max(dot(b, b), 0.1), 0.0, 1.0) * b));
  }
  d += gnoise(p / 27.0) * 6.0 + gnoise(p / 9.0) * 2.0;
  return min(gap, smoothstep(23.0, 42.0, d));
}

void main() {
  int id = int(gl_FragCoord.y) * ${BATCH_WIDTH} + int(gl_FragCoord.x);
  vec2 tile = texelFetch(uTiles, ivec2(id / (uN * uN), 0), 0).xy;
  int k = id % (uN * uN);
  ivec2 cell = ivec2(floor(tile + 0.5)) + ivec2(k % uN, k / uN);
  oA = oB = oC = oD = vec4(0.0);

  vec4 r = hash42(cell, uKind == 0 ? 201u : uKind == 1 ? 301u : uKind == 2 ? 401u : 501u);
  vec4 r2 = hash42(cell, uKind == 2 ? 411u : uKind == 3 ? 511u : 211u);
  vec2 wp = (vec2(cell) + (uKind == 0 ? 0.12 + 0.76 * r.xy : r.xy)) * uCell;
  float lod = max(uLod, finestLod(wp));
  vec4 t = terrainAt(wp, lod);
  vec2 clim = t.zw;
  Biome b = biomeAt(clim);
  float e = uKind == 0 ? 3.5 : 2.0;
  vec3 ground = normalize(vec3(t.x - terrainAt(wp + vec2(e, 0.0), lod).x, e, t.x - terrainAt(wp + vec2(0.0, e), lod).x));
  float steep = 1.0 - ground.y;
  vec4 grove = groveAt(wp);
  vec3 cut = cutStroke(wp);
  float cutFrom = cut.y > 0.0 ? cutReach(cut.x, cut.z) : 1000.0;
  float cover = clearing(wp);
  if ((uKind == 0 || uKind == 3) && r2.x >= cover) return;

  if (uKind == 0) {
    if (cutFrom < CUT_HALF + 2.5) return;
    // The grove's trees are placed by hand; its path and its view stay open.
    if (grove.x > 0.02 || grove.w > 0.2 || grove.y < 7.0) return;
    float pineShare = coniferShare(wp, t.x, clim, b);
    int species = r2.z < b.lagoon * 0.8 ? 2 : r2.z < b.lagoon * 0.8 + b.desert ? 3 : (r2.w < pineShare ? 0 : 1);
    float density = treeStands(wp, t, steep, b);
    // Broken stands ring the saddle above the bay. Leave the whole
    // approach sightline to the Hart and the downhill ride clear.
    if (uSeed == 42u && uBell.z > .5 && wp.y > 5510. && wp.y < 6010. && abs(wp.x - 1490.) < 175.) {
      float d = length(wp - vec2(1500.,5710.));
      float rim = smoothstep(54.,78.,d) * (1.-smoothstep(126.,183.,d));
      rim *= smoothstep(5740.,5775.,wp.y) + (1.-smoothstep(5740.,5775.,wp.y))*smoothstep(38.,98.,abs(wp.x-1500.));
      float patchy = smoothstep(-.52,.31,gnoise(wp / 39.)+.31*gnoise(wp/12.));
      float stand = rim * (1.-smoothstep(.12,.33,steep)) * (.05+.57*patchy);
      if (stand > density && r2.w < .63) species = 0;
      density = max(density,stand);
    }
    if (species == 3) density = max(density, b.desert * 0.06 * step(steep, 0.18) * step(4.0, t.x));
    // Where the canopy shuts the wood is tall: fewer stems, further apart, their crowns high over
    // clear boles, with room to ride between them. (Palms and desert scrub keep their own ways.)
    // Blossom country keeps its low spreading orchards.
    float shut = species < 2 ? smoothstep(0.42, 0.8, density) * (1.0 - 0.85 * b.blossom) : 0.0;
    if (r.z <= density && r.z > density * (1.0 - 0.4 * shut)) return;
    bool stray = false, boulder = false;
    if (r.z > density) {
      // Where no tree took: now and then a bush, or a rock shouldering through the turf.
      float extra = fract(r2.z * 31.7 + r.y * 11.3);
      float patchy = smoothstep(-0.15, 0.45, gnoise(wp / 74.0 + 13.0));
      stray = t.x > 3.0 && t.x < treeLine(clim.x) + 380.0 && steep < 0.33 && extra < 0.17 * patchy * (1.0 - b.frost * 0.7);
      boulder = !stray && t.x > 0.5 && steep > 0.07 && steep < 0.42 && extra > 1.0 - 0.034 * smoothstep(-0.1, 0.5, gnoise(wp / 108.0 + 29.0));
      if (!stray && !boulder) return;
      species = boulder ? 4 : 3;
    }
    float line = treeLine(clim.x);
    float scale = mix(mix(0.6, 0.94, shut), 1.32, r.w * r.w * 0.6 + r.w * 0.4) * (1.0 - 0.45 * smoothstep(line - 230.0, line + 40.0, t.x)) * mix(0.76, 1.0, smoothstep(0.1, 0.65, density));
    // A wood is all ages: a few old giants stand over the canopy and young growth fills under it.
    float age = fract(r.w * 53.7 + r2.y * 7.13);
    float old = smoothstep(0.90, 0.99, age) * smoothstep(0.25, 0.7, density);
    // Young growth keeps to the wood's edge and its gaps; under a shut canopy there is none.
    float young = (1.0 - smoothstep(0.0, 0.2, age)) * smoothstep(0.2, 0.6, density) * (1.0 - shut);
    scale *= (1.0 + (0.52 - 0.2 * shut) * old) * (1.0 - 0.45 * young) * (1.0 + 0.36 * shut);
    float mixk = r2.x;
    vec3 col;
    if (species == 0) col = mix(vec3(0.020, 0.062, 0.030), vec3(0.058, 0.108, 0.030), mixk);
    else if (species == 1) {
      col = mix(vec3(0.046, 0.118, 0.022), vec3(0.128, 0.176, 0.026), mixk * mixk);
      float hue = fract(r.x * 7.31 + gnoise(wp / 180.0) * 0.6);
      vec3 autumn = hue < 0.38 ? vec3(0.50, 0.115, 0.014) : hue < 0.72 ? vec3(0.66, 0.335, 0.020) : hue < 0.88 ? vec3(0.36, 0.045, 0.018) : vec3(0.22, 0.20, 0.025);
      col = mix(col, autumn, step(r.y, b.steppe));
      if (r2.z < b.blossom * 0.95 && r.x < 0.84) {
        species = 6;
        float flush = clamp(0.55 + 0.78 * gnoise(wp / 105.0) + (hue - 0.5) * 0.52, 0.0, 1.0);
        col = mix(vec3(0.61, 0.26, 0.38), vec3(0.89, 0.71, 0.73), flush);
      }
      col = mix(col, vec3(0.030, 0.118, 0.030), b.karst);
      // A wood is not one green: whole stands run cooler and deeper, others warm toward olive
      // and gold (the far canopy painted on the land takes the same turn; see shaders/terrain.js).
      float tinge = gnoise(wp / 230.0 + 91.0);
      if (species == 1) col *= mix(mix(vec3(1.0), vec3(0.74, 0.9, 0.98), smoothstep(0.08, 0.55, tinge)), vec3(1.24, 1.07, 0.66), smoothstep(0.08, 0.55, -tinge) * (1.0 - b.steppe));
      if (species == 1) {
        // Stands of a kind: oaks in the deep low woods, birches where the wood thins or climbs.
        float stand = gnoise(wp / 150.0 + 61.0) + (r2.w - 0.5) * 0.85 + (r.y - 0.5) * 0.5;
        float thin = 1.0 - smoothstep(0.25, 0.75, density);
        if (stand > 0.34 - 0.2 * b.karst && b.lagoon < 0.4) {
          species = 7;
          col = mix(col, col * vec3(0.72, 0.80, 0.86), 1.0 - b.steppe);
        } else if (stand < -0.3 + 0.34 * thin + 0.3 * b.frost) {
          species = 8;
          col = mix(col * vec3(1.5, 1.34, 1.15) + vec3(0.012, 0.022, 0.0), mix(col, vec3(0.74, 0.50, 0.03), 0.82), step(r.y, b.steppe));
        }
      }
    } else if (species == 2) col = mix(vec3(0.045, 0.155, 0.030), vec3(0.140, 0.220, 0.038), mixk);
    else col = mix(vec3(0.120, 0.135, 0.055), vec3(0.215, 0.165, 0.065), mixk);
    float snow = snowAt(t.x, clim, b);
    if (stray) {
      scale = 0.34 + 0.62 * r.w * r.w;
      col = meadowColor(b, gnoise(wp / 290.0), gnoise(wp / 53.0 + 3.0)) * mix(0.5, 0.85, r2.x);
      col = mix(col, vec3(0.70, 0.28, 0.40), b.blossom * step(r.x, 0.4));
    }
    // (A tree's roots meet the turf 0.35 up its own mesh, so a big tree is sunk by its size.)
    float sink = 0.35 * max(scale, 1.0);
    if (boulder) {
      scale = 0.45 + 2.1 * r.w * r.w * r.w;
      col = mix(vec3(0.135, 0.126, 0.116), vec3(0.27, 0.243, 0.207), r2.x);
      col = mix(col, vec3(0.40, 0.17, 0.08), b.desert);
      col = mix(col, vec3(0.36, 0.35, 0.32), b.karst);
      sink = 0.42 * scale;
    }
    float shelter = shelterAt(vec3(wp.x, t.x + 5.0, wp.y));
    float turn = r2.y * TAU, aspect = 0.88 + 0.28 * r2.x;
    if (species == 0) {
      float coastal = (1.0 - smoothstep(45.0, 230.0, t.x)) * (1.0 - max(b.blossom, b.steppe));
      float exposure = (1.0 - shelter) * max(coastal, b.frost * 0.76) *
        (0.71 + 0.29 * clamp(-dot(ground.xz, BREEZE) * 2.0, -1.0, 1.0));
      float age = fract(r.w * 37.71 + r2.y * 11.23);
      if (age < 0.105 * exposure) {
        species = 5;
        scale /= 1.0 + 0.36 * shut;
        turn = atan(BREEZE.y, BREEZE.x) + (r2.x - 0.5) * 1.25;
      } else if (age < 0.78 * exposure) {
        // A negative turn stores a wind-pruned crown; rotation is periodic.
        turn -= TAU;
      }
    } else if (species == 1) {
      scale *= 1.0 - 0.13 * b.steppe;
      aspect *= (1.0 + 0.30 * b.steppe) * (0.95 + 0.3 * r2.x);
    } else if (species == 7) {
      // Old oaks are the big trees of a wood; the young ones stand slimmer.
      scale *= 1.04 + 0.2 * old;
      // (Spread goes by the cell's own number, not by the height worked out above: what is
      // written to one sheet must not lean on sums made for another.)
      aspect *= 0.86 + 0.26 * r.w;
    } else if (species == 8) {
      scale *= 0.92 + 0.14 * r2.x;
      aspect = 0.9 + 0.3 * r.y;
    } else if (species == 6) {
      // Mature trees spread out over the bank while young ones grow upward.
      aspect *= mix(0.89, 1.30, smoothstep(0.55, 1.20, scale));
    }
    // (No tree outgrows a great oak: its bole would bar the way.)
    oA = vec4(wp.x, t.x - sink, wp.y, boulder ? scale : min(scale, 2.25));
    oB = vec4(col, float(species) + 1.0 + shelter * 0.49);
    // Snow below one; how far the canopy is shut over this tree in the whole twos above it.
    oC = vec4(turn, aspect, min(snow, 0.98) + 2.0 * floor(shut * 7.0 + 0.5), r.x);
    return;
  }

  float n1 = gnoise(wp / 290.0), n2 = gnoise(wp / 53.0 + 3.0);
  float line = treeLine(clim.x);
  float snowHeight = snowLine(clim.x) + n1 * 150.0;
  float shade = grove.x * (1.0 - grove.z);

  if (uKind == 2) {
    // Stones, ferns, flowers, mushrooms, fallen wood and bushes, by what the land is like.
    if (t.x < 0.35) return;
    float forest = treeStands(wp, t, steep, b) * cover;
    float beach = (1.0 - smoothstep(2.6, 6.2, t.x + n2 * 2.2)) * (1.0 - smoothstep(0.12, 0.3, steep));
    float grassy = (1.0 - smoothstep(0.3, 0.45, steep)) * (1.0 - smoothstep(line + 150.0, line + 450.0, t.x));
    float snow = snowAt(t.x, clim, b) * smoothstep(snowHeight - 60.0, snowHeight + 60.0, t.x + 90.0);
    float soft = (1.0 - beach) * grassy * (1.0 - snow * 0.8);
    float w0 = 0.035 + smoothstep(0.1, 0.4, steep) * 0.45 + beach * 0.16 + b.desert * 0.22 + b.frost * 0.2 + b.karst * 0.08;
    float w1 = (forest * 0.5 * (1.0 - b.desert) * (1.0 - b.frost * 0.8) * (1.0 - b.steppe * 0.5) + b.karst * 0.12 + b.lagoon * 0.05) * soft;
    float w2 = flowerPatch(wp, b) * 0.34 * (1.0 - forest * 0.7) * soft * smoothstep(3.0, 8.0, t.x);
    float w3 = smoothstep(0.3, 0.75, forest) * 0.08 * (1.0 - b.desert) * (1.0 - b.frost * 0.6) * soft;
    float w4 = forest * 0.04 * (1.0 - b.desert) * soft;
    float w5 = (0.03 + forest * 0.05) * soft * (1.0 - b.desert * 0.6) * smoothstep(3.0, 6.0, t.x);
    if (grove.y < 1.3) { w0 = 0.045; w1 = w2 = w3 = w4 = w5 = 0.0; }
    else if (grove.x > 0.0) {
      w0 = mix(w0, 0.06, grove.x);
      w1 = mix(w1, 0.46 * (1.0 - 0.8 * grove.z) + 0.2 * (1.0 - smoothstep(1.8, 4.5, grove.y)) * (1.0 - grove.z), grove.x);
      w2 = mix(w2, 0.2 * grove.z + 0.015, grove.x);
      w3 = mix(w3, 0.06 * shade, grove.x);
      w4 = mix(w4, 0.006 * shade, grove.x);
      w5 = mix(w5, 0.012, grove.x);
    }
    if (grove.w > 0.25) { w4 = 0.0; w5 = 0.0; w1 *= 0.35; }
    float pick = r.z;
    int species = pick < w0 ? 0 : pick < w0 + w1 ? 1 : pick < w0 + w1 + w2 ? 2 : pick < w0 + w1 + w2 + w3 ? 3 : pick < w0 + w1 + w2 + w3 + w4 ? 4 : pick < w0 + w1 + w2 + w3 + w4 + w5 ? 5 : -1;
    bool floorRubble = false;
    if (cutFrom < CUT_HALF + 0.9) {
      if (cutFrom > CUT_HALF - 0.8 || r.z > 0.4) return;
      species = 0;
      floorRubble = true;
    } else if (species == 0 && cutFrom < CUT_HALF + 7.0) return;
    if (species < 0) return;
    vec3 col;
    float scale = 1.0, sink = 0.0;
    if (species == 0) {
      col = mix(vec3(0.16, 0.15, 0.136), vec3(0.33, 0.30, 0.262), r2.x);
      col = mix(col, vec3(0.50, 0.25, 0.12), b.desert);
      col = mix(col, vec3(0.50, 0.47, 0.42), max(b.karst, beach * b.lagoon));
      col = mix(col, vec3(0.13, 0.14, 0.16), b.frost * 0.6);
      scale = mix(0.55, 1.7, r.w * r.w) * (grove.y < 1.3 ? 0.55 : 1.0);
      if (floorRubble) { col *= vec3(0.62, 0.56, 0.47); scale = mix(0.3, 0.75, r.w * r.w); }
      sink = 0.04 * scale;
    } else if (species == 1) {
      col = mix(vec3(0.045, 0.122, 0.020), vec3(0.128, 0.215, 0.030), r2.x);
      col = mix(col, vec3(0.36, 0.15, 0.035), b.steppe * 0.85);
      scale = mix(0.7, 1.35, r.w) * (1.0 + 0.18 * shade) * (grove.y < 2.4 ? 0.7 : 1.0);
    } else if (species == 2) {
      float k2 = r2.x;
      col = k2 < 0.25 ? vec3(0.86, 0.85, 0.80) : k2 < 0.45 ? vec3(0.85, 0.62, 0.05) : k2 < 0.6 ? vec3(0.38, 0.18, 0.70) : flowerColor(wp, b) * 1.08;
      col = mix(col, vec3(0.78, 0.07, 0.04), b.steppe * step(0.5, k2));
      scale = mix(0.8, 1.25, r.w);
    } else if (species == 3) {
      col = r2.x < 0.3 ? vec3(0.50, 0.06, 0.03) : r2.x < 0.75 ? vec3(0.30, 0.17, 0.08) : vec3(0.42, 0.34, 0.24);
      scale = mix(0.7, 1.5, r.w);
    } else if (species == 4) {
      col = mix(vec3(0.082, 0.052, 0.030), vec3(0.160, 0.105, 0.058), r2.x);
      scale = mix(0.75, 1.25, r.w);
      sink = 0.05;
    } else {
      col = meadowColor(b, n1, n2) * mix(0.55, 0.9, r2.x);
      col = mix(col, vec3(0.75, 0.32, 0.45), b.blossom * step(r.x, 0.5));
      col = mix(col, vec3(0.42, 0.14, 0.03), b.steppe * step(r.x, 0.6));
      scale = mix(0.75, 1.6, r.w);
    }
    float shelter = shelterAt(vec3(wp.x, t.x + 0.5, wp.y));
    oA = vec4(wp.x, t.x - cutDrop(wp) - sink, wp.y, scale);
    oB = vec4(col, float(species) + 1.0 + shelter * 0.49);
    oC = vec4(r2.y * TAU, 0.85 + 0.3 * r2.z, snow, r.x);
    return;
  }

  if (uKind == 3) {
    // The understory: thickets and saplings where the wood lets light in, bracken along its edge
    // and across its floor, and heath in flower out on the open hill.
    if (t.x < 2.5 || cutFrom < CUT_HALF + 3.0 || grove.x > 0.02 || grove.w > 0.2 || grove.y < 7.0) return;
    float forest = treeStands(wp, t, steep, b);
    float grassy = (1.0 - smoothstep(0.3, 0.45, steep)) * (1.0 - smoothstep(line - 60.0, line + 260.0, t.x)) * smoothstep(3.0, 7.0, t.x + n2 * 2.0);
    float snow = snowAt(t.x, clim, b) * smoothstep(snowHeight - 60.0, snowHeight + 60.0, t.x + 90.0);
    float live = grassy * (1.0 - snow * 0.85) * (1.0 - b.desert * 0.9) * (1.0 - b.frost * 0.7);
    if (live < 0.02) return;
    float edge = smoothstep(0.02, 0.22, forest) * (1.0 - smoothstep(0.45, 0.85, forest));
    float inside = smoothstep(0.3, 0.7, forest);
    float heath = smoothstep(0.1, 0.55, gnoise(wp / 47.0 + 83.0) + gnoise(wp / 13.0 + 7.0) * 0.35) * (1.0 - smoothstep(0.0, 0.3, forest));
    float bloomy = flowerPatch(wp + 31.0, b);
    // Thickets and saplings want light: they crowd the wood's edge and its gaps. Under a shut
    // canopy the floor is bracken, low enough to ride through and to see across.
    float deep = smoothstep(0.42, 0.8, forest);
    float w0 = (edge * 0.34 + inside * 0.10 * (1.0 - 0.85 * deep) + heath * 0.05) * live;
    float w1 = (edge * 0.16 + inside * 0.16 * (1.0 - 0.9 * deep)) * live * (1.0 - b.steppe * 0.4);
    float w2 = (edge * 0.30 + inside * (0.26 + 0.16 * deep) + heath * 0.10) * live * (1.0 - b.steppe * 0.5);
    float w3 = (heath * (0.16 + 0.3 * bloomy) + edge * 0.08 + bloomy * 0.05 * (1.0 - inside)) * live;
    float pick = r.z;
    int species = pick < w0 ? 0 : pick < w0 + w1 ? 1 : pick < w0 + w1 + w2 ? 2 : pick < w0 + w1 + w2 + w3 ? 3 : -1;
    if (species < 0) return;
    vec3 leaf = mix(vec3(0.040, 0.112, 0.022), vec3(0.120, 0.180, 0.030), r2.x);
    leaf = mix(leaf, meadowColor(b, n1, n2) * 0.8, 0.3);
    leaf = mix(leaf, mix(vec3(0.52, 0.14, 0.02), vec3(0.66, 0.36, 0.03), r2.z), b.steppe * step(r.y, 0.7));
    vec3 col = leaf;
    float scale = 1.0;
    if (species == 0) scale = mix(0.7, 1.4, r.w * r.w) * (1.0 + 0.2 * edge);
    else if (species == 1) {
      scale = mix(0.6, 1.5, r.w);
      col = leaf * vec3(1.15, 1.12, 1.0);
    } else if (species == 2) {
      scale = mix(0.65, 1.3, r.w);
      col = mix(vec3(0.050, 0.130, 0.022), vec3(0.135, 0.215, 0.032), r2.x);
      col = mix(col, vec3(0.40, 0.17, 0.035), b.steppe * 0.85);
    } else {
      // What is in flower goes by the stand: gorse, heather or dog rose.
      float k = gnoise(wp / 120.0 + 17.0) + (r2.y - 0.5) * 0.5;
      col = k > 0.18 ? vec3(0.86, 0.62, 0.03) : k < -0.2 ? vec3(0.50, 0.16, 0.46) : vec3(0.84, 0.36, 0.48);
      col = mix(col, vec3(0.90, 0.42, 0.55), b.blossom * 0.8);
      col = mix(col, r2.x > 0.5 ? vec3(0.70, 0.10, 0.03) : vec3(0.84, 0.42, 0.03), b.steppe);
      scale = mix(0.6, 1.4, r.w);
    }
    float shelter = shelterAt(vec3(wp.x, t.x + 1.0, wp.y));
    oA = vec4(wp.x, t.x - cutDrop(wp) - 0.06 * scale, wp.y, scale);
    oB = vec4(col, float(species) + 1.0 + shelter * 0.49);
    oC = vec4(r2.y * TAU, 0.85 + 0.35 * r2.z, snow, r.x);
    return;
  }

  float density = (1.0 - smoothstep(0.27, 0.5, steep + n2 * 0.06)) * smoothstep(3.0, 5.5, t.x + n2 * 2.0)
                * (1.0 - b.desert * 0.9) * (1.0 - b.frost * 0.75) * (1.0 - smoothstep(line, line + 330.0, t.x))
                * (1.0 - smoothstep(snowHeight - 60.0, snowHeight + 40.0, t.x));
  // Under the grove the sward thins to moss; the path is bare, its edges worn.
  density *= (1.0 - 0.68 * shade) * smoothstep(1.05, 2.1, grove.y);
  // cutGrass(wp), with the stroke this pass already found.
  float thin = min(cut.y > 0.0 ? mix(1.0, smoothstep(CUT_HALF + 0.45, CUT_HALF + 2.2, cutFrom), cut.y) : 1.0, cutHerd(wp));
  float stand = meadowStand(wp, t.x, n2);
  density *= mix(0.51, 0.98, stand);
  if (r.z > density * thin) return;
  bool fine = uCell < 0.8, tussock = uCell > 2.0;
  float wood = treeStands(wp, t, steep, b) * cover;
  // Under a closed canopy the far tussocks are never seen from above.
  if (tussock && r.x < wood * 0.85) return;
  // Thick in their patches, and a scatter of them through every meadow.
  float flowers = max(flowerPatch(wp, b) * smoothstep(3.0, 8.0, t.x) * (fine ? 1.0 : 1.5) + 0.05 * (1.0 - b.desert) * (1.0 - b.frost), grove.z * smoothstep(0.0, 0.5, gnoise(wp / 3.0 + 4.0)) * 0.5) * (fine ? 0.5 : 1.0);
  // Mostly ankle to knee; lusher in patches, short on dry or high ground.
  float lush = smoothstep(-0.35, 0.45, gnoise(wp / 19.0)) * 0.7 + smoothstep(-0.2, 0.6, gnoise(wp / 5.0 + 9.0)) * 0.3;
  float tall = mix(0.55, 1.2, r.w) * (0.71 + 0.45 * lush + 0.35 * stand) * (1.0 - b.desert * 0.35) * (1.0 - b.steppe * 0.2) * (1.0 - 0.4 * smoothstep(line - 200.0, line + 200.0, t.x));
  tall *= (1.0 - 0.3 * shade) * (1.0 - 0.34 * grove.z) * mix(0.5, 1.0, smoothstep(1.2, 3.2, grove.y)) * (1.0 - 0.34 * smoothstep(0.2, 0.42, steep));
  vec3 base = standColor(meadowColor(b, n1, n2), stand, b) * (0.89 + 0.22 * r.y);
  // In the wood the sward is darker and greener: less straw, more moss.
  base = mix(base, base * vec3(0.46, 0.66, 0.46), wood);
  base = mix(base, base * vec3(0.7, 0.92, 0.72), shade);
  if (cut.y > 0.0) {
    // Short at the lip; and round about, heath and sedge among the straw.
    tall *= mix(0.35, 1.0, thin);
    float about = cut.y * (1.0 - smoothstep(CUT_HALF + 5.0, CUT_HALF + 12.0, cutFrom));
    float heath = smoothstep(-0.05, 0.4, gnoise(wp / 4.3 + 21.0) + gnoise(wp / 1.3) * 0.3);
    float sedge = smoothstep(0.05, 0.45, gnoise(wp / 6.7 + 47.0)) * (1.0 - heath);
    base = mix(base, vec3(0.125, 0.068, 0.062) * (0.8 + 0.5 * r.y), heath * about * 0.85);
    base = mix(base, vec3(0.072, 0.125, 0.046) * (0.8 + 0.5 * r.y), sedge * about * 0.85);
    tall *= 1.0 - 0.35 * heath * about + 0.3 * sedge * about;
  }
  float shelter = shelterAt(vec3(wp.x, t.x + 0.45, wp.y));
  oA = vec4(wp.x, t.x - cutDrop(wp) - 0.04, wp.y, tall);
  oB = vec4(base, 1.0 + shelter * 0.49);
  // A tussock stands for a few square metres, so where anything is in flower it carries some.
  oC = vec4(ground.x, ground.z, r.x * 91.0, fract(r.y * 13.7) <= flowers * (tussock ? 1.7 : 1.0) ? 1.0 : 0.0);
  oD = vec4(flowerColor(wp + r.xy * 9.0, b) * 1.08, mix(0.006, 0.033, stand) * (1.0 - b.karst) * (1.0 - 0.8 * wood));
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

// Everything both the lit and the shadow passes need to stand a plant where it stands.
const PLACING = `
${PROJECT_GLSL}
${GUST_GLSL}
uniform float uTime, uOuter, uInner;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aExtra;    // shade, material
layout(location = 3) in vec4 aA;
layout(location = 4) in vec4 aB;
layout(location = 5) in vec4 aC;
layout(location = 6) in vec4 aD;
layout(location = 7) in vec2 aUv;
void skip() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
// Foliage burns away; bark, stone and wood char.
bool softMat(int m) { return m != 0 && m != 6 && m != 13 && m != 14 && m != 15; }
// The wind this plant feels: the gust passing over it, less whatever shelters it.
float plantLee() { return clamp(fract(aB.w) * 2.04, 0.0, 1.0); }
// A material number over 32 marks a low bough (LOW in render/plant-meshes.js).
int matOf() { int m = int(aExtra.y + 0.5); return m >= 32 ? m - 32 : m; }
bool lowBough() { return aExtra.y > 31.5; }
`;

const TREE_PLACE = `
uniform float uGroup;     // 0 trees, 1 things at your feet, 2 the understory
uniform float uBlend;     // inner hand-over width
uniform float uBlendOut;  // outer hand-over width
struct Placed { vec3 world, p, n; vec2 scorch; float burnt, gust, fade; };
// How far the canopy is shut over a tree, and the snow on it: one number in its record.
float shutOver() { return uGroup < 0.5 ? floor(aC.z * 0.5) / 7.0 : 0.0; }
float snowOn() { return uGroup < 0.5 ? fract(aC.z) : aC.z; }
bool place(out Placed o) {
  vec2 wp = aA.xz;
  int mat = matOf();
  bool soft = softMat(mat);
  float jitter = fract(aC.w * 17.3);
  // A tree in a closed wood has shed its low boughs: each tree whole, never half.
  if (uGroup < 0.5 && lowBough() && shutOver() > 0.3 + 0.4 * fract(aC.w * 7.7)) return false;
  float fade = 1.0;
  float distXZ = distance(wp, uCamPos.xz);
  if (uGroup > 0.5) {
    float d = distance(vec3(wp.x, aA.y, wp.y), uCamPos);
    fade = 1.0 - smoothstep(uOuter * 0.72, uOuter, d + jitter * 4.0);
    if (fade < 0.015) return false;
  } else {
    // Smooth overlapping screen-door crossfade between adjacent tree rings (negative = complementary incoming side).
    float bin = max(uBlend, 1.0);
    float bout = max(uBlendOut > 0.5 ? uBlendOut : bin, 1.0);
    // Each tree crosses in under a third of the band, at its own place in it: at any moment few
    // trees are half one ring and half the next, so the screen of dots is seldom there to see.
    // (The impostors hand over by the same sums: shaders/impostors.js.)
    float fadeIn = uInner > 1.0 ? smoothstep(uInner - bin * 0.15, uInner + bin * 0.15, distXZ + (jitter - 0.5) * bin * 0.7) : 1.0;
    float fadeOut = 1.0 - smoothstep(uOuter - bout * 0.15, uOuter + bout * 0.15, distXZ + (jitter - 0.5) * bout * 0.7);
    float f = fadeIn * fadeOut;
    if (f < 0.015) return false;
    fade = fadeIn < fadeOut ? -f : f;
  }
  o.scorch = scorchAt(wp);
  o.burnt = smoothstep(0.2, 0.7, o.scorch.x + (jitter - 0.5) * 0.25);
  if (soft && o.burnt > 0.55) return false;
  int species = int(aB.w) - 1;
  float turn = aC.x;
  mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  vec3 p = aPos, n = aNormal;
  p.xz = spin * p.xz; n.xz = spin * n.xz;
  if (uGroup < 0.5 && species == 0 && turn < 0.0) {
    // Salt and wind shorten the upwind boughs and train the leader to leeward.
    // Shape the normals with the crown, in both colour and shadow passes.
    float h = max(p.y - 0.55, 0.0), across = dot(p.xz, BREEZE);
    if (across < 0.0) n.xz += BREEZE * (0.54 * dot(n.xz, BREEZE));
    n.y = (n.y - 0.067 * h * dot(n.xz, BREEZE)) / 0.87;
    p.xz += BREEZE * (0.0335 * h * h - 0.35 * min(across, 0.0));
    p.y *= 0.87;
  }
  // Keep full physical scale while fading clutter via IGN screen-door dither (no balloon-shrinking).
  p *= aA.w * vec3(aC.y, 1.0, aC.y);
  // A thicket the eye is all but inside draws down into the ground, whole and in its own shape:
  // it never fills the view with one lump, and nothing of it is left half there.
  if (uGroup > 1.5) {
    float eye = distance(vec3(wp.x, aA.y + 0.8, wp.y), uCamPos);
    p *= smoothstep(1.5, 4.4 + 1.2 * jitter, eye);
    // The skin under a bush's leaves is its shade, for a way off. Close to, it draws in under
    // the sprays, which are what the eye should meet.
    if (mat == 1) p *= mix(vec3(0.6, 0.72, 0.6), vec3(1.0), smoothstep(5.0, 16.0, eye));
  }
  // Align fallen logs and stones flush with the local ground slope.
  if (uGroup > 0.5 && uGroup < 1.5 && (species == 4 || species == 0)) {
    float glod = finestLod(wp);
    float h0 = terrainAt(wp, glod).x;
    float hx = terrainAt(wp + vec2(1.2, 0.0), glod).x;
    float hz = terrainAt(wp + vec2(0.0, 1.2), glod).x;
    vec3 gn = normalize(vec3(h0 - hx, 1.2, h0 - hz));
    p.y -= dot(p.xz, gn.xz) / max(gn.y, 0.35);
    n = normalize(n + vec3(gn.x, 0.0, gn.z) * 0.45);
  }
  float storm = 1.0 + uStorm * 2.4;
  float lee = plantLee();
  float gust = gustAt(wp, uTime) * (1.0 - lee);
  float calm = 1.0 - 0.75 * lee;
  float phase = uTime * (1.35 + uStorm * 0.9) + wp.x * 0.047 + wp.y * 0.031 + aC.w * 2.1;
  float sway = (sin(phase) + 0.45 * sin(uTime * 2.8 + aC.w * 17.0)) * storm * calm;
  bool card = mat == 3 || mat == 4 || mat == 5 || mat == 8;
  if (uGroup < 0.5) {
    float k = species == 2 ? 0.0042 : species == 4 ? 0.0 : species == 3 ? 0.004 : 0.0019;
    // The steady lean of the breeze, and the shove of a passing front that the tree rocks back from.
    float push = gust * (2.5 + 1.1 * sin(uTime * 3.1 + aC.w * 23.0)) + uStorm * 1.2;
    vec2 bend = BREEZE * (sway * 0.6 + 0.4 * calm + push) * p.y * abs(p.y) * k;
    p.xz += bend;
    // Arc-length preservation: horizontal bend arcs the crown slightly downward instead of stretching.
    p.y -= dot(bend, bend) / max(2.0 * abs(p.y) + 1.0, 2.0);
    if (soft && species != 4) {
      float reach = min(length(aPos.xz) * 0.35, 1.0);
      p.y += gust * sin(uTime * 5.3 + aPos.x * 1.7 + aPos.z * 1.3 + aC.w * 9.0) * 0.09 * reach;
      p.xz += BREEZE * gust * 0.13 * reach;
    }
  } else if (soft) {
    vec2 cBend = BREEZE * (sway * 0.55 + 0.35 * calm + gust * (2.1 + 0.9 * sin(uTime * 4.7 + aC.w * 31.0))) * p.y * 0.085;
    p.xz += cBend;
    p.y = max(p.y * (1.0 - gust * 0.08) - dot(cBend, cBend) / max(2.0 * abs(p.y) + 0.25, 0.35), 0.0);
  }
  // Leaves flutter, harder in a gust or a gale.
  if (card) {
    float amount = (0.02 * (0.35 + 0.65 * calm) + 0.065 * gust + 0.03 * uStorm) * min(abs(aPos.y) * 0.25 + (uGroup > 0.5 ? 0.35 : 0.0), 1.0) * (1.0 + uStorm);
    float quick = uTime * 6.1 + gust * 2.0 * sin(uTime * 2.0);
    p += vec3(sin(quick + aPos.x * 3.1 + aC.w * 40.0), sin(quick * 1.2 + aPos.y * 2.7 + aC.w * 13.0), cos(quick * 0.87 + aPos.z * 3.3)) * amount;
  }
  vec3 world = aA.xyz + p;
  if (uGroup < 0.5) world.y -= smoothstep(500.0, 2400.0, distXZ) * 0.65;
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
  // The grove's roots lie along the ground itself.
  if (species == 7 && uGroup > 0.5 && uGroup < 1.5) world.y = terrainAt(world.xz, finestLod(world.xz)).x + p.y;
  o.world = world;
  o.p = p;
  o.n = n;
  o.gust = gust;
  o.fade = fade;
  return true;
}`;

export const TREE_VS = `
${SHARED}
${PLACING}
${TREE_PLACE}
uniform float uPixelLit;  // 1 when the shadow maps are read per pixel instead
uniform float uClear;     // 1: leaves against the eye, or hiding the traveller, give way
flat out float vCulled;
flat out float vFade;
out vec3 vRel;
out vec3 vNormal;
out vec3 vColor;
out vec3 vLight;          // light past hills and cloud, sky visibility, shade
out float vLeaf;
out vec3 vFoliage;        // a point fixed in the plant, for grain
out float vMat;
out vec2 vUv;
out vec3 vEmit;
out float vRise;          // metres above the plant's foot
void main() {
  Placed o;
  if (!place(o)) { skip(); return; }
  vec2 wp = aA.xz;
  int mat = matOf();
  bool soft = softMat(mat);
  int species = int(aB.w) - 1;
  vec3 col = aB.rgb;
  float tone = 0.8 + 0.4 * fract(aC.w * 7.1);
  if (mat == 0) col = uGroup > 0.5 ? vec3(0.085, 0.058, 0.038) : (species == 0 ? vec3(0.112, 0.064, 0.040) : species == 2 ? vec3(0.21, 0.18, 0.13) : species == 7 ? vec3(0.094, 0.078, 0.062) : vec3(0.108, 0.086, 0.064)) * tone;
  else if (mat == 15) col = aB.rgb;
  else if (mat == 13) col = uGroup > 0.5 ? vec3(0.50, 0.46, 0.38) : (species == 8 ? vec3(0.60, 0.58, 0.52) : vec3(0.30, 0.26, 0.20)) * tone;
  else if (mat == 14) col = vec3(0.27, 0.17, 0.082);
  else if (mat == 10) col = vec3(0.09, 0.17, 0.035);
  else if (mat == 9) col = vec3(0.06, 0.14, 0.03);
  else if (mat == 12) col = dot(aB.rgb, vec3(0.3, 0.6, 0.1)) > 0.45 || aB.b > aB.r ? vec3(0.80, 0.52, 0.04) : vec3(0.06, 0.04, 0.02);
  else if (mat == 1 && uGroup > 0.5 && uGroup < 1.5 && species == 4) col = vec3(0.07, 0.15, 0.025);
  else if (uGroup > 1.5 && species == 3 && (mat == 1 || mat == 3)) {
    // A bush in flower is leaf up close; from across the hill its bloom tints the whole of it.
    vec3 leaf = mix(vec3(0.040, 0.105, 0.022), vec3(0.085, 0.150, 0.028), fract(aC.w * 5.3));
    float far = smoothstep(18.0, 80.0, distance(aA.xyz, uCamPos)) * smoothstep(0.35, 0.8, aExtra.x) * smoothstep(-0.1, 0.5, aNormal.y);
    col = mix(leaf, aB.rgb, 0.62 * far);
  }
  if (uGroup > 1.5 && mat == 1) col *= mix(0.55, 1.0, smoothstep(5.0, 16.0, distance(aA.xyz, uCamPos)));
  // Leaves turned over by a gust show their pale sides, a spray at a time.
  if (mat == 3 || mat == 4 || mat == 5 || mat == 8 || (mat == 1 && soft)) {
    float turned = fract(floor(aUv.x) * 0.381 + aC.w * 13.0 + floor(aPos.y * 1.7) * 0.27);
    col = mix(col, col * vec3(1.5, 1.52, 1.45) + vec3(0.028, 0.04, 0.018), smoothstep(0.1, 0.8, o.gust) * (mat == 1 ? 0.35 : 0.25 + 0.6 * step(0.45, turned)));
    // Every crown its own shade, and young growth brighter toward the top.
    col *= 0.9 + 0.22 * fract(aC.w * 31.7 + floor(aUv.x) * 0.13);
    if (uGroup < 0.5 && species == 6) {
      // Early leaves and dark spent flowers show between bright clusters.
      float bloom = smoothstep(0.30, 0.82, aExtra.x + 0.11 * sin(dot(aPos, vec3(1.7, 0.4, 2.1))));
      col = mix(vec3(0.19, 0.105, 0.12), col, 0.41 + 0.59 * bloom);
    }
  }
  // Snow on whatever faces up.
  col = mix(col, vec3(0.78, 0.84, 0.92), snowOn() * smoothstep(0.15, 0.75, aNormal.y + aExtra.x * 0.4 - 0.2) * (mat == 0 ? 0.5 : 1.0));
  // Fire: char, and embers glowing in the bark while it burns.
  col = mix(col, vec3(0.018, 0.016, 0.015), o.burnt * (mat == 6 ? 0.6 : 1.0));
  float ember = o.scorch.y * step(0.86, fract(aPos.y * 3.7 + aPos.x * 5.1 + aC.w * 11.0)) * (0.6 + 0.4 * sin(uTime * 7.0 + aPos.y * 5.0 + aC.w * 20.0));
  vEmit = vec3(2.6, 0.7, 0.12) * ember * step(0.5, o.burnt) * (mat == 0 || mat == 14 ? 1.0 : 0.0) * (1.0 - smoothstep(1.0, 6.0, aPos.y)) * 0.18;
  // Where things meet the ground the sky is half hidden.
  float rise = o.p.y;
  float contact = 1.0;
  if (uGroup < 0.5) {
    if (mat == 0 || mat == 13) contact = 0.42 + 0.58 * smoothstep(0.1, 1.5, rise);
    else if (mat == 6) contact = 0.45 + 0.55 * smoothstep(0.1, 0.9, aPos.y);
    // Under a shut canopy the sky reaches the crowns and little below them: boles stand dark
    // against the lit leaves overhead, which is what gives a wood its depth.
    if (species != 4) contact *= mix(1.0, 0.34 + 0.66 * smoothstep(1.2, 5.2, aPos.y), shutOver());
  } else if (species == 7 && uGroup < 1.5) contact = 0.5 + 0.5 * smoothstep(-0.03, 0.22, rise);
  else if (mat != 15) contact = 0.5 + 0.5 * smoothstep(0.0, mat == 6 ? 0.22 : 0.34, rise);
  vec2 sh = shadeAt(wp);
  float lit = horizonLight(o.world.y, aA.y, sh.r) * cloudShadow(o.world);
  if (uPixelLit < 0.5) lit *= birdShadow(o.world);
  vLight = vec3(lit, sh.g * contact, aExtra.x);
  vColor = col;
  vNormal = o.n;
  vLeaf = soft ? 1.0 : 0.0;
  vMat = float(mat);
  // (A birch's bark is told from other pale wood by where its turn round the stem starts.)
  vUv = uGroup < 0.5 && species == 8 && mat == 13 ? aUv + vec2(8.0, 0.0) : aUv;
  vFoliage = aPos * aA.w + aC.w * 37.0;
  vRise = rise;
  vRel = o.world - uCamPos;
  // Leaves right against the eye, or between the eye and the traveller, stand aside a whole
  // spray at a time (each spray has its own number), so nothing is left half there.
  vCulled = 0.0;
  vFade = o.fade;
  // A bole the eye is pressed against, or one standing between the eye and the traveller, gives
  // way whole, with its boughs and roots: never a wall of bark across a third of the picture.
  if (uClear > 0.5 && uGroup < 0.5 && species != 4 && (mat == 0 || mat == 13)) {
    float girth = (species == 7 ? 0.62 : species == 8 ? 0.2 : 0.46) * aA.w * aC.y;
    vec2 eye = uCamPos.xz, to = uBirdPos.xz - eye;
    float L = length(to);
    float along = L < 24.0 && uBirdShade < 0.5 ? clamp(dot(wp - eye, to) / max(L * L, 1e-4), 0.0, 0.85) : 0.0;
    // There or gone, never between: a bole half dissolved is a ghost of one. Beside the eye it
    // needs two strides of room; along the line to the traveller, only to be off it.
    vFade *= step(mix(2.0, 0.35, smoothstep(0.0, 0.3, along)), distance(wp, eye + to * along) - girth);
  }
  if (uClear > 0.5 && soft) {
    float d = length(vRel);
    float keep = smoothstep(0.9, 2.9, d);
    vec3 to = uBirdPos + vec3(0.0, 1.15, 0.0) - uCamPos;
    float L = length(to);
    if (L < 24.0 && uBirdShade < 0.5) {
      float along = dot(vRel, to) / L;
      float aside = length(vRel - to * (along / L));
      keep *= 1.0 - smoothstep(L - 0.3, L - 1.6, along) * (1.0 - smoothstep(0.7, 1.45 + 0.9 * (1.0 - along / L), aside));
    }
    float own = fract(sin(floor(aUv.x) * 12.9898 + aC.w * 78.233 + float(mat) * 3.7) * 43758.5453);
    vCulled = step(keep, own * 0.9 + 0.05);
  }
  // Two marks the undergrowth, which is pressed aside at the eye and never dissolved there.
  if (uGroup > 0.5 && vCulled < 0.5) vCulled = 2.0;
  gl_Position = project(vRel);
}`;

// The same plants seen from the sun: positions and cut-outs only.
export const TREE_DEPTH_VS = `
${SHARED}
${PLACING}
${TREE_PLACE}
out vec2 vUv;
out float vMat;
out vec3 vFoliage;
void main() {
  Placed o;
  if (!place(o) || abs(o.fade) < 0.45) { skip(); return; }
  vUv = aUv;
  vMat = float(matOf());
  vFoliage = aPos * aA.w + aC.w * 37.0;
  gl_Position = project(o.world - uCamPos);
}`;

export const GRASS_VS = `
${SHARED}
${PLACING}
uniform float uFine;      // 1 for the dense ring at your feet
uniform float uNight;
uniform float uGrassDensity;
flat out float vCulled;
flat out float vFade;
out vec3 vRel;
out vec3 vNormal;
out vec3 vColor;
out vec3 vLight;
out float vLeaf;
out vec3 vFoliage;
out float vMat;
out vec2 vUv;
out vec3 vEmit;
out float vRise;
void main() {
  vec2 wp = aA.xz;
  float d = distance(vec3(wp.x, aA.y, wp.y), uCamPos);
  float j = fract(aC.z * 3.7);
  bool tussock = uOuter > 150.0;
  float fade = 1.0 - smoothstep(uOuter * (uFine > 0.5 ? 0.68 : tussock ? 0.62 : 0.56), uOuter, d + j * (uFine > 0.5 ? 1.8 : tussock ? 30.0 : 7.0));
  if (uInner > 0.5) fade *= smoothstep(uInner, uInner * 1.5 + 5.0, d + j * (tussock ? 8.0 : 2.0));
  int mat = int(aExtra.y + 0.5);
  bool bloom = mat >= 100;
  if (bloom) mat -= 100;
  vec2 sc = scorchAt(wp);
  float burnt = sc.x + (j - 0.5) * 0.3;
  // Only some clumps have gone to seed.
  bool seed = mat == 11 || (mat == 10 && !bloom);
  if (fade < 0.04 || (bloom && aC.w < 0.5) || burnt > 0.5 || (seed && fract(aC.z * 5.31) > 0.3) || (uFine < 0.5 && fract(aC.z * 7.13) > uGrassDensity)) { skip(); return; }
  float tall = aA.w * fade;
  float turn = aC.z;
  mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  vec3 p = aPos;
  p.xz = spin * p.xz;
  vec3 n = aNormal; n.xz = spin * n.xz;
  float up = clamp(aPos.y / 0.5, 0.0, 1.4);
  p.y *= tall;
  float lee = plantLee();
  float gust = gustAt(wp, uTime) * (1.0 - lee);
  float calm = 1.0 - 0.82 * lee;
  float storm = 1.0 + uStorm * 2.0;
  vec2 side = vec2(-BREEZE.y, BREEZE.x);
  // The steady breeze runs through in small quick waves; a gust front lays the blades over,
  // they shiver while it passes, and spring back as it trails away.
  float phase = dot(wp, BREEZE) * 0.85 - uTime * (2.7 + uStorm * 3.0) + aC.z + dot(wp, side) * 0.07;
  float ripple = sin(phase) * 0.62 + sin(phase * 2.17 + aC.z * 3.0 + dot(wp, side) * 0.43) * 0.38;
  float lean = (0.12 + 0.1 * ripple) * calm * storm + uStorm * 0.34;
  lean += gust * (1.02 + 0.17 * sin(uTime * 9.0 + aC.z * 11.0));
  vec2 bend = BREEZE * lean + side * sin(uTime * 3.7 + aC.z * 7.0) * (0.03 * calm + gust * 0.13);
  // The traveller parts the grass: widely when flying low, a step's width on foot.
  vec2 away = wp - uBirdPos.xz;
  float above = uBirdPos.y - aA.y;
  float reach = mix(0.55, 46.0, smoothstep(1.8, 8.0, above));
  float pass = exp(-dot(away, away) / reach) * (1.0 - smoothstep(3.0, 17.0, above));
  bend += normalize(away + vec2(0.001)) * pass * 1.3;
  vec2 gBend = bend * up * up * tall * 0.46;
  p.xz += gBend;
  float arcDrop = clamp(dot(gBend, gBend) / max(2.0 * tall + 0.15, 0.25), 0.0, tall * 0.55);
  p.y = max(p.y * (1.0 - clamp(pass * 0.45 + gust * 0.24 + (0.03 * ripple * calm + 0.03) * storm, 0.0, 0.64) * min(up, 1.0)) - arcDrop, 0.01);
  p.y -= dot(p.xz, aC.xy) / sqrt(max(0.15, 1.0 - dot(aC.xy, aC.xy)));
  vec3 world = aA.xyz + p;
  float blade = aUv.x;
  float shade = aExtra.x;
  vec3 col = aB.rgb * mix(0.6, 1.66, shade) * (0.84 + 0.32 * fract(blade * 7.31));
  // A few blades gone to straw, a few fresher.
  col = mix(col, col * vec3(1.6, 1.3, 0.55) + vec3(0.035, 0.028, 0.0), step(0.84, blade) * 0.85);
  col = mix(col, col * vec3(0.85, 1.15, 0.8), step(blade, 0.12));
  col += vec3(2.1, 1.65, 0.17) * aD.w * shade * shade;
  if (mat == 10) col = bloom ? vec3(0.08, 0.16, 0.03) : mix(aB.rgb * 1.3, vec3(0.20, 0.18, 0.08), 0.6);
  else if (mat == 11) col = mix(vec3(0.20, 0.17, 0.085), aB.rgb * 1.6, 0.35) * (0.8 + 0.4 * fract(aC.z));
  else if (mat == 2) col = aD.rgb;
  // Laid over, the blades flash pale all together: the front you see coming across the meadow.
  if (mat != 2) col = mix(col, col * vec3(1.55, 1.58, 1.7) + vec3(0.05, 0.068, 0.038), smoothstep(0.06, 0.7, gust) * smoothstep(0.1, 0.9, shade) * 0.9);
  col = mix(col, vec3(0.035, 0.028, 0.022), smoothstep(0.15, 0.5, burnt));
  vec2 sh = shadeAt(wp);
  vLight = vec3(horizonLight(aA.y + 0.4, aA.y, sh.r) * cloudShadow(world) * mix(0.13, 1.0, birdShadow(world)), sh.g * (0.66 + 0.34 * smoothstep(0.0, 0.6, shade)), 0.34 + 0.66 * shade);
  vColor = col;
  vec3 ground = vec3(aC.x, sqrt(max(1.0 - dot(aC.xy, aC.xy), 0.0)), aC.y);
  vNormal = normalize(mix(mix(ground, n, 0.42), vec3(0.0, 1.0, 0.0), gust * 0.45));
  vLeaf = 1.0;
  vFoliage = vec3(0.0);
  vMat = float(mat);
  vUv = aUv;
  // On clear nights some blooms hold a little of the moon.
  vEmit = mat == 2 ? aD.rgb * max(uNight - 0.35, 0.0) * step(0.45, fract(aC.z * 7.13)) * (0.055 + 0.03 * sin(uTime * 0.9 + aC.z * 3.0)) : vec3(0.0);
  vCulled = 0.0;
  vFade = 1.0;
  vRise = p.y;
  vRel = world - uCamPos;
  gl_Position = project(vRel);
}`;

// Fireflies over the meadows and under the trees on warm clear nights, each in its own slow
// round, lighting and going dark.
export const MOTE_SIDE = 32;
export const MOTE_VS = `
${COMMON}
${BIOME_GLSL}
${WORLD_GLSL}
${PROJECT_GLSL}
${GUST_GLSL}
uniform vec3 uCamPos;
uniform float uTime, uNight;
out vec2 vQ;
out vec3 vGlow;
void main() {
  const float CELL = 2.9;
  ivec2 c = ivec2(floor(uCamPos.xz / CELL)) + ivec2(gl_InstanceID % ${MOTE_SIDE}, gl_InstanceID / ${MOTE_SIDE}) - ${MOTE_SIDE / 2};
  vec4 r = hash42(c, 517u), r2 = hash42(c, 521u);
  vec2 wp = (vec2(c) + r.xy) * CELL + vec2(sin(uTime * (0.31 + r.z * 0.4) + r2.x * 9.0), cos(uTime * (0.27 + r.w * 0.3) + r2.y * 7.0)) * 1.15;
  wp += BREEZE * gustAt(wp, uTime) * 0.9;
  vec4 t = terrainAt(wp, finestLod(wp));
  float blink = 0.16 + 0.84 * smoothstep(-0.15, 0.75, sin(uTime * (0.8 + r2.z * 1.4) + r2.w * 40.0));
  float on = step(r2.x, 0.6) * step(1.3, t.x) * (1.0 - smoothstep(330.0, 560.0, t.x)) * smoothstep(0.36, 0.48, t.z) * blink * smoothstep(0.45, 0.85, uNight);
  if (on < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float y = t.x + 0.35 + r.z * r.z * 2.4 + sin(uTime * (1.1 + r2.y) + r.w * 30.0) * 0.2;
  vec3 rel = vec3(wp.x, y, wp.y) - uCamPos;
  const vec2 corner[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
  vec2 q = corner[gl_VertexID];
  float far_ = length(rel);
  vec3 right = normalize(cross(rel, vec3(0.0, 1.0, 0.0))), up = normalize(cross(right, rel));
  rel += (right * q.x + up * q.y) * max(min(far_ * 0.016, 0.13), far_ * 0.0082);
  vQ = q;
  vGlow = mix(vec3(0.62, 1.0, 0.2), vec3(1.0, 0.8, 0.22), r.w) * on * (1.0 - smoothstep(34.0, 45.0, far_)) * smoothstep(0.8, 2.5, far_);
  gl_Position = project(rel);
}`;
export const MOTE_FS = `
in vec2 vQ;
in vec3 vGlow;
out vec4 oColor;
void main() {
  float d = dot(vQ, vQ);
  if (d > 1.0) discard;
  oColor = vec4(vGlow * (exp(-d * 30.0) * 5.5 + exp(-d * 5.5) * 0.3) * (1.0 - d), 0.0);
}`;

// Shapes cut from cards: leaf sprays, needle sprays, palm fronds, fern fronds, petals, seeds.
export const CUTS_GLSL = `
float hash11(float x) { return fract(sin(x * 91.345 + 3.1) * 43758.5453); }
// A spray of broadleaf: a leader and six side shoots, each hung with small leaves in ranks. The
// leaves are a hand long on a card a stride across, so a crown reads as foliage, never as plates.
float leafSpray(vec2 uv, out float vein) {
  float id = floor(uv.x);
  vec2 q = vec2(fract(uv.x), uv.y) * 2.0 - 1.0;
  vein = 0.0;
  float hit = 0.0;
  for (int j = 0; j < 7; j++) {
    float fj = float(j);
    float side = j == 0 ? 0.0 : (j % 2 == 0 ? 1.0 : -1.0);
    float ta = side * (0.72 + 0.36 * hash11(id * 7.0 + fj));
    vec2 org = vec2(0.0, j == 0 ? -0.96 : mix(-0.78, 0.2, (fj - 1.0) / 5.0) + 0.07 * hash11(id * 3.0 + fj * 2.0));
    vec2 tdir = vec2(sin(ta), cos(ta));
    float tlen = j == 0 ? 1.68 : 0.5 + 0.2 * hash11(id * 5.0 + fj * 1.3);
    vec2 d = q - org;
    float along = dot(d, tdir), off = dot(d, vec2(tdir.y, -tdir.x));
    if (along > 0.0 && along < tlen && abs(off) < 0.011 * (1.4 - along / tlen)) { hit = 1.0; vein = max(vein, 0.06); }
    for (int i = 0; i < 7; i++) {
      float fi = float(i);
      float hand = i == 6 ? 0.0 : (i % 2 == 0 ? 1.0 : -1.0);
      float la = ta + hand * (0.62 + 0.42 * hash11(id * 9.0 + fj * 6.0 + fi));
      vec2 ldir = vec2(sin(la), cos(la));
      vec2 dq = q - (org + tdir * (tlen * (fi + 0.7) / 7.0));
      float len = 0.165 + 0.075 * hash11(id * 3.0 + fj * 1.7 + fi * 2.3);
      float x = dot(dq, ldir) / len;
      if (x > 0.0 && x < 1.0) {
        float w = len * 0.36 * pow(sin(PI * x), 0.7) * (1.0 - 0.3 * x);
        float across = dot(dq, vec2(ldir.y, -ldir.x));
        if (abs(across) < w) { hit = 1.0; vein = max(vein, (1.0 - abs(across) / w) * (across > 0.0 ? 1.0 : 0.72) + 0.12 * hash11(fi + fj * 3.0 + id * 5.0)); }
      }
    }
  }
  return hit;
}
// A sprig of spruce: a brown twig with needles raked toward its tip, each its own length.
// vein: below zero on the twig, else how far out along a needle (and the sprig).
float needleSpray(vec2 uv, out float vein) {
  float id = floor(uv.x);
  float x = fract(uv.x) * 2.0 - 1.0, ax = abs(x);
  float s = clamp(uv.y, 0.0, 1.0);
  float env = (0.52 + 0.48 * sin(PI * clamp(s * 0.8 + 0.12, 0.0, 1.0))) * (1.0 - s * s * s * 0.88);
  if (ax < 0.065 * (1.0 - 0.7 * s) && s < 0.9) { vein = -1.0; return 1.0; }
  float hand = x > 0.0 ? 1.0 : 0.0;
  float rake = s - ax * 0.36;
  float k = rake * 21.0 + hand * 0.5 + id * 0.373;
  float row = floor(k), f = fract(k) - 0.5;
  float own = hash11(row * 0.731 + id * 1.37 + hand * 2.9);
  float t = ax / max(env * (0.74 + 0.36 * own), 0.02);
  vein = clamp(t * 0.62 + s * 0.38 + (own - 0.5) * 0.35, 0.0, 1.0);
  if (t > 1.0 || rake < -0.03) return 0.0;
  float detail = 1.0 - smoothstep(0.45, 1.1, fwidth(k));
  if (detail > 0.5) return abs(f) < 0.49 * (1.0 - 0.62 * t * t) + 0.03 ? 1.0 : 0.0;
  return t < 0.84 ? 1.0 : 0.0;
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
// A frond: pointed, toothed leaflets alternating along a midrib and raked toward the tip.
float fernCut(vec2 uv, out float vein) {
  float x = fract(uv.x) * 2.0 - 1.0, ax = abs(x);
  float s = uv.y;
  if (ax < 0.055 * (1.0 - s * 0.6)) { vein = -1.0; return s < 0.985 ? 1.0 : 0.0; }
  float k = s * 13.5 - ax * 1.7 + (x > 0.0 ? 0.0 : 0.46);
  float f = fract(k) - 0.5;
  float tooth = 1.0 - 0.3 * abs(sin(ax * 17.0 + floor(k) * 2.0));
  float half_ = 0.47 * sqrt(max(1.0 - ax * ax * 1.02, 0.0)) * tooth + 0.015;
  vein = clamp(ax * 0.8 + s * 0.2, 0.0, 1.0) + (1.0 - smoothstep(0.02, 0.09, abs(f))) * 0.22;
  if (fwidth(k) > 0.75) return step(ax, 0.72);
  return step(abs(f), half_);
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

const FOLIAGE_SAMPLE_GLSL = `
uniform sampler2DArray uFoliageAtlas;
float hash11(float x) { return fract(sin(x * 91.345 + 3.1) * 43758.5453); }
vec4 sampleFoliage(vec2 uv, float layer) {
  float vid = mod(floor(uv.x), 4.0);
  if (vid < 0.0) vid += 4.0;
  vec2 q0 = vec2(mod(vid, 2.0), floor(vid * 0.5)) * 0.5;
  vec2 loc = clamp(vec2(fract(uv.x), uv.y), 0.0, 1.0);
  vec2 atlasUv = q0 + (0.02 + loc * 0.96) * 0.5;
  return textureGrad(uFoliageAtlas, vec3(atlasUv, layer), dFdx(uv) * 0.48, dFdy(uv) * 0.48);
}
`;

export const PLANT_DEPTH_FS = `
${COMMON}
uniform sampler3D uCloudDetail;
in vec2 vUv;
in float vMat;
in vec3 vFoliage;
${FOLIAGE_SAMPLE_GLSL}
void main() {
  int mat = int(vMat + 0.5);
  if (mat == 3) { if (sampleFoliage(vUv, 0.0).r < 0.45) discard; }
  else if (mat == 4) { if (sampleFoliage(vUv, 1.0).r < 0.45) discard; }
  else if (mat == 5) { if (sampleFoliage(vUv, 2.0).r < 0.45) discard; }
  else if (mat == 8) { if (sampleFoliage(vUv, 3.0).r < 0.45) discard; }
  else if (mat == 2) { if (sampleFoliage(vUv, 4.0).r < 0.45) discard; }
  else if (mat == 11) { if (sampleFoliage(vUv, 5.0).r < 0.45) discard; }
  else if (mat == 1) {
    // Gaps fixed in the crown let the sun through in coins of light.
    vec3 leaf = texture(uCloudDetail, vFoliage / 3.4 + 0.17).rgb;
    if (leaf.g * 0.62 + leaf.r * 0.38 < 0.40) discard;
  }
}`;

// leafy: near plants, with baked cut-out cards and material detail. mapped: shadows read per pixel.
export const plantFs = (leafy, mapped) => `
${SHARED}
uniform float uSoft;      // how far light wraps around
uniform float uFrame;
flat in float vCulled;
flat in float vFade;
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
in float vRise;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
${leafy ? FOLIAGE_SAMPLE_GLSL : ''}
${leafy ? `
// Tilts a normal by a height field known only per pixel (metres).
vec3 relief(vec3 n, vec3 pos, float h) {
  vec3 dx = dFdx(pos), dy = dFdy(pos);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}
// Furrows wandering up a trunk and the cracks that cut its ridges into plates. uv: once round,
// and metres along. Two mappings crossfade so there is no seam.
float barkHeight(vec2 uv, float own) {
  float a = uv.x * TAU, v = uv.y + own;
  float c = cos(a), s = sin(a);
  float bend = gnoise(vec2(v * 1.9, c * 2.0 + s)) * 0.75;
  float one = abs(gnoise(vec2(c * 4.4 + bend, v * 0.82)));
  float two = abs(gnoise(vec2(s * 4.4 + bend + 13.0, v * 0.82 + 5.0)));
  float furrow = one * s * s + two * c * c;
  float cross_ = abs(gnoise(vec2(c * 3.1 + s * 5.3, v * 4.1 + bend)));
  return smoothstep(0.015, 0.3, furrow) * 0.8 + smoothstep(0.0, 0.16, cross_) * 0.2;
}` : ''}
void main() {
  float dist = length(vRel);
  vec3 view = vRel / dist;
  vec3 n = normalize(vNormal);
  // Flip normal on back-facing two-sided foliage cards and blades so lighting & SSS face the viewer cleanly.
  if (vLeaf > 0.5 && !gl_FrontFacing) n = -n;
  vec3 albedo = vColor;
  int mat = int(vMat + 0.5);
  float gloss = 0.0, thin = 0.0, lift = 0.04, hold = 0.0;
  if (vCulled > 0.5 && vCulled < 1.5) discard;
  float af = abs(vFade);
  if (af < 0.999) {
    // (The grain is fixed: a held picture must not change from one frame to the next.)
    float r = ign(gl_FragCoord.xy, 0.0);
    if ((vFade < 0.0 ? 1.0 - r : r) > af) discard;
  }
  // Leaves give way at the lens: in a close wood the eye is often inside a crown, and a leaf
  // half a metre off is a slab across the picture.
  // The lump inside a crown, there to darken its gaps from afar, goes first.
  // A bough across the eye goes too, later than its leaves.
  // Wood gives way only at the lens itself: a bole a stride off is a bole, not a ghost of one.
  if (vCulled < 1.5 && (mat <= 1 || (mat >= 3 && mat <= 5) || mat == 13)) {
    float near = mat == 1 ? smoothstep(2.6, 5.6, dist) : mat == 0 || mat == 13 ? smoothstep(0.3, 0.75, dist) : smoothstep(0.5, 1.9, dist);
    if (near < 0.999 && ign(gl_FragCoord.xy, uFrame) > near) discard;
  }
  ${leafy ? `
  if (mat == 3) {
    vec4 fol = sampleFoliage(vUv, 0.0);
    if (fol.r < 0.46) discard;
    float vein = clamp((fol.g - 0.15) / 0.7, 0.0, 1.2);
    albedo *= (0.7 + 0.5 * vein) * (0.84 + 0.32 * hash11(floor(vUv.x) + 0.5));
    vec2 tn = (fol.ba - 0.5) * 0.75;
    n = normalize(n + vec3(tn.x, tn.y * 0.5, tn.y));
    thin = 1.0; lift = 0.2;
  } else if (mat == 4) {
    vec4 fol = sampleFoliage(vUv, 1.0);
    if (fol.r < 0.44) discard;
    float twig = 1.0 - smoothstep(0.06, 0.14, fol.g);
    float vein = clamp((fol.g - 0.15) / 0.7, 0.0, 1.2);
    vec3 needleCol = albedo * (0.5 + 0.95 * vein);
    needleCol = mix(needleCol, needleCol * vec3(1.55, 1.42, 0.7), smoothstep(0.6, 1.0, vein));
    albedo = mix(needleCol, vec3(0.072, 0.047, 0.026), twig);
    vec2 tn = (fol.ba - 0.5) * (1.0 - twig);
    n = normalize(n + vec3(tn.x, 0.15 * vein, tn.y) * 0.85);
    thin = 0.55; lift = 0.2;
  } else if (mat == 5) {
    vec4 fol = sampleFoliage(vUv, 2.0);
    if (fol.r < 0.45) discard;
    float vein = clamp((fol.g - 0.15) / 0.7, 0.0, 1.2);
    albedo *= 0.75 + 0.4 * vein;
    vec2 tn = (fol.ba - 0.5) * 0.6;
    n = normalize(n + vec3(tn.x, 0.0, tn.y));
    thin = 1.0; lift = 0.12;
  } else if (mat == 8) {
    vec4 fol = sampleFoliage(vUv, 3.0);
    if (fol.r < 0.45) discard;
    float twig = 1.0 - smoothstep(0.06, 0.14, fol.g);
    float vein = clamp((fol.g - 0.15) / 0.7, 0.0, 1.2);
    vec3 frondCol = albedo * (0.55 + 0.75 * vein);
    frondCol = mix(frondCol, frondCol * vec3(1.45, 1.38, 0.62), smoothstep(0.55, 1.1, vein));
    albedo = mix(frondCol, mix(albedo * 0.6, vec3(0.09, 0.07, 0.02), 0.5), twig);
    thin = 1.0; lift = 0.07;
  } else if (mat == 2) {
    if (sampleFoliage(vUv, 4.0).r < 0.46) discard;
    albedo *= 0.7 + 0.35 * vUv.y;
    thin = 0.8; lift = 0.03;
  } else if (mat == 11) {
    if (sampleFoliage(vUv, 5.0).r < 0.45) discard;
    thin = 0.7;
  } else if (mat == 1 && vFoliage != vec3(0.0)) {
    vec3 leaf = texture(uCloudDetail, vFoliage / 3.9).rgb;
    vec3 fine = texture(uCloudDetail, vFoliage / 1.35 + 0.31).rgb;
    float speck = leaf.g * 0.5 + fine.r * 0.5;
    float keep = 1.0 - smoothstep(130.0, 230.0, dist);
    // Ragged edges where the crown turns away.
    float facing = abs(dot(n, view));
    if (facing < 0.68 && speck < (0.78 - facing) * keep) discard;
    albedo *= mix(1.0, 0.36 + speck * speck * 2.0, keep);
    albedo = mix(albedo, albedo * vec3(1.35, 1.3, 0.8), smoothstep(0.6, 0.75, fine.g) * keep);
    n = normalize(n + (fine - 0.42) * 1.1 * keep + (leaf - 0.42) * 0.5 * keep);
    thin = 0.45; lift = 0.3;
  } else if (mat == 0 || mat == 15) {
    // Bark in plates and furrows, moss creeping up from the foot and over whatever faces the sky.
    float near = 1.0 - smoothstep(26.0, 70.0, dist);
    float grain = texture(uCloudDetail, vFoliage * vec3(1.0, 0.45, 1.0) / 0.37 + 0.37).g;
    float h = barkHeight(vUv, fract(vFoliage.x * 0.013)) * 0.82 + grain * 0.28;
    // Dark in the furrows even in shade, pale along the ridges; roots and fallen wood, rubbed
    // and damp, much less so.
    float keen = mat == 15 ? 0.45 : 0.82;
    albedo *= mix(1.0, 0.3 + 1.22 * h, (0.35 + 0.65 * near) * keen);
    albedo = mix(albedo, albedo * vec3(1.14, 1.16, 1.12) + 0.008, smoothstep(0.7, 0.99, h) * near * keen * keen);
    albedo = mix(albedo, albedo * vec3(1.35, 0.92, 0.7), smoothstep(0.5, 0.2, h) * 0.6);
    n = relief(n, vRel, h * 0.038 * near * keen);
    vec3 patchy = texture(uCloudDetail, vFoliage / 2.6 + 0.53).rgb;
    float up = n.y;
    float moss = smoothstep(0.54, 0.8, patchy.b * 0.7 + patchy.r * 0.2 + up * 0.28 + (mat == 15 ? 0.045 : (1.0 - smoothstep(0.4, 2.4, vRise)) * 0.32) - 0.05);
    vec3 mossCol = mix(vec3(0.028, 0.062, 0.010), vec3(0.108, 0.162, 0.024), smoothstep(0.3, 0.8, patchy.g + (h - 0.5) * 0.4));
    mossCol *= 0.7 + 0.65 * texture(uCloudDetail, vFoliage / 0.24 + 0.3).g;
    albedo = mix(albedo, mossCol, moss * 0.92);
    if (mat == 15) {
      // Where the bark has sloughed off a fallen trunk, pale rotted wood.
      float bare = smoothstep(0.66, 0.72, texture(uCloudDetail, vFoliage * vec3(0.35, 1.0, 1.0) / 1.7 + 0.11).g) * (1.0 - moss);
      albedo = mix(albedo, vec3(0.31, 0.19, 0.088) * (0.7 + 0.6 * h), bare);
    }
    albedo = mix(albedo, vec3(0.30, 0.33, 0.21), smoothstep(0.72, 0.8, patchy.r * 0.5 + texture(uCloudDetail, vFoliage / 0.71).b * 0.5) * 0.65 * near);
    lift = 0.03; hold = 1.0;
  } else if (mat == 13 && vUv.x > 4.0) {
    // Birch: chalk-white paper, fine dark lenticels drawn across it, black scars where boughs
    // were shed, and rough dark bark climbing from the foot.
    vec2 bu = vec2(fract(vUv.x), vUv.y + fract(vFoliage.x * 0.013) * 9.0);
    float a = bu.x * TAU;
    vec2 round = vec2(cos(a), sin(a));
    float dash = gnoise(vec2(round.x * 2.6 + 7.0, bu.y * 19.0)) * 0.6 + gnoise(vec2(round.y * 2.6, bu.y * 23.0 + 3.0)) * 0.6;
    float lenticel = smoothstep(0.34, 0.5, dash);
    float scar = smoothstep(0.42, 0.56, gnoise(vec2(round.x * 1.4 + round.y * 0.9, bu.y * 0.95)) - abs(gnoise(vec2(round.y * 3.1, bu.y * 3.3 + 11.0))) * 0.5);
    float foot = (1.0 - smoothstep(0.3, 1.7, vRise + gnoise(vec2(round.x * 3.0, round.y * 3.0 + bu.y * 1.5)) * 0.9));
    albedo *= 0.94 + 0.12 * gnoise(vec2(round.x * 1.5, bu.y * 2.4)) - 0.1 * gnoise(vec2(a * 7.0, bu.y * 60.0));
    albedo = mix(albedo, albedo * vec3(0.20, 0.17, 0.15), lenticel * 0.85);
    albedo = mix(albedo, vec3(0.022, 0.02, 0.018), max(scar, foot * 0.9));
    n = relief(n, vRel, (lenticel * -0.004 + max(scar, foot) * 0.012));
    hold = 1.0;
  } else if (mat == 13) {
    albedo *= 0.72 + 0.38 * smoothstep(0.25, 0.5, fract(vUv.y * 3.0)) + gnoise(vUv * vec2(14.0, 2.0)) * 0.08;
    hold = 1.0;
  } else if (mat == 14) {
    // End grain: growth rings, a dark heart, checks running out from it, and a rim of bark.
    float r = length(vUv), a = atan(vUv.y, vUv.x);
    float wob = gnoise(vUv * 3.1 + 2.0);
    float ring = fract(r * 7.5 + wob * 0.45);
    albedo = mix(albedo * 1.2, albedo * 0.58, smoothstep(0.5, 0.9, ring) * (1.0 - smoothstep(0.9, 1.0, ring)));
    albedo *= mix(0.5, 1.0, smoothstep(0.02, 0.42, r));
    albedo *= 1.0 - 0.55 * smoothstep(0.93, 1.0, cos(a * 5.0 + wob * 2.4)) * smoothstep(0.1, 0.5, r);
    albedo = mix(albedo, vec3(0.05, 0.033, 0.02), smoothstep(0.82, 0.93, r + wob * 0.05));
    albedo = mix(albedo, vec3(0.05, 0.09, 0.015), smoothstep(0.35, 0.65, gnoise(vUv * 2.3 + 9.0) - vUv.y * 0.3) * 0.8);
    lift = 0.02; hold = 1.0;
  } else if (mat == 6) {
    // Stone: mottled grain and cracks, lichen in rosettes, moss on top, dark where wet.
    float near = 1.0 - smoothstep(30.0, 110.0, dist);
    vec3 grain = texture(uCloudDetail, vFoliage / 2.1).rgb;
    vec3 grit = texture(uCloudDetail, vFoliage / 0.52 + 0.2).rgb;
    albedo *= 0.52 + 0.78 * grain.r + (grit.g - 0.42) * 0.42;
    albedo *= mix(0.52, 1.0, smoothstep(0.0, 0.045, abs(grain.g * 0.8 + grit.r * 0.2 - 0.44)) + (1.0 - near));
    albedo = mix(albedo, vec3(0.34, 0.36, 0.24), smoothstep(0.69, 0.77, grit.r * 0.55 + grain.b * 0.45) * 0.55);
    albedo = mix(albedo, vec3(0.30, 0.17, 0.04), smoothstep(0.75, 0.8, grit.b * 0.6 + grain.g * 0.4) * 0.4);
    n = relief(n, vRel, (grain.r * 0.1 + grit.g * 0.035 + smoothstep(0.0, 0.05, abs(grain.g - 0.44)) * 0.025) * near);
    float tuft = texture(uCloudDetail, vFoliage / 0.19 + 0.7).r;
    float moss = smoothstep(0.55, 0.92, n.y) * smoothstep(0.48, 0.66, grain.b + (grit.b - 0.4) * 0.65 + (tuft - 0.45) * 0.35);
    albedo = mix(albedo, mix(vec3(0.026, 0.058, 0.010), vec3(0.13, 0.17, 0.028), clamp(grit.g + (tuft - 0.45) * 1.2, 0.0, 1.0)), moss * 0.88 * step(2.4, uCamPos.y + vRel.y));
    n = relief(n, vRel, tuft * 0.03 * moss * near);
    float wet = 1.0 - smoothstep(0.05, 0.5, uCamPos.y + vRel.y + (grain.r - 0.5) * 0.3);
    albedo *= 1.0 - 0.5 * wet;
    gloss = 0.35 + wet;
    lift = 0.02; hold = 1.0;
  } else if (mat == 7) {
    albedo *= 0.8 + 0.35 * smoothstep(0.55, 0.8, texture(uCloudDetail, vFoliage / 0.23).r);
    gloss = 0.5;
    hold = 1.0;
  }` : ''}
  if (mat == 9 || mat == 10) { thin = 0.9; lift = 0.02; }
  if (vLeaf < 0.5) {
    albedo *= mix(1.0, 0.6, uWet);
    gloss = max(gloss, 0.3 * uWet);
  } else gloss = max(gloss, uWet * 0.4);
  vec3 wp = uCamPos + vRel;
  float shadow = vLight.x;
  // Leaves pass some light on to the leaves behind them, so their shade is never black.
  ${mapped ? 'if (uSunReach.w > 0.001) shadow *= mix(0.2 * min(thin, 1.0), 1.0, keyShadow(wp, n * hold, lift, ign(gl_FragCoord.xy, uFrame) * TAU));' : ''}
  vec3 sun = sunLight(wp.y) * shadow;
  float wrap = clamp((dot(n, uSunDir) + uSoft) / (1.0 + uSoft), 0.0, 1.0);
  float inner = 0.3 + 0.7 * vLight.z;
  float moon = clamp((dot(n, uMoonDir) + 0.4) / 1.4, 0.0, 1.0);
  vec3 col = albedo * (sun * wrap * inner + uMoonLight * moon * inner + skyLight(n) * vLight.y * inner) / PI;
  ${LIT_ADD('col', 'albedo', 'wp', 'n')}col += albedo * vec3(0.75, 1.0, 0.5) * skyLight(vec3(0.0, 1.0, 0.0)) * vLight.y * thin * 0.075;
  // A cold sheen where blades and leaves turn edge-on under the moon.
  col += (albedo + 0.012) * uMoonLight * pow(1.0 - abs(dot(n, view)), 3.0) * 0.22 * vLeaf * vLight.z;
  // Light through leaves: strongest looking into the sun, tinted by foliage hue (green chlorophyll vs blossoms/autumn).
  if (thin > 0.0) {
    float into = max(dot(view, uSunDir), 0.0);
    float through = pow(into, 4.0) * 0.27 + max(-dot(n, uSunDir), 0.0) * 0.085 + 0.012;
    // Golden hour: with the sun low every crown held against it is lit through, across half the sky.
    float low = (1.0 - smoothstep(0.06, 0.42, uSunDir.y)) * smoothstep(-0.05, 0.05, uSunDir.y);
    through += (into * into * 0.2 + max(-dot(n, uSunDir), 0.0) * 0.07) * low;
    float greenness = clamp((albedo.g - max(albedo.r, albedo.b)) * 4.5 + 0.35, 0.0, 1.0);
    vec3 sssTint = mix(vec3(1.45, 1.16, 1.04), vec3(1.75, 1.55, 0.42), greenness);
    col += albedo * sssTint * sun * through * thin * (0.35 + 0.65 * vLight.z);
    // And whatever turns its edge to the eye takes a warm rim.
    col += albedo * vec3(1.7, 1.3, 0.6) * sun * pow(1.0 - abs(dot(n, view)), 2.0) * (0.25 + 0.75 * into) * low * 0.11 * min(thin, 1.0) * vLight.z;
    // The waxed face of a leaf throws back a little of the sun.
    col += sun * pow(max(dot(reflect(view, n), uSunDir), 0.0), 14.0) * 0.014 * thin;
  }
  // Light thrown up off the sunlit ground onto whatever hangs over it.
  col += albedo * vec3(0.62, 0.6, 0.3) * sunLight(wp.y) * max(0.55 - n.y * 0.55, 0.0) * max(uSunDir.y, 0.0) * 0.045 * vLight.y;
  if (gloss > 0.01) col += sun * pow(max(dot(reflect(view, n), uSunDir), 0.0), 28.0) * gloss * 0.2 * inner;
  col += vEmit;
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;

// Stripped early-Z blade shader for Ring 5 coarse grass (no discard, no cutouts, no 3D noise).
export const GRASS_COARSE_FS = `
${SHARED}
uniform float uSoft;
in vec3 vRel;
in vec3 vNormal;
in vec3 vColor;
in vec3 vLight;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
void main() {
  float dist = length(vRel);
  vec3 view = vRel / dist;
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 albedo = vColor;
  vec3 wp = uCamPos + vRel;
  vec3 sun = sunLight(wp.y) * vLight.x;
  float wrap = clamp((dot(n, uSunDir) + uSoft) / (1.0 + uSoft), 0.0, 1.0);
  float inner = 0.3 + 0.7 * vLight.z;
  float moon = clamp((dot(n, uMoonDir) + 0.4) / 1.4, 0.0, 1.0);
  vec3 col = albedo * (sun * wrap * inner + uMoonLight * moon * inner + skyLight(n) * vLight.y * inner) / PI;
  ${LIT_ADD('col', 'albedo', 'wp', 'n')}col += albedo * vec3(0.75, 1.0, 0.5) * skyLight(vec3(0.0, 1.0, 0.0)) * vLight.y * 0.0675;
  col += (albedo + 0.012) * uMoonLight * pow(1.0 - abs(dot(n, view)), 3.0) * 0.22 * vLight.z;
  float into = max(dot(view, uSunDir), 0.0);
  float through = pow(into, 4.0) * 0.27 + max(-dot(n, uSunDir), 0.0) * 0.085 + 0.012;
  // Golden hour: blades held against a low sun are lit through.
  float low = (1.0 - smoothstep(0.06, 0.42, uSunDir.y)) * smoothstep(-0.05, 0.05, uSunDir.y);
  through += (into * into * 0.2 + max(-dot(n, uSunDir), 0.0) * 0.07) * low;
  col += albedo * vec3(1.75, 1.55, 0.42) * sun * through * 0.9 * (0.35 + 0.65 * vLight.z);
  col += sun * pow(max(dot(reflect(view, n), uSunDir), 0.0), 14.0) * 0.0108;
  col += albedo * vec3(0.62, 0.6, 0.3) * sunLight(wp.y) * max(0.55 - n.y * 0.55, 0.0) * max(uSunDir.y, 0.0) * 0.045 * vLight.y;
  if (uWet > 0.025) col += sun * pow(max(dot(reflect(view, n), uSunDir), 0.0), 28.0) * uWet * 0.08 * inner;
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;
