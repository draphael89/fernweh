// Shapes for the growing things. Each vertex: position (metres), normal, shade 0..1, leaf flag.
import { V, TAU } from '../core/math.js';
import { createRng, noise3 } from '../core/rng.js';

function builder() {
  const data = [];
  const vert = (p, n, shade, leaf) => data.push(p[0], p[1], p[2], n[0], n[1], n[2], shade, leaf);
  const tri = (a, b, c, na, nb, nc, sa, sb, sc, leaf) => {
    vert(a, na, sa, leaf);
    vert(b, nb, sb, leaf);
    vert(c, nc, sc, leaf);
  };
  const flat = (a, b, c, sa, sb, sc, leaf) => {
    const n = V.norm(V.cross(V.sub(b, a), V.sub(c, a)));
    tri(a, b, c, n, n, n, sa, sb, sc, leaf);
  };
  // Tapered tube along a list of [point, radius].
  const tube = (path, sides, shade, leaf = 0) => {
    for (let s = 0; s + 1 < path.length; s++) {
      for (let i = 0; i < sides; i++) {
        const ring = (k, j) => {
          const a = (j / sides) * TAU;
          const n = [Math.cos(a), 0.15, Math.sin(a)];
          return { p: [path[k][0][0] + Math.cos(a) * path[k][1], path[k][0][1], path[k][0][2] + Math.sin(a) * path[k][1]], n: V.norm(n) };
        };
        const a = ring(s, i), b = ring(s, i + 1), c = ring(s + 1, i), d = ring(s + 1, i + 1);
        tri(a.p, c.p, b.p, a.n, c.n, b.n, shade, shade, shade, leaf);
        tri(b.p, c.p, d.p, b.n, c.n, d.n, shade, shade, shade, leaf);
      }
    }
  };
  // A lumpy ball of leaves. Normals lean away from `heart` so the whole crown shades softly.
  const clump = (centre, radius, squash, detail, heart, seed) => {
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
      const bump = 1 + noise3(v[0] * 2.3 + seed, v[1] * 2.3, v[2] * 2.3, seed) * 0.55;
      const p = [centre[0] + v[0] * radius * bump, centre[1] + v[1] * radius * squash * bump, centre[2] + v[2] * radius * bump];
      const n = V.norm(V.add(V.scale(v, 0.55), V.norm(V.sub(p, heart))));
      const shade = Math.max(0.28, Math.min(1, 0.62 + v[1] * 0.3 + (bump - 1) * 0.7));
      return { p, n, shade };
    });
    for (const [a, b, c] of faces) {
      const A = placed[a], B = placed[b], C = placed[c];
      tri(A.p, B.p, C.p, A.n, B.n, C.n, A.shade, B.shade, C.shade, 1);
    }
  };
  return { data, tri, flat, tube, clump };
}

function conifer(level) {
  const b = builder();
  const rng = createRng(11);
  const near = level !== 'far';
  const tiers = level === 'near' ? 7 : level === 'mid' ? 4 : 2;
  const sides = level === 'near' ? 11 : level === 'mid' ? 5 : 5;
  if (level === 'near') b.tube([[[0, -0.8, 0], 0.34], [[0, 3, 0], 0.22]], 5, 0.6);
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
      b.tri(apex, q, p, [0, 1, 0], nq, np, shadeIn, 0.95, 0.95, 1);
    }
  }
  return b.data;
}

