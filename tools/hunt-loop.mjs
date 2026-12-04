// G1: one whole loop in a grey box, by a bot that has only keys.
//   node tools/hunt-loop.mjs [--box a] [--seed 42] [--at x,y,z,yaw] [--minutes 8] [--trace]
// The control is the same bot in today's game (--box none).
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const box = arg('--box', 'a'), seed = arg('--seed', '42'), at = arg('--at', '3500,200,1500,0'), minutes = Number(arg('--minutes', '8'));
const server = await startServer({ quiet: true });
try {
  await withPage({ width: 640, height: 360 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=${seed}&paused=1&mode=fly&quality=1&at=${at}${box === 'none' ? '' : `&hunt=${box}`}` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot', 240000);
    if (box === 'none') {
      console.log(await evaluate('typeof __fernweh.hunt'), 'hunt handle in today\'s game: no loop to play');
      return;
    }
    const r = await evaluate(`import('/tools/hunt-keys.js').then((m) => m.play({ minutes: ${minutes}, trace: ${process.argv.includes('--trace')} }))`);
    console.log(r.story.join('\n'));
    console.log(`\nbox ${box}, seed ${seed}, at ${at}: ${r.seconds} s of game`);
    for (const [k, v] of Object.entries(r.done)) console.log(`  ${v === null ? 'MISSED' : 'done  '}  ${k}${v === null ? '' : ` at ${v} s`}`);
    console.log('end', JSON.stringify(r.end));
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) console.log(bad.slice(0, 6).join('\n'));
    if (Object.values(r.done).some((v) => v === null)) process.exitCode = 1;
  });
} finally { await server.close(); }
