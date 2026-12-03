// The land surface: patch geometry that morphs between detail levels, and its materials.
import { COMMON } from './common.js';
import { BIOME_GLSL } from './biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from './atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from './world.js';
import { MARKS_GLSL } from './marks.js';
import { GROUND_DETAIL_GLSL } from './ground-detail.js';

export const TERRAIN_VS = `
${COMMON}
${BIOME_GLSL}
${WORLD_GLSL}
${PROJECT_GLSL}
uniform vec3 uCamPos;
uniform float uRange0;
layout(location = 0) in vec2 aGrid;
layout(location = 1) in vec4 aNode;   // origin x, origin z, size, level
out vec3 vWorld;
void main() {
  float cell = aNode.z / 32.0;
  vec2 wp = aNode.xy + aGrid * cell;
  float range = uRange0 * exp2(aNode.w);
  float morph = clamp((distance(wp, uCamPos.xz) - range * 0.87) / (range * 0.12), 0.0, 1.0);
  wp -= mod(aGrid, 2.0) * cell * morph;
  float h = terrainAt(wp, max(aNode.w + morph, finestLod(wp))).x;
  vWorld = vec3(wp.x, h, wp.y);
  gl_Position = project(vWorld - uCamPos);
}`;

// Ground colours, shared with grass so blades grow out of matching earth.
export const GROUND_GLSL = `
vec3 meadowColor(Biome b, float n1, float n2) {
  vec3 c = mix(vec3(0.060, 0.122, 0.022), vec3(0.165, 0.215, 0.040), smoothstep(-0.45, 0.5, n1 + n2 * 0.4));
  c = mix(c, vec3(0.235, 0.190, 0.058), smoothstep(0.18, 0.55, n2 - n1 * 0.5) * 0.8);
  c = mix(c, mix(vec3(0.43, 0.255, 0.055), vec3(0.30, 0.125, 0.032), smoothstep(-0.3, 0.4, n1)), b.steppe);
  c = mix(c, mix(vec3(0.105, 0.195, 0.052), vec3(0.215, 0.230, 0.085), smoothstep(-0.3, 0.45, n2)), b.blossom);
  c = mix(c, mix(vec3(0.045, 0.150, 0.030), vec3(0.115, 0.225, 0.035), smoothstep(-0.3, 0.4, n1)), b.lagoon);
  c = mix(c, vec3(0.045, 0.105, 0.030), b.karst);
  c = mix(c, mix(vec3(0.60, 0.325, 0.130), vec3(0.50, 0.215, 0.085), smoothstep(-0.3, 0.35, n1)), b.desert);
  c = mix(c, mix(vec3(0.150, 0.125, 0.080), vec3(0.085, 0.092, 0.052), smoothstep(-0.2, 0.3, n2)), b.frost);
  return c;
}
// Where wildflowers gather; returns the strength of the patch.
float flowerPatch(vec2 p, Biome b) {
  float patchN = gnoise(p / 63.0 + 41.0) + gnoise(p / 21.0) * 0.4;
  float rich = 0.75 * (1.0 - b.desert) * (1.0 - b.frost * 0.9) + b.blossom * 0.4;
  return smoothstep(0.18, 0.6, patchN) * rich;
}
vec3 flowerColor(vec2 p, Biome b) {
  float k = gnoise(p / 170.0 + 7.0);
  vec3 c = k > 0.17 ? vec3(0.80, 0.55, 0.04) : k < -0.17 ? vec3(0.27, 0.12, 0.60) : vec3(0.86, 0.84, 0.72);
  c = mix(c, vec3(0.88, 0.30, 0.43), b.blossom);
  c = mix(c, k > 0.0 ? vec3(0.65, 0.07, 0.025) : vec3(0.82, 0.38, 0.02), b.steppe);
  c = mix(c, vec3(0.80, 0.08, 0.20), b.lagoon);
  return c;
}
`;

export const TERRAIN_FS = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
${GROUND_GLSL}
${GROUND_DETAIL_GLSL}
${MARKS_GLSL}
uniform float uPixelAngle;
uniform float uNight;
uniform float uTreeFade;
uniform float uTime;
in vec3 vWorld;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;

