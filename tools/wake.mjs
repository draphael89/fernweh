// Can the giant be woken by what the land tells, and only so? (docs/sleeper.md). A bot learns the
// way from the hill figures alone: it flies over each until it is understood, then does what
// `clues[].step` says. The control never reads them: it wanders the giant's country and now
// and then sets down and calls.
//   node tools/wake.mjs [--worlds 707,808,909] [--minutes 15] [--root DIR]
//   node tools/wake.mjs --old-save --before DIR      finds saved by the old build count as stars
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const worlds = arg('--worlds', '707,808,909').split(',').map(Number);
const minutes = Number(arg('--minutes', '15'));
const root = arg('--root', undefined);
let failed = 0;
const say = (ok, name, detail) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name.padEnd(52)} ${detail}`); if (!ok) failed++; };

const LIB = `((seed) => {
  const F = __fernweh, D = F.debug, H = D.land;
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const held = new Set();
  const hold = (a, on) => { if (on && !held.has(a)) { F.input.hold(a); held.add(a); } else if (!on && held.has(a)) { F.input.release(a); held.delete(a); } };
  const letGo = () => { for (const a of [...held]) hold(a, false); };
  const ground = (x, z) => Math.max(H.heightAt(x, z), 0);
  const body = () => D.traveller.body();
  const S = D.sleeper;
  const awake = () => ['rising', 'walking'].includes(S.state.phase);
  const log = [];
  let t = 0;
  const note = (what) => log.push((t / 120 / 60).toFixed(1) + ' ' + what);
  const tick = () => { (F.tick || F.step)(12); t += 12; };
  const toward = (b, x, z) => Math.atan2(x - b.x, -(z - b.z));

  function wing(x, z, alt) {
    const b = body();
    if (b.form !== 'bird') { hold('up', false); hold('dive', false); F.input.tap('transform', 2); tick(); tick(); return; }
    const e = wrap(toward(b, x, z) - b.yaw);
    hold('right', e > 0.07); hold('left', e < -0.07);
    const ahead = Math.max(ground(b.x, b.z), ground(b.x + Math.sin(b.yaw) * 90, b.z - Math.cos(b.yaw) * 90));
    const want = Math.max(-0.4, Math.min(0.45, (Math.max(alt, ahead + 35) - b.y) / 110));
    hold('up', b.pitch < want - 0.04); hold('down', b.pitch > want + 0.04);
    hold('flap', alt > b.y + 10 || b.speed < 45);
    tick();
  }

  // Set down as near as may be to (x, z), walk the rest, and stand.
  function setDown(x, z, within, seconds) {
    const end = t + 120 * seconds;
    while (t < end && body().form === 'bird') {
      const b = body(), d = Math.hypot(x - b.x, z - b.z);
      if (d < 130 && b.agl < 60) { letGo(); F.input.tap('transform', 2); for (let i = 0; i < 80 && body().form === 'bird'; i++) tick(); break; }
      if (d < 130 && b.agl >= 60) { wing(x, z, ground(x, z) + 30); continue; }
      wing(x, z, ground(x, z) + Math.min(140, 30 + d * 0.12));
    }
    letGo();
    while (t < end && body().form === 'human') {
      const b = body(), d = Math.hypot(x - b.x, z - b.z);
      if (d < within * 0.8) break;
      const e = wrap(toward(b, x, z) - D.traveller.look.yaw);
      hold('right', e > 0.1); hold('left', e < -0.1);
      hold('up', Math.abs(e) < 1.2);
      tick();
    }
    letGo();
    for (let i = 0; i < 20; i++) tick();
    return Math.hypot(x - body().x, z - body().z);
  }
  const callFor = (seconds) => { hold('sing', true); for (let i = 0; i < seconds * 10 && !awake(); i++) tick(); hold('sing', false); };

  window.waker = {
    log: () => log,
    t: () => t,
    place: () => S.place,
    clues: () => S.clues.map((c) => ({ id: c.id, x: c.x, z: c.z, understood: c.understood, step: c.step })),
    // Fly over a figure until it is understood.
    read(i) {
      const c = S.clues[i], end = t + 120 * 150;
      let a = 0;
      while (t < end && !c.understood) {
        const b = body(), d = Math.hypot(c.x - b.x, c.z - b.z);
        // Run in toward it, and if it slips past, go out and come again.
        if (a === 0 && d < 40) a = 1;
        if (a === 1 && d > 450) a = 0;
        const away = a === 1;
        wing(away ? b.x + (b.x - c.x) * 4 : c.x, away ? b.z + (b.z - c.z) * 4 : c.z, ground(c.x, c.z) + 160);
      }
      letGo();
      note('figure ' + c.id + (c.understood ? ' understood' : ' NOT understood'));
      return c.understood;
    },
    // Once round, the way and height the figure says.
    circle(step) {
      const [cx, cz] = step.centre, way = step.clockwise ? 1 : -1;
      const end = t + 120 * 200;
      let turned = 0, last = null, begun = false;
      while (t < end && turned < Math.PI * 2.3 && !awake()) {
        const b = body();
        const at = Math.atan2(b.x - cx, -(b.z - cz)), d = Math.hypot(b.x - cx, b.z - cz);
        if (Math.abs(d - step.radius) < step.radius * 0.35) begun = true;
        if (begun && last !== null) turned += wrap(at - last) * way;
        last = at;
        const lead = at + way * (begun ? 0.45 : 0.15);
        wing(cx + Math.sin(lead) * step.radius, cz - Math.cos(lead) * step.radius, step.ceiling - 70);
      }
      letGo();
      note('went round ' + (turned / Math.PI / 2).toFixed(1) + ' times; phase ' + S.state.phase);
    },
    call(step) {
      const off = setDown(step.at[0], step.at[1], step.within, 120);
      note('stood ' + off.toFixed(0) + ' m from the place (' + body().form + ')');
      callFor(12);
      note('called; phase ' + S.state.phase);
    },
    // The control: no reading. Wander round it, either way, high and low; set down and call.
    wander(minutes) {
      let r = seed * 2654435761 >>> 0;
      const rnd = () => ((r = (Math.imul(r ^ (r >>> 15), 2246822519) + 1) >>> 0) / 4294967296);
      const end = t + 120 * 60 * minutes;
      let calls = 0;
      while (t < end && !awake()) {
        const until = t + 120 * (35 + rnd() * 50);
        let x = 0, z = 0, alt = 0, next = 0;
        while (t < Math.min(until, end) && !awake()) {
          if (t >= next) {
            next = t + 120 * (6 + rnd() * 14);
            const a = rnd() * Math.PI * 2, d = 200 + rnd() * 1000;
            x = S.place.x + Math.sin(a) * d; z = S.place.z - Math.cos(a) * d; alt = ground(x, z) + 40 + rnd() * 420;
          }
          wing(x, z, alt);
        }
        const a = rnd() * Math.PI * 2, d = 100 + rnd() * 500;
        setDown(S.place.x + Math.sin(a) * d, S.place.z - Math.cos(a) * d, 40, 60);
        callFor(8); calls++;
      }
      note('wandered, called ' + calls + ' times; phase ' + S.state.phase);
      return calls;
    },
    awake,
    phase: () => S.state.phase,
  };
  return true;
})`;

async function game(server, world, run) {
  await withPage({ width: 640, height: 360 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=${world}&paused=1&quality=1&mode=fly` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    await evaluate("(__fernweh.setMode('fly'), (__fernweh.tick || __fernweh.step)(240), true)");
    await evaluate(`${LIB}(${world})`);
    await run(evaluate);
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) { console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  ')); failed++; }
  });
}

