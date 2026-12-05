// From scene light to the screen: steadying, bloom, shafts of light and the final grade.
import { COMMON } from './common.js';

export const TAA_FS = `
${COMMON}
uniform sampler2D uCurrent;
uniform sampler2D uDist;
uniform sampler2D uHistory;
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform vec3 uCamDelta;        // camera motion since the last frame
uniform mat4 uPrevViewProj;
uniform float uReset;
in vec2 vUv;
out vec4 oColor;

vec3 toYCoCg(vec3 c) { return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25))); }
vec3 fromYCoCg(vec3 c) { return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }
vec3 squash(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }
vec3 unsquash(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-4); }

// Sharp history lookup (Catmull-Rom with five taps).
vec3 history(vec2 uv) {
  vec2 size = vec2(textureSize(uHistory, 0));
  vec2 p = uv * size, c = floor(p - 0.5) + 0.5, f = p - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t0 = (c - 1.0) / size, t3 = (c + 2.0) / size, t12 = (c + w2 / w12) / size;
  vec3 s = texture(uHistory, vec2(t12.x, t0.y)).rgb * (w12.x * w0.y)
         + texture(uHistory, vec2(t0.x, t12.y)).rgb * (w0.x * w12.y)
         + texture(uHistory, vec2(t12.x, t12.y)).rgb * (w12.x * w12.y)
         + texture(uHistory, vec2(t3.x, t12.y)).rgb * (w3.x * w12.y)
         + texture(uHistory, vec2(t12.x, t3.y)).rgb * (w12.x * w3.y);
  float w = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return max(s / w, 0.0);
}

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec2 texel = 1.0 / vec2(textureSize(uCurrent, 0));
  vec3 cur = toYCoCg(squash(texelFetch(uCurrent, px, 0).rgb));
  vec3 m1 = vec3(0.0), m2 = vec3(0.0);
  float nearest = 1e9, signedNearest = 1e9;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      ivec2 q = clamp(px + ivec2(i, j), ivec2(0), textureSize(uCurrent, 0) - 1);
      vec3 s = toYCoCg(squash(texelFetch(uCurrent, q, 0).rgb));
      m1 += s; m2 += s * s;
      float d = texelFetch(uDist, q, 0).r;
      if (abs(d) < nearest) { nearest = abs(d); signedNearest = d; }
    }
  }
  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  // A negative distance marks the traveller, who moves with the camera.
  vec3 rel = rd * nearest + (signedNearest < 0.0 ? vec3(0.0) : uCamDelta);
  vec4 clip = uPrevViewProj * vec4(rel, 1.0);
  vec2 prevUv = vUv + (clip.xy / clip.w * 0.5 + 0.5) - (vUv - uJitter * 0.5);
  if (uReset > 0.5 || clip.w <= 0.0 || any(lessThan(prevUv, texel)) || any(greaterThan(prevUv, 1.0 - texel))) {
    oColor = vec4(unsquash(fromYCoCg(cur)), 1.0);
    return;
  }
  vec3 mean = m1 / 9.0, dev = sqrt(max(m2 / 9.0 - mean * mean, 0.0));
  float motion = length((prevUv - vUv) / texel);
  float width = mix(1.5, 0.9, clamp(motion / 20.0, 0.0, 1.0));
  vec3 hist = toYCoCg(squash(history(prevUv)));
  vec3 d = hist - mean;
  vec3 extent = dev * width + 0.002;
  vec3 over = abs(d) / extent;
  float k = max(over.x, max(over.y, over.z));
  if (k > 1.0) hist = mean + d / k;
  float blend = mix(0.075, 0.22, clamp(motion / 40.0, 0.0, 1.0));
  if (signedNearest < 0.0) blend = 0.3;
  oColor = vec4(unsquash(fromYCoCg(mix(hist, cur, blend))), 1.0);
}`;

