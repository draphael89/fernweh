// 32x32x32 camera-frustum froxel aerial perspective LUT packed into a 256x128 (8x4 tiles) 2D atlas.
// Pass 1 evaluates local slice scattering + RGB transmittance (Rayleigh + Mie + multi-scatter +
// mountain horizon shafts + cloud shadows + alpine basin valley mist). Pass 2 integrates front-to-back.
import { COMMON } from './common.js';
import { BIOME_GLSL } from './biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from './atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL } from './world.js';
import { FAR_FROM, LAND_CEILING, HOME_CEILING } from '../world/provinces.js';

export const FROXEL_XY = 32;
export const FROXEL_Z = 32;
export const FROXEL_COLS = 8;
export const FROXEL_ROWS = 4;
export const FROXEL_W = FROXEL_XY * FROXEL_COLS; // 256
export const FROXEL_H = FROXEL_XY * FROXEL_ROWS; // 128
export const FROXEL_FAR = 70000.0;
export const FROXEL_POW = 2.2;

export const FROXEL_LOOKUP_GLSL = `
uniform sampler2D uFroxelScatter;
uniform sampler2D uFroxelTrans;

vec2 froxelAtlasUv(vec2 uv, float sliceIdx) {
  float col = mod(sliceIdx, ${FROXEL_COLS}.0);
  float row = floor(sliceIdx / ${FROXEL_COLS}.0);
  vec2 cell = (clamp(uv, vec2(0.0), vec2(1.0)) * (${FROXEL_XY}.0 - 1.0) + 0.5) / ${FROXEL_XY}.0;
  return (vec2(col, row) + cell) / vec2(${FROXEL_COLS}.0, ${FROXEL_ROWS}.0);
}

// Trilinear lookup into the 32^3 frustum aerial perspective LUT; blends smoothly to identity at dist = 0.
void sampleFroxelAerial(vec2 uv, float dist, out vec3 inScatter, out vec3 trans) {
  float zNorm = pow(clamp(dist / ${FROXEL_FAR.toFixed(1)}, 0.0, 1.0), 1.0 / ${FROXEL_POW.toFixed(2)});
  float s = zNorm * ${FROXEL_Z}.0 - 1.0;
  if (s <= 0.0) {
    float f = clamp(s + 1.0, 0.0, 1.0);
    vec2 a0 = froxelAtlasUv(uv, 0.0);
    inScatter = textureLod(uFroxelScatter, a0, 0.0).rgb * f;
    trans = mix(vec3(1.0), textureLod(uFroxelTrans, a0, 0.0).rgb, f);
    return;
  }
  float i0 = floor(clamp(s, 0.0, ${FROXEL_Z - 1}.0));
  float i1 = min(i0 + 1.0, ${FROXEL_Z - 1}.0);
  float f = clamp(s - i0, 0.0, 1.0);
  vec2 a0 = froxelAtlasUv(uv, i0);
  vec2 a1 = froxelAtlasUv(uv, i1);
  inScatter = mix(textureLod(uFroxelScatter, a0, 0.0).rgb, textureLod(uFroxelScatter, a1, 0.0).rgb, f);
  trans = mix(textureLod(uFroxelTrans, a0, 0.0).rgb, textureLod(uFroxelTrans, a1, 0.0).rgb, f);
}
`;

