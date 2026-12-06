// The Cleave, from the line drawn to what it does to the land: a cleft through whatever stands
// between the line's two ends, and the heap its rock makes below the lower mouth. Everything
// about the cut is decided here, before anything moves, so it can be shown before it is cast.
import { boundsOf, union, touches, ABOUT, edits } from './edits.js';

export const CLEAVE = {
  half: 20,          // half the floor's width, m
  wall: 3.7,         // the walls rise this many metres for each metre out (about 75 degrees)
  least: 30,         // rock must stand at least this far above the floor somewhere, m
  shortest: 80, longest: 2600,
  slab: 110,         // the gap's rock is split across into slabs about this long, m
  repose: 0.45,      // a heap stands this high for each metre of its half-width
  lie: 1.6,          // and lies this much longer than it is wide
  // How the slabs leave. All of it is counted in the game's own ticks (120 to the second).
  gap: 66,           // ticks between one slab setting off and the next
  push: 14,          // m/s2 as a slab gathers way
  speed: 90,         // m/s at most
};
export const TICKS = 120;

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

// The ground a cleft leaves at a point where the ground stood at h: its floor, its walls, or
// the ground as it was.
export function cleftGround(e, x, z, h) {
  const abx = e.b[0] - e.a[0], abz = e.b[1] - e.a[1], len = Math.max(Math.hypot(abx, abz), 1e-3);
  const ux = abx / len, uz = abz / len, qx = x - e.a[0], qz = z - e.a[1];
  const s = qx * ux + qz * uz, d = -qx * uz + qz * ux;
  const past = Math.max(-s, s - len, 0), t = Math.min(Math.max(s / len, 0), 1);
  return Math.min(h, e.fa + (e.fb - e.fa) * t + (past + Math.max(Math.abs(d) - e.half, 0)) * e.wall);
}

// What a heap holds: its profile each way is (1 - t*t) squared, which sums to 16/15 of its half-length.
export const heapVolume = (e) => e.high * (16 / 15 * e.long) * (16 / 15 * e.wide);

// What a heap raises the ground by at a point.
export function heapRise(e, x, z) {
  const dx = x - e.at[0], dz = z - e.at[1];
  const u = (dx * e.dir[0] + dz * e.dir[1]) / e.long, v = (dz * e.dir[0] - dx * e.dir[1]) / e.wide;
  if (Math.abs(u) >= 1 || Math.abs(v) >= 1) return 0;
  return e.high * (1 - u * u) ** 2 * (1 - v * v) ** 2;
}

// How far a point lies from a segment, and two segments from each other.
function toSegment(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz;
  const t = l ? Math.min(Math.max(((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l, 0), 1) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}
function between(a, b, c, d) {
  const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  if (side(c, d, a) * side(c, d, b) < 0 && side(a, b, c) * side(a, b, d) < 0) return 0;
  return Math.min(toSegment(a, c, d), toSegment(b, c, d), toSegment(c, a, b), toSegment(d, a, b));
}

// Whether a cast harms a guard (src/world/guarded.js). A cleft changes the ground wherever its
// floor and walls stand below it, and within NEAR of them, where ground finer than its columns
// may stand above. Each column found so stands for the ground within PAD of it. A heap changes
// the ground inside its rectangle, and raises it there, which is how it reaches one in the air.
const PAD = 10, NEAR = 3, GRID = 4;
function harmed(land, guards, changed, heap) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of changed) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  const cut = [x0 - PAD, z0 - PAD, x1 + PAD, z1 + PAD];
  // The guard's segment in the heap's own frame, against its rectangle and a little more.
  const ux = heap.dir[0], uz = heap.dir[1];
  const frame = (p) => [(p[0] - heap.at[0]) * ux + (p[1] - heap.at[1]) * uz, (p[1] - heap.at[1]) * ux - (p[0] - heap.at[0]) * uz];
  const hu = heap.long + 2, hv = heap.wide + 2, corners = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]];
  const meetsHeap = (g) => {
    const a = frame(g.a), b = frame(g.b);
    if ((Math.abs(a[0]) <= hu && Math.abs(a[1]) <= hv) || (Math.abs(b[0]) <= hu && Math.abs(b[1]) <= hv)) return true;
    return corners.some((c, k) => between(a, b, c, corners[(k + 1) % 4]) < g.r);
  };
  const air = [];
  for (const g of guards) {
    if (g.above != null) { air.push(g); continue; }
    const box = [Math.min(g.a[0], g.b[0]) - g.r, Math.min(g.a[1], g.b[1]) - g.r, Math.max(g.a[0], g.b[0]) + g.r, Math.max(g.a[1], g.b[1]) + g.r];
    if (touches(box, cut) && changed.some((p) => toSegment(p, g.a, g.b) < g.r + PAD)) return g;
    if (meetsHeap(g)) return g;
  }
  // Ground a heap raises into what hangs over it, asked on a grid of GRID metres over all the
  // guard holds, round its edge, and at the heap's highest if that lies within it. Eight points
  // round the edge alone let a heap beside a ring rise between them (tools/land-guards.mjs).
  const ask = [], whose = [];
  for (const g of air) {
    if (!meetsHeap(g)) continue;
    const [ax, az] = g.a, pts = [];
    const i0 = Math.floor((Math.min(ax, g.b[0]) - g.r - ax) / GRID), i1 = Math.ceil((Math.max(ax, g.b[0]) + g.r - ax) / GRID);
    const j0 = Math.floor((Math.min(az, g.b[1]) - g.r - az) / GRID), j1 = Math.ceil((Math.max(az, g.b[1]) + g.r - az) / GRID);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const p = [ax + i * GRID, az + j * GRID];
      if (toSegment(p, g.a, g.b) <= g.r) pts.push(p);
    }
    for (const [x, z] of g.b[0] === ax && g.b[1] === az ? [g.a] : [g.a, g.b]) for (let k = 0; k < 8; k++) pts.push([x + g.r * Math.cos(k * Math.PI / 4), z + g.r * Math.sin(k * Math.PI / 4)]);
    if (toSegment(heap.at, g.a, g.b) < g.r) pts.push([...heap.at]);
    for (const p of pts) { ask.push(p); whose.push(g); }
  }
  if (!ask.length) return null;
  const h = land.query(ask, 4, true);
  for (let k = 0; k < ask.length; k++) {
    const rise = heapRise(heap, ask[k][0], ask[k][1]);
    if (rise > 0 && h[k].h + rise > whose[k].above) return whose[k];
  }
  return null;
}

