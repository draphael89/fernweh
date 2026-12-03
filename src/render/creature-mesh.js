// Bodies for every creature, built from lofted shapes at species size 1, in metres.
// Local frame: +x right, +y up (y = 0 is the ground under a standing animal), +z forward.
// Per vertex: position, normal, material weights (belly, dark, accent, glow), and a bone
// record (kind, u, side, extra) that the vertex shader poses. Kinds:
//   0 torso   1 neck   2 head   3 jaw   4 ear   5 tail   6..9 legs LF RF LH RH
//   10 wing (u: metres out from the shoulder, w: 0 arm .. 1 hand)   11 bird leg   12 swimmer body
import { V, lerp, smoothstep, clamp } from '../core/math.js';

function builder() {
  const pos = [], nor = [], mat = [], bone = [];
  const surface = (nu, nv, f, closeV = false) => {
    const g = [];
    for (let i = 0; i <= nu; i++) {
      g.push([]);
      for (let j = 0; j <= nv; j++) g[i].push(f(i / nu, j / nv));
    }
    const normal = (i, j) => {
      const a = g[Math.min(i + 1, nu)][j].p, b = g[Math.max(i - 1, 0)][j].p;
      const jn = j + 1 > nv ? (closeV ? 1 : nv) : j + 1, jp = j - 1 < 0 ? (closeV ? nv - 1 : 0) : j - 1;
      const c = g[i][jn].p, d = g[i][jp].p;
      let n = V.cross(V.sub(c, d), V.sub(a, b));
      if (V.len(n) < 1e-10) {
        // Degenerate end of a loft: point along the axis.
        const e = V.sub(g[Math.min(i + 1, nu)][j].p, g[Math.max(i - 1, 0)][j].p);
        n = i === 0 ? V.scale(e, -1) : e;
      }
      return V.len(n) < 1e-12 ? [0, 1, 0] : V.norm(n);
    };
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        for (const [x, y] of [[i, j], [i + 1, j], [i, j + 1], [i, j + 1], [i + 1, j], [i + 1, j + 1]]) {
          const v = g[x][y];
          pos.push(...v.p);
          nor.push(...normal(x, y));
          mat.push(...(v.m || [0, 0, 0, 0]));
          bone.push(...v.b);
        }
      }
    }
  };
  return { pos, nor, mat, bone, surface, get count() { return pos.length / 3; } };
}

// A closed loft whose ends are capped: f(u, v) also returns c, the centre of its ring.
function capped(B, nu, nv, f) {
  B.surface(nu + 2, nv, (u, v) => {
    const i = Math.round(u * (nu + 2));
    const r = f(clamp((i - 1) / nu, 0, 1), v);
    return i === 0 || i === nu + 2 ? { ...r, p: r.c } : r;
  }, true);
}

// A tube along a path. path(u) -> { c: centre, r: [rx, ry], m?, b } ; the cross-section frame
// follows the tangent, with `up` as the reference for its vertical axis.
function tube(B, nu, nv, path, up = [0, 1, 0]) {
  const frames = [];
  for (let i = 0; i <= nu; i++) {
    const u = i / nu;
    const a = path(Math.max(u - 0.01, 0)).c, b = path(Math.min(u + 0.01, 1)).c;
    let t = V.sub(b, a);
    t = V.len(t) < 1e-9 ? [0, 0, 1] : V.norm(t);
    let side = V.cross(t, up);
    if (V.len(side) < 1e-4) side = V.cross(t, [0, 0, 1]);
    side = V.norm(side);
    const vup = V.norm(V.cross(side, t));
    frames.push({ side, vup });
  }
  capped(B, nu, nv, (u, v) => {
    const i = Math.round(u * nu);
    const s = path(u);
    const a = v * Math.PI * 2;
    const f = frames[i];
    const ca = Math.cos(a), sa = Math.sin(a);
    const rx = typeof s.r === 'number' ? s.r : s.r[0], ry = typeof s.r === 'number' ? s.r : s.r[1];
    const p = V.add(s.c, V.add(V.scale(f.side, ca * rx), V.scale(f.vup, sa * ry)));
    const m = typeof s.m === 'function' ? s.m(ca, sa) : s.m;
    return { p, c: s.c, m, b: typeof s.b === 'function' ? s.b(p) : s.b };
  });
}

// Catmull-Rom through points, for smooth profiles.
function spline(points, u) {
  const n = points.length - 1;
  const x = clamp(u, 0, 1) * n;
  const i = Math.min(Math.floor(x), n - 1);
  const t = x - i;
  const p0 = points[Math.max(i - 1, 0)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(i + 2, n)];
  return p1.map((_, k) => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t * t * t));
}

const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// ---------------------------------------------------------------------------------------
// Four-legged animals. A plan gives the body in metres; legs hang straight down from hips.

