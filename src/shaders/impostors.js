// GPU-baked upper-hemisphere octahedral tree impostors (8x8 views per species) for 560 m -> 5 km forest reach.
import { COMMON } from './common.js';
import { BIOME_GLSL } from './biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from './atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL, LIT_ADD } from './world.js';
import { CUTS_GLSL } from './plants.js';
import { GUST_GLSL } from '../world/gust.js';

export const IMP_GRID = 8;
export const IMP_CELL = 128;
export const IMP_ATLAS = IMP_GRID * IMP_CELL; // 1024

const OCT_GLSL = `
vec3 octHemiToDir(vec2 uv) {
  vec2 e = uv * 2.0 - 1.0;
  vec2 t = vec2(e.x + e.y, e.x - e.y) * 0.5;
  float y = 1.0 - abs(t.x) - abs(t.y);
  return normalize(vec3(t.x, max(y, 0.0), t.y));
}
vec2 dirToOctHemi(vec3 d) {
  d.y = max(d.y, 0.0);
  d /= (abs(d.x) + d.y + abs(d.z) + 1e-6);
  vec2 e = vec2(d.x + d.z, d.x - d.z);
  return clamp(e * 0.5 + 0.5, vec2(0.0), vec2(1.0));
}
void octBasis(vec3 v, out vec3 r, out vec3 u) {
  vec3 ref = abs(v.y) < 0.995 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
  r = normalize(cross(ref, v));
  u = cross(v, r);
}
`;

// Orthographic bake pass: renders SPECIES[s].near() into one cell of the 8x8 octahedral atlas.
export const IMP_BAKE_VS = `
uniform vec4 uBounds;     // local center xyz, sphere radius w
uniform vec3 uViewDir;    // unit direction toward bake camera
uniform vec3 uRight;
uniform vec3 uUp;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aExtra;    // shade, material
layout(location = 3) in vec2 aUv;
out vec3 vNormal;
out vec3 vPos;
out vec2 vExtra;
out vec2 vUv;
void main() {
  vec3 d = (aPos - uBounds.xyz) / uBounds.w;
  vNormal = aNormal;
  vPos = aPos;
  vExtra = aExtra;
  vUv = aUv;
  gl_Position = vec4(dot(d, uRight), dot(d, uUp), -dot(d, uViewDir), 1.0);
}`;

export const IMP_BAKE_FS = `
${COMMON}
${CUTS_GLSL}
uniform sampler3D uCloudDetail;
uniform int uSpecies;
in vec3 vNormal;
in vec3 vPos;
in vec2 vExtra;
in vec2 vUv;
layout(location = 0) out vec4 oAlbedo;   // sqrt(albedo_or_tint_factor), alpha
layout(location = 1) out vec4 oNormal;   // local normal*0.5+0.5, material code
void main() {
  // (Low boughs carry 32 over their material; a tree far off wears them all.)
  int mat = int(vExtra.y + 0.5) % 32;
  float vein = 0.0;
  float shade = clamp(0.32 + 0.68 * vExtra.x, 0.15, 1.15);
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing && (mat == 3 || mat == 4 || mat == 5)) n = -n;
  vec3 col = vec3(1.0);
  float matCode = 0.7; // default thick crown

  if (mat == 3) {
    if (leafSpray(vUv, vein) < 0.5) discard;
    col = vec3((0.72 + 0.46 * vein) * (0.86 + 0.28 * hash11(floor(vUv.x) + 0.5)));
    matCode = 0.96;
  } else if (mat == 4) {
    if (needleSpray(vUv, vein) < 0.5) discard;
    if (vein < 0.0) {
      col = vec3(0.072, 0.047, 0.026);
      matCode = 0.05;
    } else {
      col = vec3(0.55 + 0.85 * vein);
      matCode = 0.78;
    }
  } else if (mat == 5) {
    if (frondCut(vUv, vein) < 0.5) discard;
    col = vec3(0.75 + 0.4 * vein);
    matCode = 0.96;
  } else if (mat == 1) {
    vec3 leaf = texture(uCloudDetail, vPos / 3.9).rgb;
    vec3 fine = texture(uCloudDetail, vPos / 1.35 + 0.31).rgb;
    float speck = leaf.g * 0.5 + fine.r * 0.5;
    if (speck < 0.24) discard;
    col = vec3(0.45 + speck * speck * 1.45);
    if (uSpecies == 6) {
      float bloom = smoothstep(0.30, 0.82, vExtra.x + 0.11 * sin(dot(vPos, vec3(1.7, 0.4, 2.1))));
      col *= mix(0.42, 1.0, bloom);
    }
    n = normalize(n + (fine - 0.42) * 0.75 + (leaf - 0.42) * 0.35);
    matCode = 0.66;
  } else if (mat == 0 || mat == 14 || mat == 15) {
    col = uSpecies == 0 ? vec3(0.112, 0.064, 0.040)
        : uSpecies == 2 ? vec3(0.21, 0.18, 0.13)
        : vec3(0.108, 0.086, 0.064);
    matCode = 0.05;
  } else if (mat == 13) {
    col = uSpecies == 8 ? vec3(0.60, 0.58, 0.52) : vec3(0.30, 0.26, 0.20);
    matCode = 0.05;
  } else if (mat == 6) {
    vec3 grain = texture(uCloudDetail, vPos / 2.1).rgb;
    col = vec3(0.56 + 0.72 * grain.r);
    matCode = 0.28;
  }

  col = clamp(col * shade, vec3(0.0), vec3(1.5));
  oAlbedo = vec4(sqrt(clamp(col, vec3(0.0), vec3(1.0))), 1.0);
  oNormal = vec4(n * 0.5 + 0.5, matCode);
}`;

