// Judges the food web in a closed arena, with controls that must go the other way.
//   node tools/life.mjs [--seeds 101,102,103,104,105] [--minutes 20] [--no-controls] [--verbose]
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const seeds = arg('--seeds', '101,102,103,104,105').split(',').map(Number);
const minutes = Number(arg('--minutes', '20'));
const controls = !process.argv.includes('--no-controls');
const verbose = process.argv.includes('--verbose');
const server = await startServer({ quiet: true });
const passes = [];
try {
  await withPage({ width: 320, height: 200 }, async ({ send, evaluate, waitFor }) => {
    await send('Page.navigate', { url: `${server.url}tools/lab.html` });
    await waitFor('window.ready', 'lab');
    for (const seed of seeds) {
      const j = await evaluate(`(() => { const r = lab.run(${seed}, { minutes: ${minutes} }); const j = lab.judge(r); j.site = r.arena; return j; })()`);
      console.log(`world ${seed}  ${j.ok ? 'pass' : 'FAIL'}  kills ${j.kills}  births ${j.births}  ${(j.ms / 1000).toFixed(1)}s  site land ${j.site.land.toFixed(2)} shallow ${j.site.shallow.toFixed(2)} deep ${j.site.deep.toFixed(2)}`);
      for (const x of j.rows) if (verbose || !x.ok) console.log(`    ${x.ok ? ' ' : '✗'} ${x.name.padEnd(34)} start ${x.n0}  low ${x.lo}  high ${x.hi}  end ${x.end}`);
      if (verbose) console.log('    deaths', JSON.stringify(j.deaths), '\n    pairs', JSON.stringify(j.pairs), '\n    starved', JSON.stringify(j.starved));
      let ok = j.ok;
      if (controls) {
        const a = await evaluate(`(() => lab.judge(lab.run(${seed}, { minutes: ${minutes}, removed: ['wolf','bear','eagle','serpent'] })))()`);
        const b = await evaluate(`(() => lab.judge(lab.run(${seed}, { minutes: ${minutes}, removed: ['hare','deer','aurochs'] })))()`);
        const grew = a.grazers[1] > a.grazers[0], fell = b.hunters[1] < b.hunters[0];
        console.log(`    without hunters grazers ${a.grazers.join(' → ')} ${grew ? '(rose, as they must)' : '✗ did not rise'};  without grazers hunters ${b.hunters.join(' → ')} ${fell ? '(fell, as they must)' : '✗ did not fall'};  with both: grazers ${j.grazers.join(' → ')}, hunters ${j.hunters.join(' → ')}`);
        ok = ok && grew && fell;
      }
      passes.push(ok);
    }
  });
} finally {
  await server.close();
}
console.log(`${passes.filter(Boolean).length}/${passes.length} worlds pass`);
if (passes.some((p) => !p)) process.exitCode = 1;
