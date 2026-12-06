// Judges and pictures for edits to the land (src/world/edits.js), on the ridge the spike cut on seed 42.
//   node tools/land-edits.mjs find [--pick N]      ridges fit to cut, far from anything placed
//   node tools/land-edits.mjs shots --out DIR [--time 11]   the ridge before and after, near and far, at two widths
//   node tools/land-edits.mjs judge [--time H]     is anything stale after the refresh? (and the control: before it)
//   node tools/land-edits.mjs slabs --out DIR [--width 40] [--reach 420] [--time 10.5] [--clip]   the cast as it would be seen: slabs leaving, the heap landing
//   node tools/land-edits.mjs probe                what collision makes of the slot from 300 m out
//   node tools/land-edits.mjs time [--out DIR]     what the refresh costs, whole and in slices, beside plain frames
// The game is booted with ?edits, the only way the edited shader is ever compiled. The page's
// side of all this is tools/land-edits-page.js.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const stage = process.argv[2] || 'find';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const out = arg('--out', 'out/land-edits');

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
    await evaluate(`import(location.origin + '/tools/land-edits-page.js').then(() => true)`);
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
        __spike.cutNow([{ kind: 'cleft', a: [R.x + 420, R.z], b: [R.x - 420, R.z], fa: 540, fb: 500, half: 20, wall: 3.7, top: 900 }]);
        __fernweh.walk({ x: R.x, z: R.z, heading: 0 }); __fernweh.step(240);
        const b = __fernweh.debug.traveller.body(); return [Math.round(b.x), +b.y.toFixed(1), Math.round(b.z)]; })()`);
      writeFileSync(join(out, 'foot-wall--grid-aligned-40m.png'), Buffer.from((await evaluate('__fernweh.capture(24)')).split(',')[1], 'base64'));
      await evaluate(`(() => { const R = __spike.RIDGE; __fernweh.walk({ x: R.x + 60, z: R.z + 14, heading: -Math.PI / 2 }); __fernweh.step(240); return true; })()`);
      writeFileSync(join(out, 'foot-along--grid-aligned-40m.png'), Buffer.from((await evaluate('__fernweh.capture(24)')).split(',')[1], 'base64'));
      console.log('grid-aligned 40 m cleft, on foot at', stood.join(', '));
    }

    if (stage === 'judge') {
      if (arg('--time', null)) await evaluate(`__spike.sun(${Number(arg('--time'))}), true`);
      console.log('the sun stands at', (await evaluate('__spike.sun(), __spike.key()')).map((v) => v.toFixed(3)).join(', '));
      for (const width of [40, 120]) {
        const j = await evaluate(`__spike.judge(${width})`);
        const line = (set) => Object.entries(set).map(([k, v]) => `${k}: ${v.differ}${v.differ ? ` (worst ${v.worst} m)` : ''}`).join('  ');
        if (j.refused) { console.log(`\n== ${width} m cleft refused: ${j.refused}\nJUDGE: FAILED`); continue; }
        console.log(`\n== ${width} m cleft and its heap, rect ${j.rect}, ground up to ${j.top} m; floor ${j.floor.join(' to ')} m, ${j.deepest} m under the crest, ${j.slabs} slabs`);
        console.log(`the heap: ${j.heap.long * 2} m long, ${j.heap.wide * 2} m wide, ${j.heap.high} m high at ${j.heap.at}`);
        const off = Math.abs(j.mass.gained - j.mass.lost) / j.mass.lost * 100;
        console.log(`rock, from stored heights: the gap lost ${j.mass.lost} m3, the heap gained ${j.mass.gained} m3 (${off.toFixed(1)}% apart; planned ${j.mass.planned} and ${j.mass.heap})`);
        console.log(off <= 10 ? 'MASS: within 10%' : 'MASS: FAILED');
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
        const mb = await evaluate(`__spike.judgeMoving(${width}, 'blind')`);
        const bare = await evaluate(`__spike.judgeMoving(${width}, 'bare')`);
        console.log(`flying in 4,200 m along the cut on the streaming path (the cut outside levels 0 and 1 at the start: ${m.outsideAtStart}; levels that moved: ${m.moved.join(',')}):`);
        m.stops.forEach((r, i) => console.log(`  at ${r.at}, the cut now inside level ${r.cutInside.join(' and ') || 'neither'}: ${r.stale.join('  ') || 'no height, window or map stale'}; shadow texels out by level ${r.shade.join(',')} (with no cut at all: ${bare.stops[i].shade.join(',')})`));
        console.log('  control, the list emptied while flying and put back to judge (must differ once the cut is inside a level):');
        for (const r of mb.stops) console.log(`  at ${r.at}, inside level ${r.cutInside.join(' and ') || 'neither'}: ${r.stale.join('  ') || 'nothing differs'}`);
        const streamedIn = m.outsideAtStart && m.stops.some((r) => r.cutInside.length === 2);
        const shadeWorse = m.stops.some((r, i) => r.shade.some((n, l) => n > bare.stops[i].shade[l]));
        console.log(!streamedIn || m.stops.some((r) => r.stale.length) || shadeWorse || bare.stops.some((r) => r.stale.length) || !mb.stops.some((r) => r.stale.length) ? 'MOVING: FAILED' : 'MOVING: nothing stale');
        const live = await evaluate(`__spike.judgeLive(${width})`);
        const noProbes = await evaluate(`__spike.judgeLive(${width}, 'probes')`);
        const noHabitat = await evaluate(`__spike.judgeLive(${width}, 'habitat')`);
        console.log(`on the live path (${live.steps} steps, done over ${live.worked} drawn frames at the land's own pace, read back through fences; ${live.frames} frames until settled and planted): ${live.stale.join('  ') || 'nothing stale'}`);
        console.log(`  control, the probes step left out (must differ): ${noProbes.stale.join('  ') || 'NOTHING DIFFERS'}`);
        console.log(`  control, the animals' map left out (must differ): ${noHabitat.stale.join('  ') || 'NOTHING DIFFERS'}`);
        console.log(live.stale.length || !live.settled || !noProbes.stale.length || !noHabitat.stale.length ? 'LIVE: FAILED' : 'LIVE: nothing stale');
        const casts = await evaluate(`__spike.judgeCasts(${width})`);
        console.log('the calls the game makes, each left to the land\'s own pace and judged once it has settled:');
        for (const c of casts) console.log(`  ${c.name}: ${c.frames} frames; the land holds ${c.list}; ${c.stale.join('  ') || 'nothing stale'}`);
        const castsBad = casts.some((c) => c.list !== c.expect || c.frames >= 240 || (c.control ? !c.stale.length : c.stale.length));
        console.log(castsBad ? 'CASTS: FAILED' : 'CASTS: nothing stale');
      }
    }

    // The cast as it would be seen. Stills of each view at chosen moments, the heap's arrival
    // frame by frame, the far view before and after, and with --clip the frames of a film.
    if (stage === 'slabs') {
      mkdirSync(out, { recursive: true });
      const width = Number(arg('--width', 40));
      const save = (name, url) => writeFileSync(join(out, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
      const reach = Number(arg('--reach', 420)), side = Number(arg('--side', 1));
      await evaluate(`__spike.sun(${Number(arg('--time', 10.5))}), __spike.edits.set([]), __spike.rebuild(), true`);
      const fits = await evaluate(`__spike.planSlabs(${width}, ${reach}, ${side})`);
      if (fits !== true) throw new Error(`the planner refuses this line: ${fits}`);
      if ((await evaluate('__spike.hideBird()')) < 0) console.log('the bird could not be found to hide');
      await evaluate(`__spike.view('far'), true`);
      save('far--before', await evaluate('__fernweh.capture(24)'));
      await evaluate(`__spike.view('along'), true`);
      save('along--before', await evaluate('__fernweh.capture(24)'));
      await evaluate(`__spike.view('over'), true`);
      save('over--before', await evaluate('__fernweh.capture(24)'));
      await evaluate(`__spike.view('side'), true`);
      save('side--before', await evaluate('__fernweh.capture(24)'));
      await evaluate(`__spike.view('through'), true`);
      save('through--before', await evaluate('__fernweh.capture(24)'));
      const info = await evaluate(`__spike.castSlabs(${width}, ${reach})`);
      console.log(JSON.stringify(info));
      writeFileSync(join(out, 'cast.json'), JSON.stringify(info, null, 2));
      const lands = info.lands;
      const moments = [0, 1, 2, 3.5, 5, 7, 9, 11, 13, 15, 17, 19].filter((t) => t * 120 < lands);
      if (!process.argv.includes('--clip-only') && !process.argv.includes('--ends-only')) {
        for (const v of ['side', 'over', 'through']) {
          await evaluate(`__spike.view('${v}'), true`);
          for (const sec of moments) {
            const where = await evaluate(`__spike.slabsTick(${Math.round(sec * 120)})`);
            save(`${v}--${sec.toFixed(1).padStart(4, '0')}s`, await evaluate('__fernweh.capture(12)'));
            if (v === 'side') console.log(`${sec.toFixed(1)} s: slabs have gone ${where.join(', ')} m`);
          }
        }
      }
      if (process.argv.includes('--clip')) {
        const v = arg('--clip-view', 'side'), every = 5;
        mkdirSync(join(out, `clip-${v}`), { recursive: true });
        await evaluate(`__spike.view('${v}'), true`);
        let n = 0, landed = false;
        for (let tick = 0; tick <= lands + 360; tick += every, n++) {
          await evaluate(`__spike.slabsTick(${tick}), true`);
          if (tick >= lands && !landed) { landed = true; await evaluate('__spike.slabsLand()'); }
          writeFileSync(join(out, `clip-${v}`, `${String(n).padStart(4, '0')}.png`), Buffer.from((await evaluate('__spike.shotPaced(2)')).split(',')[1], 'base64'));
        }
        console.log(`clip-${v}: ${n} frames, one every ${every} ticks (24 to the second)`);
        await evaluate(`__spike.uncast(), __spike.castSlabs(${width}, ${reach}).then(() => true)`);
      }
      // The heap's arrival, a frame at a time, at the pace the land keeps in play.
      await evaluate(`__spike.view('over'), __spike.slabsTick(${lands}), true`);
      save('land--0-before', await evaluate('__fernweh.capture(12)'));
      await evaluate('__spike.slabsLand()');
      for (let f = 1; f <= 8; f++) save(`land--${f}`, await evaluate('__spike.shotPaced(1)'));
      save('over--after', await evaluate('__fernweh.capture(24)'));
      await evaluate(`__spike.view('side'), true`);
      save('side--after', await evaluate('__fernweh.capture(24)'));
      await evaluate(`__spike.view('through'), true`);
      save('through--after', await evaluate('__fernweh.capture(24)'));
      await evaluate(`__spike.view('far'), true`);
      save('far--after', await evaluate('__fernweh.capture(24)'));
      await evaluate(`__spike.view('along'), true`);
      save('along--after', await evaluate('__fernweh.capture(24)'));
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
          pacedWorstFrame: stats(t.paced.map((s) => Math.max(...s.frames.map((x) => x[0])))),
          pacedFrames: stats(t.paced.map((s) => s.frames.length)),
          afterPaced: stats(t.paced.flatMap((s) => s.follow)),
          slicedWorstFrame: stats(t.sliced.map((s) => Math.max(...s.steps.map((x) => x[1])))),
          slicedTotalFrames: stepNames.length,
          afterSliced: stats(t.sliced.flatMap((s) => s.follow)),
          steps: Object.fromEntries(stepNames.map((n, i) => [n, { ...stats(t.sliced.map((s) => s.steps[i][1])), texels: t.sliced[0].steps[i][2] }])),
          level0Remake: { edits0: stats(t.regen[0]), edits1: stats(t.regen[1]), edits16: stats(t.regen[16]), edits64: stats(t.regen[64]) },
        };
        console.log(`\n== ${width} m cleft (rect ${t.rect}, ground up to ${t.top} m), ${t.whole.length} trials each way`);
        console.log('plain frame            ', JSON.stringify(plain));
        console.log('frame with whole refresh', JSON.stringify(r.wholeFrame), `= ${(r.wholeFrame.median / plain.median).toFixed(1)}x plain (median), ${(r.wholeFrame.max / plain.median).toFixed(1)}x at worst`, JSON.stringify(r.wholeTexels));
        console.log('frames after it         ', JSON.stringify(r.afterWhole));
        console.log('frames until collision windows are back', JSON.stringify(r.framesToWindows), ' until planted again', JSON.stringify(r.framesToPlanted));
        console.log(`paced by the land (${t.budget} texels a frame): worst frame`, JSON.stringify(r.pacedWorstFrame), `= ${(r.pacedWorstFrame.median / plain.median).toFixed(1)}x plain (median), ${(r.pacedWorstFrame.max / plain.median).toFixed(1)}x at worst;`, 'frames it took', JSON.stringify(r.pacedFrames), ' frames after', JSON.stringify(r.afterPaced));
        console.log(`sliced over ${stepNames.length} frames: worst frame`, JSON.stringify(r.slicedWorstFrame), ' frames after', JSON.stringify(r.afterSliced));
        for (const [n, s] of Object.entries(r.steps)) console.log(`   ${n.padEnd(9)} ${String(s.median).padStart(7)} ms median ${String(s.max).padStart(7)} max  ${s.texels} texels`);
        console.log('one whole 2 m level made again with 0 / 1 / 16 / 64 edits:', JSON.stringify(r.level0Remake.edits0), JSON.stringify(r.level0Remake.edits1), JSON.stringify(r.level0Remake.edits16), JSON.stringify(r.level0Remake.edits64));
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