// Alpha-aware dilation pass inside each 128x128 cell so bilinear taps near silhouettes never darken.
export const IMP_DILATE_FS = `
uniform sampler2D uAlbedo;
uniform sampler2D uNormal;
uniform int uCell;
in vec2 vUv;
layout(location = 0) out vec4 oAlbedo;
layout(location = 1) out vec4 oNormal;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 a = texelFetch(uAlbedo, p, 0);
  vec4 n = texelFetch(uNormal, p, 0);
  if (a.a > 0.5) {
    oAlbedo = a;
    oNormal = n;
    return;
  }
  ivec2 cellMin = (p / uCell) * uCell;
  ivec2 cellMax = cellMin + ivec2(uCell - 1);
  vec3 rgb = vec3(0.0);
  vec4 nrm = vec4(0.0);
  float w = 0.0;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      if (dx == 0 && dy == 0) continue;
      ivec2 q = clamp(p + ivec2(dx, dy), cellMin, cellMax);
      vec4 qa = texelFetch(uAlbedo, q, 0);
      if (qa.a > 0.5) {
        rgb += qa.rgb;
        nrm += texelFetch(uNormal, q, 0);
        w += 1.0;
      }
    }
  }
  if (w > 0.0) {
    oAlbedo = vec4(rgb / w, 0.0);
    oNormal = nrm / w;
  } else {
    oAlbedo = a;
    oNormal = n;
  }
}`;

// Coverage-preserving 2x2 mip downsample so 4-5 km trees keep crisp silhouettes without thinning out.
export const IMP_MIP_FS = `
uniform sampler2D uAlbedo;
uniform sampler2D uNormal;
in vec2 vUv;
layout(location = 0) out vec4 oAlbedo;
layout(location = 1) out vec4 oNormal;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) * 2;
  vec3 rgb = vec3(0.0);
  vec4 nrm = vec4(0.0);
  float w = 0.0;
  float alphaSum = 0.0;
  for (int dy = 0; dy <= 1; dy++) {
    for (int dx = 0; dx <= 1; dx++) {
      vec4 a = texelFetch(uAlbedo, p + ivec2(dx, dy), 0);
      vec4 n = texelFetch(uNormal, p + ivec2(dx, dy), 0);
      alphaSum += a.a;
      float wt = a.a > 0.01 ? a.a : 0.001;
      rgb += a.rgb * wt;
      nrm += n * wt;
      w += wt;
    }
  }
  float avgA = alphaSum * 0.25;
  // Gentle coverage preservation keeps fine branches visible at 2-5 km.
  float keepA = avgA > 0.02 ? clamp(avgA * 1.18, 0.0, 1.0) : 0.0;
  oAlbedo = vec4(rgb / max(w, 1e-4), keepA);
  oNormal = nrm / max(w, 1e-4);
}`;

