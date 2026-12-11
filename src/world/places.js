// Where the new places stand (docs/calling.md): the Breath, the Spout, the Wisp and the Choir.
// Each square of the world decides from the seed and its own land alone, so the same world has
// them in the same spots however you come at them.
import { createRng, hashInts } from '../core/rng.js';
import { clamp, smoothstep } from '../core/math.js';
import { CUT } from './carving.js';
import { FAR_FROM } from './provinces.js';

export const CELL = 780;
const OCCUPIED = 0.84;
const TRIES = 8;

// How far above its ground (or the sea) each kind's sign is centred: where one would aim for it.
export const HEIGHT = { breath: 90, spout: 45, wisp: 40, choir: 22 };

const FIRST = ['Sighing', 'Warm', 'Quiet', 'Patient', 'Salt', 'Pale', 'Wandering', 'Hidden', 'Old', 'Morning', 'Restless', 'Gentle', 'Far', 'Hushed', 'Amber', 'Silver', 'Sleepless'];
const NOUN = {
  breath: ['Stair', 'Updraught', 'Hollow', 'Garden', 'Spiral', 'Slope'],
  spout: ['Throat', 'Well', 'Kettle', 'Plume', 'Font', 'Fountain'],
  wisp: ['Light', 'Lantern', 'Candle', 'Guide', 'Spark'],
  choir: ['Voices', 'Ring', 'Choir', 'Round', 'Stones'],
};
const LINES = {
  breath: ['Everything loose in this valley goes up here.', 'The warm ground breathes out, and the leaves go with it.', 'Spread your wings and be carried.'],
  spout: ['Something under the rock lets out its breath, again and again.', 'It throws the sea at the sky for no one at all.'],
  wisp: ['It has been waiting for someone quick enough.', 'It will not be caught, only followed.'],
  choir: ['Pass close and fast, and they remember how to sing.', 'Seven small stones keeping one long note.'],
};

export const nameFor = (kind, rng) => ({ name: `The ${rng.pick(FIRST)} ${rng.pick(NOUN[kind])}`, line: rng.pick(LINES[kind]) });

// The waking world's one journey (tools/journey.mjs). Nothing that lifts may stand near it,
// and nothing at all near the carving or the grove, which are kept quiet.
export const JOURNEY = [[929, 4896], [262, 5612], [186, 5672], [1560, 5000], [1735, 5560], [1760, 6150], [1745, 5990], [1730, 5560], [1712, 5879], [1622, 5886], [1634, 5850], [1648, 5760], [1664, 5660], [1680, 5540], [1688, 5440], [1662, 5384], [1612, 5368], [1548, 5352], [1380, 5240]];
export const QUIET = [[1548, 5352, 380], [CUT.x, CUT.z, 330]];

function segDistance(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}

export function journeyDistance(x, z, spawn) {
  let best = segDistance(x, z, [spawn.x, spawn.z], JOURNEY[0]);
  for (let i = 1; i < JOURNEY.length; i++) best = Math.min(best, segDistance(x, z, JOURNEY[i - 1], JOURNEY[i]));
  return best;
}

// Whether a kind may stand here at all.
export function allowed(kind, x, z, seed, spawn) {
  if (seed !== 42) return true;
  if (QUIET.some(([qx, qz, r]) => Math.hypot(x - qx, z - qz) < r)) return false;
  const lifts = kind === 'breath' || kind === 'spout';
  return journeyDistance(x, z, spawn) > (lifts ? 320 : 170);
}

// Does this spot suit this kind? at: [here, 14 m east, 14 m south].
function fits(kind, here, east, south) {
  const h = here.h;
  const steep = Math.hypot(east.h - h, south.h - h) / 14;
  if (kind === 'breath') return h > 3 && h < 700 && steep < 0.75;
  if (kind === 'choir') return h > 2.5 && h < 600 && steep < 0.3;
  if (kind === 'spout') return h < -3 || (h > -3 && h < 3.5);
  return true;
}

const FALLBACK = {
  breath: ['breath', 'choir', 'spout', 'wisp'],
  choir: ['choir', 'breath', 'spout', 'wisp'],
  spout: ['spout', 'choir', 'breath', 'wisp'],
  wisp: ['wisp'],
};

export function makePlace(id, kind, x, z, info, rng) {
  const ground = Math.max(info.h, 0);
  return {
    id, kind, x, z, ground, y: ground + HEIGHT[kind], found: false,
    ...nameFor(kind, rng),
    seed: rng(), temp: info.temp, moist: info.moist, wet: info.h < -0.5,
  };
}

