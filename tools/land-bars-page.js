// Rung 1's bars "nothing stale" and "kept", asked of the running game. Its tools hang on
// window.__bars; tools/land-edits-page.js must be in the page first (it reads the stores back
// and makes each one again whole). The node side is tools/land-bars.mjs.
import { edits, boundsOf, union } from '../src/world/edits.js';
import { planCleave } from '../src/world/cleave.js';

const S = window.__spike, { F, land, gl, habitat, plants } = S;
const SIZE = 1024, LEVELS = land.heightTargets.length;
const TOLERANCE = 0.05;      // metres: float error asking land() one point at a time is far under this; a stale texel far over
const breathe = () => new Promise((r) => setTimeout(r, 0));   // fences only signal between tasks
const px = new Uint8Array(4);
// A frame as live play draws it. The traveller is a bird on the wing when the page opens; `still`
// is where it is held, put back after every frame, so that no level of the land moves under a judge.
let still = null;
const frame = () => {
  F.frame();
  if (still) { const p = F.debug.flight.state.pos; p[0] = still[0]; p[1] = still[1]; p[2] = still[2]; }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
};
const quiet = () => edits.settled && !land.fine.pending && !land.wide.pending && !habitat.pending;
const drainAll = (limit) => drain(limit);
async function drain(limit = 240) {
  let frames = 0;
  do { await breathe(); frame(); frames++; } while (frames < limit && !quiet());
  return frames;
}
const round = (v, to = 1000) => Math.round(v * to) / to;
const rng = (a) => () => {
  a = (a + 0x6D2B79F5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const read = (fb, w, h) => {
  const out = new Float32Array(w * h * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, out);
  return out;
};
const where = () => { const p = F.debug.traveller.body().pos; return [p[0], p[2]]; };

// Every store against the same store made again whole: the names of those that differ anywhere.
const stale = (K, shade) => Object.entries(S.compare(K, shade)).filter(([, v]) => v.differ).map(([k, v]) => `${k}: ${v.differ} (worst ${v.worst})`);

// The stores that keep heights, each asked at its own sample points: the texels that hold the
// given points, against land() at the middle of each, with that store's own texel.
function direct(points) {
  const stores = [];
  for (let l = 0; l < LEVELS; l++) {
    stores.push({ name: `height ${l}`, data: read(land.heightTargets[l].fb, SIZE, SIZE), size: SIZE, origin: [land.clip[l * 4], land.clip[l * 4 + 1]], texel: 2 * 2 ** l });
  }
  for (const [name, p] of [['fine', land.fine], ['wide', land.wide]]) stores.push({ name, data: p.data, size: p.size, origin: p.origin, texel: p.texel });
  const out = {};
  for (const s of stores) {
    const middles = [], held = [];
    for (const [x, z] of points) {
      const i = Math.floor((x - s.origin[0]) / s.texel), j = Math.floor((z - s.origin[1]) / s.texel);
      if (i < 0 || j < 0 || i >= s.size || j >= s.size) continue;
      middles.push([s.origin[0] + (i + 0.5) * s.texel, s.origin[1] + (j + 0.5) * s.texel]);
      held.push(s.data[(j * s.size + i) * 4]);
    }
    const now = middles.length ? land.query(middles, s.texel, true) : [];
    let worst = 0, off = 0;
    now.forEach((q, k) => { const d = Math.abs(q.h - held[k]); worst = Math.max(worst, d); if (d > TOLERANCE) off++; });
    out[s.name] = { asked: middles.length, off, worst: round(worst) };
  }
  return out;
}
// Points in and around what a cast changed: half about its cleft, half about its heap.
function about(plan, n, rand) {
  const out = [];
  for (const [e, share] of [[plan.cleft, 0.5], [plan.heap, 0.5]]) {
    const r = boundsOf(e), pad = 60;
    for (let i = 0; i < n * share; i++) out.push([r[0] - pad + rand() * (r[2] - r[0] + 2 * pad), r[1] - pad + rand() * (r[3] - r[1] + 2 * pad)]);
  }
  return out;
}

// How far planted things sit from the ground: every plant now held, its own height against
// land() at its place. `changed` are the plants standing where a cast moved the ground by more
// than half a metre; `rects` the ones inside the rectangles the casts touched; `untouched` the rest.
function plantSpread(rects) {
  const all = [];
  for (const ring of plants.rings) {
    const stride = ring.grass ? 16 : 12;
    for (const t of ring.cache.values()) {
      if (!t.data) continue;
      for (const d of t.data) {
        if (!d) continue;
        for (let k = 0; k < d.length; k += stride) all.push([d[k], d[k + 1], d[k + 2]]);
      }
    }
  }
  const inRect = (p) => rects.some((r) => p[0] >= r[0] && p[0] <= r[2] && p[2] >= r[1] && p[2] <= r[3]);
  const near = all.filter(inRect), far = all.filter((p) => !inRect(p));
  const thin = (list, cap) => { const step = Math.max(1, Math.ceil(list.length / cap)); return list.filter((_, i) => i % step === 0); };
  const measure = (list) => {
    if (!list.length) return { plants: 0 };
    const xz = list.map((p) => [p[0], p[2]]), now = land.query(xz, 2, true), made = land.query(xz, 2, false);
    return list.map((p, i) => ({ off: Math.abs(p[1] - now[i].h), moved: Math.abs(now[i].h - made[i].h) > 0.5 }));
  };
  const stats = (offs, held) => {
    if (!offs.length) return { plants: held ?? 0, measured: 0 };
    const s = [...offs].sort((a, b) => a - b), at = (q) => round(s[Math.min(s.length - 1, Math.floor(q * s.length))], 100);
    return { plants: held ?? offs.length, measured: s.length, median: at(0.5), p95: at(0.95), p99: at(0.99), worst: round(s[s.length - 1], 100) };
  };
  const a = measure(thin(near, 12000)), b = measure(thin(far, 8000));
  const offs = (m, pick) => (Array.isArray(m) ? m.filter(pick).map((r) => r.off) : []);
  return {
    changed: stats(offs(a, (r) => r.moved)),
    rects: stats(offs(a, () => true), near.length),
    untouched: stats(offs(b, (r) => !r.moved), far.length),
  };
}

// --- ten casts on one seed ---

let rand = null, here = null, start = null, plans = [];

async function begin(salt = 1) {
  S.sun();
  edits.set([]);
  S.rebuild();
  still = [...F.debug.flight.state.pos];
  for (let i = 0; i < 12; i++) { await breathe(); frame(); }
  rand = rng(salt * 7919 + 13);
  here = where();
  start = [...here];
  plans = [];
  return { here: here.map(Math.round), form: F.debug.traveller.form, hours: round(F.debug.clock.hours) };
}

// A line the planner will take, somewhere within four kilometres; `near` asks for one that
// passes within reach of the fine probe about the traveller.
function line(near) {
  const why = {};
  const [hx, hz] = where();
  for (let tries = 1; tries <= 700; tries++) {
    const close = near && tries <= 250;
    const a = rand() * 2 * Math.PI, r = close ? rand() * 110 : 250 + rand() * 3800, th = rand() * Math.PI;
    const len = 200 + rand() * 700, half = 8 + rand() * 22;
    const c = [hx + Math.cos(a) * r, hz + Math.sin(a) * r], d = [Math.cos(th), Math.sin(th)];
    const plan = planCleave(land, [c[0] - d[0] * len / 2, c[1] - d[1] * len / 2], [c[0] + d[0] * len / 2, c[1] + d[1] * len / 2], { half, guarded: [] });
    if (plan.ok) return { plan, tries, close, half, why };
    why[plan.why] = (why[plan.why] || 0) + 1;
  }
  return { plan: null, tries: 700, why };
}
const facts = (plan, half) => ({
  long: Math.round(plan.length), wide: Math.round(half * 2), deep: Math.round(plan.deepest), rock: Math.round(plan.volume),
  heap: [plan.heap.long, plan.heap.wide, plan.heap.high].map(Math.round), slabs: plan.slabs.length,
});
const rectsOf = (list) => list.flatMap((p) => [boundsOf(p.cleft), boundsOf(p.heap)]);
async function planted(rect) {
  let frames = 0;
  for (; frames < 300 && S.plantsMissing(rect) > 0; frames++) { await breathe(); frame(); }
  return frames;
}

// The plants in a rectangle against the same ground planted once more: every patch there is
// forgotten and planted again, and compared bit for bit with what it held. A patch that was
// planted on the old ground differs. (Planting reads the land's levels, so a level that moved
// between the two plantings is said, and the comparison then proves nothing.)
async function replanted(rect, levels = JSON.stringify(land.centers)) {
  const held = new Map();
  const inside = (t) => !(t.x + t.size < rect[0] || t.z + t.size < rect[1] || t.x > rect[2] || t.z > rect[3]);
  plants.rings.forEach((ring, r) => {
    for (const t of ring.cache.values()) if (t.data && inside(t)) held.set(`${r}:${t.x}:${t.z}`, t.data.map((d) => d && d.slice()));
  });
  plants.evict(rect);
  const frames = await planted(rect);
  const out = { patches: 0, differ: 0, plants: 0, worst: 0, lost: 0, frames, moved: levels !== JSON.stringify(land.centers) };
  plants.rings.forEach((ring, r) => {
    const stride = ring.grass ? 16 : 12;
    for (const t of ring.cache.values()) {
      const was = held.get(`${r}:${t.x}:${t.z}`);
      if (!was) continue;
      if (!t.data) { out.lost++; continue; }
      out.patches++;
      let same = was.length === t.data.length;
      for (let k = 0; k < was.length; k++) {
        const a = was[k], b = t.data[k];
        if (!a || !b) { same = same && !a === !b; continue; }
        out.plants += a.length / stride;
        if (a.length !== b.length) {
          same = false;
          out.first ||= { ring: r, patch: [t.x, t.z, t.size], kind: k, plants: [a.length / stride, b.length / stride] };
          continue;
        }
        const ua = new Uint32Array(a.buffer, a.byteOffset, a.length), ub = new Uint32Array(b.buffer, b.byteOffset, b.length);
        for (let i = 0; i < a.length; i++) {
          if (ua[i] === ub[i]) continue;
          same = false;
          out.first ||= { ring: r, patch: [t.x, t.z, t.size], kind: k, plant: [a[i - i % stride], a[i - i % stride + 1], a[i - i % stride + 2]].map((v) => round(v, 100)), number: i % stride, was: a[i], is: b[i] };
          if (i % stride === 1) out.worst = Math.max(out.worst, Math.abs(a[i] - b[i]));
        }
      }
      if (!same) out.differ++;
    }
  });
  out.worst = round(out.worst, 100);
  return out;
}

// The control for that: rock laid on the patch of trees that holds the most, with the plants
// never told. They stand where the old ground was, under the new.
async function unplanted() {
  let best = null;
  for (const ring of plants.rings) {
    if (ring.grass || ring.clutter) continue;
    for (const t of ring.cache.values()) {
      if (!t.data) continue;
      const n = t.data.reduce((k, d) => k + (d ? d.length / 12 : 0), 0);
      if (!best || n > best.n) best = { n, at: [t.x + t.size / 2, t.z + t.size / 2] };
    }
  }
  if (!best || !best.n) return { refused: 'no trees are held' };
  const ground = land.query([best.at], 4, true)[0].h;
  const heap = { kind: 'heap', at: best.at, dir: [1, 0], long: 70, wide: 50, high: 30, top: ground + 60, over: ground + 600 };
  edits.cast([heap]);
  edits.queue = edits.queue.filter((s) => s.name !== 'plants');
  const frames = await drain();
  return { trees: best.n, at: best.at.map(Math.round), frames, again: await replanted(boundsOf(heap)) };
}

// One more cast, left to the land's own pace: frame by frame until nothing is queued, then
// every store against itself made whole, and against land() at its own sample points.
// `withhold` leaves out the steps whose names it matches: the control.
async function cut(n, withhold = null, near = n === 0 || n === 5) {
  const found = line(near);
  if (!found.plan) return { n, refused: found.why };
  const { plan } = found, levels = JSON.stringify(land.centers);
  const keep = () => { if (withhold) edits.queue = edits.queue.filter((s) => !withhold.test(s.name)); };
  const cast = edits.cast([plan.cleft], [plan.heap]);
  const steps = edits.queue.map((s) => s.name);
  keep();
  const f1 = await drain();
  const afterCast = stale(S.key(), false);
  edits.settle(cast.id);
  keep();
  const f2 = await drain();
  const afterSettle = stale(S.key(), false);
  const f3 = await planted(union(rectsOf([...plans, plan])));
  const again = await replanted(union(rectsOf([plan])), levels);
  if (!withhold) plans.push(plan);
  const at = where();
  return {
    n, tries: found.tries, close: found.close, ...facts(plan, found.half), steps: steps.length, frames: [f1, f2, f3],
    stale: { cast: afterCast, settle: afterSettle },
    direct: direct(about(plan, 2000, rand)),
    again,
    plants: plantSpread(rectsOf(withhold ? [...plans, plan] : plans)),
    strayed: Math.round(Math.hypot(at[0] - start[0], at[1] - start[1])),
  };
}

// The same casts once more with the sun held still and every step run at once, so the
// shadows can be judged too: each cast and each landing against the levels baked whole.
function pinned() {
  S.sun();
  edits.set([]);
  S.rebuild();
  const K = S.key(), out = [];
  for (const plan of plans) {
    const cast = edits.cast([plan.cleft], [plan.heap]);
    edits.run(true);
    const a = stale(K, true);
    edits.settle(cast.id);
    edits.run(true);
    out.push({ cast: a, settle: stale(K, true) });
  }
  return out;
}

function end() {
  edits.set([]);
  S.rebuild();
  return true;
}

// --- smooth: what a cast costs, frame by frame ---

const timed = () => {
  const t0 = performance.now();
  frame();
  return round(performance.now() - t0, 100);
};
// A change to the land run as the game runs it, a frame's share at a time: each frame's
// milliseconds and the steps it finished.
async function paced(change) {
  change();
  const frames = [];
  while (!edits.settled && frames.length < 240) {
    await breathe();
    const before = edits.queue.map((q) => q.name);
    const ms = timed();
    frames.push([ms, before.slice(0, before.length - edits.queue.length)]);
  }
  // And the frames after it, while the windows collision reads and the plants come back.
  const follow = [];
  for (let i = 0; i < 12; i++) { await breathe(); follow.push(timed()); }
  return { frames, follow };
}

// The cast of the spike's ridge and the landing of its heap, over and over, between runs of
// plain frames in the same page from the same place.
async function smooth(width = 40, reach = 420, trials = 8) {
  still = null;
  S.sun();
  edits.set([]);
  S.rebuild();
  const plan = S.planned(width, 0, [], reach);
  if (!plan.ok) return { refused: plan.why };
  F.teleport(S.vantage({ out: 500, up: 700 }));
  for (let i = 0; i < 30; i++) { await breathe(); frame(); }
  const out = { ...facts(plan, width / 2), budget: edits.budget, plain: [], cast: [], landing: [], undo: [] };
  for (let t = 0; t < trials; t++) {
    for (let i = 0; i < 8; i++) { await breathe(); out.plain.push(timed()); }
    let cast = null;
    out.cast.push(await paced(() => { cast = edits.cast([plan.cleft], [plan.heap]); }));
    for (let i = 0; i < 8; i++) { await breathe(); out.plain.push(timed()); }
    out.landing.push(await paced(() => edits.settle(cast.id)));
    for (let i = 0; i < 8; i++) { await breathe(); out.plain.push(timed()); }
    out.undo.push(await paced(() => edits.undo()));
    await planted(union(rectsOf([plan])));
  }
  return out;
}

// --- kept across a reload ---

// Where everything placed by hand or by rule stands, as the game holds it.
function placed() {
  const D = F.debug, r = (v) => round(v, 100), at = (p) => (Array.isArray(p) ? p.map(r) : [r(p.x), r(p.y ?? 0), r(p.z)]);
  return {
    spawn: at(D.wonders.spawn), departure: at(D.wonders.departure),
    wonders: D.wonders.list.map((w) => [w.id, ...at(w.pos), r(w.yaw)]),
    gates: D.wonders.gates.map((g) => [g.id, ...at(g.pos)]),
    sleeper: [...at(D.sleeper.place), r(D.sleeper.place.yaw)],
    walk: D.sleeper.survey.path.map((p) => (typeof p === 'number' ? r(p) : Object.values(p).filter((v) => typeof v === 'number').map(r))),
    clues: D.sleeper.clues.map((c) => [c.id, r(c.x), r(c.z)]),
    places: D.calls.places.map((p) => [p.id, r(p.x), r(p.z), r(p.ground), r(p.y)]),
  };
}
// A cast through the ground one of the game's placed things stands on: the nearest place
// that a line can be laid through with its ground taken away. Nothing is guarded here: the
// judge asks what the land keeps, not what it refuses (tools/land-guards.mjs).
function throughAPlace(taken = []) {
  const s = F.debug.wonders.spawn, [hx, hz] = Array.isArray(s) ? [s[0], s[2]] : [s.x, s.z];
  const places = [...F.debug.calls.places].sort((a, b) => Math.hypot(a.x - hx, a.z - hz) - Math.hypot(b.x - hx, b.z - hz));
  for (const p of places.slice(0, 80)) {
    if (p.ground < 12 || taken.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < 1500)) continue;
    for (let k = 0; k < 6; k++) {
      const th = k * Math.PI / 6, d = [Math.cos(th), Math.sin(th)];
      for (const len of [320, 600]) {
        const plan = planCleave(land, [p.x - d[0] * len / 2, p.z - d[1] * len / 2], [p.x + d[0] * len / 2, p.z + d[1] * len / 2], { half: 20, guarded: [] });
        if (!plan.ok) continue;
        const t = 0.5, floor = plan.cleft.fa + (plan.cleft.fb - plan.cleft.fa) * t;
        if (p.ground - floor > 8) return { plan, place: { id: p.id, kind: p.kind, x: round(p.x, 10), z: round(p.z, 10), ground: round(p.ground, 10), floor: round(floor, 10) } };
      }
    }
  }
  return null;
}
// Two casts for a reload to keep: the spike's ridge, and one under a placed thing.
// `withhold` leaves out the steps whose names it matches: a control.
async function castToKeep(withhold = null) {
  const drain = async () => { if (withhold) edits.queue = edits.queue.filter((s) => !withhold.test(s.name)); return drainAll(); };
  const first = S.planned(40);
  const a = edits.cast([first.cleft], [first.heap]);
  await drain();
  edits.settle(a.id);
  await drain();
  // Under the three placed things nearest the waking place that a line can be laid through, well
  // apart: the country a reload lays out again first.
  const unders = [];
  for (let k = 0; k < 3; k++) {
    const under = throughAPlace(unders.map((u) => u.place));
    if (!under) break;
    const b = edits.cast([under.plan.cleft], [under.plan.heap]);
    await drain();
    edits.settle(b.id);
    await drain();
    unders.push(under);
  }
  const rand2 = rng(4242), each = Math.round(1000 / Math.max(unders.length, 1));
  const points = [...about(first, 1000, rand2), ...(unders.length ? unders.flatMap((u) => about(u.plan, each, rand2)) : about(first, 1000, rand2))];
  return { points, place: unders[0]?.place ?? null, places: unders.map((u) => u.place), list: edits.list.map((e) => e.kind), kept: !!localStorage.getItem(edits.key), key: edits.key };
}
// The land as it is now at the given points, and whether every store agrees with it.
function landNow(points) {
  return {
    heights: land.query(points, 2, true).map((q) => q.h),
    list: edits.list.map((e) => e.kind),
    waiting: edits.casts.reduce((n, c) => n + c.pending.length, 0),
    stale: stale(S.key(), false),
    direct: direct(points),
  };
}
// Straight after the page has come up, before a frame has moved the sun: every store, the
// shadows among them, against itself made whole by the list the page came up with.
const atBoot = () => ({ list: edits.list.map((e) => e.kind), stale: stale(S.key(), true) });
const forget = () => { const key = edits.key; if (key) localStorage.removeItem(key); return key; };

window.__bars = { begin, cut, pinned, end, direct, plantSpread, placed, castToKeep, landNow, atBoot, forget, drain, smooth, unplanted, plans: () => plans };
