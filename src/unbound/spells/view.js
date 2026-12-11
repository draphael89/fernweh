// All that is seen of a cataclysm that is not the land itself: the star coming down and the
// fire it makes, the mouth of the Maw and the light bent round it, the funnel of the Tempest and
// its lightning, the ash a Pyre throws up, the glow of rock still molten in a crater or a crack,
// the front going out over the ground, and the marks that say where a spell would fall.
//
// One veil, one pass. Every point of the picture is asked what of each thing lies along its
// look from the eye: a ball is met as a chord through it, a column as a few steps through its
// cylinder, a streak as the nearest it passes to a line, and what lies on the land is drawn on
// the land the eye already sees (the glow of a crater is the crater's own shape, asked of
// CATACLYSM_GLSL, so it cannot lie anywhere the crater is not). Nothing is drawn, and the
// shader not run, while there is nothing to show.
import { program, fullscreen } from '../../gl/gl.js';
import { CATACLYSM_GLSL, firstDraw } from '../../world/edits.js';

export const MOST = { orbs: 24, beams: 14, pillars: 8, marks: 6, heats: 4 };
export const ORB = { fire: 0, glow: 1, dark: 2, shell: 3 };
export const BEAM = { streak: 0, bolt: 1 };
export const PILLAR = { column: 0, funnel: 1 };
export const MARK = { reticle: 0, warning: 1, front: 2, path: 3 };

