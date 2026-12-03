// Reading the land, and the light that falls on everything standing on it.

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
    if (clipEdge((p - uClip[l].xy) * uClip[l].z) < 0.46) return float(l);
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

float forestDensity(vec2 p, float h, float steep, vec2 clim) {
  Biome b = biomeAt(clim);
  float cover = 0.50;
  cover = mix(cover, 0.31, b.steppe);
  cover = mix(cover, 0.47, b.blossom);
  cover = mix(cover, 0.03, b.desert);
  cover = mix(cover, 0.46, b.lagoon);
  cover = mix(cover, 0.74, b.karst);
  cover = mix(cover, 0.20, b.frost);
  float clump = gnoise(p / 430.0) * 0.55 + gnoise(p / 137.0 + 5.0) * 0.32 + gnoise(p / 43.0 + 9.0) * 0.15;
  float d = smoothstep(-0.06, 0.17, clump + (cover - 0.5) * 0.9);
  float line = treeLine(clim.x) + gnoise(p / 95.0) * 70.0;
  d *= smoothstep(2.6, 9.0, h) * (1.0 - smoothstep(line - 150.0, line + 50.0, h));
  d *= 1.0 - smoothstep(0.23, 0.43, steep);
  return d * step(0.05, cover);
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

uniform vec3 uBirdPos;
uniform float uBirdShade;     // 1 on the wing; 0 on foot, where the walker casts their own
// The traveller's own shadow, racing along below.
float birdShadow(vec3 wp) {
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
// shadow applies to whichever body is the key light; the shadow map follows it.
vec3 litSurface(vec3 albedo, vec3 n, float y, float shadow, float ao) {
  float day = step(-0.04, uSunDir.y);
  vec3 sun = sunLight(y) * max(dot(n, uSunDir), 0.0) * mix(1.0, shadow, day);
  vec3 moon = uMoonLight * max(dot(n, uMoonDir), 0.0) * mix(shadow, 1.0, day);
  return albedo * (sun + moon + skyLight(n) * ao) / PI;
}
`;

export const PROJECT_GLSL = `
uniform mat4 uViewProj;       // camera at the origin
uniform float uLogDepth;
vec4 project(vec3 rel) {
  vec4 c = uViewProj * vec4(rel, 1.0);
  c.z = (log2(max(1e-6, 1.0 + c.w)) * uLogDepth - 1.0) * c.w;
  return c;
}
`;
