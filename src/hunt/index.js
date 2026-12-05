// ?hunt: a grey box. Nothing here is loaded without the parameter.
//
// ?hunt=a  You are what you wear: a person who can be the bird, the horse or whatever they
//          have eaten, and is hunted accordingly.
// ?hunt=b  The table: two bodies; a body calls, and the meal is yours once it has settled.
//
// The rules are the very files the bots measured (rules/; the bots in tools/hunt-model use them too);
// this file only joins them to the real game, and gives them hands, eyes and a voice. It wraps the
// traveller and the animals from outside, so the game's own code does not know.
import { skinRules, EATING } from './rules/skins.js';
import { tableRules } from './rules/table.js';
import { createLegs, GAIT } from './legs.js';
import { createFeel } from './feel.js';
import { clamp, V } from '../core/math.js';

const BY = { wolf: 'wolves', bear: 'a bear', eagle: 'an eagle', serpent: 'the thing below', eye: 'the eye', follower: 'what follows', gleaner: 'the pale walker', aurochs: 'the herd', deer: 'the herd', fire: 'fire', wizard: 'the other wizard' };
const A = (kind) => (kind === 'aurochs' ? 'the aurochs' : /^[aeiou]/.test(kind) ? `an ${kind}` : `a ${kind}`);
const SKIN_ORDER = ['hare', 'deer', 'wolf', 'bear', 'aurochs', 'flamingo', 'eagle', 'raven'];
// How close the eye comes to a worn body, and the height it looks at: a small thing must not be lost.
const NEAR = { hare: [0.48, 0.25], wolf: [0.74, 0.6], deer: [0.9, 1.0], bear: [1, 1.0], aurochs: [1.12, 1.2] };

