// The dragon's breath, drawn: a roaring cone of fire from the mouth, the smoke it turns to, the
// sparks it throws, and its light on the sea, the land and whoever it is aimed at.
//
// An overlay for renderer.overlays (drawn after the temporal filter, as flames and sparks are):
//   const dragon = await Dragon.load(gl); renderer.solids.push(dragon); renderer.overlays.push(dragon.fire);
// It draws whatever breath its dragon posed for this picture (dragon-pose.js dragonBreath says
// where the fire is and how far it has got; a fight's rules ask the same function what burns).
//
// Nothing is remembered between pictures: every puff's place is worked out from the breath's own
// clock, so the same state draws the same fire however often it is drawn. A puff knows how long
// ago it left the mouth; it is shown only if the dragon was breathing then, so the fire's front
// runs out from the mouth when a breath begins and its tail leaves the mouth when it ends.
import { program, fullscreen } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';
import { V } from '../core/math.js';
import { BREATH } from './dragon-pose.js';

const FLAMES = 170, SMOKES = 56, SPARKS = 54;

const PUFF_VS = `
${COMMON}
${PROJECT_GLSL}
uniform vec3 uCamRight, uCamUp;
uniform vec3 uRoot;       // the mouth, relative to the camera
uniform vec3 uDir;        // the way the breath goes
uniform vec3 uDrift;      // the dragon's own speed, metres a second: its fire is left behind it
uniform vec4 uJet;        // reach (m), clock (s), seconds since the breath began, seconds since it ended (below zero: still breathing)
uniform vec2 uCone;       // the fire's radius at the mouth, and how much wider it grows a metre
out vec3 vRel;
out vec2 vUv;
out vec4 vInfo;           // how far through its life, its own number, how near the jet's middle, what it is (0 smoke, 1 flame, 2 spark)
out float vLong;          // how many times longer than wide it is drawn
out float vThin;          // looking up the jet into the mouth: how much of the fire's outer body is let go
void main() {
  const vec2 c[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
  vec2 corner = c[gl_VertexID % 6];
  int id = gl_InstanceID;
  // Smoke first, so that the fire is drawn over it.
  int kind = id < ${SMOKES} ? 0 : id < ${SMOKES + FLAMES} ? 1 : 2;
  vec4 h = hash42(ivec2(id, 17), 131u);
  vec4 g = hash42(ivec2(id, 91), 57u);
  float life = kind == 1 ? mix(1.0, 1.45, h.x) : kind == 0 ? mix(2.6, 3.8, h.x) : mix(1.3, 2.4, h.x);
  float age = fract(uJet.y / life + h.y) * life;
  float tau = age / life;
  // Only what was breathed while it breathed.
  bool born = age < uJet.z && (uJet.w < 0.0 || age > uJet.w);
  vec3 side = normalize(cross(uDir, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0));
  vec3 lift = cross(side, uDir);
  float turn = h.z * TAU + tau * (g.x - 0.5) * 3.5;
  float along, wide, size, stretch = 1.0;
  vec3 fall = vec3(0.0);
  if (kind == 1) {
    // Fire: out of the mouth fast and drawn long, slowing and billowing as it goes; no two
    // tongues of it reach quite as far.
    float far = uJet.x * mix(0.66, 1.06, g.w);
    along = far * (1.0 - pow(1.0 - tau, 2.4));
    float cone = uCone.x + uCone.y * along;
    wide = cone * 0.80 * sqrt(h.w);
    size = cone * mix(0.52, 1.05, g.y) * (0.78 + 0.22 * tau);
    stretch = 1.0 + 2.3 * pow(1.0 - tau, 1.6);
    fall.y = 0.0016 * along * along;                         // hot air climbs as it slows
  } else if (kind == 0) {
    along = uJet.x * (0.40 + 0.70 * (1.0 - pow(1.0 - tau, 1.6)));
    float cone = uCone.x + uCone.y * along;
    wide = cone * 1.0 * sqrt(h.w);
    size = cone * mix(0.8, 1.5, g.y) * (0.7 + 0.9 * tau);
    fall.y = 0.0016 * along * along + 5.0 * tau + 17.0 * tau * tau;
  } else {
    along = uJet.x * 1.22 * (1.0 - pow(1.0 - tau, 2.0)) * mix(0.45, 1.0, g.y);
    wide = (uCone.x + uCone.y * along) * 1.5 * sqrt(h.w);
    size = mix(0.10, 0.26, g.z) * (1.0 - 0.6 * tau);
    fall.y = -5.5 * age * age * g.w;
  }
  vec3 at = uRoot + uDir * along + (side * cos(turn) + lift * sin(turn)) * wide + fall;
  // The air's own churn, more the farther out.
  at += (side * sin(uJet.y * 3.1 + g.z * 40.0) + lift * cos(uJet.y * 2.6 + g.w * 40.0)) * (0.030 * along);
  at -= uDrift * (age * smoothstep(0.0, 0.5, tau));
  // Long along the jet as the eye sees it; round when the eye looks down it.
  vec3 eye = normalize(at);
  vec3 across = uDir - eye * dot(uDir, eye);
  float seen = length(across);
  vec3 a = uCamRight, b = uCamUp;
  if (kind == 1 && seen > 0.02) {
    a = across / seen;
    b = cross(eye, a);
    stretch = 1.0 + (stretch - 1.0) * seen;
  } else {
    stretch = 1.0;
    float spin = g.x * TAU + (g.y - 0.5) * uJet.y * 1.6;
    if (kind == 0) corner = vec2(cos(spin) * corner.x - sin(spin) * corner.y, sin(spin) * corner.x + cos(spin) * corner.y);
  }
  // Breathed straight at the eye, the whole jet stacks into one ball that hides the animal
  // behind it. So its far, cooling body thins there and leaves the furnace at the mouth.
  // (A tongue is a quarter of the way out at a tenth of its life: the thinning is by where it is.)
  vThin = smoothstep(0.80, 0.97, -dot(uDir, normalize(uRoot))) * smoothstep(0.03, 0.22, tau);
  vRel = at + (a * corner.x * stretch + b * corner.y) * size;
  vUv = c[gl_VertexID % 6];
  vLong = stretch;
  vInfo = vec4(tau, h.z + g.z * 7.0, 1.0 - sqrt(h.w), float(kind));
  gl_Position = born ? project(vRel) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const PUFF_FS = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
uniform sampler2D uSceneDist;
uniform vec4 uJet;
uniform float uPower;
in vec3 vRel;
in vec2 vUv;
in vec4 vInfo;
in float vLong;
in float vThin;
out vec4 oColor;
void main() {
  float far = length(vRel);
  float clear = abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r) - far;
  if (clear < 0.0) discard;
  float tau = vInfo.x, seed = vInfo.y, core = vInfo.z;
  float r = length(vUv);
  // It sinks softly into whatever it licks, and thins right at the eye.
  float soft = smoothstep(0.0, 2.2, clear) * smoothstep(2.5, 11.0, far);
  if (vInfo.w > 1.5) {
    // A spark: a hard bright mote that gutters out.
    float a = (1.0 - smoothstep(0.35, 1.0, r)) * (1.0 - smoothstep(0.55, 1.0, tau)) * smoothstep(0.0, 0.06, tau) * soft;
    a *= 0.55 + 0.45 * sin(uJet.y * 31.0 + seed * 90.0);
    if (a < 0.01) discard;
    oColor = vec4(vec3(1.0, 0.50, 0.10) * a * 16.0 * uPower, 0.0);
    return;
  }
  // Torn at the edge, and the tearing runs back along the jet.
  vec2 q = vec2(vUv.x * vLong, vUv.y);
  float n = gnoise(q * 1.5 + seed * 31.0 + vec2(uJet.y * 2.6, 0.0)) * 0.6 + gnoise(q * 3.7 + seed * 17.0 + vec2(uJet.y * 4.1, 0.0)) * 0.4;
  float body = 1.0 - smoothstep(0.24, 1.0, r + n * 0.48);
  if (vInfo.w < 0.5) {
    // Smoke: what the fire turns to, dark against the sky, red-lit where it is still near the heat.
    float a = body * smoothstep(0.0, 0.22, tau) * (1.0 - smoothstep(0.45, 1.0, tau)) * 0.30 * soft * uPower * (1.0 - 0.7 * vThin);
    if (a < 0.004) discard;
    vec3 lit = (sunLight(uCamPos.y + vRel.y) * (0.20 + 0.16 * vUv.y) + skyLight(vec3(0.0, 1.0, 0.0)) + uMoonLight) / PI * 0.085;
    lit += vec3(1.0, 0.24, 0.03) * (1.0 - smoothstep(0.0, 0.40, tau)) * 0.9;
    oColor = vec4(lit * a, a);
    return;
  }
  // Fire: white only at the mouth and down the very middle of the jet, then gold, a long body
  // of orange, and a dull red where it tears into the air.
  float heat = pow(1.0 - tau, 1.5) * (0.30 + 0.45 * core + 0.25 * body) + 0.55 * core * body * (1.0 - smoothstep(0.0, 0.5, tau));
  // Seen down its length the tongues lie one behind another and would add up to a white ball:
  // there each is counted cooler and dimmer, so the body stays orange and only the mouth is white.
  heat *= 1.0 - 0.35 * vThin;
  float a = body * smoothstep(0.0, 0.03, tau) * (1.0 - smoothstep(0.66, 1.0, tau)) * soft * (1.0 - 0.64 * vThin);
  if (a < 0.004) discard;
  vec3 col = mix(vec3(0.50, 0.022, 0.002), vec3(1.0, 0.16, 0.012), smoothstep(0.0, 0.22, heat));
  col = mix(col, vec3(1.0, 0.40, 0.045), smoothstep(0.18, 0.50, heat));
  col = mix(col, vec3(1.0, 0.72, 0.26), smoothstep(0.50, 0.80, heat));
  col = mix(col, vec3(1.0, 0.92, 0.70), smoothstep(0.80, 1.05, heat));
  // Thick enough to be a body of fire and not a haze: what is behind it is mostly hidden, so
  // it keeps its colour instead of adding up to white.
  float gain = (1.7 + 4.0 * heat + 22.0 * heat * heat * heat) * (1.0 - 0.62 * vThin);
  oColor = vec4(col * a * gain * uPower, a * mix(0.55, 0.30, clamp(heat, 0.0, 1.0)) * uPower);
}`;

