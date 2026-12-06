// The shaders of the signs (src/render/signs.js): birds, light, leaves, water and stars. All
// motion is worked out from the frame's time, so a still moment always draws the same.
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';
import { BREEZE } from '../world/gust.js';

// For vertex shaders: the land underfoot, and a size that never falls below a few pixels.
const VERT = `
${COMMON}
${BIOME_GLSL}
${WORLD_GLSL}
${PROJECT_GLSL}
uniform vec3 uCamPos, uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan;
uniform float uTime;
uniform vec3 uBase;        // the sign's own point, in the world
uniform float uAmount, uKey, uNight;
const vec2 BREEZE = vec2(${BREEZE[0]}, ${BREEZE[1]});
out vec3 vRel;
out vec2 vUv;
out vec4 vTint;            // colour, opacity
out vec2 vLook;            // how much it shines of itself, and its shape
vec2 corner() {
  const vec2 c[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
  return c[gl_VertexID % 6];
}
vec4 chance(int i, uint salt) { return hash42(ivec2(i, int(uKey * 9973.0)), salt); }
// One pixel of a picture 540 lines tall, in metres at distance d.
float pixelAt(float d) { return d * uTan.y / 270.0; }
float groundAt(vec2 p) { return max(terrainAt(p, finestLod(p)).x, 0.0); }
// A flat thing turned to the eye. Far off it keeps a smallest size and grows fainter instead.
void billboard(vec3 world, float size, float least, float spin, float stretch) {
  vec3 rel = world - uCamPos;
  float d = length(rel);
  float want = max(size, pixelAt(d) * least);
  vec2 c = corner();
  vec2 q = vec2(c.x, c.y * stretch);
  q = vec2(cos(spin) * q.x - sin(spin) * q.y, sin(spin) * q.x + cos(spin) * q.y);
  vRel = rel + (uCamRight * q.x + uCamUp * q.y) * want;
  vUv = c;
  // Grows fainter when it is too small to be seen, and gives way before it is against the eye.
  vTint.a *= mix(0.6, 1.0, clamp(size / want, 0.0, 1.0)) * smoothstep(size * 3.0 + 1.0, size * 9.0 + 5.0, d);
  gl_Position = vTint.a > 0.004 ? project(vRel) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

// For fragment shaders: hidden behind land, lit like everything else, or shining at a strength
// that holds from noon to midnight.
export const FRAG = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
uniform sampler2D uSceneDist;
uniform float uNight, uExposure, uTime;
void hideBehind(vec3 rel) {
  if (length(rel) > abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r)) discard;
}
vec3 airborne(vec3 albedo, vec3 view, float y) {
  float back = pow(max(dot(view, uSunDir), 0.0), 6.0);
  return albedo * (sunLight(y) * (0.55 + back * 1.6) + skyLight(vec3(0.0, 1.0, 0.0)) * 1.1 + uMoonLight) / PI;
}
// A colour as it should come out of the picture, whatever the exposure.
vec3 shine(vec3 c, float k) { return c * k / (uExposure * 0.92 + 0.08); }`;

