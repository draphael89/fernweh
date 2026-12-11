// Starfall: the stars called down on the ground the eye looks at.
//
// The day dims and a star stands over the place while a ring closes on it. Then the lesser
// stars come, one after another, each leaving its own crater round about; a breath of quiet;
// and the great one, which leaves a crater three hundred metres from lip to lip with a peak
// thrown back up in its middle, rays of thrown rock over burnt ground, the forest gone for six
// hundred metres, a ball of fire that climbs into a column of smoke, and rock that glows for a
// minute after. One edit of kind 'impact' (src/world/edits.js): one slot of the world's 128.
import { createAct } from './acts.js';
import { HUE, end } from './air.js';
import { impactPits, IMPACT_REACH } from '../../world/edits.js';
import { TAU, V } from '../../core/math.js';

export const STARFALL = {
  id: 'starfall', key: 'Digit5', name: 'Starfall', says: 'Starfall: call the stars down on what you look at',
  kind: 'impact',      // the edit it leaves (src/world/edits.js)
  digs: true,          // it goes down into the land: the sea rule is its to keep
  whole: [['shown', 'n'], ['main', 1]],   // what its edit holds when all of it is in the land
  near: 260,           // m: it never falls nearer its caster than this, however low the eye looks
  warn: 1.3,           // s from the key to the first of the lesser stars: nothing is hurt before
  blow: 1.3 + 0.24 * 7 + 0.95,   // s from the key to the great one (warn + gap * (n - 1) + beat)
  gap: 0.24,           // s between them
  beat: 0.95,          // s of quiet after the last of them, before the great one
  cool: 12,            // s before it may be cast again
  r: 150, deep: 64, rim: 20, peak: 0.2, n: 8,
  radius: 330,         // how far the great blow hurts, m: nothing is hurt farther from its middle
  reach: 150 * IMPACT_REACH,   // how far from its middle the land may change, m
  damage: 480, fling: 74,
  lesser: { damage: 170, fling: 36, reach: 2.3 },     // reach: how far each hurts, in its own crater's radii
  high: 1500,          // how high they are first seen, m
};
const N = STARFALL;
/** How long after the key the great star lands. */
export const starfallLands = N.warn + N.gap * (N.n - 1) + N.beat;

/**
 * @param {any} S the services @param {any} air the things in the air (air.js)
 * @param {{ at: number[] }} target where the eye looks: [x, y, z]
 * @returns {{ ok: true, act: any } | { ok: false, why: string }}
 */
