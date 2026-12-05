// Reef organisms are built at metre scale. Branched fans, scrolls of plate coral and
// buoyant kelp have different silhouettes even when all colour is lost to distance.
import { createRng } from '../core/rng.js';
import { seaStoneSpines } from '../world/sea-sites.js';
const TAU = Math.PI * 2;
const mix = (a, b, t) => a.map((n, i) => n + (b[i] - n) * t);
const unit = (v) => {
  const n = Math.hypot(...v) || 1;
  return v.map((k) => k / n);
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (p, x, y, z) => [p[0] + x, p[1] + y, p[2] + z];

function sculpture() {
  const pos = [],
    paint = [],
    idx = [];
  function point(p, col) {
    pos.push(...p);
    paint.push(...col);
    return pos.length / 3 - 1;
  }
  function tri(a, b, c) {
    idx.push(a, b, c);
  }
  function quad(a, b, c, d) {
    tri(a, b, c);
    tri(a, c, d);
  }
  function tube(spine, sides, color, rough = 0) {
    const start = pos.length / 3;
    for (let j = 0; j < spine.length; j++) {
      const p = spine[j],
        before = spine[Math.max(0, j - 1)],
        after = spine[Math.min(spine.length - 1, j + 1)];
      const axis = unit([after[0] - before[0], after[1] - before[1], after[2] - before[2]]);
      const e = unit(cross(axis, Math.abs(axis[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1])),
        f = cross(axis, e);
      for (let i = 0; i < sides; i++) {
        const angle = (TAU * i) / sides,
          r = p[3] * (1 + rough * (Math.sin(angle * 3 + j * 0.65) + 0.5 * Math.sin(angle * 7 + j * 1.5)));
        const a = r * Math.cos(angle),
          b = r * Math.sin(angle);
        point(
          add(p, e[0] * a + f[0] * b, e[1] * a + f[1] * b, e[2] * a + f[2] * b),
          color(j / (spine.length - 1), i / sides)
        );
      }
      if (j > 0)
        for (let i = 0; i < sides; i++) {
          const a = start + (j - 1) * sides + i,
            b = start + (j - 1) * sides + ((i + 1) % sides);
          quad(a, b, b + sides, a + sides);
        }
    }
    const last = start + (spine.length - 1) * sides;
    for (let i = 1; i < sides - 1; i++) {
      tri(start, start + i + 1, start + i);
      tri(last, last + i, last + i + 1);
    }
  }
  function ellipsoid(center, radius, col, rings = 8, sides = 12) {
    const start = pos.length / 3;
    for (let j = 0; j <= rings; j++)
      for (let i = 0; i < sides; i++) {
        const v = Math.PI * (j / rings - 0.5),
          u = (TAU * i) / sides;
        point(
          add(
            center,
            radius[0] * Math.cos(v) * Math.cos(u),
            radius[1] * Math.sin(v),
            radius[2] * Math.cos(v) * Math.sin(u)
          ),
          col(j / rings, i / sides)
        );
        if (j) {
          const a = start + (j - 1) * sides + i,
            b = start + (j - 1) * sides + ((i + 1) % sides);
          quad(a, b, b + sides, a + sides);
        }
      }
  }
  return { point, tri, quad, tube, ellipsoid, pos, paint, idx };
}
const bark = [0.12, 0.042, 0.052, 0],
  rose = [0.9, 0.19, 0.17, 0.06],
  peach = [1, 0.48, 0.23, 0.12];
function fan(m, root, size, turn, rng) {
  const at = (x, y, z) =>
    add(
      root,
      size * (x * Math.cos(turn) - z * Math.sin(turn)),
      y * size,
      size * (x * Math.sin(turn) + z * Math.cos(turn))
    );
  const segment = (x, y, z, angle, len, thick, level) => {
    const nx = x + Math.sin(angle) * len,
      ny = y + Math.cos(angle) * len,
      nz = z + rng.range(-0.22, 0.22) * len;
    const color = mix(bark, rose, (5 - level) / 5);
    m.tube(
      [
        [...at(x, y, z), thick * size],
        [...at((x + nx) / 2 + len * 0.07, (y + ny) / 2, (z + nz) / 2), thick * size * 0.84],
        [...at(nx, ny, nz), thick * size * 0.62],
      ],
      4,
      (t) => mix(color, level < 2 ? peach : rose, t * (level < 2 ? 0.85 : 0.22))
    );
    if (!level) return;
    segment(nx, ny, nz, angle * 0.75 - rng.range(0.3, 0.81), len * rng.range(0.65, 0.83), thick * 0.66, level - 1);
    segment(nx, ny, nz, angle * 0.75 + rng.range(0.3, 0.81), len * rng.range(0.65, 0.83), thick * 0.66, level - 1);
  };
  for (const dir of [-1, 0, 1]) segment(0, 0, 0, dir * 0.76, 0.66, 0.123, 4);
}
// Broad scalloped rims curl up to catch the light, the darker underside stays visible.
function plate(m, center, radius, base, edge, rng) {
  const n = 19,
    phase = rng() * TAU,
    rings = [
      [0, -0.25],
      [0.55, -0.12],
      [0.86, 0.06],
      [1, 0.19],
      [0.98, 0.23],
      [0.74, 0.07],
      [0.32, 0.02],
      [0, 0.04],
    ];
  let prev;
  for (let j = 0; j < rings.length; j++) {
    const ring = [];
    for (let i = 0; i < n; i++) {
      const a = (i * TAU) / n,
        w = Math.sin(a * 5 + phase) * 0.075 + Math.sin(a * 3 - phase) * 0.15;
      const r = radius * rings[j][0] * (1 + w);
      const shade = j === 3 || j === 4 ? edge : mix(base, edge, j === 5 ? 0.42 : 0.05);
      ring.push(
        m.point(
          add(
            center,
            Math.cos(a) * r,
            radius * rings[j][1] + r * (0.16 * Math.cos(a + phase) + 0.35 * w),
            Math.sin(a) * r * 0.8
          ),
          shade
        )
      );
    }
    if (prev) for (let i = 0; i < n; i++) m.quad(prev[i], prev[(i + 1) % n], ring[(i + 1) % n], ring[i]);
    prev = ring;
  }
}
function blades(m, rng) {
  for (let strand = 0; strand < 6; strand++) {
    const theta = strand * 2.4,
      h = rng.range(4.6, 9.5),
      xb = Math.cos(theta) * rng(),
      zb = Math.sin(theta) * rng();
    const center = (t) => [xb + Math.sin(t * 3.5 + theta) * t * 0.9, t * h, zb + t * t * 1.9];
    const stem = Array.from({ length: 9 }, (_, i) => [...center(i / 8), 0.052 * (1 - i / 11)]);
    m.tube(stem, 4, (t) => mix([0.055, 0.13, 0.034, 0], [0.37, 0.52, 0.105, 0], t));
    for (let j = 1; j < 11; j++) {
      const t = j / 12,
        base = center(t),
        yaw = j * 2.31 + theta,
        length = rng.range(0.9, 2.65) * (0.7 + 0.3 * Math.sin(t * Math.PI));
      let prev;
      for (let k = 0; k <= 8; k++) {
        const u = k / 8,
          w = 0.195 * Math.sin(Math.PI * u) ** 0.63 * (1 + 0.22 * Math.sin(u * 19)),
          along = length * (u * 0.72 + 0.15 * Math.sin(Math.PI * u));
        const p = add(
          base,
          along * Math.cos(yaw),
          length * (u * 0.4 - 0.55 * Math.sin(Math.PI * u)),
          along * Math.sin(yaw) + 0.55 * u * u
        );
        const row = [-1, 0, 1].map((side) =>
          m.point(
            add(p, -Math.sin(yaw) * w * side, w * (1 - Math.abs(side)) * 0.32, Math.cos(yaw) * w * side),
            mix([0.065, 0.19, 0.045, 0], [0.48, 0.57, 0.09, 0.016], u * 0.6 + (side ? 0 : 0.35))
          )
        );
        if (prev) {
          m.quad(prev[0], prev[1], row[1], row[0]);
          m.quad(prev[1], prev[2], row[2], row[1]);
        }
        prev = row;
      }
    }
  }
}
function fin(m, verts, base, tip) {
  const ids = verts.map((p, i) => m.point(p, i ? tip : base));
  for (let i = 2; i < ids.length; i++) m.tri(ids[0], ids[i - 1], ids[i]);
}
function animal(m, type) {
  if (type === 'fish') {
    m.ellipsoid(
      [0, 0, 0],
      [0.19, 0.34, 0.64],
      (t, u) => {
        const stripe = Math.cos(u * TAU) * 0.4 + Math.sin(t * 11);
        return t < 0.31
          ? [0.73, 0.78, 0.54, 0]
          : stripe < -0.65
            ? [0.075, 0.37, 0.49, 0.02]
            : [0.83, 0.52 + 0.18 * t, 0.11, 0.015];
      },
      8,
      14
    );
    fin(
      m,
      [
        [0, 0, -0.5],
        [0, 0.31, -0.96],
        [0, 0, -0.82],
        [0, -0.31, -0.96],
      ],
      [0.42, 0.32, 0.08, 0],
      [0.92, 0.69, 0.1, 0]
    );
    fin(
      m,
      [
        [0, 0.27, 0.2],
        [0, 0.51, -0.28],
        [0, 0.22, -0.37],
      ],
      [0.17, 0.31, 0.25, 0],
      [0.85, 0.67, 0.18, 0]
    );
    for (const sign of [-1, 1])
      m.ellipsoid([sign * 0.14, 0.073, 0.35], [0.035, 0.052, 0.052], () => [0.015, 0.027, 0.032, 0], 4, 6);
  } else if (type === 'ray') {
    const color = (w, t) =>
      mix([0.055, 0.13, 0.18, 0], [0.34, 0.49, 0.54, 0.015], Math.sin(t * Math.PI) * 0.65 + (1 - w) * 0.25);
    for (const side of [-1, 1]) {
      let prev;
      for (let i = 0; i <= 15; i++) {
        const w = i / 15,
          tip = 5.1 * w,
          front = 1.28 * (1 - w) + 0.75 * Math.sin(w * Math.PI) - 1.05 * w * w;
        const back = -2.0 * (1 - w) - 1.05 * w * w;
        const row = [];
        for (let j = 0; j < 7; j++) {
          const t = j / 6;
          row.push(
            m.point(
              [
                side * tip,
                0.53 * (1 - w * w) * Math.sin(t * Math.PI) * (1 - w) ** 1.1 + 0.24 * w * w,
                front + (back - front) * t,
              ],
              color(w, t)
            )
          );
        }
        if (prev) for (let j = 1; j < 7; j++) m.quad(prev[j - 1], prev[j], row[j], row[j - 1]);
        prev = row;
      }
      m.tube(
        [
          [side * 0.42, 0.06, 1.2, 0.17],
          [side * 0.45, 0.09, 1.61, 0.14],
          [side * 0.54, 0.21, 1.86, 0.055],
        ],
        7,
        () => [0.21, 0.32, 0.35, 0]
      );
    }
    m.tube(
      [
        [0, 0, -1.6, 0.16],
        [0, 0.13, -2.8, 0.1],
        [0.12, 0.25, -5.3, 0.015],
      ],
      7,
      () => [0.075, 0.14, 0.17, 0]
    );
  } else {
    const n = 18,
      rings = 9;
    let prev;
    for (let j = 0; j <= rings; j++) {
      const v = j / rings,
        row = [];
      for (let i = 0; i < n; i++) {
        const u = (i / n) * TAU,
          r = Math.sin(v * Math.PI * 0.58) * (1 + 0.03 * Math.cos(6 * u));
        row.push(
          m.point(
            [
              r * Math.cos(u),
              Math.cos(v * Math.PI * 0.58) * 0.76 + 0.13 * Math.sin(6 * u) * v ** 4,
              r * Math.sin(u),
            ],
            mix(
              [0.25, 0.16, 0.53, 0.18],
              [0.56, 0.91, 1, 0.82],
              v ** 3 * 0.65 + 0.22 * (Math.cos(u * 6) * 0.5 + 0.5)
            )
          )
        );
      }
      if (prev) for (let i = 0; i < n; i++) m.quad(prev[i], prev[(i + 1) % n], row[(i + 1) % n], row[i]);
      prev = row;
    }
    for (let i = 0; i < 9; i++) {
      const a = (i * TAU) / 9,
        len = 1.2 + Math.abs(Math.sin(a * 7)) * 1.95;
      const spine = Array.from({ length: 9 }, (_, j) => [
        0.75 * Math.cos(a) + 0.14 * Math.sin(j * 0.7 + a),
        (-j / 8) * len,
        0.75 * Math.sin(a) + (j / 8) * 0.4,
        0.044 * (1 - j / 11),
      ]);
      m.tube(spine, 3, (t) => mix([0.25, 0.41, 0.69, 0.42], [0.25, 0.96, 0.9, 0.75], t));
    }
  }
}
export function reefSculpture(kind) {
  const m = sculpture(),
    rng = createRng(583);
  if (['fan', 'lantern', 'kelp', 'plate', 'sponge'].includes(kind)) {
    // The root mass disappears into the sand; living things grow from the exposed stone.
    const w = kind === 'plate' ? 2.65 : kind === 'kelp' ? 1.25 : 1.05;
    m.ellipsoid(
      [0, -0.13, 0],
      [w, 0.57, w * 0.79],
      (v, u) =>
        mix([0.07, 0.095, 0.087, 0], [0.28, 0.27, 0.18, 0], 0.42 + 0.22 * Math.cos(u * 29 + v * 9) + 0.28 * v),
      6,
      13
    );
  }
  if (kind === 'lantern') {
    // Pale stalked sponges bear a collar of glowing pores at their tips.
    for (let i = 0; i < 15; i++) {
      const a = i * 2.4,
        r = rng.range(0.12, 1.55),
        h = rng.range(0.8, 3.3),
        lean = rng.range(0.15, 0.8);
      const x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      const apex = [x + Math.cos(a) * lean, h, z + Math.sin(a) * lean];
      const path = [
        [x, -0.25, z, 0.21],
        [x, 0.5 * h, z, 0.13],
        [apex[0], h * 0.81, apex[2], 0.11],
        [...apex, 0.18],
      ];
      m.tube(path, 7, (t) => mix([0.052, 0.075, 0.14, 0.01], [0.15, 0.46, 0.47, 0.18], t));
      const width = rng.range(0.15, 0.29);
      m.ellipsoid(
        apex,
        [width, width * 1.42, width],
        (t, u) =>
          mix(
            [0.21, 0.16, 0.43, 0.16],
            [0.47, 1.18, 0.9, 1.18],
            (0.18 + 0.71 * Math.sin(t * Math.PI)) * (0.54 + 0.45 * Math.cos(u * TAU * 4))
          ),
        7,
        11
      );
    }
  } else if (kind === 'fan') {
    fan(m, [0, -0.12, 0], 1.55, 0, rng);
    fan(m, [0.65, -0.1, -0.35], 0.77, 0.88, rng);
  } else if (kind === 'plate') {
    const base = [0.29, 0.09, 0.13, 0],
      edge = [0.97, 0.47, 0.27, 0.085];
    for (let i = 0; i < 13; i++) {
      const a = i * 2.399,
        r = Math.sqrt(i / 13) * 2.7;
      plate(m, [Math.cos(a) * r, 0.28 + (1 - i / 13) * 0.87, Math.sin(a) * r], 1.22 - i * 0.023, base, edge, rng);
    }
  } else if (kind === 'sponge') {
    // Brown-violet tubes with an actual recessed osculum and brightly lit lip.
    for (let i = 0; i < 12; i++) {
      const theta = i * 2.4,
        r = Math.sqrt(i / 12) * 1.58;
      const x = Math.cos(theta) * r,
        z = Math.sin(theta) * r,
        h = rng.range(1.05, 2.7),
        w = rng.range(0.23, 0.42);
      const rings = [
        [0, 0.72],
        [0.43, 1.05],
        [0.77, 0.85],
        [1.0, 1.09],
        [1.01, 0.79],
        [0.79, 0.62],
        [0.43, 0.14],
      ];
      let prev;
      rings.forEach(([height, rad], j) => {
        const row = [];
        for (let k = 0; k < 12; k++) {
          const a = (k * TAU) / 12,
            crinkle = 1 + 0.065 * Math.sin(a * 3 + theta) + 0.04 * Math.sin(a * 5 + height * 6);
          const col =
            j === 3
              ? [0.64, 0.48, 0.9, 0.065]
              : j === 4
                ? [0.32, 0.17, 0.49, 0.025]
                : j > 4
                  ? [0.059, 0.035, 0.083, 0]
                  : mix([0.15, 0.098, 0.21, 0], [0.51, 0.24, 0.49, 0], height * (0.71 + 0.24 * Math.cos(a)));
          row.push(
            m.point(
              [
                x + Math.cos(theta) * height * 0.42 + w * rad * crinkle * Math.cos(a),
                height * h + height * 0.08 * Math.sin(a * 3),
                z + w * rad * crinkle * Math.sin(a),
              ],
              col
            )
          );
        }
        if (prev) for (let k = 0; k < 12; k++) m.quad(prev[k], prev[(k + 1) % 12], row[(k + 1) % 12], row[k]);
        prev = row;
      });
    }
  } else if (kind === 'kelp') blades(m, rng);
  else if (seaStoneSpines[kind]) {
    for (const spine of seaStoneSpines[kind]) {
      const layers = [];
      for (let j = 0; j < spine.length - 1; j++)
        for (let n = 0; n < 3; n++) layers.push(mix(spine[j], spine[j + 1], n / 3));
      layers.push(spine.at(-1));
      m.tube(
        layers,
        kind === 'reefArch' ? 14 : 12,
        (t, u) => {
          if (kind === 'ventField')
            return mix([0.07, 0.075, 0.105, 0], [0.72, 0.23, 0.055, 0.81], Math.max(0, (t - 0.73) / 0.27) ** 2);
          return mix(
            [0.105, 0.16, 0.18, 0],
            [0.39, 0.4, 0.29, 0],
            0.3 + 0.24 * Math.sin(t * 25.0 + u * 12) + 0.23 * Math.cos(t * 9.4)
          );
        },
        0.078
      );
    }
    if (kind === 'reefArch') {
      for (const [x, y, z, r] of [
        [-12, 6, 3.1, 1],
        [-9, 13.3, 2.1, 0.88],
        [-2, 18.6, -2.2, 0.67],
        [8, 14.7, 0.8, 0.88],
        [14, 6, 2.5, 0.94],
        [17.6, 6.9, -2.6, 0.69],
      ]) {
        fan(m, [x, y, z], r, 0.5 * x, rng);
        plate(m, [x - 0.5, y - 0.22, z], r * 1.5, [0.33, 0.13, 0.13, 0], [0.74, 0.39, 0.25, 0.02], rng);
      }
    }
  } else animal(m, kind);
  return m;
}
