// Shapes for the growing things. Each vertex: position (metres), normal, shade 0..1,
// material, u, v. Cards carry a uv the fragment shader cuts into leaves, needles or petals;
// floor(u) on a card is a small random id for colour variation.
import { V, TAU } from '../core/math.js';
import { createRng, noise3 } from '../core/rng.js';

// Materials; the shaders in vegetation.js use the same numbers.
export const MAT = {
  BARK: 0, BLOB: 1, PETAL: 2, BROAD: 3, NEEDLE: 4, FROND: 5, ROCK: 6, CAP: 7,
  FERN: 8, BLADE: 9, STEM: 10, SEED: 11, CENTRE: 12, PALE: 13, WOOD: 14,
};
export const FLOATS = 10;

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
  const leafCrown = (centre, radii, count, size, heart, rng, mat = MAT.BROAD, shell = 0.7) => {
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
      const shade = Math.max(0.25, Math.min(1, 0.3 + depth * 0.45 + (dir[1] * 0.5 + 0.5) * 0.35));
      card(base, V.scale(along, s), V.scale(across, s * 0.5), out, shade * 0.85, mat, rng.int(8), shade);
    }
  };
  return { data, tri, tube, card, strip, clump, leafCrown };
}

// A branch from a point on the trunk, out and up, as a tapering bent tube.
function branch(b, from, dir, len, r0, rise, sides, rng) {
  const pts = [];
  for (let k = 0; k <= 3; k++) {
    const u = k / 3;
    pts.push([[from[0] + dir[0] * len * u, from[1] + rise * len * (u - u * u * 0.35) + rng.range(-0.05, 0.05), from[2] + dir[2] * len * u], r0 * (1 - u * 0.75)]);
  }
  b.tube(pts, sides, 0.5, MAT.BARK, 0.7);
  return pts[3][0];
}

function conifer(level) {
  const b = builder();
  const rng = createRng(11);
  if (level === 'near') {
    // Trunk all the way up, so a burnt tree stands as a spire.
    b.tube([[[0, -0.8, 0], 0.4], [[0, 1.5, 0], 0.3], [[0.03, 5, 0], 0.2], [[0, 8.5, 0], 0.1], [[0, 11.6, 0], 0.02]], 7, 0.45, MAT.BARK, 0.6);
    const tiers = 11;
    for (let t = 0; t < tiers; t++) {
      const k = t / (tiers - 1);
      const y = 1.6 + k * 9.4;
      const len = 3.1 * (1 - k * 0.84) + 0.35;
      const arms = t < 3 ? 7 : t < 7 ? 6 : 5;
      const turn = rng() * TAU;
      for (let a = 0; a < arms; a++) {
        const ang = turn + (a / arms) * TAU + rng.range(-0.2, 0.2);
        const dir = [Math.cos(ang), 0, Math.sin(ang)], side = [-dir[2], 0, dir[0]];
        const l = len * rng.range(0.85, 1.12);
        // Bare inner limb, then a drooping needle spray in two pieces.
        if (t < 6) b.tube([[[0, y - 0.12, 0], 0.045 * (1 - k * 0.6)], [[dir[0] * l * 0.4, y - 0.1, dir[2] * l * 0.4], 0.015]], 3, 0.4, MAT.BARK, 0.5);
        const w = l * 0.36;
        const up = V.norm([dir[0] * 0.25, 1, dir[2] * 0.25]);
        const mid = [dir[0] * l * 0.5, y + l * 0.05, dir[2] * l * 0.5];
        const sh = 0.38 + k * 0.32;
        b.card([dir[0] * 0.15, y + 0.02, dir[2] * 0.15], V.sub(mid, [dir[0] * 0.15, y + 0.02, dir[2] * 0.15]), V.scale(side, w * 0.8), up, sh * 0.8, MAT.NEEDLE, rng.int(8) * 2, sh);
        const tip = [dir[0] * l, y - l * 0.24, dir[2] * l];
        const upTip = V.norm([dir[0] * 0.55, 1, dir[2] * 0.55]);
        // The outer half: its uv continues at 2*id+1 so the pattern knows which half it is.
        const a0 = V.mad(mid, side, -w), b0 = V.mad(mid, side, w), c0 = V.mad(tip, side, -w * 0.55), d0 = V.mad(tip, side, w * 0.55);
        const id = rng.int(8) * 2 + 1;
        b.tri(a0, b0, c0, up, up, upTip, sh, sh, sh + 0.25, MAT.NEEDLE, [id, 0], [id + 1, 0], [id, 1]);
        b.tri(c0, b0, d0, upTip, up, upTip, sh + 0.25, sh, sh + 0.25, MAT.NEEDLE, [id, 1], [id + 1, 0], [id + 1, 1]);
        // A second, steeper spray across it, so the bough has body from the side.
        const lift = [0, w * 0.75, 0];
        const id2 = rng.int(8) * 2 + 1;
        const m2 = V.add(mid, [0, -0.05, 0]), t2 = V.add(tip, [0, 0.05, 0]);
        const a1 = V.sub(m2, lift), b1 = V.add(m2, lift), c1 = V.mad(t2, lift, -0.6), d1 = V.mad(t2, lift, 0.6);
        b.tri(a1, b1, c1, upTip, upTip, upTip, sh * 0.9, sh * 0.9, sh + 0.15, MAT.NEEDLE, [id2, 0], [id2 + 1, 0], [id2, 1]);
        b.tri(c1, b1, d1, upTip, upTip, upTip, sh + 0.15, sh * 0.9, sh + 0.15, MAT.NEEDLE, [id2, 1], [id2 + 1, 0], [id2 + 1, 1]);
      }
    }
    // The leader.
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI;
      const side = [Math.cos(ang) * 0.32, 0, Math.sin(ang) * 0.32];
      b.card([0, 10.4, 0], [0, 1.5, 0], side, V.norm([side[2], 0.4, -side[0]]), 0.9, MAT.NEEDLE, rng.int(8) * 2 + 1, 1);
    }
    return b.data;
  }
  const near = level !== 'far';
  const tiers = level === 'close' ? 7 : level === 'mid' ? 4 : 2;
  const sides = level === 'close' ? 11 : 5;
  if (level === 'close') b.tube([[[0, -0.8, 0], 0.34], [[0, 3, 0], 0.22]], 5, 0.6);
  for (let t = 0; t < tiers; t++) {
    const k = t / tiers;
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
  }
  return b.data;
}

