// Over the opaque world: the sea, the sky behind everything, froxel aerial perspective and valley mist.
import { COMMON } from './common.js';
import { BIOME_GLSL } from './biome.js';
import { SEA_ICE_GLSL } from './sea-ice.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from './atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL } from './world.js';
import { SKY_GLSL } from './sky.js';
import { FROXEL_LOOKUP_GLSL } from './froxels.js';
import { GUST_GLSL } from '../world/gust.js';
import { CROSSING_WAVES } from './crossing-waves.js';
import { FORD_GLSL } from './ford.js';

export const AIR_GLSL = `
uniform float uMist;      // valley mist density
uniform float uAirScale;  // how strongly distance turns blue

// Light scattered into the view and light lost, over dist metres along rd.
vec3 aerial(vec3 surface, vec3 rd, float dist, float jitter) {
  float len = min(dist, 70000.0) * 0.001;
  float nu = dot(rd, uSunDir);
  float pr = phaseR(nu), pm = phaseM(nu, 0.76);
  float moonNu = dot(rd, uMoonDir);
  vec3 lum = vec3(0.0), moonLum = vec3(0.0), through = vec3(1.0);
  float prev = 0.0;
  const int N = 9;
  float day = step(-0.04, uSunDir.y);
  for (int i = 0; i < N; i++) {
    float k = float(i + 1) / float(N);
    float t1 = pow(k, 1.7) * len;
    float dt = t1 - prev;
    float t = prev + dt * jitter;
    prev = t1;
    vec3 wp = uCamPos + rd * t * 1000.0;
    float r = RG + max(wp.y, 0.0) * 0.001 + 0.12;
    vec3 sr, ext; float sm;
    medium(r, sr, sm, ext);
    sr *= uAirScale; sm *= uAirScale; ext *= uAirScale;
    // Mountains shade the air behind them, which draws shafts through the haze.
    float vis = 1.0;
    if (wp.y < 2600.0) {
      float ground = textureLod(uHeight, vec3((wp.xz - uClip[4].xy) * uClip[4].z, 4.0), 0.0).x;
      vis = horizonLight(wp.y, ground, shadeAt(wp.xz).r + 25.0);
      if (clipEdge((wp.xz - uClip[4].xy) * uClip[4].z) > 0.48) vis = 1.0;
    }
    float sunVis = mix(1.0, mix(0.16, 1.0, vis), day);
    vec3 s = lightTransmittance(r, uSunDir.y) * (sr * pr + sm * pm) * sunVis + multiScatter(r, uSunDir.y) * (sr + sm);
    vec3 step_ = exp(-ext * dt);
    vec3 inv = 1.0 / max(ext, vec3(1e-7));
    lum += through * (s - s * step_) * inv;
    vec3 ms = (sr * phaseR(moonNu) + sm * phaseM(moonNu, 0.7));
    moonLum += through * (ms - ms * step_) * inv;
    through *= step_;
  }
  return surface * through + lum * uSunE + moonLum * uMoonLight;
}

// Low mist lying in valleys and over water: exponential in height, integrated exactly.
vec3 valleyMist(vec3 col, vec3 rd, float dist) {
  if (uMist <= 0.0001) return col;
  const float H = 95.0;
  float d = min(dist, 60000.0);
  float y0 = max(uCamPos.y, 0.0), y1 = max(uCamPos.y + rd.y * d, 0.0);
  float a = exp(-y0 / H), b = exp(-y1 / H);
  float integral = abs(y1 - y0) < 0.5 ? a * d : (a - b) * H * d / (y1 - y0);
  // Sample the patchiness where the ray runs through the mist layer.
  float reach = rd.y < -0.01 ? clamp((80.0 - uCamPos.y) / rd.y, 0.0, d) : min(d, 2600.0);
  vec2 p = uCamPos.xz + rd.xz * (rd.y < -0.01 ? mix(reach, d, 0.45) : reach);
  float patchy = clamp(fbm(p / 1350.0 + uWind / 5200.0, 4) * 1.9 + 0.62, 0.0, 1.7);
  float T = exp(-uMist * integral * patchy);
  float nu = max(dot(rd, uSunDir), 0.0);
  vec3 fog = skyLight(vec3(0.0, 1.0, 0.0)) / PI * 1.05
           + sunLight(60.0) * (0.022 + 0.19 * pow(nu, 9.0) + 0.035 * pow(nu, 2.0));
  return mix(fog, col, T);
}
`;

