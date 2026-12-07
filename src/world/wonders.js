// The things worth flying toward: where they stand, what they are called, and finding them.
import { createRng, hashInts } from '../core/rng.js';
import { V, TAU, clamp } from '../core/math.js';
import { readJson, writeJson } from '../core/storage.js';
import { dominantBiome } from './biomes.js';

export const CELL = 6200;

const FIRST = ['Pale', 'Sleeping', 'Gilded', 'Weeping', 'Elder', 'Silent', 'Hollow', 'Singing', 'Drowned', 'Wandering', 'Patient', 'Far', 'Morrow', 'Lantern', 'Salt', 'Ember', 'Thousand-Year', 'Last'];
const NOUN = {
  arch: ['Arch', 'Gate', 'Doorway', 'Span', 'Threshold'],
  tree: ['Mother', 'Heartwood', 'Bough', 'Elder', 'Crown'],
  isles: ['Isles', 'Gardens', 'Drift', 'Archipelago', 'Orchard'],
  spire: ['Watch', 'Needle', 'Beacon', 'Tower', 'Vigil'],
};
const LINES = {
  arch: ['The wind has been walking through it for ten thousand years.', 'A door with nothing on either side but sky.', 'Whatever raised it did not stay to be thanked.'],
  tree: ['Older than the coastline. It keeps its own weather.', 'Every season of a long life, still held aloft.', 'Seeds of light fall from it and never quite land.'],
  isles: ['Land that forgot to come down.', 'Their rivers fall a long way to find the earth.', 'Someone once kept a garden here, above everything.'],
  spire: ['Its lamp is still lit for someone who has not come home.', 'A watchtower for travellers coming from very far.', 'No stair reaches the top. Only wings.'],
  whale: ['It has been singing since before the mountains had names.'],
};
const LAND_NAMES = {
  verdant: ['Greenmarch', 'The Long Meadows', 'Vale of Returning', 'The Soft Country'],
  steppe: ['The Amber Reaches', 'Harvest Fells', 'The Copper Downs', 'Autumnmere'],
  desert: ['The Red Shelf', 'Mesas of Noon', 'The Kiln Country', 'Ochre Silence'],
  karst: ['The Stone Forest', 'Pillar Sea', 'The Thousand Sentinels', 'Mistfast'],
  frost: ['The White Hush', 'Glasswater North', 'The Pale Shelf', 'Auroreach'],
  lagoon: ['The Turquoise Shallows', 'Coralwake', 'The Warm Isles', 'Sunmere'],
  blossom: ['The Blushing Vale', 'Petalfall', 'Orchard of Clouds', 'Spring Without End'],
};

export function landName(biome, x, z, seed) {
  const list = LAND_NAMES[biome];
  return list[hashInts(seed, Math.floor(x / 11000), Math.floor(z / 11000), 77) % list.length];
}

export class Wonders {
  constructor(land, seed, spawn, { persist = true } = {}) {
    Object.assign(this, { land, seed, spawn, persist });
    this.key = `fernweh:${seed}`;
    this.found = persist ? readJson(this.key, {}) : {};
    this.cells = new Map();
    this.list = [];
    this.gates = [];
    this.events = [];
    this.solidSites = new Map();
    this.timer = 0;
    this.layHome();
    this.makeWhale();
  }

  save() {
    if (!this.persist) return;
    writeJson(this.key, this.found);
  }

  // Older charts recorded the centre of an offshore cell's original outcrop.
  // When that cell streams in, move its saved pin onto the surveyed foundation.
  alignSeaChart(sites) {
    let changed = false;
    for (const site of sites) {
      const entry = this.found[site.id];
      if (!site.footing || !entry) continue;
      const x = Math.round(site.x), z = Math.round(site.z), depth = Math.round(-site.y);
      if (entry.x === x && entry.z === z && entry.depth === depth) continue;
      Object.assign(entry, { x, z, depth });
      changed = true;
    }
    if (changed) this.save();
  }

  // Picks the best of a handful of nearby spots for this kind of wonder.
  settle(kind, x, z, rng, spread = 900) {
    const fits = (s) => (kind === 'tree' ? s.h > 6 && s.h < 520 : kind === 'spire' ? s.h > 12 : kind === 'arch' ? s.h > -45 && s.h < 120 : true);
    let spot = null;
    for (let tries = 0; tries < 4; tries++) {
      spot = this.bestSpot(kind, x, z, rng, spread * (1 + tries * 0.8));
      if (fits(spot)) break;
    }
    return { ...spot, fits: fits(spot) };
  }

