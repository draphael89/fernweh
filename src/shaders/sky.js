// Everything above the horizon: sky, sun, moon, stars, the milky way and the aurora.
import { COMMON } from './common.js';

export const AURORA_LUT_FS = `
${COMMON}
uniform float uAurora;
uniform float uTime;
in vec2 vUv;
out vec4 oColor;
void main() {
  if (uAurora < 0.01) { oColor = vec4(0.0); return; }
  float az = vUv.x * TAU;
  float y = vUv.y * vUv.y;
  float r = sqrt(max(1.0 - y * y, 0.0));
  vec3 d = vec3(cos(az) * r, y, sin(az) * r);
  if (d.y < 0.02) { oColor = vec4(0.0); return; }
  vec3 sum = vec3(0.0);
  float jitter = fract(sin(dot(d.xz, vec2(127.1, 311.7))) * 43758.5) * 0.03;
  for (int i = 0; i < 28; i++) {
    float k = float(i) / 27.0;
    float h = 1.0 + k * 0.95 + jitter;
    vec2 p = d.xz * h / (d.y * 0.9 + 0.17);
    float t = uTime * 0.045;
    float sway = gnoise(vec2(p.x * 0.34 + t * 0.6, 3.1)) * 1.7 + gnoise(vec2(p.x * 1.15 - t, 8.0)) * 0.42;
    float sway2 = gnoise(vec2(p.y * 0.3 - t * 0.4, 11.7)) * 1.9 + gnoise(vec2(p.y * 0.95 + t * 0.8, 4.0)) * 0.5;
    float a = p.y + 2.1 - sway, c = p.x - 1.4 - sway2;
    float curtain = exp(-a * a * 24.0) + 0.75 * exp(-c * c * 28.0) * smoothstep(-0.3, 0.3, gnoise(p * 0.21 + 5.0));
    curtain += 0.5 * exp(-pow(p.y - 3.9 - sway * 1.3, 2.0) * 16.0);
    float rays = 0.55 + 0.45 * gnoise(vec2((p.x + sway) * 9.0, uTime * 0.16)) + 0.3 * gnoise(vec2((p.y + sway2) * 11.0, uTime * 0.13 + 4.0));
    float pulse = 0.65 + 0.35 * gnoise(p * 0.38 + vec2(t * 1.6, 0.0));
    vec3 col = mix(vec3(0.08, 1.0, 0.45), vec3(0.45, 0.14, 0.92), smoothstep(0.12, 0.8, k));
    sum += col * curtain * max(rays, 0.0) * pulse * exp(-k * 2.3);
  }
  oColor = vec4(sum * uAurora * smoothstep(0.02, 0.16, d.y) * (1.0 - smoothstep(0.75, 0.98, d.y)) * 0.027, 1.0);
}`;

