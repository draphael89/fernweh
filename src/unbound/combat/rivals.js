// Wizards who are not the player.
//
// A rival stands on the player's own legs (src/hunt/legs.js) and flies on the player's own wings
// (src/sim/flight.js), and is handed commands shaped like the player's hands each tick: a stick,
// a run, and which of attack, heavy and special are pressed. Its moves are the player's moves,
// through the same code (kit.js), at a share of their strength (tune.js RIVAL.power). What is
// here is only the mind that works those hands, and it plays by the rule every foe does: a cast
// is shown before it is let go (RIVAL.tell and longer), and after it the rival is open.
//
//   on foot   it keeps a range it likes and circles; throws bolts in twos and threes, gathers an
//             orb, answers anyone who comes close with the nova, and wards a bolt it sees coming
//             (a ward raised in the instant sends the bolt back).
//   on wing   when the player takes to the air and stays there it follows as a bird, rakes and
//             looses feathers; when the player comes down, so does it.
import { bearingTo, clamp, wrap, V } from '../../core/math.js';
import { createLegs } from '../../hunt/legs.js';
import { createFlight, forwardOf } from '../../sim/flight.js';
import { idle, steerTo } from '../../hunt/pilot.js';
import { createKit } from './kit.js';
import { ATTACKS, RIVAL } from './tune.js';

