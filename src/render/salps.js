import { createRng, hashInts } from '../core/rng.js';
import { boxVisible } from '../core/math.js';
import { mesh, program } from '../gl/gl.js';
import { SALP_VS, SALP_FS } from '../shaders/salps.js';

const SECTOR = 220;
const RANGE = 83;
const QUIET_ECHO = { uEcho: new Float32Array([0, 0, 0, -1]), uEchoStrength: 1 };

// A sector has at most one colony, at one depth. Swimming higher or lower in
// the same sector does not populate the entire water column with copies.
export function salpColony(seed, col, row) {
  const rng = createRng(hashInts(seed, col, row, 0x5a1f));
  if (rng() > 0.24) return null;
  const x = (col + rng.range(0.19, 0.81)) * SECTOR;
  const z = (row + rng.range(0.19, 0.81)) * SECTOR;
  if (Math.hypot(x, z) < 300) return null;
  const y = -rng.range(52, 320), size = rng.range(0.82, 1.28);
  const heading = rng.range(0, 2 * Math.PI), dip = rng.range(-0.52, 0.52);
  const phase = rng.range(0, 2 * Math.PI), ranks = 22 + rng.int(17);
  const reach = ranks * 0.28 * size + 3;
  return { origin: [x, y, z, size], shape: [heading, dip, phase, ranks], reach };
}

export class SalpChains {
  constructor(gl, seed, land) {
    this.gl = gl;
    this.seed = seed;
    this.land = land;
    this.neighbors = [];
    this.visible = [];
  }

  update(frame, planes) {
    const [x, y, z] = frame.uCamPos;
    this.visible.length = 0;
    if (y > -52 + RANGE || y < -320 - RANGE) return;
    const col = Math.floor(x / SECTOR), row = Math.floor(z / SECTOR);
    if (col !== this.col || row !== this.row) {
      this.col = col;
      this.row = row;
      this.neighbors.length = 0;
      for (let j = row - 1; j <= row + 1; j++) {
        for (let i = col - 1; i <= col + 1; i++) {
          const chain = salpColony(this.seed, i, j);
          if (chain) this.neighbors.push(chain);
        }
      }
    }
    for (const chain of this.neighbors) {
      const [cx, cy, cz] = chain.origin, r = chain.reach;
      const dx = cx - x, dy = cy - y, dz = cz - z;
      if (dx * dx + dy * dy + dz * dz > (RANGE + r) ** 2) continue;
      if (!boxVisible(planes, dx - r, dy - r, dz - r, dx + r, dy + r, dz + r)) continue;
      // Check the centre and both ends against the local bathymetry. The generous
      // clearance keeps this a midwater animal while its ribbon rolls and sways.
      const ex = r * Math.sin(chain.shape[0]), ez = r * Math.cos(chain.shape[0]);
      const floor = Math.max(
        this.land.heightAt(cx, cz),
        this.land.heightAt(cx + ex, cz + ez),
        this.land.heightAt(cx - ex, cz - ez)
      );
      if (cy - 35 < floor) continue;
      this.visible.push(chain);
    }
  }

  draw(frame, water, echo = QUIET_ECHO) {
    if (!this.visible.length) return;
    if (!this.model) {
      const corners = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
      this.model = mesh(this.gl, [{ loc: 0, size: 2, data: corners }], new Uint32Array([0, 1, 2, 2, 1, 3]));
      this.paint = program(this.gl, 'salp-colonies', SALP_VS, SALP_FS);
    }
    for (const chain of this.visible) {
      this.paint.use(frame, echo || QUIET_ECHO, {
        uColony: chain.origin,
        uChain: chain.shape,
        uDist: water.dist,
        uWaterImage: water.tex,
      });
      this.model.draw(2 * chain.shape[3]);
    }
  }
}
