// Forests, meadows and the small things at your feet. A patch of ground is planted once, on
// the GPU, the first time it comes within range; the result is kept and only the plants that
// took are drawn. The same plants are drawn again from the sun to cast their shadows.
import { program, texture, target, bindTarget, fullscreen, weldMesh, setCull } from '../gl/gl.js';
import { PLANT_PASS_FS, TREE_VS, TREE_DEPTH_VS, GRASS_VS, PLANT_DEPTH_FS, plantFs, GRASS_COARSE_FS, BATCH_WIDTH, MOTE_VS, MOTE_FS, MOTE_SIDE } from '../shaders/plants.js';
import { boxVisible } from '../core/math.js';
import { SPECIES, CLUTTER, UNDERSTORY, TRUNK_RADIUS, FLOATS, grassClump, grassTuft, layGrove } from './plant-meshes.js';
import { TreeImpostors } from './tree-impostors.js';
import { bakeFoliageAtlas } from './foliage-atlas.js';
import { EDITS_ON, edits, markedPlanting, firstDraw } from '../world/edits.js';
import { shock, markedGust } from '../world/shock.js';
import { skyRend, markedSkyRend } from '../world/sky-rend.js';
import { BREEZE, UPWIND } from '../world/gust.js';

const WIDTH = BATCH_WIDTH, ROWS = 16;     // one planting batch: this many cells
const CELLS = WIDTH * ROWS;

const TREE_RINGS = [
  // Within `split` metres trees are cut from leaf cards; beyond, the lighter crowns.
  // A cell holds at most one tree, so the cell is the closest a wood can stand: 7 m closes the canopy.
  { n: 12, cell: 7.0, inner: 0, outer: 210, lod: 0, detail: 'near', alt: 'close', split: 55, margin: 85, blendIn: 0, blendOut: 30 },
  { n: 12, cell: 7.0, inner: 210, outer: 260, lod: 0, detail: 'mid', margin: 165, blendIn: 30, blendOut: 50 },
  { n: 24, cell: 7.0, inner: 260, outer: 2350, lod: 1.5, impostor: true, detail: 'far', margin: 360, blendIn: 50, blendOut: 200, scaleBoost: 1.0 },
  { n: 24, cell: 14.0, inner: 2250, outer: 5000, lod: 2.5, impostor: true, sparse: true, detail: 'far', margin: 650, blendIn: 200, blendOut: 1000, scaleBoost: 1.12 },
];
// Distant canopy fades in as 5 km octahedral impostors dither out.
export const TREE_FADE = 4800;
const CLUTTER_RING = { n: 12, cell: 2.1, inner: 0, outer: 46, lod: 0, clutter: true, margin: 12, ceiling: 70 };
const GRASS_RINGS = [
  { n: 16, cell: 0.46, inner: 0, outer: 18, lod: 0, grass: true, fine: true, margin: 8, ceiling: 40 },
  { n: 10, cell: 1.42, inner: 9, outer: 88, lod: 0, grass: true, margin: 28, ceiling: 115 },
];
// Thickets, saplings, bracken and flowering bushes: the wood's edge and floor, and heath on the open hill.
const UNDER_RING = { n: 12, cell: 4.2, inner: 0, outer: 170, lod: 0, under: true, margin: 40, ceiling: 280 };
// Tussocks that carry the meadow out past the blades, so it has a grain from the air.
const FAR_GRASS_RING = { n: 24, cell: 2.2, inner: 34, outer: 260, lod: 0, grass: true, far: true, margin: 60, ceiling: 380 };
const CLEAR = { uClear: 1 };
const NONE = [];
// Says only which is nearer: a whole number, where the difference would be a new one each time.
const byNear = (a, b) => (a.near < b.near ? -1 : a.near > b.near ? 1 : 0);
// Under this much doubt a squared distance cannot say which side of a limit a tile is on.
const DOUBT = 1e-9;

// A ring's tiles, kept in rows (by tz, then tx) so that one is found from two whole numbers without
// making a key of them. Read as a whole it gives what a Map by "tx,tz" would, as the checks read it.
class Tiles {
  rows = new Map();
  *values() { for (const row of this.rows.values()) yield* row.values(); }
  *[Symbol.iterator]() { for (const [tz, row] of this.rows) for (const [tx, tile] of row) yield [`${tx},${tz}`, tile]; }
}

function drawShape(gl, vao, shape, count) {
  gl.bindVertexArray(vao);
  if (shape.indexed) gl.drawElementsInstanced(gl.TRIANGLES, shape.vertices, shape.indexType, 0, count);
  else gl.drawArraysInstanced(gl.TRIANGLES, 0, shape.vertices, count);
}