const SHARED_LIT = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
${OCT_GLSL}
`;

export const IMPOSTOR_VS = `
${SHARED_LIT}
${PROJECT_GLSL}
${GUST_GLSL}
uniform float uTime;
uniform vec4 uBounds;       // local center xyz, radius w
uniform float uInner;       // inner fade start (0 = no inner fade)
uniform float uOuter;       // outer fade end
uniform float uBlendIn;     // inner crossfade width
uniform float uBlendOut;    // outer crossfade width
uniform float uScaleBoost;  // 1.0 dense, ~1.12 sparse far ring
layout(location = 0) in vec2 aCorner;   // -1..1 quad
layout(location = 3) in vec4 aA;        // x, y, z, scale
layout(location = 4) in vec4 aB;        // rgb, species+1+shelter
layout(location = 5) in vec4 aC;        // turn, aspect, snow, rand
out vec3 vRel;
out vec3 vLocalPos;
out vec3 vLocalView;
out vec3 vColor;
out vec3 vLight;            // horizon*cloud shadow, skyAo, snow
out vec4 vMisc;             // cos(turn), sin(turn), fade, burnt
void main() {
  vec2 wp = aA.xz;
  float distXZ = distance(wp, uCamPos.xz);
  float jitter = fract(aC.w * 17.3);
  // Each tree crosses in under a third of the band, at its own place in it (as the trees in the
  // round do: TREE_PLACE in shaders/plants.js).
  float fadeIn = uInner > 1.0 ? smoothstep(uInner - uBlendIn * 0.15, uInner + uBlendIn * 0.15, distXZ + (jitter - 0.5) * uBlendIn * 0.7) : 1.0;
  float fadeOut = 1.0 - smoothstep(uOuter - uBlendOut * 0.65, uOuter - uBlendOut * 0.35, distXZ + (jitter - 0.5) * uBlendOut * 0.7);
  float f = fadeIn * fadeOut;
  if (f < 0.015 || aA.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float fade = fadeIn < fadeOut ? -f : f;

  vec2 sc = scorchAt(wp);
  float burnt = smoothstep(0.2, 0.7, sc.x + (jitter - 0.5) * 0.25);
  int species = int(aB.w) - 1;
  if (species != 4 && burnt > 0.75) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  float scale = aA.w * uScaleBoost;
  float aspect = aC.y;
  float turn = aC.x;
  float ct = cos(turn), st = sin(turn);
  mat2 spin = mat2(ct, st, -st, ct);

  // Smooth sink matching the 3D tree rings (no discrete LOD altitude pop).
  float sink = smoothstep(500.0, 2400.0, distXZ) * 0.65;
  vec2 cXZ = spin * (uBounds.xz * scale * aspect);
  vec3 centerOff = vec3(cXZ.x, uBounds.y * scale - sink, cXZ.y);
  vec3 worldCenter = aA.xyz + centerOff;

  vec3 toCam = uCamPos - worldCenter;
  vec2 localXZ = vec2(ct * toCam.x + st * toCam.z, -st * toCam.x + ct * toCam.z) / max(aspect, 0.25);
  vec3 localView = normalize(vec3(localXZ.x, max(toCam.y, 0.0), localXZ.y));

  vec3 rc, uc;
  octBasis(localView, rc, uc);
  vec3 pNorm = rc * aCorner.x + uc * aCorner.y;
  vec2 wXZ = spin * (pNorm.xz * uBounds.w * scale * aspect);
  vec3 worldOff = vec3(wXZ.x, pNorm.y * uBounds.w * scale, wXZ.y);
  vec3 world = worldCenter + worldOff;
  // The wind leans and rocks the far wood as it does the near (the same sums as the trees in the
  // round), and a gust front shows its pale side crossing the canopy.
  float gust = 0.0;
  if (distXZ < 2600.0 && species != 4) {
    float lee = clamp(fract(aB.w) * 2.04, 0.0, 1.0);
    gust = gustAt(wp, uTime) * (1.0 - lee);
    float calm = 1.0 - 0.75 * lee;
    float phase = uTime * (1.35 + uStorm * 0.9) + wp.x * 0.047 + wp.y * 0.031 + aC.w * 2.1;
    float sway = (sin(phase) + 0.45 * sin(uTime * 2.8 + aC.w * 17.0)) * (1.0 + uStorm * 2.4) * calm;
    float push = gust * (2.5 + 1.1 * sin(uTime * 3.1 + aC.w * 23.0)) + uStorm * 1.2;
    float rise = max(world.y - aA.y, 0.0);
    world.xz += BREEZE * (sway * 0.6 + 0.4 * calm + push) * rise * rise * (species == 2 ? 0.0042 : species == 3 ? 0.004 : 0.0019);
  }

  vec2 sh = shadeAt(wp);
  float sunVis = horizonLight(worldCenter.y + uBounds.w * scale * 0.35, aA.y, sh.r) * cloudShadow(worldCenter);

  vRel = world - uCamPos;
  vLocalPos = pNorm;
  vLocalView = localView;
  vColor = aB.rgb * (0.92 + 0.16 * fract(aC.w * 31.7));
  vColor = mix(vColor, vColor * vec3(1.5, 1.52, 1.45) + vec3(0.028, 0.04, 0.018), smoothstep(0.1, 0.8, gust) * 0.34);
  // The record's third number holds snow below one (and, in twos above, how shut the canopy is).
  vLight = vec3(sunVis, sh.g, fract(aC.z));
  vMisc = vec4(ct, st, fade, burnt);
  gl_Position = project(vRel);
}`;

export const IMPOSTOR_FS = `
${SHARED_LIT}
uniform sampler2DArray uImpAlbedo;
uniform sampler2DArray uImpNormal;
uniform float uSpecies;
in vec3 vRel;
in vec3 vLocalPos;
in vec3 vLocalView;
in vec3 vColor;
in vec3 vLight;
in vec4 vMisc;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;

void sampleView(vec2 cell, vec3 pNorm, out vec4 alb, out vec4 nrm) {
  vec3 vd = octHemiToDir(cell / ${IMP_GRID - 1}.0);
  vec3 r, u;
  octBasis(vd, r, u);
  vec2 uv = vec2(dot(pNorm, r), dot(pNorm, u)) * 0.5 + 0.5;
  // Compute derivatives before early-out so quad lanes stay uniform and never spike mip LOD.
  vec2 dx = dFdx(uv) / ${IMP_GRID}.0, dy = dFdy(uv) / ${IMP_GRID}.0;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    alb = vec4(0.0);
    nrm = vec4(0.5, 1.0, 0.5, 0.5);
    return;
  }
  vec2 cellUv = clamp(uv, vec2(0.012), vec2(0.988));
  vec2 atlasUv = (cell + cellUv) / ${IMP_GRID}.0;
  // Cap mip level at 5 (4x4 per cell) so neighboring octahedral cells never bleed together.
  float rho = max(length(dx), length(dy)) * ${IMP_ATLAS}.0;
  float lod = clamp(log2(max(rho, 1.0)), 0.0, 5.0);
  alb = textureLod(uImpAlbedo, vec3(atlasUv, uSpecies), lod);
  nrm = textureLod(uImpNormal, vec3(atlasUv, uSpecies), lod);
}

