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
//
// The last scene is a cataclysm itself (src/unbound/spells), cast once with its own key from where
// the spells' check casts it. A cast takes seconds and the machine drifts in seconds, so it is
// not set again for each arm: at each moment measured the world is held still (a freeze, asked for
// again before every frame, so the same picture is drawn over and over) and the two arms are
// taken by turns, 20 frames each back to back with one wait for the GPU at the end:
//   drawn   the frame as it is played
//   hidden  the same frame without the track's own passes
// What the passes add is the median of each pair's difference. The track's step is timed inside
// the page over the ticks before each moment (a frame is two of them). Its lamps and its bending
// of the picture are the renderer's to draw and are in both arms. The bar is on passes and two
// steps together: under 4 ms, a quarter of a 60 Hz frame.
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
// name, the spell, where its middle is, the moments measured (ticks after its great blow)
const CASTS = [
  ['Starfall cast from the wing', 'starfall', { x: -1500, z: 6750 }, [40, 130, 360, 720]],
];
const C = `${U}.tracks.spells.check`;
const SETTLED = `import('/src/world/edits.js').then((m) => { const land = __fernweh.debug.land; return m.edits.queue.length === 0 && !land.fine.pending && !land.wide.pending; })`;
const median = (v) => { const s = [...v].sort((a, b) => a - b); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };

const server = await startServer({ quiet: true });
let worst = 0, control = null, added = 0, plain = 0, casts = 0, nothing = 0;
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
    {
      // The control first, standing on the plain with nothing live.
      await evaluate(`(() => { const t = ${U}.tracks.fx, raw = t.step; window.__load = 0; window.__stepped = 0; t.step = (dt) => { raw(dt); window.__stepped++; const t0 = performance.now(); while (performance.now() - t0 < window.__load) ; }; return true; })()`);
      // The load is in the track's step, so the track must be being stepped: a page still at its
      // title steps nothing, and would show no load at all.
      const stepped = async (frames) => { const was = await evaluate('window.__stepped'); await evaluate(`__fernweh.bench(${frames})`); return (await evaluate('window.__stepped')) - was; };
      let ran = await stepped(1);
      for (let i = 0; i < 40 && ran < 42; i++) { await evaluate(`(${FOOT}, __fernweh.step(30), true)`); ran = await stepped(1); }
      console.log(`in play: the track is stepped ${ran} times in a measure of 21 frames`);
      // Pair by pair, the two of a pair one after the other: the machine drifts between pairs.
      await evaluate('__fernweh.bench(40)');
      const seen = [], from = await evaluate('window.__stepped');
      for (let r = 0; r < Math.max(rounds * 2, 8); r++) {
        const got = {};
        for (const load of r % 2 ? [1.5, 0] : [0, 1.5]) got[load] = (await evaluate(`(window.__load = ${load}, __fernweh.bench(30))`)).median;
        seen.push(got[1.5] - got[0]);
      }
      await evaluate('window.__load = 0');
      control = median(seen);
      seen.sort((a, b) => a - b);
      const perFrame = ((await evaluate('window.__stepped')) - from) / (seen.length * 2 * 50);
      console.log(`control: 1.5 ms added to each tick of the track is seen as +${control.toFixed(2)} ms a frame (the middle half of ${seen.length} pairs from ${seen[seen.length >> 2].toFixed(2)} to ${seen[(seen.length * 3) >> 2].toFixed(2)}; the track stepped ${perFrame.toFixed(2)} times a frame)`);
    }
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
      plain++;
      console.log(`${name.padEnd(48)} none ${m.none.toFixed(1)}  hidden ${m.hidden.toFixed(1)}  drawn ${m.drawn.toFixed(1)} (95th ${t.toFixed(1)})   stepping it +${(m.hidden - m.none).toFixed(2)}  drawing it +${(m.drawn - m.hidden).toFixed(2)}  = ${(100 * (m.drawn - m.none) / m.drawn).toFixed(0)}% of the frame   ${m.drawn < 16.7 ? 'under' : 'OVER'} 16.7`);
    }
    // ---- a cataclysm, cast
    const step = (n) => evaluate(`(__fernweh.step(${n}), true)`);
    const steps = async (n) => { for (let left = n; left > 0; left -= 30) await step(Math.min(left, 30)); };
    const tap = async (code) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, code, key: code.replace('Digit', '') }); };
    // `frames` frames of the world held still (a freeze asked for again before each), back to back,
    // with one wait for the GPU at the end: ms a frame.
    const held = (shown, frames) => evaluate(`(() => {
      const c = ${FX}, t = ${S}.time, gl = document.getElementById('world').getContext('webgl2'), px = new Uint8Array(4);
      const wait = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
      c.shown = ${shown};
      for (let i = 0; i < 3; i++) { t.hitstop(16); __fernweh.frame(); }
      wait();
      const t0 = performance.now();
      for (let i = 0; i < ${frames}; i++) { t.hitstop(16); __fernweh.frame(); }
      wait();
      const ms = (performance.now() - t0) / ${frames};
      c.shown = true;
      return ms;
    })()`);
    for (const [name, id, place, marks] of CASTS.filter((s) => s[0].includes(only))) {
      // Nothing of the last scene left, the land as it was made, the spell rested.
      await evaluate(`import('/src/world/edits.js').then((m) => { while (m.edits.undo()); return true; })`);
      for (let i = 0; i < 400 && !(await evaluate(SETTLED)); i++) await step(1);
      await evaluate(`(() => { const c = ${FX}; ${S}.fx.clear(); c.scars.forget(); c.shown = true; ${C}.rest(); return true; })()`);
      const N = (await evaluate(`${C}.SPELLS`))[id], y = (await evaluate(`${S}.terrain.query([[${place.x}, ${place.z}]])`))[0];
      const put = () => evaluate(`(() => { const d = 3.4, f = [Math.sin(d), -Math.cos(d)]; __fernweh.teleport({ x: ${place.x} - f[0] * 620, y: ${y} + 230, z: ${place.z} - f[1] * 620, yaw: d, pitch: -Math.atan2(230, 620), speed: 16 }); return true; })()`);
      await put(); await step(12); await put(); await step(2);
      const calm = [];
      for (let i = 0; i < 3; i++) calm.push(await held(true, 20));
      const before = median(calm);
      await evaluate(`(__fernweh.tick(${S}.time.held), true)`);
      // The track's own step, timed inside the page from here on.
      await evaluate(`(() => { const t = ${U}.tracks.fx, raw = t.step; window.__spent = 0; window.__ticks = 0; t.step = (dt) => { const t0 = performance.now(); raw(dt); window.__spent += performance.now() - t0; window.__ticks++; }; return true; })()`);
      await tap(N.key); await step(3);
      if (!(await evaluate(`!!${C}.act`))) throw new Error(`${id} was not cast: ${await evaluate(`document.querySelector('.ub-say')?.textContent ?? ''`)}`);
      console.log(`${name}: the eye ${Math.round(Math.hypot(620, 230))} m from its middle; before it is cast a frame of the held world is ${before.toFixed(1)} ms`);
      let at = 3;
      const blow = Math.round(N.blow * 120);
      for (const mark of marks) {
        await evaluate('(window.__spent = 0, window.__ticks = 0, true)');
        await steps(blow + mark - at); at = blow + mark;
        const ticked = await evaluate('window.__spent / Math.max(window.__ticks, 1)');
        await put(); await step(1); at += 1;
        const drawn = [], hidden = [];
        for (let r = 0; r < rounds * 2; r++) {
          for (const shown of r % 2 ? [false, true] : [true, false]) (shown ? drawn : hidden).push(await held(shown, 20));
        }
        // The null of this measure, once: the same arm against itself must come out at nothing.
        if (mark === marks[0]) {
          const same = [];
          for (let r = 0; r < rounds * 2; r++) same.push((await held(true, 20)) - (await held(true, 20)));
          same.sort((a, b) => a - b);
          nothing = Math.max(Math.abs(same[same.length >> 2]), Math.abs(same[(same.length * 3) >> 2]));
          console.log(`  null: drawn against drawn, ${same.length} pairs: ${median(same).toFixed(2)} ms (the middle half from ${same[same.length >> 2].toFixed(2)} to ${same[(same.length * 3) >> 2].toFixed(2)})`);
        }
        const live = await evaluate(`${FX}.live`);
        const diff = drawn.map((v, r) => v - hidden[r]).sort((a, b) => a - b), adds = median(diff), d = median(drawn);
        added = Math.max(added, adds + 2 * ticked);
        casts++;
        console.log(`  ${(mark / 120).toFixed(1).padStart(4)} s after the blow   hidden ${median(hidden).toFixed(1)}  drawn ${d.toFixed(1)}   its passes +${adds.toFixed(2)} ms a frame (the middle half of ${diff.length} pairs from ${diff[diff.length >> 2].toFixed(2)} to ${diff[(diff.length * 3) >> 2].toFixed(2)}) = ${(100 * adds / d).toFixed(0)}% of the frame; its step ${ticked.toFixed(3)} ms a tick over the ticks before   [${live.chunks} chunks, ${live.air} bodies of air, ${live.motes} motes]`);
        // The freeze asked for last is let run out before the world is stepped on.
        await evaluate(`(__fernweh.tick(${S}.time.held), true)`);
      }
    }
    const bad = logs.filter((l) => /^(exception|error)/.test(l) && !/WebSocket|ERR_CONNECTION_REFUSED/.test(l));
    if (bad.length) console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  '));
  });
} finally { await server.close(); }
const sees = control >= 2;
// The load in the ticks is the control of the plain scenes (it proves bench() sees a cost); the
// cataclysm's measure has its own null, and is judged only if that null is under 1 ms.
if (plain && !sees) console.log('the control was not seen, so the plain scenes judge nothing');
if (plain) console.log(`${worst < 16.7 && sees ? 'pass' : 'FAIL'}  the worst drawn median of the plain scenes is ${worst.toFixed(1)} ms (bar 16.7)`);
const still = nothing < 1;
if (casts) console.log(`${added < 4 && still ? 'pass' : 'FAIL'}  the most the track adds to a frame of a cataclysm, its passes and two of its steps, is ${added.toFixed(2)} ms (bar 4)${still ? '' : `; its null ran to ${nothing.toFixed(2)} ms, so this judges nothing`}`);
process.exit((!plain || (worst < 16.7 && sees)) && (!casts || (added < 4 && still)) ? 0 : 1);
