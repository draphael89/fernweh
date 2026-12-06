// The page's side of tools/land-edits.mjs. It is imported into the running game (booted with
// ?edits), where it shares the game's own list of edits, and hangs its tools on window.__spike.
import { edits, boundsOf as editBounds, union } from '../src/world/edits.js';
import { planCleave, heapVolume, slabAt, landsAt, CLEAVE } from '../src/world/cleave.js';

const F = window.__fernweh, land = F.debug.land, gl = land.gl, habitat = F.debug.living.habitat, plants = F.debug.plants;
const key = () => [...F.debug.clock.state().key];
// Drawn frames move the sun. Each judge starts from the hour the page woke at, or the one asked for.
let HOUR = F.debug.clock.hours;
const sun = (hours = HOUR) => { HOUR = hours; F.debug.clock.hours = hours; };
const SIZE = 1024, LEVELS = 7;

// The ridge the spike cuts, found by `find` on seed 42: a point on its crest, and the way across it.
const RIDGE = { x: -800, z: -4600, across: [Math.SQRT1_2, Math.SQRT1_2] };
// The floor runs from the north-east flank down to the south-west one, a little past both.
const FLOOR = { from: 420, to: -420, fa: 540, fb: 500, mouth: 290 };
const along = (s, d = 0) => [RIDGE.x + RIDGE.across[0] * s - RIDGE.across[1] * d, RIDGE.z + RIDGE.across[1] * s + RIDGE.across[0] * d];

// Heights at many points, exactly as land() gives them for a texel of this size: the land as
// it was made, or with `now` the land as it is.
const heights = (points, texel = 2, now = false) => land.query(points, texel, now).map((s) => s.h);

// The highest the ground as it was made stands where a cleft could reach, and a little over.
function topOf(e) {
  const wide = editBounds({ ...e, kind: 'cleft', top: 2900 }), pts = [];
  for (let z = wide[1]; z <= wide[3]; z += 24) for (let x = wide[0]; x <= wide[2]; x += 24) pts.push([x, z]);
  let top = -1e9;
  for (const h of heights(pts, 2)) top = Math.max(top, h);
  return top + 40;
}
const tops = new Map();
function cleft(width, shift = 0) {
  const e = { kind: 'cleft', a: along(FLOOR.from, shift), b: along(FLOOR.to, shift), fa: FLOOR.fa, fb: FLOOR.fb, half: width / 2, wall: 3.7 };
  const k = `${width},${shift}`;
  if (!tops.has(k)) tops.set(k, topOf(e));
  return { ...e, top: tops.get(k) };
}

// The cast the game would make of the spike's line at this width: the cleft, and the heap of its rock.
// `reach` is how far the line runs to each side of the crest.
const planned = (width = 40, shift = 0, guarded = [], reach = FLOOR.from) => planCleave(land, along(reach, shift), along(-reach, shift), { half: width / 2, guarded });

// Ridges: high ground that falls away on both sides one way and carries on the other.
function find(reach = 12000, step = 200) {
  const n = Math.floor(reach / step), side = 2 * n + 1, pts = [];
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) pts.push([i * step, j * step]);
  const h = heights(pts, 16), at = (i, j) => (i < -n || j < -n || i > n || j > n ? -1e9 : h[(j + n) * side + (i + n)]);
  const placed = F.debug.wonders.list.map((w) => [w.pos[0], w.pos[2]]);
  const out = [];
  for (let j = -n + 4; j <= n - 4; j++) for (let i = -n + 4; i <= n - 4; i++) {
    const top = at(i, j);
    if (top < 380 || Math.hypot(i, j) * step < 3000) continue;
    for (const [u, v] of [[1, 0], [1, 1], [0, 1], [-1, 1]]) {
      const k = Math.hypot(u, v) > 1.2 ? 1 : 2;      // about 400 m either way
      const fall = Math.min(top - at(i + u * k, j + v * k), top - at(i - u * k, j - v * k));
      const carry = Math.max(top - at(i - v * k, j + u * k), top - at(i + v * k, j - u * k));
      const feet = Math.min(at(i + u * k * 2, j + v * k * 2), at(i - u * k * 2, j - v * k * 2));
      if (fall < 200 || carry > 110 || feet < 15) continue;
      const x = i * step, z = j * step;
      const clear = Math.min(...placed.map((p) => Math.hypot(p[0] - x, p[1] - z)), 1e9);
      if (clear < 2000) continue;
      out.push({ x, z, top: Math.round(top), across: [u, v], fall: Math.round(fall), carry: Math.round(carry), feet: Math.round(feet), clear: Math.round(clear) });
    }
  }
  return out.sort((a, b) => b.fall - a.fall).slice(0, 14);
}

