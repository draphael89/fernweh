// Protected ground, judged in the running game (src/world/guarded.js). No cast may cut or bury
// what is set apart: the seed-42 journey, the wonders and their rings, the Sleeper and the sea's
// sites.
//   node tools/land-guards.mjs [--seeds 42,7] [--n 40] [--rings 120] [--side 60] [--share 150] [--far 8] [--sea 24] [--seaControl 8] [--salt 1]
// On each seed lines are aimed at each kind of landmark and kept where the planner would take them
// with nothing guarded. What each would do to the ground is measured at the landmarks' own shapes,
// from their own modules (tools/land-guards-page.js), and set against what the planner refuses:
// asked as the game asks it, and with each kind's guards alone, so that no kind is let off because
// another refused the same line. No line that harms a landmark may be taken. The control asks each
// line that harms a kind again with those of its guards that hold any ground the line harms taken
// away: the judge must then see such lines taken.
// Lines drawn about the waking place, as a traveller draws them, give what each kind refuses
// there, how much of that would harm nothing, and what guarding costs the planner, the two arms
// alternating. Lines planned far off are set against the wonders laid later. Lines aimed beside the
// rings, their heaps' middles between the points round a ring's edge, are judged apart, with a
// control that asks those eight points alone. Every line the planner takes is asked again at each
// ring it comes near, on a 2 m grid between the points the ring's guard asks.
// The sea's sites are laid on the bed as it was made: the casts taken whose changed ground comes
// nearest their stones, and casts the sea's guards refuse, are made for real and the sites laid
// again. As the game lays them none may move; the control lays them on the bed as it stands, and
// some must.
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const failures = [];
const fail = (what) => { failures.push(what); console.log(`  FAIL  ${what}`); };
const KINDS = ['journey', 'wonder', 'ring', 'sleeper', 'sea'];
const GUARDS = { journey: 'journey', wonder: 'wonder', ring: 'wonder', sleeper: 'sleeper', sea: 'sea' };
const WONDER = { arch: 275, tree: 220, spire: 105, isles: 435 };   // src/world/guarded.js
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '-');
const line = (l) => `${l.from.join(',')} to ${l.to.join(',')} (half ${l.half})`;
const said = (l) => l.slice(0, 3).map((x) => `${x.id}: ${x.was} -> ${x.now}`).join('; ');

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 1280, height: 720 }, async ({ evaluate, waitFor, send, logs }) => {
    const seeds = String(arg('--seeds', '42,7')).split(',').map(Number), n = Number(arg('--n', 40)), salt = Number(arg('--salt', 1));
    for (const seed of seeds) {
      const t0 = Date.now(), seen = logs.length;
      await evaluate('window.__gone = true').catch(() => {});
      await send('Page.navigate', { url: `${server.url}index.html?seed=${seed}&paused=1&quality=1&edits=1` });
      await waitFor('!window.__gone && window.__fernweh && window.__fernweh.ready', 'boot');
      await evaluate(`import(location.origin + '/tools/land-guards-page.js').then(() => true)`);
      const at = await evaluate(`__guards.begin(${seed * 31 + salt})`);
      console.log(`\nSEED ${seed} (salt ${salt}): waking at ${at.spawn.join(', ')}; guarding ${at.protectors.join(', ')}; guards within 6 km: ${Object.entries(at.guards).map(([k, v]) => `${k} ${v}`).join(', ')}`);
      console.log(`  the Sleeper ${at.sleeper ? 'is here' : 'is not on this seed'}; ${at.gates} rings laid, ${at.low} hanging under 80 m; the coastal arch ${at.coastal ? 'loaded' : 'not loaded'}; probes: journey ${at.fixed.journey}, sleeper ${at.fixed.sleeper}`);
      console.log(`  the guards first asked, nothing kept: ${at.cold} ms for a cast's worth of ground by the waking place, then ${at.wide} ms for 12 km square`);
      if (at.protectors.join() !== 'journey,wonder,sleeper,sea') fail(`seed ${seed}: the game guards ${at.protectors.join(', ') || 'nothing'}`);

      // Lines aimed at each kind, kept where the free planner would take them.
      const present = { journey: at.fixed.journey > 0, wonder: true, ring: at.gates > 0, sleeper: at.sleeper, sea: true };
      for (const kind of KINDS.filter((k) => present[k])) {
        const t = await evaluate(`__guards.take('${kind}', ${kind === 'ring' ? Number(arg('--rings', 120)) : n}, ${kind === 'ring' ? 3000 : 600})`);
        console.log(`  aimed at the ${kind}: ${t.got} lines the free planner takes, of ${t.asked} asked`);
      }
      const s = await evaluate(`__guards.share(${Number(arg('--share', 150))})`);
      console.log(`  near the waking place, ${s.lines} lines the free planner takes: the game's planner refuses ${s.any} (${pct(s.any, s.lines)}); each kind alone: ${Object.entries(s.by).map(([k, c]) => `${k} ${c} (${pct(c, s.lines)})`).join(', ')}`);
      console.log(`  planning, arms alternating: guarded median ${s.ms.on.median} ms, p95 ${s.ms.on.p95}; free median ${s.ms.off.median} ms, p95 ${s.ms.off.p95}; the first in the page ${s.first.on} ms guarded (${s.first.off} free)`);
      const far = await evaluate(`__guards.farWonders(${Number(arg('--far', 8))})`);
      console.log(`  far off: ${far.lines} lines planned before the country about them was laid, the first in each place in ${far.first.join(', ')} ms guarded; wonders laid later within their reach: ${far.unknown.length ? far.unknown.slice(0, 3).map((u) => `${u.wonder} by ${line(u.line)}`).join('; ') : 'none'}`);
      if (far.unknown.length) fail(`seed ${seed}: ${far.unknown.length} wonders turned up within reach of lines planned without them`);
      const ts = at.gates ? await evaluate(`__guards.takeSide(${Number(arg('--side', 60))}, ${Number(arg('--side', 60)) * 200})`) : null;
      if (ts) console.log(`  aimed beside the rings, between the points round each one's edge that its guard asks: ${ts.got} lines the free planner takes, of ${ts.asked} asked`);

      const m = await evaluate('__guards.measure()');
      const beyond = Object.entries(m.wonders).filter(([, [kind, reach]]) => reach > WONDER[kind]);
      console.log(`  measured ${m.lines} lines at the landmarks' own shapes; ${m.seaSites} sea sites and holes surveyed; ${m.rings} rings; wonders built: ${Object.entries(m.wonders).map(([id, [kind, reach]]) => `${id} (${kind}) ${reach} m`).join(', ')}`);
      if (beyond.length) fail(`seed ${seed}: wonders reach past their guard's radius: ${beyond.map(([id, [kind, reach]]) => `${id} ${reach} m against ${WONDER[kind]}`).join(', ')}`);

      // The planner as the game asks it, all guards together.
      const v = await evaluate('__guards.verdict()');
      console.log(`  THE GAME'S PLANNER over ${v.lines} lines: refuses ${v.refused}; of the ${v.harmless} that harm nothing it refuses ${v.refusedHarmless} (${pct(v.refusedHarmless, v.harmless)}); refused first by ${Object.entries(v.refusedBy).map(([k, c]) => `${k} ${c}`).join(', ') || 'none'}`);
      const nr = v.near;
      console.log(`    of the ${nr.lines} drawn about the waking place: ${nr.harmful} harm something (${Object.entries(nr.by).map(([k, c]) => `${k} ${c}`).join(', ') || 'nothing'}), ${nr.refusedHarmful} refused; of the ${nr.harmless} that harm nothing, ${nr.refusedHarmless} refused (${pct(nr.refusedHarmless, nr.harmless)})`);
      for (const kind of KINDS) {
        const r = v.rows[kind];
        if (!present[kind]) { console.log(`    ${kind}: not on this seed`); continue; }
        console.log(`    ${kind}: ${r.harmful} lines harm it; ${r.refused} refused, ${r.misses} taken`);
        for (const x of r.missed) console.log(`      taken: ${x.aimed} ${line(x.line)}: ${x.harm.points} points of ${x.harm.what.join(', ')}, by up to ${x.harm.worst} m`);
        if (r.misses) fail(`seed ${seed}: ${r.misses} lines that harm the ${kind} are taken by the game's planner`);
      }
      // Each kind of guard alone, over what it holds; then the control, kind by kind.
      for (const guard of [...new Set(Object.values(GUARDS))]) {
        const held = KINDS.filter((k) => GUARDS[k] === guard && present[k]);
        if (!held.length) continue;
        const alone = await evaluate(`__guards.verdict({ only: '${guard}' })`);
        console.log(`  THE ${guard.toUpperCase()}'S GUARDS ALONE, holding ${held.join(' and ')}: of the ${alone.spared} lines that spare all they hold, ${alone.refusedSpared} refused (${pct(alone.refusedSpared, alone.spared)})`);
        for (const kind of held) {
          const r = alone.rows[kind];
          if (!r.harmful) {
            console.log(`    ${kind}: no line harms it, UNTESTED`);
            fail(`seed ${seed}: no line harms the ${kind}, so the judge proves nothing for it`);
            continue;
          }
          console.log(`    ${kind}: ${r.harmful} lines harm it, ${r.refused} refused, ${r.misses} taken`);
          for (const x of r.missed) console.log(`      taken: ${x.aimed} ${line(x.line)}: ${x.harm.points} points of ${x.harm.what.join(', ')}, by up to ${x.harm.worst} m`);
          if (r.misses) fail(`seed ${seed}: ${r.misses} lines that harm the ${kind} are taken by the ${guard}'s guards`);
          const c = (await evaluate(`__guards.verdict({ only: '${guard}', own: '${kind}' })`)).rows[kind];
          console.log(`      CONTROL (each line asked without the guards over the ground it harms): ${c.misses} of ${c.harmful} taken; ${c.misses ? 'the judge catches it' : 'the judge MISSES it'}`);
          if (!c.misses) fail(`seed ${seed}: with the guards over what they harm taken away, no line that harms the ${kind} is taken, so the judge proves nothing for it`);
        }
      }
      // Beside the rings: lines a guard asking only under a ring and at the heap's middle would take.
      if (ts) {
        const r = await evaluate('__guards.ringSide()');
        console.log(`  BESIDE THE RINGS, ${r.lines} lines with the heap's middle 26 to 60 m off a ring, between the points round its edge: ${r.harmful} harm a ring; the game's planner refuses ${r.refused}, the rings' guards alone ${r.alone}`);
        for (const x of r.taken) console.log(`      taken by the rings' guards: ${line(x.line)}: ${x.harm.points} points of ${x.harm.what.join(', ')}, by up to ${x.harm.worst} m`);
        if (r.harmful > r.refused) fail(`seed ${seed}: ${r.harmful - r.refused} lines beside the rings that harm one are taken by the game's planner`);
        if (r.harmful > r.alone) fail(`seed ${seed}: ${r.harmful - r.alone} lines beside the rings that harm one are taken by the rings' guards`);
        if (!r.edge) console.log('    none harms a ring from beside it, the heap\'s middle beyond its guard and the ground under the ring\'s middle left below the height held: UNTESTED');
        else {
          const eight = r.margins.filter((m) => m <= 0).length;
          console.log(`    ${r.edge} of them harm a ring from beside it, the heap's middle beyond its guard and the ground under the ring's middle left below the height held: ${r.edgeRefused} refused, the ground rising ${r.into.join(', ')} m into the pass`);
          console.log(`      CONTROL (the eight points round the ring's edge alone, as the guard asked before): ${eight} of ${r.edge} taken, the highest of them ${r.margins.join(', ')} m over the height held; ${eight ? 'the judge catches it' : 'none slips between them on this seed'}`);
        }
      }

      // Every line the planner takes, at each ring it comes near, on points the ring's guard never asks.
      if (at.gates) {
        const f = await evaluate('__guards.ringFine()');
        if (!f.raised) {
          console.log(`  RINGS ON A FINER GRID: none of the ${f.taken} lines the game's planner takes raises the ground within a ring's pass: UNTESTED`);
          fail(`seed ${seed}: no line taken raises the ground under a ring, so the finer grid proves nothing`);
        } else console.log(`  RINGS ON A FINER GRID (2 m, between the points the ring's guard asks): of the ${f.taken} lines the game's planner takes, ${f.raised} raise the ground within a ring's pass; ${f.into.length ? `${f.into.length} raise it into the pass: ${f.into.slice(0, 5).map((x) => `${line(x.line)} at ${x.ring} by ${x.by} m`).join('; ')}` : `none into it, the highest ${-f.nearest} m below`}`);
        if (f.into.length) fail(`seed ${seed}: ${f.into.length} lines the game's planner takes raise the ground into a ring's pass between the points its guard asks`);
        const c = await evaluate('__guards.ringFine(true)');
        console.log(`    CONTROL (the ${c.taken} lines that harm a ring, asked on the same grid): ${c.into.length} seen rising into the pass; ${c.into.length === c.taken && c.taken ? 'the judge catches them all' : 'the judge MISSES some'}`);
        if (!c.taken || c.into.length < c.taken) fail(`seed ${seed}: the finer grid sees ${c.into.length} of the ${c.taken} lines that harm a ring`);
      }

      // The sea's sites, laid again after casts made for real.
      const again = await evaluate(`__guards.seaAgain(${Number(arg('--sea', 24))})`);
      const made = { moved: again.flatMap((r) => r.made.moved), gone: again.flatMap((r) => r.made.gone), appeared: again.flatMap((r) => r.made.appeared) };
      const live = again.filter((r) => r.live.moved.length + r.live.gone.length).length;
      console.log(`  cast for real, the ${again.length} lines the game takes whose changed ground comes nearest the sea's stones: it came ${again.map((r) => r.gap).join(', ')} m from a site's stones, a vent's current or a hole's collar; ${again.reduce((a, r) => a + r.sites, 0)} sites about them`);
      console.log(`    laid as the game lays them: moved ${made.moved.length ? said(made.moved) : 'none'}; gone ${made.gone.length ? said(made.gone) : 'none'}; appeared ${made.appeared.length ? said(made.appeared) : 'none'}. On the bed as it stands, ${live} of ${again.length} would have moved or ended a site`);
      if (!again.length) fail(`seed ${seed}: no line taken comes near the sea's sites`);
      if (made.moved.length + made.gone.length) fail(`seed ${seed}: ${made.moved.length} sea sites moved and ${made.gone.length} went under casts the planner took`);
      const control = await evaluate(`__guards.seaControl(${Number(arg('--seaControl', 8))})`);
      const shifted = control.filter((r) => r.live.moved.length + r.live.gone.length), slipped = control.flatMap((r) => [...r.made.moved, ...r.made.gone]);
      console.log(`  CONTROL (lines the sea's guards refuse, cast anyway, their changed ground ${control.map((r) => r.gap).join(', ')} m from the stones): on the bed as it stands ${shifted.length} of ${control.length} move or end a site, ${shifted.length ? 'the judge catches it' : 'the judge MISSES it'}; as the game lays them ${slipped.length ? `${slipped.length} do: ${said(slipped)}` : 'none do'}`);
      if (control.length && !shifted.length) fail(`seed ${seed}: no site laid on the bed as it stands moved under casts the sea's guards refuse, so the judge proves nothing`);
      if (slipped.length) fail(`seed ${seed}: ${slipped.length} sites laid as the game lays them moved under casts`);
      if (!control.length) console.log(`  no line was refused for the sea's sake on seed ${seed}: the control is UNTESTED`);

      const errors = logs.slice(seen).filter((l) => l.startsWith('exception') || l.startsWith('error'));
      console.log(`  page errors: ${errors.length ? errors.slice(0, 5).join(' | ') : 'none'}; ${Math.round((Date.now() - t0) / 1000)} s`);
      if (errors.length) fail(`seed ${seed}: ${errors.length} page errors`);
    }
  });
} finally {
  server.close?.();
}
console.log(failures.length ? `\n${failures.length} FAILED` : '\nall passed');
process.exit(failures.length ? 1 : 0);
