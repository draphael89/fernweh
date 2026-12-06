// The hunt: a grey box. Nothing here is loaded without ?hunt or the title's Hunt button.
//
// You are what you wear: a person who can be the bird, the horse or whatever they have eaten,
// and is hunted accordingly.
//
// The rules are the very files the bots measured (rules/; the bots in tools/hunt-model use them too);
// this file only joins them to the real game, and gives them hands, eyes and a voice. It wraps the
// traveller and the animals from outside, so the game's own code does not know.
import { skinRules, EATERS, WEARABLE } from './rules/skins.js';
import { createLegs, GAIT } from './legs.js';
import { createFeel } from './feel.js';
import { forwardOf } from '../sim/flight.js';
import { SPECIES } from '../life/species.js';
import { clamp, V } from '../core/math.js';

const BY = { wolf: 'wolves', bear: 'a bear', eagle: 'an eagle', serpent: 'the thing below', eye: 'the eye', follower: 'what follows', aurochs: 'the herd', deer: 'the herd', fire: 'fire', wizard: 'the other wizard' };
const A = (kind) => (kind === 'aurochs' ? 'the aurochs' : /^[aeiou]/.test(kind) ? `an ${kind}` : `a ${kind}`);
// Playable wearable skins (zero-verb raven/flamingo and unwearable follower pruned).
const SKIN_ORDER = ['hare', 'wolf', 'bear', 'eagle', 'deer', 'aurochs'];
const HUNT_HORSE_CAP = 20;
// How close the eye comes to a worn body, and the height it looks at: a small thing must not be lost.
const NEAR = { hare: [0.48, 0.25], wolf: [0.74, 0.6], deer: [0.9, 1.0], bear: [1, 1.0], aurochs: [1.12, 1.2] };

