// When does a long game stop being new, and does the collection pay? (docs/sleeper.md). The
// exploring bot of explore.mjs plays 30 minutes: when each constellation fills, how long its
// creature stays, and how many kinds of thing are new in each five minutes. "New" counts the
// first of a kind of place, story or notice, not every place.
//   node tools/novelty.mjs [--worlds 707,808,909] [--minutes 30] [--root DIR]
import { readFileSync } from 'node:fs';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const worlds = arg('--worlds', '707,808,909').split(',').map(Number);
const root = arg('--root', undefined);
const minutes = Number(arg('--minutes', '30'));
const ranges = JSON.parse(readFileSync(arg('--ranges', new URL('./ranges.json', import.meta.url).pathname), 'utf8'));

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
    if (name === 'visit' || name === 'constellation') note(name, name === 'visit' ? data?.kind : data?.figure);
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
    const c = !!(D.calls && D.calls.stars().creature);
    if (c !== !!P.creature) note(c ? 'creature-in' : 'creature-out', '');
    P.creature = c;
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
  };
  return true;
})`;

const server = await startServer({ quiet: true, root });
const deadline = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what} took over ${ms / 1000} s`)), ms).unref())]);
const open = async (world, run) => withPage({ width: 640, height: 360 }, async ({ send, evaluate, waitFor, logs }) => {
  await send('Page.navigate', { url: `${server.url}index.html?seed=${world}&paused=1&quality=1&mode=fly` });
  await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
  await evaluate("(__fernweh.setMode('fly'), true)");
  const ev = (x) => deadline(evaluate(x), 600000, 'a step');
  await ev(`(${LIB})(${world}, ${JSON.stringify(ranges)})`);
  await run(ev);
  const bad = logs.filter((l) => /^(exception|error)/.test(l));
  if (bad.length) { console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  ')); process.exitCode = 1; }
});

const thirds = [];
try {
  for (const world of worlds) {
    await open(world, async (ev) => {
      let t = 0;
      while (t < 120 * 60 * minutes) t = await ev('explorer.run(450)');
      const R = await ev('explorer.report()');
      const seen = new Map();
      for (const [at, kind, text] of R.log) {
        if (['goal', 'where', 'creature-out'].includes(kind)) continue;
        const label = ['ring', 'taken', 'wake', 'warn', 'creature-in'].includes(kind) ? kind : kind + ': ' + String(text).replace(/[0-9]+/g, '#');
        if (!seen.has(label)) seen.set(label, at);
      }
      const per = Array.from({ length: Math.ceil(minutes / 5) }, (_, i) => [...seen.values()].filter((at) => at >= i * 300 && at < (i + 1) * 300).length);
      const full = R.log.filter((l) => l[1] === 'constellation').map((l) => l[0] / 60);
      const stays = [];
      let since = null;
      for (const [at, kind] of R.log) {
        if (kind === 'creature-in') since = at;
        if (kind === 'creature-out' && since !== null) { stays.push(at - since); since = null; }
      }
      thirds.push(full[2] ?? Infinity);
      console.log(`world ${world}: ${R.log.filter((l) => l[1] === 'visit').length} first visits; constellations full at ${full.map((m) => m.toFixed(1)).join(', ') || 'none'} min; creatures stayed ${stays.map((s) => s.toFixed(0) + ' s').join(', ') || 'none'}; new per 5 min ${per.join(', ')}`);
    });
  }
  const soonest = Math.min(...thirds);
  const ok = soonest >= 15;
  console.log(`${ok ? 'pass' : 'FAIL'}  third constellation no sooner than minute 15        soonest ${Number.isFinite(soonest) ? soonest.toFixed(1) + ' min' : 'not reached'}`);
  if (!ok) process.exitCode = 1;
} finally {
  await server.close();
}
