// Wildfire on a grid: it creeps through grass and forest, runs with the wind, dies in rain,
// and leaves black ground behind. Pure data; the ground shaders read the bytes.
export const FIRE_SIZE = 192;
export const FIRE_CELL = 8;
const DI = [1, -1, 0, 0, 1, 1, -1, -1];
const DJ = [0, 0, 1, -1, 1, -1, 1, -1];
const D_INV = [1, 1, 1, 1, Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2];

export class Fire {
  constructor(rng, land) {
    Object.assign(this, { rng, land });
    this.state = new Uint8Array(FIRE_SIZE * FIRE_SIZE);      // 0 green, 1 burning, 2 burnt
    this.left = new Float32Array(FIRE_SIZE * FIRE_SIZE);     // seconds of burning remaining
    this.cause = new Int32Array(FIRE_SIZE * FIRE_SIZE);      // the event that lit it
    this.bytes = new Uint8Array(FIRE_SIZE * FIRE_SIZE * 4);  // r burnt, g burning
    this.origin = null;
    this.burning = [];
    this.bMinI = FIRE_SIZE;
    this.bMaxI = -1;
    this.bMinJ = FIRE_SIZE;
    this.bMaxJ = -1;
    this.clock = 0;
    this.version = 0;
    this.scars = new Set();     // every burnt cell of the world, "i,j", kept for good
  }

  get map() {
    return this.origin ? [this.origin[0], this.origin[1], 1 / (FIRE_SIZE * FIRE_CELL), 0] : [0, 0, 0, 0];
  }

  recentre(x, z) {
    this.origin = [Math.round(x / FIRE_CELL - FIRE_SIZE / 2) * FIRE_CELL, Math.round(z / FIRE_CELL - FIRE_SIZE / 2) * FIRE_CELL];
    this.state.fill(0);
    this.bytes.fill(0);
    this.burning.length = 0;
    this.bMinI = FIRE_SIZE;
    this.bMaxI = -1;
    this.bMinJ = FIRE_SIZE;
    this.bMaxJ = -1;
    // Old burns that fall inside the new window come back black.
    for (const key of this.scars) {
      const [i, j] = key.split(',').map(Number);
      const k = this.index((i + 0.5) * FIRE_CELL, (j + 0.5) * FIRE_CELL);
      if (k >= 0) {
        this.state[k] = 2;
        this.bytes[k * 4] = 255;
      }
    }
    this.version++;
  }

  // With nothing alight, the map goes where the traveller is, if there is old black ground there.
  follow(x, z) {
    if (this.burning.length || !this.scars.size) return;
    if (this.origin && Math.hypot(x - this.origin[0] - 768, z - this.origin[1] - 768) < 380) return;
    for (const key of this.scars) {
      const [i, j] = key.split(',').map(Number);
      if (Math.abs(i * FIRE_CELL - x) < 700 && Math.abs(j * FIRE_CELL - z) < 700) return this.recentre(x, z);
    }
  }

  remember(k) {
    const [x, z] = this.cellCentre(k);
    this.scars.add(`${Math.floor(x / FIRE_CELL)},${Math.floor(z / FIRE_CELL)}`);
    if (this.scars.size > 6000) this.scars.delete(this.scars.values().next().value);
  }

  index(x, z) {
    if (!this.origin) return -1;
    const i = Math.floor((x - this.origin[0]) / FIRE_CELL), j = Math.floor((z - this.origin[1]) / FIRE_CELL);
    return i < 1 || j < 1 || i >= FIRE_SIZE - 1 || j >= FIRE_SIZE - 1 ? -1 : j * FIRE_SIZE + i;
  }

  cellCentre(k) {
    return [this.origin[0] + ((k % FIRE_SIZE) + 0.5) * FIRE_CELL, this.origin[1] + (Math.floor(k / FIRE_SIZE) + 0.5) * FIRE_CELL];
  }

  fuel(x, z) {
    const h = this.land.height(x, z);
    if (h < 1.5) return 0;
    return Math.min(1, this.land.grass(x, z) * 0.85 + this.land.forest(x, z) * 0.9);
  }

  // Lights the ground at a point, if there is anything to burn. Returns whether it caught.
  ignite(x, z, ev, radius = 1) {
    // A new blaze somewhere far off takes over the map once the old one is out.
    const far = this.origin && Math.hypot(x - this.origin[0] - 768, z - this.origin[1] - 768) > 560;
    if (!this.origin || (far && !this.burning.length)) this.recentre(x, z);
    let lit = false;
    for (let dj = -radius; dj <= radius; dj++) {
      for (let di = -radius; di <= radius; di++) {
        const k = this.index(x + di * FIRE_CELL, z + dj * FIRE_CELL);
        if (k < 0 || this.state[k]) continue;
        const f = this.fuel(...this.cellCentre(k));
        if (f < 0.16 || this.rng() > f + 0.15) continue;
        this.light(k, ev, f);
        lit = true;
      }
    }
    return lit;
  }

  light(k, ev, fuel) {
    this.state[k] = 1;
    this.remember(k);
    this.left[k] = 9 + fuel * 18 + this.rng() * 6;
    this.cause[k] = ev;
    this.burning.push(k);
    const ci = k % FIRE_SIZE, cj = (k - ci) / FIRE_SIZE;
    if (ci < this.bMinI) this.bMinI = ci;
    if (ci > this.bMaxI) this.bMaxI = ci;
    if (cj < this.bMinJ) this.bMinJ = cj;
    if (cj > this.bMaxJ) this.bMaxJ = cj;
    this.bytes[k * 4 + 1] = 255;
    this.version++;
  }

