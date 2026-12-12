// Volumes of cloud you can fly into: curved spherical planet shells, marched via 4-frame checkerboard,
// steadied with wind-aware reprojection and depth-disocclusion rejection, hazed with the shared froxel LUT.
import { SKY_GLSL } from './sky.js';
import { COMMON } from './common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from './atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL } from './world.js';
import { FROXEL_LOOKUP_GLSL } from './froxels.js';

export const DENSITY_GLSL = `
uniform sampler3D uCloudBody;
uniform sampler3D uCloudDetail;

float cloudDensity(vec3 p, float lod, bool fine) {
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
  d *= profile;
  if (d <= 0.0) return 0.0;
  if (fine) {
    vec3 q = (p + drift * 1.7) / vec3(635.0, 440.0, 635.0);
    vec3 f = textureLod(uCloudDetail, q + n.gbr * 0.36, max(lod - 0.3, 0.0)).rgb;
    float erode = f.r * 0.6 + f.g * 0.28 + f.b * 0.12;
    erode = mix(1.0 - erode, erode, clamp(h * 5.0, 0.0, 1.0));
    d = (d - erode * 0.56) / (1.0 - erode * 0.56);
  }
  return clamp(d, 0.0, 1.0) * mix(0.55, 1.0, smoothstep(0.0, 0.5, h));
}
`;

