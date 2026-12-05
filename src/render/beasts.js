// Draws the creature that has come down from a whole figure (src/world/constellations.js): its
// seven stars leave the sky, the animal is drawn out between them, it goes by trailing its wake,
// and comes apart into stars again. It is posed here from its own clock; nothing is kept.
import { program, mesh, texture, bindTarget } from '../gl/gl.js';
import { PROJECT_GLSL } from '../shaders/world.js';
import { COMMON } from '../shaders/common.js';
import { clamp, smoothstep } from '../core/math.js';
import { skyDirections, SHAPES, ARRIVE, ABIDE } from '../world/constellations.js';
import { Sculpt, POSES } from './beast-shapes.js';
import { FRAG } from './sign-shaders.js';

// Deep colour, rim light and accent of each: silver-blue, rose-amber, gold over sea green.
const LOOKS = [
  { deep: [0.1, 0.28, 0.9], rim: [0.94, 0.99, 1.0], accent: [0.42, 0.88, 1.0], size: 1.18, pale: 0.55, day: 2.9, wake: 0.7, clear: 0 },
  { deep: [0.36, 0.11, 0.02], rim: [1.0, 0.9, 0.56], accent: [1.0, 0.6, 0.08], size: 1.24, pale: 0, day: 1.55, wake: 0.7, clear: 1.0 },
  { deep: [0.02, 0.27, 0.4], rim: [1.0, 0.92, 0.68], accent: [1.0, 0.6, 0.08], size: 1.08, pale: 0, day: 1.35, wake: 0.38, clear: 0 },
];

const BODY_VS = `
${PROJECT_GLSL}
uniform mat3 uBasis;          // right, up, forward in the world
uniform vec3 uOffset;         // its middle, from the camera
uniform vec3 uAnchors[7];
uniform float uForm;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aData;     // kind, along, across, which
out vec3 vRel, vNormal, vLocal;
out vec4 vData;
out float vReveal;
void main() {
  vLocal = aPos;
  vRel = uOffset + uBasis * aPos;
  vNormal = uBasis * aNormal;
  vData = aData;
  // It is drawn out from its stars: what is nearest to one comes first.
  float near = 1e9;
  for (int i = 0; i < 7; i++) near = min(near, distance(aPos, uAnchors[i]));
  vReveal = uForm * 2.35 - 0.15 - near / 55.0;
  gl_Position = project(vRel);
}`;

