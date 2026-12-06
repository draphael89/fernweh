// Rung 1's bars for edits to the land, judged in the running game (src/world/edits.js).
//   node tools/land-bars.mjs ten [--seeds 42,7,1977] [--cuts 10]
//       "Nothing stale": ten casts on each seed, left to the land's own pace. After each one every
//       store of the land against itself made whole and against land() at its own sample points,
//       and the plants in its rectangle against the same ground planted again. Then the same
//       casts with the sun held, shadows too. Its controls are rock laid on trees that are
//       never told, and a cast whose height and shadow levels are never made again: both must fail.
//   node tools/land-bars.mjs reload [--out DIR]
//       "Kept": two casts, one under a placed thing; the page loaded again; the land, its stores
//       and everything placed against what they were. Its control forgets the list: it must fail.
//   node tools/land-bars.mjs smooth [--width 40] [--reach 420] [--trials 8]
//       "Smooth": the spike's ridge cast, its heap landed and the cast taken back, each at the
//       land's own pace, frame by frame, between plain frames in the same page. The landing has no
//       hold to hide in: no frame of it may pass 50 ms. Run it with nothing else on the machine.
// The page's side is tools/land-bars-page.js, on top of tools/land-edits-page.js.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const stage = process.argv[2] || 'ten';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const failures = [];
const fail = (what) => { failures.push(what); console.log(`  FAIL  ${what}`); };

