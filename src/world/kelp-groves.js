import { TAU } from '../core/math.js';
import { createRng, hashInts } from '../core/rng.js';

const SECTOR = 108;

function root(land, plants, x, z, rng, angle, home) {
  // The aligned 2 m probe agrees with the rendered floor from every approach.
  // Outside the window a crown is already beyond the coastal visibility range.
  const sample = land.fine.sample(x, z);
  if (!sample) return;
  const floor = sample[0] - land.cutAt(x, z), depth = -floor;
  if (depth < 7 || depth > 45 || (!home && (sample[2] < 0.34 || sample[2] > 0.59))) return;
  const variety = rng.int(3);
  // Older fronds lie beneath the surface. Younger plants leave a gap overhead.
  const height = Math.min(rng.range(0.86, 1.54), (depth - rng.range(0.9, 2.7)) / 21.2);
  plants.push({ x, z, floor, height, variety, width: rng.range(0.80, 1.18) * Math.sqrt(height),
    angle, phase: rng() * TAU, pigment: rng() });
}

function homeBanks(seed, land, plants) {
  // Two uneven banks curve round the gate and end where the shelf falls away.
  for (let row = 0; row < 14; row++) {
    const along = row * 6.1 + 3.5;
    for (const side of [-1, 1]) {
      for (let bank = 0; bank < 2; bank++) {
        const rng = createRng(hashInts(seed, row, side, bank, 181127));
        if (bank === 1 && rng() < 0.26) continue;
        const gateDistance = (along - 48) / 12;
        // The left bank recedes behind the dolphin at entry, then closes
        // in again beyond the arch. Stagger the right bank to frame the opening.
        const entryClearing = Math.exp(-((along - 22) ** 2) / 310);
        const opening = 9.5 * Math.exp(-gateDistance * gateDistance) +
          entryClearing * (side < 0 ? 15 : 6);
        const bankCurve = 3.8 * (1 + Math.sin(along * .09 + side * 1.4));
        const t = along + rng.range(-2.8, 2.8);
        const offset = side * (rng.range(11.5, 16.0) + opening + bankCurve + bank * rng.range(7.1, 12.2));
        const x = 10 - 0.2085 * t + 0.978 * offset;
        const z = 48 - 0.978 * t - 0.2085 * offset;
        const angle = (side < 0 ? 0 : Math.PI) + rng.range(-0.54, 0.54);
        root(land, plants, x, z, rng, angle, true);
      }
    }
  }
}

export function nearbyGiantKelp(seed, x, z, land) {
  const plants = [];
  if (Math.hypot(x, z) < 240) homeBanks(seed, land, plants);
  const col = Math.floor(x / SECTOR), row = Math.floor(z / SECTOR);
  for (let j = row - 2; j <= row + 2; j++) {
    for (let i = col - 2; i <= col + 2; i++) {
      const rng = createRng(hashInts(seed, i, j, 151621));
      if (rng() > 0.56) continue;
      const cx = (i + rng.range(0.17, 0.83)) * SECTOR;
      const cz = (j + rng.range(0.17, 0.83)) * SECTOR;
      if (Math.hypot(cx, cz) < 148 || Math.hypot(cx - x, cz - z) > 192) continue;
      const heading = rng() * TAU, dx = Math.cos(heading), dz = Math.sin(heading);
      const width = rng.range(10, 26), length = rng.range(25, 46), count = rng.int(18) + 21;
      for (let k = 0; k < count; k++) {
        const spot = createRng(hashInts(seed, i, j, k, 8345));
        const phi = spot() * TAU, radius = Math.sqrt(spot());
        const along = length * radius * Math.cos(phi);
        const across = width * radius * Math.sin(phi) + Math.sin(along / 17) * 4.2;
        // Neighboring crowns lean with the same current but open into clearings.
        const angle = -heading + spot.range(-0.70, 0.70);
        root(land, plants, cx + dx * along - dz * across, cz + dz * along + dx * across,
             spot, angle, false);
      }
    }
  }
  return plants;
}
