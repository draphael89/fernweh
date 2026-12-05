// Hands: turning a wish (go there, dive at that, come down here) into the same commands a
// person's keys give. Nothing here knows any rule.
import { clamp } from '../core/math.js';
import { PACE } from '../sim/mount.js';

const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
export const bearing = (x, z, tx, tz) => Math.atan2(tx - x, -(tz - z));
export const idle = () => ({ x: 0, y: 0, flap: false, dive: false, rollLeft: false, rollRight: false, transform: false, jump: false, run: false, crouch: false, sing: false, lookX: 0, lookY: 0 });

// Proactive weave around solid obstacles (Wonders, Arches, Floating Isles, Sleeper) ahead of a flier.
export function avoidObstacles(s, cmd, obstacles) {
  if (!obstacles?.length) return cmd;
  const fx = Math.sin(s.yaw), fz = -Math.cos(s.yaw);
  const rx = Math.cos(s.yaw), rz = Math.sin(s.yaw);
  const horizon = Math.max(48, s.speed * 1.9);
  let worst = 0, steerX = 0, steerY = 0;
  for (const o of obstacles) {
    if (!o?.c) continue;
    const dx = o.c[0] - s.pos[0], dy = o.c[1] - s.pos[1], dz = o.c[2] - s.pos[2];
    const along = dx * fx + dz * fz;
    const rad = (o.r || 10) + 14;
    const radY = (o.ry || o.r || 10) + 12;
    if (along <= -rad * 0.3 || along > horizon + rad) continue;
    const across = dx * rx + dz * rz;
    if (Math.abs(across) >= rad || Math.abs(dy) >= radY) continue;
    const near = clamp(1 - Math.max(0, along - o.r) / horizon);
    const radial = clamp(1 - Math.abs(across) / rad);
    const urgency = near * (0.45 + 0.55 * radial);
    if (urgency > worst) {
      worst = urgency;
      // Steer away from whichever side the center sits on; if dead-center, bank toward current turn.
      const away = Math.abs(across) > 1.5 ? (across > 0 ? -1 : 1) : (s.roll >= 0 ? 1 : -1);
      steerX = away * urgency * 1.5;
      // If slightly above obstacle midline, lift gently over its crest; otherwise keep banking round.
      steerY = dy < radY * 0.25 ? urgency * 0.75 : -urgency * 0.2;
    }
  }
  if (worst > 0.05) {
    cmd.x = clamp(cmd.x + steerX, -1, 1);
    cmd.y = clamp(cmd.y + steerY, -1, 1);
    if (worst > 0.35) { cmd.dive = false; cmd.flap = true; }
  }
  return cmd;
}

// Fly toward a point at a height above the surface there.
export function flyTo(w, tx, tz, opts) {
  const s = w.flight.state, f = [Math.sin(s.yaw), -Math.cos(s.yaw)];
  const over = Math.max(w.land.surfaceAt(s.pos[0], s.pos[2]), w.land.surfaceAt(s.pos[0] + f[0] * 120, s.pos[2] + f[1] * 120), w.land.surfaceAt(s.pos[0] + f[0] * 280, s.pos[2] + f[1] * 280));
  return steerTo(s, over, tx, tz, opts);
}

// The same from numbers alone: a bird's state, and the highest surface it has to stay over.
export function steerTo(s, over, tx, tz, { agl = 80, sprint = false } = {}) {
  const cmd = idle();
  const off = turn(s.yaw, bearing(s.pos[0], s.pos[2], tx, tz));
  cmd.x = clamp(off * 1.6, -1, 1);
  const climb = clamp((over + agl - s.pos[1]) / 90, -0.6, 0.7);
  cmd.y = clamp((climb - s.pitch) * 2.4, -1, 1);
  cmd.flap = sprint || s.speed < 38 || climb > 0.25;
  return cmd;
}

// Point the nose at a moving thing and fall on it, folded. `lead` is how well it leads, and
// `above` how far over its feet to aim (nothing, for a thing in the air).
export function diveAt(w, t, { lead = 1, fold = true, sprint = false, above = 0.9 } = {}) {
  const s = w.flight.state, cmd = idle();
  const d = Math.hypot(t.x - s.pos[0], t.y - s.pos[1], t.z - s.pos[2]);
  const eta = d / Math.max(s.speed, 30);
  const x = t.x + (t.vx || 0) * eta * lead, z = t.z + (t.vz || 0) * eta * lead, y = t.y + above;
  const off = turn(s.yaw, bearing(s.pos[0], s.pos[2], x, z));
  cmd.x = clamp(off * 3.6 - s.roll * 0.5, -1, 1);
  const level = Math.hypot(x - s.pos[0], z - s.pos[2]);
  const want = Math.atan2(y - s.pos[1], Math.max(level, 2));
  // The fold pulls the nose down by itself; hold the line with the stick.
  cmd.y = clamp((want - s.pitch) * 3.4, -1, 1);
  if (Math.abs(cmd.y) <= 0.16) cmd.y = 0.17 * Math.sign(cmd.y || 1);
  cmd.dive = fold && want < -0.12;
  cmd.flap = sprint && !cmd.dive;
  return cmd;
}

export function canter(w, tx, tz, { run = false, stop = 1.6, creep = false } = {}) {
  // Whatever body is on the ground just now: horse, person or skin.
  const m = w.body(), cmd = idle();
  const d = Math.hypot(tx - m.x, tz - m.z);
  cmd.face = bearing(m.x, m.z, tx, tz);
  if (d > stop) {
    const off = Math.abs(turn(m.heading, cmd.face));
    cmd.y = off > 1.2 ? 0.5 : d < 7 ? 0.5 : 1;
    cmd.run = run && off < 0.8 && d > 12;
    cmd.crouch = creep;
    // A horse let run has no top speed (src/sim/mount.js). So the hands let it be while it could not
    // ease to a stop in the ground that is left, and ask for no more than a canter, or a gallop if urged.
    if (m.speed > Math.sqrt(10 * (d - stop)) + 1) cmd.y = 0, cmd.run = false;
    else if (m.speed > (cmd.run ? PACE.gallop : PACE.canter)) cmd.y = 0;
  }
  return cmd;
}
