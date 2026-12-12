// The far lands. Home is a disc about the origin in which the land is exactly what it always
// was: every height, place and wonder there. Past it the world rises into provinces of relief
// on another scale: a broken ring of giants on the horizon of every home, a vast volcano
// beside it, tablelands behind kilometre-high walls, and fields of rock towers.
//
// Everything here is a function of position and seed only. Script reads the twins below the
// GLSL to find a volcano without asking the GPU.
//
// Home is the same land to the last bit, and that is kept by construction, not by care: a
// shader's arithmetic is rounded anew whenever its source changes, even in lines the change
// never reaches, so the far lands are not a branch in the land's generator. They are a second
// generator, made from the first by farLand() below, which writes only the texels past home.
// The first, its source untouched, still makes every texel of home.
import { pcg } from '../core/rng.js';
import { TAU, clamp } from '../core/math.js';
import { glslFloat as f } from './biomes.js';

// Within this distance of the origin the land is what it always was. It covers the farthest a
// seed's spawn search, journey and home wonders reach.
export const HOME_RADIUS = 19000;
// Where the far lands begin, a little past that, and where they have come to their full height.
export const FAR_FROM = 19040;
export const FAR_FULL = 24500;
// No ground stands higher than this anywhere, and none within FAR_FROM of the origin higher
// than HOME_CEILING. Whatever bounds the land from above asks here.
export const LAND_CEILING = 9000;
export const HOME_CEILING = 2900;

/**
 * The height no ground of a square of the world reaches: corner (x, z), `size` on a side.
 * @param {number} x @param {number} z @param {number} size
 */
export function ceilingOver(x, z, size) {
  return Math.hypot(Math.max(Math.abs(x), Math.abs(x + size)), Math.max(Math.abs(z), Math.abs(z + size))) > FAR_FROM ? LAND_CEILING : HOME_CEILING;
}

const MAX_UINT = 4294967295;
const HOME_SALT = 0x51f7, CELL_SALT = 0x7a3d;
const CELL = 58000;
const LONE_FROM = 64000;       // the nearest a volcano of the wider world stands to home
// The default world's volcano is placed by hand: south-south-west across the bay from where it
// wakes, in the view the game opens on and clear of the island peak, where the evening sun
// lights one flank and the dawn the other.
const HOME_42 = { bearing: 3.532, dist: 30500 };
// Any other world's stands where its seed says, but never where the sun rises or sets: to the
// south (105 to 255 degrees) or to the north (310 to 50).
const SOUTH = 1.8326, SOUTH_WIDE = 2.61799, NORTH = 5.41052, BOTH_WIDE = 4.36332;
const bearingOf = (/** @type {number} */ t) => (t * BOTH_WIDE < SOUTH_WIDE ? SOUTH + t * BOTH_WIDE : NORTH + t * BOTH_WIDE - SOUTH_WIDE);

const hash4 = (seed, i, j, salt) => {
  const a = pcg(Math.imul(i, 0x8da6b343) ^ pcg(Math.imul(j, 0xd8163841) ^ salt ^ seed));
  const b = pcg(a), c = pcg(b), d = pcg(c);
  return [a / MAX_UINT, b / MAX_UINT, c / MAX_UINT, d / MAX_UINT];
};

/**
 * The volcano on a home's horizon: where its vent stands, how far its skirts reach, how high the
 * cone would come to a point (its rim stands at about 0.85 of that) and the bearing of the
 * breach in its crater, as an angle whose sine is east and cosine is south.
 * @param {number} seed
 */
export function homeVolcano(seed) {
  const s = hash4(seed >>> 0, 0, 0, HOME_SALT);
  const home = (seed >>> 0) === 42;
  const bearing = home ? HOME_42.bearing : bearingOf(s[0]);
  const dist = home ? HOME_42.dist : 30500 + 2500 * s[1];
  const x = Math.sin(bearing) * dist, z = -Math.cos(bearing) * dist;
  // Its crater opens toward home, a little to one side.
  return { x, z, reach: 14500 + 2500 * s[2], tall: 7500 + 700 * s[3], breach: Math.atan2(-x, -z) + (s[3] - 0.5) * 0.9 };
}

