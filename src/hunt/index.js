// The hunt: a grey box. Nothing here is loaded without ?hunt or the title's Hunt button.
//
// You are what you wear: a person who can be the bird, the horse or whatever they have eaten,
// and is hunted accordingly.
//
// The rules are the very files the bots measured (rules/; the bots in tools/hunt-model use them too);
// this file only joins them to the real game, and gives them hands, eyes and a voice. It wraps the
// traveller and the animals from outside, so the game's own code does not know.
import { skinRules, CLASS, FOLLOWER_CENTER_HEIGHT } from './rules/skins.js';
import { createLegs, GAIT } from './legs.js';
import { createFeel } from './feel.js';
import { createSpells } from './spells.js';
import { clamp, V } from '../core/math.js';

const BY = { wolf: 'wolves', bear: 'a bear', eagle: 'an eagle', serpent: 'the thing below', eye: 'the eye', follower: 'what follows', aurochs: 'the herd', deer: 'the herd', fire: 'fire', wizard: 'the other wizard' };
const A = (kind) => (kind === 'aurochs' ? 'the aurochs' : /^[aeiou]/.test(kind) ? `an ${kind}` : `a ${kind}`);
const SKIN_ORDER = ['hare', 'deer', 'wolf', 'bear', 'aurochs', 'flamingo', 'eagle', 'raven'];
// How close the eye comes to a worn body, and the height it looks at: a small thing must not be lost.
const NEAR = { hare: [0.48, 0.25], wolf: [0.74, 0.6], deer: [0.9, 1.0], bear: [1, 1.0], aurochs: [1.12, 1.2] };

