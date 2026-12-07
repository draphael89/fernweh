// From a stroke of the mouse across the picture to the line a cut is laid along
// (src/spell/sandbox.js). The stroke is looked along from the eye; the cut is the longest
// stretch of dry land it crosses, end to end. An end the stroke left the land by over a skyline
// is carried on down the far side, so that a stroke up a mountain and into the sky goes through
// the mountain. An end at the shore stops there: the sea is not yet cut. Whether the line may
// be cut, and how, is the planner's to say (src/world/cleave.js).
import { CLEAVE } from '../world/cleave.js';

export const STROKE = {
  reach: 12000,     // how far off the land may lie and still be struck, m
  dry: 2.5,         // ground lower than this is the sea's, m
  looks: 20,        // how many times a stroke is looked along
  edge: 8,          // and how many more between the last look on the land and the first off it
  carry: 1400,      // how far past a skyline an end is carried looking for the far side, m
  past: 3,          // it is carried until the ground is this far below the other end, m
  fall: 10,         // or, failing that, to the lowest ground beyond if that is this far below the skyline
};

// How far along a look the ground is asked: every few metres near the eye, more thinly farther off.
const ALONG = (() => {
  const ts = [];
  for (let t = 3; t < STROKE.reach; t += Math.max(3, t * 0.02)) ts.push(t);
  return ts;
})();

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((c) => c / l); };
// The eye's own three directions, whichever of them it was given with.
function turned(eye) {
  const forward = unit(eye.forward), right = unit(eye.right || cross(forward, eye.up));
  return { forward, right, up: cross(right, forward) };
}

// The eye is { pos, forward, up, fov } and perhaps right, as a view is drawn with one; `aspect`
// is how wide the picture is for its height. A point of the picture is [u, v], each from 0 to
// 1, v downward. Which way the eye looks through such a point:
export function lookThrough(eye, aspect, [u, v]) {
  const { forward, right, up } = turned(eye), t = Math.tan(eye.fov / 2), x = (u * 2 - 1) * t * aspect, y = (1 - v * 2) * t;
  return unit([0, 1, 2].map((i) => forward[i] + right[i] * x + up[i] * y));
}

// Where a point of the world, [x, y, z], falls on the picture, or null if it is behind the eye.
export function onPicture(eye, aspect, p) {
  const { forward, right, up } = turned(eye), r = [p[0] - eye.pos[0], p[1] - eye.pos[1], p[2] - eye.pos[2]];
  const ahead = r[0] * forward[0] + r[1] * forward[1] + r[2] * forward[2];
  if (ahead < 0.5) return null;
  const t = Math.tan(eye.fov / 2), dot = (a) => r[0] * a[0] + r[1] * a[1] + r[2] * a[2];
  return [(dot(right) / ahead / (t * aspect) + 1) / 2, (1 - dot(up) / ahead / t) / 2];
}

// What each of several looks from the eye first meets: { kind, at: [x, z], y, t }, kind being
// 'land', 'sea' or 'sky'. A look that meets nothing has no `at`.
export function strike(land, eye, aspect, points) {
  const looks = points.map((p) => lookThrough(eye, aspect, p)), n = ALONG.length, ask = [];
  for (const d of looks) for (const t of ALONG) ask.push([eye.pos[0] + d[0] * t, eye.pos[2] + d[2] * t]);
  const ground = land.query(ask, 4, true);
  return looks.map((d, r) => {
    // How far the look is above the ground, or the sea where that is higher, at each step.
    let was = Infinity, wasT = 0, wasH = 0;
    for (let i = 0; i < n; i++) {
      const h = ground[r * n + i].h, clear = eye.pos[1] + d[1] * ALONG[i] - Math.max(h, 0);
      if (clear <= 0) {
        const k = Number.isFinite(was) ? was / (was - clear) : 1;
        const t = wasT + (ALONG[i] - wasT) * k, y = Number.isFinite(was) ? wasH + (h - wasH) * k : h;
        return { kind: y < STROKE.dry ? 'sea' : 'land', at: [eye.pos[0] + d[0] * t, eye.pos[2] + d[2] * t], y: Math.max(y, 0), t };
      }
      was = clear;
      wasT = ALONG[i];
      wasH = h;
    }
    return { kind: 'sky' };
  });
}

