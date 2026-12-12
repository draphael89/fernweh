// Shapes for the growing things. Each vertex: position (metres), normal, shade 0..1,
// material, u, v. Cards carry a uv the fragment shader cuts into leaves, needles or petals;
// floor(u) on a card is a small random id for colour variation.
import { V, TAU } from '../core/math.js';
import { createRng, noise3 } from '../core/rng.js';
import { BREEZE, shelterAt } from '../world/gust.js';
import { GROVE_STONE, GROVE_TREES, GROVE_PATH, pathDistance, gapMiss } from '../shaders/grove.js';
import { FORD_STONES, FORD_CENTRE } from '../shaders/ford.js';
import { FOLIAGE } from '../../assets/foliage.js';

// Materials; shaders/plants.js uses the same numbers.
export const MAT = {
  BARK: 0, BLOB: 1, PETAL: 2, BROAD: 3, NEEDLE: 4, FROND: 5, ROCK: 6, CAP: 7,
  FERN: 8, BLADE: 9, STEM: 10, SEED: 11, CENTRE: 12, PALE: 13, WOOD: 14, LOG: 15,
};
export const FLOATS = 10;
// Added to a material: boughs a closed wood sheds. Where the canopy is shut overhead the planting
// pass leaves them off, so the boles stand clear and there is room to ride between them.
export const LOW = 32;
// Marks everything a builder has made since `from` (a length of its data) as low boughs.
const lowBoughs = (b, from) => { for (let i = from + 7; i < b.data.length; i += FLOATS) b.data[i] += LOW; };