export class Vegetation {
  constructor(gl, land, groveGap, cloudDetail = null, story = false) {
    Object.assign(this, { gl, land, groveGap });
    this.felled = [];             // trees run down, by where they stood
    this.sow = program(gl, 'planting', null, PLANT_PASS_FS);
    // Once the land has an edit, nothing is planted where it laid the ground bare (src/world/edits.js).
    this.sowMarked = EDITS_ON ? program(gl, 'planting-marked', null, markedPlanting(PLANT_PASS_FS)) : null;
    this.tree = program(gl, 'tree', TREE_VS, plantFs(false, false));
    this.nearTree = program(gl, 'near-tree', TREE_VS, plantFs(true, true));
    this.grass = program(gl, 'grass', GRASS_VS, plantFs(true, false));
    this.grassCoarse = program(gl, 'grass-coarse', GRASS_VS, GRASS_COARSE_FS);
    this.treeShock = EDITS_ON ? program(gl, 'tree-shock', markedSkyRend(markedGust(TREE_VS)), plantFs(false, false)) : null;
    this.nearTreeShock = EDITS_ON ? program(gl, 'near-tree-shock', markedSkyRend(markedGust(TREE_VS)), plantFs(true, true)) : null;
    this.grassShock = EDITS_ON ? program(gl, 'grass-shock', markedSkyRend(markedGust(GRASS_VS)), plantFs(true, false)) : null;
    this.grassCoarseShock = EDITS_ON ? program(gl, 'grass-coarse-shock', markedSkyRend(markedGust(GRASS_VS)), GRASS_COARSE_FS) : null;
    this.depth = program(gl, 'plant-shadow', TREE_DEPTH_VS, PLANT_DEPTH_FS);
    this.motes = program(gl, 'fireflies', MOTE_VS, MOTE_FS);
    this.foliageAtlas = bakeFoliageAtlas(gl);
    this.atlasUniform = { uFoliageAtlas: this.foliageAtlas };
    this.impostors = cloudDetail ? new TreeImpostors(gl, cloudDetail) : null;
    this.out = [0, 1, 2, 3].map(() => texture(gl, { w: WIDTH, h: ROWS, format: 'rgba32f', filter: 'nearest' }));
    // Some tile GPUs accept two RGBA32F outputs per pass but reject four.
    // Keep full-precision world positions and use the widest complete target.
    this.outputsPerPass = 4;
    let firstTarget = target(gl, this.out, { optional: true });
    if (!firstTarget) {
      this.outputsPerPass = 2;
      firstTarget = target(gl, this.out.slice(0, 2), { optional: true });
    }
    if (!firstTarget) {
      this.outputsPerPass = 1;
      firstTarget = target(gl, [this.out[0]]);
    }
    this.outTargets = [firstTarget];
    for (let first = this.outputsPerPass; first < this.out.length; first += this.outputsPerPass) {
      this.outTargets.push(target(gl, this.out.slice(first, first + this.outputsPerPass), { first }));
    }
    this.tileTex = texture(gl, { w: WIDTH, h: 1, format: 'rg32f', filter: 'nearest' });
    // Four async readback slots allow 2 in-flight + 2 ready batches during high-speed flight.
    this.slots = [0, 1, 2, 3].map(() => {
      const pbo = gl.createBuffer();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, CELLS * 16 * 4, gl.STREAM_READ);
      return { pbo, job: null };
    });
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.read = [0, 1, 2, 3].map(() => new Float32Array(CELLS * 4));
    this.clock = 0;
    this.turnCursor = 0;
    this.prevCam = null;
    this.prevTime = null;
    this.vel = [0, 0, 0];