const FS = `
${CATACLYSM_GLSL}
uniform sampler2D uSceneDist;
uniform highp sampler3D uCloudBody;
uniform vec3 uCamPos, uCamRight, uCamUp, uCamFwd, uSunDir;
uniform vec2 uTan, uJitter;
uniform float uPixelAngle, uTime, uFrame;
uniform float uGain;             // one over the exposure the picture is shown at
uniform float uDay;              // how brightly smoke and dust are lit, 0 to 1
uniform float uHush;             // the beat before a blow: the picture dimmed, 0 to 1
uniform int uOrbN, uBeamN, uPillarN, uMarkN, uHeatN;
uniform vec4 uOrb[${MOST.orbs}], uOrbHue[${MOST.orbs}], uOrbHow[${MOST.orbs}];
uniform vec4 uBeamA[${MOST.beams}], uBeamB[${MOST.beams}], uBeamHue[${MOST.beams}];
uniform vec4 uPillar[${MOST.pillars}], uPillarHow[${MOST.pillars}], uPillarHue[${MOST.pillars}];
uniform vec4 uMark[${MOST.marks}], uMarkHow[${MOST.marks}], uMarkHue[${MOST.marks}];
uniform vec4 uHeatA[${MOST.heats}], uHeatB[${MOST.heats}], uHeatC[${MOST.heats}], uHeatHow[${MOST.heats}];
in vec2 vUv;
out vec4 oColor;

vec3 add = vec3(0.0);            // light laid over the picture
float keep = 1.0;                // how much of the picture is still seen through it
void over(vec3 lit, float a) { add = add * (1.0 - a) + lit; keep *= 1.0 - a; }

float hash1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float wob(float x) { float i = floor(x), f = fract(x); return mix(hash1(i), hash1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float billow(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec3 fireHue(float k) { return mix(mix(vec3(0.75, 0.06, 0.01), vec3(1.0, 0.42, 0.06), smoothstep(0.0, 0.5, k)), vec3(1.0, 0.9, 0.62), smoothstep(0.45, 1.0, k)); }
// A billow, 0 to 1 about a half: the broad bodies of the cloud volume with its finer ones on them.
float puff(vec3 p) {
  vec4 t = textureLod(uCloudBody, p, 0.0);
  return clamp(0.5 + (t.r - 0.64) * 2.1 + (t.g - 0.5) * 0.6 + (t.b - 0.5) * 0.3, 0.0, 1.0);
}
float cloud(vec3 p) { return puff(p); }
// What burns at a heat: nothing, then dull red in the creases, then orange, then white.
vec3 burning(float T) { return fireHue(clamp(T * 0.75, 0.0, 1.0)) * smoothstep(0.1, 0.45, T) * (0.6 + T * T * 5.0); }
// Where a look from o along d (both level) is inside a round of radius rad: its two distances, or none.
bool tube(vec2 o, vec2 d, float rad, out float t0, out float t1) {
  float a = dot(d, d), b = dot(o, d), c = dot(o, o) - rad * rad, disc = b * b - a * c;
  if (disc <= 0.0 || a < 1e-6) return false;
  float root = sqrt(disc);
  t0 = (-b - root) / a;
  t1 = (-b + root) / a;
  return true;
}

void main() {
  float raw = texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r;
  bool body = raw <= 0.0, sky = raw > 60000.0;
  float dist = sky ? 1e6 : abs(raw);
  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  vec3 ro = uCamPos, wp = ro + rd * dist;
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uFrame * 5.588, vec2(0.06711056, 0.00583715))));
  vec3 sunFlat = normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + vec3(1e-4, 0.0, 0.0));

  if (uHush > 0.0) over(vec3(0.01, 0.008, 0.018) * uGain * uHush, 1.0 - pow(0.09, uHush));

  // ---- what lies on the land
  if (!sky && !body) {
    float px = dist * uPixelAngle;
    for (int i = 0; i < ${MOST.heats}; i++) {
      if (i >= uHeatN) break;
      vec4 A = uHeatA[i], B = uHeatB[i], C = uHeatC[i], how = uHeatHow[i];   // how: kind, glow, how far out it shows, its own
      vec2 mid = how.x > 8.5 ? 0.5 * (A.xy + A.zw) : A.xy;
      float d = length(wp.xz - mid);
      if (d > how.z || how.y <= 0.003) continue;
      float hot = 0.0;
      vec3 cold = vec3(0.85, 0.07, 0.01), warm = vec3(1.0, 0.66, 0.24);
      if (how.x < 5.5) {
        vec3 s = impactShift(wp.xz, 1.0, A, B, C);
        float down = clamp(-s.x / max(A.w, 1.0), 0.0, 1.2);
        hot = smoothstep(0.5, 0.95, down) + 0.5 * smoothstep(0.3, 0.9, s.z) * step(A.z * 1.02, d) * how.w;
      } else if (how.x < 6.5) {
        vec3 s = sunderShift(wp.xz, 1.0, A, B);
        hot = smoothstep(0.06, 0.5, max(-s.x, 0.0) / max(A.w, 1.0));
      } else if (how.x < 7.5) {
        vec3 s = mawShift(wp.xz, 1.0, A, B);
        float down = clamp(-s.x / max(A.w, 1.0), 0.0, 1.0);
        float groove = 0.5 + 0.5 * sin(B.w * atan(wp.z - A.y, wp.x - A.x) + B.z * log(max(d / max(A.z, 1.0), 0.04)) + B.y);
        hot = (0.25 + 0.75 * groove * groove) * max(down * down, 0.6 * s.z * step(A.z, d));
        cold = vec3(0.32, 0.08, 0.9);
        warm = vec3(0.82, 0.66, 1.0);
      } else if (how.x < 8.5) {
        // Fire in the throat, and running out over the low side of its lip and down the gullies.
        float q = d / max(A.z, 1.0), th = atan(wp.z - A.y, wp.x - A.x);
        float throat = 1.0 - smoothstep(B.x * 0.75, B.x * 1.15, q);
        float low = max(cos(th - B.y), 0.0);
        float g = sin(B.z * th + B.y + 0.9 * sin(q * 7.0 + B.y * 2.0));
        float stream = smoothstep(0.55, 0.95, low * low) * (0.4 + 0.6 * smoothstep(-0.2, -0.75, g));
        float gully = smoothstep(-0.55, -0.95, g) * 0.55;
        hot = max(throat, max(stream, gully) * (1.0 - smoothstep(how.w * 0.55, how.w, q)) * step(B.x * 0.9, q));
      }
      float crust = billow(wp.xz * 0.09 + uTime * 0.05) * billow(wp.xz * 0.023 - uTime * 0.03);
      hot *= mix(1.0, 0.3 + 2.4 * crust, 1.0 - how.y * 0.7) * how.y;
      if (hot <= 0.004) continue;
      over(mix(cold, warm, clamp(hot * 0.8, 0.0, 1.0)) * hot * 3.2 * uGain, clamp(hot * 0.75, 0.0, 0.85));
    }
    for (int i = 0; i < ${MOST.marks}; i++) {
      if (i >= uMarkN) break;
      vec4 m = uMark[i], how = uMarkHow[i];
      vec3 hue = uMarkHue[i].rgb;
      float power = uMarkHue[i].a, R = m.z;
      vec2 v = wp.xz - m.xy;
      float d = length(v), w = max(R * 0.011, 1.7 * px), th = atan(v.y, v.x);
      if (m.w < 0.5) {
        // Where it would fall. how: how much is gathered, a clock, 1 if it may not be cast there, how many spokes
        if (d > R * 1.2) continue;
        float ring = 1.0 - smoothstep(w, w * 2.0, abs(d - R));
        float ticks = (1.0 - smoothstep(w, w * 2.0, abs(d - R * 1.08))) * step(0.7, fract(th * 16.0 / TURN + how.y * 0.2));
        float got = R * how.x;
        float gathered = (1.0 - smoothstep(w, w * 2.5, abs(d - got))) * 1.3;
        float fill = (1.0 - smoothstep(got - w, got, d)) * (0.1 + 0.08 * sin(d * 0.2 - how.y * 6.0));
        float spokes = how.w > 0.5 ? (1.0 - smoothstep(0.6 * w, 1.6 * w, d * abs(sin(th * how.w * 0.5 + how.y * 0.35)))) * step(d, got) * step(w * 3.0, d) * 0.7 : 0.0;
        float dotAt = 1.0 - smoothstep(w * 1.4, w * 2.8, d);
        float lit = (ring * 1.7 + ticks + gathered + fill + spokes + dotAt * 2.2) * power;
        if (lit <= 0.004) continue;
        vec3 col = mix(hue, vec3(0.6, 0.62, 0.68), how.z);
        over(col * lit * uGain, clamp(lit * 0.3, 0.0, 0.5));
      } else if (m.w < 1.5) {
        // The warning: a ring closing on what is about to be struck. how.x: 0 to 1 as the blow nears
        if (d > R * 1.12) continue;
        float close = R * (1.0 - how.x);
        float ring = 1.0 - smoothstep(w * 0.6, w * 1.6, abs(d - close));
        float edge = 1.0 - smoothstep(w * 0.4, w * 1.1, abs(d - R));
        float ticks = (1.0 - smoothstep(w, w * 2.0, abs(d - R * 1.05))) * step(0.5, fract(th * 24.0 / TURN + how.y * 0.08));
        float pulse = 0.5 + 0.5 * sin(how.x * how.x * 46.0);
        float fill = (1.0 - smoothstep(R * 0.92, R, d)) * (0.03 + 0.2 * how.x * how.x * pulse);
        float lit = (ring * 1.5 + edge * 0.9 + ticks * 0.6 + fill) * power;
        over(mix(hue, vec3(1.0), ring * 0.35) * lit * uGain, clamp(fill * 0.5 + ring * 0.3, 0.0, 0.45));
      } else if (m.w < 2.5) {
        // The front going out over the ground. how: its radius now, its strength, its width, how much of it is dust
        float r = d - how.x, wide = how.z;
        if (r > wide * 0.3 || r < -wide * 5.0) continue;
        float front = smoothstep(-wide * 0.22, 0.0, r) * (1.0 - smoothstep(0.0, wide * 0.22, r));
        float wake = smoothstep(-wide * 5.0, -wide * 0.3, r) * (1.0 - smoothstep(-wide * 0.3, 0.02 * wide, r));
        float n = billow(wp.xz * 0.021 + how.x * 0.004) * 0.6 + billow(wp.xz * 0.07 - how.x * 0.01) * 0.4;
        float cover = clamp(wake * (0.25 + 1.1 * n) * how.y * how.w, 0.0, 0.86);
        over(hue * (uDay * (0.45 + 0.55 * n) * cover + front * how.y * 1.8) * uGain * power, cover);
      } else {
        // A path: from m.xy to how.zw, R to each side. how.x: how much is gathered, how.y: a clock
        vec2 ab = how.zw - m.xy;
        float len = max(length(ab), 1.0);
        vec2 dir = ab / len;
        float s = dot(v, dir), side = dot(v, vec2(-dir.y, dir.x));
        if (s < -R || s > len + R || abs(side) > R * 1.3) continue;
        float within = step(0.0, s) * step(s, len * how.x);
        float edge = (1.0 - smoothstep(w, w * 2.0, abs(abs(side) - R))) * step(0.0, s) * step(s, len);
        float chev = fract((s - abs(side) * 0.8) / (R * 2.2) - how.y * 1.4);
        float arrows = smoothstep(0.72, 0.8, chev) * (1.0 - smoothstep(0.9, 0.98, chev)) * step(abs(side), R - w) * within;
        float ends = (1.0 - smoothstep(w, w * 2.0, min(abs(s), abs(s - len)))) * step(abs(side), R);
        float lit = (edge * 1.5 + arrows * 1.3 + ends * 1.5) * power;
        if (lit <= 0.004) continue;
        over(hue * lit * uGain, clamp(lit * 0.3, 0.0, 0.5));
      }
    }
  }

  // ---- what stands in the air
  for (int i = 0; i < ${MOST.pillars}; i++) {
    if (i >= uPillarN) break;
    vec4 P = uPillar[i], how = uPillarHow[i], hue = uPillarHue[i];   // P: its foot, how wide. how: height, kind, age, how thick. hue.a: fire at its foot
    float R = P.w, H = how.x, wide = R * (how.y > 0.5 ? 1.5 : 2.3);
    vec2 oc = ro.xz - P.xz;
    float t0, t1;
    if (!tube(oc, rd.xz, wide, t0, t1)) continue;
    float ya = -1e9, yb = 1e9;
    if (abs(rd.y) > 1e-5) {
      float y0 = (P.y - ro.y) / rd.y, y1 = (P.y + H - ro.y) / rd.y;
      ya = min(y0, y1);
      yb = max(y0, y1);
    } else if (ro.y < P.y || ro.y > P.y + H) continue;
    t0 = max(max(t0, ya), 0.0);
    t1 = min(min(t1, yb), dist);
    if (t1 <= t0) continue;
    // A column is a stem under a head: a look that stays below the head is walked through the stem alone.
    if (how.y < 0.5 && max(ro.y + rd.y * t0, ro.y + rd.y * t1) < P.y + H * 0.55) {
      float s0, s1;
      if (!tube(oc, rd.xz, R * 1.12, s0, s1)) continue;
      t0 = max(t0, s0);
      t1 = min(t1, s1);
      if (t1 <= t0) continue;
    }
    const int STEPS = 14;
    float dt = (t1 - t0) / float(STEPS), through = 1.0;
    vec3 lit = vec3(0.0);
    for (int k = 0; k < STEPS; k++) {
      vec3 p = ro + rd * (t0 + (float(k) + grain) * dt);
      float h = clamp((p.y - P.y) / H, 0.0, 1.0), dens = 0.0, shade = 1.0;
      vec2 off = p.xz - P.xz;
      vec3 glow = vec3(0.0);
      float cool = 1.0;
      if (how.y < 0.5) {
        // A column: climbing, wider as it goes, a head on it where it stops, its edge carried in
        // and out by billows that climb with it, and fire in the creases at its foot.
        float rp = R * (0.42 + 0.58 * h) * (1.0 + 1.1 * smoothstep(0.58, 0.9, h) * (1.0 - 0.45 * smoothstep(0.9, 1.0, h)));
        float n = puff(vec3(p.x, p.y - how.z * R * 0.3, p.z) * (0.3 / R) + 0.37);
        float rr = length(off) / rp;
        dens = smoothstep(1.0, 0.7, rr + (1.0 - n) * 0.62) * smoothstep(0.0, 0.03, h) * (1.0 - smoothstep(0.95, 1.0, h));
        float bulge = smoothstep(0.3, 0.72, n);
        float light = clamp(0.5 + 0.5 * dot(normalize(off + 1e-3), sunFlat.xz) + (n - 0.5) * 0.5, 0.0, 1.0);
        shade = (0.3 + 0.7 * bulge) * (0.22 + 1.25 * light * light);
        float T = hue.a * exp(-h * 7.0) * (1.3 - 1.0 * bulge);
        glow = burning(T) * 0.6;
        cool = 1.0 - clamp(T * 1.2, 0.0, 1.0);
      } else {
        // A funnel: narrow at the ground, swaying, hollow, its wall streaked by its own turning.
        vec2 ax = vec2(sin(h * 3.1 + how.z * 1.1), cos(h * 2.3 + how.z * 0.9)) * R * 0.45 * h;
        vec2 q = off - ax;
        float rp = R * (0.13 + 0.87 * pow(h, 1.7)), rr = length(q) / rp, ang = atan(q.y, q.x);
        float n = puff(vec3(cos(ang) * 0.16 + how.z * 0.11 - h * 0.6, h * 0.9 - how.z * 0.12, sin(ang) * 0.16 + rr * 0.08));
        float wall = smoothstep(1.3, 0.9, rr) * (0.3 + 0.7 * smoothstep(0.3, 0.9, rr));
        float skirt = (1.0 - smoothstep(0.0, 0.07, h)) * smoothstep(R * 1.4, R * 0.3, length(off)) * 0.9;
        dens = (wall * (0.3 + 1.4 * n) + skirt * (0.4 + n)) * (1.0 - smoothstep(0.9, 1.0, h));
        shade = 0.45 + 0.55 * n + 0.25 * (0.5 + 0.5 * dot(normalize(q + 1e-3), sunFlat.xz));
      }
      if (dens <= 0.002) continue;
      float a1 = 1.0 - exp(-dens * how.w * dt * 4.0 / R);
      lit += through * a1 * (hue.rgb * uDay * shade * cool + glow);
      through *= 1.0 - a1;
      if (through < 0.03) break;
    }
    over(lit * uGain, 1.0 - through);
  }

  for (int i = 0; i < ${MOST.orbs}; i++) {
    if (i >= uOrbN) break;
    vec4 O = uOrb[i], how = uOrbHow[i], hue = uOrbHue[i];
    vec3 oc = O.xyz - ro;
    float r = O.w, tca = dot(oc, rd), b2 = max(dot(oc, oc) - tca * tca, 0.0), bb = sqrt(b2) / r;
    if (how.x < 0.5) {
      // A ball of fire turning to smoke, walked through in a few steps: its edge carried in and
      // out by its billows, fire in the creases between them while it is hot, and worn away to
      // wisps as it thins. how: kind, heat, a seed, how much body is left. hue: its smoke.
      if (bb >= 1.0) continue;
      float half_ = sqrt(r * r - b2), ta = max(tca - half_, 0.0), tb = min(tca + half_, dist);
      if (tb <= ta) continue;
      float heat = how.y, wear = (1.0 - clamp(how.w, 0.0, 1.0)) * 0.8;
      const int N = 8;
      float dt = (tb - ta) / float(N), through = 1.0;
      vec3 lit = vec3(0.0), sun = normalize(uSunDir);
      for (int k = 0; k < N; k++) {
        vec3 p = ro + rd * (ta + (float(k) + grain) * dt) - O.xyz;
        float rad = length(p) / r;
        float n = puff(p * (0.4 / r) + vec3(how.z, how.z * 1.7 - uTime * 0.012, how.z * 0.31));
        float dens = smoothstep(1.0, 0.7, rad + (1.0 - n) * 0.62 + wear);
        if (dens <= 0.002) continue;
        float a1 = 1.0 - exp(-dens * (0.35 + how.w) * dt * 5.0 / r);
        float bulge = smoothstep(0.3, 0.72, n);
        float light = clamp(0.5 + 0.5 * dot(p, sun) / (r * max(rad, 0.2)) + (n - 0.5) * 0.5, 0.0, 1.0);
        vec3 smoke = hue.rgb * uDay * (0.3 + 0.7 * bulge) * (0.22 + 1.25 * light * light);
        float T = heat * (1.75 - 1.15 * bulge) * (1.25 - 0.45 * rad);
        lit += through * a1 * (smoke * (1.0 - clamp(T * 1.2, 0.0, 1.0)) + burning(T));
        through *= 1.0 - a1;
        if (through < 0.03) break;
      }
      over(lit * uGain, 1.0 - through);
    } else if (how.x < 1.5) {
      // A light with no body: the star before it falls, the head of a thing coming down, a flash.
      if (tca <= 0.0 || tca - r > dist) continue;
      float g = exp(-bb * bb) + 0.22 / (1.0 + bb * bb * bb);
      add += hue.rgb * g * how.y * uGain;
    } else if (how.x < 2.5) {
      // The Maw: a ball nothing comes back from, the light it bends round its edge, the ring
      // of what it is drinking turning about it, and the day dimmed for a long way round.
      if (tca <= 0.0) continue;
      float dim = how.y * 0.62 * exp(-bb * bb / 26.0);
      over(vec3(0.0), dim);
      bool ball = bb < 1.0 && tca - sqrt(max(r * r - b2, 0.0)) < dist;
      float tp = abs(rd.y) > 1e-4 ? (O.y - ro.y) / rd.y : -1.0;
      if (tp > 0.0 && tp < dist && !(ball && tca - sqrt(max(r * r - b2, 0.0)) < tp)) {
        vec2 q = (ro + rd * tp).xz - O.xz;
        float dd = length(q) / r;
        if (dd > 1.02 && dd < 5.0) {
          float arm = sin(atan(q.y, q.x) * 3.0 - log(dd) * 7.0 + how.z * 5.0);
          float dens = smoothstep(5.0, 2.2, dd) * smoothstep(1.02, 1.35, dd) * (0.25 + 0.75 * smoothstep(-0.3, 0.9, arm));
          float n = billow(q / r * 3.0 + how.z);
          vec3 col = mix(hue.rgb, vec3(1.0, 0.92, 1.0), smoothstep(2.4, 1.1, dd));
          over(col * dens * (0.6 + 0.8 * n) * how.y * 3.4 * uGain, clamp(dens * how.y * 0.6, 0.0, 0.8));
        }
      }
      if (ball) over(vec3(0.0), smoothstep(1.0, 0.93, bb));
      if (tca - r < dist) {
        float ringAt = (bb - 1.07) / 0.045;
        add += mix(hue.rgb, vec3(1.0), 0.6) * exp(-ringAt * ringAt) * how.y * 4.0 * uGain;
        add += hue.rgb * how.y * 0.5 * uGain / (1.0 + pow(max(bb - 1.0, 0.0) * 1.6, 2.0)) * step(1.0, bb);
      }
    } else {
      // A shell going out: the burst. how: kind, how bright, how thick a share of it
      if (tca + r <= 0.0 || tca - r > dist || bb >= 1.03) continue;
      float limb = smoothstep(1.0 - how.z, 1.0, bb) * (1.0 - smoothstep(1.0, 1.03, bb));
      add += hue.rgb * (limb + 0.03) * how.y * uGain;
    }
  }

  for (int i = 0; i < ${MOST.beams}; i++) {
    if (i >= uBeamN) break;
    vec4 A = uBeamA[i], B = uBeamB[i], hue = uBeamHue[i];    // A: its tail, how wide. B: its head, how bright. hue.a: 0 a streak, or a bolt's seed
    vec3 u = B.xyz - A.xyz, w0 = ro - A.xyz;
    float bq = dot(rd, u), cq = dot(u, u), dq = dot(rd, w0), eq = dot(u, w0), den = cq - bq * bq;
    float s = den < 1e-5 ? 0.0 : clamp((eq - bq * dq) / den, 0.0, 1.0);
    vec3 p = A.xyz + u * s;
    float taper = 1.0;
    if (hue.a > 0.5) {
      vec3 e1 = normalize(cross(u, vec3(0.31, 0.0, 0.95))), e2 = normalize(cross(u, e1));
      float amp = sqrt(cq) * 0.075 * sqrt(max(sin(3.14159 * s), 0.0));
      p += (e1 * (wob(s * 9.0 + hue.a) + 0.45 * wob(s * 31.0 + hue.a * 3.0) - 0.72) + e2 * (wob(s * 8.0 + hue.a * 7.0) + 0.45 * wob(s * 27.0 + hue.a) - 0.72)) * amp;
    } else taper = 0.12 + 0.88 * s * s;
    float t = dot(p - ro, rd);
    if (t <= 0.0 || t > dist) continue;
    float d = length(p - ro - rd * t), w = max(A.w * taper, 1.3 * t * uPixelAngle);
    float g = exp(-d * d / (w * w)) + 0.2 * exp(-d / (w * 7.0));
    add += hue.rgb * g * B.w * taper * uGain;
  }

  if (keep > 0.997 && dot(add, add) < 1e-8) discard;
  oColor = vec4(add, 1.0 - keep);
}`;

