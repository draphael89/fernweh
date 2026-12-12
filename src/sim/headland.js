// The path to the sea should be possible before the traveller has wings.
// In other worlds look for dry, continuous ground leading to a real stone.
export function headland(seed, land, wonders, stones) {
  const home = stones.find(s => s.id === 'sjourney');
  if (seed === 42 && home) {
    return { x: 1494, z: 5753, heading: 0.138, stone: home, den: [1500, 5710] };
  }
  if (!stones.length) {
    // Very small islands can miss the ordinary survey. The landmark tree
    // was already sited on a patch of solid ground by the world generator.
    const tree = wonders.list.find(w => w.id === 'home-tree') || wonders.list[0];
    stones.push({ id: 'sjourney', x: tree.pos[0] + 8, z: tree.pos[2] + 4, yaw: 0.8, scale: 1, seed: 0.37 });
  }
  const points = [], options = [];
  for (const stone of stones.slice(0, 4)) {
    for (let i = 0; i < 16; i++) {
      const heading = Math.PI * i / 8, dx = -Math.sin(heading), dz = Math.cos(heading);
      const index = points.length;
      for (let j = 0; j <= 20; j++) points.push([stone.x + dx * j * 12, stone.z + dz * j * 12]);
      options.push({ stone, heading, dx, dz, index });
    }
  }
  const heights = land.query(points, 2).map(p => p.h);
  let best, score = -Infinity;
  for (const { stone, heading, dx, dz, index } of options) {
    let cost = 0;
    for (let j = 1; j <= 20; j++) {
      const h = heights[index + j], dh = Math.abs(h - heights[index + j - 1]);
      cost += Math.max(0, dh - 4) + Math.max(0, 2 - h) * 40;
      if (j < 4) continue;
      const grade = j - cost - 1.5 * Math.abs(heights[index + j - 3] - h);
      if (grade <= score) continue;
      score = grade;
      const x = stone.x + dx * j * 12, z = stone.z + dz * j * 12;
      best = { stone, heading, x, z, den: [x - dx * 32, z - dz * 32] };
    }
  }
  return best;
}

// Once a ground form is earned, return where the choice paid off. A loss
// should let the player learn that particular fight without repeating a ride.
export function groundStart(path, done) {
  if (!done.hart) return { x: path.x, z: path.z, heading: path.heading, form: 'human' };
  const [x, z] = path.den;
  return { x, z, heading: Math.atan2(path.stone.x - x, z - path.stone.z), form: 'horse' };
}
