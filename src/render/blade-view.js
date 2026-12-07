// All that is seen of the blade (src/spell/sandbox.js) that is not rock: held time's shade on
// the picture, the point of the blade and the line dragged behind it, the mark of the cut a
// stroke would make, the cuts that wait burning on the land, and a cut as it breaks: the
// frame of ink, the flash along it, the heat left in it, the ring going out over the ground.
//
// None of it is a shape of its own. Every point the eye already sees is asked where it lies
// by the cut, and what the land itself would be asked once the cut is cast (SHAPES_GLSL): so a
// mark lies on the ground, the trees and the cliffs as they are drawn, and cannot say one thing
// while the cut does another. What stands up out of a cut (the fire of one that waits, the light
// and the dust of one that breaks) is a wall on its line, met by each look from the eye: seen
// as tall from beside the cut as from above it.
//
// It is drawn in two layers. What lies on the land and stays there (the shade, the mark, the
// waiting cuts, heat and ring) is drawn before the picture is steadied and is steadied with it.
// What lasts an instant or follows the hand (the frame of ink, the flash, the slash that draws a
// waiting cut, the point of the blade) is drawn after, or the steadying would smear it away.
import { program, fullscreen } from '../gl/gl.js';
import { SHAPES_GLSL, rowsOf, firstDraw } from '../world/edits.js';
import { CLEAVE } from '../world/cleave.js';

export const INK = 8;        // how many cuts the frame of ink can show at once
// How long each part of a break is seen for, by the blade's own clock, seconds. The frame of
// ink shows one face for half its time and the other for the rest.
export const SEEN = { ink: 0.09, flash: 0.45, ring: 3.4, heat: 8.5, slash: 0.11, dust: 8.5 };
export const ALONG = 9;      // at how many places along its line a cut says how high the ground stands

