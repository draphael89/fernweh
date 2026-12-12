// The wizard's Blender mesh uses the live gait and a spring-driven ring of hem bones.
// The wind carries the two free scarf ends independently of the skinned costume.
import { HeroMesh, SKIN_GLSL } from './hero-mesh.js';
import { WizardGait, mixPose } from './wizard-gait.js';
import { WizardWool } from './wizard-wool.js';
import { WizardDrape, DRAPE_COLS } from './wizard-drape.js';
import { program } from '../gl/gl.js';
import { Q, TAU, clamp } from '../core/math.js';
import { COMMON } from '../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL, WORLD_GLSL, LIT_AT } from '../shaders/world.js';
import { BIOME_GLSL } from '../shaders/biome.js';

const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const fract = (x) => x - Math.floor(x);

// Keep the legs in their current stride. A cast turns the thorax against the
// plant, drives a palm past the opposite shoulder, then follows through at
// the wrist. The next strike comes from the other side of the silhouette.
function cast(a, h) {
  const gather = sstep(0, 0.41, h.charge);
  const elapsed = h.release - h.swing;
  const follow = h.swing > 0 ? sstep(0, h.release * 0.68, h.swing) : 0;
  const strike = follow * (0.53 + 0.47 * sstep(0, 0.064, elapsed));
  const weight = Math.max(gather, strike);
  if (weight <= 0) return;
  const both = h.burst?.age < 0.48 || h.shot?.power >= 2;
  const arm = h.combo === 1 ? 0 : 1;
  const side = arm === 1 ? 1 : -1;
  const mix = (p, q) => p.map((v, i) => v + (q[i] - v) * weight);
  const twist = side * (0.46 * gather - 0.62 * strike);
  a.chest = mix(a.chest, [-0.23 * gather + 0.28 * strike, twist, side * 0.14]);
  a.head = mix(a.head, [0.15 * gather - 0.22 * strike, -twist * 0.72, 0]);
  a.pelvis[1] -= twist * 0.18;
  a.drop -= 0.09 * weight;
  for (const i of [0, 1]) {
    const lead = both || i === arm, sign = i === 0 ? 1 : -1;
    a.arm[i] = mix(a.arm[i], lead
      ? [-0.51 - 1.08 * strike, -twist * 0.55, sign * (0.47 + 0.44 * gather)]
      : [0.23, 0, sign * 0.71]);
    const bend = lead ? -0.22 - 1.86 * gather : -0.58;
    a.fore[i] += (bend - a.fore[i]) * weight;
    a.twist[i] += sign * 0.57 * weight;
  }
  a.cast = weight;
  a.sing = weight * 1.52;
}

const SCARF = [0.58, 0.265, 0.053];
const SCARF_DEEP = [0.28, 0.095, 0.027];
const RIBBON_CROSS = [-1, -0.91, -0.75, -0.38, 0, 0.38, 0.75, 0.91, 1];

// ---- tiny 3x3 rotation algebra (column-major arrays) ----
const mm = (a, b) => {
  const r = new Array(9);
  for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) r[c * 3 + k] = a[k] * b[c * 3] + a[3 + k] * b[c * 3 + 1] + a[6 + k] * b[c * 3 + 2];
  return r;
};
const mv = (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
// rx: positive swings -y toward +z (a leg forward), as in creature poses.
const rx = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const ry = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 1, 0, s, 0, c]; };
const rz = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, -s, c, 0, 0, 0, 1]; };
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const nrm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// Bones: 0 pelvis 1 chest 2 head 3/4 upper arm L/R 5/6 forearm L/R 7/8 thigh L/R 9/10 shin L/R
const HIP_Y = 0.93, THIGH = 0.44, SHIN = 0.45, FORE = 0.27;
const PARENT = [-1, 0, 1, 1, 1, 3, 4, 0, 0, 7, 8, 9, 10];

const BONE_NAMES = ['pelvis', 'chest', 'head', 'upper.L', 'upper.R', 'fore.L', 'fore.R',
  'thigh.L', 'thigh.R', 'shin.L', 'shin.R', 'foot.L', 'foot.R'];
const HEM_COUNT = 16;
const URL_HERO = new URL('../../assets/wizard.hero', import.meta.url).href;

// HERO is right-handed with forward -Z. The walker's gait was authored with forward +Z.
const heroToBody = (p) => [-p[0], p[1], -p[2]];
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
const rotation3 = ([x, y, z, w]) => [
  1 - 2*(y*y + z*z), 2*(x*y + z*w), 2*(x*z - y*w),
  2*(x*y - z*w), 1 - 2*(x*x + z*z), 2*(y*z + x*w),
  2*(x*z + y*w), 2*(y*z - x*w), 1 - 2*(x*x + y*y),
];
const WANDERER_VS = (skin) => `
${PROJECT_GLSL}
${skin ? SKIN_GLSL + `layout(location = 6) in vec2 aLoom;` : `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aCol;
layout(location = 3) in vec2 aRibbon;`}
uniform vec3 uOffset;
uniform mat3 uBasis;
out vec3 vRel;
out vec3 vNormal;
out vec3 vColor;
out vec4 vSurface;           // roughness, metal, glow, ambient occlusion
out vec3 vLocal;
out vec3 vRest;
out vec2 vLoom;
out vec2 vRibbon;
flat out int vMaterial;
void main() {
  ${skin ? `
  mat4 m = skinMatrix();
  vMaterial = int(aExtra.x * 255.0 + 0.5);
  vLoom = aLoom;
  vRibbon = vec2(0.0, -1.0);
  vLocal = (m * vec4(aPos, 1.0)).xyz;
  vNormal = uBasis * mat3(m) * aNormal;
  vColor = aColor.rgb;
  vSurface = vec4(aExtra.y, aExtra.z, aExtra.w, aColor.a);` : `
  vMaterial = -1;
  vLoom = vec2(0.0);
  vRibbon = aRibbon;
  vLocal = aPos;
  vNormal = uBasis * aNormal;
  vColor = aCol.rgb;
  vSurface = vec4(0.54, 0.04, aCol.a, 1.0);`}
  vRest = aPos;
  vRel = uOffset + uBasis * vLocal;
  gl_Position = project(vRel);
}`;

const APPEAR_GLSL = `
uniform float uAppear;
in vec3 vLocal;
float appearFront() {
  float n = gnoise(vLocal.xz * 17.0 + vLocal.y * 9.0) * 0.5 + gnoise(vLocal.yx * 41.0) * 0.25 + 0.5;
  return uAppear * 1.25 - vLocal.y / 1.9 * 0.25 - n * 0.3;
}`;
const DEPTH_FS = `
${COMMON}
${APPEAR_GLSL}
void main() { if (appearFront() < 0.0) discard; }`;