const far4 = (n) => new Float32Array(n * 4);

// read(): what there is to show this frame, or null for nothing:
//   orbs     [{ at: [x, y, z], r, how: [kind, a, b, c], hue: [r, g, b, a] }]
//   beams    [{ a, b, w, power, hue: [r, g, b], seed }]         seed 0: a streak, tail to head. Else a bolt.
//   pillars  [{ at, r, high, kind, age, thick, hue: [r, g, b, fire] }]
//   marks    [{ at: [x, z], r, kind, how: [a, b, c, d], hue: [r, g, b], power }]
//   heats    [{ rows: [A, B, C], kind, glow, reach, own }]       kind: the edit's number
//   hush     0 to 1
export class CataclysmView {
  constructor(gl, read) {
    this.gl = gl;
    this.program = program(gl, 'cataclysm', null, FS);
    this.read = read;
    this.warm = false;
    this.u = {
      uOrb: far4(MOST.orbs), uOrbHue: far4(MOST.orbs), uOrbHow: far4(MOST.orbs),
      uBeamA: far4(MOST.beams), uBeamB: far4(MOST.beams), uBeamHue: far4(MOST.beams),
      uPillar: far4(MOST.pillars), uPillarHow: far4(MOST.pillars), uPillarHue: far4(MOST.pillars),
      uMark: far4(MOST.marks), uMarkHow: far4(MOST.marks), uMarkHue: far4(MOST.marks),
      uHeatA: far4(MOST.heats), uHeatB: far4(MOST.heats), uHeatC: far4(MOST.heats), uHeatHow: far4(MOST.heats),
      uOrbN: 0, uBeamN: 0, uPillarN: 0, uMarkN: 0, uHeatN: 0, uHush: 0, uGain: 1, uDay: 1, uSceneDist: null,
    };
  }

