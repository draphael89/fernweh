// The Sleeper's body (docs/sleeper.md). One continuous mesh is made once, from a smooth union of
// the skeleton's capsules and what is sculpted on them, in a standing rest pose; every frame each
// capsule carries its part of that skin to where view.sleeper.skeleton() says it is. On it grow
// trees, moss beards and long threads; about it go birds, breath, dust, spray, mist and its own
// shadow. Nothing here decides where it is: the skeleton is the only source of its shape.
import { program, mesh } from '../gl/gl.js';
import { V, clamp, lerp, smoothstep, boxVisible } from '../core/math.js';
import { createRng, hashInts } from '../core/rng.js';
import { sculptor } from './landmark-meshes.js';
import * as G from './sleeper-shaders.js';

const LEGS = ['FL', 'FR', 'BL', 'BR'];
const CHAIN = ['rump', 'back', 'withers', 'neck1', 'neck2', 'head', 'snout'];
const SEGMENTS = [
  ...CHAIN.slice(0, 6).map((a, i) => [a, CHAIN[i + 1]]),
  ...LEGS.flatMap((X) => [[`hip${X}`, `knee${X}`], [`knee${X}`, `foot${X}`]]),
];
// Joints that get a bone of their own, so a bend folds round instead of pinching: [before, after].
const HELPERS = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [6, 7], [8, 9], [10, 11], [12, 13]];
const SEG = SEGMENTS.length;                       // 14, then 9 helpers
const HEAD = 5;
// At each hip, anchored on it: the body's own turn (pelvis), and half way to the thigh's.
const PELVIS = SEG + HELPERS.length;               // 23..26
const HIPS = PELVIS + 4;                           // 27..30
const isPelvis = (b) => b >= PELVIS && b < HIPS;
const radiusOf = (sk, name) => sk.radii[name.startsWith('hip') ? 'hip' : name.startsWith('knee') ? 'knee' : name.startsWith('foot') ? 'foot' : name];
const jointOf = (sk, name) => {
  const p = sk.joints[name];
  return Array.isArray(p) ? p : [p.x, p.y, p.z];
};
const across = (v, u) => V.norm(V.mad(v, u, -V.dot(v, u)));

// Rodrigues: turn s the same way that takes direction a to direction b.
function carry(s, a, b) {
  const axis = V.cross(a, b);
  const sin = V.len(axis), cos = V.dot(a, b);
  if (sin < 1e-6) return s;
  const k = V.scale(axis, 1 / sin);
  return V.add(V.add(V.scale(s, cos), V.scale(V.cross(k, s), sin)), V.scale(k, V.dot(k, s) * (1 - cos)));
}

// A frame for every capsule: along it (u), to its right (s), and the third (t).
function poseOf(sk) {
  const seg = SEGMENTS.map(([a, b]) => {
    const A = jointOf(sk, a), B = jointOf(sk, b);
    const d = V.sub(B, A);
    const L = Math.max(V.len(d), 1e-3);
    return { A, B, u: V.scale(d, 1 / L), L, ra: radiusOf(sk, a), rb: radiusOf(sk, b) };
  });
  const right = V.norm(V.sub(
    V.add(jointOf(sk, 'hipFR'), jointOf(sk, 'hipBR')),
    V.add(jointOf(sk, 'hipFL'), jointOf(sk, 'hipBL')),
  ));
  const side = (u) => {
    const s = V.mad(right, u, -V.dot(right, u));
    return V.len(s) > 0.15 ? V.norm(s) : V.norm(V.cross(u, [0, 1, 0]));
  };
  seg[0].s = side(seg[0].u);
  seg[1].s = side(seg[1].u);
  // Up the neck the side is carried from joint to joint, so a curled neck does not twist.
  for (let i = 2; i <= HEAD; i++) seg[i].s = across(carry(seg[i - 1].s, seg[i - 1].u, seg[i].u), seg[i].u);
  for (let i = HEAD + 1; i < SEG; i++) seg[i].s = side(seg[i].u);
  for (const f of seg) f.t = V.cross(f.u, f.s);
  const help = HELPERS.map(([a, b]) => {
    const p = seg[a], q = seg[b];
    const u = V.norm(V.add(p.u, q.u));
    const s = across(V.add(p.s, q.s), u);
    return { A: q.A, u, s, t: V.cross(u, s), L: 1, ra: q.ra, rb: q.ra };
  });
  // The hips. The haunch turns with the body about the very joint the thigh swings on.
  const pelvis = [], half = [];
  LEGS.forEach((X, i) => {
    const trunk = seg[X[0] === 'F' ? 1 : 0], thigh = seg[HEAD + 1 + i * 2];
    const u = V.norm(V.scale(V.cross(trunk.s, trunk.u), -1));      // down, as the body has it
    const s = across(right, u);
    const r = (trunk.ra + trunk.rb) / 2;
    pelvis.push({ A: thigh.A, u, s, t: V.cross(u, s), L: 1, ra: r, rb: r });
    const mu = V.norm(V.add(u, thigh.u));
    const ms = across(V.add(s, thigh.s), mu);
    half.push({ A: thigh.A, u: mu, s: ms, t: V.cross(mu, ms), L: 1, ra: r, rb: thigh.ra });
  });
  return { all: [...seg, ...help, ...pelvis, ...half], seg, right };
}

// The standing shape the skin is made in: the first skeleton's lengths and radii, posed as the
// lore has it. Rest space is x right, y up, z toward the tail.
function restSkeleton(sk) {
  const len = (a, b) => V.dist(jointOf(sk, a), jointOf(sk, b));
  const dir = (fwd, up, lat = 0) => V.norm([lat, up, -fwd]);
  const joints = {};
  const CH = [dir(1, 0.35), dir(1, -0.23), dir(0.34, 0.94), dir(0.71, 0.71), dir(0.41, -0.91), dir(0.24, -0.97)];   // neck up 70°, over at 45°, head hung
  joints.rump = [0, 0, 0];
  for (let i = 1; i < CHAIN.length; i++) joints[CHAIN[i]] = V.mad(joints[CHAIN[i - 1]], CH[i - 1], len(CHAIN[i - 1], CHAIN[i]));
  const mid = V.lerp(joints.rump, joints.withers, 0.5);

  // Where each hip sits in the body, read from the skeleton in the body's own directions.
  const pose = poseOf(sk);
  const fwdS = V.norm(V.sub(jointOf(sk, 'withers'), jointOf(sk, 'rump')));
  const rightS = across(pose.right, fwdS);
  const upS = V.cross(rightS, fwdS);
  const midS = V.lerp(jointOf(sk, 'rump'), jointOf(sk, 'withers'), 0.5);
  const fwdR = V.norm(V.sub(joints.withers, joints.rump));
  const rightR = [1, 0, 0];
  const upR = V.cross(rightR, fwdR);
  let footY = 0;
  for (const X of LEGS) {
    const d = V.sub(jointOf(sk, `hip${X}`), midS);
    const hip = V.mad(V.mad(V.mad(mid, fwdR, V.dot(d, fwdS)), upR, V.dot(d, upS)), rightR, V.dot(d, rightS));
    const side = X[1] === 'L' ? -1 : 1;
    const fore = X[0] === 'F';
    // Bent a little, between straight and a full stride, so that neither strains the skin.
    const knee = V.mad(hip, dir(fore ? 0.34 : -0.36, -1, 0.12 * side), len(`hip${X}`, `knee${X}`));
    const foot = V.mad(knee, dir(fore ? -0.2 : 0.22, -1, -0.02 * side), len(`knee${X}`, `foot${X}`));
    joints[`hip${X}`] = hip;
    joints[`knee${X}`] = knee;
    joints[`foot${X}`] = foot;
    footY += foot[1] / 4;
  }
  const lift = sk.radii.foot * 0.7 - footY;
  for (const k of Object.keys(joints)) joints[k] = [joints[k][0], joints[k][1] + lift, joints[k][2]];
  return { joints, radii: { ...sk.radii } };
}

// ------------------------------------------------------------- the shape
const NOISE = (() => {
  const rng = createRng(0x51ee9e4);
  return Float32Array.from({ length: 4096 }, () => rng() * 2 - 1);
})();
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const ax = Math.imul(xi, 73856093), bx = Math.imul(xi + 1, 73856093);
  const ay = Math.imul(yi, 19349663), by = Math.imul(yi + 1, 19349663);
  const az = Math.imul(zi, 83492791), bz = Math.imul(zi + 1, 83492791);
  const a = NOISE[(ax ^ ay ^ az) & 4095], b = NOISE[(bx ^ ay ^ az) & 4095];
  const c = NOISE[(ax ^ by ^ az) & 4095], d = NOISE[(bx ^ by ^ az) & 4095];
  const e = NOISE[(ax ^ ay ^ bz) & 4095], f = NOISE[(bx ^ ay ^ bz) & 4095];
  const g = NOISE[(ax ^ by ^ bz) & 4095], h = NOISE[(bx ^ by ^ bz) & 4095];
  const k = a + (b - a) * u, l = c + (d - c) * u, m = e + (f - e) * u, n = g + (h - g) * u;
  const o = k + (l - k) * v, p = m + (n - m) * v;
  return o + (p - o) * w;
}

// A tapered capsule (after I. Quilez), as a distance.
function coneDistance(p, x, y, z) {
  const pax = x - p.ax, pay = y - p.ay, paz = z - p.az;
  const along = pax * p.bx + pay * p.by + paz * p.bz;
  if (p.l2 < 1) return Math.hypot(pax, pay, paz) - p.r1;
  const zz = along - p.l2;
  const qx = pax * p.l2 - p.bx * along, qy = pay * p.l2 - p.by * along, qz = paz * p.l2 - p.bz * along;
  const x2 = qx * qx + qy * qy + qz * qz;
  const y2 = along * along * p.l2, z2 = zz * zz * p.l2;
  const k = Math.sign(p.rr) * p.rr * p.rr * x2;
  if (Math.sign(zz) * p.a2 * z2 > k) return Math.sqrt(x2 + z2) * p.il2 - p.r2;
  if (Math.sign(along) * p.a2 * y2 < k) return Math.sqrt(x2 + y2) * p.il2 - p.r1;
  return (Math.sqrt(x2 * p.a2 * p.il2) + along * p.rr) * p.il2 - p.r1;
}
function ellipsoidDistance(p, x, y, z) {
  const dx = x - p.cx, dy = y - p.cy, dz = z - p.cz;
  const a = dx * p.e[0] + dy * p.e[1] + dz * p.e[2];
  const b = dx * p.e[3] + dy * p.e[4] + dz * p.e[5];
  const c = dx * p.e[6] + dy * p.e[7] + dz * p.e[8];
  const k0 = Math.hypot(a / p.r[0], b / p.r[1], c / p.r[2]);
  const k1 = Math.hypot(a / (p.r[0] * p.r[0]), b / (p.r[1] * p.r[1]), c / (p.r[2] * p.r[2]));
  return k1 < 1e-9 ? -Math.min(...p.r) : (k0 * (k0 - 1)) / k1;
}
const distanceTo = (p, x, y, z) => (p.type === 0 ? coneDistance(p, x, y, z) : ellipsoidDistance(p, x, y, z));

