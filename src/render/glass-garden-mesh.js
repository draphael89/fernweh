// Unscaled specimen space, Y up. Every rung and window is physical geometry.
export function decodeGlassGarden(buffer) {
  const data = new DataView(buffer);
  const malformed = () => { throw new Error('Malformed Glass Garden mesh'); };
  if (data.byteLength < 8 || data.getUint32(0) !== 0x474c5353 || data.getUint32(4, true) !== 1) malformed();
  let offset = 8;

  function readLevel() {
    if (offset + 8 > data.byteLength) malformed();
    const vertices = data.getUint32(offset, true);
    const count = data.getUint32(offset + 4, true);
    offset += 8;
    if (!vertices || vertices > 65535 || !count || count % 3 ||
        offset + vertices * 13 + count * 2 > data.byteLength) malformed();

    const position = new Float32Array(vertices * 3);
    const normal = new Float32Array(position.length);
    const paint = new Float32Array(vertices * 4);
    for (let i = 0; i < vertices; i++, offset += 13) {
      for (let axis = 0; axis < 3; axis++) {
        position[i * 3 + axis] = data.getInt16(offset + axis * 2, true) / 1024;
        normal[i * 3 + axis] = data.getInt8(offset + 6 + axis) / 127;
        paint[i * 4 + axis] = data.getUint8(offset + 9 + axis) / 255;
      }
      const material = data.getUint8(offset + 12);
      if (material >= 5 * 32) malformed();
      paint[i * 4 + 3] = material / 32;
    }
    const index = new Uint32Array(count);
    for (let i = 0; i < count; i++, offset += 2) {
      index[i] = data.getUint16(offset, true);
      if (index[i] >= vertices) malformed();
    }
    return { position, normal, paint, index };
  }

  const specimens = Array.from({ length: 3 }, () => [readLevel(), readLevel()]);
  if (offset !== data.byteLength) malformed();
  return specimens;
}

let request;
export function loadGlassGarden() {
  request ??= fetch(new URL('../../assets/glass-garden.bin', import.meta.url)).then(async response => {
    if (!response.ok) throw new Error(`Cannot load the Glass Garden (HTTP ${response.status})`);
    return decodeGlassGarden(await response.arrayBuffer());
  }).catch(error => {
    request = undefined;
    throw error;
  });
  return request;
}