export const BLOOM_DOWN_FS = `
uniform sampler2D uSource;
uniform float uFirst;
in vec2 vUv;
out vec4 oColor;
vec3 tap(vec2 uv) {
  vec3 c = texture(uSource, uv).rgb;
  if (uFirst > 0.5) c = min(c, vec3(260.0)) / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722)) * 0.06);
  return c;
}
void main() {
  vec2 t = 1.0 / vec2(textureSize(uSource, 0));
  vec3 s = tap(vUv) * 0.125;
  s += (tap(vUv + t * vec2(-1.0, -1.0)) + tap(vUv + t * vec2(1.0, -1.0)) + tap(vUv + t * vec2(-1.0, 1.0)) + tap(vUv + t * vec2(1.0, 1.0))) * 0.125;
  s += (tap(vUv + t * vec2(-2.0, 0.0)) + tap(vUv + t * vec2(2.0, 0.0)) + tap(vUv + t * vec2(0.0, -2.0)) + tap(vUv + t * vec2(0.0, 2.0))) * 0.0625;
  s += (tap(vUv + t * vec2(-2.0, -2.0)) + tap(vUv + t * vec2(2.0, -2.0)) + tap(vUv + t * vec2(-2.0, 2.0)) + tap(vUv + t * vec2(2.0, 2.0))) * 0.03125;
  oColor = vec4(s, 1.0);
}`;

export const BLOOM_UP_FS = `
uniform sampler2D uLow;
uniform sampler2D uHigh;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec2 t = 1.0 / vec2(textureSize(uLow, 0));
  vec3 s = texture(uLow, vUv).rgb * 4.0;
  s += (texture(uLow, vUv + vec2(t.x, 0.0)).rgb + texture(uLow, vUv - vec2(t.x, 0.0)).rgb + texture(uLow, vUv + vec2(0.0, t.y)).rgb + texture(uLow, vUv - vec2(0.0, t.y)).rgb) * 2.0;
  s += texture(uLow, vUv + t).rgb + texture(uLow, vUv - t).rgb + texture(uLow, vUv + vec2(t.x, -t.y)).rgb + texture(uLow, vUv + vec2(-t.x, t.y)).rgb;
  vec3 high = texture(uHigh, vUv).rgb;
  oColor = vec4((s / 16.0 + high) * 0.5, 1.0);
}`;

// Tiny 1x1 temporally-smoothed auto-exposure pass (replaces 15-tap log() per full-res pixel).
export const EXPOSURE_FS = `
uniform sampler2D uGlance;
uniform sampler2D uPrevAdapt;
uniform float uExposure;
uniform float uNight;
uniform float uReset;
uniform float uAdaptRate;
in vec2 vUv;
out vec4 oColor;
void main() {
  float seen = 0.0;
  for (int j = 0; j < 3; j++) for (int i = 0; i < 5; i++) {
    vec3 s = texture(uGlance, (vec2(float(i), float(j)) + 0.5) / vec2(5.0, 3.0)).rgb;
    seen += log(max(dot(s, vec3(0.2126, 0.7152, 0.0722)), 0.0) + 0.002);
  }
  float target = clamp(pow(0.2 / max(exp(seen / 15.0) * uExposure, 0.001), 0.42), 0.78, mix(1.9, 1.15, uNight));
  float prev = texelFetch(uPrevAdapt, ivec2(0, 0), 0).r;
  float adapt = (uReset > 0.5 || prev <= 0.001) ? target : mix(prev, target, clamp(uAdaptRate, 0.0, 1.0));
  oColor = vec4(adapt, 0.0, 0.0, 1.0);
}`;

export const SHAFT_MASK_FS = `
uniform sampler2D uColor;
uniform sampler2D uDist;
uniform vec2 uSunUv;
uniform float uAspect;
in vec2 vUv;
out vec4 oColor;
void main() {
  float sky = step(60000.0, abs(texture(uDist, vUv).r));
  vec2 d = (vUv - uSunUv) * vec2(uAspect, 1.0);
  float near = exp(-dot(d, d) * 7.0);
  vec3 c = min(texture(uColor, vUv).rgb, vec3(34.0));
  oColor = vec4(c * sky * near, 1.0);
}`;

export const SHAFT_BLUR_FS = `
uniform sampler2D uSource;
uniform vec2 uSunUv;
uniform float uSpread;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec2 step_ = (uSunUv - vUv) * uSpread / 18.0;
  vec3 s = vec3(0.0);
  vec2 uv = vUv;
  float w = 1.0, total = 0.0;
  for (int i = 0; i < 18; i++) {
    s += texture(uSource, uv).rgb * w;
    total += w;
    w *= 0.93;
    uv += step_;
  }
  oColor = vec4(s / total, 1.0);
}`;