// kinds: 0 hide, 1 leg, 2 head, 3 horn, 4 foot
function sculpt(rest) {
  const J = rest.joints, R = rest.radii;
  const prims = [];
  const folds = [];
  const cone = (a, b, r1, r2, k, kind, rough = 1) => {
    const ba = V.sub(b, a);
    let l2 = V.dot(ba, ba);
    // One end swallowing the other is only a ball.
    if (Math.abs(r1 - r2) >= Math.sqrt(l2) * 0.98) {
      if (r2 > r1) { a = b; r1 = r2; } else r2 = r1;
      l2 = 0;
    }
    const rr = r1 - r2;
    prims.push({
      type: 0, ax: a[0], ay: a[1], az: a[2], bx: l2 ? ba[0] : 0, by: l2 ? ba[1] : 0, bz: l2 ? ba[2] : 0,
      r1, r2, l2, rr, a2: l2 - rr * rr, il2: l2 ? 1 / l2 : 0, k, kind, rough, size: (r1 + r2) / 2,
    });
  };
  const ellipsoid = (c, axes, r, k, kind, rough = 1, cut = false) => {
    prims.push({ type: 1, cx: c[0], cy: c[1], cz: c[2], e: axes.flat(), r, k, kind, rough, cut, size: (r[0] + r[1] + r[2]) / 3 });
  };
  const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const ball = (c, r, k, kind, rough = 1, cut = false) => ellipsoid(c, AXES, [r, r, r], k, kind, rough, cut);

  const pose = poseOf(rest);
  const seg = pose.seg;
  const upOf = (f) => V.cross(f.s, f.u);

  // The trunk: three capsules, a heavy rump, a hump at the shoulders and a belly that sags.
  cone(J.rump, J.back, R.rump, R.back, 34, 0);
  cone(J.back, J.withers, R.back, R.withers, 34, 0);
  const up0 = upOf(seg[0]), up1 = upOf(seg[1]);
  ellipsoid(V.mad(J.rump, up0, R.rump * 0.17), [seg[0].s, up0, seg[0].u], [R.rump * 1.02, R.rump * 1.17, R.rump * 1.16], 28, 0);
  ellipsoid(V.mad(J.back, up0, -R.back * 0.3), [seg[0].s, up0, seg[0].u], [R.back * 0.82, R.back * 0.88, R.back * 1.35], 30, 0);
  ellipsoid(V.mad(J.back, up0, R.back * 0.34), [seg[0].s, up0, seg[0].u], [R.back * 0.7, R.back * 0.78, R.back * 1.05], 30, 0);
  ball(V.mad(J.withers, up1, R.withers * 0.42), R.withers * 0.78, 24, 0);

  // Haunches and shoulders: the legs grow out of the body, they are not pinned to it.
  const spineAt = (p) => {
    const ab = V.sub(J.withers, J.rump);
    const t = clamp(V.dot(V.sub(p, J.rump), ab) / V.dot(ab, ab), 0.04, 0.96);
    return [V.lerp(J.rump, J.withers, t), lerp(R.rump, R.withers, t)];
  };
  for (const X of LEGS) {
    const hip = J[`hip${X}`], knee = J[`knee${X}`], foot = J[`foot${X}`];
    const [s, r] = spineAt(hip);
    cone(V.lerp(s, hip, 0.25), hip, r * 0.66, R.hip * 1.3, 30, 0);
    cone(hip, V.lerp(hip, knee, 0.42), R.hip * 1.42, lerp(R.hip, R.knee, 0.42) * 0.9, 18, 1);
    // Reed legs: thin shafts, knotted joints.
    cone(hip, knee, R.hip, R.knee * 0.92, 14, 1);
    cone(knee, foot, R.knee * 0.86, R.foot * 0.84, 10, 1);
    ball(knee, R.knee * 1.36, 10, 1);
    // The point of the joint, jutting like a broken bough.
    const back = X[0] === 'F' ? -1 : 1;
    cone(knee, [knee[0], knee[1] + R.knee * 0.5, knee[2] - back * R.knee * 1.9], R.knee * 0.72, R.knee * 0.2, 6, 1);
    ball(V.lerp(knee, foot, 0.56), lerp(R.knee, R.foot, 0.56) * 1.04, 8, 1);
    // A pad, and toes that splay like roots.
    ellipsoid([foot[0], foot[1] - R.foot * 0.1, foot[2] - R.foot * 0.3], AXES, [R.foot * 1.35, R.foot * 0.85, R.foot * 1.55], 12, 4);
    for (const [fx, lat, long] of [[1, -0.75, 3.1], [1, 0.05, 3.5], [1, 0.8, 3.0], [-1, 0.2, 2.0]]) {
      const end = [foot[0] + lat * R.foot * long * 0.75, foot[1] - R.foot * 0.55, foot[2] - fx * R.foot * long];
      cone(foot, end, R.foot * 0.64, R.foot * 0.17, 7, 4);
    }
    folds.push({ c: knee, u: V.norm(V.sub(foot, hip)), R: R.knee * 1.7, gap: R.knee * 0.55, depth: R.knee * 0.12 });
    // Burls and knots, as on old wood: no two stretches of a leg alike.
    const knot = createRng(hashInts(0x6b07, LEGS.indexOf(X)));
    for (let i = 0; i < 7; i++) {
      const upper = i < 3;
      const a = upper ? hip : knee, b = upper ? knee : foot;
      const t = knot.range(0.18, 0.9);
      const r = lerp(upper ? R.hip : R.knee, upper ? R.knee : R.foot, t);
      const turn = knot() * Math.PI * 2;
      const p = V.add(V.lerp(a, b, t), [Math.cos(turn) * r * 0.62, 0, Math.sin(turn) * r * 0.62]);
      ellipsoid(p, AXES, [r * knot.range(0.5, 0.68), r * knot.range(0.9, 1.7), r * knot.range(0.5, 0.68)], 7, 1);
    }
  }

  // The neck, with a heavy throat where it leaves the shoulders.
  cone(J.withers, J.neck1, R.withers * 0.94, R.neck1 * 1.08, 30, 0);
  cone(J.neck1, J.neck2, R.neck1, R.neck2, 16, 0);
  cone(J.neck2, J.head, R.neck2, R.head * 0.78, 14, 0);
  cone(V.mad(J.withers, upOf(seg[2]), -R.withers * 0.28), V.mad(J.neck1, upOf(seg[2]), -R.neck1 * 0.42), R.withers * 0.55, R.neck1 * 0.6, 24, 0);
  for (const [name, i] of [['neck1', 2], ['neck2', 3], ['withers', 1]]) {
    folds.push({ c: J[name], u: V.norm(V.add(seg[i].u, seg[i + 1].u)), R: R[name] * 1.45, gap: Math.max(R[name] * 0.3, 11), depth: R[name] * 0.08 });
  }

  // Rocky points along the spine: plates and crags, tallest over the shoulders.
  const rng = createRng(0x7a11);
  let walked = 10;
  for (let i = 0; i < 4; i++) {
    const f = seg[i];
    const up = upOf(f);
    for (; walked < f.L; walked += 25 + rng() * 17) {
      const t = walked / f.L;
      const r = lerp(f.ra, f.rb, t) * (i === 2 ? lerp(0.9, 1, t) : 1);
      const lateral = (rng() - 0.5) * r * 0.22;
      const base = V.mad(V.mad(V.lerp(f.A, f.B, t), up, r * 0.86), f.s, lateral);
      const high = r * (0.2 + rng() * 0.24) * (i >= 2 ? 0.9 : 1);
      const tip = V.mad(V.mad(base, up, high), f.u, -high * (0.5 + rng() * 0.5));
      cone(base, tip, r * (0.12 + rng() * 0.06), r * 0.022, 7, 0, 0.55);
    }
    walked -= f.L;
  }

  // The head: long, heavy browed, with a jaw under it and two swept horns like dead boughs.
  const h = seg[HEAD];
  const u = h.u, s = h.s, d = upOf(h);
  const r = R.head, q = R.snout;
  const at = (base, a, b, c) => V.mad(V.mad(V.mad(base, u, a), s, b), d, c);
  ellipsoid(at(J.head, r * 0.12, 0, r * 0.04), [s, d, u], [r * 0.88, r * 0.9, r * 1.18], 13, 2, 0.85);
  cone(at(J.head, r * 0.4, 0, -r * 0.02), J.snout, r * 0.6, q * 1.06, 14, 2, 1.1);
  ellipsoid(at(J.snout, q * 0.15, 0, q * 0.1), [s, d, u], [q * 1.34, q * 1.08, q * 1.3], 6, 2, 0.7);
  cone(at(J.head, r * 0.22, 0, -r * 0.7), at(J.snout, -q * 0.7, 0, -q * 1.62), r * 0.32, q * 0.52, 3, 2, 0.8);
  // A ridge down the long face, knuckled like a root, and a cheek ridge on either side.
  for (let i = 0; i < 4; i++) {
    const t = 0.18 + i * 0.19;
    ball(at(V.lerp(J.head, J.snout, t), 0, 0, lerp(r * 0.6, q * 1.0, t)), lerp(r * 0.2, q * 0.36, t), 5, 2, 0.6);
  }
  for (const m of [-1, 1]) {
    cone(at(J.head, r * 0.3, m * r * 0.68, -r * 0.1), at(V.lerp(J.head, J.snout, 0.78), 0, m * q * 0.92, 0), r * 0.2, q * 0.26, 4, 2, 0.6);
    // The angle of the jaw.
    ball(at(J.head, r * 0.08, m * r * 0.52, -r * 0.55), r * 0.4, 8, 2, 0.7);
    // And its nostrils stand proud.
    ball(at(J.snout, q * 0.62, m * q * 0.7, q * 0.55), q * 0.56, 4, 2, 0.4);
  }
  const eyes = [];
  // Eyes set a little to the front, so that from ahead it looks at you with both.
  const out = { s: 0.84, d: 0.54 };
  for (const m of [-1, 1]) {
    cone(at(J.head, -r * 0.2, m * r * 0.6, r * 0.66), at(J.head, r * 0.92, m * r * 0.5, r * 0.52), r * 0.26, r * 0.16, 7, 2, 0.4);
    const eye = at(J.head, r * 0.5, m * r * 0.64, r * 0.35);
    ball(at(eye, 0, m * out.s * r * 0.2, out.d * r * 0.2), r * 0.25, 0, 2, 0, true);
    ellipsoid(eye, [s, d, u], [r * 0.2, r * 0.2, r * 0.27], 3, 2, 0);
    eyes.push(at(eye, 0, m * out.s * r * 0.17, out.d * r * 0.17));
    ball(at(J.snout, q * 1.02, m * q * 0.66, q * 0.42), q * 0.36, 0, 2, 0, true);
    // Horns: back and up from the crown, then out.
    const a = at(J.head, -r * 0.34, m * r * 0.52, r * 0.6);
    const b = at(a, -r * 0.8, m * r * 0.72, r * 0.64);
    const c = at(b, -r * 1.05, m * r * 0.5, r * 0.18);
    cone(a, b, r * 0.28, r * 0.17, 6, 3, 0.35);
    cone(b, c, r * 0.17, r * 0.045, 3, 3, 0.25);
    // Tines, as a dead crown has them.
    cone(V.lerp(a, b, 0.82), at(b, r * 0.2, m * r * 0.3, r * 0.82), r * 0.13, r * 0.035, 4, 3, 0.25);
    cone(V.lerp(a, b, 0.36), at(a, r * 0.2, m * r * 0.9, r * 0.5), r * 0.12, r * 0.035, 4, 3, 0.25);
    cone(V.lerp(b, c, 0.45), at(V.lerp(b, c, 0.45), -r * 0.1, -m * r * 0.18, r * 0.75), r * 0.1, r * 0.03, 4, 3, 0.2);
  }

  const face = { eyes, along: u, up: d, size: r * 0.28, mouth: V.lerp(J.head, J.snout, 0.72), head: J.head, headR: r };
  return { prims, folds, face, seg };
}

