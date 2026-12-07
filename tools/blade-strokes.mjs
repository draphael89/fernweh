// How often a stroke of the blade is taken as a cut (src/spell/stroke.js, src/world/cleave.js):
// random strokes on the picture from many views of a world, each fitted and planned as the
// blade would.
//   node tools/blade-strokes.mjs [--seed 42] [--views 36] [--strokes 70] [--time 11]
// The target, set before any stroke was fitted: of the strokes with at least 80 m on dry land,
// nine in ten are cut, and every one that is not is refused for protected ground. Strokes with
// less land under them than that (the sky, the sea) are counted and left out: there is no cut
// there to take. The world it was tuned on is seed 42; any other seed is one it has not seen.
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const seed = Number(arg('--seed', 42)), views = Number(arg('--views', 36)), strokes = Number(arg('--strokes', 70)), hour = arg('--time', '11');
const TARGET = 0.9, LAND = 80;

const server = await startServer({ quiet: true });
let result;
try {
  result = await withPage({ width: 1280, height: 720 }, async ({ evaluate, waitFor, send }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=${seed}&time=${hour}&sandbox=1&paused=1` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    return JSON.parse(await evaluate(`(async () => {
      const { fitStroke } = await import('/src/spell/stroke.js'), { planCleave } = await import('/src/world/cleave.js');
      const F = __fernweh, land = F.debug.land, blade = F.debug.spells.blade, spawn = F.info().pos;
      if (F.info().mode !== 'fly') F.begin();
      let r = 7 + ${seed};
      const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
      // Places about the waking place, heights off the ground, and ways to face.
      const places = [[0, 0], [2500, 1500], [-3000, -2500], [3200, -3000], [-1500, 3400], [4800, 600]];
      const poses = [];
      for (let i = 0; poses.length < ${views}; i++) poses.push([places[i % places.length], [60, 180, 450][Math.floor(i / places.length) % 3], [0.4, 2.2, 4.1, 5.5][Math.floor(i / (places.length * 3)) % 4]]);
      const tally = {}, bump = (why) => { tally[why] = (tally[why] || 0) + 1; };
      let all = 0, onLand = 0, cut = 0, dug = 0, part = 0, guarded = 0;
      const took = [];
      for (const [[dx, dz], up, yaw] of poses) {
        const x = spawn[0] + dx, z = spawn[2] + dz;
        F.teleport({ x, y: Math.max(land.query([[x, z]], 2, true)[0].h, 0) + up, z, yaw, pitch: -0.12 });
        F.step(2); F.capture(1);
        for (let k = 0; k < ${strokes}; k++) {
          const a = [0.06 + rnd() * 0.88, 0.14 + rnd() * 0.8], turn = rnd() * Math.PI * 2, long = 0.15 + rnd() * 0.55;
          const b = [a[0] + Math.cos(turn) * long / blade.aspect, a[1] + Math.sin(turn) * long];
          if (b[0] < 0.02 || b[0] > 0.98 || b[1] < 0.02 || b[1] > 0.98) { k--; continue; }
          all++;
          const t0 = performance.now(), line = fitStroke(land, blade.eye, blade.aspect, a, b);
          // How much dry land the stroke itself lay on: its longest run of looks that met land.
          let best = 0;
          for (let i = 0; i < line.seen.length; i++) {
            if (line.seen[i].kind !== 'land') continue;
            let j = i;
            while (j + 1 < line.seen.length && line.seen[j + 1].kind === 'land') j++;
            best = Math.max(best, Math.hypot(line.seen[j].at[0] - line.seen[i].at[0], line.seen[j].at[1] - line.seen[i].at[1]));
            i = j;
          }
          if (best < ${LAND}) continue;
          onLand++;
          const plan = line.fit ? planCleave(land, line.from, line.to, { dig: true, trim: true }) : { ok: false, why: line.why };
          took.push(performance.now() - t0);
          if (plan.ok) { cut++; if (plan.dug) dug++; if (plan.trimmed) part++; } else { bump(plan.why); if (plan.guard) guarded++; }
        }
      }
      took.sort((p, q) => p - q);
      return JSON.stringify({ all, onLand, cut, dug, part, guarded, tally, took: [0.5, 0.95, 0.99, 1].map((k) => took[Math.min(took.length - 1, Math.floor(took.length * k))]) });
    })()`));
  });
} finally {
  await server.close();
}

const { all, onLand, cut, dug, part, guarded, tally, took } = result, share = cut / Math.max(onLand, 1), other = onLand - cut - guarded;
console.log(`seed ${seed}: ${all} strokes from ${views} views, ${onLand} of them with ${LAND} m or more on dry land`);
console.log(`  cut ${cut} (${(share * 100).toFixed(1)}%): ${cut - dug} through, ${dug} dug; ${part} of them along a part of the stroke and not all of it`);
for (const [why, n] of Object.entries(tally).sort((a, b) => b[1] - a[1])) console.log(`  refused ${String(n).padStart(4)}  ${why}`);
console.log(`  to fit and plan a stroke on land: ${took[0].toFixed(0)} ms at the middle, ${took[1].toFixed(0)} ms for the slowest in twenty, ${took[2].toFixed(0)} ms for the slowest in a hundred, ${took[3].toFixed(0)} ms at worst`);
const first = share >= TARGET, second = other === 0;
console.log(`${first ? 'ok  ' : 'FAIL'}  nine strokes in ten are cut  [${(share * 100).toFixed(1)}%]`);
console.log(`${second ? 'ok  ' : 'FAIL'}  and the rest are refused only for protected ground  [${guarded} for protected ground, ${other} for other reasons]`);
if (!first || !second) process.exit(1);