function broadleaf(level) {
  const b = builder();
  const rng = createRng(23);
  const heart = [0, 5.4, 0];
  if (level === 'near') {
    b.tube([[[0, -0.8, 0], 0.46], [[0.04, 0.6, 0.02], 0.36], [[0.12, 2.4, 0.05], 0.28], [[0.08, 3.6, 0], 0.22], [[0.02, 4.6, 0], 0.13]], 8, 0.45, MAT.BARK, 0.6);
    const clumps = [[0, 6.9, 0, 2.2], [2.0, 5.4, 0.5, 1.7], [-1.8, 5.7, -0.7, 1.75], [0.4, 5.0, 2.0, 1.6], [-0.5, 4.8, -2.0, 1.55], [-1.2, 7.3, 1.1, 1.4], [1.2, 7.2, -1.0, 1.45]];
    clumps.forEach(([x, y, z, r], i) => {
      const from = [0.06 * (i % 3), 2.6 + (i % 4) * 0.5, 0.03 * (i % 2)];
      const d = [x - from[0], 0, z - from[2]], dl = Math.hypot(d[0], d[2]) || 1;
      const len = Math.hypot(dl, y - from[1]);
      if (i) branch(b, from, [d[0] / dl, 0, d[2] / dl], Math.max(dl, 0.6) * 0.95, 0.14, (y - from[1]) / Math.max(dl, 0.6) * 0.8, 5, rng);
      else b.tube([[from, 0.15], [[0.05, 5.6, 0], 0.09], [[0, 6.6, 0], 0.04]], 5, 0.5, MAT.BARK, 0.7);
      // A dark inner mass so gaps read as depth, not sky.
      b.clump([x, y - 0.1, z], r * 0.62, 0.8, 0, heart, i * 7 + 3, MAT.BLOB, 0.35);
      b.leafCrown([x, y, z], [r * 1.05, r * 0.85, r * 1.05], Math.round(16 + r * 9), 1.25, heart, rng, MAT.BROAD, 0.55);
      void len;
    });
    return b.data;
  }
  if (level === 'close') {
    b.tube([[[0, -0.8, 0], 0.45], [[0.12, 2.6, 0.05], 0.27], [[0.05, 4.6, 0], 0.14]], 6, 0.55);
    const clumps = [[0, 6.9, 0, 2.35], [2.0, 5.3, 0.5, 1.75], [-1.8, 5.6, -0.7, 1.8], [0.4, 4.9, 2.0, 1.6], [-0.5, 4.7, -2.0, 1.55], [-1.2, 7.3, 1.1, 1.4], [1.2, 7.2, -1.0, 1.45]];
    clumps.forEach(([x, y, z, r], i) => b.clump([x + rng.range(-0.2, 0.2), y, z], r, 0.8, 1, heart, i * 7 + 3));
  } else if (level === 'mid') {
    b.tube([[[0, -0.8, 0], 0.42], [[0.05, 4.4, 0], 0.2]], 4, 0.55);
    [[0, 6.7, 0, 2.6], [1.8, 5.2, 0.6, 2.0], [-1.7, 5.4, -0.6, 2.0], [0.2, 4.9, -1.9, 1.75], [-0.3, 5.0, 1.9, 1.75]].forEach(([x, y, z, r], i) => b.clump([x, y, z], r, 0.82, 0, heart, i * 5 + 2));
  } else {
    b.clump([0.3, 6.1, 0.2], 2.65, 0.88, 0, heart, 5);
    b.clump([-1.4, 4.9, -0.8], 2.0, 0.82, 0, heart, 9);
    b.clump([1.3, 4.7, 0.9], 1.9, 0.82, 0, heart, 13);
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
    lumps.forEach(([x, y, z, r], i) => b.clump([x, y, z], r, 0.78, 1, heart, 41 + i));
  } else {
    b.clump([0, 0.9, 0], 1.55, 0.7, 0, heart, 47);
  }
  return b.data;
}

