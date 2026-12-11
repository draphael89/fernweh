// Track 2, combat (docs/unbound.md, docs/unbound/combat.md): who fights, how they hit, and what
// the player sees of it.
//
//   tune.js        every number of a fight
//   kit.js         what each of the three bodies does: attack, heavy, special, and what carries between them
//   bolts.js       things in flight: a bolt, an orb, a feather
//   foes.js        the wolves, bears and eagles of the living world, as they fight
//   rivals.js      wizards who are not the player, on the player's own body code and moves
//   rival-view.js  how those are drawn
//   director.js    a fight worth having near by, harder each time, with calm between
//   hud.js         health, the foe, the run of hits, and the marks over the world
//
// The left button attacks, G is the heavy move and Y the special one; what each is depends on
// the body (kit.js). Changing body mid-fight is part of it: the first blow after a change is
// half as hard again, a body in the air takes more, and the run of hits is kept across bodies.
import { forwardOf } from '../../sim/flight.js';
import { ATTACKS, FOES, FLOW, RIVAL, DIRECTOR } from './tune.js';
import { createBolts } from './bolts.js';
import { createKit } from './kit.js';
import { createFoes } from './foes.js';
import { createRivals } from './rivals.js';
import { createRivalView } from './rival-view.js';
import { createDirector } from './director.js';
import { createCombatHud } from './hud.js';

export { ATTACKS, FOES };

/** @param {any} S the shared services */
export function create(S) {
  const { keys, player, combat, fx, bus, life } = S;
  keys.bind('attack', { codes: ['Mouse0'], owner: 'combat', says: 'Attack (hold: charge)' });
  keys.bind('heavy', { codes: ['KeyG'], owner: 'combat', says: 'Heavy move' });
  keys.bind('special', { codes: ['KeyY'], owner: 'combat', says: 'Special (wizard: hold to ward)', hold: true });

  // The player as one who fights: the same thing a rival is, with the player's own body under it.
  const me = player.combatant;
  const actor = {
    c: me, player: true, power: 1, hue: fx.HUES.arc, who: { except: me, where: (c) => c.team !== 'player' },
    get form() { return player.form; },
    feet: () => player.feet(),
    middle: () => player.middle(),
    facing: () => player.facing(),
    nose: () => { const b = player.body(), yaw = b.yaw ?? b.heading ?? 0, pitch = b.pitch ?? 0; return { pos: b.pos, dir: forwardOf(yaw, pitch), yaw, pitch, speed: b.speed ?? 0 }; },
    aim: (far) => player.aim(far),
    clear: () => player.clear(),
    grounded: () => (player.form === 'wizard' ? !!player.legs?.man.state.onGround : player.form === 'horse'),
    speed: () => player.body().speed ?? 0,
    push: (vx, vy, vz) => player.push(vx, vy, vz),
    sinceShift: () => player.sinceShift,
    shifts: () => player.shifts,
    staggered: () => player.staggered,
    alive: () => player.alive,
  };
  const bolts = createBolts(S);
  const kit = createKit(S, bolts, actor);
  const foes = createFoes(S);
  const rivals = createRivals(S, bolts);
  const rivalView = createRivalView(S);
  const director = createDirector(S, { foes, rivals, rivalView });
  const view = createCombatHud(S, { kit, foes, rivals, director });
  bus.on('fallen', () => { kit.reset(); bolts.clear(); });

  return {
    name: 'combat',
    input(cmd, dt) {
      const tap = { attack: keys.tapped('attack'), heavy: keys.tapped('heavy'), special: keys.tapped('special') };
      const held = { attack: keys.held('attack'), heavy: keys.held('heavy'), special: keys.held('special') };
      return kit.step(dt, { cmd, tap, held });
    },
    step(dt) {
      foes.drive(dt);
      rivals.step(dt);
      bolts.step(dt);
      director.step(dt);
      if (player.alive && player.sinceHurt > FLOW.mend.after) player.heal(FLOW.mend.rate * dt);
    },
    // The eye is never locked to anything. On the ground it is told of the foe that is about to
    // strike, and leans a little that way if it is near (src/sim/camera.js follow(), `focus`).
    aim(opts) {
      if (opts.focus || player.form === 'bird' || player.form === 'dolphin') return;
      const f = player.feet();
      let best = null, least = 14;
      for (const foe of foes.list()) {
        if (foe.sp === 'eagle') continue;
        const gap = foe.far - (foe.phase === 'windup' || foe.phase === 'leap' || foe.phase === 'rush' ? 6 : 0);
        if (gap < least) { least = gap; best = foe.c; }
      }
      for (const r of rivals.list) {
        if (!r.c.alive) continue;
        const gap = Math.hypot(r.c.x - f[0], r.c.z - f[2]) * 0.5 - (r.mode === 'tell' ? 6 : 0);
        if (gap < least) { least = gap; best = r.c; }
      }
      if (best) opts.focus = { x: best.x, y: best.y, z: best.z };
    },
    after() { view.after(); },
    view(picture, alpha) {
      rivals.view(picture, alpha);
      view.view(picture);
    },
    renderers: { solids: [rivalView.solid] },
    check: {
      ATTACKS, FOES, FLOW, RIVAL, DIRECTOR,
      get foes() { return foes.list().map((f) => ({ id: f.id, sp: f.sp, phase: f.phase, move: f.move, t: f.t, lands: f.lands, far: f.far, alpha: f.alpha, x: f.c.x, y: f.c.y, z: f.c.z, hp: combat.of(f.c)?.hp ?? 0 })); },
      get swings() { return kit.swings; },
      get last() { return kit.last; },
      get kit() { const s = kit.state; return { combo: s.combo.n, chain: kit.chain, charge: s.charge ? s.charge.t : null, ward: { on: s.ward.on, energy: s.ward.energy }, bomb: !!s.bomb, rush: !!s.rush, slam: s.slam, cooling: kit.cooling() }; },
      get bolts() { return bolts.flying.map((b) => ({ kind: b.kind, pos: b.pos, turned: b.turned, mine: b.by === me })); },
      get rivals() { return rivals.list.map((r) => ({ name: r.name, form: r.form, mode: r.mode, cast: r.cast, hp: r.c.hp, maxHp: r.c.maxHp, alive: r.c.alive, x: r.c.x, y: r.c.y, z: r.c.z, ward: r.kit.state.ward.on, swings: r.kit.swings, last: r.kit.last, lands: r.lands })); },
      get hud() { return view.shown; },
      get rivalsReady() { return rivalView.ready; },
      director: director.check,
      /** A rival wizard at a place, for a check. @param {number} x @param {number} z @param {object} [how] */
      rival: (x, z, how) => { rivalView.warm(); const r = rivals.spawn(x, z, how); return r ? r.c.id : null; },
      /** An animal of the living world sent for the player, as the director sends them. @param {number} id */
      send: (id) => { const c = life.byId.get(id); if (c) { combat.adopt(c); foes.send(c); } return !!c; },
      clear() { director.check.end(); rivals.clear(); bolts.clear(); },
    },
    dispose() { view.dispose(); },
  };
}
