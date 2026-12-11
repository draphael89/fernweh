// What a blow or a spell sounds like (docs/unbound.md). A thin hand on the game's own sound
// (src/audio/audio.js): the voices it already has, placed in the world by how far off they are
// and to which side. Track 4 gives Unbound voices of its own behind the same calls.
import { clamp } from '../../core/math.js';

/** @param {{ game: any }} S */
export function createAudio({ game }) {
  const { audio, living, camera } = game;
  // How far off a point is from the ear, and to which side (-1 left, 1 right).
  function heardFrom(at) {
    const eye = camera.sample(1);
    const dx = at[0] - eye.pos[0], dy = at[1] - eye.pos[1], dz = at[2] - eye.pos[2], distance = Math.hypot(dx, dy, dz);
    return { distance, pan: distance > 1 ? clamp((dx * eye.right[0] + dy * eye.right[1] + dz * eye.right[2]) / distance, -1, 1) : 0 };
  }
  const near = (distance, full, gone) => clamp(1 - (distance - full) / (gone - full));

  const sound = {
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
      const { distance } = heardFrom(at), k = near(distance, 12, 260);
      if (k <= 0) return;
      if (kind === 'spell') audio.event('parry', { perfect: heavy || killed });
      else audio.event('clash', { strength: clamp((heavy ? 0.95 : 0.55) * k, 0.12, 1) });
      audio.event('thud', { strength: clamp((heavy ? 0.9 : 0.45) * k, 0.1, 1) });
      if (killed) sound.at('kill', at, { size: 0.7 }, 400);
    },
    /** A blast at a place: the crack, the thump, and the thunder that comes after. @param {number[]} at @param {number} size 0 to 1 and over */
    blast(at, size = 1) {
      const { distance, pan } = heardFrom(at), k = near(distance, 60, 2400);
      audio.event('groundSlash', { heavy: true });
      audio.event('thud', { strength: clamp(0.5 + 0.5 * k * size, 0.2, 1) });
      audio.event('thunder', { distance: Math.max(distance * 0.5, 40), pan, size: clamp(0.5 + 0.5 * size, 0.35, 1) });
    },
    /** A spell let go: the caster's own sound. @param {{ heavy?: boolean }} [how] */
    cast({ heavy = false } = {}) { audio.event('skybolt', { empowered: heavy }); },
    /** A spell gathering. */
    charge() { audio.event('cinderbolt', { charge: true }); },
    /** A blow swung, whether or not it lands. */
    swing() { audio.event('roll', {}); },
  };
  return sound;
}
