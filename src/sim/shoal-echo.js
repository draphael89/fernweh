// A click crosses the school twice. Ranks at different ranges answer at
// different times, so an end-on school sounds wider than a broadside pass.
import { clamp } from '../core/math.js';
import { lanternCenter, lanternRankPhase, nearbyLanternSchools } from '../world/lantern-layer.js';
import { rankPosition } from '../world/shoal-formation.js';
import { seaObstacleAt } from '../world/sea-sites.js';

const reach = 96;
function blocked(seed, body, fish, land) {
  const direction = [
    (fish.x - body.x) / fish.range,
    (fish.y - body.y) / fish.range,
    (fish.z - body.z) / fish.range,
  ];
  if (land.soundSeabed(body, direction, fish.range)) return true;
  for (let d = 1; d < fish.range; d += 2) {
    if (seaObstacleAt(seed, body.x + d * direction[0], body.y + d * direction[1], body.z + d * direction[2], land))
      return true;
  }
  return false;
}

export function soundLanternSchool(seed, body, nose, time, night, land, speed) {
  const candidates = [];
  for (const school of nearbyLanternSchools(seed, body.x, body.z, land, reach + 23)) {
    const now = lanternCenter(school, time, night);
    const distance = Math.hypot(now.x - body.x, now.y - body.y, now.z - body.z);
    if (distance > reach + 12) continue;
    const course = lanternCenter(school, time + distance / speed, night);
    const ranks = [];
    for (let i = 0; i < school.count; i++) {
      const [x, fy, z] = rankPosition(school, course, i, lanternRankPhase(school.id, i));
      const y = clamp(fy, Math.min(-1.45, land.heightAt(x, z) + 1), -0.7);
      const dx = x - body.x,
        dy = y - body.y,
        dz = z - body.z;
      const range = Math.hypot(dx, dy, dz),
        along = dx * nose[0] + dy * nose[1] + dz * nose[2];
      if (along < 2 || range > reach) continue;
      const miss = Math.sqrt(Math.max(0, range * range - along * along));
      if (miss > 1.1 + 0.2 * along) continue;
      ranks.push({ x, y, z, range, miss });
    }
    if (ranks.length < 3) continue;
    ranks.sort((a, b) => a.range - b.range);
    const middle = ranks[Math.floor(ranks.length / 2)];
    candidates.push({
      id: school.id,
      ranks,
      score: middle.miss / (2 + middle.range) + (0.3 * middle.range) / reach,
    });
  }
  candidates.sort((a, b) => a.score - b.score);
  for (const { id, ranks } of candidates) {
    // Sample the leading, middle and trailing ranks; a rib or shelf can hide
    // the back of a school while leaving the near edge audible.
    const arrivals = [];
    for (let i = 0, n = Math.min(7, ranks.length); i < n; i++) {
      const fish = ranks[Math.round((i * (ranks.length - 1)) / (n - 1))];
      if (!blocked(seed, body, fish, land)) arrivals.push(fish);
    }
    if (arrivals.length < 2) continue;
    const front = arrivals[0];
    const taps = arrivals.map((fish) => (2 * (fish.range - front.range)) / speed);
    return { id: 'lantern-' + id, kind: 'lanternfish', x: front.x, y: front.y, z: front.z, taps };
  }
  return null;
}
