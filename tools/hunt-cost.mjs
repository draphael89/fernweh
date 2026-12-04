// G6: what the hunt costs a frame, at 2429×1366, turned on and off by turns in one session so the
// machine's drift falls on both alike. Off still draws the same world; only the hunt stops.
//   node tools/hunt-cost.mjs [--box a]
// The control adds a 3 ms load a frame, which must be seen as at least 2 ms.
// What is timed is the main thread: two ticks and the drawing calls, with the queue emptied between
// frames and that wait left out. The whole frame with its wait sits near 16.7 ms here and swallowed
// the 3 ms control, so it cannot judge this. The one extra figure's drawing on the GPU is not in it.
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const i = process.argv.indexOf('--box');
const box = i > 0 ? process.argv[i + 1] : 'a';

// Each scene: how to stand there, and what to wait for (ticks of 1/120 s).
const valley = '__fernweh.walk({ x: 3500, z: 1500, heading: 0.4 })';
const wear = box === 'a' ? '(__fernweh.hunt.w.become("deer"), __fernweh.hunt.rules.wearing = "deer", __fernweh.hunt.rules.bringAt = 0, true)' : 'true';
const SCENES = {
  'among the herds on foot': [valley, box === 'a' ? '__fernweh.hunt.w.become("person")' : 'true', '__fernweh.tick(240)'],
  'low over the valley': ['__fernweh.teleport({ x: 3500, y: __fernweh.debug.land.heightAt(3500, 1500) + 14, z: 1500, yaw: 0.4, pitch: 0, speed: 100 })', '__fernweh.tick(120)'],
  'eaters on the way': [valley, wear, '__fernweh.tick(2400)'],
};
const median = (v) => { const s = [...v].sort((a, b) => a - b); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };

const server = await startServer({ quiet: true });
let worstMedian = -1e9, worstTail = -1e9, control = null;
try {
  await withPage({ width: 2429, height: 1366 }, async ({ send, evaluate, waitFor, logs }) => {
    for (const [name, stage] of Object.entries(SCENES)) {
      await send('Page.navigate', { url: `${server.url}index.html?seed=42&paused=1&quality=1&compass=0&mode=fly&hunt=${box}` });
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot', 240000);
      await evaluate('__fernweh.setTime(15), true');
      for (const step of stage) await evaluate(`${step}, true`);
      await evaluate('__fernweh.bench(30), true');
      await evaluate(`(() => {
        const gl = document.querySelector('canvas').getContext('webgl2'), px = new Uint8Array(4);
        window.cpu = (n) => {
          const t = [];
          for (let i = 0; i < n + 10; i++) {
            const t0 = performance.now();
            __fernweh.frame();
            const t1 = performance.now();
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
            if (i >= 10) t.push(t1 - t0);
          }
          t.sort((a, b) => a - b);
          return { median: t[t.length >> 1], p95: t[Math.floor(t.length * 0.95)] };
        };
        return true;
      })()`);
      const turns = async (set) => {
        const got = { on: [], off: [] };
        for (let r = 0; r < 6; r++) {
          for (const on of r % 2 ? [true, false] : [false, true]) {
            got[on ? 'on' : 'off'].push(await evaluate(`(${set(on)}, __fernweh.step(30), window.cpu(90))`));
          }
        }
        return {
          off: median(got.off.map((b) => b.median)), on: median(got.on.map((b) => b.median)),
          offTail: median(got.off.map((b) => b.p95)), onTail: median(got.on.map((b) => b.p95)),
        };
      };
      const c = await turns((on) => `__fernweh.hunt.on = ${on}`);
      worstMedian = Math.max(worstMedian, c.on - c.off);
      worstTail = Math.max(worstTail, c.onTail - c.offTail);
      console.log(`${name.padEnd(24)} median ${c.off.toFixed(1)} → ${c.on.toFixed(1)} ms (${(c.on - c.off).toFixed(2)})   95th ${c.offTail.toFixed(1)} → ${c.onTail.toFixed(1)} ms (${(c.onTail - c.offTail).toFixed(2)})`);
      if (control === null) {
        await evaluate(`(() => { __fernweh.hunt.on = true; const R = __fernweh.hunt.rules, raw = R.after; window.load = 0; R.after = (...a) => { const t = performance.now(); while (performance.now() - t < window.load) ; return raw(...a); }; return true; })()`);
        const k = await turns((on) => `window.load = ${on ? 1.5 : 0}`);
        control = k.on - k.off;
        console.log(`control, 1.5 ms a tick     median ${k.off.toFixed(1)} → ${k.on.toFixed(1)} ms (${control.toFixed(2)})`);
      }
    }
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  '));
  });
} finally {
  await server.close();
}
const ok = worstMedian <= 1 && worstTail <= 2, sees = control >= 2;
console.log(`${ok ? 'pass' : 'FAIL'}  worst median +${worstMedian.toFixed(2)} ms (bar 1.0), worst 95th +${worstTail.toFixed(2)} ms (bar 2.0)`);
console.log(`${sees ? 'pass' : 'FAIL'}  control: a 3 ms load a frame is seen as ${control.toFixed(2)} ms (bar 2)`);
process.exitCode = ok && sees ? 0 : 1;