function builder() {
  const data = [];
  const vert = (p, n, shade, mat, u = 0, v = 0) => data.push(p[0], p[1], p[2], n[0], n[1], n[2], shade, mat, u, v);
  const tri = (a, b, c, na, nb, nc, sa, sb, sc, mat, ua = [0, 0], ub = [0, 0], uc = [0, 0]) => {
    vert(a, na, sa, mat, ua[0], ua[1]);
    vert(b, nb, sb, mat, ub[0], ub[1]);
    vert(c, nc, sc, mat, uc[0], uc[1]);
  };
  // Tapered tube along a list of [point, radius]; u runs around, v along in metres.
  const tube = (path, sides, shade, mat = MAT.BARK, shadeTop = shade) => {
    let along = 0;
    const frames = path.map(([p], k) => {
      const a = path[Math.max(k - 1, 0)][0], b = path[Math.min(k + 1, path.length - 1)][0];
      const t = V.norm(V.sub(b, a));
      const ref = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const s = V.norm(V.cross(t, ref)), q = V.cross(s, t);
      if (k) along += V.dist(p, path[k - 1][0]);
      return { s, q, t, along };
    });
    const ring = (k, j) => {
      const a = (j / sides) * TAU, f = frames[k];
      const dir = V.add(V.scale(f.s, Math.cos(a)), V.scale(f.q, Math.sin(a)));
      return { p: V.mad(path[k][0], dir, path[k][1]), n: V.norm(V.mad(dir, f.t, 0.12)), uv: [j / sides, f.along] };
    };
    for (let s = 0; s + 1 < path.length; s++) {
      const sh0 = shade + (shadeTop - shade) * (s / (path.length - 1)), sh1 = shade + (shadeTop - shade) * ((s + 1) / (path.length - 1));
      for (let i = 0; i < sides; i++) {
        const a = ring(s, i), b = ring(s, i + 1), c = ring(s + 1, i), d = ring(s + 1, i + 1);
        tri(a.p, c.p, b.p, a.n, c.n, b.n, sh0, sh1, sh0, mat, a.uv, c.uv, b.uv);
        tri(b.p, c.p, d.p, b.n, c.n, d.n, sh0, sh1, sh1, mat, b.uv, c.uv, d.uv);
      }
    }
  };
  // A flat card: centre, half-extent along `across` (u) and `along` (v), one normal for all.
  // uv: u 0..1 across (+id), v 0..1 along.
  const card = (base, along, across, n, shade, mat, id = 0, shadeTip = shade, bend = null) => {
    const a = V.mad(base, across, -1), b = V.mad(base, across, 1);
    const tip = bend ? V.add(V.add(base, along), bend) : V.add(base, along);
    const c = V.mad(tip, across, -1), d = V.mad(tip, across, 1);
    tri(a, b, c, n, n, n, shade, shade, shadeTip, mat, [id, 0], [id + 1, 0], [id, 1]);
    tri(c, b, d, n, n, n, shadeTip, shade, shadeTip, mat, [id, 1], [id + 1, 0], [id + 1, 1]);
  };
  // An arched strip through points, width per point; u across 0..1 (+id), v along 0..1.
  const strip = (pts, widths, side, normals, shades, mat, id = 0) => {
    for (let s = 0; s + 1 < pts.length; s++) {
      const v0 = s / (pts.length - 1), v1 = (s + 1) / (pts.length - 1);
      const a = V.mad(pts[s], side, -widths[s]), b = V.mad(pts[s], side, widths[s]);
      const c = V.mad(pts[s + 1], side, -widths[s + 1]), d = V.mad(pts[s + 1], side, widths[s + 1]);
      tri(a, b, c, normals[s], normals[s], normals[s + 1], shades[s], shades[s], shades[s + 1], mat, [id, v0], [id + 1, v0], [id, v1]);
      tri(c, b, d, normals[s + 1], normals[s], normals[s + 1], shades[s + 1], shades[s], shades[s + 1], mat, [id, v1], [id + 1, v0], [id + 1, v1]);
    }
  };
  // A lumpy ball. Normals lean away from `heart` so the whole shape shades softly.
  const clump = (centre, radius, squash, detail, heart, seed, mat = MAT.BLOB, rough = 0.55, flatBase = false) => {
    const t = (1 + Math.sqrt(5)) / 2;
    let verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(V.norm);
    let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let d = 0; d < detail; d++) {
      const cache = new Map();
      const mid = (a, b) => {
        const k = a < b ? `${a}_${b}` : `${b}_${a}`;
        if (!cache.has(k)) {
          cache.set(k, verts.length);
          verts.push(V.norm(V.lerp(verts[a], verts[b], 0.5)));
        }
        return cache.get(k);
      };
      faces = faces.flatMap(([a, b, c]) => {
        const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
        return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]];
      });
    }
    const placed = verts.map((v) => {
      const bump = 1 + noise3(v[0] * 2.3 + seed, v[1] * 2.3, v[2] * 2.3, seed) * rough + noise3(v[0] * 6 + seed, v[1] * 6, v[2] * 6, seed + 3) * rough * 0.25;
      const y = flatBase ? Math.max(v[1], -0.35) : v[1];
      const p = [centre[0] + v[0] * radius * bump, centre[1] + y * radius * squash * bump, centre[2] + v[2] * radius * bump];
      const n = V.norm(V.add(V.scale(v, 0.55), V.norm(V.sub(p, heart))));
      const shade = Math.max(0.28, Math.min(1, 0.62 + v[1] * 0.3 + (bump - 1) * 0.7));
      return { p, n, shade, uv: [v[0] * 3 + seed, v[2] * 3 + v[1] * 2] };
    });
    for (const [a, b, c] of faces) {
      const A = placed[a], B = placed[b], C = placed[c];
      tri(A.p, B.p, C.p, A.n, B.n, C.n, A.shade, B.shade, C.shade, mat, A.uv, B.uv, C.uv);
    }
  };
  // A crown of leaf cards scattered through an ellipsoid; normals point out of the crown.
  const leafCrown = (centre, radii, count, size, heart, rng, mat = MAT.BROAD, shell = 0.7, dim = 1) => {
    for (let i = 0; i < count; i++) {
      // Even-ish directions, pushed toward the shell.
      const y = 1 - 2 * ((i + 0.5) / count), r = Math.sqrt(1 - y * y), phi = i * 2.39996 + rng() * 0.5;
      const dir = V.norm([Math.cos(phi) * r + rng.range(-0.15, 0.15), y * 0.9 + rng.range(-0.1, 0.1), Math.sin(phi) * r + rng.range(-0.15, 0.15)]);
      const depth = shell + (1 - shell) * Math.sqrt(rng());
      const p = [centre[0] + dir[0] * radii[0] * depth, centre[1] + dir[1] * radii[1] * depth, centre[2] + dir[2] * radii[2] * depth];
      const out = V.norm(V.add(V.norm(V.sub(p, heart)), V.scale(dir, 0.6)));
      // Card plane: tilted from facing outward, so crowns look full from every side.
      const tiltRef = Math.abs(out[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      let along = V.norm(V.cross(out, tiltRef));
      const spin = rng() * TAU;
      const side0 = V.cross(out, along);
      along = V.add(V.scale(along, Math.cos(spin)), V.scale(side0, Math.sin(spin)));
      // Leaves droop: lean the twig down and outward.
      along = V.norm(V.add(along, [dir[0] * 0.5, -0.35, dir[2] * 0.5]));
      const across = V.norm(V.cross(along, out));
      const s = size * rng.range(0.75, 1.2);
      const base = V.mad(p, along, -s * 0.5);
      const shade = Math.max(0.2, Math.min(1, 0.3 + depth * 0.45 + (dir[1] * 0.5 + 0.5) * 0.35) * dim);
      card(base, V.scale(along, s), V.scale(across, s * 0.5), out, shade * 0.85, mat, rng.int(8), shade);
    }
  };
  return { data, tri, tube, card, strip, clump, leafCrown };
}

// A crown hull sculpted in Blender (tools/blender/foliage.py): one skin over all of a tree's lumps,
// each vertex shaded by how much sky it sees. Stands in for the leaf cards from a little way off.
const unpack = (text, Kind) => {
  const raw = atob(text), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Kind(bytes.buffer);
};
function hull(b, name, mat = MAT.BLOB, seed = 0, shrink = 1, about = [0, 0, 0], dim = 1) {
  if (!FOLIAGE[name]) throw new Error(`no crown hull called ${name}: run tools/blender/foliage.py`);
  const v = unpack(FOLIAGE[name].v, Float32Array), index = unpack(FOLIAGE[name].i, Uint16Array);
  const at = (k) => ({ p: [0, 1, 2].map((a) => about[a] + (v[k * 7 + a] - about[a]) * shrink), n: [v[k * 7 + 3], v[k * 7 + 4], v[k * 7 + 5]], shade: v[k * 7 + 6] * dim, uv: [v[k * 7] * 0.9 + seed, v[k * 7 + 2] * 0.9 + v[k * 7 + 1] * 0.6] });
  for (let t = 0; t < index.length; t += 3) {
    const A = at(index[t]), B = at(index[t + 1]), C = at(index[t + 2]);
    b.tri(A.p, B.p, C.p, A.n, B.n, C.n, A.shade, B.shade, C.shade, mat, A.uv, B.uv, C.uv);
  }
}

// A bough from a point on the trunk to where its leaves hang: it leaves the bole steeply, arches
// over and thins to a twig, wandering a little on the way. Round enough never to read as a plank.
function branch(b, from, to, r0, sides, rng) {
  const pts = [], N = 5;
  const side = V.norm([-(to[2] - from[2]), 0, to[0] - from[0] + 1e-4]);
  const wander = rng.range(-0.22, 0.22), span = Math.hypot(to[0] - from[0], to[2] - from[2]);
  for (let k = 0; k <= N; k++) {
    const u = k / N;
    // Up first, then out: the horizontal run lags the climb.
    const out = u * u * (1.6 - 0.6 * u), up = u * (1.75 - 0.75 * u);
    const sway = Math.sin(u * Math.PI) * wander * span;
    pts.push([[from[0] + (to[0] - from[0]) * out + side[0] * sway, from[1] + (to[1] - from[1]) * up + rng.range(-0.04, 0.04), from[2] + (to[2] - from[2]) * out + side[2] * sway], r0 * (1 - u * 0.86) ** 1.25 + 0.006]);
  }
  b.tube(pts, sides, 0.5, MAT.BARK, 0.72);
  return pts[N][0];
}

// A heavy limb through an elbow, as one curve: enough rings that the bend is round, and enough
// sides that it never shows as a beam.
function bentLimb(b, foot, elbow, tip, r0, r1, sides, shade, mat, shadeTip) {
  const pts = [], N = 6;
  for (let k = 0; k <= N; k++) {
    const u = k / N, a = (1 - u) * (1 - u), m = 2 * u * (1 - u), c = u * u;
    pts.push([[0, 1, 2].map((i) => foot[i] * a + elbow[i] * m + tip[i] * c), r0 + (r1 - r0) * u ** 0.8]);
  }
  b.tube(pts, sides, shade, mat, shadeTip);
}

// Roots flaring out of a trunk and diving into the ground (the ground is 0.35 above the foot).
function buttress(b, count, r, reach, rng) {
  const turn = rng() * TAU;
  for (let i = 0; i < count; i++) {
    const a = turn + (i / count) * TAU + rng.range(-0.3, 0.3);
    const d = [Math.cos(a), Math.sin(a)];
    const l = reach * rng.range(0.55, 1.1), bend = rng.range(-0.42, 0.42);
    b.tube([
      [[d[0] * r * 0.35, 1.02, d[1] * r * 0.35], r * 0.5],
      [[d[0] * l * 0.52, 0.55, d[1] * l * 0.52], r * 0.33],
      [[(d[0] - d[1] * bend) * l * 0.92, 0.38, (d[1] + d[0] * bend) * l * 0.92], r * 0.19],
      [[(d[0] - d[1] * bend * 1.6) * l * 1.35, 0.16, (d[1] + d[0] * bend * 1.6) * l * 1.35], 0.025],
    ], 5, 0.42, MAT.BARK, 0.62);
  }
}

function conifer(level) {
  const b = builder();
  const rng = createRng(11);
  if (level === 'near') {
    // Trunk all the way up, so a burnt tree stands as a spire; roots gripping the turf.
    b.tube([[[0, -0.8, 0], 0.43], [[0, 0.55, 0], 0.37], [[0, 1.5, 0], 0.3], [[0.03, 5, 0], 0.2], [[0, 8.5, 0], 0.1], [[0, 11.6, 0], 0.02]], 9, 0.45, MAT.BARK, 0.6);
    buttress(b, 5, 0.34, 1.15, rng);
    // Stubs of dead boughs up the bole, which show where a closed wood has shed the low ones.
    for (let i = 0; i < 7; i++) {
      const a = rng() * TAU, y = 1.3 + i * 0.42 + rng.range(-0.1, 0.1), l = rng.range(0.3, 0.75);
      b.tube([[[Math.cos(a) * 0.2, y, Math.sin(a) * 0.2], 0.04], [[Math.cos(a) * (0.25 + l * 0.6), y + l * 0.1, Math.sin(a) * (0.25 + l * 0.6)], 0.026], [[Math.cos(a) * (0.25 + l), y - l * 0.08, Math.sin(a) * (0.25 + l)], 0.01]], 3, 0.42, MAT.BARK, 0.6);
    }
    const tiers = 11;
    for (let t = 0; t < tiers; t++) {
      const k = t / (tiers - 1), from = b.data.length;
      const y = 1.7 + k * 9.2;
      const len = 3.15 * (1 - k * 0.83) + 0.34;
      const arms = t < 3 ? 7 : t < 7 ? 6 : 5;
      const turn = rng() * TAU;
      for (let a = 0; a < arms; a++) {
        const ang = turn + (a / arms) * TAU + rng.range(-0.24, 0.24);
        const dir = [Math.cos(ang), 0, Math.sin(ang)], side = [-dir[2], 0, dir[0]];
        const l = len * rng.range(0.82, 1.14);
        const lift = rng.range(-0.18, 0.18);
        // Each bough droops under its own weight and turns up at the tip.
        const spine = (u) => [dir[0] * l * u, y + lift + l * (0.06 * u - 0.42 * u * u + 0.26 * u * u * u), dir[2] * l * u];
        if (t < 7) b.tube([[[0, y + lift - 0.05, 0], 0.052 * (1 - k * 0.6)], [spine(0.45), 0.024], [spine(0.72), 0.01]], 3, 0.4, MAT.BARK, 0.55);
        const sh = 0.34 + k * 0.34;
        // Sprigs hung either side along it, each its own tilt, so no two catch light alike.
        for (const u of k > 0.72 ? [0.2, 0.55] : [0.14, 0.4, 0.66]) {
          for (const hand of [-1, 1]) {
            const at = spine(u + rng.range(-0.05, 0.05));
            const d = V.norm([dir[0] * 0.72 + side[0] * hand * 0.74, rng.range(-0.34, 0.02), dir[2] * 0.72 + side[2] * hand * 0.74]);
            const L = l * 0.5 * (1 - u * 0.42) * rng.range(0.82, 1.2);
            const flat = V.norm(V.cross(d, [0, 1, 0]));
            const across = V.scale(V.norm(V.add(flat, [0, hand * rng.range(0.1, 0.55), 0])), L * 0.31);
            const normal = V.norm([dir[0] * 0.35 + side[0] * hand * rng.range(0.15, 0.7), 1, dir[2] * 0.35 + side[2] * hand * rng.range(0.15, 0.7)]);
            b.card(at, V.scale(d, L), across, normal, sh * (0.72 + u * 0.3), MAT.NEEDLE, rng.int(16), Math.min(1, sh + 0.12 + u * 0.28));
          }
        }
        // The leading spray at the end, and one hung on edge so the bough has body from the side.
        const tip0 = spine(0.6), tip = V.sub(spine(1.06), tip0);
        b.card(tip0, tip, V.scale(side, l * 0.15), V.norm([dir[0] * 0.55, 1, dir[2] * 0.55]), sh, MAT.NEEDLE, rng.int(16), Math.min(1, sh + 0.34));
        const hung = spine(0.18);
        b.card(V.add(hung, [0, -l * 0.04, 0]), V.sub(spine(0.88), hung), [0, l * 0.14, 0], V.norm([side[0], 0.7, side[2]]), sh * 0.72, MAT.NEEDLE, rng.int(16), sh);
      }
      if (t < 3) lowBoughs(b, from);
    }
    // The leader.
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI;
      const side = [Math.cos(ang) * 0.27, 0, Math.sin(ang) * 0.27];
      b.card([0, 10.3, 0], [rng.range(-0.04, 0.04), 1.65, rng.range(-0.04, 0.04)], side, V.norm([side[2], 0.5, -side[0]]), 0.85, MAT.NEEDLE, rng.int(16), 1);
    }
    return b.data;
  }
  const near = level !== 'far';
  const tiers = level === 'close' ? 7 : level === 'mid' ? 4 : 2;
  const sides = level === 'close' ? 11 : 5;
  if (level === 'close') b.tube([[[0, -0.8, 0], 0.34], [[0, 3, 0], 0.24], [[0, 6.4, 0], 0.13]], 5, 0.6);
  for (let t = 0; t < tiers; t++) {
    const k = t / tiers, from = b.data.length;
    const y = near ? 1.5 + k * 8.6 : (t === 0 ? 1.1 : 5.0);
    const r = near ? 2.9 * (1 - k * 0.82) : (t === 0 ? 2.65 : 1.8);
    const h = near ? (2.9 - k * 1.0) * (level === 'mid' ? 1.55 : 1) : (t === 0 ? 6.2 : 6.6);
    const apex = [0, y + h, 0];
    const turn = rng() * TAU;
    const n = near ? sides * 2 : sides;
    const rim = [];
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * TAU;
      const point = near ? i % 2 === 0 : true;
      const rr = r * (point ? 1 : 0.56) * (0.85 + rng() * 0.3);
      rim.push([Math.cos(a) * rr, y - (point ? 0.38 : -0.18) + rng() * 0.18, Math.sin(a) * rr]);
    }
    for (let i = 0; i < n; i++) {
      const p = rim[i], q = rim[(i + 1) % n];
      const np = V.norm([p[0], r * 0.75, p[2]]), nq = V.norm([q[0], r * 0.75, q[2]]);
      const shadeIn = 0.42 + k * 0.35;
      b.tri(apex, q, p, [0, 1, 0], nq, np, shadeIn, 0.95, 0.95, MAT.BLOB);
    }
    if (level === 'close' && t < 2) lowBoughs(b, from);
  }
  return b.data;
}

