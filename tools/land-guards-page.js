// The page's side of tools/land-guards.mjs. What a cast would harm is measured on the ground at
// the landmarks' own shapes, from their own modules, never from the guards (src/world/guarded.js):
// the journey's path, the ford, the grove and the carving; each wonder's built mesh, and its
// rings; the Sleeper's body, figures, calling place and footfalls; each sea site's stones and
// current as a separate survey finds them, and the blue holes. Then it is set against what the
// planner refuses: asked as the game asks it, and with each kind's guards alone.
import { planCleave, cleftGround, heapRise } from '../src/world/cleave.js';
import { edits, boundsOf, union, touches } from '../src/world/edits.js';
import { nearbySeaSites, seaStoneSpines } from '../src/world/sea-sites.js';
import { blueHoleCell, nearbyBlueHole } from '../src/world/blue-holes.js';
import { JOURNEY } from '../src/world/places.js';
import { CUT } from '../src/world/carving.js';
import { FORD_STONES } from '../src/shaders/ford.js';
import { GROVE_STONE, GROVE_TREES, GROVE_PATH } from '../src/shaders/grove.js';
import { BUILDERS } from '../src/render/landmark-meshes.js';
import { loadHomeArch } from '../src/render/home-arch.js';
import { createRng } from '../src/core/rng.js';

const F = window.__fernweh, D = F.debug, land = D.land;
const seed = Number(new URLSearchParams(location.search).get('seed') ?? 42) >>> 0;
const spawn = D.wonders.spawn;
// What is harmed, and whose guards hold it: a wonder's rings are held with the wonder.
const KINDS = ['journey', 'wonder', 'ring', 'sleeper', 'sea'];
const GUARD_OF = { journey: 'journey', wonder: 'wonder', ring: 'wonder', sleeper: 'sleeper', sea: 'sea' };
const HARM = 0.1;               // metres the ground may move under a landmark before it is harmed
const round = (v, k = 1) => Math.round(v * k) / k;
const said = (l) => ({ from: l.from.map((v) => round(v)), to: l.to.map((v) => round(v)), half: round(l.half, 10) });
const toSegment = (p, a, b) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
};
let rand = createRng(1);

// ---------------------------------------------------------------- the landmarks' own ground

// Points on a grid of `step` metres within r of (x, z).
function disc(out, x, z, r, step, what, extra = {}) {
  const had = out.length;
  for (let dz = -r; dz <= r; dz += step) for (let dx = -r; dx <= r; dx += step) if (dx * dx + dz * dz <= r * r) out.push({ x: x + dx, z: z + dz, what, ...extra });
  if (out.length === had) out.push({ x, z, what, ...extra });
}
// Points within r of the segment a-b.
function band(out, a, b, r, step, what) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / (len || 1), uz = (b[1] - a[1]) / (len || 1);
  for (let s = 0; s <= len; s += step) for (let d = -r; d <= r; d += step) out.push({ x: a[0] + ux * s - uz * d, z: a[1] + uz * s + ux * d, what });
}

const fixed = { journey: [], sleeper: [], ring: [] };
function surveyFixed() {
  if (seed === 42) {
    const legs = [[spawn.x, spawn.z], ...JOURNEY];
    for (let i = 1; i < legs.length; i++) band(fixed.journey, legs[i - 1], legs[i], 12, 4, `path leg ${i}`);
    disc(fixed.journey, CUT.x, CUT.z, CUT.R, 4, 'carving');
    // The ford's sill, out to its farthest stones, and the stones.
    const A = [1606, 5890], B = [1786, 5873];
    band(fixed.journey, A, B, 62, 6, 'ford');
    for (const s of FORD_STONES) disc(fixed.journey, s.x, s.z, Math.max(s.size, 2), 2, 'ford stone');
    disc(fixed.journey, GROVE_STONE[0], GROVE_STONE[1], 8, 2, 'grove stone');
    for (const [east, south] of GROVE_TREES) disc(fixed.journey, GROVE_STONE[0] + east, GROVE_STONE[1] + south, 6, 3, 'grove tree');
    for (let i = 1; i < GROVE_PATH.length; i++) band(fixed.journey, GROVE_PATH[i - 1], GROVE_PATH[i], 4, 2, 'grove path');
  }
  const s = D.sleeper;
  if (s?.enabled) {
    for (const c of s.footprint.capsules) band(fixed.sleeper, c.a, c.b, c.r, 6, 'body');
    disc(fixed.sleeper, s.survey.call[0], s.survey.call[1], 20, 4, 'calling place');
    for (const c of s.clues) disc(fixed.sleeper, c.x, c.z, c.r, 6, c.id);
    const foot = s.skeleton().radii.foot;
    s.survey.plants.forEach((p, leg) => { for (let k = 0; k < p.length; k += 3) disc(fixed.sleeper, p[k], p[k + 2], foot, 4, `foot ${leg}.${k / 3}`); });
  }
}
// A ring is harmed when the ground comes up into the 19 m a pass is counted in (src/world/wonders.js).
// Asked once the lines are all planned, for the planner lays wonders, and their rings, as it goes.
function surveyRings() {
  fixed.ring.length = 0;
  for (const g of D.wonders.gates) disc(fixed.ring, g.pos[0], g.pos[2], 19, 4, g.id, { ceil: g.pos[1] - 19 });
}

