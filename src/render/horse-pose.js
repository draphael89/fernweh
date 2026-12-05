// How the horse holds itself, worked out from the mount record alone: no GL, no DOM, so
// tools/gait.mjs can judge it in Node. poseHorse() returns skinning matrices into a frame with
// world axes whose origin is the mount's (x, y, z), and where each sole is in the world.
//
// Legs are solved by two-link geometry in the side plane of their girdle, with fixed bend
// directions and a little abduction for turns. A hoof that lands is planted on the world and
// stays there until its beat lifts it; if a leg cannot reach, the body comes down to it. There is
// no top speed: past a flat gallop a hoof stands for less and less of each stride (standFor) and
// flies beside the body between touches, so the legs keep one shape at a thousand metres a second.
//
// Engine space: metres, +Y up, the horse faces -Z. A pitch is a turn about +X that raises
// whatever points forward and swings a hanging leg forward. In a leg's side plane a point is
// (f, u): metres forward and up.
//
// A transform is [r00 r01 r02 r10 r11 r12 r20 r21 r22 tx ty tz].
import { GAITS, LEGS, strideFor, standFor } from '../sim/gaits.js';
import { TAU, clamp, lerp, smoothstep } from '../core/math.js';

// ------------------------------------------------------------------------------ transforms

const rx = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const ry = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
const rz = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
const mm = (a, b) => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
];
const mv = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const apply = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2] + M[9], M[3] * v[0] + M[4] * v[1] + M[5] * v[2] + M[10], M[6] * v[0] + M[7] * v[1] + M[8] * v[2] + M[11]];
// Turn by R about the rest point p.
const about = (R, p) => { const q = mv(R, p); return [...R, p[0] - q[0], p[1] - q[1], p[2] - q[2]]; };
// First Q, then P.
const compose = (P, Q) => [...mm(P, Q), ...apply(P, [Q[9], Q[10], Q[11]])];
const shift = (v) => [1, 0, 0, 0, 1, 0, 0, 0, 1, v[0], v[1], v[2]];
const inverse = (M) => {
  const R = [M[0], M[3], M[6], M[1], M[4], M[7], M[2], M[5], M[8]];
  const t = mv(R, [M[9], M[10], M[11]]);
  return [...R, -t[0], -t[1], -t[2]];
};
// The shortest turn taking direction a to direction b.
function between(a, b) {
  const u = scale(a, 1 / (len(a) || 1)), v = scale(b, 1 / (len(b) || 1));
  const k = cross(u, v), c = dot(u, v);
  if (c < -0.9999) return [-1, 0, 0, 0, -1, 0, 0, 0, 1];
  const f = 1 / (1 + c);
  return [
    c + k[0] * k[0] * f, k[0] * k[1] * f - k[2], k[0] * k[2] * f + k[1],
    k[1] * k[0] * f + k[2], c + k[1] * k[1] * f, k[1] * k[2] * f - k[0],
    k[2] * k[0] * f - k[1], k[2] * k[1] * f + k[0], c + k[2] * k[2] * f,
  ];
}
const rot2 = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c]; };
const sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const fract = (x) => x - Math.floor(x);
const ease = (a, b, x) => smoothstep(a, b, x);
const quint = (s) => s * s * s * (s * (6 * s - 15) + 10);
const toward = (rate, dt) => 1 - Math.exp(-rate * dt);

// ------------------------------------------------------------------------------ the skeleton

const FORE_PARTS = ['scapula', 'humerus', 'radius', 'cannon', 'pastern', 'hoof'];
const HIND_PARTS = ['femur', 'tibia', 'cannon', 'pastern', 'hoof'];
const BREAK = 0.065;               // from the middle of a sole to its toe

function skeleton(rig) {
  const bones = rig.bones;
  const at = Object.fromEntries(bones.map((b, i) => [b.name, i]));
  const plane = (p) => [-p[2], p[1]];
  const legs = {};
  for (const leg of LEGS) {
    const fore = leg.endsWith('F');
    const ids = (fore ? FORE_PARTS : HIND_PARTS).map((p) => at[`${p}.${leg}`]);
    const joints = ids.map((i) => bones[i].head);
    joints.push(bones[ids[ids.length - 1]].tail);
    // fore: top of blade, shoulder, elbow, knee, fetlock, coronet, sole
    // hind: hip, stifle, hock, fetlock, coronet, sole
    const n = joints.length;
    legs[leg] = {
      leg, fore, ids, joints, planar: joints.map(plane),
      sole: joints[n - 1], coronet: joints[n - 2], fetlock: joints[n - 3], root: joints[0],
      parent: at[fore ? 'chest' : 'pelvis'],
    };
  }
  const strand = (name) => /^(mane\.|forelock\.|tail\.)/.test(name) && name !== 'tail.1' && name !== 'tail.2';
  const chains = [];
  bones.forEach((b, i) => {
    if (!strand(b.name)) return;
    const p = b.parent;
    if (p >= 0 && strand(bones[p].name)) {
      const c = chains.find((x) => x.ids[x.ids.length - 1] === p);
      if (c) { c.ids.push(i); return; }
    }
    chains.push({ ids: [i], anchor: p, kind: b.name.split('.')[0] });
  });
  chains.forEach((c, k) => {
    c.rest = [bones[c.ids[0]].head, ...c.ids.map((i) => bones[i].tail)];
    c.length = c.rest.slice(1).map((p, k) => len(sub(p, c.rest[k])));
    c.phase = c.kind === 'tail' ? 0 : k * 0.9;
  });
  // The tail's side chains ride beside its middle one: for each of their points, the stretch
  // of the middle chain at the same height.
  const middle = chains.findIndex((c) => bones[c.ids[0]].name === 'tail.3');
  for (const c of chains) {
    if (c.kind !== 'tail' || middle < 0 || chains[middle] === c) continue;
    const m = chains[middle].rest;
    c.spine = middle;
    c.beside = c.rest.map((p) => {
      let j = 0;
      while (j < m.length - 2 && m[j + 1][1] > p[1]) j++;
      return [j, clamp((m[j][1] - p[1]) / (m[j][1] - m[j + 1][1] || 1))];
    });
  }
  // Capsules that keep hair out of the body, at rest: [bone, a, b, radius at a, at b].
  const head = (n) => bones[at[n]].head, tail = (n) => bones[at[n]].tail;
  const caps = [
    ['neck.1', head('neck.1'), tail('neck.1'), 0.19, 0.15], ['neck.2', head('neck.2'), tail('neck.2'), 0.15, 0.115],
    ['neck.3', head('neck.3'), tail('neck.3'), 0.115, 0.09], ['neck.4', head('neck.4'), tail('neck.4'), 0.09, 0.07],
    ['head', head('head'), add(head('head'), scale(sub(tail('head'), head('head')), 0.8)), 0.12, 0.06],
    ['chest', [0, 1.24, -0.45], [0, 1.2, -0.1], 0.29, 0.30], ['pelvis', [0, 1.28, 0.30], [0, 1.27, 0.66], 0.31, 0.27],
  ];
  for (const s of ['LH', 'RH']) {
    const x = head(`femur.${s}`)[0];
    caps.push([`femur.${s}`, [x * 0.9, 1.20, 0.70], [x * 0.95, 0.86, 0.70], 0.17, 0.10]);
    caps.push([`tibia.${s}`, tail(`femur.${s}`), tail(`tibia.${s}`), 0.085, 0.05]);
  }
  for (const c of chains) {
    // each particle may come no closer to a capsule than it lies at rest
    c.keep = caps.map(([, a, b, ra, rb]) => c.rest.map((p) => {
      const ab = sub(b, a);
      const t = clamp(dot(sub(p, a), ab) / dot(ab, ab));
      return Math.min(len(sub(p, add(a, scale(ab, t)))), lerp(ra, rb, t));
    }));
  }
  return { bones, at, legs, chains, caps: caps.map(([n, ...rest]) => [at[n], ...rest]) };
}

// ------------------------------------------------------------------------------ gait styles

