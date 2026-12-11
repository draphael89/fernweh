// Smoke, dust, ash, steam and fire as bodies of air with depth (docs/unbound/fx.md): the column
// that stands over a blast, the ball of fire in its first second, a whirlwind, a dark star, the
// wall of dust that runs out along the ground.
//
// Each is a simple shape that grows and rises by rule, carved by the same tiling noise the
// clouds are carved from. One pass walks through all of them at half size, lit by the key light
// (with what the smoke itself stands in the way of), the sky, the spell lights and its own heat;
// a second lays it over the finished scene before the picture is steadied, so the steadying
// smooths the grain of the walk. With nothing standing there is no pass at all.
import { program, texture, target, bindTarget, fullscreen } from '../../gl/gl.js';
import { COMMON } from '../../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../../shaders/atmosphere.js';
import { BIOME_GLSL } from '../../shaders/biome.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL } from '../../shaders/world.js';
import { clamp, smoothstep } from '../../core/math.js';
import { BREEZE } from '../../world/gust.js';

export const MOST = 10;
export const BODY = Object.freeze({ column: 0, ball: 1, whirl: 2, ring: 3, star: 4, blaze: 5 });
// What each is made of: its colour, and how thick it is.
export const AIRS = Object.freeze({
  dust: { colour: [0.43, 0.35, 0.26], thick: 0.75 },
  smoke: { colour: [0.085, 0.08, 0.08], thick: 1.25 },
  ash: { colour: [0.3, 0.29, 0.29], thick: 1 },
  steam: { colour: [0.9, 0.92, 0.95], thick: 0.6 },
  water: { colour: [0.8, 0.87, 0.94], thick: 0.4 },
  dark: { colour: [0.018, 0.012, 0.03], thick: 2.4 },
  wind: { colour: [0.4, 0.36, 0.3], thick: 1.5 },
});

const MARCH_FS = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
uniform sampler2D uSceneDist;
uniform sampler3D uCloudBody;
uniform sampler3D uCloudDetail;
uniform vec2 uUvScale;
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform float uFrame;
uniform float uFxDim;
uniform vec2 uFxWind;
uniform int uFxCount;
uniform vec4 uFxA[${MOST}];     // its foot (or its middle); what shape it is
uniform vec4 uFxB[${MOST}];     // the standing drum it fits in: how wide, from what height to what; its age, s
uniform vec4 uFxC[${MOST}];     // how wide; how tall (or how wide it will ever be); how far through its life; how thick
uniform vec4 uFxD[${MOST}];     // its colour; its own luck
uniform vec4 uFxE[${MOST}];     // how hot, in the colour of its fire; a number of its own (a column's cap, a whirl's turning)
in vec2 vUv;
out vec4 oColor;

vec2 drum(vec3 ro, vec3 rd, int i) {
  vec2 o = ro.xz - uFxA[i].xz;
  float R = uFxB[i].x, a = dot(rd.xz, rd.xz), t0 = 0.0, t1 = 1e9;
  if (a > 1e-7) {
    float b = dot(o, rd.xz), disc = b * b - a * (dot(o, o) - R * R);
    if (disc < 0.0) return vec2(1.0, -1.0);
    float s = sqrt(disc);
    t0 = (-b - s) / a;
    t1 = (-b + s) / a;
  } else if (dot(o, o) > R * R) return vec2(1.0, -1.0);
  if (abs(rd.y) > 1e-6) {
    float ta = (uFxB[i].y - ro.y) / rd.y, tb = (uFxB[i].z - ro.y) / rd.y;
    t0 = max(t0, min(ta, tb));
    t1 = min(t1, max(ta, tb));
  } else if (ro.y < uFxB[i].y || ro.y > uFxB[i].z) return vec2(1.0, -1.0);
  return vec2(max(t0, 0.0), t1);
}
vec2 spun(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }

// How much of body i there is at p before it is carved (0 to 1); where in its own noise p lies
// (q, in widths of its puffs); how wide a puff of it is, m; and how hot it is there. over: how
// far p is above the ground.
float bodyAt(int i, vec3 p, float over, out vec3 q, out float puff, out float heat) {
  vec3 l = p - uFxA[i].xyz;
  float kind = uFxA[i].w, R = uFxC[i].x, tall = uFxC[i].y, k = uFxC[i].z, age = uFxB[i].w, own = uFxE[i].w;
  // A column says beside its kind how much of a skirt it has (tell(), below).
  float skirted = 1.0 - fract(kind) * 2.5;
  heat = 0.0;
  q = vec3(0.0);
  puff = max(R * 0.5, 0.5);
  if (kind < 0.5) {
    // A column: a stem that widens as it climbs, a head rolling on it, a skirt along the ground
    // about its foot; it leans with the wind the higher it stands.
    float h = l.y / max(tall, 1.0);
    if (h < -0.12 || h > 1.4) return 0.0;
    l.xz -= uFxWind * tall * 0.3 * h * h;
    float r = length(l.xz), stemR = R * (0.5 + 0.42 * h);
    float stem = (1.0 - smoothstep(stemR * 0.1, stemR * 1.3, r)) * smoothstep(-0.1, 0.05, h) * (1.0 - smoothstep(0.78, 1.0, h));
    float capR = R * (1.0 + 1.2 * own), capY = (l.y - tall * 0.82) / 0.62;
    float cd = length(vec3(l.x, capY, l.z)) / capR;
    float cap = 1.0 - smoothstep(0.3, 1.0, cd);
    // The head of a great blast rolls: thin in its middle underneath, where the stem feeds it.
    cap *= 1.0 - 0.6 * own * (1.0 - smoothstep(0.0, 0.6, r / capR)) * (1.0 - smoothstep(-0.6, 0.1, capY / capR));
    float skirt = (1.0 - smoothstep(R * 0.7, R * 2.3, r)) * (1.0 - smoothstep(0.0, R * (0.35 + 0.35 * own) + 1.0, over)) * 0.85 * skirted * smoothstep(-0.1, 0.0, h);
    puff = max(R * 0.52, 0.6);
    q = vec3(spun(l.xz, h * 1.7), l.y - tall * 0.74) / puff - vec3(0.0, age * 0.14, 0.0);
    heat = (1.0 - smoothstep(0.0, 0.6, h)) * (1.0 - smoothstep(0.0, stemR * 1.5, r)) + cap * 0.8;
    return max(max(stem, cap), skirt);
  }
  if (kind < 1.5) {
    // A ball of fire and the smoke it turns to: it swells, hollows, and is carried up.
    float d = length(l) / max(R, 0.5);
    if (d > 1.12) return 0.0;
    float shape = 1.0 - smoothstep(0.3, 1.05, d);
    shape *= mix(1.0, 0.3 + 0.7 * smoothstep(0.0, 0.75, d), k) * mix(0.62, 1.0, smoothstep(0.0, 0.35, k));
    puff = max(R * 0.4, 0.5);
    q = l / puff + vec3(0.0, -age * 0.5, 0.0);
    heat = (1.0 - smoothstep(0.0, 1.05, d)) * (1.0 - k) * (1.0 - k) * (1.0 - k) * 1.5 + exp(-age * 9.0);
    return shape;
  }
  if (kind < 2.5) {
    // A whirlwind: a wall of dust about an empty heart, narrow at its foot, wandering as it
    // climbs, and its noise turned faster the lower down.
    float h = l.y / max(tall, 1.0);
    if (h < -0.05 || h > 1.1) return 0.0;
    vec2 sway = R * 0.3 * h * vec2(sin(h * 3.4 + age * 1.1), cos(h * 2.7 + age * 0.9));
    vec2 c = l.xz - sway;
    float r = length(c), wide = R * (0.12 + 0.88 * pow(clamp(h, 0.0, 1.0), 1.5));
    float wall = 1.0 - smoothstep(0.0, 1.0, abs(r - wide * 0.7) / (wide * 0.45 + 1.2));
    float foot = (1.0 - smoothstep(R * 0.2, R * 1.2, r)) * (1.0 - smoothstep(0.0, R * 0.5 + 1.0, over)) * 0.9;
    float lid = 1.0 - smoothstep(0.82, 1.08, h);
    puff = max(R * 0.36, 0.5);
    q = vec3(spun(c, age * own / (0.25 + h)), l.y - age * R * 0.7) / puff;
    return max(wall * lid * smoothstep(-0.05, 0.03, h), foot);
  }
  if (kind < 3.5) {
    // A wall of dust running out along the ground it runs over, and what hangs behind it.
    float r = length(l.xz), y = over / max(tall, 0.5);
    if (y < -0.5 || y > 1.7 || r > R + tall * 2.6) return 0.0;
    float dr = (r - R) / (tall * 1.6);
    float front = 1.0 - smoothstep(0.0, 1.0, length(vec2(dr * (dr > 0.0 ? 1.8 : 0.7), max(y - 0.2, 0.0) * 0.9)));
    float wake = 0.13 * (1.0 - smoothstep(0.0, 0.7, y)) * smoothstep(R * 0.1, R * 0.8, r) * step(r, R) * (1.0 - k);
    puff = max(tall * 0.75, 0.5);
    q = vec3(l.x, over - age * tall * 0.25, l.z) / puff;
    return max(front * (1.0 - 0.6 * k) * (1.0 - k * k), wake) * smoothstep(-0.5, 0.0, y);
  }
  if (kind > 4.5) {
    // A blaze: a mound of fire standing on the ground, its tongues torn upward without end.
    float d = length(vec3(l.x, max(l.y, 0.0) / 1.7, l.z)) / max(R, 0.5);
    if (d > 1.1 || l.y < -R * 0.4) return 0.0;
    float up = clamp(l.y / (R * 1.7), 0.0, 1.0);
    puff = max(R * 0.34, 0.4);
    q = vec3(l.x, l.y - age * (3.0 + R * 0.9), l.z) / puff;
    heat = (1.0 - smoothstep(0.15, 1.05, d)) * (1.25 - 0.75 * up);
    return (1.0 - smoothstep(0.1, 1.0, d)) * smoothstep(-R * 0.4, 0.0, l.y);
  }
  // A dark star: a heart nothing comes back from, and a wheel of dust drawn round it, lit
  // where it is nearest to going in.
  float d = length(l) / max(R, 0.5);
  if (d > 1.05) return 0.0;
  float r = length(l.xz) / R, flat_ = abs(l.y) / R;
  float heart = 1.0 - smoothstep(0.2, 0.3, d);
  float wheel = exp(-flat_ * flat_ / (0.012 + 0.03 * r * r)) * smoothstep(0.24, 0.36, r) * (1.0 - smoothstep(0.6, 1.0, r));
  float shroud = 0.16 * (1.0 - smoothstep(0.3, 1.0, d));
  puff = max(R * 0.3, 0.5);
  q = vec3(spun(l.xz, age * own * 0.6 / (0.12 + r * r)), l.y * 2.5) / puff;
  heat = wheel * (1.0 - smoothstep(0.26, 0.62, r)) * 1.6 + (1.0 - smoothstep(0.3, 0.36, d)) * smoothstep(0.24, 0.3, d) * 0.9;
  return max(max(heart * 4.0, wheel), shroud);
}