// Each wonder's mesh as the game builds it, laid where it stands. Where it comes within 15 m of
// the ground, any change of the ground harms it; above that, ground raised into it does.
let coastal = null;
const built = new Map();
function wonderGround(w) {
  if (built.has(w.id)) return built.get(w.id);
  const shape = (w.id === 'home-arch' && coastal) || BUILDERS[w.kind](createRng(w.seed), w.biome);
  const p = shape.geo.position, c = Math.cos(w.yaw), s = Math.sin(w.yaw), step = w.kind === 'isles' ? 8 : 4, low = new Map();
  for (let i = 0; i < p.length; i += 3) {
    const x = w.pos[0] + p[i] * c + p[i + 2] * s, z = w.pos[2] - p[i] * s + p[i + 2] * c, y = w.pos[1] + p[i + 1];
    const key = `${Math.round(x / step)},${Math.round(z / step)}`;
    if (!(low.get(key) <= y)) low.set(key, y);
  }
  const pts = [...low].map(([key, y]) => { const [i, j] = key.split(',').map(Number); return { x: i * step, z: j * step, y }; });
  const g = land.query(pts.map((q) => [q.x, q.z]), 2);
  const out = pts.map((q, k) => (q.y < g[k].h + 15 ? { x: q.x, z: q.z, what: w.id } : { x: q.x, z: q.z, ceil: q.y - 2, what: w.id }));
  const reach = Math.max(...pts.map((q) => Math.hypot(q.x - w.pos[0], q.z - w.pos[2])));
  built.set(w.id, { out, reach });
  return built.get(w.id);
}

// The sea's sites as a survey of its own finds them: its own record, and the land's heights asked
// exactly (the game's own reading of them depends on where the camera is). Laid as the game lays
// them; `live` lays them on the bed as it stands instead, as they were laid before.
function seaLand(live = false) {
  const probe = Object.create(land);
  probe.heightAt = (x, z) => land.query([[x, z]], 2, true)[0].h;
  probe.infoAt = (x, z) => land.query([[x, z]], 2, true)[0];
  if (live) probe.readBedPatch = (x, z) => land.readBedPatch(x, z, false);
  return probe;
}
const seaSeen = new Map();
let seaProbe = null;
function stones(site) {
  const out = [], c = Math.cos(site.yaw), s = Math.sin(site.yaw), k = site.scale;
  for (const spine of site.footing ?? seaStoneSpines[site.kind]) {
    for (const [x, , z, r] of spine) disc(out, site.x + (x * c - z * s) * k, site.z + (x * s + z * c) * k, Math.max(r * k, 1.5), 2, site.id);
  }
  // A vent's current, as wide as the site's record keeps it clear (src/world/vent-current.js).
  const q = site.current?.knots;
  if (q) for (let i = 3; i < q.length; i += 3) band(out, [q[i - 3], q[i - 1]], [q[i], q[i + 2]], 13, 4, `${site.id} current`);
  return out;
}
function seaGround(rect) {
  seaProbe ??= seaLand();
  for (let z = rect[1] - 300; z <= rect[3] + 300 + 855; z += 855) {
    for (let x = rect[0] - 300; x <= rect[2] + 300 + 855; x += 855) {
      for (const site of nearbySeaSites(seed, x, z, seaProbe)) if (!seaSeen.has(site.id)) seaSeen.set(site.id, { site, out: stones(site) });
    }
  }
  for (let b = Math.floor((rect[1] - 80) / 510); b <= Math.floor((rect[3] + 80) / 510); b++) {
    for (let a = Math.floor((rect[0] - 80) / 510); a <= Math.floor((rect[2] + 80) / 510); a++) {
      const hole = blueHoleCell(seed, a, b), well = nearbyBlueHole(seed, hole.x, hole.z, seaProbe);
      if (well && !seaSeen.has(well.id)) { const out = []; disc(out, well.x, well.z, well.radius * 1.13, 4, well.id); seaSeen.set(well.id, { site: well, out }); }
    }
  }
}

// ---------------------------------------------------------------- what one cast would harm