// duty: share of the stride a hoof stands (a touch under gaits.js, whose figure includes the
// moments just off and on the ground); move: how far forward of its rest place (fore, hind)
// the middle of each stance lies; high: swing height; knee and hock: extra fold in the swing;
// load: how far the fetlock sinks under weight.
const STYLE = {
  walk: { duty: 0.53, move: [-0.085, 0.0], high: [0.11, 0.10], knee: 1.05, hock: 0.40, load: 0.20, drop: 0.048 },
  trot: { duty: 0.35, move: [-0.060, 0.02], high: [0.19, 0.16], knee: 1.60, hock: 0.70, load: 0.32, drop: 0.052 },
  canter: { duty: 0.28, move: [-0.050, 0.03], high: [0.24, 0.21], knee: 1.80, hock: 0.80, load: 0.38, drop: 0.068 },
  gallop: { duty: 0.175, move: [-0.030, 0.05], high: [0.34, 0.28], knee: 1.78, hock: 0.95, load: 0.44, drop: 0.092 },
};

// How much the hind legs overtake the fore in each gait (see striding).
const PAST = { walk: 0, trot: 0.45, canter: 0.85, gallop: 1 };

// The body's own beat in each gait, at stride fraction p. Angles in radians, metres.
function beat(gait, p) {
  const w = TAU * p;
  if (gait === 'walk') return { bob: 0.012 * Math.cos(2 * w), pitch: 0.012 * Math.sin(2 * w), flex: 0.0, neck: 0.055 * Math.sin(2 * w + 1.9), head: -0.03 * Math.sin(2 * w + 1.9), roll: 0.016 * Math.sin(w) };
  if (gait === 'trot') return { bob: -0.034 * Math.cos(2 * TAU * (p - 0.17)), pitch: 0.012 * Math.sin(2 * w), flex: 0.015 * Math.sin(2 * w), neck: 0.025 * Math.sin(2 * w + 0.6), head: -0.012 * Math.sin(2 * w + 0.6), roll: 0 };
  if (gait === 'canter') return { bob: 0.034 * Math.cos(TAU * (p - 0.82)), pitch: 0.070 * Math.sin(TAU * (p - 0.62)), flex: 0.50 * Math.max(0, Math.cos(TAU * (p - 0.92))) - 0.12, neck: -0.075 * Math.sin(TAU * (p - 0.62)), head: 0.045 * Math.sin(TAU * (p - 0.7)), roll: 0.012 * Math.sin(w) };
  if (gait === 'gallop') return { bob: 0.030 * Math.cos(TAU * (p - 0.88)), pitch: 0.058 * Math.sin(TAU * (p + 0.09)), flex: Math.cos(TAU * (p - 0.90)), neck: -0.095 * Math.cos(TAU * (p - 0.60)), head: 0.065 * Math.cos(TAU * (p - 0.64)), roll: 0 };
  return { bob: 0, pitch: 0, flex: 0, neck: 0, head: 0, roll: 0 };
}

// Held shapes: neck.1-4, head, jaw, ears, dock, body.
const POSTURE = {
  rest: { drop: 0, pitch: 0, n1: -0.13, n2: -0.05, n3: 0.0, n4: 0.01, head: 0.09, jaw: 0, ears: 0, tail: -0.22, tail2: -0.07 },
  walk: { drop: 0, pitch: 0, n1: -0.13, n2: -0.05, n3: -0.02, n4: -0.02, head: 0.07, jaw: 0, ears: 0, tail: -0.12, tail2: -0.04 },
  trot: { drop: 0, pitch: 0, n1: -0.06, n2: -0.01, n3: 0.02, n4: -0.04, head: -0.03, jaw: 0, ears: 0.02, tail: -0.38, tail2: -0.12 },
  canter: { drop: 0, pitch: 0, n1: -0.10, n2: -0.03, n3: 0.02, n4: -0.02, head: -0.05, jaw: 0, ears: -0.1, tail: -0.55, tail2: -0.16 },
  gallop: { drop: 0, pitch: -0.01, n1: -0.28, n2: -0.22, n3: -0.05, n4: 0.09, head: 0.27, jaw: -0.05, ears: -0.55, tail: -0.62, tail2: -0.22 },
  creep: { drop: 0.075, pitch: -0.025, n1: -0.30, n2: -0.40, n3: -0.22, n4: -0.02, head: 0.40, jaw: 0, ears: -0.35, tail: 0.05, tail2: 0 },
  graze: { drop: 0.060, pitch: -0.080, n1: -0.76, n2: -0.64, n3: -0.32, n4: 0.04, head: 0.72, jaw: -0.04, ears: -0.06, tail: 0, tail2: 0 },
  read: { drop: 0.052, pitch: -0.068, n1: -0.66, n2: -0.56, n3: -0.28, n4: 0.05, head: 0.52, jaw: 0, ears: 0.12, tail: -0.05, tail2: 0 },
  sing: { drop: 0, pitch: 0.025, n1: 0.17, n2: 0.12, n3: 0.07, n4: -0.07, head: 0.50, jaw: -0.075, ears: -0.30, tail: -0.50, tail2: -0.14 },
  hurt: { drop: 0.18, pitch: -0.06, n1: -0.34, n2: -0.16, n3: 0, n4: -0.02, head: -0.16, jaw: -0.06, ears: -0.75, tail: 0.18, tail2: 0.05 },
  jump: { drop: 0, pitch: 0, n1: -0.20, n2: -0.08, n3: -0.02, n4: 0.02, head: 0.08, jaw: 0, ears: 0.1, tail: -0.22, tail2: -0.06 },
  kick: { drop: 0.03, pitch: 0.14, n1: 0.24, n2: 0.14, n3: -0.18, n4: -0.14, head: 0.22, jaw: -0.10, ears: -0.78, tail: -0.68, tail2: -0.25 },
  swim: { drop: 0.02, pitch: 0.10, n1: -0.02, n2: 0.05, n3: 0.02, n4: -0.08, head: 0.36, jaw: -0.05, ears: -0.1, tail: -0.25, tail2: -0.1 },
};
// Where the feet stand in held shapes, forward of their rest places.
const STANCE = {
  graze: { LF: 0.15, RF: -0.26, LH: 0.04, RH: -0.05 },
  read: { LF: 0.11, RF: -0.18, LH: 0.02, RH: -0.03 },
};

// ------------------------------------------------------------------------------ one leg

// Reach from the first joint to the target with two links; side +1 bends the middle joint
// forward of the line, -1 behind it.
function twoLink(from, to, L1, L2, side) {
  const d = sub2(to, from);
  const D = clamp(Math.hypot(d[0], d[1]), Math.abs(L1 - L2) + 1e-4, L1 + L2 - 1e-5);
  const base = Math.atan2(d[1], d[0]);
  const bend = Math.acos(clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1));
  const upper = base + side * bend;
  const mid = [from[0] + Math.cos(upper) * L1, from[1] + Math.sin(upper) * L1];
  const end = [from[0] + Math.cos(base) * D, from[1] + Math.sin(base) * D];
  return { upper, lower: Math.atan2(end[1] - mid[1], end[0] - mid[0]) };
}
const heading2 = (v) => Math.atan2(v[1], v[0]);

