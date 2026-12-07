// Vault-local metres (+Y up). The renderer applies the same rotation, scale and
// lowermost terrain seating used by the collision spines.
import { createCachedLoader, readQuantizedMesh } from './mesh-io.js';

export function decodeFossilVault(buffer) {
  const bytes = new DataView(buffer);
  if (bytes.byteLength < 8 || bytes.getUint32(0) !== 0x52494253 || bytes.getUint32(4, true) !== 1) {
    throw new Error('Invalid fossil vault mesh');
  }
  const lods = [];
  let offset = 8;
  for (let k = 0; k < 2; k++) {
    if (offset + 8 > bytes.byteLength) throw new Error('Invalid fossil vault section');
    const vertices = bytes.getUint32(offset, true);
    const count = bytes.getUint32(offset + 4, true);
    const part = readQuantizedMesh(bytes, offset + 8, {
      vertices, count, posScale: 512, matScale: 64, checkBounds: false, label: 'fossil vault',
    });
    offset = part.offset;
    lods.push({ position: part.position, normal: part.normal, paint: part.paint, index: part.index });
  }
  if (offset !== buffer.byteLength) throw new Error('Unexpected fossil vault mesh data');
  return lods;
}

export const loadFossilVault = createCachedLoader(
  new URL('../../assets/fossil-vault.bin', import.meta.url),
  decodeFossilVault,
  'fossil vault',
);
