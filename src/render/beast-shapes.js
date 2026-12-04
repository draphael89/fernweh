// The bodies of the three creatures that come down from the stars: a heron, a horse and an eye.
// Each is posed afresh from its own clock, in its own frame: [right, up, forward], in metres.
// A pose also returns seven anchors, in the order of the seven stars of its figure.
import { clamp, lerp, smoothstep, TAU } from '../core/math.js';

// Kinds of surface, as the shader knows them.
export const BODY = 0, WING = 1, FEATHER = 2, BRIGHT = 3, DARK = 4, IRIS = 5, VEIL = 6;

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
// A repeatable scatter for feathers and lashes.
const scatter = (i) => { const s = Math.sin(i * 127.1 + 31.7) * 43758.5453; return s - Math.floor(s); };

// Writes vertices into fixed arrays. The same pose always makes the same number of them, so the
// indices are laid once.
export class Sculpt {
  constructor(most = 24000) {
    this.position = new Float32Array(most * 3);
    this.normal = new Float32Array(most * 3);
    this.data = new Float32Array(most * 4);
    this.index = new Uint32Array(most * 6);
    this.low = [0, 0, 0];
    this.high = [0, 0, 0];
    this.reset();
  }

  reset() {
    this.v = 0;
    this.i = 0;
    this.low.fill(1e9);
    this.high.fill(-1e9);
  }

  vertex(p, n, kind, u, w, tag = 0) {
    const k = this.v++;
    this.position.set(p, k * 3);
    this.normal.set(n, k * 3);
    this.data[k * 4] = kind;
    this.data[k * 4 + 1] = u;
    this.data[k * 4 + 2] = w;
    this.data[k * 4 + 3] = tag;
    for (let a = 0; a < 3; a++) {
      if (p[a] < this.low[a]) this.low[a] = p[a];
      if (p[a] > this.high[a]) this.high[a] = p[a];
    }
    return k;
  }

  quad(a, b, c, d) {
    this.index[this.i++] = a; this.index[this.i++] = b; this.index[this.i++] = c;
    this.index[this.i++] = c; this.index[this.i++] = b; this.index[this.i++] = d;
  }