// A shelf of basalt on the lip opposite the broken wall. The traveller
// approaches with the caldera behind them and the sea beyond the dragon.
// Measure everything from the actual vent, including in other seeds.
const LIP = { angle: -0.82, radius: 310, height: 0.871 };
/** @param {number} seed */
export function redMountain(seed) {
  const v = homeVolcano(seed), a = v.breach + LIP.angle;
  const dx = Math.sin(a), dz = Math.cos(a), r = v.reach * .05 + LIP.radius;
  const x = v.x + r * dx, z = v.z + r * dz, h = v.tall * LIP.height;
  const heading = Math.PI - a - 1.04;
  const spot = { x: x - 37 * Math.sin(heading), z: z + 37 * Math.cos(heading), h, heading, form: 'human' };
  return { name: 'The Red Mountain', kind: 'mountain', pos: [x, h, z], spot };
}

/**
 * The volcano of one cell of the wider world, or null where the cell has none.
 * @param {number} seed @param {number} i @param {number} j
 */
export function volcanoCell(seed, i, j) {
  const h = hash4(seed >>> 0, i, j, CELL_SALT);
  const x = (i + 0.3 + 0.4 * h[0]) * CELL, z = (j + 0.3 + 0.4 * h[1]) * CELL;
  const reach = 11000 + 5500 * h[3];
  const home = homeVolcano(seed);
  if (h[2] < 0.5 || Math.hypot(x, z) < LONE_FROM || Math.hypot(x - home.x, z - home.z) < reach + home.reach) return null;
  return { x, z, reach, tall: 5200 + 3000 * ((h[2] * 7.31) % 1), breach: h[3] * 3.7 * TAU };
}

/**
 * The volcano whose skirts a point stands on, or null.
 * @param {number} seed @param {number} x @param {number} z
 */
export function volcanoNear(seed, x, z) {
  const home = homeVolcano(seed);
  if (Math.hypot(x - home.x, z - home.z) < home.reach) return home;
  const v = volcanoCell(seed, Math.floor(x / CELL), Math.floor(z / CELL));
  return v && Math.hypot(x - v.x, z - v.z) < v.reach ? v : null;
}

