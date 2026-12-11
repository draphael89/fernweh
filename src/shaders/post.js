// From scene light to the screen: depth-aware TAA, Karis soft-knee bloom, temporal eye adaptation,
// shafts of light, FidelityFX CAS and the final AgX grade.
import { COMMON } from './common.js';
import { UNBOUND } from '../world/edits.js';

export const TAA_FS = `
${COMMON}
uniform sampler2D uCurrent;
uniform sampler2D uDist;
uniform sampler2D uHistory;
uniform sampler2D uPrevDist;
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform vec3 uCamDelta;        // camera motion since the last frame
uniform mat4 uPrevViewProj;
uniform float uReset;
uniform vec2 uRenderSize;
uniform vec2 uPrevUvScale;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;

vec3 toYCoCg(vec3 c) { return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25))); }
vec3 fromYCoCg(vec3 c) { return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }
vec3 squash(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }
vec3 unsquash(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-4); }

// Sharp history lookup (Catmull-Rom 5-tap) with tone-squashing inside each tap to eliminate HDR ringing.
vec3 historySquashed(vec2 uv) {
  vec2 size = vec2(textureSize(uHistory, 0));
  vec2 maxUv = uPrevUvScale - 0.5 / size;
  vec2 p = uv * uPrevUvScale * size, c = floor(p - 0.5) + 0.5, f = p - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 t0 = clamp((c - 1.0) / size, 0.5 / size, maxUv);
  vec2 t3 = clamp((c + 2.0) / size, 0.5 / size, maxUv);
  vec2 t12 = clamp((c + w2 / w12) / size, 0.5 / size, maxUv);
  vec3 s = squash(texture(uHistory, vec2(t12.x, t0.y)).rgb) * (w12.x * w0.y)
         + squash(texture(uHistory, vec2(t0.x, t12.y)).rgb) * (w0.x * w12.y)
         + squash(texture(uHistory, vec2(t12.x, t12.y)).rgb) * (w12.x * w12.y)
         + squash(texture(uHistory, vec2(t3.x, t12.y)).rgb) * (w3.x * w12.y)
         + squash(texture(uHistory, vec2(t12.x, t3.y)).rgb) * (w12.x * w3.y);
  float w = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return clamp(s / w, vec3(0.0), vec3(0.9995));
}

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  ivec2 lim = ivec2(uRenderSize) - 1;
  vec2 texel = 1.0 / uRenderSize;
  float centerSigned = texelFetch(uDist, px, 0).r;
  oDist = centerSigned;
  bool isHero = centerSigned < 0.0;

  vec3 cur = toYCoCg(squash(texelFetch(uCurrent, px, 0).rgb));
  vec3 m1 = vec3(0.0), m2 = vec3(0.0);
  float nearestWorld = 1e9;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      ivec2 q = clamp(px + ivec2(i, j), ivec2(0), lim);
      vec3 s = toYCoCg(squash(texelFetch(uCurrent, q, 0).rgb));
      m1 += s; m2 += s * s;
      float d = texelFetch(uDist, q, 0).r;
      // Never dilate negative hero depth onto background world pixels (fixes 1-px silhouette halo).
      if (d >= 0.0 && d < nearestWorld) nearestWorld = d;
    }
  }
  float reprojectDist = isHero ? abs(centerSigned) : (nearestWorld < 1e8 ? nearestWorld : abs(centerSigned));
  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  vec3 rel = rd * reprojectDist + (isHero ? vec3(0.0) : uCamDelta);
  vec4 clip = uPrevViewProj * vec4(rel, 1.0);
  vec2 prevUv = vUv + (clip.xy / clip.w * 0.5 + 0.5) - (vUv - uJitter * 0.5);
  if (uReset > 0.5 || clip.w <= 0.0 || any(lessThan(prevUv, texel)) || any(greaterThan(prevUv, 1.0 - texel))) {
    oColor = vec4(unsquash(fromYCoCg(cur)), 1.0);
    return;
  }
  vec3 mean = m1 / 9.0, dev = sqrt(max(m2 / 9.0 - mean * mean, 0.0));
  float motion = length((prevUv - vUv) / texel);
  // Depth disocclusion only occurs under real screen-space motion; when still, depth flips come from
  // sub-pixel Halton jitter or screen-door dither and must accumulate cleanly rather than flickering.
  vec2 dTex = 0.5 / vec2(textureSize(uPrevDist, 0));
  float prevD = abs(textureLod(uPrevDist, clamp(prevUv * uPrevUvScale, dTex, uPrevUvScale - dTex), 0.0).r);
  float expD = length(rel);
  float relDiff = abs(prevD - expD) / max(min(prevD, expD), 1.0);
  float disocc = isHero ? 0.0 : smoothstep(0.12, 0.36, relDiff) * smoothstep(0.35, 1.5, motion);
  float width = mix(mix(1.5, 0.9, clamp(motion / 20.0, 0.0, 1.0)), 0.55, disocc);
  vec3 hist = toYCoCg(historySquashed(prevUv));
  vec3 d = hist - mean;
  vec3 extent = dev * width + 0.002;
  vec3 over = abs(d) / extent;
  float k = max(over.x, max(over.y, over.z));
  if (k > 1.0) hist = mean + d / k;
  float blend = mix(0.075, 0.22, clamp(motion / 40.0, 0.0, 1.0));
  blend = mix(blend, 0.72, disocc);
  if (isHero) blend = 0.56;
  oColor = vec4(unsquash(fromYCoCg(mix(hist, cur, blend))), 1.0);
}`;

