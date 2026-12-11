// What every part of the living track asks about the world and the player (docs/unbound/living.md).
//
// Nothing here knows of storms or stars. It answers where the player is, how far a place is from
// them and which way, what the ground is there, and runs things that were put off until later
// by the world's own clock.
import { BREEZE } from '../../world/gust.js';
import { clamp } from '../../core/math.js';

// The living track's doings are true to the land only where the land is known: a window about
// the player (docs/unbound.md, S.terrain). Past this it shows things and does not land them.
export const KNOWN = 3400;
const WINDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** @param {any} S the shared services */
export function createHelp(S) {
  const { terrain, player, time } = S;
  /** @type {{ at: number, fn: () => void }[]} */
  const later = [];

  const help = {
    BREEZE,
    /** The player's feet, [x, y, z]. */
    me: () => player.feet(),
    /** How far a place is from the player along the ground, m. @param {number} x @param {number} z */
    far(x, z) { const f = player.feet(); return Math.hypot(x - f[0], z - f[2]); },
    /** Whether the land is known there. @param {number} x @param {number} z */
    known: (x, z) => help.far(x, z) < KNOWN,
    /** The ground or the sea's face, m. @param {number} x @param {number} z */
    floor: (x, z) => Math.max(terrain.height(x, z), 0),
    /** The ground itself (under the sea, less than nothing). @param {number} x @param {number} z */
    land: (x, z) => terrain.height(x, z),
    /** Dry land. @param {number} x @param {number} z */
    dry: (x, z) => terrain.height(x, z) > 0.6,
    /** Whether held ground lies within r of a place. @param {number} x @param {number} z @param {number} [r] */
    held: (x, z, r = 0) => terrain.held(x, z, r).length > 0,
    /**
     * Held ground as the wildfire asks about it (src/life/fire.js, `held`): every cell of its map
     * within `margin` of a guard. The guards about the map are asked for once each time the map moves.
     * @param {any} fire @param {number} [margin]
     */
    heldFor(fire, margin = 12) {
      let from = null, guards = [];
      return (x, z) => {
        if (fire.origin !== from) {
          from = fire.origin;
          guards = from ? terrain.held(from[0] + 768, from[1] + 768, 1100) : [];
        }
        for (const g of guards) {
          const dx = g.b[0] - g.a[0], dz = g.b[1] - g.a[1], l = dx * dx + dz * dz;
          const t = l ? clamp(((x - g.a[0]) * dx + (z - g.a[1]) * dz) / l) : 0;
          if (Math.hypot(x - g.a[0] - dx * t, z - g.a[1] - dz * t) < g.r + margin) return true;
        }
        return false;
      };
    },
    /** Which way a place lies from the player, in words. @param {number} x @param {number} z */
    toward(x, z) {
      const f = player.feet(), a = Math.atan2(x - f[0], -(z - f[2]));
      return WINDS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
    },
    /** How far, in words. @param {number} m */
    span: (m) => (m < 950 ? `${Math.round(m / 50) * 50} m` : `${(Math.round(m / 100) / 10).toFixed(1)} km`),
    /** How loud a thing so far off should be, 1 to 0. @param {number} d @param {number} full @param {number} gone */
    heard: (d, full, gone) => clamp(1 - (d - full) / (gone - full)),

    /** Runs fn after some seconds of the world's own time. @param {number} seconds @param {() => void} fn */
    after(seconds, fn) { later.push({ at: time.now + seconds, fn }); },
    step() {
      if (!later.length) return;
      // In the order they were put off, so that the same world does the same things.
      const due = later.filter((l) => l.at <= time.now);
      for (const l of due) later.splice(later.indexOf(l), 1);
      for (const l of due) l.fn();
    },
    get waiting() { return later.length; },
  };
  return help;
}
