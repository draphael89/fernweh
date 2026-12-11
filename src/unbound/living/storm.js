// Great storms that travel (docs/unbound/living.md).
//
// A storm here is a place, not a state of the whole sky: a cell with a middle, a reach and a way
// it is going, carried on the one wind the world has (src/world/gust.js). Far off it is a tower
// of cloud on the horizon with fire inside it (src/unbound/living/skymass.js draws it). As it
// comes over, the sky the game already has is darkened by how deep under it the player stands
// (src/world/weather.js, ruled from here), the rain comes, and its lightning falls on the land:
// on high ground and standing trees for choice, and now and then on a player who stands out
// under it. Every bolt that lands is warned of on the ground first (hazards.js) and dealt through
// S.blast, so it kills, fells, blackens and sets alight like any other blow.
import { clamp, smoothstep, TAU } from '../../core/math.js';

export const STORM = {
  speed: [23, 31],          // m/s along the wind
  radius: [1500, 2200],     // how far the cloud's body reaches from its middle, m
  base: 1250,               // its flat underside, m above the sea
  tall: [4600, 6200],       // from the underside to the top of the anvil, m
  gather: 55,               // seconds from the first wisp to a storm that strikes
  mature: [150, 230],       // seconds at full strength
  fade: 80,                 // seconds to blow itself out
  flicker: [1.1, 4.2],      // seconds between fires inside the cloud
  bolt: {
    every: [2.6, 7],        // seconds between bolts that come to ground
    warn: 1.35,             // seconds a bolt is marked before it lands
    radius: 11,             // how far it hurts, m
    damage: 85,             // at its middle (a player has 100)
    fling: 9,
    aimed: 0.3,             // the chance a bolt picks out a player who stands out under the cloud
  },
};
const ARC = [0.72, 0.82, 1.0];

