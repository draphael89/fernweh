// The spine of the blade: one stroke of the mouse across the picture becomes one rend record
// holding every medium it crossed (sea, land, sky) in draw order, one force from the hand, and
// the cutting sheet through the eye and the two ends. Land runs go to the planner
// (src/world/cleave.js); sea and sky runs go to their own fields.
import { lookThrough, strike, fitLandRun, STROKE } from './stroke.js';
import { CLOUD_BASE, CLOUD_TOP } from '../render/renderer.js';

export const REND = {
  force: {
    min: 0.55,          // lightest slow stroke; never makes a crest split shallow
    base: 1.0,          // default when no draw duration is supplied (e.g. direct API call)
    max: 1.75,          // long, fast swipe across the frame
    refLen: 0.42,       // stroke length in picture heights that reads as full force
    refSpeed: 1.4,      // picture heights per second that reads as full force
  },
  crackSpeed: 2400,     // metres per second the break front travels along a land split
  seaSpeed: 2000,       // metres per second along the sea
  skySpeed: 5500,       // metres per second across the cloud layer
  seaReach: 8000,       // farthest sea cut distance from the eye, m
  skyReach: 34000,      // farthest cloud rift distance from the eye, m
  skyMinLen: 180,       // shortest cloud rift length, m
  skyMaxLen: 14000,     // longest cloud rift length, m
  seaMinLen: 60,        // shortest sea parting length, m
  seaMaxLen: 4200,      // longest sea parting length, m
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const between = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

// How hard the stroke was drawn: one number from stroke length and hand speed.
export function strokeForce(a, b, aspect, durationSec = null) {
  const lenH = Math.hypot((b[0] - a[0]) * aspect, b[1] - a[1]);
  if (durationSec == null) return REND.force.base;
  const dt = Math.max(durationSec, 0.04);
  const speedH = lenH / dt;
  const lenTerm = clamp(lenH / REND.force.refLen, 0.4, 1.85);
  const spdTerm = clamp(speedH / REND.force.refSpeed, 0.45, 1.9);
  return clamp(0.45 * lenTerm + 0.55 * spdTerm, REND.force.min, REND.force.max);
}

// The cutting sheet: the plane through the eye and the two rays at `a` and `b`.
export function bladePlane(eye, aspect, a, b) {
  const ra = lookThrough(eye, aspect, a), rb = lookThrough(eye, aspect, b);
  const n = cross(ra, rb), l = Math.hypot(n[0], n[1], n[2]);
  return { ra, rb, normal: l > 1e-6 ? [n[0] / l, n[1] / l, n[2] / l] : [0, 1, 0] };
}

// Where a view ray meets a horizontal plane `y = level`, capped at `maxDist` metres.
function rayAtY(eye, ray, level, maxDist) {
  const dy = level - eye.pos[1];
  if (ray[1] * dy <= 1e-4) return null;
  const t = dy / ray[1];
  if (t <= 2 || t > maxDist) return null;
  return { at: [eye.pos[0] + ray[0] * t, eye.pos[2] + ray[2] * t], y: level, t };
}

// One stroke turned into an ordered rend record across sea, land and sky.
// `opts`: { force, duration, allowSea, allowSky, allowBreach }
export function buildRend(land, eye, aspect, a, b, opts = {}) {
  const force = opts.force ?? strokeForce(a, b, aspect, opts.duration ?? null);
  const plane = bladePlane(eye, aspect, a, b);
  const n = STROKE.looks;
  const points = Array.from({ length: n }, (_, k) => between(a, b, k / (n - 1)));
  const seen = strike(land, eye, aspect, points);

  // Partition the looks along the stroke into contiguous runs by medium, in draw order.
  const rawRuns = [];
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && seen[j + 1].kind === seen[i].kind) j++;
    rawRuns.push({ medium: seen[i].kind, i0: i, i1: j, u0: i / (n - 1), u1: j / (n - 1) });
    i = j + 1;
  }

  const runs = [];
  let landRun = null;
  const cloudMid = (opts.cloudBase ?? CLOUD_BASE) + ((opts.cloudTop ?? CLOUD_TOP) - (opts.cloudBase ?? CLOUD_BASE)) * 0.35;

  for (const r of rawRuns) {
    if (r.medium === 'land') {
      const fitted = fitLandRun(land, eye, aspect, points, seen, r.i0, r.i1, { allowBreach: !!opts.allowBreach });
      if (fitted.fit) {
        const entry = {
          medium: 'land', u0: r.u0, u1: r.u1,
          from: fitted.from, to: fitted.to,
          carried: fitted.carried, crossedCrest: fitted.crossedCrest,
          crest: fitted.crest, crestH: fitted.crestH,
          shore: fitted.shore,
        };
        runs.push(entry);
        // Keep the longest land run as the primary land target for legacy callers.
        if (!landRun || Math.hypot(entry.to[0] - entry.from[0], entry.to[1] - entry.from[1]) > Math.hypot(landRun.to[0] - landRun.from[0], landRun.to[1] - landRun.from[1])) {
          landRun = entry;
        }
      }
    } else if (r.medium === 'sea') {
      const s0 = seen[r.i0], s1 = seen[r.i1];
      let p0 = s0.at, p1 = s1.at;
      if (!p0 || !p1) {
        const h0 = rayAtY(eye, lookThrough(eye, aspect, points[r.i0]), 0, REND.seaReach);
        const h1 = rayAtY(eye, lookThrough(eye, aspect, points[r.i1]), 0, REND.seaReach);
        p0 = p0 || h0?.at; p1 = p1 || h1?.at;
      }
      if (p0 && p1) {
        let dx = p1[0] - p0[0], dz = p1[1] - p0[1], len = Math.hypot(dx, dz);
        if (len < REND.seaMinLen) {
          const dir = cross(plane.normal, [0, 1, 0]);
          const dl = Math.hypot(dir[0], dir[2]);
          if (dl > 1e-3) { dx = dir[0] / dl; dz = dir[2] / dl; }
          else {
            const midRay = lookThrough(eye, aspect, between(points[r.i0], points[r.i1], 0.5));
            const ml = Math.hypot(midRay[0], midRay[2]) || 1;
            dx = midRay[0] / ml; dz = midRay[2] / ml;
          }
          const mx = (p0[0] + p1[0]) * 0.5, mz = (p0[1] + p1[1]) * 0.5;
          p0 = [mx - dx * REND.seaMinLen * 0.5, mz - dz * REND.seaMinLen * 0.5];
          p1 = [mx + dx * REND.seaMinLen * 0.5, mz + dz * REND.seaMinLen * 0.5];
        } else if (len > REND.seaMaxLen) {
          p1 = [p0[0] + dx / len * REND.seaMaxLen, p0[1] + dz / len * REND.seaMaxLen];
        }
        runs.push({ medium: 'sea', u0: r.u0, u1: r.u1, from: [...p0], to: [...p1], scrA: points[r.i0], scrB: points[r.i1] });
      }
    } else if (r.medium === 'sky') {
      const pa = points[r.i0], pb = points[r.i1];
      const ra = lookThrough(eye, aspect, pa), rb = lookThrough(eye, aspect, pb);
      const ha = rayAtY(eye, ra, cloudMid, REND.skyReach);
      const hb = rayAtY(eye, rb, cloudMid, REND.skyReach);
      let from = ha?.at || null, to = hb?.at || null;
      // If one or both ends look below the cloud base or near the horizon, project onto the
      // sky dome / cloud layer at a clamped range along the ray's horizontal bearing.
      if (!from || !to) {
        const proj = (ray) => {
          const h = rayAtY(eye, ray, cloudMid, REND.skyReach);
          if (h) return h.at;
          const reach = 12000;
          return [eye.pos[0] + ray[0] * reach, eye.pos[2] + ray[2] * reach];
        };
        from = from || proj(ra);
        to = to || proj(rb);
      }
      let dx = to[0] - from[0], dz = to[1] - from[1], len = Math.hypot(dx, dz);
      if (len < REND.skyMinLen) {
        const dir = unit([rb[0] - ra[0], 0, rb[2] - ra[2]]);
        const mx = (from[0] + to[0]) * 0.5, mz = (from[1] + to[1]) * 0.5;
        from = [mx - dir[0] * REND.skyMinLen * 0.5, mz - dir[2] * REND.skyMinLen * 0.5];
        to = [mx + dir[0] * REND.skyMinLen * 0.5, mz + dir[2] * REND.skyMinLen * 0.5];
      } else if (len > REND.skyMaxLen) {
        to = [from[0] + dx / len * REND.skyMaxLen, from[1] + dz / len * REND.skyMaxLen];
      }
      runs.push({
        medium: 'sky', u0: r.u0, u1: r.u1, from, to,
        scrA: pa, scrB: pb, rayA: ra, rayB: rb,
        planeNormal: plane.normal,
        inLayer: !!(ha || hb),
      });
    }
  }

  return {
    eye: { pos: [...eye.pos], forward: [...eye.forward], right: [...(eye.right || [1, 0, 0])], up: [...eye.up], fov: eye.fov },
    aspect, a: [...a], b: [...b], force, planeNormal: plane.normal,
    runs, seen, landRun,
  };
}
