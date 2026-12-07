// @ts-check
// One seeded generator for the whole run. Subsystems derive their own seed with a salt.
/** @typedef {import('../types/core.d.ts').Rng} Rng */

/** @param {...number} vals */
export function hashInts(...vals) {
  let h = 0x811c9dc5;
  for (const v of vals) {
    h = Math.imul(h ^ (v | 0), 0x01000193);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
  }
  return h >>> 0;
}

/**
 * @param {number} seed
 * @returns {Rng}
 */
export function createRng(seed) {
  let s = seed >>> 0;
  const next = /** @type {Rng} */ (() => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
  next.range = (a, b) => a + (b - a) * next();
  next.int = (n) => Math.floor(next() * n);
  next.pick = (arr) => arr[Math.floor(next() * arr.length)];
  next.sign = () => (next() < 0.5 ? -1 : 1);
  return next;
}

// 3D value noise on the CPU, used only for shaping meshes.
/** @param {number} x @param {number} y @param {number} z @param {number} [seed] */
export function noise3(x, y, z, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  /** @param {number} t */
  const f = (t) => t * t * (3 - 2 * t);
  const u = f(x - xi), v = f(y - yi), w = f(z - zi);
  /** @param {number} i @param {number} j @param {number} k */
  const h = (i, j, k) => hashInts(xi + i, yi + j, zi + k, seed) / 4294967295;
  /** @param {number} a @param {number} b @param {number} t */
  const mix = (a, b, t) => a + (b - a) * t;
  return (
    mix(
      mix(mix(h(0, 0, 0), h(1, 0, 0), u), mix(h(0, 1, 0), h(1, 1, 0), u), v),
      mix(mix(h(0, 0, 1), h(1, 0, 1), u), mix(h(0, 1, 1), h(1, 1, 1), u), v),
      w,
    ) * 2 - 1
  );
}

/** @param {number} x @param {number} y @param {number} z @param {number} [seed] @param {number} [octaves] */
export function fbm3(x, y, z, seed = 0, octaves = 4) {
  let a = 0.5, s = 0, f = 1;
  for (let i = 0; i < octaves; i++) {
    s += a * noise3(x * f, y * f, z * f, seed + i * 17);
    a *= 0.5;
    f *= 2.03;
  }
  return s;
}

// Integer PCG shared with shaders/common.js for world-space features.
/** @param {number} v */
export function pcg(v) {
  const s = (Math.imul(v | 0, 747796405) + 2891336453) >>> 0;
  const w = Math.imul((s >>> ((s >>> 28) + 4)) ^ s, 277803737) >>> 0;
  return ((w >>> 22) ^ w) >>> 0;
}
