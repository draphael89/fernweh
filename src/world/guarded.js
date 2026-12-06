// What no cast may cut or bury, in the adventure and the sandbox alike: the seed-42 journey,
// the wonders and their rings, the Sleeper and the sea's sites. Each holds ground seen from
// above, a capsule { kind, id, say, a, b, r }: everything within r of the segment from a to b
// ([x, z] each). One with `above` hangs in the air, and only ground raised past that height
// within r reaches it. The planner (src/world/cleave.js) refuses a cast that would change ground
// a guard holds, and says `say`, which names only what the traveller already knows of.
import { EDITS_ON, edits, touches } from './edits.js';
import { JOURNEY, QUIET } from './places.js';
import { CELL as WONDER_CELL } from './wonders.js';
import { blueHoleCell } from './blue-holes.js';
import { siteForCell, seaStoneSpines } from './sea-sites.js';
import { createRng, hashInts } from '../core/rng.js';

const UNNAMED = 'Something old stands in the way';
const REEFS = 'The reefs lie too near';
const RING = 'A ring hangs over it';

const boxOf = (g) => [Math.min(g.a[0], g.b[0]) - g.r, Math.min(g.a[1], g.b[1]) - g.r, Math.max(g.a[0], g.b[0]) + g.r, Math.max(g.a[1], g.b[1]) + g.r];
const near = (list, rect) => list.filter((g) => touches(boxOf(g), rect));
const round = (kind, id, x, z, r, say = UNNAMED) => ({ kind, id, say, a: [x, z], b: [x, z], r });

// The journey: each leg as wide as the ground places.js keeps clear beside it, from the waking
// place on, and the two places it keeps quiet. Seed 42 alone has one.
const WAY = 170;
export function journeyGuards(seed, spawn) {
  if (seed !== 42) return [];
  const legs = [[spawn.x, spawn.z], ...JOURNEY], out = [];
  for (let i = 1; i < legs.length; i++) out.push({ kind: 'journey', id: `leg ${i}`, say: UNNAMED, a: legs[i - 1], b: legs[i], r: WAY });
  QUIET.forEach(([x, z, r], i) => out.push(round('journey', i ? 'carving' : 'grove', x, z, r)));
  return out;
}

// The wonders, as far out as any of their kind reaches (measured over 120 seeds, and the
// coastal arch's 246 m) and 25 m more. The isles hang 540 m up, but their falls come down to
// the ground. Their rings hang in the air, 55 m or more over the land as made: each is held
// against ground raised to within 6 m of the 19 m a pass is counted in, and 6 m wider. The
// whale flies: it is not held.
export const WONDER = { arch: 275, tree: 220, spire: 105, isles: 435 };
const RING_R = 19 + 6;
// A cell's wonder starts inside it and settles up to 1500 m times 3.4 from there
// (src/world/wonders.js), so every cell whose wonder could stand this near is laid first, as
// the game lays it when the traveller comes near.
const SETTLES = 5100;
export function wonderGuards(wonders, rect) {
  const far = SETTLES + WONDER.isles;
  const i0 = Math.floor((rect[0] - far) / WONDER_CELL), i1 = Math.floor((rect[2] + far) / WONDER_CELL);
  const j0 = Math.floor((rect[1] - far) / WONDER_CELL), j1 = Math.floor((rect[3] + far) / WONDER_CELL);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) if (!wonders.cells.has(`${i},${j}`)) wonders.explore((i + 0.5) * WONDER_CELL, (j + 0.5) * WONDER_CELL);
  }
  const held = wonders.list.filter((w) => WONDER[w.kind]);
  const rings = wonders.gates.map((g) => ({ ...round('wonder', g.id, g.pos[0], g.pos[2], RING_R, RING), above: g.pos[1] - RING_R }));
  return near([...held.map((w) => round('wonder', w.id, w.pos[0], w.pos[2], WONDER[w.kind], w.found ? `${w.name} is in the way` : UNNAMED)), ...rings], rect);
}

// The Sleeper: the ground its folded body covers, the place by its head where it is called,
// the figures that tell of it, and every place a foot will fall when it walks, which were
// measured on the land as made. Nothing while it is not in this world.
export function sleeperGuards(sleeper) {
  if (!sleeper?.enabled) return [];
  const out = sleeper.footprint.capsules.map((c, i) => ({ kind: 'sleeper', id: `body ${i}`, say: UNNAMED, a: c.a, b: c.b, r: c.r + 30 }));
  const { call, plants } = sleeper.survey;
  out.push(round('sleeper', 'call', call[0], call[1], 70));
  for (const c of sleeper.clues) out.push(round('sleeper', c.id, c.x, c.z, c.r + 30));
  const foot = sleeper.skeleton().radii.foot + 30;
  plants.forEach((p, leg) => {
    for (let k = 0; k < p.length; k += 3) out.push(round('sleeper', `foot ${leg}.${k / 3}`, p[k], p[k + 2], foot));
  });
  return out;
}

