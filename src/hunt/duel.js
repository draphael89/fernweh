// ?duel=1: the first fight (docs/wizards.md). Not loaded without the parameter.
//
// Two wizard records with the same fields. Wizard 0 is you, on the flight the game already has.
// Wizard 1 is the rival, on a flight of its own that the animals never hear of. Each has a seat, and
// the seat's source (duel-seats.js) turns what its wizard can see into the command object the keys
// fill. From here on a bot and a hand cannot be told apart.
import { createFlight, forwardOf } from '../sim/flight.js';
import { hashInts } from '../core/rng.js';
import { clamp, V } from '../core/math.js';
import { idle, bearing, steerTo, avoidObstacles } from './pilot.js';
import { TUNE } from './duel-tune.js';
import { SEATS } from './duel-seats.js';

const NEAR = 120;          // metres from you within which the ground is known finely
const FALL = 4;            // seconds a beaten rival is seen falling

const energyOf = (z) => z.flight.state.speed * 0.55 + z.flight.state.pos[1] * 0.45;

export function createDuel({ w, land, habitat, traveller, flight, feel, ui, say, obstaclesAt }) {
  const wizard = (id, wings, seat) => ({
    id, flight: wings, hp: TUNE.hp, seat, source: SEATS[seat](0), cmd: idle(), phase: null, shown: id === 0,
    // Where it was before this tick's move and where it is after, the way it faced, and how it is moving.
    from: [...wings.state.pos], at: [...wings.state.pos], face: [0, 0, -1], vel: [0, 0, 0], rolling: false,
    // Seconds: a swing still open, until it may swing again, until it can be hit again, since its last roll began, stagger remaining.
    swing: 0, rest: 0, grace: 0, rolled: 9, stagger: 0, knock: null,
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
  const record = { wins: 0, losses: 0, draws: 0, deflects: 0, rounds: 0 };
  const harass = { mode: 'circle', t: 0, warned: false, target: null };
  let on = true, state = 'waiting', live = false, tick = 0, rounds = 0, met = false, fall = 0, bars = '', marked = false;
  const note = (type, data = {}) => events.push({ tick, type, ...data });
  // The rival's chances need a salt of their own: the traveller uses the world's seed as it is.
  const sit = (z, seat) => Object.assign(z, { seat, source: SEATS[seat](hashInts(w.seed, 0xd0e1, z.id, rounds)), phase: null });

  function clearUi() {
    if (bars !== '') { bars = ''; ui.duel(null); }
    if (marked) { marked = false; ui.duelMark(null); }
  }

  function obstaclesFor(z, passed = null) {
    if (passed?.length) return passed;
    if (obstaclesAt) return obstaclesAt(z.flight.state.pos) || [];
    return w.obstacles || [];
  }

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
    record.rounds = rounds;
    for (const z of both) Object.assign(z, { hp: TUNE.hp, swing: 0, rest: 0, grace: 0, rolled: 9, stagger: 0, knock: null });
    Object.assign(harass, { mode: 'circle', t: 0, warned: false, target: null });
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
  function sight(z, o, dt, obs) {
    const s = z.flight.state, t = o.flight.state;
    return {
      dt,
      me: { id: z.id, hp: z.hp, pos: [...s.pos], vel: z.vel, yaw: s.yaw, pitch: s.pitch, roll: s.roll, speed: s.speed, rolling: !!s.spinDir, swing: z.swing, rest: z.rest, stagger: z.stagger },
      foe: { id: o.id, hp: o.hp, pos: [...t.pos], vel: o.vel, yaw: t.yaw, pitch: t.pitch, speed: t.speed, rolling: !!t.spinDir, swing: o.swing, stagger: o.stagger },
      over: ground(s),
      far: V.dist(s.pos, you.flight.state.pos) > NEAR,
      obstacles: obs,
    };
  }

  // Not fighting, the rival goes round and round above you, out of reach.
  function circle(obs) {
    const s = rival.flight.state, p = traveller.body().pos, O = TUNE.orbit;
    const a = Math.atan2(s.pos[2] - p[2], s.pos[0] - p[0]) + 0.5;
    const over = ground(s);
    const cmd = steerTo(s, over, p[0] + Math.cos(a) * O.radius, p[2] + Math.sin(a) * O.radius, { agl: Math.max(p[1] - over, 0) + O.above });
    return avoidObstacles(s, cmd, obs);
  }

  // Contesting a grounded landing (F): instead of parking high out of sight forever, make harassing
  // low passes with swoop tells that pressure the player back into the sky (staying safely >= 65 m AGL).
  function harassGround(dt, obs) {
    const s = rival.flight.state, me = traveller.body(), p = me.pos, H = TUNE.harass;
    const over = ground(s);
    harass.t += dt;
    if (harass.mode === 'circle' && harass.t >= H.circleFor) {
      harass.mode = 'pass';
      harass.t = 0;
      const to = V.sub(p, s.pos), flat = Math.hypot(to[0], to[2]) || 1;
      // Aim through the player's position and 140 m beyond so the pass sweeps cleanly overhead.
      harass.target = [p[0] + (to[0] / flat) * 140, p[2] + (to[2] / flat) * 140];
      feel.tell(me, { x: s.pos[0], z: s.pos[2] });
      feel.coming(s.pos, V.norm(to), V.len(to), TUNE);
      if (!harass.warned) {
        harass.warned = true;
        say('The other wizard sweeps overhead — take wing to fight.');
      }
    } else if (harass.mode === 'pass' && harass.t >= H.passFor) {
      harass.mode = 'circle';
      harass.t = 0;
    }
    let cmd;
    if (harass.mode === 'pass' && harass.target) {
      const wantAgl = Math.max(p[1] - over, 0) + H.low;
      cmd = steerTo(s, over, harass.target[0], harass.target[1], { agl: wantAgl, sprint: true });
    } else {
      const a = Math.atan2(s.pos[2] - p[2], s.pos[0] - p[0]) + 0.55;
      const wantAgl = Math.max(p[1] - over, 0) + H.high;
      cmd = steerTo(s, over, p[0] + Math.cos(a) * H.radius, p[2] + Math.sin(a) * H.radius, { agl: wantAgl });
    }
    avoidObstacles(s, cmd, obs);
    // Hard altitude floor so harassing passes never dive below safe clearance over rugged terrain.
    if (s.pos[1] - over < H.floor + Math.max(0, -rival.vel[1] * 0.6)) {
      Object.assign(cmd, { y: 1, dive: false, flap: true });
    }
    cmd.strike = false;
    return cmd;
  }

  // Apply smooth physical jolt & brief loss of offensive authority while staggered,
  // without forcibly spinning the bird off its flight line (keeps the rival framed).
  function applyStagger(z, dt) {
    if (z.stagger <= 0) return;
    const k = clamp(z.stagger / Math.max(TUNE.stagger, 0.1));
    z.cmd = { ...z.cmd, x: z.cmd.x * 0.35, y: z.cmd.y * 0.35, flap: false, dive: false, strike: false, rollLeft: false, rollRight: false };
    if (z.knock) {
      z.cmd.y = clamp(z.cmd.y + z.knock.pitch * k, -1, 1);
    }
  }

  function pause() {
    live = false;
    w.inDuel = false;
    you.phase = rival.phase = null;
    clearUi();
  }

  // Before anyone moves: who is fighting, how both stand, and what each seat asks for.
  function input(hand, dt) {
    if (!on) return hand;
    // Respect dolphin diving: cleanly pause duel and clear HUD/rival marker underwater.
    if (traveller.form === 'dolphin') {
      pause();
      return (you.cmd = hand);
    }
    tick++;
    const flying = !w.beast && traveller.form === 'bird' && !traveller.caught;
    // Caught by anything else, the duel waits. A lost one stays lost until you wake.
    if (traveller.caught && state === 'fighting') state = 'waiting';
    if (flying && state !== 'fighting' && state !== 'won') begin();
    const was = live;
    live = flying && state === 'fighting';
    w.inDuel = live;
    // No bot comes back to a fight half way through a stoop.
    if (live && !was) {
      for (const z of both) sit(z, z.seat);
      Object.assign(harass, { mode: 'circle', t: 0 });
    }
    for (const z of both) {
      const s = z.flight.state;
      Object.assign(z, { from: [...s.pos], face: forwardOf(s.yaw, s.pitch), rolling: !!s.spinDir });
    }
    if (!live) {
      you.phase = rival.phase = null;
      const obs = obstaclesFor(rival);
      const grounded = state === 'fighting' && !traveller.caught && (w.beast || traveller.form === 'human');
      rival.cmd = !rival.shown ? idle() : state === 'won' ? { ...idle(), dive: true, y: -1 } : grounded ? harassGround(dt, obs) : circle(obs);
      return (you.cmd = hand);
    }
    const obs0 = obstaclesFor(you), obs1 = obstaclesFor(rival);
    const seen = [sight(you, rival, dt, obs0), sight(rival, you, dt, obs1)];
    seen[0].hand = hand;
    for (const z of both) {
      z.cmd = z.source(seen[z.id]);
      applyStagger(z, dt);
      const phase = z.cmd.phase ?? null;
      if (phase === 'stoop' && z.phase !== 'stoop') {
        note('tell', { by: z.id });
        if (z.id) {
          feel.tell(traveller.body(), { x: z.from[0], z: z.from[2] });
          const to = V.sub(you.from, z.from);
          feel.coming(z.from, V.norm(to), V.len(to), TUNE);
        }
      }
      z.phase = phase;
    }
    return you.cmd;
  }

  // Whether a's open swing touches v this tick: swept closest approach, cone at approach/closest-approach,
  // rejecting diverging passes (< TUNE.minClosing), and checking Perfect Deflect (flight.state.deflecting).
  function blow(a, v, dt) {
    if (a.swing <= 0 || v.grace > 0) return null;
    const r = V.sub(v.from, a.from), d = V.sub(V.sub(v.at, a.at), r);
    const l = V.dot(d, d), u = l > 1e-9 ? clamp(-V.dot(r, d) / l) : 0;
    const c = V.mad(r, d, u);
    const near = V.len(c);
    if (near > TUNE.reach) return null;
    const gap = V.len(r) || 1;
    const closing = -V.dot(r, d) / (gap * dt);
    if (closing < TUNE.minClosing) return null;
    // Test strike cone along closest-approach direction (and mid-approach for dead-center head-on passes).
    const faceEnd = forwardOf(a.flight.state.yaw, a.flight.state.pitch);
    const face = V.norm(V.lerp(a.face, faceEnd, u));
    const cosCone = Math.cos(TUNE.cone);
    const mid = V.mad(r, d, u * 0.5), midLen = V.len(mid);
    const inCone = (near > 0.25 && V.dot(face, c) / near >= cosCone)
      || (midLen > 1e-4 && V.dot(face, mid) / midLen >= cosCone)
      || (V.dot(a.face, r) / gap >= cosCone && closing > 0);
    if (!inCone) return null;
    const effClosing = Math.max(0, closing);
    const deflecting = !!v.flight.state.deflecting && effClosing >= (TUNE.deflectMinClosing ?? 15);
    const glanced = !deflecting && v.rolled <= TUNE.rollWindow;
    const damage = deflecting ? 0 : clamp(TUNE.base + TUNE.perSpeed * effClosing, TUNE.min, TUNE.max) * (glanced ? TUNE.glance : 1);
    return { type: deflecting ? 'deflected' : glanced ? 'glanced' : 'hit', by: a.id, on: v.id, damage, closing: effClosing };
  }

  // Physical wing-rock + speed scrub + stagger so birds feel solid impact without spinning off-axis.
  function shove(victim, attacker, weight, staggerSec, scrubAdd) {
    const s = victim.flight.state;
    const dx = attacker.at[0] - victim.at[0], dz = attacker.at[2] - victim.at[2];
    const side = (dx * Math.cos(s.yaw) + dz * Math.sin(s.yaw)) >= 0 ? -1 : 1;
    const pitchKick = attacker.at[1] > victim.at[1] + 2 && s.agl > 35 ? -0.14 * weight : 0.12 * weight;
    s.scrub += scrubAdd;
    s.roll = clamp(s.roll + side * (0.12 + 0.12 * weight), -1.2, 1.2);
    victim.stagger = Math.max(victim.stagger, staggerSec);
    victim.knock = { roll: side * (0.2 + 0.15 * weight), pitch: pitchKick, yaw: 0 };
  }

  // Perfect Deflect counterplay: 0 damage, golden +35 m/s counter-surge for defender, brief stagger on attacker.
  function applyDeflect(b) {
    const a = both[b.by], v = both[b.on];
    a.swing = 0;
    v.grace = TUNE.grace * 0.6;
    const vs = v.flight.state;
    const maxTop = 185 * (1 + 0.3 * clamp(vs.flow || 0));
    vs.surge = Math.min((vs.surge || 0) + TUNE.deflectSurge, Math.max(0, maxTop - vs.speed));
    vs.surging = 0;
    vs.boost = Math.max(vs.boost || 0, 2.5);
    vs.breath = clamp((vs.breath ?? 1) + 0.25);
    shove(a, v, 0.85, TUNE.deflectStagger, 18);
    if (v.id === 0) record.deflects++;
    note('deflect', { by: v.id, on: a.id, closing: b.closing });
    const from = V.sub(a.at, v.at), gap = V.len(from);
    const way = gap > 1e-3 ? V.scale(from, 1 / gap) : v.face;
    feel.deflect(V.mad(v.at, way, Math.min(gap / 2, TUNE.spark.off)), way, v.vel, TUNE, v.id);
  }

  // What a blow does by the rules, and what the eye and the ear are owed for it (feel.js, `blow`):
  // where it landed, a little way off the one struck toward the one striking, and the way it went.
  function hurt(b) {
    const a = both[b.by], v = both[b.on];
    v.hp = Math.max(0, v.hp - b.damage);
    v.grace = TUNE.grace;
    a.swing = 0;
    const weight = clamp(b.damage / Math.max(TUNE.max, 1));
    if (b.type === 'hit') {
      shove(v, a, weight, TUNE.stagger, clamp(10 + b.damage * 0.45, 10, 32));
    }
    note(b.type, { by: b.by, on: b.on, damage: b.damage, closing: b.closing });
    const from = V.sub(a.at, v.at), gap = V.len(from);
    const way = gap > 1e-3 ? V.scale(from, -1 / gap) : v.face;
    return { on: v.id, damage: b.damage, glanced: b.type === 'glanced', clash: !!b.clash, at: V.mad(v.at, way, -Math.min(gap / 2, TUNE.spark.off)), way, vel: v.vel };
  }

  // After you have moved: the rival moves (weaving through Wonders & Sleeper obstacles), then swings are resolved.
  function after(dt, obstacles = null) {
    if (!on) return;
    if (traveller.form === 'dolphin') {
      pause();
      return;
    }
    for (const z of both) {
      z.swing = Math.max(0, z.swing - dt);
      z.rest = Math.max(0, z.rest - dt);
      z.grace = Math.max(0, z.grace - dt);
      z.stagger = Math.max(0, z.stagger - dt);
      if (z.stagger <= 0) z.knock = null;
      z.rolled += dt;
    }
    if (rival.shown) {
      const rivalObs = obstaclesAt ? (obstaclesAt(rival.flight.state.pos) || []) : obstaclesFor(rival, obstacles);
      rival.flight.update(dt, rival.cmd, rivalObs, w.now);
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
        if (!z.cmd.strike || z.rest > 0 || z.stagger > 0) continue;
        z.swing = TUNE.swing;
        z.rest = TUNE.rest;
        note('swing', { by: z.id });
        if (z.id) {
          feel.swing(z.flight.state);
          feel.striking(z.at, z.vel, z.face, TUNE);
        } else {
          // Asymmetric player feedback: visible silver-gold arc ring + synced swing cooldowns.
          if (w.lastSwingTick !== w.ticks) feel.swing(z.flight.state);
          feel.playerSwing(z.at, z.vel, z.face, TUNE);
          if (w.rules) {
            w.rules.striking = Math.max(w.rules.striking, z.swing);
            w.rules.lostFor = z.rest;
          }
        }
      }
      let resolved = both.map((z) => blow(z, both[1 - z.id], dt)).filter(Boolean);
      // Simultaneous overlapping strikes: resolve by energy + altitude dominance (speed*0.55 + y*0.45).
      if (resolved.length === 2 && resolved[0].type !== 'deflected' && resolved[1].type !== 'deflected') {
        const e0 = energyOf(you), e1 = energyOf(rival);
        const topE = Math.max(Math.abs(e0), Math.abs(e1), 1);
        if (Math.abs(e0 - e1) / topE > TUNE.energyTie) {
          const winnerId = e0 > e1 ? 0 : 1;
          both[1 - winnerId].swing = 0;
          resolved = resolved.filter((b) => b.by === winnerId);
        } else {
          resolved = resolved.map((b) => ({ ...b, clash: true }));
        }
      }
      const hits = [];
      for (const b of resolved) {
        if (b.type === 'deflected') applyDeflect(b);
        else hits.push(hurt(b));
      }
      if (hits.length) feel.blow(hits, TUNE);
      if (you.hp <= 0 || rival.hp <= 0) {
        state = you.hp > 0 ? 'won' : rival.hp > 0 ? 'lost' : 'draw';
        live = false;
        w.inDuel = false;
        if (state === 'won') record.wins++;
        else if (state === 'lost') record.losses++;
        else record.draws++;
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
    const intense = rival.phase === 'stoop' || (!live && state === 'fighting' && harass.mode === 'pass');
    if (rival.shown && state === 'fighting') feel.wake(rival.flight.pose(1), rival.flight.state, w.now, dt, intense, TUNE);
    const show = live ? `${you.hp} ${rival.hp}` : '';
    if (show !== bars) ui.duel((bars = show) ? [you.hp / TUNE.hp, rival.hp / TUNE.hp] : null);
  }

  // The rival in the picture: your own bird over again in another coat (OtherBird in render/bird.js).
  function view(v, alpha) {
    if (traveller.form === 'dolphin') {
      clearUi();
      v.rival = null;
      return;
    }
    const fought = on && rival.shown && state === 'fighting';
    if (marked && !fought) ui.duelMark(null);
    marked = fought;
    if (!TUNE.spark.on) v.unlit = 'blow';
    if (on && you.swing > 0) v.playerSwing = Math.max(v.playerSwing || 0, clamp(you.swing / TUNE.swing));
    if (!on || !rival.shown) return;
    const p = rival.flight.pose(alpha);
    // Far off it is a few dots wide, and behind you it is nothing: a mark on the screen says where
    // it is, and beats while it stoops. Camera space, with the screen's top edge at y = z.
    if (fought) {
      const c = v.camera, d = V.sub(p.pos, c.pos), t = Math.tan(c.fov / 2), right = V.norm(V.cross(c.forward, c.up));
      ui.duelMark({ x: V.dot(d, right) / t, y: V.dot(d, c.up) / t, z: V.dot(d, c.forward), far: V.len(d), stoop: rival.phase === 'stoop' || (!live && harass.mode === 'pass') });
    }
    v.rival = { pose: p, bird: rival.flight.state, time: v.time, camera: v.camera, coat: TUNE.coat };
  }

  function rematch() {
    if (!on) return false;
    clearUi();
    state = 'waiting';
    live = false;
    rival.shown = false;
    fall = 0;
    w.inDuel = false;
    you.phase = rival.phase = null;
    Object.assign(harass, { mode: 'circle', t: 0, warned: false, target: null });
    for (const z of both) {
      Object.assign(z, { hp: TUNE.hp, swing: 0, rest: 0, grace: 0, rolled: 9, stagger: 0, knock: null });
    }
    return true;
  }

  return {
    input,
    after,
    update: after,
    pause,
    rematch,
    view,
    hud: () => (on && live && traveller.form !== 'dolphin' ? [you.hp / TUNE.hp, rival.hp / TUNE.hp] : null),
    summary: () => ({ ...record, state, active: on && live }),
    // What a camera may know of the other wizard while the two are fighting, and nothing otherwise:
    // where it is, how it moves, what it is doing ('climb', 'stoop', 'break' or null; a stoop begins
    // with its tell), and how long its swing stays open.
    foe() {
      if (!on || !rival.shown || state !== 'fighting' || traveller.form === 'dolphin') return null;
      return { pos: rival.flight.state.pos, vel: rival.vel, phase: rival.phase, swing: rival.swing };
    },
    debug: {
      get state() { return state; },
      get record() { return { ...record }; },
      get wizards() {
        return both.map((z) => ({ id: z.id, hp: z.hp, pos: [...z.flight.state.pos], yaw: z.flight.state.yaw, speed: z.flight.state.speed, phase: z.phase, source: z.seat, shown: z.shown, stagger: z.stagger }));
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
        Object.assign(z, { from: [...s.pos], at: [...s.pos], vel: V.scale(forwardOf(s.yaw, s.pitch), s.speed), stagger: 0, knock: null });
      },
      rematch,
      reset() {
        state = 'waiting';
        live = rival.shown = false;
        w.inDuel = false;
        for (const z of both) { z.stagger = 0; z.knock = null; }
      },
    },
  };
}