// A salt-pruned pine. A bleached leader splits above three surviving fans;
// the same joints and spaces between crowns define its distant outline.
function veteranPine(level) {
  const b = builder(), rng = createRng(73);
  const near = level === 'near', far = level === 'far';
  const sides = near ? 7 : far ? 3 : 5;
  if (far) {
    distantLimb(b, [0, -0.65, 0], [0.46, 5.65, -0.04], 0.57);
    distantLimb(b, [0.40, 5.3, 0], [0.62, 8.65, 0.32], 0.22);
  } else {
    b.tube([[[0, -0.65, 0], 0.57], [[0.1, 1.6, 0], 0.39],
      [[0.72, 3.4, -0.2], 0.30], [[0.46, 5.65, -0.04], 0.21]], sides, 0.42, MAT.BARK, 0.75);
    b.tube([[[0.46, 5.4, -0.04], 0.23], [[0.1, 7.55, 0.2], 0.14],
      [[0.62, 8.65, 0.32], 0.015]], sides, 0.65, MAT.PALE, 0.94);
  }
  if (!far) {
    b.tube([[[0.2, 7.1, 0.17], 0.11], [[-0.55, 7.88, -0.14], 0.06],
      [[-0.76, 8.45, -0.08], 0.014]], 4, 0.65, MAT.PALE, 0.9);
    if (near) buttress(b, 5, 0.46, 1.35, rng);
  }
  const fans = [
    [1.85, 3.10, 3.95, 0.92, 2.3],
    [2.62, -0.77, 4.62, -1.13, 1.25],
    [3.08, 1.24, 5.57, -1.65, 2.14],
    [4.28, 2.82, 6.51, -0.16, 1.88],
  ];
  for (const [joint, x, y, z, radius] of fans) {
    const tip = [x, y, z], from = b.data.length;
    if (far) distantLimb(b, [0.54, joint, -0.08], tip, 0.19);
    else if (near) bentLimb(b, [0.5, joint, -0.08], [x * 0.5, joint + 0.75, z * 0.55], tip, 0.15, 0.03, 7, 0.46, MAT.BARK, 0.70);
    else b.tube([[[0.54, joint, -0.08], 0.17],
      [[x * 0.68, joint + 0.38, z * 0.72], 0.11], [tip, 0.035]], 5, 0.46, MAT.BARK, 0.70);
    const pads = far || level === 'mid' ? [[0, 0, 0, 1]] : [[-0.4, 0.03, 0.27, 0.72], [0.48, -0.16, -0.27, 0.62], [0.13, 0.08, -0.30, 0.70]];
    for (const [dx, dy, dz, span] of pads) {
      const p = [x + dx * radius, y + dy * radius, z + dz * radius];
      const r = radius * span;
      branchCrown(b, p, r, r * 0.42, rng, near ? 11 : far ? 5 : 8);
      if (near) b.leafCrown(p, [r * 1.12, r * 0.45, r], 24, 0.73, tip, rng, MAT.NEEDLE);
    }
    if (!far && level !== 'mid' && joint < 2.7) lowBoughs(b, from);
  }
  return b.data;
}

// Below a pixel in width, a pair of crossed tapers keeps the branch visible in profile.
function distantLimb(b, p, tip, radius) {
  for (const side of [[radius, 0, 0], [0, 0, radius]]) {
    const n = side[0] ? [0, 0.3, 1] : [1, 0.3, 0];
    b.tri(V.sub(p, side), V.add(p, side), tip, n, n, n, 0.51, 0.51, 0.68, MAT.BARK);
  }
}

// A live branch carries sprays of different lengths. Its perimeter is ragged,
// with a raised shoulder on the sun side and a darker, shallow underside.
function branchCrown(b, p, r, height, rng, sides) {
  const rim = [], normals = [];
  const start = rng() * TAU;
  const top = [p[0] - 0.18 * r, p[1] + height * 0.86, p[2] + 0.12 * r];
  const bottom = [p[0], p[1] - height * 0.61, p[2]];
  for (let k = 0; k < sides; k++) {
    const a = start + TAU * (k + rng.range(-0.17, 0.17)) / sides;
    const radius = r * (k % 3 === 0 ? rng.range(0.57, 0.80) : rng.range(0.92, 1.17));
    const x = Math.cos(a), z = Math.sin(a);
    rim.push([p[0] + x * radius, p[1] + height * rng.range(-0.44, 0.24), p[2] + z * radius * 0.83]);
    normals.push(V.norm([x, 0.53, z]));
  }
  for (let k = 0; k < sides; k++) {
    const j = (k + 1) % sides;
    b.tri(top, rim[j], rim[k], [0, 1, 0], normals[j], normals[k], 0.98, 0.72, 0.77, MAT.BLOB);
    b.tri(bottom, rim[k], rim[j], [0, -1, 0], normals[k], normals[j], 0.48, 0.69, 0.64, MAT.BLOB);
  }
}

// Flowering trees fork close to the ground. Old uphill limbs carry an open
// tier above the lower, arching boughs. The fork stays visible through the flowers.
function floweringTree(level) {
  const b = builder(), near = level === 'near', far = level === 'far', mid = level === 'mid';
  const rng = createRng(119), sides = near ? 7 : far ? 3 : 4;
  if (far) distantLimb(b, [0, -0.6, 0], [0, 2.3, 0.1], 0.43);
  else b.tube([[[0, -0.6, 0], 0.42], [[0.27, 1.4, -0.21], 0.35],
    [[0, 2.26, 0.1], 0.27]], sides, 0.41, MAT.BARK, 0.66);
  if (near) buttress(b, 5, 0.38, 1.25, rng);
  const limbs = [
    [[0.04, 1.8, 0], [-1.36, 3.62, -0.22], [-3.68, 4.34, 0.58], 2.05],
    [[0, 2.03, 0.06], [1.48, 2.94, -0.50], [3.67, 4.18, -1.25], 2.28],
    [[0.15, 1.7, -0.10], [0.42, 3.68, 1.33], [1.18, 5.08, 2.66], 2.03],
    [[0, 2.2, 0.08], [-0.73, 4.55, -1.17], [-1.54, 5.90, -2.25], 2.11],
    [[0, 2.23, 0.1], [0.25, 5.11, -0.18], [1.50, 7.01, -0.40], 2.06],
  ];
  for (const [foot, elbow, tip, r] of limbs) {
    if (far) distantLimb(b, foot, tip, 0.23);
    else if (near) bentLimb(b, foot, [elbow[0] * 1.15, elbow[1] + 0.25, elbow[2] * 1.15], tip, 0.19, 0.035, 7, 0.47, MAT.BARK, 0.79);
    else b.tube([[foot, 0.20], [elbow, 0.135], [tip, 0.043]], sides, 0.47, MAT.BARK, 0.79);
    const dir = V.norm([tip[0] - elbow[0], 0, tip[2] - elbow[2]]);
    const side = [-dir[2], 0, dir[0]];
    const sprays = far || mid ? [[0,0,1]] : [[-0.49,0.19,0.70],[0.40,-0.24,0.77],[0.03,0.63,0.62]];
    for (const [dist, cross, span] of sprays) {
      const p = V.mad(V.mad(tip, dir, dist * r), side, cross * r);
      p[1] += (cross * 0.27 + dist * 0.18) * r;
      const radius = r * span;
      branchCrown(b, p, near ? radius * 0.46 : radius, radius * (near ? 0.28 : 0.57), rng, far ? 4 : mid ? 5 : 9);
      if (near) {
        b.leafCrown(p, [radius * 1.04, radius * 0.53, radius * 0.94], 32, 0.93, tip, rng);
        b.tube([[elbow, 0.065], [[p[0], p[1] - 0.15, p[2]], 0.012]], 3, 0.46, MAT.BARK, 0.77);
      }
    }
  }
  return b.data;
}

// One broadleaf crown, drawn at every distance from the same lumps: a dome, its shoulders, and a
// skirt of low boughs that hides the bole from outside the wood, so no tree stands as a ball on a stick.
const BROAD_CROWN = [[0, 7.0, 0, 2.3], [2.1, 5.5, 0.5, 1.8], [-1.9, 5.8, -0.7, 1.85], [0.4, 5.1, 2.1, 1.7], [-0.5, 4.9, -2.1, 1.65], [-1.2, 7.3, 1.1, 1.45], [1.2, 7.2, -1.0, 1.5],
  [2.75, 3.95, -1.6, 1.3], [-2.85, 4.05, 1.3, 1.35], [1.4, 3.75, 2.75, 1.2], [-1.6, 3.85, -2.75, 1.25]];

function broadleaf(level) {
  const b = builder();
  const rng = createRng(23);
  const heart = [0, 5.4, 0];
  if (level === 'near') {
    b.tube([[[0, -0.8, 0], 0.5], [[0.02, 0.5, 0.01], 0.43], [[0.05, 1.1, 0.02], 0.34], [[0.12, 2.4, 0.05], 0.28], [[0.08, 3.6, 0], 0.22], [[0.02, 4.6, 0], 0.13]], 10, 0.45, MAT.BARK, 0.6);
    buttress(b, 6, 0.4, 1.3, rng);
    BROAD_CROWN.forEach(([x, y, z, r], i) => {
      const low = i >= 7, at = b.data.length;
      // Each bough leaves the bole about as far below its leaves as it reaches out.
      const from = [0.07, Math.min(4.3, Math.max(2.3, y - 0.6 - Math.hypot(x, z) * 0.75)), 0.02];
      if (i) branch(b, from, [x * 0.9, y - 0.25, z * 0.9], low ? 0.085 : 0.125, 5, rng);
      else b.tube([[[0.05, 4.3, 0], 0.15], [[0.05, 5.6, 0], 0.09], [[0, 6.6, 0], 0.04]], 5, 0.5, MAT.BARK, 0.7);
      // Leaves in the crown's own shade fill its heart, so gaps read as depth, not sky.
      if (!low) b.leafCrown([x, y - 0.1, z], [r * 0.62, r * 0.5, r * 0.62], Math.round(8 + r * 4), 1.3, heart, rng, MAT.BROAD, 0.25, 0.5);
      b.leafCrown([x, y, z], [r * 1.08, r * (low ? 0.74 : 0.86), r * 1.08], Math.round((low ? 14 : 19) + r * (low ? 7 : 10)), 1.14, heart, rng, MAT.BROAD, 0.6);
      if (low) lowBoughs(b, at);
    });
    return b.data;
  }
  if (level === 'close') {
    b.tube([[[0, -0.8, 0], 0.45], [[0.12, 2.6, 0.05], 0.27], [[0.05, 4.6, 0], 0.14]], 6, 0.55);
    hull(b, 'broadleafClose', MAT.BLOB, 3);
    hull(b, 'broadleafSkirt', MAT.BLOB + LOW, 3);
  } else if (level === 'mid') {
    b.tube([[[0, -0.8, 0], 0.42], [[0.05, 4.4, 0], 0.2]], 4, 0.55);
    hull(b, 'broadleafMid', MAT.BLOB, 3);
  } else {
    b.clump([0.3, 6.1, 0.2], 2.65, 0.88, 0, heart, 5);
    b.clump([-1.4, 4.9, -0.8], 2.0, 0.82, 0, heart, 9);
    b.clump([1.3, 4.7, 0.9], 1.9, 0.82, 0, heart, 13);
  }
  return b.data;
}