// Needs the shared noise (shaders/common.js). No other GLSL.
export const PROVINCE_GLSL = `
vec3 fireLip(vec4 vent, float breach) {
  float a = breach + ${f(LIP.angle)};
  vec2 p = vent.xy + vec2(sin(a), cos(a)) * (vent.z * .05 + ${f(LIP.radius)});
  return vec3(p, vent.w * ${f(LIP.height)});
}
// How much of the far lands a point has: exactly 0 within ${FAR_FROM} m of the origin.
float farLands(vec2 p) { return smoothstep(${f(FAR_FROM)}, ${f(FAR_FULL)}, length(p)); }

// The high countries of the far lands, each 0 to 1: x giants, y tablelands, z rock towers.
vec3 provinceAt(vec2 p) {
  float d = length(p);
  vec2 dir = p / max(d, 1.0);
  // A broken ring of giants stands on every home's horizon, open to the east and the west
  // where the low sun comes through to the bay.
  float rho = d + 3600.0 * gnoise(p / 21000.0 + 31.7);
  float lay = gnoise(p / 15000.0 + 71.3);
  float gate = 1.0 - smoothstep(0.87, 0.955, max(dot(dir, vec2(0.978, -0.208)), dot(dir, vec2(-0.978, -0.208))));
  float ring = exp(-pow((rho - 28500.0) / 4600.0, 2.0)) * smoothstep(-0.30, 0.14, lay) * gate;
  // Beyond the ring, whole countries of them.
  float wide = smoothstep(40000.0, 60000.0, d);
  float giants = clamp(ring + wide * smoothstep(0.10, 0.34, fbm(p / 52000.0 + 13.1, 2)), 0.0, 1.0);
  // Tablelands fill some of the ring's gaps, lower than the giants beside them, and have
  // countries of their own farther out.
  float shelf = exp(-pow((rho - 27500.0) / 4300.0, 2.0)) * (1.0 - smoothstep(-0.52, -0.30, lay)) * gate;
  float table = clamp(shelf + wide * smoothstep(0.09, 0.28, fbm(p / 47000.0 + 57.9, 2)), 0.0, 1.0) * (1.0 - giants);
  float towers = smoothstep(0.11, 0.30, fbm(p / 39000.0 + 91.3, 2)) * smoothstep(24000.0, 31000.0, d) * (1.0 - giants) * (1.0 - table);
  return vec3(giants, table, towers);
}

// The volcano whose skirts a point stands on: vent x, vent z, reach of the skirts, height the
// cone would come to a point. Reach 0 where there is none. breach: the bearing its crater opens on.
vec4 volcanoAt(vec2 p, out float breach) {
  // One on the horizon of every home.
  vec4 s = hash42(ivec2(0, 0), ${HOME_SALT}u);
  bool home = uSeed == 42u;
  float turn = s.x * ${f(BOTH_WIDE)};
  float bearing = home ? ${f(HOME_42.bearing)} : (turn < ${f(SOUTH_WIDE)} ? ${f(SOUTH)} + turn : ${f(NORTH - SOUTH_WIDE)} + turn);
  vec2 c = vec2(sin(bearing), -cos(bearing)) * (home ? ${f(HOME_42.dist)} : 30500.0 + 2500.0 * s.y);
  float reach = 14500.0 + 2500.0 * s.z;
  vec2 d = p - c;
  breach = atan(-c.x, -c.y) + (s.w - 0.5) * 0.9;
  if (dot(d, d) < reach * reach) return vec4(c, reach, 7500.0 + 700.0 * s.w);
  // The rest stand far apart across the wider world, clear of home and of that one.
  vec2 cell = floor(p / ${f(CELL)});
  vec4 h = hash42(ivec2(cell), ${CELL_SALT}u);
  vec2 lone = (cell + 0.3 + 0.4 * h.xy) * ${f(CELL)};
  float skirts = 11000.0 + 5500.0 * h.w;
  d = p - lone;
  breach = h.w * 3.7 * TAU;
  if (h.z < 0.5 || length(lone) < ${f(LONE_FROM)} || distance(lone, c) < skirts + reach || dot(d, d) >= skirts * skirts) return vec4(0.0);
  return vec4(lone, skirts, 5200.0 + 3000.0 * fract(h.z * 7.31));
}

// A volcano's cone above the sea at p: skirts that steepen toward the vent, old flows standing as
// ridges down them, and a crater broken open on one side, out of which a river of lava has cut
// its way down the flank. part.x runs from 0 at the foot to 1 at the vent; part.y from 0
// outside the crater to 1 on its floor; part.z from 0 to 1 across the lava's bed.
float volcanoCone(vec2 p, vec4 v, float breach, out vec3 part) {
  vec2 d = p - v.xy;
  float r = length(d);
  vec2 dir = d / max(r, 1.0);
  // Ragged at the foot: the flows reached farther on some sides than others.
  float reach = v.z * (0.84 + 0.16 * gnoise(dir * 1.6 + v.xy / 7300.0));
  float t = clamp(1.0 - r / reach, 0.0, 1.0);
  float cone = v.w * (0.12 * t + 0.88 * pow(t, 2.6));
  float ribs = gnoise(dir * 6.0 + 3.1) * 0.62 + gnoise(dir * 15.0 + vec2(r / 6100.0, 7.7)) * 0.38;
  cone += ribs * v.w * 0.24 * t * t * (1.0 - t);
  // The crater: the cone stops at its rim and a bowl is let into the top. Toward the breach the
  // bowl runs on out through the rim and a little way down the flank.
  float rc = 0.05 * v.z + 220.0;
  float tr = 1.0 - rc / reach;
  float rim = v.w * (0.12 * tr + 0.88 * pow(tr, 2.6));
  vec2 way = vec2(sin(breach), cos(breach));
  float open = max(dot(dir, way), 0.0);
  open *= open * open;
  float k = r / (rc * (1.0 + 0.11 * gnoise(dir * 2.3 + 5.0) + 0.95 * open));
  float bowl = 1.0 - smoothstep(0.38, 1.0, k);
  cone = min(cone, rim - 460.0 * bowl + 40.0 * ribs * (1.0 - bowl));
  // The lava leaves by the breach and wanders down, spreading as the slope eases.
  // (How far round from the breach, in radians near enough; the river's own line wavers about it.)
  float round_ = dir.x * way.y - dir.y * way.x - 0.075 * gnoise(vec2(r / 1500.0, 3.3)) - 0.02 * gnoise(vec2(r / 330.0, 9.1));
  float wide = mix(0.075, 0.02, t);
  float bed = 1.0 - smoothstep(wide * 0.55, wide, abs(round_));
  // Half way down an arm of it parts to one side.
  bed = max(bed, (1.0 - smoothstep(wide * 0.4, wide * 0.8, abs(round_ - 0.2 * (1.0 - smoothstep(0.3, 0.62, t))))) * (1.0 - smoothstep(0.5, 0.62, t)));
  bed *= step(0.0, dot(dir, way)) * smoothstep(0.16, 0.3, t) * (1.0 - bowl);
  cone -= 55.0 * bed;
  part = vec3(t, bowl, bed);
  return cone;
}
`;

