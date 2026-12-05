// Volumes of cloud you can fly into: marched at half size, steadied over time.
import { SKY_GLSL } from './sky.js';
import { COMMON } from './common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from './atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL } from './world.js';

export const DENSITY_GLSL = `
uniform sampler3D uCloudBody;
uniform sampler3D uCloudDetail;

float cloudSample(vec3 p, float lod, bool fine, out float margin) {
  margin = -1.0;
  float h = (p.y - uCloud.y) / (uCloud.z - uCloud.y);
  if (h <= 0.0 || h >= 1.0) return 0.0;
  float cov = coverageAt(p.xz);
  if (cov <= 0.002) return 0.0;
  float kind = textureLod(uWeather, (p.xz + uWind) / 67000.0 + 0.5, 0.0).b;
  float crown = clamp(0.2 + cov * 0.62 + (kind - 0.5) * 1.5, 0.17, 0.98);
  float profile = smoothstep(0.0, 0.075, h) * (1.0 - smoothstep(crown * 0.45, crown, h));
  if (profile <= 0.0) return 0.0;
  vec3 drift = vec3(uWind.x * 1.2, -uTime * 2.2, uWind.y * 1.2);
  vec4 n = textureLod(uCloudBody, (p + drift) / 4700.0, lod);
  float shape = n.r * 0.72 + (n.g * 0.55 + n.b * 0.3 + n.a * 0.15) * 0.48;
  float d = (shape * mix(0.62, 1.0, profile) - (1.0 - cov * 0.62 - 0.07)) / 0.34;
  margin = d;
  d *= profile;
  if (d <= 0.0) return 0.0;
  if (fine) {
    vec3 q = (p + drift * 1.7) / 690.0;
    vec3 f = textureLod(uCloudDetail, q + n.gbr * 0.23, max(lod - 0.3, 0.0)).rgb;
    float erode = f.r * 0.6 + f.g * 0.28 + f.b * 0.12;
    erode = mix(1.0 - erode, erode, clamp(h * 5.0, 0.0, 1.0));
    d = (d - erode * 0.42) / (1.0 - erode * 0.42);
  }
  return clamp(d, 0.0, 1.0) * mix(0.55, 1.0, smoothstep(0.0, 0.5, h));
}

float cloudDensity(vec3 p, float lod, bool fine) {
  float m;
  return cloudSample(p, lod, fine, m);
}
`;