const server = await startServer({ quiet: true });
const boot = async ({ evaluate, waitFor, send }, seed, edits = '1') => {
  await evaluate('window.__gone = true').catch(() => {});
  await send('Page.navigate', { url: `${server.url}index.html?seed=${seed}&paused=1&quality=1&edits=${edits}` });
  await waitFor('!window.__gone && window.__fernweh && window.__fernweh.ready', 'boot');
  await evaluate(`import(location.origin + '/tools/land-edits-page.js').then(() => import(location.origin + '/tools/land-bars-page.js')).then(() => true)`);
};
const offStores = (direct) => Object.entries(direct).filter(([, v]) => v.off).map(([k, v]) => `${k}: ${v.off} of ${v.asked} (worst ${v.worst} m)`);
const asked = (direct) => Object.entries(direct).map(([k, v]) => `${k.replace('height ', 'L')} ${v.asked}`).join(', ');
const again = (a) => (a.patches ? `${a.patches} patches, ${a.plants} plants: ${a.differ ? `${a.differ} patches differ (a plant's foot by up to ${a.worst} m; the first: ${JSON.stringify(a.first)})` : 'all the same'}${a.moved ? ' (a level moved between the two plantings)' : ''}` : 'none in reach');
const spread = (s) => (s.measured ? `${s.measured} measured, median ${s.median}, p95 ${s.p95}, p99 ${s.p99}, worst ${s.worst} m` : `none (${s.plants} held)`);

try {
  await withPage({ width: 1600, height: 900 }, async (page) => {
    const { evaluate } = page;

    if (stage === 'ten') {
      const seeds = String(arg('--seeds', '42,7,1977')).split(',').map(Number), cuts = Number(arg('--cuts', 10));
      for (const seed of seeds) {
        await boot(page, seed);
        const at = await evaluate(`__bars.begin(${seed})`);
        console.log(`\nSEED ${seed}: the traveller (${at.form}) at ${at.here}, ${at.hours} h`);
        let made = 0;
        for (let n = 0; n < cuts; n++) {
          const c = await evaluate(`__bars.cut(${n})`);
          if (c.refused) { fail(`seed ${seed} cut ${n + 1}: no line the planner would take (${JSON.stringify(c.refused)})`); break; }
          made++;
          console.log(`cut ${n + 1}: ${c.long} m long, ${c.wide} wide, ${c.deep} deep, ${(c.rock / 1e6).toFixed(2)} million m3, heap ${c.heap.join(' x ')} m${c.close ? ', through the fine probe' : ''}; ${c.steps} steps over ${c.frames[0]} + ${c.frames[1]} frames, plants back after ${c.frames[2]} more; traveller ${c.strayed} m from where it began`);
          console.log(`  stores made whole: after the cast ${c.stale.cast.join(' | ') || 'none differ'}; after the landing ${c.stale.settle.join(' | ') || 'none differ'}`);
          const off = offStores(c.direct);
          console.log(`  against land() at 2,000 points (${asked(c.direct)}): ${off.join(' | ') || 'none off'}`);
          console.log(`  how far plants' feet are from land(), for what it tells: where the ground moved ${spread(c.plants.changed)}; in the casts' rectangles ${spread(c.plants.rects)}; on untouched land ${spread(c.plants.untouched)}`);
          if (c.stale.cast.length || c.stale.settle.length) fail(`seed ${seed} cut ${n + 1}: stores differ from themselves made whole`);
          if (off.length) fail(`seed ${seed} cut ${n + 1}: stores differ from land() at their own sample points`);
          if (c.frames[0] >= 240 || c.frames[1] >= 240) fail(`seed ${seed} cut ${n + 1}: the refresh never finished`);
          console.log(`  plants in its rectangle, planted again: ${again(c.again)}`);
          if (c.again.differ && !c.again.moved) fail(`seed ${seed} cut ${n + 1}: ${c.again.differ} patches of plants were not what planting makes of the ground as it stands`);
        }
        // The controls, while the ten still stand. Rock laid on the patch of trees that holds the
        // most, and the plants never told: they stand where the old ground was.
        const kp = await evaluate('__bars.unplanted()');
        if (kp.refused) fail(`seed ${seed} plants control: ${kp.refused}`);
        else {
          console.log(`CONTROL (rock laid on ${kp.trees} trees at ${kp.at}, the plants never told): planted again: ${again(kp.again)}`);
          const caught = kp.again.differ > 0;
          console.log(caught ? '  the judge catches it' : '  the judge MISSES it');
          if (!caught) fail(`seed ${seed}: the plants control passed (${kp.again.patches} patches, ${kp.again.plants} plants in its rectangle), so that judge proves nothing`);
        }
        // And one more whose levels are never made again.
        const k = await evaluate(`__bars.cut(${cuts}, /^(height|shade) /)`);
        if (k.refused) fail(`seed ${seed} control: no line the planner would take`);
        else {
          const off = offStores(k.direct), caught = k.stale.cast.length + k.stale.settle.length > 0 && off.length > 0;
          console.log(`CONTROL (levels never made again): made whole ${k.stale.settle.join(' | ') || 'none differ'}; against land() ${off.join(' | ') || 'none off'}`);
          console.log(caught ? '  the judge catches it' : '  the judge MISSES it');
          if (!caught) fail(`seed ${seed}: the control passed, so the judge proves nothing`);
        }
        const pinned = await evaluate('__bars.pinned()');
        const bad = pinned.map((p, i) => [i + 1, [...p.cast, ...p.settle]]).filter(([, l]) => l.length);
        console.log(`sun held, shadows too, ${pinned.length} casts and ${pinned.length} landings: ${bad.map(([i, l]) => `cut ${i}: ${l.join(' | ')}`).join('; ') || 'none differ'}`);
        if (bad.length) fail(`seed ${seed}: with the sun held, stores differ after cuts ${bad.map(([i]) => i).join(', ')}`);
        if (made < cuts) fail(`seed ${seed}: only ${made} of ${cuts} cuts were made`);
        await evaluate('__bars.end()');
      }
    }

    if (stage === 'smooth') {
      await boot(page, 42);
      const t = await evaluate(`__bars.smooth(${Number(arg('--width', 40))}, ${Number(arg('--reach', 420))}, ${Number(arg('--trials', 8))})`);
      if (t.refused) fail(`the planner refused the ridge: ${t.refused}`);
      else {
        const sorted = (l) => [...l].sort((a, b) => a - b), at = (l, q) => sorted(l)[Math.min(l.length - 1, Math.floor(l.length * q))];
        const plain = at(t.plain, 0.5);
        console.log(`\nthe ridge: ${t.long} m long, ${t.wide} wide, ${t.deep} deep, ${(t.rock / 1e6).toFixed(1)} million m3, heap ${t.heap.join(' x ')} m; ${t.budget} texels a frame`);
        console.log(`plain frames (${t.plain.length}): median ${plain} ms, p95 ${at(t.plain, 0.95)}, worst ${at(t.plain, 1)}`);
        for (const [name, runs] of [['the cast', t.cast], ['the landing', t.landing], ['taken back', t.undo]]) {
          const worst = runs.map((r) => Math.max(...r.frames.map((f) => f[0]))), after = runs.flatMap((r) => r.follow);
          console.log(`${name}: ${runs[0].frames.length} frames; worst frame median ${at(worst, 0.5)} ms (${(at(worst, 0.5) / plain).toFixed(1)}x plain), at worst ${at(worst, 1)} ms (${(at(worst, 1) / plain).toFixed(1)}x); the 12 frames after: median ${at(after, 0.5)}, worst ${at(after, 1)} ms`);
          runs[0].frames.forEach((f, i) => console.log(`   frame ${i + 1}: ${String(at(runs.map((r) => r.frames[i]?.[0] ?? 0), 0.5)).padStart(7)} ms median  ${f[1].join(', ')}`));
          if (name === 'the landing' && at(worst, 1) > 50) fail(`a frame of the landing took ${at(worst, 1)} ms (${(at(worst, 1) / plain).toFixed(1)} plain frames)`);
          if (name === 'the landing' && at(after, 1) > 50) fail(`a frame after the landing took ${at(after, 1)} ms`);
        }
      }
    }

    if (stage === 'reload') {
      const out = arg('--out', null);
      if (out) mkdirSync(out, { recursive: true });
      // Where to stand is worked out once, on the land as it was made: once the ridge is cut the
      // planner has nothing left there to plan.
      let stands = null;
      const shot = async (name, view) => {
        if (!out) return;
        stands ??= await evaluate('__spike.views(__spike.planned(40))');
        await evaluate(`__spike.hideBird(), __spike.look(${JSON.stringify(stands[view][0])}, ${JSON.stringify(stands[view][1])}), true`);
        writeFileSync(join(out, `${name}.png`), Buffer.from((await evaluate('__fernweh.capture(24)')).split(',')[1], 'base64'));
      };
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const differing = (a, b) => Object.keys(a).filter((k) => !same(a[k], b[k]));
      const apart = (a, b) => { let n = 0, worst = 0; a.forEach((h, i) => { const d = Math.abs(h - b[i]); worst = Math.max(worst, d); if (d > 0.5) n++; }); return { n, worst: Math.round(worst * 1000) / 1000 }; };

      await boot(page, 42, 'keep');
      console.log('a list from an earlier run forgotten:', await evaluate('__bars.forget()'));
      await boot(page, 42, 'keep');
      const first = await evaluate('__bars.atBoot()');
      const placedA = await evaluate('__bars.placed()');
      console.log(`\nFRESH: list ${first.list.join('+') || 'empty'}; stores at boot ${first.stale.join(' | ') || 'none differ'}; ${placedA.wonders.length} wonders, ${placedA.gates.length} gates, ${placedA.places.length} places, a walk of ${placedA.walk.length}`);
      if (first.list.length) fail('the fresh page came up with a list');
      await shot('along--fresh', 'along');
      const cast = await evaluate('__bars.castToKeep()');
      console.log(`CAST: ${cast.list.join('+')}; kept under ${cast.key}: ${cast.kept}; under a placed thing: ${cast.place ? JSON.stringify(cast.place) : 'no place a line could be laid through'}`);
      if (!cast.kept) fail('nothing was kept');
      if (!cast.place) fail('no cast could be laid under a placed thing, so that half of the bar is unjudged');
      const points = JSON.stringify(cast.points);
      const before = await evaluate(`__bars.landNow(${points})`);
      console.log(`  before the reload: stores ${before.stale.join(' | ') || 'none differ'}; against land() ${offStores(before.direct).join(' | ') || 'none off'}`);
      await shot('along--cast', 'along');
      await shot('over--cast', 'over');

      await boot(page, 42, 'keep');
      const second = await evaluate('__bars.atBoot()');
      const after = await evaluate(`__bars.landNow(${points})`);
      const placedB = await evaluate('__bars.placed()');
      const land = apart(before.heights, after.heights), moved = differing(placedA, placedB);
      console.log(`RELOADED: list ${after.list.join('+') || 'empty'} (${after.waiting} still to land); land at ${before.heights.length} points: ${land.n} differ by over half a metre, worst ${land.worst} m`);
      console.log(`  stores at boot, shadows too: ${second.stale.join(' | ') || 'none differ'} (the fresh page: ${first.stale.join(' | ') || 'none differ'}); against land(): ${offStores(after.direct).join(' | ') || 'none off'}`);
      console.log(`  placed things that moved: ${moved.join(', ') || 'none'}`);
      if (!same(after.list, cast.list)) fail(`the list came back as ${after.list.join('+') || 'empty'}, not ${cast.list.join('+')}`);
      if (land.worst > 0.001) fail(`the land came back different: worst ${land.worst} m`);
      if (second.stale.length > first.stale.length || after.stale.length) fail('stores differ from themselves made whole after the reload');
      if (offStores(after.direct).length) fail('stores differ from land() after the reload');
      if (moved.length) fail(`placed things moved across the reload: ${moved.join(', ')}`);
      await shot('along--reloaded', 'along');
      await shot('over--reloaded', 'over');

      // The control: the list forgotten. The same judge must now say the land came back different.
      await evaluate('__bars.forget()');
      await boot(page, 42, 'keep');
      const lost = await evaluate(`__bars.landNow(${points})`);
      const gone = apart(before.heights, lost.heights), placedC = await evaluate('__bars.placed()');
      console.log(`CONTROL (the list forgotten): list ${lost.list.join('+') || 'empty'}; land at ${before.heights.length} points: ${gone.n} differ by over half a metre, worst ${gone.worst} m; placed things that moved: ${differing(placedA, placedC).join(', ') || 'none'}`);
      console.log(gone.n ? '  the judge catches it' : '  the judge MISSES it');
      if (!gone.n) fail('the control passed, so the judge proves nothing');
    }
  });
} finally {
  server.close?.();
}
console.log(failures.length ? `\n${failures.length} FAILED` : '\nall passed');
process.exit(failures.length ? 1 : 0);