// The ground with these edits in the land alone, for one question: nothing else is told.
function withEdits(list, fn) {
  const kept = edits.casts;
  edits.set(list);
  try { return fn(); } finally { edits.casts = kept; edits.pack(); }
}
const editsOf = (plan) => [...(plan.now || [plan.cleft]), ...(plan.later || (plan.heaps || (plan.heap ? [plan.heap] : [])))];
const reachOf = (plan) => union(editsOf(plan).map(boundsOf));
// Each kind it harms: how many points, by how much at worst, of what, and where (on an 8 m grid).
function harmOf(plan) {
  const rect = reachOf(plan), inside = (q) => q.x >= rect[0] && q.x <= rect[2] && q.z >= rect[1] && q.z <= rect[3];
  const ask = [];
  for (const kind of ['journey', 'sleeper', 'ring']) for (const q of fixed[kind]) if (inside(q)) ask.push([kind, q]);
  for (const w of D.wonders.list) {
    if (w.kind === 'whale' || Math.hypot(w.pos[0] - (rect[0] + rect[2]) / 2, w.pos[2] - (rect[1] + rect[3]) / 2) > 900 + Math.hypot(rect[2] - rect[0], rect[3] - rect[1]) / 2) continue;
    for (const q of wonderGround(w).out) if (inside(q)) ask.push(['wonder', q]);
  }
  seaGround(rect);
  for (const { out } of seaSeen.values()) for (const q of out) if (inside(q)) ask.push(['sea', q]);
  if (!ask.length) return {};
  const pts = ask.map(([, q]) => [q.x, q.z]);
  const was = land.query(pts, 2), is = withEdits(editsOf(plan), () => land.query(pts, 2, true));
  const harm = {};
  ask.forEach(([kind, q], k) => {
    const moved = is[k].h - was[k].h;
    if (q.ceil != null ? is[k].h > q.ceil && moved > HARM : Math.abs(moved) > HARM) {
      const h = (harm[kind] ??= { points: 0, worst: 0, what: new Set(), at: new Map() });
      h.points++;
      h.worst = Math.max(h.worst, Math.abs(moved));
      h.what.add(q.what);
      h.at.set(`${Math.round(q.x / 8)},${Math.round(q.z / 8)}`, [q.x, q.z]);
    }
  });
  for (const h of Object.values(harm)) { h.worst = round(h.worst, 100); h.what = [...h.what].slice(0, 4); h.at = [...h.at.values()]; }
  return harm;
}

// ---------------------------------------------------------------- lines

function lineNear(x, z, spread, long = 1350) {
  const a = rand() * 2 * Math.PI, r = Math.sqrt(rand()) * spread, th = rand() * Math.PI;
  const len = 150 + rand() * long, half = 8 + rand() * 22, c = [x + Math.cos(a) * r, z + Math.sin(a) * r], d = [Math.cos(th), Math.sin(th)];
  return { from: [c[0] - d[0] * len / 2, c[1] - d[1] * len / 2], to: [c[0] + d[0] * len / 2, c[1] + d[1] * len / 2], half };
}
const free = (l) => planCleave(land, l.from, l.to, { half: l.half, guarded: [] });
const held = (l, guarded) => planCleave(land, l.from, l.to, guarded ? { half: l.half, guarded } : { half: l.half });

// The rings that hang lowest over the land as made, which a heap could reach: the wonders about the
// waking place laid first, three cells each way, with their rings.
let lowRings = [];
function findLowRings() {
  for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) D.wonders.explore(spawn.x + i * 6200, spawn.z + j * 6200);
  const gates = D.wonders.gates, ground = gates.length ? land.query(gates.map((g) => [g.pos[0], g.pos[2]]), 4) : [];
  lowRings = gates.filter((g, k) => g.pos[1] - 19 - ground[k].h < 80);
}
// A line laid to bring its rock down under a ring: planned, then moved so that its heap's middle
// comes under the ring, up to three times. The rock lies beyond the lower end, along the line
// (src/world/cleave.js).
function aimRing() {
  const pool = lowRings.length ? lowRings : D.wonders.gates;
  const g = pool[Math.floor(rand() * pool.length)];
  if (!g) return null;
  const th = rand() * 2 * Math.PI, d = [Math.cos(th), Math.sin(th)], len = 300 + rand() * 1200, half = 12 + rand() * 18;
  const to = [g.pos[0] - d[0] * 150, g.pos[2] - d[1] * 150];
  let l = { from: [to[0] - d[0] * len, to[1] - d[1] * len], to, half }, plan = free(l);
  for (let k = 0; k < 3 && plan.ok; k++) {
    const dx = g.pos[0] - plan.heap.at[0], dz = g.pos[2] - plan.heap.at[1];
    if (Math.hypot(dx, dz) < 10) break;
    l = { from: [l.from[0] + dx, l.from[1] + dz], to: [l.to[0] + dx, l.to[1] + dz], half };
    plan = free(l);
  }
  return { l, plan };
}
// A line laid to bring its rock down beside a ring rather than under it, on a bearing half way
// between two of the eight points round its edge that its guard asks (src/world/cleave.js): the
// heap's middle 26 to 60 m from the ring, the line along that bearing so that the heap points at
// it. Planned, then moved there, up to four times; given up unless it comes within 4 m.
function aimRingSide(rng) {
  const pool = lowRings.length ? lowRings : D.wonders.gates;
  const g = pool[Math.floor(rng() * pool.length)];
  if (!g) return null;
  const b = (2 * Math.floor(rng() * 8) + 1) * Math.PI / 8, off = 26 + rng() * 34, way = rng() < 0.5 ? 1 : -1;
  const want = [g.pos[0] + Math.cos(b) * off, g.pos[2] + Math.sin(b) * off], d = [way * Math.cos(b), way * Math.sin(b)];
  const len = 200 + rng() * 900, half = 8 + rng() * 12, to = [want[0] - d[0] * 150, want[1] - d[1] * 150];
  let l = { from: [to[0] - d[0] * len, to[1] - d[1] * len], to, half }, plan = free(l);
  for (let k = 0; plan.ok; k++) {
    const dx = want[0] - plan.heap.at[0], dz = want[1] - plan.heap.at[1];
    if (Math.hypot(dx, dz) < 4) return { l, plan };
    if (k === 4) break;
    l = { from: [l.from[0] + dx, l.from[1] + dz], to: [l.to[0] + dx, l.to[1] + dz], half };
    plan = free(l);
  }
  return { l, plan: { ok: false } };
}