// 13-tap Karis-weighted soft-knee HDR bloom downsample; alpha carries unthresholded log-luminance for eye adaptation.
export const BLOOM_DOWN_FS = `
uniform sampler2D uSource;
uniform float uFirst;
uniform vec2 uSrcScale;
in vec2 vUv;
out vec4 oColor;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

vec4 tapFirst(vec2 uv, vec2 lim, float w, inout float karisW, inout float logLum) {
  vec3 c = max(texture(uSource, clamp(uv, vec2(0.0), lim)).rgb, 0.0);
  float l = dot(c, LUMA);
  logLum += log(l + 0.002) * w;
  // Smooth Karis soft-knee HDR extraction (thresh = 0.85, knee = 0.65) kills daytime midtone washout & fireflies.
  const float thresh = 0.85;
  const float knee = 0.65;
  float rq = clamp(l - (thresh - knee), 0.0, 2.0 * knee);
  rq = (rq * rq) / (4.0 * knee + 1e-5);
  float factor = max(rq, l - thresh) / max(l, 1e-5);
  vec3 b = min(c, vec3(180.0)) * factor;
  float kw = w / (1.0 + l);
  karisW += kw;
  return vec4(b * kw, 0.0);
}

vec4 tapPlain(vec2 uv, vec2 lim) {
  return texture(uSource, clamp(uv, vec2(0.0), lim));
}

void main() {
  vec2 t = 1.0 / vec2(textureSize(uSource, 0));
  vec2 lim = uSrcScale - t * 0.5;
  vec2 uv = vUv * uSrcScale;
  if (uFirst > 0.5) {
    float kw = 0.0, ll = 0.0;
    vec3 s = vec3(0.0);
    s += tapFirst(uv, lim, 0.125, kw, ll).rgb;
    s += tapFirst(uv + t * vec2(-1.0, -1.0), lim, 0.125, kw, ll).rgb;
    s += tapFirst(uv + t * vec2( 1.0, -1.0), lim, 0.125, kw, ll).rgb;
    s += tapFirst(uv + t * vec2(-1.0,  1.0), lim, 0.125, kw, ll).rgb;
    s += tapFirst(uv + t * vec2( 1.0,  1.0), lim, 0.125, kw, ll).rgb;
    s += tapFirst(uv + t * vec2(-2.0,  0.0), lim, 0.0625, kw, ll).rgb;
    s += tapFirst(uv + t * vec2( 2.0,  0.0), lim, 0.0625, kw, ll).rgb;
    s += tapFirst(uv + t * vec2( 0.0, -2.0), lim, 0.0625, kw, ll).rgb;
    s += tapFirst(uv + t * vec2( 0.0,  2.0), lim, 0.0625, kw, ll).rgb;
    s += tapFirst(uv + t * vec2(-2.0, -2.0), lim, 0.03125, kw, ll).rgb;
    s += tapFirst(uv + t * vec2( 2.0, -2.0), lim, 0.03125, kw, ll).rgb;
    s += tapFirst(uv + t * vec2(-2.0,  2.0), lim, 0.03125, kw, ll).rgb;
    s += tapFirst(uv + t * vec2( 2.0,  2.0), lim, 0.03125, kw, ll).rgb;
    oColor = vec4(s / max(kw, 1e-5), ll);
    return;
  }
  vec4 s = tapPlain(uv, lim) * 0.125;
  s += (tapPlain(uv + t * vec2(-1.0, -1.0), lim) + tapPlain(uv + t * vec2(1.0, -1.0), lim) + tapPlain(uv + t * vec2(-1.0, 1.0), lim) + tapPlain(uv + t * vec2(1.0, 1.0), lim)) * 0.125;
  s += (tapPlain(uv + t * vec2(-2.0, 0.0), lim) + tapPlain(uv + t * vec2(2.0, 0.0), lim) + tapPlain(uv + t * vec2(0.0, -2.0), lim) + tapPlain(uv + t * vec2(0.0, 2.0), lim)) * 0.0625;
  s += (tapPlain(uv + t * vec2(-2.0, -2.0), lim) + tapPlain(uv + t * vec2(2.0, -2.0), lim) + tapPlain(uv + t * vec2(-2.0, 2.0), lim) + tapPlain(uv + t * vec2(2.0, 2.0), lim)) * 0.03125;
  oColor = s;
}`;