export const QUADRUPEDS = {
  hare: {
    // torso rings: [z, centre y, half width, half height]
    torso: [[-0.27, 0.25, 0.05, 0.05], [-0.22, 0.27, 0.12, 0.13], [-0.1, 0.27, 0.135, 0.14], [0.04, 0.26, 0.11, 0.115], [0.14, 0.27, 0.085, 0.095], [0.19, 0.29, 0.06, 0.07]],
    neck: { base: [0, 0.29, 0.16], joint: [0, 0.36, 0.22], r: 0.055 },
    head: { len: 0.13, rings: [[0, 0, 0.05, 0.055], [0.04, 0, 0.055, 0.058], [0.09, -0.012, 0.04, 0.04], [0.13, -0.02, 0.018, 0.02]], tilt: -0.5 },
    ears: { at: [0.028, 0.035, 0.03], len: 0.14, w: 0.028, splay: 0.15, back: 0.5, tipDark: 0.75 },
    tail: { base: [0, 0.3, -0.25], len: 0.07, r: 0.035, droop: -0.2, puff: true },
    front: { z: 0.12, x: 0.05, upper: 0.11, lower: 0.13, r: 0.025, foot: 0.03, bend: 1 },
    hind: { z: -0.17, x: 0.07, upper: 0.14, lower: 0.16, r: 0.05, foot: 0.09, bend: -1 },
    graze: 0.9, belly: 0.45,
  },
  deer: {
    torso: [[-0.68, 0.98, 0.07, 0.08], [-0.6, 1.0, 0.17, 0.2], [-0.4, 0.98, 0.21, 0.25], [-0.05, 0.96, 0.22, 0.27], [0.3, 1.0, 0.2, 0.27], [0.5, 1.05, 0.16, 0.22], [0.6, 1.12, 0.1, 0.13]],
    neck: { base: [0, 1.12, 0.52], joint: [0, 1.52, 0.78], r: 0.085 },
    head: { len: 0.36, rings: [[0, 0.02, 0.075, 0.09], [0.1, 0.0, 0.08, 0.085], [0.22, -0.03, 0.05, 0.055], [0.33, -0.05, 0.035, 0.04], [0.36, -0.055, 0.02, 0.025]], tilt: -0.75 },
    ears: { at: [0.06, 0.08, 0.05], len: 0.17, w: 0.06, splay: 0.9, back: 0.3, tipDark: 0.85 },
    tail: { base: [0, 1.06, -0.66], len: 0.16, r: 0.04, droop: -1.2, flag: true },
    front: { z: 0.4, x: 0.12, upper: 0.42, lower: 0.5, r: 0.06, foot: 0.06, bend: 1 },
    hind: { z: -0.46, x: 0.13, upper: 0.46, lower: 0.52, r: 0.085, foot: 0.07, bend: -1 },
    graze: 1.05, belly: 0.5, antlers: true,
  },
  aurochs: {
    torso: [[-1.25, 1.45, 0.12, 0.12], [-1.12, 1.48, 0.36, 0.36], [-0.75, 1.47, 0.46, 0.5], [-0.15, 1.46, 0.5, 0.56], [0.45, 1.55, 0.5, 0.62], [0.85, 1.6, 0.42, 0.55], [1.08, 1.5, 0.28, 0.36]],
    hump: 0.16,
    neck: { base: [0, 1.5, 0.95], joint: [0, 1.52, 1.42], r: 0.3 },
    head: { len: 0.7, rings: [[0, 0.05, 0.23, 0.27], [0.22, 0.0, 0.23, 0.25], [0.46, -0.09, 0.17, 0.17], [0.64, -0.13, 0.16, 0.13], [0.7, -0.14, 0.12, 0.1]], tilt: -0.95 },
    ears: { at: [0.18, 0.1, 0.06], len: 0.17, w: 0.07, splay: 1.45, back: 0.1, tipDark: 0 },
    tail: { base: [0, 1.6, -1.2], len: 0.85, r: 0.05, droop: -1.4, tuft: true },
    front: { z: 0.68, x: 0.27, upper: 0.55, lower: 0.62, r: 0.13, foot: 0.09, bend: 1 },
    hind: { z: -0.82, x: 0.27, upper: 0.6, lower: 0.62, r: 0.16, foot: 0.09, bend: -1 },
    graze: 0.72, belly: 0.55, horns: true, shag: 0.55,
  },
  wolf: {
    // Long and low, a deep chest and a tucked waist; the head carried level, ahead of the shoulders.
    torso: [[-0.6, 0.66, 0.07, 0.08], [-0.52, 0.68, 0.13, 0.14], [-0.32, 0.66, 0.12, 0.13], [-0.05, 0.66, 0.135, 0.17], [0.22, 0.68, 0.16, 0.23], [0.4, 0.72, 0.15, 0.22], [0.52, 0.76, 0.11, 0.14]],
    neck: { base: [0, 0.78, 0.44], joint: [0, 0.84, 0.68], r: 0.12 },
    head: { len: 0.33, rings: [[0, 0.04, 0.105, 0.105], [0.07, 0.035, 0.11, 0.1], [0.14, 0.0, 0.065, 0.065], [0.24, -0.02, 0.045, 0.045], [0.3, -0.025, 0.035, 0.032], [0.33, -0.03, 0.02, 0.02]], tilt: 0.05, jaw: true },
    ears: { at: [0.055, 0.09, 0.03], len: 0.12, w: 0.06, splay: 0.35, back: 0.05, tipDark: 0.6 },
    tail: { base: [0, 0.72, -0.58], len: 0.5, r: 0.075, droop: -1.25, bushy: true },
    front: { z: 0.32, x: 0.085, upper: 0.29, lower: 0.31, r: 0.055, foot: 0.07, bend: 1 },
    hind: { z: -0.38, x: 0.09, upper: 0.31, lower: 0.31, r: 0.07, foot: 0.08, bend: -1 },
    graze: 0.95, belly: 0.5, ruff: 0.55,
  },
  bear: {
    torso: [[-0.98, 0.84, 0.12, 0.12], [-0.9, 0.88, 0.36, 0.34], [-0.55, 0.9, 0.42, 0.42], [-0.05, 0.92, 0.44, 0.46], [0.35, 1.0, 0.42, 0.46], [0.65, 1.0, 0.33, 0.36], [0.82, 0.96, 0.2, 0.22]],
    hump: 0.12,
    // A massive dished head on a short neck, carried low; small round ears set wide.
    neck: { base: [0, 0.95, 0.7], joint: [0, 0.86, 0.98], r: 0.27 },
    head: { len: 0.46, rings: [[0, 0.06, 0.27, 0.26], [0.1, 0.07, 0.29, 0.26], [0.19, 0.03, 0.22, 0.19], [0.27, -0.03, 0.13, 0.12], [0.37, -0.06, 0.1, 0.09], [0.43, -0.065, 0.075, 0.065], [0.46, -0.065, 0.045, 0.04]], tilt: 0.0, jaw: true },
    ears: { at: [0.17, 0.2, 0.08], len: 0.1, w: 0.09, splay: 0.75, back: 0.15, tipDark: 0, round: true },
    tail: { base: [0, 0.92, -0.95], len: 0.1, r: 0.05, droop: -0.6 },
    front: { z: 0.52, x: 0.24, upper: 0.42, lower: 0.42, r: 0.19, foot: 0.2, bend: 1, plantigrade: true },
    hind: { z: -0.66, x: 0.24, upper: 0.42, lower: 0.38, r: 0.2, foot: 0.26, bend: -1, plantigrade: true },
    graze: 0.6, belly: 0.4, shag: 0.25,
  },
};

