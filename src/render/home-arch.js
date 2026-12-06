// Metre-space arch from tools/blender/home_arch.py, with the seeded canopy's
// pigment and collision spheres fitted to the final sculpted stone.
export async function loadHomeArch() {
  const response = await fetch(new URL('../../assets/home-arch.bin', import.meta.url));
  if (!response.ok) throw new Error(`Home arch returned HTTP ${response.status}`);
  const data = new DataView(await response.arrayBuffer());
  if (data.byteLength < 16 || data.getUint32(0) !== 0x41524348) throw new Error('Invalid home arch mesh');
  const vertices = data.getUint32(4, true), count = data.getUint32(8, true), spheres = data.getUint32(12, true);
  if (!vertices || vertices > 65535 || !count || count % 3 || !spheres ||
      16 + vertices * 13 + count * 2 + spheres * 16 !== data.byteLength) throw new Error('Invalid home arch sections');
  const position = new Float32Array(vertices * 3), normal = new Float32Array(vertices * 3);
  const colour = new Float32Array(vertices * 3), info = new Float32Array(vertices * 2);
  let offset = 16;
  for (let i = 0; i < vertices; i++, offset += 13) {
    info[i * 2] = data.getUint8(offset + 12);
    for (let axis = 0; axis < 3; axis++) {
      const j = 3 * i + axis;
      position[j] = data.getInt16(offset + 2 * axis, true) / 64;
      normal[j] = data.getInt8(offset + 6 + axis) / 127;
      colour[j] = data.getUint8(offset + 9 + axis) / 255;
    }
  }
  const index = new Uint32Array(count);
  for (let i = 0; i < count; i++, offset += 2) {
    index[i] = data.getUint16(offset, true);
    if (index[i] >= vertices) throw new Error('Invalid home arch index');
  }
  const solids = [];
  for (let i = 0; i < spheres; i++, offset += 16) {
    const c = [0, 4, 8].map(k => data.getFloat32(offset + k, true));
    solids.push({ c, r: data.getFloat32(offset + 12, true) });
  }
  return { geo: { position, normal, colour, info, index }, solids, falls: [] };
}