// An old oak: a short thick bole forking low into heavy limbs under a crown wider than it is tall.
const OAK_CROWN = [[0, 7.6, 0, 2.75], [3.3, 6.2, 0.6, 2.35], [-3.2, 6.4, -0.8, 2.4], [0.6, 6.1, 3.3, 2.25], [-0.7, 5.9, -3.3, 2.25],
  [2.3, 7.7, -2.0, 1.85], [-2.2, 7.8, 1.9, 1.85], [4.7, 4.5, -1.6, 1.65], [-4.8, 4.6, 1.4, 1.7], [1.8, 4.3, 4.6, 1.6], [-2.0, 4.4, -4.6, 1.65], [3.5, 4.5, 3.2, 1.45], [-3.4, 4.6, -3.3, 1.45]];

function oak(level) {
  const b = builder();
  const rng = createRng(131);
  const heart = [0, 5.2, 0];
  if (level === 'near') {
    b.tube([[[0, -0.8, 0], 0.72], [[0.03, 0.5, 0.02], 0.62], [[0.06, 1.3, 0.02], 0.52], [[0.1, 2.3, 0.04], 0.46], [[0.06, 3.2, 0], 0.36]], 11, 0.42, MAT.BARK, 0.6);
    buttress(b, 7, 0.56, 1.7, rng);
    OAK_CROWN.forEach(([x, y, z, r], i) => {
      const low = i >= 7, at = b.data.length;
      const from = [0.08 * (i % 3) - 0.08, Math.min(3.1, Math.max(2.2, y - 0.8 - Math.hypot(x, z) * 0.7)), 0.06 * (i % 2)];
      if (i) branch(b, from, [x * 0.9, y - 0.3, z * 0.9], low ? 0.12 : 0.18, 5, rng);
      else b.tube([[[0.05, 3.1, 0], 0.3], [[0.05, 5.4, 0], 0.16], [[0, 7.0, 0], 0.05]], 6, 0.5, MAT.BARK, 0.7);
      if (!low) b.leafCrown([x, y - 0.1, z], [r * 0.62, r * 0.48, r * 0.62], Math.round(8 + r * 4), 1.4, heart, rng, MAT.BROAD, 0.25, 0.5);
      b.leafCrown([x, y, z], [r * 1.08, r * (low ? 0.7 : 0.8), r * 1.08], Math.round((low ? 13 : 17) + r * (low ? 6 : 8)), 1.3, heart, rng, MAT.BROAD, 0.62);
      if (low) lowBoughs(b, at);
    });
    return b.data;
  }
  if (level === 'close') {
    b.tube([[[0, -0.8, 0], 0.66], [[0.1, 2.4, 0.04], 0.44], [[0.05, 4.4, 0], 0.22]], 7, 0.52);
    hull(b, 'oakClose', MAT.BLOB, 11);
    hull(b, 'oakSkirt', MAT.BLOB + LOW, 11);
  } else if (level === 'mid') {
    b.tube([[[0, -0.8, 0], 0.6], [[0.05, 4.2, 0], 0.26]], 4, 0.52);
    hull(b, 'oakMid', MAT.BLOB, 11);
  } else {
    b.clump([0.2, 6.9, 0.1], 3.4, 0.8, 0, heart, 15);
    b.clump([-2.9, 5.2, -1.2], 2.6, 0.76, 0, heart, 19);
    b.clump([2.8, 5.0, 1.3], 2.5, 0.76, 0, heart, 23);
  }
  return b.data;
}

// A birch: a pale leaning stem with light sprays hung all the way up it.
const BIRCH_CROWN = [[0.35, 10.3, 0.05, 1.2], [1.0, 8.7, 0.4, 1.35], [-0.6, 9.0, -0.5, 1.3], [0.4, 7.5, -1.1, 1.3], [-0.45, 7.1, 1.0, 1.35], [1.2, 6.1, -0.3, 1.2], [-0.95, 5.7, 0.2, 1.2], [0.4, 4.7, 0.95, 1.0], [0.05, 4.5, -0.95, 0.95]];
const birchStem = (y) => [0.0006 * y * y * y + 0.012 * y, y, 0.0025 * y * y];

function birch(level) {
  const b = builder();
  const rng = createRng(137);
  const heart = [0.2, 7.2, 0.05];
  const near = level === 'near';
  if (level !== 'far') {
    const ys = near ? [-0.8, 0.4, 1.4, 3.0, 5.0, 7.0, 8.8, 10.4] : level === 'close' ? [-0.8, 2.4, 5.6, 9.6] : [-0.8, 4.4, 9.4];
    b.tube(ys.map((y) => [birchStem(Math.max(y, 0)).map((v, k) => (k === 1 ? y : v)), 0.23 * (1 - Math.max(y, 0) / 11.6) + 0.02]), near ? 8 : level === 'close' ? 5 : 3, 0.62, MAT.PALE, 0.8);
  }
  if (near) {
    BIRCH_CROWN.forEach(([x, y, z, r], i) => {
      const from = birchStem(y - 1.1);
      b.tube([[from, 0.045], [[(from[0] + x) * 0.5, y - 0.35, (from[2] + z) * 0.5], 0.025], [[x, y - 0.1, z], 0.008]], 3, 0.5, MAT.BARK, 0.7);
      b.leafCrown([x, y - 0.1, z], [r * 1.05, r * 1.0, r * 1.05], Math.round(15 + r * 9), 0.86, heart, rng, MAT.BROAD, 0.5);
    });
    return b.data;
  }
  if (level === 'close') hull(b, 'birchClose', MAT.BLOB, 17);
  else if (level === 'mid') hull(b, 'birchMid', MAT.BLOB, 17);
  else {
    b.clump([0.3, 8.6, 0], 1.9, 1.15, 0, heart, 31);
    b.clump([0.2, 5.6, 0.1], 1.7, 1.1, 0, heart, 35);
  }
  return b.data;
}

function palm(level) {
  const near = level === 'near';
  const fine = near || level === 'close';
  const b = builder();
  const rng = createRng(37);
  const lean = (u) => [u * u * 2.1, -0.8 + u * 9.6, 0];
  const steps = fine ? 10 : 2;
  const path = [];
  for (let i = 0; i <= steps; i++) path.push([lean(i / steps), 0.34 - (i / steps) * 0.17 + (fine && i % 2 ? 0.025 : 0)]);
  b.tube(path, near ? 8 : fine ? 6 : 3, 0.55, near ? MAT.PALE : MAT.BARK);
  const top = lean(1);
  const fronds = near ? 14 : fine ? 11 : 6;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * TAU + rng() * 0.4;
    const dir = [Math.cos(a), 0, Math.sin(a)], side = [-dir[2], 0, dir[0]];
    const len = rng.range(4.0, 5.6), rise = rng.range(0.9, 2.3) - (f % 3 === 0 ? 1.2 : 0);
    const segs = near ? 9 : fine ? 7 : 2;
    const at = (u) => V.add(top, [dir[0] * u * len, rise * u * 1.9 - u * u * (rise + 2.6), dir[2] * u * len]);
    const width = (u) => Math.sin(Math.min(u * 0.92 + 0.06, 1) * Math.PI) * (near ? 1.15 : fine ? 0.95 : 1.1);
    if (near) {
      // One strip, cut into leaflets by the shader; v-folded so it reads in profile too.
      const pts = [], ws = [], ns = [], sh = [];
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        pts.push(at(u));
        ws.push(width(u));
        ns.push(V.norm([dir[0] * 0.3, 1, dir[2] * 0.3]));
        sh.push(0.7 + u * 0.3);
      }
      const id = rng.int(8);
      for (const sg of [-1, 1]) {
        for (let s = 0; s < segs; s++) {
          const v0 = s / segs, v1 = (s + 1) / segs;
          const e0 = V.add(V.mad(pts[s], side, sg * ws[s]), [0, -ws[s] * 0.3, 0]);
          const e1 = V.add(V.mad(pts[s + 1], side, sg * ws[s + 1]), [0, -ws[s + 1] * 0.3, 0]);
          const n = V.norm([side[0] * sg * 0.45, 1, side[2] * sg * 0.45]);
          const uc = id + 0.5, ue = id + 0.5 + sg * 0.5;
          b.tri(pts[s], e0, pts[s + 1], n, n, n, sh[s], sh[s] - 0.1, sh[s + 1], MAT.FROND, [uc, v0], [ue, v0], [uc, v1]);
          b.tri(pts[s + 1], e0, e1, n, n, n, sh[s + 1], sh[s] - 0.1, sh[s + 1] - 0.1, MAT.FROND, [uc, v1], [ue, v0], [ue, v1]);
        }
      }
      continue;
    }
    for (let s = 0; s < segs; s++) {
      const u = s / segs, v = (s + 1) / segs;
      const jag = fine && s % 2 ? 0.78 : 1;
      const m0 = at(u), m1 = at(v);
      for (const sg of [-1, 1]) {
        const e0 = V.add(V.mad(m0, side, sg * width(u) * jag), [0, -width(u) * 0.34, 0]);
        const e1 = V.add(V.mad(m1, side, sg * width(v)), [0, -width(v) * 0.34, 0]);
        const n = V.norm([side[0] * sg * 0.45, 1, side[2] * sg * 0.45]);
        b.tri(m0, e0, m1, n, n, n, 0.9, 0.72 + u * 0.25, 0.9, MAT.BLOB);
        b.tri(m1, e0, e1, n, n, n, 0.9, 0.72 + u * 0.25, 0.75 + v * 0.25, MAT.BLOB);
      }
    }
  }
  if (near) for (let i = 0; i < 5; i++) b.clump(V.add(top, [Math.cos(i * 1.3) * 0.35, -0.35, Math.sin(i * 1.3) * 0.35]), 0.16, 1, 0, top, 60 + i, MAT.WOOD, 0.1);
  return b.data;
}

