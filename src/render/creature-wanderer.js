// The wanderer: the player's human form. A hooded traveller in a long robe, with a scarf
// that streams behind on the wind. The body is posed and skinned here in JavaScript (one
// figure, a few thousand vertices); the robe's hem and the scarf are simulated, so they
// swing, trail and settle. Writes negative distance, like the bird, so the filter keeps it sharp.
import { program } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL, WORLD_GLSL } from '../shaders/world.js';
import { BIOME_GLSL } from '../shaders/biome.js';

const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const fract = (x) => x - Math.floor(x);

// Colours (linear): a deep, quiet crimson; thin worn gold; dark wrapped cloth and leather.
const ROBE = [0.15, 0.026, 0.022];
const ROBE_FOLD = [0.075, 0.012, 0.011];
const ROBE_IN = [0.045, 0.009, 0.008];
const GOLD = [0.50, 0.32, 0.085];
const WRAP = [0.045, 0.039, 0.034];
const WRAP_LIGHT = [0.095, 0.08, 0.062];
const BOOT = [0.055, 0.036, 0.024];
const SKIN = [0.012, 0.01, 0.009];
const SCARF = [0.58, 0.33, 0.06];
const SCARF_DEEP = [0.40, 0.20, 0.035];

// ---- tiny 3x3 rotation algebra (column-major arrays) ----
const I3 = () => [1, 0, 0, 0, 1, 0, 0, 0, 1];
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
const HIP_Y = 0.93, THIGH = 0.44, SHIN = 0.45, UPPER = 0.29, FORE = 0.27;
const REST = {
  0: [0, HIP_Y, 0], 1: [0, 0.2, 0], 2: [0, 0.42, 0.01],
  3: [-0.19, 0.38, 0], 4: [0.19, 0.38, 0], 5: [0, -UPPER, 0], 6: [0, -UPPER, 0],
  7: [-0.095, -0.02, 0], 8: [0.095, -0.02, 0], 9: [0, -THIGH, 0], 10: [0, -THIGH, 0],
};
const PARENT = { 0: -1, 1: 0, 2: 1, 3: 1, 4: 1, 5: 3, 6: 4, 7: 0, 8: 0, 9: 7, 10: 8 };

