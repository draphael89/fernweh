// What the cataclysms put in the air and lay on the ground that is not the land itself, kept
// here by age and handed to the veil (view.js) as one scene a frame: balls of fire turning to
// smoke, flashes, shells going out, stars and bombs on their way down, lightning, columns of
// ash, the funnel, the Maw, warnings, fronts over the ground, and the glow of rock still hot.
//
// Everything is aged by the world's own ticks, so a freeze holds a fireball as it holds the
// rest, and a photograph finds it where it was. Nothing here hurts anything or changes the land.
import { ORB, PILLAR, MARK, MOST } from './view.js';
import { rowsOf, metaOf } from '../../world/edits.js';
import { clamp, lerp, smoothstep } from '../../core/math.js';

export const HUE = {
  smoke: [0.26, 0.235, 0.22], ash: [0.4, 0.38, 0.37], dust: [0.62, 0.53, 0.42], storm: [0.3, 0.32, 0.37],
  star: [1.0, 0.86, 0.6], fire: [1.0, 0.5, 0.16], white: [1.0, 0.96, 0.88], arc: [0.62, 0.8, 1.0],
  void: [0.6, 0.3, 1.0], gold: [1.0, 0.82, 0.42], red: [1.0, 0.22, 0.08],
};

const ease = (k) => 1 - (1 - k) * (1 - k) * (1 - k);