// The sea's sites (src/world/sea-sites.js) are laid on the bed as it was made, so nothing cast
// elsewhere moves one: what is held is each site's stones and 25 m about them, and the current
// a deep vent sends out, as the site's own record has them. A cell holds a site only if the bed
// where its search starts lies below 13 m; that is asked 2 m short, and the site itself then
// asked of the game, with a record of its own apart from the swimmer's. The home sea's cells,
// where things laid by hand stand on the bed as it is (the trench of (0, -1), the choir's eye in
// (0, -2)), are held whole wherever the bed as made reached below 13 m. The game finds blue
// holes on the land as it is (src/world/blue-holes.js), so each one the bed as made sinks below
// 13 m at its middle is held round.
const SEA = 285, DEEP = -13, PATCH = 182, WELL = 510;
const STARTS = -11, STONES = 25, FLOW = 13 + 10, FAR = 300;
const HOME = new Set(['0,0', '0,-1', '0,-2']);
const seaCells = new Map(), deepWells = new Map();
function siteGuards(site) {
  if (!site) return [];
  let r = 0;
  for (const spine of site.footing ?? seaStoneSpines[site.kind]) for (const [x, , z, sr] of spine) r = Math.max(r, (Math.hypot(x, z) + sr) * site.scale);
  const out = [round('sea', site.id, site.x, site.z, r + STONES, REEFS)];
  const q = site.current?.knots;
  if (q) for (let k = 3; k < q.length; k += 3) out.push({ kind: 'sea', id: `${site.id} current`, say: REEFS, a: [q[k - 3], q[k - 1]], b: [q[k], q[k + 2]], r: FLOW });
  return out;
}
export function seaGuards(land, seed, rect, own = land) {
  const ask = [], fresh = [];
  // Every cell whose site, its stones or its current could reach the rectangle.
  const i0 = Math.ceil((rect[0] - FAR) / SEA), i1 = Math.floor((rect[2] + FAR) / SEA);
  const j0 = Math.ceil((rect[1] - FAR) / SEA), j1 = Math.floor((rect[3] + FAR) / SEA);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const key = `${seed}:${i},${j}`;
      if (seaCells.has(key)) continue;
      const from = ask.length, home = HOME.has(`${i},${j}`);
      // Where the site's own search begins; for a home cell, its whole patch.
      const rng = createRng(hashInts(seed, i, j, 43091));
      ask.push(i === 0 && j === 0 ? [0, 0] : [(i + rng.range(-0.26, 0.26)) * SEA, (j + rng.range(-0.26, 0.26)) * SEA]);
      if (home) for (let dz = -120; dz <= 120; dz += 24) for (let dx = -120; dx <= 120; dx += 24) ask.push([i * SEA + dx, j * SEA + dz]);
      fresh.push({ key, i, j, home, from, to: ask.length });
    }
  }
  const reach = 52 * 1.13 + 25;
  const a0 = Math.floor((rect[0] - reach) / WELL), a1 = Math.floor((rect[2] + reach) / WELL);
  const b0 = Math.floor((rect[1] - reach) / WELL), b1 = Math.floor((rect[3] + reach) / WELL);
  const wells = [];
  for (let b = b0; b <= b1; b++) {
    for (let a = a0; a <= a1; a++) {
      const hole = blueHoleCell(seed, a, b), r = hole.radius * 1.13 + 25, key = `${seed}:${a},${b}`;
      if (!touches([hole.x - r, hole.z - r, hole.x + r, hole.z + r], rect)) continue;
      wells.push({ key, hole, r });
      if (!deepWells.has(key)) fresh.push({ key, well: true, from: ask.length, to: ask.push([hole.x, hole.z]) });
    }
  }
  if (ask.length) {
    const h = land.query(ask, 2);
    for (const f of fresh) {
      const bed = h.slice(f.from, f.to);
      if (f.well) deepWells.set(f.key, bed.some((p) => p.h < DEEP));
      else if (f.home) seaCells.set(f.key, bed.some((p) => p.h < DEEP) ? [round('sea', `cell ${f.i},${f.j}`, f.i * SEA, f.j * SEA, PATCH, REEFS)] : []);
      else seaCells.set(f.key, bed[0].h < STARTS ? siteGuards(siteForCell(seed, f.i, f.j, own)) : []);
    }
  }
  const out = [];
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) out.push(...seaCells.get(`${seed}:${i},${j}`));
  for (const { key, hole, r } of wells) if (deepWells.get(key)) out.push(round('sea', `well ${key.split(':')[1]}`, hole.x, hole.z, r, REEFS));
  return near(out, rect);
}

// The game's own landmarks, held from now on (under ?edits, as the rest of the Cleave is).
export function protectLandmarks({ land, seed, spawn, wonders, sleeper }) {
  if (!EDITS_ON) return;
  const journey = journeyGuards(seed, spawn), own = Object.create(land);
  edits.protect('journey', (rect) => near(journey, rect));
  edits.protect('wonder', (rect) => wonderGuards(wonders, rect));
  edits.protect('sleeper', (rect) => near(sleeperGuards(sleeper), rect));
  edits.protect('sea', (rect) => seaGuards(land, seed, rect, own));
}
