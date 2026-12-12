// @ts-check
// One traveller through the air, across the ground, and under the sea.
// Inside, the ground form still answers to 'human'.
import { createMount, PACE } from './mount.js';
import { openLead, openWaterAt } from '../world/ice-map.js';
import { createSwimmer, SWIM_ENTRY } from './swimming.js';
import { CUT, strokeAt, strokeAhead } from '../world/carving.js';
import { forwardOf } from './flight.js';
import { createRng, hashInts } from '../core/rng.js';
import { assertNever } from '../core/assert.js';
import { clamp, lerp, smoothstep, TAU, V, wrap } from '../core/math.js';

/** @typedef {import('../types/core.d.ts').Vec2} Vec2 */
/** @typedef {import('../types/core.d.ts').Vec3} Vec3 */
/** @typedef {import('../types/traveller.d.ts').TravellerForm} TravellerForm */
/** @typedef {import('../types/traveller.d.ts').LandingIntent} LandingIntent */
/** @typedef {import('../types/traveller.d.ts').LandingSpot} LandingSpot */
/** @typedef {import('../types/traveller.d.ts').LandingState} LandingState */
/** @typedef {import('../types/traveller.d.ts').LaunchState} LaunchState */
/** @typedef {import('../types/traveller.d.ts').SwoopState} SwoopState */
/** @typedef {import('../types/traveller.d.ts').CaughtState} CaughtState */
/** @typedef {import('../types/traveller.d.ts').LocomotionState} LocomotionState */
/** @typedef {import('../types/traveller.d.ts').TravellerUpdateOpts} TravellerUpdateOpts */
/** @typedef {import('../types/traveller.d.ts').TravellerExtension} TravellerExtension */

/** @param {number} a @param {number} b */
const turnTo = (a, b) => wrap(b - a);
const TAKEN = 1.9;      // seconds from being caught until you wake somewhere else
const OVER = 4.3;       // and until the dark has lifted
const NEAR = 80;        // metres above the land from which the bird can set straight down
const RUN_IN = 40;      // m/s: the most of the bird's speed the hooves can take up as they touch
const WINGS = 180;      // m/s: the most of a run the wings can take up as they open
const PUSH_OFF = 0.18;  // seconds to gather the hindquarters and spring into the first stroke

/**
 * @param {{ land: any, flight: any, camera: any, effects: any, seed: number }} deps
 */
