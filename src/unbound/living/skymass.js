// The great masses of the sky that the living world raises: a storm's tower of cloud with its
// rain hung under it, a mountain's column of ash, the pall over a burning forest
// (docs/unbound/living.md).
//
// Each is a volume standing at a place in the world, marched through with the same noise and lit
// by the same sun, sky and haze as the game's own clouds (src/shaders/clouds.js), so that it sits
// in the picture as weather and not as an effect. It is a veil: laid over the finished scene and
// then filtered with it.
//
// What it costs is kept down in four ways (tools/unbound/living/cost.mjs measures it). Each mass
// is held in a few upright drums (its rain, its body, its crown); a mass none of whose drums is in
// the picture is left out, and when none is left there is no pass at all. The march is made into
// a picture of half the size, as the game's own clouds are, and only within the part of it the
// drums cover. That picture is then laid over the whole one by a join that asks of each texel how
// far off the scene is there, so that a ridge or a branch in front of a storm keeps its own edge.
// And the march itself reads the noise as seldom as it can: a ray that meets no drum is done at
// once; the empty air inside a mass's bounds is crossed in strides as long as the heaps there
// fall short of it; rain is crossed in a score of strides and shaded by the cloud's shape alone;
// and of the three strides toward the light only the nearest reads the small heaps.
//
// A mass: { kind, seed, x, y, z, r, tall, density, lean: [x, z], glow, dark, crown, rain, boil, flash: [x, y, z, power] }
//   kind 0  a storm cell: (x, y, z) the middle of its flat underside, r the reach of its body
//           (the anvil spreads wider), tall from the underside to the top. Rain hangs under it.
//   kind 1  a column: (x, y, z) its foot, r the reach of its umbrella, tall its height.
import { program, texture, target, destroyTarget, destroyTexture, bindTarget, fullscreen } from '../../gl/gl.js';
import { clamp } from '../../core/math.js';
import { COMMON } from '../../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL } from '../../shaders/world.js';
import { FROXEL_LOOKUP_GLSL } from '../../shaders/froxels.js';

export const MASSES = 6;
const DRUMS = 3;      // to a mass
const mix = (a, b, t) => a + (b - a) * t;
// The thin outskirts of a storm's bounds hold no cloud: where bodyOf() below is under this the
// heaps would have to stand higher than one place in thousands has them, and it is left empty.
const ENV_LEAST = 0.25;
// And so its drums need reach no farther than where the bounds fall to that: so much of the
// widths below (1 - smoothstep(0.35, 1.2, r) is ENV_LEAST at r = EDGE).
const EDGE = (() => {
  let lo = 0, hi = 1;
  for (let k = 0; k < 30; k++) { const x = (lo + hi) / 2; if (x * x * (3 - 2 * x) < 1 - ENV_LEAST) lo = x; else hi = x; }
  return 0.35 + 0.85 * hi;
})();

/**
 * The drums that hold a mass, each [x, z, reach, y0, y1]: outside them bodyOf() below is nothing,
 * so these must be kept in step with it. Each number is the widest that part can be.
 * @param {any} m a mass
 */
export function drumsOf(m) {
  const lx = m.lean?.[0] ?? 0, lz = m.lean?.[1] ?? 0, lean = Math.hypot(lx, lz), R = m.r, H = m.tall;
  if (m.kind !== 0) {
    // A column: a stem to half its height (0.27 of its reach at the widest, 1.2 times that to
    // where it is nothing), carried a quarter of its lean; over it the umbrella.
    return [
      [m.x + lx * 0.125, m.z + lz * 0.125, R * 0.324 + lean * 0.125, m.y, m.y + H * 0.5],
      [m.x + lx * 0.625, m.z + lz * 0.625, R * 1.2 + lean * 0.375, m.y + H * 0.5, m.y + H],
    ];
  }
  const crown = clamp(m.crown ?? 1), rain = m.rain ?? 1, out = [];
  // The rain under it, down to the sea.
  if (rain > 0) out.push([m.x, m.z, R * 1.05, Math.min(m.y, 0), m.y]);
  // The body, to where the crown begins to spread (0.62 of its height): widest at its foot
  // (1.42 of its reach), and its top carried 0.145 of the lean by then.
  out.push([m.x, m.z, Math.max(R * 1.42 * EDGE, R * 1.16 * EDGE + lean * crown * 0.145), m.y, m.y + H * 0.62]);
  // The crown: an anvil up to 2.05 of its reach across and a quarter longer down the wind,
  // carried from 0.145 of the lean to the whole of it. Its top thins out a little under its height.
  const wide = R * EDGE * mix(1.16, 2.05, crown * crown) * mix(1, 1.25, crown);
  out.push([m.x + lx * crown * 0.5725, m.z + lz * crown * 0.5725, wide + lean * crown * 0.4275, m.y + H * 0.62, m.y + H * 0.96]);
  return out;
}

