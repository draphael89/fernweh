// The Cleave, from the line drawn to what it does to the land: a cleft through whatever stands
// between the line's two ends, and the heap its rock makes below the lower mouth. Where nothing
// stands between them, a cut that is asked to dig makes a furrow in the ground the line crosses
// and throws its rock out along one side. A line that may not be cut whole, for the sea or for
// what is guarded, can be cut along the stretch of it that may be. Everything about the cut is
// decided here, before anything moves, so it can be shown before it is cast.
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
  // A furrow, dug where nothing stands above the line. Longer lines dig deeper and wider.
  dig: {
    deep: 0.07, shallowest: 14, deepest: 60,     // metres down for each metre of line, and its bounds
    half: 0.022, narrowest: 8, widest: 18,       // half the floor's width likewise
    dry: 1.5,          // the floor keeps this far above the sea, m
    least: 5,          // and a furrow shallower than this is not worth the cut, m
    piece: 48,         // its rock is split along the line into pieces about this long, m
    zip: 108,          // ticks from the first piece leaving the ground to the last
    air: 250,          // ticks a piece is in the air, more or less
    apex: 26,          // how far above its straight way a piece rises, m, and half its depth more
    turn: 1.9,         // how far over it rolls on the way, radians
    rest: 0.42,        // how much of its height is left where it lies, until the heap is laid
  },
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
  const depth = e.kind === 'furrow' ? e.deep - past * e.wall : h - (e.fa + (e.fb - e.fa) * t + past * e.wall);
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
  const floor = e.kind === 'furrow' ? h - e.deep : e.fa + (e.fb - e.fa) * t;
  return Math.min(h, floor + (past + Math.max(Math.abs(d) - e.half, 0)) * e.wall);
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
const PAD = 10, NEAR = 3, GRID = 4, WET = 2.5;   // WET: a mouth opens on ground no lower than this, m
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

// What a cut and its heap have left to learn before they are cast: how high the land stands
// about each of them, which says how far their shadows can change, and whether a guard is harmed.
// Returns the guard, or null.
function stands(land, cleft, heap, changed, guarded) {
  const about = (rect) => {
    const pts = [];
    for (let z = rect[1] - ABOUT; z <= rect[3] + ABOUT; z += 32) for (let x = rect[0] - ABOUT; x <= rect[2] + ABOUT; x += 32) pts.push([x, z]);
    return land.query(pts, 8, true).reduce((top, p) => Math.max(top, p.h), -Infinity) + 30;
  };
  cleft.over = about(boundsOf(cleft));
  heap.over = Math.max(about(boundsOf(heap)), heap.top);
  const guards = nearby(cleft, heap, guarded);
  return guards.length ? harmed(land, guards, changed, heap) : null;
}
const nearby = (cleft, heap, guarded) => (typeof guarded === 'function' ? guarded(union([boundsOf(cleft), boundsOf(heap)])) : guarded);

