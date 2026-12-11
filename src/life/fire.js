// Wildfire on a grid: it creeps through grass and forest, runs with the wind, dies in rain,
// and leaves black ground behind. Pure data; the ground shaders read the bytes.
export const FIRE_SIZE = 192;
export const FIRE_CELL = 8;

const DI = [1, -1, 0, 0, 1, 1, -1, -1];
const DJ = [0, 0, 1, -1, 1, -1, 1, -1];
const DINV = [1, 1, 1, 1, Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2];

export class Fire {
  constructor(rng, land) {
    Object.assign(this, { rng, land });
    this.state = new Uint8Array(FIRE_SIZE * FIRE_SIZE);      // 0 green, 1 burning, 2 burnt
    this.left = new Float32Array(FIRE_SIZE * FIRE_SIZE);     // seconds of burning remaining
    this.cause = new Int32Array(FIRE_SIZE * FIRE_SIZE);      // the event that lit it
    this.bytes = new Uint8Array(FIRE_SIZE * FIRE_SIZE * 4);  // r burnt, g burning
    this.origin = null;
    this.burning = [];
    this.clock = 0;
    this.version = 0;
    this.scars = new Set();     // every burnt cell of the world, "i,j", kept for good
    this.scarCoords = new Map();
    /** @type {((x: number, z: number) => boolean) | null} */
    this.held = null;           // Unbound only: whether a place is held ground, which no fire takes
  }

  scarIJ(key) {
    let pair = this.scarCoords.get(key);
    if (!pair) {
      const comma = key.indexOf(',');
      pair = [Number(key.slice(0, comma)), Number(key.slice(comma + 1))];
      this.scarCoords.set(key, pair);
    }
    return pair;
  }

  get map() {
    return this.origin ? [this.origin[0], this.origin[1], 1 / (FIRE_SIZE * FIRE_CELL), 0] : [0, 0, 0, 0];
  }

  recentre(x, z) {
    this.origin = [Math.round(x / FIRE_CELL - FIRE_SIZE / 2) * FIRE_CELL, Math.round(z / FIRE_CELL - FIRE_SIZE / 2) * FIRE_CELL];
    this.state.fill(0);
    this.bytes.fill(0);
    this.burning.length = 0;
    // Old burns that fall inside the new window come back black.
    for (const key of this.scars) {
      const [i, j] = this.scarIJ(key);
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
      const [i, j] = this.scarIJ(key);
      if (Math.abs(i * FIRE_CELL - x) < 700 && Math.abs(j * FIRE_CELL - z) < 700) return this.recentre(x, z);
    }
  }

  remember(k) {
    const [x, z] = this.cellCentre(k);
    const i = Math.floor(x / FIRE_CELL), j = Math.floor(z / FIRE_CELL);
    const key = `${i},${j}`;
    this.scars.add(key);
    this.scarCoords.set(key, [i, j]);
    if (this.scars.size > 6000) {
      const oldest = this.scars.values().next().value;
      this.scars.delete(oldest);
      this.scarCoords.delete(oldest);
    }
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
    // Under Unbound, held ground does not burn (src/unbound/living/ sets `held`; without the flag it is never set).
    if (this.held && this.held(x, z)) return 0;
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

  // Ground blackened at once within r of a point, with nothing set alight: what a blast leaves.
  // Kept as a burn is kept. Returns how many cells it blackened.
  char(x, z, r = FIRE_CELL) {
    const far = this.origin && Math.hypot(x - this.origin[0] - 768, z - this.origin[1] - 768) > 560;
    if (!this.origin || (far && !this.burning.length)) this.recentre(x, z);
    const n = Math.ceil(r / FIRE_CELL);
    let done = 0;
    for (let dj = -n; dj <= n; dj++) {
      for (let di = -n; di <= n; di++) {
        if ((di * di + dj * dj) * FIRE_CELL * FIRE_CELL > r * r + FIRE_CELL * FIRE_CELL) continue;
        const k = this.index(x + di * FIRE_CELL, z + dj * FIRE_CELL);
        if (k < 0 || this.state[k]) continue;
        this.state[k] = 2;
        this.bytes[k * 4] = 255;
        this.remember(k);
        done++;
      }
    }
    if (done) this.version++;
    return done;
  }

  light(k, ev, fuel) {
    this.state[k] = 1;
    this.remember(k);
    this.left[k] = 9 + fuel * 18 + this.rng() * 6;
    this.cause[k] = ev;
    this.burning.push(k);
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
    for (const k of front) {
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
        const along = (di * wind[0] + dj * wind[1]) * DINV[n];
        const push = 0.35 + Math.max(0, along) * (1.4 + gust * 1.6);
        const [x, z] = this.cellCentre(m);
        const f = this.fuel(x, z);
        if (f > 0.12 && this.rng() < t * 0.05 * push * f * (1 - rain)) this.light(m, this.cause[k], f);
      }
    }
    // A blaze never runs forever.
    if (this.burning.length > 520) this.burning.splice(0, this.burning.length - 520).forEach((k) => { this.state[k] = 2; this.bytes[k * 4 + 1] = 0; this.bytes[k * 4] = 255; });
    this.version++;
  }

  // The nearest burning cell within r of a point.
  near(x, z, r) {
    if (!this.burning.length || !this.origin) return null;
    const ox = this.origin[0], oz = this.origin[1];
    const span = FIRE_SIZE * FIRE_CELL;
    if (x + r < ox || x - r > ox + span || z + r < oz || z - r > oz + span) return null;
    const rad = Math.ceil(r / FIRE_CELL);
    let best = null, bd = r * r;
    if ((2 * rad + 1) * (2 * rad + 1) < this.burning.length) {
      const ci = Math.floor((x - ox) / FIRE_CELL), cj = Math.floor((z - oz) / FIRE_CELL);
      const i0 = Math.max(1, ci - rad), i1 = Math.min(FIRE_SIZE - 2, ci + rad);
      const j0 = Math.max(1, cj - rad), j1 = Math.min(FIRE_SIZE - 2, cj + rad);
      for (let j = j0; j <= j1; j++) {
        const cz = oz + (j + 0.5) * FIRE_CELL;
        const dz2 = (cz - z) * (cz - z);
        if (dz2 >= bd) continue;
        const row = j * FIRE_SIZE;
        for (let i = i0; i <= i1; i++) {
          const k = row + i;
          if (this.state[k] !== 1) continue;
          const cx = ox + (i + 0.5) * FIRE_CELL;
          const d = (cx - x) * (cx - x) + dz2;
          if (d < bd) { bd = d; best = { x: cx, z: cz, d: 0, ev: this.cause[k] }; }
        }
      }
    } else {
      for (const k of this.burning) {
        const cx = ox + ((k % FIRE_SIZE) + 0.5) * FIRE_CELL;
        const cz = oz + (Math.floor(k / FIRE_SIZE) + 0.5) * FIRE_CELL;
        const d = (cx - x) ** 2 + (cz - z) ** 2;
        if (d < bd) { bd = d; best = { x: cx, z: cz, d: 0, ev: this.cause[k] }; }
      }
    }
    if (best) best.d = Math.sqrt(bd);
    return best;
  }
}