if (process.argv.includes('--old-save')) {
  const before = arg('--before', null);
  if (!before) throw new Error('--old-save needs --before DIR, a checkout of the build whose save is to be read');
  const PORT = 4593, pause = (ms) => new Promise((r) => setTimeout(r, ms));
  let server = await startServer({ quiet: true, root: before, port: PORT });
  try {
    await withPage({ width: 960, height: 540 }, async ({ send, evaluate }) => {
      const boot = async () => {
        await send('Page.navigate', { url: `${server.url}index.html?seed=42` });
        await pause(800);
        for (let i = 0; i < 600 && !(await evaluate('!!(window.__fernweh && window.__fernweh.ready)').catch(() => false)); i++) await pause(200);
        await evaluate("(window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' })), window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter' })), true)");
        await pause(1500);
      };
      await send('Network.enable');
      await send('Network.setCacheDisabled', { cacheDisabled: true });
      await boot();
      for (let i = 0; i < 3; i++) {
        await evaluate(`(() => { const w = __fernweh.debug.wonders.list[${i}]; __fernweh.teleport({ x: w.pos[0] + 60, y: w.pos[1] + 180, z: w.pos[2] + 60, yaw: -0.8, pitch: 0, speed: 40 }); return true; })()`);
        await pause(2500);
      }
      const old = await evaluate('Object.keys(__fernweh.debug.wonders.found || {}).length');
      await server.close();
      server = await startServer({ quiet: true, root, port: PORT });
      await boot();
      await pause(3000);
      const stars = await evaluate('__fernweh.debug.calls.stars().found');
      say(old >= 3 && stars >= old, 'finds saved by the old build count', `old build found ${old} wonders; stars now ${stars}`);
    });
  } finally {
    await server.close().catch(() => {});
  }
} else {
  const server = await startServer({ quiet: true, root });
  let learned = 0, lucky = 0;
  try {
    for (const world of worlds) {
      await game(server, world, async (ev) => {
        const n = (await ev('waker.clues()')).length;
        for (let i = 0; i < n; i++) await ev(`waker.read(${i})`);
        const clues = await ev('waker.clues()');
        const round = clues.find((c) => c.step?.verb === 'circle'), voice = clues.find((c) => c.step?.verb === 'call');
        for (let attempt = 0; attempt < 3 && round && voice && !(await ev('waker.awake()')); attempt++) {
          await ev(`waker.circle(${JSON.stringify(round.step)})`);
          await ev(`waker.call(${JSON.stringify(voice.step)})`);
        }
        const woke = await ev('waker.awake()');
        const at = (await ev('waker.t()')) / 120 / 60;
        if (woke && at <= minutes) learned++;
        console.log(`      world ${world}, reading: ${woke ? 'woke it at ' + at.toFixed(1) + ' min' : 'did not wake it'} (${(await ev('waker.log()')).join('; ')})`);
      });
      await game(server, world, async (ev) => {
        await ev(`waker.wander(${minutes})`);
        if (await ev('waker.awake()')) lucky++;
        console.log(`      world ${world}, control: ${(await ev('waker.log()')).join('; ')}`);
      });
    }
    say(learned === worlds.length, `a reader wakes it within ${minutes} min on every world`, `${learned} of ${worlds.length}`);
    say(lucky === 0, 'control: one who never reads does not', `${lucky} of ${worlds.length} woke it`);
  } finally {
    await server.close();
  }
}
process.exitCode = failed ? 1 : 0;
