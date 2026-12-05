// Decode the authored Blender buffers without allocating a JavaScript array
// of characters between the base64 string and the packed mesh.
export function decodeMeshBytes(packed) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(packed);
  const decoded = atob(packed);
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
  return bytes;
}

// Positions are metres, +Z toward the head.
export function appendPaintedMesh(mesh, packed, vertexCount, alphaScale) {
  const bytes = decodeMeshBytes(packed);
  const data = new DataView(bytes.buffer);
  const normals = new Float32Array(vertexCount * 3);
  const stride = 13;
  for (let i = 0; i < vertexCount; i++) {
    const offset = i * stride;
    mesh.point(
      [
        data.getInt16(offset, true) / 4096,
        data.getInt16(offset + 2, true) / 4096,
        data.getInt16(offset + 4, true) / 4096,
      ],
      [
        bytes[offset + 9] / 255,
        bytes[offset + 10] / 255,
        bytes[offset + 11] / 255,
        bytes[offset + 12] / alphaScale,
      ],
    );
    normals[i * 3] = data.getInt8(offset + 6) / 127;
    normals[i * 3 + 1] = data.getInt8(offset + 7) / 127;
    normals[i * 3 + 2] = data.getInt8(offset + 8) / 127;
  }
  for (let offset = stride * vertexCount; offset < bytes.length; offset += 6) {
    mesh.tri(
      data.getUint16(offset, true),
      data.getUint16(offset + 2, true),
      data.getUint16(offset + 4, true),
    );
  }
  mesh.normal = normals;
}