  scoreSpot(kind, points, info) {
    let best = 0, score = -1e9;
    info.forEach((s, i) => {
      let v;
      if (kind === 'arch') v = -Math.abs(s.h + 4) - (s.h > 120 ? 200 : 0);
      else if (kind === 'tree') v = s.h < 6 ? -900 + s.h : -Math.abs(s.h - 90) - Math.max(0, s.h - 420);
      else if (kind === 'spire') v = s.h < 4 ? -900 + s.h : Math.min(s.h, 700);
      else v = -Math.abs(s.h) * 0.2;
      if (v > score) { score = v; best = i; }
    });
    return { x: points[best][0], z: points[best][1], ...info[best] };
  }

  bestSpot(kind, x, z, rng, spread) {
    const points = [[x, z]];
    for (let i = 0; i < 40; i++) points.push([x + rng.range(-spread, spread), z + rng.range(-spread, spread)]);
    return this.scoreSpot(kind, points, this.land.query(points, 16));
  }

  settleAsync(kind, x, z, rng, spread, onDone) {
    const fits = (s) => (kind === 'tree' ? s.h > 6 && s.h < 520 : kind === 'spire' ? s.h > 12 : kind === 'arch' ? s.h > -45 && s.h < 120 : true);
    const attempt = (tries) => {
      const s = spread * (1 + tries * 0.8);
      const points = [[x, z]];
      for (let i = 0; i < 40; i++) points.push([x + rng.range(-s, s), z + rng.range(-s, s)]);
      this.land.queryAsync(points, 16, (info) => {
        const spot = this.scoreSpot(kind, points, info);
        if (fits(spot) || tries >= 3) onDone({ ...spot, fits: fits(spot) });
        else attempt(tries + 1);
      });
    };
    attempt(0);
  }

  add(kind, spot, id, rng, extra = {}) {
    const biome = dominantBiome(spot.temp, spot.moist);
    let y = Math.max(spot.h, 0);
    if (kind === 'arch') y = clamp(spot.h, -6, 40);
    if (kind === 'isles') y = Math.max(spot.h, 0) + rng.range(540, 700);
    if (kind === 'tree') y = Math.max(spot.h, 1);
    const noun = rng.pick(NOUN[kind]);
    const name = `The ${rng.pick(FIRST)} ${noun}`;
    const w = { id, kind, biome, pos: [spot.x, y, spot.z], yaw: rng.range(0, TAU), name, line: rng.pick(LINES[kind]), seed: hashInts(this.seed, rng.int(1e9)), found: !!this.found[id], ...extra };
    this.list.push(w);
    return w;
  }

  // The first land is arranged so that something calls from the moment of waking.
  layHome() {
    const rng = createRng(hashInts(this.seed, 9001));
    const { x, z, yaw } = this.spawn;
    const at = (d, off) => [x + Math.sin(yaw + off) * d, z - Math.cos(yaw + off) * d];
    const arch = this.settle('arch', ...at(1500, -0.12), rng, 420);
    this.departure = this.frameArch(arch);
    this.add('arch', arch, 'home-arch', rng, { yaw: -this.departure.bearing });
    const isles = this.settle('isles', ...at(4300, 0.42), rng, 600);
    const high = this.add('isles', isles, 'home-isles', rng);
    this.add('tree', this.settle('tree', ...at(3900, -0.9), rng, 1300), 'home-tree', rng);
    this.add('spire', this.settle('spire', ...at(5600, 1.35), rng, 1400), 'home-spire', rng);
    // A path of rings climbing from the water toward the floating isles.
    const { bearing } = this.departure;
    const towardIsles = Math.atan2(isles.x - this.departure.x, this.departure.z - isles.z);
    const side = bearing + (Math.sin(towardIsles - bearing) >= 0 ? 0.84 : -0.84);
    const start = [this.departure.x + Math.sin(side) * 620, this.departure.z - Math.cos(side) * 620];
    this.layRings('home', [start[0], 85, start[1]], V.add(high.pos, [0, 130, 0]), 9);
  }

