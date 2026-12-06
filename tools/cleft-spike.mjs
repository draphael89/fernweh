// The spike for edits to the land (src/world/edits.js): one cleft through a ridge on seed 42.
//   node tools/cleft-spike.mjs find [--pick N]      ridges fit to cut, far from anything placed
//   node tools/cleft-spike.mjs shots --out DIR [--time 11]   the ridge before and after, near and far, at two widths
//   node tools/cleft-spike.mjs judge                is anything stale after the refresh? (and the control: before it)
//   node tools/cleft-spike.mjs probe                what collision makes of the slot from 300 m out
//   node tools/cleft-spike.mjs time [--out DIR]     what the refresh costs, whole and in slices, beside plain frames
// The game is booted with ?edits, the only way the edited shader is ever compiled. The page's
// side of all this is tools/cleft-spike-page.js.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const stage = process.argv[2] || 'find';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const out = arg('--out', 'out/cleft-spike');

const SHOTS = [
  { name: 'near-50m', at: { out: 50, up: 565 } },
  { name: 'out-500m', at: { out: 500, up: 650 } },
  { name: 'above', at: { out: 700, up: 1500 } },
  { name: 'out-1.2km', at: { out: 1200, up: 700 } },
  { name: 'out-3km', at: { out: 3000, up: 750 } },
  { name: 'out-5km', at: { out: 5000, up: 800 } },
  { name: 'off-axis-5km', at: { out: 5000, off: 30, up: 800 } },
  { name: 'out-20km', at: { out: 20000, up: 1000 } },
  { name: 'out-40km', at: { out: 40000, up: 1400 } },
  { name: 'inside', at: { out: 120, inside: true, up: 545 }, cutOnly: true },
];
// Which of the drawn land's levels a thing this far off is drawn from (src/render/ground.js: a
// node is split while it is nearer than 144 m times two to its level; levels past 6 read the 128 m texels).
const drawnLevel = (dist) => Math.min(Math.max(Math.ceil(Math.log2(dist / 288)), 0), 6);

