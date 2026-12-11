// Landmarks are laid down once per stretch of ocean. The spine of each rock is also
// its swim collision shape, so the opening the dolphin sees is the one it swims through.
import { createRng, hashInts } from '../core/rng.js';
import { ventCurrent } from './vent-current.js';
import { FAR_FROM } from './provinces.js';

const CELL = 285;
const KINDS = {
  reefArch: ['The Gorgonian Gate', 'A limestone span, pink with sea fans. The water drops away beyond it.'],
  ventField: ['The Ember Vents', 'Mineral chimneys rise from the dark. Their crowns glimmer in the current.'],
  choirPillars: ['The Drowned Choir', 'Tall fluted spires lean toward a little clearing on the seabed.'],
  fossilReef: [
    'The Ribbed Vault',
    'A stone canopy grew here when the sea was young. Its ribs frame a passage through the reef.',
  ],
};
// A spine is a sequence of [x,y,z,radius] in metres, with y relative to the bed.
export const seaStoneSpines = {
  reefArch: [
    [
      [-13, -2, 1, 5],
      [-12, 3, 1, 4.8],
      [-10.5, 8, 0.6, 3.9],
      [-9, 12.8, -0.4, 3.1],
      [-5, 16, -1.4, 2.5],
      [-0.7, 17, -1.8, 2.3],
      [3.6, 16.2, -1.5, 2.2],
      [8.2, 13.3, -0.6, 2.65],
      [11.3, 9, 0.3, 3.5],
      [12.1, 4, 1.1, 4.5],
      [14, -2, 1.6, 5.4],
    ],
    [
      [11, -1, -0.8, 3.2],
      [13.6, 4, -1.6, 2.5],
      [15.6, 6.3, -3.2, 1.55],
      [18.1, 5.6, -4, 1.4],
      [20.1, 2.7, -4.5, 1.9],
      [21.4, -1.5, -4.7, 2.7],
    ],
  ],
  ventField: [
    [
      [-5, -2, 3, 3.7],
      [-5, 3, 3, 2.7],
      [-5.5, 8, 3.4, 1.5],
      [-6, 11, 3, 1.25],
    ],
    [
      [4, -2, -3, 4.3],
      [4.4, 4, -3.5, 3.15],
      [5.3, 10, -3.2, 2.3],
      [5, 17, -2, 1.5],
    ],
    [
      [1, -2, -10, 3.5],
      [0, 4, -10, 2.35],
      [-1, 9, -11, 1.2],
    ],
    [
      [10, -2, 3, 3],
      [10, 2, 3, 2.6],
      [10.6, 6.2, 3.1, 1.35],
    ],
  ],
  choirPillars: [
    [
      [-12, -2, 2, 3.5],
      [-12, 6, 2, 2.6],
      [-11, 15, 2, 1.8],
      [-9.6, 23, 1.5, 0.5],
    ],
    [
      [-6, -2, -7, 2.7],
      [-6, 7, -7, 2.1],
      [-5.8, 17, -7.5, 0.55],
    ],
    [
      [2, -2, -11, 3.7],
      [2, 10, -11, 2.5],
      [2.6, 21, -10.7, 1.3],
      [4, 28, -10, 0.35],
    ],
    [
      [10, -2, -7, 3],
      [10, 8, -7, 2.4],
      [9.3, 18, -7, 0.5],
    ],
    [
      [13, -2, 2, 3],
      [13, 6, 2, 2.1],
      [12, 14, 2.5, 0.65],
    ],
  ],
  fossilReef: [],
};
// Opposing ribs of an old colonial reef. The tips turn back toward the open
// water, leaving a route under the vault and between the individual ribs.
for (let i = 0; i < 7; i++) {
  const z = (i - 3) * 8.5;
  const fullness = Math.sin(((i + 1) / 8) * Math.PI);
  for (const side of [-1, 1]) {
    const height = (23 + 15 * fullness) * (side < 0 ? 0.94 : 1.07);
    const width = 12 + 8.5 * fullness;
    seaStoneSpines.fossilReef.push([
      [width * side, -5, z, 3.3],
      [(width + 1.3) * side, height * 0.26, z + 1.4, 2.9],
      [width * side, height * 0.57, z + 3.2, 2.4],
      [width * side * 0.68, height * 0.87, z + 4.9, 1.95],
      [width * side * (side < 0 ? 0.18 : 0.07), height, z + 6.2, 1.45],
      [width * side * (side < 0 ? -0.08 : -0.22), height - 2.2, z + 7.6, 0.4],
    ]);
  }
}