// M: transforms by bone; goal: { sole (mount frame), pastern, hoof, fold, girdle }.
// Returns how far short of the goal the leg falls, metres.
function solveLeg(info, M, goal) {
  const base = M[info.parent];
  const local = apply(inverse(base), goal.sole);
  const forward = mv(base, [0, 0, -1]);
  const tilt = Math.atan2(forward[1], Math.hypot(forward[0], forward[2]));
  const ap = goal.pastern - tilt, ah = goal.hoof - tilt;
  const j = info.joints, p = info.planar, n = j.length;
  // From the sole back up to the fetlock, then lean the whole leg sideways to meet it.
  const up = add2(rot2(sub2(p[n - 1], p[n - 2]), ah), rot2(sub2(p[n - 2], p[n - 3]), ap));
  const offset = [info.sole[0] - info.fetlock[0], up[1], -up[0]];
  const root = info.root;
  let lean = 0, fet = sub(local, offset);
  for (let i = 0; i < 3; i++) {
    const v = sub(fet, root);
    const r = Math.hypot(v[0], v[1]) || 1e-6, phi = Math.atan2(v[1], v[0]);
    const k = Math.acos(clamp((info.fetlock[0] - root[0]) / r, -1, 1));
    const a = wrap(phi - k), b = wrap(phi + k);
    lean = clamp(Math.abs(a) < Math.abs(b) ? a : b, -0.55, 0.55);
    fet = sub(local, mv(rz(lean), offset));
  }
  const w = add(mv(rz(-lean), sub(fet, root)), root);
  const target = [-w[2], w[1]];
  let short = 0;
  const out = [];

  if (info.fore) {
    const [top, shoulder, elbow, knee, fetlock] = p;
    const g = goal.girdle;
    let start = add2(top, rot2(sub2(shoulder, top), g));
    const fold = -goal.fold;
    const upperRest = sub2(elbow, shoulder);
    const lowerRest = add2(sub2(knee, elbow), rot2(sub2(fetlock, knee), fold));
    const L1 = Math.hypot(...upperRest), L2 = Math.hypot(...lowerRest);
    // The shoulder blade rides a little on the ribs toward a far hoof.
    let glide = [0, 0];
    const d = sub2(target, start), D = Math.hypot(...d), most = L1 + L2 - 0.003;
    if (D > most) {
      const k = Math.min(D - most, 0.021) / D;
      glide = [d[0] * k, d[1] * k];
      start = add2(start, glide);
      short = Math.max(0, D - most - 0.021);
    }
    const s = twoLink(start, target, L1, L2, -1);
    const upperAbs = s.upper - heading2(upperRest), lowerAbs = s.lower - heading2(lowerRest);
    const angles = [g, upperAbs - g, lowerAbs - upperAbs, fold, ap - (lowerAbs + fold), ah - ap];
    let T = compose(base, compose(shift([0, glide[1], -glide[0]]), about(mm(rz(lean), rx(angles[0])), j[0])));
    out.push(T);
    for (let i = 1; i < 6; i++) {
      T = compose(T, about(rx(angles[i]), j[i]));
      out.push(T);
    }
  } else {
    const [hip, stifle, hock, fetlock] = p;
    const tibia = sub2(hock, stifle), cannon = sub2(fetlock, hock);
    const L1 = Math.hypot(...sub2(stifle, hip));
    const D = Math.hypot(...sub2(target, hip));
    const D0 = Math.hypot(...sub2(fetlock, hip));
    // The hock opens and closes with the reach, as the reciprocal tendons make it.
    let fold = (D > D0 ? -Math.min(0.62, (D - D0) * 5.5) : Math.min(1.55, (D0 - D) * 3.0)) + goal.fold;
    let lower = add2(tibia, rot2(cannon, fold));
    while (D > L1 + Math.hypot(...lower) - 0.004 && fold > -0.76) {
      fold -= 0.03;
      lower = add2(tibia, rot2(cannon, fold));
    }
    const L2 = Math.hypot(...lower);
    short = Math.max(0, D - (L1 + L2 - 0.003));
    const s = twoLink(hip, target, L1, L2, 1);
    const upperAbs = s.upper - heading2(sub2(stifle, hip)), lowerAbs = s.lower - heading2(lower);
    const angles = [upperAbs, lowerAbs - upperAbs, fold, ap - (lowerAbs + fold), ah - ap];
    let T = compose(base, about(mm(rz(lean), rx(angles[0])), j[0]));
    out.push(T);
    for (let i = 1; i < 5; i++) {
      T = compose(T, about(rx(angles[i]), j[i]));
      out.push(T);
    }
  }
  info.ids.forEach((id, i) => { M[id] = out[i]; });
  return short;
}
function add2(a, b) { return [a[0] + b[0], a[1] + b[1]]; }

// ------------------------------------------------------------------------------ the feet

function groundAt(ctx, x, z) {
  let h = ctx.heightAt(x, z);
  if (!Number.isFinite(h) || Math.abs(h - ctx.mount.y) > 3) h = ctx.mount.y;
  return Math.max(h, -1.3);
}

// Where a foot at `right`, `ahead` of the body would be when the stride has advanced by dp.
function ahead(ctx, right, forward, dp) {
  const { mount } = ctx;
  const metres = dp * ctx.stride * ctx.dir;
  const time = Math.abs(mount.speed) > 0.2 ? metres / mount.speed : 0;
  const swing = clamp(mount.turn * time, -0.7, 0.7);
  const mid = mount.heading + swing / 2, h = mount.heading + swing;
  const x = mount.x + Math.sin(mid) * metres + Math.cos(h) * right + Math.sin(h) * forward;
  const z = mount.z - Math.cos(mid) * metres + Math.sin(h) * right - Math.cos(h) * forward;
  return [x, groundAt(ctx, x, z), z];
}

// The ground a swinging hoof must clear: the highest nearby along its path, falling away no
// steeper than LEDGE, so passing over the lip of a step lets the hoof down smoothly.
const LEDGE = 0.85;
function clearance(ctx, at, way) {
  const l = Math.hypot(way[0], way[2]);
  let top = groundAt(ctx, at[0], at[2]);
  if (l < 0.02) return top;
  for (let i = 1; i <= 11; i++) {
    const d = i * 0.065;
    for (const side of [-1, 1]) top = Math.max(top, groundAt(ctx, at[0] + (side * d * way[0]) / l, at[2] + (side * d * way[2]) / l) - LEDGE * d);
  }
  return top;
}