  // Rows of columns, joined.
  join(first, rows, cols) {
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = first + r * cols + c;
        this.quad(a, a + 1, a + cols, a + cols + 1);
      }
    }
  }

  // A smooth tube through control points [[x, y, f], halfWidth, halfHeight], with `fine` rings
  // to each stretch between two of them. Written out in numbers: it is run every frame.
  loft(keys, kind, { sides = 14, fine = 5, tag = 0 } = {}) {
    const n = keys.length;
    const rings = [];                       // x, y, f, width, height, along
    const spline = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
    for (let k = 0; k < n - 1; k++) {
      const a = keys[k > 0 ? k - 1 : 0], b = keys[k], c = keys[k + 1], d = keys[k + 2 < n ? k + 2 : n - 1];
      for (let j = 0; j < fine + (k === n - 2 ? 1 : 0); j++) {
        const t = j / fine;
        rings.push([
          spline(a[0][0], b[0][0], c[0][0], d[0][0], t),
          spline(a[0][1], b[0][1], c[0][1], d[0][1], t),
          spline(a[0][2], b[0][2], c[0][2], d[0][2], t),
          Math.max(0.05, spline(a[1], b[1], c[1], d[1], t)),
          Math.max(0.05, spline(a[2] ?? a[1], b[2] ?? b[1], c[2] ?? c[1], d[2] ?? d[1], t)),
          (k + t) / (n - 1),
        ]);
      }
    }
    const first = this.v;
    const last = rings.length - 1;
    let sx = 1, sy = 0, sz = 0;             // the tube's own "across", carried so it never twists
    const p = [0, 0, 0], nn = [0, 0, 0];
    for (let r = 0; r <= last; r++) {
      const ring = rings[r], next = rings[r < last ? r + 1 : last], prev = rings[r > 0 ? r - 1 : 0];
      let ax = next[0] - prev[0], ay = next[1] - prev[1], az = next[2] - prev[2];
      const al = Math.hypot(ax, ay, az) || 1;
      ax /= al; ay /= al; az /= al;
      // How fast it swells or tapers here: the surface leans back or forward by as much.
      const swell = (next[3] + next[4] - prev[3] - prev[4]) / 2 / al;
      if (r === 0 && Math.abs(ax) > 0.7) { sx = 0; sz = 1; }
      const lean = sx * ax + sy * ay + sz * az;
      sx -= ax * lean; sy -= ay * lean; sz -= az * lean;
      const sl = Math.hypot(sx, sy, sz) || 1;
      sx /= sl; sy /= sl; sz /= sl;
      const ox = sy * az - sz * ay, oy = sz * ax - sx * az, oz = sx * ay - sy * ax;
      const w = ring[3], h = ring[4];
      for (let q = 0; q <= sides; q++) {
        const t = (q / sides) * TAU;
        const c = Math.cos(t), d = Math.sin(t);
        p[0] = ring[0] + sx * c * w + ox * d * h;
        p[1] = ring[1] + sy * c * w + oy * d * h;
        p[2] = ring[2] + sz * c * w + oz * d * h;
        nn[0] = sx * c / w + ox * d / h;
        nn[1] = sy * c / w + oy * d / h;
        nn[2] = sz * c / w + oz * d / h;
        let m = Math.hypot(nn[0], nn[1], nn[2]) || 1;
        nn[0] = nn[0] / m - ax * swell; nn[1] = nn[1] / m - ay * swell; nn[2] = nn[2] / m - az * swell;
        m = Math.hypot(nn[0], nn[1], nn[2]) || 1;
        nn[0] /= m; nn[1] /= m; nn[2] /= m;
        this.vertex(p, nn, kind, ring[5], q / sides, tag);
      }
    }
    this.join(first, rings.length, sides + 1);
  }

  // A surface from a function of (u, v), both 0..1. Each point is asked for once, and the
  // lean of the surface is taken from its neighbours.
  sheet(at, nu, nv, kind, tag = 0) {
    const first = this.v;
    const grid = [];
    for (let i = 0; i <= nu; i++) {
      for (let j = 0; j <= nv; j++) grid.push(at(i / nu, j / nv));
    }
    const cols = nv + 1;
    for (let i = 0; i <= nu; i++) {
      for (let j = 0; j <= nv; j++) {
        const du = sub(grid[Math.min(nu, i + 1) * cols + j], grid[Math.max(0, i - 1) * cols + j]);
        const dv = sub(grid[i * cols + Math.min(nv, j + 1)], grid[i * cols + Math.max(0, j - 1)]);
        this.vertex(grid[i * cols + j], norm(cross(dv, du)), kind, i / nu, j / nv, tag);
      }
    }
    this.join(first, nu + 1, cols);
  }

  // A flat strip along points, `width(u)` across, lying with its face toward `face`.
  strip(points, width, face, kind, tag = 0) {
    const first = this.v;
    const n = points.length;
    for (let i = 0; i < n; i++) {
      const along = norm(sub(points[Math.min(n - 1, i + 1)], points[Math.max(0, i - 1)]));
      const across = norm(cross(along, face));
      const u = i / (n - 1);
      const w = width(u) / 2;
      const nn = norm(cross(across, along));
      this.vertex(add(points[i], mul(across, -w)), nn, kind, u, 0, tag);
      this.vertex(add(points[i], mul(across, w)), nn, kind, u, 1, tag);
    }
    this.join(first, n, 2);
  }

  // A small ball.
  ball(c, r, kind, tag = 0) {
    this.sheet((u, v) => {
      const a = u * TAU, b = (v - 0.5) * Math.PI;
      return [c[0] + Math.cos(a) * Math.cos(b) * r, c[1] + Math.sin(b) * r, c[2] + Math.sin(a) * Math.cos(b) * r];
    }, 10, 6, kind, tag);
  }
}

