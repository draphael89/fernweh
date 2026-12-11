// What the living world's cloud veil (src/unbound/living/skymass.js) adds to a frame at 1600 by
// 900: both arms in one page, frame by frame in turn, so that the machine's drift (other sessions
// bench on it at once) falls on both alike. Read the milliseconds added, not the totals.
//   node tools/unbound/living/cost.mjs [--rounds 6] [--scene <part of a scene's name>] [--times 1]
// --times n draws the veil n times in each frame and divides what that adds by n: for telling one
// shader from another on a busy machine. The bars are judged on --times 1 only.
// --part march|join draws only the one of the veil's two passes (the march at half size, the
// join that lays it over the picture), to say which of them the time goes to.
// A frame is two ticks and a draw, and the GPU is waited for after each. Each scene is set again
// before every round (the eye is put back where it stood against the storm), the living world
// is held still while it is measured so that no bolt falls in one arm and not the other, and
// the frames of a round go in pairs, one of each arm, which first by lot. The two controls say what the numbers are
// worth: the same arm against itself (the floor: nothing under it is seen), and 1.5 ms of work
// added to the veil's own draw (which must be seen as about 1.5 ms). Beside the milliseconds each
// scene says what the march did (rays, readings of the noise), which is counted and so is the
// same on a busy machine as on a quiet one: tools/unbound/living.mjs holds the veil to that.
import { startServer } from '../../serve.mjs';
import { withPage } from '../../browser.mjs';

const arg = (name, or) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : or);
const rounds = Number(arg('--rounds', 6)), only = arg('--scene', ''), times = Math.max(1, Number(arg('--times', 1))), part = arg('--part', '');
const FRAMES = 60;      // frames of each arm in a round
const U = '__fernweh.debug.unbound', S = `${U}.services`, L = `${U}.tracks.living.check`;
const PLAIN = { x: -1480, z: 6330 };
const WIND = [0.8291, 0.5592];
// The bars, ms added to a frame (the coordinator's, 2026-12-11).
const BARS = { horizon: 1, called: 3, none: 0.2 };

// The eye put somewhere, looking at a place: by wing (up m over the ground) or on foot.
const eye = (from, at, pitch, up) => `(() => { const land = __fernweh.debug.land, f = ${from}, a = ${at}; __fernweh.teleport({ x: f[0], y: Math.max(land.heightAt(f[0], f[1]), 0) + ${up}, z: f[1], yaw: Math.atan2(a[0] - f[0], -(a[1] - f[1])), pitch: ${pitch}, speed: 20 }); })()`;
const HORIZON = `(() => { const c = ${L}.storms.cells.find((c) => c.quiet); return [c.x, c.z]; })()`;
const CALLED = `(() => { const c = ${L}.storms.heavy()[0]; return [c.x, c.z, c.r]; })()`;
const HERE = `[${PLAIN.x}, ${PLAIN.z}]`;
// name, the bar it is held to, whether a storm is called for it, how the eye is set
const SCENES = [
  ['only the horizon storm, in view', BARS.horizon, false, eye(HERE, HORIZON, 0.05, 250)],
  ['only the horizon storm, the eye turned from it', BARS.none, false, eye(HERE, `(() => { const c = ${HORIZON}; return [2 * ${PLAIN.x} - c[0], 2 * ${PLAIN.z} - c[1]]; })()`, 0.05, 250)],
  ['under a called storm, looking up into it', BARS.called, true, eye(`(() => { const c = ${CALLED}; return [c[0] + ${WIND[0]} * c[2] * 0.4, c[1] + ${WIND[1]} * c[2] * 0.4]; })()`, CALLED, 0.3, 45)],
  ['under a called storm, on foot', BARS.called, true, `(() => { const c = ${CALLED}, x = c[0] + ${WIND[0]} * c[2] * 0.4, z = c[1] + ${WIND[1]} * c[2] * 0.4; __fernweh.walk({ x, z, heading: Math.atan2(c[0] - x, -(c[1] - z)) }); })()`],
  ['a called storm filling the sky, from 3.6 km', BARS.called, true, eye(`(() => { const c = ${CALLED}; return [c[0] - ${WIND[1]} * 3600, c[1] + ${WIND[0]} * 3600]; })()`, CALLED, 0.12, 300)],
  ['a called storm with the eye turned from it', BARS.none, true, eye(`(() => { const c = ${CALLED}; return [c[0] - ${WIND[1]} * (c[2] * 3.4 + 2500), c[1] + ${WIND[0]} * (c[2] * 3.4 + 2500)]; })()`, `(() => { const c = ${CALLED}; return [c[0] - ${WIND[1]} * 30000, c[1] + ${WIND[0]} * 30000]; })()`, 0.05, 300)],
];
// The mean of the middle half: the page's clock is read to a tenth of a millisecond, and a
// median of such readings cannot say less than that.
const middle = (v) => { const s = [...v].sort((a, b) => a - b), q = s.length >> 2, m = s.slice(q, s.length - q); return m.reduce((a, b) => a + b, 0) / m.length; };

