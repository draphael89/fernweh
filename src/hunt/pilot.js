// @ts-check
// Hands: turning a wish (go there, dive at that, come down here) into the same commands a
// person's keys give. Nothing here knows any rule.
import { bearingTo as bearing, clamp, wrap } from '../core/math.js';
import { PACE } from '../sim/mount.js';

/** @param {number} a @param {number} b */
const turn = (a, b) => wrap(b - a);
export { bearing };
// The duel pilots fly their authored approach and pull-out speeds.
export const idle = () => ({ allowSlingshot: false, x: 0, y: 0, flap: false, dive: false, rollLeft: false, rollRight: false, transform: false, jump: false, run: false, crouch: false, sing: false, lookX: 0, lookY: 0, face: /** @type {number | undefined} */ (undefined) });

// Fly toward a point at a height above the surface there.
/** @param {any} w @param {number} tx @param {number} tz @param {{ agl?: number, sprint?: boolean }} [opts] */
export function flyTo(w, tx, tz, opts) {
  const s = w.flight.state, f = [Math.sin(s.yaw), -Math.cos(s.yaw)];
  const over = Math.max(w.land.surfaceAt(s.pos[0], s.pos[2]), w.land.surfaceAt(s.pos[0] + f[0] * 120, s.pos[2] + f[1] * 120), w.land.surfaceAt(s.pos[0] + f[0] * 280, s.pos[2] + f[1] * 280));
  return steerTo(s, over, tx, tz, opts);
}

// The same from numbers alone: a bird's state, and the highest surface it has to stay over.
/** @param {any} s @param {number} over @param {number} tx @param {number} tz @param {{ agl?: number, sprint?: boolean }} [opts] */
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
/** @param {any} w @param {any} t @param {{ lead?: number, fold?: boolean, sprint?: boolean, above?: number }} [opts] */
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

/** @param {any} w @param {number} tx @param {number} tz @param {{ run?: boolean, stop?: number, creep?: boolean }} [opts] */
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
    if (m.speed > Math.sqrt(10 * (d - stop)) + 1) { cmd.y = 0; cmd.run = false; }
    else if (m.speed > (cmd.run ? PACE.gallop : PACE.canter)) cmd.y = 0;
  }
  return cmd;
}
