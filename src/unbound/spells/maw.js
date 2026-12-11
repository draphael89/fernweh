// Maw: a mouth opened over the ground the eye looks at, that drinks the world and then bursts.
//
// A black ball hangs there, small at first, the day dimmed round it and a ring of light bent
// about its edge. It grows, and as it grows it drinks: beasts are dragged in over the ground from
// three hundred metres off and lifted into it, trees go down toward it, and the land under it
// is taken away a bowlful at a time, the ground about it wound into a spiral as it is dragged.
// Then it shuts to a point, and for a breath nothing happens. Then it gives everything back at once.
// One edit of kind 'maw' (src/world/edits.js), brought on by its `grow`: one slot of the world's 128.
import { createAct } from './acts.js';
import { HUE, end } from './air.js';
import { MAW_REACH } from '../../world/edits.js';
import { TAU, V, clamp, lerp } from '../../core/math.js';

export const MAW = {
  id: 'maw', key: 'Digit7', name: 'Maw', says: 'Maw: open a mouth that drinks the land, then bursts',
  kind: 'maw',
  digs: true,
  whole: [['grow', 1]],
  near: 260,
  warn: 1.0,           // s from the key to its first bite: nothing is hurt before (what is dragged is not hurt by the dragging)
  blow: 1.0 + 4.6 + 0.45,   // s from the key to the burst (warn + drink + hold)
  drink: 4.6,          // s it drinks for
  hold: 0.45,          // s it is shut before it bursts
  steps: [0.2, 0.4, 0.6, 0.8],   // how much of the bowl is gone at each bite of the land; the burst takes the rest
  cool: 16,
  r: 115, deep: 86, rim: 12, twist: 5, arms: 5,
  high: 64,            // how far above the ground it hangs, m
  pull: 300,           // how far off things are dragged from, m
  radius: 300,         // how far the burst hurts, m: nothing is hurt or dragged farther from its middle
  reach: 115 * MAW_REACH,
  bite: 55, damage: 520, fling: 96,
};
const N = MAW;
/** How long after the key it bursts. */
export const mawBursts = N.warn + N.drink + N.hold;

