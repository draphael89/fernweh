// Track 1, spells (docs/unbound.md): the god powers.
//
// What stands here is the walking skeleton: one spell, Smite, on 4. It strikes the point the eye
// looks at: a warning ring closes on the ground there for a moment, then the blow lands through
// services.blast(), which digs the crater (if the ground may be cut), kills and throws what is
// there, fells the trees, blackens and lights the ground, and is seen and heard.
//
// Still to come from this track: the five cataclysms (5 to 9 and 0 are kept for them), and the
// sandbox's blade, Cleave and Rend (src/spell/, src/world/cleave.js, src/world/edits.js) made
// part of the same set. A new kind of mark on the land takes the next free code in
// src/world/edits.js KIND (5 to 9 are kept for this track), with its shape, its rows and its
// bounds beside the crater's.
import { V } from '../../core/math.js';

export const SMITE = {
  warn: 0.55,         // seconds between the ring appearing and the blow: the warning
  cool: 1.1,          // seconds between casts
  radius: 36,         // how far the blow hurts, m
  damage: 150,        // at its middle
  fling: 30,          // m/s
  crater: { r: 26, deep: 15, rim: 3.2 },
};

/** @param {any} S the shared services */
export function create(S) {
  const { keys, player, terrain, blast, fx, audio } = S;
  keys.bind('smite', { codes: ['Digit4'], owner: 'spells', says: 'Smite the ground you look at' });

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

  return {
    name: 'spells',
    input(cmd, dt) {
      ready -= dt;
      if (keys.tapped('smite') && !pending && ready <= 0 && player.alive && player.form !== 'dolphin') cast();
      return cmd;
    },
    step(dt) {
      if (pending && (pending.t += dt) >= SMITE.warn) land();
    },
    busy: () => pending !== null,
    check: {
      SMITE,
      get pending() { return pending; },
      get casts() { return casts; },
      get last() { return last; },
    },
  };
}