export function createAir() {
  /** @type {any[][]} */
  const [balls, glows, shells, streaks, bolts, columns, funnels, maws, marks, heats, hushes] = Array.from({ length: 11 }, () => []);
  const lists = [balls, glows, shells, streaks, bolts, columns, funnels, maws, marks, heats, hushes];
  const add = (list, o) => { o.age = -(o.wait ?? 0); list.push(o); return o; };

  const air = {
    /** A ball of fire that swells, rises and turns to smoke. r0 to r1 metres over `life` seconds. */
    fireball: (at, { r0 = 4, r1 = 30, life = 6, rise = 6, hot = 0.3, smoke = HUE.smoke, thick = 1, seed = 0, wait = 0 } = {}) => add(balls, { at: [...at], r0, r1, life, rise, hot, smoke, thick, seed, wait }),
    /** A light with no body, gone in `life` seconds (or held, if `life` is 0, until end()). */
    glow: (at, { r = 20, power = 4, life = 0.5, hue = HUE.white, rise = 0, wait = 0, swell = 0 } = {}) => add(glows, { at: [...at], r, power, life, hue, rise, wait, swell, held: !life }),
    /** A shell of light going out from a point: the burst. */
    shell: (at, { r0 = 1, r1 = 200, life = 0.8, power = 3, thin = 0.14, hue = HUE.white, wait = 0 } = {}) => add(shells, { at: [...at], r0, r1, life, power, thin, hue, wait }),
    /** Something coming down: its head goes from `from` to `to` in `life` seconds, its tail behind it. */
    streak: (from, to, { life = 0.6, w = 3, power = 6, hue = HUE.star, tail = 0.45, head = 0, wait = 0 } = {}) => add(streaks, { from: [...from], to: [...to], life, w, power, hue, tail, head, wait }),
    /** Lightning between two points. */
    bolt: (a, b, { life = 0.3, w = 1.6, power = 9, hue = HUE.arc, seed = 1, wait = 0 } = {}) => add(bolts, { a: [...a], b: [...b], life, w, power, hue, seed: 1 + (Math.abs(seed) % 97), wait }),
    /** A column of smoke, ash or dust that climbs for `climb` seconds and thins out at the end of its life. */
    column: (at, { r = 40, high = 400, life = 30, climb = 4, thick = 1, hue = HUE.smoke, fire = 0, wait = 0 } = {}) => add(columns, { at: [...at], r, high, life, climb, thick, hue, fire, wait }),
    /** The funnel of a storm: held until end(), moved by writing its `at`. */
    funnel: (at, { r = 60, high = 700, thick = 1, hue = HUE.storm } = {}) => add(funnels, { at: [...at], r, high, thick, hue, life: 0, held: true, fade: 1 }),
    /** The Maw: held until end(); its `r` and `power` are written as it grows. */
    maw: (at, { r = 10, power = 1, hue = HUE.void } = {}) => add(maws, { at: [...at], r, power, hue, life: 0, held: true }),
    /** A ring closing on ground about to be struck, over `life` seconds. at: [x, z]. */
    warning: (at, r, { life = 1, hue = HUE.gold, power = 1, wait = 0 } = {}) => add(marks, { kind: MARK.warning, at: [at[0], at[1]], r, life, hue, power, wait }),
    /** A front going out over the ground to `reach` metres, dust behind it. at: [x, z]. */
    front: (at, { reach = 400, life = 3, strength = 1, wide = 40, dust = 1, hue = HUE.dust, power = 1, wait = 0 } = {}) => add(marks, { kind: MARK.front, at: [at[0], at[1]], r: reach, life, strength, wide, dust, hue, power, wait }),
    /** A path marked on the ground from a to b ([x, z] each), `half` to each side, until end(). */
    path: (a, b, half, { hue = HUE.arc, power = 1 } = {}) => add(marks, { kind: MARK.path, at: [a[0], a[1]], to: [b[0], b[1]], r: half, life: 0, held: true, hue, power, got: 1 }),
    /**
     * Rock still hot where an edit was cut: `edit()` gives the edit as it now stands (it may
     * still be changing), and the glow goes out over `life` seconds.
     */
    heat: (edit, { glow = 1, life = 40, reach = 400, own = 1, to = own, flow = 0, wait = 0 } = {}) => {
      const h = add(heats, { edit, glow, life, reach, own, to, flow, wait });
      while (heats.length > MOST.heats) heats.shift();
      return h;
    },
    /** The day dimmed: `amount` (0 to 1), coming on over `rise` seconds and gone `life` seconds after it began. */
    hush: (amount, { life = 1, rise = 0.3, fall = 0.2 } = {}) => add(hushes, { amount, life, rise, fall }),

    get busy() { return lists.some((l) => l.length > 0); },
    clear() { for (const l of lists) l.length = 0; },

    step(dt) {
      for (const list of lists) {
        for (let i = list.length - 1; i >= 0; i--) {
          const o = list[i];
          o.age += dt;
          if (o.rise && o.age > 0 && list !== hushes) o.at[1] += o.rise * dt * (list === balls ? 1 - 0.6 * clamp(o.age / o.life) : 1);
          if (o.ended) {
            o.fade = (o.fade ?? 1) - dt / (o.out || 0.4);
            if (o.fade <= 0) list.splice(i, 1);
          } else if (!o.held && o.age >= o.life) list.splice(i, 1);
        }
      }
    },

    /** What there is to show: the veil's scene, or null for nothing. */
    scene() {
      if (!air.busy) return null;
      const sc = { orbs: [], beams: [], pillars: [], marks: [], heats: [], hush: 0 };
      for (const o of balls) {
        if (o.age < 0) continue;
        const k = clamp(o.age / o.life), r = lerp(o.r0, o.r1, ease(Math.min(k * 1.6, 1)));
        const heat = Math.pow(clamp(1 - k / o.hot), 1.4), thick = o.thick * (1 - smoothstep(0.45, 1, k));
        sc.orbs.push({ at: o.at, r, how: [ORB.fire, heat, o.seed, thick], hue: [...o.smoke, 1] });
      }
      for (const o of glows) {
        if (o.age < 0) continue;
        const k = o.held ? 0 : clamp(o.age / o.life), fade = (o.fade ?? 1) * (1 - k) * (1 - k);
        sc.orbs.push({ at: o.at, r: o.r * (1 + o.swell * k), how: [ORB.glow, o.power * fade, 0, 0], hue: [...o.hue, 1] });
      }
      for (const o of shells) {
        if (o.age < 0) continue;
        const k = clamp(o.age / o.life);
        sc.orbs.push({ at: o.at, r: lerp(o.r0, o.r1, ease(k)), how: [ORB.shell, o.power * (1 - k) * (1 - k), o.thin, 0], hue: [...o.hue, 1] });
      }
      for (const o of maws) sc.orbs.push({ at: o.at, r: o.r, how: [ORB.dark, o.power * (o.fade ?? 1), o.age, 0], hue: [...o.hue, 1] });
      for (const o of streaks) {
        if (o.age < 0) continue;
        const k = clamp(o.age / o.life), head = [0, 1, 2].map((i) => lerp(o.from[i], o.to[i], k)), tail = [0, 1, 2].map((i) => lerp(o.from[i], o.to[i], Math.max(k - o.tail, 0)));
        sc.beams.push({ a: tail, b: head, w: o.w, power: o.power, hue: o.hue, seed: 0 });
        if (o.head > 0) sc.orbs.push({ at: head, r: o.head, how: [ORB.glow, o.power * 0.5, 0, 0], hue: [...o.hue, 1] });
      }
      for (const o of bolts) {
        if (o.age < 0) continue;
        const k = clamp(o.age / o.life), flick = 0.55 + 0.45 * Math.sin(o.age * 90 + o.seed);
        sc.beams.push({ a: o.a, b: o.b, w: o.w, power: o.power * (1 - k) * flick, hue: o.hue, seed: o.seed });
      }
      for (const o of columns) {
        if (o.age < 0) continue;
        const k = clamp(o.age / o.life), up = 0.12 + 0.88 * ease(clamp(o.age / o.climb));
        sc.pillars.push({ at: o.at, r: o.r * (0.6 + 0.4 * up), high: o.high * up, kind: PILLAR.column, age: o.age, thick: o.thick * (1 - smoothstep(0.6, 1, k)) * smoothstep(0, 0.4, o.age), hue: [...o.hue, o.fire * (1 - smoothstep(0.2, 0.7, k))] });
      }
      for (const o of funnels) sc.pillars.push({ at: o.at, r: o.r, high: o.high, kind: PILLAR.funnel, age: o.age, thick: o.thick * (o.fade ?? 1) * smoothstep(0, 0.8, o.age), hue: [...o.hue, 0] });
      // The newest marks first: there is room for six.
      for (let i = marks.length - 1; i >= 0; i--) {
        const o = marks[i];
        if (o.age < 0) continue;
        const k = o.held ? 0 : clamp(o.age / o.life), fade = o.fade ?? 1;
        if (o.kind === MARK.warning) sc.marks.push({ at: o.at, r: o.r, kind: o.kind, how: [k, o.age, 0, 0], hue: o.hue, power: o.power * fade });
        else if (o.kind === MARK.front) sc.marks.push({ at: o.at, r: o.r, kind: o.kind, how: [o.r * ease(k), o.strength * (1 - k) * (1 - k), o.wide * (1 + 2 * k), o.dust], hue: o.hue, power: o.power });
        else sc.marks.push({ at: o.at, r: o.r, kind: o.kind, how: [o.got, o.age, o.to[0], o.to[1]], hue: o.hue, power: o.power * fade });
      }
      for (let i = heats.length - 1; i >= 0; i--) {
        const o = heats[i], e = o.edit();
        if (o.age < 0 || !e) continue;
        const k = clamp(o.age / o.life), [A, B] = rowsOf(e), C = metaOf(e);
        sc.heats.push({ rows: [A, B, C], kind: C[0], glow: o.glow * Math.pow(1 - k, 1.6), reach: o.reach, own: o.flow > 0 ? lerp(o.own, o.to, clamp(o.age / o.flow)) : o.own });
      }
      for (const o of hushes) {
        const up = o.rise > 0 ? clamp(o.age / o.rise) : 1, down = o.fall > 0 ? clamp((o.life - o.age) / o.fall) : 1;
        sc.hush = Math.max(sc.hush, o.amount * up * down);
      }
      return sc;
    },
  };
  return air;
}

/** Ends a held thing (a funnel, the Maw, a path, a held glow): it fades over `out` seconds. */
export function end(o, out = 0.4) {
  if (o && !o.ended) { o.ended = true; o.out = out; o.fade = o.fade ?? 1; }
}