// ------------------------------------------------------------------ the heron

const HALF_SPAN = 60;

// The leading edge of the wing, out from the shoulder: an S of angle that flaps, the hand
// lagging behind the arm.
function wingBone(beat) {
  const arm = 0.14 + 0.46 * Math.sin(beat * TAU);
  const hand = arm + 0.34 * Math.sin(beat * TAU - 1.25) - 0.06;
  const N = 24, pts = [[4, 2.6]];
  let x = 4, y = 2.6;
  for (let i = 1; i <= N; i++) {
    const r = (i - 0.5) / N;
    const a = lerp(arm, hand, smoothstep(0.28, 0.66, r));
    x += (Math.cos(a) * HALF_SPAN) / N;
    y += (Math.sin(a) * HALF_SPAN) / N;
    pts.push([x, y]);
  }
  return (u) => {
    const k = clamp(u) * N, i = Math.min(N - 1, Math.floor(k)), t = k - i;
    return [lerp(pts[i][0], pts[i + 1][0], t), lerp(pts[i][1], pts[i + 1][1], t), lerp(arm, hand, smoothstep(0.28, 0.66, u))];
  };
}

const leadAt = (u) => (u < 0.42 ? lerp(10, 17, Math.sin((u / 0.42) * Math.PI * 0.5)) : lerp(17, 5, ((u - 0.42) / 0.58) ** 1.6));
const chordAt = (u) => lerp(23, 25, smoothstep(0, 0.34, u)) - 14 * smoothstep(0.42, 1, u);

