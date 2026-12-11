// The Cleave, from the line drawn to what it does to the land: a mountain crossed is split
// asunder from crest to root (parting its halves laterally with buckled rims and carving a wide
// canyon down to and below the lower foot), with shattered rock thrown out into fans at the
// mouths. Where nothing stands above the line, a cut that is asked to dig tears a deep furrow
// where it lies. Everything about the cut is decided here before anything moves, so the mark
// tells the truth and protected ground is known before a cast is taken.
import { boundsOf, union, touches, ABOUT, edits, partEval, shiftOf, CRATER_REACH } from './edits.js';

export const CLEAVE = {
  half: 20,          // default half-width for legacy callers that do not split to the root, m
  wall: 3.7,         // default walls' rise for legacy callers (about 75 degrees)
  splitWall: 4.2,    // sheer split wall rise (about 77 degrees)
  least: 30,         // rock must stand at least this far above the chord to count as a ridge, m
  shortest: 80, longest: 4200,
  slab: 110,         // legacy slab spacing, m
  repose: 0.45,      // legacy heap height over half-width
  fanRepose: 0.42,   // steeper rocky talus fan height over half-width
  lie: 1.6,          // heap length over width
  fanLie: 1.35,      // compact rocky fan length over width
  // How legacy sliding slabs leave (counted in 120 Hz ticks).
  gap: 66,
  push: 14,
  speed: 90,
  // Split-to-root parameters: width scales with mountain height, depth below root scales with hand force.
  split: {
    baseHalf: 24, heightHalf: 0.085, minHalf: 32, maxHalf: 92,
    partMinRelief: 110, // mountains taller than this part laterally asunder
    partGapShare: 0.90, // lateral shift of each half as a share of cleft half-width
    partFadeMult: 3.1,  // outer fade zone width as a multiple of cleft half-width
    partMinFade: 140, partMaxFade: 280,
    partTargetShare: 0.64, // share of excavated volume absorbed into the parted flanks & buckled rims
    sagBase: 22, sagForce: 40, sagMax: 78, // metres cut below the lower foot under the crest
    air: 280,           // ticks thrown mountain rock flies (~2.3 to 3.8 s)
    zip: 54,            // ticks from first piece breaking free to last
    apex: 48,           // extra upward arc height, m
  },
  // A furrow, dug where nothing stands above the line. Deeper and wider than before.
  dig: {
    deep: 0.14, shallowest: 28, deepest: 110,    // metres down for each metre of line, and its bounds
    half: 0.042, narrowest: 12, widest: 28,      // half the floor's width likewise
    dry: 1.5,          // the floor keeps this far above the sea unless breaching, m
    least: 5,          // a furrow shallower than this is not worth the cut, m
    piece: 48,         // its rock is split along the line into pieces about this long, m
    zip: 78,           // ticks from the first piece leaving the ground to the last
    air: 220,          // ticks a piece is in the air, more or less
    apex: 32,          // how far above its straight way a piece rises, m, and half its depth more
    turn: 2.1,         // how far over it rolls on the way, radians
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
  const floorH = e.fa + (e.fb - e.fa) * t - (e.sag || 0) * 4 * t * (1 - t);
  const depth = e.kind === 'furrow' ? e.deep - past * e.wall : h - (floorH + past * e.wall);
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
  const floor = e.kind === 'furrow' ? h - e.deep : e.fa + (e.fb - e.fa) * t - (e.sag || 0) * 4 * t * (1 - t);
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

// Whether a cast harms a guard (src/world/guarded.js). Accepts one or several heaps, and covers
// all ground changed by a cleft, furrow, or lateral part.
const PAD = 10, NEAR = 3, GRID = 4, WET = 2.5;
function harmed(land, guards, changed, heaps, part = null) {
  const list = Array.isArray(heaps) ? heaps : heaps ? [heaps] : [];
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of changed) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  const cut = [x0 - PAD, z0 - PAD, x1 + PAD, z1 + PAD];
  const meetsHeap = (heap, g) => {
    const ux = heap.dir[0], uz = heap.dir[1];
    const frame = (p) => [(p[0] - heap.at[0]) * ux + (p[1] - heap.at[1]) * uz, (p[1] - heap.at[1]) * ux - (p[0] - heap.at[0]) * uz];
    const hu = heap.long + 2, hv = heap.wide + 2, corners = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]];
    const a = frame(g.a), b = frame(g.b);
    if ((Math.abs(a[0]) <= hu && Math.abs(a[1]) <= hv) || (Math.abs(b[0]) <= hu && Math.abs(b[1]) <= hv)) return true;
    return corners.some((c, k) => between(a, b, c, corners[(k + 1) % 4]) < g.r);
  };
  const partReach = part ? Math.max(part.gap + part.fade, part.endFade || 220) : 0;
  const air = [];
  for (const g of guards) {
    if (g.above != null) { air.push(g); continue; }
    const box = [Math.min(g.a[0], g.b[0]) - g.r, Math.min(g.a[1], g.b[1]) - g.r, Math.max(g.a[0], g.b[0]) + g.r, Math.max(g.a[1], g.b[1]) + g.r];
    if (part && touches(box, boundsOf(part)) && between(g.a, g.b, part.a, part.b) < g.r + partReach + PAD) return g;
    if (touches(box, cut) && changed.some((p) => toSegment(p, g.a, g.b) < g.r + PAD)) return g;
    for (const h of list) if (meetsHeap(h, g)) return g;
  }
  const ask = [], whose = [];
  for (const g of air) {
    const hitHeap = list.some((h) => meetsHeap(h, g));
    const hitPart = part && between(g.a, g.b, part.a, part.b) < g.r + partReach + PAD;
    if (!hitHeap && !hitPart) continue;
    const [ax, az] = g.a, pts = [];
    const i0 = Math.floor((Math.min(ax, g.b[0]) - g.r - ax) / GRID), i1 = Math.ceil((Math.max(ax, g.b[0]) + g.r - ax) / GRID);
    const j0 = Math.floor((Math.min(az, g.b[1]) - g.r - az) / GRID), j1 = Math.ceil((Math.max(az, g.b[1]) + g.r - az) / GRID);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const p = [ax + i * GRID, az + j * GRID];
      if (toSegment(p, g.a, g.b) <= g.r) pts.push(p);
    }
    for (const [x, z] of g.b[0] === ax && g.b[1] === az ? [g.a] : [g.a, g.b]) for (let k = 0; k < 8; k++) pts.push([x + g.r * Math.cos(k * Math.PI / 4), z + g.r * Math.sin(k * Math.PI / 4)]);
    for (const h of list) if (toSegment(h.at, g.a, g.b) < g.r) pts.push([...h.at]);
    for (const p of pts) { ask.push(p); whose.push(g); }
  }
  if (!ask.length) return null;
  const h = land.query(ask, 4, true);
  // If a `part` shifts ground under an air ring, sample shifted heights as well.
  let partH = null;
  if (part) {
    const sp = ask.map(([x, z]) => { const r = partEval(part, x, z, 4); return [r.sx, r.sz]; });
    partH = land.query(sp, 4, true);
  }
  for (let k = 0; k < ask.length; k++) {
    let base = h[k].h;
    if (part && partH) {
      const pe = partEval(part, ask[k][0], ask[k][1], 4);
      if (pe.moved) base = partH[k].h + Math.max(partH[k].h - part.baseH, 0) * pe.lift;
    }
    let rise = 0;
    for (const hp of list) rise += heapRise(hp, ask[k][0], ask[k][1]);
    if ((rise > 0 || base > h[k].h) && base + rise > whose[k].above) return whose[k];
  }
  return null;
}