/** @param {any} S @param {any} air @param {{ at: number[] }} target */
export function maw(S, air, target) {
  const { terrain, fx, audio, combat, player, game } = S, rng = S.rng('maw');
  const [x, y0, z] = target.at;
  const want = { kind: 'maw', at: [x, z], r: N.r, deep: N.deep, rim: N.rim, turn: rng() * TAU, twist: N.twist, arms: N.arms, grow: 1 };
  const plan = terrain.plan(want);
  if (!plan.ok && plan.why !== terrain.FULL) return { ok: false, why: plan.why };
  const y = Math.max(y0, 0), mid = [x, y, z], mouth = [x, y + N.high, z], bursts = mawBursts;
  const act = createAct(S, { spell: N.id, at: mid, plan, lands: N.warn });

  // ---- it opens
  air.warning([x, z], N.r, { life: N.warn, hue: HUE.void, power: 1.2 });
  air.hush(0.5, { life: bursts + 0.05, rise: 1.2, fall: 0.05 });
  const orb = air.maw(mouth, { r: 2, power: 0.2 });
  fx.light(mouth, { colour: fx.HUES.arc, power: 30, reach: N.r * 2, life: N.warn });
  audio.charge();

  // ---- it drinks
  let since = 0, bit = 0, dust = 0;
  act.each((dt) => {
    const t = act.t;
    if (t >= bursts) return true;
    const k = clamp(t / (N.warn + N.drink)), shut = clamp((t - N.warn - N.drink) / N.hold);
    orb.r = lerp(lerp(2, 52, k * k * (3 - 2 * k)), 5, shut * shut);
    orb.power = clamp(t / N.warn) * (1 + 0.6 * shut);
    if (t < N.warn || shut > 0) return false;
    // What stands within its pull is dragged toward it over the ground, harder the nearer it
    // is, and lifted into it at the last.
    if ((since += dt) >= 0.05) {
      since = 0;
      combat.reach(x, z, N.pull + 8);
      // The dragon's parts can be bitten, but its flight is its own. Skip them only for the pull.
      for (const { c } of combat.sphere(mid, N.pull, { except: player.combatant, where: (c) => typeof c.push === 'function' })) {
        const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz) || 1, near = 1 - clamp(d / N.pull);
        const drag = (2.2 + 5.5 * near * near) * (0.4 + 0.6 * k);
        c.push((dx / d) * drag, d < N.r * 0.9 ? 1.6 + 3 * near : 0.25, (dz / d) * drag);
      }
    }
    // And what has come to its mouth is bitten: trees too.
    if ((bit += dt) >= 0.5) {
      bit = 0;
      act.strike({ at: mid, radius: 26 + orb.r * 1.5, damage: N.bite, fling: 0, lift: 9, heavy: false, fx: false, sound: false, shock: false, startle: false, scorch: false });
      audio.play('thud', { strength: 0.5 + 0.5 * k });
      fx.shake(0.2 + 0.4 * k);
    }
    // Earth going up into it.
    if ((dust += dt) >= 0.1) {
      dust = 0;
      const a = rng() * TAU, q = N.r * (0.2 + 0.9 * rng()) * (0.5 + 0.5 * k);
      fx.particles('dust', 9, [x + Math.cos(a) * q, y + 2, z + Math.sin(a) * q], { spread: 5, up: 34 + 30 * k, size: 2.2, vary: 0.8, life: 1.5, colour: fx.HUES.earth, alpha: 0.9, drag: 0.2, fall: -22, radius: 8 });
    }
    return false;
  });
  N.steps.forEach((g, i) => act.on(N.warn + N.drink * (i + 0.6) / N.steps.length, () => act.land({ grow: g }, { at: [x, z], r: N.reach + 10 })));
  act.on(N.warn + 0.2, () => {
    air.heat(act.edit, { glow: 0.9, life: bursts + 45, reach: N.reach, own: 0 });
    fx.vortex?.(mouth, { radius: N.r, height: N.high, life: N.drink, power: 1, kind: 'dark' });
    // The land going into it, heard under the star's own howl (track 4's voice).
    audio.collapse?.(mid, { seconds: N.drink, strength: 0.8 });
  });

  // ---- it shuts, and bursts
  act.on(N.warn + N.drink, () => air.hush(0.9, { life: N.hold + 0.02, rise: N.hold * 0.8, fall: 0.02 }));
  act.on(bursts, () => {
    end(orb, 0.12);
    act.land({ grow: 1 });
    audio.cast({ heavy: true });
    // What is seen of the burst is the size of the bowl, not of how far it hurts (track 4).
    S.blast({ at: mid, radius: N.r * 0.85, wet: false, fell: false, scorch: false, shock: false, startle: false, sound: false, heavy: false, fx: { colour: fx.HUES.arc } });
    act.strike({ at: mid, radius: N.radius, upto: N.radius * 0.3, damage: N.damage, fling: N.fling, heavy: true, fright: 2600, scorch: false, fx: false, sound: false });
    // Heard at the size of what it hurts (track 4: S.blast's own sound stops at 67 m).
    audio.blast(mid, N.radius / 40);
    act.front({ at: mid, radius: N.radius, from: N.radius * 0.3, life: 0.8, damage: N.damage, fling: N.fling });
    S.time.slow(0.4, 40);
    air.glow(mouth, { r: N.r * 1.1, power: 11, life: 0.2, hue: [0.86, 0.72, 1.0], swell: 1.5 });
    air.shell(mouth, { r0: 8, r1: N.r * 4.2, life: 1.0, power: 2.6, hue: HUE.void, thin: 0.1 });
    air.shell(mouth, { r0: 4, r1: N.r * 2.4, life: 1.5, power: 1.4, hue: [0.9, 0.8, 1.0], thin: 0.2, wait: 0.12 });
    air.fireball(V.add(mid, [0, N.high * 0.5, 0]), { r0: N.r * 0.5, r1: N.r * 1.25, life: 11, rise: 12, hot: 0.12, smoke: [0.2, 0.16, 0.3], thick: 1.1, seed: 5.2 });
    air.front([x, z], { reach: N.r * 5, life: 4, strength: 1.2, wide: 44, dust: 1, hue: [0.5, 0.42, 0.5] });
    air.column(mid, { r: N.r * 0.42, high: 620, life: 34, climb: 8, thick: 0.9, hue: [0.3, 0.26, 0.36], fire: 0, wait: 1.2 });
    // A flash over the land and not a light left on it (track 4: for 2 s and more it coloured the whole picture of anyone within its reach).
    fx.light(mouth, { colour: fx.HUES.arc, power: 240, reach: N.r * 7, life: 1.3 });
    fx.debris?.(mouth, { n: 150, speed: 120, size: 4, kind: 'rock', up: 1, life: 7 });
    for (let k = 0; k < 5; k++) game.living.fire.ignite(x + Math.cos(k * 1.257) * N.r * 1.5, z + Math.sin(k * 1.257) * N.r * 1.5, null, 1);
  });
  act.on(bursts + 0.7, () => audio.at('thunder', mid, { size: 1 }));
  return { ok: true, act };
}
