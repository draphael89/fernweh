// The flock crosses the course where the last blow landed. All paths are in
// world space so you can outfly them, circle back, or dive under their shadows.
import { smoothstep, V, wrap } from '../core/math.js';

const ahead = (yaw, length, side = 0) => [
  Math.sin(yaw) * length + Math.cos(yaw) * side, 0,
  -Math.cos(yaw) * length + Math.sin(yaw) * side,
];
function path(run, along, side, height, ground, clearance) {
  const p = V.add(run.pos, ahead(run.yaw, along, side));
  p[1] = Math.max(p[1] + height, ground(p[0], p[2]) + clearance, clearance);
  return p;
}

// Called after the normal orbit has been advanced. Keep the actual sounding
// position, shadow, discovery and the point shown on the chart together.
export function reunion(run, mother, ground) {
  const t = run.time;
  if (t >= 45) return;
  const u = smoothstep(0, 4, t) * smoothstep(45, 21, t);
  const p = path(run, run.speed * t + 223 - 7 * t, 263 - 29 * t,
    40 + 14 * Math.cos(t * 0.55), ground, 82);
  mother.pos = V.lerp(mother.pos, p, u);
  mother.yaw += wrap(run.yaw - Math.atan2(29, run.speed - 7) - mother.yaw) * u;
  mother.pitch += (0.08 * Math.cos(t * 0.55 + 1.57) - mother.pitch) * u;
}

// Depth, lateral separation, height, scale. A procession in loose families,
// not a line of identical silhouettes.
const POD = [
  [690, -410, 115, 1.19], [630, -510, 104, 0.59],
  [1020, 287, 193, 0.92], [850, 412, 103, 1.22],
  [1390, -169, 240, 1.37], [1520, -330, 250, 0.82],
  [1720, 155, 155, 1.13], [1900, 330, 187, 0.56],
];

export function pod(mother, crossing, time, ground) {
  const school = [{ ...mother, phase: 0, size: 1, glow: 0.86 }];
  if (!crossing?.done.home) return school;
  const run = crossing.run;
  const offset = ahead(mother.yaw, -32 - Math.cos(time * 0.38) * 6, -30);
  offset[1] = -20 + Math.sin(time * 0.68) * 6;
  const calf = { pos: V.add(mother.pos, offset), yaw: mother.yaw, pitch: mother.pitch + Math.cos(time * 0.68) * 0.12, phase: 2.7, size: 0.46, glow: 1.8 };
  school.push(calf);
  for (const place of crossing.refuges || []) {
    const a = place.yaw + time * 0.052;
    const pos = V.add(place.pos, [Math.cos(a) * 324, (place.kind === 'isles' ? 145 : 295) + Math.sin(3 * a) * 35, Math.sin(a) * 324]);
    pos[1] = Math.max(pos[1], ground(pos[0], pos[2]) + 110);
    school.push({ pos, yaw: a - Math.PI, pitch: Math.cos(3 * a) * 0.14, phase: Math.abs(place.yaw), size: 0.85, glow: 1.45 });
  }
  if (!run) return school;

  const t = run.time;
  const join = smoothstep(2, 8, t);
  const p = path(run, run.speed * t + 120, -125 + 19 * t, 10 + 9 * Math.cos(t), ground, 42);
  calf.pos = V.lerp(p, calf.pos, join);
  calf.yaw += wrap(run.yaw + 0.64 - calf.yaw) * (1 - join);
  calf.size *= smoothstep(0, 1.5, t);
  for (const [i, [depth, across, lift, scale]] of POD.entries()) {
    const phase = i * 0.89 + 1;
    const side = Math.sign(across) * (26 + (i % 3) * 3);
    const pos = path(run, depth + t * 16, across - side * t,
      lift + 26 * Math.sin(0.28 * t + phase), ground, 70 * scale);
    const size = scale * smoothstep(0, 2.6, t - i * 0.36) * smoothstep(52, 37, t);
    if (size > 0.01) school.push({ pos, yaw: run.yaw - Math.atan2(side, 16), pitch: Math.cos(0.28 * t + phase) * 0.17, phase, size, glow: 1.2 });
  }
  return school;
}