void main() {
  float fade = vMisc.z;
  float af = abs(fade);
  if (af < 0.999) {
    float r = ign(gl_FragCoord.xy, 0.0);
    if ((fade < 0.0 ? 1.0 - r : r) > af) discard;
  }

  vec2 oct = dirToOctHemi(normalize(vLocalView)) * ${IMP_GRID - 1}.0;
  vec2 base = min(floor(oct), vec2(${IMP_GRID - 2}.0));
  vec2 f = clamp(oct - base, vec2(0.0), vec2(1.0));
  vec2 c0 = base, c1, c2 = base + vec2(1.0);
  float w0, w1, w2;
  if (f.x > f.y) {
    c1 = base + vec2(1.0, 0.0);
    w0 = 1.0 - f.x; w1 = f.x - f.y; w2 = f.y;
  } else {
    c1 = base + vec2(0.0, 1.0);
    w0 = 1.0 - f.y; w1 = f.y - f.x; w2 = f.x;
  }

  vec4 a0, n0, a1, n1, a2, n2;
  sampleView(c0, vLocalPos, a0, n0);
  sampleView(c1, vLocalPos, a1, n1);
  sampleView(c2, vLocalPos, a2, n2);

  float alpha = a0.a * w0 + a1.a * w1 + a2.a * w2;
  if (alpha < 0.36) discard;

  float k0 = w0 * max(a0.a, 0.001), k1 = w1 * max(a1.a, 0.001), k2 = w2 * max(a2.a, 0.001);
  float kSum = k0 + k1 + k2;
  vec3 baked = (a0.rgb * k0 + a1.rgb * k1 + a2.rgb * k2) / kSum;
  baked *= baked;
  vec4 nMix = (n0 * k0 + n1 * k1 + n2 * k2) / kSum;
  vec3 localN = normalize(nMix.rgb * 2.0 - 1.0);
  float matCode = nMix.a;

  // Rotate local normal into world space using per-instance spin.
  float ct = vMisc.x, st = vMisc.y;
  vec3 n = normalize(vec3(ct * localN.x - st * localN.z, localN.y, st * localN.x + ct * localN.z));

  float isTint = smoothstep(0.12, 0.22, matCode);
  float thin = smoothstep(0.35, 0.85, matCode);
  vec3 albedo = mix(baked, baked * vColor, isTint);
  // Snow frosting on upward-facing boughs.
  float snow = vLight.z;
  albedo = mix(albedo, vec3(0.78, 0.84, 0.92), snow * smoothstep(0.15, 0.75, localN.y + 0.15) * mix(0.5, 1.0, isTint));
  albedo = mix(albedo, vec3(0.018, 0.016, 0.015), vMisc.w);
  albedo *= mix(1.0, 0.65, uWet * (1.0 - thin));

  float dist = length(vRel);
  vec3 view = vRel / dist;
  vec3 wp = uCamPos + vRel;
  vec3 sun = sunLight(wp.y) * vLight.x;
  float wrap = clamp((dot(n, uSunDir) + 0.45) / 1.45, 0.0, 1.0);
  float moon = clamp((dot(n, uMoonDir) + 0.4) / 1.4, 0.0, 1.0);
  vec3 col = albedo * (sun * wrap + uMoonLight * moon + skyLight(n) * vLight.y) / PI;
  ${LIT_ADD('col', 'albedo', 'wp', 'n')}col += albedo * vec3(0.75, 1.0, 0.5) * skyLight(vec3(0.0, 1.0, 0.0)) * vLight.y * thin * 0.075;
  if (thin > 0.05) {
    float into = max(dot(view, uSunDir), 0.0);
    float through = pow(into, 4.0) * 0.25 + max(-dot(n, uSunDir), 0.0) * 0.08 + 0.012;
    // Golden hour, as for the trees in the round.
    float low = (1.0 - smoothstep(0.06, 0.42, uSunDir.y)) * smoothstep(-0.05, 0.05, uSunDir.y);
    through += (into * into * 0.2 + max(-dot(n, uSunDir), 0.0) * 0.07) * low;
    float greenness = clamp((albedo.g - max(albedo.r, albedo.b)) * 4.5 + 0.35, 0.0, 1.0);
    vec3 sssTint = mix(vec3(1.45, 1.16, 1.04), vec3(1.75, 1.55, 0.42), greenness);
    col += albedo * sssTint * sun * through * thin * 0.85;
    col += albedo * vec3(1.7, 1.3, 0.6) * sun * pow(1.0 - abs(dot(n, view)), 2.0) * (0.25 + 0.75 * into) * low * 0.09 * thin;
  }
  col += albedo * vec3(0.62, 0.6, 0.3) * sunLight(wp.y) * max(0.55 - n.y * 0.55, 0.0) * max(uSunDir.y, 0.0) * 0.045 * vLight.y;
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;