function shrub(level) {
  const b = builder();
  const rng = createRng(41);
  const heart = [0, 0.4, 0];
  const lumps = [[0, 1.0, 0, 1.2], [1.0, 0.65, 0.4, 0.85], [-0.8, 0.7, -0.5, 0.9]];
  if (level === 'near') {
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26;
      b.tube([[[0, -0.2, 0], 0.06], [[Math.cos(a) * 0.5, 0.6, Math.sin(a) * 0.5], 0.035], [[Math.cos(a) * 0.8, 1.1, Math.sin(a) * 0.8], 0.015]], 3, 0.4, MAT.BARK, 0.6);
    }
    lumps.forEach(([x, y, z, r], i) => {
      b.clump([x, y - 0.1, z], r * 0.6, 0.75, 0, heart, 41 + i, MAT.BLOB, 0.3);
      b.leafCrown([x, y, z], [r, r * 0.8, r], Math.round(14 + r * 12), 0.7, heart, rng, MAT.BROAD, 0.5);
    });
  } else if (level === 'close') {
    hull(b, 'shrubClose', MAT.BLOB, 41);
  } else {
    b.clump([0, 0.9, 0], 1.55, 0.7, 0, heart, 47);
  }
  return b.data;
}

// A boulder half sunk in the turf.
function boulder(level) {
  const b = builder();
  const detail = level === 'near' ? 3 : level === 'close' ? 1 : level === 'mid' ? 1 : 0;
  b.clump([0, 0.15, 0], 1.0, 0.72, detail, [0, -0.6, 0], 71, MAT.ROCK, 0.42, true);
  if (level === 'near' || level === 'close') b.clump([0.85, -0.05, 0.4], 0.42, 0.7, detail - 1, [0.8, -0.5, 0.4], 73, MAT.ROCK, 0.4, true);
  return b.data;
}

// Things at your feet, all near the size they appear (the planting pass scales them a little).
function stones() {
  const b = builder();
  const rng = createRng(81);
  for (let i = 0; i < 5; i++) {
    const a = rng() * TAU, r = i ? rng.range(0.3, 0.9) : 0;
    const s = i ? rng.range(0.07, 0.2) : rng.range(0.28, 0.38);
    b.clump([Math.cos(a) * r, s * 0.2, Math.sin(a) * r], s, rng.range(0.5, 0.8), i ? 0 : 1, [Math.cos(a) * r, -s, Math.sin(a) * r], 90 + i * 3, MAT.ROCK, 0.35, true);
  }
  return b.data;
}

// A rosette of arching fronds, the young ones standing up in the middle. Each frond is two
// half-blades raised from its midrib, their leaflets raked toward the tip.
function fern() {
  const b = builder();
  const rng = createRng(83);
  const fronds = 11;
  for (let f = 0; f < fronds; f++) {
    const young = f >= 8;
    const a = (young ? rng() : f / 8) * TAU + rng.range(-0.3, 0.3);
    const dir = [Math.cos(a), 0, Math.sin(a)], side = [-dir[2], 0, dir[0]];
    const len = young ? rng.range(0.42, 0.62) : rng.range(0.78, 1.18);
    const rise = young ? rng.range(1.25, 1.55) : rng.range(0.5, 0.98);
    const reach = young ? 0.6 : 1;
    const lean = rng.range(-0.16, 0.16);
    const SEGS = 6;
    const spine = (u) => [
      dir[0] * len * u * reach + side[0] * lean * u * u,
      len * (rise * u * 1.62 - u * u * rise * (young ? 0.72 : 1.18) - u * u * u * 0.16) + 0.03,
      dir[2] * len * u * reach + side[2] * lean * u * u,
    ];
    const width = (u) => len * 0.245 * Math.sin(Math.min(u * 0.9 + 0.11, 1) * Math.PI) * (1 - u * 0.24) + 0.008;
    const id = rng.int(8);
    for (const hand of [-1, 1]) {
      const edge = (u) => {
        const w = width(u), p = spine(u);
        return [p[0] + side[0] * hand * w + dir[0] * w * 0.42, p[1] + w * (0.22 + 0.1 * Math.sin(u * 9 + f)), p[2] + side[2] * hand * w + dir[2] * w * 0.42];
      };
      const n = V.norm([-side[0] * hand * 0.4 + dir[0] * 0.18, 1, -side[2] * hand * 0.4 + dir[2] * 0.18]);
      for (let s = 0; s < SEGS; s++) {
        const u0 = s / SEGS, u1 = (s + 1) / SEGS;
        const sh0 = 0.28 + u0 * 0.72, sh1 = 0.28 + u1 * 0.72;
        const mid = id + 0.5, out = id + 0.5 + hand * 0.499;
        b.tri(spine(u0), edge(u0), spine(u1), n, n, n, sh0, sh0, sh1, MAT.FERN, [mid, u0], [out, u0], [mid, u1]);
        b.tri(spine(u1), edge(u0), edge(u1), n, n, n, sh1, sh0, sh1, MAT.FERN, [mid, u1], [out, u0], [out, u1]);
      }
    }
  }
  return b.data;
}

// A small drift of wildflowers on stems, each with real petals.
function flowers() {
  const b = builder();
  const rng = createRng(85);
  const up = [0, 1, 0];
  for (let i = 0; i < 7; i++) {
    const a = rng() * TAU, r = i ? rng.range(0.1, 0.5) : 0;
    const base = [Math.cos(a) * r, 0, Math.sin(a) * r];
    const h = rng.range(0.22, 0.5);
    const lean = [rng.range(-0.06, 0.06), 0, rng.range(-0.06, 0.06)];
    const top = V.add(base, [lean[0], h, lean[2]]);
    for (const k of [0, 1]) {
      const side = k ? [0.006, 0, 0] : [0, 0, 0.006];
      b.card(base, V.sub(top, base), side, V.norm([side[2], 0.3, side[0]]), 0.5, MAT.STEM, 0, 0.8);
    }
    // Two leaves low on the stem.
    for (const sg of [-1, 1]) {
      const dir = [Math.cos(a + sg * 1.6) * 0.12, 0.05, Math.sin(a + sg * 1.6) * 0.12];
      b.card(V.add(base, [0, h * 0.2, 0]), dir, V.scale(V.norm(V.cross(dir, up)), 0.025), up, 0.5, MAT.BLADE, rng.int(8), 0.8);
    }
    const petals = i % 3 === 0 ? 5 : 6, size = rng.range(0.035, 0.06);
    const tilt = V.norm([rng.range(-0.3, 0.3), 1, rng.range(-0.3, 0.3)]);
    const t1 = V.norm(V.cross(tilt, [1, 0, 0])), t2 = V.cross(tilt, t1);
    const turn = rng() * TAU;
    for (let p = 0; p < petals; p++) {
      const ang = turn + (p / petals) * TAU;
      const dir = V.add(V.scale(t1, Math.cos(ang)), V.scale(t2, Math.sin(ang)));
      const across = V.scale(V.add(V.scale(t1, -Math.sin(ang)), V.scale(t2, Math.cos(ang))), size * 0.42);
      b.card(V.mad(top, dir, size * 0.12), V.add(V.scale(dir, size), V.scale(tilt, size * 0.18)), across, tilt, 0.9, MAT.PETAL, p, 1);
    }
    b.clump(V.mad(top, tilt, size * 0.08), size * 0.24, 0.6, 0, V.mad(top, tilt, -0.1), 120 + i, MAT.CENTRE, 0.2);
  }
  return b.data;
}

function mushrooms() {
  const b = builder();
  const rng = createRng(87);
  for (let i = 0; i < 5; i++) {
    const a = rng() * TAU, r = i ? rng.range(0.08, 0.3) : 0;
    const base = [Math.cos(a) * r, -0.02, Math.sin(a) * r];
    const h = rng.range(0.05, 0.14), cap = h * rng.range(0.55, 0.9);
    const top = V.add(base, [rng.range(-0.015, 0.015), h, rng.range(-0.015, 0.015)]);
    b.tube([[base, cap * 0.28], [top, cap * 0.2]], 6, 0.75, MAT.PALE, 0.95);
    // The cap: a squashed dome over a pale underside.
    const segs = 9;
    for (let s = 0; s < segs; s++) {
      const p0 = (s / segs) * TAU, p1 = ((s + 1) / segs) * TAU;
      const rim0 = V.add(top, [Math.cos(p0) * cap, -cap * 0.18, Math.sin(p0) * cap]);
      const rim1 = V.add(top, [Math.cos(p1) * cap, -cap * 0.18, Math.sin(p1) * cap]);
      const mid0 = V.add(top, [Math.cos(p0) * cap * 0.65, cap * 0.32, Math.sin(p0) * cap * 0.65]);
      const mid1 = V.add(top, [Math.cos(p1) * cap * 0.65, cap * 0.32, Math.sin(p1) * cap * 0.65]);
      const apex = V.add(top, [0, cap * 0.5, 0]);
      const n0 = V.norm([Math.cos(p0), 0.5, Math.sin(p0)]), n1 = V.norm([Math.cos(p1), 0.5, Math.sin(p1)]);
      const m0 = V.norm([Math.cos(p0), 1.6, Math.sin(p0)]), m1 = V.norm([Math.cos(p1), 1.6, Math.sin(p1)]);
      b.tri(rim0, mid0, rim1, n0, m0, n1, 0.8, 1, 0.8, MAT.CAP, [0, 0], [0, 0.6], [0, 0]);
      b.tri(rim1, mid0, mid1, n1, m0, m1, 0.8, 1, 1, MAT.CAP, [0, 0], [0, 0.6], [0, 0.6]);
      b.tri(mid0, apex, mid1, m0, up3, m1, 1, 1, 1, MAT.CAP, [0, 0.6], [0, 1], [0, 0.6]);
      b.tri(rim1, top, rim0, down3, down3, down3, 0.6, 0.5, 0.6, MAT.PALE);
    }
  }
  return b.data;
}
const up3 = [0, 1, 0], down3 = [0, -1, 0];

