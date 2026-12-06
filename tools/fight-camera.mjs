// The fight camera (src/sim/camera.js): in a fight the view leans to keep the other wizard in the
// picture. Does it, does it give way, and does it leave everything else alone. Nine rows.
//   node tools/fight-camera.mjs [--root checkout] [--base checkout] [--spawn-base pr-base-checkout] [--control nolean | snap | aside | nudge | look]
// --root is the build that is judged. --base is a build from before the lean, and row 6 needs it:
// the same minute with no fight is driven in both and every number of the camera must be the same.
// Without --base row 6 is not judged and the run does not pass. --spawn-base separately compares
// the live spawn, camera traces and fight outcomes with a PR base that already has the fight camera.
//
// Everything is stepped. Every scene is run twice from a page of its own, once as it is and once
// with the lean switched off (camera.framing = false). The fight is the same fight tick for tick
// (row 5 says so), so the angle between the two views on a tick is the lean as the screen has it.
// Nothing here asks the camera how far it leans. On a build from before the lean the switch does
// nothing and the two runs are one: rows 1, 2, 7 and 9 fail there on what they measure, and rows 5
// and 8 fail because neither will pass with no lean there to be judged.
//
// A control breaks one thing and runs only the rows that must then fail; it exits 0 only if they do.
//   nolean  the lean is off in both runs                                         rows 1, 2, 7, 9
//   snap    the lean is dropped for one tick in every sixty, so it jumps         rows 4, 8
//   aside   a hand holds the eye far round to one side (camera.look)             row 3
//   nudge   in one of the two runs the rival is set down again 1 mm aside, once  row 5
//   look    in one of the two builds the eye is turned 0.01 rad for a second     row 6
// The animals are held off through life.mercy, as tools/duel-check.mjs holds them off.
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';
import { DUEL_START } from './duel-start.mjs';

const arg = (k, d = null) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const control = arg('--control');
const BREAKS = { nolean: [1, 2, 7, 9], snap: [4, 8], aside: [3], nudge: [5], look: [6] };
if (control && !BREAKS[control]) throw new Error(`no such control: ${control}`);
const wanted = (...rows) => !control || rows.some((n) => BREAKS[control].includes(n));
// The look control needs two builds to tell apart, and the build under judgment will do for both.
const twice = arg('--base') !== null || control === 'look';

const GAME = 'index.html?seed=42&paused=1&quality=1&compass=0&mode=fly';
const DUEL = '&hunt=a&duel=1';
const W = 1280, H = 720, HZ = 120;
// The camera's own limits, as src/sim/camera.js names them: the judge holds it to these numbers
// whatever the build says of itself.
const LEAN = 0.3, LEAN_RATE = 0.5, LEAN_CALM = 0.6;
const TURN = 1.6;          // rad/s: the fastest the whole view may turn in a fight
// The bars. Rows 1 and 2 were set a floor and a target: the middle 70% for 65% of ticks and 75%,
// in view for 93% and 95%, the stoop for 45% and 60%. In the middle and in the stoop the bar is
// the target. In view it is the floor: the last ticks are the rival going by abeam, more than 60
// degrees off the middle of the view. A lean of LEAN that arrived at once would show it for 94.9%
// of them, and a view that swung round after it further than that would no longer be yours.
const BAR = { middle: 75, seen: 93, stoop: 60 };
const SETTLED = 0.1;       // rad: the least the view leans for a rival 120 m ahead and 30 degrees to one side
const GONE = 300;          // ticks from the rival going behind you until the lean is nothing at all
const AWAY = 180;          // ticks into a hard turn away from the rival by which a tenth of the lean is left: the turn takes
                           // the first half second to show in the view at all
// The lean turns the view level: with nothing shaking it the horizon is where it was, to the
// rounding of the sums. At speed the game lays a shake over the view, along the view's own right
// and up, and over a view that points elsewhere the same shake tips the horizon a hair
// differently. (It tips it 0.0003 rad with no lean at all.)
const TIPPED = { still: 1e-9, shaken: 1e-3 };

