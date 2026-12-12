// Gliding flight: height buys speed, speed buys height, and the air near the land helps.
// Nothing here happens in a single tick. Walls are seen coming and steered along, contact is
// felt a quarter of a second ahead and bends the path before it arrives, what still touches
// slides, and speed is gained or lost over time.
import { clamp, lerp, damp, smoothstep, TAU, Q } from '../core/math.js';
import { windAt, ridgeLiftAt, BREEZE } from '../world/gust.js';

const GRAVITY = 15.5;
const CRUISE = 43;
const DRAG_OPEN = 0.00062;
const DRAG_TUCKED = 0.0003;
const TOP_SPEED = 185;
const FLOW_GAIN = 0.3;        // how much a full tailwind adds to top speed and wing power
const CLEAR = 1.35;           // as near as the bird's middle comes to ground or water
const FEEL = 0.25;            // seconds ahead that contact is felt, and softened
const LOOKS = 20;             // places looked at along that stretch
const SETTLE = 280;           // how fast the lift of a cushion dies away, m/s each second
const FACE = 0.2;             // seconds from a face too tall to clear at which speed into it is let off
const DODGE = 2.3;            // the fastest it turns itself away from a wall, rad/s
const SURGE = 46, SURGE_RATE = 105;
const STEP_CAP = 1.3;         // the most the speed may change in one tick, m/s
const STROKE_TOP = -0.12 * TAU; // the raised-wing pose in bird-pose.js

