// Metres in the shoal's frame (+Z head, +Y dorsal). The contiguous final
// index range contains the delicate membranes for premultiplied blending.
import { createCachedLoader, readQuantizedMesh } from './mesh-io.js';

export function decodeLanternfish(buffer) {
  const view = new DataView(buffer);
  const fail = () => { throw new Error('Malformed lanternfish mesh'); };
  if (buffer.byteLength < 8 || view.getUint32(0) !== 0x4c414e54 || view.getUint32(4, true) !== 1) fail();
  const lods = [];
  let offset = 8;
  for (let lod = 0; lod < 2; lod++) {
    if (offset + 12 > view.byteLength) fail();
    const vertices = view.getUint32(offset, true);
    const count = view.getUint32(offset + 4, true);
    const opaqueCount = view.getUint32(offset + 8, true);
    if (!opaqueCount || opaqueCount >= count || opaqueCount % 3) fail();
    const part = readQuantizedMesh(view, offset + 12, {
      vertices, count, posScale: 32000, matScale: 32, label: 'lanternfish',
    });
    offset = part.offset;
    lods.push({ position: part.position, normal: part.normal, paint: part.paint, index: part.index, opaqueCount });
  }
  if (offset !== view.byteLength) fail();
  return lods;
}

export const loadLanternfish = createCachedLoader(
  new URL('../../assets/lanternfish.bin', import.meta.url),
  decodeLanternfish,
  'the lanternfish',
);