// The fire's light, laid on whatever the picture already holds: every surface near the flame
// warms, found from the scene's own distances (as the world's waves of light are). The dragon
// lights itself in its own shader, with its own colours, so it is left out here.
const LIGHT_FS = `
uniform sampler2D uSceneDist;
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan;
uniform float uNight;
uniform vec4 uFlameA;     // the flame's root relative to the camera, and how bright
uniform vec4 uFlameB;     // its far end, and how far its light carries (metres)
uniform vec4 uSelf;       // the dragon relative to the camera, and its size
in vec2 vUv;
out vec4 oColor;
void main() {
  float signedDist = texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r;
  float d = abs(signedDist);
  if (d > 60000.0) discard;
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 rel = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y) * d;
  if (signedDist < 0.0 && distance(rel, uSelf.xyz) < uSelf.w) discard;
  vec3 ab = uFlameB.xyz - uFlameA.xyz;
  float h = clamp(dot(rel - uFlameA.xyz, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
  float gap = distance(rel, uFlameA.xyz + ab * h);
  float reach = uFlameB.w;
  float fall = pow(clamp(1.0 - gap / reach, 0.0, 1.0), 2.0) / (1.0 + gap * gap / (reach * reach * 0.03));
  // By day it only warms what is near; in the dark it is the brightest thing there is.
  vec3 light = vec3(1.0, 0.40, 0.085) * (uFlameA.w * fall * mix(0.55, 0.20, uNight));
  if (max(light.r, light.g) < 0.002) discard;
  oColor = vec4(light, 0.0);
}`;

