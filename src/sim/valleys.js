// Two resting places beneath the old landmarks. The mare's run ends inside
// the carved spiral. The bell hangs over the eastern face of the Needle.
import { CUT } from '../world/carving.js';
import { clamp, lerp } from '../core/math.js';

const MEADOW = [
  [-962, 6206], [-806, 6074], [-602, 6042], [-479, 5924],
  [-402, 5740], [-284, 5643], [-113, 5626], [38, 5680], [CUT.x, CUT.z],
];
const EYRIE = [-2792, 3224];

// The islands often float over open water. Look for a continuous strip
// of land *beside* them. A dry centre alone can leave the rider on a
// cliff during a dodge. The first sample of a strip is the landing run-in.
function pasture(land, islands, path) {
  const samples = [], lanes = [];
  const step = 20, count = 101;
  for (const radius of [0, 615, 1370, 2270]) {
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / (radius ? 4 : 8) + radius * .002;
      const dx = Math.cos(angle), dz = Math.sin(angle);
      lanes.push(samples.length);
      for (let j = 0; j < count; j++) {
        const t = (j - 50) * step;
        for (const r of [radius - 11, radius, radius + 11]) {
          samples.push([islands.pos[0] + dx * t - dz * r, islands.pos[2] + dz * t + dx * r]);
        }
      }
    }
  }
  const heights = land.query(samples, 3);
  let best, score = 0;
  for (const start of lanes) {
    let from = 0, previous = null, rough = 0;
    for (let j = 0; j < count; j++) {
      const k = start + j * 3 + 1;
      const h = heights[k].h, l = heights[k - 1].h, r = heights[k + 1].h;
      const slope = Math.abs(h - (previous ?? h)) / step;
      const tilt = Math.max(Math.abs(l - h), Math.abs(r - h)) / 11;
      previous = h;
      if (Math.min(l, r, h) < 2 || slope > .42 || tilt > .55) {
        from = j + 1;
        rough = 0;
        continue;
      }
      rough += slope + tilt;
      const n = j - from - 1;
      if (n < 15) continue;
      const [x, z] = samples[k], d = Math.hypot(x - islands.pos[0], z - islands.pos[2]);
      const value = Math.min(n, 66) - rough * .9 - d / 340;
      if (value <= score) continue;
      score = value;
      best = [samples[start + (from + 1) * 3 + 1], samples[k]];
    }
  }
  // On a tiny island the opening ride already has continuous dry footing.
  const [[x, z], [u, v]] = best || [[path.x, path.z], [path.stone.x, path.stone.z]];
  return Array.from({ length: 9 }, (_, i) => [lerp(x, u, i / 8), lerp(z, v, i / 8)]);
}

// Sample the exact patch the fight will occupy, including both sidesteps
// from the landing. The old straight-line survey could put the player high
// above the Bell even when the view from the opposite side was level.
function belfry(land, tower, road) {
  const samples = [], options = [];
  const offsets = [[0, 0], [17, 0], [9, 0], [16, 6], [16, -6], [13, 12], [13, -12],
    [0, 17], [0, -17], [-17, 0], [32, 0], [0, 32], [0, -32], [-32, 0]];
  for (const radius of [143, 258, 417, 650, 973, 1410, 2030, 2890]) {
    for (let i = 0; i < 18; i++) {
      const a = i * Math.PI / 9 + radius / 223, dx = Math.sin(a), dz = -Math.cos(a);
      const x = tower.pos[0] + dx * radius, z = tower.pos[2] + dz * radius;
      if (road.closest({ x, z }).distance < 142) continue;
      options.push({ x, z, heading: a + Math.PI, radius, start: samples.length });
      for (const [t, w] of offsets) samples.push([x + dx * t - dz * w, z + dz * t + dx * w]);
    }
  }
  const heights = land.query(samples, 2);
  let best, score = Infinity;
  for (const site of options) {
    const h = heights[site.start].h;
    let cost = site.radius / 160;
    for (let j = 0; j < offsets.length; j++) {
      const y = heights[site.start + j].h, dy = Math.abs(y - h);
      const limit = j < 7 ? 6 : j < 10 ? 10 : 20;
      cost += dy * (j < 7 ? .45 : .12) + Math.max(0, dy - limit) * 20 + Math.max(0, 2 - y) * 300;
    }
    if (cost >= score) continue;
    best = site;
    score = cost;
  }
  // The middle of the mare's road is a proven approach, away from
  // her starting line. It remains playable when the tower is all cliff.
  return score < 150 ? best : road.at(road.length * .73);
}

function track(points) {
  const lengths = [0];
  for (let j = 1; j < points.length; j++) {
    const [x, z] = points[j], [a, b] = points[j - 1];
    lengths.push(lengths[j - 1] + Math.hypot(x - a, z - b));
  }
  const length = lengths.at(-1);
  function sample(s) {
    let j = 1;
    while (j < lengths.length - 1 && s > lengths[j]) j++;
    const a = points[j - 1], b = points[j], t = (s - lengths[j - 1]) / (lengths[j] - lengths[j - 1] || 1);
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  }
  // Smooth both position and heading through a bend.
  function at(s) {
    const k = Math.min(length / 28, 34);
    const [x, z] = sample(s), [u, v] = sample(s - k), [m, n] = sample(s + k);
    return { x: (u + 2*x + m) / 4, z: (v + 2*z + n) / 4, heading: Math.atan2(m - u, v - n) };
  }
  function closest(b) {
    let along = 0, distance = Infinity;
    for (let j = 1; j < points.length; j++) {
      const [x, z] = points[j - 1], dx = points[j][0] - x, dz = points[j][1] - z;
      const t = clamp(((b.x - x) * dx + (b.z - z) * dz) / (dx * dx + dz * dz || 1));
      const d = Math.hypot(b.x - x - t * dx, b.z - z - t * dz);
      if (d < distance) { distance = d; along = lerp(lengths[j - 1], lengths[j], t); }
    }
    return { along, distance };
  }
  return { at, closest, length, points };
}

export function valleys(seed, land, path, islands, tower) {
  const road = track(seed === 42 ? MEADOW : pasture(land, islands, path));
  const point = road.at(0);
  const hill = seed === 42 ? { x: EYRIE[0], z: EYRIE[1], heading: 1.32 } : belfry(land, tower, road);
  const places = [point, hill].map((p, i) => {
    const { x, z, heading } = p;
    const spot = { x: x - Math.sin(heading) * 17, z: z + Math.cos(heading) * 17, heading,
      form: i ? 'human' : 'horse' };
    const [here, perch] = land.query([[x, z], [spot.x, spot.z]], 2);
    return { kind: i ? 'bell' : 'herd', name: i ? 'The Bell of Morrow' : 'The Turning Herd',
      pos: [x, here.h, z], spot: { ...spot, h: perch.h }, voice: i ? tower : islands };
  });
  return { road, meadow: places[0], eyrie: places[1] };
}
