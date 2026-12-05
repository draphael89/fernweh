import { MANTA_LODS } from '../../assets/manta.js';
import { boxVisible } from '../core/math.js';
import { appendPaintedMesh } from './painted-mesh.js';

export function buildManta(mesh, distant) {
  const { data, vertices } = MANTA_LODS[distant ? 1 : 0];
  appendPaintedMesh(mesh, data, vertices, 255);
}

// Each ray follows its original 32 m circle. Classify its current silhouette,
// including orbital travel while the camera is still, before uploading new batches.
export function updateMantas(sea, frame, patchChanged) {
  const [cx, cy, cz] = frame.uCamPos;
  let changed = patchChanged;
  for (const ray of sea.rays) {
    const [x, y, z, scale] = ray.place;
    const [, phase, course] = ray.shape;
    const turn = frame.uTime * .045 + course;
    const dx = x + 32 * Math.cos(turn) - cx, dz = z + 32 * Math.sin(turn) - cz;
    const r = 5.7 * scale, low = y + 1.1 * Math.sin(turn * 1.3 + phase) - cy;
    let batch = null;
    // Seabed lift in the vertex shader can raise the swimmer to the surface.
    if (boxVisible(sea.viewPlanes, dx-r, low-r, dz-r, dx+r, 2.5-cy+r, dz+r)) {
      const dy = Math.max(low, sea.land.heightAt(dx + cx, dz + cz) + 2.4 - cy);
      const projectedSpan = 10.3 * scale / Math.max(.01, Math.hypot(dx, dy, dz) * frame.uPixelAngle);
      const near = projectedSpan >= (ray.batch === 'ray' ? 84 : 100);
      batch = near ? 'ray' : 'rayFar';
    }
    if (ray.batch !== batch) changed = true;
    ray.batch = batch;
  }
  if (!changed) return;
  sea.groups.ray.n = sea.groups.rayFar.n = 0;
  for (const ray of sea.rays) {
    if (!ray.batch) continue;
    const g = sea.groups[ray.batch];
    if (g.n >= g.max) continue;
    const offset = g.n++ * 4;
    g.place.set(ray.place, offset);
    g.shape.set(ray.shape, offset);
  }
  for (const g of [sea.groups.ray, sea.groups.rayFar]) {
    if (!g.n) continue;
    g.model.update(2, g.place.subarray(0, g.n * 4));
    g.model.update(3, g.shape.subarray(0, g.n * 4));
  }
}
