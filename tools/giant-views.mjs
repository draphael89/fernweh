// Pictures of the giant for fresh viewers (docs/sleeper.md): awake from 3 km, the same view
// with it hidden (the control), asleep from 3 km, and some closer. Names say nothing.
//   node tools/giant-views.mjs --out DIR [--world 42]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const out = arg('--out', 'out/giant');
const world = Number(arg('--world', '42'));
mkdirSync(out, { recursive: true });
const server = await startServer({ quiet: true });
try {
  await withPage({ width: 1280, height: 720 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=${world}&paused=1&quality=1&compass=0&mode=fly` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    await evaluate("(__fernweh.setMode('fly'), true)");
    // The viewpoint: `far` metres off at bearing `a` from the giant, looking at its middle.
    // The first three bearings, a fixed way round, from which nothing of the land stands
    // between a viewpoint `far` off and the giant's body and head.
    const OVER = "(() => { const F = __fernweh, S = F.debug.sleeper; F.teleport({ x: S.place.x, y: 1500, z: S.place.z, yaw: 0, pitch: 0, speed: 30 }); F.step(60); return true; })()";
    const clearBearings = async (far, up) => (await evaluate(OVER), evaluate(`(() => {
      const D = __fernweh.debug, S = D.sleeper, H = D.land;
      S.force('walking', 60); __fernweh.step(2);
      const k = S.skeleton().joints, got = [];
      for (let i = 0; i < 48 && got.length < 3; i++) {
        const a = 0.4 + i * 2.399963;                     // spread round the compass
        const x = k.back[0] + Math.sin(a) * ${far}, z = k.back[2] - Math.cos(a) * ${far};
        const y = Math.max(H.surfaceAt(x, z), 0) + ${up};
        const clear = [k.back, k.head, [k.back[0], k.back[1] * 0.5, k.back[2]]].every((p) => {
          for (let j = 1; j < 40; j++) {
            const f = j / 40;
            if (Math.max(H.heightAt(x + (p[0] - x) * f, z + (p[2] - z) * f), 0) > y + (p[1] - y) * f - 10) return false;
          }
          return true;
        });
        const apart = got.every((b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) > 0.9);
        if (clear && apart && H.surfaceAt(x, z) < 260) got.push(+a.toFixed(2));
      }
      return got;
    })()`));
    const shot = async (name, { phase, t = 0, far, a, up, hidden = false, hours = 17.4 }) => {
      await evaluate(OVER);
      const info = await evaluate(`(() => {
        const F = __fernweh, D = F.debug, S = D.sleeper;
        S.force(${JSON.stringify(phase)}, ${t});
        D.giant.visible = ${!hidden};
        F.setTime(${hours});
        F.step(2);
        const k = S.skeleton().joints, c = [k.back[0], (k.back[1] + k.head[1]) / 2, k.back[2]];
        const x = c[0] + Math.sin(${a}) * ${far}, z = c[2] - Math.cos(${a}) * ${far};
        let y = Math.max(D.land.surfaceAt(x, z), 0) + ${up};
        const yaw = Math.atan2(c[0] - x, -(c[2] - z));
        const pitch = Math.max(-0.3, Math.min(0.3, Math.atan2(c[1] - y, ${far})));
        F.teleport({ x, y, z, yaw, pitch: pitch * 0.5, speed: 30 });
        F.step(90);
        return { phase: S.state.phase, head: Math.round(k.head[1]), c: c.map(Math.round) };
      })()`);
      writeFileSync(join(out, `${name}.png`), Buffer.from((await evaluate('__fernweh.capture(16)')).split(',')[1], 'base64'));
      console.log(name, JSON.stringify(info));
    };
    const bearings = await clearBearings(3000, 260);
    console.log('clear bearings', bearings.join(', '));
    for (const [i, a] of bearings.entries()) {
      await shot(`awake-3km-${i}`, { phase: 'walking', t: 30 + i * 47, far: 3000, a, up: 260 });
      await shot(`hidden-3km-${i}`, { phase: 'walking', t: 30 + i * 47, far: 3000, a, up: 260, hidden: true });
      await shot(`asleep-3km-${i}`, { phase: 'asleep', far: 3000, a, up: 260 });
    }
    await shot('awake-1km', { phase: 'walking', t: 60, far: 1200, a: 1.4, up: 150 });
    await shot('awake-near', { phase: 'walking', t: 60, far: 450, a: 2.0, up: 60 });
    await shot('asleep-near', { phase: 'asleep', far: 600, a: 1.4, up: 120 });
    await shot('rising', { phase: 'rising', t: 20, far: 1600, a: 1.1, up: 180 });
    await shot('awake-dusk', { phase: 'walking', t: 90, far: 2200, a: 3.4, up: 200, hours: 19.3 });
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    console.log(bad.length ? 'page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  ') : 'no page errors');
  });
} finally {
  await server.close();
}