export const SKY_GLSL = `
uniform float uNight;     // 0 in daylight, 1 deep night
uniform float uAurora;
uniform float uTime;
uniform mat3 uStarRot;
uniform sampler2D uAuroraLut;

vec3 starField(vec3 d) {
  vec3 a = abs(d);
  vec2 uv; int face;
  if (a.x >= a.y && a.x >= a.z) { uv = d.yz / a.x; face = d.x > 0.0 ? 0 : 1; }
  else if (a.y >= a.z) { uv = d.xz / a.y; face = d.y > 0.0 ? 2 : 3; }
  else { uv = d.xy / a.z; face = d.z > 0.0 ? 4 : 5; }
  vec3 sum = vec3(0.0);
  for (int layer = 0; layer < 2; layer++) {
    vec2 g = uv * (layer == 0 ? 95.0 : 260.0);
    ivec2 c = ivec2(floor(g)) + ivec2(face * 700 + layer * 5000, 0);
    vec4 r = hash42(c, 123u);
    vec2 f = fract(g) - 0.25 - 0.5 * r.xy;
    float bright = layer == 0 ? pow(r.z, 22.0) * 9.0 : pow(r.z, 9.0) * 0.7;
    float twinkle = 0.78 + 0.22 * sin(uTime * (1.0 + r.w * 3.0) + r.w * 40.0);
    vec3 tint = mix(vec3(0.66, 0.78, 1.0), vec3(1.0, 0.82, 0.62), r.w);
    sum += tint * bright * twinkle * exp(-dot(f, f) * 70.0);
  }
  return sum;
}

vec3 milkyWay(vec3 d) {
  vec3 axis = normalize(vec3(0.48, 0.36, 0.80));
  float lat = dot(d, axis);
  vec3 t = normalize(cross(axis, vec3(0.0, 1.0, 0.0)));
  vec3 b = cross(axis, t);
  float lon = atan(dot(d, b), dot(d, t));
  vec2 p = vec2(lon * 3.4, lat * 9.0);
  float clouds = fbm(p * 1.35 + 4.0, 5) * 0.9 + 0.55;
  float dust = smoothstep(0.02, 0.42, fbm(p * 2.2 + 17.0, 4)) * exp(-lat * lat * 130.0);
  float band = exp(-lat * lat * 24.0);
  vec3 col = mix(vec3(0.30, 0.40, 0.72), vec3(0.95, 0.74, 0.58), exp(-lat * lat * 90.0) * (0.5 + 0.5 * cos(lon)));
  return col * band * max(clouds, 0.0) * (1.0 - 0.85 * dust);
}

vec3 auroraLight(vec3 d) {
  if (uAurora < 0.01 || d.y < 0.02) return vec3(0.0);
  float u = fract(atan(d.z, d.x) / TAU);
  float v = sqrt(clamp(d.y, 0.0, 1.0));
  return textureLod(uAuroraLut, vec2(u, v), 0.0).rgb;
}

uniform float uMeteor;
uniform vec4 uOmenSky;     // where the unearthly stands in the sky, and how far its eye is open
uniform float uVoid;       // how completely the stars around it have gone out

vec3 meteors(vec3 d) {
  if (uMeteor <= 0.001 || d.y < 0.04) return vec3(0.0);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 7; i++) {
    float period = 1.9 + float(i) * 0.37;
    float k = floor(uTime / period);
    float t = fract(uTime / period);
    vec4 h = hash42(ivec2(int(mod(k, 4096.0)), i), 211u);
    if (h.w > 0.7) continue;
    vec3 start = normalize(vec3(h.x * 2.0 - 1.0, 0.3 + h.y * 0.7, h.z * 2.0 - 1.0));
    vec3 go = normalize(cross(start, normalize(vec3(0.3, 1.0, 0.2))));
    vec3 head = normalize(start + go * t * 0.6 - vec3(0.0, t * 0.14, 0.0));
    float back = max(t - 0.3, 0.0);
    vec3 tail = normalize(start + go * back * 0.6 - vec3(0.0, back * 0.14, 0.0));
    vec3 ab = head - tail;
    float s = clamp(dot(d - tail, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
    vec3 off = d - (tail + ab * s);
    sum += mix(vec3(1.0, 0.82, 0.6), vec3(0.75, 0.9, 1.0), s) * exp(-dot(off, off) * 1.4e6) * s * s * sin(t * 3.14159) * 1.6;
  }
  return sum * uMeteor;
}

uniform vec4 uWalker;      // where the tall one stands (bearing), how plainly, how long it has walked

float tallLimb(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
// Past the furthest mountains, something on legs like river reeds takes a step. It is
// drawn the way haze draws a far thing: no edge quite holds still, and its feet are lost.
vec3 theTall(vec3 d, vec3 base) {
  if (uWalker.y <= 0.002 || d.y > 0.5) return base;
  float az = atan(d.x, -d.z) - uWalker.x;
  az = atan(sin(az), cos(az));
  if (abs(az) > 0.27) return base;
  vec2 q = vec2(az, asin(clamp(d.y, -1.0, 1.0)));
  float t = uWalker.z * 0.062;
  vec2 w = q + vec2(gnoise(q * 74.0 + vec2(0.0, uTime * 0.09)), gnoise(q * 74.0 + vec2(9.0, -uTime * 0.07))) * 0.0034;
  vec2 hip = vec2(sin(t * 6.2831853) * 0.005, 0.238 + sin(t * 12.566) * 0.0025);
  // A hunched mass, heavier behind.
  float f = (length((w - hip - vec2(-0.018, 0.02)) / vec2(0.034, 0.027)) - 1.0) * 0.027;
  f = min(f, (length((w - hip - vec2(0.019, 0.012)) / vec2(0.037, 0.016)) - 1.0) * 0.016);
  f += gnoise(w * 190.0) * 0.0021;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float ph = (t + fi * 0.213) * 6.2831853;
    float side = (fi - 2.0) * 0.027 + (i == 4 ? 0.014 : 0.0);
    vec2 foot = vec2(side * 2.25 + sin(ph) * 0.022, -0.016 + max(cos(ph), 0.0) * 0.02);
    vec2 from = hip + vec2(side * 0.72, 0.012);
    vec2 knee = mix(from, foot, 0.36 + 0.09 * fract(fi * 0.618)) + vec2(side * 0.95, 0.034 - 0.012 * fract(fi * 0.37));
    float thin = i == 4 ? 0.65 : 1.0;
    f = min(f, tallLimb(w, from, knee) - 0.0031 * thin);
    f = min(f, tallLimb(w, knee, foot) - mix(0.0011, 0.0023, clamp(w.y / 0.2, 0.0, 1.0)) * thin);
  }
  // The neck rises, arches over, and hangs the long head down to look at the ground.
  vec2 n0 = hip + vec2(0.032, 0.026), n1 = hip + vec2(0.056, 0.074), n2 = hip + vec2(0.089, 0.08);
  vec2 head = hip + vec2(0.108, 0.052 + sin(t * 4.1) * 0.006);
  f = min(f, tallLimb(w, n0, n1) - 0.0044);
  f = min(f, tallLimb(w, n1, n2) - 0.0033);
  f = min(f, tallLimb(w, n2, head) - 0.0027);
  f = min(f, tallLimb(w, head, head + vec2(0.006, -0.022)) - mix(0.0058, 0.0012, clamp((head.y - w.y) / 0.025, 0.0, 1.0)));
  for (int j = 0; j < 9; j++) {
    float fj = float(j);
    float x = hip.x + (fj - 4.0) * 0.0115 + (fract(fj * 0.618) - 0.5) * 0.006;
    float low = 0.07 + 0.11 * fract(fj * 0.381);
    if (w.y < hip.y + 0.012 && w.y > low) {
      float drift = sin(w.y * 62.0 + uTime * 0.45 + fj * 2.1) * 0.0045 * (hip.y - w.y) * 9.0;
      f = min(f, abs(w.x - x - drift) - 0.00055 * smoothstep(low, low + 0.05, w.y));
    }
  }
  float sunk = smoothstep(-0.015, 0.15, q.y);
  float body = (1.0 - smoothstep(-0.0024, 0.0026, f)) * uWalker.y * mix(0.4, 1.0, sunk);
  vec3 dark = base * mix(0.68, 0.3, sunk) + vec3(0.003, 0.006, 0.008) * uNight;
  vec3 col = mix(base, dark, body * 0.94);
  vec2 face = q - head - vec2(0.003, -0.008);
  return col + vec3(0.5, 0.96, 0.8) * (exp(-dot(face, face) * 190000.0) * (0.035 + 0.08 * uNight) + exp(-abs(f) * 520.0) * (0.0011 + 0.0028 * uNight)) * uWalker.y;
}

// An eye that has no business being that large.
vec3 theEye(vec3 d, vec3 base) {
  if (uOmenSky.w <= 0.001 && uVoid < 0.26) return base;
  vec3 e = normalize(uOmenSky.xyz);
  float facing = dot(d, e);
  if (facing < 0.7) return base;
  vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), e));
  vec3 u = cross(e, r);
  vec2 q = vec2(dot(d, r), dot(d, u)) / facing / 0.23;
  float open = uOmenSky.w;
  if (abs(q.x) > 2.3 || abs(q.y) > 1.55) return base;
  // Thin banks of vapour gather before the lid opens. The broken ends and drifting
  // filaments extend into the sky around it; the local sky supplies their colour.
  float vapour = gnoise(q * vec2(3.7, 8.0) + uWind * 0.0016)
               + 0.4 * gnoise(q * vec2(9.0, 20.0) + uWind * 0.002);
  float reach = max(1.0 - q.x * q.x, 0.0);
  float stir = gnoise(vec2(q.x * 3.0, uTime * 0.07)) * 0.034 + vapour * 0.023;
  float upper = pow(reach, 0.86) * (0.58 - 0.07 * q.x) * open + stir;
  float lower = -pow(reach, 1.15) * (0.44 + 0.04 * q.x) * open + stir * 0.6;
  float thinning = (1.0 - smoothstep(0.72, 2.15, abs(q.x))) * smoothstep(0.26, 0.68, uVoid);
  float fold = exp(-abs(q.y - upper - 0.075 - vapour * 0.1) * 4.8);
  float hem = exp(-abs(q.y - lower + 0.09 + vapour * 0.085) * 8.0);
  vec3 haze = base * vec3(1.13, 1.11, 1.05) + vec3(0.009, 0.017, 0.024);
  base *= 1.0 - thinning * fold * (0.34 + vapour * 0.13);
  base = mix(base, haze, thinning * hem * (0.28 + 0.18 * vapour));
  if (open < 0.002 || abs(q.x) > 1.20 || q.y > upper + 0.36 || q.y < lower - 0.30) return base;
  float inside = smoothstep(-0.035, 0.028, upper - q.y) * smoothstep(-0.043, 0.038, q.y - lower) * (1.0 - smoothstep(0.92, 1.035, abs(q.x)));
  // The dark it makes round itself.
  base *= 1.0 - 0.56 * min(open, 1.0) * inside;
  // It looks about, slowly, with small quick starts.
  vec2 gaze = vec2(sin(uTime * 0.21) * 0.05 + sin(uTime * 1.7) * 0.004, cos(uTime * 0.17) * 0.022 - 0.012);
  vec2 iq = q - gaze;
  float ri = length(iq);
  float around = atan(iq.y, iq.x);
  float fib = fbm(vec2(cos(around) * 7.0 + sin(around * 3.0) * 2.0, sin(around) * 7.0 + ri * 5.0 - uTime * 0.1), 4);
  float strand = gnoise(vec2(around * 31.0, ri * 7.0 + uTime * 0.2));
  vec3 outer = mix(vec3(0.008, 0.055, 0.045), vec3(0.05, 0.34, 0.22), smoothstep(-0.3, 0.35, fib + strand * 0.35));
  vec3 inner = mix(vec3(0.34, 0.10, 0.006), vec3(1.75, 0.98, 0.14), smoothstep(-0.25, 0.45, fib * 0.6 + strand * 0.6));
  vec3 iris = mix(inner, outer, smoothstep(0.16, 0.4, ri + fib * 0.1 + strand * 0.025));
  iris += vec3(2.0, 1.3, 0.35) * exp(-pow((ri - 0.19 - strand * 0.028 - fib * 0.03) * 26.0, 2.0)) * 0.5;
  iris *= 1.0 - 0.88 * smoothstep(0.37, 0.5, ri);
  float tall = sqrt(max(1.0 - pow(iq.y / 0.42, 2.0), 0.0));
  float slitW = (0.044 + 0.028 * sin(uTime * 0.53)) * tall;
  float off_ = abs(iq.x) - slitW + strand * 0.004;
  float pupil = (1.0 - smoothstep(-0.007, 0.014, off_)) * step(abs(iq.y), 0.42);
  iris += vec3(1.9, 0.72, 0.08) * exp(-max(off_, 0.0) * 48.0) * step(abs(iq.y), 0.42) * tall * 0.55;
  iris = mix(iris, vec3(0.0006), pupil);
  // Round it, not white but a dark wet jelly threaded with red.
  float vein = pow(max(1.0 - abs(fbm(q * vec2(2.6, 5.2) + 2.0, 4)) * 4.2, 0.0), 5.0) * smoothstep(0.46, 0.92, abs(q.x) + abs(q.y) * 0.5);
  vec3 jelly = vec3(0.018, 0.026, 0.036) * (1.0 + fbm(q * 7.0, 3) * 1.2) + vec3(0.2, 0.026, 0.01) * vein;
  vec3 ball = mix(iris, jelly, smoothstep(0.47, 0.52, ri));
  ball *= 0.28 + 0.82 * sqrt(max(1.0 - dot(q * vec2(0.86, 1.35), q * vec2(0.86, 1.35)), 0.0));
  // Under the heavy upper lid, shadow; along the lower, a bead of wet light.
  ball *= mix(0.16, 1.0, smoothstep(0.0, 0.22, upper - q.y));
  ball += vec3(0.2, 0.34, 0.36) * exp(-pow((q.y - lower - 0.022) * 75.0, 2.0)) * reach * 0.3;
  vec2 g1 = (q - vec2(0.15, 0.13)) * vec2(1.0, 1.7), g2 = q - vec2(-0.19, -0.11);
  ball += vec3(0.8, 0.92, 1.0) * (exp(-dot(g1, g1) * 800.0) * 1.5 + exp(-dot(g2, g2) * 3200.0) * 0.6 + exp(-dot(g1, g1) * 40.0) * 0.045);
  // The cloud gauze crosses the outer corners and the top of the iris.
  float gauze = (0.45 + 0.55 * smoothstep(-0.19, 0.52, vapour)) * (0.012 + 0.056 * smoothstep(0.44, 1.0, abs(q.x)) + 0.038 * fold);
  vec3 eye = mix(ball * 0.23, haze, gauze);
  // Lids like folds drawn in the sky, edged with cold light, and a breath of it all round.
  float lidU = exp(-pow((q.y - upper - 0.024) * 13.0, 2.0));
  float lidL = exp(-pow((q.y - lower + 0.038) * 23.0, 2.0));
  float held = smoothstep(0.0, 0.2, reach) * open * step(abs(q.x), 1.0);
  base = mix(base, base * 0.16 + vec3(0.0015, 0.003, 0.0045), max(lidU, lidL * 0.75) * min(held, 1.0));
  float rim = (exp(-abs(q.y - upper) * 38.0) + exp(-abs(q.y - lower) * 44.0) * 0.75) * held;
  float crease = exp(-abs(q.y - upper - 0.13 - 0.02 * stir) * 40.0) * held * reach;
  float halo = (fold + 0.45 * hem) * thinning * open;
  float rays = 0.45 + 0.55 * gnoise(vec2(atan(q.y, q.x) * 15.0, uTime * 0.25 + ri));
  vec3 glow = vec3(0.22, 0.82, 0.62) * (rim * 0.024 + crease * 0.007 + halo * rays * 0.0055);
  glow += vec3(1.0, 0.6, 0.14) * exp(-ri * ri * 6.0) * open * 0.0035;
  return mix(base, eye, inside) + glow;
}

vec3 moonDisc(vec3 d) {
  float cosA = dot(d, uMoonDir);
  vec3 glow = vec3(0.30, 0.42, 0.66) * (pow(max(cosA, 0.0), 900.0) * 0.045 + pow(max(cosA, 0.0), 40.0) * 0.006);
  const float R = 0.017;
  if (cosA < cos(R * 1.05)) return glow;
  vec3 t = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
  vec3 b = cross(t, uMoonDir);
  vec2 q = vec2(dot(d, t), dot(d, b)) / R;
  float rr = dot(q, q);
  if (rr > 1.0) return glow;
  vec3 n = vec3(q, sqrt(1.0 - rr));
  float lit = clamp(dot(n, normalize(vec3(-0.62, 0.28, 0.73))) * 1.5, 0.03, 1.0);
  float maria = 0.74 + 0.26 * smoothstep(-0.25, 0.3, fbm(q * 2.3 + 3.0, 4)) + 0.09 * gnoise(q * 9.0);
  return glow + vec3(0.86, 0.9, 1.0) * lit * maria * 0.95 * smoothstep(1.0, 0.9, rr);
}

// The world hangs over the western shore. Project on a tangent plane so even
// at the edge of a wide lens the rings stay on their orbit. This is behind
// the atmosphere, weather and the watching eye, and reflected by the water.
vec3 neighbour(vec3 d, vec3 sky, bool detail) {
  vec3 pole = normalize(vec3(-0.645, 0.29, 0.76));
  float facing = dot(d, pole);
  if (facing < 0.932 || d.y < 0.015) return sky;
  vec3 right = normalize(cross(pole, vec3(0.0, 1.0, 0.0)));
  vec2 uv = vec2(dot(d, right), dot(d, cross(right, pole))) / (0.154 * facing);
  vec2 q = mat2(0.958, -0.287, 0.287, 0.958) * uv;
  float r2 = dot(q, q);
  float orbit = length(vec2(q.x, q.y * 4.85));
  if (r2 > 1.5 && orbit > 2.26) return sky;
  float clarity = smoothstep(0.01, 0.29, d.y) * mix(0.68, 1.0, uNight);
  float light = mix(0.8, 0.096, uNight);
  vec3 sunrise = vec3(1.0, 0.67, 0.44);
  vec3 ice = vec3(0.31, 0.69, 1.0);
  vec3 result = sky;
  float r = sqrt(r2);
  float rim = exp(-abs(r - 1.0) * 31.0);
  if (r2 < 1.025) {
    float z = sqrt(max(0.0, 1.0 - r2));
    vec3 n = vec3(q, z);
    float sun = dot(n, normalize(vec3(0.91, 0.29, -0.28)));
    float day = smoothstep(-0.14, 0.36, sun);
    float lat = q.y + 0.206 * z;
    float stripe = 0.5;
    if (detail) {
      float bend = gnoise(vec2(q.x * 4.0 + 0.002 * uTime, lat * 8.0));
      lat += bend * 0.022;
      stripe += sin(33.0 * lat) * 0.22 + sin(72.0 * lat) * 0.13
        + gnoise(vec2(q.x * 6.0, lat * 85.0)) * 0.28 + sin(203.0 * lat) * 0.06;
    }
    vec3 body = mix(vec3(0.016, 0.033, 0.074), vec3(0.12, 0.19, 0.29), stripe);
    body = mix(body, mix(vec3(0.52, 0.27, 0.25), sunrise, stripe) * (0.4 + 1.4 * sun), day);
    result = mix(result, sky * 0.33 + body * light, clarity * (1.0 - smoothstep(0.992, 1.006, r)));
  }
  result += mix(ice, sunrise, smoothstep(-0.5, 0.36, q.x)) * (0.25 + 0.56 * max(0.0, q.x)) * light * rim * clarity;
  if (orbit > 1.13 && orbit < 2.26 && (q.y < 0.0 || r2 > 1.0)) {
    float sheet = smoothstep(1.13, 1.55, orbit) * (1.0 - smoothstep(1.81, 2.03, orbit));
    sheet *= 0.58 + 0.28 * sin(orbit * 54.0) + 0.14 * cos(orbit * 156.0);
    sheet += 0.55 * exp(-abs(orbit - 2.09) * 81.0) + 0.38 * exp(-abs(orbit - 1.33) * 90.0);
    float shadow = 0.25 + 0.75 * smoothstep(-1.8, -0.4, q.x - q.y * 2.0);
    result += mix(ice, sunrise, 0.72) * sheet * shadow * clarity * light;
  }
  return result;
}

// Full sky radiance along a direction. discs: include the sun and moon bodies.
vec3 skyColor(vec3 d, bool discs) {
  vec3 col = skyRadiance(d) * uSunE;
  float up = max(d.y, 0.0);
  if (uNight > 0.001) {
    vec3 base = mix(vec3(0.0105, 0.0165, 0.032), vec3(0.0016, 0.0032, 0.0105), pow(up, 0.45));
    col += base * uNight;
    if (discs) {
      vec3 s = uStarRot * d;
      float clear = smoothstep(-0.01, 0.2, d.y);
      float swallowed = 1.0 - uVoid * smoothstep(0.55, 0.93, dot(d, normalize(uOmenSky.xyz + vec3(1e-4))));
      col += (starField(s) * 0.075 + milkyWay(s) * 0.019) * clear * swallowed * uNight;
      col += meteors(d) * 0.09 * uNight;
    }
    col += auroraLight(d) * uNight;
    if (discs) col += moonDisc(d) * uNight;
  }
  col = neighbour(d, col, discs);
  if (discs) col = theEye(d, col);
  if (discs) col = theTall(d, col);
  if (discs) {
    float cosS = dot(d, uSunDir);
    const float R = 0.0105;
    float disc = smoothstep(cos(R * 1.12), cos(R * 0.92), cosS);
    if (disc > 0.0) {
      float r = camRadius();
      float edge = sqrt(max(1.0 - clamp((1.0 - cosS) / (1.0 - cos(R)), 0.0, 1.0), 0.0));
      col += disc * uSunE * lightTransmittance(r, d.y) * (24.0 + 40.0 * edge) * step(0.0, d.y + 0.004);
    }
  }
  return col;
}
`;
