// Reading the land, and the light that falls on everything standing on it.
import { SNOW_LINE, glslFloat as f } from '../world/biomes.js';
import { LIGHTS_GLSL, LIT_SURFACE, LIT_PBR } from './world-lights.js';

// World lights (./world-lights.js, docs/unbound.md) are spliced into litSurface() and litPBR()
// below. Without ?unbound=1 each of those strings is empty and this file's shaders are, to the
// byte, the ones they always were. The two statements a surface shader uses are passed on here.
export { LIT_AT, LIT_ADD } from './world-lights.js';

export const WORLD_GLSL = `
uniform sampler2D uScorch;        // r: burnt ground, g: burning now
uniform vec4 uScorchMap;          // origin x, origin z, 1 / extent, unused
uniform float uWet;               // rain wetness
uniform float uStorm;             // wind and storm strength
vec2 scorchAt(vec2 p) {
  vec2 uv = (p - uScorchMap.xy) * uScorchMap.z;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec2(0.0);
  return textureLod(uScorch, uv, 0.0).rg;
}

uniform sampler2DArray uHeight;
uniform sampler2DArray uShade;    // r: how far below the light line, g: sky visibility
uniform vec4 uClip[7];            // origin x, origin z, 1 / extent, texel

float clipEdge(vec2 uv) { vec2 e = abs(uv - 0.5); return max(e.x, e.y); }

float finestLod(vec2 p) {
  for (int l = 0; l < 6; l++) {
    float m = clipEdge((p - uClip[l].xy) * uClip[l].z);
    if (m < 0.46) return float(l) + smoothstep(0.41, 0.46, m);
  }
  return 6.0;
}

// Height, gully value, temperature, moisture. Blends to the coarser level at fractions and edges.
vec4 terrainAt(vec2 p, float lod) {
  lod = clamp(lod, 0.0, 6.0);
  int first = int(lod);
  for (int l = first; l < 7; l++) {
    vec2 uv = (p - uClip[l].xy) * uClip[l].z;
    float m = clipEdge(uv);
    if (m < 0.492 || l == 6) {
      vec4 a = textureLod(uHeight, vec3(uv, float(l)), 0.0);
      float k = max(l == first ? fract(lod) : 0.0, smoothstep(0.455, 0.49, m));
      if (k > 0.001 && l < 6) {
        vec2 uv2 = (p - uClip[l + 1].xy) * uClip[l + 1].z;
        a = mix(a, textureLod(uHeight, vec3(uv2, float(l + 1)), 0.0), k);
      }
      return a;
    }
  }
  return vec4(0.0);
}

vec2 shadeAt(vec2 p) {
  for (int l = 0; l < 7; l++) {
    vec2 uv = (p - uClip[l].xy) * uClip[l].z;
    float m = clipEdge(uv);
    if (m < 0.48 || l == 6) {
      vec2 a = textureLod(uShade, vec3(uv, float(l)), 0.0).rg;
      float k = smoothstep(0.42, 0.478, m);
      if (k > 0.001 && l < 6) {
        vec2 uv2 = (p - uClip[l + 1].xy) * uClip[l + 1].z;
        a = mix(a, textureLod(uShade, vec3(uv2, float(l + 1)), 0.0).rg, k);
      }
      return a;
    }
  }
  return vec2(-100.0, 1.0);
}

// Is a point at height y lit past the mountains? ground is the land height beneath it.
float horizonLight(float y, float ground, float below) {
  return 1.0 - smoothstep(-1.0, 11.0, ground + below - y);
}

vec3 terrainNormal(vec2 p, float lod) {
  float e = 2.0 * exp2(clamp(lod, 0.0, 6.0));
  float l = terrainAt(p - vec2(e, 0.0), lod).x, r = terrainAt(p + vec2(e, 0.0), lod).x;
  float d = terrainAt(p - vec2(0.0, e), lod).x, u = terrainAt(p + vec2(0.0, e), lod).x;
  return normalize(vec3(l - r, 2.0 * e, d - u));
}

float treeLine(float temp) { return mix(160.0, 1080.0, smoothstep(0.17, 0.55, temp)); }
float snowLine(float temp) { return mix(${f(SNOW_LINE.low)}, ${f(SNOW_LINE.high)}, smoothstep(${f(SNOW_LINE.tempLow)}, ${f(SNOW_LINE.tempHigh)}, temp)); }

float woodland(vec2 p, float h, float steep, vec2 clim, Biome b, float ridge, bool stands) {
  float cover = 0.50;
  cover = mix(cover, 0.31, b.steppe);
  cover = mix(cover, 0.47, b.blossom);
  cover = mix(cover, 0.03, b.desert);
  cover = mix(cover, 0.46, b.lagoon);
  cover = mix(cover, 0.74, b.karst);
  cover = mix(cover, 0.20, b.frost);
  float grove = gnoise(p / 137.0 + 5.0);
  float clump = gnoise(p / 430.0) * 0.55 + grove * 0.32 + gnoise(p / 43.0 + 9.0) * 0.15;
  if (stands) {
    // Blossom trees gather into islands of crown. Dry uplands shed their
    // trees first; watercourses retain belts across the steppe.
    clump += b.blossom * (grove * 0.60 + 0.018);
    float lowland = 1.0 - smoothstep(14.0, 110.0, h);
    clump += b.steppe * (0.19 * lowland + 0.14 * grove - 0.015
      - 0.10 * smoothstep(0.01, 0.34, ridge));
  }
  float d = smoothstep(-0.06, 0.17, clump + (cover - 0.5) * 0.9);
  float line = treeLine(clim.x) + gnoise(p / 95.0) * 70.0;
  d *= smoothstep(2.6, 9.0, h) * (1.0 - smoothstep(line - 150.0, line + 50.0, h));
  d *= 1.0 - smoothstep(0.23, 0.43, steep);
  return d * step(0.05, cover);
}

// Habitat and saved site placement use the broad forest. Rendering shares the
// finer stand boundaries between geometry, distant canopy and the forest floor.
float forestDensity(vec2 p, float h, float steep, vec2 clim) {
  return woodland(p, h, steep, clim, biomeAt(clim), 0.0, false);
}
float treeStands(vec2 p, vec4 land, float steep, Biome b) {
  return woodland(p, land.x, steep, land.zw, b, land.y, true);
}
float coniferShare(vec2 p, float h, vec2 clim, Biome b) {
  float share = clamp(smoothstep(0.64, 0.38, clim.x) + smoothstep(170.0, 620.0, h) * 0.65, 0.0, 1.0);
  share *= (1.0 - b.blossom * 0.92) * (1.0 - b.steppe * 0.7) * (1.0 - b.karst * 0.85);
  return clamp(share + gnoise(p / 260.0 + 2.0) * 0.45, 0.0, 1.0);
}
`;

