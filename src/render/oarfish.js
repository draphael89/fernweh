// The same metre-scale Blender mesh is instanced for the solitary migrant and its kin.
// One byte records tissue type and either physical roughness or free fin length.
import { oarfishMesh, vertexCount } from '../../assets/oarfish.js';

export function buildOarfish(mesh) {
  const bytes = Uint8Array.from(atob(oarfishMesh), (char) => char.charCodeAt(0));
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
        bytes[offset + 12] / 32,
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
