// The eye that follows: it lags in turns, leans a little, and widens with speed. It never
// snaps: the ground and standing things move it on springs, and the view only turns so fast.
// With `calm` set it neither shakes nor lurches.
import { V, Q, damp, smoothstep, clamp } from '../core/math.js';
import { noise3 } from '../core/rng.js';
import { forwardOf } from './flight.js';
import { seaObstacleAt } from '../world/sea-sites.js';

export const CAMERA_MODES = ['chase', 'eyes', 'wide'];

const TURN = 5.5;             // the fastest the view turns, rad/s (315°/s, shake comes on top)
const CALM_ZOOM = 0.004;      // the most a calm view widens or narrows in a tick, radians

// In a fight the view leans toward the other wizard, so that both are in the picture. Angles are
// radians across and up the picture as the bird's own view has it, and rates are per second.
const LEAN = 0.3;             // the most it ever leans (17°)
const LEAN_RATE = 0.5;        // the fastest the lean changes
const LEAN_EASY = 0.8;        // the share of LEAN it uses until the other stoops
const LEAN_CALM = 0.6;        // a calm view leans this share of what another would, at this share of the pace
const LEAN_IN = 4;            // how briskly it leans in, quicker while the other stoops,
const LEAN_STOOP = 6;
const LEAN_OUT = 6;           // and how briskly it gives the view back: a tenth is left after 0.65 s
const KEEP = [0.3, 0.16];     // how far off the middle the other may sit, across and up, before the view leans at all,
const KEEP_STOOP = [0.16, 0.08];  // and while it stoops, when the dive ought to be well inside the picture
const KEEP_SOFT = 0.1;        // the lean comes on over this much past KEEP, not at a line
const REACH = [1.05, 1.45];   // off the view's middle: past the first no lean could show it, by the second it is behind you
const BIRD_SIDE = 0.66;       // how far across your bird may be pushed, in half-heights of the frame: the middle half of any frame 4:3 or wider
const TOO_NEAR = [12, 40];    // metres: closer than this it crosses the picture faster than a view should follow,
const TOO_FAR = [450, 650];   // and beyond this the mark on the screen says more than a dot would
const STEEP = [0.6, 0.85];    // the sine of the view's own pitch: looking this far up or down, it leaves the lean out
const AWAY = [0.05, 0.2];     // how far the bird's heading has run ahead of the view, turning from the other, as the lean lets go
const BY_HAND = [0.01, 0.1];  // how far a hand has turned the eye (c.look) as the lean lets go
const HEADROOM = 3;           // metres the eye keeps over the ground before it will sink at all to look up
const CROWDED = [0.4, 1.2];   // lengths of the eye's arm from a standing thing: at the first it does not lean, at the second freely

// A critically damped spring: no overshoot, and no step in how fast it moves.
function spring(s, to, rate, dt) {
  const off = s.x - to, k = (s.v + rate * off) * dt, e = Math.exp(-rate * dt);
  s.x = to + (off + k) * e;
  s.v = (s.v - rate * k) * e;
}

