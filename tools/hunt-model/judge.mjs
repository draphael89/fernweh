// Runs the model's jobs on several headless pages and writes one raw JSON line for each.
//   node tools/hunt-model/judge.mjs OUT.jsonl '<jobs js>'      (jobs: [{name, expr}])
//   node tools/hunt-model/judge.mjs OUT.jsonl --held          (every row, worlds 401-405)
import { appendFileSync, writeFileSync } from 'node:fs';
import { startServer } from '../serve.mjs';
import { withPage } from '../browser.mjs';
import { jobsFor } from './jobs.mjs';

const [out, spec = '--held'] = process.argv.slice(2);
const jobs = spec === '--held' ? jobsFor([401, 402, 403, 404, 405]) : spec.startsWith('--worlds=') ? jobsFor(spec.slice(9).split(',').map(Number)) : (0, eval)(spec);
writeFileSync(out, '');
const server = await startServer({ quiet: true });
let next = 0, done = 0;
const worker = () => withPage({ width: 320, height: 200 }, async ({ send, evaluate, waitFor }) => {
  await send('Page.navigate', { url: `${server.url}tools/hunt-model.html` });
  await waitFor('window.ready', 'model');
  while (next < jobs.length) {
    const job = jobs[next++];
    let line;
    try { line = { name: job.name, result: await evaluate(job.expr) }; } catch (e) { line = { name: job.name, error: String(e).slice(0, 600) }; }
    appendFileSync(out, JSON.stringify(line) + '\n');
    if (++done % 10 === 0) console.log(`${done}/${jobs.length}`);
  }
});
try { await Promise.all([worker(), worker(), worker(), worker()]); } finally { await server.close(); }
console.log(`done ${done}/${jobs.length}`);
