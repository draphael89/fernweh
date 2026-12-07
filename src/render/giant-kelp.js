import { nearbyGiantKelp } from '../world/kelp-groves.js';
import { GIANT_KELP_FS, GIANT_KELP_VS } from '../shaders/giant-kelp.js';
import { boxVisible } from '../core/math.js';
import { mesh, stageProgram } from '../gl/gl.js';
import { createLazyAsset } from './lazy-asset.js';

const LIMIT = 250;

const ASSET = new URL('../../assets/giant-kelp.bin', import.meta.url);
let request;

// Flight loads the small placement code. The sculpt is requested on first sea entry.
export function prepareGiantKelp() {
  if (request) return request;
  request = fetch(ASSET).then(async response => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    const file = new DataView(bytes);
    if (file.getUint32(0) !== 0x4b454c50) throw new Error('Invalid kelp mesh');
    const forms = [];
    let offset = 4;
    for (let i = 0; i < 6; i++) {
      const count = file.getUint32(offset, true);
      const indexCount = file.getUint32(offset + 4, true);
      const length = count * 12 + indexCount * 2;
      const data = new DataView(bytes, offset + 8, length);
      forms.push({ count, indexCount, data });
      offset += 8 + length;
    }
    return forms;
  }).catch(error => {
    console.warn('Could not load giant kelp:', error.message);
    request = null;
    return null;
  });
  return request;
}

function makeBatch(gl, form) {
  const view = form.data;
  const position = new Float32Array(form.count * 3);
  const normal = new Float32Array(position.length), blade = new Float32Array(position.length);
  for (let i = 0; i < form.count; i++) {
    const at = i * 12, j = i * 3;
    for (let k = 0; k < 3; k++) {
      position[j + k] = view.getInt16(at + k * 2, true) / 512;
      normal[j + k] = view.getInt8(at + 6 + k) / 127;
    }
    blade[j] = view.getUint8(at + 9);
    blade[j + 1] = view.getUint8(at + 10) / 255;
    blade[j + 2] = view.getUint8(at + 11) / 255;
  }
  const index = new Uint32Array(form.indexCount);
  for (let i = 0; i < index.length; i++) index[i] = view.getUint16(form.count * 12 + i * 2, true);
  const roots = new Float32Array(LIMIT * 4), shapes = new Float32Array(roots.length);
  const model = mesh(gl, [
    { loc: 0, size: 3, data: position }, { loc: 1, size: 3, data: normal }, { loc: 2, size: 3, data: blade },
    { loc: 3, size: 4, data: roots, dynamic: true, divisor: 1 },
    { loc: 4, size: 4, data: shapes, dynamic: true, divisor: 1 },
  ], index);
  return { model, roots, shapes, count: 0 };
}

export function stageKelpPasses(gl) {
  return {
    paint: stageProgram(gl, 'giant-kelp', GIANT_KELP_VS, GIANT_KELP_FS),
    depth: stageProgram(gl, 'giant-kelp-depth', GIANT_KELP_VS, 'void main(){}'),
  };
}

export class GiantKelp {
  constructor(gl, land, seed, passes) {
    this.gl = gl;
    this.land = land;
    this.seed = seed;
    this.passes = passes;
    this.plants = [];
    this.batches = [];
    this.asset = createLazyAsset({
      label: 'giant kelp',
      retryDelay: 15,
      load: async () => {
        const forms = await prepareGiantKelp();
        if (!forms) throw new Error('unavailable');
        return forms;
      },
      onReady: (forms) => {
        this.forms = forms;
      },
    });
    this.load(0);
  }

  get ready() { return this.asset.promise; }

  load(now = 0) {
    this.asset.ensure(now);
  }

  growAt(cx, cy, cz) {
    if (cy < -160) {
      this.plants.length = 0;
      this.col = undefined;
      return;
    }
    const col = Math.floor(cx / 19), row = Math.floor(cz / 19);
    if (col !== this.col || row !== this.row || this.probeVersion !== this.land.fine.version) {
      this.probeVersion = this.land.fine.version;
      this.col = col;
      this.row = row;
      this.plants = nearbyGiantKelp(this.seed, cx, cz, this.land);
    }
  }

  understoryAt(x, z) {
    let radiusSquared = 144;
    for (const plant of this.plants) {
      const dx = x - plant.x, dz = z - plant.z;
      radiusSquared = Math.min(radiusSquared, dx * dx + dz * dz);
    }
    return 1 - radiusSquared / 144;
  }

  update(frame, planes) {
    const [cx, cy, cz] = frame.uCamPos;
    for (const batch of this.batches) batch.count = 0;
    if (cy < -160) return;
    if (!this.plants.length) return;
    if (!this.forms) {
      this.load(frame.uTime);
      return;
    }
    if (!this.batches.length) {
      this.passes ??= stageKelpPasses(this.gl);
      this.paint = this.passes.paint();
      this.depth = this.passes.depth();
      this.batches = this.forms.map(form => makeBatch(this.gl, form));
    }
    for (const plant of this.plants) {
      const x = plant.x - cx, z = plant.z - cz, y = plant.floor - cy;
      const radius = 17 * plant.width + 2, height = 22 * plant.height;
      const range = Math.hypot(x, z, y + height * 0.5);
      const key = frame.uWaterKey;
      const shadowX = -height * key[0] / key[1], shadowZ = -height * key[2] / key[1];
      if (range > 150 || !boxVisible(planes,
          x - radius + Math.min(0, shadowX), y - 2, z - radius + Math.min(0, shadowZ),
          x + radius + Math.max(0, shadowX), y + height + 1, z + radius + Math.max(0, shadowZ))) continue;
      const batch = this.batches[plant.variety * 2 + (range > 29 ? 1 : 0)];
      if (batch.count >= LIMIT) continue;
      const i = batch.count++ * 4;
      batch.roots.set([plant.x, plant.floor, plant.z, plant.height], i);
      batch.shapes.set([plant.width, plant.angle, plant.phase, plant.pigment], i);
    }
    for (const batch of this.batches) {
      if (!batch.count) continue;
      batch.model.update(3, batch.roots.subarray(0, batch.count * 4));
      batch.model.update(4, batch.shapes.subarray(0, batch.count * 4));
    }
  }

  draw(frame, light, shadow = false) {
    if (!this.batches.length) return;
    (shadow ? this.depth : this.paint).use(frame, light);
    for (const batch of this.batches) if (batch.count) batch.model.draw(batch.count);
  }
}
