// Small moving things in the air: wingtip ribbons, spray and petals thrown up by a low
// pass, drifting motes and fireflies, and the streaks of wind at speed.
import { program, mesh } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';
import { V, clamp, smoothstep, damp } from '../core/math.js';
import { createRng } from '../core/rng.js';
import { biomeWeights } from '../world/biomes.js';

const LIT = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
uniform sampler2D uSceneDist;
uniform float uNight;
void hideBehind(vec3 rel) {
  if (length(rel) > abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r)) discard;
}
vec3 airborne(vec3 albedo, vec3 view, float y) {
  float back = pow(max(dot(view, uSunDir), 0.0), 6.0);
  return albedo * (sunLight(y) * (0.55 + back * 2.4) + skyLight(vec3(0.0, 1.0, 0.0)) + uMoonLight) / PI;
}
`;

const QUAD = `
vec2 corner() {
  const vec2 c[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
  return c[gl_VertexID % 6];
}`;

const RIBBON_VS = `
${PROJECT_GLSL}
layout(location = 0) in vec4 aPoint;   // position relative to the camera, strength
layout(location = 1) in float aSide;
out vec3 vRel;
out float vStrength;
out float vSide;
void main() {
  vRel = aPoint.xyz;
  vStrength = aPoint.w;
  vSide = aSide;
  gl_Position = project(vRel);
}`;
const RIBBON_FS = `
${LIT}
in vec3 vRel;
in float vStrength;
in float vSide;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float a = vStrength * (1.0 - vSide * vSide) * 0.17 * smoothstep(7.0, 13.0, length(vRel));
  vec3 c = airborne(vec3(0.9), normalize(vRel), uCamPos.y + vRel.y) + vec3(0.05, 0.2, 0.34) * uNight;
  oColor = vec4(c * a, a);
}`;

const MOTE_VS = `
${COMMON}
${PROJECT_GLSL}
${QUAD}
uniform vec3 uCamPos, uCamRight, uCamUp;
uniform float uTime, uBox, uSize, uSwirl, uFlat;
uniform vec3 uDrift;
out vec3 vRel;
out vec2 vUv;
out float vFade;
out float vSeed;
void main() {
  vec4 h = hash42(ivec2(gl_InstanceID, 3), 17u);
  vec3 p = h.xyz * uBox + uDrift * uTime * (0.7 + 0.6 * h.w)
         + vec3(sin(uTime * 0.7 + h.y * 31.0), cos(uTime * 0.93 + h.z * 19.0) * 0.6, sin(uTime * 0.61 + h.x * 43.0)) * uSwirl;
  vec3 rel = mod(p - uCamPos, uBox) - uBox * 0.5;
  vFade = 1.0 - smoothstep(uBox * 0.28, uBox * 0.49, length(rel));
  vFade *= smoothstep(4.0, 11.0, length(rel));
  vec2 c = corner();
  float spin = uTime * (1.5 + h.w * 3.0) + h.x * 40.0;
  vec2 q = vec2(cos(spin) * c.x - sin(spin) * c.y, sin(spin) * c.x + cos(spin) * c.y);
  q.y *= mix(1.0, 0.35 + 0.65 * abs(sin(spin * 1.7)), uFlat);
  vRel = rel + (uCamRight * q.x + uCamUp * q.y) * uSize * (0.6 + 0.8 * h.y);
  vUv = c;
  vSeed = h.w;
  gl_Position = project(vRel);
}`;
const MOTE_FS = `
${LIT}
uniform vec3 uColor;
uniform float uGlow, uAmount, uTime, uFlat;
in vec3 vRel;
in vec2 vUv;
in float vFade;
in float vSeed;
out vec4 oColor;
void main() {
  if (vSeed > uAmount) discard;
  hideBehind(vRel);
  float r = length(vUv * vec2(1.0, mix(1.0, 1.7, uFlat)));
  float a = (uFlat > 0.5 ? smoothstep(1.0, 0.75, r) : exp(-r * r * 3.5)) * vFade;
  if (a < 0.01) discard;
  if (uGlow > 0.0) {
    float blink = pow(0.5 + 0.5 * sin(uTime * (1.1 + vSeed * 2.3) + vSeed * 97.0), 3.0);
    oColor = vec4(uColor * uGlow * a * blink, 0.0);
  } else {
    oColor = vec4(airborne(uColor, normalize(vRel), uCamPos.y + vRel.y) * a, a * 0.9);
  }
}`;

const STREAK_VS = `
${COMMON}
${PROJECT_GLSL}
${QUAD}
uniform vec3 uCamPos, uFlow;
uniform float uLength;
out vec3 vRel;
out vec2 vUv;
void main() {
  vec4 h = hash42(ivec2(gl_InstanceID, 9), 29u);
  const float BOX = 70.0;
  vec3 rel = mod(h.xyz * BOX - uCamPos, BOX) - BOX * 0.5;
  vec2 c = corner();
  vec3 across = normalize(cross(uFlow, rel));
  float fade = smoothstep(5.0, 11.0, length(cross(uFlow, rel))) * (1.0 - smoothstep(24.0, 35.0, length(rel)));
  vRel = rel + uFlow * c.x * uLength * (0.5 + h.w) + across * c.y * 0.011;
  vUv = vec2(c.x, fade);
  gl_Position = project(vRel);
}`;
const STREAK_FS = `
${LIT}
uniform float uAmount;
in vec3 vRel;
in vec2 vUv;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float a = uAmount * vUv.y * (1.0 - vUv.x * vUv.x) * 0.12;
  oColor = vec4(airborne(vec3(0.8), normalize(vRel), uCamPos.y + vRel.y) * a, a * 0.35);
}`;

const SPRAY_VS = `
${PROJECT_GLSL}
${QUAD}
uniform vec3 uCamPos, uCamRight, uCamUp;
layout(location = 0) in vec4 aPlace;   // world position, size
layout(location = 1) in vec4 aTint;    // colour, alpha
out vec3 vRel;
out vec2 vUv;
out vec4 vTint;
void main() {
  vec2 c = corner();
  vRel = aPlace.xyz - uCamPos + (uCamRight * c.x + uCamUp * c.y) * aPlace.w;
  vUv = c;
  vTint = aTint;
  gl_Position = aTint.a > 0.0 ? project(vRel) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const SPRAY_FS = `
${LIT}
in vec3 vRel;
in vec2 vUv;
in vec4 vTint;
out vec4 oColor;
void main() {
  hideBehind(vRel);
  float a = exp(-dot(vUv, vUv) * 3.2) * vTint.a;
  if (a < 0.008) discard;
  vec3 c = airborne(vTint.rgb, normalize(vRel), uCamPos.y + vRel.y);
  c += vTint.b > 0.7 ? vec3(0.02, 0.4, 0.5) * uNight * 0.5 : vec3(0.0);
  oColor = vec4(c * a, a);
}`;

const TRAIL_POINTS = 110;
const SPRAY_MAX = 1400;

export class Effects {
  constructor(gl, bird, land, seed) {
    Object.assign(this, { gl, bird, land });
    this.rng = createRng(seed ^ 0x5bd1e995);
    this.programs = {
      ribbon: program(gl, 'ribbon', RIBBON_VS, RIBBON_FS),
      mote: program(gl, 'motes', MOTE_VS, MOTE_FS),
      streak: program(gl, 'streaks', STREAK_VS, STREAK_FS),
      spray: program(gl, 'spray', SPRAY_VS, SPRAY_FS),
    };
    this.trails = [[], []];
    const verts = TRAIL_POINTS * 6 * 2;
    this.ribbonData = new Float32Array(verts * 4);
    this.ribbonSide = new Float32Array(verts);
    this.ribbon = mesh(gl, [
      { loc: 0, data: this.ribbonData, size: 4, dynamic: true },
      { loc: 1, data: this.ribbonSide, size: 1, dynamic: true },
    ]);
    this.place = new Float32Array(SPRAY_MAX * 4);
    this.tint = new Float32Array(SPRAY_MAX * 4);
    this.parts = Array.from({ length: SPRAY_MAX }, () => null);
    this.cursor = 0;
    this.sprayMesh = mesh(gl, [
      { loc: 0, data: this.place, size: 4, divisor: 1, dynamic: true },
      { loc: 1, data: this.tint, size: 4, divisor: 1, dynamic: true },
    ]);
    this.empty = gl.createVertexArray();
    this.mood = { color: [0.9, 0.8, 0.6], size: 0.035, swirl: 1, flat: 0, glow: 0, amount: 0.4, drift: [1.5, 0.1, 0.8] };
    this.time = 0;
  }

  clear() {
    this.trails = [[], []];
    this.parts.fill(null);
  }

  emit(p, v, color, size, life, grow = 0) {
    this.parts[this.cursor] = { p, v, color, size, life, age: 0, grow };
    this.cursor = (this.cursor + 1) % SPRAY_MAX;
  }

  update(dt, pose, flight, climate, night) {
    this.time += dt;
    const { rng } = this;
    // Ribbons from the wingtips when the air is working hard.
    const strength = clamp(smoothstep(62, 125, flight.speed) + Math.max(0, Math.abs(flight.roll) - 0.5) * 0.9 * smoothstep(28, 55, flight.speed) + flight.skim * 0.45 + (flight.boost > 0 ? 0.8 : 0));
    [-1, 1].forEach((side, i) => {
      const t = this.trails[i];
      t.unshift({ p: this.bird.tip(pose, side), s: strength, age: 0 });
      if (t.length > TRAIL_POINTS) t.length = TRAIL_POINTS;
      for (const q of t) q.age += dt;
    });

    // A low, fast pass throws things into the air.
    if (flight.skim > 0.12) {
      const under = this.land.infoAt(flight.pos[0], flight.pos[2]);
      const wet = under.h < -0.2;
      const ground = Math.max(under.h, 0);
      const w = biomeWeights(under.temp, under.moist);
      const rate = flight.skim * (wet ? 560 : 260);
      this.carry = (this.carry || 0) + rate * dt;
      const fx = Math.sin(flight.yaw), fz = -Math.cos(flight.yaw);
      while (this.carry >= 1) {
        this.carry -= 1;
        const side = rng.sign() * rng.range(0.2, 3.4);
        const back = rng.range(-1.5, 3);
        const p = [flight.pos[0] - fx * back + Math.cos(flight.yaw) * side, ground + 0.15, flight.pos[2] - fz * back + Math.sin(flight.yaw) * side];
        const out = side * rng.range(0.7, 2.2);
        const v = [fx * flight.speed * 0.42 + Math.cos(flight.yaw) * out, rng.range(2, 8.5) * (wet ? 1 : 0.8), fz * flight.speed * 0.42 + Math.sin(flight.yaw) * out];
        if (wet) {
          this.emit(p, v, [0.82, 0.88, 0.95], rng.range(0.12, 0.42), rng.range(0.55, 1.25), 1.9);
        } else {
          const petal = rng() < 0.4 + w.blossom * 0.5;
          const c = under.temp < 0.3 ? [0.85, 0.88, 0.93]
            : w.desert > 0.5 ? [0.6, 0.38, 0.2]
              : petal ? (w.blossom > 0.4 ? [0.9, 0.42, 0.55] : w.steppe > 0.4 ? [0.85, 0.34, 0.04] : rng.pick([[0.92, 0.7, 0.08], [0.9, 0.88, 0.78], [0.45, 0.25, 0.8]]))
                : [0.2, 0.3, 0.06];
          this.emit(p, [v[0] * 0.7, v[1], v[2] * 0.7], c, w.desert > 0.5 ? rng.range(0.15, 0.4) : rng.range(0.05, 0.13), rng.range(0.9, 2.1), w.desert > 0.5 ? 1.2 : 0);
        }
      }
    }
    let n = 0;
    for (let i = 0; i < SPRAY_MAX; i++) {
      const q = this.parts[i];
      if (!q) {
        this.tint[i * 4 + 3] = 0;
        continue;
      }
      q.age += dt;
      if (q.age > q.life) {
        this.parts[i] = null;
        this.tint[i * 4 + 3] = 0;
        continue;
      }
      const drag = Math.exp(-dt * 1.9);
      q.v[0] *= drag;
      q.v[2] *= drag;
      q.v[1] = q.v[1] * drag - (q.grow ? 9 : 3.4) * dt;
      for (let k = 0; k < 3; k++) q.p[k] += q.v[k] * dt;
      const t = q.age / q.life;
      this.place.set([q.p[0], q.p[1], q.p[2], q.size * (1 + q.grow * t)], i * 4);
      this.tint.set([q.color[0], q.color[1], q.color[2], (1 - t * t) * (q.grow ? 0.55 : 0.95) * Math.min(1, q.age * 14)], i * 4);
      n++;
    }
    this.live = n;

    // What drifts in the air here: pollen, petals, snow or fireflies.
    const w = biomeWeights(climate.temp, climate.moist);
    const low = smoothstep(260, 60, flight.agl);
    let mood = { color: [0.8, 0.68, 0.44], size: 0.022, swirl: 1.2, flat: 0, glow: 0, amount: 0.45 * low, drift: [1.4, 0.15, 0.8] };
    if (w.blossom > 0.35) mood = { color: [0.95, 0.5, 0.62], size: 0.085, swirl: 1.8, flat: 1, glow: 0, amount: 0.9 * smoothstep(420, 90, flight.agl), drift: [2.6, -0.9, 1.3] };
    if (w.steppe > 0.45) mood = { color: [0.9, 0.4, 0.05], size: 0.075, swirl: 1.6, flat: 1, glow: 0, amount: 0.4 * low, drift: [4, -0.6, 2.2] };
    if (w.frost > 0.4) mood = { color: [0.92, 0.95, 1], size: 0.045, swirl: 0.9, flat: 0, glow: 0, amount: 0.85, drift: [2.2, -2.4, 1.1] };
    if (night > 0.5 && w.frost < 0.3 && w.desert < 0.5) mood = { color: [0.72, 1.0, 0.26], size: 0.1, swirl: 2.4, flat: 0, glow: 1.5, amount: 0.34 * smoothstep(140, 25, flight.agl), drift: [0.35, 0.05, 0.2] };
    const m = this.mood;
    const switching = (m.glow > 0) !== (mood.glow > 0) || m.flat !== mood.flat;
    m.amount = damp(m.amount, switching ? 0 : mood.amount, 2.2, dt);
    if (switching && m.amount < 0.02) Object.assign(m, { ...mood, amount: m.amount });
    else if (!switching) {
      for (const k of ['size', 'swirl', 'glow']) m[k] = mood[k];
      m.color = mood.color;
      m.drift = mood.drift;
    }
  }

  buildRibbons(cam) {
    let v = 0;
    for (const t of this.trails) {
      for (let i = 0; i + 1 < t.length; i++) {
        const a = t[i], b = t[i + 1];
        const fa = a.s * clamp(1 - a.age / 0.55) ** 1.5 * smoothstep(0, 0.04, a.age);
        const fb = b.s * clamp(1 - b.age / 0.55) ** 1.5 * smoothstep(0, 0.04, b.age);
        if (fa < 0.01 && fb < 0.01) continue;
        const ra = V.sub(a.p, cam), rb = V.sub(b.p, cam);
        const across = V.norm(V.cross(V.sub(rb, ra), ra));
        const wa = 0.018 + a.age * 0.2, wb = 0.018 + b.age * 0.2;
        const corners = [
          [V.mad(ra, across, -wa), fa, -1], [V.mad(ra, across, wa), fa, 1], [V.mad(rb, across, -wb), fb, -1],
          [V.mad(rb, across, -wb), fb, -1], [V.mad(ra, across, wa), fa, 1], [V.mad(rb, across, wb), fb, 1],
        ];
        for (const [p, s, side] of corners) {
          this.ribbonData.set([p[0], p[1], p[2], s], v * 4);
          this.ribbonSide[v++] = side;
        }
      }
    }
    this.ribbon.update(0, this.ribbonData);
    this.ribbon.update(1, this.ribbonSide);
    return v;
  }

  draw(frame, view, distTex) {
    const { gl, programs } = this;
    const common = { uSceneDist: distTex };
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (!view.hideBird && view.camera.mode !== 'eyes') {
      const n = this.buildRibbons(view.camera.pos);
      if (n) {
        programs.ribbon.use(frame, common);
        this.ribbon.draw(null, gl.TRIANGLES, n);
      }
    }
    if (this.live) {
      this.sprayMesh.update(0, this.place);
      this.sprayMesh.update(1, this.tint);
      programs.spray.use(frame, common);
      gl.bindVertexArray(this.sprayMesh.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, SPRAY_MAX);
    }
    const m = this.mood;
    if (m.amount > 0.01) {
      programs.mote.use(frame, common, { uBox: 64, uSize: m.size, uSwirl: m.swirl, uFlat: m.flat, uGlow: m.glow, uAmount: m.amount, uColor: m.color, uDrift: m.drift });
      gl.bindVertexArray(this.empty);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 1700);
    }
    const streak = smoothstep(72, 150, view.bird.speed) + (view.bird.boost > 0 ? 0.7 : 0) + (view.insideCloud || 0) * 1.5;
    if (streak > 0.02) {
      const b = view.pose;
      const flow = [Math.sin(b.yaw) * Math.cos(b.pitch), Math.sin(b.pitch), -Math.cos(b.yaw) * Math.cos(b.pitch)];
      programs.streak.use(frame, common, { uFlow: flow, uLength: 0.5 + view.bird.speed * 0.021, uAmount: clamp(streak) });
      gl.bindVertexArray(this.empty);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 190);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }
}