  // The nearest and the brightest first, where there are more than can be shown.
  pack(scene, eye) {
    const u = this.u, near = (p) => Math.hypot(p[0] - eye[0], (p[1] ?? 0) - eye[1], (p[2] ?? p[1]) - eye[2]);
    const orbs = scene.orbs.length > MOST.orbs ? [...scene.orbs].sort((a, b) => b.r / near(b.at) - a.r / near(a.at)).slice(0, MOST.orbs) : scene.orbs;
    // Drawn far to near, so that the nearer lies over the farther.
    const sorted = [...orbs].sort((a, b) => near(b.at) - near(a.at));
    sorted.forEach((o, i) => {
      u.uOrb.set([o.at[0], o.at[1], o.at[2], o.r], i * 4);
      u.uOrbHow.set(o.how, i * 4);
      u.uOrbHue.set(o.hue.length === 4 ? o.hue : [...o.hue, 1], i * 4);
    });
    u.uOrbN = sorted.length;
    const beams = scene.beams.length > MOST.beams ? [...scene.beams].sort((a, b) => b.power - a.power).slice(0, MOST.beams) : scene.beams;
    beams.forEach((b, i) => {
      u.uBeamA.set([b.a[0], b.a[1], b.a[2], b.w], i * 4);
      u.uBeamB.set([b.b[0], b.b[1], b.b[2], b.power], i * 4);
      u.uBeamHue.set([b.hue[0], b.hue[1], b.hue[2], b.seed ?? 0], i * 4);
    });
    u.uBeamN = beams.length;
    // Over the most it can draw, the oldest go (the scene gives columns oldest first): a new
    // cataclysm never loses its own column to the smoke of the last.
    const pillars = scene.pillars.slice(-MOST.pillars).sort((a, b) => near(b.at) - near(a.at));
    pillars.forEach((p, i) => {
      u.uPillar.set([p.at[0], p.at[1], p.at[2], p.r], i * 4);
      u.uPillarHow.set([p.high, p.kind, p.age, p.thick], i * 4);
      u.uPillarHue.set(p.hue.length === 4 ? p.hue : [...p.hue, 0], i * 4);
    });
    u.uPillarN = pillars.length;
    const marks = scene.marks.slice(0, MOST.marks);   // (the scene gives the newest first)
    marks.forEach((m, i) => {
      u.uMark.set([m.at[0], m.at[1], m.r, m.kind], i * 4);
      u.uMarkHow.set(m.how, i * 4);
      u.uMarkHue.set([m.hue[0], m.hue[1], m.hue[2], m.power ?? 1], i * 4);
    });
    u.uMarkN = marks.length;
    const heats = scene.heats.slice(0, MOST.heats);
    heats.forEach((h, i) => {
      u.uHeatA.set(h.rows[0], i * 4);
      u.uHeatB.set(h.rows[1], i * 4);
      u.uHeatC.set(h.rows[2], i * 4);
      u.uHeatHow.set([h.kind, h.glow, h.reach, h.own ?? 0], i * 4);
    });
    u.uHeatN = heats.length;
    u.uHush = scene.hush ?? 0;
  }

