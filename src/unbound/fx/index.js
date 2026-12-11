// Track 4, fx (docs/unbound.md, docs/unbound/fx.md): what the god powers and the fighting look
// and sound like. The front every other track calls is S.fx (services/fx.js) and S.audio
// (services/audio.js); this is what stands behind them.
//
// Four things are drawn, each with a pass of its own and none of them when nothing is going on:
//   debris.js   chunks of rock, earth, wood and ice, real things in the land's own pass
//   media.js    smoke, dust, steam and fire as bodies of air with depth, walked through at half size
//   scars.js    the black a blast leaves on the ground
//   motes.js    sparks, embers, chips, spray, tongues of flame, bolts: one pool on the GPU
// and one thing is done to the eye: it is knocked about (kick(), eye()), which a calm setting
// takes away.
//
// What each great effect is made of is written out below, one function each. A size given in
// metres is the size it is: a blast 6 m across and one 300 m across are the same recipe, and
// what would be too small to see from far off is drawn no smaller than a dot or two.
import { clamp, lerp, smoothstep, V } from '../../core/math.js';
import { noise3 } from '../../core/rng.js';
import { createMotes, KIND } from './motes.js';
import { createMedia, BODY, AIRS, MOST } from './media.js';
import { createDebris } from './debris.js';
import { createScars } from './scars.js';
import { lateBy } from './sound.js';
import { TICK } from '../services/time.js';

const HOT = [1.0, 0.5, 0.14];
// The eye, knocked: how far at the worst (trauma 1), and how long the worst lasts.
export const SHAKE = Object.freeze({ most: 1.15, yaw: 0.05, pitch: 0.044, roll: 0.085, shift: 0.55, lens: 1 });

