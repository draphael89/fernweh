// The page's side of tools/cleft-spike.mjs. It is imported into the running game (booted with
// ?edits), where it shares the game's own list of edits, and hangs its tools on window.__spike.
import { edits, cleftBounds } from '../src/world/edits.js';

const F = window.__fernweh, land = F.debug.land, gl = land.gl, habitat = F.debug.living.habitat, plants = F.debug.plants;
const key = () => [...F.debug.clock.state().key];
const SIZE = 1024, LEVELS = 7;

// The ridge the spike cuts, found by `find` on seed 42: a point on its crest, and the way across it.
const RIDGE = { x: -800, z: -4600, across: [Math.SQRT1_2, Math.SQRT1_2] };
// The floor runs from the north-east flank down to the south-west one, a little past both.
const FLOOR = { from: 420, to: -420, fa: 540, fb: 500, mouth: 290 };
const along = (s, d = 0) => [RIDGE.x + RIDGE.across[0] * s - RIDGE.across[1] * d, RIDGE.z + RIDGE.across[1] * s + RIDGE.across[0] * d];

const cleft = (width, shift = 0) => ({ a: along(FLOOR.from, shift), b: along(FLOOR.to, shift), fa: FLOOR.fa, fb: FLOOR.fb, half: width / 2, wall: 3.7 });

// Heights at many points, exactly as land() gives them for a texel of this size.
const heights = (points, texel = 2) => land.query(points, texel).map((s) => s.h);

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

// The rectangle a list of edits can change, and the highest the ground they meet stands
// (asked of the land as it was made).
function boundsOf(list) {
  const held = edits.list;
  edits.set([]);
  const union = (rs) => [Math.min(...rs.map((r) => r[0])), Math.min(...rs.map((r) => r[1])), Math.max(...rs.map((r) => r[2])), Math.max(...rs.map((r) => r[3]))];
  const wide = union(list.map((e) => cleftBounds(e, 2900)));
  const pts = [];
  for (let z = wide[1]; z <= wide[3]; z += 24) for (let x = wide[0]; x <= wide[2]; x += 24) pts.push([x, z]);
  let top = -1e9;
  for (const h of heights(pts, 2)) top = Math.max(top, h);
  top += 40;
  edits.set(held);
  return { rect: union(list.map((e) => cleftBounds(e, top))), top };
}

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
  land.centers.fill(null);
  for (const p of [land.fine, land.wide]) p.origin = null;
  land.update(cx, cz, K, { all: true, immediate: true });
  habitat.refresh(true);
  for (const ring of plants.rings) ring.cache.clear();
  F.debug.renderer.resetHistory();
}

// Planted ground is kept. Forget what was planted on ground that changed, so it is planted again.
function evictPlants(rect) {
  let n = 0;
  for (const ring of plants.rings) for (const t of ring.cache.values()) {
    if (t.x + t.size < rect[0] || t.z + t.size < rect[1] || t.x > rect[2] || t.z > rect[3]) continue;
    if (t.data) n++;
    t.data = null;
    t.asked = false;
  }
  return n;
}
const plantsMissing = (rect) => {
  let n = 0;
  for (const ring of plants.rings) for (const t of ring.cache.values()) {
    if (t.seen < plants.clock || t.data) continue;
    if (!(t.x + t.size < rect[0] || t.z + t.size < rect[1] || t.x > rect[2] || t.z > rect[3])) n++;
  }
  return n;
};

// The cut made (or unmade), and every store brought up to date at once, waiting for the GPU.
function cutNow(list, was = edits.list) {
  const touched = boundsOf([...list, ...was].length ? [...list, ...was] : [cleft(40)]);
  edits.set(list);
  const texels = land.invalidate(touched.rect, touched.top, key(), true);
  habitat.refresh(true);
  evictPlants(touched.rect);
  F.debug.renderer.resetHistory();
  return { ...touched, texels };
}

// --- the judge: is anything stale after the refresh? ---

function judge(width = 40) {
  F.teleport(vantage({ out: -40, up: FLOOR.fa + 30 }));   // inside the mouth, so the fine window lies on the cut
  const K = key();
  edits.set([]);
  rebuild(K);
  const clean = compare(K);
  const shadeBefore = [];
  for (let l = 0; l < LEVELS; l++) shadeBefore.push(shadeStored(l));
  const list = [cleft(width)];
  const { rect, top } = boundsOf(list);
  edits.set(list);
  const control = compare(K, false);
  const steps = land.refreshSteps(rect, top, K, true).map((s) => [s.name, s.run()]);
  habitat.refresh(true);
  const shadeAfter = [];
  for (let l = 0; l < LEVELS; l++) shadeAfter.push(shadeStored(l));
  const after = compare(K);
  // How much of each level's shadow really changed, beside how much was baked again.
  const shadeChanged = shadeBefore.map((b, l) => differ(b, shadeAfter[l], SIZE).differ);
  // And back again: the land as it was made, by the same route.
  edits.set([]);
  land.refreshSteps(rect, top, K, true).forEach((s) => s.run());
  habitat.refresh(true);
  const undone = compare(K);
  return { width, rect: rect.map(Math.round), top: Math.round(top), clean, control, steps, shadeChanged, after, undone };
}

