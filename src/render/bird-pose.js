// How the great bird holds itself, worked out from the flight state alone: no GL, no DOM.
// poseBird() turns a handful of numbers into skinning matrices for assets/bird.hero, in a
// frame with the body's own axes (+X right, +Y up, -Z ahead) whose origin is the bird.
//
// A transform is [r00 r01 r02 r10 r11 r12 r20 r21 r22 tx ty tz]. Wings are worked out for
// the right side and mirrored for the left.
import { clamp, lerp, smoothstep, TAU } from '../core/math.js';

// Everything worked out on the way to a pose is written into arrays lent from here and taken back
// when the next pose begins, so nothing that leaves poseBird() may be one of them.
const LENT = { 3: [], 9: [], 12: [] }, OUT = { 3: 0, 9: 0, 12: 0 };
const lend = (n) => LENT[n][OUT[n]++] ?? (LENT[n][OUT[n] - 1] = new Array(n).fill(0));
const v3 = (x, y, z) => { const v = lend(3); v[0] = x; v[1] = y; v[2] = z; return v; };
const m9 = (a, b, c, d, e, f, g, h, i) => { const m = lend(9); m[0] = a; m[1] = b; m[2] = c; m[3] = d; m[4] = e; m[5] = f; m[6] = g; m[7] = h; m[8] = i; return m; };

