// The eye that follows: it lags in turns, leans a little, and widens with speed. It never
// snaps: the ground and standing things move it on springs, and the view only turns so fast.
// With `calm` set it neither shakes nor lurches.
import { V, Q, damp, smoothstep, clamp } from '../core/math.js';
import { noise3 } from '../core/rng.js';
import { forwardOf } from './flight.js';
import { seaObstacleAt } from '../world/sea-sites.js';

export const CAMERA_MODES = ['chase', 'eyes', 'wide'];

// Clamp an Air-Fight look-back camera cleanly above terrain ridges so Y look-back never clips.
export function clampLookBack(eye, land, clearance = 3.5) {
  if (!eye || !eye.pos || !land?.surfaceAt) return eye;
  const minClear = typeof clearance === 'number' ? clearance : 3.5;
  const pos = [...eye.pos];
  const floor = land.surfaceAt(pos[0], pos[2]) + minClear;
  if (pos[1] < floor) pos[1] = floor;
  if (eye.forward) {
    for (const d of [3, 7]) {
      const px = pos[0] + eye.forward[0] * d, pz = pos[2] + eye.forward[2] * d;
      const ridge = land.surfaceAt(px, pz) + minClear * 0.6;
      if (pos[1] < ridge) pos[1] = ridge;
    }
  }
  return pos[1] === eye.pos[1] ? eye : { ...eye, pos };
}

