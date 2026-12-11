// Thrown and burning things, for Unbound (docs/unbound/fx.md): sparks and the streaks of them,
// embers, puffs of smoke and dust, chips of rock, spray, tongues of flame, ash, and the glare of
// a light in the air. One pool on the GPU and one draw.
//
// A thing is written once, when it is thrown: where, how fast, when, how long. Where it is now
// is worked out in the vertex shader from the time alone (drag, its own weight, a floor to land
// on), so ten thousand of them cost the processor nothing after the throw, and when none is
// alive nothing is drawn or sent. They are drawn after the picture is steadied, over it.
import { program } from '../../gl/gl.js';
import { COMMON } from '../../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../../shaders/world.js';

export const KIND = Object.freeze({ spark: 0, streak: 1, ember: 2, smoke: 3, speck: 4, drop: 5, flame: 6, glow: 7, flake: 8 });
const MOTES = 14000, FLOATS = 20;

const SCENE = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
`;

const VS = `
${SCENE}
${PROJECT_GLSL}
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform float uFxNow;                 // Unbound's clock, s
uniform float uFxDim;                 // how far its own light is turned down for a wide-open eye
uniform float uNight;
uniform float uPixelAngle;
layout(location = 0) in vec4 aBirth;  // where it was thrown from, and when
layout(location = 1) in vec4 aVel;    // how fast, and how long it lasts
layout(location = 2) in vec4 aLook;   // its size at first and at last, its kind, its own luck
layout(location = 3) in vec4 aTint;   // colour; how much of it there is (or how bright it burns)
layout(location = 4) in vec4 aPhys;   // drag, weight (m/s2 down), spin, the floor it lands on
out vec3 vRel;
out vec2 vUv;
out vec4 vTint;
out vec3 vSun;                        // the key light, in the eye's own axes
flat out float vKind;
flat out float vSeed;
flat out float vAge;                  // 0 to 1
flat out float vHeat;

