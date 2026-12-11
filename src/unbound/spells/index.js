// Track 1, spells (docs/unbound.md, docs/unbound/spells.md): the god powers.
//
// Smite, on 4, strikes the point the eye looks at: a warning ring closes on the ground there
// for a moment, then the blow lands through services.blast(), which digs the crater (if the
// ground may be cut), kills and throws what is there, fells the trees, blackens and lights the
// ground, and is seen and heard.
//
// The cataclysms, on 5 and up, each tear the land apart in their own way, hundreds of metres
// across. Each is cast at the ground the eye looks at, from any body, on the ground or on the
// wing; each warns, then does everything at once, and leaves its own mark in the land for good
// (one edit, one slot: src/world/edits.js kinds 5 to 9). One is cast at a time: the next waits
// until the land has all of the last. Each has a file of its own here (starfall.js, ...), built
// from the same parts: an act (acts.js), the things in the air (air.js, drawn by view.js), and
// the spell bar (bar.js) that says what the player holds.
import { V } from '../../core/math.js';
import { CataclysmView } from './view.js';
import { createAir } from './air.js';
import { createBar } from './bar.js';
import { STARFALL, starfall } from './starfall.js';
import { SUNDER, sunder } from './sunder.js';
import { MAW, maw } from './maw.js';
import { PYRE, pyre } from './pyre.js';

export const SMITE = {
  warn: 0.55,         // seconds between the ring appearing and the blow: the warning
  cool: 1.1,          // seconds between casts
  radius: 36,         // how far the blow hurts, m
  damage: 150,        // at its middle
  fling: 30,          // m/s
  crater: { r: 26, deep: 15, rim: 3.2 },
};

// The cataclysms in the order of their keys: each one's numbers, and the function that begins it.
const CATACLYSMS = [{ N: STARFALL, begin: starfall }, { N: SUNDER, begin: sunder }, { N: MAW, begin: maw }, { N: PYRE, begin: pyre }];
export const SPELLS = Object.fromEntries(CATACLYSMS.map((c) => [c.N.id, c.N]));

