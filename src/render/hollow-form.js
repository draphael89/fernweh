// A ray seen from below and an owl seen head-on should be hard to tell
// apart. Model in metres. +Z faces the traveller. Paired sails carry long,
// separate sickle-shaped vanes and a fringe of trailing sensory filaments.
import { lerp, TAU, V } from '../core/math.js';

function curve(a, b, c, d, u) {
  const v = 1 - u;
  return a.map((n, i) => v ** 3 * n + 3 * v * v * u * b[i] + 3 * v * u * u * c[i] + u ** 3 * d[i]);
}

export function hollowForm() {
  const xyz = [], uv = [], tri = [];
  let part = 0;
  function surface(kind, rows, sides, fn) {
    const first = xyz.length / 3;
    for (let i = 0; i <= rows; i++) {
      for (let j = 0; j <= sides; j++) {
        const u = i / rows, v = j / sides;
        xyz.push(...fn(u, v));
        uv.push(u, v, kind, part);
        if (i && j) {
          const k = first + i * (sides + 1) + j;
          tri.push(k - sides - 2, k - 1, k, k, k - sides - 1, k - sides - 2);
        }
      }
    }
    part++;
  }
  function shell(kind, centre, r, slices = 24) {
    surface(kind, slices / 2, slices, (u, v) => {
      const a = u * Math.PI, b = v * TAU;
      return V.add(centre, [r[0] * Math.sin(a) * Math.cos(b), r[1] * Math.cos(a), r[2] * Math.sin(a) * Math.sin(b)]);
    });
  }
  function rib(kind, path, width, thickness = 1, segments = 16, sides = 6) {
    // Carry the cross-section along the curve with a parallel-transport frame.
    let axis = [0, 0, 1], other, p;
    surface(kind, segments, sides, (u, v) => {
      if (v === 0) {
        p = path(u);
        const tangent = V.norm(V.sub(path(u + 0.0005), path(u - 0.0005)));
        other = V.norm(V.cross(tangent, axis));
        axis = V.norm(V.cross(other, tangent));
      }
      const w = width(u);
      return V.mad(V.mad(p, axis, thickness * w * Math.sin(v * TAU)), other, w * Math.cos(v * TAU));
    });
  }

  shell(0, [0, 0.2, -1.4], [3.25, 2.62, 4.25]);
  shell(3, [0, 0, 1.58], [2.1, 2.1, 1.64], 48);
  for (const s of [-1, 1]) {
    const side = p => [s * p[0], p[1], p[2]];
    const wing = u => curve([1.6, 0.4, 0.6], [5, 7.1, 1.5], [11, 1.6, 1.3], [16.7, 6.6, -4], u);
    // The leading edge and the membrane behind it.
    surface(0, 40, 14, (u, v) => {
      const p = wing(u), k = Math.pow(1 - u, 0.65);
      return side([p[0], p[1] + k * (1.4 * Math.sin(Math.PI * v) - v * 3.3), p[2] - v * k * 8.5]);
    });
    rib(2, u => side(wing(u)), u => 0.67 * (1 - u) ** 0.68, 0.86, 30);
    for (let i = 0; i < 18; i++) {
      const t = i / 18, p = wing(t);
      const arc = 1 - t + Math.sin(Math.PI * t);
      const length = arc * (4.6 + 0.6 * Math.sin(i * 4.7));
      const a = [p[0], p[1] - 0.1, p[2] - 0.21];
      const b = [p[0] + 2.1, p[1] - 1.6, p[2] - 1.1];
      const c = [p[0] + 1.4 + 3 * t, p[1] - length, -6 - length * 0.27];
      const d = [p[0] + 1.2 + 4.25 * t, p[1] - length * 0.57 + 2 * t, -6 - length * 1.02];
      rib(1, u => side(curve(a, b, c, d, u)), u =>
        (0.24 + Math.sin(Math.PI * u) * 0.66) * (1 - 0.44 * t) * (1 - u ** 3), 0.32, 14);
    }
    // Lower wings on the elder. A separate downstroke, like a second animal.
    for (let i = 0; i < 11; i++) {
      const k = i / 10;
      const path = u => side(curve([1, -0.9, 0], [6, -1, -0.7], [7, -9 + 6 * k, -5],
        [12 - k * 7, -8.8 - 3 * k, -4 - 5 * k], u));
      rib(5, path, u => (0.8 + k * 0.35) * (1 - u ** 2), 0.35, 18);
    }
    // A crescent of polished bone above the eye, and the smaller plates
    // wrapped around its socket. In profile they meet behind the head.
    rib(2, u => side(curve([0, 2.1, 2.1], [3.5, 2.2, 2.6], [3.2, 5.1, 1.5], [2.1, 6.2, 0.7], u)),
      u => 0.58 * (1 - u ** 1.4), 0.86, 18, 8);
    for (let i = 0; i < 6; i++) {
      const k = i / 5;
      rib(2, u => side(curve([1.45 + k, 1.8 - k, 2.05 - k], [3.3 + k * 2, 0, 2.3 - k * 2],
        [2.2 + k, -1.8, 2.2 - k * 4], [0.18 + k * k * 4, -2.94 - 2.6 * k, 1.7 - 3.5 * k], u)),
      u => (0.34 + k * 0.12) * (1 - u ** 3), 0.65);
    }
    for (let i = 0; i < 7; i++) {
      const k = i / 6;
      const x = 2.6 + i * 1.65;
      shell(4, side([x, wing(k * 0.79 + 0.08)[1] - 0.14, wing(k * 0.79 + 0.08)[2] + 0.78]), [0.16, 0.23, 0.16], 10);
      const path = u => side(curve([2.3 + k, -0.91, -0.8], [6 * k, -6 - k * 2, -5], [lerp(1, 11, k), -10, -11], [k * 11.2, -4 - k, -26 + 8 * Math.sin(i * 5.5)], u));
      rib(6, path, u => (i % 3 ? 0.12 : 0.23) * (1 - u * 0.91), 0.65, 26, 4);
    }
  }
  return { position: new Float32Array(xyz), uv: new Float32Array(uv), index: new Uint16Array(tri) };
}
