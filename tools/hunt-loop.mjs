// G1: one whole loop of the hunt, by a bot that has only keys.
//   node tools/hunt-loop.mjs [--seed 42] [--at x,y,z,yaw] [--minutes 8] [--trace] [--via title] [--control]
// The control is the same bot in today's game (--control).
// --via title boots as a player does, with no hunt parameter and the title showing (paused, so the bird
// holds still), clicks the Hunt button with a real click, and plays from there.
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
if (process.argv.includes('--box')) throw new Error('--box is gone: box B was removed, and this judges the one hunt there is (--control is today\'s game)');
const via = arg('--via', 'url'), control = process.argv.includes('--control');
const seed = arg('--seed', '42'), at = arg('--at', '3500,200,1500,0'), minutes = Number(arg('--minutes', '8'));
const server = await startServer({ quiet: true });
try {
  await withPage({ width: 640, height: 360 }, async ({ send, evaluate, waitFor, logs }) => {
    const door = via === 'title' ? 'mode=title' : `mode=fly${control ? '' : '&hunt=a'}`;
    await send('Page.navigate', { url: `${server.url}index.html?seed=${seed}&paused=1&${door}&quality=1&at=${at}` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot', 240000);
    if (via === 'title') {
      // The button must be under the pointer (the curtain lifts slowly), then a real press and release.
      const [x, y] = await waitFor(`(() => { const b = document.getElementById('hunt'); if (!b) return false; const r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return document.elementFromPoint(x, y) === b ? [x, y] : false; })()`, 'the Hunt button under the pointer');
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
      await waitFor(`window.__fernweh.hunt && window.__fernweh.info().mode === 'fly'`, 'the hunt to begin');
    }
    if (control) {
      console.log(await evaluate('typeof __fernweh.hunt'), 'hunt handle in today\'s game: no loop to play');
      return;
    }
    const r = await evaluate(`import('/tools/hunt-keys.js').then((m) => m.play({ minutes: ${minutes}, trace: ${process.argv.includes('--trace')} }))`);
    console.log(r.story.join('\n'));
    console.log(`\nthe hunt${via === 'title' ? ' (via the title)' : ''}, seed ${seed}, at ${at}: ${r.seconds} s of game`);
    for (const [k, v] of Object.entries(r.done)) console.log(`  ${v === null ? 'MISSED' : 'done  '}  ${k}${v === null ? '' : ` at ${v} s`}`);
    console.log('end', JSON.stringify(r.end));
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) console.log(bad.slice(0, 6).join('\n'));
    if (Object.values(r.done).some((v) => v === null)) process.exitCode = 1;
  });
} finally { await server.close(); }