// In the page: what the rows share. One tick is 1/120 s, and every loop over ticks runs here.
function kit() {
  const F = window.__fernweh, D = F.hunt?.duel, land = F.debug.land, camera = F.debug.camera, traveller = F.debug.traveller;
  if (D) F.debug.living.life.mercy = 1e9;
  const canvas = document.querySelector('canvas');
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const over = ['won', 'lost', 'draw'];
  const b64 = (u) => {
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  };
  // Where a point is in the picture: -1 to 1 across and up, and how far in front.
  const where = (p) => {
    const c = camera.sample(1), d = [p[0] - c.pos[0], p[1] - c.pos[1], p[2] - c.pos[2]];
    const z = dot(d, c.forward), t = Math.tan(c.fov / 2);
    return { x: dot(d, c.right) / (z * t * canvas.width / canvas.height), y: dot(d, c.up) / (z * t), z };
  };
  // What the camera is told on a tick: whether there is another wizard, and what it is doing.
  const PHASE = { climb: 1, stoop: 2, break: 3 };
  const told = () => {
    const b = D?.wizards[1];
    return D && D.on && b.shown && D.state === 'fighting' ? 1 | ((PHASE[b.phase] || 0) << 1) : 0;
  };
  // The camera's numbers, ten to a tick (where it is, which way it looks, its up, how wide it
  // sees), and beside them what it had been told.
  const tape = (ticks) => {
    const a = new Float64Array(ticks * 10), said = new Uint8Array(ticks);
    let n = 0;
    return {
      get ticks() { return n; },
      keep() {
        const c = camera.sample(1);
        said[n] = told();
        a.set([c.pos[0], c.pos[1], c.pos[2], c.forward[0], c.forward[1], c.forward[2], c.up[0], c.up[1], c.up[2], c.fov], 10 * n++);
      },
      pack: () => ({ cam: b64(new Uint8Array(a.buffer, 0, n * 80)), told: b64(said.subarray(0, n)) }),
    };
  };
  const places = () => JSON.stringify(D.wizards.map((z) => z.pos));

  window.J = {
    // One fight from a fresh start, as tools/duel-check.mjs starts one: who sits where, you 300 m
    // over the ground at cruise, the rival set down anew. It runs until it ends or `max` ticks are
    // up, then `more` ticks on, and looks through the camera after every tick. `drawn` draws every
    // second tick as play does (the ground under the wizards is read back about the eye as it is
    // drawn, and that is the one way an eye could reach a fight). `wide` is the view from afar.
    fight(you, rival, max, more, { lean = true, drawn = false, wide = false, control = null } = {}) {
      const cam = tape(max + more + 2);
      camera.framing = lean;
      while (wide && camera.mode !== 'wide') camera.cycle();
      // The tape starts before there is any fight, so that the other wizard's coming is on it.
      cam.keep();
      F.tick(1);
      cam.keep();
      D.drive(0, you);
      D.drive(1, rival);
      const p = D.wizards[0];
      D.place(0, { pos: [p.pos[0], land.surfaceAt(p.pos[0], p.pos[2]) + 300, p.pos[2]], yaw: p.yaw, pitch: 0, speed: 43 });
      D.reset();
      if (control === 'aside') camera.look[0] = 1.2;
      const from = D.events.length;
      const n = { near: 0, seen: 0, middle: 0, stoop: 0, stoopMiddle: 0, judged: 0, out: 0, across: 0, down: 0, turn: 0 };
      let was = null, i = 0;
      const tick = () => {
        if (control === 'snap' && lean) camera.framing = i % 60 !== 0;
        if (control === 'nudge' && !lean && i === 600) {
          const b = D.wizards[1];
          D.place(1, { pos: [b.pos[0] + 0.001, b.pos[1], b.pos[2]], yaw: b.yaw, pitch: 0, speed: b.speed });
        }
        if (drawn && i % 2) F.step(1);
        else F.tick(1);
        cam.keep();
        i++;
        const [a, b] = D.wizards;
        if (b.shown && D.state === 'fighting') {
          const rel = [b.pos[0] - a.pos[0], b.pos[1] - a.pos[1], b.pos[2] - a.pos[2]];
          const ahead = Math.sin(a.yaw) * rel[0] - Math.cos(a.yaw) * rel[2] > 0;
          const r = where(b.pos), seen = r.z > 0 && Math.abs(r.x) < 1 && Math.abs(r.y) < 1, middle = r.z > 0 && Math.abs(r.x) < 0.7 && Math.abs(r.y) < 0.7;
          if (Math.hypot(...rel) < 300 && ahead) { n.near++; n.seen += seen; n.middle += middle; }
          if (b.phase === 'stoop' && ahead) { n.stoop++; n.stoopMiddle += middle; }
        }
        // Your bird and the turning of the view are judged on every tick the dark has not closed on.
        const f = camera.sample(1).forward;
        if (traveller.caught) was = null;
        else {
          const me = where(a.pos);
          n.judged++;
          if (!(me.z > 0 && Math.abs(me.x) < 0.5 && Math.abs(me.y) < 0.5)) n.out++;
          n.across = Math.max(n.across, Math.abs(me.x));
          n.down = Math.max(n.down, Math.abs(me.y));
          if (was) n.turn = Math.max(n.turn, Math.acos(Math.min(1, dot(f, was))) * 120);
          was = [...f];
        }
      };
      while (i < max && !over.includes(D.state)) tick();
      const ended = over.includes(D.state) ? i : null, end = places();
      const log = D.events.slice(from).map((e) => [e.tick, e.type, e.by ?? null, e.on ?? null, e.damage ?? null]);
      for (let j = 0; j < more; j++) tick();
      camera.framing = true;
      return { ...n, ended, state: D.state, log: JSON.stringify(log), end, rest: places(), ...cam.pack() };
    },

    // Rows 7 to 9: both seats idle, you 300 m over the ground, and the rival set down 120 m ahead
    // and 30 degrees to your right, flying as you fly. Then, in turn: the look-back key is held for
    // a second; camera.looking is set by hand for a second (the hunt, which owns it, sets it back at once); a
    // hand turns the eye itself (camera.look) and holds it for a second; you turn hard away from
    // the rival for a second and a half; the fight is switched off for two seconds, so that the camera is told
    // of no other wizard, and on again with the rival where it was; and the rival is set down 120 m
    // behind you. Between each the view is left 3 s to settle. `marks` says on which tick each began.
    yields(lean) {
      camera.framing = lean;
      D.reset();
      F.tick(1);
      D.drive(0, 'idle');
      D.drive(1, 'idle');
      const p = D.wizards[0];
      D.place(0, { pos: [p.pos[0], land.surfaceAt(p.pos[0], p.pos[2]) + 300, p.pos[2]], yaw: p.yaw, pitch: 0, speed: 43 });
      const put = (off) => {
        const a = D.wizards[0];
        D.place(1, { pos: [a.pos[0] + Math.sin(a.yaw + off) * 120, a.pos[1], a.pos[2] - Math.cos(a.yaw + off) * 120], yaw: a.yaw, pitch: 0, speed: a.speed });
      };
      const cam = tape(4000), marks = {};
      const run = (ticks, each) => { for (let i = 0; i < ticks; i++) { each?.(i); F.tick(1); cam.keep(); } };
      put(Math.PI / 6);
      run(360);
      marks.key = cam.ticks;
      F.input.hold('back');
      run(120);
      F.input.release('back');
      run(120);
      marks.told = cam.ticks;
      camera.looking = true;
      run(120);
      camera.looking = false;
      run(360);
      // A hand does not move the eye in no time: 0.3 rad round, at 1.5 rad a second.
      marks.hand = cam.ticks;
      run(120, (i) => { camera.look[0] = Math.min(0.3, (i + 1) * (1.5 / 120)); });
      camera.look[0] = 0;
      run(360);
      // You turn from it: the keys are yours for a second and a half, hard over to the left. Then
      // the rival is set down where it was to you, since you no longer fly the way you did.
      marks.away = cam.ticks;
      D.drive(0, 'hands');
      F.input.hold('left');
      run(180);
      F.input.release('left');
      D.drive(0, 'idle');
      put(Math.PI / 6);
      run(360);
      marks.gone = cam.ticks;
      D.on = false;
      run(240);
      marks.back = cam.ticks;
      D.on = true;
      put(Math.PI / 6);
      run(360);
      marks.behind = cam.ticks;
      put(Math.PI);
      run(600);
      camera.framing = true;
      return { marks, fought: D.state === 'fighting' && D.wizards[1].shown, ...cam.pack() };
    },

    // Row 6: a minute with no fight, driven by the keys: the bird, with turns, a climb and a dive,
    // from behind, through its own eyes and from afar; a landing; the horse at a gallop, from
    // behind and from the saddle; the wing again; a plunge into the bay and the dolphin; the title;
    // and a photograph. `seen` counts the ticks spent in each, so that an empty minute cannot pass.
    minute(control) {
      const cam = tape(16000), seen = {};
      const note = (k) => { seen[k] = (seen[k] || 0) + 1; };
      const keys = (...held) => { F.input.releaseAll(); for (const k of held) F.input.hold(k); };
      const run = (ticks, until) => {
        for (let i = 0; i < ticks && !until?.(); i++) {
          if (control === 'look') camera.look[0] = cam.ticks >= 600 && cam.ticks < 720 ? 0.01 : 0;
          F.tick(1);
          cam.keep();
          note(`${traveller.form}, ${camera.mode}`);
        }
      };
      const form = (f) => () => traveller.form === f;
      run(120);
      keys('left'); run(720);
      keys('right', 'flap'); run(720);
      keys('up', 'flap'); run(360);
      keys('dive', 'down'); run(240);
      keys('flap'); run(360);
      camera.cycle(); keys('left'); run(240);
      camera.cycle(); keys('right'); run(240);
      camera.cycle(); keys(); run(60);
      // Down onto the valley floor, from low over it.
      F.teleport({ x: 3500, y: land.surfaceAt(3500, 1500) + 35, z: 1500, yaw: 0.4, pitch: 0, speed: 40 });
      run(60);
      F.input.tap('transform');
      run(2400, form('human'));
      keys('up', 'dive'); run(600);
      keys('up', 'dive', 'left'); run(300);
      camera.cycle(); keys('up', 'dive', 'right'); run(300);
      camera.cycle(); camera.cycle(); keys('up'); run(180);
      F.input.tap('transform');
      keys('flap'); run(360);
      // Over the home bay, nose down: the plunge, and the dolphin.
      F.teleport({ x: 10, y: 30, z: 48, yaw: -0.21, pitch: -0.48, speed: 38 });
      keys('dive', 'down'); run(1200, form('dolphin'));
      keys('up'); run(480);
      keys('up', 'left'); run(480);
      keys('down', 'dive'); run(360);
      camera.cycle(); keys('right'); run(240);
      keys();
      F.setMode('title');
      for (let i = 0; i < 600; i++) { F.tick(1); cam.keep(); note('title'); }
      F.setMode('fly');
      F.setMode('photo');
      cam.keep();
      note('photo');
      return { seen, ticks: cam.ticks, ...cam.pack() };
    },

    // Row 6 again with the hunt on and no duel: on foot as the person you are under the skins.
    afoot() {
      const cam = tape(2000), seen = {};
      const run = (ticks) => { for (let i = 0; i < ticks; i++) { F.tick(1); cam.keep(); seen[F.hunt.info().body] = (seen[F.hunt.info().body] || 0) + 1; } };
      run(120);
      F.walk({ x: 3500, z: 1500, heading: 0.4 });
      run(60);
      F.input.tap('plain');
      F.input.hold('up');
      run(360);
      F.input.hold('left');
      run(180);
      F.input.releaseAll();
      return { seen, ticks: cam.ticks, ...cam.pack() };
    },
  };
  return true;
}

