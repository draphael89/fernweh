// A school follows the shelf into the open passage beneath the fossil ribs.
// The gentle curves and uniform metre spacing let fish travel at a steady speed.
import { clamp, lerp, smoothstep, TAU, V } from '../core/math.js';
import { createRng, hashInts } from '../core/rng.js';

const HOME = [
  [22, -12.5, -31],
  [14, -11.6, -27],
  [4, -12.2, -28],
  [-5, -14.5, -32],
  [-13, -18.1, -38],
  [-18, -27, -47],
  [-20, -41, -55],
  [-27, -59, -62],
  [-39, -80, -65.5],
  [-51, -99, -65.6],
  [-60.0, -110.7, -70.5],
  [-61.6, -112.7, -80],
  [-58.1, -112.5, -91],
  [-52, -111, -105],
  [-48, -110.5, -119],
  [-43.3, -114, -133],
  [-38, -124, -144],
];
const SECTOR = 196;
const SKEW = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-.72, -.72], [-.72, .72], [.72, -.72], [.72, .72]];

function spline(a, b, c, d, u) {
  return b.map((v, i) =>
    v +
    .5 * u * ((c[i] - a[i]) + u * ((2 * a[i] - 5 * v + 4 * c[i] - d[i]) + u * (-a[i] + 3 * v - 3 * c[i] + d[i])))
  );
}

function formChannel(points, bed, count, signature, home) {
  const stations = [], distances = [], safe = [];
  let total = 0, lowest = Infinity;
  for (let k = 0; k < points.length - 1; k++) {
    const a = points[Math.max(0, k - 1)],
      b = points[k],
      c = points[k + 1],
      d = points[Math.min(points.length - 1, k + 2)];
    const steps = Math.ceil(V.dist(b, c) / 1.35);
    for (let j = 0; j < steps + (k === points.length - 2 ? 1 : 0); j++) {
      const p = spline(a, b, c, d, j / steps);
      // Bound the full shoal, including an outward escape. The 2 m terrain is
      // sampled once while building the channel, never read back during a turn.
      let ledge = -Infinity;
      for (const [dx, dz] of SKEW) ledge = Math.max(ledge, bed(p[0] + 9 * dx, p[2] + 9 * dz));
      if (!Number.isFinite(ledge) || ledge > -8) return null;
      p[1] = Math.min(-5.8, Math.max(p[1], ledge + 4.8));
      lowest = Math.min(lowest, p[1]);
      if (!home && p[1] - lowest > 12) return null;
      if (stations.length) total += V.dist(stations.at(-1), p);
      stations.push(p);
      safe.push(ledge + 1.4);
      distances.push(total);
    }
  }
  if (!home && stations[0][1] - stations.at(-1)[1] < 16) return null;
  const length = Math.ceil(total);
  const path = new Float32Array((length + 1) * 4);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let j = 0;
  for (let i = 0; i <= length; i++) {
    const at = i * total / length;
    while (j + 2 < stations.length && distances[j + 1] < at) j++;
    const u = (at - distances[j]) / (distances[j + 1] - distances[j]);
    for (let a = 0; a < 3; a++) {
      const p = lerp(stations[j][a], stations[j + 1][a], u);
      path[i * 4 + a] = p;
      min[a] = Math.min(min[a], p - 10);
      max[a] = Math.max(max[a], p + 10);
    }
    path[i * 4 + 3] = Math.max(safe[j], safe[j + 1]);
  }
  const rng = createRng(signature), ranks = [];
  for (let i = 0; i < count; i++) {
    const angle = rng() * TAU, radius = Math.sqrt(rng());
    ranks.push({
      start: (i + rng()) / count * length,
      phase: rng() * TAU,
      side: radius * Math.cos(angle),
      lift: radius * Math.sin(angle),
      size: rng.range(.83, 1.37),
      tilt: rng.range(-.38, .38),
    });
  }
  return { path, length, ranks, min, max, home };
}

function onSlope(x, z, rng, bed) {
  const centre = bed(x, z);
  if (centre > -58 || centre < -295) return null;
  let bestDrop = 27, banks = null;
  const offset = rng() * TAU;
  for (let j = 0; j < 8; j++) {
    const dx = Math.cos(offset + j * TAU / 8), dz = Math.sin(offset + j * TAU / 8);
    const high = bed(x - 36 * dx, z - 36 * dz), low = bed(x + 36 * dx, z + 36 * dz);
    const drop = high - low;
    if (high > -30 || low < -400 || drop < bestDrop || drop > 145) continue;
    bestDrop = drop;
    banks = { dx, dz, high, low };
  }
  if (!banks) return null;
  const { dx, dz, high, low } = banks;
  const knots = [];
  for (let k = 0; k < 6; k++) {
    const t = k / 5, along = 72 * (t - .5), across = 5.2 * Math.sin(t * 1.5 * Math.PI);
    const px = x + along * dx - across * dz, pz = z + along * dz + across * dx;
    knots.push([px, Math.max(bed(px, pz) + 15, lerp(high + 11, low + 23, t)), pz]);
  }
  return knots;
}

