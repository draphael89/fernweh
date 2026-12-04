// What the giant costs to draw (docs/sleeper.md): at 2429×1366 with it filling much of the
// view, shown and hidden in turn in one session, so the machine's drift falls on both alike.
//   node tools/giant-cost.mjs
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const SCENES = [['awake, 1.2 km', 'walking', 1200, 150], ['awake, under it', 'walking', 250, 60], ['asleep, 600 m', 'asleep', 600, 120]];
const server = await startServer({ quiet: true });
let worst = 0;
try {
  await withPage({ width: 2429, height: 1366 }, async ({ send, evaluate, waitFor, logs }) => {
    for (const [name, phase, far, up] of SCENES) {
      await send('Page.navigate', { url: `${server.url}index.html?seed=42&paused=1&quality=1&compass=0&mode=fly` });
      await new Promise((r) => setTimeout(r, 400));
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
      const stage = `(() => { const F = __fernweh, D = F.debug, S = D.sleeper; F.setMode('fly'); F.setTime(17.4); S.force('${phase}', 60); F.step(2);
        const k = S.skeleton().joints, c = [k.back[0], k.back[1], k.back[2]], x = c[0] + ${far}, z = c[2];
        const y = Math.max(D.land.surfaceAt(x, z), 0) + ${up};
        F.teleport({ x, y, z, yaw: -Math.PI / 2, pitch: ${phase === 'walking'} ? 0.12 : -0.08, speed: 30 }); F.step(60); return true; })()`;
      await evaluate(stage);
      await evaluate('(__fernweh.bench(30), true)');
      const got = { on: [], off: [] };
      for (let r = 0; r < 6; r++) {
        for (const on of r % 2 ? [true, false] : [false, true]) {
          got[on ? 'on' : 'off'].push((await evaluate(`(__fernweh.debug.giant.visible = ${on}, __fernweh.bench(60))`)).median);
        }
      }
      const mid = (v) => { const s = [...v].sort((a, b) => a - b); return (s[2] + s[3]) / 2; };
      const cost = mid(got.on) - mid(got.off);
      worst = Math.max(worst, cost);
      console.log(`${name.padEnd(18)} hidden ${mid(got.off).toFixed(1)} ms   shown ${mid(got.on).toFixed(1)} ms   cost ${cost.toFixed(2)} ms`);
    }
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  '));
  });
  console.log(`${worst <= 2 ? 'pass' : 'FAIL'}  at most 2 ms median  (worst ${worst.toFixed(2)} ms)`);
  process.exitCode = worst <= 2 ? 0 : 1;
} finally {
  await server.close();
}