/** @param {any} S the shared services @param {any} help @param {any} hazards @param {any} voice */
export function createStorms(S, help, hazards, voice) {
  const { fx, bus, time, blast, audio, player, game } = S;
  const weather = game.living.weather;
  const rng = S.rng('living:storm');
  /** @type {any[]} */
  const cells = [];
  let made = 0, bolts = 0, felled = 0, lit = 0;
  const [wx, wz] = help.BREEZE;

  /**
   * A storm is born. `toward`: a place its path should cross; `out`: how far upwind of that it begins.
   * @param {{ toward?: number[], out?: number, aside?: number, strength?: number, grown?: number, quiet?: boolean }} [how]
   */
  function brew({ toward = null, out = 5200, aside = 0, strength = 1, grown = 0, quiet = false } = {}) {
    const to = toward ?? help.me();
    const r = rng.range(...STORM.radius);
    const cell = {
      id: ++made, seed: rng.int(1e6),
      // Upwind of where it is going, and a little to one side.
      x: to[0] - wx * out - wz * aside, z: (toward ? to[1] : to[2]) - wz * out + wx * aside,
      vx: wx, vz: wz, speed: rng.range(...STORM.speed),
      r, base: STORM.base, tall: rng.range(...STORM.tall),
      phase: 'gathering', t: grown * STORM.gather, life: rng.range(...STORM.mature), most: clamp(strength, 0.3, 1),
      strength: 0, flash: 0, flashAt: [0, 0, 0], nextFlicker: rng.range(1, 3), nextBolt: rng.range(2, 5),
      bolts: 0, quiet, told: {},
    };
    cell.vx *= cell.speed; cell.vz *= cell.speed;
    cells.push(cell);
    bus.emit('living:storm', { id: cell.id, at: [cell.x, cell.z], r: cell.r, phase: cell.phase });
    return cell;
  }

  // How deep under a cell a place is: 0 outside it, 1 under its heart.
  const under = (cell, x, z) => smoothstep(cell.r * 1.3, cell.r * 0.5, Math.hypot(x - cell.x, z - cell.z)) * cell.strength;
  /** How much of a storm stands over a place, 0 to 1. @param {number} x @param {number} z */
  const over = (x, z) => cells.reduce((m, c) => Math.max(m, under(c, x, z)), 0);
  /** The storm nearest a place, or null. @param {number} x @param {number} z */
  const nearest = (x, z) => cells.reduce((b, c) => (!b || Math.hypot(c.x - x, c.z - z) < Math.hypot(b.x - x, b.z - z) ? c : b), null);

  // A fire inside the cloud: seen from any distance, heard late and low.
  function flicker(cell, power = 0.7) {
    const a = rng() * TAU, d = Math.sqrt(rng()) * cell.r * 0.7;
    cell.flashAt = [cell.x + Math.cos(a) * d, cell.base + cell.tall * rng.range(0.12, 0.6), cell.z + Math.sin(a) * d];
    cell.flash = Math.max(cell.flash, power);
    const far = help.far(cell.flashAt[0], cell.flashAt[2]);
    if (far < 9000 && rng() < 0.6) help.after(Math.min(far / 340, 7), () => audio.at('thunder', cell.flashAt, { size: 0.35 }));
  }

  // Where the next bolt of a cell falls: [x, y, z], and whether it was meant for the player.
  function pick(cell) {
    const me = help.me(), b = player.body();
    const dMe = Math.hypot(me[0] - cell.x, me[2] - cell.z);
    // A player who stands out under the heart of it draws the fire: on the wing above the land,
    // or the tallest thing on open ground.
    if (dMe < cell.r * 0.62 && hazards.mayHarm(me[0], me[2]) && player.alive && player.form !== 'dolphin' && !player.isSafe) {
      const clear = player.clear(), exposed = player.form === 'bird' ? clamp(clear / 60, 0.35, 1) : 0.7;
      if (rng() < STORM.bolt.aimed * exposed) {
        const aloft = clear > 12;
        return { at: [me[0], aloft ? me[1] + 0.6 : help.floor(me[0], me[2]), me[2]], aimed: true, aloft, speed: b.speed ?? 0 };
      }
    }
    // Otherwise the high ground and the standing timber under the cloud, where the land is known.
    let best = null, score = -1e9;
    for (let i = 0; i < 6; i++) {
      const a = rng() * TAU, d = Math.sqrt(rng()) * cell.r * 0.85;
      const x = cell.x + Math.cos(a) * d, z = cell.z + Math.sin(a) * d;
      if (!help.known(x, z) || !hazards.mayHarm(x, z)) continue;
      const h = help.land(x, z);
      const s = (h > 0.6 ? h + game.living.habitat.forest(x, z) * 140 : -200) - help.far(x, z) * 0.05;
      if (s > score) { score = s; best = [x, Math.max(h, 0), z]; }
    }
    return best ? { at: best, aimed: false, aloft: false } : null;
  }

  // A bolt comes to ground.
  function strike(cell, p) {
    const at = p.at, d = help.far(at[0], at[2]), dry = !p.aloft && help.dry(at[0], at[2]);
    const told = blast({
      at, radius: STORM.bolt.radius, damage: STORM.bolt.damage, fling: STORM.bolt.fling, lift: 4, kind: 'lightning',
      fell: dry, scorch: dry, fire: dry, shock: d < 500, startle: true,
      // Seen and heard from here: a blast's own look is a caster's, with a flash and a hold of the world.
      fx: false, sound: false, heavy: false,
    });
    bolts++;
    cell.bolts++;
    felled += told.felled;
    if (dry && game.living.fire.near(at[0], at[2], 20)) lit++;
    show(cell, at, d, 1);
    bus.emit('living:bolt', { at, storm: cell.id, hits: told.hits.length, killed: told.killed, felled: told.felled, aimed: p.aimed });
    return told;
  }

  // What a bolt looks and sounds like, wherever it falls.
  function show(cell, at, d, power) {
    const top = [cell.x + rng.range(-0.3, 0.3) * cell.r, cell.base + 180, cell.z + rng.range(-0.3, 0.3) * cell.r];
    weather.bolts.push({ x: at[0], z: at[2], y: at[1], age: 0, seed: rng.int(1e6), top, life: 0.8, power: 1.7 * power, wide: 3.2 });
    cell.flashAt = [top[0], top[1] + cell.tall * 0.2, top[2]];
    cell.flash = 1;
    weather.flash = Math.max(weather.flash, clamp(1.1 - d / 1100, 0, 1));
    if (d < 2600) {
      const up = [at[0], at[1] + 1.2, at[2]];
      fx.light([at[0], at[1] + 30, at[2]], { colour: ARC, power: 130 * power, reach: 620, life: 0.55 });
      fx.particles('spark', 70, up, { spread: 17, up: 15, size: 0.2, vary: 0.9, life: 0.9, colour: fx.HUES.white, glow: 4.2, drag: 1.1, fall: 13 });
      fx.particles('spark', 40, up, { spread: 8, up: 26, size: 0.14, life: 0.6, colour: ARC, glow: 4.6, drag: 0.8, fall: 9 });
      fx.particles('dust', 26, at, { spread: 9, up: 5, size: 1.6, vary: 0.8, life: 2.2, colour: fx.HUES.smoke, alpha: 0.55, grow: 2, drag: 1.2, fall: -0.8, radius: 3 });
      fx.ring(up, { from: 1, to: 30, life: 0.38, width: 1.3, colour: ARC, power: 2.8 });
      if (d < 500) fx.shockwave(up, { reach: 170, life: 0.5, strength: 0.5 });
      if (d < 240) fx.shake(clamp(0.95 - d / 260, 0.12, 0.85));
    }
    help.after(Math.min(d / 340, 6), () => audio.at('thunder', at, { size: clamp(1.1 - d / 2600, 0.4, 1) }));
  }

  function step(dt) {
    const me = help.me();
    let gloom = 0, rain = 0, rainbow = 0;
    for (const c of cells) {
      c.t += dt;
      c.x += c.vx * dt;
      c.z += c.vz * dt;
      if (c.phase === 'gathering') {
        c.strength = c.most * smoothstep(0, 1, c.t / STORM.gather);
        if (c.t >= STORM.gather) { c.phase = 'storm'; c.t = 0; bus.emit('living:storm', { id: c.id, at: [c.x, c.z], r: c.r, phase: c.phase }); }
      } else if (c.phase === 'storm') {
        c.strength = c.most;
        if (c.t >= c.life) { c.phase = 'passing'; c.t = 0; bus.emit('living:storm', { id: c.id, at: [c.x, c.z], r: c.r, phase: c.phase }); }
      } else {
        c.strength = c.most * (1 - smoothstep(0, 1, c.t / STORM.fade));
        if (c.t >= STORM.fade) c.gone = true;
      }
      c.flash *= Math.exp(-dt * 6.5);
      if (c.gone) continue;

      const k = under(c, me[0], me[2]);
      gloom = Math.max(gloom, k);
      rain = Math.max(rain, smoothstep(c.r * 0.95, c.r * 0.35, Math.hypot(me[0] - c.x, me[2] - c.z)) * c.strength * (c.phase === 'gathering' ? smoothstep(0.6, 1, c.t / STORM.gather) : 1));
      if (c.phase === 'passing') rainbow = Math.max(rainbow, smoothstep(c.r * 2.4, c.r * 1.2, Math.hypot(me[0] - c.x, me[2] - c.z)) * smoothstep(0.1, 0.5, c.t / STORM.fade));

      if (c.strength > 0.25 && (c.nextFlicker -= dt) <= 0) {
        c.nextFlicker = rng.range(...STORM.flicker) / c.strength;
        flicker(c, rng.range(0.45, 0.9));
      }
      if (c.strength > 0.55 && (c.nextBolt -= dt) <= 0) {
        c.nextBolt = rng.range(...STORM.bolt.every) / c.strength;
        const p = pick(c);
        if (p) {
          const mark = hazards.warn({
            kind: 'bolt', at: p.at, radius: STORM.bolt.radius, warn: STORM.bolt.warn, colour: ARC, aloft: p.aloft,
            land: (h) => strike(c, { ...p, at: h.at }),
          });
          if (p.aimed) {
            mark.aimed = true;
            voice.say(p.aloft ? 'Your feathers lift: the sky has found you' : 'The air prickles: move', { now: true, keep: 1.4 });
            audio.charge();
          }
        } else {
          // Too far for the land to be known: it is seen to fall, and that is all.
          const a = rng() * TAU, d = Math.sqrt(rng()) * c.r * 0.8;
          const at = [c.x + Math.cos(a) * d, 0, c.z + Math.sin(a) * d];
          if (!help.known(at[0], at[2])) show(c, at, help.far(at[0], at[2]), 0.8);
          else flicker(c, 1);
        }
      }
    }
    for (let i = cells.length - 1; i >= 0; i--) {
      if (!cells[i].gone) continue;
      bus.emit('living:storm', { id: cells[i].id, at: [cells[i].x, cells[i].z], r: cells[i].r, phase: 'gone' });
      cells.splice(i, 1);
    }
    weather.ruled = { gloom, rain, rainbow };
  }

  return {
    STORM,
    brew, over, nearest, step,
    cells,
    /** Each storm as a mass of cloud for the sky's own painter (skymass.js). */
    masses() {
      return cells.map((c) => {
        const grown = c.phase === 'gathering' ? smoothstep(0, 1, c.t / STORM.gather) : 1;
        return {
          kind: 0, seed: c.seed, x: c.x, y: c.base, z: c.z,
          r: c.r * (0.55 + 0.45 * grown), tall: c.tall * (0.4 + 0.6 * grown),
          density: c.phase === 'passing' ? clamp(c.strength / c.most * 1.4) : smoothstep(0, 0.3, c.t / STORM.gather + (c.phase === 'gathering' ? 0 : 1)),
          lean: [wx * c.r * 0.6, wz * c.r * 0.6], glow: 0,
          // A young storm is a heap of cloud; its crown spreads into an anvil as it comes of age.
          crown: c.phase === 'gathering' ? smoothstep(0.45, 1, c.t / STORM.gather) : 1,
          rain: c.phase === 'gathering' ? smoothstep(0.6, 1, c.t / STORM.gather) : c.phase === 'passing' ? clamp(c.strength / c.most) : 1,
          flash: [c.flashAt[0], c.flashAt[1], c.flashAt[2], c.flash],
        };
      });
    },
    /** What stands on the horizon, for the almanac. */
    abroad: () => cells.map((c) => ({ what: c.phase === 'passing' ? 'A storm, blowing out' : c.phase === 'gathering' ? 'A storm, building' : 'A storm', at: [c.x, c.z] })),
    get tally() { return { made, bolts, felled, lit }; },
  };
}