const rx = (a) => { const c = Math.cos(a), s = Math.sin(a); return m9(1, 0, 0, 0, c, -s, 0, s, c); };
const ry = (a) => { const c = Math.cos(a), s = Math.sin(a); return m9(c, 0, s, 0, 1, 0, -s, 0, c); };
const rz = (a) => { const c = Math.cos(a), s = Math.sin(a); return m9(c, -s, 0, s, c, 0, 0, 0, 1); };
const mm = (a, b) => m9(
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
);
const mv = (m, v) => v3(m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]);
const add = (a, b) => v3(a[0] + b[0], a[1] + b[1], a[2] + b[2]);
const sub = (a, b) => v3(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
// One after another, the first outermost.
const chain = (a, b, c, d, e) => {
  let m = mm(a, b);
  if (c) m = mm(m, c);
  if (d) m = mm(m, d);
  if (e) m = mm(m, e);
  return m;
};
const m12 = (R, x, y, z, M = lend(12)) => {
  for (let i = 0; i < 9; i++) M[i] = R[i];
  M[9] = x; M[10] = y; M[11] = z;
  return M;
};
// Turn by R (and anything else linear in it) about the rest point `from`, which goes to `to`.
const about = (R, from, to) => { const q = mv(R, from); return m12(R, to[0] - q[0], to[1] - q[1], to[2] - q[2]); };
export const apply = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2] + M[9], M[3] * v[0] + M[4] * v[1] + M[5] * v[2] + M[10], M[6] * v[0] + M[7] * v[1] + M[8] * v[2] + M[11]];
const carry = (M, v) => v3(M[0] * v[0] + M[1] * v[1] + M[2] * v[2] + M[9], M[3] * v[0] + M[4] * v[1] + M[5] * v[2] + M[10], M[6] * v[0] + M[7] * v[1] + M[8] * v[2] + M[11]);
// First Q, then P, into an array of its own: these are what a pose hands back.
const compose = (P, Q) => m12(mm(P, Q), P[0] * Q[9] + P[1] * Q[10] + P[2] * Q[11] + P[9], P[3] * Q[9] + P[4] * Q[10] + P[5] * Q[11] + P[10], P[6] * Q[9] + P[7] * Q[10] + P[8] * Q[11] + P[11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const mirror = (M) => { const m = lend(12); m[0] = M[0]; m[1] = -M[1]; m[2] = -M[2]; m[3] = -M[3]; m[4] = M[4]; m[5] = M[5]; m[6] = -M[6]; m[7] = M[7]; m[8] = M[8]; m[9] = -M[9]; m[10] = M[10]; m[11] = M[11]; return m; };
const IDENT = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const DOWN = [0, -1, 0];
// Bone names, made once.
const SIDED = { R: new Map(), L: new Map() };
const sided = (name, n) => SIDED[n].get(name) ?? (SIDED[n].set(name, `${name}.${n}`), SIDED[n].get(name));
const numbered = (name, n) => Array.from({ length: n }, (_, i) => `${name}${i}`);
const SEC = numbered('sec', 4), PRIM = numbered('prim', 7), STR = numbered('str', 7), TAIL = numbered('tail.', 4);
const TAIL_FAN = [-0.30, -0.10, 0.10, 0.30];
const SIDES = [1, -1];

function axisAngle([x, y, z], a) {
  const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return m9(t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c);
}

function inverse(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const k = 1 / (a * A + b * B + c * C);
  return m9(A * k, (c * h - b * i) * k, (b * f - c * e) * k, B * k, (a * i - c * g) * k, (c * d - a * f) * k, C * k, (b * g - a * h) * k, (a * e - b * d) * k);
}

// A slow, smooth wander in about [-1, 1]: the same for the same moment.
const wander = (t, f, s) => 0.55 * Math.sin(t * f + s * 1.7) + 0.30 * Math.sin(t * f * 2.31 + s * 4.1) + 0.15 * Math.sin(t * f * 4.77 + s * 2.9);
const fract = (x) => x - Math.floor(x);
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// What the bird is doing, as weights, read from the flight state.
export function intent(s) {
  const tuck = clamp(s.tuck);
  const power = smoothstep(0.07, 0.4, s.amp);
  // Rearing back against the air a few metres up, losing the last of the speed.
  // (s.brake: the wings thrown open against the air to shed speed, which only Unbound's bird does.)
  const landing = smoothstep(0.10, 0.42, s.pitch) * smoothstep(25, 13, s.speed) * smoothstep(20, 7, s.agl);
  const flare = s.brake ? Math.max(landing, s.brake * 0.9) : landing;
  // The first strokes off the ground: nose up, slow, low, beating hard.
  const launch = smoothstep(0.10, 0.32, s.pitch) * smoothstep(15.5, 19, s.speed) * smoothstep(38, 27, s.speed) * smoothstep(30, 11, s.agl) * power * (1 - flare);
  // A flat skim down to a run: feet reaching for the ground.
  const reach = smoothstep(5, 2.2, s.agl) * smoothstep(36, 19, s.speed) * (1 - flare) * (1 - launch);
  return {
    tuck: smoothstep(0, 1, tuck), power, flare, launch, reach,
    slow: smoothstep(36, 21, s.speed),
    fast: smoothstep(56, 112, s.speed),
    sprint: (s.sprint || 0) * power,
    quiet: (1 - power) * (1 - tuck),
  };
}

// Where in the beat the wings are. c runs 0..1 from the top of the stroke.
function stroke(phase, flare) {
  const D = lerp(0.57, 0.5, flare);
  const at = (c) => {
    c = fract(c);
    const down = c < D;
    const k = down ? c / D : (c - D) / (1 - D);
    return { down, k, wave: down ? Math.cos(Math.PI * k) : -Math.cos(Math.PI * k) };
  };
  const c = fract(phase / TAU + 0.12);
  const now = at(c);
  return {
    c, at, down: now.down, wave: now.wave,
    load: now.down ? Math.sin(Math.PI * now.k) : 0,              // the push of the downstroke
    fold: now.down ? 0 : Math.sin(Math.PI * now.k) ** 1.2,       // the wing drawn in coming up
  };
}

// Joint angles for one wing (side: 1 right, -1 left).
function wingAngles(s, w, side) {
  const A = s.amp * (1 - w.tuck);
  const st = stroke(s.phase, w.flare);
  const up = A * (0.60 + 0.12 * w.sprint + 0.30 * w.launch + 0.06 * w.flare);
  const dn = A * (0.43 + 0.13 * w.sprint + 0.24 * w.launch);
  const beat = (lag) => { const v = st.at(st.c - lag).wave; return v * (v >= 0 ? up : dn); };
  const { load, fold } = st;
  const protract = A * 0.15 * st.wave * (st.down ? 1 : 0.8);
  const squeeze = A * fold * (1 + 0.3 * w.sprint) * (1 - 0.35 * w.flare) * (1 - 0.25 * w.launch);

  const roll = clamp(s.trim, -1.3, 1.3);
  const inner = clamp(side * roll, 0, 1.3), outer = clamp(-side * roll, 0, 1.3);
  const G = clamp((1 / Math.cos(Math.min(Math.abs(roll), 1.1)) - 1) * 0.55 + Math.max(s.pitchRate, 0) * s.speed * 0.016, 0, 1.3) * (1 - w.tuck);
  const aileron = clamp(side * s.rollRate * 0.09, -0.22, 0.22);

  const q = w.quiet, t = s.time, k = side > 0 ? 3 : 11;
  const j1 = wander(t, 2.1, k), j2 = wander(t, 3.4, k + 1), j3 = wander(t, 2.7, k + 2), j4 = wander(t, 5.2, k + 3);

  // The glide: arm a little raised, hand levelling out, the whole wing quietly alive.
  const a = {
    eh: 0.135 + beat(0) * 0.86 + G * 0.035 + w.flare * 0.20 + w.sprint * 0.02,
    ef: 0.080 + beat(0.035) * 1.0 + G * 0.045 + w.flare * 0.24 + q * j1 * 0.024,
    ed: -0.005 + beat(0.105) * 1.12 + A * (load * 0.11 - fold * 0.34) + G * 0.075 + w.flare * 0.24 + q * j3 * 0.040 + outer * 0.035,
    sh: protract + squeeze * 0.24 + inner * 0.055 + w.fast * 0.05,
    sf: protract - squeeze * 0.42 - inner * 0.075 - w.fast * 0.09,
    sd: protract * 1.15 + squeeze * 0.74 + inner * 0.17 + w.fast * 0.25 - w.slow * 0.055,
    th: 0.085 + A * (-0.07 * load + 0.11 * fold) + aileron * 0.3 + w.slow * 0.03,
    tf: 0.085 + A * (-0.13 * load + 0.17 * fold) * (1 - 0.6 * w.flare) + aileron * 0.6 + w.slow * 0.045 + q * j2 * 0.018,
    td: 0.065 + A * (-0.24 * load + 0.30 * fold) * (1 - 0.7 * w.flare) + aileron + w.slow * 0.055 + q * j2 * 0.050 - inner * 0.035,
    // Primaries: how far they fan, how far each lifts under load, how closely they close.
    spread: clamp(0.35 + w.slow * 0.6 + G * 0.5 + outer * 0.4 + A * load * 0.4 - w.fast * 0.6),
    lift: 0.112 + A * (0.18 * load - 0.15 * fold) + G * 0.10 + w.slow * 0.05 + q * j4 * 0.030,
    close: clamp(squeeze * 0.50 + w.fast * 0.12),
    bendP: 0.118 + A * (0.22 * load - 0.22 * fold) + G * 0.11 + outer * 0.025 + w.flare * 0.08 + q * j3 * 0.020,
    bendS: 0.015 + A * (0.07 * load - 0.05 * fold) + G * 0.035 + w.flare * 0.05,
    alula: clamp(Math.max(w.slow * 0.55, w.flare, w.launch * 0.8) + q * Math.max(j4, 0) * 0.12 + G * 0.2),
    cup: w.flare,
  };

  // Landing: wings high and forward, cupped, beating against the way ahead.
  if (w.flare > 0) {
    const brake = w.flare * (-0.10 + A * 0.30 * st.wave);
    a.sh += brake * 0.75;
    a.sf += brake * 0.9;
    a.sd += brake * 1.1;
    a.th += w.flare * (0.11 - A * load * 0.05);
    a.tf += w.flare * 0.17;
    a.td += w.flare * 0.27;
    a.spread = lerp(a.spread, 0.55, w.flare);
    a.lift += w.flare * 0.08;
  }

  // The dive: elbows back, wrists forward, hands laid along the body.
  const T = w.tuck;
  if (T > 0) {
    const shiver = smoothstep(88, 150, s.speed) * T;
    const to = (key, v) => { a[key] = lerp(a[key], v, T); };
    // Held as a long M, tips well out, so the shape still reads from behind.
    to('eh', 0.27); to('ef', 0.06); to('ed', -0.31);
    to('sh', 0.70); to('sf', -0.62); to('sd', 0.86);
    to('th', 0.11); to('tf', 0.13); to('td', 0.13);
    to('spread', 0); to('lift', 0.012); to('close', 0); to('bendP', 0.015); to('bendS', 0); to('alula', 0);
    a.bendP += shiver * 0.022 * Math.sin(t * 71 + side * 2);
    a.ed += shiver * 0.008 * Math.sin(t * 53 + side);
  }
  a.fan = T;
  a.tucked = clamp(squeeze * 1.6 + T);
  a.shiver = smoothstep(95, 170, s.speed);
  return a;
}

const SEC_FOLD = 1.48, TERT_FOLD = 1.62;
const PRIM_FOLD = [1.12, 1.15, 1.185, 1.225, 1.27, 1.32, 1.38];

function poseWing(rig, a, side, t, out) {
  const bone = (name) => rig.rest[sided(name, 'R')];
  const put = (name, M) => { out[rig.index[sided(name, side > 0 ? 'R' : 'L')]] = side > 0 ? M : mirror(M); };
  const S = bone('humerus').head, E0 = bone('forearm').head, W0 = bone('hand').head, H0 = bone('hand').tail;
  const Rh = chain(rz(a.eh), ry(-a.sh), rx(a.th));
  const E = add(S, mv(Rh, sub(E0, S)));
  const Rf = chain(rz(a.ef), ry(-a.sf), rx(a.tf));
  const W = add(E, mv(Rf, sub(W0, E0)));
  const Rd = chain(rz(a.ed), ry(-a.sd), rx(a.td));
  const under = add(W, v3(0, -0.055 * a.tucked, 0));
  put('humerus', about(Rh, S, S));
  put('forearm', about(Rf, E0, E));
  put('hand', about(Rd, W0, under));

  // The skin in front of the arm stretches from shoulder to wrist; feathers on it keep pointing back.
  const e = (a.eh + a.ef) / 2, twist = (a.th + a.tf) / 2;
  const d0 = sub(W0, S), d = sub(W, S);
  const up = mv(rz(e), v3(0, 1, 0)), back = mv(mm(rz(e), rx(twist)), v3(0, 0, 1));
  const rest = m9(d0[0], 0, 0, d0[1], 1, 0, d0[2], 0, 1);
  const now = m9(d[0], up[0], back[0], d[1], up[1], back[1], d[2], up[2], back[2]);
  put('pata', about(mm(now, inverse(rest)), S, S));

  // Flight feathers hang from the arm: where they start follows it, where they point is their own.
  const T = a.fan;
  const bearing = (b) => Math.atan2(b.tail[2] - b.head[2], b.tail[0] - b.head[0]);
  for (let g = 0; g < 4; g++) {
    const b = bone(SEC[g]);
    const head = add(E, mv(Rf, sub(b.head, E0)));
    const near = g / 3;                                     // 1 beside the wrist
    const e2 = lerp(a.ef, a.ed, near * near * 0.45), tw = lerp(a.tf, a.td, near * 0.35);
    const follow = (a.sf * (0.20 + 0.2 * near) + a.sd * 0.28 * near * near) * (1 - T);
    const turn = lerp(follow, SEC_FOLD - bearing(b), T);
    put(SEC[g], about(chain(rz(e2), ry(-turn), rx(tw)), b.head, add(head, v3(0, -0.012 * T * (3 - g), 0))));
  }
  const t0 = bone('tert');
  const tertHead = add(S, mv(Rh, sub(t0.head, S)));
  put('tert', about(chain(rz(lerp(a.eh * 0.98, 0.06, T)), ry(-lerp(a.sh * 0.30, TERT_FOLD - bearing(t0), T)), rx(a.th * 0.85)), t0.head, add(tertHead, v3(-0.05 * T, 0.012 * T, 0))));

  for (let p = 0; p < 7; p++) {
    const b = bone(PRIM[p]);
    const head = add(under, mv(Rd, sub(b.head, W0)));
    const bear = bearing(b);
    const finger = clamp((p - 1) / 5);
    // Opening pushes the outer feathers forward; closing gathers them all toward the middle one.
    const open = a.sd - (p - 2.6) * 0.020 * a.spread + (0.72 - bear) * a.close * 0.45;
    const turn = lerp(open, PRIM_FOLD[p] - bear, T);
    const flutter = (a.shiver * 0.010 + 0.0035) * Math.sin(t * (23 + p * 3.1) + p * 2.2 + side) * (1 - T * 0.7) * finger;
    const raise = a.lift * (0.20 + 1.05 * finger ** 1.5) - a.lift * 0.35 + flutter;
    const axis = v3(-Math.sin(bear), 0, Math.cos(bear));
    // The innermost lie back along the secondaries, so they take the forearm's tilt, not the
    // hand's, and slide beneath as the wing folds: rolled with the hand they would cut through.
    const handed = clamp(p / 3);
    // Each finger also turns a little on its own shaft, so the spread hand never thins to wires.
    const own = axisAngle(v3(Math.cos(bear), 0, Math.sin(bear)), 0.17 * finger ** 1.5 * (1 - T));
    const R = chain(rz(lerp(a.ef, a.ed, handed)), ry(-turn), rx(lerp(a.tf, a.td * (1 + 0.45 * finger), handed)), axisAngle(axis, raise * (1 - T)), own);
    const tuckUnder = -0.030 * a.tucked * (1 - handed) * (1 - T);
    put(PRIM[p], about(R, b.head, add(head, v3(0, T * (0.045 - 0.016 * p) + tuckUnder, 0))));
  }
  const al = bone('alula');
  const alHead = add(under, mv(Rd, sub(al.head, W0)));
  put('alula', about(chain(Rd, ry(a.alula * 0.34), rz(a.alula * 0.17)), al.head, add(alHead, v3(0, a.alula * 0.02, 0))));
}

function poseNeck(rig, s, w, motion, out) {
  const roll = wrapAngle(s.roll);
  const level = 1 - smoothstep(1.3, 2.1, Math.abs(roll));      // no keeping level through a barrel roll
  const counter = clamp(roll * 0.66, -0.7, 0.7) * level;
  const turn = clamp(s.trim, -1.2, 1.2) * 0.20 * (1 - w.tuck);
  const gaze = w.quiet * wander(s.time, 0.53, 21);
  const nod = w.quiet * wander(s.time, 0.71, 29);
  const rear = Math.max(w.flare, w.launch * 0.55);
  // The neck takes up the heave of the body, so the head rides level.
  const steady = -motion.heave * 0.50 - motion.pitch * 0.5;
  const n1 = rig.rest.neck1, n2 = rig.rest.neck2, hd = rig.rest.head;
  const r1 = chain(rz(counter * 0.22), ry(-turn * 0.3 - gaze * 0.03), rx(steady + rear * 0.30 - w.sprint * 0.030 - w.tuck * 0.075 - w.flare * s.pitch * 0.18));
  const p2 = add(n1.head, mv(r1, sub(n2.head, n1.head)));
  const r2 = chain(rz(counter * 0.62), ry(-turn * 0.65 - gaze * 0.085), rx(steady * 1.25 + rear * 0.08 - w.sprint * 0.045 - w.tuck * 0.050 - rear * s.pitch * 0.45 + nod * 0.02));
  const p3 = add(p2, mv(r2, sub(hd.head, n2.head)));
  const r3 = chain(rz(counter), ry(-turn - gaze * 0.17), rx(-motion.pitch * 0.9 - rear * 0.20 - rear * s.pitch * 0.74 + w.tuck * 0.02 + nod * 0.05 + w.sprint * 0.02));
  out[rig.index.neck1] = about(r1, n1.head, n1.head);
  out[rig.index.neck2] = about(r2, n2.head, p2);
  out[rig.index.head] = about(r3, hd.head, p3);
}

function poseTail(rig, s, w, motion, out) {
  const roll = clamp(s.trim, -1.3, 1.3);
  const spread = clamp(-0.10 + Math.max(w.slow * 0.65, w.flare * 1.35, w.launch * 0.8, w.reach * 0.6) + Math.abs(roll) * 0.34
    + clamp(Math.abs(s.pitchRate) * 0.3) - w.tuck * 0.05 - w.sprint * 0.22 - w.fast * 0.16 * (1 - w.tuck), -0.4, 1.35);
  const lower = 0.015 + w.flare * 0.50 + w.launch * 0.22 + w.slow * 0.07 + w.reach * 0.1 + clamp(s.pitchRate * 0.16, -0.15, 0.24)
    - motion.beat * 0.085 + w.quiet * wander(s.time, 1.9, 41) * 0.045 + w.tuck * 0.13;
  const twist = roll * 0.27 + clamp(s.rollRate * 0.07, -0.3, 0.3) + w.quiet * wander(s.time, 1.35, 43) * 0.085;
  const hips = rig.rest.hips, tail = rig.rest.tail;
  const Rhip = rx(lower * 0.28);
  const H = about(Rhip, hips.head, hips.head);
  out[rig.index.hips] = H;
  const base = carry(H, tail.head);
  const Rt = chain(rz(-twist), ry(-clamp(s.rollRate * 0.035, -0.12, 0.12)), rx(lower));
  const T = about(Rt, tail.head, base);
  out[rig.index.tail] = T;
  for (let i = 0; i < 4; i++) {
    const b = rig.rest[TAIL[i]];
    const fan = TAIL_FAN[i] * spread * (1 + 0.1 * Math.abs(spread));
    out[rig.index[TAIL[i]]] = about(mm(Rt, ry(fan)), b.head, carry(T, b.head));
  }
  return T;
}

// Streamers trail the way the bird has come: they bend with its turning, sag when it is slow,
// and carry a wave from root to tip.
function poseStreamers(rig, s, w, motion, tail, down, out) {
  const roll = wrapAngle(s.roll);
  const pitching = s.pitchRate * Math.cos(roll) + s.yawRate * Math.sin(roll);
  const turning = s.yawRate * Math.cos(roll) - s.pitchRate * Math.sin(roll);
  const v = Math.max(s.speed, 15);
  const hz = 1.35 + v / 38;
  for (const side of SIDES) {
    const n = side > 0 ? 'R' : 'L';
    let at = carry(tail, rig.rest[sided(STR[0], n)].head);
    for (let i = 0; i < 7; i++) {
      const b = rig.rest[sided(STR[i], n)];
      const u = (i + 0.5) / 7, along = u * 4.55;
      const lag = along / v;
      const sag = clamp(9.8 * along / (v * v) * 3.2, 0, 0.75);
      const ripple = (0.020 + 0.105 * u) * (1 - 0.45 * w.fast) * (1 + w.flare * 0.5);
      const ph = s.time * TAU * hz - along * 2.35 + side * 0.85;
      const heave = motion.amp * 0.20 * u * Math.sin(motion.phase - along * 1.35);
      // Positive lowers the tip; `down` is the pull of the ground in the body's own axes.
      const dip = -down[1] * sag * (1 - w.tuck) - clamp(pitching * lag * 3.0, -0.5, 0.5) + (ripple + w.tuck * 0.075 * u) * Math.sin(ph) + heave
        + (0.020 - 0.055 * w.fast * (1 - w.tuck)) * u + w.flare * 0.34 * (1 - u * 0.5) + w.tuck * 0.13 * (1 - u * 0.5);
      const swing = down[0] * sag * 0.9 + clamp(turning * lag * 3.0, -0.5, 0.5) + ripple * 0.62 * Math.sin(ph * 0.79 + side * 1.9)
        // In a dive they part and whip, so the eye behind sees two lines and not two points.
        + side * (w.slow * 0.05 + w.tuck * 0.060 * (1 - u * 1.2) - w.fast * 0.035 * (1 - w.tuck)) * (1 - u * 0.4);
      const twist = clamp(s.rollRate * lag * 2.6, -1.5, 1.5) - clamp(s.trim, -1.2, 1.2) * 0.12 * u + 0.28 * u * Math.sin(ph * 0.5 + side);
      const R = chain(rz(twist), ry(swing), rx(dip + motion.tailDip * (1 - u)));
      out[rig.index[sided(STR[i], n)]] = about(R, b.head, at);
      at = add(at, mv(R, sub(b.tail, b.head)));
    }
  }
}

function poseLegs(rig, s, w, out) {
  const down = clamp(w.flare * 1.15);
  const swing = Math.max(down * 2.02, w.launch * 1.10, w.reach * 1.55);
  const toes = Math.max(down * 2.80, w.launch * 0.75, w.reach * 2.35);
  const open = clamp(Math.max(w.flare * 1.4, w.reach, w.launch * 0.5));
  const run = w.launch * wander(s.time, 13, 51) * 0.22;
  for (const side of SIDES) {
    const n = side > 0 ? 'R' : 'L';
    const leg = rig.rest[sided('leg', n)], foot = rig.rest[sided('foot', n)];
    const hip = carry(out[rig.index.hips], leg.head);
    const Rl = chain(ry(side * open * 0.10), rx(swing + run * side));
    const ankle = add(hip, mv(Rl, sub(foot.head, leg.head)));
    out[rig.index[sided('leg', n)]] = about(Rl, leg.head, hip);
    // Narrow while trailing, spread wide to meet the ground.
    const narrow = m9(lerp(0.42, 1.08, open), 0, 0, 0, 1, 0, 0, 0, 1);
    out[rig.index[sided('foot', n)]] = about(chain(ry(side * open * 0.12), rx(toes + run * side * 1.6), narrow), foot.head, ankle);
  }
}

export function makeRig(header) {
  const index = {}, rest = {};
  header.bones.forEach((b, i) => {
    index[b.name] = i;
    rest[b.name] = b;
  });
  return { index, rest, count: header.bones.length };
}

// s: { time, phase, amp, tuck, sprint, roll (with any spin), trim (banked into a turn),
//      pitch, speed, agl, rollRate, pitchRate, yawRate, down: world down in body axes }
// With wingsOnly, only the bones the wingtips need are worked out.
export function poseBird(rig, s, wingsOnly = false) {
  OUT[3] = OUT[9] = OUT[12] = 0;
  const w = intent(s);
  const out = new Array(rig.count).fill(IDENT);
  const A = s.amp * (1 - w.tuck);
  const c = fract(s.phase / TAU + 0.12);
  // The body rides up on each downstroke and settles on each upstroke.
  const motion = {
    heave: A * (0.105 + 0.05 * w.sprint + 0.04 * w.launch) * -Math.cos(TAU * (c - 0.07)),
    pitch: A * 0.034 * Math.sin(TAU * c) * (1 + w.launch) + w.quiet * wander(s.time, 1.15, 57) * 0.006,
    beat: A * Math.sin(TAU * (c - 0.28)),
    amp: A, phase: TAU * c, tailDip: 0,
  };
  const right = wingAngles(s, w, 1), left = wingAngles(s, w, -1);
  poseWing(rig, right, 1, s.time, out);
  poseWing(rig, left, -1, s.time, out);
  const body = about(rx(motion.pitch), v3(0, 0, 0), v3(0, motion.heave + w.quiet * wander(s.time, 1.7, 61) * 0.018, 0));
  const bendPrimary = [right.bendP, left.bendP];
  if (wingsOnly) {
    const tips = [rig.index['prim4.R'], rig.index['prim4.L']];
    // The other wing bones go back as they stand, in arrays of their own.
    for (let i = 0; i < rig.count; i++) {
      if (tips.includes(i)) out[i] = compose(body, out[i]);
      else if (out[i] !== IDENT) out[i] = [...out[i]];
    }
    return { bones: out, bendPrimary };
  }
  poseNeck(rig, s, w, motion, out);
  const tail = poseTail(rig, s, w, motion, out);
  poseStreamers(rig, s, w, motion, tail, s.down || DOWN, out);
  poseLegs(rig, s, w, out);

  for (let i = 0; i < rig.count; i++) out[i] = compose(body, out[i]);
  return {
    bones: out, intent: w,
    bendPrimary, bendSecondary: [right.bendS, left.bendS],
    bendTail: 0.02 + w.flare * 0.10 + clamp(s.pitchRate * 0.05, -0.05, 0.07) + motion.beat * -0.03,
    flutter: (0.25 + w.fast * 1.3 + w.flare * 1.2 + motion.amp * 0.3) * (1 - w.tuck * 0.6),
  };
}

// The tip of the longest primary, in the bird's own axes.
const TIP_LENGTH = 1.98;
export function wingTip(rig, posed, side) {
  const rest = rig.rest['prim4.R'].tail;
  const bend = posed.bendPrimary[side > 0 ? 0 : 1];
  const p = [side * rest[0], rest[1] + bend * TIP_LENGTH * 0.6, rest[2]];
  return apply(posed.bones[rig.index[`prim4.${side > 0 ? 'R' : 'L'}`]], p);
}
