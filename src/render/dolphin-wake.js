// Fine bubbles and disturbed plankton peel off the flukes in the water already crossed.
// Store each release in world space so its old curve hangs behind a banking dolphin.
import { mesh, program } from '../gl/gl.js';
import { PROJECT_GLSL } from '../shaders/world.js';
import { Q, V, smoothstep } from '../core/math.js';
import { createRng } from '../core/rng.js';
import { SeaSparkle } from './sea-sparkle.js';

const LIMIT = 240;
const VS = `
${PROJECT_GLSL}
uniform vec3 uCamPos;
uniform float uTime, uPixelAngle;
layout(location=0) in vec4 aBirth;    // world position and time
layout(location=1) in vec4 aDrift;    // initial velocity and particle size
out float vStrength, vDepth, vDist, vSpark;
void main() {
  float age = uTime - aBirth.w;
  float seed = fract(float(gl_VertexID) * 0.618034);
  float life = .54 + .66 * seed;
  float decay = (1. - exp(-3.0 * max(0.,age))) / 3.;
  vec3 rel = aBirth.xyz - uCamPos + aDrift.xyz * decay;
  rel.y += age * (.37 + seed * .5);
  rel.x += sin(age * 5. + seed * 15.) * age * .24;
  gl_Position = project(rel);
  gl_PointSize = clamp(aDrift.w / max(1e-5,gl_Position.w * uPixelAngle), 1.3, 12.);
  vStrength = (1. - smoothstep(.18,life,age)) * smoothstep(0.,.045,age);
  vSpark = seed;
  vDepth = -aBirth.y;
  vDist = length(rel);
  if (age < 0. || age > life) gl_Position = vec4(2.,2.,2.,1.);
}`;
const FS = `
uniform sampler2D uSceneDist;
in float vStrength, vDepth, vDist, vSpark;
out vec4 oColor;
void main() {
  if (vDist > abs(texelFetch(uSceneDist,ivec2(gl_FragCoord.xy),0).r)) discard;
  vec2 p = gl_PointCoord * 2. - 1.;
  float r = dot(p,p);
  if (r >= 1.) discard;
  float deep = smoothstep(35.,195.,vDepth);
  float rim = smoothstep(.20,.64,r) * (1.-smoothstep(.69,1.,r));
  float glint = exp(-dot(p-vec2(-.31,.38),p-vec2(-.31,.38))*17.);
  float alpha = vStrength * (.18 + .30*vSpark) * max(rim,glint);
  vec3 light = mix(vec3(.48,.95,1.05),vec3(.14,1.18,1.52),deep);
  oColor = vec4(light*(.67+1.22*glint)*alpha,alpha*.65);
}`;

export class DolphinWake {
  constructor(gl, seed) {
    this.gl = gl;
    this.paint = program(gl, 'dolphin-wake', VS, FS);
    this.birth = new Float32Array(LIMIT * 4);
    this.drift = new Float32Array(LIMIT * 4);
    this.points = mesh(gl, [
      { loc: 0, size: 4, data: this.birth, dynamic: true },
      { loc: 1, size: 4, data: this.drift, dynamic: true },
    ]);
    this.random = createRng(seed ^ 0x8b4d);
    this.bloom = new SeaSparkle(gl, seed);
    this.clear();
  }

  clear() {
    this.next = this.count = this.carry = 0;
    this.bloom.clear();
  }

  update(dt, pose, time, night, land, life) {
    this.bloom.update(pose, time, night, land, life);
    const fast = smoothstep(10, 70, pose.speed);
    const beat = .5 + .5 * Math.cos(pose.swimPhase - .55);
    const effort = pose.effort ?? .4;
    this.carry += dt * (6 + 20 * fast + (15 + 91 * fast) * beat * effort);
    while (this.carry >= 1) {
      this.carry--;
      const side = this.random.sign();
      const fluke = this.random() < .45 + .48 * effort;
      const spread = this.random.range(-.1,.1);
      const source = fluke ? [side * (.83 + spread), -.07 + (.06 + .43 * effort) * Math.sin(pose.swimPhase - .5), 2.22]
        : [side * (1.00 + spread), -.41, -.19];
      const release = V.add(pose.pos, Q.rotate(pose.quat, source));
      const swirl = this.random.range(.13,.92);
      const kick = fluke ? 1.4 * effort * Math.cos(pose.swimPhase - .5) : 0;
      const velocity = Q.rotate(pose.quat, [side * swirl * 1.4, kick + this.random.range(-.5,.5), -pose.speed * (.28 + .11 * fast)]);
      const i = this.next * 4;
      this.birth.set([...release, time], i);
      this.drift.set([...velocity, this.random.range(.018,.06)], i);
      this.next = (this.next + 1) % LIMIT;
      this.count = Math.min(LIMIT, this.count + 1);
      this.dirty = true;
    }
  }

  draw(frame, dist) {
    this.bloom.draw(frame, dist);
    if (!this.count) return;
    if (this.dirty) {
      this.points.update(0, this.birth.subarray(0, this.count * 4));
      this.points.update(1, this.drift.subarray(0, this.count * 4));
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
