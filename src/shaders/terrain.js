// The land surface: patch geometry that morphs between detail levels, and its materials.
import { COMMON } from './common.js';
import { BIOME_GLSL } from './biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from './atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from './world.js';
import { MARKS_GLSL } from './marks.js';
import { CUT_GLSL } from '../world/carving.js';
import { CUT_LOOK_GLSL } from './carved.js';
import { GROUND_DETAIL_GLSL } from './ground-detail.js';
import { GROVE_GLSL } from './grove.js';
import { GUST_GLSL } from '../world/gust.js';
import { PROVINCE_GLSL } from '../world/provinces.js';

export const TERRAIN_VS = `
${COMMON}
${CUT_GLSL}
${BIOME_GLSL}
${WORLD_GLSL}
${PROJECT_GLSL}
${GUST_GLSL}
uniform vec3 uCamPos;
uniform float uRange0;
layout(location = 0) in vec2 aGrid;
layout(location = 1) in vec4 aNode;   // origin x, origin z, size, level
out vec3 vWorld;
out float vLee;                       // how far this ground is sheltered from the wind
void main() {
  float cell = aNode.z / 32.0;
  vec2 wp = aNode.xy + aGrid * cell;
  float range = uRange0 * exp2(aNode.w);
  float morph = clamp((distance(wp, uCamPos.xz) - range * 0.87) / (range * 0.12), 0.0, 1.0);
  // Snap perimeter vertices of sub-zero carved-trench patches so they join level-0 neighbors cleanly.
  if (aNode.w < -0.5) {
    float rim = step(aGrid.x, 0.5) + step(31.5, aGrid.x) + step(aGrid.y, 0.5) + step(31.5, aGrid.y);
    if (rim > 0.5) morph = 1.0;
  }
  wp -= mod(aGrid, 2.0) * cell * morph;
  float h = terrainAt(wp, max(aNode.w + morph, finestLod(wp))).x;
  h -= cutDrop(wp) * (1.0 - smoothstep(200.0, 300.0, distance(wp, uCamPos.xz)));
  vWorld = vec3(wp.x, h, wp.y);
  // Only where the gusts are still drawn on the grass: it costs three more looks at the land.
  vLee = aNode.w < 3.5 && h > -1.0 && distance(vWorld, uCamPos) < 2400.0 ? shelterAt(vec3(wp.x, h + 0.4, wp.y)) : 0.0;
  gl_Position = project(vWorld - uCamPos);
}`;