const refuse = (why, guard) => ({ ok: false, why, ...(guard ? { guard: { kind: guard.kind, id: guard.id } } : {}) });

function stands(land, nowEdits, heaps, changed, guarded, part = null) {
  const about = (rect) => {
    const pts = [];
    const span = Math.max(rect[2] - rect[0], rect[3] - rect[1]);
    const step = span > 1800 ? 64 : 32;
    for (let z = rect[1] - ABOUT; z <= rect[3] + ABOUT; z += step) for (let x = rect[0] - ABOUT; x <= rect[2] + ABOUT; x += step) pts.push([x, z]);
    return land.query(pts, 8, true).reduce((top, p) => Math.max(top, p.h), -Infinity) + 30;
  };
  for (const e of nowEdits) e.over = Math.max(about(boundsOf(e)), e.top);
  for (const h of heaps) h.over = Math.max(about(boundsOf(h)), h.top);
  const guards = nearby([...nowEdits, ...heaps], guarded);
  return guards.length ? harmed(land, guards, changed, heaps, part) : null;
}
const nearby = (all, guarded) => (typeof guarded === 'function' ? guarded(union(all.map(boundsOf))) : guarded);

// A number from 0 to 1 that is always the same for the same piece of the same cut.
const chance = (k, n) => { const v = Math.sin(k * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };
const within = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// Build a single heap edit sized for `volume` placed beyond `mouth` along `dir`.
function makeHeap(land, mouth, dir, volume, repose, lie, extraOffset = 12) {
  const wide = Math.cbrt(Math.max(volume, 1) / ((16 / 15) ** 2 * repose * lie));
  const long = wide * lie, high = wide * repose;
  const middle = [mouth[0] + dir[0] * (long + extraOffset), mouth[1] + dir[1] * (long + extraOffset)];
  const heap = { kind: 'heap', at: middle, dir: [...dir], long, wide, high, top: 0 };
  const under = boundsOf(heap), bed = [];
  const step = Math.max(24, Math.ceil(Math.max(under[2] - under[0], under[3] - under[1]) / 16));
  for (let z = under[1]; z <= under[3]; z += step) for (let x = under[0]; x <= under[2]; x += step) bed.push([x, z]);
  heap.top = Math.max(...land.query(bed, 4, true).map((p) => p.h)) + high + 20;
  return heap;
}

// A furrow from `from` to `to`: the ground along the line dug out to a depth (scaled by hand force),
// and its rock thrown out to the lower side (or the other, if guarded).
function planFurrow(land, from, to, { wall, guarded, force = 1, allowBreach = false }) {
  const D = CLEAVE.dig, len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const ux = (to[0] - from[0]) / len, uz = (to[1] - from[1]) / len;
  const at = (s, d = 0) => [from[0] + ux * s - uz * d, from[1] + uz * s + ux * d];
  const fScale = 0.78 + 0.34 * force;
  const half = within(len * D.half * fScale, D.narrowest, D.widest * 1.25);
  const wanted = within(len * D.deep * fScale, D.shallowest, D.deepest * 1.2);

  const cell = len > 1200 ? 12 : 8;
  const reach = Math.ceil((half + wanted / wall) / cell) * cell + cell;
  const ends = Math.ceil(wanted / wall / cell) + 1;
  const ns = Math.ceil(len / cell) + 1 + 2 * ends, nd = 2 * reach / cell + 1, columns = [];
  for (let i = 0; i < ns; i++) for (let j = 0; j < nd; j++) columns.push(at((i - ends) * cell, -reach + j * cell));
  const stood = Float32Array.from(land.query(columns, cell, true), (p) => p.h);
  const before = { cell, s0: -ends * cell, d0: -reach, ns, nd, h: stood };

  let low = Infinity, top = -Infinity;
  const beside = [0, 0], counted = [0, 0], lows = new Float32Array(ns).fill(Infinity);
  for (let k = 0; k < stood.length; k++) {
    const i = Math.floor(k / nd), s = (i - ends) * cell, d = -reach + (k % nd) * cell;
    top = Math.max(top, stood[k]);
    if (Math.abs(d) <= half + cell) lows[i] = Math.min(lows[i], stood[k]);
    if (Math.abs(d) <= half + cell && s >= -cell && s <= len + cell) low = Math.min(low, stood[k]);
    if (Math.abs(d) > half) { beside[d > 0 ? 1 : 0] += stood[k]; counted[d > 0 ? 1 : 0]++; }
  }
  let deep = allowBreach ? wanted : Math.min(wanted, low - D.dry);
  if (!allowBreach && !(deep >= D.least)) {
    let keep = null, most = 0;
    for (let step = 0; step <= 5; step++) {
      const d = wanted + (D.least - wanted) * step / 5;
      for (let i = ends, run = -1; i <= ns - ends; i++) {
        const high = i < ns - ends && lows[i] >= d + D.dry;
        if (high && run < 0) run = i;
        if (high || run < 0) continue;
        const sa = (run - ends + 1) * cell, sb = (i - 1 - ends - 1) * cell;
        const rock = (sb - sa) * Math.min(d, within((sb - sa) * D.deep, D.shallowest, D.deepest));
        if (sb - sa >= CLEAVE.shortest && rock > most) { most = rock; keep = [sa, sb]; }
        run = -1;
      }
    }
    return { ...refuse('The sea would come in. Not yet'), keep };
  }
  deep = Math.max(deep, D.least);
  const first = beside[1] / Math.max(counted[1], 1) <= beside[0] / Math.max(counted[0], 1) ? 1 : -1;
  const cleft = { kind: 'furrow', a: [...from], b: [...to], deep, half, wall, top: top + 20 };
  // Check whether this furrow goes below sea level and whether either end connects to open sea (Phase 3 breach/dryPit).
  if (allowBreach && low - deep < 0) {
    const endH = land.query([at(-ends * cell - 24), at(len + ends * cell + 24)], 4, true);
    const seaA = endH[0].h < 0 || lows[ends] < 0.5;
    const seaB = endH[1].h < 0 || lows[ns - ends - 1] < 0.5;
    if (seaA || seaB) {
      cleft.breach = { mouth: seaA && seaB ? 2 : seaA ? -1 : 1, reached: 0, depth: Math.max(4, -(low - deep)) };
    } else {
      cleft.dryPit = true;
    }
  }

  let volume = 0;
  const changed = [], near = { ...cleft, deep: deep + NEAR };
  for (let k = 0; k < stood.length; k++) {
    const [x, z] = columns[k];
    volume += cleftTake(cleft, x, z, stood[k], cell) * cell * cell;
    if (cleftTake(near, x, z, stood[k], cell) > 0) changed.push(columns[k]);
  }

  const long = len / 2 + deep / wall, wide = Math.sqrt(volume / ((16 / 15) ** 2 * CLEAVE.repose * long)), high = wide * CLEAVE.repose;
  const lip = half + deep / wall;
  let side = first, heap, hit;
  for (const it of [first, -first]) {
    const lain = { kind: 'heap', at: at(len / 2, it * (lip + wide + 6)), dir: [ux, uz], long, wide, high, top: 0 };
    const under = boundsOf(lain), bed = [];
    for (let z = under[1]; z <= under[3]; z += 24) for (let x = under[0]; x <= under[2]; x += 24) bed.push([x, z]);
    lain.top = Math.max(...land.query(bed, 4, true).map((p) => p.h)) + high + 20;
    const met = stands(land, [cleft], [lain], changed, guarded);
    if (met && hit) break;
    [side, heap, hit] = [it, lain, met];
    if (!met) break;
  }
  if (hit) return { ...refuse(hit.say || 'Something stands in the way', hit), keep: sparing(from, to, hit, nearby([cleft, heap], guarded), lip + 2 * wide + 16 + PAD) };
  const out = [-uz * side, ux * side];

  const s0 = -deep / wall, s1 = len + deep / wall, count = Math.max(1, Math.round(len / D.piece));
  const slabs = [], far = [], air = [], apex = [], turn = [];
  for (let k = 0; k < count; k++) {
    slabs.push({ s0: s0 + (s1 - s0) * k / count, s1: s0 + (s1 - s0) * (k + 1) / count });
    far.push(lip + 6 + wide * (0.5 + 0.45 * chance(k, 2)));
    air.push(Math.round(D.air * (0.85 + 0.3 * chance(k, 1))));
    apex.push((D.apex + deep * 0.5 + 16 * chance(k, 3)) * (0.8 + 0.35 * force));
    turn.push(side * D.turn * (0.7 + 0.6 * chance(k, 4)));
  }
  const ends_ = land.query([...slabs.map((p) => at((p.s0 + p.s1) / 2)), ...slabs.map((p, k) => at((p.s0 + p.s1) / 2, side * far[k]))], 4, true);
  const rise = slabs.map((_, k) => ends_[count + k].h + 2 - (ends_[k].h - deep));
  const gap = within(Math.round(D.zip / count), 2, 8);
  return {
    ok: true, dug: true, cleft, heap, heaps: [heap], now: [cleft], later: [heap],
    volume, excavated: volume, heaved: 0, force,
    mouth: at(len / 2), out, sign: 1, deepest: deep, relief: deep, slabs, length: len,
    ground: before, thrown: { gap, air, far, rise, apex, turn },
  };
}

export function planCleave(land, from, to, opts = {}) {
  const made = planning(land, from, to, opts);
  while (!made.step());
  return made.result;
}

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
        if (s1 - s0 < CLEAVE.shortest + 0.5) [s0, s1] = [s0 - 0.25, s1 + 0.25];
        [a, b] = [[a[0] + ux * s0, a[1] + uz * s0], [a[0] + ux * s1, a[1] + uz * s1]];
        plan = planLine(land, a, b, opts);
        if (plan.ok) plan.trimmed = true;
        tries++;
      }
      if (plan.ok || !opts.trim || tries >= TRIES || !plan.keep || !(plan.keep[1] - plan.keep[0] >= CLEAVE.shortest)) {
        const { keep, ...said } = plan.ok ? plan : whole;
        result = said;
      }
      return !!result;
    },
  };
}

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
  const give = Math.max(len * 0.16, CLEAVE.shortest), g = guards[0];
  return toSegment(from, g.a, g.b) < toSegment(to, g.a, g.b) ? [give, len] : [0, len - give];
}
function sparing(from, to, hit, near, reach) {
  const all = clearOf(from, to, [hit, ...near.filter((g) => g !== hit && g.above == null)], reach);
  return all && all[1] - all[0] >= CLEAVE.shortest ? all : clearOf(from, to, [hit], reach);
}