// Soft round things and leaves, many at once. Premultiplied: shine adds, matter covers.
export const PUFF_FS = `
${FRAG}
in vec3 vRel;
in vec2 vUv;
in vec4 vTint;
in vec2 vLook;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float r = length(vUv);
  float shape;
  float mistEdge = 0.0;
  if (vLook.y > 1.5) {
    // A bead of light: firm enough to hold its colour when it is only a few pixels.
    shape = smoothstep(1.0, 0.26, r);
  } else if (vLook.y > 0.5) {
    // A leaf: pointed at both ends, with a rib.
    float across = abs(vUv.x), along = abs(vUv.y);
    shape = smoothstep(0.08, -0.12, across - (1.0 - along * along) * 0.78) * (0.85 + 0.15 * smoothstep(0.0, 0.16, across));
  } else {
    // Sculpted drifting vapor and sea-spray curls, never a plain circular smudge.
    vec2 w = vUv * 2.1 + vec2(uTime * 0.18, -uTime * 0.34);
    float curl = gnoise(w + gnoise(w * 1.9 + 5.3) * 0.75);
    float fine = gnoise(vUv * 4.4 - vec2(0.0, uTime * 0.7));
    float radial = max(exp(-r * r * 3.8) - 0.04, 0.0);
    float wisp = clamp(0.56 + curl * 0.42 + fine * 0.22, 0.0, 1.25);
    shape = radial * wisp;
    mistEdge = smoothstep(0.18, 0.72, r) * (1.0 - smoothstep(0.72, 1.0, r)) * max(curl + 0.5, 0.0);
  }
  float a = clamp(shape, 0.0, 1.0) * vTint.a;
  if (a < 0.006) discard;
  vec3 view = normalize(vRel);
  float back = pow(max(dot(view, uSunDir), 0.0), 5.0);
  vec3 matter = airborne(vTint.rgb, view, uCamPos.y + vRel.y) * (1.0 - 0.42 * uNight) + shine(vTint.rgb, 0.04);
  if (vLook.y <= 0.5) {
    // Sunlit silver-lining and faint prismatic mist glint on backlit vapor and sea spray.
    vec3 rimTint = mix(vec3(1.0, 0.96, 0.88), vec3(0.95, 0.98, 1.0), clamp(vUv.y * 0.5 + 0.5, 0.0, 1.0));
    matter += sunLight(uCamPos.y + vRel.y) * rimTint * (0.14 + 0.85 * back) * (0.28 + mistEdge * 1.1) * (1.0 - uNight) / PI;
  }
  vec3 light = shine(vTint.rgb, vLook.x * (0.76 + 0.28 * uNight));
  float glow = clamp(vLook.x, 0.0, 1.0);
  // By day a light must cover what is behind it, or it is lost against bright land and sky.
  float cover = mix(vLook.y <= 0.5 ? 0.76 : 1.0, 0.94 * (1.0 - uNight), glow);
  vec3 col = mix(matter, light, glow);
  // Beads burn brighter by day, with a pale heart, or they read as grit.
  if (vLook.y > 1.5) col = col * (1.0 + 0.95 * (1.0 - uNight)) + shine(vec3(1.0, 0.96, 0.84), 0.58 * (1.0 - uNight)) * exp(-r * r * 9.0);
  oColor = vec4(col * a, a * cover);
}`;

// Gold motes rising from the ring of a hill carving.
export const RING_VS = `
${VERT}
uniform float uRadius;
void main() {
  int i = gl_InstanceID;
  vec4 h = chance(i, 11u);
  float phase = fract(uTime / 14.0 + h.x);
  float a = (float(i) / 190.0 + h.y * 0.006) * TAU + uTime * 0.035;
  vec2 p = uBase.xz + vec2(cos(a), sin(a)) * uRadius * (0.95 + 0.1 * h.z);
  float low = groundAt(p) + 2.0;
  // Seen from far the ring climbs higher and each mote holds more of the eye, or it is lost.
  float far = smoothstep(350.0, 1300.0, length(vec3(p.x, low, p.y) - uCamPos));
  float y = low + phase * phase * (95.0 + 55.0 * far) + phase * 24.0;
  float a_ = pow(max(sin(phase * PI), 0.0), 0.5) * (1.0 - 0.62 * phase);
  vTint = vec4(1.0, mix(0.58, 0.7, uNight), mix(0.04, 0.2, uNight), uAmount * a_);
  vLook = vec2(0.92, 2.0);
  billboard(vec3(p.x, y, p.y), 1.2 + h.w * 1.2, 1.8 + h.w * 0.8 - 0.4 * uNight + 0.7 * far, 0.0, 1.0);
}`;

// A Breath: leaves and petals going up in a slow spiral, and a few wheeling at its foot.
export const BREATH_VS = `
${VERT}
uniform vec3 uColourA, uColourB;
void main() {
  int i = gl_InstanceID;
  vec4 h = chance(i, 23u), g = chance(i, 29u);
  bool low = i < 70;
  float t = fract(uTime * 0.036 * (0.8 + 0.4 * h.w) + h.x);
  float y, radius, a;
  if (low) {
    t = fract(uTime * 0.09 * (0.7 + 0.6 * h.w) + h.x);
    radius = 9.0 + 26.0 * h.y;
    a = h.z * TAU + uTime * (0.9 - 0.35 * h.y);
    y = 1.0 + t * 26.0 + sin(uTime * 2.0 + h.w * 20.0) * 1.2;
  } else {
    y = t * 330.0 + 6.0 + (g.z - 0.5) * 22.0;
    radius = (8.0 + 46.0 * t) * (0.35 + 1.0 * h.y) + sin(t * 13.0 + uTime + g.x * 4.0) * 5.0;
    // Thickest along one loose, ragged twist, so that far off it still reads as turning.
    float loose = h.z - 0.5;
    a = loose * abs(loose) * 14.0 + t * 8.5 + uTime * 0.55 + sin(t * 21.0) * 0.6;
  }
  vec3 p = uBase + vec3(cos(a) * radius, y, sin(a) * radius);
  p.xz += BREEZE * t * t * (low ? 0.0 : 34.0);
  if (low) p.y = groundAt(p.xz) + y;
  float a_ = smoothstep(0.0, 0.07, t) * (1.0 - smoothstep(0.7, 1.0, t));
  float far = smoothstep(600.0, 3000.0, length(p - uCamPos));
  // The wheel at its foot is for whoever is nearly in it; from off it would only be a blot.
  if (low) a_ *= 1.0 - smoothstep(220.0, 700.0, length(p - uCamPos));
  vTint = vec4(mix(mix(uColourA, uColourB, g.x), vec3(0.86, 0.9, 0.96), far * 0.35), uAmount * a_ * (0.97 - 0.3 * far));
  vLook = vec2(0.14 - 0.07 * uNight, 1.0);
  float flip = 0.25 + 0.75 * abs(sin(uTime * (2.0 + g.y * 3.0) + g.z * 20.0));
  billboard(p, 0.45 + g.w * 0.65, 0.65 + g.w * 0.5, uTime * (1.0 + h.w * 2.0) + h.x * 30.0, 0.55 + 0.8 * flip);
}`;

