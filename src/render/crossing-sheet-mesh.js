// Two authored Blender motions share topology. Coordinates are metres from the
// water contact, +Y up, +Z in the traveller's horizontal direction of travel.
export function decodeCrossingSheet(buffer) {
  const file = new DataView(buffer);
  if (file.byteLength < 20 || file.getUint32(0) !== 0x53505259 || file.getUint32(4, true) !== 1) {
    throw new Error('Invalid crossing sheet');
  }
  const vertices = file.getUint32(8, true);
  const indices = file.getUint32(12, true);
  const keys = file.getUint32(16, true);
  if (!vertices || vertices > 65535 || !indices || indices % 3 || keys < 2 || keys > 16 ||
      20 + keys * 4 + vertices * 4 + indices * 2 + keys * 2 * vertices * 8 !== file.byteLength) {
    throw new Error('Malformed crossing sheet');
  }
  let offset = 20;
  const phases = new Float32Array(keys);
  for (let k = 0; k < keys; k++, offset += 4) phases[k] = file.getFloat32(offset, true);
  if (phases[0] !== 0 || phases[keys - 1] !== 1 ||
      phases.some((phase, k) => k > 0 && !(phase > phases[k - 1]))) {
    throw new Error('Invalid crossing sheet timing');
  }
  const paint = new Float32Array(vertices * 4);
  for (let i = 0; i < paint.length; i++, offset++) {
    paint[i] = file.getUint8(offset) / (i % 4 === 3 ? 1 : 255);
  }
  const index = new Uint32Array(indices);
  for (let i = 0; i < indices; i++, offset += 2) {
    index[i] = file.getUint16(offset, true);
    if (index[i] >= vertices) throw new Error('Invalid crossing sheet index');
  }
  function motion() {
    const poses = [];
    for (let k = 0; k < keys; k++) {
      const position = new Float32Array(vertices * 3);
      const normal = new Float32Array(vertices * 3);
      for (let i = 0; i < position.length; i += 3, offset += 8) {
        for (let c = 0; c < 3; c++) position[i + c] = file.getInt16(offset + c * 2, true) / 4096;
        let x = file.getInt8(offset + 6) / 127, y = file.getInt8(offset + 7) / 127;
        const z = 1 - Math.abs(x) - Math.abs(y);
        if (z < 0) {
          const oldX = x;
          x = (1 - Math.abs(y)) * (oldX < 0 ? -1 : 1);
          y = (1 - Math.abs(oldX)) * (y < 0 ? -1 : 1);
        }
        const length = Math.hypot(x, y, z);
        normal[i] = x / length; normal[i + 1] = y / length; normal[i + 2] = z / length;
      }
      poses.push({ position, normal });
    }
    return poses;
  }
  return { phases, paint, index, plunge: motion(), breach: motion() };
}

let request;
export function loadCrossingSheet() {
  if (!request) {
    request = fetch(new URL('../../assets/crossing-sheet.bin', import.meta.url)).then(async response => {
      if (!response.ok) throw new Error(`Cannot load the crossing sheet (HTTP ${response.status})`);
      return decodeCrossingSheet(await response.arrayBuffer());
    }).catch(error => {
      request = undefined;
      throw error;
    });
  }
  return request;
}
