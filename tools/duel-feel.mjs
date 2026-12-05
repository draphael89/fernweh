// How a blow between wizards lands, and what marks the other wizard leaves in the air
// (docs/wizards.md): a hit weighs what it cost, its light is there the tick it lands, the rival has a
// ring for its tell and one for its swing and a trail from its wingtips, and none of it moved a rule.
// Nine rows. Stepped throughout: nothing here is timed.
//   node tools/duel-feel.mjs [--root checkout] [--base checkout] [--control NAME]
// --root is the build judged. --base is the build its rules are compared against (row 8), run side
// by side here; without it row 8 is not judged and the run cannot have full marks.
// A control breaks one thing through TUNE and runs only the rows that must then fail:
//   allstop   every clean blow stops the world (heavy = 0)             rows 1 and 3
//   nostop    no blow stops it (stop = [0, 0])                         rows 2 and 3
//   nospark   the light of a blow has no power                         row 5
//   notrail   the wingtip threads may hold nothing (trailMax = 0)      row 7
//   loudcalm  calm mode doubles the flash where it should halve it     row 9
//   rules     a blow costs a little more for its speed (needs --base)  row 8
// Under a control this exits 0 only if every one of those rows fails. Rows 4 and 6 have no number
// of their own to break: the build before the marks (3b869f0) fails them both.
// The animals are held off through life.mercy, as tools/duel-check.mjs holds them.
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const control = arg('--control'), base = arg('--base');
const BREAKS = { allstop: [1, 3], nostop: [2, 3], nospark: [5], notrail: [7], loudcalm: [9], rules: [8] };
if (control && !BREAKS[control]) throw new Error(`no such control: ${control}`);
if (control === 'rules' && !base) throw new Error('the rules control needs --base');
const wanted = (...rows) => !control || rows.some((n) => BREAKS[control].includes(n));
const GAME = 'index.html?seed=42&paused=1&quality=1&compass=0&mode=fly&hunt=a';

// The rule the rows hold a build to, as it was asked for and not as the build's own TUNE has it:
// nothing under 28 stops the world, 28 stops it 50 ms, the hardest blow there is 100 ms, in a
// straight line between, and a glance never does. In ticks of 1/120 s.
const RULE = { heavy: 28, least: 0.05, most: 0.1 };
const owed = (damage, glanced, max) => (glanced || damage < RULE.heavy ? 0 : (RULE.least + (RULE.most - RULE.least) * (damage - RULE.heavy) / (max - RULE.heavy)) * 120);
// The brightest flash hunt/feel.js has in calm mode before any of this: when something is torn from you.
const CALM_FLASH = 0.08;
// How long after a fight the trail may still be there: a point lasts 0.6 s, 72 ticks, and the blow
// that ended the fight may hold the world, and the trail with it, 12 more.
const GONE = 90;

