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

    // Isolate what answers a world call while keeping the normal input, camera, sound and ripple paths.
    const calls = await evaluate(`(() => {
      const f = __fernweh, { wonders, mystery, audio, juice } = f.debug;
      for (const w of [...wonders.list, wonders.whale]) w.found = true;
      const sounds = [], ripples = [];
      for (const [sink, seen] of [[audio, sounds], [juice, ripples]]) {
        const emit = sink.event.bind(sink);
        sink.event = (name, data) => {
          if (name === 'worldEcho') seen.push(data);
          return emit(name, data);
        };
      }
      function call(marks) {
        mystery.places = () => marks;
        f.teleport({ x: 0, y: 600, z: 0, yaw: 0, pitch: 0, speed: 40 });
        f.input.tap('sing', 1);
        f.tick(390);
      }
      const east = { x: 500, z: 0, kind: 'stone', found: false };
      call([]);
      call([{ ...east, found: true }, { ...east, kind: 'heart' }]);
      call([east]);
      call([{ ...east, x: -500 }]);
      return { sounds, ripples: ripples.length };
    })()`);
    say('a call always sends a ripple, and only undiscovered places answer', calls.ripples === 4
      && calls.sounds.length === 4 && calls.sounds[0].resonance === 0 && calls.sounds[1].resonance === 0
      && calls.sounds[2].resonance > 0 && calls.sounds[3].resonance > 0
      && calls.sounds[2].pan > 0.8 && calls.sounds[3].pan < -0.8, JSON.stringify(calls));

    await send('Page.navigate', { url: `${server.url}index.html?seed=42&paused=1&compass=0&quality=1` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    // Place the animals within sight of the walker. Their own decisions produce the hunt,
    // kill, theft and counterattack that the journal must put at the actual event positions.
    const encounter = await evaluate(`(() => {
      const f = __fernweh, { life, stories } = f.debug.living;
      f.setMode('fly');
      f.walk({ x: 3320, z: 1433, heading: 0 });
      f.step(2);
      const x = 3320, z = 1407;
      const pack = life.group('wolf', x, z);
      for (let i = 0; i < 5; i++) life.spawn('wolf', x + i * 0.35, z, { group: pack, hunger: 0.9 });
      const deer = life.spawn('deer', x, z - 0.5, { size: 0.55 });
      const bear = life.spawn('bear', x + 6, z, { hunger: 0.9 });
      f.step(600);
      const expected = [['Stolen supper', 'steal'], ['Too many teeth', 'mobbed']];
      const witnesses = expected.map(([title, type]) => {
        const event = life.events.find(e => e.type === type && e.who[0] === bear.id);
        const story = stories.find(s => s.title === title && s.saw);
        return { title, event: event && [Math.round(event.x), Math.round(event.z)], journal: story && [story.x, story.z] };
      });
      return { killed: !deer.alive, witnesses, placed: stories.every(s => Number.isFinite(s.x) && Number.isFinite(s.z)) };
    })()`);
    say('every journaled story keeps where it happened', encounter.killed && encounter.placed
      && encounter.witnesses.every(w => w.event && w.journal && w.event[0] === w.journal[0] && w.event[1] === w.journal[1]),
    JSON.stringify(encounter.witnesses));
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) { console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 8).join('\n  ')); failed++; }
  });
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : 0;
