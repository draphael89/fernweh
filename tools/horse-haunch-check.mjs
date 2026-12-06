// Measure the skin over the hip as the shipped horse goes through one 17 m/s gallop.
// node tools/horse-haunch-check.mjs [path/to/horse.hero]
import { readFileSync } from 'node:fs';
import { parseHero } from '../src/render/hero-mesh.js';
import { poseHorse } from '../src/render/horse-pose.js';
import { strideFor } from '../src/sim/gaits.js';

const file = readFileSync(process.argv[2] || new URL('../assets/horse.hero', import.meta.url));
const { header, bytes, base } = parseHero(file);
const field = (name, Type) => new Type(bytes.buffer, bytes.byteOffset + base + header.attributes[name].offset, header.vertices * header.attributes[name].size);
const pos = field('position', Float32Array);
const material = field('extra', Uint8Array);
const joints = field('joints', Uint8Array);
const weights = field('weights', Uint8Array);
const indices = new Uint32Array(bytes.buffer, bytes.byteOffset + base + header.index.offset, header.indices);
const rest = Array.from({ length: header.vertices }, (_, i) => pos.subarray(i * 3, i * 3 + 3));

function area(a, b, c) {
  const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2];
  const u = c[0] - a[0], v = c[1] - a[1], w = c[2] - a[2];
  return 0.5 * Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u);
}

const triangles = [];
for (let i = 0; i < indices.length; i += 3) {
  const [a, b, c] = indices.subarray(i, i + 3);
  if (material[a * 4] !== 0) continue;
  const y = (rest[a][1] + rest[b][1] + rest[c][1]) / 3;
  const z = (rest[a][2] + rest[b][2] + rest[c][2]) / 3;
  const atRest = area(rest[a], rest[b], rest[c]);
  if (y > 0.85 && z > 0.39 && atRest > 1e-6) triangles.push({ a, b, c, atRest });
}
if (!triangles.length) throw new Error('No coat triangles in the croup');

function skin(i, matrices) {
  const p = [0, 0, 0], [x, y, z] = rest[i];
  for (let j = i * 4; j < i * 4 + 4; j++) {
    const k = joints[j] * 16, weight = weights[j] / 255;
    for (let axis = 0; axis < 3; axis++) {
      const m = k + axis;
      p[axis] += weight * (x * matrices[m] + y * matrices[m + 4] + z * matrices[m + 8] + matrices[m + 12]);
    }
  }
  return p;
}

const speed = 17, stride = strideFor('gallop', speed);
const memory = {};
for (let i = 0; i < 4 * 48; i++) {
  const phase = i / 48, t = phase * stride / speed;
  const mount = { x: 0, y: 0, z: -phase * stride, heading: 0, speed, gait: 'gallop', phase, lean: 0, turn: 0, anim: 'move', t, time: t, vy: 0, breeze: [0, 0], appear: 1 };
  const { matrices } = poseHorse(mount, () => 0, header, memory);
  if (i < 3 * 48 || i % 6) continue;
  const posed = rest.map((_, index) => skin(index, matrices));
  const ratios = triangles.map(({ a, b, c, atRest }) => area(posed[a], posed[b], posed[c]) / atRest).sort((a, b) => a - b);
  const p01 = ratios[Math.floor(ratios.length * 0.01)], p99 = ratios[Math.floor(ratios.length * 0.99)];
  const severe = ratios.filter(r => r < 0.3 || r > 3).length / ratios.length;
  const pass = p01 >= 0.35 && p99 <= 2.7 && severe <= 0.01;
  console.log(`${pass ? 'pass' : 'FAIL'}  gallop ${(phase % 1).toFixed(3)}  coat area P01–P99 ${p01.toFixed(3)}–${p99.toFixed(3)}× rest, ${(100 * severe).toFixed(2)}% below 0.3× or above 3×`);
  if (!pass) process.exitCode = 1;
}