// ---- out of the page: the two runs of a scene, side by side
const unpack = (s) => new Float64Array(new Uint8Array(Buffer.from(s, 'base64')).buffer);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const view = (cam, i) => ({ pos: cam.subarray(10 * i, 10 * i + 3), forward: cam.subarray(10 * i + 3, 10 * i + 6), up: cam.subarray(10 * i + 6, 10 * i + 9) });
const same = (a, b, i) => { for (let k = 10 * i; k < 10 * i + 10; k++) if (a[k] !== b[k]) return false; return true; };
// How far the horizon is tipped in a view: the slope of the level line across the picture.
const tip = (v) => Math.atan2(-cross(v.forward, v.up)[1], v.up[1]);

// The lean on every tick: the leaning view's forward as the other view has it, across and up; how
// far off it is; how fast that changed (rad/s); on how many ticks the eye stood anywhere else over
// the land; how much more the horizon is tipped; and on how many ticks the view both leaned and
// was banked, which is when a lean could tip it.
function leaning(on, off) {
  const ticks = Math.min(on.length, off.length) / 10;
  const out = { ticks, angle: new Float64Array(ticks), rate: new Float64Array(ticks), most: 0, fastest: 0, moved: 0, tipped: 0, banked: 0 };
  let was = null;
  for (let i = 0; i < ticks; i++) {
    const a = view(on, i), b = view(off, i), right = cross(b.forward, b.up);
    const now = [Math.atan2(dot(a.forward, right), dot(a.forward, b.forward)), Math.asin(Math.max(-1, Math.min(1, dot(a.forward, b.up))))];
    out.angle[i] = Math.atan2(Math.hypot(...cross(a.forward, b.forward)), dot(a.forward, b.forward));
    if (was) out.rate[i] = Math.hypot((now[0] - was[0]) * Math.cos(now[1]), now[1] - was[1]) * HZ;
    was = now;
    out.most = Math.max(out.most, out.angle[i]);
    out.fastest = Math.max(out.fastest, out.rate[i]);
    if (a.pos[0] !== b.pos[0] || a.pos[2] !== b.pos[2]) out.moved++;
    out.tipped = Math.max(out.tipped, Math.abs(tip(a) - tip(b)));
    if (out.angle[i] > 0.03 && Math.abs(tip(b)) > 0.05) out.banked++;
  }
  return out;
}

