// Smoke, dust, ash, steam and fire as bodies of air with depth (docs/unbound/fx.md): the column
// that stands over a blast, the ball of fire in its first second, a whirlwind, a dark star, the
// wall of dust that runs out along the ground.
//
// Each is a simple shape that grows and rises by rule, carved by the same tiling noise the
// clouds are carved from. One pass walks through all of them at half size, lit by the key light
// (with what the smoke itself stands in the way of), the sky, the spell lights and its own heat;
// a second lays it over the finished scene before the picture is steadied, so the steadying
// smooths the grain of the walk. With nothing standing there is no pass at all.
import { program, texture, target, bindTarget, fullscreen } from '../../gl/gl.js';
import { COMMON } from '../../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL } from '../../shaders/world.js';
import { clamp, smoothstep } from '../../core/math.js';
import { BREEZE } from '../../world/gust.js';

const MOST = 10;
export const BODY = Object.freeze({ column: 0, ball: 1, whirl: 2, ring: 3, star: 4 });
// What each is made of: its colour, and how thick it is.
export const AIRS = Object.freeze({
  dust: { colour: [0.6, 0.52, 0.41], thick: 0.75 },
  smoke: { colour: [0.085, 0.08, 0.08], thick: 1.25 },
  ash: { colour: [0.3, 0.29, 0.29], thick: 1 },
  steam: { colour: [0.9, 0.92, 0.95], thick: 0.6 },
  water: { colour: [0.86, 0.91, 0.96], thick: 0.5 },
  dark: { colour: [0.018, 0.012, 0.03], thick: 2.4 },
  wind: { colour: [0.5, 0.46, 0.4], thick: 0.85 },
});

const MARCH_FS = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
uniform sampler2D uSceneDist;
uniform sampler3D uCloudBody;
uniform sampler3D uCloudDetail;
uniform vec2 uUvScale;
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform float uFrame;
uniform float uFxDim;
uniform vec2 uFxWind;
uniform int uFxCount;
uniform vec4 uFxA[${MOST}];     // its foot (or its middle); what shape it is
uniform vec4 uFxB[${MOST}];     // the standing drum it fits in: how wide, from what height to what; its age, s
uniform vec4 uFxC[${MOST}];     // how wide; how tall (or how wide it will ever be); how far through its life; how thick
uniform vec4 uFxD[${MOST}];     // its colour; its own luck
uniform vec4 uFxE[${MOST}];     // the colour of its heat; a number of its own (a column's cap, a whirl's turning)
in vec2 vUv;
out vec4 oColor;

vec2 drum(vec3 ro, vec3 rd, int i) {
  vec2 o = ro.xz - uFxA[i].xz;
  float R = uFxB[i].x, a = dot(rd.xz, rd.xz), t0 = 0.0, t1 = 1e9;
  if (a > 1e-7) {
    float b = dot(o, rd.xz), disc = b * b - a * (dot(o, o) - R * R);
    if (disc < 0.0) return vec2(1.0, -1.0);
    float s = sqrt(disc);
    t0 = (-b - s) / a;
    t1 = (-b + s) / a;
  } else if (dot(o, o) > R * R) return vec2(1.0, -1.0);
  if (abs(rd.y) > 1e-6) {
    float ta = (uFxB[i].y - ro.y) / rd.y, tb = (uFxB[i].z - ro.y) / rd.y;
    t0 = max(t0, min(ta, tb));
    t1 = min(t1, max(ta, tb));
  } else if (ro.y < uFxB[i].y || ro.y > uFxB[i].z) return vec2(1.0, -1.0);
  return vec2(max(t0, 0.0), t1);
}
vec2 spun(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }

// How much of body i there is at p before it is carved (0 to 1), where in its own noise p
// lies (q, in widths of its puffs), and how hot it is there.
float bodyAt(int i, vec3 p, out vec3 q, out float heat) {
  vec3 l = p - uFxA[i].xyz;
  float kind = uFxA[i].w, R = uFxC[i].x, tall = uFxC[i].y, k = uFxC[i].z, age = uFxB[i].w, own = uFxE[i].w;
  heat = 0.0;
  q = vec3(0.0);
  if (kind < 0.5) {
    // A column: a stem that widens as it climbs, a head on it, a skirt about its foot; it
    // leans with the wind the higher it stands.
    float h = l.y / max(tall, 1.0);
    if (h < -0.06 || h > 1.3) return 0.0;
    l.xz -= uFxWind * tall * 0.3 * h * h;
    float r = length(l.xz), stemR = R * (0.34 + 0.5 * h);
    float stem = (1.0 - smoothstep(stemR * 0.45, stemR, r)) * smoothstep(-0.06, 0.03, h) * (1.0 - smoothstep(0.82, 1.0, h));
    float capR = R * (0.85 + 1.25 * own);
    float cd = length(vec3(l.x, (l.y - tall * 0.86) / 0.62, l.z)) / capR;
    float cap = 1.0 - smoothstep(0.5, 1.0, cd);
    // The head of a great blast rolls: thin in its middle underneath, where the stem feeds it.
    cap *= 1.0 - 0.55 * own * (1.0 - smoothstep(0.0, 0.55, r / capR)) * (1.0 - smoothstep(-0.5, 0.1, (l.y - tall * 0.86) / capR));
    float skirt = (1.0 - smoothstep(R * 0.9, R * 2.1, r)) * (1.0 - smoothstep(0.0, 0.1 + 0.05 * own, h)) * 0.75;
    q = vec3(spun(l.xz, h * 2.2 + age * 0.05), l.y - tall * 0.5 - age * 1.5).xzy / (R * 1.5);
    heat = (1.0 - smoothstep(0.0, 0.5, h)) * exp(-age * 0.55) * (1.0 - smoothstep(0.0, stemR * 1.4, r)) + cap * exp(-age * 0.4) * 0.7;
    return max(max(stem, cap), skirt);
  }
  if (kind < 1.5) {
    // A ball of fire and the smoke it turns to: it swells, hollows, and is carried up.
    float d = length(l) / max(R, 0.5);
    if (d > 1.05) return 0.0;
    float shape = 1.0 - smoothstep(0.45, 1.0, d);
    shape *= mix(1.0, 0.35 + 0.65 * smoothstep(0.0, 0.7, d), k);
    q = l / max(R, 0.5) * 1.15 + vec3(0.0, -age * 0.18, 0.0);
    heat = (1.0 - smoothstep(0.1, 1.0, d)) * (1.0 - k) * (1.0 - k);
    return shape;
  }
  if (kind < 2.5) {
    // A whirlwind: a wall of dust about an empty heart, narrow at its foot, wandering as it
    // climbs, and its noise turned faster the lower down.
    float h = l.y / max(tall, 1.0);
    if (h < -0.03 || h > 1.08) return 0.0;
    vec2 sway = R * 0.28 * h * vec2(sin(h * 3.4 + age * 1.1), cos(h * 2.7 + age * 0.9));
    vec2 c = l.xz - sway;
    float r = length(c), wide = R * (0.1 + 0.9 * pow(clamp(h, 0.0, 1.0), 1.6));
    float wall = 1.0 - smoothstep(0.0, 1.0, abs(r - wide * 0.72) / (wide * 0.42 + 1.5));
    float foot = (1.0 - smoothstep(R * 0.2, R * 0.95, r)) * (1.0 - smoothstep(0.0, 0.14, h)) * 0.9;
    float lid = 1.0 - smoothstep(0.86, 1.06, h);
    q = vec3(spun(c, age * own / (0.22 + h)), l.y - age * 14.0).xzy / (R * 0.75);
    return max(wall, foot) * lid * smoothstep(-0.03, 0.02, h);
  }
  if (kind < 3.5) {
    // A wall of dust running out along the ground, and what it leaves hanging behind it.
    float r = length(l.xz), y = l.y / max(tall, 0.5);
    if (y < -0.4 || y > 1.5 || r > R + tall * 2.5) return 0.0;
    float dr = (r - R) / (tall * 1.5);
    float front = 1.0 - smoothstep(0.25, 1.0, length(vec2(dr * (dr > 0.0 ? 1.7 : 0.8), max(y - 0.15, 0.0))));
    float wake = 0.4 * (1.0 - smoothstep(0.0, 0.8, y)) * smoothstep(R * 0.15, R * 0.9, r) * step(r, R) * (1.0 - k);
    q = vec3(l.x, l.y - age * 1.5, l.z) / (tall * 1.5);
    return max(front * (1.0 - k * k), wake) * smoothstep(-0.4, 0.0, y);
  }
  // A dark star: a heart nothing comes back from, and a wheel of dust drawn round it, lit
  // where it is nearest to going in.
  float d = length(l) / max(R, 0.5);
  if (d > 1.05) return 0.0;
  float r = length(l.xz) / R, flat_ = abs(l.y) / R;
  float heart = 1.0 - smoothstep(0.2, 0.3, d);
  float wheel = exp(-flat_ * flat_ / (0.012 + 0.03 * r * r)) * smoothstep(0.24, 0.36, r) * (1.0 - smoothstep(0.6, 1.0, r));
  float shroud = 0.16 * (1.0 - smoothstep(0.3, 1.0, d));
  q = vec3(spun(l.xz, age * own * 0.6 / (0.12 + r * r)), l.y * 2.5).xzy / (R * 0.6);
  heat = wheel * (1.0 - smoothstep(0.26, 0.62, r)) * 1.6 + (1.0 - smoothstep(0.3, 0.36, d)) * smoothstep(0.24, 0.3, d) * 0.9;
  return max(max(heart * 4.0, wheel), shroud);
}

