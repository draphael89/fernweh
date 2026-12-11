// What a blow or a spell looks like (docs/unbound.md, docs/unbound/fx.md). One front for all of
// it: thrown bits, rings of light, lights that fall on the world, a ring that bends the picture,
// the eye knocked, the world held still, a flash, an impact frame, ground blackened; and the
// great ones: chunks thrown, a column of smoke, fire, a bolt, a whirlwind, a wall of dust.
//
// The lights, the bent picture and the impact frame are kept here (the seams in
// src/shaders/world-lights.js and src/shaders/post.js). Everything with a pass of its own is track
// 4's (src/unbound/fx/), which hands itself over with equip() when it is made. Under a calm
// setting nothing flashes or shakes.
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
  /** @type {any} track 4's own makers (src/unbound/fx/index.js) */
  let rig = null;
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

    /**
     * The picture drawn in toward a point (or pushed out from it, with a strength below 0) for
     * as long as it is held: the air about a dark star. Returns a handle with end().
     * @param {number[]} at @param {{ radius?: number, life?: number, strength?: number }} [how]
     */
    bend(at, { radius = 40, life = 0, strength = 1 } = {}) {
      const w = { at, reach: radius, life: life || 1e9, age: 0, strength: -strength, held: true, end() { w.life = Math.min(w.life, w.age + 0.3); } };
      if (quiet()) return w;
      waves.push(w);
      if (waves.length > SHOCK_RINGS) waves.shift();
      return w;
    },

    /**
     * The eye knocked, and the view thrown wide with it unless `tight`. Given a place, it is
     * felt less the further off that is. Nothing under a calm setting.
     * @param {number} strength 0 to 1 and over @param {{ tight?: boolean, at?: number[] | null }} [how]
     */
    shake(strength, { tight = false, at = null } = {}) {
      // Track 4's own knock (src/unbound/fx/index.js kick()): felt by how far off it is, and again
      // when its sound arrives. Without it, the calm game's, which is the same wherever it happened.
      if (rig) rig.kick(strength, { tight, at });
      else juice.event('cleave', { strength: clamp(strength, 0, 2.4), landing: tight });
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
    scorch(x, z, r) {
      living.fire.char(x, z, r);
      rig?.scars.add(x, z, r * 1.25);
    },

    // ---- the great ones (track 4: src/unbound/fx/index.js has what each is made of)
    /**
     * Chunks thrown from a place: they tumble, fall, strike the ground and lie there.
     * @param {number[]} at @param {{ n?: number, speed?: number, size?: number, kind?: 'rock' | 'earth' | 'wood' | 'ice', up?: number, life?: number, colour?: number[], heat?: number, radius?: number }} [how]
     *   speed m/s, size m, up 0 (along the ground) to 1 (straight up), life: seconds they lie.
     */
    debris(at, how = {}) { rig?.debris.throw(at, how); },
    /**
     * A towering column of air with depth to it, lit by the day and by spells.
     * @param {number[]} at @param {{ radius?: number, height?: number, life?: number, kind?: 'dust' | 'smoke' | 'ash' | 'steam', rise?: number, cap?: number }} [how]
     *   rise: how fast it climbs at first, m/s. cap: how great a head it grows (0 none, 1 a mushroom).
     */
    column(at, how = {}) { return rig?.column(at, how); },
    /** Fire burning at a place: flames, embers, smoke, its light and its roar. @param {number[]} at @param {{ radius?: number, life?: number, power?: number }} [how] */
    fire(at, how = {}) { return rig?.fire(at, how); },
    /** A bolt of lightning between two points, with its light and its thunder. @param {number[]} from @param {number[]} to @param {{ power?: number, life?: number, branches?: number, colour?: number[] }} [how] */
    arc(from, to, how = {}) { rig?.arc(from, to, how); },
    /** A swirling mass: 'wind' a whirlwind, 'dark' a star that draws the picture in. @param {number[]} at @param {{ radius?: number, height?: number, life?: number, power?: number, kind?: 'dark' | 'wind' }} [how] */
    vortex(at, how = {}) { return rig?.vortex(at, how); },
    /** A shock front running out along the ground, kicking up dust or water. @param {number[]} at @param {{ reach?: number, life?: number, power?: number, kind?: 'dust' | 'water' }} [how] */
    wave(at, how = {}) { rig?.wave(at, how); },

    /**
     * Any hit, seen: called by combat.damage() for every one. The heaviest get the frame.
     * @param {number[]} at @param {{ heavy?: boolean, killed?: boolean, amount?: number, kind?: string }} [how]
     */
    hit(at, how = {}) {
      if (rig) return rig.hit(at, how);
      const { heavy = false, killed = false } = how;
      fx.particles('spark', 14, at, { spread: 9, up: 3, size: 0.09, life: 0.42, colour: HUES.gold, glow: 2.6, drag: 2.4, fall: 9 });
      if (heavy) fx.impact({ ticks: 4, flip: killed });
    },

    /**
     * A burst where something blew up: a ball of fire, a column of smoke that stands over it,
     * earth and stone thrown, the ground lit and marked, the air shoved, the eye knocked. `r` is
     * how far the blast itself reaches, m.
     * @param {number[]} at @param {number} r @param {{ colour?: number[], wet?: boolean }} [how]
     */
    explosion(at, r, how = {}) {
      if (rig) return rig.explosion(at, r, how);
      fx.ring(at, { from: r * 0.15, to: r * 2.6, life: 0.7, width: 2, colour: HUES.white, power: 2.4 });
      fx.light(at, { colour: how.colour ?? HUES.ember, power: 60, reach: r * 5, life: 1.3 });
    },

    /** Track 4 hands over what it has made. @param {any} made */
    equip(made) { rig = made; },
    get quiet() { return quiet(); },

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
        if (w.held) {
          // A standing bend: as wide as it is, in for as long as it is there.
          const size = w.reach / far / (2 * tan), up = clamp(w.age / 0.6) * clamp((w.life - w.age) / 0.3);
          bent.rings.set([on[0], 1 - on[1], size * 0.55, 0.02 + size * 0.5], i * 4);
          bent.push[i] = 0.05 * w.strength * up * clamp(size * 3, 0.1, 1);
          return;
        }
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
      rig?.clear();
    },
  };
  bus.on('respawn', () => fx.clear());
  return fx;
}
