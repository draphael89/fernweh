// Schools occupy local bands along the slope. Each cohort rises at its own
// twilight threshold and returns to the same daylight depth the next morning.
import { lerp, smoothstep, TAU } from '../core/math.js';
import { createRng, hashInts } from '../core/rng.js';

// Shelf lip to outer canyon. The last two columns are daytime depth and
// migration timing. Later cohorts stay below the surface feeders at night.
const HOME = [
  [-8, -49, 47, 0.19],
  [-19, -66, 75, 0.33],
  [1, -75, 100, 0.75],
  [-12, -86, 94, 0.23],
  [-26, -99, 112, 0.39],
  [-8, -112, 149, 0.78],
  [-21, -124, 128, 0.32],
  [-36, -139, 139, 0.37],
  [-19, -151, 177, 0.69],
  [-33, -161, 146, 0.28],
  [-47, -178, 150, 0.34],
  [-31, -190, 204, 0.71],
  [-41, -200, 158, 0.23],
  [-53, -216, 154, 0.3],
  [-40, -229, 228, 0.76],
  [-48, -237, 165, 0.22],
  [-61, -250, 185, 0.38],
];

// A fish keeps the same rank phase when rebuilt by streaming or sampled by sonar.
export const lanternRankPhase = (id, i) => (hashInts(id, i, 2197) / 4294967296) * TAU;

export function lanternDepth(dayY, tint, night) {
  const ascent = smoothstep(0.025 + 0.18 * tint, 0.72 + 0.25 * tint, night);
  const feedingY = -7 - 12 * tint - 34 * smoothstep(0.6, 0.94, tint);
  return lerp(dayY, feedingY, ascent);
}

// The vertex shader applies this to the same world-space school anchors.
export const LANTERN_DEPTH_GLSL = `
float lanternDepth(float dayY, float tint, float night) {
  float ascent = smoothstep(.025 + .18*tint, .72 + .25*tint, night);
  float feedingY = -7. - 12.*tint - 34.*smoothstep(.60, .94, tint);
  return mix(dayY, feedingY, ascent);
}`;

export function lanternCenter(school, time, night) {
  const variant = Math.abs(school.tint),
    breadth = 8.4 * (1.25 + variant);
  const t = time * 0.19 + school.course;
  return {
    x: school.x + 8.4 * Math.sin(t),
    y: lanternDepth(school.y, variant, night) + 1.4 * Math.sin(1.72 * t + variant),
    z: school.z + 0.48 * breadth * Math.sin(2 * t),
    vx: 8.4 * Math.cos(t),
    vz: 0.96 * breadth * Math.cos(2 * t),
    t,
    time,
  };
}

export function nearbyLanternSchools(seed, cx, cz, land, radius = 151) {
  const schools = [];
  function place(x, z, depth, tint, id, course) {
    if (Math.hypot(x - cx, z - cz) > radius) return;
    const bed = land.heightAt(x, z);
    if (bed > -42) return;
    const rng = createRng(id);
    // Leave a clear band between the lowest fish and the rock.
    const y = Math.max(-depth, bed + 15);
    schools.push({ x, y, z, id, tint, course, count: 18 + rng.int(24), scale: rng.range(0.76, 1.08) });
  }
  if (Math.abs(cx) < radius + 70 && cz < radius - 38 && cz > -radius - 265) {
    HOME.forEach(([x, z, depth, tint], i) => {
      const id = hashInts(seed, 0x18cf, i);
      place(x, z, depth, tint, id, 0.58 + 0.29 * i + 0.46 * Math.sin(i * 1.7));
    });
  }
  const span = 184;
  const col = Math.round(cx / span),
    row = Math.round(cz / span);
  for (let j = row - 2; j <= row + 2; j++)
    for (let i = col - 2; i <= col + 2; i++) {
      const rng = createRng(hashInts(seed, i, j, 0x0d1e1));
      if (rng() > 0.6) continue;
      const x = (i + rng.range(-0.24, 0.24)) * span,
        z = (j + rng.range(-0.24, 0.24)) * span;
      if (Math.hypot(x - cx, z - cz) > radius + 85 || Math.hypot(x + 28, z + 145) < 127) continue;
      const bed = land.heightAt(x, z);
      if (bed > -95) continue;
      const angle = rng() * TAU,
        dx = Math.cos(angle),
        dz = Math.sin(angle);
      const nightGroup = rng.range(0.17, 0.74),
        dayDepth = Math.min(-bed - 19, rng.range(135, 355));
      const count = 4 + rng.int(4);
      for (let k = 0; k < count; k++) {
        const along = (k - (count - 1) * 0.5) * 21 + rng.range(-4, 4),
          across = rng.range(-13, 13);
        const tint = k % 3 === 2 ? rng.range(0.66, 0.91) : nightGroup;
        place(
          x + dx * along - dz * across,
          z + dz * along + dx * across,
          dayDepth + across * 0.48 + (k % 3 === 2 ? 26 : 0),
          tint,
          hashInts(seed, i, j, k, 317),
          angle + 0.23 * k,
        );
      }
    }
  return schools;
}