const CLOUD_LIGHT_GLSL = `
#define SIGMA 0.030

float hg(float c, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5));
}

// Cancellation-free ray-sphere intersection in km above planet centre (r0 = RG + camY*0.001).
vec2 hitShellKm(float r0, float rdY, float rShell) {
  float b = r0 * rdY;
  float c = (r0 - rShell) * (r0 + rShell);
  float disc = b * b - c;
  if (disc < 0.0) return vec2(-1.0);
  float s = sqrt(disc);
  return vec2(-b - s, -b + s);
}

// Cancellation-free radial altitude (metres above RG) matching hitShellKm() to float32 precision.
float radialAltM(vec3 worldPos) {
  vec2 xz = (worldPos.xz - uCamPos.xz) * 0.001;
  float yKm = worldPos.y * 0.001;
  float delta = yKm * (2.0 * RG + yKm) + dot(xz, xz);
  float r = sqrt(max(RG * RG + delta, 1.0));
  return (delta / (r + RG)) * 1000.0;
}

vec3 planetPos(vec3 worldPos) {
  return vec3(worldPos.x, radialAltM(worldPos), worldPos.z);
}

vec4 cloudLight(vec3 rd, float scene, float jitter, bool applyFallbackHaze, out float mean) {
  vec3 light = vec3(0.0);
  float through = 1.0, weighted = 0.0;

  vec3 camOrigin = vec3(uCamPos.x, max(uCamPos.y, -50.0), uCamPos.z);
  float r0 = RG + camOrigin.y * 0.001;
  float rBase = RG + uCloud.y * 0.001;
  float rTop = RG + uCloud.z * 0.001;
  vec2 hBase = hitShellKm(r0, rd.y, rBase);
  vec2 hTop = hitShellKm(r0, rd.y, rTop);
  float t0 = 0.0, t1 = 0.0;
  if (r0 < rBase) {
    if (rd.y > -0.025 && hBase.y > 0.0 && hTop.y > 0.0) {
      t0 = hBase.y * 1000.0;
      t1 = hTop.y * 1000.0;
    }
  } else if (r0 <= rTop) {
    t0 = 0.0;
    float exitDown = hBase.x > 0.0 ? hBase.x : 1e9;
    float exitUp = hTop.y > 0.0 ? hTop.y : 1e9;
    t1 = min(exitDown, exitUp) * 1000.0;
  } else {
    if (hTop.x > 0.0) {
      t0 = hTop.x * 1000.0;
      t1 = (hBase.x > 0.0 ? hBase.x : hTop.y) * 1000.0;
    }
  }
  t1 = min(min(t1, scene), 48000.0);

  bool dayKey = uSunDir.y > -0.06;
  vec3 key = dayKey ? uSunDir : uMoonDir;
  vec3 keyLow = dayKey ? sunLight(uCloud.y) : uMoonLight * 1.4;
  vec3 keyHigh = dayKey ? sunLight(uCloud.z) : uMoonLight * 1.65;
  float nu = dot(rd, key);
  float golden = smoothstep(0.42, 0.04, uSunDir.y) * smoothstep(-0.06, 0.02, uSunDir.y);
  float phase = mix(hg(nu, 0.66), hg(nu, -0.18), 0.30) + hg(nu, 0.88) * (0.11 + 0.07 * golden);
  vec3 skyUp = skyLight(vec3(0.0, 1.0, 0.0)) / PI;
  vec3 skyDown = skyLight(vec3(0.0, -1.0, 0.0)) / PI;

  if (t1 > t0) {
    float t = t0;
    float dt = max(34.0, t * 0.0135);
    t += dt * jitter;
    for (int i = 0; i < 128; i++) {
      if (t >= t1 || through < 0.012) break;
      vec3 worldP = camOrigin + rd * t;
      vec3 p = planetPos(worldP);
      float lod = clamp(log2(max(t, 1.0) / 2600.0), 0.0, 4.0);
      float d = cloudDensity(p, lod, t < 13000.0);
      dt = max(34.0, t * 0.0135);
      if (d > 0.0005) {
        float tau = 0.0;
        float reach = 38.0, at = 0.0;
        for (int k = 0; k < 6; k++) {
          at += reach;
          tau += cloudDensity(planetPos(worldP + key * (at - reach * 0.5)), lod + float(k) * 0.35, k < 2) * reach;
          reach *= 1.75;
        }
        tau *= SIGMA * 0.72;
        float h = clamp((p.y - uCloud.y) / (uCloud.z - uCloud.y), 0.0, 1.0);
        // Multi-scatter energy octaves + true optical-depth beer-powder sugar effect.
        float sun = exp(-tau) * phase + exp(-tau * 0.27) * mix(phase, 1.0 / (4.0 * PI), 0.62) * 0.46 + exp(-tau * 0.07) * 0.028;
        float powder = 1.0 - 0.52 * exp(-tau * 2.1) * clamp(0.65 - nu, 0.0, 1.0);
        vec3 amb = mix(skyDown * 0.85 + skyUp * 0.18, skyUp * 1.18, pow(h, 0.75)) * (1.0 - d * 0.35);
        vec3 keyLight = mix(keyLow, keyHigh, h);
        vec3 s = keyLight * sun * powder * 2.35 + amb * 0.9;
        float ext = d * SIGMA;
        float step_ = exp(-ext * dt);
        light += through * s * (1.0 - step_);
        weighted += through * (1.0 - step_) * t;
        through *= step_;
      } else {
        dt *= 1.65;
      }
      t += dt;
    }
  }
  through = through < 0.015 ? 0.0 : through;
  float cover = 1.0 - through;
  mean = cover > 0.001 ? weighted / max(cover, 1e-4) : min(t0 > 0.0 ? t0 + 3000.0 : 22000.0, 44000.0);

  // Fallback horizon haze when froxels are unavailable (e.g. underwater surface sky dome).
  if (applyFallbackHaze && cover > 0.001) {
    vec3 horizon = skyRadiance(normalize(vec3(rd.x, max(rd.y, 0.012), rd.z))) * uSunE + vec3(0.006, 0.010, 0.021) * uNight;
    light = mix(light, horizon * cover, 1.0 - exp(-max(mean - 2500.0, 0.0) / 30000.0));
  }

  // High thin cirrus cloud shell curved over the planet at 8.2 km.
  if (through > 0.01 && rd.y > 0.004 && scene > 90000.0 && uCamPos.y < 8200.0) {
    vec2 hCirrus = hitShellKm(r0, rd.y, RG + 8.2);
    float tc = hCirrus.y * 1000.0;
    if (tc > 0.0 && tc < 200000.0) {
      vec2 p = uCamPos.xz + rd.xz * tc + uWind * 5.0;
      vec2 q = vec2(p.x * 0.8 + p.y * 0.6, p.y * 0.8 - p.x * 0.6);
      float sweep = fbm(q / vec2(21000.0, 5200.0) + fbm(q / 17000.0, 3) * 1.7, 5);
      float fine = fbm(q / vec2(7000.0, 1100.0) + sweep * 2.0, 4);
      float where_ = smoothstep(-0.08, 0.42, fbm(p / 63000.0 + 9.0, 3));
      float a = smoothstep(-0.02, 0.52, sweep + fine * 0.55) * where_ * 0.55 * exp(-tc / 95000.0) * smoothstep(0.004, 0.08, rd.y);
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
uniform vec2 uUvScale;
uniform vec2 uFullCloudSize;
uniform vec2 uCheckerOff; // (-1,-1) for full half-res, or 2x2 Bayer phase (0..1, 0..1)
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform float uFrame;
in vec2 vUv;
layout(location = 0) out vec4 oColor;     // light, transmittance
layout(location = 1) out vec2 oDist;      // mean distance of the cloud, march limit

${CLOUD_LIGHT_GLSL}
void main() {
  vec2 uv = vUv;
  vec2 halfPx = gl_FragCoord.xy;
  if (uCheckerOff.x >= 0.0) {
    halfPx = floor(gl_FragCoord.xy) * 2.0 + uCheckerOff + 0.5;
    uv = clamp(halfPx / uFullCloudSize, vec2(0.001), vec2(0.999));
  }
  vec2 ndc = uv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  vec2 tx = 0.5 / vec2(textureSize(uSceneDist, 0));
  vec2 lim = uUvScale - tx;
  vec2 suv = uv * uUvScale;
  float scene = max(max(abs(texture(uSceneDist, clamp(suv + tx, vec2(0.0), lim)).r), abs(texture(uSceneDist, clamp(suv - tx, vec2(0.0), lim)).r)),
                    max(abs(texture(uSceneDist, clamp(suv + vec2(tx.x, -tx.y), vec2(0.0), lim)).r), abs(texture(uSceneDist, clamp(suv - vec2(tx.x, -tx.y), vec2(0.0), lim)).r)));
  float mean;
  oColor = cloudLight(rd, scene, ign(halfPx, mod(uFrame, 8.0)), false, mean);
  oDist = vec2(mean, scene);
}`;