// Only the neighbouring seeded slopes need exploring. A negative result is
// cached too, so an empty open-ocean cell never causes more terrain readbacks.
export class SilverChannels {
  constructor(seed, land) {
    this.seed = seed;
    this.land = land;
    this.cache = new Map();
  }
  around(x, y, z, sites) {
    if (y < -490) return [];
    const result = [];
    if (Math.hypot(x + 25, z + 81) < 235 && y > -257) {
      if (this.home === undefined) {
        const bed = this.land.readBedPatch(-26, -83);
        this.home = formChannel(HOME, bed, 1120, hashInts(this.seed, 78721), true);
      }
      if (this.home) result.push(this.home);
    }
    const col = Math.floor(x / SECTOR), row = Math.floor(z / SECTOR);
    for (let j = row - 1; j <= row + 1; j++) {
      for (let i = col - 1; i <= col + 1; i++) {
        const seed = hashInts(this.seed, i, j, 51719), rng = createRng(seed);
        if (rng() > .36) continue;
        const cx = (i + rng.range(.19, .81)) * SECTOR, cz = (j + rng.range(.19, .81)) * SECTOR;
        if (Math.hypot(cx, cz) < 280 || Math.hypot(cx - x, cz - z) > 145) continue;
        const key = i + ',' + j;
        if (!this.cache.has(key)) {
          let channel = null;
          if (!sites.some((s) => Math.hypot(s.x - cx, s.z - cz) < 103)) {
            const bed = this.land.readBedPatch(cx, cz);
            const points = onSlope(cx, cz, rng, bed);
            if (points) channel = formChannel(points, bed, 170 + rng.int(64), seed, false);
          }
          if (this.cache.size >= 96) this.cache.delete(this.cache.keys().next().value);
          this.cache.set(key, channel);
        }
        const channel = this.cache.get(key);
        if (channel) result.push(channel);
      }
    }
    return result;
  }
}

// Each animal keeps its rank as the ribbon turns. A bend in the shoal travels
// more slowly than the fish themselves. The dolphin leaves a short open wake.
export function silverFishPose(channel, rank, time, swimmer, out) {
  const { path, length } = channel;
  const travelled = rank.start + time * (channel.home ? 1.85 : 1.36);
  const dist = travelled - length * Math.floor(travelled / length);
  const i = Math.min(length - 1, Math.floor(dist)), u = dist - i, a = i * 4, b = a + 4;
  let x = lerp(path[a], path[b], u), y = lerp(path[a + 1], path[b + 1], u), z = lerp(path[a + 2], path[b + 2], u);
  const dx = path[b] - path[a], dy = path[b + 1] - path[a + 1], dz = path[b + 2] - path[a + 2];
  const flat = Math.max(.008, Math.hypot(dx, dz)), sideX = -dz / flat, sideZ = dx / flat;
  const pressure = .5 + .5 * Math.sin(.096 * dist - .17 * time + .64 * Math.sin(.17 * dist));
  const wave = dist * .145 - time * .54, fork = Math.sin(wave) * .78;
  const wide = (channel.home ? 2.35 : 1.65) * (0.75 + .55 * pressure);
  const sideways = rank.side * wide + fork + .31 * Math.sin(rank.phase + .56 * time);
  x += sideX * sideways;
  z += sideZ * sideways;
  y += rank.lift * (1.1 + .76 * pressure) + Math.cos(wave * .88 + sideways * .34) * .60;
  const [fx, fy, fz] = swimmer.forward, p = swimmer.pos;
  const px = x - p[0], py = y - p[1], pz = z - p[2];
  const along = clamp(
    px * fx + py * fy + pz * fz,
    -Math.min(18, swimmer.speed * .36 + 3),
    Math.min(19, swimmer.speed * .28 + 4),
  );
  const ax = px - along * fx, ay = py - along * fy, az = pz - along * fz;
  const distance = Math.hypot(ax, ay, az);
  let avoid = 0, awayX = 0, awayY = 0, awayZ = 0;
  if (distance < 7) {
    avoid = 1 - smoothstep(.45, 7, distance);
    const r = Math.max(.01, distance);
    awayX = ax / r;
    awayY = ay / r;
    awayZ = az / r;
    x += 3.6 * avoid * awayX;
    y += 2.8 * avoid * awayY;
    z += 3.6 * avoid * awayZ;
  }
  out[0] = x;
  out[1] = clamp(y, Math.max(path[a + 3], path[b + 3]), -1.8);
  out[2] = z;
  out[3] = rank.size * smoothstep(0, 4, Math.min(dist, length - dist));
  const sweep = .18 * Math.cos(wave) + .11 * Math.sin(rank.phase + time * .8);
  out[4] = Math.atan2(dx + sideX * sweep + awayX * avoid * .58, dz + sideZ * sweep + awayZ * avoid * .58);
  out[5] = Math.atan2(dy + .09 * Math.sin(wave + rank.phase) + awayY * avoid * .46, flat);
  out[6] = rank.tilt + .47 * Math.sin(wave * .88 + rank.phase * .22) + awayX * avoid * .6;
  out[7] = rank.phase + avoid * 1.7;
}
