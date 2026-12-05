// Compare the same stand and trot in the carved meadow. --base PATH runs A/B/B/A.
// --pictures DIR keeps a hoof-height and a hillside view of each version.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const option = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const base = option('--base'), pictures = option('--pictures');
if (pictures) mkdirSync(pictures, { recursive: true });
const current = await startServer({ quiet: true });
const baseline = base && await startServer({ root: resolve(base), quiet: true });
try {
  await withPage({ width: 2429, height: 1366 }, async ({ send, evaluate, waitFor, logs }) => {
    const shot = async (label) => {
      const data = await evaluate('__fernweh.capture(12)');
      writeFileSync(join(pictures, label + '.png'), Buffer.from(data.split(',')[1], 'base64'));
    };
    const captured = new Set();
    for (const server of baseline ? [baseline, current, current, baseline] : [current]) {
      const name = server === baseline ? 'base' : 'current';
      await send('Page.navigate', { url: server.url + '?seed=42&mode=fly&paused=1&quality=1' });
      await waitFor('window.__fernweh?.ready', 'game ready');
      await evaluate('__fernweh.setTime(18.45); __fernweh.walk({x:174,z:5683,heading:1.26,pitch:-0.07}); __fernweh.step(165); true');
      const standing = await evaluate('__fernweh.bench(100)');
      const clumps = await evaluate('__fernweh.info().grass');
      if (pictures && !captured.has(name)) await shot(name + '-cut');
      await evaluate(`(async () => {
        const C = await import('/src/world/carving.js'), p = C.strokePoint(0.6), q = C.strokePoint(0.62);
        __fernweh.walk({x:p[0], z:p[1], heading:Math.atan2(q[0]-p[0],p[1]-q[1]),pitch:-0.08});
        __fernweh.step(60); __fernweh.input.hold('up');
      })()`);
      const moving = await evaluate('__fernweh.bench(240)');
      const rider = await evaluate('const who=__fernweh.debug.traveller.body(); [Math.round(who.speed), +__fernweh.debug.land.cutAt(who.x,who.z).toFixed(2)]');
      if (pictures && !captured.has(name)) {
        await evaluate('__fernweh.input.releaseAll(); __fernweh.teleport({x:270,y:90,z:5600,yaw:-0.72,pitch:-0.4,speed:40}); __fernweh.step(30); true');
        await shot(name + '-hill');
      }
      captured.add(name);
      console.log(JSON.stringify({ name, standing, clumps, moving, speed: rider[0], trenchDepth: rider[1] }));
    }
    const errors = logs.filter(l => /^(exception|error):/.test(l));
    if (errors.length) throw new Error(errors.join('\n'));
  });
} finally {
  await Promise.all([current.close(), baseline?.close()]);
}
