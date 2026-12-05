// Trust checks: the places where the game told the player one thing and did another.
// Stepped runs in the real page. Each row has a control that breaks one thing and must fail.
//   node tools/trust-check.mjs [--root DIR]     DIR: another copy of the game to judge instead
import { resolve } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const at = process.argv.indexOf('--root');
// Everything a row reads (the page, its words, the README) comes from this copy, over the server.
const ROOT = at > 0 ? resolve(process.argv[at + 1]) : undefined;
const SEED = 42;
// A hillside in world 42, well inland: dry ground under a bird that comes down from here.
const HILL = { x: -400, z: 6000, yaw: 0 };
console.log(`world ${SEED}${ROOT ? `, judging ${ROOT}` : ''}`);

const results = [];
const row = (name, passed, control, detail) => {
  const ok = passed && !control;
  results.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}  ${detail}${control ? '  (the control also passed, so this row is broken)' : ''}`);
};

const server = await startServer({ quiet: true, root: ROOT });
// A fresh page for each run, so nothing one run did is left for the next.
async function session(run) {
  return withPage({ width: 960, height: 540 }, async (page) => {
    await page.send('Page.navigate', { url: `${server.url}index.html?seed=${SEED}&paused=1` });
    await page.waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    return run(page);
  });
}
const inPage = (fn, ...args) => `(${fn})(${args.map((a) => JSON.stringify(a)).join(', ')})`;

// Runs in the page. A bird `agl` metres over the hill, the eye open on it (or not) with its
// attention at `a0`, and F pressed (or not). Ticks until hooves touch, or the bird is taken.
// With `pullAt`, F is pressed a second time that many ticks in, and the run stops soon after.
function descend({ hill, agl, eye, a0, press, pullAt = -1 }) {
  const F = __fernweh, D = F.debug, m = D.mystery, t = D.traveller;
  F.teleport({ ...hill, y: 900, pitch: 0, speed: 45 });
  const ground = D.land.heightAt(hill.x, hill.z);
  F.teleport({ ...hill, y: ground + agl, pitch: 0, speed: 45 });
  F.tick(2);
  if (eye) {
    F.visit('watching');
    m.t = 5;                        // past the few seconds' grace while the lid lifts
    m.attention = a0;
  }
  const shown = () => document.getElementById('prompt').dataset.text || '';
  const r = { ground, rain: D.living.weather.rain, highest: eye ? a0 : 0, taken: -1, landed: -1, down: 0, pullOut: 0, anyF: 0, said: {}, trace: [] };
  if (press) F.input.tap('transform');
  for (let i = 0; i < 3600; i++) {
    if (i === pullAt) F.input.tap('transform');
    F.tick(1);
    // On hooves the count is the horse's own (a trot is seen), so the measure ends here.
    if (t.form === 'human') { r.landed = i + 1; break; }
    r.highest = Math.max(r.highest, m.attention);
    if (pullAt >= 0) r.trace.push(m.attention);
    if (t.caught && r.taken < 0) r.taken = i + 1;
    if (r.taken >= 0 || (pullAt >= 0 && i >= pullAt)) break;
    // Still on the way down: what is the player being told?
    if (t.swoop || t.form === 'landing') {
      const line = shown();
      r.down++;
      r.said[line] = (r.said[line] || 0) + 1;
      if (line.includes('pull out')) r.pullOut++;
      if (line.includes('F —')) r.anyF++;
    }
  }
  return r;
}

// Runs in the page. On hooves by the Sleeper's head, where a call is heard: what the game
// shows asleep, stirring, stirring with the eye on a walking horse, and stirring from too far off.
function byTheSleeper() {
  const F = __fernweh, D = F.debug, s = D.sleeper, m = D.mystery, t = D.traveller;
  const [x, z] = s.survey.call;
  const stand = (east) => {
    F.walk({ x: x + east, z });
    F.tick(2);
    const b = t.body();
    return { shown: document.getElementById('prompt').dataset.text || '', own: s.prompt(b), form: b.form, phase: s.state.phase, off: Math.hypot(b.x - x, b.z - z) };
  };
  const asleep = stand(0);
  s.force('stirring');
  const stirring = stand(0);
  const far = stand(90);
  stand(0);
  F.visit('watching');
  m.t = 5;
  m.attention = 0.3;
  F.input.hold('up');
  F.tick(60);
  const watched = { shown: document.getElementById('prompt').dataset.text || '', own: s.prompt(t.body()), speed: t.body().speed };
  F.input.releaseAll();
  return { asleep, stirring, far, watched };
}

// Runs in the page. A low bird over the hill presses F with one key held (or none) and keeps
// it held: the speed as the hooves touch and a second later, from each speed. Then once more
// with nothing of the bird's speed handed on to the hooves, which is the control.
function landings({ hill, speeds }) {
  const F = __fernweh, D = F.debug, t = D.traveller;
  const KEYS = { Shift: 'dive', W: 'up', S: 'down', 'no key': null };
  const low = (speed) => {
    F.input.releaseAll();
    F.teleport({ ...hill, y: 900, pitch: 0, speed });
    F.teleport({ ...hill, y: D.land.heightAt(hill.x, hill.z) + 20, pitch: 0, speed });
  };
  // First the hint itself, as a slow low bird that has never changed shape is shown it.
  low(30);
  F.tick(2);
  const prompt = document.getElementById('prompt').dataset.text || '';
  const help = document.getElementById('keys').textContent;
  const land = (from, key) => {
    low(from);
    if (KEYS[key]) F.input.hold(KEYS[key]);
    F.input.tap('transform');
    F.tick(1);
    // Straight into the last glide at the speed asked for, not by way of a swoop that changes it.
    const direct = t.form === 'landing' && Math.abs(t.landing.speed0 - from) < 0.5;
    for (let i = 0; i < 1200 && t.form !== 'human'; i++) F.tick(1);
    const touch = t.body().speed;
    F.tick(120);
    return { direct: direct && t.form === 'human', touch, after: t.body().speed };
  };
  const table = {}, bare = {};
  for (const key of Object.keys(KEYS)) table[key] = speeds.map((from) => land(from, key));
  t.handoff = false;
  for (const key of Object.keys(KEYS)) bare[key] = land(speeds[1], key);
  t.handoff = true;
  F.input.releaseAll();
  return { prompt, help, table, bare };
}

// Runs in the page. Renders one stem of the real audio engine offline, with or without one
// event sent at `at` seconds (and a hush from then on, if asked), and returns how loud it was
// before that and well into it, and when a recorded piece was first taken up.
async function heard({ options, event, at, seconds, hush = 0 }) {
  const { createAudio } = await import('/src/audio/audio.js');
  const ctx = new OfflineAudioContext(2, 44100 * seconds, 44100);
  const audio = createAudio({ context: ctx, seed: 7, ...options });
  await audio.start();
  await audio.settled();
  let sent = false, began = null;
  for (let i = 1; i * 0.1 < seconds - 0.2; i++) {
    ctx.suspend(i * 0.1).then(async () => {
      const t = i * 0.1;
      audio.update({ speed: 50, height: 400, agl: 150, timeOfDay: 10, sunElevation: 0.6, biome: 'verdant', title: false, form: 'bird', hush: t >= at ? hush : 0 }, 0.1);
      if (event && !sent && t >= at) { sent = true; audio.event(...event); }
      await audio.settled();
      if (began === null && audio._debug().song?.piece) began = t;
      ctx.resume();
    });
  }
  const x = (await ctx.startRendering()).getChannelData(0);
  const rms = (from, to) => {
    if (from < 0) return null;
    let e = 0;
    for (let k = Math.round(from * 44100); k < Math.round(to * 44100); k++) e += x[k] * x[k];
    return Math.sqrt(e / ((to - from) * 44100));
  };
  // The hall rings for 4.6 s, so the second window starts 6 s into the event.
  return { before: rms(at - 6, at - 0.5), during: rms(at + 6, at + 12.5), began };
}

// Runs in the page. The same frame three ways: as the page draws it, with the final pass as it
// was when it declared a droplets value it never read, and with a final pass that does read
// one (the control). Also whether the page's own post sources still name it.
async function droplets() {
  const F = __fernweh, r = F.debug.renderer, post = r.post;
  const { program } = await import('/src/gl/gl.js');
  const { FINAL_FS } = await import('/src/shaders/post.js');
  const text = async (path) => (await fetch(path)).text();
  const named = [(await text('/src/shaders/post.js')), (await text('/src/render/post.js'))].filter((s) => s.includes('uDroplets')).length;
  // The same seed, hour and place, from the same first frame of the same history.
  const frame = () => { r.frameCount = 0; r.resetHistory(); return F.capture(12); };
  const served = frame(), again = frame();
  const declared = FINAL_FS.includes('uDroplets') ? FINAL_FS : FINAL_FS.replace('uniform float uFrame;', 'uniform float uFrame;\nuniform float uDroplets;');
  post.programs.final = program(r.gl, 'final-as-it-was', null, declared);
  const before = frame();
  const reads = program(r.gl, 'final-reading-it', null, declared.replace('out_ *= uFade;', 'out_ *= uFade * (1.0 - uDroplets);'));
  const pass = post.pass.bind(post);
  post.pass = (slot, prog, uniforms) => pass(slot, prog, prog === reads ? { ...uniforms, uDroplets: 0.25 } : uniforms);
  post.programs.final = reads;
  const wet = frame();
  return { named, steady: served === again, same: served === before, control: served === wet, bytes: served.length };
}

// Runs in the page. The compass drawn through a full turn with three unfound places on it, two
// of them on nearly one bearing, and every distance it writes noted with the room it takes.
function compassLabels() {
  const ui = __fernweh.debug.ui, c = document.getElementById('compass'), g = c.getContext('2d');
  const NEAR = 0.5, FAR = 0.53;
  const marks = [
    { kind: 'arch', found: false, distance: 1240, bearing: NEAR },
    { kind: 'stone', found: false, distance: 3460, bearing: FAR },
    { kind: 'tree', found: false, distance: 2210, bearing: 1.4 },
  ];
  const written = [];
  const fillText = g.fillText.bind(g);
  g.fillText = (text, x, y) => {
    if (/ km$/.test(text)) written.push({ text, x, half: g.measureText(text).width / 2 });
    fillText(text, x, y);
  };
  // Where the compass puts a bearing, as src/ui/ui.js does: 0.9π across its width.
  const w = c.width;
  const middle = (bearing, yaw) => Math.abs((Math.atan2(Math.sin(bearing - yaw), Math.cos(bearing - yaw)) / (Math.PI * 0.9)) * w) < 34;
  const r = { turn: 720, touching: 0, worst: 0, due: 0, nearer: 0, times: { '1.2 km': 0, '3.5 km': 0, '2.2 km': 0 } };
  for (let i = 0; i < r.turn; i++) {
    const yaw = (i / r.turn) * Math.PI * 2;
    written.length = 0;
    ui.frame({ yaw, marks, height: 100, speed: 40, quiet: false });
    for (const l of written) r.times[l.text]++;
    for (let a = 0; a < written.length; a++) {
      for (let b = a + 1; b < written.length; b++) {
        const over = written[a].half + written[b].half - Math.abs(written[a].x - written[b].x);
        if (over > 0) { r.touching++; r.worst = Math.max(r.worst, over); }
      }
    }
    // Both of the close pair near enough the middle to be given a distance.
    if (middle(NEAR, yaw) && middle(FAR, yaw)) {
      r.due++;
      if (written.length === 1 && written[0].text === '1.2 km') r.nearer++;
    }
  }
  delete g.fillText;
  return r;
}

// Runs in the page. How far the world gets in 120 ticks under the help sheet, and in 120 with
// it shut: the bird, the clock, and every animal (a sum over where they all stand, so not in
// metres). F is pressed while the sheet is open, to see that the press is not kept for when it
// closes. And what the game last told the sound (true holds it down, quiet and muffled) under
// the help sheet, once it is shut, and under the journal.
function underHelp() {
  const F = __fernweh, D = F.debug, t = D.traveller;
  const world = () => {
    const b = t.body();
    let herd = 0;
    for (const c of D.living.life.creatures) herd += c.x * 3 + c.z * 7;
    return { pos: [...b.pos], yaw: b.yaw, hours: D.clock.hours, herd };
  };
  const moved = (a, b) => ({ bird: Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]), minutes: (b.hours - a.hours) * 60, herd: Math.abs(b.herd - a.herd) });
  const told = [], tell = D.audio.setPaused;
  D.audio.setPaused = (p) => { told.push(!!p); return tell(p); };
  const held = () => (told.length ? told[told.length - 1] : null);
  F.tick(60);
  F.openSheet('help');
  const open = !document.getElementById('keys').hidden;
  const a = world();
  F.input.tap('transform');
  F.tick(120);
  const b = world();
  const sound = { help: held() };
  F.openSheet(null);
  F.tick(1);
  sound.shut = held();
  const kept = t.form !== 'bird' || !!t.swoop;
  const c = world();
  F.tick(120);
  const shut = moved(c, world());
  F.openSheet('journal');
  F.tick(1);
  sound.journal = held();
  F.openSheet(null);
  D.audio.setPaused = tell;
  return { open, still: moved(a, b), kept, shut, sound };
}

// Runs in the page. A bird low over the hill is asked to set down. Is that line still up once
// the help sheet is open over a world that no longer moves, and is it back when the sheet shuts?
function lineUnderHelp({ hill }) {
  const F = __fernweh, D = F.debug;
  F.teleport({ ...hill, y: 900, pitch: 0, speed: 45 });
  const ground = D.land.heightAt(hill.x, hill.z);
  F.teleport({ ...hill, y: ground + 25, pitch: 0, speed: 45 });
  F.tick(6);
  const el = document.getElementById('prompt');
  const line = () => (el.classList.contains('show') ? el.dataset.text : '');
  const before = line();
  F.openSheet('help');
  F.tick(6);
  const under = line();
  F.openSheet(null);
  F.tick(2);
  return { before, under, after: line() };
}

// Runs in the page. The sun's shadows at mid-morning as the renderer draws them: how strong it
// makes them (0 leaves them out) and how many of its three maps it draws over eight frames. For
// a horse standing at `place`, or with `over`, for a bird that many metres above the ground there.
function shadowsAt({ place, over }) {
  const F = __fernweh, D = F.debug, sh = D.renderer.shadows;
  const real = sh.render.bind(sh);
  let strength = 0, drawn = 0;
  sh.render = (...a) => { const u = real(...a); strength = u.uSunReach[3]; drawn += sh.stats.drawn; return u; };
  // The land is only known once the traveller is there, so go first and ask its height after.
  if (over === null) F.walk({ x: place.x, z: place.z, heading: 0 });
  else F.teleport({ x: place.x, z: place.z, yaw: 0, y: 2500, pitch: 0, speed: 45 });
  const ground = D.land.heightAt(place.x, place.z);
  if (over !== null) F.teleport({ x: place.x, z: place.z, yaw: 0, y: ground + over, pitch: 0, speed: 45 });
  F.setTime(10);
  F.tick(4);
  drawn = 0;
  F.capture(8);
  sh.render = real;
  const body = D.traveller.body();
  return { ground, above: D.camera.pos[1] - D.land.heightAt(D.camera.pos[0], D.camera.pos[2]), form: body.form, strength, drawn };
}

try {
  // ---- 1. The eye, and a bird that is doing what it asks.
  // At 0.17 a second a flying bird at 0.5 is taken in under three seconds; the way down from
  // 300 m takes about nine.
  const A0 = 0.5, AGL = 300;
  const fall = (extra) => session(({ evaluate }) => evaluate(inPage(descend, { hill: HILL, agl: AGL, eye: true, a0: A0, press: true, ...extra })));
  const obeying = await fall();
  const flying = await fall({ press: false });
  const unwatched = await fall({ eye: false });
  const lines = (r) => Object.entries(r.said).map(([line, n]) => `"${line}" for ${n}`).join(', ') || 'nothing';
  row('a bird coming down to land under the eye is not counted',
    obeying.landed > 0 && obeying.taken < 0 && obeying.highest <= A0 && obeying.ground > 1 && obeying.rain === 0,
    flying.taken < 0,
    `attention ${A0} went no higher than ${obeying.highest.toFixed(3)} (bar ${A0}); ${obeying.taken > 0 ? `taken at tick ${obeying.taken}` : `on hooves at tick ${obeying.landed}, not taken`}; control: the same bird flying on is ${flying.taken > 0 ? `taken at tick ${flying.taken}` : 'not taken'}`);
  row('on the way down under the eye, no line asks for F',
    obeying.down > 0 && obeying.anyF === 0,
    unwatched.pullOut === 0,
    `over ${obeying.down} ticks coming down: ${lines(obeying)} (${obeying.pullOut} say "pull out", bar 0); control: with no eye, ${lines(unwatched)}`);

  const PULL = 240;
  const pulled = await fall({ pullAt: PULL });
  const held = pulled.trace[PULL - 2] - A0, stayed = pulled.trace[PULL - 1] - pulled.trace[PULL - 2], after = pulled.trace[PULL] - pulled.trace[PULL - 1];
  row('pulling out of the swoop is counted again at once',
    pulled.trace.length === PULL + 1 && held === 0 && after > 0.001,
    stayed > 0.001,
    `held for ${PULL - 1} ticks coming down (rose ${held.toFixed(4)}, bar 0), then F: attention rose ${after.toFixed(4)} in that tick (0.17 a second is 0.0014); control: the tick before, still coming down, it rose ${stayed.toFixed(4)}`);

  // ---- 2. The Sleeper's own line, where a call would wake it.
  const CALL = 'R (hold) — call';
  const giant = await session(({ evaluate }) => evaluate(inPage(byTheSleeper)));
  const { asleep, stirring, far, watched } = giant;
  row('the Sleeper, stirring, asks hooves by its head to call',
    stirring.form === 'human' && stirring.phase === 'stirring' && stirring.off < 60 && stirring.own === CALL && stirring.shown === CALL
      && watched.own === CALL && watched.shown === 'Be still',
    asleep.shown === CALL || far.shown === CALL,
    `stirring, ${stirring.off.toFixed(0)} m from the place (bar 60): shown "${stirring.shown}" (bar "${CALL}"); with the eye on a horse walking there at ${watched.speed.toFixed(1)} m/s, danger first: "${watched.shown}"; control: asleep "${asleep.shown}", stirring but ${far.off.toFixed(0)} m off "${far.shown}"`);

  // ---- 3. Which key keeps your speed as you set down, and whether the words name it.
  const SPEEDS = [30, 60, 100];
  const set = await session(async ({ evaluate }) => ({
    ...await evaluate(inPage(landings, { hill: HILL, speeds: SPEEDS })),
    readme: await evaluate(`fetch('/README.md').then((r) => r.text())`),
  }));
  const keys = Object.keys(set.table);
  // The key that leaves the most speed a second after the touch.
  const most = (cells) => keys.reduce((a, b) => (cells[b].after > cells[a].after ? b : a));
  const kept = SPEEDS.map((_, i) => most(Object.fromEntries(keys.map((k) => [k, set.table[k][i]]))));
  const named = (text) => text.match(/hold (\w+) to (?:keep|run on with) your speed/i)?.[1] ?? 'no key';
  const words = { 'the prompt': named(set.prompt), 'the help sheet': named(set.help), 'the README': named(set.readme) };
  const direct = keys.every((k) => set.table[k].every((c) => c.direct));
  const list = (pick) => keys.map((k) => `${k} ${set.table[k].map((c) => pick(c).toFixed(1)).join(' / ')}`).join(', ');
  row('the landing hint names the key that keeps your speed',
    direct && kept.every((k) => k === kept[0]) && Object.values(words).every((k) => k === kept[0]),
    most(set.bare) === kept[0],
    `m/s a second after landing from ${SPEEDS.join(' / ')}: ${list((c) => c.after)} (as the hooves touch: ${list((c) => c.touch)}); ${kept[0]} keeps the most; `
      + `${Object.entries(words).map(([where, k]) => `${where} names ${k}`).join(', ')} (bar ${kept[0]}); control: with no speed handed on, ${most(set.bare)} keeps the most (${keys.map((k) => `${k} ${set.bare[k].after.toFixed(1)}`).join(', ')})`);

  // ---- 4. One duck of the music is one duck.
  // The Sleeper's waking call asks the world down to 0.35 for 13 s (src/audio/giant.js): the
  // deepest long duck the game makes. Each stem is rendered twice, with the call and without,
  // and the two compared over the same seconds of the same sound. The control adds a hush as
  // deep, which the music does turn itself down for: twice down must not read as once.
  const DUCK = 0.35, BAR = 0.03, WAKING = ['giant', { what: 'wake', distance: 400, pan: 0 }];
  const duck = await withPage({ width: 320, height: 200 }, async ({ send, evaluate, waitFor }) => {
    await send('Page.navigate', { url: `${server.url}assets/music/manifest.json` });
    await waitFor('document.readyState === "complete"', 'page');
    const run = (options, event, more) => evaluate(inPage(heard, { options, event, at: 14, seconds: 28, ...more }));
    const level = async (options, hush = 0) => {
      const plain = await run(options, null), called = await run(options, WAKING, { hush });
      return { before: called.before / plain.before, during: called.during / plain.during };
    };
    const piece = { solo: 'music', music: 'fjord' };
    return {
      world: await level({ solo: 'env', music: 'off' }),
      music: await level(piece),
      hushed: await level(piece, 1 - DUCK),
      // A piece that is due at once still waits out a call sent at 0.1 s, as it always has.
      free: (await run(piece, null, { at: 0.1, seconds: 16 })).began,
      waits: (await run(piece, WAKING, { at: 0.1, seconds: 16 })).began,
    };
  });
  const near = (v, want) => Math.abs(v - want) <= BAR;
  row('a duck turns the music down once, as far as the world',
    near(duck.music.during, DUCK) && near(duck.world.during, DUCK) && near(duck.music.before, 1) && near(duck.world.before, 1)
      && duck.free !== null && duck.free < 1 && duck.waits > 13.05,
    near(duck.hushed.during, DUCK),
    `in the Sleeper's waking call the world is at ${duck.world.during.toFixed(3)} of itself and the music at ${duck.music.during.toFixed(3)} (bar ${DUCK} ± ${BAR} each; before the call ${duck.world.before.toFixed(3)} and ${duck.music.before.toFixed(3)}); `
      + `a piece due at ${duck.free === null ? 'no time' : `${duck.free.toFixed(1)} s`} is taken up at ${duck.waits === null ? 'no time' : `${duck.waits.toFixed(1)} s`} under the call (bar: not before it ends at 13.1 s); `
      + `control: with a hush as deep on top, which the music turns itself down for, the music is at ${duck.hushed.during.toFixed(3)}`);

  // ---- 5. A value the final pass was handed and never read.
  const drops = await session(({ evaluate }) => evaluate(inPage(droplets)));
  row('the final pass names no droplets it never reads, and the picture is the same without',
    drops.named === 0 && drops.steady && drops.same,
    drops.control,
    `uDroplets is named in ${drops.named} of the 2 post sources (bar 0); the frame with it declared again, as it was, is ${drops.same ? 'the same' : 'different'} pixel for pixel (drawn twice as served: ${drops.steady ? 'the same' : 'different'}); control: a final pass that reads it gives ${drops.control ? 'the same' : 'a different'} frame`);

  // ---- 6. Two places on nearly one bearing, and the distances written under them.
  const needle = await session(({ evaluate }) => evaluate(inPage(compassLabels)));
  row('no two distances on the compass are written over each other',
    needle.touching === 0 && needle.nearer === needle.due && Object.values(needle.times).every((n) => n > 0),
    needle.due === 0,
    `through a full turn in ${needle.turn} steps, with places 1.2 km and 3.5 km off on bearings 0.03 apart: ${needle.touching} frames with two distances touching (bar 0${needle.touching ? `, worst by ${needle.worst.toFixed(1)} px` : ''}); `
      + `of the ${needle.due} frames where both were due one, the nearer alone was written in ${needle.nearer}; each still written at some heading (${Object.entries(needle.times).map(([text, n]) => `${text} in ${n}`).join(', ')}); control: frames where both were due, ${needle.due} (0 would prove nothing)`);

  // ---- 7. The help sheet holds the world still and the sound down, as the journal does.
  const help = await session(({ evaluate }) => evaluate(inPage(underHelp)));
  const asked = await session(({ evaluate }) => evaluate(inPage(lineUnderHelp, { hill: HILL })));
  const went = (m) => `the bird ${m.bird.toFixed(2)} m, the clock ${m.minutes.toFixed(3)} min, the animals ${m.herd.toFixed(2)}`;
  const says = (v) => (v === null ? 'told nothing' : v ? 'held down' : 'let go');
  row('with the help sheet open, 120 ticks move nothing, and the sound is held as under the journal',
    help.open && help.still.bird === 0 && help.still.minutes === 0 && help.still.herd === 0 && !help.kept
      && help.sound.help === true && help.sound.journal === true && help.sound.shut === false
      && asked.under === '' && asked.after === asked.before,
    help.shut.bird === 0 || help.shut.minutes === 0 || help.sound.shut !== false || asked.before === '',
    `under the sheet: ${went(help.still)} (bar 0 each); an F pressed under it ${help.kept ? 'set the bird down when it closed' : 'was not kept for when it closed'}; `
      + `the sound under it is ${says(help.sound.help)}, under the journal ${says(help.sound.journal)} (bar: held down under both); `
      + `a bird low over land is asked "${asked.before}"; under the sheet the line reads "${asked.under}" (bar: nothing) and with it shut "${asked.after}" (bar: the same again); `
      + `control: the next 120 ticks with it shut, ${went(help.shut)}, and the sound ${says(help.sound.shut)}`);

  // ---- 8. Shadows on high ground. They are left out when the eye is far above the ground,
  // and that was measured from the sea, so ground 900 m up had none.
  const HIGH = { x: 8400, z: 1800 };
  const sun = (place, over = null) => session(({ evaluate }) => evaluate(inPage(shadowsAt, { place, over })));
  const upland = await sun(HIGH), lowland = await sun(HILL), aloft = await sun(HIGH, 1200);
  const lit = (r) => `strength ${r.strength.toFixed(2)}, ${r.drawn} maps drawn in 8 frames`;
  row('a horse on high ground has its shadow, as on low ground',
    upland.ground > 900 && upland.form === 'human' && upland.strength > 0 && upland.drawn > 0 && lowland.strength > 0 && lowland.drawn > 0,
    aloft.above < 900 || aloft.strength > 0 || aloft.drawn > 0,
    `at mid-morning, on ground ${upland.ground.toFixed(0)} m up (bar over 900): ${lit(upland)} (bar above 0 each); on ground ${lowland.ground.toFixed(0)} m up: ${lit(lowland)}; `
      + `control: with the eye ${aloft.above.toFixed(0)} m over that high ground, where they are rightly left out: ${lit(aloft)}`);
} finally {
  await server.close();
}
console.log(`${results.filter(Boolean).length}/${results.length} rows ok`);
if (results.some((ok) => !ok)) process.exitCode = 1;
