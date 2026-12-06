// Only the middle animal opens its lids. The two flanking animals face the
// swimmer from the start; the travelling light changes what can be seen of them.
import { clamp, smoothstep, V } from '../core/math.js';

const LIGHT_ARRIVAL = [.12, 1.72, 2.18];
export const CHOIR_NOTES = [.50, 2.09, 2.57];
export const REEF_BREATH_SECONDS = 9.6;

// Remember the side the swimmer approached from. Looking over a shoulder and
// physically turning around both work, even on a vertical pass through a pod.
export function lookBackAtChoir(clock, offset, dt, time, watching, ready) {
  if (!clock.arrival || clock.breathAt != null) return false;
  const side = V.dot(offset, clock.arrival);
  if (side > -20 || !watching || !ready) {
    clock.lookBack = 0;
    return false;
  }
  clock.lookBack = (clock.lookBack || 0) + dt;
  if (clock.lookBack < .30) return false;
  clock.breathAt = time;
  return true;
}

export function reefPose(site, clock, time) {
  const waveAge = clock?.breathAt == null ? -1 : time-clock.breathAt;
  const phase = waveAge < 0 ? -1 : clamp(waveAge/REEF_BREATH_SECONDS, 0, 1);
  return { id: site.id, center: [site.x, site.y, site.z], yaw: 0, phase, waveAge, witnessed: phase >= 0,
    breath: smoothstep(0, .43, phase) * (1 - smoothstep(.46, 1, phase)) };
}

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
