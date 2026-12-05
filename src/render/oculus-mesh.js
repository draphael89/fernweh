// Creature-local metres (+Z eye, +Y dorsal). The contiguous final
// index range contains the delicate membranes for premultiplied blending.
export function decodeOculus(buffer) {
  const view = new DataView(buffer);
  const fail = () => { throw new Error('Malformed oculus mesh'); };
  if (buffer.byteLength < 8 || view.getUint32(0) !== 0x4f43554c) fail();
  const version = view.getUint32(4, true);
  if (version !== 1 && version !== 2) fail();
  const lods = [];
  let offset = 8;
  for (let lod = 0; lod < 2; lod++) {
    if (offset + 12 > view.byteLength) fail();
    const vertices = view.getUint32(offset, true);
    const count = view.getUint32(offset + 4, true);
    const opaqueCount = view.getUint32(offset + 8, true);
    offset += 12;
    if (!vertices || vertices > 65535 || !count || count % 3 ||
        !opaqueCount || opaqueCount >= count || opaqueCount % 3 ||
        offset + vertices * 17 + count * 2 > view.byteLength) fail();
    const position = new Float32Array(vertices * 3);
    const normal = new Float32Array(vertices * 3);
    const paint = new Float32Array(vertices * 4);
    const motion = new Float32Array(vertices * 4);
    for (let i = 0; i < vertices; i++, offset += 17) {
      for (let axis = 0; axis < 3; axis++) {
        position[3 * i + axis] = view.getInt16(offset + axis * 2, true) / 512;
        normal[3 * i + axis] = view.getInt8(offset + 6 + axis) / 127;
        paint[4 * i + axis] = view.getUint8(offset + 9 + axis) / 255;
      }
      paint[4 * i + 3] = view.getUint8(offset + 12) / 32;
      // Arm ID, root-to-tip weight, hood/aperture flex, per-branch phase.
      motion[4 * i] = view.getUint8(offset + 13);
      for (let c = 1; c < 4; c++) motion[4 * i + c] = view.getUint8(offset + 13 + c) / 255;
    }
    const index = new Uint32Array(count);
    for (let i = 0; i < count; i++, offset += 2) {
      index[i] = view.getUint16(offset, true);
      if (index[i] >= vertices) fail();
    }
    const sleepDelta = new Float32Array(position.length);
    const sleepNormal = new Float32Array(position.length);
    if (version === 2) {
      if (offset + 4 > view.byteLength) fail();
      const changes = view.getUint32(offset, true);
      offset += 4;
      if (changes > vertices || offset + 11 * changes > view.byteLength) fail();
      // Only moving points take space on disk. Normal deltas are signed,
      // since some of the displayed fans turn through more than 90 degrees.
      let previous = -1;
      for (let i = 0; i < changes; i++, offset += 11) {
        const vertex = view.getUint16(offset, true);
        if (vertex <= previous || vertex >= vertices) fail();
        previous = vertex;
        for (let axis = 0; axis < 3; axis++) {
          sleepDelta[vertex * 3 + axis] = view.getInt16(offset + 2 + 2 * axis, true) / 512;
          sleepNormal[vertex * 3 + axis] = view.getInt8(offset + 8 + axis) / 63;
        }
      }
    }
    lods.push({ position, normal, paint, motion, index, opaqueCount, sleepDelta, sleepNormal });
  }
  if (offset !== view.byteLength) fail();
  return lods;
}

let loading;
export function loadOculus() {
  loading ??= fetch(new URL('../../assets/oculus.bin', import.meta.url)).then(async response => {
    if (!response.ok) throw new Error(`Cannot load the oculus (HTTP ${response.status})`);
    return decodeOculus(await response.arrayBuffer());
  }).catch(error => {
    loading = undefined;
    throw error;
  });
  return loading;
}
