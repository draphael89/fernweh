// Vault-local metres (+Y up). The renderer applies the same rotation, scale and
// lowermost terrain seating used by the collision spines.
export function decodeFossilVault(buffer) {
  const bytes = new DataView(buffer);
  if (bytes.getUint32(0) !== 0x52494253 || bytes.getUint32(4, true) !== 1) {
    throw new Error('Invalid fossil vault mesh');
  }
  const lods = [];
  let offset = 8;
  for (let k = 0; k < 2; k++) {
    const vertices = bytes.getUint32(offset, true);
    const indices = bytes.getUint32(offset + 4, true);
    offset += 8;
    if (!vertices || vertices > 65535 || !indices || indices % 3 ||
      offset + vertices * 13 + indices * 2 > buffer.byteLength) throw new Error('Invalid fossil vault section');
    const position = new Float32Array(vertices * 3);
    const normal = new Float32Array(position.length);
    const paint = new Float32Array(vertices * 4);
    for (let i = 0; i < vertices; i++, offset += 13) {
      for (let axis = 0; axis < 3; axis++) {
        position[3 * i + axis] = bytes.getInt16(offset + axis * 2, true) / 512;
        normal[3 * i + axis] = bytes.getInt8(offset + 6 + axis) / 127;
        paint[4 * i + axis] = bytes.getUint8(offset + 9 + axis) / 255;
      }
      paint[4 * i + 3] = bytes.getUint8(offset + 12) / 64;
    }
    const index = new Uint32Array(indices);
    for (let i = 0; i < indices; i++, offset += 2) index[i] = bytes.getUint16(offset, true);
    lods.push({ position, normal, paint, index });
  }
  if (offset !== buffer.byteLength) throw new Error('Unexpected fossil vault mesh data');
  return lods;
}

let request;
export function loadFossilVault() {
  if (!request) {
    request = fetch(new URL('../../assets/fossil-vault.bin', import.meta.url)).then(async response => {
      if (!response.ok) throw new Error(`Cannot load fossil vault (HTTP ${response.status})`);
      return decodeFossilVault(await response.arrayBuffer());
    }).catch(error => {
      request = undefined;
      throw error;
    });
  }
  return request;
}