export function createCamera(land) {
  const c = {
    mode: 'chase', calm: false,
    pos: [0, 0, 0], right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1],
    fov: 1.05, yaw: 0, pitch: 0, roll: 0, dist: 15, time: 0, ready: false,
    look: [0, 0], orbit: 0,
    prevPos: [0, 0, 0],
    // The lean toward another wizard (see frame, below). `framing` off, there is none: the judge's
    // switch (tools/fight-camera.mjs). `looking` is for whoever holds a look control to set while it
    // is held: the lean gives the view back. `lean` is how far it leans now, across and up, to be read.
    framing: true, looking: false, lean: [0, 0],
  };

  const rise = { x: 0, v: 0 };      // metres the ground lifts the eye
  const reach = { x: 1, v: 0 };     // how far out along its arm the eye is, past standing things
  let subject = null;               // where the one being watched is
  let held = null;                  // the last view without shake
  let cut = true;                   // a change of scene, not a movement
  let was = null;                   // last fov

  function level(forward, up) {
    const right = V.norm(V.cross(forward, up));
    return { forward, right, up: V.cross(right, forward) };
  }

  // Right and up for a view along `f`: level, but for `roll`.
  function banked(f, roll) {
    const r = V.norm(V.cross(f, [0, 1, 0]));
    const u = V.cross(r, f);
    const cs = Math.cos(roll), sn = Math.sin(roll);
    return [V.sub(V.scale(r, cs), V.scale(u, sn)), V.add(V.scale(u, cs), V.scale(r, sn))];
  }

  function aim(from, to, roll) {
    const f = V.norm(V.sub(to, from));
    const [r, u] = banked(f, roll);
    Object.assign(c, { forward: f, right: r, up: u });
  }

  let prev = null;
  const snap = () => ({ pos: [...c.pos], forward: [...c.forward], up: [...c.up], fov: c.fov });

  // The view between the last two ticks.
  function sample(alpha) {
    const a = prev || snap();
    const forward = V.norm(V.lerp(a.forward, c.forward, alpha));
    const right = V.norm(V.cross(forward, V.lerp(a.up, c.up, alpha)));
    return {
      pos: V.lerp(a.pos, c.pos, alpha), forward, right, up: V.cross(right, forward),
      fov: a.fov + (c.fov - a.fov) * alpha, mode: walking && c.mode === 'eyes' ? 'foot' : c.mode,
    };
  }

  let walking = false, underwater = false;
  let mix = null;     // easing from one way of seeing to another

  function ease(dt) {
    if (!mix) return;
    mix.t += dt;
    const k = smoothstep(0, mix.seconds, mix.t);
    if (k >= 1) { mix = null; return; }
    const from = mix.from;
    // The old view travels along with the one it watched, so nothing stops dead.
    mix.rel ||= V.sub(from.pos, subject);
    c.pos = V.lerp(V.add(subject, mix.rel), c.pos, k);
    Object.assign(c, level(V.norm(V.lerp(from.forward, c.forward, k)), V.lerp(from.up, c.up, k)), { fov: from.fov + (c.fov - from.fov) * k });
  }

  // Last of all: however it was asked for, the view comes round no faster than TURN.
  function steady(dt) {
    if (!cut && held) {
      const angle = Math.acos(clamp(V.dot(held.forward, c.forward), -1, 1));
      const most = TURN * dt;
      if (angle > most) {
        // Round the great circle from where it was; straight back needs a side to go by.
        let across = V.sub(c.forward, V.scale(held.forward, V.dot(held.forward, c.forward)));
        if (V.len(across) < 1e-4) across = held.right;
        across = V.norm(across);
        const forward = V.norm(V.add(V.scale(held.forward, Math.cos(most)), V.scale(across, Math.sin(most))));
        Object.assign(c, level(forward, V.lerp(held.up, c.up, most / angle)));
      }
      if (c.calm && was !== null) c.fov = was + clamp(c.fov - was, -CALM_ZOOM, CALM_ZOOM);
    }
    held = { forward: [...c.forward], right: [...c.right], up: [...c.up] };
    was = c.fov;
    cut = false;
  }

  // Shake is laid over the steadied view, and does not stay in it.
  function buffet(amount, rate, seed) {
    if (c.calm || amount < 0.00005) return;
    const t = c.time * rate;
    const forward = V.norm(V.add(c.forward, V.add(V.scale(c.right, noise3(t, 0, 0, seed) * amount), V.scale(c.up, noise3(0, t, 0, seed + 1) * amount))));
    Object.assign(c, level(forward, c.up));
  }

  // Brought back from the shake before the next tick reasons about where it was looking.
  function unshaken() {
    if (held) Object.assign(c, { forward: held.forward, right: held.right, up: held.up });
  }

  function update(dt, pose, bird, opts) {
    walking = underwater = false;
    const before = c.ready ? snap() : null;
    unshaken();
    subject = [...pose.pos];
    const air = move(dt, pose, bird, opts);
    ease(dt);
    leaveWater(before);
    steady(dt);
    // Air buffets the view at speed and near the ground. (Knocks are shaken by the juice.)
    buffet(air, 17, 3);
    prev = before || snap();
  }

  // The eye at the end of its arm from `from`: kept out of standing things, and lifted so
  // that the ground neither swallows it nor comes between. Both ease; neither jumps.
  function place(dt, from, eye, solids, clearance) {
    const arm = V.sub(eye, from);
    const out = armLength(solids, from, eye);
    let need = 0;
    for (const f of [0.3, 0.5, 0.7, 0.85, 1]) {
      const p = V.mad(from, arm, f * out);
      const room = f === 1 ? clearance : clearance * 0.4;
      need = Math.max(need, (land.surfaceAt(p[0], p[2]) + room - p[1]) / Math.max(f, 0.5));
    }
    if (cut) {
      Object.assign(rise, { x: need, v: 0 });
      Object.assign(reach, { x: out, v: 0 });
    } else {
      spring(rise, need, need > rise.x ? 14 : 3.5, dt);
      spring(reach, out, out < reach.x ? 14 : 3, dt);
    }
    const at = V.mad(from, arm, reach.x);
    at[1] += rise.x;
    // Should the springs ever be too slow, it rides the ground itself.
    at[1] = Math.max(at[1], land.surfaceAt(at[0], at[2]) + 0.3);
    return at;
  }

  // How much of the arm is free of the standing wonders, if its end lies inside one.
  function armLength(solids, from, eye) {
    let free = 1;
    for (const o of solids || []) {
      const squash = o.r / (o.ry || o.r), r = o.r + 0.5;
      const P = [from[0] - o.c[0], (from[1] - o.c[1]) * squash, from[2] - o.c[2]];
      const D = [eye[0] - from[0], (eye[1] - from[1]) * squash, eye[2] - from[2]];
      if (Math.hypot(P[0] + D[0], P[1] + D[1], P[2] + D[2]) >= r) continue;
      const a = V.dot(D, D), b = 2 * V.dot(P, D), disc = b * b - 4 * a * (V.dot(P, P) - r * r);
      const entry = a > 1e-6 && disc > 0 ? (-b - Math.sqrt(disc)) / (2 * a) : 0;
      free = Math.min(free, clamp(entry - 0.03, 0.12, 1));
    }
    return free;
  }

  // ---- the other wizard in the picture
  // In a fight the bird's view leans toward the other wizard, a little, and gives way to you. It is
  // laid over the view once that is settled and nothing above reads it, so with the lean at nothing
  // the view is the bird's own to the last digit.
  // It turns about the eye, never about the bird, and the eye rises or sinks straight up and down
  // so that your bird stays exactly as high in the picture as it was: your bird sits near the
  // bottom of the middle half, and a view that only tipped up would push it out. The eye never
  // moves sideways. Whatever asks where the eye stands over the land (the ground read back about
  // it, the standing things near it) is therefore asked nothing new, and a fight goes the same way
  // with the lean or without.
  const across = { x: 0, v: 0 }, upward = { x: 0, v: 0 };

  function unlean() {
    across.x = across.v = upward.x = upward.v = 0;
    c.lean[0] = c.lean[1] = 0;
  }

  // How far past `keep` an angle is, coming on gently.
  const past = (v, keep) => {
    const o = Math.abs(v) - keep;
    return o <= 0 ? 0 : Math.sign(v) * (o < KEEP_SOFT ? (o * o) / (2 * KEEP_SOFT) : o - KEEP_SOFT / 2);
  };

  // How far the view would lean for the other wizard, across and up. It is measured in the bird's
  // own view, so the lean cannot chase itself. Left inside KEEP of the middle, the other is where
  // it should be and nothing leans. Everything that takes the lean away takes it away by degrees.
  function leanFor(foe, pose, turn, solids) {
    const d = V.sub(foe.pos, c.pos), far = V.len(d) || 1, arm = V.dist(pose.pos, c.pos);
    const x = V.dot(d, c.right), y = V.dot(d, c.up), z = V.dot(d, c.forward);
    const stoop = foe.phase === 'stoop', keep = stoop ? KEEP_STOOP : KEEP;
    const side = Math.atan2(x, z);
    let a = past(side, keep[0]), e = past(Math.atan2(y, Math.hypot(x, z)), keep[1]);
    // To look up the eye must sink, and it will not sink into the ground.
    if (e > 0) e = Math.min(e, (Math.max(0, c.pos[1] - land.surfaceAt(c.pos[0], c.pos[2]) - HEADROOM) * 0.5) / arm);
    let k = Math.min(1, (LEAN * (stoop ? 1 : LEAN_EASY)) / (Math.hypot(a, e) || 1)) * (c.calm ? LEAN_CALM : 1);
    // Not for one behind you (the mark on the screen is for that), nor one too near or too far.
    k *= 1 - smoothstep(REACH[0], REACH[1], Math.acos(clamp(z / far, -1, 1)));
    k *= smoothstep(TOO_NEAR[0], TOO_NEAR[1], far) * (1 - smoothstep(TOO_FAR[0], TOO_FAR[1], far));
    k *= 1 - smoothstep(STEEP[0], STEEP[1], Math.abs(c.forward[1]));
    // Close by a standing thing the eye keeps to the place that was found for it. (They are listed
    // by where they stand, however far below: what counts is how near the eye they come.)
    let gap = Infinity;
    for (const o of solids || []) {
      const squash = o.r / (o.ry || o.r);
      gap = Math.min(gap, (Math.hypot(c.pos[0] - o.c[0], (c.pos[1] - o.c[1]) * squash, c.pos[2] - o.c[2]) - o.r) / Math.max(1, squash));
    }
    k *= smoothstep(CROWDED[0], CROWDED[1], gap / arm);
    // You turn away from it: the bird's heading runs ahead of the view on the side it is not.
    k *= 1 - smoothstep(AWAY[0], AWAY[1], -turn * clamp(side / 0.2, -1, 1));
    // A hand on the view has it.
    k *= c.looking ? 0 : 1 - smoothstep(BY_HAND[0], BY_HAND[1], Math.hypot(c.look[0], c.look[1]));
    return [a * k, e * k];
  }

  // Leans the bird's settled view. `turn` is how far the bird's heading is ahead of the view's.
  function frame(dt, pose, foe, turn, solids) {
    const to = foe && c.framing ? leanFor(foe, pose, turn, solids) : [0, 0];
    const idle = !across.x && !across.v && !upward.x && !upward.v;
    if (!c.framing || (idle && !to[0] && !to[1])) return unlean();

    // Each way on a spring, so the lean starts and stops without a step, and never faster than LEAN_RATE.
    const was = [across.x, upward.x];
    const giving = Math.hypot(to[0], to[1]) < Math.hypot(was[0], was[1]);
    const rate = giving ? LEAN_OUT : (foe?.phase === 'stoop' ? LEAN_STOOP : LEAN_IN) * (c.calm ? LEAN_CALM : 1);
    spring(across, to[0], rate, dt);
    spring(upward, to[1], rate, dt);
    const step = [across.x - was[0], upward.x - was[1]], most = LEAN_RATE * (c.calm ? LEAN_CALM : 1) * dt;
    const over = Math.hypot(step[0], step[1]) / most;
    if (over > 1) {
      Object.assign(across, { x: was[0] + step[0] / over, v: step[0] / over / dt });
      Object.assign(upward, { x: was[1] + step[1] / over, v: step[1] / over / dt });
    }
    // A spring never quite arrives: this close to nothing, it is nothing.
    if (!to[0] && !to[1] && Math.hypot(across.x, upward.x) < 1e-4 && Math.hypot(across.v, upward.v) < 1e-3) return unlean();

    const eye = c.pos, f0 = c.forward, r0 = c.right, u0 = c.up;
    const d = V.sub(pose.pos, eye), arm = V.len(d);
    // Where your bird sits in the bird's own picture: how high, and how far across.
    const high = V.dot(d, u0) / V.dot(d, f0), side = V.dot(d, r0) / V.dot(d, f0);
    // How far the eye may sink or rise: not into the ground, and not far for a little lean.
    const lo = -0.5 * arm, hi = Math.min(0.5 * arm, Math.max(0, eye[1] - land.surfaceAt(eye[0], eye[2]) - 1));
    // And how far across the lean may push your bird, if it was not further already.
    const wide = Math.max(Math.abs(side), BIRD_SIDE * Math.tan(c.fov / 2));
    let k = 1, f, r, u, sink;
    for (let i = 0; k > 0; i++) {
      const a = across.x * k, e = upward.x * k, ce = Math.cos(e);
      f = V.norm(V.add(V.add(V.scale(f0, ce * Math.cos(a)), V.scale(r0, ce * Math.sin(a))), V.scale(u0, Math.sin(e))));
      [r, u] = banked(f, c.roll);
      // With the eye `sink` lower, your bird is as high in the leaned picture as in the bird's own.
      const den = u[1] - high * f[1];
      sink = den > 1e-3 ? (high * V.dot(d, f) - V.dot(d, u)) / den : Infinity;
      const pushed = (V.dot(d, r) + sink * r[1]) / (V.dot(d, f) + sink * f[1]);
      // No room for that: less lean, by as much as there is less room, so that it is pressed out
      // by degrees as the room goes. Failing that, none.
      let fit = 1;
      if (sink > hi || sink < lo) fit = (sink > hi ? hi : lo) / sink;
      if (Math.abs(pushed) > wide) fit = Math.min(fit, (Math.sign(pushed) * wide - side) / (pushed - side));
      if (fit === 1) break;
      k = i < 8 && fit > 0 ? k * fit * 0.999 : 0;
    }
    c.lean[0] = across.x * k;
    c.lean[1] = upward.x * k;
    if (!k) return;
    c.pos = [eye[0], eye[1] - sink, eye[2]];
    Object.assign(c, { forward: f, right: r, up: u });
  }

  // With the horse: behind and a little above, drawing back and opening up as it runs; or
  // from the saddle between its ears. Near something worth reading, it steps aside.
  let aside = 0;
  function follow(dt, who, { yaw, pitch }, { focus = null, solids = null } = {}) {
    walking = true;
    underwater = false;
    unlean();
    const before = c.ready ? snap() : null;
    unshaken();
    c.time += dt;
    c.ready = true;
    c.yaw = yaw;
    c.pitch = pitch;
    c.roll = damp(c.roll, (who.lean || 0) * 0.24, 5, dt);
    const quick = smoothstep(3, 17, Math.abs(who.speed));
    // Past a flat gallop the pace has no top, so the eye answers its doublings: each one opens
    // the view a little further, toward a limit it never reaches, and comes in a little closer
    // behind so the wider view does not shrink the horse away.
    const more = (1 - Math.exp(-0.45 * Math.log2(Math.max(1, Math.abs(who.speed) / 21)))) * (c.calm ? 0.4 : 1);
    const beat = who.gait === 'trot' ? 2 : 1;
    const bounce = c.calm ? 0 : { walk: 0.018, trot: 0.045, canter: 0.085, gallop: 0.07 }[who.gait] || 0;
    const bob = who.anim === 'move' ? Math.sin(who.phase * Math.PI * 2 * beat) * bounce : 0;
    const swim = who.anim === 'swim';
    const head = [who.x, Math.max(who.y + 2.05, swim ? 0.75 : -1e9) + bob, who.z];
    subject = head;
    const dir = forwardOf(yaw, pitch);
    const right = [Math.cos(yaw), 0, Math.sin(yaw)];
    const near = focus ? 1 - smoothstep(4, 10, Math.hypot(focus.x - who.x, focus.z - who.z)) : 0;
    aside = damp(aside, near, 3, dt);
    if (c.mode === 'eyes') {
      const saddle = V.add(head, [Math.sin(who.heading) * 0.25, 0.38, -Math.cos(who.heading) * 0.25]);
      c.pos = saddle;
      aim(saddle, V.add(saddle, dir), c.roll);
      c.fov = damp(c.fov, 1.08 + quick * 0.2 + more * 0.34, 4, dt);
    } else {
      const wide = c.mode === 'wide';
      const far = wide ? 15 : 4.9;
      c.dist = damp(c.dist > 22 ? far : c.dist, far + quick * (wide ? 2.1 : 1.55) - more * 1.5 + aside * 0.7, 3.2, dt);
      // Keep an angle on the neck, barrel and far legs at every gait. The line the
      // horse is running along remains in view to its right.
      const shoulder = wide ? 0 : 2.05 + quick * 0.60 + aside * 0.65;
      const anchor = V.add(head, V.scale(right, shoulder));
      // Never under the grass.
      const eye = place(dt, head, V.add(V.mad(anchor, dir, -c.dist), [0, 0.28 + (c.mode === 'wide' ? 2 : 0) - quick * 0.22 - more * 0.3, 0]), solids, 0.6);
      c.pos = eye;
      let at = V.add(V.mad(V.mad(head, right, shoulder * 0.28), dir, wide ? 12 : 7), [0, 0.1 - quick * 0.5, 0]);
      if (aside > 0.01 && focus) at = V.lerp(at, [focus.x, (focus.y ?? who.y) + 1.5, focus.z], aside * 0.34);
      aim(eye, at, c.roll);
      c.fov = damp(c.fov, 0.98 + quick * 0.27 + more * 0.36, 3.2, dt);
    }
    ease(dt);
    leaveWater(before);
    steady(dt);
    // Hooves jar the view at a gallop.
    const jolt = quick * quick * (who.anim === 'move' ? 0.0026 + more * 0.0022 : 0);
    if (!c.calm && jolt > 0.0001) {
      c.forward = V.norm(V.add(c.forward, V.scale(c.up, noise3(c.time * 23, 0, 0, 5) * jolt)));
      c.up = V.cross(c.right, c.forward);
    }
    prev = before || snap();
  }

  // Places the eye for the bird, and says how hard the air is buffeting it.
  // `foe` is the other wizard while a fight is on (hunt/duel.js foe()), or null: the view from
  // behind leans to keep it in the picture (frame, above). Your own eyes and the title do not.
  function move(dt, pose, bird, { title = false, sunYaw = null, solids = null, foe = null } = {}) {
    c.time += dt;
    const speed = bird.speed;
    const rush = smoothstep(45, 160, speed);
    if (!c.ready) {
      c.yaw = pose.yaw;
      c.pitch = pose.pitch;
      c.ready = true;
    }
    const turn = Math.atan2(Math.sin(pose.yaw - c.yaw), Math.cos(pose.yaw - c.yaw));
    c.yaw += turn * (1 - Math.exp(-dt * 4.3));
    c.pitch = damp(c.pitch, pose.pitch * 0.86, 3.6, dt);

    if (title) {
      // Looking partway toward the low sun, with the bird off to the right of the words.
      c.orbit += dt * 0.06;
      const toSun = sunYaw === null ? 0.7 : Math.atan2(Math.sin(sunYaw - pose.yaw), Math.cos(sunYaw - pose.yaw));
      const a = pose.yaw + clamp(toSun * 0.62, -1.05, 1.05) + Math.sin(c.orbit) * 0.22;
      const look = forwardOf(a, 0);
      const eye = place(dt, pose.pos, [pose.pos[0] - look[0] * 17, pose.pos[1] + 2.6 + Math.sin(c.orbit * 1.7) * 1.1, pose.pos[2] - look[2] * 17], null, 2);
      c.pos = eye;
      const left = [-Math.cos(a), 0, -Math.sin(a)];
      aim(eye, [pose.pos[0] + left[0] * 4.6, pose.pos[1] + 2.7, pose.pos[2] + left[2] * 4.6], 0);
      c.fov = 0.9;
      unlean();
      return 0;
    }

    if (c.mode === 'eyes') {
      // A calm view keeps its own horizon through a barrel roll.
      const quat = c.calm ? Q.euler(pose.yaw, pose.pitch, bird.roll) : pose.quat;
      const head = V.add(pose.pos, Q.rotate(quat, [0, 0.75, -2.1]));
      head[1] = Math.max(head[1], land.surfaceAt(head[0], head[2]) + 0.3);
      c.pos = head;
      c.forward = Q.rotate(quat, [0, 0, -1]);
      c.right = Q.rotate(quat, [1, 0, 0]);
      c.up = Q.rotate(quat, [0, 1, 0]);
      c.fov = damp(c.fov, 1.12 + rush * 0.38, 3, dt);
      unlean();
    } else {
      const wide = c.mode === 'wide';
      const wantDist = (wide ? 52 : 12.6) + rush * (wide ? 8 : 3.4) - bird.tuck * 1.6;
      c.dist = damp(c.dist, wantDist, 2.4, dt);
      const dir = forwardOf(c.yaw + c.look[0], clamp(c.pitch + c.look[1], -1.4, 1.4));
      const lift = (wide ? 11 : 3.9) - rush * 0.7;
      // Never let the ground swallow the view.
      const eye = place(dt, pose.pos, V.add(V.mad(pose.pos, dir, -c.dist), [0, lift, 0]), solids, 1.7);
      const target = V.add(V.mad(pose.pos, forwardOf(c.yaw, c.pitch), wide ? 26 : 13), [0, wide ? 1 : 2.15, 0]);
      c.pos = eye;
      c.roll = damp(c.roll, clamp(bird.roll, -1.3, 1.3) * 0.3, 3.2, dt);
      aim(eye, target, c.roll);
      c.fov = damp(c.fov, 0.98 + rush * 0.46 + bird.skim * 0.09, 2.6, dt);
      frame(dt, pose, foe, turn, solids);
    }

    return smoothstep(82, 175, speed) * 0.0052 + bird.skim * 0.0016;
  }

  // Pull in along the arm at a cliff or a beach. The surface clips its height
  // instead, so a dolphin gliding just below it still has a full chase view.
  function wetEye(from, wanted) {
    const arm = V.sub(wanted, from);
    let eye = [...from];
    for (let i = 1; i <= 10; i++) {
      const p = V.mad(from, arm, i / 10);
      p[1] = Math.min(p[1], -0.16);
      if (land.heightAt(p[0], p[2]) + 0.24 > p[1] || seaObstacleAt(land.seed, ...p, land)) break;
      eye = p;
    }
    return eye;
  }

  function swim(dt, pose) {
    walking = false;
    underwater = true;
    unlean();
    const before = c.ready ? snap() : null;
    unshaken();
    c.time += dt;
    if (!c.ready) { c.yaw = pose.yaw; c.pitch = pose.pitch; }
    c.ready = true;
    subject = pose.pos;
    const turn = Math.atan2(Math.sin(pose.yaw - c.yaw), Math.cos(pose.yaw - c.yaw));
    c.yaw += turn * (1 - Math.exp(-dt * 4.8));
    c.pitch = damp(c.pitch, pose.pitch * 0.87, 4.4, dt);
    c.roll = damp(c.roll, pose.roll * (c.calm ? 0.08 : 0.21), 4, dt);
    const rush = smoothstep(16, 73, pose.speed), wide = c.mode === 'wide';
    const dir = forwardOf(c.yaw, c.pitch), right = [Math.cos(c.yaw), 0, Math.sin(c.yaw)];
    if (c.mode === 'eyes') {
      const nose = Q.rotate(pose.quat, [0, 0.2, -1.7]);
      c.pos = wetEye(subject, V.add(subject, nose));
      aim(c.pos, V.mad(c.pos, forwardOf(pose.yaw, pose.pitch), 10), c.roll);
    } else {
      // Swim alongside at an angle so the snout and the fluke stroke both read.
      // At a sprint, fall farther behind to give the player room to steer.
      const distance = wide ? 19 + rush * 4 : 4.9 + rush * 3.5;
      const anchor = V.mad(subject, right, wide ? 4.2 : 5.9 - rush * 2.4);
      const lift = wide ? 4.3 : 2.05;
      const wanted = V.add(V.mad(anchor, dir, -distance), [0, lift, 0]);
      if (pose.surfacing) {
        // Before the leap, the chasing eye draws level with the dorsal fin so
        // both cross the waterline together.
        const nearAir = smoothstep(14, 1, pose.depth);
        wanted[1] += (subject[1] + lift - wanted[1]) * nearAir;
      }
      c.pos = wetEye(subject, wanted);
      aim(c.pos, V.add(V.mad(subject, dir, wide ? 8 : 2.6 + rush), [0, 0.1, 0]), c.roll);
    }
    c.fov = damp(c.fov, 0.94 + rush * (c.calm ? 0.12 : 0.27), 2.8, dt);
    if (mix) {
      ease(dt);
      c.pos = wetEye(subject, c.pos);
    }
    steady(dt);
    if (before && before.pos[1] > -0.16) before.pos = wetEye(subject, before.pos);
    prev = before || snap();
  }

  function leaveWater(before) {
    if (!mix?.fromWater) return;
    c.pos[1] = Math.max(c.pos[1], land.surfaceAt(c.pos[0], c.pos[2]) + 0.22);
    if (before) before.pos[1] = Math.max(before.pos[1], 0.08);
  }

  // A still orbit around the traveller, for photographs.
  c.hold = (pose, orbit) => {
    const dir = forwardOf(orbit.yaw, orbit.pitch);
    let eye = V.mad(pose.pos, dir, -orbit.distance);
    if (pose.form === 'dolphin') eye = wetEye(pose.pos, eye);
    else eye[1] = Math.max(eye[1], land.surfaceAt(eye[0], eye[2]) + 0.9);
    c.pos = eye;
    aim(eye, V.add(pose.pos, [0, 0.6, 0]), 0);
    c.fov = 0.9;
    held = null;
    cut = true;
    unlean();
    prev = snap();
  };
  c.update = update;
  c.follow = follow;
  c.swim = swim;
  c.sample = sample;
  // A passage from the view as it is now to whatever comes next: a movement, not a cut.
  c.blend = (seconds) => {
    mix = { from: snap(), fromWater: underwater, rel: null, t: 0, seconds };
    cut = false;
  };
  c.cycle = () => {
    c.mode = CAMERA_MODES[(CAMERA_MODES.indexOf(c.mode) + 1) % CAMERA_MODES.length];
    c.blend(0.45);
    return c.mode;
  };
  c.snap = () => { c.ready = false; c.dist = 13.2; c.roll = 0; mix = null; cut = true; unlean(); };
  return c;
}
