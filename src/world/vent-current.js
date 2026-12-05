// A buoyant plume climbs out of a deep vent and bends across the foot of a bank.
// Lay it out while the site's two-metre foundation samples are still resident.
export const CURRENT_KNOTS = 9;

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

export function ventCurrent(site, cellX, cellZ, bed) {
  if (site.kind !== 'ventField' || site.floor > -155) return null;
  const cos = Math.cos(site.yaw),
    sin = Math.sin(site.yaw);
  // Join the rising plume from the tallest chimney above its mouth.
  const rootX = site.x + (5 * cos + 2 * sin + 2.8) * site.scale;
  const rootZ = site.z + (5 * sin - 2 * cos) * site.scale;
  const rootY = site.floor + 30 * site.scale;
  const inside = (x, z) => Math.abs(x - cellX) < 124 && Math.abs(z - cellZ) < 124;
  let best = null,
    bestScore = -Infinity;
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
      if (!inside(x - 20 * dz, z + 20 * dx) || !inside(x + 20 * dz, z - 20 * dx)) break;
      const left = bed(x - 20 * dz, z + 20 * dx),
        right = bed(x + 20 * dz, z - 20 * dx);
      const floor = Math.max(bed(x, z), bed(x - 5 * dz, z + 5 * dx), bed(x + 5 * dz, z - 5 * dx));
      const next = Math.max(height, rootY + 25 * Math.sqrt(t), floor + 12);
      // A current can bend up a gentle rise. A cliff blocking its branch ends it.
      if (next > height + 18 || next > -62 || !Number.isFinite(next)) break;
      height = next;
      knots.push(x, height, z);
      if (k >= 4) wall = Math.max(wall, Math.abs(left - right));
    }
    if (knots.length !== 3 * CURRENT_KNOTS || wall < 22) continue;
    const lip = bed(knots.at(-3), knots.at(-1)) - site.floor;
    // A stream can climb a sill or spill out above a deeper cross-channel.
    // Flat plains and a wall too tall to swim along have neither sign.
    if (Math.abs(lip) < 16 || lip < -160 || lip > 130) continue;
    const score = Math.min(wall, 92) + Math.min(Math.abs(lip), 78) * 0.65 - (height - rootY) * 0.18;
    if (score <= bestScore || !clearsBank(knots, dx, dz, bed)) continue;
    bestScore = score;
    best = new Float32Array(knots);
  }
  if (!best) return null;
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < best.length; i++) {
    const a = i % 3;
    min[a] = Math.min(min[a], best[i] - 13);
    max[a] = Math.max(max[a], best[i] + 13);
  }
  return { knots: best, min, max };
}
