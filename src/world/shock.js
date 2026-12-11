// Travelling shock front emitted when the blade rends the land, sea or sky.
// One closed-form wave function runs in both script (bird air, camera shake, wind audio) and
// the marked sandbox shaders (grass, trees, meadow, water cat's paws) via src/world/gust.js,
// so the gust seen sweeping the grass and rippling the water is the same front that hits the eye.
import { EDITS_ON, moved } from './edits.js';

export const SHOCK = {
  max: 8,         // concurrent active shock fronts
  speed: 600,     // metres a second the front expands outward from the cut line
  lead: 55,       // sharp leading wall width ahead of the front, m
  trail: 240,     // turbulent wake behind the front, m
  life: 12.5,     // seconds before a front is retired
  atten: 1500,    // distance over which amplitude halves, m
};

function distToSegment(px, pz, ax, az, bx, bz) {
  const abx = bx - ax, abz = bz - az, l2 = abx * abx + abz * abz;
  const t = l2 > 1e-6 ? Math.min(1, Math.max(0, ((px - ax) * abx + (pz - az) * abz) / l2)) : 0;
  const cx = ax + abx * t, cz = az + abz * t;
  const dx = px - cx, dz = pz - cz, d = Math.hypot(dx, dz);
  return { d, nx: d > 1e-4 ? dx / d : 0, nz: d > 1e-4 ? dz / d : 0 };
}

// Closed-form shock wave envelope (0..2.4) at (x, z) at simulation time t.
export function shockWave(x, z, t, w) {
  const age = t - w.t0;
  if (age <= 0 || age > SHOCK.life) return { strength: 0, nx: 0, nz: 0 };
  const seg = distToSegment(x, z, w.a[0], w.a[1], w.b[0], w.b[1]);
  const radius = age * w.speed;
  const dr = seg.d - radius;
  const width = dr > 0 ? SHOCK.lead : SHOCK.trail;
  const env = Math.exp(-((dr / width) ** 2));
  const atten = 1 / (1 + radius / SHOCK.atten);
  const fade = Math.max(0, 1 - age / SHOCK.life);
  const strength = env * atten * fade * (0.95 + 0.75 * w.force);
  return { strength, nx: seg.nx, nz: seg.nz };
}

const dataA = new Float32Array(SHOCK.max * 4);
const dataB = new Float32Array(SHOCK.max * 4);

export const shock = {
  list: [],
  uniforms: { uShockA: dataA, uShockB: dataB, uShockCount: 0 },
  get count() { return EDITS_ON ? this.list.length : 0; },

  pack() {
    dataA.fill(0);
    dataB.fill(0);
    const n = Math.min(this.list.length, SHOCK.max);
    for (let i = 0; i < n; i++) {
      const w = this.list[i];
      dataA.set([w.a[0], w.a[1], w.b[0], w.b[1]], i * 4);
      dataB.set([w.t0, w.force, w.speed, 0], i * 4);
    }
    this.uniforms.uShockCount = n;
  },

  add(a, b, t0, force = 1, speed = SHOCK.speed) {
    if (this.list.length >= SHOCK.max) this.list.shift();
    this.list.push({ a: [a[0], a[1]], b: [b[0], b[1]], t0, force, speed });
    this.pack();
  },

  prune(t) {
    const before = this.list.length;
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (t - this.list[i].t0 > SHOCK.life || t < this.list[i].t0 - 2) this.list.splice(i, 1);
    }
    if (this.list.length !== before) this.pack();
  },

  clear() {
    if (!this.list.length) return;
    this.list.length = 0;
    this.pack();
  },
};

// Scalar gust boost from all active shock fronts at (x, z, t) — matches SHOCK_GLSL exactly.
export function shockAt(x, z, t) {
  let most = 0;
  for (let i = 0; i < shock.list.length; i++) {
    const s = shockWave(x, z, t, shock.list[i]).strength;
    if (s > most) most = s;
  }
  return most;
}

// Radial outward shock vector (strength + unit outward normal) for flight/body pushes.
export function shockVecAt(x, z, t) {
  let vx = 0, vz = 0, most = 0;
  for (let i = 0; i < shock.list.length; i++) {
    const r = shockWave(x, z, t, shock.list[i]);
    if (r.strength > 0.001) {
      vx += r.nx * r.strength;
      vz += r.nz * r.strength;
      if (r.strength > most) most = r.strength;
    }
  }
  return { strength: most, vx, vz };
}

export const SHOCK_GLSL = `
uniform vec4 uShockA[${SHOCK.max}];
uniform vec4 uShockB[${SHOCK.max}];
uniform int uShockCount;
float shockAt(vec2 p, float t) {
  float most = 0.0;
  for (int i = 0; i < ${SHOCK.max}; i++) {
    if (i >= uShockCount) break;
    vec4 A = uShockA[i], B = uShockB[i];
    float age = t - B.x;
    if (age <= 0.0 || age > ${SHOCK.life.toFixed(1)}) continue;
    vec2 ab = A.zw - A.xy;
    float l2 = dot(ab, ab);
    float s = l2 > 1e-6 ? clamp(dot(p - A.xy, ab) / l2, 0.0, 1.0) : 0.0;
    float d = length(p - A.xy - ab * s);
    float radius = age * B.z;
    float dr = d - radius;
    float w = dr > 0.0 ? ${SHOCK.lead.toFixed(1)} : ${SHOCK.trail.toFixed(1)};
    float q = dr / w;
    float env = exp(-q * q);
    float atten = 1.0 / (1.0 + radius / ${SHOCK.atten.toFixed(1)});
    float fade = max(0.0, 1.0 - age / ${SHOCK.life.toFixed(1)});
    most = max(most, env * atten * fade * (0.95 + 0.75 * B.y));
  }
  return most;
}
`;

// Inject shockAt() into a shader that already includes GUST_GLSL (used only for marked ?sandbox programs).
// gustAt() is src/world/gust.js's, another hand's to change (docs/unbound.md, "Lines a splice
// hangs on"): it is found by its name and its last line, `return <the gust>;`, whatever that
// returns and whatever follows it, and the shock is added to what it returns.
export function markedGust(src) {
  const whole = /\nfloat gustAt\(vec2 p, float t\) \{\n((?:[^\n]*\n)*?)  return ([^\n]*);\n\}/g;
  const found = [...src.matchAll(whole)];
  if (found.length !== 1) throw moved('shock', 'gustAt()', 'src/world/gust.js');
  const [all, body, gust] = found[0];
  return src.replace(all, () => `\n${SHOCK_GLSL}float gustAt(vec2 p, float t) {\n${body}  return max(${gust}, shockAt(p, t));\n}`);
}
