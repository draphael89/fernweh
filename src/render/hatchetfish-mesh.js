// The native Blender sculpt uses five tissues. Each vertex carries linear RGB
// and a material number plus a fractional response (metal, gloss, opacity or light).
export function decodeHatchetfish(bytes) {
  const view = new DataView(bytes);
  if (view.getUint32(0) !== 0x48415443 || view.getUint32(4) !== 0x48010000) {
    throw new Error('Invalid hatchetfish mesh');
  }
  const forms = [];
  let offset = 8;
  for (let lod = 0; lod < 2; lod++) {
    const vertices = view.getUint32(offset, true);
    const count = view.getUint32(offset + 4, true);
    offset += 8;
    if (!vertices || vertices > 65535 || !count || count % 3 ||
        offset + 13 * vertices + 2 * count > bytes.byteLength) {
      throw new Error('Invalid hatchetfish mesh section');
    }
    const position = new Float32Array(vertices * 3);
    const normal = new Float32Array(position.length);
    const paint = new Float32Array(vertices * 4);
    for (let i = 0; i < vertices; i++, offset += 13) {
      for (let axis = 0; axis < 3; axis++) {
        position[i * 3 + axis] = view.getInt16(offset + 2 * axis, true) / 100000;
        normal[i * 3 + axis] = view.getInt8(offset + 6 + axis) / 127;
        paint[i * 4 + axis] = view.getUint8(offset + 9 + axis) / 255;
      }
      paint[i * 4 + 3] = view.getUint8(offset + 12) / 32;
    }
    const index = new Uint32Array(count);
    for (let i = 0; i < count; i++, offset += 2) index[i] = view.getUint16(offset, true);
    forms.push({ position, normal, paint, index });
  }
  if (offset !== bytes.byteLength) throw new Error('Unexpected hatchetfish mesh data');
  return forms;
}

let request;
export function loadHatchetfish() {
  if (!request) {
    request = fetch(new URL('../../assets/hatchetfish.bin', import.meta.url)).then(async response => {
      if (!response.ok) throw new Error(`Cannot load the hatchetfish mesh (HTTP ${response.status})`);
      return decodeHatchetfish(await response.arrayBuffer());
    }).catch(error => {
      request = undefined;
      throw error;
    });
  }
  return request;
}