/** @param {any} S the shared services */
export function create(S) {
  const { game, fx, audio, time, terrain } = S;
  const gl = game.gl;
  const motes = createMotes(gl, S), media = createMedia(gl, S), debris = createDebris(gl, S, motes), scars = createScars(gl, S);
  const chance = S.rng('fx');
  const ground = (x, z, y = 0) => { const h = terrain.height(x, z); return h < -40 ? y : Math.max(h, 0); };
  const earAt = () => game.camera.sample(1).pos;
  const mix3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

  // ---- the eye, knocked
  // Trauma falls away by itself; what the eye does is its square, in noise that never repeats.
  // A blow far off is felt less, and felt again when the air it shoved arrives with its sound.
  const shake = { trauma: 0, hold: 1, clock: 0, lens: 0, lensV: 0, peakPx: 0, kicks: 0, last: /** @type {any} */ (null) };
  /** @type {{ due: number, amount: number, hold: number }[]} */
  const coming = [];
  /** @type {any} the blast of this tick: a shake asked for with no place is its shake */
  let lastBlast = null;
  function knock(amount, hold, other = true) {
    // The harder blow wins and a little of the other is added to it: ten small knocks are not one great one.
    const was = shake.trauma;
    shake.trauma = Math.min(SHAKE.most, Math.max(was, amount) + (other ? Math.min(was, amount) * 0.3 : 0));
    shake.hold = was > amount ? Math.max(shake.hold, hold) : hold;
    shake.lensV += amount * 1.6;
    shake.kicks++;
  }
  /**
   * @param {number} strength 0 to 1 and over: 1 is a smiting at your feet
   * @param {{ tight?: boolean, at?: number[] | null }} [how] tight: a short sharp one (a blow landed)
   */
  function kick(strength, { tight = false, at = null } = {}) {
    if (fx.quiet || !(strength > 0)) return;
    let place = at, again = false;
    const blast = lastBlast && lastBlast.tick === time.ticks ? lastBlast : null;
    if (!place && blast) {
      // S.blast asks for the shake of the explosion it has just made: that one is on its way already.
      if (blast.kicked) return;
      place = blast.at;
    }
    if (blast && place === blast.at) {
      // Told where it was, it is still the same blow: felt once, as the harder of the two.
      if (blast.kicked >= strength) return;
      again = blast.kicked > 0;
      blast.kicked = strength;
    }
    let felt = clamp(strength, 0, 2.6), late = 0;
    if (place) {
      const far = V.dist(place, earAt());
      felt /= 1 + (far / (260 * Math.max(strength, 0.2))) ** 2;
      late = lateBy(far);
    }
    if (felt < 0.012) return;
    const hold = tight ? 0.28 : 0.55 + 0.75 * Math.min(felt, 1.6);
    shake.last = { strength, felt, late };
    if (late < 0.06) { knock(Math.min(felt, SHAKE.most), hold, !again); return; }
    // The ground first, at once and less; then the air, with the sound.
    knock(Math.min(felt * 0.45, SHAKE.most), hold * 0.6, !again);
    const due = { due: time.now + late, amount: Math.min(felt, SHAKE.most), hold };
    if (again && blast.coming) Object.assign(blast.coming, due);
    else {
      coming.push(due);
      if (blast && place === blast.at) blast.coming = due;
    }
  }
  function stepShake(dt) {
    shake.clock += dt;
    for (let i = coming.length - 1; i >= 0; i--) if (time.now >= coming[i].due) { knock(coming[i].amount, coming[i].hold); coming.splice(i, 1); }
    if (shake.trauma > 0) shake.trauma = Math.max(0, shake.trauma - dt / Math.max(shake.hold, 0.2) * Math.max(shake.trauma, 0.35));
    // The lens is thrown open by a knock and comes back on a spring.
    shake.lensV += (-150 * shake.lens - 15 * shake.lensV) * dt;
    shake.lens += shake.lensV * dt;
  }
  // The eye a frame is drawn from, nudged in place.
  function eye(e, alpha) {
    if (fx.quiet) return;
    const s = shake.trauma * shake.trauma;
    if (s < 2e-4 && Math.abs(shake.lens) < 1e-4) return;
    const t = shake.clock + alpha * TICK;
    // A fast rattle, and under it a slower heave that a great blast has more of.
    const n = (f, a, b) => noise3(t * f, a, b, 97) * 0.72 + noise3(t * f * 0.31, b, a, 131) * 0.5;
    const yaw = n(17, 0.37, 0.71) * SHAKE.yaw * s, pitch = n(19, 5.19, 0.53) * SHAKE.pitch * s, roll = n(13, 9.83, 0.29) * SHAKE.roll * s;
    const forward = V.norm(V.mad(V.mad(e.forward, e.right, yaw), e.up, pitch));
    const level = V.norm(V.cross(forward, e.up)), over = V.cross(level, forward);
    const c = Math.cos(roll), sn = Math.sin(roll);
    e.right = V.sub(V.scale(level, c), V.scale(over, sn));
    e.up = V.add(V.scale(over, c), V.scale(level, sn));
    e.forward = forward;
    const shift = SHAKE.shift * s;
    e.pos = V.mad(V.mad(e.pos, e.right, n(11, 2.11, 0.47) * shift), e.up, n(12, 0.61, 7.23) * shift);
    e.fov += clamp(shake.lens, -0.05, 0.12) * SHAKE.lens;
    const px = Math.hypot(yaw, pitch) / (2 * Math.tan(e.fov / 2) / Math.max(game.renderer.height, 1));
    if (px > shake.peakPx) shake.peakPx = px;
  }

  // ---- things that go on for a while: a fire, a whirlwind
  /** @type {{ until: number, step: (dt: number, left: number) => void, end?: () => void, over: boolean }[]} */
  const going = [];
  let roars = 0;
  const keep = (seconds, step, end) => {
    const g = { until: time.now + seconds, step, end, over: false };
    going.push(g);
    return g;
  };
  function stepGoing(dt) {
    for (let i = going.length - 1; i >= 0; i--) {
      const g = going[i], left = g.until - time.now;
      if (left <= 0 || g.over) { g.end?.(); going.splice(i, 1); continue; }
      g.step(dt, left);
    }
  }

  // ---- the great ones
  /**
   * A column: smoke, dust, ash or steam standing over a place and climbing.
   * @param {number[]} at @param {{ radius?: number, height?: number, life?: number, kind?: string, rise?: number, cap?: number, heat?: number | number[] | null, thick?: number, delay?: number, skirt?: number, rides?: number }} [how]
   *   skirt: how much smoke lies about its foot (1). rides: m over the land as the land comes to be (media.js)
   */
  function column(at, { radius = 14, height = 0, life = 14, kind = 'smoke', rise = 0, cap = -1, heat = null, thick = 0, delay = 0, skirt = 1, rides = undefined } = {}) {
    const air = AIRS[kind] ?? AIRS.smoke, tall = height || radius * 6;
    return media.add(BODY.column, at, {
      radius, height: tall, life, colour: air.colour, thick: thick || air.thick, climb: rise || Math.max(tall / 2.2, 12),
      own: cap >= 0 ? cap : clamp((radius - 8) / 50, 0.1, 1), heat: heat || 0, wane: 0.5, delay, skirt, rides,
    });
  }

  /**
   * Chunks thrown, and the grit that goes with them.
   * @param {number[]} at @param {any} [how] see services/fx.js debris()
   */
  function chunks(at, how = {}) {
    // `up` is 0 (along the ground) to 1 (straight up). Given instead as a speed upward (m/s, with
    // `speed` the speed along the ground), it is the same throw said another way.
    if (how.up > 1) {
      const all = Math.hypot(how.speed ?? 30, how.up);
      how = { ...how, speed: all, up: how.up / all };
    }
    debris.throw(at, how);
    const { n = 24, speed = 30, size = 0.8, kind = 'rock', up = 0.6, radius = 0 } = how;
    const tint = kind === 'ice' ? [0.8, 0.9, 0.97] : kind === 'wood' ? [0.36, 0.25, 0.14] : kind === 'earth' ? [0.26, 0.2, 0.13] : [0.4, 0.35, 0.29];
    const floor = ground(at[0], at[2], at[1]) + 0.05;
    // Ten small bits to every great one: they are what makes it a breaking and not a throwing.
    motes.burst(KIND.speck, Math.min(n * 7, 900), [at[0], at[1] + 0.5, at[2]], { spread: speed * 0.9, up: speed * up * 0.5, cone: 0.25, radius, size: Math.max(size * 0.2, 0.06), vary: 1.2, life: 3.2, lifeVary: 0.5, colour: tint, alpha: 1, drag: 0.22, fall: 15, floor });
  }

  // How far over dug ground a fire that does not sink may stay, in its own radii.
  const HANGS = 2.2;

  /**
   * Fire burning at a place for a while: flames, embers, smoke, its light and its roar.
   * On the ground it stays on the ground, whatever a spell does to the ground under it.
   * @param {number[]} at @param {{ radius?: number, life?: number, power?: number, colour?: number[], bare?: boolean, sinks?: boolean }} [how]
   *   bare: flames, embers and smoke only, with no body of fire and no column standing over it
   *   sinks: false keeps it up when the ground under it is dug away, but never more than 2.2 of its
   *   radius over the ground (it fills a crater; in a deep pit it burns below the rim); it still rises
   *   with rising ground
   */
  function fire(at, { radius = 6, life = 8, power = 1, colour = HOT, bare = false, sinks = true } = {}) {
    const place = [...at], k = clamp(power, 0.2, 3), area = clamp(radius * radius / 36, 0.3, 40);
    const stands = Math.abs(place[1] - ground(place[0], place[2], place[1])) < radius * 0.6 + 3;
    const lamp = fx.light([place[0], place[1] + radius * 0.6, place[2]], { colour, power: 5 + 9 * k + radius * 0.25, reach: radius * 7 + 20, rise: 0.4 });
    const power0 = lamp.power;
    // Three fires roar; a fourth is not heard over them.
    const heard = roars < 3;
    if (heard) {
      roars++;
      audio.fire?.(place, { seconds: life, power: clamp(k * (0.6 + radius / 20), 0.3, 2.5) });
    }
    // The fire's body and the smoke over it have depth while there is room for them: ten bodies
    // of air are drawn at once (media.js) and a blast is four of them. Past that a fire is its flames.
    const room = MOST - media.live;
    const smoke = !bare && room >= 6 ? column([place[0], place[1] + radius * 0.4, place[2]], { radius: radius * 0.8, height: radius * 7 + 24, life: life + 7, kind: 'smoke', rise: 9 + radius * 0.5, cap: 0.15, heat: 0.45, thick: 0.9 }) : null;
    const blaze = !bare && room >= 4 ? media.add(BODY.blaze, place, { radius: radius * 1.15, life: life + 0.6, colour: [0.05, 0.045, 0.04], thick: 1.1, heat: colour === HOT ? 1.5 * k ** 0.3 : [colour[0] * 1.5, colour[1] * 1.5, colour[2] * 1.5], rise: 0.04, wane: 0.82 }) : null;
    let owed = 0, puff = 0;
    const g = keep(life, (dt, left) => {
      if (stands) { const to = ground(place[0], place[2], place[1] - 0.3) + 0.3; place[1] = sinks ? to : Math.max(to, Math.min(place[1], to + radius * HANGS)); }
      if (blaze) { blaze.at[0] = place[0]; blaze.at[1] = place[1]; blaze.at[2] = place[2]; }
      const on = smoothstep(0, 0.5, life - left) * smoothstep(0, 1.2, left);
      lamp.power = power0 * on * (0.8 + 0.3 * noise3(time.now * 9, 0.3, 0.7, 5));
      lamp.at[0] = place[0]; lamp.at[1] = place[1] + radius * 0.6; lamp.at[2] = place[2];
      if (smoke) { smoke.at[0] = place[0]; smoke.at[1] = place[1] + radius * 0.4; smoke.at[2] = place[2]; }
      owed += dt * 22 * area ** 0.6 * on * k ** 0.5 * (blaze ? 1 : 1.6);
      const n = Math.min(Math.floor(owed), 40);
      owed -= n;
      if (n) {
        motes.burst(KIND.flame, n, place, { spread: 1.2 + radius * 0.1, up: 3 + radius * 0.3 * k, flat: true, radius: radius * 0.9, size: 1.5 + radius * 0.42 * k ** 0.5, vary: 0.8, grow: 1.5, life: 0.8 + radius * 0.025, colour, alpha: 1.3, drag: 0.9, fall: -3 - radius * 0.22, stagger: dt });
        if (chance() < 0.7) motes.burst(KIND.ember, 1 + Math.floor(area ** 0.5), [place[0], place[1] + radius * 0.3, place[2]], { spread: 2 + radius * 0.15, up: 5 + radius * 0.5, cone: 0.4, radius: radius * 0.7, size: 0.09 + radius * 0.004, life: 2.6, colour: [1, 0.6, 0.22], alpha: 2.6, drag: 0.5, fall: -1.2 });
      }
      if ((puff -= dt) <= 0) {
        puff = 0.16;
        motes.burst(KIND.smoke, 1 + Math.floor(area ** 0.4), [place[0], place[1] + radius * 0.9, place[2]], { spread: 1.5, up: 4 + radius * 0.3, cone: 0.7, radius: radius * 0.6, size: 1.4 + radius * 0.3, grow: 3, life: 3.4, colour: [0.11, 0.1, 0.1], alpha: 0.55, drag: 0.5, fall: -2.2, heat: 0.9 });
      }
    }, () => {
      lamp.end();
      if (heard) roars = Math.max(0, roars - 1);
    });
    return { at: place, end() { g.over = true; if (blaze) blaze.life = Math.min(blaze.life, time.now - blaze.born + 0.8); } };
  }

  /**
   * What a great blast leaves burning: not one fire as wide as the hole, but many about its rim
   * and on its floor, each on the ground as the ground comes to be.
   * @param {number[]} at @param {number} R @param {{ life?: number, power?: number, colour?: number[] }} [how]
   */
  function fires(at, R, { life = 12, power = 1, colour = HOT } = {}) {
    const n = Math.round(clamp(R / 13, 5, 11));
    for (let i = 0; i < n; i++) {
      const a = (i + chance()) / n * 6.2831853, far = R * (i % 2 ? 0.15 + 0.5 * chance() : 0.82 + 0.3 * chance());
      const x = at[0] + Math.cos(a) * far, z = at[2] + Math.sin(a) * far;
      fire([x, ground(x, z, at[1]) + 0.3, z], { radius: clamp(R * 0.075, 4, 13) * (0.6 + 0.8 * chance()), life: life * (0.55 + 0.9 * chance()), power, colour, bare: i > 1 });
    }
  }

  /**
   * A bolt between two points: its light at both ends, sparks where it lands, its snap and its thunder.
   * @param {number[]} from @param {number[]} to @param {{ power?: number, life?: number, branches?: number, colour?: number[] }} [how]
   */
  function arc(from, to, { power = 1, life = 0, branches = -1, colour = fx.HUES.arc } = {}) {
    const k = clamp(power, 0.15, 3), len = V.dist(from, to);
    motes.bolt(from, to, { power: 0.7 + 0.5 * k, life: life || 0.55 + 0.15 * k, branches: branches >= 0 ? branches : Math.round(2 + 2 * k + len / 220), colour });
    const reach = clamp(len * 0.5, 14, 600) * (0.7 + 0.3 * k);
    fx.light(to, { colour, power: 26 * k, reach: reach * 1.3, life: 0.5 });
    fx.light([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2], { colour, power: 14 * k, reach: Math.max(len * 0.8, 30), life: 0.32 });
    motes.one(KIND.glow, to, [0, 0, 0], { size: 2 + len * 0.03 * k, grow: 1.6, life: 0.3, colour, alpha: 2.4 * k, drag: 1, fall: 0 });
    motes.burst(KIND.streak, Math.round(18 + 22 * k), to, { spread: 14 + 10 * k, up: 7, cone: 0.2, size: 0.07 + 0.03 * k, life: 0.5, colour: mix3(colour, [1, 1, 1], 0.4), alpha: 2.6, drag: 1.6, fall: 12 });
    const near = V.dist(to, earAt());
    if (near < 900) fx.flash(clamp(0.1 * k * (1 - near / 900), 0, 0.22));
    audio.zap?.(from, { power: k });
    if (k >= 0.5) audio.thunder?.(to, { power: k });
    kick(0.16 * k, { tight: true, at: to });
  }

  /**
   * A swirling mass. 'wind': a whirlwind of dust that throws what it lifts. 'dark': a star that
   * draws the picture, the dust and the light in. Write to the handle's `at` to carry it about.
   * @param {number[]} at @param {{ radius?: number, height?: number, life?: number, power?: number, kind?: 'dark' | 'wind' }} [how]
   */
  function vortex(at, { radius = 20, height = 0, life = 8, power = 1, kind = 'wind' } = {}) {
    const place = [...at], k = clamp(power, 0.2, 3), dark = kind === 'dark';
    const body = dark
      ? media.add(BODY.star, place, { radius: radius * 1.5, height: radius * 3, life, colour: AIRS.dark.colour, thick: AIRS.dark.thick, heat: [0.62, 0.3, 1.0], own: 1.2 + 0.5 * k, rise: 0.04, wane: 0.86 })
      : media.add(BODY.whirl, place, { radius, height: height || radius * 5, life, colour: AIRS.wind.colour, thick: AIRS.wind.thick * (0.8 + 0.3 * k), own: 1.4 + 0.8 * k, rise: 0.06, wane: 0.8 });
    const bend = dark ? fx.bend(place, { radius: radius * 3.2, life, strength: 0.7 + 0.4 * k }) : null;
    const lamp = dark ? fx.light(place, { colour: [0.5, 0.25, 1.0], power: 10 * k, reach: radius * 6, rise: 0.6 }) : null;
    audio.howl?.(place, { seconds: life, power: k, dark });
    let owed = 0;
    const g = keep(life, (dt, left) => {
      body.at[0] = place[0]; body.at[1] = place[1]; body.at[2] = place[2];
      if (lamp) { lamp.at[0] = place[0]; lamp.at[1] = place[1]; lamp.at[2] = place[2]; }
      const on = smoothstep(0, 0.8, life - left) * smoothstep(0, 1, left);
      owed += dt * (dark ? 46 : 60) * on * clamp(radius / 20, 0.4, 3);
      const n = Math.min(Math.floor(owed), 30);
      owed -= n;
      for (let i = 0; i < n; i++) {
        const a = chance() * 6.2831853, r = radius * (dark ? 1.2 + 1.6 * chance() : 0.25 + 0.75 * chance()), cs = Math.cos(a), sn = Math.sin(a);
        if (dark) {
          // Drawn in and round, faster the nearer, and gone at the heart.
          const y = place[1] + (chance() - 0.5) * radius * 0.7, pace = (9 + radius * 0.5) * k ** 0.5;
          motes.one(KIND.streak, [place[0] + cs * r, y, place[2] + sn * r], [(-cs * 0.75 - sn * 0.66) * pace, (place[1] - y) * 0.8, (-sn * 0.75 + cs * 0.66) * pace], { size: 0.1 + radius * 0.006, life: r / pace * 1.15, colour: [0.72, 0.5, 1.0], alpha: 2.2, drag: 0.02, fall: 0 });
        } else {
          // Lifted round the wall and flung off the top.
          const y = place[1] + chance() * radius * 0.6, pace = (11 + radius * 0.35) * k ** 0.5, chip = chance() < 0.3;
          motes.one(chip ? KIND.speck : KIND.smoke, [place[0] + cs * r, y, place[2] + sn * r], [-sn * pace + cs * 2, 7 + 9 * chance() * k, cs * pace + sn * 2], { size: chip ? 0.18 + radius * 0.008 : 1.6 + radius * 0.16, grow: 2.4, life: 2.2, colour: [0.36, 0.32, 0.26], alpha: chip ? 1 : 0.4, drag: 0.5, fall: 1.5 });
        }
      }
    }, () => { bend?.end(); lamp?.end(); });
    return { at: place, body, end() { g.over = true; body.life = Math.min(body.life, time.now - body.born + 1); } };
  }

  /**
   * A shock front running out along the ground: a wall of dust, or of spray over water.
   * @param {number[]} at @param {{ reach?: number, life?: number, power?: number, kind?: 'dust' | 'water', spare?: number }} [how]
   *   spare: an eye further than this from its middle is not left standing in it (media.js)
   */
  function wave(at, { reach = 80, life = 0, power = 1, kind = 'dust', spare = 0 } = {}) {
    const k = clamp(power, 0.2, 3), wet = kind === 'water', air = wet ? AIRS.water : AIRS.dust;
    const secs = life || 1.6 + reach / 70, y = ground(at[0], at[2], at[1]), tall = clamp(reach * 0.09 * k ** 0.5, 1.5, 40);
    media.add(BODY.ring, [at[0], y, at[2]], { radius: reach, height: tall, life: secs * 1.6, colour: air.colour, thick: air.thick * (0.75 + 0.35 * k), rise: 0.03, wane: 0.45, spare });
    // The grit the front throws up as it passes, in three rings one after another.
    for (let ring = 0; ring < 3; ring++) {
      const r = reach * (0.2 + 0.28 * ring), n = Math.round(clamp(reach * 0.5, 14, 90));
      for (let i = 0; i < n; i++) {
        const a = chance() * 6.2831853, cs = Math.cos(a), sn = Math.sin(a), px = at[0] + cs * r, pz = at[2] + sn * r, pace = reach / secs * (0.5 + 0.4 * chance());
        motes.one(wet ? KIND.drop : KIND.speck, [px, ground(px, pz, y) + 0.2, pz], [cs * pace, 4 + 7 * chance() * k + tall * 0.5, sn * pace], { size: wet ? 0.16 + tall * 0.02 : 0.08 + tall * 0.012, life: 1.5 + chance(), colour: wet ? [0.85, 0.92, 0.97] : [0.42, 0.37, 0.3], alpha: 0.9, drag: 0.6, fall: 13, delay: secs * 0.2 * ring * (0.8 + 0.4 * chance()) });
      }
    }
    fx.ring([at[0], y + 0.4, at[2]], { from: reach * 0.08, to: reach, life: secs * 0.75, width: clamp(reach * 0.02, 0.5, 5), colour: wet ? [0.8, 0.9, 1] : fx.HUES.dust, power: 1.1, soft: 1 });
    audio.whoosh?.(at, { power: clamp(0.5 + 0.4 * k + reach / 400, 0.3, 2), seconds: clamp(secs * 0.6, 0.4, 2.6) });
  }

  /**
   * Something blew up. r: how far the blast itself reaches, m (3 a burst at your feet, 36 a
   * smiting, 150 the end of a hill): the size of the hole it makes, not of how far it hurts.
   *
   * Up to 60 m everything in it is as wide as it is told. Past that a greater one is greater by
   * what is measured against the land (how far the stone is thrown and how much of it, how high
   * the column stands, how far the ring of light runs, how long it burns), and its fire, its
   * dust and its glare grow more slowly than it does (W below): they are what would otherwise
   * cover the picture and the new shape of the land with it.
   * @param {number[]} at @param {number} r @param {{ colour?: number[], wet?: boolean }} [how]
   */
  function explosion(at, r, { colour = fx.HUES.ember, wet = false } = {}) {
    const R = clamp(r, 1.5, 400), k = R / 36, big = smoothstep(14, 60, R), huge = smoothstep(60, 180, R);
    const W = R <= 60 ? R : 60 * (R / 60) ** 0.7, great = smoothstep(60, 110, R);
    const y = ground(at[0], at[2], at[1]), foot = [at[0], y, at[2]], up = [at[0], y + R * 0.2 + 1, at[2]];
    lastBlast = { at, r: R, tick: time.ticks, kicked: 0, coming: null };
    audio.expect?.(at, R);
    const hot = mix3(colour, [1, 0.62, 0.24], 0.35);
    // Fire is fire-coloured unless the spell that made it says otherwise.
    const tinted = colour !== fx.HUES.ember, top = Math.max(colour[0], colour[1], colour[2], 0.01), tint = [colour[0] / top, colour[1] / top, colour[2] / top];

    // The light of it: a white instant, the fire's glow, and a dull red that hangs about.
    fx.light(up, { colour: wet ? fx.HUES.arc : [1, 0.86, 0.66], power: 90 + 120 * W / 36, reach: W * 9 + 40, life: 0.5 - 0.2 * huge });
    fx.light(up, { colour: wet ? fx.HUES.arc : colour, power: 46 * (W / 36) ** 0.5 + 14, reach: W * 5.5 + 20, life: 2.2 + 0.9 * big - 0.9 * huge });
    if (!wet) fx.light([at[0], y + W * 0.5, at[2]], { colour: [1, 0.3, 0.06], power: 8 + 10 * big, reach: W * 3.5, life: 7 + 5 * big, rise: 0.3 });
    motes.one(KIND.glow, up, [0, 0, 0], { size: W * 1.7, grow: 1.6, life: 0.2, colour: [1, 0.93, 0.8], alpha: 2.4, drag: 1, fall: 0 });
    motes.one(KIND.glow, up, [0, W * 0.3, 0], { size: W * (1.5 - 0.3 * great), grow: 1.8 - 0.3 * great, life: 0.8 + 0.4 * big - 0.5 * great, colour: [1, 0.42, 0.1], alpha: 0.5 - 0.15 * great, drag: 1, fall: 0 });

    if (wet) {
      // Into water: a white dome of spray, a tower of it, steam, and no fire.
      media.add(BODY.ball, [at[0], y + R * 0.15, at[2]], { radius: R * 0.9, life: 3 + 2 * big, colour: AIRS.water.colour, thick: 0.5, swell: 0.4, lift: R * 0.2, wane: 0.3 });
      column(foot, { radius: R * 0.34, height: R * 3.4, life: 9 + 7 * big, kind: 'steam', rise: R * 2.2 + 16, cap: 0.25 });
      motes.burst(KIND.drop, Math.round(clamp(260 * k, 80, 1500)), up, { spread: 12 + 7 * Math.sqrt(R), up: 16 + 8 * Math.sqrt(R), cone: 0.35, radius: R * 0.4, size: 0.22 + R * 0.01, vary: 1, life: 3, colour: [0.84, 0.92, 0.98], alpha: 0.9, drag: 0.35, fall: 15, floor: y });
      wave(foot, { reach: R * 4, power: 0.8 + k * 0.4, kind: 'water' });
    } else {
      // The ball of fire: it swells in a blink, hollows, darkens to smoke and is carried up.
      media.add(BODY.ball, [at[0], y + W * 0.4, at[2]], { radius: W * 1.15, life: 3.6 + 2.6 * big + 3 * huge, colour: [0.07, 0.065, 0.06], thick: 1.5, heat: tinted ? [tint[0] * 1.7, tint[1] * 1.7, tint[2] * 1.7] : 1.7, swell: 0.2 + 0.22 * big, lift: W * (0.34 - 0.1 * huge), wane: 0.4, rides: W * 0.4, floats: true });
      // The column that stands over it: dark and hot at first, then the dust of the land it broke.
      // It is as tall as the blast is great. A great one stands on the floor of the hole it made,
      // a stem and a head with little smoke lying about its foot: the hole is what is to be seen.
      column(foot, { radius: W * 0.7, height: R * (3.2 + 1.2 * big), life: 20 + 14 * big + 14 * huge, kind: 'smoke', rise: R * 1.3 + 14, cap: 0.25 + 0.75 * big, heat: tinted ? tint : 1, thick: 1.3, delay: 0.1, skirt: 1 - 0.85 * great, rides: 0 });
      // The dust it knocks up about itself: gone in a few seconds from over a great hole.
      column([at[0] + W * 0.1, y, at[2] - W * 0.07], { radius: W * 0.9, height: W * 0.7, life: (8 + 7 * big) * (1 - 0.68 * great), kind: 'dust', rise: W * 0.8 + 8, cap: 0.05, thick: 0.4 - 0.15 * great, skirt: 1 - 0.5 * great });
      // The wall of dust along the ground: three blasts wide for a small one, and for a great one
      // hardly wider than the hole, so that who stands clear of the blast stands clear of its dust.
      wave(foot, { reach: R * lerp(2.7, 1.25, smoothstep(40, 130, R)), power: 0.7 + 0.5 * Math.min(k, 1.7), kind: 'dust', spare: R });

      // What it throws. Stone and earth in great pieces, glowing from the fire; grit in a cloud.
      const pace = 13 + 5.2 * Math.sqrt(R), size = clamp(R * 0.034, 0.3, 4.6);
      chunks(foot, { n: Math.round(clamp(30 + 44 * k, 14, 190)), speed: pace, size, kind: 'rock', up: 0.78, life: 16, heat: 0.9, radius: R * 0.3 });
      chunks(foot, { n: Math.round(clamp(16 + 26 * k, 8, 110)), speed: pace * 0.7, size: size * 0.8, kind: 'earth', up: 0.55, life: 16, radius: R * 0.4 });
      // Fire flung out in streaks, and embers that drift down after.
      motes.burst(KIND.streak, Math.round(clamp(190 * k, 50, 900)), up, { spread: pace * 1.5, up: pace * 0.5, cone: 0.1, radius: R * 0.2, size: 0.1 + R * 0.0045, vary: 1, life: 1.2 + 0.5 * big, colour: [1, 0.74, 0.34], alpha: 3, drag: 0.8, fall: 11, floor: y });
      motes.burst(KIND.ember, Math.round(clamp(110 * k, 30, 600)), up, { spread: pace * 0.6, up: pace * 0.7, cone: 0.3, radius: R * 0.5, size: 0.09 + R * 0.003, life: 4.5 + 2 * big, colour: [1, 0.55, 0.18], alpha: 2.8, drag: 0.55, fall: 1.6, stagger: 0.4 });
      motes.burst(KIND.flame, Math.round(clamp(46 * k, 18, 240)), foot, { spread: 3 + R * 0.12, up: 5 + R * 0.2, flat: true, radius: R * 0.55, size: 1.6 + R * 0.1, vary: 0.9, grow: 1.6, life: 1.1 + 0.5 * big, lifeVary: 0.8, colour: hot, alpha: 1.6, drag: 0.8, fall: -4, stagger: 0.5 });
      // Smoke that hangs on over the hole, lit from below by what still burns in it.
      motes.burst(KIND.smoke, Math.round(clamp(38 * k, 16, 180) * (1 - 0.7 * great)), [at[0], y + W * 0.12, at[2]], { spread: 2.5 + W * 0.1, up: 2.5 + W * 0.09, cone: 0.5, radius: W * 0.7, size: 2.2 + W * 0.16, vary: 0.9, grow: 2.6, life: 7 + 4 * big - 4 * great, colour: [0.15, 0.14, 0.13], alpha: 0.6 - 0.2 * great, drag: 0.5, fall: -1.4, heat: 0.7, stagger: 1.2 });
      // The fire left in the hole: one fire in a small hole, many about the rim and floor of a great one.
      if (R > 60) fires(foot, R, { life: 11 + 8 * huge, power: 1.4, colour: hot });
      // The one fire of a lesser blast fills its hole: it is not let down to the floor as the hole is
      // dug, unless the hole is a pit far deeper than the fire is wide (Sunder's), where it goes down with it.
      else if (R >= 10) fire([at[0], y + 0.3, at[2]], { radius: clamp(R * 0.3, 3, 48), life: 6 + 6 * big, power: 0.8 + 0.6 * big, colour: hot, sinks: false });
      if (R >= 26) audio.collapse?.(at, { seconds: 2.6 + 3.2 * big + 2 * huge, strength: 0.7 + 0.5 * big + 0.5 * huge });
    }

    // The air shoved: a ring of light over the ground, and the picture bent as it passes.
    fx.ring([at[0], y + 0.6, at[2]], { from: R * 0.15, to: R * 3, life: 0.5 + 0.25 * big, width: 1.2 + 1.6 * k, colour: fx.HUES.white, power: 2.6 });
    fx.shockwave(up, { reach: R * 6, life: 0.7 + 0.35 * big, strength: clamp(0.8 * k ** 0.5, 0.45, 1.9) });
    const near = V.dist(at, earAt());
    // White for a third of a second at the most (main.js lets it go at 0.9 a second).
    fx.flash(clamp((0.14 + 0.14 * k) / (1 + (near / (W * 7)) ** 2), 0, 0.28));
    kick(clamp(R / 30, 0.25, 2.6), { at });
  }

  /**
   * Any hit, seen: sparks struck off it, a puff, a ring, its light, and the eye jarred.
   * @param {number[]} at @param {{ heavy?: boolean, killed?: boolean, amount?: number, kind?: string }} [how]
   */
  function hit(at, { heavy = false, killed = false, amount = 10, kind = 'melee' } = {}) {
    const k = clamp(amount / 60, 0.25, 1.6), hue = kind === 'spell' ? fx.HUES.arc : kind === 'fire' ? fx.HUES.ember : fx.HUES.gold;
    motes.burst(KIND.streak, Math.round(12 + 16 * k), at, { spread: 9 + 8 * k, up: 3.5, size: 0.06 + 0.02 * k, life: 0.4, colour: hue, alpha: 2.6, drag: 2.2, fall: 10 });
    motes.one(KIND.glow, at, [0, 0, 0], { size: 0.9 + 1.1 * k, grow: 1.8, life: 0.16, colour: hue, alpha: 2.2, drag: 1, fall: 0 });
    motes.burst(KIND.smoke, Math.round(3 + 4 * k), at, { spread: 2.6, up: 1.4, size: 0.5 + 0.3 * k, grow: 2.2, life: 0.8, colour: fx.HUES.dust, alpha: 0.45, drag: 2.2, fall: -0.3 });
    fx.ring(at, { from: 0.2, to: 2.2 + 2.6 * k, life: 0.22, width: 0.32, colour: hue, power: 1.5 + k, lie: 'wheel', yaw: game.camera.sample(1).yaw ?? 0 });
    fx.light(at, { colour: hue, power: 3 + 5 * k, reach: 14 + 10 * k, life: 0.18 });
    if (killed) {
      motes.burst(KIND.streak, 30, at, { spread: 14, up: 6, size: 0.09, life: 0.7, colour: fx.HUES.ember, alpha: 2.8, drag: 1.5, fall: 8 });
      motes.burst(KIND.speck, 14, at, { spread: 7, up: 5, size: 0.07, life: 1.2, colour: fx.HUES.blood, alpha: 1, drag: 0.8, fall: 13, floor: ground(at[0], at[2], at[1] - 1) });
    }
    if (heavy) {
      fx.impact({ ticks: 4, flip: killed });
      kick(0.42 + 0.26 * k, { at });
    } else kick(0.12 + 0.12 * k, { tight: true, at });
  }

  // A great stone come down is heard, and felt if it is near.
  let thuds = 0;
  debris.landed = (c, hard) => {
    if (c.s < 0.7 || thuds >= 3) return;
    thuds++;
    audio.thud?.(c.p, { size: c.s, hard });
    if (c.s > 1.6) kick(clamp(c.s * hard / 420, 0, 0.3), { tight: true, at: c.p });
  };

  const rig = {
    motes, media, scars, shake, SHAKE,
    // debris() as S.fx has it: the chunks and their grit together.
    debris: { throw: chunks },
    kick, column, fire, arc, vortex, wave, explosion, hit,
    clear() {
      // Rising again: what was burning is out, what was thrown is gone; the scars stay.
      for (const g of going) g.end?.();
      going.length = 0;
      roars = 0;
      coming.length = 0;
      media.clear();
      debris.clear();
      motes.clear();
      shake.trauma = 0;
    },
  };
  fx.equip(rig);
  let shown = true;
  // The eye the renderer was handed for the frame just drawn: what the knocking came to on the
  // screen, for the check to measure (the rig's own count of it is shake.peakPx).
  const handed = { forward: [0, 0, 1], up: [0, 1, 0], pos: [0, 0, 0], pixel: 0, frames: 0 };
  const note = (frame) => {
    handed.forward = [...frame.uCamFwd];
    handed.up = [...frame.uCamUp];
    handed.pos = [...frame.uCamPos];
    handed.pixel = frame.uPixelAngle;
    handed.frames++;
  };
  const seen = (r, noted = false) => ({ draw: (frame, ...a) => { if (noted) note(frame); if (shown) r.draw(frame, ...a); } });

  return {
    name: 'fx',
    step(dt) {
      thuds = 0;
      stepShake(dt);
      stepGoing(dt);
      debris.step(dt);
      media.step();
      motes.step();
      scars.step();
      audio.tick?.(dt);
    },
    eye,
    renderers: { solids: [seen(debris)], veils: [seen(scars), seen(media)], overlays: [seen(motes, true)] },
    check: {
      ...rig, chunks: debris, going, coming,
      /** How many passes of its own the track has drawn, in all: it must not grow while nothing is going on. */
      get drawn() { return motes.stats.draws + media.stats.passes + debris.stats.draws + scars.stats.passes; },
      /** Whether the track draws at all: turned off by tools/unbound/fx/cost.mjs, to weigh the drawing by itself. */
      handed,
      get shown() { return shown; },
      set shown(on) { shown = !!on; },
      get live() { return { motes: motes.live, bolts: motes.bolts, air: media.live, chunks: debris.live, going: going.length, scars: scars.all.length }; },
    },
  };
}