// In the page: what the rows share. It has to run on a build with none of the marks as well, so
// whatever may be missing there is asked for with care. One tick is 1/120 s.
function kit(control) {
  const F = window.__fernweh, D = F.hunt.duel, T = D.tune, land = F.debug.land, fx = F.debug.effects, camera = F.debug.camera, juice = F.debug.juice;
  F.debug.living.life.mercy = 1e9;
  if (control === 'allstop') T.heavy = 0;
  if (control === 'nostop') T.stop = [0, 0];
  if (control === 'nospark' && T.spark) Object.assign(T.spark, { power: [0, 0], corePower: [0, 0] });
  if (control === 'notrail') T.trailMax = 0;
  if (control === 'loudcalm') T.calm = 2;
  if (control === 'rules') T.perSpeed += 0.01;
  const over = ['won', 'lost', 'draw'];
  const where = () => D.wizards.map((z) => z.pos);
  const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
  const isBlow = (e) => e.type === 'hit' || e.type === 'glanced';
  const plain = (e) => ({ type: e.type, by: e.by, on: e.on, damage: e.damage, closing: e.closing });
  // How many points the two wingtip threads hold between them, and the rings made since last asked, by what they mark.
  const trail = () => (fx.threads || []).reduce((n, t) => n + t.length, 0);
  let lastRing = 0;
  const made = () => {
    const got = { blow: 0, tell: 0, swing: 0 };
    let top = lastRing;
    for (const r of fx.rings || []) {
      if (!r.live || r.n <= lastRing) continue;
      got[r.tag] = (got[r.tag] || 0) + 1;
      top = Math.max(top, r.n);
    }
    lastRing = top;
    return got;
  };

  // One tick on: who moved in it, and what the duel noted.
  const step = () => {
    const was = where(), from = D.events.length;
    F.tick(1);
    const now = where();
    return { moved: [!same(was[0], now[0]), !same(was[1], now[1])], events: D.events.slice(from) };
  };
  // Ticks on until a blow lands. Null if none does in `max`.
  const toBlow = (max) => {
    for (let i = 0; i < max; i++) {
      const blows = step().events.filter(isBlow);
      if (blows.length) return blows.map(plain);
    }
    return null;
  };
  // After a blow: for how many ticks neither wizard moved, and whether both moved on the tick after.
  const hold = (most = 40) => {
    for (let held = 0; held < most; held++) {
      const s = step();
      if (s.moved[0] || s.moved[1]) return { held, both: s.moved[0] && s.moved[1] };
    }
    return { held: most, both: false };
  };

  // Two wizards `far` metres apart at one height, flying straight at each other at `speed`, as
  // duel-check's head-on has them. You are first set 300 m over the ground and flown two seconds
  // with nobody striking, so that the eye is behind you where it is in play before the two meet.
  const meet = (you, rival, speed, far = 300) => {
    D.reset();
    F.tick(1);
    D.drive(0, 'idle');
    D.drive(1, 'idle');
    let p = D.wizards[0];
    D.place(0, { pos: [p.pos[0], land.surfaceAt(p.pos[0], p.pos[2]) + 300, p.pos[2]], yaw: p.yaw, pitch: 0, speed: 43 });
    F.tick(240);
    p = D.wizards[0];
    D.drive(0, you);
    D.drive(1, rival);
    D.place(0, { pos: p.pos, yaw: p.yaw, pitch: 0, speed });
    D.place(1, { pos: [p.pos[0] + Math.sin(p.yaw) * far, p.pos[1], p.pos[2] - Math.cos(p.yaw) * far], yaw: p.yaw + Math.PI, pitch: 0, speed });
  };

  // What the renderer was last handed, to read the flash as it is drawn.
  const renderer = F.debug.renderer, render = renderer.render;
  let drawn = null;
  renderer.render = function (v) { drawn = v; return render.call(this, v); };

  // The picture about one point of the world, with the light of a blow in it and left out of it.
  const world = document.getElementById('world'), copy = document.createElement('canvas');
  copy.width = world.width;
  copy.height = world.height;
  const ctx = copy.getContext('2d', { willReadFrequently: true });
  const HALF = 60;
  const lit = (p) => {
    const c = camera.sample(1), d = [p[0] - c.pos[0], p[1] - c.pos[1], p[2] - c.pos[2]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const z = dot(d, c.forward), t = Math.tan(c.fov / 2);
    const x = (dot(d, c.right) / (z * t * copy.width / copy.height) / 2 + 0.5) * copy.width, y = (0.5 - dot(d, c.up) / (z * t) / 2) * copy.height;
    const x0 = Math.round(Math.min(copy.width - 2 * HALF, Math.max(0, x - HALF))), y0 = Math.round(Math.min(copy.height - 2 * HALF, Math.max(0, y - HALF)));
    const grab = (on) => {
      if (T.spark) T.spark.on = on;
      F.capture(16);
      ctx.drawImage(world, 0, 0);
      return ctx.getImageData(x0, y0, 2 * HALF, 2 * HALF).data;
    };
    // (More than a tenth of full brightness, as duel-check's row 15 counts.)
    const changed = (a, b) => {
      let n = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 77) n++;
      }
      return n;
    };
    const shown = grab(true), left = grab(false), again = grab(true);
    return { lit: changed(shown, left), still: changed(shown, again), inView: z > 0 && x >= 0 && x < copy.width && y >= 0 && y < copy.height };
  };

  window.J = {
    tune: () => JSON.parse(JSON.stringify(T)),
    marks: () => ({ spark: !!T.spark, rings: !!fx.rings, threads: !!fx.threads }),

    // Rows 1, 2 and 9: a head-on meeting. Who strikes is who sits in 'ram'; 'idle' only flies.
    // At top speed from 300 m it is the hardest blow there is. At cruise from 30 m (the swing that
    // opens at once is still open when they meet) it is one a little under what stops the world.
    headOn(you, rival, speed = 185, far = 300) {
      meet(you, rival, speed, far);
      const blows = toBlow(1500);
      if (!blows) return null;
      // (Row 9: the flash as the very next picture has it, and the most the eye shook after.)
      F.capture(1);
      const flash = drawn ? drawn.flash : null;
      let shake = juice.shake;
      const h = hold();
      for (let i = 0; i < 60; i++) { F.tick(1); shake = Math.max(shake, juice.shake); }
      return { blows, ...h, flash, shake, calm: juice.calm };
    },

    // Rows 1 and 4: the rival 4 m behind you and flying as you fly, so that you are dead ahead of its
    // beak, as duel-check's row 13 sets it. With `whole` a glance is made to cost what the hardest
    // blow costs, for this page only.
    aside(you, whole = false) {
      if (whole) Object.assign(T, { min: T.max, glance: 1 });
      D.reset();
      F.tick(1);
      D.drive(0, you);
      D.drive(1, 'ram');
      const p = D.wizards[0], y = land.surfaceAt(p.pos[0], p.pos[2]) + 300, a = p.yaw + Math.PI;
      D.place(0, { pos: [p.pos[0], y, p.pos[2]], yaw: p.yaw, pitch: 0, speed: 43 });
      D.place(1, { pos: [p.pos[0] + Math.sin(a) * 4, y, p.pos[2] - Math.cos(a) * 4], yaw: p.yaw, pitch: 0, speed: 43 });
      const blows = toBlow(240);
      return blows && { blows, ...hold() };
    },

    // Row 5: the light of a blow in the picture, the tick it lands and (if the world stops for it)
    // six ticks into the stop. Looked for about the point half way between the two.
    spark(speed, far) {
      meet('ram', 'ram', speed, far);
      const blows = toBlow(1500);
      if (!blows) return null;
      const [a, b] = where(), mid = [0, 1, 2].map((c) => (a[c] + b[c]) / 2);
      const landed = lit(mid);
      const was = where();
      F.tick(6);
      const now = where(), held = same(was[0], now[0]) && same(was[1], now[1]);
      const later = held ? lit(mid) : null;
      if (T.spark) T.spark.on = true;
      return { blows, landed, held, later, size: [copy.width, copy.height], box: 2 * HALF };
    },

    // Rows 3, 6, 7 and 8: one fight from a fresh start, as duel-check has it (you 300 m over the
    // ground at cruise, the rival set down anew), to the duel's own end and `more` ticks on.
    // What every row asks is looked at after every tick.
    fight(you, rival, max, more) {
      F.tick(1);
      D.drive(0, you);
      D.drive(1, rival);
      const p = D.wizards[0];
      D.place(0, { pos: [p.pos[0], land.surfaceAt(p.pos[0], p.pos[2]) + 300, p.pos[2]], yaw: p.yaw, pitch: 0, speed: 43 });
      D.reset();
      made();
      const from = D.events.length, blows = [], rings = { blow: 0, tell: 0, swing: 0 };
      const seen = { most: 0, alight: 0, stoops: 0, bare: 0, ended: null, state: null, gone: null, hidden: null };
      let open = null, i = 0;
      const tick = () => {
        const s = step();
        i++;
        if (open && (s.moved[0] || s.moved[1])) open = null;
        if (open) open.held++;
        const got = s.events.filter(isBlow);
        if (got.length) blows.push((open = { blows: got.map(plain), held: 0, last: s.events.some((e) => e.type === 'end') }));
        const m = made();
        for (const k in m) rings[k] += m[k];
        const n = trail(), z = D.wizards[1];
        seen.most = Math.max(seen.most, n);
        seen.alight = Math.max(seen.alight, (fx.rings || []).filter((r) => r.live).length);
        if (D.state === 'fighting' && z.shown && z.phase === 'stoop') { seen.stoops++; if (!n) seen.bare++; }
        if (seen.ended !== null && seen.gone === null && !n) seen.gone = i - seen.ended;
        if (seen.ended !== null && seen.hidden === null && !z.shown) seen.hidden = n;
      };
      while (i < max && !over.includes(D.state)) tick();
      if (over.includes(D.state)) Object.assign(seen, { ended: i, state: D.state });
      const count = (type) => D.events.slice(from).filter((e) => e.type === type && e.by === 1).length;
      const tells = count('tell'), swings = count('swing');
      // (The trail the tick the fight ended, before it has had time to go.)
      const atEnd = trail();
      if (seen.ended !== null) for (let j = 0; j < more; j++) tick();
      // The duel's own account of it, for row 8: every event with the duel's own tick.
      const log = D.events.slice(from).filter((e) => seen.ended === null || e.tick <= D.events.find((x, k) => k >= from && x.type === 'end').tick)
        .map((e) => [e.tick, e.type, e.by ?? null, e.on ?? null, e.damage ?? null, e.closing ?? null, e.state ?? null]);
      return { ...seen, blows, rings, tells, swings, atEnd, log };
    },

    // Row 7: the most the threads may hold, lowered to `cap` in the middle of a quiet flight beside the rival.
    capped(cap) {
      F.tick(1);
      D.drive(0, 'idle');
      D.drive(1, 'idle');
      F.tick(240);
      const free = trail(), was = T.trailMax;
      T.trailMax = cap;
      let most = 0, least = 1e9;
      for (let i = 0; i < 120; i++) {
        F.tick(1);
        if (i >= 2) { most = Math.max(most, trail()); least = Math.min(least, trail()); }
      }
      T.trailMax = was;
      return { free, most, least };
    },
  };
  return true;
}