// What the far lands' generator knows besides: the shapes that need the land's own noise.
const FAR_RELIEF_GLSL = `
// Rock towers standing in companies: the karst pillars' build at ten times the size.
float rockTowers(vec2 p) {
  float stand = smoothstep(-0.08, 0.22, fbm(p / 5200.0 + 61.0, 2));
  if (stand <= 0.0) return 0.0;
  vec2 g = p / 1900.0;
  ivec2 base = ivec2(floor(g));
  vec2 f = fract(g);
  float wobble = gnoise(p / 410.0) * 0.06 + gnoise(p / 130.0) * 0.022;
  float h = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      ivec2 c = base + ivec2(x, y);
      vec4 r = hash42(c, 6113u);
      if (r.w < 0.42) continue;
      vec2 center = vec2(float(x), float(y)) + 0.22 + 0.56 * r.xy;
      float radius = 0.10 + 0.17 * r.z * r.z;
      float d = length(f - center) + wobble;
      float tall = 520.0 + 1900.0 * pow(hash12(c, 6131u), 1.6);
      float side = smoothstep(radius * 1.18, radius * 0.66, d);
      float crown = 1.0 - 0.2 * smoothstep(0.0, radius, d);
      h = max(h, side * crown * tall);
    }
  }
  return h * stand;
}

// What the far lands add to the broad shape at p. prov is provinceAt's answer, already
// weighted by farLands.
float farRelief(vec2 p, int octaves, vec3 prov) {
  float h = 0.0;
  if (prov.x > 0.001) {
    // Giants: ridges on the scale of a whole range, each on a broad pedestal of its own.
    vec2 q = p + vec2(gnoise(p / 6100.0 + 3.3), gnoise(p / 6100.0 + 47.7)) * 1900.0;
    float r = ridged(q / 13500.0 + 5.7, min(octaves, 6));
    float m = erodedFbm(q / 3100.0 + 21.0, min(octaves, 5));
    h += prov.x * (r * r * 5600.0 + r * 800.0 + m * 420.0 * (0.4 + r) + 350.0);
  }
  if (prov.y > 0.001) {
    // Tablelands: country lifted whole behind a wall, and a second step behind the first.
    float edge = gnoise(p / 17000.0 + 9.4) + 0.22 * gnoise(p / 4700.0 + 2.1) + 0.07 * gnoise(p / 1300.0 + 5.5);
    h += prov.y * (smoothstep(-0.015, 0.035, edge) * 1300.0 + smoothstep(0.22, 0.265, edge) * 700.0);
  }
  if (prov.z > 0.001) h += prov.z * rockTowers(p);
  return h;
}
`;

function swap(src, from, to, what) {
  if (src.split(from).length !== 2) throw new Error(`provinces: ${what} is not where it was`);
  return src.replace(from, () => to);
}

/**
 * The land's generator (shaders/terrain-gen.js LAND_GLSL) taught the far lands. Its land()
 * keeps its name and its place, so the edits lay over it as they do over the first.
 * @param {string} landGlsl
 */