const BODY_FS = `
${FRAG}
float hash13(vec3 p) {
  uvec3 c = uvec3(ivec3(floor(p)) + 4096);
  return float(pcg(c.x ^ pcg(c.y ^ pcg(c.z)))) * (1.0 / 4294967295.0);
}
uniform vec3 uInk, uRim, uAccent;
uniform float uPale;          // how white its own colour runs where the light falls on it
uniform float uGlow;          // how strongly it shines against a day sky
uniform float uClear;         // how far it is a thing of light and not of flesh: you see into it
uniform float uEye;           // 1 for the eye
uniform vec2 uAt;             // where its own small picture sits on the screen, in pixels
in vec3 vRel, vNormal, vLocal;
in vec4 vData;
in float vReveal;
out vec4 oColor;
void main() {
  if (length(vRel) > abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy + uAt), 0).r)) discard;
  int kind = int(vData.x + 0.5);
  // At the edge of a thin strip these can run past their ends: held to them.
  float u = clamp(vData.y, 0.0, 1.0), v = clamp(vData.z, 0.0, 1.0);
  // Not yet drawn, or already gone: it ends in a ragged, flowing hem of bright specks.
  float hem = clamp(0.5 + 0.45 * gnoise(vLocal.xz * 0.21 + vLocal.y * 0.13) + 0.3 * gnoise(vLocal.zy * 0.57 - uTime * 0.4), 0.0, 1.0) * 0.3;
  if (vReveal < hem) discard;
  float edge = 1.0 - smoothstep(0.0, 0.16, vReveal - hem);
  float grain = hash13(floor(vLocal * 3.2));

  vec3 view = normalize(vRel);
  vec3 n = dot(vNormal, vNormal) > 1e-8 ? normalize(vNormal) : -view;
  if (dot(n, view) > 0.0) n = -n;
  float facing = clamp(dot(n, -view), 0.0, 1.0);
  float rim = pow(1.0 - facing, 2.2);
  float top = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
  // Slow light moving within, and small stars held in it.
  float flow = clamp(gnoise(vLocal.xz * 0.09 + vec2(uTime * 0.16, -uTime * 0.1)) + gnoise(vLocal.zy * 0.17 - vec2(uTime * 0.22, 0.0)) * 0.6, -0.6, 1.2);
  vec3 cell = floor(vLocal * 0.62);
  float h = hash13(cell);
  float star = step(0.962, h) * smoothstep(0.42, 0.08, length(fract(vLocal * 0.62) - 0.5))
    * (0.35 + 0.65 * pow(max(0.5 + 0.5 * sin(uTime * (1.4 + 2.6 * fract(h * 37.0)) + h * 91.0), 0.0), 4.0));

  vec3 ink = mix(uInk, uRim, uPale * (0.2 + 0.7 * top));
  vec3 col;
  float a;
  if (kind == 0) {
    col = ink * (0.32 + 0.5 * top + 0.34 * flow) + uAccent * smoothstep(0.05, 0.7, flow) * 0.4 + uRim * (rim * 1.55 + pow(top, 4.0) * 0.18);
    // Lit from within, brightest where you look deepest into it.
    col += uAccent * pow(facing, 3.0) * max(0.08 + 0.18 * flow, 0.0) * (1.0 - uPale * 0.6);
    // A pale body keeps its form: bluer where you look straight into it, bright at its edges.
    col = mix(col, uInk * (0.7 + 0.35 * top + 0.25 * flow), uPale * facing * facing * 0.75);
    col += uRim * star * 1.8;
    a = 0.93 + rim * 0.07;
    // Hollow of light: dark and clear in its depths, bright at every edge, with slow clouds
    // of stars moving through it.
    float cloud = max(gnoise(vLocal.yz * 0.085 + vec2(uTime * 0.09, 0.0)) + 0.5 * gnoise(vLocal.zx * 0.2 - vec2(0.0, uTime * 0.14)), 0.0);
    col = mix(col, col * (1.0 - 0.62 * facing) + uAccent * cloud * cloud * 1.5 + uRim * (rim * rim * 1.2 + star * 2.5), uClear);
    a -= uClear * 0.3 * facing * (1.0 - clamp(cloud, 0.0, 1.0));
  } else if (kind == 1) {
    // A wing: coverts bright along the front, long feathers drawn back to a soft hem.
    float quill = abs(fract(u * 17.0 + v * v * 2.6 + gnoise(vec2(u * 11.0, v * 1.3)) * 0.55) - 0.5) * 2.0;
    float row = smoothstep(0.36, 0.52, v);
    float shaft = smoothstep(0.42, 0.0, quill) * row * (0.65 + 0.7 * gnoise(vec2(u * 31.0, v * 4.0 - uTime * 0.3)));
    float cover = smoothstep(0.44, 0.0, v);
    float scale = smoothstep(0.55, 0.0, abs(fract(u * 15.0 + floor(v * 9.0) * 0.5) - 0.5)) * (1.0 - row);
    col = ink * (0.52 + 0.3 * flow + 0.42 * cover) + uAccent * (shaft * 0.32 + scale * 0.14) + uRim * (cover * 0.24 + smoothstep(0.88, 1.0, v) * 0.8 + rim * 0.3);
    col += uRim * star * 1.2;
    a = (0.99 - 0.14 * smoothstep(0.6, 1.0, v)) * (1.0 - 0.3 * smoothstep(0.8, 1.0, v) * smoothstep(0.55, 1.0, quill));
  } else if (kind == 2) {
    // A plume, a primary, a strand of mane: a bright shaft in a soft vane.
    float off = abs(v * 2.0 - 1.0);
    float shaft = smoothstep(0.34, 0.0, off);
    col = mix(ink * 0.9 + uAccent * 0.48, uRim, shaft * 0.62 + smoothstep(0.4, 1.0, u) * 0.4) + uAccent * (0.22 + 0.3 * flow);
    a = (0.96 - 0.38 * off * off) * (1.0 - 0.4 * smoothstep(0.7, 1.0, u)) * (1.0 - 0.5 * (1.0 - uPale) * step(vData.w, 99.0) * smoothstep(0.35, 1.0, u) * step(0.5, uEye));
  } else if (kind == 3) {
    col = uRim * 1.7 + uAccent * 0.25;
    a = 1.0;
  } else if (kind == 4) {
    col = uInk * 0.07 + uRim * rim * 0.1 + uRim * star * 0.9;
    a = 0.96;
  } else if (kind == 5) {
    // The iris: fine fibres out from the pupil, and slow rings.
    float fibre = gnoise(vec2(u * 190.0, v * 2.6 - uTime * 0.12)) + 0.5 * gnoise(vec2(u * 420.0, v * 5.0 + uTime * 0.2));
    float ring = smoothstep(0.1, 0.0, abs(v - 0.34 - 0.03 * sin(u * TAU * 9.0 + uTime))) ;
    col = mix(uAccent, uInk * 1.3, smoothstep(0.35, 1.0, v)) * (0.75 + 0.8 * fibre) + uRim * (ring * 0.55 + smoothstep(0.2, 0.0, v) * 0.5 + max(fibre - 0.35, 0.0) * 0.8);
    a = 0.96;
  } else {
    float round_ = pow(clamp(facing, 0.0, 1.0), 1.5);
    float mist = max(gnoise(vLocal.xy * 0.06 + vec2(uTime * 0.08, 0.0)) + 0.5 * gnoise(vLocal.yx * 0.15 - vec2(0.0, uTime * 0.11)), 0.0);
    float lidShade = smoothstep(1.0, 0.55, v);
    col = (uInk * (0.45 + 0.5 * flow) + uRim * (0.3 * round_ + star * 2.2)) * (0.45 + 0.75 * lidShade * (0.4 + 0.6 * round_)) + uAccent * smoothstep(0.82, 1.0, abs(v * 2.0 - 1.0)) * 0.35 + mix(uAccent, uRim, 0.5) * mist * mist * 0.5;
    a = 0.42 + 0.28 * (1.0 - round_) + 0.2 * clamp(mist, 0.0, 1.0);
  }
  // Brighter of itself by night, and against a bright sky more solid than light.
  vec3 lit = shine(max(col, 0.0), mix(uGlow, 0.7, uNight)) + shine(uRim, 1.1) * edge * (0.35 + 1.3 * step(0.82, grain));
  a = clamp(a * mix(1.0, 0.86, uNight), 0.0, 1.0);
  oColor = vec4(lit * a, a);
}`;

