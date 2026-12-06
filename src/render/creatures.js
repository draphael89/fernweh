// Draws view.creatures and view.wanderer. See docs/living-world.md for the record formats.
// Every species is a lofted mesh at two levels of detail, drawn instanced; joint angles come
// from creature-pose.js and the vertex shader plants grounded animals on the terrain.
import { program, stageProgram } from '../gl/gl.js';
import { boxVisible } from '../core/math.js';
import { SPECIES, SPECIES_NAMES } from '../life/species.js';
import { buildSpecies, QUADRUPEDS, BIRDS } from './creature-mesh.js';
import { PoseState, poseCreature, skeleton, STRIDE } from './creature-pose.js';
import { CREATURE_VS, CREATURE_FS, SWIMMER_FS, SHADOW_VS, SHADOW_FS } from './creature-shaders.js';
import { Wanderer } from './creature-wanderer.js';

const FAR = 2100;          // metres: beyond this nothing is drawn
const NEAR_PX = 70;        // on-screen length above which the detailed body is used
const SHADOW_FAR = 1200;
const CAST_REACH = [28, 80, 170];   // how far out creatures are drawn into each sun map
// Says only which is nearer: a whole number, where the difference would be a new one each time.
const nearer = (a, b) => (a.flat < b.flat ? -1 : a.flat > b.flat ? 1 : 0);

// Coats: temperate, frost, desert, autumn; each base, belly, dark, accent (linear albedo).
const PALETTES = {
  hare: [
    [[0.30, 0.22, 0.14], [0.72, 0.64, 0.52], [0.035, 0.03, 0.03], [0.02, 0.02, 0.02]],
    [[0.80, 0.81, 0.83], [0.86, 0.87, 0.88], [0.03, 0.03, 0.03], [0.02, 0.02, 0.02]],
    [[0.55, 0.42, 0.27], [0.80, 0.72, 0.58], [0.06, 0.05, 0.04], [0.02, 0.02, 0.02]],
    [[0.40, 0.21, 0.10], [0.72, 0.60, 0.46], [0.04, 0.03, 0.03], [0.02, 0.02, 0.02]],
  ],
  deer: [
    [[0.34, 0.15, 0.06], [0.80, 0.74, 0.64], [0.04, 0.03, 0.025], [0.46, 0.38, 0.28]],
    [[0.36, 0.31, 0.26], [0.80, 0.78, 0.74], [0.05, 0.04, 0.035], [0.52, 0.47, 0.40]],
    [[0.55, 0.38, 0.21], [0.85, 0.78, 0.64], [0.06, 0.05, 0.04], [0.60, 0.52, 0.40]],
    [[0.42, 0.17, 0.05], [0.78, 0.68, 0.56], [0.04, 0.03, 0.02], [0.45, 0.36, 0.26]],
  ],
  aurochs: [
    [[0.055, 0.04, 0.03], [0.62, 0.52, 0.38], [0.02, 0.018, 0.016], [0.78, 0.72, 0.60]],
    [[0.12, 0.10, 0.09], [0.66, 0.63, 0.58], [0.03, 0.03, 0.03], [0.80, 0.76, 0.68]],
    [[0.30, 0.17, 0.08], [0.70, 0.58, 0.40], [0.04, 0.03, 0.02], [0.82, 0.74, 0.58]],
    [[0.18, 0.07, 0.025], [0.62, 0.48, 0.32], [0.03, 0.02, 0.015], [0.78, 0.70, 0.56]],
  ],
  wolf: [
    [[0.24, 0.225, 0.20], [0.70, 0.67, 0.61], [0.07, 0.065, 0.06], [0.85, 0.55, 0.12]],
    [[0.82, 0.81, 0.78], [0.88, 0.88, 0.86], [0.20, 0.19, 0.18], [0.85, 0.65, 0.20]],
    [[0.52, 0.38, 0.22], [0.80, 0.70, 0.55], [0.10, 0.07, 0.05], [0.85, 0.55, 0.12]],
    [[0.42, 0.22, 0.10], [0.76, 0.64, 0.50], [0.06, 0.04, 0.03], [0.85, 0.55, 0.12]],
  ],
  bear: [
    [[0.085, 0.048, 0.027], [0.26, 0.16, 0.09], [0.025, 0.02, 0.018], [0.4, 0.3, 0.2]],
    [[0.80, 0.77, 0.68], [0.84, 0.81, 0.72], [0.03, 0.03, 0.03], [0.4, 0.3, 0.2]],
    [[0.44, 0.29, 0.14], [0.58, 0.42, 0.24], [0.04, 0.03, 0.02], [0.4, 0.3, 0.2]],
    [[0.32, 0.14, 0.05], [0.48, 0.28, 0.14], [0.03, 0.02, 0.015], [0.4, 0.3, 0.2]],
  ],
  eagle: [
    [[0.14, 0.085, 0.045], [0.24, 0.15, 0.08], [0.035, 0.028, 0.022], [0.62, 0.40, 0.12]],
    [[0.14, 0.085, 0.045], [0.24, 0.15, 0.08], [0.035, 0.028, 0.022], [0.62, 0.40, 0.12]],
    [[0.22, 0.14, 0.07], [0.34, 0.22, 0.11], [0.05, 0.04, 0.03], [0.66, 0.46, 0.16]],
    [[0.14, 0.085, 0.045], [0.24, 0.15, 0.08], [0.035, 0.028, 0.022], [0.62, 0.40, 0.12]],
  ],
  raven: Array(4).fill([[0.018, 0.018, 0.022], [0.025, 0.025, 0.03], [0.01, 0.01, 0.012], [0.02, 0.02, 0.025]]),
  flamingo: Array(4).fill([[0.95, 0.28, 0.30], [0.97, 0.50, 0.46], [0.02, 0.018, 0.02], [0.92, 0.82, 0.74]]),
  fish: Array(4).fill([[0.10, 0.17, 0.17], [0.80, 0.82, 0.84], [0.04, 0.06, 0.07], [0.55, 0.25, 0.18]]),
  dolphin: Array(4).fill([[0.25, 0.28, 0.31], [0.78, 0.78, 0.78], [0.10, 0.11, 0.13], [0.3, 0.3, 0.3]]),
  serpent: Array(4).fill([[0.022, 0.04, 0.055], [0.50, 0.47, 0.40], [0.006, 0.01, 0.014], [0.05, 0.12, 0.14]]),
};
const GLOW = {
  wolf: [1.0, 0.62, 0.15], serpent: [0.25, 0.95, 0.85], bear: [0.6, 0.5, 0.2], deer: [0.5, 0.6, 0.4], aurochs: [0.4, 0.5, 0.3],
};
const SHEEN = { raven: 0.6, serpent: 0.9, dolphin: 0.15, fish: 0.5 };

