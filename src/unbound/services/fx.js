// What a blow or a spell looks like (docs/unbound.md). One front for all of it: thrown bits,
// rings of light, lights that fall on the world, a ring that bends the picture, the eye knocked,
// the world held still, a flash, an impact frame, ground blackened.
//
// Each of these is a thin hand on something the game already has (src/render/effects.js,
// src/view/juice.js, the seams in src/shaders/world-lights.js and src/shaders/post.js); track 4 makes
// them rich behind the same calls. Under a calm setting nothing flashes or shakes.
import { DUST, DROP, FEATHER, LEAF, SPARK, FLAME } from '../../render/effects.js';
import { WORLD_LIGHTS } from '../../shaders/world-lights.js';
import { SHOCK_RINGS } from '../../shaders/post.js';
import { onPicture } from '../../spell/stroke.js';
import { clamp, V } from '../../core/math.js';

const KINDS = { dust: DUST, drop: DROP, feather: FEATHER, leaf: LEAF, spark: SPARK, flame: FLAME };
export const HUES = {
  ember: [1.0, 0.52, 0.16], gold: [1.0, 0.82, 0.42], white: [1.0, 0.97, 0.9], arc: [0.55, 0.78, 1.0],
  blood: [0.75, 0.1, 0.08], dust: [0.62, 0.55, 0.45], smoke: [0.16, 0.15, 0.15], earth: [0.33, 0.27, 0.2],
};