// Rigid parts in bone space: a list of {bone, p, n, c, g}.
function buildBody() {
  const parts = [];
  const push = (bone, p, n, c, g = 0) => parts.push({ bone, p, n, c, g });
  const quads = (nu, nv, at, close = true) => {
    // at(i, j) -> {p, n?, c, g}; a grid of quads with normals from the grid where not given.
    const G = [];
    for (let i = 0; i <= nu; i++) { G.push([]); for (let j = 0; j <= nv; j++) G[i].push(at(i, j)); }
    const gn = (i, j) => {
      const a = G[Math.min(i + 1, nu)][j].p, b = G[Math.max(i - 1, 0)][j].p;
      const jn = j + 1 > nv ? (close ? 1 : nv) : j + 1, jp = j - 1 < 0 ? (close ? nv - 1 : 0) : j - 1;
      const n = cross(sub(G[i][jn].p, G[i][jp].p), sub(a, b));
      return len(n) < 1e-9 ? [0, 1, 0] : nrm(n);
    };
    return { G, gn };
  };
  const emit = (bone, nu, nv, at, close = true) => {
    const { G, gn } = quads(nu, nv, at, close);
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        for (const [x, y] of [[i, j], [i + 1, j], [i, j + 1], [i, j + 1], [i + 1, j], [i + 1, j + 1]]) {
          const v = G[x][y];
          push(bone, v.p, v.n || gn(x, y), v.c, v.g || 0);
        }
      }
    }
  };
  // A loft along y in a bone: rings [y, half width x, half depth z, centre z], coloured by col(i, angle).
  const loft = (bone, rings, nv, col, glow = () => 0) => {
    emit(bone, rings.length + 1, nv, (i, j) => {
      const k = Math.min(Math.max(i - 1, 0), rings.length - 1);
      const r = rings[k];
      const a = (j / nv) * TAU;
      const cap = i === 0 || i === rings.length + 1;
      return { p: [cap ? 0 : Math.sin(a) * r[1], r[0], (r[3] || 0) + (cap ? 0 : Math.cos(a) * r[2])], c: col(k, a), g: glow(k, a) };
    });
  };
  // Legs: wrapped in dark cloth bands from ankle to knee, soft leather boots.
  for (const [th, sh] of [[7, 9], [8, 10]]) {
    loft(th, [[0.04, 0.07, 0.075], [-0.1, 0.075, 0.08], [-0.25, 0.066, 0.07], [-0.38, 0.056, 0.06], [-THIGH - 0.02, 0.05, 0.055]], 10, () => WRAP);
    const shin = [];
    for (let k = 0; k <= 9; k++) {
      const y = -k * (SHIN - 0.08) / 9;
      const calf = 0.052 + 0.012 * Math.exp(-(((k - 3) / 2.2) ** 2));
      shin.push([y, calf - k * 0.0015 + (k % 2) * 0.004, calf * 1.08 - k * 0.0012 + (k % 2) * 0.004, 0.004 * Math.sin(k)]);
    }
    loft(sh, shin, 10, (k) => (k % 2 ? WRAP_LIGHT : WRAP));
    // Boot: heel to toe, with a turned cuff.
    loft(sh, [[-SHIN + 0.1, 0.05, 0.055, 0.0], [-SHIN + 0.07, 0.056, 0.06, 0.005]], 10, () => BOOT);
    emit(sh, 7, 10, (i, j) => {
      const u = clamp((i - 1) / 5, 0, 1);
      const a = (j / 10) * TAU;
      const cap = i === 0 || i === 7;
      const z = lerp(-0.06, 0.16, u);
      const w = 0.048 * Math.sin(lerp(0.6, 2.7, u)) + 0.01;
      const h = lerp(0.075, 0.035, u);
      const c = [0, -SHIN + 0.02 + h * 0.4, z];
      return { p: cap ? c : [c[0] + Math.sin(a) * w, c[1] + Math.cos(a) * h * 0.5, c[2]], c: BOOT };
    });
  }
  // Torso with real shoulders, mostly under the mantle.
  loft(0, [[-0.1, 0.15, 0.11], [0.05, 0.155, 0.115], [0.22, 0.15, 0.11]], 12, () => ROBE_IN);
  loft(1, [[0.0, 0.15, 0.11], [0.16, 0.165, 0.12], [0.3, 0.19, 0.12], [0.37, 0.205, 0.11], [0.42, 0.13, 0.085], [0.47, 0.06, 0.055]], 12, () => ROBE);
  // Arms in bell sleeves; dark wrapped hands.
  for (const [up, fo] of [[3, 5], [4, 6]]) {
    loft(up, [[0.04, 0.065, 0.07], [-0.1, 0.07, 0.072], [-UPPER - 0.02, 0.064, 0.066]], 10, () => ROBE);
    loft(fo, [[0.02, 0.064, 0.066], [-0.12, 0.072, 0.074], [-FORE + 0.036, 0.09, 0.088], [-FORE + 0.032, 0.091, 0.089], [-FORE + 0.02, 0.094, 0.092]], 10, (k) => (k >= 3 ? GOLD : ROBE));
    loft(fo, [[-FORE + 0.02, 0.085, 0.083], [-FORE + 0.03, 0.08, 0.078]], 10, () => ROBE_IN);
    loft(fo, [[-FORE + 0.0, 0.032, 0.036], [-FORE - 0.05, 0.036, 0.042, 0.01], [-FORE - 0.1, 0.026, 0.032, 0.015]], 8, () => WRAP);
  }
  // Head, set back in the hood; a dark face with two soft lights for eyes.
  loft(2, [[-0.03, 0.05, 0.05], [0.05, 0.095, 0.1], [0.14, 0.1, 0.105], [0.22, 0.065, 0.07]], 10, () => SKIN);
  for (const s of [-1, 1]) {
    loft(2, [[0.115, 0.012, 0.004, 0.092], [0.105, 0.012, 0.004, 0.092]].map((r) => [r[0], r[1], r[2], r[3]]), 6, () => [0.9, 0.85, 0.7], () => 1);
    parts.splice(parts.length - 6 * 3 * 6, 6 * 3 * 6, ...parts.slice(parts.length - 6 * 3 * 6).map((v) => ({ ...v, p: [v.p[0] + s * 0.038, v.p[1], v.p[2]] })));
  }
  // The hood: an outer shell with a tall peak that falls back, flaring onto the shoulders, and
  // a dark inner shell that fills the opening with shadow.
  const hoodN = 14, hoodM = 20;
  const hoodAt = (inset) => (i, j) => {
    const u = i / hoodN;                         // 0 shoulders .. 1 peak
    const a = (j / hoodM) * TAU;                 // 0 = front (+z)
    const front = Math.cos(a);
    // Profile: wide at the shoulders, round over the skull, then a peak.
    const r = (u < 0.25 ? lerp(0.2, 0.15, u / 0.25) : 0.15 * Math.sin(lerp(1.57, 2.95, (u - 0.25) / 0.75)) + 0.012) - inset;
    let y = lerp(-0.13, 0.29, u);
    let x = Math.sin(a) * r * 1.02, z = Math.cos(a) * r * 0.95 - 0.02;
    // The opening: the front edge stands proud of the face and frames it.
    if (front > 0.3 && u > 0.18 && u < 0.78) z += (front - 0.3) * 0.05;
    const peak = sstep(0.62, 1, u);
    y -= sstep(0.8, 1, u) * 0.03;
    z -= peak * 0.17 + sstep(0.85, 1, u) * 0.09;
    // Soft folds where the hood gathers at the shoulders.
    const fold = u < 0.3 ? Math.sin(a * 7) * 0.008 * (1 - u / 0.3) : 0;
    return [x + Math.sin(a) * fold, y, z + Math.cos(a) * fold];
  };
  for (const [inset, colour, flip] of [[0, ROBE, 1], [0.012, ROBE_IN, -1]]) {
    const at = hoodAt(inset);
    for (let i = 0; i < hoodN; i++) {
      for (let j = 0; j < hoodM; j++) {
        const ac = Math.cos(((j + 0.5) / hoodM) * TAU);
        const uc = (i + 0.5) / hoodN;
        if (ac > 0.45 && uc > 0.2 && uc < 0.72) continue;      // the face opening
        for (const [x, y] of [[i, j], [i + 1, j], [i, j + 1], [i, j + 1], [i + 1, j], [i + 1, j + 1]]) {
          const pt = at(x, y);
          const n = nrm([pt[0], (pt[1] - 0.1) * 0.5, pt[2] + 0.02]);
          const rim = Math.cos((y / hoodM) * TAU) > 0.4 && x > 2 && x < hoodN - 3;
          const shade = 0.75 + 0.25 * Math.sin((y / hoodM) * TAU * 7) * (x < 5 ? 1 : 0.2);
          push(2, pt, scl(n, flip), flip > 0 ? (rim ? GOLD : ROBE.map((v) => v * shade)) : colour);
        }
      }
    }
  }
  return parts;
}