    // New rings go last: the first is the near trees, which walking and the checks find by its place.
    this.rings = [...TREE_RINGS, CLUTTER_RING, ...GRASS_RINGS, UNDER_RING, FAR_GRASS_RING].map((spec, index) => {
      let kinds;
      // Capacities are ceilings, not allocations: buffers start small and grow as a view fills.
      if (spec.far) kinds = [this.kind(grassTuft(), 60000, 16, null, 4096)];
      else if (spec.grass) kinds = [this.kind(grassClump(spec.fine), spec.fine ? 12000 : 24000, 16)];
      else if (spec.under) kinds = UNDERSTORY.map((f) => this.kind(f(), 14000, 12, null, 1024));
      else if (spec.clutter) kinds = CLUTTER.map((f) => this.kind(f(), 6000, 12));
      else if (spec.impostor && this.impostors) {
        kinds = SPECIES.map((_, i) => this.impostorKind(spec.sparse ? 110000 : 150000, 12, i >= 5 ? 256 : 8192));
      } else {
        kinds = SPECIES.map((s, i) => {
          const capacity = spec.detail === 'far' ? 150000 : 40000;
          const k = this.kind(s[spec.detail](), capacity, 12, spec.alt ? s[spec.alt]() : null, i >= 5 ? 128 : 2048);
          k.solidCull = i === 4; // boulders are closed solid meshes
          return k;
        });
      }
      // gathered slots: 0=main(near), 1..3=shadow(near/all), 4=main(close), 5..7=shadow(close)
      return { ...spec, index, kinds, cache: new Tiles(), wanted: [], missing: [], nearest: 0, urgency: -1, gathered: new Array(8).fill(null) };
    });
    this.inReach = this.rings.map(() => NONE);
    this.stamps = 0;              // a tile's stamp changes whenever its records do
    this.clutterRing = this.rings.findIndex((r) => r.clutter);
    this.underRing = this.rings.findIndex((r) => r.under);
    // The journey's grove: trees, undergrowth and roots set by hand.
    this.grove = land.seed === 42 ? layGrove(land, groveGap, story) : null;
    // Things set by hand that are drawn on their own: the grove's roots and the ford's stones.
    this.set = [];
    if (this.grove) {
      const hand = (mesh, records, count, centre, reach, shadows) => {
        const kind = this.kind(mesh, count, 12);
        kind.main.records.set(records);
        this.upload(kind.main, count, 12);
        this.set.push({ kind, count, centre, reach, shadows });
      };
      hand(this.grove.roots.mesh, this.grove.roots.record, 1, this.grove.centre, 250, true);
      hand(SPECIES[4].near(), this.grove.ford.records, this.grove.ford.count, this.grove.ford.centre, 620, true);
    }
    this.stats = { trees: 0, grass: 0, clutter: 0, tussocks: 0 };
    this.grassReach = this.grassTarget = 1;
    // Planted ground is kept. Where the land changes it is planted again, once the heights
    // the planting reads have been made again (src/world/edits.js).
    if (EDITS_ON) {
      const far = Math.max(...UPWIND), past = 16;
      const sx = BREEZE[0] * far, sz = BREEZE[1] * far;
      edits.watch(({ rect }) => [{ order: 40, name: 'plants', run: () => this.evict([
        rect[0] + Math.min(sx, 0) - past, rect[1] + Math.min(sz, 0) - past, rect[2] + Math.max(sx, 0) + past, rect[3] + Math.max(sz, 0) + past,
      ]) }]);
    }
  }

  // The land changed inside a rectangle [x0, z0, x1, z1]: forget what was planted there, so it is
  // planted again on the ground as it now is.
  evict(rect) {
    let n = 0;
    for (const ring of this.rings) {
      for (const t of ring.cache.values()) {
        if (t.x + t.size < rect[0] || t.z + t.size < rect[1] || t.x > rect[2] || t.z > rect[3]) continue;
        if (t.data) n++;
        else if (t.asked) t.again = true;
        t.data = null;
        if (!t.again) t.asked = false;
      }
    }
    return n;
  }

  // A mesh drawn many times, welded into an indexed vertex buffer.
  kind(data, capacity, stride, alt = null, initial = capacity) {
    const { gl } = this;
    const shape = (mesh) => {
      const welded = weldMesh(mesh, FLOATS);
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, welded.data, gl.STATIC_DRAW);
      const ib = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, welded.indices, gl.STATIC_DRAW);
      const indexType = welded.indices instanceof Uint16Array ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT;
      return { buffer, ib, indexed: true, indexType, vertices: welded.count };
    };
    const kind = { capacity, initial, stride, shape: shape(data), alt: alt ? shape(alt) : null, shadow: [null, null, null], altShadow: [null, null, null] };
    kind.main = this.view(kind, kind.shape);
    kind.altMain = kind.alt ? this.view(kind, kind.alt) : null;
    return kind;
  }

  // Lightweight impostor species entry sharing a single 4-vertex billboard quad.
  impostorKind(capacity, stride, initial = capacity) {
    const { gl } = this;
    const records = new Float32Array(initial * stride);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, records.byteLength, gl.DYNAMIC_DRAW);
    const vao = this.impostors.createVao(buffer, stride);
    return { capacity, initial, stride, impostor: true, main: { records, buffer, count: 0, vao }, shadow: [null, null, null] };
  }

  view(kind, targetShape = kind.shape) {
    const { gl } = this;
    const records = new Float32Array(kind.initial * kind.stride);
    const stride = kind.stride;
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, records.byteLength, gl.DYNAMIC_DRAW);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, targetShape.buffer);
    [[0, 3, 0], [1, 3, 3], [2, 2, 6], [7, 2, 8]].forEach(([loc, size, at]) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, FLOATS * 4, at * 4);
    });
    if (targetShape.indexed) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, targetShape.ib);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (let i = 0; i < stride / 4; i++) {
      gl.enableVertexAttribArray(3 + i);
      gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, stride * 4, i * 16);
      gl.vertexAttribDivisor(3 + i, 1);
    }
    gl.bindVertexArray(null);
    return { records, buffer, count: 0, vao };
  }

  upload(view, count, stride) {
    const { gl } = this;
    view.count = count;
    if (!count) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, view.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, view.records, 0, count * stride);
  }

  // Run the planting pass over a batch of tiles from one ring.
  plant(ring, tiles, slot) {
    const { gl } = this;
    const list = new Float32Array(tiles.length * 2);
    tiles.forEach((t, i) => list.set([t.tx * ring.n, t.tz * ring.n], i * 2));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, tiles.length, 1, gl.RG, gl.FLOAT, list);
    const rows = Math.ceil((tiles.length * ring.n * ring.n) / WIDTH);
    const mine = { uKind: ring.grass ? 1 : ring.clutter ? 2 : ring.under ? 3 : 0, uN: ring.n, uCell: ring.cell, uLod: ring.lod, uTiles: this.tileTex };
    if (this.sowMarked && !this.sownMarked) {
      this.sownMarked = true;
      this.sowMarked.use(this.frame, mine);
      firstDraw(gl, () => this.outTargets.forEach((sheet) => { bindTarget(gl, sheet); fullscreen(gl); }));
    }
    (this.sowMarked && edits.count ? this.sowMarked : this.sow).use(this.frame, mine);
    const attachments = ring.grass ? 4 : 3;
    if (slot) {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, CELLS * 16 * 4, gl.STREAM_READ);
    }
    for (let first = 0; first < attachments; first += this.outputsPerPass) {
      bindTarget(gl, this.outTargets[first / this.outputsPerPass]);
      gl.viewport(0, 0, WIDTH, rows);
      fullscreen(gl);
      for (let a = first; a < Math.min(first + this.outputsPerPass, attachments); a++) {
        gl.readBuffer(gl.COLOR_ATTACHMENT0 + a);
        gl.readPixels(0, 0, WIDTH, rows, gl.RGBA, gl.FLOAT, slot ? a * CELLS * 16 : this.read[a]);
      }
    }
    if (!slot) {
      this.harvest(ring, tiles);
      return;
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    for (const t of tiles) t.asked = true;
    slot.job = { ring, tiles, rows, attachments, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) };
    gl.flush();
  }

  // Drain every ready GPU planting batch in the same frame so tiles never sit waiting in PBOs.
  collect(all) {
    const { gl } = this;
    for (const slot of this.slots) {
      const job = slot.job;
      if (!job) continue;
      const s = gl.clientWaitSync(job.sync, 0, 0);
      if (!all && s !== gl.ALREADY_SIGNALED && s !== gl.CONDITION_SATISFIED) continue;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.pbo);
      for (let a = 0; a < job.attachments; a++) {
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, a * CELLS * 16, this.read[a], 0, WIDTH * job.rows * 4);
      }
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteSync(job.sync);
      slot.job = null;
      this.harvest(job.ring, job.tiles);
    }
  }

  // Keep only the cells where something took, and add what was planted by hand.
  harvest(ring, tiles) {
    const per = ring.n * ring.n;
    const [A, B] = this.read;
    const stride = ring.grass ? 16 : 12;
    const attachments = stride / 4;
    const kindOf = (k) => (ring.grass ? 0 : Math.floor(B[k * 4 + 3]) - 1);
    const hand = !this.grove || ring.grass || ring.sparse || ring.under ? null : ring.clutter ? this.grove.clutter : this.grove.trees;
    tiles.forEach((tile, t) => {
      if (tile.again) {
        tile.again = tile.asked = false;
        return;
      }
      const mine = hand ? hand.filter((r) => r.x >= tile.x && r.x < tile.x + tile.size && r.z >= tile.z && r.z < tile.z + tile.size) : [];
      const counts = ring.kinds.map(() => 0);
      let lo = 1e9, hi = -1e9;
      for (let k = t * per; k < (t + 1) * per; k++) {
        if (A[k * 4 + 3] <= 0) continue;
        counts[kindOf(k)]++;
        lo = Math.min(lo, A[k * 4 + 1]);
        hi = Math.max(hi, A[k * 4 + 1]);
      }
      for (const r of mine) counts[r.kind]++;
      const data = counts.map((c) => (c ? new Float32Array(c * stride) : null));
      const at = ring.kinds.map(() => 0);
      for (let k = t * per; k < (t + 1) * per; k++) {
        if (A[k * 4 + 3] <= 0) continue;
        const s = kindOf(k);
        const out = data[s], from = k * 4;
        for (let a = 0; a < attachments; a++) {
          const src = this.read[a], to = at[s] + a * 4;
          out[to] = src[from];
          out[to + 1] = src[from + 1];
          out[to + 2] = src[from + 2];
          out[to + 3] = src[from + 3];
        }
        at[s] += stride;
      }
      for (const r of mine) {
        data[r.kind].set(r.record, at[r.kind]);
        at[r.kind] += stride;
        lo = Math.min(lo, r.record[1]);
        hi = Math.max(hi, r.record[1]);
      }
      tile.data = data;
      tile.stamp = ++this.stamps;
      tile.lo = lo;
      tile.hi = hi;
      if (!ring.grass && !ring.clutter && !ring.under) for (const [x, z] of this.felled) if (x >= tile.x && x < tile.x + tile.size && z >= tile.z && z < tile.z + tile.size) this.clear(tile, x, z);
    });
  }

  // Tiles of one ring within reach (velocity-biased for prefetch), planted or not, into ring.wanted;
  // those still to be planted into ring.missing, measured by actual distance to camera.
  around(ring, cam, centerX, centerZ, effMargin, immediate) {
    const size = ring.n * ring.cell;
    const reach = Math.ceil((ring.outer + effMargin) / size) + 1;
    const cx = Math.floor(centerX / size) | 0, cz = Math.floor(centerZ / size) | 0;
    const { wanted, missing } = ring, rows = ring.cache.rows;
    const outer = ring.outer + effMargin, inner = ring.inner - effMargin;
    const out2 = outer * outer, in2 = inner > 0 ? inner * inner : -1;
    let nearest = Infinity, count = 0, gaps = 0;
    for (let j = -reach; j <= reach; j++) {
      const tz = cz + j, z = tz * size;
      const dz = Math.max(z - centerZ, 0, centerZ - z - size);
      const fz = Math.max(Math.abs(z - centerZ), Math.abs(z + size - centerZ));
      const cdz = Math.max(z - cam[2], 0, cam[2] - z - size);
      const cfz = Math.max(Math.abs(z - cam[2]), Math.abs(z + size - cam[2]));
      let row = rows.get(tz);
      for (let i = -reach; i <= reach; i++) {
        const tx = cx + i, x = tx * size;
        const dx = Math.max(x - centerX, 0, centerX - x - size);
        const near2 = dx * dx + dz * dz;
        if (near2 > out2 * (1 + DOUBT) || (near2 > out2 * (1 - DOUBT) && Math.hypot(dx, dz) > outer)) continue;
        if (in2 > 0) {
          const fx = Math.max(Math.abs(x - centerX), Math.abs(x + size - centerX));
          const far2 = fx * fx + fz * fz;
          if (far2 < in2 * (1 - DOUBT) || (far2 < in2 * (1 + DOUBT) && Math.hypot(fx, fz) < inner)) continue;
        }
        if (!row) rows.set(tz, row = new Map());
        let tile = row.get(tx);
        if (!tile) {
          tile = { tx, tz, x, z, size, data: null, asked: false, stamp: 0, near: 0, far: 0 };
          row.set(tx, tile);
        }
        tile.seen = this.clock;
        wanted[count++] = tile;
        const planting = !tile.data && (immediate || !tile.asked);
        if (planting || ring.split || ring.grass) {
          const cdx = Math.max(x - cam[0], 0, cam[0] - x - size);
          tile.near = Math.hypot(cdx, cdz);
          if (ring.split) {
            const cfx = Math.max(Math.abs(x - cam[0]), Math.abs(x + size - cam[0]));
            tile.far = Math.hypot(cfx, cfz);
          }
        }
        if (planting) {
          if (tile.near < nearest) nearest = tile.near;
          missing[gaps++] = tile;
        }
      }
    }
    wanted.length = count;
    missing.length = gaps;
    ring.nearest = nearest;
    return wanted;
  }

  // Tree trunks and boulders standing within `radius` of (x, z), for walking collision.
  trunksNear(x, z, radius) {
    const ring = this.rings[0];
    const size = ring.n * ring.cell;
    const out = [];
    const pad = radius + 3;
    for (let tz = Math.floor((z - pad) / size); tz <= Math.floor((z + pad) / size); tz++) {
      for (let tx = Math.floor((x - pad) / size); tx <= Math.floor((x + pad) / size); tx++) {
        const tile = ring.cache.rows.get(tz)?.get(tx);
        if (!tile || !tile.data) continue;
        tile.data.forEach((rec, s) => {
          const r0 = TRUNK_RADIUS[s];
          if (!rec || !r0) return;
          for (let k = 0; k < rec.length; k += 12) {
            const r = r0 * rec[k + 3] * rec[k + 9];
            if (r > 0 && Math.hypot(rec[k] - x, rec[k + 2] - z) <= radius + r) out.push({ x: rec[k], y: rec[k + 1], z: rec[k + 2], r, what: s === 4 ? 'rock' : 'tree', tall: rec[k + 3] });
          }
        });
      }
    }
    return out;
  }

  fell(x, z) {
    this.felled.push([x, z]);
    if (this.felled.length > 4000) this.felled.shift();
    for (const ring of this.rings) {
      if (ring.grass || ring.clutter || ring.under) continue;
      const size = ring.n * ring.cell;
      const tile = ring.cache.rows.get(Math.floor(z / size))?.get(Math.floor(x / size));
      if (tile?.data) this.clear(tile, x, z);
    }
  }

  clear(tile, x, z) {
    tile.stamp = ++this.stamps;
    tile.data.forEach((rec, s) => {
      if (!rec || !TRUNK_RADIUS[s] || s === 4) return;
      for (let k = 0; k < rec.length; k += 12) if (Math.abs(rec[k] - x) < 0.6 && Math.abs(rec[k + 2] - z) < 0.6) rec[k + 3] = 0;
    });
  }

  // 5-point 3D clearance so steep slopes beside the flight path stay planted.
  clearance(cam, reach) {
    let c = cam[1] - this.land.surfaceAt(cam[0], cam[2]);
    const d = reach * 0.6;
    if (d > 5) {
      c = Math.min(c,
        cam[1] - this.land.surfaceAt(cam[0] + d, cam[2]),
        cam[1] - this.land.surfaceAt(cam[0] - d, cam[2]),
        cam[1] - this.land.surfaceAt(cam[0], cam[2] + d),
        cam[1] - this.land.surfaceAt(cam[0], cam[2] - d));
    }
    return c;
  }

  // Once a frame, before anything is drawn: take in and plant what is near.
  makeReady(frame, view) {
    const { gl, rings } = this;
    const cam = view.camera.pos;
    const f = this.frame ||= { uGroveGap: this.groveGap, uBell: [0, 0, 0] };
    if (view.crossing && !f.uRun) {
      const { eyrie, road } = view.crossing.valleys;
      const { den, stone } = view.crossing.path;
      f.uHunt = [...den, stone.x, stone.z];
      const xs = road.points.map(p => p[0]), zs = road.points.map(p => p[1]);
      f.uRun = road.points.flat();
      f.uBell = [eyrie.pos[0], eyrie.pos[2], 1];
      f.uMeadow = [Math.min(...xs) - 55, Math.min(...zs) - 55, Math.max(...xs) + 55, Math.max(...zs) + 55];
    }
    const grove = view.crossing?.grove;
    f.uGlade = grove ? [grove.pos[0], grove.pos[2], 1] : [0, 0, 0];
    f.uSeed = frame.uSeed;
    f.uHeight = frame.uHeight;
    f.uClip = frame.uClip;
    this.clock++;
    this.collect(view.immediate);
    this.grassReach += (this.grassTarget - this.grassReach) * 0.06;

    // Estimate horizontal camera velocity for forward-biased tile prefetching.
    const t = view.time ?? 0;
    if (!view.immediate && this.prevCam && this.prevTime !== null) {
      const dt = t - this.prevTime;
      const dx = cam[0] - this.prevCam[0], dz = cam[2] - this.prevCam[2];
      if (dt > 0.001 && dt < 0.25 && Math.hypot(dx, dz) < 400) {
        const vx = dx / dt, vz = dz / dt;
        const spd = Math.hypot(vx, vz);
        const cap = spd > 160 ? 160 / spd : 1;
        this.vel[0] = this.vel[0] * 0.65 + vx * cap * 0.35;
        this.vel[2] = this.vel[2] * 0.65 + vz * cap * 0.35;
      } else {
        this.vel[0] = this.vel[2] = 0;
      }
    } else {
      this.vel[0] = this.vel[2] = 0;
    }
    this.prevCam = [cam[0], cam[1], cam[2]];
    this.prevTime = t;
    const speed = Math.hypot(this.vel[0], this.vel[2]);

    const visible = this.inReach;
    gl.disable(gl.DEPTH_TEST);
    let visibleGapCount = 0;
    for (let i = 0; i < rings.length; i++) {
      const ring = rings[i], missing = ring.missing;
      const baseMargin = ring.margin ?? 50;
      const effMargin = view.immediate ? baseMargin : baseMargin + Math.min(speed * 1.4, ring.outer * 0.45);
      // Forward-bias prefetch center along travel direction without leaving tiles behind ungathered.
      const lead = view.immediate ? 0 : Math.min(0.45, (effMargin * 0.5) / Math.max(speed, 1));
      const cx = cam[0] + this.vel[0] * lead;
      const cz = cam[2] + this.vel[2] * lead;
      const clear = ring.ceiling ? this.clearance(cam, ring.outer) : 0;
      if (ring.ceiling && clear > ring.ceiling + 65) {
        visible[i] = NONE;
        missing.length = 0;
      } else {
        // Prefetch up to 65 m above draw ceiling so diving down never exposes an unplanted ring.
        const tiles = this.around(ring, cam, cx, cz, effMargin, view.immediate);
        visible[i] = ring.ceiling && clear > ring.ceiling ? NONE : tiles;
      }
      const inViewGap = missing.length > 0 && ring.nearest < ring.outer && (!ring.ceiling || clear <= ring.ceiling);
      if (inViewGap) visibleGapCount += missing.length;
      const treeBoost = !ring.grass && !ring.clutter && !ring.under ? 2 : 0;
      ring.urgency = missing.length
        ? (inViewGap ? 10 + treeBoost : 0) + (1 - ring.nearest / (ring.outer + effMargin + 60)) + Math.min(missing.length, 400) / 4000
        : -1;
    }

    if (view.immediate) {
      for (const ring of rings) {
        const missing = ring.missing.sort(byNear), batch = Math.floor(CELLS / (ring.n * ring.n));
        for (let at = 0; at < missing.length; at += batch) this.plant(ring, missing.slice(at, at + batch), null);
      }
    } else {
      // Allow up to 3 async batches per frame during fast flight / dive spikes.
      const maxBatches = visibleGapCount > 24 ? 3 : (speed > 30 || visibleGapCount > 8 ? 2 : 1);
      for (let b = 0; b < maxBatches; b++) {
        let slot = null;
        for (const s of this.slots) if (!s.job) { slot = s; break; }
        if (!slot) break;
        let pick = null;
        if (b === 0 && (this.clock & 1) === 1) {
          // Dedicated cursor guarantees every ring (odd or even index) gets fair turns.
          const turn = rings[this.turnCursor % rings.length];
          this.turnCursor = (this.turnCursor + 1) % rings.length;
          if (turn.missing.length) pick = turn;
        }
        if (!pick) {
          for (const ring of rings) {
            if (ring.missing.length && (!pick || ring.urgency > pick.urgency)) pick = ring;
          }
        }
        if (!pick || !pick.missing.length) break;
        pick.missing.sort(byNear);
        const batch = Math.floor(CELLS / (pick.n * pick.n));
        const take = pick.missing.splice(0, batch);
        this.plant(pick, take, slot);
        // Recompute urgency for the remainder if a second batch runs this frame.
        pick.nearest = pick.missing.length ? pick.missing[0].near : Infinity;
        pick.urgency = pick.missing.length
          ? (pick.nearest < pick.outer ? 10 : 0) + (1 - pick.nearest / (pick.outer + (pick.margin ?? 50) + 60)) + Math.min(pick.missing.length, 400) / 4000
          : -1;
      }
    }
    this.visible = visible;
    // Forget patches long out of reach.
    if (this.clock % 120 === 0) {
      for (const ring of rings) {
        const { rows } = ring.cache;
        for (const [tz, row] of rows) {
          for (const [tx, t] of row) if (this.clock - t.seen > 240) row.delete(tx);
          if (!row.size) rows.delete(tz);
        }
      }
    }
  }

  // Plants left out of the last gathers because a buffer was full: nought, unless a capacity is too small.
  get dropped() {
    let n = 0;
    for (const ring of this.rings) for (const g of ring.gathered) if (g) n += g.dropped;
    return n;
  }

  // Gathers the records of one ring that fall inside the planes into one set of buffers.
  // `useAlt` gathers Ring 0's `close` crown tiles separately from its `near` leaf-card tiles.
  gather(ring, tiles, cam, planes, cascade, useAlt = false) {
    const top = ring.grass ? 2 : ring.clutter || ring.under ? 8 : 30;
    const pad = ring.grass ? (ring.far ? 3 : 1.7) : 9;
    const { kinds } = ring;
    const slotIdx = (useAlt ? 4 : 0) + cascade + 1;
    const g = ring.gathered[slotIdx] ||= {
      views: kinds.map((k) => {
        if (useAlt) return cascade < 0 ? k.altMain : (k.altShadow[cascade] ||= this.view(k, k.alt));
        return cascade < 0 ? k.main : (k.shadow[cascade] ||= this.view(k, k.shape));
      }),
      tiles: [], stamps: [], held: 0, starts: kinds.map(() => 0), dropped: 0,
    };
    const { views, starts } = g;
    const splitNearMax = ring.split ? ring.split + 30 : 1e9;
    const splitCloseMin = ring.split ? ring.split - 25 : 0;
    let n = 0, same = 0, matching = true;
    for (let k = 0; k < tiles.length; k++) {
      const t = tiles[k];
      if (!t.data || t.hi < t.lo) continue;
      if (ring.split) {
        if (!useAlt && t.near > splitNearMax) continue;
        if (useAlt && t.far < splitCloseMin) continue;
      }
      if (!boxVisible(planes, t.x - cam[0] - pad, t.lo - 4 - cam[1], t.z - cam[2] - pad, t.x + t.size - cam[0] + pad, t.hi + top - cam[1], t.z + t.size - cam[2] + pad)) continue;
      if (matching && n < g.held && g.stamps[n] === t.stamp) same = n + 1;
      else {
        matching = false;
        g.stamps[n] = t.stamp;
      }
      g.tiles[n++] = t;
    }
    const was = g.held;
    g.held = n;
    for (let k = n; k < was; k++) g.tiles[k] = null;
    if (same === n && n === was) return views;
    const { gl } = this;
    for (let s = 0; s < views.length; s++) views[s].count = 0;
    g.dropped = 0;
    for (let k = 0; k < n; k++) {
      if (k === same) for (let s = 0; s < views.length; s++) starts[s] = views[s].count;
      const data = g.tiles[k].data;
      for (let s = 0; s < data.length; s++) {
        const records = data[s];
        if (!records) continue;
        const kind = kinds[s], view = views[s];
        const count = records.length / kind.stride;
        if (view.count + count > kind.capacity) {
          g.dropped += count;
          continue;
        }
        if (k >= same) {
          const required = (view.count + count) * kind.stride;
          if (required > view.records.length) {
            const grown = new Float32Array(Math.min(kind.capacity * kind.stride, Math.max(required, view.records.length * 2)));
            grown.set(view.records);
            view.records = grown;
            gl.bindBuffer(gl.ARRAY_BUFFER, view.buffer);
            gl.bufferData(gl.ARRAY_BUFFER, grown.byteLength, gl.DYNAMIC_DRAW);
            starts[s] = 0;
          }
          view.records.set(records, view.count * kind.stride);
        }
        view.count += count;
      }
    }
    if (same === n) return views;
    for (let s = 0; s < views.length; s++) {
      const view = views[s], stride = kinds[s].stride;
      if (view.count <= starts[s]) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, view.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, starts[s] * stride * 4, view.records, starts[s] * stride, (view.count - starts[s]) * stride);
    }
    return views;
  }

  // Fireflies, on clear dry nights near the ground.
  drawGlow(frame, view) {
    const { gl } = this;
    const cam = view.camera.pos;
    if (frame.uNight < 0.45 || (view.ground?.wet || 0) > 0.25 || cam[1] - this.land.surfaceAt(cam[0], cam[2]) > 60) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    this.motes.use(frame);
    gl.bindVertexArray(gl.emptyVao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, MOTE_SIDE * MOTE_SIDE);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  // Draws whichever of the hand-set things are near enough to be seen.
  drawSet(prog, frame, cam, uniforms, casting) {
    const { gl } = this;
    setCull(gl, false);
    for (const s of this.set) {
      if ((casting && !s.shadows) || Math.hypot(cam[0] - s.centre[0], cam[2] - s.centre[1]) > s.reach) continue;
      prog.use(frame, this.atlasUniform, uniforms, { uGroup: 1, uInner: 0, uOuter: s.reach, uBlend: 0, uBlendOut: 0 });
      drawShape(gl, s.kind.main.vao, s.kind.shape, s.count);
    }
  }

  // The trees, and near at hand the small things, seen from the sun. Grass is left to its own shading.
  drawShadow(frame, view, planes, cascade) {
    if (!this.visible) return;
    const { gl } = this;
    const cam = view.camera.pos;
    let set = false;
    const draw = (vao, shape, count, uGroup, uInner, uOuter, uBlend, uBlendOut, solidCull) => {
      setCull(gl, !!solidCull);
      const each = { uGroup, uInner, uOuter, uBlend, uBlendOut };
      if (set) this.depth.use(each);
      else this.depth.use(frame, this.atlasUniform, each);
      set = true;
      drawShape(gl, vao, shape, count);
    };
    for (let i = 0; i < this.rings.length; i++) {
      // Cast Ring 0 trees (all cascades, up to 210 m) and clutter (Cascades 0-1).
      if (i !== 0 && ((i !== this.clutterRing && i !== this.underRing) || cascade === 2)) continue;
      const ring = this.rings[i];
      if (ring.clutter) {
        const views = this.gather(ring, this.visible[i], cam, planes, cascade, false);
        ring.kinds.forEach((kind, s) => {
          const v = views[s];
          if (!v.count || (cascade > 0 && (s === 2 || s === 3))) return;
          draw(v.vao, kind.shape, v.count, 1, 0, ring.outer, 0, 0, false);
        });
      } else if (ring.under) {
        // Thickets and saplings shade the ground they stand on; bracken only at your feet.
        const views = this.gather(ring, this.visible[i], cam, planes, cascade, false);
        ring.kinds.forEach((kind, s) => {
          const v = views[s];
          if (!v.count || (cascade > 0 && s === 2)) return;
          draw(v.vao, kind.shape, v.count, 2, 0, ring.outer, 0, 0, false);
        });
      } else {
        // Ring 0 split: Cascade 0 (28 m) only needs near leaf-card tiles; Cascade 2 only needs close crowns.
        if (cascade < 2) {
          const nearViews = this.gather(ring, this.visible[i], cam, planes, cascade, false);
          ring.kinds.forEach((kind, s) => {
            const v = nearViews[s];
            if (!v.count) return;
            draw(v.vao, kind.shape, v.count, 0, ring.inner, ring.split, 0, 20, kind.solidCull);
          });
        }
        if (cascade > 0) {
          const closeViews = this.gather(ring, this.visible[i], cam, planes, cascade, true);
          ring.kinds.forEach((kind, s) => {
            const v = closeViews[s];
            if (!v.count || !kind.alt) return;
            draw(v.vao, kind.alt, v.count, 0, cascade === 2 ? 0 : ring.split, ring.outer, cascade === 2 ? 0 : 20, ring.blendOut, kind.solidCull);
          });
        }
      }
    }
    if (cascade < 2) this.drawSet(this.depth, frame, cam, {}, true);
    setCull(gl, false);
  }

  draw(frame, view, planes) {
    const { gl } = this;
    const cam = view.camera.pos;
    if (!this.visible) {
      const st = gl._state;
      const was = st ? st.drawFb : gl.getParameter(gl.FRAMEBUFFER_BINDING);
      const vp = st ? [st.vpX, st.vpY, st.vpW, st.vpH] : gl.getParameter(gl.VIEWPORT);
      this.makeReady(frame, view);
      gl.bindFramebuffer(gl.FRAMEBUFFER, was);
      gl.viewport(vp[0], vp[1], vp[2], vp[3]);
    }
    this.stats.trees = this.stats.grass = this.stats.clutter = this.stats.tussocks = 0;
    const shockOn = EDITS_ON && (shock.count > 0 || skyRend.active);
    const pGrass = shockOn ? this.grassShock : this.grass;
    const pGrassCoarse = shockOn ? this.grassCoarseShock : this.grassCoarse;
    const pTree = shockOn ? this.treeShock : this.tree;
    const pNear = shockOn ? this.nearTreeShock : this.nearTree;
    let last = null;
    const use = (prog, a, b) => {
      if (prog === last) prog.use(a, b);
      else if (shockOn) prog.use(frame, this.atlasUniform, shock.uniforms, skyRend.uniforms, a, b);
      else prog.use(frame, this.atlasUniform, a, b);
      last = prog;
    };
    let impFirst = true;
    this.rings.forEach((ring, i) => {
      if (ring.impostor && this.impostors) {
        const views = this.gather(ring, this.visible[i], cam, planes, -1, false);
        setCull(gl, false);
        const params = {
          uInner: ring.inner, uOuter: ring.outer,
          uBlendIn: ring.blendIn, uBlendOut: ring.blendOut,
          uScaleBoost: ring.scaleBoost || 1,
        };
        ring.kinds.forEach((_, s) => {
          const v = views[s];
          if (!v.count) return;
          this.impostors.drawSpecies(frame, s, v.vao, v.count, params, impFirst);
          impFirst = false;
          last = null;
          this.stats.trees += v.count;
        });
        return;
      }
      if (ring.split) {
        // Ring 0 split: draw only near tiles with heavy leaf-card mesh, and close tiles with lightweight crowns.
        const nearViews = this.gather(ring, this.visible[i], cam, planes, -1, false);
        ring.kinds.forEach((kind, s) => {
          const v = nearViews[s];
          if (!v.count) return;
          setCull(gl, !!kind.solidCull);
          use(pNear, CLEAR, { uOuter: ring.split, uInner: 0, uSoft: 0.45, uGroup: 0, uBlend: 0, uBlendOut: 20, uPixelLit: 1 });
          drawShape(gl, v.vao, kind.shape, v.count);
          this.stats.trees += v.count;
        });
        const closeViews = this.gather(ring, this.visible[i], cam, planes, -1, true);
        ring.kinds.forEach((kind, s) => {
          const v = closeViews[s];
          if (!v.count || !kind.alt) return;
          setCull(gl, !!kind.solidCull);
          use(pNear, CLEAR, { uOuter: ring.outer, uInner: ring.split, uSoft: 0.45, uGroup: 0, uBlend: 20, uBlendOut: ring.blendOut, uPixelLit: 1 });
          drawShape(gl, v.vao, kind.alt, v.count);
          this.stats.trees += v.count;
        });
        return;
      }
      const views = this.gather(ring, this.visible[i], cam, planes, -1, false);
      ring.kinds.forEach((kind, s) => {
        const v = views[s];
        if (!v.count) return;
        setCull(gl, !!kind.solidCull);
        if (ring.grass) {
          use(ring.fine ? pGrass : pGrassCoarse, {
            uOuter: ring.outer, uInner: ring.inner, uSoft: 0.7, uFine: ring.fine ? 1 : 0, uClear: 0,
            uGrassDensity: ring.fine ? 1 : this.grassReach,
          });
          // The far tussocks are counted apart from the blades near at hand: each is cheap, but
          // high over a meadow they are all the grass there is, and the pacer must see them to
          // thin them (src/main.js weighs them into what it tells core/pace.js).
          if (ring.far) this.stats.tussocks += v.count;
          else this.stats.grass += v.count;
        } else if (ring.under) {
          use(pNear, CLEAR, { uOuter: ring.outer, uInner: 0, uSoft: 0.55, uGroup: 2, uBlend: 0, uBlendOut: 0, uPixelLit: 1 });
          this.stats.clutter += v.count;
        } else if (ring.clutter) {
          use(pNear, CLEAR, { uOuter: ring.outer, uInner: 0, uSoft: 0.55, uGroup: 1, uBlend: 0, uBlendOut: 0, uPixelLit: 1 });
          this.stats.clutter += v.count;
        } else {
          use(pTree, CLEAR, { uOuter: ring.outer, uInner: ring.inner, uSoft: 0.45, uGroup: 0, uBlend: ring.blendIn, uBlendOut: ring.blendOut, uPixelLit: 0 });
          this.stats.trees += v.count;
        }
        drawShape(gl, v.vao, kind.shape, v.count);
      });
    });
    this.drawSet(pNear, shockOn ? { ...frame, ...shock.uniforms, ...skyRend.uniforms } : frame, cam, { uClear: 0, uSoft: 0.35, uPixelLit: 1 }, false);
    setCull(gl, false);
  }
}
