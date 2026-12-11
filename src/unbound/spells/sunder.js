// Sunder: the earth split where the eye looks.
//
// The ground there glows from under and shakes. Then it opens: a pit where the blow falls, and
// from it cracks that race out four hundred metres, each wandering and forking, fire showing in
// them, dust thrown up where their tips run, and the ground between them broken into plates
// heaved and tilted each its own way. What stands over a crack as it opens is thrown.
// One edit of kind 'sunder' (src/world/edits.js), brought on by its `grow`: one slot of the world's 128.
import { createAct } from './acts.js';
import { HUE, end } from './air.js';
import { sunderArms } from '../../world/edits.js';
import { TAU, V } from '../../core/math.js';

export const SUNDER = {
  id: 'sunder', key: 'Digit6', name: 'Sunder', says: 'Sunder: split the earth where you look',
  kind: 'sunder',
  digs: true,
  whole: [['grow', 1]],
  near: 300,
  warn: 1.15,          // s from the key to the ground opening: nothing is hurt before
  blow: 1.15,          // s from the key to its great blow: the ground opens at once
  gap: 0.27,           // s between one reach of the cracks and the next
  steps: [0.16, 0.3, 0.46, 0.63, 0.81, 1],    // how much of it is open at each
  cool: 14,
  r: 420, deep: 58, arms: 7, heave: 16, half: 17,
  radius: 420,         // how far it hurts, m
  reach: 420,          // how far from its middle the land may change, m
  damage: 300, fling: 40, lift: 46,
};
const N = SUNDER;

