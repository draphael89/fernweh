// The tall one (docs/sleeper.md). It lies folded in low country and reads as a hill; flown
// round and then called, it gets up, walks a slow loop and lies down where it was.
//
// The skeleton here is the giant's only geometry: the renderer draws it and the traveller
// meets it. Its pose follows from the seed, the phase, the time into the phase and the
// breath. Nothing is damped or remembered from frame to frame, so a foot that is planted
// stays exactly where it is. Nothing is allocated per tick: only events make new objects.
import { createRng, hashInts } from '../core/rng.js';
import { clamp, lerp, smoothstep, TAU } from '../core/math.js';
import { Habitat } from './habitat.js';
import { journeyDistance } from './places.js';
import { liesBelow } from '../mystery/sites.js';
import { FIGURES, DEEDS } from '../mystery/lore.js';

export const RISE = 46;            // seconds getting up, and the same lying down
export const STIR = 180;           // seconds after the circle in which a call is heard
const CYCLE = 28;                  // seconds for all four feet to move once, at full stride
const STRIDES = 14;                // times round the four in one walk
const EASE = 20;                   // seconds gathering pace, and losing it
export const WALK = STRIDES * CYCLE + EASE;
const SWING = 0.3;                 // share of the cycle a foot is in the air
const FOOT_LIFT = 66;
const BREATH = [12, 9, 7, 5.5, 4.5];   // seconds a breath takes, by quarters counted

const CIRCLE = 420;                // the ring a traveller would fly, metres
const BAND = [250, 700];           // and how near or far still counts as going round it
const ALONG = 0.34;                // cosine: how nearly the flight must run along the ring
const BACK = 0.6;                  // radians it may fall back before the turn is lost
const GRACE = 3;                   // seconds astray that are forgiven
const CEILING = 370;               // above its ground: 150 m over its back
const WINDOW = 90;                 // seconds in which the whole turn must be made
const FIGURE = 4;                  // the first of its two carved shapes (shaders/marks.js)
const CALL_WITHIN = 60;            // metres from the place by its head
const SIGH_WITHIN = 150;           // near enough to be given one breath, if not heard
const CALL_FOR = 2.5;              // seconds of calling that are heard

// Legs in the order used everywhere here, and where each stands in the walk.
const LEGS = ['FL', 'FR', 'BL', 'BR'];
const SIDE = [-1, 1, -1, 1];
const FRONT = [true, true, false, false];
const OFFSET = [0.23, 0.69, 0.0, 0.46];
const HIP = [[-65, -45, 110], [65, -45, 110], [-70, -45, -135], [70, -45, -135]];
// Feet stand out to the side of their hips and a little under the belly, so that folded the
// knees can lie out on the ground, square to the line from hip to foot.
const STANCE = [[-140, 70], [140, 70], [-145, -95], [145, -95]];
const GAIT_LONG = 40;              // how much further apart, fore and aft, the feet fall walking
const UPPER = 305, LOWER = 305;
const HIGH = 548;                  // hip joints above the ground, standing
const LOW = 30;                    // and lying

// The back, standing and lying (up, forward of the body's middle), and the two lengths from it:
// back to rump and back to withers, with the way each runs from level (up positive). Only
// the angles change as it gets up, so neither length ever does.
const BACK_AT = [50, -45], BACK_LOW = [22, -40];
const TO_RUMP = Math.hypot(45, 105), TO_WITHERS = Math.hypot(28, 163);
const RUMP_RUNS = [Math.atan2(-45, 105), -0.17], WITHERS_RUNS = [Math.atan2(-28, 163), -0.107];
// The neck: four lengths from the withers to the snout; how each lies when curled asleep
// (turned toward the head's side) and how it is carried standing (raised from level).
const NECK = [182, 214, 138, 106];
const CURL = [0.7, 1.72, 2.76, 3.25];
// Steeply up from the withers, over at the top, and the long head hung to look at the ground
// (the shape in the sky: theTall).
const CARRY = [1.22, 0.79, -1.16, -1.33];
const STIRRED = [0.03, 0.12, 0.2, 0.1];

const NAMES = ['rump', 'back', 'withers', 'neck1', 'neck2', 'head', 'snout', 'hip', 'knee', 'foot'];
const RADII_LOW = [112, 128, 88, 62, 48, 52, 28, 62, 34, 22];
const RADII_HIGH = [108, 122, 80, 44, 31, 40, 17, 44, 25, 19];

// Getting up: [seconds, back hips, front hips, shift forward, lean]. Weight first, then the
// hind legs, a gathering, then the front.
const KEYS = [
  [0, LOW, LOW, 0, 0],
  [4, 46, 48, -6, 0.045],
  [8, 36, 34, 32, -0.03],
  [12, 70, 34, 44, 0],
  [21, 318, 176, 28, 0.032],
  [24.5, 306, 170, 16, -0.024],
  [31, 452, 318, -4, 0.026],
  [38, 540, 534, -20, -0.014],
  [42, 559, 562, -6, 0.007],
  [RISE, HIGH, HIGH, 0, 0],
];
const NECK_UP = [21, RISE];

const EMPTY = Object.freeze([]);

const slopeAt = (k, column) => (k <= 0 || k >= KEYS.length - 1 ? 0 : (KEYS[k + 1][column] - KEYS[k - 1][column]) / (KEYS[k + 1][0] - KEYS[k - 1][0]));

// One column of KEYS at time t, as a smooth curve through the keys that is level at both ends.
function keyed(t, column) {
  const last = KEYS.length - 1;
  if (t <= 0) return KEYS[0][column];
  if (t >= KEYS[last][0]) return KEYS[last][column];
  let i = 0;
  while (t > KEYS[i + 1][0]) i++;
  const a = KEYS[i], b = KEYS[i + 1], h = b[0] - a[0], u = (t - a[0]) / h;
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * a[column] + (u3 - 2 * u2 + u) * h * slopeAt(i, column) + (-2 * u3 + 3 * u2) * b[column] + (u3 - u2) * h * slopeAt(i + 1, column);
}

// ---------------------------------------------------------------- the lie of the land

// Heights and wood round a point, kept for good so that the pose never depends on where the
// traveller happens to be. With a graphics context it is the same map the animals use.
function survey(land, seed, x, z, habitat) {
  if (habitat) return habitat.snapshot(x, z);
  if (land.gl) {
    const map = new Habitat(land.gl, seed);
    map.update(x, z, true);
    return { height: (a, b) => map.height(a, b), forest: (a, b) => map.forest(a, b) };
  }
  const step = 12, n = 385, half = (n - 1) / 2;
  const points = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) points.push([x + (i - half) * step, z + (j - half) * step]);
  const h = Float32Array.from(land.query(points, 6), (s) => s.h);
  return { height: grid(h, n, x - half * step, z - half * step, step), forest: () => 0 };
}

function grid(data, n, x0, z0, step) {
  return (x, z) => {
    const fx = (x - x0) / step, fz = (z - z0) / step;
    if (!(fx >= 0 && fz >= 0 && fx < n - 1 && fz < n - 1)) return -80;
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * n + i;
    return (data[a] * (1 - u) + data[a + 1] * u) * (1 - v) + (data[a + n] * (1 - u) + data[a + n + 1] * u) * v;
  };
}

// ---------------------------------------------------------------- where it lies

const LOOPS = [[460, 380], [520, 340], [420, 420], [380, 300], [600, 320], [330, 260]];
// How well placed a bed is, best first: well inside the first view (within 35 degrees of the
// way you wake facing, and not hidden), then near its edge, then in view to one side, then
// ahead though hidden, then in view behind, then merely a bed.
const TIERS = 6;
const tierOf = (seen, off) => (seen && off <= 35 ? 0 : seen && off <= 50 ? 1 : seen && off <= 90 ? 2 : off <= 50 ? 3 : seen ? 4 : 5);