// The far-off reading of a column: a few broad, faint wisps of the same colours.
export const HAZE_VS = `
${VERT}
uniform vec3 uColourA, uColourB;
uniform float uTall, uWide;
void main() {
  int i = gl_InstanceID;
  vec4 h = chance(i, 31u);
  float t = fract(uTime * 0.014 + (float(i) + h.x * 0.9) / 14.0);
  float a = t * 8.0 + uTime * 0.2 + h.y * 3.0;
  vec3 p = uBase + vec3(cos(a) * (6.0 + 20.0 * t), t * uTall + 12.0, sin(a) * (6.0 + 20.0 * t));
  p.xz += BREEZE * t * t * 30.0;
  vTint = vec4(mix(uColourA, uColourB, h.z), uAmount * sin(t * PI) * 0.105);
  vLook = vec2(0.24, 0.0);
  billboard(p, uWide * (0.65 + t * 0.85), 2.1, 0.0, 1.75);
}`;

// A Spout: a sleek pressurized geyser jet of sunlit sea spray and delicate drifting mist.
export const SPOUT_VS = `
${VERT}
uniform float uLevel;
void main() {
  int i = gl_InstanceID;
  vec4 h = chance(i, 37u), g = chance(i, 41u);
  vec3 p;
  float size, least, a, stretch = 1.0;
  if (i < 164) {
    // The jet: fine ballistic spray arcs thrown up and curling outward in the breeze.
    float t = fract(uTime / 2.4 + h.x);
    float power = 56.0 + 28.0 * h.y;
    float s = t * 3.3;
    float y = power * s - 13.5 * s * s;
    float spread = (0.55 + 4.4 * h.w * h.w) * s;
    vec2 out_ = vec2(cos(h.z * TAU), sin(h.z * TAU)) * spread;
    p = uBase + vec3(out_.x, max(y, 0.0) * (0.32 + 0.68 * uLevel) + 0.8, out_.y) + vec3(BREEZE.x, 0.0, BREEZE.y) * s * s * 2.2;
    a = (0.28 + 0.72 * uLevel) * smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.55, 1.0, t)) * 0.72;
    size = 0.65 + 2.1 * t + g.x * 0.9;
    least = 1.25;
    stretch = 1.85 - 0.85 * smoothstep(0.15, 0.7, t);
  } else {
    // Airy sea-mist veil rising gently and thinning into the sky.
    float t = fract(uTime * 0.052 + h.x);
    float y = 6.0 + t * 145.0;
    p = uBase + vec3((h.y - 0.5) * (4.0 + 22.0 * t), y, (h.z - 0.5) * (4.0 + 22.0 * t)) + vec3(BREEZE.x, 0.0, BREEZE.y) * t * t * 52.0;
    a = smoothstep(0.0, 0.14, t) * (1.0 - t) * (1.0 - t * 0.5) * (0.24 + 0.30 * uLevel);
    size = 2.2 + 7.8 * t + g.x * 2.2;
    least = 1.9;
    stretch = 1.35;
  }
  // White sea-foam collar pulsing around its mouth.
  if (i >= 232) {
    float r = 3.5 + 16.0 * fract(uTime * 0.24 + h.x);
    p = uBase + vec3(cos(h.z * TAU) * r, 0.65, sin(h.z * TAU) * r);
    a = 0.52 * (1.0 - r / 19.5);
    size = 1.45;
    least = 1.0;
    stretch = 0.65;
  }
  vTint = vec4(0.95, 0.98, 1.0, uAmount * a);
  vLook = vec2(0.14, 0.0);
  billboard(p, size, least, (h.w - 0.5) * 0.4, stretch);
}`;