  update(dt, { wind = [0.83, 0.56], rain = 0, gust = 0 } = {}) {
    this.clock += dt;
    if (this.clock < 0.45 || !this.burning.length) return;
    const t = this.clock;
    this.clock = 0;
    const next = [];
    const front = this.burning;
    this.burning = next;
    const ox = this.origin[0], oz = this.origin[1];
    const wx = wind[0], wz = wind[1];
    const spreadScale = t * 0.05 * (1 - rain);
    const gustPush = 1.4 + gust * 1.6;
    for (let fIdx = 0; fIdx < front.length; fIdx++) {
      const k = front[fIdx];
      this.left[k] -= t * (1 + rain * 5);
      if (this.left[k] <= 0) {
        this.state[k] = 2;
        this.bytes[k * 4] = 255;
        this.bytes[k * 4 + 1] = 0;
        this.version++;
        continue;
      }
      next.push(k);
      const glow = Math.min(255, 90 + this.left[k] * 14);
      this.bytes[k * 4 + 1] = glow;
      this.bytes[k * 4] = Math.max(this.bytes[k * 4], 150);
      if (rain > 0.55) continue;
      for (let n = 0; n < 8; n++) {
        const di = DI[n], dj = DJ[n];
        const m = k + dj * FIRE_SIZE + di;
        const i = m % FIRE_SIZE, j = (m - i) / FIRE_SIZE;
        if (i < 1 || j < 1 || i >= FIRE_SIZE - 1 || j >= FIRE_SIZE - 1 || this.state[m]) continue;
        const along = (di * wx + dj * wz) * D_INV[n];
        const push = 0.35 + Math.max(0, along) * gustPush;
        const f = this.fuel(ox + (i + 0.5) * FIRE_CELL, oz + (j + 0.5) * FIRE_CELL);
        if (f > 0.12 && this.rng() < spreadScale * push * f) this.light(m, this.cause[k], f);
      }
    }
    // A blaze never runs forever.
    if (this.burning.length > 520) this.burning.splice(0, this.burning.length - 520).forEach((k) => { this.state[k] = 2; this.bytes[k * 4 + 1] = 0; this.bytes[k * 4] = 255; });
    let minI = FIRE_SIZE, maxI = -1, minJ = FIRE_SIZE, maxJ = -1;
    const b = this.burning;
    for (let idx = 0; idx < b.length; idx++) {
      const k = b[idx], ci = k % FIRE_SIZE, cj = (k - ci) / FIRE_SIZE;
      if (ci < minI) minI = ci;
      if (ci > maxI) maxI = ci;
      if (cj < minJ) minJ = cj;
      if (cj > maxJ) maxJ = cj;
    }
    this.bMinI = minI; this.bMaxI = maxI; this.bMinJ = minJ; this.bMaxJ = maxJ;
    this.version++;
  }

  // The nearest burning cell within r of a point.
  near(x, z, r) {
    const bLen = this.burning.length;
    if (!bLen || !this.origin) return null;
    const ox = this.origin[0], oz = this.origin[1];
    let i0 = Math.ceil((x - r - ox) / FIRE_CELL - 0.5);
    let i1 = Math.floor((x + r - ox) / FIRE_CELL - 0.5);
    if (i0 < this.bMinI) i0 = this.bMinI;
    if (i1 > this.bMaxI) i1 = this.bMaxI;
    if (i0 > i1) return null;
    let j0 = Math.ceil((z - r - oz) / FIRE_CELL - 0.5);
    let j1 = Math.floor((z + r - oz) / FIRE_CELL - 0.5);
    if (j0 < this.bMinJ) j0 = this.bMinJ;
    if (j1 > this.bMaxJ) j1 = this.bMaxJ;
    if (j0 > j1) return null;

    let bestK = -1, bestX = 0, bestZ = 0, bd = r * r;
    const area = (i1 - i0 + 1) * (j1 - j0 + 1);
    if (area <= bLen * 2) {
      const state = this.state;
      for (let j = j0; j <= j1; j++) {
        const row = j * FIRE_SIZE;
        const cz = oz + (j + 0.5) * FIRE_CELL;
        const dz = cz - z;
        const dz2 = dz * dz;
        for (let i = i0; i <= i1; i++) {
          const k = row + i;
          if (state[k] !== 1) continue;
          const cx = ox + (i + 0.5) * FIRE_CELL;
          const dx = cx - x;
          const d = dx * dx + dz2;
          if (d < bd) { bd = d; bestK = k; bestX = cx; bestZ = cz; }
        }
      }
    } else {
      const b = this.burning;
      for (let idx = 0; idx < bLen; idx++) {
        const k = b[idx];
        const ci = k % FIRE_SIZE;
        const cj = (k - ci) / FIRE_SIZE;
        const cx = ox + (ci + 0.5) * FIRE_CELL;
        const cz = oz + (cj + 0.5) * FIRE_CELL;
        const dx = cx - x, dz = cz - z;
        const d = dx * dx + dz * dz;
        if (d < bd) { bd = d; bestK = k; bestX = cx; bestZ = cz; }
      }
    }
    return bestK >= 0 ? { x: bestX, z: bestZ, d: Math.sqrt(bd), ev: this.cause[bestK] } : null;
  }
}