export const COMPOSITE_FS = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${BIOME_GLSL}
${SEA_ICE_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
${SKY_GLSL}
${FROXEL_LOOKUP_GLSL}
${GUST_GLSL}
${FORD_GLSL}
${CROSSING_WAVES}

uniform float uMist;
uniform sampler2D uColor;
uniform sampler2D uDist;
uniform sampler2D uAoTex;
uniform sampler2DArray uWaveNorm;
uniform mat4 uSteadyViewProj;
uniform vec2 uUvScale;
uniform vec2 uAoScale;
uniform float uUseAo;
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan;
uniform vec2 uJitter;
uniform float uPixelAngle;
uniform float uFrame;
uniform vec4 uWake[24];     // x, z, age, strength of the bird's trail on the water
uniform vec4 uWindwardBank; // windward wall endpoints, or zero outside the home gorge
uniform float uCalm;        // water that has stopped moving
uniform vec4 uDeep;         // something vast under the sea: x, z, heading, presence
uniform float uRainbow;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;

vec3 skyValleyMist(vec3 col, vec3 rd) {
  if (uMist <= 0.0001) return col;
  const float H = 95.0;
  float d = 60000.0;
  float y0 = max(uCamPos.y, 0.0), y1 = max(uCamPos.y + rd.y * d, 0.0);
  float a = exp(-y0 / H), b = exp(-y1 / H);
  float integral = abs(y1 - y0) < 0.5 ? a * d : (a - b) * H * d / (y1 - y0);
  float reach = rd.y < -0.01 ? clamp((80.0 - uCamPos.y) / rd.y, 0.0, d) : 2600.0;
  vec2 p = uCamPos.xz + rd.xz * (rd.y < -0.01 ? mix(reach, d, 0.45) : reach);
  float patchy = clamp(fbm(p / 1350.0 + uWind / 5200.0, 3) * 1.9 + 0.62, 0.0, 1.7);
  float T = exp(-uMist * integral * patchy);
  float nu = max(dot(rd, uSunDir), 0.0);
  vec3 fog = skyLight(vec3(0.0, 1.0, 0.0)) / PI * 1.05
           + sunLight(60.0) * (0.022 + 0.19 * pow(nu, 9.0) + 0.035 * pow(nu, 2.0));
  return mix(fog, col, T);
}

vec3 viewRay(vec2 uv) {
  vec2 ndc = uv * 2.0 - 1.0 - uJitter;
  return normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
}

// Hardware-mipmapped multi-scale Gerstner wave normal + open-ocean whitecap crest foam.
vec3 waveNormal(vec2 p, float footprint, float rough0, out float roughness, out float crestFoam) {
  const mat2 R1 = mat2(0.86, 0.51, -0.51, 0.86);
  const mat2 R2 = mat2(-0.34, 0.94, -0.94, -0.34);
  // Subtle macro domain warp breaks any periodic swell repetition seen from high altitude.
  vec2 swellWarp = vec2(gnoise(p / 210.0), gnoise(p / 210.0 + 7.3)) * 0.24;
  vec2 uv0 = R1 * p / 94.0 + swellWarp - vec2(uTime * 0.028, uTime * 0.011);
  vec2 uv1 = R2 * p / 31.0 - swellWarp * 0.7 + vec2(uTime * 0.048, -uTime * 0.027);
  vec2 uv2 = p / 8.3 - BREEZE * (uTime * 0.13);

  float mip0 = max(log2(max(footprint * 256.0 / 94.0, 1.0)), 0.0);
  float mip1 = max(log2(max(footprint * 256.0 / 31.0, 1.0)), 0.0);
  float mip2 = max(log2(max(footprint * 256.0 / 8.3, 1.0)), 0.0);

  vec4 w0 = textureLod(uWaveNorm, vec3(uv0, 0.0), mip0);
  vec4 w1 = textureLod(uWaveNorm, vec3(uv1, 0.0), mip1);
  vec4 w2 = textureLod(uWaveNorm, vec3(uv2, 1.0), mip2);

  vec2 g0 = (transpose(R1) * (w0.rg * 2.0 - 1.0)) * 0.095;
  vec2 g1 = (transpose(R2) * (w1.rg * 2.0 - 1.0)) * 0.088;
  vec2 g2 = (w2.rg * 2.0 - 1.0) * 0.082 * (1.0 - smoothstep(1.2, 5.5, footprint));
  vec2 grad = (g0 + g1 + g2) * rough0;

  // Fine capillary wave micro-texture (5..30 cm) right beneath low flight or wading.
  if (footprint < 0.35) {
    vec2 uv3 = R1 * p / 1.45 - BREEZE * (uTime * 0.34);
    float mip3 = max(log2(max(footprint * 256.0 / 1.45, 1.0)), 0.0);
    vec4 w3 = textureLod(uWaveNorm, vec3(uv3, 1.0), mip3);
    grad += (transpose(R1) * (w3.rg * 2.0 - 1.0)) * 0.060 * rough0 * (1.0 - smoothstep(0.06, 0.35, footprint));
  }

  // Analytical filtered roughness grows cleanly as sub-pixel wavelets average out over distance.
  float subVar = (smoothstep(0.08, 1.8, footprint) * 0.045 + smoothstep(1.8, 16.0, footprint) * 0.075) * rough0;
  roughness = clamp(0.032 + subVar + 0.025 * rough0, 0.032, 0.44);
  crestFoam = clamp((w0.b * 0.55 + w1.b * 0.35 + w2.b * 0.35) * rough0, 0.0, 1.0);
  return normalize(vec3(-grad.x, 1.0, -grad.y));
}

// 10-step IGN-jittered Screen-Space Reflections over the opaque world (trees, cliffs, arches, bird).
vec4 waterSSR(vec3 pRel, vec3 r, float tw, float roughness, float jitter) {
  if (tw > 3400.0 || roughness > 0.28 || r.y > 0.55) return vec4(0.0);
  float s = max(1.4, tw * 0.014) * (0.45 + 0.9 * jitter);
  float prevS = 0.0;
  for (int i = 0; i < 10; i++) {
    vec3 qRel = pRel + r * s;
    vec4 clip = uSteadyViewProj * vec4(qRel, 1.0);
    if (clip.w <= 0.1) break;
    vec2 uv = (clip.xy / clip.w + uJitter) * 0.5 + 0.5;
    if (any(lessThan(uv, vec2(0.002))) || any(greaterThan(uv, vec2(0.998)))) break;
    float sSigned = textureLod(uDist, uv * uUvScale, 0.0).r;
    float sceneD = abs(sSigned);
    float rayD = length(qRel);
    float stepLen = max(s - prevS, 2.0);
    float thick = max(stepLen * 1.9, rayD * 0.042);
    if (sceneD < 140000.0 && rayD > sceneD && (rayD - sceneD) < thick) {
      float midS = 0.5 * (prevS + s);
      vec3 mRel = pRel + r * midS;
      vec4 mClip = uSteadyViewProj * vec4(mRel, 1.0);
      vec2 hitUv = uv;
      float hitS = s, hitD = sceneD;
      if (mClip.w > 0.1) {
        vec2 mUv = (mClip.xy / mClip.w + uJitter) * 0.5 + 0.5;
        if (!any(lessThan(mUv, vec2(0.002))) && !any(greaterThan(mUv, vec2(0.998)))) {
          float md = abs(textureLod(uDist, mUv * uUvScale, 0.0).r);
          if (md < 140000.0 && length(mRel) > md) { hitUv = mUv; hitS = midS; hitD = md; }
        }
      }
      float hitY = uCamPos.y + viewRay(hitUv).y * hitD;
      if (hitY > -0.35) {
        vec2 cTex = 0.5 / vec2(textureSize(uColor, 0));
        vec3 col = textureLod(uColor, clamp(hitUv * uUvScale, cTex, uUvScale - cTex), 0.0).rgb;
        float haze = 1.0 - exp(-hitS / 19000.0);
        col = mix(col, skyRadiance(normalize(vec3(r.x, max(r.y, 0.03), r.z))) * uSunE, haze);
        float edge = smoothstep(0.0, 0.09, min(min(hitUv.x, 1.0 - hitUv.x), min(hitUv.y, 1.0 - hitUv.y)));
        float roughFade = 1.0 - smoothstep(0.14, 0.28, roughness);
        float distFade = 1.0 - smoothstep(1800.0, 3400.0, tw);
        return vec4(col, edge * roughFade * distFade);
      }
    }
    prevS = s;
    s += max(2.8, s * 0.45);
  }
  return vec4(0.0);
}

// Off-screen mountain fallback reflection when SSR misses or clips the screen edge.
vec4 reflectedLand(vec3 p, vec3 r, float footprint, float jitter) {
  if (r.y > 0.36) return vec4(0.0);
  float t = 10.0 + jitter * 14.0;
  float prev = 0.0;
  for (int i = 0; i < 10; i++) {
    vec3 q = p + r * t;
    if (q.y > 2700.0 || t > 26000.0) break;
    float lod = clamp(log2(max(t * 0.012, 2.0) / 2.0), 0.0, 6.0);
    vec4 s = terrainAt(q.xz, max(lod, finestLod(q.xz)));
    float canopy = 6.0 * smoothstep(3.0, 14.0, s.x) * (1.0 - smoothstep(700.0, 1000.0, s.x));
    if (q.y < s.x + canopy) {
      float lo = prev, hi = t;
      for (int j = 0; j < 2; j++) {
        float mid = 0.5 * (lo + hi);
        vec3 m = p + r * mid;
        if (m.y < terrainAt(m.xz, max(lod, finestLod(m.xz))).x + canopy) hi = mid; else lo = mid;
      }
      vec3 h = p + r * hi;
      vec4 hs = terrainAt(h.xz, max(lod, 1.0));
      vec3 n = terrainNormal(h.xz, max(lod, 2.0));
      Biome b = biomeAt(hs.zw);
      vec3 rock = mix(vec3(0.12, 0.11, 0.10), vec3(0.34, 0.13, 0.065), b.desert);
      vec3 green = mix(vec3(0.045, 0.085, 0.025), vec3(0.22, 0.13, 0.035), b.steppe);
      vec3 albedo = mix(rock, green, smoothstep(0.68, 0.86, n.y));
      float snow = smoothstep(0.0, 120.0, hs.x - snowLine(hs.z));
      albedo = mix(albedo, vec3(0.75, 0.8, 0.88), snow * smoothstep(0.55, 0.8, n.y));
      vec2 sh = shadeAt(h.xz);
      vec3 col = litSurface(albedo, n, hs.x, horizonLight(h.y, hs.x, sh.r) * cloudShadow(h), sh.g);
      float haze = 1.0 - exp(-hi / 17000.0);
      col = mix(col, skyRadiance(normalize(vec3(r.x, 0.03, r.z))) * uSunE, haze);
      return vec4(col, 1.0);
    }
    prev = t;
    t += max(18.0, t * 0.56);
  }
  return vec4(0.0);
}

vec3 water(vec3 rd, float tw, float tScene, float jitter) {
  vec3 p = uCamPos + rd * tw;
  p.y = 0.0;
  vec4 land = terrainAt(p.xz, finestLod(p.xz));
  Biome b = biomeAt(land.zw);
  float bedDepth = max(-land.x, 0.0);
  float footprint = tw * uPixelAngle / max(sqrt(abs(rd.y)), 0.12);
  float ford = fordAt(p.xz) * (1.0 - smoothstep(1.7, 3.4, bedDepth));
  // The shared wind: where a gust front is running, the water darkens and ruffles in a cat's
  // paw that travels with it; in the lee of the hills it stays smooth.
  float paw = tw < 4200.0 ? gustAt(p.xz, uTime) : 0.0;
  // At the foot of the gorge fronts run down a fetch of open water. Their combs narrow
  // toward the rock; the lee stays quiet. Match the direction and phase of the flight wind.
  vec2 bank = uWindwardBank.zw - uWindwardBank.xy;
  float fetch = 0.0;
  if (paw > 0.004 && tw < 1800.0 && abs(p.z - uWindwardBank.y) < 820.0 && bank.y > 0.0) {
    float t = clamp(dot(p.xz - uWindwardBank.xy, bank) / dot(bank, bank), 0.0, 1.0);
    vec2 foot = uWindwardBank.xy + t * bank - p.xz;
    fetch = (1.0 - smoothstep(120.0, 250.0, length(foot))) * smoothstep(-5.0, 26.0, dot(foot, BREEZE));
  }
  if (paw > 0.004) {
    // A front touches the water in patches, not along a ruled line; the patches travel with it.
    vec2 drift = p.xz - BREEZE * uTime * 15.0;
    vec2 warp = vec2(gnoise(drift / 47.0 + 11.0), gnoise(drift / 47.0 + 27.0)) * 26.0;
    float patchy = gnoise((drift + warp) / 96.0) + 0.55 * gnoise((drift + warp) / 37.0 + 5.0);
    float ragged = gnoise(drift / 8.5 + 3.0) * (1.0 - smoothstep(0.7, 3.5, footprint));
    // Broader than the front's core, so from high up it reads as a ruffled field, not a stroke.
    paw = smoothstep(0.0, 1.0, pow(paw, 0.6) * 1.45 * smoothstep(-0.54, 0.74, patchy + ragged * 0.24));
    if (paw > 0.004) paw *= (1.0 - shelterAt(vec3(p.x, 0.6, p.z))) * (1.0 - uCalm) * (1.0 - 0.62 * smoothstep(350.0, 2600.0, tw));
  }
  float breadth = clamp(gnoise(p.xz / 870.0 + uTime * 0.006) * 1.0 + gnoise(p.xz / 260.0 - uTime * 0.013) * 0.5 + 0.68, 0.16, 1.25);
  float rough0 = (breadth * mix(0.25, 1.0, smoothstep(0.5, 42.0, bedDepth)) * (1.0 - 0.55 * max(b.karst, b.lagoon)) + paw * 0.95 + ford * 0.3) * (1.0 + uStorm * 0.9) * (1.0 - uCalm * 0.96);
  float roughness, crestFoam;
  vec3 n = waveNormal(p.xz, footprint, rough0, roughness, crestFoam);
  vec3 impact = vec3(0.0);
  if (uCrossingCount > 0 && tw < 340.0) {
    impact = crossingWaves(p.xz, footprint);
    n = normalize(n + vec3(impact.x, 0., impact.y));
  }
  if (fetch * paw > 0.008) {
    float comb = sin(dot(p.xz, BREEZE) * 0.63 - uTime * 3.7 + sin(dot(p.xz, vec2(-BREEZE.y, BREEZE.x)) * 0.08));
    vec2 ridgeWave = BREEZE * (comb * fetch * paw * 0.115 * (1.0 - smoothstep(0.7, 3.0, footprint)));
    n = normalize(n - vec3(ridgeWave.x, 0.0, ridgeWave.y));
  }
  if (ford > 0.001 && tw < 600.0) {
    vec2 g = fordRipple(p.xz, uTime, 1.0 - smoothstep(0.04, 0.35, footprint)) * ford * (1.0 - uCalm) * (1.0 - smoothstep(180.0, 600.0, tw));
    n = normalize(n - vec3(g.x, 0.0, g.y));
  }
  if (paw > 0.01 && footprint < 0.7) {
    // Close to, a cat's paw is a skin of quick small ripples.
    vec3 a = noised((p.xz - BREEZE * uTime * 3.1) * 2.4), c = noised((p.xz - BREEZE * uTime * 4.0) * 5.3 + 9.0);
    n = normalize(n - vec3(a.y * 2.4 + c.y * 2.6, 0.0, a.z * 2.4 + c.z * 2.6) * 0.017 * paw * (1.0 - smoothstep(0.12, 0.7, footprint)));
  }
  roughness = clamp(roughness + paw * 0.16, 0.035, 0.5);
  float ndv = max(dot(n, -rd), 0.001);
  vec3 r = reflect(rd, n);
  // Ruffled water throws back sky from higher up, which is darker.
  r.y = abs(r.y) + 0.004 + paw * 0.14;
  r = normalize(r);

  vec3 refl = skyColor(r, false);
  // Rough choppy water blurs the reflected sky horizon via the prefiltered PMREM cubemap.
  vec3 pmremRefl = textureLod(uEnvPMREM, r, clamp(roughness * 7.0, 0.0, 5.0)).rgb;
  refl = mix(refl, pmremRefl, smoothstep(0.06, 0.34, roughness) * 0.65);
  if (uOmenSky.w > 0.01) {
    // Only the light survives on a moving surface. Broaden each reflected ray by
    // its roughness before the clouds, banks and Fresnel term attenuate it below.
    vec3 delta = r - uOmenSky.xyz;
    float spread = 0.010 + roughness * 0.14;
    float lamp = exp(-dot(delta, delta) / spread);
    vec3 glow = mix(vec3(0.026, 0.11, 0.087), vec3(0.38, 0.225, 0.067), lamp * lamp);
    refl += glow * lamp * min(uOmenSky.w, 1.0);
  }
  float rise = uCloud.y + 520.0;
  if (r.y > 0.025) {
    float c = coverageAt(p.xz + r.xz * rise / r.y);
    vec3 cloudCol = sunLight(2200.0) * 0.12 + skyLight(vec3(0.0, 1.0, 0.0)) / PI * 0.9;
    // A ruffled skin holds no sharp picture of a cloud: left sharp, its edges tear into holes.
    refl = mix(refl, cloudCol, smoothstep(0.04, 0.6 + 0.5 * paw, c) * smoothstep(0.025, 0.12, r.y) * 0.82 * (1.0 - 0.45 * paw));
  }
  vec4 ssr = waterSSR(rd * tw, r, tw, roughness, mix(jitter, 0.5, smoothstep(450.0, 1800.0, tw)));
  vec4 mirrored = ssr.a < 0.95 ? reflectedLand(p, r, footprint, mix(jitter, 0.5, smoothstep(900.0, 4000.0, tw))) : vec4(0.0);
  mirrored.a *= 1.0 - paw * 0.75;
  refl = mix(refl, mirrored.rgb, mirrored.a);
  refl = mix(refl, ssr.rgb, ssr.a * (1.0 - paw * 0.6));
  float landMask = max(mirrored.a, ssr.a);

  float shadow = horizonLight(0.5, land.x, shadeAt(p.xz).r) * cloudShadow(p) * keyShadow(p, vec3(0.0), 0.0, jitter * TAU);

  // Looking down through the water to the bed (project normal into camera screen space).
  float path = clamp(tScene - tw, 0.0, 900.0);
  vec2 nScreen = vec2(dot(n, uCamRight), dot(n, uCamUp));
  vec2 off = nScreen * 0.035 * clamp(path / 7.0, 0.0, 1.0) / (1.0 + tw * 0.003);
  vec2 cTex = 0.5 / vec2(textureSize(uColor, 0));
  vec2 suv = clamp(vUv * uUvScale, cTex, uUvScale - cTex);
  vec2 rov = clamp((vUv + off) * uUvScale, cTex, uUvScale - cTex);
  float behind = abs(textureLod(uDist, rov, 0.0).r);
  vec3 bed = behind > tw ? textureLod(uColor, rov, 0.0).rgb : textureLod(uColor, suv, 0.0).rgb;
  // Sunlight focused by the ripples into a moving net on the bed of the shallows.
  float shallows = exp(-bedDepth / 2.2) * (1.0 - smoothstep(45.0, 170.0, tw));
  if (shallows > 0.03 && uSunDir.y > 0.05) {
    vec3 hit = p + rd * min(path, bedDepth / max(-rd.y, 0.16));
    vec2 c = hit.xz + n.xz * 1.6;
    float a = gnoise(c * 1.3 + vec2(uTime * 0.55, uTime * 0.4) + gnoise(c * 0.7 - uTime * 0.25) * 0.9);
    float a2_ = gnoise(c * 1.8 - vec2(uTime * 0.42, -uTime * 0.52) + 17.0);
    float net = pow(max(1.0 - abs(a) * 2.5, 0.0), 3.0) + pow(max(1.0 - abs(a2_) * 2.5, 0.0), 3.0);
    bed *= 1.0 + (net * 1.32 - 0.20) * shallows * shadow * smoothstep(0.05, 0.4, uSunDir.y);
  }
  float thick = max(min(path, bedDepth * 2.6 + 0.4), 0.0);
  vec3 clear = exp(-thick * mix(vec3(0.27, 0.078, 0.055), vec3(0.21, 0.038, 0.034), max(b.lagoon, b.karst * 0.6)));
  vec3 deep = vec3(0.004, 0.026, 0.044);
  deep = mix(deep, vec3(0.004, 0.062, 0.072), b.lagoon);
  deep = mix(deep, vec3(0.006, 0.050, 0.040), b.karst);
  deep = mix(deep, vec3(0.006, 0.024, 0.048), b.frost);
  // Subtle organic open-ocean chlorophyll/current tinting avoids sterile uniform deep blue.
  float oceanVar = gnoise(p.xz / 2600.0 + 7.0) * 0.5 + 0.5;
  deep *= mix(vec3(0.84, 0.92, 1.08), vec3(1.06, 1.08, 0.96), oceanVar * smoothstep(18.0, 60.0, bedDepth));
  // Keep jewel-like turquoise tightly hugging true shallow reefs/shores while eliminating high-altitude deep-shelf striping.
  float highCalm = 1.0 - 0.72 * smoothstep(1800.0, 6500.0, tw) * smoothstep(5.0, 14.0, bedDepth);
  vec3 shallow = deep + vec3(0.003, 0.078, 0.072) * exp(-bedDepth / 7.2) * highCalm;
  // Looking down across a limestone shelf, the pale carbonate apron gives way quickly to cobalt.
  float tropical = smoothstep(0.56, 0.65, land.z);
  float drop = smoothstep(10.0, 32.0, bedDepth);
  shallow = mix(shallow, mix(vec3(0.004, 0.084, 0.082), vec3(0.0018, 0.014, 0.040), drop), tropical * smoothstep(4.0, 14.0, bedDepth) * highCalm);
  shallow = mix(shallow, vec3(0.018, 0.082, 0.048), ford * 0.8);
  // Its channels run darker and bluer than the banks between them, and so read from the air.
  float channel = ford * smoothstep(0.7, 1.1, bedDepth);
  shallow = mix(shallow, vec3(0.003, 0.043, 0.062), channel);
  clear *= 1.0 - 0.55 * channel;
  vec3 lightIn = sunLight(0.0) * max(uSunDir.y, 0.0) * shadow + skyLight(vec3(0.0, 1.0, 0.0)) + uMoonLight * 0.4;
  vec3 body = bed * clear + shallow * lightIn * (1.0 - clear) * 0.95;
  // Sunlight glowing through the backs of waves.
  float through = pow(max(dot(rd, normalize(vec3(uSunDir.x, -0.15, uSunDir.z))), 0.0), 4.0);
  body += vec3(0.012, 0.115, 0.095) * sunLight(0.0) * 0.19 * through * clamp(length(n.xz) * 9.0, 0.0, 1.0) * shadow;

  float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0) * (1.0 - roughness * 0.8);
  F *= (1.0 - paw * 0.3) * (1.0 - ford * 0.28);
  vec3 col = mix(body, refl, F);
  // Looked down into, ruffled water is plainly darker; along it, only a little.
  col = mix(col, col * vec3(0.4, 0.57, 0.76), paw * mix(0.5, 0.9, smoothstep(0.14, 0.55, -rd.y)));

  // The glitter path: physically-based GGX (a = roughness^2, a2 = a^2) with Smith G shadowing.
  vec3 key = uSunDir.y > -0.02 ? uSunDir : uMoonDir;
  vec3 keyLight = uSunDir.y > -0.02 ? sunLight(0.0) : uMoonLight * 2.2;
  vec3 hv = normalize(key - rd);
  float ndh = max(dot(n, hv), 0.0);
  float ndl = max(dot(n, key), 0.001);
  float a = roughness * roughness;
  float a2 = max(a * a, 0.00018);
  float dd = ndh * ndh * (a2 - 1.0) + 1.0;
  float D = a2 / (PI * dd * dd);
  float kG = (roughness + 1.0);
  kG = (kG * kG) * 0.125;
  float G = (ndv / (ndv * (1.0 - kG) + kG)) * (ndl / (ndl * (1.0 - kG) + kG));
  float Fh = 0.02 + 0.98 * pow(1.0 - max(dot(hv, -rd), 0.0), 5.0);
  col += keyLight * min(D * G * Fh / max(4.0 * ndv * ndl, 0.08), 38.0) * ndl * shadow * (1.0 - landMask);
  // Power-of-two stabilized discrete wave-facet glints across the sun's road.
  float road = max(dot(normalize(vec3(rd.x, 0.0, rd.z)), normalize(vec3(key.x, 0.0, key.z) + 1e-5)), 0.0);
  if (road > 0.2 && tw < 1500.0 && uSunDir.y > 0.02) {
    float logC = log2(max(0.28, footprint * 1.35));
    float oct0 = floor(logC), octF = logC - oct0;
    float flash = 0.0;
    for (int oi = 0; oi < 2; oi++) {
      float cell = exp2(oct0 + float(oi));
      vec2 g = (p.xz - BREEZE * uTime * 1.7) / cell + n.xz * 4.5;
      vec2 f = fract(g) - 0.5;
      ivec2 c = ivec2(floor(g));
      float lot = hash12(c, 9u + uint(oi) * 7u);
      float fl = step(0.955 - paw * 0.05, lot) * max(sin(uTime * (3.0 + fract(lot * 97.0) * 5.0) + lot * 220.0), 0.0) * (1.0 - smoothstep(0.08, 0.42, length(f)));
      flash += fl * (oi == 0 ? 1.0 - octF : octF);
    }
    col += keyLight * flash * pow(road, 5.0) * shadow * (1.0 - landMask) * (1.0 - smoothstep(600.0, 1500.0, tw)) * 2.4 * (1.0 - smoothstep(0.45, 0.9, uSunDir.y) * 0.5);
  }

  // Surf along the shores, and ice in the north.
  float edge = 1.0 - smoothstep(0.0, 5.5, bedDepth);
  float foam = 0.0;
  if (edge > 0.0 && tw < 9000.0) {
    float wob = gnoise(p.xz / 23.0) * 1.1 + gnoise(p.xz / 6.0 + uTime * 0.14) * 0.4;
    float bands = smoothstep(0.62, 0.98, sin(bedDepth * 2.35 + uTime * 1.15 + wob * 2.4));
    float lace = smoothstep(-0.25, 0.35, gnoise(p.xz / 3.1 + vec2(uTime * 0.2, 0.0)) + gnoise(p.xz / 11.0) * 0.5);
    foam = edge * (bands * 0.75 + (1.0 - smoothstep(0.0, 0.9, bedDepth + wob * 0.4))) * mix(0.65, lace, 1.0 - smoothstep(1500.0, 4000.0, tw));
  }
  float wake = 0.0;
  for (int i = 0; i < 24; i++) {
    vec4 w = uWake[i];
    if (w.w <= 0.0) continue;
    float spread = 1.6 + w.z * 7.5;
    float d = length(p.xz - w.xy);
    if (d > spread * 2.0) continue;
    float ring = exp(-pow((d - spread * 0.65) / (spread * 0.28), 2.0)) + 0.55 * exp(-d * d / (spread * 0.7));
    wake = max(wake, ring * w.w * exp(-w.z * 0.85));
  }
  if (wake > 0.001) wake *= smoothstep(-0.45, 0.35, gnoise(p.xz / 1.15) + gnoise(p.xz / 3.7) * 0.7);
  // A skimming wing leaves a wide, soft trail. Where its dive breaks the
  // surface, the smaller, steeper impact waves take over this patch instead.
  if (uCrossingCount>0 && tw<340.0 && wake>.001) {
    for(int j=0;j<4;j++) {
      if(j>=uCrossingCount) break;
      vec4 e=uImpact[j];
      if(uCourse[j].w<0.) continue;
      float d=length(p.xz-e.xy);
      float takeover=(1.-smoothstep(5.5,14.,d))*(1.-smoothstep(1.8,3.1,e.z));
      wake*=1.-.97*takeover;
    }
  }
  // Over the sill the water breaks white round the stones and fusses in the shallowest runs.
  if (ford > 0.001) {
    foam *= 1.0 - ford * 0.85;
    if (tw < 420.0) {
      vec2 side = vec2(-FORD_FLOW.y, FORD_FLOW.x);
      vec2 q = vec2(dot(p.xz, side), dot(p.xz, FORD_FLOW));
      float run = smoothstep(0.46, 0.72, gnoise(vec2(q.x * 1.25, q.y * 0.42 - uTime * 0.62)) + gnoise(vec2(q.x * 3.9, q.y * 2.4 - uTime * 3.4)) * 0.42 + gnoise(p.xz / 7.0) * 0.28);
      run *= ford * (1.0 - smoothstep(0.42, 0.9, bedDepth)) * (1.0 - smoothstep(60.0, 250.0, tw));
      foam = max(foam, max(run * 0.8, fordFoam(p.xz, uTime)) * (1.0 - smoothstep(250.0, 420.0, tw)));
    }
  }
  // Open-ocean whitecaps breaking on steep wave crests in storms and strong gusts.
  float whitecap = smoothstep(0.32, 0.78, crestFoam) * smoothstep(3.0, 16.0, bedDepth) * clamp(uStorm * 0.85 + paw * 0.45, 0.0, 1.0) * (1.0 - uCalm);
  foam = clamp(foam + whitecap * 0.78 + wake * 1.35 + impact.z, 0.0, 1.0);
  vec3 foamLit = litSurface(vec3(0.82), vec3(0.0, 1.0, 0.0), 0.0, shadow, 1.0);
  col = mix(col, foamLit, foam * 0.88);
  // On summer nights disturbed water glows.
  col += vec3(0.05, 0.78, 0.90) * (wake * 0.92 + foam * 0.07) * uNight * (1.0 - b.frost);

  if (uDeep.w > 0.001 && bedDepth > 6.0) {
    vec2 q = p.xz - uDeep.xy;
    float cs = cos(uDeep.z), sn = sin(uDeep.z);
    q = vec2(cs * q.x + sn * q.y, sn * q.x - cs * q.y);       // x across, y along toward the head
    float sway = sin(q.y * 0.011 - uTime * 0.42) * 46.0 * (1.0 - smoothstep(-420.0, 250.0, q.y));
    q.x -= sway;
    float wob = gnoise(q / 55.0 + vec2(0.0, uTime * 0.08)) * 0.16;
    float body = length(q / vec2(78.0 * (0.3 + 0.7 * smoothstep(-470.0, -60.0, q.y)), 450.0)) - 1.0 + wob;
    float fins = length((q - vec2(0.0, 90.0 - abs(q.x) * 0.55)) / vec2(250.0, 34.0)) - 1.0 + wob;
    float arms = 9.0;
    if (q.y < -330.0 && q.y > -660.0) {
      float reach = clamp((-q.y - 330.0) / 330.0, 0.0, 1.0);
      for (int i = 0; i < 4; i++) {
        float side = float(i) - 1.5;
        float ax = side * 60.0 * reach + sin(q.y * 0.021 + side * 2.0 + uTime * 0.7) * 28.0 * reach;
        arms = min(arms, abs(q.x - ax) / (12.0 * (1.0 - reach) + 1.0) - 1.0);
      }
    }
    float dark = (1.0 - smoothstep(-0.35, 0.3, min(min(body, fins), arms))) * uDeep.w;
    col = mix(col, col * vec3(0.10, 0.16, 0.19), dark * 0.92 * (1.0 - F * 0.5));
    for (int i = 0; i < 6; i++) {
      float side = i % 2 == 0 ? -1.0 : 1.0;
      vec2 at = vec2(side * (22.0 + float(i / 2) * 7.0), 330.0 - float(i / 2) * 46.0);
      float blink = smoothstep(-0.2, 0.4, sin(uTime * 0.31 + float(i / 2) * 1.7));
      col += vec3(0.25, 1.0, 0.72) * exp(-dot(q - at, q - at) / 46.0) * uDeep.w * blink * 0.55 * (0.12 + uNight);
    }
  }
  if (b.frost > 0.02) {
    vec2 ice = seaIce(p.xz, bedDepth, b.frost, tw);
    if (ice.x > 0.002) {
      vec3 ir = tw < 3500.0 ? noised(p.xz / 4.2 + 13.0) : vec3(0.0);
      float rim = 1.0 - smoothstep(0.08, 0.24, ice.y);
      vec3 iceN = normalize(vec3(-ir.y * 0.16, 1.0, -ir.z * 0.16));
      vec3 iceAlb = mix(vec3(0.72, 0.82, 0.92), vec3(0.52, 0.74, 0.88), rim * 0.65) * (0.94 + 0.08 * ir.x);
      vec3 iceCol = litPBR(iceAlb, iceN, rd, 0.0, shadow, 0.92, mix(0.28, 0.14, rim), 0.0);
      col = mix(col, iceCol, ice.x);
    }
  }
  return col;
}

