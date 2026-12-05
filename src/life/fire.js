// Wildfire on a grid: it creeps through grass and forest, runs with the wind, dies in rain,
// and leaves black ground behind. Pure data; the ground shaders read the bytes.
export const FIRE_SIZE = 192;
export const FIRE_CELL = 8;

export class Fire {
  constructor(rng, land) {
    Object.assign(this, { rng, land });
    this.state = new Uint8Array(FIRE_SIZE * FIRE_SIZE);      // 0 green, 1 burning, 2 burnt, 3 smoldering ember
    this.left = new Float32Array(FIRE_SIZE * FIRE_SIZE);     // seconds of burning remaining
    this.smolder = new Float32Array(FIRE_SIZE * FIRE_SIZE);  // seconds of hot-core smoldering remaining
    this.cause = new Int32Array(FIRE_SIZE * FIRE_SIZE);      // the event that lit it
    this.bytes = new Uint8Array(FIRE_SIZE * FIRE_SIZE * 4);  // r burnt, g burning
    this.origin = null;
    this.burning = [];
    this.embers = [];
    this.bounds = null;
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
    this.smolder.fill(0);
    this.bytes.fill(0);
    this.burning.length = 0;
    this.embers.length = 0;
    this.bounds = null;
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
    if (this.burning.length || this.embers.length || !this.scars.size) return;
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
    if (!this.origin || (far && !this.burning.length && !this.embers.length)) this.recentre(x, z);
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
    this.smolder[k] = 0;
    this.remember(k);
    this.left[k] = 9 + fuel * 18 + this.rng() * 6;
    this.cause[k] = ev;
    this.burning.push(k);
    this.bytes[k * 4 + 1] = 255;
    this.expandBounds(k);
    this.version++;
  }

  expandBounds(k) {
    const [cx, cz] = this.cellCentre(k);
    if (!this.bounds) this.bounds = { minX: cx, maxX: cx, minZ: cz, maxZ: cz };
    else {
      if (cx < this.bounds.minX) this.bounds.minX = cx;
      if (cx > this.bounds.maxX) this.bounds.maxX = cx;
      if (cz < this.bounds.minZ) this.bounds.minZ = cz;
      if (cz > this.bounds.maxZ) this.bounds.maxZ = cz;
    }
  }

