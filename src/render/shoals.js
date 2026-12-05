import { boxVisible, clamp, smoothstep } from '../core/math.js';
import { buildOarfish } from './oarfish.js';

// The same cell produces the same animals when the dolphin returns to it.
// Each shoal shares a course. Individual fins, ranks, and escape turns have their own phase.
export const pelagicKinds = { bannerfish: 5, trevally: 20, lanternfish: 21, oarfish: 22 };
export const distantSchools = {
  bannerfish: 'bannerfishFar',
  trevally: 'trevallyFar',
  lanternfish: 'lanternfishFar',
};
const TAU = Math.PI * 2;
const fract = n => n - Math.floor(n);

// Reusable contiguous Float32Array slabs eliminate per-patch GC churn while sprinting.
const INITIAL_POOL_FLOATS = 32768;

function ensureShoalPool(sea) {
  let pool = sea.shoalPool;
  if (!pool) {
    pool = sea.shoalPool = {
      place: new Float32Array(INITIAL_POOL_FLOATS),
      shape: new Float32Array(INITIAL_POOL_FLOATS),
      offset: 0,
      freeStrokes: [],
    };
  }
  return pool;
}

export function resetShoalPool(sea) {
  if (sea.shoalPool) sea.shoalPool.offset = 0;
}

function allocSchoolBuffers(sea, count) {
  const pool = ensureShoalPool(sea);
  if (sea.schools.length === 0) pool.offset = 0;
  const need = count * 4;
  if (pool.offset + need > pool.place.length) {
    // Grow backing slab cleanly without aliasing previously handed-out views in this patch.
    const nextCap = Math.max(pool.place.length * 2, need * 4);
    pool.place = new Float32Array(nextCap);
    pool.shape = new Float32Array(nextCap);
    pool.offset = 0;
  }
  const start = pool.offset;
  pool.offset += need;
  return {
    place: pool.place.subarray(start, start + need),
    shape: pool.shape.subarray(start, start + need),
  };
}

function takeStrokeBuffer(sea, floats) {
  const free = ensureShoalPool(sea).freeStrokes;
  for (let i = free.length - 1; i >= 0; i--) {
    if (free[i].length >= floats) {
      const buf = free.splice(i, 1)[0];
      buf.fill(0, 0, floats);
      return buf;
    }
  }
  return new Float32Array(floats);
}

function releaseStrokeBuffer(sea, buf) {
  if (!buf) return;
  const free = ensureShoalPool(sea).freeStrokes;
  if (free.length < 32) free.push(buf);
}

function path(school, time, night) {
  const banner = school.kind === 'bannerfish', width = banner ? 4.8 : 8.4;
  const variant = Math.abs(school.tint), breadth = width * (1.25 + variant);
  const t = time * (banner ? 0.14 : 0.19) + school.course;
  const baseY = school.migrates ? school.y + (-7 - 11 * variant - school.y) * night : school.y;
  return {
    x: school.x + width * Math.sin(t),
    y: baseY + 1.4 * Math.sin(1.72 * t + variant),
    z: school.z + breadth * Math.sin(2 * t) * 0.48,
    vx: width * Math.cos(t),
    vz: breadth * Math.cos(2 * t) * 0.96,
    t, time,
  };
}

// Match the undisturbed formation in SHOAL_VS at the predicted crossing. Each
// fish chooses its side just once, before the nose reaches its rank.
function rankPosition(school, course, i) {
  const rank = fract((i + 0.5) * 0.618034);
  const theta = i * 2.4 + school.course + school.shape[4 * i + 1];
  if (school.tint < 0) {
    const h = 2 * fract((i + 0.5) * 0.414214) - 1;
    const radius = (3.3 + 3.3 * rank) * Math.sqrt(1 - h * h);
    const angle = theta + course.time * 0.48;
    return [course.x + radius * Math.cos(angle), course.y + h * 3.9, course.z + radius * Math.sin(angle)];
  }
  const banner = school.kind === 'bannerfish', along = (2 * rank - 1) * (banner ? 4.3 : 8.8);
  const width = (0.62 + Math.sin(rank * Math.PI)) * (banner ? 2.6 : 3.4)
    * Math.sqrt(0.09 + 0.91 * fract(i * 0.754878 + Math.abs(school.tint)));
  const sideways = Math.cos(theta + course.t * 0.8) * width, length = Math.hypot(course.vx, course.vz) || 1;
  return [
    course.x + (course.vx * along + course.vz * sideways) / length,
    course.y + Math.sin(theta + course.t) * width * 0.74,
    course.z + (course.vz * along - course.vx * sideways) / length,
  ];
}

