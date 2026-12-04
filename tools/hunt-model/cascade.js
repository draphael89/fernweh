// The attackers' test: does a body, as the game stands today, call a second mouth?
import { createRng, hashInts } from '../../src/core/rng.js';
import { createWorld } from './world.js';

export function cascade(gl, seed, { n = 10, hours = 19.6, seconds = 60, reach = null } = {}) {
  const rng = createRng(hashInts(seed, 0xca5));
  const rows = [];
  const w = createWorld(gl, seed, { hours });
  w.director.update = () => {};
  for (let tries = 0; rows.length < n && tries < n * 30; tries++) {
    const x = (rng() - 0.5) * 14000, z = (rng() - 0.5) * 14000;
    w.habitat.update(x, z, true);
    if (w.habitat.height(x, z) < 4 || w.habitat.slope(x, z) > 0.45) continue;
    w.clock.hours = hours;
    w.flight.place({ x, z, y: w.land.surfaceAt(x, z) + 60 });
    w.population.update(x, z, 99);
    for (let i = 0; i < 90; i++) w.life.step();
    w.traveller.reset();
    w.traveller.arrive(x + 20, z, 0, { quiet: true });
    w.life.mercy = 0;
    const body = w.life.spawn('deer', x, z);
    const ev = w.life.emit('kill', [body, body], {});
    w.life.die(body, 'kill', { ev });
    const t0 = w.time;
    const at = {};
    for (let i = 0; i < seconds * 120; i++) {
      w.step({ x: 0, y: 0 });
      if (i % 30) continue;
      w.life.near(x, z, 25, (c) => {
        if (!c.alive || c === w.life.player || c.id === 0) return;
        if (['raven', 'wolf', 'bear', 'eagle'].includes(c.sp) && at[c.sp] === undefined) at[c.sp] = Math.round(w.time - t0);
      });
    }
    rows.push({ x: Math.round(x), z: Math.round(z), at, caught: w.log.some((l) => l.type === 'caught' && l.t > t0) });
    w.life.remove(body);
    for (let i = 0; i < 600; i++) w.step({ x: 0, y: 0 });
  }
  const share = (f) => Math.round((100 * rows.filter(f).length) / rows.length);
  return { seed, n: rows.length, raven: share((r) => r.at.raven !== undefined), wolfOrBear: share((r) => r.at.wolf !== undefined || r.at.bear !== undefined), hunted: share((r) => r.caught), rows };
}
