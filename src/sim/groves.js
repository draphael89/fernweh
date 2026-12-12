import { WHOLE, SHAPES } from '../world/constellations.js';

// Each world tree shelters a corrupted crown. Survey the ground once on
// approach. A gentle, dry circle matters more than a fixed compass bearing.
// This uses the same terrain as the rider, including in unfamiliar seeds.
export function findGrove(land, tree, avoid) {
  const samples = [], options = [];
  for (const radius of [94, 158, 218]) {
    for (let i = 0; i < 20; i++) {
      const a = i * Math.PI / 10;
      const x = tree.pos[0] + Math.sin(a) * radius;
      const z = tree.pos[2] - Math.cos(a) * radius;
      if (avoid.some(p => Math.hypot(p[0] - x, p[2] - z) < 182)) continue;
      options.push({ x, z, heading: a + Math.PI, start: samples.length, radius });
      // The rider lands outside the circle, facing the trunk and the Hart.
      samples.push([x, z], [x + Math.sin(a) * 26, z - Math.cos(a) * 26]);
      for (let j = 0; j < 10; j++) {
        const angle = a + j * Math.PI / 5;
        samples.push([x + Math.sin(angle) * 37, z - Math.cos(angle) * 37]);
      }
    }
  }
  if (!options.length) return null;
  const heights = land.query(samples, 3);
  let best = null, low = Infinity;
  for (const { x, z, start, heading, radius } of options) {
    const h = heights[start].h;
    let steep = 0;
    for (let i = start; i < start + 12; i++) {
      const y = heights[i].h;
      steep = Math.max(steep, y < 1.5 ? Infinity : Math.abs(h - y));
    }
    const cost = steep + radius / 54;
    if (cost >= low || steep > 22) continue;
    low = cost;
    const [px, pz] = samples[start + 1];
    const spot = { x: px, h: heights[start + 1].h, z: pz, heading, form: 'human' };
    best = { tree, name: 'The Ashen Hart', kind: 'grove', pos: [x, h, z], spot };
  }
  return best;
}

// The journal already preserves each distinct discovery. Derive these from
// its three figures, with no separate currency or counter in the save.
export function blessings(c, count) {
  const previous = c.stars;
  if (!c.done.gate || count <= previous) return null;
  c.stars = count;
  if (count >= WHOLE[2] && previous < WHOLE[2]) {
    c.hero.max++;
    c.hero.health++;
    return [SHAPES[2].name, 'The last star settles under your ribs. You gain a heart.'];
  }
  if (count >= WHOLE[1] && previous < WHOLE[1]) return [SHAPES[1].name, 'Windstep returns two seconds sooner.'];
  if (count >= WHOLE[0] && previous < WHOLE[0]) return [SHAPES[0].name, 'Windstep fills your lungs on the wing.'];
  return null;
}