function homeFossil(land) {
  const x = -52,
    z = -105,
    floor = land.heightAt(x, z);
  if (floor > -72) return null;
  return {
    id: 'sea-home-fossil',
    kind: 'fossilReef',
    name: 'The Ribbed Vault',
    line: 'Two banks of fossil coral bend across a shelf. Through the last arch, pale crowns catch the light along the western ridge.',
    x,
    y: floor + 18,
    z,
    floor,
    yaw: 0.32,
    scale: 1,
  };
}
const siteCaches = new WeakMap();

function chooseFoundation(x, z, yaw, scale, kind, height, i, j, bed) {
  // Test the footprint of each column, both ends of a span, and the open passage.
  const local = [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]];
  for (const spine of seaStoneSpines[kind])
    for (const [sx, sy, sz, r] of [spine[0], spine.at(-1)])
      if (sy < 0)
        for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]])
          local.push([sx + dx, sz + dz]);
  const originFloor = bed(x, z);
  let best;
  function search(turn, size, entireCell) {
    const c = Math.cos(turn), s = Math.sin(turn);
    const samples = local.map(([px, pz]) => [px * c - pz * s, px * s + pz * c]);
    function consider(xx, zz) {
      const floor = bed(xx, zz);
      if (!Number.isFinite(floor) || floor > -13) return;
      const k = Math.min(size, (-floor - 2) / height);
      if (k < Math.min(scale * 0.7, (-originFloor - 2) / height, 0.56)) return;
      const penalty = Math.hypot(xx - x, zz - z) * 0.048 + Math.abs(floor - originFloor) * 0.018 +
        9 * (1 - size / scale) + (turn === yaw ? 0 : 0.8);
      if (best && penalty >= best.score) return;
      const budget = best ? best.score - penalty : Infinity;
      const limit = (3.5 + budget) * k;
      let relief = 0;
      for (const [sx, sz] of samples) {
        const px = xx + sx * k, pz = zz + sz * k;
        // Stay on the sampled 256 m square and inside the original collision cell.
        if (Math.abs(px - i * CELL) > 124 || Math.abs(pz - j * CELL) > 124) return;
        relief = Math.max(relief, Math.abs(bed(px, pz) - floor));
        if (relief > limit) return;
      }
      const steep = Math.max(0, relief / k - 3.5);
      const score = steep * (1 + 0.2 * steep) + penalty;
      if (!best || score < best.score) best = { x: xx, z: zz, floor, scale: k, yaw: turn, score, relief };
    }
    consider(x, z);
    if (best && best.x === x && best.z === z && best.relief <= 6 * best.scale) return;
    if (entireCell) {
      for (let dz = -108; dz <= 108; dz += 12)
        for (let dx = -108; dx <= 108; dx += 12)
          consider(i * CELL + dx, j * CELL + dz);
    } else {
      for (let dz = -72; dz <= 72; dz += 12)
        for (let dx = -72; dx <= 72; dx += 12)
          if (dx * dx + dz * dz <= 72 * 72 && Math.abs(x + dx - i * CELL) <= 120 && Math.abs(z + dz - j * CELL) <= 120)
            consider(x + dx, z + dz);
    }
  }
  search(yaw, scale, false);
  if (best && best.relief <= 6 * best.scale) return best;
  // A whole canyon wall can occupy the original neighbourhood. Look across the cell
  // for a terrace, and turn the span along the contour before reducing its size.
  for (const factor of [1, 0.74, 0.52]) {
    for (const angle of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) {
      search(yaw + angle, scale * factor, true);
      if (best && best.relief <= 5 * best.scale) return best;
    }
  }
  return best;
}