#define FIRE 1.0
// What a flame gives off by how hot it is: dull red, orange, and yellow-white at the heart of it.
vec3 fireOf(float t) {
  vec3 c = mix(vec3(0.55, 0.035, 0.004), vec3(1.0, 0.26, 0.03), smoothstep(0.1, 0.7, t));
  c = mix(c, vec3(1.0, 0.6, 0.22), smoothstep(0.7, 1.7, t));
  c = mix(c, vec3(1.0, 0.86, 0.6), smoothstep(1.7, 3.2, t));
  return c * (0.4 + 4.2 * smoothstep(0.0, 1.2, t) + 7.0 * smoothstep(1.0, 3.2, t)) * FIRE;
}

// What is at p: how thick the smoke or dust is there (per metre), its colour, the flame in it
// (rgb: what it gives off, times how thick the flame is; a: how thick the flame is, per metre),
// how deep in a hollow between puffs it is (0) or out on one (1), and how wide the puffs are.
float airAt(vec3 p, float over, bool fine, out vec3 colour, out vec4 fire, out float lump, out float size) {
  float sum = 0.0, weight = 0.0;
  colour = vec3(0.0);
  fire = vec4(0.0);
  lump = 0.0;
  size = 0.0;
  for (int i = 0; i < ${MOST}; i++) {
    if (i >= uFxCount) break;
    vec2 o = p.xz - uFxA[i].xz;
    if (p.y < uFxB[i].y || p.y > uFxB[i].z || dot(o, o) > uFxB[i].x * uFxB[i].x) continue;
    vec3 q;
    float heat, puff, shape = bodyAt(i, p, over, q, puff, heat);
    if (shape <= 0.004) continue;
    float luck = uFxD[i].w;
    vec3 n3 = textureLod(uCloudDetail, q * 0.3333 + luck * 7.3, 0.0).rgb;
    float n = fine ? n3.r * 0.56 + n3.g * 0.29 + n3.b * 0.15 : n3.r * 0.7 + n3.g * 0.3;
    float kind = uFxA[i].w, star = step(3.5, kind) * step(kind, 4.5), blaze = step(4.5, kind);
    // The heart of a dark star is not carved: it is whole.
    float d = clamp((shape * 1.3 - (1.0 - n) * mix(1.05, 0.3, star)) * 2.8, 0.0, mix(1.0, 4.0, star));
    float hotAll = max(uFxE[i].r, max(uFxE[i].g, uFxE[i].b));
    if (hotAll > 0.001 && heat > 0.002) {
      vec3 hue = uFxE[i].rgb / hotAll;
      // Flame stands in the hollows between the puffs of smoke, and all through it at first.
      float t = heat * hotAll * mix(0.05 + 1.6 * smoothstep(0.7, 0.24, n), 1.0, star);
      float flame = smoothstep(0.06, mix(1.5, 0.6, blaze), t) * shape * uFxC[i].w * mix(1.6, 3.0, blaze) * (1.0 - star);
      vec3 gives = star > 0.5 ? hue * t * 3.0 * shape * uFxC[i].w : fireOf(t) * mix(vec3(1.0), hue * 1.5, 0.55) * flame;
      fire += vec4(gives, flame);
      size += puff * flame;
      weight += flame;
      // What is burning is flame and not yet smoke.
      if (star < 0.5) d *= 1.0 - mix(0.92, 0.985, blaze) * smoothstep(0.08, 0.7, t);
    }
    if (d <= 0.0) continue;
    float thick = d * uFxC[i].w;
    sum += thick;
    colour += uFxD[i].rgb * thick;
    lump += n * thick;
    size += puff * thick;
    weight += thick;
  }
  if (sum > 0.0) { colour /= sum; lump /= sum; }
  if (weight > 0.0) size /= weight;
  return sum;
}

