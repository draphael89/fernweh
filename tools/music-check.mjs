// Checks on the recorded pieces, rendered offline by the real engine in the headless shell.
// Each claim has a control that must fail.
//   node tools/music-check.mjs
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const results = [];
const claim = (name, passed, control, detail) => {
  const ok = passed && !control;
  results.push(ok);
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}  ${detail}${control ? '  (the control also passed, so this check is broken)' : ''}`);
};

// Runs in the page. Neighbouring parts share a quarter second: if they decode in step,
// the end of one is the start of the next. Returns the worst match over every join.
async function joins(shift) {
  const base = '/assets/music/';
  const m = await (await fetch(`${base}manifest.json`)).json();
  const ctx = new OfflineAudioContext(2, 48000, 48000);
  const get = async (path) => ctx.decodeAudioData(await (await fetch(base + path)).arrayBuffer());
  const n = Math.round(m.overlap * 48000);
  let worst = 1, where = '', short = 0, counted = 0;
  for (const [id, piece] of Object.entries(m.pieces)) {
    for (const layer of piece.layers) {
      const parts = [];
      for (let i = 0; i < piece.chunks; i++) parts.push(await get(`${id}/${layer}-${i}.ogg`));
      const total = (piece.chunks - 1) * m.chunk + parts[piece.chunks - 1].duration;
      short = Math.max(short, Math.abs(total - piece.seconds));
      for (let i = 0; i + 1 < parts.length; i++) {
        const a = parts[i].getChannelData(0), b = parts[i + 1].getChannelData(0);
        const from = Math.round(m.chunk * 48000);
        let ab = 0, aa = 0, bb = 0;
        for (let k = 200; k < n - 200; k++) {
          const x = a[from + k], y = b[k + shift];
          ab += x * y; aa += x * x; bb += y * y;
        }
        if (aa / n < 1e-6) continue; // silence matches nothing and can hide nothing
        counted++;
        const r = ab / Math.sqrt(aa * bb || 1);
        if (r < worst) { worst = r; where = `${id}/${layer} join ${i}`; }
      }
    }
  }
  return { worst, where, short, counted };
}

// Runs in the page. Drives the engine for `seconds` with a changing world and reports.
async function drive(options, seconds, plan) {
  const { createAudio } = await import('/src/audio/audio.js');
  const ctx = new OfflineAudioContext(2, 44100 * seconds, 44100);
  const audio = createAudio({ context: ctx, seed: 7, ...options });
  await audio.start();
  await audio.settled();
  const at = new Function(`return (${plan})`)();
  const seen = [];
  let prev = 0;
  for (let i = 1; i * 0.1 < seconds - 0.2; i++) {
    ctx.suspend(i * 0.1).then(async () => {
      const t = i * 0.1;
      const { state = {}, events = [], skip = false } = at(t, prev);
      if (skip) { prev = t; ctx.resume(); return; }
      audio.update({ speed: 50, height: 400, agl: 150, timeOfDay: 10, sunElevation: 0.6, biome: 'verdant', title: false, form: 'bird', ...state }, 0.1);
      for (const [name, data] of events) audio.event(name, data);
      await audio.settled();
      prev = t;
      const d = audio._debug();
      seen.push({ t, tonic: d.tonic, voices: d.voices, ...d.song });
      ctx.resume();
    });
  }
  const buf = await ctx.startRendering();
  const x = buf.getChannelData(0);
  let e = 0;
  for (let i = x.length >> 1; i < x.length; i++) e += x[i] * x[i];
  return { seen, rms: Math.sqrt(e / (x.length >> 1)) };
}

// The journal and photo modes both hush the world. The background tab must go quiet even
// if it was already hushed; returning to an open sheet must wake the same soft sound.
async function visibility(createAudio) {
  const audio = createAudio({ music: 'off', seed: 7 });
  let hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  async function state(want) {
    for (let i = 0; i < 30 && audio._debug().contextState !== want; i++) await new Promise(r => setTimeout(r, 50));
    return [audio._debug().contextState, audio._debug().pauseGain];
  }
  try {
    await audio.start();
    audio.setPaused(true);
    const open = await state('running');
    hidden = true;
    audio.setPaused(true);
    const away = await state('suspended');
    hidden = false;
    audio.setPaused(true);
    const back = await state('running');
    audio.setPaused(false);
    const flying = await state('running');
    return [open, away, back, flying];
  } finally {
    delete document.hidden;
    audio.dispose();
  }
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 320, height: 200 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: `${server.url}assets/music/manifest.json` });
    await waitFor('document.readyState === "complete"', 'page');
    await evaluate("import('/src/audio/audio.js').then(m => { window.testAudio = m.createAudio; })");
    const v = await send('Runtime.evaluate', { expression: `(${visibility})(window.testAudio)`, userGesture: true, awaitPromise: true, returnByValue: true });
    if (v.exceptionDetails) throw new Error(v.exceptionDetails.exception?.description || v.exceptionDetails.text);
    const modes = v.result.value;
    const expected = [['running', 0.3], ['suspended', 0], ['running', 0.3], ['running', 1]];
    claim('a hidden journal suspends; returning restores its quiet before full flight', JSON.stringify(modes) === JSON.stringify(expected), false, JSON.stringify(modes));
    const run = (options, seconds, plan) => evaluate(`(${drive})(${JSON.stringify(options)}, ${seconds}, ${JSON.stringify(plan.toString())})`);
    const piece = (r, id) => r.seen.filter((s) => s.piece === id);
    const still = () => ({});

    const good = await evaluate(`(${joins})(0)`), bad = await evaluate(`(${joins})(480)`);
    claim('parts join without a seam', good.worst > 0.9 && good.short < 0.03, bad.worst > 0.9,
      `worst match ${good.worst.toFixed(3)} over ${good.counted} joins (${good.where}), length within ${(good.short * 1000).toFixed(0)} ms; 10 ms out of step gives ${bad.worst.toFixed(3)}`);

    const travel = (t, prev) => ({ state: { biome: t < 20 ? 'verdant' : 'desert' } });
    const stay = () => ({ state: { biome: 'verdant' } });
    const moved = await run({}, 90, travel), stayed = await run({}, 90, stay);
    const arrived = (r) => piece(r, 'sand').length > 0;
    claim('the music follows you to a new land', arrived(moved) && piece(moved, 'fjord').length > 0, arrived(stayed),
      `fjord from ${piece(moved, 'fjord')[0]?.t.toFixed(0)} s, desert from ${piece(moved, 'sand')[0]?.t.toFixed(0)} s; staying put never plays it`);

    const keyed = piece(moved, 'sand').filter((s) => s.position > 1);
    claim('the generated notes take the key of the piece', keyed.length > 0 && keyed.every((s) => s.tonic === 55),
      piece(stayed, 'fjord').every((s) => s.tonic === 55), `tonic ${keyed[0]?.tonic} in the desert piece, ${piece(stayed, 'fjord')[5]?.tonic} in the fjord piece`);

    const ride = (t) => ({ state: { biome: 'steppe', form: 'human', speed: t < 30 ? 0 : 18 } });
    const horse = await run({ music: 'steppe' }, 45, ride);
    const pulse = (from, to) => horse.seen.filter((s) => s.t > from && s.t < to).at(-1)?.layers?.pulse;
    claim('drums arrive at a gallop', pulse(20, 29) < 0.2 && pulse(35, 44) > 0.9, pulse(20, 29) > 0.9,
      `pulse ${pulse(20, 29)} standing, ${pulse(35, 44)} galloping`);

    const quiet = await run({ solo: 'music', music: 'fjord' }, 40, still);
    const none = await run({ solo: 'music', musicBase: '/nowhere/' }, 40, still);
    claim('without the recordings the generated score carries on', none.rms > 1e-4 && none.seen.every((s) => s.off && !s.piece),
      quiet.seen.every((s) => s.off), `level ${none.rms.toFixed(4)} with no files, ${quiet.rms.toFixed(4)} with a piece`);

    const off = await run({ music: 'off' }, 20, still);
    claim("music: 'off' never fetches them", off.seen.every((s) => s.piece === undefined), quiet.seen.every((s) => s.piece === undefined), 'no player was made');

    const m = await evaluate("fetch('/assets/music/manifest.json').then((r) => r.json())");
    const whole = await run({}, 330, () => ({ state: { biome: 'steppe' } }));
    // The first playing only: it may well be heard again later in the run.
    const starts = whole.seen.findIndex((s) => s.piece === 'steppe');
    const stops = whole.seen.findIndex((s, i) => i > starts && !s.piece);
    const heard = whole.seen.slice(starts, stops);
    const ends = heard.at(-1).t;
    const span = (from, to) => whole.seen.filter((s) => s.t > from && s.t < to);
    const rested = span(ends + 1, ends + 69);
    claim('a piece ends by itself, then leaves a long quiet', Math.abs(ends - heard[0].t - m.pieces.steppe.seconds) < 1.5
      && rested.length > 600 && rested.every((s) => !s.piece && s.sources === 0),
      span(60, 120).every((s) => !s.piece),
      `heard ${heard[0].t.toFixed(0)} s to ${ends.toFixed(0)} s of a ${m.pieces.steppe.seconds.toFixed(0)} s piece, nothing for the next 69 s`);

    const hush = span(ends + 2, ends + 12), back = span(ends + 20, ends + 69);
    claim('the generated score takes up again, in the land key', back.some((s) => s.voices > 0) && back.at(-1).tonic !== 60,
      heard.at(-20).tonic !== 60,
      `tonic ${heard.at(-20).tonic} in the piece, ${back.at(-1).tonic} after; ${Math.max(...hush.map((s) => s.voices))} voices in the first quiet, ${Math.max(...back.map((s) => s.voices))} later`);

    const roam = (t) => ({ state: { biome: t > 60 && t < 120 ? 'desert' : 'verdant' } });
    const there = await run({}, 170, roam);
    const again = there.seen.find((s) => s.t > 100 && s.piece === 'fjord' && s.position !== null);
    claim('coming back, a piece is taken up where it was left', !!again && again.position >= 29,
      piece(there, 'fjord').find((s) => s.position !== null).position >= 29,
      `first heard from the top; on return from ${again?.position.toFixed(0)} s`);

    // The frame loop stops (no updates) for 50 s in the middle of a piece.
    const stall = await evaluate(`(${drive})({ music: 'fjord' }, 110, ${JSON.stringify(((t) => ({ skip: t > 20 && t < 70 })).toString())})`);
    const before = stall.seen.filter((s) => s.t < 20).at(-1), after = stall.seen.filter((s) => s.t > 75);
    claim('after the frame loop stalls the piece is picked up again', after.every((s) => s.piece === 'fjord' && s.sources > 0)
      && after[0].position > before.position + 50, stall.seen.filter((s) => s.t > 25 && s.t < 65).length > 0,
      `at ${before.position.toFixed(0)} s before, ${after[0].position.toFixed(0)} s after`);

    // The one expected complaint is the browser's own, for the folder that is not there.
    const errors = logs.filter((l) => /^(exception|error|warning)/.test(l) && !l.includes('nowhere'));
    claim('no page errors', errors.length === 0, false, errors.slice(0, 3).join(' | ') || 'none');
  });
} finally {
  await server.close();
}
process.exit(results.every(Boolean) ? 0 : 1);
