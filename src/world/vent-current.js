// A buoyant plume climbs out of a deep vent and bends across the foot of a bank.
// Lay it out while the site's two-metre foundation samples are still resident.
import { clamp, smoothstep } from '../core/math.js';

export const CURRENT_KNOTS = 9;
// Chimney mouths in site-local space, matching VENT_PLUME_VS in shaders/undersea.js.
export const VENT_MOUTHS = [
  [-6, 11, 3],
  [5, 17, -2],
  [-1, 9, -11],
  [10.6, 6.2, 3.1],
];

let activeVentSites = [];

export function registerVentSites(sites) {
  if (!sites) {
    activeVentSites = [];
    return;
  }
  activeVentSites = sites.filter((s) => s && s.kind === 'ventField');
}

function clearsBank(knots, dx, dz, bed) {
  for (let i = 3; i < knots.length; i += 3) {
    for (const t of [0.25, 0.5, 0.75]) {
      const x = knots[i - 3] + (knots[i] - knots[i - 3]) * t;
      const y = knots[i - 2] + (knots[i + 1] - knots[i - 2]) * t;
      const z = knots[i - 1] + (knots[i + 2] - knots[i - 1]) * t;
      if (Math.max(bed(x, z), bed(x - 4 * dz, z + 4 * dx), bed(x + 4 * dz, z - 4 * dx)) > y - 5) return false;
    }
  }
  return true;
}

export function ventCurrent(site, cellX, cellZ, bed, opts = {}) {
  const minDepth = opts.minDepth ?? 155;
  const fallback = !!opts.fallback;
  if (site.kind !== 'ventField' || site.floor > -minDepth) return null;
  const cos = Math.cos(site.yaw),
    sin = Math.sin(site.yaw);
  // Join the rising plume from the tallest chimney above its mouth.
  const rootX = site.x + (5 * cos + 2 * sin + 2.8) * site.scale;
  const rootZ = site.z + (5 * sin - 2 * cos) * site.scale;
  const rootY = site.floor + 30 * site.scale;
  const ceiling = fallback ? -24 : -62;
  const inside = (x, z) => Math.abs(x - cellX) < 124 && Math.abs(z - cellZ) < 124;
  let best = null,
    bestScore = -Infinity;
  let backup = null,
    backupScore = -Infinity;
  for (let arm = 0; arm < 16; arm++) {
    const angle = site.yaw + (arm * Math.PI) / 8;
    const dx = Math.cos(angle),
      dz = Math.sin(angle);
    const knots = [];
    let height = rootY,
      wall = 0;
    for (let k = 0; k < CURRENT_KNOTS; k++) {
      const t = k / (CURRENT_KNOTS - 1);
      const bend = 9 * Math.sin(Math.PI * t) * Math.sin(site.yaw + 1.23);
      const x = rootX + dx * 112 * t - dz * bend,
        z = rootZ + dz * 112 * t + dx * bend;
      if (!fallback && (!inside(x - 20 * dz, z + 20 * dx) || !inside(x + 20 * dz, z - 20 * dx))) break;
      const left = bed(x - 20 * dz, z + 20 * dx),
        right = bed(x + 20 * dz, z - 20 * dx);
      const floor = Math.max(bed(x, z), bed(x - 5 * dz, z + 5 * dx), bed(x + 5 * dz, z - 5 * dx));
      const next = Math.max(height, rootY + 25 * Math.sqrt(t), floor + 12);
      // A current can bend up a gentle rise. A cliff blocking its branch ends it.
      if (next > height + 18 || next > ceiling || !Number.isFinite(next)) break;
      height = next;
      knots.push(x, height, z);
      if (k >= 4) wall = Math.max(wall, Math.abs(left - right));
    }
    if (knots.length !== 3 * CURRENT_KNOTS) continue;
    const lip = bed(knots.at(-3), knots.at(-1)) - site.floor;
    if (fallback && clearsBank(knots, dx, dz, bed)) {
      const fbScore = wall + Math.min(Math.abs(lip), 80) * 0.5 - (height - rootY) * 0.25;
      if (fbScore > backupScore) {
        backupScore = fbScore;
        backup = new Float32Array(knots);
      }
    }
    if (wall < 22) continue;
    // A stream can climb a sill or spill out above a deeper cross-channel.
    // Flat plains and a wall too tall to swim along have neither sign.
    if (Math.abs(lip) < 16 || lip < -160 || lip > 130) continue;
    const score = Math.min(wall, 92) + Math.min(Math.abs(lip), 78) * 0.65 - (height - rootY) * 0.18;
    if (score <= bestScore || !clearsBank(knots, dx, dz, bed)) continue;
    bestScore = score;
    best = new Float32Array(knots);
  }
  const chosen = best || (fallback ? backup : null);
  if (!chosen) return null;
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < chosen.length; i++) {
    const a = i % 3;
    min[a] = Math.min(min[a], chosen[i] - 13);
    max[a] = Math.max(max[a], chosen[i] + 13);
  }
  return { knots: chosen, min, max };
}

