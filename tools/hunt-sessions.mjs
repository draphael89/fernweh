// G10: do T2 and T3 hold in the real game? One keys-only session of 8 minutes a world.
//   node tools/hunt-sessions.mjs [--worlds 411,412,413,414,415] [--rule off]
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
if (process.argv.includes('--box')) throw new Error('--box is gone: box B was removed, and this judges the one hunt there is');
const rule = arg('--rule', 'on'), worlds = arg('--worlds', '411,412,413,414,415').split(',').map(Number);

// In the page: the nearest broad dry patch with something to hunt near it.
function findPlace() {
  const f = window.__fernweh, land = f.debug.land, life = f.debug.living.life;
  const dry = (x, z) => { const h = land.heightAt(x, z); return h > 3 && h < 140; };
  const o = f.debug.traveller.body();
  const spots = [];
  for (let r = 0; r <= 6000; r += 400) for (let a = 0; a < (r ? 12 : 1); a++) {
    const x = o.x + Math.cos(a * 0.5236) * r, z = o.z + Math.sin(a * 0.5236) * r;
    if (dry(x, z) && [0, 1, 2, 3, 4, 5].every((k) => dry(x + Math.cos(k * 1.047) * 120, z + Math.sin(k * 1.047) * 120))) spots.push([x, z, r]);
  }
  for (const [x, z] of spots.slice(0, 24)) {
    f.teleport({ x, y: land.heightAt(x, z) + 60, z, yaw: 0, pitch: 0, speed: 43 });
    f.tick(120);
    let game = 0;
    life.near(x, z, 500, (c) => { if (c.alive && (c.sp === 'hare' || c.sp === 'deer')) game++; });
    if (game >= 6) return { x: Math.round(x), z: Math.round(z), game };
  }
  return null;
}

const server = await startServer({ quiet: true });
const rows = [];
try {
  for (const seed of worlds) {
    await withPage({ width: 640, height: 360 }, async ({ send, evaluate, waitFor, logs }) => {
      await send('Page.navigate', { url: `${server.url}index.html?seed=${seed}&paused=1&mode=fly&quality=1&hunt=a${rule === 'off' ? '&hunt-rule=off' : ''}` });
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot', 240000);
      const place = await evaluate(`(${findPlace.toString()})()`);
      if (!place) { console.log(`world ${seed}: no place with game near the waking spot`); return; }
      // The hunt's own clock starts where the session does.
      const t0 = await evaluate('__fernweh.hunt.w.time');
      const r = await evaluate(`import('/tools/hunt-keys.js').then((m) => m.play({ minutes: 8, whole: true }))`);
      const since = (t) => t - Math.round(t0);
      const meals = r.meals.map(since), threats = r.threats.map(since);
      const followed = meals.filter((m) => threats.some((t) => t >= m && t - m <= 180)).length;
      rows.push({ seed, first: threats.length ? threats[0] : null, meals: meals.length, followed, threats: threats.length });
      console.log(`world ${seed} at ${place.x},${place.z} (${place.game} to hunt): first threat ${threats.length ? `${threats[0]} s` : 'none'}, ${threats.length} in 8 min; ${followed} of ${meals.length} meals or skins followed within 180 s`);
      const bad = logs.filter((l) => /^(exception|error)/.test(l));
      if (bad.length) console.log(bad.slice(0, 4).join('\n'));
    });
  }
} finally { await server.close(); }
const early = rows.filter((r) => r.first !== null && r.first <= 480).length;
const m = rows.reduce((s, r) => s + r.meals, 0), k = rows.reduce((s, r) => s + r.followed, 0);
const worst = Math.min(...rows.map((r) => (r.meals ? r.followed / r.meals : 0)));
console.log(`rule ${rule}: a threat within 8 min in ${early} of ${rows.length} sessions; ${m ? Math.round((100 * k) / m) : 0}% of ${m} meals followed (worst world ${Math.round(100 * worst)}%)`);
