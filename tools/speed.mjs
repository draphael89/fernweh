// The judge of speed, through the real inputs: standing to full gallop, a run that never
// stops gathering, and the bird's sprint from cruise. Each claim has a control: no input must
// show no speed, and a pace only kept must not grow.   node tools/speed.mjs
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const server = await startServer({ quiet: true });
let failed = 0;
const say = (ok, name, detail) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failed++; };
try {
  await withPage({ width: 480, height: 270 }, async ({ send, evaluate, waitFor }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=42&paused=1` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    const horse = (press) => evaluate(`(() => {
      const F = __fernweh, T = F.debug.traveller;
      F.setMode('fly');
      F.walk({ x: 3320, z: 1433, heading: 1.9 });
      F.step(240);
      ${press ? "F.input.hold('up'); F.input.hold('dive');" : ''}
      let reach = null, top = 0;
      for (let i = 1; i <= 600; i++) {
        F.step(1);
        const v = T.body().speed;
        top = Math.max(top, v);
        if (reach === null && v >= 17) reach = i / 120;
      }
      F.input.releaseAll();
      return { reach, top };
    })()`);
    // A long run down to the shore and out over the open water, where nothing stands in the
    // way: the speed at each five seconds, then five more with the pace only kept.
    const run = (keys) => evaluate(`(() => {
      const F = __fernweh, T = F.debug.traveller;
      F.setMode('fly');
      F.walk({ x: 3320, z: 1433, heading: 5.0 });
      F.step(120);
      ${JSON.stringify(keys)}.forEach((k) => F.input.hold(k));
      const at = [];
      for (let s = 0; s < 5; s++) { F.step(600); at.push(T.body().speed); }
      F.input.releaseAll();
      F.input.hold('dive');
      F.step(600);
      const kept = T.body().speed;
      F.input.releaseAll();
      return { at, kept };
    })()`);
    const bird = (press) => evaluate(`(() => {
      const F = __fernweh, T = F.debug.traveller;
      T.reset();
      F.teleport({ x: 2080, y: 260, z: 2340, yaw: 3.4, pitch: 0, speed: 43 });
      F.step(120);
      const from = T.body().speed;
      ${press ? "F.input.hold('flap');" : ''}
      let reach = null, top = 0;
      for (let i = 1; i <= 480; i++) {
        F.step(1);
        const v = T.body().speed;
        top = Math.max(top, v);
        if (reach === null && v >= 90) reach = i / 120;
      }
      F.input.releaseAll();
      return { from, reach, top };
    })()`);
    const h = await horse(true), h0 = await horse(false);
    say(h.reach !== null && h.reach <= 2.5 && h.top >= 17, 'standing to full gallop', `17 m/s after ${h.reach?.toFixed(2)} s, top ${h.top.toFixed(1)} m/s`);
    say(h0.top < 2, 'control: no input, no gallop', `top ${h0.top.toFixed(1)} m/s`);
    const r = await run(['up']), u = await run(['up', 'dive']);
    const list = (a) => a.map((v) => v.toFixed(0)).join(', ');
    // Over real ground a hill or a tree broken through costs a little, so the claim is not
    // that every stretch gains more than the last: it never loses, and the last ten seconds
    // gain more than the first ten.
    const rising = (a) => a.every((v, i) => i === 0 || v > a[i - 1]) && a[4] - a[2] > a[2] - a[0];
    say(rising(r.at) && r.at[4] > 100, 'forward alone runs without a top, and the faster the faster', `m/s at 5, 10, 15, 20, 25 s: ${list(r.at)}`);
    say(rising(u.at) && u.at.every((v, i) => v > r.at[i]), 'urged, it gathers harder', `m/s at 5, 10, 15, 20, 25 s: ${list(u.at)}`);
    say(Math.abs(r.kept - r.at[4]) < r.at[4] * 0.05, 'control: a pace only kept does not grow', `${r.at[4].toFixed(0)} m/s, then ${r.kept.toFixed(0)} after five seconds kept`);
    const b = await bird(true), b0 = await bird(false);
    say(b.reach !== null && b.reach <= 3, 'bird sprint from cruise', `from ${b.from.toFixed(0)} m/s, 90 m/s after ${b.reach?.toFixed(2)} s, top ${b.top.toFixed(0)}`);
    say(b0.top < 75, 'control: no input, no sprint', `top ${b0.top.toFixed(0)} m/s`);
  });
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : 0;
