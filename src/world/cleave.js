// The Cleave, from the line drawn to what it does to the land: a cleft through whatever stands
// between the line's two ends, and the heap its rock makes below the lower mouth. Everything
// about the cut is decided here, before anything moves, so it can be shown before it is cast.
import { boundsOf, union, touches } from './edits.js';

export const CLEAVE = {
  half: 20,          // half the floor's width, m
  wall: 3.7,         // the walls rise this many metres for each metre out (about 75 degrees)
  least: 30,         // rock must stand at least this far above the floor somewhere, m
  shortest: 80, longest: 2600,
  slab: 110,         // the gap's rock is split across into slabs about this long, m
  repose: 0.45,      // a heap stands this high for each metre of its half-width
  lie: 1.6,          // and lies this much longer than it is wide
};

// The rock a cleft takes from a column `cell` metres wide whose ground stands at h: the same
// sum land() makes (src/world/edits.js), here to weigh a cut before it is cast.
function area(x, depth, hw, rise) {
  const a = Math.min(Math.abs(x), hw + depth / rise), wall = Math.max(a - hw, 0);
  return Math.sign(x) * (depth * a - 0.5 * rise * wall * wall);
}
export function cleftTake(e, x, z, h, cell) {
  const abx = e.b[0] - e.a[0], abz = e.b[1] - e.a[1], len = Math.max(Math.hypot(abx, abz), 1e-3);
  const ux = abx / len, uz = abz / len, qx = x - e.a[0], qz = z - e.a[1];
  const s = qx * ux + qz * uz, d = -qx * uz + qz * ux;
  const past = Math.max(-s, s - len, 0), t = Math.min(Math.max(s / len, 0), 1);
  const depth = h - (e.fa + (e.fb - e.fa) * t + past * e.wall);
  if (depth <= 0) return 0;
  const reach = cell / 2;
  if (Math.abs(d) - reach >= e.half + depth / e.wall) return 0;
  return (area(d + reach, depth, e.half, e.wall) - area(d - reach, depth, e.half, e.wall)) / cell;
}

// What a heap holds: its profile each way is (1 - t*t) squared, which sums to 16/15 of its half-length.
export const heapVolume = (e) => e.high * (16 / 15 * e.long) * (16 / 15 * e.wide);

const refuse = (why) => ({ ok: false, why });

// A line from `from` to `to` ([x, z] each) laid across the land. `guarded` is what may not be
// cut or buried: [{ x, z, r, name }]. Returns { ok: false, why } or the whole cast:
//   cleft, heap     the two edits (src/world/edits.js)
//   volume          the rock the cleft takes, m3
//   mouth, out      where the rock leaves, and which way ([x, z] and a unit vector)
//   slabs           how the gap's rock is split along the line: [{ s0, s1 }], the first to go first
export function planCleave(land, from, to, { half = CLEAVE.half, wall = CLEAVE.wall, guarded = [] } = {}) {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (!(len >= CLEAVE.shortest)) return refuse('Too short a line to cut by');
  if (len > CLEAVE.longest) return refuse('Too long a line to cut at once');
  const ux = (to[0] - from[0]) / len, uz = (to[1] - from[1]) / len;
  const at = (s, d = 0) => [from[0] + ux * s - uz * d, from[1] + uz * s + ux * d];

  // The ground along the line as it stands. The floor runs straight from the ground at one end
  // to the ground at the other, so both mouths open on daylight.
  const n = Math.ceil(len / 8), line = [];
  for (let i = 0; i <= n; i++) line.push(at(len * i / n));
  const ground = land.query(line, 2, true).map((p) => p.h);
  const fa = ground[0], fb = ground[n];
  let deepest = 0, first = -1, last = -1;
  for (let i = 0; i <= n; i++) {
    const depth = ground[i] - (fa + (fb - fa) * i / n);
    deepest = Math.max(deepest, depth);
    if (depth > 4) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (deepest < CLEAVE.least) return refuse('Nothing stands in the way of this line');
  if (Math.min(fa, fb) < 1) return refuse('The sea would come in. Not yet');

  // How high the ground it meets stands decides how far out its walls reach.
  const loose = boundsOf({ kind: 'cleft', a: from, b: to, fa, fb, half, wall, top: Math.max(...ground) + 400 });
  const grid = [];
  for (let z = loose[1]; z <= loose[3]; z += 24) for (let x = loose[0]; x <= loose[2]; x += 24) grid.push([x, z]);
  const top = Math.max(...land.query(grid, 4, true).map((p) => p.h)) + 20;
  const cleft = { kind: 'cleft', a: [...from], b: [...to], fa, fb, half, wall, top };

  // Weigh what it takes, column by column in the cut's own frame.
  const cell = 8, reach = half + deepest / wall + cell, columns = [];
  for (let s = -cell; s <= len + cell; s += cell) for (let d = -reach; d <= reach; d += cell) columns.push(at(s, d));
  let volume = 0;
  land.query(columns, cell, true).forEach((p, i) => { volume += cleftTake(cleft, columns[i][0], columns[i][1], p.h, cell) * cell * cell; });

  // The rock leaves by the lower mouth and lies below it, its near edge at the mouth.
  const sign = fb <= fa ? 1 : -1;
  const out = [ux * sign, uz * sign], mouth = sign > 0 ? [...to] : [...from];
  const wide = Math.cbrt(volume / ((16 / 15) ** 2 * CLEAVE.repose * CLEAVE.lie)), long = wide * CLEAVE.lie, high = wide * CLEAVE.repose;
  const middle = [mouth[0] + out[0] * (long + 12), mouth[1] + out[1] * (long + 12)];
  const heap = { kind: 'heap', at: middle, dir: out, long, wide, high, top: 0 };
  const under = boundsOf(heap), bed = [];
  for (let z = under[1]; z <= under[3]; z += 24) for (let x = under[0]; x <= under[2]; x += 24) bed.push([x, z]);
  heap.top = Math.max(...land.query(bed, 4, true).map((p) => p.h)) + high + 20;

  const reachOf = union([boundsOf(cleft), boundsOf(heap)]);
  for (const g of guarded) {
    if (touches(reachOf, [g.x - g.r, g.z - g.r, g.x + g.r, g.z + g.r])) return refuse(`${g.name || 'Something that stands here'} is in the way`);
  }

  // The gap's rock, split across the line. The slab nearest the mouth goes first.
  const s0 = len * first / n, s1 = len * last / n, count = Math.max(1, Math.round((s1 - s0) / CLEAVE.slab));
  const slabs = [];
  for (let k = 0; k < count; k++) slabs.push({ s0: s0 + (s1 - s0) * k / count, s1: s0 + (s1 - s0) * (k + 1) / count });
  if (sign > 0) slabs.reverse();
  return { ok: true, cleft, heap, volume, mouth, out, deepest, slabs, length: len };
}
