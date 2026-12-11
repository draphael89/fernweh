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
     * Held ground as the wildfire asks about it (src/life/fire.js, `held`): whether a place is
     * within `margin` of a guard. The guards are asked for once for each half-kilometre square
     * of the world the fire comes to, and kept.
     * @param {number} [margin]
     */
    heldFor(margin = 12) {
      const SQUARE = 512, known = new Map();
      return (x, z) => {
        const i = Math.floor(x / SQUARE), j = Math.floor(z / SQUARE), key = `${i},${j}`;
        let guards = known.get(key);
        if (!guards) {
          guards = terrain.held((i + 0.5) * SQUARE, (j + 0.5) * SQUARE, SQUARE * 0.71 + margin);
          known.set(key, guards);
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
