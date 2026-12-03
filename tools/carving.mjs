// The judge of the mark you can stand in (docs/overhaul.md): the trench is ground, its shadow
// moves with the sun, and riding it brings the eyes round to the notch across the water.
//   node tools/carving.mjs [--pictures DIR]
// Each claim is measured with its control. --pictures also saves frames for judging by eye.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const pictures = arg('--pictures', null);

const PAGE = `(async () => {
  const C = await import('/src/world/carving.js');
  const F = __fernweh, D = F.debug, W = D.traveller.walker;
  const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  const radial = (p) => { const d = Math.hypot(p[0] - C.CUT.x, p[1] - C.CUT.z); return [(p[0] - C.CUT.x) / d, (p[1] - C.CUT.z) / d]; };
  const along = (a, dir) => { const p = C.strokePoint(a), q = C.strokePoint(a + 0.04 * dir); return Math.atan2(q[0] - p[0], -(q[1] - p[1])); };
  const stand = (a, dir, pitch = -0.1) => {
    const p = C.strokePoint(a);
    F.input.releaseAll();
    F.walk({ x: p[0], z: p[1], heading: along(a, dir), pitch });
    F.step(60);
  };
  window.cut = {
    // How far the ground drops from the lips to the floor, at 24 places along it.
    drops(carved) {
      D.land.carved = carved;
      F.walk({ x: C.CUT.x, z: C.CUT.z, heading: 0 });
      F.step(10);
      const out = [];
      for (let i = 0; i < 24; i++) {
        const a = -2.6 + (i / 23) * 5.2, p = C.strokePoint(a), n = radial(p);
        const h = (s) => D.land.heightAt(p[0] + n[0] * s, p[1] + n[1] * s);
        out.push((h(3) + h(-3)) / 2 - h(0));
      }
      D.land.carved = true;
      return out;
    },
    // Put the rider in the cut, hold forward, touch nothing else.
    ride(a, dir, guide) {
      D.traveller.guide = guide;
      stand(a, dir);
      F.input.hold('up');
      let first = null, streak = 0, best = 0, inCut = 0, held = null;
      for (let t = 0.25; t <= 22; t += 0.25) {
        F.step(30);
        const off = Math.abs(turn(D.traveller.look.yaw, C.CUT.notch)) * 180 / Math.PI;
        if (first === null && off <= 15) first = t;
        streak = first !== null && off <= 20 ? streak + 0.25 : 0;
        if (streak > best) best = streak;
        if (D.land.cutAt(W.state.x, W.state.z) > 0.2) inCut += 0.25;
        if (best >= 4 && held === null) held = { t, x: W.state.x, z: W.state.z, off: +off.toFixed(1), depth: +D.land.cutAt(W.state.x, W.state.z).toFixed(2) };
      }
      F.input.releaseAll();
      D.traveller.guide = true;
      return { from: [a, dir], startOff: +(Math.abs(turn(along(a, dir), C.CUT.notch)) * 180 / Math.PI).toFixed(0), first, held: +best.toFixed(2), inCut: +inCut.toFixed(2), at: held };
    },
    // Brightness of the two walls, and of the floor at the foot of each, from one camera.
    walls(hour, plain) {
      D.renderer.cutPlain = plain;
      stand(0.74, -1, -0.2);
      F.setTime(hour);
      const url = F.capture(12);
      const cam = D.camera, M = D.renderer.steadyViewProj;
      const canvas = document.getElementById('world');
      const flat = document.createElement('canvas');
      flat.width = canvas.width; flat.height = canvas.height;
      const g = flat.getContext('2d');
      return new Promise((done) => {
        const img = new Image();
        img.onload = () => {
          g.drawImage(img, 0, 0);
          const lum = (x, z) => {
            const p = [x - cam.pos[0], D.land.heightAt(x, z) - cam.pos[1], z - cam.pos[2], 1];
            const c = [0, 1, 2, 3].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]);
            const sx = Math.round((c[0] / c[3] * 0.5 + 0.5) * flat.width), sy = Math.round((0.5 - c[1] / c[3] * 0.5) * flat.height);
            if (c[3] <= 0 || sx < 4 || sy < 4 || sx > flat.width - 5 || sy > flat.height - 5) return null;
            const d = g.getImageData(sx - 3, sy - 3, 7, 7).data;
            let s = 0;
            for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
            return s / (d.length / 4);
          };
          // Average along a few metres of each side; 'outer' is the wall away from the centre.
          const strip = (reach, side) => {
            let s = 0, n = 0;
            for (let a = 0.36; a <= 0.56; a += 0.012) {
              const p = C.strokePoint(a), r = radial(p), k = side * (reach - C.wander(a, side));
              const v = lum(p[0] + r[0] * k, p[1] + r[1] * k);
              if (v !== null) { s += v; n++; }
            }
            return { v: n ? s / n : null, n };
          };
          D.renderer.cutPlain = false;
          const h = C.CUT.half;
          done({ url, sun: D.clock.state().sun.map((v) => +v.toFixed(2)),
            wallOuter: strip(h - 0.2, 1), wallInner: strip(h - 0.2, -1), floorOuter: strip(h - 0.75, 1), floorInner: strip(h - 0.75, -1) });
        };
        img.src = url;
      });
    },
    // A frame from a camera placed by hand.
    look(hour, eye, forward, up) {
      F.walk({ x: C.CUT.x, z: C.CUT.z, heading: 0 });
      F.step(30);
      F.setTime(hour);
      const c = D.camera, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
      const f = unit(forward), r = unit(cross(f, up)), u = cross(r, f);
      F.step(1);
      Object.assign(c, { pos: eye, forward: f, right: r, up: u });
      c.sample = ((was) => () => ({ pos: eye, forward: f, right: r, up: u, fov: 1.0, mode: 'chase' }))(c.sample);
      return F.capture(30);
    },
    over(a, height) {
      const p = C.strokePoint(a);
      return [p[0], D.land.heightAt(p[0], p[1]) + height, p[1]];
    },
  };
  return true;
})()`;

