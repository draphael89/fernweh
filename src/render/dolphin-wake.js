// Hydrodynamic cavitation trails, fluke vortex bubbles, bioluminescent deep plankton,
// and sunlit breach spray droplets peel off the dolphin in world space.
import { mesh, program } from '../gl/gl.js';
import { PROJECT_GLSL } from '../shaders/world.js';
import { Q, V, clamp, smoothstep } from '../core/math.js';
import { createRng } from '../core/rng.js';

const LIMIT = 480;
const VS = `
${PROJECT_GLSL}
uniform vec3 uCamPos;
uniform float uTime, uPixelAngle;
layout(location=0) in vec4 aBirth;    // world position and birth time
layout(location=1) in vec4 aDrift;    // initial velocity and particle size
layout(location=2) in vec4 aStyle;    // x: kind (0 cavitation, 1 bubble plume, 2 air spray), y: swirl, z: life, w: intensity
out float vStrength, vDepth, vDist, vSpark, vKind;
void main() {
  float age = uTime - aBirth.w;
  float seed = fract(float(gl_VertexID) * 0.618034);
  float life = aStyle.z;
  float kind = aStyle.x;
  vec3 rel;
  if (kind > 1.5) {
    // Airborne sunlit breach spray follows a crisp parabolic gravity arc.
    rel = aBirth.xyz - uCamPos + aDrift.xyz * age + vec3(0.0, -7.2 * age * age, 0.0);
  } else {
    float drag = kind < 0.5 ? 4.2 : 2.8;
    float decay = (1.0 - exp(-drag * max(0.0, age))) / drag;
    rel = aBirth.xyz - uCamPos + aDrift.xyz * decay;
    float rise = kind < 0.5 ? (0.14 + seed * 0.24) : (0.45 + seed * 0.72);
    rel.y += age * rise;
    // Cavitation ribbons curl gently along the trailing tip vortices.
    float omega = kind < 0.5 ? 8.5 : 5.0;
    float radius = aStyle.y * (0.14 + 0.36 * smoothstep(0.0, life, age));
    rel.x += sin(age * omega + seed * 19.0) * radius;
    rel.z += cos(age * omega + seed * 19.0) * radius;
  }
  gl_Position = project(rel);
  float baseSize = aDrift.w * (kind < 0.5 ? (0.75 + 0.55 * smoothstep(0.0, life, age)) : 1.0);
  gl_PointSize = clamp(baseSize / max(1e-5, gl_Position.w * uPixelAngle), 1.4, kind > 1.5 ? 14.0 : 12.5);
  vStrength = (1.0 - smoothstep(life * 0.22, life, age)) * smoothstep(0.0, 0.038, age) * aStyle.w;
  vSpark = seed;
  vDepth = max(0.0, -aBirth.y);
  vDist = length(rel);
  vKind = kind;
  if (age < 0.0 || age > life || aStyle.w <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FS = `
