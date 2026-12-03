// "Discoveries are seen" (docs/overhaul.md): a carving is understood only when it lies ahead
// of and below the bird, and every journaled story keeps where it happened.
//   node tools/sights.mjs
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const server = await startServer({ quiet: true });
let failed = 0;
const say = (name, ok, detail) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failed++; };
try {
  await withPage({ width: 640, height: 360 }, async ({ send, evaluate, waitFor, logs }) => {
    // Pass the carving on the western bank from 300 m south of it, high up, either way round.
    const pass = async (yaw) => {
      await send('Page.navigate', { url: `${server.url}index.html?seed=42&paused=1&compass=0&quality=1` });
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
      return evaluate(`(() => {
        const F = __fernweh, D = F.debug, M = D.mystery;
        F.setMode('fly');
        F.teleport({ x: 196, y: 190, z: 6000, yaw: ${yaw}, pitch: 0, speed: 30 });
        for (let k = 0; k < 80; k++) M.sites.update(196, 5700, 1);
        const known = () => M.understood.some((u) => u.id === 'f0,4');
        const placed = M.sites.figures.some((f) => f.id === 'f0,4');
        F.step(420);
        return { placed, known: known(), at: D.traveller.body().pos.map(Math.round) };
      })()`);
    };
    const toward = await pass(0), away = await pass(Math.PI);
    say('flying toward the carving, it is understood', toward.placed && toward.known, `ended at ${toward.at}`);
    say('control: facing away from it, it is not', away.placed && !away.known, `ended at ${away.at}`);

    await send('Page.navigate', { url: `${server.url}index.html?seed=42&paused=1&compass=0&quality=1` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    await evaluate("(__fernweh.setMode('fly'), __fernweh.walk({ x: 3320, z: 1433, heading: 0.4 }), true)");
    let stories = [], minutes = 0;
    // Watch from a herd, moving on to another every few minutes, until something has happened.
    while (minutes < 24 && stories.length < 3) {
      await evaluate(`(() => {
        const D = __fernweh.debug, p = D.traveller.body();
        const g = D.living.life.groups.filter((g) => g.alive && ['deer', 'aurochs', 'hare', 'wolf'].includes(g.sp))
          .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[${Math.floor(minutes / 3)}];
        if (g) __fernweh.walk({ x: g.x + 30, z: g.z + 30, heading: -0.8 });
        return true;
      })()`);
      for (let k = 0; k < 18; k++) await evaluate('(__fernweh.step(1200), true)');
      minutes += 3;
      stories = await evaluate('__fernweh.debug.living.stories.map((s) => ({ title: s.title, x: s.x, z: s.z, saw: s.saw }))');
    }
    const placed = stories.filter((s) => Number.isFinite(s.x) && Number.isFinite(s.z));
    say('every journaled story keeps where it happened', stories.length > 0 && placed.length === stories.length, `${placed.length} of ${stories.length} stories in ${minutes} minutes among the herds (${stories.filter((s) => s.saw).length} seen)`);
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) { console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 8).join('\n  ')); failed++; }
  });
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : 0;