const server = await startServer({ quiet: true });
let failed = 0;
const say = (name, ok, detail) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failed++; };
try {
  await withPage({ width: 1280, height: 720 }, async ({ send, evaluate, waitFor, logs }) => {
    const boot = async () => {
      await send('Page.navigate', { url: `${server.url}index.html?seed=42&paused=1&compass=0&quality=1` });
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
      await evaluate("(__fernweh.setMode('fly'), __fernweh.setTime(13), true)");
      await evaluate(PAGE);
    };
    await boot();

    const cutOn = await evaluate('cut.drops(true)'), cutOff = await evaluate('cut.drops(false)');
    const range = (v) => `${Math.min(...v).toFixed(3)} to ${Math.max(...v).toFixed(3)} m`;
    say('the cut is ground: drops at least 0.3 m at 24 places', cutOn.every((v) => v >= 0.3), range(cutOn));
    say('control: with the cut off it drops under 0.1 m', cutOff.every((v) => v < 0.1), range(cutOff));

    const STARTS = [[0.0, 1], [0.5, 1], [0.2, -1], [-0.2, -1]];
    for (const guide of [true, false]) {
      const runs = [];
      for (const [a, dir] of STARTS) runs.push(await evaluate(`cut.ride(${a}, ${dir}, ${guide})`));
      for (const r of runs) console.log(`      ${guide ? 'guided' : 'unguided'} from a=${r.from[0]} going ${r.from[1]}: starts ${r.startOff}° off, first within 15° at ${r.first ?? 'never'} s, held ${r.held} s, ${r.inCut} s in the cut${r.at ? `, held while ${r.at.depth} m down` : ''}`);
      const ok = (r) => r.first !== null && r.first <= 20 && r.held >= 4;
      if (guide) say('holding only forward, the eyes come round to the notch and stay 4 s', runs.every(ok), `${runs.filter(ok).length} of ${runs.length} starts`);
      else say('control: without the curve\'s guidance they do not', !runs.some(ok), `${runs.filter(ok).length} of ${runs.length} starts`);
    }

    const w = {};
    for (const plain of [false, true]) for (const hour of [10, 16]) {
      const r = await evaluate(`cut.walls(${hour}, ${plain})`);
      w[`${hour}${plain ? 'p' : ''}`] = r;
      if (pictures) { mkdirSync(pictures, { recursive: true }); writeFileSync(join(pictures, `walls-${hour}h${plain ? '-noshadow' : ''}.png`), Buffer.from(r.url.split(',')[1], 'base64')); }
    }
    const diff = (key, a, b) => w[key][a].v - w[key][b].v;
    for (const [k, r] of Object.entries(w)) console.log(`      ${k.padEnd(4)} sun ${r.sun.join(',')}  wall outer ${r.wallOuter.v?.toFixed(1)} inner ${r.wallInner.v?.toFixed(1)}  floor foot outer ${r.floorOuter.v?.toFixed(1)} inner ${r.floorInner.v?.toFixed(1)}  (${r.wallOuter.n},${r.wallInner.n} points)`);
    const m = diff('10', 'wallOuter', 'wallInner'), e = diff('16', 'wallOuter', 'wallInner');
    say('the shaded wall at 10:00 is the lit wall at 16:00', m * e < 0 && Math.min(Math.abs(m), Math.abs(e)) > 6, `outer minus inner ${m.toFixed(1)} then ${e.toFixed(1)}`);
    const swing = Math.abs(m - e), flat = Math.abs(diff('10p', 'wallOuter', 'wallInner') - diff('16p', 'wallOuter', 'wallInner'));
    say('control: with the shadow term off the swing between walls halves', flat <= swing / 2, `swing ${swing.toFixed(1)} with shadow, ${flat.toFixed(1)} without`);
    const fm = diff('10', 'floorOuter', 'floorInner') - diff('16', 'floorOuter', 'floorInner');
    const fp = diff('10p', 'floorOuter', 'floorInner') - diff('16p', 'floorOuter', 'floorInner');
    console.log(`      the floor at the foot of the walls swings ${fm.toFixed(1)} with the shadow, ${fp.toFixed(1)} without`);

    if (pictures) {
      const save = (name, url) => writeFileSync(join(pictures, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
      await boot();
      save('down-cut', await evaluate("cut.look(13, cut.over(0.55, 13), [0, -1, 0], [0, 0, -1])"));
      await boot();
      save('down-away', await evaluate("(() => { const p = cut.over(0.55, 13); return cut.look(13, [p[0] - 34, __fernweh.debug.land.heightAt(p[0] - 34, p[2] + 26) + 13, p[2] + 26], [0, -1, 0], [0, 0, -1]); })()"));
    }
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) { console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 8).join('\n  ')); failed++; }
  });
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : 0;