const rows = new Map();
const row = (n, ok, text) => {
  if (!wanted(n)) return;
  rows.set(n, ok);
  console.log(`${ok === null ? '--  ' : ok ? 'ok  ' : 'FAIL'}  ${n}  ${text}`);
};
const num = (v, places = 1) => (v === null || v === undefined || Number.isNaN(v) ? 'never' : Number(v).toFixed(places));
const pc = (a, b) => (b ? (100 * a) / b : 0);
const once = (make) => { let got; return () => (got ??= make()); };

const server = await startServer({ quiet: true, root: arg('--root') ?? undefined });
const before = twice ? await startServer({ quiet: true, root: arg('--base') ?? arg('--root') ?? undefined }) : null;
const spawnBase = arg('--spawn-base') ? await startServer({ quiet: true, root: arg('--spawn-base') }) : null;
let spawnMatches = true;
if (control) console.log(`control ${control}: row${BREAKS[control].length > 1 ? 's' : ''} ${BREAKS[control].join(', ')} must fail`);
try {
  await withPage({ width: W, height: H }, async ({ send, evaluate, waitFor, logs }) => {
    // Every scene starts from a page of its own.
    const boot = async (query, from = server, pinned = true) => {
      await send('Page.navigate', { url: 'about:blank' });
      await send('Page.navigate', { url: `${from.url}${GAME}${query}` });
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot', 240000);
      // Move the camera with the bird so switching to the wide view blends from the same location.
      if (pinned && query.includes('duel=1')) await evaluate(`__fernweh.teleport(${JSON.stringify(DUEL_START)})`);
      await evaluate('__fernweh.setTime(15), true');
      await evaluate(`(${kit.toString()})()`);
    };
    const J = (call) => evaluate(`J.${call}`);
    // A scene twice: as it is, and with the lean switched off. What comes back has both, and the
    // lean between them.
    const both = async (query, call) => {
      const got = [];
      for (const on of [true, false]) {
        await boot(query);
        got.push(await J(call(on && control !== 'nolean')));
      }
      const [on, off] = got;
      return { on, off, lean: leaning(unpack(on.cam), unpack(off.cam)) };
    };
    const opts = (o) => JSON.stringify({ ...o, control });
    const alike = (a, b) => a.log === b.log && a.end === b.end && a.rest === b.rest && a.ended === b.ended;

    // The three fights of tools/duel-check.mjs, each with the lean and without.
    const FIGHTS = [['idle', 'bot', 21600], ['bot', 'idle', 21600], ['bot', 'bot', 36000]];
    if (spawnBase && !control) {
      // Use the actual spawn in both builds. The pinned encounters below retain their original thresholds.
      const scenes = FIGHTS.map(([you, rival, max]) => [`${you} vs ${rival}`, `fight('${you}', '${rival}', ${max}, 360)`]);
      scenes.push(['hands on the camera', 'yields(true)']);
      for (const [name, call] of scenes) {
        const takes = [];
        for (const source of [server, spawnBase]) {
          await boot(DUEL, source, false);
          takes.push(await J(call));
        }
        const [now, base] = takes;
        const sameCamera = now.cam === base.cam && now.told === base.told;
        const sameFight = now.log === undefined ? now.fought && base.fought : alike(now, base);
        spawnMatches &&= sameCamera && sameFight;
        const framing = now.near ? `, ${num(pc(now.middle, now.near))}% central and ${num(pc(now.seen, now.near))}% in view` : '';
        console.log(`${sameCamera && sameFight ? 'ok' : 'FAIL'}    current spawn, ${name}: camera ${sameCamera ? 'matches' : 'differs'}, fight ${sameFight ? 'matches' : 'differs'}${framing}`);
      }
    }
    const fought = once(async () => {
      const all = [];
      for (const [you, rival, max] of FIGHTS) all.push({ name: `${you} against ${rival}`, ...await both(DUEL, (lean) => `fight('${you}', '${rival}', ${max}, 360, ${opts({ lean })})`) });
      return all;
    });
    const yielding = once(() => both(DUEL, (lean) => `yields(${lean})`));
    const fights = wanted(1, 2, 3, 4, 5, 8) ? await fought() : null;
    const most = fights && Math.max(...fights.map((f) => f.lean.most));

    // ---- rows 1 and 2: the rival in the picture
    if (wanted(1, 2)) {
      const { on, off } = fights[0];
      const middle = pc(on.middle, on.near), seen = pc(on.seen, on.near);
      row(1, on.near >= 1000 && middle >= BAR.middle && seen >= BAR.seen,
        `you idle against the rival's bot, the rival within 300 m and ahead of you for ${on.near} ticks: in the middle 70% of the picture for ${num(middle)}% of them (bar ${BAR.middle}) and in view for ${num(seen)}% (bar ${BAR.seen}); without the lean ${num(pc(off.middle, off.near))}% and ${num(pc(off.seen, off.near))}%`);
      const stoop = pc(on.stoopMiddle, on.stoop);
      row(2, on.stoop >= 100 && stoop >= BAR.stoop,
        `the same fight, the rival in its stoop and ahead of you for ${on.stoop} ticks: in the middle 70% for ${num(stoop)}% of them (bar ${BAR.stoop}); without the lean ${num(pc(off.stoopMiddle, off.stoop))}%`);
    }

    // ---- row 3: your own bird, from behind and from afar
    if (wanted(3)) {
      await boot(DUEL);
      const afar = await J(`fight('idle', 'bot', 21600, 360, ${opts({ wide: true })})`);
      const all = [...fights.map((f) => f.on), afar];
      const out = all.reduce((s, f) => s + f.out, 0), judged = all.reduce((s, f) => s + f.judged, 0);
      row(3, judged >= 15000 && out === 0,
        `your bird: outside the middle half of the picture on ${out} of ${judged} ticks of the three fights, and of the first of them again seen from afar (bar 0); at its furthest ${num(Math.max(...all.map((f) => f.across)), 3)} across and ${num(Math.max(...all.map((f) => f.down)), 3)} down, where the edge of the middle half is 0.5`);
    }

    // ---- row 4: how fast the view turns
    if (wanted(4)) {
      const turn = Math.max(...fights.map((f) => f.on.turn)), fastest = Math.max(...fights.map((f) => f.lean.fastest));
      row(4, turn <= TURN && fastest <= LEAN_RATE * 1.0001 && most <= LEAN * 1.0001,
        `turning: the view's fastest turn in any tick of the three fights ${num(turn, 2)} rad/s (bar ${TURN}; without the lean ${num(Math.max(...fights.map((f) => f.off.turn)), 2)}), the lean's fastest change ${num(fastest, 3)} rad/s (bar ${LEAN_RATE}), the most it leaned ${num(most, 3)} rad (bar ${LEAN})`);
    }

    // ---- row 5: the fight goes the same way. Once more drawn as play draws it: only a drawn frame asks where the eye is.
    if (wanted(5)) {
      const drawn = await both(DUEL, (lean) => `fight('idle', 'bot', 21600, 0, ${opts({ lean, drawn: true })})`);
      const differ = fights.filter((f) => !alike(f.on, f.off)).map((f) => f.name);
      const moved = fights.reduce((s, f) => s + f.lean.moved, 0) + drawn.lean.moved, events = fights.reduce((s, f) => s + JSON.parse(f.on.log).length, 0);
      const again = alike(drawn.on, drawn.off) && drawn.on.ended !== null;
      row(5, differ.length === 0 && moved === 0 && fights.every((f) => f.on.ended !== null) && most > 0.05 && again && drawn.lean.most > 0.05,
        `it never steers: with the lean and without, the three fights have ${differ.length ? `different ends (${differ.join(', ')})` : `the same ${events} events and both wizards end in the same places`}; the eye stood somewhere else over the land on ${moved} ticks (bar 0); drawn as play draws it, the first fight is ${again ? `the same again (${JSON.parse(drawn.on.log).length} events)` : 'not the same'}; the lean was there to be judged (${num(most, 3)} rad at most)`);
    }

    // ---- row 6: no fight, no change
    if (wanted(6)) {
      if (!before) row(6, null, 'no fight, no change: NOT JUDGED. Give --base a checkout from before the lean');
      else {
        const takes = [];
        for (const [query, call] of [['', (c) => `minute(${JSON.stringify(c)})`], ['&hunt=a', () => 'afoot()']]) {
          const got = [];
          for (const from of [server, before]) {
            await boot(query, from);
            // The control turns the eye in the build that is judged and not in the other.
            got.push(await J(call(from === server ? control : null)));
          }
          takes.push(got);
        }
        const [[a, b], [c, d]] = takes;
        const count = (s, k) => Object.entries(s).filter(([name]) => name.includes(k)).reduce((n, [, v]) => n + v, 0);
        const ways = ['bird, chase', 'bird, eyes', 'bird, wide', 'landing', 'human, chase', 'human, eyes', 'dolphin, chase', 'dolphin, eyes', 'title', 'photo'];
        const missing = ways.filter((k) => !count(a.seen, k));
        if (!count(c.seen, 'person')) missing.push('person');
        const A = [unpack(a.cam), unpack(c.cam)], B = [unpack(b.cam), unpack(d.cam)];
        let first = null, total = 0;
        A.forEach((cam, k) => {
          if (cam.length !== B[k].length) first ??= `the ${k ? 'walk' : 'minute'} is ${cam.length / 10} ticks in one build and ${B[k].length / 10} in the other`;
          for (let i = 0; i < Math.min(cam.length, B[k].length) / 10; i++, total++) {
            if (!same(cam, B[k], i)) first ??= `tick ${i} of the ${k ? 'walk' : 'minute'} differs`;
          }
        });
        row(6, !first && !missing.length && a.ticks >= 60 * HZ,
          `no fight, no change: over ${total} ticks with no duel (the bird from behind for ${count(a.seen, 'bird, chase')}, its own eyes ${count(a.seen, 'bird, eyes')}, from afar ${count(a.seen, 'bird, wide')}, landing ${count(a.seen, 'landing')}, the horse ${count(a.seen, 'human')}, the dolphin ${count(a.seen, 'dolphin')}, the title ${count(a.seen, 'title')}, a photograph ${count(a.seen, 'photo')}, on foot as a person ${count(c.seen, 'person')}) ${first ? `the two builds part: ${first}` : 'every number of the camera is the same in both builds'}${missing.length ? `; never reached: ${missing.join(', ')}` : ''}${a.ticks < 60 * HZ ? `; the minute was only ${a.ticks} ticks` : ''}`);
      }
    }

    // ---- row 7: giving way
    let settled = null;
    if (wanted(7, 9)) {
      const { on, off, lean: l } = await yielding(), a = unpack(on.cam), b = unpack(off.cam), m = on.marks;
      settled = l.angle[m.key - 1];
      // How much of the lean is left a second (or `ticks`) after each began, and how long until a tenth is left.
      const left = (at, ticks = HZ) => l.angle[at + ticks - 1] / l.angle[at - 1];
      const tenth = (at) => { for (let i = at; i < at + 2 * HZ; i++) if (l.angle[i] < l.angle[at - 1] / 10) return i - at + 1; return null; };
      // From which tick after the rival went behind the two views are one and the same for good.
      let apart = m.behind - 1;
      for (let i = m.behind; i < l.ticks; i++) if (!same(a, b, i)) apart = i;
      const gone = apart - m.behind + 2, since = l.ticks - apart - 1;
      row(7, on.fought && settled >= SETTLED && left(m.key) < 0.1 && left(m.hand) < 0.1 && left(m.away, AWAY) < 0.1 && gone <= GONE && since >= HZ,
        !(settled > 1e-6) ? `giving way: for a rival 120 m ahead and 30 degrees to one side the view leans ${num(settled, 3)} rad (bar ${SETTLED}): there is no lean to give way`
        : `giving way: for a rival 120 m ahead and 30 degrees to one side the view leans ${num(settled, 3)} rad (bar ${SETTLED}). (a) The look-back key held (F.input.hold('back'), which the hunt passes on as camera.looking), ${num(100 * left(m.key))}% of that is left a second later (bar 10; a tenth after ${num(tenth(m.key), 0)} ticks); a hand turning the eye itself (camera.look), ${num(100 * left(m.hand))}% (bar 10; a tenth after ${num(tenth(m.hand), 0)} ticks). You turning hard away from it, ${num(100 * left(m.away, AWAY))}% is left after ${AWAY} ticks (bar 10; ${num(100 * left(m.away))}% after a second). (b) The rival behind you: the lean is nothing after ${gone} ticks (bar ${GONE}), and for the ${since} ticks after that every number of the camera is what it is with the lean switched off`);
      // (The hunt sets camera.looking from the key every tick, beside state.back in
      // src/hunt/index.js, so setting it by hand, as yields() still does once, changes nothing.)
    }

    // ---- row 8: no lurch, and a level horizon
    if (wanted(8)) {
      // The moments the camera is told something new: a wizard appears, goes, or changes what it is
      // doing. In the fights, and where the fight is switched off and on under a leaning view.
      const tapes = [...fights, await yielding()];
      const moments = { appears: 0, goes: 0, changes: 0 };
      let jolt = 0;
      for (const f of tapes) {
        const told = Buffer.from(f.on.told, 'base64');
        for (let i = 1; i < Math.min(told.length, f.lean.ticks); i++) {
          const a = told[i - 1], b = told[i];
          const what = !a && b ? 'appears' : a && !b ? 'goes' : a !== b ? 'changes' : null;
          if (!what) continue;
          moments[what]++;
          for (let j = i; j < Math.min(i + HZ, f.lean.ticks); j++) jolt = Math.max(jolt, f.lean.rate[j]);
        }
      }
      // The horizon, where nothing shakes the view: a calm fight, in which you bank as you turn.
      const still = await both(`${DUEL}&calm=1`, (lean) => `fight('bot', 'idle', 21600, 0, ${opts({ lean })})`);
      const shaken = Math.max(...fights.map((f) => f.lean.tipped));
      row(8, moments.appears >= 4 && moments.goes >= 4 && moments.changes >= 10 && jolt <= LEAN_RATE * 1.0001 && still.lean.banked >= 100 && still.lean.tipped <= TIPPED.still && shaken <= TIPPED.shaken,
        `no lurch: the other wizard appeared ${moments.appears} times, went ${moments.goes} times and changed what it was doing ${moments.changes} times; in the second after any of them the lean's largest step in one tick was ${num(jolt / HZ, 5)} rad (bar ${num(LEAN_RATE / HZ, 5)}, which is ${LEAN_RATE} rad/s). The horizon: in a calm fight, leaning and banked at once for ${still.lean.banked} ticks, the lean tips it ${still.lean.tipped.toExponential(1)} rad (bar ${TIPPED.still}); under the shake of the three fights the two views are tipped ${num(shaken, 6)} rad apart (bar ${TIPPED.shaken})`);
    }

    // ---- row 9: the calm view
    if (wanted(9)) {
      const { on, lean: l } = await both(`${DUEL}&calm=1`, (lean) => `yields(${lean})`), calm = l.angle[on.marks.key - 1];
      const fastest = Math.max(...l.rate.subarray(0, on.marks.key));
      row(9, settled > 0 && calm >= 0.5 * settled && calm <= 0.7 * settled && fastest <= LEAN_RATE * LEAN_CALM * 1.0001,
        `calm: with ?calm=1 the same view leans ${num(calm, 3)} rad where it leans ${num(settled, 3)} without (bar: 50 to 70% of it; ${num(pc(calm, settled))}%), and never faster than ${num(fastest, 3)} rad/s on the way (bar ${LEAN_RATE * LEAN_CALM})`);
    }
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  '));
  });
} finally {
  await server.close();
  await before?.close();
  await spawnBase?.close();
}

if (control) {
  const stood = BREAKS[control].filter((n) => rows.get(n) !== false);
  console.log(stood.length ? `control ${control}: FAIL, row ${stood.join(', ')} did not fail` : `control ${control}: ok, ${BREAKS[control].length === 1 ? 'the row' : `all ${BREAKS[control].length} rows`} failed as ${BREAKS[control].length === 1 ? 'it' : 'they'} must`);
  process.exitCode = stood.length ? 1 : 0;
} else {
  const good = [...rows.values()].filter((v) => v === true).length, unjudged = [...rows].filter(([, v]) => v === null).map(([n]) => n);
  console.log(`${good}/9 rows ok${unjudged.length ? `, row ${unjudged.join(', ')} not judged` : ''}`);
  process.exitCode = good === 9 && spawnMatches ? 0 : 1;
}