export const BLOOM_UP_FS = `
uniform sampler2D uSource;
uniform vec2 uSrcScale;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec2 t = 1.0 / vec2(textureSize(uSource, 0));
  vec2 lim = uSrcScale - t * 0.5;
  vec2 uv = vUv * uSrcScale;
  vec3 s = texture(uSource, clamp(uv, vec2(0.0), lim)).rgb * 4.0;
  s += (texture(uSource, clamp(uv + vec2(t.x, 0.0), vec2(0.0), lim)).rgb + texture(uSource, clamp(uv - vec2(t.x, 0.0), vec2(0.0), lim)).rgb
      + texture(uSource, clamp(uv + vec2(0.0, t.y), vec2(0.0), lim)).rgb + texture(uSource, clamp(uv - vec2(0.0, t.y), vec2(0.0), lim)).rgb) * 2.0;
  s += texture(uSource, clamp(uv + t, vec2(0.0), lim)).rgb + texture(uSource, clamp(uv - t, vec2(0.0), lim)).rgb
     + texture(uSource, clamp(uv + vec2(t.x, -t.y), vec2(0.0), lim)).rgb + texture(uSource, clamp(uv + vec2(-t.x, t.y), vec2(0.0), lim)).rgb;
  oColor = vec4(s / 16.0, 1.0);
}`;

// 1x1 temporal eye adaptation pass reading unthresholded scene log-luminance from bloom[5].a.
export const ADAPT_FS = `
uniform sampler2D uGlance;
uniform sampler2D uPrevAdapt;
uniform vec2 uGlanceScale;
uniform float uExposure, uNight, uDt, uImmediate;
out vec4 oColor;
void main() {
  float seen = 0.0;
  for (int j = 0; j < 3; j++) for (int i = 0; i < 5; i++) {
    seen += textureLod(uGlance, (vec2(float(i), float(j)) + 0.5) / vec2(5.0, 3.0) * uGlanceScale, 0.0).a;
  }
  float target = clamp(pow(0.2 / max(exp(seen / 15.0) * uExposure, 0.001), 0.42), 0.78, mix(1.9, 1.15, uNight));
  float prev = texelFetch(uPrevAdapt, ivec2(0), 0).r;
  float adapt = (uImmediate > 0.5 || prev < 0.01)
    ? target
    : mix(prev, target, 1.0 - exp(-clamp(uDt, 0.0, 0.25) * (target > prev ? 1.2 : 2.4)));
  oColor = vec4(adapt, 0.0, 0.0, 1.0);
}`;

export const SHAFT_MASK_FS = `
uniform sampler2D uColor;
uniform sampler2D uDist;
uniform vec2 uSunUv;
uniform float uAspect;
uniform vec2 uUvScale;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec2 suv = vUv * uUvScale;
  float sky = step(60000.0, abs(texture(uDist, suv).r));
  vec2 d = (vUv - uSunUv) * vec2(uAspect, 1.0);
  float near = exp(-dot(d, d) * 5.2);
  vec3 c = min(texture(uColor, suv).rgb, vec3(34.0));
  oColor = vec4(c * sky * near, 1.0);
}`;

export const SHAFT_BLUR_FS = `
uniform sampler2D uSource;
uniform vec2 uSunUv;
uniform float uSpread;
uniform vec2 uSrcScale;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec2 t = 1.0 / vec2(textureSize(uSource, 0));
  vec2 lim = uSrcScale - t * 0.5;
  vec2 step_ = (uSunUv - vUv) * uSpread / 18.0;
  vec3 s = vec3(0.0);
  vec2 uv = vUv;
  float w = 1.0, total = 0.0;
  for (int i = 0; i < 18; i++) {
    s += texture(uSource, clamp(uv * uSrcScale, vec2(0.0), lim)).rgb * w;
    total += w;
    w *= 0.93;
    uv += step_;
  }
  oColor = vec4(s / total, 1.0);
}`;

