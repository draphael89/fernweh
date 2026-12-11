// Shaders for creatures and the wanderer: posing in the vertex shader, fur and light after.
import { COMMON } from '../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL, WORLD_GLSL, LIT_AT } from '../shaders/world.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { LIGHT as WATER_LIGHT } from '../shaders/undersea.js';

// Per-species skeleton uniforms (uSk):
//  0 hip F (xyz) + upper F    1 hip H (xyz) + upper H    2 neck base (xyz) + torso centre y
//  3 head joint (xyz) + half length    4 tail base (xyz) + torso centre z    5 ear (xyz) + lower F
//  6 lower H, body kind (0 quadruped, 1 bird, 2 fish, 3 dolphin, 4 serpent), length, half width
//  7 bird shoulder (xyz) + hand start
const SHARED = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
`;

export const CREATURE_VS = `
${SHARED}
${PROJECT_GLSL}
uniform float uTime;
uniform float uPixelAngle;
uniform vec4 uSk[8];
uniform vec3 uPal[16];       // 4 coats x (base, belly, dark, accent)
uniform vec3 uGlowCol;
uniform float uLodMin;       // smallest on-screen length, in pixels
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aMat;
layout(location = 3) in vec4 aBone;
layout(location = 4) in vec4 i0;
layout(location = 5) in vec4 i1;
layout(location = 6) in vec4 i2;
layout(location = 7) in vec4 i3;
layout(location = 8) in vec4 i4;
layout(location = 9) in vec4 i5;
layout(location = 10) in vec4 i6;
layout(location = 11) in vec4 i7;
out vec3 vRel;
out vec3 vNormal;
out vec3 vColor;
out vec3 vLocal;
out vec2 vLight;       // sun visibility, glow (negative encodes dolphin skin roughness)
out float vFur;

vec2 rotYZ(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x + s * v.y, -s * v.x + c * v.y); }
void rotX(inout vec3 p, inout vec3 n, vec3 pivot, float a) {
  vec3 q = p - pivot;
  q.yz = rotYZ(q.yz, a); n.yz = rotYZ(n.yz, a);
  p = q + pivot;
}
// Turn in the ground plane (positive turns the nose right, toward +x).
void rotY(inout vec3 p, inout vec3 n, vec3 pivot, float a) {
  vec3 q = p - pivot;
  float c = cos(a), s = sin(a);
  q.xz = vec2(c * q.x + s * q.z, -s * q.x + c * q.z);
  n.xz = vec2(c * n.x + s * n.z, -s * n.x + c * n.z);
  p = q + pivot;
}
void rotZ(inout vec3 p, inout vec3 n, vec3 pivot, float a) {
  vec3 q = p - pivot;
  float c = cos(a), s = sin(a);
  q.xy = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  n.xy = vec2(c * n.x - s * n.y, s * n.x + c * n.y);
  p = q + pivot;
}

// Two-segment leg: q is the vertex relative to its hip with the leg hanging straight down.
void leg(inout vec3 p, inout vec3 n, float s, float upper, float thigh, float shin) {
  if (s <= upper) {
    p.yz = rotYZ(p.yz, thigh); n.yz = rotYZ(n.yz, thigh);
  } else {
    vec3 q = p - vec3(0.0, -upper, 0.0);
    q.yz = rotYZ(q.yz, shin); n.yz = rotYZ(n.yz, shin);
    vec2 knee = rotYZ(vec2(-upper, 0.0), thigh);
    p = q + vec3(0.0, knee.x, knee.y);
  }
}

// The torso transform; mirrors torsoPoint() in creature-pose.js.
void torso(inout vec3 p, inout vec3 n, float pitch, float flex, float roll, float lift) {
  float cy = uSk[2].w, cz = uSk[4].w, half_ = uSk[3].w;
  float zN = clamp((p.z - cz) / half_, -1.0, 1.0);
  vec3 c = vec3(0.0, cy, cz);
  rotX(p, n, c, flex * 0.5 * zN + pitch);
  rotZ(p, n, c, roll);
  p.y += lift;
}