function planCells(seed, keys) {
  const plans = [];
  const points = [];
  for (const [i, j] of keys) {
    const rng = createRng(hashInts(seed, i, j, 0xca11));
    if (rng() > OCCUPIED) continue;
    const roll = rng();
    const at = points.length;
    const cands = [];
    for (let k = 0; k < TRIES; k++) {
      const x = (i + rng.range(0.14, 0.86)) * CELL, z = (j + rng.range(0.14, 0.86)) * CELL;
      cands.push([x, z]);
      points.push([x, z], [x + 14, z], [x, z + 14]);
    }
    plans.push({ i, j, rng, roll, at, cands });
  }
  return { plans, points };
}

// The place one square makes on the land `info` describes (its spots' samples start at `at`), or
// none. `keep` leaves out spots it is false for.
function settleCell(p, info, at, seed, spawn, keep = null) {
  // Open water holds spouts and wandering lights; land holds all four.
  const dry = p.cands.some((c, k) => info[at + k * 3].h > 3);
  // Fewer over open water: a plume or a light is seen a long way across it.
  if (!dry && p.roll > 0.7) return null;
  const first = !dry ? (p.roll < 0.45 ? 'spout' : 'wisp')
    : p.roll < 0.36 ? 'breath' : p.roll < 0.66 ? 'choir' : p.roll < 0.86 ? 'spout' : 'wisp';
  for (const kind of FALLBACK[first]) {
    for (let k = 0; k < TRIES; k++) {
      const [x, z] = p.cands[k];
      const base = at + k * 3;
      // The waking place is arranged by hand (layHome).
      if (Math.hypot(x - spawn.x, z - spawn.z) < 1050) continue;
      if (keep && !keep(x, z)) continue;
      if (!fits(kind, info[base], info[base + 1], info[base + 2]) || !allowed(kind, x, z, seed, spawn)) continue;
      p.spot = k;
      return makePlace(`n${p.i},${p.j}`, kind, x, z, info[base], p.rng);
    }
  }
  return null;
}

// Every square is settled on the land as it was before the far lands rose
// (src/world/provinces.js), so that each place about home is the place it always was. One that
// settles past home, on ground the far lands have since moved, is settled again on the land as
// it is, among its square's spots past home: `real` describes those, from `at`.
const past = (x, z) => Math.hypot(x, z) > FAR_FROM;
const spotsOf = (p, points) => points.slice(p.at, p.at + TRIES * 3);
function settleAgain(p, made, info, real, at, seed, spawn) {
  if (Math.abs(real[at + p.spot * 3].h - info[p.at + p.spot * 3].h) < 0.01) return made;
  return settleCell(p, real, at, seed, spawn, past);
}

// The squares settled on the first land (`info`), and those of them that settled past home
// settled again on the land as it is, which `askAgain(points, then)` is asked for once.
function settle(plans, points, info, seed, spawn, askAgain, onDone) {
  const made = plans.map((p) => settleCell(p, info, p.at, seed, spawn));
  const far = plans.filter((p, n) => made[n] && past(made[n].x, made[n].z));
  if (!far.length) { onDone(made.filter(Boolean)); return; }
  askAgain(far.flatMap((p) => spotsOf(p, points)), (real) => {
    far.forEach((p, m) => { const n = plans.indexOf(p); made[n] = settleAgain(p, made[n], info, real, m * TRIES * 3, seed, spawn); });
    onDone(made.filter(Boolean));
  });
}

// Lays a batch of squares at once (one readback, and one more if any settle past home).
// keys: [[i, j]]. Returns the places made.
export function layCells(land, seed, spawn, keys) {
  const { plans, points } = planCells(seed, keys);
  if (!points.length) return [];
  let out = [];
  settle(plans, points, land.query(points, 8, false, true), seed, spawn, (again, then) => then(land.query(again, 8)), (made) => { out = made; });
  return out;
}

// Non-blocking variant for live exploration.
export function layCellsAsync(land, seed, spawn, keys, onDone) {
  if (!land.queryAsync) { onDone(layCells(land, seed, spawn, keys)); return; }
  const { plans, points } = planCells(seed, keys);
  if (!points.length) { onDone([]); return; }
  land.queryAsync(points, 8, (info) => settle(plans, points, info, seed, spawn, (again, then) => land.queryAsync(again, 8, then), onDone), false, true);
}

