// What the game costs on a page shaped like a phone (docs/mobile.md): how long it takes to open, the
// picture it chooses, the graphics memory it asks for, the triangles it draws, what a frame costs by
// the pixel, what the script costs with the processor slowed, and how much it throws away.
//   node tools/mobile-cost.mjs [--shape phone|android|tablet|portrait|desktop] [--cpu 4] [--only boot,work,fill,script,garbage] [--root DIR] [--query a=b&c=d]
// This machine's GPU is many times a phone's, so the pixel costs are for comparing one build with
// another and one pass with another, not for reading as a phone's frame time.
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SHAPES = {
  phone: { width: 852, height: 393, scale: 3, mobile: true },        // an iPhone held sideways
  portrait: { width: 393, height: 852, scale: 3, mobile: true },
  android: { width: 915, height: 412, scale: 2.625, mobile: true },  // a Pixel held sideways
  tablet: { width: 1180, height: 820, scale: 2, mobile: true },
  desktop: { width: 2560, height: 1440, scale: 1, mobile: false },
};
const shape = SHAPES[arg('--shape', 'phone')];
const rate = Number(arg('--cpu', '4'));
const only = new Set(arg('--only', 'boot,work,fill,script,garbage').split(','));
const root = arg('--root', undefined);
const extra = arg('--query', '');
const flags = ['--enable-precise-memory-info'];

const SCENES = [
  ['low over meadow', { x: -2250, y: 52, z: 2340, yaw: -1.9 }, false],
  ['on foot in the meadow', { x: -2250, y: 52, z: 2340, yaw: -1.9 }, true],
  ['forest from 120 m', { x: -2255, y: 165, z: 2342, yaw: -1.9, pitch: -0.18 }, false],
  ['inside the cloud layer', { x: -2000, y: 2200, z: -1300, yaw: 0.6 }, false],
];
const go = (at, foot) => `(__fernweh.setMode('fly'), __fernweh.teleport(${JSON.stringify(at)}), ${foot ? '__fernweh.walk({}), ' : ''}__fernweh.bench(20), true)`;
const mid = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
const mp = (size) => (size[0] * size[1]) / 1e6;

