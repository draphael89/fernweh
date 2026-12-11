// Without ?hunt the game must be today's game, frame for frame: one scripted trip by air and
// land, by day and night, with a visit by the eye, played in two trees and compared.
//   node tools/hunt-parity.mjs --base DIR [--query "hunt=a"]   (a query makes the second differ: the control)
//   node tools/hunt-parity.mjs --base DIR --both "hunt=a"      (the same query on both sides: is the hunt unchanged)
//   node tools/hunt-parity.mjs --base DIR --sim                (the world's picture was meant to change: compare what the game
//                                                               does and leave out the picture and the counts of what was drawn)
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const here = resolve(join(dirname(fileURLToPath(import.meta.url)), '..'));
const base = resolve(arg('--base', ''));
const query = arg('--query', '');
const both = arg('--both', '');
const sim = process.argv.includes('--sim');
const LEGS = [
  ['wake over the bay', "(F.setMode('fly'), F.step(60))"],
  ['beat and turn', "(F.input.hold('flap'), F.step(240), F.input.hold('right'), F.step(90), F.input.releaseAll())"],
  ['dive', "(F.input.hold('dive'), F.step(120), F.input.releaseAll(), F.step(60))"],
  ['skim the serpent bay', "(F.teleport({ x: 2670, y: 6, z: 700, yaw: 0, pitch: 0, speed: 60 }), F.step(240))"],
  ['shore, set down', "(F.teleport({ x: 3560, y: 60, z: 1500, yaw: 1.57, pitch: -0.1, speed: 43 }), F.input.tap('transform'), F.input.hold('up'), F.step(700), F.input.releaseAll())"],
  ['gallop among the herds', "(F.walk({ x: -1480, z: 6330, heading: 3.4 }), F.input.hold('up'), F.input.hold('dive'), F.step(900), F.input.releaseAll())"],
  ['creep, call, leap', "(F.input.hold('crouch'), F.input.hold('up'), F.step(240), F.input.releaseAll(), F.input.hold('sing'), F.step(240), F.input.releaseAll(), F.input.tap('flap'), F.step(120))"],
  ['every key not bound today', "(['KeyG','KeyK','KeyL','KeyO','KeyU','KeyX','KeyY','KeyZ','KeyB','Digit1'].forEach((c) => { dispatchEvent(new KeyboardEvent('keydown', { code: c })); dispatchEvent(new KeyboardEvent('keyup', { code: c })); }), F.step(60))"],
  ['left and middle mouse on hooves', "([0, 1].forEach((b) => { const c = document.getElementById('world'); c.dispatchEvent(new MouseEvent('mousedown', { button: b, bubbles: true })); F.step(4); dispatchEvent(new MouseEvent('mouseup', { button: b })); }), F.step(60))"],
  ['night among wolves', "(F.setTime(23), F.step(1200))"],
  ['the eye', "(F.setTime(18.6), F.visit('turning'), F.step(120 * 34))"],
  ['take wing', "(F.input.tap('transform'), F.step(300))"],
];
async function trip(root, extra) {
  const server = await startServer({ quiet: true, root });
  try {
    return await withPage({ width: 640, height: 360 }, async ({ send, evaluate, waitFor, logs }) => {
      await send('Page.navigate', { url: `${server.url}index.html?seed=42&paused=1&quality=1${extra ? `&${extra}` : ''}` });
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
      const out = [];
      for (const [name, leg] of LEGS) {
        await evaluate(`(() => { const F = __fernweh; ${leg}; return true; })()`);
        const state = await evaluate(`(() => { const D = __fernweh.debug, L = D.living.life;
          const info = __fernweh.info();
          if (${sim}) for (const drawn of ['nodes', 'trees', 'grass']) delete info[drawn];
          return JSON.stringify([info, D.traveller.body(), L.time, L.nextEvent, L.nextId, L.creatures.map((c) => [c.id, c.sp, c.x, c.y, c.z, c.heading, c.hunger, c.state]), D.mystery.phase, D.mystery.attention, D.flow.value]); })()`);
        const frame = await evaluate('__fernweh.capture(4)');
        const h = (s) => createHash('sha1').update(s).digest('hex').slice(0, 10);
        out.push({ name, state: h(state), frame: h(frame) });
      }
      const bad = logs.filter((l) => /^(exception|error)/.test(l));
      if (bad.length) out.push({ name: 'page errors', state: bad[0], frame: '' });
      return out;
    });
  } finally { await server.close(); }
}
const a = await trip(base, both), b = await trip(here, [both, query].filter(Boolean).join('&'));
let same = 0;
a.forEach((x, i) => {
  const y = b[i] || {}, ok = x.state === y.state && (sim || x.frame === y.frame);
  if (ok) same++;
  console.log(`${ok ? 'same  ' : 'DIFFER'}  ${x.name.padEnd(34)} state ${x.state} ${y.state}  frame ${x.frame} ${y.frame}`);
});
console.log(`${same}/${a.length} legs identical${sim ? ' in what the game does (pictures and draw counts left out)' : ''}${both ? ` (both with ${both})` : ''}${query ? ` (control, with ${query}: must differ)` : ''}`);
process.exitCode = (same === a.length) === !query ? 0 : 1;
