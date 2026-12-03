// What signs, tailwind and juice cost together (docs/calling.md): at 2429×1366, three scenes,
// alternating all of them on and off in one session so the machine's drift falls on both alike.
//   node tools/signs-cost.mjs
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const SCENES = {
  'opening bay': "__fernweh.teleport({ x: 2080, y: 62, z: 2340, yaw: 3.4, pitch: 0, speed: 43 })",
  'skimming at speed': "(__fernweh.teleport({ x: 2080, y: 6, z: 2340, yaw: 3.4, pitch: -0.02, speed: 100 }), __fernweh.input.hold('flap'))",
  'the grove on foot': "__fernweh.walk({ x: 1580, z: 5382, heading: -0.77, pitch: -0.06 })",
};
const server = await startServer({ quiet: true });
let worst = 0;
try {
  await withPage({ width: 2429, height: 1366 }, async ({ send, evaluate, waitFor, logs }) => {
    for (const [name, stage] of Object.entries(SCENES)) {
      await send('Page.navigate', { url: `${server.url}index.html?seed=42&paused=1&quality=1&compass=0` });
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
      await evaluate(`(__fernweh.setMode('fly'), __fernweh.setTime(15), ${stage}, __fernweh.step(120), __fernweh.bench(30), true)`);
      await evaluate(`(() => {
        const D = __fernweh.debug;
        window.extras = (on) => {
          if (D.signs) D.signs.visible = on;
          if (D.calls) D.calls.enabled = on;
          if (D.flow) D.flow.enabled = on;
          if (D.juice) D.juice.enabled = on;
          if (D.effects) D.effects.juicy = on;
        };
        return true;
      })()`);
      const got = { on: [], off: [] };
      for (let r = 0; r < 6; r++) {
        for (const on of r % 2 ? [true, false] : [false, true]) {
          got[on ? 'on' : 'off'].push((await evaluate(`(window.extras(${on}), ${stage}, __fernweh.step(30), __fernweh.bench(60))`)).median);
        }
      }
      const mid = (v) => { const s = [...v].sort((a, b) => a - b); return (s[2] + s[3]) / 2; };
      const cost = mid(got.on) - mid(got.off);
      worst = Math.max(worst, cost);
      console.log(`${name.padEnd(20)} off ${mid(got.off).toFixed(1)} ms   on ${mid(got.on).toFixed(1)} ms   cost ${cost.toFixed(2)} ms`);
    }
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  '));
  });
} finally {
  await server.close();
}
console.log(`${worst <= 1.5 ? 'pass' : 'FAIL'}  costs at most 1.5 ms median  (worst ${worst.toFixed(2)} ms)`);
process.exitCode = worst <= 1.5 ? 0 : 1;
