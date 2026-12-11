// The one place anything blows up (docs/unbound.md). A spell, a meteor, a dragon's breath, an
// eruption: each calls blast() and gets every consequence in one go, so that none can be left
// out by whoever made the bang: the hurt and the throw, trees felled, ground blackened and set
// alight, a crater if one is wanted and the ground may be cut, the shock through the grass and
// the water, the look and the sound of it, and every animal for a long way round taking fright.
import { shock } from '../../world/shock.js';
import { clamp } from '../../core/math.js';

const FELL_MOST = 160;

/**
 * @typedef {object} Blast
 * @property {number[]} at [x, y, z]: the middle of it
 * @property {number} radius how far it hurts, m
 * @property {number} [damage] health taken at the middle; it falls away to nothing at the edge
 * @property {number} [fling] how hard what it hits is thrown along the ground at the middle, m/s
 * @property {number} [lift] and upward (0.7 of fling if not given)
 * @property {any} [by] the combatant whose doing it is: never hurt by it
 * @property {string} [kind] what the hits are called: 'blast' if not given
 * @property {any} [crater] a crater to dig: one weighed by terrain.planCrater(), or { r, deep, rim } to weigh now (slow)
 * @property {boolean} [fell] trees within the blast are felled (true)
 * @property {boolean} [scorch] the ground is blackened (true)
 * @property {boolean} [fire] and set alight where there is anything to burn (false)
 * @property {boolean} [shock] a front runs out through the grass and the water (true)
 * @property {boolean} [startle] animals for a long way round take fright (true)
 * @property {boolean | { colour?: number[] }} [fx] it is seen (true)
 * @property {boolean} [sound] and heard (true)
 * @property {boolean} [heavy] the world is held a moment and the frame struck (true for a radius of 20 m and over)
 * @property {number} [beyond] only what stands farther than this from the middle is hurt, thrown or felled (0),
 * @property {number} [upto] and no farther than this (the radius): a great blast is dealt as a front going
 *   out, a ring at a time over several ticks, each ring hurting as that place in the whole blast would
 * @property {boolean} [wet] whether the sea lies there, if the caster has already asked. Not given, it is
 *   read from the land kept beside the player, or asked of the land itself where that does not reach (slow)
 * @property {number} [fright] how far off animals take fright, m (five times the radius, 120 m at least)
 */

// The land kept beside the player is trusted this far from them (services/terrain.js).
const KNOWN = 3800;

// How near the player a heavy blast that is not theirs must fall to hold the world for them.
const FELT = 240;

/** @param {{ game: any, time: any, bus: any, terrain: any, combat: any, fx: any, audio: any }} S */
export function createBlast({ game, time, bus, terrain, combat, fx, audio }) {
  const far = (x, z) => { const b = game.traveller.body(); return Math.hypot(x - b.x, z - b.z) > KNOWN; };
  const { plants, living } = game, life = living.life;

  /**
   * @param {Blast} b
   * @returns {{ hits: { c: any, dealt: number, killed: boolean }[], killed: number, felled: number, crater: { ok: boolean, why?: string, cast?: number } | null }}
   */
  return function blast(b) {
    const { at, radius, damage = 0, fling = 0, by = null, kind = 'blast' } = b;
    const [x, y, z] = at, beyond = b.beyond ?? 0, upto = Math.min(b.upto ?? radius, radius);
    // Far from the player the land kept beside them answers "sea" for everything: there the
    // land itself is asked, so that a far blow fells and blackens as a near one does.
    const wet = b.wet ?? (far(x, z) ? terrain.wetAt([[x, z]])[0] : terrain.wet(x, z));
    const heavy = b.heavy ?? radius >= 20;

    // The ground first: what is thrown is thrown from the hole.
    let crater = null;
    if (b.crater) {
      const want = b.crater.crater || b.crater.ok === false ? b.crater : { at: [x, z], ...b.crater };
      crater = want.ok === false ? { ok: false, why: want.why } : terrain.dig(want);
    }

    const hits = [];
    if (damage > 0 || fling > 0) {
      // A blow may fall far from the player, where no animal is a combatant yet.
      combat.reach(x, z, upto + 8);
      for (const { c, d } of combat.sphere(at, radius, { except: by })) {
        const out = beyond > 0 || upto < radius ? Math.hypot(c.x - x, c.z - z) : 0;
        if ((beyond > 0 && out < beyond) || (upto < radius && out >= upto)) continue;
        const fall = clamp(1 - Math.max(d, 0) / radius), k = fall * (2 - fall);
        const done = combat.damage(c, {
          amount: damage * k, by, kind, from: [x, y - 1.5, z],
          knock: fling * (0.35 + 0.65 * k), lift: (b.lift ?? fling * 0.7) * (0.35 + 0.65 * k), stagger: 0.6 * k,
        });
        if (!done.blocked) hits.push({ c, dealt: done.dealt, killed: done.killed });
      }
    }

    let felled = 0;
    if (b.fell !== false && !wet) {
      for (const t of plants.trunksNear(x, z, upto * 0.85)) {
        if (t.what !== 'tree' || felled >= FELL_MOST || (beyond > 0 && Math.hypot(t.x - x, t.z - z) < beyond * 0.85)) continue;
        plants.fell(t.x, t.z);
        felled++;
      }
    }
    if (b.scorch !== false && !wet) fx.scorch(x, z, radius * 0.7);
    if (b.fire && !wet) living.fire.ignite(x, z, null, Math.max(1, Math.round(radius / 24)));
    if (b.shock !== false) shock.add([x, z], [x, z], game.simTime(), clamp(radius / 60, 0.35, 1.6));
    if (b.startle !== false) life.quake(x, z, b.fright ?? Math.max(radius * 5, 120));

    if (b.fx !== false) fx.explosion(at, radius, { wet, colour: typeof b.fx === 'object' ? b.fx.colour : undefined });
    if (b.sound !== false) audio.blast(at, clamp(radius / 45, 0.3, 1.5));
    if (heavy) {
      // The impact frame and the held world are for the player who is there to feel them: a blast
      // they threw, or one that fell within sight of where they stand. (A bolt from a storm three
      // kilometres off must not stop their game; the shake already knows how far off it was.)
      const me = game.traveller.body();
      const felt = by?.team === 'player' || Math.hypot(x - me.x, z - me.z) <= Math.max(FELT, radius * 4);
      if (felt) fx.impact({ ticks: 5 });
      fx.shake(clamp(radius / 32, 0.6, 2.2), { at });
      if (felt) time.hitstop(8);
    }

    const told = { blast: b, at, radius, hits, killed: hits.filter((h) => h.killed).length, felled, crater };
    bus.emit('blast', told);
    return told;
  };
}