// The Choir's motes: soft blue lights rising from each stone, the note going round the ring.
export const CHOIR_VS = `
${VERT}
uniform float uRung;       // seconds since it was last rung
void main() {
  int i = gl_InstanceID;
  vec4 h = chance(i, 43u);
  int k = i % 7;
  float a = float(k) / 7.0 * TAU;
  vec2 at = uBase.xz + vec2(cos(a), sin(a)) * 16.0;
  float phase = fract(uTime / 9.0 + h.x);
  float wave = pow(0.5 + 0.5 * cos(uTime * 1.5 - float(k) * TAU / 7.0), 4.0);
  float since = uRung - float(k) * 0.16;
  float rung = since > 0.0 ? exp(-since * 1.1) : 0.0;
  float y = groundAt(at) + 2.4 + phase * phase * (50.0 + 30.0 * rung + 34.0 * h.w) + phase * 16.0;
  vec2 sway = vec2(sin(uTime * 0.7 + h.y * 20.0), cos(uTime * 0.6 + h.z * 20.0)) * (0.6 + 5.0 * phase);
  vec3 tone = mix(vec3(0.12, 0.38, 1.0), vec3(0.36, 0.62, 1.0), uNight);
  vTint = vec4(mix(tone, vec3(0.62, 0.82, 1.0), wave * 0.5), uAmount * sin(phase * PI) * (1.0 - 0.55 * phase) * (0.85 + 0.45 * wave + rung));
  vLook = vec2(0.9 + rung * 0.8, 2.0);
  billboard(vec3(at.x + sway.x, y, at.y + sway.y), 1.0 + 0.9 * h.w + rung, 1.6 + 0.7 * wave - 0.3 * uNight, 0.0, 1.0);
}`;

// Sparks circling a wandering light.
export const SPARK_VS = `
${VERT}
uniform vec3 uColour;
uniform float uWide;
uniform int uRising;
void main() {
  int i = gl_InstanceID;
  vec4 h = chance(i, 47u);
  float t = uTime * (0.7 + h.x * 1.6) + h.y * TAU;
  float r = uWide * (0.35 + h.z);
  vec3 p = uBase + vec3(cos(t) * r, sin(t * 1.7 + h.w * 9.0) * r * 0.7, sin(t) * r * (h.w > 0.5 ? 1.0 : -1.0));
  float k = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * 3.0 + h.w * 40.0), 2.0);
  float least = 0.9, size = 0.16 + 0.22 * h.w;
  if (i < uRising) {
    float up = fract(uTime * 0.07 + float(i) / float(uRising) + h.x * 0.05);
    p = uBase + vec3(sin(up * 9.0 + uTime * 0.8) * (1.0 + 5.0 * up), 3.0 + up * 52.0, cos(up * 7.0 + uTime * 0.6) * (1.0 + 5.0 * up));
    k = (1.0 - up) * 0.95;
    least = 1.7 - up * 0.6;
    size = 0.5;
  }
  vTint = vec4(uColour, uAmount * k);
  vLook = vec2(1.18, 2.0);
  billboard(p, size, least, 0.0, 1.0);
}`;