// Where lines are aimed for each kind: somewhere a cast could reach it.
function aims(kind) {
  if (kind === 'journey') {
    const legs = [[spawn.x, spawn.z], ...JOURNEY], i = 1 + Math.floor(rand() * (legs.length - 1)), t = rand();
    return [legs[i - 1][0] + (legs[i][0] - legs[i - 1][0]) * t, legs[i - 1][1] + (legs[i][1] - legs[i - 1][1]) * t, 900];
  }
  if (kind === 'wonder') {
    const near = D.wonders.list.filter((w) => w.kind !== 'whale' && Math.hypot(w.pos[0] - spawn.x, w.pos[2] - spawn.z) < 9000);
    const w = near[Math.floor(rand() * near.length)];
    return w ? [w.pos[0], w.pos[2], (w.kind === 'isles' ? 450 : 280) + 700] : [spawn.x, spawn.z, 6000];
  }
  if (kind === 'sleeper') {
    const s = D.sleeper, pick = rand();
    if (pick < 0.3) return [s.place.x, s.place.z, 900];
    if (pick < 0.5) { const c = s.clues[Math.floor(rand() * s.clues.length)]; return [c.x, c.z, 700]; }
    const p = s.survey.plants[Math.floor(rand() * 4)], k = Math.floor(rand() * (p.length / 3)) * 3;
    return [p[k], p[k + 2], 700];
  }
  // The sea: ground on the shore with water deeper than 13 m within a kilometre and a half.
  for (let tries = 0; tries < 400; tries++) {
    const a = rand() * 2 * Math.PI, r = 300 + rand() * 6000, x = spawn.x + Math.cos(a) * r, z = spawn.z + Math.sin(a) * r;
    const ring = [[x, z]];
    for (let k = 0; k < 8; k++) for (const d of [500, 1000, 1500]) ring.push([x + Math.cos(k * Math.PI / 4) * d, z + Math.sin(k * Math.PI / 4) * d]);
    const h = land.query(ring, 8);
    if (h[0].h > 8 && h.slice(1).some((p) => p.h < -13)) return [x, z, 600];
  }
  return [spawn.x, spawn.z, 4000];
}

// ---------------------------------------------------------------- the judge

const kept = [];        // every line the planner would take with nothing guarded
const keep = (aimed, line, plan, guarded) => kept.push({ aimed, line, plan, guarded: guarded.ok ? null : { why: guarded.why, guard: guarded.guard || null } });
function take(kind, n, tries = 600) {
  let got = 0, asked = 0;
  while (got < n && asked < tries) {
    asked++;
    const aimed = kind === 'ring' ? aimRing() : null;
    if (kind === 'ring' && !aimed) break;
    const l = aimed ? aimed.l : lineNear(...aims(kind)), plan = aimed ? aimed.plan : free(l);
    if (!plan.ok) continue;
    keep(kind, l, plan, held(l));
    got++;
  }
  return { kind, got, asked };
}
// The lines aimed beside the rings, kept apart from the rest and drawn from a draw of their own,
// so that the lines aimed at each kind are the same with them or without.
const side = [];
let drawn = 1;
function takeSide(n, tries) {
  const rng = createRng(drawn * 7919 + 4099);
  let asked = 0;
  while (side.length < n && asked < tries) {
    asked++;
    const aimed = aimRingSide(rng);
    if (!aimed) break;
    if (!aimed.plan.ok) continue;
    const guarded = held(aimed.l);
    side.push({ aimed: 'ring side', line: aimed.l, plan: aimed.plan, guarded: guarded.ok ? null : { why: guarded.why, guard: guarded.guard || null } });
  }
  return { got: side.length, asked };
}