  refreshBounds() {
    if (!this.burning.length) { this.bounds = null; return; }
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const k of this.burning) {
      const cx = this.origin[0] + ((k % FIRE_SIZE) + 0.5) * FIRE_CELL;
      const cz = this.origin[1] + (Math.floor(k / FIRE_SIZE) + 0.5) * FIRE_CELL;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cz < minZ) minZ = cz;
      if (cz > maxZ) maxZ = cz;
    }
    this.bounds = { minX, maxX, minZ, maxZ };
  }

  update(dt, { wind = [0.83, 0.56], rain = 0, gust = 0 } = {}) {
    this.clock += dt;
    if (this.clock < 0.45 || (!this.burning.length && !this.embers.length)) return;
    const t = this.clock;
    this.clock = 0;
    const next = [];
    const front = this.burning;
    this.burning = next;
    const dirsI = [1, -1, 0, 0, 1, 1, -1, -1], dirsJ = [0, 0, 1, -1, 1, -1, 1, -1];
    for (const k of front) {
      this.left[k] -= t * (1 + rain * 2.4);
      if (this.left[k] <= 0) {
        const [cx, cz] = this.cellCentre(k);
        // Hot cores quenched by heavy rain smolder and can re-flare once rain eases.
        if (rain > 0.35 && this.embers.length < 140 && this.fuel(cx, cz) > 0.28) {
          this.state[k] = 3;
          this.smolder[k] = 20 + this.rng() * 26;
          this.embers.push(k);
          this.bytes[k * 4] = 255;
          this.bytes[k * 4 + 1] = 48;
        } else {
          this.state[k] = 2;
          this.bytes[k * 4] = 255;
          this.bytes[k * 4 + 1] = 0;
        }
        this.version++;
        continue;
      }
      next.push(k);
      const glow = Math.min(255, 90 + this.left[k] * 14);
      this.bytes[k * 4 + 1] = glow;
      this.bytes[k * 4] = Math.max(this.bytes[k * 4], 150);
      if (rain > 0.68) continue;
      for (let n = 0; n < 8; n++) {
        const di = dirsI[n], dj = dirsJ[n];
        const m = k + dj * FIRE_SIZE + di;
        const i = m % FIRE_SIZE, j = (m - i) / FIRE_SIZE;
        if (i < 1 || j < 1 || i >= FIRE_SIZE - 1 || j >= FIRE_SIZE - 1 || this.state[m]) continue;
        const along = (di * wind[0] + dj * wind[1]) / Math.hypot(di, dj);
        const push = 0.35 + Math.max(0, along) * (1.4 + gust * 1.6);
        const [x, z] = this.cellCentre(m);
        const f = this.fuel(x, z);
        if (f > 0.12 && this.rng() < t * 0.055 * push * f * (1 - rain * 0.85)) this.light(m, this.cause[k], f);
      }
    }
    // Smoldering hot cores cool slowly in rain and re-flare into fresh flames when rain eases.
    if (this.embers.length) {
      const kept = [];
      for (const k of this.embers) {
        if (this.state[k] !== 3) continue;
        this.smolder[k] -= t * (0.4 + rain * 0.55);
        if (this.smolder[k] <= 0) {
          this.state[k] = 2;
          this.bytes[k * 4 + 1] = 0;
          continue;
        }
        if (rain < 0.38 && this.rng() < t * 0.22 * (0.6 + gust)) {
          let flared = false;
          for (let n = 0; n < 8; n++) {
            const m = k + dirsJ[n] * FIRE_SIZE + dirsI[n];
            const i = m % FIRE_SIZE, j = (m - i) / FIRE_SIZE;
            if (i < 1 || j < 1 || i >= FIRE_SIZE - 1 || j >= FIRE_SIZE - 1 || this.state[m]) continue;
            const f = this.fuel(...this.cellCentre(m));
            if (f > 0.16) { this.light(m, this.cause[k], f); flared = true; break; }
          }
          if (!flared) {
            this.state[k] = 1;
            this.smolder[k] = 0;
            this.left[k] = 7 + this.rng() * 7;
            this.burning.push(k);
            this.bytes[k * 4 + 1] = 210;
          } else {
            this.state[k] = 2;
            this.smolder[k] = 0;
            this.bytes[k * 4 + 1] = 0;
          }
          continue;
        }
        this.bytes[k * 4 + 1] = Math.min(70, Math.max(20, this.smolder[k] * 2));
        kept.push(k);
      }
      this.embers = kept;
    }
    // A blaze never runs forever.
    if (this.burning.length > 520) this.burning.splice(0, this.burning.length - 520).forEach((k) => { this.state[k] = 2; this.bytes[k * 4 + 1] = 0; this.bytes[k * 4] = 255; });
    this.refreshBounds();
    this.version++;
  }

  // Pyrocumulus updraft (0..24 m/s) rising above active burning cells.
  thermalAt(x, z, y = null) {
    if (!this.burning.length || !this.origin || !this.bounds) return 0;
    const R = 56;
    const b = this.bounds;
    if (x < b.minX - R || x > b.maxX + R || z < b.minZ - R || z > b.maxZ + R) return 0;
    let altScale = 1;
    if (y !== null) {
      const ground = Math.max(this.land.height(x, z), 0);
      const agl = y - ground;
      if (agl < -4 || agl > 560) return 0;
      if (agl > 380) {
        const u = Math.min(1, Math.max(0, (agl - 380) / 180));
        altScale = 1 - u * u * (3 - 2 * u);
      }
    }
    const r2 = R * R;
    let sum = 0;
    for (const k of this.burning) {
      const cx = this.origin[0] + ((k % FIRE_SIZE) + 0.5) * FIRE_CELL;
      const cz = this.origin[1] + (Math.floor(k / FIRE_SIZE) + 0.5) * FIRE_CELL;
      const d2 = (x - cx) ** 2 + (z - cz) ** 2;
      if (d2 >= r2) continue;
      const w = 1 - d2 / r2;
      const heat = Math.min(1, 0.35 + this.left[k] / 16);
      sum += heat * w * w;
    }
    if (sum <= 0) return 0;
    return Math.min(24, 24 * (1 - Math.exp(-sum * 0.24)) * altScale);
  }

  // The nearest burning cell within r of a point.
  near(x, z, r) {
    if (!this.burning.length) return null;
    let best = null, bd = r * r;
    for (const k of this.burning) {
      const cx = this.origin[0] + ((k % FIRE_SIZE) + 0.5) * FIRE_CELL;
      const cz = this.origin[1] + (Math.floor(k / FIRE_SIZE) + 0.5) * FIRE_CELL;
      const d = (cx - x) ** 2 + (cz - z) ** 2;
      if (d < bd) { bd = d; best = { x: cx, z: cz, d: 0, ev: this.cause[k] }; }
    }
    if (best) best.d = Math.sqrt(bd);
    return best;
  }
}
