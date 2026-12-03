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
];
const server = await startServer({ quiet: true });
try {
  await withPage({ width, height }, async ({ evaluate, waitFor, send }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=7&paused=1` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    for (const [name, at] of scenes) {
      if (at) await evaluate(`__fernweh.teleport(${JSON.stringify(at)}), true`);
      const r = await evaluate('__fernweh.bench(90)');
      console.log(`${name.padEnd(26)} median ${r.median} ms   p95 ${r.p95} ms   at ${r.size.join('x')}`);
    }
  });
} finally {
  await server.close();
}