// Sunlight bent back out of falling water, forty-two degrees from the point opposite the sun.
vec3 rainbow(vec3 rd) {
  if (uRainbow <= 0.002 || rd.y < -0.02) return vec3(0.0);
  float angle = degrees(acos(clamp(dot(rd, -uSunDir), -1.0, 1.0)));
  float k = (angle - 40.0) / 2.6;
  float k2 = (53.6 - angle) / 3.6;
  vec3 col = vec3(0.0);
  if (k > 0.0 && k < 1.0) col = vec3(smoothstep(0.45, 0.8, k) + 0.25 * (1.0 - smoothstep(0.0, 0.2, k)), exp(-pow((k - 0.52) * 4.2, 2.0)), exp(-pow((k - 0.24) * 4.4, 2.0))) * sin(k * 3.14159);
  if (k2 > 0.0 && k2 < 1.0) col += vec3(smoothstep(0.45, 0.8, k2), exp(-pow((k2 - 0.52) * 4.2, 2.0)), exp(-pow((k2 - 0.24) * 4.4, 2.0))) * sin(k2 * 3.14159) * 0.28;
  col += vec3(0.1) * (1.0 - smoothstep(36.0, 40.5, angle)) * smoothstep(24.0, 38.0, angle) * 0.35;
  return col * sunLight(900.0) * uRainbow * 0.05 * smoothstep(-0.02, 0.06, rd.y);
}