// What is at p: how thick the air is there (per metre), its colour and its own light.
float airAt(vec3 p, bool fine, out vec3 colour, out vec3 glow) {
  float sum = 0.0;
  colour = vec3(0.0);
  glow = vec3(0.0);
  for (int i = 0; i < ${MOST}; i++) {
    if (i >= uFxCount) break;
    vec2 o = p.xz - uFxA[i].xz;
    if (p.y < uFxB[i].y || p.y > uFxB[i].z || dot(o, o) > uFxB[i].x * uFxB[i].x) continue;
    vec3 q;
    float heat, shape = bodyAt(i, p, q, heat);
    if (shape <= 0.004) continue;
    float luck = uFxD[i].w;
    vec3 n = textureLod(uCloudDetail, q * 0.33 + luck * 7.3, 0.0).rgb;
    float puff = n.r * 0.62 + n.g * 0.27 + n.b * 0.11;
    if (fine) puff = puff * 0.78 + 0.22 * textureLod(uCloudDetail, q * 1.21 + luck * 3.1, 0.0).g;
    float broad = fine ? textureLod(uCloudBody, q * 0.085 + luck * 5.0, 0.0).r : 0.6;
    float star = step(3.5, uFxA[i].w);
    // The heart of a dark star is not carved: it is whole.
    float d = clamp((shape * (0.72 + 0.5 * broad) - (1.0 - puff) * mix(0.8, 0.25, star)) * 2.3, 0.0, mix(1.0, 4.0, star));
    if (d <= 0.0) continue;
    float thick = d * uFxC[i].w;
    sum += thick;
    colour += uFxD[i].rgb * thick;
    // Fire: white where it is hottest, its own colour through the body, dull red at the last.
    float hot = heat * (0.35 + 0.9 * puff);
    glow += thick * (uFxE[i].rgb * smoothstep(0.02, 0.5, hot) * 1.6 + vec3(1.0, 0.82, 0.55) * dot(uFxE[i].rgb, vec3(0.33)) * smoothstep(0.45, 1.1, hot) * 2.4);
  }
  if (sum > 0.0) colour /= sum;
  return sum;
}

vec3 lamps(vec3 p) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (i >= uLightCount) break;
    vec3 to = uLightAt[i].xyz - p;
    float d2 = dot(to, to), reach = uLightAt[i].w;
    if (d2 >= reach * reach) continue;
    float fall = 1.0 - sqrt(d2) / reach;
    sum += uLightHue[i].rgb * fall * fall;
  }
  return sum;
}
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }

void main() {
  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  vec3 ro = uCamPos;
  float t0 = 1e9, t1 = -1.0;
  for (int i = 0; i < ${MOST}; i++) {
    if (i >= uFxCount) break;
    vec2 h = drum(ro, rd, i);
    if (h.y > h.x) { t0 = min(t0, h.x); t1 = max(t1, h.y); }
  }
  if (t1 <= t0) { oColor = vec4(0.0); return; }
  // The furthest of the four points of the scene this covers, so that it is not cut short at
  // the edge of whatever stands in front.
  vec2 tx = 0.5 / vec2(textureSize(uSceneDist, 0)), lim = uUvScale - tx, suv = vUv * uUvScale;
  float scene = max(max(abs(texture(uSceneDist, clamp(suv + tx, vec2(0.0), lim)).r), abs(texture(uSceneDist, clamp(suv - tx, vec2(0.0), lim)).r)),
                    max(abs(texture(uSceneDist, clamp(suv + vec2(tx.x, -tx.y), vec2(0.0), lim)).r), abs(texture(uSceneDist, clamp(suv - vec2(tx.x, -tx.y), vec2(0.0), lim)).r)));
  t1 = min(t1, scene);
  if (t1 <= t0) { oColor = vec4(0.0); return; }

  bool day = uSunDir.y > -0.04;
  vec3 key = day ? uSunDir : uMoonDir;
  float nu = dot(rd, key);
  // Smoke throws light on past itself a little, and a little back.
  float phase = 0.5 + 2.2 * hg(nu, 0.55) + 1.2 * hg(nu, -0.25);
  vec3 skyUp = skyLight(vec3(0.0, 1.0, 0.0)) / PI, skyLow = skyLight(vec3(0.0, -1.0, 0.0)) / PI;

  float span = t1 - t0, steps = clamp(ceil(span / 5.0), 10.0, 40.0), dt = span / steps;
  float t = t0 + dt * ign(gl_FragCoord.xy, uFrame);
  vec3 light = vec3(0.0);
  float through = 1.0;
  for (int s = 0; s < 40; s++) {
    if (float(s) >= steps || through < 0.012) break;
    vec3 p = ro + rd * t;
    t += dt;
    vec3 colour, glow, c2, g2;
    float air = airAt(p, true, colour, glow);
    if (air <= 0.0005) continue;
    // How much of the same air stands between here and the key light: near, and further off.
    float reachL = clamp(dt * 1.6, 4.0, 22.0);
    float shade = airAt(p + key * reachL, false, c2, g2) * reachL * 1.2 + airAt(p + key * reachL * 3.6, false, c2, g2) * reachL * 2.6 + air * reachL * 0.4;
    float lit = exp(-shade) * 0.86 + exp(-shade * 0.22) * 0.14;
    vec3 keyLight = (day ? sunLight(p.y) : uMoonLight * 1.5) * lit * phase * 0.3;
    vec3 around = mix(skyLow, skyUp, 0.35 + 0.65 * lit) * 0.9;
    vec3 got = colour * (keyLight + around + lamps(p) / PI) + glow / max(air, 1e-4) * uFxDim * 3.2;
    float a = 1.0 - exp(-air * dt);
    light += through * a * got;
    through *= 1.0 - a;
  }
  oColor = vec4(light, 1.0 - through);
}`;

const JOIN_FS = `
uniform sampler2D uFxAir;
uniform vec2 uFxScale;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec2 tx = 0.5 / vec2(textureSize(uFxAir, 0));
  vec4 m = texture(uFxAir, clamp(vUv * uFxScale, tx, uFxScale - tx));
  if (m.a < 0.003 && m.r + m.g + m.b < 0.003) discard;
  oColor = m;
}`;

/** @param {WebGL2RenderingContext} gl @param {any} S */
export function createMedia(gl, S) {
  const march = program(gl, 'unbound-air', null, MARCH_FS), join = program(gl, 'unbound-air-join', null, JOIN_FS);
  const chance = S.rng('fx-air');
  /** @type {any[]} */
  const bodies = [];
  const A = new Float32Array(MOST * 4), B = new Float32Array(MOST * 4), C = new Float32Array(MOST * 4), D = new Float32Array(MOST * 4), E = new Float32Array(MOST * 4);
  const u = { uFxCount: 0, uFxA: A, uFxB: B, uFxC: C, uFxD: D, uFxE: E, uFxWind: BREEZE, uFxDim: 1 };
  let half = null;
  const stats = { passes: 0, made: 0 };
  const ease = (x) => 1 - (1 - x) * (1 - x) * (1 - x);

  // Where a body is now, as the shader is told it. Each grows and thins by its own rule.
  function tell(b, i, now) {
    const age = Math.max(0, now - b.born), k = clamp(age / b.life), o = i * 4;
    const fade = smoothstep(0, b.rise ?? 0.08, k) * (1 - smoothstep(b.wane ?? 0.55, 1, k));
    let x = b.at[0], y = b.at[1], z = b.at[2], R = b.radius, tall = b.height, drumR, y0, y1, own = b.own ?? 0;
    if (b.kind === BODY.column) {
      // It climbs fast and then ever slower, and goes on widening after.
      tall = b.height * (1 - Math.exp(-age * b.climb / b.height)) + 4;
      R = b.radius * (0.55 + 0.45 * ease(clamp(age / 2.5))) * (1 + 0.35 * k);
      drumR = Math.max(R * 2.2, R * (0.85 + 1.25 * own) * 1.05) + tall * 0.32;
      y0 = y - 3; y1 = y + tall * 1.3 + R;
    } else if (b.kind === BODY.ball) {
      R = b.radius * (0.25 + 0.75 * ease(clamp(age / (b.swell ?? 0.5)))) * (1 + 0.5 * k);
      y += (b.lift ?? 0) * age;
      drumR = R * 1.05; y0 = y - R * 1.05; y1 = y + R * 1.05;
    } else if (b.kind === BODY.whirl) {
      tall = b.height * ease(clamp(age / 1.6));
      drumR = R * 1.4; y0 = y - 2; y1 = y + tall * 1.08;
    } else if (b.kind === BODY.ring) {
      R = b.radius * ease(k) + 2;
      tall = b.height * (0.45 + 0.9 * ease(clamp(k * 2.5)));
      drumR = R + tall * 2.5; y0 = y - tall * 0.4; y1 = y + tall * 1.5;
    } else {
      R = b.radius * ease(clamp(age / 0.7)) * (1 - 0.9 * smoothstep(0.9, 1, k));
      drumR = R * 1.05; y0 = y - R * 1.05; y1 = y + R * 1.05;
    }
    A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = b.kind;
    B[o] = drumR; B[o + 1] = y0; B[o + 2] = y1; B[o + 3] = age;
    // Thick enough to hide what is behind it across its own width, whatever its size.
    C[o] = R; C[o + 1] = tall; C[o + 2] = k; C[o + 3] = b.thick * fade * 3.2 / Math.max(b.kind === BODY.ring ? tall : R, 2);
    D[o] = b.colour[0]; D[o + 1] = b.colour[1]; D[o + 2] = b.colour[2]; D[o + 3] = b.luck;
    E[o] = b.heat[0]; E[o + 1] = b.heat[1]; E[o + 2] = b.heat[2]; E[o + 3] = own;
    b.now = { at: [x, y, z], radius: R, height: tall, drum: drumR, y0, y1, fade };
  }

  const media = {
    BODY, AIRS, stats,
    get live() { return bodies.length; },
    get bodies() { return bodies; },

    /**
     * A body of air stood up somewhere. Returns it; write to `.at` to carry it about.
     * @param {number} kind one of BODY @param {number[]} at @param {object} how
     *   radius, height, life (s), colour, thick, heat ([r, g, b], its own light), own, climb
     *   (m/s at first, a column), swell (s, a ball), lift (m/s, a ball), rise, wane, delay.
     */
    add(kind, at, how) {
      const b = { kind, at: [...at], radius: 20, height: 120, life: 10, colour: AIRS.smoke.colour, thick: 1, heat: [0, 0, 0], climb: 40, luck: chance(), ...how, born: S.time.now + (how.delay ?? 0) };
      if (bodies.length >= MOST) {
        // The one nearest its end makes way.
        let old = 0;
        for (let i = 1; i < bodies.length; i++) if ((S.time.now - bodies[i].born) / bodies[i].life > (S.time.now - bodies[old].born) / bodies[old].life) old = i;
        bodies.splice(old, 1);
      }
      bodies.push(b);
      stats.made++;
      return b;
    },
    step() {
      for (let i = bodies.length - 1; i >= 0; i--) if (S.time.now - bodies[i].born >= bodies[i].life) bodies.splice(i, 1);
    },

    // A veil (src/render/renderer.js): laid over the finished scene, then steadied with it.
    draw(frame, view, dist) {
      if (!bodies.length) return;
      const now = S.time.now, post = S.game.renderer.post, scene = post.scene.target;
      let n = 0;
      for (const b of bodies) if (now >= b.born) tell(b, n++, now);
      if (!n) return;
      const vw = scene.vw ?? scene.w, vh = scene.vh ?? scene.h;
      if (!half || half.full[0] !== scene.w || half.full[1] !== scene.h) {
        const w = Math.ceil(scene.w / 2), h = Math.ceil(scene.h / 2), tex = texture(gl, { w, h, format: 'rgba16f' });
        half = { tex, target: target(gl, [tex]), w, h, full: [scene.w, scene.h] };
      }
      const hw = Math.ceil(vw / 2), hh = Math.ceil(vh / 2);
      half.target.vw = hw; half.target.vh = hh;
      u.uFxCount = n;
      u.uFxDim = Math.min(1.6, 0.62 / (view.sky?.exposure || 0.62)) ** 0.8;
      gl.disable(gl.BLEND);
      bindTarget(gl, half.target);
      march.use(frame, u, { uSceneDist: dist });
      fullscreen(gl);
      bindTarget(gl, scene);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      join.use({ uFxAir: half.tex, uFxScale: [hw / half.w, hh / half.h] });
      fullscreen(gl);
      gl.disable(gl.BLEND);
      stats.passes++;
    },
    clear() { bodies.length = 0; },
  };
  return media;
}