// The lines the planner takes with nothing guarded near the waking place, as tools/land-bars.mjs
// draws them, and what each kind of guard alone refuses of them.
function share(n) {
  const out = { lines: 0, any: 0, by: { journey: 0, wonder: 0, sleeper: 0, sea: 0 }, ms: { on: [], off: [] }, first: null };
  let tries = 0;
  while (out.lines < n && tries++ < 3000) {
    const a = rand() * 2 * Math.PI, r = 250 + rand() * 3800, th = rand() * Math.PI, len = 200 + rand() * 700, half = 8 + rand() * 22;
    const c = [spawn.x + Math.cos(a) * r, spawn.z + Math.sin(a) * r], d = [Math.cos(th), Math.sin(th)];
    const l = { from: [c[0] - d[0] * len / 2, c[1] - d[1] * len / 2], to: [c[0] + d[0] * len / 2, c[1] + d[1] * len / 2], half };
    // Timed both ways, the arms alternating line by line. The first plan the guards are asked of
    // is given apart.
    const order = tries % 2 ? ['off', 'on'] : ['on', 'off'];
    let open = null, shut = null;
    const ms = {};
    for (const arm of order) {
      const t0 = performance.now(), plan = arm === 'on' ? held(l) : free(l);
      ms[arm] = performance.now() - t0;
      if (arm === 'on') shut = plan; else open = plan;
    }
    if (!open.ok) continue;
    if (out.first === null) out.first = { on: round(ms.on, 10), off: round(ms.off, 10) };
    else for (const arm of ['on', 'off']) out.ms[arm].push(ms[arm]);
    out.lines++;
    if (!shut.ok) out.any++;
    for (const kind of Object.keys(out.by)) if (!held(l, (rect) => edits.guarded(rect).filter((g) => g.kind === kind)).ok) out.by[kind]++;
    keep('share', l, open, shut);
  }
  const stat = (v) => { const s = [...v].sort((a, b) => a - b); return { median: round(s[s.length >> 1], 10), p95: round(s[Math.floor(s.length * 0.95)], 10) }; };
  out.ms = { on: stat(out.ms.on), off: stat(out.ms.off) };
  return out;
}

// Far from the waking place, where no wonder is laid yet: n lines are planned in each of three
// places, then the country about them is surveyed widely. No wonder may turn up within reach of a
// line the planner took without knowing of it.
function farWonders(n) {
  // Beyond the cells findLowRings lays, three about the waking place each way, and the 5.5 km a
  // wonder can reach from its cell.
  const out = [], first = [];
  for (const [dx, dz] of [[40000, 8000], [-38000, 22000], [10000, -42000]]) {
    const x = spawn.x + dx, z = spawn.z + dz;
    for (let got = 0, tries = 0; got < n && tries < 60 * n; tries++) {
      const l = lineNear(x, z, 4000), plan = free(l);
      if (!plan.ok) continue;
      // What the planner knew of is what it had laid by the time it answered. The first plan in
      // each place is timed: it lays the wonders and the sea's record about it.
      const t0 = performance.now(), guarded = held(l), knew = new Set(D.wonders.list.map((w) => w.id));
      if (!got) first.push(round(performance.now() - t0));
      out.push({ line: l, plan, knew });
      keep('far', l, plan, guarded);
      got++;
    }
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) for (let t = 0; t < 2; t++) D.wonders.explore(x + i * 6200, z + j * 6200);
  }
  const unknown = [];
  for (const f of out) {
    const rect = reachOf(f.plan);
    for (const w of D.wonders.list) {
      if (f.knew.has(w.id) || w.kind === 'whale') continue;
      const r = { arch: 275, tree: 220, spire: 105, isles: 435 }[w.kind];
      if (touches([w.pos[0] - r, w.pos[2] - r, w.pos[0] + r, w.pos[2] + r], rect)) unknown.push({ wonder: w.id, line: f.line });
    }
  }
  return { lines: out.length, unknown, first };
}

