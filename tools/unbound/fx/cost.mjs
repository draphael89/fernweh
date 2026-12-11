// What track 4 costs a frame at 1600 by 900, in one page, the arms taken by turns so that the
// machine's drift (other sessions bench on it at once) falls on all alike. Read the differences
// and the shares, not the totals.
//   node tools/unbound/fx/cost.mjs [--rounds 5] [--scene <part of a scene's name>]
// Each scene is set again before every measure, and measured over the second that follows:
//   none    nothing of the track's is live
//   hidden  the scene is live and stepped, and the track draws none of it
//   drawn   the scene as it is played
// A frame is two ticks and a draw, and the GPU is waited for after each (__fernweh.bench).
// The control adds 1.5 ms to each tick of the track, which must be seen as at least 2 ms a frame.
import { startServer } from '../../serve.mjs';
import { withPage } from '../../browser.mjs';

const arg = (name, or) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : or);
const rounds = Number(arg('--rounds', 5)), only = arg('--scene', '');
const U = '__fernweh.debug.unbound', S = `${U}.services`, FX = `${U}.tracks.fx.check`;
const PLAIN = { x: -1480, z: 6330, heading: 3.4 };
const AHEAD = (d) => `(() => { const h = ${PLAIN.heading}, x = ${PLAIN.x} + Math.sin(h) * ${d}, z = ${PLAIN.z} - Math.cos(h) * ${d}; return [x, Math.max(${S}.terrain.height(x, z), 0), z]; })()`;
const FOOT = `__fernweh.walk(${JSON.stringify(PLAIN)})`;
const ALOFT = `(() => { const h = ${PLAIN.heading}, a = ${AHEAD(210)}; __fernweh.teleport({ x: a[0] - Math.sin(h) * 2000, y: a[1] + 420, z: a[2] + Math.cos(h) * 2000, yaw: h, pitch: -0.12, speed: 20 }); })()`;
// name, how to stand, what to set off, ticks to let it run before the measure
const SCENES = [
  ['the Smite 60 m off, as its ball of fire swells', FOOT, `${S}.fx.explosion(${AHEAD(60)}, 36)`, 30],
  ['the Smite 60 m off, 3 s on: fire, smoke, stone', FOOT, `${S}.fx.explosion(${AHEAD(60)}, 36)`, 360],
  ['210 m from a blast 300 m across, in its dust', FOOT, `${S}.fx.explosion(${AHEAD(210)}, 150)`, 300],
  ['the same blast from 2 km off in the air', ALOFT, `${S}.fx.explosion(${AHEAD(210)}, 150)`, 300],
  ['every call at once, 100 m off', FOOT, `(() => { const S = ${S}, a = ${AHEAD(100)}; S.fx.fire(a, { radius: 9, life: 30 }); S.fx.vortex([a[0] + 40, a[1], a[2]], { radius: 16, life: 30 }); S.fx.column([a[0] - 40, a[1], a[2]], { radius: 16, life: 30 }); S.fx.wave(a, { reach: 80 }); S.fx.debris(a, { n: 60, speed: 30, size: 1 }); S.fx.arc([a[0], a[1] + 200, a[2]], a, { life: 3 }); })()`, 60],
  ['three Smites at once, 40, 55 and 70 m off', FOOT, `(() => { const S = ${S}; S.fx.explosion(${AHEAD(40)}, 36); S.fx.explosion(${AHEAD(55)}, 36); S.fx.explosion(${AHEAD(70)}, 36); })()`, 90],
  ['20 scars about, the eye standing in one', FOOT, `(() => { const S = ${S}; for (let i = 0; i < 20; i++) { const a = i * 2.4, d = i ? 30 + i * 22 : 0; S.fx.scorch(${PLAIN.x} + Math.sin(a) * d, ${PLAIN.z} + Math.cos(a) * d, 26); } })()`, 10],
  ['a scar 60 m off and nothing else', FOOT, `${S}.fx.scorch(${AHEAD(60)}[0], ${AHEAD(60)}[2], 26)`, 10],
];
const median = (v) => { const s = [...v].sort((a, b) => a - b); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };

const server = await startServer({ quiet: true });
let worst = 0, control = null;
try {
  await withPage({ width: 1600, height: 900 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?unbound=1&seed=42&paused=1&quality=1&time=11` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot', 240000);
    await evaluate(`(${FOOT}, __fernweh.step(30), true)`);
    console.log(`drawn at ${JSON.stringify(await evaluate('__fernweh.bench(10).size'))}, ${rounds} rounds, medians of each round's median (ms a frame)`);
    const measure = (stand, set, ticks, arm) => evaluate(`(() => {
      const c = ${FX};
      ${S}.fx.clear(); c.scars.forget(); c.shown = true;
      ${stand};
      __fernweh.step(20);
      if (${arm !== 'none'}) { ${set}; }
      c.shown = ${arm !== 'hidden'};
      for (let left = ${ticks}; left > 0; left -= 30) __fernweh.step(Math.min(left, 30));
      const b = __fernweh.bench(40);
      c.shown = true;
      return b;
    })()`);
    for (const [name, stand, set, ticks] of SCENES.filter((s) => s[0].includes(only))) {
      const got = { none: [], hidden: [], drawn: [] }, tail = { none: [], hidden: [], drawn: [] };
      const order = ['none', 'hidden', 'drawn'];
      for (let r = 0; r < rounds; r++) {
        for (let i = 0; i < 3; i++) {
          const arm = order[(i + r) % 3], b = await measure(stand, set, ticks, arm);
          got[arm].push(b.median); tail[arm].push(b.p95);
        }
      }
      const m = { none: median(got.none), hidden: median(got.hidden), drawn: median(got.drawn) }, t = median(tail.drawn);
      worst = Math.max(worst, m.drawn);
      console.log(`${name.padEnd(48)} none ${m.none.toFixed(1)}  hidden ${m.hidden.toFixed(1)}  drawn ${m.drawn.toFixed(1)} (95th ${t.toFixed(1)})   stepping it +${(m.hidden - m.none).toFixed(2)}  drawing it +${(m.drawn - m.hidden).toFixed(2)}  = ${(100 * (m.drawn - m.none) / m.drawn).toFixed(0)}% of the frame   ${m.drawn < 16.7 ? 'under' : 'OVER'} 16.7`);
      if (control === null) {
        await evaluate(`(() => { const t = ${U}.tracks.fx, raw = t.step; window.__load = 0; t.step = (dt) => { raw(dt); const t0 = performance.now(); while (performance.now() - t0 < window.__load) ; }; return true; })()`);
        const on = [], off = [];
        for (let r = 0; r < rounds; r++) for (const load of r % 2 ? [1.5, 0] : [0, 1.5]) (load ? on : off).push((await evaluate(`(window.__load = ${load}, __fernweh.bench(40))`)).median);
        await evaluate('window.__load = 0');
        control = median(on) - median(off);
        console.log(`control: 1.5 ms added to each tick of the track is seen as +${control.toFixed(2)} ms a frame`);
      }
    }
    const bad = logs.filter((l) => /^(exception|error)/.test(l) && !/WebSocket|ERR_CONNECTION_REFUSED/.test(l));
    if (bad.length) console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  '));
  });
} finally { await server.close(); }
const sees = control >= 2;
console.log(`${worst < 16.7 && sees ? 'pass' : 'FAIL'}  the worst drawn median is ${worst.toFixed(1)} ms (bar 16.7)${sees ? '' : '; the control was not seen, so this judges nothing'}`);
process.exit(worst < 16.7 && sees ? 0 : 1);
