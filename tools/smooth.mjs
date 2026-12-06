// Judges smooth motion on scenes generated from a seed (docs/calling.md): no tick changes speed
// by more than 1.5 m/s, the view never turns faster than 360°/s, nothing sinks into the ground,
// F always sets you down, and calm mode stills the camera. Handoffs after a change of shape
// are excluded for exactly 90 ticks. The horse has no top speed and gathers, pulls up and
// eases in proportion to the speed it has, so its step is judged against that speed: 1.5 m/s,
// or 2% of it where that is more, with the rein tried at whatever speed each scene reaches.
// Running into something is the one thing meant to take speed at once: the tick of a blow it
// reports is excluded, and a control checks that a jolt with no blow behind it is still caught.
//   node tools/smooth.mjs [--root DIR] [--seed 977] [--only flight,horse,land,refuse,calm]
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const root = arg('--root', undefined);
const seed = Number(arg('--seed', '977'));
const only = new Set(arg('--only', 'flight,horse,land,refuse,calm').split(','));
const WORLDS = [5, 8, 13];

const LIB = `(() => {
  const F = __fernweh, D = F.debug, H = D.land;
  let r = ${seed} >>> 0;
  const rnd = () => ((r = (Math.imul(r ^ (r >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 4294967296);
  const refusals = [];
  const was = D.ui.toast.bind(D.ui);
  D.ui.toast = (text) => { if (/Come lower|deep water|Too steep|set down|Cannot/i.test(text)) refusals.push(text); return was(text); };
  let cam = null;
  const draw = D.renderer.render.bind(D.renderer);
  D.renderer.render = (view) => { cam = view.camera; return draw(view); };
  const deg = (a, b) => Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180 / Math.PI;
  // Somewhere with relief near the waking place, and a bearing that runs into higher ground.
  const spot = (uphill) => {
    const spawn = D.flight.state.pos;
    for (let tries = 0; tries < 60; tries++) {
      const x = spawn[0] + (rnd() - 0.5) * 7000, z = spawn[2] + (rnd() - 0.5) * 7000;
      F.teleport({ x, y: 900, z, yaw: 0, pitch: 0, speed: 40 });
      const h = Math.max(H.heightAt(x, z), 0);
      let best = 0, yaw = rnd() * 6.283;
      for (let k = 0; k < 12; k++) {
        const a = k * 0.5236, rise = Math.max(H.surfaceAt(x + Math.sin(a) * 70, z - Math.cos(a) * 70), 0) - h;
        if (rise > best) { best = rise; if (uphill) yaw = a; }
      }
      if (uphill && best < 25) continue;
      return { x, z, h, yaw };
    }
    return { x: spawn[0], z: spawn[2], h: 0, yaw: 0 };
  };
  window.smooth = {
    spot, rnd, refusals,
    // Run a scene tick by tick and report the worst of it.
    run(seconds, { handoffFrom = -1000, who = 'bird', jolt = -1 } = {}) {
      const body = () => D.traveller.body();
      const blows = () => D.traveller.walker.state.blows || 0;
      let pf = [...D.camera.forward], pv = body().speed, form = D.traveller.form, change = handoffFrom, hit = blows();
      const out = { dv: 0, snap: 0, turn: 0, under: 0, dvAt: null, turnAt: null, blows: 0 };
      // The simulation and its camera are enough here; drawing every tick would only be slow.
      const one = F.tick ? () => F.tick(1) : () => F.step(1);
      for (let i = 0; i < seconds * 120; i++) {
        // The control's jolt: speed taken from the horse with no blow told.
        if (i === jolt) { const w = D.traveller.walker.state; w.speed = Math.max(0, w.speed - Math.max(6, w.speed * 0.05)); }
        one();
        const b = body(), f = D.camera.forward;
        if (D.traveller.form !== form) { form = D.traveller.form; change = i; }
        const free = i - change >= 90;
        const struck = blows() !== hit;
        if (struck) { hit = blows(); out.blows++; }
        const dv = Math.abs(b.speed - pv), turn = deg(f, pf) * 120;
        // The step as a share of what is allowed: 1.5 m/s, and for the horse 2% of its speed.
        const snap = dv / (form === 'human' ? Math.max(1.5, 0.02 * Math.abs(pv)) : 1.5);
        if (free && !struck && dv > out.dv) { out.dv = dv; out.dvAt = [i, +b.x.toFixed(0), +b.z.toFixed(0), form]; }
        if (free && !struck && snap > out.snap) {
          out.snap = snap;
          const w = D.traveller.walker.state;
          out.why = 'tick ' + i + ' at ' + b.x.toFixed(0) + ', ' + b.z.toFixed(0) + ': ' + pv.toFixed(1) + ' to ' + b.speed.toFixed(1) + ' m/s, '
            + (w.swimming ? 'swimming' : w.onGround ? 'on the ground' : 'in the air') + ', slope ' + w.slope.toFixed(2) + ', busy ' + w.busy.toFixed(2) + ', wading ' + (w.wading || 0).toFixed(2);
        }
        if (free && turn > out.turn) { out.turn = turn; out.turnAt = [i, form]; }
        if (form === 'bird') out.under = Math.max(out.under, H.surfaceAt(b.x, b.z) - b.y);
        pf = [...f]; pv = b.speed;
      }
      return out;
    },
    flight(n) {
      const worst = { dv: 0, turn: 0, under: 0, bad: 0, n };
      for (let k = 0; k < n; k++) {
        const kind = k % 4;                // 0,1: into rising ground; 2: skimming; 3: diving
        const s = spot(kind < 2);
        F.input.releaseAll();
        const agl = kind === 3 ? 90 + rnd() * 80 : 3 + rnd() * (kind === 2 ? 8 : 25);
        F.teleport({ x: s.x, y: s.h + agl, z: s.z, yaw: s.yaw + (rnd() - 0.5) * 0.4, pitch: kind === 3 ? -0.8 : -0.1 * rnd(), speed: 45 + rnd() * 45 });
        F.input.hold(kind === 3 ? 'dive' : 'flap');
        if (kind === 3) F.input.hold('down');
        const o = this.run(4);
        worst.dv = Math.max(worst.dv, o.dv); worst.turn = Math.max(worst.turn, o.turn); worst.under = Math.max(worst.under, o.under);
        if (o.dv > 1.5 || o.turn > 360 || o.under > 0.1) worst.bad++;
      }
      F.input.releaseAll();
      return worst;
    },
    // The skim that first showed the bird sinking into a hill and popping out (world 42).
    known() {
      F.input.releaseAll();
      // Corrected: the first version started at 40 m, which is 54 m inside the hill there.
      F.teleport({ x: 3300, y: 900, z: 1500, yaw: 0.9, pitch: -0.12, speed: 70 });
      F.teleport({ x: 3300, y: Math.max(H.heightAt(3300, 1500), 0) + 8, z: 1500, yaw: 0.9, pitch: -0.12, speed: 70 });
      F.input.hold('flap');
      const o = this.run(6);
      F.input.releaseAll();
      return o;
    },
    rings(n) {
      const worst = { dv: 0, turn: 0, under: 0, bad: 0, n: 0 };
      for (const g of D.wonders.gates.slice(0, n)) {
        const p = g.pos, d = g.normal;
        F.input.releaseAll();
        F.teleport({ x: p[0] - d[0] * 70, y: p[1] - d[1] * 70, z: p[2] - d[2] * 70, yaw: Math.atan2(d[0], -d[2]), pitch: Math.asin(d[1]), speed: 45 });
        const o = this.run(2.5);
        worst.n++; worst.dv = Math.max(worst.dv, o.dv); worst.turn = Math.max(worst.turn, o.turn); worst.under = Math.max(worst.under, o.under);
        if (o.dv > 1.5 || o.turn > 360) worst.bad++;
      }
      return worst;
    },
    horse(n) {
      const worst = { dv: 0, snap: 0, turn: 0, bad: 0, n, blows: 0, top: 0, jolt: 0 };
      for (let k = 0; k < n; k++) {
        let s = spot(k % 2 === 0);
        for (let t = 0; t < 20 && s.h < 2; t++) s = spot(k % 2 === 0);
        F.input.releaseAll();
        F.walk({ x: s.x, z: s.z, heading: s.yaw, pitch: -0.05 });
        F.step(30);
        F.input.hold('up'); F.input.hold('dive');
        const o = this.run(k % 2 ? 7 : 16);
        worst.top = Math.max(worst.top, D.traveller.body().speed);
        if (k % 3 === 0) { F.input.tap('flap', 2); }
        // Then the rein, at whatever speed it has reached: pulled up hard, or let go.
        F.input.releaseAll();
        if (k % 4 < 2) F.input.hold('down');
        const r = this.run(1.2);
        for (const q of [o, r]) {
          if (q.snap > worst.snap) worst.why = q.why;
          worst.dv = Math.max(worst.dv, q.dv); worst.snap = Math.max(worst.snap, q.snap); worst.turn = Math.max(worst.turn, q.turn);
          worst.blows += q.blows;
        }
        if (Math.max(o.snap, r.snap) > 1 || Math.max(o.turn, r.turn) > 360) worst.bad++;
      }
      // The control: speed taken with no blow told must show as a snap.
      let s = spot(false);
      for (let t = 0; t < 20 && s.h < 2; t++) s = spot(false);
      F.input.releaseAll();
      F.walk({ x: s.x, z: s.z, heading: s.yaw, pitch: -0.05 });
      F.step(30);
      F.input.hold('up'); F.input.hold('dive');
      this.run(3);
      worst.jolt = this.run(0.2, { jolt: 5 }).snap;
      F.input.releaseAll();
      return worst;
    },
    land(n) {
      const worst = { dv: 0, turn: 0, bad: 0, n, down: 0 };
      for (let k = 0; k < n; k++) {
        const s = spot(false);
        F.input.releaseAll();
        F.teleport({ x: s.x, y: s.h + 15 + rnd() * 50, z: s.z, yaw: s.yaw, pitch: -0.15, speed: 30 + rnd() * 30 });
        F.input.tap('transform', 2);
        F.input.hold(rnd() < 0.5 ? 'up' : 'down');
        const o = this.run(7);
        if (D.traveller.form === 'human') worst.down++;
        worst.dv = Math.max(worst.dv, o.dv); worst.turn = Math.max(worst.turn, o.turn);
        if (o.dv > 1.5 || o.turn > 360) worst.bad++;
      }
      F.input.releaseAll();
      return worst;
    },
    // From anywhere, however high: ask to set down, and see whether you get there.
    refuse(n) {
      let down = 0, water = 0, refused = 0;
      function arrival() {
        const t = D.traveller, b = t.body();
        if (t.landing || t.swoop || t.caught || b.airborne) return null;
        if (b.form === 'human' && (t.walker.state.onGround || b.swimming)) {
          const ground = H.footingAt?.(b.x, b.z) ?? H.heightAt(b.x, b.z);
          if (Math.abs(b.y - ground) < 2) return 'land';
        }
        if (b.form === 'dolphin' && b.swimming && b.y <= 0 && b.y > H.heightAt(b.x, b.z)) return 'water';
        return null;
      }
      for (let k = 0; k < n; k++) {
        const s = spot(rnd() < 0.3);
        F.input.releaseAll();
        F.teleport({ x: s.x, y: s.h + 5 + rnd() * rnd() * 500, z: s.z, yaw: rnd() * 6.283, pitch: 0, speed: 30 + rnd() * 40 });
        const before = refusals.length;
        F.input.tap('transform', 2);
        let surface = null;
        for (let t = 0; t < 40 && !surface; t++) {
          (F.tick || F.step)(60);
          surface = arrival();
        }
        if (refusals.length > before) refused++;
        if (surface) down++;
        if (surface === 'water') water++;
      }
      return { n, down, water, refused };
    },
    // On the camera the renderer is given: shake (tick-to-tick jitter) and sudden zoom.
    shake() {
      let jitter = 0, zoom = 0;
      const scene = (setup, seconds, holds) => {
        F.input.releaseAll(); setup(); for (const a of holds) F.input.hold(a);
        let a = null, b = null, fov = null;
        for (let i = 0; i < seconds * 120; i++) {
          F.step(1);
          const f = [...cam.forward];
          if (a && b) {
            const m = [a[0] + f[0], a[1] + f[1], a[2] + f[2]], len = Math.hypot(...m) || 1;
            jitter = Math.max(jitter, deg(b, m.map((v) => v / len)));
          }
          if (fov !== null) zoom = Math.max(zoom, Math.abs(cam.fov - fov));
          fov = cam.fov; a = b; b = f;
        }
        F.input.releaseAll();
      };
      const g = D.wonders.gates[0], p = g.pos, d = g.normal;
      scene(() => F.teleport({ x: p[0] - d[0] * 70, y: p[1] - d[1] * 70, z: p[2] - d[2] * 70, yaw: Math.atan2(d[0], -d[2]), pitch: Math.asin(d[1]), speed: 45 }), 3, []);
      const s = spot(true);
      scene(() => F.teleport({ x: s.x, y: s.h + 12, z: s.z, yaw: s.yaw, pitch: -0.05, speed: 90 }), 4, ['flap']);
      scene(() => F.teleport({ x: 2080, y: 6, z: 2340, yaw: 3.4, pitch: -0.03, speed: 110 }), 3, ['flap']);
      // A hit that is sure to land: a steep dive into the sea. (Smooth flight now steers clear of the walls.)
      scene(() => F.teleport({ x: 2080, y: 90, z: 2340, yaw: 3.4, pitch: -0.9, speed: 70 }), 3, ['dive', 'down']);
      // And the lens a run on hooves bends: the most of it in three seconds, six seconds in.
      let lens = 0;
      F.input.releaseAll();
      let g2 = spot(false);
      for (let t = 0; t < 20 && g2.h < 2; t++) g2 = spot(false);
      F.walk({ x: g2.x, z: g2.z, heading: g2.yaw });
      F.step(30);
      F.input.hold('up'); F.input.hold('dive');
      F.step(720);
      for (let i = 0; i < 12; i++) {
        F.step(30);
        F.capture(1);
        lens = Math.max(lens, (D.renderer.bend && D.renderer.bend.warp) || 0, (D.renderer.bend && D.renderer.bend.ripple && D.renderer.bend.ripple[2]) || 0);
      }
      F.input.releaseAll();
      return { jitter, zoom, lens };
    },
  };
  return true;
})()`;

