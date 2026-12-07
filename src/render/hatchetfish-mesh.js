// The native Blender sculpt uses five tissues. Each vertex carries linear RGB
// and a material number plus a fractional response (metal, gloss, opacity or light).
import { createCachedLoader, readQuantizedMesh } from './mesh-io.js';

export function decodeHatchetfish(bytes) {
  const view = new DataView(bytes);
  if (view.byteLength < 8 || view.getUint32(0) !== 0x48415443 || view.getUint32(4) !== 0x48010000) {
    throw new Error('Invalid hatchetfish mesh');
  }
  const forms = [];
  let offset = 8;
  for (let lod = 0; lod < 2; lod++) {
    if (offset + 8 > view.byteLength) throw new Error('Invalid hatchetfish mesh section');
    const vertices = view.getUint32(offset, true);
    const count = view.getUint32(offset + 4, true);
    const part = readQuantizedMesh(view, offset + 8, {
      vertices, count, posScale: 100000, matScale: 32, checkBounds: false, label: 'hatchetfish mesh',
    });
    offset = part.offset;
    forms.push({ position: part.position, normal: part.normal, paint: part.paint, index: part.index });
  }
  if (offset !== bytes.byteLength) throw new Error('Unexpected hatchetfish mesh data');
  return forms;
}

export const loadHatchetfish = createCachedLoader(
  new URL('../../assets/hatchetfish.bin', import.meta.url),
  decodeHatchetfish,
  'the hatchetfish mesh',
);
