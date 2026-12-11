// What a blow or a spell sounds like (docs/unbound.md, docs/unbound/fx.md). The voices are
// Unbound's own (../fx/sound.js), made from sines and noise and put into the game's mix through
// the one door src/audio/audio.js keeps for them (voice()); each is placed by how far off it is
// and to which side, and comes as late as sound does over that distance.
//
// play() and at() still reach the game's own sounds and the living world's voices, as before.
// Everything asked for is written in `log` whether or not sound is running (a page stepped by
// hand has none), so that what would be heard, and when, can be judged without ears.
import { clamp } from '../../core/math.js';
import { createRng, hashInts } from '../../core/rng.js';
import { VOICES, lateBy } from '../fx/sound.js';

/** @param {{ game: any }} S */
export function createAudio({ game }) {
  const { audio, living, camera } = game;
  const chance = createRng(hashInts(game.seed ?? 1, 0x50d));
  /** @type {{ name: string, distance: number, pan: number, late: number, at: number, heard: boolean, how: any }[]} */
  const log = [];
  /** @type {{ voice: any, at: number[], until: number }[]} */
  const held = [];
  let since = 0;
  /** @type {{ at: number[], r: number, when: number } | null} */
  let expected = null;

  // How far off a point is from the ear, and to which side (-1 left, 1 right).
  function heardFrom(at) {
    const eye = camera.sample(1);
    const dx = at[0] - eye.pos[0], dy = at[1] - eye.pos[1], dz = at[2] - eye.pos[2], distance = Math.hypot(dx, dy, dz);
    return { distance, pan: distance > 1 ? clamp((dx * eye.right[0] + dy * eye.right[1] + dz * eye.right[2]) / distance, -1, 1) : 0 };
  }

  // One of Unbound's own voices, from a place (or from the caster's own hand, with none).
  function voice(name, at, how = {}) {
    const from = at ? heardFrom(at) : { distance: 0, pan: 0 };
    const all = { ...how, ...from };
    const v = audio.voice?.((k) => VOICES[name]({ ...k, chance }, k.ctx.currentTime + 0.02, all)) ?? null;
    log.push({ name, distance: from.distance, pan: from.pan, late: lateBy(from.distance), at: game.simTime?.() ?? 0, heard: !!v, how });
    if (log.length > 64) log.shift();
    return v;
  }

  const sound = {
    log,
    /** How long after it is seen a thing this far off is heard, s. */
    lateBy,
    /** One of the game's own sounds, as it is (src/audio/audio.js event()). @param {string} name @param {object} [data] */
    play(name, data = {}) { audio.event(name, data); },
    /**
     * One of the living world's voices at a place: 'howl' | 'growl' | 'roar' | 'alarm' | 'caw' |
     * 'cry' | 'stampede' | 'kill' | 'thunder'. Not heard under water, nor past `range`.
     * @param {string} name @param {number[]} at @param {object} [extra] @param {number} [range]
     */
    at(name, at, extra = {}, range = Infinity) { return living.sound(name, at[0], at[2], extra, at[1], range); },
    heardFrom,

    /** Any hit, heard: called by combat.damage() for every one. @param {number[]} at @param {{ heavy?: boolean, killed?: boolean, kind?: string }} [how] */
    hit(at, { heavy = false, killed = false, kind = 'melee' } = {}) {
      if (heardFrom(at).distance > 500) return;
      voice('hit', at, { heavy: heavy || killed, kind });
      if (killed) sound.at('kill', at, { size: 0.7 }, 400);
    },
    /** A blast at a place: the crack, the blow in the chest, and the roll that comes after. @param {number[]} at @param {number} size 0 to 1 and over */
    blast(at, size = 1) {
      // S.blast gives a size that stops at 1.5; the explosion it has just drawn knows how great it was.
      if (expected && expected.at === at && expected.when === (game.simTime?.() ?? 0)) size = Math.max(size, expected.r / 40);
      expected = null;
      const v = voice('blast', at, { size });
      // The world's own sound stands back for it, if it is near enough to be heard at once.
      if (v && v.late < 0.5) audio.voice?.((k) => k.duck(0.45, 1.6 + Math.min(size, 2)));
      return v;
    },
    /** Track 4 only: the explosion drawn this tick at `at` reached r metres. @param {number[]} at @param {number} r */
    expect(at, r) { expected = { at, r, when: game.simTime?.() ?? 0 }; },
    /** The ground giving way for some seconds. @param {number[]} at @param {{ seconds?: number, strength?: number }} [how] */
    collapse(at, how = {}) { return voice('collapse', at, how); },
    /** Thunder from a bolt that struck at a place. @param {number[]} at @param {{ power?: number }} [how] */
    thunder(at, how = {}) { return voice('thunder', at, how); },
    /** A bolt's snap where it left. @param {number[]} at @param {{ power?: number }} [how] */
    zap(at, how = {}) { return voice('zap', at, how); },
    /** Something flung past. @param {number[]} at @param {{ power?: number, seconds?: number }} [how] */
    whoosh(at, how = {}) { return voice('whoosh', at, how); },
    /** A thrown stone come down. @param {number[]} at @param {{ size?: number, hard?: number }} [how] */
    thud(at, how = {}) { return voice('thud', at, how); },
    /** Fire burning at a place for `seconds`: carried in the ear as the listener moves. @param {number[]} at @param {{ seconds?: number, power?: number }} [how] */
    fire(at, how = {}) { return hold(voice('fire', at, how), at, how.seconds ?? 6); },
    /** A whirlwind or a dark star at a place for `seconds`. @param {number[]} at @param {{ seconds?: number, power?: number, dark?: boolean }} [how] */
    howl(at, how = {}) { return hold(voice('howl', at, how), at, how.seconds ?? 6); },

    /** A spell let go: the caster's own sound. @param {{ heavy?: boolean }} [how] */
    cast({ heavy = false } = {}) {
      audio.event('skybolt', { empowered: heavy });
      voice('whoosh', null, { power: heavy ? 1.2 : 0.7, seconds: heavy ? 0.7 : 0.4 });
    },
    /** A spell gathering. @param {{ seconds?: number, power?: number }} [how] */
    charge(how = {}) {
      audio.event('cinderbolt', { charge: true });
      voice('charge', null, how);
    },
    /** A blow swung, whether or not it lands. */
    swing() {
      audio.event('roll', {});
      voice('whoosh', null, { power: 0.45, seconds: 0.22 });
    },

    // ---- for track 4 only: standing sounds follow the ear a few times a second.
    tick(dt) {
      if (!held.length || (since += dt) < 0.2) return;
      since = 0;
      const now = game.simTime?.() ?? 0;
      for (let i = held.length - 1; i >= 0; i--) {
        const h = held[i];
        if (now >= h.until) { held.splice(i, 1); continue; }
        const { distance, pan } = heardFrom(h.at);
        h.voice.place(distance, pan);
      }
    },
  };
  function hold(v, at, seconds) {
    if (v?.place) held.push({ voice: v, at, until: (game.simTime?.() ?? 0) + seconds + 1 });
    return v;
  }
  return sound;
}