export function createHunt({ seed, land, living, traveller, flight, camera, mystery, effects, juice, audio, ui, calm, recordTale }) {
  const { life } = living;
  const feel = createFeel({ seed, effects, juice, audio, life, land, calm });
  const spells = createSpells({ seed, land, flight, effects, juice, audio });
  const log = [];
  // Off, the hunt does nothing at all: tools/hunt-cost.mjs turns it off and on by turns.
  let on = true;
  const w = {
    seed, life, traveller, flight, mystery, land, weather: living.weather, log, beast: null, rules: null, time: 0, ticks: 0,
    note(type, data = {}) {
      log.push({ t: Number(w.time.toFixed(3)), type, ...data });
      if (log.length > 600) log.shift();
      told(type, data);
    },
    body: () => traveller.body(),
  };
  const state = { eaten: 0, eyeAt: null, met: false, wearAt: -99, voiceAt: -99, said: new Set(), death: null, back: false, cmd: {} };
  // Packs already heard setting out after you.
  const packs = new WeakSet();
  // The judges can take every tell away (G5's control): words, and the shapes of what has no body.
  let tells = true;
  const say = (text) => tells && ui.toast(text);
  const once = (key, text) => { if (!state.said.has(key)) { state.said.add(key); say(text); } };

  // ------------------------------------------------------------ the bodies
  const raw = { body: traveller.body, update: traveller.update, pose: traveller.pose, figure: traveller.figure, aim: traveller.aim, seize: traveller.seize, wake: traveller.wake, dive: traveller.dive, reset: traveller.reset };
  let shoreSkin = null;
  const here = () => traveller.body();
  // What the rules use to take you when nothing in today's game would: the Follower.
  w.seize = (by) => traveller.seize(by);
  w.become = (kind) => {
    const b = here();
    traveller.setSinging(false);
    w.beast = createLegs(land, kind, b);
    traveller.form = 'human';
    traveller.landing = traveller.swoop = null;
    traveller.look.yaw = b.heading ?? b.yaw;
    camera.blend(0.35);
    feel.change(here(), kind);
  };
  w.hooves = () => {
    const b = here();
    traveller.setSinging(false);
    traveller.walker.place({ x: b.x, z: b.z, heading: b.heading ?? b.yaw, speed: b.speed });
    traveller.form = 'human';
    w.beast = null;
    camera.blend(0.35);
    feel.change(here(), 'horse');
  };
  w.wing = () => {
    const b = here();
    traveller.walker.place({ x: b.x, z: b.z, heading: b.heading ?? b.yaw, speed: b.speed });
    traveller.form = 'human';
    w.beast = null;
    traveller.look.yaw = b.heading ?? b.yaw;
    traveller.takeWing();
    // The push-off draws the horse springing from under the wings. A worn shape is not that
    // horse, so its wings open at once, as they did before the push-off.
    traveller.launch = null;
  };
  traveller.body = () => (w.beast ? w.beast.body(traveller.look) : raw.body());
  traveller.dive = (at) => {
    if (!raw.dive(at)) return false;
    shoreSkin = w.beast?.kind ?? null;
    w.beast = null;
    return true;
  };
  traveller.update = (dt, cmd, opts = {}) => {
    // The game's clock, for anything else that flies in the same air.
    w.now = opts.simTime || 0;
    // The rules make a horse or a worn skin big enough to count as an obstacle, and the game
    // lists every big animal near you, yourself included. You are not in your own way.
    if (opts.blockers?.length) {
      const me = raw.body();
      const at = w.beast || me;
      opts = { ...opts, blockers: opts.blockers.filter((b) => Math.hypot(b.x - at.x, b.z - at.z) > 0.6) };
    }
    if (!w.beast) {
      const wasSwimming = traveller.form === 'dolphin';
      raw.update(dt, cmd, opts);
      if (wasSwimming && traveller.form !== 'dolphin' && shoreSkin) {
        if (traveller.form === 'human') w.become(shoreSkin);
        else if (rules.wearing === shoreSkin) rules.wearing = null;
        shoreSkin = null;
      }
      return;
    }
    const look = opts.look || [0, 0];
    // The dark closes and lifts on the traveller's own clock.
    if (traveller.caught) raw.update(dt, { x: 0, y: 0 }, { ...opts, look: [0, 0] });
    if (!w.beast) return;
    const L = traveller.look;
    const strafe = opts.locked || cmd.lookX ? cmd.x : 0;
    L.yaw += look[0] * 0.0024 + (cmd.lookX || 0) * dt * 2.6 + (opts.locked || cmd.lookX ? 0 : cmd.x * dt * 2.2);
    L.pitch = clamp(L.pitch - look[1] * 0.002 - (cmd.lookY || 0) * dt * 1.8, -1.2, 1.05);
    w.beast.update(dt, traveller.caught ? { x: 0, y: 0 } : { ...cmd, x: strafe, sing: cmd.sing && !state.cmd.eat }, L.yaw, opts.blockers || []);
    const quick = clamp((w.beast.speed - 3) / 9);
    if (Math.abs(look[0]) + Math.abs(look[1]) < 0.5 && !cmd.lookX && quick > 0) L.yaw += Math.atan2(Math.sin(w.beast.heading - L.yaw), Math.cos(w.beast.heading - L.yaw)) * Math.min(1, dt * 1.4 * quick);
    for (const [name, data] of w.beast.man.drain()) if (name === 'step' || name === 'jump' || name === 'land' || name === 'splash') audio.event(name, data || {});
    const s = w.beast.man.state;
    traveller.setSinging(s.anim === 'sing');
    if (!traveller.caught && s.swimming && traveller.dive({ x: s.x, z: s.z, yaw: s.heading, speed: Math.max(s.speed, 8) })) return;
    Object.assign(traveller.walker.state, { x: s.x, y: s.y, z: s.z, heading: s.heading, speed: s.speed, vy: 0 });
  };
  traveller.pose = (alpha) => {
    if (!w.beast) return raw.pose(alpha);
    const p = w.beast.man.pose(alpha);
    return { ...flight.pose(alpha), pos: [p.x, p.y + 1.4, p.z], yaw: p.heading };
  };
  traveller.figure = (alpha, breeze) => (w.beast ? null : raw.figure(alpha, breeze));
  traveller.aim = (dt, opts = {}) => (w.beast ? camera.follow(dt, w.beast.man.pose(1), traveller.look, opts) : raw.aim(dt, opts));
  traveller.wake = (spot) => { shoreSkin = null; w.beast = null; traveller.setSinging(false); raw.wake(spot); };
  traveller.reset = () => { shoreSkin = null; w.beast = null; spells.clear(); duel?.leaveGround?.(); raw.reset(); };

  // ------------------------------------------------------------ the rules over the world
  // ?hunt-rule=off keeps the hands and takes the hunters' lever away: the judges' control.
  const rules = skinRules(w, { person: true, on: new URLSearchParams(location.search).get('hunt-rule') !== 'off' });
  const setPlayer = life.setPlayer.bind(life);
  life.setPlayer = (b) => {
    setPlayer(b);
    if (b && life.player && on) rules.row(life.player, b);
  };
  traveller.seize = (by) => {
    if (traveller.caught) return false;
    let e = null;
    for (let i = life.events.length - 1; i >= 0 && life.time - life.events[i].t < 0.3; i--) {
      const v = life.events[i];
      if (v.type === 'caught' && v.who[1] === 0) { e = v; break; }
    }
    // Evade Dash i-frames protect against physical lunges on foot.
    if (by !== 'wizard' && by !== 'eye' && by !== 'follower' && spells.state.dashTime > 0) return false;
    // Nothing worn turns the other wizard's last blow.
    if (by !== 'wizard' && rules.refuse(by, e)) return false;
    const smelt = rules.wearing;
    const ok = raw.seize(by);
    if (ok) {
      w.beast?.man.hold('hurt', 2.6);
      rules.caught();
      w.note('caught', { by });
      state.death = `${(BY[by] || 'Something').replace(/^./, (c) => c.toUpperCase())} had you.${smelt ? ` You smelled of ${smelt}.` : ''}`;
    }
    return ok;
  };

  // ?duel=1 or Wizard Duel button: the other wizard (duel.js), which is only here when asked for.
  let duel = null;
  function attachDuel(createDuel) {
    if (duel) return;
    duel = createDuel({ w, land, habitat: living.habitat, traveller, flight, feel, ui, say, spells, effects, juice, audio, recordTale });
    rules.shapes = false;  // The Follower stays away when the other wizard is present.
  }

  function updatePower() {
    const bonus = Math.min(0.6, rules.standing() * 0.06);
    spells.state.power = 1 + bonus;
  }

  function slayPrey(c, me) {
    if (!c || !c.alive || c.id === 0) return;
    const p = life.player;
    if (!p) return;
    p.group = p.group || { hunt: null, fed: 0 };
    life.kill(p, c, null);
    w.note('kill', { sp: c.sp, id: c.id, as: rules.wearing || rules.plain });
    if (c.S.realm !== 'water') rules.calls.push({ kind: c.sp, x: c.x, z: c.z, at: w.time + 5 });
    if (rules.calls.length > 12) rules.calls.shift();
    if (c.sp === 'fish') { flight.state.breath = 1; }
  }

  function slayFollower() {
    if (!rules.follow) return;
    w.note('kill', { sp: 'follower', as: rules.wearing || rules.plain });
    rules.eaten.follower = (rules.eaten.follower || 0) + 1;
    rules.skins.set('follower', 'set');
    w.note('eat', { kind: 'follower' });
    rules.follow = null;
    updatePower();
    juice.event('victory', {});
    audio.event('victory', {});
    say('The shadowless stalker dissolves into starlight.');
  }

  // What the rules say happened, for the ears, the eyes and the few words.
  function told(type, d) {
    const me = here();
    if (type === 'swing') return feel.swing(me);
    if (type === 'kill') {
      const prey = life.byId.get(d.id);
      if (prey) feel.hit(prey, me);
      return once(`kill:${d.sp}`, d.sp === 'fish' ? 'A fish, in the claws.' : `${A(d.sp).replace(/^./, (c) => c.toUpperCase())} is down.`);
    }
    if (type === 'glance') {
      feel.glance({ x: me.x, y: me.y - 1, z: me.z, sp: d.sp, S: { mass: 60 } });
      return say(`Too slow for ${A(d.sp)}.`);
    }
    if (type === 'meal') return once('meal', 'Hold still and eat.');
    if (type === 'eat') {
      state.eaten++;
      const tier = CLASS[d.kind] || 1;
      duel?.heal(tier === 1 ? 15 : tier === 2 ? 30 : 55);
      updatePower();
      return;
    }
    if (type === 'wear') {
      state.wearAt = w.time;
      state.eyeAt ??= w.time + 75;
      feel.change(me, d.kind);
      if (d.kind === 'eagle') return say('You wear the eagle. Far-Sight reveals prey from high above.');
      return say(`You wear the ${d.kind}. What eats ${d.kind === 'aurochs' ? 'it' : A(d.kind)} will come.`);
    }
    if (type === 'set') { updatePower(); return say(`The ${d.kind} skin is yours. Wizard power grows.`); }
    if (type === 'lost') return say(d.why === 'thrown' ? `You leave the ${d.kind} behind.` : d.why === 'washed' ? `The water takes the ${d.kind} from you.` : `The ${d.kind} is gone.`);
    if (type === 'torn') {
      feel.torn(me, d.kind);
      return say(`${(BY[d.by] || 'Something').replace(/^./, (c) => c.toUpperCase())} tore the ${d.kind} from you.`);
    }
    if (type === 'brought') {
      // The call comes from where the nearest of them is.
      let from = null, best = 1e9;
      for (const g of life.groups) {
        const k = Math.hypot(g.x - me.x, g.z - me.z);
        if (g.sp === d.sp && g.alive && k < best) { best = k; from = g; }
      }
      if (from) feel.called(d.sp, me, from);
      if (d.you) once(`called:${d.sp}`, d.sp === 'eagle' ? 'Something high has turned.' : `A ${d.sp} calls, ${d.d > 250 ? 'a long way off' : 'not far off'}.`);
      return;
    }
    if (type === 'follow') return say('Behind you, something is walking where you walked.');
    if (type === 'cannot') return once('cannot', 'You cannot leave the ground yet.');
  }

  // ------------------------------------------------------------ the hands
  // The verbs come from core/input.js, one table for every hand: cmd.hunt = { bite, mouth, cast, ward, wear, plain, back, shed }.
  const NO_VERBS = Object.freeze({ bite: false, mouth: false, cast: false, ward: false, wear: false, plain: false, back: false, shed: false });

  // Combat specials triggered by player verbs (Skybolt, Gale Ward, Ground Slash, Starfire Nova, Beast Specials, Evade Dash).
  function runSpecials(h, cmd, me, flying, onFoot) {
    const yaw = onFoot ? (me.heading ?? me.yaw) : me.yaw;
    const fx = Math.sin(yaw), fz = -Math.cos(yaw);

    // 1. Air spells: Skybolt (R) & Gale Ward / Deflect (C).
    if (flying) {
      if (h.cast) {
        if (rules.wearing === 'eagle') spells.state.farSightPulse = 8.0;
        let targetPos = duel?.active ? duel.rivalPos : null;
        if (!targetPos) {
          let best = 240;
          life.near(me.x, me.z, 240, (c) => {
            if (!c.alive || c.id === 0 || c.sp === 'serpent' || c.sp === 'dolphin') return;
            const to = [c.x - me.x, c.y + 0.8 - me.y, c.z - me.z];
            const d = V.len(to);
            if (d < best && (to[0] * fx + to[2] * fz) / (d || 1) > 0.72) { best = d; targetPos = [c.x, c.y + 0.8, c.z]; }
          });
        }
        spells.castSkybolt(me, { targetPos, power: spells.state.power });
      }
      if (h.ward && spells.triggerWard(me)) {
        // Knock back any stooping wild eagles within 28 m!
        life.near(me.x, me.z, 28, (c) => {
          if (c.alive && c.sp === 'eagle' && c.state === 'stoop' && c.target === 0) {
            c.cool = 45;
            life.setState(c, 'calm');
            say('Gale Ward turns the eagle aside!');
          }
        });
      }
      return;
    }

    if (!onFoot) return;

    // Helper for safe terrain-conforming short dashes/lunges (never steps off cliffs or into water).
    const stepBeast = (dx, dz) => {
      if (!w.beast) return;
      const nx = w.beast.x + dx, nz = w.beast.z + dz;
      const nh = land.heightAt(nx, nz);
      if (nh > -0.7 && Math.abs(nh - w.beast.y) < 2.2) {
        w.beast.x = nx;
        w.beast.z = nz;
        w.beast.man.state.y = Math.max(nh, -1.15);
      }
    };

    // 2. Ground Gale Ward / Spell Deflect (C during Ground Duel) + Evade Dash on foot (Q / E).
    if (h.ward && duel?.groundActive) spells.triggerWard(me);
    if ((cmd.rollLeft || cmd.rollRight) && !['hare', 'deer'].includes(rules.wearing) && spells.state.dashCd <= 0 && (w.beast || duel?.groundActive)) {
      spells.state.dashCd = 1.15;
      spells.state.dashTime = 0.34;
      const side = cmd.rollLeft ? -1 : 1;
      const a = yaw + side * Math.PI * 0.5;
      if (w.beast) {
        stepBeast(Math.sin(a) * 3.2, -Math.cos(a) * 3.2);
      } else {
        const ws = traveller.walker.state;
        const nx = ws.x + Math.sin(a) * 3.0, nz = ws.z - Math.cos(a) * 3.0;
        const nh = land.heightAt(nx, nz);
        if (nh > -0.6 && Math.abs(nh - ws.y) < 2.0) { ws.x = nx; ws.z = nz; ws.y = nh; }
      }
      const nowMe = here();
      effects.halo(nowMe.x, nowMe.y + 0.6, nowMe.z, 0.5, 4.5, 0.32, 0.4, [0.85, 0.94, 1.0], 0.75, 'flat');
      audio.event('nearmiss', { side, strength: 0.7 });
    }

    // 3. Plain Person Wizard Arcane Wind-Slash (G) OR Horse Gallop Trample Strike (G while running).
    if (h.bite && !cmd.eat) {
      const plainPerson = w.beast?.kind === 'person';
      const horseGallop = !w.beast && me.speed > 12;
      if (plainPerson && spells.triggerGroundSlash(me, { reach: 6.4, crimson: spells.state.riposte > 0 })) {
        const empowered = spells.consumeRiposte();
        const power = spells.state.power * (empowered ? 1.45 : 1);
        const slashY = me.y + 1.1;
        if (duel?.groundActive) {
          const rPos = duel.rivalPos;
          const dx = rPos[0] - me.x, dz = rPos[2] - me.z, d = Math.hypot(dx, dz);
          if (Math.hypot(d, rPos[1] - slashY) < 7.2 && (d < 1.5 || (dx * fx + dz * fz) / d > 0.25)) {
            duel.damageRival(20 * power, rPos, [fx, 0.15, fz], { heavy: empowered, spell: false });
          }
        }
        if (rules.follow?.at && V.dist(rules.follow.at, [me.x, slashY, me.z]) < 6) slayFollower();
        life.near(me.x, me.z, 7.2, (c) => {
          if (!c.alive || c.id === 0 || c.sp === 'serpent' || c.sp === 'dolphin') return;
          const dx = c.x - me.x, dz = c.z - me.z, d = Math.hypot(dx, dz);
          const dy = Math.max(0, c.y - slashY, slashY - (c.y + c.S.height * c.size));
          if (Math.hypot(d, dy) < 6.5 && (d < 1.4 || (dx * fx + dz * fz) / d > 0.2)) {
            if (['hare', 'deer', 'wolf', 'raven', 'flamingo'].includes(c.sp) || c.health < 0.7) slayPrey(c, me);
            else {
              c.health = Math.max(0.35, c.health - 0.45);
              c.cool = Math.max(c.cool, 2.5);
              feel.glance(c);
            }
          }
        });
      } else if (horseGallop && spells.triggerGroundSlash(me, { reach: 5.5, colour: [1.0, 0.85, 0.45] })) {
        if (duel?.groundActive && Math.hypot(duel.rivalPos[0] - me.x, duel.rivalPos[2] - me.z) < 6.5) {
          duel.damageRival(24 * spells.state.power, duel.rivalPos, [fx, 0.2, fz], { heavy: true, spell: false });
        }
        life.near(me.x, me.z, 6.8, (c) => {
          if (!c.alive || c.id === 0 || c.S.realm !== 'land') return;
          if (Math.hypot(c.x - me.x, c.z - me.z) < 5.2 && ['hare', 'deer', 'wolf'].includes(c.sp)) slayPrey(c, me);
        });
      } else if (w.beast && ['wolf', 'bear', 'aurochs'].includes(rules.wearing)) {
        // Worn beast melee strike also damages the Ground Rival + gives Wolf a pounce lunge!
        if (rules.wearing === 'wolf') stepBeast(fx * 2.2, fz * 2.2);
        if (duel?.groundActive && Math.hypot(duel.rivalPos[0] - me.x, duel.rivalPos[2] - me.z) < 5.2) {
          const dmg = rules.wearing === 'bear' ? 28 : rules.wearing === 'aurochs' ? 26 : 20;
          duel.damageRival(dmg * spells.state.power, duel.rivalPos, [fx, 0.15, fz], { heavy: rules.wearing !== 'wolf', spell: false });
        }
      }
    }

    // 4. Ground Spell / Challenge / Worn Beast Special (R on foot).
    if (h.cast) {
      const wear = rules.wearing;
      if (wear === 'wolf') {
        if (spells.state.castCd <= 0) {
          spells.state.castCd = 4.0;
          audio.event('howl', { distance: 0, pan: 0 });
          effects.halo(me.x, me.y + 0.8, me.z, 1.5, 45, 1.1, 1.2, [0.58, 0.94, 0.9], 0.8, 'flat');
          life.near(me.x, me.z, 45, (c) => {
            if (!c.alive || c.id === 0) return;
            if (c.sp === 'hare' || c.sp === 'deer') { c.stamina = Math.min(c.stamina, 0.15); c.speed *= 0.3; }
          });
          say('Pack Howl — prey falters in fear.');
        }
      } else if (wear === 'bear') {
        if (spells.triggerGroundNova(me, { colour: [1.0, 0.62, 0.24], radius: 12 })) {
          audio.event('roar', { distance: 0, pan: 0 });
          juice.event('thud', { strength: 0.9 });
          life.near(me.x, me.z, 40, (c) => {
            if (!c.alive || c.id === 0) return;
            const d = Math.hypot(c.x - me.x, c.z - me.z);
            if (d < 7.5 && ['hare', 'deer', 'wolf'].includes(c.sp)) slayPrey(c, me);
            else if (c.sp === 'wolf') { c.group.hunt = null; c.group.rest = life.time + 14; life.setState(c, 'flee'); }
          });
          if (duel?.groundActive && Math.hypot(duel.rivalPos[0] - me.x, duel.rivalPos[2] - me.z) < 12) {
            duel.damageRival(28 * spells.state.power, duel.rivalPos, [fx, 0.2, fz], { heavy: true });
          }
          say('Earth-Shaking Roar!');
        }
      } else if (wear === 'aurochs') {
        if (spells.state.castCd <= 0) {
          spells.state.castCd = 3.5;
          audio.event('roar', { distance: 0, pan: 0 });
          effects.halo(me.x, me.y + 0.8, me.z, 1.2, 22, 0.7, 0.9, [1.0, 0.78, 0.32], 0.95, 'flat');
          stepBeast(fx * 5.2, fz * 5.2);
          life.near(me.x, me.z, 9, (c) => {
            if (c.alive && c.id !== 0 && ['hare', 'deer', 'wolf', 'bear'].includes(c.sp)) slayPrey(c, me);
          });
          if (duel?.groundActive && Math.hypot(duel.rivalPos[0] - me.x, duel.rivalPos[2] - me.z) < 9.5) {
            duel.damageRival(30 * spells.state.power, duel.rivalPos, [fx, 0.3, fz], { heavy: true });
          }
          say('Horned Gore Charge!');
        }
      } else if (wear === 'hare') {
        if (spells.state.castCd <= 0) {
          spells.state.castCd = 3.5;
          spells.state.farSightPulse = 7.0;
          effects.halo(me.x, me.y + 0.6, me.z, 1.5, 160, 1.8, 3.2, [0.55, 0.96, 0.82], 0.35, 'wave');
          audio.event('worldEcho', { resonance: 0.7 });
          say('Wind-Scent reveals every stalker nearby.');
        }
      } else {
        // Plain Person / Horse: Starfire Nova! Also challenges the orbiting rival wizard down for a Ground Duel!
        if (duel && !duel.groundActive && duel.debug.on) {
          spells.state.castCd = 0;
          spells.triggerGroundNova(me);
          duel.summonGroundDuel(me);
        } else if (spells.triggerGroundNova(me)) {
          if (duel?.groundActive) {
            const rPos = duel.rivalPos;
            if (Math.hypot(rPos[0] - me.x, rPos[2] - me.z) < 16) {
              const empowered = spells.consumeRiposte();
              duel.damageRival((empowered ? 34 : 24) * spells.state.power, rPos, [fx, 0.25, fz], { heavy: true });
            }
          }
          if (rules.follow?.at && V.dist(rules.follow.at, [me.x, me.y + 0.6, me.z]) < 16) slayFollower();
          life.near(me.x, me.z, 16, (c) => {
            if (!c.alive || c.id === 0 || c.S.realm !== 'land') return;
            if (c.sp === 'wolf' || c.sp === 'bear') {
              if (c.group) { c.group.hunt = null; c.group.rest = life.time + 10; }
              life.setState(c, 'flee');
            }
          });
        }
      }
    }
  }

  const nextSkin = () => {
    const list = ['person', 'horse', ...SKIN_ORDER.filter((k) => rules.skins.get(k) === 'set')];
    const now = rules.wearing || (w.beast ? 'person' : 'horse');
    for (let i = 1; i <= list.length; i++) {
      const to = list[(list.indexOf(now) + i) % list.length];
      if (to !== now) return to;
    }
    return null;
  };

  function input(cmd, dt) {
    if (!on) return cmd;
    const me = here();
    // The wind carries a bird that has been left alone, and replaces the hands.
    const h = cmd.hunt || NO_VERBS;
    const flying = !w.beast && traveller.form !== 'human';
    const onFoot = !flying && traveller.form === 'human';
    const meal = onFoot ? rules.nearestBody(me, 3.4) : null;
    cmd = { ...cmd, strike: false, eat: false, change: null };
    if (meal && h.mouth) cmd.eat = true;
    // The horse has no mouth for this: only the folded bird, or a skin that hunts.
    else if (h.bite && (flying || (w.beast && rules.wearing))) cmd.strike = true;
    // Throwing off is what F does.
    if (h.shed) cmd.transform = true;
    if (h.wear) cmd.change = nextSkin();
    if (h.plain) {
      if (onFoot && !w.beast) { w.become('person'); rules.plain = 'person'; }
      else cmd.change = 'person';
    }
    if (cmd.change === 'horse' && !onFoot) cmd.change = null;
    if (cmd.change && flying) cmd.change = null;
    state.back = h.back;
    // Looking back is a hand on the view: the fight camera's lean gives it up while the key is held.
    camera.looking = h.back;
    if (w.beast) {
      // A skin's breath runs out like anything else's.
      cmd.run = cmd.run && !w.beast.winded;
    }
    // A seat that is not the hands' flies you from here on.
    if (duel) cmd = duel.input(cmd, dt);
    if (!traveller.caught) runSpecials(h, cmd, me, flying, onFoot);
    rules.before(dt, cmd, me);
    state.cmd = cmd;
    return cmd;
  }

  function after(dt) {
    if (!on) return;
    w.time += dt;
    w.ticks++;
    const me = here();
    if (!traveller.caught) rules.after(dt, state.cmd, me);
    duel?.after(dt);
    spells.update(dt, {
      me,
      rivalPos: duel?.active ? duel.rivalPos : null,
      rivalLive: !!duel?.active,
      onHitRival: (b) => duel?.damageRival(b.damage, b.pos, V.norm(b.vel), { heavy: b.deflected || b.damage >= 28, deflected: b.deflected }),
      onHitPlayer: (b) => duel?.damagePlayerBySpell(b),
      creatures: life,
      onHitCreature: (c, b) => {
        if (['hare', 'deer', 'wolf', 'eagle', 'raven', 'flamingo', 'fish'].includes(c.sp) || c.health < 0.65) slayPrey(c, me);
        else { c.health = Math.max(0.3, c.health - 0.5); feel.glance(c); }
      },
      followerAt: rules.follow?.at || null,
      onHitFollower: () => slayFollower(),
    });
    if (rules.meal && state.cmd.eat) feel.chew(dt, life.byId.get(rules.meal.id));
    state.cmd = { ...state.cmd, strike: false };
    feel.update(dt, me);
    // Today's wolves howl in the dark and over a kill, not as they set out after you. They must.
    if (w.ticks % 30 === 0) for (const g of life.groups) if (g.sp === 'wolf' && g.hunt?.id === 0 && !packs.has(g.hunt)) { packs.add(g.hunt); if (tells) feel.called('wolf', me, g); }
    // Motes and a voice accompany the Follower along the player's trail.
    const trail = tells && rules.follow?.at;
    if (trail) {
      feel.shade(dt, trail[0], trail[2]);
      if (w.time > state.voiceAt + 2.4 && Math.hypot(trail[0] - me.x, trail[2] - me.z) < 150) {
        state.voiceAt = w.time;
        feel.called('follower', me, { x: trail[0], z: trail[2] });
      }
    }
    // One thing that cannot be beaten: the eye is brought near, once, after the first change.
    if (state.eyeAt && !state.met && w.time > state.eyeAt && mystery.phase === 'quiet' && !traveller.caught) {
      state.met = true;
      mystery.begin(me);
    }
    if (state.death && !traveller.caught) { say(state.death); state.death = null; }
  }

  // A short line where it is needed, and nothing else.
  function prompt(me) {
    if (!on || traveller.caught) return null;
    const onFoot = traveller.form === 'human';
    if (onFoot && rules.nearestBody(me, 3.4)) return rules.raw ? 'Not until the first skin is yours' : 'Hold G — eat';
    if (onFoot && duel?.active && !duel.groundActive) return 'R — challenge rival to the ground  ·  F — take wing';
    if (onFoot && duel?.groundActive) return 'G — Arcane Slash  ·  R — Starfire Nova  ·  C — Gale Ward  ·  Q/E — Evade Dash  ·  F — take wing';
    if (rules.raw && rules.wearing === rules.raw.kind) return 'Not yet yours — outlast what comes, or F to leave it and fly';
    if (rules.wearing && w.time - state.wearAt < 20) return 'R — beast special  ·  X — fold away  ·  F — throw off and fly';
    if (onFoot && [...rules.skins.values()].includes('set')) return 'G — Slash  ·  R — Starfire Nova  ·  Z — wear another  ·  X — go plain';
    return null;
  }

  // What is drawn in your place.
  function view(v, alpha) {
    if (!on) return;
    if (w.beast) {
      const p = w.beast.man.pose(alpha);
      if (camera.mode !== 'eyes') {
        if (w.beast.kind === 'person') v.wanderer = { ...p, anim: state.cmd.eat ? 'read' : p.anim, wind: [life.wind[0] * 3, life.wind[1] * 3], appear: 1 };
        else v.creatures = v.creatures.concat({ id: 1e9, sp: w.beast.kind, x: p.x, y: p.y, z: p.z, grounded: true, heading: p.heading, pitch: 0, speed: p.speed, phase: p.phase, anim: state.cmd.eat ? 'eat' : p.speed > 0.4 ? 'move' : 'idle', t: p.t, size: 1, tint: 0.5, coat: 0 });
      }
      v.mount = null;
      v.hideBird = true;
      v.playerPos = [p.x, p.y, p.z];
      const near = NEAR[w.beast.kind];
      if (near && camera.mode !== 'eyes') {
        const [k, height] = near, at = [p.x, p.y + height, p.z], c = v.camera;
        const pos = [0, 1, 2].map((i) => at[i] + (c.pos[i] - at[i]) * k);
        // And tips toward it, so it does not sit on the bottom edge.
        const forward = V.norm(V.lerp(c.forward, V.norm(V.sub(at, pos)), (1.1 - Math.min(1.1, k)) * 0.7));
        const right = V.norm(V.cross(forward, [0, 1, 0]));
        v.camera = { ...c, pos, forward, right, up: V.cross(right, forward) };
      }
    }
    // True 3D shadowless Obsidian Wolf body for The Follower walking silently along your footsteps!
    if (tells && rules.follow?.at) {
      const [fx, centreY, fz] = rules.follow.at;
      const fy = centreY - FOLLOWER_CENTER_HEIGHT;
      const me = here();
      const head = Math.atan2(me.x - fx, -(me.z - fz));
      v.creatures = (v.creatures || []).concat({
        id: 1e9 + 1, sp: 'wolf', x: fx, y: fy, z: fz, grounded: fy > -0.4,
        heading: head, pitch: 0, speed: 6.5, phase: w.time * 2.6,
        anim: 'move', t: w.time, size: 1.28, tint: 0.2, coat: 5, shadowless: true,
      });
    }
    // Eagle Far-Sight & Hare Wind-Scent rim highlight + Empowered Riposte wingtip shimmer.
    v.farSight = Math.max(rules.wearing === 'eagle' ? 0.68 : 0, clamp(spells.state.farSightPulse / 3));
    if (spells.state.riposte > 0) v.flowGlow = Math.max(v.flowGlow || 0, 1.0);
    feel.view(v);
    duel?.view(v, alpha);
    if (state.back) {
      // The look back: the same view, from the other side of you.
      const s = here().pos, c = v.camera;
      const flip = (a) => [-a[0], a[1], -a[2]];
      v.camera = { ...c, pos: [2 * s[0] - c.pos[0], c.pos[1], 2 * s[2] - c.pos[2]], forward: flip(c.forward), right: flip(c.right), up: flip(c.up) };
    }
  }

  return {
    get hasDuel() { return !!duel; },
    attachDuel,
    frozen: feel.frozen,
    input,
    after,
    prompt,
    view,
    // The other wizard, for the camera (duel.js), or null when there is no fight.
    foe: () => duel?.foe() ?? null,
    debug: {
      get on() { return on; }, set on(v) { on = v; },
      get tells() { return tells; }, set tells(v) { tells = v; },
      w, rules, log, stats: feel.stats, state,
      get duel() { return duel?.debug; },
      info: () => ({
        back: state.back, form: traveller.form,
        wearing: rules.wearing, plain: rules.plain, body: w.beast?.kind || (traveller.form === 'human' ? 'horse' : traveller.form),
        raw: rules.raw?.kind || null, skins: [...rules.skins], standing: rules.standing(),
        met: state.met, eaten: state.eaten, wind: life.wind,
      }),
    },
  };
}