function encounter(sea, school, center, frame, swimmer, forward, side, up) {
  const [x, y, z] = swimmer.pos;
  const dx = center.x - x, dy = center.y - y, dz = center.z - z;
  const along = dx * forward[0] + dy * forward[1] + dz * forward[2];
  const speed = Math.max(6, swimmer.speed), reach = speed * 0.85;
  if (along < -7 || along > reach + 8 || dx * dx + dy * dy + dz * dz - along * along > 19 * 19) return null;

  const now = frame.uTime, crossing = now + clamp(along / speed, 0, 1.2);
  const course = path(school, crossing, frame.uNight);
  let strokes = null, until = now + 0.14;
  for (let i = 0; i < school.count; i++) {
    const [fx, fy, fz] = rankPosition(school, course, i);
    const rx = fx - x, ry = clamp(fy, Math.min(-1.45, sea.land.heightAt(fx, fz) + 1), -0.7) - y, rz = fz - z;
    const lead = (rx * forward[0] + ry * forward[1] + rz * forward[2]) / speed;
    if (lead < -0.26) continue;

    const across = rx * side[0] + rz * side[2];
    const above = rx * up[0] + ry * up[1] + rz * up[2];
    const strength = 4.2 * (1 - smoothstep(1.3, 9.5, Math.hypot(across, above)));
    if (strength < 0.025) continue;
    const phase = school.shape[i * 4 + 1];
    const lateral = (across + 0.45 * Math.sin(phase) < 0 ? -1 : 1) * (1.1 + Math.abs(across));
    const lift = above * 0.65 + Math.sin(phase + 0.9) * 0.45;
    const magnitude = strength / Math.hypot(lateral, lift);
    const onset = now + Math.max(0, lead - 0.70 + 0.07 * Math.sin(phase));
    strokes ??= takeStrokeBuffer(sea, school.count * 4);
    strokes[i * 4] = (side[0] * lateral + up[0] * lift) * magnitude;
    strokes[i * 4 + 1] = up[1] * lift * magnitude;
    strokes[i * 4 + 2] = (side[2] * lateral + up[2] * lift) * magnitude;
    strokes[i * 4 + 3] = onset;
    until = Math.max(until, onset + 2.5);
  }
  return { strokes, until };
}

export function plantShoal(
  sea,
  kind,
  x,
  y,
  z,
  scale,
  course,
  rng,
  count,
  { milling = false, migrates = false } = {},
) {
  const tint = (milling ? -1 : 1) * rng.range(0.12, 0.94);
  const { place, shape } = allocSchoolBuffers(sea, count);
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    place[o] = x;
    place[o + 1] = y;
    place[o + 2] = z;
    place[o + 3] = scale * rng.range(0.79, 1.16);
    shape[o] = migrates ? -i - 1 : i;
    shape[o + 1] = rng() * TAU;
    shape[o + 2] = course;
    shape[o + 3] = tint;
  }
  const key = [x, y, z].join(',');
  sea.schools.push({
    key,
    kind,
    x,
    y,
    z,
    course,
    tint,
    place,
    shape,
    count,
    migrates,
    batch: null,
    strokes: null,
    far: sea.previousSchoolLod.get(key),
  });
}

