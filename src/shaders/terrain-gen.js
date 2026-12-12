// The one definition of the land. Rendering, shadows, trees and collision all read its output.
import { BLUE_HOLE_GLSL } from '../world/blue-holes.js';
import { COMMON } from './common.js';
import { BIOME_GLSL } from './biome.js';

// The land itself, as functions; the clipmap pass and the habitat map both use them.
export const LAND_GLSL = `${BLUE_HOLE_GLSL}
uniform bool uSurvey;
// Octaves damped where the slope has already built up: sharp crests, calm valley floors.
float erodedFbm(vec2 x, int octaves) {
  float a = 0.0, b = 1.0;
  vec2 d = vec2(0.0);
  for (int i = 0; i < octaves; i++) {
    vec3 n = noised(x);
    d += n.yz;
    a += b * n.x / (1.0 + dot(d, d));
    b *= 0.5;
    x = OCT * x + vec2(5.31, 1.97);
  }
  return a;
}

float ridged(vec2 p, int octaves) {
  float a = 0.5, s = 0.0, prev = 1.0;
  for (int i = 0; i < octaves; i++) {
    float n = 1.0 - abs(gnoise(p));
    n *= n;
    s += n * a * prev;
    prev = saturate1(n * 1.5);
    p = OCT * p + vec2(1.7, 9.2);
    a *= 0.52;
  }
  return s;
}

float broadShape(vec2 p, int octaves) {
  vec2 wp = p + vec2(fbm(p / 4300.0, 3), fbm(p / 4300.0 + 7.7, 3)) * 1250.0;
  float cont = fbm(wp / 14000.0 + vec2(0.37, 1.91), 4);
  // Home: a broad bay ringed by peaks, with gaps that lead out into the world.
  float homeDist = length(wp);
  float bay = exp(-dot(wp, wp) / (2.0 * 2500.0 * 2500.0));
  float ring = exp(-pow((homeDist - 5600.0) / 2100.0, 2.0)) * smoothstep(-0.2, 0.34, gnoise(wp / 3100.0 + 4.4) + 0.4 * gnoise(wp / 1500.0 + 1.0));
  cont = mix(cont, -0.27, smoothstep(0.08, 0.72, bay)) + ring * 0.2;
  float land = smoothstep(-0.20, 0.14, cont);
  float h = mix(-210.0, 48.0, land) + cont * 150.0;
  float range = smoothstep(-0.14, 0.30, fbm(wp / 7600.0 + vec2(17.1, 5.3), 3));
  range = max(range * (1.0 - bay), ring * 0.8) * smoothstep(-0.24, 0.02, cont);
  h += erodedFbm(wp / 1650.0 + 3.0, min(octaves, 4)) * 105.0 * mix(0.35, 1.0, land) * (1.0 - 0.7 * smoothstep(0.2, 0.8, bay));
  if (range > 0.001) {
    float r = ridged(wp / 4700.0 + 2.3, octaves);
    float m = erodedFbm(wp / 3200.0 + 9.0, octaves);
    h += range * (r * r * 1560.0 + r * 300.0 + m * 400.0);
  }
  // Long inlets cut the land into fjords and passes.
  float channel = 1.0 - smoothstep(0.015, 0.26, abs(gnoise(wp / 5600.0 + 8.3) + 0.3 * gnoise(wp / 1900.0 + 2.2)));
  h = mix(h, min(h, -34.0), channel * channel * (1.0 - 0.35 * smoothstep(0.2, 0.6, gnoise(wp / 7400.0 + 3.0))));
  return h;
}

vec3 gullyCells(vec2 p, vec2 dir) {
  vec2 ip = floor(p), fp = p - ip;
  vec3 acc = vec3(0.0);
  float total = 0.0;
  for (int j = -2; j <= 1; j++) {
    for (int i = -2; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec2 jitter = hash22(ivec2(ip - o), 91u) * 0.5;
      vec2 pp = fp + o - jitter;
      float w = exp(-dot(pp, pp) * 2.0);
      float mag = dot(pp, dir) * TAU;
      acc += vec3(cos(mag), -sin(mag) * dir) * w;
      total += w;
    }
  }
  return acc / total;
}

// Branching drainage carved along the slope of the broad shape.
float gullies(vec2 p, vec2 grad, float texel) {
  vec2 dir = vec2(grad.y, -grad.x) * 2.1;
  float len = length(dir);
  if (len > 2.0) dir *= 2.0 / len;
  vec3 h = vec3(0.0);
  float a = 0.5, f = 1.0;
  for (int i = 0; i < 5; i++) {
    float fade = smoothstep(texel * 2.4, texel * 6.0, 900.0 / f);
    if (fade <= 0.0) break;
    h += gullyCells(p / 900.0 * f, dir + vec2(h.z, -h.y) * 0.55) * vec3(1.0, f, f) * a * fade;
    a *= 0.5;
    f *= 2.0;
  }
  return h.x;
}

float karstPillars(vec2 p) {
  vec2 g = p / 240.0;
  ivec2 base = ivec2(floor(g));
  vec2 f = fract(g);
  float wobble = gnoise(p / 61.0) * 0.085 + gnoise(p / 21.0) * 0.032;
  float h = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      ivec2 c = base + ivec2(x, y);
      vec4 r = hash42(c, 31u);
      if (r.w < 0.3) continue;
      vec2 center = vec2(float(x), float(y)) + 0.2 + 0.6 * r.xy;
      float radius = 0.15 + 0.27 * r.z * r.z;
      float d = length(f - center) + wobble;
      float tall = 80.0 + 400.0 * pow(hash12(c, 57u), 1.7);
      float side = smoothstep(radius * 1.12, radius * 0.76, d);
      float crown = 1.0 - 0.16 * smoothstep(0.0, radius, d);
      h = max(h, side * crown * tall);
    }
  }
  return h;
}

float terrace(float h, float stepH, float soft) {
  float k = h / stepH;
  return (floor(k) + smoothstep(0.5 - soft, 0.5 + soft, fract(k))) * stepH;
}

vec4 land(vec2 p, float texel) {
  vec2 clim = climateAt(p);
  Biome b = biomeAt(clim);
  int octaves = int(clamp(floor(log2(2900.0 / (texel * 2.0))) + 1.0, 3.0, 9.0));

  float h = broadShape(p, octaves);
  float e = 70.0;
  float h0 = broadShape(p, 4);
  vec2 grad = vec2(broadShape(p + vec2(e, 0.0), 4) - h0, broadShape(p + vec2(0.0, e), 4) - h0) / e;
  float slope = length(grad);

  float ridge = 0.0;
  float carve = smoothstep(0.03, 0.40, slope) * smoothstep(8.0, 260.0, h) * (1.0 - b.lagoon) * (1.0 - b.karst);
  if (carve > 0.001) {
    float g = gullies(p, grad, texel);
    ridge = g * carve;
    h += (g - 0.38) * 108.0 * carve * (1.0 - 0.45 * b.desert);
  }

  if (b.lagoon > 0.001) {
    float isle = fbm(p / 760.0 + 4.0, 5);
    float atoll = 1.0 - abs(gnoise(p / 1900.0 + 8.0));
    float low = h * 0.13 - 17.0 + max(isle, 0.0) * 120.0 + pow(atoll, 6.0) * 24.0;
    h = mix(h, low, b.lagoon);
  }
  if (b.desert > 0.001) {
    float mesaBase = h * 0.72 + 45.0 + max(fbm(p / 1300.0 + 31.0, 4), 0.0) * 380.0;
    float mesa = terrace(mesaBase, 135.0, 0.11);
    mesa += (terrace(mesaBase + 30.0 * gnoise(p / 300.0), 34.0, 0.2) - mesaBase) * 0.45;
    vec2 q = vec2(p.x * 0.86 + p.y * 0.5, p.y * 0.86 - p.x * 0.5) + fbm(p / 600.0, 3) * 220.0;
    float dune = 1.0 - abs(gnoise(vec2(q.x / 150.0, q.y / 520.0)));
    mesa += dune * dune * dune * 17.0 * (1.0 - smoothstep(90.0, 220.0, mesaBase));
    h = mix(h, h < -30.0 ? h : mesa, b.desert);
  }
  if (b.karst > 0.001) {
    float cluster = smoothstep(-0.22, 0.12, fbm(p / 1500.0 + 61.0, 3));
    float sea = min(h * 0.22, 40.0) - 20.0 + fbm(p / 420.0, 3) * 22.0;
    float peaks = karstPillars(p) * cluster;
    h = mix(h, sea + peaks, b.karst);
  }
  if (b.frost > 0.001) h = mix(h, h * 1.12 + 14.0, b.frost);

  // Steep faces break into buttresses and ledges that catch light, grass and snow.
  float wall = smoothstep(0.45, 1.05, slope) * smoothstep(12.0, 90.0, h) * (1.0 - b.karst) * (1.0 - b.lagoon);
  if (wall > 0.001) {
    float rib = 1.0 - abs(gnoise(p / 165.0 + 4.0) + 0.35 * gnoise(p / 61.0));
    h += (rib * rib - 0.45) * 74.0 * wall;
    float k = h + gnoise(p / 240.0) * 80.0 + gnoise(p / 97.0 + 3.0) * 31.0;
    h += (terrace(k, 92.0, 0.34) - k) * 0.34 * wall * smoothstep(-0.2, 0.35, gnoise(p / 520.0 + 9.0));
  }

  // Broad, soft shores.
  float shore = abs(h) / 26.0;
  if (shore < 1.0) h = sign(h) * pow(shore, 1.55) * 26.0;

  // Fine relief down to the sampling limit.
  float wl = 230.0, amp = 9.0;
  float rough = 0.35 + saturate1(slope * 1.8);
  for (int i = 0; i < 7; i++) {
    float fade = smoothstep(texel * 2.2, texel * 5.0, wl);
    if (fade <= 0.0) break;
    h += gnoise(p / wl + float(i) * 13.17) * amp * fade * rough * smoothstep(-2.0, 14.0, abs(h));
    wl *= 0.5;
    amp *= 0.54;
  }

  // Patch reefs rise along the rims of long submarine canyons. Both the probe used
  // by the swimmer and the clipmap used to draw the reef go through this function.
  if (h < -8.0) {
    float ocean = smoothstep(8.0, 85.0, -h);
    vec2 q = p + vec2(gnoise(p / 690.0), gnoise(p / 560.0 + 7.3)) * 110.0;
    float shelf = abs(sin(q.x * 0.0084 + 1.55 * sin(q.y * 0.0047)));
    float cleft = 1.0 - smoothstep(0.09, 0.78, shelf);
    float spur = gnoise(p / 105.0 + 3.7) * 10.0 + gnoise(p / 34.0) * 3.5;
    float reef = -23.0 + spur - 45.0 * (1.0 - shelf) - cleft * (96.0 - h * 2.25);
    // Detached mesas interrupt the long trenches. A few summits catch shifting
    // sunlight while their basalt foot remains far down in the twilight zone.
    vec2 bank = (q - p) * 0.32 + p;
    vec2 bankCell = floor(bank / 230.0);
    vec4 bankSeed = hash42(ivec2(bankCell), 5909u);
    vec2 bankCentre = (bankCell + 0.30 + bankSeed.xy * 0.40) * 230.0;
    float bankRadius = 23.0 + 26.0 * bankSeed.z;
    float bankEdge = length((bank-bankCentre) * vec2(1.0,0.72)) / bankRadius + spur * 0.007;
    float bankMask = 1.0 - smoothstep(0.28,1.0,bankEdge);
    float peak = -11.0 - 44.0 * bankSeed.w + spur * 0.48;
    reef = mix(reef, max(reef,peak), bankMask);

    // Offshore basins cut across the closer-spaced fold belts. Rivers and the
    // home shelf keep their relief. Only the submerged continental margin opens.
    float margin = smoothstep(82.0,178.0,-h) * smoothstep(2000.0,3600.0,length(p));
    if (margin > 0.0) {
      // The long coast bends with the regional field; shorter folds notch its rim.
      float province = gnoise(q/3300.0 + vec2(4.7,6.01)) +
                       0.27 * gnoise(q/920.0 + vec2(13.12,2.22));
      if (province > 0.09) {
        float escarpment = smoothstep(0.09,0.34,province);
        float apron = smoothstep(0.29,0.57,province);
        float folds = gnoise(q/410.0 + 3.8);
        float plain = 2.1*h - 123.0 - 132.0*apron + 38.0*folds + 1.3*spur;
        // A few drowned headlands stand in the open basin. The older submarine
        // valleys continue through them, leaving gaps in their long shoulders.
        vec2 provinceCell = floor(q/1530.0);
        vec4 headland = hash42(ivec2(provinceCell),7289u);
        if (headland.w > 0.38) {
          vec2 centre = (provinceCell + 0.30 + 0.40*headland.xy)*1530.0;
          vec2 offset = q-centre;
          float angle = headland.z*TAU;
          vec2 axis = vec2(cos(angle),sin(angle));
          vec2 along = vec2(dot(offset,axis),dot(offset,vec2(-axis.y,axis.x)));
          float shoulder = length(along*vec2(0.71,1.18))/(160.0+80.0*headland.w) + 0.12*folds;
          float crest = -54.0-82.0*headland.z+16.0*folds;
          plain = mix(plain,max(plain,crest),1.0-smoothstep(0.19,1.0,shoulder));
        }
        // A sloping shoulder above the apron; older troughs can cross its lip.
        float subsidence = margin * (0.63*escarpment + 0.37*apron);
        reef = mix(reef,min(reef,plain),subsidence);
      }
    }
    h = mix(h, reef, ocean);
    // A sunny lip in the home bay: swim through its arch and the bottom falls away.
    float garden = 1.0 - smoothstep(73.0, 170.0, length(p * vec2(1.0, 0.74)));
    float sill = -22.0 + spur * 0.49 + 4.0 * sin(p.x / 12.0 + p.y / 24.0);
    // Across the pale sand lane three reef mounds overlap. Coral and giant kelp
    // root into these shapes, and a swimmer can follow their contour around back.
    float patchA = length((p-vec2(-40.0,17.0))/vec2(21.0,24.0));
    float patchB = length((p-vec2(-63.0,-19.0))/vec2(18.0,21.0));
    float patchC = length((p-vec2(-82.0,29.0))/vec2(27.0,34.0));
    float weathered = gnoise(p/13.0)*0.095 + gnoise(p/6.2)*0.045;
    sill += 13.5*(1.0-smoothstep(0.13,1.28,patchA+weathered)) +
            12.5*(1.0-smoothstep(0.18,1.22,patchB-weathered)) +
            16.0*(1.0-smoothstep(0.10,1.19,patchC+weathered));
    sill = min(sill,-2.4);
    float fall = smoothstep(25.0, 104.0, -p.y + 8.0 * sin(p.x / 30.0));
    float downstream = max(-p.y, 0.0);
    if (downstream > 22.0 && downstream < 1900.0) {
      float axis = -0.195 * downstream + 20.0 * sin(downstream / 127.0);
      float wall = abs(p.x - axis) + 8.0 * gnoise(p / 48.0);
      float valley = (1.0 - smoothstep(74.0, 215.0, wall)) *
                     (1.0 - smoothstep(890.0, 1900.0, downstream));
      garden = max(garden, valley * smoothstep(22.0, 59.0, downstream));
      sill -= smoothstep(86.0, 300.0, downstream) * 176.0 +
              smoothstep(245.0, 850.0, downstream) * 124.0;
    }
    float homeBed = sill - fall * 280.0;
    // Three shoulders of the canyon lean into the descending passage. Between
    // them the water stays open; their uneven silhouettes overlap as you swim.
    if (downstream > 25.0 && downstream < 1200.0) {
      float stone = gnoise(p / 39.0) * 6.0 + gnoise(p / 14.0) * 2.4;
      float ledge = length((p - vec2(-55.0, -112.0)) / vec2(28.0, 42.0));
      float buttress = length((p - vec2(29.0, -167.0)) / vec2(27.0, 58.0));
      float blade = length((p - vec2(-112.0, -250.0)) / vec2(39.0, 78.0));
      float relief = 228.0 * (1.0 - smoothstep(0.10, 1.16, ledge + stone / 57.0))
                   + 195.0 * (1.0 - smoothstep(0.04, 1.13, buttress + stone / 66.0))
                   + 235.0 * (1.0 - smoothstep(0.10, 1.16, blade + stone / 71.0));
      homeBed += relief + (terrace(homeBed + stone, 19.0, 0.24) - homeBed) *
                 0.61 * smoothstep(36.0, 84.0, downstream);
      // A tall fossil reef spans this shelf. Give its buried feet the same bench
      // that the dolphin's collision probe will find under the stone.
      float fossilShelf = 1.0 - smoothstep(27.0, 44.0, length((p - vec2(-52.0, -105.0)) * vec2(1.08, 0.85)));
      homeBed = mix(homeBed, -126.0 + stone * 0.18, fossilShelf);
    }
    // A level bench collects silt around the warm vents at the foot of the descent.
    float ventShelf = 1.0 - smoothstep(24.0, 62.0, length(p - vec2(-34.0, -215.0)));
    homeBed = mix(homeBed, -418.0 + spur * 0.09, ventShelf);
    h = mix(h, homeBed, garden * ocean);
  }

  h = limestoneWell(p, h, clim.x);

  // Keep sightlines and chart pins chosen by the original survey stable.
  // Everything a player stands on or sees uses the reshaped land.
  if (uSeed == 42u && !uSurvey) {
    // A high pass through the eastern escarpment. From the den it opens
    // onto the sky. From the air the folds point back towards the sea.
    if (p.x > 1750. && p.x < 3090. && p.y > 4640. && p.y < 6900. && h > 12.) {
      vec2 q = p - vec2(1820.,5640.);
      float along = smoothstep(-70.,79.,q.x) * (1. - smoothstep(840.,1270.,q.x));
      float keep = along * smoothstep(12.,139.,h) * (1.-smoothstep(790.,990.,abs(q.y)));
      float fold = gnoise(p / vec2(174.,58.)) * 52. + 22.*gnoise(p/38.);
      float creek = q.y + q.x*.26 + sin(q.x/142.)*55. + fold*.61;
      float fork = q.y - .72*q.x - 319. + 39.*sin(q.x/104.) + fold*.85;
      float pass = max(1. - smoothstep(76.,385.,abs(creek)), .89*(1.-smoothstep(38.,284.,abs(fork))));
      float spurs = 1.-abs(gnoise((q+fold*.56)/vec2(218.,123.)));
      float tooth = smoothstep(.22,.91,spurs);
      float cut = mix(.22,.93,tooth) * (1. - pass);
      float sill = 78. + q.x*.13 + 16.*gnoise(p/67.) + fold*.29;
      float face = (h-sill)*cut + sill + fold*(1.-pass)*1.74;
      h = mix(h, min(h, max(17.,face)),keep);
    }

    // A small wind-scoured summit east of the Needle. Keep the lips
    // craggy where the shelf drops into the unmodified mountain.
    vec2 top = p - vec2(-2792.0, 3224.0);
    if (dot(top, top) < 112.0 * 112.0) {
      float outside = smoothstep(42.0, 91.0, length(top) + 7.0 * gnoise(p / 19.0));
      float height = 841.0 - dot(top, top) * 0.0009 + 0.5 * gnoise(p / 8.0) + 0.82 * gnoise(p / 23.0);
      h = mix(height, h, outside);
      ridge *= outside;
    }

    // The top of the headland. A shallow saddle for the first hunt, then a
    // spine of high grass that runs down to the standing stone. Cut the same
    // bench into every LOD and collision sample so feet and hooves agree.
    if (p.y > 5352.0 && p.y < 5880.0 && abs(p.x - 1520.0) < 178.0) {
      float t = clamp((p.y - 5352.0) / 340.0, 0.0, 1.0);
      float side = p.x - (1548.0 - 48.0 * t + 9.0 * sin(t * 6.283));
      float edge = max(abs(side) - 35.0 * t, p.y - 5745.0);
      float turf = 1.0 - smoothstep(36.0, 120.0, edge);
      float track = smoothstep(0.0, 56.0, p.y - 5352.0) * turf;
      float crest = 53.0 + 115.0 * (t + 0.45 * t * t * (1.0 - t));
      float ripple = gnoise(p / 32.0) * 2.3 + gnoise(p / 9.0) * 0.44;
      float lawn = 1.0 - smoothstep(39.0, 74.0, length(p - vec2(1500.0, 5710.0)));
      float hillside = crest + ripple - side * side * 0.0016;
      h = mix(h, mix(hillside, 168.0 + ripple * 0.26 + (p.y - 5710.0) * 0.052, lawn), track);
      ridge *= 1.0 - track;
    }

    // A saddle behind the den. Leave the distant crags high on either
    // side, but keep the skyline visible when the crown charges past.
    if (p.y > 5770. && p.y < 6070. && abs(p.x - 1470.) < 165.) {
      vec2 q = p - vec2(1470.,5770.);
      float gully = abs(q.x + .24*q.y + 13.*sin(q.y*.043));
      float keep = smoothstep(0.,58.,q.y) * (1. - smoothstep(178.,300.,q.y));
      keep *= 1. - smoothstep(57.,164.,abs(q.x));
      float ledge = 165. + .065*q.y + 1.6*gnoise(p/13.) + 5.7*gnoise(p/37.);
      ledge += smoothstep(31.,139.,gully) * (32. + gnoise(p/22.)*31.);
      h = mix(h, min(h,ledge),keep);
    }

  }
  if (uSeed == 42u) {
    // A sill of sand and gravel across the mouth of the gorge past the arch,
    // shallow enough to run through.
    vec2 a = vec2(1606.0, 5890.0), ab = vec2(180.0, -17.0);
    float s = clamp(dot(p - a, ab) / dot(ab, ab), -0.2, 1.2);
    float across = length(p - a - ab * s) + gnoise(p / 23.0) * 9.0 + gnoise(p / 61.0 + 7.0) * 18.0;
    float bar = 1.0 - smoothstep(62.0, 116.0, across);
    // The river braids over it: channels drawn out along the flow, gravel banks between them,
    // some of them dry. Never deep enough to set a horse swimming.
    vec2 run = vec2(dot(p - a, normalize(ab)), dot(p - a, normalize(vec2(ab.y, -ab.x))));
    float braid = gnoise(vec2(run.x / 15.0 + gnoise(run / 40.0) * 0.9, run.y / 58.0)) + 0.45 * gnoise(vec2(run.x / 6.5 + 3.1, run.y / 21.0));
    float bed = -0.6 + gnoise(p / 11.0) * 0.13 + gnoise(p / 3.7) * 0.06
              - 0.52 * smoothstep(0.08, 0.46, braid) + 0.66 * smoothstep(0.14, 0.52, -braid);
    h = mix(h, max(h, clamp(bed, -1.18, 0.14)), bar);
  }
  return vec4(h, ridge, clim);
}

`;

export const TERRAIN_GEN_FS = `
${COMMON}
${BIOME_GLSL}

uniform int uMode;            // 0: grid, 1: list of points
uniform vec2 uOrigin;
uniform float uTexel;
uniform sampler2D uPoints;
out vec4 oData;               // height, gully/ridge, temperature, moisture

${LAND_GLSL}
void main() {
  vec2 p;
  float texel = uTexel;
  if (uMode == 0) {
    p = uOrigin + gl_FragCoord.xy * texel;
  } else {
    p = texelFetch(uPoints, ivec2(int(gl_FragCoord.x), 0), 0).xy;
  }
  oData = land(p, texel);
}
`;