// The ground along a line through (x, z): [distance, height] every `step` metres.
function profile(x, z, dir, half = 900, step = 10, texel = 2) {
  const len = Math.hypot(dir[0], dir[1]), ux = dir[0] / len, uz = dir[1] / len, pts = [];
  for (let s = -half; s <= half; s += step) pts.push([x + ux * s, z + uz * s]);
  return heights(pts, texel).map((h, i) => [-half + i * step, Math.round(h * 10) / 10]);
}

// The rectangle a list of edits can change, and the highest the ground they meet stands.
const boundsOf = (list) => ({ rect: union(list.map(editBounds)), top: Math.max(...list.map((e) => e.top)) });

// Where to look at the cut from: `out` metres beyond its north-east mouth, `off` degrees round
// from its axis, at least `up` metres high, and high enough to see its middle over what lies between.
function vantage({ out, off = 0, up = 0, inside = false }) {
  const s = inside ? out : FLOOR.mouth + out, a = off * Math.PI / 180;
  const [px, pz] = along(s * Math.cos(a), s * Math.sin(a));
  const target = [RIDGE.x, (FLOOR.fa + FLOOR.fb) / 2 + (inside ? 20 : 150), RIDGE.z];
  const dist = Math.hypot(px - target[0], pz - target[2]);
  const n = 48, pts = [];
  for (let i = 0; i <= n; i++) { const t = i / n * Math.max(1 - 420 / dist, 0); pts.push([px + (target[0] - px) * t, pz + (target[2] - pz) * t, t]); }
  const ground = inside ? [] : heights(pts.map((p) => [p[0], p[1]]), 16);
  let y = Math.max(up, inside ? 0 : ground[0] + 60);
  for (let lift = 0; lift < 120; lift++, y += 25) {
    if (ground.every((g, i) => y + (target[1] - y) * pts[i][2] >= g + 40)) break;
  }
  if (inside) y = up;
  return { x: px, y, z: pz, yaw: Math.atan2(target[0] - px, -(target[2] - pz)), pitch: Math.atan2(target[1] - y, dist), dist: Math.round(dist) };
}

// --- reading the stores back, and making each one again from nothing ---