const server = await startServer({ quiet: true, root });
let failed = 0;
const say = (name, ok, detail) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name.padEnd(44)} ${detail}`); if (!ok) failed++; };
const open = async (world, extra, run) => withPage({ width: 320, height: 200 }, async (page) => {
  await page.send('Page.navigate', { url: `${server.url}index.html?seed=${world}&paused=1&quality=1${extra}` });
  await page.waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
  await page.evaluate("(__fernweh.setMode('fly'), true)");
  await page.evaluate(LIB);
  await run(page);
  const bad = page.logs.filter((l) => /^(exception|error)/.test(l));
  if (bad.length) { console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  ')); failed++; }
});
const fold = (list) => list.reduce((a, o) => {
  for (const k of Object.keys(o)) if (k !== 'why') a[k] = k === 'n' || k === 'bad' || k === 'down' || k === 'water' || k === 'refused' || k === 'blows' ? (a[k] || 0) + o[k] : k === 'jolt' ? Math.min(a[k] ?? 1e9, o[k]) : Math.max(a[k] || 0, o[k]);
  return a;
}, {});
const fmt = (w) => `speed step ${w.dv.toFixed(2)} m/s  turn ${w.turn.toFixed(0)}°/s${w.under !== undefined ? `  under ground ${w.under.toFixed(2)} m` : ''}  (${w.bad} of ${w.n} scenes break)`;

try {
  const got = { flight: [], rings: [], horse: [], land: [], refuse: [] };
  for (const world of WORLDS) {
    console.log(`... world ${world}`);
    await open(world, '', async ({ evaluate }) => {
      if (only.has('flight')) { got.flight.push(await evaluate('smooth.flight(24)')); got.rings.push(await evaluate('smooth.rings(4)')); }
      if (only.has('horse')) got.horse.push(await evaluate('smooth.horse(8)'));
      if (only.has('land')) got.land.push(await evaluate('smooth.land(10)'));
      if (only.has('refuse')) got.refuse.push(await evaluate('smooth.refuse(14)'));
    });
  }
  if (only.has('flight')) {
    let k;
    await open(42, '', async ({ evaluate }) => { k = await evaluate('smooth.known()'); });
    say('the known skim stays smooth and above ground', k.dv <= 1.5 && k.turn <= 360 && k.under <= 0.1, `speed step ${k.dv.toFixed(2)} m/s  turn ${k.turn.toFixed(0)}°/s  under ground ${k.under.toFixed(2)} m`);
  }
  if (got.flight.length) {
    const w = fold(got.flight), r = fold(got.rings);
    say('flight never snaps', w.dv <= 1.5 && w.turn <= 360 && w.under <= 0.1, fmt(w));
    say('rings surge without snapping', r.dv <= 1.5 && r.turn <= 360, fmt(r));
  }
  if (got.horse.length) {
    const w = fold(got.horse);
    say('the horse never snaps, but for a blow', w.snap <= 1 && w.turn <= 360, `${fmt(w)}  ${(w.snap * 100).toFixed(0)}% of the step its speed allows, top ${w.top.toFixed(0)} m/s, ${w.blows} blows`);
    console.log(`      worst: ${got.horse.reduce((a, o) => (o.snap > a.snap ? o : a)).why}`);
    say('control: a jolt with no blow is caught', w.jolt > 1, `${(w.jolt * 100).toFixed(0)}% of the allowed step`);
  }
  if (got.land.length) { const w = fold(got.land); say('landing never snaps after the handoff', w.dv <= 1.5 && w.turn <= 360, `${fmt(w)}  ${w.down} of ${w.n} down`); }
  if (got.refuse.length) {
    const w = fold(got.refuse);
    // Earlier rows advance the scene generator. The full default route includes both surfaces.
    const defaultRoute = seed === 977 && ['flight', 'horse', 'land'].every(row => only.has(row));
    const bothSurfaces = w.water > 0 && w.water < w.down;
    say('F sets you down from anywhere', w.refused === 0 && w.down === w.n && (!defaultRoute || bothSurfaces),
      `${w.down} of ${w.n} down (${w.down - w.water} on land, ${w.water} in water), ${w.refused} refused`);
  }
  if (only.has('calm')) {
    let loud, still;
    await open(WORLDS[0], '', async ({ evaluate }) => { loud = await evaluate('smooth.shake()'); });
    await open(WORLDS[0], '&calm=1', async ({ evaluate }) => { still = await evaluate('smooth.shake()'); });
    const f = (s) => `jitter ${s.jitter.toFixed(3)}°  zoom step ${s.zoom.toFixed(4)} rad  lens ${s.lens.toFixed(3)}`;
    say('calm mode stills the camera and the lens', still.jitter <= 0.05 && still.zoom <= 0.01 && still.lens === 0, f(still));
    say('control: without calm all three appear', loud.jitter > 0.05 && loud.zoom > 0.01 && loud.lens > 0.05, f(loud));
  }
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : 0;
