// Frame cost on this machine's GPU in the heavier places.
//   node tools/bench.mjs [--size 2560x1440] [--seed 7|42] [--root DIR] [--query "unbound=1"]
// --root serves another copy of the game (a build to compare with); --seed runs one world's scenes;
// --query adds to the address, so the same scenes can be timed in another mode.
// Each scene is timed over 90 frames of two ticks and a draw, waiting for the GPU each time.
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const [width, height] = arg('--size', '2560x1440').split('x').map(Number);

// A herd really placed in front of the traveller, on ground that can hold it.
const HERD = `(() => {
  const D = __fernweh.debug, L = D.living.life, p = D.traveller.body(), H = D.living.habitat;
  let best = null;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    let q = 0;
    for (const r of [18, 30, 42, 54]) { const x = p.x + Math.sin(a) * r, z = p.z - Math.cos(a) * r, h = H.height(x, z); q += h > 3 && H.slope(x, z) < 0.4 ? 1 - H.forest(x, z) * 0.5 : 0; }
    if (!best || q > best.q) best = { a, q };
  }
  const x = p.x + Math.sin(best.a) * 32, z = p.z - Math.cos(best.a) * 32;
  __fernweh.walk({ x: p.x, z: p.z, heading: best.a, pitch: -0.08 });
  const cattle = L.settle('aurochs', 22, x, z, 16), deer = L.settle('deer', 16, x, z, 24);
  __fernweh.step(30);
  return 'placed ' + cattle + ' aurochs, ' + deer + ' deer';
})()`;
const HERD_AFTER = `(() => {
  const D = __fernweh.debug, p = D.traveller.body();
  let n = 0;
  D.living.life.near(p.x, p.z, 100, (c) => { if (c.alive && (c.sp === 'aurochs' || c.sp === 'deer')) n++; });
  return n + ' of them within 100 m after';
})()`;

// A full storm as the director brews it, with a blaze burning ahead. In heavy rain a fire dies
// within seconds, so the rain is held just under the point where it stops spreading.
const FIRE = `(() => {
  const D = __fernweh.debug, w = D.living.weather, F = D.living.fire, p = D.traveller.body();
  let best = null;
  for (let r = 60; r < 360; r += 30) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2, x = p.x + Math.sin(a) * r, z = p.z - Math.cos(a) * r;
      const q = F.fuel(x, z) + F.fuel(x + 18, z) + F.fuel(x - 18, z) + F.fuel(x, z + 18) + F.fuel(x, z - 18) - r / 500;
      if (!best || q > best.q) best = { x, z, q };
    }
  }
  const heading = Math.atan2(best.x - p.x, -(best.z - p.z));
  __fernweh.walk({ x: best.x - Math.sin(heading) * 46, z: best.z + Math.cos(heading) * 46, heading, pitch: -0.04 });
  D.benchWeather = w.update;
  w.update = (dt, body) => { D.benchWeather(dt, body); w.rain = Math.min(w.rain, 0.5); };
  w.brew(1, 'director'); w.t = 34.9; __fernweh.step(30); w.t = 100; w.length = 200; __fernweh.step(900);
  for (const [dx, dz] of [[0, 0], [16, 6], [-16, -4], [6, 18], [-8, -18], [26, -14]]) F.ignite(best.x + dx, best.z + dz, 0, 3);
  __fernweh.step(90);
  return w.phase + ', rain ' + w.rain.toFixed(2) + ', burning ' + F.burning.length;
})()`;
const FIRE_AFTER = `'burning ' + __fernweh.debug.living.fire.burning.length + ' after'`;

const EYE = `(() => {
  const D = __fernweh.debug;
  if (D.benchWeather) D.living.weather.update = D.benchWeather;
  D.living.weather.clear();
  __fernweh.visit('watching');
  D.traveller.look.yaw = D.mystery.bearing;
  D.traveller.look.pitch = 0.12;
  __fernweh.step(500);
  return D.mystery.phase;
})()`;

// The journey in seed 42: the heaviest of the new places. The stone is found wherever the
// mystery has put it.
const GROVE = `(() => {
  const D = __fernweh.debug;
  __fernweh.setTime(12.5);
  __fernweh.walk({ x: 1566, z: 5354.4, heading: -1.45, pitch: 0 });
  __fernweh.step(60);
  return 'under the canopy';
})()`;
const FORD = `(() => {
  __fernweh.walk({ x: 1700, z: 5906, heading: 0.15, pitch: -0.17 });
  __fernweh.step(60);
  return 'shallows';
})()`;

const worlds = [
  [7, [
    ['wake over the bay', null],
    ['low over meadow', { x: -2250, y: 52, z: 2340, yaw: -1.9 }],
    ['forest from 120 m', { x: -2255, y: 165, z: 2342, yaw: -1.9, pitch: -0.18 }],
    ['inside the cloud layer', { x: -2000, y: 2200, z: -1300, yaw: 0.6 }],
    ['high above everything', { x: -2000, y: 3900, z: -1300, yaw: 0.6, pitch: -0.18 }],
    // The living world: eyes at the height of a person, with the most going on around them.
    ['on foot among a herd', { x: -2250, y: 52, z: 2340, yaw: -1.9 }, HERD, HERD_AFTER],
    ['on foot in storm and fire', null, FIRE, FIRE_AFTER],
    ['on foot under the eye', null, EYE],
  ]],
  [42, [
    ['in the grove at noon', { x: 1566, y: 90, z: 5354, yaw: -1.45 }, GROVE],
    ['running the ford', null, FORD],
    ['over the grove', { x: 1668, y: 132, z: 5438, yaw: -0.95, pitch: -0.34, speed: 22 }],
  ]],
];

const root = arg('--root', undefined), one = arg('--seed', null), query = arg('--query', '');
const server = await startServer({ quiet: true, ...(root ? { root } : {}) });
try {
  for (const [seed, scenes] of worlds.filter(([seed]) => !one || seed === Number(one))) {
    await withPage({ width, height }, async ({ evaluate, waitFor, send, logs }) => {
      await send('Page.navigate', { url: `${server.url}index.html?seed=${seed}&paused=1${query ? `&${query}` : ''}` });
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
      await evaluate(`__fernweh.setMode('fly'), true`);
      for (const [name, at, then, after] of scenes) {
        if (at) await evaluate(`__fernweh.teleport(${JSON.stringify(at)}), true`);
        const note = then ? await evaluate(then) : '';
        const r = await evaluate('__fernweh.bench(90)');
        const info = JSON.parse(await evaluate('JSON.stringify(__fernweh.info())'));
        const later = after ? await evaluate(after) : '';
        const notes = [note, later].filter(Boolean).join('; ');
        console.log(`${name.padEnd(26)} median ${r.median} ms   p95 ${r.p95} ms   at ${r.size.join('x')}   ${info.near} creatures within 400 m ${notes ? `(${notes})` : ''}`);
      }
      const problems = logs.filter((l) => /^(exception|error)/.test(l));
      if (problems.length) console.log(`  page reported: ${[...new Set(problems)].slice(0, 5).join(' | ')}`);
    });
  }
} finally {
  await server.close();
}