export const WEATHER_GLSL = `
uniform sampler2D uWeather;
uniform vec4 uCloud;          // coverage, base altitude, top altitude, density
uniform vec2 uWind;

float coverageAt(vec2 p) {
  float a = textureLod(uWeather, (p + uWind) / 52000.0, 0.0).r;
  float b = textureLod(uWeather, (p + uWind * 1.35) / 14500.0 + vec2(0.37, 0.61), 0.0).g;
  float c = a * 0.72 + b * 0.58 - 0.15;
  return clamp((c - (1.0 - uCloud.x)) * 2.5, 0.0, 1.0);
}
`;

export const LIGHT_GLSL = `
uniform sampler2D uAmbient;
uniform float uSunE;
uniform vec3 uMoonDir;
uniform vec3 uMoonLight;
uniform vec3 uNightAmbient;

uniform highp sampler2DArrayShadow uSunMap;   // three nested depth maps seen from the key light
uniform mat4 uSunMat0;
uniform mat4 uSunMat1;
uniform mat4 uSunMat2;
uniform vec4 uSunReach;       // widest half-width, depth half-range, map size, strength
// How much of the key light reaches a point past trees, bodies and stones. Safe in vertex shaders.
float sunShadow(vec3 wp) {
  if (uSunReach.w <= 0.001) return 1.0;
  vec3 rel = wp - uCamPos;
  float k = 0.0;
  vec3 q = (uSunMat0 * vec4(rel, 1.0)).xyz;
  if (max(abs(q.x), abs(q.y)) > 0.96) {
    k = 1.0;
    q = (uSunMat1 * vec4(rel, 1.0)).xyz;
    if (max(abs(q.x), abs(q.y)) > 0.96) {
      k = 2.0;
      q = (uSunMat2 * vec4(rel, 1.0)).xyz;
      if (max(abs(q.x), abs(q.y)) > 0.98) return 1.0;
    }
  }
  if (abs(q.z) > 1.0) return 1.0;
  float bias = (k < 0.5 ? 0.045 : k < 1.5 ? 0.13 : 0.5) / uSunReach.y;
  vec2 uv = q.xy * 0.5 + 0.5;
  float z = q.z * 0.5 + 0.5 - bias * 0.5;
  float step_ = 1.35 / uSunReach.z;
  float s = texture(uSunMap, vec4(uv + vec2(-0.94, -0.34) * step_, k, z))
          + texture(uSunMap, vec4(uv + vec2(0.34, -0.94) * step_, k, z))
          + texture(uSunMap, vec4(uv + vec2(0.94, 0.34) * step_, k, z))
          + texture(uSunMap, vec4(uv + vec2(-0.34, 0.94) * step_, k, z));
  s *= 0.25;
  if (k > 1.5) s = mix(s, 1.0, smoothstep(0.75, 0.98, max(abs(q.x), abs(q.y))));
  return mix(1.0, s, uSunReach.w);
}

// One map's reading with a penumbra of about the same width in metres in every map. n and lift
// hold casters off themselves (zero n for the ground, which casts nothing).
float shadowCascade(mat4 m, float k, vec3 rel, vec3 n, vec3 key, float lift, float spin, out float edge) {
  float inv = length(vec3(m[0][0], m[1][0], m[2][0]));          // one over the half width
  float texel = 2.0 / max(inv * uSunReach.z, 1e-9);
  vec3 q = (m * vec4(rel + n * texel * 1.5 + key * (lift + texel * 0.6), 1.0)).xyz;
  edge = max(abs(q.x), abs(q.y));
  if (edge > 0.985 || abs(q.z) > 1.0) { edge = 2.0; return 1.0; }
  float z = q.z * 0.5 + 0.5 - (0.016 + texel * 0.5) / uSunReach.y * 0.5;
  vec2 uv = q.xy * 0.5 + 0.5;
  float radius = max(0.05, texel * 1.1) * inv * 0.5;
  float s = 0.0;
  for (int i = 0; i < 5; i++) {
    float a = float(i) * 2.39996 + spin;
    s += texture(uSunMap, vec4(uv + vec2(cos(a), sin(a)) * radius * sqrt((float(i) + 0.5) / 5.0), k, z));
  }
  return s / 5.0;
}
// For fragment shaders: soft edges, the maps blended where they meet. spin turns the samples
// from pixel to pixel and frame to frame, and the temporal filter averages them.
float sunShadowSoft(vec3 wp, vec3 n, float lift, float spin) {
  if (uSunReach.w <= 0.001) return 1.0;
  vec3 rel = wp - uCamPos;
  vec3 key = uSunDir.y > -0.04 ? uSunDir : uMoonDir;
  float edge;
  float s = shadowCascade(uSunMat0, 0.0, rel, n, key, lift, spin, edge);
  float held = 1.0 - smoothstep(0.83, 0.97, edge);
  float lit = s * held;
  if (held < 0.995) {
    s = shadowCascade(uSunMat1, 1.0, rel, n, key, lift, spin, edge);
    float w = (1.0 - held) * (1.0 - smoothstep(0.86, 0.97, edge));
    lit += s * w;
    held += w;
    if (held < 0.995) {
      s = shadowCascade(uSunMat2, 2.0, rel, n, key, lift, spin, edge);
      w = (1.0 - held) * (1.0 - smoothstep(0.72, 0.97, edge));
      lit += s * w;
      held += w;
    }
  }
  return mix(1.0, lit + (1.0 - held), uSunReach.w);
}

uniform vec3 uBirdPos;
uniform float uBirdShade;     // 1 for the high-flying bird's soft mark; 0 once the maps draw it
float birdMark(vec3 wp) {
  if (uBirdShade < 0.5) return 1.0;
  vec3 key = uSunDir.y > -0.04 ? uSunDir : uMoonDir;
  vec3 d = uBirdPos - wp;
  float t = dot(d, key);
  if (t < 1.6 || t > 420.0) return 1.0;
  vec3 off = d - key * t;
  float soft = 0.7 + t * 0.012;
  float r = length(off * vec3(1.0, 1.35, 1.0));
  return 1.0 - 0.7 * (1.0 - smoothstep(1.1, 3.0 + soft, r)) * (1.0 - smoothstep(60.0, 420.0, t)) * smoothstep(1.6, 3.4, t);
}
uniform vec4 uHooves[4];       // a horse's hooves: x, ground y, z, how firmly down (0: none)
uniform vec4 uBelly;           // beneath its middle: x, ground y, z, heading
uniform float uBellyOn;        // how much it stands over the ground there
// The dark where a horse meets the ground. Its thin leg shadows are lost among the grass, and
// without this its body's shadow seems to float off on its own.
float footShade(vec3 wp) {
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    vec3 d = wp - uHooves[i].xyz;
    if (uHooves[i].w > 0.0 && dot(d.xz, d.xz) < 0.5) s = max(s, uHooves[i].w * exp(-dot(d.xz, d.xz) / 0.075) * (1.0 - smoothstep(0.14, 0.5, d.y)));
  }
  vec3 d = wp - uBelly.xyz;
  if (uBellyOn > 0.0 && dot(d.xz, d.xz) < 6.0) {
    vec2 f = vec2(sin(uBelly.w), -cos(uBelly.w));
    vec2 l = vec2(dot(d.xz, f) / 1.25, dot(d.xz, vec2(-f.y, f.x)) / 0.62);
    s = max(s, 0.82 * uBellyOn * exp(-dot(l, l) * dot(l, l) * 0.9) * (1.0 - smoothstep(0.15, 0.75, d.y)));
  }
  return 1.0 - 0.82 * s;
}
// Everything that comes between a point and the key light, near at hand: the maps, the
// traveller's own shadow racing along far below, and the horse's contact with the ground.
float birdShadow(vec3 wp) { return sunShadow(wp) * birdMark(wp) * footShade(wp); }
// The same, softly, for fragment shaders.
float keyShadow(vec3 wp, vec3 n, float lift, float spin) { return sunShadowSoft(wp, n, lift, spin) * birdMark(wp) * footShade(wp); }
vec3 sunLight(float y) {
  return uSunE * lightTransmittance(RG + max(y, 0.0) * 0.001 + 0.12, uSunDir.y);
}
vec3 skyLight(vec3 n) {
  vec3 up = texelFetch(uAmbient, ivec2(0, 0), 0).rgb;
  vec3 toward = texelFetch(uAmbient, ivec2(1, 0), 0).rgb;
  vec3 away = texelFetch(uAmbient, ivec2(2, 0), 0).rgb;
  vec3 ground = texelFetch(uAmbient, ivec2(3, 0), 0).rgb;
  vec2 s = normalize(uSunDir.xz + vec2(1e-5, 0.0));
  vec3 side = mix(away, toward, dot(n.xz, s) * 0.5 + 0.5);
  vec3 irr = n.y > 0.0 ? mix(side, up, n.y) : mix(side, ground, -n.y);
  return irr * uSunE * 1.35 + uNightAmbient * (0.65 + 0.35 * n.y);
}
float cloudShadow(vec3 wp) {
  vec3 key = uSunDir.y > -0.04 ? uSunDir : uMoonDir;
  float rise = uCloud.y + 480.0 - wp.y;
  if (rise < 0.0) return 1.0;
  float c = coverageAt(wp.xz + key.xz * rise / max(key.y, 0.14));
  return 1.0 - 0.72 * smoothstep(0.05, 0.62, c);
}
${LIGHTS_GLSL}// shadow applies to whichever body is the key light; the shadow map follows it.
vec3 litSurface(vec3 albedo, vec3 n, float y, float shadow, float ao) {
  float day = step(-0.04, uSunDir.y);
  vec3 sun = sunLight(y) * max(dot(n, uSunDir), 0.0) * mix(1.0, shadow, day);
  vec3 moon = uMoonLight * max(dot(n, uMoonDir), 0.0) * mix(shadow, 1.0, day);
  return albedo * (sun + moon + skyLight(n) * ao${LIT_SURFACE}) / PI;
}

uniform samplerCube uEnvPMREM;
vec3 fresnelSchlickRough(float cosTheta, vec3 F0, float rough) {
  return F0 + (max(vec3(1.0 - rough), F0) - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}
float ggxD(float ndh, float a2) {
  float d = ndh * ndh * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d + 1e-5);
}
float smithV(float ndv, float ndl, float r) {
  float k = (r + 1.0); k = (k * k) * 0.125;
  float gv = ndv / (ndv * (1.0 - k) + k);
  float gl = ndl / (ndl * (1.0 - k) + k);
  return (gv * gl) / max(4.0 * ndv * ndl, 1e-4);
}
// Unified energy-conserving GGX PBR + mipmapped PMREM specular IBL + atmospheric diffuse.
vec3 litPBR(vec3 albedo, vec3 n, vec3 view, float y, float shadow, float ao, float rough, float metallic) {
  float r = clamp(rough, 0.07, 0.98);
  float a = r * r, a2 = a * a;
  vec3 V = -view;
  float ndv = max(dot(n, V), 0.001);
  vec3 F0 = mix(vec3(0.04), albedo, metallic);
  float day = step(-0.04, uSunDir.y);
  vec3 sunCol = sunLight(y) * mix(1.0, shadow, day);
  float ndl = max(dot(n, uSunDir), 0.0);
  vec3 direct = vec3(0.0);
  if (ndl > 0.0) {
    vec3 H = normalize(uSunDir + V);
    float ndh = max(dot(n, H), 0.0);
    float vdh = max(dot(V, H), 0.0);
    vec3 F = F0 + (1.0 - F0) * pow(clamp(1.0 - vdh, 0.0, 1.0), 5.0);
    vec3 spec = (ggxD(ndh, a2) * smithV(ndv, ndl, r)) * F;
    vec3 kD = (1.0 - F) * (1.0 - metallic);
    direct = (kD * albedo / PI + spec) * sunCol * ndl;
  }
  float mndl = max(dot(n, uMoonDir), 0.0);
  if (mndl > 0.0) {
    vec3 Hm = normalize(uMoonDir + V);
    float mspec = ggxD(max(dot(n, Hm), 0.0), a2) * smithV(ndv, mndl, r) * 0.04;
    direct += (albedo * (1.0 - metallic) / PI + vec3(mspec)) * uMoonLight * mndl * mix(shadow, 1.0, day);
  }
${LIT_PBR}  vec3 kS = fresnelSchlickRough(ndv, F0, r);
  vec3 kD = (1.0 - kS) * (1.0 - metallic);
  vec3 diffIBL = kD * albedo * (skyLight(n) / PI) * ao;
  vec3 R = reflect(view, n);
  vec3 envSpec = textureLod(uEnvPMREM, R, r * 5.0).rgb;
  float envScale = mix(0.85, 0.22, r) * (0.35 + 0.65 * ao);
  vec3 specIBL = envSpec * kS * envScale;
  return direct + diffIBL + specIBL;
}
`;

export const PROJECT_GLSL = `
uniform mat4 uViewProj;       // camera at the origin
uniform float uLogDepth;
uniform float uOrtho;         // 1 while drawing a shadow map: the light's flat, straight view
vec4 project(vec3 rel) {
  vec4 c = uViewProj * vec4(rel, 1.0);
  // In a shadow map, casters far up toward the sun are pressed onto the near face, not clipped.
  if (uOrtho > 0.5) { c.z = max(c.z, -0.9999 * c.w); return c; }
  if (uLogDepth > 0.0) c.z = (log2(max(1e-6, 1.0 + c.w)) * uLogDepth - 1.0) * c.w;
  return c;
}
`;