// Weathering: broad swellings, cracks between plates, folds at the joints, furrows on the legs.
function weather(shape, p, x, y, z, out) {
  const amp = Math.min(p.size * 0.115, 11) * p.rough;
  let d = 0, groove = 0;
  if (amp > 0.05) {
    if (p.kind === 1 || p.kind === 4) {
      d = (vnoise(x / 9.5, y / 62, z / 9.5) * 1.05 + vnoise(x / 23, y / 34, z / 23) * 0.75 + vnoise(x / 4.6, y / 13, z / 4.6) * 0.34) * amp;
      groove = Math.max(0, vnoise(x / 9.5, y / 62, z / 9.5)) * 0.9;
    } else {
      d = (vnoise(x / 47, y / 47, z / 47) * 0.95 + vnoise(x / 21 + 7.3, y / 21, z / 21) * 0.6 + vnoise(x / 9.5, y / 9.5 + 3.1, z / 9.5) * 0.3) * amp;
      // Cracks between great plates of hide, longer down than across.
      const c = Math.abs(vnoise(x / 31 + 17, y / 44, z / 29));
      const crack = Math.max(0, 1 - c / 0.17);
      d += crack * crack * amp * 0.75;
      groove = crack;
    }
  }
  for (const f of shape.folds) {
    const dx = x - f.c[0], dy = y - f.c[1], dz = z - f.c[2];
    const far = Math.hypot(dx, dy, dz) / (f.R * 1.5);
    if (far >= 1) continue;
    const along = dx * f.u[0] + dy * f.u[1] + dz * f.u[2] + vnoise(x / 19, y / 19, z / 19) * f.gap * 0.4;
    const g = Math.max(0, 1 - Math.abs(Math.sin((along / f.gap) * Math.PI)) / 0.5) * (1 - far * far);
    d += g * f.depth;
    groove = Math.max(groove, g);
  }
  if (out) out.groove = Math.min(groove, 1);
  return d;
}

function field(shape, list, x, y, z, rough, out) {
  const { prims } = shape;
  let d = 1e9, best = 1e9, owner = null;
  for (const i of list) {
    const p = prims[i];
    if (p.cut) continue;
    const di = distanceTo(p, x, y, z);
    if (di < best) { best = di; owner = p; }
    if (d > 1e8) d = di;
    else {
      const h = Math.max(p.k - Math.abs(d - di), 0);
      d = Math.min(d, di) - (p.k ? (h * h * 0.25) / p.k : 0);
    }
  }
  if (rough && owner && d < 20 && d > -20) d += weather(shape, owner, x, y, z, out);
  for (const i of list) {
    const p = prims[i];
    if (p.cut) d = Math.max(d, -distanceTo(p, x, y, z));
  }
  if (out) out.owner = owner;
  return d;
}

// Incremental Surface Nets & bone-weighing scratch helpers for time-sliced building.
function makeWeighScratch() {
  return {
    w: new Float64Array(HIPS + 4),
    tmp: new Float64Array(HIPS + 4),
    d0: new Float64Array(SEG),
    d1: new Float64Array(SEG),
    topI: [0, 0, 0, 0],
    topV: [0, 0, 0, 0],
  };
}

// How each point of the skin is shared out among the bones (zero-allocation scratch version).
function weigh(shape, p, kind, sc = makeWeighScratch()) {
  const { seg, face } = shape;
  const { w, tmp, d0, d1, topI, topV } = sc;
  w.fill(0);
  if (kind === 2 || kind === 3) {
    // The head moves as one thing, easing into the neck behind it.
    const f = seg[HEAD];
    const along = (p[0] - f.A[0]) * f.u[0] + (p[1] - f.A[1]) * f.u[1] + (p[2] - f.A[2]) * f.u[2];
    const back = smoothstep(-face.headR * 1.5, -face.headR * 0.2, along);
    const horn = kind === 3 ? 1 : 0;
    w[HEAD] = Math.max(back, horn);
    w[HEAD - 1] = 1 - w[HEAD];
  } else {
    for (let i = 0; i < SEG; i++) {
      const f = seg[i];
      const dx = p[0] - f.A[0], dy = p[1] - f.A[1], dz = p[2] - f.A[2];
      const t = clamp((dx * f.u[0] + dy * f.u[1] + dz * f.u[2]) / f.L);
      const r = lerp(f.ra, f.rb, t);
      const tL = t * f.L;
      d0[i] = Math.hypot(dx - f.u[0] * tL, dy - f.u[1] * tL, dz - f.u[2] * tL) - r;
      d1[i] = r;
    }
    const shared = (list, joints) => {
      tmp.fill(0);
      let least = 1e9;
      for (let m = 0; m < list.length; m++) {
        const v = d0[list[m]];
        if (v < least) least = v;
      }
      for (let m = 0; m < list.length; m++) {
        const i = list[m];
        const v = Math.exp(-(d0[i] - least) / (d1[i] * 0.22 + 5));
        tmp[i] = v < 0.04 ? 0 : v;
      }
      for (let m = 0; m < joints.length; m++) {
        const n = joints[m];
        const [a, b] = HELPERS[n];
        const J = seg[b].A, R = seg[b].ra;
        const ox = p[0] - J[0], oy = p[1] - J[1], oz = p[2] - J[2];
        if (ox * ox + oy * oy + oz * oz > R * R * 9) continue;
        const ux = seg[a].u[0] + seg[b].u[0], uy = seg[a].u[1] + seg[b].u[1], uz = seg[a].u[2] + seg[b].u[2];
        const ul = Math.hypot(ux, uy, uz) || 1;
        const dot = Math.abs((ox * ux + oy * uy + oz * uz) / ul);
        const take = (1 - smoothstep(R * 0.25, R * 1.7, dot)) * 0.8;
        const have = (tmp[a] + tmp[b]) * take;
        tmp[a] *= 1 - take;
        tmp[b] *= 1 - take;
        tmp[SEG + n] = have;
      }
      let total = 0;
      for (let i = 0; i < tmp.length; i++) total += tmp[i];
      const inv = 1 / (total || 1);
      for (let i = 0; i < tmp.length; i++) tmp[i] *= inv;
      return tmp;
    };
    let leg = 0, toLeg = 1e9;
    for (let i = 0; i < 4; i++) {
      const v = Math.min(d0[HEAD + 1 + i * 2], d0[HEAD + 2 + i * 2]);
      if (v < toLeg) { toLeg = v; leg = i; }
    }
    let toTrunk = 1e9;
    for (let i = 0; i <= HEAD; i++) if (d0[i] < toTrunk) toTrunk = d0[i];
    const thigh = HEAD + 1 + leg * 2;
    const R = seg[thigh].ra;
    const qx = p[0] - seg[thigh].A[0], qy = p[1] - seg[thigh].A[1], qz = p[2] - seg[thigh].A[2];
    const down = (qx * seg[thigh].u[0] + qy * seg[thigh].u[1] + qz * seg[thigh].u[2]) / R;
    const legness = kind === 1 || kind === 4 ? 1 : smoothstep(-0.6, 0.6, (toTrunk - toLeg) / R);
    if (legness < 1) {
      const trunk = shared(TRUNK_LIST, TRUNK_JOINTS);
      const near = 1 - smoothstep(1.0, 2.7, Math.hypot(qx, qy, qz) / R);
      const k = (1 - near) * (1 - legness);
      for (let i = 0; i < w.length; i++) w[i] += trunk[i] * k;
      w[PELVIS + leg] += near * (1 - legness);
    }
    if (legness > 0) {
      const limb = shared(LIMB_LISTS[leg], LIMB_JOINTS[leg]);
      const own = smoothstep(0.1, 3.6, down);
      const held = 1 - smoothstep(-1.4, 1.2, down);
      const up = limb[thigh];
      limb[thigh] = up * own;
      limb[PELVIS + leg] = up * held;
      limb[HIPS + leg] = up * Math.max(1 - own - held, 0);
      let total = 0;
      for (let i = 0; i < limb.length; i++) total += limb[i];
      const inv = legness / (total || 1);
      for (let i = 0; i < w.length; i++) w[i] += limb[i] * inv;
    }
  }
  topI[0] = topI[1] = topI[2] = topI[3] = 0;
  topV[0] = topV[1] = topV[2] = topV[3] = 0;
  for (let i = 0; i < w.length; i++) {
    const v = w[i];
    if (v <= topV[3]) continue;
    let k = 3;
    while (k > 0 && v > topV[k - 1]) {
      topV[k] = topV[k - 1];
      topI[k] = topI[k - 1];
      k--;
    }
    topV[k] = v;
    topI[k] = i;
  }
  const total = topV[0] + topV[1] + topV[2] + topV[3] || 1;
  return {
    bones: [topI[0], topI[1], topI[2], topI[3]],
    weights: [topV[0] / total, topV[1] / total, topV[2] / total, topV[3] / total],
  };
}
const TRUNK_LIST = [0, 1, 2, 3, 4, 5];
const TRUNK_JOINTS = [0, 1, 2, 3, 4];
const LIMB_LISTS = [0, 1, 2, 3].map((i) => [HEAD + 1 + i * 2, HEAD + 2 + i * 2]);
const LIMB_JOINTS = [0, 1, 2, 3].map((i) => [5 + i]);

// ------------------------------------------------------------- what grows on it
// Evenly strewn picks among the skin's points that pass a test.
function strew(skin, rng, test, spacing, limit) {
  const taken = new Map();
  const cell = (p) => `${Math.floor(p[0] / spacing)},${Math.floor(p[1] / spacing)},${Math.floor(p[2] / spacing)}`;
  const order = skin.verts.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const out = [];
  for (const i of order) {
    if (out.length >= limit) break;
    const p = skin.verts[i], n = skin.normals[i];
    if (!test(p, n, skin.kinds[i], skin.bind[i])) continue;
    const key = cell(p);
    if (taken.has(key)) continue;
    taken.set(key, true);
    out.push(i);
  }
  return out;
}