const read = (fb, w, h) => {
  const out = new Float32Array(w * h * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, out);
  return out;
};
// How many texels differ in any bit, how far the first channel is out at worst, and where.
function differ(a, b, w) {
  const ua = new Uint32Array(a.buffer), ub = new Uint32Array(b.buffer);
  let n = 0, worst = 0, box = null;
  for (let i = 0; i < ua.length; i += 4) {
    if (ua[i] === ub[i] && ua[i + 1] === ub[i + 1] && ua[i + 2] === ub[i + 2] && ua[i + 3] === ub[i + 3]) continue;
    n++;
    worst = Math.max(worst, Math.abs(a[i] - b[i]));
    const x = (i / 4) % w, y = Math.floor(i / 4 / w);
    box = box ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)] : [x, y, x, y];
  }
  return { differ: n, worst: Math.round(worst * 1000) / 1000, box };
}
const levelStored = (l) => read(land.heightTargets[l].fb, SIZE, SIZE);
function levelMade(l) {
  land.generate(land.nextHeightTarget, [land.clip[l * 4], land.clip[l * 4 + 1]], 2 * 2 ** l);
  return read(land.nextHeightTarget.fb, SIZE, SIZE);
}
const shadeStored = (l) => read(land.shadeTargets[l].fb, SIZE, SIZE);
function shadeMade(l, K) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, land.shadeTargets[l].fb);
  gl.viewport(0, 0, SIZE, SIZE);
  land.bake.use({ uSeed: land.seed, uHeight: land.height, uClip: land.clip, uLevel: l, uKeyDir: K });
  gl.bindVertexArray(gl.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return read(land.shadeTargets[l].fb, SIZE, SIZE);
}
function probeMade(p) {
  land.generate(p.target, p.origin, p.texel);
  return read(p.target.fb, p.size, p.size);
}
function habitatMade() {
  const n = Math.round(Math.sqrt(habitat.data.length / 4));
  gl.bindFramebuffer(gl.FRAMEBUFFER, habitat.target.fb);
  gl.viewport(0, 0, n, n);
  habitat.maker().use({ uSeed: habitat.seed, uHabOrigin: habitat.origin }, edits.uniforms);
  gl.bindVertexArray(gl.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return read(habitat.target.fb, n, n);
}

// Every store against the same store made again whole, where it lies, by the list as it stands.
// (Shadows are made again in place, so this leaves them right whatever it found.)
function compare(K, shade = true) {
  const out = {};
  for (let l = 0; l < LEVELS; l++) out[`height ${l}`] = differ(levelStored(l), levelMade(l), SIZE);
  if (shade) for (let l = 0; l < LEVELS; l++) { const stored = shadeStored(l); out[`shade ${l}`] = differ(stored, shadeMade(l, K), SIZE); }
  out.fine = differ(land.fine.data, probeMade(land.fine), land.fine.size);
  out.wide = differ(land.wide.data, probeMade(land.wide), land.wide.size);
  out.habitat = differ(habitat.data, habitatMade(), Math.round(Math.sqrt(habitat.data.length / 4)));
  return out;
}

// Everything made again from nothing, by the list as it stands.
function rebuild(K = key()) {
  const [cx, cz] = land.centers[0];
  edits.queue.length = 0;
  land.centers.fill(null);
  for (const p of [land.fine, land.wide]) p.origin = null;
  land.update(cx, cz, K, { all: true, immediate: true });
  habitat.refresh(true);
  for (const ring of plants.rings) ring.cache.rows.clear();
  F.debug.renderer.resetHistory();
}

const evictPlants = (rect) => plants.evict(rect);
const plantsMissing = (rect) => {
  let n = 0;
  for (const ring of plants.rings) for (const t of ring.cache.values()) {
    if (t.seen < plants.clock || t.data) continue;
    if (!(t.x + t.size < rect[0] || t.z + t.size < rect[1] || t.x > rect[2] || t.z > rect[3])) n++;
  }
  return n;
};

// The list replaced, and every store brought up to date at once by the engine's own steps,
// waiting for the GPU.
function cutNow(list) {
  const was = edits.list;
  edits.set(list);
  const touched = [...was, ...edits.list];
  if (!touched.length) return { rect: null, texels: 0 };
  edits.changed(touched);
  const texels = edits.run(true);
  F.debug.renderer.resetHistory();
  return { ...boundsOf(touched), texels };
}

// The steps a change queued, run here one by one: [name, texels made again].
function runQueue(immediate = true, skip = null) {
  const done = [];
  while (edits.queue.length) {
    const step = edits.queue.shift();
    if (step.name !== skip) done.push([step.name, step.run(immediate)]);
  }
  return done;
}

// --- the judge: is anything stale after the refresh? ---

function judge(width = 40) {
  sun();
  F.teleport(vantage({ out: -40, up: FLOOR.fa + 30 }));   // inside the mouth, so the fine window lies on the cut
  const K = key();
  edits.set([]);
  rebuild(K);
  const clean = compare(K);
  const shadeBefore = [];
  for (let l = 0; l < LEVELS; l++) shadeBefore.push(shadeStored(l));
  const plan = planned(width);
  if (!plan.ok) return { width, refused: plan.why };
  const list = [plan.cleft, plan.heap];
  const { rect, top } = boundsOf(list);
  const made = levelStored(1);
  edits.set(list);
  const control = compare(K, false);
  edits.changed(edits.list);
  const steps = runQueue(true);
  // The rock, from the heights as they are stored (4 m texels): what the gap lost, what the heap gained.
  const now = levelStored(1), mass = { lost: 0, gained: 0, planned: Math.round(plan.volume), heap: Math.round(heapVolume(plan.heap)) };
  for (let i = 0; i < now.length; i += 4) { const d = (now[i] - made[i]) * 16; if (d < 0) mass.lost -= d; else mass.gained += d; }
  mass.lost = Math.round(mass.lost); mass.gained = Math.round(mass.gained);
  const heap = { long: Math.round(plan.heap.long), wide: Math.round(plan.heap.wide), high: Math.round(plan.heap.high), at: plan.heap.at.map(Math.round) };
  const shadeAfter = [];
  for (let l = 0; l < LEVELS; l++) shadeAfter.push(shadeStored(l));
  const after = compare(K);
  // How much of each level's shadow really changed, beside how much was baked again.
  const shadeChanged = shadeBefore.map((b, l) => differ(b, shadeAfter[l], SIZE).differ);
  // And back again: the land as it was made, by the same route.
  edits.set([]);
  edits.changed(list);
  runQueue(true);
  const undone = compare(K);
  return { width, rect: rect.map(Math.round), top: Math.round(top), floor: [plan.cleft.fa, plan.cleft.fb].map(Math.round), deepest: Math.round(plan.deepest), heap, mass, slabs: plan.slabs.length, clean, control, steps, shadeChanged, after, undone };
}

// --- what the collision probes make of the slot before the fine window reaches it ---

// The same question on the path flight takes: start with the cut outside the two finest levels,
// then fly in along it, so that the cut's ground arrives in the strips that stream in as the
// levels follow the traveller (rationed, never the whole-rebuild path). Two more arms beside it:
// 'blind', the list emptied while flying and put back before judging, whose strips must be
// stale; and 'bare', no cut at all, because shadows near a level's edge are a little out on
// this path on land nobody has touched, and the cut must be no worse by the same measure.
function judgeMoving(width = 40, arm = 'cut') {
  sun();
  const blind = arm === 'blind';
  const list = [cleft(width)];
  const { rect } = boundsOf(list);
  cutNow(arm === 'bare' ? [] : list);
  F.teleport(vantage({ out: 3500, up: 900 }));
  const K = key(), out = [];
  const inside = (l) => { const c = land.centers[l], r = SIZE * 2 ** l;   // half the level's width, in metres
    return !(rect[2] < c[0] - r || rect[0] > c[0] + r || rect[3] < c[1] - r || rect[1] > c[1] + r); };
  const outsideAtStart = !inside(0) && !inside(1);
  if (blind) edits.set([]);
  const moved = new Set();
  for (let i = 1; i <= 21; i++) {
    const [x, z] = along(FLOOR.mouth + 3500 - i * 200, 30);
    const was = land.centers.map((c) => c.join());
    for (let n = 0; n < 5; n++) land.update(x, z, K, { immediate: true });
    land.centers.forEach((c, l) => { if (c.join() !== was[l]) moved.add(l); });
    if (i % 7 && i !== 21) continue;
    if (blind) edits.set(list);
    const c = compare(K, !blind);
    if (blind) edits.set([]);
    const shade = Array.from({ length: LEVELS }, (_, l) => c[`shade ${l}`]?.differ ?? 0);
    out.push({ at: [Math.round(x), Math.round(z)], cutInside: [0, 1].filter(inside), shade,
      stale: Object.entries(c).filter(([k, v]) => v.differ && !k.startsWith('shade')).map(([k, v]) => `${k}: ${v.differ}`) });
  }
  edits.set(arm === 'bare' ? [] : list);
  cutNow([]);
  return { outsideAtStart, moved: [...moved].sort(), stops: out };
}

function probeView(width = 40) {
  cutNow([cleft(width)]);
  F.teleport(vantage({ out: 300 - FLOOR.mouth + 0, up: 700 }));   // 300 m from the middle of the cut
  const rows = [];
  for (const s of [0, 150]) {
    const pts = [];
    for (let d = -150; d <= 150; d += 10) pts.push(along(s, d));
    const truth = heights(pts, 2);
    rows.push({ s, across: pts.map((p, i) => [(-150 + i * 10), Math.round(truth[i]), Math.round(land.heightAt(p[0], p[1]))]) });
  }
  return rows;
}

// --- timing, on the path live play takes ---

const px = new Uint8Array(4);
const breathe = () => new Promise((r) => setTimeout(r, 0));   // fences only signal between tasks
function frame(before) {
  const t0 = performance.now();
  const note = before ? before() : null;
  F.frame();
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return [performance.now() - t0, note];
}
const settled = () => !land.fine.pending && !land.wide.pending && !habitat.pending;

async function time(width = 40, trials = 16) {
  const list = [cleft(width)];
  const { rect, top } = boundsOf(list);
  const start = vantage({ out: 500, up: 700 });
  const out = { width, rect: rect.map(Math.round), top: Math.round(top), compileMs: edits.compileMs, budget: edits.budget, plain: [], whole: [], paced: [], sliced: [], regen: { 0: [], 1: [], 16: [], 64: [] } };
  const after = async (trial) => {
    // Frames until the windows collision reads have come back, and until the ground is planted again.
    trial.follow = [];
    for (let i = 0; i < 90 && (trial.windows === undefined || trial.planted === undefined); i++) {
      await breathe();
      trial.follow.push(frame()[0]);
      if (trial.windows === undefined && settled()) trial.windows = i + 1;
      if (trial.planted === undefined && plantsMissing(rect) === 0) trial.planted = i + 1;
    }
  };

  edits.set([]);
  rebuild();
  F.teleport(start);
  for (let i = 0; i < 30; i++) { await breathe(); frame(); }

  // Whole: the cut and all of its refresh in one frame, between runs of plain frames.
  const pace = edits.budget;
  for (let t = 0; t < trials; t++) {
    for (let i = 0; i < 6; i++) { await breathe(); out.plain.push(frame()[0]); }
    await breathe();
    const trial = { on: t % 2 === 0 };
    [trial.ms, trial.note] = frame(() => {
      edits.set(trial.on ? list : []);
      edits.changed(list);
      edits.budget = Infinity;
      const texels = edits.run(false);
      edits.budget = pace;
      return { texels, left: edits.queue.length };
    });
    await after(trial);
    out.whole.push(trial);
  }

  // Paced: as the game does it, the land running what is queued up to its share of texels a frame.
  edits.set([]);
  rebuild();
  F.teleport(start);
  for (let i = 0; i < 30; i++) { await breathe(); frame(); }
  for (let t = 0; t < trials; t++) {
    for (let i = 0; i < 6; i++) { await breathe(); out.plain.push(frame()[0]); }
    const trial = { on: t % 2 === 0, frames: [] };
    edits.set(trial.on ? list : []);
    edits.changed(list);
    while (edits.queue.length && trial.frames.length < 90) {
      await breathe();
      const left = edits.queue.length;
      trial.frames.push([frame()[0], left - edits.queue.length]);
    }
    await after(trial);
    out.paced.push(trial);
  }

  // Sliced: one step of the refresh to a frame, to see what each costs.
  edits.set([]);
  rebuild();
  F.teleport(start);
  for (let i = 0; i < 30; i++) { await breathe(); frame(); }
  edits.budget = 1;
  for (let t = 0; t < trials; t++) {
    for (let i = 0; i < 6; i++) { await breathe(); out.plain.push(frame()[0]); }
    const trial = { on: t % 2 === 0, steps: [] };
    edits.set(trial.on ? list : []);
    edits.changed(list);
    while (edits.queue.length && trial.steps.length < 90) {
      await breathe();
      const step = edits.queue[0], run = step.run;
      let n = null;
      step.run = (immediate) => (n = run(immediate));
      const [ms] = frame();
      step.run = run;
      if (n !== false) trial.steps.push([step.name, ms, n]);
    }
    await after(trial);
    out.sliced.push(trial);
  }
  edits.budget = pace;

  // What the list costs wherever the land is made: one whole level, with 0, 1 and 16 edits.
  const sixteen = Array.from({ length: 16 }, (_, i) => cleft(width, (i - 8) * 130));
  const full = Array.from({ length: 64 }, (_, i) => ({ ...cleft(width, ((i % 16) - 8) * 130), fa: FLOOR.fa + (i >> 4) * 3 }));
  const level = () => {
    const t0 = performance.now();
    land.generate(land.nextHeightTarget, [land.clip[0], land.clip[1]], 2);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array(4));
    return performance.now() - t0;
  };
  const arms = [[0, []], [1, list], [16, sixteen], [64, full]];
  for (let i = 0; i < 4; i++) for (const [, l] of arms) { edits.set(l); level(); }
  for (let i = 0; i < 14; i++) for (const [n, l] of arms) { edits.set(l); out.regen[n].push(level()); }
  edits.set([]);
  rebuild();
  return out;
}