export function createTraveller({ land, flight, camera, effects, seed }) {
  const walker = createMount(land);
  const swimmer = createSwimmer(land);
  /** @type {Vec2} */
  const swimLook = [0, 0];
  const rng = createRng(hashInts(seed, 0x7a5e));
  /** @type {LocomotionState} */
  let loco = { tag: 'bird', swoop: null, lift: 0, launch: null };
  /** @type {TravellerExtension | null} */
  let ext = null;

  /** @type {any} */
  const t = {
    /** @returns {TravellerForm} */
    get form() { return loco.tag; },
    /** @param {TravellerForm} next */
    set form(next) {
      if (next === loco.tag) return;
      if (next === 'human') loco = { tag: 'human', appear: 1 };
      else if (next === 'dolphin') loco = { tag: 'dolphin', leap: null };
      else if (next === 'bird') loco = { tag: 'bird', swoop: null, lift: 0, launch: null };
    },
    get swoop() { return loco.tag === 'bird' ? loco.swoop : null; },
    /** @param {SwoopState | null} v */
    set swoop(v) { if (loco.tag === 'bird') loco.swoop = v; },
    get landing() { return loco.tag === 'landing' ? loco.landing : null; },
    /** @param {LandingState | null} v */
    set landing(v) {
      if (v) loco = { tag: 'landing', landing: v };
      else if (loco.tag === 'landing') loco = { tag: 'bird', swoop: null, lift: 0, launch: null };
    },
    get launch() { return loco.tag === 'bird' ? loco.launch : null; },
    /** @param {LaunchState | null} v */
    set launch(v) { if (loco.tag === 'bird') loco.launch = v; },
    get lift() { return loco.tag === 'bird' ? loco.lift : 0; },
    /** @param {number} v */
    set lift(v) { if (loco.tag === 'bird') loco.lift = v; },
    get appear() { return loco.tag === 'human' ? loco.appear : 0; },
    /** @param {number} v */
    set appear(v) { if (loco.tag === 'human') loco.appear = v; },
    look: { yaw: 0, pitch: -0.12 },
    /** @type {CaughtState | null} */
    caught: null,
    singing: false,
    /** @type {Array<[string, any?]>} */
    events: [],
    handoff: true,                      // off only to judge what momentum adds
    guide: true,                        // off only to judge what the carved curve does
    seed42: seed === 42,
    looked: 9,                          // seconds since the eyes were last turned by hand
  };

  // A scatter of down and light where one shape becomes the other.
  /** @param {readonly number[]} at @param {number} heading @param {number} speed */
  function burst(at, heading, speed) {
    const forward = [Math.sin(heading), -Math.cos(heading)];
    const carried = Math.min(speed * 0.62, 42);
    for (let i = 0; i < 90; i++) {
      const a = rng() * TAU, u = rng() * 2 - 1, r = Math.sqrt(1 - u * u);
      const k = 1.2 + rng() * 3.4;
      const across = Math.cos(a) * r, along = Math.sin(a) * r;
      const p = [
        at[0] - forward[1] * across * 1.15 + forward[0] * along * 0.4,
        at[1] + u * 0.42,
        at[2] + forward[0] * across * 1.15 + forward[1] * along * 0.4,
      ];
      const v = [forward[0] * (carried + along) - forward[1] * across * k, u * 1.8 + 1.3, forward[1] * (carried + along) + forward[0] * across * k];
      effects.emit(p, v, rng() < 0.55 ? [1.0, 0.84, 0.56] : [0.93, 0.95, 1.0], 0.035 + rng() * 0.075, 0.55 + rng() * 0.65);
    }
  }

  /** @param {number} x @param {number} z @returns {number} */
  const ground = (x, z) => land.footingAt?.(x, z) ?? land.heightAt(x, z);

  /** @param {string} kind @param {readonly number[]} from @param {readonly number[]} to @param {readonly number[]} velocity */
  function splash(kind, from, to, velocity) {
    const u = to[1] === from[1] ? 1 : clamp(-from[1] / (to[1] - from[1]));
    const pos = [lerp(from[0], to[0], u), 0, lerp(from[2], to[2], u)];
    t.events.push(['splash', { kind, pos, velocity: [...velocity], strength: clamp(V.len(velocity) / 58, 0.18, 1) }]);
  }

  // Somewhere just ahead gentle enough to stand (not to swim), with nothing in the way of
  // reaching it. Failing that, findSpot looks wider, and takes water only for want of land.
  /** @returns {LandingSpot | null} */
  function closeSpot() {
    const s = flight.state;
    const above = s.pos[1] - Math.max(ground(s.pos[0], s.pos[2]), 0);
    if (above > NEAR) return null;
    const reach = clamp(s.speed * 0.4, 9, 26) + above * 0.4;
    const fx = Math.sin(s.yaw), fz = -Math.cos(s.yaw);
    for (const [ahead, side] of [[1, 0], [0.65, 0], [1.45, 0], [1, -0.5], [1, 0.5], [2.1, 0], [0.35, 0], [1.5, -0.9], [1.5, 0.9], [2.8, 0]]) {
      const x = s.pos[0] + (fx * ahead - fz * side) * reach, z = s.pos[2] + (fz * ahead + fx * side) * reach;
      const h = ground(x, z);
      if (h < -1.3) continue;
      const slope = Math.hypot(ground(x + 1.5, z) - ground(x - 1.5, z), ground(x, z + 1.5) - ground(x, z - 1.5)) / 3;
      if (slope > 1.05 || !clearTo({ x, z, h })) continue;
      return { x, z, h };
    }
    return null;
  }

  // Whether the way down to a spot is open air.
  /** @param {LandingSpot} spot */
  function clearTo(spot) {
    const p = flight.state.pos, to = Math.max(spot.h, -1.1) + 1.45;
    for (let i = 1; i < 8; i++) {
      const u = i / 8;
      if (ground(lerp(p[0], spot.x, u), lerp(p[2], spot.z, u)) > lerp(p[1], to, u) + 2) return false;
    }
    return true;
  }

  // The best place to come down within reach, looking outward from where the bird would
  // naturally arrive. There is always one: gentle ground first, then passable ground, then
  // the water, and on a bare mountainside the flattest there is.
  /** @param {number | null} [far] @returns {LandingSpot} */
  function findSpot(far = null) {
    const s = flight.state;
    const above = s.pos[1] - Math.max(ground(s.pos[0], s.pos[2]), 0);
    const ahead = far ?? clamp(above * 0.8 + s.speed * 1.1, 60, 470);
    const cx = s.pos[0] + Math.sin(s.yaw) * ahead, cz = s.pos[2] - Math.cos(s.yaw) * ahead;
    /** @type {Array<[number, number, number]>} */
    const places = [];
    for (const r of [0, 16, 34, 56, 85, 125, 180, 260]) {
      const n = r ? Math.min(14, 6 + Math.round(r / 24)) : 1;
      for (let i = 0; i < n; i++) {
        const a = s.yaw + (i / n) * TAU;
        places.push([cx + Math.sin(a) * r, cz - Math.cos(a) * r, r]);
      }
    }
    const asks = places.flatMap(([x, z]) => [[x, z], [x + 1.5, z], [x - 1.5, z], [x, z + 1.5], [x, z - 1.5]]);
    /** @type {number[]} */
    const heights = land.query(asks, 2, true).map((/** @type {{ h: number }} */ q, /** @type {number} */ i) => q.h - (land.cutAt?.(asks[i][0], asks[i][1]) ?? 0));
    /** @type {LandingSpot | null} */
    let best = null;
    for (let i = 0; i < places.length; i++) {
      const [x, z, r] = places[i];
      const [h, e, w, n, o] = heights.slice(i * 5, i * 5 + 5);
      const slope = Math.hypot(e - w, n - o) / 3;
      const dry = h >= -0.6;
      const rank = dry && slope <= 0.55 ? 0 : dry && slope <= 1.05 ? 1 : !dry ? 2 : 3;
      const off = Math.abs(turnTo(s.yaw, Math.atan2(x - s.pos[0], -(z - s.pos[2]))));
      const cost = rank * 100 + r / 90 + off * 1.5 + (rank === 3 ? slope * 4 : rank === 2 ? 0 : slope);
      if (!best || cost < (best.cost ?? Infinity)) best = { x, z, h, cost, rank };
    }
    return best || { x: cx, z: cz, h: ground(cx, cz) };
  }

  // What the traveller means to do on touching down: run on, trot out, or halt.
  /** @param {any} cmd @param {LandingIntent} was @returns {LandingIntent} */
  const intent = (cmd, was) => (cmd.run ? 'gallop' : cmd.y > 0.3 ? 'canter' : cmd.y < -0.3 ? 'halt' : was);
  /** @param {LandingState} L */
  const pace = (L) => (L.intent === 'gallop' ? clamp(L.speed0 * 0.45, 13, RUN_IN) : L.intent === 'canter' ? PACE.canter : L.intent === 'halt' ? 0 : PACE.trot);
  /** @param {LandingState} L */
  const touching = (L) => (!t.handoff ? 0 : L.spot.h <= SWIM_ENTRY ? clamp(L.speed0 * 0.72, 13, 52) : pace(L));

  /** @param {LandingSpot} spot @param {any} cmd */
  function setDown(spot, cmd) {
    if (spot.h <= SWIM_ENTRY && ext?.canDive?.() === false) {
      if (loco.tag === 'bird') loco.swoop = null;
      return;
    }
    const s = flight.state;
    /** @type {Vec3} */
    const p0 = [s.pos[0], s.pos[1], s.pos[2]];
    if (spot.h <= SWIM_ENTRY && !openWaterAt(land, spot.x, spot.z)) {
      const lead = openLead(land, spot.x, spot.z, s.yaw);
      spot = lead ? { ...lead, h: ground(lead.x, lead.z) } : { ...spot, h: 0 };
    }
    const wet = spot.h <= SWIM_ENTRY;
    /** @type {Vec3} */
    const p1 = [spot.x, wet ? -0.85 : Math.max(spot.h, -1.1) + 1.45, spot.z];
    const d = V.dist(p0, p1);
    /** @type {LandingState} */
    const L = { t: 0, T: 0, p0, p1, spot, wet, yaw0: s.yaw, pitch0: s.pitch, speed0: s.speed, intent: intent(cmd, 'trot'), yaw: 0, v0: [0, 0, 0] };
    const end = Math.max(touching(L), 3);
    // Long enough, too, that the speed comes off no faster than it may.
    L.T = Math.max(clamp((2 * d) / (Math.min(s.speed, 38) + end), 0.75, 2.5), (s.speed - Math.max(end, 4)) / 125);
    if (spot.heading !== undefined) {
      L.T = clamp(d / 77, 1.15, 5.2);
      L.intent = 'halt';
    }
    L.yaw = Math.atan2(p1[0] - p0[0], -(p1[2] - p0[2]));
    L.v0 = V.scale(forwardOf(s.yaw, s.pitch), Math.min(s.speed, (d / L.T) * 1.8));
    loco = { tag: 'landing', landing: L };
    t.events.push(['approach', { duration: L.T }]);
  }

  // F: set down. Straight there if a place lies just ahead; otherwise a long swoop to one.
  /** @param {any} cmd */
  function comeDown(cmd) {
    const perch = ext?.perch?.();
    if (perch) {
      setDown(perch, cmd);
      return;
    }
    // Over open sea, take the water just ahead instead of searching out a distant shore.
    const { pos, yaw, speed } = flight.state;
    if (ext?.canDive?.() !== false && land.heightAt(pos[0], pos[2]) <= SWIM_ENTRY) {
      const ahead = clamp(pos[1] * 0.7 + speed * 0.65, 12, 390);
      const x = pos[0] + Math.sin(yaw) * ahead, z = pos[2] - Math.cos(yaw) * ahead;
      const spot = { x, z, h: land.heightAt(x, z) };
      if (spot.h <= SWIM_ENTRY && clearTo(spot)) {
        if (pos[1] <= NEAR) setDown(spot, cmd);
        else if (loco.tag === 'bird') loco.swoop = { spot, t: 0, again: 0, stale: false };
        return;
      }
    }
    const spot = closeSpot();
    if (spot) setDown(spot, cmd);
    else if (loco.tag === 'bird') loco.swoop = { spot: findSpot(), t: 0, again: 0, stale: false };
  }

  // Coming down from high up. It is still flight, with the same air and the same walls: the
  // bird is only leaned toward the place. Turning swings the approach to somewhere else.
  /** @param {SwoopState} w @param {number} dt @param {any} cmd @param {any[]} obstacles @param {number} simTime */
  function swoop(w, dt, cmd, obstacles, simTime) {
    const s = flight.state;
    w.t += dt;
    w.again -= dt;
    const hand = !cmd.auto && Math.abs(cmd.x) > 0.25;
    if (hand) w.stale = true;
    else if (w.stale) {
      // The rein let go: look once for a place the way the bird now heads. (Looking reads
      // heights back from the GPU, so it is not done every tick.)
      w.spot = findSpot();
      w.stale = false;
      w.again = 0.6;
    }
    const D = Math.hypot(w.spot.x - s.pos[0], w.spot.z - s.pos[2]);
    const H = s.pos[1] - (Math.max(w.spot.h, -1.1) + 1.45);
    const dir = Math.atan2(w.spot.x - s.pos[0], -(w.spot.z - s.pos[2]));
    const off = turnTo(s.yaw, dir);
    // Close and low: the last few metres. After long enough, from wherever this is.
    const close = D < 75 && D > 8 && H < 34 && Math.abs(off) < 0.7 && clearTo(w.spot);
    if (!hand && (close || (w.t > 15 && D > 8 && Math.abs(off) < 0.9))) { setDown(w.spot, cmd); return; }
    // Over it with height still to lose, or past it: choose again, further on.
    if (!hand && w.again <= 0 && D < Math.max(32, Math.min(H * 0.5, 200)) && (H >= 34 || Math.abs(off) >= 0.7)) {
      w.spot = findSpot(w.t > 13 ? 55 : null);
      w.again = 0.6;
    }
    // Down toward it, but no steeper than will clear whatever stands between. While the
    // player is turning, simply down and along the way the bird points.
    const tx = hand ? s.pos[0] + Math.sin(s.yaw) * 220 : w.spot.x, tz = hand ? s.pos[2] - Math.cos(s.yaw) * 220 : w.spot.z;
    const far = hand ? 220 : D, drop = hand ? s.pos[1] - Math.max(ground(tx, tz), 0) - 3 : H;
    let glidePath = clamp(-Math.atan2(drop - 9, Math.max(far - 28, 12)), -1.15, 0.3);
    for (const u of [0.12, 0.25, 0.45, 0.7]) {
      const over = Math.max(ground(lerp(s.pos[0], tx, u), lerp(s.pos[2], tz, u)), 0) + 7;
      glidePath = Math.max(glidePath, Math.min(0.6, Math.atan2(over - s.pos[1], Math.max(far * u, 12))));
    }
    flight.update(dt, {
      ...cmd, y: 0, flap: false, dive: false, auto: true, x: hand ? cmd.x : clamp(off * 1.2, -1, 1),
      assist: { yaw: dir, turn: hand ? 0 : 1.5, pitch: glidePath, speed: clamp(30 + far * 0.09 + Math.max(drop, 0) * 0.1, 32, 88) },
    }, obstacles, simTime);
  }

  /** @param {LandingState} L @param {number} dt @param {any} cmd */
  function glide(L, dt, cmd) {
    L.t += dt;
    if (L.spot.heading === undefined) L.intent = intent(cmd, L.intent);
    const k = clamp(L.t / L.T);
    const end = touching(L);
    const v1 = [Math.sin(L.yaw) * Math.max(end, 2.5), L.wet ? -end * 0.35 : -1.4, -Math.cos(L.yaw) * Math.max(end, 2.5)];
    const k2 = k * k, k3 = k2 * k;
    /** @type {Vec3} */
    const pos = [
      (2 * k3 - 3 * k2 + 1) * L.p0[0] + (k3 - 2 * k2 + k) * L.T * L.v0[0] + (-2 * k3 + 3 * k2) * L.p1[0] + (k3 - k2) * L.T * v1[0],
      (2 * k3 - 3 * k2 + 1) * L.p0[1] + (k3 - 2 * k2 + k) * L.T * L.v0[1] + (-2 * k3 + 3 * k2) * L.p1[1] + (k3 - k2) * L.T * v1[1],
      (2 * k3 - 3 * k2 + 1) * L.p0[2] + (k3 - 2 * k2 + k) * L.T * L.v0[2] + (-2 * k3 + 3 * k2) * L.p1[2] + (k3 - k2) * L.T * v1[2],
    ];
    // Over the ground, rounding the meeting off so that nothing kinks.
    const h = ground(pos[0], pos[2]);
    const floor = (L.wet ? h : Math.max(h, -1.1)) + 1.2 + (1 - k) * 0.5;
    const round = 3.5 * (1 - k) + 0.3;
    pos[1] = (pos[1] + floor + Math.hypot(pos[1] - floor, round)) / 2;
    const yaw = L.yaw0 + turnTo(L.yaw0, L.yaw) * smoothstep(0, 0.5, k)
      + turnTo(L.yaw, L.spot.heading ?? L.yaw) * smoothstep(0.46, 0.97, k);
    // A skim stays flat; a halt rears back hard against the air.
    const flare = L.intent === 'halt' ? 0.75 : L.intent === 'gallop' ? 0.12 : 0.42;
    const pitch = L.wet ? lerp(L.pitch0, -0.42, smoothstep(0, 0.6, k)) : k < 0.6 ? lerp(L.pitch0, -0.18, smoothstep(0, 0.4, k)) : lerp(-0.18, flare, smoothstep(0.6, 0.95, k));
    const before = flight.state.pos;
    flight.guide(dt, { pos, yaw, pitch, speed: lerp(L.speed0, Math.max(end, 4), k), flap: k > 0.55 && L.intent !== 'gallop' ? 1 : 0.12 });
    if (L.wet && before[1] >= 0 && pos[1] < 0) {
      const velocity = V.scale(V.sub(pos, before), 1 / dt);
      const angle = Math.atan2(velocity[1], Math.hypot(velocity[0], velocity[2]));
      if (dive({ x: pos[0], y: pos[1], z: pos[2], yaw, pitch: angle, speed: V.len(velocity), fromAir: true })) {
        splash('entry', before, pos, velocity);
        return;
      }
    }
    if (k >= 1) arrive(L.spot.x, L.spot.z, yaw, { speed: end });
  }

  // Four hooves on the ground at (x, z), still carrying whatever speed was brought.
  /** @param {number} x @param {number} z @param {number} heading @param {{ quiet?: boolean, speed?: number }} [opts] */
  function arrive(x, z, heading, { quiet = false, speed = 0 } = {}) {
    if (ground(x, z) <= SWIM_ENTRY && dive({ x, z, yaw: heading, pitch: -0.45, speed: Math.max(13, speed), quiet })) return;
    walker.place({ x, z, heading, speed });
    // The feet and much of the body are already there on first contact.
    loco = { tag: 'human', appear: quiet ? 1 : 0.70 };
    t.look.yaw = heading;
    t.look.pitch = -0.1;
    camera.blend(quiet ? 0.01 : speed > 8 ? 0.55 : 1.0);
    if (quiet) return;
    burst([walker.state.x, walker.state.y + 1.0, walker.state.z], heading, speed);
    t.events.push(['transform', { to: 'human', surface: walker.state.surface, speed }]);
  }

  /** @param {any} opts */
  function dive({ quiet = false, crossing = false, ...at }) {
    if (ext?.canDive?.() === false) return false;
    if (!swimmer.place(/** @type {any} */ (at))) return false;
    t.setSinging(false);
    loco = { tag: 'dolphin', leap: null };
    swimLook[0] = swimLook[1] = 0;
    if (quiet) camera.snap();
    else {
      camera.blend(0.55, crossing || !!at.fromAir);
      t.events.push(['transform', { to: 'dolphin' }]);
    }
    ext?.onDive?.();
    return true;
  }

  /** @param {{ tag: 'dolphin', leap: import('../types/traveller.d.ts').LeapState | null }} state @param {number} dt @param {any} cmd @param {any} mantle @param {any} foldedPosition @param {any} gardenContact @param {any} reef */
  function swim(state, dt, cmd, mantle, foldedPosition, gardenContact, reef) {
    const s = swimmer.state;
    if (state.leap) {
      const before = s.pos;
      swimmer.leap(dt, state.leap.velocity);
      state.leap.t += dt;
      if (before[1] < 0 && s.pos[1] >= 0) splash('breach', before, s.pos, state.leap.velocity);
      if (state.leap.t >= 0.36) {
        const launchSpeed = s.speed > 12 ? Math.max(s.speed * 1.45, 34) : s.speed;
        // The first bird pose continues the ballistic arc. The wings pay in the extra speed.
        flight.place({
          x: s.pos[0], y: s.pos[1], z: s.pos[2], yaw: s.course,
          pitch: s.pitch, roll: s.roll, speed: s.speed, surge: launchSpeed - s.speed,
        });
        loco = { tag: 'bird', swoop: null, lift: 1.0, launch: null };
        t.look.yaw = s.course;
        camera.blend(0.55, true);
        burst(s.pos, s.course, launchSpeed);
        t.events.push(['transform', { to: 'bird' }]);
        if (s.speed > 12) t.events.push(['launch', { strength: clamp(s.speed / 24, 0.45, 1) }]);
      }
      return;
    }
    if (cmd.glance) {
      swimLook[0] = clamp(swimLook[0] + cmd.glance[0], -Math.PI, Math.PI);
      swimLook[1] = clamp(swimLook[1] + cmd.glance[1], -1.25, 1.25);
    } else {
      const centre = Math.exp(-3.5 * dt);
      swimLook[0] *= centre;
      swimLook[1] *= centre;
    }
    const out = swimmer.update(dt, cmd, mantle, foldedPosition, gardenContact, reef);
    if (out === 'shore') { arrive(s.pos[0], s.pos[2], s.yaw, { speed: clamp(s.speed * 0.6, 3, 18) }); return; }
    if (out === 'breach') {
      state.leap = { t: 0, velocity: V.scale(forwardOf(s.course, s.pitch), s.speed) };
      camera.blend(0.32, true);
    }
  }

  function takeWing() {
    const w = walker.state;
    const at = [w.x, Math.max(w.y, 0) + 1.9, w.z];
    const v = Math.max(0, w.speed);
    const running = t.handoff && v > 3;
    // A gallop carries straight into the first wingbeat, off the slope it was on.
    const yaw = running ? w.heading : t.look.yaw;
    const pitch = running && v > 7 ? clamp(0.3 + w.slope * 0.8 + w.vy * 0.025, 0.12, 0.62) : 0.55;
    const speed = running ? clamp(v * 1.55 + 7, 23, WINGS) : 23;
    // The hooves keep the pace they had while the old shape gathers, though never more than
    // the wings set off with, so that it cannot run out from under them.
    const level = speed * Math.cos(pitch), onward = clamp(w.speed, -level, level);
    /** @type {LaunchState | null} */
    const launch = w.onGround ? {
      t: 0, from: walker.pose(1), run: [Math.sin(w.heading) * onward, -Math.cos(w.heading) * onward],
      was: 0, carried: 0,
    } : null;
    flight.place({ x: at[0], y: at[1], z: at[2], yaw, pitch, speed });
    t.look.yaw = yaw;
    loco = { tag: 'bird', swoop: null, lift: 1.8, launch };
    t.setSinging(false);
    camera.snap();
    camera.blend(running ? 0.6 : 0.9);
    burst([at[0], at[1] - 0.6, at[2]], yaw, speed);
    t.events.push(['transform', { to: 'bird' }]);
  }

  /** @param {boolean} on */
  t.setSinging = (on) => {
    if (t.singing === on) return;
    t.singing = on;
    t.events.push(['song', { on }]);
  };

  /** Registers an optional mode extension (e.g. Hunt) without mutating traveller methods. @param {TravellerExtension | null} next */
  t.setExtension = (next) => { ext = next; };

  /** Enters the ground form cleanly (used when shifting into a worn ground body). */
  t.setGroundForm = () => { loco = { tag: 'human', appear: 1 }; };

  // Something has you.
  /** @param {string} by */
  t.seize = (by) => {
    if (t.caught) return false;
    if (ext?.canSeize && !ext.canSeize(by)) return false;
    t.caught = { t: 0, by, moved: false };
    if (loco.tag === 'bird') {
      loco.swoop = null;
      loco.launch = null;
    }
    if (loco.tag === 'human') walker.hold('hurt', 2.6);
    t.setSinging(false);
    t.events.push(['caught', { by }]);
    ext?.onSeized?.(by);
    return true;
  };

  // You wake on the wing, somewhere else.
  /** @param {any} spot */
  t.wake = (spot) => {
    ext?.onWake?.();
    loco = { tag: 'bird', swoop: null, lift: 0, launch: null };
    flight.place(spot);
    camera.snap();
  };

  // How far the dark has closed, 0..1.
  t.dark = () => {
    const c = t.caught;
    if (!c) return 0;
    return c.t < 0.75 ? smoothstep(0, 0.75, c.t) : c.t < 2.2 ? 1 : 1 - smoothstep(2.2, OVER, c.t);
  };

  /** @param {{ tag: 'human', appear: number }} state @param {number} dt @param {any} cmd @param {boolean} held @param {Vec2} look @param {boolean} locked @param {any[]} blockers */
  function stepGround(state, dt, cmd, held, look, locked, blockers) {
    // Look around: the pointer or a stick turns the eyes; without either, A and D do.
    // (cmd.agile: a mode whose mouse turns the eyes whether or not the pointer is held, so A and D
    // are always the rein. Unbound sends it, src/unbound/controls; nothing else does.)
    const strafe = locked || cmd.lookX || cmd.agile ? cmd.x : 0;
    const turnedByHand = Math.abs(look[0]) + Math.abs(look[1]) > 0.5 || cmd.lookX || cmd.lookY || (!locked && !cmd.agile && Math.abs(cmd.x) > 0.1);
    t.looked = turnedByHand ? 0 : t.looked + dt;
    let within = 0;
    /** @type {number | null} */
    let path = null; // how far into the carved cut, and which way it runs
    if (!held) {
      t.look.yaw += look[0] * 0.0024 + (cmd.lookX || 0) * dt * 2.6 + (locked || cmd.lookX || cmd.agile ? 0 : cmd.x * dt * 1.9);
      t.look.pitch = clamp(t.look.pitch - look[1] * 0.002 - (cmd.lookY || 0) * dt * 1.8, -1.2, 1.05);
      // In the carved cut, left alone, the horse keeps to the curve and the eyes go with
      // it; and while the curve comes round near the notch across the water, the eyes
      // leave the path and settle there.
      const cut = t.seed42 && t.guide && t.looked > 0.8 ? strokeAt(walker.state.x, walker.state.z) : null;
      within = cut ? cut.here * (1 - smoothstep(2.1, 3.6, Math.abs(cut.across))) : 0;
      if (within > 0.05) {
        path = strokeAhead(walker.state.x, walker.state.z, walker.state.heading);
        const gaze = Math.abs(turnTo(path, CUT.notch)) < 0.9 ? CUT.notch : path;
        t.look.yaw += turnTo(t.look.yaw, gaze) * Math.min(1, dt * 1.9 * within);
        t.look.pitch += (-0.07 - t.look.pitch) * Math.min(1, dt * 1.2 * within);
      }
      // Running, the eyes settle behind the ears on their own.
      const quick = smoothstep(2, 11, walker.state.speed) * (1 - within);
      if (t.looked > 1.1 && quick > 0) {
        t.look.yaw += turnTo(t.look.yaw, walker.state.heading) * Math.min(1, dt * 1.7 * quick);
        t.look.pitch += (-0.12 - t.look.pitch) * Math.min(1, dt * 0.7 * quick);
      }
    }
    state.appear = Math.min(1, state.appear + dt / 0.75);
    const legs = held ? {} : { x: strafe, y: cmd.y, run: cmd.run, jump: cmd.jump, lift: cmd.flap, crouch: cmd.crouch, sing: cmd.sing, agile: cmd.agile };
    walker.update(dt, legs, path === null ? t.look.yaw : t.look.yaw + turnTo(t.look.yaw, path) * smoothstep(0.05, 0.6, within), blockers);
    for (const [name, data] of /** @type {Array<[string, any]>} */ (walker.drain())) t.events.push([name, data]);
    const w = walker.state;
    if (!held && w.y <= -0.85 && ground(w.x, w.z) <= SWIM_ENTRY) {
      if (dive({ x: w.x, z: w.z, yaw: w.heading, speed: Math.max(8, Math.abs(w.speed)), crossing: true })) {
        const foot = [w.x, 0, w.z];
        splash('entry', foot, foot, [Math.sin(w.heading) * w.speed, Math.min(-0.6, w.vy), -Math.cos(w.heading) * w.speed]);
      }
      return;
    }
    const singing = !held && !!cmd.sing && walker.state.anim === 'sing';
    t.setSinging(singing);
    if (cmd.rollRight && !held) t.events.push(['read']);
  }

  /** @param {number} dt @param {any} cmd @param {TravellerUpdateOpts} [opts] */
  t.update = (dt, cmd, opts = {}) => {
    if (ext?.beforeUpdate) opts = ext.beforeUpdate(dt, cmd, opts);
    const { look = /** @type {Vec2} */ ([0, 0]), locked = false, blockers = [], obstacles = [], simTime = 0, mantle = null, foldedPosition = null, gardenContact = null, reef = null } = opts;
    if (loco.tag === 'bird' && loco.launch && (loco.launch.t += dt) >= PUSH_OFF) loco.launch = null;
    const c = t.caught;
    if (c) {
      c.t += dt;
      if (!c.moved && c.t >= TAKEN) {
        c.moved = true;
        t.events.push(['relocate', { by: c.by }]);
      }
      if (c.t >= OVER) t.caught = null;
    }
    if (ext?.active()) {
      ext.updateGround?.(dt, cmd, opts);
      return;
    }
    const held = Boolean(c && c.t < 3.2);
    const wasForm = loco.tag;

    if (cmd.transform && !held) {
      if (loco.tag === 'dolphin' && !loco.leap) swimmer.state.surfacing = !swimmer.state.surfacing;
      else if (loco.tag === 'human') takeWing();
      // A second press calls the swoop off.
      else if (loco.tag === 'bird' && loco.swoop) loco.swoop = null;
      else if (loco.tag === 'bird' && loco.lift < 0.6) comeDown(cmd);
    }
    // The wings fly from the tick of the press, so the hooves are carried on from it too.
    if (loco.tag === 'bird' && loco.launch) {
      loco.launch.was = loco.launch.carried;
      loco.launch.carried += dt;
    }

    switch (loco.tag) {
      case 'dolphin':
        swim(loco, dt, held ? {} : cmd, mantle, foldedPosition, gardenContact, reef);
        break;
      case 'landing':
        glide(loco.landing, dt, cmd);
        break;
      case 'bird':
        if (loco.swoop) {
          swoop(loco.swoop, dt, cmd, obstacles, simTime);
        } else {
          let wings = held ? { ...flight.autopilot(simTime) } : cmd;
          if (loco.lift > 0) {
            loco.lift -= dt;
            wings = { ...wings, flap: !loco.launch, y: Math.abs(wings.y) < 0.1 ? 0.16 : wings.y };
          }
          const s = flight.state;
          const before = s.pos;
          const plunge = !wings.auto && loco.lift <= 0 && (wings.dive || wings.y < -0.32 || s.pitch < -0.42) && ext?.canDive?.() !== false && ground(s.pos[0], s.pos[2]) <= SWIM_ENTRY;
          flight.update(dt, plunge ? { ...wings, plunge: true } : wings, obstacles, simTime);
          if (plunge && before[1] >= 0 && s.pos[1] <= 0 && !held) {
            const velocity = V.scale(V.sub(s.pos, before), 1 / dt);
            if (dive({ x: s.pos[0], y: s.pos[1], z: s.pos[2], yaw: s.yaw, pitch: Math.min(s.pitch, -0.2), roll: s.roll, speed: s.speed, fromAir: true })) {
              splash('entry', before, s.pos, velocity);
            }
          }
        }
        break;
      case 'human':
        stepGround(loco, dt, cmd, held, look, locked, blockers);
        break;
      default:
        assertNever(loco, 'LocomotionState');
    }
    ext?.afterUpdate?.(wasForm);
  };

  // The player's body, whatever its shape, as the rest of the world sees it.
  t.body = () => {
    if (ext?.active() && ext.body) return ext.body(t.look);
    switch (loco.tag) {
      case 'dolphin': {
        const { pos, yaw, pitch, roll, bed, speed, surfacing } = swimmer.state;
        return {
          form: 'dolphin', pos, x: pos[0], y: pos[1], z: pos[2], yaw, heading: yaw, pitch, roll, speed,
          agl: pos[1] - bed, depth: Math.max(0, -pos[1]), surfacing, swimming: pos[1] <= 0, surface: 'water', airborne: swimmer.state.airborne,
          crouch: false, singing: false, flapEffort: 0, tuck: 0, skim: smoothstep(2.4, 0.65, -pos[1]),
        };
      }
      case 'human': {
        const w = walker.state;
        return {
          form: 'human', pos: [w.x, w.y + 1.4, w.z], x: w.x, y: w.y, z: w.z, yaw: t.look.yaw, heading: w.heading, pitch: t.look.pitch,
          speed: Math.abs(w.speed), agl: 2, roll: w.lean, skim: 0, tuck: 0, flapEffort: 0, crouch: w.crouch, swimming: w.swimming, surface: w.surface,
          gait: w.gait, skid: w.skid,
          // How far past a flat gallop: 1 for each doubling of it, without end.
          run: w.onGround ? Math.log2(Math.max(1, Math.abs(w.speed) / 21)) : 0,
          airborne: !w.onGround && !w.swimming, singing: t.singing,
        };
      }
      case 'bird':
      case 'landing': {
        const s = flight.state;
        return {
          form: 'bird', pos: s.pos, x: s.pos[0], y: s.pos[1], z: s.pos[2], yaw: s.yaw, heading: s.yaw, pitch: s.pitch,
          speed: s.speed, agl: s.agl, roll: s.roll, skim: s.skim, tuck: s.tuck, flapEffort: s.flapEffort, crouch: false, swimming: false, surface: 'grass',
          breath: s.breath, winded: s.blown, sprint: s.sprint,
          // F was pressed and the bird is on its way down, by the long swoop or the last glide.
          landing: loco.tag === 'landing' || Boolean(loco.swoop),
        };
      }
      default:
        return assertNever(loco, 'LocomotionState');
    }
  };

  /** @param {number} alpha */
  t.pose = (alpha) => {
    if (ext?.active() && ext.pose) return ext.pose(alpha);
    switch (loco.tag) {
      case 'dolphin':
        return swimmer.pose(alpha);
      case 'human': {
        const p = flight.pose(alpha);
        const w = walker.pose(alpha);
        return { ...p, pos: [w.x, w.y + 1.4, w.z], yaw: w.heading };
      }
      case 'bird':
      case 'landing':
        return flight.pose(alpha);
      default:
        return assertNever(loco, 'LocomotionState');
    }
  };

  // The horse as it is drawn (view.mount).
  /** @param {number} alpha @param {Vec2} breeze */
  t.figure = (alpha, breeze) => {
    if (ext?.active() && ext.figure) return ext.figure(alpha, breeze);
    switch (loco.tag) {
      case 'human':
        return { ...walker.pose(alpha), breeze, appear: loco.appear };
      case 'bird': {
        if (!loco.launch) return null;
        const L = loco.launch, k = L.t / PUSH_OFF, from = L.from;
        const bird = flight.pose(alpha).pos;
        const spring = smoothstep(0.34, 1, k);
        // The old shape gathers where its run carries it, then meets the rising pair of wings. The
        // bird leaves at once and the eye goes with it: a horse left standing where the key was
        // pressed slid out of the bottom of the picture from a gallop. It runs level, as a body
        // about to leap does, or up with ground that rises under it, no steeper than one in one.
        // From a standstill there is no run, and it gathers on the spot as it always did.
        const since = lerp(L.was, L.carried, alpha);
        const x = from.x + L.run[0] * since, z = from.z + L.run[1] * since;
        const far = Math.hypot(x - from.x, z - from.z);
        const y = Math.max(from.y, Math.min(ground(x, z), from.y + far));
        return {
          ...from, x: lerp(x, bird[0], spring), z: lerp(z, bird[2], spring),
          y: lerp(y, bird[1] - 1.1, spring), breeze, launching: true,
          anim: spring > 0.05 ? 'jump' : from.anim, vy: spring * 5,
          gather: Math.sin(Math.PI * smoothstep(0, 0.78, k)), spring,
          appear: 1 - 0.55 * smoothstep(0.72, 1, k),
        };
      }
      case 'landing':
      case 'dolphin':
        return null;
      default:
        return assertNever(loco, 'LocomotionState');
    }
  };

  /** @param {number} dt @param {Record<string, any>} [opts] */
  t.aim = (dt, opts = {}) => {
    if (ext?.active() && ext.aim) { ext.aim(dt, opts); return; }
    switch (loco.tag) {
      case 'dolphin':
        camera.swim(dt, swimmer.pose(1), swimLook);
        break;
      case 'human':
        camera.follow(dt, walker.pose(1), t.look, opts);
        break;
      case 'bird':
      case 'landing':
        camera.update(dt, flight.pose(1), flight.state, opts);
        break;
      default:
        assertNever(loco, 'LocomotionState');
    }
  };

  t.drain = () => t.events.splice(0);
  t.walker = walker;
  t.dive = dive;
  t.arrive = arrive;
  t.takeWing = takeWing;
  t.reset = () => {
    ext?.onReset?.();
    loco = { tag: 'bird', swoop: null, lift: 0, launch: null };
    t.caught = null;
    t.setSinging(false);
  };
  return t;
}