const NOTHING = new Float32Array([0, 0, 0, 0]), NOWHERE = new Float32Array([1e9, 1e9, 0, 0]);

// A drum as eight-sided, for asking whether and where it is in the picture: its corners, as
// they lie from the eye.
const RIM = 1 / Math.cos(Math.PI / 8);
function cornersOf([x, z, r, y0, y1], eye) {
  const out = [];
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4, px = x + Math.cos(a) * r * RIM - eye[0], pz = z + Math.sin(a) * r * RIM - eye[2];
    out.push([px, y0 - eye[1], pz], [px, y1 - eye[1], pz]);
  }
  return out;
}

/**
 * Where a drum lies in the picture: null when no part of it does, else [x0, y0, x1, y1] from -1
 * to 1. `m` is the view's matrix (column-major, from the eye, as the renderer keeps it) and
 * `planes` its frustum.
 * @param {number[]} drum @param {ArrayLike<number>} eye @param {ArrayLike<number>} m @param {readonly number[][]} planes
 */
export function drumInView(drum, eye, m, planes) {
  const c = cornersOf(drum, eye);
  for (const p of planes) if (c.every((v) => p[0] * v[0] + p[1] * v[1] + p[2] * v[2] + p[3] < 0)) return null;
  // Each corner through the view; an edge that passes behind the eye is cut off just before it.
  const clip = c.map((v) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15]]);
  const rect = [Infinity, Infinity, -Infinity, -Infinity], NEAR = 0.05;
  const put = (x, y, w) => { rect[0] = Math.min(rect[0], x / w); rect[1] = Math.min(rect[1], y / w); rect[2] = Math.max(rect[2], x / w); rect[3] = Math.max(rect[3], y / w); };
  const edge = (a, b) => {
    const A = clip[a], B = clip[b];
    if (A[2] < NEAR && B[2] < NEAR) return;
    if (A[2] >= NEAR) put(A[0], A[1], A[2]);
    if (B[2] >= NEAR) put(B[0], B[1], B[2]);
    if ((A[2] < NEAR) !== (B[2] < NEAR)) { const t = (NEAR - A[2]) / (B[2] - A[2]); put(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, NEAR); }
  };
  for (let k = 0; k < 8; k++) {
    const n = (k + 1) % 8;
    edge(k * 2, k * 2 + 1); edge(k * 2, n * 2); edge(k * 2 + 1, n * 2 + 1);
    // Across the lids as well: an eye inside the drum looks out through them.
    edge(k * 2, ((k + 4) % 8) * 2); edge(k * 2 + 1, ((k + 4) % 8) * 2 + 1);
  }
  if (!(rect[2] > rect[0])) return null;
  return [Math.max(rect[0], -1), Math.max(rect[1], -1), Math.min(rect[2], 1), Math.min(rect[3], 1)];
}