function treeShapes() {
  const make = (draw) => {
    const s = sculptor();
    draw(s, createRng(0xbeef));
    const g = s.done();
    // Written out flat, so that it can be drawn instanced without an index.
    const n = g.index.length;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), mat = new Float32Array(n * 2);
    g.index.forEach((v, i) => {
      for (let k = 0; k < 3; k++) { pos[i * 3 + k] = g.position[v * 3 + k]; nor[i * 3 + k] = g.normal[v * 3 + k]; }
      mat[i * 2] = g.info[v * 2];
      mat[i * 2 + 1] = clamp(g.position[v * 3 + 1]);
    });
    return { pos, nor, mat };
  };
  const trunk = (s, high, thick, material = 0) => s.limb((u) => [0, u * high - 0.04, 0], (u) => lerp(thick, thick * 0.35, u), { segments: 2, sides: 5, material, colour: [0, 0, 0], rough: 0.05 });
  return [
    // A fir: ragged skirts, one above another.
    make((s, rng) => {
      trunk(s, 0.5, 0.032);
      for (let k = 0; k < 3; k++) {
        const y0 = 0.16 + k * 0.25, high = 0.42 - k * 0.03, wide = 0.24 - k * 0.062;
        const jag = Array.from({ length: 7 }, () => 0.55 + rng() * 0.75);
        s.surface(1, 7, (u, v) => {
          const a = v * Math.PI * 2 + k, r = wide * jag[Math.round(v * 7) % 7] * (1 - u) + 0.006;
          return [Math.cos(a) * r, y0 + u * high - (1 - u) * (jag[Math.round(v * 7) % 7] - 0.9) * 0.11, Math.sin(a) * r];
        }, { material: 1, colour: [0, 0, 0] });
      }
    }),
    // A crooked broadleaf with a flat, open crown.
    make((s) => {
      s.limb((u) => [Math.sin(u * 3.0) * 0.07, u * 0.6 - 0.04, 0], (u) => lerp(0.044, 0.018, u), { segments: 3, sides: 4, material: 0, colour: [0, 0, 0], rough: 0.05 });
      s.ball([0.02, 0.72, 0], 0.25, { squash: 0.6, lumps: 0.85, rings: 4, around: 7, seed: 3, material: 2, colour: [0, 0, 0] });
      s.ball([0.24, 0.56, 0.09], 0.17, { squash: 0.55, lumps: 0.85, rings: 3, around: 6, seed: 5, material: 2, colour: [0, 0, 0] });
      s.ball([-0.21, 0.61, -0.12], 0.18, { squash: 0.55, lumps: 0.85, rings: 3, around: 6, seed: 9, material: 2, colour: [0, 0, 0] });
    }),
    // A bleached snag.
    make((s) => {
      trunk(s, 0.95, 0.04, 3);
      for (const [y, dx, dz, up] of [[0.45, 0.24, 0.05, 0.2], [0.6, -0.2, 0.12, 0.24], [0.72, 0.04, -0.18, 0.2]]) {
        s.limb((u) => [dx * u, y + up * u * u, dz * u], (u) => lerp(0.018, 0.005, u), { segments: 2, sides: 4, material: 3, colour: [0, 0, 0] });
      }
    }),
  ];
}

// A plain capsule, to be stretched over each of the skeleton's.
function capsuleMesh(gl, sides = 10) {
  const rings = [-1, -0.55, 0, 1, 1.55, 2];
  const out = [];
  const at = (i, k) => out.push(Math.cos((i / sides) * Math.PI * 2), Math.sin((i / sides) * Math.PI * 2), rings[k]);
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < sides; i++) { at(i, k); at(i + 1, k); at(i, k + 1); at(i, k + 1); at(i + 1, k); at(i + 1, k + 1); }
  }
  return mesh(gl, [{ loc: 0, data: new Float32Array(out), size: 3 }]);
}

function strip(segments) {
  const out = [];
  for (let i = 0; i < segments; i++) {
    const a = i / segments, b = (i + 1) / segments;
    out.push(-1, a, 1, a, -1, b, -1, b, 1, a, 1, b);
  }
  return new Float32Array(out);
}

const bindBuffers = (skin, picks) => {
  const rest = new Float32Array(picks.length * 3), nor = new Float32Array(picks.length * 3);
  const bone = new Float32Array(picks.length * 4), weight = new Float32Array(picks.length * 4);
  picks.forEach((v, i) => {
    rest.set(skin.verts[v], i * 3);
    nor.set(skin.normals[v], i * 3);
    bone.set(skin.bind[v].bones, i * 4);
    weight.set(skin.bind[v].weights, i * 4);
  });
  return { rest, nor, bone, weight };
};

const BIRDS = 260;
const PUFFS = 1100;
const BREATH = 0, DUST = 1, SPRAY = 2, SMOKE = 3;

export class SleeperView {
  constructor(gl, land, seed) {
    Object.assign(this, { gl, land, seed });
    this.visible = true;
    this.skip = {};          // parts left out, for measuring
    this.ready = false;
    this.job = null;         // time-sliced async build job
    this.buildProgress = 0;
    this.programs = {
      body: program(gl, 'sleeper', G.BODY_VS, G.BODY_FS),
      cast: program(gl, 'sleeper-shadow', G.CAST_VS, G.CAST_FS),
      tree: program(gl, 'sleeper-trees', G.TREE_VS, G.TREE_FS),
      fringe: program(gl, 'sleeper-fringe', G.FRINGE_VS, G.FRINGE_FS),
      thread: program(gl, 'sleeper-threads', G.THREAD_VS, G.THREAD_FS),
      puff: program(gl, 'sleeper-puffs', G.PUFF_VS, G.PUFF_FS),
      halo: program(gl, 'sleeper-halo', G.HALO_VS, G.HALO_FS),
      bird: program(gl, 'sleeper-birds', G.BIRD_VS, G.BIRD_FS),
      shade: program(gl, 'sleeper-ground-shade', null, G.SHADE_FS),
    };
    this.empty = gl.createVertexArray();
    this.bones = new Float32Array(G.BONES * 12);
    this.capA = new Float32Array(G.CAPS * 4);
    this.capB = new Float32Array(G.CAPS * 4);
    this.flatA = new Float32Array(G.CAPS * 4);
    this.flatB = new Float32Array(G.CAPS * 4);
    this.capsule = capsuleMesh(gl);
    this.rng = createRng(hashInts(seed, 0x51ee));
    this.last = null;
    this.stats = { vertices: 0, triangles: 0, trees: 0, built: 0 };
  }