/** @param {any} S the shared services @param {any} bolts createBolts() */
export function createRivals(S, bolts) {
  const { game, combat, fx, audio, bus, time, player, life } = S;
  const { land } = game;
  const rng = S.rng('combat:rivals');
  /** @type {any[]} */
  const list = [];
  let made = 0;
  const hue = fx.HUES.ember, onlyPlayer = (r) => ({ except: r.c, where: (c) => c.team === 'player' });
  const ground = (x, z) => Math.max(land.heightAt(x, z), 0);

  const feetOf = (r) => {
    if (r.form === 'bird') { const p = r.flight.state.pos; return [p[0], p[1] - 0.6, p[2]]; }
    const s = r.legs.man.state;
    return [s.x, s.y, s.z];
  };
  const puff = (at, n = 30) => {
    fx.particles('spark', n, at, { spread: 9, up: 4, size: 0.14, life: 0.7, colour: hue, glow: 3.4, drag: 1.6, fall: 3, radius: 0.8 });
    fx.particles('smoke', 14, at, { spread: 4, up: 2, size: 1.4, life: 1, colour: fx.HUES.smoke, alpha: 0.6, grow: 1.6, drag: 1.6, fall: -0.6, radius: 0.8 });
    fx.light(at, { colour: hue, power: 12, reach: 26, life: 0.35 });
  };

  /**
   * A rival, standing at a place.
   * @param {number} x @param {number} z @param {{ tier?: number, hp?: number }} [how]
   */
  function spawn(x, z, { tier = 0, hp = RIVAL.hp } = {}) {
    const slot = [0, 1].find((i) => !list.some((r) => r.slot === i));
    if (slot === undefined) return null;
    const f = player.feet(), heading = bearingTo(x, z, f[0], f[2]);
    const r = /** @type {any} */ ({
      slot, n: ++made, name: RIVAL.names[Math.min(tier, RIVAL.names.length - 1)], form: 'wizard',
      legs: createLegs(land, 'person', { x, z, heading }), flight: null, look: { yaw: heading, pitch: 0 },
      mode: 'come', t: 0, cast: '', lands: 0, rest: 1.4, left: 0, next: 0, side: rng.sign(), seen: null, wardUntil: 0,
      shifts: 0, shiftedAt: -9, aloftFor: 0, downFor: 0, appear: 0, dying: 0, glow: 0,
    });
    r.c = combat.add({
      id: `rival${r.n}`, kind: 'rival', name: r.name, team: 'rival', radius: 0.6, height: 1.8, mass: 90, maxHp: hp,
      at: () => feetOf(r),
      aloft: () => r.form === 'wizard' && !r.legs.man.state.onGround,
      push: (vx, vy, vz) => {
        if (r.form === 'bird') return r.flight.push(vx, vy, vz);
        const s = r.legs.man.state;
        s.vx += vx; s.vz += vz;
        if (vy > 1.5) { s.vy = Math.max(s.vy, vy); s.onGround = false; }
      },
      onHit: (hit) => { if (r.form === 'wizard' && (hit.stagger ?? 0) > 0.2 && !r.kit.state.ward.on) r.legs.man.hold('hurt', Math.min(hit.stagger, 0.8)); },
      onDeath: () => {
        r.dying = 1.1;
        const at = combat.middle(r.c);
        puff(at, 80);
        fx.ring(at, { from: 0.5, to: 12, life: 0.6, width: 1.2, colour: hue, power: 3 });
        fx.shockwave(at, { reach: 60, life: 0.6, strength: 0.7 });
        if (r.form === 'bird') fx.particles('feather', 30, at, { spread: 10, up: 3, size: 0.3, life: 1.6, alpha: 0.9, drag: 1.2, fall: 1.6 });
        audio.at('thunder', at, { size: 0.6 }, 900);
        r.kit.reset();
        bus.emit('combat:undone', { rival: r });
      },
    });
    r.actor = {
      c: r.c, player: false, power: RIVAL.power, hue, who: onlyPlayer(r), swift: 0.5, homes: 0.4,
      get form() { return r.form; },
      feet: () => feetOf(r),
      middle: () => combat.middle(r.c),
      facing: () => { const h = r.form === 'bird' ? r.flight.state.yaw : r.legs.man.state.heading; return [Math.sin(h), 0, -Math.cos(h)]; },
      nose: () => {
        if (r.form === 'bird') { const s = r.flight.state; return { pos: s.pos, dir: forwardOf(s.yaw, s.pitch), yaw: s.yaw, pitch: s.pitch, speed: s.speed }; }
        const s = r.legs.man.state;
        return { pos: [s.x, s.y + 1.4, s.z], dir: forwardOf(r.look.yaw, r.look.pitch), yaw: r.look.yaw, pitch: r.look.pitch, speed: s.speed };
      },
      // Where it means its cast to go: at the player, as well as it can judge.
      aim: () => {
        const from = V.add(combat.middle(r.c), [0, 0.6, 0]), at = player.middle();
        return { from, dir: V.norm(V.sub(at, from)), at, met: null };
      },
      clear: () => { const p = feetOf(r); return p[1] - ground(p[0], p[2]); },
      grounded: () => r.form === 'wizard' && r.legs.man.state.onGround,
      speed: () => (r.form === 'bird' ? r.flight.state.speed : r.legs.man.state.speed),
      push: (vx, vy, vz) => r.c.push(vx, vy, vz),
      sinceShift: () => time.now - r.shiftedAt,
      shifts: () => r.shifts,
      staggered: () => combat.staggered(r.c),
      alive: () => r.c.alive,
    };
    r.kit = createKit(S, bolts, r.actor);
    list.push(r);
    puff([x, ground(x, z) + 1, z], 50);
    fx.ring([x, ground(x, z) + 0.2, z], { from: 6, to: 0.5, life: 0.6, width: 0.6, colour: hue, power: 3 });
    audio.cast({ heavy: true });
    bus.emit('combat:rival', { rival: r });
    return r;
  }

  function remove(r) {
    const i = list.indexOf(r);
    if (i >= 0) list.splice(i, 1);
    r.kit.reset();
    combat.remove(r.c);
  }

  // Another body, where it is.
  function shift(r, to) {
    if (r.form === to) return;
    const at = combat.middle(r.c);
    if (to === 'bird') {
      const s = r.legs.man.state;
      r.flight = r.flight ?? createFlight(land);
      r.flight.place({ x: s.x, y: s.y + 2.5, z: s.z, yaw: r.look.yaw, pitch: 0.45, speed: 34 });
      r.c.radius = 1.3;
      r.c.height = 1.2;
    } else {
      const p = r.flight.state.pos;
      r.legs.man.place({ x: p[0], z: p[2], heading: r.flight.state.yaw });
      r.c.radius = 0.6;
      r.c.height = 1.8;
    }
    r.form = to;
    r.shifts++;
    r.shiftedAt = time.now;
    Object.assign(r, { mode: 'come', t: 0, rest: 1.2, aloftFor: 0, downFor: 0 });
    puff(at, 36);
    audio.play('transform', { to: to === 'bird' ? 'bird' : 'human' });
    bus.emit('combat:shifted', { rival: r, to });
  }

  // The cast is shown: it gathers at the hand, the ground or the air is marked, and it is heard.
  function tell(r, cast, seconds, radius = 0) {
    Object.assign(r, { mode: 'tell', t: 0, cast, lands: time.now + seconds });
    const at = V.add(combat.middle(r.c), [0, 0.5, 0]), feet = feetOf(r);
    fx.ring(at, { from: 2.6, to: 0.3, life: seconds, width: 0.3, colour: fx.HUES.blood, power: 4, lie: 'wheel', yaw: r.look.yaw });
    fx.light(at, { colour: fx.HUES.blood, power: 9, reach: 22, life: seconds + 0.1, rise: seconds * 0.8 });
    if (radius) {
      fx.ring([feet[0], feet[1] + 0.2, feet[2]], { from: radius, to: 0.6, life: seconds, width: 0.5, colour: fx.HUES.blood, power: 3.4 });
      fx.ring([feet[0], feet[1] + 0.2, feet[2]], { from: radius, to: radius * 1.03, life: seconds, width: 0.22, colour: hue, power: 2.2 });
    }
    audio.charge();
    bus.emit('combat:tell', { rival: r, cast, lands: r.lands });
    // And as every foe tells a blow (docs/unbound.md): the eye and the dodge's side read this.
    bus.emit('windup', { c: r.c, foe: null, rival: r, lands: r.lands, move: cast });
  }
  // Spent: the cast is let go (or broken), and it is open. Said as a strike is, without `lands`:
  // what it threw is still in the air.
  const open = (r, rest, wide = 1.3) => {
    if (r.mode === 'tell' || r.mode === 'cast') bus.emit('strike', { c: r.c, foe: null, rival: r, move: r.cast });
    Object.assign(r, { mode: 'rest', t: 0, rest });
    r.c.open = wide;
  };

  // ------------------------------------------------------------ the mind on foot
  function afoot(r, dt) {
    const cmd = idle(), hands = { tap: /** @type {any} */ ({}), held: /** @type {any} */ ({}) };
    const s = r.legs.man.state, f = player.feet(), m = player.middle();
    const far = Math.hypot(f[0] - s.x, f[2] - s.z), to = bearingTo(s.x, s.z, f[0], f[2]);
    r.look.yaw += wrap(to - r.look.yaw) * Math.min(1, 9 * dt);
    r.look.pitch = Math.atan2(m[1] - (s.y + 1.5), Math.max(far, 1));
    const out = { cmd, hands, yaw: r.look.yaw };
    if (combat.staggered(r.c) || !s.onGround) {
      // Reeling or thrown: whatever it was about to do is lost.
      if (r.mode === 'tell' || r.mode === 'cast') { open(r, 0.9); bus.emit('combat:broken', { rival: r }); }
      return out;
    }
    // A bolt seen coming: sometimes the ward goes up in time.
    const coming = bolts.incoming(r.c, 0.3);
    if (coming && coming !== r.seen && r.mode !== 'cast') { r.seen = coming; if (rng() < RIVAL.wards) r.wardUntil = time.now + 0.45; }
    if (time.now < r.wardUntil && r.mode !== 'tell') { hands.held.special = true; return out; }
    r.t += dt;
    const W = RIVAL.wing, up = player.form === 'bird' && player.clear() > W.clear;
    r.aloftFor = up || far > W.far ? r.aloftFor + dt : 0;

    if (r.mode === 'come' || r.mode === 'rest') {
      if (r.mode === 'rest' && r.t >= r.rest) { r.mode = 'come'; r.t = 0; r.c.open = 1; r.rest = rng.range(0.3, 0.8); }
      // It keeps the range it likes, and is never still at it.
      const [near, wide] = RIVAL.keep;
      cmd.y = far > wide ? 1 : far < near ? -0.9 : 0.1;
      cmd.x = r.side * (far > wide ? 0.2 : 0.85);
      cmd.run = far > wide + 10;
      if (rng() < dt * 0.25) r.side = -r.side;
      if (r.mode === 'rest' || !player.alive) return out;
      if (r.aloftFor > W.after) { shift(r, 'bird'); return out; }
      if (r.t < r.rest || far > ATTACKS.wizard.range * 0.8 || up) return out;
      if (far < RIVAL.near) tell(r, 'nova', RIVAL.tell + 0.3, ATTACKS.wizard.nova.radius);
      else if (rng() < 0.28) tell(r, 'orb', ATTACKS.wizard.orb.full + 0.15);
      else { tell(r, 'bolts', RIVAL.tell); r.left = 2 + rng.int(2); }
      return out;
    }
    if (r.mode === 'tell') {
      // It stands, and the cast gathers.
      cmd.sing = true;
      if (r.cast === 'orb') hands.held.attack = true;
      if (time.now < r.lands) return out;
      if (r.cast === 'nova') { hands.tap.heavy = true; open(r, rng.range(...RIVAL.rest) + 0.3); }
      else if (r.cast === 'orb') open(r, rng.range(...RIVAL.rest));
      else { r.mode = 'cast'; r.next = 0; }
      return out;
    }
    // Bolts, one after another.
    if (time.now >= r.next) {
      hands.tap.attack = true;
      r.next = time.now + ATTACKS.wizard.cool + 0.08;
      if (--r.left <= 0) open(r, rng.range(...RIVAL.rest));
    }
    return out;
  }

  // ------------------------------------------------------------ the mind on the wing
  function awing(r, dt) {
    const hands = { tap: /** @type {any} */ ({}), held: /** @type {any} */ ({}) };
    const s = r.flight.state, m = player.middle(), f = player.feet(), W = RIVAL.wing;
    const fw = forwardOf(s.yaw, 0), to = V.sub(m, s.pos), far = V.len(to), level = Math.hypot(to[0], to[2]);
    const floor = Math.max(land.surfaceAt(s.pos[0], s.pos[2]), land.surfaceAt(s.pos[0] + fw[0] * 90, s.pos[2] + fw[2] * 90), 0);
    const down = player.form !== 'bird' || player.clear() < W.clear * 0.5;
    r.downFor = down ? r.downFor + dt : 0;
    r.look.yaw = s.yaw;
    r.t += dt;
    let cmd;
    if (r.downFor > 1.2 && player.alive) {
      // The player is on the ground: it comes down to them, and stands.
      cmd = steerTo(s, Math.max(floor + (level > 45 ? 16 : W.land), ground(f[0], f[2]) + W.land), f[0], f[2], { agl: 0, sprint: level > 160 });
      if (level < 40 && s.pos[1] - ground(s.pos[0], s.pos[2]) < 9) { shift(r, 'wizard'); return { cmd: idle(), hands }; }
      return { cmd, hands };
    }
    // After the player through the air: a little above, and at them.
    cmd = steerTo(s, Math.max(m[1] + (far > 60 ? 8 : 2), floor + 9), m[0], m[2], { agl: 0, sprint: far > 90 });
    if (combat.staggered(r.c)) { if (r.mode === 'tell') open(r, 0.8); return { cmd: { ...cmd, x: 0, flap: false }, hands }; }
    const off = Math.acos(clamp(V.dot(V.norm(to), forwardOf(s.yaw, s.pitch)), -1, 1));
    if (r.mode === 'rest' && r.t >= r.rest) { r.mode = 'come'; r.t = 0; r.c.open = 1; r.rest = 0.6; }
    if (r.mode === 'come' && r.t > r.rest && far < 70 && off < 0.7 && player.alive) {
      tell(r, far > 30 && rng() < 0.4 ? 'feathers' : 'talons', RIVAL.tell);
      audio.at('cry', s.pos, { size: 0.8, sp: 'eagle' }, 700);
    } else if (r.mode === 'tell' && time.now >= r.lands) {
      if (r.cast === 'feathers') hands.tap.special = true;
      else hands.tap.attack = true;
      open(r, rng.range(...RIVAL.rest) + 0.6, 1.3);
    }
    return { cmd, hands };
  }

  function step(dt) {
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (r.dying > 0) {
        r.dying -= dt;
        r.appear = clamp(r.dying / 1.1);
        if (r.form === 'wizard') r.legs.update(dt, idle(), r.look.yaw, []);
        if (r.dying <= 0) remove(r);
        continue;
      }
      r.appear = Math.min(1, r.appear + dt * 2.5);
      r.glow += ((r.mode === 'tell' ? 1 : r.kit.state.ward.on ? 0.6 : 0) - r.glow) * Math.min(1, 10 * dt);
      const mind = r.form === 'bird' ? awing(r, dt) : afoot(r, dt);
      const cmd = r.kit.step(dt, { cmd: mind.cmd, tap: mind.hands.tap, held: mind.hands.held });
      if (r.form === 'bird') r.flight.update(dt, cmd, [], time.now);
      else r.legs.update(dt, cmd, mind.yaw ?? r.look.yaw, []);
      // It faces whoever it fights while it stands and casts.
      if (r.form === 'wizard' && (r.mode === 'tell' || r.mode === 'cast')) {
        const s = r.legs.man.state;
        s.heading += wrap(r.look.yaw - s.heading) * Math.min(1, 12 * dt);
      }
    }
  }

  return {
    spawn, remove, step, shift,
    get list() { return list; },
    get count() { return list.filter((r) => r.c.alive).length; },
    clear() { for (const r of [...list]) remove(r); },
    /** What is drawn of each this frame, for rival-view.js. @param {any} picture @param {number} alpha */
    view(picture, alpha) {
      if (!list.length) { picture.ubRivals = null; return; }
      picture.ubRivals = list.map((r) => (r.form === 'bird'
        ? { slot: r.slot, glow: r.glow, wing: { pose: r.flight.pose(alpha), bird: r.flight.state, time: picture.time, camera: picture.camera, coat: RIVAL.coat, fury: 0.35 + 0.6 * r.glow } }
        : { slot: r.slot, glow: r.glow, foot: { ...r.legs.man.pose(alpha), wind: [life.wind[0] * 3, life.wind[1] * 3], appear: r.appear } }));
    },
  };
}
