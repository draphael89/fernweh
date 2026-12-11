// Pyre: a mountain of fire raised where the eye looks.
//
// The ground there glows and shakes. Then it bursts, and a mountain comes up out of it: a cone
// most of a kilometre across that climbs three hundred and sixty metres in six seconds, shaking the world
// the whole way, with fire in its throat and a column of ash going up from it. As it climbs it
// throws burning rock over the country round it, each a blast where it comes down. When it
// stands, fire runs out over the low side of its lip and down its gullies for a minute.
// One edit of kind 'cone' (src/world/edits.js), brought on by its `grow`: one slot of the world's 128.
import { createAct } from './acts.js';
import { HUE, end } from './air.js';
import { shiftOf } from '../../world/edits.js';
import { TAU, V, lerp } from '../../core/math.js';

export const PYRE = {
  id: 'pyre', key: 'Digit8', name: 'Pyre', says: 'Pyre: raise a mountain of fire where you look',
  kind: 'cone',
  digs: false,         // it raises the land: the sea is nothing to it
  whole: [['grow', 1]],
  near: 600,           // m: its foot never comes to its caster's feet
  warn: 1.2,           // s from the key to the ground bursting: nothing is hurt before
  blow: 1.2,           // s from the key to its great blow, which is that
  rise: 5.6,           // s the mountain takes to stand
  steps: [0.07, 0.17, 0.28, 0.4, 0.52, 0.64, 0.76, 0.88, 1],   // how much of it stands at each heave
  cool: 20,
  r: 460, high: 480, throat: 0.15, gullies: 9, pit: 0.22,   // (its lip stands at 0.75 of `high`)
  radius: 570,         // how far it hurts, m: no bomb's blast reaches farther from its middle
  reach: 460,
  damage: 340, fling: 44, lift: 70,
  bombs: 13,           // burning rocks thrown as it climbs
  bomb: { radius: 44, damage: 150, fling: 30, from: 0.3, to: 1.1 },   // each one's blast, and where they fall, in r
};
const N = PYRE;

