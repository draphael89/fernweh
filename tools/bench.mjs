// Frame cost on this machine's GPU in the heavier places.  node tools/bench.mjs [--size 2560x1440]
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const [width, height] = arg('--size', '2560x1440').split('x').map(Number);
const scenes = [
  ['wake over the bay', null],
  ['low over meadow', { x: -2250, y: 52, z: 2340, yaw: -1.9 }],
  ['forest from 120 m', { x: -2255, y: 165, z: 2342, yaw: -1.9, pitch: -0.18 }],
  ['inside the cloud layer', { x: -2000, y: 2200, z: -1300, yaw: 0.6 }],
  ['high above everything', { x: -2000, y: 3900, z: -1300, yaw: 0.6, pitch: -0.18 }],
  // The living world: eyes at the height of a person, with the most going on around them.
  ['on foot among a herd', { x: -2250, y: 52, z: 2340, yaw: -1.9 }, `(() => {
    const D = __fernweh.debug, p = D.traveller.body();
    const g = D.living.life.groups.filter((g) => (g.sp === 'aurochs' || g.sp === 'deer') && g.alive)
      .sort((a, b) => b.alive * 100 - Math.hypot(b.x - p.x, b.z - p.z) - a.alive * 100 + Math.hypot(a.x - p.x, a.z - p.z))[0];
    if (!g) return 'no herd';
    const heading = Math.atan2(g.x - p.x, -(g.z - p.z));
    __fernweh.walk({ x: g.x - Math.sin(heading) * 24, z: g.z + Math.cos(heading) * 24, heading, pitch: -0.08 });
    __fernweh.step(30);
    return g.sp + ' ' + g.alive;
  })()`],
  ['on foot in storm and fire', null, `(() => {
    const D = __fernweh.debug, p = D.traveller.body();
    D.living.weather.brew(1, 'director');
    D.living.weather.t = D.living.weather.length;
    __fernweh.step(2);
    D.living.weather.t = D.living.weather.length;
    __fernweh.step(600);
    D.living.weather.rain = 0.9;
    const f = [Math.sin(p.yaw), -Math.cos(p.yaw)];
    for (const k of [30, 45, 62]) D.living.fire.ignite(p.x + f[0] * k, p.z + f[1] * k, null, 3);
    __fernweh.step(240);
    return D.living.weather.phase + ', burning ' + D.living.fire.burning.length;
  })()`],
  ['on foot under the eye', null, `(() => {
    const D = __fernweh.debug;
    D.living.weather.clear();
    __fernweh.visit('watching');
    D.traveller.look.yaw = D.mystery.bearing;
    D.traveller.look.pitch = 0.12;
    __fernweh.step(500);
    return D.mystery.phase;
  })()`],
];
const server = await startServer({ quiet: true });
try {
  await withPage({ width, height }, async ({ evaluate, waitFor, send }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=7&paused=1` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    await evaluate(`__fernweh.setMode('fly'), true`);
    for (const [name, at, then] of scenes) {
      if (at) await evaluate(`__fernweh.teleport(${JSON.stringify(at)}), true`);
      const note = then ? await evaluate(then) : '';
      const r = await evaluate('__fernweh.bench(90)');
      const info = JSON.parse(await evaluate('JSON.stringify(__fernweh.info())'));
      console.log(`${name.padEnd(26)} median ${r.median} ms   p95 ${r.p95} ms   at ${r.size.join('x')}   ${info.near} creatures within 400 m ${note ? `(${note})` : ''}`);
    }
  });
} finally {
  await server.close();
}
