// Forests, meadows and the small things at your feet. A patch of ground is planted once, on
// the GPU, the first time it comes within range; the result is kept and only the plants that
// took are drawn. The same plants are drawn again from the sun to cast their shadows.
import { program, texture, target, bindTarget, fullscreen } from '../gl/gl.js';
import { PLANT_PASS_FS, TREE_VS, TREE_DEPTH_VS, GRASS_VS, PLANT_DEPTH_FS, plantFs, BATCH_WIDTH, MOTE_VS, MOTE_FS, MOTE_SIDE } from '../shaders/plants.js';
import { boxVisible } from '../core/math.js';
import { SPECIES, CLUTTER, TRUNK_RADIUS, FLOATS, grassClump, layGrove } from './plant-meshes.js';

const WIDTH = BATCH_WIDTH, ROWS = 16;     // one planting batch: this many cells
const CELLS = WIDTH * ROWS;

const TREE_RINGS = [
  // Within `split` metres trees are cut from leaf cards; beyond, the lighter crowns.
  { n: 8, cell: 10.5, inner: 0, outer: 210, lod: 0, detail: 'near', alt: 'close', split: 50 },
  { n: 8, cell: 10.5, inner: 210, outer: 600, lod: 0.6, detail: 'mid' },
  { n: 16, cell: 10.5, inner: 600, outer: 2350, lod: 2, detail: 'far' },
];
const CLUTTER_RING = { n: 12, cell: 2.1, inner: 0, outer: 46, lod: 0, clutter: true, margin: 8, ceiling: 70 };
const GRASS_RINGS = [
  { n: 16, cell: 0.46, inner: 0, outer: 18, lod: 0, grass: true, fine: true, margin: 6, ceiling: 40 },
  { n: 10, cell: 1.42, inner: 9, outer: 88, lod: 0, grass: true, margin: 20, ceiling: 115 },
];
const CLEAR = { uClear: 1 };

export class Vegetation {
  constructor(gl, land, groveGap) {
    Object.assign(this, { gl, land, groveGap });
    this.felled = [];             // trees run down, by where they stood
    this.sow = program(gl, 'planting', null, PLANT_PASS_FS);
    this.tree = program(gl, 'tree', TREE_VS, plantFs(false, false));
    this.nearTree = program(gl, 'near-tree', TREE_VS, plantFs(true, true));
    this.grass = program(gl, 'grass', GRASS_VS, plantFs(true, false));
    this.depth = program(gl, 'plant-shadow', TREE_DEPTH_VS, PLANT_DEPTH_FS);
    this.motes = program(gl, 'fireflies', MOTE_VS, MOTE_FS);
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
    // Several batches may be on their way back from the GPU at once.
    this.slots = [0, 1, 2].map(() => {
      const pbo = gl.createBuffer();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, CELLS * 16 * 4, gl.STREAM_READ);
      return { pbo, job: null };
    });
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.read = [0, 1, 2, 3].map(() => new Float32Array(CELLS * 4));
    this.clock = 0;