function fallenLog() {
  const b = builder();
  const rng = createRng(89);
  const SIDES = 13, SEGS = 12;
  // Splintered at both ends, never sawn.
  const jag = [0, 1].map((e) => Array.from({ length: SIDES }, (_, j) => (e ? 1 : -1) * (rng.range(-0.05, 0.09) + (j % 5 === e ? rng.range(0.06, 0.2) : 0))));
  const rings = [];
  for (let i = 0; i <= SEGS; i++) {
    const u = i / SEGS;
    const c = [-1.85 + u * 3.7, 0.14 + Math.sin(u * 3.1) * 0.035, Math.sin(u * 2.2) * 0.15];
    const r = 0.28 - u * 0.08;
    const ring = [];
    for (let j = 0; j <= SIDES; j++) {
      const k = j % SIDES, a = (k / SIDES) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      const lump = 1 + noise3(c[0] * 1.7, ca * 1.6, sa * 1.6, 7) * 0.24 + noise3(c[0] * 4.6, ca * 4.1, sa * 4.1, 9) * 0.11;
      const x = c[0] + (i === 0 ? jag[0][k] : i === SEGS ? jag[1][k] : 0);
      ring.push({ p: [x, c[1] + ca * r * lump, c[2] + sa * r * lump], n: V.norm([0, ca, sa]), uv: [j / SIDES, u * 3.7], sh: 0.55 + ca * 0.22, ring: [ca, sa] });
    }
    rings.push({ c, r, ring });
  }
  for (let i = 0; i < SEGS; i++) {
    for (let j = 0; j < SIDES; j++) {
      const A = rings[i].ring[j], B = rings[i].ring[j + 1], C = rings[i + 1].ring[j], D = rings[i + 1].ring[j + 1];
      b.tri(A.p, C.p, B.p, A.n, C.n, B.n, A.sh, C.sh, B.sh, MAT.LOG, A.uv, C.uv, B.uv);
      b.tri(B.p, C.p, D.p, B.n, C.n, D.n, B.sh, C.sh, D.sh, MAT.LOG, B.uv, C.uv, D.uv);
    }
  }
  for (const [i, sg] of [[0, -1], [SEGS, 1]]) {
    const { c, ring } = rings[i];
    const heart = [c[0] - sg * 0.035, c[1], c[2]], n = V.norm([sg, 0.25, 0]);
    for (let j = 0; j < SIDES; j++) {
      const A = ring[j], B = ring[j + 1];
      b.tri(heart, A.p, B.p, n, n, n, 0.6, 0.85, 0.85, MAT.WOOD, [0, 0], A.ring, B.ring);
      // Long splinters left standing where it tore.
      if ((j + i) % 4 === 1) {
        const tip = [(A.p[0] + B.p[0]) / 2 + sg * rng.range(0.1, 0.28), (A.p[1] + B.p[1]) / 2, (A.p[2] + B.p[2]) / 2];
        b.tri(A.p, tip, B.p, n, n, n, 0.75, 1, 0.75, MAT.WOOD, A.ring, [A.ring[0] * 0.7, A.ring[1] * 0.7], B.ring);
      }
    }
  }
  // Broken stubs of branches.
  for (let i = 0; i < 4; i++) {
    const { c, r } = rings[2 + i * 3];
    const a = rng.range(-1.3, 1.3) + (i === 3 ? 1.6 : 0);
    const out = [rng.range(-0.35, 0.35), Math.cos(a), Math.sin(a)];
    const root = V.mad(c, [0, out[1], out[2]], r * 0.6), end = V.mad(c, out, r + rng.range(0.16, 0.42));
    b.tube([[root, 0.085], [V.lerp(root, end, 0.5), 0.058], [end, 0.036]], 5, 0.55, MAT.LOG, 0.75);
    b.clump(end, 0.04, 1, 0, root, 140 + i, MAT.WOOD, 0.5);
  }
  // Shelf fungus along the damp side.
  for (let i = 0; i < 6; i++) {
    const u = 0.52 + i * 0.045 + rng.range(-0.02, 0.02);
    const x = -1.85 + u * 3.7, r = 0.28 - u * 0.08, z = Math.sin(u * 2.2) * 0.15;
    const at = [x, 0.12 + rng.range(-0.07, 0.11), z + r * 0.94];
    const s = rng.range(0.045, 0.105);
    for (let k = 0; k < 6; k++) {
      const p0 = (k / 6) * Math.PI, p1 = ((k + 1) / 6) * Math.PI;
      const e0 = [at[0] + Math.cos(p0) * s, at[1] - 0.012, at[2] + Math.sin(p0) * s], e1 = [at[0] + Math.cos(p1) * s, at[1] - 0.012, at[2] + Math.sin(p1) * s];
      const top = [at[0], at[1] + s * 0.3, at[2]];
      b.tri(top, e0, e1, [0, 1, 0], [0, 0.8, 0.6], [0, 0.8, 0.6], 1, 0.85, 0.85, MAT.CAP, [0, 1], [0, 0], [0, 0]);
      b.tri([at[0], at[1] - 0.02, at[2]], e1, e0, down3, down3, down3, 0.7, 0.8, 0.8, MAT.PALE);
    }
  }
  return b.data;
}

function bush() {
  const b = builder();
  const rng = createRng(91);
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + 0.4;
    b.tube([[[0, -0.1, 0], 0.03], [[Math.cos(a) * 0.25, 0.35, Math.sin(a) * 0.25], 0.012]], 3, 0.4, MAT.BARK, 0.6);
  }
  b.clump([0, 0.38, 0], 0.32, 0.7, 0, [0, 0.1, 0], 141, MAT.BLOB, 0.3);
  b.leafCrown([0, 0.45, 0], [0.55, 0.42, 0.55], 26, 0.42, [0, 0.1, 0], rng, MAT.BROAD, 0.45);
  return b.data;
}

// A bloom seen from a way off: a small tilted diamond of the flower's colour.
function bloom(b, at, w, turn) {
  const c = Math.cos(turn), sn = Math.sin(turn);
  const side = [c * w, 0, sn * w], fore = [-sn * w * 0.8, w * 0.75, c * w * 0.8];
  const n = V.norm([-sn * 0.5, 1, c * 0.5]);
  const p0 = V.sub(at, side), p1 = V.sub(at, fore), p2 = V.add(at, side), p3 = V.add(at, fore);
  b.tri(p0, p1, p2, n, n, n, 1, 1, 1, MAT.PETAL + 100, [0, 0], [1, 0], [0, 1]);
  b.tri(p0, p2, p3, n, n, n, 1, 1, 1, MAT.PETAL + 100, [0, 0], [0, 1], [1, 1]);
}

// The meadow as it is seen from across the valley or from the air: one tussock stands for a few
// square metres of grass, its blades as broad as a hand so they still cover a pixel far away.
export function grassTuft() {
  const b = builder();
  const rng = createRng(59);
  for (let fan = 0; fan < 5; fan++) {
    const angle = fan * TAU / 5 + rng.range(-0.4, 0.4), out = rng.range(0.45, 1.25);
    const axis = [Math.cos(angle), 0, Math.sin(angle)];
    const across = [-axis[2], 0, axis[0]];
    const normal = V.norm([axis[0] * 0.3, 1, axis[2] * 0.3]);
    for (let blade = 0; blade < 3; blade++) {
      const root = V.mad(V.scale(axis, out), across, (blade - 1) * 0.36);
      root[1] = -0.04;
      const width = rng.range(0.1, 0.15);
      const tip = V.mad(V.mad(root, across, rng.range(-0.25, 0.25)), axis, rng.range(0.1, 0.4));
      tip[1] += rng.range(0.42, 0.8);
      const id = rng.range(0.02, 0.96);
      b.tri(V.mad(root, across, -width), V.mad(root, across, width), tip,
        normal, normal, normal, 0.2, 0.28, 0.92, MAT.BLADE, [id, 0], [id, 0], [id, 1]);
    }
  }
  for (let k = 0; k < 3; k++) {
    const a = rng() * TAU, r = rng.range(0.2, 1.1);
    bloom(b, [Math.cos(a) * r, rng.range(0.5, 0.72), Math.sin(a) * r], 0.15, rng() * TAU);
  }
  return b.data;
}

// A few broad fans hold the silhouette on the middle slope. Each blade ends in a real
// point, so there is no alpha-tested lawn of intersecting rectangular cards.
export function grassClump(fine = false) {
  const b = builder();
  const rng = createRng(fine ? 57 : 53);
  if (!fine) {
    // Four fans, set wide enough to fill the clump's own plot: seen from the saddle the middle
    // slope is a sward, not tufts standing apart on paint.
    for (let fan = 0; fan < 4; fan++) {
      const angle = fan * TAU / 4 + rng.range(-0.32, 0.32);
      const axis = [Math.cos(angle), 0, Math.sin(angle)];
      const reach = rng.range(0.24, 0.46);
      const base = [axis[0] * reach, -0.035, axis[2] * reach];
      const across = [-axis[2], 0, axis[0]];
      const normal = V.norm([axis[0] * 0.28, 1, axis[2] * 0.28]);
      for (let blade = 0; blade < 5; blade++) {
        const spread = (blade - 2) * 0.17;
        const root = V.mad(base, across, spread * 0.7);
        const width = rng.range(0.055, 0.088);
        const tip = V.mad(V.mad(root, across, spread), axis, rng.range(0.08, 0.22));
        tip[1] += rng.range(0.25, 0.54) - 0.2 * Math.abs(spread);
        const id = rng.range(0.02, 0.96);
        b.tri(V.mad(root, across, -width), V.mad(root, across, width), tip,
          normal, normal, normal, 0.26, 0.34, 0.90, MAT.BLADE, [id, 0], [id, 0], [id, 1]);
      }
    }
    // Two blooms standing in the blades, shown only where the planting pass marks flowers.
    for (let k = 0; k < 2; k++) {
      const a = rng() * TAU, r = rng.range(0.1, 0.3), h = rng.range(0.33, 0.47), w = 0.062;
      bloom(b, [Math.cos(a) * r, h, Math.sin(a) * r], w, rng() * TAU);
    }
    return b.data;
  }
  // Up close the blades curl and the tufts carry seed heads and occasional petals.
  const blades = 24;
  const spread = 0.31;
  for (let i = 0; i < blades; i++) {
    const a = rng() * TAU, r = Math.sqrt(rng()) * spread;
    const base = [Math.cos(a) * r, 0, Math.sin(a) * r];
    const face = rng() * TAU;
    const w = rng.range(0.014, 0.03);
    const h = rng.range(0.12, 0.46);
    const side = [Math.cos(face) * w, 0, Math.sin(face) * w];
    const curl = rng.range(0.25, 0.75) * h;
    const lean = [-Math.sin(face), 0, Math.cos(face)];
    const pts = [], ws = [], ns = [], sh = [];
    const segs = 2;
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      pts.push(V.add(base, [lean[0] * curl * u * u, h * (u - u * u * curl / h * 0.35), lean[2] * curl * u * u]));
      ws.push(1 - u * u * 0.92);
      ns.push(V.norm([-lean[0] * (0.6 + u), 1, -lean[2] * (0.6 + u)]));
      sh.push(u);
    }
    const id = rng.range(0, 0.999);
    for (let s = 0; s < segs; s++) {
      const a0 = V.mad(pts[s], side, -ws[s]), b0 = V.mad(pts[s], side, ws[s]);
      const a1 = V.mad(pts[s + 1], side, -ws[s + 1]), b1 = V.mad(pts[s + 1], side, ws[s + 1]);
      b.tri(a0, b0, a1, ns[s], ns[s], ns[s + 1], sh[s], sh[s], sh[s + 1], MAT.BLADE, [id, sh[s]], [id, sh[s]], [id, sh[s + 1]]);
      b.tri(a1, b0, b1, ns[s + 1], ns[s], ns[s + 1], sh[s + 1], sh[s], sh[s + 1], MAT.BLADE, [id, sh[s + 1]], [id, sh[s]], [id, sh[s + 1]]);
    }
  }
  // Seed stalks: a thin stem and a feathery head above the blades.
  const stalks = 1;
  for (let i = 0; i < stalks; i++) {
    const a = rng() * TAU, r = rng() * spread * 0.6;
    const base = [Math.cos(a) * r, 0, Math.sin(a) * r];
    const h = rng.range(0.42, 0.62);
    const top = V.add(base, [rng.range(-0.08, 0.08), h, rng.range(-0.08, 0.08)]);
    const face = rng() * TAU, side = [Math.cos(face) * 0.004, 0, Math.sin(face) * 0.004];
    b.card(base, V.sub(top, base), side, [0, 1, 0], 0.5, MAT.STEM, 0, 0.9);
    const hs = 0.08;
    for (const k of [0, 1]) {
      const f2 = face + k * 1.57, s2 = [Math.cos(f2) * 0.018, 0, Math.sin(f2) * 0.018];
      b.card(V.sub(top, [0, hs * 0.15, 0]), [rng.range(-0.02, 0.02), hs, rng.range(-0.02, 0.02)], s2, V.norm([s2[2], 0.5, -s2[0]]), 0.8, MAT.SEED, rng.int(8), 1);
    }
  }
  // A flower head (shown only where the planting pass marks flowers).
  {
    const a = rng() * TAU, r = rng() * spread * 0.5;
    const top = [Math.cos(a) * r, 0.34, Math.sin(a) * r];
    const base = [top[0], 0, top[2]];
    b.card(base, V.sub(top, base), [0.004, 0, 0], [0, 0.3, 1], 0.5, MAT.STEM + 100, 0, 0.9);
    const s = 0.04;
    for (let k = 0; k < 5; k++) {
      const p = (k / 5) * TAU;
      const dir = [Math.cos(p), 0.18, Math.sin(p)];
      const across = [-Math.sin(p) * s * 0.42, 0, Math.cos(p) * s * 0.42];
      b.card(V.mad(top, dir, s * 0.1), V.scale(dir, s), across, [0, 1, 0], 1, MAT.PETAL + 100, k, 1);
    }
  }
  return b.data;
}