// Kept exported for compatibility; FINAL_FS reads the 1x1 uAdapt texture directly so FULLSCREEN_VS works too.
export const FINAL_VS = `
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FINAL_MADE = `
${COMMON}
uniform sampler2D uColor;
uniform sampler2D uBloom;
uniform sampler2D uAdapt;
uniform sampler2D uShafts;
uniform vec2 uUvScale, uBloomScale, uShaftScale;
uniform float uExposure;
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
  c = pow(max(c, 0.0), vec3(1.22));
  float l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = l2 + (c - l2) * 1.30;
  return clamp(outset * c, 0.0, 1.0);
}
// Perceptual Reinhard-space AMD FidelityFX Contrast-Adaptive Sharpening (zero HDR ringing, active in flight).
vec3 casCompress(vec3 c) { return max(c, 0.0) / (1.0 + max(c, 0.0)); }
vec3 casExpand(vec3 c) { return c / max(1.0 - c, vec3(1e-4)); }
vec3 sampleCAS(vec2 suv, vec2 cTex, vec2 cLim, float sharpness) {
  vec3 c = casCompress(texture(uColor, suv).rgb);
  vec3 n = casCompress(texture(uColor, clamp(suv + vec2(0.0,  cTex.y), vec2(0.0), cLim)).rgb);
  vec3 s = casCompress(texture(uColor, clamp(suv + vec2(0.0, -cTex.y), vec2(0.0), cLim)).rgb);
  vec3 e = casCompress(texture(uColor, clamp(suv + vec2( cTex.x, 0.0), vec2(0.0), cLim)).rgb);
  vec3 w = casCompress(texture(uColor, clamp(suv + vec2(-cTex.x, 0.0), vec2(0.0), cLim)).rgb);
  vec3 mn = min(c, min(min(n, s), min(e, w)));
  vec3 mx = max(c, max(max(n, s), max(e, w)));
  vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
  float peak = -1.0 / mix(8.0, 5.0, clamp(sharpness, 0.0, 1.0));
  vec3 wt = amp * peak;
  vec3 sharp = clamp((c + (n + s + e + w) * wt) / max(1.0 + 4.0 * wt, vec3(1e-4)), 0.0, 0.9998);
  return casExpand(sharp);
}

void main() {
  vec2 uv = vUv;
  vec2 center = vUv - 0.5;
  float edge = dot(center, center);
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
    uv.y += uWarp * uWarp * 0.27 * c.x * c.x * 4.0 * uv.y * (1.0 - uv.y);
    float n = gnoise(c / max(r, 1e-4) * 21.0 + vec2(uTime * 2.3, -uTime * 1.7));
    lines = smoothstep(0.42, 0.9, n) * smoothstep(0.3, 1.0, r) * uWarp;
  }
  vec2 from = uv - at;
  vec2 cTex = 1.0 / vec2(textureSize(uColor, 0));
  vec2 cLim = uUvScale - cTex * 0.5;
  vec2 suv = clamp(uv * uUvScale, vec2(0.0), cLim);
  vec3 col;
  if (uRush > 0.01 || bent) {
    float amount = uRush * smoothstep(0.03, 0.42, edge) * 0.085 + uWarp * (0.14 + 0.1 * uWarp) * smoothstep(0.015, 0.34, dot(from, from));
    if (amount < 0.0015) {
      // Keep FidelityFX CAS crisp in the center of view even during high-speed flight.
      col = sampleCAS(suv, cTex, cLim, 0.42);
    } else {
      vec3 s = vec3(0.0);
      float j = ign(gl_FragCoord.xy, uFrame);
      for (int i = 0; i < 8; i++) {
        float k = (float(i) + j) / 8.0;
        vec2 q = clamp((at + from * (1.0 - amount * k)) * uUvScale, vec2(0.0), cLim);
        s.r += texture(uColor, clamp((at + from * (1.0 - amount * k * 1.12)) * uUvScale, vec2(0.0), cLim)).r;
        s.g += texture(uColor, q).g;
        s.b += texture(uColor, clamp((at + from * (1.0 - amount * k * 0.88)) * uUvScale, vec2(0.0), cLim)).b;
      }
      col = s / 8.0;
    }
  } else {
    col = sampleCAS(suv, cTex, cLim, 0.46);
  }
  vec2 bTex = 1.0 / vec2(textureSize(uBloom, 0));
  vec3 bloom = texture(uBloom, clamp(uv * uBloomScale, vec2(0.0), uBloomScale - bTex * 0.5)).rgb;
  // Additive Karis soft-knee HDR emissive bloom preserves shadow/midtone contrast.
  col += bloom * 0.055;
  vec2 sTex = 1.0 / vec2(textureSize(uShafts, 0));
  col += texture(uShafts, clamp(uv * uShaftScale, vec2(0.0), uShaftScale - sTex * 0.5)).rgb * uShaftAmount;

  float adapt = max(texelFetch(uAdapt, ivec2(0), 0).r, 0.5);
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
  // Shadows lean cool, highlights warm, without lifting pure black or tinting pure white.
  float l = dot(out_, vec3(0.2126, 0.7152, 0.0722));
  float loW = smoothstep(0.01, 0.12, l) * (1.0 - smoothstep(0.12, 0.52, l)) * (1.0 - uNight * 0.5);
  float hiW = smoothstep(0.45, 0.88, l) * (1.0 - smoothstep(0.92, 0.995, l));
  out_ = clamp(out_ + vec3(-0.012, 0.002, 0.022) * loW + vec3(0.020, 0.008, -0.014) * hiW, 0.0, 1.0);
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