// Lays the creature over the frame, with a little of its light spilled round it.
const LAY_VS = `
uniform vec4 uBox;       // in clip space: x0, y0, x1, y1
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(mix(uBox.xy, uBox.zw, c), 0.0, 1.0);
}`;
const LAY_FS = `
uniform sampler2D uColor, uNear, uWide;     // full size, a quarter, a sixteenth
uniform float uSpill;
uniform vec2 uAt;
out vec4 oColor;
vec3 soft(sampler2D t, vec2 uv) {
  vec2 px = 1.0 / vec2(textureSize(t, 0));
  return (texture(t, uv).rgb * 2.0
    + texture(t, uv + vec2(1.4, 0.5) * px).rgb + texture(t, uv + vec2(-0.5, 1.4) * px).rgb
    + texture(t, uv + vec2(-1.4, -0.5) * px).rgb + texture(t, uv + vec2(0.5, -1.4) * px).rgb) / 6.0;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - uAt) / vec2(textureSize(uColor, 0));
  vec4 here = texture(uColor, uv);
  vec3 glow = soft(uNear, uv) * 0.55 + soft(uWide, uv) * 0.75;
  oColor = vec4(here.rgb + glow * uSpill * (1.0 - here.a * 0.82), here.a);
}`;

const COMMON_VS = `
${COMMON}
${PROJECT_GLSL}
uniform vec3 uCamPos, uCamRight, uCamUp;
uniform vec2 uTan;
uniform float uTime;
out vec3 vRel;
out vec2 vUv;
out float vAlpha;
float pixelAt(float d) { return d * uTan.y / 270.0; }
vec2 corner() {
  const vec2 c[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
  return c[gl_VertexID % 6];
}`;

// Its seven stars, wherever they are between the sky and the animal.
const STAR_VS = `
${COMMON_VS}
uniform vec4 uStars[7];    // from the camera, brightness
void main() {
  vec4 s = uStars[gl_InstanceID];
  float d = length(s.xyz);
  vec2 q = corner();
  float size = pixelAt(d) * (9.0 + 5.0 * min(s.w, 1.5)) * (0.85 + 0.15 * sin(uTime * 3.0 + float(gl_InstanceID) * 2.3));
  vRel = s.xyz + (uCamRight * q.x + uCamUp * q.y) * size;
  vUv = q;
  vAlpha = s.w;
  gl_Position = s.w > 0.003 ? project(vRel) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const STAR_FS = `