const TURN = 5.5;             // the fastest the view turns, rad/s (315°/s, shake comes on top)
const CALM_ZOOM = 0.004;      // the most a calm view widens or narrows in a tick, radians
const SWIM_PROBES = [0.02, 0.055, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];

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
const AWAY = [0.04, 0.15];    // how far the bird's heading has run ahead of the view, turning from the other, as the lean lets go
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
    mode: 'chase', calm: false, reducedMotion: false,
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
  let freeLookUsed = false;         // true once Alt/middle-mouse flight free-look moves c.look
  let freeLooking = false;          // true while flight free-look is actively held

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
    if (!underwater) c.pos[1] = Math.max(c.pos[1], land.surfaceAt(c.pos[0], c.pos[2]) + 0.5);
    // Avoid vector collapse when blending across a wide angle (e.g., title orbit to flight chase).
    let fwd = V.lerp(from.forward, c.forward, k);
    if (V.len(fwd) < 1e-3) fwd = V.add(fwd, from.right || [1, 0, 0]);
    Object.assign(c, level(V.norm(fwd), V.lerp(from.up, c.up, k)), { fov: from.fov + (c.fov - from.fov) * k });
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
    const scale = c.calm ? 0 : c.reducedMotion ? 0.15 : 1;
    const mag = amount * scale;
    if (mag < 0.00005) return;
    const t = c.time * rate;
    const forward = V.norm(V.add(c.forward, V.add(V.scale(c.right, noise3(t, 0, 0, seed) * mag), V.scale(c.up, noise3(0, t, 0, seed + 1) * mag))));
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
  function place(dt, from, eye, solids, clearance, skipId = null) {
    const arm = V.sub(eye, from);
    const out = armLength(solids, from, eye, skipId);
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

  // Push a point cleanly outside any solid ellipsoid it sits inside (for saddle/photo lenses),
  // without pushing downward into the terrain.
  function solidClear(point, solids, pad = 0.5, skipId = null) {
    if (!solids?.length) return point;
    const p = [...point];
    for (const o of solids) {
      if (skipId && o.id === skipId) continue;
      const squash = o.r / (o.ry || o.r), r = o.r + pad;
      const dx = p[0] - o.c[0], dy = (p[1] - o.c[1]) * squash, dz = p[2] - o.c[2];
      const l = Math.hypot(dx, dy, dz);
      if (l >= r) continue;
      if (l < 1e-4) {
        p[1] = o.c[1] + (o.ry || o.r) + pad;
      } else {
        const push = r / l;
        const ny = o.c[1] + (dy * push) / squash;
        const floor = land.surfaceAt(o.c[0] + dx * push, o.c[2] + dz * push) + pad;
        if (ny < floor) {
          const horiz = Math.hypot(dx, dz);
          const safeY = Math.max(p[1], floor);
          const yOff = (safeY - o.c[1]) * squash;
          const needH = Math.sqrt(Math.max(0, r * r - yOff * yOff));
          if (horiz > 1e-3 && needH > 0) {
            p[0] = o.c[0] + (dx / horiz) * needH;
            p[2] = o.c[2] + (dz / horiz) * needH;
            p[1] = safeY;
          } else {
            p[1] = o.c[1] + (o.ry || o.r) + pad;
          }
        } else {
          p[0] = o.c[0] + dx * push;
          p[1] = ny;
          p[2] = o.c[2] + dz * push;
        }
      }
    }
    return p;
  }
  // How much of the arm is free of the standing wonders, if its end lies inside one.
  function armLength(solids, from, eye, skipId = null) {
    let free = 1;
    for (const o of solids || []) {
      if (skipId && o.id === skipId) continue;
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
    const gentle = c.calm || c.reducedMotion;
    let k = Math.min(1, (LEAN * (stoop ? 1 : LEAN_EASY)) / (Math.hypot(a, e) || 1)) * (gentle ? LEAN_CALM : 1);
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
    k *= c.looking || freeLooking ? 0 : 1 - smoothstep(BY_HAND[0], BY_HAND[1], Math.hypot(c.look[0], c.look[1]));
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
    const gentle = c.calm || c.reducedMotion;
    const rate = giving ? LEAN_OUT : (foe?.phase === 'stoop' ? LEAN_STOOP : LEAN_IN) * (gentle ? LEAN_CALM : 1);
    spring(across, to[0], rate, dt);
    spring(upward, to[1], rate, dt);
    const step = [across.x - was[0], upward.x - was[1]], most = LEAN_RATE * (gentle ? LEAN_CALM : 1) * dt;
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
  // from the saddle looking over the horse's neck and ears. Near something worth reading, it steps aside.
  let aside = 0;
  function follow(dt, who, { yaw, pitch }, { focus = null, solids = null, onDeckId = null } = {}) {
    const skipId = onDeckId ?? who?.onDeck?.id ?? null;
    walking = true;
    underwater = false;
    freeLooking = false;
    if (freeLookUsed) { c.look[0] = c.look[1] = 0; freeLookUsed = false; }
    unlean();
    const before = c.ready ? snap() : null;
    unshaken();
    c.time += dt;
    c.ready = true;
    c.yaw = yaw;
    c.pitch = pitch;
    const motion = c.calm ? 0 : c.reducedMotion ? 0.2 : 1;
    const rollScale = c.reducedMotion ? 0.25 : 1;
    c.roll = damp(c.roll, (who.lean || 0) * 0.24 * rollScale, 5, dt);
    const quick = smoothstep(3, 17, Math.abs(who.speed));
    // Past a flat gallop the pace has no top, so the eye answers its doublings: each one opens
    // the view a little further, toward a limit it never reaches, and comes in a little closer
    // behind so the wider view does not shrink the horse away.
    const more = (1 - Math.exp(-0.45 * Math.log2(Math.max(1, Math.abs(who.speed) / 21)))) * (c.calm || c.reducedMotion ? 0.4 : 1);
    const beat = who.gait === 'trot' ? 2 : 1;
    const bounce = motion * ({ walk: 0.018, trot: 0.045, canter: 0.085, gallop: 0.07 }[who.gait] || 0);
    const bob = who.anim === 'move' ? Math.sin(who.phase * Math.PI * 2 * beat) * bounce : 0;
    const swim = who.anim === 'swim';
    const head = [who.x, Math.max(who.y + 2.05, swim ? 0.75 : -1e9) + bob, who.z];
    subject = head;
    const dir = forwardOf(yaw, pitch);
    const right = [Math.cos(yaw), 0, Math.sin(yaw)];
    const near = focus ? 1 - smoothstep(4, 10, Math.hypot(focus.x - who.x, focus.z - who.z)) : 0;
    aside = damp(aside, near, 3, dt);
    if (c.mode === 'eyes') {
      // Mounted rider saddle eye height looking cleanly over the horse's neck, mane, and ears.
      const fwdShift = -0.08 + quick * 0.14;
      const desired = [
        who.x + Math.sin(who.heading) * fwdShift,
        Math.max(who.y + 2.36 - quick * 0.08, swim ? 1.05 : -1e9) + bob * 0.75,
        who.z - Math.cos(who.heading) * fwdShift,
      ];
      const clamped = solidClear(V.mad(head, V.sub(desired, head), armLength(solids, head, desired, skipId)), solids, 0.35, skipId);
      clamped[1] = Math.max(clamped[1], land.surfaceAt(clamped[0], clamped[2]) + 0.45);
      c.pos = clamped;
      aim(clamped, V.add(clamped, dir), c.roll);
      c.fov = damp(c.fov, 1.08 + quick * (c.reducedMotion ? 0.1 : 0.2) + more * 0.34, 4, dt);
    } else {
      const wide = c.mode === 'wide';
      const far = wide ? 15 : 4.9;
      c.dist = damp(c.dist > 22 ? far : c.dist, far + quick * (wide ? 2.1 : 1.55) - more * 1.5 + aside * 0.7, 3.2, dt);
      // Keep an angle on the neck, barrel and far legs at every gait. The line the
      // horse is running along remains in view to its right.
      const shoulder = wide ? 0 : 2.05 + quick * 0.60 + aside * 0.65;
      const anchor = V.add(head, V.scale(right, shoulder));
      // Never under the grass.
      const eye = place(dt, head, V.add(V.mad(anchor, dir, -c.dist), [0, 0.28 + (c.mode === 'wide' ? 2 : 0) - quick * 0.22 - more * 0.3, 0]), solids, 0.6, skipId);
      c.pos = eye;
      let at = V.add(V.mad(V.mad(head, right, shoulder * 0.28), dir, wide ? 12 : 7), [0, 0.1 - quick * 0.5, 0]);
      if (aside > 0.01 && focus) at = V.lerp(at, [focus.x, (focus.y ?? who.y) + 1.5, focus.z], aside * 0.34);
      aim(eye, at, c.roll);
      c.fov = damp(c.fov, 0.98 + quick * (c.reducedMotion ? 0.14 : 0.27) + more * 0.36, 3.2, dt);
    }
    ease(dt);
    leaveWater(before);
    steady(dt);
    // Hooves jar the view at a gallop.
    const joltScale = c.calm ? 0 : c.reducedMotion ? 0.15 : 1;
    const jolt = quick * quick * (who.anim === 'move' ? 0.0026 + more * 0.0022 : 0) * joltScale;
    if (jolt > 0.0001) {
      c.forward = V.norm(V.add(c.forward, V.scale(c.up, noise3(c.time * 23, 0, 0, 5) * jolt)));
      c.up = V.cross(c.right, c.forward);
    }
    prev = before || snap();
  }

  // Places the eye for the bird, and says how hard the air is buffeting it.
  // `foe` is the other wizard while a fight is on (hunt/duel.js foe()), or null: the view from
  // behind leans to keep it in the picture (frame, above). Your own eyes and the title do not.
  function move(dt, pose, bird, { title = false, sunYaw = null, solids = null, foe = null, freeLook = null } = {}) {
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

    if (!title && freeLook) {
      c.look[0] = clamp(c.look[0] + freeLook[0], -Math.PI, Math.PI);
      c.look[1] = clamp(c.look[1] + freeLook[1], -1.15, 1.15);
      freeLookUsed = true;
      freeLooking = true;
    } else {
      freeLooking = false;
      if (freeLookUsed) {
        c.look[0] = damp(c.look[0], 0, 5.5, dt);
        c.look[1] = damp(c.look[1], 0, 5.5, dt);
        if (Math.hypot(c.look[0], c.look[1]) < 1e-4) {
          c.look[0] = c.look[1] = 0;
          freeLookUsed = false;
        }
      }
    }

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

    const lookMag = Math.hypot(c.look[0], c.look[1]);
    if (c.mode === 'eyes') {
      // A calm or reduced-motion view keeps a steady horizon through barrel rolls.
      const baseQuat = c.calm ? Q.euler(pose.yaw, pose.pitch, bird.roll)
        : c.reducedMotion ? Q.euler(pose.yaw, pose.pitch, bird.roll * 0.25) : pose.quat;
      const head = V.add(pose.pos, Q.rotate(baseQuat, [0, 0.75, -2.1]));
      head[1] = Math.max(head[1], land.surfaceAt(head[0], head[2]) + 0.3);
      c.pos = head;
      if (lookMag > 1e-4) {
        const glanceQuat = Q.mul(baseQuat, Q.euler(c.look[0], c.look[1], 0));
        c.forward = Q.rotate(glanceQuat, [0, 0, -1]);
        c.right = Q.rotate(glanceQuat, [1, 0, 0]);
        c.up = Q.rotate(glanceQuat, [0, 1, 0]);
      } else {
        c.forward = Q.rotate(baseQuat, [0, 0, -1]);
        c.right = Q.rotate(baseQuat, [1, 0, 0]);
        c.up = Q.rotate(baseQuat, [0, 1, 0]);
      }
      c.fov = damp(c.fov, 1.12 + rush * (c.reducedMotion ? 0.18 : 0.38), 3, dt);
      unlean();
    } else {
      const wide = c.mode === 'wide';
      const wantDist = (wide ? 52 : 12.6) + rush * (wide ? 8 : 3.4) - bird.tuck * 1.6;
      c.dist = damp(c.dist, wantDist, 2.4, dt);
      const dir = forwardOf(c.yaw + c.look[0], clamp(c.pitch + c.look[1], -1.4, 1.4));
      const lift = (wide ? 11 : 3.9) - rush * 0.7;
      // Never let the ground swallow the view.
      const eye = place(dt, pose.pos, V.add(V.mad(pose.pos, dir, -c.dist), [0, lift, 0]), solids, 1.7);
      let target = V.add(V.mad(pose.pos, forwardOf(c.yaw, c.pitch), wide ? 26 : 13), [0, wide ? 1 : 2.15, 0]);
      if (freeLookUsed && lookMag > 0.15) {
        target = V.lerp(target, V.add(pose.pos, [0, wide ? 1 : 1.6, 0]), smoothstep(0.15, 0.85, lookMag));
      }
      c.pos = eye;
      c.roll = damp(c.roll, clamp(bird.roll, -1.3, 1.3) * 0.3 * (c.reducedMotion ? 0.25 : 1), 3.2, dt);
      aim(eye, target, c.roll);
      c.fov = damp(c.fov, 0.98 + rush * (c.reducedMotion ? 0.22 : 0.46) + bird.skim * (c.reducedMotion ? 0.04 : 0.09), 2.6, dt);
      frame(dt, pose, foe, turn, solids);
    }

    return smoothstep(82, 175, speed) * 0.0052 + bird.skim * 0.0016;
  }

  function wetPoint(from, arm, fraction) {
    const p = V.mad(from, arm, fraction);
    const ice = p[1] > -2.5 ? land.iceDraftAt?.(p[0], p[2]) || 0 : 0;
    const ceil = -ice - 0.16;
    const soft = ice ? 0.35 : 1.0;
    const d = p[1] - ceil;
    p[1] = ceil + (d - Math.hypot(d, soft)) * 0.5;
    return p;
  }

  function wetLimit(from, arm) {
    const open = p => land.heightAt(p[0], p[2]) + 0.24 <= p[1] && !seaObstacleAt(land.seed, ...p, land);
    let lo = 0;
    // A swimmer grazing a shaft can leave and re-enter open water before
    // the first metre. Include two short probes close to its shoulder.
    for (const fraction of SWIM_PROBES) {
      if (open(wetPoint(from, arm, fraction))) { lo = fraction; continue; }
      let hi = fraction;
      for (let k = 0; k < 5; k++) {
        const mid = (lo + hi) / 2;
        if (open(wetPoint(from, arm, mid))) lo = mid;
        else hi = mid;
      }
      return lo;
    }
    return 1;
  }

  function wetEye(from, wanted) {
    const arm = V.sub(wanted, from);
    return wetPoint(from, arm, wetLimit(from, arm));
  }

  // When a cliff folds the chase arm onto the dolphin, swing around its side.
  // Check the swept arm as it moves, including while returning to the open sea.
  let swimReach = 1, swivel = 0, detour = 0, nextProbe = 0, closeUntil = 0;
  let glanceYaw = 0, glancePitch = 0;
  function swimEye(from, wanted, dt) {
    const arm = V.sub(wanted, from);
    const turned = angle => {
      const cs = Math.cos(angle), sn = Math.sin(angle);
      return [arm[0] * cs + arm[2] * sn, arm[1], arm[2] * cs - arm[0] * sn];
    };
    const direct = wetLimit(from, arm);
    if (direct > 0.9) detour = 0;
    else if (direct < 0.72 && (cut || c.time >= nextProbe)) {
      nextProbe = c.time + 0.18;
      let best = direct;
      // Prefer the smallest turn, and keep the same shoulder at similar clearances.
      const side = Math.sign(swivel) || 1;
      detour = 0;
      for (const offset of [0.72, -0.72, 1.42, -1.42, 2.12, -2.12, Math.PI]) {
        const angle = side * offset;
        const room = wetLimit(from, turned(angle));
        const score = room - 0.055 * Math.abs(angle) - 0.022 * Math.abs(angle - swivel);
        if (score > best) { best = score; detour = angle; }
        if (room > 0.98) break;
      }
    }
    const turn = Math.atan2(Math.sin(detour - swivel), Math.cos(detour - swivel));
    swivel = cut ? detour : swivel + clamp(turn, -3.2 * dt, 3.2 * dt);
    swivel = Math.atan2(Math.sin(swivel), Math.cos(swivel));
    let route = Math.abs(swivel) < 1e-5 ? arm : turned(swivel);
    let limit = route === arm ? direct : wetLimit(from, route);
    // At sprint speed a pillar can cross the arm faster than the normal swivel.
    // Keep the nearest clear shoulder view when the next step would enter the body.
    const bodyRoom = Math.min(0.6, 3.8 / V.len(arm));
    if (limit < bodyRoom) {
      const side = Math.sign(turn) || Math.sign(swivel) || 1;
      let correction = 0, bestRoom = limit;
      for (const offset of [0.32, -0.32, 0.76, -0.76, 1.4, -1.4, 2.16, -2.16, Math.PI]) {
        const delta = side * offset;
        const room = wetLimit(from, turned(swivel + delta));
        if (room > bestRoom) { correction = delta; bestRoom = room; }
        if (room >= bodyRoom) break;
      }
      if (correction) {
        let lo = 0, hi = 1;
        const clearance = Math.min(bestRoom, bodyRoom);
        for (let i = 0; i < 4; i++) {
          const mid = (lo + hi) * 0.5;
          if (wetLimit(from, turned(swivel + mid * correction)) >= clearance) hi = mid;
          else lo = mid;
        }
        swivel += hi * correction;
        detour = swivel;
        route = turned(swivel);
        limit = wetLimit(from, route);
        // Move to the closest point on that clear ray. Reframe with the eye
        // when a sharp correction would leave the player outside the picture.
        const projection = V.dot(V.sub(c.pos, from), route) / V.dot(route, route);
        swimReach = Math.min(swimReach, Math.max(bodyRoom, projection));
        if (Math.abs(hi * correction) > 0.18) held = null;
      }
    }
    const closing = c.time < closeUntil;
    swimReach = Math.min(limit, damp(swimReach, closing ? Math.min(limit, 0.5) : limit, closing ? 20 : 4.8, dt));
    return wetPoint(from, route, swimReach);
  }

  function swim(dt, pose, look = [0, 0]) {
    walking = false;
    freeLooking = false;
    if (freeLookUsed) { c.look[0] = c.look[1] = 0; freeLookUsed = false; }
    if (!underwater || !c.ready) {
      swimReach = 1;
      swivel = detour = nextProbe = closeUntil = 0;
      glanceYaw = glancePitch = 0;
    } else if (pose.speed > 42 && subject) {
      // On a sprint into a wall the swimmer slides before the trailing eye
      // reaches it. Draw in during those few metres to shorten the correction.
      const travel = Math.hypot(pose.pos[0] - subject[0], pose.pos[2] - subject[2]);
      const expected = pose.speed * Math.cos(pose.pitch) * dt;
      if (travel > 1e-5 && travel < expected * 0.7) closeUntil = c.time + 0.30;
    }
    underwater = true;
    unlean();
    const before = c.ready ? snap() : null;
    unshaken();
    c.time += dt;
    if (!c.ready) { c.yaw = pose.yaw; c.pitch = pose.pitch; }
    c.ready = true;
    subject = pose.pos;
    const turn = Math.atan2(Math.sin(pose.yaw - c.yaw), Math.cos(pose.yaw - c.yaw));
    const bank = pose.bank ?? pose.roll;
    c.yaw += turn * (1 - Math.exp(-dt * (4.6 + .9 * Math.abs(bank))));
    c.pitch = damp(c.pitch, pose.pitch * 0.87, 4.4, dt);
    c.roll = damp(c.roll, bank * (c.calm ? 0.08 : c.reducedMotion ? 0.06 : 0.20), 4, dt);
    const rush = smoothstep(16, 73, pose.speed), wide = c.mode === 'wide';
    // A single pointer event can cover half the screen. Move the camera arm
    // around the animal at the same bounded rate as the view itself.
    const dx = look[0] - glanceYaw, dy = look[1] - glancePitch;
    const k = Math.min(1, TURN * dt / Math.max(1e-6, Math.hypot(dx, dy)));
    glanceYaw += dx * k;
    glancePitch += dy * k;
    const yaw = c.yaw + glanceYaw, pitch = clamp(c.pitch + glancePitch, -1.4, 1.4);
    const dir = forwardOf(yaw, pitch), right = [Math.cos(yaw), 0, Math.sin(yaw)];
    if (c.mode === 'eyes') {
      const nose = Q.rotate(pose.quat, [0, 0.2, -1.7]);
      c.pos = wetEye(subject, V.add(subject, nose));
      aim(c.pos, V.mad(c.pos, forwardOf(pose.yaw + glanceYaw, clamp(pose.pitch + glancePitch, -1.4, 1.4)), 10), c.roll);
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
      c.pos = swimEye(subject, wanted, dt);
      aim(c.pos, V.add(V.mad(subject, dir, wide ? 8 : 2.6 + rush), [0, 0.1, 0]), c.roll);
    }
    c.fov = damp(c.fov, 0.94 + rush * (c.calm || c.reducedMotion ? 0.12 : 0.27), 2.8, dt);
    if (mix) {
      ease(dt);
      c.pos = wetEye(subject, c.pos);
    }
    // The two shoulder views can sit on opposite sides of a narrow pillar.
    // A straight interpolation between them would put one render frame in the rock.
    const continuous = held !== null;
    steady(dt);
    if (before && before.pos[1] > -0.16) before.pos = wetEye(subject, before.pos);
    prev = continuous && before ? before : snap();
  }

  function leaveWater(before) {
    if (!mix?.fromWater) return;
    c.pos[1] = Math.max(c.pos[1], land.surfaceAt(c.pos[0], c.pos[2]) + 0.22);
    if (before) before.pos[1] = Math.max(before.pos[1], 0.08);
  }

  // A still orbit around the traveller, for photographs. Clamps cleanly against terrain and solids.
  c.hold = (pose, orbit, solids = null, opts = {}) => {
    const skipId = opts?.onDeckId ?? pose?.onDeck?.id ?? null;
    const dir = forwardOf(orbit.yaw, orbit.pitch);
    const wanted = V.mad(pose.pos, dir, -orbit.distance);
    let eye = wanted;
    if (pose.form === 'dolphin') {
      eye = wetEye(pose.pos, wanted);
    } else {
      const arm = V.sub(wanted, pose.pos);
      const free = armLength(solids, pose.pos, wanted, skipId);
      eye = V.mad(pose.pos, arm, free);
      let lift = 0;
      for (const f of [0.45, 0.75, 1]) {
        const p = V.mad(pose.pos, arm, f * free);
        lift = Math.max(lift, (land.surfaceAt(p[0], p[2]) + (f === 1 ? 0.9 : 0.45) - p[1]) / f);
      }
      eye[1] += lift;
      eye = solidClear(eye, solids, 0.45, skipId);
      eye[1] = Math.max(eye[1], land.surfaceAt(eye[0], eye[2]) + 0.9);
    }
    c.pos = eye;
    aim(eye, V.add(pose.pos, [0, 0.6, 0]), 0);
    c.fov = 0.9;
    held = null;
    cut = true;
    unlean();
    prev = snap();
  };
  c.clampLookBack = (eye, clearance = 3.5) => clampLookBack(eye, land, clearance);
  c.update = update;
  c.follow = follow;
  c.swim = swim;
  c.sample = sample;
  // A passage from the view as it is now to whatever comes next: a movement, not a cut.
  c.blend = (seconds) => {
    mix = { from: snap(), fromWater: underwater, rel: subject ? V.sub(c.pos, subject) : null, t: 0, seconds };
    cut = false;
  };
  c.cycle = () => {
    c.mode = CAMERA_MODES[(CAMERA_MODES.indexOf(c.mode) + 1) % CAMERA_MODES.length];
    c.blend(0.45);
    return c.mode;
  };
  c.snap = () => {
    c.ready = false; c.dist = 13.2; c.roll = 0; mix = null; cut = true; unlean();
    freeLooking = false;
    if (freeLookUsed) { c.look[0] = c.look[1] = 0; freeLookUsed = false; }
  };
  return c;
}
