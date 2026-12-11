// The great dragon's mind and the way it moves (docs/unbound/beasts.md). No GL, no DOM and no
// services: it is told the time step, who it is fighting and where the ground is, and it says
// where it is, which clip it plays and what it is about to do. The track (./index.js) turns that
// into harm, fire, sound and a picture.
//
// It is one animal with one thing in hand at a time (`act`). Each act is a small script: it flies
// the body (fly, hover), plays a clip, and says so (`events`) when something must be seen, heard
// or judged: a wind-up (with the second it will land), a strike's open window (`attack`), a
// landing, a roar. Nothing here deals a hit: the track tests the posed body against whoever is
// there, so what touches you is what hurts you.
//
// A fight, as the director below runs it:
//   in the sky   swoop (stoop, then a dive along a line fixed when the dive begins), or hang and
//                breathe at you, with a turn round you between
//   on the land  a round of four: a strafing run that burns a line through where you stand; down
//                into a low hover within reach of hooves and hands, for a string of bites, tail
//                sweeps and breath; then it sets down, spent, and that is when to hit it; then up
// Hurt enough about the head it is staggered: struck out of the air onto its breast, and it lies
// there exposed until it rights itself. Killed, it rears, goes limp, falls and craters the ground.
import { clamp, damp, wrap, bearing, bearingTo, smoothstep, V, Q } from '../../core/math.js';

export const DRAGON = {
  name: 'The Great Dragon',
  hp: 3200,
  // What a blow is worth by where it lands.
  parts: { head: 2, neck: 1.3, body: 1, tail: 0.7, wing: 0.75, leg: 0.85 },
  // Stagger: blows about the head fill it; full, the dragon is struck down. It empties when left alone.
  // A blow of `heavyFrom` and over (a god's) counts for `heavy` of itself wherever it lands.
  poise: { full: 250, grow: 70, rest: 2.5, ease: 28, head: 1, neck: 0.5, other: 0.12, heavy: 0.6, heavyFrom: 90 },
  down: { time: 5.5, exposed: 1.5 },
  enrage: 0.5,                // below this share of its health it is faster and angrier
  notice: 300,                // m: nearer than this to it, it has seen you
  leash: 1500, leashFor: 12,  // farther than this for this long, it goes home
  regen: 0.008, regenAfter: 8, // share of its health a second, at home and left alone this long
  peace: 5,                   // s it keeps off after it has put you down, and after you rise
  again: { after: 40, away: 500 },   // a dead one left this long and this far behind, another keeps the summit
  called: { from: 640, up: 150 },    // called from farther off than this, it is already this near, and this high
  // Its summit: the best peak between `near` and `far` of the waking place, at least `least` high, `clearOf` m from held ground.
  lair: { near: 1300, far: 3400, step: 58, least: 140, clearOf: 420 },
  // Its beat: a round of sky one of `from` m out from the waking place, up to `aside` rad to either side of the way the
  // waker looks, `clearOf` m from the arch of home, `r` across, `up` m over the ground there.
  beat: { from: [1100, 1250, 1400], aside: 0.5, clearOf: 700, r: 240, up: 170, stay: 80 },
  cruise: 46, fast: 70, far: 120, dive: 96, hoverMost: 26, turn: 0.85,
  clear: 24,                  // m: as near as its middle comes to the ground on the wing (its wings beat 17 m below it)
  low: 14,                    // its middle above the ground in the low hover: the tail trails within reach of the ground
  stand: 9.18,                // and standing (the file's own: rig.ground)
  // The head is drawn back slowly (`slow` of the clip's pace until it strikes): the place it will bite is fixed at `freeze`.
  // `back`: when the head is taken back up. `least`: as near as its middle comes to the ground in it.
  bite: { freeze: 0.2, hit: 0.733, back: 1.0, slow: 0.6, reach: 2.6, damage: 34, knock: 15, lift: 5, stagger: 0.4, pitch: -0.4, least: 9.5, within: 46 },
  tail: { from: 0.8, to: 1.6, reach: 3, damage: 24, knock: 24, lift: 9, stagger: 0.45, drop: 6.5, within: 30 },
  // The breath. On the ground the place it will burn is fixed `lock` s before the fire comes, and the fire then creeps
  // after you at `track` m/s (slower than a walk). `core`: the share of the flame's width that burns. `past`: m the fire
  // runs on along the ground it strikes. `burn`: the round of ground each step of it blackens, `clearOf` m short of held ground.
  fire: { warn: 1, lock: 0.8, dps: 36, every: 0.25, burnEvery: 0.22, burn: 9, track: 1.5, trackAir: 0.42, near: 34, far: 88, core: 0.55, past: 5, clearOf: 3, wild: 130, linger: 5, breath: 3, blaze: 4, blind: 15 },
  strafe: { height: 38, lead: 46, speed: 50, warn: 1.1, run: 2.7, from: 260 },
  swoop: { reach: 8, damage: 30, knock: 18, lift: 6, stagger: 0.4, above: 100, from: 260 },
  slam: { radius: 15, damage: 22, fling: 16, warn: 0.55, least: 12 },   // struck down: it hurts who it falls on, if it fell faster than `least` m/s
  spent: 3.6,                 // s it stands on the ground after a round
  // `onGround`: within this of standing it is on the ground, and its death there is no crash: nothing falls.
  crash: { radius: 46, damage: 90, fling: 30, crater: { r: 42, deep: 5.5, rim: 2.4 }, least: 0.55, warn: 1.9, onGround: 3, dust: 7 },
};

const fwdOf = (yaw, pitch = 0) => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
const rightOf = (yaw) => [Math.cos(yaw), 0, Math.sin(yaw)];
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const ease = (a, b, x) => smoothstep(a, b, x);

/**
 * @param {{ clips: Record<string, { seconds: number, loop: boolean, events: Record<string, number> }>,
 *           rng: () => number, ground: (x: number, z: number) => number | null,
 *           lair: { x: number, y: number, z: number }, beat?: { x: number, y: number, z: number, r: number } | null,
 *           measures?: { bite: number[] } }} world
 *   ground: the land's height at a place, or null where it is not known (far from the player).
 *   lair: its summit. beat: the round of sky it keeps watch from between its rests there, if it has one.
 *   measures: taken from the posed body. bite: how far ahead of its middle, and how far above it, the mouth is as the bite strikes.
 */