// Under ?unbound=1 the last pass can also be bent by rings going out from points on the picture
// (a blast's shock front) and struck into a frame of two tones (an impact frame): docs/unbound.md.
// The renderer sends both with the picture (view.distort, view.impact). They are lines added to
// the game's own last pass, so without the flag it is the very shader it always was; a line that
// has moved is said at once.
export const SHOCK_RINGS = 4;
function unboundFinal(fs) {
  const put = (from, to, what) => {
    if (fs.split(from).length !== 2) throw new Error(`unbound: the last pass's ${what} is not where it was`);
    fs = fs.replace(from, () => to);
  };
  put('uniform vec2 uResolution;\n', `uniform vec2 uResolution;
uniform vec4 uShockRing[${SHOCK_RINGS}];   // a ring on the picture: its middle (uv), its radius and its width, in picture heights
uniform vec4 uShockPush;      // how hard each ring pushes the picture out, in picture heights
uniform vec4 uImpact;         // amount 0..1, where dark turns to light 0..1, 1 to turn it inside out, unused
uniform vec3 uImpactInk;      // the dark tone of an impact frame
uniform vec3 uImpactPaper;    // and the light one
`, 'uniforms');
  put('  vec2 from = uv - at;\n', `  float shockEdge = 0.0;
  for (int i = 0; i < ${SHOCK_RINGS}; i++) {
    float push = uShockPush[i];
    if (push == 0.0) continue;
    vec4 ring = uShockRing[i];
    vec2 shape = vec2(uResolution.x / uResolution.y, 1.0);
    vec2 c = (uv - ring.xy) * shape;
    float r = length(c), d = (r - ring.z) / max(ring.w, 1e-4);
    float lip = exp(-d * d);
    // It never reaches for what is off the picture: the push dies away toward the picture's
    // edge over four times its own length, so it is never more than three eighths of the way
    // to the edge and the picture beside the edge is stretched by no more than 1.6.
    float room = min(min(uv.x, 1.0 - uv.x) * shape.x, min(uv.y, 1.0 - uv.y));
    float by = push * lip * smoothstep(0.0, 4.0 * abs(push * lip) + 1e-5, room);
    uv -= c / max(r, 1e-4) * by / shape;
    shockEdge += abs(by);
  }
  vec2 from = uv - at;
`, 'bend');
  put('  out_ = mix(out_, vec3(1.0, 0.96, 0.88), uFlash);\n', `  out_ += vec3(0.9, 0.95, 1.0) * min(shockEdge * 3.0, 0.22);
  if (uImpact.x > 0.001) {
    float tone = step(uImpact.y, dot(out_, vec3(0.2126, 0.7152, 0.0722)));
    if (uImpact.z > 0.5) tone = 1.0 - tone;
    out_ = mix(out_, mix(uImpactInk, uImpactPaper, tone), uImpact.x);
  }
  out_ = mix(out_, vec3(1.0, 0.96, 0.88), uFlash);
`, 'flash');
  return fs;
}
export const FINAL_FS = UNBOUND ? unboundFinal(FINAL_MADE) : FINAL_MADE;