// The thread behind the light: one living streamer, a few fine strands plaiting in a soft
// breath of light that runs toward its head. Where a note waits it swells.
export const STREAM_VS = `
${VERT}
uniform vec4 uPts[96];     // world position, strength (above 1: a note waiting there)
uniform int uCount;
uniform float uSpacing;    // metres between points
uniform vec3 uColour;
out float vAlong;
void main() {
  int i = gl_VertexID / 6 + (corner().x > 0.0 ? 1 : 0);
  float across = corner().y;
  vec4 q = uPts[i];
  vec3 along = uPts[min(i + 1, uCount - 1)].xyz - uPts[max(i - 1, 0)].xyz;
  vec3 rel = q.xyz - uCamPos;
  float d = length(rel);
  vec3 side = normalize(cross(along, rel) + vec3(0.0, 1e-3, 0.0));
  float knot = max(q.w - 1.0, 0.0);
  float k = float(i) / float(max(uCount - 1, 1));
  // It swells and thins along its length, as smoke does.
  float swell = 0.65 + 0.7 * pow(0.5 + 0.5 * sin(float(i) * uSpacing * 0.083 + uTime * 2.6), 2.0);
  float width = (3.8 + 2.8 * sin(min(k * 3.0, 1.0) * 1.5708) - 4.4 * k * k) * swell * (1.0 + 0.8 * knot);
  float drawn = max(width, pixelAt(d) * 5.0 * (1.0 - 0.55 * k));
  vRel = rel + side * across * drawn;
  vUv = vec2(k, across);
  vAlong = float(i) * uSpacing;
  // Gone before it can loom: the way is read ahead, not around your head.
  vTint = vec4(uColour, uAmount * clamp(q.w, 0.0, 1.0) * smoothstep(26.0, 105.0, d) * mix(0.8, 1.0, clamp(width / drawn, 0.0, 1.0)));
  vLook = vec2(knot, 0.0);
  gl_Position = project(vRel);
}`;
export const STREAM_FS = `
${FRAG}
in vec3 vRel;
in vec2 vUv;
in vec4 vTint;
in vec2 vLook;
in float vAlong;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float y = vUv.y;
  float run = vAlong + uTime * 34.0;
  // Fine threads that part and cross, each coming and going along it.
  float strands = 0.0;
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    float off = 0.68 * sin(vAlong * (0.07 + 0.023 * f) + uTime * (1.7 + 0.5 * f) + f * 2.1) * smoothstep(0.0, 0.1, vUv.x);
    float t = (y - off) / (0.085 + 0.025 * f);
    strands += exp(-t * t) * pow(max(0.5 + 0.5 * sin(run * (0.043 + 0.019 * f) + f * 4.0), 0.0), 1.6);
  }
  float breath = max(1.0 - y * y, 0.0);
  float puff = max(0.55 + 0.9 * gnoise(vec2(run * 0.05, y * 1.4)) + 0.2 * sin(run * 0.11), 0.0);
  // Grains of light adrift in it.
  vec2 grid = vec2(run * 0.55, y * 4.0);
  ivec2 cell = ivec2(floor(grid));
  float grain = step(0.86, hash12(cell, 131u)) * smoothstep(0.42, 0.05, length(fract(grid) - 0.5)) * breath;
  float k = (breath * breath * 0.5 * puff + strands * 0.26 + grain * 0.8) * (1.0 + vLook.x * 1.4) * vTint.a;
  k = clamp(k, 0.0, 1.0);
  vec3 col = mix(vTint.rgb, vec3(1.0, 0.97, 0.88), clamp(strands * 0.25 + grain + vLook.x * 0.4, 0.0, 0.8));
  // By day it must cover a little of what is behind, or bright land swallows it.
  oColor = vec4(shine(col, 1.05 + 0.3 * (1.0 - uNight)) * k, k * 0.62 * (1.0 - uNight));
}`;

// Leaves (or snow, or grit) streaming up a windward wall.
export const RIDGE_VS = `
${VERT}
uniform vec3 uColourA, uColourB;
void main() {
  int i = gl_InstanceID;
  vec4 h = chance(i, 59u), g = chance(i, 61u);
  float t = fract(uTime * 0.11 * (0.92 + 0.16 * h.w) + h.x);
  // Carried toward the slope and up it, in one twisting thread.
  vec2 p = uBase.xz + (h.yz - 0.5) * 8.0 + BREEZE * t * 30.0;
  float turn = t * 9.0 + uKey * TAU + (h.y - 0.5) * 2.2;
  p += vec2(cos(turn), sin(turn)) * (1.0 + 5.0 * t);
  float y = max(groundAt(p), uBase.y) + 1.5 + t * 28.0 + t * t * 58.0;
  float a_ = smoothstep(0.0, 0.09, t) * (1.0 - smoothstep(0.64, 1.0, t));
  vTint = vec4(mix(uColourA, uColourB, g.x), uAmount * a_ * (1.0 - 0.32 * uNight));
  vLook = vec2(0.38 - 0.24 * uNight, 1.0);
  float flip = abs(sin(uTime * (3.2 + g.y * 4.0) + g.z * 20.0));
  // Drawn long along their climb, so a still picture still says which way they go.
  billboard(vec3(p.x, y, p.y), 0.28 + g.w * 0.34, 1.3 + g.w * 0.65, -0.35 + (g.z - 0.5) * 0.45, 1.45 + 1.4 * flip);
}`;