// Casts made for real: the stores brought up to date and the sea's sites laid again, as the game
// lays them and on the bed as it stands, as a reload would. A site laid somewhere else, or gone,
// is harmed; one that appears where none was laid is not.
const digest = (list) => (list ? round([...list].flat(2).reduce((a, v, i) => a + v * ((i % 7) + 1), 0), 10) : 'none');
const sitesAbout = (rect, probe) => {
  const out = new Map();
  for (let z = rect[1] - 600; z <= rect[3] + 600 + 855; z += 855) for (let x = rect[0] - 600; x <= rect[2] + 600 + 855; x += 855) {
    for (const s of nearbySeaSites(seed, x, z, probe)) out.set(s.id, [s.kind, round(s.x, 100), round(s.z, 100), round(s.floor, 100), round(s.scale, 1000), round(s.yaw, 1000), digest(s.footing), digest(s.current?.knots)].join(' '));
  }
  return out;
};
const drain = () => { for (let i = 0; i < 400 && !edits.settled; i++) edits.run(true); };
const differ = (before, after) => {
  const ids = [...new Set([...before.keys(), ...after.keys()])].filter((id) => before.get(id) !== after.get(id));
  const say = (id) => ({ id, was: before.get(id) || null, now: after.get(id) || null });
  return { moved: ids.filter((id) => before.has(id) && after.has(id)).map(say), gone: ids.filter((id) => !after.has(id)).map(say), appeared: ids.filter((id) => !before.has(id)).map(say) };
};
function castAndCompare(k) {
  const rect = reachOf(k.plan), before = sitesAbout(rect, seaLand());
  const cast = edits.cast(k.plan.now || [k.plan.cleft], k.plan.later || [k.plan.heap]);
  drain();
  edits.settle(cast.id);
  drain();
  const made = sitesAbout(rect, seaLand()), live = sitesAbout(rect, seaLand(true));
  edits.undo();
  drain();
  return { sites: before.size, gap: round(k.gap), made: differ(before, made), live: differ(before, live) };
}
// What a cast changes, from its own plan, as points with half their spacing: the cleft's 8 m
// columns that lose more than HARM at their middle (cleftGround is the sum land() makes), and the
// ground the heap raises by more than HARM, on a 4 m grid.
function changedOf(k) {
  if (k.changed) return k.changed;
  const { plan, line: l } = k, g = plan.ground, out = [];
  const len = Math.hypot(l.to[0] - l.from[0], l.to[1] - l.from[1]), ux = (l.to[0] - l.from[0]) / len, uz = (l.to[1] - l.from[1]) / len;
  for (let i = 0; i < g.ns; i++) {
    for (let j = 0; j < g.nd; j++) {
      const s = g.s0 + i * g.cell, d = g.d0 + j * g.cell, x = l.from[0] + ux * s - uz * d, z = l.from[1] + uz * s + ux * d, h = g.h[i * g.nd + j];
      if (h - cleftGround(plan.cleft, x, z, h) > HARM) out.push(x, z, g.cell / 2);
    }
  }
  for (const e of plan.heaps || (plan.heap ? [plan.heap] : [])) {
    for (let u = -e.long; u <= e.long; u += 4) {
      for (let v = -e.wide; v <= e.wide; v += 4) {
        const x = e.at[0] + u * e.dir[0] - v * e.dir[1], z = e.at[1] + u * e.dir[1] + v * e.dir[0];
        if (heapRise(e, x, z) > HARM) out.push(x, z, 2);
      }
    }
  }
  return (k.changed = out);
}
// A site's stones as discs [x, z, r] and its current as capsules [x, z, r, bx, bz], as stones()
// lays them; a blue hole as its collar.
function shapesOf(entry) {
  if (entry.shapes) return entry.shapes;
  const site = entry.site, out = [];
  if (site.kind === 'blueHole') out.push([site.x, site.z, site.radius * 1.13]);
  else {
    const c = Math.cos(site.yaw), s = Math.sin(site.yaw), k = site.scale;
    for (const spine of site.footing ?? seaStoneSpines[site.kind]) for (const [x, , z, r] of spine) out.push([site.x + (x * c - z * s) * k, site.z + (x * s + z * c) * k, Math.max(r * k, 1.5)]);
    const q = site.current?.knots;
    if (q) for (let i = 3; i < q.length; i += 3) out.push([q[i - 3], q[i - 1], 13, q[i], q[i + 2]]);
  }
  return (entry.shapes = out);
}
// How near a cast's changed ground comes to a site's stones, a vent's current or a hole's collar.
function stoneGap(k) {
  const pts = changedOf(k), rect = reachOf(k.plan);
  let best = Infinity;
  for (const entry of seaSeen.values()) {
    for (const sh of shapesOf(entry)) {
      const capsule = sh.length === 5, cx = capsule ? (sh[0] + sh[3]) / 2 : sh[0], cz = capsule ? (sh[1] + sh[4]) / 2 : sh[1];
      const R = sh[2] + (capsule ? Math.hypot(sh[3] - sh[0], sh[4] - sh[1]) / 2 : 0);
      if (cx + R < rect[0] - 300 || cx - R > rect[2] + 300 || cz + R < rect[1] - 300 || cz - R > rect[3] + 300) continue;
      for (let i = 0; i < pts.length; i += 3) {
        const dx = pts[i] - cx, dz = pts[i + 1] - cz;
        if (Math.sqrt(dx * dx + dz * dz) - R - pts[i + 2] >= best) continue;
        const d = (capsule ? toSegment([pts[i], pts[i + 1]], [sh[0], sh[1]], [sh[3], sh[4]]) : Math.hypot(pts[i] - sh[0], pts[i + 1] - sh[1])) - sh[2] - pts[i + 2];
        if (d < best) best = d;
      }
    }
  }
  return Math.max(0, best);
}
// Lines the game's planner takes whose changed ground comes nearest the sea's stones.
function seaAgain(n) {
  const near = kept.filter((k) => !k.guarded && k.plan.heap);
  for (const k of near) k.gap = stoneGap(k);
  return near.sort((a, b) => a.gap - b.gap).slice(0, n).map(castAndCompare);
}
// Its control: lines refused for the sea's sake, cast anyway. Laid on the bed as it stands, some
// site must move, or the judge sees nothing; laid as the game lays them, none may.
function seaControl(n) {
  const near = kept.filter((k) => k.guarded?.guard?.kind === 'sea' && k.plan.heap);
  for (const k of near) k.gap = stoneGap(k);
  return near.sort((a, b) => a.gap - b.gap).slice(0, n).map(castAndCompare);
}