export function heron(s, { beat, time }) {
  const lift = -Math.sin(beat * TAU - 0.5) * 1.6;           // the body answers each stroke
  const up = (p) => [p[0], p[1] + lift, p[2]];

  // Body, then neck, head and the long beak.
  s.loft([
    [up([0, 0.8, -23]), 0.5, 0.4],
    [up([0, 0.4, -17]), 2.6, 2.2],
    [up([0, -0.4, -8]), 4.0, 4.5],
    [up([0, -0.6, 1]), 4.6, 5.3],
    [up([0, 0.2, 9]), 3.9, 4.3],
    [up([0, 1.2, 16]), 2.6, 2.8],
  ], BODY, { sides: 18 });
  const bob = Math.sin(beat * TAU + 0.9) * 0.9;
  const neck = [
    [[0, 1.0, 12], 3.4, 3.6],
    [[0, -1.8, 19], 2.4, 2.8],
    [[0, -4.4 + bob * 0.3, 25.5], 1.9, 2.3],
    [[0, -0.8 + bob * 0.5, 29.8], 1.7, 2.0],
    [[0, 7.2 + bob * 0.8, 29.8], 1.7, 1.9],
    [[0, 14.0 + bob, 32.6], 1.8, 2.0],
    [[0, 16.8 + bob, 36.8], 2.7, 2.8],
    [[0, 16.4 + bob, 40.8], 2.1, 2.3],
    [[0, 15.5 + bob, 44.2], 1.15, 1.35],
    [[0, 13.4 + bob, 53], 0.7, 0.8],
    [[0, 10.4 + bob, 65], 0.06, 0.06],
  ].map(([p, w, h]) => [up(p), w, h]);
  s.loft(neck, BODY, { sides: 12, fine: 6, tag: 1 });
  for (const side of [-1, 1]) s.ball(up([side * 2.3, 17.4 + bob, 39]), 0.8, BRIGHT);

  // The crest: two long plumes lying back off the head.
  const plume = (root, back, drop, k, width) => {
    const pts = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const wave = Math.sin(t * 7 - time * 2.6 + k * 2.1) * 1.5 * t;
      pts.push(add(root, [wave * 0.5, -drop * t * t + wave + (1 - (2 * t - 1) ** 2) * 1.6, -back * t]));
    }
    s.strip(pts, (u) => width * (1 - u * 0.85), [0.35, 1, 0], FEATHER, k);
  };
  plume(up([0.7, 19.0 + bob, 36]), 21, 1.5, 1, 1.5);
  plume(up([-0.7, 18.6 + bob, 35.5]), 17, 3.5, 2, 1.2);

  // Tail: a short fan.
  for (let i = 0; i < 7; i++) {
    const a = (i - 3) * 0.13;
    const pts = [0, 0.35, 0.7, 1].map((t) => up([Math.sin(a * 1.35) * 17 * t, 0.4 - t * t * 1.5, -18 - Math.cos(a) * 17 * t]));
    s.strip(pts, (u) => 3.4 * Math.sin(Math.min(1, u * 0.8 + 0.2) * Math.PI) + 0.2, [0, 1, 0], FEATHER, i);
  }

  // The long legs, trailing well past the tail, and their toes.
  let foot = null;
  for (const side of [-1, 1]) {
    const sway = (t) => Math.sin(beat * TAU - 1.4 - t * 1.2) * 1.7 * t;
    const keys = [
      [up([side * 2.1, -3.4, -8]), 1.7],
      [up([side * 3.0, -7.4 + sway(0.25), -19]), 1.25],
      [up([side * 3.4, -10.8 + sway(0.55), -35]), 0.9],
      [up([side * 3.6, -16.5 + sway(1), -53]), 0.75],
    ];
    s.loft(keys, BODY, { sides: 7, fine: 4, tag: 2 });
    const end = keys[3][0];
    for (let k = -1; k <= 1; k++) {
      s.loft([[end, 0.6], [add(end, [k * 1.8 + side * 0.4, -1.1, -4.2]), 0.4], [add(end, [k * 3.4 + side * 0.6, -2.8, -7.4]), 0.06]], BODY, { sides: 5, fine: 3, tag: 2 });
    }
    if (side > 0) foot = end;
  }

  // Wings: a broad sail of coverts and secondaries, then the fingered primaries.
  const bone = wingBone(beat);
  const trail = Math.sin(beat * TAU - 0.7);
  let tip = null;
  for (const side of [-1, 1]) {
    s.sheet((u, v) => {
      const span = u * 0.84;
      const [x, y] = bone(span);
      const scallop = 1 + 0.1 * Math.abs(Math.sin(span * Math.PI * 15)) * smoothstep(0.8, 1, v);
      const c = chordAt(span) * scallop;
      const pitch = 0.2 + 0.13 * Math.cos(beat * TAU);
      return up([side * x, y + Math.sin(v * Math.PI) * 2.6 * (1 - span * 0.6) - v * c * pitch - v * v * trail * 4 * (0.3 + span), leadAt(span) - c * v]);
    }, 30, 6, WING, side);
    // The leading edge, a firm line of light.
    const edge = [];
    for (let i = 0; i <= 18; i++) {
      const span = (i / 18) * 0.9;
      const [x, y] = bone(span);
      edge.push(up([side * x, y + 0.25, leadAt(span) + 0.2]));
    }
    s.loft(edge.map((p, i) => [p, 1.35 * (1 - (i / 18) * 0.72), 1.0 * (1 - (i / 18) * 0.7)]), BODY, { sides: 6, fine: 1, tag: 3 });
    for (let i = 0; i < 7; i++) {
      const k = i / 6;
      const root = lerp(0.86, 0.7, k);
      const [x, y, angle] = bone(root);
      const set = lerp(0.08, 0.6, k);
      const from = [side * x, y - k * 0.5 - chordAt(root) * set * (0.2 + 0.13 * Math.cos(beat * TAU)), leadAt(root) - chordAt(root) * set];
      const sweep = lerp(0.1, 1.05, k);                       // outermost nearly straight out
      const length = lerp(27, 17, k * k) - (i === 0 ? 3 : 0);
      const pts = [];
      for (let j = 0; j <= 8; j++) {
        const t = j / 8;
        const bend = (sweep + t * 0.28) * t;
        pts.push(up([
          from[0] + side * Math.cos(sweep + t * 0.18) * Math.cos(angle * 0.9) * length * t,
          from[1] + Math.sin(angle) * length * t + (1 - k) * t * t * (3.5 - trail * 3),
          from[2] - Math.sin(bend) * length * t * 0.75,
        ]));
      }
      s.strip(pts, (u) => 4.3 * Math.sin(Math.min(1, u * 0.72 + 0.2) * Math.PI) ** 0.6 * (1 - u * 0.45) + 0.2, [0, 1, 0], FEATHER, i + side * 10);
      if (side > 0 && i === 1) tip = pts[8];
    }
  }

  return [foot, up([0, -7, -17]), up([0, 0, 1]), tip, up([0, -4.4, 25.5]), up([0, 16.8 + bob, 36.8]), up([0, 10.4 + bob, 65])];
}