const CLOUD_LIGHT_GLSL = `
#define SIGMA 0.030

float hg(float c, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5));
}

vec4 cloudLight(vec3 rd, float scene, float jitter, out float mean) {
  vec3 light = vec3(0.0);
  float through = 1.0, weighted = 0.0;

  float t0 = 0.0, t1 = 0.0;
  if (abs(rd.y) < 1e-4) {
    if (uCamPos.y > uCloud.y && uCamPos.y < uCloud.z) t1 = 42000.0;
  } else {
    float a = (uCloud.y - uCamPos.y) / rd.y, b = (uCloud.z - uCamPos.y) / rd.y;
    t0 = max(min(a, b), 0.0);
    t1 = max(max(a, b), 0.0);
  }
  t1 = min(min(t1, scene), 46000.0);

  vec3 key = keyDir();
  vec3 keyLight = uSunDir.y > -0.04
    ? sunLight(2600.0) * smoothstep(-0.04, -0.015, uSunDir.y)
    : uMoonLight * 1.5 * smoothstep(-0.04, -0.065, uSunDir.y);
  float nu = dot(rd, key);
  float phase = mix(hg(nu, 0.62), hg(nu, -0.18), 0.32) + hg(nu, 0.9) * 0.07;
  vec3 skyUp = skyLight(vec3(0.0, 1.0, 0.0)) / PI;
  vec3 skyDown = skyLight(vec3(0.0, -1.0, 0.0)) / PI;

  if (t1 > t0) {
    float t = t0;
    float dt = max(34.0, t * 0.0135);
    t += dt * jitter;
    float prevT = t0;
    bool inCloud = false;
    for (int i = 0; i < 128; i++) {
      if (t >= t1 || through < 0.012) break;
      vec3 p = uCamPos + rd * t;
      float lod = clamp(log2(max(t, 1.0) / 2600.0), 0.0, 4.0);
      float margin;
      float d = cloudSample(p, lod, t < 13000.0, margin);
      dt = max(34.0, t * 0.0135);
      if (d > 0.0005) {
        // Refine first entry after an empty step so cumulus boundaries do not slice or checkerboard.
        if (!inCloud && i > 0) {
          float midT = 0.5 * (prevT + t);
          vec3 midP = uCamPos + rd * midT;
          float midD = cloudDensity(midP, lod, midT < 13000.0);
          if (midD > 0.0005) {
            dt = max(t - midT, 20.0);
            t = midT;
            p = midP;
            d = midD;
          }
        }
        inCloud = true;
        float tau = 0.0;
        float reach = 38.0, at = 0.0;
        for (int k = 0; k < 6; k++) {
          at += reach;
          tau += cloudDensity(p + key * (at - reach * 0.5), lod + float(k) * 0.35, k < 2) * reach;
          reach *= 1.75;
        }
        tau *= SIGMA * 0.72;
        float h = clamp((p.y - uCloud.y) / (uCloud.z - uCloud.y), 0.0, 1.0);
        // Direct light plus cheaper, softer echoes standing in for many bounces.
        float sun = exp(-tau) * phase + exp(-tau * 0.27) * mix(phase, 1.0 / (4.0 * PI), 0.62) * 0.46 + exp(-tau * 0.07) * 0.028;
        float powder = 1.0 - 0.55 * exp(-d * 5.0) * clamp(0.6 - nu, 0.0, 1.0);
        vec3 amb = mix(skyDown * 0.85 + skyUp * 0.18, skyUp * 1.18, pow(h, 0.75)) * (1.0 - d * 0.35);
        vec3 s = keyLight * sun * powder * 2.35 + amb * 0.9;
        float ext = d * SIGMA;
        float step_ = exp(-ext * dt);
        light += through * s * (1.0 - step_);
        weighted += through * (1.0 - step_) * t;
        through *= step_;
      } else {
        // Slow down near cloud density boundaries; keep full stride in deep clear sky.
        dt *= inCloud ? 1.15 : (margin > -0.24 ? 1.24 : 1.65);
        inCloud = false;
      }
      prevT = t;
      t += dt;
    }
  }
  through = through < 0.015 ? 0.0 : through;
  float cover = 1.0 - through;
  mean = cover > 0.001 ? weighted / max(cover, 1e-4) : min(t0 > 0.0 ? t0 + 3000.0 : 22000.0, 42000.0);

  // Distance haze: far cloud fades into the sky it floats in.
  if (cover > 0.001) {
    vec3 horizon = skyRadiance(normalize(vec3(rd.x, max(rd.y, 0.012), rd.z))) * uSunE + vec3(0.006, 0.010, 0.021) * uNight;
    light = mix(light, horizon * cover, 1.0 - exp(-max(mean - 2500.0, 0.0) / 30000.0));
  }

  // High thin ice cloud, far above everything.
  if (rd.y > 0.012 && scene > 90000.0 && uCamPos.y < 8200.0) {
    float tc = (8200.0 - uCamPos.y) / rd.y;
    if (tc < 190000.0) {
      vec2 p = uCamPos.xz + rd.xz * tc + uWind * 5.0;
      vec2 q = vec2(p.x * 0.8 + p.y * 0.6, p.y * 0.8 - p.x * 0.6);
      float sweep = fbm(q / vec2(21000.0, 5200.0) + fbm(q / 17000.0, 3) * 1.7, 5);
      float fine = fbm(q / vec2(7000.0, 1100.0) + sweep * 2.0, 4);
      float where_ = smoothstep(-0.08, 0.42, fbm(p / 63000.0 + 9.0, 3));
      float a = smoothstep(-0.02, 0.52, sweep + fine * 0.55) * where_ * 0.55 * exp(-tc / 90000.0) * smoothstep(0.012, 0.09, rd.y);
      vec3 high = uSunE * lightTransmittance(RG + 8.5, uSunDir.y + 0.045) * (hg(dot(rd, uSunDir), 0.55) * 0.75 + 0.045) * smoothstep(-0.16, -0.02, uSunDir.y)
                + skyUp * 0.75 + uMoonLight * (hg(dot(rd, uMoonDir), 0.6) + 0.04);
      light += through * a * high;
      through *= 1.0 - a;
    }
  }
  return vec4(light, through);
}`;

export const CLOUD_MARCH_FS = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
uniform float uNight, uTime;
${DENSITY_GLSL}
uniform sampler2D uSceneDist;
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform float uFrame;
in vec2 vUv;
layout(location = 0) out vec4 oColor;     // light, transmittance
layout(location = 1) out vec2 oDist;      // mean distance of the cloud, march limit

${CLOUD_LIGHT_GLSL}
void main() {
  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  vec2 tx = 0.5 / vec2(textureSize(uSceneDist, 0));
  float scene = max(max(abs(texture(uSceneDist, vUv + tx).r), abs(texture(uSceneDist, vUv - tx).r)),
                    max(abs(texture(uSceneDist, vUv + vec2(tx.x, -tx.y)).r), abs(texture(uSceneDist, vUv - vec2(tx.x, -tx.y)).r)));
  float mean;
  oColor = cloudLight(rd, scene, ign(gl_FragCoord.xy, uFrame), mean);
  oDist = vec2(mean, scene);
}`;

// A hemisphere as seen just above the waterline. Store the same atmospheric,
// celestial and cloud radiance that the player sees on the wing. Local waves
// bend into this map every frame, independently of slow changes in the sky.
export const SURFACE_SKY_FS = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
${SKY_GLSL}
${DENSITY_GLSL}
${CLOUD_LIGHT_GLSL}
in vec2 vUv;
out vec4 oColor;
void main() {
  vec2 q = vUv * 2.0 - 1.0;
  vec2 xz = vec2(q.x - q.y, q.x + q.y) * 0.5;
  vec3 ray = normalize(vec3(xz.x, max(0.0, 1.0 - abs(xz.x) - abs(xz.y)), xz.y));
  float mean;
  vec4 cloud = cloudLight(ray, 200000.0, 0.5, mean);
  oColor = vec4(skyColor(ray, true) * cloud.a + cloud.rgb, 1.0);
}`;