export function createDragonMind({ clips, rng, ground, lair, beat = null, measures = { bite: [25.8, -1.9] } }) {
  const D = DRAGON;
  const m = {
    pos: [lair.x + 200, lair.y + 95, lair.z], vel: [0, 0, 0], yaw: 0, pitch: 0, roll: 0, speed: 40, yawRate: 0,
    clip: 'glide', time: 0, from: /** @type {{ clip: string, time: number } | null} */ (null), mix: 1, fade: 0.4, rate: 1,
    /** @type {number[] | null} */ aimAt: null, /** @type {number[] | null} */ aim: null, aimWeight: 0,
    /** @type {number | undefined} */ fire: undefined,
    /** @type {{ since: number, ended: number } | null} */ jet: null,     // a breath it holds outside the fire clip
    mode: /** @type {'roost' | 'engage' | 'home' | 'dying' | 'dead' | 'gone'} */ ('roost'),
    /** @type {any} */ act: null,
    /** @type {{ kind: string, at?: number[], victims: Set<any> } | null} */ attack: null,   // a strike's open window
    exposed: false, enraged: false, arrived: false, banished: false,
    engagedFor: 0, awayFor: 0, round: 0, last: '', spin: 1, wingFor: 9, floor: lair.y,
    /** @type {[string, any][]} */ events: [],
    clock: 0,
    lying: false, lay: 0,       // on the ground where it fell; and how far it has been laid to that ground (0..1)
    rising: false,              // getting up from there: its legs are kept out of the ground
  };
  const emit = (name, data = {}) => m.events.push([name, data]);

  // ------------------------------------------------------------ clips
  function play(clip, fade = 0.4, at = 0) {
    if (m.clip === clip && !m.from && at === 0 && clips[clip].loop) return;
    // Part-way from one clip to another, it leaves from whichever it is nearer.
    m.from = fade > 0 ? (m.from && m.mix < 0.5 ? m.from : { clip: m.clip, time: m.time }) : null;
    m.mix = fade > 0 ? 0 : 1;
    m.fade = fade;
    m.clip = clip;
    m.time = at;
    m.rate = 1;
  }
  function animate(dt) {
    m.time += dt * m.rate;
    if (m.from) {
      m.from.time += dt;
      m.mix += dt / m.fade;
      if (m.mix >= 1) { m.mix = 1; m.from = null; }
    }
  }
  const done = (clip = m.clip) => m.clip === clip && m.time >= clips[clip].seconds;

  // ------------------------------------------------------------ the ground under it
  function floorAt(x, z) {
    const h = ground(x, z);
    if (h === null) return m.floor;
    return Math.max(h, 0);
  }
  const wetAt = (x, z) => { const h = ground(x, z); return h !== null && h < 0.4; };
  // Ground it could set down on: dry, and near enough level under its feet.
  function standable(x, z) {
    const h = ground(x, z);
    if (h === null || h < 0.6) return false;
    for (const [dx, dz] of [[9, 0], [-9, 0], [0, 9], [0, -9]]) {
      const o = ground(x + dx, z + dz);
      if (o === null || Math.abs(o - h) > 5) return false;
    }
    return true;
  }

  // ------------------------------------------------------------ the body, on the wing
  // Which of its two wing clips: beating to climb or gather speed, sailing otherwise. Not changed
  // more than once in a while, or it would flutter.
  function wings(dt, working) {
    m.wingFor += dt;
    const want = working ? 'flap' : 'glide';
    if (m.clip !== 'flap' && m.clip !== 'glide') { play(want, 0.5); m.wingFor = 0; }
    else if (m.clip !== want && m.wingFor > (working ? 0.7 : 1.6)) { play(want, 0.6, m.time % clips[want].seconds); m.wingFor = 0; }
  }

  /** Flies toward a point, banking into its turns and keeping off the ground. */
  function fly(dt, to, speed, { turn = D.turn, accel = 16, clear = D.clear, pose = true, steep = 0.5 } = {}) {
    const d = V.sub(to, m.pos), along = Math.hypot(d[0], d[2]);
    const err = along > 1 ? wrap(bearing(d[0], d[2]) - m.yaw) : 0;
    const most = turn * clamp(52 / Math.max(m.speed, 20), 0.45, 1.3);
    m.yawRate = damp(m.yawRate, clamp(err * 2.4, -most, most), 5, dt);
    m.yaw = wrap(m.yaw + m.yawRate * dt);
    m.roll = damp(m.roll, clamp(m.yawRate * 1.05, -1.05, 1.05), 3.5, dt);
    let wantPitch = clamp(Math.atan2(d[1], Math.max(along, 30)), -0.8, steep);
    // The ground ahead, as far as it will be in a second and a half.
    const f0 = fwdOf(m.yaw);
    let floor = floorAt(m.pos[0], m.pos[2]);
    for (const s of [0.5, 1, 1.6]) floor = Math.max(floor, floorAt(m.pos[0] + f0[0] * m.speed * s, m.pos[2] + f0[2] * m.speed * s));
    floor += clear;
    if (m.pos[1] < floor + 14) wantPitch = Math.max(wantPitch, clamp((floor + 14 - m.pos[1]) / 36, 0, 0.62));
    m.pitch = damp(m.pitch, wantPitch, 2.4, dt);
    const was = m.speed;
    m.speed += clamp(speed - m.speed, -24 * dt, accel * dt);
    m.vel = V.scale(fwdOf(m.yaw, m.pitch), m.speed);
    m.pos = V.mad(m.pos, m.vel, dt);
    if (m.pos[1] < floor) m.pos[1] += (floor - m.pos[1]) * Math.min(1, 6 * dt);
    if (pose) wings(dt, m.speed > was + 0.02 || m.pitch > 0.09 || m.speed < 36);
    return along;
  }

  /** Hangs in the air and drifts toward a point, turning to face a way. */
  function hover(dt, at, faceYaw, { most = D.hoverMost, clear = D.low, pitch = 0, turn = 1.4, quick = 2.6 } = {}) {
    const d = V.sub(at, m.pos), far = V.len(d);
    const want = far > 0.01 ? V.scale(d, Math.min(most, far * 1.3) / far) : [0, 0, 0];
    m.vel = V.lerp(m.vel, want, 1 - Math.exp(-quick * dt));
    m.pos = V.mad(m.pos, m.vel, dt);
    m.speed = V.len(m.vel);
    m.yawRate = clamp(wrap(faceYaw - m.yaw) * 2.5, -turn, turn);
    m.yaw = wrap(m.yaw + m.yawRate * dt);
    const f = fwdOf(m.yaw), r = rightOf(m.yaw);
    m.pitch = damp(m.pitch, clamp(-V.dot(m.vel, f) * 0.006, -0.16, 0.16) + pitch, 4, dt);
    m.roll = damp(m.roll, clamp(V.dot(m.vel, r) * 0.012, -0.3, 0.3), 3, dt);
    const floor = floorAt(m.pos[0], m.pos[2]) + clear;
    if (m.pos[1] < floor) m.pos[1] += (floor - m.pos[1]) * Math.min(1, 6 * dt);
    return far;
  }

  // Stays where it is, coming to rest.
  function hold(dt, { y = null, yaw = m.yaw, pitch = 0, quick = 3 } = {}) {
    m.vel = V.scale(m.vel, Math.exp(-quick * dt));
    m.pos = V.mad(m.pos, m.vel, dt);
    if (y !== null) m.pos[1] = damp(m.pos[1], y, 6, dt);
    m.speed = V.len(m.vel);
    m.yaw = wrap(m.yaw + clamp(wrap(yaw - m.yaw) * 2.5, -1.4, 1.4) * dt);
    m.pitch = damp(m.pitch, pitch, 5, dt);
    m.roll = damp(m.roll, 0, 4, dt);
  }

  // Lying, its trunk is laid on the ground under the trunk: it rests on the higher of the ground
  // under its middle and the ground under its breast and hips (a hollow holds it by its ends, a
  // hump by its middle), and takes the slope under its length and under its breadth. Its neck,
  // tail, wings and legs lie beyond that and are laid to their own ground by whoever poses it
  // (layDragon, src/render/dragon-pose.js), by `lay`.
  const LIE = { fore: 8, aft: 8, side: 5, most: 0.35 };
  function lain() {
    const f = fwdOf(m.yaw), r = [Math.cos(m.yaw), Math.sin(m.yaw)];
    const at = (a, b) => floorAt(m.pos[0] + f[0] * a + r[0] * b, m.pos[2] + f[2] * a + r[1] * b);
    const mid = at(0, 0), fore = at(LIE.fore, 0), aft = at(-LIE.aft, 0), left = at(0, -LIE.side), right = at(0, LIE.side);
    const along = (fore * LIE.aft + aft * LIE.fore) / (LIE.fore + LIE.aft);
    return {
      y: Math.max(mid, along) + D.stand,
      pitch: clamp(Math.atan2(fore - aft, LIE.fore + LIE.aft), -LIE.most, LIE.most),
      roll: clamp(Math.atan2(left - right, 2 * LIE.side), -LIE.most, LIE.most),
    };
  }

  // The breath it holds of its own will (a strafing run, a jet at the sky), outside the fire clip.
  function jet(dt, on) {
    if (on && (!m.jet || m.jet.ended >= 0)) m.jet = { since: 0, ended: -1 };
    if (!m.jet) return;
    m.jet.since += dt;
    if (!on && m.jet.ended < 0) m.jet.ended = 0;
    else if (m.jet.ended >= 0) m.jet.ended += dt;
    if (m.jet.ended > 2) m.jet = null;
  }
  const look = (at, weight = 1) => { m.aimAt = at; m.aim = null; m.aimWeight = weight; };
  const unlook = () => { m.aimAt = null; m.aim = null; m.aimWeight = 0; };

  // ------------------------------------------------------------ what it does
  // Each act: { name, phase, t, step(dt, T) -> true when it is over }. T is who it fights, or null.
  const acts = {
    // At peace: it keeps watch from its beat, sailing round it; goes home to its summit and round
    // that; comes down onto it to stand a while and breathe at the sky; and goes out again.
    roost(start = 'circle') {
      const R = 210;
      return {
        name: 'roost', phase: start, t: 0, until: start === 'beat' ? D.beat.stay * (0.8 + 0.5 * rng()) : 20 + rng() * 18, home: 0,
        step(dt) {
          this.t += dt;
          const top = [lair.x, lair.y, lair.z];
          if (this.phase === 'beat' && beat) {
            unlook();
            m.fire = undefined;
            const a = bearingTo(beat.x, beat.z, m.pos[0], m.pos[2]) + m.spin * 0.5;
            const far = flat(m.pos, [beat.x, 0, beat.z]);
            fly(dt, [beat.x + Math.sin(a) * beat.r, beat.y, beat.z - Math.cos(a) * beat.r], far > beat.r + 500 ? D.fast : 40, { clear: 40 });
            if (far < beat.r + 120) this.home += dt;
            if (this.home > this.until) { this.phase = 'circle'; this.t = 0; this.home = 0; this.until = 20 + rng() * 18; }
          } else if (this.phase === 'circle' || this.phase === 'beat') {
            unlook();
            m.fire = undefined;
            const a = bearingTo(lair.x, lair.z, m.pos[0], m.pos[2]) + m.spin * 0.5;
            const far = flat(m.pos, top);
            fly(dt, [lair.x + Math.sin(a) * R, lair.y + 92, lair.z - Math.cos(a) * R], far > 700 ? D.fast : 40, { clear: 30 });
            if (far < R + 150) this.home += dt;
            if (this.home > this.until && far < R + 90) { this.phase = 'come'; this.t = 0; }
          } else if (this.phase === 'come') {
            // In over the summit, slowing, and down.
            const over = [lair.x, lair.y + D.low + 12, lair.z];
            if (m.clip !== 'hover') play('hover', 0.8);
            const far = hover(dt, over, bearingTo(m.pos[0], m.pos[2], lair.x, lair.z), { most: 30, clear: D.stand });
            if (far < 10 || this.t > 14) { this.phase = 'land'; this.t = 0; this.from = m.pos[1]; play('land', 0.4); }
          } else if (this.phase === 'land') {
            const k = ease(0, clips.land.events.touch, m.time);
            hold(dt, { y: this.from + (lair.y + D.stand - this.from) * k });
            if (!this.touched && m.time >= clips.land.events.touch) { this.touched = true; emit('touch', { at: top, soft: true }); }
            if (done('land')) { play('stand', 0.3); this.phase = 'perch'; this.t = 0; this.until = 16 + rng() * 14; this.breathAt = 4 + rng() * 5; }
          } else if (this.phase === 'perch') {
            hold(dt, { y: lair.y + D.stand });
            // A jet at the sky: its furnace climbs the throat, then the fire. Seen from a long way off.
            const b = this.t - this.breathAt, f = fwdOf(m.yaw);
            if (b > 0 && b < 5.2) {
              m.aim = V.norm([f[0] * 0.75, 0.66, f[2] * 0.75]);
              m.aimAt = null;
              m.aimWeight = ease(0, 0.9, b) * (1 - ease(4.4, 5.2, b));
              m.fire = ease(0, 1.2, b) * (1 - ease(3.9, 4.6, b));
              jet(dt, b > 1.3 && b < 3.8);
              if (!this.said && b > 1.3) { this.said = true; emit('skyfire', {}); }
            } else { unlook(); m.fire = undefined; jet(dt, false); }
            if (this.t > this.until) { this.phase = 'rise'; this.t = 0; play('hover', 0.7); emit('takeoff', { at: top, soft: true }); }
          } else {
            unlook();
            hover(dt, [lair.x, lair.y + D.low + 26, lair.z], m.yaw, { most: 22, clear: D.stand });
            if (this.t > 1.7) {
              m.speed = Math.max(m.speed, 16); m.pitch = 0.1;
              // Rested, it goes out to its beat again.
              Object.assign(this, { phase: beat ? 'beat' : 'circle', t: 0, home: 0, until: beat ? D.beat.stay * (0.8 + 0.5 * rng()) : 20 + rng() * 18 });
            }
          }
          return false;
        },
      };
    },

    // It comes for you from wherever it was, and says so when it is there.
    approach() {
      return {
        name: 'approach', phase: 'come', t: 0,
        step(dt, T) {
          this.t += dt;
          if (this.phase === 'come') {
            unlook();
            const far = flat(m.pos, T.pos);
            const over = Math.max(T.pos[1] + 62, floorAt(T.pos[0], T.pos[2]) + 78);
            fly(dt, [T.pos[0], over, T.pos[2]], far > 900 ? D.far : D.fast, { clear: far > 600 ? 60 : 34, accel: 26 });
            if (far < 300) {
              if (m.arrived) return true;
              this.phase = 'roar'; this.t = 0; play('hover', 0.8);
            }
          } else {
            // Hung in the air before you, it roars. The fight has begun.
            hover(dt, m.pos, bearingTo(m.pos[0], m.pos[2], T.pos[0], T.pos[2]), { most: 10, clear: 34 });
            look(T.pos, ease(0.2, 0.9, this.t));
            m.fire = Math.sin(clamp(this.t / 2.4) * Math.PI) * 0.85;
            if (!this.roared && this.t > 0.6) { this.roared = true; m.arrived = true; emit('arrive', {}); emit('roar', { strength: 1 }); }
            if (this.t > 2.5) { m.fire = undefined; unlook(); return true; }
          }
          return false;
        },
      };
    },

    // Hung in the air where it is, looking at you. (A scene for a judge; in the fight it hangs
    // so only inside its other acts.)
    hang(seconds = 8) {
      return {
        name: 'hang', phase: 'hang', t: 0, at: [...m.pos], yaw: m.yaw,
        step(dt, T) {
          look(T.pos, 0.6);
          hover(dt, this.at, this.yaw, { most: 6, clear: D.low });
          return (this.t += dt) > seconds;
        },
      };
    },

    // A turn round you, high and out of reach of the ground: the breath between its attacks.
    circle(seconds = 3) {
      return {
        name: 'circle', phase: 'circle', t: 0,
        step(dt, T) {
          unlook();
          const a = bearingTo(T.pos[0], T.pos[2], m.pos[0], m.pos[2]) + m.spin * 0.55, R = 165;
          const y = T.air ? T.pos[1] + 34 : floorAt(T.pos[0], T.pos[2]) + 74;
          fly(dt, [T.pos[0] + Math.sin(a) * R, y, T.pos[2] - Math.cos(a) * R], D.cruise + (m.enraged ? 8 : 0), { clear: 34 });
          return (this.t += dt) > seconds;
        },
      };
    },

    // The strafing run: out, round, and then straight over you, low, burning a line through where you stand.
    strafe() {
      const S = D.strafe;
      return {
        name: 'strafe', phase: 'out', t: 0,
        step(dt, T) {
          this.t += dt;
          const speed = S.speed + (m.enraged ? 8 : 0);
          if (this.phase === 'out') {
            unlook();
            // Away from you until there is room to turn and come back straight.
            const u = V.norm([m.pos[0] - T.feet[0], 0, m.pos[2] - T.feet[2]]);
            const far = flat(m.pos, T.feet);
            fly(dt, [T.feet[0] + u[0] * (S.from + 160), floorAt(T.feet[0], T.feet[2]) + 70, T.feet[2] + u[2] * (S.from + 160)], D.fast, { clear: 34 });
            if (far > S.from || this.t > 7) { this.phase = 'turn'; this.t = 0; }
          } else if (this.phase === 'turn') {
            const far = fly(dt, [T.feet[0], floorAt(T.feet[0], T.feet[2]) + S.height + 8, T.feet[2]], speed, { turn: 1.25, clear: 30 });
            const off = Math.abs(wrap(bearingTo(m.pos[0], m.pos[2], T.feet[0], T.feet[2]) - m.yaw));
            // The line is fixed here: from where it is, through where you are, and on.
            if ((off < 0.16 && far < speed * S.warn + S.lead + 60 && far > 90) || this.t > 9) {
              const dir = V.norm([T.feet[0] - m.pos[0], 0, T.feet[2] - m.pos[2]]);
              const first = far - 30, lastAt = far + 130;
              this.dir = dir;
              this.origin = [m.pos[0], m.pos[2]];
              this.end = lastAt;
              this.line = { from: [m.pos[0] + dir[0] * first, m.pos[2] + dir[2] * first], to: [m.pos[0] + dir[0] * lastAt, m.pos[2] + dir[2] * lastAt] };
              // Fire begins when the ground it points at is the start of the line.
              this.lightAt = Math.max(S.warn, (first - S.lead) / speed);
              this.phase = 'run'; this.t = 0;
              emit('windup', { attack: 'strafe', warn: this.lightAt, line: this.line, speed });
            }
          } else if (this.phase === 'run') {
            const gone = (m.pos[0] - this.origin[0]) * this.dir[0] + (m.pos[2] - this.origin[1]) * this.dir[2];
            const ahead = [this.origin[0] + this.dir[0] * (gone + 400), 0, this.origin[1] + this.dir[2] * (gone + 400)];
            ahead[1] = floorAt(m.pos[0] + this.dir[0] * 30, m.pos[2] + this.dir[2] * 30) + S.height;
            fly(dt, ahead, speed, { turn: 0.5, clear: 26, pose: false, steep: 0.3 });
            m.pos[1] = damp(m.pos[1], ahead[1], 1.6, dt);
            if (m.clip !== 'glide') play('glide', 0.5);
            // The furnace, then the fire, laid on the ground a little ahead of it.
            const lit = this.t >= this.lightAt, over = this.t > this.lightAt + S.run || gone + S.lead > this.end;
            m.fire = over ? 1 - ease(0, 0.6, this.t - this.lightAt - S.run) : ease(0, this.lightAt * 0.9, this.t);
            const gx = m.pos[0] + this.dir[0] * S.lead, gz = m.pos[2] + this.dir[2] * S.lead;
            look([gx, floorAt(gx, gz), gz], ease(0, 0.5, this.t) * (over ? 1 - ease(0, 0.8, this.t - this.lightAt - S.run) : 1));
            jet(dt, lit && !over);
            m.attack = lit && !over ? (m.attack ?? { kind: 'fire', victims: new Set() }) : null;
            if (over && this.t > this.lightAt + S.run + 0.9) { this.phase = 'climb'; this.t = 0; }
          } else {
            m.attack = null;
            m.fire = undefined;
            unlook();
            jet(dt, false);
            const f = fwdOf(m.yaw);
            fly(dt, [m.pos[0] + f[0] * 300, m.pos[1] + 90, m.pos[2] + f[2] * 300], D.cruise, { clear: 30 });
            if (this.t > 1.5) return true;
          }
          return false;
        },
      };
    },

    // The swoop: up above you, a stoop that can be read, then a dive along a line it cannot much change.
    swoop() {
      const S = D.swoop;
      return {
        name: 'swoop', phase: 'gain', t: 0,
        step(dt, T) {
          this.t += dt;
          if (this.phase === 'gain') {
            unlook();
            const u = V.norm([m.pos[0] - T.pos[0], 0, m.pos[2] - T.pos[2]]);
            const want = [T.pos[0] + u[0] * S.from, Math.max(T.pos[1] + S.above, floorAt(T.pos[0], T.pos[2]) + S.above), T.pos[2] + u[2] * S.from];
            const far = V.dist(m.pos, want);
            fly(dt, want, D.fast, { clear: 34, accel: 24 });
            if ((far < 90 && m.pos[1] > T.pos[1] + S.above * 0.6) || this.t > 6) { this.phase = 'stoop'; this.t = 0; play('stoop', 0.35); emit('windup', { attack: 'swoop', warn: clips.stoop.seconds }); }
          } else if (this.phase === 'stoop') {
            // It checks in the air, rears, folds: the warning.
            hold(dt, { yaw: bearingTo(m.pos[0], m.pos[2], T.pos[0], T.pos[2]), quick: 1.6 });
            look(T.pos, 0.8);
            if (done('stoop')) {
              play('dive', 0.12);
              unlook();
              // Where you will be when it gets there, if you do nothing.
              const far = V.dist(m.pos, T.pos), lead = Math.min(far / D.dive, 1.3);
              this.at = V.mad(T.pos, T.vel, lead * 0.8);
              // It tips over into the dive in a third of a second: nothing of it turns or starts in one tick.
              this.phase = 'dive'; this.t = 0;
              m.attack = { kind: 'swoop', victims: new Set() };
            }
          } else if (this.phase === 'dive') {
            // A little of the turn is still its own: enough to follow one who flies straight on.
            const want = V.mad(T.pos, T.vel, 0.25), d = V.sub(want, m.pos), far = V.len(d);
            const f = fwdOf(m.yaw, m.pitch);
            const turn = this.t < 0.4 ? 5.5 : 0.42;
            const k = Math.min(1, turn * dt / Math.max(1e-3, Math.acos(clamp(V.dot(f, d) / (far || 1), -1, 1))));
            const dir = V.norm(V.lerp(f, V.scale(d, 1 / (far || 1)), k));
            m.yaw = bearing(dir[0], dir[2]);
            m.pitch = Math.asin(clamp(dir[1], -1, 1));
            m.roll = damp(m.roll, 0, 3, dt);
            m.speed = Math.min(D.dive, m.speed + (this.t < 0.4 ? 150 : 70) * dt);
            m.vel = V.scale(dir, m.speed);
            m.pos = V.mad(m.pos, m.vel, dt);
            const low = m.pos[1] < floorAt(m.pos[0] + dir[0] * m.speed * 0.5, m.pos[2] + dir[2] * m.speed * 0.5) + D.clear + 4;
            const past = V.dot(d, dir) < -12;
            if (low || past || this.t > 4.5 || m.attack?.victims.size) { m.attack = null; this.phase = 'pull'; this.t = 0; }
          } else {
            const f = fwdOf(m.yaw);
            fly(dt, [m.pos[0] + f[0] * 260, m.pos[1] + 110, m.pos[2] + f[2] * 260], D.fast, { clear: D.clear, steep: 0.62 });
            if (this.t > 1.7) return true;
          }
          return false;
        },
      };
    },

    // Down to you: a low hover within reach of the ground, and a string of what it does there.
    low() {
      const string = m.enraged ? 3 : 2;
      return {
        name: 'low', phase: 'come', t: 0, done: 0, /** @type {any} */ sub: null,
        step(dt, T) {
          this.t += dt;
          if (this.sub) {
            if (!this.sub.step(dt, T)) { this.phase = this.sub.name; return false; }
            this.sub = null; this.done++; this.t = 0; this.phase = 'come';
            m.last = '';
            return this.done >= string;
          }
          if (T.air && T.clear > 40 && flat(m.pos, T.pos) > 70) return true;       // you left the ground: so does it
          const u = V.norm([m.pos[0] - T.feet[0], 0, m.pos[2] - T.feet[2]]);
          const spot = [T.feet[0] + u[0] * 32, 0, T.feet[2] + u[2] * 32];
          spot[1] = Math.max(floorAt(spot[0], spot[2]), floorAt(T.feet[0], T.feet[2]) - 4) + D.low;
          const far = V.dist(m.pos, spot), face = bearingTo(m.pos[0], m.pos[2], T.feet[0], T.feet[2]);
          if (far > 90 && m.clip !== 'hover') fly(dt, spot, 42, { clear: D.low + 6 });
          else {
            if (m.clip !== 'hover') { play('hover', 0.7); emit('low', {}); }
            hover(dt, spot, face, { most: 28 });
            look(T.pos, 0.6);
          }
          const d = flat(m.pos, T.feet), side = Math.abs(wrap(face - m.yaw));
          const ready = m.clip === 'hover' && !m.from && m.speed < 12 && Math.abs(m.pos[1] - spot[1]) < 5;
          if (ready && (far < 12 || this.t > 4.5)) {
            if (d < D.tail.within && (side > 1 || this.lastSub === 'bite' || rng() < 0.28)) this.sub = acts.tail();
            else if (d < D.bite.within && side < 1.1) this.sub = acts.bite();
            else if (d > D.fire.near && d < D.fire.far + 20) this.sub = acts.breath();
            else if (this.t > 7) return true;
            if (this.sub) this.lastSub = this.sub.name;
          }
          return false;
        },
      };
    },

    // The bite: the head drawn back (the warning), then it strikes at the place you stood when it
    // made up its mind. Once that place is fixed the body is brought to where the mouth, struck
    // out as the clip strikes it, comes down on it exactly.
    bite() {
      const B = D.bite, [ahead, up] = measures.bite;
      // The mouth at the strike, from the body's middle, with the body pitched as it will be.
      const reach = ahead * Math.cos(B.pitch) - up * Math.sin(B.pitch), drop = ahead * Math.sin(B.pitch) + up * Math.cos(B.pitch);
      const placed = (at, face) => {
        const f = fwdOf(face), x = at[0] - f[0] * reach, z = at[2] - f[2] * reach;
        return [x, Math.max(at[1] - drop, floorAt(x, z) + B.least), z];
      };
      return {
        name: 'bite', phase: 'windup', t: 0, /** @type {number[] | null} */ at: null, face: 0, /** @type {any} */ from: null,
        step(dt, T) {
          if (this.t === 0) { play('bite', 0.2); emit('windup', { attack: 'bite', warn: (B.hit - 0.04) / B.slow }); }
          this.t += dt;
          const t = m.time;
          m.rate = t < B.hit - 0.05 ? B.slow : 1;
          if (!this.at) {
            // Its eye is on you still: it drifts to where it would strike from.
            const at = [T.feet[0], T.feet[1] + 0.9, T.feet[2]], face = bearingTo(m.pos[0], m.pos[2], at[0], at[2]);
            hover(dt, placed(at, face), face, { most: 30, clear: B.least, turn: 1.6, quick: 5 });
            look(at, ease(0.05, 0.2, t));
            if (t >= B.freeze) {
              Object.assign(this, { at, face, from: { pos: [...m.pos], yaw: m.yaw, pitch: m.pitch, roll: m.roll, t } });
              emit('mark', { attack: 'bite', at, warn: (B.hit - 0.04 - t) / B.slow, radius: 5 });
            }
          } else if (t < B.back) {
            const k = ease(this.from.t, B.hit - 0.1, t), was = m.pos;
            m.pos = V.lerp(this.from.pos, placed(this.at, this.face), k);
            m.vel = V.scale(V.sub(m.pos, was), 1 / dt);
            m.speed = V.len(m.vel);
            m.yaw = wrap(this.from.yaw + wrap(this.face - this.from.yaw) * k);
            m.pitch = this.from.pitch + (B.pitch - this.from.pitch) * ease(0.42, B.hit - 0.1, t);
            m.roll = this.from.roll * (1 - k);
            // It looks at you while the head is back; the strike itself is the clip's own.
            look(this.at, 1 - ease(0.45, 0.6, t));
          } else {
            unlook();
            hover(dt, [m.pos[0], floorAt(m.pos[0], m.pos[2]) + D.low, m.pos[2]], m.yaw, { most: 12, clear: B.least });
          }
          const open = t >= B.hit - 0.04 && t <= B.hit + 0.09;
          m.attack = open ? (m.attack ?? { kind: 'bite', at: this.at, victims: new Set() }) : null;
          if (done('bite')) { m.attack = null; unlook(); play('hover', 0.3); return true; }
          return false;
        },
      };
    },

    // The tail: it coils (the warning), drops, and turns once, the tail raking the ground all round it.
    tail() {
      const W = D.tail;
      return {
        name: 'tail', phase: 'windup', t: 0,
        step(dt) {
          if (this.t === 0) { play('tailswipe', 0.2); emit('windup', { attack: 'tail', warn: W.from, at: [m.pos[0], floorAt(m.pos[0], m.pos[2]), m.pos[2]], radius: 30 }); this.yaw = m.yaw; }
          this.t += dt;
          const t = m.time, g = floorAt(m.pos[0], m.pos[2]);
          unlook();
          const drop = ease(W.from - 0.02, W.from + 0.22, t) * (1 - ease(1.5, 2.2, t));
          hold(dt, { y: g + D.low - W.drop * drop, yaw: this.yaw, quick: 4 });
          const open = t >= W.from && t <= W.to;
          m.attack = open ? (m.attack ?? { kind: 'tail', victims: new Set() }) : null;
          if (done('tailswipe')) { m.attack = null; play('hover', 0.3); return true; }
          return false;
        },
      };
    },

    // The breath, hung in the air: the furnace climbs its throat for a second, then fire, and the
    // fire follows you no faster than a run.
    breath() {
      const F = D.fire;
      return {
        name: 'breath', phase: 'windup', t: 0, /** @type {number[] | null} */ at: null,
        step(dt, T) {
          if (this.t === 0) {
            play('fire', 0.3);
            this.at = T.air ? [...T.pos] : [T.feet[0], T.feet[1] + 0.6, T.feet[2]];
            this.lockAt = T.air ? clips.fire.events.active : clips.fire.events.active - F.lock;
            emit('windup', { attack: 'breath', warn: clips.fire.events.active });
            emit('mark', { attack: 'breath', at: this.at, warn: this.lockAt, radius: 8, follow: true });
          }
          this.t += dt;
          const t = m.time, want = T.air ? T.pos : [T.feet[0], T.feet[1] + 0.6, T.feet[2]];
          // It keeps you in its eye until its mind is made up (the place is marked, a little before
          // the fire comes); after that the fire is slower than you are.
          const far = V.dist(m.pos, want);
          if (!this.locked && t >= this.lockAt) {
            this.locked = true;
            if (!T.air) emit('mark', { attack: 'breath', at: [...this.at], warn: clips.fire.events.active - t, radius: 7 });
          }
          const most = (!this.locked ? 60 : T.air ? F.trackAir * far : F.track) * dt;
          const d = V.sub(want, this.at), gap = V.len(d);
          this.at = gap > most ? V.mad(this.at, d, most / gap) : [...want];
          look(this.at, ease(0, 0.6, t) * (1 - ease(clips.fire.events.recover, clips.fire.seconds, t)));
          const face = bearingTo(m.pos[0], m.pos[2], this.at[0], this.at[2]);
          hover(dt, m.pos, face, { most: 6, clear: T.air ? 30 : D.low, turn: 0.9 });
          const open = t >= clips.fire.events.active && t <= clips.fire.events.recover;
          m.attack = open ? (m.attack ?? { kind: 'fire', victims: new Set() }) : null;
          if (done('fire')) { m.attack = null; unlook(); play('hover', 0.3); return true; }
          return false;
        },
      };
    },

    // Spent: it sets down and stands, sides heaving. This is when to hit it.
    spent() {
      return {
        name: 'spent', phase: 'land', t: 0,
        step(dt, T) {
          this.t += dt;
          const g = floorAt(m.pos[0], m.pos[2]);
          if (this.phase === 'land') {
            if (this.t === dt) {
              if (!standable(m.pos[0], m.pos[2])) { this.phase = 'pant'; play('hover', 0.4); return false; }
              play('land', 0.35); this.from = m.pos[1];
            }
            hold(dt, { y: this.from + (g + D.stand - this.from) * ease(0, clips.land.events.touch, m.time) });
            if (!this.touched && m.time >= clips.land.events.touch) { this.touched = true; emit('touch', { at: [m.pos[0], g, m.pos[2]] }); }
            if (done('land')) { play('stand', 0.3); this.phase = 'stand'; this.t = 0; emit('spent', {}); }
          } else if (this.phase === 'pant') {
            // Nowhere to stand (water, a steep place): it hangs low instead.
            hover(dt, [m.pos[0], g + D.low, m.pos[2]], bearingTo(m.pos[0], m.pos[2], T.pos[0], T.pos[2]), { most: 6 });
            if (this.t > D.spent * 0.8) return true;
          } else if (this.phase === 'stand') {
            hold(dt, { y: g + D.stand });
            look(T.pos, 0.75);
            if (this.t > D.spent * (m.enraged ? 0.7 : 1)) { this.phase = 'rise'; this.t = 0; play('hover', 0.6); emit('takeoff', { at: [m.pos[0], g, m.pos[2]] }); }
          } else {
            unlook();
            hover(dt, [m.pos[0], g + D.low + 16, m.pos[2]], m.yaw, { most: 20, clear: D.stand });
            if (this.t > 1.5) { m.speed = Math.max(m.speed, 14); return true; }
          }
          return false;
        },
      };
    },

    // Staggered: it flinches, falls out of the air onto its breast, lies there, and rights itself.
    down() {
      return {
        name: 'down', phase: 'flinch', t: 0,
        step(dt) {
          this.t += dt;
          const g = floorAt(m.pos[0], m.pos[2]), dry = !wetAt(m.pos[0], m.pos[2]);
          m.attack = null;
          m.fire = undefined;
          unlook();
          jet(dt, false);
          if (this.phase === 'flinch') {
            if (this.t === dt) { play('hit', 0.1); this.vy = 0; }
            hold(dt, { quick: 2.4 });
            if (this.t > 0.55) {
              if (!dry) { if (done('hit')) { play('hover', 0.4); return true; } }
              else { this.phase = 'fall'; this.t = 0; play('fall', 0.4); }
            }
          } else if (this.phase === 'fall') {
            this.vy = Math.max(this.vy - 34 * dt, -48);
            m.vel = [m.vel[0] * Math.exp(-1.2 * dt), this.vy, m.vel[2] * Math.exp(-1.2 * dt)];
            m.pos = V.mad(m.pos, m.vel, dt);
            m.pitch = damp(m.pitch, 0, 3, dt); m.roll = damp(m.roll, 0, 3, dt);
            if (m.pos[1] <= g + D.stand) {
              m.pos[1] = g + D.stand;
              m.vel = [0, 0, 0]; m.speed = 0;
              play('crash', 0.1);
              this.phase = 'lie'; this.t = 0;
              m.exposed = true;
              emit('slam', { at: [m.pos[0], g, m.pos[2]], speed: -this.vy });
            }
          } else if (this.phase === 'lie') {
            const L = lain();
            m.lying = true;
            m.pos[1] = damp(m.pos[1], L.y, 8, dt); m.pitch = damp(m.pitch, L.pitch, 6, dt); m.roll = damp(m.roll, L.roll, 6, dt);
            if (this.t > D.down.time) { this.phase = 'rise'; this.t = 0; m.exposed = false; play('stand', 1.0); emit('rights', { at: [m.pos[0], g, m.pos[2]] }); }
          } else if (this.phase === 'rise') {
            // It gets its feet under it on the slope it lay on, and levels as it leaves the ground.
            const L = lain();
            m.rising = true;
            m.pos[1] = damp(m.pos[1], L.y, 8, dt); m.pitch = damp(m.pitch, L.pitch, 6, dt); m.roll = damp(m.roll, L.roll, 6, dt);
            if (this.t > 1.25) { this.phase = 'up'; this.t = 0; play('hover', 0.6); emit('roar', { strength: 0.7 }); emit('takeoff', { at: [m.pos[0], g, m.pos[2]] }); }
          } else {
            hover(dt, [m.pos[0], g + D.low + 14, m.pos[2]], m.yaw, { most: 20, clear: D.stand });
            m.rising = this.t < 0.5;
            if (this.t > 1.4) { m.speed = Math.max(m.speed, 14); return true; }
          }
          return false;
        },
      };
    },

    // Killed: it rears, goes limp, falls, and the ground takes it.
    die() {
      return {
        name: 'die', phase: 'death', t: 0, vy: 0,
        step(dt) {
          this.t += dt;
          const g = floorAt(m.pos[0], m.pos[2]), wet = wetAt(m.pos[0], m.pos[2]);
          m.attack = null; m.fire = undefined; m.exposed = false;
          unlook();
          jet(dt, false);
          if (this.phase === 'death') {
            if (this.t === dt) {
              play('death', 0.25);
              // In the air it rears a last time before nothing holds it. On the ground it dies where it stands or lies.
              this.top = m.pos[1] - g < D.stand + D.crash.onGround ? m.pos[1] : Math.max(m.pos[1], g + D.low + 6);
              this.fellFrom = this.top - (g + D.stand);
            }
            const limp = clips.death.events.limp;
            // A last rearing up, if it was low; then nothing holds it.
            if (m.time < limp) hold(dt, { y: this.top, quick: 1.8 });
            else {
              this.vy = Math.max(this.vy - 20 * dt, -50);
              m.vel = [m.vel[0] * Math.exp(-1.5 * dt), this.vy, m.vel[2] * Math.exp(-1.5 * dt)];
              m.pos = V.mad(m.pos, m.vel, dt);
            }
            m.pitch = damp(m.pitch, 0, 2, dt); m.roll = damp(m.roll, 0, 2, dt);
            if (!this.told && m.time >= limp) { this.told = true; emit('falling', { at: [m.pos[0], g, m.pos[2]], wet, fell: this.fellFrom }); }
            if (done('death')) { this.phase = 'fall'; play('fall', 0.25); }
            if (m.pos[1] <= g + D.stand) this.land(g, wet);
          } else if (this.phase === 'fall') {
            this.vy = Math.max(this.vy - 30 * dt, -58);
            m.vel = [m.vel[0] * Math.exp(-1.5 * dt), this.vy, m.vel[2] * Math.exp(-1.5 * dt)];
            m.pos = V.mad(m.pos, m.vel, dt);
            m.yaw = wrap(m.yaw + 0.35 * dt);
            if (m.pos[1] <= g + D.stand) this.land(g, wet);
          } else if (this.phase === 'lie') {
            // The ground is cut from under it: it settles into its crater. In the sea it sinks.
            // (Far from the player the land is known only roughly: as they come near and it is
            // known better, the body is laid on the ground that is there, up or down.)
            if (this.wet) { m.pos[1] -= 2.6 * dt; if (m.pos[1] < -46) { m.mode = 'gone'; return true; } }
            else {
              const L = lain();
              m.lying = true;
              m.pos[1] += clamp(L.y - m.pos[1], -16 * dt, 16 * dt);
              m.pitch = damp(m.pitch, L.pitch, 4, dt); m.roll = damp(m.roll, L.roll, 4, dt);
            }
          }
          return false;
        },
        land(g, wet) {
          m.pos[1] = g + D.stand;
          m.vel = [0, 0, 0]; m.speed = 0;
          play('crash', 0.1);
          this.phase = 'lie'; this.wet = wet;
          m.mode = 'dead';
          emit('crashed', { at: [m.pos[0], g, m.pos[2]], wet, fell: this.fellFrom, speed: -this.vy });
        },
      };
    },

    // Home again.
    home() {
      return {
        name: 'home', phase: 'fly', t: 0,
        step(dt) {
          unlook();
          m.fire = undefined;
          jet(dt, false);
          if (m.clip !== 'flap' && m.clip !== 'glide') play('flap', 0.7);
          const far = fly(dt, [lair.x + 200, lair.y + 92, lair.z], D.fast, { clear: 44 });
          return far < 320;
        },
      };
    },
  };

  // ------------------------------------------------------------ the director
  /** @type {string[]} */
  let queue = [];
  function next(T) {
    if (!m.arrived || flat(m.pos, T.pos) > 520) return acts.approach();
    if (T.air) {
      queue = [];
      const far = V.dist(m.pos, T.pos), r = rng();
      let pick = r < 0.5 ? 'swoop' : r < 0.82 ? 'breath' : 'circle';
      if (pick === m.last) pick = pick === 'swoop' ? 'breath' : 'swoop';
      if (pick === 'breath' && (far < 40 || far > 110)) pick = far > 110 ? 'close' : 'swoop';
      m.last = pick;
      if (pick === 'close') return acts.near();
      return pick === 'swoop' ? acts.swoop() : pick === 'breath' ? acts.breath() : acts.circle(1.6 + rng() * 1.6);
    }
    if (!queue.length) {
      m.round++;
      const far = flat(m.pos, T.pos);
      queue = m.enraged ? ['strafe', 'low', 'spent', 'strafe'] : ['strafe', 'low', 'spent', 'circle'];
      // Already on top of you (you landed under it): it does not go away to come back.
      if (far < 120 && m.round > 1 && rng() < 0.5) queue.shift();
    }
    const name = /** @type {string} */ (queue.shift());
    m.last = name;
    return name === 'circle' ? acts.circle((m.enraged ? 1.2 : 2.2) + rng() * 1.6) : acts[name]();
  }
  // Closing on one in the air until it is near enough to breathe at.
  acts.near = () => ({
    name: 'near', phase: 'close', t: 0,
    step(dt, T) {
      unlook();
      const far = V.dist(m.pos, T.pos);
      fly(dt, [T.pos[0], T.pos[1] + 12, T.pos[2]], D.fast, { clear: 30, accel: 24 });
      return far < 96 || (this.t += dt) > 5;
    },
  });

  function begin(act) {
    m.act = act;
    m.attack = null;
  }
  // A world's first sight of it: on its beat, where the one who wakes will see it.
  if (beat) {
    Object.assign(m, { pos: [beat.x + beat.r, beat.y, beat.z], yaw: 0, floor: Math.max(beat.y - 120, 0) });
    begin(acts.roost('beat'));
  }

  return {
    m, acts, DRAGON: D,
    get mode() { return m.mode; },
    /** What the picture and the rules pose from (src/render/dragon-pose.js). */
    state() {
      return {
        pos: m.pos, quat: Q.euler(m.yaw, m.pitch, m.roll), clip: m.clip, time: m.time,
        from: m.from ? { clip: m.from.clip, time: m.from.time } : null, mix: m.mix,
        aimAt: m.aimAt, aim: m.aim, aimWeight: m.aimWeight, lay: m.lay, rising: m.rising,
        fire: m.fire === undefined ? (m.enraged && (m.clip === 'glide' || m.clip === 'flap' || m.clip === 'hover' || m.clip === 'stand') ? 0.3 : undefined) : m.fire,
        breath: m.jet ? 1 : undefined, breathSince: m.jet ? m.jet.since : undefined, breathEnded: m.jet ? m.jet.ended : undefined,
        vel: m.vel, clock: m.clock, hurt: 0, scale: 1,
      };
    },
    /** It has seen you, or been struck, or been called: the fight is on. @param {string} why */
    provoke(why) {
      if (m.mode !== 'roost' && m.mode !== 'home') return false;
      m.mode = 'engage';
      m.banished = false;
      m.engagedFor = 0; m.awayFor = 0; m.round = 0; m.arrived = false;
      queue = [];
      // Wherever it was (on its summit, half-way home), it comes.
      if (m.clip === 'stand' || m.clip === 'land') { play('hover', 0.7); emit('takeoff', { at: [m.pos[0], m.pos[1] - D.stand, m.pos[2]], soft: true }); }
      jet(0, false);
      m.fire = undefined;
      begin(acts.approach());
      emit('provoked', { why });
      return true;
    },
    /** It breaks off and goes home. @param {string} why @param {boolean} [banished] it will not notice you again until called or struck */
    dismiss(why, banished = false) {
      if (banished) m.banished = true;
      if (m.mode !== 'engage') return false;
      // Whatever it had begun on the ground it finishes getting up from; in the air it simply turns.
      m.mode = 'home';
      m.attack = null;
      m.exposed = false;
      if (m.clip !== 'glide' && m.clip !== 'flap') play('hover', 0.5);
      begin(acts.home());
      emit('leaves', { why });
      return true;
    },
    /** Its poise is broken: it is struck down. */
    stagger() {
      if (m.mode !== 'engage' || m.act?.name === 'down') return false;
      begin(acts.down());
      emit('staggered', {});
      return true;
    },
    /** It is dead: nothing else it was doing matters. */
    die() {
      if (m.mode === 'dying' || m.mode === 'dead' || m.mode === 'gone') return false;
      m.mode = 'dying';
      const g = floorAt(m.pos[0], m.pos[2]);
      begin(acts.die());
      emit('dying', { grounded: m.pos[1] - g < D.stand + D.crash.onGround });
      return true;
    },
    /** A new dragon, whole, at the roost. */
    reborn() {
      Object.assign(m, { pos: [lair.x + 200, lair.y + 95, lair.z], vel: [0, 0, 0], yaw: 0, pitch: 0, roll: 0, speed: 40, mode: 'roost', exposed: false, enraged: false, arrived: false, banished: false, lying: false, lay: 0, rising: false, jet: null, fire: undefined, attack: null });
      play('glide', 0);
      begin(acts.roost());
    },
    /** @param {boolean} on */
    enrage(on) { if (on && !m.enraged) { m.enraged = true; emit('enraged', {}); } },
    /** For a check, or a scene: begins an act by name at once (the fight goes on from it). @param {string} name */
    force(name) {
      if (!acts[name] || m.mode === 'dying' || m.mode === 'dead' || m.mode === 'gone') return false;
      if (m.mode !== 'engage') { m.mode = 'engage'; m.arrived = true; }
      queue = [];
      begin(acts[name]());
      return true;
    },
    /** It draws off and turns about them for a while (they are down, or have just risen). @param {number} seconds */
    breather(seconds) {
      if (m.mode !== 'engage' || !m.arrived || m.act?.name === 'down' || m.act?.name === 'spent') return false;
      queue = [];
      m.fire = undefined;
      jet(0, false);
      if (m.clip !== 'glide' && m.clip !== 'flap') play('flap', 0.6);
      begin(acts.circle(seconds));
      return true;
    },
    play,

    /**
     * One tick. T: who it fights ({ pos, feet, vel, clear, air, ok }), or null when there is no one to fight.
     * @param {number} dt @param {any} T
     */
    step(dt, T) {
      m.clock += dt;
      if (m.mode === 'gone') return;
      const g = ground(m.pos[0], m.pos[2]);
      if (g !== null) m.floor = Math.max(g, 0);
      else if (flat(m.pos, [lair.x, 0, lair.z]) < 400) m.floor = lair.y - 60;
      if (m.mode === 'engage') {
        m.engagedFor += dt;
        // Too far for too long, or no one left to fight: it goes home.
        const far = T ? flat(m.pos, T.pos) : Infinity;
        m.awayFor = !T || !T.ok ? m.awayFor + dt * 3 : far > D.leash ? m.awayFor + dt : 0;
        const busy = m.act && (m.act.name === 'down' || m.act.name === 'spent' && m.act.phase !== 'stand');
        if (m.awayFor > D.leashFor && !busy) this.dismiss(T && T.ok ? 'far' : 'none');
      }
      if (!m.act) begin(m.mode === 'engage' && T ? next(T) : m.mode === 'home' ? acts.home() : acts.roost());
      // With no one to fight, what it holds mid-fight is seen through against where they last were.
      const who = T ?? m.lastT ?? { pos: [...m.pos], feet: [m.pos[0], m.floor, m.pos[2]], vel: [0, 0, 0], clear: 0, air: false, ok: false };
      if (T) m.lastT = T;
      m.lying = m.rising = false;
      const over = m.act.step(dt, who);
      // Laid to the ground as the crash of it comes to rest (its breast is down at once, its wings
      // and tail a second after), and let go of as it gets up.
      m.lay = m.lying && m.clip === 'crash' ? Math.max(m.lay, smoothstep(0.25, 1.1, m.time)) : clamp(m.lay - dt / 0.7);
      animate(dt);
      if (over) {
        const was = m.act.name;
        m.act = null;
        m.attack = null;
        if (m.mode === 'home' && was === 'home') { m.mode = 'roost'; emit('home', {}); }
      }
    },
    drain() { const e = m.events; m.events = []; return e; },
  };
}