// --- what the collision probes make of the slot before the fine window reaches it ---

// The same question on the path flight takes: start with the cut outside the two finest levels,
// then fly in along it, so that the cut's ground arrives in the strips that stream in as the
// levels follow the traveller (rationed, never the whole-rebuild path). With `blind` the list
// is emptied while flying and put back before judging: the control, whose strips must be stale.
function judgeMoving(width = 40, blind = false) {
  const list = [cleft(width)];
  const { rect } = boundsOf(list);
  cutNow(list);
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
    out.push({ at: [Math.round(x), Math.round(z)], cutInside: [0, 1].filter(inside), stale: Object.entries(c).filter(([, v]) => v.differ).map(([k, v]) => `${k}: ${v.differ}`) });
  }
  edits.set(list);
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
  const out = { width, rect: rect.map(Math.round), top: Math.round(top), compileMs: edits.compileMs, plain: [], whole: [], sliced: [], regen: { 0: [], 1: [], 16: [] } };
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
  for (let t = 0; t < trials; t++) {
    for (let i = 0; i < 6; i++) { await breathe(); out.plain.push(frame()[0]); }
    await breathe();
    const trial = { on: t % 2 === 0 };
    [trial.ms, trial.note] = frame(() => {
      edits.set(trial.on ? list : []);
      const texels = land.invalidate(rect, top, key(), false);
      habitat.refresh(false);
      return { texels, evicted: evictPlants(rect) };
    });
    await after(trial);
    out.whole.push(trial);
  }

  // Sliced: one step of the refresh to a frame.
  edits.set([]);
  rebuild();
  F.teleport(start);
  for (let i = 0; i < 30; i++) { await breathe(); frame(); }
  for (let t = 0; t < trials; t++) {
    for (let i = 0; i < 6; i++) { await breathe(); out.plain.push(frame()[0]); }
    const trial = { on: t % 2 === 0, steps: [] };
    edits.set(trial.on ? list : []);
    const steps = [
      ...land.refreshSteps(rect, top, key(), false),
      { name: 'habitat', run: () => (habitat.refresh(false), 384 * 384) },
      { name: 'plants', run: () => evictPlants(rect) },
    ];
    for (const step of steps) {
      await breathe();
      const [ms, n] = frame(() => step.run());
      trial.steps.push([step.name, ms, n]);
    }
    await after(trial);
    out.sliced.push(trial);
  }

  // What the list costs wherever the land is made: one whole level, with 0, 1 and 16 edits.
  const sixteen = Array.from({ length: 16 }, (_, i) => cleft(width, (i - 8) * 130));
  const level = () => {
    const t0 = performance.now();
    land.generate(land.nextHeightTarget, [land.clip[0], land.clip[1]], 2);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array(4));
    return performance.now() - t0;
  };
  for (let i = 0; i < 4; i++) for (const [n, l] of [[0, []], [1, list], [16, sixteen]]) { edits.set(l); level(); }
  for (let i = 0; i < 14; i++) for (const [n, l] of [[0, []], [1, list], [16, sixteen]]) { edits.set(l); out.regen[n].push(level()); }
  edits.set([]);
  rebuild();
  return out;
}

// The same question once more on the path live play takes: the refresh one step to a drawn
// frame, the probes and the animals' map read back through a buffer and a fence, the renderer's
// own land.update running between the steps. Shadows are left to `judge` (frames move the sun).
// `skip` leaves one step out: the control.
async function judgeLive(width = 40, skip = null) {
  edits.set([]);
  rebuild();
  F.teleport(vantage({ out: -40, up: FLOOR.fa + 30 }));
  for (let i = 0; i < 12; i++) { await breathe(); frame(); }
  const list = [cleft(width)];
  const { rect, top } = boundsOf(list);
  edits.set(list);
  const steps = [
    ...land.refreshSteps(rect, top, key(), false),
    { name: 'habitat', run: () => (habitat.refresh(false), 0) },
    { name: 'plants', run: () => evictPlants(rect) },
  ].filter((s) => s.name !== skip);
  for (const step of steps) { await breathe(); frame(() => step.run()); }
  let frames = 0;
  for (; frames < 240 && !(settled() && plantsMissing(rect) === 0); frames++) { await breathe(); frame(); }
  const c = compare(key(), false);
  edits.set([]);
  rebuild();
  return { steps: steps.length, frames, settled: frames < 240, stale: Object.entries(c).filter(([, v]) => v.differ).map(([k, v]) => `${k}: ${v.differ} (worst ${v.worst} m)`) };
}

window.__spike = { F, land, gl, habitat, plants, edits, key, RIDGE, FLOOR, along, cleft, heights, find, profile, boundsOf, vantage, compare, rebuild, evictPlants, plantsMissing, cutNow, judge, judgeMoving, judgeLive, probeView, time };
