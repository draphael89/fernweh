// The one place the living world's own blows are warned of and landed (docs/unbound/living.md).
//
// A bolt, a falling star, a burning bomb from a mountain: each is handed to warn() and lands when
// its warning is over, never before. That is how the owner's rule is kept by construction and not
// by care: nothing of the living world can hurt the player without a mark on the ground (or in
// the air about the bird) that was there to be read for at least LEAST seconds, because there is
// no other way here to land a blow.
//
// The same gate keeps the world's peace where it is asked for: the first minutes of a page, and
// a page a check has asked to be still (rules(), below).
import { clamp } from '../../core/math.js';

// No warning is shorter than this, whoever asks. (The owner's floor for a strike or a spell is 0.4 s.)
export const LEAST = 0.9;
// For this long after a page opens nothing of the living world hurts anything near the player or
// cuts the land, unless the player asks for it sooner (K).
export const GRACE = 180;
const GRACE_NEAR = 320;

/** @param {any} S the shared services @param {any} help src/unbound/living/help.js */
export function createHazards(S, help) {
  const { fx, bus, time } = S;
  /** @type {any[]} */
  const pending = [];
  const rules = { still: false, asked: false };
  let made = 0, landed = 0;

  const hazards = {
    LEAST, GRACE,
    rules,
    /** Whether a blow may hurt at a place just now. @param {number} x @param {number} z */
    mayHarm: (x, z) => !rules.still && (rules.asked || time.now >= GRACE || help.far(x, z) > GRACE_NEAR),
    /** Whether the land may be cut just now. */
    mayCut: () => !rules.still && (rules.asked || time.now >= GRACE),

    /**
     * A blow on its way: marked where it will fall for `warn` seconds, then land(h) is called.
     * @param {{ kind: string, at: number[], radius: number, warn?: number, colour?: number[], aloft?: boolean, aimed?: boolean, storm?: number, land: (h: any) => void }} h
     *   at: [x, y, z] where it falls. radius: how far it will hurt, m. aloft: it falls on a point of the air.
     */
    warn(h) {
      const warn = Math.max(h.warn ?? 1.2, LEAST), colour = h.colour ?? fx.HUES.ember;
      const p = { ...h, id: ++made, warn, colour, t: 0, born: time.now, lands: time.now + warn };
      pending.push(p);
      // Seen from wherever the player could be caught by it, and from a good way farther.
      if (help.far(h.at[0], h.at[2]) < 1400) {
        const up = [h.at[0], h.at[1] + 0.5, h.at[2]], r = h.radius;
        fx.ring(up, { from: r * 1.05, to: Math.min(1.5, r * 0.2), life: warn, width: clamp(r * 0.045, 0.5, 2.2), colour, power: 2.4 });
        fx.ring(up, { from: r, to: r * 1.02, life: warn, width: clamp(r * 0.02, 0.3, 1), colour, power: 1.5 });
        fx.light([h.at[0], h.at[1] + Math.max(4, r * 0.3), h.at[2]], { colour, power: 7 + r * 0.5, reach: Math.max(40, r * 3.2), life: warn + 0.05, rise: warn });
      }
      bus.emit('living:omen', { id: p.id, kind: p.kind, at: p.at, radius: p.radius, lands: p.lands, aimed: !!p.aimed, storm: p.storm ?? 0 });
      return p;
    },

    step(dt) {
      if (!pending.length) return;
      const due = [];
      for (const p of pending) if ((p.t += dt) >= p.warn) due.push(p);
      for (const p of due) {
        pending.splice(pending.indexOf(p), 1);
        landed++;
        p.land(p);
        bus.emit('living:landed', { id: p.id, kind: p.kind, at: p.at, radius: p.radius, warned: time.now - p.born, aimed: !!p.aimed });
      }
    },
    /** Blows on their way: [{ id, kind, at, radius, warn, lands }]. */
    pending,
    get made() { return made; },
    get landed() { return landed; },
  };
  return hazards;
}