// The same question once more on the path live play takes: the cast told to the stores, the
// land running what is queued at its own pace from the renderer's update, the probes and the
// animals' map read back through a buffer and a fence. Shadows are left to `judge` (frames
// move the sun). `skip` leaves one step out: the control.
async function judgeLive(width = 40, skip = null) {
  sun();
  edits.set([]);
  rebuild();
  F.teleport(vantage({ out: -40, up: FLOOR.fa + 30 }));
  for (let i = 0; i < 12; i++) { await breathe(); frame(); }
  const plan = planned(width);
  const list = [plan.cleft, plan.heap];
  const { rect } = boundsOf(list);
  edits.set(list);
  edits.changed(list);
  const steps = edits.queue.length;
  if (skip) edits.queue = edits.queue.filter((s) => s.name !== skip);
  let frames = 0, worked = 0;
  for (; frames < 240 && !(edits.settled && settled() && plantsMissing(rect) === 0); frames++) {
    await breathe();
    if (edits.queue.length) worked++;
    frame();
  }
  const c = compare(key(), false);
  edits.set([]);
  rebuild();
  return { steps, worked, frames, settled: frames < 240, stale: Object.entries(c).filter(([, v]) => v.differ).map(([k, v]) => `${k}: ${v.differ} (worst ${v.worst} m)`) };
}

