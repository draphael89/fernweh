import { withHydroids } from './vault-hydroids.js';
import { mesh, program } from '../gl/gl.js';
import { FOSSIL_VAULT_FS, FOSSIL_VAULT_VS } from '../shaders/fossil-vault.js';

// nearbySeaSites considers at most a 3 × 3 region and the two home sites.
const CAPACITY = 12;

function makeBatch(gl, surface) {
  const roots = new Float32Array(CAPACITY * 4);
  const shapes = new Float32Array(roots.length);
  const model = mesh(gl, [
    { loc: 0, size: 3, data: surface.position },
    { loc: 1, size: 3, data: surface.normal },
    { loc: 2, size: 4, data: surface.paint },
    { loc: 3, size: 4, data: roots, divisor: 1, dynamic: true },
    { loc: 4, size: 4, data: shapes, divisor: 1, dynamic: true },
  ], surface.index);
  return { model, roots, shapes, count: 0 };
}

export class FossilVault {
  constructor(gl, land) {
    this.gl = gl;
    this.land = land;
    this.batches = [];
    this.detailed = new Set();
    this.retryAt = 0;
  }

  load(now) {
    if (this.ready || now < this.retryAt) return;
    this.ready = import('./fossil-vault-mesh.js')
      .then(({ loadFossilVault }) => loadFossilVault())
      .then((forms) => {
        this.batches = forms.map((form, lod) => makeBatch(this.gl, lod === 0 ? withHydroids(form) : form));
        return true;
      })
      .catch((error) => {
        console.warn('Could not load fossil vault:', error.message);
        this.ready = null;
        this.retryAt = now + 15;
        return false;
      });
  }

  update(frame, scenery) {
    for (const batch of this.batches) batch.count = 0;
    if (!scenery.count) return;
    if (!this.batches.length) {
      this.load(frame.uTime);
      return;
    }
    const [cx, cy, cz] = frame.uCamPos;
    const near = new Set();
    for (let i = 0; i < scenery.count * 4; i += 4) {
      const x = scenery.place[i], z = scenery.place[i + 2], scale = scenery.place[i + 3];
      const floor = scenery.place[i + 1] < 0 ? scenery.place[i + 1] : this.land.heightAt(x, z);
      const angle = scenery.shape[i], c = Math.cos(angle), s = Math.sin(angle);
      // The southernmost ribs can fill the view a good 35 m from the centre.
      // Choose detail by the nearest face of the whole oriented formation.
      const dx = (cx - x) / scale, dz = (cz - z) / scale, dy = (cy - floor) / scale;
      const side = Math.max(0, Math.abs(dx * c + dz * s) - 24);
      const end = Math.max(0, Math.abs(-dx * s + dz * c - 3) - 32);
      const rise = Math.max(0, dy - 42, -4 - dy);
      const key = x + ',' + z;
      const distance = Math.hypot(side, end, rise);
      const threshold = Math.min(105, .105 / frame.uPixelAngle) * (this.detailed.has(key) ? 1.14 : 1);
      const isNear = distance < threshold;
      if (isNear) near.add(key);
      const batch = this.batches[isNear ? 0 : 1];
      const offset = batch.count++ * 4;
      batch.roots.set(scenery.place.subarray(i, i + 4), offset);
      batch.shapes.set(scenery.shape.subarray(i, i + 4), offset);
    }
    this.detailed = near;
    for (const batch of this.batches) {
      if (batch.count) {
        batch.model.update(3, batch.roots.subarray(0, batch.count * 4));
        batch.model.update(4, batch.shapes.subarray(0, batch.count * 4));
      }
    }
  }

  draw(frame, light, shadow = false) {
    if (!this.batches.length) return false;
    if (shadow) {
      this.depth ??= program(this.gl, 'fossil-vault-depth', FOSSIL_VAULT_VS, 'void main(){}');
      this.depth.use(frame);
    } else {
      this.paint ??= program(this.gl, 'fossil-vault', FOSSIL_VAULT_VS, FOSSIL_VAULT_FS);
      this.paint.use(frame, light);
    }
    for (const batch of this.batches) if (batch.count) batch.model.draw(batch.count);
    return true;
  }
}