function skeletonUniform(sp) {
  const u = new Float32Array(32);
  const S = SPECIES[sp];
  if (QUADRUPEDS[sp]) {
    const sk = skeleton(sp);
    u.set([...sk.hipF, sk.upperF, ...sk.hipH, sk.upperH, ...sk.neckBase, sk.cy, ...sk.joint, sk.halfLen, ...sk.tailBase, sk.cz,
      ...sk.ear, sk.lowerF, sk.lowerH, 0, S.length, sk.halfW, 0, 0, 0, 0]);
  } else if (BIRDS[sp]) {
    const P = BIRDS[sp];
    const by = P.standY, L = P.len * 0.5;
    const half = P.span / 2 - P.body * 0.5;
    const base = [0, by + P.body * 0.4, L * 0.38];
    const joint = sp === 'flamingo' ? [0, base[1] + 0.5, base[2] + 0.05] : [0, base[1] + P.neck * 0.6, base[2] + P.neck * 0.8];
    u.set([P.body * 0.3, by, 0, by * 0.48, P.body * 0.3, by, 0, by * 0.48, ...base, by, ...joint, L, 0, by, -L * 0.5, 0,
      0, 0, 0, by * 0.52, by * 0.52, 1, S.length, sp === 'flamingo' ? 1 : 0, P.body * 0.5, by + P.body * 0.3, 0, half * 0.66]);
  } else {
    u.set([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, sp === 'fish' ? 2 : sp === 'dolphin' ? 3 : 4, S.length, 0, 0, 0, 0, 0]);
  }
  return u;
}