/** @param {any} S the shared services */
export function create(S) {
  const { keys, player, terrain, blast, fx, audio } = S;
  keys.bind('smite', { codes: ['Digit4'], owner: 'spells', says: 'Smite the ground you look at' });
  for (const { N } of CATACLYSMS) keys.bind(N.id, { codes: [N.key], owner: 'spells', says: N.says });

  /** @type {{ at: number[], t: number, plan: any, kind: string } | null} */
  let pending = null;
  let ready = 0, casts = 0, last = null;

  function cast() {
    const met = terrain.look();
    if (!met.at) { S.say('There is nothing there to strike'); return; }
    const at = [met.at[0], met.y, met.at[1]];
    // The ground is weighed now, while the blow is on its way, and not in the frame it lands.
    const plan = met.kind === 'land' ? terrain.planCrater({ at: met.at, ...SMITE.crater }) : { ok: false, why: null };
    pending = { at, t: 0, plan, kind: met.kind };
    ready = SMITE.cool;
    casts++;
    const up = V.add(at, [0, 0.4, 0]);
    fx.ring(up, { from: SMITE.radius, to: 1.5, life: SMITE.warn, width: 1.3, colour: fx.HUES.gold, power: 2.2 });
    fx.ring(up, { from: SMITE.radius * 0.5, to: SMITE.radius * 0.52, life: SMITE.warn, width: 0.5, colour: fx.HUES.ember, power: 1.4 });
    fx.light(V.add(at, [0, 7, 0]), { colour: fx.HUES.gold, power: 26, reach: 110, life: SMITE.warn + 0.05, rise: SMITE.warn });
    audio.charge();
    S.bus.emit('cast', { spell: 'smite', at, lands: S.time.now + SMITE.warn });
  }

  function land() {
    const { at, plan, kind } = /** @type {NonNullable<typeof pending>} */ (pending);
    pending = null;
    // The bolt itself: a column of light from the sky to the ground.
    for (let i = 0; i < 26; i++) {
      fx.particles('spark', 6, [at[0], at[1] + i * 8, at[2]], { spread: 3, up: 0, size: 0.55, vary: 0.8, life: 0.32, colour: fx.HUES.white, glow: 4.5, drag: 3, fall: 0, radius: 1.2 });
    }
    audio.cast({ heavy: true });
    const cut = plan.ok;
    const told = blast({
      at, radius: SMITE.radius, damage: SMITE.damage, fling: SMITE.fling, by: player.combatant, kind: 'spell',
      crater: kind === 'land' ? plan : null,
      // Ground that may not be cut is not felled, burnt or blackened either: only what stands on it is struck.
      fell: cut, scorch: cut, fire: cut,
    });
    // What was cut is what the blast says was cut: a cut weighed before the land changed is
    // weighed again as it is dug (services/terrain.js), and may be refused then.
    const dug = told.crater ? !!told.crater.ok : false, why = told.crater?.why ?? plan.why ?? null;
    if (kind === 'land' && !dug && why) S.say(why);
    last = { at, kind, cut: dug, why, hits: told.hits.length, killed: told.killed, felled: told.felled, cast: told.crater?.cast ?? null };
  }

  // ---- the cataclysms
  const air = createAir();
  /** @type {any} what the veil draws this frame */
  let scene = null;
  const veil = new CataclysmView(S.game.gl, () => scene);
  /** @type {any} the cataclysm that is still happening to the land */
  let act = null;
  let acts = 0;
  /** @type {any} */
  let lastAct = null;
  /** @type {Record<string, number>} seconds until each may be cast again */
  const cool = Object.fromEntries(CATACLYSMS.map((c) => [c.N.id, 0]));
  const bar = createBar(S.hud, [{ id: 'smite', key: '4', name: 'Smite' }, ...CATACLYSMS.map(({ N }) => ({ id: N.id, key: N.key.replace('Digit', ''), name: N.name }))]);
  const told = (a) => ({ spell: a.spell, at: a.at, t: a.t, lands: a.lands, cut: a.cut, why: a.why, hits: a.hits, killed: a.killed, felled: a.felled, changes: a.changes, changedAt: a.changedAt, landLeft: a.landLeft, share: a.share, cast: a.cast?.id ?? null });

  function begin({ N, begin: make }) {
    if (act) { S.say('The land is still breaking'); return; }
    if (cool[N.id] > 0) { S.say(`${N.name} is still gathering`, 2); return; }
    const met = terrain.look();
    if (!met.at) { S.say('There is nothing there to strike'); return; }
    let at = [met.at[0], met.y, met.at[1]];
    // A thing this size is not dropped at its caster's feet: an eye that looks at the ground
    // close by casts it farther out the same way.
    const eye = S.game.camera.sample(1), far = Math.hypot(at[0] - eye.pos[0], at[2] - eye.pos[2]);
    if (far < N.near) {
      const f = eye.forward, flat = Math.hypot(f[0], f[2]) || 1;
      const x = eye.pos[0] + (f[0] / flat) * N.near, z = eye.pos[2] + (f[2] / flat) * N.near;
      at = [x, terrain.query([[x, z]])[0], z];
    } else if (met.kind !== 'land') at[1] = -1;
    if (at[1] < 0) { S.say('Only the land can be broken so'); return; }
    const got = make(S, air, { at });
    if (!got.ok) {
      // Held ground, or the sea too near: nothing is cast, nothing is spent, and the reason is said.
      S.say(got.why);
      lastAct = { spell: N.id, at, cut: false, why: got.why, refused: true };
      return;
    }
    act = got.act;
    acts++;
    cool[N.id] = N.cool;
    if (act.why) S.say(act.why);
    S.bus.emit('cast', { spell: N.id, at: act.at, lands: S.time.now + act.lands });
  }

  return {
    name: 'spells',
    input(cmd, dt) {
      ready -= dt;
      const can = player.alive && player.form !== 'dolphin';
      if (keys.tapped('smite') && !pending && ready <= 0 && can) cast();
      for (const c of CATACLYSMS) {
        cool[c.N.id] = Math.max(cool[c.N.id] - dt, 0);
        if (keys.tapped(c.N.id) && can) begin(c);
      }
      return cmd;
    },
    step(dt) {
      if (pending && (pending.t += dt) >= SMITE.warn) land();
      if (act) {
        act.step(dt);
        if (act.over) { lastAct = told(act); act = null; }
      }
      air.step(dt);
      bar.update((id) => {
        if (id === 'smite') return pending ? { state: 'casting' } : ready > 0 ? { state: 'cooling', left: ready / SMITE.cool } : { state: 'ready' };
        if (act?.spell === id) return { state: 'casting', left: 0 };
        if (cool[id] > 0) return { state: 'cooling', left: cool[id] / SPELLS[id].cool };
        return { state: act ? 'held' : 'ready' };
      });
    },
    // In play and under a photograph: what is in the air is in the picture.
    view() { scene = air.scene(); },
    busy: () => pending !== null || !!act?.warning,
    renderers: { veils: [veil] },
    dispose() { bar.dispose(); },
    check: {
      SMITE, SPELLS,
      get pending() { return pending; },
      get casts() { return casts; },
      get last() { return last; },
      /** The cataclysm that is still happening, as it stands, or null. */
      get act() { return act ? told(act) : null; },
      /** How many cataclysms have been cast, and how the last one that ended (or was refused) went. */
      get acts() { return acts; },
      get lastAct() { return lastAct; },
      get cool() { return { ...cool }; },
      get scene() { return scene; },
      air,
      /** For a check setting its scene: every cataclysm gathered again, as if its wait were over. */
      rest() { for (const id in cool) cool[id] = 0; return true; },
    },
  };
}