// A hemisphere as seen just above the waterline. Store the same atmospheric,
// celestial and cloud radiance that the player sees on the wing.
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
  vec4 cloud = cloudLight(ray, 200000.0, 0.5, true, mean);
  oColor = vec4(skyColor(ray, true) * cloud.a + cloud.rgb, 1.0);
}`;

export const CLOUD_STEADY_FS = `
uniform sampler2D uRaw;
uniform sampler2D uRawDist;
uniform sampler2D uPast;
uniform sampler2D uPastDist;
uniform sampler2D uSceneDist;
uniform vec2 uUvScale;
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform vec3 uCamDelta;
uniform vec2 uWindDelta;
uniform mat4 uPrevViewProj;
uniform float uReset;
uniform vec2 uCloudSize;
uniform vec2 uRawSize;
uniform vec2 uCheckerOff;
uniform vec2 uPrevCloudScale;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oDist;

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  bool checker = uCheckerOff.x >= 0.0;
  ivec2 bayer = ivec2(uCheckerOff + 0.5);
  bool updated = !checker || ((px & 1) == bayer);

  ivec2 rawEdge = ivec2(uRawSize) - 1;
  ivec2 rawPx = clamp(checker ? (px >> 1) : px, ivec2(0), rawEdge);
  vec4 cur = texelFetch(uRaw, rawPx, 0);
  vec2 rawD = texelFetch(uRawDist, rawPx, 0).rg;

  vec4 lo = cur, hi = cur, avg = vec4(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec4 s = texelFetch(uRaw, clamp(rawPx + ivec2(i, j), ivec2(0), rawEdge), 0);
    lo = min(lo, s); hi = max(hi, s); avg += s;
  }
  avg /= 9.0;

  // Current exact half-res scene depth for tight silhouette disocclusion rejection.
  float curScene = abs(textureLod(uSceneDist, vUv * uUvScale, 0.0).r);
  vec2 dist = vec2(rawD.x, curScene);
  oDist = dist;

  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  // Advect reprojected clouds along world wind drift (cloudDensity samples p + uWind * 1.2, so prev p = cur p + uWindDelta * 1.2).
  vec3 rel = rd * dist.x + uCamDelta + vec3(uWindDelta.x * 1.2, 0.0, uWindDelta.y * 1.2);
  vec4 clip = uPrevViewProj * vec4(rel, 1.0);
  vec2 prev = vUv + (clip.xy / clip.w * 0.5 + 0.5) - (vUv - uJitter * 0.5);

  if (uReset > 0.5 || clip.w <= 0.0 || any(lessThan(prev, vec2(0.0))) || any(greaterThan(prev, vec2(1.0)))) {
    oColor = updated ? mix(cur, avg, 0.35) : avg;
    return;
  }
  vec2 tx = 0.5 / vec2(textureSize(uPast, 0));
  vec2 pUv = clamp(prev * uPrevCloudScale, tx, uPrevCloudScale - tx);
  vec4 past = texture(uPast, pUv);
  vec2 pastD = textureLod(uPastDist, pUv, 0.0).rg;

  // Reject stale cloud history when a foreground mountain or tree reveals background sky behind it.
  bool disoccluded = abs(log(clamp(pastD.y, 1.0, 50000.0)) - log(clamp(curScene, 1.0, 50000.0))) > 0.42;
  if (disoccluded) {
    oColor = updated ? cur : avg;
    return;
  }
  if (!updated) {
    // Non-marched checkerboard phase: keep sharp reprojected history with wide safety clamp.
    vec4 pad = (hi - lo) * 0.45 + vec4(vec3(0.02), 0.025);
    oColor = clamp(past, lo - pad, hi + pad);
    oDist = vec2(mix(pastD.x, rawD.x, 0.15), curScene);
    return;
  }
  vec4 pad = (hi - lo) * 0.3 + vec4(vec3(0.01), 0.015);
  past = clamp(past, lo - pad, hi + pad);
  float near = 1.0 - clamp((dist.x - 120.0) / 1500.0, 0.0, 1.0);
  oColor = mix(past, cur, mix(0.14, 0.34, near * step(cur.a, 0.995)));
}`;

export const CLOUD_JOIN_FS = `
${FROXEL_LOOKUP_GLSL}
uniform sampler2D uColor;
uniform sampler2D uDist;
uniform vec2 uUvScale;
uniform sampler2D uCloudColor;
uniform sampler2D uCloudDist;
uniform vec2 uCloudSize;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec2 suv = vUv * uUvScale;
  vec3 base = texture(uColor, suv).rgb;
  float scene = abs(texture(uDist, suv).r);
  ivec2 size = ivec2(uCloudSize);
  vec2 p = vUv * uCloudSize - 0.5;
  ivec2 c = ivec2(floor(p));
  vec2 f = p - vec2(c);
  vec4 sum = vec4(0.0);
  float distSum = 0.0;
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
    distSum += d.x * w;
    total += w;
  }
  vec4 cloud = sum / total;
  float cover = clamp(1.0 - cloud.a, 0.0, 1.0);
  vec3 cloudRgb = cloud.rgb;
  if (cover > 0.001) {
    // Apply the exact same frustum froxel aerial perspective LUT used by mountains & water.
    float cloudDist = distSum / total;
    vec3 fScat, fTrans;
    sampleFroxelAerial(vUv, cloudDist, fScat, fTrans);
    cloudRgb = cloudRgb * fTrans + fScat * cover;
  }
  oColor = vec4(base * cloud.a + cloudRgb, 1.0);
}`;

export const CLOUD_PROBE_FS = `
uniform float uTime;
${COMMON}
${WEATHER_GLSL}
${DENSITY_GLSL}
uniform vec3 uProbe;
out vec4 oColor;
void main() { oColor = vec4(cloudDensity(uProbe, 0.0, true), 0.0, 0.0, 1.0); }`;