// What must be low under the folded body: right (toward the head's side) and forward.
const BED = [];
for (const lx of [-240, -120, 0, 120, 240, 350]) for (const lz of [-340, -170, 0, 170, 310]) BED.push([lx, lz]);

function chooseSite(land, seed, spawn, avoid) {
  const rng = createRng(hashInts(seed, 0x51ee));
  const step = 40, half = 118, n = half * 2 + 1;
  const points = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) points.push([spawn.x + (i - half) * step, spawn.z + (j - half) * step]);
  const heights = Float32Array.from(land.query(points, 8), (s) => s.h);
  const h = grid(heights, n, spawn.x - half * step, spawn.z - half * step, step);
  const journey = (x, z) => (seed === 42 ? journeyDistance(x, z, spawn) : 1e9);
  const dry = (x, z) => {
    const y = h(x, z);
    return y > -0.9 && y < 280 && Math.hypot(h(x + 30, z) - h(x - 30, z), h(x, z + 30) - h(x, z - 30)) / 60 < 0.32;
  };

  // First every bed: a centre, a heading, and which side the head curls to.
  const beds = [];
  const turn = rng() * TAU;
  for (let dz = -3960; dz <= 3960; dz += 120) {
    for (let dx = -3960; dx <= 3960; dx += 120) {
      const far = Math.hypot(dx, dz);
      if (far < 2050 || far > 3950) continue;
      const x = spawn.x + dx, z = spawn.z + dz;
      const clear = journey(x, z);
      // The whole of it, not only its middle, 800 m clear of the journey.
      if (clear < 1340 || h(x, z) > 220 || h(x, z) < -100) continue;
      // Ground is judged from the bed itself, or from the sea where it lies in water.
      const base = Math.max(h(x, z), 0);
      for (let k = 0; k < 12; k++) {
        const yaw = turn + (k / 12) * TAU, fx = Math.sin(yaw), fz = -Math.cos(yaw);
        for (const side of [1, -1]) {
          // The head's side must be a shore a horse can stand on.
          const ax = x - fz * side * 450 + fx * 50, az = z + fx * side * 450 + fz * 50;
          const head = dry(ax, az) ? 0 : dry(ax + 40, az) || dry(ax - 40, az) || dry(ax, az + 40) || dry(ax, az - 40) ? 2 : 30;
          // And not under a bank: some way down to it has to be open.
          let wall = 0;
          if (head < 30) {
            wall = 1e9;
            for (let w = 0; w < 8; w++) {
              const cx = Math.cos((w / 8) * TAU), cz = Math.sin((w / 8) * TAU);
              wall = Math.min(wall, Math.max(0, h(ax + cx * 110, az + cz * 110) - 22, h(ax + cx * 220, az + cz * 220) - 34, h(ax + cx * 330, az + cz * 330) - 55));
            }
          }
          let high = 0, deep = 0, lo = 1e9, hi = -1e9, hilly = 0;
          for (let b = 0; b < BED.length; b++) {
            const lx = BED[b][0] * side, lz = BED[b][1];
            const y = h(x - fz * lx + fx * lz, z + fx * lx + fz * lz);
            high += Math.max(0, y - base - 28);
            if (y > base + 35) hilly++;
            deep += Math.max(0, Math.min(base, h(x, z)) - 20 - y);
            lo = Math.min(lo, Math.max(y, base - 20));
            hi = Math.max(hi, Math.max(y, base - 20));
          }
          const share = hilly / BED.length;
          const cost = head + wall / 8 + high / 90 + deep / 120 + (hi - lo) / 14 + share * 12;
          // Flat ground or shallows: little of the ground round it standing over it, and
          // nothing that would hide it. Lower beds are the better.
          beds.push({ x, z, yaw, side, cost: cost + base / 40, far, base, hi, shore: head < 30, fit: head < 30 && share <= 0.42 && hi - base <= 150 });
        }
      }
    }
  }
  beds.sort((a, b) => b.shore - a.shore || b.fit - a.fit || a.cost - b.cost);

  // Then, for the best of them, the walk, the way round it and the view of it.
  const whale = [spawn.x + Math.sin(spawn.yaw - 0.55) * 3000, spawn.z - Math.cos(spawn.yaw - 0.55) * 3000];
  const seen = (x, z, top) => {
    for (let i = 1; i < 48; i++) {
      const u = i / 50;
      if (h(lerp(spawn.x, x, u), lerp(spawn.z, z, u)) > lerp(spawn.y + 6, top, u)) return false;
    }
    return true;
  };
  let best = null;
  const tried = [];
  const offOf = (x, z) => {
    const a = Math.atan2(x - spawn.x, -(z - spawn.z)) - spawn.yaw;
    return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) * 180 / Math.PI;
  };
  // A share for each kind of position, so plentiful good ground elsewhere never keeps what
  // lies ahead from being looked at.
  const left = [320, 120, 60, 60, 40, 40];
  for (let i = 0; i < beds.length; i++) {
    const bed = beds[i];
    // Spread over the country rather than the same field turned a few ways.
    if (tried.some((t) => Math.hypot(t.x - bed.x, t.z - bed.z) < 130)) continue;
    const which = tierOf(seen(bed.x, bed.z, Math.max(h(bed.x, bed.z), 0) + 190), offOf(bed.x, bed.z));
    if (!left[which]) continue;
    left[which]--;
    tried.push(bed);
    const { x, z, yaw } = bed, fx = Math.sin(yaw), fz = -Math.cos(yaw);
    const ground = Math.max(h(x, z), 0);
    // A bed with nowhere to stand by its head is no bed at all: it could never be called.
    if (!bed.shore) continue;
    let walk = 1e9, loop = LOOPS[0], turnTo = 1, sunk = 0;
    for (const [a, b] of LOOPS) {
      for (const way of [1, -1]) {
        let cost = (a + b < 700 ? 1.5 : 0), under = 0, lowest = 1e9, highest = -1e9;
        for (let k = 0; k < 40; k++) {
          const th = (k / 40) * TAU;
          const along = a * Math.sin(th), across = way * b * (1 - Math.cos(th));
          let tx = a * Math.cos(th), tr = way * b * Math.sin(th);
          const l = Math.hypot(tx, tr);
          tx /= l;
          tr /= l;
          // Both lines of footfalls.
          for (const lane of [-110, 110]) {
            const f = along - tr * lane, r = across + tx * lane;
            const px = x + fx * f - fz * r, pz = z + fz * f + fx * r, y = h(px, pz);
            cost += (Math.max(0, y - ground - 40) + Math.max(0, Math.min(ground, h(x, z)) - 34 - y)) / 130;
            under += Math.max(0, -70 - y) / 60;
            lowest = Math.min(lowest, y);
            highest = Math.max(highest, y);
            if (journey(px, pz) < 800) cost += 40;
          }
        }
        under += Math.max(0, highest - lowest - 160) / 6;
        if (cost + under < walk + sunk) [walk, loop, turnTo, sunk] = [cost, [a, b], way, under];
      }
    }
    // The lap has to be flyable under its ceiling: nothing on the ring standing near it.
    let ring = 0, crag = 0;
    for (let k = 0; k < 48; k++) {
      const over = h(x + Math.cos((k / 48) * TAU) * CIRCLE, z + Math.sin((k / 48) * TAU) * CIRCLE) - ground;
      ring += Math.max(0, over - 200) / 50;
      crag = Math.max(crag, over);
    }
    const visible = seen(x, z, ground + 190);
    const ahead = Math.cos(Math.atan2(x - spawn.x, -(z - spawn.z)) - spawn.yaw);
    let crowd = Math.abs(Math.hypot(x - whale[0], z - whale[1]) - 820) < 350 ? 2 : 0;
    // Whatever already stands there: not under its body, and not in its way.
    const inTheWay = (o) => {
      const [a, b] = loop;
      for (let k = 0; k < 24; k++) {
        const th = (k / 24) * TAU, f = a * Math.sin(th), r = turnTo * b * (1 - Math.cos(th));
        if (Math.hypot(x + fx * f - fz * r - o.x, z + fz * f + fx * r - o.z) < o.r + 130) return true;
      }
      return false;
    };
    for (const o of avoid) crowd += (Math.hypot(o.x - x, o.z - z) < 480 + o.r ? 8 : 0) + (inTheWay(o) ? 6 : 0);
    // Well in view wherever any bed serves at all: somewhere to stand, a way round that can
    // be flown, a walk its legs can manage, and nothing already there. Rough ground only
    // counts between beds that are equally well placed.
    const serves = crag <= CEILING - 80 && sunk <= 25 && crowd < 6 && bed.hi - bed.base <= 260;
    const tier = serves ? tierOf(visible, offOf(x, z)) : TIERS;
    const shore = Math.max(0, h(x - fz * bed.side * 450 + fx * 50, z + fx * bed.side * 450 + fz * 50) - ground - 40) / 8;
    const cost = bed.cost + walk + sunk + shore + ring + crowd + (1 - ahead) * 2.4 + Math.abs(bed.far - 2700) / 900 + (serves || visible ? 0 : 24);
    if (!best || tier < best.tier || (tier === best.tier && cost < best.cost)) best = { ...bed, tier, cost, loop, way: turnTo, visible, walkCost: walk };
  }
  // A world with no bed at all still gets its giant, in the water ahead.
  return best || {
    x: spawn.x + Math.sin(spawn.yaw) * 2600, z: spawn.z - Math.cos(spawn.yaw) * 2600,
    yaw: spawn.yaw + Math.PI / 2, side: 1, loop: LOOPS[0], way: 1, visible: true, cost: 999, walkCost: 999,
  };
}