// --- the calls the game itself makes: cast, settle, undo, each left to the land's own pace ---

async function drain(limit = 240) {
  let frames = 0;
  for (; frames < limit && !(edits.settled && settled()); frames++) { await breathe(); frame(); }
  return frames;
}
const staleNow = () => Object.entries(compare(key(), false)).filter(([, v]) => v.differ).map(([k, v]) => `${k}: ${v.differ}`);

async function judgeCasts(width = 40) {
  sun();
  edits.set([]);
  rebuild();
  F.teleport(vantage({ out: -40, up: FLOOR.fa + 30 }));
  for (let i = 0; i < 12; i++) { await breathe(); frame(); }
  const plan = planned(width), out = [];
  const stage = async (name, act, expect, control = false) => {
    act();
    const frames = await drain();
    out.push({ name, frames, list: edits.list.map((e) => e.kind).join('+') || 'nothing', expect, control, stale: staleNow() });
  };
  let cast;
  await stage('cast', () => { cast = edits.cast([plan.cleft], [plan.heap]); }, 'cleft');
  await stage('settle', () => edits.settle(cast.id), 'cleft+heap');
  await stage('undo', () => edits.undo(), 'nothing');
  await stage('cast once more', () => { edits.cast([plan.cleft], [plan.heap]); }, 'cleft');
  await stage('undo before its rock has landed', () => edits.undo(), 'nothing');
  // The next ones do not wait: a frame or two of one refresh, then the next call on top of it.
  cast = edits.cast([plan.cleft], [plan.heap]);
  await breathe(); frame(); await breathe(); frame();
  const midway = edits.queue.length;
  await stage(`settle with ${midway} steps of its cast still queued`, () => edits.settle(cast.id), 'cleft+heap');
  edits.undo();
  await breathe(); frame();
  const left = edits.queue.length;
  await stage(`cast and settle with ${left} steps of an undo still queued`, () => { cast = edits.cast([plan.cleft], [plan.heap]); edits.settle(cast.id); }, 'cleft+heap');
  await stage('undo, to end as it began', () => edits.undo(), 'nothing');
  await stage('CONTROL: cast, and its refresh thrown away', () => { edits.cast([plan.cleft], [plan.heap]); edits.queue.length = 0; }, 'cleft', true);
  edits.set([]);
  rebuild();
  return out;
}

