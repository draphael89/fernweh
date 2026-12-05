// Where the old ones stood their stones and cut their figures. Decided from the land
// itself, so the same world always has them in the same places.
import { createRng, hashInts } from '../core/rng.js';
import { TAU } from '../core/math.js';

const CELL = 1200;

// Whether a figure lies where it could be read this moment: from the wing, high enough, ahead
// and below or very nearly beneath.
export function liesBelow(f, body) {
  if (body.form !== 'bird' || !(body.agl > 55 && body.agl < 800)) return false;
  const dx = f.x - body.x, dz = f.z - body.z, d = Math.hypot(dx, dz);
  if (d > 150 + body.agl * 0.9) return false;
  return d < 30 + body.agl * 0.3 || (dx * Math.sin(body.yaw) - dz * Math.cos(body.yaw)) / d > 0.55;
}

export function createSites(land, seed, spawn) {
  const cells = new Map();
  const stones = [];
  const figures = [];
  const kept = [];                  // ground something else has taken: { x, z, r }
  const taken = (x, z, r) => kept.some((k) => Math.hypot(k.x - x, k.z - z) < k.r + r);

  const standable = (x, z) => {
    const h = land.height(x, z);
    return h > 3 && h < 520 && land.slope(x, z) < 0.28 && land.forest(x, z) < 0.3;
  };

  // Open ground wide enough to carve, judged over the whole footprint. This is steep
  // country: a corner may hang over the water or the wood and the figure still reads.
  function carvable(x, z, r) {
    let wood = 0, steep = 0, dry = 0, n = 0;
    for (let i = -3; i <= 3; i++) {
      for (let j = -3; j <= 3; j++) {
        const X = x + (i / 3) * r, Z = z + (j / 3) * r;
        const h = land.height(X, Z);
        n++;
        if (h < 2.5 || h > 650) continue;
        dry++;
        wood += land.forest(X, Z);
        steep += land.slope(X, Z);
      }
    }
    if (dry < n * 0.85 || land.height(x, z) < 4) return -1;
    return wood / dry < 0.45 && steep / dry < 0.5 ? (dry / n) * 2 - wood / dry - steep / dry : -1;
  }

  function stoneAt(x, z, key, rng) {
    const s = { id: `s${key}`, x, z, yaw: rng() * TAU, scale: 0.9 + rng() * 0.35, seed: rng() };
    if (!taken(x, z, 4)) stones.push(s);
    return s;
  }

  function figureAt(x, z, key, rng, type = Math.floor(rng() * 4)) {
    const f = { id: `f${key}`, x, z, rot: rng() * TAU, type, r: 88 + rng() * 28 };
    if (!taken(x, z, f.r)) figures.push(f);
    return f;
  }

  const covered = (i, j) => land.covers(i * CELL - 140, j * CELL - 140) && land.covers((i + 1) * CELL + 140, (j + 1) * CELL + 140);

  function survey(i, j) {
    const key = `${i},${j}`;
    if (cells.has(key) || !covered(i, j)) return false;
    const rng = createRng(hashInts(seed, i, j, 0x57e0));
    const cell = {};
    cells.set(key, cell);
    if (rng() < 0.6) {
      for (let k = 0; k < 50; k++) {
        const x = (i + rng()) * CELL, z = (j + rng()) * CELL;
        if (standable(x, z)) { cell.stone = stoneAt(x, z, key, rng); break; }
      }
    }
    if (rng() < 0.34) {
      for (let k = 0; k < 30; k++) {
        const x = (i + 0.1 + rng() * 0.8) * CELL, z = (j + 0.1 + rng() * 0.8) * CELL;
        if (carvable(x, z, 100) > 0) { cell.figure = figureAt(x, z, key, rng); break; }
      }
    }
    return true;
  }

  // Near the waking place there is always at least one of each, so the trail can be found.
  function home() {
    const rng = createRng(hashInts(seed, 0x40e));
    const near = (list, d) => list.some((s) => Math.hypot(s.x - spawn.x, s.z - spawn.z) < d);
    if (!near(stones, 1900)) {
      for (let r = 300; r < 2200 && !near(stones, 2200); r += 90) {
        for (let k = 0; k < 40; k++) {
          const a = rng() * TAU, x = spawn.x + Math.cos(a) * r, z = spawn.z + Math.sin(a) * r;
          if (standable(x, z)) { stoneAt(x, z, 'home', rng); break; }
        }
      }
    }
    if (!near(figures, 2200)) {
      let best = null;
      for (let k = 0; k < 1800; k++) {
        const a = rng() * TAU, r = 400 + rng() * 1750, x = spawn.x + Math.cos(a) * r, z = spawn.z + Math.sin(a) * r;
        const q = carvable(x, z, 100);
        if (q > 0 && (!best || q - r / 4000 > best.q)) best = { x, z, q: q - r / 4000 };
      }
      if (best) figureAt(best.x, best.z, 'home', rng, 0);
    }
  }

  // The journey's stone, in a grove on the crest of the headland between the bay and the
  // gorge: you come up to it from the ford, and past it the arch shows the way home.
  if (seed === 42) stones.push({ id: 'sjourney', x: 1548, z: 5352, yaw: 0.8, scale: 1.18, seed: 0.37 });

  let homed = false;
  return {
    stones,
    figures,
    // Survey a little more of the country around (x, z).
    update(x, z, budget = 1) {
      const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
      for (let ring = 0; ring <= 2 && budget > 0; ring++) {
        for (let dj = -ring; dj <= ring && budget > 0; dj++) {
          for (let di = -ring; di <= ring && budget > 0; di++) {
            if (Math.max(Math.abs(di), Math.abs(dj)) === ring && survey(ci + di, cj + dj)) budget--;
          }
        }
      }
      if (!homed && Math.hypot(x - spawn.x, z - spawn.z) < 600) {
        homed = true;
        home();
      }
    },
    near: (list, x, z, r) => list.filter((s) => Math.hypot(s.x - x, s.z - z) < r),
    // Leave these circles bare from now on, and lift whatever already stands in them. Call
    // before anything has taken the lists by index (createCalls).
    keepClear(zones) {
      kept.push(...zones);
      for (let i = stones.length - 1; i >= 0; i--) if (taken(stones[i].x, stones[i].z, 4)) stones.splice(i, 1);
      for (let i = figures.length - 1; i >= 0; i--) if (taken(figures[i].x, figures[i].z, figures[i].r)) figures.splice(i, 1);
    },
  };
}