const FS = `
${SHAPES_GLSL}
uniform sampler2D uSceneDist;
uniform vec3 uCamPos, uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform float uPixelAngle;
uniform int uMode;               // 0 the mark's light. 1 a cut's lines. 2 a cut breaking. 3 the blade on the picture. 4 the frame of ink. 5 what stands up out of a cut
uniform float uPass;             // within a mode: 0 what is multiplied into the picture, 1 what is laid over it, 2 what is not steadied
uniform float uGround[${ALONG}];  // how high the ground stands along the line, from a to b
uniform vec4 uLine;              // the cut's line: a.xz, b.xz
uniform float uHalf;             // half its floor's width
uniform vec4 uCutA, uCutB;       // the cut as the land keeps one
uniform float uSag;              // parabolic floor drop under the crest, m
uniform vec4 uPart;              // gap, fade, relief, force (for mountain splits)
uniform float uCrack;            // travelling break front speed, m/s
uniform float uMedium;           // 0 land, 1 sea, 2 sky
uniform vec3 uSkyA, uSkyB;       // world-space ray directions for a sky slash
uniform float uDug;              // 1: it is a furrow
uniform vec2 uSpan;              // how far along the line its rock begins and ends
uniform vec4 uHeapA, uHeapB;     // the heap its rock would make
uniform float uWill;             // 1: it will cut. 0: it is refused
uniform float uOut;              // the end the rock leaves by: 1 for b, -1 for a
uniform float uHot;              // 1: it waits, burning
uniform float uAge;              // seconds since it was marked, or since it broke
uniform float uBeat;             // the blade's own clock, s
uniform float uGain;             // one over the exposure the picture is shown at
uniform float uHeld;             // how far time is held, 0 to 1
uniform vec4 uBlade;             // the stroke on the picture, in its heights: where it began, where the point is
uniform float uStroke;           // 1 while a stroke is drawn
uniform float uOnLand;           // 1 while the point lies on land
uniform float uPx;               // one pixel, in heights of the picture
uniform vec4 uLines[${INK}];     // the frame of ink: every cut that is breaking
uniform float uHalves[${INK}];
uniform int uLineCount;
uniform float uFlip;             // and which of its two faces this is
in vec2 vUv;
out vec4 oColor;

float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float wobble(float x) { float i = floor(x), f = fract(x); return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
float toSegment(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  return length(p - a - ab * clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-9), 0.0, 1.0));
}
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float billow(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x), u.y);
}
// Where a look from the eye passes through the wall that stands on a cut's line, so many
// metres to one side of it: how far along the line (x), how high above the ground there (y), how much
// of the wall the look goes through (z) and how far off (w). x is below zero where it does
// not pass through, or passes behind what is seen.
vec4 wall(vec3 rd, float seen, vec2 a, vec2 dir, float len, float side) {
  vec2 n = vec2(-dir.y, dir.x);
  float toward = dot(rd.xz, n);
  if (abs(toward) < 1e-4) return vec4(-1.0);
  float t = (dot(a - uCamPos.xz, n) + side) / toward;
  if (t <= 0.0 || t > seen) return vec4(-1.0);
  vec3 h = uCamPos + rd * t;
  float s = dot(h.xz - a, dir);
  if (s < 0.0 || s > len) return vec4(-1.0);
  float k = s / len * ${(ALONG - 1).toFixed(1)};
  int i = int(min(floor(k), ${(ALONG - 2).toFixed(1)}));
  return vec4(s, h.y - mix(uGround[i], uGround[i + 1], k - float(i)), min(1.0 / abs(toward), 2.5), t);
}

void main() {
  float raw = texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r;
  bool body = raw <= 0.0, sky = raw > 60000.0;       // the traveller's own body; nothing at all
  float dist = abs(raw);
  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  vec3 wp = uCamPos + rd * dist;
  float aspect = uTan.x / uTan.y;
  vec2 at = vec2(vUv.x * aspect, 1.0 - vUv.y);       // this point of the picture, in its heights

  if (uMode == 3) {
    if (uPass < 0.5) {
      // Held time: the edges of the picture go down toward a cold dusk.
      float edge = smoothstep(0.25, 1.0, length((vUv - 0.5) * vec2(aspect, 1.0)) * 1.2);
      oColor = vec4(mix(vec3(1.0), mix(vec3(0.6, 0.72, 0.95), vec3(0.2, 0.3, 0.56), edge), uHeld), 1.0);
      return;
    }
    float lit = 0.0, core = 0.0;
    if (uStroke > 0.5) {
      // The line dragged: thin where it began, full at the point.
      vec2 ab = uBlade.zw - uBlade.xy;
      float k = clamp(dot(at - uBlade.xy, ab) / max(dot(ab, ab), 1e-9), 0.0, 1.0);
      float d = toSegment(at, uBlade.xy, uBlade.zw) / uPx, w = mix(0.5, 1.6, k);
      core = (1.0 - smoothstep(w, w + 1.2, d)) * (0.35 + 0.65 * k);
      lit = exp(-d / (5.0 + 9.0 * k)) * 0.5 * (0.3 + 0.7 * k);
    }
    // The point: a ring with a spark in it, and four short rays.
    vec2 q = (at - uBlade.zw) / uPx;
    float r = length(q);
    float ring = 1.0 - smoothstep(0.7, 1.7, abs(r - 11.0));
    float spark = 1.0 - smoothstep(1.2, 2.6, r);
    float rays = (1.0 - smoothstep(0.6, 1.5, min(abs(q.x), abs(q.y)))) * smoothstep(13.0, 15.0, r) * (1.0 - smoothstep(19.0, 22.0, r));
    float point = max(max(ring, spark), rays);
    vec3 hue = mix(vec3(0.6, 0.68, 0.82), vec3(1.0, 0.9, 0.68), uOnLand);
    float all = max(point * mix(0.55, 1.0, uOnLand), core);
    float amount = (all * 2.4 + lit + exp(-r / 16.0) * 0.35 * uOnLand) * uHeld;
    if (amount <= 0.004) discard;
    oColor = vec4(mix(hue, vec3(1.0), core) * amount * uGain, clamp(all * 0.55 * uHeld, 0.0, 0.7));
    return;
  }

  if (uMode == 4) {
    // The frame of ink: the land one tone and the sky the other, the cuts drawn through both,
    // and a dark line wherever one ridge stands in front of what lies behind it.
    // Two tones and no third: a line is there or it is not, and so is each stroke of hatching.
    ivec2 here = ivec2(gl_FragCoord.xy);
    float east = abs(texelFetch(uSceneDist, here + ivec2(1, 0), 0).r), west = abs(texelFetch(uSceneDist, here - ivec2(1, 0), 0).r);
    float north = abs(texelFetch(uSceneDist, here + ivec2(0, 1), 0).r), south = abs(texelFetch(uSceneDist, here - ivec2(0, 1), 0).r);
    float leap = max(max(abs(east - dist), abs(west - dist)), max(abs(north - dist), abs(south - dist))) / max(min(dist, 60000.0), 1.0);
    float tone = sky || body ? 0.0 : step(leap, 0.022);
    // Ground seen edge-on is hatched, closer the steeper it lies to the eye, so the land keeps
    // its shape with only two tones to show it.
    float steep = sky || body ? 0.0 : smoothstep(0.003, 0.014, leap);
    tone *= 1.0 - step(1.0 - 0.6 * steep, fract((gl_FragCoord.x + gl_FragCoord.y) / 5.0));
    float cut = 0.0;
    if (!sky) {
      for (int i = 0; i < ${INK}; i++) {
        if (i >= uLineCount) break;
        float w = max(uHalves[i] * 0.75, 2.5 * dist * uPixelAngle);
        cut = max(cut, 1.0 - smoothstep(w, w * 1.25 + 0.5, toSegment(wp.xz, uLines[i].xy, uLines[i].zw)));
      }
    }
    tone = mix(tone, body ? 1.0 : 0.0, cut);
    if (uFlip > 0.5) tone = 1.0 - tone;
    oColor = vec4(vec3(tone) * 3.0 * uGain, 1.0);
    return;
  }

  vec2 ab = uLine.zw - uLine.xy;
  float len = max(length(ab), 1e-3);
  vec2 dir = ab / len;

  if (uMode == 5) {
    if (uMedium > 1.5) discard;
    if (uPass < 0.5) {
      // The fire of a cut that waits, as far along it as the slash has drawn it.
      vec4 at = wall(rd, dist, uLine.xy, dir, len, 0.0);
      if (at.x < 0.0 || at.y < -3.0 || at.x / len > uAge / ${SEEN.slash.toFixed(2)}) discard;
      // Taller the farther off, so that a cut across the valley still burns to the eye.
      float tall = (9.0 + 0.8 * uHalf) * (1.0 + at.w / 800.0) * (0.3 + 2.6 * wobble(at.x * 0.13 - uBeat * 2.3) * wobble(at.x * 0.037 + uBeat * 1.1 + 7.0) + 0.6 * exp(-uAge / 0.25));
      float f = clamp(1.0 - max(at.y, 0.0) / tall, 0.0, 1.0);
      float lit = f * f * at.z * smoothstep(0.0, 10.0, min(at.x, len - at.x)) * (0.55 + 0.45 * billow(vec2(at.x * 0.09, at.y * 0.16 - uBeat * 5.0)));
      if (lit <= 0.004) discard;
      vec3 waitCol = uMedium > 0.5 && uMedium < 1.5
        ? mix(vec3(0.08, 0.72, 0.92), vec3(0.82, 0.98, 1.0), f * f)
        : mix(vec3(1.0, 0.16, 0.02), vec3(1.0, 0.8, 0.42), f * f);
      oColor = vec4(waitCol * lit * 1.5 * uGain, 0.0);
      return;
    }
    if (uPass > 1.5) {
      // The light of a cut as it breaks: races along the line behind the travelling crack front,
      // crisp and golden-white rather than an enduring white wall.
      vec4 at = wall(rd, dist, uLine.xy, dir, len, 0.0);
      if (at.x < 0.0 || at.y < -120.0) discard;
      float crack = max(uCrack, len / 0.18);
      float travel = uAge - at.x / crack;
      if (travel < 0.0) discard;
      float scale = 0.78 + 0.32 * uPart.w;
      float tall = min(46.0 + uPart.z * 0.28 + 680.0 * travel, 320.0) * scale * (0.45 + 1.0 * wobble(at.x * 0.038 + 3.0));
      float rays = 0.45 + wobble(at.x * 0.55 + 1.7) * wobble(at.x * 0.17 + 4.0) * 1.8;
      float lit = exp(-max(at.y, 0.0) / (tall * 0.38)) * exp(-travel / 0.065) * at.z * rays * smoothstep(0.0, 0.08 * len, min(at.x, len - at.x));
      if (lit <= 0.004) discard;
      vec3 flashCol = uMedium > 0.5 && uMedium < 1.5 ? vec3(0.76, 0.96, 1.0) : vec3(1.0, 0.93, 0.78);
      oColor = vec4(flashCol * lit * 3.4 * scale * uGain, clamp(lit * 0.65, 0.0, 0.85));
      return;
    }
    if (uMedium > 0.5) discard;
    // The dust of it: a curtain rising behind the travelling crack front.
    float relief = max(uPart.z, 40.0);
    float thick = 0.0;
    for (int k = -1; k <= 1; k++) {
      vec4 at = wall(rd, dist, uLine.xy, dir, len, float(k) * max(uHalf, 16.0) * 1.35);
      if (at.x < 0.0 || at.y < -120.0) continue;
      float crack = max(uCrack, len / 0.18);
      float travel = uAge - at.x / crack;
      if (travel <= 0.0) continue;
      float rise = 1.0 - exp(-travel / 1.4);
      float tall = (28.0 + (relief * 0.52 + 2.4 * uHalf) * rise) * (0.6 + 0.8 * wobble(at.x * 0.015 + float(k) * 5.0 + 11.0));
      float high = max(at.y, 0.0) / max(tall, 1.0);
      float puff = billow(vec2(at.x * 0.02 + float(k) * 17.0, at.y * 0.025 - travel * 0.35)) * 0.62 + billow(vec2(at.x * 0.075 - travel * 0.18, at.y * 0.08 - travel * 0.75 + float(k) * 9.0)) * 0.38;
      thick += smoothstep(0.0, 0.34, puff - 0.14 - 0.82 * high) * at.z * smoothstep(0.0, 0.12 * len, min(at.x, len - at.x)) * smoothstep(0.0, 0.35, travel);
    }
    float cover = clamp(thick * 0.42, 0.0, 0.62) * (1.0 - smoothstep(${(SEEN.dust * 0.45).toFixed(2)}, ${SEEN.dust.toFixed(2)}, uAge));
    if (cover <= 0.004) discard;
    oColor = vec4(vec3(0.76, 0.68, 0.56) * 0.68 * uGain * cover, cover);
    return;
  }

  // Sky rend (uMedium == 2): lives in the sky dome rather than on ground pixels. Draws preview arc,
  // crackling waiting tear, sky-break flash, and a lingering parted sonic condensation shear veil!
  if (uMedium > 1.5) {
    if (!sky) discard;
    vec3 na = normalize(uSkyA), nb = normalize(uSkyB);
    vec3 arc = nb - na;
    float arcLen2 = max(dot(arc, arc), 1e-6);
    float tArc = clamp(dot(rd - na, arc) / arcLen2, 0.0, 1.0);
    vec3 closest = normalize(mix(na, nb, tArc));
    float ang = acos(clamp(dot(rd, closest), -1.0, 1.0));
    vec3 sideDir = normalize(cross(na, nb) + vec3(0.0, 1e-5, 0.0));
    float sideSign = dot(rd, sideDir) >= 0.0 ? 1.0 : -1.0;
    float pxAng = max(uPixelAngle * 1.4, 0.0012);
    float tip = sin(tArc * 3.14159265);
    float ends = smoothstep(0.0, 0.14, tip);
    if (uMode == 2) {
      if (uPass < 0.5) discard;
      if (uPass > 1.5) {
        // Sky-break lightning flash racing along the arc.
        float travel = uAge - tArc * 0.16;
        if (travel < 0.0) discard;
        float fl = exp(-travel / 0.085);
        float w = pxAng * (3.0 + 14.0 * fl) * (0.8 + 0.3 * uPart.w) * (0.25 + 0.75 * tip);
        float qa = ang / max(w, 0.0018);
        float core = exp(-qa * qa) * fl * ends;
        if (core <= 0.004) discard;
        oColor = vec4(vec3(0.88, 0.96, 1.0) * core * 7.0 * uGain, clamp(core * 0.85, 0.0, 0.9));
        return;
      }
      // Atmospheric shear veil: razor-tapered condensation line with wispy windswept cirrus tendrils.
      float widen = (0.003 + 0.018 * (1.0 - exp(-uAge * 0.9))) * (0.72 + 0.35 * uPart.w);
      float wTip = widen * pow(max(tip, 0.001), 0.85);
      float drift = uAge * 0.014;
      float f1 = billow(vec2(tArc * 22.0 - uAge * 0.45, ang * 85.0 - drift * 12.0));
      float f2 = billow(vec2(tArc * 58.0 + uAge * 0.8, ang * 190.0 + sideSign * 7.3));
      float wisps = smoothstep(0.18, 0.86, f1 * 0.62 + f2 * 0.38);
      float qc = ang / max(wTip * 0.34, 0.0014);
      float qp = ang / max(wTip * 1.35, 0.003);
      float core = exp(-qc * qc) * ends * (0.35 + 0.65 * exp(-uAge * 0.45));
      float plume = exp(-qp * qp) * wisps * ends;
      float fade = (1.0 - smoothstep(2.2, ${SEEN.heat.toFixed(1)}, uAge)) * smoothstep(0.0, 0.12, uAge);
      float veil = clamp((core * 0.52 + plume * 0.58) * fade, 0.0, 0.44);
      if (veil <= 0.004) discard;
      vec3 skyTint = mix(vec3(0.84, 0.93, 1.0), vec3(1.0, 0.96, 0.90), clamp(core * 0.9, 0.0, 1.0));
      oColor = vec4(skyTint * veil * 1.3 * uGain, veil * 0.52);
      return;
    }
    if (uHot > 0.5) {
      float run = uAge / ${SEEN.slash.toFixed(2)};
      float drawn = step(tArc, run);
      float w = pxAng * 2.8;
      float seam = (1.0 - smoothstep(w * 0.5, w * 1.8, ang)) * ends;
      float halo = exp(-ang / (pxAng * 12.0)) * ends;
      vec3 hue = mix(vec3(0.55, 0.85, 1.0), vec3(1.0, 0.99, 0.96), seam);
      if (uPass > 1.5) {
        float front = exp(-abs(tArc - run) * 14.0) * step(run, 1.4);
        float lit = front * (seam * 9.0 + halo * 2.2);
        if (lit <= 0.004) discard;
        oColor = vec4(hue * lit * uGain, clamp(seam * front, 0.0, 0.8));
        return;
      }
      float lit = (seam * (2.6 + 5.0 * exp(-uAge / 0.28)) + halo * 0.65) * drawn;
      if (lit <= 0.004) discard;
      oColor = vec4(hue * lit * uGain, clamp(seam * 0.65 * drawn, 0.0, 0.8));
      return;
    }
    // Sky stroke preview mark: twin luminous silver-blue shear rails along the sky arc.
    float bandW = pxAng * (14.0 + 10.0 * uPart.w);
    float rail = (1.0 - smoothstep(pxAng * 0.7, pxAng * 2.1, abs(ang - bandW))) * ends;
    float fill = (1.0 - smoothstep(bandW * 0.4, bandW * 1.15, ang)) * ends;
    float breath = 0.92 + 0.08 * sin(uBeat * 4.0);
    vec3 skyHue = mix(vec3(0.66, 0.88, 1.0), vec3(0.95, 0.98, 1.0), clamp((uPart.w - 0.7) * 0.8, 0.0, 1.0));
    if (uMode == 0) {
      float lit = fill * 0.85 * breath * uWill;
      if (lit <= 0.004) discard;
      oColor = vec4(skyHue * lit, 0.0);
      return;
    }
    float lit = (rail * 2.2 + fill * 0.35) * breath * uWill;
    if (lit <= 0.004) discard;
    oColor = vec4(skyHue * lit * uGain, clamp(lit * 0.45, 0.0, 0.65));
    return;
  }

  if (sky || body) discard;
  vec2 q = wp.xz - uLine.xy;
  float s = dot(q, dir), d = dot(q, vec2(-dir.y, dir.x));
  float w = max(1.6, 1.5 * dist * uPixelAngle);     // never thinner than the eye can hold
  float within = step(0.0, s) * step(s, len);
  float past = max(max(-s, s - len), 0.0);

  if (uMode == 2) {
    if (uPass < 0.5) {
      // The shock ring going out over the ground from the whole length of the cut at SHOCK.speed (600 m/s).
      float reach = uAge * 600.0, r = length(vec2(past, d)) - reach;
      float ring = smoothstep(-(48.0 + 180.0 * uAge), 0.0, r) * (1.0 - smoothstep(0.0, 12.0 + 34.0 * uAge, r)) * exp(-uAge * 0.95);
      if (ring <= 0.004) discard;
      oColor = vec4(vec3(1.0, 0.92, 0.76) * ring * (2.2 + 0.7 * uPart.w), 0.0);
      return;
    }
    if (uPass > 1.5) {
      // The flash races down the split behind the crack front, widest and whitest right at the front.
      float crack = max(uCrack, len / 0.18);
      float travel = uAge - clamp(s, 0.0, len) / crack;
      if (travel < 0.0) discard;
      float flash = exp(-travel / 0.065);
      float broad = max(uHalf * (0.45 + 1.15 * flash), 3.0 * dist * uPixelAngle);
      float streak = (1.0 - smoothstep(broad * 0.35, broad, abs(d))) * (1.0 - smoothstep(0.0, broad, past)) * flash;
      if (streak <= 0.004) discard;
      vec3 sCol = uMedium > 0.5 && uMedium < 1.5 ? vec3(0.76, 0.97, 1.0) : vec3(1.0, 0.94, 0.84);
      oColor = vec4(sCol * streak * 10.0 * (0.78 + 0.3 * uPart.w) * uGain, clamp(streak * 0.8, 0.0, 0.85));
      return;
    }
    if (uMedium > 0.5) discard;
    // The heat left in it: how far down the cut this ground lies, 0 at its lip and 1 on its floor.
    float down;
    if (uDug > 0.5) {
      float deep = uCutB.x - past * uCutB.w;
      down = deep <= 0.0 ? 0.0 : clamp((uHalf + deep / uCutB.w - abs(d)) * uCutB.w / uCutB.x, 0.0, 1.0);
    } else {
      float out_ = past + max(abs(d) - uHalf, 0.0);
      float tAlong = clamp(s / len, 0.0, 1.0);
      float surface = mix(uCutB.x, uCutB.y, tAlong) - uSag * 4.0 * tAlong * (1.0 - tAlong) + out_ * uCutB.w;
      down = (1.0 - smoothstep(1.5, 10.0, abs(wp.y - surface))) * step(uSpan.x, s) * step(s, uSpan.y) * clamp(1.0 - out_ * uCutB.w / 110.0, 0.0, 1.0);
    }
    // The floor glows and cools; the walls are left burnt.
    float cool = exp(-uAge / 1.5), last = 1.0 - smoothstep(${(SEEN.heat * 0.5).toFixed(2)}, ${SEEN.heat.toFixed(2)}, uAge);
    float ember = down * down * down * (0.12 + 2.6 * cool) * last * (0.7 + 0.3 * wobble(s * 0.09 + uBeat * 3.0) * wobble(d * 0.4 + 5.0) * 2.0);
    float burnt = smoothstep(0.0, 0.5, down) * 0.32 * last;
    if (burnt <= 0.004) discard;
    oColor = vec4(mix(vec3(0.85, 0.07, 0.01), vec3(1.0, 0.62, 0.22), clamp(down * cool * 1.3, 0.0, 1.0)) * ember * uGain, burnt);
    return;
  }

  if (uHot > 0.5) {
    // A cut that waits: a white seam down its middle and fire to either side, drawn by a slash
    // that runs its length in the instant it is marked.
    float run = uAge / ${SEEN.slash.toFixed(2)}, along = s / len;
    float drawn = step(along, run);
    float seam = (1.0 - smoothstep(w * 0.6, w * 1.7, abs(d))) * (1.0 - smoothstep(0.0, w * 2.0, past));
    float fire = exp(-abs(d) / max(uHalf * 0.8, w * 2.5)) * (1.0 - smoothstep(0.0, uHalf, past));
    vec3 hue = uMedium > 0.5 && uMedium < 1.5
      ? mix(vec3(0.10, 0.78, 0.96), vec3(0.88, 0.99, 1.0), seam)
      : mix(vec3(1.0, 0.42, 0.1), vec3(1.0, 0.94, 0.82), seam);
    if (uPass > 1.5) {
      float front = exp(-abs(along - run) * len / 50.0) * step(run, 1.4);
      float lit = front * (seam * 10.0 + fire * 2.0);
      if (lit <= 0.003) discard;
      oColor = vec4(hue * lit * uGain, clamp(seam * front, 0.0, 0.8));
      return;
    }
    float flicker = 0.62 + 0.38 * wobble(s * 0.06 - uBeat * 6.0);
    float lit = (seam * (2.4 + 6.0 * exp(-uAge / 0.3)) + fire * 0.85 * flicker) * drawn;
    if (lit <= 0.003) discard;
    oColor = vec4(hue * lit * uGain, clamp(seam * 0.7 * drawn, 0.0, 0.8));
    return;
  }

  // The mark of a stroke still being drawn. The line itself: its two sides (at full width) and ends.
  float fw = w * (0.85 + 0.45 * uPart.w);
  float side = (1.0 - smoothstep(0.5 * fw, fw, abs(abs(d) - uHalf))) * within;
  float end = (1.0 - smoothstep(0.5 * fw, fw, min(abs(s), abs(s - len)))) * step(abs(d), uHalf);
  float line = max(side, end);
  // The rock that would go, the flanks that would part, and where the fans would lie.
  if (uMedium > 0.5 && uMedium < 1.5) {
    // Sea parting mark: glowing cyan-aqua trench with outward-parting ripples.
    float band = (1.0 - smoothstep(uHalf * 0.72, uHalf * 1.15, abs(d))) * within * uWill;
    float rip = fract((abs(d) - uBeat * 34.0) / 22.0);
    float chev = smoothstep(0.72, 0.82, rip) * (1.0 - smoothstep(0.90, 0.98, rip)) * band;
    float breath = 0.92 + 0.08 * sin(uBeat * 4.0);
    vec3 seaHue = mix(vec3(0.22, 0.85, 0.98), vec3(0.75, 0.98, 1.0), clamp((uPart.w - 0.7) * 0.8, 0.0, 1.0));
    if (uMode == 0) {
      float lit = (band * 1.1 + chev * 2.2) * breath;
      if (lit <= 0.003) discard;
      oColor = vec4(seaHue * lit, 0.0);
      return;
    }
    float lit = line * (2.1 + 0.5 * uPart.w) * breath;
    if (lit <= 0.003) discard;
    oColor = vec4(seaHue * lit * uGain, clamp(lit * 0.45, 0.0, 0.65));
    return;
  }
  float take = uWill * (uDug > 0.5 ? furrowTake(wp.xz, 1.0, uCutA, uCutB) : cleftTake(wp.xz, 1.0, wp.y, uCutA, uCutB, uSag));
  float rock = smoothstep(0.0, 3.0, take);
  float partGlow = 0.0;
  if (uPart.x > 0.5 && uWill > 0.5) {
    float pReach = uPart.x + uPart.y;
    partGlow = (1.0 - smoothstep(uPart.x, pReach, abs(d))) * within * 0.45;
  }
  float along = fract((s * uOut + abs(d) * 0.9 - uBeat * 30.0) / 44.0);
  float arrow = smoothstep(0.78, 0.84, along) * (1.0 - smoothstep(0.92, 0.98, along)) * within * step(abs(d), uHalf - w) * uWill * (1.0 - uDug);
  float lain = uWill * heapGive(wp.xz, 1.0, uHeapA, uHeapB) / max(uHeapB.z, 1e-3);
  float fan = smoothstep(0.01, 0.05, lain);
  float rim = fan * (1.0 - smoothstep(0.05, 0.14, lain));
  float breath = 0.92 + 0.08 * sin(uBeat * 4.0);
  vec3 hue = mix(vec3(0.62, 0.64, 0.7), mix(vec3(1.0, 0.82, 0.5), vec3(1.0, 0.56, 0.28), clamp((uPart.w - 0.8) * 0.9, 0.0, 1.0)), uWill);
  if (uMode == 0) {
    float lit = (rock * (1.4 + 0.4 * uPart.w) + partGlow + arrow * 2.4 + fan * (0.7 + 1.5 * lain)) * breath;
    if (lit <= 0.003) discard;
    oColor = vec4(hue * lit, 0.0);
    return;
  }
  float lit = mix(line * 0.55, (line * (2.0 + 0.6 * uPart.w) + rim * 0.9) * breath, uWill);
  if (lit <= 0.003) discard;
  // A little of what lies under a line is covered, so that it shows on snow and bright sand too.
  oColor = vec4(hue * lit * uGain, clamp(lit * 0.4, 0.0, 0.6));
}`;