export function createHunt(variant, { seed, land, living, traveller, flight, camera, mystery, effects, juice, audio, ui, calm, createDuel }) {
  const R2 = variant === 'b';
  const { life } = living;
  const feel = createFeel({ seed, effects, juice, audio, life, land, calm });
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
  const state = { gifts: new Set(), eaten: 0, eyeAt: null, met: false, wearAt: -99, reach: -99, voiceAt: -99, said: new Set(), death: null, back: false, jinkAt: -9, cmd: {} };
  // Packs already heard setting out after you.
  const packs = new WeakSet();
  // The judges can take every tell away (G5's control): words, and the shapes of what has no body.
  let tells = true;
  const say = (text) => tells && ui.toast(text);
  const once = (key, text) => { if (!state.said.has(key)) { state.said.add(key); say(text); } };

  // ------------------------------------------------------------ the bodies
  const raw = { body: traveller.body, update: traveller.update, pose: traveller.pose, figure: traveller.figure, aim: traveller.aim, seize: traveller.seize, wake: traveller.wake, dive: traveller.dive };
  let shoreSkin = null;
  const here = () => traveller.body();
  // What the rules use to take you when nothing in today's game would: the Follower and the Gleaner.
  w.seize = (by) => traveller.seize(by);
  w.become = (kind) => {
    const b = here();
    w.beast = createLegs(land, kind, b);
    traveller.form = 'human';
    traveller.landing = traveller.swoop = null;
    traveller.look.yaw = b.heading ?? b.yaw;
    camera.blend(0.35);
    feel.change(here(), kind);
  };
  w.hooves = () => {
    const b = here();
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
    const free = opts.locked || cmd.lookX || cmd.analogSteer;
    const strafe = free ? cmd.x : 0;
    L.yaw += look[0] * 0.0024 + (cmd.lookX || 0) * dt * 2.6 + (free ? 0 : cmd.x * dt * 2.2);
    L.pitch = clamp(L.pitch - look[1] * 0.002 - (cmd.lookY || 0) * dt * 1.8, -1.2, 1.05);
    w.beast.update(dt, traveller.caught ? { x: 0, y: 0 } : { ...cmd, x: strafe }, L.yaw, opts.blockers || []);
    const quick = clamp((w.beast.speed - 3) / 9);
    if (Math.abs(look[0]) + Math.abs(look[1]) < 0.5 && !cmd.lookX && quick > 0) L.yaw += Math.atan2(Math.sin(w.beast.heading - L.yaw), Math.cos(w.beast.heading - L.yaw)) * Math.min(1, dt * 1.4 * quick);
    for (const [name, data] of w.beast.man.drain()) if (name === 'step' || name === 'jump' || name === 'land' || name === 'splash') audio.event(name, data || {});
    const s = w.beast.man.state;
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
  traveller.wake = (spot) => { shoreSkin = null; w.beast = null; raw.wake(spot); };

  // ------------------------------------------------------------ the rules over the world
  // ?hunt-rule=off keeps the hands and takes the hunters' lever away: the judges' control.
  // With another wizard in the sky, the two hunters that have no body yet stay away.
  const rules = (R2 ? tableRules : skinRules)(w, { person: true, on: new URLSearchParams(location.search).get('hunt-rule') !== 'off', shapes: !createDuel });
  const setPlayer = life.setPlayer.bind(life);
  life.setPlayer = (b) => {
    setPlayer(b);
    if (b && life.player && on) rules.row?.(life.player, b);
  };
  traveller.seize = (by) => {
    if (traveller.caught) return false;
    let e = null;
    for (let i = life.events.length - 1; i >= 0 && life.time - life.events[i].t < 0.3; i--) {
      const v = life.events[i];
      if (v.type === 'caught' && v.who[1] === 0) { e = v; break; }
    }
    // The deer's sidestep gets out from under anything with a body.
    if (R2 && w.time - state.jinkAt < 0.7 && by !== 'eye' && by !== 'gleaner') return false;
    // Nothing worn turns the other wizard's last blow.
    if (by !== 'wizard' && rules.refuse?.(by, e)) return false;
    const smelt = rules.wearing;
    const ok = raw.seize(by);
    if (ok) {
      w.beast?.man.hold('hurt', 2.6);
      rules.caught?.(by);
      w.note('caught', { by });
      state.death = `${(BY[by] || 'Something').replace(/^./, (c) => c.toUpperCase())} had you.${smelt ? ` You smelled of ${smelt}.` : ''}`;
    }
    return ok;
  };

  // ?duel=1: the other wizard (duel.js), which is only here when asked for.
  const duel = createDuel?.({ w, land, traveller, flight, feel, ui, say });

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
      if (R2) {
        state.eyeAt ??= w.time + 75;
        const gift = { deer: 'The deer is yours: on hooves, Q and E throw you sideways.', hare: 'The hare is yours: crouch still, and they lose you.' }[d.kind];
        if (gift && !state.gifts.has(d.kind)) {
          state.gifts.add(d.kind);
          log.push({ t: w.time, type: 'gift', kind: d.kind });
          say(gift);
        } else say(`The ${d.kind} is yours.`);
      }
      return;
    }
    if (type === 'wear') {
      state.wearAt = w.time;
      state.eyeAt ??= w.time + 75;
      feel.change(me, d.kind);
      return say(`You wear the ${d.kind}. What eats ${d.kind === 'aurochs' ? 'it' : A(d.kind)} will come.`);
    }
    if (type === 'set') return say(`The ${d.kind} skin is yours.`);
    if (type === 'lost') return say(d.why === 'thrown' ? `You leave the ${d.kind} behind.` : d.why === 'washed' ? `The water takes the ${d.kind} from you.` : `The ${d.kind} is gone.`);
    if (type === 'torn') {
      feel.torn(me, d.kind);
      return say(`${(BY[d.by] || 'Something').replace(/^./, (c) => c.toUpperCase())} tore the ${d.kind} from you.`);
    }
    if (type === 'brought' || type === 'called') {
      // The call comes from where the nearest of them is.
      let from = null, best = 1e9;
      for (const g of life.groups) {
        const k = Math.hypot(g.x - me.x, g.z - me.z);
        if (g.sp === d.sp && g.alive && k < best) { best = k; from = g; }
      }
      if (from) feel.called(d.sp, me, from);
      if (d.you || type === 'called') once(`called:${d.sp}`, d.sp === 'eagle' ? 'Something high has turned.' : `A ${d.sp} calls, ${d.d > 250 ? 'a long way off' : 'not far off'}.`);
      return;
    }
    if (type === 'follow') return say('Behind you, something is walking where you walked.');
    if (type === 'gleaner') return say('Something pale is walking up the wind.');
    if (type === 'cannot') return once('cannot', 'You cannot leave the ground yet.');
  }

  // ------------------------------------------------------------ the hands
  // The verbs come from core/input.js, one table for every hand: cmd.hunt = { bite, mouth, wear, plain, back, shed }.
  const NO_VERBS = Object.freeze({ bite: false, mouth: false, wear: false, plain: false, back: false, shed: false });

  const nextSkin = () => {
    const list = ['person', 'horse', ...SKIN_ORDER.filter((k) => rules.skins?.get(k) === 'set')];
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
    else if (h.bite && (flying || (w.beast && rules.wearing) || R2)) cmd.strike = true;
    // Throwing off is what F does.
    if (h.shed) cmd.transform = true;
    if (!R2) {
      if (h.wear) cmd.change = nextSkin();
      if (h.plain) {
        if (onFoot && !w.beast) { w.become('person'); rules.plain = 'person'; }
        else cmd.change = 'person';
      }
      if (cmd.change === 'horse' && !onFoot) cmd.change = null;
      if (cmd.change && flying) cmd.change = null;
    }
    // R2's gifts are verbs on the horse.
    if (R2 && onFoot) {
      if (state.gifts.has('deer') && (cmd.rollLeft || cmd.rollRight) && w.time - state.jinkAt > 1.3) {
        state.jinkAt = w.time;
        const a = traveller.walker.state.heading + (cmd.rollLeft ? -Math.PI / 2 : Math.PI / 2);
        traveller.walker.state.x += Math.sin(a) * 2.5;
        traveller.walker.state.z -= Math.cos(a) * 2.5;
        feel.change(me, 'deer');
      }
      if (state.gifts.has('hare') && cmd.crouch && me.speed < 0.4 && life.player) life.player.hidden = life.time + 1;
    }
    // In box B arriving is the strike (the rules as measured), but the hand must still be answered:
    // a press reaches for 0.4 s, as a swing does in box A.
    if (R2 && h.bite && flying && !(w.time < state.reach)) { state.reach = w.time + 0.4; feel.swing(me); }
    if (R2 && flying && w.time < state.reach) cmd.strike = true;
    state.back = h.back;
    if (w.beast) {
      // A skin's breath runs out like anything else's.
      cmd.run = cmd.run && !w.beast.winded;
    }
    // A seat that is not the hands' flies you from here on.
    if (duel) cmd = duel.input(cmd, dt);
    rules.before?.(dt, cmd, me);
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
    if (rules.meal && state.cmd.eat) feel.chew(dt, life.byId.get(rules.meal.id));
    state.cmd = { ...state.cmd, strike: false };
    feel.update(dt, me);
    // Today's wolves howl in the dark and over a kill, not as they set out after you. They must.
    if (w.ticks % 30 === 0) for (const g of life.groups) if (g.sp === 'wolf' && g.hunt?.id === 0 && !packs.has(g.hunt)) { packs.add(g.hunt); if (tells) feel.called('wolf', me, g); }
    if (tells && rules.follow?.at) feel.shade(dt, rules.follow.at[0], rules.follow.at[2], false);
    if (tells && rules.gleaner) feel.shade(dt, rules.gleaner.x, rules.gleaner.z, true);
    // And a voice, so what comes from behind can still be heard coming.
    const shape = rules.gleaner ? ['gleaner', rules.gleaner] : rules.follow?.at ? ['follower', { x: rules.follow.at[0], z: rules.follow.at[2] }] : null;
    if (tells && shape && w.time > state.voiceAt + 2.4 && Math.hypot(shape[1].x - me.x, shape[1].z - me.z) < 150) {
      state.voiceAt = w.time;
      feel.called(shape[0], me, shape[1]);
    }
    // One thing that cannot be beaten: the eye is brought near, once, after the first change.
    if (state.eyeAt && !state.met && w.time > state.eyeAt && mystery.phase === 'quiet' && !traveller.caught) {
      state.met = true;
      mystery.begin(me);
    }
    if (state.death && !traveller.caught) { say(state.death); state.death = null; }
  }

  // A short line where it is needed, and nothing else.
  function prompt(me, touch = false) {
    if (!on || traveller.caught) return null;
    const onFoot = traveller.form === 'human';
    if (onFoot && rules.nearestBody(me, 3.4)) {
      if (touch) return !R2 && rules.raw ? 'Not until the first skin is yours' : null;
      return R2 ? 'Hold G — eat' : rules.raw ? 'Not until the first skin is yours' : 'Hold G — eat';
    }
    if (R2) return null;
    if (rules.raw && rules.wearing === rules.raw.kind) {
      return touch ? 'Outlast what comes, or Throw off to fly' : 'Not yet yours — outlast what comes, or F to leave it and fly';
    }
    if (rules.wearing && w.time - state.wearAt < 20) {
      return touch ? 'Go plain to fold away · Throw off to fly' : 'X — fold it away  ·  F — throw it off and fly';
    }
    if (onFoot && rules.skins && [...rules.skins.values()].includes('set')) {
      return touch ? null : 'Z — wear another  ·  X — go plain';
    }
    return null;
  }

  function touchState(me) {
    if (!on || traveller.caught) return null;
    const flying = !w.beast && traveller.form !== 'human';
    const onFoot = !flying && traveller.form === 'human';
    const body = onFoot ? rules.nearestBody(me, 3.4) : null;
    let mealProgress = 0;
    if (rules.meal && body && rules.meal.id === body.id) {
      mealProgress = R2 ? clamp((rules.held?.amount || 0) / 1.5) : clamp(rules.meal.t / (EATING[body.sp] ?? 6));
    }
    const setSkins = !R2 && rules.skins ? [...rules.skins.entries()].filter(([, v]) => v === 'set').map(([k]) => k) : [];
    const wearing = rules.wearing || null;
    const canStrike = flying || (!!w.beast && !!wearing) || R2 || !!duel;
    const canJink = onFoot && ((!!w.beast && (wearing === 'hare' || wearing === 'deer')) || (R2 && state.gifts.has('deer')));
    const skinLabel = wearing || (w.beast?.kind === 'person' ? 'plain' : 'horse');
    return {
      variant, R2, flying, onFoot, wearing, raw: !!rules.raw,
      canStrike, canJink,
      canEat: !!(body && (!rules.raw || R2)),
      mealSpecies: body?.sp || null,
      mealProgress,
      hasSkins: !R2 && onFoot && (setSkins.length > 0 || !!wearing || !!w.beast),
      canPlain: !R2 && onFoot && (!!wearing || !w.beast),
      skinLabel,
      back: state.back,
      duel: !!duel,
    };
  }

  // What is drawn in your place.
  function view(v, alpha) {
    if (!on) return;
    if (w.beast) {
      const p = w.beast.man.pose(alpha);
      if (camera.mode !== 'eyes') {
        if (w.beast.kind === 'person') v.wanderer = { x: p.x, y: p.y, z: p.z, heading: p.heading, speed: p.speed, phase: p.phase, lean: p.lean, anim: state.cmd.eat ? 'read' : p.anim, t: p.t, wind: [life.wind[0] * 3, life.wind[1] * 3], appear: 1 };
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
    variant,
    frozen: feel.frozen,
    input,
    after,
    prompt,
    touchState,
    view,
    debug: {
      get on() { return on; }, set on(v) { on = v; },
      get tells() { return tells; }, set tells(v) { tells = v; },
      w, rules, log, stats: feel.stats, state, duel: duel?.debug,
      info: () => ({
        back: state.back, form: traveller.form,
        wearing: rules.wearing, plain: rules.plain, body: w.beast?.kind || (traveller.form === 'human' ? 'horse' : traveller.form),
        raw: rules.raw?.kind || null, skins: rules.skins ? [...rules.skins] : rules.holding(), standing: rules.standing(),
        met: state.met, eaten: state.eaten, held: rules.held || null, wind: life.wind,
      }),
    },
  };
}