// Two open slopes near it to cut the figures on.
function chooseCarvings(field, seed, spawn, site, loopAt, avoid) {
  const rng = createRng(hashInts(seed, 0xca27e));
  const R = 112;
  function judge(x, z) {
    let wood = 0, steep = 0, dryN = 0, n = 0;
    for (let i = -3; i <= 3; i++) {
      for (let j = -3; j <= 3; j++) {
        const X = x + (i / 3) * R, Z = z + (j / 3) * R, y = field.height(X, Z);
        n++;
        if (y < 2 || y > 650) continue;
        dryN++;
        wood += field.forest(X, Z);
        steep += Math.hypot(field.height(X + 12, Z) - field.height(X - 12, Z), field.height(X, Z + 12) - field.height(X, Z - 12)) / 24;
      }
    }
    return { dry: dryN / n, wood: dryN ? wood / dryN : 1, steep: dryN ? steep / dryN : 1 };
  }
  const found = [];
  const offset = rng() * TAU;
  const toSpawn = Math.atan2(spawn.z - site.z, spawn.x - site.x);
  for (let k = 0; k < 2; k++) {
    let best = null;
    for (const [near, far, need] of [[600, 1100, 0.86], [560, 1600, 0.74], [540, 2100, 0.45], [540, 2100, 0]]) {
      for (let r = near; r <= far; r += 80) {
        for (let a = 0; a < 48; a++) {
          const angle = offset + (a / 48) * TAU;
          const x = site.x + Math.cos(angle) * r, z = site.z + Math.sin(angle) * r;
          if (found.some((f) => Math.hypot(f.x - x, f.z - z) < 340)) continue;
          if (avoid.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 200)) continue;
          if (seed === 42 && journeyDistance(x, z, spawn) < 450) continue;
          if (field.height(x, z) < 4) continue;
          const q = judge(x, z);
          if (q.dry < need || (need > 0.5 && (q.wood > 0.3 || q.steep > 0.55))) continue;
          let walked = 1e9;
          for (let i = 0; i < loopAt.length; i += 2) walked = Math.min(walked, Math.hypot(loopAt[i] - x, loopAt[i + 1] - z));
          const score = q.dry * 2 - q.wood * 3.5 - Math.abs(q.steep - 0.24) * 2 - r / 900
            + Math.cos(angle - toSpawn) * 0.35 - Math.max(0, 240 - walked) / 160;
          if (!best || score > best.score) best = { x, z, score };
        }
      }
      if (best) break;
    }
    best ||= { x: site.x + Math.cos(offset + k * 2) * 700, z: site.z + Math.sin(offset + k * 2) * 700 };
    // The top of the picture lies uphill; on the flat it points at the sleeper.
    const gx = field.height(best.x + 60, best.z) - field.height(best.x - 60, best.z);
    const gz = field.height(best.x, best.z + 60) - field.height(best.x, best.z - 60);
    const steepEnough = Math.hypot(gx, gz) > 10;
    best.rot = Math.atan2(steepEnough ? gx : site.x - best.x, -(steepEnough ? gz : site.z - best.z));
    found.push(best);
  }
  return found;
}

// ----------------------------------------------------------------