  // Look through the aperture from open water. A low skyline on its far side leaves sky
  // between the piers. Keep the original survey point for existing wonders and saves.
  frameArch(arch) {
    const { x, y, z } = this.spawn;
    const bearing = Math.atan2(arch.x - x, z - arch.z);
    const distance = Math.min(1040, Math.hypot(arch.x - x, arch.z - z));
    const range = [-distance, -distance * 0.8, -distance * 0.6, -distance * 0.38, 250, 600, 1100, 1850, 3200, 5000];
    const shots = [-0.75, -0.55, -0.35, -0.15, 0, 0.15, 0.35, 0.55, 0.75].map((offset) => {
      const angle = bearing + offset;
      return { angle, offset, points: range.map((r) => [arch.x + Math.sin(angle) * r, arch.z - Math.cos(angle) * r]) };
    });
    const samples = this.land.query(shots.flatMap((s) => s.points), 18);
    let best = { ...this.spawn, bearing, yaw: bearing - 0.085 }, low = Infinity;
    for (const [i, shot] of shots.entries()) {
      const heights = samples.slice(i * range.length, (i + 1) * range.length).map((s) => s.h);
      if (heights[0] >= -1 || Math.max(...heights.slice(0, 4)) > y - 30) continue;
      const horizon = Math.max(...heights.slice(4).map((h, j) => (h - y) / (distance + range[4 + j])));
      const score = horizon + Math.abs(shot.offset) * 0.015;
      if (score >= low) continue;
      low = score;
      best = { x: shot.points[0][0], y, z: shot.points[0][1], yaw: shot.angle - 0.085, bearing: shot.angle };
    }
    return best;
  }

  layRings(id, from, to, count, async = false) {
    const side = V.norm(V.cross(V.sub(to, from), [0, 1, 0]));
    const point = (u) => {
      const p = V.lerp(from, to, u * 0.9);
      return V.add(V.mad(p, side, Math.sin(u * Math.PI * 2) * 150), [0, Math.sin(u * Math.PI) * 60, 0]);
    };
    const pts = [];
    for (let i = 0; i < count; i++) pts.push(point(i / (count - 1)));
    const finish = (info) => {
      pts.forEach((p, i) => { p[1] = Math.max(p[1], info[i].h + 55); });
      pts.forEach((p, i) => {
        const ahead = pts[Math.min(i + 1, count - 1)], behind = pts[Math.max(i - 1, 0)];
        this.gates.push({ id: `${id}-${i}`, chain: id, index: i, pos: p, normal: V.norm(V.sub(ahead, behind)), flare: 0 });
      });
    };
    // Keep each ring clear of the land beneath it.
    const coords = pts.map((p) => [p[0], p[2]]);
    if (async && this.land.queryAsync) this.land.queryAsync(coords, 8, finish);
    else finish(this.land.query(coords, 8));
  }

  explore(px, pz) {
    const ci = Math.floor(px / CELL), cj = Math.floor(pz / CELL);
    let made = 0;
    for (let r = 0; r <= 2 && made < 1; r++) {
      for (let j = -r; j <= r && made < 1; j++) {
        for (let i = -r; i <= r && made < 1; i++) {
          const key = `${ci + i},${cj + j}`;
          if (this.cells.has(key)) continue;
          this.cells.set(key, true);
          made++;
          const rng = createRng(hashInts(this.seed, ci + i, cj + j, 5));
          const x = (ci + i + rng.range(0.2, 0.8)) * CELL, z = (cj + j + rng.range(0.2, 0.8)) * CELL;
          if (Math.hypot(x - this.spawn.x, z - this.spawn.z) < 8200 || rng() > 0.62) continue;
          const kind = rng.pick(['arch', 'tree', 'isles', 'spire', 'tree', 'isles']);
          const spot = this.settle(kind, x, z, rng, 1500);
          const useKind = kind === 'tree' && spot.h < 5 ? 'arch' : kind;
          const w = this.add(useKind, spot, `c${key}`, rng);
          if (rng() < 0.35) {
            const a = rng() * TAU;
            this.layRings(w.id, [spot.x + Math.cos(a) * 1900, 120, spot.z + Math.sin(a) * 1900], V.add(w.pos, [0, useKind === 'isles' ? 130 : 260, 0]), 7);
          }
        }
      }
    }
  }