// A cut that lights nothing: every part of the shader run once, before any stroke is drawn.
const FAR = [1e7, 1e7, 1e7 + 1, 1e7];
const NOTHING = { uLine: FAR, uWill: 0, uHalf: 1, uCutA: [0, 0, 1, 0], uCutB: [1e7, 1e7, 1, 1], uSag: 0, uPart: [0, 0, 40, 1], uCrack: 2400, uMedium: 0, uSkyA: [0, 1, 0], uSkyB: [0, 1, 0.01], uDug: 0, uSpan: [0, 0], uHeapA: [0, 0, 1, 0], uHeapB: [1, 1, 0, 0], uOut: 1, uGround: new Float32Array(ALONG) };
const WARM = {
  clock: 0, held: 0.001, cursor: [0.5, 0.5], from: [0.5, 0.5], stroking: true, onLand: false,
  mark: NOTHING, scars: [{ cut: NOTHING, age: 0 }], broken: [{ cut: NOTHING, age: 0 }], ink: { lines: [FAR], halves: [1], flip: 0 },
};

// The places along a line, [x, z] each, at which a cut says how high the ground stands.
export const alongOf = (from, to) => Array.from({ length: ALONG }, (_, k) => [from[0] + (to[0] - from[0]) * k / (ALONG - 1), from[1] + (to[1] - from[1]) * k / (ALONG - 1)]);