  paint(frame, view, distTex, scene) {
    const { gl, u } = this;
    this.pack(scene, frame.uCamPos);
    const night = view.sky.night || 0, up = Math.max(view.sky.sun?.[1] ?? 0.5, 0);
    u.uGain = (1 - 0.35 * night) / Math.max(view.sky.exposure * (view.exposureBias ?? 1), 1e-4);
    u.uDay = Math.min(Math.max(0.1 + 1.25 * up, 0.1), 1) * (1 - 0.6 * night);
    u.uSceneDist = distTex;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.program.use(frame, u);
    fullscreen(gl);
    gl.disable(gl.BLEND);
  }

  // A veil: drawn over the finished scene and steadied with it.
  draw(frame, view, distTex) {
    if (!this.warm) {
      // The GPU builds a shader at its first draw: here, on one texel, and not as a star falls.
      this.warm = true;
      firstDraw(this.gl, () => this.paint(frame, view, distTex, WARM));
    }
    const scene = this.read();
    if (scene) this.paint(frame, view, distTex, scene);
  }
}

const AWAY = [0, -9e5, 0];
const WARM = {
  orbs: [0, 1, 2, 3].map((k) => ({ at: AWAY, r: 1, how: [k, 0.01, 0, 0.01], hue: [0, 0, 0, 0] })),
  beams: [{ a: AWAY, b: [0, -9e5, 1], w: 1, power: 0.001, hue: [0, 0, 0], seed: 0 }, { a: AWAY, b: [0, -9e5, 1], w: 1, power: 0.001, hue: [0, 0, 0], seed: 3 }],
  pillars: [0, 1].map((kind) => ({ at: AWAY, r: 1, high: 1, kind, age: 0, thick: 0.01, hue: [0, 0, 0, 0] })),
  marks: [0, 1, 2, 3].map((kind) => ({ at: [9e6, 9e6], r: 1, kind, how: [0, 0, 1, 0], hue: [0, 0, 0], power: 0 })),
  heats: [5, 6, 7].map((kind) => ({ rows: [[9e6, 9e6, 1, 1], [1, 0, 0.2, 5], [kind, 1, 0, 0]], kind, glow: 0.01, reach: 1, own: 0 })),
  hush: 0,
};