// ------------------------------------------------------------------ the horse

// A cycle through key angles: [[phase, a, b, c]], phase rising within 0..1.
function cycle(keys, q) {
  const n = keys.length;
  const p = ((q % 1) + 1) % 1;
  let i = n - 1;
  while (i > 0 && keys[i][0] > p) i--;
  const a = keys[i], b = keys[(i + 1) % n];
  const t = smoothstep(0, 1, (p - a[0]) / (((b[0] - a[0] + 1) % 1) || 1)) * 0.65 + 0.35 * clamp((p - a[0]) / (((b[0] - a[0] + 1) % 1) || 1));
  return a.slice(1).map((v, k) => lerp(v, b[k + 1], t));
}

// Angles from straight down, forward positive. Front: forearm, bend of the knee.
const FORE = [[0, 0.7, 0.05], [0.18, 0.05, 0.02], [0.35, -0.55, 0.25], [0.55, -0.2, 1.9], [0.74, 0.65, 2.1], [0.9, 1.05, 0.35]];
// Hind: thigh, how far the shank folds back from it, how far the cannon folds forward.
const HIND = [[0, 0.7, 0.95, 0.75], [0.18, 0.2, 0.9, 0.8], [0.35, -0.55, 0.55, 0.45], [0.55, -0.75, 1.1, 0.35], [0.74, 0.25, 1.9, 1.5], [0.9, 0.85, 1.35, 1.05]];

const limb = (from, angle, length) => [from[0], from[1] - Math.cos(angle) * length, from[2] + Math.sin(angle) * length];