function planLine(land, from, to, opts = {}) {
  const { guarded = (rect) => edits.guarded(rect), dig = false, force = 1 } = opts;
  const legacy = opts.half !== undefined && !opts.split;
  const split = opts.split ?? !legacy;
  const allowBreach = opts.allowBreach ?? split;
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (!(len >= CLEAVE.shortest)) return refuse('Too short a line to cut by');
  if (len > CLEAVE.longest) return refuse('Too long a line to cut at once');
  const ux = (to[0] - from[0]) / len, uz = (to[1] - from[1]) / len;
  const at = (s, d = 0) => [from[0] + ux * s - uz * d, from[1] + uz * s + ux * d];

  const n = Math.ceil(len / 8), line = [];
  for (let i = 0; i <= n; i++) line.push(at(len * i / n));
  const ground = land.query(line, 2, true).map((p) => p.h);
  const fa = ground[0], fb = ground[n];
  let deepest = 0, first = -1, last = -1, crestI = 0;
  for (let i = 0; i <= n; i++) {
    if (ground[i] > ground[crestI]) crestI = i;
    const depth = ground[i] - (fa + (fb - fa) * i / n);
    deepest = Math.max(deepest, depth);
    if (depth > 4) {
      if (first < 0) first = i;
      last = i;
    }
  }
  const wall = opts.wall ?? (split ? CLEAVE.splitWall : CLEAVE.wall);
  if (deepest < CLEAVE.least) return dig ? planFurrow(land, from, to, { wall, guarded, force, allowBreach }) : refuse('Nothing stands in the way of this line');
  if (!allowBreach && Math.min(fa, fb) < 1) {
    let i0 = 0, i1 = n;
    while (i0 < n && ground[i0] < WET) i0++;
    while (i1 > 0 && ground[i1] < WET) i1--;
    return { ...refuse('The sea would come in. Not yet'), keep: i1 > i0 ? [len * i0 / n, len * i1 / n] : null };
  }

  const crestH = ground[crestI], rootH = Math.min(fa, fb), relief = Math.max(crestH - rootH, deepest);
  const SP = CLEAVE.split;

  // Floor sag below the root (0 for legacy callers; below the lower foot for root-to-root splits).
  // Use the exact quadratic minimum bound so the floor never dips below floorMin anywhere on [0, 1].
  let sag = 0;
  if (split) {
    const tC = within(crestI / n, 0.15, 0.85), pC = 4 * tC * (1 - tC);
    const chordAtC = fa + (fb - fa) * tC;
    const extraBelow = within(SP.sagBase + SP.sagForce * (force - 0.55), 14, Math.min(SP.sagMax, relief * 0.26 + 16));
    const floorMin = allowBreach
      ? rootH - extraBelow
      : Math.max(CLEAVE.dig.dry, rootH - extraBelow);
    const maxSag = 0.25 * (Math.sqrt(Math.max(fa - floorMin, 0)) + Math.sqrt(Math.max(fb - floorMin, 0))) ** 2;
    const targetCrestFloor = Math.max(floorMin, Math.min(chordAtC, rootH) - extraBelow);
    sag = within((chordAtC - targetCrestFloor) / Math.max(pC, 0.35), 0, maxSag);
  }
  const minFloor = 4 * sag > Math.abs(fb - fa)
    ? 0.5 * (fa + fb) - sag - (fb - fa) * (fb - fa) / (16 * sag)
    : Math.min(fa, fb);
  const half = opts.half !== undefined
    ? opts.half
    : within(SP.baseHalf + relief * SP.heightHalf, SP.minHalf, SP.maxHalf) * (0.78 + 0.34 * force);

  // Determine bounding height `top` across the cut zone.
  const loose = boundsOf({ kind: 'cleft', a: from, b: to, fa, fb, sag, half, wall, top: crestH + 400 });
  const grid = [];
  const gStep = Math.max(24, Math.ceil(Math.max(loose[2] - loose[0], loose[3] - loose[1]) / 24));
  for (let z = loose[1]; z <= loose[3]; z += gStep) for (let x = loose[0]; x <= loose[2]; x += gStep) grid.push([x, z]);
  const top = Math.max(crestH, ...land.query(grid, 4, true).map((p) => p.h)) + 20;
  const cleft = { kind: 'cleft', a: [...from], b: [...to], fa, fb, half, wall, ...(sag > 0.05 ? { sag } : {}), top };

  // Mark coastal breach or dry inland pit when the floor dips below sea level.
  if (allowBreach && minFloor < 0) {
    const beyond = land.query([at(-36), at(len + 36)], 4, true);
    const seaA = fa <= 1.5 || beyond[0].h < 0.5;
    const seaB = fb <= 1.5 || beyond[1].h < 0.5;
    if (seaA || seaB) {
      cleft.breach = { mouth: seaA && seaB ? 2 : seaA ? -1 : 1, reached: 0, depth: Math.max(4, -minFloor) };
    } else {
      cleft.dryPit = true;
    }
  }

  // Try parting the halves (`part`, kind 3) for tall mountains when splitting; fall back to spread if guarded.
  const wantPart = split && relief >= SP.partMinRelief;
  const partGap = half * SP.partGapShare;
  const partFade = within(half * SP.partFadeMult, SP.partMinFade, SP.partMaxFade);
  const partEndFade = Math.min(len * 0.25, 220);

  // Weigh the cut on a grid wide enough to cover both cleft walls and lateral parting.
  const cleftReach = half + (top - minFloor) / wall;
  const maxReach = wantPart ? Math.max(cleftReach, partGap + partFade) : cleftReach;
  const cell = len > 1100 || maxReach > 240 ? 16 : 8;
  const reach = Math.ceil(maxReach / cell) * cell + cell;
  const endPad = wantPart ? Math.ceil(partEndFade / cell) : 1;
  const ns = Math.ceil(len / cell) + 1 + 2 * endPad, nd = 2 * reach / cell + 1;
  const columns = [];
  for (let i = 0; i < ns; i++) for (let j = 0; j < nd; j++) columns.push(at((i - endPad) * cell, -reach + j * cell));
  const stood = Float32Array.from(land.query(columns, cell, true), (p) => p.h);
  const before = { cell, s0: -endPad * cell, d0: -reach, ns, nd, h: stood };

  // Evaluate candidate configurations: with `part` (if tall enough), and without `part` (fallback).
  const evaluateMode = (usePart) => {
    let part = null;
    let excavated = 0, heaved = 0, netRock = 0;
    const changed = [];
    if (usePart) {
      part = {
        kind: 'part', a: [...from], b: [...to],
        gap: partGap, fade: partFade, baseH: rootH - sag * 0.4, heave: 0.75, endFade: partEndFade, top: top + relief * 0.25,
      };
      // Query shifted terrain coordinates once in a single GPU batch.
      const shiftIdx = [], shiftPts = [], lifts = new Float32Array(columns.length);
      for (let k = 0; k < columns.length; k++) {
        const [x, z] = columns[k];
        const pe = partEval(part, x, z, cell);
        if (pe.moved) {
          shiftIdx.push(k);
          shiftPts.push([pe.sx, pe.sz]);
          lifts[k] = pe.lift; // at heave = 0.75; scale linearly below
        }
      }
      const shiftedH = new Float32Array(stood);
      if (shiftPts.length) {
        const res = land.query(shiftPts, cell, true);
        for (let m = 0; m < shiftIdx.length; m++) shiftedH[shiftIdx[m]] = res[m].h;
      }
      // Solve for `heave` in [0, 1.35] so heaved flank volume stays near `partTargetShare` of excavated volume.
      const evalHeave = (hv) => {
        const scale = hv / 0.75;
        let exc = 0, gain = 0;
        for (let k = 0; k < stood.length; k++) {
          const [x, z] = columns[k];
          const hS = shiftedH[k] + Math.max(shiftedH[k] - part.baseH, 0) * lifts[k] * scale;
          const take = cleftTake(cleft, x, z, hS, cell);
          const dh = (hS - take) - stood[k];
          if (dh < 0) exc -= dh * cell * cell;
          else gain += dh * cell * cell;
        }
        return { exc, gain };
      };
      const v0 = evalHeave(0), v1 = evalHeave(1.0);
      const targetGain = SP.partTargetShare * v0.exc;
      let bestHeave = v1.gain > v0.gain ? within((targetGain - v0.gain) / (v1.gain - v0.gain), 0, 1.25) : 0;
      const vf = evalHeave(bestHeave);
      // Keep heave bounded and ensure non-negative netRock.
      part.heave = bestHeave;
      part.top = top + Math.min(relief * 0.34, relief * bestHeave * (partGap / partFade) * 1.6);
      excavated = vf.exc;
      heaved = vf.gain;
      netRock = Math.max(0, excavated - heaved);
      const scale = bestHeave / 0.75;
      for (let k = 0; k < stood.length; k++) {
        const [x, z] = columns[k];
        const hS = shiftedH[k] + Math.max(shiftedH[k] - part.baseH, 0) * lifts[k] * scale;
        const take = cleftTake(cleft, x, z, hS, cell);
        const dh = Math.abs((hS - take) - stood[k]);
        if (dh > 0.35 || take > 0 || hS > cleftGround(cleft, x, z, Infinity) - NEAR) changed.push(columns[k]);
      }
    } else {
      for (let k = 0; k < stood.length; k++) {
        const [x, z] = columns[k], take = cleftTake(cleft, x, z, stood[k], cell);
        excavated += take * cell * cell;
        if (take > 0 || stood[k] > cleftGround(cleft, x, z, Infinity) - NEAR) changed.push(columns[k]);
      }
      netRock = excavated;
    }

    // Build debris fans beyond the mouths: bilateral for full splits, single lower heap for legacy callers.
    const sign = fb <= fa ? 1 : -1;
    const out = [ux * sign, uz * sign], mouth = sign > 0 ? [...to] : [...from];
    const backMouth = sign > 0 ? [...from] : [...to], backOut = [-out[0], -out[1]];
    const nowEdits = part ? [part, cleft] : [cleft];
    let heaps = [], hit = null;

    if (!split) {
      const h1 = makeHeap(land, mouth, out, netRock, CLEAVE.repose, CLEAVE.lie, 12);
      heaps = [h1];
      hit = stands(land, nowEdits, heaps, changed, guarded, part);
    } else if (netRock < 1000) {
      // Virtually all volume was absorbed by the parted flanks; keep a tiny symbolic talus heap at the lower mouth.
      const h1 = makeHeap(land, mouth, out, Math.max(netRock, 500), CLEAVE.fanRepose, CLEAVE.fanLie, 12);
      heaps = [h1];
      hit = stands(land, nowEdits, heaps, changed, guarded, part);
    } else {
      // Try bilateral fans (60% lower mouth, 40% upper mouth), then single mouth, then angled / split-lobe fans.
      const rot = (v, rad) => { const c = Math.cos(rad), s = Math.sin(rad); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c]; };
      const candidates = [
        () => [
          makeHeap(land, mouth, out, netRock * 0.60, CLEAVE.fanRepose, CLEAVE.fanLie, 14),
          makeHeap(land, backMouth, backOut, netRock * 0.40, CLEAVE.fanRepose, CLEAVE.fanLie, 14),
        ],
        () => [makeHeap(land, mouth, out, netRock, CLEAVE.fanRepose, CLEAVE.fanLie, 14)],
        () => [makeHeap(land, backMouth, backOut, netRock, CLEAVE.fanRepose, CLEAVE.fanLie, 14)],
        () => [
          makeHeap(land, mouth, rot(out, 0.68), netRock * 0.5, CLEAVE.fanRepose, CLEAVE.fanLie, 12),
          makeHeap(land, mouth, rot(out, -0.68), netRock * 0.5, CLEAVE.fanRepose, CLEAVE.fanLie, 12),
        ],
        () => [
          makeHeap(land, backMouth, rot(backOut, 0.68), netRock * 0.5, CLEAVE.fanRepose, CLEAVE.fanLie, 12),
          makeHeap(land, backMouth, rot(backOut, -0.68), netRock * 0.5, CLEAVE.fanRepose, CLEAVE.fanLie, 12),
        ],
        () => [makeHeap(land, mouth, rot(out, 0.85), netRock, CLEAVE.fanRepose, CLEAVE.fanLie, 12)],
        () => [makeHeap(land, mouth, rot(out, -0.85), netRock, CLEAVE.fanRepose, CLEAVE.fanLie, 12)],
        () => [makeHeap(land, backMouth, rot(backOut, 0.85), netRock, CLEAVE.fanRepose, CLEAVE.fanLie, 12)],
        () => [makeHeap(land, backMouth, rot(backOut, -0.85), netRock, CLEAVE.fanRepose, CLEAVE.fanLie, 12)],
      ];
      for (const make of candidates) {
        const tryHeaps = make();
        const met = stands(land, nowEdits, tryHeaps, changed, guarded, part);
        if (!met) { heaps = tryHeaps; hit = null; break; }
        if (!hit) { heaps = tryHeaps; hit = met; }
      }
    }
    return { part, nowEdits, heaps, hit, excavated, heaved, netRock, mouth, out, sign };
  };

  let chosen = evaluateMode(wantPart);
  // If `part`'s wide lateral reach touched a guard, fall back cleanly to spread (no `part`) before refusing or trimming.
  if (chosen.hit && wantPart) {
    const spread = evaluateMode(false);
    if (!spread.hit) chosen = spread;
  }
  if (chosen.hit) {
    const reachForSpare = chosen.part ? Math.max(cleftReach, partGap + partFade) : cleftReach;
    return {
      ...refuse(chosen.hit.say || 'Something stands in the way', chosen.hit),
      keep: sparing(from, to, chosen.hit, nearby([...chosen.nowEdits, ...chosen.heaps], guarded), reachForSpare + PAD),
    };
  }

  const { part, nowEdits, heaps, excavated, heaved, netRock, mouth, out, sign } = chosen;
  const s0 = len * Math.max(first, 0) / n, s1 = len * Math.max(last, n) / n;
  const pieceLen = split ? within((s1 - s0) / 10, 48, 120) : CLEAVE.slab;
  const count = Math.max(1, Math.round((s1 - s0) / pieceLen));
  const slabs = [];
  for (let k = 0; k < count; k++) slabs.push({ s0: s0 + (s1 - s0) * k / count, s1: s0 + (s1 - s0) * (k + 1) / count });
  if (sign > 0) slabs.reverse();

  // The ground along the way out from the lower mouth (used by legacy sliding slabs).
  const step = 8, way = [];
  const mainHeap = heaps[0];
  for (let u = 0; u <= 2 * mainHeap.long + 24; u += step) way.push([mouth[0] + out[0] * u, mouth[1] + out[1] * u]);
  const run = { step, h: Float32Array.from(land.query(way, 4, true), (p) => p.h) };

  // For full splits, throw slabs violently up and out toward the mouths so rock lands in ~3-4 s
  // (Phase 2 upgrades this to full simulated rigid bodies obeying gravity).
  let thrown = null;
  if (split) {
    const far = [], air = [], apex = [], turn = [], rise = [], dirSign = [];
    for (let k = 0; k < count; k++) {
      const midS = (slabs[k].s0 + slabs[k].s1) * 0.5;
      const toBack = heaps.length > 1 && ((sign > 0 && midS < len * 0.42) || (sign < 0 && midS > len * 0.58));
      const targetHeap = toBack ? heaps[1] : heaps[0];
      const dMouth = toBack ? (sign > 0 ? midS : len - midS) : (sign > 0 ? len - midS : midS);
      dirSign.push(toBack ? -1 : 1);
      far.push(dMouth + targetHeap.long * (0.55 + 0.55 * chance(k, 2)) + 24);
      air.push(Math.round(SP.air * (0.78 + 0.38 * chance(k, 1))));
      apex.push((SP.apex + relief * 0.28 + 30 * chance(k, 3)) * (0.75 + 0.45 * force));
      turn.push((toBack ? -1 : 1) * (1.8 + 1.8 * chance(k, 4)) * (0.8 + 0.3 * force));
      const endDrop = (targetHeap.top - targetHeap.high - 20) - (minFloor + 10);
      rise.push(within(endDrop, -relief * 0.7, relief * 0.4));
    }
    thrown = { gap: within(Math.round(SP.zip / count), 2, 7), air, far, rise, apex, turn, dirSign, alongOut: true };
  }

  return {
    ok: true, cleft, part, heap: mainHeap, heaps, now: nowEdits, later: heaps,
    volume: excavated, excavated, heaved, netRock, force,
    mouth, out, sign, deepest: Math.max(deepest, crestH - minFloor), relief,
    slabs, length: len, ground: before, run, thrown,
  };
}