  // ---- time-sliced build: SDF + Surface Nets + weighing + foliage split across frames (~4 ms budget)
  startBuild(sk, h = 4.4) {
    const rest = restSkeleton(sk);
    const shape = sculpt(rest);
    this.rest = poseOf(rest);
    this.face = shape.face;
    const B = 6;
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    const reach = (c, r) => { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], c[i] - r); hi[i] = Math.max(hi[i], c[i] + r); } };
    for (const p of shape.prims) {
      if (p.type === 0) {
        reach([p.ax, p.ay, p.az], p.r1 + 16);
        reach([p.ax + p.bx, p.ay + p.by, p.az + p.bz], p.r2 + 16);
      } else reach([p.cx, p.cy, p.cz], Math.max(...p.r) + 16);
    }
    const blocks = lo.map((v, i) => Math.ceil((hi[i] - v) / (h * B)));
    const NX = blocks[0] * B + 2, NY = blocks[1] * B + 2;
    const half = (h * B * Math.sqrt(3)) / 2;
    const N = B + 1;
    this.job = {
      stage: 0, h, B, lo, hi, blocks, NX, NY, half, N, shape,
      bx: 0, by: 0, bz: 0, cursor: 0,
      values: new Float64Array(N * N * N),
      corner: new Float64Array(8),
      here: new Float64Array(shape.prims.length),
      list: [], wide: [], out: { groove: 0, owner: null },
      verts: [], cells: [], normals: [], meta: [], index: new Map(),
      tris: [], sum: null, smooth: null, kinds: null, bind: null,
      weighScratch: makeWeighScratch(), skin: null, totalMs: 0,
    };
  }

  stepBuild(budgetMs = 4.0) {
    const job = this.job;
    if (!job || this.ready) return true;
    const t0 = performance.now();
    const expired = () => budgetMs < Infinity && performance.now() - t0 >= budgetMs;

    // Stage 0: Surface Nets block extraction over active SDF blocks.
    if (job.stage === 0) {
      const { shape, blocks, lo, h, B, NX, NY, half, N, values, corner, here, list, wide, out, verts, cells, normals, meta, index } = job;
      const prims = shape.prims, pCount = prims.length;
      let checked = 0;
      outer: for (; job.bz < blocks[2]; job.bz++, job.by = 0) {
        for (; job.by < blocks[1]; job.by++, job.bx = 0) {
          for (; job.bx < blocks[0]; job.bx++) {
            if ((++checked & 3) === 0 && expired()) break outer;
            const bx = job.bx, by = job.by, bz = job.bz;
            const cx = lo[0] + (bx + 0.5) * B * h, cy = lo[1] + (by + 0.5) * B * h, cz = lo[2] + (bz + 0.5) * B * h;
            let nearest = 1e9;
            for (let i = 0; i < pCount; i++) {
              const di = distanceTo(prims[i], cx, cy, cz);
              here[i] = di;
              if (!prims[i].cut && di < nearest) nearest = di;
            }
            if (nearest > half + 16) continue;
            list.length = 0;
            for (let i = 0; i < pCount; i++) {
              const pr = prims[i];
              if (pr.cut ? here[i] < half + 2 : here[i] < nearest + half * 2 + pr.k) list.push(i);
            }
            const mid = field(shape, list, cx, cy, cz, false);
            if (Math.abs(mid) > half + 16) continue;
            let any = 0;
            for (let k = 0; k < N; k++) {
              const pz = lo[2] + (bz * B + k) * h;
              for (let j = 0; j < N; j++) {
                const py = lo[1] + (by * B + j) * h;
                const row = N * (j + N * k);
                for (let i = 0; i < N; i++) {
                  const v = field(shape, list, lo[0] + (bx * B + i) * h, py, pz, true);
                  values[i + row] = v;
                  any |= v < 0 ? 1 : 2;
                }
              }
            }
            if (any !== 3) continue;
            let hasWide = false;
            for (let k = 0; k < B; k++) {
              for (let j = 0; j < B; j++) {
                for (let i = 0; i < B; i++) {
                  let mask = 0;
                  for (let c = 0; c < 8; c++) {
                    corner[c] = values[i + (c & 1) + N * (j + ((c >> 1) & 1) + N * (k + ((c >> 2) & 1)))];
                    if (corner[c] < 0) mask |= 1 << c;
                  }
                  if (mask === 0 || mask === 255) continue;
                  let sx = 0, sy = 0, sz = 0, count = 0;
                  for (let c = 0; c < 8; c++) {
                    for (let axis = 1; axis <= 4; axis <<= 1) {
                      if (c & axis) continue;
                      const e = c | axis;
                      if ((corner[c] < 0) === (corner[e] < 0)) continue;
                      const t = corner[c] / (corner[c] - corner[e]);
                      sx += (c & 1) + (axis === 1 ? t : 0);
                      sy += ((c >> 1) & 1) + (axis === 2 ? t : 0);
                      sz += ((c >> 2) & 1) + (axis === 4 ? t : 0);
                      count++;
                    }
                  }
                  const x = lo[0] + (bx * B + i + sx / count) * h;
                  const y = lo[1] + (by * B + j + sy / count) * h;
                  const z = lo[2] + (bz * B + k + sz / count) * h;
                  const nx = corner[1] + corner[3] + corner[5] + corner[7] - corner[0] - corner[2] - corner[4] - corner[6];
                  const ny = corner[2] + corner[3] + corner[6] + corner[7] - corner[0] - corner[1] - corner[4] - corner[5];
                  const nz = corner[4] + corner[5] + corner[6] + corner[7] - corner[0] - corner[1] - corner[2] - corner[3];
                  const nl = Math.hypot(nx, ny, nz) || 1;
                  const n = [nx / nl, ny / nl, nz / nl];
                  const gi = bx * B + i, gj = by * B + j, gk = bz * B + k;
                  index.set(gi + NX * (gj + NY * gk), verts.length);
                  cells.push([gi, gj, gk, mask]);
                  verts.push([x, y, z]);
                  normals.push(n);
                  if (!hasWide) {
                    wide.length = 0;
                    for (let q = 0; q < pCount; q++) if (!prims[q].cut && here[q] < nearest + half + 90) wide.push(q);
                    hasWide = true;
                  }
                  field(shape, list, x, y, z, true, out);
                  let shut = 0;
                  for (const [far, weight] of [[9, 0.5], [24, 0.42], [58, 0.34]]) {
                    const v = field(shape, wide, x + n[0] * far, y + n[1] * far, z + n[2] * far, false);
                    shut += clamp((far - v) / far) * weight;
                  }
                  meta.push([out.owner, out.groove, clamp(1 - shut * 0.8, 0.28, 1)]);
                }
              }
            }
          }
        }
      }
      this.buildProgress = 0.55 * (job.bz / Math.max(blocks[2], 1));
      if (job.bz >= blocks[2]) { job.stage = 1; job.cursor = 0; }
      else { job.totalMs += performance.now() - t0; return false; }
    }

    // Stage 1: Emit quads/triangles from active cells.
    if (job.stage === 1) {
      const { cells, index, NX, NY, tris } = job;
      const find = (i, j, k) => index.get(i + NX * (j + NY * k));
      const quad = (a, b, c, d, flip) => {
        if (a === undefined || b === undefined || c === undefined || d === undefined) return;
        if (flip) tris.push(a, c, b, a, d, c);
        else tris.push(a, b, c, a, c, d);
      };
      while (job.cursor < cells.length) {
        const end = Math.min(cells.length, job.cursor + 1500);
        for (; job.cursor < end; job.cursor++) {
          const [i, j, k, mask] = cells[job.cursor];
          const inside = mask & 1;
          if (((mask >> 1) & 1) !== inside && j && k) quad(find(i, j - 1, k - 1), find(i, j, k - 1), find(i, j, k), find(i, j - 1, k), !inside);
          if (((mask >> 2) & 1) !== inside && i && k) quad(find(i - 1, j, k - 1), find(i - 1, j, k), find(i, j, k), find(i, j, k - 1), !inside);
          if (((mask >> 4) & 1) !== inside && i && j) quad(find(i - 1, j - 1, k), find(i, j - 1, k), find(i, j, k), find(i - 1, j, k), !inside);
        }
        if (expired()) { job.totalMs += performance.now() - t0; return false; }
      }
      job.sum = new Float32Array(job.verts.length * 3);
      job.stage = 2;
      job.cursor = 0;
      this.buildProgress = 0.62;
    }

    // Stage 2: Accumulate face normals.
    if (job.stage === 2) {
      const { verts, tris, sum } = job;
      while (job.cursor < tris.length) {
        const end = Math.min(tris.length, job.cursor + 6000);
        for (; job.cursor < end; job.cursor += 3) {
          const i0 = tris[job.cursor], i1 = tris[job.cursor + 1], i2 = tris[job.cursor + 2];
          const a = verts[i0], b = verts[i1], c = verts[i2];
          const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
          const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
          const nx = aby * acz - abz * acy, ny = abz * acx - abx * acz, nz = abx * acy - aby * acx;
          sum[i0 * 3] += nx; sum[i0 * 3 + 1] += ny; sum[i0 * 3 + 2] += nz;
          sum[i1 * 3] += nx; sum[i1 * 3 + 1] += ny; sum[i1 * 3 + 2] += nz;
          sum[i2 * 3] += nx; sum[i2 * 3 + 1] += ny; sum[i2 * 3 + 2] += nz;
        }
        if (expired()) { job.totalMs += performance.now() - t0; return false; }
      }
      job.smooth = new Array(verts.length);
      job.kinds = new Uint8Array(verts.length);
      job.stage = 3;
      job.cursor = 0;
      this.buildProgress = 0.68;
    }

    // Stage 3: Smooth normals and extract surface kinds.
    if (job.stage === 3) {
      const { verts, normals, sum, smooth, meta, kinds } = job;
      while (job.cursor < verts.length) {
        const end = Math.min(verts.length, job.cursor + 3000);
        for (; job.cursor < end; job.cursor++) {
          const i = job.cursor;
          const sx = sum[i * 3], sy = sum[i * 3 + 1], sz = sum[i * 3 + 2];
          const sl = Math.hypot(sx, sy, sz) || 1;
          const fn = normals[i];
          const nx = sx / sl + fn[0] * 0.45, ny = sy / sl + fn[1] * 0.45, nz = sz / sl + fn[2] * 0.45;
          const nl = Math.hypot(nx, ny, nz) || 1;
          smooth[i] = [nx / nl, ny / nl, nz / nl];
          kinds[i] = meta[i][0].kind;
        }
        if (expired()) { job.totalMs += performance.now() - t0; return false; }
      }
      job.bind = new Array(verts.length);
      job.stage = 4;
      job.cursor = 0;
      this.buildProgress = 0.72;
    }

    // Stage 4: Bind vertices to skeleton bones.
    if (job.stage === 4) {
      const { shape, verts, kinds, bind, weighScratch } = job;
      while (job.cursor < verts.length) {
        const end = Math.min(verts.length, job.cursor + 350);
        for (; job.cursor < end; job.cursor++) {
          const i = job.cursor;
          bind[i] = weigh(shape, verts[i], kinds[i], weighScratch);
        }
        this.buildProgress = 0.72 + 0.16 * (job.cursor / Math.max(verts.length, 1));
        if (expired()) { job.totalMs += performance.now() - t0; return false; }
      }
      job.skin = { verts: job.verts, normals: job.smooth, tris: job.tris, meta: job.meta, kinds: job.kinds, bind: job.bind };
      job.stage = 5;
      if (expired()) { job.totalMs += performance.now() - t0; return false; }
    }

    // Stage 5: Pack skinned body vertex buffers in slices, then upload GPU mesh on its own slice.
    if (job.stage === 5) {
      const { gl } = this;
      const skin = job.skin;
      const n = skin.verts.length;
      if (!job.pack) {
        job.pack = {
          pos: new Float32Array(n * 3), nor: new Float32Array(n * 3), bone: new Float32Array(n * 4),
          weight: new Float32Array(n * 4), info: new Float32Array(n * 4), cursor: 0,
        };
      }
      const pk = job.pack;
      while (pk.cursor < n) {
        const end = Math.min(n, pk.cursor + 4500);
        for (let i = pk.cursor; i < end; i++) {
          pk.pos.set(skin.verts[i], i * 3);
          pk.nor.set(skin.normals[i], i * 3);
          const b = skin.bind[i];
          pk.bone.set(b.bones, i * 4);
          pk.weight.set(b.weights, i * 4);
          let ribs = 0;
          if (skin.kinds[i] === 0) b.bones.forEach((k, j) => { ribs += b.weights[j] * (k === 0 ? 0.8 : k === 1 || k === SEG ? 1 : k === SEG + 1 ? 0.5 : 0); });
          pk.info.set([skin.meta[i][2], skin.kinds[i], ribs, skin.meta[i][1]], i * 4);
        }
        pk.cursor = end;
        this.buildProgress = 0.88 + 0.03 * (pk.cursor / Math.max(n, 1));
        if (expired()) { job.totalMs += performance.now() - t0; return false; }
      }
      this.body = mesh(gl, [
        { loc: 0, data: pk.pos, size: 3 }, { loc: 1, data: pk.nor, size: 3 }, { loc: 2, data: pk.bone, size: 4 },
        { loc: 3, data: pk.weight, size: 4 }, { loc: 4, data: pk.info, size: 4 },
      ], new Uint32Array(skin.tris));
      this.stats.vertices = n;
      this.stats.triangles = skin.tris.length / 3;
      job.pack = null;
      job.stage = 6;
      this.buildProgress = 0.91;
      if (Number.isFinite(budgetMs)) { job.totalMs += performance.now() - t0; return false; }
    }

    // Stage 6..8: Plant trees, hangings, and bird perches on separate time-sliced frames.
    if (job.stage === 6) {
      this.plant(job.skin);
      job.stage = 7;
      job.sub = 0;
      this.buildProgress = 0.94;
      if (Number.isFinite(budgetMs)) { job.totalMs += performance.now() - t0; return false; }
    }
    if (job.stage === 7) {
      const done = this.stepHangings(job, expired, budgetMs);
      if (!done) { job.totalMs += performance.now() - t0; return false; }
      job.stage = 8;
      job.sub = 0;
      this.buildProgress = 0.96;
      if (Number.isFinite(budgetMs)) { job.totalMs += performance.now() - t0; return false; }
    }
    if (job.stage === 8) {
      const done = this.stepPerches(job, expired, budgetMs);
      if (!done) { job.totalMs += performance.now() - t0; return false; }
      job.totalMs += performance.now() - t0;
      this.stats.built = Math.round(job.totalMs);
      this.ready = true;
      this.buildProgress = 1;
      this.job = null;
      return true;
    }
    job.totalMs += performance.now() - t0;
    return false;
  }

  // Synchronous build entry point (preserved for direct callers and deterministic stepped captures).
  build(sk) {
    if (this.ready) return;
    if (!this.job) this.startBuild(sk);
    this.stepBuild(Infinity);
  }

  // Trees where its back would hold them: groves, with bare rock between.
  plant(skin) {
    const { gl } = this;
    const rng = createRng(hashInts(this.seed, 0x7ee));
    const up = (p, n, kind, bind) => {
      // A few have taken hold on its head too, as they would on any crag.
      if (kind === 2) return n[1] > 0.88 && rng() < 0.1;
      if (kind !== 0 || n[1] < 0.66) return false;
      const main = bind.bones[0];
      if (main === HEAD || main === HEAD - 1 || (main >= 6 && main < SEG) || (main >= SEG + 5 && !isPelvis(main))) return false;
      return vnoise(p[0] / 74 + 5, p[1] / 74, p[2] / 74) > -0.2 || rng() < 0.05;
    };
    // Small beside it, as trees should be: many, and of every age.
    const picks = strew(skin, rng, up, 8.6, 1500);
    const groups = [[], [], []];
    for (const i of picks) {
      const p = skin.verts[i];
      const kind = rng() < 0.05 ? 2 : vnoise(p[0] / 120, p[1] / 120, p[2] / 120 + 9) > 0.12 ? 1 : 0;
      groups[kind].push(i);
    }
    const shapes = treeShapes();
    this.trees = groups.map((list, kind) => {
      const bind = bindBuffers(skin, list);
      const look = new Float32Array(list.length * 4);
      list.forEach((v, i) => {
        const neck = skin.kinds[v] === 2 ? 0.6 : skin.bind[v].bones[0] >= 2 && skin.bind[v].bones[0] <= 3 ? 0.75 : 1;
        // Mostly young growth, now and then an old one.
        const size = (4.5 + Math.pow(rng(), 2.2) * 13 + (rng() < 0.025 ? 7 : 0)) * neck * (kind === 1 ? 0.85 : 1);
        const ribs = skin.bind[v].bones[0] <= 1 ? 0.8 : 0;
        look.set([size, rng() * 6.283, rng(), ribs], i * 4);
      });
      const s = shapes[kind];
      return {
        count: list.length,
        mesh: mesh(gl, [
          { loc: 0, data: s.pos, size: 3 }, { loc: 1, data: s.nor, size: 3 }, { loc: 2, data: s.mat, size: 2 },
          { loc: 3, data: bind.rest, size: 3, divisor: 1 }, { loc: 4, data: bind.nor, size: 3, divisor: 1 },
          { loc: 5, data: bind.bone, size: 4, divisor: 1 }, { loc: 6, data: bind.weight, size: 4, divisor: 1 },
          { loc: 7, data: look, size: 4, divisor: 1 },
        ]),
      };
    });
    this.stats.trees = picks.length;
  }

  // Time-sliced hangings build (exact same RNG order as hangings(skin), split across frames).
  stepHangings(job, expired, budgetMs) {
    const skin = job.skin;
    const { gl } = this;
    const finite = Number.isFinite(budgetMs);
    if (!job.hang) job.hang = { rng: createRng(hashInts(this.seed, 0x4a17)), under: null, mane: null };
    const st = job.hang;
    const face = this.face;
    const main = (v) => skin.bind[v].bones[0];
    const make = (picks, segments, hang) => {
      const bind = bindBuffers(skin, picks);
      const look = new Float32Array(picks.length * 4);
      picks.forEach((v, i) => look.set(hang(v), i * 4));
      return {
        count: picks.length,
        mesh: mesh(gl, [
          { loc: 0, data: strip(segments), size: 2 },
          { loc: 1, data: bind.rest, size: 3, divisor: 1 }, { loc: 2, data: bind.bone, size: 4, divisor: 1 },
          { loc: 3, data: bind.weight, size: 4, divisor: 1 }, { loc: 4, data: look, size: 4, divisor: 1 },
        ]),
      };
    };
    if (job.sub === 0) {
      st.under = strew(skin, st.rng, (p, n, kind, bind) => {
        const b = bind.bones[0];
        if (kind === 2) return n[1] < -0.55 && V.dot(V.sub(p, face.head), face.up) < -face.headR * 0.55;
        if (kind !== 0) return false;
        return n[1] < -0.32 && (b <= 4 || (b >= SEG && b < SEG + 5) || isPelvis(b));
      }, 10.5, 900);
      job.sub = 1;
      if (finite && expired()) return false;
    }
    if (job.sub === 1) {
      st.mane = strew(skin, st.rng, (p, n, kind, bind) => {
        const b = bind.bones[0];
        return kind === 0 && Math.abs(n[0]) > 0.45 && n[1] > 0.05 && n[1] < 0.75 && (b === 2 || b === 3 || b === 4);
      }, 11, 240);
      this.fringe = make([...st.under, ...st.mane], 5, (v) => {
        const jaw = skin.kinds[v] === 2;
        const neck = main(v) >= 2 && main(v) <= 4;
        const long = jaw ? 12 + st.rng() * 30 : (9 + Math.pow(st.rng(), 2) * (neck ? 52 : 38));
        return [long, 2.2 + st.rng() * 2.6 + long * 0.035, st.rng(), st.rng()];
      });
      job.sub = 2;
      if (finite && expired()) return false;
    }
    if (job.sub === 2) {
      const belly = strew(skin, st.rng, (p, n, kind, bind) => kind === 0 && n[1] < -0.72 && (bind.bones[0] <= 3 || bind.bones[0] === SEG), 30, 62);
      this.threads = make(belly, 28, () => [40 + Math.pow(st.rng(), 1.2) * 300, 0.4 + Math.pow(st.rng(), 2) * 1.7, st.rng(), st.rng()]);
      job.hang = null;
      return true;
    }
    return true;
  }

  // Time-sliced perches build (1 flock per slice so bp 0.96..1.0 never spikes a frame).
  stepPerches(job, expired, budgetMs) {
    const skin = job.skin;
    const finite = Number.isFinite(budgetMs);
    const top = (...bones) => (p, n, kind, bind) => n[1] > 0.6 && bones.includes(bind.bones[0]);
    const specs = [
      ['head', (p, n, kind) => (kind === 2 || kind === 3) && n[1] > 0.3, 55, 120, 40],
      ['back', top(0, SEG), 80, 260, 120],
      ['withers', top(1, 2, SEG + 1), 60, 190, 90],
      ['rump', top(0), 35, 330, 40],
      ['neck2', top(2, 3, SEG + 2), 30, 150, -60],
    ];
    if (!job.perch) job.perch = { rng: createRng(hashInts(this.seed, 0xb1d)), flocks: [] };
    const st = job.perch;
    while (job.sub < specs.length) {
      const [anchor, test, count, radius, high] = specs[job.sub];
      const seats = strew(skin, st.rng, test, 7, count);
      st.flocks.push({
        anchor, radius, high, lift: 0, hold: 0, turn: st.rng.sign(),
        birds: seats.map((i) => ({
          p: skin.verts[i], bind: skin.bind[i], a: st.rng() * 6.283, r: 0.35 + Math.pow(st.rng(), 0.7),
          h: st.rng() * 2 - 1, w: st.rng() * 100, span: 2.8 + st.rng() * 2.4, lag: st.rng(),
        })),
      });
      job.sub++;
      this.buildProgress = 0.96 + 0.035 * (job.sub / specs.length);
      if (finite && expired()) return false;
    }
    this.flocks = st.flocks;
    this.birdPlace = new Float32Array(BIRDS * 4);
    this.birdBeat = new Float32Array(BIRDS * 2);
    const wings = [-1, 1].flatMap((m) => [
      [0, 0, -0.07], [0.23 * m, 0, -0.11], [0, 0, 0.06],
      [0.23 * m, 0, -0.11], [0.22 * m, 0, 0.02], [0, 0, 0.06],
      [0.23 * m, 0, -0.11], [0.5 * m, 0, 0.08], [0.22 * m, 0, 0.02],
    ]).concat([[-0.035, 0, 0], [0, 0, -0.17], [0.035, 0, 0], [-0.035, 0, 0], [0.035, 0, 0], [0, 0, 0.21]]).flat();
    this.birdMesh = mesh(this.gl, [
      { loc: 0, data: new Float32Array(wings), size: 3 },
      { loc: 1, data: this.birdPlace, size: 4, divisor: 1, dynamic: true },
      { loc: 2, data: this.birdBeat, size: 2, divisor: 1, dynamic: true },
    ]);
    this.puffs = [];
    this.puffData = [0, 1, 2].map(() => new Float32Array(PUFFS * 4));
    this.puffMesh = mesh(this.gl, this.puffData.map((data, loc) => ({ loc, data, size: 4, divisor: 1, dynamic: true })));
    this.feet = LEGS.map(() => ({ up: false }));
    const mist = createRng(hashInts(this.seed, 0x3157));
    this.banks = Array.from({ length: 18 }, (_, i) => ({
      foot: i % 4, x: (mist() - 0.5) * 300, z: (mist() - 0.5) * 300, y: 4 + Math.pow(mist(), 2) * 50,
      size: 60 + mist() * 90, cover: 0.16 + mist() * 0.2, seed: mist(), drift: mist() * 6.283,
    }));
    this.strata = Array.from({ length: 9 }, () => ({
      x: (mist() - 0.5) * 520, z: (mist() - 0.5) * 520, high: 0.22 + mist() * 0.3,
      size: 150 + mist() * 150, cover: 0.2 + mist() * 0.2, seed: mist(), drift: mist() * 6.283,
    }));
    job.perch = null;
    return true;
  }

  // Beards of moss under the jaw, belly and neck, and the long threads from its belly.
  hangings(skin) {
    const { gl } = this;
    const rng = createRng(hashInts(this.seed, 0x4a17));
    const make = (picks, segments, hang) => {
      const bind = bindBuffers(skin, picks);
      const look = new Float32Array(picks.length * 4);
      picks.forEach((v, i) => look.set(hang(v), i * 4));
      return {
        count: picks.length,
        mesh: mesh(gl, [
          { loc: 0, data: strip(segments), size: 2 },
          { loc: 1, data: bind.rest, size: 3, divisor: 1 }, { loc: 2, data: bind.bone, size: 4, divisor: 1 },
          { loc: 3, data: bind.weight, size: 4, divisor: 1 }, { loc: 4, data: look, size: 4, divisor: 1 },
        ]),
      };
    };
    const main = (v) => skin.bind[v].bones[0];
    const face = this.face;
    const under = strew(skin, rng, (p, n, kind, bind) => {
      const b = bind.bones[0];
      // A beard under the jaw, never across the eyes.
      if (kind === 2) return n[1] < -0.55 && V.dot(V.sub(p, face.head), face.up) < -face.headR * 0.55;
      if (kind !== 0) return false;
      return n[1] < -0.32 && (b <= 4 || (b >= SEG && b < SEG + 5) || isPelvis(b));
    }, 10.5, 900);
    // A mane down the sides of the neck.
    const mane = strew(skin, rng, (p, n, kind, bind) => {
      const b = bind.bones[0];
      return kind === 0 && Math.abs(n[0]) > 0.45 && n[1] > 0.05 && n[1] < 0.75 && (b === 2 || b === 3 || b === 4);
    }, 11, 240);
    this.fringe = make([...under, ...mane], 5, (v) => {
      const jaw = skin.kinds[v] === 2;
      const neck = main(v) >= 2 && main(v) <= 4;
      const long = jaw ? 12 + rng() * 30 : (9 + Math.pow(rng(), 2) * (neck ? 52 : 38));
      return [long, 2.2 + rng() * 2.6 + long * 0.035, rng(), rng()];
    });
    const belly = strew(skin, rng, (p, n, kind, bind) => kind === 0 && n[1] < -0.72 && (bind.bones[0] <= 3 || bind.bones[0] === SEG), 30, 62);
    this.threads = make(belly, 28, () => [40 + Math.pow(rng(), 1.2) * 300, 0.4 + Math.pow(rng(), 2) * 1.7, rng(), rng()]);
  }

  // Where birds sit, and what they wheel about.
  perches(skin) {
    const rng = createRng(hashInts(this.seed, 0xb1d));
    const flock = (anchor, test, count, radius, high) => {
      const seats = strew(skin, rng, test, 7, count);
      return {
        anchor, radius, high, lift: 0, hold: 0, turn: rng.sign(),
        birds: seats.map((i) => ({
          p: skin.verts[i], bind: skin.bind[i], a: rng() * 6.283, r: 0.35 + Math.pow(rng(), 0.7),
          h: rng() * 2 - 1, w: rng() * 100, span: 2.8 + rng() * 2.4, lag: rng(),
        })),
      };
    };
    const top = (...bones) => (p, n, kind, bind) => n[1] > 0.6 && bones.includes(bind.bones[0]);
    this.flocks = [
      flock('head', (p, n, kind) => (kind === 2 || kind === 3) && n[1] > 0.3, 55, 120, 40),
      flock('back', top(0, SEG), 80, 260, 120),
      flock('withers', top(1, 2, SEG + 1), 60, 190, 90),
      flock('rump', top(0), 35, 330, 40),
      flock('neck2', top(2, 3, SEG + 2), 30, 150, -60),
    ];
    this.birdPlace = new Float32Array(BIRDS * 4);
    this.birdBeat = new Float32Array(BIRDS * 2);
    // Long bent wings, a small body and a tail.
    const wings = [-1, 1].flatMap((m) => [
      [0, 0, -0.07], [0.23 * m, 0, -0.11], [0, 0, 0.06],
      [0.23 * m, 0, -0.11], [0.22 * m, 0, 0.02], [0, 0, 0.06],
      [0.23 * m, 0, -0.11], [0.5 * m, 0, 0.08], [0.22 * m, 0, 0.02],
    ]).concat([[-0.035, 0, 0], [0, 0, -0.17], [0.035, 0, 0], [-0.035, 0, 0], [0.035, 0, 0], [0, 0, 0.21]]).flat();
    this.birdMesh = mesh(this.gl, [
      { loc: 0, data: new Float32Array(wings), size: 3 },
      { loc: 1, data: this.birdPlace, size: 4, divisor: 1, dynamic: true },
      { loc: 2, data: this.birdBeat, size: 2, divisor: 1, dynamic: true },
    ]);
    this.puffs = [];
    this.puffData = [0, 1, 2].map(() => new Float32Array(PUFFS * 4));
    this.puffMesh = mesh(this.gl, this.puffData.map((data, loc) => ({ loc, data, size: 4, divisor: 1, dynamic: true })));
    this.feet = LEGS.map(() => ({ up: false }));
    const mist = createRng(hashInts(this.seed, 0x3157));
    // Banks of mist lying about its legs and flanks: [which foot, offset, size, cover, seed].
    this.banks = Array.from({ length: 18 }, (_, i) => ({
      foot: i % 4, x: (mist() - 0.5) * 300, z: (mist() - 0.5) * 300, y: 4 + Math.pow(mist(), 2) * 50,
      size: 60 + mist() * 90, cover: 0.16 + mist() * 0.2, seed: mist(), drift: mist() * 6.283,
    }));
    this.strata = Array.from({ length: 9 }, () => ({
      x: (mist() - 0.5) * 520, z: (mist() - 0.5) * 520, high: 0.22 + mist() * 0.3,
      size: 150 + mist() * 150, cover: 0.2 + mist() * 0.2, seed: mist(), drift: mist() * 6.283,
    }));
  }

  // Rest space to camera-relative world space, one affine map for each bone.
  place(sk, cam) {
    const cur = poseOf(sk);
    const rest = this.rest.all;
    const m = this.bones;
    cur.all.forEach((c, i) => {
      const r = rest[i];
      const kr = (c.ra / r.ra + c.rb / r.rb) / 2;
      const ka = c.L / r.L;
      for (let row = 0; row < 3; row++) {
        let moved = c.A[row] - cam[row];
        for (let col = 0; col < 3; col++) {
          const v = kr * (c.s[row] * r.s[col] + c.t[row] * r.t[col]) + ka * c.u[row] * r.u[col];
          m[i * 12 + row * 4 + col] = v;
          moved -= v * r.A[col];
        }
        m[i * 12 + row * 4 + 3] = moved;
      }
    });
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    cur.seg.forEach((f, i) => {
      this.capA.set([f.A[0] - cam[0], f.A[1] - cam[1], f.A[2] - cam[2], f.ra], i * 4);
      this.capB.set([f.B[0] - cam[0], f.B[1] - cam[1], f.B[2] - cam[2], f.rb], i * 4);
      for (const [p, r] of [[f.A, f.ra], [f.B, f.rb]]) {
        for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k] - r); hi[k] = Math.max(hi[k], p[k] + r); }
      }
    });
    this.box = { lo, hi };
    this.cur = cur;
  }

  // Where a point of the rest shape has been carried to, in the world.
  carried(p, bind, cam) {
    const m = this.bones;
    const out = [cam[0], cam[1], cam[2]];
    for (let k = 0; k < 4; k++) {
      const w = bind.weights[k];
      if (!w) continue;
      const o = bind.bones[k] * 12;
      for (let row = 0; row < 3; row++) out[row] += w * (m[o + row * 4] * p[0] + m[o + row * 4 + 1] * p[1] + m[o + row * 4 + 2] * p[2] + m[o + row * 4 + 3]);
    }
    return out;
  }
  onHead(p, cam) {
    return this.carried(p, { bones: [HEAD, 0, 0, 0], weights: [1, 0, 0, 0] }, cam);
  }

  makeReady(frame, view) {
    const s = view.sleeper;
    const active = this.visible && s && s.enabled !== false && s.skeleton;
    if (!active) { this.live = false; this.last = null; return; }
    const sk = typeof s.skeleton === 'function' ? s.skeleton() : s.skeleton;
    const cam = view.camera.pos;
    const state = s.state || {};
    if (!this.ready) {
      const back = jointOf(sk, 'back');
      const dist = Math.hypot(back[0] - cam[0], back[2] - cam[2]);
      const asleep = !state.phase || state.phase === 'asleep';
      // Proactively kick off the time-sliced build within 2.2 km while asleep (leaving spawn bay
      // frames untouched at 60 FPS), or immediately if stirring/awake.
      if (!this.job && (dist <= 2200 || !asleep)) this.startBuild(sk);
      if (this.job) {
        if (view.immediate && (view.time ?? 0) > 0) this.stepBuild(Infinity);
        else if (!view.immediate) {
          const budget = asleep ? (dist <= 1400 ? 2.4 : 1.2) : 2.8;
          const finished = this.stepBuild(budget);
          // Let first pose/pack/draw run on the following frame so completion never double-pays.
          if (finished) { this.live = false; return; }
        }
      }
      if (!this.ready) {
        this.live = false;
        return;
      }
    }
    this.live = true;
    this.place(sk, cam);
    const wake = clamp(state.wake ?? 0);
    const stirring = state.phase === 'stirring';
    const awake = state.phase === 'rising' || state.phase === 'walking' || state.phase === 'settling';
    // Stirring opens one eye; waking opens both and lights its face.
    const open = stirring ? [smoothstep(0, 2.5, state.t ?? 3), 0] : awake ? [smoothstep(0.05, 0.45, wake), smoothstep(0.15, 0.6, wake)] : [0, 0];
    this.eyeOpen = open;
    this.glow = awake ? smoothstep(0.05, 0.6, wake) : stirring ? 0.25 : 0;
    this.breath = state.breath ?? 0.5;
    this.state = state;
    this.sk = sk;
    const time = view.time ?? 0;
    const dt = this.last === null || time < this.last ? 0 : Math.min(time - this.last, 8);
    if (this.last === null || time < this.last) this.settle(cam, time);
    this.last = time;
    if (dt > 0) {
      for (let left = dt; left > 1e-4; left -= 0.1) this.advance(Math.min(left, 0.1), time - left, cam);
    }
    this.pack(cam, time);
  }

  // A fresh sight of it: nothing in the air yet, and the birds where the hour would have them.
  settle(cam, time) {
    this.puffs.length = 0;
    this.wasBreath = this.breath;
    for (const f of this.feet) f.up = false;
    const up = this.glow > 0.5 ? 1 : 0.14;
    for (const f of this.flocks) { f.lift = up; f.hold = 0; }
    this.clock = time;
  }

  ground(x, z, cam, fallback) {
    // The height texels only reach so far about the eye.
    if (Math.hypot(x - cam[0], z - cam[2]) > 4300) return { y: fallback, wet: false };
    const h = this.land.heightAt(x, z);
    return { y: Math.max(h, 0), wet: h < -0.5 };
  }

  puff(kind, p, v, from, to, life, albedo, cover, squash = 1) {
    if (this.puffs.length >= PUFFS - this.banks.length - this.strata.length) this.puffs.shift();
    this.puffs.push({ kind, p: [...p], v: [...v], from, to, life, age: 0, albedo, cover, squash, seed: this.rng() });
  }

  // One small step of everything about it that has a life of its own.
  advance(dt, time, cam) {
    const { rng, sk, cur, state } = this;
    const head = cur.seg[HEAD];
    const q = sk.radii.snout;
    const awake = this.glow > 0.5;

    // Breath: while the chest falls, two plumes leave its nostrils.
    const falling = (this.breath - this.wasBreath) / dt < -0.01;
    this.wasBreath = this.breath;
    const exhale = falling || (this.breathOut || 0) > 0;
    this.breathClock = (this.breathClock || 0) + dt;
    if (exhale && this.breathClock > 0.11) {
      this.breathClock = 0;
      const face = V.norm(sk.face || head.u);
      for (const m of [-1, 1]) {
        const nose = V.mad(V.mad(head.B, head.s, m * q * 0.8), head.u, q * 1.2);
        const out = V.norm(V.add(V.add(V.scale(head.u, 1), V.scale(head.s, m * 0.5)), V.scale(face, 0.4)));
        const speed = 17 + rng() * 17;
        this.puff(BREATH, nose, V.add(V.scale(out, speed), [(rng() - 0.5) * 6, rng() * 3, (rng() - 0.5) * 6]), q * 0.28, 17 + rng() * 26, 5 + rng() * 4, [0.76, 0.83, 0.92], awake ? 0.17 : 0.24, 0.8);
      }
    }

    // Footfalls: dust where it treads dry ground, spray in the shallows.
    const walking = state.phase === 'walking';
    LEGS.forEach((X, i) => {
      const foot = jointOf(sk, `foot${X}`);
      const f = this.feet[i];
      const r = sk.radii.foot;
      const g = this.ground(foot[0], foot[2], cam, foot[1] - r);
      const over = foot[1] - g.y;
      if (over > r + 20) f.up = true;
      if (f.up && over < r + 9 && walking) {
        f.up = false;
        this.stamp(foot, g, r);
      }
    });

    // Getting up or lying down, earth and water pour off it.
    if (state.phase === 'rising' || state.phase === 'settling') {
      const hard = state.phase === 'rising' ? 1 : 0.5;
      this.shed = (this.shed || 0) + dt * 26 * hard;
      while (this.shed >= 1) {
        this.shed -= 1;
        const f = cur.seg[rng.int(SEG)];
        const t = rng();
        const r = lerp(f.ra, f.rb, t);
        const a = rng() * 6.283;
        const p = V.add(V.lerp(f.A, f.B, t), [Math.cos(a) * r, -r * 0.4, Math.sin(a) * r]);
        const g = this.ground(p[0], p[2], cam, p[1]);
        const high = p[1] - g.y;
        if (high < 60) this.puff(DUST, [p[0], g.y + 8, p[2]], [Math.cos(a) * 12, 7 + rng() * 9, Math.sin(a) * 12], 12, 55 + rng() * 35, 8 + rng() * 5, [0.34, 0.27, 0.18], 0.4);
        else this.puff(SMOKE, p, [Math.cos(a) * 3, -8 - rng() * 14, Math.sin(a) * 3], 4, 20 + rng() * 18, 5 + rng() * 3, [0.26, 0.21, 0.14], 0.5, 1.7);
      }
    }

    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.age += dt;
      if (p.age >= p.life) { this.puffs.splice(i, 1); continue; }
      const drag = Math.exp(-dt * (p.kind === SPRAY ? 0.25 : p.kind === BREATH ? 0.42 : 0.6));
      p.v[0] *= drag; p.v[1] *= drag; p.v[2] *= drag;
      p.v[1] += dt * (p.kind === SPRAY ? -17 : p.kind === BREATH ? 0.9 : p.kind === SMOKE ? -3 : 0.5);
      p.p[0] += (p.v[0] + 2.4) * dt; p.p[1] += p.v[1] * dt; p.p[2] += (p.v[2] + 1.1) * dt;
    }

    // Birds: roosting while it sleeps, up in a cloud when its ribs fall or it stirs.
    this.flocks.forEach((f, k) => {
      const sigh = !awake && falling && Math.sin(time * 0.11 + k * 2.4) > 0.45;
      if (sigh) f.hold = 7 + k;
      f.hold = Math.max(0, f.hold - dt);
      const want = awake || state.phase === 'stirring' || state.phase === 'rising' ? 1 : f.hold > 0 || k === 0 && Math.sin(time * 0.07) > 0.7 ? 1 : 0.0;
      f.lift += (want - f.lift) * (1 - Math.exp(-dt / (want > f.lift ? 3.2 : 7)));
    });
  }

  stamp(foot, g, r) {
    const { rng } = this;
    const at = [foot[0], g.y + 4, foot[2]];
    if (g.wet) {
      for (let i = 0; i < 80; i++) {
        const a = rng() * 6.283, out = 4 + rng() * 26;
        this.puff(SPRAY, V.add(at, [Math.cos(a) * r * (1.2 + rng()), 0, Math.sin(a) * r * (1.2 + rng())]), [Math.cos(a) * out, 18 + rng() * 48, Math.sin(a) * out], 3, 7 + rng() * 14, 3 + rng() * 3.5, [0.88, 0.92, 0.96], 0.55, 2.2);
      }
    }
    for (let i = 0; i < 42; i++) {
      const a = (i / 42) * 6.283 + rng() * 0.3, out = 20 + rng() * 26;
      const colour = g.wet ? [0.8, 0.85, 0.9] : [0.44, 0.35, 0.23];
      this.puff(DUST, V.add(at, [Math.cos(a) * r * 1.5, rng() * 10, Math.sin(a) * r * 1.5]), [Math.cos(a) * out, 3 + rng() * 16, Math.sin(a) * out], 14, 48 + rng() * 55, 9 + rng() * 7, colour, g.wet ? 0.35 : 0.6, 0.72);
    }
  }

  // This frame's birds and puffs, written out for drawing.
  pack(cam, time) {
    const { sk, flocks, birdPlace, birdBeat } = this;
    let n = 0;
    flocks.forEach((f) => {
      const c = jointOf(sk, f.anchor);
      f.birds.forEach((b) => {
        if (n >= BIRDS) return;
        const lift = clamp(f.lift * 1.5 - b.lag * 0.5);
        const e = lift * lift * (3 - 2 * lift);
        const spin = time * (13 + 6 * b.lag) / (f.radius * b.r + 40) * f.turn + b.a;
        const rad = f.radius * b.r;
        const fly = [
          c[0] + Math.cos(spin) * rad + Math.sin(time * 0.7 + b.w) * 9,
          c[1] + f.high * (1.1 + b.h * 0.9) + Math.sin(spin * 2.3 + b.w) * 22 + sk.radii.back * 0.5,
          c[2] + Math.sin(spin) * rad + Math.cos(time * 0.53 + b.w) * 9,
        ];
        let p = fly, span = b.span;
        if (e < 0.999) {
          const seat = this.carried(b.p, b.bind, cam);
          p = V.lerp(seat, fly, e);
          p[1] += Math.sin(Math.PI * e) * 38 + 1.5;
          if (e < 0.02) span = 0;             // sitting among the leaves, out of sight
        }
        birdPlace.set([p[0] - cam[0], p[1] - cam[1], p[2] - cam[2], -spin * 1 + (f.turn > 0 ? Math.PI : 0)], n * 4);
        birdBeat.set([time * (7 + b.lag * 5) + b.w, span], n * 2);
        n++;
      });
    });
    this.birdCount = n;

    const [place, tint, shape] = this.puffData;
    const list = [];
    for (const p of this.puffs) {
      const k = p.age / p.life;
      const size = lerp(p.from, p.to, 1 - (1 - k) * (1 - k));
      const cover = p.cover * smoothstep(0, 0.09, k) * (1 - k) * (1 - k * 0.3);
      list.push([p.p, size, p.albedo, cover, p.seed, p.squash, 0, 1]);
    }
    for (const b of this.banks) {
      const foot = this.cur.seg[HEAD + 2 + b.foot * 2].B;
      const x = foot[0] + b.x + Math.sin(time * 0.021 + b.drift) * 34, z = foot[2] + b.z + Math.cos(time * 0.017 + b.drift) * 34;
      const g = this.ground(x, z, cam, foot[1] - sk.radii.foot);
      list.push([[x, g.y + b.y, z], b.size, [0.82, 0.86, 0.9], b.cover, b.seed, 0.3, 0, 1]);
    }
    // Walking, thin cloud lies across its legs, far below its back: the measure of it.
    if (this.glow > 0.3) {
      const mid = this.cur.seg[1].A;
      const under = this.ground(mid[0], mid[2], cam, mid[1] - 600);
      for (const c of this.strata) {
        const x = mid[0] + c.x + Math.sin(time * 0.013 + c.drift) * 70, z = mid[2] + c.z + Math.cos(time * 0.011 + c.drift) * 70;
        const y = under.y + (mid[1] - under.y) * c.high;
        list.push([[x, y, z], c.size, [0.86, 0.89, 0.93], c.cover * this.glow, c.seed, 0.15, 0, 1]);
      }
    }
    // Far ones first.
    const far =(p) => (p[0] - cam[0]) ** 2 + (p[1] - cam[1]) ** 2 + (p[2] - cam[2]) ** 2;
    list.sort((a, b) => far(b[0]) - far(a[0]));
    const count = Math.min(list.length, PUFFS);
    for (let i = 0; i < count; i++) {
      const [p, size, albedo, cover, seed, squash, glow, grain] = list[i];
      place.set([p[0] - cam[0], p[1] - cam[1], p[2] - cam[2], size], i * 4);
      tint.set([albedo[0], albedo[1], albedo[2], cover], i * 4);
      shape.set([seed, squash, glow, grain], i * 4);
    }
    this.puffCount = count;
    this.birdMesh.update(1, birdPlace);
    this.birdMesh.update(2, birdBeat);
    this.puffData.forEach((d, i) => this.puffMesh.update(i, d));
  }

  uniforms() {
    const f = this.face;
    return {
      uBones: this.bones, uCapA: this.capA, uCapB: this.capB,
      uSwell: (this.breath - 0.4) * 9 * (1 - 0.5 * this.glow),
      uEyeAt: [...f.eyes[0], ...f.eyes[1]], uEyeAlong: f.along, uEyeUp: f.up, uEyeSize: f.size,
      uEyeOpen: this.eyeOpen, uWake: this.glow, uMouthAt: f.mouth,
    };
  }

  visibleBox(planes, cam, pad) {
    const { lo, hi } = this.box;
    return boxVisible(planes, lo[0] - cam[0] - pad, lo[1] - cam[1] - pad, lo[2] - cam[2] - pad, hi[0] - cam[0] + pad, hi[1] - cam[1] + pad, hi[2] - cam[2] + pad);
  }

  draw(frame, view, planes) {
    if (!this.live || !this.visibleBox(planes, view.camera.pos, 60)) return;
    const u = this.uniforms();
    if (!this.skip.body) {
      this.programs.body.use(frame, u);
      this.body.draw();
    }
    if (!this.skip.trees) {
      this.programs.tree.use(frame, u);
      // Far off, where a tree is a speck, half are enough.
      const far = this.away(view.camera.pos) > 1800;
      for (const t of this.trees) t.mesh.draw(far ? Math.ceil(t.count * 0.5) : t.count);
    }
    if (!this.skip.fringe) {
      this.programs.fringe.use(frame, u);
      this.fringe.mesh.draw(this.fringe.count);
    }
  }

  // How far the eye is from the box that holds it.
  away(cam) {
    const { lo, hi } = this.box;
    return Math.hypot(Math.max(lo[0] - cam[0], 0, cam[0] - hi[0]), Math.max(lo[1] - cam[1], 0, cam[1] - hi[1]), Math.max(lo[2] - cam[2], 0, cam[2] - hi[2]));
  }

  // The sun maps only reach a couple of hundred metres: under and beside it, they shade the
  // traveller, the grass and the ground at hand.
  drawShadow(frame) {
    if (!this.live || this.skip.cast) return;
    this.programs.cast.use(frame, { uCapA: this.capA, uCapB: this.capB });
    this.capsule.draw(G.CAPS);
  }

  // Shade on the land: the sun's side of every capsule, thrown down along the light.
  drawShade(frame, view, distTex) {
    const { gl } = this;
    const sun = view.sky.sun;
    const cam = view.camera.pos;
    const strength = smoothstep(0.015, 0.11, sun[1]) * (1 - 0.8 * smoothstep(0.62, 0.9, view.sky.coverage)) * (1 - smoothstep(1500, 2400, cam[1]));
    if (strength <= 0.01) return;
    const { lo, hi } = this.box;
    const floor = Math.max(lo[1] - 140, -10);
    const min = [lo[0], floor, lo[2]], max = [hi[0], hi[1], hi[2]];
    for (const f of this.cur.seg) {
      for (const [p, r] of [[f.A, f.ra], [f.B, f.rb]]) {
        const t = Math.min(Math.max(p[1] - floor, 0) / Math.max(sun[1], 0.04), 9000);
        for (const k of [0, 2]) {
          const q = p[k] - sun[k] * t;
          min[k] = Math.min(min[k], q - r * 2 - 60);
          max[k] = Math.max(max[k], q + r * 2 + 60);
        }
      }
    }
    const relMin = V.sub(min, cam), relMax = V.sub(max, cam);
    const planes = this.planes;
    if (planes && !boxVisible(planes, ...relMin, ...relMax)) return;
    // Its capsules as the sun sees them.
    const side = V.norm(V.cross([0, 0, 1], sun)), up = V.cross(sun, side);
    const flat = [1e9, 1e9, -1e9, -1e9];
    for (const [from, to] of [[this.capA, this.flatA], [this.capB, this.flatB]]) {
      for (let i = 0; i < G.CAPS; i++) {
        const p = [from[i * 4], from[i * 4 + 1], from[i * 4 + 2]], r = from[i * 4 + 3];
        const x = V.dot(p, side), y = V.dot(p, up);
        to.set([x, y, V.dot(p, sun), r], i * 4);
        flat[0] = Math.min(flat[0], x - r * 2 - 90); flat[1] = Math.min(flat[1], y - r * 2 - 90);
        flat[2] = Math.max(flat[2], x + r * 2 + 90); flat[3] = Math.max(flat[3], y + r * 2 + 90);
      }
    }
    // Close by, where the sun maps hold its capsules, they do this instead.
    const near = frame.uSunReach?.[3] > 0 && !this.skip.cast ? [150, 260] : [0, 1];
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.DST_COLOR, gl.ZERO);
    this.programs.shade.use(frame, {
      uSceneDist: distTex, uCapA: this.capA, uCapB: this.capB, uBoxMin: relMin, uBoxMax: relMax, uStrength: strength,
      uSunSide: side, uSunUp: up, uFlatA: this.flatA, uFlatB: this.flatB, uFlatBox: flat, uNear: near,
    });
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  drawVeil(frame, view, distTex, planes) {
    if (!this.live) return;
    const { gl, programs } = this;
    const cam = view.camera.pos;
    this.planes = planes;
    if (!this.skip.shade) this.drawShade(frame, view, distTex);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const u = this.uniforms();
    if (this.visibleBox(planes, cam, 400)) {
      programs.thread.use(frame, u, { uSceneDist: distTex });
      if (!this.skip.threads) this.threads.mesh.draw(this.threads.count);
      programs.puff.use(frame, { uSceneDist: distTex });
      if (!this.skip.puffs) this.puffMesh.draw(this.puffCount, gl.TRIANGLES, 6);
      programs.bird.use(frame, { uSceneDist: distTex });
      if (!this.skip.birds) this.birdMesh.draw(this.birdCount);
    }
    // The light of its face, which carries further than the eyes that make it.
    if (this.glow > 0.01) {
      const f = this.face;
      const at = this.onHead(V.mad(f.mouth, f.up, f.headR * 0.5), cam);
      // A little stronger from far off, where it is all that is left of the face.
      const far = 1 + 1.4 * smoothstep(800, 3000, V.dist(at, cam));
      const strength = this.glow * far * (0.04 + 0.11 * view.sky.night + 0.035 * view.sky.low) * (0.9 + 0.1 * Math.sin((view.time ?? 0) * 0.9));
      programs.halo.use(frame, { uSceneDist: distTex, uAt: V.sub(at, cam), uSize: f.headR * 2.8, uStrength: strength });
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  veil() {
    return { draw: (frame, view, dist, planes) => this.drawVeil(frame, view, dist, planes) };
  }
}