// The goal for one leg in a moving gait. At a flat gallop and under, a hoof stands for its
// gait's share of the stride and swings in the world between where it left and where it will
// land. Beyond that (ctx.stand < 1) a leg still reaches only so far: the hoof stands for less of
// an ever longer stride, and in the long flight between touches it is carried beside the body,
// since hundreds of metres of future ground cannot be guessed well enough to hang a leg on.
function striding(ctx, info, state) {
  const { mount, gait, stand } = ctx;
  const g = GAITS[gait], style = STYLE[gait];
  const c = fract(mount.phase - g.feet[info.leg]);
  const lap = Math.floor(mount.phase - g.feet[info.leg]);
  const duty = style.duty * stand, k = info.fore ? 0 : 1;
  const travel = duty * ctx.stride;
  const touch = style.move[k] + (ctx.dir * travel) / 2;
  const right = info.sole[0], rest = -info.sole[2];
  const load = style.load;
  const END = -0.16, TIPPED = -0.40, TOUCH = 0.24;
  if (c < duty) {
    if (state.mode !== 'stance') {
      state.plant = ahead(ctx, right, rest + touch, -c);
      state.mode = 'stance';
    }
    state.gait = gait;
    state.lap = lap;
    const u = c / duty;
    const pastern = u < 0.45 ? lerp(TOUCH, -load - 0.02, ease(0, 0.45, u)) : lerp(-load - 0.02, END, ease(0.45, 1, u));
    const tip = ease(0.84, 1, u);
    const hoof = TIPPED * tip * (ctx.dir > 0 ? 1 : 0);
    // The heel lifts about the toe, which stays where it was put.
    const roll = BREAK * (1 - Math.cos(hoof)), rise = BREAK * Math.sin(-hoof);
    const f = [Math.sin(mount.heading), -Math.cos(mount.heading)];
    const sole = [state.plant[0] + f[0] * roll, state.plant[1] + rise, state.plant[2] + f[1] * roll];
    return { sole, pastern, hoof, fold: 0, planted: true, c, support: state.plant[1] };
  }
  const s = (c - duty) / (1 - duty);
  // Past a flat gallop a stance can fall between two frames, and then the swing carries on into
  // the next lap: where the hoof lifted is worked out afresh, not remembered from a lap ago.
  const lapped = stand < 1 && state.mode === 'swing' && state.gait === gait && state.lap !== lap;
  if (state.mode !== 'swing' || lapped) {
    if (state.mode === 'stance' && state.last) state.lift = [...state.last];
    else {
      const p = ahead(ctx, right, rest + touch, -c);
      const roll = BREAK * (1 - Math.cos(TIPPED)), rise = BREAK * Math.sin(-TIPPED);
      state.lift = [p[0] + Math.sin(mount.heading) * roll, p[1] + rise, p[2] - Math.cos(mount.heading) * roll];
    }
    state.mode = 'swing';
  }
  state.gait = gait;
  state.lap = lap;
  const t = quint(s);
  // On the world path the hoof hangs back from the body while it is still, then catches up. A
  // leg can hang back only so far, so that lag is kept to what it was at a flat gallop.
  const along = stand < 1 ? s + (t - s) * stand : t;
  // The hoof peels off the ground within a couple of centimetres of travel, however fast that passes.
  const peel = stand < 1 ? Math.max(0.25, Math.min(0.62, Math.log(0.035 / style.high[k]) / Math.log(Math.PI * Math.pow(0.02 / ctx.stride, 0.88)))) : 0.62;
  const arc = style.high[k] * Math.sin(Math.PI * s ** 0.88) ** peel;
  // How much of the hoof's place is taken from the body as it is now rather than from the world.
  const near = stand < 1 ? ease(1, 0.85, stand) : 0;
  let sole, support, way;
  if (near < 1) {
    const land = ahead(ctx, right, rest + touch, 1 - c);
    sole = [lerp(state.lift[0], land[0], along), lerp(state.lift[1], land[1], along) + arc, lerp(state.lift[2], land[2], along)];
    way = sub(land, state.lift);
    // The ground this leg is about to stand on, taken up gradually over the swing, so the body
    // starts down toward a lower step before the hoof gets there.
    support = lerp(groundAt(ctx, state.lift[0], state.lift[2]), land[1], quint(clamp((s - 0.04) / 0.82)));
  }
  if (near > 0) {
    const h = mount.heading, sh = Math.sin(h), ch = Math.cos(h);
    const at = (f) => [mount.x + ch * right + sh * f, mount.z + sh * right - ch * f];
    const lifted = rest + touch - ctx.dir * travel;
    const f = lerp(lifted, rest + touch, s) + ctx.dir * ctx.stride * stand * (t - s);
    const here = at(f), from = at(lifted), to = at(rest + touch);
    const mine = [here[0], groundAt(ctx, here[0], here[1]) + arc, here[1]];
    const under = lerp(groundAt(ctx, from[0], from[1]), groundAt(ctx, to[0], to[1]), quint(clamp((s - 0.04) / 0.82)));
    if (near >= 1) { sole = mine; support = under; way = [sh * ctx.dir, 0, -ch * ctx.dir]; }
    else {
      sole = [lerp(sole[0], mine[0], near), lerp(sole[1], mine[1], near), lerp(sole[2], mine[2], near)];
      support = lerp(support, under, near);
      if (near > 0.5) way = [sh * ctx.dir, 0, -ch * ctx.dir];
    }
  }
  // At speed the hind legs swing wide of the forelegs they overtake, and the forelegs tuck
  // in a touch, so neither passes through the other under the belly.
  const wide = Math.sign(right) * (info.fore ? -0.045 : 0.165) * (PAST[gait] || 0) * ease(0, 0.24, s) * (1 - ease(0.76, 1, s));
  sole[0] += Math.cos(mount.heading) * wide;
  sole[2] += Math.sin(mount.heading) * wide;
  // Clear whatever lies under the path, the lip of a trench among it. The wider look about
  // matters only in mid swing: at either end the hoof meets the ground that is really there.
  const ground = groundAt(ctx, sole[0], sole[2]);
  const over = clearance(ctx, sole, way) - ground;
  sole[1] = Math.max(sole[1], ground + over * ease(0, 0.3, s) * (1 - ease(0.68, 0.98, s)) + arc * 0.55);
  const flex = info.fore ? -1.05 : -0.9;
  const pastern = s < 0.34 ? lerp(END, flex, ease(0, 0.34, s)) : s < 0.74 ? lerp(flex, -0.16, ease(0.34, 0.74, s)) : lerp(-0.16, TOUCH, ease(0.74, 1, s));
  const hoof = s < 0.34 ? lerp(TIPPED, flex - 0.18, ease(0, 0.34, s)) : s < 0.76 ? lerp(flex - 0.18, -0.14, ease(0.34, 0.76, s)) : lerp(-0.14, 0, ease(0.76, 0.96, s));
  const fold = info.fore ? style.knee * Math.sin(Math.PI * clamp(s * 1.12)) ** 1.35 : style.hock * Math.sin(Math.PI * s) ** 1.25;
  return { sole, pastern, hoof, fold, planted: false, c, support };
}

// The goal for one leg while the horse stands: planted where it is, stepping home if it must.
function standing(ctx, info, state, memory) {
  const { mount, dt } = ctx;
  const spot = STANCE[ctx.posture]?.[info.leg] ?? 0;
  const home = ahead({ ...ctx, stride: 0 }, info.sole[0], -info.sole[2] + spot, 0);
  if (!state.plant || ctx.reset) {
    state.plant = home;
    state.step = null;
    state.mode = 'rest';
  } else if (state.mode !== 'rest') {
    // Coming to a halt: whatever was in the air or far from home steps down into place.
    state.plant = state.last ? [...state.last] : home;
    state.step = { from: [...state.plant], t: 0, T: 0.24 };
    state.mode = 'rest';
  }
  const far = Math.hypot(state.plant[0] - home[0], state.plant[2] - home[2]);
  if (!state.step && far > 0.11 && !(memory.stepping > 0)) {
    state.step = { from: [...state.plant], t: 0, T: 0.30 };
    memory.stepping = 1;
  }
  if (state.step) {
    state.step.t += dt;
    const from = state.step.from;
    const s = clamp(state.step.t / state.step.T), t = quint(s);
    const arc = 0.09 * Math.sin(Math.PI * s);
    state.plant = [lerp(state.step.from[0], home[0], t), lerp(state.step.from[1], home[1], t), lerp(state.step.from[2], home[2], t)];
    const sole = [state.plant[0], state.plant[1] + arc, state.plant[2]];
    const done = s >= 1;
    if (done) state.step = null;
    else memory.busy = true;
    const support = lerp(groundAt(ctx, from[0], from[2]), home[1], t);
    return { sole, pastern: -0.8 * Math.sin(Math.PI * s), hoof: -0.95 * Math.sin(Math.PI * s), fold: (info.fore ? 0.85 : 0.35) * Math.sin(Math.PI * s), planted: done, support };
  }
  state.plant[1] = groundAt(ctx, state.plant[0], state.plant[2]);
  const goal = { sole: [...state.plant], pastern: -0.07, hoof: 0, fold: 0, planted: true, support: state.plant[1] };
  // At ease one hind leg rests on its toe, and they take turns.
  if (ctx.posture === 'rest' && !info.fore) {
    const turn = fract(ctx.life / 17);
    const mine = info.leg === 'LH' ? ease(0.08, 0.13, turn) * (1 - ease(0.42, 0.47, turn)) : ease(0.58, 0.63, turn) * (1 - ease(0.92, 0.97, turn));
    if (mine > 0.001) {
      const hoof = -0.62 * mine;
      const f = [Math.sin(mount.heading), -Math.cos(mount.heading)];
      const roll = BREAK * (1 - Math.cos(hoof));
      goal.sole = [goal.sole[0] + f[0] * roll, goal.sole[1] + BREAK * Math.sin(-hoof), goal.sole[2] + f[1] * roll];
      goal.hoof = hoof;
      goal.pastern = -0.07 - 0.2 * mine;
    }
  }
  return goal;
}

