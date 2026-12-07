// @ts-check
// Shared binary asset fetching and quantized vertex/index unpacking for sculpted meshes.

/**
 * Fetches an ArrayBuffer and decodes it, throwing a clear message on non-OK HTTP status.
 * @template T
 * @param {URL | string} url
 * @param {(buffer: ArrayBuffer) => T} decode
 * @param {string} label
 * @returns {Promise<T>}
 */
export async function fetchBinary(url, decode, label) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Cannot load ${label} (HTTP ${response.status})`);
  return decode(await response.arrayBuffer());
}

/**
 * Creates a memoized binary loader that clears its cached promise on failure so retries succeed.
 * @template T
 * @param {URL | string} url
 * @param {(buffer: ArrayBuffer) => T} decode
 * @param {string} label
 * @returns {() => Promise<T>}
 */
export function createCachedLoader(url, decode, label) {
  /** @type {Promise<T> | undefined} */
  let pending;
  return () => {
    pending ??= fetchBinary(url, decode, label).catch((error) => {
      pending = undefined;
      throw error;
    });
    return pending;
  };
}

/**
 * Reads `count` little-endian uint16 triangle indices into a Uint32Array.
 * @param {DataView} view
 * @param {number} offset
 * @param {number} count
 * @param {number} vertices
 * @param {string} label
 * @param {boolean} [checkBounds]
 * @returns {{ index: Uint32Array, offset: number }}
 */
export function readUint16Indices(view, offset, count, vertices, label, checkBounds = true) {
  const index = new Uint32Array(count);
  for (let i = 0; i < count; i++, offset += 2) {
    const v = view.getUint16(offset, true);
    if (checkBounds && v >= vertices) throw new Error(`Invalid ${label} index`);
    index[i] = v;
  }
  return { index, offset };
}

/**
 * Reads the shared 13-byte quantized vertex record (int16*3 pos, int8*3 normal, uint8*3 rgb, uint8 mat)
 * followed by uint16 triangle indices.
 * @param {DataView} view
 * @param {number} offset
 * @param {{
 *   vertices: number,
 *   count: number,
 *   posScale: number,
 *   matScale: number,
 *   maxMat?: number,
 *   checkBounds?: boolean,
 *   label: string,
 * }} spec
 * @returns {{ position: Float32Array, normal: Float32Array, paint: Float32Array, index: Uint32Array, offset: number }}
 */
export function readQuantizedMesh(view, offset, spec) {
  const { vertices, count, posScale, matScale, maxMat = 256, checkBounds = true, label } = spec;
  if (!vertices || vertices > 65535 || !count || count % 3 ||
      offset + vertices * 13 + count * 2 > view.byteLength) {
    throw new Error(`Invalid ${label} section`);
  }
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const paint = new Float32Array(vertices * 4);
  for (let i = 0; i < vertices; i++, offset += 13) {
    for (let axis = 0; axis < 3; axis++) {
      position[i * 3 + axis] = view.getInt16(offset + axis * 2, true) / posScale;
      normal[i * 3 + axis] = view.getInt8(offset + 6 + axis) / 127;
      paint[i * 4 + axis] = view.getUint8(offset + 9 + axis) / 255;
    }
    const mat = view.getUint8(offset + 12);
    if (mat >= maxMat) throw new Error(`Invalid ${label} material`);
    paint[i * 4 + 3] = mat / matScale;
  }
  const { index, offset: end } = readUint16Indices(view, offset, count, vertices, label, checkBounds);
  return { position, normal, paint, index, offset: end };
}
