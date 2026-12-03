// Where the wind is thrown upward near the traveller, so that it can be seen: the same slope
// along the breeze that flight reads (src/sim/flight.js), sampled on a fixed lattice.
import { hashInts } from '../core/rng.js';
import { smoothstep } from '../core/math.js';
import { BREEZE } from './gust.js';

const STEP = 38;
const REACH = 13;           // cells each way: about 500 m
const MOST = 32;

export function createRidge(land, seed) {
  let spots = [];
  let wait = 0;
  let at = [1e9, 1e9];

  // How hard the wind is turned upward at a point (0..1), as flight has it.
  const riseAt = (x, z) => smoothstep(0.1, 0.85, (land.surfaceAt(x + BREEZE[0] * 55, z + BREEZE[1] * 55) - land.surfaceAt(x - BREEZE[0] * 55, z - BREEZE[1] * 55)) / 110);

  function survey(x, z) {
    const ci = Math.round(x / STEP), cj = Math.round(z / STEP);
    const found = [];
    for (let j = cj - REACH; j <= cj + REACH; j++) {
      for (let i = ci - REACH; i <= ci + REACH; i++) {
        const h = hashInts(seed, i, j, 0x41d9e);
        const px = (i + ((h & 1023) / 1023 - 0.5) * 0.8) * STEP, pz = (j + (((h >>> 10) & 1023) / 1023 - 0.5) * 0.8) * STEP;
        const d = Math.hypot(px - x, pz - z);
        if (d > REACH * STEP) continue;
        const lift = riseAt(px, pz);
        if (lift < 0.5) continue;
        found.push({ x: px, z: pz, y: land.surfaceAt(px, pz), lift, seed: (h >>> 20) / 4095, key: lift - d / 900 + ((h >>> 20) / 4095) * 0.25 });
      }
    }
    found.sort((a, b) => b.key - a.key);
    // Spread them out: one stream to a patch, so a wall reads as many threads, not one cloud.
    const kept = [];
    for (const s of found) {
      if (kept.length >= MOST) break;
      if (kept.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < 52)) continue;
      kept.push(s);
    }
    return kept;
  }

  return {
    update(dt, body, immediate = false) {
      wait -= dt;
      if (!immediate && wait > 0 && Math.hypot(body.x - at[0], body.z - at[1]) < 160) return;
      wait = 1.5;
      at = [body.x, body.z];
      spots = survey(body.x, body.z);
    },
    get spots() { return spots; },
  };
}