export const CLOUD_STEADY_FS = `
uniform sampler2D uRaw;
uniform sampler2D uRawDist;
uniform sampler2D uPast;
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform vec3 uCamDelta;
uniform mat4 uPrevViewProj;
uniform float uReset;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oDist;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 cur = texelFetch(uRaw, px, 0);
  vec2 dist = texelFetch(uRawDist, px, 0).rg;
  float invC = 1.0 / max(min(dist.y, 50000.0), 1.0);
  vec4 m1 = vec4(0.0), m2 = vec4(0.0);
  float wSum = 0.0;
  ivec2 edge = textureSize(uRaw, 0) - 1;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 q = clamp(px + ivec2(i, j), ivec2(0), edge);
    vec4 s = texelFetch(uRaw, q, 0);
    float dN = min(texelFetch(uRawDist, q, 0).g, 50000.0);
    float dd = (dN - min(dist.y, 50000.0)) * invC;
    float dw = 1.0 / (1.0 + dd * dd * 18.0);
    float sw = (i == 0 && j == 0) ? 2.0 : (abs(i) + abs(j) == 1 ? 1.0 : 0.5);
    float w = dw * sw;
    m1 += s * w;
    m2 += s * s * w;
    wSum += w;
  }
  vec4 mean = m1 / max(wSum, 1e-4);
  vec4 sigma = sqrt(max(m2 / max(wSum, 1e-4) - mean * mean, vec4(0.0)));
  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  vec3 rel = rd * dist.x + uCamDelta;
  vec4 clip = uPrevViewProj * vec4(rel, 1.0);
  vec2 prev = vUv + (clip.xy / clip.w * 0.5 + 0.5) - (vUv - uJitter * 0.5);
  oDist = dist;
  if (uReset > 0.5 || clip.w <= 0.0 || any(lessThan(prev, vec2(0.0))) || any(greaterThan(prev, vec2(1.0)))) {
    oColor = mix(cur, mean, 0.65);
    return;
  }
  vec4 past = texture(uPast, prev);
  vec4 extent = sigma * 1.35 + vec4(vec3(0.005), 0.008);
  past = clamp(past, mean - extent, mean + extent);
  float edgeDither = clamp(sigma.a * 4.0, 0.0, 1.0);
  vec4 cleanCur = mix(cur, mean, 0.38 * edgeDither);
  float near = 1.0 - clamp((dist.x - 120.0) / 1500.0, 0.0, 1.0);
  oColor = mix(past, cleanCur, mix(0.09, 0.28, near * step(cleanCur.a, 0.995)));
}`;

export const CLOUD_JOIN_FS = `
uniform sampler2D uColor;
uniform sampler2D uDist;
uniform sampler2D uCloudColor;
uniform sampler2D uCloudDist;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec3 base = texture(uColor, vUv).rgb;
  float scene = abs(texture(uDist, vUv).r);
  ivec2 size = textureSize(uCloudColor, 0);
  vec2 p = vUv * vec2(size) - 0.5;
  ivec2 c = ivec2(floor(p));
  vec2 f = p - vec2(c);
  vec4 sum = vec4(0.0);
  float total = 0.0;
  float want = log(clamp(scene, 1.0, 50000.0));
  for (int j = 0; j <= 1; j++) for (int i = 0; i <= 1; i++) {
    ivec2 q = clamp(c + ivec2(i, j), ivec2(0), size - 1);
    float w = (i == 0 ? 1.0 - f.x : f.x) * (j == 0 ? 1.0 - f.y : f.y) + 0.002;
    vec2 d = texelFetch(uCloudDist, q, 0).rg;
    w /= 0.04 + abs(log(clamp(d.y, 1.0, 50000.0)) - want);
    vec4 s = texelFetch(uCloudColor, q, 0);
    // Cloud that lies beyond this surface cannot cover it.
    if (d.x > scene * 1.08) s = vec4(0.0, 0.0, 0.0, 1.0);
    sum += s * w;
    total += w;
  }
  vec4 cloud = sum / total;
  oColor = vec4(base * cloud.a + cloud.rgb, 1.0);
}`;

export const CLOUD_PROBE_FS = `
uniform float uTime;
${COMMON}
${WEATHER_GLSL}
${DENSITY_GLSL}
uniform vec3 uProbe;
out vec4 oColor;
void main() { oColor = vec4(cloudDensity(uProbe, 0.0, true), 0.0, 0.0, 1.0); }`;