/** @param {{ game: any, time: any, bus: any }} S */
export function createFx({ game, time, bus }) {
  const { effects, juice, living, calm } = game;
  /** @type {{ at: number[], hue: number[], power: number, reach: number, life: number, age: number, rise: number, held: boolean }[]} */
  const lights = [];
  /** @type {{ at: number[], reach: number, life: number, age: number, strength: number }[]} */
  const waves = [];
  const packed = { count: 0, at: new Float32Array(WORLD_LIGHTS * 4), hue: new Float32Array(WORLD_LIGHTS * 4) };
  const bent = { rings: new Float32Array(SHOCK_RINGS * 4), push: [0, 0, 0, 0] };
  let frame = null;         // the impact frame being shown: { left, of, split, flip, ink, paper }
  const quiet = () => calm || time.calm;

  const fx = {
    HUES,
    /**
     * Bits thrown out around a point. kind: 'dust' | 'drop' | 'feather' | 'leaf' | 'spark' | 'flame'.
     * opts are src/render/effects.js scatter()'s: spread, up, size, vary, life, colour, alpha, drag,
     * fall, grow, glow, radius, flat, cx, cz.
     * @param {keyof typeof KINDS} kind @param {number} n @param {number[]} at @param {object} [opts]
     */
    particles(kind, n, at, opts = {}) {
      effects.scatter(Math.round(n), KINDS[kind] ?? DUST, at[0], at[1], at[2], opts);
    },

    /**
     * A ring of light spreading (or closing) on the ground or in the air.
     * @param {number[]} at @param {{ from?: number, to?: number, life?: number, width?: number, colour?: number[], power?: number, lie?: 'flat' | 'wheel' | 'wave', yaw?: number, soft?: number }} [how]
     */
    ring(at, { from = 0.5, to = 12, life = 0.5, width = 0.6, colour = HUES.white, power = 1.4, lie = 'flat', yaw = 0, soft = 0 } = {}) {
      effects.halo(at[0], at[1], at[2], from, to, life, width, colour, power, lie, 0, 0, yaw, soft);
    },

    /**
     * A light that falls on the land, the plants and the animals about it. Returns a handle:
     * move it by writing handle.at, change handle.power, and end() it; with a `life` it goes out
     * by itself. No more than eight are shown at once: the strongest near the eye.
     * @param {number[]} at @param {{ colour?: number[], power?: number, reach?: number, life?: number, rise?: number }} [how]
     *   power: how bright at its middle (1 is a campfire at arm's length; a blast is 40 and more).
     *   reach: how far it falls, m. life: seconds, or none to hold it until end(). rise: seconds to come up.
     */
    light(at, { colour = HUES.ember, power = 4, reach = 30, life = 0, rise = 0 } = {}) {
      const l = { at: [...at], hue: colour, power, reach, life, age: 0, rise, held: !life };
      lights.push(l);
      return Object.assign(l, { end() { l.held = false; l.life = Math.min(l.life || l.age + 0.2, l.age + 0.2); } });
    },

    /**
     * A ring that bends the picture as it spreads from a point of the world: the air shoved aside.
     * @param {number[]} at @param {{ reach?: number, life?: number, strength?: number }} [how] reach: how far it spreads, m
     */
    shockwave(at, { reach = 120, life = 0.7, strength = 1 } = {}) {
      if (quiet()) return;
      waves.push({ at: [...at], reach, life, age: 0, strength });
      if (waves.length > SHOCK_RINGS) waves.shift();
    },

    /** The eye knocked, and the view thrown wide with it unless `tight`. @param {number} strength 0 to 1 and over @param {{ tight?: boolean }} [how] */
    shake(strength, { tight = false } = {}) {
      juice.event('cleave', { strength: clamp(strength, 0, 2.4), landing: tight });
    },
    /** The world held still for n ticks: the heaviest hits only. @param {number} n */
    hitstop(n) { time.hitstop(n); },
    /** The picture whitened for a moment. @param {number} amount 0 to 1 */
    flash(amount) { if (!quiet()) game.addFlash(clamp(amount, 0, 0.9)); },
    /**
     * An impact frame: the picture in two flat tones for a few ticks.
     * @param {{ ticks?: number, split?: number, flip?: boolean, ink?: number[], paper?: number[] }} [how]
     */
    impact({ ticks = 4, split = 0.42, flip = false, ink, paper } = {}) {
      if (quiet()) return;
      frame = { left: ticks, of: ticks, split, flip, ink, paper };
    },
    /** Ground blackened within r of a place, and kept so. @param {number} x @param {number} z @param {number} r */
    scorch(x, z, r) { living.fire.char(x, z, r); },

    /**
     * Any hit, seen: called by combat.damage() for every one. The heaviest get the frame.
     * @param {number[]} at @param {{ heavy?: boolean, killed?: boolean, amount?: number, kind?: string }} [how]
     */
    hit(at, { heavy = false, killed = false, amount = 10, kind = 'melee' } = {}) {
      const k = clamp(amount / 60, 0.25, 1.6), hue = kind === 'spell' ? HUES.arc : kind === 'fire' ? HUES.ember : HUES.gold;
      fx.particles('spark', 10 + 14 * k, at, { spread: 7 + 6 * k, up: 3, size: 0.09, life: 0.42, colour: hue, glow: 2.6, drag: 2.4, fall: 9 });
      fx.particles('dust', 5 + 6 * k, at, { spread: 3, up: 1.5, size: 0.5, life: 0.7, colour: HUES.dust, alpha: 0.5, grow: 1.4, drag: 2.2, fall: 0.4 });
      fx.ring(at, { from: 0.2, to: 2.2 + 2.6 * k, life: 0.22, width: 0.32, colour: hue, power: 1.5 + k, lie: 'wheel', yaw: game.camera.sample(1).yaw ?? 0 });
      fx.light(at, { colour: hue, power: 3 + 5 * k, reach: 14 + 10 * k, life: 0.18 });
      if (killed) fx.particles('spark', 26, at, { spread: 12, up: 6, size: 0.12, life: 0.7, colour: HUES.ember, glow: 3, drag: 1.6, fall: 7 });
      if (heavy) {
        fx.impact({ ticks: 4, flip: killed });
        fx.shake(0.5 + 0.3 * k);
      } else fx.shake(0.1 + 0.12 * k, { tight: true });
    },

    /**
     * A burst where something blew up: fire, a column of smoke, earth thrown, the ground lit, the
     * air shoved. `r` is how far the blast itself reaches, m.
     * @param {number[]} at @param {number} r @param {{ colour?: number[], wet?: boolean }} [how]
     */
    explosion(at, r, { colour = HUES.ember, wet = false } = {}) {
      const k = clamp(r / 40, 0.3, 3), up = [at[0], at[1] + 1.5, at[2]];
      if (wet) {
        fx.particles('drop', 220 * k, up, { spread: 16 + 20 * k, up: 26 + 16 * k, size: 0.5, life: 2.4, colour: [0.82, 0.92, 1], alpha: 0.85, drag: 0.5, fall: 16, radius: r * 0.35 });
      } else {
        fx.particles('flame', 90 * k, up, { spread: 10 + 12 * k, up: 12 + 8 * k, size: 2.2 + 2.2 * k, life: 0.9, colour, alpha: 0.9, grow: 3.5, glow: 3.2, drag: 1.5, fall: -2, radius: r * 0.3 });
        fx.particles('spark', 160 * k, up, { spread: 26 + 22 * k, up: 22 + 12 * k, size: 0.16, life: 1.5, colour: HUES.gold, glow: 3.4, drag: 0.7, fall: 13, radius: r * 0.2 });
        fx.particles('dust', 120 * k, up, { spread: 14 + 16 * k, up: 20 + 16 * k, size: 1.1, vary: 0.9, life: 2.6, colour: HUES.earth, alpha: 0.95, drag: 0.45, fall: 15, radius: r * 0.45 });
        fx.particles('dust', 70 * k, [at[0], at[1] + 4, at[2]], { spread: 5 + 5 * k, up: 9 + 7 * k, size: 5 + 5 * k, vary: 0.8, life: 5.5, colour: HUES.smoke, alpha: 0.6, grow: 2.2, drag: 0.8, fall: -1.6, radius: r * 0.4 });
      }
      fx.particles('dust', 90 * k, at, { spread: 22 + 26 * k, up: 2, size: 2.6 + 2 * k, vary: 0.7, life: 2.2, colour: wet ? [0.85, 0.9, 0.95] : HUES.dust, alpha: 0.45, grow: 2.4, drag: 1.1, fall: 0.2, radius: r * 0.5, flat: true });
      fx.ring(at, { from: r * 0.15, to: r * 2.6, life: 0.7, width: 1.6 + k, colour: HUES.white, power: 2.4 });
      fx.ring(at, { from: r * 0.1, to: r * 1.2, life: 1.1, width: 3 * k, colour, power: 1.6, soft: 1 });
      fx.light(up, { colour: wet ? HUES.arc : colour, power: 60 * k, reach: r * 5, life: 1.3 });
      fx.shockwave(up, { reach: r * 4.5, life: 0.8, strength: clamp(0.7 * k, 0.4, 1.6) });
      fx.flash(0.28 + 0.18 * k);
    },

    get lights() { return lights; },
    get waves() { return waves; },
    get frame() { return frame; },

    // ---- for the root only
    step(dt) {
      for (let i = lights.length - 1; i >= 0; i--) {
        const l = lights[i];
        l.age += dt;
        if (!l.held && l.age >= l.life) lights.splice(i, 1);
      }
      for (let i = waves.length - 1; i >= 0; i--) if ((waves[i].age += dt) >= waves[i].life) waves.splice(i, 1);
      if (frame && --frame.left <= 0) frame = null;
    },
    // What this frame is drawn with: the renderer reads picture.lights, .distort and .impact.
    view(picture) {
      const eye = picture.camera;
      packed.count = 0;
      if (lights.length) {
        const shown = lights.map((l) => {
          const fade = l.held ? 1 : 1 - l.age / l.life, up = l.rise > 0 ? clamp(l.age / l.rise) : 1;
          const now = l.power * fade * fade * up;
          return { l, now, rank: now * l.reach / (60 + V.dist(l.at, eye.pos)) };
        }).filter((s) => s.now > 0.01).sort((a, b) => b.rank - a.rank).slice(0, WORLD_LIGHTS);
        shown.forEach(({ l, now }, i) => {
          packed.at.set([l.at[0], l.at[1], l.at[2], l.reach], i * 4);
          packed.hue.set([l.hue[0] * now, l.hue[1] * now, l.hue[2] * now, 0], i * 4);
        });
        packed.count = shown.length;
      }
      picture.lights = packed;

      bent.rings.fill(0);
      bent.push.fill(0);
      const aspect = game.renderer.width / Math.max(1, game.renderer.height), tan = Math.tan(eye.fov / 2);
      waves.forEach((w, i) => {
        const on = onPicture(eye, aspect, w.at);
        if (!on || i >= SHOCK_RINGS) return;
        const far = Math.max(V.dist(w.at, eye.pos), 1), k = w.age / w.life;
        const size = (w.reach * (1 - (1 - k) * (1 - k))) / far / (2 * tan);
        // The picture's v runs down the screen and the shader's up it.
        bent.rings.set([on[0], 1 - on[1], size, 0.035 + 0.5 * size * 0.22], i * 4);
        bent.push[i] = 0.022 * w.strength * (1 - k) * (1 - k) * clamp(260 / far, 0.25, 1.5);
      });
      picture.distort = bent;
      // Dark on light, then the other way about for the second half of it.
      picture.impact = frame ? { amount: 1, split: frame.split, flip: frame.flip !== (frame.left * 2 <= frame.of), ink: frame.ink, paper: frame.paper } : null;
    },
    clear() {
      lights.length = 0;
      waves.length = 0;
      frame = null;
    },
  };
  bus.on('respawn', () => fx.clear());
  return fx;
}
