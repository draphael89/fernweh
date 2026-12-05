// node tools/hunt-model/cli.mjs '<js expression using model>' ... each printed as JSON
import { startServer } from '../serve.mjs';
import { withPage } from '../browser.mjs';
const server = await startServer({ quiet: true });
try {
  await withPage({ width: 320, height: 200 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: `${server.url}tools/hunt-model.html` });
    await waitFor('window.ready', 'model');
    for (const e of process.argv.slice(2)) {
      try { console.log(JSON.stringify(await evaluate(e))); } catch (err) { console.log('ERR', String(err).slice(0, 900)); }
    }
    if (logs.length) console.log(logs.slice(-5).join('\n'));
  });
} finally { await server.close(); }
