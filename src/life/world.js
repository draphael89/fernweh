// The endless version of the web: the land is divided into cells, each stocked according
// to what it is. Cells near the traveller live in full; cells left behind remember what
// they held, and give it back when you return.
import { createRng, hashInts } from '../core/rng.js';

const CELL = 640;
const WAKE = 1150;
const SLEEP = 1750;

export function createPopulation(life, land, seed) {
  const cells = new Map();

  function survey(i, j) {
    const s = { land: 0, forest: 0, shallow: 0, sea: 0, deep: 0, n: 0, biome: land.biome((i + 0.5) * CELL, (j + 0.5) * CELL) };
    for (let a = 0; a < 8; a++) {
      for (let b = 0; b < 8; b++) {
        const x = (i + (a + 0.5) / 8) * CELL, z = (j + (b + 0.5) / 8) * CELL;
        const h = land.height(x, z);
        s.n++;
        if (h > 3 && h < 900 && land.slope(x, z) < 0.5) {
          s.land++;
          s.forest += land.forest(x, z);
        } else if (h > -1.2 && h < 0.8) s.shallow++;
        else if (h < -5) {
          s.sea++;
          if (h < -40) s.deep++;
        }
      }
    }
    const forest = s.land ? s.forest / s.land : 0;
    return { ...s, land: s.land / s.n, shallow: s.shallow / s.n, sea: s.sea / s.n, deep: s.deep / s.n, forest };
  }

  // What a cell holds the first time anyone comes.
  function stock(i, j) {
    const s = survey(i, j);
    const rng = createRng(hashInts(seed, i, j, 0x600d));
    const open = s.land * (1 - s.forest * 0.45);
    const lush = s.biome === 'desert' ? 0.35 : s.biome === 'frost' ? 0.6 : 1;
    const some = (v) => Math.floor(v + rng());
    const maybe = (p, n) => (rng() < p ? n : 0);
    return {
      hare: some(s.land * 12 * lush),
      deer: maybe(Math.min(0.9, open * 1.6), some(7 + rng() * 6)),
      aurochs: maybe(s.biome === 'karst' || s.biome === 'lagoon' ? 0.1 : open * 0.55 * lush, some(14 + rng() * 14)),
      wolf: maybe(Math.min(0.7, s.land * 0.9), some(3 + rng() * 3)),
      bear: maybe(s.land * s.forest * 0.9 + (s.biome === 'frost' ? 0.12 : 0), 1),
      eagle: maybe(0.45, 1),
      raven: maybe(s.land * 0.65, some(5 + rng() * 6)),
      flamingo: maybe(s.shallow > 0.015 && s.biome !== 'frost' ? Math.min(0.85, s.shallow * 14) : 0, some(14 + rng() * 20)),
      fish: maybe(Math.min(0.95, (s.shallow + s.sea) * 2.2), some(28 + rng() * 30)),
      dolphin: maybe(s.biome !== 'frost' ? s.deep * 0.45 : 0, some(4 + rng() * 4)),
      serpent: maybe(s.deep * 0.09, 1),
    };
  }

  function wake(cell) {
    const { i, j } = cell;
    const counts = cell.counts || stock(i, j);
    const before = life.creatures.length;
    for (const [sp, n] of Object.entries(counts)) {
      if (n > 0) life.settle(sp, n, (i + 0.5) * CELL, (j + 0.5) * CELL, CELL * 0.55);
    }
    for (let k = before; k < life.creatures.length; k++) life.creatures[k].group.home = cell.key;
    cell.counts = counts;
    cell.awake = true;
  }

  function sleep(cell, x, z) {
    const kept = {};
    for (const c of life.creatures) {
      if (c.gone || c.group.home !== cell.key) continue;
      if (Math.hypot(c.x - x, c.z - z) < 900) { c.group.home = null; continue; }   // followed you: stays awake
      if (c.alive) kept[c.sp] = (kept[c.sp] || 0) + 1;
      life.remove(c);
    }
    // While nobody watches, the numbers drift back toward what the land can hold.
    const base = stock(cell.i, cell.j);
    for (const sp of Object.keys(base)) cell.counts[sp] = Math.round(((kept[sp] || 0) + base[sp]) / 2);
    cell.awake = false;
  }

  // Gives a waking cell up to somebody else who holds it (src/net/coop.js): its animals go, and
  // what it held is remembered as it was.
  function give(key) {
    const cell = cells.get(key);
    if (!cell?.awake) return false;
    for (const c of life.creatures) if (!c.gone && c.group.home === key) life.remove(c);
    cell.awake = false;
    life.groups = life.groups.filter((g) => g.members.length);
    caps();
    return true;
  }

  function caps() {
    const total = {};
    for (const cell of cells.values()) {
      if (!cell.awake) continue;
      for (const [sp, n] of Object.entries(cell.counts)) total[sp] = (total[sp] || 0) + n;
    }
    for (const [sp, n] of Object.entries(total)) life.caps[sp] = Math.ceil(n * (sp === 'serpent' ? 1 : 1.45));
  }

  const population = {
    cells,
    // In a shared world: (key) => true for a cell another traveller's game is keeping. Such a
    // cell is left asleep here, and its animals are drawn from theirs.
    held: null,
    give,
    awake: () => [...cells.values()].filter((c) => c.awake).map((c) => c.key),
    // Wakes and rests cells around (x, z); at most `budget` wakings a call to spread the cost.
    update(x, z, budget = 1) {
      let woke = 0, changed = false;
      const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
      const want = [];
      for (let dj = -2; dj <= 2; dj++) {
        for (let di = -2; di <= 2; di++) {
          const i = ci + di, j = cj + dj;
          const d = Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z);
          if (d < WAKE) want.push({ i, j, d });
        }
      }
      want.sort((a, b) => a.d - b.d);
      for (const { i, j } of want) {
        const key = `${i},${j}`;
        let cell = cells.get(key);
        if (cell?.awake) continue;
        if (population.held?.(key)) continue;
        if (woke >= budget) break;
        if (!land.covers((i + 0.05) * CELL, (j + 0.05) * CELL) || !land.covers((i + 0.95) * CELL, (j + 0.95) * CELL)) continue;
        if (!cell) cells.set(key, (cell = { key, i, j, counts: null, awake: false }));
        wake(cell);
        woke++;
        changed = true;
      }
      for (const cell of cells.values()) {
        if (cell.awake && Math.hypot((cell.i + 0.5) * CELL - x, (cell.j + 0.5) * CELL - z) > SLEEP) {
          sleep(cell, x, z);
          changed = true;
        }
      }
      // Wanderers with no home left far behind are let go.
      for (const c of life.creatures) {
        if (!c.gone && !c.group.home && Math.hypot(c.x - x, c.z - z) > 2100) life.remove(c);
      }
      if (changed) {
        life.groups = life.groups.filter((g) => g.members.length);
        caps();
      }
      return woke;
    },
  };
  return population;
}