// Returns the 3D hydrothermal buoyancy & canyon-current velocity push [vx, vy, vz] in m/s.
// Accepts an optional sites list (or single site); defaults to active nearby vent fields.
export function ventCurrentAt(x, y, z, sites = null) {
  const list = sites ? (Array.isArray(sites) ? sites : [sites]) : activeVentSites;
  if (!list || !list.length) return [0, 0, 0];
  let vx = 0,
    vy = 0,
    vz = 0;
  for (let sIdx = 0; sIdx < list.length; sIdx++) {
    const site = list[sIdx];
    if (!site || site.kind !== 'ventField') continue;
    const sc = site.scale || 1;
    // 1. Vertical buoyant plumes rising from the four chimney mouths.
    const plumeReach = 48 * sc;
    if (
      Math.abs(x - site.x) <= plumeReach &&
      Math.abs(z - site.z) <= plumeReach &&
      y >= site.floor - 4 &&
      y <= site.floor + 72 * sc
    ) {
      const c = Math.cos(site.yaw),
        s = Math.sin(site.yaw);
      for (let col = 0; col < 4; col++) {
        const [mx, my, mz] = VENT_MOUTHS[col];
        const px = site.x + (mx * c - mz * s) * sc;
        const pz = site.z + (mx * s + mz * c) * sc;
        const py = site.mouthHeights ? site.mouthHeights[col] : site.floor + my * sc;
        const maxRise = (col === 1 ? 35 : 22) * sc;
        const h = y - py;
        if (h < -2 || h > maxRise * 1.15) continue;
        const rise = Math.max(0, h);
        const cx = px + 0.21 * rise;
        const cz = pz;
        const rad = (2.6 + 4.4 * clamp(rise / maxRise, 0, 1)) * sc;
        const dx = x - cx,
          dz = z - cz;
        const r2 = dx * dx + dz * dz;
        if (r2 > rad * rad * 2.5) continue;
        const radial = Math.exp(-r2 / (rad * rad));
        const vert = smoothstep(-2, 3, h) * (1 - smoothstep(maxRise * 0.72, maxRise * 1.15, h));
        const lift = (col === 1 ? 11.5 : 7.8) * radial * vert;
        vx += lift * 0.21;
        vy += lift;
      }
    }
    // 2. Bent horizontal/rising hydrothermal canyon current along site.current.knots.
    const cur = site.current;
    if (!cur) continue;
    const { knots, min, max } = cur;
    if (
      x < min[0] - 6 || x > max[0] + 6 ||
      y < min[1] - 6 || y > max[1] + 6 ||
      z < min[2] - 6 || z > max[2] + 6
    ) {
      continue;
    }
    let bestD2 = Infinity,
      bestT = 0,
      bestTx = 0,
      bestTy = 0,
      bestTz = 0;
    const segs = knots.length / 3 - 1;
    for (let k = 0; k < segs; k++) {
      const i0 = k * 3,
        i1 = i0 + 3;
      const ax = knots[i0],
        ay = knots[i0 + 1],
        az = knots[i0 + 2];
      const sx = knots[i1] - ax,
        sy = knots[i1 + 1] - ay,
        sz = knots[i1 + 2] - az;
      const len2 = sx * sx + sy * sy + sz * sz;
      if (len2 < 1e-6) continue;
      const u = clamp(((x - ax) * sx + (y - ay) * sy + (z - az) * sz) / len2, 0, 1);
      const dx = x - (ax + sx * u),
        dy = y - (ay + sy * u),
        dz = z - (az + sz * u);
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestT = (k + u) / segs;
        const inv = 1 / Math.sqrt(len2);
        bestTx = sx * inv;
        bestTy = sy * inv;
        bestTz = sz * inv;
      }
    }
    const radius = 10.5 + 4.5 * bestT;
    if (bestD2 < radius * radius) {
      const d = Math.sqrt(bestD2);
      const env =
        (1 - smoothstep(0.2, 1.0, d / radius)) *
        smoothstep(0.0, 0.05, bestT) *
        (1 - smoothstep(0.88, 1.0, bestT));
      const flowSpeed = (10.5 - 2.8 * bestT) * env;
      vx += bestTx * flowSpeed;
      vy += bestTy * flowSpeed + 1.4 * env;
      vz += bestTz * flowSpeed;
    }
  }
  const mag = Math.hypot(vx, vy, vz);
  if (mag > 16) {
    const s = 16 / mag;
    vx *= s;
    vy *= s;
    vz *= s;
  }
  return [vx, vy, vz];
}