/** @param {any} S @param {any} air @param {{ at: number[] }} target */
export function sunder(S, air, target) {
  const { terrain, fx, audio, game } = S, rng = S.rng('sunder');
  const [x, y0, z] = target.at;
  const want = { kind: 'sunder', at: [x, z], r: N.r, deep: N.deep, arms: N.arms, turn: rng() * TAU, heave: N.heave, half: N.half, grow: 1 };
  const plan = terrain.plan(want);
  if (!plan.ok && plan.why !== terrain.FULL) return { ok: false, why: plan.why };
  const shape = plan.ok ? plan.edit : want, arms = sunderArms(shape);
  const y = Math.max(y0, 0), mid = [x, y, z], lands = N.warn;
  // The ground under where each crack's tip will be at each reach: asked now, not as it opens.
  const tips = N.steps.map((g) => arms.map((a) => [x + a.dir[0] * N.r * g * a.long, z + a.dir[1] * N.r * g * a.long]));
  const high = terrain.query(tips.flat());
  const act = createAct(S, { spell: N.id, at: mid, plan, lands });

  // ---- the warning: fire under the ground, and the ground shaking harder
  air.warning([x, z], N.r, { life: lands, hue: HUE.fire, power: 1.1 });
  air.hush(0.45, { life: lands + 0.04, rise: 0.8, fall: 0.04 });
  const under = air.glow(V.add(mid, [0, 3, 0]), { r: 30, power: 0.6, life: 0, hue: HUE.red });
  let shook = 0;
  act.each((dt) => {
    under.power = 0.6 + 5 * (act.t / lands) ** 2;
    under.r = 30 + 50 * (act.t / lands);
    if ((shook += dt) > 0.12) { shook = 0; fx.shake(0.12 + 0.5 * act.t / lands); }
    return act.t >= lands;
  });
  fx.light(V.add(mid, [0, 8, 0]), { colour: fx.HUES.ember, power: 40, reach: N.r * 0.8, life: lands, rise: lands });
  audio.charge();

  // ---- it opens, a reach at a time
  N.steps.forEach((g, i) => {
    const t = lands + i * N.gap, from = i ? N.steps[i - 1] : 0;
    act.on(t, () => {
      act.land({ grow: g }, { at: [x, z], r: N.r * g + 12 });
      if (i === 0) {
        end(under, 0.3);
        audio.cast({ heavy: true });
        // What is seen of the blow is the pit it falls in, not the reach of the cracks (track 4).
        S.blast({ at: mid, radius: N.r * 0.14, wet: false, fell: false, scorch: false, shock: false, startle: false, sound: false, heavy: false });
        act.strike({ at: mid, radius: N.radius, upto: N.r * g, damage: N.damage, fling: N.fling, lift: N.lift, heavy: true, fright: 2600, fire: true, scorch: false, fx: false, sound: false });
        // Heard at the size of what it hurts (track 4: S.blast's own sound stops at 67 m).
        audio.blast(mid, N.radius / 40);
        fx.scorch(x, z, N.r * 0.12);
        S.time.slow(0.45, 30);
        const up = V.add(mid, [0, 8, 0]);
        air.glow(up, { r: 90, power: 10, life: 0.45, hue: HUE.fire, swell: 1.4 });
        air.shell(up, { r0: 20, r1: N.r * 1.1, life: 1.5, power: 2.2, hue: HUE.fire, thin: 0.1 });
        air.fireball(V.add(mid, [0, 20, 0]), { r0: 26, r1: 80, life: 9, rise: 12, hot: 0.3, smoke: HUE.dust, seed: 2.3 });
        air.front([x, z], { reach: N.r * 1.5, life: N.gap * N.steps.length + 1.6, strength: 1.2, wide: 46, dust: 1 });
        air.column(mid, { r: 44, high: 560, life: 34, climb: 7, thick: 0.95, hue: HUE.dust, fire: 0.7, wait: 0.5 });
        air.heat(act.edit, { glow: 1, life: 50, reach: N.r, own: 0 });
        // A flash over the land and not a light left on it (track 4: for 2 s and more it coloured the whole picture of anyone within its reach).
        fx.light(V.add(mid, [0, 40, 0]), { colour: fx.HUES.ember, power: 200, reach: N.r * 2.4, life: 1.3 });
        fx.debris?.(mid, { n: 110, speed: 80, size: 3.5, kind: 'rock', up: 1, life: 6 });
      } else {
        act.strike({ at: mid, radius: N.radius, beyond: N.r * from, upto: N.r * g, damage: N.damage, fling: N.fling, lift: N.lift, heavy: false, fx: false, sound: false, shock: i === 3, startle: false, scorch: false });
        fx.shake(0.9 - 0.08 * i);
        audio.play('thud', { strength: 1 });
      }
      // Where the tips of the cracks have got to: dust thrown up, and fire under it.
      arms.forEach((a, j) => {
        const k = i * arms.length + j, p = [tips[i][j][0], Math.max(high[k], 0), tips[i][j][1]];
        fx.particles('dust', 16, V.add(p, [0, 2, 0]), { spread: 22, up: 30, size: 2.2, vary: 0.9, life: 2.6, colour: fx.HUES.earth, alpha: 0.95, drag: 0.5, fall: 16, radius: 10 });
        fx.particles('spark', 8, V.add(p, [0, 2, 0]), { spread: 26, up: 34, size: 0.25, life: 1.3, colour: fx.HUES.ember, glow: 3.2, drag: 0.6, fall: 14, radius: 6 });
        if ((i + j) % 3 === 0) air.fireball(V.add(p, [0, 10, 0]), { r0: 12, r1: 44, life: 4.5, rise: 6, hot: 0.14, smoke: HUE.dust, thick: 0.85, seed: k * 0.7 });
        if ((i + j) % 4 === 1) game.living.fire.ignite(p[0], p[2], null, 1);
        // Four of the cracks stand up as curtains of dust with fire at their feet, so that the
        // breaking is seen from the ground as well as from over it.
        if ((i === 1 && j % 2 === 0 && j < 6) || (i === 3 && j === 1)) air.column(p, { r: 24, high: 300, life: 18, climb: 7, thick: 0.9, hue: HUE.dust, fire: 0.9 });
        fx.debris?.(p, { n: 10, speed: 34, size: 2.4, kind: 'earth', up: 0.8, life: 3.5 });
      });
    });
  });
  act.on(lands + 0.6, () => audio.at('thunder', mid, { size: 1 }));
  return { ok: true, act };
}