// Legs that carry no weight: in a leap, a fall or deep water. Offsets are in the body's frame.
function loose(ctx, info) {
  const { mount } = ctx;
  if (ctx.posture === 'swim') {
    const order = { LF: 0, RH: 0.08, RF: 0.5, LH: 0.58 }[info.leg];
    const a = TAU * (mount.t * 0.95 + order);
    return info.fore
      ? { f: 0.12 + 0.30 * Math.sin(a), u: 0.26 + 0.20 * Math.max(0, Math.cos(a)), pastern: -0.5 - 0.5 * Math.max(0, Math.cos(a)), hoof: -0.7 - 0.4 * Math.max(0, Math.cos(a)), fold: 0.35 + 1.25 * Math.max(0, Math.cos(a)) }
      : { f: -0.12 + 0.32 * Math.sin(a), u: 0.20 + 0.16 * Math.max(0, Math.cos(a)), pastern: -0.5 - 0.4 * Math.max(0, Math.cos(a)), hoof: -0.7 - 0.3 * Math.max(0, Math.cos(a)), fold: 0.25 + 0.7 * Math.max(0, Math.cos(a)) };
  }
  // Rear-kick strike: forequarters lift high while forelegs snap forward in an alternating strike,
  // and hind legs brace firmly underneath the lowered hindquarters.
  if (ctx.posture === 'kick') {
    const u = clamp((ctx.kickT || 0) / 0.45, 0, 1);
    const rear = Math.sin(Math.PI * smoothstep(0, 0.92, u)) ** 0.75;
    const off = info.leg === 'LF' ? 0 : 0.08;
    const strike = Math.sin(Math.PI * smoothstep(0.10 + off, 0.66 + off, u));
    if (info.fore) {
      return {
        f: 0.08 + 0.58 * strike + (info.leg === 'LF' ? 0.06 : -0.06),
        u: 0.58 * rear - 0.14 * strike,
        pastern: -0.95 * rear + 1.05 * strike,
        hoof: -1.10 * rear + 0.95 * strike,
        fold: 1.80 * rear - 1.35 * strike,
      };
    }
    const lead = info.leg === 'LH' ? -0.06 : 0.06;
    return {
      f: 0.16 * rear + lead,
      u: 0.04 * (1 - rear),
      pastern: -0.22 * rear,
      hoof: -0.06 * rear,
      fold: 0.32 * rear,
    };
  }
  // A leap: the hocks drive and trail while the forelegs fold; coming down the forelegs reach,
  // and close to the ground every leg comes under the body to meet it.
  const rise = clamp(mount.vy / 5.5, -1, 1);
  const up = clamp(rise), down = clamp(-rise);
  const near = landing(ctx);
  const lead = info.leg === 'LF' || info.leg === 'LH' ? -0.07 : 0.07;
  const air = info.fore
    ? { f: 0.14 + 0.40 * down + lead, u: 0.46 - 0.30 * down, pastern: -0.9 + 1.0 * down, hoof: -1.05 + 1.0 * down, fold: 1.75 - 1.6 * down + lead }
    : { f: -0.46 * up + 0.22 * down + 0.12 * (1 - up - down) + lead, u: 0.14 + 0.30 * (1 - up), pastern: -0.55, hoof: -0.75, fold: 0.15 + 0.7 * (1 - up) };
  if (near <= 0) return air;
  const meet = info.fore ? { f: 0.12 + lead, u: 0.04, pastern: -0.05, hoof: 0, fold: 0 } : { f: 0.14 + lead, u: 0.07, pastern: -0.12, hoof: -0.1, fold: 0.1 };
  for (const key in air) air[key] = lerp(air[key], meet[key], near);
  return air;
}
// How close a falling horse is to the ground, 0 (well aloft) to 1 (about to touch).
function landing(ctx) {
  const { mount } = ctx;
  if (ctx.posture !== 'jump' || mount.vy >= 0) return 0;
  // The land itself, not groundAt, which takes far ground for the hooves' own level.
  const h = ctx.heightAt(mount.x, mount.z);
  return Number.isFinite(h) ? 1 - smoothstep(0.12, 0.95, mount.y - Math.max(h, -1.3)) : 0;
}

// ------------------------------------------------------------------------------ the hair

const HAIR = {
  mane: { drag: 1.2, stiff: 36 }, forelock: { drag: 0.8, stiff: 85 }, tail: { drag: 0.95, stiff: 17 },
};
const H = 1 / 120;
const BLOW = 26, BLOWN = 48;    // m/s: where the hair's air begins to be eased, and the most it ever feels
const scaleIn = (v, k) => { v[0] *= k; v[1] *= k; v[2] *= k; };

function strands(sk, M, ctx, memory) {
  const { mount, dt } = ctx;
  const fwd = [Math.sin(mount.heading), 0, -Math.cos(mount.heading)];
  const velocity = [fwd[0] * mount.speed, mount.anim === 'jump' || mount.anim === 'fall' ? mount.vy : 0, fwd[2] * mount.speed];
  const breeze = mount.breeze || [0.83, 0.56];
  const wind = 3.4 * (mount.gust ?? 0.8);
  // A leap lifts the hair a little, not into a plume: the true weightlessness of half a
  // second in the air reads as a fault.
  const air = [breeze[0] * wind - velocity[0], clamp(-velocity[1] * 0.22, -1.0, 1.0), breeze[1] * wind - velocity[2]];
  // Hair streams straight out on a flat gallop's air already, and a fine mane has nothing more
  // to show at three hundred metres a second than at a hundred: past that the air it feels
  // grows slowly, so it keeps flying, keeps flickering, and never tears loose of its roots.
  const gale = len(air);
  if (gale > BLOW) scaleIn(air, (BLOW + (BLOWN - BLOW) * (1 - Math.exp(-(gale - BLOW) / (BLOWN - BLOW)))) / gale);
  let push = [0, 0, 0];
  if (!ctx.reset && dt > 0 && memory.velocity) {
    push = scale(sub(velocity, memory.velocity), 1 / dt);
    push[1] *= 0.15;
    const m = len(push);
    if (m > 25) push = scale(push, 25 / m);
  }
  if (dt > 0 || ctx.reset) memory.velocity = velocity;
  const fresh = ctx.reset || !memory.hair;
  if (fresh) {
    memory.hair = sk.chains.map((c) => {
      const p = c.rest.map((q) => apply(M[c.anchor], q));
      return { p, q: p.map((v) => [...v]) };
    });
    memory.owed = 0;
    memory.clock = 0;
  }
  memory.owed = Math.min(memory.owed + dt, 0.2);
  let steps = Math.floor(memory.owed / H + 1e-6);
  memory.owed -= steps * H;
  if (fresh) steps = 14;                        // settle into the wind without a first-frame stall
  const caps = sk.caps.map(([bone, a, b]) => [apply(M[bone], a), apply(M[bone], b)]);
  const floor = (ctx.heightAt(mount.x, mount.z) || mount.y) - mount.y;
  const low = Math.abs(floor) < 3 ? floor + 0.02 : 0.02;
  const speed = len(air);
  sk.chains.forEach((c, k) => {
    const state = memory.hair[k], A = M[c.anchor], kind = HAIR[c.kind];
    const n = c.rest.length;
    const root = apply(A, c.rest[0]);
    const wants = c.rest.map((q, i) => (i ? mv(A, sub(q, c.rest[i - 1])) : null));
    for (let step = 0; step < steps; step++) {
      const time = memory.clock + step * H;
      const next = [root];
      for (let i = 1; i < n; i++) {
        const along = i / (n - 1);
        const p = state.p[i], q = state.q[i];
        const v = scale(sub(p, q), 1 / H);
        // eddies travel down the hair, so it never streams ruler straight
        const wave = Math.sin(time * (6 + 0.35 * speed) - along * 2.8 + c.phase) * Math.min(speed, 14) * 0.085 * along;
        const flow = [air[0] + wave * fwd[2], air[1] + wave * 0.5, air[2] - wave * fwd[0]];
        const acc = [0, -9.8, 0];
        const want = add(state.p[i - 1], wants[i]);
        const stiff = kind.stiff * (1 - (0.55 * (i - 1)) / Math.max(n - 2, 1));
        for (let a = 0; a < 3; a++) acc[a] += (flow[a] - v[a]) * kind.drag * (0.4 + along) + (want[a] - p[a]) * stiff - push[a] * 0.6;
        next.push([p[0] + (p[0] - q[0]) * 0.9 + acc[0] * H * H, p[1] + (p[1] - q[1]) * 0.9 + acc[1] * H * H, p[2] + (p[2] - q[2]) * 0.9 + acc[2] * H * H]);
      }
      state.q = state.p;
      state.p = next;
      for (let it = 0; it < 2; it++) {
        for (let i = 1; i < n; i++) {
          const d = sub(state.p[i], state.p[i - 1]);
          state.p[i] = add(state.p[i - 1], scale(d, c.length[i - 1] / (len(d) || 1e-9)));
        }
        for (let cap = 0; cap < caps.length; cap++) {
          const [a, b] = caps[cap], keep = c.keep[cap];
          const ab = sub(b, a), l2 = dot(ab, ab);
          for (let i = 1; i < n; i++) {
            const t = clamp(dot(sub(state.p[i], a), ab) / l2);
            const off = sub(state.p[i], add(a, scale(ab, t)));
            const d = len(off);
            if (d < keep[i] && d > 1e-5) state.p[i] = add(state.p[i], scale(off, (keep[i] - d) / d));
          }
        }
        for (let i = 1; i < n; i++) if (state.p[i][1] < low) state.p[i][1] = low;
      }
    }
    state.p[0] = root;
    // The flanks of the tail hang together with its middle, or the hair between them tears
    // into threads.
    if (c.spine !== undefined && steps > 0) {
      const mid = sk.chains[c.spine], held = memory.hair[c.spine];
      for (let i = 1; i < n; i++) {
        const [j, t] = c.beside[i];
        const on = add(held.p[j], scale(sub(held.p[j + 1], held.p[j]), t));
        const rest = add(mid.rest[j], scale(sub(mid.rest[j + 1], mid.rest[j]), t));
        const delta = scale(sub(add(on, mv(A, sub(c.rest[i], rest))), state.p[i]), 0.85);
        state.p[i] = add(state.p[i], delta);
        state.q[i] = add(state.q[i], delta);
        const d = sub(state.p[i], state.p[i - 1]);
        state.p[i] = add(state.p[i - 1], scale(d, c.length[i - 1] / (len(d) || 1e-9)));
      }
    }
    // Each link turns the shortest way from its parent's carriage to where its end now is.
    let R = A.slice(0, 9);
    c.ids.forEach((id, j) => {
      R = mm(between(mv(R, sub(c.rest[j + 1], c.rest[j])), sub(state.p[j + 1], state.p[j])), R);
      const t = sub(state.p[j], mv(R, c.rest[j]));
      M[id] = [...R, t[0], t[1], t[2]];
    });
  });
  memory.clock += steps * H;
}