// With COUNT defined it draws no cloud: each ray writes how often it read the noise and how many
// strides it took, for the tools (tools/unbound/living/cost.mjs), which a busy machine cannot change.
const FS = `
#ifdef COUNT
float gAsked = 0.0, gStrides = 0.0;
#define ASKED gAsked += 1.0;
#define STRODE gStrides += 1.0;
#else
#define ASKED
#define STRODE
#endif
#define ENV_LEAST ${ENV_LEAST.toFixed(3)}
#define BASE_LIFT 0.02
#define BASE_SOFT 0.05
#define LACK_REACH 0.1
#define EMPTY_STEP 1.6
#define RAIN_STEP 3.2
#define RAIN_MOST 18.0
#define RAIN_SHADE 9.0
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
${FROXEL_LOOKUP_GLSL}
uniform sampler3D uCloudBody;
uniform sampler3D uCloudDetail;
uniform sampler2D uSceneDist;
uniform vec2 uFullSize;           // the whole picture, in its texels
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform float uFrame, uTime, uNight;
uniform int uMassCount;
uniform vec4 uMassA[${MASSES}];   // the middle of its foot (x, y, z), and how far it reaches
uniform vec4 uMassB[${MASSES}];   // how tall, which kind, how thick, a number of its own
uniform vec4 uMassC[${MASSES}];   // how far its top is carried downwind (x, z), its darkness, the glow at its foot
uniform vec4 uMassD[${MASSES}];   // how far its crown has spread (0 to 1), how much rain hangs under it, how fast it boils
uniform vec4 uMassF[${MASSES}];   // a fire inside it: where, and how bright
uniform vec4 uDrumA[${MASSES * DRUMS}];   // the drums that hold it: the middle (x, z), the reach, and no more
uniform vec4 uDrumB[${MASSES * DRUMS}];   // from what height to what height
layout(location = 0) out vec4 oColor;   // their light, and how much of what is behind they hide
layout(location = 1) out vec2 oDist;    // how far off the nearest of them begins, and how far this ray was let go

float hgPhase(float c, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5));
}

// How much of a mass stands at a point before the noise breaks it up: 0 outside it. q is the
// point from the middle of the foot, h its height through the mass. rainy: it is the rain under
// a storm, not the cloud.
float gEnv = 0.0;
// And how far the last point asked of was from holding any cloud, where it held none: by how
// much the heaps would have had to be higher there. The march strides the longer for it.
float gLack = 0.0;
float bodyOf(int i, vec3 q, out float h, out float rainy) {
  float R = uMassA[i].w, H = uMassB[i].x;
  vec2 lean = uMassC[i].xy;
  h = q.y / H;
  rainy = 0.0;
  if (uMassB[i].y < 0.5) {
    if (h > 1.0) return 0.0;
    if (h < 0.0) {
      rainy = 1.0;
      float r = length(q.xz);
      return (1.0 - smoothstep(R * 0.35, R * 1.05, r)) * smoothstep(0.0, 0.02, -h) * uMassD[i].y;
    }
    // A broad dark foot, a tower drawn in a little at the waist, and a crown that spreads into
    // an anvil which the wind carries on ahead of it.
    float crown = uMassD[i].x;
    vec2 c = lean * smoothstep(0.5, 1.0, h) * crown;
    vec2 o = q.xz - c;
    // The anvil is longer downwind than it is wide.
    vec2 w = normalize(lean + vec2(1e-4, 0.0));
    float along = dot(o, w), across = dot(o, vec2(-w.y, w.x));
    float spread = smoothstep(0.62, 0.9, h) * crown;
    float r = length(vec2(along / mix(1.0, 1.25, spread), across));
    float waist = mix(1.42, 1.08, smoothstep(0.0, 0.4, h)) + 0.08 * smoothstep(0.4, 0.62, h);
    float rad = R * mix(waist, 2.05, spread * spread);
    // The top: a dome over the updraft, falling away to the anvil's thin edge.
    float top = mix(1.0 - 0.35 * smoothstep(0.0, 1.0, r / R), 0.95 - 0.1 * smoothstep(0.4, 1.9, r / R), crown);
    // The underside is no plate: it rises a little toward its rim, and gives way over enough
    // height for the heaps to hang from it unevenly. (More lift than this, and the dark slab a
    // storm is from under it shrinks to a lens.)
    float lift = BASE_LIFT * smoothstep(0.4, 1.0, r / rad);
    return (1.0 - smoothstep(rad * 0.35, rad * 1.2, r)) * (1.0 - smoothstep(top - 0.14, top, h)) * smoothstep(-0.004 + lift, BASE_SOFT + lift * 1.6, h);
  }
  if (h < 0.0 || h > 1.0) return 0.0;
  // A stem that widens as it climbs and is bent downwind, under an umbrella where it stalls.
  vec2 c = lean * h * h;
  float r = length(q.xz - c);
  float cap = smoothstep(0.5, 0.86, h) * uMassD[i].x;
  float rad = R * mix(0.14 + 0.26 * h, 1.0, cap * cap);
  return (1.0 - smoothstep(rad * 0.3, rad * 1.2, r)) * (1.0 - smoothstep(0.84, 1.0, h)) * smoothstep(0.0, 0.03, h);
}

float densityAt(int i, vec3 p, float lod, bool fine, out float h, out float rainy) {
  vec4 A = uMassA[i], B = uMassB[i];
  bool storm = B.y < 0.5;
  float env = bodyOf(i, p - A.xyz, h, rainy);
  gEnv = env;
  gLack = 0.0;
  if (env <= 0.002) return 0.0;
  if (rainy > 0.5) {
    // It falls in curtains, not as one grey block; and where no curtain hangs nothing more is asked.
    float curtain = smoothstep(0.45, 0.8, textureLod(uCloudBody, vec3(p.x + p.y * 0.3, 0.0, p.z + p.y * 0.2) / 3900.0 + B.w * 1.9, 1.0).g);
    ASKED
    if (curtain <= 0.0) return 0.0;
    // Slanting streaks, thin enough to see the land through.
    vec3 s = vec3(p.x + p.y * 0.3, p.y * 0.05 + uTime * 9.0, p.z + p.y * 0.2) / 1700.0;
    float streak = textureLod(uCloudBody, s + B.w, lod).r;
    ASKED
    return env * smoothstep(0.5, 0.92, streak) * curtain * 0.075 * B.z;
  }
  if (storm) {
    // The outskirts of a storm's bounds are empty (ENV_LEAST above), and the march is told how
    // far it is from where they are not; within them the heaps are held down a little toward
    // that edge, so that none is cut off at it.
    if (env <= ENV_LEAST) { gLack = 1.3 - 3.0 * env; return 0.0; }
    env -= max(0.0, 0.4 - env) * 2.0;
  }
  float scale = storm ? 5600.0 : max(A.w * 1.7, 380.0);
  float boil = uMassD[i].z;
  // A storm's body turns over slowly; a column boils upward.
  vec3 drift = storm ? vec3(uTime * 4.0, -uTime * 9.0, uTime * 2.5) : vec3(0.0, -uTime * boil, 0.0);
  float gain = storm ? 1.9 : 1.5;
  vec4 n = textureLod(uCloudBody, (p + drift) / scale + B.w * 0.371, lod);
  ASKED
  // Heaps upon heaps: the outline is pushed in and out by a good part of its own width. The
  // great heaps are asked first: where they are low enough that the small ones laid on them at
  // their highest could not reach, there is nothing here, and the small ones are not asked.
  float great = (n.r * 0.55 + n.g * 0.45) * 0.6;
  float most = env + (great + 0.4 - 0.66) * gain - 0.5;
  if (most <= -0.2) { gLack = -most; return 0.0; }
  vec4 m = textureLod(uCloudBody, (p + drift * 1.3) / (scale * 0.43) + B.w * 0.77, lod);
  ASKED
  float puff = great + (m.r * 0.5 + m.g * 0.5) * 0.4;
  float field = env + (puff - 0.66) * gain - 0.5;
  if (field <= -0.2) { gLack = -field; return 0.0; }
  if (fine) {
    // Cauliflower on every heap: small hard lumps all over the face of it.
    vec3 f = textureLod(uCloudDetail, (p + drift * 1.6) / (scale * 0.2) + n.gbr * 0.2, max(lod - 0.3, 0.0)).rgb;
    ASKED
    field += ((f.r * 0.6 + f.g * 0.28 + f.b * 0.12) - 0.55) * (storm ? 0.42 : 0.34);
  }
  // The crown of a storm frays into ice; the rest of it is hard-edged.
  float d = field / (storm ? mix(0.13, 0.3, smoothstep(0.66, 0.95, h)) : 0.14);
  return clamp(d, 0.0, 1.0) * B.z;
}

// How thick it is at a point on the light's way to another: the great heaps alone, one reading.
float shadeAt(int i, vec3 p, float lod) {
  vec4 A = uMassA[i], B = uMassB[i];
  bool storm = B.y < 0.5;
  float h, rainy;
  float env = bodyOf(i, p - A.xyz, h, rainy);
  if (env <= (storm ? ENV_LEAST : 0.002) || rainy > 0.5) return 0.0;
  if (storm) env -= max(0.0, 0.4 - env) * 2.0;
  float scale = storm ? 5600.0 : max(A.w * 1.7, 380.0);
  vec3 drift = storm ? vec3(uTime * 4.0, -uTime * 9.0, uTime * 2.5) : vec3(0.0, -uTime * uMassD[i].z, 0.0);
  vec4 n = textureLod(uCloudBody, (p + drift) / scale + B.w * 0.371, lod);
  ASKED
  float field = env + ((n.r * 0.55 + n.g * 0.45) * 0.6 + 0.2 - 0.66) * (storm ? 1.9 : 1.5) - 0.5;
  return clamp(field / (storm ? mix(0.13, 0.3, smoothstep(0.66, 0.95, h)) : 0.14), 0.0, 1.0) * B.z;
}

// The stretch of a ray that lies within a mass's drums: from where it enters the first of them
// to where it leaves the last.
bool spanOf(int i, vec3 ro, vec3 rd, out float t0, out float t1) {
  t0 = 1e9; t1 = -1.0;
  float a = dot(rd.xz, rd.xz);
  for (int k = 0; k < ${DRUMS}; k++) {
    vec4 D = uDrumA[i * ${DRUMS} + k], Y = uDrumB[i * ${DRUMS} + k];
    if (D.z <= 0.0) continue;
    vec2 o = ro.xz - D.xy;
    float b = dot(o, rd.xz), c = dot(o, o) - D.z * D.z;
    float ta = 0.0, tb = 1e9;
    if (a > 1e-8) {
      float disc = b * b - a * c;
      if (disc <= 0.0) continue;
      float s = sqrt(disc);
      ta = (-b - s) / a; tb = (-b + s) / a;
    } else if (c > 0.0) continue;
    if (abs(rd.y) > 1e-6) {
      float ya = (Y.x - ro.y) / rd.y, yb = (Y.y - ro.y) / rd.y;
      ta = max(ta, min(ya, yb)); tb = min(tb, max(ya, yb));
    } else if (ro.y < Y.x || ro.y > Y.y) continue;
    ta = max(ta, 0.0);
    if (tb <= ta) continue;
    t0 = min(t0, ta); t1 = max(t1, tb);
  }
  return t1 > t0;
}

void main() {
  // One texel here stands for four of the whole picture: the ray goes through the middle of them.
  ivec2 low = ivec2(gl_FragCoord.xy), full = low * 2, last = ivec2(uFullSize) - 1;
  vec2 uv = min((vec2(full) + 1.0) / uFullSize, vec2(1.0));
  vec2 ndc = uv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  vec3 ro = uCamPos;
  // Most rays of most pictures meet none of them, and are done with here.
  bool met = false;
  for (int i = 0; i < ${MASSES}; i++) {
    float t0, t1;
    if (i < uMassCount && spanOf(i, ro, rd, t0, t1)) met = true;
  }
  if (!met) {
    oColor = vec4(0.0);
    oDist = vec2(1e9);
    return;
  }
  // How far the ray may go: to the farthest of the four on one texel and the nearest on the
  // next, like a chequerboard, so that wherever the scene has an edge the join finds a neighbour
  // that was marched to this side of it and another to that.
  float s0 = abs(texelFetch(uSceneDist, min(full, last), 0).r), s1 = abs(texelFetch(uSceneDist, min(full + ivec2(1, 0), last), 0).r);
  float s2 = abs(texelFetch(uSceneDist, min(full + ivec2(0, 1), last), 0).r), s3 = abs(texelFetch(uSceneDist, min(full + ivec2(1, 1), last), 0).r);
  float scene = ((low.x + low.y) & 1) == 0 ? max(max(s0, s1), max(s2, s3)) : min(min(s0, s1), min(s2, s3));
  float jitter = ign(gl_FragCoord.xy, mod(uFrame, 8.0));
  float front = 1e9;

  bool dayKey = uSunDir.y > -0.06;
  vec3 key = dayKey ? uSunDir : uMoonDir;
  float nu = dot(rd, key);
  float phase = mix(hgPhase(nu, 0.62), hgPhase(nu, -0.2), 0.32) + hgPhase(nu, 0.86) * 0.1;
  vec3 skyUp = skyLight(vec3(0.0, 1.0, 0.0)) / PI;
  vec3 skyDown = skyLight(vec3(0.0, -1.0, 0.0)) / PI;

  vec3 total = vec3(0.0);
  float clear = 1.0;
  bool any = false;
  // Farthest first: each is laid over what is behind it.
  for (int i = 0; i < ${MASSES}; i++) {
    if (i >= uMassCount) break;
    float t0, t1;
    if (!spanOf(i, ro, rd, t0, t1)) continue;
    t1 = min(t1, scene);
    if (t1 <= t0) continue;
    vec4 A = uMassA[i], B = uMassB[i], C = uMassC[i], F = uMassF[i];
    bool storm = B.y < 0.5;
    float sigma = storm ? 0.02 : 0.05 * clamp(420.0 / A.w, 0.25, 1.6);
    // Long strides through the empty air about it, short ones inside it.
    float stride = clamp((t1 - t0) / 14.0, 60.0, 520.0);
    // How far the heaps can rise over a metre is as their size: so many metres to each part by
    // which they fall short.
    float lackReach = (storm ? 5600.0 : max(A.w * 1.7, 380.0)) * LACK_REACH;
    float wetLeast = min(A.w * 2.1, t1 - t0) / RAIN_MOST;
    // The first stride is begun at a different place in each pixel and each frame: a thin edge of
    // the mass that a long stride would step over in one row of the picture and catch in the next
    // is then caught in a share of the frames, and the filter makes a soft edge of it, not dashes.
    float t = t0 + stride * jitter, tEmpty = t0;
    vec3 light = vec3(0.0);
    float through = 1.0, weighted = 0.0, began = 1e9;
    vec3 keyLow = dayKey ? sunLight(A.y) : uMoonLight * 1.4;
    vec3 keyHigh = dayKey ? sunLight(A.y + B.x) : uMoonLight * 1.65;
    bool inside = false;
    for (int s = 0; s < 84; s++) {
      if (t >= t1 || through < 0.02) break;
      STRODE
      float fine = storm ? clamp(t * 0.0095, 36.0, 210.0) : clamp(max(t * 0.0095, A.w * 0.03), 6.0, 200.0);
      // Rain is soft and is asked of seldom: in no more than a score of strides through all of it.
      float wet = max(fine * RAIN_STEP, wetLeast);
      float lod = clamp(log2(max(t, 1.0) / 2600.0), 0.0, 4.0);
      bool detail = t < 17000.0;
      vec3 p = ro + rd * t;
      float h, rainy;
      float d = densityAt(i, p, lod, detail, h, rainy);
      if (d <= 0.0005) {
        inside = false;
        tEmpty = t;
        // Through the empty air about it in long strides, and in the air within its bounds that
        // the heaps do not reach, the longer the farther they are from reaching it. A stride that
        // lands inside is brought back to the face below.
        t += gEnv <= 0.002 ? max(stride, fine) : rainy > 0.5 ? wet : max(fine * EMPTY_STEP, min(stride, (gLack - 0.2) * lackReach));
        continue;
      }
      if (!inside) {
        inside = true;
        if (rainy < 0.5 && t > tEmpty) {
          // Come in from the empty air: find the face of it, so that it stands where it stands
          // whichever frame looks, and take the first sample just behind it.
          float lo = tEmpty, hi = t;
          for (int k = 0; k < 4; k++) {
            float mid = 0.5 * (lo + hi), hh, rr;
            if (densityAt(i, ro + rd * mid, lod, detail, hh, rr) > 0.0005) hi = mid; else lo = mid;
          }
          t = hi + fine * 0.5 * jitter;
          p = ro + rd * t;
          d = densityAt(i, p, lod, detail, h, rainy);
        }
      }
      // Finely at the face of it, where it is seen; then longer as less and less shows through.
      float dt = rainy > 0.5 ? wet : fine * (1.0 + smoothstep(0.25, 0.85, 1.0 - through));
      d *= smoothstep(0.0, 240.0, t);
      if (d > 0.0005) {
        float tau = 0.0, hh, rr;
        if (rainy > 0.5) {
          // Rain stands in the shade of what it fell from: asked of the cloud's shape alone,
          // where the light's way to this place crosses just over its underside.
          float up = (A.y + B.x * 0.05 - p.y) / max(key.y, 0.1);
          tau = bodyOf(i, p + key * up - A.xyz, hh, rr) * RAIN_SHADE;
        } else {
          // Toward the light in three lengthening strides (1.8 km in all through a storm).
          float reach = storm ? 150.0 : max(A.w * 0.16, 19.0), at = 0.0;
          for (int k = 0; k < 3; k++) {
            at += reach;
            // The near stride of them sees the small heaps too, which shade one another; the far ones do not.
            vec3 q = p + key * (at - reach * 0.5);
            tau += (k == 0 ? densityAt(i, q, lod + 0.5, false, hh, rr) : shadeAt(i, q, lod + 0.5 + float(k) * 0.7)) * reach;
            reach *= 2.9;
          }
          tau *= sigma * 0.8;
        }
        float hc = clamp(h, 0.0, 1.0);
        float sun = exp(-tau) * phase + exp(-tau * 0.27) * mix(phase, 1.0 / (4.0 * PI), 0.62) * 0.46 + exp(-tau * 0.07) * 0.028;
        float powder = 1.0 - 0.52 * exp(-tau * 2.1) * clamp(0.65 - nu, 0.0, 1.0);
        vec3 amb = mix(skyDown * 0.85 + skyUp * 0.18, skyUp * 1.18, pow(hc, 0.75)) * (1.0 - d * 0.35);
        vec3 lit = mix(keyLow, keyHigh, hc) * sun * powder * 2.35 + amb * 0.9;
        // A storm is dark underneath and bright at its crown; ash is dark all through.
        vec3 tint = storm ? mix(vec3(0.3, 0.3, 0.33), vec3(1.0, 0.99, 0.97), smoothstep(0.0, 0.5, hc)) * mix(1.0, 0.62, C.z * (1.0 - smoothstep(0.0, 0.3, hc)))
                          : mix(vec3(0.17, 0.145, 0.13), vec3(0.4, 0.37, 0.345), smoothstep(0.15, 0.95, hc)) * (1.0 - 0.5 * C.z);
        if (rainy > 0.5) tint = vec3(0.3, 0.34, 0.42);
        lit *= tint;
        // The fire inside it.
        vec3 toFire = F.xyz - p;
        lit += vec3(0.62, 0.74, 1.0) * F.w * 52.0 / (1.0 + dot(toFire, toFire) / (A.w * A.w * 0.045));
        // And what burns at its foot.
        lit += vec3(1.0, 0.3, 0.06) * C.w * 30.0 * exp(-hc * 8.0);
        float step_ = exp(-d * sigma * dt);
        began = min(began, t);
        light += through * lit * (1.0 - step_);
        weighted += through * (1.0 - step_) * t;
        through *= step_;
      }
      t += dt;
    }
    float cover = 1.0 - through;
    if (cover < 0.004) continue;
    front = min(front, began);
    // The air between here and there, as it lies on everything else at that distance.
    vec3 inScatter, trans;
    sampleFroxelAerial(uv, weighted / cover, inScatter, trans);
    light = light * trans + inScatter * cover;
    total = light + total * through;
    clear *= through;
    any = true;
  }
  oColor = any ? vec4(total, 1.0 - clear) : vec4(0.0);
  oDist = vec2(front, scene);
#ifdef COUNT
  oColor = vec4(gAsked, gStrides, 0.0, 0.0);
#endif
}`;

