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
//       --cold makes the GPU build the edited shaders afresh in every page, by changing a number
//       in them that reaches what they draw; --root DIR judges another tree's game (its own
//       page-side tools with it), to set an earlier tree beside this one.
// The page's side is tools/land-bars-page.js, on top of tools/land-edits-page.js.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const stage = process.argv[2] || 'ten';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const failures = [];
const fail = (what) => { failures.push(what); console.log(`  FAIL  ${what}`); };

const server = await startServer({ quiet: true, ...(arg('--root', null) ? { root: arg('--root') } : {}) });
// A shader the system has built before can come back from its cache. With --cold each page's
// edited shaders are ones it has never seen: the mark's number (FRESH, src/world/edits.js) is moved
// by a part in a million, differently each time.
const cold = () => `(() => {
  const set = WebGL2RenderingContext.prototype.shaderSource, to = (8 + (1 + Math.floor(Math.random() * 90000)) * 1e-6).toFixed(6);
  let changed = 0;
  WebGL2RenderingContext.prototype.shaderSource = function (shader, source) {
    const out = source.replace('const float FRESH = 8.0;', 'const float FRESH = ' + to + ';');
    if (out !== source) window.__cold = ++changed;
    return set.call(this, shader, out);
  };
})()`;
let coldScript = null, bootMs = 0;
const boot = async ({ evaluate, waitFor, send }, seed, edits = '1') => {
  await evaluate('window.__gone = true').catch(() => {});
  if (process.argv.includes('--cold')) {
    if (coldScript) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: coldScript });
    coldScript = (await send('Page.addScriptToEvaluateOnNewDocument', { source: cold() })).identifier;
  }
  const t0 = Date.now();
  bootMs = -1;
  await send('Page.navigate', { url: `${server.url}index.html?seed=${seed}&paused=1&quality=1&edits=${edits}` });
  await waitFor('!window.__gone && window.__fernweh && window.__fernweh.ready', 'boot');
  bootMs = Date.now() - t0;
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
        if (process.argv.includes('--cold')) console.log(`cold: ${await evaluate('window.__cold || 0')} shaders changed before they were built; the page took ${bootMs} ms to open`);
        console.log(`plain frames (${t.plain.length}): median ${plain} ms, p95 ${at(t.plain, 0.95)}, worst ${at(t.plain, 1)}`);
        for (const [name, runs] of [['the cast', t.cast], ['the landing', t.landing], ['taken back', t.undo]]) {
          const worst = runs.map((r) => Math.max(...r.frames.map((f) => f[0]))), after = runs.flatMap((r) => r.follow);
          console.log(`${name}: ${runs[0].frames.length} frames; worst frame median ${at(worst, 0.5)} ms (${(at(worst, 0.5) / plain).toFixed(1)}x plain), at worst ${at(worst, 1)} ms (${(at(worst, 1) / plain).toFixed(1)}x); the 12 frames after: median ${at(after, 0.5)}, worst ${at(after, 1)} ms`);
          runs[0].frames.forEach((f, i) => console.log(`   frame ${i + 1}: ${String(at(runs.map((r) => r.frames[i]?.[0] ?? 0), 0.5)).padStart(7)} ms median  ${f[1].join(', ')}`));
          // The first of each in the page is the one a player meets: nothing is warm for it.
          console.log(`   the first in the page: ${runs[0].frames.map((f) => f[0]).join(', ')} ms`);
          const slowest = worst.indexOf(Math.max(...worst));
          console.log(`   the slowest, trial ${slowest + 1} of ${runs.length}: ${runs[slowest].frames.map((f) => f[0]).join(', ')} ms`);
          const whole = runs.map((r) => r.frames.reduce((sum, f) => sum + f[0], 0)), longest = whole.indexOf(Math.max(...whole));
          if (name === 'the cast' && whole[longest] > 470) fail(`cast ${longest + 1} of ${runs.length} in the page took ${Math.round(whole[longest])} ms over its frames, longer than the 470 ms hold`);
          if (name === 'taken back' && at(worst, 1) > 50) fail(`a frame of the undo took ${at(worst, 1)} ms (${(at(worst, 1) / plain).toFixed(1)} plain frames)`);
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
      console.log(`CAST: ${cast.list.join('+')}; kept under ${cast.key}: ${cast.kept}; under ${(cast.places || []).length} placed things: ${cast.place ? JSON.stringify(cast.places || [cast.place]) : 'no place a line could be laid through'}`);
      if (!cast.kept) fail('nothing was kept');
      if (!cast.place) fail('no cast could be laid under a placed thing, so that half of the bar is unjudged');
      const points = JSON.stringify(cast.points);
      const before = await evaluate(`__bars.landNow(${points})`);
      const placedCast = await evaluate('__bars.placed()');
      console.log(`  before the reload: stores ${before.stale.join(' | ') || 'none differ'}; against land() ${offStores(before.direct).join(' | ') || 'none off'}`);
      await shot('along--cast', 'along');
      await shot('over--cast', 'over');

      await boot(page, 42, 'keep');
      const second = await evaluate('__bars.atBoot()');
      const after = await evaluate(`__bars.landNow(${points})`);
      const placedB = await evaluate('__bars.placed()');
      // Two things are asked of what is placed. Nothing stands anywhere else than on the fresh
      // page: a listed place may only say that its ground is lower or higher now. And what the
      // reload shows is what the casts left, to the last number.
      const where = (placed) => ({ ...placed, places: placed.places.map((e) => e.slice(0, 3)) });
      // Places, and the wonders and gates far off, are listed as the eye comes within reach of
      // them, and it has gone on while the casts were made: only those both pages list are set
      // side by side.
      const LISTS = ['places', 'wonders', 'gates', 'clues'];
      const both = (a, b) => ({ ...a, ...Object.fromEntries(LISTS.map((k) => [k, a[k].filter((e) => b[k].some((f) => f[0] === e[0]))])) });
      const leftBy = both(placedCast, placedB), shown = both(placedB, placedCast);
      const land = apart(before.heights, after.heights), moved = differing(where(placedA), where(placedB)), unlike = differing(leftBy, shown);
      const lowered = placedB.places.filter((e) => { const was = placedA.places.find((f) => f[0] === e[0]); return was && !same(was, e); });
      console.log(`RELOADED: list ${after.list.join('+') || 'empty'} (${after.waiting} still to land); land at ${before.heights.length} points: ${land.n} differ by over half a metre, worst ${land.worst} m`);
      console.log(`  stores at boot, shadows too: ${second.stale.join(' | ') || 'none differ'} (the fresh page: ${first.stale.join(' | ') || 'none differ'}); against land(): ${offStores(after.direct).join(' | ') || 'none off'}`);
      console.log(`  placed things that stand somewhere else than on the fresh page: ${moved.join(', ') || 'none'}; listed places whose ground the casts changed: ${lowered.map((e) => `${e[0]} now ${e[3]} m`).join(', ') || 'none'}`);
      console.log(`  placed things unlike what the casts left (listed by both: ${LISTS.map((k) => `${shown[k].length} ${k}`).join(', ')}): ${unlike.join(', ') || 'none'}`);
      for (const [k, was, is] of [...moved.map((k) => [k, where(placedA), where(placedB)]), ...unlike.map((k) => [k, leftBy, shown])]) {
        // Which of them, as [before, after]: one that is there on one side only shows as null.
        const a = new Map((Array.isArray(was[k][0]) ? was[k] : [was[k]]).map((e) => [String(e[0]), e])), b = new Map((Array.isArray(is[k][0]) ? is[k] : [is[k]]).map((e) => [String(e[0]), e]));
        const ids = [...new Set([...a.keys(), ...b.keys()])].filter((id) => !same(a.get(id), b.get(id)));
        console.log(`    ${k}: ${ids.length} differ; ${ids.slice(0, 4).map((id) => JSON.stringify([a.get(id) ?? null, b.get(id) ?? null])).join('  ')}`);
      }
      if (!same(after.list, cast.list)) fail(`the list came back as ${after.list.join('+') || 'empty'}, not ${cast.list.join('+')}`);
      if (land.worst > 0.001) fail(`the land came back different: worst ${land.worst} m`);
      if (second.stale.length > first.stale.length || after.stale.length) fail('stores differ from themselves made whole after the reload');
      if (offStores(after.direct).length) fail('stores differ from land() after the reload');
      if (moved.length) fail(`placed things stand somewhere else once the land is cut: ${moved.join(', ')}`);
      if (unlike.length) fail(`placed things came back from the reload unlike what the casts left: ${unlike.join(', ')}`);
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

      // A second control: the same casts with the listed places never told. What they left
      // must then be unlike what a reload shows.
      const untold = await evaluate('__bars.castToKeep(/^calls$/)'), placedUntold = await evaluate('__bars.placed()');
      await boot(page, 42, 'keep');
      const placedThen = await evaluate('__bars.placed()');
      const stale = differing(both(placedUntold, placedThen), both(placedThen, placedUntold));
      console.log(`CONTROL (the listed places never told, casts under ${(untold.places || []).map((q) => q.id).join(', ')}): unlike what the casts left: ${stale.join(', ') || 'none'}`);
      console.log(stale.length ? '  the judge catches it' : '  the judge MISSES it');
      if (!stale.length) fail('the second control passed, so the judge proves nothing about what is listed');
      await evaluate('__bars.forget()');
    }
  });
} finally {
  server.close?.();
}
console.log(failures.length ? `\n${failures.length} FAILED` : '\nall passed');
process.exit(failures.length ? 1 : 0);