// Ground colours, shared with grass so blades grow out of matching earth.
export const GROUND_GLSL = `
// Broad stands of grass bend with the contours. The planted blades and distant terrain use
// the same field, so dry seed heads grow out of a dry patch all the way down the hillside.
float meadowStand(vec2 p, float h, float variation) {
  vec2 along = vec2(dot(p, vec2(0.83, 0.56)) / 91.0, dot(p, vec2(-0.56, 0.83)) / 27.0);
  return smoothstep(-0.36, 0.46, gnoise(along + vec2(variation * 0.4, h * 0.019 + variation * 0.85)));
}
vec3 standColor(vec3 c, float stand, Biome b) {
  float open = (1.0 - b.desert) * (1.0 - b.frost) * (1.0 - 0.58 * b.blossom);
  vec3 fresh = c * vec3(0.72, 0.91, 1.13) + vec3(0.008, 0.011, 0.014);
  vec3 ripe = c * vec3(1.19, 0.98, 0.82) + vec3(0.040, 0.022, 0.010);
  return mix(c, mix(fresh, ripe, stand), open);
}
vec3 meadowColor(Biome b, float n1, float n2) {
  vec3 c = mix(vec3(0.055, 0.128, 0.020), vec3(0.168, 0.232, 0.034), smoothstep(-0.45, 0.5, n1 + n2 * 0.4));
  c = mix(c, vec3(0.245, 0.192, 0.050), smoothstep(0.2, 0.55, n2 - n1 * 0.5) * 0.66);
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
  // One kind gives way to the next through a mingled border, never along a drawn line.
  float k = gnoise(p / 170.0 + 7.0) + gnoise(p / 14.0) * 0.09;
  vec3 c = mix(vec3(0.86, 0.84, 0.72), vec3(0.80, 0.55, 0.04), smoothstep(0.08, 0.27, k));
  c = mix(c, vec3(0.27, 0.12, 0.60), smoothstep(0.08, 0.27, -k));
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
${PROVINCE_GLSL}
${GROUND_DETAIL_GLSL}
${MARKS_GLSL}
${GROVE_GLSL}
${GUST_GLSL}
${CUT_GLSL}
${CUT_LOOK_GLSL}
uniform float uPixelAngle;
uniform float uNight;
uniform float uTreeFade;
uniform float uSwardMean;
uniform float uTime;
uniform float uFrame;
in vec3 vWorld;
in float vLee;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;

// Rock laid onto the faces whichever way they turn, one tile every 'size' metres. Returns slope,
// height and tint; tilt gathers the slope in world axes.
vec4 rockFaces(vec3 wp, vec3 w, vec3 dx, vec3 dy, float size, out vec3 tilt) {
  float k = 1.0 / size;
  vec4 sum = vec4(0.0);
  tilt = vec3(0.0);
  if (w.x > 0.03) { vec4 s = detailAt(wp.zy * k, 0.0, dx.zy * k, dy.zy * k); sum += s * w.x; tilt += vec3(0.0, s.y, s.x) * w.x; }
  if (w.z > 0.03) { vec4 s = detailAt(wp.xy * k + 0.31, 0.0, dx.xy * k, dy.xy * k); sum += s * w.z; tilt += vec3(s.x, s.y, 0.0) * w.z; }
  if (w.y > 0.03) { vec4 s = detailAt(wp.xz * k + 0.63, 0.0, dx.xz * k, dy.xz * k); sum += s * w.y; tilt += vec3(s.x, 0.0, s.y) * w.y; }
  return sum;
}
// Stochastic rotated-tile triplanar rock for mountain faces (> 35 m where macro tiling could appear).
vec4 rockFacesHex(vec3 wp, vec3 w, vec3 dx, vec3 dy, float size, float dist, out vec3 tilt, out vec4 extra) {
  float k = 1.0 / size;
  vec4 sum = vec4(0.0);
  tilt = vec3(0.0);
  bool useHex = dist > 35.0;
  if (w.x > 0.03) {
    vec4 s = useHex && w.x > 0.35 ? detailHex(wp.zy * k, 0.0, dx.zy * k, dy.zy * k) : detailAt(wp.zy * k, 0.0, dx.zy * k, dy.zy * k);
    sum += s * w.x; tilt += vec3(0.0, s.y, s.x) * w.x;
  }
  if (w.z > 0.03) {
    vec4 s = useHex && w.z > 0.35 ? detailHex(wp.xy * k + 0.31, 0.0, dx.xy * k, dy.xy * k) : detailAt(wp.xy * k + 0.31, 0.0, dx.xy * k, dy.xy * k);
    sum += s * w.z; tilt += vec3(s.x, s.y, 0.0) * w.z;
  }
  if (w.y > 0.03) {
    vec4 s = useHex && w.y > 0.35 ? detailHex(wp.xz * k + 0.63, 0.0, dx.xz * k, dy.xz * k) : detailAt(wp.xz * k + 0.63, 0.0, dx.xz * k, dy.xz * k);
    sum += s * w.y; tilt += vec3(s.x, 0.0, s.y) * w.y;
  }
  // Single dominant-axis lookup for microAO & roughness (no macro tiling visible in scalar PBR channels).
  extra = w.x >= w.y && w.x >= w.z
    ? detailExtraAt(wp.zy * k, 0.0, dx.zy * k, dy.zy * k)
    : (w.z >= w.y
      ? detailExtraAt(wp.xy * k + 0.31, 0.0, dx.xy * k, dy.xy * k)
      : detailExtraAt(wp.xz * k + 0.63, 0.0, dx.xz * k, dy.xz * k));
  return sum;
}
// 3-step fast bilinear parallax occlusion offset along the dominant triplanar rock face (< 16 m).
vec3 rockPomOffset(vec3 bent, vec3 w, vec3 face, vec3 view, float strength) {
  float k = 1.0 / 7.3;
  float ndv = max(-dot(view, face), 0.28);
  vec3 tangStep = (view - face * dot(view, face)) / ndv * (0.12 * strength / 3.0);
  vec3 off = vec3(0.0);
  float layerH = 0.85;
  for (int i = 0; i < 3; i++) {
    vec3 q = bent + off;
    float h = w.x >= w.y && w.x >= w.z
      ? textureLod(uDetail, vec3(q.zy * k, 0.0), 0.0).b
      : (w.z >= w.y
        ? textureLod(uDetail, vec3(q.xy * k + 0.31, 0.0), 0.0).b
        : textureLod(uDetail, vec3(q.xz * k + 0.63, 0.0), 0.0).b);
    if (h >= layerH) break;
    layerH -= 0.3;
    off += tangStep;
  }
  return off;
}

void main() {
  vec3 rel = vWorld - uCamPos;
  float dist = length(rel);
  // Deep ocean floor is completely hidden by opaque water absorption in the surface composite pass.
  if (vWorld.y < -30.0) {
    oColor = vec4(0.0, 0.0, 0.0, 1.0);
    oDist = dist;
    return;
  }
  vec3 wdx = dFdx(vWorld), wdy = dFdy(vWorld);
  vec3 view = rel / dist;
  vec2 p = vWorld.xz;
  float lod = clamp(log2(max(dist * uPixelAngle * 1.5, 2.0) / 2.0), 0.0, 6.0);
  lod = max(lod, finestLod(p));
  vec4 t = terrainAt(p, lod);
  vec3 n = terrainNormal(p, lod);
  vec3 face = n;
  float h = vWorld.y;
  float steep = 1.0 - n.y;
  float ridge = t.y;
  vec2 clim = t.zw;
  Biome b = biomeAt(clim);
  // The far lands' own ground (src/world/provinces.js): how much of a giant stands here, and
  // what part of a volcano. About home there is neither, and none of this is asked.
  float giant = 0.0, lava = 0.0;
  vec3 cone = vec3(0.0);
  float farK = farLands(p);
  if (farK > 0.0) {
    vec3 prov = provinceAt(p) * farK;
    float breach;
    vec4 vent = volcanoAt(p, breach);
    if (vent.z > 0.0) {
      volcanoCone(p, vent, breach, cone);
      cone.x *= farK;
      // Lava lies in the crater and in the bed it has cut down the flank.
      lava = max(smoothstep(0.82, 0.97, cone.y), cone.z);
    }
    giant = max(prov.x, prov.y * 0.4) * (1.0 - smoothstep(0.0, 0.14, cone.x));
  }

  float n1 = gnoise(p / 290.0), n2 = gnoise(p / 53.0 + 3.0);
  float near = 1.0 - smoothstep(260.0, 1300.0, dist);
  float close = 1.0 - smoothstep(40.0, 240.0, dist);
  vec3 d8 = near > 0.0 ? noised(p / 8.5) : vec3(0.0);
  vec3 d2 = close > 0.0 ? noised(p / 1.9 + 11.0) : vec3(0.0);
  float mid = 1.0 - smoothstep(900.0, 3200.0, dist);
  float n3 = mid > 0.0 ? gnoise(p / 17.0 + 21.0) * mid : 0.0;
  float grit = mid > 0.0 ? gnoise(p / 4.3 + 17.0) * (1.0 - smoothstep(500.0, 1500.0, dist)) : 0.0;
  float slant = steep + n2 * 0.065 + n3 * 0.06 + grit * 0.055 + d8.x * 0.05 * near + smoothstep(700.0, 1700.0, h) * 0.09;
  // High on a giant little holds soil, and a volcano's cone none.
  float volcanic = smoothstep(0.2, 0.46, cone.x + n1 * 0.04);
  slant += giant * smoothstep(1500.0, 3100.0, h) * 0.15 + max(volcanic, lava) * 0.34;

  // The grove's floor (below) is asked for first: where its leaves and moss cover everything,
  // the turf under them need not be worked out at all.
  vec4 grove = dist < 700.0 ? groveAt(p) : vec4(0.0, 99.0, 0.0, 0.0);
  float groveKeep = 1.0 - smoothstep(380.0, 700.0, dist);
  float buried = smoothstep(0.9, 0.99, grove.x * (1.0 - grove.z * 0.9) * groveKeep) * step(6.5, h);

  // Close-up rock, wherever there is or might be bare stone.
  float rockKeep = 1.0 - smoothstep(1600.0, 4600.0, dist);
  vec4 fine = vec4(0.0, 0.0, 0.48, 0.5), broad = vec4(0.0, 0.0, 0.48, 0.5);
  vec4 rockExtra = vec4(1.0, 0.78, 0.0, 0.5);
  vec3 fineTilt = vec3(0.0), broadTilt = vec3(0.0);
  if (slant > 0.17 && rockKeep > 0.0) {
    vec3 w = pow(abs(n), vec3(5.0));
    w /= w.x + w.y + w.z;
    // Bent about, so the tile never shows its repeat across a mountain side.
    vec3 bent = vWorld + vec3(gnoise(vec2(p.y / 53.0, h / 37.0)), gnoise(p / 61.0 + 9.0), gnoise(vec2(p.x / 47.0 + 3.0, h / 43.0))) * 7.0;
    broad = rockFacesHex(bent, w, wdx, wdy, 47.0, dist, broadTilt, rockExtra);
    if (dist < 650.0) {
      float pomK = (1.0 - smoothstep(8.0, 16.0, dist)) * smoothstep(0.22, 0.38, slant);
      vec3 pomOff = pomK > 0.01 ? rockPomOffset(bent, w, face, view, pomK) : vec3(0.0);
      fine = rockFaces(bent + pomOff, w, wdx, wdy, 7.3, fineTilt);
    } else {
      fine = vec4(0.0, 0.0, broad.z, broad.w);
    }
  }
  float crag = fine.z * 0.45 + broad.z * 0.55;

  // Rock, banded by sediment and streaked down its faces. Skip on purely flat soil away from rocks.
  vec3 rock = vec3(0.20, 0.18, 0.15);
  vec3 rockBump = vec3(0.0);
  float strata = 0.0, seam = 0.0;
  if (slant > 0.14 || b.karst > 0.01) {
    strata = gnoise(vec2((h + n2 * 11.0 + n1 * 30.0) / 19.0, n1 * 1.7));
    seam = gnoise(vec2((h + n2 * 5.0) / 5.5, n1 * 3.0 + 5.0)) * (1.0 - smoothstep(500.0, 2400.0, dist));
    float streak = gnoise(vec2((p.x + p.y) / 13.0, h / 120.0)) * gnoise(vec2((p.x - p.y) / 31.0, h / 70.0 + 3.0));
    float massif = gnoise(p / 2300.0 + 12.0);
    float mottle = gnoise(p / 131.0 + vec2(h / 90.0, 2.0)) + n2 * 0.55;
    rock = mix(vec3(0.128, 0.114, 0.100), vec3(0.315, 0.274, 0.222), smoothstep(-0.8, 0.85, mottle + strata * 0.24 + seam * 0.16));
    rock = mix(rock, rock * vec3(1.40, 1.10, 0.80), smoothstep(0.02, 0.42, massif + strata * 0.12));
    rock = mix(rock, rock * vec3(0.76, 0.82, 0.92), smoothstep(0.1, 0.45, -massif));
    rock *= 1.0 - 0.4 * smoothstep(0.0, 0.35, streak) * smoothstep(0.25, 0.55, steep);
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
    rock *= 1.0 + d8.x * 0.16 * near;
    // Ribs, ledges and joints: crevices dark, shoulders pale, warm and cool by turns.
    float far_ = smoothstep(260.0, 1500.0, dist);
    rock *= mix(1.0, 0.42 + 1.22 * crag, rockKeep * (1.0 - 0.45 * far_));
    rock = mix(rock, rock * mix(vec3(0.84, 0.93, 1.08), vec3(1.24, 1.05, 0.82), smoothstep(0.28, 0.72, broad.w)), rockKeep);
    rockBump = (broadTilt * 1.9 + fineTilt * 1.25 * (1.0 - smoothstep(180.0, 650.0, dist))) * rockKeep;
    rockBump -= face * dot(rockBump, face);
  }
  float far_ = smoothstep(260.0, 1500.0, dist);

  // Detail laid on the faces themselves at the scale of buttresses.
  float cliff = smoothstep(0.28, 0.6, steep) * (1.0 - smoothstep(2200.0, 6500.0, dist));
  vec3 faceBump = vec3(0.0);
  if (cliff > 0.001) {
    float wx = n.x * n.x / max(n.x * n.x + n.z * n.z, 1e-4);
    float fineKeep = 1.0 - smoothstep(350.0, 1500.0, dist);
    vec3 ax = noised(vec2(p.y / 31.0, h / 19.0)), az = noised(vec2(p.x / 31.0 + 7.0, h / 19.0));
    vec3 bx = noised(vec2(p.y / 8.5 + 3.0, h / 6.0)) * fineKeep, bz = noised(vec2(p.x / 8.5 + 9.0, h / 6.0)) * fineKeep;
    vec3 cx = noised(vec2(p.y / 113.0, h / 83.0 + 5.0)), cz = noised(vec2(p.x / 113.0 + 3.0, h / 83.0 + 5.0));
    float tone = mix(az.x + bz.x * 0.7 + cz.x * 0.8, ax.x + bx.x * 0.7 + cx.x * 0.8, wx);
    rock *= 1.0 + tone * 0.22 * cliff;
    vec2 gz = az.yz * 0.22 + bz.yz * 0.13 + cz.yz * 0.2, gx = ax.yz * 0.22 + bx.yz * 0.13 + cx.yz * 0.2;
    faceBump = mix(vec3(-gz.x, -gz.y, 0.0), vec3(0.0, -gx.y, -gx.x), wx) * cliff;
  }

  // A volcano is its own rock: black basalt, ash lying grey in fans, scoria rusting toward the
  // vent and sulphur about the crater. The lava's bed is glass where it has cooled.
  if (cone.x > 0.0) {
    float flows = gnoise(p / 760.0 + 4.0) + gnoise(p / 190.0 + 1.0) * 0.5;
    vec3 basalt = mix(vec3(0.034, 0.032, 0.035), vec3(0.092, 0.085, 0.080), smoothstep(-0.5, 0.7, flows + n2 * 0.4));
    basalt = mix(basalt, vec3(0.150, 0.058, 0.034), smoothstep(0.78, 0.93, cone.x + n1 * 0.03) * (0.55 + 0.45 * smoothstep(-0.2, 0.4, flows)));
    basalt = mix(basalt, vec3(0.42, 0.37, 0.10), cone.y * (1.0 - cone.y) * 2.2 * smoothstep(0.1, 0.5, gnoise(p / 83.0 + 7.0)));
    // The faces and joints the rock already carries, kept as light and dark.
    basalt *= clamp(dot(rock, vec3(1.9)), 0.45, 1.7);
    rock = mix(rock, mix(basalt, basalt * 0.42, lava), max(volcanic, lava));
  }

  // Soil and what grows on it. Compute soil early so steep cliffs skip sward texture fetches.
  float soil = 1.0 - smoothstep(0.27, 0.355, slant + (crag - 0.52) * 0.2 * rockKeep);
  float stand = mix(0.5, meadowStand(p, t.x, n2), 1.0 - smoothstep(1100.0, 3300.0, dist));
  vec3 meadow = standColor(meadowColor(b, n1, n2), stand, b);
  meadow *= 1.0 + n3 * 0.24 + d8.x * 0.18 * near + d2.x * 0.2 * close;
  // The grain of the sward: tufts and straw close to, drifts of darker and drier grass farther.
  float swardKeep = (1.0 - smoothstep(300.0, 1100.0, dist)) * (1.0 - buried) * step(-0.5, h);
  vec3 swardTilt = vec3(0.0);
  vec4 swardExtra = vec4(1.0, 0.78, 0.0, 0.5);
  if (swardKeep > 0.0 && soil > 0.005) {
    float closeKeep = 1.0 - smoothstep(30.0, 140.0, dist);
    vec4 g1 = closeKeep > 0.0 ? detailAt(p / 2.9, 2.0, wdx.xz / 2.9, wdy.xz / 2.9) : vec4(0.0, 0.0, 0.33, 0.45);
    vec4 g2 = dist > 20.0 ? detailHex(p / 14.5 + 0.41, 2.0, wdx.xz / 14.5, wdy.xz / 14.5) : detailAt(p / 14.5 + 0.41, 2.0, wdx.xz / 14.5, wdy.xz / 14.5);
    vec4 g3 = detailAt(mat2(0.8, 0.6, -0.6, 0.8) * p / 67.0, 2.0, mat2(0.8, 0.6, -0.6, 0.8) * wdx.xz / 67.0, mat2(0.8, 0.6, -0.6, 0.8) * wdy.xz / 67.0);
    swardExtra = detailExtraAt(p / 14.5 + 0.41, 2.0, wdx.xz / 14.5, wdy.xz / 14.5);
    float lush = 1.0 - b.desert * 0.7 - b.frost * 0.4;
    // Measured once at boot against the picture's own average, so the grain neither darkens nor brightens.
    float even_ = uSwardMean;
    // The finest grain mostly lifts pale straw: its dark gaps, left strong, read as cracked mud.
    float straw = g1.z - even_;
    straw *= straw < 0.0 ? 0.42 : 0.9;
    meadow *= 1.0 + (straw * closeKeep + (g2.z - even_) * 0.72 + (g3.z - even_) * 0.62) * swardKeep * lush;
    meadow = mix(meadow, meadow * vec3(1.42, 1.2, 0.66), smoothstep(0.58, 0.82, g2.w * 0.55 + g3.w * 0.45) * 0.78 * swardKeep * (1.0 - b.desert));
    meadow = mix(meadow, meadow * vec3(0.66, 0.9, 0.8), smoothstep(0.44, 0.2, g3.w * 0.6 + g1.w * 0.4) * 0.8 * swardKeep);
    swardTilt = vec3(g1.x * 0.44 * closeKeep + g2.x * 0.42 * swardKeep, 0.0, g1.y * 0.44 * closeKeep + g2.y * 0.42 * swardKeep) * lush;
  }
  // From across the valley the hay catches light in long pale stands. Preserve their
  // gradual boundaries at the distance where individual tufts have disappeared.
  meadow *= 1.0 + (stand - 0.5) * (0.12 + 0.15 * smoothstep(22.0, 104.0, dist)) * (1.0 - b.desert);
  // High meadows thin to tundra before the snow.
  float alpine = smoothstep(treeLine(clim.x) - 60.0, treeLine(clim.x) + 340.0, h + n1 * 90.0) * (1.0 - b.desert);
  meadow = mix(meadow, vec3(0.135, 0.115, 0.068), alpine * 0.8);
  // Turf and moss caught on whatever ledges the rock offers.
  vec3 shoulder = normalize(n - rockBump * 1.2);
  float ledges = smoothstep(0.6, 0.86, shoulder.y + (fine.w - 0.5) * 0.35) * (1.0 - smoothstep(0.52, 0.72, steep)) * (1.0 - alpine) * (1.0 - b.desert) * (1.0 - b.frost) * smoothstep(3.0, 9.0, h) * rockKeep;
  rock = mix(rock, mix(meadow * 0.66, vec3(0.034, 0.068, 0.014), fine.w) * (0.55 + 0.75 * fine.z), ledges * (0.84 - 0.44 * far_));
  vec3 albedo = mix(rock, meadow, soil);
  // Loose gravel gathers in the gullies.
  float scree = smoothstep(0.12, 0.55, -ridge) * smoothstep(0.1, 0.3, steep) * (1.0 - b.karst);
  albedo = mix(albedo, mix(vec3(0.255, 0.220, 0.185), vec3(0.47, 0.24, 0.12), b.desert) * mix(1.0, 0.45 + 1.1 * fine.z, rockKeep), scree * 0.55);
  // Karst walls carry hanging forest on every ledge.
  float ledge = b.karst * smoothstep(0.02, 0.4, gnoise(vec2((p.x + p.y) / 37.0, h / 23.0)) + gnoise(p / 11.0) * 0.4 + 0.12);
  albedo = mix(albedo, vec3(0.028, 0.075, 0.022), ledge * (1.0 - soil) * 0.9);

  float flowers = flowerPatch(p, b) * soil * smoothstep(3.0, 8.0, h) * (1.0 - smoothstep(350.0, 700.0, h));
  if (flowers > 0.001) {
    // Near the feet the blooms themselves are planted, so the earth only carries a fine dusting.
    // From farther off the blooms lie in flecked drifts; an even wash of their colour reads as a
    // pane of tinted glass laid on the hill.
    float drifts = 0.42;
    if (dist < 520.0) {
      float clump = smoothstep(0.0, 0.62, gnoise(p / 3.7) + gnoise(p / 11.0 + 3.0) * 0.75);
      float fleck = smoothstep(0.1, 0.5, gnoise(p / 0.85) + gnoise(p / 2.1) * 0.4);
      drifts = mix(clump * (0.25 + 3.4 * fleck), drifts, smoothstep(150.0, 520.0, dist));
    }
    float speck = mix(smoothstep(0.3, 0.62, gnoise(p * 5.3) + gnoise(p * 1.4) * 0.35) * 0.5, 0.085 * drifts, smoothstep(7.0, 40.0, dist));
    albedo = mix(albedo, flowerColor(p, b), flowers * speck * 0.65 * (1.0 - smoothstep(900.0, 2600.0, dist) * 0.6));
  }

  // Beaches and the wet line, plus wave-washed wet coastal rock band (0..2.5 m).
  float beach = (1.0 - smoothstep(2.6, 6.2, h + n2 * 2.2)) * (1.0 - smoothstep(0.12, 0.3, steep));
  vec3 sand = mix(vec3(0.46, 0.355, 0.215), vec3(0.80, 0.69, 0.49), max(b.lagoon, b.karst));
  sand = mix(sand, vec3(0.20, 0.20, 0.205), b.frost);
  albedo = mix(albedo, sand * (1.0 + d2.x * 0.12 * close + gnoise(p / 6.7 + 2.0) * 0.09 * close), beach);
  albedo *= mix(1.0, 0.5, 1.0 - smoothstep(0.2, 1.7, h));
  float wetSand = beach * (1.0 - smoothstep(0.12, 0.85, h + gnoise(p / 3.3) * 0.18)) * step(-0.05, h);
  float wetRock = (1.0 - soil) * (1.0 - beach) * (1.0 - smoothstep(0.4, 2.5, h + gnoise(p / 3.7) * 0.55)) * smoothstep(-0.35, 0.05, h);
  albedo *= mix(1.0, 0.58, wetRock);
  // Under water: pale bed fading into weed; in the shallows, gravel and round stones.
  vec2 bedBump = vec2(0.0);
  if (h < 0.25) {
    vec3 bed = mix(sand * 0.8, vec3(0.045, 0.095, 0.065), smoothstep(-0.2, 0.35, gnoise(p / 37.0) + gnoise(p / 11.0) * 0.4) * smoothstep(0.9, 2.6, -h));
    if (dist < 420.0 && h > -3.0) {
      // Cobbles rounded by the water, in drifts, with sand lying between.
      vec2 q = p + vec2(gnoise(p / 1.7), gnoise(p / 1.7 + 9.0)) * 0.35;
      // Single stones are smaller than a pixel a couple of hundred metres off.
      float stoneKeep = 1.0 - smoothstep(130.0, 220.0, dist);
      vec4 s = stoneKeep > 0.0 ? groundCells(q * 1.9, 83u) : vec4(1.0, 1.0, 0.0, 0.0);
      float stone = stoneKeep > 0.0 ? (1.0 - smoothstep(0.2, 0.34, s.x * (1.0 + 0.5 * gnoise(q * 3.0)))) * step(s.y, 0.72) * stoneKeep : 0.0;
      vec4 s2 = dist < 90.0 ? groundCells(q * 4.7 + 11.0, 89u) : vec4(1.0, 1.0, 0.0, 0.0);
      float grit = (1.0 - smoothstep(0.16, 0.3, s2.x)) * step(s2.y, 0.6) * (1.0 - smoothstep(30.0, 90.0, dist));
      float drift = smoothstep(-0.35, 0.25, gnoise(p / 5.3 + 3.0) + gnoise(p / 1.9) * 0.4);
      vec3 cobble = mix(vec3(0.085, 0.082, 0.07), vec3(0.50, 0.36, 0.2), fract(s.y * 7.3));
      cobble = mix(cobble, vec3(0.34, 0.14, 0.07), step(0.8, fract(s.y * 19.0)));
      bed = mix(bed, cobble * (1.15 - s.x * 1.7), stone * drift);
      bed = mix(bed, mix(vec3(0.07, 0.07, 0.06), vec3(0.62, 0.52, 0.36), fract(s2.y * 11.0)), grit * 0.8);
      // Weed trailing over the deeper stones, and long beds of it and bars of pale gravel drawn
      // out by the current, so the shallows have a shape from the air.
      bed = mix(bed, vec3(0.035, 0.095, 0.022), smoothstep(0.28, 0.5, gnoise(p / 2.7 + 21.0) + gnoise(p * 1.9) * 0.2) * smoothstep(0.3, 0.9, -h) * 0.8);
      float drawn = gnoise(vec2(p.x / 8.5 + gnoise(p / 23.0) * 1.3, p.y / 31.0)) + gnoise(vec2(p.x / 3.1, p.y / 12.0) + 5.0) * 0.45;
      bed = mix(bed, vec3(0.028, 0.072, 0.026), smoothstep(0.2, 0.52, drawn) * smoothstep(0.25, 0.7, -h) * 0.72);
      bed = mix(bed, bed * 1.35 + vec3(0.05, 0.035, 0.012), smoothstep(0.18, 0.5, -drawn) * 0.75);
      bedBump = s.zw * stone * drift * 0.5;
    }
    albedo = mix(albedo, bed, smoothstep(0.3, 3.5, -h) + (1.0 - smoothstep(-0.12, 0.22, h)) * step(h, 0.25) * (1.0 - smoothstep(0.3, 3.5, -h)));
  }

  // Forest: dark moss under the near trees, a lumpy canopy far away.
  float forest = treeStands(p, t, steep, b);
  float canopyAmount = 0.0;
  if (forest > 0.001) {
    float farT = smoothstep(uTreeFade * 0.72, uTreeFade, dist);
    vec3 floorCol = mix(albedo * 0.55, vec3(0.025, 0.048, 0.015), 0.4);
    floorCol = mix(floorCol, vec3(0.24, 0.115, 0.03), b.steppe * 0.7);
    floorCol = mix(floorCol, vec3(0.42, 0.20, 0.20), b.blossom * 0.55);
    albedo = mix(albedo, floorCol, forest * (1.0 - farT) * 0.8);
    if (farT > 0.0) {
      float lumpKeep = 1.0 - smoothstep(4500.0, 14000.0, dist);
      vec3 lump = noised(p / 13.0);
      float cl = gnoise(p / 71.0);
      vec3 conifer = vec3(0.022, 0.056, 0.024), broadleaf = vec3(0.054, 0.112, 0.020);
      float pineShare = coniferShare(p, h, clim, b);
      vec3 canopy = mix(broadleaf, conifer, clamp(pineShare + cl * 0.22, 0.0, 1.0));
      canopy = mix(canopy, mix(vec3(0.32, 0.095, 0.015), vec3(0.46, 0.25, 0.025), smoothstep(-0.25, 0.25, cl)), b.steppe);
      canopy = mix(canopy, vec3(0.58, 0.25, 0.33), b.blossom * smoothstep(-0.35, 0.05, cl));
      canopy = mix(canopy, vec3(0.030, 0.110, 0.024), max(b.lagoon, b.karst));
      canopy *= 1.0 + lump.x * 0.42 * lumpKeep + cl * 0.22;
      canopyAmount = forest * farT;
      albedo = mix(albedo, canopy, canopyAmount);
      n = normalize(n + vec3(-lump.y, 0.0, -lump.z) * 0.42 * canopyAmount * lumpKeep);
    }
  }

  // Snow settles on whatever is high, cold and not too steep.
  // The far lands' giants carry their snow far higher than home's hills, so that rock stands
  // between their forests and their ice; a volcano keeps a cap of it, and none where it is hot.
  float snowHeight = snowLine(clim.x) + n1 * 150.0 + n2 * 46.0 + ridge * 130.0 + giant * 2300.0 + smoothstep(0.1, 0.45, cone.x) * 3500.0 + lava * 9000.0;
  float drift = mid > 0.0 ? gnoise(vec2((p.x + p.y) / 29.0, h / 47.0)) * 0.1 + gnoise(p / 71.0 + 8.0) * 0.08 : 0.0;
  float snow = smoothstep(snowHeight, snowHeight + 120.0, h) * (1.0 - smoothstep(0.37, 0.66, steep - max(-ridge, 0.0) * 0.2 + n2 * 0.05 + drift * mid + d8.x * 0.05 * near - (crag - 0.5) * 0.18 * rockKeep));
  snow *= smoothstep(0.5, 3.0, h) * (1.0 - b.desert);
  albedo = mix(albedo, vec3(0.80, 0.845, 0.915), snow);
  albedo = mix(albedo, albedo * (0.75 + 0.2 * n2), b.desert * soil * 0.15);

  // Surface grain that catches low light.
  vec2 bump = bedBump;
  if (near > 0.0) bump += d8.yz * mix(0.05, 0.1, 1.0 - soil) * near;
  if (close > 0.0) bump += d2.yz * mix(0.06, 0.08, 1.0 - soil) * close;
  // Flat sand shows every bump under a low sun, so it carries only gentle ones.
  bump *= 1.0 - beach * 0.72;
  bump += swardTilt.xz * soil * (1.0 - beach) * 1.25;
  bump *= 1.0 - snow * 0.8;
  float sandy = b.desert * soil;
  if (sandy > 0.01 && close > 0.0) {
    float ripple = cos((p.x * 0.8 + p.y * 0.6) * 4.2 + gnoise(p / 5.0) * 4.0);
    bump += vec2(0.8, 0.6) * ripple * 0.16 * sandy * close;
  }
  // What lies at your feet, by biome.
  float gloss = 1.0 - soil;
  if (dist < 46.0 && h > -0.5 && buried < 0.999) {
    float conifer = coniferShare(p, h, clim, b);
    groundDetail(albedo, bump, gloss, p, dist, wdx.xz, wdy.xz, b, soil, forest * (1.0 - canopyAmount), beach, snow, steep, conifer);
  }
  // The grove's floor: humus and fallen leaves, moss where the shade is deepest, and the way
  // trodden in from the ford.
  float groveShade = 0.0;
  if (dist < 700.0) {
    if (grove.x > 0.001 || grove.y < 3.2) {
      float keep = groveKeep;
      float shade = grove.x * (1.0 - grove.z * 0.9) * (1.0 - beach);
      groveShade = shade * keep;
      vec4 e = detailAt(p / 2.35, 1.0, wdx.xz / 2.35, wdy.xz / 2.35);
      // The broad second picture is soft by nature, so a plain reading of it serves.
      float soft = max(log2(max(length(wdx.xz), length(wdy.xz)) * 1024.0 / 6.1) - 1.3, 0.0);
      vec4 s6 = textureLod(uDetail, vec3(mat2(0.6, 0.8, -0.8, 0.6) * p / 6.1, 1.0), soft);
      vec4 e2 = vec4((s6.rg - 0.5) * 2.0, s6.b, s6.a);
      vec3 humus = mix(vec3(0.036, 0.025, 0.014), vec3(0.105, 0.07, 0.036), e.z * 1.4);
      float leaf = detailExtraAt(p / 2.35, 1.0, wdx.xz / 2.35, wdy.xz / 2.35).b;
      vec3 leafCol = mix(vec3(0.17, 0.082, 0.022), vec3(0.37, 0.235, 0.05), fract(e.w * 3.7));
      leafCol = mix(leafCol, vec3(0.095, 0.12, 0.025), step(0.62, fract(e.w * 9.1)));
      vec3 litter = mix(humus, leafCol * (0.55 + 0.85 * e.z), leaf);
      float cushion = gnoise(p / 2.6 + 5.0) + gnoise(p / 0.8 + 1.0) * 0.34 + (e2.z - 0.45) * 0.7 + (shade - 0.75) * 0.7;
      float moss = smoothstep(-0.02, 0.26, cushion);
      vec3 mossCol = mix(vec3(0.030, 0.070, 0.008), vec3(0.135, 0.215, 0.026), clamp(e2.z * 1.1 + gnoise(p * 7.0) * 0.28, 0.0, 1.0));
      vec3 under = mix(litter, mossCol, moss);
      albedo = mix(albedo, under, shade * 0.94 * keep);
      vec2 fuzz = dist < 30.0 ? vec2(gnoise(p * 6.0), gnoise(p * 6.0 + 7.0)) * 0.12 * (1.0 - smoothstep(20.0, 30.0, dist)) : vec2(0.0);
      bump = mix(bump, mix(e.xy * 0.85, e2.xy * 0.5 + fuzz, moss), shade * keep);
      // Worn narrow, ragged where tufts push back into it.
      float way = (1.0 - smoothstep(0.5, 1.55, grove.y + gnoise(p / 0.85) * 0.36 + gnoise(p / 0.27) * 0.16 + (e.z - 0.4) * 0.6)) * keep * (1.0 - beach);
      if (way > 0.001) {
        float stone = smoothstep(0.4, 0.56, e.z) * (1.0 - leaf) * smoothstep(0.1, 0.6, gnoise(p / 1.3 + 31.0) + 0.2);
        vec3 earth = mix(vec3(0.13, 0.085, 0.047), vec3(0.285, 0.198, 0.115), smoothstep(-0.45, 0.55, gnoise(p / 1.9) + (e2.z - 0.4) * 0.8));
        earth *= 0.86 + 0.3 * gnoise(p * 4.3) * 0.7 + (e.z - 0.35) * 0.7;
        earth = mix(earth, vec3(0.22, 0.19, 0.15) * (0.55 + 0.9 * e.z), stone * 0.75);
        earth = mix(earth, leafCol * (0.6 + 0.7 * e.z), leaf * step(0.68, fract(e.w * 5.3)) * 0.75);
        albedo = mix(albedo, earth, way);
        bump = mix(bump, e.xy * 0.55 + d2.yz * 0.07, way);
      }
      gloss *= 1.0 - shade;
    }
  }
  // A gust front running through the sward lays it over and shows its pale side.
  float sward = soil * (1.0 - snow) * (1.0 - beach) * (1.0 - b.desert * 0.7) * smoothstep(1.5, 4.0, h) * (1.0 - groveShade) * (1.0 - smoothstep(1300.0, 2300.0, dist));
  if (sward > 0.01) {
    float gust = gustAt(p, uTime) * (1.0 - vLee) * (1.0 - forest * 0.75);
    if (gust > 0.01) {
      // Ragged at its edges, and the ragged shape travels with it.
      float tatter = 0.72 + 0.55 * gnoise((p - BREEZE * uTime * 15.0) / vec2(9.0, 9.0) + 4.0);
      float laid = smoothstep(0.05, 0.72, gust * tatter) * sward;
      albedo = mix(albedo, albedo * vec3(1.4, 1.42, 1.65) + vec3(0.034, 0.047, 0.03), laid * (0.5 + 0.28 * smoothstep(20.0, 140.0, dist)));
      bump += BREEZE * laid * 0.07;
    }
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
    puddle = uWet * smoothstep(0.35, 0.7, gnoise(p / 3.1 + 17.0) * 0.6 + max(-ridge, 0.0) * 0.8 + 0.25 * uWet) * (1.0 - smoothstep(0.04, 0.12, steep)) * porous * smoothstep(0.5, 2.0, h) * (1.0 - b.desert * 0.85);
    albedo *= 1.0 - puddle * 0.45;
    gloss = max(gloss * 0.35, 0.45) * uWet + puddle;
    bump *= 1.0 - puddle;
  } else {
    // Keep subtle dry-weather mineral/rock sheen instead of pure Lambertian matte clay.
    gloss *= 0.24 * (1.0 - snow * 0.6) + snow * 0.18;
  }
  vec3 unmarked = albedo;
  albedo = applyGroundMarks(albedo, p, dist);
  n = normalize(n + vec3(-bump.x, 0.0, -bump.y) + faceBump * (1.0 - snow * 0.6) - rockBump * (1.0 - soil) * (1.0 - snow * 0.7));

  vec2 sh = shadeAt(p);
  float cloud = cloudShadow(vWorld);
  float open_ = horizonLight(h, h, sh.r) * cloud;
  // Where the ground leans away from the sun a single tree would stripe a whole hillside; those
  // slopes get little direct light anyway. Level ground keeps its long evening shadows.
  vec3 key = uSunDir.y > -0.04 ? uSunDir : uMoonDir;
  float square = dot(face, key);
  float heeding = smoothstep(0.015, 0.09, square) * smoothstep(0.2, 0.72, square / max(key.y, 0.06));
  float mapped = open_ * heeding > 0.01 && h > -0.5 ? keyShadow(vWorld, vec3(0.0), 0.0, ign(gl_FragCoord.xy, uFrame) * TAU) : 1.0;
  float shadow = open_ * mix(1.0, mapped, heeding);
  float ao = sh.g * (1.0 - 0.34 * clamp(-ridge * 1.4, 0.0, 1.0)) * (1.0 - 0.25 * canopyAmount);
  ao *= mix(1.0, 0.62 + 0.76 * min(crag, 0.6), (1.0 - soil) * rockKeep * (1.0 - snow));
  ao *= mix(1.0, mix(rockExtra.r, swardExtra.r, soil), max(rockKeep * (1.0 - soil), swardKeep * soil) * (1.0 - snow) * 0.42);
  ao *= 1.0 - 0.18 * groveShade;
  shadow *= dressCut(albedo, n, gloss, ao, unmarked, p, dist, dist * uPixelAngle);
  // Physically calibrated PBR roughness driven by paired detail atlas + wetness + snow + coastal splash.
  float rough = mix(rockExtra.g, mix(swardExtra.g, 0.88, 1.0 - swardKeep), soil);
  rough = mix(rough, 0.72, beach * (1.0 - snow));
  rough = mix(rough, 0.44, snow);
  rough = mix(rough, 0.18, wetRock * (1.0 - snow));
  rough = mix(rough, min(rough, 0.46), clamp(gloss * 0.55, 0.0, 1.0));
  if (uWet > 0.001) {
    rough = mix(rough, max(0.16, rough * 0.48), uWet * (1.0 - snow));
    rough = mix(rough, 0.055, puddle);
  }
  rough = mix(rough, 0.11, wetSand);
  // Basalt and ash are dull: nothing of the sky shows in them.
  rough = mix(rough, 0.93, volcanic * (1.0 - snow));
  vec3 sunCol = sunLight(h);
  vec3 col = litPBR(albedo, n, view, h, shadow, ao, rough, 0.0);
  // Light thrown back off the sunlit land round about warms the shade, more on faces turned aside.
  col += albedo * vec3(0.74, 0.66, 0.42) * sunCol * max(uSunDir.y, 0.0) * (0.018 + 0.03 * (1.0 - n.y)) * ao * (1.0 - 0.6 * shadow) * (0.35 + 0.65 * cloud);
  // Mirror-smooth puddles and wet shoreline sand reflect the crisp horizon sky directly.
  float mirrorWet = max(wetSand, puddle);
  if (mirrorWet > 0.01) {
    vec3 wn = normalize(mix(n, vec3(0.0, 1.0, 0.0), wetSand > puddle ? 0.6 : 0.88));
    vec3 rv = reflect(view, wn);
    rv.y = abs(rv.y);
    float fres = 0.03 + 0.97 * pow(1.0 - max(-dot(view, wn), 0.0), 5.0);
    col = mix(col, skyRadiance(normalize(rv)) * uSunE * mix(0.55, 1.0, shadow) + col * 0.35, mirrorWet * fres * 0.72);
    col += sunCol * shadow * pow(max(dot(rv, uSunDir), 0.0), mix(160.0, 380.0, puddle)) * mirrorWet * 1.1;
  }
  if (scorch.y > 0.001) {
    float e = max(gnoise(p * 1.3 + vec2(0.0, uTime * 0.3)) * 0.6 + gnoise(p * 4.1 - uTime * 0.7) * 0.4 - 0.15, 0.0);
    col += vec3(3.2, 0.95, 0.18) * e * e * e * scorch.y * scorch.x * (0.75 + 0.25 * sin(uTime * 9.0 + p.x * 2.0 + p.y)) * 4.0;
  }

  // Lava: a skin of dark crust, forever cracking, over rock that gives its own light.
  if (lava > 0.001) {
    float creep = uTime * 0.021;
    float plates = gnoise(p / 37.0 + vec2(creep, -creep * 0.6)) + gnoise(p / 11.0 - vec2(creep * 1.7, creep)) * 0.5;
    float cracks = pow(1.0 - min(abs(plates) * 1.6, 1.0), 5.0);
    // From far off the cracks are finer than a pixel: the bed glows evenly, as embers do.
    float seen = smoothstep(900.0, 7000.0, dist);
    // Molten in the crater's lake and in the river's core high on the cone. Lower down the
    // flow has skinned over, and only its cracks are bright.
    float molten = max(smoothstep(0.82, 0.97, cone.y), cone.z * cone.z * smoothstep(0.22, 0.6, cone.x));
    float streaks = 0.55 + 0.45 * gnoise(p / 380.0 + vec2(creep * 0.3, 0.0));
    float heat = mix(cracks * (0.22 + 0.78 * molten) + molten * 0.22 * (0.5 + 0.5 * gnoise(p / 90.0 + creep)), (0.012 + 0.5 * molten) * streaks, seen);
    heat *= 0.85 + 0.15 * sin(uTime * 1.3 + plates * 7.0);
    col += mix(vec3(2.2, 0.2, 0.02), vec3(4.2, 1.5, 0.22), clamp(heat * 1.4, 0.0, 1.0)) * heat * lava * mix(5.5, 3.2, seen);
  }

  // Backlit grass burns gold when you look into a low sun.
  float rim = pow(max(dot(view, uSunDir), 0.0), 5.0) * soil * (1.0 - snow) * (1.0 - b.desert) * (1.0 - beach) * (1.0 - scorch.x) * (1.0 - groveShade * 0.7);
  col += albedo * vec3(1.55, 1.18, 0.46) * sunCol * rim * shadow * 0.27;
  // Sun-grazed ridge shoulders catch warm atmospheric rim light, separating distant mountain layers.
  float crest = smoothstep(0.04, 0.58, ridge) * (1.0 - smoothstep(180.0, 5400.0, dist) * 0.35) * smoothstep(20.0, 180.0, dist);
  float graze = pow(1.0 - max(-dot(view, n), 0.0), 2.5) * (0.35 + 0.65 * pow(max(dot(view, uSunDir), 0.0), 3.0));
  col += sunCol * mix(vec3(0.95, 0.88, 0.76), vec3(1.08, 0.74, 0.42), 1.0 - smoothstep(0.05, 0.42, uSunDir.y)) * crest * graze * shadow * 0.085;
  // View-dependent sub-pixel snow micro-facet glints.
  if (snow > 0.2 && dist < 85.0) {
    float snowFade = (1.0 - smoothstep(35.0, 85.0, dist)) * snow * shadow;
    vec2 cell1 = floor(p * 11.0 + view.xz * 1.4);
    vec2 cell2 = floor(p * 27.0 - view.xz * 2.1);
    vec3 f1 = normalize(vec3((hash12(ivec2(cell1), 5u) - 0.5) * 0.9, 1.0, (hash12(ivec2(cell1), 17u) - 0.5) * 0.9));
    vec3 f2 = normalize(vec3((hash12(ivec2(cell2), 29u) - 0.5) * 1.1, 1.0, (hash12(ivec2(cell2), 43u) - 0.5) * 1.1));
    vec3 hVec = normalize(uSunDir - view);
    float sp1 = pow(max(dot(f1, hVec), 0.0), 180.0) * step(0.86, hash12(ivec2(cell1), 61u));
    float sp2 = pow(max(dot(f2, hVec), 0.0), 260.0) * step(0.88, hash12(ivec2(cell2), 73u)) * (1.0 - smoothstep(14.0, 38.0, dist));
    col += sunCol * vec3(0.95, 0.98, 1.12) * (sp1 * 1.4 + sp2 * 2.2) * snowFade;
  }
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;