void main() {
  vec3 p = aPos, n = aNormal;
  int kind = int(aBone.x + 0.5);
  int body = int(uSk[6].y + 0.5);
  float side = aBone.z;
  float scale = i1.x;
  bool hidden = false;

  if (body == 0) {
    // ---- four legs ----
    if (kind == 0) {
      float breath = i6.w * 0.025 * smoothstep(0.8, -0.2, abs(aBone.y - 0.1));
      vec3 c = vec3(0.0, uSk[2].w, p.z);
      p = c + (p - c) * (1.0 + breath);
    } else if (kind >= 1 && kind <= 4) {
      vec3 base = uSk[2].xyz, joint = uSk[3].xyz;
      if (kind == 2 && aBone.w > 0.5 && aBone.w < 1.5 && i7.y < 0.5) hidden = true;
      float bendU = kind == 1 ? aBone.y : 1.0;
      if (kind == 4) {
        // Ears swivel and flick about their base.
        vec3 e = vec3(uSk[5].x * side, joint.y + uSk[5].y, joint.z + uSk[5].z);
        rotX(p, n, e, -i6.z * 0.6);
      }
      if (kind == 3) rotX(p, n, joint + vec3(0.0, -0.02, 0.04), -i5.w);
      if (kind >= 2) rotX(p, n, joint, -i5.z);
      rotX(p, n, base, -i5.x * bendU);
      rotY(p, n, base, i5.y * bendU);
    } else if (kind == 5) {
      vec3 b = uSk[4].xyz;
      float u = aBone.y;
      rotX(p, n, b, i6.x * u);
      rotY(p, n, b, i6.y * u);
    } else if (kind >= 6) {
      bool fr = kind <= 7;
      vec3 hip = fr ? uSk[0].xyz : uSk[1].xyz;
      hip.x *= side;
      float upper = fr ? uSk[0].w : uSk[1].w;
      vec2 a = kind == 6 ? i3.xy : kind == 7 ? i3.zw : kind == 8 ? i4.xy : i4.zw;
      // Paws and hooves stay flat in stance, tip down in the swing.
      leg(p, n, aBone.y, upper, a.x, a.y);
      p += hip;
    }
    torso(p, n, i2.x, i2.w, i2.y, i2.z);
  } else if (body == 1) {
    // ---- birds ----
    vec3 sh = uSk[7].xyz;
    if (kind == 10) {
      vec3 s = vec3(sh.x * side, sh.y, sh.z);
      vec3 q = p - s;
      q.x *= side; n.x *= side;
      float handStart = uSk[7].w;
      float fold = i3.y;
      // Hand: bends with the stroke and folds back along the arm.
      if (q.x > handStart) {
        vec3 w = vec3(handStart, 0.0, 0.0);
        vec3 h = q - w;
        float hb = i3.z;
        h.xy = vec2(cos(hb) * h.x - sin(hb) * h.y, sin(hb) * h.x + cos(hb) * h.y);
        float f = fold * 2.7;
        h.xz = vec2(cos(f) * h.x + sin(f) * h.z, -sin(f) * h.x + cos(f) * h.z);
        h.y += fold * 0.03;
        q = w + h;
      }
      // Arm: swept back and down when folded, raised and lowered by the stroke.
      float sweep = fold * 1.25;
      q.xz = vec2(cos(sweep) * q.x + sin(sweep) * q.z, -sin(sweep) * q.x + cos(sweep) * q.z);
      n.xz = vec2(cos(sweep) * n.x + sin(sweep) * n.z, -sin(sweep) * n.x + cos(sweep) * n.z);
      float lift = i3.x * (1.0 - fold * 0.7) - fold * 0.25;
      q.xy = vec2(cos(lift) * q.x - sin(lift) * q.y, sin(lift) * q.x + cos(lift) * q.y);
      n.xy = vec2(cos(lift) * n.x - sin(lift) * n.y, sin(lift) * n.x + cos(lift) * n.y);
      q.x *= side; n.x *= side;
      p = s + q;
    } else if (kind == 5) {
      p.x *= 1.0 + i3.w * aBone.y * 1.6;
    } else if (kind >= 1 && kind <= 3) {
      vec3 base = uSk[2].xyz, joint = uSk[3].xyz;
      if (kind >= 2) rotX(p, n, joint, -i5.z);
      float bendU = kind == 1 ? aBone.y : 1.0;
      // The flamingo's neck curls in two bends; others pitch as one.
      if (uSk[6].w > 0.5) {
        rotX(p, n, base, -i5.x * smoothstep(0.0, 0.5, bendU));
        rotX(p, n, base + vec3(0.0, 0.3, 0.1), i5.x * 0.35 * smoothstep(0.5, 1.0, bendU));
      } else rotX(p, n, base, -i5.x * bendU);
      rotY(p, n, base, i5.y * bendU);
    } else if (kind == 6 || kind == 7) {
      vec3 hip = uSk[0].xyz;
      hip.x *= side;
      vec2 a = kind == 6 ? i4.xy : i4.zw;
      leg(p, n, aBone.y, uSk[0].w, a.x, a.y);
      p += hip;
    }
    rotZ(p, n, vec3(0.0, uSk[2].w, 0.0), i2.y);
    rotX(p, n, vec3(0.0, uSk[2].w, 0.0), i2.x);
    p.y += i2.z;
  } else {
    // ---- swimmers: a travelling wave down the body ----
    float u = aBone.y;                    // -0.5 tail .. 0.5 head
    float L = uSk[6].z;
    float tail = 0.5 - u;
    float phase = i7.z, amp = i7.w;
    float w = TAU * (phase - u * (body == 4 ? 2.4 : 1.0));
    if (body == 2) {
      float a = amp * L * (0.02 + 0.16 * tail * tail);
      p.x += a * sin(w);
      n.x -= cos(w) * a * TAU / L * 0.5;
    } else if (body == 3) {
      float a = amp * L * (0.01 + 0.09 * tail * tail);
      p.y += a * sin(w);
      // Tip the flank and fluke normals with the existing travelling vertical stroke.
      float slope = -amp * 0.18 * tail * sin(w) - a * TAU / L * cos(w);
      n.z -= n.y * slope;
    } else {
      // The serpent: great slow humps that break the surface, and a head that rises to look.
      float a = amp * 2.3 * smoothstep(-0.5, -0.3, u) * (1.0 - smoothstep(0.25, 0.4, u) * i3.x);
      p.y += a * sin(w);
      p.x += a * 0.35 * cos(w * 0.5 + 1.0);
      float raise = i3.x;
      float up = smoothstep(0.26, 0.44, u) * raise;
      p.y += up * 9.0 + raise * smoothstep(0.44, 0.5, u) * 0.6;
      p.z -= up * 5.0;
      // The head looks down at what it watches; the jaw drops wide.
      if (u > 0.45) {
        vec3 piv = vec3(0.0, 9.0 * raise, L * 0.45 - 5.0 * raise);
        rotX(p, n, piv, -0.35 * raise - 0.12 * sin(uTime * 0.4 + i1.w * 6.0) * raise);
        if (side > 0.5 && aBone.w < 0.5) rotX(p, n, piv + vec3(0.0, -0.3, 0.4), -i5.w * 0.7);
      }
      // A slow sway, like something listening.
      rotY(p, n, vec3(0.0, 0.0, L * 0.3), 0.12 * sin(uTime * 0.23 + i1.w * 9.0) * smoothstep(0.3, 0.5, u));
    }
    rotZ(p, n, vec3(0.0), i2.y);
    rotX(p, n, vec3(0.0), i2.x);
  }

  // ---- into the world ----
  float heading = i0.w;
  vec3 fwd = vec3(sin(heading), 0.0, -cos(heading));
  vec3 right = vec3(cos(heading), 0.0, sin(heading));
  vec3 origin = vec3(i0.x, i0.z, i0.y);
  float L = uSk[6].z;
  #ifdef SUBMERGED
  const bool planted = false;
  #else
  bool planted = i7.x > 0.5;
  #endif
  float lod = finestLod(origin.xz);
  float hc = planted ? terrainAt(origin.xz, lod).x : origin.y;
  float dist = distance(vec3(origin.x, planted ? hc : origin.y, origin.z), uCamPos);
  // Far away, keep herds readable without inflating deer into giants.
  float grow = max(1.0, uLodMin * uPixelAngle * dist / (L * scale));
  float s = scale * min(grow, 2.0);
  vec3 up = vec3(0.0, 1.0, 0.0);
  float sun = 1.0;
  if (planted) {
    // Planted on the land: height under the body, pitched to the slope between front and back.
    float reach = 0.35 * L * s;
    float hf = terrainAt(origin.xz + fwd.xz * reach, lod).x;
    float hb = terrainAt(origin.xz - fwd.xz * reach, lod).x;
    float hr = terrainAt(origin.xz + right.xz * reach * 0.5, lod).x;
    float hl = terrainAt(origin.xz - right.xz * reach * 0.5, lod).x;
    float slope = atan((hf - hb) / (2.0 * reach));
    float bank = atan((hr - hl) / reach) * 0.5;
    origin.y = max(min(hc, (hf + hb) * 0.5 + 0.05), -2.5);
    vec3 f2 = normalize(fwd * cos(slope) + up * sin(slope));
    vec3 r2 = normalize(right * cos(bank) + up * sin(bank));
    vec3 u2 = normalize(cross(r2, f2));
    fwd = f2; right = r2; up = u2;
  }
  vec3 world = origin + (right * p.x + up * p.y + fwd * p.z) * s;
  vec3 nw = right * n.x + up * n.y + fwd * n.z;
  if (hidden) world = origin + up * uSk[3].y * s;

  #ifndef SUBMERGED
  vec2 sh = shadeAt(origin.xz);
  float ground = planted ? hc : terrainAt(origin.xz, 4.0).x;
  sun = horizonLight(world.y, max(ground, 0.0), sh.r) * cloudShadow(world);
  #endif

  // Colour from the coat's palette. Special coat >= 4 encodes supernatural forms (Follower / Ground Rival).
  int rawCoat = int(i1.z + 0.5);
  int coat = rawCoat & 3;
  vec3 base = uPal[coat * 4], belly = uPal[coat * 4 + 1], dark = uPal[coat * 4 + 2], accent = uPal[coat * 4 + 3];
  float tint = i1.y;
  base *= mix(0.78, 1.18, tint);
  // Aurochs bulls are near black, cows a warm red-brown.
  if (body == 0 && uSk[6].z > 3.0) base = mix(base, vec3(0.20, 0.085, 0.035) * mix(0.85, 1.1, fract(tint * 7.0)), step(tint, 0.5));
  vec3 col = mix(base, belly, aMat.x);
  col = mix(col, dark, aMat.y);
  col = mix(col, accent, aMat.z);
  float glow = 0.0;
  if (rawCoat >= 8) {
    // Ground Rival Wizard in Ash-Ember Wolf form: dark charcoal coat with glowing ember eyes.
    col = mix(vec3(0.042, 0.022, 0.024), vec3(0.11, 0.04, 0.03), aMat.x);
    if (aMat.w > 0.01) { col = vec3(1.0, 0.28, 0.08); glow = 2.4; }
  } else if (rawCoat >= 4) {
    // The Follower: pitch-black shadowless obsidian stalker with piercing pale-violet eyes.
    col = mix(vec3(0.012, 0.010, 0.018), vec3(0.028, 0.022, 0.042), aMat.x);
    if (aMat.w > 0.01) { col = vec3(0.74, 0.48, 1.0); glow = 2.2; }
  } else if (body == 3) {
    // The pod's authored common-dolphin markings carry linear RGB and wetness.
    // Natural variation warms or cools the same hourglass pattern per individual.
    col = aMat.rgb * mix(vec3(.87,.94,.99), vec3(1.10,1.025,.94), tint);
    glow = -aMat.w;
  }
  else if (aMat.w > 0.9) { col = vec3(0.012); glow = body == 4 ? 1.0 : 0.12; }
  else if (aMat.w > 0.01) { glow = aMat.w; }
  vColor = col;
  vLight = vec2(sun, glow);
  vFur = rawCoat >= 8 ? 3.0 : rawCoat >= 4 ? 2.0 : (body == 0 ? 1.0 : 0.0);
  vLocal = aPos * (body == 4 ? 0.5 : 6.0) + i1.w * 17.0;
  vRel = world - uCamPos;
  vNormal = nw;
  gl_Position = project(vRel);
}`;

export const CREATURE_FS = `
${SHARED}
uniform float uTime;
uniform float uFrame;
uniform float uNight;
uniform vec3 uGlowCol;
uniform float uSheen;        // iridescence (raven, serpent)
uniform float uFarSight;     // Eagle Far-Sight golden rim-sense in Hunt mode
in vec3 vRel;
in vec3 vNormal;
in vec3 vColor;
in vec3 vLocal;
in vec2 vLight;
in float vFur;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
void main() {
  float dist = length(vRel);
  float farFade = 1.0 - smoothstep(1150.0, 1400.0, dist);
  if (farFade < 0.999 && ign(gl_FragCoord.xy, uFrame) > farFade) discard;
  vec3 view = vRel / dist;
  vec3 n = normalize(vNormal);
  if (dot(n, view) > 0.0) n = -n;
  vec3 wp = uCamPos + vRel;
  vec3 albedo = vColor;
  // Fur grain up close.
  float near = 1.0 - smoothstep(8.0, 40.0, dist);
  if (near > 0.0) {
    float g = gnoise(vLocal.xy * 3.0 + vLocal.z * 1.7) * 0.5 + gnoise(vLocal.zy * 7.0) * 0.3;
    albedo *= 1.0 + g * 0.22 * near * (0.4 + min(vFur, 1.0) * 0.6);
  }
  float shadow = vLight.x * (uSunReach.w > 0.001 ? keyShadow(wp, n, 0.09, ign(gl_FragCoord.xy, uFrame) * TAU) : birdMark(wp));
  // Wet pelts darken and catch soft sky specular in rain.
  albedo *= mix(1.0, 0.68, uWet);
  float rough = vLight.y < 0.0 ? clamp(-vLight.y, 0.08, 0.45) : mix(0.78, 0.28, uWet);
  // The ground close under a belly is half the world: less sky reaches it.
  ${LIT_AT('wp')}vec3 col = litPBR(albedo, n, view, wp.y, shadow, 0.72 + 0.28 * smoothstep(-0.8, 0.5, n.y), rough, 0.0);
  col += albedo * vec3(0.62, 0.58, 0.32) * sunLight(wp.y) * max(0.4 - n.y * 0.6, 0.0) * max(uSunDir.y, 0.0) * 0.07;
  vec3 sun = sunLight(wp.y) * shadow;
  // Soft light through fur and feathers at the rim, brighter against the sun so wildlife separates cleanly from terrain.
  float rim = pow(1.0 - max(-dot(view, n), 0.0), 2.7);
  if (vFur > 2.5) {
    // Ash-Ember Ground Rival: charred volcanic charcoal pelt with a razor-thin smoldering ember rim.
    float edge = pow(1.0 - max(-dot(view, n), 0.0), 4.2);
    col += vec3(1.0, 0.24, 0.05) * edge * (0.7 + 0.3 * sin(uTime * 4.5 + vLocal.z)) * 0.16;
  } else if (vFur > 1.5) {
    // The Follower: true pitch-black obsidian silhouette with only a whisper of dark indigo-violet at the razor edge.
    float edge = pow(1.0 - max(-dot(view, n), 0.0), 4.8);
    col += vec3(0.32, 0.14, 0.68) * edge * (0.035 + 0.06 * uNight);
  } else {
    col += rim * (sun * (0.045 + pow(max(dot(view, uSunDir), 0.0), 2.0) * 0.14) + skyLight(vec3(0.0, 1.0, 0.0)) * 0.085) * (0.35 + albedo);
  }
  if (uFarSight > 0.01 && dist > 18.0 && dist < 340.0) {
    float farFade = smoothstep(18.0, 48.0, dist) * (1.0 - smoothstep(260.0, 340.0, dist));
    col += vec3(1.0, 0.80, 0.34) * (0.18 + rim * 1.65) * uFarSight * farFade * (0.55 + 0.45 * uNight);
  }
  // Oil-slick sheen on raven feathers and serpent scales.
  if (vLight.y < 0.0) {
    float rough = -vLight.y;
    float spec = max(dot(n, normalize(uSunDir - view)), 0.0);
    float wet = .022 + .40 * rim;
    col += skyLight(reflect(view,n)) * wet + sun * pow(spec, 2.0 / (rough*rough + .003)) * .22;
  } else if (uSheen > 0.0) {
    float f = 1.0 - max(-dot(view, n), 0.0);
    vec3 film = 0.5 + 0.5 * cos(TAU * (f * 1.6 + vec3(0.0, 0.33, 0.67) + vLocal.z * 0.05));
    vec3 h = normalize(uSunDir - view);
    float spec = pow(max(dot(n, h), 0.0), 40.0);
    col += film * (sun * spec * 0.6 + skyLight(n) * f * f * 0.12) * uSheen;
  }
  // Eyes catch the light, and at dusk (or on supernatural forms) they shine unmistakably.
  float glow = vLight.y;
  if (glow > 0.0) {
    vec3 h = normalize(uSunDir - view);
    col += vec3(1.0) * pow(max(dot(n, h), 0.0), 60.0) * sunLight(wp.y) * 0.4 * shadow;
    vec3 eyeTint = glow > 1.5 ? vColor : uGlowCol;
    col += eyeTint * glow * (glow > 1.5 ? 1.2 : (0.06 + 0.65 * uNight + 0.12 * (1.0 - shadow)));
  }
  col += albedo * vec3(0.020, 0.036, 0.064) * uNight * (1.0 + rim * 4.0);
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;

// The same coat and moving body below the surface, under the reef's shared light.
export const SWIMMER_FS = `
${COMMON}
${WATER_LIGHT}
uniform vec3 uGlowCol;
uniform float uSheen;
in vec3 vRel;
in vec3 vNormal;
in vec3 vColor;
in vec2 vLight;
layout(location=0) out vec4 oColor;
layout(location=1) out float oDist;
void main() {
  vec3 p = uCamPos + vRel;
  if (p.y > 0.0) discard;
  float d = length(vRel);
  vec3 eye = -vRel / max(d, 0.001);
  vec3 n = normalize(vNormal);
  if (dot(n, eye) < 0.0) n = -n;
  vec3 col = waterLight(vColor, n, p, 0.0);
  float day = uWaterKey.w * (1.0 - uNight * 0.85) * exp(min(0.0, p.y) * 0.026);
  float rim = pow(1.0 - max(dot(n, eye), 0.0), 3.0);
  vec3 halfVec = normalize(eye + uWaterKey.xyz);
  float glint = pow(max(dot(n, halfVec), 0.0), 46.0);
  if (vLight.y < 0.0) {
    float rough = -vLight.y;
    float highlight = max(dot(n, halfVec), 0.0);
    float skyWindow = smoothstep(-.25, .76, reflect(-eye,n).y);
    float spec = .13 * pow(highlight, 20.) + .25 * pow(highlight, 2./(pow(rough,4.) + .005));
    col += day * (vec3(.24,.56,.69) * skyWindow * (.018 + .34 * rim) + vec3(1.12,1.25,1.18) * spec);
  } else {
    col += vec3(0.46, 0.77, 0.83) * uSheen * (glint * day * 0.37 + rim * 0.065);
    col += uGlowCol * vLight.y * (0.15 + (1.0 - day) * 0.42);
  }
  oColor = vec4(col, 1.0);
  oDist = d;
}`;

// Shadows draped on the land: a dark contact patch under the body and a long soft shape cast
// away from the sun. One grid per creature, its vertices set down on the terrain.
export const SHADOW_VS = `
${SHARED}
${PROJECT_GLSL}
uniform float uPixelAngle;
uniform float uLodMin;
layout(location = 0) in vec2 aGrid;      // -1..1
layout(location = 1) in vec4 s0;         // x, z, heading, length (m)
layout(location = 2) in vec4 s1;         // width, height of body, strength, grounded y (or 1e5)
out vec2 vUv;
out vec2 vCast;
out float vStrength;
void main() {
  vec3 key = uSunDir.y > -0.04 ? uSunDir : uMoonDir;
  float heading = s0.z;
  vec2 fwd = vec2(sin(heading), -cos(heading));
  vec2 right = vec2(cos(heading), sin(heading));
  float len = s0.w, wid = s1.x, tall = s1.y;
  vec2 c = s0.xy;
  float groundY = s1.w < 1e4 ? s1.w : terrainAt(c, finestLod(c)).x;
  float dist = distance(vec3(c.x, groundY, c.y), uCamPos);
  float grow = clamp(uLodMin * uPixelAngle * dist / len, 1.0, 2.0);
  len *= grow; wid *= grow; tall *= grow;
  // The cast shadow runs away from the light, longer when the light is low.
  float elev = max(key.y, 0.12);
  vec2 away = -normalize(key.xz + vec2(1e-4, 0.0));
  float reach = min(tall / elev, tall * 6.0) * step(-0.04, key.y + 0.08);
  // A box that covers body and cast shadow: along 'away', from -r0 to reach + r0.
  float strength = s1.z;
  if (s1.w < 1e4) {
    // Off the ground: the whole shadow slides away from the light and fades with height.
    float height = max(s1.w - terrainAt(c, finestLod(c)).x, 0.0);
    c += away * min(height / elev, 300.0);
    strength *= 1.0 - smoothstep(4.0, 70.0, height);
    len *= 1.0 + height * 0.02; wid *= 1.0 + height * 0.02;
  }
  float r0 = max(len, wid) * 0.6;
  vec2 across = vec2(-away.y, away.x);
  vec2 wp = c + away * mix(-r0, reach + r0, aGrid.x * 0.5 + 0.5) + across * aGrid.y * r0;
  float lod = finestLod(wp);
  float h = terrainAt(wp, lod).x;
  float under = s1.w < 1e4 ? s1.w : h;
  vec3 world = vec3(wp.x, max(h, -0.05) + 0.03, wp.y);
  // Body space of the creature, for the contact patch.
  vec2 d = wp - c;
  vUv = vec2(dot(d, right) / (wid * 0.5), dot(d, fwd) / (len * 0.5));
  // Cast space: distance along the shadow and across it, in body widths.
  float a = dot(d, away);
  vCast = vec2(a / max(reach, 0.01), dot(d, across) / (mix(wid, len, abs(dot(away, fwd))) * 0.5));
  float lit = horizonLight(under + tall, max(under, 0.0), shadeAt(c).r) * cloudShadow(vec3(c.x, under + tall, c.y));
  vStrength = strength * (h < -0.1 ? 0.0 : 1.0);
  vCast.x = vCast.x;
  gl_Position = project(world - uCamPos);
  // Pull toward the camera a little so the drape never sinks into the ground it lies on.
  gl_Position.z -= 0.0006 * gl_Position.w;
  vUv.x = vUv.x;
  vCast = vec2(vCast.x, vCast.y);
  vStrength *= 1.0;
  // lit is how much sun reaches here: no sun, no cast shadow. Where the sun maps draw the
  // body's own shadow, only the contact patch is kept.
  float mapped = smoothstep(0.0, 0.25, uSunReach.w) * (1.0 - smoothstep(110.0, 175.0, distance(vec3(c.x, under, c.y), uCamPos)));
  vCastLit = lit * (1.0 - mapped);
}`.replace('out float vStrength;', 'out float vStrength;\nout float vCastLit;');

export const SHADOW_FS = `
in vec2 vUv;
in vec2 vCast;
in float vStrength;
in float vCastLit;
layout(location = 0) out vec4 oColor;
void main() {
  float contact = 1.0 - smoothstep(0.35, 1.05, length(vUv * vec2(0.9, 1.0)));
  float along = vCast.x;
  float castK = (1.0 - smoothstep(0.55, 1.15, abs(vCast.y) / (0.6 + 0.4 * clamp(1.0 - along, 0.0, 1.0)))) * smoothstep(-0.25, 0.1, along) * (1.0 - smoothstep(0.75, 1.15, along));
  float k = max(contact * 0.62, castK * 0.48 * vCastLit) * vStrength;
  if (k < 0.004) discard;
  oColor = vec4(vec3(1.0 - k), 1.0);
}`;
