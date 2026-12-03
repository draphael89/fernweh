// The judge of speed, through the real inputs: standing to full gallop, and the bird's
// sprint from cruise. A control with no input must show no speed.   node tools/speed.mjs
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
    const b = await bird(true), b0 = await bird(false);
    say(b.reach !== null && b.reach <= 3, 'bird sprint from cruise', `from ${b.from.toFixed(0)} m/s, 90 m/s after ${b.reach?.toFixed(2)} s, top ${b.top.toFixed(0)}`);
    say(b0.top < 75, 'control: no input, no sprint', `top ${b0.top.toFixed(0)} m/s`);
  });
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : 0;