const LEG_KIND = { LF: 6, RF: 7, LH: 8, RH: 9 };

function buildQuadruped(name, lod) {
  const P = QUADRUPEDS[name];
  const B = builder();
  const hi = lod === 0;
  const NV = hi ? 14 : 6;
  const shag = P.shag || 0;
  // Torso: a smooth loft through the rings, with a hump over the shoulders.
  const rings = P.torso;
  const z0 = rings[0][0], z1 = rings[rings.length - 1][0];
  const halfLen = (z1 - z0) / 2;
  // The torso's ring at a given z: [centre y, half width, half height].
  const torsoAt = (z) => {
    for (let i = 0; i < rings.length - 1; i++) {
      const a = rings[i], b = rings[i + 1];
      if (z <= b[0] || i === rings.length - 2) {
        const t = clamp((z - a[0]) / (b[0] - a[0]), 0, 1);
        return [lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t)];
      }
    }
    return [rings[0][1], rings[0][2], rings[0][3]];
  };
  capped(B, hi ? 22 : 7, NV, (u, v) => {
    const r = spline(rings, u);
    const a = v * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const zN = (r[0] - (z0 + z1) / 2) / halfLen;
    let hh = r[3];
    if (P.hump && sa > 0) hh += P.hump * Math.exp(-(((zN - 0.55) / 0.3) ** 2)) * sa;
    // Shaggy coats: a ragged lower edge to the fur along the belly and chest.
    let rw = r[2];
    if (shag && hi) {
      const fringe = smoothstep(-0.2, -0.9, sa) * shag * 0.16 * (0.6 + 0.4 * hash(Math.round(u * 22) * 7 + Math.round(v * NV)));
      hh += fringe * (zN > -0.6 ? 1 : 0.3);
      rw *= 1 + shag * 0.08 * smoothstep(0.3, 1, zN);
    }
    const p = [ca * rw, r[1] + sa * hh, r[0]];
    const belly = smoothstep(-0.25, -0.8, sa);
    const back = smoothstep(0.55, 1.0, sa);
    // Rump patch for deer, saddle stripe for the aurochs.
    let m = [belly * P.belly, back * 0.35, 0, 0];
    if (name === 'deer') m[0] = Math.max(m[0], smoothstep(-0.55, -0.85, zN) * smoothstep(-0.4, 0.4, sa) * 0.9);
    if (name === 'aurochs') m[0] = Math.max(belly * 0.15, smoothstep(0.93, 0.995, sa) * 0.8 * smoothstep(-0.9, -0.5, zN) * smoothstep(0.95, 0.6, zN));
    if (name === 'wolf') m = [belly * 0.7, back * 0.55, 0, 0];
    return { p, c: [0, r[1], r[0]], m, b: [0, zN, 0, 0] };
  });

  // Neck: from base to head joint, thick where it meets the shoulders.
  const N = P.neck;
  tube(B, hi ? 8 : 3, NV, (u) => {
    // The neck starts deep inside the chest, so its root never shows as a ring.
    const deep = [N.base[0], N.base[1] - 0.25 * N.r, N.base[2] - 1.2 * N.r];
    const c = u < 0.2 ? V.lerp(deep, N.base, u / 0.2) : V.lerp(N.base, N.joint, (u - 0.2) / 0.8);
    const k = u < 0.2 ? 0 : (u - 0.2) / 0.8;
    const r = N.r * lerp(name === 'deer' ? 1.9 : 1.45, 0.85, k) * (1 + (P.ruff || 0) * Math.exp(-(((k - 0.3) / 0.35) ** 2)));
    const shagR = shag ? 1 + shag * 0.5 * (1 - k) : 1;
    const t = torsoAt(c[2]);
    const inside = c[2] < rings[rings.length - 1][0];
    const rx = Math.min(r * shagR, inside && k < 0.35 ? t[1] * 0.92 : 1e9), ry = Math.min(r * 1.15 * shagR, inside && k < 0.35 ? t[2] * 0.92 : 1e9);
    return { c, r: [rx, ry], m: (ca, sa) => [smoothstep(-0.2, -0.9, sa) * P.belly * (name === 'wolf' ? 1.2 : 0.8), smoothstep(0.6, 1, sa) * 0.3, 0, 0], b: [1, u, 0, 0] };
  });

  // Head along its own axis, tilted down from the joint.
  const H = P.head;
  const tilt = H.tilt;
  const toHead = (s, y, x = 0) => {
    // Head-local (s forward, y up) to body, around the head joint.
    const c = Math.cos(tilt), sn = Math.sin(tilt);
    return [N.joint[0] + x, N.joint[1] + y * c + s * sn, N.joint[2] + s * c - y * sn];
  };
  const hr = H.rings;
  capped(B, hi ? 12 : 4, NV, (u, v) => {
    const r = spline(hr, u);
    const a = v * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    // Eyes: a dark glossy spot on each side, a little behind the middle.
    const eye = hi ? Math.exp(-(((r[0] - H.len * 0.3) / (H.len * 0.07)) ** 2) - ((sa - 0.45) / 0.22) ** 2) * smoothstep(0.55, 0.85, Math.abs(ca)) : 0;
    const muzzle = smoothstep(0.65, 0.95, u);
    let m = [smoothstep(-0.2, -0.8, sa) * 0.5, muzzle * 0.9, 0, 0];
    if (name === 'aurochs') m = [muzzle * 0.9 + smoothstep(-0.3, -0.9, sa) * 0.2, 0.05, 0, 0];
    if (name === 'bear') m = [muzzle * 0.8, muzzle * 0.3 * smoothstep(0.92, 1, u), 0, 0];
    if (name === 'wolf') m = [smoothstep(-0.1, -0.7, sa) * 0.9 + muzzle * 0.3, smoothstep(0.92, 1, u), 0, 0];
    if (eye > 0.4) m = [0, 1, 0, 1];
    const lower = H.jaw && sa < -0.15 && r[0] > H.len * 0.2;
    return { p: toHead(r[0], r[1] + sa * r[3], ca * r[2]), c: toHead(r[0], r[1], 0), m, b: [lower ? 3 : 2, u, 0, 0] };
  });

  // Ears.
  const E = P.ears;
  for (const side of [-1, 1]) {
    const base = toHead(E.at[2], E.at[1], side * E.at[0]);
    const dir = V.norm([side * Math.sin(E.splay), Math.cos(E.splay) * Math.cos(E.back), -Math.sin(E.back) * Math.cos(E.splay)]);
    B.surface(hi ? 5 : 2, hi ? 6 : 3, (u, v) => {
      const w = E.w * (E.round ? Math.sqrt(Math.max(1 - (2 * u - 1) ** 2, 0)) + 0.3 : Math.sin(Math.min(u * 1.1 + 0.15, 1) * Math.PI) ** 0.7) * (1 - u ** 4 * 0.9);
      const a = v * Math.PI * 2;
      const across = [side * Math.cos(E.splay) * 0, 0, 1];
      const c = V.add(base, V.scale(dir, u * E.len));
      const p = V.add(c, V.add(V.scale(V.norm(V.cross(dir, [0, 0, 1])), Math.cos(a) * w * 0.35), V.scale(across, Math.sin(a) * w)));
      return { p, m: [0.3 * smoothstep(0.2, -0.6, Math.sin(a)), E.tipDark ? smoothstep(E.tipDark - 0.1, E.tipDark + 0.05, u) : 0, 0, 0], b: [4, u, side, 0] };
    }, true);
  }

  // Antlers: a curving beam with tines; drawn for stags only (the shader hides kind-2 extra = 1).
  if (P.antlers && hi !== null) {
    for (const side of [-1, 1]) {
      const base = toHead(0.05, 0.08, side * 0.05);
      const beam = (u) => V.add(base, [side * (0.12 * u + 0.28 * u * u), 0.55 * u - 0.05 * u * u * u, -0.32 * u + 0.25 * u * u * u]);
      tube(B, hi ? 10 : 3, hi ? 5 : 3, (u) => ({ c: beam(u), r: lerp(0.028, 0.008, u), m: [0, 0, 1, 0], b: [2, u, side, 1] }));
      const tines = hi ? [[0.1, [0, 0.12, 0.2]], [0.3, [side * 0.02, 0.14, 0.18]], [0.55, [side * 0.03, 0.15, 0.12]], [0.75, [side * 0.06, 0.13, -0.02]], [0.88, [side * 0.02, 0.12, 0.08]]] : [[0.3, [0, 0.14, 0.18]], [0.7, [0, 0.15, 0.1]]];
      for (const [t, d] of tines) {
        const s = beam(t);
        tube(B, hi ? 4 : 1, 3, (u) => ({ c: V.add(s, V.scale(d, u * (1.05 - t * 0.4))), r: lerp(0.016, 0.004, u), m: [0, 0, 1, 0], b: [2, u, side, 1] }));
      }
    }
  }
  // The aurochs' great lyre horns: out, forward and up.
  if (P.horns) {
    for (const side of [-1, 1]) {
      const base = toHead(0.06, 0.18, side * 0.16);
      tube(B, hi ? 12 : 4, hi ? 6 : 3, (u) => {
        // Out to the side, sweeping forward, then up and in at the dark tips.
        const c = V.add(base, [side * (0.5 * u + 0.08 * u * u - 0.3 * u * u * u), 0.04 * u + 0.42 * u * u, 0.12 * u + 0.38 * u * u - 0.12 * u * u * u]);
        return { c, r: lerp(0.1, 0.012, u ** 0.8), m: [0, smoothstep(0.6, 0.9, u) * 0.95, 1 - smoothstep(0.6, 0.9, u), 0], b: [2, u, side, 2] };
      });
    }
  }

  // Tail.
  const T = P.tail;
  tube(B, hi ? 7 : 2, hi ? 6 : 3, (u) => {
    const ang = T.droop * u;
    const c = V.add(T.base, [0, Math.sin(ang) * T.len * u * 0.9 + (T.puff ? 0.02 * u : 0), -Math.cos(ang * 0.6) * T.len * u]);
    let r = T.r * (1 - u * 0.6);
    if (T.bushy) r = T.r * (0.8 + 1.2 * Math.sin(Math.min(u * 1.1, 1) * Math.PI) ** 0.7) * (1 - u ** 6 * 0.8);
    if (T.puff) r = T.r * Math.sin(Math.min(u * 1.3 + 0.2, 1) * Math.PI) ** 0.5 + 0.005;
    if (T.tuft) r = T.r * (0.6 + 1.4 * smoothstep(0.75, 0.9, u) * (1 - smoothstep(0.96, 1, u)));
    const m = T.flag || T.puff ? (ca, sa) => [smoothstep(0.2, -0.6, sa), 0, 0, 0] : [0, T.tuft || name === 'wolf' ? smoothstep(0.75, 0.95, u) : 0.2, 0, 0];
    return { c, r, m, b: [5, u, 0, 0] };
  });

  // Legs: straight down from each hip; the shader folds them at the joint by IK.
  for (const [key, L] of [['LF', P.front], ['RF', P.front], ['LH', P.hind], ['RH', P.hind]]) {
    const side = key[0] === 'L' ? -1 : 1;
    const total = L.upper + L.lower;
    const hipY = hipHeight(P, key[1] === 'F');
    const hindLeg = key[1] === 'H';
    // The leg begins well inside the body, so the top of the thigh never shows as a plate.
    const tz = torsoAt(L.z);
    const top = -Math.min(L.upper * 0.45, Math.max(tz[0] + tz[2] * 0.4 - hipY, 0.02));
    const emerge = hipY - (tz[0] - tz[2]);     // depth below the hip where the leg leaves the body
    tube(B, hi ? 14 : 5, hi ? 8 : 4, (u) => {
      const s = lerp(top, total, u);
      const thigh = Math.exp(-((Math.max(s, 0) / (L.upper * 0.75)) ** 2)) * (s < 0 ? lerp(0.55, 1, smoothstep(top, 0, s)) : 1);
      let r = L.r * (0.42 + 0.95 * thigh) * (hindLeg ? 1 : 0.95);
      // Hock or knee knob, then slender cannon, then a hoof or a broad paw.
      r *= 1 + 0.18 * Math.exp(-(((s - L.upper) / 0.05) ** 2));
      const near = smoothstep(total - L.foot * 1.2, total, s);
      if (L.plantigrade) r = Math.max(r, L.r * 0.65);
      r = lerp(r, L.r * (L.plantigrade ? 0.75 : 0.5), near * 0.6);
      const rz = r * (1 + thigh * (hindLeg ? 0.9 : 0.5));
      const zoff = thigh * (hindLeg ? -0.25 : 0.1) * L.r;
      const shagR = shag ? 1 + shag * 0.7 * thigh : 1;
      const dark = name === 'aurochs' || name === 'bear' ? 0.3 + 0.6 * smoothstep(0.4, 0.9, u) : smoothstep(total - L.foot * 1.4, total, s);
      // Inside and just below the body the thigh stays within the flank.
      let rx = r * shagR;
      if (s < emerge + 0.08) rx = Math.min(rx, Math.max(tz[1] * 0.96 - L.x, r * 0.55));
      return { c: [0, -s, zoff], r: [rx, rz * shagR], m: [0, dark, 0, 0], b: [LEG_KIND[key], s, side, 0] };
    }, [0, 0, 1]);
    // A hoof cap or paw pad at the foot, pointing forward.
    if (hi || L.plantigrade) {
      tube(B, hi ? 3 : 1, hi ? 6 : 3, (u) => ({
        c: [0, -total + 0.005 + 0.01 * (1 - u), (u - 0.25) * L.foot * (L.plantigrade ? 1.2 : 0.9)],
        r: [L.r * (L.plantigrade ? 0.75 : 0.45) * (1 - u * u * 0.5), L.r * 0.25 * (1 - u * 0.5)],
        m: [0, 0.95, 0, 0], b: [LEG_KIND[key], total, side, 1],
      }));
    }
  }
  // Offset every leg vertex so its position is relative to its hip (the shader adds the hip back).
  return { B, P };
}