void main() {
  vec3 rd = viewRay(vUv);
  vec2 suv = vUv * uUvScale;
  float tSigned = texture(uDist, suv).r;     // negative marks the traveller
  float tScene = abs(tSigned);
  float jitter = ign(gl_FragCoord.xy, mod(uFrame, 8.0));
  float tw = rd.y < -0.0002 ? -uCamPos.y / rd.y : 1e9;
  tw = crossingHit(uCamPos,rd,tw);
  vec3 col;
  float dist;
  if (tw < tScene && tw < 140000.0) {
    col = water(rd, tw, tScene, jitter);
    dist = tw;
  } else if (tScene < 150000.0) {
    col = texture(uColor, suv).rgb;
    if (uUseAo > 0.5 && tSigned > 0.0 && tScene < 310.0) {
      vec2 aoc = textureLod(uAoTex, vUv * uAoScale, 0.0).rg;
      col *= mix(1.0, aoc.r, 0.52) * mix(0.45, 1.0, aoc.g);
    }
    dist = tScene;
  } else {
    // Sky, including the thin band under the horizon where the sea runs out of draw distance.
    vec3 d = rd.y < 0.0 && tw < 1e8 ? normalize(vec3(rd.x, 0.002, rd.z)) : rd;
    col = skyColor(d, true);
    col = skyValleyMist(col, rd);
    col += rainbow(rd);
    oColor = vec4(col, 1.0);
    oDist = 200000.0;
    return;
  }
  vec3 froxelScatter, froxelTrans;
  sampleFroxelAerial(vUv, dist, froxelScatter, froxelTrans);
  col = col * froxelTrans + froxelScatter;
  col += rainbow(rd) * smoothstep(250.0, 1800.0, dist);
  // Melt the far edge of the world cleanly inside clipmap level 6's worst-case reach (58.98 km).
  // Ground that stands high over the sea is seen from farther: the far lands' summits keep their
  // edge until 49 km, where a hill's has long gone.
  float far = smoothstep(mix(38000.0, 49000.0, smoothstep(1900.0, 4300.0, uCamPos.y + rd.y * dist)), 57500.0, dist);
  if (far > 0.0) col = mix(col, skyColor(normalize(vec3(rd.x, 0.004, rd.z)), false), far);
  oColor = vec4(col, 1.0);
  oDist = dist == tScene && tSigned < 0.0 ? tSigned : dist;
}`;