export function farLand(landGlsl) {
  let src = swap(landGlsl, 'vec4 land(vec2 p, float texel) {', `${PROVINCE_GLSL}${FAR_RELIEF_GLSL}
vec4 land(vec2 p, float texel) {`, 'land()');
  // The far lands go into the broad shape, before the water cuts it: the gullies, the shores
  // and the fine relief that follow are the land's own, working on a larger country.
  src = swap(src, `
  float slope = length(grad);
`, `
  float far = farLands(p);
  float tall = 0.0;
  if (far > 0.0) {
    vec3 prov = provinceAt(p) * far;
    float breach;
    vec4 vent = volcanoAt(p, breach);
    vec3 part = vec3(0.0);
    float cone = vent.z > 0.0 ? volcanoCone(p, vent, breach, part) * far : 0.0;
    // Where a volcano stands, the other high country gives way to it.
    float skirt = smoothstep(0.0, 0.14, part.x);
    prov *= 1.0 - skirt;
    if (prov.x + prov.y + prov.z > 0.001) {
      float r0 = farRelief(p, 4, prov);
      h += farRelief(p, octaves, prov);
      grad += vec2(farRelief(p + vec2(e, 0.0), 4, prov) - r0, farRelief(p + vec2(0.0, e), 4, prov) - r0) / e;
    }
    // The cone stands over whatever was there and keeps a little of its shape.
    float lifted = cone + 0.3 * clamp(h, -200.0, 700.0) * skirt;
    if (part.x > 0.0 && lifted > h) {
      vec3 px, pz;
      vec2 beside = vec2(volcanoCone(p + vec2(e, 0.0), vent, breach, px), volcanoCone(p + vec2(0.0, e), vent, breach, pz)) * far;
      float take = smoothstep(0.0, 0.06, part.x);
      grad = mix(grad, grad * 0.3 + (beside - cone) / e, take);
      h = mix(h, lifted, take);
    }
    // Country this high is no lagoon or karst sea, whatever its climate says.
    tall = clamp(max(max(prov.x, prov.y), skirt), 0.0, 1.0);
    b.lagoon *= 1.0 - tall;
    b.karst *= 1.0 - tall;
    b.desert *= 1.0 - 0.55 * tall;
  }
  float slope = length(grad);
`, "the land's slope");
  // On the giants the same drainage cuts deeper, as couloirs.
  src = swap(src, `
    h += (g - 0.38) * 108.0 * carve * (1.0 - 0.45 * b.desert);
  }
`, `
    h += (g - 0.38) * 108.0 * carve * (1.0 - 0.45 * b.desert);
  }
  if (tall > 0.0 && carve > 0.001) h += (ridge / carve - 0.38) * 108.0 * carve * 1.3 * tall;
`, "the land's gullies");
  // The highest summits are eased under the ceiling every reader of the land assumes.
  return swap(src, `
  return vec4(h, ridge, clim);`, `
  if (far > 0.0 && h > ${f(LAND_CEILING - 2600)}) h = ${f(LAND_CEILING - 2600)} + (h - ${f(LAND_CEILING - 2600)}) * 0.45;
  if (far > .5 && length(p) < 35000.) {
    float breach;
    vec4 vent = volcanoAt(p, breach);
    vec3 lip = fireLip(vent, breach);
    vec2 q = p - lip.xy;
    if (vent.z > 0. && dot(q,q) < 250.*250.) {
      float crag = gnoise(p / 33.) + .46 * gnoise(p / 16.);
      float edge = smoothstep(98.,220.,length(q) + crag * 18.);
      float slab = lip.z + .24 * gnoise(p / 7.) + .6 * crag - .00016 * dot(q,q);
      slab += smoothstep(82.,143.,length(q)) * (crag * 21. - 12.);
      h = mix(slab, h, edge);
      ridge *= edge;
    }
  }
  return vec4(h, ridge, clim);`, "the land's answer");
}

/**
 * A shader that makes the land with farLand(), made to write only where the far lands are.
 * `asks` is the line of its main() that first asks for the land at p.
 * @param {string} fs @param {string} asks
 */
export function farOnly(fs, asks) {
  return swap(fs, `\n${asks}\n`, `\n  if (farLands(p) <= 0.0) discard;\n${asks}\n`, `"${asks.trim()}"`);
}

/**
 * The vertex shader of the ground that reaches past home (shaders/terrain.js TERRAIN_VS): it
 * also says which high country each vertex stands in. The countries are kilometres across, so
 * a pixel takes its own from the corners of its cell; asked at every pixel, that one question
 * cost as much as all the rest of a far pixel's shading.
 * @param {string} vs
 */