// --- the cast as it would be seen: the gap's rock as slabs, leaving by the lower mouth ---

let slabView = null, casting = null;
const canvas = document.querySelector('canvas');

// The traveller put at one place, looking at another: [x, y, z] each. Never nearer the ground than 60 m.
function look(from, to) {
  const y = Math.max(from[1], heights([[from[0], from[2]]], 8, true)[0] + 60);
  const flat = Math.hypot(to[0] - from[0], to[2] - from[2]);
  const v = { x: from[0], y, z: from[2], yaw: Math.atan2(to[0] - from[0], -(to[2] - from[2])), pitch: Math.atan2(to[1] - y, flat) };
  F.teleport(v);
  return v;
}
// Where to watch a cast from, by its own measures: the lower mouth, the way out of it, how long
// the cut is and how deep. `side` is +1 or -1: which side of the cut to stand on.
function views(plan, side = 1) {
  const { mouth, out, length: L, deepest: D, cleft, heap } = plan;
  const low = Math.min(cleft.fa, cleft.fb), high = Math.max(cleft.fa, cleft.fb);
  const at = (o, d, y) => [mouth[0] + out[0] * o - out[1] * d * side, y, mouth[1] + out[1] * o + out[0] * d * side];
  const far = 2 * heap.long + 12, span = L + far;       // the heap's far end, and the whole of the cast from end to end
  return {
    side: [at(0.25 * L, 0.5 * L + 280, low + 0.45 * D + 120), at(-0.3 * L, 0, low + 0.42 * D)],          // beside the lower mouth, looking back at it
    over: [at(far + 0.4 * span, 0.3 * span, low + 0.58 * span), at(0.3 * far, 0, low)],                     // high over the heap's far end: the notch, the way out and the heap's ground
    through: [at(-L - 90, 0, high + 60), at(0, 0, low + 25)],                                               // in at the upper mouth, down the floor
    far: [at(2900, 3900, low + 700), at(-0.5 * L, 0, low + 0.5 * D)],                                       // five kilometres off, from one side
    along: [at(4600, 0, low + 0.35 * D), at(-0.5 * L, 0, low + 0.55 * D)],                                  // five kilometres off, on the cut's own line
  };
}
let watching = null;
const view = (name) => look(...watching[name]);
// The traveller's own bird sits wherever the camera looks; these pictures are of the land.
const hideBird = (hidden = true) => {
  const i = F.debug.renderer.solids.findIndex((s) => /bird/i.test(s.constructor.name));
  if (i >= 0) F.debug.renderer.skip[`solid${i}`] = hidden;
  return i;
};