uniform sampler2D uSceneDist;
uniform float uNight;
in float vStrength, vDepth, vDist, vSpark, vKind;
out vec4 oColor;
void main() {
  float sceneDist = texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r;
  // Airborne spray skips the flat water-ceiling distance so it shines cleanly over Snell's window,
  // while still honoring dolphin occlusion (negative sceneDist).
  if (vKind > 1.5) {
    if (sceneDist < 0.0 && vDist > -sceneDist) discard;
  } else {
    if (vDist > abs(sceneDist)) discard;
  }
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r >= 1.0) discard;
  if (vKind > 1.5) {
    // Sunlit sunlit-foam spray droplet.
    float drop = (1.0 - smoothstep(0.15, 1.0, r));
    float spec = exp(-dot(p - vec2(-0.25, 0.30), p - vec2(-0.25, 0.30)) * 12.0);
    float alpha = vStrength * (0.28 + 0.44 * vSpark) * drop;
    vec3 sprayCol = mix(vec3(0.86, 0.96, 1.0), vec3(1.15, 1.12, 0.98), spec) * (1.0 - 0.72 * uNight);
    oColor = vec4(sprayCol * alpha, alpha * 0.72);
    return;
  }
  float deep = smoothstep(35.0, 185.0, vDepth);
  float rim = smoothstep(0.20, 0.64, r) * (1.0 - smoothstep(0.69, 1.0, r));
  float core = 1.0 - smoothstep(0.0, 0.85, r);
  float glint = exp(-dot(p - vec2(-0.31, 0.38), p - vec2(-0.31, 0.38)) * 17.0);
  float shape = vKind < 0.5 ? max(core * 0.62, max(rim * 0.95, glint)) : max(rim, glint);
  float alpha = vStrength * (0.20 + 0.34 * vSpark) * shape;
  // Shallow water: silvery cyan micro-bubbles; Midnight Trench: glowing bioluminescent plankton trails.
  vec3 shallowCol = vKind < 0.5 ? vec3(0.56, 0.98, 1.08) : vec3(0.48, 0.95, 1.05);
  vec3 abyssCol = vKind < 0.5 ? vec3(0.14, 1.32, 1.72) : vec3(0.16, 1.18, 1.55);
  vec3 light = mix(shallowCol, abyssCol, deep);
  oColor = vec4(light * (0.70 + 1.25 * glint) * alpha, alpha * 0.65);
}`;

export class DolphinWake {
  constructor(gl, seed) {
    this.gl = gl;
    this.paint = program(gl, 'dolphin-wake', VS, FS);
    this.birth = new Float32Array(LIMIT * 4);
    this.drift = new Float32Array(LIMIT * 4);
    this.style = new Float32Array(LIMIT * 4);
    this.points = mesh(gl, [
      { loc: 0, size: 4, data: this.birth, dynamic: true },
      { loc: 1, size: 4, data: this.drift, dynamic: true },
      { loc: 2, size: 4, data: this.style, dynamic: true },
    ]);
    this.random = createRng(seed ^ 0x8b4d);
    this.clear();
  }

  clear() {
    this.next = this.count = this.carry = this.ribbonCarry = 0;
    this.wasBreaching = false;
    this.dirty = false;
  }

  emitParticle(pos, vel, size, kind, swirl, life, intensity, time) {
    const i = this.next * 4;
    this.birth[i] = pos[0];
    this.birth[i + 1] = pos[1];
    this.birth[i + 2] = pos[2];
    this.birth[i + 3] = time;
    this.drift[i] = vel[0];
    this.drift[i + 1] = vel[1];
    this.drift[i + 2] = vel[2];
    this.drift[i + 3] = size;
    this.style[i] = kind;
    this.style[i + 1] = swirl;
    this.style[i + 2] = life;
    this.style[i + 3] = intensity;
    this.next = (this.next + 1) % LIMIT;
    this.count = Math.min(LIMIT, this.count + 1);
    this.dirty = true;
  }

  burstSpray(pose, time, count, air) {
    for (let k = 0; k < count; k++) {
      const a = this.random() * Math.PI * 2;
      const spread = this.random.range(0.5, 2.2);
      const pos = [
        pose.pos[0] + Math.cos(a) * spread * 0.85,
        air ? Math.max(0.05, pose.pos[1]) : Math.min(-0.25, pose.pos[1]),
        pose.pos[2] + Math.sin(a) * spread * 0.85,
      ];
      const vel = air
        ? [Math.cos(a) * this.random.range(2.2, 6.5), this.random.range(4.0, 9.5), Math.sin(a) * this.random.range(2.2, 6.5)]
        : [Math.cos(a) * this.random.range(1.2, 4.2), this.random.range(-3.2, 0.8), Math.sin(a) * this.random.range(1.2, 4.2)];
      this.emitParticle(
        pos,
        vel,
        air ? this.random.range(0.045, 0.11) : this.random.range(0.028, 0.075),
        air ? 2 : 1,
        this.random.range(0.4, 1.0),
        air ? this.random.range(0.55, 1.15) : this.random.range(0.85, 1.55),
        air ? 1.15 : 1.05,
        time,
      );
    }
  }

  update(dt, pose, time) {
    const breaching = !!pose.breaching;
    // Launch splash & re-entry plunge bursts at the waterline crossings.
    if (breaching && !this.wasBreaching) this.burstSpray(pose, time, 28, true);
    else if (!breaching && this.wasBreaching) this.burstSpray(pose, time, 34, false);
    this.wasBreaching = breaching;

    if (breaching) {
      this.carry += dt * (46 + 22 * smoothstep(10, 32, pose.speed));
      while (this.carry >= 1) {
        this.carry--;
        const side = this.random.sign();
        const local = [side * this.random.range(0.35, 0.92), this.random.range(-0.18, 0.25), this.random.range(-0.6, 2.1)];
        const release = V.add(pose.pos, Q.rotate(pose.quat, local));
        const vel = Q.rotate(pose.quat, [
          side * this.random.range(1.2, 3.8),
          this.random.range(0.6, 3.4),
          this.random.range(-2.5, 1.5),
        ]);
        this.emitParticle(release, vel, this.random.range(0.032, 0.082), 2, 0, this.random.range(0.45, 0.92), 0.95, time);
      }
      return;
    }

    const fast = smoothstep(10, 36, pose.speed);
    const beat = 0.5 + 0.5 * Math.cos(pose.swimPhase - 0.55);
    const effort = pose.effort ?? 0.4;
    const bank = Math.abs(pose.bank ?? pose.roll ?? 0);
    const rolling = Math.abs((pose.roll ?? 0) - (pose.bank ?? pose.roll ?? 0)) > 0.08 ? 1 : 0;
    const surge = smoothstep(0, 2.2, pose.breachBoost || 0);
    const vent = clamp(pose.ventFlow || 0, 0, 1);

    // 1. Flowing hydrodynamic cavitation vortex ribbons off both fluke & pectoral tips.
    const cavitationDrive = Math.max(fast * 0.9, bank * 0.85, rolling * 1.15, surge, vent * 0.9);
    if (cavitationDrive > 0.12) {
      this.ribbonCarry += dt * (18 + 76 * cavitationDrive);
      while (this.ribbonCarry >= 1) {
        this.ribbonCarry--;
        const flukeBeat = (0.06 + 0.40 * effort) * Math.sin(pose.swimPhase - 0.5);
        for (const side of [-1, 1]) {
          const fromFluke = this.random() < 0.64;
          const tip = fromFluke
            ? [side * (0.84 + this.random.range(-0.04, 0.04)), -0.06 + flukeBeat, 2.24]
            : [side * (0.98 + this.random.range(-0.04, 0.04)), -0.40, -0.18];
          const release = V.add(pose.pos, Q.rotate(pose.quat, tip));
          const vortex = Q.rotate(pose.quat, [
            side * (0.35 + 0.65 * cavitationDrive),
            (fromFluke ? 0.65 * effort * Math.cos(pose.swimPhase - 0.5) : 0) + this.random.range(-0.18, 0.18),
            -pose.speed * (0.16 + 0.12 * fast),
          ]);
          this.emitParticle(
            release,
            vortex,
            this.random.range(0.015, 0.036) * (0.85 + 0.45 * cavitationDrive),
            0,
            side * (0.35 + 0.55 * cavitationDrive),
            0.55 + 0.52 * cavitationDrive,
            0.65 + 0.45 * cavitationDrive,
            time,
          );
        }
      }
    }

    // 2. Classic wake bubbles and fluke-stroke plumes.
    this.carry += dt * (8 + 26 * fast + (16 + 74 * fast) * beat * effort + 38 * surge);
    while (this.carry >= 1) {
      this.carry--;
      const side = this.random.sign();
      const fluke = this.random() < 0.48 + 0.45 * effort;
      const spread = this.random.range(-0.1, 0.1);
      const source = fluke
        ? [side * (0.83 + spread), -0.07 + (0.06 + 0.43 * effort) * Math.sin(pose.swimPhase - 0.5), 2.22]
        : [side * (1.0 + spread), -0.41, -0.19];
      const release = V.add(pose.pos, Q.rotate(pose.quat, source));
      const swirl = this.random.range(0.13, 0.92);
      const kick = fluke ? 1.4 * effort * Math.cos(pose.swimPhase - 0.5) : 0;
      const velocity = Q.rotate(pose.quat, [
        side * swirl * 1.4,
        kick + this.random.range(-0.5, 0.5),
        -pose.speed * (0.28 + 0.11 * fast),
      ]);
      this.emitParticle(
        release,
        velocity,
        this.random.range(0.018, 0.062),
        1,
        swirl,
        0.54 + 0.66 * this.random(),
        0.85 + 0.35 * surge,
        time,
      );
    }
  }

  draw(frame, dist) {
    if (!this.count) return;
    if (this.dirty) {
      this.points.update(0, this.birth.subarray(0, this.count * 4));
      this.points.update(1, this.drift.subarray(0, this.count * 4));
      this.points.update(2, this.style.subarray(0, this.count * 4));
      this.dirty = false;
    }
    const { gl } = this;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.paint.use(frame, { uSceneDist: dist });
    this.points.draw(null, gl.POINTS, this.count);
    gl.disable(gl.BLEND);
  }
}
