// The things worth flying toward: where they stand, what they are called, and finding them.
import { createRng, hashInts } from '../core/rng.js';
import { V, TAU, clamp, lerp, smoothstep } from '../core/math.js';
import { dominantBiome } from './biomes.js';
import { BUILDERS, isleDeckHeight } from '../render/landmark-meshes.js';

const CELL = 6200;

const FIRST = ['Pale', 'Sleeping', 'Gilded', 'Weeping', 'Elder', 'Silent', 'Hollow', 'Singing', 'Drowned', 'Wandering', 'Patient', 'Far', 'Morrow', 'Lantern', 'Salt', 'Ember', 'Thousand-Year', 'Last'];
const NOUN = {
  arch: ['Arch', 'Gate', 'Doorway', 'Span', 'Threshold'],
  tree: ['Mother', 'Heartwood', 'Bough', 'Elder', 'Crown'],
  isles: ['Isles', 'Gardens', 'Drift', 'Archipelago', 'Orchard'],
  spire: ['Watch', 'Needle', 'Beacon', 'Tower', 'Vigil'],
};
const LINES = {
  arch: [
    'The wind has been walking through it for ten thousand years.',
    'A door with nothing on either side but sky.',
    'Whatever raised it did not stay to be thanked.',
    'Every storm narrows its shoulders to pass between these piers.',
    'Moss grows thickest along the spine, where only wings and hooves can walk.',
    'A threshold older than the tide that washes its feet.',
    'Stand on its crest and the whole coast leans open beneath you.',
    'The stone remembers the weight of a road that vanished into the clouds.',
    'Between the pillars the air runs fast, as if glad to be free of the hills.',
  ],
  tree: [
    'Older than the coastline. It keeps its own weather.',
    'Every season of a long life, still held aloft.',
    'Seeds of light fall from it and never quite land.',
    'Its roots hold half a valley together in the dark.',
    'Beneath its boughs the wind slows to a whisper and smells of warm resin.',
    'Birds raise generations in the upper forks without ever seeing the ground.',
    'Call beneath its crown and the heartwood answers with a longer breath.',
    'Rain falls off its outer leaves an hour after the sky has cleared.',
    'When the world was young and bare, this one had already found its shade.',
  ],
  isles: [
    'Land that forgot to come down.',
    'Their rivers fall a long way to find the earth.',
    'Someone once kept a garden here, above everything.',
    'Grass bends in a quieter wind up where the clouds drift past your knees.',
    'The torn roots still trail dew from the meadow they left behind.',
    'Hooves sound strange on turf with six hundred metres of air beneath it.',
    'Waterfalls turn to silver mist long before they reach the sea.',
    'From these high lawns the mountains look like sleeping waves.',
    'Seven fragments of an older shore, still sailing slowly through the sky.',
  ],
  spire: [
    'Its lamp is still lit for someone who has not come home.',
    'A watchtower for travellers coming from very far.',
    'No stair reaches the top. Only wings.',
    'Smoke from its brazier can be read three valleys away.',
    'The masonry is salted by clouds that never touch the lowlands.',
    'Someone piled stone on stone until the birds stopped fearing them.',
    'Set down on the high terrace and call; the hearth still remembers how to blaze.',
    'Every course of brick holds the warmth of the last sun.',
    'A quiet finger raised to show the sky where the land endures.',
  ],
  whale: [
    'It has been singing since before the mountains had names.',
    'Its wake is a river of warm air hung halfway to the clouds.',
    'Barnacles of pale cloud cling to its flanks and scatter behind its flukes.',
    'Sing beside it and it bends its long low note to meet your voice.',
    'No shore can hold it; it swims the great tides of the upper sky.',
    'Its lantern-marks shine softly, like a shoal of stars carried on a dark tide.',
    'A single sweep of its tail lifts a tired bird half a kilometre onward.',
    'Even the storms turn gently aside when the Old Singer crosses.',
  ],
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
    this.progressKey = `fernweh:${seed}:progress`;
    this.found = {};
    this.progress = { litSpires: [], blessedTrees: [], breathScale: 1.0, revealedSectors: [] };
    if (persist) {
      try { this.found = JSON.parse(localStorage.getItem(this.key) || '{}'); } catch { this.found = {}; }
      try {
        const saved = JSON.parse(localStorage.getItem(this.progressKey) || 'null');
        if (saved) {
          this.progress = {
            litSpires: Array.isArray(saved.litSpires) ? saved.litSpires : [],
            blessedTrees: Array.isArray(saved.blessedTrees) ? saved.blessedTrees : [],
            breathScale: clamp(Number(saved.breathScale) || 1.0, 1.0, 1.5),
            revealedSectors: Array.isArray(saved.revealedSectors)
              ? saved.revealedSectors.filter((s) => s && Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.r))
              : [],
          };
        }
      } catch { /* fresh progress */ }
    }
    this.cells = new Map();
    this.list = [];
    this.gates = [];
    this.events = [];
    this.near = [];
    this.timer = 0;
    this.layHome();
    for (const s of this.progress.revealedSectors) this.revealSector(s.x, s.z, s.r, s.id);
    this.makeWhale();
  }

  get litBeacons() {
    return this.progress.litSpires.length;
  }

  get breathScale() {
    return this.progress.breathScale;
  }

  save() {
    if (!this.persist) return;
    try { localStorage.setItem(this.key, JSON.stringify(this.found)); } catch { /* private window */ }
  }

  saveProgress() {
    if (!this.persist) return;
    try { localStorage.setItem(this.progressKey, JSON.stringify(this.progress)); } catch { /* private window */ }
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

  bestSpot(kind, x, z, rng, spread) {
    const points = [[x, z]];
    for (let i = 0; i < 40; i++) points.push([x + rng.range(-spread, spread), z + rng.range(-spread, spread)]);
    const info = this.land.query(points, 16);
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

  add(kind, spot, id, rng, extra = {}) {
    const biome = dominantBiome(spot.temp, spot.moist);
    let y = Math.max(spot.h, 0);
    if (kind === 'arch') y = clamp(spot.h, -6, 40);
    if (kind === 'isles') y = Math.max(spot.h, 0) + rng.range(540, 700);
    if (kind === 'tree') y = Math.max(spot.h, 1);
    const noun = rng.pick(NOUN[kind]);
    const name = `The ${rng.pick(FIRST)} ${noun}`;
    const w = {
      id, kind, biome, pos: [spot.x, y, spot.z], yaw: rng.range(0, TAU), name, line: rng.pick(LINES[kind]),
      seed: hashInts(this.seed, rng.int(1e9)), found: !!this.found[id],
      revealed: this.isRevealed(spot.x, spot.z),
      lit: kind === 'spire' && this.progress.litSpires.includes(id),
      blessed: kind === 'tree' && this.progress.blessedTrees.includes(id),
      ...extra,
    };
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

  layRings(id, from, to, count) {
    const side = V.norm(V.cross(V.sub(to, from), [0, 1, 0]));
    const point = (u) => {
      const p = V.lerp(from, to, u * 0.9);
      return V.add(V.mad(p, side, Math.sin(u * Math.PI * 2) * 150), [0, Math.sin(u * Math.PI) * 60, 0]);
    };
    const pts = [];
    for (let i = 0; i < count; i++) pts.push(point(i / (count - 1)));
    // Keep each ring clear of the land beneath it.
    const info = this.land.query(pts.map((p) => [p[0], p[2]]), 8);
    pts.forEach((p, i) => { p[1] = Math.max(p[1], info[i].h + 55); });
    pts.forEach((p, i) => {
      const ahead = pts[Math.min(i + 1, count - 1)], behind = pts[Math.max(i - 1, 0)];
      this.gates.push({ id: `${id}-${i}`, chain: id, index: i, pos: p, normal: V.norm(V.sub(ahead, behind)), flare: 0 });
    });
  }

  isRevealed(x, z) {
    for (const s of this.progress.revealedSectors) {
      if (Math.hypot(x - s.x, z - s.z) <= s.r) return true;
    }
    return false;
  }

  revealedMarks() {
    const out = [];
    for (const w of this.list) {
      if (w.found || !w.revealed) continue;
      out.push({ id: w.id, kind: w.kind, name: w.name, x: Math.round(w.pos[0]), z: Math.round(w.pos[2]), found: false, revealed: true });
    }
    return out;
  }

  revealSector(px, pz, radius = 15000, sourceId = null) {
    const maxRadius = Math.max(2, Math.ceil(radius / CELL));
    const maxCells = (2 * maxRadius + 1) ** 2;
    this.explore(px, pz, maxCells, maxRadius, radius + CELL * 0.5);
    const marks = [];
    for (const w of this.list) {
      if (w.id === sourceId) continue;
      if (Math.hypot(w.pos[0] - px, w.pos[2] - pz) <= radius) {
        w.revealed = true;
        marks.push({ id: w.id, kind: w.kind, name: w.name, x: Math.round(w.pos[0]), z: Math.round(w.pos[2]), found: w.found });
      }
    }
    return marks;
  }

  explore(px, pz, maxCells = 1, maxRadius = 2, maxDist = Infinity) {
    const ci = Math.floor(px / CELL), cj = Math.floor(pz / CELL);
    let made = 0;
    for (let r = 0; r <= maxRadius && made < maxCells; r++) {
      for (let j = -r; j <= r && made < maxCells; j++) {
        for (let i = -r; i <= r && made < maxCells; i++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
          if (maxDist < Infinity && Math.hypot((ci + i + 0.5) * CELL - px, (cj + j + 0.5) * CELL - pz) > maxDist) continue;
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
    this.events.push(['discover', { kind: w.kind, name: w.name, line: w.line }]);
  }

  update(dt, bird, previous) {
    const p = bird.pos;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.4;
      this.explore(p[0], p[2]);
    }
    this.near.length = 0;
    for (const w of this.list) {
      const d = Math.hypot(p[0] - w.pos[0], p[2] - w.pos[2]);
      w.distance = d;
      if (d < 800) this.near.push(w);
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
    // Left far behind, it turns up again somewhere ahead.
    if (dist > 15000) {
      w.away += dt;
      if (w.away > 25) {
        w.away = 0;
        w.centre = [p[0] + Math.sin(bird.yaw + 0.5) * 6500, 820, p[2] - Math.cos(bird.yaw + 0.5) * 6500];
      }
    } else w.away = 0;
  }

  // Lazily computes exact deterministic shape metadata (decks, arch tunnel, solids) if WonderView hasn't streamed it yet.
  ensureShape(w) {
    if (w.decks) return;
    const builder = BUILDERS[w.kind];
    if (!builder) { w.decks = []; return; }
    const shape = builder(createRng(w.seed), w.biome);
    w.decks = shape.decks || [];
    if (!w.solids) w.solids = shape.solids;
    if (shape.arch) w.arch = shape.arch;
    if (shape.lamp) w.lamp = shape.lamp;
  }

  // Walkable surface on Floating Isle meadows, Arch upper crests, and Spire brazier terraces.
  // Returns { h, nx, ny, nz, kind, id } | null. refY filters out decks far overhead when beneath a wonder.
  deckAt(x, z, refY) {
    let best = null;
    for (const w of this.list) {
      if (w.kind === 'tree') continue;
      const dx = x - w.pos[0], dz = z - w.pos[2];
      const maxR = w.kind === 'isles' ? 520 : w.kind === 'arch' ? 240 : 40;
      if (Math.abs(dx) > maxR || Math.abs(dz) > maxR) continue;
      this.ensureShape(w);
      if (!w.decks?.length) continue;
      const c = Math.cos(w.yaw), s = Math.sin(w.yaw);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      for (const d of w.decks) {
        let ly = null, lnx = 0, lny = 1, lnz = 0;
        if (d.type === 'isle') {
          ly = isleDeckHeight(d, lx, lz);
          if (ly === null) continue;
          const e = 1.5;
          const hpx = isleDeckHeight(d, lx + e, lz), hmx = isleDeckHeight(d, lx - e, lz);
          const hpz = isleDeckHeight(d, lx, lz + e), hmz = isleDeckHeight(d, lx, lz - e);
          const gx = ((hpx ?? ly) - (hmx ?? ly)) / ((hpx !== null ? e : 0) + (hmx !== null ? e : 0) || 1);
          const gz = ((hpz ?? ly) - (hmz ?? ly)) / ((hpz !== null ? e : 0) + (hmz !== null ? e : 0) || 1);
          const nl = Math.hypot(gx, 1, gz) || 1;
          lnx = -gx / nl; lny = 1 / nl; lnz = -gz / nl;
        } else if (d.type === 'terrace') {
          if (Math.hypot(lx - d.cx, lz - d.cz) > d.r) continue;
          ly = d.cy;
          lnx = 0; lny = 1; lnz = 0;
        } else if (d.type === 'arch') {
          const sp = d.spine;
          let closest = null, bestD2 = 1e12;
          for (let i = 0; i < sp.length - 1; i++) {
            const a = sp[i], b = sp[i + 1];
            const ex = b.x - a.x, ez = b.z - a.z;
            const len2 = ex * ex + ez * ez || 1;
            const t = clamp(((lx - a.x) * ex + (lz - a.z) * ez) / len2);
            const sx = lerp(a.x, b.x, t), sy = lerp(a.y, b.y, t), sz = lerp(a.z, b.z, t), sr = lerp(a.r, b.r, t);
            const ox = lx - sx, oz = lz - sz;
            const d2 = ox * ox + oz * oz;
            if (d2 < bestD2) { bestD2 = d2; closest = { sx, sy, sz, sr, ox, oz, tx: ex, ty: b.y - a.y, tz: ez }; }
          }
          if (!closest) continue;
          const off = Math.sqrt(bestD2);
          if (off >= closest.sr * 0.84) continue;
          const rise = Math.sqrt(Math.max(0, closest.sr * closest.sr - off * off * 0.85));
          ly = closest.sy + rise;
          // Normal combines lateral tube curvature with longitudinal arch slope.
          const tl = Math.hypot(closest.tx, closest.ty, closest.tz) || 1;
          const tx = closest.tx / tl, ty = closest.ty / tl, tz = closest.tz / tl;
          let rx = closest.ox / closest.sr, ry = rise / closest.sr, rz = closest.oz / closest.sr;
          const along = rx * tx + ry * ty + rz * tz;
          rx -= tx * along; ry -= ty * along; rz -= tz * along;
          const rl = Math.hypot(rx, ry, rz) || 1;
          lnx = rx / rl; lny = ry / rl; lnz = rz / rl;
          if (lny < 0.52) continue;
        }
        if (ly === null) continue;
        const h = w.pos[1] + ly;
        if (refY !== undefined && h > refY + 12) continue;
        if (!best || h > best.h) {
          best = { h, nx: lnx * c + lnz * s, ny: lny, nz: -lnx * s + lnz * c, kind: w.kind, id: w.id };
        }
      }
    }
    return best;
  }

  // Arch Venturi wind-tunnel boost and Sky Whale wake slipstream: returns { lift, surge, dir, kind } | null.
  slipstreamAt(pos) {
    const x = Array.isArray(pos) ? pos[0] : pos.pos ? pos.pos[0] : pos.x;
    const y = Array.isArray(pos) ? pos[1] : pos.pos ? pos.pos[1] : pos.y;
    const z = Array.isArray(pos) ? pos[2] : pos.pos ? pos.pos[2] : pos.z;
    let best = null, bestEnv = 0.005;

    for (const w of this.list) {
      if (w.kind !== 'arch') continue;
      const dx = x - w.pos[0], dz = z - w.pos[2];
      if (Math.abs(dx) > 320 || Math.abs(dz) > 320) continue;
      this.ensureShape(w);
      const { half = 130, high = 190 } = w.arch || {};
      const c = Math.cos(w.yaw), s = Math.sin(w.yaw);
      const lx = dx * c - dz * s, lz = dx * s + dz * c, ly = y - w.pos[1];
      if (Math.abs(lx) > half * 0.82 || Math.abs(lz) > 120 || ly < -8 || ly > high - 42) continue;
      const across = 1 - smoothstep(half * 0.32, half * 0.82, Math.abs(lx));
      const vert = smoothstep(-8, 22, ly) * (1 - smoothstep(high - 88, high - 42, ly));
      const tunnel = 1 - smoothstep(24, 120, Math.abs(lz));
      const env = across * vert * tunnel;
      if (env > bestEnv) {
        bestEnv = env;
        best = {
          lift: 13 * env,
          surge: 24 * env,
          dir: V.norm([-Math.sin(w.yaw), 0.1, -Math.cos(w.yaw)]),
          kind: 'arch',
        };
      }
    }

    const wh = this.whale;
    if (wh) {
      const fx = Math.sin(wh.yaw), fz = -Math.cos(wh.yaw);
      const rx = x - wh.pos[0], rz = z - wh.pos[2];
      const back = -(rx * fx + rz * fz);
      if (back > 14 && back < 360) {
        const past = wh.angle - back / wh.radius;
        const wx = wh.centre[0] + Math.cos(past) * wh.radius;
        const wz = wh.centre[2] + Math.sin(past) * wh.radius;
        const wy = wh.centre[1] + Math.sin(past * 3.1) * 70;
        const rad = Math.hypot(x - wx, (y - wy) * 1.15, z - wz);
        if (rad < 72) {
          const env = smoothstep(14, 42, back) * (1 - smoothstep(220, 360, back)) * (1 - smoothstep(18, 72, rad));
          if (env > bestEnv) {
            bestEnv = env;
            best = {
              lift: 11 * env,
              surge: 18 * env,
              dir: V.norm([-Math.sin(past), Math.cos(past * 3.1) * 0.12, Math.cos(past)]),
              kind: 'whale',
            };
          }
        }
      }
    }
    return best;
  }

  // Ritual: ignite a Beacon Spire's hearth brazier via R call. Reveals landmarks within 15 km.
  igniteSpire(pos) {
    const x = Array.isArray(pos) ? pos[0] : pos.pos ? pos.pos[0] : pos.x;
    const y = Array.isArray(pos) ? pos[1] : pos.pos ? pos.pos[1] : pos.y;
    const z = Array.isArray(pos) ? pos[2] : pos.pos ? pos.pos[2] : pos.z;
    let target = null, bestD = 115;
    for (const w of this.list) {
      if (w.kind !== 'spire') continue;
      this.ensureShape(w);
      const lampY = w.pos[1] + (w.lamp ? w.lamp[1] : 155);
      const flat = Math.hypot(x - w.pos[0], z - w.pos[2]);
      const d = Math.min(Math.hypot(flat, y - lampY), flat < 95 && y > w.pos[1] + 60 ? flat : 1e9);
      if (d < bestD) { bestD = d; target = w; }
    }
    if (!target) return { lit: false, already: false, litBeacons: this.litBeacons, reveal: null };
    if (this.progress.litSpires.includes(target.id)) {
      return { lit: false, already: true, id: target.id, name: target.name, litBeacons: this.litBeacons, reveal: null };
    }
    this.discover(target);
    target.lit = true;
    this.progress.litSpires.push(target.id);
    const revealRadius = 15000;
    if (!this.progress.revealedSectors.some((s) => s.id === target.id)) {
      this.progress.revealedSectors.push({ id: target.id, x: Math.round(target.pos[0]), z: Math.round(target.pos[2]), r: revealRadius });
    }
    const revealed = this.revealSector(target.pos[0], target.pos[2], revealRadius, target.id);
    this.saveProgress();
    const reveal = { x: target.pos[0], z: target.pos[2], r: revealRadius, count: revealed.length, marks: revealed };
    this.events.push(['spireLight', { id: target.id, name: target.name, x: target.pos[0], y: target.pos[1], z: target.pos[2], litBeacons: this.litBeacons, reveal }]);
    return { lit: true, id: target.id, name: target.name, litBeacons: this.litBeacons, reveal };
  }

  // Ritual: call beneath a World Tree to wake its heartwood and expand wing breath (+0.1 up to 1.5x).
  blessTree(pos) {
    const x = Array.isArray(pos) ? pos[0] : pos.pos ? pos.pos[0] : pos.x;
    const y = Array.isArray(pos) ? pos[1] : pos.pos ? pos.pos[1] : pos.y;
    const z = Array.isArray(pos) ? pos[2] : pos.pos ? pos.pos[2] : pos.z;
    let target = null, bestD = 210;
    for (const w of this.list) {
      if (w.kind !== 'tree') continue;
      const flat = Math.hypot(x - w.pos[0], z - w.pos[2]);
      if (flat < bestD && y < w.pos[1] + 320) { bestD = flat; target = w; }
    }
    if (!target) return { blessed: false, already: false, breathScale: this.breathScale };
    if (this.progress.blessedTrees.includes(target.id)) {
      return { blessed: false, already: true, id: target.id, name: target.name, breathScale: this.breathScale };
    }
    this.discover(target);
    target.blessed = true;
    this.progress.blessedTrees.push(target.id);
    this.progress.breathScale = clamp(Math.round((this.progress.breathScale + 0.1) * 10) / 10, 1.0, 1.5);
    this.saveProgress();
    this.events.push(['treeBless', { id: target.id, name: target.name, x: target.pos[0], y: target.pos[1], z: target.pos[2], breathScale: this.breathScale }]);
    return { blessed: true, id: target.id, name: target.name, breathScale: this.breathScale };
  }

  // Context prompt when near an unlit Beacon Spire or unblessed Mother Tree.
  prompt(body) {
    if (!body || body.form === 'dolphin') return null;
    for (const w of this.near) {
      const flat = Math.hypot(body.x - w.pos[0], body.z - w.pos[2]);
      if (w.kind === 'spire' && !w.lit && flat < 45 && body.y > w.pos[1] + 80) return 'R — light the beacon';
      if (w.kind === 'tree' && !w.blessed && flat < 140 && body.y < w.pos[1] + 240) return 'R — wake the heartwood';
    }
    return null;
  }

  // Spheres the bird cannot pass through, for what is close.
  obstacles(p) {
    const out = [];
    for (const w of this.near) {
      if (!w.solids) this.ensureShape(w);
      if (!w.solids) continue;
      const c = Math.cos(w.yaw), s = Math.sin(w.yaw);
      for (const o of w.solids) {
        const world = [w.pos[0] + o.c[0] * c + o.c[2] * s, w.pos[1] + o.c[1], w.pos[2] - o.c[0] * s + o.c[2] * c];
        if (Math.abs(world[0] - p[0]) < o.r + 30 && Math.abs(world[2] - p[2]) < o.r + 30) {
          out.push({ c: world, r: o.r, ry: o.ry || o.r, id: w.id });
        }
      }
    }
    return out;
  }

  drain() {
    return this.events.splice(0);
  }
}
