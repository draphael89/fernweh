// The same metre-scale Blender mesh is instanced for the solitary migrant and its kin.
// One byte records tissue type and either physical roughness or free fin length.
import { appendPaintedMesh } from './painted-mesh.js';
import { oarfishMesh, vertexCount } from '../../assets/oarfish.js';

export function buildOarfish(mesh) {
  appendPaintedMesh(mesh, oarfishMesh, vertexCount, 32);
}