const server = await startServer({ quiet: true });
let fail = 0;
try {
  await withPage({ width: 1600, height: 900 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?unbound=1&seed=42&paused=1&quality=1&time=11` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot', 240000);
    await evaluate('(__fernweh.step(30), true)');
    // One round: the two arms frame by frame in turn. An arm is the veil on, the veil off, or
    // the veil on with 1.5 ms of work beside it.
    await evaluate(`(() => {
      const gl = __fernweh.debug.land.gl, sm = ${L}.skymass, px = new Uint8Array(4), raw = sm.draw.bind(sm);
      window.__load = 0;
      // The veil draws twice: the march, then the join. One of them can be left out.
      const part = '${part}', real = gl.drawArrays;
      sm.draw = (...a) => {
        let n = 0;
        if (part) gl.drawArrays = (...b) => { if ((part === 'march') === (n++ % 2 === 0)) real.apply(gl, b); };
        for (let k = 0; k < ${times}; k++) raw(...a);
        if (part) delete gl.drawArrays;
        const t0 = performance.now();
        while (performance.now() - t0 < window.__load) ;
      };
      const set = (how) => { sm.off = how === 'off'; window.__load = how === 'load' ? 1.5 : 0; };
      const frame = () => {
        const t0 = performance.now();
        __fernweh.frame();
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return performance.now() - t0;
      };
      let seed = 20261211, first = 'a';
      window.__round = (a, b, n) => {
        const out = { a: [], b: [], drawn: 0 };
        // The land about a new place is still being fetched for a while after the eye is put there.
        set(a);
        for (let i = 0; i < 40; i++) frame();
        for (let i = 0; i < n * 2; i++) {
          // In pairs, and which of a pair goes first by lot: the game's own passes go round in
          // fours and eights (its clouds, its jitter), and a fixed order would fall in step with them.
          if (!(i & 1)) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; first = seed & 0x10000 ? 'a' : 'b'; }
          const which = i & 1 ? (first === 'a' ? 'b' : 'a') : first, how = which === 'a' ? a : b;
          set(how);
          out[which].push(frame());
          if (how !== 'off') out.drawn = Math.max(out.drawn, sm.drawn);
        }
        set('on');
        return out;
      };
      return true;
    })()`);
    const size = await evaluate('__fernweh.bench(4).size');
    console.log(`drawn at ${JSON.stringify(size)}; ${rounds} rounds of ${FRAMES} frames an arm; the mean of the middle half of each arm's frames, ms`);
    let called = false, floor = null, seen = null;
    const measure = async (stand, a, b) => {
      const A = [], B = [];
      let drawn = 0;
      for (let r = 0; r < rounds; r++) {
        await evaluate(`(${stand}, __fernweh.step(6), true)`);
        const got = await evaluate(`__round(${JSON.stringify(a)}, ${JSON.stringify(b)}, ${FRAMES})`);
        A.push(...got.a); B.push(...got.b); drawn = Math.max(drawn, got.drawn);
      }
      return { a: middle(A), b: middle(B), drawn };
    };
    for (const [name, bar, wants, stand] of SCENES.filter((s) => s[0].includes(only))) {
      if (wants && !called) {
        // A storm called down on the plain, and let grow; then the living world held still.
        await evaluate(`(${L}.hazards.rules.still = false, __fernweh.walk({ x: ${PLAIN.x}, z: ${PLAIN.z}, heading: 3.4 }), __fernweh.step(30), true)`);
        await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyK', key: 'k' });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyK', key: 'k' });
        for (let i = 0; i < 50; i++) await evaluate('(__fernweh.step(30), true)');
        called = true;
      }
      await evaluate(`(${L}.hazards.rules.still = true, ${S}.player.heal?.(100), true)`);
      if (floor === null) {
        const f = await measure(stand, 'off', 'off');
        floor = Math.abs(f.a - f.b);
        const c = await measure(stand, 'load', 'on');
        seen = c.a - c.b;
        console.log(`control: the veil off against itself differs by ${floor.toFixed(2)} ms (the floor); 1.5 ms of work added to the veil's draw is seen as +${seen.toFixed(2)} ms`);
      }
      const m = await measure(stand, 'on', 'off'), added = (m.a - m.b) / times;
      const where = await evaluate(`(() => { const b = ${S}.player.feet(); return ${L}.storms.cells.map((c) => (c.quiet ? 'horizon' : 'called') + ' ' + Math.round(Math.hypot(c.x - b[0], c.z - b[2])) + ' m off, reach ' + Math.round(c.r)).join('; '); })()`);
      // And what the march did for it, counted and not timed: the same on any machine.
      const asked = await evaluate(`(() => { ${stand}; __fernweh.step(6); const sm = ${L}.skymass; sm.counting = true; __fernweh.frame(); const a = sm.asked; sm.counting = false; __fernweh.frame(); return a; })()`);
      const ok = added <= bar;
      if (!ok && times === 1 && !part) fail++;
      console.log(`${ok ? 'ok  ' : 'OVER'}  ${name.padEnd(48)} the veil ${added < 0 ? '' : '+'}${added.toFixed(2)} ms (bar ${bar})  [with ${m.a.toFixed(2)}, without ${m.b.toFixed(2)}]  its march: ${Math.round(asked.rays / 1000)}k rays, ${(asked.noise / 1e6).toFixed(2)}M readings of the noise  masses drawn ${m.drawn}${where ? `  [${where}]` : ''}`);
    }
    const bad = logs.filter((l) => /^(exception|error)/.test(l) && !/WebSocket|ERR_CONNECTION_REFUSED/.test(l));
    if (bad.length) { fail++; console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  ')); }
    const sees = seen !== null && seen > 1 && seen < 2.2 && floor < 0.15;
    if (!sees) fail++;
    if (part) console.log(`only the veil's ${part} was drawn: for saying where the time goes, not for the bars`);
    if (times > 1) console.log(`the veil was drawn ${times} times a frame and what it added divided by ${times}: for comparing, not for the bars`);
    console.log(`${fail ? 'FAIL' : 'pass'}  ${sees ? 'the controls hold' : 'the controls do not hold (a floor under 0.15 ms and 1.5 ms seen as 1 to 2.2 are wanted), so this judges nothing'}`);
  });
} finally { await server.close(); }
process.exit(fail ? 1 : 0);