export function updateSchools(sea, frame, patchChanged, swimmer) {
  const [cx, cy, cz] = frame.uCamPos;
  const { yaw, pitch } = swimmer;
  const sy = Math.sin(yaw), cyaw = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  const forward = [sy * cp, sp, -cyaw * cp], side = [cyaw, 0, sy], up = [-sy * sp, cp, cyaw * sp];
  const reactions = sea.schoolEncounters ??= new Map();
  for (const [key, entry] of reactions) {
    if (entry.until < frame.uTime) {
      releaseStrokeBuffer(sea, entry.strokes);
      reactions.delete(key);
    }
  }
  let changed = patchChanged;
  for (const school of sea.schools) {
    const { kind } = school, banner = kind === 'bannerfish';
    // The paths also appear in SHOAL_VS. Bound the whole formation, including the
    // 4.3 m escape response and fin tips. Rocky cliffs can push a fish up as far as the surface.
    const center = path(school, frame.uTime, frame.uNight), { x, y, z } = center;
    let reaction = reactions.get(school.key);
    if (!reaction) {
      reaction = encounter(sea, school, center, frame, swimmer, forward, side, up);
      if (reaction) reactions.set(school.key, reaction);
    }
    const strokes = reaction?.strokes || null;
    if (strokes !== school.strokes) changed = true;
    school.strokes = strokes;
    const r = banner ? 12 : 17,
      dx = x - cx,
      dz = z - cz;
    let batch = null;
    if (boxVisible(sea.viewPlanes, dx - r, y - 11 - cy, dz - r, dx + r, 2.5 - cy, dz + r)) {
      const threshold = school.far === undefined ? 40 : school.far ? 36 : 44;
      let far = dx * dx + dz * dz > threshold * threshold;
      if (!far) {
        const dy = Math.max(y, Math.min(-1.45, sea.land.heightAt(x, z) + 1)) - cy;
        far = dx * dx + dy * dy + dz * dz > threshold * threshold;
      }
      school.far = far;
      batch = far ? distantSchools[kind] : kind;
    }
    if (school.batch !== batch) changed = true;
    school.batch = batch;
  }
  if (!changed) return;
  for (const g of sea.schoolGroups) g.n = 0;
  for (const s of sea.schools) {
    if (!s.batch) continue;
    const g = sea.groups[s.batch],
      count = Math.min(s.count, g.max - g.n);
    if (!count) continue;
    const offset = g.n * 4;
    g.place.set(count === s.count ? s.place : s.place.subarray(0, count * 4), offset);
    g.shape.set(count === s.count ? s.shape : s.shape.subarray(0, count * 4), offset);
    if (s.strokes) g.strokes.set(s.strokes.subarray(0, count * 4), offset);
    else g.strokes.fill(0, offset, offset + count * 4);
    g.n += count;
  }
  for (const g of sea.schoolGroups) {
    if (!g.n) continue;
    g.model.update(2, g.place.subarray(0, g.n * 4));
    g.model.update(3, g.shape.subarray(0, g.n * 4));
    g.model.update(5, g.strokes.subarray(0, g.n * 4));
  }
}

// A laterally compressed reef browser, a muscular silver jack, a luminous midwater
// shoaler all need readable profiles even in silhouette.
// Sections run from the tail to the snout as [length, half-width, half-height, lift].
const sections = {
  bannerfish: [
    [-0.58, 0.033, 0.055, 0],
    [-0.35, 0.09, 0.19, 0.02],
    [-0.15, 0.145, 0.34, 0.03],
    [0.09, 0.16, 0.38, 0.045],
    [0.28, 0.125, 0.25, 0.02],
    [0.4, 0.081, 0.125, -0.018],
    [0.54, 0.019, 0.035, -0.047],
  ],
  trevally: [
    [-0.87, 0.025, 0.047, 0],
    [-0.67, 0.048, 0.08, 0.01],
    [-0.41, 0.11, 0.16, 0.022],
    [-0.04, 0.164, 0.24, 0.03],
    [0.28, 0.157, 0.23, 0.025],
    [0.56, 0.115, 0.15, 0.01],
    [0.76, 0.02, 0.048, -0.023],
  ],
  lanternfish: [
    [-0.53, 0.025, 0.037, 0.01],
    [-0.35, 0.051, 0.072, 0.015],
    [-0.04, 0.102, 0.13, 0.012],
    [0.21, 0.12, 0.158, 0.01],
    [0.39, 0.09, 0.112, 0],
    [0.48, 0.029, 0.055, -0.018],
  ],
};

