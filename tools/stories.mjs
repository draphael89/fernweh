// Counts the kinds of unscripted chains the sifter finds across worlds. The control, with
// creatures unable to affect one another, must find none.
//   node tools/stories.mjs [--seeds 101,...] [--minutes 20] [--no-control] [--tell]
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const seeds = arg('--seeds', '101,102,103,104,105,106,107,108,109,110').split(',').map(Number);
const minutes = Number(arg('--minutes', '20'));
const control = !process.argv.includes('--no-control');
const tell = process.argv.includes('--tell');
const server = await startServer({ quiet: true });
const union = new Map(), sample = new Map();
let controlTold = 0, titles = {};
try {
  await withPage({ width: 320, height: 200 }, async ({ send, evaluate, waitFor }) => {
    await send('Page.navigate', { url: `${server.url}tools/lab.html` });
    await waitFor('window.ready', 'lab');
    titles = await evaluate(`import('../src/life/sifter.js').then((m) => Object.fromEntries(m.STORIES.map((s) => [s.key, s.title])))`);
    for (const seed of seeds) {
      const r = await evaluate(`(() => lab.stories(${seed}, { minutes: ${minutes} }))()`);
      for (const [k, n] of Object.entries(r.kinds)) union.set(k, (union.get(k) || 0) + n);
      for (const s of r.samples) if (!sample.has(s.key)) sample.set(s.key, `world ${seed}, ${(s.t / 60).toFixed(1)} min: ${s.text}`);
      let line = `world ${seed}: ${Object.keys(r.kinds).length} kinds, ${r.told} stories, ${r.fires} fires`;
      if (control) {
        const c = await evaluate(`(() => lab.stories(${seed}, { minutes: ${minutes}, interactions: false }))()`);
        controlTold += c.told;
        line += `;  control ${c.told} stories`;
      }
      console.log(line);
    }
  });
} finally {
  await server.close();
}
console.log(`\n${union.size} distinct kinds across ${seeds.length} worlds:`);
for (const [k, n] of [...union].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(n).padStart(4)}  ${titles[k]}`);
  if (tell) console.log(`        ${sample.get(k)}`);
}
console.log(`never seen: ${Object.keys(titles).filter((k) => !union.has(k)).map((k) => titles[k]).join(', ') || 'none'}`);
if (control) console.log(`control (creatures cannot affect one another): ${controlTold} stories`);
const pass = union.size >= 12 && (!control || controlTold === 0);
console.log(pass ? 'pass' : 'FAIL');
if (!pass) process.exitCode = 1;