// A boulder half sunk in the turf.
function boulder(level) {
  const b = builder();
  const detail = level === 'near' ? 2 : level === 'close' ? 1 : level === 'mid' ? 1 : 0;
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

function fern() {
  const b = builder();
  const rng = createRng(83);
  const fronds = 11;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * TAU + rng.range(-0.2, 0.2);
    const dir = [Math.cos(a), 0, Math.sin(a)], side = [-dir[2], 0, dir[0]];
    const len = rng.range(0.7, 1.05), rise = rng.range(0.55, 0.95);
    const pts = [], ws = [], ns = [], sh = [];
    for (let s = 0; s <= 5; s++) {
      const u = s / 5;
      pts.push([dir[0] * len * u, len * (rise * u * 1.5 - u * u * (rise * 1.2)), dir[2] * len * u]);
      ws.push(len * 0.2 * Math.sin(Math.min(u * 1.05 + 0.04, 1) * Math.PI) + 0.01);
      ns.push(V.norm([dir[0] * (0.2 + u * 0.6), 1, dir[2] * (0.2 + u * 0.6)]));
      sh.push(0.4 + u * 0.6);
    }
    b.strip(pts, ws, side, ns, sh, MAT.FERN, rng.int(8));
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
  const pts = [];
  for (let i = 0; i <= 6; i++) {
    const u = i / 6;
    pts.push([[-1.8 + u * 3.6, 0.12 + Math.sin(u * 3) * 0.04, Math.sin(u * 2.2) * 0.12], 0.24 - u * 0.06 + (i % 2 ? 0.01 : 0)]);
  }
  b.tube(pts, 9, 0.5, MAT.BARK, 0.6);
  // Cut ends showing the rings.
  for (const [k, sg] of [[0, -1], [6, 1]]) {
    const [c, r] = pts[k];
    for (let s = 0; s < 9; s++) {
      const p0 = (s / 9) * TAU, p1 = ((s + 1) / 9) * TAU;
      const a = V.add(c, [0, Math.cos(p0) * r, Math.sin(p0) * r]), bb = V.add(c, [0, Math.cos(p1) * r, Math.sin(p1) * r]);
      const n = [sg, 0, 0];
      if (sg > 0) b.tri(c, a, bb, n, n, n, 0.8, 0.8, 0.8, MAT.WOOD, [0, 0], [Math.cos(p0), Math.sin(p0)], [Math.cos(p1), Math.sin(p1)]);
      else b.tri(c, bb, a, n, n, n, 0.8, 0.8, 0.8, MAT.WOOD, [0, 0], [Math.cos(p1), Math.sin(p1)], [Math.cos(p0), Math.sin(p0)]);
    }
  }
  // Broken stubs of branches.
  for (let i = 0; i < 3; i++) {
    const at = pts[1 + i * 2][0];
    const a = rng.range(0.3, 2.6);
    b.tube([[at, 0.06], [V.add(at, [rng.range(-0.2, 0.2), Math.sin(a) * 0.45, Math.cos(a) * 0.45]), 0.025]], 4, 0.5, MAT.BARK, 0.65);
  }
  // Moss and a fern or two growing from it.
  b.clump([0.3, 0.3, 0], 0.22, 0.4, 1, [0.3, 0, 0], 131, MAT.BLOB, 0.3);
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

// A clump of grass blades, finer close to the eye. Some carry seed heads; one may flower
// (its petals only show where the planting pass says flowers grow).
export function grassClump(fine = false) {
  const b = builder();
  const rng = createRng(fine ? 57 : 53);
  const blades = fine ? 20 : 10;
  const spread = fine ? 0.24 : 0.55;
  for (let i = 0; i < blades; i++) {
    const a = rng() * TAU, r = Math.sqrt(rng()) * spread;
    const base = [Math.cos(a) * r, 0, Math.sin(a) * r];
    const face = rng() * TAU;
    const w = fine ? rng.range(0.009, 0.02) : rng.range(0.018, 0.036);
    const h = fine ? rng.range(0.1, 0.4) : rng.range(0.16, 0.48);
    const side = [Math.cos(face) * w, 0, Math.sin(face) * w];
    const curl = rng.range(0.25, 0.75) * h;
    const lean = [-Math.sin(face), 0, Math.cos(face)];
    const pts = [], ws = [], ns = [], sh = [];
    const segs = 3;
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
    const h = fine ? rng.range(0.42, 0.62) : rng.range(0.5, 0.7);
    const top = V.add(base, [rng.range(-0.08, 0.08), h, rng.range(-0.08, 0.08)]);
    const face = rng() * TAU, side = [Math.cos(face) * 0.004, 0, Math.sin(face) * 0.004];
    b.card(base, V.sub(top, base), side, [0, 1, 0], 0.5, MAT.STEM, 0, 0.9);
    const hs = fine ? 0.08 : 0.11;
    for (const k of [0, 1]) {
      const f2 = face + k * 1.57, s2 = [Math.cos(f2) * 0.018, 0, Math.sin(f2) * 0.018];
      b.card(V.sub(top, [0, hs * 0.15, 0]), [rng.range(-0.02, 0.02), hs, rng.range(-0.02, 0.02)], s2, V.norm([s2[2], 0.5, -s2[0]]), 0.8, MAT.SEED, rng.int(8), 1);
    }
  }
  // A flower head (shown only where the planting pass marks flowers).
  {
    const a = rng() * TAU, r = rng() * spread * 0.5;
    const top = [Math.cos(a) * r, fine ? 0.34 : 0.46, Math.sin(a) * r];
    const base = [top[0], 0, top[2]];
    b.card(base, V.sub(top, base), [0.004, 0, 0], [0, 0.3, 1], 0.5, MAT.STEM + 100, 0, 0.9);
    const s = fine ? 0.04 : 0.07;
    for (let k = 0; k < 5; k++) {
      const p = (k / 5) * TAU;
      const dir = [Math.cos(p), 0.18, Math.sin(p)];
      const across = [-Math.sin(p) * s * 0.42, 0, Math.cos(p) * s * 0.42];
      b.card(V.mad(top, dir, s * 0.1), V.scale(dir, s), across, [0, 1, 0], 1, MAT.PETAL + 100, k, 1);
    }
  }
  return b.data;
}

const levels = (f) => ({ near: () => f('near'), close: () => f('close'), mid: () => f('mid'), far: () => f('far') });
// Trees and the like: conifer, broadleaf, palm, shrub, boulder.
export const SPECIES = [conifer, broadleaf, palm, shrub, boulder].map(levels);
// Ground clutter: stones, fern, flowers, mushrooms, fallen log, bush.
export const CLUTTER = [stones, fern, flowers, mushrooms, fallenLog, bush];
// Trunk radius at scale 1 for walking collision, by SPECIES index (0 = walk through).
export const TRUNK_RADIUS = [0.4, 0.46, 0.3, 0, 0.9];
