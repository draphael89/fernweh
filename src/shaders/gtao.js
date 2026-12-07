// Half-resolution Horizon-Based GTAO + 4-tap screen-space sun contact shadows + depth-aware blur.
import { COMMON } from './common.js';

export const GTAO_FS = `
${COMMON}
uniform sampler2D uDist;
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec3 uSunDir;
uniform vec2 uTan, uJitter, uUvScale;
uniform float uFrame;
in vec2 vUv;
out vec4 oAo;

vec3 rayDir(vec2 uv) {
  vec2 ndc = uv * 2.0 - 1.0 - uJitter;
  return normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
}
float sampleDist(vec2 uv) {
  return abs(textureLod(uDist, clamp(uv, vec2(0.001), vec2(0.999)) * uUvScale, 0.0).r);
}
vec3 posAt(vec2 uv, float d) { return rayDir(uv) * d; }

void main() {
  float dSigned = textureLod(uDist, vUv * uUvScale, 0.0).r;
  float d0 = abs(dSigned);
  // Skip sky, far terrain (> 280 m), or hero negative-depth silhouette self-occlusion.
  if (d0 > 280.0 || dSigned < 0.0) {
    oAo = vec4(1.0, 1.0, 0.0, 1.0);
    return;
  }
  vec2 invRes = 1.0 / (vec2(textureSize(uDist, 0)) * uUvScale);
  vec3 P = posAt(vUv, d0);
  // Adaptive finite-difference normal: falls back to opposite side only across silhouette jumps.
  float jump = max(d0 * 0.04, 0.35);
  float dR = sampleDist(vUv + vec2(invRes.x, 0.0));
  vec3 px = abs(dR - d0) < jump
    ? posAt(vUv + vec2(invRes.x, 0.0), dR) - P
    : P - posAt(vUv - vec2(invRes.x, 0.0), sampleDist(vUv - vec2(invRes.x, 0.0)));
  float dU = sampleDist(vUv + vec2(0.0, invRes.y));
  vec3 py = abs(dU - d0) < jump
    ? posAt(vUv + vec2(0.0, invRes.y), dU) - P
    : P - posAt(vUv - vec2(0.0, invRes.y), sampleDist(vUv - vec2(0.0, invRes.y)));
  vec3 N = normalize(cross(px, py));
  vec3 V = -normalize(P);
  if (dot(N, V) < 0.0) N = -N;

  float radiusW = clamp(d0 * 0.055, 0.65, 4.5);
  float radiusUv = clamp(radiusW / max(d0 * uTan.y * 2.0, 0.5), invRes.y * 3.0, 0.055);
  float aspect = uTan.y / max(uTan.x, 1e-4);

  float jitter = ign(gl_FragCoord.xy, mod(uFrame, 8.0));
  float occ = 0.0;
  // 2 IGN-rotated orthogonal axes x 2 opposing directions = 4 taps (accumulated smoothly by blur + TAA).
  for (int i = 0; i < 2; i++) {
    float ang = (float(i) + jitter) * (PI * 0.5);
    vec2 dir = vec2(cos(ang) * aspect, sin(ang));
    float frac = 0.32 + 0.62 * fract(jitter * 3.7 + float(i) * 0.53);
    for (int s = -1; s <= 1; s += 2) {
      vec2 suv = vUv + dir * (float(s) * radiusUv * frac);
      if (any(lessThan(suv, vec2(0.002))) || any(greaterThan(suv, vec2(0.998)))) continue;
      float ds = sampleDist(suv);
      vec3 delta = posAt(suv, ds) - P;
      float len = length(delta);
      if (len > 0.05 && len < radiusW * 2.2) {
        float sinH = dot(delta, N) / len;
        float falloff = 1.0 - smoothstep(radiusW * 0.45, radiusW * 2.0, len);
        occ += max(sinH - 0.14, 0.0) * falloff;
      }
    }
  }
  float ao = clamp(1.0 - occ * 0.44, 0.28, 1.0);
  ao = mix(ao, 1.0, smoothstep(130.0, 270.0, d0));

  // 4-tap IGN-jittered screen-space sun contact shadows (< 110 m).
  float contact = 1.0;
  if (d0 < 110.0 && uSunDir.y > 0.03) {
    float marchW = clamp(d0 * 0.04, 0.4, 2.8);
    vec3 sunStep = uSunDir * (marchW * 0.25);
    float thick = clamp(d0 * 0.025, 0.18, 1.5);
    float hit = 0.0;
    for (int k = 1; k <= 4; k++) {
      vec3 Q = P + sunStep * (float(k) - 0.5 + 0.5 * jitter);
      float qz = dot(Q, uCamFwd);
      if (qz <= 0.3) break;
      vec2 quv = (vec2(dot(Q, uCamRight) / (qz * uTan.x), dot(Q, uCamUp) / (qz * uTan.y)) + uJitter) * 0.5 + 0.5;
      if (any(lessThan(quv, vec2(0.002))) || any(greaterThan(quv, vec2(0.998)))) break;
      float qDist = length(Q);
      float sceneD = sampleDist(quv);
      float diff = qDist - sceneD;
      if (diff > 0.045 && diff < thick) {
        hit = max(hit, (1.0 - smoothstep(thick * 0.55, thick, diff)) * (1.0 - float(k) * 0.2));
      }
    }
    contact = 1.0 - hit * 0.65 * (1.0 - smoothstep(70.0, 110.0, d0)) * smoothstep(0.03, 0.14, uSunDir.y);
  }
  oAo = vec4(ao, contact, 0.0, 1.0);
}`;

// Single-pass 5-tap rotated diagonal depth-aware bilateral blur for half-res GTAO + contact shadows.
export const GTAO_BLUR_FS = `
uniform sampler2D uSource;
uniform sampler2D uDist;
uniform vec2 uSrcScale;
uniform vec2 uUvScale;
uniform vec2 uDir;      // (1/w, 1/h) in normalized [0..1] viewport space
in vec2 vUv;
out vec4 oAo;
void main() {
  float d0 = abs(textureLod(uDist, vUv * uUvScale, 0.0).r);
  vec2 c = textureLod(uSource, vUv * uSrcScale, 0.0).rg;
  if (d0 > 280.0) { oAo = vec4(1.0, 1.0, 0.0, 1.0); return; }
  float sigma = max(d0 * 0.038, 0.28);
  vec2 sum = c * 0.34;
  float wSum = 0.34;
  const vec2 OFF[4] = vec2[4](vec2(-1.25, -0.5), vec2(1.25, 0.5), vec2(-0.5, 1.25), vec2(0.5, -1.25));
  for (int i = 0; i < 4; i++) {
    vec2 uv = clamp(vUv + OFF[i] * uDir, vec2(0.001), vec2(0.999));
    float di = abs(textureLod(uDist, uv * uUvScale, 0.0).r);
    float w = 0.165 * exp(-abs(di - d0) / sigma);
    sum += textureLod(uSource, uv * uSrcScale, 0.0).rg * w;
    wSum += w;
  }
  oAo = vec4(sum / max(wSum, 1e-4), 0.0, 1.0);
}`;