// What the shader is told of a cut: its line as it was fitted, what the planner made of it, and
// how high the ground stands at each of alongOf(line.from, line.to).
export function cutOf(line, plan, ground) {
  const uGround = Float32Array.from(ground);
  if (!plan?.ok) return { ...NOTHING, uLine: [...line.from, ...line.to], uHalf: CLEAVE.half, uGround };
  const [A, B] = rowsOf(plan.cleft), [HA, HB] = rowsOf(plan.heap);
  const part = plan.part;
  return {
    uGround,
    uLine: [...plan.cleft.a, ...plan.cleft.b], uWill: 1, uHalf: plan.cleft.half,
    uCutA: A, uCutB: B, uSag: plan.cleft.sag || 0,
    uPart: [part ? part.gap : 0, part ? part.fade : 0, plan.relief || plan.deepest || 40, plan.force ?? 1],
    uCrack: 2400, uMedium: 0, uDug: plan.dug ? 1 : 0,
    uSpan: [Math.min(...plan.slabs.map((p) => p.s0)), Math.max(...plan.slabs.map((p) => p.s1))], uHeapA: HA, uHeapB: HB, uOut: plan.sign,
  };
}

// Uniform bag for a sea parting mark / waiting scar / break flash.
export function seaCutOf(run, force = 1) {
  const half = Math.min(94, Math.max(46, 44 + 28 * force));
  return {
    ...NOTHING,
    uLine: [...run.from, ...run.to],
    uWill: 1, uHalf: half, uMedium: 1, uCrack: 3200,
    uPart: [0, 0, 28, force],
    uGround: new Float32Array(ALONG),
  };
}