// A number from 0 to 1 that is always the same for the same piece of the same cut.
const chance = (k, n) => { const v = Math.sin(k * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };
const within = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// A furrow from `from` to `to`: the ground along the line dug out to a depth, and its rock
// thrown out to the lower side (or the other, if what lies there may not be buried), where it
// lies as a bank as long as the cut. A refusal may carry `keep`: the stretch of the line, in
// metres from `from`, that might be dug where the whole may not. The cast it returns reads as
// planCleave's does, with these differences:
//   dug             true
//   cleft           a furrow (src/world/edits.js)
//   out             the side the rock is thrown to, a unit vector across the line
//   slabs           the pieces along the line, in the order they leave: from `from` to `to`
//   thrown          how each piece flies: { gap, air, far, rise, apex, turn }, the last five a number to each piece
function planFurrow(land, from, to, { wall, guarded }) {
  const D = CLEAVE.dig, len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const ux = (to[0] - from[0]) / len, uz = (to[1] - from[1]) / len;
  const at = (s, d = 0) => [from[0] + ux * s - uz * d, from[1] + uz * s + ux * d];
  const half = within(len * D.half, D.narrowest, D.widest), wanted = within(len * D.deep, D.shallowest, D.deepest);

  // The ground as it stands, on a grid in the cut's own frame, out past its walls and its closed ends.
  const cell = 8, reach = Math.ceil((half + wanted / wall) / cell) * cell + cell, ends = Math.ceil(wanted / wall / cell) + 1;
  const ns = Math.ceil(len / cell) + 1 + 2 * ends, nd = 2 * reach / cell + 1, columns = [];
  for (let i = 0; i < ns; i++) for (let j = 0; j < nd; j++) columns.push(at((i - ends) * cell, -reach + j * cell));
  const stood = Float32Array.from(land.query(columns, cell, true), (p) => p.h);
  const before = { cell, s0: -ends * cell, d0: -reach, ns, nd, h: stood };

  // The floor keeps above the sea, so the cut is no deeper than the lowest ground it crosses allows.
  // And the rock goes to whichever side the ground beside the cut lies lower on.
  let low = Infinity, top = -Infinity;
  const beside = [0, 0], counted = [0, 0], lows = new Float32Array(ns).fill(Infinity);
  for (let k = 0; k < stood.length; k++) {
    const i = Math.floor(k / nd), s = (i - ends) * cell, d = -reach + (k % nd) * cell;
    top = Math.max(top, stood[k]);
    if (Math.abs(d) <= half + cell) lows[i] = Math.min(lows[i], stood[k]);
    if (Math.abs(d) <= half + cell && s >= -cell && s <= len + cell) low = Math.min(low, stood[k]);
    if (Math.abs(d) > half) { beside[d > 0 ? 1 : 0] += stood[k]; counted[d > 0 ? 1 : 0]++; }
  }
  const deep = Math.min(wanted, low - D.dry);
  if (!(deep >= D.least)) {
    // Too near the sea somewhere along it. The stretch of it that could be dug, if there is
    // one: the run of high enough ground that would give up the most rock, shallow or deep.
    let keep = null, most = 0;
    for (let step = 0; step <= 5; step++) {
      const d = wanted + (D.least - wanted) * step / 5;
      for (let i = ends, run = -1; i <= ns - ends; i++) {
        const high = i < ns - ends && lows[i] >= d + D.dry;
        if (high && run < 0) run = i;
        if (high || run < 0) continue;
        const sa = (run - ends + 1) * cell, sb = (i - 1 - ends - 1) * cell, rock = (sb - sa) * Math.min(d, within((sb - sa) * D.deep, D.shallowest, D.deepest));
        if (sb - sa >= CLEAVE.shortest && rock > most) { most = rock; keep = [sa, sb]; }
        run = -1;
      }
    }
    return { ...refuse('The sea would come in. Not yet'), keep };
  }
  const first = beside[1] / counted[1] <= beside[0] / counted[0] ? 1 : -1;
  const cleft = { kind: 'furrow', a: [...from], b: [...to], deep, half, wall, top: top + 20 };

  let volume = 0;
  const changed = [], near = { ...cleft, deep: deep + NEAR };
  for (let k = 0; k < stood.length; k++) {
    const [x, z] = columns[k];
    volume += cleftTake(cleft, x, z, stood[k], cell) * cell * cell;
    if (cleftTake(near, x, z, stood[k], cell) > 0) changed.push(columns[k]);
  }

  // The bank: as long as the cut, as steep as a heap, its near edge clear of the furrow's lip.
  // It lies on the lower side, or on the other if something there may not be buried.
  const long = len / 2 + deep / wall, wide = Math.sqrt(volume / ((16 / 15) ** 2 * CLEAVE.repose * long)), high = wide * CLEAVE.repose;
  const lip = half + deep / wall;
  let side = first, heap, hit;
  for (const it of [first, -first]) {
    const lain = { kind: 'heap', at: at(len / 2, it * (lip + wide + 6)), dir: [ux, uz], long, wide, high, top: 0 };
    const under = boundsOf(lain), bed = [];
    for (let z = under[1]; z <= under[3]; z += 24) for (let x = under[0]; x <= under[2]; x += 24) bed.push([x, z]);
    lain.top = Math.max(...land.query(bed, 4, true).map((p) => p.h)) + high + 20;
    const met = stands(land, cleft, lain, changed, guarded);
    if (met && hit) break;
    [side, heap, hit] = [it, lain, met];
    if (!met) break;
  }
  if (hit) return { ...refuse(hit.say || 'Something stands in the way', hit), keep: sparing(from, to, hit, nearby(cleft, heap, guarded), lip + 2 * wide + 16 + PAD) };
  const out = [-uz * side, ux * side];

  // The furrow's rock, split along the line, and where each piece comes down on the bank.
  const s0 = -deep / wall, s1 = len + deep / wall, count = Math.max(1, Math.round(len / D.piece));
  const slabs = [], far = [], air = [], apex = [], turn = [];
  for (let k = 0; k < count; k++) {
    slabs.push({ s0: s0 + (s1 - s0) * k / count, s1: s0 + (s1 - s0) * (k + 1) / count });
    far.push(lip + 6 + wide * (0.5 + 0.45 * chance(k, 2)));
    air.push(Math.round(D.air * (0.85 + 0.3 * chance(k, 1))));
    apex.push(D.apex + deep * 0.5 + 16 * chance(k, 3));
    turn.push(side * D.turn * (0.7 + 0.6 * chance(k, 4)));
  }
  const ends_ = land.query([...slabs.map((p) => at((p.s0 + p.s1) / 2)), ...slabs.map((p, k) => at((p.s0 + p.s1) / 2, side * far[k]))], 4, true);
  const rise = slabs.map((_, k) => ends_[count + k].h + 2 - (ends_[k].h - deep));
  const gap = within(Math.round(D.zip / count), 2, 8);
  return { ok: true, dug: true, cleft, heap, volume, mouth: at(len / 2), out, sign: 1, deepest: deep, slabs, length: len, ground: before, thrown: { gap, air, far, rise, apex, turn } };
}

// A line from `from` to `to` ([x, z] each) laid across the land. `guarded` is what may not be
// cut or buried (src/world/guarded.js): the world's guards unless it says otherwise, as a list
// or as fn(rect) for those near a rectangle; [] for none. `dig` asks for a furrow where no rock
// stands above the line (planFurrow, below). Returns { ok: false, why, guard? } or the whole cast:
//   cleft, heap     the two edits (src/world/edits.js)
//   volume          the rock the cleft takes, m3
//   mouth, out      where the rock leaves, and which way ([x, z] and a unit vector)
//   slabs           how the gap's rock is split along the line: [{ s0, s1 }], the first to go first
//   ground          the ground as it stood before the cast, on a grid in the cut's own frame:
//                   { cell, s0, d0, ns, nd, h } with h[i * nd + j] at s0 + i * cell along, d0 + j * cell across
//   run             the ground along the way out from the mouth: { step, h }, to the heap's far end
//   trimmed         true if the cut is a part of the line and not all of it
// `trim` lets it be so: a line refused for the sea or for something guarded is cut along the
// longest stretch of it that may be. Without it a line is cut whole or not at all.
export function planCleave(land, from, to, opts = {}) {
  const made = planning(land, from, to, opts);
  while (!made.step());
  return made.result;
}

// The same plan made a try at a time, for a caller with a frame to keep: step() tries the line,
// or the next shorter stretch of it, and returns true once `result` is there.
const TRIES = 5;
export function planning(land, from, to, opts = {}) {
  let whole = null, plan = null, a = from, b = to, tries = 0, result = null;
  return {
    get result() { return result; },
    step() {
      if (result) return true;
      if (!plan) whole = plan = planLine(land, a, b, opts);
      else {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
        let [s0, s1] = plan.keep;
        if (s1 - s0 < CLEAVE.shortest + 0.5) [s0, s1] = [s0 - 0.25, s1 + 0.25];   // a stretch of just a cut's length, kept so in the adding up
        [a, b] = [[a[0] + ux * s0, a[1] + uz * s0], [a[0] + ux * s1, a[1] + uz * s1]];
        plan = planLine(land, a, b, opts);
        if (plan.ok) plan.trimmed = true;
        tries++;
      }
      if (plan.ok || !opts.trim || tries >= TRIES || !plan.keep || !(plan.keep[1] - plan.keep[0] >= CLEAVE.shortest)) {
        // A line no part of which may be cut is refused for what was wrong with the whole of it.
        const { keep, ...said } = plan.ok ? plan : whole;
        result = said;
      }
      return !!result;
    },
  };
}

// The stretch of a line that keeps `reach` clear of every one of some guards, as metres along
// it from its start: the longest such, or null. The first guard is the one that was harmed. If
// the line is clear of them all the way, that one was reached by what lies beyond an end (a heap
// below a mouth), and the end nearer it is given up.
function clearOf(from, to, guards, reach) {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]), n = Math.ceil(len / 8);
  let best = null;
  for (let i = 0, run = -1; i <= n + 1; i++) {
    const p = [from[0] + (to[0] - from[0]) * i / n, from[1] + (to[1] - from[1]) * i / n];
    const clear = i <= n && guards.every((g) => toSegment(p, g.a, g.b) > g.r + reach);
    if (clear && run < 0) run = i;
    if (clear || run < 0) continue;
    if (!best || i - 1 - run > best[1] - best[0]) best = [run, i - 1];
    run = -1;
  }
  if (!best) return null;
  if (best[0] > 0 || best[1] < n) return [len * best[0] / n, len * best[1] / n];
  const give = Math.max(len * 0.3, CLEAVE.shortest), g = guards[0];
  return toSegment(from, g.a, g.b) < toSegment(to, g.a, g.b) ? [give, len] : [0, len - give];
}
// What is left of a line to try when a guard is harmed: clear of every guard on the ground near
// it if that leaves a cut's length, and of the harmed one alone if not.
function sparing(from, to, hit, near, reach) {
  const all = clearOf(from, to, [hit, ...near.filter((g) => g !== hit && g.above == null)], reach);
  return all && all[1] - all[0] >= CLEAVE.shortest ? all : clearOf(from, to, [hit], reach);
}

