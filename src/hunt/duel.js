// ?duel=1: the wizard duel (docs/wizards.md). Not loaded without the parameter or Wizard Duel button.
//
// Two wizard records with the same fields. Wizard 0 is you, on the flight the game already has.
// Wizard 1 is the rival, on a flight of its own that the animals never hear of. Each has a seat, and
// the seat's source (duel-seats.js) turns what its wizard can see into the command object the keys
// fill. Bot/test seats remain strictly deterministic; human hands unlock arcane spells, Gale Ward
// deflection, Perfect Roll Riposte, multi-phase Ember Fury, Victory Tiers, and Air <-> Ground duels.
import { createFlight, forwardOf } from '../sim/flight.js';
import { createRng, hashInts } from '../core/rng.js';
import { clamp, V } from '../core/math.js';
import { idle, bearing, steerTo } from './pilot.js';
import { TUNE } from './duel-tune.js';
import { SEATS } from './duel-seats.js';
import { SPARK } from '../render/effects.js';

const NEAR = 120;          // metres from you within which the ground is known finely
const FALL = 4;            // seconds a beaten rival is seen falling
const TITLES = ['The Ash-Wing', 'The Storm-Talon', 'Sovereign of Cinders'];
const TIER_HP = [100, 120, 145];
const GOLD = [1.0, 0.84, 0.36];
const CRIMSON = [1.0, 0.24, 0.12];