// Uniform bag for a sky rift / clear-sky shear mark, waiting scar, and condensation veil.
export function skyCutOf(run, force = 1) {
  return {
    ...NOTHING,
    uLine: [...run.from, ...run.to],
    uWill: 1, uHalf: Math.min(1480, Math.max(740, 720 + 480 * force)),
    uMedium: 2, uCrack: 6500,
    uSkyA: [...run.rayA], uSkyB: [...run.rayB],
    uPart: [0, 0, 120, force],
    uGround: new Float32Array(ALONG),
  };
}

// read(): what there is to show now, or null for nothing:
//   clock        the blade's own clock, s          held      how far time is held, 0 to 1
//   cursor       where the point is on the picture, [u, v] with v downward; null for no point
//   from         where the stroke began on it      stroking  whether one is being drawn
//   onLand       whether the point lies on land
//   mark         the cut the stroke would make (cutOf), or null
//   scars        cuts that wait: [{ cut, age }]    broken    cuts lately broken: [{ cut, age }]
//   ink          the frame of ink, while it shows: { lines, halves, flip }
export class BladeView {
  constructor(gl, read) {
    this.gl = gl;
    this.program = program(gl, 'blade', null, FS);
    this.read = read;
    this.warm = false;
    this.eye = null;      // the eye the picture was last drawn with, and how wide it was for its height:
    this.aspect = 1;      // a stroke is looked along from here
  }