// ------------------------------------------------------------------------------ the whole horse

function postureOf(mount) {
  if (mount.rearKick || mount.anim === 'kick') return 'kick';
  if (mount.anim === 'move') return mount.crouch ? 'creep' : mount.gait === 'stand' ? 'walk' : mount.gait;
  if (mount.anim === 'idle') return mount.crouch ? 'creep' : 'rest';
  if (mount.anim === 'fall') return 'jump';
  return POSTURE[mount.anim] ? mount.anim : 'rest';
}

export function poseHorse(mount, heightAt, rig, memory) {
  const sk = (memory.sk && memory.rig === rig) ? memory.sk : (memory.rig = rig, memory.sk = skeleton(rig));
  const posture = postureOf(mount);
  // Time since the last pose, and whether this is a new scene altogether.
  const now = mount.time ?? mount.t;
  let dt = memory.now === undefined ? 0 : now - memory.now;
  if (mount.time === undefined && memory.anim !== mount.anim) dt = 1 / 60;
  const moved = memory.at ? Math.hypot(mount.x - memory.at[0], mount.z - memory.at[1]) : 0;
  // Stopped dead from a gallop, the ground covered in that last frame is more than a standing
  // horse's speed allows: that counts as moved, and the legs start over from a standing pose
  // instead of dragging every planted hoof from where it was.
  const reset = memory.now === undefined || dt < -1e-6 || dt > 0.6 || moved > Math.abs(mount.speed) * Math.max(dt, 0) * 2 + 0.9;
  dt = reset ? 0 : clamp(dt, 0, 0.5);
  memory.now = now;
  memory.at = [mount.x, mount.z];
  const before = reset ? null : memory.was;
  memory.was = [mount.x, mount.y, mount.z];
  memory.anim = mount.anim;
  if (reset) {
    memory.legs = {};
    memory.hold = null;
    memory.beats = null;
    memory.rider = null;
    memory.life = mount.t || 0;
    memory.ground = null;
    memory.air = 0;
    memory.sink = 0;
    memory.kickT = 0;
    memory.wasKick = false;
  }
  memory.life += dt;
  memory.legs ||= {};
  if (posture === 'kick') {
    memory.kickT = memory.wasKick ? (memory.kickT || 0) + dt : 0;
    memory.wasKick = true;
  } else {
    memory.kickT = 0;
    memory.wasKick = false;
  }

  const moving = mount.anim === 'move';
  const gait = moving ? (mount.gait === 'stand' ? 'walk' : mount.gait) : null;
  const unweighted = posture === 'jump' || posture === 'swim' || posture === 'kick';
  const ctx = {
    mount, heightAt, dt, reset, posture, gait,
    life: memory.life,
    kickT: memory.kickT,
    stride: gait ? strideFor(gait, mount.speed) : 0,
    stand: gait ? standFor(gait, mount.speed) : 1,
    dir: mount.speed < 0 ? -1 : 1,
  };

  // Held shapes ease into one another. Flat out, the galloping body stretches: every doubling of
  // speed past a flat gallop lowers and lengthens the neck a little more, lays the ears back and
  // streams the tail, to a limit it reaches near a thousand metres a second, so it keeps
  // reading as faster without ever being bent out of shape.
  const stretch = posture === 'gallop' && Math.abs(mount.speed) > 21 ? clamp(Math.log2(Math.abs(mount.speed) / 21) / 5) : 0;
  const want = stretch ? { ...POSTURE.gallop, pitch: -0.04 * stretch - 0.01, n1: -0.28 - 0.12 * stretch, n2: -0.22 - 0.06 * stretch, n3: -0.05 + 0.06 * stretch, head: 0.27 + 0.18 * stretch, ears: -0.55 - 0.3 * stretch, tail: -0.62 - 0.14 * stretch } : POSTURE[posture];
  if (!memory.hold) memory.hold = { ...want };
  const rate = posture === 'graze' ? 2.2 : posture === 'read' ? 3.4 : posture === 'kick' ? 16 : posture === 'hurt' || posture === 'jump' ? 11 : 5.5;
  for (const key in want) memory.hold[key] += (want[key] - memory.hold[key]) * toward(rate, dt);
  const hold = memory.hold;
  // And the beats of the gaits cross-fade, so a change of pace never jerks the body.
  if (!memory.beats) memory.beats = { walk: 0, trot: 0, canter: 0, gallop: 0, ...(gait ? { [gait]: 1 } : {}) };
  const pulse = { bob: 0, pitch: 0, flex: 0, neck: 0, head: 0, roll: 0, drop: 0 };
  for (const key in memory.beats) {
    memory.beats[key] += ((key === gait ? 1 : 0) - memory.beats[key]) * toward(9, dt);
    const w = memory.beats[key];
    if (w < 0.001) continue;
    const b = beat(key, fract(mount.phase));
    for (const q in b) pulse[q] += b[q] * w;
    pulse.drop += STYLE[key].drop * w;
  }

  // Feet first: where each wants to be.
  memory.busy = false;
  const goals = {};
  for (const leg of LEGS) {
    const info = sk.legs[leg];
    const state = (memory.legs[leg] ||= {});
    const kind = unweighted ? 'loose' : gait || 'rest';
    const was = state.mode;
    if (unweighted) {
      state.mode = 'loose';
      goals[leg] = { loose: loose(ctx, info) };
    } else if (gait) {
      goals[leg] = striding(ctx, info, state);
    } else {
      goals[leg] = standing(ctx, info, state, memory);
    }
    // Setting off, changing pace or coming down from a leap moves where a hoof should be; it
    // goes there from where it was, as a quick step, instead of jumping. (Halting and leaping
    // have their own easing.)
    if (gait && before && state.last && state.kind && state.kind !== kind) {
      // A planted hoof stays with the ground; one in the air travels with the body.
      const from = state.down ? state.last : add(state.last, sub([mount.x, mount.y, mount.z], before));
      state.blend = { off: sub(from, goals[leg].sole), t: 0, T: state.kind === 'loose' ? 0.2 : 0.18 };
    }
    if (!gait || reset) state.blend = null;
    // A swing starts from where the hoof really is, so a step under way ends there; a new
    // footfall in the middle of one is stepped to afresh.
    else if (state.blend && state.kind === kind && was !== state.mode) {
      state.blend = state.mode === 'swing' ? null : { off: sub(add(state.last, state.down ? [0, 0, 0] : sub([mount.x, mount.y, mount.z], before)), goals[leg].sole), t: 0, T: 0.16 };
    }
    // So does the shape of the leg: its joints fold and unfold into the new pose.
    if (before && state.shape && state.kind && state.kind !== kind) state.fade = { from: state.shape, t: 0, T: 0.22 };
    if (reset) state.fade = null;
    if (state.fade) {
      state.fade.t += dt;
      if (state.fade.t >= state.fade.T) state.fade = null;
    }
    state.kind = kind;
    if (state.blend) {
      state.blend.t += dt;
      const u = clamp(state.blend.t / state.blend.T), w = 1 - quint(u), off = state.blend.off;
      const lift = Math.min(0.08, Math.hypot(off[0], off[2]) * 0.25) * Math.sin(Math.PI * u);
      const g = goals[leg];
      const sole = [g.sole[0] + off[0] * w, g.sole[1] + off[1] * w + lift, g.sole[2] + off[2] * w];
      // Coming down hard, a hoof may still be hanging below the ground it lands on.
      sole[1] = Math.max(sole[1], groundAt(ctx, sole[0], sole[2]));
      goals[leg] = { ...g, sole, planted: g.planted && w < 0.05 };
      if (u >= 1) state.blend = null;
    }
    state.down = !!goals[leg].planted;
  }
  if (!memory.busy) memory.stepping = 0;

  // The body rides on the ground under its feet, not under its middle.
  let under = mount.y, slope = 0;
  if (!unweighted) {
    const hs = LEGS.map((leg) => goals[leg].support ?? groundAt(ctx, goals[leg].sole[0], goals[leg].sole[2]));
    // Each girdle rides nearer the lower of its two feet; the body pitches between them.
    const girdle = (a, b) => (a + b) * 0.2 + Math.min(a, b) * 0.6;
    const hind = girdle(hs[0], hs[1]), fore = girdle(hs[2], hs[3]);
    under = hind + (fore - hind) * 0.52;
    under = mount.y + clamp(under - mount.y, -0.6, 0.35);
    slope = clamp(Math.atan2(fore - hind, 1.15), -0.45, 0.45);
  }
  if (!memory.ground || unweighted) memory.ground = { y: under, slope };
  // The body eases onto the ground under its feet, and the ground it must ease onto moves as
  // fast as the horse climbs: at a thousand metres a second a gentle hill rises faster than a
  // jump, so past a flat gallop the easing quickens in proportion or the legs fall short of it.
  memory.ground.y += (under - memory.ground.y) * toward(20 * Math.max(1, Math.abs(mount.speed) / 21), dt);
  memory.ground.slope += (slope - memory.ground.slope) * toward(15, dt);
  memory.ground.y = mount.y + clamp(memory.ground.y - mount.y, -0.6, 0.45);

  // Effort is what the running has cost: it builds while the horse gallops, faster the faster
  // it goes, and wears off over many seconds, so one pulled up from a long run stands blowing.
  const speed = Math.abs(mount.speed);
  memory.effort ??= 0;
  const hard = unweighted ? (posture === 'swim' ? 0.4 : memory.effort) : gait === 'gallop' ? 0.55 + 0.45 * clamp(Math.log2(speed / 21) / 3) : gait === 'canter' ? 0.2 : gait === 'trot' ? 0.06 : 0;
  if (Number.isFinite(hard)) memory.effort += (hard - memory.effort) * toward(hard > memory.effort ? 0.22 : 0.11, dt);
  memory.breath = (memory.breath || 0) + (1.5 + 3.5 * memory.effort) * dt;
  const breathe = Math.sin(memory.breath);
  const heave = 0.006 + 0.016 * memory.effort;
  const appear = mount.appear ?? 1;
  const leap = posture === 'jump' ? clamp(mount.vy / 7, -1, 1) * 0.30 * (1 - landing(ctx)) : 0;
  memory.air += (leap - memory.air) * toward(12, dt);
  if (reset) memory.air = leap;

  const windup = clamp(mount.windup || 0);
  const windCoil = smoothstep(0, 0.85, windup);
  const windLift = smoothstep(0.42, 1.0, windup);
  const kickU = posture === 'kick' ? clamp((memory.kickT || 0) / 0.45, 0, 1) : 0;
  const kickRear = posture === 'kick' ? Math.sin(Math.PI * smoothstep(0, 0.92, kickU)) ** 0.75 : 0;
  const kickStrike = posture === 'kick' ? Math.sin(Math.PI * smoothstep(0.12, 0.70, kickU)) : 0;

  const M = new Array(sk.bones.length);
  const axial = (sink) => {
    const brace = mount.gather || 0, extension = mount.spring || 0;
    const gather = pulse.flex * (memory.beats.gallop * (1 - 0.3 * stretch) + memory.beats.canter * 0.55 + memory.beats.trot) + brace * 0.65 + windCoil * 0.95 + kickRear * 0.85;
    const pitch = memory.ground.slope + hold.pitch + pulse.pitch + memory.air - brace * 0.08 + extension * 0.19 + windCoil * 0.09 + windLift * 0.06 + kickRear * 0.34 + kickStrike * 0.10;
    const dy = memory.ground.y - mount.y - hold.drop - pulse.drop + pulse.bob - sink - 0.10 * (1 - appear) - brace * 0.16 - windCoil * 0.14 + kickRear * 0.08;
    const body = compose(shift([0, dy, 0]), compose(about(ry(-mount.heading), [0, 0, 0]),
      compose(about(rz(-(mount.lean || 0) - pulse.roll), [0, 0.35, 0]), about(rx(pitch), [0, 1.25, 0]))));
    const yaw = -clamp((mount.turn || 0) * 0.075, -0.16, 0.16);
    const look = posture === 'rest' && windup < 0.01 ? 0.10 * Math.sin(memory.life * 0.37) * ease(0.2, 0.9, Math.sin(memory.life * 0.13)) : 0;
    const nod = posture === 'sing' ? 0.03 * Math.sin(memory.life * 9) : posture === 'hurt' ? 0.22 * Math.sin(mount.t * 17) * Math.exp(-mount.t * 2) : 0;
    const chew = posture === 'graze' ? 0.075 * Math.max(0, Math.sin(memory.life * 8.5)) : 0;
    const tug = posture === 'graze' ? 0.035 * Math.sin(memory.life * 2.1) : 0;
    const idle = posture === 'rest' || posture === 'graze' ? 1 : 0;
    const flick = (k) => idle * 0.45 * Math.max(0, Math.sin(memory.life * 0.9 + k * 2.4)) ** 24;
    const swish = idle * 0.35 * Math.sin(memory.life * 5.2) * Math.max(0, Math.sin(memory.life * 0.47)) ** 8;
    const windTremor = windLift * 0.012 * Math.sin(memory.life * 26);
    const turns = {
      pelvis: rx(0.085 * gather), 'spine.1': rx(-0.075 * gather), 'spine.2': rx(-0.058 * gather + heave * breathe),
      chest: rx(0.035 * gather - heave * breathe),
      'neck.1': mm(ry(yaw + look * 0.5), rx(hold.n1 + pulse.neck + nod * 0.5 + 0.004 * breathe + tug - brace * 0.16 + extension * 0.13 + windCoil * 0.24 - windLift * 0.05 + windTremor + kickStrike * 0.14)),
      'neck.2': mm(ry(yaw + look * 0.5), rx(hold.n2 + pulse.neck * 0.35 + windCoil * 0.14 + kickStrike * 0.08)),
      'neck.3': mm(ry(yaw * 0.8 + look * 0.5), rx(hold.n3 - windCoil * 0.16 - kickStrike * 0.10)),
      'neck.4': mm(ry(yaw * 0.6 + look * 0.4), rx(hold.n4 + nod * 0.4 - windCoil * 0.10 + windLift * 0.06)),
      head: mm(ry(look * 0.4), rx(hold.head + pulse.head + nod + windCoil * 0.10 + windLift * 0.12 + windTremor - kickStrike * 0.12)),
      jaw: rx(hold.jaw - chew - (posture === 'sing' ? 0.022 * Math.sin(memory.life * 13) : 0)),
      'ear.L': mm(rz(0.04 * hold.ears + flick(1) * 0.5), rx(hold.ears + flick(1) + windCoil * 0.28)),
      'ear.R': mm(rz(-0.04 * hold.ears - flick(2) * 0.5), rx(hold.ears + flick(2) - (posture === 'graze' ? 0.3 : 0) + windCoil * 0.28)),
      'tail.1': mm(ry(swish), rx(hold.tail + 0.07 * pulse.pitch - windCoil * 0.26 - kickRear * 0.18)),
      'tail.2': mm(ry(swish * 0.8), rx(hold.tail2 - windCoil * 0.10)),
    };
    sk.bones.forEach((b, i) => {
      if (/\.(LH|RH|LF|RF)$/.test(b.name) || (/^(mane\.|forelock\.|tail\.)/.test(b.name) && b.name !== 'tail.1' && b.name !== 'tail.2')) return;
      const local = turns[b.name] ? about(turns[b.name], b.head) : about([1, 0, 0, 0, 1, 0, 0, 0, 1], b.head);
      M[i] = compose(b.parent < 0 ? body : M[b.parent], local);
    });
    return body;
  };

  const origin = [mount.x, mount.y, mount.z];
  const fell = {};        // how far each hoof falls short of the place its gait asks for
  const solve = (body) => {
    let worst = 0;
    for (const leg of LEGS) {
      const info = sk.legs[leg], goal = goals[leg];
      let g;
      if (goal.loose) {
        const q = goal.loose;
        const sole = apply(body, [info.sole[0], info.sole[1] + q.u, info.sole[2] - q.f]);
        // Leaving the ground, a hoof goes from where it was to where the leap puts it.
        const state = memory.legs[leg];
        const from = state.last ? sub(state.last, before || origin) : sole;
        const k = reset || !state.last ? 1 : toward(16, dt);
        const at = [lerp(from[0], sole[0], k), lerp(from[1], sole[1], k), lerp(from[2], sole[2], k)];
        // Nor does a falling hoof ever go through the land.
        const floor = heightAt(origin[0] + at[0], origin[2] + at[2]);
        if (Number.isFinite(floor)) at[1] = Math.max(at[1], Math.max(floor, -1.3) - origin[1]);
        const forward = mv(body, [0, 0, -1]);
        const tilt = Math.atan2(forward[1], Math.hypot(forward[0], forward[2]));
        g = { sole: at, pastern: q.pastern + tilt, hoof: q.hoof + tilt, fold: q.fold, girdle: 0 };
      } else {
        g = { ...goal, sole: sub(goal.sole, origin) };
      }
      const state = memory.legs[leg];
      if (state.fade) {
        const k = quint(clamp(state.fade.t / state.fade.T)), from = state.fade.from;
        for (const key of ['pastern', 'hoof', 'fold']) g[key] = lerp(from[key], g[key], k);
      }
      state.shape = { pastern: g.pastern, hoof: g.hoof, fold: g.fold };
      const local = apply(inverse(M[info.parent]), g.sole);
      g.girdle = info.fore ? clamp((-local[2] + info.sole[2]) * 0.50, -0.36, 0.34) : 0;
      const short = solveLeg(info, M, g);
      fell[leg] = short;
      // A leg still changing shape is not asked to reach: the body must not drop for it.
      if (goal.planted && !state.fade) worst = Math.max(worst, short);
    }
    return worst;
  };

  let body = axial(memory.sink);
  let short = solve(body);
  // A planted hoof that cannot be reached brings the body down to it; never the hoof up. The
  // body gives way quickly but never all at once.
  for (let pass = 0; pass < (reset ? 2 : 1); pass++) {
    let sink = Math.max(0, memory.sink - dt * 0.35);
    if (short > 0.001) sink = Math.min(0.22, memory.sink + short * 1.7 + 0.004);
    if (!reset) sink = Math.min(sink, memory.sink + dt * 1.1);
    if (Math.abs(sink - memory.sink) < 1e-5) break;
    memory.sink = sink;
    body = axial(sink);
    short = solve(body);
  }

  strands(sk, M, ctx, memory);

  const matrices = memory.out && memory.out.length === sk.bones.length * 16 ? memory.out : (memory.out = new Float32Array(sk.bones.length * 16));
  M.forEach((m, i) => {
    const o = i * 16;
    matrices[o] = m[0]; matrices[o + 1] = m[3]; matrices[o + 2] = m[6]; matrices[o + 3] = 0;
    matrices[o + 4] = m[1]; matrices[o + 5] = m[4]; matrices[o + 6] = m[7]; matrices[o + 7] = 0;
    matrices[o + 8] = m[2]; matrices[o + 9] = m[5]; matrices[o + 10] = m[8]; matrices[o + 11] = 0;
    matrices[o + 12] = m[9]; matrices[o + 13] = m[10]; matrices[o + 14] = m[11]; matrices[o + 15] = 1;
  });
  const hooves = {};
  for (const leg of LEGS) {
    const info = sk.legs[leg];
    const sole = add(apply(M[info.ids[info.ids.length - 1]], info.sole), origin);
    hooves[leg] = sole;
    memory.legs[leg].last = sole;
  }

  // Saddle anchor and damped rider posture driven by mount.anim, windup, rear-kick and pace.
  const isRead = posture === 'read';
  const isSing = posture === 'sing';
  const isKick = posture === 'kick';
  const fireRun = clamp((speed - 19) / 35);
  const fastGallop = posture === 'gallop' || (moving && speed > 11);
  let braceWant = isRead ? 0.36
    : isSing ? -0.15
    : isKick ? 0.48 + 0.14 * kickRear
    : posture === 'jump' ? 0.40 + clamp((mount.vy || 0) / 8, -0.22, 0.25)
    : posture === 'swim' ? 0.58
    : posture === 'hurt' ? 0.28
    : posture === 'creep' ? 0.32
    : fastGallop ? 0.42 + 0.30 * fireRun + (mount.gather || 0) * 0.14
    : posture === 'canter' ? 0.25
    : posture === 'trot' ? 0.13
    : posture === 'walk' ? 0.06
    : posture === 'graze' ? 0.18 : 0.03;
  let headPitchWant = isRead ? 0.34
    : isSing ? -0.45
    : isKick ? -0.26
    : fastGallop ? -0.32 - 0.18 * fireRun
    : posture === 'jump' ? -0.22
    : posture === 'swim' ? -0.38 : 0.04;
  let armLiftWant = isSing ? 0.85 : isRead ? 0.52 : isKick ? 0.25 * kickRear : 0;
  if (windup > 0.001) {
    braceWant = lerp(braceWant, -0.16 * windCoil - 0.10 * windLift, windCoil);
    headPitchWant = lerp(headPitchWant, -0.36 * windCoil - 0.18 * windLift, windCoil);
    armLiftWant = Math.max(armLiftWant, 0.92 * windCoil);
  }
  const riderWant = {
    brace: braceWant,
    headPitch: headPitchWant,
    headYaw: isRead ? 0.16 + 0.14 * Math.sin(memory.life * 0.55)
      : isSing ? 0.06 * Math.sin(memory.life * 0.6)
      : windup > 0.001 ? 0
      : moving ? clamp((mount.turn || 0) * 0.14, -0.32, 0.32)
      : 0.22 * Math.sin(memory.life * 0.24) * Math.sin(memory.life * 0.13 + 0.8),
    sideLean: isRead ? 0.14 : clamp((mount.lean || 0) * 0.35, -0.26, 0.26),
    sing: isSing ? 0.72 + 0.28 * Math.sin(memory.life * 1.4) : 0,
    read: isRead ? 1 : 0,
    armLift: armLiftWant,
    windup: windCoil,
    legTuck: posture === 'jump' ? 0.18
      : isKick ? 0.16 * kickRear
      : fastGallop ? 0.08 + 0.05 * fireRun
      : posture === 'canter' ? 0.05 : 0,
  };
  if (!memory.rider || reset) memory.rider = { ...riderWant };
  else {
    const k = toward(isKick ? 14 : 7.5, dt);
    for (const key in riderWant) memory.rider[key] += (riderWant[key] - memory.rider[key]) * k;
  }
  const S = M[sk.at['spine.2']];
  const P = M[sk.at['pelvis']];
  const t1Idx = sk.at['tail.1'];
  const t2Idx = sk.at['tail.2'];
  const tailDock = t1Idx !== undefined && t2Idx !== undefined
    ? [apply(M[t1Idx], sk.bones[t1Idx].head), apply(M[t2Idx], sk.bones[t2Idx].tail)]
    : null;
  const saddle = {
    pos: apply(S, [0, 1.535, 0.02]),
    basis: S.slice(0, 9),
    croup: apply(P, [0, 1.61, 0.46]),
    croupStart: apply(P, [0, 1.29, 0.28]),
    croupEnd: apply(P, [0, 1.28, 0.68]),
    tailDock,
    rider: { ...memory.rider, bob: pulse.bob, speed, fireRun, life: memory.life, anim: mount.anim, kick: kickRear },
  };
  return { matrices, hooves, short: fell, saddle };
}
