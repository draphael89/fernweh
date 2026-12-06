// Where the new places stand (docs/calling.md): the Breath, the Spout, the Wisp and the Choir.
// Each square of the world decides from the seed and its own land alone, so the same world has
// them in the same spots however you come at them.
import { createRng, hashInts } from '../core/rng.js';
import { clamp, smoothstep } from '../core/math.js';
import { CUT } from './carving.js';

export const CELL = 930;
const OCCUPIED = 0.95;
const TRIES = 8;
export const SLEEPER_EXCLUSION = 1200;

export function inSleeperExclusion(x, z, sleeperPos) {
  if (!sleeperPos) return false;
  const sx = Array.isArray(sleeperPos) ? sleeperPos[0] : sleeperPos.x;
  const sz = Array.isArray(sleeperPos) ? sleeperPos[1] : sleeperPos.z;
  return Number.isFinite(sx) && Number.isFinite(sz) && Math.hypot(x - sx, z - sz) < SLEEPER_EXCLUSION;
}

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
const JOURNEY = [[929, 4896], [262, 5612], [186, 5672], [1560, 5000], [1735, 5560], [1760, 6150], [1745, 5990], [1730, 5560], [1712, 5879], [1622, 5886], [1634, 5850], [1648, 5760], [1664, 5660], [1680, 5540], [1688, 5440], [1662, 5384], [1612, 5368], [1548, 5352], [1380, 5240]];
const QUIET = [[1548, 5352, 380], [CUT.x, CUT.z, 330]];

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
export function allowed(kind, x, z, seed, spawn, sleeperPos = null) {
  if (inSleeperExclusion(x, z, sleeperPos)) return false;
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

// Lays a batch of squares at once (one readback). keys: [[i, j]]. Returns the places made.
export function layCells(land, seed, spawn, keys, sleeperPos = null) {
  const plans = [];
  const points = [];
  for (const [i, j] of keys) {
    const rng = createRng(hashInts(seed, i, j, 0xca11));
    if (rng() > OCCUPIED) continue;
    const roll = rng();
    const at = points.length;
    const cands = [];
    for (let k = 0; k < TRIES; k++) {
      const x = (i + rng.range(0.22, 0.78)) * CELL, z = (j + rng.range(0.22, 0.78)) * CELL;
      cands.push([x, z]);
      points.push([x, z], [x + 14, z], [x, z + 14]);
    }
    plans.push({ i, j, rng, roll, at, cands });
  }
  if (!points.length) return [];
  const info = land.query(points, 8);
  const out = [];
  for (const p of plans) {
    // Open water holds spouts and wandering lights; land holds all four.
    const dry = p.cands.some((c, k) => info[p.at + k * 3].h > 3);
    // Fewer over open water: a plume or a light is seen a long way across it.
    if (!dry && p.roll > 0.85) continue;
    const first = !dry ? (p.roll < 0.45 ? 'spout' : 'wisp')
      : p.roll < 0.36 ? 'breath' : p.roll < 0.66 ? 'choir' : p.roll < 0.86 ? 'spout' : 'wisp';
    let made = null;
    for (const kind of FALLBACK[first]) {
      for (let k = 0; k < TRIES && !made; k++) {
        const [x, z] = p.cands[k];
        const base = p.at + k * 3;
        // The waking place is arranged by hand (layHome).
        if (Math.hypot(x - spawn.x, z - spawn.z) < 1050) continue;
        if (!fits(kind, info[base], info[base + 1], info[base + 2]) || !allowed(kind, x, z, seed, spawn, sleeperPos)) continue;
        made = makePlace(`n${p.i},${p.j}`, kind, x, z, info[base], p.rng);
      }
      if (made) break;
    }
    if (made) out.push(made);
  }
  return out;
}

// The first few minutes are arranged: a light just ahead that leads to the arch, a plume in
// the water to one side and a column of leaves to the other.
export function layHome(land, seed, spawn, sleeperPos = null) {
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
      // The home wisp is on the way to the arch on purpose: it lifts nothing, yet stays clear of the Sleeper.
      if (w.kind === 'wisp' ? inSleeperExclusion(x, z, sleeperPos) : !allowed(w.kind, x, z, seed, spawn, sleeperPos)) continue;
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

// Colours of what a Breath carries, grounded in the sunlit gold/dust and natural foliage register.
export function leafColours(p) {
  const cold = p.temp < 0.3;
  const dry = p.temp > 0.66 && p.moist < 0.45;
  const pick = (p.seed * 7919) % 1;
  if (cold) return [[0.86, 0.91, 0.97], [0.66, 0.78, 0.90]];
  if (dry) return [[0.88, 0.62, 0.28], [0.96, 0.80, 0.48]];
  if (pick < 0.34) return [[0.92, 0.78, 0.66], [0.98, 0.89, 0.76]];    // sunlit ivory-peach petal
  if (pick < 0.7) return [[0.88, 0.54, 0.18], [0.95, 0.76, 0.36]];     // warm autumn amber-gold
  return [[0.92, 0.78, 0.38], [0.64, 0.72, 0.34]];                     // warm sunlit gold & olive
}

// What the wind picks up off a windward slope: leaves and seed, grit or snow.
export function driftColours(temp, moist, pale) {
  if (temp < 0.3) return [[0.90, 0.94, 0.98], [0.74, 0.84, 0.94]];
  if (temp > 0.66 && moist < 0.45) return [[0.90, 0.68, 0.36], [0.96, 0.84, 0.58]];
  return pale ? [[0.96, 0.92, 0.78], [0.94, 0.78, 0.38]] : [[0.92, 0.72, 0.26], [0.70, 0.78, 0.32]];
}