${FRAG}
uniform vec3 uRim;
in vec3 vRel;
in vec2 vUv;
in float vAlpha;
out vec4 oColor;
void main() {
  if (length(vRel) * 0.9 > abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r)) discard;
  float r2 = dot(vUv, vUv);
  float rays = exp(-abs(vUv.x) * 22.0) * exp(-abs(vUv.y) * 3.4) + exp(-abs(vUv.y) * 22.0) * exp(-abs(vUv.x) * 3.4);
  float k = (exp(-r2 * 34.0) + exp(-r2 * 6.0) * 0.2 + rays * 0.45) * max(1.0 - r2, 0.0) * vAlpha;
  oColor = vec4(shine(mix(uRim, vec3(1.0), 0.4), 1.15) * k, k * 0.3 * (1.0 - uNight));
}`;

// Lines of the figure, seen while it is being drawn out and while it comes apart.
const LINE_VS = `
${COMMON_VS}
uniform vec4 uFrom[6];
uniform vec3 uTo[6];
void main() {
  vec4 a = uFrom[gl_InstanceID];
  vec3 b = uTo[gl_InstanceID];
  vec2 q = corner();
  vec3 p = mix(a.xyz, b, mix(0.06, 0.94, q.x * 0.5 + 0.5));
  vec3 side = normalize(cross(b - a.xyz, p));
  vRel = p + side * q.y * pixelAt(length(p)) * 1.1;
  vUv = q;
  vAlpha = a.w;
  gl_Position = a.w > 0.003 ? project(vRel) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const LINE_FS = `
${FRAG}
uniform vec3 uRim;
in vec3 vRel;
in vec2 vUv;
in float vAlpha;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float k = exp(-vUv.y * vUv.y * 4.0) * vAlpha;
  oColor = vec4(shine(uRim, 0.9) * k, k * 0.25 * (1.0 - uNight));
}`;

// The wake: soft ribbons of light along the way it has come, and motes turning in them.
const WAKE_VS = `
${COMMON_VS}
uniform vec4 uTrail[48];     // world position, strength
uniform vec3 uRight;         // across the animal
uniform float uSpread, uCount;
void main() {
  int strand = gl_InstanceID;
  int seg = gl_VertexID / 6;
  vec2 q = corner();
  int i = seg + (q.x > 0.0 ? 1 : 0);
  i = min(i, int(uCount) - 1);
  float k = float(i) / 47.0;
  vec4 here = uTrail[i];
  float s = float(strand);
  float lane = (s - 2.0) * 0.5;               // -1 .. 1 across
  float t = uTime * 0.9 - k * 9.0 + s * 2.4;
  vec3 off = uRight * (lane * uSpread * (0.9 - 0.35 * k) + sin(t) * 7.0 * k) + vec3(0.0, cos(t * 1.31) * 6.0 * k + sin(t * 0.7 + s) * 3.0 - abs(lane) * 3.0, 0.0);
  vec3 p = here.xyz + off - uCamPos;
  vec3 along = uTrail[min(i + 1, int(uCount) - 1)].xyz - uTrail[max(i - 1, 0)].xyz;
  vec3 side = normalize(cross(along, p) + vec3(0.0, 1e-3, 0.0));
  float width = max((strand == 2 ? 11.0 : 6.0) * (0.4 + 1.2 * sin(min(1.0, k * 2.2 + 0.08) * 1.5708) * (1.0 - k * 0.45)), pixelAt(length(p)) * 2.4);
  vRel = p + side * q.y * width;
  vUv = vec2(k, q.y);
  // Seen end on, a ribbon would fold over itself into a bright knot: it fades there instead.
  float flat_ = smoothstep(0.12, 0.45, length(cross(normalize(along + vec3(0.0, 1e-4, 0.0)), normalize(p))));
  vAlpha = here.w * smoothstep(0.0, 0.08, k) * (1.0 - smoothstep(0.45, 1.0, k)) * smoothstep(45.0, 150.0, length(p)) * flat_;
  gl_Position = seg < int(uCount) - 1 && vAlpha >= 0.0 ? project(vRel) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const WAKE_FS = `
${FRAG}
uniform vec3 uRim, uAccent;
uniform float uAmount;
in vec3 vRel;
in vec2 vUv;
in float vAlpha;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float across = max(1.0 - vUv.y * vUv.y, 0.0);
  float streak = max(gnoise(vec2(vUv.x * 26.0 - uTime * 2.2, vUv.y * 2.2)) + 0.5, 0.0);
  float k = (across * across * 0.3 + exp(-vUv.y * vUv.y * 14.0) * 0.12) * (0.15 + 1.2 * streak) * vAlpha * uAmount;
  oColor = vec4(shine(mix(uAccent, uRim, exp(-vUv.y * vUv.y * 8.0)), 0.62) * k, k * 0.2 * (1.0 - uNight));
}`;
const MOTE_VS = `
${COMMON_VS}
uniform vec4 uTrail[48];
uniform float uCount, uAmount, uSpread;
void main() {
  int i = gl_InstanceID;
  vec4 h = hash42(ivec2(i, 17), 79u);
  float k = fract(h.x + uTime * 0.03 * (0.6 + h.w));
  float at = k * max(uCount - 1.0, 0.0);
  int j = int(at);
  vec4 here = mix(uTrail[j], uTrail[min(j + 1, int(uCount) - 1)], fract(at));
  float a = h.y * TAU + uTime * (h.z - 0.5) * 2.4;
  float r = 5.0 + h.z * uSpread * (0.4 + k);
  vec3 p = here.xyz + vec3(cos(a) * r, sin(a) * r * 0.45 - k * 9.0 * h.w, sin(a) * r) - uCamPos;
  vec2 q = corner();
  float d = length(p);
  float size = max(0.18 + 0.5 * h.w * h.w, pixelAt(d) * 1.1);
  vRel = p + (uCamRight * q.x + uCamUp * q.y) * size;
  vUv = q;
  float glint = 0.35 + 0.65 * pow(max(0.5 + 0.5 * sin(uTime * (1.5 + h.x * 3.0) + h.y * 40.0), 0.0), 3.0);
  vAlpha = uAmount * here.w * glint * (1.0 - smoothstep(0.55, 1.0, k)) * smoothstep(40.0, 110.0, d);
  gl_Position = vAlpha > 0.004 ? project(vRel) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const MOTE_FS = `
${FRAG}
uniform vec3 uRim;
in vec3 vRel;
in vec2 vUv;
in float vAlpha;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float k = max(1.0 - dot(vUv, vUv), 0.0) * vAlpha;
  oColor = vec4(shine(uRim, 0.9) * k, k * 0.3 * (1.0 - uNight));
}`;

const apply = (m, p) => [
  m[0] * p[0] + m[3] * p[1] + m[6] * p[2],
  m[1] * p[0] + m[4] * p[1] + m[7] * p[2],
  m[2] * p[0] + m[5] * p[1] + m[8] * p[2],
];

export class BeastView {
  constructor(gl) {
    this.gl = gl;
    this.programs = {
      body: program(gl, 'beast', BODY_VS, BODY_FS),
      lay: program(gl, 'beast-lay', LAY_VS, LAY_FS),
      star: program(gl, 'beast-star', STAR_VS, STAR_FS),
      line: program(gl, 'beast-line', LINE_VS, LINE_FS),
      wake: program(gl, 'beast-wake', WAKE_VS, WAKE_FS),
      mote: program(gl, 'beast-mote', MOTE_VS, MOTE_FS),
    };
    this.sculpt = new Sculpt();
    this.meshes = [null, null, null];
    this.dirs = SHAPES.map(skyDirections);
    this.empty = gl.createVertexArray();
    this.trail = new Float32Array(48 * 4);
    this.anchors = new Float32Array(21);
    this.stars = new Float32Array(28);
    this.arrived = new Float32Array(7);
    this.from = new Float32Array(24);
    this.to = new Float32Array(18);
    this.size = [0, 0];
    this.screen = [0, 0];
    this.buffers = null;
  }

  release() {
    const old = this.buffers;
    if (!old) return;
    const { gl } = this;
    gl.deleteFramebuffer(old.many);
    gl.deleteRenderbuffer(old.colour);
    gl.deleteRenderbuffer(old.depth);
    for (const c of old.copies) {
      gl.deleteFramebuffer(c.fb);
      gl.deleteTexture(c.tex.tex);
    }
    this.buffers = null;
    this.size = [0, 0];
    this.screen = [0, 0];
  }

  // Query supported MSAA sample count for RGBA16F renderbuffers; fall back to 0 (non-MSAA).
  sampleCount() {
    const { gl } = this;
    let samples = 0;
    try {
      const supported = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES);
      if (supported && supported.length) {
        for (let i = supported.length - 1; i >= 0; i--) {
          if (supported[i] >= 2 && supported[i] <= 4) { samples = supported[i]; break; }
        }
      }
    } catch { samples = 0; }
    return samples;
  }

  // A picture of its own, as large as the part of the screen it covers, a few samples to a
  // pixel so its edges are smooth, and hiding itself. It only grows, in large steps.
  target(w, h, screen) {
    const old = this.buffers;
    const same = old && this.screen[0] === screen[0] && this.screen[1] === screen[1];
    if (same && this.size[0] >= w && this.size[1] >= h) return old;
    const { gl } = this;
    const step = (v, most, was) => Math.min(most, Math.max(was, Math.ceil(v / 256) * 256));
    const wide = step(w, screen[0], same ? this.size[0] : 0), tall = step(h, screen[1], same ? this.size[1] : 0);
    if (old) this.release();
    const buildMain = (samples) => {
      const colour = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, colour);
      if (samples >= 2) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA16F, wide, tall);
      else gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA16F, wide, tall);
      const depth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      if (samples >= 2) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, wide, tall);
      else gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, wide, tall);
      const many = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, many);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      if (!ok) {
        gl.deleteFramebuffer(many);
        gl.deleteRenderbuffer(colour);
        gl.deleteRenderbuffer(depth);
        return null;
      }
      return { many, colour, depth, samples };
    };
    const requested = this.sampleCount();
    const main = (requested >= 2 && buildMain(requested)) || buildMain(0);
    if (!main) throw new Error('Beast framebuffer incomplete');
    // The resolved picture and ever smaller copies of it, for the light it spills.
    const copies = [1, 2, 4, 8, 16].map((k) => {
      const tex = texture(gl, { w: Math.max(1, Math.floor(wide / k)), h: Math.max(1, Math.floor(tall / k)), format: 'rgba16f' });
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex.tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Beast copy framebuffer incomplete');
      return { fb, tex };
    });
    this.size = [wide, tall];
    this.screen = [...screen];
    this.buffers = { ...main, copies };
    return this.buffers;
  }

  // Which way it is turned: the eye turns to whoever looks; the others fly their own way.
  basis(b, offset) {
    if (b.index === 2) {
      const l = Math.hypot(offset[0], offset[1], offset[2]) || 1;
      const turn = Math.sin(b.age * 0.29) * 0.5, tip = Math.sin(b.age * 0.21 + 1.0) * 0.14;
      const fx = -offset[0] / l, fz = -offset[2] / l;
      const f = [fx * Math.cos(turn) - fz * Math.sin(turn), -offset[1] / l * 0.6 + tip, fx * Math.sin(turn) + fz * Math.cos(turn)];
      const k = Math.hypot(...f);
      const fwd = f.map((v) => v / k);
      const right = [fwd[2], 0, -fwd[0]];
      const m = Math.hypot(...right) || 1;
      const r = right.map((v) => v / m);
      const up = [fwd[1] * r[2] - fwd[2] * r[1], fwd[2] * r[0] - fwd[0] * r[2], fwd[0] * r[1] - fwd[1] * r[0]];
      return [...r, ...up, ...fwd];
    }
    const s = Math.sin(b.face), c = Math.cos(b.face);
    const sp = Math.sin(b.pitch), cp = Math.cos(b.pitch);
    const sr = Math.sin(b.roll), cr = Math.cos(b.roll);
    const fwd = [s * cp, sp, -c * cp];
    const right0 = [c, 0, s];
    const up0 = [right0[1] * fwd[2] - right0[2] * fwd[1], right0[2] * fwd[0] - right0[0] * fwd[2], right0[0] * fwd[1] - right0[1] * fwd[0]];
    const right = right0.map((v, i) => v * cr - up0[i] * sr);
    const up = up0.map((v, i) => v * cr + right0[i] * sr);
    return [...right, ...up, ...fwd];
  }

  // Poses the body and sends it to the graphics card.
  pose(b, view, offset, basis) {
    const { gl, sculpt } = this;
    // The eye follows whoever it looks at.
    const l = Math.hypot(offset[0], offset[1], offset[2]) || 1;
    const gaze = b.index === 2
      ? [Math.sin(b.age * 0.37) * 0.55 + Math.sin(b.age * 0.91) * 0.2, -offset[1] / l - 0.15 + Math.sin(b.age * 0.53) * 0.3]
      : null;
    sculpt.reset();
    const anchors = POSES[b.index](sculpt, { beat: b.beat, stride: b.stride, time: b.age, gaze });
    let m = this.meshes[b.index];
    if (!m) {
      m = this.meshes[b.index] = mesh(gl, [
        { loc: 0, data: sculpt.position.slice(0, sculpt.v * 3), size: 3, dynamic: true },
        { loc: 1, data: sculpt.normal.slice(0, sculpt.v * 3), size: 3, dynamic: true },
        { loc: 2, data: sculpt.data.slice(0, sculpt.v * 4), size: 4, dynamic: true },
      ], sculpt.index.slice(0, sculpt.i));
    } else {
      gl.bindVertexArray(null);
      m.update(0, sculpt.position.subarray(0, sculpt.v * 3));
      m.update(1, sculpt.normal.subarray(0, sculpt.v * 3));
      m.update(2, sculpt.data.subarray(0, sculpt.v * 4));
    }
    anchors.forEach((p, i) => this.anchors.set(p, i * 3));
    return { m, anchors };
  }

  // The part of the screen it covers, in clip space.
  box(frame, offset, basis, pad) {
    const { sculpt } = this;
    const M = frame.uViewProj;
    let x0 = 1, y0 = 1, x1 = -1, y1 = -1;
    for (let i = 0; i < 8; i++) {
      const p = apply(basis, [0, 1, 2].map((a) => (i & (1 << a) ? sculpt.high[a] : sculpt.low[a])));
      const x = p[0] + offset[0], y = p[1] + offset[1], z = p[2] + offset[2];
      const w = M[3] * x + M[7] * y + M[11] * z + M[15];
      if (w < 2) return [-1, -1, 1, 1];
      const cx = (M[0] * x + M[4] * y + M[8] * z + M[12]) / w, cy = (M[1] * x + M[5] * y + M[9] * z + M[13]) / w;
      x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
    }
    return [clamp(x0 - pad, -1, 1), clamp(y0 - pad, -1, 1), clamp(x1 + pad, -1, 1), clamp(y1 + pad, -1, 1)];
  }

  // Called with premultiplied blending on; leaves it on.
  draw(frame, view, common) {
    const b = view.stars?.beast;
    if (!b) {
      if (this.buffers) this.release();
      return;
    }
    const { gl, programs } = this;
    const cam = view.camera.pos;
    const look = LOOKS[b.index];
    const colours = { uInk: look.deep, uRim: look.rim, uAccent: look.accent, uPale: look.pale, uGlow: look.day, uClear: look.clear, uEye: b.index === 2 ? 1 : 0 };
    const offset = [b.x - cam[0], b.y - cam[1], b.z - cam[2]];
    const turned = this.basis(b, offset);
    const basis = turned.map((v) => v * look.size);
    const { m, anchors } = this.pose(b, view, offset, basis);
    // How much of the animal is there, and how far its stars have come down.
    const leaving = b.age - ARRIVE - ABIDE;
    const come = leaving > 0 ? 1 - smoothstep(2, 9, leaving) : smoothstep(0, ARRIVE * 0.62, b.age);
    const body = leaving > 0 ? 1 - smoothstep(0, 6, leaving) : smoothstep(ARRIVE * 0.4, ARRIVE, b.age);

    const right = [turned[0], turned[1], turned[2]];
    const spread = [46, 15, 30][b.index];
    const count = b.trail.length;
    if (count > 2 && body > 0.01) {
      for (let i = 0; i < 48; i++) {
        const p = b.trail[Math.min(i, count - 1)];
        this.trail.set([p[0], p[1], p[2], 1], i * 4);
      }
      // The newest point is the animal itself, so the wake never lags behind it.
      this.trail.set([b.x - Math.sin(b.yaw) * 30, b.y, b.z + Math.cos(b.yaw) * 30, 1], 0);
      gl.bindVertexArray(this.empty);
      const wake = { uTrail: this.trail, uRight: right, uSpread: spread, uCount: count, uAmount: body * look.wake };
      programs.wake.use(frame, common, colours, wake);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 47 * 6, 5);
      programs.mote.use(frame, common, colours, wake);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 640);
    }

    if (b.form > 0.004) {
      const prevTarget = gl._target;
      const w = prevTarget ? prevTarget.w : gl.drawingBufferWidth;
      const h = prevTarget ? prevTarget.h : gl.drawingBufferHeight;
      const box = this.box(frame, offset, basis, 150 / h);
      const x = Math.floor((box[0] * 0.5 + 0.5) * w), y = Math.floor((box[1] * 0.5 + 0.5) * h);
      const wide = Math.min(w - x, Math.ceil((box[2] * 0.5 + 0.5) * w) - x), tall = Math.min(h - y, Math.ceil((box[3] * 0.5 + 0.5) * h) - y);
      if (wide > 0 && tall > 0) {
        const buffers = this.target(wide, tall, [w, h]);
        const { copies } = buffers;
        gl.bindFramebuffer(gl.FRAMEBUFFER, buffers.many);
        // The whole screen's view, shifted so that its part lands at the corner of the picture.
        gl.viewport(-x, -y, w, h);
        gl.disable(gl.BLEND);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LESS);
        gl.depthMask(true);
        gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
        gl.clearBufferfv(gl.DEPTH, 0, [1]);
        programs.body.use(frame, common, colours, { uBasis: basis, uOffset: offset, uAnchors: this.anchors, uForm: body, uAt: [x, y] });
        m.draw();
        gl.disable(gl.DEPTH_TEST);
        for (const c of copies) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, c.fb);
          gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
        }
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, buffers.many);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, copies[0].fb);
        gl.blitFramebuffer(0, 0, wide, tall, 0, 0, wide, tall, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
        // Halved again and again, each pixel the mean of four.
        for (let i = 1; i < copies.length; i++) {
          const a = copies[i - 1].tex, c = copies[i].tex;
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, copies[i - 1].fb);
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, copies[i].fb);
          gl.blitFramebuffer(0, 0, a.w, a.h, 0, 0, c.w, c.h, gl.COLOR_BUFFER_BIT, gl.LINEAR);
        }
        bindTarget(gl, prevTarget);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        programs.lay.use({ uColor: copies[0].tex, uNear: copies[2].tex, uWide: copies[4].tex, uBox: box, uAt: [x, y], uSpill: 0.55 + 0.4 * view.sky.night });
        gl.bindVertexArray(this.empty);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }

    // The seven stars: out of the figure in the sky, down to their places in the animal.
    const dirs = this.dirs[b.index];
    for (let i = 0; i < 7; i++) {
      const to = apply(basis, anchors[i]).map((v, k) => v + offset[k]);
      const far = Math.hypot(...to) || 1;
      const k = smoothstep(i * 0.05, 0.68 + i * 0.05, come);
      const dir = dirs[i].map((v, a) => v + (to[a] / far - v) * k);
      const len = Math.hypot(...dir) || 1;
      const dist = Math.exp(Math.log(40000) * (1 - k) + Math.log(far) * k);
      const settled = smoothstep(0.55, 1, body);
      const bright = smoothstep(0, 1.4, b.age) * (leaving > 0 ? 1 - smoothstep(6.5, 9, leaving) : 1) * (1.4 - 0.9 * settled);
      this.stars.set([dir[0] / len * dist, dir[1] / len * dist, dir[2] / len * dist, bright], i * 4);
      this.arrived[i] = k * k * k * k * k * k;
    }
    const drawing = clamp(come * 1.6 - 0.4) * (1 - smoothstep(0.55, 0.98, body)) + 0.07 * body;
    SHAPES[b.index].lines.forEach(([a, c], i) => {
      this.from.set([this.stars[a * 4], this.stars[a * 4 + 1], this.stars[a * 4 + 2], drawing * 0.55 * this.arrived[a] * this.arrived[c]], i * 4);
      this.to.set([this.stars[c * 4], this.stars[c * 4 + 1], this.stars[c * 4 + 2]], i * 3);
    });
    gl.bindVertexArray(this.empty);
    programs.line.use(frame, common, colours, { uFrom: this.from, uTo: this.to });
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, SHAPES[b.index].lines.length);
    programs.star.use(frame, common, colours, { uStars: this.stars });
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 7);
  }
}
