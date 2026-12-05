// ?duel=1: the first fight (docs/wizards.md). Not loaded without the parameter.
//
// Two wizard records with the same fields. Wizard 0 is you, on the flight the game already has.
// Wizard 1 is the rival, on a flight of its own that the animals never hear of. Each has a seat, and
// the seat's source (duel-seats.js) turns what its wizard can see into the command object the keys
// fill. From here on a bot and a hand cannot be told apart.
import { createFlight, forwardOf } from '../sim/flight.js';
import { hashInts } from '../core/rng.js';
import { clamp, V } from '../core/math.js';
import { idle, bearing, steerTo } from './pilot.js';
import { TUNE } from './duel-tune.js';
import { SEATS } from './duel-seats.js';

const NEAR = 120;          // metres from you within which the ground is known finely
const FALL = 4;            // seconds a beaten rival is seen falling

export function createDuel({ w, land, habitat, traveller, flight, feel, ui, say }) {
  const wizard = (id, wings, seat) => ({
    id, flight: wings, hp: TUNE.hp, seat, source: SEATS[seat](0), cmd: idle(), phase: null, shown: id === 0,
    // Where it was before this tick's move and where it is after, the way it faced, and how it is moving.
    from: [...wings.state.pos], at: [...wings.state.pos], face: [0, 0, -1], vel: [0, 0, 0], rolling: false,
    // Seconds: a swing still open, until it may swing again, until it can be hit again, since its last roll began.
    swing: 0, rest: 0, grace: 0, rolled: 9,
  });
  // The 2 m collision map follows the player. Outside it the 48 m map can miss an entire
  // crest. The animals' 12 m survey spans the duel, so a distant rival can see it coming.
  const rivalLand = {
    surfaceAt: (x, z) => Math.max(land.surfaceAt(x, z), habitat.height(x, z) - land.cutAt(x, z)),
    heightAt: (x, z) => land.heightAt(x, z),
  };
  const both = [wizard(0, flight, 'hands'), wizard(1, createFlight(rivalLand), 'bot')];
  const [you, rival] = both;
  const events = [];
  let on = true, state = 'waiting', live = false, tick = 0, rounds = 0, met = false, fall = 0, bars = '', marked = false;
  const note = (type, data = {}) => events.push({ tick, type, ...data });
  // The rival's chances need a salt of their own: the traveller uses the world's seed as it is.
  const sit = (z, seat) => Object.assign(z, { seat, source: SEATS[seat](hashInts(w.seed, 0xd0e1, z.id, rounds)), phase: null });

  // The rival, set down a way off to one side of where you are heading, facing you, at cruise.
  function put(far, above) {
    const p = traveller.body(), a = p.yaw + TUNE.spawn.bearing;
    const x = p.pos[0] + Math.sin(a) * far, z = p.pos[2] - Math.cos(a) * far;
    const yaw = bearing(x, z, p.pos[0], p.pos[2]);
    rival.flight.place({ x, y: Math.max(p.pos[1], rivalLand.surfaceAt(x, z)) + above, z, yaw });
    rival.flight.lifts = flight.lifts;
    const s = rival.flight.state;
    Object.assign(rival, { shown: true, from: [...s.pos], at: [...s.pos], vel: V.scale(forwardOf(yaw, 0), s.speed) });
  }

  // A fresh fight: both whole, and the rival out ahead.
  function begin() {
    rounds++;
    for (const z of both) Object.assign(z, { hp: TUNE.hp, swing: 0, rest: 0, grace: 0, rolled: 9 });
    state = 'fighting';
    put(TUNE.spawn.ahead, TUNE.spawn.above);
    note('start');
    if (!met) say('Another wizard is in the sky.');
    met = true;
  }

  // The highest ground under a wizard and wherever its next two seconds could take it. Far from you
  // the land is known only coarsely, and a ridge can stand between two points looked at far apart.
  function ground(s) {
    let top = -Infinity;
    const terrain = s === rival.flight.state ? rivalLand : land;
    for (const off of [-0.3, 0, 0.3]) {
      const x = Math.sin(s.yaw + off) * s.speed, z = -Math.cos(s.yaw + off) * s.speed;
      for (let t = 0; t <= 2; t += 0.4) top = Math.max(top, terrain.surfaceAt(s.pos[0] + x * t, s.pos[2] + z * t));
    }
    return top;
  }

  // What one wizard can see of itself, the other and the ground: numbers only.
  function sight(z, o, dt) {
    const s = z.flight.state, t = o.flight.state;
    return {
      dt,
      me: { id: z.id, hp: z.hp, pos: [...s.pos], vel: z.vel, yaw: s.yaw, pitch: s.pitch, roll: s.roll, speed: s.speed, rolling: !!s.spinDir, swing: z.swing, rest: z.rest },
      foe: { id: o.id, hp: o.hp, pos: [...t.pos], vel: o.vel, yaw: t.yaw, pitch: t.pitch, speed: t.speed, rolling: !!t.spinDir, swing: o.swing },
      over: ground(s),
      far: V.dist(s.pos, you.flight.state.pos) > NEAR,
    };
  }

  // Not fighting, the rival goes round and round above you, out of reach.
  function circle() {
    const s = rival.flight.state, p = traveller.body().pos, O = TUNE.orbit;
    const a = Math.atan2(s.pos[2] - p[2], s.pos[0] - p[0]) + 0.5;
    const over = ground(s);
    return steerTo(s, over, p[0] + Math.cos(a) * O.radius, p[2] + Math.sin(a) * O.radius, { agl: Math.max(p[1] - over, 0) + O.above });
  }

  // Before anyone moves: who is fighting, how both stand, and what each seat asks for.
  function input(hand, dt) {
    if (!on) return hand;
    tick++;
    const flying = !w.beast && traveller.form === 'bird' && !traveller.caught;
    // Caught by anything else, the duel waits. A lost one stays lost until you wake.
    if (traveller.caught && state === 'fighting') state = 'waiting';
    if (flying && state !== 'fighting' && state !== 'won') begin();
    const was = live;
    live = flying && state === 'fighting';
    // No bot comes back to a fight half way through a stoop.
    if (live && !was) for (const z of both) sit(z, z.seat);
    for (const z of both) {
      const s = z.flight.state;
      Object.assign(z, { from: [...s.pos], face: forwardOf(s.yaw, s.pitch), rolling: !!s.spinDir });
    }
    if (!live) {
      you.phase = rival.phase = null;
      rival.cmd = !rival.shown ? idle() : state === 'won' ? { ...idle(), dive: true, y: -1 } : circle();
      return (you.cmd = hand);
    }
    const seen = [sight(you, rival, dt), sight(rival, you, dt)];
    seen[0].hand = hand;
    for (const z of both) {
      z.cmd = z.source(seen[z.id]);
      const phase = z.cmd.phase ?? null;
      if (phase === 'stoop' && z.phase !== 'stoop') {
        note('tell', { by: z.id });
        if (z.id) {
          feel.called('follower', traveller.body(), { x: z.from[0], z: z.from[2] });
          const to = V.sub(you.from, z.from);
          feel.coming(z.from, V.norm(to), V.len(to), TUNE);
        }
      }
      z.phase = phase;
    }
    return you.cmd;
  }

  // Whether a's open swing touches v this tick: v's path over the tick as a sees it, how a faced
  // before it, and how fast the two were closing.
  function blow(a, v, dt) {
    if (a.swing <= 0 || v.grace > 0) return null;
    const r = V.sub(v.from, a.from), d = V.sub(V.sub(v.at, a.at), r);
    const l = V.dot(d, d), u = l > 1e-9 ? clamp(-V.dot(r, d) / l) : 0;
    const gap = V.len(r) || 1;
    if (V.len(V.mad(r, d, u)) > TUNE.reach || V.dot(a.face, r) / gap < Math.cos(TUNE.cone)) return null;
    const closing = -V.dot(r, d) / (gap * dt);
    const glanced = v.rolled <= TUNE.rollWindow;
    const damage = clamp(TUNE.base + TUNE.perSpeed * closing, TUNE.min, TUNE.max) * (glanced ? TUNE.glance : 1);
    return { type: glanced ? 'glanced' : 'hit', by: a.id, on: v.id, damage, closing };
  }

  // What a blow does by the rules, and what the eye and the ear are owed for it (feel.js, `blow`):
  // where it landed, a little way off the one struck toward the one striking, and the way it went.
  function hurt(b) {
    const a = both[b.by], v = both[b.on];
    v.hp = Math.max(0, v.hp - b.damage);
    v.grace = TUNE.grace;
    a.swing = 0;
    note(b.type, { by: b.by, on: b.on, damage: b.damage, closing: b.closing });
    const from = V.sub(a.at, v.at), gap = V.len(from);
    const way = gap > 1e-3 ? V.scale(from, -1 / gap) : v.face;
    return { on: v.id, damage: b.damage, glanced: b.type === 'glanced', at: V.mad(v.at, way, -Math.min(gap / 2, TUNE.spark.off)), way, vel: v.vel };
  }

  // After you have moved: the rival moves, then both swings are judged from how things stood before.
  function after(dt) {
    if (!on) return;
    for (const z of both) {
      z.swing = Math.max(0, z.swing - dt);
      z.rest = Math.max(0, z.rest - dt);
      z.grace = Math.max(0, z.grace - dt);
      z.rolled += dt;
    }
    if (rival.shown) {
      rival.flight.update(dt, rival.cmd, [], w.now);
      rival.flight.drain();
      if (state === 'won' && ((fall -= dt) <= 0 || rival.flight.state.agl < 3)) rival.shown = false;
    }
    for (const z of both) {
      const s = z.flight.state;
      z.at = [...s.pos];
      z.vel = V.scale(V.sub(z.at, z.from), 1 / dt);
      if (s.spinDir && !z.rolling) z.rolled = 0;
    }
    if (live) {
      for (const z of both) {
        if (!z.cmd.strike || z.rest > 0) continue;
        z.swing = TUNE.swing;
        z.rest = TUNE.rest;
        note('swing', { by: z.id });
        if (z.id) {
          feel.swing(z.flight.state);
          feel.striking(z.at, z.vel, z.face, TUNE);
        }
      }
      feel.blow(both.map((z) => blow(z, both[1 - z.id], dt)).filter(Boolean).map(hurt), TUNE);
      if (you.hp <= 0 || rival.hp <= 0) {
        state = you.hp > 0 ? 'won' : rival.hp > 0 ? 'lost' : 'draw';
        live = false;
        note('end', { state });
        if (state === 'won') { fall = FALL; say('The rival falls.'); }
        // Beaten, you go the way anything that catches you sends you.
        else traveller.seize('wizard');
      }
    }
    if (rival.shown && state !== 'won' && V.dist(rival.at, traveller.body().pos) > TUNE.leash) {
      put(TUNE.replace, live ? TUNE.spawn.above : TUNE.orbit.above);
      note('leash');
    }
    // The rival's wingtips mark the air for as long as there is a fight and it is there to be seen.
    if (rival.shown && state === 'fighting') feel.wake(rival.flight.pose(1), rival.flight.state, w.now, dt, rival.phase === 'stoop', TUNE);
    const show = live ? `${you.hp} ${rival.hp}` : '';
    if (show !== bars) ui.duel((bars = show) ? [you.hp / TUNE.hp, rival.hp / TUNE.hp] : null);
  }

  // The rival in the picture: your own bird over again in another coat (OtherBird in render/bird.js).
  function view(v, alpha) {
    const fought = on && rival.shown && state === 'fighting';
    if (marked && !fought) ui.duelMark(null);
    marked = fought;
    if (!TUNE.spark.on) v.unlit = 'blow';
    if (!on || !rival.shown) return;
    const p = rival.flight.pose(alpha);
    // Far off it is a few dots wide, and behind you it is nothing: a mark on the screen says where
    // it is, and beats while it stoops. Camera space, with the screen's top edge at y = z.
    if (fought) {
      const c = v.camera, d = V.sub(p.pos, c.pos), t = Math.tan(c.fov / 2), right = V.norm(V.cross(c.forward, c.up));
      ui.duelMark({ x: V.dot(d, right) / t, y: V.dot(d, c.up) / t, z: V.dot(d, c.forward), far: V.len(d), stoop: rival.phase === 'stoop' });
    }
    v.rival = { pose: p, bird: rival.flight.state, time: v.time, camera: v.camera, coat: TUNE.coat };
  }

  return {
    input,
    after,
    view,
    // What a camera may know of the other wizard while the two are fighting, and nothing otherwise:
    // where it is, how it moves, what it is doing ('climb', 'stoop', 'break' or null; a stoop begins
    // with its tell), and how long its swing stays open.
    foe() {
      if (!on || !rival.shown || state !== 'fighting') return null;
      return { pos: rival.flight.state.pos, vel: rival.vel, phase: rival.phase, swing: rival.swing };
    },
    debug: {
      get state() { return state; },
      get wizards() {
        return both.map((z) => ({ id: z.id, hp: z.hp, pos: [...z.flight.state.pos], yaw: z.flight.state.yaw, speed: z.flight.state.speed, phase: z.phase, source: z.seat, shown: z.shown }));
      },
      events,
      tune: TUNE,
      // Off, the duel does nothing at all: tools/duel-check.mjs turns it off and on by turns for its cost.
      get on() { return on; }, set on(v) { on = v; },
      drive(id, seat) {
        if (!SEATS[seat]) throw new Error(`no such seat: ${seat}`);
        sit(both[id], seat);
      },
      place(id, { pos, yaw, pitch = 0, speed }) {
        const z = both[id];
        z.flight.place({ x: pos[0], y: pos[1], z: pos[2], yaw, pitch, speed });
        const s = z.flight.state;
        Object.assign(z, { from: [...s.pos], at: [...s.pos], vel: V.scale(forwardOf(s.yaw, s.pitch), s.speed) });
      },
      reset() {
        state = 'waiting';
        live = rival.shown = false;
      },
    },
  };
}
