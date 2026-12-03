// Repeatable screenshots of the real renderer.
//   node tools/capture.mjs --out DIR [--shots shots.json] [--seed 7] [--query "time=12"] [--size 1600x900]
// A shot: {"name","time"?,"at"?:{x,y,z,yaw,pitch},"hold"?:["flap"],"ticks"?,"eval"?,"mode"?}
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const out = arg('--out', 'out/captures');
const seed = arg('--seed', '42');
const query = arg('--query', '');
const [width, height] = arg('--size', '1600x900').split('x').map(Number);
const shotsFile = arg('--shots', null);
const shots = shotsFile ? JSON.parse(readFileSync(shotsFile, 'utf8')) : [{ name: 'wake', ticks: 30 }];

mkdirSync(out, { recursive: true });
const server = await startServer({ quiet: true });
try {
  await withPage({ width, height }, async ({ evaluate, waitFor, send, logs }) => {
    const t0 = Date.now();
    await send('Page.navigate', { url: `${server.url}index.html?seed=${seed}&paused=1${query ? `&${query}` : ''}` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    console.log(`booted in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    console.log(await evaluate('JSON.stringify(__fernweh.info())'));
    for (const s of shots) {
      const t1 = Date.now();
      if (s.mode) await evaluate(`__fernweh.setMode(${JSON.stringify(s.mode)}), true`);
      if (s.time !== undefined) await evaluate(`__fernweh.setTime(${s.time}), true`);
      if (s.at) await evaluate(`__fernweh.teleport(${JSON.stringify(s.at)}), true`);
      if (s.eval) console.log(s.name, 'eval ->', JSON.stringify(await evaluate(s.eval)));
      for (const a of s.hold || []) await evaluate(`__fernweh.input.hold(${JSON.stringify(a)}), true`);
      if (s.ticks) await evaluate(`__fernweh.step(${s.ticks}), true`);
      const url = await evaluate(`__fernweh.capture(${s.settle ?? 24})`);
      await evaluate('__fernweh.input.releaseAll(), true');
      writeFileSync(join(out, `${s.name}.png`), Buffer.from(url.split(',')[1], 'base64'));
      if (s.page) {
        // The whole page, words and all.
        await new Promise((r) => setTimeout(r, s.wait ?? 2200));
        await evaluate('__fernweh.capture(1), true');
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(out, `${s.name}-page.png`), Buffer.from(data, 'base64'));
      }
      const info = await evaluate('JSON.stringify(__fernweh.info())');
      console.log(`${s.name} (${((Date.now() - t1) / 1000).toFixed(1)}s) ${info}`);
    }
    const problems = logs.filter((l) => /^(exception|error|warning)/.test(l));
    if (problems.length) console.log('page reported:\n  ' + [...new Set(problems)].slice(0, 30).join('\n  '));
  });
} finally {
  await server.close();
}
