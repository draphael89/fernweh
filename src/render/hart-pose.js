// Rest heads and tails are in metres in engine space. Legs fold in opposite
// directions about the elbow and stifle. In stance the hoof moves backward
// by the distance the body covers, then arcs out over the next patch of turf.
import { Q, V, clamp, lerp, smoothstep, TAU } from '../core/math.js';

const up = [0, 1, 0], right = [1, 0, 0], back = [0, 0, 1];
const pitch = a => Q.axis(right, a);
const transform = ({ q, t }, p) => V.add(t, Q.rotate(q, p));
const direction = v => Math.atan2(-v[2], -v[1]);

function joint(bone, origin, q) {
  return { q, t: V.sub(origin, Q.rotate(q, bone.head)) };
}

function legPose(name, h, rig, yaw, body, ground, rotations, fall) {
  const front = name.startsWith('fore'), left = name.endsWith('.L');
  const hip = rig[name], knee = rig['bend.' + name], ankle = rig['cannon.' + name], toe = rig['hoof.' + name];
  const A = transform(body, hip.head);
  const angle = h.stride + (left ? 0 : Math.PI) + (front ? 0 : Math.PI);
  const run = smoothstep(0, 6, h.speed);
  const cycle = ((angle / TAU) % 1 + 1) % 1;
  const lift = clamp((cycle - 0.35) / 0.65);
  const stride = cycle < 0.35 ? 1 - 2 * cycle / 0.35 : 2 * smoothstep(0, 1, lift) - 1;
  const paw = front && left && h.phase === 'paw' ? Math.sin(Math.PI * clamp(h.time * 1.3)) : 0;
  const goal = [...toe.head];
  goal[2] -= 0.94 * stride * run + paw * 0.41;
  const g = Q.rotate(yaw, goal);
  const height = clamp(ground(h.pos[0] + g[0], h.pos[2] + g[2]) - h.pos[1], -0.54, 0.54);
  g[1] += height + run * 0.48 * Math.sin(Math.PI * lift) + (front ? h.rear * 1.03 + paw * 0.34 : 0);
  const cannon = (front ? -0.16 : 0.31) * run * Math.sin(angle) - (front ? 0.97 * h.rear : 0);
  const foot = Q.mul(yaw, pitch(cannon));
  const C = V.sub(g, Q.rotate(foot, V.sub(toe.head, ankle.head)));
  const delta = Q.rotate(Q.axis(up, h.yaw), V.sub(C, A));
  const a = V.sub(hip.tail, hip.head), b = V.sub(knee.tail, knee.head);
  const l = V.len(a), r = V.len(b), d = clamp(Math.hypot(delta[1], delta[2]), Math.abs(l - r) + 0.001, l + r - 0.001);
  const side = front ? -1 : 1;
  const bearing = direction(delta);
  const alpha = bearing + side * Math.acos(clamp((l * l + d * d - r * r) / (2 * l * d), -1, 1));
  const beta = bearing - side * Math.acos(clamp((r * r + d * d - l * l) / (2 * r * d), -1, 1));
  const set = (bone, tilt, folded) => { rotations[bone.name] = Q.mul(yaw, pitch(lerp(tilt, folded, fall))); };
  set(hip, alpha - direction(a), side * 1.00);
  set(knee, beta - direction(b), -side * 1.02);
  set(ankle, cannon, side * 1.18);
  set(toe, 0.38 * Math.sin(angle) * run, side * 0.88);
}

export function poseHart(h, ground, bones, out) {
  const t = h.age;
  const fall = h.phase === 'fall' ? smoothstep(0.06, 1.12, h.time)
    : h.phase === 'ash' ? 1 : h.phase === 'free' ? smoothstep(1.16, .18, h.time) : 0;
  const move = smoothstep(0, 6, h.speed);
  const stride = move * Math.cos(h.stride * 2);
  const wobble = Math.sin(t * 2.76) * 0.026;
  const recoil = h.flash * h.flash;
  const yaw = Q.axis(up, -h.yaw);
  const f = Q.rotate(yaw, [0, 0, -1]);
  const y = d => ground(h.pos[0] + f[0] * d, h.pos[2] + f[2] * d);
  const grade = clamp((y(1) - y(-1)) * 0.44, -0.31, 0.31);
  const tilt = grade + 0.44 * h.rear - 0.092 * h.bow + 0.055 * recoil;
  const pelvis = Q.euler(h.yaw, tilt, -0.04 * stride + fall * 0.27);
  const root = [...bones[0].head];
  root[1] += wobble + stride * 0.066 - 0.105 * h.bow + 0.294 * h.rear - 1.12 * fall;
  const body = joint(bones[0], V.mad(root, f, -0.154 * recoil), pelvis);
  const rig = Object.fromEntries(bones.map(b => [b.name, b]));
  const rotation = {};
  for (const k of ['fore.L', 'fore.R', 'hind.L', 'hind.R']) legPose(k, h, rig, yaw, body, ground, rotation, fall);
  const shudder = Math.sin(t * 34) * h.red * 0.031;
  const local = {
    neck: Q.euler(0.065 * Math.sin(t * 1.9), 0.081 * stride - 0.53 * h.bow - 0.33 * fall + recoil * 0.18, shudder),
    head: Q.euler(0.12 * Math.sin(t * 1.55) * (1 - h.red), -h.bow * 0.155 - h.rear * 0.14 - fall * 0.38 - 0.05 * stride + wobble, recoil * 0.28),
    jaw: pitch(-0.08 + wobble - h.red * (0.42 + shudder) - h.exposed * 0.16),
    tail: Q.euler(0.29 * Math.sin(t * 3.2), -0.2 * move - wobble, 0),
    eclipse: Q.axis(back, t * 0.29 + 0.36 * h.red),
  };
  for (const side of ['.L', '.R']) {
    const sign = side === '.L' ? -1 : 1;
    local['ear' + side] = Q.euler((h.red * 0.45 - 0.17 * Math.sin(t * 4.5 + sign)) * sign, 0, sign * (h.exposed + fall) * 0.45);
    local['crown' + side] = Q.euler(0, 0.045 * Math.sin(t * 3.7), sign * h.exposed * 0.115);
  }
  const matrices = [body];
  for (let i = 0; i < bones.length; i++) {
    const b = bones[i], parent = matrices[b.parent];
    if (i > 0) {
      const q = rotation[b.name] || (local[b.name] ? Q.mul(parent.q, local[b.name]) : parent.q);
      matrices.push(joint(b, transform(parent, b.head), q));
    }
    const { q, t: offset } = matrices[i];
    out.set([...Q.rotate(q, right), 0, ...Q.rotate(q, up), 0, ...Q.rotate(q, back), 0, ...offset, 1], i * 16);
    if (b === rig.eclipse && (h.phase === 'free' || h.phase === 'ash')) {
      // Draw the black sun into itself, leaving the antlers intact.
      const w = smoothstep(.06, .66, h.time);
      for (let j = 0; j < 12; j++) out[i * 16 + j] *= 1 - w;
      const shift = Q.rotate(q, b.head);
      for (let j = 0; j < 3; j++) out[i * 16 + 12 + j] += shift[j] * w;
    }
  }
  return transform(matrices[bones.indexOf(rig.eclipse)], rig.eclipse.head);
}