// avoid: what already stands in the country, [{ x, z, r }], to be neither lain on nor cut over.
export function createSleeper({ land, seed, spawn, persist = false, avoid = [], habitat = null }) {
  const site = chooseSite(land, seed, spawn, avoid);
  const field = survey(land, seed, site.x, site.z, habitat);
  const ground = field.height;
  const headSide = site.side;

  // ------------------------------------------------------------ the way it walks

  // An ellipse that leaves the bed the way the body lies, kept as even steps along it.
  const WAYS = 1024;
  const wayX = new Float64Array(WAYS + 1), wayZ = new Float64Array(WAYS + 1);
  const wayFx = new Float64Array(WAYS + 1), wayFz = new Float64Array(WAYS + 1);
  let length = 0;
  {
    const [a, b] = site.loop, fx = Math.sin(site.yaw), fz = -Math.cos(site.yaw), way = site.way;
    const at = (th) => {
      const along = a * Math.sin(th), across = way * b * (1 - Math.cos(th));
      return [site.x + fx * along - fz * across, site.z + fz * along + fx * across];
    };
    const fine = 4096, run = new Float64Array(fine + 1);
    let last = at(0);
    for (let i = 1; i <= fine; i++) {
      const p = at((i / fine) * TAU);
      run[i] = run[i - 1] + Math.hypot(p[0] - last[0], p[1] - last[1]);
      last = p;
    }
    length = run[fine];
    let j = 0;
    for (let i = 0; i <= WAYS; i++) {
      const s = (i / WAYS) * length;
      while (j < fine - 1 && run[j + 1] < s) j++;
      const th = ((j + (s - run[j]) / (run[j + 1] - run[j] || 1)) / fine) * TAU;
      [wayX[i], wayZ[i]] = at(th);
      const along = a * Math.cos(th), across = way * b * Math.sin(th);
      const tx = fx * along - fz * across, tz = fz * along + fx * across, l = Math.hypot(tx, tz);
      wayFx[i] = tx / l;
      wayFz[i] = tz / l;
    }
  }
  const stride = length / STRIDES;
  const pace = length / (WALK - EASE);
  const at = { x: 0, z: 0, fx: 0, fz: 1 };
  function along(s) {
    const u = clamp(s / length) * WAYS, i = Math.min(WAYS - 1, u | 0), k = u - i;
    at.x = wayX[i] + (wayX[i + 1] - wayX[i]) * k;
    at.z = wayZ[i] + (wayZ[i + 1] - wayZ[i]) * k;
    const fx = wayFx[i] + (wayFx[i + 1] - wayFx[i]) * k, fz = wayFz[i] + (wayFz[i + 1] - wayFz[i]) * k;
    const l = Math.hypot(fx, fz);
    at.fx = fx / l;
    at.fz = fz / l;
    return at;
  }
  // How far along it has come w seconds into the walk: gathering, steady, easing.
  function gone(w) {
    const t = clamp(w, 0, WALK);
    const ramp = (x) => pace * EASE * (x * x * x - (x * x * x * x) / 2);
    if (t < EASE) return ramp(t / EASE);
    if (t > WALK - EASE) return length - ramp((WALK - t) / EASE);
    return pace * (t - EASE / 2);
  }

  // ------------------------------------------------------------ where every foot will fall

  // plants[leg] holds STRIDES + 1 places: the first is where it stood up.
  const plants = LEGS.map(() => new Float64Array((STRIDES + 1) * 3));
  const asked = [];
  for (let leg = 0; leg < 4; leg++) {
    for (let k = 0; k <= STRIDES; k++) {
      // Each is laid where it will be square under the body half-way through its stance.
      const s = k === 0 ? 0 : k === STRIDES ? length : clamp((k - 1 + OFFSET[leg] + SWING + (1 - SWING) / 2) * stride, 0, length);
      const p = along(s);
      const lx = STANCE[leg][0], lz = STANCE[leg][1] + (k === 0 || k === STRIDES ? 0 : (FRONT[leg] ? GAIT_LONG : -GAIT_LONG));
      const x = p.x - p.fz * lx + p.fx * lz, z = p.z + p.fx * lx + p.fz * lz;
      plants[leg][k * 3] = x;
      plants[leg][k * 3 + 2] = z;
      asked.push([x, z]);
    }
  }
  asked.push([site.x, site.z]);
  const exact = land.query(asked, 2);
  for (let leg = 0; leg < 4; leg++) {
    for (let k = 0; k <= STRIDES; k++) plants[leg][k * 3 + 1] = exact[leg * (STRIDES + 1) + k].h + 5;
  }
  const bedY = exact[exact.length - 1].h;
  const place = { x: site.x, y: bedY, z: site.z, yaw: site.yaw, radius: 440, visible: site.visible };

  // ------------------------------------------------------------ the skeleton

  const joints = {};
  for (const name of ['rump', 'back', 'withers', 'neck1', 'neck2', 'head', 'snout']) joints[name] = [0, 0, 0];
  for (const leg of LEGS) for (const part of ['hip', 'knee', 'foot']) joints[part + leg] = [0, 0, 0];
  const radii = {};
  NAMES.forEach((name, i) => { radii[name] = RADII_LOW[i]; });
  const skeleton = { joints, radii, face: [0, 0, 1] };

  const neck = [joints.withers, joints.neck1, joints.neck2, joints.head, joints.snout];
  const neckRadius = ['neck1', 'neck2', 'head', 'snout'];
  const hips = LEGS.map((l) => joints['hip' + l]);
  const knees = LEGS.map((l) => joints['knee' + l]);
  const feet = LEGS.map((l) => joints['foot' + l]);

  // The body's own frame: where its middle is and how it is turned.
  const body = { x: 0, y: 0, z: 0, fx: 0, fz: 1, pitch: 0, roll: 0 };
  function put(out, lx, ly, lz) {
    const cr = Math.cos(body.roll), sr = Math.sin(body.roll), cp = Math.cos(body.pitch), sp = Math.sin(body.pitch);
    const x = lx * cr + ly * sr, y0 = -lx * sr + ly * cr;
    const y = y0 * cp + lz * sp, z = -y0 * sp + lz * cp;
    out[0] = body.x - body.fz * x + body.fx * z;
    out[1] = body.y + y;
    out[2] = body.z + body.fx * x + body.fz * z;
  }

  // Two bones from hip to foot, the knee bent toward (px, py, pz).
  function knee(out, hip, foot, px, py, pz) {
    let cx = foot[0] - hip[0], cy = foot[1] - hip[1], cz = foot[2] - hip[2];
    let d = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1;
    cx /= d;
    cy /= d;
    cz /= d;
    d = clamp(d, UPPER - LOWER + 0.5, UPPER + LOWER - 0.5);
    const a = (UPPER * UPPER - LOWER * LOWER + d * d) / (2 * d);
    const r = Math.sqrt(Math.max(0, UPPER * UPPER - a * a));
    const k = px * cx + py * cy + pz * cz;
    px -= cx * k;
    py -= cy * k;
    pz -= cz * k;
    const l = Math.sqrt(px * px + py * py + pz * pz) || 1;
    px /= l;
    py /= l;
    pz /= l;
    // Never down through the ground: swung round the line from hip to foot, toward the sky,
    // just far enough to rest on it.
    const bx = hip[0] + cx * a, by = hip[1] + cy * a, bz = hip[2] + cz * a;
    const floor = ground(bx + px * r, bz + pz * r) + 4;
    if (by + py * r < floor && r > 1) {
      let qx = -cy * cx, qy = 1 - cy * cy, qz = -cy * cz;
      const d2 = qx * px + qy * py + qz * pz;
      qx -= px * d2;
      qy -= py * d2;
      qz -= pz * d2;
      const m = Math.sqrt(qx * qx + qy * qy + qz * qz);
      if (m > 1e-6) {
        qx /= m;
        qy /= m;
        qz /= m;
        const most = Math.sqrt(py * py + qy * qy) || 1;
        const turn = Math.max(0, Math.atan2(qy, py) - Math.acos(clamp((floor - by) / (r * most), -1, 1)));
        const c = Math.cos(turn), s = Math.sin(turn);
        px = px * c + qx * s;
        py = py * c + qy * s;
        pz = pz * c + qz * s;
      }
    }
    out[0] = bx + px * r;
    out[1] = by + py * r;
    out[2] = bz + pz * r;
  }

  // The height the legs stand from: the mean of the ground under the four feet, drawn down
  // toward the lowest where they differ, so that over rough ground the body eases lower
  // well before any leg runs out.
  const under = [0, 0, 0, 0];
  function standing() {
    const least = Math.min(under[0], under[1], under[2], under[3]);
    let sum = 0, mean = 0;
    for (let i = 0; i < 4; i++) {
      sum += Math.exp(-(under[i] - least) / 18);
      mean += under[i] / 4;
    }
    const low = least - 18 * Math.log(sum / 4);
    return low + 30 * (1 - Math.exp(-Math.max(0, mean - low) / 30));
  }

  // No hip further from its foot than the leg is long: the body comes down onto that bound,
  // easing, so that no bone ever has to stretch.
  function bound() {
    const reach = (UPPER + LOWER) * 0.985;
    for (let i = 0; i < 4; i++) {
      const hip = hips[i];
      put(hip, HIP[i][0], HIP[i][1], HIP[i][2]);
      const dx = hip[0] - feet[i][0], dz = hip[2] - feet[i][2];
      const over = hip[1] - (feet[i][1] + Math.sqrt(Math.max(0, reach * reach - dx * dx - dz * dz)) - 16);
      if (over > 0) body.y -= over - 16 * (1 - Math.exp(-over / 16));
    }
  }

  // The legs, with each foot where it already is. `risen` says how far each has left the
  // folded shape, in which the knees lie out along the ground.
  const risen = [1, 1, 1, 1];
  function limbs() {
    for (let i = 0; i < 4; i++) {
      const hip = hips[i], foot = feet[i];
      put(hip, HIP[i][0], HIP[i][1], HIP[i][2]);
      const front = FRONT[i] ? 1 : -1, side = SIDE[i], rx = -body.fz, rz = body.fx;
      const k = smoothstep(0, 1, risen[i]);
      // Folded, out and onward; standing, front knees nearly straight ahead and hind behind.
      const out = side * lerp(0.47, 0.22, k), on = front * lerp(0.88, 0.975, k);
      let px = rx * out + body.fx * on, py = 0, pz = rz * out + body.fz * on;
      if (k < 0.6) {
        // Low down, the knee rests on whatever ground is out there, above or below.
        const l = Math.hypot(px, pz);
        px /= l;
        pz /= l;
        const ex = hip[0] - foot[0], ey = hip[1] - foot[1], ez = hip[2] - foot[2];
        const r = Math.sqrt(Math.max(1, UPPER * UPPER - (ex * ex + ey * ey + ez * ez) / 4));
        const mx = (hip[0] + foot[0]) / 2, my = (hip[1] + foot[1]) / 2, mz = (hip[2] + foot[2]) / 2;
        py = clamp((ground(mx + px * r, mz + pz * r) + 12 - my) / r, -0.7, 0.7) * (1 - smoothstep(0, 0.6, k));
        const flat = Math.sqrt(1 - py * py);
        px *= flat;
        pz *= flat;
      }
      knee(knees[i], hip, foot, px, py, pz);
    }
  }

  // The neck from the withers: yaw and rise of each length. A joint never sinks into the
  // ground it lies on.
  function crane(yaws, lifts) {
    for (let i = 0; i < 4; i++) {
      const from = neck[i], to = neck[i + 1];
      const sy = Math.sin(yaws[i]), cy = Math.cos(yaws[i]);
      const ax = -body.fz * sy + body.fx * cy, az = body.fx * sy + body.fz * cy;
      let up = Math.sin(lifts[i]), flat = Math.cos(lifts[i]);
      const least = ground(from[0] + ax * flat * NECK[i], from[2] + az * flat * NECK[i]) + radii[neckRadius[i]] * 0.45;
      if (from[1] + up * NECK[i] < least) {
        up = clamp((least - from[1]) / NECK[i], -1, 1);
        flat = Math.sqrt(1 - up * up);
      }
      to[0] = from[0] + ax * flat * NECK[i];
      to[1] = from[1] + up * NECK[i];
      to[2] = from[2] + az * flat * NECK[i];
    }
    const f = skeleton.face, h = joints.head, s = joints.snout;
    const x = s[0] - h[0], y = s[1] - h[1], z = s[2] - h[2], l = Math.sqrt(x * x + y * y + z * z) || 1;
    f[0] = x / l;
    f[1] = y / l;
    f[2] = z / l;
  }

  const yaws = [0, 0, 0, 0], lifts = [0, 0, 0, 0];

  function shape(up, swell) {
    for (let i = 0; i < NAMES.length; i++) radii[NAMES[i]] = lerp(RADII_LOW[i], RADII_HIGH[i], up);
    radii.rump += swell * 5;
    radii.back += swell * 7;
    radii.withers += swell * 5;
  }

  // The breath lifts the whole back a little; the swelling itself is in the radii.
  function spine(up, swell) {
    const y = lerp(BACK_LOW[0], BACK_AT[0], up) + swell * 5, z = lerp(BACK_LOW[1], BACK_AT[1], up);
    const r = lerp(RUMP_RUNS[1], RUMP_RUNS[0], up), f = lerp(WITHERS_RUNS[1], WITHERS_RUNS[0], up);
    put(joints.rump, 0, y + Math.sin(r) * TO_RUMP, z - Math.cos(r) * TO_RUMP);
    put(joints.back, 0, y, z);
    put(joints.withers, 0, y + Math.sin(f) * TO_WITHERS, z + Math.cos(f) * TO_WITHERS);
  }

  let asleepLimbsValid = false;

  // Lying, getting up, or (run backwards) lying down. tau seconds into getting up; stir is how
  // far it has already stirred; breath is 0..1.
  function poseRising(tau, stir, breath) {
    const hb = Math.max(LOW - 4, keyed(tau, 1)), hf = Math.max(LOW - 4, keyed(tau, 2));
    const shift = keyed(tau, 3), lean = keyed(tau, 4);
    const up = smoothstep(LOW, HIGH, (hb + hf) / 2);
    const swell = (breath + stir * 0.5) * (1 - smoothstep(0, 8, tau));

    if (tau !== 0 || !asleepLimbsValid) {
      for (let i = 0; i < 4; i++) {
        feet[i][0] = plants[i][0];
        feet[i][1] = plants[i][1];
        feet[i][2] = plants[i][2];
        under[i] = plants[i][1];
      }
      const low = standing();
      const sp = clamp((hf - hb) / 245, -0.62, 0.62);
      body.fx = Math.sin(place.yaw);
      body.fz = -Math.cos(place.yaw);
      body.pitch = Math.asin(sp);
      body.roll = lean;
      body.x = place.x + body.fx * shift;
      body.z = place.z + body.fz * shift;
      body.y = low - 5 + hb + 45 * Math.cos(body.pitch) + 135 * sp;
      risen[0] = risen[1] = smoothstep(0.1, 0.72, (hf - LOW) / (HIGH - LOW));
      risen[2] = risen[3] = smoothstep(0.1, 0.72, (hb - LOW) / (HIGH - LOW));
      bound();
      shape(up, swell);
      spine(up, swell);
      limbs();
      asleepLimbsValid = tau === 0;
    } else {
      shape(up, swell);
      spine(up, swell);
    }

    // The head stays down while the body goes up under it, and is lifted last.
    const raise = clamp((tau - NECK_UP[0]) / (NECK_UP[1] - NECK_UP[0]));
    const w = joints.withers;
    const drop = clamp((w[1] - ground(w[0], w[2]) - 46) / (NECK[0] + NECK[1] + NECK[2]), -0.2, 0.93);
    const lie = -Math.asin(drop);
    const toss = smoothstep(0.55, 0.8, raise) * (1 - smoothstep(0.8, 1, raise));
    for (let i = 0; i < 4; i++) {
      const r = smoothstep(i * 0.05, 0.85 + i * 0.05, raise);
      yaws[i] = lerp(CURL[i] * headSide, 0, smoothstep(0.05, 0.95, raise));
      const down = (i === 3 ? lie * 0.4 - 0.1 : lie) + STIRRED[i] * stir * (1 - raise);
      lifts[i] = lerp(down, CARRY[i], r) + (i >= 2 ? toss * 0.15 : 0);
    }
    crane(yaws, lifts);
  }

  // w seconds into the walk.
  function poseWalking(w, breath) {
    asleepLimbsValid = false;
    const s = gone(w), phase = s / stride;
    const env = smoothstep(0, 14, w) * smoothstep(WALK, WALK - 14, w);
    let fore = 0, lean = 0, shift = 0;
    for (let i = 0; i < 4; i++) {
      const p = plants[i], foot = feet[i];
      // k counts the strides this foot has finished; u runs while it is in the air.
      const since = phase - OFFSET[i];
      const n = clamp(Math.floor(since), -1, STRIDES);
      let k, u = 0;
      if (n < 0) k = 0;
      else if (n >= STRIDES) k = STRIDES;
      else if (since - n < SWING) {
        k = n;
        u = (since - n) / SWING;
      } else k = n + 1;
      const a = k * 3;
      let y;
      if (u > 0) {
        const over = smoothstep(0.1, 0.9, u), air = smoothstep(0, 0.34, u) * (1 - smoothstep(0.66, 1, u));
        foot[0] = lerp(p[a], p[a + 3], over);
        foot[2] = lerp(p[a + 2], p[a + 5], over);
        y = lerp(p[a + 1], p[a + 4], over);
        foot[1] = y + air * FOOT_LIFT;
        // The weight goes over to the other side before the foot comes up.
        const bear = Math.sin(Math.PI * u);
        lean -= SIDE[i] * bear * bear * 0.022;
        shift -= SIDE[i] * bear * bear * 13;
      } else {
        foot[0] = p[a];
        foot[1] = p[a + 1];
        foot[2] = p[a + 2];
        y = p[a + 1];
      }
      under[i] = y;
      fore += (FRONT[i] ? y : -y) / 2;
    }
    // The body sinks a little as each foot takes the weight: quickly, and slowly back.
    let dip = 0;
    for (let i = 0; i < 4; i++) {
      const after = ((((phase - OFFSET[i] - SWING) % 1) + 1) % 1) / 0.3;
      if (after < 1) dip += 45 * after * after * (1 - after) ** 4;
    }
    const p = along(s);
    body.fx = p.fx;
    body.fz = p.fz;
    body.x = p.x - p.fz * shift * env;
    body.z = p.z + p.fx * shift * env;
    body.pitch = (clamp(fore / 270, -0.14, 0.14) * 0.6 - dip * 0.006) * env;
    body.roll = lean * env;
    const bob = (Math.sin(phase * TAU * 2 - 0.6) * 6 - dip * 11) * env;
    body.y = standing() - 5 + HIGH + 45 + bob;
    bound();
    risen[0] = risen[1] = risen[2] = risen[3] = 1;
    shape(1, breath * 0.4 * env);
    spine(1, breath * 0.4 * env);
    limbs();
    // The head hangs, and sways very slowly: side to side over some twenty seconds, and a
    // little fore and aft.
    const sway = Math.sin((w * TAU) / 23) * 0.13 + Math.sin((w * TAU) / 61) * 0.1;
    const swing = Math.sin((w * TAU) / 19);
    for (let i = 0; i < 4; i++) {
      yaws[i] = sway * (i === 0 ? 0.3 : i === 1 ? 1 : 2) * env;
      lifts[i] = CARRY[i] + swing * (i === 0 ? 0 : i === 1 ? 0.025 : i === 2 ? 0.06 : 0.09) * env;
    }
    crane(yaws, lifts);
  }

  // ------------------------------------------------------------ the figures

  const loopAt = [];
  for (let i = 0; i < WAYS; i += 32) loopAt.push(wayX[i], wayZ[i]);
  const carved = chooseCarvings(field, seed, spawn, place, loopAt, avoid);
  const clues = carved.map((c, i) => ({
    id: i === 0 ? 'sleeper-round' : 'sleeper-call', type: FIGURE + i,
    x: c.x, z: c.z, r: 112, rot: c.rot, understood: false, step: null,
  }));

  // Where the head lies, and the nearest good standing ground just beyond it.
  poseRising(0, 0, 0);
  const snout = [...joints.snout];
  const call = (() => {
    const mx = (snout[0] + joints.head[0]) / 2, mz = (snout[2] + joints.head[2]) / 2;
    const dx = mx - place.x, dz = mz - place.z, l = Math.hypot(dx, dz) || 1;
    const bx = mx + (dx / l) * 80, bz = mz + (dz / l) * 80;
    for (let r = 0; r <= 220; r += 20) {
      let best = null;
      for (let k = 0; k < (r ? 24 : 1); k++) {
        const x = bx + Math.cos((k / 24) * TAU) * r, z = bz + Math.sin((k / 24) * TAU) * r;
        const y = ground(x, z);
        const slope = Math.hypot(ground(x + 8, z) - ground(x - 8, z), ground(x, z + 8) - ground(x, z - 8)) / 16;
        const clear = Math.hypot(x - joints.head[0], z - joints.head[2]) > 95 && Math.hypot(x - snout[0], z - snout[2]) > 65;
        // Dry, or shallow enough to stand in.
        if (!(y > -0.9 && slope < 0.35 && clear && Math.hypot(x - place.x, z - place.z) > l + 30)) continue;
        let banks = 0;
        for (let w = 0; w < 12; w++) {
          const cx = Math.cos((w / 12) * TAU), cz = Math.sin((w / 12) * TAU);
          banks += Math.max(0, ground(x + cx * 60, z + cz * 60) - y - 12, ground(x + cx * 140, z + cz * 140) - y - 25);
        }
        const score = slope + banks / 400;
        if (!best || score < best.score) best = { x, z, score };
      }
      if (best) return [best.x, best.z];
    }
    return [bx, bz];
  })();
  const STEPS = [
    { verb: 'circle', centre: [place.x, place.z], radius: CIRCLE, ceiling: Math.max(place.y, 0) + CEILING, clockwise: true },
    { verb: 'call', at: call, within: CALL_WITHIN },
  ];

  // ------------------------------------------------------------ memory

  const key = `fernweh:${seed}:sleeper`;
  const state = { phase: 'asleep', t: 0, wake: 0, breath: 0, circle: 0, woken: false };
  if (persist) {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      if (saved) {
        state.woken = !!saved.woken;
        for (const c of clues) {
          if (!saved.understood?.includes(c.id)) continue;
          c.understood = true;
          c.step = STEPS[c.type - FIGURE];
        }
      }
    } catch { /* nothing remembered */ }
  }
  const save = () => {
    if (!persist) return;
    try { localStorage.setItem(key, JSON.stringify({ woken: state.woken, understood: clues.filter((c) => c.understood).map((c) => c.id) })); } catch { /* private window */ }
  };

  // ------------------------------------------------------------ the rule

  const events = [];
  const tell = (name, joint, data) => events.push([name, joint ? { x: joint[0], y: joint[1], z: joint[2], ...data } : data]);

  let enabled = true;
  let breaths = 0;                    // breaths drawn, with the part of the one under way
  let quarter = 0;                    // quarters of the turn it has counted
  let carried = 0;                    // how far it had stirred when it was called
  let calling = 0, heard = false;
  let sigh = 9;                       // seconds since an unheeded call drew its one slow breath
  let human = false;
  const studied = [0, 0];

  // The turn: how far round the traveller has come, kept second by second for the window.
  const marks = new Float64Array(WINDOW);
  let turned = 0, peak = 0, bearing = 0, second = 0, slot = 0, kept = 0, outside = 9, wasX = 0, wasZ = 0;
  function forgetTurn() {
    turned = 0;
    peak = 0;
    kept = 0;
    slot = 0;
    second = 0;
    outside = 9;
    state.circle = 0;
    quarter = 0;
  }

  function goingRound(dt, b) {
    const dx = b.x - place.x, dz = b.z - place.z, d = Math.hypot(dx, dz);
    const jumped = Math.hypot(b.x - wasX, b.z - wasZ) > 60;
    wasX = b.x;
    wasZ = b.z;
    if (jumped) return forgetTurn();
    const now = Math.atan2(dx, -dz);        // grows clockwise, seen from above
    // Only a flight that is going round counts: in the ring, low enough, and heading along it
    // the way the sun goes. Cutting across near the middle swings the bearing and means nothing.
    const inside = b.form === 'bird' && d > BAND[0] && d < BAND[1] && b.y < STEPS[0].ceiling && Math.cos(b.yaw - now - Math.PI / 2) > ALONG;
    if (!inside) {
      outside += dt;
      // A moment astray is forgiven; longer, and it starts again.
      if (outside > GRACE && kept) forgetTurn();
      return;
    }
    if (!kept) {
      bearing = now;
      turned = 0;
      peak = 0;
      kept = 1;
      slot = 0;
      marks[0] = 0;
    }
    turned += Math.atan2(Math.sin(now - bearing), Math.cos(now - bearing));
    bearing = now;
    outside = 0;
    peak = Math.max(peak, turned);
    if (turned < peak - BACK) return forgetTurn();
    second += dt;
    if (second >= 1) {
      second -= 1;
      slot = (slot + 1) % WINDOW;
      marks[slot] = turned;
      kept = Math.min(WINDOW, kept + 1);
    }
    // Clockwise progress from the furthest-back point still within the window.
    let from = turned;
    for (let i = 0; i < kept; i++) from = Math.min(from, marks[(slot - i + WINDOW) % WINDOW]);
    state.circle = clamp((turned - from) / TAU);
    const q = Math.floor(state.circle * 4 + 1e-6);
    if (q > quarter) {
      for (let k = quarter + 1; k <= q; k++) tell('circle', joints.back, { quarter: k });
    }
    quarter = q;
  }

  function enter(phase) {
    state.phase = phase;
    state.t = 0;
    if (phase === 'stirring') {
      tell('stir', joints.head);
    } else if (phase === 'rising') {
      state.circle = 0;
      quarter = 0;
      state.woken = true;
      save();
      tell('wake', joints.head, { title: DEEDS.risen.title, text: DEEDS.risen.text, label: 'Written in your journal' });
    } else if (phase === 'settling') {
      tell('settle', joints.back);
    } else if (phase === 'asleep') {
      forgetTurn();
      tell('asleep', joints.back);
    }
  }

  function listen(dt, b, ctx) {
    const off = Math.hypot(b.x - call[0], b.z - call[1]);
    if (!(b.form === 'human' && ctx.calling && off < SIGH_WITHIN)) {
      calling = Math.max(0, calling - dt * 2);
      if (!ctx.calling) heard = false;
      return;
    }
    calling += dt;
    if (calling < CALL_FOR || heard) return;
    heard = true;
    calling = 0;
    if (state.phase === 'stirring' && off < CALL_WITHIN) {
      carried = smoothstep(0, 4, state.t) * (1 - smoothstep(STIR - 10, STIR, state.t));
      enter('rising');
    } else {
      // Uncircled, or called from too far off: one slow breath, and nothing else.
      sigh = 0;
      tell('breath', joints.snout, { strength: 1, deep: true });
    }
  }

  function study(dt, b) {
    for (let i = 0; i < clues.length; i++) {
      const c = clues[i];
      if (c.understood) continue;
      studied[i] = liesBelow(c, b) ? studied[i] + dt : 0;
      if (studied[i] <= 1.6) continue;
      c.understood = true;
      c.step = STEPS[i];
      save();
      tell('clue', null, { ...FIGURES[c.type], label: 'Seen from above', id: c.id, type: c.type });
    }
  }

  function pose() {
    const { phase, t } = state;
    const lungs = state.breath;
    if (phase === 'walking') {
      poseWalking(t, lungs);
      state.wake = 1;
      return;
    }
    if (phase === 'rising') {
      const stir = lerp(carried, 1, smoothstep(0, 4, t));
      poseRising(t, stir, lungs);
      state.wake = lerp(0.15 * carried, 1, smoothstep(0, RISE, t));
    } else if (phase === 'settling') {
      const tau = RISE - t;
      const stir = smoothstep(2, 10, tau);
      poseRising(tau, stir, lungs);
      state.wake = smoothstep(0, RISE, tau);
    } else if (phase === 'stirring') {
      const stir = smoothstep(0, 4, t) * (1 - smoothstep(STIR - 10, STIR, t));
      poseRising(0, stir, lungs);
      state.wake = 0.15 * stir;
    } else {
      poseRising(0, 0, lungs);
      state.wake = 0;
    }
  }

  // Footfalls, and knees meeting the ground as it lies down.
  function footfalls(before, now) {
    const a = gone(before) / stride, b = gone(now) / stride;
    for (let i = 0; i < 4; i++) {
      const down = OFFSET[i] + SWING;
      const k = Math.floor(b - down);
      if (k > Math.floor(a - down) && k >= 0 && k < STRIDES) {
        const wet = plants[i][(k + 1) * 3 + 1] < 5;
        tell('step', feet[i], { strength: 1, wet, leg: LEGS[i] });
      }
    }
  }

  let poseDirty = false;
  let lastTravX = spawn.x, lastTravZ = spawn.z;

  function ensurePose() {
    if (!poseDirty) return;
    poseDirty = false;
    pose();
  }

  function update(dt, traveller, ctx = {}) {
    if (!enabled) return;
    const active = ctx.active !== false;
    human = traveller.form === 'human';
    lastTravX = traveller.pos ? traveller.pos[0] : traveller.x;
    lastTravZ = traveller.pos ? traveller.pos[2] : traveller.z;

    const was = breaths;
    const period = state.phase === 'asleep' ? BREATH[Math.min(quarter, 4)] : state.phase === 'stirring' ? 7 : 12;
    breaths += dt / period;
    sigh += dt;
    const deep = sigh < 8 ? Math.sin((Math.PI * sigh) / 8) ** 2 : 0;
    state.breath = lerp(0.5 - 0.5 * Math.cos(breaths * TAU), 1, deep);

    const before = state.t;
    state.t += dt;
    if (state.phase === 'asleep') {
      if (active) {
        goingRound(dt, traveller);
        listen(dt, traveller, ctx);
        if (state.circle >= 1 - 1e-6) {
          enter('stirring');
          state.circle = 1;
        }
      }
    } else if (state.phase === 'stirring') {
      if (active) listen(dt, traveller, ctx);
      if (state.phase === 'stirring' && state.t >= STIR) enter('asleep');
    } else if (state.phase === 'rising') {
      // The two great heaves.
      if ((before < 14 && state.t >= 14) || (before < 32 && state.t >= 32)) {
        poseDirty = true;
        ensurePose();
        tell('step', joints[before < 14 ? 'footBL' : 'footFL'], { strength: 0.7, heave: true });
      }
      if (state.t >= RISE) enter('walking');
    } else if (state.phase === 'walking') {
      poseDirty = true;
      ensurePose();
      footfalls(before, Math.min(state.t, WALK));
      if (state.t >= WALK) enter('settling');
    } else if (state.phase === 'settling') {
      if ((before < RISE - 32 && state.t >= RISE - 32) || (before < RISE - 13 && state.t >= RISE - 13)) {
        poseDirty = true;
        ensurePose();
        tell('step', joints[state.t < RISE - 20 ? 'kneeFL' : 'kneeBL'], { strength: 1, heave: true });
      }
      if (state.t >= RISE) enter('asleep');
    }
    if (active) study(dt, traveller);
    // Each breath out, while it lies.
    if ((state.phase === 'asleep' || state.phase === 'stirring') && Math.floor(breaths - 0.5) > Math.floor(was - 0.5)) {
      tell('breath', joints.snout, { strength: state.phase === 'stirring' ? 0.8 : 0.25 + quarter * 0.18, deep: false });
    }
    poseDirty = true;
    mired(traveller);
  }

  // ------------------------------------------------------------ what can be met

  // The tapered capsules: [from, to, radius at from, radius at to].
  const bones = [
    [joints.rump, joints.back, 'rump', 'back'], [joints.back, joints.withers, 'back', 'withers'],
    [joints.withers, joints.neck1, 'withers', 'neck1'], [joints.neck1, joints.neck2, 'neck1', 'neck2'],
    [joints.neck2, joints.head, 'neck2', 'head'], [joints.head, joints.snout, 'head', 'snout'],
  ];
  for (let i = 0; i < 4; i++) bones.push([hips[i], knees[i], 'hip', 'knee'], [knees[i], feet[i], 'knee', 'foot']);

  // The ground the folded body covers: capsules seen from above, and one circle round them.
  poseRising(0, 0, 0);
  const footprint = {
    x: place.x, z: place.z, r: 0,
    capsules: bones.map(([a, b, ra, rb]) => ({ a: [a[0], a[2]], b: [b[0], b[2]], r: Math.max(radii[ra], radii[rb]) })),
  };
  for (const c of footprint.capsules) {
    footprint.r = Math.max(footprint.r, Math.hypot(c.a[0] - place.x, c.a[1] - place.z) + c.r, Math.hypot(c.b[0] - place.x, c.b[1] - place.z) + c.r);
  }
  place.radius = Math.ceil(footprint.r);

  // Four lists in turn, so one caller's is not rewritten under it by the next.
  const pools = [0, 1, 2, 3].map(() => ({ out: [], items: bones.map(() => ({ c: [0, 0, 0], r: 1, ry: 1 })) }));
  let turnOfPool = 0;

  // On hooves and somehow well inside it (set down there, or it came down about them), two
  // limbs can push opposite ways and pen them. So once well in, nothing holds them until
  // they are wholly out again.
  let buried = false, buriedX = 0, buriedZ = 0;
  function mired(t) {
    buriedX = t.pos[0];
    buriedZ = t.pos[2];
    if (t.form !== 'human') {
      buried = false;
      return;
    }
    if (state.phase !== 'asleep') ensurePose();
    if (Math.abs(t.pos[0] - joints.back[0]) > 1300 || Math.abs(t.pos[2] - joints.back[2]) > 1300) {
      buried = false;
      return;
    }
    ensurePose();
    let within = 0, deep = 0;
    for (let i = 0; i < bones.length; i++) {
      const bone = bones[i], a = bone[0], b = bone[1];
      const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2];
      const u = clamp(((t.pos[0] - a[0]) * ex + (t.pos[1] - a[1]) * ey + (t.pos[2] - a[2]) * ez) / (ex * ex + ey * ey + ez * ez || 1));
      const dx = t.pos[0] - a[0] - ex * u, dy = t.pos[1] - a[1] - ey * u, dz = t.pos[2] - a[2] - ez * u;
      const depth = lerp(radii[bone[2]], radii[bone[3]], u) - Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (depth > 0) within++;
      // Deep in the trunk or neck counts alone; a leg only with another.
      if (depth > 5) deep += i < 6 ? 2 : 1;
    }
    buried = buried ? within > 0 : deep >= 2;
  }

  // The spheres nearest pos on each bone. A limb that has moved into the traveller only ever
  // claims to be a little way in, so it is nudged out over many ticks and never thrown.
  function obstacles(pos) {
    if (!enabled) return EMPTY;
    if (state.phase !== 'asleep') ensurePose();
    const mid = joints.back;
    if (Math.abs(pos[0] - mid[0]) > 1300 || Math.abs(pos[2] - mid[2]) > 1300) return EMPTY;
    ensurePose();
    const pool = pools[(turnOfPool = (turnOfPool + 1) & 3)];
    const out = pool.out;
    let n = 0;
    // On hooves a thing is met as a ring on the ground, so give its girth at that height.
    // (Told by height too, as the shape of the traveller may have just changed.)
    const above = pos[1] - Math.max(ground(pos[0], pos[2]), -1.3);
    const afoot = above < (human ? 30 : 7);
    if (buried && afoot && Math.abs(pos[0] - buriedX) < 4 && Math.abs(pos[2] - buriedZ) < 4) return EMPTY;
    for (let i = 0; i < bones.length; i++) {
      const bone = bones[i], a = bone[0], b = bone[1];
      const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2];
      const t = clamp(((pos[0] - a[0]) * ex + (pos[1] - a[1]) * ey + (pos[2] - a[2]) * ez) / (ex * ex + ey * ey + ez * ez || 1));
      const r = lerp(radii[bone[2]], radii[bone[3]], t);
      const cx = a[0] + ex * t, cy = a[1] + ey * t, cz = a[2] + ez * t;
      const dx = pos[0] - cx, dy = pos[1] - cy, dz = pos[2] - cz;
      if (Math.abs(dx) > r + 60 || Math.abs(dz) > r + 60 || Math.abs(dy) > r + 60) continue;
      const item = pool.items[i];
      item.c[0] = cx;
      item.c[2] = cz;
      if (afoot) {
        if (Math.abs(dy) >= r) continue;
        item.c[1] = pos[1];
        item.r = item.ry = Math.min(Math.sqrt(r * r - dy * dy), Math.hypot(dx, dz) + 1.1);
      } else {
        item.c[1] = cy;
        item.r = item.ry = Math.min(r, Math.sqrt(dx * dx + dy * dy + dz * dz) + 2.5);
      }
      out[n++] = item;
    }
    if (out.length !== n) out.length = n;
    return out;
  }

  // Air rising under the belly while it stands, dying away well short of it.
  function lift(x, y, z) {
    if (!enabled || state.phase === 'asleep' || state.phase === 'stirring') return 0;
    ensurePose();
    if (state.wake < 0.35) return 0;
    const b = joints.back;
    const dx = x - b[0], dz = z - b[2];
    if (dx * dx + dz * dz > 90000) return 0;
    const floor = Math.max(ground(x, z), 0);
    const belly = b[1] - radii.back;
    const room = smoothstep(140, 360, belly - floor);
    if (room <= 0) return 0;
    return 15 * room * (1 - smoothstep(150, 300, Math.hypot(dx, dz))) * smoothstep(8, 45, y - floor) * (1 - smoothstep(belly - 220, belly - 70, y));
  }

  function force(phase, t = 0) {
    state.phase = phase;
    state.t = t;
    carried = 1;
    sigh = 9;
    forgetTurn();
    if (phase === 'stirring') state.circle = 1;
    buried = false;
    breaths = t / BREATH[0];
    state.breath = 0.5 - 0.5 * Math.cos(breaths * TAU);
    poseDirty = false;
    pose();
  }

  pose();

  const sleeper = {
    place,
    footprint,
    state,
    clues,
    update,
    skeleton: () => {
      if (poseDirty && (state.phase !== 'asleep' || Math.hypot(lastTravX - place.x, lastTravZ - place.z) <= 5000)) {
        ensurePose();
      }
      return skeleton;
    },
    obstacles,
    lift,
    force,
    drain: () => (events.length ? events.splice(0) : EMPTY),
    // What the journal holds of it.
    journal: () => (enabled ? [...(state.woken ? [DEEDS.risen] : []), ...clues.filter((c) => c.understood).map((c) => FIGURES[c.type])] : EMPTY),
    // A word for the one thing that is asked of hooves.
    prompt: (b) => (enabled && state.phase === 'stirring' && b.form === 'human' && Math.hypot(b.x - call[0], b.z - call[1]) < CALL_WITHIN ? 'R (hold) — call' : null),
    // For judges and pictures: the walk's line, its pace and how the site was judged.
    survey: { path: loopAt, length, stride, pace, call, snout, tier: site.tier ?? TIERS, cost: site.cost, walkCost: site.walkCost, loop: site.loop, ground },
    get enabled() { return enabled; },
    set enabled(v) {
      enabled = !!v;
      if (!enabled) events.length = 0;
    },
  };
  return sleeper;
}
