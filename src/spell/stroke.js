// From a stroke of the mouse across the picture to the line a cut is laid along
// (src/spell/sandbox.js, src/spell/rend.js). A stroke that crosses a crest splits the mountain
// from root to root wherever on the flank the hand began: both ends are carried outward and
// downhill to the mountain's feet (or the shore). A stroke that stays on one face lies where
// it was drawn and digs a canyon there.
import { CLEAVE } from '../world/cleave.js';

export const STROKE = {
  reach: 12000,     // how far off the land may lie and still be struck, m
  dry: 2.5,         // ground lower than this is the sea's, m
  looks: 24,        // how many times a stroke is looked along
  edge: 8,          // and how many more between the last look on the land and the first off it
  carry: 2400,      // how far outward from a crest each end is walked looking for the mountain's foot, m
  step: 16,         // spacing along the root-finding profile, m
  crestGap: 28,     // interior rise above both stroke ends that counts as crossing a crest, m
  climbStop: 30,    // minimum uphill climb past a valley floor before stopping the downhill walk, m
  climbShare: 0.08, // or this share of the descent from the crest
  flatRun: 220,     // metres with no further descent that count as reaching a valley floor, m
  flatDrop: 10,     // minimum further drop inside flatRun to keep walking downhill, m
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

// Walk outward from a ridge crest along (wx, wz) in both directions to find both mountain feet
// (where the slope bottoms out before climbing another hill, flattens into a valley, or meets the shore).
function walkToRoots(land, anchor, wx, wz, spanMin, spanMax, exitedSky, allowBreach) {
  const step = STROKE.step;
  const sLo = Math.floor((spanMin - STROKE.carry) / step) * step;
  const sHi = Math.ceil((spanMax + STROKE.carry) / step) * step;
  const count = Math.round((sHi - sLo) / step) + 1;
  const pts = [];
  for (let i = 0; i < count; i++) {
    const s = sLo + i * step;
    pts.push([anchor[0] + wx * s, anchor[1] + wz * s]);
  }
  const hs = land.query(pts, 4, true).map((g) => g.h);
  const idxOf = (s) => Math.min(count - 1, Math.max(0, Math.round((s - sLo) / step)));

  // Locate the crest crossed by the stroke.
  let cLo, cHi;
  if (exitedSky) {
    // A stroke exiting over a skyline: the true crest sits near the skyline point (anchor, s = 0),
    // occasionally a little past the visible rim due to perspective. Symmetric for up or down strokes.
    cLo = idxOf(-280);
    cHi = idxOf(280);
  } else {
    cLo = idxOf(spanMin);
    cHi = idxOf(spanMax);
  }
  let crestI = cLo;
  for (let i = cLo; i <= cHi; i++) if (hs[i] > hs[crestI]) crestI = i;
  const crestH = hs[crestI];
  const hStart = hs[idxOf(spanMin)], hEnd = hs[idxOf(spanMax)];
  const crossedCrest = exitedSky || (crestH - Math.max(hStart, hEnd) >= STROKE.crestGap);
  if (!crossedCrest) return { crossedCrest: false, crest: pts[crestI], crestH };

  const walk = (dir) => {
    let lowI = crestI, lowH = crestH;
    let lastDropI = crestI, lastDropH = crestH;
    const flatSteps = Math.round(STROKE.flatRun / step);
    const maxSteps = Math.round(STROKE.carry / step);
    for (let k = 1; k <= maxSteps; k++) {
      const i = crestI + dir * k;
      if (i < 0 || i >= count) break;
      const h = hs[i];
      if (h <= STROKE.dry) {
        if (allowBreach) {
          // Step slightly past the shoreline into shallow water so the sea can flood straight in.
          const wetI = Math.min(count - 1, Math.max(0, i + dir * 2));
          return { i: wetI, at: pts[wetI], h: hs[wetI], shore: true };
        }
        // Keep the mouth on the last dry ground right above the shore.
        const dryI = Math.min(count - 1, Math.max(0, i - dir));
        const useI = hs[dryI] >= STROKE.dry ? dryI : lowI;
        return { i: useI, at: pts[useI], h: hs[useI], shore: true };
      }
      if (h < lowH) {
        if (lastDropH - h >= STROKE.flatDrop) { lastDropI = i; lastDropH = h; }
        lowH = h;
        lowI = i;
      }
      const drop = crestH - lowH;
      const rise = h - lowH;
      if (drop >= 75 && rise >= Math.max(STROKE.climbStop, STROKE.climbShare * drop)) break;
      if (drop >= 110 && Math.abs(i - lastDropI) >= flatSteps) break;
    }
    return { i: lowI, at: pts[lowI], h: lowH, shore: false };
  };

  let f1 = walk(-1), f2 = walk(1);
  // If one side climbed straight into a high plateau rather than dropping, still include the stroke's own span.
  let sA = sLo + f1.i * step, sB = sLo + f2.i * step;
  const sCrest = sLo + crestI * step;
  // Cap total length symmetrically about the crest so wide ranges stay within CLEAVE.longest.
  if (sB - sA > CLEAVE.longest - 2) {
    const halfMax = (CLEAVE.longest - 2) / 2;
    sA = Math.max(sA, sCrest - halfMax);
    sB = Math.min(sB, sCrest + halfMax);
  }
  const atS = (s) => [anchor[0] + wx * s, anchor[1] + wz * s];
  return {
    crossedCrest: true,
    from: atS(sA), to: atS(sB),
    crest: pts[crestI], crestH,
    shore: [f1.shore, f2.shore],
    carried: [sA < spanMin - 8, sB > spanMax + 8],
  };
}

// Fit a single contiguous land run [first..last] of `seen` to a world line, carrying both ends
// to the mountain's roots whenever the stroke crossed a crest.
export function fitLandRun(land, eye, aspect, points, seen, first, last, { allowBreach = false } = {}) {
  const n = seen.length;
  // Refine each boundary where the run leaves dry land.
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

  // Which way the cut runs over the ground. For short runs on a steep face, take the horizontal
  // bearing of the stroke's ray through the skyline so strokes begun at any height share one line.
  let wx = to.at[0] - from.at[0], wz = to.at[1] - from.at[1], l = Math.hypot(wx, wz);
  if (l < 45) {
    const d = lookThrough(eye, aspect, between(points[first], points[last], 0.5));
    wx = d[0]; wz = d[2]; l = Math.hypot(wx, wz) || 1;
  }
  wx /= l; wz /= l;

  const sky0 = end[0].beyond === 'sky', sky1 = end[1].beyond === 'sky';
  // Anchor on the skyline point when exiting into sky so foot, mid and crest strokes on one flank
  // share the exact same profile origin and find the exact same mountain roots.
  const anchor = sky1 ? to.at : sky0 ? from.at : [(from.at[0] + to.at[0]) * 0.5, (from.at[1] + to.at[1]) * 0.5];
  const s0 = (from.at[0] - anchor[0]) * wx + (from.at[1] - anchor[1]) * wz;
  const s1 = (to.at[0] - anchor[0]) * wx + (to.at[1] - anchor[1]) * wz;
  const spanMin = Math.min(s0, s1), spanMax = Math.max(s0, s1);

  const roots = walkToRoots(land, anchor, wx, wz, spanMin, spanMax, sky0 || sky1, allowBreach);
  let p, q, carried = [false, false], shore = [end[0].beyond === 'sea', end[1].beyond === 'sea'];
  if (roots.crossedCrest) {
    p = roots.from;
    q = roots.to;
    carried = roots.carried;
    shore = roots.shore;
  } else {
    p = [...from.at];
    q = [...to.at];
  }

  // Keep within the planner's length bounds.
  const dx = q[0] - p[0], dz = q[1] - p[1], length = Math.hypot(dx, dz);
  if (length < CLEAVE.shortest) {
    const ux = length > 1e-3 ? dx / length : wx, uz = length > 1e-3 ? dz / length : wz;
    const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2, h = CLEAVE.shortest / 2 + 0.5;
    p = [mx - ux * h, mz - uz * h];
    q = [mx + ux * h, mz + uz * h];
  } else if (length > CLEAVE.longest) {
    q = [p[0] + dx / length * (CLEAVE.longest - 1), p[1] + dz / length * (CLEAVE.longest - 1)];
  }
  return {
    fit: true, from: p, to: q, carried,
    crossedCrest: roots.crossedCrest, crest: roots.crest, crestH: roots.crestH, shore,
  };
}

// The line a stroke from `a` to `b` on the picture lays on the land. Kept for callers that only
// ask about the land (tools/blade-strokes.mjs, tools/sandbox-cast.mjs); the full multi-medium
// record lives in src/spell/rend.js.
export function fitStroke(land, eye, aspect, a, b, opts = {}) {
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

  const fitted = fitLandRun(land, eye, aspect, points, seen, first, last, opts);
  return { ...fitted, seen };
}
