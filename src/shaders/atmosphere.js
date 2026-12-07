// A physically based atmosphere (after Hillaire 2020): transmittance, multiple
// scattering and sky-view lookup tables. Lengths in here are kilometres.
import { COMMON } from './common.js';

export const ATMOS_GLSL = `
#define RG 6360.0
#define RT 6460.0
const vec3 BETA_R = vec3(5.802e-3, 13.558e-3, 33.1e-3);
const float BETA_MS = 3.996e-3;
const float BETA_MA = 4.40e-3;
const vec3 BETA_O = vec3(0.650e-3, 1.881e-3, 0.085e-3);
uniform float uMie;           // haze multiplier

void medium(float r, out vec3 scatR, out float scatM, out vec3 ext) {
  float alt = max(r - RG, 0.0);
  float dr = exp(-alt / 8.0);
  float dm = exp(-alt / 1.2) * uMie;
  float oz = max(0.0, 1.0 - abs(alt - 25.0) / 15.0);
  scatR = BETA_R * dr;
  scatM = BETA_MS * dm;
  ext = scatR + scatM + BETA_MA * dm + BETA_O * oz;
}
float toTop(float r, float mu) { return max(0.0, -r * mu + sqrt(max(r * r * (mu * mu - 1.0) + RT * RT, 0.0))); }
float toGround(float r, float mu) {
  float d = r * r * (mu * mu - 1.0) + RG * RG;
  if (mu >= 0.0 || d < 0.0) return -1.0;
  return -r * mu - sqrt(d);
}
vec2 transUv(float r, float mu) {
  float H = sqrt(RT * RT - RG * RG);
  float rho = sqrt(max(r * r - RG * RG, 0.0));
  float d = toTop(r, mu);
  float dMin = RT - r, dMax = rho + H;
  return vec2((d - dMin) / (dMax - dMin), rho / H) * (1.0 - 1.0 / vec2(256.0, 64.0)) + 0.5 / vec2(256.0, 64.0);
}
float phaseR(float c) { return 3.0 / (16.0 * PI) * (1.0 + c * c); }
float phaseM(float c, float g) {
  float g2 = g * g;
  return 3.0 / (8.0 * PI) * (1.0 - g2) * (1.0 + c * c) / ((2.0 + g2) * pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5));
}
`;

export const ATMOS_LOOKUP_GLSL = `
uniform sampler2D uTransmittance;
uniform sampler2D uMultiScatter;
uniform sampler2D uSkyView;
uniform vec3 uSunDir;
uniform vec3 uCamPos;

float camRadius() { return RG + max(uCamPos.y, 2.0) * 0.001 + 0.12; }

vec3 transmittance(float r, float mu) { return textureLod(uTransmittance, transUv(r, mu), 0.0).rgb; }
vec3 lightTransmittance(float r, float mu) {
  float horizon = -sqrt(max(1.0 - (RG * RG) / (r * r), 0.0));
  return transmittance(r, mu) * smoothstep(horizon - 0.012, horizon + 0.022, mu);
}
vec3 multiScatter(float r, float muS) {
  vec2 uv = vec2(muS * 0.5 + 0.5, (r - RG) / (RT - RG));
  return textureLod(uMultiScatter, clamp(uv, 0.0, 1.0) * (31.0 / 32.0) + 0.5 / 32.0, 0.0).rgb;
}

vec2 skyViewUv(vec3 dir, float r) {
  float beta = acos(sqrt(max(r * r - RG * RG, 0.0)) / r);
  float horizonZenith = PI - beta;
  float zenith = acos(clamp(dir.y, -1.0, 1.0));
  float v;
  if (zenith < horizonZenith) v = 0.5 * (1.0 - sqrt(max(1.0 - zenith / horizonZenith, 0.0)));
  else v = 0.5 + 0.5 * sqrt(clamp((zenith - horizonZenith) / beta, 0.0, 1.0));
  vec2 a = normalize(dir.xz + vec2(1e-6, 0.0)), s = normalize(uSunDir.xz + vec2(1e-6, 0.0));
  float u = sqrt(clamp(0.5 - 0.5 * dot(a, s), 0.0, 1.0));
  return vec2(u, v) * (1.0 - 1.0 / vec2(192.0, 128.0)) + 0.5 / vec2(192.0, 128.0);
}
// Radiance of the sky for one unit of sunlight.
vec3 skyRadiance(vec3 dir) { return textureLod(uSkyView, skyViewUv(dir, camRadius()), 0.0).rgb; }
`;