    this.rings = [...TREE_RINGS, CLUTTER_RING, ...GRASS_RINGS].map((spec, index) => {
      let kinds;
      if (spec.grass) kinds = [this.kind(grassClump(spec.fine), spec.fine ? 12000 : 24000, 16)];
      else if (spec.clutter) kinds = CLUTTER.map((f) => this.kind(f(), 6000, 12));
      else kinds = SPECIES.map((s, i) => {
        // Coastal pines and flowering trees are local to particular stands.
        const capacity = spec.detail === 'far' ? 60000 : 16000;
        return this.kind(s[spec.detail](), capacity, 12, spec.alt ? s[spec.alt]() : null, i >= 5 ? 128 : capacity);
      });
      return { ...spec, index, kinds, cache: new Map() };
    });
    this.clutterRing = this.rings.findIndex((r) => r.clutter);
    // The journey's grove: trees, undergrowth and roots set by hand.
    this.grove = land.seed === 42 ? layGrove(land, groveGap) : null;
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
    this.stats = { trees: 0, grass: 0, clutter: 0 };
    this.grassReach = this.grassTarget = 1;
  }

  // A mesh drawn many times. Each way of looking at it (the eye, and each shadow map) keeps
  // its own buffer of plant records.
  kind(data, capacity, stride, alt = null, initial = capacity) {
    const { gl } = this;
    const shape = (mesh) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh), gl.STATIC_DRAW);
      return { buffer, vertices: mesh.length / FLOATS };
    };
    const kind = { capacity, initial, stride, shape: shape(data), alt: alt ? shape(alt) : null, shadow: [null, null, null] };
    kind.main = this.view(kind);
    return kind;
  }

  view(kind) {
    const { gl } = this;
    const records = new Float32Array(kind.initial * kind.stride);
    const stride = kind.stride;
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, records.byteLength, gl.DYNAMIC_DRAW);
    const vaoFor = (mesh) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
      [[0, 3, 0], [1, 3, 3], [2, 2, 6], [7, 2, 8]].forEach(([loc, size, at]) => {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, FLOATS * 4, at * 4);
      });
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      for (let i = 0; i < stride / 4; i++) {
        gl.enableVertexAttribArray(3 + i);
        gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, stride * 4, i * 16);
        gl.vertexAttribDivisor(3 + i, 1);
      }
      gl.bindVertexArray(null);
      return vao;
    };
    return { records, buffer, count: 0, vao: vaoFor(kind.shape), altVao: kind.alt ? vaoFor(kind.alt) : null };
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
    this.sow.use(this.frame, { uKind: ring.grass ? 1 : ring.clutter ? 2 : 0, uN: ring.n, uCell: ring.cell, uLod: ring.lod, uTiles: this.tileTex });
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

  // Take in whatever has come back; at most one batch a frame to keep the cost even.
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
      if (!all) break;
    }
  }

  // Keep only the cells where something took, and add what was planted by hand.
  harvest(ring, tiles) {
    const per = ring.n * ring.n;
    const [A, B] = this.read;
    const stride = ring.grass ? 16 : 12;
    const attachments = stride / 4;
    const kindOf = (k) => (ring.grass ? 0 : Math.floor(B[k * 4 + 3]) - 1);
    const hand = !this.grove || ring.grass ? null : ring.clutter ? this.grove.clutter : this.grove.trees;
    tiles.forEach((tile, t) => {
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
        // Do not allocate three or four temporary typed-array views per plant as tiles stream.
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
        // Coarse rings seat trees a little deeper, as the planting pass does.
        if (!ring.clutter) data[r.kind][at[r.kind] + 1] -= ring.lod * 0.45;
        at[r.kind] += stride;
        lo = Math.min(lo, r.record[1]);
        hi = Math.max(hi, r.record[1]);
      }
      tile.data = data;
      tile.lo = lo;
      tile.hi = hi;
      if (!ring.grass && !ring.clutter) for (const [x, z] of this.felled) if (x >= tile.x && x < tile.x + tile.size && z >= tile.z && z < tile.z + tile.size) this.clear(tile, x, z);
    });
  }

  // Tiles of one ring within reach, planted or not.
  around(ring, cam) {
    const size = ring.n * ring.cell;
    const margin = ring.margin ?? 50;
    const reach = Math.ceil((ring.outer + margin) / size) + 1;
    const cx = Math.floor(cam[0] / size), cz = Math.floor(cam[2] / size);
    const wanted = [];
    for (let j = -reach; j <= reach; j++) {
      for (let i = -reach; i <= reach; i++) {
        const tx = cx + i, tz = cz + j;
        const x = tx * size, z = tz * size;
        const dx = Math.max(x - cam[0], 0, cam[0] - x - size), dz = Math.max(z - cam[2], 0, cam[2] - z - size);
        const near = Math.hypot(dx, dz);
        if (near > ring.outer + margin) continue;
        const far = Math.hypot(Math.max(Math.abs(x - cam[0]), Math.abs(x + size - cam[0])), Math.max(Math.abs(z - cam[2]), Math.abs(z + size - cam[2])));
        if (far < ring.inner - margin) continue;
        const key = `${tx},${tz}`;
        let tile = ring.cache.get(key);
        if (!tile) {
          tile = { tx, tz, x, z, size, data: null, asked: false };
          ring.cache.set(key, tile);
        }
        tile.seen = this.clock;
        tile.near = near;
        wanted.push(tile);
      }
    }
    return wanted;
  }

  // Tree trunks and boulders standing within `radius` of (x, z), for walking collision.
  // Only ground already planted near the camera is known; elsewhere this returns nothing.
  trunksNear(x, z, radius) {
    const ring = this.rings[0];
    const size = ring.n * ring.cell;
    const out = [];
    const pad = radius + 3;
    for (let tz = Math.floor((z - pad) / size); tz <= Math.floor((z + pad) / size); tz++) {
      for (let tx = Math.floor((x - pad) / size); tx <= Math.floor((x + pad) / size); tx++) {
        const tile = ring.cache.get(`${tx},${tz}`);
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

  // A tree run down. It is taken out of every picture of that ground now kept, and
  // remembered, so that the ground does not grow it back when it is planted again.
  fell(x, z) {
    this.felled.push([x, z]);
    if (this.felled.length > 4000) this.felled.shift();
    for (const ring of this.rings) {
      if (ring.grass || ring.clutter) continue;
      const size = ring.n * ring.cell;
      const tile = ring.cache.get(`${Math.floor(x / size)},${Math.floor(z / size)}`);
      if (tile?.data) this.clear(tile, x, z);
    }
  }

  clear(tile, x, z) {
    tile.data.forEach((rec, s) => {
      if (!rec || !TRUNK_RADIUS[s] || s === 4) return;
      for (let k = 0; k < rec.length; k += 12) if (Math.abs(rec[k] - x) < 0.6 && Math.abs(rec[k + 2] - z) < 0.6) rec[k + 3] = 0;
    });
  }

  // Once a frame, before anything is drawn: take in and plant what is near.
  makeReady(frame, view) {
    const { gl } = this;
    const cam = view.camera.pos;
    this.frame = { uGroveGap: this.groveGap, uSeed: frame.uSeed, uHeight: frame.uHeight, uClip: frame.uClip };
    this.clock++;
    const was = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    const viewport = gl.getParameter(gl.VIEWPORT);
    this.collect(view.immediate);
    const above = cam[1] - this.land.surfaceAt(cam[0], cam[2]);
    this.grassReach += (this.grassTarget - this.grassReach) * 0.06;
    const visible = this.rings.map((ring) => (ring.ceiling && above > ring.ceiling ? [] : this.around(ring, cam)));

    // Plant what is missing: everything at once when stepping, else one batch a frame for
    // whichever ring has the gap closest in, measured against its own reach.
    gl.disable(gl.DEPTH_TEST);
    const gaps = this.rings.map((ring, i) => {
      const missing = visible[i].filter((t) => !t.data && (view.immediate || !t.asked)).sort((a, b) => a.near - b.near);
      return { ring, missing, urgency: missing.length ? 1 - missing[0].near / (ring.outer + 60) + Math.min(missing.length, 400) / 4000 : -1 };
    });
    if (view.immediate) {
      for (const { ring, missing } of gaps) {
        const batch = Math.floor(CELLS / (ring.n * ring.n));
        for (let at = 0; at < missing.length; at += batch) this.plant(ring, missing.slice(at, at + batch), null);
      }
    } else {
      const slot = this.slots.find((s) => !s.job);
      // Each ring gets a turn now and then, so none can crowd out the others.
      const turn = gaps[this.clock % gaps.length];
      const pick = this.clock % 2 && turn.missing.length ? turn : gaps.reduce((a, b) => (b.urgency > a.urgency ? b : a));
      if (slot && pick.missing.length) this.plant(pick.ring, pick.missing.slice(0, Math.floor(CELLS / (pick.ring.n * pick.ring.n))), slot);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, was);
    gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
    this.visible = visible;
    // Forget patches long out of reach.
    if (this.clock % 120 === 0) for (const ring of this.rings) for (const [key, t] of ring.cache) if (this.clock - t.seen > 240) ring.cache.delete(key);
  }

  // Gathers the records of one ring that fall inside the planes into one set of buffers.
  gather(ring, tiles, cam, planes, viewOf) {
    const top = ring.grass ? 2 : ring.clutter ? 8 : 30;
    const pad = ring.grass ? 1.7 : 9;
    const outer = ring.grass && !ring.fine ? ring.outer * this.grassReach : ring.outer;
    const views = ring.kinds.map(viewOf);
    for (const v of views) v.count = 0;
    for (const t of tiles) {
      if (!t.data || t.hi < t.lo) continue;
      // Keep the extra tiles planted ahead of the player, but don't submit their blades yet.
      if (ring.grass && t.near > outer) continue;
      if (!boxVisible(planes, t.x - cam[0] - pad, t.lo - 4 - cam[1], t.z - cam[2] - pad, t.x + t.size - cam[0] + pad, t.hi + top - cam[1], t.z + t.size - cam[2] + pad)) continue;
      t.data.forEach((records, s) => {
        if (!records) return;
        const kind = ring.kinds[s], view = views[s];
        const n = records.length / kind.stride;
        if (view.count + n > kind.capacity) return;
        const required = (view.count + n) * kind.stride;
        if (required > view.records.length) {
          const size = Math.min(kind.capacity * kind.stride, Math.max(required, view.records.length * 2));
          const grown = new Float32Array(size);
          grown.set(view.records);
          view.records = grown;
          this.gl.bindBuffer(this.gl.ARRAY_BUFFER, view.buffer);
          this.gl.bufferData(this.gl.ARRAY_BUFFER, grown.byteLength, this.gl.DYNAMIC_DRAW);
        }
        view.records.set(records, view.count * kind.stride);
        view.count += n;
      });
    }
    views.forEach((v, s) => this.upload(v, v.count, ring.kinds[s].stride));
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
    gl.bindVertexArray(null);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  // Draws whichever of the hand-set things are near enough to be seen.
  drawSet(prog, frame, cam, uniforms, casting) {
    const { gl } = this;
    for (const s of this.set) {
      if ((casting && !s.shadows) || Math.hypot(cam[0] - s.centre[0], cam[2] - s.centre[1]) > s.reach) continue;
      prog.use(frame, uniforms, { uGroup: 1, uInner: 0, uOuter: s.reach, uBlend: 0 });
      gl.bindVertexArray(s.kind.main.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, s.kind.shape.vertices, s.count);
    }
  }

  // The trees, and near at hand the small things, seen from the sun. Grass is left to its own shading.
  drawShadow(frame, view, planes, cascade) {
    if (!this.visible) return;
    const { gl } = this;
    const cam = view.camera.pos;
    const rings = cascade < 2 ? [0, this.clutterRing] : [0];
    for (const i of rings) {
      const ring = this.rings[i];
      const views = this.gather(ring, this.visible[i], cam, planes, (k) => (k.shadow[cascade] ||= this.view(k)));
      ring.kinds.forEach((kind, s) => {
        const v = views[s];
        if (!v.count) return;
        // In the middle map flowers and mushrooms are too small to matter.
        if (ring.clutter && cascade > 0 && (s === 2 || s === 3)) return;
        const draw = (vao, shape, uInner, uOuter) => {
          this.depth.use(frame, { uGroup: ring.clutter ? 1 : 0, uInner, uOuter, uBlend: ring.clutter ? 0 : 45 });
          gl.bindVertexArray(vao);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, shape.vertices, v.count);
        };
        if (ring.clutter) draw(v.vao, kind.shape, 0, ring.outer);
        else if (!kind.alt) draw(v.vao, kind.shape, ring.inner, ring.outer);
        else if (cascade === 2) draw(v.altVao, kind.alt, 0, ring.outer);
        else {
          draw(v.vao, kind.shape, ring.inner, ring.split);
          draw(v.altVao, kind.alt, ring.split, ring.outer);
        }
      });
    }
    if (cascade < 2) this.drawSet(this.depth, frame, cam, {}, true);
    gl.bindVertexArray(null);
  }

  draw(frame, view, planes) {
    const { gl } = this;
    const cam = view.camera.pos;
    if (!this.visible) this.makeReady(frame, view);
    this.stats.trees = this.stats.grass = this.stats.clutter = 0;
    this.rings.forEach((ring, i) => {
      const views = this.gather(ring, this.visible[i], cam, planes, (k) => k.main);
      ring.kinds.forEach((kind, s) => {
        const v = views[s];
        if (!v.count) return;
        if (ring.grass) {
          this.grass.use(frame, { uOuter: ring.fine ? ring.outer : ring.outer * this.grassReach, uInner: ring.inner, uSoft: 0.7, uFine: ring.fine ? 1 : 0, uClear: 0 });
          this.stats.grass += v.count;
        } else if (ring.clutter) {
          this.nearTree.use(frame, CLEAR, { uOuter: ring.outer, uInner: 0, uSoft: 0.55, uGroup: 1, uBlend: 0, uPixelLit: 1 });
          this.stats.clutter += v.count;
        } else {
          const near = ring.detail === 'near';
          (near ? this.nearTree : this.tree).use(frame, CLEAR, { uOuter: ring.split || ring.outer, uInner: ring.inner, uSoft: 0.45, uGroup: 0, uBlend: 45, uPixelLit: near ? 1 : 0 });
          this.stats.trees += v.count;
        }
        gl.bindVertexArray(v.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, kind.shape.vertices, v.count);
        if (kind.alt) {
          this.nearTree.use({ uOuter: ring.outer, uInner: ring.split });
          gl.bindVertexArray(v.altVao);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, kind.alt.vertices, v.count);
        }
      });
    });
    this.drawSet(this.nearTree, frame, cam, { uClear: 0, uSoft: 0.35, uPixelLit: 1 }, false);
    gl.bindVertexArray(null);
  }
}
