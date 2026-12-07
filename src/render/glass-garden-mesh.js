// Unscaled specimen space, Y up. Every rung and window is physical geometry.
import { createCachedLoader, readQuantizedMesh } from './mesh-io.js';

export function decodeGlassGarden(buffer) {
  const data = new DataView(buffer);
  const malformed = () => { throw new Error('Malformed Glass Garden mesh'); };
  if (data.byteLength < 8 || data.getUint32(0) !== 0x474c5353 || data.getUint32(4, true) !== 1) malformed();
  let offset = 8;

  function readLevel() {
    if (offset + 8 > data.byteLength) malformed();
    const vertices = data.getUint32(offset, true);
    const count = data.getUint32(offset + 4, true);
    const part = readQuantizedMesh(data, offset + 8, {
      vertices, count, posScale: 1024, matScale: 32, maxMat: 5 * 32, label: 'Glass Garden',
    });
    offset = part.offset;
    return { position: part.position, normal: part.normal, paint: part.paint, index: part.index };
  }

  const specimens = Array.from({ length: 3 }, () => [readLevel(), readLevel()]);
  if (offset !== data.byteLength) malformed();
  return specimens;
}

export const loadGlassGarden = createCachedLoader(
  new URL('../../assets/glass-garden.bin', import.meta.url),
  decodeGlassGarden,
  'the Glass Garden',
);