const between = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

// The line a stroke from `a` to `b` on the picture lays on the land. Returns { fit: true, from,
// to, carried } with from and to as [x, z], `carried` saying which ends were taken past a
// skyline; or { fit: false, why }. `seen` is what each look along the stroke met.
export function fitStroke(land, eye, aspect, a, b) {
  const n = STROKE.looks, points = Array.from({ length: n }, (_, k) => between(a, b, k / (n - 1)));
  const seen = strike(land, eye, aspect, points);

  // The longest run of looks that fell on dry land.
  let first = -1, last = -1;
  for (let i = 0; i < n; i++) {
    if (seen[i].kind !== 'land') continue;
    let j = i;
    while (j + 1 < n && seen[j + 1].kind === 'land') j++;
    if (first < 0 || j - i > last - first) { first = i; last = j; }
    i = j;
  }
  if (first < 0) return { fit: false, seen, why: seen.some((s) => s.kind === 'sea') ? 'The sea cannot be cut. Not yet' : 'Draw the cut across the land' };

  // Each end more nearly: the last of the land before the look next to it, which fell off it.
  const ends = [[first, first - 1], [last, last + 1]].map(([on, off]) => (off < 0 || off >= n ? null : { on, off }));
  const finer = ends.flatMap((e) => (e ? Array.from({ length: STROKE.edge }, (_, k) => between(points[e.on], points[e.off], (k + 1) / (STROKE.edge + 1))) : []));
  const more = finer.length ? strike(land, eye, aspect, finer) : [];
  const end = ends.map((e, which) => {
    const hit = seen[which ? last : first];
    if (!e) return { hit, beyond: null };
    const at = more.slice(ends[0] && which ? STROKE.edge : 0).slice(0, STROKE.edge);
    let best = hit;
    for (const m of at) { if (m.kind !== 'land') break; best = m; }
    return { hit: best, beyond: seen[e.off].kind };
  });
  let from = end[0].hit, to = end[1].hit;

  // Which way the cut runs over the ground. Two ends on the same spot (a stroke straight away
  // from the eye up a wall) run the way the eye looks.
  let wx = to.at[0] - from.at[0], wz = to.at[1] - from.at[1], l = Math.hypot(wx, wz);
  if (l < 12) {
    const d = lookThrough(eye, aspect, between(a, b, 0.5));
    wx = d[0]; wz = d[2]; l = Math.hypot(wx, wz) || 1;
  }
  wx /= l; wz /= l;

  // An end the stroke left by the sky is on a skyline. It is carried on over it until the
  // ground has come back down to the height of the other end.
  const carry = (it, other, sx, sz) => {
    const way = [];
    for (let s = 8; s <= STROKE.carry; s += 8) way.push([it.at[0] + sx * s, it.at[1] + sz * s]);
    const g = land.query(way, 4, true);
    let lowest = 0;
    for (let i = 0; i < way.length; i++) {
      if (g[i].h < STROKE.dry) break;
      if (g[i].h <= other.y - STROKE.past) return { at: way[i], y: g[i].h };
      if (g[i].h < g[lowest].h) lowest = i;
    }
    return g[lowest].h >= STROKE.dry && g[lowest].h < it.y - STROKE.fall ? { at: way[lowest], y: g[lowest].h } : null;
  };
  const carried = [false, false];
  if (end[1].beyond === 'sky') { const on = carry(to, from, wx, wz); if (on) { to = on; carried[1] = true; } }
  if (end[0].beyond === 'sky') { const on = carry(from, to, -wx, -wz); if (on) { from = on; carried[0] = true; } }

  // No shorter and no longer than a cut may be: a flick is drawn out about its middle, and a
  // stroke across the whole country stops where one cut must.
  let p = [...from.at], q = [...to.at];
  const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (length < CLEAVE.shortest) {
    const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2, h = CLEAVE.shortest / 2 + 0.5;
    p = [mx - wx * h, mz - wz * h];
    q = [mx + wx * h, mz + wz * h];
  } else if (length > CLEAVE.longest) {
    q = [p[0] + wx * (CLEAVE.longest - 1), p[1] + wz * (CLEAVE.longest - 1)];
  }
  return { fit: true, from: p, to: q, carried, seen };
}