export function hipHeight(P, front) {
  const L = front ? P.front : P.hind;
  return L.upper + L.lower;
}

// Hip positions in body space at rest: legs hang down to y = 0.
export function hips(P) {
  return {
    F: [P.front.x, hipHeight(P, true), P.front.z],
    H: [P.hind.x, hipHeight(P, false), P.hind.z],
  };
}

// ---------------------------------------------------------------------------------------
// Birds. Body loft along z, neck and head, wings that the shader flaps and folds.

export const BIRDS = {
  eagle: { len: 1.0, span: 2.3, body: 0.15, neck: 0.12, head: 0.065, beak: 0.08, hook: true, legLen: 0.2, tail: 0.32, tailW: 0.2, wingChord: 0.42, fingers: 6, standY: 0.32 },
  raven: { len: 0.62, span: 1.25, body: 0.085, neck: 0.06, head: 0.045, beak: 0.07, legLen: 0.12, tail: 0.24, tailW: 0.1, wingChord: 0.24, fingers: 5, standY: 0.2 },
  flamingo: { len: 1.0, span: 1.5, body: 0.15, neck: 0.62, head: 0.05, beak: 0.13, bentBeak: true, legLen: 0.82, tail: 0.12, tailW: 0.1, wingChord: 0.3, fingers: 4, standY: 0.95 },
};