function fitCollision(site, bed) {
  const c = Math.cos(site.yaw), s = Math.sin(site.yaw), k = site.scale;
  return seaStoneSpines[site.kind].map(spine => spine.map(([x, y, z, r]) => {
    if (y >= site.seatHeight) return [x, y, z, r];
    const h = bed(site.x + (x * c - z * s) * k, site.z + (x * s + z * c) * k);
    const t = Math.max(0, y / site.seatHeight), weight = 1 - t * t * (3 - 2 * t);
    return [x, y + (h - site.floor) * weight / k, z, r];
  }));
}

// The site a cell holds, or null; kept per land object. src/world/guarded.js asks with its own.
export function siteForCell(seed, i, j, land) {
  if (i === 0 && j === 0) return buildSite(seed, i, j, land);
  let cache = siteCaches.get(land);
  if (!cache) siteCaches.set(land, cache = new Map());
  const key = seed + ':' + i + '.' + j;
  if (cache.has(key)) return cache.get(key);
  const site = buildSite(seed, i, j, land);
  if (cache.size >= 128) cache.delete(cache.keys().next().value);
  cache.set(key, site);
  return site;
}

// A cell on the rim of home reads a patch of bed that reaches into the far lands
// (src/world/provinces.js). Its site is laid on the bed as it was before they rose, so that
// every site about home is the site it always was; one that would stand past the rim is laid
// on the bed as it is, and kept if it stands past the rim there too.
const RIM = 190;
function buildSite(seed, i, j, land) {
  if (!land.readBedPatch || Math.abs(Math.hypot(i * CELL, j * CELL) - FAR_FROM) > RIM) return buildOn(seed, i, j, land, false);
  const was = buildOn(seed, i, j, land, true);
  if (!was || Math.hypot(was.x, was.z) <= FAR_FROM) return was;
  const now = buildOn(seed, i, j, land, false);
  return now && Math.hypot(now.x, now.z) > FAR_FROM ? now : null;
}

