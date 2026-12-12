// Judges what becomes of a journey when its page is taken away (docs/mobile.md, src/main.js): a page
// hidden keeps where it is and forgets it when shown again; one thrown out while hidden (the browser's
// own process is killed here, as a phone short of memory kills it) is picked up where it was, at the
// same hour, in the same shape; a picture the GPU takes away says so, and comes back at a touch, or
// by itself once the page has run a while. Control: a page loaded again in the ordinary way begins
// at the title, in the place the world wakes in.
//   node tools/away.mjs [--root DIR]
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const PHONE = { width: 852, height: 393, scale: 2, mobile: true };
const FAR = { x: -2250, y: 180, z: 2340, yaw: -1.9 };       // a long way from where seed 7 wakes
const NEAR = 600;                                           // metres a bird may have flown on since

let failed = 0;
const claim = (ok, text) => { console.log(`${ok ? '  ok ' : 'FAIL '} ${text}`); if (!ok) failed++; };
const far = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

const server = await startServer({ quiet: true, root: arg('--root', undefined) });
try {
  await withPage(PHONE, async ({ send, evaluate, waitFor, logs, sleep }) => {
    const url = `${server.url}index.html?roam=1&seed=7&quality=0.3&music=0`;
    const load = async (how) => {
      await how();
      await waitFor('window.__fernweh && window.__fernweh.ready && !window.old', 'the world');
      await evaluate('window.old = false, window.F = __fernweh, 1');
    };
    const info = () => evaluate('(() => { const i = F.info(); return { mode: i.mode, form: i.form, at: i.body, hours: i.hours }; })()');
    const kept = () => evaluate(`JSON.parse(sessionStorage.getItem('fernweh:left'))`);
    const hide = (hidden) => evaluate(`(Object.defineProperty(document, 'hidden', { get: () => ${hidden}, configurable: true }), document.dispatchEvent(new Event('visibilitychange')), 1)`);
    const fresh = () => evaluate('window.old = true, 1');

    await load(() => send('Page.navigate', { url }));
    const woke = await info();
    claim(woke.mode === 'title' && !(await kept()), `a first page begins at the title and keeps nothing (${woke.mode})`);
    await hide(true);
    claim(!(await kept()), 'hidden at the title, there is nowhere to keep');
    await hide(false);

    // Hidden and shown.
    await evaluate(`(F.begin(), F.teleport(${JSON.stringify(FAR)}), 1)`);
    await sleep(400);
    await hide(true);
    const here = await kept();
    claim(here && here.seed === 7 && far(here.at, [FAR.x, 0, FAR.z]) < NEAR && here.form === 'bird', `hidden, the page keeps where it is (${here?.at.map(Math.round).slice(0, 3)}, ${here?.form}, hour ${here?.hours.toFixed(2)})`);
    await hide(false);
    claim(!(await kept()), 'shown again, it forgets');

    // Control: left in the ordinary way.
    await hide(true);
    await fresh();
    await load(() => send('Page.reload'));
    const again = await info();
    claim(again.mode === 'title' && far(again.at, woke.at) < 5 && far(again.at, here.at) > 1000, `control: a page loaded again in the ordinary way begins at the title where the world wakes (${Math.round(far(again.at, here.at))} m from where it was hidden)`);

    // Thrown out while hidden.
    await evaluate(`(F.begin(), F.teleport(${JSON.stringify(FAR)}), 1)`);
    await sleep(300);
    await hide(true);
    const before = await kept();
    await sleep(300);
    send('Page.crash').catch(() => {});
    await sleep(1500);
    await load(() => send('Page.navigate', { url }));
    const back = await info();
    claim(back.mode === 'fly' && far(back.at, before.at) < NEAR && Math.abs(back.hours - before.hours) < 0.05 && back.form === 'bird',
      `thrown out while hidden, it is picked up where it was: flying, ${Math.round(far(back.at, before.at))} m on, hour ${back.hours.toFixed(2)} (was ${before.hours.toFixed(2)})`);
    claim(!(await kept()), 'and what was kept is used once');

    // Thrown out while swimming: it comes back in the sea, never as a bird under the water.
    const sea = await evaluate(`(() => {
      const L = F.debug.land;
      for (let r = 300; r < 9000; r += 150) for (let a = 0; a < 6.28; a += 0.2) {
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (L.heightAt(x, z) < -40) return [x, z];
      }
      return null;
    })()`);
    if (!sea) claim(false, 'there is deep water to swim in');
    else {
      await evaluate(`(F.debug.traveller.dive({ x: ${sea[0]}, y: -12, z: ${sea[1]}, yaw: 0, pitch: 0, speed: 9, quiet: true }), 1)`);
      await sleep(300);
      await hide(true);
      const wet = await kept();
      await sleep(300);
      send('Page.crash').catch(() => {});
      await sleep(1500);
      await load(() => send('Page.navigate', { url }));
      const swum = await info();
      claim(wet?.form === 'dolphin' && swum.mode === 'fly' && swum.form === 'dolphin' && swum.at[1] < 0 && far(swum.at, wet.at) < NEAR,
        `thrown out while swimming, it is picked up in the sea: ${swum.form}, ${Math.round(far(swum.at, wet?.at ?? swum.at))} m on, ${Math.round(-swum.at[1])} m down`);
    }

    // A picture lost on hooves, brought back at a touch.
    await evaluate(`(F.walk({ x: ${FAR.x}, z: ${FAR.z}, heading: ${FAR.yaw} }), 1)`);       // on land, not in the sea above
    await sleep(300);
    const afoot = await info();
    await evaluate(`(window.lose = F.debug.renderer.gl.getExtension('WEBGL_lose_context'), lose.loseContext(), 1)`);
    await waitFor(`document.querySelector('#lost button')`, 'the lost picture said so');
    const said = await evaluate(`document.getElementById('lost').textContent`);
    const young = await evaluate('performance.now() < 30000');
    claim(/picture was lost/i.test(said) && (await kept())?.form === 'human', `a lost picture says so and keeps the place ("${said.replace(/\s+/g, ' ').trim()}")`);
    await fresh();
    await load(async () => {
      const at = await evaluate(`(() => { const r = document.querySelector('#lost button').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      const point = { x: at[0], y: at[1], id: 1, radiusX: 11, radiusY: 11, force: 1 };
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    });
    const up = await info();
    claim(up.mode === 'fly' && up.form === 'human' && far(up.at, afoot.at) < 30, `a touch brings it back on hooves where it stood (${Math.round(far(up.at, afoot.at))} m off${young ? '' : '; the page was old enough to come back alone'})`);

    // A page that has run a while comes back by itself.
    await waitFor('performance.now() > 31000', 'the page to have run a while', 60000);
    const stood = await info();
    await fresh();
    await load(() => evaluate(`(window.lose = F.debug.renderer.gl.getExtension('WEBGL_lose_context'), lose.loseContext(), setTimeout(() => lose.restoreContext(), 300), 1)`));
    const alone = await info();
    claim(alone.mode === 'fly' && alone.form === 'human' && far(alone.at, stood.at) < 30, `after a while, a lost picture comes back by itself (${Math.round(far(alone.at, stood.at))} m off)`);

    const bad = logs.filter((l) => /^(exception|error)/.test(l) && !/context|CONTEXT_LOST|WebGL/i.test(l));
    claim(bad.length === 0, `nothing went wrong on the way${bad.length ? ': ' + [...new Set(bad)].slice(0, 4).join(' | ') : ''}`);
  });
} finally {
  await server.close();
}
console.log(failed ? `\n${failed} claim${failed > 1 ? 's' : ''} failed` : '\nall claims hold');
process.exit(failed ? 1 : 0);
