// Draws the wonders: their stone and leaves, their falling water, a soft light standing over the
// far ones not yet found, the rings of wind that lead up to them, and the flocks that keep them
// company.
import { program, mesh } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';
import { Q, V, boxVisible, clamp } from '../core/math.js';
import { gustAt, BREEZE } from '../world/gust.js';
import { createRng } from '../core/rng.js';
import { BUILDERS, buildWhale } from './landmark-meshes.js';
import { pod } from '../world/pod.js';

const SHARED = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
uniform float uNight;
`;

const MOTION = `
uniform float uTime;
uniform float uWhale;
vec3 move(vec3 p, float material, float group) {
  if (uWhale > 0.5) {
    float beat = uTime * 1.05 + uWhale - 1.0;
    p.y += sin(p.z * 0.055 - beat) * smoothstep(-14.0, 56.0, p.z) * 6.5;
    if (group > 0.5 && abs(p.z) < 30.0) p.y += sin(beat + 1.4) * abs(p.x) * 0.17;
  } else if (group > 1.5) {
    p.y += sin(uTime * 0.23 + group * 1.93) * 3.4;
  } else if (group > 0.5) {
    p.x += sin(uTime * 0.74 + p.x * 0.031 + p.y * 0.047) * 0.85;
    p.z += cos(uTime * 0.61 + p.z * 0.029 + p.y * 0.041) * 0.65;
  }
  return p;
}`;

const PROP_VS = `
${PROJECT_GLSL}
${MOTION}
uniform vec3 uOffset;
uniform mat3 uBasis;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec2 aInfo;
out vec3 vRel, vNormal, vColor, vLocal;
out float vMaterial;
void main() {
  vec3 p = move(aPos, aInfo.x, aInfo.y);
  vLocal = aPos;
  vRel = uOffset + uBasis * p;
  vNormal = uBasis * aNormal;
  vColor = aColor;
  vMaterial = aInfo.x;
  gl_Position = project(vRel);
}`;

const PROP_FS = `
${SHARED}
uniform sampler3D uCloudBody;
uniform sampler3D uCloudDetail;
uniform sampler2DArray uDetail;
uniform mat3 uBasis;
uniform float uTime, uGlow, uFrame, uWhale;
in vec3 vRel, vNormal, vColor, vLocal;
in float vMaterial;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
// The land's own broken rock, laid onto a shape from three sides: slope, height, tint.
vec4 stoneFaces(vec3 q, vec3 w, vec3 dx, vec3 dy, float size, out vec3 tilt) {
  float k = 1.0 / size;
  vec4 a = textureGrad(uDetail, vec3(q.zy * k, 0.0), dx.zy * k, dy.zy * k);
  vec4 b = textureGrad(uDetail, vec3(q.xy * k + 0.31, 0.0), dx.xy * k, dy.xy * k);
  vec4 c = textureGrad(uDetail, vec3(q.xz * k + 0.63, 0.0), dx.xz * k, dy.xz * k);
  tilt = vec3(0.0, (a.g - 0.5), (a.r - 0.5)) * w.x + vec3((b.r - 0.5), (b.g - 0.5), 0.0) * w.z + vec3((c.r - 0.5), 0.0, (c.g - 0.5)) * w.y;
  tilt *= 2.0;
  return a * w.x + b * w.z + c * w.y;
}
void main() {
  float dist = length(vRel);
  if (uWhale < 0.5) {
    float farFade = 1.0 - smoothstep(15000.0, 17000.0, dist);
    if (farFade < 0.999 && ign(gl_FragCoord.xy, uFrame) > farFade) discard;
  }
  vec3 view = vRel / dist;
  vec3 wp = uCamPos + vRel;
  vec3 n = normalize(vNormal);
  vec3 plain = n;
  vec3 dx = dFdx(vLocal), dy = dFdy(vLocal);
  int m = int(vMaterial + 0.5);
  vec3 albedo = vColor;
  if (m == 2) {
    float pulse = 0.82 + 0.18 * sin(uTime * 1.7 + vLocal.x * 0.3 + vLocal.z * 0.2);
    oColor = vec4(albedo * pulse * (1.7 + 7.0 * uNight) * uGlow + albedo * 0.2, 1.0);
    oDist = dist;
    return;
  }
  float ao = 1.0, leafy = 0.0;
  if (m == 1) {
    vec3 leaf = texture(uCloudDetail, vLocal / 21.0).rgb;
    vec3 fine = texture(uCloudDetail, vLocal / 6.3 + 0.37).rgb;
    float speck = leaf.g * 0.55 + fine.r * 0.45;
    if (dot(n, view) > 0.2) n = -n;
    float facing = abs(dot(n, view));
    if (dist < 2400.0 && facing < 0.6 && speck < 0.62 - facing * 0.62) discard;
    albedo *= 0.38 + speck * speck * 1.9;
    n = normalize(n + (fine - 0.42) * 1.25);
    leafy = 1.0;
    ao = 0.55 + 0.45 * smoothstep(0.2, 0.62, speck);
  } else {
    vec4 broad = texture(uCloudBody, vLocal / 133.0);
    vec3 grain = texture(uCloudDetail, vLocal / 19.0).rgb;
    float tooth = broad.g * 0.5 + grain.r * 0.5;
    albedo *= 0.55 + tooth * 0.98;
    n = normalize(n + (grain - 0.42) * (m == 4 ? 0.12 : 0.75) + (texture(uCloudDetail, vLocal / 4.7).rgb - 0.42) * (1.0 - smoothstep(120.0, 500.0, dist)) * 0.4);
    ao = 0.62 + 0.38 * smoothstep(0.15, 0.55, grain.g);
    if (m == 5) {
      float course = smoothstep(0.0, 0.09, abs(fract(vLocal.y / 2.7) - 0.5) - 0.41);
      albedo *= 1.0 - 0.32 * course * (1.0 - smoothstep(300.0, 1100.0, dist));
    } else if ((m == 0 || m == 3) && uWhale < 0.5) {
      // Rock for the stones; for the great tree the same broken faces drawn out into furrows.
      float bark = m == 3 ? 1.0 : 0.0;
      vec3 squeeze = vec3(1.0, 1.0 - 0.72 * bark, 1.0);
      vec3 own = transpose(uBasis) * plain;
      vec3 w = pow(abs(own), vec3(4.0));
      w /= w.x + w.y + w.z;
      vec3 q = vLocal * squeeze, qx = dx * squeeze, qy = dy * squeeze;
      vec3 tilt, small;
      vec4 big = stoneFaces(q, w, qx, qy, 37.0 - 18.0 * bark, tilt);
      vec4 fine = stoneFaces(q.yzx, w.yzx, qx.yzx, qy.yzx, 8.3 - 3.5 * bark, small);
      fine = mix(fine, vec4(0.5, 0.5, 0.48, 0.5), smoothstep(250.0, 700.0, dist));
      albedo *= 0.3 + 0.95 * big.z + 0.5 * fine.z;
      albedo *= mix(vec3(1.0), mix(vec3(0.88, 0.95, 1.07), vec3(1.2, 1.04, 0.82), smoothstep(0.3, 0.72, big.w)), 1.0 - 0.7 * bark);
      vec3 bumpW = uBasis * (tilt * 1.9 + small.zxy * 1.1 * (1.0 - smoothstep(250.0, 700.0, dist)));
      n = normalize(n - (bumpW - plain * dot(bumpW, plain)));
      // Turf and moss wherever a ledge will hold them.
      float held = smoothstep(0.55, 0.85, n.y + (fine.w - 0.5) * 0.5) * smoothstep(1.5, 7.0, wp.y);
      albedo = mix(albedo, mix(vec3(0.045, 0.095, 0.018), vec3(0.13, 0.19, 0.035), fine.w) * (0.6 + 0.8 * fine.z), held * (0.85 - 0.35 * bark));
      ao *= 0.6 + 0.8 * min(big.z, 0.6);
    }
  }
  vec4 land = terrainAt(wp.xz, finestLod(wp.xz));
  float shadow = horizonLight(wp.y, max(land.x, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp)
    * (uSunReach.w > 0.001 ? keyShadow(wp, plain * sign(dot(plain, uSunDir) + 0.2), 0.45, ign(gl_FragCoord.xy, uFrame) * TAU) : birdMark(wp));
  // Wet and dark where the sea or rain washes it.
  float wash = max((1.0 - smoothstep(0.4, 4.5, wp.y)) * step(float(m == 1), 0.5), uWet * 0.65);
  albedo *= mix(1.0, 0.55, wash);
  float rough = m == 4 ? mix(0.26, 0.14, uWet) : m == 1 ? mix(0.82, 0.48, uWet) : mix(0.68, 0.22, wash);
  float metal = m == 4 ? 0.88 : 0.0;
  vec3 col = litPBR(albedo, n, view, wp.y, shadow, ao, rough, metal);
  col += albedo * vec3(0.7, 0.66, 0.45) * sunLight(wp.y) * max(uSunDir.y, 0.0) * (0.035 - 0.015 * n.y) * ao;
  vec3 sun = sunLight(wp.y) * shadow;
  col += leafy * albedo * vec3(1.65, 1.30, 0.48) * sun * pow(max(dot(view, uSunDir), 0.0), 3.0) * 0.34 * ao;
  // The Sky Whale carries softly pulsing harmonic bioluminescence along its flanks.
  if (uWhale > 0.5) {
    float wave = pow(0.5 + 0.5 * sin(vLocal.z * 0.14 - uTime * 1.35 + abs(vLocal.x) * 0.08 + uWhale), 5.0);
    float band = smoothstep(0.25, 0.9, length(n.xz)) * smoothstep(-35.0, 28.0, vLocal.z) * (1.0 - smoothstep(28.0, 52.0, vLocal.z));
    col += mix(vec3(0.18, 0.72, 0.92), vec3(0.95, 0.82, 0.44), 0.35 + 0.35 * sin(vLocal.z * 0.05)) * wave * band * (0.28 + 1.85 * uNight) * uGlow;
  }
  if (m == 4) {
    col += albedo * vec3(0.22, 0.14, 0.05) * (0.3 + uNight) * uGlow;
  }
  col += albedo * vec3(0.012, 0.022, 0.044) * uNight;
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;

// What the shapes look like to the sun: leafy crowns keep their gaps, lamps throw nothing.
const PROP_DEPTH_FS = `
uniform sampler3D uCloudDetail;
in vec3 vLocal;
in float vMaterial;
void main() {
  int m = int(vMaterial + 0.5);
  if (m == 2) discard;
  if (m == 1) {
    vec3 leaf = texture(uCloudDetail, vLocal / 21.0).rgb;
    vec3 fine = texture(uCloudDetail, vLocal / 6.3 + 0.37).rgb;
    if (leaf.g * 0.55 + fine.r * 0.45 < 0.33) discard;
  }
}`;

const FALL_VS = `
${PROJECT_GLSL}
uniform vec3 uOffset;
uniform mat3 uBasis;
uniform float uTime;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aInfo;    // along, across, drop, group
out vec3 vRel;
out vec3 vInfo;
void main() {
  vec3 p = aPos;
  p.y += sin(uTime * 0.23 + aInfo.w * 1.93) * 3.4;
  p.x += sin(uTime * 0.9 + aInfo.x * 11.0) * aInfo.x * aInfo.x * 7.0;
  vRel = uOffset + uBasis * p;
  vInfo = aInfo.xyz;
  gl_Position = project(vRel);
}`;
const FALL_FS = `
${SHARED}
uniform sampler3D uCloudDetail;
uniform sampler2D uSceneDist;
uniform float uTime;
in vec3 vRel;
in vec3 vInfo;
out vec4 oColor;
void main() {
  if (length(vRel) > abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r)) discard;
  float u = vInfo.x, v = vInfo.y;
  float run = u * vInfo.z / 130.0 - uTime * 0.55;
  float a = texture(uCloudDetail, vec3(v * 1.7, run, 0.31)).r;
  float b = texture(uCloudDetail, vec3(v * 4.3 + 0.4, run * 2.3, 0.77)).g;
  float body = smoothstep(0.18, 0.74, a * 0.65 + b * 0.5);
  float alpha = (0.34 + 0.66 * body) * (1.0 - pow(abs(v * 2.0 - 1.0), 2.2)) * (1.0 - smoothstep(0.42, 1.0, u)) * smoothstep(0.0, 0.025, u);
  vec3 view = normalize(vRel);
  float sunBack = pow(max(dot(view, uSunDir), 0.0), 4.0);
  vec3 col = vec3(0.86, 0.94, 1.0) * (sunLight(uCamPos.y + vRel.y) * (0.50 + 1.65 * sunBack) + skyLight(vec3(0.0, 1.0, 0.0)) * 1.18 + uMoonLight) / PI;
  col += vec3(0.95, 0.85, 0.65) * sunLight(uCamPos.y + vRel.y) * sunBack * smoothstep(0.0, 0.25, u) * (1.0 - smoothstep(0.25, 0.75, u)) * 0.16 / PI;
  col += vec3(0.05, 0.30, 0.40) * uNight * body;
  oColor = vec4(col * alpha, alpha);
}`;

// Over a wonder too far for its birds to be seen: a broad, soft light with no edge anywhere,
// rounder than it is tall, breathing slowly.
const GLOW_VS = `
${PROJECT_GLSL}
uniform vec3 uBase;       // relative to the camera
uniform float uRise, uWidth;
out vec3 vRel;
out vec2 vUv;
void main() {
  const vec2 c[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
  vec2 q = c[gl_VertexID];
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), uBase));
  vRel = uBase + vec3(0.0, q.y * uRise, 0.0) + side * q.x * uWidth;
  vUv = q;
  gl_Position = project(vRel);
}`;
const GLOW_FS = `
${COMMON}
uniform sampler2D uSceneDist;
uniform vec3 uColor;
uniform float uStrength, uTime;
in vec3 vRel;
in vec2 vUv;
out vec4 oColor;
void main() {
  if (length(vRel) > abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r) + 500.0) discard;
  // Ragged and slowly turning, so that it reads as air lit from within.
  vec2 q = vUv;
  q.x += gnoise(vec2(q.y * 2.3 - uTime * 0.06, 3.0)) * 0.24;
  q.y += gnoise(vec2(q.x * 2.7, uTime * 0.05)) * 0.16;
  float r2 = q.x * q.x + q.y * q.y * (q.y > 0.0 ? 0.9 : 1.5);
  float k = max(exp(-r2 * 4.2) - 0.015, 0.0) * smoothstep(1.0, 0.55, max(abs(vUv.x), abs(vUv.y)));
  k *= 0.78 + 0.44 * gnoise(vec2(q.x * 3.4 + uTime * 0.04, q.y * 3.0 - uTime * 0.11));
  oColor = vec4(uColor * max(k, 0.0) * uStrength, 0.0);
}`;

// A ring of wind: braided calligraphic ribbons of sunlit air, iridescent currents spinning
// round an organic breathing vortex, and luminous motes drawn forward along its slipstream.
const RING_STREAKS = 13, RING_SEGMENTS = 44, RING_MOTES = 34;
const RING_VS = `
${COMMON}
${PROJECT_GLSL}
uniform vec3 uOffset;         // its middle, from the camera
uniform mat3 uBasis;          // across, up, and the way through
uniform float uTime, uFlare, uKey;
uniform vec2 uTan;
out vec3 vRel;
out vec2 vUv;
out vec4 vTint;
out float vKind;
const int STREAKS = ${RING_STREAKS};
const int SEGMENTS = ${RING_SEGMENTS};
vec2 corner(int i) {
  const vec2 c[6] = vec2[6](vec2(0.0, -1.0), vec2(1.0, -1.0), vec2(0.0, 1.0), vec2(0.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
  return c[i % 6];
}
void main() {
  int id = gl_VertexID;
  vec2 c = corner(id);
  float R = 17.5 * (1.0 + 0.24 * uFlare);
  int quad = id / 6;
  vec3 warm = vec3(1.0, 0.86, 0.54), pale = vec3(0.76, 0.94, 1.0);
  float d = length(uOffset);
  float pixel = d * uTan.y / 270.0;
  if (quad < (STREAKS + 1) * SEGMENTS) {
    int streak = quad / SEGMENTS;
    float u = (float(quad % SEGMENTS) + c.x) / float(SEGMENTS);
    bool halo = streak == STREAKS;
    vec4 h = hash42(ivec2(streak, int(uKey)), 91u);
    float speed = (0.65 + 1.05 * h.y) * (1.0 + 1.6 * uFlare);
    float span = halo ? TAU : 0.85 + 1.85 * h.z * h.z;
    float a0 = halo ? 0.0 : h.x * TAU + uTime * speed;
    float tube = halo ? 0.0 : 0.55 + 1.85 * h.w * h.w;
    // Where a point u of the streak lies: round the vortex, curling naturally in three dimensions.
    vec3 p[2];
    for (int i = 0; i < 2; i++) {
      float v = u + float(i) * 0.02;
      float a = a0 + v * span;
      float wind = h.w * TAU + a * (halo ? 0.0 : 1.9 + h.y) - uTime * 1.55;
      float heave = sin(a * 3.0 + uTime * 1.05 + uKey) * 0.55 + cos(a * 5.0 - uTime * 0.8 + uKey * 2.0) * 0.28;
      float driftZ = halo ? sin(a * 2.0 + uTime * 0.85 + uKey) * 1.15 : sin(wind) * tube * 1.9 + (v - 0.5) * 4.5 * (h.y - 0.5);
      float r = R + heave + cos(wind) * tube + (halo ? 0.0 : (h.z - 0.5) * 2.1 - (1.0 - v) * (h.y - 0.35) * 3.4);
      p[i] = uOffset + uBasis * vec3(cos(a) * r, sin(a) * r, driftZ);
    }
    vec3 side = normalize(cross(p[1] - p[0], p[0]));
    float taper = halo ? 1.0 : pow(max(sin(u * PI), 0.0), 0.55) * (0.28 + 0.72 * u);
    float width = halo ? 3.8 : (0.65 + 1.25 * h.z) * taper;
    float drawn = max(width, pixel * (halo ? 2.8 : 1.55) * max(taper, 0.2));
    vRel = p[0] + side * c.y * drawn;
    vUv = vec2(u, c.y);
    float far = smoothstep(260.0, 950.0, d);
    float alpha = halo ? 0.58 : taper * (0.34 + 0.28 * h.x) * (1.0 - 0.65 * far);
    vTint = vec4(mix(warm, pale, halo ? 0.28 : 0.2 + 0.72 * h.y), alpha * mix(0.75, 1.0, clamp(width / drawn, 0.0, 1.0)));
    vKind = halo ? 1.0 : 0.0;
  } else {
    int k = quad - (STREAKS + 1) * SEGMENTS;
    vec4 h = hash42(ivec2(k, int(uKey)), 97u);
    float t = fract(h.x + uTime * (0.26 + 0.20 * h.w) * (1.0 + 2.2 * uFlare));
    float a = h.y * TAU + t * 4.2;
    float r = R * (0.50 + 0.42 * h.z) * (1.0 - 0.28 * sin(t * PI));
    vec3 along = uBasis * vec3(0.0, 0.0, 1.0);
    vec3 p = uOffset + uBasis * vec3(cos(a) * r, sin(a) * r, (t - 0.5) * 52.0);
    vec3 side = normalize(cross(along, p));
    float size = max(0.16 + 0.18 * h.w, pixel * 0.78);
    vRel = p + along * (c.x - 0.5) * 2.1 * sin(t * PI) + side * c.y * size;
    vUv = vec2(c.x, c.y);
    vTint = vec4(mix(warm, pale, h.w), sin(t * PI) * 0.64 * (1.0 - smoothstep(320.0, 880.0, d)));
    vKind = 2.0;
  }
  // Only the next couple of gusts should read as rings.
  vTint.a *= smoothstep(4.0, 22.0, length(vRel)) * (1.0 - smoothstep(220.0, 690.0, d));
  gl_Position = project(vRel);
}`;
const RING_FS = `
${SHARED}
uniform sampler2D uSceneDist;
uniform float uTime, uFlare, uExposure;
in vec3 vRel;
in vec2 vUv;
in vec4 vTint;
in float vKind;
out vec4 oColor;
void main() {
  if (length(vRel) > abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r)) discard;
  float y = vUv.y;
  float shape;
  vec3 tint = vTint.rgb;
  if (vKind > 1.5) shape = (1.0 - y * y) * sin(clamp(vUv.x, 0.0, 1.0) * PI);
  else if (vKind > 0.5) {
    // Braided translucent silk currents sliding round the vortex at two paces — never a flat geometric circle.
    float turn = vUv.x * TAU - uTime * 1.15;
    vec2 at = vec2(cos(turn), sin(turn));
    float flow = gnoise(at * 2.8 + y * 1.6) + 0.65 * gnoise(vec2(at.y, -at.x) * 6.5 + y * 3.4 + uTime * 0.9);
    float s1 = exp(-pow((y - 0.32 * sin(turn * 2.0 + flow)) * 4.4, 2.0));
    float s2 = exp(-pow((y + 0.30 * cos(turn * 3.0 - flow * 1.3)) * 5.2, 2.0));
    float breath = max(exp(-y * y * 3.8) - 0.04, 0.0) * (0.34 + 0.42 * max(flow + 0.35, 0.0));
    shape = breath + (s1 * 0.48 + s2 * 0.42) * (0.65 + 0.35 * sin(turn * 4.0 + uTime * 2.2));
    // Pearl-azure outer veil, sunlit gold inner core.
    tint = mix(vec3(0.76, 0.94, 1.0), vec3(1.0, 0.88, 0.56), clamp(s1 * 0.7 + (1.0 - abs(y)) * 0.45, 0.0, 1.0));
  } else {
    float wave = gnoise(vec2(vUv.x * 7.0 - uTime * 2.4, y * 2.5));
    shape = max(exp(-y * y * 4.2) - 0.04, 0.0) * (0.65 + 0.55 * max(wave + 0.35, 0.0));
  }
  float k = clamp(shape * vTint.a * (1.0 + uFlare * 1.8), 0.0, 0.92);
  float bright = (1.55 + 0.55 * exp(-y * y * 12.0)) * (1.0 + uFlare * 1.15);
  vec3 col = tint * bright / (uExposure * 0.92 + 0.08);
  // Translucent veil of wind: light shines brightly without painting an opaque bar over the land.
  oColor = vec4(col * k, k * 0.42 * (1.0 - uNight));
}`;

const FLOCK_VS = `
${PROJECT_GLSL}
uniform vec3 uCamPos;
uniform float uTime;
layout(location = 0) in vec3 aPos;     // x: span, y: 0, z: along
layout(location = 1) in vec4 aPlace;   // position, heading
layout(location = 2) in vec2 aBeat;    // phase, size
out vec3 vRel;
void main() {
  float beat = sin(uTime * (8.0 + aBeat.x) + aBeat.x * 7.0) * (0.55 + 0.45 * sin(uTime * 0.7 + aBeat.x * 3.0));
  vec3 p = aPos;
  float span = abs(p.x);
  p.y += span * (0.12 + beat * 0.58) - span * span * (0.18 + sin(uTime * 8.0 + aBeat.x - 0.6) * 0.12);
  p *= aBeat.y * smoothstep(9.0, 43.0, distance(aPlace.xyz, uCamPos));
  float c = cos(aPlace.w), s = sin(aPlace.w);
  vec3 q = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
  vRel = aPlace.xyz - uCamPos + q;
  gl_Position = project(vRel);
}`;
const FLOCK_FS = `
${SHARED}
in vec3 vRel;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
void main() {
  vec3 view = normalize(vRel);
  vec3 col = vec3(0.72, 0.70, 0.68) * (sunLight(uCamPos.y + vRel.y) * (0.35 + 0.5 * max(uSunDir.y, 0.0)) + skyLight(vec3(0.0, 1.0, 0.0)) * 0.8 + uMoonLight) / PI;
  oColor = vec4(col, 1.0);
  oDist = length(vRel);
}`;

const BEACON = { arch: [1.0, 0.8, 0.5], tree: [0.8, 1.0, 0.55], isles: [0.5, 0.9, 1.0], spire: [1.0, 0.68, 0.32] };
const FLOCKS = 5, EACH = 34;

export class WonderView {
  constructor(gl, wonders, land, seed, coastalArch) {
    Object.assign(this, { gl, wonders, land, coastalArch });
    this.programs = {
      prop: program(gl, 'prop', PROP_VS, PROP_FS),
      cast: program(gl, 'prop-shadow', PROP_VS, PROP_DEPTH_FS),
      fall: program(gl, 'falls', FALL_VS, FALL_FS),
      glow: program(gl, 'far-light', GLOW_VS, GLOW_FS),
      ring: program(gl, 'wind-ring', RING_VS, RING_FS),
      flock: program(gl, 'flock', FLOCK_VS, FLOCK_FS),
    };
    this.built = new Map();
    this.pending = new Set();
    this.worker = null;
    try {
      this.worker = new Worker(new URL('./landmark-worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => {
        const { id, shape } = data;
        this.pending.delete(id);
        const w = this.wonders.list.find((item) => item.id === id);
        if (!w || this.built.has(id)) return;
        this.wonders.setSolids(w, shape.solids);
        this.built.set(id, { solid: this.upload(shape.geo), falls: shape.falls.length ? this.fallsMesh(shape.falls) : null, w });
      };
      this.worker.onerror = (event) => {
        event.preventDefault();
        this.worker?.terminate();
        this.worker = null;
        this.pending.clear();
      };
    } catch {
      this.worker = null;
    }
    this.whale = this.upload(buildWhale(seed));
    this.empty = gl.createVertexArray();
    this.rng = createRng(seed ^ 0x2545f491);
    this.initFlocks();
  }

  upload(geo) {
    return mesh(this.gl, [
      { loc: 0, data: geo.position, size: 3 },
      { loc: 1, data: geo.normal, size: 3 },
      { loc: 2, data: geo.colour, size: 3 },
      { loc: 3, data: geo.info, size: 2 },
    ], geo.index);
  }

  fallsMesh(falls) {
    const pos = [], info = [];
    for (const f of falls) {
      const side = [-f.out[2], 0, f.out[0]];
      const N = 40;
      const at = (i, v) => {
        const u = i / N;
        const w = f.width * (0.5 + u * 1.9);
        const p = V.add(V.mad(f.from, f.out, Math.sqrt(u) * 26 + u * 12), [0, -(u * u * 0.4 + u * 0.6) * f.drop, 0]);
        return V.mad(p, side, (v - 0.5) * w);
      };
      // Two crossed sheets so the water has some body from every side.
      for (const turn of [0, 1]) {
        for (let i = 0; i < N; i++) {
          for (const [a, b] of [[i, 0], [i + 1, 0], [i, 1], [i, 1], [i + 1, 0], [i + 1, 1]]) {
            let p = at(a, b);
            if (turn) {
              const c = at(a, 0.5);
              const off = (b - 0.5) * f.width * (0.35 + (a / N) * 1.2);
              p = V.mad(c, f.out, off);
            }
            pos.push(...p);
            info.push(a / N, b, f.drop, f.group);
          }
        }
      }
    }
    return mesh(this.gl, [{ loc: 0, data: new Float32Array(pos), size: 3 }, { loc: 1, data: new Float32Array(info), size: 4 }]);
  }

  // Builds shapes as wonders come within sight (heavy isles/trees off-thread in live play), and frees distant ones.
  stream(cam, all = false) {
    for (const w of this.wonders.list) {
      const d = Math.hypot(cam[0] - w.pos[0], cam[2] - w.pos[2]);
      const have = this.built.get(w.id);
      if (!have && d < 17000) {
        if (!all && this.worker && (w.kind === 'isles' || w.kind === 'tree') && w.id !== 'home-arch') {
          if (!this.pending.has(w.id)) {
            this.pending.add(w.id);
            this.worker.postMessage({ id: w.id, kind: w.kind, seed: w.seed, biome: w.biome });
          }
          continue;
        }
        this.pending.delete(w.id);
        const shape = (w.id === 'home-arch' && this.coastalArch) || BUILDERS[w.kind](createRng(w.seed), w.biome);
        this.wonders.setSolids(w, shape.solids);
        this.built.set(w.id, { solid: this.upload(shape.geo), falls: shape.falls.length ? this.fallsMesh(shape.falls) : null, w });
        if (!all) return;
      } else if (have && d > 25000) {
        have.solid.destroy();
        have.falls?.destroy();
        this.built.delete(w.id);
        this.pending.delete(w.id);
      }
    }
  }

  basis(yaw, pitch = 0) {
    const q = Q.mul(Q.axis([0, 1, 0], yaw), Q.axis([1, 0, 0], pitch));
    return [...Q.rotate(q, [1, 0, 0]), ...Q.rotate(q, [0, 1, 0]), ...Q.rotate(q, [0, 0, 1])];
  }

  makeReady(frame, view) {
    this.stream(view.camera.pos, view.immediate);
    this.school = pod(this.wonders.whale, view.crossing, view.time, (x, z) => this.land.surfaceAt(x, z));
  }

  drawSchool(frame, cam, planes, p, range) {
    for (const w of this.school) {
      const o = V.sub(w.pos, cam);
      const r = 80 * w.size;
      if (w.size < 0.001 || V.len(o) > range || !boxVisible(planes, o[0] - r, o[1] - r, o[2] - r, o[0] + r, o[1] + r, o[2] + r)) continue;
      const basis = this.basis(-w.yaw, w.pitch).map(n => n * w.size);
      p.use(frame, { uOffset: o, uBasis: basis, uWhale: 1 + w.phase, uGlow: w.glow });
      this.whale.draw();
    }
  }

  // The arch, the great tree, the isles and the old singer all throw shadows.
  drawShadow(frame, view, planes) {
    const cam = view.camera.pos;
    const p = this.programs.cast;
    for (const { solid, w } of this.built.values()) {
      const o = V.sub(w.pos, cam);
      if (Math.hypot(o[0], o[2]) > 1100 || !boxVisible(planes, o[0] - 420, o[1] - 480, o[2] - 420, o[0] + 420, o[1] + 420, o[2] + 420)) continue;
      p.use(frame, { uOffset: o, uBasis: this.basis(w.yaw), uWhale: 0 });
      solid.draw();
    }
    this.drawSchool(frame, cam, planes, p, 1000);
  }

  // The whale's shape runs head to tail along +z, so it faces -z like the bird.
  draw(frame, view, planes) {
    const cam = view.camera.pos;
    const p = this.programs.prop;
    for (const { solid, w } of this.built.values()) {
      const o = V.sub(w.pos, cam);
      if (!boxVisible(planes, o[0] - 420, o[1] - 480, o[2] - 420, o[0] + 420, o[1] + 420, o[2] + 420)) continue;
      p.use(frame, { uOffset: o, uBasis: this.basis(w.yaw), uWhale: 0, uGlow: 1 });
      solid.draw();
    }
    this.drawSchool(frame, cam, planes, p, 22000);
    this.programs.flock.use(frame);
    this.flockMesh.update(1, this.place);
    this.flockMesh.draw(FLOCKS * EACH);
  }

  // The rings of wind, over the finished land.
  drawRings(frame, view, distTex, planes) {
    const { gl, programs } = this;
    const cam = view.camera.pos;
    let used = false;
    for (let i = 0; i < this.wonders.gates.length; i++) {
      const g = this.wonders.gates[i];
      const o = V.sub(g.pos, cam);
      if (Math.hypot(...o) > 705 || (planes && !boxVisible(planes, o[0] - 26, o[1] - 26, o[2] - 26, o[0] + 26, o[1] + 26, o[2] + 26))) continue;
      if (!used) {
        programs.ring.use(frame, { uSceneDist: distTex, uExposure: view.sky.exposure });
        gl.bindVertexArray(this.empty);
        used = true;
      }
      const yaw = Math.atan2(g.normal[0], g.normal[2]), pitch = -Math.asin(clamp(g.normal[1], -1, 1));
      programs.ring.use({ uOffset: o, uBasis: this.basis(yaw, pitch), uFlare: clamp(g.flare / 1.6), uKey: i * 7 + 3 });
      gl.drawArrays(gl.TRIANGLES, 0, ((RING_STREAKS + 1) * RING_SEGMENTS + RING_MOTES) * 6);
    }
  }

  drawVeil(frame, view, distTex, planes) {
    const { gl, programs } = this;
    const cam = view.camera.pos;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const { falls, w } of this.built.values()) {
      if (!falls) continue;
      programs.fall.use(frame, { uSceneDist: distTex, uOffset: V.sub(w.pos, cam), uBasis: this.basis(w.yaw) });
      falls.draw();
    }
    gl.bindVertexArray(this.empty);
    for (const w of this.wonders.list) {
      const o = V.sub([w.pos[0], w.pos[1] + (w.kind === 'tree' ? 250 : w.kind === 'spire' ? 160 : w.kind === 'arch' ? 130 : 60), w.pos[2]], cam);
      const d = Math.hypot(o[0], o[2]);
      // Near enough for the wheeling birds to be seen, they do the calling.
      if (d > 34000 || d < 5000) continue;
      const far = clamp((d - 5000) / 2500) * (1 - clamp((d - 24000) / 10000));
      const strength = far * (w.found ? 0.03 : 0.2) * (1 - view.sky.night * 0.3) / (view.sky.exposure * 0.9 + 0.1);
      programs.glow.use(frame, { uSceneDist: distTex, uBase: o, uRise: Math.max(330, d * 0.036), uWidth: Math.max(420, d * 0.045), uColor: BEACON[w.kind], uStrength: strength });
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    this.drawRings(frame, view, distTex, planes);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  initFlocks() {
    const shape = [];
    for (const side of [-1, 1]) {
      const wing = [[0, -0.23, 0.12], [0.44, -0.28, 0.06], [0.86, -0.08, 0.13], [1.2, 0.26, 0.26]];
      for (let j = 1; j < wing.length; j++) {
        const [x, a, b] = wing[j - 1], [y, c, d] = wing[j];
        const face = [x, 0, a, y, 0, c, x, 0, b, x, 0, b, y, 0, c, y, 0, d];
        shape.push(...face.map((n, i) => i % 3 === 0 ? n * side : n));
      }
      shape.push(0, 0.04, -0.48, side * 0.1, -0.06, -0.12, 0, 0, 0.47,
        0, 0, 0.15, side * 0.16, 0.04, 0.57, 0, 0.03, 0.49);
    }
    this.place = new Float32Array(FLOCKS * EACH * 4);
    const beat = new Float32Array(FLOCKS * EACH * 2);
    const { rng } = this;
    this.flocks = Array.from({ length: FLOCKS }, (_, f) => ({
      anchor: null, heading: rng() * 6.28, joined: 0, rest: 0, turn: rng.range(0.05, 0.13) * rng.sign(),
      members: Array.from({ length: EACH }, (_, i) => {
        beat.set([rng.range(0, 4), rng.range(0.75, 1.25)], (f * EACH + i) * 2);
        const rank = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
        return { off: [side * rank * 2.3 + rng.range(-3, 3), rng.range(-3.5, 3.5), rank * 2.6 + rng.range(-3, 3)], pos: null, wobble: rng() * 100, lag: rng.range(0.8, 2.4) };
      }),
    }));
    this.flockMesh = mesh(this.gl, [
      { loc: 0, data: new Float32Array(shape), size: 3 },
      { loc: 1, data: this.place, size: 4, divisor: 1, dynamic: true },
      { loc: 2, data: beat, size: 2, divisor: 1 },
    ]);
  }

  // Flocks wheel over the water and sometimes fall in beside you.
  updateFlocks(dt, bird, time) {
    const { rng, land, place } = this;
    this.flocks.forEach((f, k) => {
      if (!f.anchor || Math.hypot(f.anchor[0] - bird.pos[0], f.anchor[2] - bird.pos[2]) > 2600) {
        const a = bird.yaw + rng.range(-1.1, 1.1) + (f.anchor ? 0 : k * 0.5 - 1);
        const d = f.anchor ? rng.range(900, 1700) : 220 + k * 330;
        const x = bird.pos[0] + Math.sin(a) * d, z = bird.pos[2] - Math.cos(a) * d;
        f.anchor = [x, land.surfaceAt(x, z) + rng.range(25, 130), z];
        f.members.forEach((m) => { m.pos = null; });
        f.joined = 0;
      }
      f.rest = Math.max(0, f.rest - dt);
      const gap = V.dist(f.anchor, bird.pos);
      if (!f.joined && !f.rest && gap < 150 && bird.speed < 85) f.joined = 26;
      if (f.joined) {
        f.joined = Math.max(0, f.joined - dt);
        if (bird.speed > 105 || gap > 420) f.joined = 0;
        if (!f.joined) f.rest = 45;
        const side = k % 2 ? 1 : -1;
        const fx = Math.sin(bird.yaw), fz = -Math.cos(bird.yaw);
        const want = [bird.pos[0] + fx * 26 - fz * side * 22, bird.pos[1] + 5, bird.pos[2] + fz * 26 + fx * side * 22];
        f.anchor = V.lerp(f.anchor, want, 1 - Math.exp(-dt * 1.7));
        f.anchor[0] += fx * bird.speed * dt * 0.55;
        f.anchor[2] += fz * bird.speed * dt * 0.55;
        f.heading += Math.atan2(Math.sin(bird.yaw - f.heading), Math.cos(bird.yaw - f.heading)) * (1 - Math.exp(-dt * 2));
      } else {
        f.heading += f.turn * dt;
        f.anchor[0] += Math.sin(f.heading) * 11 * dt;
        f.anchor[2] -= Math.cos(f.heading) * 11 * dt;
        const floor = land.surfaceAt(f.anchor[0], f.anchor[2]) + 28;
        if (f.anchor[1] < floor) f.anchor[1] += (floor - f.anchor[1]) * dt;
      }
      const c = Math.cos(f.heading), s = Math.sin(f.heading);
      const spread = f.joined ? 1 : 1.7;
      // How much the land under the flock throws the wind upward.
      const here = f.anchor;
      const rise = clamp((land.surfaceAt(here[0] + BREEZE[0] * 60, here[2] + BREEZE[1] * 60) - land.surfaceAt(here[0] - BREEZE[0] * 60, here[2] - BREEZE[1] * 60)) / 90);
      f.members.forEach((m, i) => {
        const w = m.wobble + time;
        const ox = (m.off[0] + Math.sin(w * 0.83) * 2.4) * spread, oz = (m.off[2] + Math.cos(w * 0.61) * 2.4) * spread;
        const x = f.anchor[0] + ox * c - oz * s, z = f.anchor[2] + ox * s + oz * c;
        // Each bird is lifted as the front reaches it, so a gust is seen crossing the flock.
        const y = f.anchor[1] + m.off[1] + Math.sin(w * 1.27) * 1.6 + gustAt(x, z, time) * (5 + rise * 26);
        const p = m.pos;
        if (p) {
          const t = 1 - Math.exp(-dt * (f.joined ? m.lag * 3 : m.lag));
          p[0] += (x - p[0]) * t;
          p[1] += (y - p[1]) * t;
          p[2] += (z - p[2]) * t;
        } else m.pos = [x, y, z];
        const at = (k * EACH + i) * 4;
        place[at] = m.pos[0];
        place[at + 1] = m.pos[1];
        place[at + 2] = m.pos[2];
        place[at + 3] = f.heading;
      });
    });
  }

  veil() {
    return { draw: (frame, view, dist, planes) => this.drawVeil(frame, view, dist, planes) };
  }
}