export function horse(s, { stride, time }) {
  const rise = Math.sin((stride + 0.12) * TAU);
  const rock = Math.sin((stride - 0.08) * TAU) * 0.09;
  // The whole body rocks with the gallop, about its middle.
  const sit = ([x, y, f]) => [x, y * Math.cos(rock) + f * Math.sin(rock) + rise * 2.2, f * Math.cos(rock) - y * Math.sin(rock)];

  s.loft([
    [sit([0, 4.5, -25]), 1.2, 1.6],
    [sit([0, 3.8, -21]), 5.6, 7.2],
    [sit([0, 2.4, -13]), 7.6, 9.8],
    [sit([0, 0.2, -2]), 6.8, 8.2],
    [sit([0, 0.6, 8]), 7.4, 9.6],
    [sit([0, 2.6, 15]), 6.2, 8.6],
    [sit([0, 4.2, 20]), 2.8, 4.2],
  ], BODY, { sides: 20 });

  // Neck and head, nodding against the body.
  const nod = Math.sin((stride + 0.36) * TAU) * 0.1;
  const swing = (p, k) => {
    const y = p[1] - 4, f = p[2] - 13, a = nod * k;
    return sit([p[0], 4 + y * Math.cos(a) + f * Math.sin(a), 13 + f * Math.cos(a) - y * Math.sin(a)]);
  };
  s.loft([
    [swing([0, 2, 11], 0), 5.4, 8.4],
    [swing([0, 10.5, 20.5], 0.5), 3.5, 7.0],
    [swing([0, 18.5, 26.5], 0.8), 2.5, 5.0],
    [swing([0, 23.8, 31.5], 1), 2.6, 3.7],
    [swing([0, 23.2, 35.5], 1), 2.9, 4.5],
    [swing([0, 18.6, 40], 1), 1.9, 3.1],
    [swing([0, 13.4, 44.6], 1), 1.7, 2.1],
    [swing([0, 11.0, 46.6], 1), 1.5, 1.6],
    [swing([0, 10.2, 47.4], 1), 0.3, 0.3],
  ], BODY, { sides: 16, tag: 1 });
  for (const side of [-1, 1]) {
    s.loft([
      [swing([side * 1.8, 26.4, 31.8], 1), 1.2, 1.4],
      [swing([side * 2.5, 30.2, 31.2], 1), 0.8, 1.1],
      [swing([side * 3.0, 33.8, 30], 1), 0.05, 0.05],
    ], BODY, { sides: 7, tag: 1 });
    s.ball(swing([side * 2.7, 22.6, 35.6], 1), 0.85, BRIGHT);
  }

  // Legs at a gallop: the hind pair strike, then the fore.
  let hindHoof = null, foreHoof = null;
  for (const [side, offset] of [[-1, 0.48], [1, 0.62]]) {
    const [a, bend] = cycle(FORE, stride - offset);
    const top = sit([side * 4.6, -2, 13]);
    const knee = limb(top, a, 16);
    const fetlock = limb(knee, a - bend, 13);
    const toe = limb(fetlock, a - bend * 1.25 + 0.35, 3.4);
    s.loft([
      [add(top, [-side * 1.2, 3, -1]), 2.4, 4.2],
      [mix(top, knee, 0.32), 2.2, 3.2],
      [knee, 1.45, 1.8],
      [mix(knee, fetlock, 0.5), 0.95, 1.1],
      [fetlock, 1.25, 1.45],
      [toe, 1.7, 2.1],
      [add(toe, [0, -0.4, 0]), 0.1, 0.1],
    ], BODY, { sides: 9, tag: 2 });
    if (side > 0) foreHoof = toe;
  }
  for (const [side, offset] of [[-1, 0], [1, 0.13]]) {
    const [a, knee, hock] = cycle(HIND, stride - offset);
    const hip = sit([side * 4.8, 0.5, -16]);
    const stifle = limb(hip, a, 13);
    const joint = limb(stifle, a - knee, 13);
    const fetlock = limb(joint, a - knee + hock, 11);
    const toe = limb(fetlock, a - knee + hock + 0.45, 3.4);
    s.loft([
      [add(hip, [-side * 1.2, 2.5, 0]), 3.0, 6.0],
      [mix(hip, stifle, 0.55), 2.8, 4.6],
      [stifle, 2.1, 3.0],
      [mix(stifle, joint, 0.6), 1.3, 1.8],
      [joint, 1.25, 1.75],
      [mix(joint, fetlock, 0.5), 0.95, 1.1],
      [fetlock, 1.25, 1.45],
      [toe, 1.7, 2.1],
      [add(toe, [0, -0.4, 0]), 0.1, 0.1],
    ], BODY, { sides: 9, tag: 2 });
    if (side > 0) hindHoof = toe;
  }

  // Mane and tail, long and streaming.
  const stream = (root, back, rise_, amp, k, width, face) => {
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const wave = Math.sin(t * 8.5 - time * 4.2 + k * 1.7) * amp * t + Math.sin(t * 4 - time * 2.3 + k * 4.1) * amp * 0.6 * t;
      pts.push(add(root, [Math.sin(t * 5 - time * 3 + k) * amp * 0.5 * t, rise_ * t + wave - t * t * 4, -back * t]));
    }
    s.strip(pts, (u) => width * (1 - u) ** 0.7 + 0.12, face, FEATHER, k);
    return pts[14];
  };
  const crest = [[31, 27, 1], [29, 24.5, 0.9], [26.5, 22, 0.8], [23.5, 18, 0.62], [20.5, 14.5, 0.45], [17.5, 12.5, 0.25], [14.5, 11.4, 0.1]];
  for (let i = 0; i < 26; i++) {
    const k = (i / 25) * (crest.length - 1), j = Math.min(crest.length - 2, Math.floor(k)), t = k - j;
    const f = lerp(crest[j][0], crest[j + 1][0], t), y = lerp(crest[j][1], crest[j + 1][1], t), w = lerp(crest[j][2], crest[j + 1][2], t);
    stream(swing([(scatter(i) - 0.5) * 1.6, y, f], w), 13 + scatter(i + 40) * 13, 1.5 + scatter(i + 11) * 7, 2.4, i, 3.2, [1, (scatter(i + 5) - 0.5) * 0.6, 0]);
  }
  stream(swing([0.8, 27.5, 32.5], 1), -7, 2, 1, 31, 2.2, [1, 0.3, 0]);
  let tailTip = null;
  for (let i = 0; i < 26; i++) {
    const end = stream(sit([(scatter(i + 2) - 0.5) * 3, 7.5 + scatter(i) * 2, -23]), 28 + scatter(i + 60) * 22, -9 + scatter(i + 21) * 17, 3.6, i + 40, 3.8, [(scatter(i + 9) - 0.5) * 1.8, 0.35, 0.2]);
    if (i === 3) tailTip = end;
  }

  return [hindHoof, sit([0, 11, -17]), tailTip, sit([0, 10, 11]), swing([0, 27, 31.5], 1), swing([0, 11, 46.6], 1), foreHoof];
}

