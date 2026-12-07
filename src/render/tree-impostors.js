// Boot-time GPU baker and instanced renderer for 8x8 upper-hemisphere octahedral tree impostors.
import { program, texture, target, bindTarget, destroyTarget, destroyTexture, fullscreen, setCull } from '../gl/gl.js';
import { V } from '../core/math.js';
import { SPECIES, FLOATS } from './plant-meshes.js';
import { IMP_GRID, IMP_CELL, IMP_ATLAS, IMP_BAKE_VS, IMP_BAKE_FS, IMP_DILATE_FS, IMP_MIP_FS, IMPOSTOR_VS, IMPOSTOR_FS } from '../shaders/impostors.js';

const MAX_MIP = 5; // 1024 -> 512 -> 256 -> 128 -> 64 -> 32 (4x4 texels per cell)

function octHemiToDir(u, v) {
  const ex = u * 2 - 1, ey = v * 2 - 1;
  const tx = (ex + ey) * 0.5, tz = (ex - ey) * 0.5;
  const y = Math.max(1 - Math.abs(tx) - Math.abs(tz), 0);
  return V.norm([tx, y, tz]);
}

function speciesBounds(flat) {
  let minX = 1e9, minY = 1e9, minZ = 1e9;
  let maxX = -1e9, maxY = -1e9, maxZ = -1e9;
  for (let i = 0; i < flat.length; i += FLOATS) {
    const x = flat[i], y = flat[i + 1], z = flat[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
  let r2 = 0;
  for (let i = 0; i < flat.length; i += FLOATS) {
    const dx = flat[i] - cx, dy = flat[i + 1] - cy, dz = flat[i + 2] - cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > r2) r2 = d2;
  }
  return [cx, cy, cz, Math.sqrt(r2) * 1.05];
}

export class TreeImpostors {
  constructor(gl, cloudDetail) {
    this.gl = gl;
    this.count = SPECIES.length;
    this.bounds = new Array(this.count);
    this.program = program(gl, 'tree-impostor', IMPOSTOR_VS, IMPOSTOR_FS);

    // Quad geometry (4 verts, 2 tris) shared by all impostor species VAOs.
    this.quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.quadIdx = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quadIdx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 2, 1, 3]), gl.STATIC_DRAW);

    // 1024x1024x7 mipmapped arrays (capped at MAX_MIP so cells never bleed).
    this.albedo = texture(gl, { w: IMP_ATLAS, h: IMP_ATLAS, d: this.count, array: true, format: 'rgba8', mips: true });
    this.normal = texture(gl, { w: IMP_ATLAS, h: IMP_ATLAS, d: this.count, array: true, format: 'rgba8', mips: true });
    for (const tex of [this.albedo, this.normal]) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex.tex);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAX_LEVEL, MAX_MIP);
    }

    this.bakeAll(cloudDetail);
  }

  bakeAll(cloudDetail) {
    const { gl } = this;
    const bakeProg = program(gl, 'imp-bake', IMP_BAKE_VS, IMP_BAKE_FS);
    const dilateProg = program(gl, 'imp-dilate', null, IMP_DILATE_FS);
    const mipProg = program(gl, 'imp-mip', null, IMP_MIP_FS);

    // Temporary ping-pong 2D targets for baking + dilation + mip chain per species.
    const aA = texture(gl, { w: IMP_ATLAS, h: IMP_ATLAS, format: 'rgba8', filter: 'nearest' });
    const nA = texture(gl, { w: IMP_ATLAS, h: IMP_ATLAS, format: 'rgba8', filter: 'nearest' });
    const aB = texture(gl, { w: IMP_ATLAS, h: IMP_ATLAS, format: 'rgba8', filter: 'nearest' });
    const nB = texture(gl, { w: IMP_ATLAS, h: IMP_ATLAS, format: 'rgba8', filter: 'nearest' });
    const tA = target(gl, [aA, nA], { depth: true });
    const tB = target(gl, [aB, nB]);

    // Pre-create mip downsample targets (512 down to 32).
    const mips = [];
    for (let m = 1; m <= MAX_MIP; m++) {
      const s = IMP_ATLAS >> m;
      const ma = texture(gl, { w: s, h: s, format: 'rgba8', filter: 'nearest' });
      const mn = texture(gl, { w: s, h: s, format: 'rgba8', filter: 'nearest' });
      mips.push({ s, ma, mn, tgt: target(gl, [ma, mn]) });
    }

    const copyToLayer = (srcTarget, level, layer, s) => {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, srcTarget.fb);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.albedo.tex);
      gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, layer, 0, 0, s, s);
      gl.readBuffer(gl.COLOR_ATTACHMENT1);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.normal.tex);
      gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, layer, 0, 0, s, s);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
    };

    const prevCull = gl._state?.cull ?? false;
    setCull(gl, false);
    gl.disable(gl.BLEND);

    for (let s = 0; s < this.count; s++) {
      const flat = new Float32Array(SPECIES[s].near());
      const bounds = speciesBounds(flat);
      this.bounds[s] = bounds;

      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, flat, gl.STATIC_DRAW);
      [[0, 3, 0], [1, 3, 3], [2, 2, 6], [3, 2, 8]].forEach(([loc, size, at]) => {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, FLOATS * 4, at * 4);
      });
      const vertCount = flat.length / FLOATS;

      // Clear atlas target A (alpha = 0, neutral upward normal).
      bindTarget(gl, tA);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.depthFunc(gl.LESS);
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      gl.clearBufferfv(gl.COLOR, 1, [0.5, 1, 0.5, 0.5]);
      gl.clearBufferfv(gl.DEPTH, 0, [1]);

      // Render 8x8 upper-hemisphere octahedral views.
      for (let iz = 0; iz < IMP_GRID; iz++) {
        for (let ix = 0; ix < IMP_GRID; ix++) {
          const vd = octHemiToDir(ix / (IMP_GRID - 1), iz / (IMP_GRID - 1));
          const ref = Math.abs(vd[1]) < 0.995 ? [0, 1, 0] : [0, 0, 1];
          const right = V.norm(V.cross(ref, vd));
          const up = V.cross(vd, right);
          gl.viewport(ix * IMP_CELL, iz * IMP_CELL, IMP_CELL, IMP_CELL);
          bakeProg.use({ uBounds: bounds, uViewDir: vd, uRight: right, uUp: up, uCloudDetail: cloudDetail, uSpecies: s });
          gl.bindVertexArray(vao);
          gl.drawArrays(gl.TRIANGLES, 0, vertCount);
        }
      }

      gl.deleteVertexArray(vao);
      gl.deleteBuffer(buf);

      // 2-pass silhouette edge dilation so bilinear taps never bleed black background.
      gl.disable(gl.DEPTH_TEST);
      bindTarget(gl, tB);
      dilateProg.use({ uAlbedo: aA, uNormal: nA, uCell: IMP_CELL });
      fullscreen(gl);
      bindTarget(gl, tA);
      dilateProg.use({ uAlbedo: aB, uNormal: nB, uCell: IMP_CELL });
      fullscreen(gl);

      // Copy mip 0 into texture array layer s.
      copyToLayer(tA, 0, s, IMP_ATLAS);

      // Coverage-preserving mip chain (levels 1..MAX_MIP).
      let prevA = aA, prevN = nA;
      for (let m = 0; m < mips.length; m++) {
        const cur = mips[m];
        bindTarget(gl, cur.tgt);
        mipProg.use({ uAlbedo: prevA, uNormal: prevN });
        fullscreen(gl);
        copyToLayer(cur.tgt, m + 1, s, cur.s);
        prevA = cur.ma;
        prevN = cur.mn;
      }
    }

    // Clean up temporary bake resources.
    bindTarget(gl, null);
    for (const m of mips) {
      destroyTarget(gl, m.tgt);
      destroyTexture(gl, m.ma);
      destroyTexture(gl, m.mn);
    }
    destroyTarget(gl, tA);
    destroyTarget(gl, tB);
    destroyTexture(gl, aA);
    destroyTexture(gl, nA);
    destroyTexture(gl, aB);
    destroyTexture(gl, nB);
    bakeProg.destroy();
    dilateProg.destroy();
    mipProg.destroy();
    setCull(gl, prevCull);
  }

  // Create a lightweight VAO pairing the shared 4-vertex quad with an instance buffer of 12-float tree records.
  createVao(instanceBuffer, stride) {
    const { gl } = this;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quadIdx);
    gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer);
    for (let i = 0; i < stride / 4; i++) {
      gl.enableVertexAttribArray(3 + i);
      gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, stride * 4, i * 16);
      gl.vertexAttribDivisor(3 + i, 1);
    }
    gl.bindVertexArray(null);
    return vao;
  }

  drawSpecies(frame, species, vao, count, params, firstInBatch) {
    const { gl } = this;
    const mine = {
      uSpecies: species,
      uBounds: this.bounds[species],
      ...params,
    };
    if (firstInBatch) {
      this.program.use(frame, { uImpAlbedo: this.albedo, uImpNormal: this.normal }, mine);
    } else {
      this.program.use(mine);
    }
    gl.bindVertexArray(vao);
    gl.drawElementsInstanced(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0, count);
  }
}