export const forwardOf = (yaw, pitch) => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
const angleDelta = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const toward = (from, to, most) => from + clamp(to - from, -most, most);
const turnToward = (from, to, most) => from + clamp(angleDelta(from, to), -most, most);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function createFlight(land) {
  const s = {
    pos: [0, 120, 0], yaw: 0, pitch: 0, roll: 0, speed: CRUISE,
    spin: 0, spinDir: 0, tuck: 0, flapPhase: 0, flapAmp: 0.1, flapEffort: 0,
    agl: 120, skim: 0, updraft: 0, boost: 0, wall: 0, glideTimer: 3, sprint: 0, breath: 1, blown: false, beating: 0,
    flow: 0,                    // 0..1, the tailwind, set from outside
    surge: 0, surging: 0,       // speed a ring still owes, and for how long it has been paying
    scrub: 0,                   // speed a knock has still to take
    kick: 0, hop: 0,            // the lift of a skip off the water
    side: 0, steer: 0,          // which way round a wall, and how fast it is turning there
    cush: 0,                    // upward speed the ground ahead is asking for
    clear: 1,                   // how much of its level speed the last step got to keep
    diveCharge: 0, slingshotCd: 0, // stored dive energy ready to snap into a pull-out slingshot
    brake: 0,                   // 0..1, the wings flared against the air (only ever asked for by cmd.agile)
    events: [],
    prev: null,
  };
  const api = { state: s, lifts: null };
  let stroke = 1, queuedStroke = false, heldWing = false;

  const leanOf = () => clamp(s.steer * 0.34, -0.75, 0.75);
  const snapshot = () => ({ pos: [...s.pos], yaw: s.yaw, pitch: s.pitch, roll: s.roll + s.spin + leanOf(), flapPhase: s.flapPhase, flapAmp: s.flapAmp, tuck: s.tuck });
  const wind = BREEZE;
  let plunging = false;
  const surfaceAt = (x, z) => {
    if (!plunging) return land.surfaceAt(x, z);
    const floor = s.pos[1] < 30 && land.footingAt ? land.footingAt(x, z) : land.heightAt(x, z);
    return Math.max(floor, -120);
  };

  const settle = (surge = 0) => Object.assign(s, { surge, surging: 0, scrub: 0, kick: 0, hop: 0, side: 0, steer: 0, cush: 0, clear: 1, diveCharge: 0, slingshotCd: 0 });

  function place({ x, y, z, yaw = s.yaw, pitch = 0, roll = 0, speed = CRUISE, surge = 0 }) {
    s.pos = [x, y, z];
    Object.assign(s, { yaw, pitch, speed, roll, spin: 0, spinDir: 0, boost: 0, tuck: 0, wall: 0, updraft: 0, brake: 0 });
    settle(surge);
    stroke = 1;
    queuedStroke = heldWing = false;
    s.prev = snapshot();
  }

  // How badly a wall stands across a heading: nothing if pulling up would clear it all.
  function wallAlong(yaw) {
    const level = Math.max(s.speed * Math.cos(s.pitch), 25);
    const climb = clamp(Math.tan(clamp(s.pitch, 0, 1)) * 0.7, 0.62, 0.95);
    const dx = Math.sin(yaw), dz = -Math.cos(yaw);
    let worst = 0;
    for (const t of [0.18, 0.35, 0.55, 0.8, 1.15]) {
      const d = level * t;
      const over = surfaceAt(s.pos[0] + dx * d, s.pos[2] + dz * d) + 1.5 - (s.pos[1] + level * climb * (t - 0.1));
      worst = Math.max(worst, clamp(over / 18) * (1.35 - t));
    }
    return worst;
  }

  // See a wall coming and come round along it, toward whichever side is more open.
  function steerClear(dt, cmd) {
    const ahead = wallAlong(s.yaw);
    let want = 0;
    if (ahead > 0.015) {
      if (!s.side) {
        const left = wallAlong(s.yaw - 0.6) + 0.5 * wallAlong(s.yaw - 1.25);
        const right = wallAlong(s.yaw + 0.6) + 0.5 * wallAlong(s.yaw + 1.25);
        s.side = Math.abs(left - right) < 0.04 ? Math.sign(cmd.x || s.roll) || 1 : right < left ? 1 : -1;
      }
      want = s.side * DODGE * clamp(ahead * 2.4);
    } else if (Math.abs(s.steer) < 0.15 && !s.wall) s.side = 0;
    s.steer = damp(s.steer, want, 9, dt);
    s.yaw += s.steer * dt;
  }

  function normalAt(x, z) {
    const gx = (surfaceAt(x + 1.5, z) - surfaceAt(x - 1.5, z)) / 3;
    const gz = (surfaceAt(x, z + 1.5) - surfaceAt(x, z - 1.5)) / 3;
    const l = Math.hypot(gx, 1, gz);
    return [-gx / l, 1 / l, -gz / l];
  }

  // The land and water ahead, felt FEEL seconds out. Every point looked at asks for a little
  // upward speed, more the nearer it is, so the path bends in steadily and nothing switches
  // on at once. A face too tall to go over is met sideways instead: the part of the path
  // going into it is taken out. Returns the bent path and what was most in the way.
  function feelGround(dt, path) {
    const [x, y, z] = s.pos;
    const level = Math.hypot(path[0], path[2]);
    const most = Math.max(28, level * 0.9);            // the upward speed it can be given
    const n = LOOKS;
    const needAt = (v, t) => (surfaceAt(x + v[0] * t, z + v[2] * t) + CLEAR - y) / t - v[1];
    // The nearest point ahead that no amount of lift would clear: a face. The speed into it
    // is let off in proportion to the room left, so that it is met softly, along its side.
    let v = path, wall = null;
    const beyond = (t) => needAt(path, t) > most + Math.max(0, -path[1]);
    let free = null, was = 0;
    for (let k = 1; k <= n && free === null; k++) {
      const t = (FEEL * k) / n;
      if (beyond(t)) {
        let lo = was, hi = t;
        for (let i = 0; i < 4; i++) {
          const mid = (lo + hi) / 2;
          if (beyond(mid)) hi = mid;
          else lo = mid;
        }
        free = lo;
      }
      was = t;
    }
    if (free !== null) {
      const press = 1 - smoothstep(0.1, 1, free / FACE);
      const at = [x + path[0] * (free + 0.02), z + path[2] * (free + 0.02)];
      const gx = surfaceAt(at[0] + 2.5, at[1]) - surfaceAt(at[0] - 2.5, at[1]);
      const gz = surfaceAt(at[0], at[1] + 2.5) - surfaceAt(at[0], at[1] - 2.5);
      const g = Math.hypot(gx, gz);
      const out = g > 1 ? [-gx / g, 0, -gz / g] : [-path[0] / (level || 1), 0, -path[2] / (level || 1)];
      const into = Math.max(0, -dot(path, out));
      v = [path[0] + out[0] * into * press, path[1], path[2] + out[2] * into * press];
      wall = { n: out, press, into, at };
    }
    let up = 0, upT = 0;
    for (let k = 1; k <= n; k++) {
      const t = (FEEL * k) / n;
      const ask = Math.min(needAt(v, t), most) * smoothstep(1, 0.15, k / n);
      if (ask > up) { up = ask; upT = t; }
    }
    // Over a crest the lift dies away, quickly but not at once.
    s.cush = Math.max(up, s.cush - SETTLE * dt);
    if (up <= 0) return { v: [v[0], v[1] + s.cush, v[2]], touch: wall };
    const at = [x + v[0] * upT, z + v[2] * upT];
    const face2 = normalAt(at[0], at[1]);
    const into = Math.max(0, -dot(v, face2));
    const ground = { n: face2, press: clamp(up / Math.max(into, 4)), into, at };
    v = [v[0], v[1] + s.cush, v[2]];
    return { v, touch: wall && wall.press * wall.into > ground.press * ground.into ? wall : ground };
  }

  // The same against a sphere, or a squashed sphere where ry differs from r.
  function solidAhead(p, v, o) {
    const squash = o.r / (o.ry || o.r);
    const P = [p[0] - o.c[0], (p[1] - o.c[1]) * squash, p[2] - o.c[2]];
    const V = [v[0], v[1] * squash, v[2]];
    const l = Math.hypot(...P);
    const facing = (q) => {
      const n = [q[0], q[1] * squash, q[2]];
      const m = Math.hypot(...n) || 1;
      return m > 1e-3 ? [n[0] / m, n[1] / m, n[2] / m] : [0, 1, 0];
    };
    if (l < o.r) return { t: 0, n: facing(P), depth: o.r - l, solid: true };
    const a = dot(V, V), b = 2 * dot(P, V), c = l * l - o.r * o.r;
    const disc = b * b - 4 * a * c;
    if (disc < 0 || a < 1e-6) return null;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    if (t < 0 || t > FEEL) return null;
    return { t, n: facing([P[0] + V[0] * t, P[1] + V[1] * t, P[2] + V[2] * t]), depth: 0, solid: true };
  }

  // The path bent along the land, and round whatever solid things it is about to meet.
  function bend(dt, path, obstacles) {
    let { v, touch } = feelGround(dt, path);
    for (const o of obstacles) {
      const hit = solidAhead(s.pos, v, o);
      if (!hit) continue;
      const press = smoothstep(1, 0.1, hit.t / FEEL);
      const vn = dot(v, hit.n);
      let change = vn < 0 ? -vn * press : 0;
      // Somehow inside something: ease back out of it.
      if (hit.depth > 0) change = Math.max(0, Math.min(30, 4 + hit.depth * 6) - vn);
      v = [v[0] + hit.n[0] * change, v[1] + hit.n[1] * change, v[2] + hit.n[2] * change];
      const into = Math.max(0, -dot(path, hit.n));
      if (!touch || press * into > touch.press * touch.into) touch = { ...hit, press, into };
    }
    return { v, touch };
  }

  function strike(touch) {
    const wet = !touch.solid && land.heightAt(touch.at[0], touch.at[1]) < 0.2 && !land.iceDraftAt?.(touch.at[0], touch.at[1]);
    const { into } = touch;
    // Fast and shallow over water is a skip, not a blow.
    if (wet && s.speed > 55 && into < 26 && s.pitch > -0.45) {
      s.kick = 4 + into * 0.4;
      s.scrub += s.speed * 0.025;
      s.events.push(['splash', { strength: clamp(0.2 + into / 80) }]);
      s.wall = 0.45;
      return;
    }
    s.events.push([wet ? 'splash' : 'thud', { strength: clamp(touch.solid ? 0.2 + into / 110 : into / 60) }]);
    s.scrub += Math.min(s.speed * (wet ? 0.3 : 0.4), into * (wet ? 0.26 : 0.34));
    s.wall = 0.7;
  }

  // Turn the bird to follow the way it is actually being carried, no faster than it can.
  function heed(dt, touch, v, side) {
    const { press, n } = touch;
    const wall = Math.hypot(n[0], n[2]);
    const x = v[0] - wind[0] * 1.2 - side[0], z = v[2] - wind[1] * 1.2 - side[2];
    const level = Math.hypot(x, z);
    if (wall > 0.45) {
      if (!s.side) s.side = Math.sign(angleDelta(s.yaw, Math.atan2(n[0], -n[2]))) || 1;
      if (level > 14) s.yaw = turnToward(s.yaw, Math.atan2(x, -z), 3 * press * dt);
      else s.yaw += s.side * 3 * press * dt;
    }
    // Nose up to the slope; never down from contact.
    const lie = Math.max(Math.atan2(v[1] - s.updraft - s.hop, Math.max(level, 8)), n[1] > 0.3 ? 0.07 : 0.4);
    if (lie > s.pitch) s.pitch = toward(s.pitch, Math.min(lie, 1.2), 4.5 * press * dt);
  }

  // Take the step. The bird never ends it under the surface, and is never lifted far at once.
  function advance(dt, v) {
    const [x, y, z] = s.pos;
    // As far up as it is climbing anyway, or as a slope it can ride would carry it.
    const rise = Math.max(26 * dt, v[1] * dt, Math.hypot(v[0], v[2]) * dt * 1.6);
    const floorAt = (k) => surfaceAt(x + v[0] * dt * k, z + v[2] * dt * k) + CLEAR;
    let go = 1, ny = y + v[1] * dt;
    if (y < floorAt(0) - 0.05) {
      // Found below the surface already (set there from outside): climb out, do not jump out.
      ny = Math.max(ny, Math.min(floorAt(1), y + 40 * dt));
    } else {
      // Held back by a face a moment ago: the way forward opens again, not all at once.
      go = Math.min(1, s.clear + 7 * dt);
      const over = (k) => floorAt(k) - y > rise;
      if (ny < floorAt(go)) {
        // A face too steep to ride up: go only as far along it as the climb allows.
        if (over(go)) {
          let lo = 0, hi = go;
          for (let i = 0; i < 7; i++) {
            const mid = (lo + hi) / 2;
            if (over(mid)) hi = mid;
            else lo = mid;
          }
          go = lo;
        }
        ny = over(go) ? Math.max(ny, y + rise) : Math.max(ny, floorAt(go));
      }
    }
    s.clear = go;
    s.pos = [x + v[0] * dt * go, ny, z + v[2] * dt * go];
  }

  // cmd.agile, when a mode sends it (Unbound: src/unbound/controls/tune.js BIRD), is a quicker
  // bird: it banks and comes round faster, flares its wings to brake, snaps its roll into a
  // sidestep, and holds the nose where it is put. Without it every line below is the calm game's.
  function update(dt, cmd, obstacles = [], now = 0) {
    const A = cmd.agile || null;
    // A deliberate plunge feels the bed below the water. Skimming and unattended
    // flight still ride the waterline. The traveller changes shape at contact.
    plunging = !!cmd.plunge;
    s.prev = snapshot();
    const speedWas = s.speed;
    const surface = land.surfaceAt(s.pos[0], s.pos[2]);
    s.agl = s.pos[1] - surface;
    const windward = cmd.assist ? 0 : cmd.highWind || 0;
    const k = 1 + FLOW_GAIN * clamp(s.flow || 0) + windward * .84;

    // Wings.
    const pressed = !!cmd.flap && !cmd.auto;
    if (pressed && !heldWing) queuedStroke = true;
    heldWing = pressed;
    if (cmd.auto || cmd.held || (cmd.dive && !pressed)) {
      stroke = 1;
      queuedStroke = false;
    }
    if (stroke >= 1 && (pressed || queuedStroke)) {
      stroke = 0;
      queuedStroke = false;
      // A glide has an arbitrary idle phase. Gather from it on the first beat.
      s.prev.flapPhase = s.flapPhase = Math.round((s.flapPhase - STROKE_TOP) / TAU) * TAU + STROKE_TOP;
    }
    const stroking = stroke < 1;
    const powering = stroking || cmd.flap;
    const previousStroke = stroke;
    if (stroking) stroke = Math.min(1, stroke + dt * (2.15 + s.sprint * 0.75));
    const load = stroking && stroke < 0.57 ? Math.sin(Math.PI * stroke / 0.57) : 0;
    const wantTuck = cmd.dive ? 1 : smoothstep(-0.35, -1.0, s.pitch) * 0.55;
    s.tuck = damp(s.tuck, powering ? 0 : wantTuck, 5, dt);

    // Attitude. The bird banks into a turn and the turn follows the bank.
    const bankTarget = cmd.x * (A ? A.bank : 1.18);
    s.roll = damp(s.roll, bankTarget, cmd.x ? (A ? A.bankRate : 3.1) : (A ? A.bankBack : 2.2), dt);
    const agility = 0.5 + 21 / Math.max(s.speed, 32);
    if (A) s.yaw += s.roll * agility * A.turn * (1 + A.brakeTurn * s.brake) * dt;
    else s.yaw += s.roll * agility * 0.96 * dt;

    let pitchRate = cmd.y * (cmd.y > 0 ? 1.15 : 1.05);
    if (A) pitchRate *= A.pitch;
    if (cmd.dive && cmd.y <= 0.15) pitchRate += clamp(-0.92 - s.pitch, -1.2, 0) * 1.3;
    // (A nose that is being aimed is held where it is put, and does not level itself.)
    else if (Math.abs(cmd.y) < 0.08 && !(A && A.hold)) pitchRate += ((cmd.flap ? cmd.climb ?? 0.17 : -0.015) - s.pitch) * (cmd.flap ? 1.5 : 0.85);
    s.pitch += pitchRate * dt;
    if (Math.abs(s.roll) > 0.4) s.pitch += (Math.abs(s.roll) - 0.4) * cmd.y * 0.25 * dt;
    // Something else guiding the approach (setting down from high up).
    if (cmd.assist) {
      s.yaw = turnToward(s.yaw, cmd.assist.yaw, cmd.assist.turn * dt);
      s.pitch = toward(s.pitch, cmd.assist.pitch, 2.2 * dt);
    }

    // Barrel roll.
    if (!s.spinDir && (cmd.rollLeft || cmd.rollRight)) {
      s.spinDir = cmd.rollLeft ? -1 : 1;
      s.spin = 0;
      s.events.push(['roll']);
    }
    let sidestep = 0;
    if (s.spinDir) {
      const left = TAU - Math.abs(s.spin);
      s.spin += s.spinDir * Math.min(left, dt * (2.2 + 11 * Math.sin(Math.min(left, Math.PI) / 2)) * (A ? A.spin : 1));
      sidestep = s.spinDir * (A ? A.sidestep : 23) * Math.sin(Math.abs(s.spin) / 2);
      if (Math.abs(s.spin) >= TAU - 0.02) {
        s.spin = 0;
        s.spinDir = 0;
      }
    }

    // Energy. A tailwind deepens every stroke and lets the air go by more easily.
    const drag = lerp(DRAG_OPEN, DRAG_TUCKED, s.tuck) * (s.boost > 0 ? 0.5 : 1) / k;
    let accel = -GRAVITY * Math.sin(s.pitch) - drag * s.speed * s.speed;
    accel += Math.max(CRUISE - s.speed, 0) * 0.62 + 1.1;
    if (A) {
      // The wings flared against the air: the pace comes off fast, down to a hover's worth, and
      // the air stops urging it back up to a cruise.
      s.brake = damp(s.brake, A.brake ? 1 : 0, A.brake ? 9 : 6, dt);
      if (s.brake > 0.001) accel -= s.brake * (Math.max(CRUISE - s.speed, 0) * 0.62 + 1.1 + A.brakeDrag * Math.max(s.speed - A.brakeFloor, 0) + 4);
    }
    if (powering) {
      // Give the loaded downstroke the thrust; preserve mean power across a full cycle.
      const thrust = stroking ? 0.18 + load * 2.26 : 1;
      accel += 15 * k * thrust * (1 - smoothstep(55 * k, 92 * k, s.speed));
    }
    // Keep beating and the stroke deepens into a sprint, for as long as the breath lasts.
    s.beating = cmd.flap && !cmd.auto ? s.beating + dt : 0;
    if (s.breath <= 0.02) s.blown = true;
    else if (s.breath > 0.35) s.blown = false;
    s.sprint = damp(s.sprint, s.beating > (A ? A.sprintAfter : 0.55) && !s.blown ? 1 : 0, 5.5, dt);
    s.breath = clamp(s.breath + (s.sprint > 0.5 ? -dt / 8.5 : cmd.flap ? dt / 30 : dt / 11));
    accel += s.sprint * 25 * k * (1 - smoothstep(92 * k, 116 * k, s.speed));
    if (A) accel += s.sprint * A.sprint * k * (1 - smoothstep(104 * k, 132 * k, s.speed));
    if (Math.abs(s.roll) > 0.5) accel -= (Math.abs(s.roll) - 0.5) * 2.2;
    s.skim = smoothstep(17, 2.5, s.agl) * smoothstep(32, 62, s.speed);
    accel += s.skim * 5.5;
    s.speed += accel * dt;
    // Guided down: the air is braked, or leaned into, toward the pace the approach wants.
    if (cmd.assist) s.speed = toward(s.speed, cmd.assist.speed, (s.speed > cmd.assist.speed ? 45 : 20) * dt);

    // A snap of the wings (asked for in the tick it is wanted): speed owed, paid over a moment.
    if (A && A.surge) {
      s.surge = Math.min(s.surge + A.surge, Math.max(0, TOP_SPEED * k - s.speed));
      s.surging = 0;
      s.boost = Math.max(s.boost, 1.2);
    }
    // Apply momentum from a breach, ring or slingshot gradually.
    if (s.surge > 0) {
      s.surging += dt;
      const take = Math.min(s.surge, Math.min(SURGE_RATE * smoothstep(0, 0.12, s.surging + dt), 14 + s.surge * 18) * dt);
      s.speed += take;
      s.surge -= take;
    }
    // What a knock takes, it takes over a few tenths of a second.
    if (s.scrub > 0) {
      const take = Math.min(s.scrub, (5 + s.scrub * 7) * dt, 0.9);
      s.speed = Math.max(Math.min(s.speed, 24), s.speed - take);
      s.scrub -= take;
    }
    // Faster than the wings can hold (a tailwind gone): it bleeds away.
    const top = TOP_SPEED * k;
    if (s.speed > top) s.speed = Math.max(top, s.speed - 60 * dt);
    s.speed = Math.max(s.speed, A ? lerp(17, A.brakeFloor, s.brake) : 17);
    s.boost = Math.max(0, s.boost - dt);
    if (s.speed < 27) s.pitch -= (27 - s.speed) * 0.055 * dt * (A ? 1 - s.brake : 1);

    // Dive-to-slingshot: banking kinetic energy in a steep fast dive and snapping smoothly up
    // rewards aerodynamic mastery with a surging wing-snap boost (still obeying STEP_CAP).
    s.slingshotCd = Math.max(0, s.slingshotCd - dt);
    const manualDive = !cmd.auto && !cmd.assist && cmd.allowSlingshot !== false;
    // The quicker bird banks a dive's speed sooner and from a shallower one.
    if (A && manualDive && s.pitch < -0.28 && s.speed > 46) s.diveCharge = Math.min(1, s.diveCharge + dt * A.sling * smoothstep(44, 78, s.speed));
    if (manualDive && s.pitch < -0.35 && s.speed > 55) {
      s.diveCharge = Math.min(1, s.diveCharge + dt * 1.15 * smoothstep(54, 88, s.speed));
    } else if (manualDive && s.diveCharge > 0.35 && s.slingshotCd <= 0 && s.pitch > -0.22 && cmd.y > 0.25 && s.pitch > s.prev.pitch + 0.002) {
      const power = s.diveCharge;
      s.surge = Math.min(s.surge + 18 + power * 20, Math.max(0, top - s.speed));
      s.surging = 0;
      s.boost = Math.max(s.boost, 2.5);
      s.breath = Math.min(1, s.breath + 0.25 * power);
      s.diveCharge = 0;
      s.slingshotCd = 4.5;
      s.events.push(['slingshot', { strength: clamp(power) }]);
    } else {
      s.diveCharge = Math.max(0, s.diveCharge - dt * (cmd.y > 0.2 ? 0.15 : 0.45));
    }
    if (A && s.slingshotCd > A.slingCd) s.slingshotCd = A.slingCd;

    // Rising air: gently in the breeze, hard when a gust comes through, hardly at all in the
    // lee of higher ground. Anything else that lifts (set from outside) adds to it.
    s.air = windAt(s.pos[0], s.pos[1], s.pos[2], now, surfaceAt);
    const lift = ridgeLiftAt(s.pos[0], s.pos[1], s.pos[2], surfaceAt, s.air);
    const more = api.lifts ? api.lifts(s.pos[0], s.pos[1], s.pos[2]) || 0 : 0;
    s.updraft = damp(s.updraft, lift + s.air.gust * smoothstep(90, 10, s.agl) * 2.2 + more, 2.4, dt);
    if (s.air.gust > 0.05) s.speed += s.air.gust * 3.2 * dt;

    // Look ahead and ease the nose up before the ground arrives.
    const f = forwardOf(s.yaw, s.pitch);
    let urgency = 0;
    for (const t of [0.22, 0.5, 0.95, 1.5]) {
      const d = s.speed * t;
      const x = s.pos[0] + f[0] * d, z = s.pos[2] + f[2] * d;
      const y = s.pos[1] + f[1] * d;
      const need = surfaceAt(x, z) + (cmd.y < -0.5 || cmd.assist ? 1.6 : 4.5) + t * (cmd.assist ? 1 : 5);
      urgency = Math.max(urgency, clamp((need - y) / (14 + t * 34)) * (1.5 - t * 0.55));
    }
    s.pitch += urgency * 3.1 * dt;
    s.wall = Math.max(0, s.wall - dt);
    steerClear(dt, cmd);
    // The air thins at 4.3 km, or 1.9 km over the ground where the far lands stand higher than that.
    const lid = Math.max(4300 + 4200 * windward, Math.max(surfaceAt(s.pos[0], s.pos[2]), surfaceAt(s.pos[0] + f[0] * s.speed * 1.5, s.pos[2] + f[2] * s.speed * 1.5)) + 1900);
    if (s.pos[1] > lid) s.pitch -= smoothstep(lid, lid + 900, s.pos[1]) * 1.6 * dt;
    s.pitch = clamp(s.pitch, -1.36, 1.22);

    // Move.
    s.kick = Math.max(0, s.kick - 30 * dt);
    s.hop = damp(s.hop, s.kick, 18, dt);
    const fw = forwardOf(s.yaw, s.pitch);
    const side = [Math.cos(s.yaw) * sidestep, 0, Math.sin(s.yaw) * sidestep];
    const path = [
      fw[0] * s.speed + side[0] + wind[0] * 1.2,
      fw[1] * s.speed + s.updraft + s.hop - Math.max(32 - s.speed, 0) * 0.35 * (A ? 1 - A.brakeFloat * s.brake : 1),
      fw[2] * s.speed + side[2] + wind[1] * 1.2,
    ];
    const { v, touch } = bend(dt, path, obstacles);
    if (touch && touch.press > 0) {
      if (!s.wall && touch.into > 9 && touch.press > 0.25) strike(touch);
      // Scraping along costs a little all the while.
      if (touch.into > 6) s.speed = Math.max(Math.min(s.speed, 24), s.speed - Math.min(40, touch.into * 0.5) * touch.press * dt);
      heed(dt, touch, v, side);
    }
    // Whatever is asking, the nose and the heading only come round so fast.
    s.pitch = toward(s.prev.pitch, s.pitch, (A ? A.pitchCap : 5) * dt);
    s.yaw = turnToward(s.prev.yaw, s.yaw, (A ? A.yawCap : 3.4) * dt);
    const y0 = s.pos[1];
    advance(dt, v);
    // Whatever lift the ground gave beyond what was foreseen is momentum too: it dies away.
    s.cush = clamp((s.pos[1] - y0) / dt - path[1], s.cush, Math.max(28, s.speed * 0.9));
    s.speed = clamp(s.speed, speedWas - STEP_CAP, speedWas + STEP_CAP);

    // Wingbeats: strong when asked, lazy and occasional while gliding.
    s.glideTimer -= dt;
    if (s.glideTimer < -1.9) s.glideTimer = 5 + ((Math.abs(s.pos[0]) % 7) + (s.speed % 3));
    plunging = false;
    const lazy = s.glideTimer < 0 && s.tuck < 0.2 && Math.abs(s.pitch) < 0.3 && s.speed < 62;
    const amp = powering ? 1 : lazy ? 0.48 : 0.045;
    s.flapAmp = damp(s.flapAmp, amp * (1 - s.tuck), powering ? 13 : 3, dt);
    s.flapEffort = damp(s.flapEffort, powering ? 1 : 0, 6, dt);
    const before = s.flapPhase;
    s.flapPhase += stroking ? (stroke - previousStroke) * TAU : dt * TAU * (cmd.flap ? 2.15 : 1.15);
    const downstroke = stroking && previousStroke < 0.18 && stroke >= 0.18;
    const ambientBeat = !stroking && (lazy || cmd.flap) && Math.floor(before / TAU) !== Math.floor(s.flapPhase / TAU) && s.flapAmp > 0.3;
    if (downstroke || ambientBeat) {
      s.events.push(['flap', { strength: s.flapAmp }]);
    }
  }

  // The bird being carried along a path (setting down), with its wings working as asked.
  function guide(dt, { pos, yaw, pitch, speed, flap }) {
    s.prev = snapshot();
    s.pos = pos;
    Object.assign(s, { yaw, pitch, speed, roll: damp(s.roll, 0, 5, dt), spin: 0, spinDir: 0, tuck: damp(s.tuck, 0, 8, dt), skim: 0 });
    settle();
    s.agl = pos[1] - surfaceAt(pos[0], pos[2]);
    s.flapAmp = damp(s.flapAmp, flap, 7, dt);
    s.flapEffort = damp(s.flapEffort, flap, 6, dt);
    s.flapPhase += dt * TAU * 2.4;
  }

  // A burst of wind, from flying through one of the old rings. It arrives over half a second.
  function surge() {
    s.surge = Math.min(s.surge + SURGE, Math.max(0, TOP_SPEED * (1 + FLOW_GAIN * clamp(s.flow || 0)) - s.speed));
    s.surging = 0;
    s.boost = 4;
  }

  // An external air blast or near-miss wake (e.g. a rend shock front): pushes the bird without harm.
  function push(dx, dy, dz) {
    const f = forwardOf(s.yaw, s.pitch);
    const right = [Math.cos(s.yaw), 0, -Math.sin(s.yaw)];
    const along = dx * f[0] + dy * f[1] + dz * f[2];
    const side = dx * right[0] + dz * right[2];
    s.speed = clamp(s.speed + along * 0.45, 16, TOP_SPEED * 1.35);
    s.pitch = clamp(s.pitch + clamp(dy * 0.012, -0.25, 0.28), -0.95, 0.95);
    s.roll = clamp(s.roll + clamp(side * 0.025, -0.45, 0.45), -1.25, 1.25);
    s.pos[0] += clamp(dx * 0.08, -4, 4);
    s.pos[1] = Math.max(s.pos[1] + clamp(dy * 0.08, -2, 5), surfaceAt(s.pos[0], s.pos[2]) + CLEAR);
    s.pos[2] += clamp(dz * 0.08, -4, 4);
  }

  // Smoothed pose between the last two ticks, for drawing.
  function pose(alpha) {
    const a = s.prev || snapshot(), b = snapshot();
    const mix = (k) => a[k] + (b[k] - a[k]) * alpha;
    const yaw = a.yaw + angleDelta(a.yaw, b.yaw) * alpha;
    const pitch = mix('pitch');
    const roll = a.roll + angleDelta(a.roll, b.roll) * alpha;
    return {
      pos: [0, 1, 2].map((i) => a.pos[i] + (b.pos[i] - a.pos[i]) * alpha),
      yaw, pitch, roll,
      quat: Q.euler(yaw, pitch, roll),
      flapPhase: mix('flapPhase'), flapAmp: mix('flapAmp'), tuck: mix('tuck'), sprint: s.sprint, brake: s.brake,
    };
  }

  // A calm hand on the controls, for the title screen and for drifting.
  function autopilot(t) {
    const f = forwardOf(s.yaw, 0);
    const want = Math.max(land.surfaceAt(s.pos[0] + f[0] * 140, s.pos[2] + f[2] * 140), land.surfaceAt(s.pos[0] + f[0] * 420, s.pos[2] + f[2] * 420), 0) + 85;
    let turn = Math.sin(t * 0.071) * 0.22 + Math.sin(t * 0.033 + 2) * 0.17;
    const reach = 330;
    const probe = (off) => {
      const d = forwardOf(s.yaw + off, 0);
      return land.surfaceAt(s.pos[0] + d[0] * reach, s.pos[2] + d[2] * reach);
    };
    const mid = probe(0);
    if (mid > s.pos[1] - 30) turn += probe(0.7) < probe(-0.7) ? 0.6 : -0.6;
    const climb = clamp((want - s.pos[1]) / 130, -0.5, 0.7);
    return { x: clamp(turn, -0.75, 0.75), y: clamp((climb - s.pitch) * 2, -0.7, 0.8), flap: s.speed < 36 || climb > 0.4, dive: false, auto: true };
  }

  place({ x: 0, y: 120, z: 0 });
  return Object.assign(api, { update, pose, place, guide, surge, push, autopilot, drain: () => s.events.splice(0) });
}