void main() {
  vec3 rel = vWorld - uCamPos;
  float dist = length(rel);
  vec3 view = rel / dist;
  vec2 p = vWorld.xz;
  float lod = clamp(log2(max(dist * uPixelAngle * 1.5, 2.0) / 2.0), 0.0, 6.0);
  lod = max(lod, finestLod(p));
  vec4 t = terrainAt(p, lod);
  vec3 n = terrainNormal(p, lod);
  float h = vWorld.y;
  float steep = 1.0 - n.y;
  float ridge = t.y;
  vec2 clim = t.zw;
  Biome b = biomeAt(clim);

  float n1 = gnoise(p / 290.0), n2 = gnoise(p / 53.0 + 3.0);
  float near = 1.0 - smoothstep(260.0, 1300.0, dist);
  float close = 1.0 - smoothstep(40.0, 240.0, dist);
  vec3 d8 = near > 0.0 ? noised(p / 8.5) : vec3(0.0);
  vec3 d2 = close > 0.0 ? noised(p / 1.9 + 11.0) : vec3(0.0);

  // Rock, banded by sediment and streaked down its faces.
  float strata = gnoise(vec2((h + n2 * 11.0 + n1 * 30.0) / 19.0, n1 * 1.7));
  float seam = gnoise(vec2((h + n2 * 5.0) / 5.5, n1 * 3.0 + 5.0)) * (1.0 - smoothstep(500.0, 2400.0, dist));
  float streak = gnoise(vec2((p.x + p.y) / 13.0, h / 120.0)) * gnoise(vec2((p.x - p.y) / 31.0, h / 70.0 + 3.0));
  float massif = gnoise(p / 2300.0 + 12.0);
  float mottle = gnoise(p / 131.0 + vec2(h / 90.0, 2.0)) + n2 * 0.55;
  vec3 rock = mix(vec3(0.105, 0.098, 0.092), vec3(0.245, 0.222, 0.195), smoothstep(-0.7, 0.75, mottle + strata * 0.2 + seam * 0.13));
  rock = mix(rock, rock * vec3(1.38, 1.12, 0.86), smoothstep(0.08, 0.45, massif));
  rock = mix(rock, rock * vec3(0.72, 0.80, 0.94), smoothstep(0.1, 0.45, -massif));
  rock *= 1.0 - 0.35 * smoothstep(0.0, 0.35, streak) * smoothstep(0.25, 0.55, steep);
  if (b.desert > 0.001) {
    float band = (h + 17.0 * gnoise(p / 430.0)) / 41.0;
    float k1 = gnoise(vec2(band, 3.1)), k2 = gnoise(vec2(band * 2.7, 8.4));
    vec3 red = mix(vec3(0.250, 0.062, 0.030), vec3(0.560, 0.215, 0.075), smoothstep(-0.35, 0.35, k1));
    red = mix(red, vec3(0.700, 0.455, 0.245), smoothstep(0.12, 0.42, k2));
    red *= 0.88 + 0.2 * seam;
    rock = mix(rock, red, b.desert);
  }
  rock = mix(rock, vec3(0.185, 0.188, 0.170) * (0.75 + 0.5 * smoothstep(-0.4, 0.4, strata)), b.karst);
  rock = mix(rock, vec3(0.062, 0.070, 0.084), b.frost * 0.8);
  rock *= 1.0 + d8.x * 0.22 * near;
  // Detail laid on the faces themselves, so cliffs do not smear downward.
  float cliff = smoothstep(0.28, 0.6, steep) * (1.0 - smoothstep(2200.0, 6500.0, dist));
  vec3 faceBump = vec3(0.0);
  if (cliff > 0.001) {
    float wx = n.x * n.x / max(n.x * n.x + n.z * n.z, 1e-4);
    float fineKeep = 1.0 - smoothstep(350.0, 1500.0, dist);
    vec3 ax = noised(vec2(p.y / 31.0, h / 19.0)), az = noised(vec2(p.x / 31.0 + 7.0, h / 19.0));
    vec3 bx = noised(vec2(p.y / 8.5 + 3.0, h / 6.0)) * fineKeep, bz = noised(vec2(p.x / 8.5 + 9.0, h / 6.0)) * fineKeep;
    vec3 cx = noised(vec2(p.y / 113.0, h / 83.0 + 5.0)), cz = noised(vec2(p.x / 113.0 + 3.0, h / 83.0 + 5.0));
    float tone = mix(az.x + bz.x * 0.7 + cz.x * 0.8, ax.x + bx.x * 0.7 + cx.x * 0.8, wx);
    rock *= 1.0 + tone * 0.26 * cliff;
    vec2 gz = az.yz * 0.22 + bz.yz * 0.17 + cz.yz * 0.2, gx = ax.yz * 0.22 + bx.yz * 0.17 + cx.yz * 0.2;
    faceBump = mix(vec3(-gz.x, -gz.y, 0.0), vec3(0.0, -gx.y, -gx.x), wx) * cliff;
  }

  // Soil and what grows on it.
  float mid = 1.0 - smoothstep(900.0, 3200.0, dist);
  float n3 = mid > 0.0 ? gnoise(p / 17.0 + 21.0) * mid : 0.0;
  vec3 meadow = meadowColor(b, n1, n2);
  meadow *= 1.0 + n3 * 0.3 + d8.x * 0.24 * near + d2.x * 0.24 * close;
  // A fine tuft grain that holds up from the air.
  float tufts = mid > 0.0 ? (gnoise(p / 3.1 + 5.0) * 0.6 + gnoise(p / 1.35 + 9.0) * 0.4 * near) * (1.0 - smoothstep(250.0, 900.0, dist)) : 0.0;
  meadow *= 1.0 + tufts * 0.34 * (1.0 - b.desert * 0.7) * (1.0 - close * 0.6);
  float grit = mid > 0.0 ? gnoise(p / 4.3 + 17.0) * (1.0 - smoothstep(500.0, 1500.0, dist)) : 0.0;
  float soil = 1.0 - smoothstep(0.26, 0.37, steep + n2 * 0.065 + n3 * 0.06 + grit * 0.055 + d8.x * 0.05 * near + smoothstep(700.0, 1700.0, h) * 0.09);
  // High meadows thin to tundra before the snow.
  float alpine = smoothstep(treeLine(clim.x) - 60.0, treeLine(clim.x) + 340.0, h + n1 * 90.0) * (1.0 - b.desert);
  meadow = mix(meadow, vec3(0.135, 0.115, 0.068), alpine * 0.8);
  vec3 albedo = mix(rock, meadow, soil);
  // Loose gravel gathers in the gullies.
  float scree = smoothstep(0.12, 0.55, -ridge) * smoothstep(0.1, 0.3, steep) * (1.0 - b.karst);
  albedo = mix(albedo, mix(vec3(0.255, 0.220, 0.185), vec3(0.47, 0.24, 0.12), b.desert), scree * 0.55);
  // Karst walls carry hanging forest on every ledge.
  float ledge = b.karst * smoothstep(0.02, 0.4, gnoise(vec2((p.x + p.y) / 37.0, h / 23.0)) + gnoise(p / 11.0) * 0.4 + 0.12);
  albedo = mix(albedo, vec3(0.028, 0.075, 0.022), ledge * (1.0 - soil) * 0.9);

  float flowers = flowerPatch(p, b) * soil * smoothstep(3.0, 8.0, h) * (1.0 - smoothstep(350.0, 700.0, h));
  if (flowers > 0.001) {
    // Near the feet the blooms themselves are planted, so the earth only carries a fine dusting.
    float speck = mix(smoothstep(0.3, 0.62, gnoise(p * 5.3) + gnoise(p * 1.4) * 0.35) * 0.5, 0.13, smoothstep(7.0, 40.0, dist));
    albedo = mix(albedo, flowerColor(p, b), flowers * speck * 0.65 * (1.0 - smoothstep(900.0, 2600.0, dist) * 0.6));
  }

  // Beaches and the wet line.
  float beach = (1.0 - smoothstep(2.6, 6.2, h + n2 * 2.2)) * (1.0 - smoothstep(0.12, 0.3, steep));
  vec3 sand = mix(vec3(0.46, 0.355, 0.215), vec3(0.80, 0.69, 0.49), max(b.lagoon, b.karst));
  sand = mix(sand, vec3(0.20, 0.20, 0.205), b.frost);
  albedo = mix(albedo, sand * (1.0 + d2.x * 0.14 * close), beach);
  albedo *= mix(1.0, 0.5, 1.0 - smoothstep(0.2, 1.7, h));
  // Under water: pale bed fading into weed.
  if (h < 0.0) {
    vec3 bed = mix(sand * 0.8, vec3(0.045, 0.095, 0.065), smoothstep(-0.2, 0.35, gnoise(p / 37.0) + gnoise(p / 11.0) * 0.4));
    albedo = mix(albedo, bed, smoothstep(0.3, 3.5, -h));
  }

  // Forest: dark moss under the near trees, a lumpy canopy far away.
  float forest = forestDensity(p, h, steep, clim);
  float canopyAmount = 0.0;
  if (forest > 0.001) {
    float farT = smoothstep(uTreeFade * 0.62, uTreeFade, dist);
    vec3 floorCol = mix(albedo * 0.55, vec3(0.025, 0.048, 0.015), 0.4);
    floorCol = mix(floorCol, vec3(0.24, 0.115, 0.03), b.steppe * 0.7);
    floorCol = mix(floorCol, vec3(0.42, 0.20, 0.20), b.blossom * 0.55);
    albedo = mix(albedo, floorCol, forest * (1.0 - farT) * 0.8);
    if (farT > 0.0) {
      float lumpKeep = 1.0 - smoothstep(2500.0, 9000.0, dist);
      vec3 lump = noised(p / 13.0) ;
      float cl = gnoise(p / 71.0);
      vec3 conifer = vec3(0.016, 0.043, 0.022), broad = vec3(0.046, 0.096, 0.020);
      vec3 canopy = mix(broad, conifer, smoothstep(0.12, 0.55, 0.78 - clim.x + cl * 0.5));
      canopy = mix(canopy, mix(vec3(0.30, 0.085, 0.015), vec3(0.42, 0.235, 0.025), smoothstep(-0.25, 0.25, cl)), b.steppe);
      canopy = mix(canopy, vec3(0.56, 0.23, 0.31), b.blossom * smoothstep(-0.35, 0.05, cl));
      canopy = mix(canopy, vec3(0.025, 0.100, 0.022), max(b.lagoon, b.karst));
      canopy *= 1.0 + lump.x * 0.42 * lumpKeep + cl * 0.22;
      canopyAmount = forest * farT;
      albedo = mix(albedo, canopy, canopyAmount);
      n = normalize(n + vec3(-lump.y, 0.0, -lump.z) * 0.42 * canopyAmount * lumpKeep);
    }
  }

  // Snow settles on whatever is high, cold and not too steep.
  float snowLine = mix(-90.0, 1510.0, smoothstep(0.21, 0.62, clim.x)) + n1 * 150.0 + n2 * 46.0 + ridge * 130.0;
  float drift = mid > 0.0 ? gnoise(vec2((p.x + p.y) / 29.0, h / 47.0)) * 0.1 + gnoise(p / 71.0 + 8.0) * 0.08 : 0.0;
  float snow = smoothstep(snowLine, snowLine + 120.0, h) * (1.0 - smoothstep(0.37, 0.66, steep - max(-ridge, 0.0) * 0.2 + n2 * 0.05 + drift * mid + d8.x * 0.05 * near));
  snow *= smoothstep(0.5, 3.0, h) * (1.0 - b.desert);
  albedo = mix(albedo, vec3(0.80, 0.845, 0.915), snow);
  albedo = mix(albedo, albedo * (0.75 + 0.2 * n2), b.desert * soil * 0.15);

  // Surface grain that catches low light.
  vec2 bump = vec2(0.0);
  if (near > 0.0) bump += d8.yz * mix(0.055, 0.17, 1.0 - soil) * near;
  if (close > 0.0) bump += d2.yz * mix(0.07, 0.13, 1.0 - soil) * close;
  bump *= 1.0 - snow * 0.8;
  float sandy = b.desert * soil;
  if (sandy > 0.01 && close > 0.0) {
    float ripple = cos((p.x * 0.8 + p.y * 0.6) * 4.2 + gnoise(p / 5.0) * 4.0);
    bump += vec2(0.8, 0.6) * ripple * 0.16 * sandy * close;
  }
  // What lies at your feet, by biome.
  float gloss = 1.0 - soil;
  if (dist < 34.0 && h > -0.5) {
    float conifer = clamp(smoothstep(0.64, 0.38, clim.x) + smoothstep(170.0, 620.0, h) * 0.65, 0.0, 1.0);
    conifer *= (1.0 - b.blossom * 0.92) * (1.0 - b.steppe * 0.7) * (1.0 - b.karst * 0.85);
    conifer = clamp(conifer + gnoise(p / 260.0 + 2.0) * 0.45, 0.0, 1.0);
    groundDetail(albedo, bump, gloss, p, dist, b, soil, forest * (1.0 - canopyAmount), beach, snow, steep, conifer);
  }
  // Fire: blackened earth, grey ash, embers where it still burns.
  vec2 scorch = scorchAt(p);
  if (scorch.x > 0.001) {
    float ash = smoothstep(-0.2, 0.7, gnoise(p / 2.3 + 3.0) + gnoise(p / 0.7) * 0.3);
    vec3 burnt = mix(vec3(0.018, 0.016, 0.015), vec3(0.15, 0.145, 0.14), ash * 0.7);
    albedo = mix(albedo, burnt, scorch.x * mix(0.6, 1.0, soil) * (1.0 - snow * 0.7));
  }
  // Rain: darker, glossier ground, and water standing in the hollows.
  float puddle = 0.0;
  if (uWet > 0.001) {
    float porous = 1.0 - snow;
    albedo *= mix(1.0, 0.58, uWet * porous);
    puddle = uWet * smoothstep(0.35, 0.7, gnoise(p / 3.1 + 17.0) * 0.6 + max(-ridge, 0.0) * 0.8 + 0.25 * uWet) * (1.0 - smoothstep(0.04, 0.12, steep)) * porous * smoothstep(0.5, 2.0, h);
    albedo *= 1.0 - puddle * 0.45;
    gloss = max(gloss, 0.45) * uWet + puddle;
    bump *= 1.0 - puddle;
  } else gloss = 0.0;
  albedo = applyGroundMarks(albedo, p, dist);
  n = normalize(n + vec3(-bump.x, 0.0, -bump.y) + faceBump * (1.0 - snow * 0.6));

  vec2 sh = shadeAt(p);
  float shadow = horizonLight(h, h, sh.r) * cloudShadow(vWorld) * birdShadow(vWorld);
  float ao = sh.g * (1.0 - 0.34 * clamp(-ridge * 1.4, 0.0, 1.0)) * (1.0 - 0.25 * canopyAmount);
  vec3 col = litSurface(albedo, n, h, shadow, ao);
  if (gloss > 0.001) {
    vec3 rv = reflect(view, n);
    float fres = 0.04 + 0.96 * pow(1.0 - max(-dot(view, n), 0.0), 5.0);
    col += sunLight(h) * shadow * pow(max(dot(rv, uSunDir), 0.0), mix(24.0, 400.0, puddle)) * gloss * mix(0.35, 3.0, puddle);
    col += skyLight(rv) * ao * fres * gloss * 0.08 / PI * (1.0 + puddle * 4.0);
  }
  if (scorch.y > 0.001) {
    float e = max(gnoise(p * 1.3 + vec2(0.0, uTime * 0.3)) * 0.6 + gnoise(p * 4.1 - uTime * 0.7) * 0.4 - 0.15, 0.0);
    col += vec3(3.2, 0.95, 0.18) * e * e * e * scorch.y * scorch.x * (0.75 + 0.25 * sin(uTime * 9.0 + p.x * 2.0 + p.y)) * 4.0;
  }

  // Backlit grass burns gold when you look into a low sun.
  float rim = pow(max(dot(view, uSunDir), 0.0), 5.0) * soil * (1.0 - snow) * (1.0 - b.desert) * (1.0 - beach) * (1.0 - scorch.x);
  col += albedo * vec3(1.5, 1.15, 0.45) * sunLight(h) * rim * shadow * 0.23;
  // Snow glints.
  if (snow > 0.2 && close > 0.0) {
    float g = step(0.992, hash12(ivec2(floor(p * 3.0)), 5u));
    col += sunLight(h) * g * pow(max(dot(reflect(view, n), uSunDir), 0.0), 6.0) * 0.8 * shadow * close * snow;
  }
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;