export function farTerrainVs(vs) {
  const src = swap(vs, '\nout vec3 vWorld;\n', `\n${PROVINCE_GLSL}\nout vec3 vWorld;\nout vec3 vProv;\n`, "the ground's vertex outputs");
  return swap(src, '  vWorld = vec3(wp.x, h, wp.y);\n', '  vWorld = vec3(wp.x, h, wp.y);\n  vProv = provinceAt(wp);\n', "the ground's vertex");
}

/**
 * The ground's shader (shaders/terrain.js TERRAIN_FS) taught the far lands' ground: how much
 * of a giant stands at a place and what part of a volcano, their bare rock and basalt, the
 * snow line they carry and the lava's own light. Ground that lies wholly about home is drawn by
 * the shader it always was (render/ground.js), so none of this is asked there.
 * @param {string} fs
 */
export function farTerrain(fs) {
  let src = swap(fs, '\nvoid main() {', `\n${PROVINCE_GLSL}\nin vec3 vProv;\nvoid main() {`, 'the ground\'s main()');
  src = swap(src, `  Biome b = biomeAt(clim);
`, `  Biome b = biomeAt(clim);
  // The far lands' own ground (src/world/provinces.js): how much of a giant stands here, and
  // what part of a volcano. About home there is neither, and none of this is asked.
  float giant = 0.0, lava = 0.0;
  float lip = 1e6;
  vec3 cone = vec3(0.0);
  float farK = farLands(p);
  if (farK > 0.0) {
    // Which high country this is comes from the patch's corners (farTerrainVs).
    vec3 prov = vProv * farK;
    float breach;
    vec4 vent = volcanoAt(p, breach);
    if (vent.z > 0.0) {
      volcanoCone(p, vent, breach, cone);
      cone.x *= farK;
      // Lava lies in the crater and in the bed it has cut down the flank.
      lava = max(smoothstep(0.82, 0.97, cone.y), cone.z);
      if (length(p) < 35000.) lip = length(p - fireLip(vent, breach).xy);
    }
    giant = max(prov.x, prov.y * 0.4) * (1.0 - smoothstep(0.0, 0.14, cone.x));
  }
`, "the land's climate");
  src = swap(src, `  float slant = steep + n2 * 0.065 + n3 * 0.06 + grit * 0.055 + d8.x * 0.05 * near + smoothstep(700.0, 1700.0, h) * 0.09;
`, `  float slant = steep + n2 * 0.065 + n3 * 0.06 + grit * 0.055 + d8.x * 0.05 * near + smoothstep(700.0, 1700.0, h) * 0.09;
  // High on a giant little holds soil, and a volcano's cone none.
  float volcanic = smoothstep(0.2, 0.46, cone.x + n1 * 0.04);
  slant += giant * smoothstep(1500.0, 3100.0, h) * 0.15 + max(volcanic, lava) * 0.34;
`, 'the slant of the ground');
  src = swap(src, `    float mottle = gnoise(p / 131.0 + vec2(h / 90.0, 2.0)) + n2 * 0.55;
`, `    float mottle = gnoise(p / 131.0 + vec2(h / 90.0, 2.0)) + n2 * 0.55;
    // A face of the far lands is seen whole from many kilometres off, where this mottle is dots
    // a few pixels apart: a halftone laid on the mountain. From there the rock takes broader
    // tones instead.
    if (farK > 0.0) mottle = mix(mottle, gnoise(p / 470.0 + vec2(h / 520.0, 7.0)) * 1.1 + gnoise(p / 1500.0 + 3.0) * 0.6, min(farK * 30.0, 1.0) * smoothstep(2500.0, 7000.0, dist));
`, "the rock's mottle");
  src = swap(src, `    faceBump = mix(vec3(-gz.x, -gz.y, 0.0), vec3(0.0, -gx.y, -gx.x), wx) * cliff;
`, `    faceBump = mix(vec3(-gz.x, -gz.y, 0.0), vec3(0.0, -gx.y, -gx.x), wx) * cliff;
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
`, 'the soil');
  src = swap(src, `  float snowHeight = snowLine(clim.x) + n1 * 150.0 + n2 * 46.0 + ridge * 130.0;
`, `  // The far lands' giants carry their snow far higher than home's hills, so that rock stands
  // between their forests and their ice; a volcano keeps a cap of it, and none where it is hot.
  float snowHeight = snowLine(clim.x) + n1 * 150.0 + n2 * 46.0 + ridge * 130.0 + giant * 2300.0 + smoothstep(0.1, 0.45, cone.x) * 3500.0 + lava * 9000.0;
  snowHeight += (1. - smoothstep(79.,165.,lip + n1*16. + n2*5.)) * 7000.;
`, 'the snow line');
  src = swap(src, `  rough = mix(rough, 0.11, wetSand);
`, `  rough = mix(rough, 0.11, wetSand);
  // Basalt and ash are dull: nothing of the sky shows in them.
  rough = mix(rough, 0.93, volcanic * (1.0 - snow));
`, "the wet sand's gloss");
  src = swap(src, `    col += vec3(3.2, 0.95, 0.18) * e * e * e * scorch.y * scorch.x * (0.75 + 0.25 * sin(uTime * 9.0 + p.x * 2.0 + p.y)) * 4.0;
`, `    col += vec3(3.2, 0.95, 0.18) * e * e * e * scorch.y * scorch.x * (0.75 + 0.25 * sin(uTime * 9.0 + p.x * 2.0 + p.y)) * 4.0;
  }

  // Lava: a skin of dark crust, forever cracking, over rock that gives its own light.
  if (lip < 145. && dist < 1300.) {
    // Hairline fractures let the caldera's light through the ash. The
    // cooling rings stop just short of the edge where the stone gives way.
    float seam = gnoise(p / 9.) + gnoise(p / 3.) * .24 + .043 * gnoise(p/.72);
    float cool = 1. - smoothstep(61.,141.,lip);
    float vein = pow(max(0., 1. - abs(seam)*9.), 4.);
    float ring = 1. - smoothstep(.05,.45,abs(lip - 66. + seam));
    col *= 1. - .45 * cool;
    col += vec3(1.,.226,.046) * (vein * (.22 + .17 * sin(p.x*.42 + uTime)) + ring*.31) * cool * (1.-smoothstep(273.,1250.,dist));
  }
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
`, 'the backlit grass');
  return src;
}

