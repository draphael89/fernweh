// The Sleeper's shaders. The body is one skinned mesh made in a standing rest pose; every
// texture and mark is laid on in rest space, so nothing swims as it moves. It is lit like the
// land and wonders, and writes distance so the composite gives it the same air and mist.
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';
import { AIR_GLSL } from '../shaders/composite.js';

export const BONES = 31;      // 14 capsules, 9 joints between them, and 4 + 4 at the hips
export const CAPS = 14;

const SHARED = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
uniform float uNight;
uniform float uTime;
`;

// Bones: three rows each of an affine map from rest space to camera-relative world space.
const SKIN = `
uniform vec4 uBones[${BONES * 3}];
mat4x3 blendBones(vec4 bi, vec4 w) {
  vec4 r0 = vec4(0.0), r1 = vec4(0.0), r2 = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    int b = int(bi[i] + 0.5) * 3;
    r0 += uBones[b] * w[i];
    r1 += uBones[b + 1] * w[i];
    r2 += uBones[b + 2] * w[i];
  }
  return transpose(mat3x4(r0, r1, r2));
}
`;

// The body's own shade and the dark it makes in its folds, from the capsules of its shape.
// The sun maps reach only a little way round the eye; this reaches across the whole animal.
const CAPSULES = `
uniform vec4 uCapA[${CAPS}];     // end, radius there (camera relative)
uniform vec4 uCapB[${CAPS}];
float capShade(vec3 p, vec3 L) {
  float s = 1.0;
  for (int i = 0; i < ${CAPS}; i++) {
    vec3 a = uCapA[i].xyz, ba = uCapB[i].xyz - a, pa = p - a;
    float bb = max(dot(ba, ba), 1.0);
    float h0 = clamp(dot(pa, ba) / bb, 0.0, 1.0);
    float r0 = mix(uCapA[i].w, uCapB[i].w, h0);
    // A point lying on a rounded thing is not shaded by that thing.
    if (length(pa - ba * h0) < r0 * 1.32 + 4.0) continue;
    float bL = dot(ba, L), den = bb - bL * bL;
    float h = clamp((dot(-pa, ba) - dot(-pa, L) * bL) / max(den, 1.0), 0.0, 1.0);
    vec3 c = a + ba * h - p;
    float t = dot(c, L);
    if (t <= 0.0) continue;
    float d = length(c - L * t);
    float r = mix(uCapA[i].w, uCapB[i].w, h);
    s = min(s, smoothstep(r * 0.72 - t * 0.012, r * 1.18 + t * 0.03, d));
  }
  return s;
}
float capOcclusion(vec3 p, vec3 n) {
  float occ = 0.0;
  for (int i = 0; i < ${CAPS}; i++) {
    vec3 a = uCapA[i].xyz, ba = uCapB[i].xyz - a, pa = p - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0), 0.0, 1.0);
    vec3 c = a + ba * h - p;
    float l = length(c);
    float r = mix(uCapA[i].w, uCapB[i].w, h);
    if (l < r * 1.35 + 4.0) continue;
    float k = r / l;
    occ += k * sqrt(k) * max(dot(n, c / l) + 0.2, 0.0) * 0.8;
  }
  return 1.0 - min(occ, 0.72);
}
`;

const BODY_VS_COMMON = `
${SHARED}
${PROJECT_GLSL}
${SKIN}
${CAPSULES}
uniform float uSwell;         // metres of breath in the ribs
`;

export const BODY_VS = `
${BODY_VS_COMMON}
layout(location = 0) in vec3 aRest;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aBone;
layout(location = 3) in vec4 aWeight;
layout(location = 4) in vec4 aInfo;      // crevice light, kind, ribs, groove
out vec3 vRel, vNormal, vRest, vRestN, vAx, vAy;
out vec4 vInfo;
out vec3 vLight;                         // cloud and mountain shade, own shade, own occlusion
void main() {
  mat4x3 m = blendBones(aBone, aWeight);
  vec3 p = m * vec4(aRest, 1.0);
  vec3 n = normalize(mat3(m) * aNormal);
  p += n * uSwell * aInfo.z;
  vRel = p;
  vNormal = n;
  vRest = aRest;
  vRestN = aNormal;
  vAx = mat3(m)[0];
  vAy = mat3(m)[1];
  vInfo = aInfo;
  vec3 wp = uCamPos + p;
  float ground = max(textureLod(uHeight, vec3((wp.xz - uClip[3].xy) * uClip[3].z, 3.0), 0.0).x, 0.0);
  if (clipEdge((wp.xz - uClip[3].xy) * uClip[3].z) > 0.48) ground = max(terrainAt(wp.xz, 5.0).x, 0.0);
  float far = horizonLight(wp.y, ground, shadeAt(wp.xz).r) * cloudShadow(wp);
  vec3 key = uSunDir.y > -0.04 ? uSunDir : uMoonDir;
  // What faces away from the light has no sun to lose.
  float own = dot(n, key) > -0.3 ? capShade(p + n * 3.0, key) : 1.0;
  float occ = capOcclusion(p, n);
  // Down by the land the sky is shut off from whatever faces the earth.
  occ *= 1.0 - 0.42 * (1.0 - smoothstep(0.0, 110.0, wp.y - ground)) * (0.55 - 0.45 * n.y);
  vLight = vec3(far, own, occ);
  gl_Position = project(p);
}`;

// The land's own broken rock, laid on from three sides.
const STONE = `
uniform sampler2DArray uDetail;
uniform sampler3D uCloudBody;
uniform sampler3D uCloudDetail;
vec4 stoneFaces(vec3 q, vec3 w, vec3 dx, vec3 dy, float size, out vec3 tilt) {
  float k = 1.0 / size;
  vec4 a = textureGrad(uDetail, vec3(q.zy * k, 0.0), dx.zy * k, dy.zy * k);
  vec4 b = textureGrad(uDetail, vec3(q.xy * k + 0.31, 0.0), dx.xy * k, dy.xy * k);
  vec4 c = textureGrad(uDetail, vec3(q.xz * k + 0.63, 0.0), dx.xz * k, dy.xz * k);
  tilt = vec3(0.0, (a.g - 0.5), (a.r - 0.5)) * w.x + vec3((b.r - 0.5), (b.g - 0.5), 0.0) * w.z + vec3((c.r - 0.5), 0.0, (c.g - 0.5)) * w.y;
  tilt *= 2.0;
  return a * w.x + b * w.z + c * w.y;
}
`;

const FACE = `
uniform vec3 uEyeAt[2];       // rest space
uniform vec3 uEyeAlong;       // the line of the lids
uniform vec3 uEyeUp;
uniform float uEyeSize;
uniform vec2 uEyeOpen;        // left, right
uniform float uWake;
uniform vec3 uMouthAt;        // rest space: the muzzle
`;

export const FACE_GREEN = 'vec3(0.42, 1.0, 0.68)';

export const BODY_FS = `
${SHARED}
${STONE}
${FACE}
uniform float uFrame;
in vec3 vRel, vNormal, vRest, vRestN, vAx, vAy;
in vec4 vInfo;
in vec3 vLight;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
void main() {
  float dist = length(vRel);
  vec3 view = vRel / dist;
  vec3 wp = uCamPos + vRel;
  vec3 n = normalize(vNormal);
  vec3 plain = n;
  vec3 q = vRest;
  vec3 rn = normalize(vRestN);
  vec3 dx = dFdx(q), dy = dFdy(q);
  int kind = int(vInfo.y + 0.5);      // 0 hide, 1 leg, 2 head, 3 horn, 4 foot and toes
  float leg = kind == 1 || kind == 4 ? 1.0 : 0.0;

  vec3 w = pow(abs(rn), vec3(4.0));
  w /= w.x + w.y + w.z;
  // On the legs the broken faces are drawn out into long furrows, like the stems of reeds.
  vec3 squeeze = vec3(1.0, 1.0 - 0.52 * leg, 1.0);
  vec3 sq = q * squeeze, sx = dx * squeeze, sy = dy * squeeze;
  vec3 tilt, small, tiny = vec3(0.0);
  vec4 big = stoneFaces(sq, w, sx, sy, 57.0 - 22.0 * leg, tilt);
  vec4 fine = stoneFaces(sq.yzx, w.yzx, sx.yzx, sy.yzx, 15.0 - 4.5 * leg, small);
  float nearK = 1.0 - smoothstep(220.0, 620.0, dist);
  vec4 grain = vec4(0.5);
  if (nearK > 0.01) {
    // The finest grain is laid on from one side only, the one most faced.
    vec2 flat_ = w.x > max(w.y, w.z) ? sq.zy : w.z > w.y ? sq.xy : sq.xz;
    vec2 fx = w.x > max(w.y, w.z) ? sx.zy : w.z > w.y ? sx.xy : sx.xz;
    vec2 fy = w.x > max(w.y, w.z) ? sy.zy : w.z > w.y ? sy.xy : sy.xz;
    grain = textureGrad(uDetail, vec3(flat_ / 4.1, 0.0), fx / 4.1, fy / 4.1);
    tiny = (grain.rgb - 0.5) * 1.6;
  }
  vec4 broad = texture(uCloudBody, q / 310.0);
  vec4 patchy = texture(uCloudBody, q / 97.0 + 0.41);
  vec3 speck = texture(uCloudDetail, q / 41.0).rgb;

  // Old hide: dark and creased like old bark and wet rock, flecked with pale lichen. Darker
  // than the land's own stone, so that at a distance it stands apart from the hills.
  vec3 albedo = vec3(0.07, 0.056, 0.047);
  albedo = mix(albedo, vec3(0.108, 0.076, 0.05), smoothstep(0.4, 0.62, broad.r));
  albedo = mix(albedo, vec3(0.036, 0.038, 0.045), smoothstep(0.48, 0.7, patchy.g));
  albedo *= 0.3 + 1.05 * big.z + 0.55 * fine.z;
  albedo *= 1.0 + (grain.z - 0.5) * 0.9 * nearK;

  // Seams between great plates of hide, smaller on the face; on the legs, splits in the bark.
  float plate = kind == 2 ? 43.0 : mix(88.0, 46.0, leg);
  vec3 cq = q * vec3(1.0, mix(1.0, 0.27, leg), 1.0) / plate + (speck - 0.5) * mix(0.09, 0.19, leg);
  float c1 = texture(uCloudDetail, cq).r;
  float crack = 1.0 - smoothstep(0.015, 0.075, abs(c1 - 0.5));
  // And the bark broken across, ring under ring.
  float ring = abs(fract(q.y / 29.0 + (patchy.r - 0.5) * 1.9 + (speck.g - 0.5) * 0.5) - 0.5);
  crack = max(crack, leg * (1.0 - smoothstep(0.012, 0.06, ring)) * smoothstep(0.4, 0.62, broad.g) * 0.85);
  // Beds of rock across the flanks: a lit lip, a dark undercut.
  float bed = fract((q.y + q.z * 0.23 + (broad.b - 0.5) * 70.0 + (patchy.r - 0.5) * 24.0) / 21.0);
  float under_ = smoothstep(0.62, 0.78, bed) * (1.0 - smoothstep(0.9, 1.0, bed)) * (1.0 - leg) * smoothstep(0.42, 0.6, broad.g);
  albedo *= 1.0 - 0.5 * crack - 0.32 * under_;
  albedo *= 1.0 + 0.3 * smoothstep(0.86, 0.98, bed) * (1.0 - leg);

  float lichen = smoothstep(0.6, 0.76, patchy.r * 0.7 + speck.g * 0.45 + (fine.w - 0.5) * 0.25) * (1.0 - crack);
  albedo = mix(albedo, vec3(0.2, 0.21, 0.16) * (0.5 + 0.9 * fine.z), lichen * 0.6);
  if (kind == 3) albedo = vec3(0.25, 0.215, 0.16) * (0.45 + 0.9 * fine.z) * (0.7 + 0.6 * smoothstep(0.2, 0.8, speck.r)) * (1.0 - 0.45 * crack);
  // The face is paler than the rest, so that the head is seen for a head.
  if (kind == 2) albedo = mix(albedo, vec3(0.2, 0.18, 0.135) * (0.4 + 1.15 * fine.z) * (1.0 - 0.45 * crack), 0.7 * smoothstep(0.2, 0.7, patchy.r + rn.y * 0.3));
  // Deep creases.
  albedo *= 1.0 - 0.5 * vInfo.w;

  vec3 bumpR = tilt * 1.9 + small.zxy * 1.2 * (1.0 - smoothstep(900.0, 2600.0, dist)) + tiny.yzx * 0.7 * nearK;
  bumpR += vec3(0.0, 1.0, 0.0) * (under_ * -0.5) * (1.0 - smoothstep(500.0, 1500.0, dist));

  // Moss and turf wherever its back will hold them: decided by how it stands, so it stays put.
  float held = smoothstep(0.08, 0.68, rn.y + (patchy.g - 0.5) * 1.4 + (fine.w - 0.5) * 0.6) * (1.0 - 0.65 * leg);
  held *= kind == 3 ? 0.15 : kind == 2 ? 0.65 : 1.0;
  // Rags of it too on the shoulders of its knees and down the weather side of its legs.
  held = max(held, leg * smoothstep(0.55, 0.72, patchy.b + (speck.g - 0.5) * 0.5) * smoothstep(0.1, 0.8, rn.x + rn.y) * 0.85);
  vec3 moss = mix(vec3(0.022, 0.055, 0.012), vec3(0.085, 0.12, 0.022), smoothstep(0.3, 0.7, speck.r * 0.6 + broad.g * 0.5));
  moss = mix(moss, vec3(0.15, 0.082, 0.02), smoothstep(0.58, 0.76, patchy.b + (broad.r - 0.5)) * 0.7);
  moss *= 0.55 + 0.9 * fine.z;
  albedo = mix(albedo, moss, held);
  float ao = vInfo.x * vLight.z * (0.62 + 0.65 * min(big.z, 0.6)) * (1.0 - 0.3 * crack);

  // Rest axes carried to the world, to lean the normal by the grain.
  vec3 ax = normalize(vAx), ay = normalize(vAy - ax * dot(vAy, ax)), az = cross(ax, ay);
  vec3 bumpW = mat3(ax, ay, az) * bumpR;
  n = normalize(n - (bumpW - plain * dot(bumpW, plain)) * (1.0 - 0.4 * held));

  // Eyes: shut, a long curved lid with a seam under a heavy brow; open, a green light deep in
  // the socket with a narrow dark slit across it.
  float glow = 0.0;
  if (kind == 2) {
    for (int i = 0; i < 2; i++) {
      vec3 d = q - uEyeAt[i];
      if (dot(d, d) > uEyeSize * uEyeSize * 14.0) continue;
      float u = dot(d, uEyeAlong) / uEyeSize;
      float v = dot(d, uEyeUp) / uEyeSize;
      float open = i == 0 ? uEyeOpen.x : uEyeOpen.y;
      float reach = max(1.0 - u * u * 0.13, 0.0);          // the shut seam is long
      float seam = v + 0.1 * u * u - 0.12;
      float lid = exp(-seam * seam * 22.0) * smoothstep(0.0, 0.25, reach);
      float lash = exp(-pow(seam + 0.34, 2.0) * 26.0) * reach * step(abs(u), 1.8);
      float brow = exp(-pow(seam - 0.62, 2.0) * 9.0) * reach;
      albedo *= 1.0 - 0.55 * exp(-(u * u * 0.18 + seam * seam * 0.8)) * (1.0 - lid);
      albedo = mix(albedo, albedo * 1.8 + 0.025, brow * 0.65);
      albedo = mix(albedo, vec3(0.006), max(lid, lash * 0.55) * (1.0 - open));
      ao *= 1.0 - 0.45 * lid * (1.0 - open);
      // The opening: an almond that widens as the lids part.
      float wide = max(1.0 - u * u * 0.52, 0.0);
      float edge = open * 0.52 * wide - abs(v - 0.04 - 0.08 * u);
      float almond = smoothstep(-0.04, 0.1, edge) * step(0.01, open);
      albedo = mix(albedo, vec3(0.004), smoothstep(-0.2, 0.0, edge) * step(0.01, open));
      float iris = exp(-((u - 0.1) * (u - 0.1) * 2.4 + v * v * 9.0));
      float ring = exp(-pow(length(vec2((u - 0.1) * 1.1, v * 1.9)) - 0.62, 2.0) * 26.0);
      float slit = (1.0 - smoothstep(0.02, 0.13, abs(u - 0.1 + 0.12 * v))) * smoothstep(0.46, 0.12, abs(v));
      float spark = exp(-((u + 0.28) * (u + 0.28) + (v - 0.17) * (v - 0.17)) * 90.0);
      glow = max(glow, almond * ((0.05 + 0.8 * iris + 0.22 * ring) * (1.0 - 0.9 * slit) * smoothstep(-0.02, 0.24, edge) + spark));
      glow = max(glow, exp(-(u * u * 0.5 + v * v * 2.2) * 0.9) * open * 0.05);
    }
  }

  float shadow = vLight.x * vLight.y;
  // The traveller's own shadow crossing its skin.
  if (dist < 260.0) shadow *= birdMark(wp);
  vec3 col = litSurface(albedo, n, wp.y, shadow, ao);
  // Light thrown back up by the sunlit land, on its flanks and belly.
  col += albedo * vec3(0.75, 0.68, 0.44) * sunLight(wp.y) * max(uSunDir.y, 0.0) * (0.06 - 0.04 * n.y) * ao;
  // Against the light, moss and hair along the edges catch fire; and at any hour the edges
  // take a little of the sky behind them, so that its shape stands clear at dusk.
  float edge = pow(1.0 - abs(dot(plain, view)), 3.0);
  float rim = edge * pow(max(dot(view, uSunDir), 0.0), 2.0);
  col += (albedo + moss * 0.6) * sunLight(wp.y) * rim * 0.28 * vLight.x;
  if (edge > 0.04) col += skyRadiance(normalize(vec3(view.x, max(view.y, 0.04), view.z))) * uSunE * edge * 0.11 * vLight.z;
  col += albedo * vec3(0.012, 0.022, 0.044) * uNight;

  // The faint green light of the face: the eyes, and a little of it caught under the muzzle.
  float breathe = 0.88 + 0.12 * sin(uTime * 0.9);
  col += mix(${FACE_GREEN}, vec3(0.86, 1.0, 0.8), smoothstep(0.5, 1.0, glow)) * glow * (1.5 + 1.7 * uNight) * breathe;
  if (kind == 2 && uWake > 0.001) {
    vec3 d = q - uMouthAt;
    float near = exp(-dot(d, d) / (uEyeSize * uEyeSize * 40.0));
    col += ${FACE_GREEN} * (albedo + 0.015) * near * uWake * (0.07 + 0.22 * uNight) * (0.4 + 0.8 * max(-rn.y, 0.0));
  }
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;

// Into the sun maps go only the plain capsules: from where they fall, no more could be told.
export const CAST_VS = `
${PROJECT_GLSL}
uniform vec4 uCapA[${CAPS}];
uniform vec4 uCapB[${CAPS}];
layout(location = 0) in vec3 aRound;     // about the axis (x, y), and from end to end: -1 .. 2
void main() {
  vec3 a = uCapA[gl_InstanceID].xyz, b = uCapB[gl_InstanceID].xyz;
  float ra = uCapA[gl_InstanceID].w * 0.94, rb = uCapB[gl_InstanceID].w * 0.94;
  vec3 u = normalize(b - a);
  vec3 s = normalize(cross(u, abs(u.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 t = cross(u, s);
  float h = aRound.z;
  float over = h < 0.0 ? h : max(h - 1.0, 0.0);         // beyond an end, -1 .. 1
  float r = h < 0.5 ? ra : rb;
  vec3 p = mix(a, b, clamp(h, 0.0, 1.0)) + u * sin(over * 1.5708) * r + (s * aRound.x + t * aRound.y) * r * cos(over * 1.5708);
  gl_Position = project(p);
}`;
export const CAST_FS = 'void main() {}';

// ---------------------------------------------------------------- trees on its back
export const TREE_VS = `
${BODY_VS_COMMON}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aMat;        // material, height up the tree
layout(location = 3) in vec3 aRest;       // where it is rooted, rest space
layout(location = 4) in vec3 aRestN;
layout(location = 5) in vec4 aBone;
layout(location = 6) in vec4 aWeight;
layout(location = 7) in vec4 aLook;       // size, turn, tint, ribs
out vec3 vRel, vNormal, vLocal;
out vec3 vLight;
out vec3 vMat;
void main() {
  mat4x3 m = blendBones(aBone, aWeight);
  vec3 rn = normalize(mat3(m) * aRestN);
  vec3 root = m * vec4(aRest, 1.0) + rn * (uSwell * aLook.w - 1.2);
  vec3 up = normalize(mix(vec3(0.0, 1.0, 0.0), rn, 0.1));
  float c = cos(aLook.y), s = sin(aLook.y);
  vec3 side = normalize(vec3(c, 0.0, s) - up * dot(vec3(c, 0.0, s), up));
  vec3 fore = cross(side, up);
  vec3 p = aPos * aLook.x * vec3(0.8 + 0.4 * fract(aLook.z * 7.0), 1.0, 0.8 + 0.4 * fract(aLook.z * 13.0));
  // One that would stand out sideways from a slope it has been tipped onto is not there.
  if (rn.y < 0.25) p *= max(rn.y * 4.0, 0.0);
  float sway = sin(uTime * 0.9 + aLook.y * 7.0) * 0.012 * aMat.y * aLook.x;
  vRel = root + side * (p.x + sway) + up * p.y + fore * p.z;
  vNormal = side * aNormal.x + up * aNormal.y + fore * aNormal.z;
  vLocal = p + vec3(aLook.y * 13.0, aLook.z * 29.0, 0.0);
  // High on its back: only cloud, and its own neck and head, come between a tree and the sun.
  vec3 wp = uCamPos + root;
  vLight = vec3(cloudShadow(wp), 1.0, 0.4 + 0.6 * aMat.y);
  vMat = vec3(aMat.x, aLook.z, aMat.y);
  gl_Position = project(vRel);
}`;

export const TREE_FS = `
${SHARED}
uniform sampler3D uCloudDetail;
uniform float uFrame;
in vec3 vRel, vNormal, vLocal;
in vec3 vLight;
in vec3 vMat;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
void main() {
  float dist = length(vRel);
  // Smoothly thin half the distant back-trees over 1650..1850 m instead of a hard 50% pop.
  if (fract(vMat.y * 19.7) > 0.5) {
    float farFade = 1.0 - smoothstep(1650.0, 1850.0, dist);
    if (farFade < 0.999 && ign(gl_FragCoord.xy, uFrame) > farFade) discard;
  }
  vec3 view = vRel / dist;
  vec3 wp = uCamPos + vRel;
  vec3 n = normalize(vNormal);
  int m = int(vMat.x + 0.5);       // 0 trunk, 1 needle, 2 leaf, 3 dead wood
  vec3 albedo = vec3(0.075, 0.048, 0.03);
  float leafy = 0.0, ao = vLight.z;
  if (m == 1 || m == 2) {
    vec3 leaf = texture(uCloudDetail, vLocal / 8.5).rgb;
    vec3 fine = texture(uCloudDetail, vLocal / 2.7 + 0.37).rgb;
    float speck = leaf.g * 0.55 + fine.r * 0.45;
    if (dot(n, view) > 0.0) n = -n;
    float facing = abs(dot(n, view));
    if (dist < 1400.0 && facing < 0.75 && speck < 0.6 - facing * 0.45) discard;
    vec3 needle = mix(vec3(0.014, 0.04, 0.02), vec3(0.04, 0.085, 0.028), vMat.y);
    vec3 broadleaf = mix(vec3(0.026, 0.056, 0.016), vec3(0.085, 0.056, 0.016), smoothstep(0.78, 0.95, vMat.y));
    albedo = (m == 1 ? needle : broadleaf) * (0.4 + speck * speck * 1.9);
    n = normalize(n + (fine - 0.42) * 1.1);
    leafy = 1.0;
    ao *= 0.6 + 0.5 * smoothstep(0.2, 0.62, speck);
  } else if (m == 3) albedo = vec3(0.19, 0.16, 0.12);
  float shadow = vLight.x * vLight.y;
  vec3 col = litSurface(albedo, n, wp.y, shadow, ao);
  col += leafy * albedo * vec3(1.6, 1.25, 0.45) * sunLight(wp.y) * shadow * pow(max(dot(view, uSunDir), 0.0), 3.0) * 0.22;
  col += albedo * vec3(0.012, 0.022, 0.044) * uNight;
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;

// ---------------------------------------------------------------- moss beards and threads
// A strip hung from a point on the skin, straight down, stirred by the wind. Never thinner on
// screen than a pixel and a bit: what it loses in width it makes up by growing faint.
const HANG = `
${PROJECT_GLSL}
${SKIN}
layout(location = 0) in vec2 aStrip;      // across -1..1, down 0..1
layout(location = 1) in vec3 aRest;
layout(location = 2) in vec4 aBone;
layout(location = 3) in vec4 aWeight;
layout(location = 4) in vec4 aHang;       // length, width, phase, tint
uniform float uPixelAngle;
vec3 hang(out float cover, out float floorAt) {
  mat4x3 m = blendBones(aBone, aWeight);
  vec3 root = m * vec4(aRest, 1.0);
  float u = aStrip.y;
  float len = aHang.x;
  float t = uTime * 0.37 + aHang.z * 6.2831853;
  vec3 stir = vec3(sin(t + u * 4.1) + 0.5 * sin(t * 2.3 + u * 9.0), 0.0, cos(t * 0.8 + u * 3.3) + 0.5 * cos(t * 1.9 + u * 7.0));
  // Each has its own crook and twist, and clots of moss caught along it.
  vec3 crook = vec3(sin(u * (9.0 + aHang.z * 13.0) + aHang.w * 31.0), 0.0, sin(u * (7.0 + aHang.w * 11.0) + aHang.z * 17.0));
  vec3 p = root + vec3(0.0, -u * len, 0.0) + stir * u * u * len * (0.03 + 0.05 * aHang.w) + crook * min(u * 3.0, 1.0) * len * 0.017;
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), p));
  float knot = pow(max(sin(u * (23.0 + aHang.w * 19.0) + aHang.z * 40.0), 0.0), 6.0);
  float wide = aHang.y * (1.0 - 0.75 * u * u) * (1.0 + knot * 1.6 * (1.0 - u));
  float least = uPixelAngle * length(p) * 0.65;
  cover = clamp(wide / least, 0.0, 1.0);
  floorAt = uCamPos.y + p.y;
  return p + side * aStrip.x * max(wide, least);
}
`;

export const FRINGE_VS = `
${SHARED}
${HANG}
out vec3 vRel;
out vec3 vInfo;     // across, down, tint
out vec2 vLight;
out float vSeed;
void main() {
  float cover, y;
  vec3 p = hang(cover, y);
  vRel = p;
  vInfo = vec3(aStrip.x, aStrip.y, aHang.w);
  vSeed = aHang.z * 91.0;
  vec3 wp = uCamPos + p;
  vLight = vec2(cloudShadow(wp), cover);
  gl_Position = project(p);
}`;

// A hank of long strands of moss and lichen. Where the strands are finer than the screen can
// hold they are let through by chance, which the steadying filter turns to thinness.
export const FRINGE_FS = `
${SHARED}
uniform float uFrame;
in vec3 vRel;
in vec3 vInfo;
in vec2 vLight;
in float vSeed;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
void main() {
  float dist = length(vRel);
  float u = vInfo.y;
  float x = (vInfo.x * 0.5 + 0.5) * 7.0 + sin(u * 9.0 + vSeed) * 0.55 * u + sin(u * 23.0 + vSeed * 3.0) * 0.18;
  float k = floor(x);
  float lot = fract(sin(k * 37.7 + vSeed * 11.3) * 4375.85);
  float long_ = 0.22 + 0.78 * lot * lot;
  float thick = (0.3 + 0.12 * fract(lot * 13.0)) * (1.0 - smoothstep(long_ * 0.35, long_, u)) * (1.0 - 0.45 * smoothstep(3.0, 3.5, abs(x - 3.5)));
  // Clotted here and there along each strand, as lichen is.
  thick *= 0.75 + 0.5 * smoothstep(-0.2, 0.8, sin(u * (19.0 + lot * 23.0) + lot * 40.0));
  float aa = max(fwidth(x), 1e-3);
  float strand = clamp((thick - abs(fract(x) - 0.5)) / aa + 0.5, 0.0, 1.0) * step(0.001, thick);
  strand = mix(strand, thick * 1.8, smoothstep(0.35, 1.1, aa));
  float cover = strand * min(vLight.y + 0.15, 1.0);
  if (cover < ign(gl_FragCoord.xy, uFrame) * 0.9 + 0.05) discard;
  vec3 albedo = mix(vec3(0.028, 0.046, 0.022), vec3(0.092, 0.085, 0.05), vInfo.z) * (0.55 + 0.9 * fract(lot * 7.0)) * (0.7 + 0.5 * u);
  vec3 view = vRel / dist;
  vec3 n = normalize(vec3(-view.x, 0.25, -view.z));
  vec3 col = litSurface(albedo, n, uCamPos.y + vRel.y, 0.55 * vLight.x, 0.35 + 0.55 * u);
  col += albedo * vec3(1.6, 1.3, 0.5) * sunLight(uCamPos.y + vRel.y) * pow(max(dot(view, uSunDir), 0.0), 3.0) * 0.14 * vLight.x;
  col += albedo * vec3(0.012, 0.022, 0.044) * uNight;
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;

// ---------------------------------------------------------------- the veil: what is see-through
// Drawn over the finished scene, so it carries its own air and mist.
const VEIL = `
${SHARED}
${AIR_GLSL}
vec3 throughAir(vec3 col, vec3 rel) {
  float d = length(rel);
  vec3 rd = rel / d;
  return valleyMist(aerial(col, rd, d, 0.5), rd, d);
}
vec3 airLight(float y) {
  return (sunLight(y) * 0.55 + skyLight(vec3(0.0, 1.0, 0.0)) + uMoonLight) / PI;
}
`;
const HIDE = `
uniform sampler2D uSceneDist;
float sceneAt() { return abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r); }
`;

export const THREAD_VS = `
${VEIL}
${HANG}
out vec3 vRel;
out vec4 vColor;    // colour through the air, cover
out vec2 vStrip;
void main() {
  float cover, y;
  vec3 p = hang(cover, y);
  vRel = p;
  vStrip = aStrip;
  vec3 albedo = mix(vec3(0.035, 0.05, 0.035), vec3(0.075, 0.062, 0.04), aHang.w);
  vColor = vec4(throughAir(albedo * airLight(y), p), cover);
  gl_Position = project(p);
}`;
export const THREAD_FS = `
${HIDE}
uniform float uWake;
uniform float uNight;
uniform float uTime;
in vec3 vRel;
in vec4 vColor;
in vec2 vStrip;
out vec4 oColor;
void main() {
  if (length(vRel) > sceneAt()) discard;
  float bead = 1.0 + 0.8 * smoothstep(0.86, 0.96, sin(vStrip.y * 61.0 + floor(vColor.a * 7.0)));
  float a = vColor.a * (1.0 - vStrip.x * vStrip.x * 0.5) * (1.0 - smoothstep(0.82, 1.0, vStrip.y)) * 0.85;
  a = clamp(a * bead, 0.0, 1.0);
  oColor = vec4(vColor.rgb * a, a);
}`;

// Soft puffs: breath, dust, spray and the mist banks that lie about its legs.
export const PUFF_VS = `
${VEIL}
${PROJECT_GLSL}
layout(location = 0) in vec4 aPlace;     // camera relative, size
layout(location = 1) in vec4 aTint;      // albedo, cover
layout(location = 2) in vec4 aShape;     // seed, squash, glow, grain
uniform vec3 uCamRight, uCamUp;
out vec3 vRel;
out vec2 vUv;
out vec4 vColor;
out vec3 vShape;
out float vSize;
void main() {
  const vec2 c[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
  vec2 q = c[gl_VertexID % 6];
  vec3 right = normalize(vec3(uCamRight.x, 0.0, uCamRight.z));
  vRel = aPlace.xyz + (right * q.x + (aShape.y < 0.99 ? vec3(0.0, 1.0, 0.0) : uCamUp) * q.y * aShape.y) * aPlace.w;
  vUv = q;
  vec3 view = normalize(aPlace.xyz);
  float y = uCamPos.y + aPlace.y;
  float back = pow(max(dot(view, uSunDir), 0.0), 5.0);
  vec3 lit = aTint.rgb * (sunLight(y) * (0.42 + 1.5 * back) + skyLight(vec3(0.0, 1.0, 0.0)) * 1.05 + uMoonLight) / PI;
  lit += ${FACE_GREEN} * aShape.z;
  // Thinned away from the eye, so that nothing fills the whole view.
  float cover = aTint.a * smoothstep(aPlace.w * 1.1, aPlace.w * 3.2, length(aPlace.xyz));
  vColor = vec4(cover > 0.004 ? throughAir(lit, aPlace.xyz) : vec3(0.0), cover);
  vShape = vec3(aShape.x, aShape.y, aShape.w);
  vSize = aPlace.w;
  gl_Position = cover > 0.004 ? project(vRel) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
export const PUFF_FS = `
${HIDE}
uniform sampler3D uCloudDetail;
uniform float uTime;
in vec3 vRel;
in vec2 vUv;
in vec4 vColor;
in vec3 vShape;
in float vSize;
out vec4 oColor;
void main() {
  float r = dot(vUv, vUv);
  if (r >= 1.0) discard;
  float d = length(vRel);
  float depth = sceneAt() - d;
  // Soft where it meets the ground or the animal, not cut by them.
  float soft = clamp((depth + vSize * 0.35) / (vSize * 0.7), 0.0, 1.0);
  if (soft <= 0.0) discard;
  // Flat banks are drawn out sideways.
  vec3 at = vec3(vUv * vec2(0.8, 0.8 * clamp(vShape.y * 2.2, 0.35, 1.0)) + vShape.x * 7.3, vShape.x * 3.1 + uTime * 0.021);
  float broad = texture(uCloudDetail, at).r;
  float body = broad * 0.72 + texture(uCloudDetail, at * 1.9 + 0.31).r * 0.38;
  // Torn at the edge and full of holes: air carrying water or dust, never a ball.
  float ragged = clamp(r + (0.55 - body) * 1.5 * vShape.z, 0.0, 1.0);
  float a = (1.0 - ragged) * (1.0 - ragged) * (1.0 - r * r) * mix(1.0, smoothstep(0.3, 0.82, body) * 2.3, vShape.z);
  a = clamp(a * vColor.a * soft, 0.0, 1.0);
  oColor = vec4(vColor.rgb * a, a);
}`;

// The glow about its face, added to what is there.
export const HALO_VS = `
${PROJECT_GLSL}
uniform vec3 uAt;
uniform float uSize;
uniform vec3 uCamRight, uCamUp;
out vec3 vRel;
out vec2 vUv;
void main() {
  const vec2 c[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
  vec2 q = c[gl_VertexID % 6];
  vRel = uAt + (uCamRight * q.x + uCamUp * q.y) * uSize;
  vUv = q;
  gl_Position = project(vRel);
}`;
export const HALO_FS = `
${HIDE}
uniform float uStrength;
uniform float uSize;
uniform vec3 uAt;
in vec3 vRel;
in vec2 vUv;
out vec4 oColor;
void main() {
  float r = dot(vUv, vUv);
  if (r >= 1.0) discard;
  float soft = clamp((sceneAt() - (length(uAt) - uSize * 0.45)) / (uSize * 0.4), 0.0, 1.0);
  float a = (exp(-r * 11.0) * 0.75 + exp(-r * 3.0) * 0.2) * (1.0 - r) * uStrength * soft;
  oColor = vec4(${FACE_GREEN} * a, 0.0);
}`;

// Birds, tiny against it: two wings that beat, never smaller than a mote.
export const BIRD_VS = `
${VEIL}
${PROJECT_GLSL}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aPlace;     // camera relative, heading
layout(location = 2) in vec2 aBeat;      // phase of wing, span
uniform float uPixelAngle;
out vec3 vRel;
out vec4 vColor;
void main() {
  float size = aBeat.y;
  float least = uPixelAngle * length(aPlace.xyz) * 1.35;
  float cover = size <= 0.0 ? 0.0 : clamp(size / least, 0.45, 1.0);
  size = size <= 0.0 ? 0.0 : max(size, least);
  float beat = sin(aBeat.x);
  vec3 p = aPos;
  p.y += abs(p.x) * beat * 0.62;
  p *= size;
  float c = cos(aPlace.w), s = sin(aPlace.w);
  vRel = aPlace.xyz + vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
  vec3 albedo = vec3(0.02, 0.018, 0.022);
  vColor = vec4(throughAir(albedo * airLight(uCamPos.y + aPlace.y), aPlace.xyz), cover);
  gl_Position = project(vRel);
}`;
export const BIRD_FS = `
${HIDE}
in vec3 vRel;
in vec4 vColor;
out vec4 oColor;
void main() {
  if (vColor.a <= 0.0 || length(vRel) > sceneAt()) discard;
  oColor = vec4(vColor.rgb * vColor.a, vColor.a);
}`;

// Its shadow thrown across the land and water. The sun maps do not reach this far, so the
// shade is worked out where each seen point lies. Seen from the sun, every capsule is a flat
// tapered stroke, so each costs very little.
export const SHADE_FS = `
${SHARED}
uniform sampler2D uSceneDist;
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform vec4 uCapA[${CAPS}];
uniform vec4 uCapB[${CAPS}];
uniform vec3 uSunSide, uSunUp;       // two directions across the light
uniform vec4 uFlatA[${CAPS}];        // end as the sun sees it (x, y), how far toward the sun, radius
uniform vec4 uFlatB[${CAPS}];
uniform vec4 uFlatBox;               // all of it, as the sun sees it
uniform vec3 uBoxMin, uBoxMax;       // the shaded region, camera relative
uniform float uStrength;
uniform vec2 uNear;                  // where the sun maps leave off
in vec2 vUv;
out vec4 oColor;
void main() {
  float dist = abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r);
  if (dist > 30000.0 || dist < uNear.x) discard;
  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  vec3 p = rd * dist;
  if (any(lessThan(p, uBoxMin)) || any(greaterThan(p, uBoxMax))) discard;
  vec2 q = vec2(dot(p, uSunSide), dot(p, uSunUp));
  if (any(lessThan(q, uFlatBox.xy)) || any(greaterThan(q, uFlatBox.zw))) discard;
  float toward = dot(p, uSunDir);
  float s = 0.0;
  for (int i = 0; i < ${CAPS}; i++) {
    vec2 a = uFlatA[i].xy, ba = uFlatB[i].xy - a, pa = q - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0), 0.0, 1.0);
    float t = mix(uFlatA[i].z, uFlatB[i].z, h) - toward;
    if (t <= 0.0) continue;
    float r = mix(uFlatA[i].w, uFlatB[i].w, h);
    s = max(s, 1.0 - smoothstep(r * 0.82 - t * 0.008, r * 1.14 + t * 0.012, length(pa - ba * h)));
  }
  if (s <= 0.002) discard;
  // Its own skin, and what grows on it, shade themselves where they are drawn.
  vec3 wp = uCamPos + p;
  float ground = max(textureLod(uHeight, vec3((wp.xz - uClip[3].xy) * uClip[3].z, 3.0), 0.0).x, 0.0);
  float onGround = 1.0 - smoothstep(14.0, 30.0, wp.y - ground);
  float gap = 1e9;
  for (int i = 0; i < ${CAPS}; i++) {
    vec3 a = uCapA[i].xyz, ba = uCapB[i].xyz - a, pa = p - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0), 0.0, 1.0);
    gap = min(gap, length(pa - ba * h) - mix(uCapA[i].w, uCapB[i].w, h));
  }
  float own = max(1.0 - smoothstep(10.0, 16.0, gap), (1.0 - smoothstep(34.0, 46.0, gap)) * (1.0 - onGround));
  s *= (1.0 - own) * uStrength * smoothstep(uNear.x, uNear.y, dist) * exp(-dist / 21000.0);
  if (s <= 0.002) discard;
  oColor = vec4(mix(vec3(1.0), vec3(0.56, 0.66, 0.81), s), 1.0);
}`;
