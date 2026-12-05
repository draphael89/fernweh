// Small moving things in the air: wingtip ribbons, spray and petals thrown up by a low
// pass, drifting motes and fireflies, and the streaks of wind at speed. Also the answers to
// what just happened (docs/calling.md, "Juice"): dust, spray, feathers and leaves, rings of
// light, a shower of stars, and trails that warm with the tailwind. `juicy = false` leaves
// all of those out.
import { program, mesh, fullscreen } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';
import { clamp, smoothstep, damp, V, Q } from '../core/math.js';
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
// How far in front of the scene this is, in metres: for things that should sink into the
// ground softly, not be cut off along it.
float clearOf(vec3 rel) {
  return abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r) - length(rel);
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
layout(location = 1) in vec3 aSide;     // which edge; on hooves, metres back along it, and which streak
out vec3 vRel;
out float vStrength;
out float vSide;
out float vAlong;
out float vWhich;
void main() {
  vRel = aPoint.xyz;
  vStrength = aPoint.w;
  vSide = aSide.x;
  vAlong = aSide.y;
  vWhich = aSide.z;
  gl_Position = project(vRel);
}`;
const RIBBON_FS = `
${LIT}
uniform float uWarm;          // the tailwind, 0..1
uniform vec2 uNear;           // metres from the eye over which they fade in
uniform float uFire;          // on hooves: 0 a streak of air, 1 a streak of flame
uniform float uHeat;          // 0 it burns gold, 1 blue-white
uniform float uGlow;          // how bright that flame is
uniform float uStream;        // how far its flames have been carried back along it, in their own lengths
uniform float uStretch;       // how far the pace has drawn those flames out, 1 and up
uniform float uTime;
in vec3 vRel;
in float vStrength;
in float vSide;
in float vAlong;
in float vWhich;
out vec4 oColor;
// One part of the flame as the run heats: gold, then white-hot, then (cold) blue-white, and
// by way of violet: straight across it would be grey on the way, and look like smoke.
vec3 kiln(vec3 gold, vec3 white, vec3 blue, float cold, float violet) {
  vec3 c = mix(mix(gold, white, min(uHeat * 2.0, 1.0)), blue, cold);
  c.g *= 1.0 - violet * 4.0 * cold * (1.0 - cold);
  return c;
}
void main() {
  hideBehind(vRel);
  float edge = 1.0 - vSide * vSide;
  float soft = mix(edge, edge * edge, uWarm);
  // Faded out well before the eye, or they run on to the corners of the picture as two rods.
  float near = smoothstep(uNear.x, uNear.y, length(vRel));
  float a = vStrength * soft * (0.17 - 0.01 * uWarm) * near;
  vec3 c = airborne(mix(vec3(0.9), vec3(1.0, 0.76, 0.46), uWarm), normalize(vRel), uCamPos.y + vRel.y) + vec3(0.05, 0.2, 0.34) * uNight;
  // Light of its own, added to what is behind: a bright warm thread in a faint glow, the
  // stronger the more the wind is with you.
  float thread = exp(-vSide * vSide * 11.0) * 1.0 + edge * edge * 0.18;
  vec3 own = mix(vec3(1.0, 0.58, 0.22), vec3(0.14, 0.12, 0.09), uNight) * uWarm * uWarm * thread * vStrength * vStrength * near;
  oColor = vec4(c * a + own * 0.4, a * (1.0 - 0.3 * uWarm));
  if (uFire > 0.01) {
    // Flame. Each streak is a body of fire with tongues cut into its edges, deeper the
    // further back, until its tail is tongues alone; at its heart, where it leaves the
    // hooves, it is the brightest. The tongues are carried back along it (uStream) at a pace
    // the eye can follow from one frame to the next, and the pattern of them depends on
    // nothing else that moves: tied to the ground, it would be a new fire every frame. A
    // quicker flicker rides on them, and the faster the run the longer they are drawn out
    // (from the hooves: how far they have gone is counted in their own lengths, so that a
    // change of length moves none of them). Nothing of it reaches the strip's own edge.
    float far = vAlong / (2.5 + 8.5 * uFire), tail = min(far, 1.0);
    float across = vSide * 2.0 + vWhich * 7.3;
    float torn = fbm(vec2((vAlong / uStretch - uStream) * 0.6, across), 2)
               + 0.55 * gnoise(vec2((vAlong / uStretch - uStream * 0.25) * 1.8, across * 2.3 + uTime * 4.0));
    float deep = 1.0 - abs(vSide);
    // (Past its length there are a few last tongues, and then none.)
    float lick = min(deep - 0.38 - 0.45 * tail + torn * (0.75 + 0.6 * tail) - max(far - 1.0, 0.0) * 1.5, deep * 3.0 - 0.1);
    float tongue = smoothstep(0.0, 0.18, lick);
    // Within, it is brighter and darker by the same tongues: never one flat colour. White-hot,
    // its heart is a core down the middle of it: all white, it is foam.
    float shade = 0.5 + torn * 1.4 + (deep - 0.5) * 0.6;
    float white = min(uHeat * 2.0, 1.0);
    float heart = smoothstep(0.85 - 0.1 * white, 1.35 - 0.15 * white, shade) * smoothstep(0.25 + 0.2 * white, 0.7 + 0.2 * white, deep) * (1.0 - tail) * (1.0 - tail);
    // Blue comes at the hooves first, and goes back along the wake from there.
    float cold = smoothstep(0.0, 0.35, (uHeat * 2.0 - 1.0) * 1.35 - tail * 0.75);
    // (Cold, its edges are violet: all blue, over the sea, it is spray.)
    vec3 hot = kiln(vec3(1.45, 0.92, 0.26), vec3(1.8, 1.5, 0.95), vec3(0.95, 1.3, 1.8), cold, 0.15);
    vec3 mid = kiln(vec3(1.2, 0.42, 0.05), vec3(1.3, 0.62, 0.12), vec3(0.12, 0.42, 1.5), cold, 0.5);
    vec3 ember = kiln(vec3(0.75, 0.12, 0.01), vec3(0.95, 0.3, 0.03), vec3(0.34, 0.08, 0.9), cold, 0.6);
    vec3 flame = mix(mix(ember, mid, smoothstep(0.1, 0.7, shade)), hot, heart);
    // (It meets the ground softly, but over no more than a hand: more, and in long grass it is
    // faded wherever a blade stands behind it.)
    float fa = min(vStrength * 3.2, 1.0) * near * (1.0 - 0.4 * uNight) * smoothstep(0.0, 0.06, clearOf(vRel));
    // It hides what is behind it only where it burns hottest, so its rim is light and never
    // a dark line; and it lights the ground to either side of itself.
    float lit = edge * edge * (1.0 - tail) * (0.06 + 0.05 * torn);
    vec4 fire = vec4((flame * tongue + mid * lit) * uGlow, tongue * smoothstep(0.1, 0.45, lick) * 0.85) * fa;
    oColor = mix(oColor, fire, smoothstep(0.0, 0.06, uFire));
  }
}`;

const MOTE_VS = `
${COMMON}
${PROJECT_GLSL}
${QUAD}
uniform vec3 uCamPos, uCamRight, uCamUp;
uniform float uTime, uBox, uSize, uSwirl, uFlat, uAmount;
uniform vec3 uDrift;
out vec3 vRel;
out vec2 vUv;
out float vFade;
out float vSeed;
void main() {
  vec4 h = hash42(ivec2(gl_InstanceID, 3), 17u);
  if (h.w > uAmount) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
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
uniform float uGlow, uTime, uFlat;
in vec3 vRel;
in vec2 vUv;
in float vFade;
in float vSeed;
out vec4 oColor;
void main() {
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
export const DUST = 0, DROP = 1, FEATHER = 2, LEAF = 3, SPARK = 4, FLAME = 5;
const BITS_VS = `
${SCENE}
${PROJECT_GLSL}
${QUAD}
uniform vec3 uCamRight, uCamUp;
uniform vec3 uLag;                     // how far back the traveller is drawn from where these were left
layout(location = 0) in vec4 aPlace;   // world position, size
layout(location = 1) in vec4 aTint;    // colour, alpha
layout(location = 2) in vec4 aShape;   // kind, spin, aspect, glow
layout(location = 3) in vec4 aVel;     // velocity, and how far through its life it is
out vec3 vRel;
out vec2 vUv;
out vec4 vTint;
flat out float vKind;
flat out float vSeed;
flat out float vLife;
void main() {
  vec2 c = corner();
  vLife = aVel.w;
  vec3 rel = aPlace.xyz + uLag - uCamPos;
  float far = length(rel);
  float kind = aShape.x, angle = aShape.y, aspect = aShape.z;
  // A flame stands up, and only sways.
  if (kind == 5.0) { angle = sin(angle) * 0.35; aspect = 0.62; }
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
  // Flame is its own light: bright as it is lit, the colour of embers as it goes out.
  if (kind == 5.0) colour = mix(aTint.rgb, pow(aTint.rgb, vec3(2.4)) * 0.8, smoothstep(0.1, 0.9, aVel.w)) * aShape.w * (1.0 - 0.4 * uNight);
  else if (kind != 4.0) colour += airborne(aTint.rgb, rel / max(far, 1e-3), aPlace.y);
  else colour *= 1.0 - 0.5 * uNight;
  // It burns right under the eye that follows the horse, so it is let nearer than the rest.
  vTint = vec4(colour, aTint.a * (kind == 5.0 ? smoothstep(1.0, 3.4, far) : smoothstep(2.5, 7.0, far)));
  gl_Position = project(vRel);
}`;
const BITS_FS = `
${HIDE}
in vec3 vRel;
in vec2 vUv;
in vec4 vTint;
flat in float vKind;
flat in float vSeed;
flat in float vLife;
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
  } else if (vKind == 5.0) {
    // A tongue of flame: round at the foot, widest a third of the way up, drawn to a torn
    // point that comes apart as it burns out. It hides most of what is behind it as well as
    // lighting it, or against grass in daylight it is only a pale stain.
    float up = y * 0.5 + 0.5;
    float px = x + sin(up * 3.4 + vSeed * 5.0) * 0.32 * up * up;
    float girth = 1.9 * sqrt(up) * pow(max(1.0 - up, 0.0), 0.8);
    float gaps = sin(px * 6.3 + vSeed * 3.1 + sin(up * 8.0 - vSeed * 4.0)) * sin(up * 9.0 - vSeed * 2.3 + sin(px * 4.1 + vSeed));
    a = (1.0 - smoothstep(girth * 0.3, girth, abs(px))) * smoothstep(-0.25, 0.3, gaps + 1.05 - up * 0.95 - vLife * 0.85);
    float k = a * vTint.a * smoothstep(0.0, 0.3, clearOf(vRel));
    if (k < 0.004) discard;
    float heart = (1.0 - smoothstep(0.0, girth * 0.55, abs(px))) * (1.0 - up) * (1.0 - vLife);
    c = c * (0.6 + 0.8 * (1.0 - up)) + mix(vec3(0.6, 0.48, 0.16), vec3(0.45), step(c.r, c.b)) * heart * 1.9;
    oColor = vec4(c * k, k * 0.82);
    return;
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
uniform float uSoft;          // 0 a bright line at its leading edge; 1 a softer, broader one that sinks into what it meets
in vec3 vRel;
in float vStrength;
in float vSide;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  // A bright leading edge and a soft wash trailing in from it.
  float lead = exp(-pow((vSide - mix(0.72, 0.55, uSoft)) * mix(6.0, 2.6, uSoft), 2.0)) * mix(1.0, 0.6, uSoft);
  float wash = smoothstep(-1.0, 0.75, vSide) * smoothstep(1.0, 0.75, vSide) * (1.0 - 0.5 * uSoft);
  // (Stood in the sea, a soft ring cut off along the waterline is a pane of glass.)
  lead *= mix(1.0, smoothstep(0.0, 5.0, clearOf(vRel)), uSoft);
  wash *= mix(1.0, smoothstep(0.0, 5.0, clearOf(vRel)), uSoft);
  // The eye is wide open at night, so the same ring needs far less.
  float a = vStrength * (lead + wash * wash * 0.42) * smoothstep(3.0, 14.0, length(vRel)) * (1.0 - 0.62 * uNight);
  oColor = vec4(uColor * a, a * 0.1);
}`;

// Light that is somebody's own and not the world's: the other wizard's wingtip threads, the rings
// about it, and the light of a blow between the two (hunt/feel.js). One stuff in three shapes, and
// in each the soft glow is most of what is seen: a thin even line is a wire and a whole even circle
// is a hoop, and neither is light.
//   a thread  a soft line down the middle of its strip
//   a ring    a wave: steep at the edge that leads and a long glow left behind it, brighter and
//             fainter round its turn, in arcs
//   a point   a round glow hottest at its middle, or a star of thin rays thrown out from it, each
//             of its own length
// It hides a little of what is behind it as well: light alone, over a pale sky, is only a stain.
const OWN_FS = `
${HIDE}
uniform vec3 uColor;
uniform float uKind;          // 0 a thread, 1 a ring, 2 a point
uniform float uHeat;          // how hot its heart is, against a glow of a half (a ring's, about one); past 2 it whitens
uniform float uDim;           // the wider the eye is open (dusk, night), the less of it there is
uniform vec2 uNear;           // metres from the eye over which it fades in
uniform vec3 uTurn;           // a ring: how far its arcs are broken, where round it they lie, and which edge leads (-1 the inner)
                              // a point: how much of it is rays, where round it they lie, and which rays they are
in vec3 vRel;
in float vStrength;
in float vSide;
in float vAlong;              // a ring or a point: how far round it, 0 to 1
out vec4 oColor;
float chance(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  hideBehind(vRel);
  float heart, glow, soft = 0.5, broken = 1.0;
  if (uKind < 0.5) {
    float x = vSide;
    heart = exp(-x * x * 16.0);
    glow = max(1.0 - x * x, 0.0);
    glow *= glow * glow;
  } else if (uKind < 1.5) {
    float s = vSide * uTurn.z, back = 0.7 - s;
    glow = s > 0.7 ? smoothstep(1.0, 0.7, s) : exp(-back * 2.0) * smoothstep(-1.0, -0.3, s);
    heart = exp(-back * back * 22.0);
    soft = 0.95;
    float a = vAlong * 6.28318531 + uTurn.y;
    broken = mix(1.0, 0.08 + 0.92 * smoothstep(-0.5, 0.7, sin(a * 2.0) + 0.7 * sin(a * 5.0 + 1.3)), uTurn.x);
  } else {
    float x = vSide * 0.5 + 0.5;
    float ball = max(1.0 - x * x, 0.0);
    // Nine rays, one somewhere in each ninth of the turn, each as long as its own luck has it and
    // drawn to a point. (The two ninths beside this one as well: near the middle they all meet.)
    float at = fract(vAlong + uTurn.y) * 9.0, ray = 0.0, haze = 0.0;
    for (float j = -1.0; j < 1.5; j += 1.0) {
      float id = mod(floor(at) + j + 9.0, 9.0);
      float off = (at - floor(at) - j - 0.25 - 0.5 * chance(id * 12.9898 + uTurn.z)) * 0.698131701;
      float taper = max(1.0 - x / (0.38 + 0.62 * chance(id * 39.346 + uTurn.z * 1.7)), 0.0);
      float d = off * x / (0.01 + 0.03 * taper);
      ray = max(ray, exp(-d * d) * taper);
      haze = max(haze, exp(-d * d * 0.1) * taper);
    }
    heart = mix(exp(-x * x * 11.0), ray, uTurn.x);
    glow = mix(ball * ball * ball, haze * 0.7, uTurn.x);
  }
  float k = vStrength * broken * uDim * smoothstep(uNear.x, uNear.y, length(vRel));
  // Its own colour, and nearer white where it is hottest.
  vec3 c = uColor * (glow * soft + heart * uHeat) + vec3(1.0, 0.92, 0.85) * heart * heart * max(uHeat - 2.0, 0.0) * 0.25;
  oColor = vec4(c * k, min(k * (glow * 0.22 + heart * 0.4), 0.6));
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

const BITS = 2400, STRIDE = 23, INSTANCE = 16;
const LAID = 40, REACH = 48;        // on hooves: points along a streak, and metres of it per unit of "age"
const HALOS = 5, SEG = 128;
const GOLD = [1.0, 0.7, 0.28], PALE = [0.86, 0.91, 1.0], BLUE = [0.46, 0.66, 1.0];
const FIRE = [1.0, 0.5, 0.12], PLASMA = [0.42, 0.68, 1.0], ZERO = [0, 0, 0];
const WHITE_HOT = [1.0, 0.72, 0.3];
const GLOW = 1.25;                   // how bright the run's fire burns against daylight
const blend = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
// The colour one flame of the run is lit: gold, then white-hot, and past that more and more
// of them blue-white, by chance. (Blended from one to the other they would all be grey on the
// way, and look like smoke.)
const kiln = (heat, chance = 0.5) => heat <= 0.5 ? blend(FIRE, WHITE_HOT, heat * 2) : chance < heat * 2 - 1 ? PLASMA : WHITE_HOT;
const GROUND_COLOUR = {
  sand: [0.62, 0.5, 0.33], snow: [0.9, 0.93, 0.97], rock: [0.38, 0.35, 0.31], forest: [0.2, 0.14, 0.07], grass: [0.34, 0.28, 0.13], water: [0.86, 0.92, 0.98],
};
// The colours of a chime's rising links, warm to cool.
const CHIME_COLOUR = [[1.0, 0.66, 0.24], [1.0, 0.82, 0.34], [0.82, 0.95, 0.46], [0.48, 0.96, 0.74], [0.48, 0.78, 1.0], [0.7, 0.62, 1.0], [1.0, 0.6, 0.86]];

const TRAIL_POINTS = 110;
const SPRAY_MAX = 1400;
// Somebody else's light has pools of its own, so that it takes nothing from the world's: the points
// one wingtip thread may hold, and the rings and hot points alive at once.
const THREAD = 64, RINGS = 6;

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
    this.ribbonSide = new Float32Array(verts * 3);
    this.edge = new Float32Array(TRAIL_POINTS * 7);
    this.ribbon = mesh(gl, [
      { loc: 0, data: this.ribbonData, size: 4, dynamic: true },
      { loc: 1, data: this.ribbonSide, size: 3, dynamic: true },
    ]);
    this.laid = [0, 1].map(() => Array.from({ length: LAID }, () => ({ p: [0, 0, 0], s: 0, age: 0, d: 0, gx: 0, gz: 0 })));
    this.lag = ZERO;
    this.fire = 0;
    this.heat = 0;
    this.streamed = 0;              // how far the flames of a run have been carried back along its wake, in their own lengths
    this.stretch = 1;               // how far its pace has drawn them out
    this.alight = 0;                // 0 its streaks are of air, 1 of flame
    this.trailFire = 0;             // how wide the flame of them is
    this.went = [0, 0, 0];          // how far the traveller moved this tick
    this.wasAt = null;
    this.place = new Float32Array(SPRAY_MAX * 4);
    this.tint = new Float32Array(SPRAY_MAX * 4);
    this.parts = Array.from({ length: SPRAY_MAX }, () => null);
    this.cursor = 0;
    this.live = 0;
    this.sprayMesh = sprayInstances(gl, this.place.byteLength, this.tint.byteLength);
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
    this.halos = Array.from({ length: HALOS }, () => ({ live: false, x: 0, y: 0, z: 0, age: 0, life: 1, r0: 0, r1: 1, width: 1, power: 1, lie: 'flat', colour: GOLD, vx: 0, vz: 0, yaw: 0, soft: 0 }));
    this.haloData = new Float32Array((SEG + 1) * 2 * 4);
    this.haloMesh = mesh(gl, [
      { loc: 0, data: this.haloData, size: 4, dynamic: true },
      { loc: 1, data: new Float32Array((SEG + 1) * 2).map((_, i) => (i % 2 ? 1 : -1)), size: 1 },
    ]);
    this.shower = { left: 0, carry: 0 };
    this.embers = 0;
    // Somebody else's light (OWN_FS). What draws it is not made until there is some to draw.
    this.threads = [[], []];
    this.threadLook = null;
    this.threadBeat = 0;
    this.rings = Array.from({ length: RINGS }, () => ({ live: false }));
    this.ringsMade = 0;
    this.own = null;
    this.lastPlayerSwing = 0;
    this.shiftCarry = 0;
    this.shiftUpdated = false;
    this.lastShiftTime = null;
    this.windupCarry = 0;
    this.windupUpdated = false;
    this.lastWindupTime = null;
    this.wasWindup = false;
    this.wasRearKick = false;
    this.ecoCarry = 0;
    this.lastEcoTime = null;
  }

  clear() {
    this.trails = [[], []];
    this.parts.fill(null);
    this.live = 0;
    this.threads = [[], []];
    for (const r of this.rings) r.live = false;
    this.lastPlayerSwing = 0;
    this.shiftCarry = 0;
    this.windupCarry = 0;
    this.wasWindup = false;
    this.wasRearKick = false;
    this.ecoCarry = 0;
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

  // One thrown thing, written straight into the pool; the oldest makes way. One that rides is
  // carried along with the traveller, and its velocity is then its drift from them.
  bit(kind, x, y, z, vx, vy, vz, size, life, colour, alpha, drag, fall, grow = 0, glow = 0, delay = 0, ride = 0) {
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
    B[o + 22] = ride;
  }

  // A spray of things thrown out around a point, carried along at some of the traveller's pace.
  scatter(n, kind, x, y, z, { spread = 3, up = 2, cx = 0, cz = 0, size = 0.1, vary = 0.6, life = 1, colour = PALE, alpha = 0.8, drag = 1.6, fall = 3, grow = 0, glow = 0, radius = 0.5, flat = false, ride = 0 }) {
    const r = this.fx;
    for (let i = 0; i < n; i++) {
      const a = r() * 6.283, u = flat ? r() * 0.25 : r() * 2 - 1, q = Math.sqrt(Math.max(1 - u * u, 0));
      const dx = Math.cos(a) * q, dz = Math.sin(a) * q, k = spread * (0.35 + 0.65 * r());
      this.bit(kind, x + dx * radius * r(), y + u * radius * 0.5 * r(), z + dz * radius * r(),
        dx * k + cx, u * k * 0.6 + up * (0.4 + r()), dz * k + cz,
        size * (1 - vary * 0.5 + vary * r()), life * (0.65 + 0.7 * r()), colour, alpha, drag, fall, grow, glow, 0, ride);
    }
  }

  // A ring of light spreading from a point: flat in the air, stood up across the way you are
  // heading ('wheel'), or a wave through the whole world ('wave'). It can travel on with you.
  halo(x, y, z, r0, r1, life, width, colour, power, lie = 'flat', vx = 0, vz = 0, yaw = 0, soft = 0) {
    let h = this.halos[0];
    for (const o of this.halos) {
      if (!o.live) { h = o; break; }
      if (o.age / o.life > h.age / h.life) h = o;
    }
    Object.assign(h, { live: true, x, y, z, age: 0, life, r0, r1, width, power, lie, colour, vx, vz, yaw, soft });
  }

  // A thread of light from each wingtip of a bird that is not the traveller (`pose` and `bird` are
  // its own, `time` its clock), laid from the simulation tick: a new point every `every` ticks, the
  // newest following the tip between them. The two threads hold no more than `keep` points between
  // them and none for longer than `life`, and are drawn no further back than `reach` metres however
  // fast it flies. A bird set down somewhere else starts new threads: the old ones are not drawn
  // across the sky to it.
  thread(pose, bird, time, dt, { strength, colour, life, reach, every, keep, width, far, heat }) {
    const most = Math.min(keep >> 1, THREAD);
    const lay = this.threadBeat++ % every === 0;
    this.threadLook = { colour, life, reach, width, far, heat };
    [-1, 1].forEach((side, i) => {
      const t = this.threads[i], head = t[0], p = this.bird.tipOf(pose, bird, time, side);
      const jumped = head && V.dist(p, head.p) > bird.speed * dt * 3 + 3;
      if (head && !lay && !jumped) return void Object.assign(head, { p, s: strength, age: 0 });
      // (`cut`: nothing joins this point to the one before it.)
      t.unshift({ p, s: strength, age: 0, cut: !head || jumped });
      if (t.length > most) t.length = most;
    });
  }

  // A ring of that light about a point, or with `disc` a hot point of it (`rays`: 0 a round glow,
  // 1 a star of rays). It stands across the direction `across`, or with none faces whoever is
  // looking; opens or closes from one radius to the other over its life; drifts. A ring's wave is
  // `band` of its radius broad to either side. With `sudden` it is there in full the tick it is
  // asked for and dies away from then; without, it comes up, gathers and is gone at its end.
  // `tag` says what it marks. One that is `through` goes on while the world is stopped (flare).
  // What comes back is the ring itself, for whoever must move it (its `n` is its own: a ring that
  // has made way for another has another's).
  ring(tag, at, across, drift, { from, to, life, band = 0.25, colour, power, heat, disc = false, rays = 0, sudden = false, through = false }) {
    let r = this.rings[0];
    for (const o of this.rings) {
      if (!o.live) { r = o; break; }
      if (o.age / o.life > r.age / r.life) r = o;
    }
    let u = null, v = null;
    if (across) {
      u = V.cross(across, [0, 1, 0]);
      u = V.len(u) > 1e-4 ? V.norm(u) : [1, 0, 0];
      v = V.norm(V.cross(u, across));
    }
    return Object.assign(r, { live: true, tag, n: ++this.ringsMade, at: [...at], drift: [...drift], u, v, age: 0, life, from, to, band, colour, power, heat, disc, rays, sudden, through });
  }

  // The world is held still on a blow (hunt/feel.js) and update() is not run. The light of the blow
  // alone goes on, where it is, so that the stop shows the contact and not a still picture.
  flare(dt) {
    for (const r of this.rings) {
      if (!r.live || !r.through) continue;
      r.age += dt;
      if (r.age > r.life) r.live = false;
    }
  }

  // Somebody else's light, one tick on.
  ownLight(dt) {
    for (const t of this.threads) {
      for (const q of t) q.age += dt;
      while (t.length && t[t.length - 1].age > this.threadLook.life) t.pop();
    }
    for (const r of this.rings) {
      if (!r.live) continue;
      r.age += dt;
      for (let c = 0; c < 3; c++) r.at[c] += r.drift[c] * dt;
      if (r.age > r.life) r.live = false;
    }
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
        feathers(16, 3.4, 0.9);
        sparks(18, GOLD, 3.2, 2.0, 0.09, 0.85, 3.0);
        break;
      case 'landing':
        thrown(30);
        feathers(14, 2.8, 0.3);
        sparks(18, GOLD, 2.8, 1.8, 0.085, 0.85, 3.0);
        break;
      case 'transform':
        feathers(18, 3.0, 0.6);
        sparks(22, GOLD, 3.0, 2.2, 0.095, 0.9, 3.2);
        break;
      case 'land':
        thrown(Math.round(6 + s * 18));
        break;
      case 'impact': {
        // What was hit, thrown on ahead in pieces. A tree goes in splinters and a cloud of its
        // leaves; anything that stood its ground gives dust, chips and a ring through the air.
        const [ix, iy, iz] = d.at || [x + fx * 2, y, z + fz * 2];
        const on = Math.min(d.speed, 60) * (d.through ? 0.8 : 0.25);
        const big = 0.6 + (d.size || 0.4);
        if (d.what === 'tree') {
          this.scatter(Math.round((26 + 40 * s) * big), LEAF, ix, iy + 2.6, iz, { spread: 6 + 6 * s, up: 3.5, cx: fx * on, cz: fz * on, size: 0.1, life: 2.2, colour: land.leaf, alpha: 0.95, drag: 1.1, fall: 2.6, radius: 2.4 });
          this.scatter(Math.round((14 + 26 * s) * big), DROP, ix, iy + 1.2, iz, { spread: 5 + 7 * s, up: 4.5, cx: fx * on, cz: fz * on, size: 0.06, vary: 1.3, life: 1.3, colour: [0.3, 0.2, 0.11], alpha: 1, drag: 0.5, fall: 13, radius: 0.6 });
          this.scatter(5, DUST, ix, iy + 1, iz, { spread: 3, up: 1.2, cx: fx * on * 0.5, cz: fz * on * 0.5, size: 0.7, life: 1.2, colour: [0.42, 0.34, 0.22], alpha: 0.3, drag: 1.8, fall: 0, grow: 2.4, radius: 0.8 });
        } else {
          this.scatter(Math.round(10 + 16 * s), DUST, ix, iy + 0.8, iz, { spread: 5 + 6 * s, up: 2, cx: fx * on, cz: fz * on, size: 0.8, life: 1.6, colour: d.what === 'beast' ? land.colour : GROUND_COLOUR.rock, alpha: 0.4, drag: 1.6, fall: 0.2, grow: 2.8, radius: 1.2 });
          this.scatter(Math.round(18 + 30 * s), DROP, ix, iy + 0.9, iz, { spread: 7 + 9 * s, up: 6, cx: fx * on, cz: fz * on, size: 0.055, vary: 1.2, life: 1.2, colour: [0.3, 0.28, 0.26], alpha: 1, drag: 0.5, fall: 14, radius: 0.8 });
          this.scatter(Math.round(8 + 22 * s), SPARK, ix, iy + 1, iz, { spread: 6 + 8 * s, up: 3, cx: fx * on, cz: fz * on, size: 0.09, vary: 0.9, life: 0.7, colour: GOLD, alpha: 1, drag: 0.6, fall: 4, glow: 3, radius: 0.6 });
        }
        if (!d.through || s > 0.5) this.halo(ix, iy + 1.1, iz, 0.6, 7 + 16 * s, 0.55, 0.5, PALE, 0.5 + 0.7 * s, d.through ? 'wheel' : 'flat', fx * on, fz * on, d.yaw);
        // Burning as it ran, it leaves its fire on what it struck.
        if (this.fire > 0.05) this.scatter(Math.round((14 + 30 * s) * this.fire), FLAME, ix, iy + 1, iz, { spread: 5 + 8 * s, up: 4, cx: fx * on, cz: fz * on, size: 0.3, vary: 0.8, life: 0.55, colour: kiln(this.heat), alpha: 0.9, drag: 0.6, fall: -1.2, grow: 0.6, glow: GLOW * 1.2, radius: 1 });
        break;
      }
      case 'surge': {
        // A doubling of the pace: a soft-edged ring stood across the way ahead, which the run
        // goes through as it opens. (It closes at the same pace however fast the run: stood
        // where the horse is, it was past the eye before it was seen.) And
        // a shaking loose of light. From the fourth, the speed of sound, the rings are cold.
        const n = Math.min(d.step || 1, 8), cold = n >= 4;
        const ring = cold ? BLUE : n >= 2 ? PALE : GOLD;
        this.halo(x + fx * 14, y + 1.1, z + fz * 14, 1.2, 9 + 5 * n, 0.8 + 0.08 * n, 1.8 + 0.4 * n, ring, 0.8 + 0.12 * n, 'wheel', fx * (d.speed - 40), fz * (d.speed - 40), d.yaw, 1);
        if (cold) this.halo(x, land.ground + 0.3, z, 2, 60 + 20 * n, 1.6, 1.6, PALE, 1.1, 'flat', fx * d.speed * 0.3, fz * d.speed * 0.3);
        // (It rides with the horse and is let go slowly: thrown on ahead, it hung in the sky.)
        this.scatter(18 + 8 * n, SPARK, x, y + 1, z, { spread: 4 + n, up: 1.6, cx: -fx * 5, cz: -fz * 5, size: 0.11, vary: 0.9, life: 1.1, colour: ring, alpha: 1, drag: 0.4, fall: -0.2, glow: 3.2, radius: 1.6, ride: 1 });
        // And a burst of the fire it runs in, blown out round it.
        if (this.fire > 0.1) this.scatter(Math.round((12 + 3 * n) * this.fire), FLAME, x + fx * 1.2, y + 0.9, z + fz * 1.2, { spread: 3 + 0.4 * n, up: 1.4, cx: -fx * 5, cz: -fz * 5, size: 0.2, vary: 0.8, life: 0.36, colour: kiln(this.heat), alpha: 0.9, drag: 0, fall: -1.2, grow: 0.3, glow: GLOW * 1.2, radius: 0.9, ride: 1 });
        thrown(10 + 4 * n);
        break;
      }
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
      case 'kick': {
        const kx = x + fx * 1.15, kz = z + fz * 1.15;
        this.scatter(10, DUST, kx, y + 0.25, kz, { spread: 2.6, up: 1.5, cx: fx * 2.4, cz: fz * 2.4, size: 0.34, life: 0.85, colour: land.colour, alpha: 0.5, drag: 2.0, fall: 0.3, grow: 2.4, radius: 0.55, flat: true });
        this.scatter(12, SPARK, kx, y + 0.75, kz, { spread: 3.4, up: 2.2, cx: fx * 3.8, cz: fz * 3.8, size: 0.075, vary: 0.8, life: 0.45, colour: GOLD, alpha: 1, drag: 1.1, fall: 2.5, glow: 2.8, radius: 0.55 });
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
    const B = this.bits, went = this.went;
    let live = 0;
    for (let o = 0; o < B.length; o += STRIDE) {
      const life = B[o + 7];
      if (life <= 0) continue;
      const age = (B[o + 6] += dt);
      if (age >= life) { B[o + 7] = 0; continue; }
      live++;
      if (age < 0) continue;
      // What rides goes where the traveller went this tick (not the tick it was thrown: it was
      // thrown from where they already were).
      const ride = B[o + 22];
      if (ride && age > dt * 1.5) { B[o] += went[0] * ride; B[o + 1] += went[1] * ride; B[o + 2] += went[2] * ride; }
      const slow = 1 - Math.min(B[o + 17] * dt, 0.5);
      if (ride) B[o + 22] = ride * slow;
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
    // On hooves the same ribbons stream from the flanks, once the pace is past any gallop.
    const run = flight.run || 0, running = flight.run !== undefined;
    this.trailWide = running ? 1.6 + 0.5 * run : 1;
    this.trailRun = running;
    // Well past a flat gallop the run takes fire: at the hooves first, then the tail and the
    // mane, with embers shaken loose behind. It burns gold, then white-hot, and past the
    // speed of sound blue-white.
    const fire = this.fire = running && this.juicy ? smoothstep(0.45, 2.4, run) : 0;
    const alight = this.alight = smoothstep(0, 0.06, fire);
    // Its flame is a hand wide when it first takes, and past full fire grows a little more
    // with every doubling of the pace.
    this.trailFire = alight * (0.4 + 0.6 * fire) * (1 + 0.22 * Math.max(0, run - 2.6));
    // White-hot by three quarters of the speed of sound, and blue as it goes through it.
    this.heat = running ? 0.5 * smoothstep(2.4, 3.6, run) + 0.5 * smoothstep(3.85, 4.2, run) : 0;
    // The flames are carried back at a pace the eye can follow, however fast the ground goes:
    // a fifth of a tongue's length in a thirtieth of a second. The pace draws the tongues
    // out longer instead, and so they go by faster too.
    this.stretch = 1 + 0.6 * Math.max(0, run - 1);
    this.streamed = (this.streamed + 9 * dt) % 2048;
    // The lie of the ground under the run, for its streaks of flame to lie along: flat, they
    // were buried on the uphill side of any slope it crossed. (In a leap there is none under
    // it.) Over water they are held clear of the waves.
    let clear = 0.32, foot = flight.feet, gx = 0, gz = 0;
    if (running) {
      const [x, , z] = flight.pos, h = this.land.heightAt(x, z);
      if (h < 0.2) { clear = 0.3; foot = Math.max(foot, 0); }
      else if (flight.feet - h < 0.3) { gx = this.land.heightAt(x + 1, z) - h; gz = this.land.heightAt(x, z + 1) - h; }
    }
    const went = this.went, was = this.wasAt || (this.wasAt = [...flight.pos]);
    for (let c = 0; c < 3; c++) { went[c] = flight.pos[c] - was[c]; was[c] = flight.pos[c]; }
    // (Set down somewhere else, it has not run there.)
    if (Math.hypot(went[0], went[1], went[2]) > flight.speed * dt * 3 + 1) went.fill(0);
    const rx = Math.cos(flight.yaw), rz = Math.sin(flight.yaw);
    [-1, 1].forEach((side, i) => {
      const t = this.trails[i];
      // Once alight the streaks start at the hooves that are lighting them, not the flanks.
      const ox = rx * side * (0.5 - 0.24 * alight) - rz * 0.7, oz = rz * side * (0.5 - 0.24 * alight) + rx * 0.7;
      if (running) t.unshift({ p: [flight.pos[0] + ox, flight.feet + 1.05 + (foot + clear + gx * ox + gz * oz - flight.feet - 1.05) * alight, flight.pos[2] + oz], g: [gx * alight, gz * alight], s: clamp(run * 1.3) * 0.5, age: 0 });
      else t.unshift({ p: this.bird.tip(pose, side), s: strength, age: 0 });
      if (t.length > TRAIL_POINTS) t.length = TRAIL_POINTS;
      for (const q of t) q.age += dt;
    });

    // A run throws the ground up behind it, or the water: more for every doubling of the
    // pace, and a great deal when it is pulled up hard.
    const tear = running && this.juicy ? Math.max(clamp(run * 0.45), (flight.skid || 0) * 1.2) : 0;
    if (tear > 0.03) {
      const r = this.fx, land = this.under(flight.pos[0], flight.pos[2]);
      const fx = Math.sin(flight.yaw), fz = -Math.cos(flight.yaw), v = flight.speed;
      const y = land.wet ? Math.max(flight.feet, 0) : flight.feet;
      const thrown = (flight.skid || 0) > 0.05;
      this.torn = (this.torn || 0) + tear * (land.wet ? 240 : 110 * (thrown ? 1 : 1 - 0.9 * fire)) * dt;
      while (this.torn >= 1) {
        this.torn -= 1;
        const side = (r() - 0.5) * 1.1, back = 0.4 + r() * 1.2, out = (r() - 0.5) * (3 + tear * 5), keep = 0.55 + r() * 0.35;
        // Pulled up hard it is thrown, and flies on past the horse. At a run it rides with the
        // horse for as much of the pace as it keeps: thrown, on a climb, it would be left in the hill.
        const on = thrown ? v * keep : 0, ride = thrown ? 0 : keep;
        const px = flight.pos[0] - fx * (back + on * dt) + rx * side, pz = flight.pos[2] - fz * (back + on * dt) + rz * side;
        if (land.wet) this.bit(DROP, px, y + 0.1, pz, fx * on + rx * out, 2 + r() * (4 + 5 * tear), fz * on + rz * out, 0.03 + r() * 0.04, 0.5 + r() * 0.6, [0.72, 0.8, 0.88], 0.85, 0.8, 12, 0, 0, 0, ride);
        else if (land.soft && r() < 0.3 * (1 - fire)) this.bit(LEAF, px, y + 0.2, pz, fx * on + rx * out, 1.5 + r() * 4, fz * on + rz * out, 0.06 + r() * 0.05, 1 + r(), land.leaf, 0.95, 1.2, 3, 0, 0, 0, ride);
        else this.bit(DUST, px, y + 0.25, pz, fx * on * 0.8 + rx * out * 0.4, 0.4 + r() * 1.2, fz * on * 0.8 + rz * out * 0.4, 0.3 + r() * 0.3, 0.7 + r() * 0.7, land.colour, land.wet ? 0.2 : 0.38 * (thrown ? 1 : 1 - 0.6 * fire), 2, -0.2, 2.6 + tear * 2, 0, 0, ride * 0.8);
      }
    }

    // The fire itself. All of it rides with the horse and only drifts back from it: left to
    // itself it would be behind the eye before it was seen, and on a climb inside the hill.
    if (fire > 0.01) {
      const r = this.fx, fx = Math.sin(flight.yaw), fz = -Math.cos(flight.yaw);
      const x = flight.pos[0], z = flight.pos[2], y = flight.feet;
      const big = 1 + 0.5 * this.heat + 0.1 * Math.max(0, run - 2.6);
      // Downhill the ground the fire drifts back over stands higher than the hooves do.
      const lift = Math.min(1, Math.max(0, -went[1] / Math.max(Math.hypot(went[0], went[2]), 0.05)));
      this.lit = (this.lit || 0) + fire * 150 * dt;
      while (this.lit >= 1) {
        this.lit -= 1;
        const fore = (r() < 0.5 ? 0.68 : -0.62) - r() * 0.4, side = (r() < 0.5 ? -0.26 : 0.26) + (r() - 0.5) * 0.2;
        // The first few are small and stay at the hooves; one alone, adrift, is a candle.
        const back = (2.5 + r() * 8) * (0.3 + 0.7 * fire), out = (r() - 0.5) * 1.6;
        const px = x + fx * fore + rx * side, pz = z + fz * fore + rz * side;
        // Stood on the ground it is lit on: its foot there, not half under it.
        const size = (0.09 + 0.06 * fire + r() * 0.14 + 0.07 * fire) * big;
        // (The hooves are the first to burn blue.)
        this.bit(FLAME, px, y + size * 0.85, pz, -fx * back + rx * out, 0.4 + r() * 1.4 + lift * back, -fz * back + rz * out, size, 0.2 + r() * 0.3, kiln(this.heat, r() ** 1.6), 0.95, 0, -1.2, 0.3, GLOW, 0, 1);
      }
      // Then the tail and the mane, streaming off behind: small, so that the horse is still
      // there to be seen from behind it.
      const blaze = smoothstep(0.45, 1, fire);
      this.ablaze = (this.ablaze || 0) + blaze * 100 * dt;
      while (this.ablaze >= 1) {
        this.ablaze -= 1;
        const mane = r() < 0.4, back = (mane ? 4 : 5) + r() * 8;
        const along = mane ? 0.35 + r() * 0.4 : -1.25 + r() * 0.25, high = mane ? 1.65 + r() * 0.3 : 1.2 + r() * 0.25;
        this.bit(FLAME, x + fx * along + rx * (r() - 0.5) * 0.16, y + high, z + fz * along + rz * (r() - 0.5) * 0.16,
          -fx * back + rx * (r() - 0.5), (mane ? 0.4 : -0.6) + r() * 1.4 + lift * back, -fz * back + rz * (r() - 0.5), ((mane ? 0.1 : 0.12) + r() * 0.1) * big, 0.14 + r() * 0.18, kiln(this.heat, r() ** 0.6), 0.9, 0, -0.8, 0.5, GLOW * 0.95, 0, 1);
      }
      this.shed = (this.shed || 0) + fire * 46 * dt;
      while (this.shed >= 1) {
        this.shed -= 1;
        const back = 6 + r() * 22;
        this.bit(SPARK, x + fx * (r() - 0.6) * 1.6 + rx * (r() - 0.5) * 0.8, y + 0.2 + r() * 1.4, z + fz * (r() - 0.6) * 1.6 + rz * (r() - 0.5) * 0.8,
          -fx * back + rx * (r() - 0.5) * 6, 0.5 + r() * 4.5 + lift * back, -fz * back + rz * (r() - 0.5) * 6, 0.04 + r() * 0.06, 0.45 + r() * 0.7, r() < 0.3 ? PALE : kiln(this.heat, r()), 1, 0, 3, 0, 3.2, 0, 1);
      }
    }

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
    // Shape-shift shimmer: sunlit feathers and warm ember sparks while appear < 1.
    this.shiftUpdated = false;
    if (this.juicy && flight.appear !== undefined && flight.appear < 0.995) {
      this.shiftUpdated = true;
      this.emitShapeShift(dt, flight.pos, flight.yaw, flight.speed, flight.appear);
    }
    // Standing takeoff windup: rising golden-white wing-gathering motes.
    this.windupUpdated = false;
    if (this.juicy && flight.windup > 0.001) {
      this.windupUpdated = true;
      this.emitWindup(dt, flight.pos, flight.yaw, flight.speed, flight.windup);
    }

    let n = 0;
    for (let i = 0; i < SPRAY_MAX; i++) {
      const q = this.parts[i];
      if (!q) continue;
      q.age += dt;
      if (q.age > q.life) {
        this.parts[i] = null;
        continue;
      }
      const drag = Math.exp(-dt * 1.9);
      q.v[0] *= drag;
      q.v[2] *= drag;
      q.v[1] = q.v[1] * drag - (q.grow ? 9 : 3.4) * dt;
      for (let k = 0; k < 3; k++) q.p[k] += q.v[k] * dt;
      const t = q.age / q.life;
      const o = n * 4;
      this.place[o] = q.p[0]; this.place[o + 1] = q.p[1]; this.place[o + 2] = q.p[2]; this.place[o + 3] = q.size * (1 + q.grow * t);
      this.tint[o] = q.color[0]; this.tint[o + 1] = q.color[1]; this.tint[o + 2] = q.color[2]; this.tint[o + 3] = (1 - t * t) * (q.grow ? 0.55 : 0.95) * Math.min(1, q.age * 14);
      n++;
    }
    this.live = n;

    if (this.juicy) this.stir(dt, pose, flight);
    else if (CUES.length || this.bitLive || this.shower.left > 0) this.hush();
    this.ownLight(dt);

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

  // On hooves a streak is laid out by distance, not by time: whatever the pace, the same few
  // strides of it lie behind the horse, however far apart the ticks left their points.
  lay(t, into) {
    let n = 0, i = 0, from = 0;
    const gap = (k) => Math.hypot(t[k + 1].p[0] - t[k].p[0], t[k + 1].p[1] - t[k].p[1], t[k + 1].p[2] - t[k].p[2]);
    if (t.length < 2) return 0;
    let seg = gap(0);
    for (; n < LAID; n++) {
      const d = 0.22 * n + 0.02 * n * n;          // closer together near the horse
      while (i + 2 < t.length && d > from + seg) { from += seg; i++; seg = gap(i); }
      if (d > from + seg) break;
      const k = seg > 1e-6 ? (d - from) / seg : 0, a = t[i], b = t[i + 1], q = into[n];
      for (let c = 0; c < 3; c++) q.p[c] = a.p[c] + (b.p[c] - a.p[c]) * k;
      q.s = a.s + (b.s - a.s) * k;
      const ag = a.g || ZERO, bg = b.g || ZERO;
      q.gx = ag[0] + (bg[0] - ag[0]) * k;
      q.gz = ag[1] + (bg[1] - ag[1]) * k;
      q.age = d / REACH;
      q.d = d;
    }
    return n;
  }

  buildRibbons(cam, flow = 0) {
    let v = 0;
    const run = this.trailRun, L = this.lag;
    const lasts = 0.55, wide = (1 + 1.2 * flow) * (this.trailWide || 1), soon = run ? 0.012 : 0.04 - 0.03 * flow, fall = 1.5 - 0.25 * flow;
    const { ribbonData: data, ribbonSide: sides, edge } = this;
    for (let side = 0; side < 2; side++) {
      const t = run ? this.laid[side] : this.trails[side];
      const n = run ? this.lay(this.trails[side], t) : t.length;
      // Both edges of the ribbon at every point, squared to the way the trail runs there.
      for (let i = 0; i < n; i++) {
        const q = t[i], from = t[Math.max(i - 1, 0)].p, to = t[Math.min(i + 1, n - 1)].p;
        const rx = q.p[0] + L[0] - cam[0], ry = q.p[1] + L[1] - cam[1], rz = q.p[2] + L[2] - cam[2];
        const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
        let ax = dy * rz - dz * ry, ay = dz * rx - dx * rz, az = dx * ry - dy * rx;
        // A streak of flame is widest a few strides back, and no wider after.
        const w = (run ? (0.02 + q.age * 0.2) * wide * (1 - this.alight) + this.trailFire * (0.42 + 0.5 * (1 - Math.exp(-q.d / 5))) : (0.018 + q.age * 0.2) * wide) / (Math.hypot(ax, ay, az) || 1);
        ax *= w; ay *= w; az *= w;
        // Air is turned to face the eye; flame lies along the ground it was lit on, as wide
        // from the side as from behind.
        if (run && this.alight > 0) {
          const span = Math.hypot(ax, ay, az), flat = Math.hypot(dx, dz) || 1, turn = (-dz * ax + dx * az < 0 ? -1 : 1) * span / flat;
          const gax = -dz * turn, gaz = dx * turn, k = this.alight;
          ax += (gax - ax) * k; ay += (q.gx * gax + q.gz * gaz - ay) * k; az += (gaz - az) * k;
        }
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
          sides[v * 3] = right ? 1 : -1;
          sides[v * 3 + 1] = run ? t[far ? i + 1 : i].d : 0;
          sides[v * 3 + 2] = side;
          v++;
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
      const rx = Math.cos(h.yaw), rz = Math.sin(h.yaw), L = this.lag;
      for (let i = 0; i <= SEG; i++) {
        const a = (i / SEG) * 6.28318531, cx = Math.cos(a), cz = Math.sin(a);
        for (let s = 0; s < 2; s++) {
          const rad = Math.max(0, radius + (s ? width * 0.45 : -width * 1.3)), k = (i * 2 + s) * 4;
          out[k] = h.x + L[0] + (wheel ? rx * cx : cx) * rad - cam[0];
          out[k + 1] = h.y + L[1] + (wheel ? cz * rad : 0) - cam[1];
          out[k + 2] = h.z + L[2] + (wheel ? rz * cx : cz) * rad - cam[2];
          out[k + 3] = power;
        }
      }
      this.haloMesh.update(0, out);
      this.programs.halo.use(frame, common, { uColor: h.colour, uSoft: h.soft });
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
      out[k + 12] = B[o + 3]; out[k + 13] = B[o + 4]; out[k + 14] = B[o + 5]; out[k + 15] = t;
      n++;
    }
    if (!n) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bitMesh.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, out, 0, n * INSTANCE);
    this.programs.bits.use(frame, common, { uLag: this.lag });
    gl.bindVertexArray(this.bitMesh.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
  }

  // Somebody else's light: the threads as ribbons turned to face the eye, then each ring or hot
  // point. `view.unlit` names a tag whose rings are left out (the judges ask, through the duel).
  drawOwn(frame, view, common) {
    const { gl } = this, cam = view.camera, eye = cam.pos, look = this.threadLook;
    const threads = this.threads.some((t) => t.length > 1), rings = this.rings.some((r) => r.live && r.tag !== view.unlit);
    if (!threads && !rings) return;
    const own = this.own ||= {
      program: program(gl, 'own-light', RIBBON_VS, OWN_FS),
      data: new Float32Array(THREAD * 2 * 6 * 4), side: new Float32Array(THREAD * 2 * 6), edge: new Float32Array(THREAD * 7),
    };
    own.mesh ||= mesh(gl, [{ loc: 0, data: own.data, size: 4, dynamic: true }, { loc: 1, data: own.side, size: 1, dynamic: true }]);
    // (A ring's own strip, like the world's, with how far round it each point is.)
    own.round ||= mesh(gl, [
      { loc: 0, data: this.haloData, size: 4, dynamic: true },
      { loc: 1, data: new Float32Array((SEG + 1) * 4).map((_, i) => (i % 2 ? (i >> 2) / SEG : i % 4 ? 1 : -1)), size: 2 },
    ]);
    // Dusk and night open the eye three and four times as wide as noon does. Left alone, the same
    // light would be a bar of fire across the dark.
    const dim = Math.min(1, 0.6 / (view.sky?.exposure || 0.6)) ** 1.8;
    if (threads) {
      const { data, side, edge } = own;
      let n = 0;
      for (const t of this.threads) {
        // Both edges at every point, squared to the way the thread runs there, as buildRibbons has it.
        let run = 0;
        for (let i = 0; i < t.length; i++) {
          const q = t[i], from = i > 0 && !t[i - 1].cut ? t[i - 1].p : q.p, to = i + 1 < t.length && !q.cut ? t[i + 1].p : q.p;
          const rx = q.p[0] - eye[0], ry = q.p[1] - eye[1], rz = q.p[2] - eye[2];
          const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
          let ax = dy * rz - dz * ry, ay = dz * rx - dx * rz, az = dx * ry - dy * rx;
          // As old as its age makes it, or as its place along the thread does: in a stoop the same
          // half second is a hundred metres, and a hundred metres of it is a line ruled on the sky.
          if (i) run += V.dist(q.p, t[i - 1].p);
          const old = Math.min(1, Math.max(q.age / look.life, run / look.reach));
          // Broader as it ages, and broader far off, where it would thin to less than a dot.
          const w = (look.width[0] + (look.width[1] - look.width[0]) * old + Math.hypot(rx, ry, rz) * look.far) / (Math.hypot(ax, ay, az) || 1);
          ax *= w; ay *= w; az *= w;
          const k = i * 7;
          edge[k] = rx - ax; edge[k + 1] = ry - ay; edge[k + 2] = rz - az;
          edge[k + 3] = rx + ax; edge[k + 4] = ry + ay; edge[k + 5] = rz + az;
          // It comes up out of the wingtip over a few ticks: between two of them the bird is
          // drawn a little behind where its newest point was left.
          edge[k + 6] = q.s * (1 - old) ** 2 * smoothstep(0, 0.025, q.age);
        }
        for (let i = 0; i + 1 < t.length; i++) {
          const a = i * 7, b = a + 7;
          if (t[i].cut || (edge[a + 6] < 0.004 && edge[b + 6] < 0.004)) continue;
          for (let c = 0; c < 6; c++) {
            const far = c === 2 || c === 3 || c === 5, right = c === 1 || c === 4 || c === 5;
            const at = (far ? b : a) + (right ? 3 : 0), o = n * 4;
            data[o] = edge[at]; data[o + 1] = edge[at + 1]; data[o + 2] = edge[at + 2]; data[o + 3] = edge[(far ? b : a) + 6];
            side[n++] = right ? 1 : -1;
          }
        }
      }
      if (n) {
        own.mesh.update(0, data);
        own.mesh.update(1, side);
        // (Faded out before the eye: a rival coming past from behind must not draw a bar across it.)
        own.program.use(frame, common, { uColor: look.colour, uKind: 0, uHeat: look.heat, uDim: dim, uNear: [4, 11], uTurn: [0, 0, 0] });
        own.mesh.draw(null, gl.TRIANGLES, n);
      }
    }
    const out = this.haloData;
    for (const r of this.rings) {
      if (!r.live || r.tag === view.unlit) continue;
      const t = r.age / r.life;
      const radius = r.from + (r.to - r.from) * (1 - (1 - t) ** 2.4);
      const power = r.power * (r.sudden ? (1 - t) ** 1.4 : smoothstep(0, 0.3, t) * (1 - smoothstep(0.8, 1, t)));
      const u = r.u || cam.right, v = r.v || cam.up;
      const inner = r.disc ? 0 : radius * Math.max(0, 1 - r.band), outer = r.disc ? radius : radius * (1 + r.band);
      for (let i = 0; i <= SEG; i++) {
        const a = (i / SEG) * 6.28318531, c = Math.cos(a), s = Math.sin(a);
        for (let e = 0; e < 2; e++) {
          const rad = e ? outer : inner, k = (i * 2 + e) * 4;
          for (let j = 0; j < 3; j++) out[k + j] = r.at[j] + (u[j] * c + v[j] * s) * rad - eye[j];
          out[k + 3] = power;
        }
      }
      own.round.update(0, out);
      // (A ring's arcs turn slowly as it goes, each ring's from a place of its own; a star's rays
      // are its own and stay where they were thrown.)
      const turn = r.disc ? [r.rays, r.n * 0.37, r.n * 7.3] : [1, r.n * 2.4 + r.age * 2.5, r.to < r.from ? -1 : 1];
      own.program.use(frame, common, { uColor: r.colour, uKind: r.disc ? 2 : 1, uHeat: r.heat, uDim: dim, uNear: [3, 9], uTurn: turn });
      own.round.draw(null, gl.TRIANGLE_STRIP, (SEG + 1) * 2);
    }
  }

  // Sunlit feathers & warm ember sparks swirling around the rider/horse during shape-shift.
  emitShapeShift(dt, pos, yaw, speed, appear) {
    if (dt <= 0) return;
    const intensity = clamp((1 - appear) * 1.6, 0.15, 1);
    this.shiftCarry += (38 + 52 * intensity) * dt;
    const r = this.fx;
    const fx = Math.sin(yaw || 0), fz = -Math.cos(yaw || 0);
    const carry = Math.min(speed || 0, 35) * 0.55;
    while (this.shiftCarry >= 1) {
      this.shiftCarry -= 1;
      const a = r() * 6.2831853, rad = 0.45 + r() * 1.15;
      const ox = Math.cos(a) * rad, oz = Math.sin(a) * rad, oy = (r() - 0.3) * 1.35;
      const swirlX = -Math.sin(a) * (1.2 + r() * 1.8) + fx * carry;
      const swirlZ = Math.cos(a) * (1.2 + r() * 1.8) + fz * carry;
      if (r() < 0.48) {
        // Sunlit ivory-gold feather drifting off the transforming silhouette.
        const col = r() < 0.55 ? [1.0, 0.92, 0.74] : [0.95, 0.95, 0.98];
        this.bit(FEATHER, pos[0] + ox, pos[1] + oy, pos[2] + oz, swirlX, 0.9 + r() * 1.9, swirlZ,
          0.075 + r() * 0.055, 0.95 + r() * 0.9, col, 0.95, 0.65, 1.3, 0, 0.22);
      } else {
        // Warm vermilion-gold ember spark rising from the cloak & hooves.
        const col = r() < 0.55 ? [1.0, 0.68, 0.24] : [1.0, 0.42, 0.16];
        this.bit(SPARK, pos[0] + ox * 0.85, pos[1] + oy, pos[2] + oz * 0.85, swirlX * 1.1, 1.5 + r() * 2.8, swirlZ * 1.1,
          0.065 + r() * 0.065, 0.55 + r() * 0.6, col, 1, 0.45, -0.35, 0, 3.4);
      }
    }
  }

  // Rising golden-white wing-gathering motes swirling upward around horse & rider during standing F windup.
  emitWindup(dt, pos, yaw, speed, windup) {
    const w = clamp(windup, 0, 1);
    const r = this.fx;
    const fx = Math.sin(yaw || 0), fz = -Math.cos(yaw || 0);
    const carry = Math.min(speed || 0, 20) * 0.4;
    if (!this.wasWindup) {
      this.wasWindup = true;
      // Immediate contracting ground halo & initial rising sparks so tick 0 gives clear feedback.
      this.halo(pos[0], pos[1] - 1.15, pos[2], 2.2, 0.55, 0.44, 0.30, [1.0, 0.92, 0.64], 0.52, 'flat', fx * carry, fz * carry);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * 6.2831853 + r() * 0.35, rad = 1.05 + r() * 0.65;
        const col = i % 2 ? [1.0, 0.96, 0.84] : [1.0, 0.82, 0.42];
        this.bit(SPARK, pos[0] + Math.cos(a) * rad, pos[1] - 0.95 + r() * 0.8, pos[2] + Math.sin(a) * rad,
          -Math.cos(a) * 0.7 - Math.sin(a) * 1.1 + fx * carry, 1.6 + r() * 2.2, -Math.sin(a) * 0.7 + Math.cos(a) * 1.1 + fz * carry,
          0.06 + r() * 0.055, 0.55 + r() * 0.45, col, 1, 0.35, -1.6, 0, 2.8);
      }
    }
    if (dt <= 0) return;
    this.windupCarry += (38 + 76 * w) * dt;
    while (this.windupCarry >= 1) {
      this.windupCarry -= 1;
      const a = this.time * (3.2 + 2.4 * w) + r() * 6.2831853;
      const rad = (1.55 - 0.85 * w) + (r() - 0.5) * 0.55;
      const ox = Math.cos(a) * rad, oz = Math.sin(a) * rad;
      const oy = -0.95 + r() * (1.25 + 0.65 * w);
      const inward = 0.45 + 0.85 * w;
      const swirl = 1.0 + 1.45 * w;
      const vx = -Math.cos(a) * inward - Math.sin(a) * swirl + fx * carry;
      const vz = -Math.sin(a) * inward + Math.cos(a) * swirl + fz * carry;
      const vy = 1.55 + (1.7 + 2.4 * w) * r();
      if (w > 0.25 && r() < 0.18) {
        const col = r() < 0.6 ? [1.0, 0.96, 0.84] : [1.0, 0.88, 0.58];
        this.bit(FEATHER, pos[0] + ox, pos[1] + oy, pos[2] + oz, vx * 0.8, vy * 0.85, vz * 0.8,
          0.065 + r() * 0.045, 0.75 + r() * 0.55, col, 0.92, 0.55, -0.45, 0, 0.35);
      } else {
        const col = r() < 0.55 ? [1.0, 0.97, 0.86] : r() < 0.85 ? [1.0, 0.84, 0.44] : PALE;
        this.bit(SPARK, pos[0] + ox, pos[1] + oy, pos[2] + oz, vx, vy, vz,
          0.055 + r() * 0.065, 0.5 + r() * 0.45, col, 1, 0.35, -1.7, 0, 2.6 + 1.4 * w);
      }
    }
  }

  // Crisp silver-gold aerial strike swing arc ring + talon sparks when player swings in Air-Fight.
  checkPlayerSwing(view) {
    const swing = view.playerSwing ?? view.duel?.playerSwing ?? 0;
    if (swing > 0.05 && (this.lastPlayerSwing <= 0.05 || swing > this.lastPlayerSwing + 0.35) && view.pose) {
      const pose = view.pose;
      const face = pose.quat
        ? Q.rotate(pose.quat, [0, 0, -1])
        : [Math.sin(pose.yaw) * Math.cos(pose.pitch || 0), Math.sin(pose.pitch || 0), -Math.cos(pose.yaw) * Math.cos(pose.pitch || 0)];
      const at = V.mad(pose.pos, face, 2.3);
      const vel = V.scale(face, (view.bird?.speed || 42) * 0.92);
      // Outer silver-gold slashing arc ring + tight inner white-silver crescent.
      this.ring('playerSwing', at, face, vel, { from: 1.4, to: 6.2, life: 0.24, band: 0.26, colour: [1.0, 0.88, 0.56], power: 1.65, heat: 2.35, sudden: true });
      this.ring('playerSwing', at, face, vel, { from: 0.95, to: 4.4, life: 0.19, band: 0.18, colour: [0.92, 0.96, 1.0], power: 1.2, heat: 1.9, sudden: true });
      if (this.juicy) {
        this.scatter(14, SPARK, at[0], at[1] - 0.2, at[2], { spread: 5.5, up: 1.4, cx: vel[0], cz: vel[2], size: 0.095, vary: 0.7, life: 0.36, colour: [1.0, 0.90, 0.62], alpha: 1, drag: 0.5, fall: 0, glow: 3.4, radius: 1.4 });
      }
    }
    this.lastPlayerSwing = swing;
  }

  // Sky-legible ecological VFX: billowing dust plumes over stampeding herds (visible from 1.5 km up)
  // and 3D spray flecks over nearby dolphin frenzies.
  emitEcoVfx(view) {
    const eco = view.ecoVfx ?? view.life?.ecoVfx;
    if (!eco || !this.juicy) return;
    const now = view.time ?? this.time;
    const dt = this.lastEcoTime === null ? 0.05 : clamp(now - this.lastEcoTime, 0, 0.12);
    this.lastEcoTime = now;
    if (dt <= 0) return;
    this.ecoCarry += dt;
    if (this.ecoCarry < 0.085) return;
    const step = this.ecoCarry;
    this.ecoCarry = 0;
    const cam = view.camera.pos, r = this.fx;
    if (eco.dust?.length) {
      const cap = Math.min(eco.dust.length, 16);
      for (let i = 0; i < cap; i++) {
        const d = eco.dust[i];
        if (!d || !(d.strength > 0.04)) continue;
        const dx = d.x - cam[0], dz = d.z - cam[2];
        if (dx * dx + dz * dz > 2400 * 2400) continue;
        const s = clamp(d.strength);
        const puffs = Math.max(1, Math.round(step * (6 + 10 * s)));
        const baseCol = this.under(d.x, d.z).colour;
        const col = [baseCol[0] * 0.55 + 0.34, baseCol[1] * 0.55 + 0.28, baseCol[2] * 0.55 + 0.18];
        for (let k = 0; k < puffs; k++) {
          const a = r() * 6.2831853, rad = (2 + r() * 9) * (0.6 + 0.7 * s);
          this.bit(DUST, d.x + Math.cos(a) * rad, (d.y ?? this.land.surfaceAt(d.x, d.z)) + 1.2 + r() * 2.5, d.z + Math.sin(a) * rad,
            1.6 + (r() - 0.5) * 2.8, 1.4 + r() * 2.4 * s, 1.1 + (r() - 0.5) * 2.8,
            (2.8 + s * 4.8) * (0.75 + 0.5 * r()), 2.6 + r() * 1.9, col,
            clamp(0.18 + 0.22 * s, 0.14, 0.40), 0.55, -0.35, 2.5, 0);
        }
      }
    }
    if (eco.foam?.length) {
      const cap = Math.min(eco.foam.length, 10);
      for (let i = 0; i < cap; i++) {
        const f = eco.foam[i];
        if (!f || !(f.strength > 0.05)) continue;
        const dx = f.x - cam[0], dz = f.z - cam[2];
        if (dx * dx + dz * dz > 950 * 950) continue;
        const s = clamp(f.strength);
        const drops = Math.max(1, Math.round(step * (10 + 18 * s)));
        for (let k = 0; k < drops; k++) {
          const a = r() * 6.2831853, rad = r() * (f.radius || 12) * 0.75;
          this.bit(DROP, f.x + Math.cos(a) * rad, 0.25, f.z + Math.sin(a) * rad,
            Math.cos(a) * (1.2 + r() * 3.2), 2.4 + r() * 4.8 * s, Math.sin(a) * (1.2 + r() * 3.2),
            0.09 + r() * 0.14, 0.8 + r() * 0.7, [0.84, 0.91, 0.97], 0.82, 0.5, 9.5, 0.5, 0);
        }
      }
    }
  }

  draw(frame, view, distTex) {
    const { gl, programs } = this;
    const common = { uSceneDist: distTex };
    const flow = this.juicy ? view.flow ?? 0 : 0;
    // Fallback shape-shift emitter when appear < 1 arrives on view.mount rather than flight.
    if (this.juicy && !this.shiftUpdated && view.mount && (view.mount.appear ?? 1) < 0.995) {
      const now = view.time ?? this.time;
      const dt = this.lastShiftTime === null ? 1 / 60 : clamp(now - this.lastShiftTime, 0, 0.1);
      this.lastShiftTime = now;
      const m = view.mount;
      this.emitShapeShift(dt, [m.x, m.y + 1.25, m.z], m.heading, m.speed, m.appear);
    } else if (!view.mount || (view.mount.appear ?? 1) >= 0.995) {
      this.lastShiftTime = null;
    }
    // Fallback wing-gathering windup emitter when windup arrives on view.mount or view.bird.
    const windup = view.mount?.windup ?? view.bird?.windup ?? 0;
    if (this.juicy && !this.windupUpdated && windup > 0.001) {
      const now = view.time ?? this.time;
      const dt = this.lastWindupTime === null ? 1 / 60 : clamp(now - this.lastWindupTime, 0, 0.1);
      this.lastWindupTime = now;
      const m = view.mount;
      const pos = m ? [m.x, m.y + 1.35, m.z] : view.bird?.pos;
      if (pos) this.emitWindup(dt, pos, m?.heading ?? view.bird?.heading ?? 0, m?.speed ?? view.bird?.speed ?? 0, windup);
    } else if (!(windup > 0.001)) {
      this.lastWindupTime = null;
      this.wasWindup = false;
    }
    // Crisp hoof-dust & spark strike burst on rear-kick onset.
    const kicking = Boolean(view.mount?.rearKick || view.mount?.anim === 'kick');
    if (this.juicy && kicking && !this.wasRearKick && view.mount) {
      const m = view.mount;
      const fx = Math.sin(m.heading || 0), fz = -Math.cos(m.heading || 0);
      const land = this.under(m.x, m.z);
      const kx = m.x + fx * 1.1, kz = m.z + fz * 1.1;
      this.scatter(8, DUST, kx, m.y + 0.25, kz, { spread: 2.4, up: 1.4, cx: fx * 2.2, cz: fz * 2.2, size: 0.32, life: 0.8, colour: land.colour, alpha: 0.48, drag: 2.0, fall: 0.3, grow: 2.2, radius: 0.5, flat: true });
      this.scatter(10, SPARK, kx, m.y + 0.85, kz, { spread: 3.2, up: 2.0, cx: fx * 3.5, cz: fz * 3.5, size: 0.07, vary: 0.8, life: 0.42, colour: GOLD, alpha: 1, drag: 1.1, fall: 2.4, glow: 2.6, radius: 0.5 });
    }
    this.wasRearKick = kicking;
    this.checkPlayerSwing(view);
    this.emitEcoVfx(view);
    // The horse is drawn between two ticks and these things were left at the later one. At a
    // run that gap is metres, so all of it is drawn back by as much, to stay with the horse.
    const hero = view.hideBird && view.playerPos && view.pose ? view.pose.pos : null;
    this.lag = hero ? [hero[0] - view.playerPos[0], hero[1] - 1.4 - view.playerPos[1], hero[2] - view.playerPos[2]] : ZERO;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if ((!view.hideBird || view.bird.run > 0.02) && (view.photoMode || view.camera.mode !== 'eyes')) {
      const n = this.buildRibbons(view.camera.pos, flow);
      if (n) {
        // The horse's run right under the eye: its ribbons are let much nearer than the bird's.
        programs.ribbon.use(frame, common, { uWarm: flow, uNear: view.hideBird ? [1.6, 4.5] : [7, 13 + flow], uFire: view.hideBird ? this.fire : 0, uHeat: this.heat, uGlow: GLOW, uStream: this.streamed, uStretch: this.stretch });
        this.ribbon.draw(null, gl.TRIANGLES, n);
      }
    }
    if (this.live > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.sprayMesh.placeBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.place, 0, this.live * 4);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.sprayMesh.tintBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.tint, 0, this.live * 4);
      programs.spray.use(frame, common, { uClean: this.juicy ? 1 : 0, uClose: this.juicy && view.hideBird ? 1 : 0 });
      gl.bindVertexArray(this.sprayMesh.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.live);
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
    // On hooves the ground is close and the air shows sooner: from a little past a flat gallop.
    // (Then the bent lens draws its own, and these thin ones would break into beads in it.)
    const streak = smoothstep(walking ? 26 : 72, walking ? 80 : 150, view.bird.speed) * (walking ? 1 - 0.85 * this.fire : 1) + (view.bird.boost > 0 ? 0.7 : 0) + (view.insideCloud || 0) * 1.5 + tail;
    if (streak > 0.02) {
      const b = view.pose;
      const along = [Math.sin(b.yaw) * Math.cos(b.pitch), Math.sin(b.pitch), -Math.cos(b.yaw) * Math.cos(b.pitch)];
      programs.streak.use(frame, common, { uFlow: along, uLength: (0.5 + Math.min(view.bird.speed, 190) * 0.021) * (walking ? 1 + flow * 1.4 : 1), uAmount: clamp(streak), uWarm: Math.max(flow * 0.7, walking ? this.fire * 0.8 : 0) });
      gl.bindVertexArray(this.empty);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 190 + Math.round(flow * 90) + Math.round(Math.min(view.bird.run || 0, 5) * 40));
    }
    if (this.juicy) {
      this.drawHalos(frame, view, common);
      if (this.bitLive) this.drawBits(frame, common);
    }
    this.drawOwn(frame, view, common);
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

function sprayInstances(gl, placeBytes, tintBytes) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const placeBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, placeBuf);
  gl.bufferData(gl.ARRAY_BUFFER, placeBytes, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(0, 1);
  const tintBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, tintBuf);
  gl.bufferData(gl.ARRAY_BUFFER, tintBytes, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.bindVertexArray(null);
  return { vao, placeBuf, tintBuf };
}