export function starfall(S, air, target) {
  const { terrain, fx, audio, game } = S, rng = S.rng('starfall');
  const [x, , z] = target.at;
  const want = { kind: 'impact', at: [x, z], r: N.r, deep: N.deep, rim: N.rim, peak: N.peak, turn: rng() * TAU, n: N.n };
  const plan = terrain.plan(want);
  // Held ground, or the sea too near: nothing is cast and the reason is said. A full world is
  // still struck, and keeps its shape.
  if (!plan.ok && plan.why !== terrain.FULL) return { ok: false, why: plan.why };
  const shape = plan.ok ? plan.edit : want, pits = impactPits(shape);
  // Asked once, now, while the warning is on its way: the ground under each star.
  const ys = terrain.query([[x, z], ...pits.map((p) => p.at)]), y = Math.max(ys[0], 0);
  const mid = [x, y, z], lands = starfallLands;
  const act = createAct(S, { spell: N.id, at: mid, plan, lands });

  // They come in over the caster's shoulder, so the eye follows each one down.
  const eye = game.camera.sample(1), f = eye.forward, r = eye.right ?? V.cross(f, eye.up);
  const slant = V.norm([r[0] * 0.55 - f[0] * 0.4, 1.15, r[2] * 0.55 - f[2] * 0.4]);
  const from = (to, k = 1) => V.mad(to, slant, N.high * k);

  // ---- the warning
  air.warning([x, z], N.r, { life: lands, hue: HUE.gold, power: 1.25 });
  air.hush(0.8, { life: lands + 0.04, rise: 1.1, fall: 0.04 });
  const star = air.glow(from(mid, 1.15), { r: 22, power: 0.5, life: 0, hue: HUE.star });
  act.each(() => { star.power = 0.5 + 5 * (act.t / lands) ** 2; return act.t >= lands - 0.9; });
  fx.light(V.add(mid, [0, 12, 0]), { colour: fx.HUES.gold, power: 30, reach: N.r * 1.6, life: lands, rise: lands });
  audio.charge();

  // ---- the lesser stars
  pits.forEach((pit, i) => {
    const t = N.warn + i * N.gap, to = [pit.at[0], Math.max(ys[i + 1], 0), pit.at[1]], reach = pit.r * N.lesser.reach;
    air.streak(from(to, 0.8), to, { life: 0.55, w: 2.6, power: 8, head: 12, wait: t - 0.55 });
    air.warning(pit.at, pit.r, { life: 0.55, hue: HUE.fire, power: 0.9, wait: t - 0.55 });
    act.on(t, () => {
      act.land({ shown: i + 1, main: 0 }, { at: pit.at, r: pit.r * 1.6 + 6 });
      act.strike({ at: to, radius: reach, damage: N.lesser.damage, fling: N.lesser.fling, heavy: false, fx: false, sound: i % 3 === 0, shock: i === 0, startle: i === 0, fire: true });
      const up = V.add(to, [0, 3, 0]);
      air.glow(up, { r: pit.r * 1.1, power: 16, life: 0.4, hue: HUE.white, swell: 1 });
      air.fireball(V.add(to, [0, pit.r * 0.3, 0]), { r0: pit.r * 0.5, r1: pit.r * 1.5, life: 6, rise: 9, hot: 0.3, seed: i * 1.7 });
      fx.light(V.add(to, [0, 10, 0]), { colour: fx.HUES.ember, power: 70, reach: pit.r * 9, life: 0.9 });
      fx.particles('flame', 34, up, { spread: 16, up: 18, size: 4, life: 0.9, colour: fx.HUES.ember, alpha: 0.9, grow: 4, glow: 3.2, drag: 1.5, fall: -2, radius: pit.r * 0.5 });
      fx.particles('dust', 44, up, { spread: 26, up: 34, size: 1.7, vary: 0.9, life: 2.8, colour: fx.HUES.earth, alpha: 0.95, drag: 0.4, fall: 15, radius: pit.r * 0.6 });
      fx.particles('spark', 40, up, { spread: 40, up: 30, size: 0.2, life: 1.5, colour: fx.HUES.gold, glow: 3.4, drag: 0.6, fall: 13, radius: pit.r * 0.3 });
      fx.shake(0.4 + 0.05 * i);
      if (i % 3 !== 0) audio.play('thud', { strength: 0.8 });
      fx.debris?.(to, { n: 22, speed: 42, size: 2.2, kind: 'rock', up: 34, life: 4 });
      fx.fire?.(to, { radius: pit.r, life: 9, power: 0.8 });
    });
  });

  // ---- the great one
  const down = 0.85;
  act.on(lands - down, () => {
    end(star, 0.2);
    audio.cast({ heavy: true });
    // The great star heard coming, from where it will land (track 4's voice).
    audio.whoosh?.(mid, { power: 1.6, seconds: down + 0.3 });
  });
  air.streak(from(mid), mid, { life: down, w: 13, power: 18, head: 80, tail: 0.5, hue: HUE.white, wait: lands - down });
  act.on(lands, () => {
    act.land({ shown: N.n, main: 1 });
    // The middle of it at once; the rest as a front going out past the rim.
    // What is seen of it is the size of the hole, not of how far it hurts (track 4: the fire, the
    // smoke, the wall of dust and the thrown stone of a blast grow with the radius it is told).
    // Seen first, at the same place, so that it is heard and felt at its true size.
    S.blast({ at: mid, radius: N.r, wet: false, fell: false, scorch: false, shock: false, startle: false, sound: false, heavy: false });
    act.strike({ at: mid, radius: N.radius, upto: N.radius * 0.22, damage: N.damage, fling: N.fling, heavy: true, fright: 2600, fx: false, sound: false });
    // Heard at the size of what it hurts (track 4: S.blast's own sound stops at 67 m).
    audio.blast(mid, N.radius / 40);
    act.front({ at: mid, radius: N.radius, from: N.radius * 0.22, life: 1.1, damage: N.damage, fling: N.fling });
    S.time.slow(0.4, 40);
    fx.scorch(x, z, N.r * 1.7);
    const up = V.add(mid, [0, 20, 0]);
    air.glow(up, { r: N.r * 1.1, power: 13, life: 0.45, hue: HUE.white, swell: 1.2 });
    air.shell(up, { r0: N.r * 0.2, r1: N.r * 3.4, life: 1.1, power: 2.4, hue: HUE.star });
    air.fireball(V.add(mid, [0, N.r * 0.25, 0]), { r0: N.r * 0.5, r1: N.r * 1.3, life: 13, rise: 15, hot: 0.34, thick: 1.25, seed: 3.1 });
    air.fireball(V.add(mid, [0, N.r * 0.9, 0]), { r0: N.r * 0.2, r1: N.r * 0.85, life: 11, rise: 26, hot: 0.4, thick: 1.1, seed: 8.3, wait: 0.35 });
    air.front([x, z], { reach: N.r * 5.5, life: 5, strength: 1.3, wide: 55, dust: 1 });
    air.column(mid, { r: N.r * 0.5, high: 950, life: 55, climb: 10, thick: 1.15, hue: HUE.smoke, fire: 1, wait: 1.4 });
    air.heat(act.edit, { glow: 1, life: 60, reach: N.r * IMPACT_REACH, own: 1 });
    // A flash over the land and not a light left on it (track 4: for 2 s and more it coloured the whole picture of anyone within its reach).
    fx.light(V.add(mid, [0, 80, 0]), { colour: fx.HUES.ember, power: 240, reach: N.r * 7, life: 1.3 });
    // What is burning round the rim, where there is anything left to burn.
    for (let k = 0; k < 8; k++) game.living.fire.ignite(x + Math.cos(k * 0.785 + 0.3) * N.r * 1.9, z + Math.sin(k * 0.785 + 0.3) * N.r * 1.9, null, 2);
    fx.debris?.(mid, { n: 170, speed: 115, size: 4.5, kind: 'rock', up: 85, life: 7 });
  });
  act.on(lands + 0.75, () => audio.at('thunder', mid, { size: 1 }));
  return { ok: true, act };
}