export const TRANSMITTANCE_FS = `
${COMMON}
${ATMOS_GLSL}
out vec4 oColor;
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5) / (vec2(256.0, 64.0) - 1.0);
  float H = sqrt(RT * RT - RG * RG);
  float rho = H * uv.y;
  float r = sqrt(rho * rho + RG * RG);
  float dMin = RT - r, dMax = rho + H;
  float d = dMin + uv.x * (dMax - dMin);
  float mu = d == 0.0 ? 1.0 : clamp((H * H - rho * rho - d * d) / (2.0 * r * d), -1.0, 1.0);
  float len = toTop(r, mu);
  vec3 depth = vec3(0.0);
  for (int i = 0; i < 48; i++) {
    float t = (float(i) + 0.5) / 48.0 * len;
    float ri = sqrt(r * r + t * t + 2.0 * r * mu * t);
    vec3 sr, ext; float sm;
    medium(ri, sr, sm, ext);
    depth += ext * len / 48.0;
  }
  oColor = vec4(exp(-depth), 1.0);
}`;

export const MULTISCATTER_FS = `
${COMMON}
${ATMOS_GLSL}
uniform sampler2D uTransmittance;
out vec4 oColor;
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5) / 31.0;
  float muS = uv.x * 2.0 - 1.0;
  float r = RG + max(uv.y * (RT - RG), 0.01);
  vec3 sun = vec3(sqrt(max(1.0 - muS * muS, 0.0)), muS, 0.0);
  vec3 lum = vec3(0.0), transfer = vec3(0.0);
  for (int a = 0; a < 8; a++) {
    for (int b = 0; b < 8; b++) {
      float theta = TAU * (float(a) + 0.5) / 8.0;
      float cphi = 1.0 - 2.0 * (float(b) + 0.5) / 8.0;
      float sphi = sqrt(max(1.0 - cphi * cphi, 0.0));
      vec3 dir = vec3(cos(theta) * sphi, cphi, sin(theta) * sphi);
      float mu = dir.y;
      float tg = toGround(r, mu);
      float len = tg > 0.0 ? tg : toTop(r, mu);
      vec3 through = vec3(1.0), l = vec3(0.0), f = vec3(0.0);
      float dt = len / 20.0;
      for (int i = 0; i < 20; i++) {
        float t = (float(i) + 0.5) * dt;
        vec3 pos = vec3(0.0, r, 0.0) + dir * t;
        float ri = length(pos);
        vec3 sr, ext; float sm;
        medium(ri, sr, sm, ext);
        float ms = dot(pos / ri, sun);
        vec3 ts = textureLod(uTransmittance, transUv(ri, ms), 0.0).rgb * (toGround(ri, ms) > 0.0 ? 0.0 : 1.0);
        vec3 step_ = exp(-ext * dt);
        vec3 s = (sr + sm) * ts / (4.0 * PI);
        vec3 inv = 1.0 / max(ext, vec3(1e-7));
        l += through * (s - s * step_) * inv;
        f += through * ((sr + sm) - (sr + sm) * step_) * inv;
        through *= step_;
      }
      if (tg > 0.0) {
        vec3 pos = vec3(0.0, r, 0.0) + dir * tg;
        float ms = dot(normalize(pos), sun);
        l += through * textureLod(uTransmittance, transUv(RG, ms), 0.0).rgb * max(ms, 0.0) * 0.28 / PI;
      }
      lum += l; transfer += f;
    }
  }
  lum /= 64.0; transfer /= 64.0;
  oColor = vec4(lum / (1.0 - transfer), 1.0);
}`;