function planLine(land, from, to, { half = CLEAVE.half, wall = CLEAVE.wall, guarded = (rect) => edits.guarded(rect), dig = false } = {}) {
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
  if (deepest < CLEAVE.least) return dig ? planFurrow(land, from, to, { wall, guarded }) : refuse('Nothing stands in the way of this line');
  if (Math.min(fa, fb) < 1) {
    // An end in the water: the cut could run from the first dry ground to the last.
    let i0 = 0, i1 = n;
    while (i0 < n && ground[i0] < WET) i0++;
    while (i1 > 0 && ground[i1] < WET) i1--;
    return { ...refuse('The sea would come in. Not yet'), keep: i1 > i0 ? [len * i0 / n, len * i1 / n] : null };
  }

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

  const hit = stands(land, cleft, heap, changed, guarded);
  if (hit) return { ...refuse(hit.say || 'Something stands in the way', hit), keep: sparing(from, to, hit, nearby(cleft, heap, guarded), reach + PAD) };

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
  if (plan.dug) return thrownAt(plan, k, ticks);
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

// The same for a piece of a furrow, which is thrown: up out of the ground, over on its side as
// it goes, and down on the bank, where it lies broken until the bank itself is laid.
//   turn    how far over it has rolled, radians
function thrownAt(plan, k, ticks) {
  const { gap, air, far, rise, apex, turn } = plan.thrown, rest = CLEAVE.dig.rest;
  const t = (ticks - k * gap) / air[k], gone = ticks >= landsAt(plan);
  if (t <= 0) return { moved: 0, drop: 0, whole: 1, turn: 0, gone, past: 0 };
  const u = Math.min(t, 1), down = within((t - 0.9) / 0.22, 0, 1);
  return { moved: far[k] * u, drop: 4 * apex[k] * u * (1 - u) + rise[k] * u, whole: 1 - (1 - rest) * down * down * (3 - 2 * down), turn: turn[k] * u, gone, past: far[k] * u };
}

// The tick, counted from the cast, at which the last slab has come down and the heap stands.
export function landsAt(plan) {
  if (plan.dug) return Math.max(...plan.thrown.air.map((a, k) => k * plan.thrown.gap + Math.ceil(a * 1.12))) + 12;
  const last = plan.slabs.length - 1, slab = plan.slabs[last];
  const middle = (slab.s0 + slab.s1) / 2, inside = plan.sign > 0 ? plan.length - middle : middle;
  const far = inside + plan.heap.long + 12, full = CLEAVE.speed / CLEAVE.push, ramp = 0.5 * CLEAVE.push * full * full;
  const t = far < ramp ? Math.sqrt(2 * far / CLEAVE.push) : full + (far - ramp) / CLEAVE.speed;
  return last * CLEAVE.gap + Math.ceil(t * TICKS);
}