const refuse = (why, guard) => ({ ok: false, why, ...(guard ? { guard: { kind: guard.kind, id: guard.id } } : {}) });

// A line from `from` to `to` ([x, z] each) laid across the land. `guarded` is what may not be
// cut or buried (src/world/guarded.js): the world's guards unless it says otherwise, as a list
// or as fn(rect) for those near a rectangle; [] for none. Returns { ok: false, why, guard? } or
// the whole cast:
//   cleft, heap     the two edits (src/world/edits.js)
//   volume          the rock the cleft takes, m3
//   mouth, out      where the rock leaves, and which way ([x, z] and a unit vector)
//   slabs           how the gap's rock is split along the line: [{ s0, s1 }], the first to go first
//   ground          the ground as it stood before the cast, on a grid in the cut's own frame:
//                   { cell, s0, d0, ns, nd, h } with h[i * nd + j] at s0 + i * cell along, d0 + j * cell across
//   run             the ground along the way out from the mouth: { step, h }, to the heap's far end
export function planCleave(land, from, to, { half = CLEAVE.half, wall = CLEAVE.wall, guarded = (rect) => edits.guarded(rect) } = {}) {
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

  // Weigh what it takes, column by column in the cut's own frame, as far out as its walls can reach.
  const cell = 8, reach = Math.ceil((half + (top - Math.min(fa, fb)) / wall) / cell) * cell + cell;
  const ns = Math.ceil(len / cell) + 3, nd = 2 * reach / cell + 1, columns = [];
  for (let i = 0; i < ns; i++) for (let j = 0; j < nd; j++) columns.push(at((i - 1) * cell, -reach + j * cell));
  const stood = Float32Array.from(land.query(columns, cell, true), (p) => p.h);
  let volume = 0;
  const changed = [];
  for (let k = 0; k < stood.length; k++) {
    const [x, z] = columns[k], take = cleftTake(cleft, x, z, stood[k], cell);
    volume += take * cell * cell;
    if (take > 0 || stood[k] > cleftGround(cleft, x, z, Infinity) - NEAR) changed.push(columns[k]);
  }
  const before = { cell, s0: -cell, d0: -reach, ns, nd, h: stood };

  // The rock leaves by the lower mouth and lies below it, its near edge at the mouth.
  const sign = fb <= fa ? 1 : -1;
  const out = [ux * sign, uz * sign], mouth = sign > 0 ? [...to] : [...from];
  const wide = Math.cbrt(volume / ((16 / 15) ** 2 * CLEAVE.repose * CLEAVE.lie)), long = wide * CLEAVE.lie, high = wide * CLEAVE.repose;
  const middle = [mouth[0] + out[0] * (long + 12), mouth[1] + out[1] * (long + 12)];
  const heap = { kind: 'heap', at: middle, dir: out, long, wide, high, top: 0 };
  const under = boundsOf(heap), bed = [];
  for (let z = under[1]; z <= under[3]; z += 24) for (let x = under[0]; x <= under[2]; x += 24) bed.push([x, z]);
  heap.top = Math.max(...land.query(bed, 4, true).map((p) => p.h)) + high + 20;

  // How high the land stands about each of them, which says how far their shadows can change.
  const about = (rect) => {
    const pts = [];
    for (let z = rect[1] - ABOUT; z <= rect[3] + ABOUT; z += 32) for (let x = rect[0] - ABOUT; x <= rect[2] + ABOUT; x += 32) pts.push([x, z]);
    return land.query(pts, 8, true).reduce((top, p) => Math.max(top, p.h), -Infinity) + 30;
  };
  cleft.over = about(boundsOf(cleft));
  heap.over = Math.max(about(boundsOf(heap)), heap.top);

  const guards = typeof guarded === 'function' ? guarded(union([boundsOf(cleft), boundsOf(heap)])) : guarded;
  const hit = guards.length ? harmed(land, guards, changed, heap) : null;
  if (hit) return refuse(hit.say || 'Something stands in the way', hit);

  // The gap's rock, split across the line. The slab nearest the mouth goes first.
  const s0 = len * first / n, s1 = len * last / n, count = Math.max(1, Math.round((s1 - s0) / CLEAVE.slab));
  const slabs = [];
  for (let k = 0; k < count; k++) slabs.push({ s0: s0 + (s1 - s0) * k / count, s1: s0 + (s1 - s0) * (k + 1) / count });
  if (sign > 0) slabs.reverse();

  // The ground the rock crosses on its way from the mouth to the heap's far end.
  const step = 8, way = [];
  for (let u = 0; u <= 2 * long + 24; u += step) way.push([mouth[0] + out[0] * u, mouth[1] + out[1] * u]);
  const run = { step, h: Float32Array.from(land.query(way, 4, true), (p) => p.h) };
  return { ok: true, cleft, heap, volume, mouth, out, sign, deepest, slabs, length: len, ground: before, run };
}