export const SKYVIEW_FS = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
in vec2 vUv;
out vec4 oColor;
void main() {
  float r = camRadius();
  vec2 uv = (gl_FragCoord.xy - 0.5) / (vec2(192.0, 128.0) - 1.0);
  float beta = acos(sqrt(max(r * r - RG * RG, 0.0)) / r);
  float horizonZenith = PI - beta;
  float zenith;
  if (uv.y < 0.5) { float c = 1.0 - 2.0 * uv.y; zenith = horizonZenith * (1.0 - c * c); }
  else { float c = uv.y * 2.0 - 1.0; zenith = horizonZenith + beta * c * c; }
  float cosA = 1.0 - 2.0 * uv.x * uv.x;
  float sinA = sqrt(max(1.0 - cosA * cosA, 0.0));
  float muS = uSunDir.y;
  vec3 sun = vec3(sqrt(max(1.0 - muS * muS, 0.0)), muS, 0.0);
  vec3 dir = vec3(sin(zenith) * cosA, cos(zenith), sin(zenith) * sinA);
  float tg = toGround(r, dir.y);
  float len = tg > 0.0 ? tg : toTop(r, dir.y);
  float nu = dot(dir, sun);
  float pr = phaseR(nu), pm = phaseM(nu, 0.78);
  vec3 lum = vec3(0.0), through = vec3(1.0);
  float prev = 0.0;
  const int N = 40;
  for (int i = 0; i < N; i++) {
    float k = float(i + 1) / float(N);
    float t1 = k * k * len;
    float dt = t1 - prev;
    float t = prev + dt * 0.5;
    prev = t1;
    vec3 pos = vec3(0.0, r, 0.0) + dir * t;
    float ri = length(pos);
    vec3 sr, ext; float sm;
    medium(ri, sr, sm, ext);
    float ms = dot(pos / ri, sun);
    vec3 s = lightTransmittance(ri, ms) * (sr * pr + sm * pm) + multiScatter(ri, ms) * (sr + sm);
    vec3 step_ = exp(-ext * dt);
    lum += through * (s - s * step_) / max(ext, vec3(1e-7));
    through *= step_;
  }
  oColor = vec4(lum, 1.0);
}`;

// Four texels of sky light: from above, toward the sun, away from it, and bounced off the ground.
export const AMBIENT_FS = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
uniform float uOvercast;
out vec4 oColor;
void main() {
  int k = int(gl_FragCoord.x);
  vec2 s = normalize(uSunDir.xz + vec2(1e-6, 0.0));
  vec3 n = k == 0 ? vec3(0.0, 1.0, 0.0) : k == 1 ? vec3(s.x, 0.15, s.y) : k == 2 ? vec3(-s.x, 0.15, -s.y) : vec3(0.0, 1.0, 0.0);
  n = normalize(n);
  vec3 t = normalize(abs(n.y) < 0.99 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0)));
  vec3 b = cross(n, t);
  vec3 sum = vec3(0.0);
  const int N = 64;
  for (int i = 0; i < N; i++) {
    float u = (float(i) + 0.5) / float(N);
    float a = float(i) * 2.39996323;
    float sr = sqrt(u);
    vec3 d = t * cos(a) * sr + b * sin(a) * sr + n * sqrt(1.0 - u);
    d.y = max(d.y, 0.015);
    sum += skyRadiance(normalize(d));
  }
  vec3 irr = sum / float(N) * PI;
  // Overcast cloud decks desaturate and cool direct blue zenith into soft silver-grey diffuse light.
  float lid = smoothstep(0.45, 0.92, uOvercast);
  float avgLuma = dot(irr, vec3(0.2126, 0.7152, 0.0722));
  irr = mix(irr, mix(irr, vec3(avgLuma) * vec3(0.92, 0.96, 1.04), 0.55) * mix(1.0, 0.72, lid), lid);
  if (k == 3) irr = irr * 0.12 + lightTransmittance(RG + 0.2, uSunDir.y) * max(uSunDir.y, 0.0) * 0.11 * (1.0 - 0.55 * lid);
  oColor = vec4(irr, 1.0);
}`;

// Dynamic 64x64x6 environment cubemap for mipmapped PMREM specular IBL (sky + overcast cloud deck + ground bounce).
export const ENV_CUBE_FS = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
uniform int uFace;
uniform float uSunE;
uniform float uOvercast;
uniform vec3 uMoonLight;
uniform vec3 uNightAmbient;
in vec2 vUv;
out vec4 oColor;
vec3 faceDir(int f, vec2 uv) {
  float u = uv.x * 2.0 - 1.0, v = uv.y * 2.0 - 1.0;
  if (f == 0) return normalize(vec3(1.0, -v, -u));
  if (f == 1) return normalize(vec3(-1.0, -v, u));
  if (f == 2) return normalize(vec3(u, 1.0, v));
  if (f == 3) return normalize(vec3(u, -1.0, -v));
  if (f == 4) return normalize(vec3(u, -v, 1.0));
  return normalize(vec3(-u, -v, -1.0));
}
void main() {
  vec3 dir = faceDir(uFace, vUv);
  vec3 skyDir = normalize(vec3(dir.x, max(dir.y, 0.015), dir.z));
  vec3 sky = skyRadiance(skyDir) * uSunE + uNightAmbient * (0.45 + 0.35 * max(dir.y, 0.0));
  // Soft overcast cloud veil in the upper hemisphere so wet specular reflections mirror the sky weather.
  float lid = smoothstep(0.42, 0.90, uOvercast);
  if (lid > 0.001 && dir.y > -0.02) {
    float cLuma = dot(sky, vec3(0.2126, 0.7152, 0.0722));
    vec3 cloudDeck = mix(vec3(cLuma) * vec3(0.95, 0.98, 1.04), sky, 0.35) * (0.72 + 0.35 * smoothstep(0.0, 0.6, max(dir.y, 0.0)));
    sky = mix(sky, cloudDeck, lid * 0.78 * smoothstep(-0.02, 0.12, dir.y));
  }
  // Sunlit ground bounce in the lower hemisphere so undersides and vertical rocks reflect warm earth/sea tone.
  vec3 sunAt = lightTransmittance(RG + 0.2, uSunDir.y) * uSunE * max(uSunDir.y, 0.0) * (1.0 - 0.65 * lid);
  vec3 groundCol = (vec3(0.085, 0.11, 0.075) * (sunAt * 0.32 + sky * 0.55) + uNightAmbient * 0.08);
  vec3 col = mix(groundCol, sky, smoothstep(-0.14, 0.04, dir.y));
  // Cap extreme sun-disc energy in the IBL so rough specular never rings or sparkles.
  col = min(col, vec3(18.0));
  oColor = vec4(col, 1.0);
}`;