vec3 lamps(vec3 p) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (i >= uLightCount) break;
    vec3 to = uLightAt[i].xyz - p;
    float d2 = dot(to, to), reach = uLightAt[i].w;
    if (d2 >= reach * reach) continue;
    float fall = 1.0 - sqrt(d2) / reach;
    sum += uLightHue[i].rgb * fall * fall;
  }
  return sum;
}
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }

void main() {
  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  vec3 ro = uCamPos;
  float t0 = 1e9, t1 = -1.0;
  for (int i = 0; i < ${MOST}; i++) {
    if (i >= uFxCount) break;
    vec2 h = drum(ro, rd, i);
    if (h.y > h.x) { t0 = min(t0, h.x); t1 = max(t1, h.y); }
  }
  if (t1 <= t0) { oColor = vec4(0.0); return; }
  // The furthest of the four points of the scene this covers, so that it is not cut short at
  // the edge of whatever stands in front.
  vec2 tx = 0.5 / vec2(textureSize(uSceneDist, 0)), lim = uUvScale - tx, suv = vUv * uUvScale;
  float scene = max(max(abs(texture(uSceneDist, clamp(suv + tx, vec2(0.0), lim)).r), abs(texture(uSceneDist, clamp(suv - tx, vec2(0.0), lim)).r)),
                    max(abs(texture(uSceneDist, clamp(suv + vec2(tx.x, -tx.y), vec2(0.0), lim)).r), abs(texture(uSceneDist, clamp(suv - vec2(tx.x, -tx.y), vec2(0.0), lim)).r)));
  t1 = min(t1, scene);
  if (t1 <= t0) { oColor = vec4(0.0); return; }

  bool day = uSunDir.y > -0.04;
  vec3 key = day ? uSunDir : uMoonDir;
  float nu = dot(rd, key);
  // Smoke throws light on past itself a little, and a little back.
  float phase = 0.5 + 2.2 * hg(nu, 0.55) + 1.2 * hg(nu, -0.25);
  vec3 skyUp = skyLight(vec3(0.0, 1.0, 0.0)) / PI, skyLow = skyLight(vec3(0.0, -1.0, 0.0)) / PI;

  float span = t1 - t0, steps = clamp(ceil(span / 4.0), 12.0, 44.0), dt = span / steps;
  float t = t0 + dt * ign(gl_FragCoord.xy, uFrame);
  vec3 light = vec3(0.0);
  float through = 1.0;
  for (int s = 0; s < 44; s++) {
    if (float(s) >= steps || through < 0.012) break;
    vec3 p = ro + rd * t;
    t += dt;
    float over = p.y - max(terrainAt(p.xz, 2.0).x, 0.0);
    vec3 colour, c2;
    vec4 fire, f2;
    float lump, size, l2, s2;
    float air = airAt(p, over, true, colour, fire, lump, size);
    // Up against the eye it thins, the more the greater the body: standing in a cloud of dust or
    // at the edge of a ball of fire you see into it, not a flat colour.
    float close = smoothstep(1.0, 1.0 + clamp(size * 1.1, 4.0, 30.0), t - dt);
    air *= close;
    fire *= close;
    float all = air + fire.a;
    if (all <= 0.0005) { light += through * fire.rgb * dt * uFxDim; continue; }
    // How much of the same air stands between here and the key light: a puff away, and further.
    float reachL = clamp(size * 0.75, 1.5, 32.0);
    float shade = airAt(p + key * reachL, over + key.y * reachL, false, c2, f2, l2, s2) * reachL * 1.3
                + airAt(p + key * reachL * 3.4, over + key.y * reachL * 3.4, false, c2, f2, l2, s2) * reachL * 2.6 + air * reachL * 0.35;
    float lit = exp(-shade) * 0.88 + exp(-shade * 0.2) * 0.12;
    vec3 keyLight = (day ? sunLight(p.y) : uMoonLight * 1.5) * lit * phase * 0.34;
    // Less of the sky reaches down into the hollows between the puffs.
    vec3 around = mix(skyLow, skyUp, 0.3 + 0.7 * lit) * mix(0.42, 1.0, smoothstep(0.34, 0.72, lump));
    // Its own fire lights the smoke beside it.
    vec3 got = colour * (keyLight + around + lamps(p) * 0.22 + fire.rgb * size * 0.8 * uFxDim);
    float a = 1.0 - exp(-all * dt);
    light += through * a * (got * air + fire.rgb * uFxDim) / all;
    through *= 1.0 - a;
  }
  oColor = vec4(light, 1.0 - through);
}`;

const JOIN_FS = `
uniform sampler2D uFxAir;
uniform vec2 uFxScale;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec2 tx = 0.5 / vec2(textureSize(uFxAir, 0));
  vec4 m = texture(uFxAir, clamp(vUv * uFxScale, tx, uFxScale - tx));
  if (m.a < 0.003 && m.r + m.g + m.b < 0.003) discard;
  oColor = m;
}`;

/** @param {WebGL2RenderingContext} gl @param {any} S */
export function createMedia(gl, S) {
  const march = program(gl, 'unbound-air', null, MARCH_FS), join = program(gl, 'unbound-air-join', null, JOIN_FS);
  const chance = S.rng('fx-air');
  /** @type {any[]} */
  const bodies = [];
  const A = new Float32Array(MOST * 4), B = new Float32Array(MOST * 4), C = new Float32Array(MOST * 4), D = new Float32Array(MOST * 4), E = new Float32Array(MOST * 4);
  const u = { uFxCount: 0, uFxA: A, uFxB: B, uFxC: C, uFxD: D, uFxE: E, uFxWind: BREEZE, uFxDim: 1 };
  let half = null;
  const stats = { passes: 0, made: 0 };
  const ease = (x) => 1 - (1 - x) * (1 - x) * (1 - x);

  // Where a body is now, as the shader is told it. Each grows and thins by its own rule.
  function tell(b, i, now) {
    const age = Math.max(0, now - b.born), k = clamp(age / b.life), o = i * 4;
    const fade = smoothstep(0, b.rise ?? 0.08, k) * (1 - smoothstep(b.wane ?? 0.55, 1, k));
    let x = b.at[0], y = b.at[1], z = b.at[2], R = b.radius, tall = b.height, drumR, y0, y1, own = b.own ?? 0, thin = 1;
    if (b.rides != null) {
      // It stands on the land as the land is now: the floor of the hole when the hole is made, the
      // side of the mountain when the mountain rises.
      const h = S.terrain.height(x, z);
      if (h > -40) y = b.at[1] = b.floats ? Math.max(y, Math.max(h, 0) + b.rides) : Math.max(h, 0) + b.rides;
    }
    if (b.kind === BODY.column) {
      // It climbs fast and then ever slower, and goes on widening after.
      tall = b.height * (1 - Math.exp(-age * b.climb / b.height)) + 4;
      R = b.radius * (0.55 + 0.45 * ease(clamp(age / 2.5))) * (1 + 0.35 * k);
      drumR = Math.max(R * 2.35, R * (0.9 + 1.3 * own) * 1.05) + tall * 0.32;
      y0 = y - Math.max(3, R); y1 = y + tall * 1.4 + R;
    } else if (b.kind === BODY.ball) {
      R = b.radius * (0.25 + 0.75 * ease(clamp(age / (b.swell ?? 0.5)))) * (1 + 0.5 * k);
      y += (b.lift ?? 0) * age;
      drumR = R * 1.13; y0 = y - R * 1.13; y1 = y + R * 1.13;
    } else if (b.kind === BODY.whirl) {
      tall = b.height * ease(clamp(age / 1.6));
      drumR = R * 1.5; y0 = y - Math.max(2, R * 0.5); y1 = y + tall * 1.1;
    } else if (b.kind === BODY.ring) {
      R = b.radius * ease(k) + 2;
      tall = b.height * (0.45 + 0.9 * ease(clamp(k * 2.5)));
      // It runs over the ground, up hill and down: the drum holds the highest and lowest of it.
      let lo = y, hi = y;
      for (let i = 0; i < 8; i++) {
        const h = S.terrain.height(x + Math.cos(i * 0.7854) * R, z + Math.sin(i * 0.7854) * R);
        if (h > -40) { lo = Math.min(lo, Math.max(h, 0)); hi = Math.max(hi, h); }
      }
      drumR = R + tall * 2.6; y0 = lo - tall * 0.5; y1 = hi + tall * 1.7;
      // An eye that stands outside the blast is not left standing in its dust: the wall thins
      // away as it comes up to them. (One far above it sees the whole of it.)
      const eye = S.game.camera.sample(1).pos, off = Math.hypot(eye[0] - x, eye[2] - z);
      if (off > (b.spare ?? 0) && eye[1] < hi + tall * 2.5) thin = 1 - 0.88 * smoothstep(off - tall * 3.5, off - tall * 0.9, R);
    } else if (b.kind === BODY.blaze) {
      R = b.radius * (0.3 + 0.7 * ease(clamp(age / 0.6)));
      drumR = R * 1.12; y0 = y - R * 0.45; y1 = y + R * 1.9;
    } else {
      R = b.radius * ease(clamp(age / 0.7)) * (1 - 0.9 * smoothstep(0.9, 1, k));
      drumR = R * 1.05; y0 = y - R * 1.05; y1 = y + R * 1.05;
    }
    A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = b.kind + (b.kind === BODY.column ? 0.4 * (1 - clamp(b.skirt ?? 1)) : 0);
    B[o] = drumR; B[o + 1] = y0; B[o + 2] = y1; B[o + 3] = age;
    // Thick enough to hide what is behind it across its own width, whatever its size.
    C[o] = R; C[o + 1] = tall; C[o + 2] = k; C[o + 3] = b.thick * fade * thin * 3.2 / Math.max(b.kind === BODY.ring ? tall : R, 2);
    D[o] = b.colour[0]; D[o + 1] = b.colour[1]; D[o + 2] = b.colour[2]; D[o + 3] = b.luck;
    const hot = typeof b.heat === 'number' ? [b.heat, b.heat, b.heat] : b.heat;
    // The fire in a column dies down as it stands; a blaze burns for as long as it is there.
    const cool = b.kind === BODY.column ? Math.exp(-age * 0.4) : b.kind === BODY.blaze ? fade : 1;
    E[o] = hot[0] * cool; E[o + 1] = hot[1] * cool; E[o + 2] = hot[2] * cool; E[o + 3] = own;
    b.now = { at: [x, y, z], radius: R, height: tall, drum: drumR, y0, y1, fade };
  }

  const media = {
    BODY, AIRS, stats,
    get live() { return bodies.length; },
    get bodies() { return bodies; },

    /**
     * A body of air stood up somewhere. Returns it; write to `.at` to carry it about.
     * @param {number} kind one of BODY @param {number[]} at @param {object} how
     *   radius, height, life (s), colour, thick, heat (how hot: a number for fire's own colours, or
     *   [r, g, b] for fire of another colour), own, climb
     *   (m/s at first, a column), swell (s, a ball), lift (m/s, a ball), rise, wane, delay.
     *   skirt (a column): how much of the smoke about its foot it has, 0 to 1 (1).
     *   rides: m over the land as it is now, kept as the land changes (floats: only as it rises). spare (a ring): the eye
     *   within this many metres of its middle is not spared its dust.
     */
    add(kind, at, how) {
      const b = { kind, at: [...at], radius: 20, height: 120, life: 10, colour: AIRS.smoke.colour, thick: 1, heat: 0, climb: 40, luck: chance(), ...how, born: S.time.now + (how.delay ?? 0) };
      if (bodies.length >= MOST) {
        // The one nearest its end makes way.
        let old = 0;
        for (let i = 1; i < bodies.length; i++) if ((S.time.now - bodies[i].born) / bodies[i].life > (S.time.now - bodies[old].born) / bodies[old].life) old = i;
        bodies.splice(old, 1);
      }
      bodies.push(b);
      stats.made++;
      return b;
    },
    step() {
      for (let i = bodies.length - 1; i >= 0; i--) if (S.time.now - bodies[i].born >= bodies[i].life) bodies.splice(i, 1);
    },

    // A veil (src/render/renderer.js): laid over the finished scene, then steadied with it.
    draw(frame, view, dist) {
      if (!bodies.length) return;
      const now = S.time.now, post = S.game.renderer.post, scene = post.scene.target;
      let n = 0;
      for (const b of bodies) if (now >= b.born) tell(b, n++, now);
      if (!n) return;
      const vw = scene.vw ?? scene.w, vh = scene.vh ?? scene.h;
      if (!half || half.full[0] !== scene.w || half.full[1] !== scene.h) {
        const w = Math.ceil(scene.w / 2), h = Math.ceil(scene.h / 2), tex = texture(gl, { w, h, format: 'rgba16f' });
        half = { tex, target: target(gl, [tex]), w, h, full: [scene.w, scene.h] };
      }
      const hw = Math.ceil(vw / 2), hh = Math.ceil(vh / 2);
      half.target.vw = hw; half.target.vh = hh;
      u.uFxCount = n;
      u.uFxDim = Math.min(1.6, 0.62 / (view.sky?.exposure || 0.62)) ** 0.8;
      gl.disable(gl.BLEND);
      bindTarget(gl, half.target);
      march.use(frame, u, { uSceneDist: dist });
      fullscreen(gl);
      bindTarget(gl, scene);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      join.use({ uFxAir: half.tex, uFxScale: [hw / half.w, hh / half.h] });
      fullscreen(gl);
      gl.disable(gl.BLEND);
      stats.passes++;
    },
    clear() { bodies.length = 0; },
  };
  return media;
}
