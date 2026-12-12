import { PROJECT_GLSL } from './world.js';
import { COMMON } from './common.js';

// Keep the hinge at the leading edge, then let the long primary vanes trail
// behind the beat. The second wing pair strokes against the first. Underwater
// the same skeleton undulates, with the eye turned toward the swimmer.
export const HOLLOW_VS = `
${PROJECT_GLSL}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aSkin;
uniform mat3 uBasis;
uniform vec3 uOffset;
uniform vec4 uMotion;     // stroke, attack, open heart, impact
uniform vec4 uShape;      // size, elder, falling apart, in water
out vec3 vRel, vPos;
out vec4 vSkin;
void main() {
  vec3 p = aPos;
  float u = aSkin.x, blade = aSkin.w;
  int mat = int(aSkin.z + 0.5);
  if (mat == 5 && uShape.y < 0.5) { gl_Position = vec4(2.,2.,2.,1.); return; }
  float wing = smoothstep(1.8, 17.5, abs(p.x));
  float cycle = uMotion.x - wing * 1.93 + p.z * 0.07;
  float stroke = sin(cycle + (mat == 5 ? 3.14 : 0.0));
  float fold = uMotion.y * (1.0 - uShape.w);
  if (mat == 6) {
    p.x += sin(uMotion.x * 0.72 - u * 6.0 + blade * 1.78) * u * 2.6;
    p.y += cos(uMotion.x - u * 5.0 + blade * 0.54) * u * 3.2;
    p.z += sin(uMotion.x - u * 4.5) * u * 2.4;
  } else if (mat != 3) {
    p.y += wing * (stroke * (5.7 - 4.0 * fold) + fold * 3.4);
    p.z -= wing * (stroke * 1.8 + fold * 9.6);
    p.x *= 1.0 - (0.07 * stroke * stroke + fold * 0.27) * wing;
    if (mat == 1 || mat == 5) {
      p.y += u * sin(uMotion.x * 1.34 + blade * 0.55 - u * 4.0) * 0.63;
      p.z += u * sin(uMotion.x * 0.92 + blade * 0.35) * 0.91;
    }
    if (mat == 2 && abs(p.x) < 5.0) p.x *= 1.0 + 0.09 * uMotion.z;
  }
  float lost = uShape.z;
  vec3 drift = sin(blade * vec3(8.711, 17.34, 0.748) + vec3(0.0, 7.3, 2.6));
  p = p * (1.0 - lost * lost) + lost * (drift * vec3(32.0, 23.0, 35.0) + vec3(0, 11.0, 0));
  p.z -= uMotion.w * 3.4;
  vRel = uOffset + uBasis * p * uShape.x;
  vSkin = aSkin;
  vPos = aPos;
  gl_Position = project(vRel);
}`;