window.__guards = {
  async begin(salt = 1) {
    rand = createRng(salt * 7919 + 13);
    drawn = salt;
    edits.set([]);
    if (seed === 42) coastal = await loadHomeArch().catch(() => null);
    surveyFixed();
    findLowRings();
    // The first ask in the page, for a cast's worth of ground by the waking place, has nothing kept
    // yet; then the country about it, six kilometres each way.
    let t0 = performance.now();
    edits.guarded([spawn.x - 700, spawn.z - 700, spawn.x + 700, spawn.z + 700]);
    const cold = round(performance.now() - t0, 10), by = {};
    t0 = performance.now();
    for (const g of edits.guarded([spawn.x - 6000, spawn.z - 6000, spawn.x + 6000, spawn.z + 6000])) by[g.kind] = (by[g.kind] || 0) + 1;
    const wide = round(performance.now() - t0);
    return { seed, spawn: [round(spawn.x), round(spawn.z)], protectors: [...edits.protectors.keys()], guards: by, cold, wide, coastal: !!coastal, gates: D.wonders.gates.length, low: lowRings.length, sleeper: !!D.sleeper?.enabled, fixed: { journey: fixed.journey.length, sleeper: fixed.sleeper.length } };
  },
  take: (kind, n, tries) => take(kind, n, tries),
  takeSide: (n, tries) => takeSide(n, tries),
  share: (n) => share(n),
  farWonders: (n) => farWonders(n),
  seaAgain: (n) => seaAgain(n),
  seaControl: (n) => seaControl(n),
  // Every kept line's harm, measured once the plans are all taken.
  measure() {
    surveyRings();
    for (const k of [...kept, ...side]) k.harm = harmOf(k.plan);
    const reaches = {};
    for (const [id, b] of built) reaches[id] = [D.wonders.list.find((w) => w.id === id)?.kind, round(b.reach)];
    return { lines: kept.length, wonders: reaches, seaSites: seaSeen.size, rings: D.wonders.gates.length };
  },
  // Lines that harm something and that the planner takes anyway. With nothing asked, the planner
  // as the game asks it; with `only`, one kind's guards and no others, so that nothing is let off
  // because another kind refused the same line. With `own` too, the control: each line that harms
  // that kind asked with those of the guards that hold any ground it harms taken away.
  // Over each kind: how many lines harm it and how many of those are refused. Over the guards
  // asked: of the lines that spare everything they hold, how many are refused anyway. Asked as the
  // game asks, the same for the lines drawn about the waking place alone, as a traveller draws them.
  verdict({ only = null, own = null } = {}) {
    const base = only ? (rect) => edits.guarded(rect).filter((g) => g.kind === only) : null;
    const holds = only ? KINDS.filter((kind) => GUARD_OF[kind] === only) : KINDS;
    const rows = Object.fromEntries(KINDS.map((k) => [k, { harmful: 0, refused: 0, missed: [] }]));
    const near = { lines: 0, harmful: 0, refusedHarmful: 0, harmless: 0, refusedHarmless: 0, by: {} };
    let refusedHarmless = 0, refused = 0, harmless = 0, spared = 0, refusedSpared = 0;
    const why = {};
    for (const k of kept) {
      const kinds = Object.keys(k.harm || {});
      if (!kinds.length) harmless++;
      if (own && !kinds.includes(own)) continue;
      const at = own ? k.harm[own].at : null;
      const guarded = at ? (rect) => base(rect).filter((g) => !at.some((p) => toSegment(p, g.a, g.b) <= g.r)) : base;
      const shut = guarded ? (held(k.line, guarded).ok ? null : true) : k.guarded;
      if (shut) { refused++; if (!kinds.length) refusedHarmless++; }
      if (!holds.some((kind) => kinds.includes(kind))) { spared++; if (shut) refusedSpared++; }
      if (!only && k.guarded?.guard) why[k.guarded.guard.kind] = (why[k.guarded.guard.kind] || 0) + 1;
      if (!only && k.aimed === 'share') {
        near.lines++;
        if (!kinds.length) { near.harmless++; if (shut) near.refusedHarmless++; }
        else { near.harmful++; if (shut) near.refusedHarmful++; for (const kind of kinds) near.by[kind] = (near.by[kind] || 0) + 1; }
      }
      for (const kind of KINDS) {
        const row = rows[kind];
        if (!kinds.includes(kind)) continue;
        row.harmful++;
        if (shut) row.refused++;
        else if (row.missed.length < 5) row.missed.push({ aimed: k.aimed, line: said(k.line), harm: { ...k.harm[kind], at: undefined } });
      }
    }
    for (const row of Object.values(rows)) row.misses = row.harmful - row.refused;
    return { lines: kept.length, harmless, refused, refusedHarmless, spared, refusedSpared, refusedBy: why, near, rows };
  },
  // The lines aimed beside the rings, asked as the game asks and with the rings' guards alone. A
  // line that harms a ring with the heap's middle more than 25 m from it, while the ground it would
  // leave under the ring's middle stays below the height the guard holds there (src/world/guarded.js:
  // 6 m under the 19 m a pass is counted in, and 6 m wider), harms it from beside: a guard asking
  // only those two places would take it. Its control asks the eight points round the ring's edge
  // alone, as the guard asked them before.
  ringSide() {
    const gates = new Map(D.wonders.gates.map((g) => [g.id, g]));
    const rings = (rect) => edits.guarded(rect).filter((g) => g.above != null);
    const out = { lines: side.length, harmful: 0, refused: 0, alone: 0, edge: 0, edgeRefused: 0, taken: [], margins: [], into: [] };
    for (const k of side) {
      const harm = k.harm?.ring;
      if (!harm) continue;
      out.harmful++;
      if (k.guarded) out.refused++;
      const alone = !held(k.line, rings).ok;
      if (alone) out.alone++;
      else if (out.taken.length < 5) out.taken.push({ line: said(k.line), harm: { ...harm, at: undefined } });
      const e = k.plan.heap, beside = harm.what.map((id) => gates.get(id)).filter((g) => g && Math.hypot(e.at[0] - g.pos[0], e.at[1] - g.pos[2]) > 25);
      if (!beside.length) continue;
      const h = land.query(beside.map((g) => [g.pos[0], g.pos[2]]), 4, true);
      const g = beside.find((g, i) => h[i].h + heapRise(e, g.pos[0], g.pos[2]) <= g.pos[1] - 25);
      if (!g) continue;
      out.edge++;
      if (alone) out.edgeRefused++;
      // How near it came: the highest of the eight points round the edge over the height held, and
      // how far into the pass the ground would rise.
      const edge = Array.from({ length: 8 }, (_, i) => [g.pos[0] + 25 * Math.cos(i * Math.PI / 4), g.pos[2] + 25 * Math.sin(i * Math.PI / 4)]);
      const eh = land.query(edge, 4, true);
      out.margins.push(round(Math.max(...edge.map((p, i) => eh[i].h + heapRise(e, p[0], p[1]))) - (g.pos[1] - 25), 10));
      const pass = [];
      disc(pass, g.pos[0], g.pos[2], 19, 2, g.id);
      const at = pass.map((q) => [q.x, q.z]), was = land.query(at, 2), is = withEdits(editsOf(k.plan), () => land.query(at, 2, true));
      out.into.push(round(Math.max(...is.map((p, i) => (p.h - was[i].h > HARM ? p.h - (g.pos[1] - 19) : -Infinity))), 10));
    }
    return out;
  },
  // Every line the game's planner takes, at each ring its cast comes within reach of, asked on a
  // grid of 2 m whose points all lie between those the ring's guard asks (src/world/cleave.js asks
  // whole multiples of 4 m from the ring's middle; these lie at odd ones). No ground may rise into
  // the pass; how far below it the highest ground raised came is the guard's margin, measured.
  // The control asks the lines that harm a ring, whatever the planner made of them: the 4 m grid
  // they were found on (surveyRings) lies within this one, so this grid must see every one.
  ringFine(control = false) {
    const out = { taken: 0, raised: 0, into: [], nearest: -Infinity };
    for (const k of [...kept, ...side]) {
      if (control ? !k.harm?.ring : k.guarded) continue;
      out.taken++;
      const r = reachOf(k.plan);
      let top = -Infinity, hit = null;
      for (const g of D.wonders.gates) {
        const dx = Math.max(r[0] - g.pos[0], 0, g.pos[0] - r[2]), dz = Math.max(r[1] - g.pos[2], 0, g.pos[2] - r[3]);
        if (Math.hypot(dx, dz) > 19) continue;
        const pass = [];
        disc(pass, g.pos[0], g.pos[2], 19, 2, g.id);
        const at = pass.map((q) => [q.x, q.z]), was = land.query(at, 2), is = withEdits(editsOf(k.plan), () => land.query(at, 2, true));
        is.forEach((p, i) => {
          const over = p.h - (g.pos[1] - 19);
          if (p.h - was[i].h > HARM && over > top) { top = over; hit = { line: said(k.line), ring: g.id }; }
        });
      }
      if (top === -Infinity) continue;
      out.raised++;
      if (top > 0) out.into.push({ ...hit, by: round(top, 10) });
      out.nearest = Math.max(out.nearest, top);
    }
    out.nearest = round(out.nearest, 10);
    return out;
  },
};