// The half-size picture laid over the whole one: each texel takes of the four about it most from
// those whose rays were let go as far as the scene lies here (src/shaders/clouds.js joins the
// game's own clouds so).
const JOIN_FS = `
uniform sampler2D uSceneDist;
uniform sampler2D uLowColor;
uniform sampler2D uLowDist;
uniform vec2 uLowSize;
out vec4 oColor;
void main() {
  float scene = abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r);
  ivec2 size = ivec2(uLowSize);
  vec2 p = gl_FragCoord.xy * 0.5 - 0.5;
  ivec2 c = ivec2(floor(p));
  vec2 f = p - vec2(c);
  vec4 sum = vec4(0.0);
  float total = 0.0;
  float want = log(clamp(scene, 1.0, 50000.0));
  for (int j = 0; j <= 1; j++) for (int i = 0; i <= 1; i++) {
    ivec2 q = clamp(c + ivec2(i, j), ivec2(0), size - 1);
    float w = (i == 0 ? 1.0 - f.x : f.x) * (j == 0 ? 1.0 - f.y : f.y) + 0.002;
    vec2 d = texelFetch(uLowDist, q, 0).rg;
    w /= 0.04 + abs(log(clamp(d.y, 1.0, 50000.0)) - want);
    vec4 s = texelFetch(uLowColor, q, 0);
    // A mass that begins beyond this surface cannot lie over it.
    if (d.x > scene * 1.08) s = vec4(0.0);
    sum += s * w;
    total += w;
  }
  vec4 veil = sum / total;
  if (veil.a < 0.002) discard;
  oColor = veil;
}`;

