// Does the world call you on (docs/calling.md)? A sight-led bot plays ten minutes, heading for
// whatever unfound place it can see; ranges come from tools/readable.mjs. Reports the share of
// time with something in view (and checks a sample of those moments on screen), the gaps
// between payoffs, whether following the thread light leads on, and with --control the same
// with the new places and signs switched off. The control reads with the ranges of a world
// without signs (ranges-unsigned.json, measured on 001a2e9: a standing stone with no light on
// it cannot be seen at all).
//   node tools/explore.mjs [--worlds 101,202,303] [--root DIR] [--ranges FILE] [--minutes 10] [--control] [--no-light]
import { readFileSync } from 'node:fs';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';
import { PIXELS, CHANNEL } from './readable-bars.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const worlds = arg('--worlds', '101,202,303').split(',').map(Number);
const root = arg('--root', undefined);
const minutes = Number(arg('--minutes', '10'));
const control = process.argv.includes('--control');
const ranges = JSON.parse(readFileSync(arg('--ranges', new URL(control ? './ranges-unsigned.json' : './ranges.json', import.meta.url).pathname), 'utf8'));

const LIB = `((seed, ranges) => {
  const F = __fernweh, D = F.debug, H = D.land;
  const tick = (n) => (F.tick ? F.tick(n) : F.step(n));
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  let r = seed * 2654435761 >>> 0;
  const rnd = () => ((r = (Math.imul(r ^ (r >>> 15), 2246822519) + 1) >>> 0) / 4294967296);
  const held = new Set();
  const hold = (a, on) => { if (on && !held.has(a)) { F.input.hold(a); held.add(a); } else if (!on && held.has(a)) { F.input.release(a); held.delete(a); } };
  const log = [];
  const visited = new Set();
  let t = 0;
  const note = (kind, text) => log.push([t / 120, kind, String(text || '').slice(0, 60)]);
  for (const [name, kind] of [['toast', 'toast'], ['witness', 'witness'], ['warn', 'warn'], ['discover', 'discover'], ['gate', 'ring'], ['wake', 'taken']]) {
    const was = D.ui[name] && D.ui[name].bind(D.ui);
    if (was) D.ui[name] = (a, b) => { note(kind, a?.title || a?.name || a?.text || (typeof a === 'string' ? a : b)); if (kind === 'taken') window.carried = true; return was(a, b); };
  }
  const was = D.ui.call && D.ui.call.bind(D.ui);
  D.ui.call = (name, data) => {
    if (name === 'visit' || name === 'constellation') note(name, data?.name || data?.figure);
    if (name === 'visit' && data?.id) visited.add(data.id);
    return was && was(name, data);
  };
  const surface = (x, z) => Math.max(H.heightAt(x, z), 0);
  const places = () => {
    if (D.calls && D.calls.places.length) return D.calls.places.filter((p) => !p.found);
    const out = D.wonders.list.filter((w) => !w.found).map((w) => ({ id: w.id, kind: w.kind, x: w.pos[0], y: w.pos[1] + (w.kind === 'arch' ? 90 : w.kind === 'tree' ? 170 : w.kind === 'spire' ? 110 : 0), z: w.pos[2] }));
    for (const s of D.mystery.sites.stones) if (!D.mystery.read.includes(s.id)) out.push({ id: s.id, kind: 'stone', x: s.x, y: surface(s.x, s.z) + 3, z: s.z });
    for (const f of D.mystery.sites.figures) if (!D.mystery.understood.some((u) => u.id === f.id)) out.push({ id: f.id, kind: 'figure', x: f.x, y: surface(f.x, f.z) + 1, z: f.z });
    return out;
  };
  const eyeYaw = (b) => (b.form === 'human' ? D.traveller.look.yaw : b.yaw);
  // In front, within the range its kind can be read from, and no land between.
  const inView = (b, o) => {
    const dx = o.x - b.x, dz = o.z - b.z, d = Math.hypot(dx, dz);
    if (d > (ranges[o.kind] || 0) || d < 1) return false;
    if (Math.abs(wrap(Math.atan2(dx, -dz) - eyeYaw(b))) > 0.75) return false;
    for (let k = 1; k < 16; k++) {
      const f = k / 16 * 0.93;
      if (surface(b.x + dx * f, b.z + dz * f) > b.y + 2 + (o.y - b.y - 2) * f + 2) return false;
    }
    return true;
  };
  const P = { head: D.flight.state.yaw, until: 0, ground: 0, goal: null, seen: [], avoid: new Map(), ticks: 0, seenTicks: 0, alt: 120 };
  const dist = (b, o) => Math.hypot(o.x - b.x, o.z - b.z);
  const steer = (b, head, alt) => {
    if (b.form === 'bird') {
      const e = wrap(head - b.yaw);
      hold('right', e > 0.08); hold('left', e < -0.08);
      const want = Math.max(-0.4, Math.min(0.4, (alt - b.y) / 130));
      hold('up', b.pitch < want - 0.05); hold('down', b.pitch > want + 0.05);
      hold('flap', alt > b.y + 15 || b.speed < 36);
      hold('dive', false);
    }
  };
  const act = (b, goal) => {
    if (b.form === 'bird') {
      if (goal) {
        steer(b, Math.atan2(goal.x - b.x, -(goal.z - b.z)), Math.max(goal.kind === 'stone' ? surface(goal.x, goal.z) + 40 : goal.kind === 'figure' ? surface(goal.x, goal.z) + 150 : goal.y, surface(b.x, b.z) + 50));
        if (goal.kind === 'stone' && dist(b, goal) < 110 && b.agl < 60) F.input.tap('transform', 2);
      } else {
        if (t > P.until) { P.until = t + 120 * (12 + rnd() * 16); P.head = wrap(b.yaw + (rnd() - 0.5) * 4.2); P.alt = surface(b.x, b.z) + 40 + rnd() * 220; }
        steer(b, P.head, P.alt);
      }
    } else if (b.form === 'human') {
      if (!P.ground) { P.ground = t + 120 * (25 + rnd() * 20); for (const a of ['flap', 'down']) hold(a, false); }
      const head = goal ? Math.atan2(goal.x - b.x, -(goal.z - b.z)) : P.head;
      const e = wrap(head - D.traveller.look.yaw);
      hold('right', e > 0.12); hold('left', e < -0.12);
      hold('up', true); hold('dive', true);
      if (goal && goal.kind === 'stone' && dist(b, goal) < 7) { hold('up', false); hold('dive', false); F.input.tap('rollRight', 2); }
      if (t > P.ground || (goal && goal.kind !== 'stone')) { hold('up', false); hold('dive', false); F.input.tap('transform', 2); P.ground = 0; }
    }
  };
  const step = () => {
    const b = D.traveller.body();
    t += 12; P.ticks++;
    if (window.carried) { window.carried = false; P.goal = null; P.looked = false; }
    if (t % 120 === 0 || !P.looked) { P.looked = true; P.seen = places().filter((o) => inView(b, o)).sort((a, c) => dist(b, a) - dist(b, c)); }
    if (P.seen.length) P.seenTicks++;
    if (P.goal && (t - P.goal.at > 120 * 60 || !places().some((o) => o.id === P.goal.o.id))) { P.avoid.set(P.goal.o.id, t); P.goal = null; }
    if (!P.goal) { const o = P.seen.find((x) => !(P.avoid.has(x.id) && t - P.avoid.get(x.id) < 120 * 240)); if (o) { P.goal = { o, at: t }; note('goal', o.kind + ' ' + Math.round(dist(b, o)) + ' m'); } }
    if (t % 600 === 0) note('where', b.form + ' agl ' + Math.round(b.agl) + (P.goal ? ' -> ' + P.goal.o.kind + ' ' + Math.round(dist(b, P.goal.o)) + ' m' : ' wandering') + ' seen ' + P.seen.length);
    act(b, P.goal && P.goal.o);
    tick(12);
  };
  window.explorer = {
    run(n) { for (let i = 0; i < n; i++) step(); return t; },
    sample() { const b = D.traveller.body(); return P.seen.length ? P.seen[0] : null; },
    report() { return { log, inView: P.seenTicks / Math.max(1, P.ticks) }; },
    // The thread: reach a place, then do nothing but follow the light that leaves it.
    follow(tries, useLight) {
      let reached = 0, done = 0;
      const seek = () => places().sort((a, c) => dist(D.traveller.body(), a) - dist(D.traveller.body(), c))[0];
      for (let k = 0; k < tries; k++) {
        let target = seek();
        const before = visited.size;
        for (let i = 0; i < 1200 && visited.size === before; i++) { t += 12; act(D.traveller.body(), target); tick(12); if (i % 200 === 199) target = seek(); }
        const light = D.calls.light;
        if (!light) continue;
        done++;
        const to = light.to, straight = D.traveller.body().yaw;
        for (let i = 0; i < 900 && !visited.has(to); i++) {
          t += 12;
          const b = D.traveller.body(), l = useLight ? D.calls.light : null;
          if (l) act(b, { x: l.x, y: l.y, z: l.z, kind: 'light' });
          else if (useLight) { const p = D.calls.places.find((x) => x.id === to); act(b, p && dist(b, p) < 600 ? p : null); }
          else act(b, null);
          tick(12);
        }
        if (visited.has(to)) reached++;
      }
      return { reached, done };
    },
    // Whether what it says it sees really shows: draw with and without it.
    async shows(o) {
      const draw = () => { D.renderer.frameCount = 0; D.renderer.shadows.frame = 0; D.renderer.resetHistory(); return F.capture(24); };
      const pixels = (url) => new Promise((done) => { const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); done({ w: img.width, h: img.height, d: g.getImageData(0, 0, img.width, img.height).data }); }; img.src = url; });
      const R = D.renderer;
      const hide = (on) => {
        if (D.signs) D.signs.without = on ? o.id : null;
        R.skip.solid1 = on && ['arch', 'tree', 'isles', 'spire'].includes(o.kind);
        R.skip.solid5 = on && o.kind === 'stone';
        window.hidMarks = on && o.kind === 'figure';
      };
      if (!window.marksHooked) {
        window.marksHooked = true;
        const marks = D.mystery.marks.bind(D.mystery);
        D.mystery.marks = (x, z) => (window.hidMarks ? { at: new Float32Array(16), size: new Float32Array(16) } : marks(x, z));
      }
      const cam = D.camera.sample(1);
      const rel = [o.x - cam.pos[0], o.y - cam.pos[1], o.z - cam.pos[2]];
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const fz = dot(rel, cam.forward);
      if (fz <= 0) return null;
      draw();
      const a = await pixels(draw());
      hide(true);
      const b = await pixels(draw());
      hide(false);
      const k = (a.h / 2) / Math.tan(cam.fov / 2);
      const sx = a.w / 2 + dot(rel, cam.right) / fz * k, sy = a.h / 2 - dot(rel, cam.up) / fz * k;
      let c = 0;
      for (let y = Math.max(0, sy - 220 | 0); y < Math.min(a.h, sy + 80); y++) {
        for (let x = Math.max(0, sx - 110 | 0); x < Math.min(a.w, sx + 110); x++) {
          const i = (y * a.w + x) * 4;
          if (Math.abs(a.d[i] - b.d[i]) >= ${CHANNEL} || Math.abs(a.d[i + 1] - b.d[i + 1]) >= ${CHANNEL} || Math.abs(a.d[i + 2] - b.d[i + 2]) >= ${CHANNEL}) c++;
        }
      }
      return c;
    },
  };
  return true;
})`;

