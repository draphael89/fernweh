// The endless version of the web: the land is divided into cells, each stocked according
// to what it is. Cells near the traveller live in full; cells left behind remember what
// they held, and give it back when you return.
import { createRng, hashInts } from '../core/rng.js';

const CELL = 640;
const WAKE = 1150;
const SLEEP = 1750;
const HOME_BAY = { x: 10, z: 48 };
const TAU = Math.PI * 2;

function tempAt(land, x, z) {
  if (typeof land.temp === 'function') return land.temp(x, z);
  if (land.data && typeof land.index === 'function') {
    const k = land.index(x, z);
    if (k >= 0) return land.data[k + 2];
  }
  const b = land.biome?.(x, z);
  return b === 'lagoon' || b === 'desert' ? 0.68 : b === 'frost' ? 0.2 : 0.48;
}

export function createPopulation(life, land, seed) {
  const cells = new Map();

  function survey(i, j) {
    const s = { land: 0, forest: 0, shallow: 0, sea: 0, deep: 0, temp: 0, shallowTemp: 0, n: 0, biome: land.biome((i + 0.5) * CELL, (j + 0.5) * CELL) };
    for (let a = 0; a < 8; a++) {
      for (let b = 0; b < 8; b++) {
        const x = (i + (a + 0.5) / 8) * CELL, z = (j + (b + 0.5) / 8) * CELL;
        const h = land.height(x, z);
        const t = tempAt(land, x, z);
        s.n++;
        s.temp += t;
        if (h > 3 && h < 900 && land.slope(x, z) < 0.5) {
          s.land++;
          s.forest += land.forest(x, z);
        } else if (h > -1.2 && h < 0.8) {
          s.shallow++;
          s.shallowTemp += t;
        } else if (h < -5) {
          s.sea++;
          if (h < -40) s.deep++;
        }
      }
    }
    const forest = s.land ? s.forest / s.land : 0;
    const temp = s.n ? s.temp / s.n : 0.5;
    const shallowTemp = s.shallow ? s.shallowTemp / s.shallow : temp;
    return { ...s, land: s.land / s.n, shallow: s.shallow / s.n, sea: s.sea / s.n, deep: s.deep / s.n, forest, temp, shallowTemp };
  }

  // What a cell holds the first time anyone comes.
  function stock(i, j) {
    const s = survey(i, j);
    const rng = createRng(hashInts(seed, i, j, 0x600d));
    const open = s.land * (1 - s.forest * 0.45);
    const lush = s.biome === 'desert' ? 0.35 : s.biome === 'frost' ? 0.6 : 1;
    const some = (v) => Math.floor(v + rng());
    const maybe = (p, n) => (rng() < p ? n : 0);
    const warmShore = s.shallow > 0.015 && s.shallowTemp > 0.56 && s.biome !== 'frost';
    const homeBay = i === 0 && j === 0;
    return {
      hare: some(s.land * 12 * lush),
      deer: maybe(Math.min(0.9, open * 1.6), some(7 + rng() * 6)),
      aurochs: maybe(s.biome === 'karst' || s.biome === 'lagoon' ? 0.1 : open * 0.55 * lush, some(14 + rng() * 14)),
      wolf: maybe(Math.min(0.7, s.land * 0.9), some(3 + rng() * 3)),
      bear: maybe(s.land * s.forest * 0.9 + (s.biome === 'frost' ? 0.12 : 0), 1),
      eagle: maybe(0.45, 1),
      raven: maybe(s.land * 0.65, some(5 + rng() * 6)),
      flamingo: maybe(warmShore ? Math.min(0.85, s.shallow * 14) : 0, some(14 + rng() * 20)),
      fish: maybe(Math.min(0.95, (s.shallow + s.sea) * 2.2), some(28 + rng() * 30)),
      dolphin: homeBay ? 5 + rng.int(3) : maybe(s.biome !== 'frost' ? s.deep * 0.45 : 0, some(4 + rng() * 4)),
      serpent: maybe(s.deep * 0.09, 1),
    };
  }

  // Guarantees a welcoming wild pod (5-7 dolphins) in open water near the home bay (10, 48).
  function settleHomePod(count, cellKey) {
    if (life.removed.has('dolphin')) return 0;
    const n = Math.max(5, Math.min(7, count || 6));
    const podRng = createRng(hashInts(seed, 0xd01f));
    const clearArch = (x, z) => !(x > -18 && x < 24 && z > -9 && z < 9);
    const findCentre = () => {
      // Prefer open water directly ahead/near the home-bay dive spot (10, 48), clear of the reef arch.
      const candidates = [
        [HOME_BAY.x - 6, HOME_BAY.z - 22],
        [HOME_BAY.x + 12, HOME_BAY.z - 22],
        [HOME_BAY.x - 16, HOME_BAY.z - 14],
        [HOME_BAY.x + 18, HOME_BAY.z - 12],
        [HOME_BAY.x - 8, HOME_BAY.z + 20],
        [HOME_BAY.x + 16, HOME_BAY.z + 18],
      ];
      for (const minDepth of [-15, -10, -5]) {
        for (const [x, z] of candidates) {
          if (clearArch(x, z) && land.height(x, z) < minDepth) return [x, z];
        }
        for (const maxR of [56, 120, 260]) {
          for (let tries = 0; tries < 96; tries++) {
            const a = podRng() * TAU;
            const d = 14 + Math.sqrt(podRng()) * (maxR - 14);
            const x = HOME_BAY.x + Math.cos(a) * d, z = HOME_BAY.z + Math.sin(a) * d;
            if ((maxR > 90 || clearArch(x, z)) && land.height(x, z) < minDepth) return [x, z];
          }
        }
      }
      return null;
    };
    const centre = findCentre();
    if (!centre) return life.settle('dolphin', n, 0.5 * CELL, 0.5 * CELL, CELL * 0.55);
    const g = life.group('dolphin', centre[0], centre[1]);
    g.home = cellKey;
    g.gx = centre[0];
    g.gz = centre[1];
    g.next = life.time + 75;
    for (let i = 0; i < n; i++) {
      let sx = centre[0], sz = centre[1];
      for (let tries = 0; tries < 24; tries++) {
        const a = (i / n) * TAU + podRng.range(-0.4, 0.4);
        const d = podRng.range(3, 10);
        const tx = centre[0] + Math.cos(a) * d, tz = centre[1] + Math.sin(a) * d;
        if (clearArch(tx, tz) && land.height(tx, tz) < -5) { sx = tx; sz = tz; break; }
      }
      const young = i === n - 1 && podRng() < 0.35;
      const c = life.spawn('dolphin', sx, sz, {
        group: g,
        size: young ? 0.62 : podRng.range(0.92, 1.12),
        age: young ? podRng() * 50 : null,
        hunger: podRng.range(0.14, 0.34),
      });
      const bed = land.height(sx, sz);
      c.y = c.py = Math.max(bed + 2.2, -4.5 - podRng() * 3.5);
    }
    return n;
  }

  function wake(cell) {
    const { i, j } = cell;
    const counts = cell.counts || stock(i, j);
    const before = life.creatures.length;
    const homeBay = i === 0 && j === 0;
    if (homeBay) {
      counts.dolphin = Math.max(5, Math.min(7, counts.dolphin || 6));
      settleHomePod(counts.dolphin, cell.key);
    }
    for (const [sp, n] of Object.entries(counts)) {
      if (homeBay && sp === 'dolphin') continue;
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

  function caps() {
    const total = {};
    for (const cell of cells.values()) {
      if (!cell.awake) continue;
      for (const [sp, n] of Object.entries(cell.counts)) total[sp] = (total[sp] || 0) + n;
    }
    for (const [sp, n] of Object.entries(total)) life.caps[sp] = Math.ceil(n * (sp === 'serpent' ? 1 : 1.45));
  }

  return {
    cells,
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
}