const WANDERER_FS = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
uniform float uNight;
${APPEAR_GLSL}
uniform float uSing;
uniform float uRead;
uniform vec4 uEclipse;     // body-space bulb position and relative intensity
uniform vec3 uCelestial;   // starlight, umbra, corona material slots
uniform float uPulse;
uniform vec2 uOath;
uniform mat3 uBasis;
in vec3 vRel;
in vec3 vNormal;
in vec3 vColor;
in vec4 vSurface;
in vec3 vRest;
in vec2 vLoom;
in vec2 vRibbon;
flat in int vMaterial;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
void main() {
  // Materialising: the figure gathers out of drifting motes, bottom to top, edged with warm light.
  float front = appearFront();
  if (front < 0.0) discard;
  float edge = 1.0 - smoothstep(0.0, 0.08, front);
  float dist = length(vRel);
  vec3 view = vRel / dist;
  vec3 nn = normalize(vNormal);
  if (dot(nn, view) > 0.0) nn = -nn;
  vec3 wp = uCamPos + vRel;
  vec4 land = terrainAt(wp.xz, finestLod(wp.xz));
  float shadow = horizonLight(wp.y, max(land.x, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp);
  vec3 key = uSunDir.y > 0.0 ? uSunDir : uMoonDir;
  shadow *= mix(0.30, 1.0, birdShadow(wp + nn * 0.014 + key * 0.020));
  float rough = vSurface.x, metal = vSurface.y, ao = vSurface.w;
  float cloth = smoothstep(0.55, 0.82, rough) * (1.0 - metal);
  // Rest-space nap stays attached to the garment through the gait.
  float footprint = length(fwidth(vRest));
  float nap = gnoise(vRest.xy * 123.0) * 0.055 * (1.0 - smoothstep(0.25, 1.15, footprint * 123.0))
            + gnoise(vRest.zy * 61.0) * 0.04 * (1.0 - smoothstep(0.25, 1.15, footprint * 61.0));
  vec3 albedo = vColor * (1.0 + nap * cloth);
  vec2 loom = vLoom * vec2(24.0, 8.0);
  float picksPerPixel = max(length(dFdx(loom)), length(dFdy(loom)));
  if ((vMaterial == 0 || vMaterial == 1) && picksPerPixel > 0.0) {
    // The two red wools share the Blender tailor's 2/2 herringbone draft.
    float end = mod(floor(loom.x), 24.0);
    float phase = end < 12.0 ? end : 25.0 - end;
    float lead = end < 12.0 ? end + fract(loom.x) - 0.5 : 25.5 - end - fract(loom.x);
    float warpLift = 0.5 + 0.5 * cos((loom.y - phase) * 1.5707963);
    float weftLift = 0.5 - 0.5 * cos((floor(loom.y) + 0.5 - lead) * 1.5707963);
    vec2 crown = pow(max(sin(3.1415927 * fract(loom)), vec2(0.0)), vec2(0.70));
    vec2 yarn = crown * (0.27 + 0.73 * vec2(warpLift, weftLift));
    float warpOnTop = smoothstep(-0.12, 0.12, yarn.x - yarn.y);
    // Collapse individual yarns to their four-pick wale before the wale itself
    // averages into the dye. At grazing angles the foreshortened picks filter first.
    float fibre = 1.0 - smoothstep(0.18, 0.54, picksPerPixel);
    float twill = 1.0 - smoothstep(0.55, 1.65, picksPerPixel);
    float wale = cos((loom.y - lead) * 1.5707963);
    albedo *= 1.0 + mix(0.11 * wale * twill, 0.48 * (warpOnTop - 0.5), fibre);
    float height = 0.000256 * max(yarn.x, yarn.y);
    vec3 dpdx = dFdx(vRel), dpdy = dFdy(vRel);
    vec3 across = cross(dpdy, nn), along = cross(nn, dpdx);
    float det = dot(dpdx, across);
    nn = normalize(nn - fibre * sign(det) * (dFdx(height) * across + dFdy(height) * along) / max(abs(det), 1e-9));
  }
  float glow = vSurface.z;
  if (vRibbon.y >= 0.0) {
    // A brocaded edge and a sequence of lozenges woven down the silk.
    float x = abs(vRibbon.x), u = vRibbon.y;
    float aa = max(fwidth(x), 0.005);
    float border = 1.0 - smoothstep(0.023, 0.023 + aa, abs(x - 0.82));
    float piping = smoothstep(0.93 - aa, 0.96, x);
    float beat = abs(fract(u * 6.0 - 0.18) - 0.5);
    float diamond = x * 1.9 + beat * 3.8;
    float line = 1.0 - smoothstep(0.07, 0.07 + max(fwidth(diamond), 0.006), abs(diamond - 0.77));
    float star = 1.0 - smoothstep(0.18, 0.18 + fwidth(diamond), x * 1.45 + beat * 6.4);
    float thread = max(border, max(line, star));
    albedo = mix(albedo * (1.0 - 0.54 * piping), vec3(0.83, 0.49, 0.15), thread);
    metal = 0.04 + thread * 0.38;
    glow += (0.16 * line + 0.42 * star) * (0.7 + uSing);
  }
  ${LIT_AT('wp')}vec3 col = litSurface(albedo * (1.0 - metal * 0.44), nn, wp.y, shadow, ao);
  vec3 sun = sunLight(wp.y) * shadow;
  vec3 sky = skyLight(vec3(0.0, 1.0, 0.0));
  float behind = max(-dot(nn, uSunDir), 0.0);
  col += cloth * albedo * vec3(1.0, 0.57, 0.39) * sun * behind * 0.13 * pow(max(dot(view, uSunDir), 0.0), 2.0);
  float rim = pow(1.0 - max(-dot(view, nn), 0.0), 3.0);
  float lobe = pow(max(dot(nn, normalize(uSunDir - view)), 0.0), mix(96.0, 10.0, rough));
  col += (0.023 + metal * albedo) * sun * lobe * (1.0 - rough * 0.72);
  col += metal * albedo * skyLight(reflect(view, nn)) * (0.46 + rim * 0.72) * ao;
  col += rim * (sun * pow(max(dot(view, uSunDir), 0.0), 2.0) * 0.07 + sky * 0.05) * (0.4 + albedo);
  col += albedo * vec3(0.03, 0.04, 0.07) * uNight * (1.0 + rim * 5.0);
  if (vMaterial == int(uCelestial.x) && vMaterial >= 0) {
    // A narrow wave moves along the embroidered sky chart as the instrument turns.
    float phase = 0.5 + 0.5 * cos(uPulse - vRest.y * 10.0 + vRest.x * 3.0);
    glow *= 0.88 + 1.25 * pow(phase, 6.0);
  }
  if (vMaterial == int(uCelestial.z) && vMaterial >= 0) glow *= 1.35 + 0.36 * uEclipse.w;
  col += albedo * glow * (0.80 + 1.25 * uNight + 1.8 * uSing + 0.85 * uRead);
  if (uEclipse.w > 0.0 && vMaterial != int(uCelestial.y)) {
    // Soft extended source; inverse-square falloff with a finite luminous radius.
    vec3 delta = uBasis * (uEclipse.xyz - vLocal);
    float r2 = dot(delta, delta);
    float facing = max(dot(nn, delta * inversesqrt(max(r2, 0.0001))), 0.0);
    col += albedo * vec3(1.0, 0.48, 0.18) * (0.20 + 0.80 * facing)
         * uEclipse.w * (0.016 / (0.024 + r2)) * (1.0 - smoothstep(0.11, 0.49, r2));
  }
  col += vec3(1.0, 0.62, 0.25) * edge * 3.0 * (1.0 - uAppear * 0.6);
  if (uOath.y > 0. || abs(uOath.x) > 0.) {
    vec3 tint = uOath.x < 0. ? vec3(1.,.14,.022) : vec3(.17,.78,1.);
    float pulse = .5+.5*cos(vRest.y*11.-uPulse);
    col += tint * (.16*abs(uOath.x)*metal*pulse + uOath.y*(.21*metal + rim*.59));
  }
  oColor = vec4(col, 1.0);
  oDist = -dist;
}`;

// A rotation into world space preserves the costume's asymmetric cut
// and winding. The Hart's crown shares this basis and the live head bone.
export const keeperBasis = h => [-Math.cos(h), 0, -Math.sin(h), 0, 1, 0, Math.sin(h), 0, -Math.cos(h)];

export class Wanderer {
  static async load(gl) {
    const hero = await HeroMesh.load(gl, URL_HERO);
    return new Wanderer(gl, hero);
  }

  constructor(gl, hero) {
    this.gl = gl;
    this.hero = hero;
    this.celestial = ['starlight', 'umbra', 'corona'].map(name => hero.header.materials.indexOf(name));
    this.eclipse = [0, 0, 0, 0];
    this.gesture = 0;
    this.songBlend = 0;
    this.clipFrame = 0;
    this.clipVelocity = 0;
    this.performSong = false;
    this.bodyWeight = 0;
    const gaits = hero.header.performance?.gaits;
    this.gait = gaits?.walk && gaits?.run ? new WizardGait(hero.header.performance) : null;
    this.bodyKeys = Object.fromEntries(Object.entries(hero.header.performance?.body ?? {}).map(([name, keys]) => {
      if (keys.length !== hero.header.performance.frames || keys.some(q => q.length !== 4 || !q.every(Number.isFinite))) {
        throw new Error(`Invalid wizard body track: ${name}`);
      }
      return [name, keys.map(Q.norm)];
    }));
    this.pulse = 0;
    this.orreryLean = 0;
    this.starSpeed = 0.14;
    this.starAngle = 0;
    this.bodyProgram = program(gl, 'wizard', WANDERER_VS(true), WANDERER_FS);
    this.bodyDepth = program(gl, 'wizard-shadow', WANDERER_VS(true), DEPTH_FS);
    this.clothProgram = program(gl, 'wizard-scarf', WANDERER_VS(false), WANDERER_FS);
    this.clothDepth = program(gl, 'wizard-scarf-shadow', WANDERER_VS(false), DEPTH_FS);
    this.HEM = HEM_COUNT;
    this.SCARF = 16;
    const spans = this.SCARF - 1 + Math.round(this.SCARF * 0.65) - 1;
    this.capacity = spans * 2 * (RIBBON_CROSS.length - 1) * 6 + 240;  // includes both leaves of the folio
    this.matrices = new Float32Array(hero.header.bones.length * 16);
    this.rig = hero.header.bones.map((bone) => {
      const joint = BONE_NAMES.indexOf(bone.name);
      const hem = /^hem[.](\d{2})$/.exec(bone.name);
      const tip = /^gore[.]tip[.](\d{2})$/.exec(bone.name);
      const chart = /^chart[.]tip[.](\d{2})$/.exec(bone.name);
      const cell = /^drape[.](\d{2})[.](\d{2})$/.exec(bone.name);
      const drape = cell ? Number(cell[1]) * DRAPE_COLS + Number(cell[2]) : -1;
      const instrument = bone.name === 'orrery' || bone.name === 'star';
      const clip = hero.header.performance;
      const keys = clip?.tracks[bone.name];
      let motion = null;
      if (keys) {
        if (keys.length !== clip.frames || keys.some(k => k.length !== 7 || !k.every(Number.isFinite))) {
          throw new Error(`Invalid wizard performance track: ${bone.name}`);
        }
        const parent = bone.name.startsWith('iris.') ? 'star' : 'chest';
        const pivot = heroToBody(hero.header.bones[hero.byName[parent]].head);
        const offset = sub(heroToBody(bone.head), pivot);
        motion = { parent, rest: offset, keys: keys.map(k => ({ t: add(offset, k), q: Q.norm(k.slice(3)) })) };
      }
      const sector = hem || tip || chart;
      if (joint < 0 && drape < 0 && !instrument && !motion && (!sector || Number(sector[1]) >= HEM_COUNT)) throw new Error(`Unknown wizard joint ${bone.name}`);
      return { name: bone.name, motion, joint, drape, hem: hem ? Number(hem[1]) : -1, tip: tip ? Number(tip[1]) : -1, chart: chart ? Number(chart[1]) : -1, head: heroToBody(bone.head), tail: heroToBody(bone.tail) };
    });
    if (this.gait) this.wool = new WizardWool(this.rig, this.rig[hero.byName.pelvis].head);
    const grid = this.rig.filter(b => b.drape >= 0).sort((a, b) => a.drape - b.drape);
    if (grid.length) this.drape = new WizardDrape(grid.map(b => b.head), {
      chest: this.rig[hero.byName.chest].head, pelvis: this.rig[hero.byName.pelvis].head,
    });
    this.rest = this.rig.reduce((offsets, bone) => {
      if (bone.joint >= 0) {
        const parent = this.hero.header.bones[this.hero.header.bones[this.hero.byName[bone.name]].parent];
        offsets[bone.joint] = parent ? sub(bone.head, heroToBody(parent.head)) : bone.head;
      }
      return offsets;
    }, []);
    this.pos = new Float32Array(this.capacity * 3);
    this.nor = new Float32Array(this.capacity * 3);
    this.col = new Float32Array(this.capacity * 4);
    this.uv = new Float32Array(this.capacity * 2);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    this.buffers = [[0, 3], [1, 3], [2, 4], [3, 2]].map(([loc, size]) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, this.capacity * size * 4, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      return b;
    });
    gl.bindVertexArray(null);
    this.vao = vao;
    this.hem = null;
    this.scarf = null;
    this.last = null;
    this.gp = 0;
    this.lastPhase = null;
  }

  // Joint angles for this moment.
  pose(w, time) {
    const t = w.t || 0;
    const a = { pelvis: [0, 0, 0], drop: 0, chest: [0, 0, 0], head: [0, 0, 0], arm: [[0, 0, 0.12], [0, 0, -0.12]], fore: [0, 0], twist: [0, 0], thigh: [0, 0], shin: [0, 0], spread: [0, 0], book: 0, sing: 0 };
    const breath = Math.sin(time * 1.7);
    let d = this.lastPhase === null ? 0 : w.phase - this.lastPhase;
    d -= Math.round(d);
    this.lastPhase = w.phase;
    this.gp = this.gait ? w.phase : this.gp + d;
    const gp = this.gp;
    const lean = -(w.lean || 0);
    const legIK = (duty, sweep, lift, bob) => {
      // Feet planted while in stance (stride: 1.5 m of travel per cycle), lifted through the swing.
      for (let i = 0; i < 2; i++) {
        const phi = fract(gp + i * 0.5);
        let fy = 0, fz = 0;
        if (phi < duty) fz = sweep * (0.5 - phi / duty);
        else { const s = (phi - duty) / (1 - duty); fz = sweep * (-0.5 + sstep(0, 1, s)); fy = lift * Math.sin(Math.PI * s); }
        const hipY = HIP_Y + a.drop;
        const dy = fy - hipY + 0.06, dz = fz;
        const dist = clamp(Math.hypot(dy, dz), 0.2, (THIGH + SHIN) * 0.999);
        const base = Math.atan2(dz, -dy);
        const k = Math.acos(clamp((THIGH * THIGH + dist * dist - SHIN * SHIN) / (2 * THIGH * dist), -1, 1));
        a.thigh[i] = base + k + a.pelvis[0];
        a.shin[i] = -2 * k * 0.95 - 0.02;
      }
      a.drop -= bob;
    };
    switch (this.gait && (w.anim === 'walk' || w.anim === 'run') ? 'idle' : w.anim) {
      case 'walk': {
        a.drop = -0.02 - 0.025 * Math.cos(TAU * 2 * gp);
        a.pelvis = [0.06, 0.08 * Math.sin(TAU * gp), lean * 0.15];
        legIK(0.62, 0.62 * 1.5, 0.13, 0);
        for (let i = 0; i < 2; i++) {
          const sw = Math.sin(TAU * (gp + i * 0.5));
          a.arm[i] = [-0.45 * sw, 0, (i ? -1 : 1) * 0.1];
          a.fore[i] = -0.25 - 0.2 * Math.max(sw, 0);
        }
        a.chest = [0.04, -0.12 * Math.sin(TAU * gp), 0];
        a.head = [-0.04, 0.06 * Math.sin(TAU * gp), 0];
        break;
      }
      case 'run': {
        a.drop = -0.05 + 0.045 * Math.sin(TAU * 2 * gp + 0.6);
        a.pelvis = [0.22, 0.12 * Math.sin(TAU * gp), lean * 0.3];
        legIK(0.36, 0.36 * 2.5, 0.32, 0);
        for (let i = 0; i < 2; i++) {
          const sw = Math.sin(TAU * (gp + i * 0.5));
          a.arm[i] = [-0.85 * sw - 0.15, 0, (i ? -1 : 1) * 0.12];
          a.fore[i] = -1.45 + 0.25 * sw;
        }
        a.chest = [0.08, -0.2 * Math.sin(TAU * gp), 0];
        a.head = [-0.22, 0, 0];
        break;
      }
      case 'jump': {
        const k = sstep(0, 0.25, t);
        a.pelvis = [0.12 * k, 0, 0];
        a.thigh = [1.25 * k, 0.75 * k];
        a.shin = [-1.9 * k, -1.2 * k];
        a.arm = [[-2.2 * k, 0, 0.5], [-2.2 * k, 0, -0.5]];
        a.fore = [-0.3, -0.3];
        a.head = [0.25 * k, 0, 0];
        break;
      }
      case 'fall': {
        const f = Math.sin(t * 9);
        a.pelvis = [-0.15, 0, 0.1 * Math.sin(t * 3)];
        a.thigh = [0.4 + 0.25 * f, 0.15 - 0.25 * f];
        a.shin = [-0.6, -0.9];
        a.arm = [[-2.6 + 0.3 * f, 0, 0.9], [-2.6 - 0.3 * f, 0, -0.9]];
        a.fore = [-0.4, -0.4];
        a.head = [0.4, 0, 0];
        break;
      }
      case 'swim': {
        // Breaststroke, the body laid along the water.
        const s = fract(time * 0.8);
        const pull = Math.sin(TAU * s);
        a.pelvis = [1.35, 0, 0];
        a.drop = -0.72;
        a.arm = [[-2.6 + 1.2 * Math.max(pull, 0), 0, 0.3 + 0.9 * Math.max(pull, 0)], [-2.6 + 1.2 * Math.max(pull, 0), 0, -0.3 - 0.9 * Math.max(pull, 0)]];
        a.fore = [-0.4 * Math.max(-pull, 0) - 0.1, -0.4 * Math.max(-pull, 0) - 0.1];
        const kick = Math.max(Math.sin(TAU * s + 2.2), 0);
        a.thigh = [-0.1 - 0.5 * kick, -0.1 - 0.5 * kick];
        a.shin = [-1.6 * kick, -1.6 * kick];
        a.spread = [0.35 * kick, 0.35 * kick];
        a.head = [-1.1, 0, 0];
        break;
      }
      case 'read': {
        // Head bowed over the glyphs; one hand raised to trace them.
        a.head = [0.45 + 0.04 * Math.sin(time * 0.7), 0.15 * Math.sin(time * 0.31), 0];
        a.chest = [0.12, 0, 0];
        const trace = Math.sin(time * 1.3);
        a.arm = [[-0.85, 0.08, 0.20], [-1.02 + 0.14 * trace, -0.15, -0.26]];
        a.fore = [-1.24, -0.73 + 0.14 * Math.sin(time * 1.3 - 0.42)];
        a.twist = [-0.43, 0.30 + 0.26 * trace];
        a.book = 1;
        break;
      }
      case 'hurt': {
        const hit = Math.exp(-t * 3.5);
        a.pelvis = [-0.25 * hit, 0, 0.2 * hit];
        a.chest = [-0.35 * hit + 0.25 * (1 - hit), 0, -0.15 * hit];
        a.head = [0.35 * (1 - hit) - 0.3 * hit, 0.2 * hit, 0];
        a.drop = -0.12 * (1 - hit) - 0.05;
        a.thigh = [0.35, -0.15];
        a.shin = [-0.7, -0.35];
        a.arm = [[-0.6, 0.4, 0.5], [-0.9 * hit - 0.3, 0, -0.9 * hit - 0.1]];
        a.fore = [-1.6, -0.5];
        break;
      }
      // ---- the wizard that fights (Unbound; src/sim/wanderer.js sets these four and nothing else does)
      case 'dodge': {
        // A roll over one shoulder: tucked small, once right round, and up out of it.
        const k = sstep(0, 0.3, t), tuck = Math.sin(Math.PI * clamp(t / 0.34));
        a.pelvis = [TAU * k, 0, 0.25 * tuck];
        a.drop = -0.62 * tuck;
        a.chest = [0.75 * tuck, 0, 0];
        a.head = [0.7 * tuck, 0, 0];
        a.thigh = [0.3 + 1.75 * tuck, 0.3 + 1.6 * tuck];
        a.shin = [-0.5 - 1.7 * tuck, -0.5 - 1.6 * tuck];
        a.arm = [[-0.9 * tuck, 0, 0.25], [-0.9 * tuck, 0, -0.25]];
        a.fore = [-1.9 * tuck - 0.3, -1.9 * tuck - 0.3];
        break;
      }
      case 'glide': {
        // Laid out on the air, arms wide, the robes taking the wind.
        const sway = Math.sin(t * 2.3);
        a.pelvis = [1.02 + 0.04 * sway, 0, lean * 0.5 + 0.05 * Math.sin(t * 1.6)];
        a.drop = -0.2;
        a.chest = [-0.22, 0, 0];
        a.head = [-0.72, 0, 0];
        a.arm = [[-0.18, -0.25, 1.42 + 0.06 * sway], [-0.18, 0.25, -1.42 + 0.06 * sway]];
        a.fore = [-0.16, -0.16];
        a.thigh = [-0.16 + 0.05 * sway, -0.05 - 0.05 * sway];
        a.shin = [-0.32, -0.5];
        a.spread = [0.1, 0.1];
        break;
      }
      case 'landed': {
        // Come down from a height: on one knee, a hand to the ground, and up again.
        const k = Math.exp(-t * 3.2);
        a.drop = -0.4 * k - 0.04;
        a.pelvis = [0.3 * k, 0, 0];
        a.chest = [0.42 * k, 0, 0];
        a.head = [-0.3 * k, 0, 0];
        a.thigh = [1.45 * k + 0.05, 0.2 * k - 0.05];
        a.shin = [-1.75 * k - 0.1, -1.6 * k - 0.05];
        a.arm = [[-0.7 * k, 0, 0.3], [-0.2 * k, 0, -0.75 * k - 0.12]];
        a.fore = [-0.5 - 0.5 * k, -0.3];
        break;
      }
      case 'down': {
        // Struck down: the knees go, and it lies where it fell.
        const k = sstep(0, 0.5, t), lie = sstep(0.18, 0.7, t);
        a.pelvis = [-1.5 * lie + 0.25 * k * (1 - lie), 0, 0.14 * lie];
        a.drop = -0.5 * k - 0.36 * lie;
        a.chest = [0.3 * k * (1 - lie) - 0.05 * lie, 0.2 * lie, 0];
        a.head = [0.5 * k * (1 - lie) - 0.2 * lie, 0.5 * lie, 0];
        a.thigh = [1.1 * k * (1 - lie) + 0.12 * lie, 0.8 * k * (1 - lie) + 0.42 * lie];
        a.shin = [-1.9 * k * (1 - lie) - 0.15 * lie, -1.5 * k * (1 - lie) - 0.75 * lie];
        a.arm = [[-0.4 * k - 1.2 * lie, 0, 0.3 + 0.95 * lie], [-0.2 * k - 0.3 * lie, 0, -0.3 - 0.75 * lie]];
        a.fore = [-0.6 * k + 0.25 * lie, -0.9 * k + 0.4 * lie];
        a.spread = [0.18 * lie, 0.1 * lie];
        break;
      }
      default: {
        // Still: breathing, the weight on one leg, the head turning to look.
        a.drop = -0.01 + 0.004 * breath;
        a.pelvis = [0, 0, 0.04 + 0.01 * Math.sin(time * 0.3)];
        a.chest = [-0.02 * breath, 0.05 * Math.sin(time * 0.23), -0.03];
        // She sights the eclipse, lifts her hand beneath it, then lets it drift away.
        // The eyes lead, the wrist follows the elbow and relaxes last.
        const tend = (offset) => sstep(0.16, 0.92, 0.5 + 0.5 * Math.cos(time * 0.69 + offset));
        const lift = tend(-0.36), gaze = tend(0.02), palm = tend(-0.62);
        a.head = [0.06 - 0.28 * gaze, 0.53 * gaze + 0.10 * Math.sin(time * 0.43), 0];
        a.chest[1] += 0.12 * lift;
        a.chest[2] -= 0.045 * lift;
        a.thigh = [0.04, -0.06];
        a.shin = [-0.08, -0.02];
        a.arm = [[0.09, -0.09, 0.14 + 0.012 * breath], [0.03 - 0.67 * lift, 0.28 * lift, -0.14 - 0.49 * lift]];
        a.fore = [-0.35, -0.33 - 1.97 * palm];
        a.twist = [-0.09, 0.78 * palm];
      }
    }
    a.sing = this.songBlend * (0.80 + 0.20 * Math.sin(time * 0.9));
    if (w.hero && w.anim !== 'hurt' && w.anim !== 'dodge') cast(a, w.hero);
    return a;
  }

  // Bone frames (rotation and origin) in body space.
  bones(a, w, dt) {
    const B = [];
    const axis = Q.axis, compose = Q.mul;
    const arm = ([x, y, z]) => compose(axis(Z, -z), compose(axis(Y, y), axis(X, x)));
    const joints = [
      compose(axis(Y, a.pelvis[1]), compose(axis(Z, a.pelvis[2]), axis(X, a.pelvis[0]))),
      compose(axis(Y, a.chest[1]), compose(axis(Z, a.chest[2]), axis(X, a.chest[0]))),
      compose(axis(Y, a.head[1]), axis(X, a.head[0])),
      arm(a.arm[0]), arm(a.arm[1]),
      compose(axis(X, a.fore[0]), axis(Y, a.twist[0])), compose(axis(X, a.fore[1]), axis(Y, a.twist[1])),
      compose(axis(Z, -a.spread[0]), axis(X, -a.thigh[0])), compose(axis(Z, a.spread[1]), axis(X, -a.thigh[1])),
      axis(X, -a.shin[0]), axis(X, -a.shin[1]), Q.identity(), Q.identity(),
    ];
    // Ease the separate jump, falling and landing silhouettes. The two cyclic
    // actions already transfer continuously at the same point in the stride.
    const mode = ['walk', 'run', 'idle', 'sing'].includes(w?.anim) ? 'standing' : w?.anim;
    if (this.gait && this.lastBase && this.poseMode !== mode) {
      this.poseFrom = this.lastBase;
      this.poseTime = 0;
    }
    this.poseMode = mode;
    if (this.poseFrom) {
      this.poseTime += dt;
      const blend = sstep(0, 0.14, this.poseTime);
      for (let i = 0; i < joints.length; i++) joints[i] = Q.slerp(this.poseFrom.joints[i], joints[i], blend);
      a.drop = this.poseFrom.drop + (a.drop - this.poseFrom.drop) * blend;
      if (blend >= 1) this.poseFrom = null;
    }
    if (this.gait) this.lastBase = { joints, drop: a.drop };
    const blend = this.bodyWeight;
    const frame = Math.floor(this.clipFrame), fraction = this.clipFrame - frame;
    for (let i = 0; i < this.rest.length; i++) {
      const name = BONE_NAMES[i], keys = this.bodyKeys[name];
      let local = { q: joints[i], t: i === 0 ? [0, a.drop, 0] : [0, 0, 0] };
      const gaitWeight = this.gait ? Math.max(this.gait.weight, i === 0 || i > 6 ? this.gait.landing : 0) : 0;
      if (gaitWeight) {
        const key = this.gait.sample(name);
        const carryingBook = w.anim === 'read' && i > 0 && i < 7;
        const weight = a.cast && i > 0 && i < 7 ? gaitWeight * (1 - a.cast) : gaitWeight;
        if (key && !carryingBook) local = { ...mixPose(local, key, weight) };
        if (i === 0) local.q = compose(axis(Z, -(w.lean || 0) * this.gait.weight * 0.14), local.q);
      }
      if (keys && blend > 0) {
        const sampled = fraction ? Q.slerp(keys[frame], keys[Math.min(frame + 1, keys.length - 1)], fraction) : keys[frame];
        local.q = blend >= 1 ? sampled : Q.slerp(local.q, sampled, blend);
      }
      const p = PARENT[i], t = add(this.rest[i], local.t);
      B[i] = p < 0 ? { t, q: local.q } : { t: add(B[p].t, Q.rotate(B[p].q, t)), q: compose(B[p].q, local.q) };
    }
    if (this.gait) this.gait.plant(B, w);
    for (const b of B) b.R = rotation3(b.q);
    return B;
  }

  simulate(dt, w, B, wind) {
    const vel = [w.vx ?? Math.sin(w.heading) * w.speed, 0, w.vz ?? -Math.cos(w.heading) * w.speed];
    // Apparent wind in body space (the simulation runs in a frame that moves with the figure).
    const c = Math.cos(w.heading), s = Math.sin(w.heading);
    const toBody = (v) => [-c * v[0] - s * v[2], v[1], s * v[0] - c * v[2]];
    const air = toBody([wind[0] - vel[0], 0, wind[1] - vel[2]]);
    this.wool?.update(this.gait, w, B, air, dt);
    const falling = w.anim === 'fall' ? 6 : w.anim === 'jump' ? 2.5 : 0;
    air[1] += falling;
    const gust = len(air);
    const ambient = toBody([wind[0], 0, wind[1]]);
    const strideAir = sub(air, ambient);
    const H = this.HEM, N = this.SCARF;
    // Hem targets: a ring below the pelvis; the front panels go with the legs, the knees push out.
    const target = [], panelAir = [];
    const kneeAt = (b) => add(B[b].t, mv(B[b].R, [0, -0.02, 0.07]));
    const footAt = (b) => add(B[b].t, mv(B[b].R, [0, -SHIN + 0.1, 0.03]));
    const knees = [kneeAt(9), kneeAt(10)];
    const feet = [footAt(9), footAt(10)];
    for (let i = 0; !this.wool && i < H; i++) {
      const ang = (i / H) * TAU;
      const dir = [Math.sin(ang), 0, Math.cos(ang)];
      // The fitted leg supports the windward panel. Let crosswinds billow the
      // leeward gores, while the travelling hem still trails with each stride.
      const pressure = Math.max(0, ambient[0] * dir[0] + ambient[2] * dir[2]);
      panelAir.push(add(strideAir, scl(dir, pressure)));
      let p = add(B[0].t, mv(B[0].R, [dir[0] * 0.38, -0.5, dir[2] * 0.32 - 0.03]));
      // Each front panel follows its leg forward and back.
      for (const [k, sgn] of [[0, -1], [1, 1]]) {
        const wgt = sstep(0.1, 0.8, sgn * dir[0]) * sstep(-0.3, 0.6, dir[2]);
        p = add(p, [0, Math.max(feet[k][1] - 0.1, 0) * wgt * 0.5, (knees[k][2] - 0.02) * wgt * 0.9]);
      }
      for (const k of knees) {
        const d = sub(p, k);
        d[1] *= 0.4;
        const l = len(d);
        if (l < 0.19) p = add(p, scl(nrm(d), (0.19 - l) * 0.9));
      }
      target.push(p);
    }
    const anchor = add(B[1].t, mv(B[1].R, [-0.059, 0.411, -0.119]));
    const anchor2 = add(B[1].t, mv(B[1].R, [-0.022, 0.408, -0.127]));
    const tails = [[N, 0.09, 0], [Math.round(N * 0.65), 0.085, 2.1]];
    if (!this.hem) {
      this.hem = target.map((p) => ({ p: [...p], o: [...p] }));
      this.scarf = tails.map(([n, seg], t) => Array.from({ length: n }, (_, i) => {
        const p = add(t ? anchor2 : anchor, [t * 0.03, -i * seg * 0.7, -i * seg * 0.7]);
        return { p, o: [...p] };
      }));
    }
    const steps = Math.min(Math.ceil(dt / (1 / 120)), 24);
    const h = steps ? dt / steps : 0;
    const previousPins = this.scarf.map(chain => chain[0].p);
    const scarfDamping = Math.exp(-8.7*h);
    for (let n = 0; n < steps; n++) {
      const T = this.time || 0;
      // Hem: springy cloth reaching for its place, lifted and rippled by the air.
      this.hem.forEach((q, i) => {
        const v = sub(q.p, q.o);
        q.o = q.p;
        const toT = sub(target[i], q.p);
        const ripple = Math.sin(T * 3.1 + i * 0.9) * (0.4 + gust * 0.25);
        const acc = add(scl(toT, 140), add(scl(panelAir[i], 1.4), [0, -2 + ripple * 0.5, ripple * 0.3]));
        q.p = add(q.p, add(scl(v, 0.9), scl(acc, h * h)));
      });
      // Scarf tails: chains carried on the air, with waves running down them.
      tails.forEach(([cnt, seg, ph], t) => {
        const sc = this.scarf[t];
        const endPin = t ? anchor2 : anchor;
        sc[0].p = add(previousPins[t], scl(sub(endPin, previousPins[t]), (n+1)/steps));
        sc[0].o = sc[0].p;
        for (let i = 1; i < cnt; i++) {
          const q = sc[i];
          const v = scl(sub(q.p, q.o), h/(q.h || h));
          q.o = q.p;
          q.h = h;
          const k = i / cnt;
          const wave = Math.sin(T * 5.2 + ph - i * 0.6) * (1.2 + gust * 0.5) * (0.3 + k);
          const flick = Math.sin(T * 9.1 + ph * 3 + i * 1.3) * (0.3 + gust * 0.25) * k;
          const acc = add(scl(air, 1.3 + k * 0.6), [wave * 0.8 + flick, -4.2 + wave * 1.6, flick * 0.5]);
          if (this.wool) {
            acc[0] += k*(this.wool.acceleration[0]*0.48 - this.wool.turn*q.p[2]*2.8);
            acc[2] += k*(this.wool.acceleration[2]*0.48 + this.wool.turn*q.p[0]*2.8);
          }
          q.p = add(q.p, add(scl(v, scarfDamping), scl(acc, h * h)));
        }
        for (let it = 0; it < 5; it++) {
          for (let i = 1; i < cnt; i++) {
            const a = sc[i - 1].p, b = sc[i].p;
            const d = sub(b, a);
            const l = len(d) || 1e-6;
            const kk = (l - seg) / l;
            if (i === 1) sc[i].p = sub(b, scl(d, kk));
            else { sc[i - 1].p = add(a, scl(d, kk * 0.5)); sc[i].p = sub(b, scl(d, kk * 0.5)); }
          }
          // Keep the cloth outside the body and robe.
          for (let i = 2; i < cnt; i++) {
            const q = sc[i].p;
            const dx = q[0] - B[1].t[0], dz = q[2] - B[1].t[2] + 0.02;
            const r = Math.hypot(dx, dz * 1.2);
            const need = q[1] > B[1].t[1] - 0.6 && q[1] < B[1].t[1] + 0.5 ? 0.26 : q[1] > 0.1 ? 0.36 : 0;
            if (r < need) {
              const kk = need / (r || 1e-3);
              sc[i].p = [B[1].t[0] + dx * kk, q[1], B[1].t[2] - 0.02 + dz * kk];
            }
            if (sc[i].p[1] < 0.02) sc[i].p[1] = 0.02;
          }
        }
        // Silk has little longitudinal stretch. Finish the constraints from
        // the pinned nape outwards so an abrupt cast or turn cannot lengthen it.
        for (let i=1; i<cnt; i++) {
          const a = sc[i-1].p, free = sc[i].p;
          const p = add(a,scl(nrm(sub(free,a)),seg));
          if (w.groundAt && p[1] < 0.46) {
            const floor = w.groundAt(w.x-c*p[0]+s*p[2], w.z-s*p[0]-c*p[2]) - w.y;
            p[1] = Math.max(floor+0.02,p[1]);
          }
          sc[i].p = p;
        }
      });
      this.time = T + h;
    }
  }

  build(a, B) {
    let n = 0;
    const { pos, nor, col } = this;
    const put = (p, nn, c, g, x = 0, u = -1) => {
      this.uv[n * 2] = x; this.uv[n * 2 + 1] = u;
      pos[n * 3] = p[0]; pos[n * 3 + 1] = p[1]; pos[n * 3 + 2] = p[2];
      nor[n * 3] = nn[0]; nor[n * 3 + 1] = nn[1]; nor[n * 3 + 2] = nn[2];
      col[n * 4] = c[0]; col[n * 4 + 1] = c[1]; col[n * 4 + 2] = c[2]; col[n * 4 + 3] = g;
      n++;
    };
    const T = this.time || 0;
    this.scarf.forEach((chain, tail) => {
      // Interpolate the simulated spine; the folded silk and its woven ornament share one surface.
      const spine = [];
      for (let i = 0; i < chain.length - 1; i++) {
        const p = chain[i].p, q = chain[i + 1].p;
        const before = chain[Math.max(0, i - 1)].p, after = chain[Math.min(chain.length - 1, i + 2)].p;
        spine.push(p, sub(scl(add(p, q), 0.5625), scl(add(before, after), 0.0625)));
      }
      spine.push(chain.at(-1).p);
      let side = [1, 0, 0];
      const rows = spine.map((p, i) => {
        const u = i / (spine.length - 1);
        const tangent = nrm(sub(spine[Math.min(i + 1, spine.length - 1)], spine[Math.max(0, i - 1)]));
        const projected = sub(side, scl(tangent, tangent[0] * side[0] + tangent[1] * side[1] + tangent[2] * side[2]));
        if (len(projected) > 1e-4) side = nrm(projected);
        const twist = 0.18 + tail * 0.48 + u * (0.6 * Math.sin(u * 6.2 - T * 1.45 + tail) + 0.27);
        const across = add(scl(side, Math.cos(twist)), scl(cross(tangent, side), Math.sin(twist)));
        const face = nrm(cross(tangent, across));
        const width = (tail ? 0.049 : 0.064) * (0.65 + 0.35 * sstep(0, 0.24, u)) * (1 - 0.42 * sstep(0.77, 1, u));
        return RIBBON_CROSS.map(x => {
          const edgeRoll = 0.0032 * Math.exp(-((Math.abs(x) - 0.91) ** 2) / 0.006);
          const fold = width * (0.24 + 0.15 * Math.sin(u * 15 - T * 3 + tail)) * (1 - x*x);
          const ridge = edgeRoll + fold + 0.002 * Math.sin(x * 5.4 + u * 8) * (1 - x*x);
          // The two bias-cut points flank a deep swallowtail notch.
          const notch = sstep(0.86, 1, u) * 0.075 * (1 - Math.abs(x));
          return add(add(p, scl(across, x * width)), add(scl(face, ridge), scl(tangent, -notch)));
        });
      });
      const normals = rows.map((row, i) => row.map((_, j) => nrm(cross(
        sub(rows[Math.min(i+1, rows.length-1)][j], rows[Math.max(i-1, 0)][j]),
        sub(row[Math.min(j+1, row.length-1)], row[Math.max(j-1, 0)]),
      ))));
      const silk = tail ? SCARF_DEEP : SCARF;
      const vertex = (i, j) => put(rows[i][j], normals[i][j], silk, 0, RIBBON_CROSS[j], i / (rows.length - 1));
      for (let i = 0; i < rows.length - 1; i++) {
        for (let j = 0; j < RIBBON_CROSS.length - 1; j++) {
          vertex(i,j); vertex(i+1,j); vertex(i,j+1);
          vertex(i,j+1); vertex(i+1,j); vertex(i+1,j+1);
        }
      }
    });
    if (a.book > 0) {
      // A palm-sized diptych: two bevelled brass leaves lined with vellum, tilted
      // toward the reader, with a little luminous star chart on each half.
      const hand = add(B[5].t, mv(B[5].R, [0, -FORE - 0.038, 0.033]));
      const cover = [0.17, 0.059, 0.027], gold = [0.55, 0.30, 0.080], page = [0.64, 0.50, 0.29], ink = [0.17, 0.29, 0.25];
      const point = (x, y, depth) => add(hand, mv(B[1].R, [x, 0.020 + y * 0.72 + Math.abs(x) * 0.25 + depth * 0.68, 0.020 + y * 0.68 - depth * 0.72]));
      const quad = (x0, x1, y0, y1, depth, pigment, glow = 0) => {
        const side = x0 + x1 >= 0 ? 1 : -1;
        const normal = mv(B[1].R, nrm([-0.24 * side, 0.68, -0.72]));
        for (const [x, y] of [[x0,y0],[x1,y0],[x0,y1],[x0,y1],[x1,y0],[x1,y1]]) put(point(x,y,depth), normal, pigment, glow);
      };
      for (const side of [-1,1]) {
        quad(side * 0.002, side * 0.115, -0.077, 0.077, -0.005, cover);
        quad(side * 0.004, side * 0.112, -0.073, 0.073, -0.002, gold);
        quad(side * 0.006, side * 0.109, -0.069, 0.069, 0, page);
        quad(side * 0.012, side * 0.014, -0.062, 0.062, 0.001, gold);
        for (let line = 0; line < 4; line++) {
          const y = -0.045 + 0.014 * line;
          quad(side * 0.024, side * (line === 3 ? 0.067 : 0.092), y, y + 0.0024, 0.0015, ink);
        }
        quad(side * 0.047, side * 0.078, 0.034, 0.039, 0.0015, gold, 0.74);
        quad(side * 0.060, side * 0.065, 0.024, 0.051, 0.0016, gold, 0.74);
      }
    }
    return n;
  }

  // The two arms of the instrument share a suspension point. The frame yaws in
  // the wake of a turn; reading draws the needle upright and singing sets it spinning.
  instrumentPose(B, a, w, dt) {
    const pivot = this.rig[this.hero.byName.orrery];
    if (!pivot) return null;
    const chest = B[1], rest = this.rig[this.hero.byName.chest].head;
    const time = this.time || 0;
    const spring = 1 - Math.exp(-Math.min(dt, 0.1) * 5);
    const turn = this.orreryHeading === undefined || dt <= 0 ? 0
      : Math.atan2(Math.sin(w.heading - this.orreryHeading), Math.cos(w.heading - this.orreryHeading)) / dt;
    this.orreryHeading = w.heading;
    const drive = clamp(w.speed / 7.6, 0, 1);
    this.orreryLean += (clamp(turn * 0.065 - (w.lean || 0) * 0.35, -0.30, 0.30) - this.orreryLean) * spring;
    this.starSpeed += (0.14 + drive * 0.38 + a.sing * 2.8 + a.book * 0.82 - this.starSpeed) * spring;
    this.starAngle = (this.starAngle + dt * this.starSpeed) % TAU;
    const lift = 0.011 * Math.sin(time * 1.63) + drive * 0.010 * Math.cos(TAU * this.gp) + a.sing * 0.037;
    const swing = this.orreryLean + 0.082 * Math.sin(time * 0.62) + drive * 0.055 * Math.sin(TAU * this.gp);
    const yaw = 0.15 * Math.sin(time * 0.39 + 0.38) - this.orreryLean * 0.65;
    const R = mm(chest.R, mm(ry(yaw), mm(rx(-drive * 0.16 - 0.06 * Math.sin(time * 0.72)), rz(swing))));
    const t = add(chest.t, mv(chest.R, add(sub(pivot.head, rest), [0, lift, -drive * 0.023])));
    this.gesture += (Math.max(a.sing, a.book * 0.8) - this.gesture) * spring;
    this.pulse = (this.pulse + dt * (1.6 + this.gesture * 4.5 + drive * 0.8)) % TAU;
    this.eclipse = [...t, 0.63 + this.gesture * (0.70 + 0.40 * Math.sin(this.pulse))];
    const star = this.rig[this.hero.byName.star];
    return { orrery: { R, t }, star: star && {
      R: mm(R, mm(rz(this.starAngle), ry(0.10 * Math.sin(time * 1.1) + 0.28 * a.sing))),
      t: add(t, mv(R, sub(star.head, pivot.head))),
    } };
  }

  // Advance the actual Blender action at its authored rate. A bounded acceleration
  // preserves the current phase and momentum when R is released and pressed again.
  advancePerformance(anim, dt) {
    const singing = anim === 'sing';
    if (singing) this.performSong = true;
    else if (anim !== 'idle' || this.clipFrame === 0) this.performSong = false;
    this.songBlend += ((singing ? 1 : 0) - this.songBlend) * (1 - Math.exp(-dt * (singing ? 5.5 : 3.8)));
    const clip = this.hero.header.performance;
    if (!clip) return;
    const end = clip.frames - 1;
    const goal = singing ? end : anim === 'read' ? end * 0.36 : 0;
    const acceleration = clip.fps * 10.5;
    const steps = Math.ceil(dt * 120);
    for (let i = 0; i < steps; i++) {
      const h = dt / steps, distance = goal - this.clipFrame;
      const desired = Math.sign(distance) * Math.min(clip.fps, Math.sqrt(2 * acceleration * Math.abs(distance)));
      this.clipVelocity += clamp(desired - this.clipVelocity, -acceleration * h, acceleration * h);
      const increment = this.clipVelocity * h;
      if (Math.abs(increment) >= Math.abs(distance) && distance * increment >= 0) {
        this.clipFrame = goal;
        this.clipVelocity = 0;
      } else {
        this.clipFrame = clamp(this.clipFrame + increment, 0, end);
      }
    }
    const weight = this.performSong ? sstep(0, end * 0.20, this.clipFrame) : 0;
    this.bodyWeight += clamp(weight - this.bodyWeight, -dt * 6.5, dt * 6.5);
  }

  poseMesh(B, instrument) {
    const frame = Math.floor(this.clipFrame), fraction = this.clipFrame - frame;
    this.rig.forEach(({ name, joint, hem, tip, chart, drape, head, motion }, i) => {
      let b = instrument?.[name] || B[joint < 0 ? 0 : joint];
      if (drape >= 0) {
        const cell = this.drape.pose[drape];
        b = { R: rotation3(cell.q), t: cell.t };
      }
      if (motion) {
        const parent = motion.parent === 'star' ? instrument.star : B[1];
        const from = motion.keys[frame], to = motion.keys[Math.min(frame + 1, motion.keys.length - 1)];
        let q = fraction ? Q.slerp(from.q, to.q, fraction) : from.q;
        let offset = fraction ? from.t.map((v, k) => v + fraction * (to.t[k] - v)) : from.t;
        if (this.gait?.weight && motion.parent === 'chest') {
          const key = this.gait.sample(name);
          if (key) {
            const w = this.gait.weight * (1 - sstep(0, this.hero.header.performance.frames * 0.25, this.clipFrame));
            q = Q.slerp(q, key.q, w);
            offset = offset.map((v, k) => v + w * (motion.rest[k] + key.t[k] - v));
          }
        }
        b = { R: mm(parent.R, rotation3(q)), t: add(parent.t, mv(parent.R, offset)) };
      }
      let t;
      if ((hem >= 0 || tip >= 0 || chart >= 0) && this.wool) {
        const panel = chart >= 0 ? this.wool.panels[chart].chart : tip >= 0 ? this.wool.panels[tip].tip : this.wool.panels[hem];
        b = { R: rotation3(panel.q), t: panel.t };
        t = sub(b.t, mv(b.R,head));
      } else if (hem >= 0) {
        // Move each authored panel by the simulated offset at its corresponding hem anchor.
        // The width, pleats and asymmetric lengths in the modelling file survive at rest.
        const angle = TAU * hem / this.HEM;
        const anchor = [Math.sin(angle) * 0.38, HIP_Y - 0.5, Math.cos(angle) * 0.32 - 0.03];
        t = sub(this.hem[hem].p, mv(b.R, anchor));
      } else {
        t = sub(b.t, mv(b.R, head));
      }
      const r = b.R;
      this.matrices.set([-r[0], -r[1], -r[2], 0, r[3], r[4], r[5], 0,
        -r[6], -r[7], -r[8], 0, ...t, 1], i * 16);
    });
    this.hero.setBones(this.matrices);
  }

  prepare(w, dt, time) {
    // A jump in position (teleport, transformation) restarts the cloth.
    if (this.last && Math.hypot(w.x - this.last[0], w.z - this.last[2]) > 6) {
      this.hem = null; this.scarf = null;
      this.wool?.reset();
      this.gait?.resetContacts();
    }
    this.last = [w.x, w.y, w.z];
    this.advancePerformance(w.anim, dt);
    this.gait?.advance(w, dt);
    const a = this.pose(w, time);
    const B = this.bones(a, w, dt);
    if (w.hero?.shot || w.hero?.charge > 0 || w.hero?.counter) {
      // Use the posed hand after the gait, gesture and cast have blended.
      // Only this picture gets an attachment. Gameplay never reads the rig.
      const arm = B[w.hero.combo === 1 ? 5 : 6];
      const [x, y, z] = add(arm.t, mv(arm.R, [0, -FORE - .095, .033]));
      const c = Math.cos(w.heading), s = Math.sin(w.heading);
      w.palm = [w.x - c*x + s*z, w.y + y, w.z - s*x - c*z];
    }
    if (this.drape) {
      const wind = w.wind || [0,0];
      const ground = w.groundAt ? (x,z) => w.groundAt(-x,-z) : null;
      this.drape.update(dt, {pelvis:B[0],chest:B[1],uppers:B.slice(3,5),forearms:B.slice(5,7),
        thighs:B.slice(7,9),shins:B.slice(9,11),feet:B.slice(11,13)}, [-w.x,w.y,-w.z],w.heading,[-wind[0],0,-wind[1]],ground);
    }
    this.simulate(this.hem ? dt : 0, w, B, w.wind || [0, 0]);
    this.poseMesh(B, this.instrumentPose(B, a, w, dt));
    const n = this.build(a, B);
    this.count = n;
    this.sing = a.sing;
    this.read = a.book;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[0]);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.pos, 0, n * 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[1]);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.nor, 0, n * 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[2]);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.col, 0, n * 4);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[3]);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.uv, 0, n * 2);
  }

  draw(frame, view, depth = false) {
    const w = view.wanderer, cam = view.camera.pos;
    const h = w.heading;
    const uniforms = {
      uOffset: [w.x - cam[0], w.y - cam[1], w.z - cam[2]],
      uBasis: keeperBasis(h),
      uAppear: w.appear ?? 1, uSing: this.sing, uRead: this.read, uEclipse: this.eclipse, uPulse: this.pulse, uCelestial: this.celestial,
      uOath: [w.oath === 'mercy' ? 1 : w.oath === 'thorn' ? -1 : 0, w.hero ? Math.max(w.hero.flare, this.sing * 0.75) : 0],
    };
    (depth ? this.bodyDepth : this.bodyProgram).use(frame, uniforms, { uBones: this.hero.bones });
    this.hero.draw();
    (depth ? this.clothDepth : this.clothProgram).use(frame, uniforms);
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, this.count);
    gl.bindVertexArray(null);
  }
}