function buildOn(seed, i, j, land, first) {
  if (i === 0 && j === -1) return null;
  const home = i === 0 && j === 0;
  const rng = createRng(hashInts(seed, i, j, 43091));
  let x = home ? 0 : (i + rng.range(-0.26, 0.26)) * CELL;
  let z = home ? 0 : (j + rng.range(-0.26, 0.26)) * CELL;
  // Laid on the bed as it was made, so that nothing cast elsewhere moves a site (src/world/guarded.js).
  const bed = !home && land.readBedPatch ? land.readBedPatch(i * CELL, j * CELL, true, first) : (xx, zz) => land.heightAt(xx, zz);
  let floor = bed(x, z);
  if (floor > -13) return null;
  // Keep each formation and name stable as the distant coarse bed gives way to the fine probe.
  const family = home ? 'reefArch' : rng.pick(['reefArch', 'choirPillars', 'ventField']);
  let yaw = home ? 0 : rng() * Math.PI * 2;
  // Occasional pillar colonies form a broad vaulted reef.
  const isFossil = family === 'choirPillars' && hashInts(seed, i, j, 812) % 5 === 0;
  const kind = isFossil ? 'fossilReef' : family;
  const height = isFossil ? 44 : kind === 'choirPillars' ? 31 : 22;
  const size = home ? 1 : rng.range(0.72, 1.56);
  let scale = Math.min(size, (-floor - 2) / height), seatHeight = 0;
  if (!home) {
    const anchor = chooseFoundation(x, z, yaw, size, kind, height, i, j, bed);
    if (!anchor) return null;
    ({ x, z, floor, scale, yaw } = anchor);
    // Ease a raised foot into a long enough section of shaft to keep it upright.
    seatHeight = Math.max(6, 2 + 1.7 * anchor.relief / scale);
  }
  const [homeName, line] = KINDS[kind];
  const prefix = rng.pick(['Aru', 'Cal', 'Elo', 'Ira', 'Lio', 'Nen', 'Oro', 'Sae', 'Tal', 'Vel', 'Ysa', 'Una']);
  const suffix = rng.pick(['mei', 'wen', 'rith', 'ara', 'mir', 'dra', 'sil', 'ven', 'ris', 'ran', 'los', 'rin']);
  const local = { reefArch: 'Gate', ventField: 'Vents', choirPillars: 'Spires', fossilReef: 'Vault' }[kind];
  const name = home ? homeName : `${prefix}${suffix} ${local}`;
  const site = {
    id: `sea-${i}.${j}`,
    kind,
    name,
    line,
    x,
    y: floor + (isFossil ? 18 : kind === 'reefArch' ? 9 : 6) * scale,
    z,
    floor,
    yaw,
    scale,
    seatHeight,
  };
  if (!home) {
    site.footing = fitCollision(site, bed);
    site.current = ventCurrent(site, i * CELL, j * CELL, bed);
  }
  return site;
}
function homeVents(land) {
  const x = -34,
    z = -215,
    floor = land.heightAt(x, z);
  if (floor > -100) return null;
  return {
    id: 'sea-home-vents',
    kind: 'ventField',
    name: 'The Ember Vents',
    line: KINDS.ventField[1],
    x,
    y: floor + 11,
    z,
    floor,
    yaw: 0.37,
    scale: 1.63,
  };
}
export function nearbySeaSites(seed, x, z, land) {
  const sites = [],
    i = Math.round(x / CELL),
    j = Math.round(z / CELL);
  for (let dz = -1; dz <= 1; dz++)
    for (let dx = -1; dx <= 1; dx++) {
      const site = siteForCell(seed, i + dx, j + dz, land);
      if (site) sites.push(site);
    }
  if (Math.hypot(x + 34, z + 215) < 345) {
    const vents = homeVents(land);
    if (vents) sites.push(vents);
  }
  if (Math.hypot(x + 52, z + 105) < 345) {
    const fossil = homeFossil(land);
    if (fossil) sites.push(fossil);
  }
  return sites;
}
// Centre-only queries serve the camera and echo tests. The moving swimmer also
// has a tapered melon, rostrum and tailstock along its posed longitudinal axis.
const POINT_PROBE = [[0, .65]];
export const DOLPHIN_SECTIONS = [[0, .65], [1.34, .39], [2.28, .15], [-1.22, .31], [-2.10, .20]];
export function seaObstacleAt(seed, x, y, z, land, swimAxis) {
  let site;
  if (Math.hypot(x + 52, z + 105) < 45) site = homeFossil(land);
  else if (Math.hypot(x + 34, z + 215) < 42) site = homeVents(land);
  else site = siteForCell(seed, Math.round(x / CELL), Math.round(z / CELL), land);
  if (!site || Math.abs(x - site.x) > 65 || Math.abs(z - site.z) > 65 || y > site.floor + 67) return null;
  const c = Math.cos(site.yaw),
    s = Math.sin(site.yaw),
    k = site.scale;
  const dx = x - site.x,
    dz = z - site.z;
  const px = (dx * c + dz * s) / k, py = (y - site.floor) / k, pz = (-dx * s + dz * c) / k;
  let fx = 0, fy = 0, fz = 0;
  if (swimAxis) {
    fx = (swimAxis[0] * c + swimAxis[2] * s) / k;
    fy = swimAxis[1] / k;
    fz = (-swimAxis[0] * s + swimAxis[2] * c) / k;
  }
  const sections = swimAxis ? DOLPHIN_SECTIONS : POINT_PROBE;
  let hit = null;
  for (const spine of site.footing ?? seaStoneSpines[site.kind]) {
    for (let i = 1; i < spine.length; i++) {
      const a = spine[i - 1], b = spine[i];
      const vx = b[0] - a[0], vy = b[1] - a[1], vz = b[2] - a[2];
      const inv = 1 / (vx * vx + vy * vy + vz * vz);
      for (const [along, radius] of sections) {
        const qx = px + along * fx - a[0], qy = py + along * fy - a[1], qz = pz + along * fz - a[2];
        const t = Math.max(0, Math.min(1, (qx * vx + qy * vy + qz * vz) * inv));
        const ax = qx - vx * t, ay = qy - vy * t, az = qz - vz * t;
        const distance = Math.hypot(ax, ay, az);
        const depth = (a[3] + (b[3] - a[3]) * t - distance) * k + radius;
        if (depth > 0 && (!hit || depth > hit.depth)) {
          const d = distance || 1;
          hit = { nx: (ax * c - az * s) / d, ny: distance ? ay / d : 1, nz: (ax * s + az * c) / d, depth };
        }
      }
    }
  }
  return hit;
}
