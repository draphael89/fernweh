// Unbound's clock, its seeded chance, and the two ways it may hold time (docs/unbound.md).
//
// Everything here is counted in the world's own ticks (a 120th of a second each), never by the
// clock on the wall: a stepped page and a live one see the same thing.
import { createRng, hashInts } from '../../core/rng.js';
import { clamp } from '../../core/math.js';

export const TICK = 1 / 120;
// A freeze is a frame or two of emphasis, never a pause: no longer than this, however asked.
export const HITSTOP_MOST = 16;

export function createTime({ seed, calm = false }) {
  let now = 0, ticks = 0, hold = 0, slowLeft = 0, slowTo = 1;
  return {
    /** Seconds Unbound has run: only ticks in which the world moved are counted. */
    get now() { return now; },
    get ticks() { return ticks; },
    /** How many ticks of a freeze are still to come. */
    get held() { return hold; },
    get calm() { return calm; },

    /**
     * A stream of chance of its own for whoever asks by name: the same seed and the same name
     * give the same stream, so nothing here needs Math.random.
     * @param {string} name
     */
    rng(name) {
      let h = 0;
      for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
      return createRng(hashInts(seed, 0x0b0d, h));
    },

    /**
     * The world stands still for `n` ticks (hitstop). For the heaviest hits only; asked for
     * again while one runs, the longer wins. Nothing under a calm setting.
     * @param {number} n
     */
    hitstop(n) {
      if (calm) return;
      hold = Math.max(hold, clamp(Math.round(n), 0, HITSTOP_MOST));
    },

    /**
     * Time runs at `scale` of its pace (0.05 to 1) for the next `n` ticks of the world.
     * @param {number} scale @param {number} n
     */
    slow(scale, n) {
      slowTo = clamp(scale, 0.05, 1);
      slowLeft = Math.max(0, Math.round(n));
    },

    // ---- for the root only (src/unbound/index.js)
    // Asked once a tick before anything moves: true while a freeze lasts. The loop goes on
    // calling at its own pace, so a freeze always ends.
    frozen() {
      if (hold <= 0) return false;
      hold--;
      return true;
    },
    // Asked once a frame by the loop: how much of real time to let through.
    rate() { return slowLeft > 0 ? slowTo : 1; },
    advance(dt) {
      now += dt;
      ticks++;
      if (slowLeft > 0) slowLeft--;
    },
  };
}