export const HOLLOW_FS = `
${COMMON}
uniform vec4 uMotion;
uniform vec4 uShape;
uniform float uTime, uExposure, uLock;
uniform vec3 uSunDir;
in vec3 vRel, vPos;
in vec4 vSkin;
layout(location=0) out vec4 oColor;
layout(location=1) out float oDist;

void main() {
  int kind = int(vSkin.z + 0.5);
  vec3 n = normalize(cross(dFdx(vRel), dFdy(vRel)));
  vec3 view = normalize(-vRel);
  float edge = 1.0 - abs(dot(n, view));
  float shine = pow(max(0.0, dot(n, normalize(uSunDir + view))), 9.0);
  float fire = uMotion.y, open = uMotion.z, hurt = uMotion.w;
  float dust = gnoise(vPos.xy * 1.23 + vPos.z * 0.4);
  if (uShape.z > 0.04 && uShape.z * 1.36 > 0.65 + 0.31 * sin(vSkin.w * 3.6) + dust * 0.48) discard;
  vec3 amber = mix(vec3(1.0,0.6,0.12), vec3(1.0,0.045,0.024), fire);
  vec3 blood = mix(vec3(0.24,0.83,1.), amber, max(fire, open));
  vec3 ink = vec3(0.0026, 0.0035, 0.012);
  float shift = 0.5 + 0.5 * sin(8.0 * edge + vPos.z * 0.34 + vPos.y * 0.47 + dust * 2.3);
  vec3 nacre = mix(vec3(0.095,0.043,0.22), vec3(0.018,0.24,0.235), shift);
  float ridges = clamp(n.y * 0.48 + 0.48 + 0.16 * dust, 0.0, 1.0);
  vec3 col = ink + nacre * (0.008 + pow(ridges, 3.0) * 0.26 + edge * edge * 0.34);
  col += (shine * 0.15 + pow(edge, 3.0) * 0.045) * mix(nacre, blood, 0.35);
  float u = vSkin.x, v = vSkin.y;
  if (kind == 1 || kind == 5) {
    // One lit shaft and a comb of fine diagonal barbs in each primary.
    float split = abs(sin(v * TAU));
    float barb = 0.5 + 0.5 * sin(128.0 * u + 9.0 * split + vSkin.w);
    float attenuate = 1.0 - smoothstep(0.01, 0.08, fwidth(u));
    col *= 0.8 + 0.42 * mix(0.5, barb, attenuate);
    float shaft = exp(-split * 11.0) * (0.045 + fire * 0.12);
    float seam = smoothstep(0.92, 1.0, split) * (0.12 + u * 0.26);
    float spot = exp(-abs(u - 0.81 - 0.07 * split) * 95.0);
    col += blood * (shaft + seam + spot * 0.53 + smoothstep(0.87, 1.0, u)) * (0.13 + fire * 0.75 + open * 0.16);
  } else if (kind == 2) {
    float etch = smoothstep(0.93, 1.0, abs(cos(v * PI * 4.0 + u * 3.0)));
    col += mix(vec3(0.66,0.44,0.28),blood,0.37) * (0.028 + 0.08 * etch + 0.18 * shine + 0.43 * edge * edge);
    col += blood * smoothstep(0.82, 1.0, u) * (0.14 + fire * 0.64);
  } else if (kind == 3) {
    // Black vitreous, fibres around the pupil and a thin, hot inner rim.
    vec2 p = vPos.xy / 2.1;
    float r = length(p);
    float angle = atan(p.y,p.x);
    float rings = sin(31.0 * angle + 4.0 * dust + 4.0 * r + uTime * 0.5);
    float veins = 0.45 + 0.3 * rings + 0.25 * sin(75.0 * angle + length(p) * 6.0);
    float wide = max(open, fire);
    float pupil = length(p * vec2(4.0,1.0));
    float slit = smoothstep(0.51,0.59,pupil);
    float lit = 0.1 + 0.82 * wide + 0.15 * uLock;
    col = ink + blood * (0.19 + 1.4 * veins + exp(-abs(r-0.6) * 11.0) * 2.5) * lit * slit * (1.0 - smoothstep(0.57,0.9,r));
    col += blood * exp(-abs(r-0.94) * 29.0) * (0.22 + 1.8 * lit);
    col += vec3(2.9, 2.3, 1.8) * exp(-dot(p-vec2(0.21,0.29),p-vec2(0.21,0.29))*145.0);
    col *= smoothstep(-0.16,0.1,vPos.z - 1.6);
  } else if (kind == 4) {
    col = blood * (1.5 + 0.6 * sin(uTime * 2.3 + vSkin.w));
  } else if (kind == 6) {
    col += blood * smoothstep(0.5,0.93,u) * (0.26+0.24*sin(50.0*u-uTime*6.0));
  }
  col += amber * hurt * hurt * 1.6 + vec3(1.0,0.79,0.39) * uShape.z * 2.2;
  oColor = vec4(col / max(0.42,uExposure), 1.);
  oDist = length(vRel);
}`;