export class SkyMass {
  /** @param {WebGL2RenderingContext} gl @param {any} renderer the game's renderer (for its haze) */
  constructor(gl, renderer) {
    this.gl = gl;
    this.renderer = renderer;
    this.program = program(gl, 'living-skymass', null, FS);
    this.join = program(gl, 'living-skymass-join', null, JOIN_FS);
    /** @type {{ color: any, dist: any, target: any, w: number, h: number } | null} the half-size picture */
    this.low = null;
    /** @type {any[]} */
    this.masses = [];
    this.A = new Float32Array(MASSES * 4);
    this.B = new Float32Array(MASSES * 4);
    this.C = new Float32Array(MASSES * 4);
    this.D = new Float32Array(MASSES * 4);
    this.F = new Float32Array(MASSES * 4);
    this.drumA = new Float32Array(MASSES * DRUMS * 4);
    this.drumB = new Float32Array(MASSES * DRUMS * 4);
    this.drawn = 0;       // how many masses the last frame drew
    this.rect = null;     // and within what part of the picture, [x0, y0, x1, y1] from -1 to 1
    this.off = false;     // for measuring: draw nothing
    // For measuring: while set, a frame draws no cloud and says in `asked` what the march did:
    // { rays, strides, noise } (rays that took a stride, strides, readings of the noise).
    this.counting = false;
    this.counter = null;
    this.asked = null;
  }

