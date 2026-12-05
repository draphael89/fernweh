// Landmarks are laid down once per stretch of ocean. The spine of each rock is also
// its swim collision shape, so the opening the dolphin sees is the one it swims through.
import { createRng, hashInts } from '../core/rng.js';

const CELL = 285;
const KINDS = {
  reefArch: ['The Gorgonian Gate', 'A limestone span, pink with sea fans. The water drops away beyond it.'],
  ventField: ['The Ember Vents', 'Mineral chimneys rise from the dark. Their crowns glimmer in the current.'],
  choirPillars: ['The Drowned Choir', 'Tall fluted spires lean toward a little clearing on the seabed.'],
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
};
function siteForCell(seed, i, j, land) {
  if (i === 0 && j === -1) return null;
  const home = i === 0 && j === 0;
  const rng = createRng(hashInts(seed, i, j, 43091));
  const x = home ? 0 : (i + rng.range(-0.26, 0.26)) * CELL;
  const z = home ? 0 : (j + rng.range(-0.26, 0.26)) * CELL;
  const floor = land.heightAt(x, z);
  if (floor > -13) return null;
  // Keep each formation and name stable as the distant coarse bed gives way to the fine probe.
  const kind = home ? 'reefArch' : rng.pick(['reefArch', 'choirPillars', 'ventField']);
  const yaw = home ? 0 : rng() * Math.PI * 2;
  const scale = Math.min(home ? 1 : rng.range(0.8, 1.3), (-floor - 2) / 22);
  const [homeName, line] = KINDS[kind];
  const prefix = rng.pick(['Aru', 'Cal', 'Elo', 'Ira', 'Lio', 'Nen', 'Oro', 'Sae', 'Tal', 'Vel', 'Ysa', 'Una']);
  const suffix = rng.pick(['mei', 'wen', 'rith', 'ara', 'mir', 'dra', 'sil', 'ven', 'ris', 'ran', 'los', 'rin']);
  const local = { reefArch: 'Gate', ventField: 'Vents', choirPillars: 'Spires' }[kind];
  const name = home ? homeName : `${prefix}${suffix} ${local}`;
  return {
    id: `sea-${i}.${j}`,
    kind,
    name,
    line,
    x,
    y: floor + (kind === 'reefArch' ? 9 : 6) * scale,
    z,
    floor,
    yaw,
    scale,
  };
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
    y: floor + 8,
    z,
    floor,
    yaw: 0.37,
    scale: 1.18,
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
  return sites;
}
export function seaObstacleAt(seed, x, y, z, land) {
  const site =
    Math.abs(x + 34) < 36 && Math.abs(z + 215) < 36
      ? homeVents(land)
      : siteForCell(seed, Math.round(x / CELL), Math.round(z / CELL), land);
  if (!site || Math.abs(x - site.x) > 36 || Math.abs(z - site.z) > 36 || y > site.floor + 40) return null;
  const c = Math.cos(site.yaw),
    s = Math.sin(site.yaw),
    k = site.scale;
  const dx = x - site.x,
    dz = z - site.z;
  const p = [(dx * c + dz * s) / k, (y - site.floor) / k, (-dx * s + dz * c) / k];
  let hit = null;
  for (const spine of seaStoneSpines[site.kind])
    for (let i = 1; i < spine.length; i++) {
      const a = spine[i - 1],
        b = spine[i],
        vx = b[0] - a[0],
        vy = b[1] - a[1],
        vz = b[2] - a[2];
      const t = Math.max(
        0,
        Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy + (p[2] - a[2]) * vz) / (vx * vx + vy * vy + vz * vz))
      );
      const ax = p[0] - a[0] - vx * t,
        ay = p[1] - a[1] - vy * t,
        az = p[2] - a[2] - vz * t,
        distance = Math.hypot(ax, ay, az);
      const depth = (a[3] + (b[3] - a[3]) * t - distance) * k + 0.65;
      if (depth > 0 && (!hit || depth > hit.depth)) {
        const d = distance || 1;
        hit = { nx: (ax * c - az * s) / d, ny: distance ? ay / d : 1, nz: (ax * s + az * c) / d, depth };
      }
    }
  return hit;
}
