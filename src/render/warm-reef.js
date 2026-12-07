import { elkhorn, vertexCount } from '../../assets/elkhorn.js';
import { TAU } from '../core/math.js';
import { decodeMeshBytes } from './painted-mesh.js';

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Massive brain corals grow into lobed domes. The shader follows their surface
// ridges in three dimensions, including the nearly upright sides of each lobe.
function dome(m, x, z, radius, height, phase) {
  let prev;
  for (let j = 0; j <= 10; j++) {
    const lat = -0.24 + (1.79 * j) / 10,
      row = [];
    for (let i = 0; i < 32; i++) {
      const a = (i * TAU) / 32,
        waves = Math.sin(3 * a + phase) + 0.52 * Math.cos(5 * a - phase) + 0.29 * Math.sin(7 * a);
      const r = radius * Math.cos(lat) * (1 + 0.064 * waves * Math.cos(lat));
      const h = height * Math.sin(lat) * (1 + 0.092 * Math.cos(lat) * waves);
      const nx = (Math.cos(a) * Math.cos(lat)) / radius,
        ny = Math.sin(lat) / height,
        nz = (Math.sin(a) * Math.cos(lat)) / radius;
      const length = Math.hypot(nx, ny, nz);
      m.normal.push(nx / length, ny / length, nz / length);
      const shade = 0.33 + 0.23 * Math.sin(a * 2 + phase) + 0.2 * Math.sin(lat * 2);
      const col = mix([0.27, 0.4, 0.23, -1], [0.75, 0.63, 0.36, -1], shade);
      row.push(m.point([x + r * Math.cos(a), h - 0.08, z + r * Math.sin(a)], col));
    }
    if (prev) for (let i = 0; i < 32; i++) m.quad(prev[i], prev[(i + 1) % 32], row[(i + 1) % 32], row[i]);
    prev = row;
  }
}

export function warmReef(m) {
  m.normal = [];
  dome(m, 0.26, -0.2, 1.35, 1.03, 2.6);
  dome(m, -0.85, 0.34, 0.94, 0.73, 0.9);
  dome(m, 0.9, -1.05, 0.67, 0.58, 1.8);

  // A single fused Blender surface carries colour continuously across the forks.
  const bytes = decodeMeshBytes(elkhorn);
  const data = new DataView(bytes.buffer),
    first = m.pos.length / 3;
  for (let i = 0; i < vertexCount; i++) {
    const offset = i * 10,
      x = data.getInt16(offset, true) / 4096,
      y = data.getInt16(offset + 2, true) / 4096,
      z = data.getInt16(offset + 4, true) / 4096;
    const grow = bytes[offset + 6] / 255;
    m.normal.push(
      data.getInt8(offset + 7) / 127,
      data.getInt8(offset + 8) / 127,
      data.getInt8(offset + 9) / 127,
    );
    const speckle = 0.04 * Math.sin(x * 17.3 + z * 9.5) * Math.sin(y * 21.3 + z * 14.8);
    const tissue = mix(
      [0.49, 0.147, 0.058, 0],
      [0.84, 0.39, 0.15, 0],
      Math.min(1, 0.13 + y * 0.43) + speckle,
    );
    m.point([x + 1.31, y * 1.04, z + 0.63], mix(tissue, [1.0, 0.78, 0.51, 0], grow));
  }
  for (let k = vertexCount * 10; k < bytes.length; k += 6)
    m.tri(
      first + data.getUint16(k, true),
      first + data.getUint16(k + 2, true),
      first + data.getUint16(k + 4, true),
    );
  m.normal = new Float32Array(m.normal);
}
