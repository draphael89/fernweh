// Chooses where to wake: over open water, mountains ahead, the low sun a little to one side.
import { TAU } from '../core/math.js';

export function findSpawn(land, sunDir) {
  const N = 75, step = 260, half = (N - 1) / 2;
  const points = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) points.push([(i - half) * step, (j - half) * step]);
  // Use the first survey. Changing a single distant peak can otherwise
  // re-roll the home coast and every landmark relative to it.
  const samples = land.query(points, 24, false, 'chart');
  const at = (x, z) => {
    const i = Math.round(x / step + half), j = Math.round(z / step + half);
    return i < 0 || j < 0 || i >= N || j >= N ? 0 : samples[j * N + i].h;
  };
  const sunYaw = Math.atan2(sunDir[0], -sunDir[2]);
  let best = { score: -1e9, x: 0, z: 0, yaw: sunYaw - 0.8 };
  for (let z = -4420; z <= 4420; z += step) {
    for (let x = -4420; x <= 4420; x += step) {
      if (at(x, z) > -3) continue;
      for (let k = 0; k < 24; k++) {
        const yaw = (k / 24) * TAU;
        const along = (d, off = 0) => at(x + Math.sin(yaw + off) * d, z - Math.cos(yaw + off) * d);
        let near = -1e9, water = 0;
        for (let d = 250; d <= 800; d += 270) near = Math.max(near, along(d));
        for (let d = 260; d <= 1560; d += 260) water += along(d) < 0 ? 1 / 6 : 0;
        let peaks = 0;
        for (const off of [-0.45, -0.18, 0.1, 0.4]) {
          let m = 0;
          for (let d = 1600; d <= 4600; d += 500) m = Math.max(m, along(d, off));
          peaks += Math.min(m, 1100) / 4400;
        }
        const side = Math.abs(Math.atan2(Math.sin(yaw - sunYaw), Math.cos(yaw - sunYaw)));
        const light = Math.exp(-(((side - 1.45) / 0.5) ** 2));
        let wall = 0;
        for (const off of [-0.3, 0, 0.3]) for (let d = 520; d <= 1560; d += 260) wall = Math.max(wall, along(d, off));
        const shore = along(420, 1.25) > 5 || along(420, -1.25) > 5 ? 0.25 : 0;
        const score = peaks * 3.0 + water * 1.5 + light * 1.9 + shore - (near > 45 ? 2.5 : 0) - Math.max(0, wall - 260) / 330 - Math.hypot(x, z) / 20000;
        if (score > best.score) best = { score, x, z, yaw };
      }
    }
  }
  return { x: best.x, y: 62, z: best.z, yaw: best.yaw };
}