export class DragonFire {
  constructor(gl, dragon) {
    this.gl = gl;
    this.dragon = dragon;
    this.puffs = program(gl, 'dragon-fire', PUFF_VS, PUFF_FS);
    this.light = program(gl, 'dragon-firelight', null, LIGHT_FS);
    this.empty = gl.createVertexArray();
  }

  // frame: the still frame's uniforms; distTex: the finished scene's distances.
  draw(frame, view, distTex) {
    const jet = this.dragon.jetFor(view);
    if (!jet) return;
    const { gl } = this;
    const cam = view.camera.pos;
    const root = V.sub(jet.pos, cam);
    gl.enable(gl.BLEND);
    if (jet.glow > 0.004) {
      gl.blendFunc(gl.ONE, gl.ONE);
      this.light.use(frame, { uSceneDist: distTex, uFlameA: jet.flameA, uFlameB: jet.flameB, uSelf: [...V.sub(jet.body, cam), jet.size] });
      fullscreen(gl);
    }
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.puffs.use(frame, {
      uSceneDist: distTex, uRoot: root, uDir: jet.dir, uDrift: jet.vel, uPower: jet.strength,
      uJet: [jet.reach, jet.clock, jet.since, jet.ended], uCone: [BREATH.mouth * jet.scale, BREATH.spread],
    });
    gl.bindVertexArray(this.empty);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, FLAMES + SMOKES + SPARKS);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }
}