// ------------------------------------------------------------------ the eye

export function eye(s, { time, gaze }) {
  // It blinks now and then, and its lids breathe.
  const since = (time + 3.1) % 7.3;
  const blink = since < 0.7 ? Math.sin((since / 0.7) * Math.PI) ** 2 : 0;
  const open = (1 - 0.93 * blink) * (1 + Math.sin(time * 0.9) * 0.025);
  const W = 54;
  const arch = (x) => Math.max(0, 1 - (x / W) ** 2) ** 0.9;
  const upper = (x) => 27 * open * arch(x) + x * 0.04;
  const lower = (x) => -22 * open * arch(x) + x * 0.04;
  // Rounded like a ball behind its lids.
  const depth = (x, y) => 20 - ((x / W) ** 2) * 22 - ((y / 30) ** 2) * 11;
  const gx = clamp(gaze[0], -1, 1) * 11, gy = clamp(gaze[1], -1, 1) * 4.5;
  const hold = (x, y) => clamp(y, lower(x) + 0.3, upper(x) - 0.3);

  // The white of it: a faint veil.
  s.sheet((u, v) => {
    const x = (u * 2 - 1) * W, y = lerp(lower(x), upper(x), v);
    return [x, y, depth(x, y) - 2.5];
  }, 40, 10, VEIL);
  // Iris and pupil, kept inside the lids.
  const disc = (r0, r1, around, rings, kind, forward) => s.sheet((u, v) => {
    const a = u * TAU, r = lerp(r0, r1, v);
    const x = gx + Math.cos(a) * r, y = hold(x, gy + Math.sin(a) * r);
    return [x, y, depth(x, y) + forward];
  }, around, rings, kind);
  const pupil = 8.2 + Math.sin(time * 0.6) * 0.9;
  disc(pupil, 22, 72, 6, IRIS, 0);
  disc(0.05, pupil + 0.3, 40, 3, DARK, 0.5);
  disc(pupil - 0.1, pupil + 1.1, 56, 1, BRIGHT, 1.1);
  disc(21.2, 22.4, 72, 1, BRIGHT, 0.9);
  const cx = gx - 4.2, cy = gy + 4.4;
  // Always the same number of points, only shrunk away when the lid is over it.
  s.ball([cx, hold(cx, cy), depth(cx, cy) + 2], hold(cx, cy) === cy ? 2.1 : 0.01, BRIGHT);

  // The lids: two firm curves meeting in fine points.
  const lid = (curve, thick, lift) => {
    const keys = [];
    for (let i = 0; i <= 20; i++) {
      const x = (i / 20) * 2 * (W + 4) - (W + 4);
      const y = curve(clamp(x, -W, W)) + (Math.abs(x) > W ? 0.04 * (x - Math.sign(x) * W) : 0);
      const r = 0.25 + thick * Math.sin((i / 20) * Math.PI) ** 0.7;
      keys.push([[x, y, depth(clamp(x, -W, W), y) + lift], r, r]);
    }
    s.loft(keys, BODY, { sides: 8, fine: 3, tag: 4 });
  };
  lid(upper, 2.6, 1.4);
  lid(lower, 1.5, 1.0);
  // A second, higher fold above, as an eye has.
  const fold = [];
  for (let i = 0; i <= 16; i++) {
    const x = (i / 16) * 1.6 * W - 0.8 * W;
    const y = upper(x) + 7 + 5 * arch(x * 1.15) * (0.4 + 0.6 * open) + (1 - open) * 3;
    fold.push([[x, y, depth(x, y) - 2], 0.15 + 0.85 * Math.sin((i / 16) * Math.PI), 0.15 + 0.85 * Math.sin((i / 16) * Math.PI)]);
  }
  s.loft(fold, BODY, { sides: 6, fine: 3, tag: 4 });

  // Lashes of light, curving off the lids.
  const lash = (x, curve, up, length, k) => {
    const y = curve(x);
    const out = norm([x / W * 1.25, up, 0]);
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push([x + out[0] * length * t, y + out[1] * length * t * (1 - 0.25 * (1 - t)) + up * t * t * length * 0.28 + Math.sin(time * 1.4 + k + t * 3) * t * 0.7, depth(x, y) + 1 + t * 4]);
    }
    s.strip(pts, (u) => 1.9 * (1 - u) + 0.1, [0, 0, 1], FEATHER, k);
  };
  for (let i = 0; i < 17; i++) {
    const x = (i / 16) * 1.84 * W - 0.92 * W;
    lash(x, upper, 1, (11 + 9 * arch(x) + scatter(i) * 4) * (0.7 + 0.3 * open), i);
  }
  for (let i = 0; i < 11; i++) {
    const x = (i / 10) * 1.6 * W - 0.8 * W;
    lash(x, lower, -1, 6 + 4 * arch(x) + scatter(i + 30) * 3, i + 30);
  }
  // The long line drawn out from each corner.
  for (const side of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      pts.push([side * (W + t * 27), side * W * 0.04 + t * t * (side > 0 ? 11 : -6) + Math.sin(t * 5 - time * 1.8) * t * 1.4, -t * 6]);
    }
    s.strip(pts, (u) => 2.4 * (1 - u) + 0.1, [0, 0, 1], FEATHER, 70 + side);
  }

  return [
    [-W, -W * 0.04, 1], [-W * 0.45, upper(-W * 0.45), 7], [W * 0.45, upper(W * 0.45), 7],
    [W, W * 0.04, 1], [W * 0.45, lower(W * 0.45), 6], [-W * 0.45, lower(-W * 0.45), 6], [gx, gy, 12],
  ];
}

export const POSES = [heron, horse, eye];