// The first few minutes are arranged: a light just ahead that leads to the arch, a plume in
// the water to one side and a column of leaves to the other.
export function layHome(land, seed, spawn) {
  const rng = createRng(hashInts(seed, 0x40e5));
  const out = [];
  // Bearings off the waking heading, nearest the eye first.
  const fan = (near, far, narrow, wide) => {
    const spots = [];
    for (let d = near; d <= far; d += 130) {
      for (let off = narrow; off <= wide; off += 0.11) spots.push([d, off], [d, -off]);
    }
    return spots.sort((a, b) => a[0] / 900 + Math.abs(a[1]) * 1.6 - b[0] / 900 - Math.abs(b[1]) * 1.6);
  };
  const wanted = [
    { id: 'home-wisp', kind: 'wisp', spots: [[310, 0.075], [340, -0.085], [400, 0.15], [300, 0.0]] },
    { id: 'home-spout', kind: 'spout', spots: fan(640, 1600, 0.28, 1.0) },
    { id: 'home-breath', kind: 'breath', spots: fan(760, 2500, 0.2, 1.25) },
  ];
  for (const w of wanted) {
    const cands = w.spots.map(([d, off]) => {
      const x = spawn.x + Math.sin(spawn.yaw + off) * d, z = spawn.z - Math.cos(spawn.yaw + off) * d;
      return [x, z];
    });
    const info = land.query(cands.flatMap(([x, z]) => [[x, z], [x + 14, z], [x, z + 14]]), 8);
    for (let k = 0; k < cands.length; k++) {
      const [x, z] = cands[k];
      const here = info[k * 3];
      if (!fits(w.kind, here, info[k * 3 + 1], info[k * 3 + 2])) continue;
      if (w.kind === 'spout' && here.h > -3) continue;
      // The home wisp is on the way to the arch on purpose: it lifts nothing.
      if (w.kind !== 'wisp' && !allowed(w.kind, x, z, seed, spawn)) continue;
      if (out.some((o) => Math.hypot(o.x - x, o.z - z) < 420)) continue;
      const p = makePlace(w.id, w.kind, x, z, here, rng);
      if (w.id === 'home-wisp') Object.assign(p, { y: p.ground + 56, dest: 'home-arch', name: 'The Little Guide', line: 'It has been waiting for someone quick enough.' });
      out.push(p);
      break;
    }
  }
  return out;
}

// The spout's pulse: a standing breath of steam, and every few seconds a hard jet.
export const SPOUT_PERIOD = 8.5;
export function spoutLevel(time, seed) {
  const t = ((time / SPOUT_PERIOD + seed) % 1) * SPOUT_PERIOD;
  return smoothstep(0, 0.35, t) * (1 - smoothstep(1.7, 3.2, t));
}

// Extra rising air from one lifting place at a point. Pure.
export function liftOf(p, x, y, z, time) {
  const dx = x - p.x, dz = z - p.z;
  const d2 = dx * dx + dz * dz;
  const up = y - p.ground;
  if (p.kind === 'breath') {
    if (d2 > 100 * 100 || up > 470 || up < -10) return 0;
    const d = Math.sqrt(d2);
    return 24 * (1 - smoothstep(48, 100, d)) * (1 - smoothstep(340, 470, up));
  }
  if (p.kind === 'spout') {
    if (d2 > 48 * 48 || up > 210 || up < -10) return 0;
    const d = Math.sqrt(d2);
    return 52 * spoutLevel(time, p.seed) * (1 - smoothstep(20, 48, d)) * (1 - smoothstep(130, 210, up));
  }
  return 0;
}

// Colours of what a Breath carries, by the country it stands in.
export function leafColours(p) {
  const cold = p.temp < 0.3;
  const dry = p.temp > 0.66 && p.moist < 0.45;
  const pick = (p.seed * 7919) % 1;
  if (cold) return [[0.92, 0.95, 1.0], [0.62, 0.75, 0.95]];
  if (dry) return [[0.95, 0.52, 0.12], [0.98, 0.78, 0.35]];
  if (pick < 0.34) return [[0.98, 0.55, 0.66], [1.0, 0.86, 0.88]];     // blossom
  if (pick < 0.7) return [[0.96, 0.42, 0.04], [0.98, 0.76, 0.1]];      // autumn
  return [[0.98, 0.8, 0.14], [0.55, 0.78, 0.12]];                      // summer into autumn
}

// What the wind picks up off a windward slope: leaves and seed, grit or snow.
export function driftColours(temp, moist, pale) {
  if (temp < 0.3) return [[0.94, 0.96, 1.0], [0.78, 0.86, 0.98]];
  if (temp > 0.66 && moist < 0.45) return [[0.95, 0.68, 0.34], [0.98, 0.86, 0.6]];
  return pale ? [[0.98, 0.97, 0.88], [0.98, 0.82, 0.2]] : [[0.98, 0.72, 0.1], [0.72, 0.88, 0.16]];
}