function blade(m, path, colour, edge) {
  let prev;
  for (const [x, y, z, wx, wy, wz] of path) {
    const row = [m.point([x, y, z], colour), m.point([x + wx, y + wy, z + wz], edge)];
    if (prev) m.quad(prev[0], prev[1], row[1], row[0]);
    prev = row;
  }
}

export function buildFish(m, kind, reduced = false) {
  if (kind === 'oarfish') return buildOarfish(m);
  const banner = kind === 'bannerfish',
    lantern = kind === 'lanternfish';
  const spine = sections[kind],
    sides = reduced ? 8 : 14,
    rows = [];
  const pearly = [0.68, 0.77, 0.73, 0],
    gold = [0.96, 0.64, 0.065, 0];
  const fin = banner ? gold : lantern ? [0.09, 0.19, 0.24, 0] : [0.23, 0.35, 0.38, 0];
  const edge = banner ? [0.93, 0.86, 0.63, 0] : [0.58, 0.67, 0.62, 0];
  const n = reduced ? (banner ? 12 : 8) : banner ? 25 : 16;
  const first = spine[0][0],
    last = spine.at(-1)[0];
  let k = 0;
  for (let j = 0; j <= n; j++) {
    const z = first + ((last - first) * j) / n;
    while (k < spine.length - 2 && spine[k + 1][0] < z) k++;
    const a = spine[k],
      b = spine[k + 1],
      t = (z - a[0]) / (b[0] - a[0]);
    const w = a[1] + (b[1] - a[1]) * t,
      h = a[2] + (b[2] - a[2]) * t,
      lift = a[3] + (b[3] - a[3]) * t;
    const ring = [];
    for (let i = 0; i < sides; i++) {
      const v = (TAU * i) / sides,
        up = Math.sin(v),
        x = w * Math.cos(v),
        y = lift + h * up;
      let col = pearly;
      if (banner) {
        const line = z + 0.26 * y - 0.52 * y * y;
        col =
          (line > -0.11 && line < 0.067) || (line > 0.22 && line < 0.34)
            ? [0.028, 0.046, 0.07, 0]
            : line < -0.16
              ? gold
              : [0.93, 0.96, 0.85, 0];
      } else if (lantern) {
        col =
          up > 0.34 ? [0.042, 0.095, 0.16, 0] : up < -0.6 ? [0.28, 0.44, 0.48, 0] : [0.11, 0.24, 0.34, 0];
      } else {
        col =
          up > 0.6
            ? [0.065, 0.22, 0.26, 0]
            : up > 0.12
              ? [0.18, 0.45, 0.49, 0]
              : up > -0.2
                ? [0.67, 0.72, 0.49, 0]
                : pearly;
      }
      ring.push(m.point([x, y, z], col));
    }
    if (rows.length) {
      const old = rows.at(-1);
      for (let i = 0; i < sides; i++) m.quad(old[i], old[(i + 1) % sides], ring[(i + 1) % sides], ring[i]);
    }
    rows.push(ring);
  }
  for (let i = 1; i < sides - 1; i++) {
    m.tri(rows[0][0], rows[0][i + 1], rows[0][i]);
    m.tri(rows[n][0], rows[n][i], rows[n][i + 1]);
  }
  const tailZ = first,
    tail = lantern ? 0.17 : banner ? 0.21 : 0.34;
  for (const side of [-1, 1])
    blade(
      m,
      [
        [0, 0, tailZ, 0, 0.04 * side, 0.05],
        [0, tail * 0.42 * side, tailZ - 0.11, 0, 0.06 * side, -0.05],
        [0, tail * side, tailZ - (banner ? 0.2 : 0.36), 0, 0.014 * side, -0.03],
      ],
      fin,
      edge,
    );
  if (banner) {
    blade(
      m,
      [
        [0, 0.23, 0.1, 0, 0.015, -0.26],
        [0, 0.53, -0.06, 0, 0.04, -0.23],
        [0, 0.67, -0.36, 0, 0.045, -0.16],
        [0, 0.69, -0.65, 0, 0.025, -0.08],
        [0, 0.67, -0.85, 0, 0.012, -0.01],
      ],
      pearly,
      [0.95, 0.98, 0.85, 0],
    );
    blade(
      m,
      [
        [0, -0.28, 0.04, 0, 0, -0.18],
        [0, -0.37, -0.17, 0, 0.03, -0.12],
        [0, -0.32, -0.39, 0, 0.01, -0.01],
      ],
      fin,
      edge,
    );
  } else {
    blade(
      m,
      [
        [0, 0.12, 0.15, 0, 0, -0.23],
        [0, lantern ? 0.23 : 0.37, -0.15, 0, -0.08, -0.1],
        [0, 0.12, -0.41, 0, 0, -0.07],
      ],
      fin,
      edge,
    );
  }
  const eye = banner
    ? [0.122, 0.06, 0.28, 0.044]
    : lantern
      ? [0.106, 0.04, 0.3, 0.06]
      : [0.107, 0.055, 0.56, 0.047];
  for (const side of [-1, 1]) {
    const [x, y, z, r] = eye;
    // A pair of triangles per photophore preserves the dotted line of light in the
    // distance. The pupil and the fine pectorals fall below a pixel at this range.
    if (reduced) {
      if (lantern)
        for (let j = 0; j < 7; j++) {
          const t = j / 6,
            bend = Math.sin(Math.PI * t);
          const x = (0.066 + 0.038 * bend) * side,
            y = -0.055 - 0.035 * bend,
            z = -0.28 + 0.52 * t;
          const glow = [0.34, 0.89, 0.91, 2.6];
          m.quad(
            m.point([x, y + 0.024, z], glow),
            m.point([x, y, z + 0.025], glow),
            m.point([x, y - 0.024, z], glow),
            m.point([x, y, z - 0.025], glow),
          );
        }
      continue;
    }
    m.ellipsoid(
      [x * side, y, z],
      [r * 0.45, r, r],
      () => (lantern ? [0.56, 0.81, 0.78, 0.18] : [0.73, 0.68, 0.36, 0]),
      4,
      8,
    );
    m.ellipsoid(
      [(x + r * 0.32) * side, y, z + 0.005],
      [r * 0.32, r * 0.73, r * 0.72],
      () => [0.012, 0.021, 0.032, 0],
      4,
      8,
    );
    blade(
      m,
      [
        [0.12 * side, 0.0, 0.12, 0, 0.026, 0.07],
        [0.23 * side, -0.095, -0.04, 0, 0.028, 0.06],
        [0.26 * side, -0.11, -0.16, 0, 0.008, 0.02],
      ],
      fin,
      edge,
    );
    if (lantern)
      for (let j = 0; j < 7; j++) {
        const t = j / 6,
          x = (0.058 + 0.038 * Math.sin(Math.PI * t)) * side;
        m.ellipsoid(
          [x, -0.055 - 0.035 * Math.sin(Math.PI * t), -0.28 + 0.52 * t],
          [0.021, 0.02, 0.021],
          () => [0.34, 0.89, 0.91, 2.6],
          3,
          5,
        );
      }
  }
  // Fish flash as their flanks turn. Smooth the body while keeping separate fins crisp.
  const normals = new Float32Array(m.pos.length);
  for (let i = 0; i < m.idx.length; i += 3) {
    const ia = m.idx[i] * 3,
      ib = m.idx[i + 1] * 3,
      ic = m.idx[i + 2] * 3;
    const bx = m.pos[ib] - m.pos[ia],
      by = m.pos[ib + 1] - m.pos[ia + 1],
      bz = m.pos[ib + 2] - m.pos[ia + 2];
    const cx = m.pos[ic] - m.pos[ia],
      cy = m.pos[ic + 1] - m.pos[ia + 1],
      cz = m.pos[ic + 2] - m.pos[ia + 2];
    for (const ix of [ia, ib, ic]) {
      normals[ix] += by * cz - bz * cy;
      normals[ix + 1] += bz * cx - bx * cz;
      normals[ix + 2] += bx * cy - by * cx;
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (length > 1e-7) {
      normals[i] /= length;
      normals[i + 1] /= length;
      normals[i + 2] /= length;
    } else normals[i + 1] = 1;
  }
  m.normal = normals;
}