// One body: static vertex data plus an instance buffer, in one vertex array.
function makeBody(gl, data, capacity) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const statics = [[0, data.pos, 3], [1, data.nor, 3], [2, data.mat, 4], [3, data.bone, 4]];
  for (const [loc, arr, size] of statics) {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  }
  if (data.indices) {
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
  }
  const inst = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, inst);
  gl.bufferData(gl.ARRAY_BUFFER, capacity * STRIDE * 4, gl.DYNAMIC_DRAW);
  for (let i = 0; i < 8; i++) {
    gl.enableVertexAttribArray(4 + i);
    gl.vertexAttribPointer(4 + i, 4, gl.FLOAT, false, STRIDE * 4, i * 16);
    gl.vertexAttribDivisor(4 + i, 1);
  }
  gl.bindVertexArray(null);
  return { vao, inst, indexed: !!data.indices, count: data.indices?.length ?? data.pos.length / 3,
    capacity, data: new Float32Array(capacity * STRIDE), n: 0 };
}

function drawInstances(gl, body, n) {
  gl.bindVertexArray(body.vao);
  if (body.indexed) gl.drawElementsInstanced(gl.TRIANGLES, body.count, gl.UNSIGNED_SHORT, 0, n);
  else gl.drawArraysInstanced(gl.TRIANGLES, 0, body.count, n);
}