// The cut made and its refresh run to the end, as it will be inside the hold; then its rock
// put back in the gap as slabs, at the tick of the cast.
const planSlabs = (width = 40, reach = FLOOR.from, side = 1) => {
  const plan = planned(width, 0, [], reach);
  if (plan.ok) watching = views(plan, side);
  return plan.ok ? true : plan.why;
};
async function castSlabs(width = 40, reach = FLOOR.from) {
  const plan = planned(width, 0, [], reach);
  if (!plan.ok) return { refused: plan.why };
  if (!slabView) {
    const { SlabView } = await import('../src/render/slab-view.js');
    slabView = new SlabView(gl);
    F.debug.renderer.solids.push(slabView);
  }
  slabView.clear();
  const cast = edits.cast([plan.cleft], [plan.heap]);
  edits.run(true);
  const made = slabView.add(plan, 0);
  slabView.tick = 0;
  casting = { plan, cast };
  const r = Math.round;
  return { slabs: plan.slabs.map((sl, k) => ({ from: r(sl.s0), to: r(sl.s1), tall: r(made.slabs[k].tall), triangles: made.slabs[k].triangles })),
    lands: landsAt(plan), gap: CLEAVE.gap, push: CLEAVE.push, speed: CLEAVE.speed, floor: [r(plan.cleft.fa), r(plan.cleft.fb)], deepest: r(plan.deepest),
    volume: r(plan.volume), heap: { long: r(plan.heap.long * 2), wide: r(plan.heap.wide * 2), high: r(plan.heap.high) } };
}
const slabsTick = (tick) => { slabView.tick = tick; return casting.plan.slabs.map((_, k) => { const a = slabAt(casting.plan, k, tick); return a.gone ? 'gone' : Math.round(a.moved); }); };
const slabsLand = () => edits.settle(casting.cast.id);
// One picture with the land doing a frame's share of what is queued and no more, as in play.
// (A capture draws as a stepped run does, which would finish the whole queue at once.)
function shotPaced(settle = 1) {
  edits.run(false);
  const queue = edits.queue;
  edits.queue = [];
  const url = F.capture(settle);
  edits.queue = queue;
  return url;
}
function uncast() {
  slabView?.clear();
  casting = null;
  edits.set([]);
  rebuild();
}

window.__spike = { F, land, gl, habitat, plants, edits, key, sun, RIDGE, FLOOR, along, cleft, planned, heights, find, profile, boundsOf, vantage, compare, rebuild, evictPlants, plantsMissing, cutNow, runQueue, drain, judgeCasts, look, views, view, hideBird, planSlabs, castSlabs, slabsTick, slabsLand, shotPaced, uncast, judge, judgeMoving, judgeLive, probeView, time };