// How far a slab has gone `ticks` after it set off: gathering way, then at its full speed.
function travelled(ticks) {
  const t = Math.max(ticks, 0) / TICKS, full = CLEAVE.speed / CLEAVE.push;
  return t < full ? 0.5 * CLEAVE.push * t * t : 0.5 * CLEAVE.push * full * full + CLEAVE.speed * (t - full);
}

// Where slab `k` of a cast is, `ticks` after the cast: a rule with no memory, so any moment can
// be drawn or asked about on its own. The slab slides down the floor, out of the mouth and over
// the ground beyond, and comes apart between the mouth and the middle of the heap.
//   moved   metres along the way out          drop    metres its foot has come down (or up)
//   whole   1 while it stands, 0 once it has all come down     gone    it is part of the heap
export function slabAt(plan, k, ticks) {
  const { cleft, slabs, sign, length, run, heap } = plan;
  const slab = slabs[k];
  // How far its middle starts from the mouth, and how far the floor falls for each metre out.
  const middle = (slab.s0 + slab.s1) / 2, inside = sign > 0 ? length - middle : middle;
  const fall = Math.abs(cleft.fa - cleft.fb) / length;
  const moved = travelled(ticks - k * CLEAVE.gap);
  const past = moved - inside, apart = heap.long + 12;
  let drop = -Math.min(moved, inside) * fall;
  if (past > 0) {
    const f = Math.min(past / run.step, run.h.length - 1.001), i = Math.floor(f);
    drop += run.h[i] + (run.h[i + 1] - run.h[i]) * (f - i) - run.h[0];
  }
  const u = Math.min(Math.max(past / apart, 0), 1);
  return { moved, drop, whole: 1 - u * u * (3 - 2 * u), gone: past >= apart, past };
}

// The tick, counted from the cast, at which the last slab has come down and the heap stands.
export function landsAt(plan) {
  const last = plan.slabs.length - 1, slab = plan.slabs[last];
  const middle = (slab.s0 + slab.s1) / 2, inside = plan.sign > 0 ? plan.length - middle : middle;
  const far = inside + plan.heap.long + 12, full = CLEAVE.speed / CLEAVE.push, ramp = 0.5 * CLEAVE.push * full * full;
  const t = far < ramp ? Math.sqrt(2 * far / CLEAVE.push) : full + (far - ramp) / CLEAVE.speed;
  return last * CLEAVE.gap + Math.ceil(t * TICKS);
}