vec2 corner() {
  const vec2 c[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
  return c[gl_VertexID % 6];
}
// What the spell lights give a thing in the air, from every side alike.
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
void main() {
  float age = uFxNow - aBirth.w, life = aVel.w;
  if (life <= 0.0 || age < 0.0 || age >= life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float k = age / life, kind = aLook.z, seed = aLook.w;
  float drag = max(aPhys.x, 0.02), fall = aPhys.y;
  vec3 slow = vec3(0.0, -fall / drag, 0.0);
  float e = exp(-drag * age);
  vec3 p = aBirth.xyz + slow * age + (aVel.xyz - slow) * (1.0 - e) / drag;
  vec3 v = slow + (aVel.xyz - slow) * e;
  // The air is never still: light things wander in it, more the longer they are up.
  float loose = kind == 2.0 ? 0.9 : kind == 3.0 ? 0.5 : kind == 8.0 ? 1.3 : kind == 6.0 ? 0.22 : 0.0;
  if (loose > 0.0) {
    float w = min(age, 3.0) * loose;
    p += vec3(sin(seed * 71.0 + age * 1.9), 0.35 * sin(seed * 37.0 + age * 2.6), cos(seed * 53.0 + age * 1.5)) * w;
  }
  bool down = aPhys.w > -9000.0 && p.y < aPhys.w;
  if (down) { p.y = aPhys.w; v = vec3(0.0); }

  float size = mix(aLook.x, aLook.y, 1.0 - (1.0 - k) * (1.0 - k));
  vec3 rel = p - uCamPos;
  float farD = length(rel);
  // A spark or a chip a long way off is still a dot: it is drawn no smaller, and fainter for it.
  float small = 1.0;
  if (kind <= 2.0 || kind == 4.0 || kind == 5.0) {
    float least = farD * uPixelAngle * 0.8;
    if (size < least) { small = max(size / least, 0.35); size = least; }
  }
  vec2 c = corner(), q = c;
  float angle = seed * 6.2831853 + aPhys.z * age;
  if (kind == 1.0 || kind == 5.0) {
    // Drawn out along the way it flies, as a quick thing is to the eye.
    vec2 s = vec2(dot(v, uCamRight), dot(v, uCamUp));
    angle = atan(s.y, s.x + 1e-5);
    q.x *= 1.0 + min(length(s) * (kind == 1.0 ? 0.055 : 0.03), kind == 1.0 ? 9.0 : 3.5) / max(size, 0.02) * 0.35;
  } else if (kind == 6.0) {
    // A flame stands on its foot and only sways.
    angle = sin(seed * 40.0 + age * 5.0) * 0.22;
    q = vec2(c.x * 0.62, c.y + 0.85);
  } else if (kind == 8.0) {
    q.y *= 0.25 + 0.75 * abs(cos(angle * 1.7 + age * 3.0));
  } else if (kind == 7.0) angle = 0.0;
  q = vec2(cos(angle) * q.x - sin(angle) * q.y, sin(angle) * q.x + cos(angle) * q.y);
  vRel = rel + (uCamRight * q.x + uCamUp * q.y) * size;
  vUv = c;
  vKind = kind;
  vSeed = seed;
  vAge = k;
  vHeat = 0.0;
  vSun = vec3(dot(uSunDir, uCamRight), dot(uSunDir, uCamUp), -dot(uSunDir, uCamFwd));
  float nearK = smoothstep(0.6, 2.4, farD);
  vec3 tint = aTint.rgb;
  float a = aTint.a;
  if (kind == 3.0 || kind == 4.0 || kind == 5.0 || kind == 8.0) {
    // Lit by the day, the night and whatever is burning near it.
    float day = step(-0.04, uSunDir.y);
    vec3 lit = sunLight(p.y) * mix(1.0, sunShadow(p), day) * 0.62 + skyLight(vec3(0.0, 1.0, 0.0)) * 0.8 + uMoonLight * 0.6 + lamps(p);
    // Smoke that was fire a moment ago still glows from inside.
    vHeat = kind == 3.0 ? max(aPhys.z, 0.0) * exp(-age * 2.4) : 0.0;
    tint = tint * lit / PI;
    a *= kind == 3.0 ? smoothstep(0.0, 0.12, k) * (1.0 - k) * (1.0 - k * k) : (1.0 - smoothstep(0.8, 1.0, k));
  } else {
    // Its own light. A spark is white as it leaves and its own colour as it dies.
    float burn = kind == 2.0 ? (1.0 - k) * (0.55 + 0.45 * sin(age * 31.0 + seed * 60.0)) : kind == 7.0 ? (1.0 - k) * (1.0 - k) : kind == 6.0 ? 1.0 : 1.0 - k * k;
    if (kind <= 2.0) tint = mix(tint, vec3(1.0, 0.92, 0.78), (1.0 - k) * (1.0 - k) * 0.55) * (down ? 0.35 : 1.0);
    tint *= burn * uFxDim * a;
    a = 1.0;
  }
  bool lit = kind == 3.0 || kind == 4.0 || kind == 5.0 || kind == 8.0;
  vTint = vec4(tint * (lit ? 1.0 : small), a * nearK * (lit ? small : 1.0));
  gl_Position = project(vRel);
}`;

const FS = `
uniform sampler2D uSceneDist;
uniform sampler3D uCloudDetail;
uniform float uFxDim;
in vec3 vRel;
in vec2 vUv;
in vec4 vTint;
in vec3 vSun;
flat in float vKind;
flat in float vSeed;
flat in float vAge;
flat in float vHeat;
out vec4 oColor;
void main() {
  float behind = abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r) - length(vRel);
  if (behind < 0.0) discard;
  float x = vUv.x, y = vUv.y, r2 = x * x + y * y;
  vec3 c = vTint.rgb;
  if (vKind == 3.0) {
    // A puff: round only at first sight. It is eaten away from its edges by a slow turning
    // noise, more as it ages, and shaded as the ball it stands for, by the key light.
    if (r2 >= 1.0) discard;
    vec3 n3 = textureLod(uCloudDetail, vec3(vUv * 0.21 + vSeed * 7.0, vSeed * 3.0 + vAge * 0.22), 0.0).rgb;
    float worn = n3.r * 0.6 + n3.g * 0.28 + n3.b * 0.12;
    float body = (1.0 - r2) * (1.0 - r2);
    float a = smoothstep(0.0, 0.45, body * 1.55 - worn * (0.55 + 0.75 * vAge)) * vTint.a;
    a *= smoothstep(0.0, 1.6, behind);
    if (a < 0.004) discard;
    vec3 n = vec3(x, y, sqrt(max(1.0 - r2, 0.0)));
    float shade = 0.5 + 0.5 * dot(n, normalize(vSun + vec3(0.0, 0.0, 0.35)));
    c *= (0.5 + 0.75 * shade) * (0.82 + 0.36 * worn);
    c += vec3(1.0, 0.34, 0.06) * vHeat * uFxDim * (1.0 - r2) * (0.4 + worn);
    oColor = vec4(c * a, a);
    return;
  }
  if (vKind == 4.0) {
    // A chip of rock: hard edged, darker on one side.
    float edge = abs(x) * (0.9 + 0.3 * sin(vSeed * 19.0)) + abs(y) * (0.8 + 0.4 * cos(vSeed * 31.0));
    if (edge > 0.82) discard;
    float a = vTint.a;
    c *= 0.72 + 0.4 * step(0.0, x * 0.6 + y);
    oColor = vec4(c * a, a);
    return;
  }
  if (vKind == 5.0) {
    float a = (1.0 - smoothstep(0.1, 1.0, r2)) * 0.85 * vTint.a * smoothstep(0.0, 0.5, behind);
    if (a < 0.004) discard;
    oColor = vec4(c * a, a);
    return;
  }
  if (vKind == 8.0) {
    float w = max(pow(max(1.0 - x * x, 0.0), 0.7), 0.04);
    float a = smoothstep(1.0, 0.75, abs(y) / w) * vTint.a;
    if (a < 0.01) discard;
    oColor = vec4(c * a, a);
    return;
  }
  if (vKind == 6.0) {
    // A tongue of flame: round at the foot, widest a third of the way up, torn to a point, and
    // the tearing climbs through it. White at the heart, its own colour in the body, red at the
    // tip; it hides a little of what is behind it, or by day it is a pale stain.
    float up = y * 0.5 + 0.5;
    vec3 n3 = textureLod(uCloudDetail, vec3(x * 0.16 + vSeed * 5.0, up * 0.22 - vAge * 0.9 - vSeed, vSeed * 9.0), 0.0).rgb;
    float torn = n3.r * 0.62 + n3.g * 0.38;
    float px = x + (torn - 0.5) * 0.7 * up;
    float girth = 1.75 * sqrt(max(up, 0.0)) * pow(max(1.0 - up, 0.0), 0.75) * (1.0 - 0.45 * vAge);
    float a = (1.0 - smoothstep(girth * 0.25, girth, abs(px))) * smoothstep(-0.18, 0.22, 1.02 - up - torn * (0.35 + 0.75 * vAge));
    float k = a * smoothstep(0.0, 0.5, behind) * smoothstep(0.0, 0.1, vAge) * (1.0 - smoothstep(0.7, 1.0, vAge)) * vTint.a;
    if (k < 0.004) discard;
    float heart = (1.0 - smoothstep(0.0, girth * 0.55, abs(px))) * (1.0 - up) * (1.0 - vAge);
    vec3 body = c * mix(vec3(1.0), vec3(0.85, 0.32, 0.1), smoothstep(0.25, 0.95, up + vAge * 0.4));
    c = body * (0.7 + 0.9 * (1.0 - up)) + vec3(1.0, 0.86, 0.55) * dot(c, vec3(0.34)) * heart * 2.2;
    oColor = vec4(c * k, k * 0.55);
    return;
  }
  float a;
  if (vKind == 7.0) {
    // The glare of a light in the air: a soft ball of it, and a thin bar across.
    float ball = exp(-r2 * 4.2) * max(1.0 - r2, 0.0);
    float bar = exp(-y * y * 140.0) * exp(-x * x * 2.2) * 0.3 * max(1.0 - x * x, 0.0);
    a = (ball + bar) * smoothstep(-0.2, 3.0, behind + 0.2);
  } else if (vKind == 1.0) {
    a = exp(-y * y * 9.0) * (1.0 - smoothstep(0.55, 1.0, abs(x))) * max(1.0 - y * y, 0.0);
  } else {
    a = (exp(-r2 * 7.0) + max(1.0 - 14.0 * min(abs(x), abs(y)), 0.0) * exp(-r2 * 3.0) * 0.4) * max(1.0 - r2, 0.0);
  }
  float k = a * vTint.a;
  if (k < 0.003) discard;
  oColor = vec4(c * k, 0.0);
}`;

// A bolt: ribbons turned to face the eye, a white core in a glow of its own colour.
const BOLT_VS = `
${PROJECT_GLSL}
layout(location = 0) in vec4 aPoint;   // relative to the eye; how bright
layout(location = 1) in float aSide;   // -1 one edge, 1 the other
out vec3 vRel;
out float vBright;
out float vSide;
void main() {
  vRel = aPoint.xyz;
  vBright = aPoint.w;
  vSide = aSide;
  gl_Position = project(vRel);
}`;
const BOLT_FS = `
uniform sampler2D uSceneDist;
uniform vec3 uColor;
uniform float uFxDim;
in vec3 vRel;
in float vBright;
in float vSide;
out vec4 oColor;
void main() {
  if (length(vRel) > abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r) + 0.5) discard;
  float x = vSide;
  float core = exp(-x * x * 26.0), glow = max(1.0 - x * x, 0.0);
  glow *= glow;
  vec3 c = (vec3(1.0, 0.98, 0.95) * core * 3.4 + uColor * glow * 1.5) * vBright * uFxDim;
  oColor = vec4(c, min(core * vBright * 0.7, 0.85));
}`;

const BOLT_VERTS = 6 * 900;

/** @param {WebGL2RenderingContext} gl @param {{ time: any, rng: (name: string) => any }} S */
export function createMotes(gl, S) {
  const prog = program(gl, 'unbound-motes', VS, FS);
  const data = new Float32Array(MOTES * FLOATS);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  for (let loc = 0; loc < 5; loc++) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, FLOATS * 4, loc * 16);
    gl.vertexAttribDivisor(loc, 1);
  }
  gl.bindVertexArray(null);

  const boltProg = program(gl, 'unbound-bolt', BOLT_VS, BOLT_FS);
  const boltPoints = new Float32Array(BOLT_VERTS * 4), boltSides = new Float32Array(BOLT_VERTS);
  const boltVao = gl.createVertexArray();
  gl.bindVertexArray(boltVao);
  const boltBuf = gl.createBuffer(), sideBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, boltBuf);
  gl.bufferData(gl.ARRAY_BUFFER, boltPoints.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, sideBuf);
  gl.bufferData(gl.ARRAY_BUFFER, boltSides.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  const chance = S.rng('fx-motes');
  let next = 0, used = 0, dirtyLo = MOTES, dirtyHi = 0, wrapped = false, liveUntil = -1;
  /** @type {{ points: number[][], width: number, power: number, colour: number[], born: number, life: number, kids: any[] }[]} */
  const bolts = [];
  const stats = { thrown: 0, draws: 0, bolts: 0 };

  const motes = {
    KIND, stats,
    /** How many may still be alive: none once the last of them has died. */
    get live() { return S.time.now < liveUntil ? used : 0; },
    get bolts() { return bolts.length; },

    /**
     * One thing thrown.
     * @param {number} kind @param {number[]} at @param {number[]} vel @param {{ size?: number, grow?: number, life?: number, colour?: number[], alpha?: number, drag?: number, fall?: number, spin?: number, floor?: number, delay?: number, heat?: number }} [how]
     */
    one(kind, at, vel, { size = 0.2, grow = 1, life = 1, colour = [1, 1, 1], alpha = 1, drag = 1, fall = 9.8, spin = 0, floor = -1e4, delay = 0, heat = 0 } = {}) {
      const o = next * FLOATS, born = S.time.now + delay;
      data[o] = at[0]; data[o + 1] = at[1]; data[o + 2] = at[2]; data[o + 3] = born;
      data[o + 4] = vel[0]; data[o + 5] = vel[1]; data[o + 6] = vel[2]; data[o + 7] = life;
      data[o + 8] = size; data[o + 9] = size * grow; data[o + 10] = kind; data[o + 11] = chance();
      data[o + 12] = colour[0]; data[o + 13] = colour[1]; data[o + 14] = colour[2]; data[o + 15] = alpha;
      data[o + 16] = drag; data[o + 17] = fall; data[o + 18] = kind === KIND.smoke ? heat : spin; data[o + 19] = floor;
      if (next < dirtyLo) dirtyLo = next;
      if (next + 1 > dirtyHi) dirtyHi = next + 1;
      next++;
      if (next > used) used = next;
      if (next >= MOTES) { next = 0; wrapped = true; }
      if (born + life > liveUntil) liveUntil = born + life;
      stats.thrown++;
    },

    /**
     * Many thrown out round a point. `spread` is their pace, m/s; `up` is added to it; `cone` (0
     * to 1) keeps them from going down; `radius` is how far from the point they may begin; `flat`
     * keeps them along the ground; `away` adds a pace straight out from the middle.
     * @param {number} kind @param {number} n @param {number[]} at @param {object} [how]
     */
    burst(kind, n, at, how = {}) {
      const { spread = 6, up = 0, cone = 0, radius = 0, flat = false, vary = 0.6, size = 0.2, life = 1, lifeVary = 0.6, away = 0, push = null, stagger = 0 } = how;
      for (let i = 0; i < n; i++) {
        const a = chance() * 6.2831853, u = flat ? chance() * 0.22 : cone + (1 - cone) * (chance() * 2 - 1) * (cone > 0 ? 0.5 : 1) + (cone > 0 ? (1 - cone) * 0.5 : 0);
        const q = Math.sqrt(Math.max(1 - u * u, 0)), dx = Math.cos(a) * q, dz = Math.sin(a) * q;
        const pace = spread * (0.25 + 0.75 * chance()) + away, rr = radius * Math.sqrt(chance());
        const from = [at[0] + dx * rr, at[1] + (flat ? 0 : u * rr * 0.5), at[2] + dz * rr];
        const vel = [dx * pace + (push ? push[0] : 0), u * pace + up * (0.35 + 0.65 * chance()) + (push ? push[1] : 0), dz * pace + (push ? push[2] : 0)];
        motes.one(kind, from, vel, { ...how, size: size * (1 - vary * 0.5 + vary * chance()), life: life * (1 - lifeVary * 0.5 + lifeVary * chance()), delay: (how.delay ?? 0) + stagger * chance() });
      }
    },

    /**
     * A bolt between two points: a crooked line with forks, struck twice or three times and then
     * left to fade.
     * @param {number[]} from @param {number[]} to @param {{ power?: number, life?: number, branches?: number, colour?: number[], width?: number }} [how]
     */
    bolt(from, to, { power = 1, life = 0.45, branches = 4, colour = [0.6, 0.78, 1.0], width = 0 } = {}) {
      const len = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
      const crooked = (a, b, sway, depth) => {
        let pts = [a, b];
        for (let d = 0; d < depth; d++) {
          const out = [pts[0]];
          for (let i = 0; i + 1 < pts.length; i++) {
            const p = pts[i], q = pts[i + 1];
            out.push([(p[0] + q[0]) / 2 + (chance() - 0.5) * sway, (p[1] + q[1]) / 2 + (chance() - 0.5) * sway * 0.6, (p[2] + q[2]) / 2 + (chance() - 0.5) * sway], q);
          }
          pts = out;
          sway *= 0.52;
        }
        return pts;
      };
      const main = crooked(from, to, len * 0.16, len > 60 ? 6 : 5);
      const w = width || Math.max(0.35, Math.min(len * 0.006, 2.4)) * (0.7 + 0.3 * power);
      const kids = [];
      for (let b = 0; b < branches; b++) {
        const i = 2 + Math.floor(chance() * (main.length - 6)), p = main[i], along = main[Math.min(i + 3, main.length - 1)];
        const reach = len * (0.1 + 0.22 * chance()) * (1 - i / main.length * 0.5);
        const d = [along[0] - p[0] + (chance() - 0.5) * len * 0.1, along[1] - p[1] - chance() * len * 0.03, along[2] - p[2] + (chance() - 0.5) * len * 0.1];
        const l = Math.hypot(d[0], d[1], d[2]) || 1;
        const end = [p[0] + d[0] / l * reach, p[1] + d[1] / l * reach, p[2] + d[2] / l * reach];
        kids.push({ points: crooked(p, end, reach * 0.22, 4), width: w * 0.45, power: 0.5 });
      }
      bolts.push({ points: main, width: w, power, colour, born: S.time.now, life, kids });
      if (bolts.length > 8) bolts.shift();
      stats.bolts++;
    },

    step() {
      for (let i = bolts.length - 1; i >= 0; i--) if (S.time.now - bolts[i].born >= bolts[i].life) bolts.splice(i, 1);
    },
    /** Every one of them gone at once. */
    clear() { used = 0; next = 0; liveUntil = -1; dirtyLo = MOTES; dirtyHi = 0; wrapped = false; bolts.length = 0; },

    // An overlay (src/render/renderer.js): drawn over the steadied picture.
    draw(frame, view, dist) {
      const now = S.time.now, alive = now < liveUntil && used > 0;
      // The last of them is gone: the pool is begun again from its head.
      if (!alive && used) { used = 0; next = 0; dirtyLo = MOTES; dirtyHi = 0; wrapped = false; }
      if (!alive && !bolts.length) return;
      // The eye is wide open in the dark: the same fire would be a white sheet.
      const dim = Math.min(1.6, 0.62 / (view.sky?.exposure || 0.62)) ** 0.8;
      const common = { uSceneDist: dist, uFxNow: now, uFxDim: dim };
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (alive) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        if (wrapped) gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, used * FLOATS);
        else if (dirtyHi > dirtyLo) gl.bufferSubData(gl.ARRAY_BUFFER, dirtyLo * FLOATS * 4, data, dirtyLo * FLOATS, (dirtyHi - dirtyLo) * FLOATS);
        dirtyLo = MOTES; dirtyHi = 0; wrapped = false;
        prog.use(frame, common);
        gl.bindVertexArray(vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, used);
        stats.draws++;
      }
      if (bolts.length) drawBolts(frame, view, common, dim);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    },
  };

  function drawBolts(frame, view, common) {
    const eye = view.camera.pos, now = S.time.now;
    for (const b of bolts) {
      const t = now - b.born, k = t / b.life;
      // Struck, struck again, and a glow that lingers after.
      const strike = Math.exp(-t / 0.07) + 0.8 * (t > 0.13 ? Math.exp(-(t - 0.13) / 0.06) : 0) + 0.6 * (t > 0.27 ? Math.exp(-(t - 0.27) / 0.09) : 0);
      const bright = b.power * (strike * 1.7 + 0.5 * (1 - k) * (1 - k));
      if (bright < 0.01) continue;
      let n = 0;
      const lay = (pts, width, power) => {
        for (let i = 0; i + 1 < pts.length && n + 6 <= BOLT_VERTS; i++) {
          const p = pts[i], q = pts[i + 1];
          const ax = p[0] - eye[0], ay = p[1] - eye[1], az = p[2] - eye[2], bx = q[0] - eye[0], by = q[1] - eye[1], bz = q[2] - eye[2];
          const dx = bx - ax, dy = by - ay, dz = bz - az;
          let sx = dy * az - dz * ay, sy = dz * ax - dx * az, sz = dx * ay - dy * ax;
          // Broader far off, where it would thin to less than a dot.
          const far = Math.hypot(ax, ay, az), wide = (width * 2.6 + far * 0.0016) / (Math.hypot(sx, sy, sz) || 1);
          sx *= wide; sy *= wide; sz *= wide;
          const quad = [[ax, ay, az, -1], [ax, ay, az, 1], [bx, by, bz, -1], [bx, by, bz, -1], [ax, ay, az, 1], [bx, by, bz, 1]];
          for (const [x, y, z, s] of quad) {
            const o = n * 4;
            boltPoints[o] = x + sx * s; boltPoints[o + 1] = y + sy * s; boltPoints[o + 2] = z + sz * s; boltPoints[o + 3] = power;
            boltSides[n++] = s;
          }
        }
      };
      lay(b.points, b.width, bright);
      for (const kid of b.kids) lay(kid.points, kid.width, bright * kid.power);
      gl.bindBuffer(gl.ARRAY_BUFFER, boltBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, boltPoints, 0, n * 4);
      gl.bindBuffer(gl.ARRAY_BUFFER, sideBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, boltSides, 0, n);
      boltProg.use(frame, common, { uColor: b.colour });
      gl.bindVertexArray(boltVao);
      gl.drawArrays(gl.TRIANGLES, 0, n);
      stats.draws++;
    }
  }
  return motes;
}