// One strip for light travelling down a wing, one for an expanding wave and
// one for a voice rising out of stone or water. Everything is in world space.
export const ECHO_VS = `
${PROJECT_GLSL}
uniform vec3 uFrom, uTo, uCamRight, uCamUp;
uniform vec4 uEcho;    // kind, progress, size, intensity
uniform float uTime;
out vec3 vRel;
out vec2 vUv;
out float vLight;
const float PI = 3.14159265;
const float TAU = 6.28318531;
void main() {
  const vec2 corners[6] = vec2[6](vec2(0,-1),vec2(1,-1),vec2(0,1),vec2(0,1),vec2(1,-1),vec2(1,1));
  int patchId = gl_VertexID / 6;
  float line = float(patchId / 64);
  vec2 c = corners[gl_VertexID % 6];
  float s = (float(patchId % 64) + c.x) / 64.0;
  float t = uEcho.y, size = uEcho.z;
  vLight = uEcho.w;
  vUv = vec2(s, c.y);
  if (uEcho.x < 0.5) {
    // A glow and a narrow horizontal diffraction spike.
    vUv = vec2(c.x * 2.0 - 1.0,c.y);
    vRel = uFrom + size * (uCamRight * vUv.x + uCamUp * vUv.y);
  } else if (uEcho.x < 1.5) {
    // Two curls leave the wingtips and meet in the far pupil.
    float k = mod(line,2.0) * 2.0 - 1.0;
    float u = mix(max(0.0,t-0.85), t, s);
    vec3 delta = uTo - uFrom;
    vec3 ax = normalize(cross(delta, uCamUp));
    vec3 ay = normalize(cross(ax, delta));
    float phase = u * 5.9 + line * 0.19;
    vec3 p = uFrom + u * delta + size * (k * ax * (3.0 * (1.0-u) + 5.6 * sin(PI*u)) + ay * (2.6 + 2.3*cos(phase)) * sin(PI*u));
    float spread = (line < 2.0 ? 0.57 : 0.22) * smoothstep(0.0, 0.55, s);
    vRel = p + ay * c.y * spread * size;
    vLight *= (line < 2.0 ? 1.0 : 0.6) * smoothstep(0.0,0.7,s);
  } else if (uEcho.x < 2.5) {
    // A shell of light breaks apart from the point of impact.
    float a = TAU * s;
    float r = size * (0.06 + t * (1.0 + line * 0.18) + 0.018 * sin(9.0*a+line*3.0) * t);
    vec3 dir = uCamRight * cos(a) + uCamUp * sin(a);
    vRel = uFrom + dir * (r + c.y * 0.095 * size);
    vLight *= max(0.0, 1.0 - t) * (0.57 + 0.35 * cos(a * 3.0 - t * 3.0 + line * 2.0));
  } else if (uEcho.x < 3.5) {
    // Light catches on loose strands as the note rises.
    float radius = (0.4 + 0.6 * sin(s * PI)) * size;
    float a = s * 4.5 + line * 2.4 - uTime * 0.73;
    vec3 shaft = mix(uFrom,uTo,s) + radius * vec3(cos(a),0.0,sin(a)) * 0.63;
    vRel = shaft + uCamRight * size * c.y * (line == 0.0 ? 0.88 : 0.32);
    vLight *= max(0.0,sin(PI * s)) * (0.33 + pow(0.5+0.5*sin(18.0*s-uTime*3.0+line*2.0),4.0));
  } else {
    // A head of fire and trailing threads pulled from the far wing.
    float a = line * 2.4 + s * 1.4;
    vec3 p = mix(uFrom,uTo,s);
    vRel = p + size * (c.y * uCamRight + vec3(cos(a),sin(a),sin(a*2.0))*(1.0-s)*2.5);
    vLight *= s*s;
  }
  gl_Position = project(vRel);
}`;

export const ECHO_FS = `
uniform sampler2D uSceneDist;
uniform vec4 uEcho;
uniform vec3 uTint;
uniform float uExposure;
in vec3 vRel;
in vec2 vUv;
in float vLight;
out vec4 oColor;
void main() {
  float d = length(vRel);
  float scene = abs(texelFetch(uSceneDist,ivec2(gl_FragCoord.xy),0).r);
  float fade = 1.0 - smoothstep(0.03, 0.34 + uEcho.z * 0.08, d - scene);
  if (fade < 0.01) discard;
  float shape, core;
  if (uEcho.x < 0.5) {
    float r2 = dot(vUv,vUv);
    shape = max(exp(-5.0*r2)-0.007,0.0) * 0.38;
    core = exp(-r2*76.0) + exp(-abs(vUv.y)*92.0)*max(0.0,1.0-abs(vUv.x))*0.7;
  } else {
    float v = vUv.y * vUv.y;
    shape = exp(-v*5.0) * 0.48;
    core = exp(-v*116.0);
  }
  vec3 col = uTint * (shape + core * 1.55) + core * 0.14;
  oColor = vec4(col * vLight * fade / max(0.4,uExposure),0.0);
}`;