export function createHunt({ seed, land, living, traveller, flight, camera, mystery, effects, juice, audio, ui, calm, createDuel, obstaclesAt }) {
  const { life } = living;
  const feel = createFeel({ seed, effects, juice, audio, life, land, calm });
  const log = [];
  // Off, the hunt does nothing at all: tools/hunt-cost.mjs turns it off and on by turns.
  let on = true;
  const w = {
    seed, life, traveller, flight, mystery, land, weather: living.weather, log, beast: null, rules: null,
    obstacles: [], inDuel: false, lastSwingTick: -1, time: 0, ticks: 0,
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
  const raw = { body: traveller.body, update: traveller.update, pose: traveller.pose, figure: traveller.figure, aim: traveller.aim, seize: traveller.seize, wake: traveller.wake, dive: traveller.dive };
  let shoreSkin = null;
  let duel = null;
  const here = () => traveller.body();
  // What the rules use to take you when nothing in today's game would: the Follower.
  w.seize = (by) => traveller.seize(by);
  w.become = (kind) => {
    const b = here();
    w.beast = createLegs(land, kind, b, traveller.deckAt);
    traveller.form = 'human';
    traveller.landing = traveller.swoop = null;
    traveller.look.yaw = b.heading ?? b.yaw;
    camera.blend(0.35);
    feel.change(here(), kind);
  };
  w.hooves = () => {
    const b = here();
    traveller.walker.place({ x: b.x, z: b.z, y: b.y, heading: b.heading ?? b.yaw, speed: b.speed });
    traveller.form = 'human';
    w.beast = null;
    camera.blend(0.35);
    feel.change(here(), 'horse');
  };
  w.wing = () => {
    const b = here();
    traveller.walker.place({ x: b.x, z: b.z, y: b.y, heading: b.heading ?? b.yaw, speed: b.speed });
    traveller.form = 'human';
    w.beast = null;
    traveller.look.yaw = b.heading ?? b.yaw;
    traveller.takeWing();
    // The push-off draws the horse springing from under the wings. A worn shape is not that
    // horse, so its wings open at once, as they did before the push-off.
    traveller.launch = null;
  };
  traveller.body = () => {
    if (w.beast) return w.beast.body(traveller.look);
    const b = raw.body();
    if (on && b.form === 'bird' && rules?.wearing === 'eagle') {
      return { ...b, wearing: 'eagle', pace: b.tuck > 0.35 ? 'eagle · stoop' : 'eagle' };
    }
    return b;
  };
  traveller.dive = (at) => {
    if (!raw.dive(at)) return false;
    shoreSkin = w.beast?.kind ?? null;
    w.beast = null;
    // Immediately clear duel HUD & rival marker when plunging into the sea.
    duel?.pause?.();
    return true;
  };
  traveller.update = (dt, cmd, opts = {}) => {
    // The game's clock and active obstacles, for anything else that flies in the same air.
    w.now = opts.simTime || 0;
    if (opts.obstacles) w.obstacles = opts.obstacles;
    // The rules make a horse or a worn skin big enough to count as an obstacle, and the game
    // lists every big animal near you, yourself included. You are not in your own way.
    let blockers = opts.blockers;
    if (blockers?.length || w.beast) {
      const me = raw.body();
      const at = w.beast || me;
      blockers = (blockers || []).filter((b) => b.of !== life.player && b.of?.id !== 0);
      // Prevent worn beasts (and person) from clipping inside dead carcasses while staying in eating reach.
      if (w.beast && on) {
        life.near(at.x, at.z, 10, (c) => {
          if (c.alive || c.gone || !(c.meat > 0.05) || c.S.realm !== 'land') return;
          blockers.push({ x: c.x, z: c.z, r: Math.max(0.28, c.S.length * c.size * 0.32), y: c.y, ry: c.S.height * 0.6, what: 'carcass' });
        });
      }
      opts = { ...opts, blockers };
    }
    if (!w.beast) {
      const wasSwimming = traveller.form === 'dolphin';
      // Cap horse speed in Hunt Mode so supersonic gallop cannot trivialize predator chases.
      raw.update(dt, cmd, on ? { ...opts, capSpeed: HUNT_HORSE_CAP } : opts);
      if (on && traveller.form === 'human' && !w.beast && traveller.walker.state.speed > HUNT_HORSE_CAP) {
        traveller.walker.state.speed = HUNT_HORSE_CAP;
      }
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
    w.beast.update(dt, traveller.caught ? { x: 0, y: 0 } : { ...cmd, x: strafe }, L.yaw, opts.blockers || [], { deckAt: traveller.deckAt });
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
  traveller.aim = (dt, opts = {}) => (w.beast ? camera.follow(dt, w.beast.man.pose(1), traveller.look, { ...opts, onDeckId: opts.onDeckId ?? w.beast.onDeck?.id ?? null }) : raw.aim(dt, opts));
  traveller.wake = (spot) => { shoreSkin = null; w.beast = null; raw.wake(spot); };

  // ------------------------------------------------------------ the rules over the world
  // ?hunt-rule=off keeps the hands and takes the hunters' lever away: the judges' control.
  // With another wizard in the sky, the hunter that has no body yet stays away.
  const rules = skinRules(w, { person: true, on: new URLSearchParams(location.search).get('hunt-rule') !== 'off', shapes: !createDuel });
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

  // ?duel=1: the other wizard (duel.js), which is only here when asked for.
  function attachDuel(fn) {
    if (!duel && fn) duel = fn({ w, land, habitat: living.habitat, traveller, flight, feel, ui, say, obstaclesAt }) || null;
    return duel;
  }
  attachDuel(createDuel);

  // What the rules say happened, for the ears, the eyes and the few words.
  function told(type, d) {
    const me = here();
    if (type === 'swing') {
      feel.swing(me);
      if (!w.beast && traveller.form === 'bird' && !w.inDuel) {
        const face = forwardOf(me.yaw, me.pitch);
        feel.playerSwing(me.pos, V.scale(face, me.speed), face);
      } else if (w.beast && (rules.wearing === 'wolf' || rules.wearing === 'bear')) {
        feel.lunge(me);
      }
      return;
    }
    if (type === 'jink') return feel.jink(me);
    if (type === 'roar') return feel.roar(me);
    if (type === 'banish') return say('What followed dissolves on the wind.');
    if (type === 'kill') {
      const prey = life.byId.get(d.id);
      if (prey) feel.hit(prey, me);
      return once(`kill:${d.sp}`, d.sp === 'fish' ? 'A fish, in the claws.' : d.sp === 'follower' ? 'What followed is broken.' : `${A(d.sp).replace(/^./, (c) => c.toUpperCase())} is down.`);
    }
    if (type === 'glance') {
      feel.glance({ x: me.x, y: me.y - 1, z: me.z, sp: d.sp, S: { mass: 60 } });
      return say(`Too slow for ${A(d.sp)}.`);
    }
    if (type === 'meal') return once('meal', 'Hold still and eat.');
    if (type === 'eat') {
      state.eaten++;
      if (!WEARABLE.has(d.kind) && d.kind !== 'fish') once(`food:${d.kind}`, 'Your breath returns.');
      return;
    }
    if (type === 'wear') {
      state.wearAt = w.time;
      state.eyeAt ??= w.time + 75;
      feel.change(me, d.kind);
      const hunted = EATERS[d.kind]?.length > 0;
      return say(hunted
        ? `You wear the ${d.kind}. What eats ${d.kind === 'aurochs' ? 'it' : A(d.kind)} will come.`
        : `You wear the ${d.kind}. The valley yields.`);
    }
    if (type === 'set') return say(`The ${d.kind} skin is yours.`);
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
  // The verbs come from core/input.js, one table for every hand: cmd.hunt = { bite, mouth, wear, plain, back, shed }.
  const NO_VERBS = Object.freeze({ bite: false, mouth: false, wear: false, plain: false, back: false, shed: false });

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
    if (traveller.form === 'dolphin') {
      duel?.pause?.();
      state.back = false;
      camera.looking = false;
      return cmd;
    }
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
    rules.before(dt, cmd, me);
    state.cmd = cmd;
    return cmd;
  }

  function after(dt, obstacles = null) {
    if (!on) return;
    if (traveller.form === 'dolphin') {
      duel?.pause?.();
      return;
    }
    w.time += dt;
    w.ticks++;
    const me = here();
    if (!traveller.caught) rules.after(dt, state.cmd, me);
    duel?.after(dt, obstacles);
    if (rules.meal && state.cmd.eat) feel.chew(dt, life.byId.get(rules.meal.id));
    state.cmd = { ...state.cmd, strike: false };
    feel.update(dt, me);
    // Core 4 sensory cues: Wolf wind-scent trails and Eagle far prey glints.
    if (!traveller.caught && tells) {
      if (rules.wearing === 'wolf' && w.beast) feel.scent(dt, me);
      else if (rules.wearing === 'eagle' && !w.beast && traveller.form === 'bird') feel.eagleSense(dt, me);
    }
    // Today's wolves howl in the dark and over a kill, not as they set out after you. They must.
    if (w.ticks % 30 === 0) for (const g of life.groups) if (g.sp === 'wolf' && g.hunt?.id === 0 && !packs.has(g.hunt)) { packs.add(g.hunt); if (tells) feel.called('wolf', me, g); }
    // What follows has no body yet: eerie dark shadow-wisps where it walks, and a low dread resonance.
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
    if (!on || traveller.caught || traveller.form === 'dolphin') return null;
    const onFoot = traveller.form === 'human';
    if (onFoot && rules.nearestBody(me, 3.4)) return rules.raw ? 'Not until the first skin is yours' : 'Hold G — eat';
    if (rules.raw && rules.wearing === rules.raw.kind) return 'Not yet yours — outlast what comes, or F to leave it and fly';
    if (rules.wearing && w.time - state.wearAt < 20) {
      if (rules.wearing === 'hare') return 'Q / E — dash-jink  ·  C — crouch & hide  ·  F — throw off and fly';
      if (rules.wearing === 'wolf') return 'G — lunge & bite  ·  X — fold away  ·  F — throw off and fly';
      if (rules.wearing === 'bear') return 'G — maul  ·  R — rear & roar  ·  X — fold away  ·  F — throw off and fly';
      if (rules.wearing === 'eagle') return 'Shift — fast stoop  ·  G — strike  ·  F — set down';
      return 'X — fold it away  ·  F — throw it off and fly';
    }
    if (onFoot && [...rules.skins.values()].includes('set')) return 'Z — wear another  ·  X — go plain';
    return null;
  }

  // What is drawn in your place.
  function view(v, alpha) {
    if (!on) return;
    if (traveller.form === 'dolphin') {
      duel?.pause?.();
      v.rival = null;
      return;
    }
    if (w.beast) {
      const p = w.beast.man.pose(alpha);
      if (camera.mode !== 'eyes') {
        if (w.beast.kind === 'person') {
          const eating = !!state.cmd.eat;
          const crouching = eating || w.beast.crouch;
          // Kneeling/crouched posture over a carcass instead of standing book-read pose.
          v.wanderer = {
            x: p.x, y: eating ? p.y - 0.38 : w.beast.crouch ? p.y - 0.22 : p.y, z: p.z,
            heading: p.heading, speed: p.speed, phase: p.phase, lean: eating ? 0.35 : p.lean,
            anim: eating ? 'crouch' : (w.beast.crouch && p.speed < 0.4 ? 'crouch' : p.anim),
            crouch: crouching, t: p.t, wind: [life.wind[0] * 3, life.wind[1] * 3], appear: 1,
          };
        } else {
          const airborne = !w.beast.onGround && !w.beast.man.state.swimming;
          const anim = state.cmd.eat ? 'eat'
            : w.beast.attacking ? 'attack'
            : w.beast.rearing ? 'rear'
            : airborne ? 'jump'
            : (w.beast.crouch && p.speed < 0.5 && w.beast.kind === 'hare') ? 'rest'
            : w.beast.crouch ? 'stalk'
            : p.speed > 0.4 ? 'move' : 'idle';
          const spSpeed = airborne ? Math.max(p.speed, (SPECIES[w.beast.kind]?.run || 12) * 0.85) : p.speed;
          v.creatures = v.creatures.concat({
            id: 1e9, sp: w.beast.kind, x: p.x, y: p.y, z: p.z,
            grounded: w.beast.onGround, heading: p.heading,
            pitch: airborne ? clamp(w.beast.vy * 0.055, -0.35, 0.42) : 0,
            speed: spSpeed, phase: p.phase, anim, t: p.t, size: 1, tint: 0.5, coat: 0,
          });
        }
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
    } else if (traveller.form === 'bird') {
      if (rules.striking > 0) v.playerSwing = Math.max(v.playerSwing || 0, clamp(rules.striking / 0.4));
      // Distinct golden-brown raptor silhouette when wearing the Eagle in flight.
      if (rules.wearing === 'eagle' && camera.mode !== 'eyes') {
        const fp = flight.pose(alpha), fs = flight.state;
        const eagleAnim = (fs.tuck > 0.35 || rules.striking > 0 || (v.playerSwing || 0) > 0) ? 'attack'
          : fs.flapEffort > 0.25 ? 'move' : 'idle';
        v.creatures = v.creatures.concat({
          id: 1e9, sp: 'eagle', x: fp.pos[0], y: fp.pos[1], z: fp.pos[2],
          grounded: false, heading: fp.yaw, pitch: clamp(fp.pitch, -1.0, 0.6),
          speed: eagleAnim === 'move' ? 14 : fs.speed, phase: fp.flapPhase,
          anim: eagleAnim, t: w.time, size: 1.55, tint: 0.5, coat: 2,
        });
        v.hideBird = true;
      }
    }
    feel.view(v);
    duel?.view(v, alpha);
    if (state.back) {
      // The look back: the same view, from the other side of you, clamped cleanly above terrain.
      const s = here().pos, c = v.camera;
      const flip = (a) => [-a[0], a[1], -a[2]];
      const px = 2 * s[0] - c.pos[0], pz = 2 * s[2] - c.pos[2];
      const floor = Math.max(land.surfaceAt(px, pz), land.surfaceAt((px + s[0]) * 0.5, (pz + s[2]) * 0.5)) + 3.5;
      const pos = [px, Math.max(c.pos[1], floor), pz];
      let forward = flip(c.forward), right = flip(c.right), up = flip(c.up);
      if (pos[1] > c.pos[1] + 0.05) {
        forward = V.norm(V.sub([s[0], s[1] + 0.5, s[2]], pos));
        right = V.norm(V.cross(forward, [0, 1, 0]));
        up = V.cross(right, forward);
      }
      v.camera = { ...c, pos, forward, right, up };
    }
  }

  // Structured summary for the Field Journal (skins collected, raw/set status, duel record).
  function summary() {
    const duelSummary = duel ? duel.summary() : null;
    return {
      on,
      wearing: rules.wearing,
      raw: rules.raw?.kind || null,
      set: rules.holding(),
      skins: SKIN_ORDER.map((kind) => ({ kind, status: rules.skins.get(kind) || 'locked', wearing: rules.wearing === kind })),
      eaten: { ...rules.eaten },
      standing: rules.standing(),
      wins: duelSummary ? duelSummary.wins : 0,
      losses: duelSummary ? duelSummary.losses : 0,
      duel: duelSummary,
    };
  }

  return {
    frozen: feel.frozen,
    input,
    after,
    update: after,
    prompt,
    view,
    summary,
    attachDuel,
    rematch: () => duel?.rematch?.() ?? false,
    wearing: () => (on && traveller.form !== 'dolphin' ? rules.wearing : null),
    get stamina() { return w.beast ? w.beast.breath : 1; },
    get winded() { return w.beast ? w.beast.winded : false; },
    get pace() {
      if (!on || traveller.form === 'dolphin') return null;
      if (w.beast) return w.beast.pace;
      if (traveller.form === 'bird' && rules.wearing === 'eagle') return flight.state.tuck > 0.35 ? 'eagle · stoop' : 'eagle';
      return null;
    },
    hud: () => (on && duel ? duel.hud() : null),
    // The other wizard, for the camera (duel.js), or null when there is no fight.
    foe: () => duel?.foe() ?? null,
    debug: {
      get on() { return on; }, set on(v) { on = v; },
      get tells() { return tells; }, set tells(v) { tells = v; },
      w, rules, log, stats: feel.stats, state, get duel() { return duel?.debug; }, summary,
      info: () => ({
        back: state.back, form: traveller.form,
        wearing: rules.wearing, plain: rules.plain, body: w.beast?.kind || (traveller.form === 'human' ? 'horse' : traveller.form),
        raw: rules.raw?.kind || null, skins: [...rules.skins], standing: rules.standing(),
        met: state.met, eaten: state.eaten, wind: life.wind,
      }),
    },
  };
}