const SKY = /Stars are falling|birds have stopped|looking the same way/;
const server = await startServer({ quiet: true, root });
let failed = 0;
const say = (name, ok, detail) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name.padEnd(48)} ${detail}`); if (!ok) failed++; };
const deadline = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what} took over ${ms / 1000} s`)), ms).unref())]);
const open = async (world, off, run) => withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
  await send('Page.navigate', { url: `${server.url}index.html?seed=${world}&paused=1&quality=1&mode=fly` });
  await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
  await evaluate("(__fernweh.setMode('fly'), true)");
  if (off) await evaluate('(() => { const D = __fernweh.debug; if (D.calls) D.calls.enabled = false; if (D.signs) D.signs.visible = false; return true; })()');
  const ev = (x) => deadline(evaluate(x), 240000, 'a step');
  await ev(`(${LIB})(${world}, ${JSON.stringify(ranges)})`);
  await run(ev);
  const bad = logs.filter((l) => /^(exception|error)/.test(l));
  if (bad.length) { console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  ')); failed++; }
});

try {
  console.log('ranges (m):', JSON.stringify(ranges));
  const rows = [];
  let shown = 0, sampled = 0, thread = { reached: 0, done: 0 }, straight = { reached: 0, done: 0 };
  for (const world of worlds) {
    await open(world, control, async (ev) => {
      let t = 0;
      while (t < 120 * 60 * minutes) {
        t = await ev('explorer.run(450)');          // 45 s of play
        const o = await ev('explorer.sample()');
        if (o) { const c = await ev(`explorer.shows(${JSON.stringify(o)})`); if (c !== null) { sampled++; if (c >= PIXELS) shown++; } }
      }
      const R = await ev('explorer.report()');
      const pay = R.log.filter(([, k, x]) => ['witness', 'discover', 'ring', 'warn', 'taken', 'visit', 'constellation'].includes(k) || (k === 'toast' && SKY.test(x)));
      const times = [];
      for (const [at] of pay) if (!times.length || at - times[times.length - 1] > 6) times.push(at);
      const gaps = [];
      let last = 0;
      for (const at of [...times, minutes * 60]) { gaps.push(at - last); last = at; }
      gaps.sort((a, b) => a - b);
      const row = { n: times.length, med: gaps[gaps.length >> 1], long: gaps[gaps.length - 1], inView: R.inView, taken: R.log.filter((l) => l[1] === 'taken').length, visits: R.log.filter((l) => l[1] === 'visit').length };
      rows.push(row);
      if (process.argv.includes('--why')) {
        let from = 0, to = 0, prev = 0;
        for (const at of [...times, minutes * 60]) { if (at - prev > to - from) { from = prev; to = at; } prev = at; }
        console.log(`      longest wait ${from.toFixed(0)}–${to.toFixed(0)} s:`);
        for (const [at, k, x] of R.log) if (at >= from - 1 && at <= to + 1) console.log(`        ${at.toFixed(0).padStart(4)} ${k} ${x}`);
      }
      console.log(`      world ${world}: ${row.n} payoffs, median gap ${row.med.toFixed(0)} s, longest ${row.long.toFixed(0)} s, in view ${(row.inView * 100).toFixed(0)}%, ${row.visits} first visits, taken ${row.taken}`);
    });
    if (!control && !process.argv.includes('--no-light') && thread.done < 4) {
      await open(world, false, async (ev) => {
        if (!(await ev('!!(__fernweh.debug.calls && __fernweh.debug.calls.places.length)'))) return;
        const a = await ev(`explorer.follow(${Math.min(2, 4 - thread.done)}, true)`);
        thread = { reached: thread.reached + a.reached, done: thread.done + a.done };
      });
      await open(world, false, async (ev) => {
        if (!(await ev('!!(__fernweh.debug.calls && __fernweh.debug.calls.places.length)'))) return;
        const b = await ev('explorer.follow(2, false)');
        straight = { reached: straight.reached + b.reached, done: straight.done + b.done };
      });
    }
  }
  const mean = (k) => rows.reduce((a, r) => a + r[k], 0) / rows.length;
  const worstMed = Math.max(...rows.map((r) => r.med)), worstLong = Math.max(...rows.map((r) => r.long));
  const inView = mean('inView');
  if (control) say('control: signs and new places off, under 50%', inView < 0.5, `in view ${(inView * 100).toFixed(0)}% (median gap ${mean('med').toFixed(0)} s, longest ${worstLong.toFixed(0)} s)`);
  else {
    say('something unfound in view at least 80%', inView >= 0.8, `${(inView * 100).toFixed(0)}% (worlds ${rows.map((r) => (r.inView * 100).toFixed(0)).join(', ')})`);
    say('and it shows on screen (80% of samples)', sampled > 0 && shown / sampled >= 0.8, `${shown} of ${sampled} samples changed ${PIXELS}+ pixels`);
    say('median gap between payoffs at most 20 s', worstMed <= 20, `worst world ${worstMed.toFixed(0)} s, mean ${mean('med').toFixed(0)} s`);
    say('longest gap at most 60 s', worstLong <= 60, `worst world ${worstLong.toFixed(0)} s`);
    if (thread.done) say('following the light leads on (3 of 4)', thread.reached >= 3, `${thread.reached} of ${thread.done}`);
    if (straight.done) say('control: ignoring the light does not', straight.reached < straight.done * 0.75, `${straight.reached} of ${straight.done}`);
  }
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : 0;
