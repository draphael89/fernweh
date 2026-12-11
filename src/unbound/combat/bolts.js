// Things in flight: a wizard's bolt, an orb, a feather. Each goes its own way a tick at a time
// and is tried against everyone it could hit along the way it went, so nothing is passed through
// between ticks. The player's and a rival's are the same things thrown by different hands.
//
// A ward may turn one back (services/combat.js damage(): `reflected`): it is then the warder's,
// and goes for whoever threw it.
import { clamp, V } from '../../core/math.js';

/** @param {any} S the shared services */
const TURNED = 0.5;   // s: the least time a bolt turned back by a ward takes to reach whoever threw it
const TURNED_MOST = 30;   // and the most it takes when it does: under a third of a wizard's health

export function createBolts(S) {
  const { combat, fx, audio, terrain, time } = S;
  /** @type {any[]} */
  const flying = [];

  /**
   * @param {{ by: any, who: object, from: number[], dir: number[], speed: number, life: number, radius?: number,
   *   homing?: { c: any, turn: number } | null, pierce?: boolean, hue?: number[], size?: number, light?: number, kind?: string,
   *   hit?: object, onHit?: (res: any, c: any, at: number[], bolt: any) => void, onEnd?: (at: number[], why: string, bolt: any) => void }} b
   */
  function spawn(b) {
    const bolt = {
      radius: 1, homing: null, pierce: false, hue: fx.HUES.arc, size: 1, light: 0, kind: 'bolt', hit: null, onHit: null, onEnd: null,
      ...b, pos: [...b.from], dir: V.norm(b.dir), age: 0, met: new Set(), thrower: b.by, lit: null, done: false, turned: false,
    };
    if (bolt.light > 0) bolt.lit = fx.light(bolt.pos, { colour: bolt.hue, power: bolt.light, reach: 16 + bolt.light * 2 });
    flying.push(bolt);
    return bolt;
  }

  function end(b, at, why) {
    if (b.done) return;
    b.done = true;
    b.lit?.end();
    b.onEnd?.(at, why, b);
  }

  function step(dt) {
    for (let i = flying.length - 1; i >= 0; i--) {
      const b = flying[i];
      if (b.done) { flying.splice(i, 1); continue; }
      b.age += dt;
      const from = [...b.pos];
      // One that seeks its mark bends toward it, and no faster than it can.
      if (b.homing?.c?.alive) {
        const want = V.norm(V.sub(combat.middle(b.homing.c), b.pos)), k = Math.min(1, b.homing.turn * dt);
        b.dir = V.norm(V.lerp(b.dir, want, k));
      }
      b.pos = V.mad(b.pos, b.dir, b.speed * dt);
      let stopped = false;
      for (const f of combat.segment(from, b.pos, b.radius, b.who)) {
        if (b.met.has(f.c.id)) continue;
        b.met.add(f.c.id);
        const res = b.hit ? combat.damage(f.c, { ...b.hit, by: b.by, from, at: f.at, bolt: true }) : { dealt: 0, killed: false, blocked: false };
        if (res.reflected) {
          // Turned back: it is the warder's now, harder than it came, and goes for whoever threw it.
          const back = b.thrower;
          b.by = f.c;
          b.who = { except: f.c };
          b.homing = back?.alive ? { c: back, turn: 6 } : null;
          b.dir = back?.alive ? V.norm(V.sub(combat.middle(back), b.pos)) : V.scale(b.dir, -1);
          b.pos = [...f.at];
          // It comes back slower than it went, so that it can be seen coming and met in its turn:
          // never sooner than half a second, however near the two stand.
          b.speed = Math.min(clamp(b.speed * 0.42, 34, 56), back?.alive ? Math.max(V.dist(f.at, combat.middle(back)) / TURNED, 8) : 56);
          b.life = 3;
          b.age = 0;
          b.met.clear();
          b.met.add(f.c.id);
          b.turned = true;
          b.pierce = false;
          b.onHit = null;
          if (b.hit) b.hit = { ...b.hit, amount: Math.min(b.hit.amount * 1.3, TURNED_MOST), stagger: Math.max(b.hit.stagger ?? 0, 0.9) };
          fx.ring(f.at, { from: 0.3, to: 4.5, life: 0.3, width: 0.5, colour: fx.HUES.white, power: 3, lie: 'wheel', yaw: Math.atan2(b.dir[0], -b.dir[2]) });
          fx.particles('spark', 22, f.at, { spread: 9, up: 3, size: 0.12, life: 0.45, colour: fx.HUES.white, glow: 3.4, drag: 2, fall: 4 });
          audio.play('parry', { perfect: true });
          stopped = true;
          break;
        }
        b.onHit?.(res, f.c, f.at, b);
        if (!b.pierce) { end(b, f.at, 'hit'); stopped = true; break; }
      }
      if (!b.done && !stopped) {
        const ground = Math.max(terrain.height(b.pos[0], b.pos[2]), 0);
        if (b.pos[1] <= ground + 0.15) end(b, [b.pos[0], ground + 0.2, b.pos[2]], 'ground');
        else if (b.age >= b.life) end(b, b.pos, 'spent');
      }
      if (b.done) { flying.splice(i, 1); continue; }
      // What is seen of it: a bright head and a tail of sparks.
      if (b.lit) b.lit.at = [...b.pos];
      const mid = V.lerp(from, b.pos, 0.5);
      fx.particles('spark', b.kind === 'orb' ? 3 : 2, b.pos, { spread: 0.9 * b.size, up: 0.2, size: 0.15 * b.size, life: 0.2, colour: b.hue, glow: 4, drag: 3, fall: 0, radius: 0.12 * b.size });
      fx.particles('spark', 1, mid, { spread: 0.5, up: 0.1, size: 0.1 * b.size, life: 0.32, colour: b.hue, glow: 2.6, drag: 2, fall: 0.6 });
      if (b.kind === 'orb') fx.particles('flame', 1, b.pos, { spread: 0.6, up: 0.2, size: 0.9 * b.size, life: 0.16, colour: b.hue, alpha: 0.85, glow: 3.6, drag: 2, fall: 0, grow: -1 });
    }
  }

  return {
    spawn, step,
    get flying() { return flying; },
    /** A thing in flight that will reach `c` within `within` seconds, thrown by someone else, or null. @param {any} c @param {number} within */
    incoming(c, within = 0.3) {
      const m = combat.middle(c);
      for (const b of flying) {
        if (b.done || b.by === c) continue;
        const to = V.sub(m, b.pos), far = V.len(to);
        if (far / b.speed > within || V.dot(to, b.dir) / Math.max(far, 0.01) < 0.9) continue;
        return b;
      }
      return null;
    },
    /** Everything in flight inside a cone is thrown back the way the cone goes, and is `by`'s now. Returns how many. */
    deflect(apex, dir, range, half, by) {
      let n = 0;
      for (const b of flying) {
        if (b.done || b.by === by) continue;
        const to = V.sub(b.pos, apex), far = V.len(to);
        if (far > range || Math.acos(clamp(V.dot(to, dir) / Math.max(far, 0.01), -1, 1)) > half) continue;
        const back = b.thrower;
        b.by = by;
        b.who = { except: by };
        b.homing = back?.alive ? { c: back, turn: 5 } : null;
        b.dir = back?.alive ? V.norm(V.sub(combat.middle(back), b.pos)) : [...dir];
        b.age = 0;
        b.met.clear();
        b.turned = true;
        n++;
      }
      return n;
    },
    clear() { for (const b of flying) { b.done = true; b.lit?.end(); } flying.length = 0; },
    get now() { return time.now; },
  };
}