  /** The masses standing in the world this frame. @param {any[]} masses */
  set(masses) { this.masses = masses; }

  /**
   * @param {any} frame @param {any} view @param {any} dist the scene's distances
   * @param {readonly number[][]} planes the view's frustum
   */
  draw(frame, view, dist, planes) {
    const { gl } = this;
    this.drawn = 0;
    this.rect = null;
    if (this.counting) this.asked = { rays: 0, strides: 0, noise: 0 };
    if (this.off || view.submerged || !this.masses.length) return;
    const eye = view.camera.pos, viewProj = this.renderer.steadyViewProj;
    const shown = [];
    for (const m of this.masses) {
      if (!(m.density > 0.01) || !(m.r > 1) || !(m.tall > 1)) continue;
      // Left out when none of its drums is in the picture.
      const drums = drumsOf(m), rects = drums.map((d) => drumInView(d, eye, viewProj, planes)).filter(Boolean);
      if (!rects.length) continue;
      shown.push({ m, drums, rects, far: Math.hypot(m.x - eye[0], m.y + m.tall * 0.5 - eye[1], m.z - eye[2]) });
    }
    if (!shown.length) return;
    shown.sort((a, b) => b.far - a.far);
    const list = shown.slice(-MASSES);
    this.A.fill(0); this.B.fill(0); this.C.fill(0); this.D.fill(0); this.F.fill(0); this.drumA.fill(0); this.drumB.fill(0);
    const rect = [1, 1, -1, -1];
    list.forEach(({ m, drums, rects }, i) => {
      this.A.set([m.x, m.y, m.z, m.r], i * 4);
      this.B.set([m.tall, m.kind, m.density, ((m.seed ?? 0) % 997) / 997], i * 4);
      this.C.set([m.lean?.[0] ?? 0, m.lean?.[1] ?? 0, m.dark ?? (m.kind === 0 ? 1 : 0), m.glow ?? 0], i * 4);
      this.D.set([m.crown ?? 1, m.rain ?? (m.kind === 0 ? 1 : 0), m.boil ?? Math.max(m.r * 0.09, 14), 0], i * 4);
      if (m.flash) this.F.set(m.flash, i * 4);
      drums.forEach((d, k) => {
        this.drumA.set([d[0], d[1], d[2], 0], (i * DRUMS + k) * 4);
        this.drumB.set([d[3], d[4], 0, 0], (i * DRUMS + k) * 4);
      });
      for (const r of rects) { rect[0] = Math.min(rect[0], r[0]); rect[1] = Math.min(rect[1], r[1]); rect[2] = Math.max(rect[2], r[2]); rect[3] = Math.max(rect[3], r[3]); }
    });
    this.drawn = list.length;
    this.rect = rect;
    // Only the part of the picture they cover, and a little over for the picture's own jitter:
    // in the whole picture's texels, and in the half-size one's.
    const post = this.renderer.post, w = post.viewW, h = post.viewH;
    const x0 = clamp(Math.floor((rect[0] * 0.5 + 0.5) * w) - 2, 0, w), y0 = clamp(Math.floor((rect[1] * 0.5 + 0.5) * h) - 2, 0, h);
    const x1 = clamp(Math.ceil((rect[2] * 0.5 + 0.5) * w) + 2, 0, w), y1 = clamp(Math.ceil((rect[3] * 0.5 + 0.5) * h) + 2, 0, h);
    if (x1 <= x0 || y1 <= y0) { this.drawn = 0; return; }
    const low = this.size(post), lw = low.target.vw, lh = low.target.vh;
    const a0 = clamp((x0 >> 1) - 1, 0, lw), b0 = clamp((y0 >> 1) - 1, 0, lh), a1 = clamp(((x1 + 1) >> 1) + 1, 0, lw), b1 = clamp(((y1 + 1) >> 1) + 1, 0, lh);

    // The march, at half size.
    bindTarget(gl, low.target);
    gl.disable(gl.BLEND);
    gl.clearBufferfv(gl.COLOR, 0, NOTHING);
    gl.clearBufferfv(gl.COLOR, 1, NOWHERE);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(a0, b0, a1 - a0, b1 - b0);
    const march = this.counting ? (this.counter ??= program(gl, 'living-skymass-count', null, `#define COUNT\n${FS}`)) : this.program;
    march.use(frame, this.renderer.froxels.uniforms, {
      uSceneDist: dist, uFullSize: [w, h], uMassCount: list.length, uMassA: this.A, uMassB: this.B, uMassC: this.C, uMassD: this.D, uMassF: this.F,
      uDrumA: this.drumA, uDrumB: this.drumB,
    });
    fullscreen(gl);
    if (this.counting) {
      const px = new Float32Array((a1 - a0) * (b1 - b0) * 4), asked = this.asked;
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.readPixels(a0, b0, a1 - a0, b1 - b0, gl.RGBA, gl.FLOAT, px);
      for (let k = 0; k < px.length; k += 4) { asked.noise += px[k]; asked.strides += px[k + 1]; if (px[k + 1] > 0) asked.rays++; }
      gl.clearBufferfv(gl.COLOR, 0, NOTHING);
    }

    // And laid over the scene, which is left bound as it was found for the veils that follow.
    bindTarget(gl, post.scene.target);
    gl.scissor(x0, y0, x1 - x0, y1 - y0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.join.use({ uSceneDist: dist, uLowColor: low.color, uLowDist: low.dist, uLowSize: [lw, lh] });
    fullscreen(gl);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
  }

  // The half-size picture, made anew when the whole one changes size, and its part in use.
  size(post) {
    const { gl } = this;
    const w = Math.max(1, Math.ceil(post.width / 2)), h = Math.max(1, Math.ceil(post.height / 2));
    if (!this.low || this.low.w !== w || this.low.h !== h) {
      this.free();
      const color = texture(gl, { w, h, format: 'rgba16f', filter: 'nearest' });
      const dist = texture(gl, { w, h, format: 'rg32f', filter: 'nearest' });
      this.low = { color, dist, target: target(gl, [color, dist]), w, h };
    }
    this.low.target.vw = Math.min(w, Math.ceil(post.viewW / 2));
    this.low.target.vh = Math.min(h, Math.ceil(post.viewH / 2));
    return this.low;
  }

  free() {
    if (!this.low) return;
    destroyTarget(this.gl, this.low.target);
    destroyTexture(this.gl, this.low.color);
    destroyTexture(this.gl, this.low.dist);
    this.low = null;
  }
}