function buildBird(name, lod) {
  const P = BIRDS[name];
  const B = builder();
  const hi = lod === 0;
  const NV = hi ? 10 : 5;
  const by = P.standY;     // body centre height when standing
  const L = P.len * 0.5;
  // Body: an egg along z.
  const body = [[-L * 0.62, 0.0, 0.25, 0.25], [-L * 0.45, 0, 0.7, 0.7], [-L * 0.1, 0, 1, 1], [L * 0.25, 0.05, 0.95, 0.92], [L * 0.45, 0.1, 0.6, 0.6]];
  capped(B, hi ? 10 : 4, NV, (u, v) => {
    const r = spline(body, u);
    const a = v * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const w = P.body * r[2], h = P.body * r[3] * 0.9;
    return { p: [ca * w, by + r[1] * P.body + sa * h, r[0]], c: [0, by + r[1] * P.body, r[0]], m: [smoothstep(-0.2, -0.9, sa) * 0.6, 0, 0, 0], b: [0, r[0] / L, 0, 0] };
  });
  // Neck and head. The flamingo's neck is a long S; the shader bends it.
  const base = [0, by + P.body * 0.4, L * 0.38];
  const neckPath = name === 'flamingo'
    ? (u) => V.add(base, [0, Math.sin(u * Math.PI * 0.95) * 0.12 + u * 0.5, 0.05 * u + 0.1 * Math.sin(u * Math.PI * 1.6)])
    : (u) => V.add(base, [0, u * P.neck * 0.6, u * P.neck * 0.8]);
  tube(B, hi ? (name === 'flamingo' ? 14 : 4) : 3, NV, (u) => ({
    c: neckPath(u), r: lerp(name === 'flamingo' ? 0.04 : P.body * 0.55, name === 'flamingo' ? 0.022 : P.head * 0.9, u),
    m: name === 'eagle' ? [0, 0, smoothstep(0.3, 0.9, u) * 0.8, 0] : [0, 0, 0, 0], b: [1, u, 0, 0],
  }));
  const joint = neckPath(1);
  // Head and beak.
  tube(B, hi ? 8 : 3, NV, (u) => {
    const s = u * (P.head * 2 + P.beak);
    const inBeak = s > P.head * 1.6;
    let r = inBeak ? P.head * 0.5 * (1 - (s - P.head * 1.6) / (P.beak + P.head * 0.4)) + 0.003 : P.head * Math.sin(Math.min((s / (P.head * 1.6)) * 0.9 + 0.25, 1) * Math.PI) ** 0.5;
    let c = V.add(joint, [0, 0.01, s]);
    if (P.hook && inBeak) c = V.add(c, [0, -(((s - P.head * 1.6) / P.beak) ** 2) * 0.03, 0]);
    if (P.bentBeak && inBeak) {
      const k = (s - P.head * 1.6) / P.beak;
      c = V.add(joint, [0, 0.01 - k * k * 0.07, P.head * 1.6 + (s - P.head * 1.6) * 0.8]);
      r = P.head * 0.55 * (1 - k * 0.6);
    }
    const eye = hi && !inBeak && Math.abs(s - P.head * 0.9) < P.head * 0.25;
    return {
      c, r: [r, r * 1.05],
      m: (ca, sa) => eye && Math.abs(ca) > 0.6 && sa > 0 ? [0, 1, 0, 1] : inBeak ? (P.bentBeak && s > P.head * 1.6 + P.beak * 0.55 ? [0, 1, 0, 0] : [0, 0, 1, 0]) : name === 'eagle' ? [0, 0, 0.7, 0] : [0, 0, 0, 0],
      b: [2, u, 0, 0],
    };
  });
  // Wings: an arm and hand surface out from each shoulder, with separated primaries.
  for (const side of [-1, 1]) {
    const half = P.span / 2 - P.body * 0.5;
    const chord = P.wingChord;
    B.surface(hi ? 14 : 5, hi ? 3 : 1, (u, v) => {
      const x = u * half * 0.68;
      const s = u;
      const c = chord * lerp(1, 0.75, s) * (name === 'flamingo' ? 0.9 : 1);
      const z = 0.06 - v * c + 0.05 * Math.sin(s * Math.PI);
      const y = 0.04 * Math.sin(v * Math.PI) * (1 - s * 0.5);
      const m = [smoothstep(0.6, 0.0, v) * (name === 'eagle' ? 0 : 0.3), name === 'flamingo' ? smoothstep(0.55, 0.95, v) * smoothstep(0.3, 0.9, s) : smoothstep(0.75, 1, v) * 0.6, 0, 0];
      return { p: [side * (P.body * 0.5 + x), by + P.body * 0.3 + y, z], m, b: [10, x, side, 0.6 * u] };
    });
    // Hand and primaries.
    const n = hi ? P.fingers : 2;
    for (let k = 0; k < n; k++) {
      const t = k / Math.max(n - 1, 1);
      const len = half * lerp(0.42, 0.3, t);
      const angle = lerp(-0.08, 0.65, t);
      B.surface(hi ? 5 : 2, 1, (u, v) => {
        const w = chord * 0.17 * Math.sin(Math.min(u * 0.9 + 0.15, 1) * Math.PI) ** 0.6;
        const across = (v - 0.5) * 2 * w;
        const x0 = half * 0.66, z0 = 0.06 - chord * 0.75 * lerp(0.15, 0.8, t);
        const x = x0 + Math.cos(angle) * u * len - Math.sin(angle) * across * 0.3;
        const z = z0 - Math.sin(angle) * u * len + Math.cos(angle) * across;
        return { p: [side * (P.body * 0.5 + x), by + P.body * 0.3 + 0.01 + u * u * 0.03, z], m: [0, name === 'raven' ? 0 : smoothstep(0.1, 0.6, u) * 0.9 + (name === 'flamingo' ? 0.1 : 0), 0, 0], b: [10, x, side, 0.6 + 0.4 * u] };
      });
    }
  }
  // Tail.
  B.surface(hi ? 4 : 1, hi ? 4 : 1, (u, v) => {
    const w = P.tailW * lerp(0.4, 1, u) * (v - 0.5) * 2;
    return { p: [w, by + P.body * 0.1 - u * 0.02, -L * 0.5 - u * P.tail], m: [0, name === 'eagle' ? smoothstep(0.7, 1, u) * 0.8 : 0.2, 0, 0], b: [5, u, 0, 0] };
  });
  // Legs (two segments) with feet.
  for (const side of [-1, 1]) {
    const kind = side < 0 ? 6 : 7;
    const ll = P.legLen + (by - P.legLen - 0.0) * 0;
    tube(B, hi ? 6 : 2, 4, (u) => {
      const s = u * by;
      const r = name === 'flamingo' ? 0.011 : lerp(P.body * 0.35, P.body * 0.12, u);
      return { c: [0, -s, 0], r, m: name === 'flamingo' ? [0, 0, 0, 0] : [0, 0, 1, 0], b: [kind, s, side, 0] };
    }, [0, 0, 1]);
    tube(B, hi ? 2 : 1, 3, (u) => ({ c: [0, -by + 0.01, -0.02 + u * (name === 'flamingo' ? 0.1 : 0.08)], r: [0.025, 0.006], m: name === 'flamingo' ? [0, 0, 0, 0] : [0, 0, 1, 0], b: [kind, by, side, 1] }));
    void ll;
  }
  return { B, P };
}

