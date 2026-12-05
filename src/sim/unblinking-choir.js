// Only the middle animal opens its lids. The two flanking animals face the
// swimmer from the start; the travelling light changes what can be seen of them.
import { clamp, smoothstep } from '../core/math.js';

const LIGHT_ARRIVAL = [.12, 1.72, 2.18];
export const CHOIR_NOTES = [.50, 2.09, 2.57];

export function choirPose(id, role, age) {
  const choirBloom = smoothstep(.12, 1.5, age);
  const arrival = LIGHT_ARRIVAL[role];
  const choirReveal = role === 0 ? choirBloom : smoothstep(arrival, arrival + 1.45, age);
  return { choirId: id, choirRole: role, choirBloom, choirReveal, shut: role === 0 ? 1 - choirBloom : 0 };
}

export function approachChoir(clock, dt, time, observed) {
  if (clock.openedAt === null) {
    clock.attention = clamp(clock.attention + (observed ? dt : -2 * dt), 0, .35);
    if (clock.attention >= .32) clock.openedAt = time;
  }
  return clock.openedAt === null ? -1 : time - clock.openedAt;
}

// The pupil compensates for the mantle's slower turn. The two watchers use
// these slopes even in the dark, so illumination never changes their aim.
export function choirEyeAim(delta, yaw, pitch) {
  const [dx, dy, dz] = delta;
  const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const axial = s * dx + c * dz;
  const front = Math.max(.01, sp * dy + cp * axial);
  return [clamp((c * dx - s * dz) / front, -.70, .70), clamp((cp * dy - sp * axial) / front, -.53, .53)];
}
