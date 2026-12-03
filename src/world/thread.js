// The thread (docs/calling.md): after a first visit a small light leaves toward somewhere not
// yet found. It waits for you when you fall behind and runs on when you close with it. A wisp
// that has been caught runs the same way, and leaves motes behind it that chime as you pass.
import { createRng } from '../core/rng.js';
import { clamp, lerp, damp, smoothstep, TAU } from '../core/math.js';

export const MOTE_EVERY = 55;
const CLEAR = 36;           // metres the light keeps above the ground or sea
const REACH = 34;           // how close a body passes a mote to ring it

export function createThread(land) {
  let light = null;

  // A bent line from a to b that clears the land, sampled every 55 m or so.
  function pathBetween(a, b, seed) {
    const dx = b[0] - a[0], dz = b[2] - a[2];
    const flat = Math.hypot(dx, dz) || 1;
    const n = clamp(Math.ceil(flat / 55), 8, 56);
    const rng = createRng(seed);
    const bend = rng.sign() * Math.min(140, flat * 0.11);
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n, s = Math.sin(Math.PI * u) * bend;
      pts.push([a[0] + dx * u - (dz / flat) * s, lerp(a[1], b[1], u), a[2] + dz * u + (dx / flat) * s]);
    }
    const floor = land.query(pts.map((p) => [p[0], p[2]]), 8).map((s) => Math.max(s.h, 0) + CLEAR);
    // Rise early for a ridge ahead, and settle gently behind it.
    let y = pts.map((p, i) => Math.max(p[1], ...floor.slice(Math.max(0, i - 3), i + 4)));
    for (let k = 0; k < 4; k++) y = y.map((v, i) => (y[Math.max(0, i - 1)] + v * 2 + y[Math.min(n, i + 1)]) / 4);
    pts.forEach((p, i) => { p[1] = i === 0 ? a[1] : Math.max(y[i], floor[i]); });
    const along = [0];
    for (let i = 1; i <= n; i++) along.push(along[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
    return { pts, along, len: along[n] };
  }

  function at(path, s) {
    const { pts, along } = path;
    if (s <= 0) return [...pts[0]];
    let i = 1;
    while (i < pts.length - 1 && along[i] < s) i++;
    const u = clamp((s - along[i - 1]) / (along[i] - along[i - 1] || 1));
    return [0, 1, 2].map((k) => lerp(pts[i - 1][k], pts[i][k], u));
  }

  // The light leaves `start` for the place `target`, ending at height `endY`.
  function leave(start, target, endY, { seed, wisp = false } = {}) {
    const path = pathBetween(start, [target.x, endY, target.z], seed);
    light = {
      to: target.id, kind: target.kind, path, s: 0, v: 20, age: 0, lost: 0, hover: 0, sink: 0, fade: 1,
      born: 0, wisp, pos: [...start], motes: [], dropped: 0, chimed: 0, near: 0, seed,
      ground: target.ground ?? endY - 40,
    };
    return light;
  }

  // Moves the light for one tick. found(id) says whether its goal has been reached.
  function update(dt, body, found, events) {
    const L = light;
    if (!L) return;
    L.age += dt;
    L.born = Math.min(1, L.born + dt / 1.2);
    for (const m of L.motes) m.age += dt;
    while (L.motes.length && L.motes[0].age > 40) L.motes.shift();
    const lead = Math.hypot(L.pos[0] - body.x, L.pos[2] - body.z);
    const end = L.path.pts[L.path.pts.length - 1];
    const overtaken = Math.hypot(end[0] - body.x, end[2] - body.z) < Math.hypot(end[0] - L.pos[0], end[2] - L.pos[2]) - 30;
    const walking = body.form === 'human';
    const want = overtaken ? 130
      : walking ? (lead < 35 ? 24 : lead < 90 ? 12 : 1.5)
        : lead < 80 ? 82 : lead < 150 ? 52 : lead < 260 ? 24 : 4;
    L.v = damp(L.v, want, 2.4, dt);
    if (L.s < L.path.len) {
      L.s = Math.min(L.path.len, L.s + L.v * dt);
      const p = at(L.path, L.s);
      const sway = Math.sin(L.age * 2.1) * 4 * smoothstep(0, 40, L.s) * smoothstep(0, 60, L.path.len - L.s);
      L.pos = [p[0] + Math.cos(L.age * 1.3) * sway * 0.7, p[1] + sway * 0.5, p[2] + Math.sin(L.age * 1.7) * sway * 0.7];
    } else {
      // Arrived: it circles over the place until you come.
      L.hover += dt;
      const r = 9 * smoothstep(0, 2, L.hover);
      L.pos = [end[0] + Math.cos(L.hover * 1.6) * r, end[1] + Math.sin(L.hover * 2.3) * 2.5, end[2] + Math.sin(L.hover * 1.6) * r];
      // Over a stone it will not wait on the wing: it shows the place, then goes down into it.
      if (L.kind === 'stone' && (lead < 260 || L.sink > 0)) {
        L.sink += dt;
        const k = smoothstep(3, 7, L.sink);
        L.pos[1] = lerp(L.pos[1], L.ground + 2.5, k);
        if (L.sink > 7) L.fading = true;
      }
    }
    // A caught wisp leaves a mote behind it every few wingbeats.
    if (L.wisp) {
      while ((L.dropped + 1) * MOTE_EVERY < L.s - 8) {
        const k = ++L.dropped;
        L.motes.push({ k, pos: at(L.path, k * MOTE_EVERY), age: 0, rung: false });
      }
      for (const m of L.motes) {
        if (m.rung || Math.hypot(m.pos[0] - body.x, m.pos[1] - body.y, m.pos[2] - body.z) > REACH) continue;
        m.rung = true;
        m.age = Math.max(m.age, 34);
        events.push(['chime', { step: L.chimed++ }]);
      }
    } else if (L.s > 80 && lead < 75 && !L.fading) {
      // Keeping company with the thread is heard now and then.
      L.near += dt;
      if (L.near > 4.5) {
        L.near = 0;
        events.push(['chime', { step: L.chimed++ }]);
      }
    }
    L.lost = lead > 1300 ? L.lost + dt : 0;
    if (found(L.to) || L.age > 170 || L.lost > 14) L.fading = true;
    if (L.fading) {
      L.fade -= dt / 1.6;
      if (L.fade <= 0) light = null;
    }
  }

  return {
    leave,
    update,
    drop() { light = null; },
    get light() { return light; },
  };
}

// Points of the tail behind the light, newest first: [x, y, z, strength].
export function tailOf(L, count = 22, gap = 3.4) {
  const out = [];
  const { path } = L;
  const stretch = 0.4 + clamp(L.v / 60) * 0.9;
  for (let i = 1; i <= count; i++) {
    const s = L.s - i * gap * stretch;
    if (s <= 0 || L.s >= path.len) break;
    let j = 1;
    while (j < path.pts.length - 1 && path.along[j] < s) j++;
    const u = clamp((s - path.along[j - 1]) / (path.along[j] - path.along[j - 1] || 1));
    const w = Math.sin(s * 0.11 + L.age * 3) * 1.1;
    out.push([
      lerp(path.pts[j - 1][0], path.pts[j][0], u) + Math.cos(s * 0.07 * TAU) * w * 0.4,
      lerp(path.pts[j - 1][1], path.pts[j][1], u) + w * 0.5,
      lerp(path.pts[j - 1][2], path.pts[j][2], u),
      (1 - i / (count + 1)) ** 1.4,
    ]);
  }
  return out;
}