export const FINAL_FS = `
${COMMON}
uniform sampler2D uColor;
uniform sampler2D uBloom;
uniform sampler2D uShafts;
uniform float uExposure;
uniform sampler2D uAdapt;
uniform float uShaftAmount;
uniform float uRush;        // 0..1 sense of speed
uniform float uFade;        // 0 black, 1 clear
uniform float uFlash;
uniform float uNight;
uniform float uFrame;
uniform float uDread;       // something is wrong
uniform float uCaught;      // the moment of being taken
uniform float uWarp;        // 0..1: how far a run on hooves bends the picture
uniform vec2 uWarpAt;       // where on the screen that run is heading
uniform vec3 uRipple;       // a ring going out from there: radius, width, power
uniform float uHeat;        // 0: the run burns gold; 1: blue-white
uniform float uTime;
uniform vec2 uResolution;
in vec2 vUv;
out vec4 oColor;

vec3 contrast(vec3 x) {
  vec3 x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
// AgX display transform, with a warmer and fuller look.
vec3 display(vec3 c) {
  const mat3 inset = mat3(0.842479, 0.0423282, 0.0423757, 0.0784336, 0.878469, 0.0784336, 0.0792237, 0.0791661, 0.879143);
  const mat3 outset = mat3(1.19688, -0.052897, -0.052972, -0.098021, 1.15190, -0.098043, -0.099030, -0.098961, 1.15107);
  c = inset * max(c, 0.0);
  c = clamp((log2(max(c, 1e-10)) + 12.47393) / (4.026069 + 12.47393), 0.0, 1.0);
  c = contrast(c);
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = pow(max(c, 0.0), vec3(1.22));
  float l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = l2 + (c - l2) * 1.30;
  return clamp(outset * c, 0.0, 1.0);
}

void main() {
  vec2 uv = vUv;
  vec2 center = vUv - 0.5;
  float edge = dot(center, center);
  // A run with no top speed bends the picture round the point it is heading for: the middle
  // is drawn nearer and the rim gathers in more of the world, so that straight things bow
  // and everything streams out from that point. Each doubling of the pace, and each blow,
  // sends a ring out through it. Nothing is ever read from outside the frame.
  vec2 at = vec2(0.5);
  float lines = 0.0, rim = 0.0;
  bool bent = uWarp > 0.002 || uRipple.z > 0.002;
  if (bent) {
    at = uWarpAt;
    vec2 shape = vec2(uResolution.x / uResolution.y, 1.0);
    vec2 c = (vUv - at) * shape;
    float r = length(c);
    vec2 far = max(at, 1.0 - at) * shape;
    float k = uWarp * 0.56;
    float bow = (1.0 + k * r * r) / (1.0 + k * dot(far, far));
    float d = (r - uRipple.x) / uRipple.y;
    rim = uRipple.z * exp(-d * d);
    uv = at + c * bow * (1.0 - 0.09 * rim) / shape;
    // And the land itself rounds away to either side, as a world does when it is being run
    // round: the faster, the smaller it looks.
    uv.y += uWarp * uWarp * 0.27 * c.x * c.x * 4.0 * uv.y * (1.0 - uv.y);
    // Thin lines of the speed itself, out toward the rim: the same along each ray.
    float n = gnoise(c / max(r, 1e-4) * 21.0 + vec2(uTime * 2.3, -uTime * 1.7));
    lines = smoothstep(0.42, 0.9, n) * smoothstep(0.3, 1.0, r) * uWarp;
  }
  vec2 from = uv - at;
  vec3 col;
  if (uRush > 0.01 || bent) {
    float amount = uRush * smoothstep(0.03, 0.42, edge) * 0.085 + uWarp * (0.14 + 0.1 * uWarp) * smoothstep(0.015, 0.34, dot(from, from));
    vec3 s = vec3(0.0);
    float j = ign(gl_FragCoord.xy, uFrame);
    for (int i = 0; i < 8; i++) {
      float k = (float(i) + j) / 8.0;
      vec2 q = at + from * (1.0 - amount * k);
      s.r += texture(uColor, at + from * (1.0 - amount * k * 1.12)).r;
      s.g += texture(uColor, q).g;
      s.b += texture(uColor, at + from * (1.0 - amount * k * 0.88)).b;
    }
    col = s / 8.0;
  } else {
    // A gentle sharpen to win back what the steadying filter softens.
    vec2 t = 1.0 / vec2(textureSize(uColor, 0));
    vec3 c = texture(uColor, uv).rgb;
    vec3 around = (texture(uColor, uv + vec2(t.x, 0.0)).rgb + texture(uColor, uv - vec2(t.x, 0.0)).rgb
                 + texture(uColor, uv + vec2(0.0, t.y)).rgb + texture(uColor, uv - vec2(0.0, t.y)).rgb) * 0.25;
    col = max(c + clamp(c - around, -c * 0.22, c * 0.22) * 0.65, 0.0);
  }
  vec3 bloom = texture(uBloom, uv).rgb;
  col = mix(col, bloom, 0.045);
  col += texture(uShafts, uv).rgb * uShaftAmount;
  float adapt = texelFetch(uAdapt, ivec2(0, 0), 0).r;
  col *= uExposure * adapt;
  col *= 1.0 - edge * mix(0.34, 0.75, max(uRush, uWarp * 0.8));
  vec3 out_ = display(col);
  // A little more life in the quieter colours, and a touch more bite between light and shade.
  float dull = 1.0 - (max(out_.r, max(out_.g, out_.b)) - min(out_.r, min(out_.g, out_.b)));
  out_ = clamp(mix(vec3(dot(out_, vec3(0.2126, 0.7152, 0.0722))), out_, 1.0 + 0.2 * dull * dull * (1.0 - 0.6 * uNight)), 0.0, 1.0);
  out_ = mix(out_, out_ * out_ * (3.0 - 2.0 * out_), 0.11 * (1.0 - uNight));
  // The deepest shade opens a little, so that an understory is not one black mass.
  float murk = 1.0 - smoothstep(0.03, 0.3, dot(out_, vec3(0.2126, 0.7152, 0.0722)));
  out_ = pow(out_, vec3(1.0 - 0.11 * murk * (1.0 - uNight)));
  // Shadows lean cool, highlights warm.
  float l = dot(out_, vec3(0.2126, 0.7152, 0.0722));
  out_ += vec3(-0.012, 0.002, 0.022) * (1.0 - smoothstep(0.0, 0.5, l)) * (1.0 - uNight * 0.5);
  out_ += vec3(0.020, 0.008, -0.014) * smoothstep(0.45, 0.95, l);
  if (bent) out_ += mix(vec3(1.0, 0.8, 0.5), vec3(0.7, 0.86, 1.0), uHeat) * (lines * (0.1 + 0.45 * uWarp * uWarp) + rim * 0.2) * (1.0 - 0.5 * uNight);
  if (uDread > 0.001) {
    float grey = dot(out_, vec3(0.2126, 0.7152, 0.0722));
    out_ = mix(out_, vec3(grey) * vec3(0.9, 1.02, 1.04), uDread * 0.68);
    out_ *= 1.0 - edge * uDread * (1.25 + 0.2 * sin(uTime * 2.1));
  }
  if (uCaught > 0.001) {
    float close = smoothstep(0.95 - uCaught * 1.05, 1.05 - uCaught * 0.8, length(center) * 1.5 + gnoise(center * 9.0 + uTime) * 0.12);
    out_ = mix(out_, vec3(0.09, 0.0, 0.008) * (1.0 - uCaught), close * min(uCaught * 1.6, 1.0));
    out_ *= 1.0 - smoothstep(0.62, 1.0, uCaught);
  }
  out_ = mix(out_, vec3(1.0, 0.96, 0.88), uFlash);
  out_ *= uFade;
  float grain = ign(gl_FragCoord.xy, uFrame) - 0.5;
  out_ += grain * (1.4 / 255.0 + 0.012 * (1.0 - l) * l);
  oColor = vec4(out_, 1.0);
}`;