// The wheel of pale birds above a wonder. Each is a small turned-to-the-eye shape of two wings.
export const BIRD_VS = `
${VERT}
uniform float uRadius, uTall;
uniform vec3 uGull; // a ridge bird carries its world position, heading and bank from flight
out float vBeat;
void main() {
  int i = gl_InstanceID;
  vec4 h = chance(i, 67u), g = chance(i, 71u);
  float r = uRadius * (0.45 + 0.8 * h.y);
  float speed = 11.0 + 7.0 * h.w;
  float a = h.x * TAU + uTime * speed / r;
  float level = (float(i) + h.z * 2.0) / 31.0;
  float y = uBase.y + level * uTall + sin(uTime * 0.23 + g.x * 9.0) * 11.0;
  vec3 p = vec3(uBase.x + cos(a) * r, y, uBase.z + sin(a) * r);
  if (uGull.x > 0.5) p = uBase;
  vec3 rel = p - uCamPos;
  float d = length(rel);
  // Seen from far off they stay big enough to be birds.
  float half_ = max(3.2 + 1.6 * g.y, pixelAt(d) * (2.5 + 1.1 * g.y));
  vec3 heading = vec3(-sin(a), 0.0, cos(a));
  if (uGull.x > 0.5) heading = vec3(sin(uGull.y), 0.0, -cos(uGull.y));
  float side = abs(dot(heading, uCamRight));
  float span = half_ * (1.0 - 0.35 * side);
  // Mostly gliding, now and then a few beats; banked into the turn.
  float beating = smoothstep(0.55, 0.9, sin(uTime * 0.6 + g.z * 30.0));
  vBeat = 0.22 + sin(uTime * (6.5 + g.w * 2.0) + g.x * 30.0) * 0.55 * beating;
  vec2 c = corner();
  float roll = 0.28 * dot(heading, uCamFwd) + 0.12 * sin(uTime * 0.9 + g.w * 20.0);
  if (uGull.x > 0.5) {
    vBeat = 0.5;
    roll = uGull.z * dot(heading, uCamFwd);
  }
  vec2 q = vec2(c.x * span, c.y * half_ * 0.75);
  q = vec2(cos(roll) * q.x - sin(roll) * q.y, sin(roll) * q.x + cos(roll) * q.y);
  vRel = rel + uCamRight * q.x + uCamUp * q.y;
  vUv = c;
  vTint = vec4(0.95, 0.93, 0.88, uAmount);
  // Which one flashes as it banks to the sun.
  vLook = vec2(pow(max(sin(a * 1.0 + g.y * 6.0 + uTime * 0.2), 0.0), 6.0), 0.0);
  gl_Position = uAmount > 0.01 && level < 1.04 ? project(vRel) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
export const BIRD_FS = `
${FRAG}
in vec3 vRel;
in vec2 vUv;
in vec4 vTint;
in vec2 vLook;
in float vBeat;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float x = abs(vUv.x), y = vUv.y * 0.75;
  // The wing's line: raised from the shoulder, bent back down toward the tip.
  float line = vBeat * (x * 1.35 - x * x * 0.95) - 0.05;
  float thick = mix(0.2, 0.035, x) + 0.09 * smoothstep(0.2, 0.0, x);
  float soft = fwidth(y) * 0.9 + 0.001;
  float a = smoothstep(thick + soft, thick - soft, abs(y - line)) * smoothstep(1.0, 0.86, x) * vTint.a;
  if (a < 0.01) discard;
  vec3 view = normalize(vRel);
  float h = uCamPos.y + vRel.y;
  // Pale above and in the light, greyer seen from underneath: they stand out on sky or rock.
  float under = smoothstep(-0.05, 0.3, view.y);
  vec3 body = vTint.rgb * mix(1.0, 0.5, under) * mix(1.0, 0.5, smoothstep(0.7, 0.95, x));
  vec3 col = airborne(body, view, h) * 1.05 + shine(vec3(1.0, 0.95, 0.85), 0.5 * vLook.x * (1.0 - uNight));
  col += shine(vec3(0.62, 0.74, 1.0), 0.1 * uNight);
  float far = 1.0 - exp(-length(vRel) / 14000.0);
  col = mix(col, shine(vec3(0.5, 0.62, 0.82), 0.45 * (1.0 - uNight) + 0.04), far * 0.6);
  oColor = vec4(col * a, a);
}`;

// A lantern of light standing over a stone: broad, soft-edged and breathing, never a line.
export const SHAFT_VS = `
${PROJECT_GLSL}
uniform vec3 uCamPos;
uniform vec2 uTan;
uniform vec3 uBase;
uniform float uRise, uWidth;
out vec3 vRel;
out vec2 vUv;
void main() {
  const vec2 c[6] = vec2[6](vec2(-1.0, 0.0), vec2(1.0, 0.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, 0.0), vec2(1.0, 1.0));
  vec2 q = c[gl_VertexID % 6];
  vec3 at = uBase - uCamPos;
  float d = length(at.xz);
  float px = d * uTan.y / 270.0;
  float width = max(uWidth, px * 11.0);
  float rise = max(uRise, px * 36.0);
  vec3 side = normalize(vec3(-at.z, 0.0, at.x) + vec3(1e-4, 0.0, 0.0));
  vRel = at + vec3(0.0, (q.y * 1.12 - 0.12) * rise, 0.0) + side * q.x * width * 1.5;
  vUv = vec2(q.x * 1.5, q.y * 1.12 - 0.12);
  gl_Position = project(vRel);
}`;
export const SHAFT_FS = `
${FRAG}
uniform vec3 uColour;
uniform float uAmount, uKey;
in vec3 vRel;
in vec2 vUv;
out vec4 oColor;
void main() {
  if (length(vRel) > abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r) + 18.0) discard;
  float h = vUv.y;
  // Curls of it drift upward, so its edge is never still or straight.
  float curl = gnoise(vec2(h * 3.4 - uTime * 0.13 + uKey * 17.0, uKey * 31.0)) * 0.55 * smoothstep(0.0, 0.6, h);
  float x = vUv.x - curl;
  // Widest low down, drawing in and thinning away as it climbs.
  float spread = 0.34 + 0.62 * sin(clamp(h * 1.5 + 0.12, 0.0, 1.0) * PI) * (1.0 - 0.45 * h);
  float body = exp(-(x * x) / (spread * spread) * 3.0) * (1.0 - smoothstep(1.05, 1.5, abs(vUv.x)));
  float up = smoothstep(-0.12, 0.3, h) * (1.0 - smoothstep(0.34, 1.0, h));
  float wisps = max(0.70 + 0.58 * gnoise(vec2(x * 2.1 + uKey * 7.0, h * 4.2 - uTime * 0.2)) + 0.22 * sin(x * 7.5 + uTime * 0.45 + uKey * 12.0), 0.0);
  float heart = exp(-(x * x * 5.5 + (h - 0.08) * (h - 0.08) * 34.0));
  float k = (body * up * wisps * 1.28 + heart * 0.38) * uAmount;
  k = clamp(k - 0.006, 0.0, 0.92);
  oColor = vec4(shine(uColour, 1.65) * k, k * 0.65 * (1.0 - uNight));
}`;

// Motes sinking through it, loosely.
export const FALLING_VS = `
${VERT}
uniform vec3 uColour;
void main() {
  int i = gl_InstanceID;
  vec4 h = chance(i, 73u);
  float t = fract(h.x - uTime * 0.022 * (0.7 + 0.6 * h.w));
  float a = h.y * TAU + uTime * 0.5 * (h.z - 0.5);
  float r = (6.0 + 24.0 * sin(t * 2.6 + 0.3)) * sqrt(h.z) + 2.0;
  float far = smoothstep(500.0, 1600.0, length(uBase - uCamPos));
  vTint = vec4(uColour, uAmount * smoothstep(0.0, 0.05, t) * (1.0 - t * 0.8));
  vLook = vec2(1.0, 2.0);
  billboard(uBase + vec3(cos(a) * r, 6.0 + t * (82.0 + 40.0 * far), sin(a) * r), 0.22 + 0.34 * h.w, 0.8 + 0.7 * far, 0.0, 1.0);
}`;

// One soft disc of light.
export const GLOW_VS = `
${VERT}
uniform float uSize, uLeast;
uniform vec3 uColour;
void main() {
  vTint = vec4(uColour, uAmount);
  vLook = vec2(1.0, 0.0);
  billboard(uBase, uSize, uLeast, 0.0, 1.0);
}`;
export const GLOW_FS = `
${FRAG}
uniform float uCore;
in vec3 vRel;
in vec2 vUv;
in vec4 vTint;
out vec4 oColor;
void main() {
  if (length(vRel) > abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r) + 4.0) discard;
  float r2 = dot(vUv, vUv);
  // Subtle rotating 4-point starlight diffraction + luminous translucent aura (never a muddy smudge).
  float ang = uTime * 0.35;
  float ca = cos(ang), sa = sin(ang);
  vec2 q = vec2(ca * vUv.x - sa * vUv.y, sa * vUv.x + ca * vUv.y);
  float star = (exp(-abs(q.x) * 18.0) * exp(-abs(q.y) * 3.8) + exp(-abs(q.y) * 18.0) * exp(-abs(q.x) * 3.8)) * smoothstep(0.0, 0.6, uCore);
  float breathe = 0.88 + 0.12 * sin(uTime * 3.2);
  float halo = max(exp(-r2 * 5.6) - 0.012, 0.0) * breathe;
  float core = exp(-r2 * 38.0);
  float a = (halo * 0.42 + core * (0.95 + uCore * 0.35) + star * 0.38) * vTint.a;
  vec3 warmCore = mix(vec3(1.0, 0.98, 0.90), vec3(1.0, 0.92, 0.72), 0.35);
  vec3 col = shine(vTint.rgb, 1.05) * (halo * 0.52 + star * 0.42) * vTint.a
           + shine(warmCore, 1.45) * (core * max(uCore, 0.5) + star * 0.25) * vTint.a;
  oColor = vec4(col, min(a, 1.0) * 0.28 * (1.0 - uNight));
}`;

// The stones of a Choir: small standing stones, a faint blue in their seams.
export const STONE_VS = `
${COMMON}
${BIOME_GLSL}
${WORLD_GLSL}
${PROJECT_GLSL}
uniform vec3 uCamPos;
uniform vec3 uBase;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aFoot;    // where it stands about the middle, and which it is
out vec3 vRel, vNormal;
out float vHeight, vStone;
void main() {
  vec2 foot = uBase.xz + aFoot.xy;
  float ground = terrainAt(foot, finestLod(foot)).x;
  vec3 world = vec3(foot.x + aPos.x, max(ground, 0.0) - 0.5 + aPos.y, foot.y + aPos.z);
  vRel = world - uCamPos;
  vNormal = aNormal;
  vHeight = aPos.y;
  vStone = aFoot.z;
  gl_Position = project(vRel);
}`;
export const STONE_FS = `
${FRAG}
uniform float uAmount, uRung;
in vec3 vRel, vNormal;
in float vHeight, vStone;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  vec3 wp = uCamPos + vRel;
  vec3 n = normalize(vNormal);
  float grain = gnoise(wp.xz * 2.3 + wp.y * 1.7) * 0.5 + gnoise(wp.xz * 7.0 - wp.y * 5.0) * 0.25;
  vec3 albedo = vec3(0.34, 0.32, 0.29) * (1.0 + grain);
  albedo = mix(albedo, vec3(0.09, 0.13, 0.04), smoothstep(0.5, 0.9, n.y + grain * 0.4));
  vec3 col = litSurface(albedo, n, wp.y, 1.0, 0.85);
  float seam = smoothstep(0.1, 0.02, abs(gnoise(vec2(vHeight * 1.9, atan(n.z, n.x) * 2.0 + vStone * 7.0))));
  float since = uRung - vStone * 0.16;
  float rung = since > 0.0 ? exp(-since * 1.1) : 0.0;
  float wave = pow(0.5 + 0.5 * cos(uTime * 1.5 - vStone * TAU / 7.0), 4.0);
  col += shine(vec3(0.32, 0.6, 1.0), seam * (0.16 + 0.4 * wave + 1.4 * rung) + 0.18 * rung);
  oColor = vec4(col * uAmount, uAmount);
}`;

// The gathered stars, set far behind everything, hidden by cloud.
export const SKY_VS = `
${PROJECT_GLSL}
uniform vec2 uTan;
uniform vec4 uFrom[21];       // direction, brightness
uniform vec4 uTo[21];         // for a line: its far end; for a star: w = 0
out vec3 vRel;
out vec2 vUv;
out vec2 vKind;
void main() {
  const vec2 c[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
  vec2 q = c[gl_VertexID % 6];
  vec4 a = uFrom[gl_InstanceID], b = uTo[gl_InstanceID];
  float px = uTan.y / 270.0;
  vec3 dir;
  if (b.w > 0.5) {
    vec3 along = b.xyz - a.xyz;
    vec3 across = normalize(cross(a.xyz, along));
    // Short of each star, so the line points to it without touching.
    float u = mix(0.12, 0.88, q.x * 0.5 + 0.5);
    dir = a.xyz + along * u + across * q.y * px * 0.9;
  } else {
    vec3 right = normalize(cross(a.xyz, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, a.xyz);
    dir = a.xyz + (right * q.x + up * q.y) * px * (5.0 + 3.0 * a.w);
  }
  vRel = dir * 60000.0;
  vUv = q;
  vKind = vec2(a.w, b.w);
  gl_Position = a.w > 0.001 ? project(vRel) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
export const SKY_FS = `
${FRAG}
in vec3 vRel;
in vec2 vUv;
in vec2 vKind;
out vec4 oColor;
void main() {
  if (abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r) < 55000.0) discard;
  vec3 view = normalize(vRel);
  float rise = (uCloud.y - uCamPos.y) / max(view.y, 0.05);
  float clouded = rise > 0.0 ? smoothstep(0.02, 0.5, coverageAt(uCamPos.xz + view.xz * rise)) : 0.0;
  float k;
  if (vKind.y > 0.5) k = exp(-vUv.y * vUv.y * 3.0) * 0.16;
  else {
    float r2 = dot(vUv, vUv);
    float cross_ = exp(-abs(vUv.x) * 18.0) * exp(-abs(vUv.y) * 3.0) + exp(-abs(vUv.y) * 18.0) * exp(-abs(vUv.x) * 3.0);
    k = exp(-r2 * 26.0) + exp(-r2 * 5.0) * 0.22 + cross_ * 0.3;
  }
  // Faint by day, clear by night.
  k *= vKind.x * (0.06 + 0.94 * smoothstep(0.0, 0.75, uNight)) * (1.0 - 0.85 * clouded);
  oColor = vec4(shine(vec3(0.86, 0.9, 1.0), 1.0) * k, 0.0);
}`;