// The understory: what stands between the grass and the crowns, out to where a wood is one mass.
// A thicket of hazel or thorn.
function thicket() {
  const b = builder();
  const rng = createRng(151);
  const heart = [0, 0.5, 0];
  const lumps = [[0, 1.3, 0, 1.0], [0.95, 0.85, 0.35, 0.8], [-0.85, 0.9, -0.45, 0.82], [0.1, 0.75, -0.95, 0.7], [-0.2, 0.8, 0.95, 0.72]];
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + 0.3;
    b.tube([[[0, -0.25, 0], 0.07], [[Math.cos(a) * 0.4, 0.55, Math.sin(a) * 0.4], 0.04], [[Math.cos(a) * 0.75, 1.15, Math.sin(a) * 0.75], 0.015]], 3, 0.4, MAT.BARK, 0.6);
  }
  // The skin is the shade inside; the sprays over it are what the eye meets.
  hull(b, 'thicket', MAT.BLOB, 151, 0.86, [0, 0.7, 0], 0.72);
  lumps.forEach(([x, y, z, r]) => b.leafCrown([x, y, z], [r * 1.1, r * 0.92, r * 1.1], 14, 0.7, heart, rng, MAT.BROAD, 0.82));
  return b.data;
}

// A young tree reaching for a gap in the canopy.
function sapling() {
  const b = builder();
  const rng = createRng(157);
  const heart = [0, 2.2, 0];
  b.tube([[[0, -0.25, 0], 0.07], [[0.05, 1.3, 0.03], 0.045], [[0.0, 3.0, -0.04], 0.012]], 3, 0.5, MAT.BARK, 0.7);
  // All leaf: one stands at arm's length often enough that a lump would show its faces.
  [[0.05, 2.9, 0, 0.62], [0.5, 2.25, 0.2, 0.66], [-0.45, 2.0, -0.25, 0.68], [0.0, 1.6, 0.5, 0.56]].forEach(([x, y, z, r], i) => {
    b.tube([[[0.03, y - 0.5, 0.01], 0.022], [[x, y, z], 0.008]], 3, 0.5, MAT.BARK, 0.7);
    b.leafCrown([x, y, z], [r * 0.55, r * 0.5, r * 0.55], 4, 0.62, heart, rng, MAT.BROAD, 0.3);
    b.leafCrown([x, y, z], [r * 1.1, r, r * 1.1], i === 0 ? 12 : 10, 0.6, heart, rng, MAT.BROAD, 0.75);
  });
  return b.data;
}

// Bracken, waist high: the fern of the wood's edge, a few broad fronds arching from one crown.
function bracken() {
  const b = builder();
  const rng = createRng(163);
  const fronds = 7;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * TAU + rng.range(-0.3, 0.3);
    const dir = [Math.cos(a), 0, Math.sin(a)], side = [-dir[2], 0, dir[0]];
    const len = rng.range(1.0, 1.55), rise = rng.range(0.62, 1.05);
    const SEGS = 4;
    const spine = (u) => [dir[0] * len * u, len * (rise * u * 1.5 - u * u * rise * 1.02) + 0.03, dir[2] * len * u];
    const width = (u) => len * 0.27 * Math.sin(Math.min(u * 0.9 + 0.11, 1) * Math.PI) * (1 - u * 0.24) + 0.01;
    const id = rng.int(8);
    for (const hand of [-1, 1]) {
      const edge = (u) => {
        const w = width(u), p = spine(u);
        return [p[0] + side[0] * hand * w + dir[0] * w * 0.4, p[1] + w * 0.24, p[2] + side[2] * hand * w + dir[2] * w * 0.4];
      };
      const n = V.norm([-side[0] * hand * 0.4 + dir[0] * 0.18, 1, -side[2] * hand * 0.4 + dir[2] * 0.18]);
      for (let s = 0; s < SEGS; s++) {
        const u0 = s / SEGS, u1 = (s + 1) / SEGS;
        const sh0 = 0.3 + u0 * 0.7, sh1 = 0.3 + u1 * 0.7;
        const mid = id + 0.5, out = id + 0.5 + hand * 0.499;
        b.tri(spine(u0), edge(u0), spine(u1), n, n, n, sh0, sh0, sh1, MAT.FERN, [mid, u0], [out, u0], [mid, u1]);
        b.tri(spine(u1), edge(u0), edge(u1), n, n, n, sh1, sh0, sh1, MAT.FERN, [mid, u1], [out, u0], [out, u1]);
      }
    }
  }
  return b.data;
}

// A bush in flower: gorse, heather, dog rose. Dark leaves, and the planted colour in sprays of
// petals over whatever faces the light.
function bloomBush() {
  const b = builder();
  const rng = createRng(167);
  const heart = [0, 0.15, 0];
  hull(b, 'bush', MAT.BLOB, 167);
  const lumps = [[0, 0.55, 0, 0.85], [0.62, 0.4, 0.3, 0.62], [-0.58, 0.42, -0.34, 0.64], [-0.15, 0.4, 0.6, 0.5], [0.2, 0.38, -0.6, 0.5]];
  lumps.forEach(([x, y, z, r]) => b.leafCrown([x, y, z], [r * 1.1, r * 0.84, r * 1.1], 8, 0.46, heart, rng, MAT.BROAD, 0.95));
  // Petals stand just proud of the leaves, on the upper half only.
  lumps.forEach(([x, y, z, r], i) => {
    const count = i === 0 ? 22 : 13;
    for (let k = 0; k < count; k++) {
      const up = rng.range(0.12, 1), around = rng() * TAU, flat = Math.sqrt(1 - up * up);
      const dir = [Math.cos(around) * flat, up, Math.sin(around) * flat];
      const at = [x + dir[0] * r * 1.06, y + dir[1] * r * 0.8, z + dir[2] * r * 1.06];
      const ref = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const along = V.norm(V.cross(dir, ref)), across = V.cross(dir, along);
      const size = rng.range(0.09, 0.15), spin = rng() * TAU;
      const a = V.add(V.scale(along, Math.cos(spin)), V.scale(across, Math.sin(spin)));
      const c = V.cross(dir, a);
      b.card(V.mad(at, a, -size * 0.5), V.scale(a, size), V.scale(c, size * 0.5), dir, 0.95, MAT.PETAL, rng.int(8), 1);
    }
  });
  return b.data;
}

const levels = (f) => ({ near: () => f('near'), close: () => f('close'), mid: () => f('mid'), far: () => f('far') });
// Existing species IDs are also used by the shader and the authored grove.
// Seven and eight, the oak and the birch, are broadleaves the planting pass sets apart by stand.
export const SPECIES = [conifer, broadleaf, palm, shrub, boulder, veteranPine, floweringTree, oak, birch].map(levels);
// Ground clutter: stones, fern, flowers, mushrooms, fallen log, bush.
export const CLUTTER = [stones, fern, flowers, mushrooms, fallenLog, bush];
// The understory: thicket, sapling, bracken, flowering bush.
export const UNDERSTORY = [thicket, sapling, bracken, bloomBush];
// Trunk radius at scale 1 for walking collision, by SPECIES index (0 = walk through).
export const TRUNK_RADIUS = [0.4, 0.46, 0.3, 0, 0.9, 0.52, 0.39, 0.6, 0.2];