// ---------------------------------------------------------------------------------------
// Swimmers: one loft along z with fins; the shader undulates it.

function buildSwimmer(name, lod) {
  const B = builder();
  const hi = lod === 0;
  if (name === 'fish') {
    const L = 0.55;
    const prof = [[-0.5, 0.0, 0.02, 0.05], [-0.38, 0.0, 0.05, 0.12], [-0.1, 0.01, 0.13, 0.36], [0.15, 0.015, 0.14, 0.38], [0.35, 0.0, 0.1, 0.26], [0.48, -0.01, 0.04, 0.1], [0.5, -0.01, 0.01, 0.02]];
    capped(B, hi ? 12 : 5, hi ? 10 : 5, (u, v) => {
      const r = spline(prof, u);
      const a = v * Math.PI * 2;
      const sa = Math.sin(a);
      const eye = hi && Math.abs(r[0] - 0.38) < 0.03 && sa > 0.1 && sa < 0.6;
      return { p: [Math.cos(a) * r[2] * L * 0.5, r[1] * L + sa * r[3] * L * 0.5, r[0] * L], c: [0, r[1] * L, r[0] * L], m: eye ? [0, 1, 0, 1] : [smoothstep(0.1, -0.6, sa), smoothstep(0.75, 1, sa) * 0.6, 0, 0], b: [12, r[0], 0, 0] };
    });
    // Tail fin and dorsal fin.
    B.surface(2, 2, (u, v) => ({ p: [0, (v - 0.5) * 2 * u * 0.11, -L * 0.48 - u * 0.1], m: [0, 0.3, 0.6, 0], b: [12, -0.5 - u * 0.2, 0, 0] }));
    B.surface(2, 1, (u, v) => ({ p: [0, 0.1 * L + v * 0.05 * (1 - u), (0.1 - u * 0.25) * L], m: [0, 0.6, 0, 0], b: [12, 0.1 - u * 0.25, 0, 0] }));
    return { B };
  }
  if (name === 'dolphin') {
    const L = 2.6;
    const prof = [[-0.5, 0.0, 0.02, 0.02], [-0.42, 0.0, 0.04, 0.05], [-0.25, 0.01, 0.1, 0.12], [0.0, 0.02, 0.16, 0.17], [0.22, 0.02, 0.15, 0.16], [0.36, 0.02, 0.11, 0.12], [0.43, 0.0, 0.06, 0.055], [0.47, -0.01, 0.025, 0.025], [0.5, -0.012, 0.012, 0.012]];
    capped(B, hi ? 18 : 6, hi ? 12 : 6, (u, v) => {
      const r = spline(prof, u);
      const a = v * Math.PI * 2;
      const sa = Math.sin(a);
      const eye = hi && Math.abs(r[0] - 0.385) < 0.012 && Math.abs(sa) < 0.35 && Math.abs(Math.cos(a)) > 0.8;
      const cape = smoothstep(0.35, 0.8, sa) * smoothstep(-0.4, 0.0, r[0]) * smoothstep(0.45, 0.3, r[0]);
      return { p: [Math.cos(a) * r[2] * L * 0.5, r[1] * L + sa * r[3] * L * 0.5, r[0] * L], c: [0, r[1] * L, r[0] * L], m: eye ? [0, 1, 0, 1] : [smoothstep(-0.1, -0.6, sa), cape, 0, 0], b: [12, r[0], 0, 0] };
    });
    // Flukes, dorsal fin, flippers.
    B.surface(hi ? 4 : 2, hi ? 3 : 1, (u, v) => {
      const x = (v - 0.5) * 2 * 0.34 * (0.3 + u);
      return { p: [x, -0.01, -L * 0.48 - u * 0.18 + Math.abs(x) * 0.2], m: [0, 0.3, 0, 0], b: [12, -0.5 - u * 0.07, 0, 0] };
    });
    B.surface(hi ? 4 : 2, 1, (u, v) => ({ p: [0, 0.2 + u * 0.26, (0.02 - u * 0.12 - v * (1 - u) * 0.28) * L * 0.6 - u * 0.12], m: [0, 0.6, 0, 0], b: [12, 0.0 - u * 0.05, 0, 0] }));
    for (const side of [-1, 1]) {
      B.surface(hi ? 3 : 1, 1, (u, v) => ({ p: [side * (0.15 + u * 0.3), -0.15 - u * 0.08, 0.6 - u * 0.15 - v * 0.18 * (1 - u * 0.7)], m: [0.3, 0.3, 0, 0], b: [12, 0.22, side, 0] }));
    }
    return { B };
  }
  // The serpent: 44 m of muscle, with a frill of spines, a ring of pale eyes and a lantern line.
  const L = 44;
  const segs = hi ? 120 : 40;
  const radius = (z) => {
    const t = z / L + 0.5;            // 0 tail tip .. 1 snout
    const body = 1.55 * Math.sin(Math.min(t * 1.25, 1) * Math.PI * 0.5) ** 0.7 * (1 - smoothstep(0.9, 1, t) * 0.45);
    return Math.max(body, 0.02);
  };
  capped(B, segs, hi ? 14 : 7, (u, v) => {
    const z = (u - 0.5) * L;
    const t = u;
    const a = v * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    let r = radius(z);
    let ry = r * 0.9;
    // The head: wide flat skull and a long jaw line.
    const head = smoothstep(0.955, 0.975, t);
    let y = 0;
    if (head > 0) {
      const k = (t - 0.96) / 0.04;
      r = lerp(r, 1.05 * (1 - k * k * 0.75), head);
      ry = lerp(ry, 0.7 * (1 - k * 0.55), head);
      y = 0.15 * head;
    }
    const lantern = hi ? Math.exp(-(((sa + 0.15) / 0.09) ** 2)) * (0.5 + 0.5 * Math.cos(z * 2.1)) ** 12 * smoothstep(0.08, 0.2, t) * smoothstep(0.95, 0.88, t) : 0;
    // Six eyes in two rows, near the brow.
    const eyeRow = Math.abs(ca) > 0.55 && sa > 0.05 && sa < 0.55 && t > 0.972 && t < 0.99 && (Math.abs(((t - 0.972) / 0.006) % 1 - 0.5) < 0.3);
    const scale = 0.5 + 0.5 * Math.sin(z * 7.0 + ca * 3.0);
    const m = eyeRow ? [0, 0, 0, 1] : [smoothstep(-0.3, -0.75, sa) * 0.9, smoothstep(0.55, 0.95, sa) * 0.5 * scale, 0, lantern > 0.3 ? 0.6 : 0];
    return { p: [ca * r, y + sa * ry, z], c: [0, y, z], m, b: [12, z / L, sa < -0.2 && t > 0.965 ? 1 : 0, 0] };
  });
  // A dorsal frill: long spines webbed together, taller behind the head.
  const frill = hi ? 70 : 18;
  B.surface(frill, 2, (u, v) => {
    const z = lerp(-0.38, 0.43, u) * L;
    const h = (0.5 + 1.9 * Math.exp(-(((u - 0.82) / 0.2) ** 2)) + 0.4 * Math.abs(Math.sin(u * frill * 0.5 * Math.PI))) * (1 - smoothstep(0.92, 1, u)) * smoothstep(0, 0.1, u);
    return { p: [0, radius(z) * 0.85 + v * h, z - v * h * 0.5], m: [0, 0.4, 1, v > 0.9 ? 0.25 : 0], b: [12, z / L, 0, 1] };
  });
  // Trailing barbels from the jaw, and swept pectoral fins.
  if (hi) {
    for (const side of [-1, 1]) {
      tube(B, 16, 3, (u) => ({ c: [side * (0.7 + u * 0.8), -0.4 - u * 0.6, L * 0.48 - u * 6.5], r: lerp(0.07, 0.01, u), m: [0, 0.2, 1, u > 0.85 ? 1 : 0], b: [12, (L * 0.48 - u * 6.5) / L, side, 2] }));
      B.surface(4, 2, (u, v) => ({ p: [side * (1.1 + u * 2.4), -0.5 - u * 0.5, L * 0.18 - u * 1.6 - v * (1 - u * 0.6) * 2.0], m: [0, 0.8, 0.2, 0], b: [12, 0.18 - u * 0.04, side, 3] }));
    }
    // Teeth: a pale fringe along the jaw line.
    for (const side of [-1, 1]) {
      for (let k = 0; k < 9; k++) {
        const z = L * 0.5 - 0.3 - k * 0.22;
        tube(B, 1, 3, (u) => ({ c: [side * (0.82 - k * 0.02), -0.05 - u * 0.28, z], r: lerp(0.05, 0.004, u), m: [1, 0, 0, 0.05], b: [12, z / L, 0, 1] }));
      }
    }
  }
  return { B };
}

function finish(B) {
  return {
    pos: new Float32Array(B.pos), nor: new Float32Array(B.nor), mat: new Float32Array(B.mat), bone: new Float32Array(B.bone),
  };
}

export function buildSpecies(name, lod) {
  if (QUADRUPEDS[name]) return { ...finish(buildQuadruped(name, lod).B), plan: QUADRUPEDS[name] };
  if (BIRDS[name]) return { ...finish(buildBird(name, lod).B), plan: BIRDS[name] };
  return { ...finish(buildSwimmer(name, lod).B), plan: null };
}