  // `crisp`: the layer that is not steadied.
  paint(frame, view, distTex, scene, crisp) {
    const { gl } = this;
    // Lines as bright by night as by day would blind: the night's picture is a dark one.
    const gain = (1 - 0.45 * (view.sky.night || 0)) / Math.max(view.sky.exposure * (view.exposureBias ?? 1), 1e-4);
    const aspect = frame.uTan[0] / frame.uTan[1];
    // Sizes on the picture are in the page's own pixels, however finely the picture is drawn.
    const base = { uSceneDist: distTex, uBeat: scene.clock, uGain: gain, uHeld: scene.held, uPx: 1 / Math.max(gl.canvas.clientHeight || gl.drawingBufferHeight, 1) };
    const multiply = () => gl.blendFunc(gl.DST_COLOR, gl.ONE), over = () => gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const pass = (u) => { this.program.use(frame, base, u); fullscreen(gl); };
    gl.enable(gl.BLEND);

    if (!crisp) {
      if (scene.held > 0) {
        gl.blendFunc(gl.DST_COLOR, gl.ZERO);
        pass({ uMode: 3, uPass: 0 });
      }
      if (scene.mark) {
        if (scene.mark.uWill) { multiply(); pass({ ...scene.mark, uMode: 0, uPass: 0, uHot: 0, uAge: 0 }); }
        over();
        pass({ ...scene.mark, uMode: 1, uPass: 1, uHot: 0, uAge: 0 });
      }
      over();
      for (const scar of scene.scars) {
        pass({ ...scar.cut, uMode: 1, uPass: 1, uHot: 1, uAge: scar.age });
        pass({ ...scar.cut, uMode: 5, uPass: 0, uAge: scar.age });
      }
      for (const b of scene.broken) {
        if (b.age < SEEN.ring) { multiply(); pass({ ...b.cut, uMode: 2, uPass: 0, uAge: b.age }); }
        over();
        pass({ ...b.cut, uMode: 2, uPass: 1, uAge: b.age });
        if (b.age < SEEN.dust) pass({ ...b.cut, uMode: 5, uPass: 1, uAge: b.age });
      }
      gl.disable(gl.BLEND);
      return;
    }

    over();
    for (const scar of scene.scars) if (scar.age < SEEN.slash * 1.5) pass({ ...scar.cut, uMode: 1, uPass: 2, uHot: 1, uAge: scar.age });
    for (const b of scene.broken) if (b.age < SEEN.flash) { pass({ ...b.cut, uMode: 2, uPass: 2, uAge: b.age }); pass({ ...b.cut, uMode: 5, uPass: 2, uAge: b.age }); }
    if (scene.ink) {
      const lines = new Float32Array(INK * 4).fill(1e7), halves = new Float32Array(INK).fill(1);
      scene.ink.lines.slice(0, INK).forEach((l, i) => { lines.set(l, i * 4); halves[i] = scene.ink.halves[i]; });
      gl.disable(gl.BLEND);
      pass({ uMode: 4, uPass: 1, uLines: lines, uHalves: halves, uLineCount: Math.min(scene.ink.lines.length, INK), uFlip: scene.ink.flip });
      gl.enable(gl.BLEND);
    }
    if (scene.held > 0 && scene.cursor) {
      over();
      const c = scene.cursor, f = scene.from || c;
      pass({ uMode: 3, uPass: 1, uBlade: [f[0] * aspect, f[1], c[0] * aspect, c[1]], uStroke: scene.stroking ? 1 : 0, uOnLand: scene.onLand ? 1 : 0 });
    }
    gl.disable(gl.BLEND);
  }

  // A veil: drawn over the finished scene and steadied with it.
  draw(frame, view, distTex) {
    this.eye = view.camera;
    this.aspect = frame.uTan[0] / frame.uTan[1];
    // The GPU builds a shader at its first draw. That is done here, as the game opens and on
    // one texel that lights nothing, and not in the frame a stroke is first drawn.
    if (!this.warm) {
      this.warm = true;
      firstDraw(this.gl, () => { this.paint(frame, view, distTex, WARM, false); this.paint(frame, view, distTex, WARM, true); });
    }
    const scene = this.read();
    if (scene) this.paint(frame, view, distTex, scene, false);
  }

  // The other layer, drawn over the picture once it has been steadied.
  overlay() {
    return { draw: (frame, view, distTex) => { const scene = this.read(); if (scene) this.paint(frame, view, distTex, scene, true); } };
  }
}