export const FROXEL_SCATTER_FS = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan;
uniform float uMist;
uniform float uAirScale;
layout(location = 0) out vec4 oScatter;
layout(location = 1) out vec4 oTrans;

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  int ix = px.x % ${FROXEL_XY};
  int iy = px.y % ${FROXEL_XY};
  int iz = (px.x / ${FROXEL_XY}) + (px.y / ${FROXEL_XY}) * ${FROXEL_COLS};

  vec2 uv = vec2(float(ix), float(iy)) / ${FROXEL_XY - 1}.0;
  vec2 ndc = uv * 2.0 - 1.0;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);

  float z0 = float(iz) / ${FROXEL_Z}.0;
  float z1 = float(iz + 1) / ${FROXEL_Z}.0;
  float d0 = pow(z0, ${FROXEL_POW.toFixed(2)}) * ${FROXEL_FAR.toFixed(1)};
  float d1 = pow(z1, ${FROXEL_POW.toFixed(2)}) * ${FROXEL_FAR.toFixed(1)};
  float dLen = max(d1 - d0, 0.5);

  float nu = dot(rd, uSunDir);
  float pr = phaseR(nu), pm = phaseM(nu, 0.76);
  float moonNu = dot(rd, uMoonDir);
  float prM = phaseR(moonNu), pmM = phaseM(moonNu, 0.7);
  float day = step(-0.04, uSunDir.y);

  vec3 mistSky = skyLight(vec3(0.0, 1.0, 0.0)) / PI * 1.05;
  vec3 mistSunBase = sunLight(60.0) * (0.022 + 0.19 * pow(max(nu, 0.0), 9.0) + 0.035 * pow(max(nu, 0.0), 2.0));

  vec3 accum = vec3(0.0);
  vec3 through = vec3(1.0);
  float subLen = dLen * 0.5;
  float subKm = subLen * 0.001;

  // Two sub-samples per slice => 64 optical integration steps along the 70 km view ray.
  for (int k = 0; k < 2; k++) {
    float dist = d0 + subLen * (float(k) + 0.5);
    vec3 wp = uCamPos + rd * dist;
    float r = RG + max(wp.y, 0.0) * 0.001 + 0.12;
    vec3 sr, ext; float sm;
    medium(r, sr, sm, ext);
    sr *= uAirScale; sm *= uAirScale; ext *= uAirScale;

    // Mountain horizon shadowing & overhead cloud shadowing carve real volumetric shafts in air.
    float vis = 1.0;
    float ground = 0.0;
    bool inClip4 = false;
    // Under the highest ground there can be here: far higher past home (src/world/provinces.js).
    if (wp.y < (dot(wp.xz, wp.xz) > ${FAR_FROM}.0 * ${FAR_FROM}.0 ? ${LAND_CEILING}.0 : ${HOME_CEILING}.0)) {
      vec2 c4 = (wp.xz - uClip[4].xy) * uClip[4].z;
      if (clipEdge(c4) <= 0.48) {
        inClip4 = true;
        ground = textureLod(uHeight, vec3(c4, 4.0), 0.0).x;
        vis = horizonLight(wp.y, ground, shadeAt(wp.xz).r + 25.0);
      }
    }
    float cShad = wp.y < uCloud.y + 400.0 ? cloudShadow(wp) : 1.0;
    float sunVis = mix(1.0, mix(0.14, 1.0, vis * mix(0.42, 1.0, cShad)), day);

    vec3 s = (lightTransmittance(r, uSunDir.y) * (sr * pr + sm * pm) * sunVis + multiScatter(r, uSunDir.y) * (sr + sm)) * uSunE;
    s += (sr * prM + sm * pmM) * uMoonLight;

    // Volumetric alpine basin & coastal valley mist anchored to local smooth terrain elevation.
    vec3 extTot = ext;
    if (uMist > 0.0001 && dist < 60000.0) {
      float seaH = max(wp.y, 0.0);
      float baseH = inClip4 ? max(ground, 0.0) : 0.0;
      float agl = max(wp.y - baseH, 0.0);
      // Pool strongly in low coastal valleys AND sheltered high-altitude alpine basins (up to 1600 m).
      float coastal = exp(-seaH / 95.0);
      float alpineBasin = inClip4 ? exp(-agl / 82.0) * smoothstep(140.0, 520.0, baseH) * (1.0 - smoothstep(1300.0, 2100.0, baseH)) * 0.65 : 0.0;
      float densityH = max(coastal, alpineBasin);
      if (densityH > 0.008) {
        float patchy = clamp(fbm(wp.xz / 1350.0 + uWind / 5200.0, 3) * 1.7 + 0.62, 0.0, 1.65);
        float sigmaM = uMist * 1000.0 * densityH * patchy; // per km
        vec3 mistCol = mistSky + mistSunBase * mix(0.28, 1.0, vis * cShad);
        s += mistCol * sigmaM;
        extTot += vec3(sigmaM);
      }
    }

    vec3 stepT = exp(-extTot * subKm);
    vec3 inv = 1.0 / max(extTot, vec3(1e-7));
    accum += through * (s - s * stepT) * inv;
    through *= stepT;
  }

  oScatter = vec4(accum, 1.0);
  oTrans = vec4(through, 1.0);
}`;

export const FROXEL_INTEGRATE_FS = `
uniform sampler2D uSliceScatter;
uniform sampler2D uSliceTrans;
layout(location = 0) out vec4 oScatter;
layout(location = 1) out vec4 oTrans;

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  ivec2 local = ivec2(px.x % ${FROXEL_XY}, px.y % ${FROXEL_XY});
  int iz = (px.x / ${FROXEL_XY}) + (px.y / ${FROXEL_XY}) * ${FROXEL_COLS};

  vec3 accum = vec3(0.0);
  vec3 through = vec3(1.0);
  for (int k = 0; k <= iz; k++) {
    ivec2 origin = ivec2((k % ${FROXEL_COLS}) * ${FROXEL_XY}, (k / ${FROXEL_COLS}) * ${FROXEL_XY});
    ivec2 p = origin + local;
    vec3 s = texelFetch(uSliceScatter, p, 0).rgb;
    vec3 st = texelFetch(uSliceTrans, p, 0).rgb;
    accum += through * s;
    through *= st;
  }
  oScatter = vec4(accum, 1.0);
  oTrans = vec4(through, 1.0);
}`;