export class CreatureView {
  constructor(gl) {
    this.gl = gl;
    this.program = program(gl, 'creature', CREATURE_VS, CREATURE_FS);
    this.shadowProgram = program(gl, 'creature-shadow', SHADOW_VS, SHADOW_FS);
    this.depth = program(gl, 'creature-depth', CREATURE_VS, 'void main() {}');
    this.species = {};
    for (const sp of SPECIES_NAMES) {
      const cap = sp === 'fish' ? 1024 : 512;
      const pal = new Float32Array(48);
      PALETTES[sp].forEach((coat, i) => coat.forEach((c, j) => pal.set(c, (i * 4 + j) * 3)));
      const meshes = [buildSpecies(sp, 0), buildSpecies(sp, 1)];
      this.species[sp] = {
        lods: meshes.map((m) => makeBody(gl, m, cap)),
        cast: meshes.map((m) => makeBody(gl, m, 160)),
        uniforms: { uSk: skeletonUniform(sp), uPal: pal, uGlowCol: GLOW[sp] || [0.5, 0.5, 0.4], uSheen: SHEEN[sp] || 0 },
        grounded: SPECIES[sp].realm === 'land' || SPECIES[sp].realm === 'wade',
      };
    }
    this.state = new PoseState();
    this.lastTime = null;
    // Shadow drapes: a grid per creature.
    const N = 6;
    const grid = [];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const q = (a, b) => grid.push((a / N) * 2 - 1, (b / N) * 2 - 1);
        q(i, j); q(i + 1, j); q(i, j + 1); q(i, j + 1); q(i + 1, j); q(i + 1, j + 1);
      }
    }
    this.shadowCount = grid.length / 2;
    this.shadowCap = 2048;
    this.shadowData = new Float32Array(this.shadowCap * 8);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const gb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, gb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(grid), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.shadowInst = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shadowInst);
    gl.bufferData(gl.ARRAY_BUFFER, this.shadowData.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 2; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, 32, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
    this.shadowVao = vao;
    this.wanderer = new Wanderer(gl);
    // Keep count of the figure's mesh as it is built, so the sun can draw it again.
    const build = this.wanderer.build.bind(this.wanderer);
    this.wanderer.build = (a, B) => {
      const n = build(a, B);
      this.walker = { n: Math.min(n, this.wanderer.capacity), sing: a.sing };
      return n;
    };
    this.stats = { drawn: 0, near: 0, shadows: 0 };
  }

  // Once a frame, before anything is drawn: pose whatever will be seen, and whatever is near
  // enough to throw a shadow into view, each of them once.
  makeReady(frame, view, planes) {
    const { gl } = this;
    const cam = view.camera;
    const time = view.time ?? 0;
    const dt = this.lastTime === null ? 0 : Math.max(0, Math.min(time - this.lastTime, 0.25));
    this.lastTime = time;
    const list = view.creatures || [];
    const pix = frame.uPixelAngle || 0.001;
    for (const sp in this.species) {
      for (const b of this.species[sp].lods) b.n = 0;
      for (const b of this.species[sp].cast) {
        b.n = 0;
        b.upTo ||= [0, 0, 0];
        b.upTo[0] = b.upTo[1] = b.upTo[2] = 0;
      }
    }
    let ns = 0;
    const sd = this.shadowData;
    let near = 0;
    // The list of casters and its records are kept from frame to frame. A caster already posed for
    // the eye is copied `from` there, starting at `o`.
    const casters = this.casters ||= [], pool = this.casterPool ||= [];
    let cast = 0;
    const caster = (c, st, flat, entry, from, o) => {
      const k = pool[cast] ||= {};
      k.c = c; k.st = st; k.flat = flat; k.entry = entry; k.from = from; k.o = o;
      casters[cast++] = k;
    };
    for (const c of list) {
      const S = SPECIES[c.sp];
      const entry = this.species[c.sp];
      if (!S || !entry || (view.submerged && S.realm !== 'water')) continue;
      const dx = c.x - cam.pos[0], dz = c.z - cam.pos[2];
      const d2 = dx * dx + dz * dz;
      if (d2 > FAR * FAR) continue;
      const size = c.size ?? 1;
      const r = Math.max(S.length, S.span || 0, S.height) * size * 0.75 + 2;
      const y = (c.y ?? 0) - cam.pos[1];
      const grounded = S.realm !== 'water' && (entry.grounded || c.grounded);
      const flat = Math.sqrt(d2);
      const casts = !c.shadowless && flat < CAST_REACH[2] && S.realm !== 'water' && (grounded || Math.abs(y) < 90);
      const seen = boxVisible(planes, dx - r, grounded ? -4000 : y - r, dz - r, dx + r, grounded ? y + 400 + r : y + r + (c.sp === 'serpent' ? 14 : 0), dz + r);
      if (!seen && !casts) continue;
      const dist = Math.sqrt(d2 + y * y);
      const px = (S.length * size) / (Math.max(dist, 0.5) * pix);
      if (view.submerged && px < 0.65) continue;
      const st = this.state.get(c, time);
      if (!seen) { caster(c, st, flat, entry, null, 0); continue; }
      const lod = px > NEAR_PX ? 0 : 1;
      if (lod === 0) near++;
      const body = entry.lods[lod];
      if (body.n >= body.capacity) continue;
      poseCreature(c, st, dt, time, body.data, body.n * STRIDE);
      const o = body.n * STRIDE;
      body.n++;
      if (casts) caster(c, st, flat, entry, body.data, o);
      // Contact patches for those on the ground, and shadows draped beneath low fliers.
      if (!c.shadowless && ns < this.shadowCap && dist < SHADOW_FAR && S.realm !== 'water') {
        const onGround = body.data[o + 28] > 0.5;
        const sk = QUADRUPEDS[c.sp] ? skeleton(c.sp) : null;
        const len = S.length * size * (sk ? 0.85 : 0.6);
        const wid = sk ? sk.halfW * 2.6 * size : (S.span || S.length) * size * (onGround ? 0.3 : 0.8);
        const tall = (sk ? sk.cy + sk.halfH * 0.6 : S.height) * size;
        let strength = 1;
        if (c.anim === 'dead') strength = 0.8;
        const at = ns * 8;
        sd[at] = c.x; sd[at + 1] = c.z; sd[at + 2] = c.heading; sd[at + 3] = len;
        sd[at + 4] = wid; sd[at + 5] = onGround ? tall : S.height * size * 0.6; sd[at + 6] = strength; sd[at + 7] = onGround ? 1e5 : c.y ?? 0;
        ns++;
      }
    }
    const w = view.wanderer;
    if (!view.submerged && w && ns < this.shadowCap && (w.appear ?? 1) > 0.05 && w.anim !== 'swim') {
      sd.set([w.x, w.z, w.heading, 0.55, 0.55, 1.7, 0.9 * (w.appear ?? 1), w.y], ns * 8);
      ns++;
    }
    // Casters in order of distance, so each shadow map draws only the first so many.
    casters.length = cast;
    casters.sort(nearer);
    for (const k of casters) {
      const body = k.entry.cast[k.flat < 26 ? 0 : 1];
      if (body.n >= body.capacity) continue;
      if (k.from) for (let i = 0, to = body.n * STRIDE; i < STRIDE; i++) body.data[to + i] = k.from[k.o + i];
      else poseCreature(k.c, k.st, dt, time, body.data, body.n * STRIDE);
      body.n++;
      for (let m = 0; m < 3; m++) if (k.flat < CAST_REACH[m]) body.upTo[m] = body.n;
    }
    const send = (body) => {
      if (!body.n) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, body.inst);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, body.data, 0, body.n * STRIDE);
    };
    for (const sp in this.species) {
      this.species[sp].lods.forEach(send);
      this.species[sp].cast.forEach(send);
    }
    this.state.sweep();
    this.stats.near = near;
    this.stats.shadows = ns;
    this.drapes = ns;
    this.frameTime = [dt, time];
  }

  // Bodies seen from the sun: the creatures, and the walker as it was last drawn.
  drawShadow(frame, view, planes, cascade) {
    const { gl } = this;
    for (const sp in this.species) {
      const entry = this.species[sp];
      for (const body of entry.cast) {
        const n = body.upTo?.[cascade];
        if (!n) continue;
        this.depth.use(frame, entry.uniforms, { uLodMin: 0 });
        drawInstances(gl, body, n);
      }
    }
    const w = view.wanderer;
    if (w && this.walker && cascade < 2 && view.camera.mode !== 'eyes' && (w.appear ?? 1) > 0.3) {
      const cam = view.camera.pos;
      const fwd = [Math.sin(w.heading), 0, -Math.cos(w.heading)], right = [Math.cos(w.heading), 0, Math.sin(w.heading)];
      this.wanderer.program.use(frame, {
        uOffset: [w.x - cam[0], w.y - cam[1], w.z - cam[2]],
        uBasis: [...right, 0, 1, 0, ...fwd],
        uAppear: w.appear ?? 1, uSing: this.walker.sing,
      });
      gl.bindVertexArray(this.wanderer.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.walker.n);
    }
    gl.bindVertexArray(null);
  }

  draw(frame, view, planes) {
    const { gl } = this;
    const cam = view.camera;
    if (!this.frameTime) this.makeReady(frame, view, planes);
    const [dt, time] = this.frameTime;
    const ns = this.drapes;

    // Contact shadows first, multiplied into the colour target only.
    if (ns > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.shadowInst);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.shadowData, 0, ns * 8);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ZERO, gl.SRC_COLOR, gl.ZERO, gl.ONE);
      gl.depthMask(false);
      gl.depthFunc(gl.LEQUAL);
      this.shadowProgram.use(frame, { uLodMin: 6 });
      gl.bindVertexArray(this.shadowVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, this.shadowCount, ns);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.depthFunc(gl.LESS);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    }

    this.drawBodies(frame, this.program, { uLodMin: 6, uFarSight: view.farSight || 0 });
    if (view.wanderer && cam.mode !== 'eyes') this.wanderer.draw(frame, view, dt, time);
  }

  prepareUnderwater() {
    return this.waterShader ??= stageProgram(this.gl, 'submerged-wildlife', '#define SUBMERGED\n' + CREATURE_VS, SWIMMER_FS);
  }

  drawUnderwater(frame, view, planes, water) {
    this.waterProgram ??= this.prepareUnderwater()();
    this.makeReady(frame, view, planes);
    this.drawBodies(frame, this.waterProgram, { ...water, uLodMin: 0 });
  }

  drawBodies(frame, material, uniforms) {
    const { gl } = this;
    let drawn = 0;
    for (const sp in this.species) {
      const entry = this.species[sp];
      let used = false;
      for (const body of entry.lods) {
        if (!body.n) continue;
        if (!used) {
          material.use(frame, entry.uniforms, uniforms);
          used = true;
        }
        drawInstances(gl, body, body.n);
        drawn += body.n;
      }
    }
    gl.bindVertexArray(null);
    this.stats.drawn = drawn;
  }
}