// The journey's grove, set by hand: its trees, the undergrowth gathered where the shade is,
// and roots running down to the edges of the path. Heights are read from the land itself.
// Returns tree and clutter records ready to join the planted tiles, and the root mesh.
export function layGrove(land, groveGap, story = false) {
  const rng = createRng(0x6720);
  const [sx, sz] = GROVE_STONE;
  const toStone = (x, z) => Math.hypot(x - sx, z - sz);
  const clear = (x, z, path = 1.6) => pathDistance(x, z) > path && toStone(x, z) > 3.4 && !(gapMiss(x, z, groveGap) < 0 && toStone(x, z) < 26);
  // The Keeper rides down the ridge from the south. Leave that opening
  // between the trunks before laying their roots and the ferns beneath.
  const trees = GROVE_TREES.filter(([e, s, kind, scale]) =>
    (!story || s < 0 || Math.abs(e + .136 * s) > 7.2) &&
    gapMiss(sx + e, sz + s, groveGap) > (kind < 2 ? 1.6 * scale : 0)
  ).map(([e, s, kind, scale, hue]) => {
    const col = kind === 0 ? V.lerp([0.018, 0.060, 0.030], [0.060, 0.108, 0.030], hue)
      : kind === 1 ? V.lerp([0.052, 0.126, 0.020], [0.168, 0.198, 0.024], hue)
        : V.lerp([0.060, 0.112, 0.032], [0.150, 0.180, 0.045], hue);
    // (shut: the canopy is closed over the grove, so its trees have shed their low boughs.)
    return { x: sx + e, z: sz + s, kind, scale, col, sink: 0.35, up: 5, turn: rng() * TAU, aspect: 0.9 + 0.22 * rng(), rand: rng(), shut: 14 };
  });

  const clutter = [];
  const add = (x, z, kind, scale, col, sink = 0, turn = rng() * TAU) => clutter.push({ x, z, kind, scale, col, sink, up: 0.5, turn, aspect: 0.88 + 0.26 * rng(), rand: rng() });
  const green = () => V.lerp([0.046, 0.122, 0.020], [0.150, 0.230, 0.030], rng());
  // Ferns crowd the feet of the trees.
  for (const t of trees) {
    if (t.kind > 1) continue;
    for (let i = 3 + rng.int(6); i > 0; i--) {
      const a = rng() * TAU, r = (0.8 + rng() * 3.1) * Math.max(t.scale, 1) * 0.85;
      const x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r;
      if (clear(x, z, 2.0)) add(x, z, 1, rng.range(0.75, 1.5), green());
    }
    if (rng() < 0.55) {
      const a = rng() * TAU, r = (0.62 + rng() * 0.5) * t.scale;
      const x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r;
      if (clear(x, z, 1.4)) add(x, z, 3, rng.range(1.0, 1.9), rng() < 0.4 ? [0.46, 0.075, 0.03] : [0.34, 0.2, 0.09]);
    }
  }
  // And lean in over both edges of the path.
  let walked = 0;
  for (let i = 0; i + 1 < GROVE_PATH.length && walked < 74; i++) {
    const [ax, az] = GROVE_PATH[i], [bx, bz] = GROVE_PATH[i + 1];
    const L = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / L, nz = (bx - ax) / L;
    for (let d = 0; d < L; d += 0.85, walked += 0.85) {
      for (const hand of [-1, 1]) {
        if (rng() > 0.52) continue;
        const off = hand * (1.65 + rng() * 2.1);
        const x = ax + ((bx - ax) * d) / L + nx * off, z = az + ((bz - az) * d) / L + nz * off;
        if (toStone(x, z) > 7.5 && clear(x, z, 1.5)) add(x, z, 1, rng.range(0.52, 1.0) * (Math.abs(off) > 2.6 ? 1.2 : 0.85), green());
      }
    }
  }
  // A rim round the opening, left low toward the face of the stone and toward the arch.
  for (let a = 0; a < TAU; a += 0.21) {
    const r = 6.6 + rng() * 2.8;
    const x = sx + Math.cos(a) * r, z = sz + Math.sin(a) * r;
    const facing = Math.cos(a) * 0.717 + Math.sin(a) * 0.697;
    if (facing < 0.7 && gapMiss(x, z, groveGap) > 0.5 && clear(x, z, 2.1) && rng() < 0.72) add(x, z, 1, rng.range(0.55, 1.05), green());
  }
  // Mossy boulders, fallen trunks, a few flowers where the sun gets in.
  for (const [e, s, k] of [[4.9, -6.4, 2.4], [-6.3, 6.1, 1.8], [19.8, -3.7, 1.6], [33.6, 9.9, 2.8], [11.4, 6.2, 1.2], [47.0, 1.6, 1.5], [2.6, 8.4, 1.3], [24.8, -6.9, 2.1], [-3.4, -7.9, 1.1]]) {
    add(sx + e, sz + s, 0, k, V.lerp([0.15, 0.148, 0.118], [0.27, 0.25, 0.2], rng()), 0.06 * k);
  }
  for (const [e, s, turn, k] of [[13.6, -11.8, 0.45, 1.2], [-12.4, 14.2, 2.25, 1.05], [35.5, 20.5, 1.2, 0.95], [27.2, -9.6, -0.25, 0.9]]) {
    add(sx + e, sz + s, 4, k, [0.115, 0.072, 0.042], 0.05, turn);
  }
  for (let i = 0; i < 26; i++) {
    const a = rng() * TAU, r = 2.2 + rng() * 5.6;
    const x = sx + Math.cos(a) * r, z = sz + Math.sin(a) * r;
    if (pathDistance(x, z) > 1.3 && toStone(x, z) > 1.8) add(x, z, 2, rng.range(0.7, 1.15), rng() < 0.55 ? [0.86, 0.85, 0.8] : rng() < 0.5 ? [0.85, 0.62, 0.05] : [0.38, 0.2, 0.7]);
  }

  // Roots: from the trunks near the way, humping over the ground and down to the path's edge.
  const paths = [];
  for (const t of trees) {
    const near = pathDistance(t.x, t.z) < 13.5 || toStone(t.x, t.z) < 22;
    if (!near || t.kind > 1) continue;
    const R = (t.kind === 0 ? 0.36 : 0.46) * t.scale;
    let best = null;
    for (let i = 0; i + 1 < GROVE_PATH.length; i++) {
      const [ax, az] = GROVE_PATH[i], [bx, bz] = GROVE_PATH[i + 1];
      const u = Math.min(1, Math.max(0, ((t.x - ax) * (bx - ax) + (t.z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      const px = ax + (bx - ax) * u, pz = az + (bz - az) * u, d = Math.hypot(px - t.x, pz - t.z);
      if (!best || d < best.d) best = { px, pz, d };
    }
    const heads = Array.from({ length: 6 }, (_, i) => ({ a: (i / 6) * TAU + rng.range(-0.4, 0.4), L: (1.1 + rng() * 1.5) * t.scale * 0.8, w: 1 }));
    if (best.d < 13) {
      const a = Math.atan2(best.pz - t.z, best.px - t.x);
      for (const off of [-0.34, 0.2]) heads.push({ a: a + off + rng.range(-0.08, 0.08), L: Math.min(6.8, Math.max(2, best.d - 0.3 + rng.range(-0.6, 0.5))), w: off > 0 ? 1.0 : 0.75 });
    }
    for (const h of heads) {
      const ph = rng() * TAU, steps = Math.max(6, Math.round(h.L / 0.3));
      const pts = [];
      for (let k = 0; k <= steps; k++) {
        const u = k / steps;
        const a = h.a + Math.sin(u * 5.1 + ph) * 0.24 * u + Math.sin(u * 11.3 + ph * 2) * 0.07;
        const x = t.x + Math.cos(a) * (R * 0.45 + h.L * u), z = t.z + Math.sin(a) * (R * 0.45 + h.L * u);
        const r = R * 0.185 * h.w * (1 - u) ** 1.25 * (1 + 0.22 * Math.sin(u * 23 + ph * 3)) + 0.016;
        const hump = Math.max(0, Math.sin(u * 12 + ph)) * 0.075 * (1 - u);
        const lift = R * 0.72 * (1 - u) ** 4.5 + r * 0.16 + hump - 0.05 * u - Math.max(0, -Math.sin(u * 12 + ph)) * r * 0.75;
        pts.push([[x - sx, lift, z - sz], r]);
        // A side root forking off now and then.
        if (k === Math.floor(steps * 0.4) && rng() < 0.6) {
          const fork = a + (rng() < 0.5 ? -1 : 1) * rng.range(0.6, 1.1), len = h.L * rng.range(0.25, 0.45);
          const side = [0, 1, 2, 3, 4].map((j) => {
            const v = j / 4;
            return [[x - sx + Math.cos(fork + v * 0.3) * len * v, lift * (1 - v) - 0.05 * v, z - sz + Math.sin(fork + v * 0.3) * len * v], r * 0.62 * (1 - v) + 0.012];
          });
          paths.push(side);
        }
      }
      paths.push(pts);
    }
  }
  const b = builder();
  for (const pts of paths) b.tube(pts, 6, 0.62, MAT.LOG, 0.75);

  // Heights, and how much each spot is sheltered from the wind, read in one go.
  const spots = [...trees, ...clutter, { x: sx, z: sz, up: 1 }];
  const ask = [];
  for (const s of spots) {
    ask.push([s.x, s.z]);
    for (const d of [35, 90, 190]) ask.push([s.x - BREEZE[0] * d, s.z - BREEZE[1] * d]);
  }
  const got = land.query(ask, 2);
  spots.forEach((s, i) => {
    s.h = got[i * 4].h;
    let k = 1;
    // In the thick of the wood the trunks break the wind as well as the hill does.
    s.shelter = Math.max(shelterAt(s.x, s.h + s.up, s.z, () => got[i * 4 + k++].h), toStone(s.x, s.z) > 9 ? 0.45 : 0.1);
  });
  const record = (s) => new Float32Array([
    s.x, s.h - s.sink, s.z, s.scale,
    s.col[0], s.col[1], s.col[2], s.kind + 1 + s.shelter * 0.49,
    s.turn, s.aspect, s.shut || 0, s.rand,
  ]);
  const stone = spots.at(-1);
  // The stones of the ford: dark, wet at the waterline, standing clear of the shallows.
  const ford = new Float32Array(FORD_STONES.length * 12);
  FORD_STONES.forEach((s, i) => {
    const t = rng();
    ford.set([s.x, 0.16 - s.size * 0.5 + rng.range(-0.08, 0.12), s.z, s.size, ...V.lerp([0.085, 0.08, 0.068], [0.2, 0.165, 0.115], t), 5, rng() * TAU, 0.8 + rng() * 0.45, 0, rng()], i * 12);
  });
  return {
    ford: { records: ford, count: FORD_STONES.length, centre: FORD_CENTRE },
    centre: [sx + 20, sz + 4],
    trees: trees.map((s) => ({ x: s.x, z: s.z, kind: s.kind, record: record(s) })),
    clutter: clutter.map((s) => ({ x: s.x, z: s.z, kind: s.kind, record: record(s) })),
    roots: { mesh: b.data, record: new Float32Array([sx, stone.h, sz, 1, 0.062, 0.041, 0.025, 8 + 0.2, 0, 1, 0, 0.37]) },
  };
}