const rows = new Map();
const row = (n, ok, text) => {
  if (!wanted(n)) return;
  rows.set(n, ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${String(n).padStart(2)}  ${text}`);
};
const num = (v, places = 1) => (v === null || v === undefined ? 'none' : Number(v).toFixed(places));
// A blow or two that landed in one tick, as a row says it: who was struck, and what it cost.
const cost = (blows) => blows.map((b) => `${b.type === 'glanced' ? 'a glance of ' : ''}${num(b.damage)} on ${b.on ? 'the rival' : 'you'}`).join(' and ');
const heaviest = (blows) => blows.reduce((a, b) => (owedOf(b) > owedOf(a) ? b : a));
let top = 45;
const owedOf = (b) => owed(b.damage, b.type === 'glanced', top);

const root = arg('--root');
const server = await startServer({ quiet: true, root: root ?? undefined });
const other = base ? await startServer({ quiet: true, root: base }) : null;
if (control) console.log(`control ${control}: row${BREAKS[control].length > 1 ? 's' : ''} ${BREAKS[control].join(', ')} must fail`);
try {
  await withPage({ width: 640, height: 360 }, async ({ send, evaluate, waitFor, logs }) => {
    // Every fight starts from a page of its own. `from` is the build it is served from.
    const boot = async ({ duel = true, calm = false, from = server, plain = false } = {}) => {
      await send('Page.navigate', { url: 'about:blank' });
      await send('Page.navigate', { url: `${from.url}${GAME}${duel ? '&duel=1' : ''}${calm ? '&calm=1' : ''}` });
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot', 240000);
      await evaluate('__fernweh.setTime(15), true');
      if (duel) await evaluate(`(${kit.toString()})(${JSON.stringify(plain ? null : control)})`);
    };
    const J = (call) => evaluate(`J.${call}`);
    const stops = (r, lo, hi) => !!r && r.held >= lo && r.held <= hi;

    await boot();
    const tune = await J('tune()'), has = await J('marks()');
    top = tune.max;
    const missing = Object.keys(has).filter((k) => !has[k]);
    if (missing.length) console.log(`this build has no ${missing.join(', no ')}: the rows that ask for them say so and fail`);

    // ---- The weight of a blow.
    if (wanted(1)) {
      const beside = await J(`aside('idle')`), cruise = await J(`headOn('ram', 'ram', 43, 30)`);
      const light = (r) => !!r && r.blows.every((b) => b.type === 'hit' && b.damage < RULE.heavy) && r.held === 0 && r.both;
      const say = (r) => (r ? `${cost(r.blows)} held the world ${r.held} tick${r.held === 1 ? '' : 's'} and ${r.both ? 'both moved' : 'not both moved'} on the next` : 'no blow fell');
      row(1, light(beside) && light(cruise),
        `a light hit stops nothing: with the rival at your tail, ${say(beside)}; head-on at cruise from 30 m, ${say(cruise)} (bar 0 ticks, each blow under ${RULE.heavy})`);
    }
    if (wanted(2)) {
      await boot();
      const both = await J(`headOn('ram', 'ram')`), taken = await J(`headOn('idle', 'ram')`), given = await J(`headOn('ram', 'idle')`);
      const full = (r, n) => !!r && r.blows.length === n && r.blows.every((b) => b.type === 'hit' && b.damage === tune.max) && stops(r, 11, 13) && r.both;
      const say = (r) => (r ? `${cost(r.blows)} held it ${r.held} ticks` : 'no blow fell');
      row(2, full(both, 2) && full(taken, 1) && taken.blows[0].on === 0 && full(given, 1) && given.blows[0].on === 1,
        `the hardest blow stops the world 100 ms: head-on at top speed with both striking, ${say(both)}; only the rival striking, ${say(taken)}; only you striking, ${say(given)} (bar 11 to 13 ticks each, every blow ${tune.max})`);
    }

    // ---- One fight: you idle and the rival's bot. Rows 3 and 6, and the first third of row 8.
    const fights = {};
    if (wanted(3, 6, 8)) {
      await boot();
      const f = fights.idle = await J(`fight('idle', 'bot', 21600, 120)`);
      const first = f.blows[0], rest = f.blows.slice(1);
      const want = (b) => owedOf(heaviest(b.blows));
      const fits = (b) => (want(b) === 0 ? b.held === 0 : Math.abs(b.held - want(b)) <= 1);
      const middle = !!first && first.blows.length === 1 && first.blows[0].damage > RULE.heavy && first.blows[0].damage < tune.max;
      row(3, middle && stops(first, 6, 8) && rest.length >= 2 && rest.every(fits),
        `a hit in the middle: the first of ${f.blows.length} blows on an idle player, ${first ? `${cost(first.blows)}, held the world ${first.held} ticks` : 'never fell'} (bar 6 to 8); the ${rest.length} after it, ${rest.map((b) => `${num(heaviest(b.blows).damage)} held ${b.held}`).join(', ') || 'none'} (bar ${rest.map((b) => (want(b) ? `${num(want(b) - 1, 0)} to ${num(want(b) + 1, 0)}` : '0')).join(', ') || 'two or more'})`);
    }
    if (wanted(4)) {
      await boot();
      const rolled = await J(`aside('dodge')`);
      await boot();
      const whole = await J(`aside('dodge', true)`);
      const glance = (r) => !!r && r.blows.length === 1 && r.blows[0].type === 'glanced' && r.held === 0 && r.both;
      const say = (r) => (r ? `${cost(r.blows)} held the world ${r.held} tick${r.held === 1 ? '' : 's'}` : 'nothing landed');
      row(4, glance(rolled) && glance(whole) && whole.blows[0].damage === tune.max,
        `a glance stops nothing: a roll as the rival strikes, ${say(rolled)}; and with a glance made to cost all a blow can (TUNE.glance 1 and TUNE.min ${tune.max}, that page only), ${say(whole)} (bar 0 ticks each, the second costing ${tune.max})`);
    }

    // ---- The light of a blow.
    if (wanted(5)) {
      await boot();
      const hard = await J('spark(185, 300)');
      await boot();
      const soft = await J('spark(43, 30)');
      const BAR = { hard: 100, soft: 40 };
      const seen = (s, bar) => !!s && s.inView && s.lit >= bar && s.still * 10 <= s.lit;
      const say = (s) => (s ? `${s.lit} pixels (${s.still} change with it left alone)` : 'not looked at');
      row(5, !!hard && !!soft && seen(hard.landed, BAR.hard) && hard.held && seen(hard.later, BAR.hard) && seen(soft.landed, BAR.soft) && soft.blows.every((b) => b.damage < RULE.heavy),
        `the spark is there the tick the blow lands: ${has.spark ? '' : 'this build has no spark to leave out; '}in the ${hard ? `${hard.box}×${hard.box}` : ''} pixels about the contact, the picture with the light of a head-on blow${hard ? ` (${cost(hard.blows)})` : ''} and the picture with it left out differ in ${hard ? say(hard.landed) : 'nothing: no blow fell'} on that tick and in ${hard?.later ? say(hard.later) : `nothing${hard && !hard.held ? ': the world was not held' : ''}`} six ticks into the stop (bar ${BAR.hard} each); for a light one${soft ? ` (${cost(soft.blows)})` : ''}, ${soft ? say(soft.landed) : 'no blow fell'} (bar ${BAR.soft}); the pixels that change with nothing done are to be under a tenth of each`);
    }

    // ---- The rival's marks.
    // Without the flag there is no duel, and nothing of it in the air: 600 ticks of ?hunt=a alone.
    let bare = null;
    if (wanted(6, 7)) {
      await boot({ duel: false });
      bare = await evaluate(`(() => {
        const F = window.__fernweh, fx = F.debug.effects;
        F.tick(600);
        return { rings: (fx.rings || []).filter((r) => r.live).length, made: fx.ringsMade || 0, trail: (fx.threads || []).reduce((n, t) => n + t.length, 0) };
      })()`);
    }
    if (wanted(6)) {
      const f = fights.idle;
      row(6, f.tells >= 3 && f.swings >= 3 && f.rings.tell === f.tells && f.rings.swing === f.swings && f.alight <= 6 && bare.made === 0 && bare.rings === 0,
        `a ring for every tell and every swing: over that fight the rival told ${f.tells} times and ${f.rings.tell} rings marked a tell, swung ${f.swings} times and ${f.rings.swing} marked a swing (bar the same, and 3 or more of each), with never more than ${f.alight} rings and points of light alive at once, a blow's among them (bar 6); with ?hunt=a alone, ${bare.made} rings in 600 ticks (bar 0)`);
    }
    if (wanted(7, 8)) {
      await boot();
      fights.bot = await J(`fight('bot', 'idle', 21600, 600)`);
    }
    if (wanted(7, 8)) {
      await boot();
      const f = fights.both = await J(`fight('bot', 'bot', 36000, 240)`);
      if (wanted(7)) {
        const w = fights.bot;
        await boot();
        const cap = await J('capped(20)');
        const fades = (g) => g.ended !== null && g.atEnd > 0 && g.gone !== null && g.gone <= GONE;
        row(7, has.threads && f.most <= tune.trailMax && w.most <= tune.trailMax && f.stoops > 0 && f.bare === 0 && fades(f) && fades(w) && w.state === 'won' && w.hidden === 0 && cap.free > 20 && cap.most <= 20 && cap.least > 0 && bare.trail === 0,
          `the trail is bounded: ${has.threads ? '' : 'this build has no trail; '}over bot against bot (${f.state || 'no end'}) its two threads never held more than ${f.most} points (bar TUNE.trailMax, ${num(tune.trailMax, 0)}), and held none in ${f.bare} of the ${f.stoops} ticks the rival stooped (bar 0 of 1 or more); the ${f.atEnd} points it held when that fight ended were gone ${num(f.gone, 0)} ticks on, and in the fight the bot in your seat wins (${w.state || 'no end'}) ${w.atEnd} were gone ${num(w.gone, 0)} ticks on (bar ${GONE} each, from 1 point or more) with ${num(w.hidden, 0)} left when the rival stopped being shown (bar 0); with the most lowered to 20 in flight, ${cap.free} points became ${cap.least} to ${cap.most} (bar 1 to 20); with ?hunt=a alone, ${bare.trail} points after 600 ticks (bar 0)`);
      }
    }

    // ---- The rules.
    if (wanted(8)) {
      if (!other) console.log('not judged   8  the rules did not move: needs --base, a checkout of the build before this one, to fight the same three fights');
      else {
        const said = [];
        let all = true;
        for (const [name, key, you, rival, max] of [['idle against bot', 'idle', 'idle', 'bot', 21600], ['the bot in your seat against idle', 'bot', 'bot', 'idle', 21600], ['bot against bot', 'both', 'bot', 'bot', 36000]]) {
          await boot({ from: other, plain: true });
          const b = await J(`fight('${you}', '${rival}', ${max}, 0)`), a = fights[key];
          const mine = a.log.map((e) => JSON.stringify(e)), theirs = b.log.map((e) => JSON.stringify(e));
          let at = 0;
          while (at < mine.length && at < theirs.length && mine[at] === theirs[at]) at++;
          const same = a.ended !== null && b.ended !== null && mine.length === theirs.length && at === mine.length;
          all &&= same;
          said.push(`${name}, ${a.state || 'no end'} here and ${b.state || 'no end'} there, ${same ? `the same ${mine.length} events` : `${mine.length} events here and ${theirs.length} there, the first unlike at ${at}: ${mine[at] ?? 'nothing'} here, ${theirs[at] ?? 'nothing'} there`}`);
        }
        row(8, all, `the rules did not move: fought again on the build at --base, each to its end, every event with its kind, who, on whom, damage, closing speed and the duel's own tick: ${said.join('; ')}`);
      }
    }

    // ---- Calm mode.
    if (wanted(9)) {
      await boot({ calm: true });
      const calm = await J(`headOn('ram', 'ram')`);
      await boot();
      const loud = await J(`headOn('ram', 'ram')`);
      row(9, !!calm && calm.calm === true && calm.flash !== null && calm.flash > 0 && calm.flash <= CALM_FLASH + 1e-9 && calm.shake === 0 && !!loud && loud.shake > 0,
        `calm mode: with calm=1 the hardest blow lifts the picture ${calm ? num(calm.flash, 4) : 'none'} toward white (bar over 0 and no more than ${CALM_FLASH}, the brightest feel.js had in calm before) and the eye shakes ${calm ? num(calm.shake, 4) : 'none'} (bar 0); without it, ${loud ? `${num(loud.flash, 4)} and ${num(loud.shake, 4)}` : 'no blow fell'} (the shake over 0, or nothing was measured)`);
    }
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  '));
  });
} finally {
  await server.close();
  if (other) await other.close();
}

if (control) {
  const stood = BREAKS[control].filter((n) => rows.get(n) !== false);
  console.log(stood.length ? `control ${control}: FAIL, row ${stood.join(', ')} did not fail` : `control ${control}: ok, ${BREAKS[control].length === 1 ? 'the row failed as it must' : `all ${BREAKS[control].length} rows failed as they must`}`);
  process.exitCode = stood.length ? 1 : 0;
} else {
  const good = [...rows.values()].filter(Boolean).length;
  console.log(`${good}/9 rows ok${rows.has(8) ? '' : ': row 8 was not judged, so this is not full marks'}`);
  process.exitCode = good === 9 ? 0 : 1;
}