/** @param {any} S @param {any} air @param {{ at: number[] }} target */
export function pyre(S, air, target) {
  const { terrain, fx, audio, game } = S, rng = S.rng('pyre');
  const [x, y0, z] = target.at;
  const want = { kind: 'cone', at: [x, z], r: N.r, high: N.high, throat: N.throat, turn: rng() * TAU, gullies: N.gullies, pit: N.pit, grow: 1 };
  const plan = terrain.plan(want);
  if (!plan.ok && plan.why !== terrain.FULL) return { ok: false, why: plan.why };
  const y = Math.max(y0, 0), mid = [x, y, z], lands = N.warn, gap = N.rise / (N.steps.length - 1);
  const act = createAct(S, { spell: N.id, at: mid, plan, lands });
  // How high its lip stands over the old ground when `g` of it is there, and where its fire is.
  const lip = (g) => N.high * g * (1 - N.throat) ** 1.75;
  const mouth = (g) => [x, y + lip(g), z];
  let grown = 0;
  // Where the burning rocks will fall, and the ground there: asked now, not as they fall.
  const falls = Array.from({ length: N.bombs }, (_, i) => {
    const a = i * 2.4 + rng() * 0.9, d = N.r * lerp(N.bomb.from, N.bomb.to, rng());
    return { x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, t: 1.5 + 0.8 * rng(), up: 90 + 130 * rng() };
  });
  const under = terrain.query(falls.map((f) => [f.x, f.z]));

  // ---- the warning: fire under the ground, and the ground shaking harder
  air.warning([x, z], N.r * 0.6, { life: lands, hue: HUE.fire, power: 1.2 });
  air.hush(0.5, { life: lands + 0.04, rise: 0.8, fall: 0.04 });
  const glow = air.glow(V.add(mid, [0, 4, 0]), { r: 30, power: 0.6, life: 0, hue: HUE.red });
  let shook = 0;
  act.each((dt) => {
    const t = act.t, k = Math.min(t / lands, 1);
    if (t < lands) { glow.power = 0.6 + 6 * k * k; glow.r = 30 + 60 * k; } else {
      // The fire in its throat, climbing with the mountain.
      glow.at = V.add(mouth(grown), [0, -6, 0]);
      glow.r = 40 + 50 * grown;
      glow.power = 5 + 2 * Math.sin(t * 9);
    }
    if ((shook += dt) > 0.12) { shook = 0; fx.shake(t < lands ? 0.12 + 0.5 * k : 0.55); }
    return t >= lands + N.rise + 0.4;
  });
  fx.light(V.add(mid, [0, 8, 0]), { colour: fx.HUES.ember, power: 40, reach: N.r, life: lands, rise: lands });
  audio.charge();

  // ---- it bursts, and climbs a heave at a time
  N.steps.forEach((g, i) => {
    act.on(lands + i * gap, () => {
      const foot = N.r * (0.4 + 0.6 * g);
      act.land({ grow: g }, { at: [x, z], r: foot + 12 }, () => { grown = g; });
      const top = mouth(g);
      if (i === 0) {
        audio.cast({ heavy: true });
        // What is seen of the ground bursting is the size of that burst, not of how far it hurts (track 4).
        S.blast({ at: mid, radius: 100, wet: false, fell: false, scorch: false, shock: false, startle: false, sound: false, heavy: false });
        act.strike({ at: mid, radius: N.radius, upto: N.r * 0.45, damage: N.damage, fling: N.fling, lift: N.lift, heavy: true, fright: 3000, fire: true, scorch: false, fx: false, sound: false });
        // Heard at the size of what it hurts (track 4: S.blast's own sound stops at 67 m).
        audio.blast(mid, N.radius / 40);
        act.front({ at: mid, radius: N.radius, from: N.r * 0.45, life: 0.9, damage: N.damage, fling: N.fling });
        S.time.slow(0.45, 30);
        air.glow(V.add(mid, [0, 20, 0]), { r: 110, power: 11, life: 0.45, hue: HUE.fire, swell: 1.5 });
        air.shell(V.add(mid, [0, 10, 0]), { r0: 20, r1: N.r * 1.3, life: 1.4, power: 2.4, hue: HUE.fire, thin: 0.1 });
        air.fireball(V.add(mid, [0, 30, 0]), { r0: 40, r1: 130, life: 8, rise: 34, hot: 0.4, smoke: HUE.smoke, thick: 1.1, seed: 4.1 });
        air.front([x, z], { reach: N.r * 1.9, life: N.rise + 1, strength: 1.2, wide: 50, dust: 1 });
        air.column(mid, { r: 60, high: 640, life: N.rise + 5, climb: 2.6, thick: 1.0, hue: HUE.ash, fire: 0.9 });
        air.heat(act.edit, { glow: 1, life: 90, reach: N.r, own: 0.2, to: 0.95, flow: 30 });
        // A flash over the land and not a light left on it (track 4: for 2 s and more it coloured the whole picture of anyone within its reach).
        fx.light(V.add(mid, [0, 60, 0]), { colour: fx.HUES.ember, power: 220, reach: N.r * 2.6, life: 1.3 });
        fx.debris?.(mid, { n: 120, speed: 90, size: 4, kind: 'rock', up: 110, life: 6 });
      } else {
        // What stands on it as it heaves is thrown up with it.
        act.strike({ at: mid, radius: foot, damage: 46, fling: 10, lift: 30, heavy: false, fx: false, sound: false, shock: false, startle: false, scorch: false });
        audio.play('thud', { strength: 1 });
        fx.light(top, { colour: fx.HUES.ember, power: 90, reach: N.r * 1.6, life: gap * 1.4 });
        if (i % 2 === 0) air.fireball(V.add(top, [0, 16, 0]), { r0: 26, r1: 80 + 40 * g, life: 6, rise: 30, hot: 0.35, smoke: HUE.smoke, thick: 1.0, seed: i * 1.7 });
        fx.particles('spark', 26, V.add(top, [0, 6, 0]), { spread: 40, up: 70, size: 0.5, life: 2.2, colour: fx.HUES.ember, glow: 3.4, drag: 0.3, fall: 22, radius: 14 });
        fx.particles('dust', 22, V.add(top, [0, 4, 0]), { spread: 46, up: 30, size: 4, vary: 0.9, life: 3, colour: fx.HUES.smoke, alpha: 0.9, drag: 0.5, fall: 6, radius: 30 });
      }
    });
  });

  // ---- burning rock thrown over the country round it
  falls.forEach((f, i) => {
    act.on(lands + 0.35 + i * (N.rise + 0.9) / N.bombs, () => {
      const from = V.add(mouth(grown), [0, 8, 0]);
      // It comes down on the mountain as it will stand by then.
      const then = N.steps[Math.min(Math.max(Math.floor((act.t + f.t - lands) / gap), 0), N.steps.length - 1)];
      const e = act.edit(), to = [f.x, Math.max(under[i], 0) + (e ? shiftOf({ ...e, grow: then }, f.x, f.z, 4)[0] : 0), f.z];
      const rock = air.glow(from, { r: 9, power: 7, life: 0, hue: HUE.fire });
      let u = 0, trail = 0;
      act.each((dt) => {
        u = Math.min(u + dt / f.t, 1);
        rock.at = [lerp(from[0], to[0], u), lerp(from[1], to[1], u) + f.up * 4 * u * (1 - u), lerp(from[2], to[2], u)];
        if ((trail += dt) > 0.05) { trail = 0; fx.particles('spark', 3, rock.at, { spread: 2.5, up: 1, size: 0.7, life: 0.7, colour: fx.HUES.ember, glow: 3, drag: 1.2, fall: 3 }); }
        if (u < 1) return false;
        end(rock, 0.1);
        // Its blast is its own to show: a blast's burst flashes the whole picture, and thirteen
        // of those a kilometre off would be a strobe.
        act.strike({ at: to, radius: N.bomb.radius, damage: N.bomb.damage, fling: N.bomb.fling, heavy: false, fx: false, shock: false, startle: false, fire: true });
        const up = V.add(to, [0, 3, 0]);
        air.fireball(V.add(to, [0, 8, 0]), { r0: 8, r1: 38, life: 2.6, rise: 9, hot: 0.34, smoke: HUE.smoke, thick: 0.9, seed: i * 0.9 });
        fx.particles('flame', 70, up, { spread: 20, up: 18, size: 4, life: 0.9, colour: fx.HUES.ember, alpha: 0.9, grow: 3.5, glow: 3.2, drag: 1.5, fall: -2, radius: 12 });
        fx.particles('spark', 120, up, { spread: 44, up: 32, size: 0.3, life: 1.6, colour: fx.HUES.gold, glow: 3.4, drag: 0.7, fall: 13, radius: 8 });
        fx.particles('dust', 80, up, { spread: 28, up: 30, size: 2.2, vary: 0.9, life: 2.6, colour: fx.HUES.earth, alpha: 0.95, drag: 0.45, fall: 15, radius: 18 });
        fx.shockwave(up, { reach: 190, life: 0.8, strength: 0.8 });
        fx.shake(0.25);
        fx.light(V.add(to, [0, 10, 0]), { colour: fx.HUES.ember, power: 70, reach: 260, life: 1.0 });
        if (i % 2 === 0) game.living.fire.ignite(to[0], to[2], null, 1);
        fx.debris?.(to, { n: 18, speed: 40, size: 2.4, kind: 'rock', up: 30, life: 3.5 });
        fx.fire?.(to, { radius: 18, life: 9, power: 1 });
        return true;
      });
    });
  });

  // ---- it stands: the fire goes out of the ground glow and into the plume
  act.on(lands + N.rise + 0.3, () => {
    end(glow, 1.2);
    const top = mouth(1);
    air.glow(V.add(top, [0, 10, 0]), { r: 130, power: 9, life: 0.6, hue: HUE.fire, swell: 1.3 });
    air.fireball(V.add(top, [0, 30, 0]), { r0: 50, r1: 170, life: 11, rise: 40, hot: 0.4, smoke: HUE.smoke, thick: 1.15, seed: 8.6 });
    air.column(V.add(top, [0, -20, 0]), { r: 64, high: 1300, life: 70, climb: 9, thick: 1.05, hue: HUE.smoke, fire: 1 });
    fx.shake(1.2);
    fx.light(V.add(top, [0, 40, 0]), { colour: fx.HUES.ember, power: 260, reach: N.r * 3, life: 3 });
    audio.at('thunder', top, { size: 1 });
    fx.fire?.(top, { radius: 60, life: 40, power: 2 });
  });
  return { ok: true, act };
}