  // Non-blocking exploration for live flight: never stalls the GPU pipeline.
  exploreAsync(px, pz) {
    if (!this.land.queryAsync) { this.explore(px, pz); return; }
    const ci = Math.floor(px / CELL), cj = Math.floor(pz / CELL);
    for (let r = 0; r <= 2; r++) {
      for (let j = -r; j <= r; j++) {
        for (let i = -r; i <= r; i++) {
          const key = `${ci + i},${cj + j}`;
          if (this.cells.has(key)) continue;
          this.cells.set(key, true);
          const rng = createRng(hashInts(this.seed, ci + i, cj + j, 5));
          const x = (ci + i + rng.range(0.2, 0.8)) * CELL, z = (cj + j + rng.range(0.2, 0.8)) * CELL;
          if (Math.hypot(x - this.spawn.x, z - this.spawn.z) < 8200 || rng() > 0.62) return;
          const kind = rng.pick(['arch', 'tree', 'isles', 'spire', 'tree', 'isles']);
          this.settleAsync(kind, x, z, rng, 1500, (spot) => {
            const useKind = kind === 'tree' && spot.h < 5 ? 'arch' : kind;
            const w = this.add(useKind, spot, `c${key}`, rng);
            if (rng() < 0.35) {
              const a = rng() * TAU;
              this.layRings(w.id, [spot.x + Math.cos(a) * 1900, 120, spot.z + Math.sin(a) * 1900], V.add(w.pos, [0, useKind === 'isles' ? 130 : 260, 0]), 7, true);
            }
          });
          return;
        }
      }
    }
  }

  makeWhale() {
    const { x, z, yaw } = this.spawn;
    this.whale = {
      centre: [x + Math.sin(yaw - 0.55) * 3000, 760, z - Math.cos(yaw - 0.55) * 3000],
      angle: 1.2, radius: 820, pos: [0, 0, 0], yaw: 0, pitch: 0, song: 14, found: !!this.found.whale,
      id: 'whale', kind: 'whale', name: 'The Old Singer', line: LINES.whale[0], away: 0,
    };
    this.moveWhale(0);
  }

  moveWhale(dt) {
    const w = this.whale;
    w.angle += (dt * 15) / w.radius;
    const x = w.centre[0] + Math.cos(w.angle) * w.radius;
    const z = w.centre[2] + Math.sin(w.angle) * w.radius;
    const y = w.centre[1] + Math.sin(w.angle * 3.1) * 70;
    w.pitch = Math.cos(w.angle * 3.1) * 0.12;
    // Facing along the circle.
    w.yaw = Math.atan2(-Math.sin(w.angle), -Math.cos(w.angle));
    w.pos = [x, y, z];
  }

  discover(w) {
    if (w.found) return;
    w.found = true;
    this.found[w.id] = { name: w.name, kind: w.kind, line: w.line, x: Math.round(w.pos[0]), z: Math.round(w.pos[2]), at: Object.keys(this.found).length };
    if (Number.isFinite(w.depth)) this.found[w.id].depth = w.depth;
    this.save();
    const entry = { kind: w.kind, name: w.name, line: w.line };
    if (w.quiet) entry.quiet = true;
    this.events.push(['discover', entry]);
  }

  update(dt, bird, previous) {
    const p = bird.pos;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.4;
      this.exploreAsync(p[0], p[2]);
    }
    for (const w of this.list) {
      const d = Math.hypot(p[0] - w.pos[0], p[2] - w.pos[2]);
      w.distance = d;
      const focusY = w.pos[1] + (w.kind === 'tree' ? 170 : w.kind === 'spire' ? 110 : w.kind === 'arch' ? 90 : 0);
      const reach = w.kind === 'isles' ? 380 : w.kind === 'arch' ? 240 : 300;
      if (!w.found && Math.hypot(d, p[1] - focusY) < reach) this.discover(w);
    }

    for (const g of this.gates) {
      g.flare = Math.max(0, g.flare - dt * 0.7);
      const a = V.dot(V.sub(previous, g.pos), g.normal), b = V.dot(V.sub(p, g.pos), g.normal);
      if (a === b || a * b > 0) continue;
      const cross = V.lerp(previous, p, a / (a - b));
      if (V.dist(cross, g.pos) < 19 && g.flare < 0.2) {
        g.flare = 1.6;
        this.events.push(['gate', { index: g.index }]);
      }
    }