const WANDERER_VS = `
${PROJECT_GLSL}
uniform vec3 uOffset;       // feet relative to the camera
uniform mat3 uBasis;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aCol;     // colour, glow
out vec3 vRel;
out vec3 vNormal;
out vec3 vColor;
out float vGlow;
out vec3 vLocal;
void main() {
  vRel = uOffset + uBasis * aPos;
  vNormal = uBasis * aNormal;
  vColor = aCol.rgb;
  vGlow = aCol.a;
  vLocal = aPos;
  gl_Position = project(vRel);
}`;

const WANDERER_FS = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
uniform float uNight;
uniform float uFrame;
uniform float uAppear;
uniform float uSing;
in vec3 vRel;
in vec3 vNormal;
in vec3 vColor;
in float vGlow;
in vec3 vLocal;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
void main() {
  // Materialising: the figure gathers out of drifting motes, bottom to top, edged with warm light.
  float n = gnoise(vLocal.xz * 17.0 + vLocal.y * 9.0) * 0.5 + gnoise(vLocal.yx * 41.0) * 0.25 + 0.5;
  float front = uAppear * 1.25 - vLocal.y / 1.9 * 0.25 - n * 0.3;
  if (front < 0.0) discard;
  float edge = 1.0 - smoothstep(0.0, 0.08, front);
  float dist = length(vRel);
  vec3 view = vRel / dist;
  vec3 nn = normalize(vNormal);
  if (dot(nn, view) > 0.0) nn = -nn;
  vec3 wp = uCamPos + vRel;
  vec4 land = terrainAt(wp.xz, finestLod(wp.xz));
  float near = keyShadow(wp, nn, 0.04, ign(gl_FragCoord.xy, uFrame) * TAU);
  float shadow = horizonLight(wp.y, max(land.x, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp) * near;
  vec3 albedo = vColor;
  float weave = gnoise(vLocal.xy * 90.0) * 0.06 + gnoise(vLocal.zy * 37.0) * 0.05;
  albedo *= 1.0 + weave;
  vec3 col = litSurface(albedo, nn, wp.y, shadow, 1.0);
  float day = sunDayMix();
  vec3 sun = sunLight(wp.y) * mix(1.0, shadow, day) * day;
  float behind = max(-dot(nn, uSunDir), 0.0);
  // Cloth glows a little where the sun comes through it.
  col += albedo * vec3(1.0, 0.55, 0.3) * sun * behind * 0.12 * pow(max(dot(view, uSunDir), 0.0), 2.0);
  float rim = pow(1.0 - max(-dot(view, nn), 0.0), 3.0);
  col += rim * (sun * pow(max(dot(view, uSunDir), 0.0), 2.0) * 0.07 + skyLight(vec3(0.0, 1.0, 0.0)) * 0.05) * (0.4 + albedo);
  col += albedo * vec3(0.03, 0.04, 0.07) * uNight * (1.0 + rim * 5.0);
  col += vec3(1.0, 0.72, 0.38) * vGlow * (0.35 + 1.6 * uNight + 1.4 * uSing);
  col += vec3(1.0, 0.62, 0.25) * edge * 3.0 * (1.0 - uAppear * 0.6);
  oColor = vec4(col, 1.0);
  oDist = -dist;
}`;

export class Wanderer {
  constructor(gl) {
    this.gl = gl;
    this.program = program(gl, 'wanderer', WANDERER_VS, WANDERER_FS);
    this.parts = buildBody();
    this.HEM = 28;
    this.U = [0, 0.14, 0.28, 0.42, 0.56, 0.7, 0.82, 0.93, 0.958, 1];
    this.SCARF = 16;
    const robeTris = (this.U.length - 1) * this.HEM * 6 * 2;     // outside and lining
    const mantleTris = 8 * this.HEM * 6 * 2;
    const scarfTris = 2 * (this.SCARF - 1) * 24 + 20 * 6 + 64;
    this.capacity = this.parts.length + robeTris + mantleTris + scarfTris + 2048;
    this.pos = new Float32Array(this.capacity * 3);
    this.nor = new Float32Array(this.capacity * 3);
    this.col = new Float32Array(this.capacity * 4);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    this.buffers = [[0, 3], [1, 3], [2, 4]].map(([loc, size]) => {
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
    const a = { pelvis: [0, 0, 0], drop: 0, chest: [0, 0, 0], head: [0, 0, 0], arm: [[0, 0, 0.12], [0, 0, -0.12]], fore: [0, 0], thigh: [0, 0], shin: [0, 0], spread: [0, 0], book: 0, sing: 0 };
    const breath = Math.sin(time * 1.7);
    let d = this.lastPhase === null ? 0 : w.phase - this.lastPhase;
    d -= Math.round(d);
    this.lastPhase = w.phase;
    this.gp += d;
    const gp = this.gp;
    const lean = w.lean || 0;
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
    switch (w.anim) {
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
        a.arm = [[-0.9, 0, 0.25], [-1.1 + 0.15 * Math.sin(time * 1.3), 0.0, -0.15]];
        a.fore = [-1.2, -0.6 + 0.1 * Math.sin(time * 1.9)];
        a.book = 1;
        break;
      }
      case 'sing': {
        const swell = 0.5 + 0.5 * Math.sin(time * 0.9);
        a.head = [-0.5 - 0.1 * swell, 0, 0];
        a.chest = [-0.14 - 0.06 * swell, 0, 0];
        a.arm = [[-0.35, 0, 0.75 + 0.1 * swell], [-0.35, 0, -0.75 - 0.1 * swell]];
        a.fore = [-0.35, -0.35];
        a.sing = 0.6 + 0.4 * swell;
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
      default: {
        // Still: breathing, the weight on one leg, the head turning to look.
        a.drop = -0.01 + 0.004 * breath;
        a.pelvis = [0, 0, 0.04 + 0.01 * Math.sin(time * 0.3)];
        a.chest = [-0.02 * breath, 0.05 * Math.sin(time * 0.23), -0.03];
        a.head = [0.05, 0.4 * Math.sin(time * 0.17) * Math.sin(time * 0.11 + 1), 0];
        a.thigh = [0.04, -0.06];
        a.shin = [-0.08, -0.02];
        a.arm = [[0.04, 0, 0.12 + 0.01 * breath], [0.02, 0, -0.12 - 0.01 * breath]];
        a.fore = [-0.2, -0.15];
      }
    }
    return a;
  }

  // Bone frames (rotation and origin) in body space.
  bones(a) {
    const B = [];
    const local = {
      0: mm(mm(ry(a.pelvis[1]), rz(a.pelvis[2])), rx(-a.pelvis[0])),
      1: mm(mm(ry(a.chest[1]), rz(a.chest[2])), rx(-a.chest[0])),
      2: mm(ry(a.head[1]), rx(-a.head[0])),
      3: mm(mm(rz(-a.arm[0][2]), ry(a.arm[0][1])), rx(-a.arm[0][0])),
      4: mm(mm(rz(a.arm[1][2]), ry(a.arm[1][1])), rx(-a.arm[1][0])),
      5: rx(-a.fore[0]), 6: rx(-a.fore[1]),
      7: mm(rz(-a.spread[0]), rx(a.thigh[0])), 8: mm(rz(a.spread[1]), rx(a.thigh[1])),
      9: rx(a.shin[0]), 10: rx(a.shin[1]),
    };
    for (let i = 0; i <= 10; i++) {
      const p = PARENT[i];
      if (p < 0) {
        B[i] = { R: local[i], t: add(REST[i], [0, a.drop, 0]) };
      } else {
        B[i] = { R: mm(B[p].R, local[i]), t: add(B[p].t, mv(B[p].R, REST[i])) };
      }
    }
    return B;
  }

  simulate(dt, w, B, wind) {
    const vel = [Math.sin(w.heading) * w.speed, 0, -Math.cos(w.heading) * w.speed];
    // Apparent wind in body space (the simulation runs in a frame that moves with the figure).
    const c = Math.cos(w.heading), s = Math.sin(w.heading);
    const toBody = (v) => [c * v[0] + s * v[2], v[1], -s * v[0] + c * v[2]];
    const air = toBody([wind[0] - vel[0], 0, wind[1] - vel[2]]);
    const falling = w.anim === 'fall' ? 6 : w.anim === 'jump' ? 2.5 : 0;
    air[1] += falling;
    const gust = len(air);
    const H = this.HEM, N = this.SCARF;
    // Hem targets: a ring below the pelvis; the front panels go with the legs, the knees push out.
    const target = [];
    const kneeAt = (b) => add(B[b].t, mv(B[b].R, [0, -0.02, 0.07]));
    const footAt = (b) => add(B[b].t, mv(B[b].R, [0, -SHIN + 0.1, 0.03]));
    const knees = [kneeAt(9), kneeAt(10)];
    const feet = [footAt(9), footAt(10)];
    for (let i = 0; i < H; i++) {
      const ang = (i / H) * TAU;
      const dir = [Math.sin(ang), 0, Math.cos(ang)];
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
    const anchor = add(B[1].t, mv(B[1].R, [0, 0.4, -0.13]));
    const anchor2 = add(B[1].t, mv(B[1].R, [0.05, 0.38, -0.13]));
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
    for (let n = 0; n < steps; n++) {
      const T = this.time || 0;
      // Hem: springy cloth reaching for its place, lifted and rippled by the air.
      this.hem.forEach((q, i) => {
        const v = sub(q.p, q.o);
        q.o = q.p;
        const toT = sub(target[i], q.p);
        const ripple = Math.sin(T * 3.1 + i * 0.9) * (0.4 + gust * 0.25);
        const acc = add(scl(toT, 140), add(scl(air, 1.4), [0, -2 + ripple * 0.5, ripple * 0.3]));
        q.p = add(q.p, add(scl(v, 0.9), scl(acc, h * h)));
      });
      // Scarf tails: chains carried on the air, with waves running down them.
      tails.forEach(([cnt, seg, ph], t) => {
        const sc = this.scarf[t];
        const a0 = t ? anchor2 : anchor;
        sc[0].p = a0; sc[0].o = a0;
        for (let i = 1; i < cnt; i++) {
          const q = sc[i];
          const v = sub(q.p, q.o);
          q.o = q.p;
          const k = i / cnt;
          const wave = Math.sin(T * 5.2 + ph - i * 0.6) * (1.2 + gust * 0.5) * (0.3 + k);
          const flick = Math.sin(T * 9.1 + ph * 3 + i * 1.3) * (0.3 + gust * 0.25) * k;
          const acc = add(scl(air, 1.3 + k * 0.6), [wave * 0.8 + flick, -4.2 + wave * 1.6, flick * 0.5]);
          q.p = add(q.p, add(scl(v, 0.93), scl(acc, h * h)));
        }
        for (let it = 0; it < 3; it++) {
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
      });
      this.time = T + h;
    }
  }

  build(a, B) {
    let n = 0;
    const { pos, nor, col } = this;
    const put = (p, nn, c, g) => {
      pos[n * 3] = p[0]; pos[n * 3 + 1] = p[1]; pos[n * 3 + 2] = p[2];
      nor[n * 3] = nn[0]; nor[n * 3 + 1] = nn[1]; nor[n * 3 + 2] = nn[2];
      col[n * 4] = c[0]; col[n * 4 + 1] = c[1]; col[n * 4 + 2] = c[2]; col[n * 4 + 3] = g;
      n++;
    };
    for (const v of this.parts) {
      const b = B[v.bone];
      put(add(b.t, mv(b.R, v.p)), mv(b.R, v.n), v.c, v.g * (0.5 + a.sing));
    }
    const H = this.HEM, U = this.U, R = U.length;
    const T = this.time || 0;
    // A grid of rings -> quads, with normals from the grid, outside and lining.
    const sheet = (grid, rows, colour, skip, lining, inner = ROBE_IN) => {
      const gn = (r, i) => {
        const a1 = grid[Math.min(r + 1, rows - 1)][i], b1 = grid[Math.max(r - 1, 0)][i];
        const c1 = grid[r][(i + 1) % H], d1 = grid[r][(i - 1 + H) % H];
        return nrm(cross(sub(c1, d1), sub(a1, b1)));
      };
      for (let r = 0; r < rows - 1; r++) {
        for (let i = 0; i < H; i++) {
          if (skip(r, i)) continue;
          const quad = [[r, i], [r + 1, i], [r, i + 1], [r, i + 1], [r + 1, i], [r + 1, i + 1]];
          for (const [x, y] of quad) {
            const yy = y % H;
            put(grid[x][yy], scl(gn(x, yy), -1), colour(x, yy), 0);
          }
          if (lining) {
            for (const [x, y] of [quad[0], quad[2], quad[1], quad[3], quad[5], quad[4]]) {
              const yy = y % H;
              const nn = gn(x, yy);
              put(add(grid[x][yy], scl(nn, 0.006)), nn, inner, 0);
            }
          }
        }
      }
    };
    // The robe: from under the mantle to the simulated hem, pleated, split up the front.
    const grid = [];
    for (let r = 0; r < R; r++) {
      const u = U[r];
      grid.push([]);
      for (let i = 0; i < H; i++) {
        const ang = (i / H) * TAU;
        const pleat = 1 + 0.1 * sstep(0.2, 1, u) * Math.sin(ang * 9 + 0.6 + Math.sin(T * 0.7 + ang * 2) * 0.4);
        const dir = [Math.sin(ang), 0, Math.cos(ang)];
        const rx = lerp(0.2, 0.3, u * u) * pleat, rz = lerp(0.13, 0.25, u * u) * pleat;
        const rigid = add(B[1].t, mv(B[1].R, [dir[0] * rx, lerp(0.3, -0.12, u), dir[2] * rz - 0.01]));
        const hem = add(this.hem[i].p, [dir[0] * (pleat - 1) * 0.3, 0, dir[2] * (pleat - 1) * 0.3]);
        const k = sstep(0.2, 1, u);
        grid[r].push([lerp(rigid[0], hem[0], k), lerp(rigid[1], hem[1], k), lerp(rigid[2], hem[2], k)]);
      }
    }
    const split = (r, i) => {
      const u = (U[r] + U[r + 1]) / 2;
      const a = ((i + 0.5) / H) * TAU;
      const front = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
      const back = Math.PI - front;
      return (u > 0.5 && front < 0.12 + 0.5 * (u - 0.5)) || (u > 0.78 && back < 0.1 + 0.4 * (u - 0.78));
    };
    sheet(grid, R, (x, y) => {
      if (U[x] >= 0.955) return GOLD;
      const fold = 0.5 + 0.5 * Math.sin((y / H) * TAU * 9 + 0.6);
      return [lerp(ROBE[0], ROBE_FOLD[0], fold * U[x]), lerp(ROBE[1], ROBE_FOLD[1], fold * U[x]), lerp(ROBE[2], ROBE_FOLD[2], fold * U[x])];
    }, split, true);
    // The mantle: a short cape over the shoulders, its edge trimmed and scalloped.
    const MU = [0, 0.12, 0.3, 0.5, 0.7, 0.86, 0.95, 0.972, 1];
    const MR = MU.length;
    const mg = [];
    for (let r = 0; r < MR; r++) {
      const u = MU[r];
      mg.push([]);
      for (let i = 0; i < H; i++) {
        const ang = (i / H) * TAU;
        const scallop = u > 0.8 ? Math.abs(Math.sin(ang * 6)) * 0.02 : 0;
        const drop = lerp(0.47, 0.1, u) - scallop - (Math.cos(ang) < 0 ? 0.05 * u : 0);
        const rx = lerp(0.085, 0.33, u ** 0.35) * (1 + 0.04 * Math.sin(ang * 8) * u);
        const rz = lerp(0.07, 0.24, u ** 0.35) * (1 + 0.04 * Math.sin(ang * 8) * u);
        const sway = mv(B[1].R, [0, 0, 0]);
        void sway;
        mg[r].push(add(B[1].t, mv(B[1].R, [Math.sin(ang) * rx, drop, Math.cos(ang) * rz - 0.01])));
      }
    }
    sheet(mg, MR, (x, y) => (x >= MR - 2 ? GOLD : ROBE.map((v) => v * (0.85 + 0.15 * Math.sin((y / H) * TAU * 8)))), () => false, true, ROBE_FOLD);
    // The scarf: a knot at the throat, then two tails on the wind, twisting and rippling.
    const neck = add(B[1].t, mv(B[1].R, [0, 0.43, 0]));
    for (let i = 0; i < 20; i++) {
      const a0 = (i / 20) * TAU, a1 = ((i + 1) / 20) * TAU;
      const ring = (ang, dy) => add(neck, mv(B[1].R, [Math.sin(ang) * 0.1, dy + 0.012 * Math.sin(ang * 3), Math.cos(ang) * 0.095]));
      for (const [ang, dy] of [[a0, -0.045], [a0, 0.045], [a1, -0.045], [a1, -0.045], [a0, 0.045], [a1, 0.045]]) {
        put(ring(ang, dy), mv(B[1].R, [Math.sin(ang), 0, Math.cos(ang)]), dy > 0 ? SCARF : SCARF_DEEP, 0);
      }
    }
    this.scarf.forEach((sc, t) => {
      const N = sc.length;
      let prevSide = [0, 1, 0];
      const edges = [];
      for (let i = 0; i < N; i++) {
        const p = sc[i].p;
        const d = nrm(sub(sc[Math.min(i + 1, N - 1)].p, sc[Math.max(i - 1, 0)].p));
        let side = cross(d, cross(prevSide, d));
        side = len(side) < 1e-4 ? prevSide : nrm(side);
        prevSide = side;
        const k = i / N;
        const twist = Math.sin(i * 0.33 + T * 1.7 + t * 2) * 1.1 * k + t * 0.6;
        const sd = nrm(add(scl(side, Math.cos(twist)), scl(cross(d, side), Math.sin(twist))));
        const face = nrm(cross(d, sd));
        const wdt = 0.1 * (1 - 0.3 * k) * (t ? 0.85 : 1);
        // A ripple across the cloth: the edges lag the middle.
        const rip = Math.sin(T * 8 - i * 0.9 + t) * 0.022 * (0.3 + k);
        const mid = add(p, scl(face, rip));
        edges.push([sub(mid, scl(sd, wdt)), add(mid, scl(sd, wdt)), face, add(p, scl(face, -rip * 0.6))]);
      }
      for (let i = 0; i < N - 1; i++) {
        const A = edges[i], Bn = edges[i + 1];
        const g = (i % 4 === 2 ? 0.7 : 0) * (0.2 + a.sing);
        const cA = i % 4 === 2 ? GOLD : SCARF, cB = (i + 1) % 4 === 2 ? GOLD : SCARF;
        const tipA = i >= N - 2 ? SCARF_DEEP : cA, tipB = i + 1 >= N - 2 ? SCARF_DEEP : cB;
        // Two strips per segment, meeting at the rippled centre line, both faces.
        for (const flip of [1, -1]) {
          const tris = [
            [A[0], tipA], [Bn[0], tipB], [A[3], tipA], [A[3], tipA], [Bn[0], tipB], [Bn[3], tipB],
            [A[3], tipA], [Bn[3], tipB], [A[1], tipA], [A[1], tipA], [Bn[3], tipB], [Bn[1], tipB],
          ];
          if (flip < 0) for (let q = 0; q < tris.length; q += 3) { const tmp = tris[q + 1]; tris[q + 1] = tris[q + 2]; tris[q + 2] = tmp; }
          for (const [p, cc] of tris) put(p, scl(A[2], flip), flip > 0 ? cc : cc.map((v) => v * 0.8), g);
        }
      }
    });
    // A slate of light in the reader's hands.
    if (a.book > 0) {
      const hand = add(B[5].t, mv(B[5].R, [0.0, -FORE - 0.04, 0.05]));
      const quad = [[-0.09, -0.06], [0.09, -0.06], [-0.09, 0.06], [-0.09, 0.06], [0.09, -0.06], [0.09, 0.06]];
      for (const [x, y] of quad) put(add(hand, mv(B[1].R, [x, y * 0.6, 0.04 + y * 0.5])), mv(B[1].R, [0, 0.6, -0.8]), [0.55, 0.45, 0.3], 0.8);
    }
    return n;
  }

  draw(frame, view, dt, time) {
    const { gl } = this;
    const w = view.wanderer;
    const cam = view.camera;
    const appear = w.appear ?? 1;
    if (appear <= 0.001) return;
    // A jump in position (teleport, transformation) restarts the cloth.
    if (this.last && Math.hypot(w.x - this.last[0], w.z - this.last[2]) > 6) { this.hem = null; this.scarf = null; }
    this.last = [w.x, w.y, w.z];
    const a = this.pose(w, time);
    const B = this.bones(a);
    this.simulate(this.hem ? dt : 0, w, B, w.wind || [0, 0]);
    const n = Math.min(this.build(a, B), this.capacity);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[0]);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.pos, 0, n * 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[1]);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.nor, 0, n * 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[2]);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.col, 0, n * 4);
    const h = w.heading;
    // Body +z is forward: heading 0 faces -Z.
    const fwd = [Math.sin(h), 0, -Math.cos(h)], right = [Math.cos(h), 0, Math.sin(h)];
    this.program.use(frame, {
      uOffset: [w.x - cam.pos[0], w.y - cam.pos[1], w.z - cam.pos[2]],
      uBasis: [...right, 0, 1, 0, ...fwd],
      uAppear: appear, uSing: a.sing,
    });
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, n);
    gl.bindVertexArray(null);
  }
}
