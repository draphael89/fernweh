// Small moving things in the air: wingtip ribbons, spray and petals thrown up by a low
// pass, drifting motes and fireflies, and the streaks of wind at speed. Also the answers to
// what just happened (docs/calling.md, "Juice"): dust, spray, feathers and leaves, rings of
// light, a shower of stars, and trails that warm with the tailwind. `juicy = false` leaves
// all of those out.
import { program, mesh, fullscreen } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';
import { clamp, smoothstep, damp } from '../core/math.js';
import { createRng } from '../core/rng.js';
import { biomeWeights } from '../world/biomes.js';

const SCENE = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
uniform float uNight;
vec3 airborne(vec3 albedo, vec3 view, float y) {
  float back = pow(max(dot(view, uSunDir), 0.0), 6.0);
  return albedo * (sunLight(y) * (0.55 + back * 2.4) + skyLight(vec3(0.0, 1.0, 0.0)) + uMoonLight) / PI;
}
`;
const HIDE = `
uniform sampler2D uSceneDist;
void hideBehind(vec3 rel) {
  if (length(rel) > abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r)) discard;
}
`;
const LIT = SCENE + HIDE;

const QUAD = `
vec2 corner() {
  const vec2 c[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
  return c[gl_VertexID % 6];
}`;

const RIBBON_VS = `
${PROJECT_GLSL}
layout(location = 0) in vec4 aPoint;   // position relative to the camera, strength
layout(location = 1) in float aSide;
out vec3 vRel;
out float vStrength;
out float vSide;
void main() {
  vRel = aPoint.xyz;
  vStrength = aPoint.w;
  vSide = aSide;
  gl_Position = project(vRel);
}`;
const RIBBON_FS = `
${LIT}
uniform float uWarm;          // the tailwind, 0..1
in vec3 vRel;
in float vStrength;
in float vSide;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float edge = 1.0 - vSide * vSide;
  float soft = mix(edge, edge * edge, uWarm);
  // Faded out well before the eye, or they run on to the corners of the picture as two rods.
  float near = smoothstep(7.0, 13.0 + uWarm, length(vRel));
  float a = vStrength * soft * (0.17 - 0.01 * uWarm) * near;
  vec3 c = airborne(mix(vec3(0.9), vec3(1.0, 0.76, 0.46), uWarm), normalize(vRel), uCamPos.y + vRel.y) + vec3(0.05, 0.2, 0.34) * uNight;
  // Light of its own, added to what is behind: a bright warm thread in a faint glow, the
  // stronger the more the wind is with you.
  float thread = exp(-vSide * vSide * 11.0) * 1.0 + edge * edge * 0.18;
  vec3 own = mix(vec3(1.0, 0.58, 0.22), vec3(0.14, 0.12, 0.09), uNight) * uWarm * uWarm * thread * vStrength * vStrength * near;
  oColor = vec4(c * a + own * 0.4, a * (1.0 - 0.3 * uWarm));
}`;

const MOTE_VS = `
${COMMON}
${PROJECT_GLSL}
${QUAD}
uniform vec3 uCamPos, uCamRight, uCamUp;
uniform float uTime, uBox, uSize, uSwirl, uFlat;
uniform vec3 uDrift;
out vec3 vRel;
out vec2 vUv;
out float vFade;
out float vSeed;
void main() {
  vec4 h = hash42(ivec2(gl_InstanceID, 3), 17u);
  vec3 p = h.xyz * uBox + uDrift * uTime * (0.7 + 0.6 * h.w)
         + vec3(sin(uTime * 0.7 + h.y * 31.0), cos(uTime * 0.93 + h.z * 19.0) * 0.6, sin(uTime * 0.61 + h.x * 43.0)) * uSwirl;
  vec3 rel = mod(p - uCamPos, uBox) - uBox * 0.5;
  vFade = 1.0 - smoothstep(uBox * 0.28, uBox * 0.49, length(rel));
  vFade *= smoothstep(4.0, 11.0, length(rel));
  vec2 c = corner();
  float spin = uTime * (1.5 + h.w * 3.0) + h.x * 40.0;
  vec2 q = vec2(cos(spin) * c.x - sin(spin) * c.y, sin(spin) * c.x + cos(spin) * c.y);
  q.y *= mix(1.0, 0.35 + 0.65 * abs(sin(spin * 1.7)), uFlat);
  vRel = rel + (uCamRight * q.x + uCamUp * q.y) * uSize * (0.6 + 0.8 * h.y);
  vUv = c;
  vSeed = h.w;
  gl_Position = project(vRel);
}`;
const MOTE_FS = `
${LIT}
uniform vec3 uColor;
uniform float uGlow, uAmount, uTime, uFlat;
in vec3 vRel;
in vec2 vUv;
in float vFade;
in float vSeed;
out vec4 oColor;
void main() {
  if (vSeed > uAmount) discard;
  hideBehind(vRel);
  float r = length(vUv * vec2(1.0, mix(1.0, 1.7, uFlat)));
  float a = (uFlat > 0.5 ? smoothstep(1.0, 0.75, r) : exp(-r * r * 3.5)) * vFade;
  if (a < 0.01) discard;
  if (uGlow > 0.0) {
    float blink = pow(0.5 + 0.5 * sin(uTime * (1.1 + vSeed * 2.3) + vSeed * 97.0), 3.0);
    oColor = vec4(uColor * uGlow * a * blink, 0.0);
  } else {
    oColor = vec4(airborne(uColor, normalize(vRel), uCamPos.y + vRel.y) * a, a * 0.9);
  }
}`;

const STREAK_VS = `
${COMMON}
${PROJECT_GLSL}
${QUAD}
uniform vec3 uCamPos, uFlow;
uniform float uLength;
out vec3 vRel;
out vec2 vUv;
void main() {
  vec4 h = hash42(ivec2(gl_InstanceID, 9), 29u);
  const float BOX = 70.0;
  vec3 rel = mod(h.xyz * BOX - uCamPos, BOX) - BOX * 0.5;
  vec2 c = corner();
  vec3 across = normalize(cross(uFlow, rel));
  float fade = smoothstep(5.0, 11.0, length(cross(uFlow, rel))) * (1.0 - smoothstep(24.0, 35.0, length(rel)));
  vRel = rel + uFlow * c.x * uLength * (0.5 + h.w) + across * c.y * 0.011;
  vUv = vec2(c.x, fade);
  gl_Position = project(vRel);
}`;
const STREAK_FS = `
${LIT}
uniform float uAmount, uWarm;
in vec3 vRel;
in vec2 vUv;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float a = uAmount * vUv.y * (1.0 - vUv.x * vUv.x) * (0.12 + 0.07 * uWarm);
  vec3 c = airborne(mix(vec3(0.8), vec3(1.0, 0.8, 0.5), uWarm), normalize(vRel), uCamPos.y + vRel.y) + vec3(0.5, 0.26, 0.08) * uWarm;
  oColor = vec4(c * a, a * 0.35);
}`;

const SPRAY_VS = `
${PROJECT_GLSL}
${QUAD}
uniform vec3 uCamPos, uCamRight, uCamUp;
uniform float uClose;         // 1: thin out what would fill the eye (the hooves' own spray)
layout(location = 0) in vec4 aPlace;   // world position, size
layout(location = 1) in vec4 aTint;    // colour, alpha
out vec3 vRel;
out vec2 vUv;
out vec4 vTint;
void main() {
  vec2 c = corner();
  vRel = aPlace.xyz - uCamPos + (uCamRight * c.x + uCamUp * c.y) * aPlace.w;
  vUv = c;
  vTint = aTint;
  float looms = aPlace.w / max(length(aPlace.xyz - uCamPos), 1.0);
  vTint.a *= mix(1.0, clamp(0.011 / max(looms, 1e-4), 0.16, 1.0), uClose);
  gl_Position = aTint.a > 0.0 ? project(vRel) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const SPRAY_FS = `
${LIT}
uniform float uClean, uClose;
in vec3 vRel;
in vec2 vUv;
in vec4 vTint;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  // Clean: nothing at all at the corners, which a low sun would otherwise show as squares.
  float a = max(exp(-dot(vUv, vUv) * 3.2) - 0.042 * uClean, 0.0) * vTint.a;
  if (a < 0.008) discard;
  vec3 c = airborne(vTint.rgb, normalize(vRel), uCamPos.y + vRel.y) * (1.0 - 0.45 * uClose);
  c += vTint.b > 0.7 ? vec3(0.02, 0.4, 0.5) * uNight * 0.5 : vec3(0.0);
  oColor = vec4(c * a, a);
}`;

// Thrown things: lit once each, in the vertex shader. Sparks make their own light.
const DUST = 0, DROP = 1, FEATHER = 2, LEAF = 3, SPARK = 4;
const BITS_VS = `
${SCENE}
${PROJECT_GLSL}
${QUAD}
uniform vec3 uCamRight, uCamUp;
layout(location = 0) in vec4 aPlace;   // world position, size
layout(location = 1) in vec4 aTint;    // colour, alpha
layout(location = 2) in vec4 aShape;   // kind, spin, aspect, glow
layout(location = 3) in vec4 aVel;     // velocity
out vec3 vRel;
out vec2 vUv;
out vec4 vTint;
flat out float vKind;
flat out float vSeed;
void main() {
  vec2 c = corner();
  vec3 rel = aPlace.xyz - uCamPos;
  float far = length(rel);
  float kind = aShape.x, angle = aShape.y, aspect = aShape.z;
  if (kind == 1.0) {
    // Water is drawn out along the way it is flying.
    vec2 s = vec2(dot(aVel.xyz, uCamRight), dot(aVel.xyz, uCamUp));
    angle = atan(s.y, s.x + 1e-5);
    aspect = 1.0 + min(length(s) * 0.11, 3.0);
  }
  vec2 q = vec2(c.x * aspect, c.y);
  // Leaves and feathers turn over as they fall, showing their edge.
  if (kind == 2.0 || kind == 3.0) q.y *= 0.3 + 0.7 * abs(cos(angle * 1.7));
  q = vec2(cos(angle) * q.x - sin(angle) * q.y, sin(angle) * q.x + cos(angle) * q.y);
  vRel = rel + (uCamRight * q.x + uCamUp * q.y) * aPlace.w;
  vUv = c;
  vKind = kind;
  vSeed = aShape.y;
  vec3 colour = aTint.rgb * aShape.w;
  if (kind != 4.0) colour += airborne(aTint.rgb, rel / max(far, 1e-3), aPlace.y);
  else colour *= 1.0 - 0.5 * uNight;
  vTint = vec4(colour, aTint.a * smoothstep(2.5, 7.0, far));
  gl_Position = project(vRel);
}`;
const BITS_FS = `
${HIDE}
in vec3 vRel;
in vec2 vUv;
in vec4 vTint;
flat in float vKind;
flat in float vSeed;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float x = vUv.x, y = vUv.y, r2 = x * x + y * y;
  vec3 c = vTint.rgb;
  float a;
  if (vKind == 0.0) {
    // Ragged, not round: a few slow lumps and gaps that differ from puff to puff.
    float lumps = sin(x * 4.3 + vSeed * 3.1 + sin(y * 3.7 + vSeed)) * sin(y * 5.1 - vSeed * 2.3 + sin(x * 2.9));
    a = exp(-r2 * 2.6) * max(1.0 - r2, 0.0) * clamp(0.8 + 0.75 * lumps, 0.0, 1.4);
  }
  else if (vKind == 1.0) a = (1.0 - smoothstep(0.05, 1.0, r2)) * 0.9;
  else if (vKind == 2.0) {
    // A curved vane, broad toward the tip and ragged at its edges, with a darker quill.
    float v = y - 0.34 * (x * x - 0.35);
    float vane = smoothstep(-0.78, -0.35, x) * sqrt(max(1.0 - x * x, 0.0)) * (v > 0.0 ? 0.92 : 0.68);
    float ragged = 0.11 * sin(x * 19.0 + y * 9.0) + 0.06 * sin(x * 43.0);
    a = smoothstep(1.0, 0.45, abs(v) / max(vane * (1.0 + ragged), 0.03)) * 0.92;
    float quill = exp(-v * v * 260.0) * step(x, 0.7);
    a = max(a, quill * step(-1.0, x) * 0.8);
    c *= (0.86 + 0.22 * x + 0.1 * sin(x * 31.0 - abs(v) * 22.0)) * (1.0 - 0.45 * quill);
  } else if (vKind == 3.0) {
    float w = max(pow(max(1.0 - x * x, 0.0), 0.8), 0.04);
    a = smoothstep(1.0, 0.8, abs(y) / w);
    c *= 0.85 + 0.3 * step(0.0, y);
  } else {
    // A spark: a hot point with a faint cross of glint, adding to what is behind it.
    a = (exp(-r2 * 7.0) + max(1.0 - 14.0 * min(abs(x), abs(y)), 0.0) * exp(-r2 * 3.0) * 0.45) * max(1.0 - r2, 0.0);
    float k = a * vTint.a;
    if (k < 0.004) discard;
    oColor = vec4(c * k, 0.0);
    return;
  }
  float k = a * vTint.a;
  if (k < 0.006) discard;
  oColor = vec4(c * k, k);
}`;

const HALO_FS = `
${HIDE}
uniform vec3 uColor;
uniform float uNight;
in vec3 vRel;
in float vStrength;
in float vSide;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  // A bright leading edge and a soft wash trailing in from it.
  float lead = exp(-pow((vSide - 0.72) * 6.0, 2.0)), wash = smoothstep(-1.0, 0.75, vSide) * smoothstep(1.0, 0.75, vSide);
  // The eye is wide open at night, so the same ring needs far less.
  float a = vStrength * (lead + wash * wash * 0.42) * smoothstep(3.0, 14.0, length(vRel)) * (1.0 - 0.62 * uNight);
  oColor = vec4(uColor * a, a * 0.1);
}`;

// A wave of light going out through the world: every surface the sphere is passing through
// right now is lit, found from the scene's own distances. So it lies exactly on hills, trees,
// water and cliffs, whatever their shape.
const WAVES = 3;
const WAVE_FS = `
uniform sampler2D uSceneDist;
uniform vec3 uCamPos, uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan;
uniform float uNight;
uniform vec4 uAt[${WAVES}];       // centre, radius
uniform vec4 uTone[${WAVES}];     // light, width
in vec2 vUv;
out vec4 oColor;
void main() {
  float d = texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r;
  // Not the sky, and not the traveller (whose distance is marked negative).
  if (d <= 0.0 || d > 90000.0) discard;
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 p = uCamPos + normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y) * d;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${WAVES}; i++) {
    if (uTone[i].w <= 0.0) continue;
    // Wider where it is far, so that it never thins to a flicker.
    float x = (distance(p, uAt[i].xyz) - uAt[i].w) / (uTone[i].w + d * 0.006);
    float lead = exp(-x * x * 2.2);
    float wash = x < 0.0 ? exp(x * 0.42) * 0.26 : 0.0;
    sum += uTone[i].rgb * (lead + wash);
  }
  sum *= smoothstep(4.0, 18.0, d) * (1.0 - 0.62 * uNight);
  if (max(sum.r, max(sum.g, sum.b)) < 0.002) discard;
  oColor = vec4(sum, 0.0);
}`;

// What the view has just been told and not yet answered in the air. The juice layer writes
// here, having no other way to reach the particles; Effects.update takes it.
const CUES = [];
export function cue(name, data) {
  if (CUES.length < 48) CUES.push([name, data]);
}

const BITS = 900, STRIDE = 22, INSTANCE = 16;
const HALOS = 5, SEG = 128;
const GOLD = [1.0, 0.7, 0.28], PALE = [0.86, 0.91, 1.0], BLUE = [0.46, 0.66, 1.0];
const GROUND_COLOUR = {
  sand: [0.62, 0.5, 0.33], snow: [0.9, 0.93, 0.97], rock: [0.38, 0.35, 0.31], forest: [0.2, 0.14, 0.07], grass: [0.34, 0.28, 0.13], water: [0.86, 0.92, 0.98],
};
// The colours of a chime's rising links, warm to cool.
const CHIME_COLOUR = [[1.0, 0.66, 0.24], [1.0, 0.82, 0.34], [0.82, 0.95, 0.46], [0.48, 0.96, 0.74], [0.48, 0.78, 1.0], [0.7, 0.62, 1.0], [1.0, 0.6, 0.86]];

const TRAIL_POINTS = 110;
const SPRAY_MAX = 1400;

export class Effects {
  constructor(gl, bird, land, seed) {
    Object.assign(this, { gl, bird, land });
    this.rng = createRng(seed ^ 0x5bd1e995);
    this.programs = {
      ribbon: program(gl, 'ribbon', RIBBON_VS, RIBBON_FS),
      mote: program(gl, 'motes', MOTE_VS, MOTE_FS),
      streak: program(gl, 'streaks', STREAK_VS, STREAK_FS),
      spray: program(gl, 'spray', SPRAY_VS, SPRAY_FS),
      bits: program(gl, 'bits', BITS_VS, BITS_FS),
      halo: program(gl, 'halo', RIBBON_VS, HALO_FS),
      wave: program(gl, 'wave', null, WAVE_FS),
    };
    this.waveAt = new Float32Array(WAVES * 4);
    this.waveTone = new Float32Array(WAVES * 4);
    this.trails = [[], []];
    const verts = TRAIL_POINTS * 6 * 2;
    this.ribbonData = new Float32Array(verts * 4);
    this.ribbonSide = new Float32Array(verts);
    this.edge = new Float32Array(TRAIL_POINTS * 7);
    this.ribbon = mesh(gl, [
      { loc: 0, data: this.ribbonData, size: 4, dynamic: true },
      { loc: 1, data: this.ribbonSide, size: 1, dynamic: true },
    ]);
    this.place = new Float32Array(SPRAY_MAX * 4);
    this.tint = new Float32Array(SPRAY_MAX * 4);
    this.parts = Array.from({ length: SPRAY_MAX }, () => null);
    this.cursor = 0;
    this.sprayMesh = mesh(gl, [
      { loc: 0, data: this.place, size: 4, divisor: 1, dynamic: true },
      { loc: 1, data: this.tint, size: 4, divisor: 1, dynamic: true },
    ]);
    this.empty = gl.createVertexArray();
    this.mood = { color: [0.9, 0.8, 0.6], size: 0.035, swirl: 1, flat: 0, glow: 0, amount: 0.4, drift: [1.5, 0.1, 0.8] };
    this.time = 0;

    this.juicy = true;
    this.flow = 0;
    // The new things draw on their own luck, so that without them nothing else changes.
    this.fx = createRng(seed ^ 0x2f6e2b1);
    this.bits = new Float32Array(BITS * STRIDE);
    this.bitData = new Float32Array(BITS * INSTANCE);
    this.bitNext = 0;
    this.bitLive = 0;
    this.bitMesh = instances(gl, this.bitData.byteLength);
    this.halos = Array.from({ length: HALOS }, () => ({ live: false, x: 0, y: 0, z: 0, age: 0, life: 1, r0: 0, r1: 1, width: 1, power: 1, lie: 'flat', colour: GOLD, vx: 0, vz: 0, yaw: 0 }));
    this.haloData = new Float32Array((SEG + 1) * 2 * 4);
    this.haloMesh = mesh(gl, [
      { loc: 0, data: this.haloData, size: 4, dynamic: true },
      { loc: 1, data: new Float32Array((SEG + 1) * 2).map((_, i) => (i % 2 ? 1 : -1)), size: 1 },
    ]);
    this.shower = { left: 0, carry: 0 };
    this.embers = 0;
  }

  clear() {
    this.trails = [[], []];
    this.parts.fill(null);
    this.hush();
  }

  // Everything new, gone.
  hush() {
    CUES.length = 0;
    this.bits.fill(0);
    this.bitLive = 0;
    this.shower.left = 0;
    this.embers = 0;
    for (const h of this.halos) h.live = false;
  }

  emit(p, v, color, size, life, grow = 0) {
    this.parts[this.cursor] = { p, v, color, size, life, age: 0, grow };
    this.cursor = (this.cursor + 1) % SPRAY_MAX;
  }

  // One thrown thing, written straight into the pool; the oldest makes way.
  bit(kind, x, y, z, vx, vy, vz, size, life, colour, alpha, drag, fall, grow = 0, glow = 0, delay = 0) {
    const o = this.bitNext * STRIDE, B = this.bits, r = this.fx;
    this.bitNext = (this.bitNext + 1) % BITS;
    if (B[o + 7] <= 0) this.bitLive++;
    const turns = kind === FEATHER || kind === LEAF;
    B[o] = x; B[o + 1] = y; B[o + 2] = z; B[o + 3] = vx; B[o + 4] = vy; B[o + 5] = vz;
    B[o + 6] = -delay; B[o + 7] = life; B[o + 8] = size; B[o + 9] = grow;
    B[o + 10] = colour[0]; B[o + 11] = colour[1]; B[o + 12] = colour[2]; B[o + 13] = alpha;
    B[o + 14] = kind; B[o + 15] = r() * 6.283; B[o + 16] = (r() - 0.5) * (turns ? 11 : 2);
    B[o + 17] = drag; B[o + 18] = fall;
    B[o + 19] = kind === FEATHER ? 2.9 : kind === LEAF ? 2.1 : 1; B[o + 20] = glow;
    B[o + 21] = kind === FEATHER ? 1.6 : kind === LEAF ? 2.2 : 0;
  }

  // A spray of things thrown out around a point, carried along at some of the traveller's pace.
  scatter(n, kind, x, y, z, { spread = 3, up = 2, cx = 0, cz = 0, size = 0.1, vary = 0.6, life = 1, colour = PALE, alpha = 0.8, drag = 1.6, fall = 3, grow = 0, glow = 0, radius = 0.5, flat = false }) {
    const r = this.fx;
    for (let i = 0; i < n; i++) {
      const a = r() * 6.283, u = flat ? r() * 0.25 : r() * 2 - 1, q = Math.sqrt(Math.max(1 - u * u, 0));
      const dx = Math.cos(a) * q, dz = Math.sin(a) * q, k = spread * (0.35 + 0.65 * r());
      this.bit(kind, x + dx * radius * r(), y + u * radius * 0.5 * r(), z + dz * radius * r(),
        dx * k + cx, u * k * 0.6 + up * (0.4 + r()), dz * k + cz,
        size * (1 - vary * 0.5 + vary * r()), life * (0.65 + 0.7 * r()), colour, alpha, drag, fall, grow, glow);
    }
  }

  // A ring of light spreading from a point: flat in the air, stood up across the way you are
  // heading ('wheel'), or a wave through the whole world ('wave'). It can travel on with you.
  halo(x, y, z, r0, r1, life, width, colour, power, lie = 'flat', vx = 0, vz = 0, yaw = 0) {
    let h = this.halos[0];
    for (const o of this.halos) {
      if (!o.live) { h = o; break; }
      if (o.age / o.life > h.age / h.life) h = o;
    }
    Object.assign(h, { live: true, x, y, z, age: 0, life, r0, r1, width, power, lie, colour, vx, vz, yaw });
  }

  // What lies under a point, as something to throw.
  under(x, z) {
    const g = this.land.infoAt(x, z);
    const wet = g.h < -0.2;
    const w = biomeWeights(g.temp, g.moist);
    const kind = wet ? 'water' : g.temp < 0.3 ? 'snow' : w.desert > 0.5 || g.h < 4.5 ? 'sand' : g.moist > 0.62 ? 'forest' : 'grass';
    const leaf = w.blossom > 0.35 ? [0.95, 0.5, 0.62] : w.steppe > 0.4 ? [0.85, 0.4, 0.05] : g.temp < 0.3 ? [0.8, 0.86, 0.95] : [0.34, 0.46, 0.08];
    return { wet, ground: Math.max(g.h, 0), colour: GROUND_COLOUR[kind], leaf, soft: kind === 'grass' || kind === 'forest' };
  }

  // Answer one thing that happened. d says where and how the traveller was when it did.
  answer(name, d) {
    const r = this.fx;
    const { x, y, z } = d;
    const fx = Math.sin(d.yaw), fz = -Math.cos(d.yaw);
    // The eye follows at your own pace: what is thrown must nearly keep it, or it is gone.
    const pace = d.form === 'human' ? d.speed * 0.5 : d.speed;
    const cx = fx * pace, cz = fz * pace;
    const s = d.strength ?? 0.6;
    const land = this.under(x, z);
    const feathers = (n, spread, along) => this.scatter(n, FEATHER, x, y, z, { spread, up: 1.4, cx: cx * along, cz: cz * along, size: 0.082, vary: 0.9, life: 1.8, colour: [0.72, 0.73, 0.74], alpha: 0.92, drag: 0.45, fall: 2.2, radius: 1.8, glow: 0.015 });
    const dust = (n, at, spread, size, alpha, along, colour = land.colour) => this.scatter(n, DUST, x, at, z, { spread, up: 0.8, cx: cx * along, cz: cz * along, size, life: 1.2, colour, alpha, drag: 2.2, fall: 0.3, grow: 2.6, radius: 0.9, flat: true });
    // Fine water, and a breath of mist for it to hang in.
    const drops = (n, spread, up) => {
      this.scatter(n, DROP, x, 0.2, z, { spread, up, cx: cx * 0.75, cz: cz * 0.75, size: 0.03, vary: 1.2, life: 1.1, colour: [0.56, 0.65, 0.75], alpha: 0.65, drag: 0.7, fall: 11, radius: 1.8 });
      this.scatter(2 + (n >> 4), DUST, x, 0.5, z, { spread: spread * 0.7, up: up * 0.2, cx: cx * 0.5, cz: cz * 0.5, size: 0.32, life: 1.1, colour: [0.6, 0.68, 0.78], alpha: 0.09, drag: 1.6, fall: 0.8, grow: 2, radius: 1.5, flat: true });
    };
    const leaves = (n, px, py, pz, spread, along) => this.scatter(n, LEAF, px, py, pz, { spread, up: 2.2, cx: cx * along, cz: cz * along, size: 0.085, life: 1.6, colour: land.leaf, alpha: 0.95, drag: 1.4, fall: 2.6, radius: 2.2 });
    const sparks = (n, colour, spread, up, size, life, glow) => this.scatter(n, SPARK, x, y, z, { spread, up, cx: cx * 1.1, cz: cz * 1.1, size, vary: 0.9, life, colour, alpha: 1, drag: 0.5, fall: -0.2, glow, radius: 3 });
    const thrown = (n) => {
      if (land.wet) drops(n * 2, 5, 5);
      else {
        dust(n, land.ground + 0.3, 6, 0.38, 0.46, 0.2);
        if (land.soft) leaves(n >> 1, x, land.ground + 0.4, z, 4, 0.3);
      }
    };
    switch (name) {
      case 'takeoff':
        if (y - land.ground < 6) thrown(24);
        feathers(14, 3.2, 0.9);
        break;
      case 'landing':
        thrown(30);
        feathers(10, 2.4, 0.3);
        break;
      case 'land':
        thrown(Math.round(6 + s * 18));
        break;
      case 'thud':
        if (y - land.ground < 8) thrown(Math.round(10 + s * 20));
        // Struck in mid-air: it was stone, and a little of it comes away.
        else dust(Math.round(4 + s * 6), y - 0.5, 5, 0.3, 0.2, 0.4, GROUND_COLOUR.rock);
        if (d.form !== 'human') feathers(Math.round(8 + s * 16), 5, 0.96);
        break;
      case 'splash':
        drops(Math.round(40 + s * 110), 3 + s * 5, 4 + s * 7);
        this.halo(x, 0.15, z, 1.5, 10 + s * 12, 1.2, 0.7, [0.5, 0.62, 0.78], 0.6);
        break;
      case 'whip': {
        // Whatever was brushed past, torn loose on that side and left behind.
        const side = d.side || (r() < 0.5 ? -1 : 1);
        const px = x + Math.cos(d.yaw) * 3.8 * side + fx * 7, pz = z + Math.sin(d.yaw) * 3.8 * side + fz * 7;
        const py = d.side ? y - 0.5 : y - 2.2;
        if (land.wet) this.scatter(40, DROP, px, 0.2, pz, { spread: 3, up: 5, cx: cx * 0.7, cz: cz * 0.7, size: 0.042, vary: 1.2, life: 0.9, colour: [0.62, 0.7, 0.78], alpha: 0.75, drag: 1, fall: 10, radius: 2 });
        else if (land.soft) leaves(18, px, py, pz, 4, 0.7);
        else this.scatter(12, DUST, px, py, pz, { spread: 3, up: 1, cx: cx * 0.7, cz: cz * 0.7, size: 0.4, life: 0.9, colour: land.colour, alpha: 0.5, drag: 1.8, fall: 1, grow: 2.4, radius: 2 });
        sparks(7, PALE, 3, 0.5, 0.08, 0.6, 1.2);
        break;
      }
      case 'feathers':
        feathers(8, 4, 0.95);
        break;
      case 'shed':
        feathers(16, 3.5, 0.98);
        break;
      case 'gate': {
        // A wheel of light left around the way through the ring.
        const rx = Math.cos(d.yaw), rz = Math.sin(d.yaw);
        for (let i = 0; i < 72; i++) {
          const a = (i / 72) * 6.283 + r() * 0.06, rad = 4 + r() * 1.5, out = 7 + r() * 5;
          const ox = rx * Math.cos(a), oy = Math.sin(a), oz = rz * Math.cos(a);
          this.bit(SPARK, x + ox * rad + fx * 5, y + oy * rad, z + oz * rad + fz * 5,
            ox * out + fx * d.speed * 0.95, oy * out, oz * out + fz * d.speed * 0.95, 0.1 + r() * 0.12, 0.7 + r() * 0.8, GOLD, 1, 0.9, 0, 0, 3.4);
        }
        break;
      }
      case 'chime': {
        const colour = CHIME_COLOUR[(d.step || 0) % CHIME_COLOUR.length];
        sparks(24, colour, 4.5, 0.8, 0.14, 1.1, 3.4);
        this.halo(x + fx * 4, y, z + fz * 4, 1, 4.5 + Math.min(d.step || 0, 6) * 0.4, 0.65, 0.2, colour, 0.45, 'wheel', fx * d.speed * 0.95, fz * d.speed * 0.95, d.yaw);
        break;
      }
      case 'visit':
        // A wheel of light opens around you, a ring rolls out over the land, and motes rise.
        this.halo(x + fx * 5, y + 0.5, z + fz * 5, 1.5, 30, 1.5, 0.45, GOLD, 0.8, 'wheel', fx * d.speed, fz * d.speed, d.yaw);
        this.halo(x, y, z, 8, 640, 3.6, 5, GOLD, 0.26, 'wave', cx * 0.8, cz * 0.8);
        this.halo(x, y, z, 4, 380, 3.4, 2.5, PALE, 0.12, 'wave', cx * 0.8, cz * 0.8);
        for (let i = 0; i < 100; i++) {
          const a = r() * 6.283, rad = 3 + r() * 13;
          this.bit(SPARK, x + Math.cos(a) * rad + fx * 7, y - 3 + r() * 4, z + Math.sin(a) * rad + fz * 7,
            cx * 1.15, 1.5 + r() * 3.5, cz * 1.15, 0.09 + r() * 0.14, 1.4 + r() * 1.6, r() < 0.7 ? GOLD : PALE, 1, 0.35, -0.4, 0, 3.4, r() * 0.8);
        }
        break;
      case 'constellation':
        this.halo(x, y, z, 10, 1100, 5.8, 10, BLUE, 0.8, 'wave', cx * 0.8, cz * 0.8);
        this.halo(x + fx * 6, y + 1, z + fz * 6, 2, 46, 2.6, 1.4, GOLD, 1.8, 'wheel', fx * d.speed, fz * d.speed, d.yaw);
        this.shower.left = 7;
        this.shower.carry = 0;
        break;
      case 'light':
        this.scatter(24, SPARK, x + fx * 9, y + 0.5, z + fz * 9, { spread: 2, up: 1.6, cx: fx * d.speed * 1.05, cz: fz * d.speed * 1.05, size: 0.16, vary: 0.9, life: 1.6, colour: PALE, alpha: 1, drag: 0.25, fall: -0.2, glow: 3.4, radius: 1.6 });
        break;
      case 'launch': {
        const spray = land.wet && y - land.ground < 9;
        this.scatter(60, spray ? DROP : LEAF, x + fx * 3, y - 2, z + fz * 3, { spread: 7, up: 7 + s * 6, cx: cx * 0.92, cz: cz * 0.92, size: spray ? 0.07 : 0.095, life: 1.7, colour: spray ? GROUND_COLOUR.water : [land.leaf[0] * 0.75, land.leaf[1] * 0.7, land.leaf[2] * 0.8], alpha: 0.9, drag: 0.7, fall: 4, radius: 3 });
        sparks(36, PALE, 6, 6, 0.12, 1.2, 2.2);
        this.halo(x, y - 2.5, z, 2, 26, 1.1, 1.4, PALE, 1.1, 'flat', cx, cz);
        break;
      }
      case 'hoof': {
        // A hoof at a flat gallop throws the ground back, or the water up.
        const fore = d.leg?.endsWith('F') ? 0.68 : -0.62, side = d.leg?.startsWith('L') ? -0.24 : 0.24;
        const hx = x + fx * fore - fz * side, hz = z + fz * fore + fx * side;
        const wet = d.surface === 'water';
        const hy = wet ? Math.max(y, 0) + 0.05 : y + 0.08;
        const k = clamp((d.speed - 11) / 7);
        const along = d.speed;
        if (wet) {
          this.scatter(Math.round(12 + 14 * k), DROP, hx, hy, hz, { spread: 2.8, up: 3.6, cx: fx * along * 0.45, cz: fz * along * 0.45, size: 0.034, vary: 1.2, life: 0.85, colour: [0.68, 0.76, 0.84], alpha: 0.8, drag: 0.9, fall: 12, radius: 0.35 });
          this.scatter(2, DUST, hx, hy + 0.2, hz, { spread: 1.2, up: 0.9, cx: fx * along * 0.3, cz: fz * along * 0.3, size: 0.3, life: 0.9, colour: [0.6, 0.68, 0.76], alpha: 0.17, drag: 2, fall: 1, grow: 2.6, radius: 0.3, flat: true });
        } else {
          const colour = GROUND_COLOUR[d.surface] || GROUND_COLOUR.grass;
          this.scatter(Math.round(2 + 2 * k), DUST, hx, hy + 0.15, hz, { spread: 1.1, up: 0.5, cx: fx * along * 0.22, cz: fz * along * 0.22, size: 0.25, life: 1.3, colour, alpha: d.surface === 'rock' ? 0.28 : 0.5, drag: 2.4, fall: -0.1, grow: 3.2, radius: 0.25, flat: true });
          this.scatter(Math.round(2 * k), DROP, hx, hy, hz, { spread: 1.6, up: 2.4, cx: fx * along * 0.4, cz: fz * along * 0.4, size: 0.035, life: 0.6, colour: [colour[0] * 0.6, colour[1] * 0.6, colour[2] * 0.6], alpha: 1, drag: 0.8, fall: 14, radius: 0.2 });
        }
        if (d.flow > 0.4) this.bit(SPARK, hx, hy + 0.1, hz, fx * along * 0.6, 0.8 + r(), fz * along * 0.6, 0.05 + r() * 0.05, 0.8, GOLD, d.flow, 0.8, 0, 0, 2.6);
        break;
      }
      default:
        break;
    }
  }

  // The new things, one tick on.
  stir(dt, pose, flight) {
    for (let i = 0; i < CUES.length; i++) this.answer(CUES[i][0], CUES[i][1]);
    CUES.length = 0;
    const r = this.fx;
    const fx = Math.sin(flight.yaw), fz = -Math.cos(flight.yaw);
    // With the tailwind well up, embers shake loose from the wingtips.
    if (flight.flow !== undefined && this.flow > 0.35 && flight.speed > 35) {
      this.embers += (this.flow - 0.35) * 70 * dt;
      while (this.embers >= 1) {
        this.embers -= 1;
        const t = this.trails[r() < 0.5 ? 0 : 1][0];
        if (!t) break;
        this.bit(SPARK, t.p[0] + (r() - 0.5) * 0.4, t.p[1] + (r() - 0.5) * 0.4, t.p[2] + (r() - 0.5) * 0.4,
          fx * flight.speed * 0.88 + (r() - 0.5) * 1.6, (r() - 0.4) * 1.5, fz * flight.speed * 0.88 + (r() - 0.5) * 1.6,
          0.045 + r() * 0.065, 0.55 + r() * 0.7, GOLD, 0.95, 0.2, 0, 0, 3);
      }
    }
    // Stars shaken down while the new figure takes its place.
    const sh = this.shower;
    if (sh.left > 0) {
      sh.left -= dt;
      sh.carry += 46 * dt * clamp(sh.left / 2);
      const p = pose.pos, along = flight.speed * 0.85;
      while (sh.carry >= 1) {
        sh.carry -= 1;
        const ahead = 6 + r() * 34, side = (r() - 0.5) * 44;
        this.bit(SPARK, p[0] + fx * ahead - fz * side, p[1] + 5 + r() * 12, p[2] + fz * ahead + fx * side,
          fx * along, -2 - r() * 3.5, fz * along, 0.16 + r() * 0.3, 1.6 + r() * 1.6, r() < 0.55 ? BLUE : r() < 0.6 ? GOLD : PALE, 1, 0.45, 0.2, 0, 4.4);
      }
    }
    for (const h of this.halos) {
      if (!h.live) continue;
      h.age += dt;
      h.x += h.vx * dt;
      h.z += h.vz * dt;
      if (h.age > h.life) h.live = false;
    }
    if (!this.bitLive) return;
    const B = this.bits;
    let live = 0;
    for (let o = 0; o < B.length; o += STRIDE) {
      const life = B[o + 7];
      if (life <= 0) continue;
      const age = (B[o + 6] += dt);
      if (age >= life) { B[o + 7] = 0; continue; }
      live++;
      if (age < 0) continue;
      const slow = 1 - Math.min(B[o + 17] * dt, 0.5);
      B[o + 3] *= slow;
      B[o + 5] *= slow;
      B[o + 4] = B[o + 4] * slow - B[o + 18] * dt;
      const sway = B[o + 21] ? Math.sin(age * 5 + B[o + 15]) * B[o + 21] * dt : 0;
      B[o] += B[o + 3] * dt + sway;
      B[o + 1] += B[o + 4] * dt;
      B[o + 2] += B[o + 5] * dt - sway;
      B[o + 15] += B[o + 16] * dt;
    }
    this.bitLive = live;
  }

  update(dt, pose, flight, climate, night) {
    this.time += dt;
    const { rng } = this;
    this.flow = damp(this.flow, this.juicy ? flight.flow ?? 0 : 0, 5, dt);
    // Ribbons from the wingtips when the air is working hard, or the tailwind is up.
    const strength = clamp(smoothstep(62, 125, flight.speed) + Math.max(0, Math.abs(flight.roll) - 0.5) * 0.9 * smoothstep(28, 55, flight.speed) + flight.skim * 0.45 + (flight.boost > 0 ? 0.8 : 0) + (this.juicy ? this.flow * 0.8 * smoothstep(28, 55, flight.speed) : 0));
    [-1, 1].forEach((side, i) => {
      const t = this.trails[i];
      t.unshift({ p: this.bird.tip(pose, side), s: strength, age: 0 });
      if (t.length > TRAIL_POINTS) t.length = TRAIL_POINTS;
      for (const q of t) q.age += dt;
    });

    // A low, fast pass throws things into the air.
    if (flight.skim > 0.12) {
      const under = this.land.infoAt(flight.pos[0], flight.pos[2]);
      const wet = under.h < -0.2;
      const ground = Math.max(under.h, 0);
      const w = biomeWeights(under.temp, under.moist);
      const rate = flight.skim * (wet ? 560 : 260);
      this.carry = (this.carry || 0) + rate * dt;
      const fx = Math.sin(flight.yaw), fz = -Math.cos(flight.yaw);
      while (this.carry >= 1) {
        this.carry -= 1;
        const side = rng.sign() * rng.range(0.2, 3.4);
        const back = rng.range(-1.5, 3);
        const p = [flight.pos[0] - fx * back + Math.cos(flight.yaw) * side, ground + 0.15, flight.pos[2] - fz * back + Math.sin(flight.yaw) * side];
        const out = side * rng.range(0.7, 2.2);
        const v = [fx * flight.speed * 0.42 + Math.cos(flight.yaw) * out, rng.range(2, 8.5) * (wet ? 1 : 0.8), fz * flight.speed * 0.42 + Math.sin(flight.yaw) * out];
        if (wet) {
          this.emit(p, v, [0.82, 0.88, 0.95], rng.range(0.12, 0.42), rng.range(0.55, 1.25), 1.9);
        } else {
          const petal = rng() < 0.4 + w.blossom * 0.5;
          const c = under.temp < 0.3 ? [0.85, 0.88, 0.93]
            : w.desert > 0.5 ? [0.6, 0.38, 0.2]
              : petal ? (w.blossom > 0.4 ? [0.9, 0.42, 0.55] : w.steppe > 0.4 ? [0.85, 0.34, 0.04] : rng.pick([[0.92, 0.7, 0.08], [0.9, 0.88, 0.78], [0.45, 0.25, 0.8]]))
                : [0.2, 0.3, 0.06];
          this.emit(p, [v[0] * 0.7, v[1], v[2] * 0.7], c, w.desert > 0.5 ? rng.range(0.15, 0.4) : rng.range(0.05, 0.13), rng.range(0.9, 2.1), w.desert > 0.5 ? 1.2 : 0);
        }
      }
    }
    let n = 0;
    for (let i = 0; i < SPRAY_MAX; i++) {
      const q = this.parts[i];
      if (!q) {
        this.tint[i * 4 + 3] = 0;
        continue;
      }
      q.age += dt;
      if (q.age > q.life) {
        this.parts[i] = null;
        this.tint[i * 4 + 3] = 0;
        continue;
      }
      const drag = Math.exp(-dt * 1.9);
      q.v[0] *= drag;
      q.v[2] *= drag;
      q.v[1] = q.v[1] * drag - (q.grow ? 9 : 3.4) * dt;
      for (let k = 0; k < 3; k++) q.p[k] += q.v[k] * dt;
      const t = q.age / q.life;
      this.place.set([q.p[0], q.p[1], q.p[2], q.size * (1 + q.grow * t)], i * 4);
      this.tint.set([q.color[0], q.color[1], q.color[2], (1 - t * t) * (q.grow ? 0.55 : 0.95) * Math.min(1, q.age * 14)], i * 4);
      n++;
    }
    this.live = n;

    if (this.juicy) this.stir(dt, pose, flight);
    else if (CUES.length || this.bitLive || this.shower.left > 0) this.hush();

    // What drifts in the air here: pollen, petals, snow or fireflies.
    const w = biomeWeights(climate.temp, climate.moist);
    const low = smoothstep(260, 60, flight.agl);
    let mood = { color: [0.8, 0.68, 0.44], size: 0.022, swirl: 1.2, flat: 0, glow: 0, amount: 0.45 * low, drift: [1.4, 0.15, 0.8] };
    if (w.blossom > 0.35) mood = { color: [0.95, 0.5, 0.62], size: 0.085, swirl: 1.8, flat: 1, glow: 0, amount: 0.9 * smoothstep(420, 90, flight.agl), drift: [2.6, -0.9, 1.3] };
    if (w.steppe > 0.45) mood = { color: [0.9, 0.4, 0.05], size: 0.075, swirl: 1.6, flat: 1, glow: 0, amount: 0.4 * low, drift: [4, -0.6, 2.2] };
    if (w.frost > 0.4) mood = { color: [0.92, 0.95, 1], size: 0.045, swirl: 0.9, flat: 0, glow: 0, amount: 0.85, drift: [2.2, -2.4, 1.1] };
    if (night > 0.5 && w.frost < 0.3 && w.desert < 0.5) mood = { color: [0.72, 1.0, 0.26], size: 0.1, swirl: 2.4, flat: 0, glow: 1.5, amount: 0.34 * smoothstep(140, 25, flight.agl), drift: [0.35, 0.05, 0.2] };
    const m = this.mood;
    const switching = (m.glow > 0) !== (mood.glow > 0) || m.flat !== mood.flat;
    m.amount = damp(m.amount, switching ? 0 : mood.amount, 2.2, dt);
    if (switching && m.amount < 0.02) Object.assign(m, { ...mood, amount: m.amount });
    else if (!switching) {
      for (const k of ['size', 'swirl', 'glow']) m[k] = mood[k];
      m.color = mood.color;
      m.drift = mood.drift;
    }
  }

  buildRibbons(cam, flow = 0) {
    let v = 0;
    const lasts = 0.55, wide = 1 + 1.2 * flow, soon = 0.04 - 0.03 * flow, fall = 1.5 - 0.25 * flow;
    const { ribbonData: data, ribbonSide: sides, edge } = this;
    for (const t of this.trails) {
      const n = t.length;
      // Both edges of the ribbon at every point, squared to the way the trail runs there.
      for (let i = 0; i < n; i++) {
        const q = t[i], from = t[Math.max(i - 1, 0)].p, to = t[Math.min(i + 1, n - 1)].p;
        const rx = q.p[0] - cam[0], ry = q.p[1] - cam[1], rz = q.p[2] - cam[2];
        const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
        let ax = dy * rz - dz * ry, ay = dz * rx - dx * rz, az = dx * ry - dy * rx;
        const w = ((0.018 + q.age * 0.2) * wide) / (Math.hypot(ax, ay, az) || 1);
        ax *= w; ay *= w; az *= w;
        const k = i * 7;
        edge[k] = rx - ax; edge[k + 1] = ry - ay; edge[k + 2] = rz - az;
        edge[k + 3] = rx + ax; edge[k + 4] = ry + ay; edge[k + 5] = rz + az;
        edge[k + 6] = q.s * clamp(1 - q.age / lasts) ** fall * smoothstep(0, soon, q.age);
      }
      for (let i = 0; i + 1 < n; i++) {
        const a = i * 7, b = a + 7;
        const fa = edge[a + 6], fb = edge[b + 6];
        if (fa < 0.01 && fb < 0.01) continue;
        // Two triangles: near-left, near-right, far-left; far-left, near-right, far-right.
        for (let c = 0; c < 6; c++) {
          const far = c === 2 || c === 3 || c === 5, right = c === 1 || c === 4 || c === 5;
          const from = (far ? b : a) + (right ? 3 : 0), o = v * 4;
          data[o] = edge[from]; data[o + 1] = edge[from + 1]; data[o + 2] = edge[from + 2]; data[o + 3] = far ? fb : fa;
          sides[v++] = right ? 1 : -1;
        }
      }
    }
    this.ribbon.update(0, data);
    this.ribbon.update(1, sides);
    return v;
  }

  drawHalos(frame, view, common) {
    const { gl } = this, cam = view.camera.pos, out = this.haloData;
    const at = this.waveAt, tone = this.waveTone;
    let waves = 0;
    for (const h of this.halos) {
      if (!h.live) continue;
      const t = h.age / h.life;
      const radius = h.r0 + (h.r1 - h.r0) * (1 - (1 - t) ** 2.4);
      const width = h.width * (0.5 + t * 1.2);
      const power = h.power * Math.min(1, h.age * 7) * (1 - t) ** 1.4;
      if (h.lie === 'wave') {
        if (waves >= WAVES) continue;
        const k = waves++ * 4;
        at[k] = h.x; at[k + 1] = h.y; at[k + 2] = h.z; at[k + 3] = radius;
        tone[k] = h.colour[0] * power; tone[k + 1] = h.colour[1] * power; tone[k + 2] = h.colour[2] * power; tone[k + 3] = width;
        continue;
      }
      const wheel = h.lie === 'wheel';
      const rx = Math.cos(h.yaw), rz = Math.sin(h.yaw);
      for (let i = 0; i <= SEG; i++) {
        const a = (i / SEG) * 6.28318531, cx = Math.cos(a), cz = Math.sin(a);
        for (let s = 0; s < 2; s++) {
          const rad = Math.max(0, radius + (s ? width * 0.45 : -width * 1.3)), k = (i * 2 + s) * 4;
          out[k] = h.x + (wheel ? rx * cx : cx) * rad - cam[0];
          out[k + 1] = h.y + (wheel ? cz * rad : 0) - cam[1];
          out[k + 2] = h.z + (wheel ? rz * cx : cz) * rad - cam[2];
          out[k + 3] = power;
        }
      }
      this.haloMesh.update(0, out);
      this.programs.halo.use(frame, common, { uColor: h.colour });
      this.haloMesh.draw(null, gl.TRIANGLE_STRIP, (SEG + 1) * 2);
    }
    if (waves) {
      tone.fill(0, waves * 4);
      this.programs.wave.use(frame, common, { uAt: at, uTone: tone });
      fullscreen(gl);
    }
  }

  drawBits(frame, common) {
    const { gl } = this, B = this.bits, out = this.bitData;
    let n = 0;
    for (let o = 0; o < B.length; o += STRIDE) {
      const life = B[o + 7], age = B[o + 6];
      if (life <= 0 || age < 0) continue;
      const t = age / life, k = n * INSTANCE;
      out[k] = B[o]; out[k + 1] = B[o + 1]; out[k + 2] = B[o + 2]; out[k + 3] = B[o + 8] * (1 + B[o + 9] * t);
      out[k + 4] = B[o + 10]; out[k + 5] = B[o + 11]; out[k + 6] = B[o + 12];
      out[k + 7] = B[o + 13] * (1 - t * t) * Math.min(1, age * 14);
      out[k + 8] = B[o + 14]; out[k + 9] = B[o + 15]; out[k + 10] = B[o + 19]; out[k + 11] = B[o + 20];
      out[k + 12] = B[o + 3]; out[k + 13] = B[o + 4]; out[k + 14] = B[o + 5];
      n++;
    }
    if (!n) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bitMesh.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, out, 0, n * INSTANCE);
    this.programs.bits.use(frame, common);
    gl.bindVertexArray(this.bitMesh.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
  }

  draw(frame, view, distTex) {
    const { gl, programs } = this;
    const common = { uSceneDist: distTex };
    const flow = this.juicy ? view.flow ?? 0 : 0;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (!view.hideBird && view.camera.mode !== 'eyes') {
      const n = this.buildRibbons(view.camera.pos, flow);
      if (n) {
        programs.ribbon.use(frame, common, { uWarm: flow });
        this.ribbon.draw(null, gl.TRIANGLES, n);
      }
    }
    if (this.live) {
      this.sprayMesh.update(0, this.place);
      this.sprayMesh.update(1, this.tint);
      programs.spray.use(frame, common, { uClean: this.juicy ? 1 : 0, uClose: this.juicy && view.hideBird ? 1 : 0 });
      gl.bindVertexArray(this.sprayMesh.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, SPRAY_MAX);
    }
    const m = this.mood;
    if (m.amount > 0.01) {
      programs.mote.use(frame, common, { uBox: 64, uSize: m.size, uSwirl: m.swirl, uFlat: m.flat, uGlow: m.glow, uAmount: m.amount, uColor: m.color, uDrift: m.drift });
      gl.bindVertexArray(this.empty);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 1700);
    }
    // The wind drawn as streaks: at speed, in cloud, and the more the tailwind builds.
    const walking = !!view.hideBird;
    const tail = flow * flow * (walking ? 0.45 * smoothstep(11, 18, view.bird.speed) : 0.36 * smoothstep(32, 62, view.bird.speed));
    const streak = smoothstep(72, 150, view.bird.speed) + (view.bird.boost > 0 ? 0.7 : 0) + (view.insideCloud || 0) * 1.5 + tail;
    if (streak > 0.02) {
      const b = view.pose;
      const along = [Math.sin(b.yaw) * Math.cos(b.pitch), Math.sin(b.pitch), -Math.cos(b.yaw) * Math.cos(b.pitch)];
      programs.streak.use(frame, common, { uFlow: along, uLength: (0.5 + view.bird.speed * 0.021) * (walking ? 1 + flow * 1.4 : 1), uAmount: clamp(streak), uWarm: flow * 0.7 });
      gl.bindVertexArray(this.empty);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 190 + Math.round(flow * 90));
    }
    if (this.juicy) {
      this.drawHalos(frame, view, common);
      if (this.bitLive) this.drawBits(frame, common);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }
}

// A buffer of per-instance quads that can be filled in part, so only the living are sent.
function instances(gl, bytes) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW);
  for (let loc = 0; loc < 4; loc++) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, INSTANCE * 4, loc * 16);
    gl.vertexAttribDivisor(loc, 1);
  }
  gl.bindVertexArray(null);
  return { vao, buffer };
}
