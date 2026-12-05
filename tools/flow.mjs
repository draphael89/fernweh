// Judges the tailwind (docs/calling.md): skill builds it, it makes the wings faster, and with it
// off there is nothing. Worlds 21, 22 and 23 are not used while building.
//   node tools/flow.mjs [--worlds 21,22,23] [--root DIR]
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const worlds = arg('--worlds', '21,22,23').split(',').map(Number);
const root = arg('--root', undefined);

const LIB = `(() => {
  const F = __fernweh, D = F.debug, H = D.land;
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const held = new Set();
  const hold = (a, on) => { if (on && !held.has(a)) { F.input.hold(a); held.add(a); } else if (!on && held.has(a)) { F.input.release(a); held.delete(a); } };
  const tick = (n) => (F.tick ? F.tick(n) : F.step(n));
  const surface = (x, z) => Math.max(H.heightAt(x, z), 0);
  // Skill: low over the ground and the water, bending toward land with shape to it.
  function skilled(b, state) {
    if (state.k++ % 20 === 0) {
      let best = null;
      for (const off of [0, -0.4, 0.4, -0.9, 0.9, -1.5, 1.5]) {
        const a = b.yaw + off;
        let rise = 0;
        for (const d of [40, 90, 150]) rise = Math.max(rise, surface(b.x + Math.sin(a) * d, b.z - Math.cos(a) * d) - b.y);
        const near = surface(b.x + Math.sin(a) * 120, b.z - Math.cos(a) * 120);
        const score = (rise > 25 ? -rise : 6 - Math.abs(off) * 3) + (near > 2 && near < b.y + 8 ? 5 : 0);
        if (!best || score > best.score) best = { a, score };
      }
      state.head = best.a;
    }
    const ahead = Math.max(surface(b.x, b.z), surface(b.x + Math.sin(b.yaw) * 45, b.z - Math.cos(b.yaw) * 45));
    return { head: state.head, alt: ahead + 7 };
  }
  const clumsy = (b, state) => ({ head: state.start, alt: surface(b.x, b.z) + 220 });
  window.flowJudge = {
    run(who, seconds) {
      const p = D.flight.state.pos;
      F.teleport({ x: p[0], y: surface(p[0], p[2]) + (who === 'skilled' ? 8 : 220), z: p[2], yaw: D.flight.state.yaw, pitch: 0, speed: 50 });
      const pilot = who === 'skilled' ? skilled : clumsy, state = { k: 0, start: D.flight.state.yaw, head: D.flight.state.yaw };
      let flow = 0, speed = 0, n = 0, peak = 0;
      for (let i = 0; i < seconds * 10; i++) {
        const b = D.traveller.body();
        const want = pilot(b, state);
        const e = wrap(want.head - b.yaw);
        hold('right', e > 0.07); hold('left', e < -0.07);
        const pitch = Math.max(-0.35, Math.min(0.4, (want.alt - b.y) / 60));
        hold('up', b.pitch < pitch - 0.04); hold('down', b.pitch > pitch + 0.04);
        hold('flap', b.speed < 70 || want.alt > b.y + 6);
        tick(12);
        flow += D.flow.value; speed += D.traveller.body().speed; peak = Math.max(peak, D.flow.value); n++;
      }
      for (const a of [...held]) hold(a, false);
      return { flow: flow / n, speed: speed / n, peak };
    },
    // A level sprint with the tailwind held at a given strength.
    sprint(value) {
      const was = D.flow.update;
      D.flow.update = () => {};
      D.flow.value = value;
      F.teleport({ x: 2080, y: 600, z: 2340, yaw: 3.4, pitch: 0, speed: 50 });
      F.input.releaseAll(); F.input.hold('flap');
      let top = 0;
      for (let i = 0; i < 70; i++) { tick(12); top = Math.max(top, D.traveller.body().speed); }
      F.input.releaseAll();
      D.flow.update = was;
      D.flow.value = 0;
      return top;
    },
  };
  return true;
})()`;

const server = await startServer({ quiet: true, root });
let failed = 0;
const say = (name, ok, detail) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name.padEnd(46)} ${detail}`); if (!ok) failed++; };
try {
  const rows = [];
  let sprint = null, off = null;
  for (const world of worlds) {
    await withPage({ width: 320, height: 200 }, async ({ send, evaluate, waitFor, logs }) => {
      await send('Page.navigate', { url: `${server.url}index.html?seed=${world}&paused=1&quality=1` });
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
      await evaluate("(__fernweh.setMode('fly'), true)");
      if (!(await evaluate('!!__fernweh.debug.flow'))) throw new Error('this build has no tailwind');
      await evaluate(LIB);
      const s = await evaluate("flowJudge.run('skilled', 60)"), c = await evaluate("flowJudge.run('clumsy', 60)");
      rows.push({ s, c });
      console.log(`      world ${world}: skilled flow ${s.flow.toFixed(2)} (peak ${s.peak.toFixed(2)}) at ${s.speed.toFixed(0)} m/s, clumsy ${c.flow.toFixed(2)} at ${c.speed.toFixed(0)} m/s`);
      if (!sprint) {
        sprint = { none: await evaluate('flowJudge.sprint(0)'), full: await evaluate('flowJudge.sprint(1)') };
        await evaluate('(__fernweh.debug.flow.enabled = false, true)');
        off = { s: await evaluate("flowJudge.run('skilled', 30)"), c: await evaluate("flowJudge.run('clumsy', 30)") };
      }
      const bad = logs.filter((l) => /^(exception|error)/.test(l));
      if (bad.length) { console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  ')); failed++; }
    });
  }
  const mean = (k) => rows.reduce((a, r) => a + r[k].flow, 0) / rows.length;
  say('skill builds twice the tailwind, and at least 0.3', mean('s') >= 0.3 && mean('s') > 2 * mean('c'), `skilled ${mean('s').toFixed(2)}, clumsy ${mean('c').toFixed(2)}`);
  const gain = sprint.full / sprint.none - 1;
  say('full tailwind raises a sprint 10 to 35%', gain >= 0.1 && gain <= 0.35, `${sprint.none.toFixed(0)} to ${sprint.full.toFixed(0)} m/s (${(gain * 100).toFixed(0)}%)`);
  say('control: with it off both pilots read zero', off.s.flow === 0 && off.c.flow === 0, `skilled ${off.s.flow.toFixed(2)}, clumsy ${off.c.flow.toFixed(2)}`);
} catch (e) {
  say('tailwind judge ran', false, e.message.split('\n')[0]);
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : 0;
