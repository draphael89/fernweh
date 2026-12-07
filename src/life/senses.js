// @ts-check
// Pure spatial hash and sensory queries for the living world (no DOM, no GL).
import { clamp, wrap, bearing } from '../core/math.js';

/** @typedef {import('../types/life.d.ts').SenseActor} SenseActor */
/** @typedef {import('../types/life.d.ts').SenseWorld} SenseWorld */
/** @typedef {import('../types/life.d.ts').DangerHit} DangerHit */

export const BUCKET = 48;

/**
 * Rebuilds the spatial grid from living creatures, player, and companions.
 * @param {Map<number, SenseActor[]>} hash
 * @param {readonly SenseActor[]} creatures
 * @param {SenseActor | null} player
 * @param {readonly SenseActor[]} guests
 */
export function rebuildSpatialHash(hash, creatures, player, guests) {
  hash.clear();
  /** @param {SenseActor} c */
  const add = (c) => {
    const k = (Math.floor(c.x / BUCKET) << 16) ^ (Math.floor(c.z / BUCKET) & 0xffff);
    let cell = hash.get(k);
    if (!cell) hash.set(k, (cell = []));
    cell.push(c);
  };
  for (const c of creatures) if (!c.gone) add(c);
  if (player) add(player);
  for (const g of guests) add(g);
}

/**
 * Visits every actor within radius `r` of `(x, z)` (with vertical distance for diving dolphins when `y !== null`).
 * @param {Map<number, SenseActor[]>} hash
 * @param {number} x
 * @param {number} z
 * @param {number} r
 * @param {(actor: any, distSq: number) => void} fn
 * @param {number | null} [y]
 */
export function queryNear(hash, x, z, r, fn, y = null) {
  const x0 = Math.floor((x - r) / BUCKET), x1 = Math.floor((x + r) / BUCKET);
  const z0 = Math.floor((z - r) / BUCKET), z1 = Math.floor((z + r) / BUCKET);
  const r2 = r * r;
  for (let i = x0; i <= x1; i++) {
    for (let j = z0; j <= z1; j++) {
      const cell = hash.get((i << 16) ^ (j & 0xffff));
      if (!cell) continue;
      for (const o of cell) {
        // A diving dolphin can pass directly under a school or another pod.
        const dy = y !== null && o.sp === 'dolphin' ? o.y - y : 0;
        const d2 = (o.x - x) ** 2 + (o.z - z) ** 2 + dy * dy;
        if (d2 <= r2) fn(o, d2);
      }
    }
  }
}

/**
 * Finds the nearest actor to `c` within radius `r` passing `test`.
 * @param {Map<number, SenseActor[]>} hash
 * @param {SenseActor} c
 * @param {number} r
 * @param {(actor: any) => boolean} test
 * @returns {any | null}
 */
export function findClosest(hash, c, r, test) {
  /** @type {any} */
  let best = null;
  let bd = r * r;
  queryNear(hash, c.x, c.z, r, (o, d2) => {
    if (o !== c && d2 < bd && test(o)) {
      best = o;
      bd = d2;
    }
  }, c.y);
  return best;
}

/**
 * How clearly `a` senses `b`: 1 seen, 0.7 heard, 0.5 smelled, 0 unaware.
 * @param {SenseWorld} world
 * @param {SenseActor} a
 * @param {SenseActor} b
 * @returns {0 | 0.5 | 0.7 | 1}
 */
export function detectActor(world, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const dy = (a.sp === 'dolphin' || b.sp === 'dolphin') && a.S.realm === 'water' && b.S.realm === 'water' ? a.y - b.y : 0;
  const d = Math.hypot(dx, dy, dz);
  const S = a.S;
  const night = S.nightVision;
  const light = night + (1 - night) * world.light;
  const cover = b.S.realm === 'land' ? 1 - 0.55 * world.land.forest(b.x, b.z) : 1;
  const big = clamp(0.65 + b.S.length * 0.2, 0.65, 1.35);
  const head = a.anim === 'graze' || a.anim === 'eat' ? 0.65 : 1;
  // A low, slow approach is hard to see.
  const creeping = b.anim === 'stalk' || b.crouch ? 0.38 : b.speed < 0.2 ? 0.75 : 1;
  const sight = S.sight * light * cover * big * head * creeping * (1 - 0.5 * world.fog);
  if (d < sight && Math.abs(wrap(bearing(dx, dz) - a.heading)) < S.fov / 2) return 1;
  const noise = b.anim === 'stalk' || b.crouch ? 0.08 : 0.12 + 0.88 * clamp((b.speed || 0) / (b.S.run * 0.7), 0, 1);
  if (d < S.hearing * noise * (1 - 0.6 * world.rain)) return 0.7;
  // Scent travels with the wind: a smells b when b is upwind.
  if (S.smell && d < S.smell * (1 - 0.8 * world.rain) && d > 1 && (-dx * world.wind[0] - dz * world.wind[1]) / d > 0.62) return 0.5;
  return 0;
}

/**
 * Evaluates the strongest sensed threat to `c`.
 * @param {SenseWorld} world
 * @param {SenseActor} c
 * @returns {DangerHit | null}
 */
export function findDanger(world, c) {
  if (!world.interactions) return null;
  const fears = c.S.fears;
  if (!fears.length) return null;
  /** @type {SenseActor | null} */
  let best = null;
  let level = 0;
  const range = Math.max(c.S.sight, c.S.hearing) * 1.1;
  queryNear(world.hash, c.x, c.z, range, (o, d2) => {
    if (o === c || !o.alive || o.hidden > world.time || !fears.includes(o.sp)) return;
    if (o.sp === 'bird' && (o.y - Math.max(world.land.height(o.x, o.z), 0) > 28 || d2 > 70 * 70)) return;
    if (o.sp === 'eagle' && o.state !== 'stoop' && d2 > 40 * 40) return;
    // A serpent far below troubles nobody.
    if (o.sp === 'serpent' && o.state !== 'rise') return;
    const sensed = detectActor(world, c, o);
    if (!sensed) return;
    const intent = o.target === c.id ? 1.7 : o.state === 'chase' || o.state === 'stoop' || o.state === 'hunt' ? 1.35 : o.state === 'feed' || o.state === 'rest' ? 0.35 : o.sp === 'human' ? 0.9 : 0.8;
    const v = sensed * intent * clamp(1.25 - Math.sqrt(d2) / (range * 0.85), 0, 1);
    if (v > level) {
      level = v;
      best = o;
    }
  }, c.y);
  return best ? { o: best, level } : null;
}

/**
 * Finds the most rewarding reachable carcass within `r` of `c`.
 * @param {SenseWorld} world
 * @param {SenseActor} c
 * @param {number} r
 * @param {(actor: any) => boolean} [test]
 * @returns {any | null}
 */
export function findCarcass(world, c, r, test = () => true) {
  if (!world.interactions) return null;
  /** @type {any} */
  let best = null;
  let score = 0;
  queryNear(world.hash, c.x, c.z, r, (o, d2) => {
    if (o.alive || o.gone || !((o.meat ?? 0) > 0.05) || o.id === c.avoid || (o.sp === 'wolf' && c.sp === 'wolf') || !test(o)) return;
    if (c.S.realm === 'land' && world.land.height(o.x, o.z) < -0.4) return;
    const v = (o.meat ?? 0) / (30 + Math.sqrt(d2));
    if (v > score) {
      score = v;
      best = o;
    }
  });
  return best;
}