export function createDuel({ w, land, habitat, traveller, flight, feel, ui, say, spells, effects, juice, audio, stories }) {
  const wizard = (id, wings, seat) => ({
    id, flight: wings, hp: TUNE.hp, maxHp: TUNE.hp, seat, source: SEATS[seat](0), cmd: idle(), phase: null, shown: id === 0,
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
  const duelRng = createRng(hashInts(w.seed, 0xd0e1, 77));
  let on = true, state = 'waiting', live = false, tick = 0, rounds = 0, met = false, fall = 0, bars = '', marked = false;
  let tier = 0, fury = false, spellCd = 4.5, charging = 0, rematchIn = 0;
  // Ground duel state (activated ONLY when a human player on foot challenges the circling rival with R).
  const groundForm = { active: false, x: 0, y: 0, z: 0, heading: 0, speed: 0, phase: 0, t: 0, mode: 'stalk', modeT: 0, tell: 0, lungeDir: [0, -1], strafe: 1, boltCd: 4.5 };

  const note = (type, data = {}) => events.push({ tick, type, ...data });
  // The rival's chances need a salt of their own: the traveller uses the world's seed as it is.
  const sit = (z, seat) => Object.assign(z, { seat, source: SEATS[seat](hashInts(w.seed, 0xd0e1, z.id, rounds)), phase: null });
  const titleOf = () => TITLES[Math.min(tier, TITLES.length - 1)];
  const humanPlay = () => you.seat === 'hands' && rival.seat === 'bot';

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
    const rivalMax = humanPlay() ? (TIER_HP[Math.min(tier, TIER_HP.length - 1)] || TUNE.hp) : TUNE.hp;
    Object.assign(you, { hp: TUNE.hp, maxHp: TUNE.hp, swing: 0, rest: 0, grace: 0, rolled: 9 });
    Object.assign(rival, { hp: rivalMax, maxHp: rivalMax, swing: 0, rest: 0, grace: 0, rolled: 9 });
    fury = false;
    spellCd = 5.2;
    charging = 0;
    rematchIn = 0;
    groundForm.active = false;
    spells?.clear();
    state = 'fighting';
    put(TUNE.spawn.ahead, TUNE.spawn.above);
    note('start');
    if (!met) say('Another wizard is in the sky. G strike · R Skybolt · C Ward · Q/E Roll');
    else if (humanPlay() && tier > 0) say(`${titleOf()} descends from the storm.`);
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

  function triggerEmberFury() {
    if (fury || !humanPlay()) return;
    fury = true;
    const at = groundForm.active ? [groundForm.x, groundForm.y + 1.2, groundForm.z] : rival.at;
    effects?.ring('tell', at, null, [0, 0, 0], {
      from: 2, to: 26, life: 0.7, band: 0.25, colour: CRIMSON, power: 1.5, heat: 4.4, sudden: true,
    });
    for (let i = 0; i < 40; i++) {
      const a = duelRng() * Math.PI * 2, u = duelRng() * 2 - 1, r = Math.sqrt(1 - u * u);
      effects?.bit(SPARK, at[0], at[1], at[2], Math.cos(a) * r * 14, u * 10 + 2, Math.sin(a) * r * 14,
        0.14 + duelRng() * 0.14, 0.7 + duelRng() * 0.5, CRIMSON, 1, 0.7, 0.2, 0, 4.2);
    }
    audio?.event('roar', { distance: 25, pan: 0 });
    say(`${titleOf()} ignites in Ember Fury!`);
  }

  function finishWin() {
    const onGround = groundForm.active;
    state = 'won';
    live = false;
    groundForm.active = false;
    charging = 0;
    note('end', { state });
    fall = FALL;
    rematchIn = humanPlay() ? 14 : 0;
    const beaten = titleOf();
    if (humanPlay()) {
      tier++;
      you.hp = you.maxHp;
      flight.state.breath = 1;
      juice?.event('victory', {});
      audio?.event('victory', {});
      stories?.unshift({
        title: `${beaten} vanquished`,
        text: onGround
          ? `On open ground, ${beaten} fell in a shower of embers before your hand.`
          : `High above the open country, ${beaten} fell in a shower of embers before your wings.`,
        x: Math.round(traveller.body().x), z: Math.round(traveller.body().z), saw: true, involvesPlayer: true,
      });
      say(`${beaten} falls! Victory — skies cleared.`);
    } else {
      say('The rival falls.');
    }
  }

  function finishLoss() {
    state = rival.hp > 0 ? 'lost' : 'draw';
    live = false;
    groundForm.active = false;
    charging = 0;
    note('end', { state });
    traveller.seize('wizard');
  }

  // Bring the circling rival down onto the ground when challenged on foot by a human player.
  function summonGroundDuel(me) {
    if (!humanPlay() || groundForm.active) return false;
    if (state !== 'fighting') begin();
    // Pick a dramatic, clearly visible dry-ground landing spot on the same plateau/ridge in front of the view.
    const lookYaw = me.yaw ?? me.heading ?? 0;
    let bestScore = -Infinity, gx = me.x + Math.sin(lookYaw) * 9, gz = me.z - Math.cos(lookYaw) * 9;
    let gy = Math.max(land.heightAt(gx, gz), 0);
    for (const dist of [10, 13, 7.5]) {
      for (const ang of [0, 0.35, -0.35, 0.72, -0.72, 1.15, -1.15, 1.6, -1.6, Math.PI]) {
        const a = lookYaw + ang;
        const cx = me.x + Math.sin(a) * dist, cz = me.z - Math.cos(a) * dist;
        const ch = land.heightAt(cx, cz);
        if (ch < 0.3) continue;
        const mh = land.heightAt((me.x + cx) * 0.5, (me.z + cz) * 0.5);
        const crestBlocked = Math.max(0, mh - (me.y + ch) * 0.5 - 0.6);
        const score = Math.cos(ang) * 4.5 - Math.abs(ch - me.y) * 1.45 - crestBlocked * 5.0 - Math.abs(dist - 10) * 0.18;
        if (score > bestScore) { bestScore = score; gx = cx; gz = cz; gy = ch; }
      }
    }
    Object.assign(groundForm, {
      active: true, x: gx, y: gy, z: gz,
      heading: bearing(gx, gz, me.x, me.z), speed: 0, phase: 0, t: 0,
      mode: 'stalk', modeT: 0, tell: 0, strafe: duelRng() < 0.5 ? 1 : -1, boltCd: 3.4,
    });
    effects?.halo(gx, gy + 0.6, gz, 1.5, 20, 0.85, 1.2, CRIMSON, 1.35, 'flat');
    effects?.ring('tell', [gx, gy + 1.4, gz], null, [0, 0, 0], {
      from: 2, to: 18, life: 0.6, band: 0.28, colour: CRIMSON, power: 1.4, heat: 4.0, sudden: true,
    });
    audio?.event('roar', { distance: 20, pan: 0 });
    say(`${titleOf()} answers your challenge on the ground!`);
    return true;
  }

  function liftGroundRival() {
    if (!groundForm.active) return;
    const gx = groundForm.x, gy = groundForm.y, gz = groundForm.z;
    groundForm.active = false;
    rival.flight.place({ x: gx, y: gy + 18, z: gz, yaw: groundForm.heading, pitch: 0.45, speed: 55 });
    const s = rival.flight.state;
    Object.assign(rival, { shown: true, from: [...s.pos], at: [...s.pos], vel: V.scale(forwardOf(s.yaw, s.pitch), s.speed) });
    effects?.halo(gx, gy + 4, gz, 2, 18, 0.6, 1.0, CRIMSON, 1.2, 'flat');
  }

  // Before anyone moves: who is fighting, how both stand, and what each seat asks for.
  function input(hand, dt) {
    if (!on) return hand;
    tick++;
    const flying = !w.beast && traveller.form === 'bird' && !traveller.caught;
    // Caught by anything else, the duel waits. A lost one stays lost until you wake.
    if (traveller.caught && state === 'fighting') { state = 'waiting'; groundForm.active = false; }
    if (state === 'won' && rematchIn > 0 && flying && humanPlay()) {
      rematchIn -= dt;
      if (rematchIn <= 0) state = 'waiting';
    }
    if (flying && state !== 'fighting' && state !== 'won') begin();
    if (flying && groundForm.active) liftGroundRival();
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
      rival.cmd = !rival.shown || groundForm.active ? idle() : state === 'won' ? { ...idle(), dive: true, y: -1 } : circle();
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
    const warded = v.id === 0 && humanPlay() && (spells?.state.wardTime ?? 0) > 0;
    const glanced = v.rolled <= TUNE.rollWindow || warded;
    const empowered = a.id === 0 && humanPlay() && spells?.consumeRiposte();
    const powerMult = a.id === 0 && humanPlay() ? (spells?.state.power || 1) : 1;
    let damage = clamp(TUNE.base + TUNE.perSpeed * closing, TUNE.min, TUNE.max) * (glanced ? TUNE.glance : 1);
    if (a.id === 0 && humanPlay()) {
      damage = Math.min(TUNE.max * 1.45, damage * powerMult * (empowered ? 1.45 : 1));
    }
    if (v.id === 0 && glanced && humanPlay()) {
      // Perfect roll or Gale Ward glance empowers your counter-riposte!
      spells?.triggerRiposte(traveller.body());
      flight.state.breath = Math.min(1, flight.state.breath + 0.45);
      say(warded ? 'Gale Ward glance! Riposte ready!' : 'Perfect evade! Riposte empowered!');
    }
    return { type: glanced ? 'glanced' : 'hit', by: a.id, on: v.id, damage, closing, empowered };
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
    if (v.id === 1 && !fury && v.hp > 0 && v.hp <= v.maxHp * 0.5) triggerEmberFury();
    return { on: v.id, damage: b.damage, glanced: b.type === 'glanced', at: V.mad(v.at, way, -Math.min(gap / 2, TUNE.spark.off)), way, vel: v.vel };
  }

  // Ground rival AI & combat ticks when the player challenged the rival down on foot.
  function updateGroundDuel(dt) {
    const G = groundForm;
    const me = traveller.body();
    G.t += dt;
    G.modeT += dt;
    G.boltCd = Math.max(0, G.boltCd - dt);
    const dx = me.x - G.x, dz = me.z - G.z, dist = Math.hypot(dx, dz) || 1;
    const toPlayer = bearing(G.x, G.z, me.x, me.z);
    if (dist > 95) {
      // Player fled far away — rival takes wing back to orbit.
      liftGroundRival();
      return;
    }

    let vx = 0, vz = 0;
    if (G.mode === 'stalk') {
      const wantDist = 11;
      const radial = clamp((dist - wantDist) * 0.6, -1, 1);
      const tx = -dz / dist * G.strafe, tz = dx / dist * G.strafe;
      const rx = dx / dist, rz = dz / dist;
      const spd = fury ? 7.5 : 5.8;
      vx = (tx * 0.8 + rx * radial * 0.7) * spd;
      vz = (tz * 0.8 + rz * radial * 0.7) * spd;
      G.heading = toPlayer;
      if (G.modeT > (fury ? 1.8 : 2.5) && dist < 24) {
        G.mode = 'tell';
        G.modeT = 0;
        G.lungeDir = [dx / dist, dz / dist];
        note('tell', { by: 1, ground: true });
        effects?.ring('tell', [G.x, G.y + 1.1, G.z], [0, 1, 0], [0, 0, 0], {
          from: 9.5, to: 1.6, life: 0.85, band: 0.24, colour: CRIMSON, power: 1.25, heat: 3.0,
        });
        audio?.event('growl', { distance: dist, pan: 0 });
      } else if (G.boltCd <= 0 && dist > 14 && spells) {
        G.boltCd = fury ? 3.8 : 5.6;
        note('tell', { by: 1, spell: 'cinderbolt' });
        spells.castCinderbolt([G.x, G.y + 1.3, G.z], [me.x, me.y + 1.1, me.z], { speed: fury ? 52 : 42, damage: 18, homing: 0.55 });
      }
    } else if (G.mode === 'tell') {
      G.heading = toPlayer;
      G.lungeDir = [dx / dist, dz / dist];
      if (G.modeT >= 0.85) {
        G.mode = 'lunge';
        G.modeT = 0;
        audio?.event('groundSlash', { heavy: true });
        effects?.ring('swing', [G.x, G.y + 1.0, G.z], [G.lungeDir[0], 0, G.lungeDir[1]], [0, 0, 0], {
          from: 0.8, to: 4.5, life: 0.28, band: 0.3, colour: CRIMSON, power: 1.2, heat: 3.4, sudden: true,
        });
      }
    } else if (G.mode === 'lunge') {
      const spd = fury ? 25 : 21;
      vx = G.lungeDir[0] * spd;
      vz = G.lungeDir[1] * spd;
      G.heading = Math.atan2(G.lungeDir[0], -G.lungeDir[1]);
      if (dist < 2.8 && you.grace <= 0) {
        const dodged = (spells?.state.dashTime ?? 0) > 0 || (spells?.state.wardTime ?? 0) > 0;
        if (dodged) {
          you.grace = 0.7;
          spells?.triggerRiposte(me);
          say('Perfect evade! Strike back!');
        } else {
          const dmg = fury ? 24 : 18;
          you.hp = Math.max(0, you.hp - dmg);
          you.grace = TUNE.grace;
          note('hit', { by: 1, on: 0, damage: dmg, closing: spd });
          feel.blow([{ on: 0, damage: dmg, glanced: false, at: [me.x, me.y + 1.1, me.z], way: [G.lungeDir[0], 0, G.lungeDir[1]], vel: [0, 0, 0] }], TUNE);
        }
        G.mode = 'recover';
        G.modeT = 0;
      } else if (G.modeT > 0.55) {
        G.mode = 'recover';
        G.modeT = 0;
      }
    } else if (G.mode === 'recover') {
      G.heading = toPlayer;
      if (G.modeT > (fury ? 0.85 : 1.25)) {
        G.mode = 'stalk';
        G.modeT = 0;
        G.strafe = -G.strafe;
      }
    }

    const nx = G.x + vx * dt, nz = G.z + vz * dt;
    if (land.heightAt(nx, nz) >= 0.2) {
      G.x = nx;
      G.z = nz;
    } else {
      // Keep the Ash-Ember Wolf on dry ground: reverse strafe away from the shoreline.
      G.strafe = -G.strafe;
      const pull = Math.min(dist, 5) * dt;
      const px = G.x + (dx / dist) * pull, pz = G.z + (dz / dist) * pull;
      if (land.heightAt(px, pz) >= 0.2) { G.x = px; G.z = pz; }
    }
    G.y = Math.max(land.heightAt(G.x, G.z), 0.15);
    G.speed = Math.hypot(vx, vz);
    G.phase += G.speed * dt * 0.42;
    if (Math.floor(G.t * 9) !== Math.floor((G.t - dt) * 9)) {
      effects?.bit(SPARK, G.x + (duelRng() - 0.5) * 0.9, G.y + 0.8 + duelRng() * 0.6, G.z + (duelRng() - 0.5) * 0.9,
        (duelRng() - 0.5) * 1.4, 1.2 + duelRng() * 1.6, (duelRng() - 0.5) * 1.4,
        0.09 + duelRng() * 0.08, 0.45 + duelRng() * 0.35, fury ? GOLD : CRIMSON, 1, 0.8, -0.3, 0, 3.8);
    }
    rival.at = [G.x, G.y + 1.0, G.z];
    rival.from = [...rival.at];
    rival.vel = [vx, 0, vz];

    if (you.hp <= 0 || rival.hp <= 0) {
      if (you.hp > 0) finishWin();
      else finishLoss();
    }
  }

  // Called by hunt/index.js when a player Skybolt, reflected Cinderbolt, or Ground Slash hits the rival!
  function damageRival(amount, at, way, { heavy = false, deflected = false, spell = true } = {}) {
    if (!on || state !== 'fighting' || rival.hp <= 0) return false;
    const dmg = clamp(amount, 4, 65);
    rival.hp = Math.max(0, rival.hp - dmg);
    note('hit', { by: 0, on: 1, damage: dmg, closing: deflected ? 120 : 60, spell });
    feel.blow([{
      on: 1, damage: heavy || deflected ? Math.max(dmg, TUNE.heavy + 6) : dmg,
      glanced: false, at: at || rival.at, way: way || [0, 1, 0], vel: rival.vel,
    }], TUNE);
    if (deflected) say('Spell reflected! Massive counter!');
    if (!fury && rival.hp > 0 && rival.hp <= rival.maxHp * 0.5) triggerEmberFury();
    if (rival.hp <= 0) finishWin();
    return true;
  }

  function damagePlayerBySpell(bolt) {
    if (!on || state !== 'fighting' || you.grace > 0) return;
    const me = traveller.body();
    const rolled = you.rolled <= TUNE.rollWindow || (spells?.state.dashTime ?? 0) > 0;
    if (rolled) {
      you.grace = 0.6;
      spells?.triggerRiposte(me);
      flight.state.breath = Math.min(1, flight.state.breath + 0.45);
      say('Perfect dodge! Riposte empowered!');
      return;
    }
    const dmg = clamp(bolt.damage, 8, 32);
    you.hp = Math.max(0, you.hp - dmg);
    you.grace = TUNE.grace;
    note('hit', { by: 1, on: 0, damage: dmg, closing: bolt.speed, spell: true });
    feel.blow([{
      on: 0, damage: dmg, glanced: false, at: [...me.pos],
      way: V.norm(bolt.vel), vel: you.vel,
    }], TUNE);
    if (you.hp <= 0) finishLoss();
  }

  // After you have moved: the rival moves, then both swings & spells are judged from how things stood before.
  function after(dt) {
    if (!on) return;
    for (const z of both) {
      z.swing = Math.max(0, z.swing - dt);
      z.rest = Math.max(0, z.rest - dt);
      z.grace = Math.max(0, z.grace - dt);
      z.rolled += dt;
    }
    if (groundForm.active && state === 'fighting') {
      updateGroundDuel(dt);
    } else if (rival.shown) {
      rival.flight.update(dt, rival.cmd, [], w.now);
      rival.flight.drain();
      if (state === 'won' && ((fall -= dt) <= 0 || rival.flight.state.agl < 3)) rival.shown = false;
    }
    for (const z of both) {
      if (z.id === 1 && groundForm.active) continue;
      const s = z.flight.state;
      z.at = [...s.pos];
      z.vel = V.scale(V.sub(z.at, z.from), 1 / dt);
      if (s.spinDir && !z.rolling) {
        z.rolled = 0;
        // Rolling close past an active enemy stoop or incoming Cinderbolt triggers Perfect Evade!
        if (z.id === 0 && live && humanPlay() && spells && spells.state.riposte <= 0.5) {
          const nearSwing = rival.swing > 0 && V.dist(you.at, rival.at) < 20;
          const nearBolt = spells.bolts.some((b) => b.owner === 1 && V.dist(b.pos, you.at) < 22);
          if (nearSwing || nearBolt) {
            spells.triggerRiposte(traveller.body());
            flight.state.breath = Math.min(1, flight.state.breath + 0.45);
            say('Perfect roll! Riposte empowered!');
          }
        }
      }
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

      // Human-only Rival Arcane Cinderbolt casts (telegraphed >= 0.95s ahead so always fair & deflectable!).
      if (humanPlay() && spells && rival.hp > 0 && you.hp > 0) {
        const d = V.dist(rival.at, you.at);
        if (charging > 0) {
          charging -= dt;
          if (charging <= 0) {
            const lead = V.mad(you.at, you.vel, clamp(d / 130, 0.1, 0.9));
            spells.castCinderbolt(rival.at, lead, {
              speed: fury ? 132 + tier * 6 : 118 + tier * 5,
              damage: fury ? 22 : 18,
              homing: fury ? 1.15 : 0.78,
            });
            // Tier 3+ Sovereign in Ember Fury casts a staggered twin bolt!
            if (fury && tier >= 2) {
              const offset = [lead[0] + 6, lead[1] + 3, lead[2] - 6];
              spells.castCinderbolt(rival.at, offset, { speed: 124, damage: 15, homing: 0.7, crimson: false });
            }
            spellCd = fury ? Math.max(3.4, 4.8 - tier * 0.4) : Math.max(5.5, 7.2 - tier * 0.5);
          }
        } else {
          spellCd -= dt;
          if (spellCd <= 0 && d > 58 && d < 320 && rival.phase !== 'break') {
            charging = 0.95;
            note('tell', { by: 1, spell: 'cinderbolt' });
            const toYou = V.norm(V.sub(you.at, rival.at));
            feel.coming(rival.at, toYou, d, TUNE);
            audio?.event('cinderbolt', { charge: true });
          }
        }
      }

      if (you.hp <= 0 || rival.hp <= 0) {
        if (you.hp > 0) finishWin();
        else finishLoss();
      }
    }
    if (rival.shown && !groundForm.active && state !== 'won' && V.dist(rival.at, traveller.body().pos) > TUNE.leash) {
      put(TUNE.replace, live ? TUNE.spawn.above : TUNE.orbit.above);
      note('leash');
    }
    // The rival's wingtips mark the air for as long as there is a fight and it is there to be seen.
    if (rival.shown && !groundForm.active && state === 'fighting') feel.wake(rival.flight.pose(1), rival.flight.state, w.now, dt, rival.phase === 'stoop' || fury, TUNE);
    const activeFight = live || (groundForm.active && state === 'fighting');
    const riposteOn = (spells?.state.riposte ?? 0) > 0;
    const show = activeFight ? `${Math.round(you.hp)} ${Math.round(rival.hp)} ${fury ? 1 : 0} ${tier} ${riposteOn ? 1 : 0}` : '';
    if (show !== bars) {
      bars = show;
      ui.duel(bars ? [you.hp / you.maxHp, rival.hp / rival.maxHp] : null, bars && humanPlay() ? {
        rivalName: fury ? `${titleOf()} · Fury` : titleOf(),
        youName: riposteOn ? 'You · Riposte' : 'You',
      } : null);
    }
  }

  // The rival in the picture: your own bird over again in another coat (OtherBird in render/bird.js),
  // or an Ash-Ember Wolf stalker during a Ground Duel!
  function view(v, alpha) {
    const fought = on && rival.shown && state === 'fighting';
    if (marked && !fought) ui.duelMark(null);
    marked = fought;
    if (!TUNE.spark.on) v.unlit = 'blow';
    if (!on || !rival.shown) return;

    if (groundForm.active) {
      const G = groundForm;
      v.creatures = (v.creatures || []).concat({
        id: 1e9 + 2, sp: 'wolf', x: G.x, y: G.y, z: G.z, grounded: true,
        heading: G.heading, pitch: 0, speed: G.speed, phase: G.phase,
        anim: G.mode === 'tell' ? 'threat' : G.speed > 0.6 ? 'move' : 'idle',
        t: G.t, size: fury ? 1.38 : 1.24, tint: 0.5, coat: 9,
      });
      if (fought) {
        const c = v.camera, p = [G.x, G.y + 1.3, G.z], d = V.sub(p, c.pos), t = Math.tan(c.fov / 2), right = V.norm(V.cross(c.forward, c.up));
        ui.duelMark({ x: V.dot(d, right) / t, y: V.dot(d, c.up) / t, z: V.dot(d, c.forward), far: V.len(d), stoop: G.mode === 'tell' || G.mode === 'lunge' });
      }
      return;
    }

    const p = rival.flight.pose(alpha);
    // Far off it is a few dots wide, and behind you it is nothing: a mark on the screen says where
    // it is, and beats while it stoops. Camera space, with the screen's top edge at y = z.
    if (fought) {
      const c = v.camera, d = V.sub(p.pos, c.pos), t = Math.tan(c.fov / 2), right = V.norm(V.cross(c.forward, c.up));
      ui.duelMark({ x: V.dot(d, right) / t, y: V.dot(d, c.up) / t, z: V.dot(d, c.forward), far: V.len(d), stoop: rival.phase === 'stoop' || charging > 0 });
    }
    v.rival = { pose: p, bird: rival.flight.state, time: v.time, camera: v.camera, coat: TUNE.coat, fury: fury ? 0.9 : charging > 0 ? 0.6 : 0 };
  }

  return {
    input,
    after,
    view,
    damageRival,
    damagePlayerBySpell,
    summonGroundDuel,
    leaveGround() { groundForm.active = false; },
    heal(amount) {
      if (!on || state !== 'fighting') return;
      you.hp = Math.min(you.maxHp, you.hp + amount);
    },
    get active() { return on && state === 'fighting' && rival.shown; },
    get groundActive() { return on && groundForm.active && state === 'fighting'; },
    get rivalPos() { return groundForm.active ? [groundForm.x, groundForm.y + 1.1, groundForm.z] : rival.at; },
    get rivalGround() { return groundForm.active ? groundForm : null; },
    // What a camera may know of the other wizard while the two are fighting, and nothing otherwise:
    // where it is, how it moves, what it is doing ('climb', 'stoop', 'break' or null; a stoop begins
    // with its tell), and how long its swing stays open.
    foe() {
      if (!on || !rival.shown || state !== 'fighting') return null;
      if (groundForm.active) return { pos: [groundForm.x, groundForm.y + 1.2, groundForm.z], vel: rival.vel, phase: groundForm.mode === 'tell' || groundForm.mode === 'lunge' ? 'stoop' : 'climb', swing: groundForm.mode === 'lunge' ? 0.3 : 0 };
      return { pos: rival.flight.state.pos, vel: rival.vel, phase: rival.phase, swing: rival.swing };
    },
    debug: {
      get state() { return state; },
      get tier() { return tier; },
      get fury() { return fury; },
      get ground() { return groundForm.active; },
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
        live = rival.shown = groundForm.active = false;
        charging = 0;
        fury = false;
        spells?.clear();
      },
    },
  };
}

