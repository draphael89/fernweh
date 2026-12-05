// Check the actual Blender rig through the renderer. Measure each pectoral tip
// in body space so rotating the whole dolphin cannot masquerade as articulation.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Q, V, TAU } from '../src/core/math.js';
import { Dolphin } from '../src/render/dolphin.js';
import { parseHero } from '../src/render/hero-mesh.js';

const file = readFileSync(new URL('../assets/dolphin.hero', import.meta.url));
const { header } = parseHero(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const rig = {
  bones: header.bones, matrices: new Float32Array(header.bones.length * 16),
  shader: { use() {} }, mesh: { setBones() {}, draw() {} },
};
const camera = { pos: [0, -30, 0], mode: 'chase' };
function tips(axial, bank = 0, pitch = 0, effort = .42) {
  const pose = { pos: camera.pos, speed: 14, bank, pitch, roll: bank + axial, effort, swimPhase: 1.8 };
  pose.quat = Q.euler(1.78, pitch, pose.roll);
  Dolphin.prototype.draw.call(rig, {}, { pose, camera });
  const inverse = [-pose.quat[0], -pose.quat[1], -pose.quat[2], pose.quat[3]];
  return ['hand.L', 'hand.R'].map(name => {
    const i = header.bones.findIndex(bone => bone.name === name);
    const [x, y, z] = header.bones[i].tail, k = 16 * i, m = rig.matrices;
    const posed = [0, 1, 2].map(c => m[k+c]*x + m[k+c+4]*y + m[k+c+8]*z + m[k+c+12]);
    return Q.rotate(inverse, posed);
  });
}

const glide = tips(0), folded = tips(Math.PI);
const width = hands => hands[1][0] - hands[0][0];
assert.ok(width(folded) < width(glide) * .62, 'the silhouette should narrow through inversion');
for (const [lead, other, sign] of [[1, 0, 1], [0, 1, -1]]) {
  const entry = tips(sign * Math.PI / 2), exit = tips(sign * 3 * Math.PI / 2);
  assert.ok(Math.abs(entry[lead][0]) + .2 < Math.abs(entry[other][0]), 'the leading fin should sweep first');
  assert.ok(Math.abs(exit[other][0]) + .2 < Math.abs(exit[lead][0]), 'the opposite fin should still be tucked on recovery');
}
for (const [bank, pitch, effort] of [[0, 0, .42], [.68, .1, .6], [-.55, -.45, .8], [0, 1.1, 1]]) {
  const initial = tips(0, bank, pitch, effort);
  for (const axial of [-2*TAU, -TAU, TAU, 2*TAU]) {
    const recovered = tips(axial, bank, pitch, effort);
    recovered.forEach((hand, i) => assert.ok(V.len(V.sub(hand, initial[i])) < 1e-5));
  }
}
console.log('Blender pectoral tips span', width(glide).toFixed(2), 'm in cruise and', width(folded).toFixed(2),
  'm at inversion. Both roll directions, recovery, bank and ascent passed.');