/**
 * How a grid of the land is made: `box` is the texels [i, j, wide, high] to make of a grid
 * whose first texel's corner is at `origin`. Answers with the texels the land's own generator
 * must make (home: a box, or null) and whether the far lands' must follow it over the whole.
 * Both are wide of the mark on purpose: a texel either generator might own is given to both,
 * home first, and the far lands' leaves home's texels as they are.
 * @param {number[]} origin @param {number} texel @param {number[]} box
 */
export function landParts(origin, texel, box) {
  const [i, j, w, h] = box;
  const pad = 3 * texel + 8;
  const x0 = origin[0] + i * texel, x1 = origin[0] + (i + w) * texel, z0 = origin[1] + j * texel, z1 = origin[1] + (j + h) * texel;
  const far = Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), Math.max(Math.abs(z0), Math.abs(z1))) > FAR_FROM - pad;
  const reach = FAR_FROM + pad;
  const i0 = Math.max(i, Math.floor((-reach - origin[0]) / texel)), i1 = Math.min(i + w, Math.ceil((reach - origin[0]) / texel));
  const j0 = Math.max(j, Math.floor((-reach - origin[1]) / texel)), j1 = Math.min(j + h, Math.ceil((reach - origin[1]) / texel));
  const near = Math.hypot(clamp(0, x0, x1), clamp(0, z0, z1)) < reach;
  return { home: near && i1 > i0 && j1 > j0 ? [i0, j0, i1 - i0, j1 - j0] : null, far };
}

/**
 * The same for a list of points [x, z].
 * @param {number[][]} points
 */
export function pointParts(points) {
  let home = false, far = false;
  for (const [x, z] of points) {
    const d = Math.hypot(x, z);
    if (d < FAR_FROM + 8) home = true;
    if (d > FAR_FROM - 8) far = true;
  }
  return { home, far };
}