    const w = this.whale;
    this.moveWhale(dt);
    const dist = V.dist(p, w.pos);
    w.distance = dist;
    w.song -= dt;
    if (w.song <= 0) {
      w.song = 24 + ((w.angle * 97) % 13);
      if (dist < 6500) this.events.push(['whale', { distance: dist, x: w.pos[0], z: w.pos[2] }]);
    }
    if (dist < 190) this.discover(w);
    // Left far behind, it turns up again somewhere ahead. In a shared world one traveller's
    // game decides where, and the others are told (src/net/coop.js).
    if (!w.led && dist > 15000) {
      w.away += dt;
      if (w.away > 25) {
        w.away = 0;
        w.centre = [p[0] + Math.sin(bird.yaw + 0.5) * 6500, 820, p[2] - Math.cos(bird.yaw + 0.5) * 6500];
      }
    } else w.away = 0;
  }

  // A large authored formation contains many small fitted shapes along its
  // tide line. Bin their world positions once so contact queries at flight
  // speed only visit the handful around the traveller's current tile.
  setSolids(w, solids) {
    if (w.solids === solids) return;
    if (!w.solids && solids.length) {
      // Register every area from which a traveller can touch this site. A
      // first-frame or teleport query works before the discovery update runs.
      const cx = Math.floor(w.pos[0] / 800), cz = Math.floor(w.pos[2] / 800);
      for (let i = cx - 1; i <= cx + 1; i++) {
        for (let j = cz - 1; j <= cz + 1; j++) {
          const key = i + ',' + j;
          if (!this.solidSites.has(key)) this.solidSites.set(key, []);
          this.solidSites.get(key).push(w);
        }
      }
    }
    w.solids = solids;
    w.solidTiles = null;
    if (solids.length < 80) return;
    w.solidTiles = new Map();
    const cos = Math.cos(w.yaw), sin = Math.sin(w.yaw);
    for (const o of solids) {
      const x = w.pos[0] + o.c[0] * cos + o.c[2] * sin;
      const z = w.pos[2] - o.c[0] * sin + o.c[2] * cos;
      const sphere = { c: [x, w.pos[1] + o.c[1], z], r: o.r, ry: o.ry || o.r };
      const reach = o.r + 30;
      for (let i = Math.floor((x - reach) / 48); i <= Math.floor((x + reach) / 48); i++) {
        for (let j = Math.floor((z - reach) / 48); j <= Math.floor((z + reach) / 48); j++) {
          const key = i + ',' + j;
          if (!w.solidTiles.has(key)) w.solidTiles.set(key, []);
          w.solidTiles.get(key).push(sphere);
        }
      }
    }
  }

  // Spheres the bird cannot pass through, for what is close.
  obstacles(p) {
    const out = [];
    const sites = this.solidSites.get(Math.floor(p[0] / 800) + ',' + Math.floor(p[2] / 800));
    if (!sites) return out;
    for (const w of sites) {
      if ((p[0] - w.pos[0]) ** 2 + (p[2] - w.pos[2]) ** 2 >= 800 ** 2) continue;
      if (w.solidTiles) {
        const tile = w.solidTiles.get(Math.floor(p[0] / 48) + ',' + Math.floor(p[2] / 48));
        if (tile) for (const o of tile) {
          if (Math.abs(o.c[0] - p[0]) < o.r + 30 && Math.abs(o.c[2] - p[2]) < o.r + 30) out.push(o);
        }
        continue;
      }
      const c = Math.cos(w.yaw), s = Math.sin(w.yaw);
      for (const o of w.solids) {
        const world = [w.pos[0] + o.c[0] * c + o.c[2] * s, w.pos[1] + o.c[1], w.pos[2] - o.c[0] * s + o.c[2] * c];
        if (Math.abs(world[0] - p[0]) < o.r + 30 && Math.abs(world[2] - p[2]) < o.r + 30) out.push({ c: world, r: o.r, ry: o.ry || o.r });
      }
    }
    return out;
  }

  drain() {
    return this.events.splice(0);
  }
}