const stats = (list) => {
  const s = [...list].sort((a, b) => a - b), at = (q) => s[Math.min(s.length - 1, Math.floor(s.length * q))];
  return { n: s.length, median: +at(0.5).toFixed(2), p95: +at(0.95).toFixed(2), max: +s[s.length - 1].toFixed(2) };
};

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 1600, height: 900 }, async ({ evaluate, waitFor, send, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=42&paused=1&quality=1&edits=1` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    await evaluate(`import(location.origin + '/tools/cleft-spike-page.js').then(() => true)`);
    console.log('edited generator compiled in', (await evaluate('__spike.edits.compileMs')).toFixed(0), 'ms');

    if (stage === 'find') {
      const found = await evaluate('__spike.find()');
      for (const r of found) console.log(JSON.stringify(r));
      const r = found[Number(arg('--pick', 0))];
      if (r) {
        console.log('profile across', JSON.stringify(r));
        const prof = await evaluate(`__spike.profile(${r.x}, ${r.z}, ${JSON.stringify(r.across)}, 900, 50)`);
        console.log(prof.map(([s, h]) => `${s}:${Math.round(h)}`).join('  '));
      }
    }

    if (stage === 'shots') {
      mkdirSync(out, { recursive: true });
      if (arg('--time', null)) await evaluate(`__fernweh.setTime(${Number(arg('--time'))}), true`);
      console.log('the ridge along the cut (distance: ground, floor):');
      console.log((await evaluate(`__spike.profile(__spike.RIDGE.x, __spike.RIDGE.z, __spike.RIDGE.across, 480, 40).map(([s, h]) => s + ': ' + Math.round(h) + ', ' + Math.round(520 + s / 21))`)).join('   '));
      const record = [];
      for (const [label, width] of [['before', 0], ['cut-40m', 40], ['cut-120m', 120]]) {
        const cut = await evaluate(`JSON.stringify(__spike.cutNow(${width ? `[__spike.cleft(${width})]` : '[]'}))`);
        console.log(label, cut);
        for (const s of SHOTS) {
          if (s.cutOnly && !width) continue;
          const v = await evaluate(`(() => { const v = __spike.vantage(${JSON.stringify(s.at)}); __fernweh.teleport(v); return v; })()`);
          const url = await evaluate('__fernweh.capture(24)');
          writeFileSync(join(out, `${s.name}--${label}.png`), Buffer.from(url.split(',')[1], 'base64'));
          if (!width || s.cutOnly) record.push({ shot: s.name, metres: v.dist, height: Math.round(v.y), level: drawnLevel(v.dist), texel: 2 * 2 ** drawnLevel(v.dist) });
        }
      }
      writeFileSync(join(out, 'shots.json'), JSON.stringify(record, null, 2));
      console.table(record);
    }

    // On hooves on the floor of the cut: beside a wall looking along it, and facing a wall square on.
    if (stage === 'foot') {
      mkdirSync(out, { recursive: true });
      for (const width of [40, 120]) {
        await evaluate(`__spike.cutNow([__spike.cleft(${width})]), true`);
        for (const [name, s, d, turn] of [['along', 60, width / 2 - 6, Math.PI], ['wall', 0, 0, Math.PI / 2], ['mouth', 250, 0, Math.PI]]) {
          const stood = await evaluate(`(() => { const [x, z] = __spike.along(${s}, ${d}); const a = __spike.RIDGE.across;
            __fernweh.walk({ x, z, heading: Math.atan2(a[0], -a[1]) + ${turn} }); __fernweh.step(240);
            const b = __fernweh.debug.traveller.body(); return [Math.round(b.x), +b.y.toFixed(1), Math.round(b.z), +__spike.heights([[b.x, b.z]])[0].toFixed(1)]; })()`);
          const url = await evaluate('__fernweh.capture(24)');
          writeFileSync(join(out, `foot-${name}--cut-${width}m.png`), Buffer.from(url.split(',')[1], 'base64'));
          console.log(`${width} m cleft, on foot, ${name}: stood at x ${stood[0]} y ${stood[1]} z ${stood[2]}, the ground there ${stood[3]} m`);
        }
      }
    }

    // The same cut laid along the grid (east to west) instead of across it at 45 degrees: does the
    // sawtooth where wall meets floor come from the mesh's diagonal?
    if (stage === 'grid') {
      mkdirSync(out, { recursive: true });
      const stood = await evaluate(`(() => { const R = __spike.RIDGE;
        __spike.cutNow([{ a: [R.x + 420, R.z], b: [R.x - 420, R.z], fa: 540, fb: 500, half: 20, wall: 3.7 }]);
        __fernweh.walk({ x: R.x, z: R.z, heading: 0 }); __fernweh.step(240);
        const b = __fernweh.debug.traveller.body(); return [Math.round(b.x), +b.y.toFixed(1), Math.round(b.z)]; })()`);
      writeFileSync(join(out, 'foot-wall--grid-aligned-40m.png'), Buffer.from((await evaluate('__fernweh.capture(24)')).split(',')[1], 'base64'));
      await evaluate(`(() => { const R = __spike.RIDGE; __fernweh.walk({ x: R.x + 60, z: R.z + 14, heading: -Math.PI / 2 }); __fernweh.step(240); return true; })()`);
      writeFileSync(join(out, 'foot-along--grid-aligned-40m.png'), Buffer.from((await evaluate('__fernweh.capture(24)')).split(',')[1], 'base64'));
      console.log('grid-aligned 40 m cleft, on foot at', stood.join(', '));
    }

    if (stage === 'judge') {
      for (const width of [40, 120]) {
        const j = await evaluate(`__spike.judge(${width})`);
        const line = (set) => Object.entries(set).map(([k, v]) => `${k}: ${v.differ}${v.differ ? ` (worst ${v.worst} m)` : ''}`).join('  ');
        console.log(`\n== ${width} m cleft, rect ${j.rect}, ground up to ${j.top} m`);
        console.log('before any cut, texels unlike a whole remake (must be 0):\n  ' + line(j.clean));
        console.log('CONTROL, cut made and nothing refreshed (must differ):\n  ' + line(j.control));
        console.log('texels each step made again:\n  ' + j.steps.map(([n, t]) => `${n}: ${t}`).join('  '));
        console.log('shadow texels that really changed, by level 0..6:\n  ' + j.shadeChanged.join('  '));
        console.log('after the refresh (must be 0):\n  ' + line(j.after));
        console.log('after the cut is taken back by the same route (must be 0):\n  ' + line(j.undone));
        const bad = [...Object.values(j.clean), ...Object.values(j.after), ...Object.values(j.undone)].some((v) => v.differ);
        const blind = !Object.values(j.control).some((v) => v.differ);
        console.log(bad || blind ? 'JUDGE: FAILED' : 'JUDGE: nothing stale');
        const m = await evaluate(`__spike.judgeMoving(${width})`);
        const mb = await evaluate(`__spike.judgeMoving(${width}, true)`);
        console.log(`flying in 4,200 m along the cut on the streaming path (the cut outside levels 0 and 1 at the start: ${m.outsideAtStart}; levels that moved: ${m.moved.join(',')}):`);
        for (const r of m.stops) console.log(`  at ${r.at}, the cut now inside level ${r.cutInside.join(' and ') || 'neither'}: ${r.stale.join('  ') || 'nothing stale'}`);
        console.log('  control, the list emptied while flying and put back to judge (must differ once the cut is inside a level):');
        for (const r of mb.stops) console.log(`  at ${r.at}, inside level ${r.cutInside.join(' and ') || 'neither'}: ${r.stale.join('  ') || 'nothing differs'}`);
        const streamedIn = m.outsideAtStart && m.stops.some((r) => r.cutInside.length === 2);
        console.log(!streamedIn || m.stops.some((r) => r.stale.length) || !mb.stops.some((r) => r.stale.length) ? 'MOVING: FAILED' : 'MOVING: nothing stale');
        const live = await evaluate(`__spike.judgeLive(${width})`);
        const noProbes = await evaluate(`__spike.judgeLive(${width}, 'probes')`);
        const noHabitat = await evaluate(`__spike.judgeLive(${width}, 'habitat')`);
        console.log(`on the live path (${live.steps} steps, one to a drawn frame, read back through fences; ${live.frames} more frames until settled and planted): ${live.stale.join('  ') || 'nothing stale'}`);
        console.log(`  control, the probes step left out (must differ): ${noProbes.stale.join('  ') || 'NOTHING DIFFERS'}`);
        console.log(`  control, the animals' map left out (must differ): ${noHabitat.stale.join('  ') || 'NOTHING DIFFERS'}`);
        console.log(live.stale.length || !live.settled || !noProbes.stale.length || !noHabitat.stale.length ? 'LIVE: FAILED' : 'LIVE: nothing stale');
      }
    }

    if (stage === 'probe') {
      for (const width of [40, 120]) {
        const rows = await evaluate(`__spike.probeView(${width})`);
        for (const r of rows) {
          console.log(`\n${width} m cleft, ${r.s} m along it, seen from 300 m: metres across | true ground | what collision reads`);
          console.log(r.across.map(([d, t, c]) => `${d}|${t}|${c}`).join('  '));
          console.log('  worst error', Math.max(...r.across.map(([, t, c]) => Math.abs(t - c))), 'm');
        }
      }
    }

    if (stage === 'time') {
      mkdirSync(out, { recursive: true });
      const report = {};
      for (const width of [40, 120]) {
        const t = await evaluate(`__spike.time(${width}, ${Number(arg('--trials', 16))})`);
        writeFileSync(join(out, `time-${width}.json`), JSON.stringify(t));
        const plain = stats(t.plain);
        const stepNames = t.sliced[0].steps.map((s) => s[0]);
        const r = report[width] = {
          plain,
          wholeFrame: stats(t.whole.map((w) => w.ms)),
          wholeTexels: t.whole[0].note,
          afterWhole: stats(t.whole.flatMap((w) => w.follow)),
          framesToWindows: stats(t.whole.map((w) => w.windows ?? 99)),
          framesToPlanted: stats(t.whole.map((w) => w.planted ?? 99)),
          slicedWorstFrame: stats(t.sliced.map((s) => Math.max(...s.steps.map((x) => x[1])))),
          slicedTotalFrames: stepNames.length,
          afterSliced: stats(t.sliced.flatMap((s) => s.follow)),
          steps: Object.fromEntries(stepNames.map((n, i) => [n, { ...stats(t.sliced.map((s) => s.steps[i][1])), texels: t.sliced[0].steps[i][2] }])),
          level0Remake: { edits0: stats(t.regen[0]), edits1: stats(t.regen[1]), edits16: stats(t.regen[16]) },
        };
        console.log(`\n== ${width} m cleft (rect ${t.rect}, ground up to ${t.top} m), ${t.whole.length} trials each way`);
        console.log('plain frame            ', JSON.stringify(plain));
        console.log('frame with whole refresh', JSON.stringify(r.wholeFrame), `= ${(r.wholeFrame.median / plain.median).toFixed(1)}x plain (median), ${(r.wholeFrame.max / plain.median).toFixed(1)}x at worst`, JSON.stringify(r.wholeTexels));
        console.log('frames after it         ', JSON.stringify(r.afterWhole));
        console.log('frames until collision windows are back', JSON.stringify(r.framesToWindows), ' until planted again', JSON.stringify(r.framesToPlanted));
        console.log(`sliced over ${stepNames.length} frames: worst frame`, JSON.stringify(r.slicedWorstFrame), ' frames after', JSON.stringify(r.afterSliced));
        for (const [n, s] of Object.entries(r.steps)) console.log(`   ${n.padEnd(9)} ${String(s.median).padStart(7)} ms median ${String(s.max).padStart(7)} max  ${s.texels} texels`);
        console.log('one whole 2 m level made again with 0 / 1 / 16 edits:', JSON.stringify(r.level0Remake.edits0), JSON.stringify(r.level0Remake.edits1), JSON.stringify(r.level0Remake.edits16));
      }
      report.compileMs = await evaluate('__spike.edits.compileMs');
      writeFileSync(join(out, 'time-report.json'), JSON.stringify(report, null, 2));
    }

    const problems = logs.filter((l) => /^(exception|error|warning)/.test(l));
    if (problems.length) console.log('page reported:\n  ' + [...new Set(problems)].slice(0, 30).join('\n  '));
  });
} finally {
  await server.close();
}