function travelled(ticks) {
  const t = Math.max(ticks, 0) / TICKS, full = CLEAVE.speed / CLEAVE.push;
  return t < full ? 0.5 * CLEAVE.push * t * t : 0.5 * CLEAVE.push * full * full + CLEAVE.speed * (t - full);
}

export function slabAt(plan, k, ticks) {
  if (plan.thrown) return thrownAt(plan, k, ticks);
  const { cleft, slabs, sign, length, run, heap } = plan;
  const slab = slabs[k];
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

function thrownAt(plan, k, ticks) {
  const { gap, air, far, rise, apex, turn, dirSign } = plan.thrown, rest = CLEAVE.dig.rest;
  const t = (ticks - k * gap) / air[k], gone = ticks >= landsAt(plan);
  const sgn = dirSign ? dirSign[k] : 1;
  if (t <= 0) return { moved: 0, drop: 0, whole: 1, turn: 0, gone, past: 0 };
  const u = Math.min(t, 1), down = within((t - 0.88) / 0.22, 0, 1);
  return {
    moved: sgn * far[k] * u,
    drop: 4 * apex[k] * u * (1 - u) + rise[k] * u,
    whole: 1 - (1 - rest) * down * down * (3 - 2 * down),
    turn: turn[k] * u, gone, past: far[k] * u,
  };
}

export function landsAt(plan) {
  if (plan.rockfall) return plan.rockfall.landsTick;
  if (plan.thrown) return Math.max(...plan.thrown.air.map((a, k) => k * plan.thrown.gap + Math.ceil(a * 1.12))) + 12;
  const last = plan.slabs.length - 1, slab = plan.slabs[last];
  const middle = (slab.s0 + slab.s1) / 2, inside = plan.sign > 0 ? plan.length - middle : middle;
  const far = inside + plan.heap.long + 12, full = CLEAVE.speed / CLEAVE.push, ramp = 0.5 * CLEAVE.push * full * full;
  const t = far < ramp ? Math.sqrt(2 * far / CLEAVE.push) : full + (far - ramp) / CLEAVE.speed;
  return last * CLEAVE.gap + Math.ceil(t * TICKS);
}

// A crater, weighed before it is cast: a bowl `r` metres to its lip and as much as `deep` in the
// middle, its rock thrown up `rim` high about the lip. The same guards are asked that a cut is
// asked (harmed(), above), so nothing held is dug out or buried; and its floor keeps `dry` metres
// above the sea, shallower than was asked if it must be, because the sea is one level plane and
// would stand in any hole dug under it. Returns { ok: true, crater, changed, deep } with the
// edit ready to cast (its `top` and `over` already measured), or { ok: false, why, guard? }.
// The ground is asked of the GPU here and waited for: plan while a blow is on its way, never in
// the frame it lands.
export const CRATER = { smallest: 3, widest: 420, dry: 1.5, least: 0.6 };
export function planCrater(land, { at, r, deep, rim = 0 }, { guarded = [] } = {}) {
  if (![at?.[0], at?.[1], r, deep, rim].every(Number.isFinite)) return refuse('Nowhere to strike');
  r = within(r, CRATER.smallest, CRATER.widest);
  const out = r * CRATER_REACH, step = Math.max(2, out / 10), changed = [];
  for (let z = -out; z <= out + 1e-6; z += step) for (let x = -out; x <= out + 1e-6; x += step) if (x * x + z * z <= out * out) changed.push([at[0] + x, at[1] + z]);
  const ground = land.query(changed, 4, true);
  let top = -Infinity, room = Infinity;
  changed.forEach(([x, z], k) => {
    const h = ground[k].h, q2 = ((x - at[0]) ** 2 + (z - at[1]) ** 2) / (r * r), bowl = Math.max(1 - q2, 0) ** 2;
    top = Math.max(top, h);
    // How deep the middle may go before this point of the bowl's floor is under the dry line.
    if (bowl > 0.04) room = Math.min(room, (h - CRATER.dry) / bowl);
  });
  const dug = Math.min(Math.max(deep, 0), room);
  if (!(dug >= CRATER.least)) return refuse('The sea would come in. Not yet');
  const crater = { kind: 'crater', at: [at[0], at[1]], r, deep: dug, rim: Math.max(rim, 0), top: top + Math.max(rim, 0) + 20 };
  // The rim is ground laid on ground, as a heap is: it is weighed as one, lying over the whole crater.
  const laid = { kind: 'heap', at: crater.at, dir: [1, 0], long: out, wide: out, high: crater.rim, top: crater.top };
  const guards = nearby([crater], guarded);
  const hit = guards.length ? harmed(land, guards, changed, crater.rim > 0 ? [laid] : []) : null;
  if (hit) return refuse(hit.say || 'Something stands in the way', hit);
  const span = [];
  for (let z = at[1] - out - ABOUT; z <= at[1] + out + ABOUT; z += 64) for (let x = at[0] - out - ABOUT; x <= at[0] + out + ABOUT; x += 64) span.push([x, z]);
  crater.over = Math.max(land.query(span, 8, true).reduce((most, p) => Math.max(most, p.h), -Infinity) + 30, crater.top);
  return { ok: true, crater, changed, deep: dug };
}

// A cataclysm (an edit of kind impact, sunder, maw, cone or scour: src/world/edits.js), weighed
// before it is cast, as a crater is. `want` is the edit as it will stand when it is all there
// (every lesser crater fallen, the mountain risen), without `top` and `over`. The whole of its
// footprint is asked of the same guards a cut is asked: ground it would take, and ground it
// would raise (weighed as a heap, so that what hangs in the air over it is asked too). Its floor
// keeps CRATER.dry above the sea, shallower than was wished if it must be; it is refused where
// that leaves too little of it, or where the sea already lies under part of it.
// Returns { ok: true, edit, changed, share } (share: how much of the wished depth it was let
// keep), or { ok: false, why, guard? }. Asks the GPU and waits: plan while the blow is on its way.
const DEPTHS = { impact: ['deep'], sunder: ['deep', 'heave'], maw: ['deep', 'rim'], scour: ['deep'], cone: [] };
// A cone only raises ground, so it may stand in the shallows (an island of fire): it is
// refused only where the sea is deeper than `shoal` under it.
// shallowest: the least share of its depth a shape may be let keep. margin: how much lower than
// the lowest sample about it the ground is taken to lie, m. shoal: how deep a sea fire may rise from, m.
export const SHAPE = { shallowest: 0.3, margin: 1, shoal: 45 };
// The most a shape with thin cracks in it could dig anywhere within a sample's cell (`step`
// across), in metres: such a crack may pass between the places asked.
const DEEPEST = {
  sunder(e, x, z, step) {
    const u = Math.max(Math.hypot(x - e.at[0], z - e.at[1]) - 0.71 * step, 0) / Math.max(e.r, 1e-3);
    return u < 1 ? e.deep * (1 - u * u) + (u < 0.6 ? 0.5 * (e.heave ?? 0) : 0) : 0;
  },
};
// Whether a guard's held ground comes within a shape's reach: a round shape is a disc about its
// middle as wide as its bounds, a scour a band about its line.
function reaches(edit, rect, g) {
  if (edit.a && edit.b) return between(g.a, g.b, edit.a, edit.b) < g.r + PAD + (rect[2] - rect[0] - Math.abs(edit.b[0] - edit.a[0])) / 2;
  return toSegment(edit.at, g.a, g.b) < g.r + PAD + (rect[2] - rect[0]) / 2;
}
export function planShape(land, want, { guarded = [] } = {}) {
  if (!DEPTHS[want?.kind]) return refuse('Nowhere to strike');
  const edit = { ...want, top: 0, over: 0 };
  const rect = boundsOf(edit);
  if (!rect.every(Number.isFinite)) return refuse('Nowhere to strike');
  const span = Math.max(rect[2] - rect[0], rect[3] - rect[1]), step = Math.max(4, span / 34), pts = [];
  for (let z = rect[1]; z <= rect[3] + 1e-6; z += step) for (let x = rect[0]; x <= rect[2] + 1e-6; x += step) pts.push([x, z]);
  const ground = land.query(pts, 4, true);
  // A crack narrower than the gaps between these samples may pass anywhere near one, so what is
  // weighed at each is the most the shape does close by, not only what falls on the sample.
  const NEAR = [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5], [0.5, 0.5], [-0.5, 0.5], [0.5, -0.5], [-0.5, -0.5], [0.25, 0.25], [-0.25, 0.25], [0.25, -0.25], [-0.25, -0.25]];
  const cols = pts.findIndex((p) => p[1] !== pts[0][1]), rows = pts.length / cols;
  const changed = [];
  let top = -Infinity, share = 1, wet = 0, raised = 0, lowest = Infinity;
  pts.forEach(([x, z], k) => {
    let low = 0, high = 0;
    for (const [dx, dz] of NEAR) {
      const s = shiftOf(edit, x + dx * step, z + dz * step, 4)[0];
      low = Math.min(low, s);
      high = Math.max(high, s);
    }
    if (low > -0.25 && high < 0.25) return;
    // Where it digs at all, a shape with cracks in it is taken to dig as deep as it could there.
    if (low < -0.25 && DEEPEST[edit.kind]) low = Math.min(low, -DEEPEST[edit.kind](edit, x, z, step));
    const h = ground[k].h;
    changed.push([x, z]);
    top = Math.max(top, h + high);
    raised = Math.max(raised, high);
    lowest = Math.min(lowest, h);
    if (low >= -0.25) return;
    // The sea's line is kept everywhere under it, not only at these samples: the ground anywhere
    // about one is taken to lie as low as the lowest of its neighbours, and a little lower.
    const i = k % cols, j = (k - i) / cols;
    let floor = h;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = i + di, jj = j + dj;
      if (ii >= 0 && jj >= 0 && ii < cols && jj < rows) floor = Math.min(floor, ground[jj * cols + ii].h);
    }
    floor -= SHAPE.margin;
    if (floor < CRATER.dry + 0.5) { wet++; return; }
    share = Math.min(share, (floor - CRATER.dry) / -low);
  });
  if (!changed.length) return refuse('Nowhere to strike');
  if (!DEPTHS[edit.kind].length) {
    if (lowest < -SHAPE.shoal) return refuse('The sea is too deep here for fire to rise');
  } else if (wet > 0 || share < SHAPE.shallowest) return refuse('The sea would come in. Not yet');
  if (share < 1) for (const name of DEPTHS[edit.kind]) edit[name] *= share;
  edit.top = top + 20;
  // What it raises is ground laid on ground: weighed as one heap lying over the whole of it.
  const laid = raised > 0.5 ? [{ kind: 'heap', at: [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2], dir: [1, 0], long: (rect[2] - rect[0]) / 2, wide: (rect[3] - rect[1]) / 2, high: raised, top: edit.top }] : [];
  const guards = nearby([edit], guarded);
  // Held ground is never under any part of it. The samples above are tens of metres apart and
  // a crack is narrower than that, so a guard is not asked sample by sample: a place held on
  // the ground whose round reaches the shape's own reach at all refuses the cast. (What hangs
  // in the air, a ring, is asked by height below, with the ground the shape raises.)
  const near = guards.find((g) => g.above == null && reaches(edit, rect, g));
  if (near) return refuse(near.say || 'Something stands in the way', near);
  const hit = guards.length ? harmed(land, guards, changed, laid) : null;
  if (hit) return refuse(hit.say || 'Something stands in the way', hit);
  const about = [], wide = span > 1800 ? 96 : 64;
  for (let z = rect[1] - ABOUT; z <= rect[3] + ABOUT; z += wide) for (let x = rect[0] - ABOUT; x <= rect[2] + ABOUT; x += wide) about.push([x, z]);
  edit.over = Math.max(land.query(about, 8, true).reduce((most, p) => Math.max(most, p.h), -Infinity) + 30, edit.top);
  return { ok: true, edit, changed, share };
}