const server = await startServer({ quiet: true, ...(root ? { root } : {}) });
const open = async (page, query, wait = 240000) => {
  await page.send('Page.navigate', { url: `${server.url}index.html?seed=7${query}${extra ? `&${extra}` : ''}` });
  await page.waitFor('window.__fernweh && window.__fernweh.ready', 'boot', wait);
};
try {
  if (only.has('boot')) {
    // As a visitor meets it: nothing forced, the processor slowed, the title up.
    await withPage({ ...shape, flags }, async (page) => {
      await page.send('Emulation.setCPUThrottlingRate', { rate });
      const t0 = Date.now();
      await open(page, '');
      const ms = Date.now() - t0;
      const r = JSON.parse(await page.evaluate(`JSON.stringify({ info: __fernweh.info(), tally: __fernweh.debug.renderer.gl.tally, dpr: devicePixelRatio, inner: [innerWidth, innerHeight] })`));
      // What is held, not what happens to be lying about: opening leaves a hundred megabytes to collect.
      await page.send('HeapProfiler.collectGarbage');
      const held = await page.send('Runtime.getHeapUsage');
      console.log(`opens in ${(ms / 1000).toFixed(1)} s with the processor at 1/${rate}`);
      console.log(`  page ${r.inner.join('×')} at ${r.dpr}×, picture ${r.info.size.join('×')} = ${mp(r.info.size).toFixed(2)} MP at quality ${r.info.quality}`);
      console.log(`  graphics memory ${(r.tally.bytes / 1048576).toFixed(0)} MB in ${r.tally.textures} textures and ${r.tally.buffers} depth buffers (vertex buffers not counted), ${r.tally.programs} programs; script holds ${(held.usedSize / 1048576).toFixed(0)} MB and ${((held.backingStorageSize || 0) / 1048576).toFixed(0)} MB of typed arrays`);
      const bad = page.logs.filter((l) => /^(exception|error)/.test(l));
      if (bad.length) console.log('  page reported: ' + [...new Set(bad)].slice(0, 5).join(' | '));
    });
  }

  if (only.has('work')) {
    await withPage({ ...shape, flags }, async (page) => {
      await open(page, '&paused=1&quality=0.5');
      console.log('\nwhat is drawn each frame: triangles (calls)');
      for (const [name, at, foot] of SCENES) {
        // The ground is planted a batch of tiles a frame as it comes into reach, so a count taken on
        // arrival is a count of how far that has got. Let it finish, then come back to the same view.
        await page.evaluate(go(at, foot));
        await page.evaluate('(__fernweh.bench(220), true)');
        await page.evaluate(go(at, foot));
        const r = await page.evaluate('__fernweh.profile(12)');
        const veg = await page.evaluate(`(async () => { const R = __fernweh.debug.renderer; R.skip.solid0 = true; const r = await __fernweh.profile(12); R.skip.solid0 = false; return r.triangles; })()`);
        const w = r.work, k = (n) => `${((w[n]?.[1] || 0) / 1e6).toFixed(2)}M (${w[n]?.[0] || 0})`;
        console.log(`  ${name.padEnd(24)} ${(r.triangles / 1e6).toFixed(2)}M (${r.calls})   ground ${k('ground')}  solids ${k('solids')}, plants ${((r.triangles - veg) / 1e6).toFixed(2)}M of it   shadows ${k('shadows')}`);
      }
    });
  }

  if (only.has('fill')) {
    // The same frames at the picture the page would choose at full quality, at a fifth of it and at four
    // times it. The slope is the cost of a million pixels; what is left at none is everything else.
    console.log('\nframe cost in ms, frames back to back (this GPU)');
    const table = {};
    for (const q of [0.45, 1, 2]) {
      await withPage({ ...shape, flags }, async (page) => {
        await open(page, `&paused=1&quality=${q}`);
        for (const [name, at, foot] of SCENES) {
          await page.evaluate(go(at, foot));
          const runs = [];
          for (let i = 0; i < 5; i++) runs.push(await page.evaluate('__fernweh.burst(30)'));
          const size = await page.evaluate('__fernweh.info().size');
          (table[name] ||= []).push([mp(size), mid(runs)]);
        }
      });
    }
    for (const [name, rows] of Object.entries(table)) {
      const [a, , c] = rows, slope = (c[1] - a[1]) / (c[0] - a[0]);
      console.log(`  ${name.padEnd(24)} ${rows.map(([m, t]) => `${t.toFixed(1)} at ${m.toFixed(2)} MP`).join('   ')}   =  ${slope.toFixed(2)} ms a million pixels + ${(a[1] - slope * a[0]).toFixed(1)}`);
    }
  }

  if (only.has('script') || only.has('garbage')) {
    await withPage({ ...shape, flags }, async (page) => {
      await page.send('Emulation.setCPUThrottlingRate', { rate });
      await open(page, '&paused=1&quality=0.5');
      if (only.has('script')) {
        console.log(`\nscript cost in ms with the processor at 1/${rate}: median / 95th`);
        for (const [name, at, foot] of SCENES) {
          await page.evaluate(go(at, foot));
          if (foot) await page.evaluate(`(__fernweh.input.hold('up'), true)`);
          await page.evaluate('__fernweh.profile(20)');
          const tick = await page.evaluate(`(() => { const t = performance.now(); __fernweh.tick(240); return (performance.now() - t) / 240; })()`);
          const r = await page.evaluate('__fernweh.profile(120)');
          const top = Object.entries(r.script).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ');
          console.log(`  ${name.padEnd(24)} one tick ${tick.toFixed(2)}   drawing ${r.draw.p50.toFixed(1)} / ${r.draw.p95.toFixed(1)}   (${top})   thrown away ${((r.garbage * r.seconds * 1024) / r.frames).toFixed(0)} KB a frame`);
          await page.evaluate(`(__fernweh.input.releaseAll(), true)`);
        }
      }
      if (only.has('garbage')) {
        // Who allocates: the sampling heap profiler over 240 frames of two ticks and a draw.
        for (const [name, at, foot] of [SCENES[0], SCENES[1]]) {
          await page.evaluate(go(at, foot));
          if (foot) await page.evaluate(`(__fernweh.input.hold('up'), true)`);
          await page.send('HeapProfiler.enable');
          await page.send('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
          await page.evaluate(`(() => { for (let i = 0; i < 240; i++) __fernweh.frame(); return true; })()`);
          const { profile } = await page.send('HeapProfiler.stopSampling');
          await page.evaluate(`(__fernweh.input.releaseAll(), true)`);
          const flat = new Map();
          let total = 0;
          const walk = (n) => {
            const f = n.callFrame, key = `${f.functionName || '(anonymous)'} ${f.url.split('/').slice(-2).join('/')}:${f.lineNumber + 1}`;
            flat.set(key, (flat.get(key) || 0) + n.selfSize);
            total += n.selfSize;
            n.children.forEach(walk);
          };
          walk(profile.head);
          console.log(`\nthrown away, ${name}: ${(total / 240 / 1024).toFixed(0)} KB a frame; the most by`);
          for (const [k, v] of [...flat].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(`  ${(v / 240 / 1024).toFixed(1).padStart(7)} KB  ${k}`);
        }
      }
    });
  }
} finally {
  await server.close();
}