function broadleaf(level) {
  const b = builder();
  const rng = createRng(23);
  const heart = [0, 5.2, 0];
  if (level === 'near') {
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
  const b = builder();
  const rng = createRng(37);
  const lean = (u) => [u * u * 2.1, -0.8 + u * 9.6, 0];
  const steps = near ? 8 : 2;
  const path = [];
  for (let i = 0; i <= steps; i++) path.push([lean(i / steps), 0.34 - (i / steps) * 0.17 + (near && i % 2 ? 0.03 : 0)]);
  b.tube(path, near ? 6 : 3, 0.55);
  const top = lean(1);
  const fronds = near ? 11 : 6;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * TAU + rng() * 0.4;
    const dir = [Math.cos(a), 0, Math.sin(a)], side = [-dir[2], 0, dir[0]];
    const len = rng.range(4.0, 5.4), rise = rng.range(0.9, 2.3);
    const segs = near ? 7 : 2;
    const at = (u) => V.add(top, [dir[0] * u * len, rise * u * 1.9 - u * u * (rise + 2.6), dir[2] * u * len]);
    const width = (u) => Math.sin(Math.min(u * 0.92 + 0.06, 1) * Math.PI) * (near ? 0.95 : 1.1);
    for (let s = 0; s < segs; s++) {
      const u = s / segs, v = (s + 1) / segs;
      const jag = near && s % 2 ? 0.78 : 1;
      const m0 = at(u), m1 = at(v);
      for (const sg of [-1, 1]) {
        const e0 = V.add(V.mad(m0, side, sg * width(u) * jag), [0, -width(u) * 0.34, 0]);
        const e1 = V.add(V.mad(m1, side, sg * width(v)), [0, -width(v) * 0.34, 0]);
        const n = V.norm([side[0] * sg * 0.45, 1, side[2] * sg * 0.45]);
        b.tri(m0, e0, m1, n, n, n, 0.9, 0.72 + u * 0.25, 0.9, 1);
        b.tri(m1, e0, e1, n, n, n, 0.9, 0.72 + u * 0.25, 0.75 + v * 0.25, 1);
      }
    }
  }
  return b.data;
}

function shrub(level) {
  const near = level === 'near';
  const b = builder();
  const heart = [0, 0.4, 0];
  if (near) {
    [[0, 1.0, 0, 1.2], [1.0, 0.65, 0.4, 0.85], [-0.8, 0.7, -0.5, 0.9]].forEach(([x, y, z, r], i) => b.clump([x, y, z], r, 0.78, 1, heart, 41 + i));
  } else {
    b.clump([0, 0.9, 0], 1.55, 0.7, 0, heart, 47);
  }
  return b.data;
}

// A clump of grass blades; some carry a small flower head (leaf = 2).
export function grassClump() {
  const b = builder();
  const rng = createRng(53);
  for (let i = 0; i < 11; i++) {
    const a = rng() * TAU, r = Math.sqrt(rng()) * 0.62;
    const base = [Math.cos(a) * r, 0, Math.sin(a) * r];
    const face = rng() * TAU, w = rng.range(0.028, 0.055), h = rng.range(0.36, 0.84);
    const side = [Math.cos(face) * w, 0, Math.sin(face) * w];
    const bend = [-Math.sin(face) * rng.range(0.07, 0.24), 0, Math.cos(face) * rng.range(0.07, 0.24)];
    const mid = V.add(base, [bend[0] * 0.35, h * 0.62, bend[2] * 0.35]);
    const tip = V.add(base, [bend[0], h, bend[2]]);
    const n = V.norm([-bend[0] * 2, 1, -bend[2] * 2]);
    const l0 = V.sub(base, side), r0 = V.add(base, side), l1 = V.mad(mid, side, -0.65), r1 = V.mad(mid, side, 0.65);
    b.tri(l0, r0, l1, n, n, n, 0.0, 0.0, 0.62, 1);
    b.tri(l1, r0, r1, n, n, n, 0.62, 0.0, 0.62, 1);
    b.tri(l1, r1, tip, n, n, n, 0.62, 0.62, 1, 1);
    if (i < 3) {
      const c = V.add(tip, [0, 0.03, 0]);
      const s = 0.095;
      for (let k = 0; k < 5; k++) {
        const p = (k / 5) * TAU, q = ((k + 1) / 5) * TAU;
        b.tri(V.add(c, [0, 0.014, 0]), V.add(c, [Math.cos(p) * s, 0, Math.sin(p) * s]), V.add(c, [Math.cos(q) * s, 0, Math.sin(q) * s]), [0, 1, 0], [0, 1, 0], [0, 1, 0], 1, 1, 1, 2);
      }
    }
  }
  return b.data;
}

export const SPECIES = [conifer, broadleaf, palm, shrub].map((f) => ({ near: () => f('near'), mid: () => f('mid'), far: () => f('far') }));
